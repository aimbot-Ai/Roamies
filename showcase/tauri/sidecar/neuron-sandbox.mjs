// The OS sandbox around a Neuron worker on Windows: the host side of the boundary, run by the Neuron Core (neuron-core.mjs)
// and never inside the sandbox. The boundary itself is built by the native launcher, griffin-neuron-sandbox.exe
// (src-tauri/neuron-sandbox-win), so the OS enforces it and not Node:
//
// - One fresh AppContainer profile per run and per resume (`griffin-neuron-<random>`), with NO capabilities: no
//   internetClient, internetClientServer or privateNetworkClientServer, so no network at all, loopback included (no
//   CheckNetIsolation exemption is ever added). The profile is deleted (DeleteAppContainerProfile) when the run ends,
//   however it ends. Per-run profiles mean one run's SID can never open another run's workspace.
// - One fresh disposable workspace per run, with a protected DACL naming only the Core's user and that run's
//   AppContainer SID. It holds copies of the worker's scripts and nothing else; it is wiped when the run ends.
// - The worker process runs in that AppContainer inside a Job Object (KILL_ON_JOB_CLOSE, one active process, memory
//   limit, every UI restriction). The launcher holds the only job handle; killing the launcher (the Core's emergency
//   stop) closes it and the kernel kills the worker, with no help from the worker.
// - Node itself: C:\Program Files\nodejs has its own explicit ACL without ALL APPLICATION PACKAGES, and changing it
//   would need elevation. So the Core keeps its own copy of the Node runtime under a folder only the Core's user can
//   change, and grants each run's SID read+execute on that copy only for the life of the run. Nothing is granted on
//   the repo, the user's profile folders, the data folder or the Core's checkpoints.
// - The broker channel is the worker's stdin/stdout (inherited pipe handles), the only handles it inherits.
//
// Where things live: everything under <tmp>/griffin-neuron-sandbox, itself set to a protected DACL for the Core's user
// only (the default Temp folder on this kind of machine can grant other sandboxes Modify). Each live sandbox is also
// recorded in the Core's own folder, so a Core that died mid-run has its leftovers swept by the next one.
import { spawn, spawnSync } from 'node:child_process';
import { createHash, randomBytes } from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const TRIPLE = 'x86_64-pc-windows-msvc';
const HERE = path.dirname(fileURLToPath(import.meta.url));
const NAME = /^griffin-neuron-[0-9a-f]{16}$/;
export const DEFAULT_SANDBOX_ROOT = path.join(os.tmpdir(), 'griffin-neuron-sandbox');
export const DEFAULT_MEMORY_MB = 512;

export class SandboxError extends Error {
  constructor(message) { super(message); this.code = 'sandbox_unavailable'; }
}

/** The launcher: GRIFFIN_NEURON_SANDBOX (set by the app), beside the running Node (bundled app), or a dev build. */
export function sandboxHelper(env = process.env) {
  if (process.platform !== 'win32') return null;
  const candidates = [
    env.GRIFFIN_NEURON_SANDBOX,
    path.join(path.dirname(process.execPath), 'griffin-neuron-sandbox.exe'),
    path.join(HERE, '..', 'src-tauri', 'binaries', `griffin-neuron-sandbox-${TRIPLE}.exe`),
    path.join(HERE, '..', 'src-tauri', 'neuron-sandbox-win', 'target', TRIPLE, 'release', 'griffin-neuron-sandbox.exe'),
  ];
  return candidates.find((p) => p && fs.existsSync(p)) ?? null;
}

const hostEnv = () => ({ SystemRoot: process.env.SystemRoot ?? 'C:\\Windows' });

function helperCall(helper, args) {
  const r = spawnSync(helper, args, { encoding: 'utf8', windowsHide: true, env: hostEnv(), timeout: 30_000 });
  let out = null;
  try { out = JSON.parse(String(r.stdout).trim().split('\n').pop()); } catch { /* reported below */ }
  if (!out?.ok) throw new SandboxError(`${args[0]}: ${out?.error ?? r.error?.code ?? `exit ${r.status}`}`);
  return out;
}

const sha256 = (file) => createHash('sha256').update(fs.readFileSync(file)).digest('hex');
const verified = new Map(); // runtime dir -> hash, checked once per Core process

/** The Core's own copy of the Node runtime, in a folder only the Core's user can change. Made once; checked against
 *  the running Node's hash the first time each Core process uses it. */
export function ensureRuntime(helper, root = DEFAULT_SANDBOX_ROOT, node = process.execPath) {
  ownRoot(helper, root);
  const st = fs.statSync(node);
  const key = createHash('sha256').update(`${node}|${st.size}|${st.mtimeMs}`).digest('hex').slice(0, 16);
  const dir = path.join(root, `runtime-${key}`);
  const exe = path.join(dir, 'node.exe');
  if (verified.has(dir) && fs.existsSync(exe)) return { dir, exe };
  const want = sha256(node);
  if (!fs.existsSync(exe) || sha256(exe) !== want) {
    fs.rmSync(dir, { recursive: true, force: true });
    const fresh = fs.mkdtempSync(path.join(root, 'new-'));
    fs.copyFileSync(node, path.join(fresh, 'node.exe'));
    helperCall(helper, ['own', '--dir', fresh]);
    try { fs.renameSync(fresh, dir); } catch { fs.rmSync(fresh, { recursive: true, force: true }); } // another Core won the race
    if (sha256(exe) !== want) throw new SandboxError('runtime copy does not match the running Node');
  }
  verified.set(dir, want);
  return { dir, exe };
}

const owned = new Set();
function ownRoot(helper, root) {
  if (owned.has(root)) return;
  fs.mkdirSync(root, { recursive: true });
  helperCall(helper, ['own', '--dir', root]);
  owned.add(root);
}

const recordFile = (recordsDir, name) => path.join(recordsDir, `${name}.json`);

/** A fresh profile and workspace for one run: the worker's scripts are copied in (and nothing else). */
export function prepareSandbox({ helper, root = DEFAULT_SANDBOX_ROOT, files, recordsDir }) {
  if (!helper) throw new SandboxError('the sandbox launcher (griffin-neuron-sandbox.exe) was not found');
  const runtime = ensureRuntime(helper, root);
  const name = `griffin-neuron-${randomBytes(8).toString('hex')}`;
  const workspace = fs.mkdtempSync(path.join(root, 'ws-'));
  const sb = { helper, root, name, sid: null, workspace, runtime, files: [], recordsDir };
  try {
    // The record goes first, so a Core that dies at any point after this leaves something the next one can sweep.
    fs.mkdirSync(recordsDir, { recursive: true });
    fs.writeFileSync(recordFile(recordsDir, name), JSON.stringify({ name, workspace, runtime: runtime.dir, corePid: process.pid, at: Date.now() }));
    const names = new Set();
    for (const src of files) {
      const base = path.basename(src);
      if (names.has(base)) throw new SandboxError(`two worker files are both named ${base}`);
      names.add(base);
      const dst = path.join(workspace, base);
      fs.copyFileSync(src, dst);
      sb.files.push(dst);
    }
    sb.sid = helperCall(helper, ['prepare', '--name', name, '--workspace', workspace, '--grant-rx', runtime.dir]).sid;
    return sb;
  } catch (e) {
    cleanupSandbox(sb);
    throw e instanceof SandboxError ? e : new SandboxError(e.message);
  }
}

/** Starts Node in the sandbox. stdout's first line is the launcher's header; everything after it is the worker's. */
export function spawnInSandbox(sb, nodeArgs, { memoryMb = DEFAULT_MEMORY_MB } = {}) {
  // The worker's whole environment. Windows rewrites LOCALAPPDATA, TEMP and TMP to the package's folder inside it.
  const env = [`SystemRoot=${hostEnv().SystemRoot}`, `LOCALAPPDATA=${sb.workspace}`];
  const args = ['run', '--name', sb.name, '--workspace', sb.workspace, '--parent', String(process.pid), '--memory-mb', String(memoryMb),
    ...env.flatMap((e) => ['--env', e]), '--', sb.runtime.exe, ...nodeArgs];
  return spawn(sb.helper, args, { stdio: ['pipe', 'pipe', 'pipe'], windowsHide: true, env: hostEnv() });
}

/** Deletes the run's profile (and its read+execute grant on the runtime) and wipes its workspace. Safe to repeat. */
export function cleanupSandbox(sb) {
  let profileDeleted = false;
  let workspaceRemoved = false;
  try {
    helperCall(sb.helper, ['cleanup', '--name', sb.name, '--revoke', sb.runtime.dir]);
    profileDeleted = true;
  } catch { /* reported in the result */ }
  try { fs.rmSync(sb.workspace, { recursive: true, force: true, maxRetries: 10, retryDelay: 50 }); } catch { /* reported below */ }
  workspaceRemoved = !fs.existsSync(sb.workspace);
  if (profileDeleted && workspaceRemoved) fs.rmSync(recordFile(sb.recordsDir, sb.name), { force: true });
  return { profileDeleted, workspaceRemoved };
}

const alive = (pid) => { try { process.kill(pid, 0); return true; } catch (e) { return e.code === 'EPERM'; } };

/** Cleans up sandboxes recorded by a Core process that is no longer running. Returns the profile names swept. */
export function sweepSandboxes({ helper, root = DEFAULT_SANDBOX_ROOT, recordsDir }) {
  if (!helper || !fs.existsSync(recordsDir)) return [];
  const swept = [];
  for (const file of fs.readdirSync(recordsDir)) {
    let rec;
    try { rec = JSON.parse(fs.readFileSync(path.join(recordsDir, file), 'utf8')); } catch { continue; }
    if (!NAME.test(rec?.name ?? '') || `${rec.name}.json` !== file || rec.corePid === process.pid || alive(rec.corePid)) continue;
    // Only ever paths under our own root: a record can't point the sweep anywhere else.
    const inside = (p) => typeof p === 'string' && path.dirname(path.resolve(p)) === path.resolve(root);
    if (!inside(rec.workspace) || !inside(rec.runtime)) continue;
    cleanupSandbox({ helper, name: rec.name, workspace: rec.workspace, runtime: { dir: rec.runtime }, recordsDir });
    swept.push(rec.name);
  }
  return swept;
}
