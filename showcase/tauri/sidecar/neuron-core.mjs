// Neuron Core: the part of Griffin's Central Core that registers Neurons (workers), issues their assignments and decides,
// on its own records only, every request a Neuron makes. Nothing here is decided by a model or by the Neuron.
//
// - Registry: six role slots under one Griffin. Slot 1 is the read-only local evidence Neuron. Slots 2 and 3 are reserved
//   for browser-only Neurons and can never be registered, assigned or run. Slots 4-6 are defined but disabled.
// - Assignment: one record per task, bound to one Neuron identity, with an exact allowlist of canonical absolute file
//   paths, mode 'read', a Core-enforced expiry and a revocation flag, plus an unguessable credential valid only for that
//   Neuron and assignment. The broker matches it by hash; the Core holds the value only to hand it to the process it
//   starts for that assignment, and drops it when the assignment ends.
// - Broker: deny by default. Each request (hello, read, checkpoint, result) is checked for credential, identity,
//   assignment, expiry, revocation, the live process channel and, for reads, the exact path allowlist. There is no write,
//   exec or extend operation at all.
// - The Neuron runs as a separate process, so stopping it never depends on its own loop: emergencyStop kills it and
//   revokes the assignment for good. On Windows that process is inside an OS sandbox (neuron-sandbox.mjs): a fresh
//   AppContainer with no capabilities and a Job Object, in a disposable workspace, so the OS (not Node) stops it reading
//   host files or credentials and reaching any network; the emergency stop closes the job, and the kernel kills it.
//   Node's permission model stays on inside it as a second layer. Elsewhere it runs under Node's permission model only.
//   Either way its only channel is its stdin/stdout: one JSON message per line, the Core's broker on the other end.
// - Checkpoints go through store.mjs (writeJson/readJson) under the data folder, tagged with an HMAC under a key only the
//   Core holds. A checkpoint carries progress, never permissions: on resume everything is re-checked from the Core's own
//   records, and tampered, replayed or foreign checkpoints are refused.
import { spawn, spawnSync } from 'node:child_process';
import { createHash, createHmac, randomBytes, randomUUID, timingSafeEqual } from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { neuronPrincipal } from './central-core.mjs';
import { dataPaths } from './datadir.mjs';
import { redact } from './diagnostics.mjs';
import { excerptOf, linesOf, MAX_EVIDENCE, supports } from './neuron-evidence.mjs';
import { cleanupSandbox, DEFAULT_MEMORY_MB, DEFAULT_SANDBOX_ROOT, prepareSandbox, sandboxHelper, spawnInSandbox, sweepSandboxes } from './neuron-sandbox.mjs';
import { BLOCK, checkRead as safetyCheckRead } from './safety.mjs';
import { readJson, writeJson } from './store.mjs';

export const NEURON_STATES = Object.freeze(['idle', 'working', 'waiting', 'paused', 'completed', 'failed', 'offline']);
export const NEURON_SLOTS = Object.freeze([
  { slot: 1, role: 'evidence', kind: 'local-read', status: 'enabled' },
  { slot: 2, role: 'browser-research', kind: 'browser-only', status: 'reserved' },
  { slot: 3, role: 'browser-actions', kind: 'browser-only', status: 'reserved' },
  { slot: 4, role: null, kind: null, status: 'disabled' },
  { slot: 5, role: null, kind: null, status: 'disabled' },
  { slot: 6, role: null, kind: null, status: 'disabled' },
].map((s) => Object.freeze(s)));

export const DEFAULT_TTL_MS = 5 * 60_000; // simple retrieval (Security Spec s9)
export const MAX_TTL_MS = 15 * 60_000;
const MAX_FILES = 32;
const MAX_FILE_BYTES = 2 << 20;
const MAX_REFS = 200;
const OPS = new Set(['hello', 'read', 'checkpoint', 'result']);
const WORKER = fileURLToPath(new URL('./neuron-worker.mjs', import.meta.url));
const WORKER_LIBS = [fileURLToPath(new URL('./neuron-evidence.mjs', import.meta.url))];
const PERMISSION_FLAG = process.allowedNodeEnvironmentFlags.has('--permission') ? '--permission' : '--experimental-permission';
const MAX_LINE = 1 << 20; // one broker message; a worker that sends more without a newline is cut off
const OS_SANDBOXES = new Set(['appcontainer', 'none']);

export class NeuronError extends Error {
  constructor(code, message = code) { super(message); this.code = code; }
}

const sha = (s) => createHash('sha256').update(s).digest();
const isPlain = (v) => v != null && typeof v === 'object' && !Array.isArray(v) && Object.getPrototypeOf(v) === Object.prototype;
const isText = (v, max) => typeof v === 'string' && v.length > 0 && v.length <= max;

/** Why a requested path isn't usable as-is, before it's compared with the allowlist (null when its shape is fine). */
export function pathShapeProblem(p, platform = process.platform) {
  if (typeof p !== 'string' || !p || p.length > 1024 || /[\0-\x1f]/.test(p)) return 'bad_path';
  if (/^[\\/]{2}/.test(p)) return 'device_or_unc_path'; // \\server\share, \\?\C:\..., \\.\device, //server
  if (!path.isAbsolute(p) || (platform === 'win32' && !/^[A-Za-z]:\\/.test(p))) return 'relative_path';
  const segments = p.split(/[\\/]+/);
  if (segments.some((s) => s === '..' || s === '.')) return 'traversal';
  if (platform === 'win32') {
    if (p.indexOf(':', 2) !== -1) return 'stream_or_device'; // file.txt::$DATA, CON:
    if (segments.slice(1).some((s) => /[. ]$/.test(s))) return 'bad_path'; // Windows drops trailing dots and spaces
    if (p.includes('/')) return 'bad_path'; // canonical Windows paths use backslashes only
  }
  return null;
}

/** The exact canonical path of an allowed file, with its identity (dev/ino) so a later swap is caught. Files that
 *  safety.mjs never lets anything read (keys, passwords, other apps' private data) can't be allowlisted, and neither can
 *  anything in the Core's own folder (checkpoints, audit). */
function canonicalFile(p, coreDir) {
  if (typeof p !== 'string' || !p || /[\0]/.test(p)) throw new NeuronError('bad_allowlist', 'allowlist entries must be paths');
  const resolved = path.resolve(p);
  let lst;
  try { lst = fs.lstatSync(resolved); } catch { throw new NeuronError('bad_allowlist', 'an allowlisted file is missing'); }
  if (lst.isSymbolicLink()) throw new NeuronError('bad_allowlist', 'symlinks cannot be allowlisted');
  const canonical = fs.realpathSync.native(resolved);
  const st = fs.statSync(canonical, { bigint: true });
  if (!st.isFile()) throw new NeuronError('bad_allowlist', 'only regular files can be allowlisted');
  if (pathShapeProblem(canonical)) throw new NeuronError('bad_allowlist', 'this path cannot be allowlisted');
  if (safetyCheckRead(canonical, os.homedir()).level === BLOCK) throw new NeuronError('protected_file', 'safety.mjs never allows reading this file');
  const own = path.relative(coreDir, canonical);
  if (!own.startsWith('..') && !path.isAbsolute(own)) throw new NeuronError('protected_file', "the Core's own files cannot be allowlisted");
  return { canonical, dev: st.dev, ino: st.ino };
}

const exited = (child) => child.exitCode !== null || child.signalCode !== null;
const isAlive = (pid) => { try { process.kill(pid, 0); return true; } catch (e) { return e.code === 'EPERM'; } };

/** Ends a run's process without its help. Sandboxed: TerminateProcess on the launcher, which holds the only handle to
 *  the job, so the kernel kills the worker (KILL_ON_JOB_CLOSE). Otherwise: the process tree. */
function kill(run) {
  const { child } = run;
  if (!child || exited(child)) return;
  if (!run.sandbox && process.platform === 'win32') spawnSync('taskkill', ['/pid', String(child.pid), '/T', '/F'], { windowsHide: true, stdio: 'ignore' });
  try { child.kill('SIGKILL'); } catch { /* already gone */ }
}

/** Splits a stream into lines, calling onLine for each; onOverflow if a line grows past MAX_LINE. */
function readLines(stream, onLine, onOverflow) {
  let buffered = '';
  stream.setEncoding('utf8');
  stream.on('data', (chunk) => {
    buffered += chunk;
    let i;
    while ((i = buffered.indexOf('\n')) !== -1) {
      const line = buffered.slice(0, i).replace(/\r$/, '');
      buffered = buffered.slice(i + 1);
      if (line) onLine(line);
    }
    if (buffered.length > MAX_LINE) { buffered = ''; onOverflow(); }
  });
}

export function createNeuronCore({
  dir = path.join(dataPaths().dir, 'neurons'),
  key = randomBytes(32),
  now = Date.now,
  defaultTtlMs = DEFAULT_TTL_MS,
  workerPath = WORKER,
  workerLibs = WORKER_LIBS,
  // 'appcontainer' (the default on Windows; required, never silently dropped) or 'none' (elsewhere).
  osSandbox = process.platform === 'win32' ? 'appcontainer' : 'none',
  nodePermission = true, // Node's permission model inside the process, on top of the OS sandbox
  sandboxLauncher = sandboxHelper(),
  sandboxRoot = DEFAULT_SANDBOX_ROOT,
  workerMemoryMb = DEFAULT_MEMORY_MB,
  onEvent = () => {},
} = {}) {
  if (!OS_SANDBOXES.has(osSandbox)) throw new NeuronError('bad_option', `osSandbox must be one of ${[...OS_SANDBOXES].join(', ')}`);
  if (osSandbox === 'appcontainer' && process.platform !== 'win32') throw new NeuronError('bad_option', 'AppContainer sandboxes are Windows only');
  const neurons = new Map(); // neuronId -> { neuronId, slot, role, state, reason, principal, run }
  const assignments = new Map(); // assignmentId -> record (credential kept as a hash only)
  const byCredential = new Map(); // sha256(credential) hex -> assignmentId
  const credentials = new Map(); // assignmentId -> credential, only while the assignment is live
  const auditLog = [];
  const checkpointFile = (assignmentId) => path.join(dir, 'checkpoints', `${assignmentId}.json`);
  const auditFile = path.join(dir, 'audit.json');
  const sandboxRecords = path.join(dir, 'sandboxes');

  function audit(event, fields = {}) {
    const entry = { at: new Date(now()).toISOString(), event };
    for (const k of ['op', 'neuronId', 'assignmentId', 'reason', 'file', 'slot', 'pid', 'sid']) {
      if (fields[k] !== undefined && fields[k] !== null) entry[k] = typeof fields[k] === 'string' ? redact(fields[k]).slice(0, 300) : fields[k];
    }
    auditLog.push(entry);
    if (auditLog.length > 2000) auditLog.splice(0, auditLog.length - 2000);
    writeJson(auditFile, () => auditLog.slice(-1000));
    onEvent({ type: 'audit', ...entry });
  }
  const deny = (reason, fields = {}) => { audit('deny', { ...fields, reason }); return { ok: false, error: reason }; };

  function setState(n, state, reason = null) {
    n.state = state;
    n.reason = reason;
    onEvent({ type: 'state', neuronId: n.neuronId, state, reason });
  }

  const publicAssignment = (a) => ({
    assignmentId: a.assignmentId, neuronId: a.neuronId, goal: a.goal, question: a.question, candidates: [...a.candidates], cues: [...a.cues],
    allowedFiles: a.files.map((f) => f.canonical), mode: a.mode, issuedAt: a.issuedAt, expiresAt: a.expiresAt, revoked: a.revoked,
  });

  function revoke(a, reason) {
    if (a.revoked) return;
    a.revoked = true;
    a.revokedReason = reason;
    byCredential.delete(a.credentialHash);
    credentials.delete(a.assignmentId);
    clearTimeout(a.timer);
    audit('revoke', { neuronId: a.neuronId, assignmentId: a.assignmentId, reason });
  }

  // ---------- registry ----------

  function registry() {
    return NEURON_SLOTS.map((s) => {
      const n = [...neurons.values()].find((x) => x.slot === s.slot);
      return { ...s, neuronId: n?.neuronId ?? null, state: n ? n.state : s.status === 'enabled' ? 'idle' : 'offline', schedulable: s.status === 'enabled' };
    });
  }

  function slotFor(role) {
    const named = (typeof role === 'string' && role) || Number.isInteger(role);
    const slot = named && NEURON_SLOTS.find((s) => (typeof role === 'string' ? s.role === role : s.slot === role));
    if (!slot) return { error: 'unknown_role' };
    if (slot.status === 'reserved') return { error: 'reserved_role' };
    if (slot.status !== 'enabled') return { error: 'disabled_role' };
    return { slot };
  }

  function register(role) {
    const { slot, error } = slotFor(role);
    if (error) { audit('deny', { op: 'register', reason: error }); throw new NeuronError(error); }
    if ([...neurons.values()].some((n) => n.slot === slot.slot)) { audit('deny', { op: 'register', reason: 'slot_taken', slot: slot.slot }); throw new NeuronError('slot_taken'); }
    const neuronId = `neuron-${slot.slot}-${randomBytes(8).toString('hex')}`;
    const n = { neuronId, slot: slot.slot, role: slot.role, state: 'idle', reason: null, principal: neuronPrincipal(neuronId), run: null };
    neurons.set(neuronId, n);
    audit('register', { neuronId, slot: slot.slot });
    onEvent({ type: 'state', neuronId, state: 'idle', reason: null });
    return { neuronId, slot: slot.slot, role: slot.role, principal: n.principal };
  }

  // ---------- assignments ----------

  function assign(neuronId, { goal, question, candidates, cues, allowedFiles, ttlMs = defaultTtlMs } = {}) {
    const n = neurons.get(neuronId);
    const fail = (code, message) => { audit('deny', { op: 'assign', neuronId: n ? neuronId : null, reason: code }); throw new NeuronError(code, message); };
    if (!n) fail('unknown_neuron');
    if (!slotFor(n.slot).slot) fail('reserved_role');
    if (n.run) fail('busy', 'this Neuron is still running');
    if ([...assignments.values()].some((a) => a.neuronId === neuronId && !a.revoked && now() < a.expiresAt)) fail('busy', 'this Neuron already holds a live assignment');
    if (!isText(goal, 500) || !isText(question, 500)) fail('bad_assignment', 'goal and question are required');
    if (!Array.isArray(candidates) || !candidates.length || candidates.length > 20 || !candidates.every((c) => isText(c, 64))) fail('bad_assignment', 'candidates are required');
    if (!Array.isArray(cues) || !cues.length || cues.length > 20 || !cues.every((c) => isText(c, 64))) fail('bad_assignment', 'cues are required');
    if (!Array.isArray(allowedFiles) || !allowedFiles.length || allowedFiles.length > MAX_FILES) fail('bad_allowlist', 'one to 32 files');
    let files;
    let coreDir = path.resolve(dir);
    try { coreDir = fs.realpathSync.native(coreDir); } catch { /* not made yet */ }
    try { files = allowedFiles.map((f) => canonicalFile(f, coreDir)); } catch (e) { fail(e.code ?? 'bad_allowlist', e.message); }
    if (new Set(files.map((f) => f.canonical)).size !== files.length) fail('bad_allowlist', 'duplicate files');
    const ttl = Math.max(1, Math.min(Number(ttlMs) || defaultTtlMs, MAX_TTL_MS));
    const credential = randomBytes(32).toString('base64url');
    const issuedAt = now();
    const a = {
      assignmentId: randomUUID(), neuronId, goal, question, candidates: [...candidates], cues: [...cues], files, mode: 'read',
      issuedAt, expiresAt: issuedAt + ttl, revoked: false, revokedReason: null,
      credentialHash: sha(credential).toString('hex'), checkpointSeq: 0, completed: null, timer: null,
    };
    a.allowed = new Map(files.map((f) => [f.canonical, f]));
    assignments.set(a.assignmentId, a);
    byCredential.set(a.credentialHash, a.assignmentId);
    credentials.set(a.assignmentId, credential);
    // Backstop for a run that outlives its assignment: the Core ends it whatever the Neuron is doing.
    a.timer = setTimeout(() => expire(a), ttl);
    a.timer.unref?.();
    setState(n, 'waiting');
    audit('grant', { op: 'assign', neuronId, assignmentId: a.assignmentId });
    return { assignment: publicAssignment(a), credential };
  }

  function expire(a) {
    if (a.revoked) return;
    revoke(a, 'expired');
    const n = neurons.get(a.neuronId);
    if (n?.run?.assignmentId === a.assignmentId) stopRun(n, 'expired', 'failed');
    else if (n && n.state !== 'offline' && n.state !== 'completed') setState(n, 'failed', 'expired');
  }

  /** The assignment's own record says whether it may still be used; nothing the Neuron sends can change that. */
  function liveAssignment(a) {
    if (!a) return 'unknown_assignment';
    if (a.revoked) return a.revokedReason === 'expired' ? 'expired' : 'revoked';
    if (now() >= a.expiresAt) { expire(a); return 'expired'; }
    const n = neurons.get(a.neuronId);
    if (!n || n.state === 'offline') return 'revoked';
    return null;
  }

  // ---------- the broker ----------

  /** Every Neuron request ends up here. `channel` is the child process the message came over (null: from outside). */
  async function broker(request, channel = null) {
    if (!isPlain(request)) return deny('malformed');
    const { op } = request;
    if (!OPS.has(op)) return deny('unknown_op', { op: typeof op === 'string' ? op : null });
    if (typeof request.credential !== 'string' || request.credential.length > 200) return deny('unknown_credential', { op });
    const hash = sha(request.credential);
    const id = byCredential.get(hash.toString('hex'));
    const a = id && assignments.get(id);
    if (!a || !timingSafeEqual(hash, Buffer.from(a.credentialHash, 'hex'))) {
      // A revoked credential is no longer in the index: say so when the claimed assignment is a revoked one it belonged to.
      const claimed = assignments.get(request.assignmentId);
      if (claimed?.revoked && claimed.credentialHash === hash.toString('hex')) return deny(claimed.revokedReason === 'expired' ? 'expired' : 'revoked', { op, neuronId: claimed.neuronId, assignmentId: claimed.assignmentId });
      return deny('unknown_credential', { op });
    }
    const ids = { op, neuronId: a.neuronId, assignmentId: a.assignmentId };
    if (request.neuronId !== a.neuronId || request.assignmentId !== a.assignmentId) return deny('identity_mismatch', ids);
    const dead = liveAssignment(a);
    if (dead) return deny(dead, ids);
    if (a.mode !== 'read') return deny('mode', ids);
    const n = neurons.get(a.neuronId);
    if (op === 'hello') {
      if (channel && n.run?.child !== channel) return deny('channel_mismatch', ids);
      if (!channel && n.run) return deny('already_connected', ids); // a second connection never takes over a live run
      audit('grant', ids);
      return { ok: true, data: { assignmentId: a.assignmentId, expiresAt: a.expiresAt } };
    }
    // Work happens only over the channel of the process the Core started for this assignment.
    if (!channel || !n.run || n.run.child !== channel || n.run.assignmentId !== a.assignmentId) return deny('channel_mismatch', ids);
    if (op === 'read') return read(a, request.file, ids);
    if (op === 'checkpoint') return checkpoint(a, n, request, ids);
    return result(a, n, request, ids);
  }

  /** The allowlist decision for one requested path: its exact canonical form must be on the assignment's list. */
  function pathDecision(a, file) {
    const shape = pathShapeProblem(file);
    if (shape) return { error: shape };
    const allowed = a.allowed.get(file);
    return allowed ? { allowed } : { error: 'out_of_scope' };
  }

  function read(a, file, ids) {
    const logged = { ...ids, file: typeof file === 'string' ? file : null };
    const { allowed, error } = pathDecision(a, file);
    if (error) return deny(error, logged);
    const text = readAllowed(allowed);
    if (typeof text !== 'string') return deny(text.error, logged);
    audit('grant', logged);
    return { ok: true, data: { text } };
  }

  /** Reads an allowlisted file only if it's still exactly the file that was allowlisted (no symlink or swap since). */
  function readAllowed({ canonical, dev, ino }) {
    let real;
    try { real = fs.realpathSync.native(canonical); } catch { return { error: 'missing' }; }
    if (real !== canonical) return { error: 'symlink_escape' };
    let fd;
    try {
      if (fs.lstatSync(canonical).isSymbolicLink()) return { error: 'symlink_escape' };
      fd = fs.openSync(canonical, 'r');
      const st = fs.fstatSync(fd, { bigint: true });
      if (!st.isFile()) return { error: 'not_a_file' };
      if (st.dev !== dev || st.ino !== ino) return { error: 'file_changed' };
      if (st.size > BigInt(MAX_FILE_BYTES)) return { error: 'too_large' };
      return fs.readFileSync(fd, 'utf8');
    } catch {
      return { error: 'unreadable' };
    } finally {
      if (fd !== undefined) fs.closeSync(fd);
    }
  }

  /** Re-checks one source reference against the file itself: allowlisted, the line exists, the excerpt is that line. */
  function verifyReference(a, ref, cache, candidate = ref?.candidate) {
    if (!isPlain(ref) || typeof ref.file !== 'string' || !Number.isInteger(ref.line) || ref.line < 1 || typeof ref.excerpt !== 'string') return 'malformed_reference';
    const allowed = a.allowed.get(ref.file);
    if (!allowed) return 'reference_out_of_scope';
    if (!cache.has(ref.file)) {
      const text = readAllowed(allowed);
      if (typeof text !== 'string') return `reference_${text.error}`;
      cache.set(ref.file, linesOf(text));
    }
    const lines = cache.get(ref.file);
    if (ref.line > lines.length) return 'reference_line_missing';
    if (ref.excerpt !== excerptOf(lines[ref.line - 1]) || !ref.excerpt) return 'reference_excerpt_mismatch';
    if (!a.candidates.includes(candidate) || !supports(candidate, lines[ref.line - 1], a.cues)) return 'reference_unsupported';
    return null;
  }

  /** The progress the Core is willing to keep, rebuilt field by field. Anything else in the input is dropped. */
  function cleanProgress(a, input, cache, previous = 0) {
    const { completedWork, sourceReferences, blockers = [], nextStep } = input ?? {};
    if (!Array.isArray(completedWork) || completedWork.length > a.files.length || completedWork.length < previous) return { error: 'bad_progress' };
    const work = [];
    for (const [i, item] of completedWork.entries()) {
      if (!isPlain(item) || item.file !== a.files[i].canonical || !isPlain(item.hits)) return { error: 'bad_progress' };
      const hits = {};
      for (const c of a.candidates) {
        const v = item.hits[c] ?? 0;
        if (!Number.isInteger(v) || v < 0 || v > 1e6) return { error: 'bad_progress' };
        hits[c] = v;
      }
      if (Object.keys(item.hits).some((k) => !a.candidates.includes(k))) return { error: 'bad_progress' };
      work.push({ file: item.file, hits });
    }
    if (!Array.isArray(sourceReferences) || sourceReferences.length > MAX_REFS) return { error: 'bad_progress' };
    const done = new Set(work.map((w) => w.file));
    const refs = [];
    for (const ref of sourceReferences) {
      if (!done.has(ref?.file)) return { error: 'reference_out_of_scope' };
      const problem = verifyReference(a, ref, cache);
      if (problem) return { error: problem };
      refs.push({ file: ref.file, line: ref.line, excerpt: ref.excerpt, candidate: ref.candidate });
    }
    if (!Array.isArray(blockers) || blockers.length > 5 || !blockers.every((b) => isText(b, 200))) return { error: 'bad_progress' };
    const expectedNext = a.files[work.length]?.canonical ?? 'report';
    if (nextStep !== expectedNext) return { error: 'bad_progress' };
    return { progress: { completedWork: work, blockers: blockers.map((b) => redact(b)), nextStep, sourceReferences: refs } };
  }

  const TAGGED = ['version', 'assignmentId', 'neuronId', 'seq', 'goal', 'completedWork', 'blockers', 'nextStep', 'sourceReferences', 'savedAt'];
  const tagOf = (record) => createHmac('sha256', key).update(JSON.stringify(TAGGED.map((k) => record[k] ?? null))).digest();

  async function checkpoint(a, n, request, ids) {
    const { progress, error } = cleanProgress(a, request, new Map(), n.run.progressFiles ?? 0);
    if (error) return deny(error, ids);
    const record = { version: 1, assignmentId: a.assignmentId, neuronId: a.neuronId, seq: a.checkpointSeq + 1, goal: a.goal, ...progress, savedAt: now() };
    record.tag = tagOf(record).toString('base64url');
    try { await writeJson(checkpointFile(a.assignmentId), record, { strict: true }); } catch { return deny('checkpoint_write_failed', ids); }
    a.checkpointSeq = record.seq;
    n.run.progressFiles = progress.completedWork.length;
    audit('checkpoint', { ...ids, reason: `seq ${record.seq}` });
    onEvent({ type: 'checkpoint', neuronId: a.neuronId, assignmentId: a.assignmentId, seq: record.seq, completed: progress.completedWork.length });
    // An interruption the Core planned: the checkpoint is on disk, so the process is ended before it hears back.
    if (n.run.pauseAfterFiles && progress.completedWork.length >= n.run.pauseAfterFiles && progress.nextStep !== 'report') {
      stopRun(n, 'interrupted', 'paused');
      return { ok: false, error: 'paused' };
    }
    if (liveAssignment(a)) return deny(liveAssignment(a), ids); // stopped or expired while the write was landing
    return { ok: true, data: { seq: record.seq } };
  }

  /** Loads the assignment's checkpoint and checks it against the Core's own records; never trusts what it says. */
  function loadCheckpoint(a) {
    const record = readJson(checkpointFile(a.assignmentId));
    if (!isPlain(record) || record.version !== 1 || typeof record.tag !== 'string') return { error: 'checkpoint_missing_or_malformed' };
    const given = Buffer.from(record.tag, 'base64url');
    const want = tagOf(record);
    if (given.length !== want.length || !timingSafeEqual(given, want)) return { error: 'checkpoint_tampered' };
    if (record.assignmentId !== a.assignmentId || record.neuronId !== a.neuronId) return { error: 'checkpoint_foreign' };
    if (record.seq !== a.checkpointSeq) return { error: 'checkpoint_replayed' };
    if (record.goal !== a.goal) return { error: 'checkpoint_foreign' };
    // Permission-looking fields (allowedFiles, expiresAt, role, credential, ...) are never read: only progress is kept,
    // and it's re-verified against the files as if the Neuron had just sent it.
    const { progress, error } = cleanProgress(a, record, new Map());
    if (error) return { error: `checkpoint_${error}` };
    return { checkpoint: progress };
  }

  async function result(a, n, request, ids) {
    const { answer, evidence } = request;
    if (answer === null) return finish(a, n, ids, 'failed', 'no_evidence');
    if (!a.candidates.includes(answer)) return deny('result_unknown_answer', ids);
    if (!Array.isArray(evidence) || !evidence.length || evidence.length > MAX_EVIDENCE) return deny('result_bad_evidence', ids);
    const cache = new Map();
    for (const ref of evidence) {
      const problem = verifyReference(a, ref, cache, answer);
      if (problem) return deny(problem, ids);
    }
    const verified = { answer, evidence: evidence.map(({ file, line, excerpt }) => ({ file, line, excerpt })), verified: true };
    return finish(a, n, ids, 'completed', null, verified);
  }

  function finish(a, n, ids, state, reason, verified = null) {
    a.completed = verified;
    audit(state === 'completed' ? 'complete' : 'fail', { ...ids, reason });
    revoke(a, state === 'completed' ? 'completed' : reason);
    stopRun(n, reason ?? 'completed', state, verified);
    return { ok: true, data: { accepted: state === 'completed' } };
  }

  // ---------- running ----------

  // Leftovers of a Core that died mid-run (its profiles and workspaces) are cleaned up before anything new starts.
  if (osSandbox === 'appcontainer' && sandboxLauncher) {
    try {
      for (const name of sweepSandboxes({ helper: sandboxLauncher, root: sandboxRoot, recordsDir: sandboxRecords })) audit('sandbox_swept', { reason: name });
    } catch { /* best effort; each run still gets its own fresh sandbox */ }
  }

  /** Ends a run from the Core's side. The run settles only once its process is gone and its sandbox cleaned up. */
  function stopRun(n, reason, state, result = null) {
    const run = n.run;
    if (!run) { setState(n, state, reason); return; }
    n.run = null;
    run.stopped = true;
    kill(run);
    setState(n, state, state === 'completed' ? null : reason);
    // The run is over once its process is gone, not when it's been asked to go.
    run.ended.then(() => run.settle({ state, reason: state === 'completed' ? null : reason, result, pid: run.pid }));
  }

  /** Waits for the run's process (and, sandboxed, the worker inside the job) to be gone, then wipes the sandbox. */
  async function teardown(run) {
    await waitExit(run.child);
    if (!run.sandbox) return;
    // The launcher held the only job handle, so its exit kills the worker; this waits for the kernel to finish that.
    const deadline = Date.now() + 5000;
    while (run.pid && isAlive(run.pid) && Date.now() < deadline) await new Promise((r) => setTimeout(r, 20));
    const ids = { neuronId: run.neuronId, assignmentId: run.assignmentId, pid: run.pid };
    if (run.pid && isAlive(run.pid)) audit('sandbox_kill_timeout', ids);
    const cleaned = cleanupSandbox(run.sandbox);
    audit('sandbox_cleanup', { ...ids, sid: run.sandbox.sid, reason: cleaned.profileDeleted && cleaned.workspaceRemoved ? 'clean' : `profile ${cleaned.profileDeleted}, workspace ${cleaned.workspaceRemoved}` });
    onEvent({ type: 'sandbox', phase: 'cleaned', ...ids, sid: run.sandbox.sid, profile: run.sandbox.name, workspace: run.sandbox.workspace, ...cleaned });
  }

  /** Starts the worker process: inside the OS sandbox (Windows) or as a plain child, Node's permission model either way. */
  function launch(a) {
    const permission = (files) => (nodePermission ? [PERMISSION_FLAG, ...files.map((f) => `--allow-fs-read=${f}`)] : []);
    if (osSandbox === 'appcontainer') {
      const sb = prepareSandbox({ helper: sandboxLauncher, root: sandboxRoot, files: [workerPath, ...workerLibs], recordsDir: sandboxRecords });
      // The worker loads its scripts from its own workspace. --preserve-symlinks keeps Node from resolving their real
      // path by walking up from C:\, which the AppContainer may not even look at.
      const args = ['--preserve-symlinks', '--preserve-symlinks-main', ...permission(sb.files), sb.files[0]];
      try {
        return { child: spawnInSandbox(sb, args, { memoryMb: workerMemoryMb }), sandbox: sb };
      } catch (e) {
        cleanupSandbox(sb);
        throw e;
      }
    }
    const env = process.env.SystemRoot ? { SystemRoot: process.env.SystemRoot } : {};
    const child = spawn(process.execPath, [...permission([workerPath, ...workerLibs]), workerPath], { stdio: ['pipe', 'pipe', 'pipe'], env, windowsHide: true });
    return { child, sandbox: null };
  }

  function start(assignmentId, { resume = false, pauseAfterFiles = 0, stepDelayMs = 0 } = {}) {
    const a = assignments.get(assignmentId);
    const n = a && neurons.get(a.neuronId);
    const refuse = (reason) => { audit('deny', { op: resume ? 'resume' : 'run', neuronId: a?.neuronId, assignmentId: a ? assignmentId : null, reason }); return Promise.resolve({ state: 'denied', reason }); };
    if (!a || !n) return refuse('unknown_assignment');
    const dead = liveAssignment(a);
    if (dead) return refuse(dead);
    if (n.run) return refuse('busy');
    let checkpoint = null;
    if (resume) {
      if (!a.checkpointSeq) return refuse('no_checkpoint');
      const loaded = loadCheckpoint(a);
      if (loaded.error) {
        revoke(a, loaded.error); // fail closed: a new run needs a new assignment
        setState(n, 'failed', loaded.error);
        return refuse(loaded.error);
      }
      checkpoint = loaded.checkpoint;
    } else if (a.checkpointSeq) return refuse('use_resume');

    // No OS sandbox, no run: a missing or broken launcher never falls back to running the worker unsandboxed.
    let launched;
    try { launched = launch(a); } catch (e) { audit('sandbox_error', { neuronId: a.neuronId, assignmentId, reason: e.message }); return refuse('sandbox_unavailable'); }
    const { child, sandbox } = launched;
    let settle;
    const done = new Promise((r) => { settle = r; });
    const run = {
      child, sandbox, neuronId: a.neuronId, assignmentId, pauseAfterFiles, progressFiles: checkpoint?.completedWork.length ?? 0, stopped: false, settle,
      pid: sandbox ? null : child.pid, // sandboxed: the worker's own pid, from the launcher's header
    };
    run.ended = teardown(run);
    n.run = run;
    setState(n, 'working');
    audit(resume ? 'resume' : 'run', { neuronId: a.neuronId, assignmentId, pid: child.pid, sid: sandbox?.sid });
    const send = (message) => { if (!run.stopped && child.stdin.writable) child.stdin.write(`${JSON.stringify(message)}\n`); };
    child.stdin.on('error', () => {}); // a worker that's gone; 'exit' handles it

    // The process ended (or never started) without the Core ending it: the run failed, but the assignment and its
    // checkpoint remain, so resume() can continue it while the assignment is live.
    const lost = (reason) => {
      if (run.stopped) return;
      n.run = null;
      run.stopped = true;
      kill(run);
      audit('fail', { neuronId: a.neuronId, assignmentId, reason });
      setState(n, 'failed', 'worker_exited');
      run.ended.then(() => settle({ state: 'failed', reason: 'worker_exited', result: null, pid: run.pid }));
    };
    let header = !sandbox;
    readLines(child.stdout, async (line) => {
      if (!header) {
        // The launcher's line, written while the worker was still suspended: nothing from the worker comes before it.
        header = true;
        let h = null;
        try { h = JSON.parse(line); } catch { /* below */ }
        if (!h?.ok || !Number.isInteger(h.pid) || h.sid !== sandbox.sid) return lost(`sandbox_start ${redact(String(h?.error ?? 'bad header')).slice(0, 200)}`);
        run.pid = h.pid;
        audit('sandbox', { neuronId: a.neuronId, assignmentId, pid: h.pid, sid: h.sid });
        onEvent({ type: 'sandbox', phase: 'started', neuronId: a.neuronId, assignmentId, pid: h.pid, launcherPid: child.pid, sid: h.sid, profile: sandbox.name, workspace: sandbox.workspace });
        return;
      }
      let message = null;
      try { message = JSON.parse(line); } catch { /* malformed: the broker says so */ }
      const reply = await broker(message, child);
      if (!run.stopped && isPlain(message) && Number.isInteger(message.rid)) send({ rid: message.rid, ...reply });
    }, () => lost('worker_protocol'));
    child.stderr.setEncoding('utf8');
    child.stderr.on('data', (text) => onEvent({ type: 'worker_stderr', neuronId: a.neuronId, assignmentId, text: redact(text).slice(0, 4000) }));
    child.on('exit', (code, signal) => lost(`worker_exited ${code ?? signal}`));
    child.on('error', (e) => lost(`worker_error ${e.code ?? 'unknown'}`));
    send({
      type: 'start', credential: credentials.get(assignmentId), neuronId: a.neuronId, assignmentId, goal: a.goal, question: a.question,
      candidates: a.candidates, cues: a.cues, files: a.files.map((f) => f.canonical), checkpoint, stepDelayMs,
    });
    return done;
  }

  function waitExit(child) {
    if (exited(child)) return Promise.resolve();
    return new Promise((r) => child.once('exit', () => r()));
  }

  /** Kills the Neuron's process (sandboxed: its whole job) and revokes its assignments for good, without asking it. */
  async function emergencyStop(target, reason = 'emergency_stop') {
    const a = assignments.get(target);
    const n = neurons.get(target) ?? (a && neurons.get(a.neuronId));
    if (!n) { audit('deny', { op: 'emergency_stop', reason: 'unknown_target' }); return { stopped: false, reason: 'unknown_target' }; }
    const run = n.run;
    const revoked = [];
    for (const x of assignments.values()) {
      if (x.neuronId !== n.neuronId || x.revoked) continue;
      revoke(x, 'emergency_stop');
      revoked.push(x.assignmentId);
    }
    if (n.run) stopRun(n, 'emergency_stop', 'offline');
    else setState(n, 'offline', 'emergency_stop');
    audit('stop', { neuronId: n.neuronId, reason: String(reason).slice(0, 200), pid: run?.pid, sid: run?.sandbox?.sid });
    if (run) await run.ended;
    return { stopped: true, neuronId: n.neuronId, pid: run?.pid ?? null, revoked };
  }

  return {
    registry,
    register,
    assign,
    /** Starts a fresh run of an assignment; resolves when its process has exited ({ state, reason, result, pid }). */
    run: (assignmentId, opts) => start(assignmentId, { ...opts, resume: false }),
    /** Continues an interrupted assignment from its checkpoint, after re-checking everything from the Core's records. */
    resume: (assignmentId, opts) => start(assignmentId, { ...opts, resume: true }),
    /** Interrupts the running task from outside (its checkpoint stays); resume() continues it. */
    pause(neuronId) {
      const n = neurons.get(neuronId);
      if (!n?.run) return false;
      audit('pause', { neuronId, assignmentId: n.run.assignmentId });
      stopRun(n, 'interrupted', 'paused');
      return true;
    },
    revoke(assignmentId, reason = 'revoked') {
      const a = assignments.get(assignmentId);
      if (!a) return false;
      revoke(a, reason);
      const n = neurons.get(a.neuronId);
      if (n?.run?.assignmentId === assignmentId) stopRun(n, reason, 'failed');
      return true;
    },
    emergencyStop,
    /** A Neuron (re)connecting from outside a run the Core started: only ever a check, never a way in. */
    reconnect: (request) => broker({ ...request, op: 'hello' }, null),
    broker: (request) => broker(request, null),
    /** Would the broker let this assignment read this path right now? The decision only, never the contents. */
    checkRead(assignmentId, file) {
      const a = assignments.get(assignmentId);
      const ids = { op: 'check_read', neuronId: a?.neuronId, assignmentId: a ? assignmentId : null, file: typeof file === 'string' ? file : null };
      const dead = liveAssignment(a);
      if (dead) return deny(dead, ids);
      const { allowed, error } = pathDecision(a, file);
      if (error) return deny(error, ids);
      const text = readAllowed(allowed);
      if (typeof text !== 'string') return deny(text.error, ids);
      return { ok: true };
    },
    status(neuronId) {
      const n = neurons.get(neuronId);
      if (!n) return null;
      const sb = n.run?.sandbox;
      return {
        neuronId, slot: n.slot, role: n.role, state: n.state, reason: n.reason, assignmentId: n.run?.assignmentId ?? null, pid: n.run?.pid ?? null,
        sandbox: sb ? { kind: 'appcontainer', sid: sb.sid, profile: sb.name, workspace: sb.workspace, launcherPid: n.run.child.pid } : null,
      };
    },
    assignment: (assignmentId) => { const a = assignments.get(assignmentId); return a ? publicAssignment(a) : null; },
    checkpointPath: checkpointFile,
    principalOf: (neuronId) => neurons.get(neuronId)?.principal ?? null,
    audit: () => structuredClone(auditLog),
  };
}
