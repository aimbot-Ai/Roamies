import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { after, test } from 'node:test';
import { fileURLToPath } from 'node:url';

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'griffin-speaker-test-'));
process.env.ROAMIES_DATA_DIR = path.join(tmp, 'data');
const { createNeuronCore } = await import('../neuron-core.mjs');
const { createGriffin, createSpeaker, REVIEW_MODE } = await import('../neuron-speaker.mjs');
const { claimSupport, decide, scanFile } = await import('../neuron-evidence.mjs');
const { dataPaths } = await import('../datadir.mjs');
const { flushWrites } = await import('../store.mjs');
after(async () => { await flushWrites(); fs.rmSync(tmp, { recursive: true, force: true }); });

const file = fileURLToPath(new URL('../package.json', import.meta.url));
const task = {
  goal: 'Find the license declared by the local sidecar package.',
  question: 'What license does the sidecar package declare?',
  candidates: ['AGPL-3.0', 'MIT'],
  cues: ['"license":'],
  allowedFiles: [file],
};
const accept = async () => ({ type: 'accept_unresolved' });
const report = (result) => JSON.parse(fs.readFileSync(result.reportPath, 'utf8'));

function setup(t, { coreOptions, askUser = accept, beforeHandoff } = {}) {
  const core = createNeuronCore(coreOptions);
  const { neuronId } = core.register('evidence');
  const griffin = createGriffin({ core, askUser });
  const speaker = createSpeaker({ core, griffin, beforeHandoff });
  t.after(() => core.emergencyStop(neuronId));
  return { core, griffin, neuronId, speaker };
}

function assertHandoff(result) {
  const events = result.timeline ?? [];
  const at = (name) => events.find((e) => e.event === name);
  const saved = at('report_saved');
  const accepted = at('handoff_accepted');
  assert.ok(saved?.seq < accepted?.seq && accepted.seq < at('worker_ended')?.seq);
  assert.ok(saved.mono <= accepted.mono);
  if (process.platform === 'win32') {
    assert.match(at('worker_started').sandbox, /^appcontainer S-1-15-2-/);
    const wipe = at('workspace_wiped');
    assert.ok(at('worker_ended').seq < wipe?.seq && accepted.mono <= wipe.mono);
    assert.equal(wipe.removed, true);
    assert.equal(wipe.profileDeleted, true);
    assert.equal(fs.existsSync(wipe.workspace), false);
  }
}

test('a single permanent Speaker is checked for identity, assignment, and scope', async () => {
  const core = createNeuronCore();
  const { neuronId } = core.register('evidence');
  const { speakerId, credential } = core.registerSpeaker();
  const ask = (action, body) => core.speakerRequest({ action, speakerId, credential, ...body });
  assert.throws(() => core.registerSpeaker(), { code: 'speaker_already_registered' });
  assert.equal((await ask('review_packet')).error, 'speaker_idle');
  const { assignment } = core.delegate(neuronId, task);
  const { assignmentId } = assignment;
  assert.throws(() => core.delegate(neuronId, task), { code: 'speaker_busy' });
  assert.equal((await ask('review_packet', { assignmentId, credential: 'forged' })).error, 'unknown_speaker');
  assert.equal((await ask('review_packet', { assignmentId: 'foreign' })).error, 'not_your_assignment');
  assert.equal((await ask('brief', { assignmentId, goal: task.goal, files: [import.meta.filename] })).error, 'scope_expansion');
  assert.equal((await ask('brief', { assignmentId, goal: task.goal, files: assignment.allowedFiles, ttlMs: 1 })).error, 'scope_expansion');
  assert.equal((await ask('brief', { assignmentId, goal: 'different goal', files: assignment.allowedFiles })).error, 'goal_mismatch');
  assert.equal((await core.run(assignmentId)).reason, 'supervised_by_speaker');
  await core.emergencyStop(neuronId);
  assert.equal((await ask('close', { assignmentId })).ok, true);
  assert.deepEqual([core.speaker().speakerId, core.speaker().idle], [speakerId, true]);
});

test('fixed checks reject negation and a candidate that is merely mentioned, and flag unequal conflicting evidence', () => {
  const cues = ['licensed under'];
  assert.equal(claimSupport('MIT', 'It is licensed under [MIT](LICENSE).', cues), 'supports');
  assert.notEqual(claimSupport('MIT', 'It is not licensed under MIT.', cues), 'supports');
  assert.notEqual(claimSupport('MIT', 'It is licensed under GPL-3.0, alongside the MIT dependency.', cues), 'supports');
  const candidates = ['MIT', 'GPL-3.0'];
  const found = scanFile(file, 'It is licensed under MIT.\nIt is licensed under GPL-3.0.\nIt is licensed under MIT.', { cues, candidates });
  assert.equal(decide([found], found.refs, candidates).status, 'unclear');
});

test('supported handoff is saved before acceptance and cleanup', { timeout: 15_000 }, async (t) => {
  let observed = false;
  const { core, griffin, neuronId, speaker } = setup(t, {
    askUser: async () => assert.fail('Supported evidence should not escalate'),
    beforeHandoff({ assignmentId, saved }) {
      observed = true;
      assert.equal(report({ reportPath: saved.path }).answer, 'AGPL-3.0');
      assert.equal(core.status(neuronId).state, 'waiting');
      assert.ok(!core.timeline(assignmentId).some((e) => e.event === 'workspace_wiped' || e.event === 'handoff_accepted'));
    },
  });
  assert.equal(griffin.receiveReport(core.principalOf(neuronId), {}).error, 'reporting_boundary');
  assert.equal(griffin.receiveReport({ speakerId: speaker.speakerId }, {}).error, 'reporting_boundary');
  const result = await griffin.delegate(neuronId, task);
  assert.equal(result.outcome, 'supported', JSON.stringify({ result, audit: core.audit().slice(-8) }));
  assert.equal(observed, true);
  assertHandoff(result);
  assert.ok(path.relative(dataPaths().dir, result.reportPath).startsWith('neurons' + path.sep));
  assert.equal(report(result).review.mode, REVIEW_MODE);
  assert.ok(report(result).notes.length);
  assert.deepEqual(griffin.reports.map((r) => r.answer), ['AGPL-3.0']);
});

test('unsupported answer reaches the user, refuses wider access, and closes with the same permanent Speaker', { timeout: 15_000 }, async (t) => {
  let asks = 0;
  const { core, griffin, neuronId, speaker } = setup(t, {
    askUser: async () => ++asks === 1
      ? { type: 'narrow', files: [import.meta.filename] }
      : { type: 'accept_unresolved' },
  });
  const supported = await griffin.delegate(neuronId, task);
  assert.equal(supported.outcome, 'supported', JSON.stringify(core.audit().slice(-8)));
  const result = await griffin.delegate(neuronId, { ...task, candidates: ['MIT', 'Apache-2.0'] });
  assert.equal(result.outcome, 'unresolved');
  assert.equal(result.answer, null);
  assert.deepEqual(result.evidence, []);
  assert.equal(asks, 2);
  assert.equal(report(result).workerReports[0].kind, 'unsupported');
  assert.equal(report(result).speakerId, speaker.speakerId);
  assert.deepEqual(report(result).scopeFiles, report(result).approvedFiles);
  assert.ok(core.audit().some((e) => e.op === 'speaker_instruct' && e.reason === 'scope_expansion'));
  assert.deepEqual(griffin.chain.filter((h) => /escalation|asks:|decides:|decision:/.test(h.what)).slice(-4).map((h) => [h.from, h.to]), [
    ['speaker', 'griffin'], ['griffin', 'user'], ['user', 'griffin'], ['griffin', 'speaker'],
  ]);
  assert.ok(result.timeline.some((e) => e.event === 'worker_ack' && e.decision === 'accept_unresolved'));
  assertHandoff(result);
  assert.equal(core.speaker().idle, true);
});

test('hostile real citation is rejected and direct reporting fails', { timeout: 15_000 }, async (t) => {
  const fixture = path.join(tmp, 'miscite.txt');
  fs.writeFileSync(fixture, 'It is not licensed under MIT.\n');
  const { core, griffin, neuronId } = setup(t, {
    coreOptions: { workerPath: fileURLToPath(new URL('./neuron-miscite-worker.mjs', import.meta.url)), workerLibs: [] },
  });
  const result = await griffin.delegate(neuronId, { ...task, allowedFiles: [fixture], cues: ['licensed under'] });
  assert.equal(result.outcome, 'unresolved', JSON.stringify(core.audit().slice(-8)));
  assert.equal(report(result).workerReports[0].kind, 'answer');
  assert.ok(report(result).review.checks.some((c) => c.check === 'line_supports_claim' && !c.ok));
  assert.ok(core.audit().filter((e) => e.reason === 'reporting_boundary').length >= 2);
  assert.deepEqual(griffin.reports.map((r) => r.answer), [null]);
  assertHandoff(result);
});

for (const stop of ['expiry', 'emergency_stop']) {
  test(`Core enforces ${stop} during outstanding review`, { timeout: 15_000 }, async (t) => {
    const reached = Promise.withResolvers();
    const decision = Promise.withResolvers();
    const { core, griffin, neuronId } = setup(t, { askUser: () => { reached.resolve(); return decision.promise; } });
    const done = griffin.delegate(neuronId, { ...task, candidates: ['MIT'], ttlMs: stop === 'expiry' ? 2000 : 10_000 });
    const early = await Promise.race([reached.promise, done]);
    assert.equal(early, undefined, JSON.stringify({ early, audit: core.audit().slice(-8) }));
    assert.ok(core.status(neuronId).pid);
    if (stop === 'emergency_stop') await core.emergencyStop(neuronId);
    const result = await done;
    assert.equal(result.outcome, 'ended_by_core');
    assert.equal(result.endedBy, stop === 'expiry' ? 'expired' : stop);
    assert.equal(core.status(neuronId).pid, null);
    assert.ok(result.timeline.some((e) => e.event === 'worker_ended' && !e.alive));
    if (process.platform === 'win32') assert.ok(result.timeline.some((e) => e.event === 'workspace_wiped' && e.removed && e.profileDeleted));
    assert.ok(!result.timeline.some((e) => e.event === 'handoff_accepted'));
    assert.ok(!griffin.chain.some((h) => h.from === 'user'));
    decision.resolve({ type: 'accept_unresolved' });
  });
}
