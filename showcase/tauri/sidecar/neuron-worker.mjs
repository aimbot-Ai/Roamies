// The evidence Neuron: a separate process started by the Neuron Core (neuron-core.mjs). It has no file, write, network
// or process capability of its own: on Windows it runs inside an AppContainer with no capabilities and a Job Object
// (neuron-sandbox.mjs), from a disposable workspace holding only this script and neuron-evidence.mjs, and Node's
// permission model is on as well (readable files limited to those two). Everything it learns comes through the Core's
// broker over its stdin/stdout, one JSON message per line, and the Core re-checks everything it returns. It can be
// killed at any moment; the Core's checkpoints let it pick up where it was.
// Supervised by a Speaker (Milestone 3), it reports only to its Speaker (through the same broker), never to Griffin, and
// never guesses: with no supporting line, or conflicting ones, it reports 'unsupported' or 'unclear' with no answer.
// After reporting it waits, idle, for its Speaker's instruction (recheck, narrow, clarify, abort, accept_unresolved),
// relayed by the Core, until the Core ends it.
import { decide, REFS_PER_CANDIDATE, scanFile } from './neuron-evidence.mjs';

let ticket = null; // { credential, neuronId, assignmentId }, from the Core's start message
let task = null; // what the current pass covers: { files, candidates, cues, stepDelayMs }
let next = 0;
const waiting = new Map();
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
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
process.stdin.on('end', () => process.exit(0)); // the Core went away: nothing left to do

function onMessage(message) {
  if (message?.type === 'start') {
    run(message).catch(() => process.exit(1));
    return;
  }
  if (message?.type === 'instruction' && task?.supervised) {
    instruction(message.decision).catch(() => process.exit(1));
    return;
  }
  const pending = waiting.get(message?.rid);
  if (!pending) return;
  waiting.delete(message.rid);
  if (message.ok) pending.resolve(message.data);
  else pending.reject(Object.assign(new Error(message.error), { code: message.error }));
}

async function run({ credential, neuronId, assignmentId, files, candidates, cues, checkpoint, stepDelayMs = 0, supervised = false }) {
  ticket = { credential, neuronId, assignmentId };
  task = { files, candidates, cues, stepDelayMs, supervised };
  await call('hello');
  await pass(checkpoint);
}

/** One pass over the current files: read each through the broker, checkpoint, then report. */
async function pass(checkpoint = null) {
  const { files, candidates, cues, stepDelayMs } = task;
  const completedWork = [...(checkpoint?.completedWork ?? [])];
  const sourceReferences = [...(checkpoint?.sourceReferences ?? [])];
  for (let i = completedWork.length; i < files.length; i++) {
    if (stepDelayMs) await sleep(stepDelayMs);
    const { text } = await call('read', { file: files[i] });
    const { hits, refs } = scanFile(files[i], text, { candidates, cues });
    completedWork.push({ file: files[i], hits });
    for (const ref of refs) {
      if (!task.supervised || sourceReferences.filter((r) => r.candidate === ref.candidate).length < REFS_PER_CANDIDATE) {
        sourceReferences.push(ref);
      }
    }
    await call('checkpoint', { completedWork, sourceReferences, blockers: [], nextStep: files[i + 1] ?? 'report' });
  }
  const outcome = decide(completedWork, sourceReferences, candidates);
  const report = task.supervised ? { to: 'speaker', ...outcome } : { answer: outcome.answer, evidence: outcome.evidence };
  try {
    await call('result', report);
  } catch (e) {
    if (!task.supervised) throw e; // supervised: the Core told the Speaker; wait for its instruction
  }
}

/** The Speaker's instruction, relayed by the Core: the files and candidates are the Core's, never wider than before. */
async function instruction({ type, files, candidates }) {
  if (type === 'abort' || type === 'accept_unresolved') {
    await call('ack', { to: 'speaker', decision: type });
    return;
  }
  task = { ...task, files, candidates };
  await pass();
}
