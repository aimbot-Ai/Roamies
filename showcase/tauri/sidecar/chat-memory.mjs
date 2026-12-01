import { createHash, randomUUID } from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';
import { knowledgeWords, writeJson } from './store.mjs';
import { redact } from './diagnostics.mjs';

const MAX_NODES = 1200;
const PAGE_SIZE = 20;
const hash = (value) => createHash('sha256').update(JSON.stringify(value)).digest('hex').slice(0, 24);
const epochMs = (value) => Number.isFinite(value) && value >= 0 ? value : null;
const termsOf = (text) => [...new Set(text.normalize('NFKC').toLowerCase().match(/[\p{L}\p{N}]+/gu) ?? [])];
const textOf = (content) => typeof content === 'string' ? content : Array.isArray(content)
  ? content.filter((part) => part?.type === 'text' && !part.attachment && !part.text?.startsWith('[A screenshot was here')).map((part) => part.text).join('\n')
  : '';
// Their own words: without the time stamp before them or the app's notes after them (griffinChars: how long they are).
const visible = (message) => {
  const words = textOf(message.content).replace(/^\[[^\]\n]{1,70}\] /, '');
  return redact(Number.isSafeInteger(message.griffinChars) ? words.slice(0, message.griffinChars) : words).trim().slice(0, 16_000);
};

async function sessionDirectories(dataDir) {
  const active = path.join(dataDir, 'sessions');
  const archive = path.join(active, 'archive');
  const entries = await directoryEntries(archive);
  return [active, ...entries.filter((entry) => entry.isDirectory()).map((entry) => path.join(archive, entry.name))];
}

async function directoryEntries(dir) {
  try { return await fs.readdir(dir, { withFileTypes: true }); }
  catch (error) { if (error.code === 'ENOENT') return []; throw error; }
}

export async function loadChatSessions(dataDir) {
  return (await Promise.all((await sessionDirectories(dataDir)).map((dir) => readSessions(dir)))).flat();
}

async function readSessions(dir, only) {
  let entries;
  try { entries = await fs.readdir(dir, { withFileTypes: true }); }
  catch (error) { if (error.code === 'ENOENT') return []; throw error; }
  const sessions = [];
  for (const entry of entries) {
    if (!entry.isFile() || (only && entry.name !== only) || !/^\d{8}-\d{6}-[a-z0-9]{6}\.json$/.test(entry.name)) continue;
    try {
      const session = JSON.parse(await fs.readFile(path.join(dir, entry.name), 'utf8'));
      if (session?.version !== 1 || session.id !== entry.name.slice(0, -5) || session.kind === 'intro') continue;
      const archive = path.join(dir, `${session.id}.folded.jsonl`);
      const folded = [];
      if (entries.some((item) => item.name === path.basename(archive) && item.isFile())) {
        try {
          const lines = (await fs.readFile(archive, 'utf8')).split('\n');
          for (const line of lines) {
            if (!line) continue;
            try { folded.push(JSON.parse(line)); } catch { /* a partial archive line has no complete message */ }
          }
        } catch { /* an archive may have been pruned during the read */ }
      }
      sessions.push({ ...session, folded });
    } catch { /* unreadable sessions are handled by the session store */ }
  }
  return sessions;
}

function exchanges(messages) {
  const result = [];
  let current = null;
  for (const message of messages) {
    if (message?.role === 'user') {
      current = { source: message, turns: [{ role: 'user', text: visible(message) }] };
      result.push(current);
    } else if (message?.role === 'assistant' && current) {
      const text = visible(message);
      if (text) current.turns.push({ role: 'assistant', text });
    }
  }
  return result.map((exchange) => ({ ...exchange, fingerprint: hash(exchange.turns) }));
}

function merge(older, newer) {
  // A session and its folded archive can briefly overlap, or overlap after an interrupted write.
  let overlap = Math.min(older.length, newer.length);
  const same = (a, b) => a.source.griffinTurnId && b.source.griffinTurnId
    ? a.source.griffinTurnId === b.source.griffinTurnId : a.fingerprint === b.fingerprint;
  while (overlap && !newer.slice(0, overlap).every((entry, index) => same(older[older.length - overlap + index], entry))) overlap--;
  return [...older, ...newer.slice(overlap)];
}

function buildNodes(sessions) {
  const nodes = [];
  for (const session of sessions) {
    if (!session?.id || session.kind === 'intro' || !Array.isArray(session.messages)) continue;
    const counts = new Map(), ids = new Set();
    let previous = null;
    for (const entry of merge(exchanges(session.folded ?? []), exchanges(session.messages))) {
      const { source, turns, fingerprint } = entry;
      const occurrence = counts.get(fingerprint) ?? 0;
      counts.set(fingerprint, occurrence + 1);
      const recorded = typeof source.griffinTurnId === 'string';
      const id = recorded ? source.griffinTurnId : hash([session.id, fingerprint, occurrence]);
      if (ids.has(id)) continue;
      ids.add(id);
      const text = turns[0].text;
      if (!text || /^\(System[, :]/i.test(text) || /^\[Summary of the earlier conversation/i.test(text)) continue;
      const turnAt = recorded ? epochMs(source.griffinAt) : null;
      const node = {
        id, startedAt: turnAt ?? epochMs(session.startedAt), updatedAt: turnAt ?? epochMs(session.lastActiveAt),
        dateSource: turnAt == null ? 'session' : 'turn',
        archivedAt: epochMs(source.at), title: text.slice(0, 100), snippet: (turns.at(-1)?.text ?? text).slice(0, 240),
        contextRefs: [{ type: 'conversation', id: session.id }],
        turns, connections: [],
      };
      if (previous) {
        previous.connections.push({ type: 'same_conversation', nodeId: node.id, evidence: session.id });
        node.connections.push({ type: 'same_conversation', nodeId: previous.id, evidence: session.id });
      }
      previous = node;
      nodes.push(node);
    }
  }
  nodes.sort((a, b) => (b.updatedAt ?? 0) - (a.updatedAt ?? 0) || a.id.localeCompare(b.id));
  return nodes;
}

const sessionName = /^\d{8}-\d{6}-[a-z0-9]{6}\.json$/;
const indexVersion = 1;
const statKey = async (file) => {
  try {
    const { size, mtimeMs, ctimeMs } = await fs.stat(file);
    return [size, mtimeMs, ctimeMs];
  } catch (error) { if (error.code === 'ENOENT') return null; throw error; }
};

function diskIndex(dataDir, limit) {
  const root = path.join(dataDir, 'sessions');
  const cache = path.join(dataDir, 'chat-search-v1');
  const locations = new Map();
  const bySession = new Map();
  const nodes = new Map(), topics = new Map(), resident = new Map();
  let ready = false;

  function remember(row) {
    resident.delete(row.id);
    resident.set(row.id, row);
    if (resident.size > limit) resident.delete(resident.keys().next().value);
    return row;
  }

  async function readRecord(name, fingerprint) {
    let record;
    try { record = JSON.parse(await fs.readFile(path.join(cache, name), 'utf8')); }
    catch (error) { if (error.code && error.code !== 'ENOENT') throw error; }
    return record?.version === indexVersion && record.fingerprint === fingerprint &&
      Array.isArray(record.nodes) && record.checksum === hash(record.nodes) ? record : null;
  }

  async function update(name) {
    const dirs = locations.get(name) ?? [root, path.join(root, 'archive', name.slice(0, -5))];
    const fingerprint = hash(await Promise.all(dirs.map(async (dir) => [
      path.relative(root, dir), await statKey(path.join(dir, name)),
      await statKey(path.join(dir, name.replace(/\.json$/, '.folded.jsonl'))),
    ])));
    const file = path.join(cache, name);
    let record = await readRecord(name, fingerprint);
    if (!record) {
      const sessions = (await Promise.all([...dirs].reverse().map((dir) => readSessions(dir, name)))).flat();
      const rows = [...new Map(buildNodes(sessions).map((node) => [node.id, node])).values()];
      record = { version: indexVersion, fingerprint, nodes: rows, checksum: hash(rows) };
      if (rows.length) await writeJson(file, record, { strict: true });
      else await fs.unlink(file).catch((error) => { if (error.code !== 'ENOENT') throw error; });
    }
    for (const id of bySession.get(name)?.ids ?? []) {
      resident.delete(id);
      for (const term of nodes.get(id)?.terms ?? []) {
        const posting = topics.get(term);
        posting.delete(id);
        if (!posting.size) topics.delete(term);
      }
      nodes.delete(id);
    }
    if (record.nodes.length) bySession.set(name, { fingerprint, ids: record.nodes.map(({ id }) => id) });
    else bySession.delete(name);
    for (const row of record.nodes) {
      const { turns, ...summary } = row;
      const terms = [...knowledgeWords(turns[0].text)].filter((term) => term.length >= 4);
      for (const term of terms) {
        if (!topics.has(term)) topics.set(term, new Set());
        topics.get(term).add(row.id);
      }
      nodes.set(row.id, { name, summary, terms, text: turns.map((turn) => turn.text).join('\n').normalize('NFKC').toLowerCase() });
    }
  }

  async function get(id) {
    if (resident.has(id)) return remember(resident.get(id));
    const entry = nodes.get(id);
    if (!entry) return null;
    const { name } = entry;
    const session = bySession.get(name);
    const record = await readRecord(name, session.fingerprint);
    if (nodes.get(id) !== entry) return null;
    const row = record?.nodes.find((node) => node.id === id);
    return row ? remember(row) : null;
  }

  return async (changed) => {
    if (!ready || changed.has(null)) {
      locations.clear();
      for (const dir of await sessionDirectories(dataDir)) {
        for (const entry of await directoryEntries(dir)) {
          if (!entry.isFile() || !sessionName.test(entry.name)) continue;
          const dirs = locations.get(entry.name) ?? [root, path.join(root, 'archive', entry.name.slice(0, -5))];
          if (!dirs.includes(dir)) dirs.push(dir);
          locations.set(entry.name, dirs);
        }
      }
      for (const name of new Set([...locations.keys(), ...bySession.keys(), ...(await directoryEntries(cache))
        .filter((entry) => entry.isFile() && sessionName.test(entry.name)).map((entry) => entry.name)])) await update(name);
      ready = true;
    } else {
      for (const id of changed) if (sessionName.test(`${id}.json`)) await update(`${id}.json`);
    }
    return { nodes, topics, get, ids: (id) => bySession.get(`${id}.json`)?.ids ?? [] };
  };
}

function connectTopics(node, { nodes, topics }) {
  const session = node.contextRefs[0].id;
  const scores = new Map();
  for (const term of nodes.get(node.id)?.terms ?? []) {
    const posting = topics.get(term);
    if (posting.size > 100) continue;
    for (const id of posting) {
      if (nodes.get(id).summary.contextRefs[0].id !== session) scores.set(id, (scores.get(id) ?? 0) + 1);
    }
  }
  const links = [...scores].filter(([, score]) => score >= 2)
    .sort(([a, scoreA], [b, scoreB]) => scoreB - scoreA || a.localeCompare(b)).slice(0, 8);
  return { ...node, connections: [...node.connections, ...links.map(([nodeId]) => ({
    type: 'shared_topic', nodeId, evidence: nodes.get(nodeId).summary.contextRefs[0].id,
  }))] };
}

export function createChatMemory(load, { dataDir, activeNodes = Number(process.env.GRIFFIN_ACTIVE_NODES || MAX_NODES) } = {}) {
  const hotLimit = Number.isSafeInteger(activeNodes) && activeNodes > 0 ? activeNodes : MAX_NODES;
  let revision = 0, current, queued = Promise.resolve();
  const changed = new Set();
  const cursorEpoch = randomUUID();
  const refresh = dataDir && diskIndex(dataDir, hotLimit);
  const invalidate = (id = null) => { revision++; changed.add(id); current = null; };
  async function index() {
    const rev = revision;
    if (!current && refresh) {
      const batch = new Set(changed);
      changed.clear();
      current = queued.then(() => refresh(batch)).then((disk) => ({ disk }));
      queued = current.catch(() => { changed.add(null); });
    }
    current ??= Promise.resolve().then(load).then((sessions) => {
      const nodes = buildNodes(sessions);
      const hot = new Map(nodes.slice(0, hotLimit).map((node) => [node.id, node]));
      const searchable = new Map(nodes.map(({ turns, ...summary }) => [
        summary.id, { summary, text: turns.map((turn) => turn.text).join('\n').toLowerCase() },
      ]));
      return { hot, searchable };
    });
    const pending = current;
    let data;
    try { data = await pending; } catch (error) { if (current === pending) current = null; throw error; }
    return rev === revision ? { ...data, rev } : index();
  }
  async function search({ query, from, to, cursor }) {
    const words = typeof query === 'string' ? termsOf(query.slice(0, 240)) : [];
    if (!words.length) return { items: [] };
    const data = await index();
    const { searchable, rev } = data;
    const token = hash([cursorEpoch, rev, words, from, to]);
    const offset = cursor == null ? 0 : Number(String(cursor).split('.')[1]);
    if (!Number.isSafeInteger(offset) || offset < 0 || (cursor != null && cursor !== `${token}.${offset}`)) {
      return { items: [], errorCode: 'stale_cursor' };
    }
    const matches = [];
    for (const { summary: node, text } of (searchable ?? data.disk.nodes).values()) {
      if (epochMs(from) != null && (node.startedAt ?? -1) < from) continue;
      if (epochMs(to) != null && (node.startedAt ?? Infinity) > to) continue;
      const title = node.title.toLowerCase();
      if (!words.every((word) => text.includes(word))) continue;
      matches.push({ node, score: words.reduce((score, word) => score + (title.includes(word) ? 3 : 1), 0) });
    }
    matches.sort((a, b) => b.score - a.score || (b.node.updatedAt ?? 0) - (a.node.updatedAt ?? 0) || a.node.id.localeCompare(b.node.id));
    return {
      items: matches.slice(offset, offset + PAGE_SIZE).map(({ node }) => data.disk ? connectTopics(node, data.disk) : node),
      ...(offset + PAGE_SIZE < matches.length ? { nextCursor: `${token}.${offset + PAGE_SIZE}` } : {}),
    };
  }
  async function get(id) {
    const { hot, searchable, rev, disk } = await index();
    if (disk) {
      const row = await disk.get(id);
      if (rev !== revision) return get(id);
      const name = disk.nodes.get(id)?.name;
      if (!row && name) {
        invalidate(name.slice(0, -5));
        const refreshed = (await index()).disk;
        const repaired = await refreshed.get(id);
        return repaired ? connectTopics(repaired, refreshed) : null;
      }
      return row ? connectTopics(row, disk) : null;
    }
    if (hot.has(id)) return hot.get(id);
    const row = searchable.get(id);
    if (!row) return null;
    const sessionId = row.summary.contextRefs[0].id;
    const sessions = await load();
    if (rev !== revision) return get(id);
    return buildNodes(sessions.filter((session) => session.id === sessionId)).find((node) => node.id === id) ?? null;
  }
  async function recent(limit) {
    const { disk, searchable } = await index();
    const rows = disk?.nodes ?? searchable;
    return [...rows.values()].map(({ summary }) => summary)
      .sort((a, b) => (b.updatedAt ?? 0) - (a.updatedAt ?? 0)).slice(0, limit);
  }
  return { search, get, recent, invalidate,
    async conversationNodeIds(id) { return (await index()).disk?.ids(id) ?? []; },
    async update(id) { invalidate(id); await index(); } };
}
