// The floating chat's link to Griffin's real Workforce (Milestone 5). The page never names a file path itself: the
// sidecar opens the native file dialog, checks what the owner picked, and the Neuron Core checks it again. Everything
// this shows (status, answer, citations, the decision prompt, Stop) comes from griffin-task-bridge.mjs in the sidecar,
// which drives the Neuron Core, the permanent Speaker and the sandboxed worker. No reply here is made up.

const STATUS_TEXT = {
  checking_model: 'Checking the local model',
  delegating: 'Griffin delegating to the Speaker',
  worker_running: 'Worker running in its sandbox (AppContainer + Job Object, no network)',
  model_reasoning: 'Local model reasoning for the worker (called by the Core, outside the sandbox)',
  speaker_reviewing: 'Speaker reviewing the worker’s answer',
  waiting_for_decision: 'Waiting for your decision',
  decision_sent: 'Your decision went to the Speaker',
  decision_applied: 'Decision applied by the Core',
  saved: 'Report saved',
  wiped: 'Worker ended, sandbox wiped',
  completed: 'Completed',
  stopping: 'Stopping (emergency stop)',
  stopped: 'Stopped',
  failed: 'Failed',
  model_call_aborted: 'In-flight model request aborted',
  late_response_discarded: 'Late model response discarded',
  notice: 'Notice',
};
const FAILURES = {
  model_unavailable: 'The local model isn’t available. Start Ollama with the demo model installed (nothing is downloaded for you).',
  sandbox_unavailable: 'The worker sandbox (griffin-neuron-sandbox.exe) is missing or failed to start, so nothing ran.',
  expired: 'The task ran out of time; the Core ended it.',
  worker_exited: 'The worker stopped unexpectedly; the Core ended the task.',
};
const PICK_ERRORS = {
  need_exactly_two: 'Choose exactly two files.', not_picked: 'Those files weren’t chosen in the file dialog.', duplicate: 'Choose two different files.',
  protected_file: 'is protected (passwords, keys or another app’s data) and can’t be read.', binary: 'isn’t a text file.',
  too_large: 'is larger than 2 MB.', empty: 'is empty.', missing: 'no longer exists.', griffin_data: 'is part of Griffin’s own data.',
  symlink: 'is a shortcut or link; choose the file itself.', not_a_file: 'isn’t a file.', busy: 'Griffin is still working on a task.',
  picking: 'A file dialog is already open.', unsupported_platform: 'The file dialog is available on Windows.', dialog_failed: 'The file dialog could not open.',
};

function el(tag, className, text) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text != null) node.textContent = text;
  return node;
}
function btn(label, onClick, className = 'task-btn') {
  const b = el('button', className, label);
  b.type = 'button';
  b.addEventListener('click', onClick);
  return b;
}

export function createTaskChat({ onChange, openChat }) {
  const app = window.griffinApp;
  const messages = [];
  const requests = new Map();
  const tasks = new Map(); // taskId -> { trail: [], status, final, decision, result }
  let picked = [];
  let approved = null;
  let rejected = [];
  let picking = false;
  let activeTaskId = null;
  let ready = false;

  window.addEventListener('griffin-app-message', ({ detail: m }) => {
    if (m?.requestId && requests.has(m.requestId)) {
      const finish = requests.get(m.requestId);
      requests.delete(m.requestId);
      finish(m);
    }
    if (m?.type === 'griffin_task_event') onTaskEvent(m);
  });

  /** One request to the sidecar's bridge. No timeout: the file dialog waits as long as the owner does. */
  function call(type, data = {}) {
    if (!app) return Promise.resolve({ errorCode: 'no_app' });
    const requestId = crypto.randomUUID();
    return new Promise((resolve) => {
      requests.set(requestId, resolve);
      app.send({ ...data, type, requestId });
    });
  }

  const say = (text, who = 'griffin') => { messages.push({ kind: who, text }); onChange(); };

  function taskOf(taskId) {
    if (!tasks.has(taskId)) {
      const t = { taskId, trail: [], status: null, final: false, decision: null, result: null };
      tasks.set(taskId, t);
      messages.push({ kind: 'status', taskId });
    }
    return tasks.get(taskId);
  }

  function onTaskEvent(m) {
    const t = taskOf(m.taskId);
    const last = t.trail.at(-1);
    if (!last || last.status !== m.status || ['notice', 'model_call_aborted', 'late_response_discarded'].includes(m.status)) t.trail.push({ status: m.status, detail: m.detail });
    else last.detail = { ...last.detail, ...m.detail }; // the same step, more detail (e.g. the worker's pid)
    if (!['notice', 'model_call_aborted', 'late_response_discarded'].includes(m.status)) t.status = m.status;
    if (m.status === 'waiting_for_decision') {
      t.decision = { ...m.detail, state: 'open', mode: null };
      messages.push({ kind: 'decision', taskId: m.taskId, escalationId: m.detail.escalationId });
      openChat();
    }
    if (m.status === 'decision_sent' && t.decision) t.decision.state = 'sent';
    if (['completed', 'stopped', 'failed'].includes(m.status)) {
      t.final = true;
      t.result = { status: m.status, ...m.detail };
      if (t.decision?.state === 'open') t.decision.state = 'withdrawn';
      if (activeTaskId === m.taskId) activeTaskId = null;
      approved = null; // one approval, one task
      messages.push({ kind: 'result', taskId: m.taskId });
    } else if (!t.final) activeTaskId = m.taskId;
    onChange();
  }

  async function restore() {
    for (let i = 0; i < 30 && !ready; i++) {
      const s = await Promise.race([call('griffin_task_state'), new Promise((r) => setTimeout(() => r(null), 1000))]);
      if (!s || s.errorCode) continue;
      ready = true;
      picked = s.picked ?? [];
      approved = s.approved;
      if (s.task && !tasks.has(s.task.taskId)) for (const e of s.task.events ?? []) onTaskEvent({ ...e, taskId: s.task.taskId });
      onChange();
    }
  }

  async function pick() {
    if (!app) { say('Open G.R.I.F.F.I.N. from its desktop shortcut to choose files.'); openChat(); return; }
    if (activeTaskId) { say('Griffin is still working. Stop the task or wait for it to finish before choosing new files.'); openChat(); return; }
    // The old choice is withdrawn while the dialog is open (the sidecar refuses approvals meanwhile too).
    picking = true;
    picked = [];
    rejected = [];
    approved = null;
    onChange();
    const r = await call('griffin_task_pick');
    picking = false;
    onChange();
    if (r.errorCode === 'picking') return;
    if (r.errorCode) { say(`Couldn’t choose files: ${PICK_ERRORS[r.errorCode] ?? r.errorCode}`); openChat(); return; }
    if (r.cancelled) return;
    picked = r.files ?? [];
    rejected = r.rejected ?? [];
    approved = null;
    onChange();
  }

  async function approve() {
    const r = await call('griffin_task_approve', { files: picked.map((f) => f.path) });
    if (r.errorCode) {
      say(r.name ? `${r.name} ${PICK_ERRORS[r.errorCode] ?? r.errorCode}` : `Couldn’t approve: ${PICK_ERRORS[r.errorCode] ?? r.errorCode}`);
      openChat();
      return;
    }
    approved = r.approved;
    onChange();
  }

  /** The chat bar's Send. Returns true when the text was taken. */
  async function submit(text) {
    if (!app) { say('Open G.R.I.F.F.I.N. from its desktop shortcut to connect to Griffin.'); return false; }
    if (activeTaskId) { say('Griffin is still working on your last question. Press Stop to end it.'); return false; }
    if (!approved) { say('First choose exactly two local files with the paperclip and approve them. Griffin answers only from those two files.'); return false; }
    messages.push({ kind: 'user', text });
    onChange();
    const r = await call('griffin_task_submit', { question: text });
    if (!r.accepted) {
      say(r.errorCode === 'files_not_approved' ? 'Approve two files first (paperclip).' : r.errorCode === 'bad_question' ? 'Ask a question of up to 500 characters.' : r.errorCode === 'busy' ? 'Griffin is still working.' : `Couldn’t start: ${r.errorCode}`);
      return false;
    }
    activeTaskId = r.taskId;
    taskOf(r.taskId);
    onChange();
    return true;
  }

  async function stop() {
    if (!activeTaskId) return;
    const r = await call('griffin_task_stop');
    if (r.errorCode && r.errorCode !== 'no_task') say(`Stop failed: ${r.errorCode}`);
  }

  async function decide(t, decision) {
    t.decision.state = 'sending';
    onChange();
    const r = await call('griffin_task_decide', { taskId: t.taskId, escalationId: t.decision.escalationId, decision });
    if (!r.sent) {
      t.decision.state = 'open';
      t.decision.error = r.errorCode === 'scope_expansion' ? 'That file isn’t one of the two you approved.' : r.errorCode === 'bad_question' ? 'Type a clarified question (up to 500 characters).' : `Not sent: ${r.errorCode}`;
    }
    onChange();
  }

  // ---------- rendering (DOM only, never HTML strings from data) ----------

  function renderStatus(t) {
    const box = el('div', 'msg griffin task-status');
    const head = el('div', 'task-head');
    const live = !t.final;
    head.append(el('span', `task-dot ${live ? 'live' : t.status === 'completed' ? 'ok' : 'end'}`), el('strong', null, STATUS_TEXT[t.status] ?? 'Starting'));
    box.append(head);
    const ol = el('ol', 'task-trail');
    for (const step of t.trail) {
      let text = STATUS_TEXT[step.status] ?? step.status;
      const d = step.detail ?? {};
      if (step.status === 'worker_running' && d.pid) text += ` · pid ${d.pid}`;
      if (step.status === 'model_reasoning' && d.model) text += ` · ${d.model}`;
      if (step.status === 'saved' && d.outcome === 'ended_by_core') text = 'Closure record saved (no answer)';
      if (step.status === 'wiped') text += d.removed && d.profileDeleted ? '' : ' (cleanup incomplete)';
      if (step.status === 'decision_sent') text += `: ${d.decision?.replace('_', ' ')}`;
      if (step.status === 'notice') text = d.message;
      if (step.status === 'failed') text += `: ${d.reason}`;
      ol.append(el('li', null, text));
    }
    box.append(ol);
    return box;
  }

  function renderResult(t) {
    const r = t.result;
    const box = el('div', 'msg griffin task-result');
    if (r.status === 'completed' && r.outcome === 'supported') {
      box.append(el('p', 'answer', r.answer));
      const list = el('ul', 'citations');
      for (const c of r.citations ?? []) {
        const li = el('li');
        const where = el('span', 'cite-where', `${c.name}:${c.line}`);
        where.title = `${c.file}, line ${c.line}`;
        li.append(where, el('span', 'cite-quote', `“${c.excerpt}”`));
        list.append(li);
      }
      box.append(el('span', 'meta', 'Sources (exact file and line):'), list);
      box.append(el('span', 'meta', `Reviewed by the Speaker with ${r.model?.label ?? 'the local model'} (${r.model?.id ?? ''}). Report saved: ${r.reportPath}`));
    } else if (r.status === 'completed') {
      box.append(el('p', 'answer', r.outcome === 'aborted' ? 'Cancelled. No answer was given.' : 'No answer: accepted as unresolved. Griffin did not guess.'));
      box.append(el('span', 'meta', `Report saved: ${r.reportPath}`));
    } else if (r.status === 'stopped') {
      box.append(el('p', 'answer', 'Stopped. The worker was killed, its model request aborted, and nothing was saved as an answer.'));
      if (r.discarded) box.append(el('span', 'meta', `${r.discarded} late model response(s) discarded.`));
      if (r.reportPath) box.append(el('span', 'meta', `Closure record: ${r.reportPath}`));
    } else {
      box.append(el('p', 'answer', FAILURES[r.reason] ?? `The task failed (${r.reason}).`));
    }
    return box;
  }

  function renderDecision(t, escalationId) {
    const d = t.decision;
    const box = el('div', 'msg griffin task-decision');
    if (!d || d.escalationId !== escalationId) { box.append(el('span', 'meta', 'Decision answered.')); return box; }
    box.append(el('strong', null, 'Griffin needs your decision'));
    box.append(el('p', null, 'The Speaker could not confirm an answer from your two approved files.'));
    if (d.captured) box.append(el('span', 'meta', `Worker reported: ${d.captured.kind}${d.captured.answer ? ` “${d.captured.answer}”` : ''}`));
    if (d.issue) box.append(el('span', 'meta', `Why: ${d.issue}`));
    box.append(el('span', 'meta', `Approved files (access will not be expanded): ${d.approvedFiles.map((f) => f.name).join(', ')}`));
    if (d.state === 'sent' || d.state === 'sending') { box.append(el('span', 'meta', d.state === 'sent' ? 'Decision sent.' : 'Sending…')); return box; }
    if (d.state === 'withdrawn') { box.append(el('span', 'meta', 'The task ended before a decision.')); return box; }
    const row = el('div', 'task-actions');
    row.append(
      btn('Accept as unresolved', () => decide(t, { type: 'accept_unresolved' })),
      btn('Clarify / narrow', () => { d.mode = d.mode ? null : 'clarify'; onChange(); }),
      btn('Cancel task', () => decide(t, { type: 'abort' }), 'task-btn danger'),
    );
    box.append(row);
    if (d.mode) {
      const form = el('div', 'task-clarify');
      const q = el('textarea');
      q.rows = 2;
      q.maxLength = 500;
      q.placeholder = 'Clarified question (same two files)';
      q.value = d.draft ?? '';
      q.addEventListener('input', () => { d.draft = q.value; });
      const sel = el('select');
      sel.append(new Option('…or narrow to one approved file', ''));
      for (const f of d.approvedFiles) sel.append(new Option(`Only ${f.name}`, f.path));
      sel.value = d.narrow ?? '';
      sel.addEventListener('change', () => { d.narrow = sel.value; });
      form.append(q, sel, btn('Send', () => decide(t, d.narrow ? { type: 'narrow', file: d.narrow } : { type: 'clarify', question: d.draft ?? '' })));
      box.append(form);
    }
    if (d.error) box.append(el('span', 'meta warn', d.error));
    return box;
  }

  function renderLog(log) {
    log.replaceChildren();
    if (!messages.length) {
      log.append(el('div', 'msg griffin', 'Choose two local files with the paperclip, approve them, then ask a question. Griffin answers only from those two files, citing the exact file and line, or tells you it can’t.'));
    }
    for (const m of messages) {
      if (m.kind === 'user' || m.kind === 'griffin') log.append(el('div', `msg ${m.kind}`, m.text));
      else if (m.kind === 'status') log.append(renderStatus(tasks.get(m.taskId)));
      else if (m.kind === 'decision') log.append(renderDecision(tasks.get(m.taskId), m.escalationId));
      else if (m.kind === 'result') log.append(renderResult(tasks.get(m.taskId)));
    }
    log.scrollTop = log.scrollHeight;
  }

  /** The chips above the chat bar: the picked files, and the approval. */
  function renderFiles(row) {
    row.replaceChildren();
    if (picking) { row.append(el('span', 'chip note', 'Choosing files in the Windows dialog…')); return; }
    for (const f of picked) {
      const chip = el('span', `chip file${approved ? ' approved' : ''}`);
      chip.title = f.path;
      chip.append(el('span', 'chip-dot'), el('span', null, f.name));
      row.append(chip);
    }
    for (const r of rejected) row.append(el('span', 'chip file refused', `${r.name}: ${PICK_ERRORS[r.error] ?? r.error}`));
    if (picked.length && !approved) {
      if (picked.length === 2) row.append(btn('Approve these 2 files', approve, 'chip approve'));
      else row.append(el('span', 'chip note', `Choose exactly two files (${picked.length} chosen)`));
    } else if (approved) row.append(el('span', 'chip note', activeTaskId ? 'Approved for this task' : 'Approved · ask your question'));
  }

  if (app) restore();
  return { pick, submit, stop, renderLog, renderFiles, running: () => !!activeTaskId, connected: () => !!app };
}
