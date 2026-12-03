// The evidence Neuron: a separate child process started by the Neuron Core (neuron-core.mjs). It has no file, write,
// network or process capability of its own (the Core starts it under Node's permission model, readable files limited to
// this script and neuron-evidence.mjs); everything it learns comes through the Core's broker over IPC, and the Core
// re-checks everything it returns. It can be killed at any moment; the Core's checkpoints let it pick up where it was.
import { decide, scanFile } from './neuron-evidence.mjs';

let ticket = null; // { credential, neuronId, assignmentId }, from the Core's start message
let next = 0;
const waiting = new Map();
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

function call(op, body = {}) {
  return new Promise((resolve, reject) => {
    const rid = ++next;
    waiting.set(rid, { resolve, reject });
    process.send({ rid, op, ...ticket, ...body });
  });
}

process.on('message', (message) => {
  if (message?.type === 'start') {
    run(message).catch(() => process.exit(1));
    return;
  }
  const pending = waiting.get(message?.rid);
  if (!pending) return;
  waiting.delete(message.rid);
  if (message.ok) pending.resolve(message.data);
  else pending.reject(Object.assign(new Error(message.error), { code: message.error }));
});
process.on('disconnect', () => process.exit(0)); // the Core went away: nothing left to do

async function run({ credential, neuronId, assignmentId, files, candidates, cues, checkpoint, stepDelayMs = 0 }) {
  ticket = { credential, neuronId, assignmentId };
  await call('hello');
  const completedWork = [...(checkpoint?.completedWork ?? [])];
  const sourceReferences = [...(checkpoint?.sourceReferences ?? [])];
  for (let i = completedWork.length; i < files.length; i++) {
    if (stepDelayMs) await sleep(stepDelayMs);
    const { text } = await call('read', { file: files[i] });
    const { hits, refs } = scanFile(files[i], text, { candidates, cues });
    completedWork.push({ file: files[i], hits });
    sourceReferences.push(...refs);
    await call('checkpoint', { completedWork, sourceReferences, blockers: [], nextStep: files[i + 1] ?? 'report' });
  }
  await call('result', decide(completedWork, sourceReferences, candidates));
}
