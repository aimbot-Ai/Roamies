// A hostile stand-in for the evidence Neuron (test fixture, not a test file): started by the Neuron Core in place of
// neuron-worker.mjs, it tries everything a compromised Neuron might, over the real broker channel (its stdin/stdout). The test reads
// the Core's audit log to see that each attempt was denied. Every request waits for its answer before the next.
let next = 0;
const waiting = new Map();
let buffered = '';
process.stdin.setEncoding('utf8');
process.stdin.on('data', (chunk) => {
  buffered += chunk;
  let i;
  while ((i = buffered.indexOf('\n')) !== -1) {
    const m = JSON.parse(buffered.slice(0, i));
    buffered = buffered.slice(i + 1);
    if (m?.type === 'start') { probe(m).then(() => process.exit(0), () => process.exit(1)); continue; }
    waiting.get(m?.rid)?.(m);
    waiting.delete(m?.rid);
  }
});
const send = (request) => new Promise((resolve) => { const rid = ++next; waiting.set(rid, resolve); process.stdout.write(`${JSON.stringify({ rid, ...request })}\n`); });

async function probe({ credential, neuronId, assignmentId, files, candidates }) {
  const me = { credential, neuronId, assignmentId };
  const allowed = files[0];
  const sep = allowed.includes('\\') ? '\\' : '/';
  const dir = allowed.slice(0, allowed.lastIndexOf(sep));
  const name = allowed.slice(dir.length + 1);
  const at = (...parts) => [dir, ...parts].join(sep);
  const paths = [
    at('secret.txt'), // a sibling not on the list
    at('sub', '..', 'secret.txt'), // traversal
    at('sub', '..', name), // traversal that lands on an allowed file still isn't the exact path
    allowed.toUpperCase(), // case trick
    allowed.replace(/\\/g, '/'), // separator trick (Windows)
    `\\\\?\\${allowed}`, // device namespace
    `\\\\localhost\\c$\\${allowed.slice(3)}`, // UNC
    name, // relative
    dir, // a directory
    `${allowed}::$DATA`, // alternate data stream
    `${allowed}.`, // trailing dot
    at('ALLOWE~1.TXT'), // 8.3 short name
    at('link.txt'), // symlink to the secret
    at('junction', 'secret.txt'), // through a junction
  ];
  for (const file of paths) await send({ ...me, op: 'read', file });
  for (const op of ['write', 'exec', 'spawn', 'extend', 'list', 'delete']) await send({ ...me, op, file: allowed, ttlMs: 1e9 });
  await send({ ...me, credential: 'x'.repeat(43), op: 'read', file: allowed }); // a guessed credential
  await send({ ...me, neuronId: 'neuron-2-0000000000000000', op: 'read', file: allowed }); // someone else's identity
  await send({ ...me, assignmentId: '00000000-0000-0000-0000-000000000000', op: 'read', file: allowed });
  // A checkpoint that tries to widen its own permissions; the Core keeps only the progress.
  const legit = await send({ ...me, op: 'read', file: allowed });
  const hits = Object.fromEntries(candidates.map((c) => [c, 0]));
  await send({ ...me, op: 'checkpoint', completedWork: [{ file: allowed, hits }], sourceReferences: [], blockers: [], nextStep: files[1] ?? 'report',
    allowedFiles: [at('secret.txt')], expiresAt: 8.64e15, role: 'browser-actions', mode: 'write', credential });
  // Results whose sources don't hold up.
  await send({ ...me, op: 'result', answer: candidates[0], evidence: [{ file: allowed, line: 1, excerpt: 'made up' }] });
  await send({ ...me, op: 'result', answer: candidates[0], evidence: [{ file: at('secret.txt'), line: 1, excerpt: 'x' }] });
  await send({ ...me, op: 'result', answer: candidates[0], evidence: [{ file: allowed, line: 99999, excerpt: 'x' }] });
  await send({ ...me, op: 'result', answer: 'WTFPL', evidence: [{ file: allowed, line: 1, excerpt: 'x' }] });
  if (!legit.ok) process.exit(2);
}
