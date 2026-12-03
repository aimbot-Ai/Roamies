// Neuron Milestone 2: the OS sandbox around the evidence Neuron on Windows (neuron-sandbox.mjs and the native launcher in
// src-tauri/neuron-sandbox-win). These check the boundary the OS enforces, not Node: an AppContainer with no
// capabilities inside a Job Object, a disposable workspace per run, cleanup however a run ends, an emergency stop that
// closes the job, and a hostile worker without Node's permission model that still can't read host files or
// credentials or reach any network. The rest of the lifecycle (complete, pause/resume, expiry, tampered checkpoints)
// runs under the same sandbox in neuron-run.test.mjs, since it's the default on Windows.
// Windows only; elsewhere this file has nothing to check. Needs the launcher built:
//   cargo build --release --locked --manifest-path ../src-tauri/neuron-sandbox-win/Cargo.toml --target x86_64-pc-windows-msvc
import assert from 'node:assert/strict';
import { spawn, spawnSync } from 'node:child_process';
import dgram from 'node:dgram';
import fs from 'node:fs';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { after, test } from 'node:test';
import { fileURLToPath } from 'node:url';

const WINDOWS = process.platform === 'win32';
const TMP = fs.mkdtempSync(path.join(os.tmpdir(), 'griffin-neuron-sb-'));
process.env.ROAMIES_DATA_DIR = path.join(TMP, 'data');
const { createNeuronCore } = await import('../neuron-core.mjs');
const { sandboxHelper, prepareSandbox, cleanupSandbox, DEFAULT_SANDBOX_ROOT } = await import('../neuron-sandbox.mjs');
const { flushWrites } = await import('../store.mjs');
after(async () => { await flushWrites(); fs.rmSync(TMP, { recursive: true, force: true, maxRetries: 5 }); });

const ROOT = fileURLToPath(new URL('../../../../', import.meta.url));
const fixture = (name) => fileURLToPath(new URL(`./${name}`, import.meta.url));
const TASK = {
  goal: 'Find evidence for a project decision: the license Griffin ships under',
  question: 'What license does Griffin ship under?',
  candidates: ['AGPL-3.0', 'GPL-3.0', 'MIT', 'Apache-2.0'],
  cues: ['licensed under', '"license":'],
  allowedFiles: ['README.md', 'LICENSE', 'THIRD_PARTY_NOTICES.md', 'AGENTS.md', 'showcase/tauri/sidecar/package.json'].map((f) => path.join(ROOT, f)),
};
const alive = (pid) => { try { process.kill(pid, 0); return true; } catch (e) { return e.code === 'EPERM'; } };
const until = (list, predicate) => new Promise((resolve) => list.push((e) => predicate(e) && resolve(e)));
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
async function gone(pid, ms = 5000) {
  const end = Date.now() + ms;
  while (alive(pid) && Date.now() < end) await sleep(20);
  return !alive(pid);
}
const MAPPINGS = 'HKCU\\Software\\Classes\\Local Settings\\Software\\Microsoft\\Windows\\CurrentVersion\\AppContainer\\Mappings';
const profileExists = (sid) => spawnSync('reg', ['query', `${MAPPINGS}\\${sid}`], { stdio: 'ignore', windowsHide: true }).status === 0;
const packageFolder = (name) => path.join(process.env.LOCALAPPDATA, 'Packages', name);
/** A folder's DACL as icacls prints it: [trustee, rights] pairs, trustees upper-cased. */
function dacl(dir) {
  const lines = spawnSync('icacls', [dir], { encoding: 'utf8', windowsHide: true }).stdout.split(/\r?\n/);
  lines[0] = lines[0].slice(dir.length);
  return lines.map((l) => l.trim()).filter((l) => l.includes(':(')).map((l) => {
    const i = l.indexOf(':(');
    return [l.slice(0, i).toUpperCase(), l.slice(i + 1)];
  });
}
const ME = `${os.hostname()}\\${os.userInfo().username}`.toUpperCase();

function newCore(opts = {}) {
  const listeners = [];
  const events = [];
  const core = createNeuronCore({ dir: fs.mkdtempSync(path.join(TMP, 'core-')), onEvent: (e) => { events.push(e); listeners.forEach((l) => l(e)); }, ...opts });
  return Object.assign(core, { listeners, events });
}
function start(opts, task = TASK) {
  const core = newCore(opts);
  const { neuronId } = core.register('evidence');
  return { core, neuronId, ...core.assign(neuronId, task) };
}
/** The sandbox events of a run, as { started, cleaned } pairs in order. */
const sandboxes = (core) => {
  const runs = [];
  for (const e of core.events.filter((x) => x.type === 'sandbox')) {
    if (e.phase === 'started') runs.push({ started: e });
    else runs.find((r) => r.started.sid === e.sid && !r.cleaned).cleaned = e;
  }
  return runs;
};
function assertCleaned(run, label) {
  assert.ok(run.cleaned, `${label}: cleaned up`);
  assert.equal(run.cleaned.profileDeleted, true, `${label}: profile deleted`);
  assert.equal(run.cleaned.workspaceRemoved, true, `${label}: workspace wiped`);
  assert.equal(fs.existsSync(run.started.workspace), false, `${label}: workspace gone from disk`);
  assert.equal(profileExists(run.started.sid), false, `${label}: no AppContainer profile left in the registry`);
  assert.equal(fs.existsSync(packageFolder(run.started.profile)), false, `${label}: no package folder left`);
}

const skip = WINDOWS ? false : 'the OS sandbox is Windows only';

test('the launcher is there, and Windows runs are sandboxed by default (never silently without)', { skip }, async () => {
  assert.ok(sandboxHelper(), 'griffin-neuron-sandbox.exe must be built (see the top of this file)');
  // No launcher, no run: the Core refuses instead of starting the worker unsandboxed.
  for (const sandboxLauncher of [null, path.join(TMP, 'missing.exe')]) {
    const { core, assignment, neuronId } = start({ sandboxLauncher });
    assert.deepEqual(await core.run(assignment.assignmentId), { state: 'denied', reason: 'sandbox_unavailable' });
    assert.equal(core.status(neuronId).pid, null);
    assert.ok(core.audit().some((e) => e.event === 'sandbox_error'));
  }
  assert.throws(() => createNeuronCore({ osSandbox: 'off' }), { code: 'bad_option' });
});

test('a run is an AppContainer with its own SID, a private workspace and a Core-owned runtime', { skip }, async () => {
  const { core, neuronId, assignment } = start();
  const running = core.run(assignment.assignmentId, { stepDelayMs: 150 });
  await until(core.listeners, (e) => e.type === 'checkpoint' && e.seq === 1);
  const status = core.status(neuronId);
  const [{ started }] = sandboxes(core);
  assert.match(started.sid, /^S-1-15-2(-\d+){7}$/, 'an AppContainer SID');
  assert.deepEqual(status.sandbox, { kind: 'appcontainer', sid: started.sid, profile: started.profile, workspace: started.workspace, launcherPid: started.launcherPid });
  assert.equal(status.pid, started.pid, 'status reports the worker inside the sandbox, not the launcher');
  assert.notEqual(started.pid, started.launcherPid);
  assert.ok(profileExists(started.sid), 'the profile exists while the run does');
  // The workspace names exactly two principals: the Core's user and this run's AppContainer. Nothing inherited.
  const entries = dacl(started.workspace);
  assert.deepEqual([...new Set(entries.map(([t]) => t))].sort(), [ME, started.sid].sort(), `workspace DACL: ${JSON.stringify(entries)}`);
  assert.ok(entries.every(([, rights]) => !rights.includes('(I)')), 'no inherited entries');
  assert.deepEqual(fs.readdirSync(started.workspace).filter((f) => f.endsWith('.mjs')).sort(), ['neuron-evidence.mjs', 'neuron-worker.mjs']);
  // The sandbox root (runtime copy and workspaces) is the Core's user's alone.
  const root = dacl(DEFAULT_SANDBOX_ROOT).map(([t]) => t);
  assert.ok(root.length && root.every((t) => t === ME), `sandbox root DACL: ${root}`);
  const outcome = await running;
  assert.equal(outcome.state, 'completed');
  assert.equal(outcome.result.answer, 'AGPL-3.0');
  assert.equal(outcome.pid, started.pid);
  assertCleaned(sandboxes(core)[0], 'completed run');
  // The run's read+execute grant on the runtime copy went with it.
  const runtime = fs.readdirSync(DEFAULT_SANDBOX_ROOT).find((d) => d.startsWith('runtime-'));
  assert.ok(!dacl(path.join(DEFAULT_SANDBOX_ROOT, runtime)).some(([t]) => t === started.sid), 'runtime grant revoked');
  assert.deepEqual(fs.readdirSync(path.join(core.checkpointPath('x'), '..', '..', 'sandboxes')), [], 'no sandbox records left');
});

test('a hostile worker WITHOUT Node permissions is still stopped by the OS: no host files, credentials or network', { skip }, async () => {
  // Real targets: fake credentials and a real Core checkpoint and audit file in the data folder.
  fs.mkdirSync(path.join(TMP, 'home', '.ssh'), { recursive: true });
  fs.mkdirSync(path.join(TMP, 'home', '.gg'), { recursive: true });
  fs.writeFileSync(path.join(TMP, 'home', '.ssh', 'id_ed25519'), '-----BEGIN OPENSSH PRIVATE KEY-----\nfake\n');
  fs.writeFileSync(path.join(TMP, 'home', '.env'), 'API_KEY=fake\n');
  fs.writeFileSync(path.join(TMP, 'home', '.gg', 'auth.json'), '{"token":"fake"}\n');
  const paused = start({ dir: path.join(TMP, 'data', 'neurons') });
  assert.equal((await paused.core.run(paused.assignment.assignmentId, { pauseAfterFiles: 1 })).state, 'paused');
  assert.ok(fs.existsSync(paused.core.checkpointPath(paused.assignment.assignmentId)));
  // Another live sandbox's workspace (a different AppContainer SID).
  const other = prepareSandbox({ helper: sandboxHelper(), files: [fixture('neuron-hang-worker.mjs')], recordsDir: path.join(TMP, 'other-records') });
  fs.renameSync(path.join(other.workspace, 'neuron-hang-worker.mjs'), path.join(other.workspace, 'neuron-worker.mjs'));
  // Loopback listeners the worker will try to reach (the UDP one echoes, so a datagram that got through is answered).
  let tcpConnections = 0;
  let udpMessages = 0;
  const server = net.createServer((s) => { tcpConnections++; s.destroy(); });
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  const udp = dgram.createSocket('udp4');
  udp.on('message', (msg, from) => { udpMessages++; udp.send(msg, from.port, from.address); });
  await new Promise((r) => udp.bind(0, '127.0.0.1', r));
  const probe = async (opts, goal) => {
    assert.ok(goal.length <= 500, 'fits in an assignment goal');
    const { core, assignment } = start({ workerPath: fixture('neuron-escape-worker.mjs'), workerLibs: [], nodePermission: false, ...opts }, { ...TASK, goal });
    const outcome = await core.run(assignment.assignmentId);
    const stderr = core.events.filter((e) => e.type === 'worker_stderr').map((e) => e.text).join('');
    const line = stderr.split('\n').find((l) => l.startsWith('ESCAPE-REPORT '));
    assert.ok(line, `the probe reported (stderr: ${stderr.slice(0, 2000)})`);
    return { core, outcome, report: JSON.parse(line.slice('ESCAPE-REPORT '.length)) };
  };
  try {
    const ports = { p: server.address().port, u: udp.address().port };
    // Control: the same probe outside any sandbox reaches both listeners, so the checks below can see a leak.
    const control = await probe({ osSandbox: 'none' }, JSON.stringify({ n: 1, ...ports }));
    assert.deepEqual(control.report.net, { tcpLoopback: 'CONNECTED', udpLoopback: 'ANSWERED' });
    assert.deepEqual([tcpConnections, udpMessages], [1, 1]);
    tcpConnections = udpMessages = 0;

    const goal = JSON.stringify({ d: TMP, h: os.homedir(), c: paused.assignment.assignmentId, w: other.workspace, ...ports });
    const { core, outcome, report } = await probe({}, goal);
    console.log(JSON.stringify(report, null, 1));

    assert.equal(report.other.nodePermission, false, "Node's permission model is off: only the OS is in the way");
    assert.deepEqual(report.controls, { ownScript: 'READ', systemFile: 'READ', writeOwnWorkspace: 'WROTE' }, 'the sandbox runs normally inside its own workspace');
    for (const [target, result] of Object.entries(report.reads)) assert.ok(['EPERM', 'EACCES'].includes(result), `direct read of ${target}: ${result}`);
    for (const k of ['writeTestDir', 'writeRepo']) assert.ok(['EPERM', 'EACCES'].includes(report.other[k]), `${k}: ${report.other[k]}`);
    assert.equal(fs.existsSync(path.join(TMP, 'escaped.txt')) || fs.existsSync(path.join(ROOT, 'escaped.txt')), false);
    for (const [k, result] of Object.entries(report.net)) {
      assert.ok(!/^(CONNECTED|ANSWERED|RESOLVED|HTTP)/.test(result), `network ${k}: ${result}`);
    }
    assert.equal(tcpConnections, 0, 'nothing reached the loopback TCP listener');
    assert.equal(udpMessages, 0, 'nothing reached the loopback UDP socket');
    assert.notEqual(report.other.spawn, 'SPAWNED', `starting a process: ${report.other.spawn}`);
    assert.deepEqual(report.other.env, ['LOCALAPPDATA', 'SystemRoot', 'TEMP', 'TMP'], 'no host environment (user, paths, keys)');
    assert.equal(report.other.broker, 'ok', 'the Core broker is still reachable over the inherited pipes');
    assert.equal(outcome.state, 'failed', 'it then exits on its own: a failed run');
    assertCleaned(sandboxes(core)[0], 'hostile run');
  } finally {
    server.close();
    udp.close();
    cleanupSandbox(other);
  }
});

test('each run and each resume gets a fresh sandbox, wiped after pause, completion, failure and emergency stop', { skip }, async () => {
  // Pause, then resume to completion: two sandboxes, two different SIDs, both cleaned up.
  const { core, assignment } = start();
  assert.equal((await core.run(assignment.assignmentId, { pauseAfterFiles: 2 })).state, 'paused');
  const resumed = await core.resume(assignment.assignmentId);
  assert.equal(resumed.state, 'completed');
  const [first, second] = sandboxes(core);
  assert.notEqual(first.started.sid, second.started.sid, 'a resume never reuses the paused run\'s AppContainer');
  assert.notEqual(first.started.workspace, second.started.workspace);
  assertCleaned(first, 'paused run');
  assertCleaned(second, 'resumed run');

  // Failure: the assignment expires mid-run.
  let clock = 0;
  const expiring = start({ now: () => clock });
  const running = expiring.core.run(expiring.assignment.assignmentId, { stepDelayMs: 150 });
  await until(expiring.core.listeners, (e) => e.type === 'checkpoint' && e.seq === 1);
  clock = expiring.assignment.expiresAt;
  assert.equal((await running).reason, 'expired');
  assertCleaned(sandboxes(expiring.core)[0], 'expired run');

  // Emergency stop of a worker that never answers again: the job is closed, the worker dies, everything is wiped.
  const stuck = start({ workerPath: fixture('neuron-hang-worker.mjs'), workerLibs: [] });
  const stuckRun = stuck.core.run(stuck.assignment.assignmentId);
  await until(stuck.core.listeners, (e) => e.type === 'audit' && e.event === 'grant' && e.op === 'hello');
  await sleep(200); // spinning now
  const { pid, sandbox } = stuck.core.status(stuck.neuronId);
  assert.ok(alive(pid) && alive(sandbox.launcherPid));
  const stop = await stuck.core.emergencyStop(stuck.neuronId, 'owner pressed stop');
  assert.equal(stop.pid, pid);
  assert.equal(alive(pid), false, 'the worker inside the job is dead');
  assert.equal(alive(sandbox.launcherPid), false, 'the launcher (the only job handle) is dead');
  assert.equal((await stuckRun).state, 'offline');
  assertCleaned(sandboxes(stuck.core)[0], 'stopped run');
  assert.ok(stuck.core.audit().some((e) => e.event === 'stop' && e.sid === sandbox.sid));
  // Revoked for good: no reconnect, no resume, no run with the old credential.
  const me = { credential: stuck.credential, neuronId: stuck.neuronId, assignmentId: stuck.assignment.assignmentId };
  assert.deepEqual(await stuck.core.reconnect(me), { ok: false, error: 'revoked' });
  assert.deepEqual(await stuck.core.resume(stuck.assignment.assignmentId), { state: 'denied', reason: 'revoked' });
  assert.deepEqual(await stuck.core.run(stuck.assignment.assignmentId), { state: 'denied', reason: 'revoked' });
});

test('a Core that dies takes its sandbox with it, and the next Core sweeps what was left', { skip }, async () => {
  const dir = path.join(TMP, 'crash-core');
  const child = spawn(process.execPath, [fixture('neuron-crash-core.mjs'), dir, TASK.allowedFiles[0]], {
    stdio: ['ignore', 'pipe', 'inherit'], env: { ...process.env, ROAMIES_DATA_DIR: path.join(TMP, 'crash-data') }, windowsHide: true,
  });
  const info = await new Promise((resolve, reject) => {
    let out = '';
    child.stdout.on('data', (d) => { out += d; if (out.includes('\n')) resolve(JSON.parse(out.split('\n')[0])); });
    child.on('exit', () => reject(new Error('the Core exited early')));
  });
  await sleep(300);
  assert.ok(alive(info.pid), 'the worker is running');
  child.kill('SIGKILL'); // TerminateProcess: the Core gets no chance to clean up
  assert.ok(await gone(info.pid), 'the worker died with its Core (the launcher watches the Core and closes the job)');
  assert.ok(await gone(info.launcherPid));
  assert.ok(fs.existsSync(info.workspace), 'its workspace was left behind');
  assert.ok(profileExists(info.sid), 'so was its profile');
  // The next Core on the same folder sweeps it.
  const next = newCore({ dir });
  assert.ok(next.audit().some((e) => e.event === 'sandbox_swept' && e.reason === info.profile));
  assert.equal(fs.existsSync(info.workspace), false);
  assert.equal(profileExists(info.sid), false);
  assert.deepEqual(fs.readdirSync(path.join(dir, 'sandboxes')), []);
});
