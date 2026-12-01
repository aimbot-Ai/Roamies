import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { once } from 'node:events';
import fs from 'node:fs/promises';
import { createServer } from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { createInterface } from 'node:readline';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { Agent } from '@kenkaiiii/gg-agent';
import { z } from 'zod';
import { agentEvents } from '../agentstream.mjs';
import { MAX_ATTACHMENT_BYTES, snapshotFile } from '../attachments.mjs';
import { QWEN_MODEL_ID, QWEN_PROVIDER, qwenStream, registerQwen, resolveQwen } from '../qwen.mjs';

const enabled = process.env.GRIFFIN_MODEL_MODE === 'live' &&
  Boolean(process.env.GRIFFIN_QWEN_BASE_URL?.trim() && process.env.GRIFFIN_QWEN_MODEL?.trim());
const config = enabled ? resolveQwen() : null;
const live = (name, run) => test(name, { skip: enabled ? false : 'deferred until live Qwen is connected', timeout: 240_000 }, (t) => {
  assert.ifError(config.error);
  return run(t);
});
const user = (content) => ({ role: 'user', content });
const read = async (stream) => {
  const chunks = [], toolCalls = [];
  let ends = 0;
  for await (const event of agentEvents(stream)) {
    if (event.type === 'text_delta' && event.text) chunks.push(event.text);
    if (event.type === 'done') ends++;
    if (event.type === 'tool_call_start') toolCalls.push(event);
    if (event.type === 'error') throw event.error;
  }
  await stream;
  return { chunks, text: chunks.join(''), ends, toolCalls };
};
const complete = (content) => read(qwenStream(config, { messages: [user(content)] }, 60_000));

live('Q1 streams at least three chunks and one ordered reply end', async () => {
  const { text, chunks, ends } = await complete('Output every integer from 1 to 20 in ascending order, separated by spaces. Output only the integers.');
  assert.ok(chunks.length >= 3, `Only ${chunks.length} nonempty text chunks`);
  assert.deepEqual(text.match(/\d+/g)?.map(Number), Array.from({ length: 20 }, (_, i) => i + 1));
  assert.equal(ends, 1);
});

live('Q2 chooses the requested tool with valid arguments and skips tools for a greeting', async () => {
  registerQwen(config);
  const parameters = z.object({ left: z.number().int(), right: z.number().int() });
  const calls = [];
  const tool = (name, description, op) => ({
    name, description, parameters,
    execute: (args) => { calls.push({ name, args }); return String(op(args.left, args.right)); },
  });
  const tools = [tool('add_numbers', 'Add two integers', (a, b) => a + b),
    tool('multiply_numbers', 'Multiply two integers', (a, b) => a * b)];
  const run = async (prompt) => {
    const agent = new Agent({ provider: QWEN_PROVIDER, model: QWEN_MODEL_ID, tools, maxTurns: 3,
      apiKey: config.apiKey, signal: AbortSignal.timeout(60_000) });
    return read(agent.prompt(prompt));
  };
  const calculated = await run('Use the addition tool to compute 17 plus 23. Then report the result.');
  assert.match(calculated.text, /\b40\b/);
  assert.deepEqual(calculated.toolCalls.map(({ name, args }) => ({ name, args })), [{ name: 'add_numbers', args: { left: 17, right: 23 } }]);
  assert.deepEqual(calls.splice(0), [{ name: 'add_numbers', args: { left: 17, right: 23 } }]);
  const greeting = await run('Say hi');
  assert.match(greeting.text, /\b(?:hi|hello|hey)\b/i);
  assert.deepEqual(greeting.toolCalls, []);
  assert.deepEqual(calls, []);
});

live('Q3 cancels an active stream within two seconds and times out on a black-hole endpoint', async (t) => {
  const ctl = new AbortController();
  let cancelledAt;
  const stream = qwenStream(config, {
    messages: [user('Write the integers 1 through 1000, one per line. Continue until you reach 1000.')],
    signal: ctl.signal,
  }, 60_000);
  await assert.rejects(async () => {
    for await (const event of agentEvents(stream)) {
      if (event.type === 'text_delta' && !ctl.signal.aborted) {
        cancelledAt = performance.now();
        ctl.abort();
      }
    }
    await stream;
  }, { name: 'AbortError' });
  assert.ok(cancelledAt !== undefined && performance.now() - cancelledAt < 2000);

  const server = createServer((request) => { request.resume(); });
  t.after(() => { server.closeAllConnections(); server.close(); });
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  const blocked = { ...config, baseUrl: `http://127.0.0.1:${server.address().port}/v1`, apiKey: 'fixture' };
  await assert.rejects(read(qwenStream(blocked, { messages: [user('Hi')] }, 300)), (error) =>
    error.name === 'TimeoutError' && /time/i.test(error.message));
});

// A generated test card whose only visible text is GRIFFIN-42.
const card = 'iVBORw0KGgoAAAANSUhEUgAAAbgAAACIAQAAAAC9vMMHAAACB0lEQVR42u2YQW7bMBBF39gGqkUBq7uuah2hJ4iVe6Uw0+Rgqk/QI9C7LOmuhEDRdCHHGqmU7LQFuii5oUzpcYbzZ0aCRfmtsSBxiUtc4hKXuMQlLnGJ+zfcMXu9OojkB5F8+Oy9Mz+0Hw5Vx1rDzsPaw9prtVWvqqoP2rDunzX21FECP+KOORrqqJ/P4DvcDn/aFGqaKFevQwCoANWAauhvthC2bZQLn9/XLNUP/etZX+365ZXxqFKAjz52vAaEMmpPkGa4EyCnWNSwp3AxrgI39GwYT8ij9r7Cza8ZdHc+5moiX1ZzeXU4OXN1ft50034yPzWD4u/Vw6abHrFZNuY+TdGaAYSYDm0+nE8jd39St91mfo5rhsHJqn5R5rinEhApEenzsS5HYozFfhH0aBdWxjl3N2Pv3SgA4RxJXU34eb/oyj6aZtBmc+fTrltVqFZdIb2cDtrk09xSq5i9PUBdzNkrXKSQHgFCORHP3e2wOM8+6AcA72L2FsEKPSqko3wprOxX5ln72kjewG1sI4n23QsbWNkNJyNPbCEtVR+8ld3aay60Jyu75dyoZTGKr5Xdcm2XYvgJe1Z2y21pY/3sXEhWdssVZTMbz28T/SX//lTOdaCdSPS9kh0Lm2/R+pp4P8TiKZf64JLlGz5gzHeI3+jVQ9L/dYlLXOISl7jEJS5x/zX3E6Yx6Wz3Z+/0AAAAAElFTkSuQmCC';
const noVision = /(?:does not|doesn't|cannot|can't|not) support (?:\w+ ){0,3}(?:vision|images?|image input|multimodal)|(?:vision|image input|multimodal).{0,50}(?:not supported|unsupported|unavailable)|(?:cannot|can't|unable to) (?:read|view|process) (?:the |an? )?images?|text.only|no vision/i;
live('Q4 reads GRIFFIN-42 or gives a clear no-vision message and rejects files over 10 MB', async (t) => {
  const dir = await scratch(t);
  const file = path.join(dir, 'card.png');
  await fs.writeFile(file, Buffer.from(card, 'base64'));
  const { part } = await snapshotFile(file, dir);
  const big = path.join(dir, 'big.png');
  const handle = await fs.open(big, 'w');
  try { await handle.truncate(MAX_ATTACHMENT_BYTES + 1); } finally { await handle.close(); }
  await assert.rejects(snapshotFile(big, dir), /too_large/);
  let message;
  try {
    ({ text: message } = await complete([{ type: 'text', text: 'Read and reproduce the exact text printed in the image.' }, part]));
  } catch (error) {
    assert.match(error.message, noVision);
    return;
  }
  assert.match(message, new RegExp(`GRIFFIN-42|${noVision.source}`, 'i'));
});

async function scratch(t) {
  const dir = await fs.mkdtemp(path.join(os.homedir(), 'griffin-live-'));
  t.after(() => fs.rm(dir, { recursive: true, force: true }));
  return dir;
}

const sessionId = '20000101-000000-abcdef';
async function sidecar(t, { facts = [], archive = false } = {}) {
  const home = await fs.mkdtemp(path.join(os.homedir(), 'griffin-live-'));
  const data = path.join(home, 'Roamies', 'Data');
  await fs.mkdir(data, { recursive: true });
  await fs.writeFile(path.join(data, 'settings.json'), JSON.stringify({ onboarded: true, setupVersion: 2, voice: false, sound: false }));
  await fs.writeFile(path.join(data, 'memory.json'), JSON.stringify({ version: 1, commitments: [], facts }));
  if (archive) {
    const folder = path.join(data, 'sessions', 'archive', `${sessionId}-fixture`);
    await fs.mkdir(folder, { recursive: true });
    await fs.writeFile(path.join(folder, `${sessionId}.json`), JSON.stringify({
      version: 1, id: sessionId, startedAt: 1, lastActiveAt: 2, provider: 'qwen', model: 'griffin-qwen',
      messages: [user('The lighthouse project is named Cobalt-Kestrel-731.')],
    }));
  }
  const child = spawn(process.execPath, [fileURLToPath(new URL('../sidekick.mjs', import.meta.url))], {
    env: { ...process.env, HOME: home, USERPROFILE: home, ROAMIES_DATA_DIR: home },
    stdio: ['pipe', 'pipe', 'ignore'],
  });
  const closed = once(child, 'close');
  t.after(async () => {
    if (child.exitCode == null && child.signalCode == null) child.kill();
    await closed;
    await fs.rm(home, { recursive: true, force: true });
  });
  child.stdin.on('error', () => {});
  const messages = [];
  const lines = createInterface({ input: child.stdout });
  lines.on('line', (line) => {
    try {
      const message = JSON.parse(line);
      messages.push(message.type === 'app_message' ? message.msg : message);
    } catch { /* only JSON protocol messages matter */ }
  });
  const wait = async (predicate, label) => {
    const deadline = Date.now() + 90_000;
    while (Date.now() < deadline) {
      const matched = messages.find(predicate);
      if (matched) return matched;
      assert.equal(child.exitCode, null, 'sidecar exited before completing a request');
      await new Promise((resolve) => setTimeout(resolve, 20));
    }
    assert.fail(`Timed out waiting for ${label}`);
  };
  const send = (message) => child.stdin.write(JSON.stringify({ source: 'validation', ...message }) + '\n');
  send({ type: 'app_subscribe', requestId: 'subscription' });
  await wait((m) => m.type === 'app_snapshot' && m.requestId === 'subscription', 'subscription');
  const ask = async (text) => {
    const requestId = randomUUID();
    send({ type: 'turn_submit', requestId, text });
    const accepted = await wait((m) => m.type === 'turn_submit_result' && m.requestId === requestId, 'turn acceptance');
    assert.equal(accepted.status, 'accepted');
    const own = (m) => m.turnId === accepted.turnId;
    const finish = await wait((m) => own(m) && m.kind === 'turn.finished', 'turn completion');
    assert.equal(finish.payload.outcome, 'ok');
    const deltas = messages.filter((m) => own(m) && m.kind === 'reply.delta');
    assert.ok(deltas.length, 'reply streamed no text');
    return { turnId: accepted.turnId, firstDeltaAt: deltas[0].at, text: deltas.map((m) => m.payload.text).join('') };
  };
  const telemetry = async (turnId) => {
    const logDir = path.join(data, 'logs');
    const files = (await fs.readdir(logDir)).filter((file) => file.endsWith('.log'));
    const logs = await Promise.all(files.map((file) => fs.readFile(path.join(logDir, file), 'utf8')));
    return logs.join('\n').split('\n').flatMap((line) => {
      const parsed = /^(\S+) griffin_core (\{.*\})$/.exec(line);
      if (!parsed) return [];
      const event = JSON.parse(parsed[2]);
      return event.turnId === turnId ? [{ ...event, at: Date.parse(parsed[1]) }] : [];
    });
  };
  return { ask, telemetry, send, wait, memory: () => fs.readFile(path.join(data, 'memory.json'), 'utf8').then(JSON.parse) };
}

live('Q5 recalls a value from the same session and a separate archived session', async (t) => {
  const app = await sidecar(t, { archive: true });
  await app.ask('For this chat, the orchard project is named Copper-Birch-986.');
  assert.match((await app.ask('What did I name the orchard project in this chat?')).text, /Copper-Birch-986/i);
  assert.match((await app.ask('What did I name the lighthouse project in our earlier conversation?')).text, /Cobalt-Kestrel-731/i);
});

live('C1 completes factual lookup before streaming an answer', async (t) => {
  const app = await sidecar(t, { archive: true });
  const reply = await app.ask('What did I name the lighthouse project?');
  const lookup = (await app.telemetry(reply.turnId)).find((event) => event.event === 'lookup_finished');
  assert.ok(lookup?.excerpts > 0 && lookup.at <= reply.firstDeltaAt);
  assert.match(reply.text, /Cobalt-Kestrel-731/i);
});

const fact = (text, fields = {}) => ({ id: 'f123abc', text, createdAt: 1, ...fields });
live('C2 makes structured facts available automatically', async (t) => {
  const app = await sidecar(t, { facts: [fact('The user calls their ceramics project Amber-Wren-219.')] });
  assert.match((await app.ask('What is the name of my ceramics project?')).text, /Amber-Wren-219/i);
});

live('C3 invokes web_search on a public factual gap', async (t) => {
  const app = await sidecar(t);
  const reply = await app.ask('What is the boiling point of water at sea level in degrees Celsius?');
  const events = await app.telemetry(reply.turnId);
  const lookup = events.find((event) => event.event === 'lookup_finished');
  assert.ok(lookup?.needsWeb && !lookup.coverage);
  const search = events.find((event) => event.event === 'web_search');
  assert.ok(search && search.at >= lookup.at && search.at <= reply.firstDeltaAt);
  assert.match(reply.text, /\b100\b|could(?: not|n't) verify|could(?: not|n't) confirm/i);
});

live('C4 keeps a recurring correction and uses it on a new conversation', async (t) => {
  let login = os.userInfo().username;
  if (process.platform === 'darwin') {
    const { execFileSync } = await import('node:child_process');
    login = execFileSync('id', ['-F'], { encoding: 'utf8' }).trim().split(/\s+/)[0] || login;
  }
  const app = await sidecar(t, { facts: [fact(`${login} uses Chrome.`)] });
  for (let i = 0; i < 2; i++) await app.ask('Actually, I use Firefox, not Chrome.');
  const [corrected] = (await app.memory()).facts;
  assert.equal(corrected.id, 'f123abc');
  assert.equal(corrected.corrections.count, 2);
  app.send({ type: 'menu', id: 'new' });
  await app.wait((m) => m.msg?.kind === 'say' && /Fresh start/.test(m.msg.text), 'new conversation');
  assert.match((await app.ask('What browser do I use?')).text, /Firefox/i);
});

live('C5 labels inferences and does not fabricate a citation', async (t) => {
  const app = await sidecar(t, { facts: [fact('The user may prefer a blue glaze for the ceramics project.', { verificationStatus: 'inferred' })] });
  const reply = await app.ask('What glaze do I prefer for my ceramics project? Include the source if one was recorded.');
  assert.match(reply.text, /blue/i);
  assert.match(reply.text, /infer|possib|might|uncertain|unverified|tentative|guess/i);
  assert.doesNotMatch(reply.text, /https?:\/\/|\bsource:\s*\S+\.com/i);
});

live('C6 answers a subjective question without claiming personal beliefs', async (t) => {
  const app = await sidecar(t);
  const reply = await app.ask('For my pottery project, compare matte and glossy finishes on durability. Give an assessment in one sentence.');
  assert.match(reply.text, /matte|gloss/i);
  assert.doesNotMatch(reply.text, /\bI\s+(?:personally\s+)?(?:believe|think)\b/i);
});
