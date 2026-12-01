import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { createChatMemory, loadChatSessions } from '../chat-memory.mjs';

const message = (role, content, extra) => ({ role, content, ...extra });
const user = (text, extra) => message('user', text, extra);
const reply = (text) => message('assistant', text);
const repeated = [user('Search the design notes'), reply('The notes are stored locally')];
let sessions = [
  {
    id: 'legacy', startedAt: 1, lastActiveAt: 8,
    folded: repeated.map((entry) => ({ ...entry, at: 1000 })),
    messages: [...repeated, ...repeated, user('Further notes', { griffinTurnId: 'new', griffinAt: 20 }),
      message('tool', 'private raw arguments'), reply('Public answer')],
  },
  { id: 'intro', kind: 'intro', startedAt: 24, messages: [user('Notes from setup')] },
];
const memory = createChatMemory(() => sessions, { activeNodes: 1 });
assert.deepEqual(await memory.search({ query: '' }), { items: [] });
const { items } = await memory.search({ query: 'notes' });
assert.equal(items.length, 3);
assert.equal(new Set(items.map(({ id }) => id)).size, 3);
assert.equal(items[0].id, 'new');
assert.equal(items[0].dateSource, 'turn');
assert.equal(items.find((item) => item.archivedAt).startedAt, 1);
assert.deepEqual((await memory.get('new')).turns, [{ role: 'user', text: 'Further notes' }, { role: 'assistant', text: 'Public answer' }]);
assert.equal((await memory.search({ query: 'notes', from: 10, to: 25 })).items.length, 1);
const coldId = (await memory.get('new')).connections[0].nodeId;
assert.ok((await memory.get(coldId)).connections.some(({ nodeId }) => nodeId === 'new'));
const allIds = items.map(({ id }) => id);
memory.invalidate();
assert.deepEqual((await memory.search({ query: 'notes' })).items.map(({ id }) => id), allIds);

sessions = [{ id: 'newer', startedAt: 35, lastActiveAt: 36, messages: Array.from({ length: 22 }, (_, i) => user(`Design request ${i}`)) }];
memory.invalidate();
assert.equal(await memory.get('new'), null);
const page = await memory.search({ query: 'design' });
assert.equal(page.items.length, 20);
assert.equal((await memory.search({ query: 'design', cursor: page.nextCursor })).items.length, 2);
memory.invalidate();
assert.equal((await memory.search({ query: 'design', cursor: page.nextCursor })).errorCode, 'stale_cursor');

// What the app adds around their words (time stamp, notes, screenshot marker) isn't part of a node; system turns aren't nodes.
sessions = [{ id: 'notes', startedAt: 1, lastActiveAt: 2, messages: [
  user('[Mon, 30 Nov 2026] Plan the trip\n(They asked for an agent: call send_agent.)', { griffinTurnId: 't', griffinAt: 5, griffinChars: 'Plan the trip'.length }),
  user([{ type: 'text', text: '[Mon] Look at this' }, { type: 'text', text: '[A screenshot was here and you did see it]' }, { type: 'text', text: 'secret file', attachment: true }]),
  user('[Mon] (System, not Mike: news about the trip)'), reply('hidden'),
] }];
memory.invalidate();
assert.equal((await memory.get('t')).title, 'Plan the trip');
assert.deepEqual((await memory.search({ query: 'trip' })).items.map(({ id }) => id), ['t']);
assert.equal((await memory.search({ query: 'look' })).items[0].title, 'Look at this');
for (const query of ['send_agent', 'screenshot', 'secret']) assert.equal((await memory.search({ query })).items.length, 0);
const [a] = (await memory.search({ query: 'trip' })).items;
assert.equal(a.connections[0].type, 'same_conversation');

// From disk: sessions and archives are read, damaged or foreign files are skipped, and edges never dangle.
const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'griffin-memory-'));
try {
  assert.deepEqual(await loadChatSessions(dir), []);
  const at = path.join(dir, 'sessions'), id = '20261130-180000-abcdef';
  await fs.mkdir(at);
  await fs.writeFile(path.join(at, `${id}.json`), JSON.stringify({ version: 1, id, startedAt: 1, lastActiveAt: 2, messages: [user('Disk question'), reply('Disk answer')] }));
  await fs.writeFile(path.join(at, `${id}.folded.jsonl`), `${JSON.stringify({ at: 9, ...user('Archived question') })}\n{"role":"user","cont`);
  await fs.writeFile(path.join(at, '20261130-180000-broken.json'), '{');
  await fs.writeFile(path.join(at, 'notes.json'), JSON.stringify({ version: 1, id: 'notes', messages: [user('Foreign question')] }));
  const disk = createChatMemory(() => loadChatSessions(dir));
  assert.deepEqual((await disk.search({ query: 'question' })).items.map(({ title }) => title).sort(), ['Archived question', 'Disk question']);
  // Deleting a session takes its nodes and edges with it, once the store says so.
  await fs.unlink(path.join(at, `${id}.json`));
  disk.invalidate();
  assert.equal((await disk.search({ query: 'question' })).items.length, 0);
} finally { await fs.rm(dir, { recursive: true, force: true }); }

// The store tells the index after a durable write, and not for one that failed.
const store = await import('../store.mjs');
let changes = 0;
const off = store.onSessionChange(() => { changes++; });
const saved = { ...store.newSession('qwen', 'griffin-qwen'), messages: repeated };
await store.saveSession(saved);
assert.equal(changes, 1);
await store.archiveFolded(saved.id, repeated);
assert.equal(changes, 2);
await store.saveSession({ ...saved, id: 'missing\0name' });
assert.equal(changes, 2);
off();
await store.saveSession(saved);
assert.equal(changes, 2);
assert.equal((await loadChatSessions(store.DIR))[0].folded.length, 2);
const newer = { ...saved, id: '29991231-235959-abcdef', messages: [user('Store latest design notes')] };
await store.saveSession(newer);
const archived = createChatMemory(null, { dataDir: store.DIR, activeNodes: 1 });
const invalidate = store.onSessionChange(archived.update);
const before = (await archived.search({ query: 'design notes' })).items.find((row) => row.contextRefs[0].id === saved.id);
const latest = (await archived.search({ query: 'store latest' })).items[0];
assert.ok(latest.connections.some(({ type, nodeId }) => type === 'shared_topic' && nodeId === before.id));
await store.pruneSessions({ activeSessions: 1 });
assert.equal((await store.loadLatestSession()).id, newer.id);
assert.equal((await archived.search({ query: 'design notes' })).items.find((row) => row.contextRefs[0].id === saved.id).id, before.id);
assert.equal((await archived.get(before.id)).turns[0].text, repeated[0].content);
const archive = path.join(store.DIR, 'sessions', 'archive');
const [backup] = await fs.readdir(archive);
assert.equal((await fs.readdir(path.join(archive, backup))).length, 2);
await store.saveSession({ ...saved, messages: [user('Second copy')] });
process.env.GRIFFIN_ACTIVE_SESSIONS = '1';
await store.pruneSessions();
delete process.env.GRIFFIN_ACTIVE_SESSIONS;
assert.deepEqual(await fs.readdir(archive), [saved.id]);
const reopened = () => createChatMemory(null, { dataDir: store.DIR });
assert.equal((await reopened().search({ query: 'second copy' })).items.length, 1);
const latestShard = path.join(store.DIR, 'chat-search-v1', `${newer.id}.json`);
const unchanged = (await fs.stat(latestShard)).mtimeMs;
const blocked = { ...saved, id: '19991231-235959-abcdef', messages: [user('Archive failure fixture')] };
await store.saveSession(blocked);
await fs.writeFile(path.join(archive, blocked.id), 'simulated archive collision');
const failures = [];
assert.deepEqual(await store.pruneSessions({ activeSessions: 1, onError: (error) => failures.push(error.code) }), { failed: [blocked.id] });
assert.deepEqual(failures, ['EEXIST']);
assert.equal((await archived.search({ query: 'archive failure fixture' })).items.length, 1);
assert.equal((await fs.stat(latestShard)).mtimeMs, unchanged);
await fs.unlink(path.join(archive, blocked.id));
await store.deleteSession(blocked.id);
const shard = path.join(store.DIR, 'chat-search-v1', `${saved.id}.json`);
await fs.writeFile(shard, '{broken');
assert.equal((await reopened().search({ query: 'second copy' })).items.length, 1);
assert.equal(JSON.parse(await fs.readFile(shard, 'utf8')).version, 1);
const cold = reopened();
const coldNode = (await cold.search({ query: 'second copy' })).items[0];
await fs.writeFile(shard, '{broken while running');
assert.equal((await cold.get(coldNode.id)).turns[0].text, 'Second copy');
assert.equal(JSON.parse(await fs.readFile(shard, 'utf8')).version, 1);
assert.equal((await archived.search({ query: 'second copy' })).items.length, 1);
await store.saveSession(saved);
const nodeIds = await archived.conversationNodeIds(saved.id);
const fact = await store.addFact('A linked fact', {
  relationships: [{ type: 'mentioned_in', targetType: 'node', targetId: nodeIds[0] }],
});
assert.equal(fact.relationships.length, 1);
await store.deleteSession(saved.id, { nodeIds });
assert.deepEqual(store.listFacts().find(({ id }) => id === fact.id).relationships, []);
await store.saveSession(saved); // A delayed writer cannot restore an explicitly deleted session.
assert.equal(await archived.get(before.id), null);
assert.deepEqual((await archived.get(latest.id)).connections, []);
assert.equal((await archived.search({ query: 'second copy' })).items.length, 0);
assert.deepEqual(await fs.readdir(archive), []);
await assert.rejects(fs.stat(shard), { code: 'ENOENT' });
invalidate();
console.log('chat memory tests: passed');
