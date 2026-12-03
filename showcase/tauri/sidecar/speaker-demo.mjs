import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const data = fs.mkdtempSync(path.join(os.tmpdir(), 'griffin-speaker-demo-'));
process.env.ROAMIES_DATA_DIR = data;
const { createNeuronCore } = await import('./neuron-core.mjs');
const { createGriffin, createSpeaker, REVIEW_MODE } = await import('./neuron-speaker.mjs');
const { flushWrites } = await import('./store.mjs');

const core = createNeuronCore();
const { neuronId } = core.register('evidence');
const griffin = createGriffin({
  core,
  // Scripted user response so this demo can run unattended.
  askUser: async () => ({ type: 'accept_unresolved' }),
  log: ({ at, from, to, what }) => console.log(`${at} ${from} -> ${to}: ${what}`),
});
createSpeaker({ core, griffin });

console.log(`Speaker review: ${REVIEW_MODE}`);
console.log('User decision: scripted accept_unresolved');
const task = {
  goal: 'Find the declared sidecar package license in its local manifest.',
  question: 'What license does the sidecar package declare?',
  cues: ['"license":'],
  allowedFiles: [fileURLToPath(new URL('./package.json', import.meta.url))],
};

for (const [name, query, expected] of [
  ['Run 1 (supported)', { candidates: ['AGPL-3.0', 'MIT'] }, 'supported'],
  ['Run 2 (unsupported)', {
    question: 'What license does the sidecar package declare for its voice model?',
    cues: ['"voiceModelLicense":'], candidates: ['MIT', 'Apache-2.0'],
  }, 'unresolved'],
]) {
  const result = await griffin.delegate(neuronId, { ...task, ...query });
  const assignmentId = griffin.chain.findLast((h) => h.what === 'delegate').assignmentId;
  const timeline = result.timeline ?? core.timeline(assignmentId);
  const saved = timeline.find((e) => e.event === 'report_saved');
  const accepted = timeline.find((e) => e.event === 'handoff_accepted');
  const wiped = timeline.find((e) => e.event === 'workspace_wiped');
  const closed = result.outcome === expected && saved?.seq < accepted?.seq;
  const sandboxed = wiped?.removed && wiped.profileDeleted && accepted?.seq < wiped.seq && !fs.existsSync(wiped.workspace);
  const ack = timeline.find((e) => e.event === 'worker_ack');
  const savedReport = result.reportPath && JSON.parse(fs.readFileSync(result.reportPath, 'utf8'));
  const scopePreserved = savedReport && JSON.stringify(savedReport.scopeFiles) === JSON.stringify(savedReport.approvedFiles);
  const escalated = expected !== 'unresolved' || (ack?.decision === 'accept_unresolved' && scopePreserved && result.answer === null);
  const ok = closed && escalated && (process.platform !== 'win32' || sandboxed);
  console.log(`${ok ? 'PASS' : 'FAIL'} ${name}: ${result.outcome}${result.error ? ` (${result.error})` : ''}`);
  console.log(`  Approved report: ${result.reportPath ?? 'none'}`);
  for (const event of timeline.filter((e) => ['report_saved', 'handoff_accepted', 'worker_ended', 'workspace_wiped'].includes(e.event))) {
    console.log(`  #${event.seq} ${event.at} ${event.event}${event.removed === undefined ? '' : ` removed=${event.removed} profileDeleted=${event.profileDeleted}`}`);
  }
  if (ack) console.log('  Speaker relayed ' + ack.decision + ' to the worker; worker acknowledged; approved scope preserved=' + scopePreserved);
  if (!wiped) console.log('  Workspace wipe: no AppContainer workspace was wiped.');
  if (!ok) {
    for (const entry of core.audit().filter((e) => e.assignmentId === assignmentId && ['sandbox_error', 'fail'].includes(e.event))) console.log(`  ${entry.event}: ${entry.reason}`);
    process.exitCode = 1;
  }
}
await flushWrites();
