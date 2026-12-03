// Milestone 5: the Griffin window <-> Neuron Core bridge (griffin-task-bridge.mjs). Deterministic: a mock model (never
// Ollama) and an injected file picker (never a real dialog). On Windows the worker runs in the real AppContainer sandbox,
// exactly as in the app.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { after, test } from 'node:test';
import { fileURLToPath } from 'node:url';

const tmp = fs.realpathSync.native(fs.mkdtempSync(path.join(os.tmpdir(), 'griffin-bridge-test-')));
process.env.ROAMIES_DATA_DIR = path.join(tmp, 'data');
const bridgeModule = await import('../griffin-task-bridge.mjs');
const { createTaskBridge, checkTaskFile, validateApproval, REQUIRED_FILES, TASK_STATUSES } = bridgeModule;
const { createNeuronCore } = await import('../neuron-core.mjs');
const { flushWrites } = await import('../store.mjs');
after(async () => { await flushWrites(); fs.rmSync(tmp, { recursive: true, force: true }); });

const FIX = fileURLToPath(new URL('./fixtures/reasoning/', import.meta.url));
const [PLAN, ROSTER] = ['release-plan.md', 'on-call-roster.md'].map((f) => fs.realpathSync.native(path.join(FIX, f)));
const OTHER = fs.realpathSync.native(fileURLToPath(new URL('../package.json', import.meta.url)));
const Q1 = 'Who signs and publishes the Windows installer for version 2.4?';
const Q2 = 'On what date does the code-signing certificate used for the Windows installer expire?';
const SANDBOXED = process.platform === 'win32';

const reply = (v) => ({ text: JSON.stringify(v), promptTokens: 100, outputTokens: 50 });
const SUPPORTED = {
  facts_needed: ['week', 'person', 'duty'], missing: [], status: 'supported',
  answer: 'Priya Natarajan signs and publishes the Windows installer for version 2.4.',
  citations: [
    { file: 'F1', line: 4, quote: 'Version 2.4 ships in the week of 9 March.' },
    { file: 'F2', line: 3, quote: 'the on-call person signs and publishes that installer.' },
    { file: 'F2', line: 6, quote: 'Week of 9 March: Windows installer - Priya Natarajan; macOS installer - Tomas Reyes.' },
  ],
  reason: 'F1:4 gives the week, F2:6 the person, F2:3 the duty.',
};
const UNSUPPORTED = { facts_needed: ['certificate expiry date'], missing: ['certificate expiry date'], status: 'unsupported', answer: null, citations: [], reason: 'No line mentions a certificate.' };

function mockModel({ answer = () => reply(SUPPORTED), review = () => reply({ verdict: 'supported', reason: 'the lines prove it' }) } = {}) {
  const calls = [];
  return {
    id: 'mock-model', label: 'MOCK MODEL (test double)', disclaimer: 'test double', demo: true, provider: 'mock', calls,
    async available() { return { ok: true }; },
    async chat(req) {
      calls.push(req);
      const n = calls.filter((c) => c.purpose === req.purpose).length;
      return ({ answer, review })[req.purpose]?.(req, n) ?? reply({});
    },
  };
}

/** A bridge as the app builds it, with a recorded window and a scripted file dialog standing in for the owner's picks. */
function setup(t, { model = mockModel(), picks = [PLAN, ROSTER], checkModel = true } = {}) {
  const sent = [];
  let core;
  const bridge = createTaskBridge({
    send: (source, msg) => sent.push({ source, ...msg }), model, checkModel, ttlMs: 60_000,
    makeCore: (o) => (core = createNeuronCore(o)),
    pickFiles: async () => ({ paths: picks }),
  });
  t.after(async () => { const { core: c, neuronId } = bridge.internals(); if (c) await c.emergencyStop(neuronId); });
  const events = () => sent.filter((m) => m.type === 'griffin_task_event');
  const statuses = () => events().map((e) => e.status);
  const until = (pred, ms = 20_000) => new Promise((resolve, reject) => {
    const started = Date.now();
    const tick = () => { const e = events().find(pred); if (e) resolve(e); else if (Date.now() - started > ms) reject(new Error(`timed out; saw ${statuses().join(',')}`)); else setTimeout(tick, 10); };
    tick();
  });
  return { bridge, sent, events, statuses, until, model, core: () => core };
}

/** The window's requests, through the same handle() the sidecar's message loop calls. */
function request(env, type, data = {}) {
  const requestId = `r-${Math.random().toString(36).slice(2)}`;
  env.bridge.handle({ type, source: 'griffin', requestId, ...data });
  return new Promise((resolve, reject) => {
    const started = Date.now();
    const tick = () => {
      const r = env.sent.find((m) => m.type === `${type}_result` && m.requestId === requestId);
      if (r) resolve(r); else if (Date.now() - started > 10_000) reject(new Error(`no ${type} result`)); else setTimeout(tick, 5);
    };
    tick();
  });
}

async function approveBoth(env) {
  const picked = await request(env, 'griffin_task_pick');
  assert.deepEqual(picked.files.map((f) => f.path), [PLAN, ROSTER]);
  const ok = await request(env, 'griffin_task_approve', { files: [PLAN, ROSTER] });
  assert.deepEqual(ok.approved.map((f) => f.path), [PLAN, ROSTER]);
}

const order = (statuses, ...names) => {
  let at = -1;
  for (const n of names) {
    const i = statuses.indexOf(n, at + 1);
    assert.ok(i > at, `${n} after position ${at} in ${statuses.join(',')}`);
    at = i;
  }
};

// ---------- two-file approval ----------

test('approval takes exactly two distinct files the native dialog returned, each re-checked', () => {
  const home = path.join(tmp, 'home');
  fs.mkdirSync(path.join(home, '.ssh'), { recursive: true });
  const key = path.join(home, '.ssh', 'id_rsa');
  fs.writeFileSync(key, 'not a real key\n');
  const binary = path.join(tmp, 'blob.txt');
  fs.writeFileSync(binary, Buffer.from([0x41, 0x00, 0x42]));
  const big = path.join(tmp, 'big.txt');
  fs.writeFileSync(big, 'x'.repeat((2 << 20) + 1));
  const empty = path.join(tmp, 'empty.txt');
  fs.writeFileSync(empty, '');
  const dataFile = path.join(tmp, 'data', 'notes.txt');
  fs.mkdirSync(path.dirname(dataFile), { recursive: true });
  fs.writeFileSync(dataFile, 'griffin data\n');
  const opts = { home, dataDir: path.join(tmp, 'data') };
  const picked = [PLAN, ROSTER, OTHER, key, binary, big, empty, dataFile];

  assert.equal(REQUIRED_FILES, 2);
  assert.deepEqual(validateApproval([PLAN, ROSTER], picked, opts).files.map((f) => f.path), [PLAN, ROSTER]);
  assert.equal(validateApproval([PLAN], picked, opts).error, 'need_exactly_two');
  assert.equal(validateApproval([PLAN, ROSTER, OTHER], picked, opts).error, 'need_exactly_two');
  assert.equal(validateApproval('PLAN', picked, opts).error, 'need_exactly_two');
  assert.equal(validateApproval([PLAN, PLAN], picked, opts).error, 'duplicate');
  assert.equal(validateApproval([PLAN, OTHER], [PLAN, ROSTER], opts).error, 'not_picked', 'the page cannot approve a path the dialog never returned');
  assert.equal(validateApproval([PLAN, key], picked, opts).error, 'protected_file');
  assert.equal(validateApproval([PLAN, binary], picked, opts).error, 'binary');
  assert.equal(validateApproval([PLAN, big], picked, opts).error, 'too_large');
  assert.equal(validateApproval([PLAN, empty], picked, opts).error, 'empty');
  assert.equal(validateApproval([PLAN, dataFile], picked, opts).error, 'griffin_data');
  assert.equal(checkTaskFile(path.join(tmp, 'missing.txt'), opts).error, 'missing');
  assert.equal(checkTaskFile(tmp, opts).error, 'not_a_file');
  assert.equal(checkTaskFile('relative\\notes.txt', opts).error, 'relative_path');
  if (process.platform === 'win32') {
    assert.equal(checkTaskFile('\\\\server\\share\\a.txt', opts).error, 'device_or_unc_path');
    assert.equal(checkTaskFile(`${PLAN}:secret`, opts).error, 'stream_or_device');
  }
});

test('only the Griffin window drives tasks, and a question needs two approved files first', async (t) => {
  const env = setup(t);
  assert.equal(env.bridge.handle({ type: 'griffin_task_submit', source: 'overlay-0', requestId: 'x', question: Q1 }), true);
  assert.equal(env.bridge.handle({ type: 'griffin_task_event', source: 'griffin', requestId: 'x' }), true, 'outbound types are swallowed, not obeyed');
  assert.equal(env.bridge.handle({ type: 'turn_submit', source: 'griffin' }), false, 'other messages pass through');
  assert.equal(env.sent.length, 0, 'nothing answered to another window, and nothing started');
  assert.equal((await request(env, 'griffin_task_submit', { question: Q1 })).errorCode, 'files_not_approved');
  await request(env, 'griffin_task_pick');
  assert.equal((await request(env, 'griffin_task_approve', { files: [PLAN] })).errorCode, 'need_exactly_two');
  assert.equal((await request(env, 'griffin_task_submit', { question: Q1 })).errorCode, 'files_not_approved');
  assert.equal((await request(env, 'griffin_task_approve', { files: [PLAN, OTHER] })).errorCode, 'not_picked');
  await approveBoth(env);
  assert.equal((await request(env, 'griffin_task_submit', { question: '   ' })).errorCode, 'bad_question');
  assert.equal((await request(env, 'griffin_task_submit', { question: 'x'.repeat(501) })).errorCode, 'bad_question');
  assert.equal(env.bridge.internals().core, null, 'no Core, sandbox or model touched before a valid submit');
});

test('nothing can be approved or started while the file dialog is open, and a new pick drops the old approval', async (t) => {
  const dialogs = [];
  const bridge = createTaskBridge({ send: () => {}, model: mockModel(), pickFiles: () => { const d = Promise.withResolvers(); dialogs.push(d); return d.promise; } });
  t.after(async () => { const { core: c, neuronId } = bridge.internals(); if (c) await c.emergencyStop(neuronId); });
  const first = bridge.pick();
  assert.equal(bridge.approve([PLAN, ROSTER]).errorCode, 'picking');
  assert.equal(bridge.submit(Q1).errorCode, 'picking');
  assert.equal((await bridge.pick()).errorCode, 'picking', 'one dialog at a time');
  dialogs[0].resolve({ paths: [PLAN, ROSTER] });
  assert.deepEqual((await first).files.map((f) => f.path), [PLAN, ROSTER]);
  assert.ok(bridge.approve([PLAN, ROSTER]).approved);
  // Opening the dialog again withdraws the approval, even when the owner then cancels it.
  const second = bridge.pick();
  assert.equal(bridge.submit(Q1).errorCode, 'picking');
  dialogs[1].resolve({ cancelled: true });
  assert.deepEqual((await second).files, []);
  assert.equal(bridge.submit(Q1).errorCode, 'files_not_approved');
  assert.equal(bridge.approve([PLAN, ROSTER]).errorCode, 'not_picked');
  assert.equal(bridge.internals().core, null, 'nothing started');
});

// ---------- status events and the cited answer ----------

test('a two-file question: real Core status events, a cited answer, saved before the sandbox is wiped', { timeout: 60_000 }, async (t) => {
  const env = setup(t);
  await approveBoth(env);
  const accepted = await request(env, 'griffin_task_submit', { question: Q1 });
  assert.equal(accepted.accepted, true);
  const done = await env.until((e) => e.status === 'completed' || e.status === 'failed');
  assert.equal(done.status, 'completed', JSON.stringify(done.detail));
  const s = env.statuses();
  assert.ok(s.every((x) => TASK_STATUSES.includes(x)), s.join(','));
  order(s, 'checking_model', 'delegating', 'worker_running', 'model_reasoning', 'speaker_reviewing', 'saved', 'wiped', 'completed');
  assert.ok(env.events().every((e) => e.source === 'griffin' && e.taskId === accepted.taskId));
  const { detail } = done;
  assert.equal(detail.outcome, 'supported');
  assert.equal(detail.answer, SUPPORTED.answer);
  assert.deepEqual(detail.citations.map((c) => [c.file, c.line]), [[PLAN, 4], [ROSTER, 3], [ROSTER, 6]]);
  for (const c of detail.citations) assert.equal(fs.readFileSync(c.file, 'utf8').split(/\r?\n/)[c.line - 1].trim(), c.excerpt);
  const saved = JSON.parse(fs.readFileSync(detail.reportPath, 'utf8'));
  assert.equal(saved.outcome, 'supported');
  assert.deepEqual(saved.approvedFiles, [PLAN, ROSTER]);
  assert.equal(saved.review.mode, 'live-model');
  const running = env.events().find((e) => e.status === 'worker_running' && e.detail.appContainer);
  if (SANDBOXED) assert.match(running.detail.appContainer, /^S-1-15-2-/);
  const wiped = env.events().find((e) => e.status === 'wiped');
  if (SANDBOXED) assert.ok(wiped.detail.removed && wiped.detail.profileDeleted);
  // Both model calls went through the Core: the worker's answer and the Speaker's review.
  assert.deepEqual(env.model.calls.map((c) => c.purpose), ['answer', 'review']);
  // One approval, one task: the next question needs the owner's approval again.
  assert.equal((await request(env, 'griffin_task_submit', { question: Q1 })).errorCode, 'files_not_approved');
  const state = await request(env, 'griffin_task_state');
  assert.equal(state.task.status, 'completed');
  assert.equal(state.approved, null);
});

// ---------- escalation: the owner's decision round trip ----------

test('escalation: the window gets a real decision prompt; a wider file is refused; a clarified question runs over the same files', { timeout: 60_000 }, async (t) => {
  const model = mockModel({ answer: (req, n) => (n === 1 ? reply(UNSUPPORTED) : reply(SUPPORTED)) });
  const env = setup(t, { model });
  await approveBoth(env);
  const { taskId } = await request(env, 'griffin_task_submit', { question: Q2 });
  const ask = await env.until((e) => e.status === 'waiting_for_decision');
  const d = ask.detail;
  assert.deepEqual(d.options, ['accept_unresolved', 'clarify', 'narrow', 'abort']);
  assert.deepEqual(d.approvedFiles.map((f) => f.path), [PLAN, ROSTER]);
  assert.equal(d.captured.kind, 'unsupported');
  assert.equal(d.question, Q2);
  // Nothing is decided for the owner: the run waits.
  await new Promise((r) => setTimeout(r, 300));
  assert.equal(env.statuses().at(-1), 'waiting_for_decision');
  // Refused before it reaches the Speaker: a wrong escalation, a file outside the approval, a bad type.
  assert.equal((await request(env, 'griffin_task_decide', { taskId, escalationId: 'nope', decision: { type: 'abort' } })).errorCode, 'no_open_decision');
  assert.equal((await request(env, 'griffin_task_decide', { taskId, escalationId: d.escalationId, decision: { type: 'narrow', file: OTHER } })).errorCode, 'scope_expansion');
  assert.equal((await request(env, 'griffin_task_decide', { taskId, escalationId: d.escalationId, decision: { type: 'grant_more' } })).errorCode, 'bad_decision');
  assert.equal((await request(env, 'griffin_task_decide', { taskId, escalationId: d.escalationId, decision: { type: 'clarify', question: '' } })).errorCode, 'bad_question');
  const Q3 = 'Who signs and publishes the Windows installer for version 2.4?';
  const sent = await request(env, 'griffin_task_decide', { taskId, escalationId: d.escalationId, decision: { type: 'clarify', question: Q3 } });
  assert.deepEqual(sent, { type: 'griffin_task_decide_result', requestId: sent.requestId, source: 'griffin', sent: true, decision: 'clarify' });
  const done = await env.until((e) => e.status === 'completed' || e.status === 'failed');
  assert.equal(done.detail.outcome, 'supported', JSON.stringify(done.detail));
  order(env.statuses(), 'waiting_for_decision', 'decision_sent', 'decision_applied', 'model_reasoning', 'speaker_reviewing', 'saved', 'wiped', 'completed');
  // The clarified question reached the worker's second model call; the files stayed the two approved ones.
  assert.match(model.calls.filter((c) => c.purpose === 'answer')[1].user, /Question: Who signs and publishes/);
  const saved = JSON.parse(fs.readFileSync(done.detail.reportPath, 'utf8'));
  assert.deepEqual(saved.approvedFiles, [PLAN, ROSTER]);
  assert.ok(saved.scopeFiles.every((f) => [PLAN, ROSTER].includes(f)));
  const decision = saved.decisions.find((x) => x.type === 'clarify');
  assert.equal(decision.by, 'user, via griffin and speaker');
  assert.equal(decision.question, Q3);
  // The Core never granted a read outside the approval.
  const { core, neuronId } = env.bridge.internals();
  assert.ok(core.audit().filter((e) => e.event === 'grant' && e.op === 'read').every((e) => [PLAN, ROSTER].some((f) => e.file?.endsWith(path.basename(f)))));
  assert.ok(neuronId);
});

test('escalation: "accept as unresolved" and "narrow to one approved file" flow back down; no answer is recorded', { timeout: 60_000 }, async (t) => {
  const model = mockModel({ answer: () => reply(UNSUPPORTED) });
  const env = setup(t, { model });
  await approveBoth(env);
  const { taskId } = await request(env, 'griffin_task_submit', { question: Q2 });
  const first = await env.until((e) => e.status === 'waiting_for_decision');
  assert.equal((await request(env, 'griffin_task_decide', { taskId, escalationId: first.detail.escalationId, decision: { type: 'narrow', file: ROSTER } })).sent, true);
  const second = await env.until((e) => e.status === 'waiting_for_decision' && e.detail.escalationId !== first.detail.escalationId);
  assert.deepEqual(second.detail.scope.map((f) => f.path), [ROSTER], 'narrowed to one of the same files');
  assert.deepEqual(second.detail.approvedFiles.map((f) => f.path), [PLAN, ROSTER], 'the approval itself never changes');
  assert.equal((await request(env, 'griffin_task_decide', { taskId, escalationId: second.detail.escalationId, decision: { type: 'accept_unresolved' } })).sent, true);
  const done = await env.until((e) => e.status === 'completed' || e.status === 'failed');
  assert.equal(done.detail.outcome, 'unresolved');
  assert.equal(done.detail.answer, null);
  assert.deepEqual(done.detail.citations, []);
  const saved = JSON.parse(fs.readFileSync(done.detail.reportPath, 'utf8'));
  assert.equal(saved.outcome, 'unresolved');
  assert.equal(saved.answer, null);
  assert.deepEqual(saved.decisions.map((x) => [x.type, x.by]), [['narrow', 'user, via griffin and speaker'], ['accept_unresolved', 'user, via griffin and speaker']]);
  order(env.statuses(), 'decision_applied', 'saved', 'wiped', 'completed');
});

// ---------- Stop -> the Core's emergency stop ----------

test('Stop during a live model call: emergencyStop kills the worker, aborts the request, discards the late answer, saves no answer', { timeout: 60_000 }, async (t) => {
  const gate = Promise.withResolvers();
  const reached = Promise.withResolvers();
  let signal;
  // A model that ignores the abort and answers late anyway, as an HTTP response racing the abort would.
  const model = mockModel({ answer: (req) => { signal = req.signal; reached.resolve(); return gate.promise; } });
  const env = setup(t, { model });
  await approveBoth(env);
  const { taskId } = await request(env, 'griffin_task_submit', { question: Q1 });
  await reached.promise;
  await env.until((e) => e.status === 'model_reasoning');
  const { core, neuronId, task } = env.bridge.internals();
  const assignmentId = task.assignmentId;
  const pid = core.status(neuronId).pid;
  assert.ok(pid);
  assert.equal(signal.aborted, false);

  const stopped = await request(env, 'griffin_task_stop');
  assert.equal(stopped.stopped, true);
  assert.equal(stopped.pid, pid);
  assert.deepEqual(stopped.revoked, [assignmentId]);
  assert.equal(signal.aborted, true, 'the in-flight model request was aborted');
  assert.equal(core.status(neuronId).pid, null, 'the worker is gone');
  if (SANDBOXED) {
    let alive = true;
    try { process.kill(pid, 0); } catch { alive = false; }
    assert.equal(alive, false, 'the Job Object took the worker down');
  }
  // The late answer arrives after the stop.
  gate.resolve(reply(SUPPORTED));
  const late = await env.until((e) => e.status === 'late_response_discarded');
  assert.equal(late.detail.reason, 'emergency_stop');
  assert.equal(late.detail.late, 'response');
  const done = await env.until((e) => e.status === 'stopped' || e.status === 'completed' || e.status === 'failed');
  assert.equal(done.status, 'stopped');
  assert.equal(done.detail.answerSaved, false);
  assert.equal(done.taskId, taskId);
  assert.ok(!env.statuses().includes('completed'));
  order(env.statuses(), 'model_reasoning', 'stopping', 'model_call_aborted', 'stopped');
  // Nothing late was saved: the only record is the Core's closure, with no answer and no evidence.
  const record = JSON.parse(fs.readFileSync(done.detail.reportPath, 'utf8'));
  assert.equal(record.outcome, 'ended_by_core');
  assert.equal(record.endedBy, 'emergency_stop');
  assert.equal(record.answer, null);
  assert.deepEqual(record.evidence, []);
  assert.equal(JSON.stringify(record).includes(SUPPORTED.answer), false);
  const log = core.audit().filter((e) => e.assignmentId === assignmentId);
  assert.ok(log.some((e) => e.event === 'model_discard' && /late response discarded \(emergency_stop\)/.test(e.reason)));
  assert.ok(!log.some((e) => e.event === 'model_result'), 'the late answer was never delivered');
  // Reconnect is blocked: the assignment is revoked for good.
  assert.equal((await core.reconnect({ credential: 'x'.repeat(43), neuronId, assignmentId })).ok, false);
  assert.equal(core.assignment(assignmentId).revoked, true);
  // A second Stop has nothing to stop, and a new task needs a new approval.
  assert.equal((await request(env, 'griffin_task_stop')).errorCode, 'no_task');
  assert.equal((await request(env, 'griffin_task_submit', { question: Q1 })).errorCode, 'files_not_approved');
});

test('Stop while the owner is being asked: the prompt is withdrawn and nothing is saved as an answer', { timeout: 60_000 }, async (t) => {
  const env = setup(t, { model: mockModel({ answer: () => reply(UNSUPPORTED) }) });
  await approveBoth(env);
  const { taskId } = await request(env, 'griffin_task_submit', { question: Q2 });
  const ask = await env.until((e) => e.status === 'waiting_for_decision');
  assert.equal((await request(env, 'griffin_task_stop')).stopped, true);
  const done = await env.until((e) => e.status === 'stopped');
  assert.equal(done.detail.answerSaved, false);
  assert.equal((await request(env, 'griffin_task_decide', { taskId, escalationId: ask.detail.escalationId, decision: { type: 'accept_unresolved' } })).errorCode, 'no_open_decision');
  const record = JSON.parse(fs.readFileSync(done.detail.reportPath, 'utf8'));
  assert.equal(record.outcome, 'ended_by_core');
  assert.equal(record.answer, null);
});

test('a local model that is not running fails the task honestly, before any sandbox starts', async (t) => {
  const model = { ...mockModel(), available: async () => ({ ok: false, error: 'ECONNREFUSED' }) };
  const env = setup(t, { model });
  await approveBoth(env);
  await request(env, 'griffin_task_submit', { question: Q1 });
  const done = await env.until((e) => e.status === 'failed');
  assert.equal(done.detail.reason, 'model_unavailable');
  assert.ok(!env.statuses().includes('worker_running'));
  assert.equal(model.calls.length, 0);
});

// ---------- packaging: the app ships what the Core starts ----------

test('the sidecar bundle ships every worker script the Neuron Core starts by file', () => {
  const sidecar = fileURLToPath(new URL('..', import.meta.url));
  const core = fs.readFileSync(path.join(sidecar, 'neuron-core.mjs'), 'utf8');
  const bundle = fs.readFileSync(path.join(sidecar, 'bundle.sh'), 'utf8');
  const started = [...core.matchAll(/new URL\('\.\/([\w-]+\.mjs)', import\.meta\.url\)/g)].map((m) => m[1]);
  assert.deepEqual(started.sort(), ['neuron-evidence.mjs', 'neuron-reason-worker.mjs', 'neuron-reasoning.mjs', 'neuron-worker.mjs']);
  const copied = bundle.split('\n').find((l) => l.startsWith('cp neuron-'));
  for (const f of started) assert.ok(copied?.includes(f), `bundle.sh copies ${f} into dist/`);
  // And the sidecar answers the window through the bridge.
  const sidekick = fs.readFileSync(path.join(sidecar, 'sidekick.mjs'), 'utf8');
  assert.match(sidekick, /if \(taskBridge\.handle\(m\)\) return;/);
});
