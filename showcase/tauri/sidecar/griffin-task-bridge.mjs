// The Griffin window's task bridge (Milestone 5): the floating chat in the 3D workspace drives the real Milestone 4
// Workforce through this module, and nothing else. It owns no permissions of its own:
//
// - Files: the owner picks files in a native Windows file dialog that THIS process opens (the page can't name a path),
//   then approves exactly two of them. Each is checked here first (exists, regular file, not a link, not too big, not
//   binary, not protected by safety.mjs, not Griffin's own data), and the Neuron Core checks them again when it issues
//   the assignment: the Core stays the only authority. An approval is used by one task, then has to be given again.
// - Run: Griffin (createGriffin) delegates to the one permanent Speaker (createSpeaker), which supervises one temporary
//   reasoning worker in the Core's OS sandbox (Windows: a fresh AppContainer with no capabilities in a Job Object). The
//   Core calls the local model (neuron-model.mjs, loopback Ollama only) from this process, outside the sandbox.
// - Status: every status the window shows comes from a real Core event (timeline, sandbox, model broker) or from the
//   Speaker's final report; nothing is simulated.
// - Escalation: when the Speaker escalates, Griffin asks the owner in the window. The owner's choice (accept as
//   unresolved, clarify the question or narrow to one of the SAME approved files, cancel) goes back Griffin -> Speaker ->
//   Core -> worker. A choice that names any other file is refused here, and the Core would refuse it too.
// - Stop: the owner's Stop calls the Core's emergencyStop: it kills the worker's Job Object, aborts the in-flight model
//   request, discards whatever comes back late, revokes the assignment (no reconnect) and saves no answer.
import { spawn } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { dataPaths } from './datadir.mjs';
import { createNeuronCore, pathShapeProblem } from './neuron-core.mjs';
import { createOllamaAdapter } from './neuron-model.mjs';
import { createGriffin, createSpeaker } from './neuron-speaker.mjs';
import { BLOCK, checkRead } from './safety.mjs';

/** Only the Griffin workspace window may drive tasks (not the overlays, the panel or onboarding). */
export const TASK_SOURCE = 'griffin';
export const REQUIRED_FILES = 2;
export const MAX_TASK_FILE_BYTES = 2 << 20; // the Core's own per-file limit
export const MAX_QUESTION = 500; // the Core's limit for a question
export const TASK_TTL_MS = 14 * 60_000;
export const TASK_GOAL = "Answer the owner's question using only the two local files the owner approved.";
const MAX_PICK = 8;
const DECISIONS = new Set(['accept_unresolved', 'clarify', 'narrow', 'abort']);
/** Every status the window can be told, in the order a normal run passes them. */
export const TASK_STATUSES = Object.freeze([
  'checking_model', 'delegating', 'worker_running', 'model_reasoning', 'speaker_reviewing', 'waiting_for_decision',
  'decision_sent', 'decision_applied', 'saved', 'wiped', 'completed', 'stopping', 'stopped', 'failed',
  'model_call_aborted', 'late_response_discarded', 'notice',
]);

const isText = (v, max) => typeof v === 'string' && v.trim().length > 0 && v.length <= max;

/** Why a file can't be approved for a task (null when it can), and its canonical form. Checked again by the Core. */
export function checkTaskFile(p, { home = os.homedir(), dataDir = dataPaths().dir } = {}) {
  if (typeof p !== 'string' || !p) return { error: 'bad_path' };
  const shape = pathShapeProblem(p);
  if (shape) return { error: shape };
  let lst;
  try { lst = fs.lstatSync(p); } catch { return { error: 'missing' }; }
  if (lst.isSymbolicLink()) return { error: 'symlink' };
  let canonical;
  try { canonical = fs.realpathSync.native(p); } catch { return { error: 'missing' }; }
  if (pathShapeProblem(canonical)) return { error: 'bad_path' };
  const st = fs.statSync(canonical);
  if (!st.isFile()) return { error: 'not_a_file' };
  if (st.size === 0) return { error: 'empty' };
  if (st.size > MAX_TASK_FILE_BYTES) return { error: 'too_large' };
  if (checkRead(canonical, home).level === BLOCK) return { error: 'protected_file' };
  try {
    const rel = path.relative(fs.realpathSync.native(dataDir), canonical);
    if (rel && !rel.startsWith('..') && !path.isAbsolute(rel)) return { error: 'griffin_data' };
  } catch { /* no data folder yet */ }
  const head = Buffer.alloc(Math.min(st.size, 64 * 1024));
  const fd = fs.openSync(canonical, 'r');
  try { fs.readSync(fd, head, 0, head.length, 0); } finally { fs.closeSync(fd); }
  if (head.includes(0)) return { error: 'binary' };
  return { file: { path: canonical, name: path.basename(canonical), size: st.size } };
}

/** The owner's approval: exactly two distinct files, each one the native dialog returned, each still allowed. */
export function validateApproval(paths, picked, options) {
  if (!Array.isArray(paths) || paths.length !== REQUIRED_FILES || !paths.every((p) => typeof p === 'string')) return { error: 'need_exactly_two' };
  const offered = new Set(picked);
  const files = [];
  for (const p of paths) {
    if (!offered.has(p)) return { error: 'not_picked' }; // the page can only approve what the dialog returned
    const r = checkTaskFile(p, options);
    if (r.error) return { error: r.error, name: path.basename(p) };
    files.push(r.file);
  }
  if (files[0].path === files[1].path) return { error: 'duplicate' };
  return { files };
}

/** The native Windows "Open" dialog, run by this process (never by the page): resolves to the chosen paths, or null. */
export function pickFilesNative({ title = 'Choose two files for Griffin to read' } = {}) {
  if (process.platform !== 'win32') return Promise.resolve({ error: 'unsupported_platform' });
  // An invisible, topmost owner form keeps the dialog on top of Griffin.
  const script = `
Add-Type -AssemblyName System.Windows.Forms
[Console]::OutputEncoding = [Text.Encoding]::UTF8
$owner = New-Object System.Windows.Forms.Form
$owner.TopMost = $true; $owner.ShowInTaskbar = $false; $owner.Opacity = 0; $owner.Width = 1; $owner.Height = 1
$owner.StartPosition = 'CenterScreen'; $owner.FormBorderStyle = 'None'
$owner.Show(); $owner.Activate()
$d = New-Object System.Windows.Forms.OpenFileDialog
$d.Title = '${title.replace(/'/g, "''")}'
$d.Multiselect = $true
$d.Filter = 'Text files (*.txt;*.md;*.csv;*.json;*.log)|*.txt;*.md;*.csv;*.json;*.log|All files (*.*)|*.*'
$d.CheckFileExists = $true
$d.DereferenceLinks = $false
if ($d.ShowDialog($owner) -eq [System.Windows.Forms.DialogResult]::OK) { $d.FileNames | ForEach-Object { [Console]::Out.WriteLine($_) } }
$owner.Close()`;
  const encoded = Buffer.from(script, 'utf16le').toString('base64');
  return new Promise((resolve) => {
    const ps = path.join(process.env.SystemRoot ?? 'C:\\Windows', 'System32', 'WindowsPowerShell', 'v1.0', 'powershell.exe');
    const child = spawn(ps, ['-NoProfile', '-NonInteractive', '-STA', '-ExecutionPolicy', 'Bypass', '-EncodedCommand', encoded], { windowsHide: true, stdio: ['ignore', 'pipe', 'ignore'] });
    let out = '';
    child.stdout.setEncoding('utf8');
    child.stdout.on('data', (d) => { out += d; });
    child.on('error', () => resolve({ error: 'dialog_failed' }));
    child.on('close', () => {
      const paths = out.split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
      resolve(paths.length ? { paths } : { cancelled: true });
    });
  });
}

const fileInfo = (p) => ({ path: p, name: path.basename(p) });

/**
 * The bridge. `send(source, message)` delivers to a window (appEvents.send). `model` is the Core's model adapter (the
 * demo Ollama adapter by default); `makeCore`, `pickFiles` and `fileOptions` are for tests.
 */
export function createTaskBridge({
  send, model = null, makeCore = (options) => createNeuronCore(options), pickFiles = pickFilesNative, ttlMs = TASK_TTL_MS,
  fileOptions = undefined, checkModel = true,
} = {}) {
  let core = null;
  let neuronId = null;
  let griffin = null;
  let picked = []; // canonical paths the native dialog returned and that passed the checks
  let approved = null; // the two files the owner approved for the next task
  let task = null;
  let picking = false; // a file dialog is open: nothing can be approved or started until it closes

  function ensure() {
    if (core) return;
    model ??= createOllamaAdapter();
    core = makeCore({ model, onEvent });
    neuronId = core.register('evidence').neuronId;
    griffin = createGriffin({ core, askUser, log: onHop });
    createSpeaker({ core, griffin }); // the one permanent Speaker: registers itself with the Core and attaches to Griffin
  }

  function emit(status, detail = {}) {
    if (!task) return;
    if (!['model_call_aborted', 'late_response_discarded', 'notice'].includes(status)) task.status = status;
    const event = { type: 'griffin_task_event', taskId: task.taskId, seq: ++task.seq, status, at: new Date().toISOString(), detail };
    task.events.push(event);
    if (task.events.length > 200) task.events.shift();
    send(task.source, event);
  }

  /** Core events -> window statuses. Only events for the current task's assignment count. */
  function onEvent(e) {
    if (!task || e.assignmentId == null) return;
    if (e.type === 'timeline' && e.event === 'delegated' && !task.assignmentId && !task.final) task.assignmentId = e.assignmentId;
    if (e.assignmentId !== task.assignmentId) return;
    if (e.type === 'model') {
      if (e.phase === 'aborted') { task.aborted.push(e.callId); emit('model_call_aborted', { who: e.who, callId: e.callId, reason: e.reason }); }
      if (e.phase === 'discarded') { task.discarded.push(e.callId); emit('late_response_discarded', { who: e.who, callId: e.callId, reason: e.reason, late: e.late }); }
      if (task.final || task.stopRequested) return;
      if (e.phase === 'called') emit(e.who === 'speaker' ? 'speaker_reviewing' : 'model_reasoning', { who: e.who, callId: e.callId, purpose: e.purpose, model: model.id });
      return;
    }
    if (e.type === 'sandbox' && e.phase === 'started' && !task.stopRequested) {
      emit('worker_running', { pid: e.pid, appContainer: e.sid, sandbox: 'AppContainer (no capabilities) + Job Object' });
      return;
    }
    if (e.type !== 'timeline') return;
    if (e.event === 'delegated') emit('delegating', { assignmentId: e.assignmentId, to: 'speaker' });
    else if (e.event === 'briefed') emit('delegating', { briefed: true, files: e.files });
    else if (e.event === 'worker_started' && !task.stopRequested) emit('worker_running', { sandbox: e.sandbox });
    else if (e.event === 'result_captured' && !task.stopRequested) emit('speaker_reviewing', { stage: 'worker reported to its Speaker' });
    else if (e.event === 'user_decision_applied') emit('decision_applied', { decision: e.decision });
    else if (e.event === 'report_saved' || e.event === 'closure_saved') emit('saved', { path: e.path, outcome: e.outcome });
    else if (e.event === 'workspace_wiped') emit('wiped', { removed: e.removed, profileDeleted: e.profileDeleted });
  }

  /** Griffin's notices to the owner (a refused decision, a Core-ended run). */
  function onHop(h) {
    if (h.from === 'griffin' && h.to === 'user' && !String(h.what).startsWith('asks:')) emit('notice', { message: h.what });
  }

  /** Griffin -> owner: the decision prompt the window renders. Resolves with the owner's click, never a scripted one. */
  function askUser(esc, { signal }) {
    return new Promise((resolve) => {
      const pending = { escalationId: esc.escalationId, approvedFiles: [...esc.approvedFiles], resolve };
      if (!task || task.final || signal.aborted) { resolve({ type: 'abort', note: 'no task' }); return; }
      task.pending = pending;
      signal.addEventListener('abort', () => {
        if (task?.pending === pending) task.pending = null;
        resolve({ type: 'abort', note: 'assignment ended' });
      }, { once: true });
      emit('waiting_for_decision', {
        escalationId: esc.escalationId, question: esc.question, issue: esc.issue,
        options: ['accept_unresolved', 'clarify', 'narrow', 'abort'],
        approvedFiles: esc.approvedFiles.map(fileInfo), scope: esc.scope.map(fileInfo),
        captured: esc.captured ? { kind: esc.captured.kind, answer: esc.captured.answer ?? null, notes: esc.captured.notes ?? '' } : null,
      });
    });
  }

  function finish(status, detail) {
    if (!task || task.final) return;
    task.final = true;
    task.result = { status, ...detail };
    task.pending = null;
    approved = null; // one approval, one task
    emit(status, detail);
  }

  function onResult(r) {
    const citations = (r.evidence ?? []).map((e) => ({ file: e.file, name: path.basename(e.file), line: e.line, excerpt: e.excerpt }));
    const base = { assignmentId: r.assignmentId, reportPath: r.reportPath ?? null, model: r.model ? { id: r.model.id, label: r.model.label } : { id: model.id, label: model.label } };
    if (r.outcome === 'supported') return finish('completed', { ...base, outcome: 'supported', answer: r.answer, citations });
    if (r.outcome === 'unresolved' || r.outcome === 'aborted') return finish('completed', { ...base, outcome: r.outcome, answer: null, citations: [], notes: r.notes ?? [] });
    if (r.outcome === 'ended_by_core') {
      if (task.stopRequested) {
        return finish('stopped', { ...base, endedBy: r.endedBy, answerSaved: false, aborted: task.aborted.length, discarded: task.discarded.length });
      }
      return finish('failed', { ...base, reason: r.endedBy ?? 'ended_by_core' });
    }
    return finish('failed', { ...base, reason: r.error ?? r.outcome ?? 'error' });
  }

  async function run(question, files) {
    ensure();
    if (checkModel && typeof model.available === 'function') {
      emit('checking_model', { model: model.id, label: model.label });
      const up = await model.available();
      if (!up.ok) return finish('failed', { reason: 'model_unavailable', error: up.error, model: model.id });
    }
    if (task.stopRequested) return finish('stopped', { answerSaved: false, aborted: 0, discarded: 0, endedBy: 'stopped_before_start' });
    const r = await griffin.delegate(neuronId, { kind: 'reasoning', goal: TASK_GOAL, question, allowedFiles: files, ttlMs });
    onResult(r);
  }

  // ---------- requests from the window ----------

  async function pick() {
    if (task && !task.final) return { errorCode: 'busy' };
    if (picking) return { errorCode: 'picking' };
    picking = true;
    picked = [];
    approved = null;
    let got;
    try { got = await pickFiles(); } finally { picking = false; }
    if (got?.error) return { errorCode: got.error };
    if (!got?.paths) return { cancelled: true, files: [], required: REQUIRED_FILES };
    const files = [];
    const rejected = [];
    for (const p of got.paths.slice(0, MAX_PICK)) {
      const r = checkTaskFile(p, fileOptions);
      if (r.error) rejected.push({ name: path.basename(String(p)), error: r.error });
      else if (!files.some((f) => f.path === r.file.path)) files.push(r.file);
    }
    picked = files.map((f) => f.path);
    approved = null;
    return { files, rejected, required: REQUIRED_FILES };
  }

  function approve(paths) {
    if (task && !task.final) return { errorCode: 'busy' };
    if (picking) return { errorCode: 'picking' };
    const r = validateApproval(paths, picked, fileOptions);
    if (r.error) { approved = null; return { errorCode: r.error, name: r.name }; }
    approved = r.files.map((f) => f.path);
    return { approved: r.files };
  }

  function submit(source, question) {
    if (task && !task.final) return { errorCode: 'busy' };
    if (picking) return { errorCode: 'picking' };
    if (!isText(question, MAX_QUESTION)) return { errorCode: 'bad_question' };
    if (!approved || approved.length !== REQUIRED_FILES) return { errorCode: 'files_not_approved' };
    const files = approved;
    task = {
      taskId: randomUUID(), source, question: question.trim(), files, assignmentId: null, status: 'accepted', seq: 0, events: [],
      pending: null, final: false, stopRequested: false, aborted: [], discarded: [], result: null,
    };
    task.done = run(task.question, files).catch((e) => finish('failed', { reason: e.code ?? 'error', message: String(e.message ?? e).slice(0, 300) }));
    return { accepted: true, taskId: task.taskId, files: files.map(fileInfo) };
  }

  function decide(m) {
    const pending = task?.pending;
    if (!pending || task.final || m.taskId !== task.taskId || m.escalationId !== pending.escalationId) return { errorCode: 'no_open_decision' };
    const d = m.decision;
    if (!d || typeof d !== 'object' || !DECISIONS.has(d.type)) return { errorCode: 'bad_decision' };
    let decision;
    if (d.type === 'clarify') {
      if (!isText(d.question, MAX_QUESTION)) return { errorCode: 'bad_question' };
      decision = { type: 'clarify', question: d.question.trim() };
    } else if (d.type === 'narrow') {
      // Narrow means one of the SAME approved files. Anything else would widen access: refused here, and by the Core.
      if (typeof d.file !== 'string' || !pending.approvedFiles.includes(d.file)) return { errorCode: 'scope_expansion' };
      decision = { type: 'narrow', files: [d.file] };
    } else decision = { type: d.type };
    task.pending = null;
    emit('decision_sent', { decision: decision.type, ...(decision.question ? { question: decision.question } : {}), ...(decision.files ? { files: decision.files.map(fileInfo) } : {}) });
    pending.resolve(decision);
    return { sent: true, decision: decision.type };
  }

  async function stop() {
    if (!task || task.final) return { errorCode: 'no_task' };
    task.stopRequested = true;
    emit('stopping', {});
    if (!core) return { stopped: true };
    const r = await core.emergencyStop(task.assignmentId ?? neuronId, 'owner_stop');
    return { stopped: r.stopped, pid: r.pid ?? null, revoked: r.revoked ?? [] };
  }

  function state() {
    return {
      required: REQUIRED_FILES, picked: picked.map(fileInfo), approved: approved ? approved.map(fileInfo) : null,
      model: model ? { id: model.id, label: model.label } : null,
      task: task ? {
        taskId: task.taskId, question: task.question, status: task.status, final: task.final, files: task.files.map(fileInfo),
        events: task.events.slice(-50), result: task.result,
      } : null,
    };
  }

  /** One message from the shell. Returns true when it was a task message (handled or refused). */
  function handle(m) {
    if (typeof m?.type !== 'string' || !m.type.startsWith('griffin_task_')) return false;
    const inbound = ['griffin_task_pick', 'griffin_task_approve', 'griffin_task_submit', 'griffin_task_decide', 'griffin_task_stop', 'griffin_task_state'];
    if (!inbound.includes(m.type) || m.source !== TASK_SOURCE || typeof m.requestId !== 'string' || m.requestId.length > 80) return true;
    const reply = (result) => send(m.source, { type: `${m.type}_result`, requestId: m.requestId, ...result });
    const fail = (e) => reply({ errorCode: e?.code ?? 'error' });
    if (m.type === 'griffin_task_pick') pick().then(reply, fail);
    else if (m.type === 'griffin_task_approve') reply(approve(m.files));
    else if (m.type === 'griffin_task_submit') reply(submit(m.source, m.question));
    else if (m.type === 'griffin_task_decide') reply(decide(m));
    else if (m.type === 'griffin_task_stop') stop().then(reply, fail);
    else reply(state());
    return true;
  }

  return {
    handle, state, pick, approve, submit: (question, source = TASK_SOURCE) => submit(source, question), decide, stop,
    /** For tests and the live harness: the current task's promise, and the Core/neuron in use. */
    taskDone: () => task?.done ?? Promise.resolve(),
    internals: () => ({ core, neuronId, griffin, task }),
  };
}
