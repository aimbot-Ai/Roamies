import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import { test } from 'node:test';
import { createProjectIpc, projectRequests } from '../project-ipc.mjs';
import { createProjectStore, projectProgress, readProjects } from '../projects.mjs';
import { startSidecar } from './sidecar-harness.mjs';

const pinpointId = 'pp_01ARZ3NDEKTSV4RRFFQ69G5FAV';
const sessionId = '20260101-100000-abcdef';
const absolute = path.resolve('somewhere', 'plan.md');

function open({ saved = { version: 1, projects: [] }, readOnly = false, ...options } = {}) {
  const disk = { saved: structuredClone(saved), writes: 0, changes: [] };
  let at = 100;
  disk.store = createProjectStore({
    read: () => ({ state: structuredClone(disk.saved), readOnly }),
    write: async (state) => { disk.saved = structuredClone(state); disk.writes++; },
    changed: (change) => disk.changes.push(change), now: () => at++, ...options,
  });
  disk.run = disk.store.run;
  disk.add = async (op, input) => {
    const result = await disk.run(op, input);
    assert.equal(result.errorCode, undefined, `${op}: ${result.errorCode}`);
    return result;
  };
  return disk;
}

test('projects are created, changed, listed and deleted', async () => {
  const disk = open();
  for (const data of [undefined, {}, { name: ' ' }, { name: 5 }, { name: 'x'.repeat(121) }, [], 'x']) {
    assert.equal((await disk.run('create', { data })).errorCode, 'invalid_input');
  }
  assert.equal(disk.writes, 0);
  const { project } = await disk.add('create', { data: { name: '  Launch  ', description: 'Ship it', id: 'mine', items: [1] } });
  assert.match(project.id, /^prj_[0-9a-f]{16}$/);
  assert.deepEqual([project.name, project.description, project.items, project.createdAt === project.updatedAt], ['Launch', 'Ship it', [], true]);
  const projectId = project.id;
  assert.equal((await disk.add('update', { projectId, data: { name: 'Launch 2', description: null } })).project.description, undefined);
  assert.equal((await disk.run('update', { projectId: 'prj_0000000000000000', data: { name: 'x' } })).errorCode, 'not_found');
  assert.deepEqual((await disk.run('list')).projects.map(({ id, name, items, progress }) => [id, name, items, progress.percent]), [[projectId, 'Launch 2', undefined, null]]);
  // What's handed out is a copy.
  (await disk.run('get', { projectId })).project.name = 'changed';
  assert.equal((await disk.run('get', { projectId })).project.name, 'Launch 2');
  assert.deepEqual(await disk.run('delete', { projectId }), { deleted: true, projectId });
  assert.equal((await disk.run('get', { projectId })).errorCode, 'not_found');
  assert.equal((await disk.run('delete', { projectId })).errorCode, 'not_found');
  assert.equal((await disk.run('constructor')).errorCode, 'unknown_operation');
  assert.deepEqual(disk.changes, ['create', 'update', 'delete'].map((op) => ({ op, projectIds: [projectId] })));
});

test('folders nest to the depth set, and never into themselves', async () => {
  const disk = open({ limits: () => ({ maxDepth: 3 }) });
  const { project: { id: projectId } } = await disk.add('create', { data: { name: 'P' } });
  const folder = async (name, parentId) => (await disk.add('folderCreate', { projectId, data: { name, parentId } })).folderId;
  const a = await folder('a'), b = await folder('b', a), c = await folder('c', b);
  assert.equal((await disk.run('folderCreate', { projectId, data: { name: 'd', parentId: c } })).errorCode, 'too_deep');
  assert.equal((await disk.run('folderCreate', { projectId, data: { name: 'd', parentId: 'fld_0000000000000000' } })).errorCode, 'folder_not_found');
  const move = (folderId, parentId) => disk.run('folderMove', { projectId, folderId, data: { parentId } });
  for (const target of [a, b, c]) assert.equal((await move(a, target)).errorCode, 'folder_cycle');
  assert.equal((await move(a, undefined)).errorCode, 'invalid_input');
  assert.equal((await move('fld_0000000000000000', null)).errorCode, 'folder_not_found');
  const x = await folder('x'), y = await folder('y', x);
  assert.equal((await move(b, y)).errorCode, 'too_deep'); // x > y > b > c
  assert.equal((await move(b, x)).errorCode, undefined); // x > b > c fits
  assert.equal((await move(b, null)).project.folders.find(({ id }) => id === b).parentId, null);
  assert.equal((await disk.add('folderUpdate', { projectId, folderId: b, data: { name: 'B' } })).project.folders.find(({ id }) => id === b).name, 'B');
  // Deleting a folder keeps what's in it, one level up.
  const { itemId } = await disk.add('itemCreate', { projectId, data: { type: 'task', title: 't', folderId: b } });
  const kept = (await disk.add('folderDelete', { projectId, folderId: b })).project;
  assert.equal(kept.folders.find(({ id }) => id === c).parentId, null);
  assert.equal(kept.items.find(({ id }) => id === itemId).folderId, null);
  // Or takes it all, when asked.
  await disk.add('itemMove', { projectId, itemId, data: { folderId: y } });
  const cleared = (await disk.add('folderDelete', { projectId, folderId: x, data: { recursive: true } })).project;
  assert.deepEqual([cleared.folders.map(({ id }) => id), cleared.items], [[a, c], []]);
  // The default depth is 5, and bad limits leave it there.
  const deep = open({ limits: () => ({ maxDepth: 0 }) });
  const own = (await deep.add('create', { data: { name: 'P' } })).project.id;
  let parentId = null;
  for (let n = 0; n < 5; n++) parentId = (await deep.add('folderCreate', { projectId: own, data: { name: 'f', parentId } })).folderId;
  assert.equal((await deep.run('folderCreate', { projectId: own, data: { name: 'f', parentId } })).errorCode, 'too_deep');
});

test('items are validated references, with progress worked out from the tasks', async () => {
  const refused = new Set();
  const disk = open({ check: async (type) => !refused.has(type) });
  const { project: { id: projectId } } = await disk.add('create', { data: { name: 'P' } });
  const item = (data) => disk.run('itemCreate', { projectId, data });
  for (const data of [
    undefined, null, { type: 'note', title: 'x' }, { type: 'constructor' }, { type: 'session' }, { type: 'session', sessionId: '../memory' },
    { type: 'decision', pinpointId: 'p1' }, { type: 'file', path: 'relative/plan.md' }, { type: 'file', path: '../x' }, { type: 'file', path: `${absolute}\0` },
    { type: 'file', path: absolute, hash: 'zz' }, { type: 'file', path: absolute, size: -1 }, { type: 'file', path: absolute, size: 1.5 },
    { type: 'research', title: '' }, { type: 'research', title: 'x', url: 'javascript:alert(1)' }, { type: 'research', title: 'x', url: 'https://user:pass@example.com' },
    { type: 'task', title: 'x', status: 'blocked' }, { type: 'task' },
  ]) assert.equal((await item(data)).errorCode, 'invalid_input', JSON.stringify(data));
  assert.equal((await item({ type: 'task', title: 'x', folderId: 'fld_0000000000000000' })).errorCode, 'folder_not_found');
  refused.add('session');
  assert.equal((await item({ type: 'session', sessionId })).errorCode, 'reference_not_found');
  refused.clear();

  const { project } = await item({ type: 'file', path: absolute, label: 'Plan', hash: 'a'.repeat(64), size: 12, content: 'secret' });
  assert.deepEqual(Object.keys(project.items[0]), ['id', 'type', 'folderId', 'path', 'label', 'hash', 'size', 'createdAt', 'updatedAt']);
  assert.equal((await item({ type: 'file', path: absolute })).errorCode, 'duplicate');
  await item({ type: 'session', sessionId });
  assert.equal((await item({ type: 'session', sessionId })).errorCode, 'duplicate');
  await item({ type: 'decision', pinpointId });
  await item({ type: 'research', title: 'Paper', url: 'https://example.com/a', source: 'Example', notes: 'Useful.' });
  const tasks = [];
  for (const status of ['todo', 'doing', 'done', undefined]) tasks.push((await item({ type: 'task', title: 'Task', status })).itemId);
  let { project: full } = await disk.run('get', { projectId });
  assert.deepEqual(full.progress, { tasks: { todo: 2, doing: 1, done: 1, total: 4 }, percent: 25, sessions: 1, files: 1, research: 1, decisions: 1, folders: 0 });
  assert.equal(JSON.stringify(disk.saved).includes('progress'), false);

  const update = (itemId, data) => disk.run('itemUpdate', { projectId, itemId, data });
  const before = full.items.find(({ id }) => id === tasks[0]);
  ({ project: full } = await update(tasks[0], { status: 'done', title: 'Task one', type: 'file', id: 'x', createdAt: 0 }));
  const after = full.items.find(({ id }) => id === tasks[0]);
  assert.deepEqual([after.type, after.status, after.title, after.createdAt], ['task', 'done', 'Task one', before.createdAt]);
  assert.ok(after.updatedAt > before.updatedAt);
  assert.equal(full.progress.percent, 50);
  assert.equal((await update(tasks[0], { status: 'nope' })).errorCode, 'invalid_input');
  assert.equal((await update('itm_0000000000000000', { title: 'x' })).errorCode, 'item_not_found');
  const fileId = full.items.find(({ type }) => type === 'file').id;
  assert.equal((await update(fileId, { label: null, hash: null })).project.items.find(({ id }) => id === fileId).label, undefined);
  assert.equal((await disk.run('itemMove', { projectId, itemId: fileId, data: {} })).errorCode, 'invalid_input');
  assert.equal((await disk.run('itemDelete', { projectId, itemId: fileId })).project.items.some(({ id }) => id === fileId), false);
  assert.equal((await disk.run('itemDelete', { projectId, itemId: fileId })).errorCode, 'item_not_found');
  assert.equal(projectProgress({ items: [], folders: [] }).percent, null);
});

test('a write that fails changes nothing, writes run in order, and a newer file is left alone', async () => {
  const disk = open();
  const { project } = await disk.add('create', { data: { name: 'P' } });
  let broken = true;
  const flaky = createProjectStore({ read: () => ({ state: disk.saved }), write: async (state) => { if (broken) throw new Error('disk full'); disk.saved = state; } });
  assert.equal((await flaky.run('create', { data: { name: 'Q' } })).errorCode, 'write_failed');
  assert.equal((await flaky.run('list')).projects.length, 1);
  broken = false;
  await Promise.all(Array.from({ length: 10 }, (_, n) => flaky.run('folderCreate', { projectId: project.id, data: { name: `f${n}` } })));
  assert.deepEqual((await flaky.run('get', { projectId: project.id })).project.folders.map(({ name }) => name), Array.from({ length: 10 }, (_, n) => `f${n}`));
  const locked = open({ readOnly: true });
  assert.equal((await locked.run('create', { data: { name: 'P' } })).errorCode, 'read_only');
  assert.equal(locked.writes, 0);
});

test('broken entries in a file are left out, and what they held moves to the top', () => {
  assert.equal(readProjects(null), null);
  for (const data of [[], {}, { version: 1 }, { version: 1, projects: {} }, { version: 0, projects: [] }]) assert.equal(readProjects(data), null);
  const id = (prefix, n) => `${prefix}_${String(n).padStart(16, '0')}`;
  const { state, dropped } = readProjects({ version: 1, projects: [
    { id: id('prj', 1), name: 'Good', createdAt: 1, updatedAt: 2, folders: [
      { id: id('fld', 1), name: 'loop', parentId: id('fld', 2) }, { id: id('fld', 2), name: 'loop', parentId: id('fld', 1) },
      { id: id('fld', 3), name: 'lost', parentId: id('fld', 9) }, { id: id('fld', 1), name: 'twice', parentId: null },
    ], items: [
      { id: id('itm', 1), type: 'task', title: 'ok', status: 'todo', folderId: id('fld', 9) }, { id: id('itm', 2), type: 'file', path: 'relative' },
      null, { id: 'bad', type: 'task', title: 'x' },
    ] },
    { id: id('prj', 2) }, 'nonsense',
  ] });
  assert.deepEqual(state.projects.map(({ name }) => name), ['Good']);
  const [{ folders, items }] = state.projects;
  assert.deepEqual(folders.map(({ parentId }) => parentId), [null, id('fld', 1), null]);
  assert.deepEqual(items.map(({ id: item, folderId }) => [item, folderId]), [[id('itm', 1), null]]);
  assert.equal(dropped, 9);
  assert.equal(readProjects(state).dropped, 0);
});

test('project requests are answered to their own window', async () => {
  const sent = [];
  let reply = { projects: [] };
  const handle = createProjectIpc({ permitted: (ids) => ids, run: async (op, input) => { if (reply instanceof Error) throw reply; return { ...reply, op, input }; }, send: (source, message) => sent.push({ source, ...message }) });
  assert.equal(handle({ type: 'neural_search' }), false);
  assert.equal(handle({ type: 'toString' }), false);
  for (const bad of [{}, { source: 'panel' }, { source: 'panel', requestId: '' }, { source: 'panel', requestId: 'x'.repeat(81) }, { requestId: 'a' }]) {
    assert.equal(handle({ type: 'project_list', ...bad }), true);
  }
  for (const type of Object.keys(projectRequests)) handle({ type, source: 'panel', requestId: type, projectId: 'p', data: { source: 'theirs' } });
  await new Promise((resolve) => setTimeout(resolve, 5));
  assert.deepEqual(sent.map(({ type, source, requestId }) => [type, source, requestId]), Object.keys(projectRequests).map((type) => [`${type}_result`, 'panel', type]));
  assert.deepEqual(new Set(sent.map(({ op }) => op)), new Set([...open().store.operations, 'pinpointLink', 'pinpointUnlink']));
  reply = new Error('private details');
  handle({ type: 'project_list', source: 'panel', requestId: 'last' });
  await new Promise((resolve) => setTimeout(resolve, 5));
  assert.deepEqual(sent.at(-1), { source: 'panel', type: 'project_list_result', requestId: 'last', errorCode: 'projects_unavailable' });
});

test('project IPC: kept privately on disk across restarts, with corrupt files set aside', { timeout: 90_000 }, async (t) => {
  const session = { version: 1, id: sessionId, startedAt: 1, lastActiveAt: 2, provider: 'qwen', model: 'mock', messages: [{ role: 'user', content: 'An older chat.' }] };
  const app = await startSidecar(t, { settings: { projects: { maxDepth: 2 } }, files: { [`sessions/${sessionId}.json`]: session } });
  await app.request('app_subscribe');
  assert.deepEqual((await app.request('project_list')).projects, []);
  const { project: { id: projectId } } = await app.request('project_create', { data: { name: 'Launch' } });
  await app.receive((e) => e.kind === 'projects.changed' && e.payload.projectIds.includes(projectId) && e.payload.op === 'create', 'projects.changed');
  const { folderId } = await app.request('project_folder_create', { projectId, data: { name: 'Docs' } });
  const inner = await app.request('project_folder_create', { projectId, data: { name: 'Inner', parentId: folderId } });
  assert.equal((await app.request('project_folder_create', { projectId, data: { name: 'Too deep', parentId: inner.folderId } })).errorCode, 'too_deep');
  const file = path.join(app.home, 'Original.txt');
  await fs.writeFile(file, 'contents stay where they are');
  const add = (data) => app.request('project_item_create', { projectId, data });
  assert.equal((await add({ type: 'file', path: file, folderId })).errorCode, undefined);
  assert.equal((await add({ type: 'session', sessionId })).errorCode, undefined);
  assert.equal((await add({ type: 'session', sessionId: '20200101-100000-abcdef' })).errorCode, 'reference_not_found');
  assert.equal((await add({ type: 'decision', pinpointId })).errorCode, 'reference_not_found');
  const { itemId } = await add({ type: 'task', title: 'Ship' });
  assert.equal((await app.request('project_item_update', { projectId, itemId, data: { status: 'done' } })).project.progress.percent, 100);
  const saved = path.join(app.data, 'projects.json');
  assert.equal((await fs.readFile(saved, 'utf8')).includes('contents stay'), false);
  const before = (await app.request('project_get', { projectId })).project;

  await app.restart();
  assert.deepEqual((await app.request('project_get', { projectId })).project, before);
  // Unreadable: set aside, and the backup takes over.
  await app.request('project_update', { projectId, data: { name: 'Launch again' } });
  await fs.writeFile(saved, '{broken');
  await app.restart();
  assert.equal((await app.request('project_get', { projectId })).project.name, 'Launch');
  const aside = async () => (await fs.readdir(app.data)).filter((name) => name.startsWith('projects.json.corrupt-'));
  assert.equal((await aside()).length, 1);
  // Readable but not projects: the same.
  await app.request('project_update', { projectId, data: { name: 'Launch 3' } });
  await app.request('project_update', { projectId, data: { name: 'Launch 4' } });
  await fs.writeFile(saved, '{"version":1,"projects":"none"}');
  await app.restart();
  assert.equal((await app.request('project_get', { projectId })).project.name, 'Launch 3');
  assert.equal((await aside()).length, 2);
  // One broken entry: the rest loads, and the original is kept beside it.
  const data = JSON.parse(await fs.readFile(`${saved}.bak`, 'utf8'));
  data.projects.push({ id: 'broken' });
  await fs.writeFile(saved, JSON.stringify(data));
  await app.restart();
  assert.equal((await app.request('project_list')).projects.length, 1);
  assert.equal((await aside()).length, 3);
  // From a newer app: nothing is written.
  const newer = JSON.stringify({ version: 2, projects: [{ new: true }] });
  await fs.writeFile(saved, newer);
  await app.restart();
  assert.equal((await app.request('project_create', { data: { name: 'x' } })).errorCode, 'read_only');
  assert.equal(await fs.readFile(saved, 'utf8'), newer);
});
