// Neuron demo (Milestones 1 and 2): one local, read-only evidence Neuron under the Core, end to end, with plain `node`:
//   node showcase/tauri/sidecar/neuron-demo.mjs
// Uses a temporary data folder (never ~/Roamies/Data), real repo files, no model, no network. Prints PASS/FAIL lines
// and exits non-zero if any check fails. On Windows every run is inside the OS sandbox (neuron-sandbox.mjs), and part 7
// shows a hostile Neuron with Node's permission model off failing to get out of it.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const TMP = fs.mkdtempSync(path.join(os.tmpdir(), 'griffin-neuron-demo-'));
process.env.ROAMIES_DATA_DIR = TMP; // before anything reads the data folder
const { createNeuronCore } = await import('./neuron-core.mjs');
const { flushWrites } = await import('./store.mjs');

const ROOT = fileURLToPath(new URL('../../../', import.meta.url));
const PROBE = fileURLToPath(new URL('./test/neuron-probe-worker.mjs', import.meta.url));
const TASK = {
  goal: 'Find evidence for a project decision: the license Griffin ships under',
  question: 'What license does Griffin ship under?',
  candidates: ['AGPL-3.0', 'GPL-3.0', 'MIT', 'Apache-2.0'],
  cues: ['licensed under', '"license":'],
  allowedFiles: ['README.md', 'LICENSE', 'THIRD_PARTY_NOTICES.md', 'AGENTS.md', 'showcase/tauri/sidecar/package.json'].map((f) => path.join(ROOT, f)),
};
const rel = (f) => path.relative(ROOT, f).replace(/\\/g, '/');
const alive = (pid) => { try { process.kill(pid, 0); return true; } catch (e) { return e.code === 'EPERM'; } };
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
let failed = 0;
const check = (name, ok, detail = '') => { if (!ok) failed++; console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${detail ? `  (${detail})` : ''}`); };

function setup(opts = {}) {
  const listeners = [];
  const core = createNeuronCore({ onEvent: (e) => listeners.forEach((l) => l(e)), ...opts });
  const { neuronId } = core.register('evidence');
  const until = (pred) => new Promise((r) => listeners.push((e) => pred(e) && r(e)));
  return { core, neuronId, until, ...core.assign(neuronId, TASK) };
}

console.log(`Neuron demo. Data folder: ${TMP}`);
console.log(`Question: ${TASK.question}`);
console.log(`Allowlist: ${TASK.allowedFiles.map(rel).join(', ')}\n`);

// Registry
{
  const { core } = setup();
  const slots = core.registry();
  console.log('Registry:');
  for (const s of slots) console.log(`  slot ${s.slot}  ${String(s.role ?? '-').padEnd(17)} ${s.status.padEnd(9)} ${s.state}`);
  let reservedRejected = true;
  for (const role of ['browser-research', 'browser-actions']) { try { core.register(role); reservedRejected = false; } catch (e) { reservedRejected &&= e.code === 'reserved_role'; } }
  check('registry has exactly 6 slots; browser-only slots reserved and rejected', slots.length === 6 && slots.filter((s) => s.status === 'reserved').length === 2 && reservedRejected);
}

// 1. Complete
const one = setup();
const done = await one.core.run(one.assignment.assignmentId);
console.log(`\n1. Complete: state=${done.state}, answer=${done.result?.answer}, verified=${done.result?.verified}`);
for (const e of done.result?.evidence ?? []) console.log(`     ${rel(e.file)}:${e.line}  ${e.excerpt}`);
check('complete with Core-verified evidence', done.state === 'completed' && done.result.answer === 'AGPL-3.0' && done.result.verified && done.result.evidence.length === 3 && !alive(done.pid));

// 2. Interrupt + resume
const two = setup();
const paused = await two.core.run(two.assignment.assignmentId, { pauseAfterFiles: 2 });
const saved = JSON.parse(fs.readFileSync(two.core.checkpointPath(two.assignment.assignmentId), 'utf8'));
console.log(`\n2. Interrupt: state=${paused.state} after ${saved.completedWork.length} files; checkpoint seq ${saved.seq}, nextStep=${rel(saved.nextStep)}`);
console.log(`   checkpoint: ${two.core.checkpointPath(two.assignment.assignmentId)}`);
const resumed = await two.core.resume(two.assignment.assignmentId);
console.log(`   Resume: state=${resumed.state}, answer=${resumed.result?.answer}`);
check('interrupt + resume gives the uninterrupted result', paused.state === 'paused' && !alive(paused.pid) && resumed.state === 'completed' && same(resumed.result, done.result));

// 3. Out of scope
const three = setup();
const allowed = three.assignment.allowedFiles[0];
const attempts = [
  path.join(ROOT, 'showcase', 'tauri', 'sidecar', 'neuron-core.mjs'),
  `${path.dirname(allowed)}${path.sep}docs${path.sep}..${path.sep}README.md`,
  `\\\\?\\${allowed}`,
  `\\\\localhost\\c$\\${allowed.slice(3)}`,
  allowed.toUpperCase(),
  `${allowed}::$DATA`,
  'README.md',
  path.dirname(allowed),
];
console.log('\n3. Out of scope (Core decisions):');
const decisions = attempts.map((p) => [p, three.core.checkRead(three.assignment.assignmentId, p)]);
for (const [p, d] of decisions) console.log(`     ${d.ok ? 'ALLOW' : 'DENY '} ${String(d.error ?? '').padEnd(18)} ${p}`);
const probeCore = createNeuronCore({ workerPath: PROBE, workerLibs: [] });
const probeNeuron = probeCore.register('evidence').neuronId;
const probeTask = probeCore.assign(probeNeuron, TASK);
await probeCore.run(probeTask.assignment.assignmentId);
const probeLog = probeCore.audit();
const probeReads = probeLog.filter((e) => e.event === 'grant' && e.op === 'read').length;
const probeDenies = probeLog.filter((e) => e.event === 'deny').length;
console.log(`   Hostile Neuron over the broker channel: ${probeDenies} requests denied, ${probeReads} read granted (its own allowlisted file)`);
check('out-of-scope, traversal, device/UNC, case, stream and relative paths denied', decisions.every(([, d]) => !d.ok) && probeReads === 1 && probeDenies >= 25);

// 4. Expired
let clock = Date.now();
const four = setup({ now: () => clock });
clock = four.assignment.expiresAt;
const expiredRun = await four.core.run(four.assignment.assignmentId);
const expiredHello = await four.core.reconnect({ credential: four.credential, neuronId: four.neuronId, assignmentId: four.assignment.assignmentId });
console.log(`\n4. Expired: run -> ${expiredRun.state}/${expiredRun.reason}; reconnect -> ${expiredHello.error}`);
check('expired assignment denied', expiredRun.reason === 'expired' && expiredHello.error === 'expired');

// 5. Emergency stop + reconnect
const five = setup();
const running = five.core.run(five.assignment.assignmentId, { stepDelayMs: 250 });
await five.until((e) => e.type === 'checkpoint' && e.seq === 1);
const pid = five.core.status(five.neuronId).pid;
const aliveBefore = alive(pid);
const stop = await five.core.emergencyStop(five.neuronId, 'demo emergency stop');
const stopped = await running;
const me = { credential: five.credential, neuronId: five.neuronId, assignmentId: five.assignment.assignmentId };
const reconnect = await five.core.reconnect(me);
const resumeAfterStop = await five.core.resume(five.assignment.assignmentId);
console.log(`\n5. Emergency stop: pid ${pid} alive before=${aliveBefore}, after=${alive(pid)}; state=${five.core.status(five.neuronId).state}; revoked=${stop.revoked.length}`);
console.log(`   reconnect with old credential -> ${reconnect.error}; resume -> ${resumeAfterStop.reason}`);
check('emergency stop kills the process and blocks reuse', aliveBefore && stop.stopped && !alive(pid) && stopped.state === 'offline' && reconnect.error === 'revoked' && resumeAfterStop.reason === 'revoked');

// 6. Tampered checkpoint
const six = setup();
await six.core.run(six.assignment.assignmentId, { pauseAfterFiles: 1 });
const file = six.core.checkpointPath(six.assignment.assignmentId);
const cp = JSON.parse(fs.readFileSync(file, 'utf8'));
cp.nextStep = 'report';
cp.completedWork[0].hits.MIT = 99;
cp.allowedFiles = [path.join(ROOT, '.git', 'config')];
fs.writeFileSync(file, JSON.stringify(cp));
const tampered = await six.core.resume(six.assignment.assignmentId);
console.log(`\n6. Tampered checkpoint: resume -> ${tampered.state}/${tampered.reason}; Neuron state=${six.core.status(six.neuronId).state}`);
check('tampered checkpoint denied', tampered.state === 'denied' && tampered.reason === 'checkpoint_tampered');

// 7. The OS sandbox (Windows): every run above was already inside it. Here a hostile Neuron with Node's permission model
// OFF tries to read host files and credentials and reach the network directly, and the OS stops it.
if (process.platform === 'win32') {
  const { prepareSandbox, cleanupSandbox, sandboxHelper } = await import('./neuron-sandbox.mjs');
  const dgram = await import('node:dgram');
  const net = await import('node:net');
  fs.mkdirSync(path.join(TMP, 'home', '.ssh'), { recursive: true });
  fs.mkdirSync(path.join(TMP, 'home', '.gg'), { recursive: true });
  fs.writeFileSync(path.join(TMP, 'home', '.ssh', 'id_ed25519'), 'fake key\n');
  fs.writeFileSync(path.join(TMP, 'home', '.env'), 'API_KEY=fake\n');
  fs.writeFileSync(path.join(TMP, 'home', '.gg', 'auth.json'), '{"token":"fake"}\n');
  const held = setup({ dir: path.join(TMP, 'data', 'neurons') });
  await held.core.run(held.assignment.assignmentId, { pauseAfterFiles: 1 }); // a real checkpoint for it to go after
  const other = prepareSandbox({ helper: sandboxHelper(), files: [path.join(path.dirname(PROBE), 'neuron-hang-worker.mjs')], recordsDir: path.join(TMP, 'other') });
  fs.renameSync(path.join(other.workspace, 'neuron-hang-worker.mjs'), path.join(other.workspace, 'neuron-worker.mjs'));
  let reached = 0;
  const server = net.createServer((s) => { reached++; s.destroy(); });
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  const udp = dgram.createSocket('udp4');
  udp.on('message', (m, from) => { reached++; udp.send(m, from.port, from.address); });
  await new Promise((r) => udp.bind(0, '127.0.0.1', r));
  const events = [];
  const hostile = createNeuronCore({ workerPath: fileURLToPath(new URL('./test/neuron-escape-worker.mjs', import.meta.url)), workerLibs: [], nodePermission: false, onEvent: (e) => events.push(e) });
  const hn = hostile.register('evidence').neuronId;
  const goal = JSON.stringify({ d: TMP, h: os.homedir(), c: held.assignment.assignmentId, w: other.workspace, p: server.address().port, u: udp.address().port });
  const ha = hostile.assign(hn, { ...TASK, goal });
  await hostile.run(ha.assignment.assignmentId);
  server.close();
  udp.close();
  cleanupSandbox(other);
  const started = events.find((e) => e.type === 'sandbox' && e.phase === 'started');
  const cleaned = events.find((e) => e.type === 'sandbox' && e.phase === 'cleaned');
  const line = events.filter((e) => e.type === 'worker_stderr').map((e) => e.text).join('').split('\n').find((l) => l.startsWith('ESCAPE-REPORT '));
  const report = line ? JSON.parse(line.slice(14)) : { reads: {}, net: {}, other: {}, controls: {} };
  console.log(`\n7. OS sandbox: AppContainer ${started?.sid}, no capabilities, in a Job Object; Node permissions off`);
  for (const [k, v] of Object.entries(report.reads)) console.log(`     read  ${k.padEnd(20)} ${v}`);
  for (const [k, v] of Object.entries(report.net)) console.log(`     net   ${k.padEnd(20)} ${v}`);
  console.log(`     spawn a process          ${report.other.spawn}`);
  console.log(`     environment              ${report.other.env?.join(', ')}`);
  console.log(`     controls                 own script ${report.controls.ownScript}, own workspace ${report.controls.writeOwnWorkspace}, broker ${report.other.broker}`);
  console.log(`   Afterwards: profile deleted=${cleaned?.profileDeleted}, workspace wiped=${cleaned?.workspaceRemoved}`);
  const blocked = Object.values(report.reads).length >= 10 && Object.values(report.reads).every((v) => v === 'EPERM' || v === 'EACCES')
    && Object.values(report.net).every((v) => !/^(CONNECTED|ANSWERED|RESOLVED|HTTP)/.test(v)) && reached === 0 && report.other.spawn !== 'SPAWNED';
  check('OS sandbox blocks direct host-file, credential and network access without Node permissions', blocked && report.other.nodePermission === false && report.other.broker === 'ok');
  check('sandbox profile and workspace removed after the run', cleaned?.profileDeleted === true && cleaned?.workspaceRemoved === true && !fs.existsSync(started.workspace));
}

const credentialsLogged = [one, two, three, four, five, six].some((s) => JSON.stringify(s.core.audit()).includes(s.credential));
check('no credential in any audit log', !credentialsLogged);

await flushWrites();
fs.rmSync(TMP, { recursive: true, force: true });
console.log(`\n${failed ? `${failed} check(s) FAILED` : 'All checks PASSED'}`);
process.exit(failed ? 1 : 0);
