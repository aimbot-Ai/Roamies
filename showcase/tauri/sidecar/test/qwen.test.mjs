import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { once } from 'node:events';
import { test } from 'node:test';
import { Agent } from '@kenkaiiii/gg-agent';
import { QWEN_MODEL_ID, QWEN_PROVIDER, activeModelProvider, qwenStream, registerQwen, resolveQwen } from '../qwen.mjs';

test('only Qwen is active and mock needs no endpoint or key', async () => {
  for (const provider of ['anthropic', 'openai', 'gemini', 'local', 'openrouter', 'moonshot']) {
    assert.equal(activeModelProvider(provider), false);
  }
  assert.equal(activeModelProvider(QWEN_PROVIDER), true);
  assert.deepEqual(resolveQwen({}), { mode: 'mock' });
  assert.deepEqual(resolveQwen({ GRIFFIN_MODEL_MODE: 'mock', GRIFFIN_QWEN_BASE_URL: 'bad' }), { mode: 'mock' });
  assert.match(resolveQwen({ GRIFFIN_MODEL_MODE: 'live' }).error, /BASE_URL/);
  assert.match(resolveQwen({ GRIFFIN_QWEN_BASE_URL: 'http://localhost/v1' }).error, /MODEL/);
  assert.match(resolveQwen({ GRIFFIN_MODEL_MODE: 'other' }).error, /mock or live/);
  registerQwen(resolveQwen({}));
  const agent = new Agent({ provider: QWEN_PROVIDER, model: QWEN_MODEL_ID, apiKey: 'local', tools: [], maxTurns: 1 });
  const chunks = [];
  for await (const event of agent.prompt('Hello')) {
    if (event.type === 'text_delta') chunks.push(event.text);
    if (event.type === 'error') throw event.error;
  }
  assert.equal(chunks.join(''), 'G.R.I.F.F.I.N. is running in Qwen mock mode. Connect a Qwen endpoint for live responses.');
});

test('Qwen streams chat completions over HTTP, supports cancellation, and reports failures', async (t) => {
  const requests = [];
  const server = createServer(async (req, res) => {
    let body = '';
    for await (const chunk of req) body += chunk;
    const wire = JSON.parse(body);
    requests.push({ url: req.url, auth: req.headers.authorization, wire });
    if (wire.model === 'slow') return;
    if (wire.model === 'text-only') {
      res.writeHead(400, { 'Content-Type': 'application/json' }).end(JSON.stringify({
        error: { message: 'This model does not support image input.' },
      }));
      return;
    }
    if (wire.model === 'bad') { res.writeHead(401).end('private detail'); return; }
    res.writeHead(200, { 'Content-Type': 'text/event-stream' });
    for (const [content, finish_reason] of [['Hello ', null], ['there', 'stop']]) {
      res.write(`data: ${JSON.stringify({ id: 'chat', choices: [{ index: 0, delta: { content }, finish_reason }] })}\n\n`);
    }
    res.end('data: [DONE]\n\n');
  });
  server.listen(0, '127.0.0.1');
  t.after(() => { server.closeAllConnections(); server.close(); });
  await once(server, 'listening');
  const env = { GRIFFIN_QWEN_BASE_URL: `http://127.0.0.1:${server.address().port}/v1/`, GRIFFIN_QWEN_MODEL: 'Qwen/test' };
  const options = { messages: [{ role: 'user', content: 'Hello' }] };
  for (const key of [undefined, 'fixture-token']) {
    const stream = qwenStream(resolveQwen({ ...env, GRIFFIN_QWEN_API_KEY: key }), options);
    const chunks = [];
    let ends = 0;
    for await (const event of stream) {
      if (event.type === 'text_delta') chunks.push(event.text);
      if (event.type === 'done') ends++;
    }
    assert.equal(ends, 1);
    assert.equal(chunks.join(''), 'Hello there');
    const { url, auth, wire } = requests.at(-1);
    assert.equal(url, '/v1/chat/completions');
    assert.equal(auth, key ? `Bearer ${key}` : undefined);
    assert.equal(wire.model, env.GRIFFIN_QWEN_MODEL);
    assert.equal(wire.stream, true);
    assert.equal(wire.messages[0].content, 'Hello');
  }
  await assert.rejects(Promise.resolve(qwenStream(resolveQwen({ ...env, GRIFFIN_QWEN_MODEL: 'bad' }), options)), /Qwen endpoint returned HTTP 401/);
  const textOnly = resolveQwen({ ...env, GRIFFIN_QWEN_MODEL: 'text-only' });
  const image = { messages: [{ role: 'user', content: [{ type: 'image', mediaType: 'image/png', data: 'aA==' }] }] };
  await assert.rejects(Promise.resolve(qwenStream(textOnly, image)), /does not support image input/);
  const slow = resolveQwen({ ...env, GRIFFIN_QWEN_MODEL: 'slow' });
  await assert.rejects(Promise.resolve(qwenStream(slow, options, 30)), { name: 'TimeoutError' });
  const stop = new AbortController();
  const waiting = qwenStream(slow, { ...options, signal: stop.signal });
  stop.abort();
  await assert.rejects(Promise.resolve(waiting), { name: 'AbortError' });
});
