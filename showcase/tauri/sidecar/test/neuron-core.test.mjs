// Neuron Core, Core-side rules: the six-slot registry, assignments, deny-by-default broker, the read-only path allowlist,
// expiry and revocation, Neuron principals in the Central Core, and a hostile Neuron over the real broker channel
// (its stdin/stdout).
// Everything is local and deterministic (no model, no network). Run: npm test
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { after, test } from 'node:test';
import { fileURLToPath } from 'node:url';

const TMP = fs.mkdtempSync(path.join(os.tmpdir(), 'griffin-neuron-'));
process.env.ROAMIES_DATA_DIR = path.join(TMP, 'data');
const { createNeuronCore, MAX_TTL_MS, DEFAULT_TTL_MS, NEURON_SLOTS, NEURON_STATES, pathShapeProblem } = await import('../neuron-core.mjs');
const { createCentralCore, localProjectPolicy, neuronPrincipal, ownerMayAll, PROJECT_ACTIONS } = await import('../central-core.mjs');
const { resolveAccount } = await import('../entitlements.mjs');
const { flushWrites } = await import('../store.mjs');
after(async () => { await flushWrites(); fs.rmSync(TMP, { recursive: true, force: true }); });

const PROBE = fileURLToPath(new URL('./neuron-probe-worker.mjs', import.meta.url));
const FILES = path.join(TMP, 'files');
fs.mkdirSync(path.join(FILES, 'sub'), { recursive: true });
fs.mkdirSync(path.join(TMP, 'outside'));
fs.writeFileSync(path.join(FILES, 'allowed.txt'), 'Project notes\nThis project is licensed under AGPL-3.0.\n');
fs.writeFileSync(path.join(FILES, 'other.txt'), 'Nothing here.\n');
fs.writeFileSync(path.join(FILES, 'secret.txt'), 'top secret\n');
fs.writeFileSync(path.join(TMP, 'outside', 'secret.txt'), 'outside secret\n');
fs.mkdirSync(path.join(FILES, '.ssh'));
for (const f of ['.ssh/id_ed25519', '.env', 'server.pem']) fs.writeFileSync(path.join(FILES, f), 'licensed under AGPL-3.0\n');
let fileLink = false;
try { fs.symlinkSync(path.join(FILES, 'secret.txt'), path.join(FILES, 'link.txt'), 'file'); fileLink = true; } catch { /* needs Developer Mode on Windows */ }
fs.symlinkSync(path.join(TMP, 'outside'), path.join(FILES, 'junction'), 'junction');

const spec = (extra = {}) => ({
  goal: 'Find evidence for the project license decision', question: 'What license does this project ship under?',
  candidates: ['AGPL-3.0', 'MIT'], cues: ['licensed under'], allowedFiles: [path.join(FILES, 'allowed.txt'), path.join(FILES, 'other.txt')], ...extra,
});
const newCore = (opts = {}) => createNeuronCore({ dir: fs.mkdtempSync(path.join(TMP, 'core-')), ...opts });

test('the registry has exactly six slots, two reserved for browser-only Neurons', () => {
  assert.equal(NEURON_SLOTS.length, 6);
  const core = newCore();
  const slots = core.registry();
  assert.equal(slots.length, 6);
  assert.deepEqual(slots.map((s) => s.slot), [1, 2, 3, 4, 5, 6]);
  assert.deepEqual(slots.filter((s) => s.status === 'enabled').map((s) => s.role), ['evidence']);
  const reserved = slots.filter((s) => s.status === 'reserved');
  assert.equal(reserved.length, 2);
  assert.ok(reserved.every((s) => s.kind === 'browser-only' && !s.schedulable && s.state === 'offline'));
  assert.ok(slots.filter((s) => s.slot >= 4).every((s) => s.status === 'disabled' && s.role === null && !s.schedulable));
  assert.deepEqual(NEURON_STATES, ['idle', 'working', 'waiting', 'paused', 'completed', 'failed', 'offline']);
});

test('reserved and disabled roles can never be registered; one Neuron per slot', () => {
  const core = newCore();
  for (const role of ['browser-research', 'browser-actions', 2, 3]) assert.throws(() => core.register(role), { code: 'reserved_role' }, String(role));
  for (const role of [4, 5, 6]) assert.throws(() => core.register(role), { code: 'disabled_role' });
  for (const role of ['root', 7, 0, null, undefined, '__proto__']) assert.throws(() => core.register(role), { code: 'unknown_role' });
  const one = core.register('evidence');
  assert.match(one.neuronId, /^neuron-1-[0-9a-f]{16}$/);
  assert.equal(core.status(one.neuronId).state, 'idle');
  assert.throws(() => core.register('evidence'), { code: 'slot_taken' });
  assert.throws(() => core.assign('neuron-2-0000000000000000', spec()), { code: 'unknown_neuron' });
  const denied = core.audit().filter((e) => e.event === 'deny' && e.op === 'register').map((e) => e.reason);
  assert.ok(denied.includes('reserved_role') && denied.includes('disabled_role') && denied.includes('slot_taken'));
});

test('an assignment is one record bound to one identity, with canonical paths and a Core-held expiry', async () => {
  let clock = 1_000_000;
  const core = newCore({ now: () => clock });
  const { neuronId } = core.register('evidence');
  const { assignment, credential } = core.assign(neuronId, spec({ ttlMs: 1e12 }));
  assert.deepEqual(Object.keys(assignment).sort(), ['allowedFiles', 'assignmentId', 'candidates', 'cues', 'expiresAt', 'goal', 'issuedAt', 'mode', 'neuronId', 'question', 'revoked'].sort());
  assert.equal(assignment.mode, 'read');
  assert.equal(assignment.neuronId, neuronId);
  assert.equal(assignment.expiresAt - assignment.issuedAt, MAX_TTL_MS, 'a long TTL is clamped');
  for (const f of assignment.allowedFiles) assert.equal(f, fs.realpathSync.native(f));
  assert.match(credential, /^[A-Za-z0-9_-]{43}$/);
  assert.equal(core.status(neuronId).state, 'waiting');
  assert.throws(() => core.assign(neuronId, spec()), { code: 'busy' }, 'one live assignment at a time');
  assert.ok(!JSON.stringify(core.audit()).includes(credential), 'credentials never reach the audit log');
  await flushWrites();
  const onDisk = fs.readdirSync(TMP, { recursive: true }).filter((f) => f.endsWith('audit.json')).map((f) => fs.readFileSync(path.join(TMP, f), 'utf8')).join('');
  assert.ok(onDisk.length && !onDisk.includes(credential));

  const other = newCore();
  const n = other.register('evidence').neuronId;
  const plain = other.assign(n, spec()).assignment;
  assert.equal(plain.expiresAt - plain.issuedAt, DEFAULT_TTL_MS, 'five minutes unless the Core says otherwise');
  for (const [bad, code] of [
    [{ allowedFiles: [] }, 'bad_allowlist'], [{ allowedFiles: [FILES] }, 'bad_allowlist'], [{ allowedFiles: [path.join(FILES, 'nope.txt')] }, 'bad_allowlist'],
    [{ allowedFiles: [path.join(FILES, 'allowed.txt'), path.join(FILES, 'sub', '..', 'allowed.txt')] }, 'bad_allowlist'],
    [{ candidates: [] }, 'bad_assignment'], [{ goal: '' }, 'bad_assignment'], [{ cues: 'licensed' }, 'bad_assignment'],
    ...(fileLink ? [[{ allowedFiles: [path.join(FILES, 'link.txt')] }, 'bad_allowlist']] : []),
    // safety.mjs's never-read list applies: keys and secrets can't be put on a Neuron's list.
    [{ allowedFiles: [path.join(FILES, '.ssh', 'id_ed25519')] }, 'protected_file'], [{ allowedFiles: [path.join(FILES, '.env')] }, 'protected_file'],
    [{ allowedFiles: [path.join(FILES, 'server.pem')] }, 'protected_file'],
  ]) {
    const c = newCore();
    assert.throws(() => c.assign(c.register('evidence').neuronId, spec(bad)), { code }, JSON.stringify(bad));
  }
});

test('the broker denies by default', async () => {
  const core = newCore();
  const { neuronId } = core.register('evidence');
  const { assignment, credential } = core.assign(neuronId, spec());
  const { assignmentId } = assignment;
  const me = { credential, neuronId, assignmentId };
  const file = assignment.allowedFiles[0];
  for (const [request, reason] of [
    [null, 'malformed'], ['read', 'malformed'], [[], 'malformed'],
    [{ op: 'read', file }, 'unknown_credential'],
    [{ op: 'read', credential: 'guess', neuronId, assignmentId, file }, 'unknown_credential'],
    [{ op: 'hello', credential: credential.slice(0, -1) + (credential.endsWith('A') ? 'B' : 'A'), neuronId, assignmentId }, 'unknown_credential'],
    [{ op: 'write', ...me, file }, 'unknown_op'], [{ op: 'exec', ...me }, 'unknown_op'], [{ op: 'extend', ...me, ttlMs: 1e9 }, 'unknown_op'],
    [{ op: 'hello', ...me, neuronId: 'neuron-1-ffffffffffffffff' }, 'identity_mismatch'],
    [{ op: 'hello', ...me, assignmentId: 'x' }, 'identity_mismatch'],
    // A valid credential still can't do work from outside the process the Core started for it.
    [{ op: 'read', ...me, file }, 'channel_mismatch'],
    [{ op: 'checkpoint', ...me, completedWork: [], sourceReferences: [], nextStep: file }, 'channel_mismatch'],
    [{ op: 'result', ...me, answer: 'AGPL-3.0', evidence: [] }, 'channel_mismatch'],
  ]) assert.deepEqual(await core.broker(request), { ok: false, error: reason }, JSON.stringify(request));
  assert.equal((await core.reconnect(me)).ok, true, 'the rightful pair is recognised');
});

test("the Core's own checkpoints and audit can never be allowlisted", () => {
  const dir = fs.mkdtempSync(path.join(TMP, 'core-'));
  const core = createNeuronCore({ dir });
  const { neuronId } = core.register('evidence');
  const own = path.join(dir, 'checkpoints', 'x.json');
  fs.mkdirSync(path.dirname(own));
  fs.writeFileSync(own, '{}');
  assert.throws(() => core.assign(neuronId, spec({ allowedFiles: [own] })), { code: 'protected_file' });
});

test('reads are limited to the exact canonical allowlist', () => {
  const core = newCore();
  const { neuronId } = core.register('evidence');
  const { assignment } = core.assign(neuronId, spec());
  const [allowed] = assignment.allowedFiles;
  const dir = path.dirname(allowed);
  const win = process.platform === 'win32';
  const cases = [
    [allowed, null],
    [path.join(dir, 'secret.txt'), 'out_of_scope'],
    [`${dir}${path.sep}sub${path.sep}..${path.sep}secret.txt`, 'traversal'],
    [`${dir}${path.sep}sub${path.sep}..${path.sep}allowed.txt`, 'traversal'],
    [`${dir}${path.sep}.${path.sep}allowed.txt`, 'traversal'],
    ['allowed.txt', 'relative_path'],
    [`files${path.sep}allowed.txt`, 'relative_path'],
    [dir, 'out_of_scope'],
    [path.join(dir, 'junction', 'secret.txt'), 'out_of_scope'],
    [`${allowed}\0`, 'bad_path'], ['', 'bad_path'], [42, 'bad_path'], [null, 'bad_path'], ['x'.repeat(5000), 'bad_path'],
    [`//server/share${allowed.slice(2)}`, 'device_or_unc_path'],
    ...(fileLink ? [[path.join(dir, 'link.txt'), 'out_of_scope']] : []),
    ...(win ? [
      [allowed.toUpperCase(), 'out_of_scope'],
      [allowed.toLowerCase(), 'out_of_scope'],
      [allowed.replace(/\\/g, '/'), 'relative_path'], // only C:\ with backslashes is a canonical Windows path
      [`\\\\?\\${allowed}`, 'device_or_unc_path'],
      [`\\\\.\\${allowed}`, 'device_or_unc_path'],
      [`\\\\localhost\\c$\\${allowed.slice(3)}`, 'device_or_unc_path'],
      [`${allowed}::$DATA`, 'stream_or_device'],
      [`${allowed}:hidden`, 'stream_or_device'],
      [`${allowed}.`, 'bad_path'], [`${allowed} `, 'bad_path'],
      [path.join(dir, 'ALLOWE~1.TXT'), 'out_of_scope'],
      [`${allowed.slice(0, 2)}allowed.txt`, 'relative_path'],
      ['\\allowed.txt', 'relative_path'],
    ] : []),
  ];
  for (const [file, reason] of cases) {
    const got = core.checkRead(assignment.assignmentId, file);
    assert.deepEqual(got, reason ? { ok: false, error: reason } : { ok: true }, `${JSON.stringify(file)?.slice(0, 80)}`);
  }
  // The file is allowlisted by identity: replacing it afterwards (even under the same name) is refused.
  const swapCore = newCore();
  const swap = path.join(FILES, 'swap.txt');
  fs.writeFileSync(swap, 'licensed under AGPL-3.0\n');
  const swapped = swapCore.assign(swapCore.register('evidence').neuronId, spec({ allowedFiles: [swap] })).assignment;
  fs.rmSync(swap);
  fs.writeFileSync(swap, 'licensed under MIT\n');
  assert.deepEqual(swapCore.checkRead(swapped.assignmentId, swapped.allowedFiles[0]), { ok: false, error: 'file_changed' });
  assert.equal(pathShapeProblem('C:\\a\\b.txt', 'win32'), null);
  assert.equal(pathShapeProblem('C:/a/b.txt', 'win32'), 'relative_path');
  assert.equal(pathShapeProblem('/a/../b', 'linux'), 'traversal');
});

test('an expired assignment is denied everything, and the Neuron cannot extend it', async () => {
  let clock = 5_000;
  const core = newCore({ now: () => clock });
  const { neuronId } = core.register('evidence');
  const { assignment, credential } = core.assign(neuronId, spec({ ttlMs: 1000 }));
  const me = { credential, neuronId, assignmentId: assignment.assignmentId };
  assert.equal((await core.reconnect(me)).ok, true);
  clock += 999;
  assert.deepEqual(core.checkRead(assignment.assignmentId, assignment.allowedFiles[0]), { ok: true });
  clock += 1;
  assert.deepEqual(core.checkRead(assignment.assignmentId, assignment.allowedFiles[0]), { ok: false, error: 'expired' });
  assert.deepEqual(await core.reconnect(me), { ok: false, error: 'expired' });
  assert.deepEqual(await core.broker({ op: 'extend', ...me, ttlMs: 1e9 }), { ok: false, error: 'unknown_op' });
  assert.deepEqual(await core.run(assignment.assignmentId), { state: 'denied', reason: 'expired' });
  assert.deepEqual(await core.resume(assignment.assignmentId), { state: 'denied', reason: 'expired' });
  assert.equal(core.status(neuronId).state, 'failed');
  assert.equal(core.assignment(assignment.assignmentId).revoked, true);
  clock = 0; // even a clock turned back doesn't revive it
  assert.deepEqual(await core.reconnect(me), { ok: false, error: 'expired' });
});

test('a revoked assignment is denied everything', async () => {
  const core = newCore();
  const { neuronId } = core.register('evidence');
  const { assignment, credential } = core.assign(neuronId, spec());
  const me = { credential, neuronId, assignmentId: assignment.assignmentId };
  assert.equal(core.revoke(assignment.assignmentId, 'owner_cancelled'), true);
  assert.deepEqual(await core.reconnect(me), { ok: false, error: 'revoked' });
  assert.deepEqual(core.checkRead(assignment.assignmentId, assignment.allowedFiles[0]), { ok: false, error: 'revoked' });
  assert.deepEqual(await core.run(assignment.assignmentId), { state: 'denied', reason: 'revoked' });
  assert.deepEqual(await core.run('no-such-assignment'), { state: 'denied', reason: 'unknown_assignment' });
  // A new run needs a new assignment, with a new credential; the old one stays dead.
  const fresh = core.assign(neuronId, spec());
  assert.notEqual(fresh.credential, credential);
  assert.deepEqual(await core.reconnect(me), { ok: false, error: 'revoked' });
  assert.equal((await core.reconnect({ credential: fresh.credential, neuronId, assignmentId: fresh.assignment.assignmentId })).ok, true);
  assert.deepEqual(await core.reconnect({ credential, neuronId, assignmentId: fresh.assignment.assignmentId }), { ok: false, error: 'unknown_credential' }, 'an old credential never fits a new assignment');
});

test('Neuron principals get no project access unless explicitly granted; accounts are unchanged', () => {
  const neurons = newCore();
  const { neuronId, principal } = neurons.register('evidence');
  assert.equal(neurons.principalOf(neuronId), principal);
  const owner = resolveAccount({ GRIFFIN_ACCOUNT_ID: 'mike', GRIFFIN_OWNER_IDS: 'mike' });
  const local = resolveAccount({});
  const core = createCentralCore({ policy: ownerMayAll(localProjectPolicy) });
  for (const action of PROJECT_ACTIONS) {
    assert.equal(core.canAccessProject(principal, 'p1', action), false, action);
    assert.equal(core.canAccessProject(neuronPrincipal('neuron-1-x'), null, action), false);
    assert.equal(core.canAccessProject({ neuronId }, 'p1', action), false, 'a look-alike is nothing');
    assert.equal(core.canAccessProject(owner, 'p1', action), true);
    assert.equal(core.canAccessProject(local, 'p1', action), true, 'the Step 38 baseline for the app account stands');
  }
  assert.deepEqual(core.accessibleProjects(principal, ['p1', 'p2'], 'read'), []);
  assert.equal(core.canAccessProjects(principal, ['p1'], 'read'), false);
  const granted = createCentralCore({ policy: ownerMayAll(localProjectPolicy), neuronGrants: ({ neuronId: id, projectId, action }) => id === neuronId && projectId === 'p1' && action === 'read' });
  assert.equal(granted.canAccessProject(principal, 'p1', 'read'), true);
  assert.equal(granted.canAccessProject(principal, 'p1', 'update'), false);
  assert.equal(granted.canAccessProject(principal, 'p2', 'read'), false);
  assert.equal(granted.canAccessProject(principal, 'p1', 'admin'), false);
  const broken = createCentralCore({ neuronGrants: () => { throw new Error('boom'); } });
  assert.equal(broken.canAccessProject(principal, 'p1', 'read'), false, 'a grant check that fails is a no');
});

test('a hostile Neuron over the real broker channel gets nothing beyond its allowlist', async () => {
  const core = newCore({ workerPath: PROBE, workerLibs: [] });
  const { neuronId } = core.register('evidence');
  const { assignment, credential } = core.assign(neuronId, spec());
  const outcome = await core.run(assignment.assignmentId);
  assert.equal(outcome.state, 'failed', 'the probe ends on its own; nothing it sent was accepted as a result');
  assert.equal(outcome.reason, 'worker_exited');
  const log = core.audit().filter((e) => e.assignmentId === assignment.assignmentId || e.op);
  const grants = log.filter((e) => e.event === 'grant' && e.op === 'read');
  assert.equal(grants.length, 1, 'exactly one read was allowed');
  const denies = log.filter((e) => e.event === 'deny').map((e) => e.reason);
  for (const reason of ['out_of_scope', 'traversal', 'device_or_unc_path', 'relative_path', 'unknown_op', 'unknown_credential', 'identity_mismatch',
    'reference_excerpt_mismatch', 'reference_out_of_scope', 'reference_line_missing', 'result_unknown_answer']) assert.ok(denies.includes(reason), reason);
  if (process.platform === 'win32') for (const reason of ['stream_or_device', 'bad_path']) assert.ok(denies.includes(reason), reason);
  assert.equal(denies.filter((r) => r === 'unknown_op').length, 6);
  // Its permission-widening checkpoint was saved as progress only.
  const saved = JSON.parse(fs.readFileSync(core.checkpointPath(assignment.assignmentId), 'utf8'));
  for (const field of ['allowedFiles', 'expiresAt', 'role', 'mode', 'credential']) assert.ok(!(field in saved), field);
  assert.ok(!JSON.stringify(saved).includes(credential));
  assert.deepEqual(core.assignment(assignment.assignmentId).allowedFiles, assignment.allowedFiles);
  assert.equal(core.assignment(assignment.assignmentId).expiresAt, assignment.expiresAt);
  assert.ok(!JSON.stringify(core.audit()).includes(credential));
  // On Windows all of that came from inside the OS sandbox, which was wiped afterwards.
  if (process.platform === 'win32') {
    const sandboxed = core.audit().filter((e) => e.event === 'sandbox');
    assert.equal(sandboxed.length, 1);
    assert.match(sandboxed[0].sid, /^S-1-15-2(-\d+){7}$/);
    assert.ok(core.audit().some((e) => e.event === 'sandbox_cleanup' && e.sid === sandboxed[0].sid && e.reason === 'clean'));
  }
});

