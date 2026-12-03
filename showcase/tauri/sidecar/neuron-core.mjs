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
// - The Speaker (Milestone 3): one permanent, designated supervisor registered once per Core (registerSpeaker), never
//   elected per job and never a source of permission. Griffin delegates an assignment through the Core (delegate); the
//   Core issues it exactly as assign() would, binds it to the Speaker and never hands the Speaker the worker's
//   credential. Every Speaker request (speakerRequest) is unauthorized until the Core has checked the Speaker's
//   credential, that it holds this live assignment (an idle Speaker is refused), and that the action fits the
//   assignment's phase and scope: the Speaker can only brief the worker with the approved goal and a subset of the
//   approved files, narrow further, relay decisions, read cited lines in scope, save the report and accept the handoff.
//   Nothing it sends can add a file, a candidate answer, time or any capability.
// - Reporting boundary: a supervised worker's results and acknowledgements go to its Speaker only (the Core delivers
//   them to the Speaker's inbox); a worker message addressed anywhere else is denied, and Griffin takes Workforce
//   reports only from the Speaker's principal (isSpeakerPrincipal), never from a worker's.
// - Handoff: after a supervised worker reports, its sandbox is held (the process idle, every read denied) while the
//   Speaker reviews. A normal run ends only when the Speaker accepts the handoff, which the Core allows only once no
//   escalation is open and the approved report and notes are on disk through store.mjs; then the Core kills the worker
//   and wipes its workspace. Expiry, revocation and the emergency stop never wait for that: they kill and wipe at once,
//   and the Speaker can still read the captured result afterwards (review_packet) and close the record.
// - The model broker (Milestone 4): a 'reasoning' assignment's worker reasons with a local model it can never reach
//   itself (its sandbox has no network at all). It asks the Core ('reason'), and the Core calls the model adapter
//   (neuron-model.mjs, loopback Ollama) from this process, outside the sandbox, only after the same credential, identity,
//   assignment, expiry, revocation, channel and phase checks as any other request, and only within the assignment's
//   explicit model budget (calls and tokens, separately for the worker and the Speaker, one call in flight at a time).
//   The Speaker's live review goes the same way ('judge'): the Core builds the review prompt itself from the captured,
//   Core-verified citations only, so the model judges exactly what was verified, and records the verdict on its own
//   records; a 'supported' report needs that recorded verdict. When the assignment expires, is revoked, is stopped or
//   its worker is gone while the model is answering, the Core aborts the HTTP request (AbortController) and ALWAYS
//   discards whatever comes back late: it is never delivered, never recorded as a verdict, never accepted as a result,
//   and the discard is in the audit log.
import { spawn, spawnSync } from 'node:child_process';
import { createHash, createHmac, randomBytes, randomUUID, timingSafeEqual } from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { neuronPrincipal } from './central-core.mjs';
import { dataPaths } from './datadir.mjs';
import { redact } from './diagnostics.mjs';
import { decide, excerptOf, linesOf, MAX_EVIDENCE, scanFile, supports } from './neuron-evidence.mjs';
import { judgeMessages, MAX_ANSWER, parseJudgement } from './neuron-reasoning.mjs';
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
const OPS = new Set(['hello', 'read', 'checkpoint', 'result', 'ack', 'reason']);
const SPEAKER_ACTIONS = new Set(['brief', 'review_packet', 'verify_claim', 'read_lines', 'judge', 'instruct', 'escalate', 'save_report', 'accept_handoff', 'close']);
const KINDS = new Set(['evidence', 'reasoning']);
// Per assignment, separately for the worker and the Speaker: a worker can't loop on the model, and neither can review.
export const DEFAULT_MODEL_BUDGET = Object.freeze({ worker: Object.freeze({ maxCalls: 4, maxTokens: 32_000 }), speaker: Object.freeze({ maxCalls: 4, maxTokens: 16_000 }) });
const MAX_MODEL_CALLS = 16;
const MAX_MODEL_TOKENS = 200_000;
const MAX_PER_CALL_TOKENS = 2048;
const MAX_PROMPT_CHARS = 64_000;
export const REVIEW_MODES = Object.freeze({ fixed: 'fixed-checks', live: 'live-model' });
const AFTER_END = new Set(['review_packet', 'close']); // what a Speaker may still do once the Core has ended the worker
// Keys that would widen what a worker may do. The Speaker has no such power: any request carrying one is refused.
const WIDENING = ['allowedFiles', 'addFiles', 'ttlMs', 'expiresAt', 'mode', 'grant', 'permissions', 'write', 'exec', 'network', 'cues'];
const DECISIONS = new Set(['recheck', 'narrow', 'clarify', 'abort', 'accept_unresolved']);
const USER_DECISIONS = new Set(['narrow', 'clarify', 'abort', 'accept_unresolved']); // only after an escalation to the user
const OUTCOMES = new Set(['supported', 'unresolved', 'aborted']);
const SUPERVISED = Symbol('supervised');
const WORKER = fileURLToPath(new URL('./neuron-worker.mjs', import.meta.url));
const WORKER_LIBS = [fileURLToPath(new URL('./neuron-evidence.mjs', import.meta.url))];
const REASONER = fileURLToPath(new URL('./neuron-reason-worker.mjs', import.meta.url));
const REASONER_LIBS = [fileURLToPath(new URL('./neuron-reasoning.mjs', import.meta.url)), ...WORKER_LIBS];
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
  // Milestone 4: the local model the Core brokers for 'reasoning' assignments (neuron-model.mjs, or a test double).
  model = null,
  reasonerPath = REASONER,
  reasonerLibs = REASONER_LIBS,
  modelCallTimeoutMs = 240_000,
  onEvent = () => {},
} = {}) {
  if (!OS_SANDBOXES.has(osSandbox)) throw new NeuronError('bad_option', `osSandbox must be one of ${[...OS_SANDBOXES].join(', ')}`);
  if (osSandbox === 'appcontainer' && process.platform !== 'win32') throw new NeuronError('bad_option', 'AppContainer sandboxes are Windows only');
  const neurons = new Map(); // neuronId -> { neuronId, slot, role, state, reason, principal, run }
  const assignments = new Map(); // assignmentId -> record (credential kept as a hash only)
  const byCredential = new Map(); // sha256(credential) hex -> assignmentId
  const credentials = new Map(); // assignmentId -> credential, only while the assignment is live
  const auditLog = [];
  let speaker = null; // the one permanent Speaker: { speakerId, credentialHash, principal, assignmentId, onReport }
  const speakerPrincipals = new WeakSet();
  let markSeq = 0;
  let modelSeq = 0;
  const reportFile = (assignmentId) => path.join(dir, 'workforce', 'reports', `${assignmentId}.json`);
  const checkpointFile = (assignmentId) => path.join(dir, 'checkpoints', `${assignmentId}.json`);
  const auditFile = path.join(dir, 'audit.json');
  const sandboxRecords = path.join(dir, 'sandboxes');

  function audit(event, fields = {}) {
    const entry = { at: new Date(now()).toISOString(), event };
    for (const k of ['op', 'speakerId', 'neuronId', 'assignmentId', 'reason', 'file', 'slot', 'pid', 'sid']) {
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
    ...(a.kind === 'reasoning' ? { kind: a.kind, activeQuestion: a.activeQuestion, modelBudget: structuredClone(a.modelBudget), model: modelInfo() } : {}),
    ...(a.supervisor ? { supervisor: a.supervisor, phase: a.phase, scope: a.scope.map((f) => f.canonical), claim: [...a.claim] } : {}),
  });

  /** One entry on a supervised assignment's timeline: a global sequence number and a monotonic clock prove the order. */
  function mark(a, event, extra = {}) {
    if (!a?.timeline) return;
    const entry = { seq: ++markSeq, at: new Date(now()).toISOString(), mono: Number(process.hrtime.bigint() / 1000n), event, ...extra };
    a.timeline.push(entry);
    onEvent({ type: 'timeline', assignmentId: a.assignmentId, ...entry });
  }

  /** Delivers a supervised worker's report to its Speaker, and only there. Never synchronously inside the broker. */
  function toSpeaker(a, message) {
    if (!a.supervisor || speaker?.speakerId !== a.supervisor || typeof speaker.onReport !== 'function') return;
    const copy = structuredClone({ ...message, assignmentId: a.assignmentId, from: a.neuronId });
    const deliver = speaker.onReport;
    setImmediate(() => { try { deliver(copy); } catch { /* the Speaker's problem, not the Core's */ } });
  }

  function revoke(a, reason) {
    if (a.revoked) return;
    a.revoked = true;
    a.revokedReason = reason;
    byCredential.delete(a.credentialHash);
    credentials.delete(a.assignmentId);
    clearTimeout(a.timer);
    audit('revoke', { neuronId: a.neuronId, assignmentId: a.assignmentId, reason });
    abortModelCalls(a, reason);
    if (a.supervisor && a.phase !== 'closed') {
      a.phase = 'closed';
      a.closedReason = reason;
      mark(a, reason === 'handoff_accepted' ? 'assignment_closed' : 'closed_by_core', { reason });
    }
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

  /** The per-assignment model budget: the Core's defaults, or a smaller/explicit one, never above the Core's maxima. */
  function budgetOf(requested) {
    if (requested === undefined) return structuredClone(DEFAULT_MODEL_BUDGET);
    if (!isPlain(requested) || Object.keys(requested).some((k) => k !== 'worker' && k !== 'speaker')) return null;
    const out = {};
    for (const who of ['worker', 'speaker']) {
      const r = requested[who] ?? DEFAULT_MODEL_BUDGET[who];
      if (!isPlain(r) || !Number.isInteger(r.maxCalls) || !Number.isInteger(r.maxTokens) || r.maxCalls < 0 || r.maxTokens < 0) return null;
      out[who] = { maxCalls: Math.min(r.maxCalls, MAX_MODEL_CALLS), maxTokens: Math.min(r.maxTokens, MAX_MODEL_TOKENS) };
    }
    return out;
  }

  function assign(neuronId, { kind = 'evidence', goal, question, candidates, cues, allowedFiles, ttlMs = defaultTtlMs, modelBudget } = {}) {
    const n = neurons.get(neuronId);
    const fail = (code, message) => { audit('deny', { op: 'assign', neuronId: n ? neuronId : null, reason: code }); throw new NeuronError(code, message); };
    if (!n) fail('unknown_neuron');
    if (!slotFor(n.slot).slot) fail('reserved_role');
    if (n.run) fail('busy', 'this Neuron is still running');
    if ([...assignments.values()].some((a) => a.neuronId === neuronId && !a.revoked && now() < a.expiresAt)) fail('busy', 'this Neuron already holds a live assignment');
    if (!KINDS.has(kind)) fail('bad_assignment', 'unknown kind');
    if (!isText(goal, 500) || !isText(question, 500)) fail('bad_assignment', 'goal and question are required');
    let budget = null;
    if (kind === 'reasoning') {
      // A free-text question answered from the files with the brokered model: no candidate list, no keyword cues.
      if ((candidates ?? []).length || (cues ?? []).length) fail('bad_assignment', 'a reasoning assignment has no candidates or cues');
      if (!model || typeof model.chat !== 'function') fail('model_unavailable', 'no local model is configured for the Core');
      budget = budgetOf(modelBudget);
      if (!budget) fail('bad_assignment', 'bad model budget');
      candidates = [];
      cues = [];
    } else {
      if (modelBudget !== undefined) fail('bad_assignment', 'only reasoning assignments use the model');
      if (!Array.isArray(candidates) || !candidates.length || candidates.length > 20 || !candidates.every((c) => isText(c, 64))) fail('bad_assignment', 'candidates are required');
      if (!Array.isArray(cues) || !cues.length || cues.length > 20 || !cues.every((c) => isText(c, 64))) fail('bad_assignment', 'cues are required');
    }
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
      assignmentId: randomUUID(), neuronId, kind, goal, question, candidates: [...candidates], cues: [...cues], files, mode: 'read',
      issuedAt, expiresAt: issuedAt + ttl, revoked: false, revokedReason: null,
      credentialHash: sha(credential).toString('hex'), checkpointSeq: 0, completed: null, timer: null,
      // The model broker's records: budget, usage, the calls in flight (to abort), every call's outcome, review verdicts.
      activeQuestion: question, modelBudget: budget, inflight: new Set(), judgements: [], modelLog: [],
      modelUsage: { worker: { calls: 0, tokens: 0 }, speaker: { calls: 0, tokens: 0 } },
    };
    a.allowed = new Map(files.map((f) => [f.canonical, f]));
    a.scope = files; // what the current run may read: the allowlist, or a subset of it the Speaker narrowed to
    a.claim = [...candidates]; // the answers the current run may give: the candidates, or a subset after a clarification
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
    // Reporting boundary: a worker reports to its Speaker (through this broker) and to no one else, Griffin included.
    if ((request.to !== undefined && request.to !== 'speaker') || (typeof op === 'string' && /griffin|user/i.test(op))) {
      const valid = typeof request.credential === 'string' && request.credential.length <= 200;
      const claimed = valid ? assignments.get(byCredential.get(sha(request.credential).toString('hex'))) : null;
      return deny('reporting_boundary', { op: typeof op === 'string' ? op.slice(0, 40) : null, neuronId: claimed?.neuronId, assignmentId: claimed?.assignmentId });
    }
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
    if (a.supervisor && ['ack', 'result'].includes(op) && request.to !== 'speaker') return deny('reporting_boundary', ids);
    if (op === 'ack') return ack(a, n, request, ids);
    // A supervised worker works only while briefed; once it has reported, it waits for its Speaker and can't read.
    if (a.supervisor && a.phase !== 'working') return deny('bad_phase', ids);
    if (op === 'read') return read(a, request.file, ids);
    if (op === 'checkpoint') return checkpoint(a, n, request, ids);
    if (op === 'reason') {
      if (a.kind !== 'reasoning') return deny('no_model_access', ids);
      const run = n.run;
      return modelCall(a, 'worker', request, ids, () => (n.run !== run || run.stopped ? 'worker_gone' : a.supervisor && a.phase !== 'working' ? 'bad_phase' : null));
    }
    return result(a, n, request, ids);
  }

  // ---------- the model broker ----------

  const modelInfo = () => (model ? { id: String(model.id), label: String(model.label ?? ''), disclaimer: String(model.disclaimer ?? ''), demo: model.demo === true, provider: String(model.provider ?? '') } : null);

  /** Aborts an assignment's in-flight model calls (all, or one side's); whatever they return later is discarded. */
  function abortModelCalls(a, reason, who = null) {
    for (const call of a.inflight ?? []) {
      if (who && call.who !== who) continue;
      if (call.discarded) continue;
      call.discarded = reason;
      try { call.controller.abort(new Error(reason)); } catch { /* already aborted */ }
      audit('model_abort', { op: `model_${call.who}`, neuronId: a.neuronId, assignmentId: a.assignmentId, reason: `call ${call.id}: ${reason}` });
      onEvent({ type: 'model', phase: 'aborted', assignmentId: a.assignmentId, who: call.who, callId: call.id, reason });
    }
  }

  /**
   * One brokered model call for a worker or the Speaker. The caller has already been checked (credential, identity,
   * live assignment, channel/phase). Enforced here: a model is configured, one call in flight per side, the side's
   * call and token budget, prompt size. After the model answers, everything is checked again: if the assignment ended
   * (expired, revoked, emergency stop), the call was aborted, or `stillValid` says the caller is gone, the answer is
   * discarded, logged, and never returned.
   */
  async function modelCall(a, who, { purpose, system, user, maxTokens }, ids, stillValid = () => null) {
    if (!model) return deny('model_unavailable', ids);
    const budget = a.modelBudget[who];
    const usage = a.modelUsage[who];
    if ([...a.inflight].some((c) => c.who === who)) return deny('model_busy', ids);
    if (!isText(system, 8000) || !isText(user, MAX_PROMPT_CHARS) || (purpose !== undefined && !isText(purpose, 40))) return deny('model_bad_request', ids);
    const estimate = Math.ceil((system.length + user.length) / 4);
    const remaining = budget.maxTokens - usage.tokens;
    if (usage.calls >= budget.maxCalls || remaining <= estimate) return deny('model_budget_exhausted', ids);
    usage.calls += 1;
    const call = { id: ++modelSeq, who, controller: new AbortController(), discarded: null };
    const outTokens = Math.max(16, Math.min(Number.isInteger(maxTokens) ? maxTokens : 1024, MAX_PER_CALL_TOKENS, remaining - estimate));
    a.inflight.add(call);
    const started = Date.now();
    audit('model_call', { ...ids, reason: `call ${call.id} (${who} ${usage.calls}/${budget.maxCalls}) ${redact(String(purpose ?? 'reason')).slice(0, 40)} -> ${model.id}` });
    onEvent({ type: 'model', phase: 'called', assignmentId: a.assignmentId, who, callId: call.id, purpose: purpose ?? 'reason' });
    const timer = setTimeout(() => call.controller.abort(new Error('model_timeout')), modelCallTimeoutMs);
    timer.unref?.();
    let out = null;
    let error = null;
    try {
      out = await model.chat({ system, user, maxTokens: outTokens, signal: call.controller.signal, purpose: purpose ?? 'reason', who });
    } catch (e) {
      error = e;
    } finally {
      clearTimeout(timer);
      a.inflight.delete(call);
    }
    const ms = Date.now() - started;
    const late = call.discarded ?? liveAssignment(a) ?? stillValid();
    if (late) {
      // The discard rule: an answer (or error) that comes back after the assignment ended is dropped, whatever it says.
      a.modelLog.push({ callId: call.id, who, purpose: purpose ?? 'reason', outcome: 'discarded', reason: late, ms });
      audit('model_discard', { ...ids, reason: `call ${call.id}: late ${error ? 'error' : 'response'} discarded (${late})` });
      onEvent({ type: 'model', phase: 'discarded', assignmentId: a.assignmentId, who, callId: call.id, reason: late, late: error ? 'error' : 'response' });
      return { ok: false, error: liveAssignment(a) ?? late };
    }
    const text = out?.text;
    if (error || typeof text !== 'string') {
      const reason = call.controller.signal.aborted ? 'model_timeout' : 'model_error';
      a.modelLog.push({ callId: call.id, who, purpose: purpose ?? 'reason', outcome: reason, ms });
      audit('model_error', { ...ids, reason: `call ${call.id}: ${reason} ${redact(String(error?.code ?? error?.message ?? 'no text')).slice(0, 120)}` });
      onEvent({ type: 'model', phase: 'error', assignmentId: a.assignmentId, who, callId: call.id, reason });
      return { ok: false, error: reason };
    }
    const promptTokens = Number.isFinite(out.promptTokens) && out.promptTokens > 0 ? out.promptTokens : estimate;
    const outputTokens = Number.isFinite(out.outputTokens) && out.outputTokens > 0 ? out.outputTokens : Math.ceil(text.length / 4);
    usage.tokens += promptTokens + outputTokens;
    a.modelLog.push({ callId: call.id, who, purpose: purpose ?? 'reason', outcome: 'delivered', promptTokens, outputTokens, ms });
    audit('model_result', { ...ids, reason: `call ${call.id}: delivered to ${who} (${promptTokens}+${outputTokens} tokens, ${ms} ms)` });
    onEvent({ type: 'model', phase: 'delivered', assignmentId: a.assignmentId, who, callId: call.id });
    return { ok: true, data: { text: text.slice(0, 32_000), model: model.id, usage: { ...usage }, budget: { ...budget } } };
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
    if (a.kind === 'reasoning') return null; // quote verification only; whether it proves the answer is the Speaker's review
    if (!a.candidates.includes(candidate) || !supports(candidate, lines[ref.line - 1], a.cues)) return 'reference_unsupported';
    return null;
  }

  /** The progress the Core is willing to keep, rebuilt field by field. Anything else in the input is dropped. */
  function cleanProgress(a, input, cache, previous = 0) {
    const { completedWork, sourceReferences, blockers = [], nextStep } = input ?? {};
    if (!Array.isArray(completedWork) || completedWork.length > a.scope.length || completedWork.length < previous) return { error: 'bad_progress' };
    const work = [];
    for (const [i, item] of completedWork.entries()) {
      if (!isPlain(item) || item.file !== a.scope[i].canonical || !isPlain(item.hits)) return { error: 'bad_progress' };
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
    const expectedNext = a.scope[work.length]?.canonical ?? 'report';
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
    if (a.supervisor) a.lastProgress = { seq: record.seq, ...structuredClone(progress) }; // the task history the Speaker reviews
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
    if (a.supervisor) return supervisedResult(a, n, request, ids);
    if (a.kind === 'reasoning') return deny('supervised_only', ids); // a reasoning answer is never accepted unreviewed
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

  /** A supervised worker's report: verified like any result, then captured for its Speaker. The worker is held, idle,
   *  until the Speaker accepts the handoff (or the Core ends it). An answer without evidence, or evidence without an
   *  answer, is refused; "unsupported" and "unclear" are valid reports, a guess is not. */
  function supervisedResult(a, n, request, ids) {
    const { answer, evidence = [], status, notes } = request;
    const note = typeof notes === 'string' ? redact(notes).slice(0, 500) : '';
    let captured = null;
    let problem = null;
    if (answer === null) {
      if (!['unsupported', 'unclear'].includes(status)) problem = 'result_bad_status';
      else if (!Array.isArray(evidence) || evidence.length) problem = 'result_bad_evidence';
      else captured = { kind: status, answer: null, evidence: [], notes: note };
    } else if (a.kind === 'reasoning' ? !isText(answer, MAX_ANSWER) || status !== 'supported' : !a.claim.includes(answer)) problem = 'result_unknown_answer';
    else if (!Array.isArray(evidence) || !evidence.length || evidence.length > MAX_EVIDENCE) problem = 'result_bad_evidence';
    else {
      const cache = new Map();
      for (const ref of evidence) if ((problem = verifyReference(a, ref, cache, answer))) break;
      if (!problem) captured = { kind: 'answer', answer, evidence: evidence.map(({ file, line, excerpt }) => ({ file, line, excerpt })), verified: true, notes: note };
    }
    if (problem) captured = { kind: 'core_rejected', answer: null, evidence: [], reason: problem, claimed: typeof answer === 'string' ? redact(answer).slice(0, a.kind === 'reasoning' ? MAX_ANSWER : 64) : null, notes: note };
    if (a.kind === 'reasoning' && captured.kind === 'answer') captured.answer = redact(captured.answer);
    captured.pass = a.reports.length + 1;
    captured.at = now();
    a.captured = captured;
    a.verifiedPass = null;
    a.reports.push(captured);
    a.phase = 'review';
    setState(n, 'waiting', 'speaker_review');
    audit(problem ? 'deny' : 'report', { ...ids, reason: problem ?? `to speaker: ${captured.kind}` });
    mark(a, 'result_captured', { kind: captured.kind, pass: captured.pass });
    toSpeaker(a, { type: 'worker_report', kind: 'result', result: captured });
    return problem ? { ok: false, error: problem } : { ok: true, data: { received: true, by: 'speaker' } };
  }

  /** A supervised worker acknowledging its Speaker's instruction (abort, accept as unresolved). */
  function ack(a, n, request, ids) {
    if (!a.supervisor) return deny('not_supervised', ids);
    if (a.phase !== 'instructed') return deny('bad_phase', ids);
    const type = a.decisions.at(-1)?.type;
    if (request.decision !== type) return deny('ack_mismatch', ids);
    a.phase = 'review';
    a.acked = type;
    setState(n, 'waiting', 'speaker_review');
    audit('report', { ...ids, reason: `to speaker: ack ${type}` });
    mark(a, 'worker_ack', { decision: type });
    toSpeaker(a, { type: 'worker_report', kind: 'ack', decision: type });
    return { ok: true, data: { received: true, by: 'speaker' } };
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
    run.endReason = reason;
    const a = assignments.get(run.assignmentId);
    if (a) abortModelCalls(a, reason, 'worker'); // the worker is going: whatever its model call returns is discarded
    kill(run);
    setState(n, state, state === 'completed' ? null : reason);
    // The run is over once its process is gone, not when it's been asked to go.
    run.ended.then(() => run.settle({ state, reason: state === 'completed' ? null : reason, result, pid: run.pid }));
  }

  /** Waits for the run's process (and, sandboxed, the worker inside the job) to be gone, then wipes the sandbox. */
  async function teardown(run) {
    await waitExit(run.child);
    const sup = assignments.get(run.assignmentId);
    if (!run.sandbox) {
      mark(sup, 'worker_ended', { pid: run.pid, reason: run.endReason ?? null, workspace: 'none (no OS sandbox on this platform)' });
      return;
    }
    // The launcher held the only job handle, so its exit kills the worker; this waits for the kernel to finish that.
    const deadline = Date.now() + 5000;
    while (run.pid && isAlive(run.pid) && Date.now() < deadline) await new Promise((r) => setTimeout(r, 20));
    const ids = { neuronId: run.neuronId, assignmentId: run.assignmentId, pid: run.pid };
    if (run.pid && isAlive(run.pid)) audit('sandbox_kill_timeout', ids);
    mark(sup, 'worker_ended', { pid: run.pid, alive: !!(run.pid && isAlive(run.pid)), reason: run.endReason ?? null });
    const cleaned = cleanupSandbox(run.sandbox);
    mark(sup, 'workspace_wiped', { workspace: run.sandbox.workspace, removed: cleaned.workspaceRemoved, profileDeleted: cleaned.profileDeleted });
    audit('sandbox_cleanup', { ...ids, sid: run.sandbox.sid, reason: cleaned.profileDeleted && cleaned.workspaceRemoved ? 'clean' : `profile ${cleaned.profileDeleted}, workspace ${cleaned.workspaceRemoved}` });
    onEvent({ type: 'sandbox', phase: 'cleaned', ...ids, sid: run.sandbox.sid, profile: run.sandbox.name, workspace: run.sandbox.workspace, ...cleaned });
  }

  /** Starts the worker process: inside the OS sandbox (Windows) or as a plain child, Node's permission model either way. */
  function launch(a) {
    const permission = (files) => (nodePermission ? [PERMISSION_FLAG, ...files.map((f) => `--allow-fs-read=${f}`)] : []);
    // The reasoning worker is a different script, in the same sandbox with the same (lack of) capabilities.
    const [mainScript, ...libs] = a.kind === 'reasoning' ? [reasonerPath, ...reasonerLibs] : [workerPath, ...workerLibs];
    if (osSandbox === 'appcontainer') {
      const sb = prepareSandbox({ helper: sandboxLauncher, root: sandboxRoot, files: [mainScript, ...libs], recordsDir: sandboxRecords });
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
    const child = spawn(process.execPath, [...permission([mainScript, ...libs]), mainScript], { stdio: ['pipe', 'pipe', 'pipe'], env, windowsHide: true });
    return { child, sandbox: null };
  }

  function start(assignmentId, { resume = false, pauseAfterFiles = 0, stepDelayMs = 0, [SUPERVISED]: supervised = false } = {}) {
    const a = assignments.get(assignmentId);
    const n = a && neurons.get(a.neuronId);
    const refuse = (reason) => { audit('deny', { op: resume ? 'resume' : 'run', neuronId: a?.neuronId, assignmentId: a ? assignmentId : null, reason }); return Promise.resolve({ state: 'denied', reason }); };
    if (!a || !n) return refuse('unknown_assignment');
    // A supervised assignment runs only when its Speaker briefs it, and never resumes (a new pass needs a new brief).
    if (a.supervisor && (!supervised || resume)) return refuse('supervised_by_speaker');
    if (a.supervisor && process.platform === 'win32' && osSandbox !== 'appcontainer') return refuse('sandbox_unavailable');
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
    run.send = send;
    if (a.supervisor) {
      // The Speaker hears when the worker is gone (and, sandboxed, its workspace wiped), whatever ended it.
      run.ended.then(() => toSpeaker(a, { type: 'worker_ended', reason: run.endReason ?? null, pid: run.pid }));
      mark(a, 'worker_started', { launcherPid: child.pid, sandbox: sandbox ? `appcontainer ${sandbox.sid}` : 'none' });
    }
    child.stdin.on('error', () => {}); // a worker that's gone; 'exit' handles it

    // The process ended (or never started) without the Core ending it: the run failed, but the assignment and its
    // checkpoint remain, so resume() can continue it while the assignment is live.
    const lost = (reason) => {
      if (run.stopped) return;
      n.run = null;
      run.stopped = true;
      run.endReason = 'worker_exited';
      abortModelCalls(a, 'worker_exited', 'worker');
      kill(run);
      audit('fail', { neuronId: a.neuronId, assignmentId, reason });
      if (a.supervisor) revoke(a, 'worker_exited'); // supervised runs never resume: fail closed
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
      type: 'start', credential: credentials.get(assignmentId), neuronId: a.neuronId, assignmentId, kind: a.kind, goal: a.goal, question: a.activeQuestion,
      candidates: a.claim, cues: a.cues, files: a.scope.map((f) => f.canonical), checkpoint, stepDelayMs,
      ...(a.supervisor ? { supervised: true, steps: a.steps } : {}),
      ...(a.kind === 'reasoning' ? { modelBudget: structuredClone(a.modelBudget.worker) } : {}),
    });
    return done;
  }

  function waitExit(child) {
    if (exited(child)) return Promise.resolve();
    return new Promise((r) => child.once('close', () => r()));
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

  // ---------- the Speaker ----------

  /** Registers the one permanent Speaker. Once per Core: a second registration is refused, never a new election. */
  function registerSpeaker({ onReport } = {}) {
    if (speaker) { audit('deny', { op: 'register_speaker', reason: 'speaker_already_registered' }); throw new NeuronError('speaker_already_registered'); }
    const speakerId = `speaker-${randomBytes(8).toString('hex')}`;
    const credential = randomBytes(32).toString('base64url');
    const principal = Object.freeze({ speakerId, role: 'speaker' });
    speakerPrincipals.add(principal);
    speaker = { speakerId, credentialHash: sha(credential), principal, assignmentId: null, onReport, registeredAt: now() };
    audit('register', { op: 'register_speaker', speakerId });
    return { speakerId, credential, principal };
  }

  /** Griffin delegates a task to the Speaker. The Core issues the assignment (its allowlist is the scope Griffin approved)
   *  and binds it to the Speaker; the worker's credential is never returned. */
  function delegate(neuronId, task, verifyUserDecision) {
    const fail = (code) => { audit('deny', { op: 'delegate', speakerId: speaker?.speakerId, reason: code }); throw new NeuronError(code); };
    if (!speaker) fail('no_speaker');
    if (speaker.assignmentId) fail('speaker_busy');
    const { assignment } = assign(neuronId, task);
    const a = assignments.get(assignment.assignmentId);
    Object.assign(a, {
      supervisor: speaker.speakerId, phase: 'delegated', timeline: [], reports: [], decisions: [], escalations: [], escalation: null,
      verifyUserDecision, steps: [], captured: null, saved: null, acked: null, lastProgress: null,
    });
    speaker.assignmentId = a.assignmentId;
    mark(a, 'delegated', { by: 'griffin', to: speaker.speakerId });
    audit('grant', { op: 'delegate', speakerId: speaker.speakerId, neuronId, assignmentId: a.assignmentId });
    return { assignment: publicAssignment(a) };
  }

  /** A subset of the current scope, in allowlist order; anything not already in scope is a widening and refused. */
  function narrowTo(a, files) {
    if (!Array.isArray(files) || !files.length || files.length > MAX_FILES || !files.every((f) => typeof f === 'string')) return { error: 'bad_scope' };
    if (files.some((f) => !a.allowed.has(f))) return { error: 'scope_expansion' };
    const want = new Set(files);
    return { scope: a.scope.filter((f) => want.has(f.canonical)) };
  }
  const setScope = (a, scope) => { a.scope = scope; a.allowed = new Map(scope.map((f) => [f.canonical, f])); };
  const textList = (v, max, len) => Array.isArray(v) && v.length <= max && v.every((x) => isText(x, len));

  function reviewPacket(a) {
    return {
      assignmentId: a.assignmentId, neuronId: a.neuronId, goal: a.goal, question: a.question, cues: [...a.cues], candidates: [...a.candidates],
      claim: [...a.claim], approvedFiles: a.files.map((f) => f.canonical), scope: a.scope.map((f) => f.canonical), steps: [...a.steps],
      phase: a.phase, closedReason: a.closedReason ?? null, expiresAt: a.expiresAt, captured: structuredClone(a.captured), reports: structuredClone(a.reports),
      history: structuredClone(a.lastProgress), escalation: structuredClone(a.escalation), decisions: structuredClone(a.decisions),
      saved: structuredClone(a.saved), timeline: structuredClone(a.timeline),
      kind: a.kind, activeQuestion: a.activeQuestion, judgements: structuredClone(a.judgements),
      ...(a.kind === 'reasoning' ? { model: modelInfo(), modelBudget: structuredClone(a.modelBudget), modelUsage: structuredClone(a.modelUsage) } : {}),
    };
  }

  /** The approved report and notes, through store.mjs (atomic, private) under the Core's folder, read back before use. */
  async function writeReport(a, record, ids) {
    const file = reportFile(a.assignmentId);
    try { await writeJson(file, record, { strict: true }); } catch { return deny('report_write_failed', ids); }
    const back = readJson(file);
    if (!isPlain(back) || JSON.stringify(back) !== JSON.stringify(record)) return deny('report_write_failed', ids);
    a.saved = { path: file, savedAt: record.savedAt, outcome: record.outcome, digest: sha(JSON.stringify(back)).toString('hex') };
    mark(a, record.outcome === 'ended_by_core' ? 'closure_saved' : 'report_saved', { path: file, outcome: record.outcome });
    audit('grant', { ...ids, reason: `report saved: ${record.outcome}` });
    return { ok: true, data: { path: file, savedAt: record.savedAt } };
  }

  const baseRecord = (a) => ({
    version: 1, kind: 'workforce_report', assignmentId: a.assignmentId, speakerId: speaker.speakerId, neuronId: a.neuronId,
    goal: a.goal, question: a.question, approvedFiles: a.files.map((f) => f.canonical), scopeFiles: a.scope.map((f) => f.canonical),
    ...(a.kind === 'reasoning' ? {
      task: 'reasoning', activeQuestion: a.activeQuestion, model: modelInfo(), modelBudget: structuredClone(a.modelBudget),
      modelUsage: structuredClone(a.modelUsage), modelCalls: structuredClone(a.modelLog),
    } : {}),
  });

  /** Every Speaker request. Unauthorized until the Core has checked who sent it, that it holds this live assignment,
   *  and that the exact action fits the assignment's phase and existing scope. */
  async function speakerRequest(request) {
    if (!isPlain(request)) return deny('malformed', { op: 'speaker' });
    const { action } = request;
    const op = `speaker_${typeof action === 'string' ? action.slice(0, 40) : 'unknown'}`;
    if (!SPEAKER_ACTIONS.has(action)) return deny('unknown_action', { op, speakerId: speaker?.speakerId });
    if (!speaker || typeof request.credential !== 'string' || request.credential.length > 200 || request.speakerId !== speaker.speakerId
      || !timingSafeEqual(sha(request.credential), speaker.credentialHash)) return deny('unknown_speaker', { op });
    const sid = { op, speakerId: speaker.speakerId };
    if (!speaker.assignmentId) return deny('speaker_idle', sid);
    if (request.assignmentId !== speaker.assignmentId) return deny('not_your_assignment', sid);
    const a = assignments.get(speaker.assignmentId);
    const n = neurons.get(a.neuronId);
    const ids = { ...sid, neuronId: a.neuronId, assignmentId: a.assignmentId };
    if (Object.keys(request).some((k) => WIDENING.includes(k))) return deny('scope_expansion', ids);
    const dead = liveAssignment(a);
    if (dead && !AFTER_END.has(action)) return deny(dead, ids);

    if (action === 'review_packet') { audit('grant', ids); return { ok: true, data: reviewPacket(a) }; }

    if (action === 'brief') {
      if (a.phase !== 'delegated') return deny('bad_phase', ids);
      if (request.goal !== a.goal) return deny('goal_mismatch', ids); // the approved goal, word for word
      const { scope, error } = narrowTo(a, request.files);
      if (error) return deny(error, ids);
      const steps = request.steps ?? [];
      if (!textList(steps, 10, 200)) return deny('bad_steps', ids);
      setScope(a, scope);
      a.steps = steps.map((x) => redact(x));
      a.phase = 'working';
      mark(a, 'briefed', { files: scope.length, steps: a.steps.length });
      audit('grant', ids);
      const stepDelayMs = Number.isInteger(request.stepDelayMs) ? Math.max(0, Math.min(request.stepDelayMs, 5000)) : 0;
      a.done = start(a.assignmentId, { [SUPERVISED]: true, stepDelayMs });
      if (!n.run) { // the Core refused to start it (no OS sandbox, ...): nothing ever runs unsandboxed
        const refused = await a.done;
        revoke(a, refused.reason);
        return { ok: false, error: refused.reason };
      }
      return { ok: true, data: { scope: scope.map((f) => f.canonical), steps: [...a.steps] } };
    }

    if (action === 'judge') {
      // The Speaker's live-model review. The Core builds the prompt from the captured answer and its Core-verified
      // citations (re-verified now), so the model judges exactly what was verified; the verdict goes on the Core's records.
      if (a.kind !== 'reasoning') return deny('no_model_access', ids);
      if (a.phase !== 'review' || a.captured?.kind !== 'answer') return deny('bad_phase', ids);
      const c = a.captured;
      const cache = new Map();
      for (const ref of c.evidence) { const problem = verifyReference(a, ref, cache); if (problem) return deny(problem, ids); }
      const pass = c.pass;
      const r = await modelCall(a, 'speaker', { purpose: 'review', ...judgeMessages({ question: a.activeQuestion, answer: c.answer, evidence: c.evidence }), maxTokens: 400 }, ids,
        () => (speaker.assignmentId !== a.assignmentId ? 'speaker_released' : a.phase !== 'review' || a.captured?.pass !== pass ? 'bad_phase' : null));
      if (!r.ok) return r;
      const judged = parseJudgement(r.data.text);
      const record = { pass, verdict: judged.verdict, reason: redact(judged.reason), model: model.id, at: now() };
      a.judgements.push(record);
      mark(a, 'speaker_model_review', { pass, verdict: judged.verdict });
      audit('grant', { ...ids, reason: `live review of pass ${pass}: ${judged.verdict}` });
      return { ok: true, data: { ...record, raw: r.data.text.slice(0, 2000), modelInfo: modelInfo() } };
    }

    if (action === 'verify_claim') {
      if (a.kind === 'reasoning') return deny('no_fixed_claim_check', ids);
      if (a.phase !== 'review' || a.captured?.kind !== 'answer') return deny('bad_phase', ids);
      a.verifiedPass = null;
      const work = [];
      const refs = [];
      for (const file of a.scope) {
        const text = readAllowed(file);
        if (typeof text !== 'string') return deny(text.error, ids);
        const findings = scanFile(file.canonical, text, { candidates: a.claim, cues: a.cues });
        work.push(findings);
        refs.push(...findings.refs);
      }
      const expected = decide(work, refs, a.claim);
      if (expected.answer !== a.captured.answer) return deny(expected.status === 'supported' ? 'wrong_answer' : expected.status, ids);
      if (!a.captured.evidence.every((ref) => refs.some((r) => r.candidate === expected.answer &&
        r.file === ref.file && r.line === ref.line && r.excerpt === ref.excerpt))) return deny('reference_unsupported', ids);
      a.verifiedPass = a.captured.pass;
      return { ok: true };
    }

    if (action === 'read_lines') {
      if (!['working', 'review', 'instructed'].includes(a.phase)) return deny('bad_phase', ids);
      const logged = { ...ids, file: typeof request.file === 'string' ? request.file : null };
      const { allowed, error } = pathDecision(a, request.file);
      if (error) return deny(error, logged);
      const context = request.context ?? 0;
      if (!Number.isInteger(request.line) || request.line < 1 || !Number.isInteger(context) || context < 0 || context > 2) return deny('bad_request', logged);
      const text = readAllowed(allowed);
      if (typeof text !== 'string') return deny(text.error, logged);
      const lines = linesOf(text);
      if (request.line > lines.length) return deny('reference_line_missing', logged);
      const out = [];
      for (let i = Math.max(1, request.line - context); i <= Math.min(lines.length, request.line + context); i++) out.push({ line: i, text: lines[i - 1] });
      audit('grant', logged);
      return { ok: true, data: { file: request.file, lines: out } };
    }

    if (action === 'instruct') {
      if (a.phase !== 'review') return deny('bad_phase', ids);
      if (!n.run) return deny('worker_gone', ids);
      const d = request.decision;
      if (!isPlain(d) || !DECISIONS.has(d.type)) return deny('bad_decision', ids);
      if (Object.keys(d).some((k) => WIDENING.includes(k))) return deny('scope_expansion', ids);
      if (Object.keys(d).some((k) => !['type', 'files', 'candidates', 'question', 'note', 'escalationId'].includes(k))) return deny('bad_decision', ids);
      const open = a.escalation && !a.escalation.resolved ? a.escalation : null;
      if (USER_DECISIONS.has(d.type) && (!open || d.escalationId !== open.escalationId)) return deny('no_open_escalation', ids);
      if (!USER_DECISIONS.has(d.type) && open) return deny('issues_outstanding', ids);
      if (d.note !== undefined && !isText(d.note, 300)) return deny('bad_decision', ids);
      let scope = a.scope;
      let claim = a.claim;
      if (d.type === 'narrow') {
        const r = narrowTo(a, d.files);
        if (r.error) return deny(r.error, ids);
        scope = r.scope;
      } else if (d.files !== undefined) return deny('bad_decision', ids);
      let question = a.activeQuestion;
      if (d.type === 'clarify' && a.kind === 'reasoning') {
        // The user's clarified question, over the SAME files (or fewer): a question can't add a file, time or capability.
        if (!isText(d.question, 500) || d.candidates !== undefined) return deny('bad_decision', ids);
        if (!open) return deny('no_open_escalation', ids);
        question = redact(d.question);
      } else if (d.type === 'clarify') {
        if (!textList(d.candidates, 20, 64) || !d.candidates.length) return deny('bad_decision', ids);
        if (d.candidates.some((c) => !a.claim.includes(c))) return deny('scope_expansion', ids); // a narrower question only
        claim = a.claim.filter((c) => d.candidates.includes(c));
      } else if (d.candidates !== undefined) return deny('bad_decision', ids);
      if (d.question !== undefined && !(d.type === 'clarify' && a.kind === 'reasoning')) return deny('bad_decision', ids);
      if (open && a.verifyUserDecision?.(open.escalationId, d) !== true) return deny('unverified_user_decision', ids);
      setScope(a, scope);
      a.claim = claim;
      a.activeQuestion = question;
      if (open) { open.resolved = { type: d.type, at: now() }; mark(a, 'user_decision_applied', { decision: d.type, escalationId: open.escalationId }); }
      a.decisions.push({ type: d.type, by: open ? 'user, via griffin and speaker' : 'speaker', at: now(), scope: scope.length, claim: [...claim], note: redact(d.note ?? ''),
        ...(a.kind === 'reasoning' ? { question } : {}) });
      const rescan = ['recheck', 'narrow', 'clarify'].includes(d.type);
      a.phase = rescan ? 'working' : 'instructed';
      a.saved = null;
      if (rescan) {
        a.lastProgress = null;
        a.acked = null;
        n.run.progressFiles = 0;
        setState(n, 'working');
      }
      mark(a, 'instructed', { decision: d.type });
      audit('grant', { ...ids, reason: d.type });
      n.run.send({ type: 'instruction', decision: { type: d.type, files: scope.map((f) => f.canonical), candidates: [...claim], question, note: d.note ? redact(d.note) : '' } });
      return { ok: true, data: { type: d.type, scope: scope.map((f) => f.canonical), claim: [...claim] } };
    }

    if (action === 'escalate') {
      if (a.phase !== 'review') return deny('bad_phase', ids);
      if (a.escalation && !a.escalation.resolved) return deny('escalation_open', ids);
      if (!isText(request.issue, 1000)) return deny('bad_request', ids);
      a.escalation = { escalationId: randomUUID(), issue: redact(request.issue), openedAt: now(), resolved: null };
      a.escalations.push(a.escalation);
      mark(a, 'escalated', { escalationId: a.escalation.escalationId });
      audit('grant', { ...ids, reason: 'escalated to griffin' });
      return { ok: true, data: { escalationId: a.escalation.escalationId } };
    }

    if (action === 'save_report') {
      if (a.phase !== 'review') return deny('bad_phase', ids);
      if (a.escalation && !a.escalation.resolved) return deny('issues_outstanding', ids);
      const { report, notes = [], review } = request;
      if (!isPlain(report) || !OUTCOMES.has(report.outcome) || (report.summary !== undefined && !isText(report.summary, 1000))) return deny('bad_report', ids);
      if (!textList(notes, 20, 500)) return deny('bad_report', ids);
      if (!isPlain(review) || !isText(review.mode, 100) || !Array.isArray(review.checks) || review.checks.length > 60) return deny('bad_report', ids);
      const c = a.captured;
      const lastDecision = a.decisions.at(-1)?.type;
      if (report.outcome === 'supported') {
        // Only an answer the Core verified, exactly as verified, and never over a decision to abort or leave it open.
        // Reasoning: quote verification is not claim proof; the Core's own record of the live review must approve it too.
        const reviewed = a.kind === 'reasoning'
          ? c?.verified === true && a.judgements.findLast((j) => j.pass === c.pass)?.verdict === 'supported'
          : a.verifiedPass === c?.pass;
        if (c?.kind !== 'answer' || !reviewed || report.answer !== c.answer || JSON.stringify(report.evidence) !== JSON.stringify(c.evidence)) return deny('report_not_verified', ids);
        if (['abort', 'accept_unresolved'].includes(lastDecision)) return deny('bad_report', ids);
      } else {
        const want = report.outcome === 'aborted' ? 'abort' : 'accept_unresolved';
        if (a.acked !== want || lastDecision !== want) return deny('decision_missing', ids);
        if (report.answer != null || (report.evidence ?? []).length) return deny('bad_report', ids); // nothing passed off as an answer
      }
      const record = {
        ...baseRecord(a),
        outcome: report.outcome, answer: report.outcome === 'supported' ? c.answer : null, evidence: report.outcome === 'supported' ? c.evidence : [],
        summary: redact(report.summary ?? ''), notes: notes.map((x) => redact(x)),
        review: {
          // The mode is the Core's fact, not the Speaker's say: a reasoning assignment is reviewed by the live model.
          mode: a.kind === 'reasoning' ? REVIEW_MODES.live : review.mode,
          checks: review.checks.map((k) => ({ check: String(k?.check ?? '').slice(0, 80), ok: k?.ok === true, detail: redact(String(k?.detail ?? '')).slice(0, 300) })),
          ...(a.kind === 'reasoning' ? { model: modelInfo(), judgements: structuredClone(a.judgements) } : {}),
        },
        workerReports: structuredClone(a.reports), escalations: structuredClone(a.escalations), decisions: structuredClone(a.decisions),
        savedAt: now(),
      };
      a.phase = 'saving';
      const saved = await writeReport(a, record, ids);
      if (liveAssignment(a)) return deny(a.revokedReason ?? 'revoked', ids);
      a.phase = 'review';
      return saved;
    }

    if (action === 'accept_handoff') {
      if (a.phase !== 'review') return deny('bad_phase', ids);
      if (a.escalation && !a.escalation.resolved) return deny('issues_outstanding', ids);
      if (!a.saved) return deny('report_not_saved', ids);
      const onDisk = readJson(a.saved.path);
      if (!isPlain(onDisk) || sha(JSON.stringify(onDisk)).toString('hex') !== a.saved.digest) return deny('report_not_saved', ids);
      const run = n.run;
      const acceptedAt = now();
      mark(a, 'handoff_accepted', { by: speaker.speakerId, report: a.saved.path });
      audit('handoff', ids);
      revoke(a, 'handoff_accepted');
      if (run) { stopRun(n, 'handoff_accepted', 'completed', a.captured); await run.ended; }
      speaker.assignmentId = null;
      if (run?.sandbox && !a.timeline.some((e) => e.event === 'workspace_wiped' && e.removed && e.profileDeleted)) {
        return deny('sandbox_cleanup_failed', ids);
      }
      return { ok: true, data: { acceptedAt, report: a.saved.path, timeline: structuredClone(a.timeline) } };
    }

    // close: the Core ended the worker (expiry, revocation, emergency stop, crash) before any handoff. The Speaker
    // records what it could review of the captured result, through the store, and goes idle. Nothing is restarted.
    if (!dead) return deny('worker_still_assigned', ids);
    if (request.note !== undefined && !isText(request.note, 1000)) return deny('bad_request', ids);
    const record = {
      ...baseRecord(a),
      outcome: 'ended_by_core', endedBy: a.closedReason ?? dead, answer: null, evidence: [], summary: redact(request.note ?? ''), notes: [],
      capturedUnconfirmed: structuredClone(a.captured), workerReports: structuredClone(a.reports), escalations: structuredClone(a.escalations),
      decisions: structuredClone(a.decisions),
      ...(a.kind === 'reasoning' ? { review: { mode: REVIEW_MODES.live, model: modelInfo(), judgements: structuredClone(a.judgements) } } : {}),
      savedAt: now(),
    };
    await a.done;
    const saved = await writeReport(a, record, ids);
    speaker.assignmentId = null;
    return saved;
  }

  return {
    registry,
    register,
    assign,
    registerSpeaker,
    delegate,
    speakerRequest,
    /** Whether this exact object is the principal the Core gave its Speaker (a lookalike is not). */
    isSpeakerPrincipal: (principal) => speakerPrincipals.has(principal),
    speaker: () => (speaker ? { speakerId: speaker.speakerId, permanent: true, assignmentId: speaker.assignmentId, idle: !speaker.assignmentId, registeredAt: speaker.registeredAt } : null),
    timeline: (assignmentId) => structuredClone(assignments.get(assignmentId)?.timeline ?? []),
    reportPath: reportFile,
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
