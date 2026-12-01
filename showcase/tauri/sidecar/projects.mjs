// Projects: folders and references that group what is already there (conversations, files, decisions, research) plus
// small tasks. A project owns nothing it refers to: files are never copied or opened here, and memory stays in one brain.
import { randomBytes } from 'node:crypto';
import path from 'node:path';
import { isPinpointId } from './cognitive-activity.mjs';

export const PROJECTS_VERSION = 1;
export const projectDefaults = Object.freeze({ maxDepth: 5, name: 120, text: 4000, notes: 16_000, path: 4096 });
export const ITEM_TYPES = Object.freeze(['session', 'file', 'research', 'decision', 'task']);
export const TASK_STATUSES = Object.freeze(['todo', 'doing', 'done']);

const idOf = (prefix) => new RegExp(`^${prefix}_[0-9a-f]{16}$`);
const patterns = { project: idOf('prj'), folder: idOf('fld'), item: idOf('itm') };
const prefixes = { project: 'prj', folder: 'fld', item: 'itm' };
const matches = (kind, id) => typeof id === 'string' && patterns[kind].test(id);
export const isProjectId = (id) => matches('project', id);
export const isSessionId = (id) => typeof id === 'string' && /^\d{8}-\d{6}-[a-z0-9]{6}$/.test(id);
const isObject = (value) => !!value && typeof value === 'object' && !Array.isArray(value);
const isTime = (value) => Number.isSafeInteger(value) && value >= 0;

class ProjectError extends Error {
  constructor(code) { super(code); this.code = code; }
}
const fail = (code) => { throw new ProjectError(code); };

function requiredText(value, max) {
  const text = typeof value === 'string' ? value.trim() : '';
  if (!text || text.length > max) fail('invalid_input');
  return text;
}
const optionalText = (value, max) => (value == null || value === '' ? undefined : requiredText(value, max));
function webUrl(value) {
  if (value == null || value === '') return undefined;
  let url;
  try { url = new URL(value); } catch { fail('invalid_input'); }
  if (!['http:', 'https:'].includes(url.protocol) || url.username || url.password || String(value).length > 2048) fail('invalid_input');
  return url.href;
}

// The fields an item may hold, checked. Anything else in the input is left out.
const itemFields = {
  session: (data) => ({ sessionId: isSessionId(data.sessionId) ? data.sessionId : fail('invalid_input') }),
  decision: (data) => ({ pinpointId: isPinpointId(data.pinpointId) ? data.pinpointId : fail('invalid_input') }),
  file(data, limits) {
    const { path: file, hash, size } = data;
    if (typeof file !== 'string' || file.length > limits.path || file.includes('\0') ||
        !(path.isAbsolute(file) || path.win32.isAbsolute(file))) fail('invalid_input');
    if (hash != null && !(typeof hash === 'string' && /^[0-9a-f]{32,128}$/i.test(hash))) fail('invalid_input');
    if (size != null && !isTime(size)) fail('invalid_input');
    return { path: file, label: optionalText(data.label, limits.name), hash: hash ?? undefined, size: size ?? undefined };
  },
  research: (data, limits) => ({
    title: requiredText(data.title, limits.name), url: webUrl(data.url),
    source: optionalText(data.source, limits.text), notes: optionalText(data.notes, limits.notes),
  }),
  task: (data, limits) => ({
    title: requiredText(data.title, limits.text),
    status: TASK_STATUSES.includes(data.status ?? 'todo') ? data.status ?? 'todo' : fail('invalid_input'),
  }),
};
/** Which projects each conversation and each decision belongs to. */
export function projectLinks(state) {
  const links = { session: new Map(), decision: new Map() };
  for (const { id, items } of state.projects) {
    for (const item of items) {
      const ref = links[item.type] && referenceOf(item);
      if (!ref) continue;
      if (!links[item.type].has(ref)) links[item.type].set(ref, new Set());
      links[item.type].get(ref).add(id);
    }
  }
  return links;
}

// What makes two items of a project the same reference; tasks and research may repeat.
const referenceOf = (item) => item.sessionId ?? item.pinpointId ?? (item.type === 'file' ? item.path : null);
const fieldsOf = (type, data, limits) => {
  if (!isObject(data) || !ITEM_TYPES.includes(type)) fail('invalid_input');
  return Object.fromEntries(Object.entries(itemFields[type](data, limits)).filter(([, value]) => value !== undefined));
};

/** Derived from the tasks and references, never stored. */
export function projectProgress(project) {
  const count = (type) => project.items.filter((item) => item.type === type).length;
  const tasks = Object.fromEntries(TASK_STATUSES.map((status) => [status, project.items.filter((item) => item.status === status).length]));
  const total = count('task');
  return { tasks: { ...tasks, total }, percent: total ? Math.round((tasks.done / total) * 100) : null,
    sessions: count('session'), files: count('file'), research: count('research'), decisions: count('decision'), folders: project.folders.length };
}

const folderDepth = (folders, id) => {
  let depth = 0;
  for (let at = folders.get(id); at; at = folders.get(at.parentId)) if (++depth > folders.size) return Infinity; // a cycle
  return depth;
};

/** What a projects file holds, with anything broken left out or moved to the top. null when it isn't one at all. */
export function readProjects(data, limits = projectDefaults) {
  if (!isObject(data) || data.version !== PROJECTS_VERSION || !Array.isArray(data.projects)) return null;
  let dropped = 0;
  const seen = new Set();
  const stamped = (value) => ({ createdAt: isTime(value.createdAt) ? value.createdAt : 0, updatedAt: isTime(value.updatedAt) ? value.updatedAt : 0 });
  const keep = (kind, list, shape) => (Array.isArray(list) ? list : []).flatMap((value) => {
    if (isObject(value) && matches(kind, value.id) && !seen.has(value.id)) {
      try {
        const kept = { id: value.id, ...shape(value), ...stamped(value) };
        seen.add(value.id);
        return [kept];
      } catch (error) { if (!(error instanceof ProjectError)) throw error; }
    }
    dropped++;
    return [];
  });
  const projects = keep('project', data.projects, (project) => {
    const description = optionalText(project.description, limits.text);
    const folders = keep('folder', project.folders, (folder) => ({ name: requiredText(folder.name, limits.name), parentId: folder.parentId ?? null }));
    const byId = new Map(folders.map((folder) => [folder.id, folder]));
    for (const folder of folders) {
      if ((folder.parentId !== null && !byId.has(folder.parentId)) || folderDepth(byId, folder.id) === Infinity) {
        folder.parentId = null;
        dropped++;
      }
    }
    const items = keep('item', project.items, (item) => {
      const inside = item.folderId == null || byId.has(item.folderId);
      const fields = fieldsOf(item.type, item, limits);
      if (!inside) dropped++;
      return { type: item.type, folderId: inside ? item.folderId ?? null : null, ...fields };
    });
    return { name: requiredText(project.name, limits.name), ...(description && { description }), folders, items };
  });
  return { state: { version: PROJECTS_VERSION, projects }, dropped };
}

/**
 * read() returns { state, readOnly } and write(state) keeps it, or rejects and nothing changes. check(type, fields) may
 * refuse a reference to something that isn't there. applied({ before, after }) and then changed({ op, projectIds, … })
 * follow every write. What's deleted is taken out of the backup too (write's purge).
 */
export function createProjectStore({ read, write, limits = () => ({}), check = async () => true, applied = async () => {}, changed = () => {}, now = Date.now }) {
  let kept = null;
  const load = () => (kept ??= read());
  const limitsNow = () => {
    const { maxDepth } = limits() ?? {};
    return { ...projectDefaults, ...(Number.isSafeInteger(maxDepth) && maxDepth > 0 && { maxDepth }) };
  };
  const newId = (kind) => `${prefixes[kind]}_${randomBytes(8).toString('hex')}`;
  const find = (list, id, code = 'not_found') => list.find((entry) => entry.id === id) ?? fail(code);
  const projectIn = (state, { projectId }) => find(state.projects, projectId);
  const foldersOf = (project) => new Map(project.folders.map((folder) => [folder.id, folder]));
  const checkParent = (project, parentId) => {
    if (parentId !== null) find(project.folders, parentId, 'folder_not_found');
    return parentId;
  };
  const inside = (folders, id, ancestor) => {
    for (let at = folders.get(id); at; at = folders.get(at.parentId)) if (at.id === ancestor) return true;
    return false;
  };
  const view = (project) => ({ ...structuredClone(project), progress: projectProgress(project) });
  const summary = ({ folders, items, ...project }) => ({ ...project, progress: projectProgress({ folders, items }) });

  const sessionIn = ({ data }) => (isSessionId(data?.sessionId) ? data.sessionId : fail('invalid_input'));
  const projectsIn = (state, { data }) => {
    const ids = data?.projectIds;
    if (!Array.isArray(ids) || !ids.length || ids.length > state.projects.length + 100) fail('invalid_input');
    return [...new Set(ids)].map((id) => find(state.projects, id));
  };
  const linkedTo = (state, sessionId) => [...projectLinks(state).session.get(sessionId) ?? []];

  const queries = {
    sessionProjects: (state, input) => ({ sessionId: sessionIn(input), projectIds: linkedTo(state, sessionIn(input)) }),
    list: (state) => ({ projects: state.projects.map(summary) }),
    get: (state, input) => ({ project: view(projectIn(state, input)) }),
  };
  const changes = {
    create(state, { data = {} }, at) {
      const { name, text } = limitsNow();
      const description = optionalText(data.description, text);
      const project = { id: newId('project'), name: requiredText(data.name, name), ...(description && { description }), folders: [], items: [], createdAt: at, updatedAt: at };
      state.projects.push(project);
      return { project };
    },
    update(state, input, at) {
      const project = projectIn(state, input), { data = {} } = input, { name, text } = limitsNow();
      if (data.name !== undefined) project.name = requiredText(data.name, name);
      if (data.description !== undefined) {
        project.description = optionalText(data.description, text);
        if (!project.description) delete project.description;
      }
      project.updatedAt = at;
      return { project };
    },
    delete(state, input) {
      const project = projectIn(state, input);
      state.projects.splice(state.projects.indexOf(project), 1);
      return { deleted: true };
    },
    folderCreate(state, input, at) {
      const project = projectIn(state, input), { data = {} } = input, { name, maxDepth } = limitsNow();
      const parentId = checkParent(project, data.parentId ?? null);
      if (folderDepth(foldersOf(project), parentId) + 1 > maxDepth) fail('too_deep');
      const folder = { id: newId('folder'), name: requiredText(data.name, name), parentId, createdAt: at, updatedAt: at };
      project.folders.push(folder);
      project.updatedAt = at;
      return { project, folderId: folder.id };
    },
    folderUpdate(state, input, at) {
      const project = projectIn(state, input), folder = find(project.folders, input.folderId, 'folder_not_found');
      folder.name = requiredText(input.data?.name, limitsNow().name);
      folder.updatedAt = project.updatedAt = at;
      return { project };
    },
    folderMove(state, input, at) {
      const project = projectIn(state, input), folder = find(project.folders, input.folderId, 'folder_not_found');
      if (!isObject(input.data) || input.data.parentId === undefined) fail('invalid_input');
      const parentId = checkParent(project, input.data.parentId), folders = foldersOf(project);
      if (parentId !== null && inside(folders, parentId, folder.id)) fail('folder_cycle');
      const height = Math.max(...project.folders.filter(({ id }) => inside(folders, id, folder.id))
        .map(({ id }) => folderDepth(folders, id))) - folderDepth(folders, folder.id) + 1;
      if (folderDepth(folders, parentId) + height > limitsNow().maxDepth) fail('too_deep');
      folder.parentId = parentId;
      folder.updatedAt = project.updatedAt = at;
      return { project };
    },
    // What was in it moves up to its parent, unless the caller asks for everything in it to go too.
    folderDelete(state, input, at) {
      const project = projectIn(state, input), folder = find(project.folders, input.folderId, 'folder_not_found');
      const folders = foldersOf(project);
      if (input.data?.recursive === true) {
        const gone = new Set(project.folders.filter(({ id }) => inside(folders, id, folder.id)).map(({ id }) => id));
        project.folders = project.folders.filter(({ id }) => !gone.has(id));
        project.items = project.items.filter(({ folderId }) => !gone.has(folderId));
      } else {
        for (const child of project.folders) if (child.parentId === folder.id) child.parentId = folder.parentId;
        for (const item of project.items) if (item.folderId === folder.id) item.folderId = folder.parentId;
        project.folders = project.folders.filter(({ id }) => id !== folder.id);
      }
      project.updatedAt = at;
      return { project, deleted: true };
    },
    async itemCreate(state, input, at) {
      const project = projectIn(state, input), { data } = input;
      const fields = fieldsOf(data?.type, data, limitsNow());
      const folderId = checkParent(project, data.folderId ?? null);
      const item = { id: newId('item'), type: data.type, folderId, ...fields, createdAt: at, updatedAt: at };
      const reference = referenceOf(item);
      if (reference && project.items.some((other) => other.type === item.type && referenceOf(other) === reference)) fail('duplicate');
      if (!(await check(item.type, fields))) fail('reference_not_found');
      project.items.push(item);
      project.updatedAt = at;
      return { project, itemId: item.id };
    },
    async itemUpdate(state, input, at) {
      const project = projectIn(state, input), item = find(project.items, input.itemId, 'item_not_found');
      const { id, type, folderId, createdAt, updatedAt, ...old } = item;
      if (!isObject(input.data)) fail('invalid_input');
      const fields = fieldsOf(type, { ...old, ...input.data }, limitsNow());
      const next = { id, type, folderId, ...fields, createdAt, updatedAt: at }, reference = referenceOf(next);
      if (reference !== referenceOf(item)) {
        if (project.items.some((other) => other !== item && other.type === type && referenceOf(other) === reference)) fail('duplicate');
        if (!(await check(type, fields))) fail('reference_not_found');
      }
      project.items[project.items.indexOf(item)] = next;
      project.updatedAt = at;
      return { project, itemId: id };
    },
    itemMove(state, input, at) {
      const project = projectIn(state, input), item = find(project.items, input.itemId, 'item_not_found');
      if (!isObject(input.data) || input.data.folderId === undefined) fail('invalid_input');
      item.folderId = checkParent(project, input.data.folderId);
      item.updatedAt = project.updatedAt = at;
      return { project };
    },
    itemDelete(state, input, at) {
      const project = projectIn(state, input), item = find(project.items, input.itemId, 'item_not_found');
      project.items.splice(project.items.indexOf(item), 1);
      project.updatedAt = at;
      return { project, deleted: true };
    },
    // One conversation, any number of projects: all of them or none. An item it already has stays in its folder.
    async sessionLink(state, input, at) {
      const sessionId = sessionIn(input), projects = projectsIn(state, input);
      if (!(await check('session', { sessionId }))) fail('reference_not_found');
      for (const project of projects) {
        if (project.items.some((item) => item.type === 'session' && item.sessionId === sessionId)) continue;
        project.items.push({ id: newId('item'), type: 'session', folderId: null, sessionId, createdAt: at, updatedAt: at });
        project.updatedAt = at;
      }
      return { sessionId, projectIds: linkedTo(state, sessionId), changedIds: projects.map(({ id }) => id) };
    },
    sessionUnlink(state, input, at) {
      const sessionId = sessionIn(input), projects = projectsIn(state, input);
      for (const project of projects) {
        project.items = project.items.filter((item) => item.type !== 'session' || item.sessionId !== sessionId);
        project.updatedAt = at;
      }
      return { sessionId, projectIds: linkedTo(state, sessionId), changedIds: projects.map(({ id }) => id) };
    },
  };
  const purging = new Set(['delete', 'folderDelete', 'itemDelete', 'sessionUnlink', 'forget']);

  let work = Promise.resolve();
  function inTurn(run) {
    const next = work.then(run);
    work = next.catch(() => {});
    return next;
  }
  async function commit(op, change) {
    const { state, readOnly } = load();
    if (readOnly) return { errorCode: 'read_only' };
    const draft = structuredClone(state);
    const { project, changedIds, ...rest } = await change(draft);
    if (changedIds && !changedIds.length) return rest;
    try { await write(draft, { purge: purging.has(op) }); } catch { return { errorCode: 'write_failed' }; }
    kept = { state: draft, readOnly: false };
    await applied({ before: state, after: draft });
    changed({ op, projectIds: changedIds ?? [rest.projectId ?? project.id], ...(rest.sessionId && { sessionId: rest.sessionId }) });
    return { ...rest, ...(project && { project: view(project) }) };
  }
  /** Runs one operation; a refusal comes back as { errorCode }. */
  function run(op, input = {}) {
    return inTurn(async () => {
      try {
        if (Object.hasOwn(queries, op)) return queries[op](load().state, input);
        if (!Object.hasOwn(changes, op)) return { errorCode: 'unknown_operation' };
        if (input.data !== undefined && !isObject(input.data)) return { errorCode: 'invalid_input' };
        const result = await commit(op, async (draft) => {
          const done = await changes[op](draft, input, now());
          return op === 'delete' ? { ...done, projectId: input.projectId } : done;
        });
        return result;
      } catch (error) {
        if (error instanceof ProjectError) return { errorCode: error.code };
        throw error;
      }
    });
  }
  /** Takes out references to conversations and pinpoints that are gone. */
  const forget = ({ sessionIds = [], pinpointIds = [] }) => inTurn(() => commit('forget', async (draft) => {
    const at = now(), gone = new Set([...sessionIds, ...pinpointIds]), changedIds = [];
    for (const project of draft.projects) {
      const items = project.items.filter((item) => !['session', 'decision'].includes(item.type) || !gone.has(referenceOf(item)));
      if (items.length === project.items.length) continue;
      Object.assign(project, { items, updatedAt: at });
      changedIds.push(project.id);
    }
    return { changedIds };
  }));
  const state = () => load().state;
  const has = (projectId) => state().projects.some(({ id }) => id === projectId);
  return { run, forget, state, has, exclusive: inTurn, operations: Object.freeze([...Object.keys(queries), ...Object.keys(changes)]) };
}

/** The store on disk: private, atomic writes with a .bak, and what can't be read is kept aside, never overwritten. */
export function projectFile(file, { readJson, writeJson, setAside, log = console.error }) {
  return {
    read() {
      const empty = { version: PROJECTS_VERSION, projects: [] };
      const attempt = (data) => {
        if (Number.isSafeInteger(data?.version) && data.version > PROJECTS_VERSION) return { readOnly: true };
        return readProjects(data);
      };
      const data = readJson(file, { backup: true });
      if (data === null) return { state: empty, readOnly: false };
      let found = attempt(data);
      if (!found) {
        setAside(file);
        found = attempt(readJson(file, { backup: true })); // the file is gone now, so this is its .bak
      }
      if (found?.readOnly) {
        log('[projects] projects.json is newer than this app; not saving projects this run');
        return { state: empty, readOnly: true };
      }
      if (found?.dropped) {
        log(`[projects] ${found.dropped} broken entries in projects.json were left out; the original is kept beside it`);
        setAside(file, { copy: true });
      }
      return { state: found?.state ?? empty, readOnly: false };
    },
    async write(state, { purge = false } = {}) {
      await writeJson(file, state, { backup: !purge, strict: true, ...(purge && { afterWrite: () => writeJson(`${file}.bak`, state, { strict: true }) }) });
    },
  };
}
