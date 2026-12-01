// A mock-mode sidecar in its own scratch home, driven over stdin/stdout the way the shell drives it.
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { createInterface } from 'node:readline';
import { fileURLToPath } from 'node:url';

export async function startSidecar(t, { settings = {}, files = {}, env = {} } = {}) {
  const home = await fs.mkdtemp(path.join(os.tmpdir(), 'griffin-ipc-'));
  const data = path.join(home, 'Roamies', 'Data');
  await fs.mkdir(data, { recursive: true });
  await fs.writeFile(path.join(data, 'settings.json'), JSON.stringify({ onboarded: true, setupVersion: 2, voice: false, sound: false, ...settings }));
  for (const [name, content] of Object.entries(files)) {
    await fs.mkdir(path.dirname(path.join(data, name)), { recursive: true });
    await fs.writeFile(path.join(data, name), typeof content === 'string' ? content : JSON.stringify(content));
  }
  const messages = [], children = new Set();
  let child, stderr = '', requests = 0;

  function launch() {
    const own = spawn(process.execPath, [fileURLToPath(new URL('../sidekick.mjs', import.meta.url))], {
      env: { ...process.env, HOME: home, USERPROFILE: home, ROAMIES_DATA_DIR: home, GRIFFIN_MODEL_MODE: 'mock', GRIFFIN_OWNER_FILE: '', GRIFFIN_SIMULATE_TIER: '', ...env },
      stdio: ['pipe', 'pipe', 'pipe'],
    });
    const closed = once(own, 'close');
    children.add({ own, closed });
    own.stdin.on('error', () => {});
    own.stderr.setEncoding('utf8').on('data', (chunk) => { stderr = (stderr + chunk).slice(-1000); });
    createInterface({ input: own.stdout }).on('line', (line) => {
      try {
        const event = JSON.parse(line);
        if (event.type === 'app_message') messages.push(event.msg);
        if (event.type === 'ui' && event.msg.kind === 'ask') messages.push({ type: 'native_ask', ...event.msg });
      } catch { /* ignore unrelated output */ }
    });
    child = own;
    return closed;
  }
  async function stop() {
    for (const { own, closed } of children) {
      if (own.exitCode == null && own.signalCode == null) own.kill();
      await closed;
    }
    children.clear();
  }
  t.after(async () => {
    await stop();
    await fs.rm(home, { recursive: true, force: true });
  });
  launch();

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
  async function request(type, fields = {}, result = type === 'app_subscribe' ? 'app_snapshot' : `${type}_result`) {
    const requestId = `r${++requests}`;
    send({ type, requestId, ...fields });
    return receive((event) => event.type === result && event.requestId === requestId, `${type} ${requestId}`);
  }
  /** The value of check() once it's truthy: for what lands just after its event, like a session's save. */
  async function until(check, label) {
    const deadline = Date.now() + 8000;
    while (Date.now() < deadline) {
      const value = await check();
      if (value) return value;
      await new Promise((resolve) => setTimeout(resolve, 20));
    }
    assert.fail(`Timed out waiting for ${label} (${stderr})`);
  }
  async function turn(text) {
    const accepted = await request('turn_submit', { text });
    assert.equal(accepted.status, 'accepted', JSON.stringify(accepted));
    await receive((event) => event.kind === 'turn.finished' && event.turnId === accepted.turnId, 'turn completion');
    return accepted.turnId;
  }
  /** A new process over the same files. */
  async function restart() {
    await stop();
    messages.length = 0;
    launch();
  }
  return { data, home, messages, send, receive, request, until, turn, restart };
}
