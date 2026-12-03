// The reasoning Neuron (Milestone 4): a temporary, read-only worker started by the Neuron Core (neuron-core.mjs) inside
// the same OS sandbox as the evidence Neuron (on Windows: a fresh AppContainer with no capabilities, in a Job Object,
// from a disposable workspace holding only this script, neuron-reasoning.mjs and neuron-evidence.mjs; Node's permission
// model on as well). It has no network: it never reaches the model itself. Its only channel is stdin/stdout to the
// Core's broker, which reads the approved files for it ('read') and asks the local model on its behalf ('reason'),
// under its assignment's credential, expiry, revocation, emergency stop and model budget.
//
// It reports only to its Speaker, never to Griffin, and never guesses: a supported answer carries exact citations
// (file + line + excerpt) that the Core re-checks against the files; otherwise it reports 'unsupported' or 'unclear'
// with no answer. Then it waits for its Speaker's instruction (clarify, narrow, abort, accept_unresolved).
import { answerMessages, labelFiles, parseAnswer } from './neuron-reasoning.mjs';

let ticket = null;
let task = null; // { question, files, steps, supervised }
let next = 0;
const waiting = new Map();
const send = (message) => process.stdout.write(`${JSON.stringify(message)}\n`);

function call(op, body = {}) {
  return new Promise((resolve, reject) => {
    const rid = ++next;
    waiting.set(rid, { resolve, reject });
    send({ rid, op, ...ticket, ...body });
  });
}

let buffered = '';
process.stdin.setEncoding('utf8');
process.stdin.on('data', (chunk) => {
  buffered += chunk;
  let i;
  while ((i = buffered.indexOf('\n')) !== -1) {
    const line = buffered.slice(0, i);
    buffered = buffered.slice(i + 1);
    try { onMessage(JSON.parse(line)); } catch { /* not a message */ }
  }
});
process.stdin.on('end', () => process.exit(0));

function onMessage(message) {
  if (message?.type === 'start') { start(message).catch(() => process.exit(1)); return; }
  if (message?.type === 'instruction' && task) { instruction(message.decision).catch(() => process.exit(1)); return; }
  const pending = waiting.get(message?.rid);
  if (!pending) return;
  waiting.delete(message.rid);
  if (message.ok) pending.resolve(message.data);
  else pending.reject(Object.assign(new Error(message.error), { code: message.error }));
}

async function start({ credential, neuronId, assignmentId, question, files, supervised = false }) {
  ticket = { credential, neuronId, assignmentId };
  task = { question, files, supervised };
  await call('hello');
  await pass();
}

/** Read every approved file through the Core, checkpoint, ask the model through the Core, report to the Speaker. */
async function pass(note = '') {
  const { files, question } = task;
  const read = [];
  const completedWork = [];
  for (let i = 0; i < files.length; i++) {
    const { text } = await call('read', { file: files[i] });
    read.push({ file: files[i], text });
    completedWork.push({ file: files[i], hits: {} });
    await call('checkpoint', { completedWork, sourceReferences: [], blockers: [], nextStep: files[i + 1] ?? 'report' });
  }
  const labelled = labelFiles(read);
  let outcome;
  try {
    const { text } = await call('reason', { purpose: 'answer', ...answerMessages({ question, files: labelled, note }) });
    outcome = parseAnswer(text, labelled);
  } catch (e) {
    // No answer from the model (budget spent, model down, timed out): honest 'unclear', never a guess.
    outcome = { status: 'unclear', answer: null, evidence: [], notes: `No usable model answer (${e.code ?? 'error'}); nothing was concluded.` };
  }
  try {
    await call('result', { to: 'speaker', status: outcome.status, answer: outcome.answer, evidence: outcome.evidence, notes: outcome.notes });
  } catch { /* the Core told the Speaker; wait for its instruction */ }
}

/** The Speaker's instruction, relayed by the Core: files and question are the Core's, never wider than approved. */
async function instruction({ type, files, question, note }) {
  if (type === 'abort' || type === 'accept_unresolved') { await call('ack', { to: 'speaker', decision: type }); return; }
  task = { ...task, files, question: question || task.question };
  await pass(note);
}
