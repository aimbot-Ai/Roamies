import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import { createServer } from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { startSidecar } from './sidecar-harness.mjs';

const initial = { version: 1, commitments: [], facts: [{ id: 'fbrowser', text: 'I use Chrome.', createdAt: 1 }] };

test('the current turn gets the correction while storage and recall keep the old value', { timeout: 60_000 }, async (t) => {
  const bodies = [];
  const server = createServer(async (req, res) => {
    let body = '';
    for await (const chunk of req) body += chunk;
    bodies.push(JSON.parse(body));
    res.writeHead(200, { 'content-type': 'text/event-stream' });
    for (const [delta, finish_reason] of [[{ role: 'assistant', content: 'Understood.' }, null], [{}, 'stop']]) {
      res.write(`data: ${JSON.stringify({ id: 'fixture', object: 'chat.completion.chunk', created: 1,
        model: 'fixture', choices: [{ index: 0, delta, finish_reason }] })}\n\n`);
    }
    res.end('data: [DONE]\n\n');
  });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  t.after(() => { server.closeAllConnections(); server.close(); });
  const app = await startSidecar(t, {
    files: { 'memory.json': initial, 'owner.json': { version: 1, accountId: 'mike', ownerIds: ['mike'] } },
    env: { GRIFFIN_MODEL_MODE: 'live', GRIFFIN_QWEN_BASE_URL: `http://127.0.0.1:${server.address().port}/v1`,
      GRIFFIN_QWEN_MODEL: 'fixture', GRIFFIN_QWEN_API_KEY: '' },
  });
  const file = path.join(app.data, 'memory.json');
  const before = await fs.readFile(file);
  await app.request('app_subscribe');
  assert.equal((await app.request('entitlements_get')).entitlements.tier, 'owner');
  await app.turn('Actually, I use Firefox, not Chrome.');
  assert.match(JSON.stringify(bodies.at(-1).messages), /Unconfirmed conversation corrections.* uses Firefox/);
  assert.deepEqual(await fs.readFile(file), before);
  const bubble = await app.receive((event) => event.type === 'native_ask' && /Proposed change:/.test(event.prompt), 'native approval');
  assert.deepEqual(bubble.choices, ['Accept', 'Deny']);
  const { items } = await app.request('neural_search', { search: { query: 'Chrome', type: 'fact' } });
  assert.match(items[0].snippet, /Chrome/);
  const list = () => app.request('memory_authorization_list');
  const [{ id }] = (await list()).requests;
  await app.turn('Actually, I use Firefox, not Chrome.');
  assert.deepEqual((await list()).requests.map((request) => request.id), [id]);
  assert.ok(app.messages.some((event) => event.kind === 'memory.authorization.requested' && event.payload.id === id));
  assert.ok(app.messages.some((event) => event.type === 'app_activity' && event.regionId === 'central_core' &&
    event.capability === 'permission' && event.source === 'backend'));
  await app.turn('I accept');
  assert.deepEqual(await fs.readFile(file), before);
  assert.match(JSON.stringify(bodies.at(-1).messages), /Unconfirmed conversation corrections.* uses Firefox/);
  assert.equal((await app.request('memory_authorization_resolve', { id: 'forged-id', decision: 'accept' })).errorCode, 'not_pending');
  await app.until(async () => (await fs.readdir(path.join(app.data, 'sessions'))).some((item) => item.endsWith('.json')), 'session save');
  await app.restart();
  assert.equal((await list()).requests[0].id, id);
  const snapshot = await app.request('app_subscribe');
  const approval = snapshot.state.approvals.find(({ approvalId }) => approvalId === `memory:${id}`);
  assert.ok(approval);
  assert.equal((await app.request('approval_resolve', { approvalId: approval.approvalId, decision: 'deny' })).decision, 'deny');
  assert.equal((await app.request('approval_resolve', { approvalId: approval.approvalId, decision: 'allow' })).errorCode, 'not_pending');
  assert.equal((await app.request('memory_authorization_resolve', { id, decision: 'accept' })).errorCode, 'not_pending');
  assert.deepEqual(await fs.readFile(file), before);
  await app.turn('Actually, I use Brave, not Firefox.');
  const nextBubble = await app.receive((event) => event.type === 'native_ask' && /uses Brave/.test(event.prompt), 'new native approval');
  app.send({ type: 'answer', id: nextBubble.id, text: 'yes' });
  await app.receive((event) => event.kind === 'memory.authorization.resolved' && event.payload.decision === 'accept', 'native accept');
  assert.match(JSON.parse(await fs.readFile(file, 'utf8')).facts[0].text, /uses Brave/);
  assert.equal((await app.request('memory_delete', { memoryId: 'fbrowser', origin: 'model' })).changed, true);
  const saved = JSON.parse(await fs.readFile(file, 'utf8'));
  assert.deepEqual(saved.facts, []);
  assert.equal(saved.memoryHistory.at(-1).origin, 'user');
  assert.deepEqual((await list()).requests, []);
});

test('tool, autonomous and supersession proposals preserve protected memory until one decision wins', async (t) => {
  const scratch = await fs.mkdtemp(path.join(os.tmpdir(), 'griffin-auth-'));
  t.after(() => fs.rm(scratch, { recursive: true, force: true }));
  const oldData = process.env.ROAMIES_DATA_DIR;
  process.env.ROAMIES_DATA_DIR = scratch;
  t.after(() => { if (oldData === undefined) delete process.env.ROAMIES_DATA_DIR; else process.env.ROAMIES_DATA_DIR = oldData; });
  const store = await import('../store.mjs');
  const { createTools } = await import('../tools.mjs');
  const point = await store.capturePinpoint({ text: 'Remember that I prefer mint tea.' });
  const { factId } = point.sources[0];
  const file = path.join(store.DIR, 'memory.json');
  const before = await fs.readFile(file);
  const forget = createTools({}).tools.find(({ name }) => name === 'forget_fact');
  const forged = { id: factId, origin: 'user', authorizationToken: 'forged', decision: 'accept' };
  assert.match(await forget.execute(forged), /Deletion requested/);
  await forget.execute(forged);
  const deletion = (await store.listMemoryAuthorizations())[0];
  assert.equal(deletion.origin, 'tool');
  assert.equal((await store.listMemoryAuthorizations()).length, 1);
  const update = await store.correctFact(factId, 'I prefer green tea.', forged);
  assert.equal(update.origin, 'autonomous');
  const supersede = await store.addFact('I prefer black tea.', { relationships: [{ type: 'supersedes', id: factId }], origin: 'user' });
  assert.equal(supersede.memoryId, factId);
  assert.equal(store.listFacts().length, 1);
  assert.deepEqual(await store.operationalMemory.create({ kind: 'workflow', code: 'index_rebuild', group: 'runtime', factId }),
    { errorCode: 'protected_content' });
  assert.deepEqual(await fs.readFile(file), before);
  const resolved = await Promise.all([store.resolveMemoryAuthorization(update.id, 'accept'),
    store.resolveMemoryAuthorization(update.id, 'deny')]);
  assert.equal(resolved[0].decision, 'accept');
  assert.equal(resolved[1].errorCode, 'not_pending');
  assert.equal(store.listPinpoints()[0].content, 'I prefer green tea.');
  assert.equal(store.listFacts()[0].corrections.history[0].previousText, 'I prefer mint tea.');
  await store.searchMemory({ query: 'green tea' });
  const actualDeletion = await store.forgetFact(factId);
  assert.equal((await store.resolveMemoryAuthorization(actualDeletion.id, 'accept')).decision, 'accept');
  assert.deepEqual(store.listPinpoints(), []);
  assert.deepEqual(store.listPinpointRelationships(), []);
  assert.deepEqual((await store.searchMemory({ query: 'green tea' })).items, []);
  const { memoryHistory } = JSON.parse(await fs.readFile(file, 'utf8'));
  assert.deepEqual(memoryHistory.map(({ action, previous }) => [action, previous.text]),
    [['update', 'I prefer mint tea.'], ['delete', 'I prefer green tea.']]);

  const operational = await store.operationalMemory.create({ kind: 'problem', code: 'index_unavailable', group: 'runtime' });
  assert.equal(operational.owner, 'griffin');
  assert.equal((await store.operationalMemory.reorganize(operational.id, 'learning')).group, 'learning');
  assert.equal((await store.operationalMemory.update(operational.id, { code: 'write_failed' })).code, 'write_failed');
  const replacement = await store.operationalMemory.replace(operational.id, { kind: 'fix', code: 'index_rebuilt', group: 'recovery' });
  assert.equal(replacement.id, operational.id);
  assert.equal(replacement.group, 'recovery');
  assert.deepEqual(await store.operationalMemory.list(), [replacement]);
  assert.deepEqual(await store.operationalMemory.delete(operational.id), { deleted: true });
});

test('expiry records a denial and never rewrites the memory file', { timeout: 60_000 }, async (t) => {
  const app = await startSidecar(t, { files: { 'memory.json': initial },
    env: { GRIFFIN_MEMORY_AUTH_TTL_MS: '500' } });
  const file = path.join(app.data, 'memory.json');
  const before = await fs.readFile(file);
  await app.request('app_subscribe');
  await app.turn('Actually, I use Firefox, not Chrome.');
  const request = await app.receive((event) => event.kind === 'memory.authorization.requested', 'pending correction');
  const { payload } = await app.receive((event) => event.kind === 'memory.authorization.resolved', 'expiry');
  assert.equal(payload.decision, 'deny');
  assert.equal(payload.resolution, 'expired');
  assert.equal((await app.request('memory_authorization_resolve', { id: request.payload.id, decision: 'accept' })).errorCode, 'not_pending');
  assert.deepEqual(await fs.readFile(file), before);
});

test('sync changes and pinpoint rewrites create proposals without changing existing records', async (t) => {
  const scratch = await fs.mkdtemp(path.join(os.tmpdir(), 'griffin-auth-sync-'));
  const oldData = process.env.ROAMIES_DATA_DIR;
  process.env.ROAMIES_DATA_DIR = scratch;
  t.after(async () => {
    if (oldData === undefined) delete process.env.ROAMIES_DATA_DIR;
    else process.env.ROAMIES_DATA_DIR = oldData;
    await fs.rm(scratch, { recursive: true, force: true });
  });
  const store = await import('../store.mjs?sync-authorization');
  const fact = await store.addFact('I prefer red paint.');
  const source = { sessionId: '20261130-000000-abcdef', nodeId: 'turn-1' };
  const point = await store.capturePinpoint({ text: 'We decided to use red paint.', source });
  const file = path.join(store.DIR, 'memory.json');
  const before = await fs.readFile(file);
  const snap = store.syncSnapshot();
  assert.equal(await store.applySynced({ ...snap, facts: [{ ...snap.facts[0], text: 'I prefer blue paint.' }] }, snap.basis), true);
  await store.capturePinpoint({ text: 'We decided to use blue paint.', source });
  await store.capturePinpoint({ text: 'We decided to use blue paint.', source });
  const requests = await store.listMemoryAuthorizations();
  assert.deepEqual(requests.map(({ memoryId, action }) => [memoryId, action]), [[fact.id, 'update'], [point.id, 'update']]);
  assert.deepEqual(await fs.readFile(file), before);
  assert.equal((await store.resolveMemoryAuthorization(requests[1].id, 'accept')).decision, 'accept');
  assert.equal(store.listPinpoints()[0].content, 'use blue paint.');
  assert.equal(store.listFacts()[0].text, 'I prefer red paint.');
});
