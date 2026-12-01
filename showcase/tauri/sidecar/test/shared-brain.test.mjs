import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import { test } from 'node:test';
import { startSidecar } from './sidecar-harness.mjs';

const store = await import('../store.mjs');
const { addFact, capturePinpoint, configureProjects, correctFact, deleteSession, flushWrites, forgetFact, listMemoryAuthorizations, resolveMemoryAuthorization, listFacts, listPinpointRelationships,
  listPinpoints, loadSession, runProject, saveSession, searchMemory, DIR } = store;
const memoryFile = async (name = 'memory.json') => JSON.parse(await fs.readFile(path.join(DIR, name), 'utf8'));
const project = async (name) => (await runProject('create', { data: { name } })).project.id;
const links = async (op, sessionId, projectIds) => runProject(op, { data: { sessionId, projectIds } });
const found = async (options) => (await searchMemory(options)).items;
const ids = (n) => `2026010${n}-100000-abcdef`;
const keep = (id) => saveSession({ version: 1, id, startedAt: 1, lastActiveAt: 2, messages: [{ role: 'user', content: 'Hello.' }] });
const [s1, s2, s3] = [ids(1), ids(2), ids(3)];
for (const id of [s1, s2, s3]) await keep(id);
const point = (id) => listPinpoints().find((item) => item.id === id);

test('a conversation links to several projects, all or none, and its pinpoints follow', async () => {
  const [p1, p2] = [await project('One'), await project('Two')];
  const decision = await capturePinpoint({ text: 'We decided to ship the beacon on Friday.', source: { sessionId: s1, nodeId: 'n1' } });
  assert.equal(decision.projectIds, undefined); // links are optional
  assert.equal((await loadSession(s1)).projectIds, undefined);

  for (const data of [undefined, {}, { sessionId: s1 }, { sessionId: s1, projectIds: [] }, { sessionId: s1, projectIds: p1 }, { sessionId: '../x', projectIds: [p1] }]) {
    assert.equal((await runProject('sessionLink', { data })).errorCode, 'invalid_input');
  }
  assert.equal((await links('sessionLink', s1, [p1, 'prj_0000000000000000'])).errorCode, 'not_found');
  assert.equal((await links('sessionLink', '20200101-100000-abcdef', [p1])).errorCode, 'reference_not_found');
  assert.deepEqual((await links('sessionProjects', s1)).projectIds, []);

  assert.deepEqual((await links('sessionLink', s1, [p1, p2, p1])).projectIds, [p1, p2]);
  assert.deepEqual((await links('sessionLink', s1, [p1])).projectIds, [p1, p2]); // again: nothing twice
  assert.equal((await runProject('get', { projectId: p1 })).project.items.length, 1);
  assert.deepEqual((await loadSession(s1)).projectIds, [p1, p2]);
  assert.deepEqual(point(decision.id).projectIds, [p1, p2]);
  assert.deepEqual(point(decision.id).anchor, decision.anchor);
  // What's said there later is in the projects from the start.
  const later = await capturePinpoint({ text: 'Remember that the beacon is green.', source: { sessionId: s1, nodeId: 'n2' } });
  assert.deepEqual(point(later.id).projectIds, [p1, p2]);

  assert.deepEqual((await links('sessionUnlink', s1, [p2])).projectIds, [p1]);
  assert.deepEqual([point(decision.id).projectIds, point(later.id).projectIds, (await loadSession(s1)).projectIds], [[p1], [p1], [p1]]);
  // The session item and the link are the same thing.
  const { project: { items: [item] } } = await runProject('get', { projectId: p1 });
  await runProject('itemDelete', { projectId: p1, itemId: item.id });
  assert.equal(point(decision.id).projectIds, undefined);
  assert.equal((await loadSession(s1)).projectIds, undefined);
  const { errorCode } = await runProject('itemCreate', { projectId: p1, data: { type: 'session', sessionId: s1 } });
  assert.equal(errorCode, undefined);
  assert.deepEqual(point(decision.id).projectIds, [p1]);
});

test('one brain: a fact said in two projects is one fact, found in both and across the whole brain', async () => {
  const [a, b, c] = [await project('A'), await project('B'), await project('C')];
  await links('sessionLink', s2, [a]);
  await links('sessionLink', s3, [b]);
  const first = await capturePinpoint({ text: 'Remember that the lantern uses copper wire.', source: { sessionId: s2, nodeId: 'm1' } });
  const second = await capturePinpoint({ text: 'Remember that the lantern uses copper wire.', source: { sessionId: s3, nodeId: 'm2' } });
  assert.equal(second.id, first.id);
  const duplicate = (await listMemoryAuthorizations()).find(({ memoryId }) => memoryId === first.sources[0].factId);
  await resolveMemoryAuthorization(duplicate.id, 'accept');
  assert.equal(listFacts().filter(({ text }) => /copper wire/.test(text)).length, 1);
  assert.equal(listPinpoints().filter(({ content }) => /copper wire/.test(content)).length, 1);
  assert.deepEqual(new Set(point(first.id).projectIds), new Set([a, b]));
  // Learned in the background, with no pinpoint of its own: it still belongs to its conversation's projects.
  await addFact('The lantern hangs in the copper tower.', { source: { type: 'conversation', sessionId: s2 } });
  assert.equal(listPinpoints().some(({ content }) => /tower/.test(content)), false);

  const query = { query: 'lantern copper' };
  const all = await found(query);
  assert.deepEqual(all.map(({ type }) => type).sort(), ['fact', 'fact', 'pinpoint']);
  assert.equal((await found({ ...query, projectId: a })).length, 3);
  assert.equal((await found({ ...query, projectId: b })).length, 2);
  assert.equal((await found({ ...query, projectId: c })).length, 0);
  assert.equal((await found({ ...query, projectIds: [b, c] })).length, 2);
  assert.equal((await found({ ...query, projectIds: [a, b] })).length, 3);
  assert.deepEqual(await found({ ...query, projectIds: undefined, projectId: undefined }), all);
  const tower = all.find(({ snippet }) => /tower/.test(snippet));
  assert.deepEqual(tower.projectIds, [a]);

  // Unlinking one keeps the other's link, whichever conversation said it last.
  await links('sessionUnlink', s3, [b]);
  assert.deepEqual(point(first.id).projectIds, [a]);
  assert.deepEqual((await found({ ...query, projectId: b })), []);
  // A correction stays with the same record and its projects.
  const { factId } = point(first.id).sources[0];
  const correction = await correctFact(factId, 'The lantern uses copper foil.', { explicit: true, source: { sessionId: s3 } });
  await resolveMemoryAuthorization(correction.id, 'accept');
  assert.deepEqual(point(first.id).projectIds, [a]);
});

test('a pinpoint can be linked by itself, and a decision listed in a project belongs to it', async () => {
  const [p, q] = [await project('P'), await project('Q')];
  const made = await capturePinpoint({ text: 'We decided to paint the harbor door.', source: { sessionId: '20260109-100000-abcdef', nodeId: 'd1' } });
  const set = (op, projectIds, pinpointId = made.id) => runProject(op, { data: { pinpointId, projectIds } });
  assert.equal((await set('pinpointLink', [])).errorCode, 'invalid_input');
  assert.equal((await runProject('pinpointLink')).errorCode, 'invalid_input');
  assert.equal((await set('pinpointLink', ['prj_0000000000000000'])).errorCode, 'not_found');
  assert.equal((await set('pinpointLink', [p], 'pp_01ARZ3NDEKTSV4RRFFQ69G5FAV')).errorCode, 'not_found');
  assert.deepEqual((await set('pinpointLink', [p])).projectIds, [p]);
  const { itemId } = await runProject('itemCreate', { projectId: q, data: { type: 'decision', pinpointId: made.id } });
  assert.deepEqual(point(made.id).projectIds, [p, q]);
  assert.deepEqual((await set('pinpointUnlink', [p, q])).projectIds, [q]); // still listed in Q
  await runProject('itemDelete', { projectId: q, itemId });
  assert.equal(point(made.id).projectIds, undefined);
  // Only decisions are listed as decisions.
  const fact = listPinpoints().find(({ kind }) => kind === 'fact');
  assert.equal((await runProject('itemCreate', { projectId: q, data: { type: 'decision', pinpointId: fact.id } })).errorCode, 'reference_not_found');
});

test('deleting a project takes only the grouping', async () => {
  const [p, q] = [await project('Gone'), await project('Stays')];
  await links('sessionLink', s2, [p, q]);
  const pinpoint = listPinpoints().find(({ sources }) => sources.some(({ sessionId }) => sessionId === s3 || sessionId === s2));
  await runProject('pinpointLink', { data: { pinpointId: pinpoint.id, projectIds: [p] } });
  await found({ query: 'lantern', projectId: p });
  const before = { facts: listFacts().length, points: listPinpoints().map(({ id, anchor, content }) => ({ id, anchor, content })), edges: listPinpointRelationships() };
  assert.deepEqual(await runProject('delete', { projectId: p }), { deleted: true, projectId: p });
  await flushWrites();
  assert.deepEqual({ facts: listFacts().length, points: listPinpoints().map(({ id, anchor, content }) => ({ id, anchor, content })), edges: listPinpointRelationships() }, before);
  const session = await loadSession(s2);
  assert.ok(session.projectIds.includes(q) && session.messages.length === 1);
  for (const name of ['memory.json', 'memory.json.bak', 'projects.json', 'projects.json.bak', `sessions/${s2}.json`]) {
    assert.equal((await fs.readFile(path.join(DIR, name), 'utf8')).includes(p), false, name);
  }
  assert.deepEqual(await found({ query: 'lantern', projectId: p }), []);
  assert.ok((await found({ query: 'lantern' })).length);
});

test('deleting a conversation or a fact cascades to pinpoints, edges, index entries and project references', async () => {
  const p = await project('Cascade'), doomed = '20260105-100000-abcdef';
  await keep(doomed);
  await links('sessionLink', doomed, [p]);
  const decision = await capturePinpoint({ text: 'We decided to move the orchard fence.', source: { sessionId: doomed, nodeId: 'c1' } });
  const fact = await capturePinpoint({ text: 'Remember that the orchard fence is cedar.', source: { sessionId: doomed, nodeId: 'c2' } });
  await runProject('itemCreate', { projectId: p, data: { type: 'decision', pinpointId: decision.id } });
  assert.equal((await found({ query: 'orchard', projectId: p })).length, 3);
  const edges = () => listPinpointRelationships().filter(({ from, to }) => [decision.id, fact.id].some((id) => id === from || id === to));
  assert.ok(edges().length);

  // The fact: its pinpoint, edges and index rows go; the conversation stays in the project.
  await resolveMemoryAuthorization((await forgetFact(fact.sources[0].factId)).id, 'accept');
  assert.deepEqual([point(fact.id), edges()], [undefined, []]);
  assert.deepEqual((await found({ query: 'orchard cedar' })), []);
  assert.equal((await fs.readFile(path.join(DIR, 'chat-search-v1', 'neural-memory.json'), 'utf8')).includes('cedar'), false);
  assert.ok((await runProject('get', { projectId: p })).project.items.some(({ sessionId }) => sessionId === doomed));

  // Said in two conversations: losing one loses only its links.
  await addFact('The orchard fence needs oil.', { explicit: true, source: { sessionId: doomed } });
  const oil = await addFact('The orchard fence needs oil.', { explicit: true, source: { sessionId: s1 } });
  const duplicate = (await listMemoryAuthorizations()).find(({ memoryId }) => memoryId === oil.id);
  await resolveMemoryAuthorization(duplicate.id, 'accept');
  const shared = listPinpoints().find(({ content }) => /needs oil/.test(content));
  assert.ok(shared.projectIds.includes(p));

  assert.equal(await deleteSession(doomed), true);
  await flushWrites();
  assert.equal(point(decision.id), undefined);
  assert.equal(point(shared.id).projectIds?.includes(p) ?? false, false);
  assert.deepEqual((await runProject('get', { projectId: p })).project.items, []);
  assert.deepEqual((await found({ query: 'orchard', projectId: p })), []);
  assert.equal(listFacts().some(({ source }) => source?.sessionId === doomed), false);
  for (const name of ['memory.json', 'memory.json.bak', 'projects.json', 'projects.json.bak']) {
    const text = await fs.readFile(path.join(DIR, name), 'utf8');
    assert.equal(text.includes(doomed) || text.includes(decision.id), false, name);
  }
  // Deleted for good: it can't be linked again.
  assert.equal((await links('sessionLink', doomed, [p])).errorCode, 'reference_not_found');
});

test('an open conversation takes its links in the app, and everything survives a restart', async () => {
  const p = await project('Open'), open = { version: 1, id: '20260106-100000-abcdef', messages: [] };
  configureProjects({ openSession: (id) => (id === open.id ? open : undefined) });
  await links('sessionLink', open.id, [p]);
  assert.deepEqual(open.projectIds, [p]);
  configureProjects({ openSession: undefined });
  await flushWrites();
  const again = await import('../store.mjs?restart');
  assert.deepEqual(again.listPinpoints().map(({ id, projectIds }) => [id, projectIds]), listPinpoints().map(({ id, projectIds }) => [id, projectIds]));
  assert.deepEqual((await again.runProject('sessionProjects', { data: { sessionId: open.id } })).projectIds, [p]);
  assert.equal(Object.hasOwn(await memoryFile(), 'projects'), false); // one memory, with no copy per project
});

test('project links over IPC', { timeout: 60_000 }, async (t) => {
  const app = await startSidecar(t);
  await app.request('app_subscribe');
  await app.turn('Remember that I drink green tea.');
  const search = { query: 'green tea', type: 'pinpoint' };
  const [pin] = (await app.request('neural_search', { search })).items;
  const { sessionId } = pin.sources[0];
  const { project: { id } } = await app.request('project_create', { data: { name: 'Tea' } });
  const data = { sessionId, projectIds: [id] };
  assert.deepEqual((await app.request('session_project_link', { data })).projectIds, [id]);
  await app.receive((e) => e.kind === 'projects.changed' && e.payload.op === 'sessionLink' && e.payload.sessionId === sessionId, 'the link event');
  assert.deepEqual((await app.request('session_project_get', { data: { sessionId } })).projectIds, [id]);
  assert.deepEqual((await app.request('neural_search', { search: { ...search, projectId: id } })).items.map((item) => item.id), [pin.id]);
  // The next turn doesn't undo the link, and what it saves is in the project too.
  await app.turn('We decided to buy a green tea pot.');
  assert.equal((await app.request('neural_search', { search: { ...search, projectIds: [id] } })).items.length, 2);
  const file = path.join(app.data, 'sessions', `${sessionId}.json`);
  const saved = await app.until(async () => { const s = JSON.parse(await fs.readFile(file, 'utf8')); return s.messages.length === 4 && s; }, 'the saved turn');
  assert.deepEqual(saved.projectIds, [id]);
  assert.deepEqual((await app.request('session_project_unlink', { data })).projectIds, []);
  assert.deepEqual((await app.request('neural_search', { search: { ...search, projectId: id } })).items, []);
  assert.deepEqual((await app.request('pinpoint_project_link', { data: { pinpointId: pin.id, projectIds: [id] } })).projectIds, [id]);
  assert.deepEqual((await app.request('pinpoint_project_unlink', { data: { pinpointId: pin.id, projectIds: [id] } })).projectIds, []);
  await app.request('session_project_link', { data });
  assert.equal((await app.request('chat_session_delete', { sessionId })).deleted, true);
  assert.deepEqual((await app.request('project_get', { projectId: id })).project.items, []);
});
