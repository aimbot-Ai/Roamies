// Reasoning demo (Milestone 4): one live reasoning Neuron, end to end, with plain `node` against the local model:
//   node showcase/tauri/sidecar/reasoning-demo.mjs
//   printf '1\n' | node showcase/tauri/sidecar/reasoning-demo.mjs      (pipe the Run 2 decision instead of typing it)
//
// Needs Ollama on http://127.0.0.1:11434 with the demo model already installed (nothing is pulled or installed). The
// model is a DEMO-ONLY modified Qwen 3.5 4B checkpoint (neuron-model.mjs): not a permanent Griffin model choice.
//
// On Windows the worker runs inside the real OS sandbox (fresh AppContainer with no capabilities, Job Object,
// disposable workspace): it has no network, and the Core calls the model for it from this process. Run 1 asks a
// question that needs facts from both approved files; Run 2 asks one the files can't answer, so the worker should flag
// it and the Speaker escalates through Griffin to YOU: the prompt reads a real line from stdin. Uses a temporary data
// folder (never ~/Roamies/Data); it is kept afterwards so the saved reports can be inspected. Exits non-zero on FAIL.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import readline from 'node:readline';
import { fileURLToPath } from 'node:url';

const DATA = fs.mkdtempSync(path.join(os.tmpdir(), 'griffin-reasoning-demo-'));
process.env.ROAMIES_DATA_DIR = DATA; // before anything reads the data folder
const { createNeuronCore } = await import('./neuron-core.mjs');
const { createGriffin, createSpeaker } = await import('./neuron-speaker.mjs');
const { createOllamaAdapter, DEMO_MODEL_ID } = await import('./neuron-model.mjs');
const { linesOf, excerptOf } = await import('./neuron-evidence.mjs');
const { flushWrites } = await import('./store.mjs');
const { redact } = await import('./diagnostics.mjs');

const ROOT = fileURLToPath(new URL('../../../', import.meta.url));
const FIXTURES = fileURLToPath(new URL('./test/fixtures/reasoning/', import.meta.url));
const FILES = ['release-plan.md', 'on-call-roster.md'].map((f) => fs.realpathSync.native(path.join(FIXTURES, f)));
const rel = (f) => path.relative(ROOT, f).replace(/\\/g, '/');
const t0 = Date.now();
const clock = () => `+${((Date.now() - t0) / 1000).toFixed(1).padStart(6)}s`;
let failed = 0;
const check = (name, ok, detail = '') => { if (!ok) failed++; console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${detail ? `  (${detail})` : ''}`); };

// ---------- the real user: one line reader over stdin ----------
const lines = [];
const readers = [];
let stdinClosed = false;
const rl = readline.createInterface({ input: process.stdin, terminal: false });
rl.on('line', (l) => { const r = readers.shift(); if (r) r(l); else lines.push(l); });
rl.on('close', () => { stdinClosed = true; for (const r of readers.splice(0)) r(null); });
function readLine(promptText, signal) {
  process.stdout.write(promptText);
  if (lines.length) return Promise.resolve(echo(lines.shift()));
  if (stdinClosed || signal?.aborted) return Promise.resolve(null);
  return new Promise((resolve) => {
    const r = (l) => { signal?.removeEventListener('abort', onAbort); resolve(echo(l)); };
    const onAbort = () => { const i = readers.indexOf(r); if (i >= 0) readers.splice(i, 1); resolve(null); };
    readers.push(r);
    signal?.addEventListener('abort', onAbort, { once: true });
  });
}
function echo(l) { if (l !== null && !process.stdin.isTTY) console.log(l); return l; } // piped input shows in the transcript

/** Griffin -> user: a real interactive prompt. Choices never include more files or more time. */
async function askUser(esc, { signal }) {
  console.log('\n  ┌─ ESCALATION  worker -> Speaker -> Griffin -> you');
  console.log(`  │ Question: ${esc.question}`);
  console.log(`  │ Why: ${esc.issue}`);
  if (esc.captured) console.log(`  │ Worker reported: ${esc.captured.kind}${esc.captured.answer ? ` "${esc.captured.answer}"` : ''}; ${esc.captured.notes ?? ''}`);
  console.log(`  │ Approved files (access will NOT be expanded): ${esc.approvedFiles.map(rel).join(', ')}`);
  console.log('  │ Choices:');
  console.log('  │   1) accept   accept as unresolved (no answer is recorded)');
  console.log('  │   2) clarify  ask a clarified/narrower question over the SAME approved files');
  console.log('  │   3) narrow   re-run on one of the approved files only');
  console.log('  │   4) cancel   abort the task');
  for (let tries = 0; tries < 5; tries++) {
    const raw = await readLine('  └─ Your choice [1-4]: ', signal);
    if (raw === null) {
      if (!signal?.aborted) console.log('\n  (stdin closed with no decision: treating it as cancel)');
      return { type: 'abort', note: 'stdin closed without a decision' };
    }
    const choice = raw.trim().toLowerCase();
    if (['1', 'accept', 'a'].includes(choice)) return { type: 'accept_unresolved' };
    if (['4', 'cancel', 'abort', 'c'].includes(choice)) return { type: 'abort' };
    if (['2', 'clarify'].includes(choice)) {
      const q = await readLine('     Clarified question (same files): ', signal);
      if (q?.trim()) return { type: 'clarify', question: q.trim().slice(0, 500) };
    } else if (['3', 'narrow'].includes(choice)) {
      esc.scope.forEach((f, i) => console.log(`       ${i + 1}) ${rel(f)}`));
      const n = Number((await readLine('     File number: ', signal))?.trim());
      if (Number.isInteger(n) && esc.scope[n - 1]) return { type: 'narrow', files: [esc.scope[n - 1]] };
    }
    console.log('     Not a valid choice; please type 1, 2, 3 or 4.');
  }
  return { type: 'abort', note: 'no valid decision' };
}

// ---------- setup ----------
const model = createOllamaAdapter();
console.log('Griffin Milestone 4: one live reasoning Neuron');
console.log(`Model:     ${model.id}`);
console.log(`Label:     ${model.label}`);
console.log(`Note:      ${model.disclaimer}`);
console.log(`Runtime:   ${model.provider} at http://127.0.0.1:11434, called by the Core outside the sandbox (temperature 0, strict JSON)`);
console.log(`Data:      ${DATA}`);
console.log(`Approved:  ${FILES.map(rel).join(', ')}`);
const up = await model.available();
if (!up.ok) {
  console.log(`\nFAIL  local model not available (${up.error}). Start Ollama with the demo model installed; nothing is pulled.`);
  process.exit(2);
}

const events = [];
const core = createNeuronCore({
  model,
  onEvent(e) {
    events.push({ ...e, wall: Date.now() });
    if (e.type === 'model') console.log(`  ${clock()} core/model  call ${e.callId} for ${e.who}${e.purpose ? ` (${e.purpose})` : ''}: ${e.phase}${e.reason ? ` - ${e.reason}` : ''}`);
    if (e.type === 'sandbox' && e.phase === 'started') console.log(`  ${clock()} sandbox     worker pid ${e.pid} in AppContainer ${e.sid} (no capabilities, Job Object)`);
    if (e.type === 'sandbox' && e.phase === 'cleaned') console.log(`  ${clock()} sandbox     profile deleted=${e.profileDeleted}, workspace wiped=${e.workspaceRemoved}`);
  },
});
const { neuronId } = core.register('evidence');
const griffin = createGriffin({ core, askUser, log: ({ from, to, what }) => console.log(`  ${clock()} ${from} -> ${to}: ${what}`.slice(0, 400)) });
const speaker = createSpeaker({ core, griffin });
console.log(`Speaker:   ${speaker.speakerId} (permanent; reviews with the live model through the Core)`);

const GOAL = 'Answer a release question using only the release plan and the installer on-call roster.';
const verbatim = (e) => { const l = linesOf(fs.readFileSync(e.file, 'utf8'))[e.line - 1]; return l !== undefined && excerptOf(l) === e.excerpt; };

function orderOf(timeline) {
  const at = (name) => timeline.find((e) => e.event === name);
  const saved = at('report_saved');
  const accepted = at('handoff_accepted');
  const ended = at('worker_ended');
  const wiped = at('workspace_wiped');
  for (const e of [saved, accepted, ended, wiped].filter(Boolean)) {
    console.log(`    #${String(e.seq).padStart(3)} ${e.at} ${e.event}${e.path ? ` ${e.path}` : ''}${e.removed === undefined ? '' : ` removed=${e.removed} profileDeleted=${e.profileDeleted}`}`);
  }
  const ordered = saved && accepted && ended && saved.seq < accepted.seq && accepted.seq < ended.seq && (process.platform !== 'win32' || (wiped && ended.seq < wiped.seq));
  const clean = process.platform !== 'win32' || (wiped?.removed === true && wiped.profileDeleted === true && !fs.existsSync(wiped.workspace));
  return { ordered, clean, saved, wiped, started: at('worker_started') };
}

function printReport(result) {
  const r = result.reportPath ? JSON.parse(fs.readFileSync(result.reportPath, 'utf8')) : null;
  console.log(`  Outcome: ${result.outcome}`);
  console.log(`  Answer:  ${result.answer ?? '(none)'}`);
  for (const e of result.evidence ?? []) console.log(`    cite ${rel(e.file)}:${e.line}  "${e.excerpt}"`);
  if (r) {
    console.log(`  Review mode: ${r.review?.mode}; model ${r.review?.model?.id ?? r.model?.id} - ${r.review?.model?.label ?? r.model?.label}`);
    for (const j of r.review?.judgements ?? []) console.log(`    live review of pass ${j.pass}: ${j.verdict} - ${j.reason}`);
    console.log(`  Model usage: worker ${r.modelUsage.worker.calls}/${r.modelBudget.worker.maxCalls} calls, ${r.modelUsage.worker.tokens} tokens; speaker ${r.modelUsage.speaker.calls}/${r.modelBudget.speaker.maxCalls} calls, ${r.modelUsage.speaker.tokens} tokens`);
  }
  console.log(`  Saved report: ${result.reportPath ?? 'none'}`);
  return r;
}

// ---------- Run 1: a supported two-file answer ----------
console.log('\n=== Run 1: supported answer that needs BOTH approved files ===');
const Q1 = 'Who signs and publishes the Windows installer for version 2.4?';
console.log(`Question: ${Q1}`);
const r1 = await griffin.delegate(neuronId, { kind: 'reasoning', goal: GOAL, question: Q1, allowedFiles: FILES, ttlMs: 14 * 60_000 });
const rep1 = printReport(r1);
console.log('  Save-before-wipe ordering:');
const o1 = orderOf(r1.timeline ?? core.timeline(r1.assignmentId));
const files1 = new Set((r1.evidence ?? []).map((e) => e.file));
check('Run 1: live answer accepted by the Speaker\'s live-model review', r1.outcome === 'supported' && rep1?.review?.judgements?.at(-1)?.verdict === 'supported', r1.error);
check('Run 1: citations combine both approved files', files1.size === 2 && [...files1].every((f) => FILES.includes(f)));
check('Run 1: every cited line re-read here and matches verbatim', (r1.evidence ?? []).length > 0 && r1.evidence.every(verbatim));
check('Run 1: report records model ID, demo label and review mode', rep1?.review?.mode === 'live-model' && rep1?.review?.model?.id === DEMO_MODEL_ID && rep1.review.model.demo === true && /DEMO/.test(rep1.review.model.label));
check('Run 1: report saved before handoff, worker end and workspace wipe', o1.ordered && o1.clean);
if (process.platform === 'win32') check('Run 1: worker ran in an AppContainer (no network)', /^appcontainer S-1-15-2-/.test(o1.started?.sandbox ?? ''));

// ---------- Run 2: honest failure -> real user escalation ----------
console.log('\n=== Run 2: a question the approved files do not answer ===');
const Q2 = 'On what date does the code-signing certificate used for the Windows installer expire?';
console.log(`Question: ${Q2}`);
const hops = griffin.chain.length;
const r2 = await griffin.delegate(neuronId, { kind: 'reasoning', goal: GOAL, question: Q2, allowedFiles: FILES, ttlMs: 14 * 60_000 });
const rep2 = printReport(r2);
console.log('  Save-before-wipe ordering:');
const o2 = orderOf(r2.timeline ?? core.timeline(r2.assignmentId));
const chain2 = griffin.chain.slice(hops);
const first = rep2?.workerReports?.[0];
console.log(`  Worker's first report: ${first?.kind}${first?.answer ? ` "${first.answer}"` : ''} - ${first?.notes ?? ''}`);
for (const d of rep2?.decisions ?? []) console.log(`  Decision applied: ${d.type} by ${d.by}${d.question ? `; question now "${d.question}"` : ''}; scope ${d.scope} file(s)`);
const reads2 = core.audit().filter((e) => e.assignmentId === r2.assignmentId && e.event === 'grant' && e.op === 'read').map((e) => e.file);
const escalated = chain2.some((h) => h.from === 'griffin' && h.to === 'user') && chain2.some((h) => h.from === 'user' && h.to === 'griffin') && chain2.some((h) => h.from === 'griffin' && h.to === 'speaker' && /^decision:/.test(h.what));
check('Run 2: worker did not fabricate (flagged unsupported/unclear, or its answer was rejected by the live review)',
  ['unsupported', 'unclear'].includes(first?.kind) || (first?.kind === 'answer' && rep2?.review?.judgements?.some((j) => j.verdict !== 'supported')));
check('Run 2: escalation reached the real user prompt and the decision flowed back down', escalated && (rep2?.decisions ?? []).some((d) => d.by.startsWith('user')));
check('Run 2: no answer recorded unless supported and reviewed', r2.outcome === 'supported' ? rep2.review.judgements.at(-1).verdict === 'supported' : r2.answer === null && (r2.evidence ?? []).length === 0);
check('Run 2: worker access never expanded', rep2 && rep2.scopeFiles.every((f) => rep2.approvedFiles.includes(f)) && JSON.stringify(rep2.approvedFiles) === JSON.stringify(FILES) && reads2.length > 0 && reads2.every((f) => FILES.map(redact).includes(f)));
check('Run 2: report saved before handoff, worker end and workspace wipe', o2.ordered && o2.clean);
check('Run 2: report records model ID, demo label and review mode', rep2?.review?.mode === 'live-model' && rep2?.model?.id === DEMO_MODEL_ID && rep2.model.demo === true);

const discards = core.audit().filter((e) => e.event === 'model_discard').length;
console.log(`\nAudit: ${core.audit().filter((e) => e.event === 'model_call').length} brokered model calls, ${discards} late responses discarded; the worker never had network access.`);
check('Speaker stayed the same permanent Speaker and is idle', core.speaker().speakerId === speaker.speakerId && core.speaker().idle);
await flushWrites();
rl.close();
console.log(`\nReports kept in ${path.dirname(core.reportPath(r1.assignmentId))}`);
console.log(failed ? `${failed} check(s) FAILED` : 'All checks PASSED');
process.exit(failed ? 1 : 0);
