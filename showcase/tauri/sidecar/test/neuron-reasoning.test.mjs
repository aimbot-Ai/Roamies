// Milestone 4: one live reasoning Neuron, tested deterministically with an injected mock model (never Ollama), so the
// suite is fast and doesn't depend on a model being up. On Windows the workers run in the real AppContainer sandbox.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { after, test } from 'node:test';
import { fileURLToPath } from 'node:url';

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'griffin-reasoning-test-'));
process.env.ROAMIES_DATA_DIR = path.join(tmp, 'data');
const { createNeuronCore, DEFAULT_MODEL_BUDGET } = await import('../neuron-core.mjs');
const { createGriffin, createSpeaker, LIVE_REVIEW_MODE } = await import('../neuron-speaker.mjs');
const { answerMessages, judgeMessages, labelFiles, parseAnswer, parseJudgement } = await import('../neuron-reasoning.mjs');
const { createOllamaAdapter, DEMO_MODEL_ID } = await import('../neuron-model.mjs');
const { dataPaths } = await import('../datadir.mjs');
const { redact } = await import('../diagnostics.mjs');
const { flushWrites } = await import('../store.mjs');
after(async () => { await flushWrites(); fs.rmSync(tmp, { recursive: true, force: true }); });

const FIX = fileURLToPath(new URL('./fixtures/reasoning/', import.meta.url));
const [PLAN, ROSTER] = ['release-plan.md', 'on-call-roster.md'].map((f) => fs.realpathSync.native(path.join(FIX, f)));
const FILES = [PLAN, ROSTER];
const PROBE = fileURLToPath(new URL('./neuron-reason-probe-worker.mjs', import.meta.url));
const OUTSIDE = fileURLToPath(new URL('../package.json', import.meta.url));
const Q1 = 'Who signs and publishes the Windows installer for version 2.4?';
const Q2 = 'On what date does the code-signing certificate used for the Windows installer expire?';
const TASK = { kind: 'reasoning', goal: 'Answer a release question from the release plan and the on-call roster.', question: Q1, allowedFiles: FILES, ttlMs: 60_000 };
const SANDBOXED = process.platform === 'win32';

const reply = (v, tokens = [100, 50]) => ({ text: typeof v === 'string' ? v : JSON.stringify(v), promptTokens: tokens[0], outputTokens: tokens[1] });
const SUPPORTED = {
  facts_needed: ['week 2.4 ships', 'who is on call for Windows that week', 'what the on-call person does'], missing: [], status: 'supported',
  answer: 'Priya Natarajan signs and publishes the Windows installer for version 2.4.',
  citations: [
    { file: 'F1', line: 4, quote: 'Version 2.4 ships in the week of 9 March.' },
    { file: 'F2', line: 3, quote: 'the on-call person signs and publishes that installer.' },
    { file: 'F2', line: 6, quote: 'Week of 9 March: Windows installer - Priya Natarajan; macOS installer - Tomas Reyes.' },
  ],
  reason: 'F1:4 gives the week, F2:6 the person, F2:3 the duty.',
};
const UNSUPPORTED = { facts_needed: ['certificate expiry date'], missing: ['certificate expiry date'], status: 'unsupported', answer: null, citations: [], reason: 'No line mentions a certificate.' };

/** A mock model: `answer(req, n)` and `review(req, n)` produce replies by purpose; every call is recorded. */
function mockModel({ answer = () => reply(SUPPORTED), review = () => reply({ verdict: 'supported', reason: 'the lines prove it' }), probe = () => reply({ ok: true }) } = {}) {
  const calls = [];
  return {
    id: 'mock-model', label: 'MOCK MODEL (test double)', disclaimer: 'test double, not a real model', demo: true, provider: 'mock', calls,
    async chat(req) {
      calls.push(req);
      const n = calls.filter((c) => c.purpose === req.purpose).length;
      return ({ answer, review, probe })[req.purpose]?.(req, n) ?? reply('{}');
    },
  };
}

function setup(t, { model = mockModel(), askUser = async () => ({ type: 'accept_unresolved' }), coreOptions = {} } = {}) {
  const events = [];
  const core = createNeuronCore({ model, onEvent: (e) => events.push(e), ...coreOptions });
  const { neuronId } = core.register('evidence');
  const griffin = createGriffin({ core, askUser });
  const speaker = createSpeaker({ core, griffin });
  t.after(() => core.emergencyStop(neuronId));
  return { core, griffin, neuronId, speaker, model, events };
}

const until = (events, pred, ms = 10_000) => new Promise((resolve, reject) => {
  const started = Date.now();
  const tick = () => { const e = events.find(pred); if (e) resolve(e); else if (Date.now() - started > ms) reject(new Error('timed out waiting for event')); else setTimeout(tick, 10); };
  tick();
});
const stderrOf = (events) => events.filter((e) => e.type === 'worker_stderr').map((e) => e.text).join('');
const tagged = (events, tag) => { const line = stderrOf(events).split('\n').find((l) => l.startsWith(`${tag} `)); return line ? JSON.parse(line.slice(tag.length + 1)) : null; };
const report = (result) => JSON.parse(fs.readFileSync(result.reportPath, 'utf8'));

function assertSavedBeforeWipe(result) {
  const at = (name) => result.timeline.find((e) => e.event === name);
  assert.ok(at('report_saved').seq < at('handoff_accepted').seq && at('handoff_accepted').seq < at('worker_ended').seq);
  if (SANDBOXED) {
    assert.match(at('worker_started').sandbox, /^appcontainer S-1-15-2-/);
    const wipe = at('workspace_wiped');
    assert.ok(at('worker_ended').seq < wipe.seq && wipe.removed && wipe.profileDeleted);
    assert.equal(fs.existsSync(wipe.workspace), false);
  }
}

// ---------- pure parsing: malformed or ungrounded model output is never an answer ----------

test('model output parsing never turns malformed, ungrounded or self-contradictory output into an answer', () => {
  const files = labelFiles(FILES.map((file) => ({ file, text: fs.readFileSync(file, 'utf8') })));
  const { system, user } = answerMessages({ question: Q1, files });
  assert.match(system, /ONLY the numbered lines/);
  assert.match(user, /F1:4 \| Version 2\.4 ships in the week of 9 March\./);
  assert.match(user, /F2:6 \| Week of 9 March/);
  for (const bad of ['not json at all', '', '{"status": "supported"', '["supported"]', '{"status":"maybe","answer":"x"}']) {
    const r = parseAnswer(bad, files);
    assert.equal(r.status, 'unclear', bad);
    assert.equal(r.answer, null);
    assert.deepEqual(r.evidence, []);
  }
  assert.equal(parseAnswer(JSON.stringify({ ...SUPPORTED, citations: [] }), files).status, 'unclear');
  assert.equal(parseAnswer(JSON.stringify({ ...SUPPORTED, answer: '' }), files).status, 'unclear');
  assert.equal(parseAnswer(JSON.stringify({ ...SUPPORTED, missing: ['the release week'] }), files).status, 'unclear');
  // A quote that is nowhere in the files is dropped, never repaired into evidence.
  assert.equal(parseAnswer(JSON.stringify({ ...SUPPORTED, citations: [{ file: 'F1', line: 4, quote: 'Version 2.4 is signed by Priya.' }] }), files).status, 'unclear');
  assert.equal(parseAnswer(JSON.stringify({ ...SUPPORTED, citations: [{ file: 'F9', line: 1, quote: 'x' }] }), files).status, 'unclear');
  // A real quote under a wrong line number is matched to the one line that holds it; the excerpt is the line itself.
  const fixed = parseAnswer(`Sure! \`\`\`json\n${JSON.stringify({ ...SUPPORTED, citations: [{ file: 'F2', line: 2, quote: 'Week of 9 March: Windows installer - Priya Natarajan' }] })}\n\`\`\``, files);
  assert.equal(fixed.status, 'supported');
  assert.deepEqual(fixed.evidence, [{ file: ROSTER, line: 6, excerpt: 'Week of 9 March: Windows installer - Priya Natarajan; macOS installer - Tomas Reyes.' }]);
  const unsupported = parseAnswer(JSON.stringify({ ...UNSUPPORTED, answer: 'made up', citations: SUPPORTED.citations }), files);
  assert.deepEqual([unsupported.status, unsupported.answer, unsupported.evidence], ['unsupported', null, []]);
  // Review verdicts: only a clear "supported" approves.
  assert.equal(parseJudgement('{"verdict":"supported","reason":"ok"}').verdict, 'supported');
  assert.equal(parseJudgement('{"verdict":"not supported","reason":"no"}').verdict, 'not_supported');
  for (const bad of ['yes', '{"verdict":"probably"}', '{"reason":"fine"}', '']) assert.equal(parseJudgement(bad).verdict, 'unclear');
  const judge = judgeMessages({ question: Q1, answer: 'x', evidence: [{ file: PLAN, line: 4, excerpt: 'Version 2.4 ships in the week of 9 March.' }] });
  assert.match(judge.user, /release-plan\.md line 4: Version 2\.4 ships/);
  assert.doesNotMatch(judge.user, /Tomas Reyes/); // the reviewer sees the cited lines only, not the whole files
});

test('the Ollama adapter only talks to loopback, with strict JSON at temperature 0, and passes the abort signal', async () => {
  assert.throws(() => createOllamaAdapter({ baseUrl: 'http://example.com:11434' }), { code: 'not_local' });
  assert.throws(() => createOllamaAdapter({ baseUrl: 'https://127.0.0.1:11434' }), { code: 'not_local' });
  let seen;
  const adapter = createOllamaAdapter({
    fetchImpl: async (url, init) => { seen = { url, init, body: JSON.parse(init.body) }; return { ok: true, json: async () => ({ message: { content: '{"a":1}' }, prompt_eval_count: 12, eval_count: 3 }) }; },
  });
  assert.equal(adapter.id, DEMO_MODEL_ID);
  assert.equal(adapter.demo, true);
  assert.match(adapter.label, /DEMO/);
  const controller = new AbortController();
  const out = await adapter.chat({ system: 's', user: 'u', maxTokens: 99, signal: controller.signal });
  assert.deepEqual(out, { text: '{"a":1}', promptTokens: 12, outputTokens: 3 });
  assert.equal(seen.url, 'http://127.0.0.1:11434/api/chat');
  assert.equal(seen.init.signal, controller.signal);
  assert.equal(seen.body.model, DEMO_MODEL_ID);
  assert.deepEqual([seen.body.format, seen.body.stream, seen.body.think, seen.body.options.temperature, seen.body.options.num_predict], ['json', false, false, 0, 99]);
});

// ---------- the model broker ----------

test('the Core brokers the model for a sandboxed worker that has no network of its own', { timeout: 30_000 }, async (t) => {
  let hits = 0;
  const server = http.createServer((req, res) => { hits++; res.end('{}'); });
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  t.after(() => server.close());
  const model = mockModel();
  // Node's permission model off on Windows: the AppContainer alone must stop the direct connection.
  const { core, neuronId, events } = setup(t, { model, coreOptions: { reasonerPath: PROBE, reasonerLibs: [], nodePermission: !SANDBOXED } });
  const { assignment } = core.assign(neuronId, { ...TASK, goal: JSON.stringify({ port: server.address().port, mode: 'once' }) });
  assert.equal(assignment.kind, 'reasoning');
  assert.deepEqual(assignment.modelBudget, DEFAULT_MODEL_BUDGET);
  const done = core.run(assignment.assignmentId);
  await until(events, (e) => e.type === 'worker_stderr' && e.text.includes('PROBE '));
  const out = tagged(events, 'PROBE');
  assert.equal(out.reason.ok, true, JSON.stringify(out));
  assert.equal(out.reason.data.text, '{"ok":true}');
  assert.equal(out.reason.data.model, 'mock-model');
  assert.equal(model.calls.length, 1);
  assert.equal(model.calls[0].user, 'Reply with {"ok": true}.');
  assert.ok(model.calls[0].signal instanceof AbortSignal);
  assert.ok(core.audit().some((e) => e.event === 'model_call' && e.assignmentId === assignment.assignmentId));
  assert.ok(core.audit().some((e) => e.event === 'model_result' && /delivered to worker/.test(e.reason)));
  if (SANDBOXED) {
    assert.ok(events.some((e) => e.type === 'sandbox' && e.phase === 'started' && /^S-1-15-2-/.test(e.sid)));
    assert.doesNotMatch(out.directFetch, /^HTTP/, 'the worker reached the host directly');
    assert.equal(hits, 0);
  }
  // An evidence assignment never gets model access, and a reasoning result is never accepted unreviewed.
  await core.emergencyStop(neuronId);
  await done;
});

test('an evidence (Milestone 1-3) assignment has no model access, and a reasoning assignment needs a model', { timeout: 30_000 }, async (t) => {
  const model = mockModel();
  const { core, neuronId, events } = setup(t, { model, coreOptions: { workerPath: PROBE, workerLibs: [] } });
  assert.throws(() => core.assign(neuronId, { ...TASK, candidates: ['x'], cues: ['y'] }), { code: 'bad_assignment' });
  assert.throws(() => core.assign(neuronId, { ...TASK, modelBudget: { worker: { maxCalls: 1e9, maxTokens: 'lots' } } }), { code: 'bad_assignment' });
  const evidence = { kind: 'evidence', goal: JSON.stringify({ mode: 'once' }), question: 'q', candidates: ['MIT'], cues: ['license'], allowedFiles: [OUTSIDE] };
  assert.throws(() => core.assign(neuronId, { ...evidence, modelBudget: {} }), { code: 'bad_assignment' });
  const bare = createNeuronCore();
  assert.throws(() => bare.assign(bare.register('evidence').neuronId, TASK), { code: 'model_unavailable' });
  const { assignment, credential } = core.assign(neuronId, evidence);
  // From outside the run's own channel: refused before anything else.
  assert.equal((await core.broker({ op: 'reason', credential, neuronId, assignmentId: assignment.assignmentId, system: 's', user: 'u' })).error, 'channel_mismatch');
  const done = core.run(assignment.assignmentId);
  await until(events, (e) => e.type === 'worker_stderr' && e.text.includes('PROBE '));
  assert.equal(tagged(events, 'PROBE').reason.error, 'no_model_access');
  assert.equal(model.calls.length, 0);
  await core.emergencyStop(neuronId);
  await done;
});

for (const kind of ['calls', 'tokens']) {
  test(`the per-assignment model budget (${kind}) stops a worker that loops on the model`, { timeout: 30_000 }, async (t) => {
    const model = mockModel({ probe: () => reply({ ok: true }, kind === 'tokens' ? [200, 200] : [10, 10]) });
    const { core, neuronId, events } = setup(t, { model, coreOptions: { reasonerPath: PROBE, reasonerLibs: [] } });
    const modelBudget = kind === 'calls' ? { worker: { maxCalls: 3, maxTokens: 100_000 } } : { worker: { maxCalls: 10, maxTokens: 400 } };
    const { assignment } = core.assign(neuronId, { ...TASK, goal: JSON.stringify({ mode: 'loop' }), modelBudget });
    assert.deepEqual(assignment.modelBudget.worker, modelBudget.worker);
    const done = core.run(assignment.assignmentId);
    await until(events, (e) => e.type === 'worker_stderr' && e.text.includes('LOOP '));
    const want = kind === 'calls' ? ['ok', 'ok', 'ok', 'model_budget_exhausted'] : ['ok', 'model_budget_exhausted'];
    assert.deepEqual(tagged(events, 'LOOP'), want);
    assert.equal(model.calls.length, want.length - 1);
    assert.ok(core.audit().some((e) => e.event === 'deny' && e.reason === 'model_budget_exhausted' && e.assignmentId === assignment.assignmentId));
    await core.emergencyStop(neuronId);
    await done;
  });
}

for (const stop of ['expiry', 'emergency_stop']) {
  test(`an in-flight model call is aborted, and its late response discarded, on ${stop}`, { timeout: 30_000 }, async (t) => {
    const gate = Promise.withResolvers();
    const reached = Promise.withResolvers();
    let signal;
    // A model that ignores the abort and answers late anyway, as an HTTP response racing the abort would.
    const model = mockModel({ probe: (req) => { signal = req.signal; reached.resolve(); return gate.promise; } });
    const { core, neuronId, events } = setup(t, { model, coreOptions: { reasonerPath: PROBE, reasonerLibs: [] } });
    const { assignment } = core.assign(neuronId, { ...TASK, goal: JSON.stringify({ mode: 'hang' }), ttlMs: stop === 'expiry' ? 3000 : 60_000 });
    const id = assignment.assignmentId;
    const done = core.run(id);
    await reached.promise;
    await until(events, (e) => e.type === 'worker_stderr' && e.text.includes('BUSY '));
    assert.equal(tagged(events, 'BUSY').error, 'model_busy'); // one call in flight per assignment side
    assert.equal(signal.aborted, false);
    if (stop === 'emergency_stop') await core.emergencyStop(neuronId);
    const ended = await done; // expiry: the Core's own timer ends the run while the model is still "answering"
    assert.equal(ended.reason, stop === 'expiry' ? 'expired' : 'emergency_stop');
    assert.equal(signal.aborted, true, 'the in-flight HTTP request was aborted');
    assert.ok(core.audit().some((e) => e.event === 'model_abort' && e.assignmentId === id));
    // Now the late answer arrives.
    gate.resolve(reply({ answer: 'LATE-ANSWER' }));
    const discarded = await until(events, (e) => e.type === 'model' && e.phase === 'discarded' && e.assignmentId === id);
    assert.equal(discarded.late, 'response');
    assert.equal(discarded.reason, stop === 'expiry' ? 'expired' : 'emergency_stop');
    const log = core.audit().filter((e) => e.assignmentId === id);
    assert.ok(log.some((e) => e.event === 'model_discard' && /late response discarded/.test(e.reason)));
    assert.ok(!log.some((e) => e.event === 'model_result'), 'never delivered');
    assert.ok(!stderrOf(events).includes('LATE-ANSWER') && !stderrOf(events).includes('GOT '), 'the worker never saw it');
    assert.equal(core.status(neuronId).pid, null);
    assert.equal((await core.broker({ op: 'reason', credential: 'x', neuronId, assignmentId: id })).ok, false);
  });
}

// ---------- the supervised reasoning Workforce ----------

test('two-file reasoning: Core-verified quotes + live Speaker review approval -> saved -> workspace wiped', { timeout: 30_000 }, async (t) => {
  const { core, griffin, neuronId, speaker, model } = setup(t, { askUser: async () => assert.fail('a supported answer must not escalate') });
  const result = await griffin.delegate(neuronId, TASK);
  assert.equal(result.outcome, 'supported', JSON.stringify({ result, audit: core.audit().slice(-10) }));
  assert.equal(result.answer, SUPPORTED.answer);
  assert.deepEqual(result.evidence.map((e) => [path.basename(e.file), e.line]), [['release-plan.md', 4], ['on-call-roster.md', 3], ['on-call-roster.md', 6]]);
  for (const e of result.evidence) assert.equal(e.excerpt, fs.readFileSync(e.file, 'utf8').split(/\r?\n/)[e.line - 1].trim());
  assert.deepEqual(model.calls.map((c) => c.purpose), ['answer', 'review']);
  assert.match(model.calls[0].user, /F1:4 \| Version 2\.4/); // the worker read both files through the Core
  assert.match(model.calls[1].user, /Claimed answer: Priya Natarajan/);
  assertSavedBeforeWipe(result);
  const saved = report(result);
  assert.ok(path.relative(dataPaths().dir, result.reportPath).startsWith(path.join('neurons', 'workforce', 'reports')));
  assert.equal(saved.review.mode, LIVE_REVIEW_MODE);
  assert.deepEqual([saved.review.model.id, saved.review.model.label, saved.model.id], ['mock-model', 'MOCK MODEL (test double)', 'mock-model']);
  assert.deepEqual(saved.review.judgements.map((j) => j.verdict), ['supported']);
  assert.ok(saved.review.checks.find((c) => c.check === 'core_quote_verification').ok);
  assert.deepEqual(saved.modelUsage, { worker: { calls: 1, tokens: 150 }, speaker: { calls: 1, tokens: 150 } });
  assert.deepEqual(saved.modelCalls.map((c) => [c.who, c.outcome]), [['worker', 'delivered'], ['speaker', 'delivered']]);
  assert.equal(result.reviewMode, LIVE_REVIEW_MODE);
  assert.deepEqual(griffin.reports.map((r) => r.answer), [SUPPORTED.answer]);
  assert.equal(core.speaker().speakerId, speaker.speakerId);
});

test('real, exact quotes that do not prove the claim: Core quote check passes, the Speaker rejects and escalates', { timeout: 30_000 }, async (t) => {
  let escalation;
  // Real lines about version 2.5 and the week of 20 April, cited for a claim about 2.4.
  const model = mockModel({
    answer: () => reply({ ...SUPPORTED, citations: [
      { file: 'F1', line: 5, quote: 'Version 2.5 is planned for the week of 20 April.' },
      { file: 'F2', line: 7, quote: 'Week of 20 April: Windows installer - Sam Whitfield; macOS installer - Priya Natarajan.' },
    ] }),
    review: () => reply({ verdict: 'not_supported', reason: 'the quotes are about version 2.5 and the macOS installer' }),
  });
  const { core, griffin, neuronId } = setup(t, { model, askUser: async (esc) => { escalation = esc; return { type: 'accept_unresolved' }; } });
  const result = await griffin.delegate(neuronId, TASK);
  assert.equal(result.outcome, 'unresolved', JSON.stringify(core.audit().slice(-10)));
  assert.equal(result.answer, null);
  assert.deepEqual(result.evidence, []);
  const saved = report(result);
  const first = saved.workerReports[0];
  assert.deepEqual([first.kind, first.verified], ['answer', true]); // every quote passed the Core's verbatim check
  assert.deepEqual(first.evidence.map((e) => e.line), [5, 7]);
  assert.deepEqual(saved.review.judgements.map((j) => j.verdict), ['not_supported']);
  assert.ok(saved.review.checks.find((c) => c.check === 'core_quote_verification').ok);
  assert.ok(saved.review.checks.filter((c) => c.check === 'excerpt_is_the_line').every((c) => c.ok));
  assert.equal(saved.review.checks.find((c) => c.check === 'live_model_review').ok, false);
  assert.match(escalation.issue, /live_model_review: not_supported/);
  assert.equal(escalation.captured.answer, SUPPORTED.answer); // the user sees what was rejected, labelled as such
  assert.deepEqual(model.calls.map((c) => c.purpose), ['answer', 'review']); // escalated, not re-asked
  assert.deepEqual(griffin.chain.filter((h) => /escalation|asks:|decides:|decision:/.test(h.what)).map((h) => [h.from, h.to]), [
    ['speaker', 'griffin'], ['griffin', 'user'], ['user', 'griffin'], ['griffin', 'speaker'],
  ]);
  assert.deepEqual(griffin.reports.map((r) => [r.outcome, r.answer]), [['unresolved', null]]);
  assertSavedBeforeWipe(result);
});

test('the Core refuses a "supported" report the live review did not approve, even from its own Speaker', { timeout: 30_000 }, async (t) => {
  const model = mockModel({ review: () => reply({ verdict: 'not_supported', reason: 'no' }) });
  const core = createNeuronCore({ model });
  const { neuronId } = core.register('evidence');
  t.after(() => core.emergencyStop(neuronId));
  const box = [];
  const { speakerId, credential } = core.registerSpeaker({ onReport: (m) => box.push(m) });
  const ask = (action, body) => core.speakerRequest({ speakerId, credential, action, ...body });
  const { assignment } = core.delegate(neuronId, TASK, () => false);
  const assignmentId = assignment.assignmentId;
  assert.equal((await ask('judge', { assignmentId })).error, 'bad_phase');
  assert.equal((await ask('brief', { assignmentId, goal: TASK.goal, files: assignment.allowedFiles })).ok, true);
  while (!box.some((m) => m.kind === 'result')) await new Promise((r) => setTimeout(r, 10));
  const captured = box.find((m) => m.kind === 'result').result;
  assert.equal(captured.verified, true);
  const report = { outcome: 'supported', answer: captured.answer, evidence: captured.evidence };
  const review = { mode: 'fixed-checks', checks: [] };
  assert.equal((await ask('save_report', { assignmentId, report, review })).error, 'report_not_verified'); // no review yet
  assert.equal((await ask('verify_claim', { assignmentId })).error, 'no_fixed_claim_check'); // the M3 shortcut doesn't apply
  const judged = await ask('judge', { assignmentId });
  assert.equal(judged.data.verdict, 'not_supported');
  assert.equal((await ask('save_report', { assignmentId, report, review })).error, 'report_not_verified');
  assert.equal((await ask('accept_handoff', { assignmentId })).error, 'report_not_saved');
  await core.emergencyStop(neuronId);
  assert.equal((await ask('judge', { assignmentId })).error, 'revoked');
  assert.equal((await ask('close', { assignmentId })).ok, true);
});

test('honest failure escalates to the user; decisions flow back down without ever widening access', { timeout: 30_000 }, async (t) => {
  const asked = [];
  const decisions = [
    { type: 'clarify', question: 'Who is on call?', allowedFiles: [OUTSIDE] }, // tries to add a file: refused
    { type: 'narrow', files: [OUTSIDE] }, // not an approved file: refused
    { type: 'clarify', question: 'Who is on call for the Windows installer in the week of 9 March?' },
  ];
  const model = mockModel({
    answer: (req, n) => (n === 1 ? reply(UNSUPPORTED) : reply({ ...SUPPORTED, answer: 'Priya Natarajan.', citations: [SUPPORTED.citations[2]] })),
  });
  const { core, griffin, neuronId } = setup(t, { model, askUser: async (esc) => { asked.push(esc); return decisions[asked.length - 1]; } });
  const result = await griffin.delegate(neuronId, { ...TASK, question: Q2 });
  assert.equal(result.outcome, 'supported', JSON.stringify(core.audit().slice(-12)));
  assert.equal(result.answer, 'Priya Natarajan.');
  assert.equal(asked.length, 3);
  assert.equal(asked[0].captured.kind, 'unsupported');
  assert.deepEqual(asked[0].approvedFiles, FILES);
  assert.deepEqual(asked[0].options, ['accept_unresolved', 'clarify', 'narrow', 'abort']);
  const refusals = core.audit().filter((e) => e.op === 'speaker_instruct' && e.event === 'deny').map((e) => e.reason);
  assert.deepEqual(refusals, ['scope_expansion', 'scope_expansion']);
  const saved = report(result);
  assert.deepEqual(saved.approvedFiles, FILES);
  assert.deepEqual(saved.scopeFiles, FILES);
  assert.equal(saved.activeQuestion, decisions[2].question);
  assert.equal(saved.question, Q2);
  assert.deepEqual(saved.decisions.map((d) => [d.type, d.by, d.question]), [['clarify', 'user, via griffin and speaker', decisions[2].question]]);
  assert.deepEqual(saved.workerReports.map((r) => r.kind), ['unsupported', 'answer']);
  assert.match(model.calls.filter((c) => c.purpose === 'answer')[1].user, /Question: Who is on call for the Windows installer in the week of 9 March\?/);
  const reads = core.audit().filter((e) => e.assignmentId === result.assignmentId && e.event === 'grant' && e.op === 'read').map((e) => e.file);
  assert.equal(reads.length, 4);
  assert.ok(reads.every((f) => FILES.map(redact).includes(f)), JSON.stringify(reads)); // audit paths are home-redacted
  assert.ok(!core.audit().some((e) => e.file === redact(OUTSIDE) && e.event === 'grant'));
  assertSavedBeforeWipe(result);
});

test('malformed model output becomes "unclear", never a supported answer, and the user can cancel', { timeout: 30_000 }, async (t) => {
  const model = mockModel({ answer: () => reply('Priya, probably. {not json') });
  const { core, griffin, neuronId } = setup(t, { model, askUser: async () => ({ type: 'abort' }) });
  const result = await griffin.delegate(neuronId, TASK);
  assert.equal(result.outcome, 'aborted', JSON.stringify(core.audit().slice(-10)));
  assert.equal(result.answer, null);
  const saved = report(result);
  assert.equal(saved.workerReports[0].kind, 'unclear');
  assert.match(saved.workerReports[0].notes, /not a JSON object/);
  assert.deepEqual(model.calls.map((c) => c.purpose), ['answer']); // nothing to review: no judge call
  assertSavedBeforeWipe(result);
});

test('a Speaker review in flight is aborted and discarded on emergency stop; nothing is recorded as a verdict', { timeout: 30_000 }, async (t) => {
  const gate = Promise.withResolvers();
  const reached = Promise.withResolvers();
  let signal;
  const model = mockModel({ review: (req) => { signal = req.signal; reached.resolve(); return gate.promise; } });
  const { core, griffin, neuronId, events } = setup(t, { model, askUser: async () => assert.fail('must not reach the user') });
  const done = griffin.delegate(neuronId, TASK);
  await reached.promise;
  await core.emergencyStop(neuronId);
  assert.equal(signal.aborted, true);
  gate.resolve(reply({ verdict: 'supported', reason: 'too late' }));
  const result = await done;
  assert.equal(result.outcome, 'ended_by_core');
  assert.equal(result.endedBy, 'emergency_stop');
  assert.equal(result.answer, null);
  await until(events, (e) => e.type === 'model' && e.phase === 'discarded' && e.who === 'speaker');
  const saved = report(result);
  assert.deepEqual(saved.review.judgements, []);
  assert.equal(saved.capturedUnconfirmed.kind, 'answer');
  assert.ok(core.audit().some((e) => e.event === 'model_discard' && /late response discarded \(emergency_stop\)/.test(e.reason)));
  assert.ok(!result.timeline.some((e) => e.event === 'handoff_accepted'));
  if (SANDBOXED) assert.ok(result.timeline.some((e) => e.event === 'workspace_wiped' && e.removed && e.profileDeleted));
});
