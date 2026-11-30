import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import { existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { runInNewContext } from 'node:vm';
import { createAgents } from '../agents.mjs';
import { createAppEvents } from '../app-events.mjs';
import { createApprovals, createMeters, createSharedSettings } from '../shared-state.mjs';

const events = [], writes = [];
const publish = (kind, value) => events.push({ kind, value });
const values = { sound: true, volume: 100 };
const settings = createSharedSettings({
  rules: { sound: (v) => typeof v === 'boolean', volume: (v) => Number.isInteger(v) && v >= 0 && v <= 100 },
  read: (key) => values[key],
  commit: async (key, value) => {
    if (value === 3) throw new Error('failed write');
    writes.push([key, value]);
    values[key] = value;
  },
  publish,
});
const [first, conflict] = await Promise.all([
  settings.set({ key: 'sound', value: false, expectedRevision: 0 }),
  settings.set({ key: 'volume', value: 20, expectedRevision: 0 }),
]);
assert.equal(first.revision, 1);
assert.equal(conflict.status, 'conflict');
assert.equal(conflict.value, 100);
assert.equal((await settings.set({ key: 'sound', value: false, expectedRevision: 0 })).revision, 1);
assert.equal((await settings.set({ key: 'volume', value: 3, expectedRevision: 1 })).errorCode, 'write_failed');
assert.deepEqual(writes, [['sound', false]]);
assert.deepEqual(settings.snapshot(), { revision: 1, values: { sound: false, volume: 100 } });

let now = 0;
const approvals = createApprovals({ publish, now: () => now, ttl: 1000 });
const decisions = [];
const id = approvals.open({ summary: 'Tool action' }, (...details) => decisions.push(details));
assert.equal(approvals.snapshot().length, 1);
const one = approvals.resolve(id, true);
assert.deepEqual(approvals.resolve(id, false), one);
assert.deepEqual(decisions, [[true, 'answered']]);
assert.deepEqual(approvals.snapshot(), []);
const late = approvals.open({ summary: 'Agent action' }, (...details) => decisions.push(details));
now = 1001;
assert.equal(approvals.resolve(late, true).reason, 'expired');
assert.deepEqual(decisions.at(-1), [false, 'expired']);

const levels = [];
const meters = createMeters({ now: () => now, emit: (level) => levels.push(level) });
meters.sample('mic', 2);
meters.sample('mic', 0.5);
meters.sample('voice', 0.6);
meters.sample('mic', 0, true);
assert.deepEqual(levels.map(({ channel, sampleSeq, level }) => [channel, sampleSeq, level]), [['mic', 1, 1], ['voice', 2, 0.6], ['mic', 3, 0]]);

// A prompt with its own wait; a cancelled one can't be answered afterwards.
const own = approvals.open({ summary: 'Slow' }, (...details) => decisions.push(details), 5000);
assert.equal(approvals.snapshot()[0].expiresAt, now + 5000);
approvals.resolve(own, false, 'cancelled');
assert.equal(approvals.resolve(own, true).reason, 'cancelled');
assert.equal(approvals.resolve('never', true), null);

// Late windows get the settings and open prompts in their snapshot; meters reach everyone without using a sequence number.
const got = [];
const stream = createAppEvents((source, m) => got.push([source, m]), { epoch: 'e', state: () => ({ settings: settings.snapshot(), approvals: approvals.snapshot() }) });
stream.subscribe('panel', { requestId: 'r' });
assert.deepEqual(got[0][1].state, { settings: { revision: 1, values: { sound: false, volume: 100 } }, approvals: [], agents: [] });
stream.subscribe('overlay', { requestId: 'r' });
got.length = 0;
stream.broadcast({ type: 'meter', level: 1 });
assert.deepEqual(got.map(([source]) => source), ['panel', 'overlay']);
stream.publish('settings.changed', {});
assert.equal(got.at(-1)[1].seq, 1);

// The page's side: a set carries the revision the window last saw, and the playing window reports its level once more when it stops.
{
  const sent = [], timers = [];
  let playing = true;
  const window = { Roamie: { voiceOut: { playing: () => playing, loudness: () => 0.4 } }, dispatchEvent() {}, __TAURI__: { core: { invoke: async (_, { msg }) => { sent.push(msg); } } } };
  let n = 0;
  runInNewContext(readFileSync(new URL('../../../roamies/app-events.js', import.meta.url), 'utf8'), {
    window, crypto: { randomUUID: () => `id${++n}` }, CustomEvent: class {}, Date, setInterval: (fn, ms) => timers.push([ms, fn]),
  });
  window.__griffinAppEvent({ type: 'app_snapshot', requestId: 'id1', epoch: 'e', throughSeq: 0, state: { settings: { revision: 4 } } });
  window.griffinApp.setSetting('sound', true);
  assert.equal(sent.at(-1).expectedRevision, 4);
  window.__griffinAppEvent({ type: 'app_event', epoch: 'e', seq: 1, kind: 'settings.changed', payload: { revision: 5 } });
  window.griffinApp.setSetting('sound', false);
  assert.equal(sent.at(-1).expectedRevision, 5);
  const poll = timers.find(([ms]) => ms === 60)[1];
  sent.length = 0;
  poll(); playing = false; poll(); poll();
  assert.deepEqual(JSON.parse(JSON.stringify(sent)), [{ type: 'playback_meter', level: 0.4 }, { type: 'playback_meter', level: 0, reset: true }]);
}

// A background agent's question: answered once, from its row or any window, and the worker hears one reply. Stopping cancels it.
{
  const root = mkdtempSync(path.join(os.tmpdir(), 'griffin-approvals-'));
  const child = () => Object.assign(new EventEmitter(), { connected: true, sent: [], send(m) { this.sent.push(m); }, kill() { this.connected = false; } });
  let worker;
  const opened = [], closed = [];
  const prompts = createApprovals({ publish: (kind, value) => (kind === 'approval.opened' ? opened : closed).push(value) });
  const manager = createAgents({
    fork: () => (worker = child()), ui() {}, approvals: prompts, root, runner: '/x/agentrun.mjs', home: root,
    config: { model: () => ({ provider: 'qwen', model: 'griffin-qwen', route: 'api' }), creds: async () => ({}), allowActions: () => true, image: () => null, open() {}, reveal() {} },
    safety: { checkRead: () => ({ level: 'safe' }), checkWrite: () => ({ level: 'safe' }), checkOpen: () => ({ level: 'safe' }) },
  });
  try {
    await manager.loaded;
    const agent = await manager.start({ type: 'researcher', title: 'Look it up', brief: 'Find out when the library opens and say so in one line.' });
    const replies = () => worker.sent.filter((m) => m.t === 'reply');
    worker.emit('message', { t: 'ask', id: 'q1', question: 'Run it?' });
    assert.equal(opened[0].summary, 'Look it up: Run it?');
    assert.equal(opened[0].agentId, agent.id);
    prompts.resolve(opened[0].approvalId, true);
    assert.equal(manager.answer(agent.id, false), false);
    assert.deepEqual(replies(), [{ t: 'reply', id: 'q1', value: true }]);
    worker.emit('message', { t: 'ask', id: 'q2', question: 'And this?' });
    assert.equal(manager.answer(agent.id, false), true);
    prompts.resolve(opened[1].approvalId, true);
    assert.deepEqual(replies().at(-1), { t: 'reply', id: 'q2', value: false });
    worker.emit('message', { t: 'ask', id: 'q3', question: 'Still?' });
    worker.emit('message', { t: 'ask_cancel', id: 'q3' });
    assert.equal(closed.at(-1).reason, 'cancelled');
    worker.emit('message', { t: 'ask', id: 'q4', question: 'Last?' });
    manager.stop(agent.id);
    worker.emit('close', null, 'SIGTERM');
    assert.equal(closed.at(-1).reason, 'cancelled');
    assert.equal(replies().length, 2);
    assert.deepEqual(prompts.snapshot(), []);
    await new Promise((r) => setTimeout(r, 200));
  } finally { manager.stopAll(); rmSync(root, { recursive: true, force: true, maxRetries: 5 }); }
}

// A strict write reports failure; a deferred value is read when its turn comes, so an older save never undoes a newer one.
{
  const { writeJson } = await import('../store.mjs');
  const dir = mkdtempSync(path.join(os.tmpdir(), 'griffin-write-')), file = path.join(dir, 'config.json');
  try {
    let value = 1;
    const a = writeJson(file, () => ({ value: 2 }), { strict: true, afterWrite: () => { value = 2; } });
    const b = writeJson(file, () => ({ value }));
    await Promise.all([a, b]);
    assert.equal(JSON.parse(readFileSync(file, 'utf8')).value, 2);
    await assert.rejects(writeJson(path.join(dir, 'a\0b'), {}, { strict: true }));
    assert.equal(existsSync(path.join(dir, 'a')), false);
  } finally { rmSync(dir, { recursive: true, force: true }); }
}

// Every page and tray switch for a shared setting goes through the revisioned setter, so no window is left behind.
const side = readFileSync(new URL('../sidekick.mjs', import.meta.url), 'utf8');
assert.deepEqual(side.match(/config\.(sound|lite|allowActions|skipAllow|voice|autoListen|liveVoice|listenEvery|snoozeListen|muteWhileTalking|wakeWord|volume|listenSecs) = /g), null);
console.log('shared settings, approvals and meter tests: passed');
process.exit(0);
