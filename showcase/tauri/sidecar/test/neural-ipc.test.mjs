import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { createInterface } from 'node:readline';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';

test('mock sidecar emits activity and serves and deletes positioned search results', { timeout: 30000 }, async (t) => {
  const home = await fs.mkdtemp(path.join(os.tmpdir(), 'neural-ipc-'));
  const data = path.join(home, 'Roamies', 'Data');
  await fs.mkdir(data, { recursive: true });
  await fs.writeFile(path.join(data, 'settings.json'), JSON.stringify({ onboarded: true, setupVersion: 2, voice: false, sound: false }));
  const child = spawn(process.execPath, [fileURLToPath(new URL('../sidekick.mjs', import.meta.url))], {
    env: { ...process.env, HOME: home, USERPROFILE: home, ROAMIES_DATA_DIR: home, GRIFFIN_MODEL_MODE: 'mock' },
    stdio: ['pipe', 'pipe', 'pipe'],
  });
  const closed = once(child, 'close');
  t.after(async () => {
    if (child.exitCode == null && child.signalCode == null) child.kill();
    await closed;
    await fs.rm(home, { recursive: true, force: true });
  });
  child.stdin.on('error', () => {});
  let stderr = '';
  child.stderr.setEncoding('utf8').on('data', (chunk) => { stderr = (stderr + chunk).slice(-1000); });
  const messages = [];
  createInterface({ input: child.stdout }).on('line', (line) => {
    try {
      const event = JSON.parse(line);
      if (event.type === 'app_message') messages.push(event.msg);
    } catch { /* ignore unrelated output */ }
  });
  const send = (message) => child.stdin.write(JSON.stringify({ source: 'test-window', ...message }) + '\n');
  async function receive(predicate, label) {
    const deadline = Date.now() + 8000;
    while (Date.now() < deadline) {
      const message = messages.find(predicate);
      if (message) return message;
      assert.equal(child.exitCode, null, stderr);
      await new Promise((resolve) => setTimeout(resolve, 20));
    }
    assert.fail(`Timed out waiting for ${label} (${stderr})`);
  }
  async function request(type, requestId, fields = {}) {
    send({ type, requestId, ...fields });
    return receive((event) => event.type === (type === 'app_subscribe' ? 'app_snapshot' : `${type}_result`) &&
      event.requestId === requestId, requestId);
  }

  await request('app_subscribe', 'subscribe');
  const accepted = await request('turn_submit', 'turn', { text: 'Remember that I drink green tea.' });
  assert.equal(accepted.status, 'accepted');
  await receive((event) => event.kind === 'turn.finished' && event.turnId === accepted.turnId, 'turn completion');
  const search = { query: 'green tea', type: 'pinpoint', regionId: 'temporal_lobe' };
  const { items } = await request('neural_search', 'search', { search });
  assert.equal(items.length, 1);
  const [point] = items;
  assert.ok(Object.values(point.anchor).every(Number.isFinite));
  assert.ok(messages.some((event) => event.capability === 'memory_write' && event.pinpointIds?.includes(point.id)));
  assert.ok(messages.some((event) => event.capability === 'memory_retrieval' && event.pinpointIds?.includes(point.id)));
  assert.deepEqual(messages.filter((event) => event.capability === 'thinking' && event.turnId === accepted.turnId &&
    event.phase !== 'progress').map(({ phase }) => phase), ['start', 'end']);
  const deleted = await request('chat_session_delete', 'delete', { sessionId: point.sources[0].sessionId });
  assert.equal(deleted.deleted, true);
  assert.deepEqual((await request('neural_search', 'search-after-delete', { search })).items, []);
});
