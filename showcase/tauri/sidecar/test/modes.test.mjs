import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import { test } from 'node:test';
import { createModeControl, createModeOptions, defaultModeOptions, isMode, modeOf, toolsFor } from '../modes.mjs';
import { startSidecar } from './sidecar-harness.mjs';

test('a session without a mode is in chat mode', () => {
  for (const item of [undefined, null, {}, { mode: null }, { mode: 'WORK' }, { mode: 'admin' }, { mode: ['work'] }]) assert.equal(modeOf(item), 'chat');
  assert.equal(modeOf({ mode: 'work' }), 'work');
  assert.deepEqual(['chat', 'work', 'Work', '', null].map(isMode), [true, true, false, false, false]);
});

test('mode options come from config, and bad values keep the defaults', () => {
  assert.deepEqual(createModeOptions()('work'), defaultModeOptions.work);
  let config;
  const options = createModeOptions({ read: () => config });
  assert.equal(options('work').contextBudgetTokens, null);
  config = { work: { contextBudgetTokens: 90_000, toolAccess: ['read_file'], extractionDetail: 'detailed', other: 1 } };
  assert.deepEqual(options('work'), { contextBudgetTokens: 90_000, toolAccess: ['read_file'], extractionDetail: 'detailed' });
  assert.deepEqual(options('chat'), defaultModeOptions.chat);
  assert.deepEqual(options('nope'), defaultModeOptions.chat);
  config = { work: { contextBudgetTokens: -1, toolAccess: 'all', extractionDetail: 7 } };
  assert.deepEqual(options('work'), defaultModeOptions.work);
  const tools = [{ name: 'read_file' }, { name: 'run_command' }];
  assert.equal(toolsFor(tools, { toolAccess: null }), tools);
  assert.deepEqual(toolsFor(tools, { toolAccess: ['read_file', 'unknown'] }), [{ name: 'read_file' }]);
});

test('mode changes are validated, kept once, and announced', async () => {
  const current = { id: 'current' }, disk = { old: { id: 'old' } };
  const events = [], saved = [];
  let permitted = true;
  const modes = createModeControl({
    live: (id) => (id == null || id === 'current' ? current : undefined), stored: async (id) => disk[id] ?? null,
    save: async (session) => { saved.push(session.id); },
    update: async (id, change) => { if (!disk[id]) return false; change(disk[id]); return true; },
    allowed: () => permitted, publish: (kind, payload) => events.push({ kind, ...payload }), now: () => 5,
  });
  assert.deepEqual(await modes.get(), { sessionId: 'current', mode: 'chat' });
  assert.deepEqual(await modes.get('old'), { sessionId: 'old', mode: 'chat' });
  assert.equal(Object.hasOwn(disk.old, 'mode'), false); // reading rewrites nothing
  assert.deepEqual(await modes.get('gone'), { errorCode: 'not_found' });
  for (const mode of ['WORK', undefined, null, {}]) assert.deepEqual(await modes.set(null, mode), { errorCode: 'invalid_mode' });
  assert.deepEqual(await modes.set(null, 'work'), { sessionId: 'current', mode: 'work', from: 'chat' });
  assert.deepEqual(await modes.set('current', 'work'), { sessionId: 'current', mode: 'work', from: 'work' });
  assert.deepEqual(await modes.set('old', 'work'), { sessionId: 'old', mode: 'work', from: 'chat' });
  assert.deepEqual(await modes.set('gone', 'work'), { errorCode: 'not_found' });
  assert.deepEqual(saved, ['current']);
  assert.deepEqual(events, ['current', 'old'].map((sessionId) => ({ kind: 'mode.changed', sessionId, from: 'chat', to: 'work', at: 5 })));
  // Without the entitlement: no switching to work, a work session's turns run as chat, and it can still go back.
  permitted = false;
  assert.equal(modes.effective(current), 'chat');
  assert.deepEqual(await createModeControl({ live: () => current, allowed: (mode) => mode !== 'work', save: async () => {} }).set(null, 'work'), { errorCode: 'not_entitled' });
  permitted = true;
  assert.equal(modes.effective(current), 'work');
  // A write that fails announces nothing.
  const failing = createModeControl({ live: () => undefined, update: async () => { throw new Error('disk full'); }, publish: (kind) => events.push(kind) });
  await assert.rejects(failing.set('old', 'chat'));
  assert.equal(events.length, 2);
});

test('mode IPC: legacy sessions read as chat, changes persist and turns carry their mode', { timeout: 60_000 }, async (t) => {
  const id = '20260101-100000-abcdef', archived = '20250101-100000-abcdef';
  const legacy = { version: 1, id, startedAt: 1, lastActiveAt: 2, provider: 'qwen', model: 'mock', messages: [{ role: 'user', content: 'An older chat.' }] };
  const app = await startSidecar(t, { files: {
    [`sessions/${id}.json`]: legacy,
    [`sessions/archive/${archived}/${archived}.json`]: { ...legacy, id: archived },
  } });
  await app.request('app_subscribe');
  const file = path.join(app.data, 'sessions', `${id}.json`);
  assert.equal((await app.request('session_mode_get', { sessionId: id })).mode, 'chat');
  assert.equal((await app.request('session_mode_get')).sessionId, id);
  assert.deepEqual(JSON.parse(await fs.readFile(file, 'utf8')), legacy); // not rewritten
  assert.equal((await app.request('session_mode_set', { sessionId: id, mode: 'boss' })).errorCode, 'invalid_mode');
  for (const sessionId of ['../../settings', '20200101-100000-abcdef']) {
    assert.equal((await app.request('session_mode_set', { sessionId, mode: 'work' })).errorCode, 'not_found');
  }
  assert.equal((await app.request('session_mode_set', { sessionId: archived, mode: 'work' })).from, 'chat');
  assert.equal(JSON.parse(await fs.readFile(path.join(app.data, 'sessions', 'archive', archived, `${archived}.json`), 'utf8')).mode, 'work');

  const set = await app.request('session_mode_set', { mode: 'work' });
  assert.deepEqual([set.sessionId, set.from, set.mode], [id, 'chat', 'work']);
  const event = await app.receive((e) => e.kind === 'mode.changed' && e.payload.sessionId === id, 'mode.changed');
  assert.deepEqual({ ...event.payload, at: 0 }, { sessionId: id, from: 'chat', to: 'work', at: 0 });
  assert.ok(Number.isSafeInteger(event.payload.at));
  const turnId = await app.turn('Remember that I drink green tea.');
  assert.equal(app.messages.find((e) => e.kind === 'turn.started' && e.turnId === turnId).payload.mode, 'work');
  const asked = await app.until(async () => JSON.parse(await fs.readFile(file, 'utf8')).messages.find((m) => m.griffinTurnId === turnId), 'the saved turn');
  assert.equal(asked.griffinMode, 'work');
  // Back to chat: later turns of the same conversation are kept too, each with the mode it ran in.
  await app.request('session_mode_set', { mode: 'chat' });
  const nextId = await app.turn('Hello there, my friend.');
  const turns = await app.until(async () => {
    const asks = JSON.parse(await fs.readFile(file, 'utf8')).messages.filter((m) => m.griffinTurnId);
    return asks.length === 2 && asks;
  }, 'the next saved turn');
  assert.deepEqual(turns.map((m) => [m.griffinTurnId, m.griffinMode]), [[turnId, 'work'], [nextId, 'chat']]);
  for (const [id, mode] of [[turnId, 'work'], [nextId, 'chat']]) assert.equal((await app.request('chat_node_get', { nodeId: id }, 'chat_node_result')).node.mode, mode);
  await app.request('session_mode_set', { mode: 'work' });
  await app.restart();
  assert.equal((await app.request('session_mode_get', { sessionId: id })).mode, 'work');
});
