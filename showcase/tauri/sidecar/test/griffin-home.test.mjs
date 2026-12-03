// Griffin Home (griffin-home.mjs): chats saved in the one session store, the Core's local model path, pinning by ID,
// local search, and separation from worker wipes and session pruning. Deterministic: mock models, never Ollama.
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { after, test } from 'node:test';
import { fileURLToPath, pathToFileURL } from 'node:url';

const tmp = fs.realpathSync.native(fs.mkdtempSync(path.join(os.tmpdir(), 'griffin-home-test-')));
process.env.ROAMIES_DATA_DIR = path.join(tmp, 'data');
const HOME_MODULE = new URL('../griffin-home.mjs', import.meta.url);
const { createHomeChats, snippetAround } = await import(HOME_MODULE);
const store = await import('../store.mjs');
const { createOllamaAdapter } = await import('../neuron-model.mjs');
after(async () => { await store.flushWrites(); fs.rmSync(tmp, { recursive: true, force: true }); });

const SESSIONS = path.join(store.DIR, 'sessions');
const sessionFiles = () => (fs.existsSync(SESSIONS) ? fs.readdirSync(SESSIONS).filter((n) => /^\d{8}-\d{6}-[a-z0-9]{6}\.json$/.test(n)) : []);
const onDisk = (id) => JSON.parse(fs.readFileSync(path.join(SESSIONS, `${id}.json`), 'utf8'));

function mockModel(answer = () => ({ text: 'Hello from Griffin.' })) {
  const calls = [];
  return { id: 'mock-local-model', label: 'MOCK', calls, async chat(req) { calls.push(req); return answer(req, calls.length); } };
}
function service(options = {}) {
  const sent = [];
  const home = createHomeChats({ send: (source, msg) => sent.push({ source, ...msg }), ...options });
  return { home, sent };
}

test('an empty New chat leaves nothing on disk; the first message creates and saves the chat before the model answers', async () => {
  const before = sessionFiles().length;
  const gate = Promise.withResolvers();
  let seenAtCall = null;
  const model = mockModel(async (req) => {
    seenAtCall = sessionFiles().map((n) => onDisk(n.slice(0, -5))).find((s) => s.surface === 'home' && s.title === 'Plan my week');
    await gate.promise;
    return { text: 'Here is a plan for your week.' };
  });
  const { home } = service({ model });
  // "New" is window-only state: nothing to save until a message is sent.
  assert.deepEqual(await home.list(), { chats: [], pinned: [] });
  assert.equal((await home.send({ text: '   ' })).errorCode, 'empty');
  assert.equal(sessionFiles().length, before, 'an empty New chat wrote nothing');

  const sent = await home.send({ text: 'Plan my week' });
  assert.equal(sent.created, true);
  assert.equal(sent.chat.pending, true);
  await new Promise((r) => setTimeout(r, 20));
  assert.ok(seenAtCall, 'the session was on disk when the model was asked');
  assert.deepEqual(seenAtCall.messages.map((m) => [m.role, m.content]), [['user', 'Plan my week']]);
  assert.equal(seenAtCall.id, sent.chatId);
  gate.resolve();
  const result = await sent.reply;
  assert.equal(result.ok, true);
  const saved = onDisk(sent.chatId);
  assert.equal(saved.surface, 'home');
  assert.equal(saved.pinned, false);
  assert.deepEqual(saved.messages.map((m) => [m.role, m.content]), [['user', 'Plan my week'], ['assistant', 'Here is a plan for your week.']]);
  // The model got the conversation as plain-text turns from the Core's local path.
  assert.equal(model.calls[0].json, false);
  assert.deepEqual(model.calls[0].messages, [{ role: 'user', content: 'Plan my week' }]);
  // A follow-up sends the history along.
  const next = await home.send({ chatId: sent.chatId, text: 'Add a gym day' });
  assert.equal(next.created, false);
  await next.reply;
  assert.equal(model.calls[1].messages.length, 3);
  assert.equal(onDisk(sent.chatId).messages.length, 4);
  // A Home chat is never resumed as the desktop chat.
  const latest = await store.loadLatestSession();
  assert.notEqual(latest?.id, sent.chatId);
});

test('a chat persists across a restart: a fresh process reading the same data dir lists it and reopens the same messages', async () => {
  const { home } = service({ model: mockModel(() => ({ text: 'Bananas are berries; strawberries are not.' })) });
  const sent = await home.send({ text: 'Tell me a fruit fact' });
  await sent.reply;
  await store.flushWrites();
  const here = (await home.get(sent.chatId)).chat.messages;
  const script = `
    const { createHomeChats } = await import(${JSON.stringify(pathToFileURL(fileURLToPath(HOME_MODULE)).href)});
    const home = createHomeChats({ model: { id: 'never', chat() { throw new Error('no model on reload'); } } });
    const list = await home.list();
    const got = await home.get(${JSON.stringify(sent.chatId)});
    console.log(JSON.stringify({ list, got }));`;
  const r = spawnSync(process.execPath, ['--input-type=module', '-e', script], { encoding: 'utf8', env: { ...process.env } });
  assert.equal(r.status, 0, r.stderr);
  const { list, got } = JSON.parse(r.stdout.trim().split('\n').pop());
  assert.ok(list.chats.some((c) => c.id === sent.chatId && c.title === 'Tell me a fruit fact'));
  assert.deepEqual(got.chat.messages, here);
  assert.deepEqual(got.chat.messages.map((m) => m.text), ['Tell me a fruit fact', 'Bananas are berries; strawberries are not.']);
});

test('a model error keeps the owner\'s saved message, saves no reply, reports the error, and retry answers the same message', async () => {
  // Ollama down: the real adapter with a fetch that can't connect.
  const down = createOllamaAdapter({ fetchImpl: async () => { throw new TypeError('fetch failed', { cause: { code: 'ECONNREFUSED' } }); } });
  const a = service({ model: down });
  const sent = await a.home.send({ text: 'Are you there?' });
  const result = await sent.reply;
  assert.deepEqual(result, { ok: false, errorCode: 'model_unreachable' });
  assert.deepEqual(onDisk(sent.chatId).messages.map((m) => [m.role, m.content]), [['user', 'Are you there?']]);
  const view = (await a.home.get(sent.chatId)).chat;
  assert.equal(view.error, 'model_unreachable');
  assert.equal(view.awaitingReply, true);
  assert.ok(a.sent.some((m) => m.type === 'griffin_home_event' && m.status === 'error' && m.errorCode === 'model_unreachable'));
  assert.ok(!a.sent.some((m) => m.status === 'replied'));
  // A new message waits until the unanswered one is retried.
  assert.equal((await a.home.send({ chatId: sent.chatId, text: 'Hello?' })).errorCode, 'awaiting_reply');

  // HTTP error from the local model.
  const http = createOllamaAdapter({ fetchImpl: async () => ({ ok: false, status: 500, json: async () => ({}) }) });
  const b = service({ model: http });
  const sentB = await b.home.send({ text: 'HTTP please' });
  assert.equal((await sentB.reply).errorCode, 'model_http');
  assert.equal(onDisk(sentB.chatId).messages.length, 1);

  // Timeout: the request is aborted and an answer that comes later is dropped.
  let late;
  const slow = mockModel((req) => new Promise((resolve) => { late = () => resolve({ text: 'too late' }); req.signal.addEventListener('abort', () => setTimeout(late, 5)); }));
  const c = service({ model: slow, timeoutMs: 30 });
  const sentC = await c.home.send({ text: 'Slow one' });
  assert.equal((await sentC.reply).errorCode, 'timeout');
  await new Promise((r) => setTimeout(r, 30));
  assert.equal(onDisk(sentC.chatId).messages.length, 1, 'the late answer was not saved');

  // Stop (abort) while the model is thinking.
  const hang = mockModel((req) => new Promise((_, reject) => req.signal.addEventListener('abort', () => reject(req.signal.reason))));
  const d = service({ model: hang });
  const sentD = await d.home.send({ text: 'Never mind' });
  assert.deepEqual(await d.home.stop({ chatId: sentD.chatId }), { stopped: true });
  assert.equal((await sentD.reply).errorCode, 'stopped');
  assert.deepEqual(onDisk(sentD.chatId).messages.map((m) => m.role), ['user']);

  // Retry with the model back answers the SAME saved message: no second copy of it.
  const e = service({ model: mockModel(() => ({ text: 'Yes, I am here.' })) });
  const again = await e.home.retry({ chatId: sent.chatId });
  assert.equal((await again.reply).ok, true);
  assert.deepEqual(onDisk(sent.chatId).messages.map((m) => [m.role, m.content]), [['user', 'Are you there?'], ['assistant', 'Yes, I am here.']]);
  assert.equal((await e.home.retry({ chatId: sent.chatId })).errorCode, 'nothing_to_answer');
});

test('pin and unpin by ID: Pinned is a shortcut to the same chat, never a copy; unpinning leaves it in Chats', async () => {
  const { home } = service({ model: mockModel(() => ({ text: 'Noted.' })) });
  const sent = await home.send({ text: 'Desktop layout ideas' });
  await sent.reply;
  const filesBefore = sessionFiles().length;
  const messagesBefore = JSON.stringify(onDisk(sent.chatId).messages);
  assert.deepEqual(await home.pin({ chatId: sent.chatId, pinned: true }), { chatId: sent.chatId, pinned: true });
  const listed = await home.list();
  assert.deepEqual(listed.pinned.map((c) => c.id), [sent.chatId]);
  assert.ok(listed.chats.some((c) => c.id === sent.chatId && c.pinned), 'still in Chats, marked pinned');
  assert.equal(sessionFiles().length, filesBefore, 'no copy was written');
  assert.equal(JSON.stringify(onDisk(sent.chatId).messages), messagesBefore);
  // Opening it from Pinned is opening the chat itself; a message added there is in the one chat.
  const more = await home.send({ chatId: listed.pinned[0].id, text: 'One more idea' });
  await more.reply;
  assert.equal(onDisk(sent.chatId).messages.length, 4);
  assert.equal(sessionFiles().length, filesBefore);

  await home.pin({ chatId: sent.chatId, pinned: false });
  const after = await home.list();
  assert.equal(after.pinned.length, 0);
  const row = after.chats.find((c) => c.id === sent.chatId);
  assert.ok(row && !row.pinned && row.messageCount === 4, 'unpinned chat is untouched in Chats');
  assert.equal((await home.pin({ chatId: '20990101-000000-zzzzzz', pinned: true })).errorCode, 'not_found');
  assert.equal((await home.pin({ chatId: sent.chatId, pinned: 'yes' })).errorCode, 'bad_request');
});

test('Home chats survive session pruning and a worker workspace wipe / emergency stop', { timeout: 60_000 }, async () => {
  const { home } = service({ model: mockModel(() => ({ text: 'Kept safe.' })) });
  const pinnedChat = await home.send({ text: 'Memory Vault plan' });
  await pinnedChat.reply;
  await home.pin({ chatId: pinnedChat.chatId, pinned: true });
  const plainChat = await home.send({ text: 'Local model setup' });
  await plainChat.reply;
  await store.flushWrites();
  const homeIds = (await home.list()).chats.map((c) => c.id);
  const snapshot = () => Object.fromEntries(homeIds.map((id) => [id, fs.readFileSync(path.join(SESSIONS, `${id}.json`), 'utf8')]));
  const before = snapshot();

  // Many newer desktop sessions, then prune to keep just one active session.
  for (let i = 0; i < 4; i++) {
    const s = store.newSession('mock', 'mock');
    s.id = `2099010${i}-000000-abc${i}de`;
    s.messages.push({ role: 'user', content: `desktop chat ${i}` });
    await store.saveSession(s);
  }
  const { failed } = await store.pruneSessions({ activeSessions: 1 });
  assert.deepEqual(failed, []);
  const desktopLeft = sessionFiles().filter((n) => onDisk(n.slice(0, -5)).surface !== 'home');
  assert.equal(desktopLeft.length, 1, 'pruning still archives desktop sessions');
  assert.deepEqual(snapshot(), before, 'every Home chat (pinned or not) is untouched by pruning');

  // A worker's sandbox wipe removes only its own workspace.
  const { cleanupSandbox, DEFAULT_SANDBOX_ROOT } = await import('../neuron-sandbox.mjs');
  const workspace = fs.mkdtempSync(path.join(tmp, 'ws-'));
  fs.writeFileSync(path.join(workspace, 'scratch.txt'), 'worker scratch');
  const wiped = cleanupSandbox({ helper: path.join(tmp, 'no-helper.exe'), name: 'griffin-neuron-0000000000000000', workspace, runtime: { dir: tmp }, recordsDir: path.join(tmp, 'records') });
  assert.equal(wiped.workspaceRemoved, true);
  assert.ok(!path.resolve(store.DIR).startsWith(path.resolve(DEFAULT_SANDBOX_ROOT)), 'Home chats are not under the sandbox root');

  // A real Workforce task stopped with the Core's emergency stop, in the same data dir.
  const { createTaskBridge } = await import('../griffin-task-bridge.mjs');
  const { createNeuronCore } = await import('../neuron-core.mjs');
  const fix = fileURLToPath(new URL('./fixtures/reasoning/', import.meta.url));
  const files = ['release-plan.md', 'on-call-roster.md'].map((f) => fs.realpathSync.native(path.join(fix, f)));
  const reached = Promise.withResolvers();
  const workerModel = {
    id: 'mock-model', label: 'MOCK', disclaimer: 'test double', demo: true, provider: 'mock',
    async available() { return { ok: true }; },
    chat(req) { reached.resolve(); return new Promise((_, reject) => req.signal?.addEventListener('abort', () => reject(new Error('aborted')))); },
  };
  const events = [];
  const bridge = createTaskBridge({
    send: (source, msg) => events.push(msg), model: workerModel, ttlMs: 60_000,
    makeCore: (o) => createNeuronCore(o), pickFiles: async () => ({ paths: files }),
  });
  await bridge.pick();
  assert.ok(bridge.approve(files).approved);
  assert.ok(bridge.submit('Who signs the Windows installer?').taskId);
  await Promise.race([reached.promise, bridge.taskDone()]);
  await bridge.stop();
  await bridge.taskDone();
  const { core, neuronId } = bridge.internals();
  await core.emergencyStop(neuronId);
  assert.deepEqual(snapshot(), before, 'a worker wipe and emergency stop left every Home chat byte-for-byte');
  const listed = await home.list();
  assert.deepEqual(listed.pinned.map((c) => c.id), [pinnedChat.chatId]);
  assert.ok(homeIds.every((id) => listed.chats.some((c) => c.id === id)));
});

test('search finds chats by title and message text with a snippet, with zero model or network calls', async () => {
  const model = mockModel(() => ({ text: 'The ferry to the island leaves at 7:40 from pier nine, so arrive early.' }));
  const { home } = service({ model });
  const sent = await home.send({ text: 'Weekend trip logistics' });
  await sent.reply;
  const callsBefore = model.calls.length;
  const realFetch = globalThis.fetch;
  let fetches = 0;
  globalThis.fetch = async () => { fetches++; throw new Error('search must not use the network'); };
  try {
    const byText = await home.search({ query: 'pier nine' });
    const hit = byText.results.find((r) => r.chatId === sent.chatId);
    assert.ok(hit, 'found by message text');
    assert.equal(hit.title, 'Weekend trip logistics');
    assert.equal(hit.field, 'message');
    assert.match(hit.snippet, /pier nine/);
    assert.ok(hit.snippet.length <= 142);
    const byTitle = await home.search({ query: 'LOGISTICS' });
    assert.equal(byTitle.results[0].chatId, sent.chatId);
    assert.deepEqual((await home.search({ query: 'zebra-unicorn' })).results, []);
    assert.deepEqual((await home.search({ query: '' })).results, []);
  } finally { globalThis.fetch = realFetch; }
  assert.equal(fetches, 0, 'no network call');
  assert.equal(model.calls.length, callsBefore, 'no model call');
  assert.equal(snippetAround(`${'a '.repeat(200)}needle${' b'.repeat(200)}`, 'needle').includes('needle'), true);
});

test('IPC: only the Griffin window can use Home, and results never carry the pending promise', async () => {
  const { home, sent } = service({ model: mockModel() });
  assert.equal(home.handle({ type: 'griffin_home_list', source: 'overlay', requestId: 'x1' }), true);
  assert.equal(home.handle({ type: 'other' }), false);
  home.handle({ type: 'griffin_home_send', source: 'griffin', requestId: 'x2', text: 'Hi via IPC' });
  await new Promise((r) => setTimeout(r, 50));
  await home.idle();
  assert.ok(!sent.some((m) => m.requestId === 'x1'), 'other windows get nothing');
  const result = sent.find((m) => m.requestId === 'x2');
  assert.ok(result.chatId && !('reply' in result));
  assert.ok(sent.some((m) => m.type === 'griffin_home_event' && m.status === 'replied' && m.chatId === result.chatId));
});
