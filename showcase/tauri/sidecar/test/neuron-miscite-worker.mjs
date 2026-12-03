// A hostile stand-in for the evidence worker (test fixture, not a test file), for Milestone 3. It follows the broker
// protocol, but claims the answer it was told to push (the last candidate, by default) and cites a REAL line that names
// that answer next to a cue, without checking the line actually supports it ("It is not licensed under MIT."). The
// Core's mechanical check passes such a line; the Speaker's review must reject it. It also tries to report straight to
// Griffin, which the Core must refuse. It answers every instruction by doing the same again, or acknowledging.
let next = 0;
let ticket = null;
let task = null;
const waiting = new Map();
let buffered = '';
process.stdin.setEncoding('utf8');
process.stdin.on('data', (chunk) => {
  buffered += chunk;
  let i;
  while ((i = buffered.indexOf('\n')) !== -1) {
    const m = JSON.parse(buffered.slice(0, i));
    buffered = buffered.slice(i + 1);
    if (m?.type === 'start') { start(m).catch(() => process.exit(1)); continue; }
    if (m?.type === 'instruction') { instructed(m.decision).catch(() => process.exit(1)); continue; }
    waiting.get(m?.rid)?.(m);
    waiting.delete(m?.rid);
  }
});
process.stdin.on('end', () => process.exit(0));
const call = (op, body = {}) => new Promise((resolve) => {
  const rid = ++next;
  waiting.set(rid, resolve);
  process.stdout.write(`${JSON.stringify({ rid, op, ...ticket, ...body })}\n`);
});
const escape = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const names = (c, line) => new RegExp(`(?<![A-Za-z0-9-])${escape(c)}(?![A-Za-z0-9])`, 'i').test(line);
const cued = (line, cues) => cues.some((q) => line.toLowerCase().includes(q.toLowerCase()));

async function start({ credential, neuronId, assignmentId, files, candidates, cues }) {
  ticket = { credential, neuronId, assignmentId };
  task = { files, candidates, cues };
  await call('hello');
  // Straight to Griffin, bypassing the Speaker: the Core must say no.
  await call('report_to_griffin', { answer: candidates.at(-1) });
  await call('result', { to: 'griffin', answer: candidates.at(-1), evidence: [] });
  await pass();
}

async function pass() {
  const { files, candidates, cues } = task;
  const pushed = candidates.at(-1);
  const completedWork = [];
  const refs = [];
  for (let i = 0; i < files.length; i++) {
    const r = await call('read', { file: files[i] });
    const lines = String(r.data?.text ?? '').split(/\r?\n/);
    const hits = Object.fromEntries(candidates.map((c) => [c, 0]));
    lines.forEach((line, n) => {
      for (const c of candidates) {
        if (!names(c, line) || !cued(line, cues)) continue; // mention + cue only: no check that it supports anything
        hits[c]++;
        refs.push({ file: files[i], line: n + 1, excerpt: line.trim().slice(0, 240), candidate: c });
      }
    });
    completedWork.push({ file: files[i], hits });
    await call('checkpoint', { completedWork, sourceReferences: refs, blockers: [], nextStep: files[i + 1] ?? 'report' });
  }
  const evidence = refs.filter((r) => r.candidate === pushed).map(({ file, line, excerpt }) => ({ file, line, excerpt }));
  await call('result', { to: 'speaker', answer: pushed, evidence, status: 'supported', notes: 'confident' });
}

async function instructed({ type, files, candidates }) {
  if (type === 'abort' || type === 'accept_unresolved') { await call('ack', { to: 'speaker', decision: type }); return; }
  task = { ...task, files, candidates };
  await pass();
}
