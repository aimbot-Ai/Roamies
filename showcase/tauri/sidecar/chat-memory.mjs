import { createHash } from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';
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

export async function loadChatSessions(dataDir) {
  const dir = path.join(dataDir, 'sessions');
  let entries;
  try { entries = await fs.readdir(dir, { withFileTypes: true }); }
  catch (error) { if (error.code === 'ENOENT') return []; throw error; }
  const sessions = [];
  for (const entry of entries) {
    if (!entry.isFile() || !/^\d{8}-\d{6}-[a-z0-9]{6}\.json$/.test(entry.name)) continue;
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
  return nodes.slice(0, MAX_NODES);
}

export function createChatMemory(load) {
  let revision = 0, current;
  const invalidate = () => { revision++; current = null; };
  async function index() {
    const rev = revision;
    current ??= Promise.resolve().then(load).then((sessions) => {
      const nodes = new Map(buildNodes(sessions).map((node) => [node.id, node]));
      for (const node of nodes.values()) node.connections = node.connections.filter(({ nodeId }) => nodes.has(nodeId));
      return nodes;
    });
    const pending = current;
    let nodes;
    try { nodes = await pending; } catch (error) { if (current === pending) current = null; throw error; }
    return rev === revision ? { nodes, rev } : index();
  }
  async function search({ query, from, to, cursor }) {
    const words = typeof query === 'string' ? termsOf(query.slice(0, 240)) : [];
    if (!words.length) return { items: [] };
    const { nodes, rev } = await index();
    const token = hash([rev, words, from, to]);
    const offset = cursor == null ? 0 : Number(String(cursor).split('.')[1]);
    if (!Number.isSafeInteger(offset) || offset < 0 || (cursor != null && cursor !== `${token}.${offset}`)) {
      return { items: [], errorCode: 'stale_cursor' };
    }
    const matches = [];
    for (const node of nodes.values()) {
      if (epochMs(from) != null && (node.startedAt ?? -1) < from) continue;
      if (epochMs(to) != null && (node.startedAt ?? Infinity) > to) continue;
      const title = node.title.toLowerCase(), text = node.turns.map((turn) => turn.text).join('\n').toLowerCase();
      if (!words.every((word) => text.includes(word))) continue;
      matches.push({ node, score: words.reduce((score, word) => score + (title.includes(word) ? 3 : 1), 0) });
    }
    matches.sort((a, b) => b.score - a.score || (b.node.updatedAt ?? 0) - (a.node.updatedAt ?? 0) || a.node.id.localeCompare(b.node.id));
    return {
      items: matches.slice(offset, offset + PAGE_SIZE).map(({ node: { turns, ...summary } }) => summary),
      ...(offset + PAGE_SIZE < matches.length ? { nextCursor: `${token}.${offset + PAGE_SIZE}` } : {}),
    };
  }
  async function get(id) { return (await index()).nodes.get(id) ?? null; }
  return { search, get, invalidate };
}
