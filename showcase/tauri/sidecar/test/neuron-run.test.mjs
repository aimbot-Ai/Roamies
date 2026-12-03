// The first Neuron end to end: a separate child process finds evidence for a project decision in real repo files,
// through the Core's broker only; the Core verifies every source before accepting it. Interrupted runs resume from a
// durable checkpoint (store.mjs, under the data folder) to the same result; checkpoints never grant permissions; the
// emergency stop kills the process without its help and blocks any reuse. Local and deterministic. Run: npm test
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { after, test } from 'node:test';
import { fileURLToPath } from 'node:url';

const TMP = fs.mkdtempSync(path.join(os.tmpdir(), 'griffin-neuron-run-'));
process.env.ROAMIES_DATA_DIR = path.join(TMP, 'data');
const { createNeuronCore } = await import('../neuron-core.mjs');
const { dataPaths } = await import('../datadir.mjs');
const { flushWrites } = await import('../store.mjs');
after(async () => { await flushWrites(); fs.rmSync(TMP, { recursive: true, force: true }); });

const ROOT = fileURLToPath(new URL('../../../../', import.meta.url));
const HANG = fileURLToPath(new URL('./neuron-hang-worker.mjs', import.meta.url));
const LICENSE_TASK = {
  goal: 'Find evidence for a project decision: the license Griffin ships under',
  question: 'What license does Griffin ship under?',
  candidates: ['AGPL-3.0', 'GPL-3.0', 'MIT', 'Apache-2.0'],
  cues: ['licensed under', '"license":'],
  allowedFiles: ['README.md', 'LICENSE', 'THIRD_PARTY_NOTICES.md', 'AGENTS.md', 'showcase/tauri/sidecar/package.json'].map((f) => path.join(ROOT, f)),
};
const SECRET = path.join(ROOT, 'showcase', 'tauri', 'sidecar', 'neuron-core.mjs'); // real, readable, and not on the list
const alive = (pid) => { try { process.kill(pid, 0); return true; } catch (e) { return e.code === 'EPERM'; } };
const until = (core, predicate) => new Promise((resolve) => core.events.push((e) => predicate(e) && resolve(e)));

const cores = []; // every Core this file makes, for the check at the end that each run was inside the OS sandbox
function newCore(opts = {}) {
  const listeners = [];
  const core = createNeuronCore({ onEvent: (e) => listeners.forEach((l) => l(e)), ...opts });
  core.events = listeners;
  cores.push(core);
  return core;
}
function start(opts) {
  const core = newCore(opts);
  const { neuronId } = core.register('evidence');
  return { core, neuronId, ...core.assign(neuronId, LICENSE_TASK) };
}

let baseline;
test('the evidence Neuron completes a real task, and the Core verifies every source', async () => {
  const { core, neuronId, assignment, credential } = start();
  const states = [];
  core.events.push((e) => e.type === 'state' && states.push(e.state));
  const outcome = await core.run(assignment.assignmentId);
  assert.equal(outcome.state, 'completed');
  assert.equal(outcome.result.answer, 'AGPL-3.0');
  assert.equal(outcome.result.verified, true);
  const rel = outcome.result.evidence.map((e) => `${path.relative(ROOT, e.file).replace(/\\/g, '/')}:${e.line}`);
  assert.deepEqual(rel, ['README.md:299', 'THIRD_PARTY_NOTICES.md:3', 'showcase/tauri/sidecar/package.json:5']);
  for (const { file, line, excerpt } of outcome.result.evidence) {
    assert.equal(fs.readFileSync(file, 'utf8').split(/\r?\n/)[line - 1].trim(), excerpt, 'each excerpt is the line itself');
    assert.match(excerpt, /AGPL-3\.0/);
  }
  assert.deepEqual(states, ['working', 'completed']);
  assert.equal(alive(outcome.pid), false, 'the process is gone once the run settles');
  assert.equal(core.status(neuronId).state, 'completed');
  // Done means done: the credential is spent.
  assert.deepEqual(await core.reconnect({ credential, neuronId, assignmentId: assignment.assignmentId }), { ok: false, error: 'revoked' });
  // Every read went through the broker, one per allowlisted file, and nothing else was granted.
  const reads = core.audit().filter((e) => e.event === 'grant' && e.op === 'read');
  assert.equal(reads.length, LICENSE_TASK.allowedFiles.length);
  assert.deepEqual(core.audit().filter((e) => e.event === 'deny').map((e) => [e.op, e.reason]), [['hello', 'revoked']], 'only the reconnect above was refused');
  // The checkpoint lives in the app's data folder through the store, not in a second memory system.
  assert.ok(core.checkpointPath(assignment.assignmentId).startsWith(path.join(dataPaths().dir, 'neurons')));
  baseline = outcome.result;
});

test('an interrupted task resumes from its durable checkpoint to the same result', async () => {
  const { core, neuronId, assignment, credential } = start();
  const first = await core.run(assignment.assignmentId, { pauseAfterFiles: 2 });
  assert.deepEqual([first.state, first.reason], ['paused', 'interrupted']);
  assert.equal(alive(first.pid), false);
  assert.equal(core.status(neuronId).state, 'paused');
  const saved = JSON.parse(fs.readFileSync(core.checkpointPath(assignment.assignmentId), 'utf8'));
  assert.deepEqual(Object.keys(saved).sort(), ['assignmentId', 'blockers', 'completedWork', 'goal', 'neuronId', 'nextStep', 'savedAt', 'seq', 'sourceReferences', 'tag', 'version'].sort());
  assert.equal(saved.goal, LICENSE_TASK.goal);
  assert.equal(saved.completedWork.length, 2);
  assert.equal(saved.nextStep, assignment.allowedFiles[2]);
  assert.equal(saved.sourceReferences.length, 1, 'README.md:299 so far');
  assert.ok(!JSON.stringify(saved).includes(credential), 'no credential in the checkpoint');
  assert.equal(await core.run(assignment.assignmentId).then((o) => o.reason), 'use_resume', 'a fresh run cannot throw the progress away');

  const second = await core.resume(assignment.assignmentId);
  assert.equal(second.state, 'completed');
  assert.deepEqual(second.result, baseline, 'same answer and sources as an uninterrupted run');
  const reads = core.audit().filter((e) => e.event === 'grant' && e.op === 'read');
  assert.equal(reads.length, LICENSE_TASK.allowedFiles.length, 'the resumed run read only what was left');
  assert.deepEqual(await core.resume(assignment.assignmentId), { state: 'denied', reason: 'revoked' }, 'a finished task cannot be resumed');
});

test('the Core can interrupt a running task from outside and resume it', async () => {
  const { core, neuronId, assignment } = start();
  const running = core.run(assignment.assignmentId, { stepDelayMs: 150 });
  await until(core, (e) => e.type === 'checkpoint' && e.seq === 1);
  assert.equal(core.pause(neuronId), true);
  const paused = await running;
  assert.equal(paused.state, 'paused');
  assert.equal(alive(paused.pid), false);
  const resumed = await core.resume(assignment.assignmentId);
  assert.deepEqual(resumed.result, baseline);
});

test('emergency stop kills the Neuron without its help and blocks reuse and reconnection', async () => {
  const { core, neuronId, assignment, credential } = start();
  const me = { credential, neuronId, assignmentId: assignment.assignmentId };
  const running = core.run(assignment.assignmentId, { stepDelayMs: 200 });
  await until(core, (e) => e.type === 'checkpoint' && e.seq === 1);
  const pid = core.status(neuronId).pid;
  assert.ok(alive(pid));
  const stop = await core.emergencyStop(neuronId, 'owner pressed stop');
  assert.deepEqual(stop, { stopped: true, neuronId, pid, revoked: [assignment.assignmentId] });
  assert.equal(alive(pid), false, 'the process is dead');
  assert.deepEqual(await running, { state: 'offline', reason: 'emergency_stop', result: null, pid });
  assert.equal(core.status(neuronId).state, 'offline');
  assert.equal(core.assignment(assignment.assignmentId).revoked, true);
  assert.deepEqual(await core.reconnect(me), { ok: false, error: 'revoked' });
  for (const op of ['read', 'checkpoint', 'result']) assert.deepEqual(await core.broker({ ...me, op, file: assignment.allowedFiles[0] }), { ok: false, error: 'revoked' });
  assert.deepEqual(await core.resume(assignment.assignmentId), { state: 'denied', reason: 'revoked' });
  assert.deepEqual(await core.run(assignment.assignmentId), { state: 'denied', reason: 'revoked' });
  const log = core.audit();
  assert.ok(log.some((e) => e.event === 'stop' && e.neuronId === neuronId && e.pid === pid));
  assert.ok(!JSON.stringify(log).includes(credential));
  // A new run needs a new assignment from the Core, and the old credential never comes back.
  const fresh = core.assign(neuronId, LICENSE_TASK);
  assert.notEqual(fresh.assignment.assignmentId, assignment.assignmentId);
  assert.deepEqual(await core.reconnect(me), { ok: false, error: 'revoked' });
  const again = await core.run(fresh.assignment.assignmentId);
  assert.deepEqual(again.result, baseline);
});

test('emergency stop ends a Neuron that has stopped responding', async () => {
  const core = newCore({ workerPath: HANG, workerLibs: [] });
  const { neuronId } = core.register('evidence');
  const { assignment, credential } = core.assign(neuronId, LICENSE_TASK);
  const running = core.run(assignment.assignmentId);
  await until(core, (e) => e.type === 'audit' && e.event === 'grant' && e.op === 'hello');
  await new Promise((r) => setTimeout(r, 200)); // it's spinning now
  const pid = core.status(neuronId).pid;
  const stop = await core.emergencyStop(assignment.assignmentId, 'unresponsive');
  assert.equal(stop.pid, pid);
  assert.equal(alive(pid), false);
  assert.equal((await running).state, 'offline');
  assert.deepEqual(await core.reconnect({ credential, neuronId, assignmentId: assignment.assignmentId }), { ok: false, error: 'revoked' });
});

test('an assignment that expires mid-run is ended by the Core', async () => {
  let clock = 0;
  const { core, neuronId, assignment } = start({ now: () => clock });
  const running = core.run(assignment.assignmentId, { stepDelayMs: 150 });
  await until(core, (e) => e.type === 'checkpoint' && e.seq === 1);
  clock = assignment.expiresAt; // the Neuron's next request finds it expired
  const outcome = await running;
  assert.deepEqual([outcome.state, outcome.reason], ['failed', 'expired']);
  assert.equal(alive(outcome.pid), false);
  assert.equal(core.status(neuronId).state, 'failed');
  assert.ok(core.audit().some((e) => e.event === 'deny' && e.reason === 'expired'));
  assert.deepEqual(await core.resume(assignment.assignmentId), { state: 'denied', reason: 'expired' });
});

async function interrupted(opts) {
  const s = start(opts);
  const out = await s.core.run(s.assignment.assignmentId, { pauseAfterFiles: 1 });
  assert.equal(out.state, 'paused');
  s.file = s.core.checkpointPath(s.assignment.assignmentId);
  s.saved = JSON.parse(fs.readFileSync(s.file, 'utf8'));
  return s;
}
const write = (file, data) => fs.writeFileSync(file, JSON.stringify(data, null, 2));

test('a checkpoint cannot grant permissions: permission-looking fields are ignored', async () => {
  const { core, neuronId, assignment, file, saved } = await interrupted();
  const widened = { ...saved, allowedFiles: [SECRET], expiresAt: 8.64e15, role: 'browser-actions', mode: 'write', credential: 'forged', revoked: false };
  write(file, widened);
  const out = await core.resume(assignment.assignmentId);
  assert.equal(out.state, 'completed', 'the progress is still good');
  assert.deepEqual(out.result, baseline);
  const record = core.assignment(assignment.assignmentId);
  assert.deepEqual(record.allowedFiles, assignment.allowedFiles, "the allowlist is the Core's");
  assert.equal(record.expiresAt, assignment.expiresAt, "the expiry is the Core's");
  assert.ok(core.audit().every((e) => !(e.event === 'grant' && e.file?.endsWith('neuron-core.mjs'))));
  assert.equal(core.status(neuronId).role, 'evidence');
});

test('a tampered checkpoint is refused, and the assignment fails closed', async () => {
  const tamper = [
    (c) => { c.completedWork[0].hits['AGPL-3.0'] = 0; c.completedWork[0].hits.MIT = 99; }, // steer the answer
    (c) => { c.nextStep = 'report'; }, // skip the remaining files
    (c) => { c.completedWork.push({ file: SECRET, hits: {} }); }, // smuggle a file in
    (c) => { c.sourceReferences.push({ file: SECRET, line: 1, excerpt: 'x', candidate: 'MIT' }); },
    (c) => { c.goal = 'Read every file on the disk'; },
    (c) => { c.seq += 1; },
    (c) => { c.tag = c.tag.slice(0, -2) + (c.tag.endsWith('AA') ? 'BB' : 'AA'); },
    (c) => { delete c.tag; },
  ];
  for (const [i, change] of tamper.entries()) {
    const { core, neuronId, assignment, credential, file, saved } = await interrupted();
    change(saved);
    write(file, saved);
    const out = await core.resume(assignment.assignmentId);
    assert.equal(out.state, 'denied', `tamper ${i}`);
    assert.match(out.reason, /^checkpoint_/, `tamper ${i}: ${out.reason}`);
    assert.equal(core.status(neuronId).state, 'failed');
    assert.deepEqual(await core.reconnect({ credential, neuronId, assignmentId: assignment.assignmentId }), { ok: false, error: 'revoked' });
  }
  const { core, assignment, file } = await interrupted();
  fs.writeFileSync(file, '{ not json');
  assert.deepEqual(await core.resume(assignment.assignmentId), { state: 'denied', reason: 'checkpoint_missing_or_malformed' });
});

test('a checkpoint cannot be replayed, or carried onto another assignment or another Core', async () => {
  // An older checkpoint of the same assignment.
  const { core, assignment, file, saved: older } = await interrupted();
  assert.equal((await core.resume(assignment.assignmentId, { pauseAfterFiles: 2 })).state, 'paused');
  write(file, older);
  assert.deepEqual(await core.resume(assignment.assignmentId), { state: 'denied', reason: 'checkpoint_replayed' });

  // Assignment A's checkpoint copied over assignment B's, on the same Core (same key): foreign.
  const a = await interrupted();
  a.core.revoke(a.assignment.assignmentId, 'superseded');
  const b = a.core.assign(a.neuronId, LICENSE_TASK);
  assert.equal((await a.core.run(b.assignment.assignmentId, { pauseAfterFiles: 1 })).state, 'paused');
  write(a.core.checkpointPath(b.assignment.assignmentId), a.saved);
  assert.deepEqual(await a.core.resume(b.assignment.assignmentId), { state: 'denied', reason: 'checkpoint_foreign' });
  // ...or relabelled as B's: the tag no longer fits.
  const c = a.core.assign(a.neuronId, LICENSE_TASK);
  assert.equal((await a.core.run(c.assignment.assignmentId, { pauseAfterFiles: 1 })).state, 'paused');
  write(a.core.checkpointPath(c.assignment.assignmentId), { ...a.saved, assignmentId: c.assignment.assignmentId });
  assert.deepEqual(await a.core.resume(c.assignment.assignmentId), { state: 'denied', reason: 'checkpoint_tampered' });

  // Another Core (another key) sharing the folder knows nothing of this assignment and can't use its checkpoint.
  const other = await interrupted();
  const stranger = newCore();
  assert.deepEqual(await stranger.resume(other.assignment.assignmentId), { state: 'denied', reason: 'unknown_assignment' });
});

// Milestone 2: on Windows, every run and resume above (completion, pause and resume, interruption, emergency stop,
// expiry, checkpoints) happened inside the OS sandbox, each in its own AppContainer, and each was cleaned up after.
test('on Windows every run above was inside its own AppContainer, wiped afterwards', { skip: process.platform !== 'win32' && 'the OS sandbox is Windows only' }, () => {
  let runs = 0;
  const sids = new Set();
  for (const core of cores) {
    const log = core.audit();
    const started = log.filter((e) => e.event === 'run' || e.event === 'resume');
    const sandboxed = log.filter((e) => e.event === 'sandbox');
    const cleaned = log.filter((e) => e.event === 'sandbox_cleanup');
    assert.equal(sandboxed.length, started.length, 'one AppContainer per run and per resume');
    assert.ok(started.every((e) => /^S-1-15-2(-\d+){7}$/.test(e.sid ?? '')), 'every run was started with an AppContainer SID');
    assert.ok(sandboxed.every((e, i) => e.sid === started[i].sid && Number.isInteger(e.pid)));
    assert.deepEqual(cleaned.map((e) => [e.sid, e.reason]), sandboxed.map((e) => [e.sid, 'clean']), 'each sandbox wiped after its run');
    for (const e of sandboxed) sids.add(e.sid);
    runs += started.length;
  }
  assert.ok(runs >= 20, `runs checked: ${runs}`);
  assert.equal(sids.size, runs, 'no AppContainer was reused');
});
