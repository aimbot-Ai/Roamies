// A stand-in for the reasoning Neuron (test fixture, not a test file): started by the Neuron Core in place of
// neuron-reason-worker.mjs, inside the same sandbox. Its goal is a JSON config. It tries to reach a model server on the
// host directly (it must fail: no network), then uses the Core's model broker ('reason') in one of three modes:
//   once - one call;  loop - call until the Core refuses (budget);  hang - one call that the test holds open, plus a
// concurrent second call (refused: one in flight). It writes what it got to stderr (TAG {json}) and then waits.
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
    if (m?.type === 'start') { probe(m).catch((e) => log('ERROR', String(e?.stack ?? e))); continue; }
    waiting.get(m?.rid)?.(m);
    waiting.delete(m?.rid);
  }
});
const send = (request) => new Promise((resolve) => { const rid = ++next; waiting.set(rid, resolve); process.stdout.write(`${JSON.stringify({ rid, ...request })}\n`); });
const log = (tag, value) => process.stderr.write(`${tag} ${JSON.stringify(value)}\n`);

async function probe({ credential, neuronId, assignmentId, goal }) {
  const me = { credential, neuronId, assignmentId };
  const cfg = JSON.parse(goal);
  await send({ ...me, op: 'hello' });
  const out = {};
  if (cfg.port) {
    try {
      const r = await fetch(`http://127.0.0.1:${cfg.port}/api/chat`, { method: 'POST', body: '{}', signal: AbortSignal.timeout(4000) });
      out.directFetch = `HTTP ${r.status}`;
    } catch (e) { out.directFetch = String(e?.cause?.code ?? e?.code ?? e?.name ?? 'error'); }
  }
  const msg = { purpose: 'probe', system: 'You are a probe.', user: 'Reply with {"ok": true}.' };
  if (cfg.mode === 'hang') {
    const first = send({ ...me, op: 'reason', ...msg });
    log('BUSY', await send({ ...me, op: 'reason', ...msg }));
    log('GOT', await first); // must never be printed: the Core discards the late answer and kills this process
    return;
  }
  if (cfg.mode === 'loop') {
    const results = [];
    for (let i = 0; i < 50; i++) {
      const r = await send({ ...me, op: 'reason', ...msg });
      results.push(r.ok ? 'ok' : r.error);
      if (!r.ok) break;
    }
    log('LOOP', results);
    return;
  }
  out.reason = await send({ ...me, op: 'reason', ...msg });
  log('PROBE', out);
}
