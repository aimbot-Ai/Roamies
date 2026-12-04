// The Workforce's real activity, for the Workplace and the Virtual Monitor: the task bridge in the sidecar
// (griffin-task-bridge.mjs) reports each step of a task as a griffin_task_event, and griffin_task_state returns the
// current task's last events after a restart. Nothing here is invented: with no task, the feed is empty and the views
// say so (or show the draft's sample conversation, labelled as a sample). stop() is the Core's emergency stop.
const app = window.griffinApp;

export const STATUS_TEXT = {
  checking_model: 'Checking the local model',
  delegating: 'Delegating to the Speaker',
  worker_running: 'Worker running in its sandbox (AppContainer + Job Object, no network)',
  model_reasoning: 'Local model reasoning (called by the Core, outside the sandbox)',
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

const listeners = new Set();
const feed = {
  task: null, // { taskId, question, status, final, events: [] }
  model: null, // { id, label } of the Core's local model, when known
  connected: !!app,
};

function emit() { for (const fn of listeners) fn(feed); }

function addEvent(e) {
  if (!feed.task || feed.task.taskId !== e.taskId) feed.task = { taskId: e.taskId, question: feed.task?.taskId === e.taskId ? feed.task.question : null, status: null, final: false, events: [] };
  const t = feed.task;
  if (t.events.some((x) => x.seq === e.seq)) return;
  t.events.push({ seq: e.seq, status: e.status, at: e.at, detail: e.detail ?? {} });
  t.events.sort((a, b) => a.seq - b.seq);
  if (!['notice', 'model_call_aborted', 'late_response_discarded'].includes(e.status)) t.status = e.status;
  if (['completed', 'stopped', 'failed'].includes(e.status)) t.final = true;
}

export async function refresh() {
  if (!app) return feed;
  const s = await app.request('griffin_task_state');
  if (!s || s.errorCode) return feed;
  feed.model = s.model ?? feed.model;
  if (s.task) {
    if (feed.task?.taskId !== s.task.taskId) feed.task = { taskId: s.task.taskId, question: s.task.question, status: s.task.status, final: s.task.final, events: [] };
    feed.task.question = s.task.question;
    for (const e of s.task.events ?? []) addEvent({ ...e, taskId: s.task.taskId });
    feed.task.status = s.task.status;
    feed.task.final = s.task.final;
  }
  emit();
  return feed;
}

/** The Core's emergency stop for the running task (same request the Workforce chat's Stop sends). */
export async function stop() {
  if (!app) return { errorCode: 'no_app' };
  return app.request('griffin_task_stop');
}

export function subscribe(fn) { listeners.add(fn); fn(feed); return () => listeners.delete(fn); }
export function active() { return !!feed.task && !feed.task.final; }
export { feed };

window.addEventListener('griffin-app-message', ({ detail: m }) => {
  if (m?.type !== 'griffin_task_event') return;
  addEvent(m);
  emit();
});
