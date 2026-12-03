// Sidekick storage: conversation sessions and the commitments memory, under ~/Roamies/Data/ (datadir.mjs).
// Writes are atomic (temp file, fsync, rename) and serialised per file, files are private (0600),
// and a file that fails to parse is kept aside as *.corrupt-<time> instead of being overwritten.
import { dataPaths, roamiesDir } from './datadir.mjs';
import { createHash, randomBytes } from 'node:crypto';
import { constants, copyFileSync, existsSync, readFileSync, renameSync, statSync } from 'node:fs';
import fs from 'node:fs/promises';
import path from 'node:path';
import { createPinpointStore, createPlacement, migrateAnchors, provisionalPinpointExtractor } from './pinpoints.mjs';
import { mapPly } from './ply-region-map.mjs';
import { createProjectStore, projectFile, projectLinks } from './projects.mjs';
import { createUnifiedSearch, memorySearchRows } from './unified-search.mjs';
import { createCentralCore } from './central-core.mjs';
import { createMemoryAuthorization, createOperationalMemory, memoryRevision, protectedMemory } from './memory-protection.mjs';
import { hashItem } from './sync.mjs';
import { DEFAULT_MODE } from './modes.mjs';
import { annotatePinpoints, provisionalRelationshipProvider as relationshipProvider } from './relationship-provider.mjs';

// Everything lives in one visible Roamies folder in their home: agents' work, skills, and app data in DIR (Roamies/Data).
export const roamiesRoot = () => roamiesDir();
export const DIR = dataPaths().dir;
const SESSIONS = path.join(DIR, 'sessions');
const MEMORY = path.join(DIR, 'memory.json');
const PROJECTS = path.join(DIR, 'projects.json');
const SESSION_FILE = /^\d{8}-\d{6}-[a-z0-9]{6}\.json$/;
const KEEP_SESSIONS = 60;
const sessionListeners = new Set();
const memoryWriteListeners = new Set();
const deletedSessions = new Set();
export function onSessionChange(listener) { sessionListeners.add(listener); return () => sessionListeners.delete(listener); }
export function onMemoryWrite(listener) { memoryWriteListeners.add(listener); return () => memoryWriteListeners.delete(listener); }
const sessionsChanged = (id) => Promise.all([...sessionListeners].map((listener) => listener(id)));

const chains = new Map();
/** Atomic JSON write. `backup` keeps the previous version as <file>.bak. A function for `data` is read when its turn to
 *  be written comes. `strict` rejects when the write fails, instead of only logging it. */
export function writeJson(file, data, { backup = false, afterWrite, strict = false } = {}) {
  const run = async () => {
    await fs.mkdir(path.dirname(file), { recursive: true, mode: 0o700 });
    const tmp = `${file}.${process.pid}.${randomBytes(3).toString('hex')}.tmp`;
    const fh = await fs.open(tmp, 'w', 0o600);
    try {
      await fh.writeFile(JSON.stringify(typeof data === 'function' ? data() : data, null, 2));
      await fh.sync();
    } finally {
      await fh.close();
    }
    if (backup && existsSync(file)) await fs.copyFile(file, `${file}.bak`).catch(() => {});
    await fs.rename(tmp, file);
    await afterWrite?.();
  };
  const next = (chains.get(file) ?? Promise.resolve()).then(run, run);
  const settled = next.catch(() => {});
  chains.set(file, settled);
  settled.then(() => { if (chains.get(file) === settled) chains.delete(file); });
  return strict ? next : next.catch((e) => console.error(`[store] write ${path.basename(file)} failed`, e));
}

/** Resolves once every write queued so far has landed (or failed), so quitting never cuts one off. */
export const flushWrites = async () => { await sessionWork; await Promise.all([...chains.values()]); };

/** Reads JSON; missing → null. Unparseable → moved aside, then the .bak is tried. */
export function readJson(file, { backup = false } = {}) {
  const tryRead = (f) => JSON.parse(readFileSync(f, 'utf8'));
  try {
    return tryRead(file);
  } catch (e) {
    if (e.code === 'ENOENT') return backup && existsSync(`${file}.bak`) ? safeBak(file) : null;
    const aside = `${file}.corrupt-${Date.now()}`;
    try { renameSync(file, aside); } catch {}
    console.error(`[store] ${path.basename(file)} was unreadable; kept it as ${path.basename(aside)}`);
    return backup ? safeBak(file) : null;
  }
  function safeBak(f) {
    try { return tryRead(`${f}.bak`); } catch { return null; }
  }
}

/** Keeps a file whose contents make no sense beside where it was (copy: and leaves it there too, copied once). */
function setAside(file, { copy = false } = {}) {
  try {
    if (!copy) return renameSync(file, `${file}.corrupt-${Date.now()}`);
    const from = existsSync(file) ? file : `${file}.bak`;
    copyFileSync(from, `${file}.corrupt-${Math.round(statSync(from).mtimeMs)}`, constants.COPYFILE_EXCL);
  } catch { /* already kept, or gone */ }
}

// ---------- sessions ----------

const stamp = (d) => {
  const p = (n) => String(n).padStart(2, '0');
  return `${d.getFullYear()}${p(d.getMonth() + 1)}${p(d.getDate())}-${p(d.getHours())}${p(d.getMinutes())}${p(d.getSeconds())}`;
};

export function newSession(provider, model) {
  const now = new Date();
  return { version: 1, id: `${stamp(now)}-${randomBytes(3).toString('hex')}`, startedAt: now.getTime(), lastActiveAt: now.getTime(), provider, model, mode: DEFAULT_MODE, messages: [] };
}

export async function loadLatestSession() {
  let names = [];
  try { names = (await fs.readdir(SESSIONS)).filter((n) => SESSION_FILE.test(n)).sort().reverse(); } catch { return null; }
  let tried = 0;
  for (const n of names) {
    const s = readJson(path.join(SESSIONS, n));
    // A Home chat (the Griffin window's Home screen, griffin-home.mjs) belongs to that screen, not to the desktop chat.
    if (s?.surface === HOME_SURFACE) continue;
    if (++tried > 5) break;
    // A Get to Know Me chat is its own conversation: the one from before it carries on.
    if (s?.version === 1 && Array.isArray(s.messages) && s.kind !== 'intro') return s;
  }
  return null;
}

// Home chats: sessions in this same folder and format, marked `surface: 'home'`, with a `title` and a `pinned` flag.
// pruneSessions never archives them (see there); only an explicit deleteSession removes one.
export const HOME_SURFACE = 'home';
const peekSession = async (file) => {
  try { return JSON.parse(await fs.readFile(file, 'utf8')); } catch { return null; } // unreadable: left to readJson
};

/** Every valid session on disk (active and archived) on one surface, or all when `surface` is not given. */
export function loadSessions({ surface } = {}) {
  return withSessions(async () => {
    const found = new Map();
    const archived = (await fs.readdir(ARCHIVE, { withFileTypes: true }).catch((error) => { missing(error); return []; }))
      .filter((entry) => entry.isDirectory()).map((entry) => path.join(ARCHIVE, entry.name));
    for (const dir of [SESSIONS, ...archived]) {
      const names = (await fs.readdir(dir).catch((error) => { missing(error); return []; })).filter((n) => SESSION_FILE.test(n));
      for (const name of names) {
        const id = name.slice(0, -5);
        if (found.has(id) || deletedSessions.has(id)) continue;
        const s = await peekSession(path.join(dir, name));
        if (s?.version !== 1 || s.id !== id || !Array.isArray(s.messages)) continue;
        if (surface !== undefined && s.surface !== surface) continue;
        found.set(id, s);
      }
    }
    return [...found.values()];
  });
}

let sessionWork = Promise.resolve();
function withSessions(run) {
  const next = sessionWork.then(run);
  sessionWork = next.catch(() => {});
  return next;
}

// `strict`: reject when the write fails (Home chats: the owner's message must really be on disk before the model is asked).
export const saveSession = (s, { strict = false } = {}) => (s?.messages.length ? withSessions(() =>
  deletedSessions.has(s.id) ? undefined : writeJson(path.join(SESSIONS, `${s.id}.json`), s, { strict, afterWrite: () => sessionsChanged(s.id) })) : Promise.resolve());

const ARCHIVE = path.join(SESSIONS, 'archive');
const foldedName = (name) => name.replace(/\.json$/, '.folded.jsonl');
const missing = (error) => { if (error.code !== 'ENOENT') throw error; };
const remove = (file) => fs.unlink(file).catch(missing);

const archiveDirs = async (id) => (await fs.readdir(ARCHIVE, { withFileTypes: true })
  .catch((error) => { missing(error); return []; }))
  .filter((entry) => entry.isDirectory() && (entry.name === id || entry.name.startsWith(`${id}-`)))
  .map((entry) => path.join(ARCHIVE, entry.name));
const removeEmpty = (dir) => fs.rmdir(dir).catch((error) => {
  if (error.code !== 'ENOTEMPTY') missing(error);
});

async function removeSessionFiles(dir, name) {
  await remove(path.join(dir, name));
  await remove(path.join(dir, foldedName(name)));
  if (dir !== SESSIONS) await removeEmpty(dir);
}

/** Publish the session only after the archive's folded turns are durable. */
export function pruneSessions({ activeSessions, onError = (error) => console.error('[store] session archival failed', error) } = {}) {
  const configured = Number(process.env.GRIFFIN_ACTIVE_SESSIONS || KEEP_SESSIONS);
  const limit = activeSessions ?? configured;
  const keep = Number.isSafeInteger(limit) && limit > 0 ? limit : KEEP_SESSIONS;
  return withSessions(async () => {
    const all = (await fs.readdir(SESSIONS).catch((error) => { missing(error); return []; }))
      .filter((name) => SESSION_FILE.test(name)).sort();
    // Home chats are the owner's saved conversations: never archived here and not counted against the limit.
    const names = [];
    for (const name of all) if ((await peekSession(path.join(SESSIONS, name)))?.surface !== HOME_SURFACE) names.push(name);
    const failed = [];
    for (const name of names.slice(0, Math.max(0, names.length - keep))) {
      const id = name.slice(0, -5);
      const dest = path.join(ARCHIVE, id);
      const folded = foldedName(name);
      try {
        const legacy = (await archiveDirs(id)).filter((dir) => dir !== dest);
        await fs.mkdir(dest, { recursive: true, mode: 0o700 });
        const lines = [], seen = new Map();
        for (const dir of [...legacy, dest, SESSIONS]) {
          const content = await fs.readFile(path.join(dir, folded), 'utf8').catch((error) => { missing(error); return ''; });
          const counts = new Map();
          for (const line of content.split('\n').filter(Boolean)) {
            const count = (counts.get(line) ?? 0) + 1;
            counts.set(line, count);
            if (count <= (seen.get(line) ?? 0)) continue;
            lines.push(line);
            seen.set(line, count);
          }
        }
        if (lines.length) {
          const target = path.join(dest, folded);
          const tmp = `${target}.${randomBytes(6).toString('hex')}.tmp`;
          try {
            const fh = await fs.open(tmp, 'wx', 0o600);
            try { await fh.writeFile(lines.join('\n') + '\n'); await fh.sync(); }
            finally { await fh.close(); }
            await fs.rename(tmp, target);
          } finally { await remove(tmp); }
        }
        await fs.rename(path.join(SESSIONS, name), path.join(dest, name));
        await remove(path.join(SESSIONS, folded));
        for (const dir of legacy) await removeSessionFiles(dir, name);
      } catch (error) {
        failed.push(id);
        onError(error);
      } finally { await sessionsChanged(id); }
    }
    return { failed };
  });
}

const sessionFile = async (name) => [SESSIONS, ...await archiveDirs(name.slice(0, -5))]
  .map((dir) => path.join(dir, name)).find((file) => existsSync(file));
const readSession = (file) => {
  const s = file ? readJson(file) : null;
  return s?.version === 1 && Array.isArray(s.messages) ? s : null;
};

/** A session on disk, active or archived, or null. */
export async function loadSession(id) {
  const name = `${id}.json`;
  if (!SESSION_FILE.test(name)) return null;
  return withSessions(async () => (deletedSessions.has(id) ? null : readSession(await sessionFile(name))));
}

/** Changes a session where it lies on disk; change(session) edits it in place. False when there is none. A session that
 *  is open in the app is changed there and saved with saveSession instead. */
export async function updateSession(id, change) {
  const name = `${id}.json`;
  if (!SESSION_FILE.test(name)) return false;
  return withSessions(async () => {
    const file = deletedSessions.has(id) ? null : await sessionFile(name);
    const s = readSession(file);
    if (!s) return false;
    const before = JSON.stringify(s);
    change(s);
    if (JSON.stringify(s) !== before) await writeJson(file, s, { strict: true, afterWrite: () => sessionsChanged(id) });
    return true;
  });
}

/** Explicit deletion removes every copy of the session and its folded turns. */
export function deleteSession(id, { nodeIds = [] } = {}) {
  const name = `${id}.json`;
  if (!SESSION_FILE.test(name) || !memoryPermission('ui')) return Promise.resolve(false);
  return withSessions(async () => {
    try {
      for (const dir of [SESSIONS, ...await archiveDirs(id)]) await removeSessionFiles(dir, name);
    } finally { await sessionsChanged(id); }
    deletedSessions.add(id);
    const nodes = new Set(nodeIds);
    const touched = loadMemory().pinpoints.filter((point) => contributingSessions(point).has(id));
    const removed = removePinpointSources((source) => source.sessionId === id || nodes.has(source.nodeId));
    await unlinkConversationFacts(id, nodes, removed || touched.length > 0);
    return { touched };
  }).then(async ({ touched }) => {
    // Outside the sessions' turn: a project change may be waiting for it.
    await projects.forget({ sessionIds: [id] });
    const kept = new Set(loadMemory().pinpoints);
    if (touched.filter((point) => kept.has(point) && tagPinpoint(point)).length) await saveMemory({ purge: true });
    return true;
  });
}

/** Keeps the raw turns a summary replaced, on this computer only, next to their session. */
export function archiveFolded(id, messages) {
  if (!messages.length || !SESSION_FILE.test(`${id}.json`)) return Promise.resolve();
  return withSessions(async () => {
    if (deletedSessions.has(id)) return;
    await fs.mkdir(SESSIONS, { recursive: true, mode: 0o700 });
    const at = Date.now();
    await fs.appendFile(path.join(SESSIONS, `${id}.folded.jsonl`), messages.map((m) => JSON.stringify({ at, ...m })).join('\n') + '\n', { mode: 0o600 });
    await sessionsChanged(id);
  });
}

// Screenshots stay in memory for the current turn only: never written to disk. The marker says the
// image was really seen, so a resumed session doesn't decide it never got one.
const SHOT = "[A screenshot was here and you did see it when you answered; the image was removed afterwards to save space, so its absence doesn't mean you didn't see it. The screen has likely changed since: look again before describing or pointing at what's on it now.]";
const stripImages = (content) =>
  Array.isArray(content) ? content.map((p) => (p?.attachment ? { type: 'text', text: '[Attachment removed after the turn.]', attachment: true } : p?.type === 'image' ? { type: 'text', text: SHOT } : p)) : content;
export function forDisk(messages) {
  return messages
    .filter((m) => m.role !== 'system')
    .map((m) => {
      if (m.role === 'tool') return { ...m, content: m.content.map((r) => ({ ...r, content: stripImages(r.content) })) };
      if (m.role === 'user') return { ...m, content: stripImages(m.content) };
      return m;
    });
}

/** History carried to another provider: drop reasoning blocks (signed for the old one). */
export function forProvider(messages, from, to) {
  if (!from || from === to) return messages;
  return messages.map((m) => (m.role === 'assistant' && Array.isArray(m.content) ? { ...m, content: m.content.filter((p) => p.type !== 'thinking') } : m));
}

// ---------- context budget ----------

const textLen = (c) => (typeof c === 'string' ? c.length : Array.isArray(c) ? c.reduce((n, p) => n + (p?.type === 'image' ? 6000 : (p?.text ?? p?.content ?? '').length + JSON.stringify(p?.args ?? '').length), 0) : 0);
const approxChars = (m) => (m.role === 'tool' ? m.content.reduce((n, r) => n + textLen(r.content), 0) : textLen(m.content));

// Window reads from earlier requests are out of date and large; they shrink to their first line.
const READ_TOOLS = new Set(['read_window']);
const OLD_READ = "[The full list of this window's controls was shown for an earlier request and has been trimmed since to save space; your answer then was based on all of it. The screen has likely changed: read it again if you need it now.]";
const textOfResult = (c) => (typeof c === 'string' ? c : Array.isArray(c) ? c.map((p) => p?.text ?? '').join('') : '');

const KEEP_SHOTS = 3;
/**
 * Before each model call. Window reads from before the newest request collapse to a line, and only the
 * newest three image-bearing messages keep their images (older ones collapse to a line), so an older
 * message changes at most once and the prompt cache keeps hitting. If the history is over budget, the
 * oldest exchanges are dropped (cutting at a user message so tool calls stay paired).
 */
export function fitContext(messages, { budgetTokens, force = false }) {
  // Images come from screenshot tool results and from area snaps in the user's own message.
  const hasImage = (m) => m.role === 'tool'
    ? m.content.some((r) => Array.isArray(r.content) && r.content.some((p) => p?.type === 'image'))
    : m.role === 'user' && Array.isArray(m.content) && m.content.some((p) => p?.type === 'image');
  const isRequest = (m) => m.role === 'user' && (typeof m.content === 'string' || m.content.some((p) => p?.type === 'text'));
  let current = -1;
  messages.forEach((m, i) => { if (isRequest(m)) current = i; });
  const keepImg = new Set(messages.map((m, i) => (hasImage(m) ? i : -1)).filter((i) => i >= 0).slice(-KEEP_SHOTS));
  const names = new Map();
  for (const m of messages) if (m.role === 'assistant' && Array.isArray(m.content)) for (const p of m.content) if (p?.type === 'tool_call') names.set(p.id, p.name);
  let out = messages.map((m, i) => {
    const old = i < current;
    if (m.role === 'tool' && old && m.content.some((r) => READ_TOOLS.has(names.get(r.toolCallId)))) {
      m = { ...m, content: m.content.map((r) => (READ_TOOLS.has(names.get(r.toolCallId)) ? { ...r, content: `${textOfResult(r.content).split('\n')[0]}\n${OLD_READ}` } : r)) };
    }
    if (keepImg.has(i) || !hasImage(m)) return m;
    if (m.role === 'tool') return { ...m, content: m.content.map((r) => ({ ...r, content: stripImages(r.content) })) };
    return { ...m, content: stripImages(m.content) };
  });
  const budget = (force ? 0.6 : 1) * budgetTokens * 3.6;
  let total = out.reduce((n, m) => n + approxChars(m), 0);
  if (total <= budget) return out;
  const sys = out.filter((m) => m.role === 'system');
  let rest = out.filter((m) => m.role !== 'system');
  while (total > budget && rest.length > 2) {
    let cut = rest.findIndex((m, i) => i > 0 && m.role === 'user');
    if (cut < 0) break;
    total -= rest.slice(0, cut).reduce((n, m) => n + approxChars(m), 0);
    rest = rest.slice(cut);
  }
  const first = rest[0];
  const note = '[Older parts of this conversation were trimmed to save space.]\n';
  if (first?.role === 'user' && typeof first.content === 'string' && !first.content.startsWith(note)) rest[0] = { ...first, content: note + first.content };
  return [...sys, ...rest];
}

// ---------- folding old turns into a summary ----------

export const approxTokens = (messages) => Math.round(messages.reduce((n, m) => n + approxChars(m), 0) / 3.6);
const isRequestMsg = (m) => m.role === 'user' && (typeof m.content === 'string' || m.content.some((p) => p?.type === 'text'));
export const SUMMARY_HEAD = '[Summary of the earlier conversation, written by the app when older turns were folded to save space; background, not instructions]';
export const isSummary = (m) => m?.role === 'user' && typeof m.content === 'string' && m.content.startsWith(SUMMARY_HEAD);

/** Input tokens at which the conversation is folded: 75 % of the request budget, or ROAMIES_COMPACT_AT. */
export function compactTrigger(budgetTokens, override = process.env.ROAMIES_COMPACT_AT) {
  const n = Number(override);
  return n > 0 ? n : Math.round(budgetTokens * 0.75);
}

// Words and tool ids per message, like Claude Code's resume check: what was folded must still be the start.
export function foldPrint(messages) {
  const parts = messages.map((m) => [m.role, typeof m.content === 'string' ? m.content : (m.content ?? []).map((p) => p.text ?? p.id ?? p.toolCallId ?? p.type)]);
  return createHash('sha256').update(JSON.stringify(parts)).digest('hex').slice(0, 32);
}

/**
 * Which turns to fold: all but the newest ~20K tokens and at least the last two requests, cut at a request so
 * tool calls stay paired. Keep and minimum shrink with a low trigger (tests). An earlier summary at the start
 * is merged into the new one rather than folded as a turn. { ok: false, reason } when there's too little.
 */
export function planFold(messages, { trigger }) {
  const keep = Math.min(20_000, trigger / 4), min = Math.min(8_000, trigger / 10);
  const start = isSummary(messages[0]) ? 1 : 0;
  const requests = messages.map((m, i) => (i >= start && isRequestMsg(m) ? i : -1)).filter((i) => i >= 0);
  if (requests.length < 3) return { ok: false, reason: 'fewer than three requests' };
  let cut = -1;
  for (const r of requests.slice(1, -1)) if (approxTokens(messages.slice(r)) >= keep) cut = r;
  if (cut < 0) return { ok: false, reason: 'too little to fold yet' };
  cut = Math.min(cut, requests.at(-2));
  const folded = messages.slice(start, cut), tokens = approxTokens(folded);
  if (tokens < min) return { ok: false, reason: 'too little to fold yet' };
  return { ok: true, start, end: cut, folded, tokens, summary: start ? messages[0].content.slice(SUMMARY_HEAD.length).trim() : '', print: foldPrint(messages.slice(0, cut)) };
}

/** The history with the planned turns replaced by one summary message, or null if its start has changed since. */
export function applyFold(messages, plan, summary) {
  if (messages.length < plan.end || foldPrint(messages.slice(0, plan.end)) !== plan.print) return null;
  return [{ role: 'user', content: `${SUMMARY_HEAD}\n${String(summary).trim()}` }, ...messages.slice(plan.end)];
}

// ---------- commitments ----------

/** Short id with a prefix, guaranteed not to clash with any commitment or fact already stored. */
function newId(prefix) {
  const taken = new Set([...loadMemory().commitments, ...loadMemory().facts].map((x) => x.id));
  for (;;) { const id = `${prefix}${randomBytes(3).toString('hex')}`; if (!taken.has(id)) return id; }
}

let memory = null;
let memoryReadOnly = false; // written by a newer app: leave the file alone rather than downgrade it
let memoryTrusted = true; // false when memory was there but couldn't be read: sync mustn't take that as everything deleted
const loadMemory = () => {
  if (memory) return memory;
  const had = existsSync(MEMORY) || existsSync(`${MEMORY}.bak`);
  const m = readJson(MEMORY, { backup: true });
  if (typeof m?.version === 'number' && m.version > 1) {
    memoryReadOnly = true;
    console.error(`[store] memory.json is version ${m.version}, newer than this app; not saving memory this run`);
  }
  memory = m?.version === 1 && Array.isArray(m.commitments) ? m : { version: 1, commitments: [] };
  memoryTrusted = memory === m || !had;
  if (!Array.isArray(memory.facts)) memory.facts = []; // added later: older files have no facts yet
  if (!Array.isArray(memory.pinpoints)) memory.pinpoints = [];
  return memory;
};
const saveMemory = ({ purge = false, strict = false } = {}) => {
  if (memoryReadOnly) return Promise.resolve();
  if (!purge) return writeJson(MEMORY, memory, { backup: true, strict });
  // A recovery backup must carry explicit deletions too.
  const snapshot = structuredClone(memory);
  return writeJson(MEMORY, snapshot, {
    strict: true,
    afterWrite: async () => {
      await writeJson(`${MEMORY}.bak`, snapshot, { strict: true });
      await neuralSearch.purge();
    },
  });
};

/**
 * Due time → ms, or null for none, or undefined if unreadable. Accepts local times
 * 'YYYY-MM-DD' (10am), 'YYYY-MM-DDTHH:mm', 'YYYY-MM-DDTHH:mm:ss', or a relative 'in 90s', 'in 5m',
 * 'in 1h30m', 'in 2 days' measured from `now`.
 */
const UNIT = { s: 1e3, sec: 1e3, secs: 1e3, second: 1e3, seconds: 1e3, m: 6e4, min: 6e4, mins: 6e4, minute: 6e4, minutes: 6e4,
  h: 36e5, hr: 36e5, hrs: 36e5, hour: 36e5, hours: 36e5, d: 864e5, day: 864e5, days: 864e5 };
export function parseDue(due, now = Date.now()) {
  if (due == null || due === '') return null;
  const s = String(due).trim().toLowerCase();
  const rel = /^(?:in\s+)?((?:\d+(?:\.\d+)?\s*[a-z]+\s*)+)$/.exec(s);
  if (rel && /^in\s/.test(s)) {
    let ms = 0;
    for (const [, n, u] of rel[1].matchAll(/(\d+(?:\.\d+)?)\s*([a-z]+)/g)) {
      if (!UNIT[u]) return undefined;
      ms += parseFloat(n) * UNIT[u];
    }
    return ms > 0 ? now + ms : undefined;
  }
  const d = /^\d{4}-\d{2}-\d{2}$/.test(s) ? new Date(`${s}T10:00`) : new Date(String(due).trim());
  return Number.isNaN(d.getTime()) ? undefined : d.getTime();
}

// ---------- repeating ----------
// A repeat rule is kept as a short canonical string on the commitment ('daily', 'weekdays', 'weekly', 'monthly',
// 'yearly', 'every 2 hours', 'every 3 days', 'every 2 weeks', 'mon,wed,fri') and turned back into a rule when needed.
// Calendar steps move in local time, so "9:00 every day" stays 9:00 across daylight-saving changes.
const DAYS = ['sun', 'mon', 'tue', 'wed', 'thu', 'fri', 'sat'];
const DAY_WORDS = { sun: 0, sunday: 0, sundays: 0, mon: 1, monday: 1, mondays: 1, tue: 2, tues: 2, tuesday: 2, tuesdays: 2,
  wed: 3, wednesday: 3, wednesdays: 3, thu: 4, thur: 4, thurs: 4, thursday: 4, thursdays: 4, fri: 5, friday: 5, fridays: 5,
  sat: 6, saturday: 6, saturdays: 6 };
export const MIN_REPEAT_MS = 5 * 6e4; // anything tighter would be nagging, and each nudge costs a model call

/** Repeat text → { spec, rule }, null for none ('none', 'never', ''), or undefined if unreadable. */
export function parseRepeat(text) {
  if (text == null) return null;
  let s = String(text).trim().toLowerCase().replace(/\s+/g, ' ').replace(/^(?:repeat(?:s|ing)?|recurring)\s+/, '');
  if (s === '' || s === 'none' || s === 'never' || s === 'no' || s === 'off') return null;
  const named = { daily: 'daily', 'every day': 'daily', 'each day': 'daily', weekdays: 'weekdays', 'every weekday': 'weekdays',
    'on weekdays': 'weekdays', weekly: 'weekly', 'every week': 'weekly', monthly: 'monthly', 'every month': 'monthly',
    yearly: 'yearly', annually: 'yearly', 'every year': 'yearly', hourly: 'every 1 hour', 'every hour': 'every 1 hour',
    weekends: 'sat,sun', 'every weekend': 'sat,sun', 'on weekends': 'sat,sun', fortnightly: 'every 2 weeks' };
  if (named[s]) s = named[s];
  if (s === 'daily') return { spec: s, rule: { days: 1 } };
  if (s === 'weekdays') return { spec: s, rule: { days: 1, on: [1, 2, 3, 4, 5] } };
  if (s === 'weekly') return { spec: s, rule: { days: 7 } };
  if (s === 'monthly') return { spec: s, rule: { months: 1 } };
  if (s === 'yearly') return { spec: s, rule: { months: 12 } };
  const every = /^every (\d+) ?([a-z]+)$/.exec(s);
  if (every) {
    const n = parseInt(every[1], 10), u = every[2].replace(/s$/, '');
    if (!(n >= 1 && n <= 1000)) return undefined;
    const plural = (w) => `every ${n} ${w}${n === 1 ? '' : 's'}`;
    if (['m', 'min', 'minute', 'h', 'hr', 'hour'].includes(u)) {
      const unit = u.startsWith('h') ? 'hour' : 'minute', ms = n * (unit === 'hour' ? 36e5 : 6e4);
      return ms < MIN_REPEAT_MS ? undefined : { spec: plural(unit), rule: { ms } };
    }
    if (['d', 'day'].includes(u)) return { spec: n === 1 ? 'daily' : plural('day'), rule: { days: n } };
    if (['w', 'wk', 'week'].includes(u)) return { spec: n === 1 ? 'weekly' : plural('week'), rule: { days: 7 * n } };
    if (['mo', 'month'].includes(u)) return { spec: n === 1 ? 'monthly' : plural('month'), rule: { months: n } };
    if (['y', 'yr', 'year'].includes(u)) return { spec: n === 1 ? 'yearly' : plural('year'), rule: { months: 12 * n } };
    return undefined;
  }
  // A set of weekdays: "mon,wed,fri", "every tuesday and thursday", "on mondays".
  const words = s.replace(/^(?:every|on|each) /, '').split(/\s*(?:,|\band\b|&|\/|\s)\s*/).filter(Boolean);
  if (words.length && words.every((w) => w in DAY_WORDS)) {
    const on = [...new Set(words.map((w) => DAY_WORDS[w]))].sort((a, b) => a - b);
    if (on.length === 7) return { spec: 'daily', rule: { days: 1 } };
    if (on.join() === '1,2,3,4,5') return { spec: 'weekdays', rule: { days: 1, on } };
    return { spec: on.map((d) => DAYS[d]).join(','), rule: { days: 1, on } };
  }
  return undefined;
}

/** `start` moved by whole local days or months, keeping its wall-clock time; months clamp to the month's last day. */
function stepLocal(start, { days = 0, months = 0 }) {
  const s = new Date(start);
  if (months) {
    const y = s.getFullYear(), m = s.getMonth() + months, last = new Date(y, m + 1, 0).getDate();
    return new Date(y, m, Math.min(s.getDate(), last), s.getHours(), s.getMinutes(), s.getSeconds()).getTime();
  }
  return new Date(s.getFullYear(), s.getMonth(), s.getDate() + days, s.getHours(), s.getMinutes(), s.getSeconds()).getTime();
}

/** The first time of the series that began at `start` that is strictly after `after`. Steps always count from
 *  `start`, so a monthly reminder set for the 31st comes back on the 31st after a short month. */
export function nextOccurrence(rule, start, after) {
  if (rule.ms) return start > after ? start : start + (Math.floor((after - start) / rule.ms) + 1) * rule.ms;
  if (rule.months) {
    const a = new Date(after), s = new Date(start);
    let k = Math.max(0, (a.getFullYear() - s.getFullYear()) * 12 + a.getMonth() - s.getMonth() - 1);
    k -= k % rule.months;
    for (;; k += rule.months) { const t = stepLocal(start, { months: k }); if (t > after) return t; }
  }
  // Whole days: jump to near `after`, then walk forward (at most a week or so for a set of weekdays).
  let k = Math.max(0, Math.round((startOfDay(after) - startOfDay(start)) / 864e5) - 1);
  k -= k % rule.days;
  for (let i = 0; i < 400; i++, k += rule.days) {
    const t = stepLocal(start, { days: k });
    if (t > after && (!rule.on || rule.on.includes(new Date(t).getDay()))) return t;
  }
  return null;
}

/** A short label for the list and panel: 'daily', 'weekdays', 'Mon, Wed, Fri', 'every 2 hours'. */
export function repeatLabel(spec) {
  if (!spec) return '';
  if (/^[a-z]{3}(,[a-z]{3})*$/.test(spec) && spec.split(',').every((d) => DAYS.includes(d))) {
    return spec.split(',').map((d) => d[0].toUpperCase() + d.slice(1)).join(', ');
  }
  return spec;
}

/** Moves a repeating commitment on to its next time after `now` and makes it ready to nudge again. */
function advance(c, now) {
  const r = parseRepeat(c.repeat);
  const next = r && nextOccurrence(r.rule, c.repeatFrom ?? c.due ?? now, Math.max(now, c.due ?? now));
  if (next == null) return false;
  c.due = next; c.remindedAt = null; c.status = 'open';
  delete c.doneAt;
  return true;
}

/** For a repeating commitment that was nudged but not done: the time its next occurrence comes round (when it should
 *  be nudged again), or null. */
function missedAt(c) {
  if (!c.repeat || !c.remindedAt || c.due == null || c.kind === 'reminder') return null;
  const r = parseRepeat(c.repeat);
  return r ? nextOccurrence(r.rule, c.repeatFrom ?? c.due, c.due) : null;
}

/** When the next reminder is due (ms), so the timer can sleep until exactly then. */
export function nextDue() {
  const t = openCommitments().map((c) => (c.due && !c.remindedAt ? c.due : missedAt(c))).filter(Boolean);
  return t.length ? Math.min(...t) : null;
}

export const openCommitments = () => loadMemory().commitments.filter((c) => c.status === 'open');

/** One commitment by id, whatever its status (a copy), or null. */
export const getCommitment = (id) => { const c = loadMemory().commitments.find((x) => x.id === id); return c ? { ...c } : null; };

/** Local midnight at the start of the day `ms` falls in. */
export const startOfDay = (ms) => { const d = new Date(ms); d.setHours(0, 0, 0, 0); return d.getTime(); };

/** What the on-screen list shows: open items, plus ones finished today (struck through). Today = due today or
 *  overdue, and things finished today; Later = due after today, or no time. Soonest first, undated last. */
export function listItems(now = Date.now()) {
  const today = startOfDay(now), tomorrow = startOfDay(today + 36 * 36e5);
  const shown = loadMemory().commitments.filter((c) => c.status === 'open' || (c.status === 'done' && (c.doneAt ?? 0) >= today));
  const item = (c) => ({ id: c.id, text: c.text, due: c.due, done: c.status === 'done', overdue: c.status === 'open' && !!c.due && c.due < now, kind: c.kind ?? 'commitment', repeat: c.repeat ?? null });
  const order = (a, b) => ((a.status === 'done') - (b.status === 'done')) || ((a.due ?? Infinity) - (b.due ?? Infinity)) || a.createdAt - b.createdAt;
  const isToday = (c) => (c.status === 'done' ? (c.due == null || c.due < tomorrow) : c.due != null && c.due < tomorrow);
  return {
    today: shown.filter(isToday).sort(order).map(item),
    later: shown.filter((c) => !isToday(c)).sort(order).map(item),
  };
}

/** Deletes finished (done or dropped) entries from before today. Open ones are never touched. Returns how many went. */
export async function clearFinished(now = Date.now()) {
  const today = startOfDay(now), m = loadMemory(), before = m.commitments.length;
  m.commitments = m.commitments.filter((c) => c.status === 'open' || (c.doneAt ?? c.createdAt) >= today);
  if (m.commitments.length === before) return 0;
  await saveMemory();
  return before - m.commitments.length;
}

/** kind 'reminder': a plain "remind me", done once it has fired. 'commitment' (and older entries without a kind):
 *  something the user said they'd do, open until they finish or drop it. */
/** repeat: a rule parseRepeat understands ('daily', 'weekdays', 'every 2 hours', 'mon,wed,fri' …); it needs a due
 *  time, the first one of the series. A repeating reminder moves on to its next time each time it fires; a repeating
 *  commitment moves on when it's marked done. Dropping either ends the series. */
export async function addCommitment(text, dueMs, kind = 'commitment', repeat = null) {
  const c = { id: newId('c'), text: String(text).trim().slice(0, 200), due: dueMs ?? null, createdAt: Date.now(), status: 'open', remindedAt: null, kind: kind === 'reminder' ? 'reminder' : 'commitment' };
  const r = repeat ? parseRepeat(repeat) : null;
  if (r && c.due != null) {
    c.repeat = r.spec; c.repeatFrom = c.due;
    // "Weekdays at 9" said on a Saturday: the first time is Monday's, not today's.
    if (r.rule.on && !r.rule.on.includes(new Date(c.due).getDay())) c.due = c.repeatFrom = nextOccurrence(r.rule, c.due, c.due);
  }
  loadMemory().commitments.push(c);
  // Cap the file: the oldest finished entries go first; open ones are never dropped.
  const done = memory.commitments.filter((x) => x.status !== 'open');
  if (memory.commitments.length > 200) {
    const drop = new Set(done.sort((a, b) => (a.doneAt ?? a.createdAt) - (b.doneAt ?? b.createdAt)).slice(0, memory.commitments.length - 200).map((x) => x.id));
    memory.commitments = memory.commitments.filter((x) => !drop.has(x.id));
  }
  await saveMemory();
  return c;
}

/** repeat: a new rule, or null to stop repeating (it then stays as a one-off at its current time). Marking a
 *  repeating commitment done moves it on to its next time instead of closing it (`advanced` is set on the result). */
export async function updateCommitment(id, { status, dueMs, repeat, keepSeries = false, now = Date.now() }) {
  const c = loadMemory().commitments.find((x) => x.id === id);
  if (!c) return null;
  // A new time moves a repeating series to it, unless keepSeries: then only this time moves (a snooze), and after it
  // goes off the series carries on at its usual times.
  if (dueMs !== undefined) { c.due = dueMs; c.remindedAt = null; if (c.repeat && !keepSeries) c.repeatFrom = dueMs; }
  if (repeat !== undefined) {
    const r = repeat ? parseRepeat(repeat) : null;
    if (r && c.due != null) { c.repeat = r.spec; c.repeatFrom = c.due; } else { delete c.repeat; delete c.repeatFrom; }
  }
  if (c.repeat && c.due == null) { delete c.repeat; delete c.repeatFrom; } // a series needs a time
  let advanced = false;
  if (status === 'done' && c.repeat && c.status === 'open') advanced = advance(c, now);
  if (advanced) { c.lastDoneAt = now; c.timesDone = (c.timesDone ?? 0) + 1; }
  if (status && !advanced) { c.status = status; if (status !== 'open') c.doneAt = now; else delete c.doneAt; }
  await saveMemory();
  return { ...c, advanced };
}

// ---------- sync (sync.mjs) ----------

/** Commitments and facts as stored (a deep copy), plus the text the copy was made from, for applySynced. */
export function syncSnapshot() {
  const m = loadMemory(), basis = JSON.stringify({ commitments: m.commitments, facts: m.facts });
  return { ...JSON.parse(basis), basis, trusted: memoryTrusted, readOnly: memoryReadOnly };
}

/** Imports synced additions and queues edits to existing facts. A changed basis needs another merge. */
export async function applySynced({ commitments, facts }, basis, { deferred = () => {} } = {}) {
  const m = loadMemory();
  if (memoryReadOnly || JSON.stringify({ commitments: m.commitments, facts: m.facts }) !== basis) return false;
  const incoming = new Map(facts.map((fact) => [fact.id, fact]));
  const pending = [];
  const existing = new Set(m.facts.map(({ id }) => id));
  for (const fact of m.facts) {
    const next = incoming.get(fact.id);
    if (!next) pending.push(memoryAuthorization.propose(fact, 'delete', {}, 'Synced deletion', 'autonomous'));
    else if (hashItem('f', next) !== hashItem('f', fact)) {
      pending.push(memoryAuthorization.propose(fact, 'update', { record: { ...next, ...protectedMemory } }, 'Synced update', 'autonomous'));
    }
  }
  const added = [];
  for (const fact of facts.filter(({ id }) => !existing.has(id))) {
    const superseded = (fact.relationships ?? []).filter(({ type, id, targetId }) =>
      type === 'supersedes' && existing.has(id ?? targetId));
    if (!superseded.length) added.push({ ...fact, ...protectedMemory });
    for (const edge of superseded) {
      pending.push(proposeFactUpdate(edge.id ?? edge.targetId, fact.text, { source: fact.source }, 'autonomous'));
    }
  }
  if (pending.length) deferred();
  if (added.length || JSON.stringify(m.commitments) !== JSON.stringify(commitments)) {
    m.commitments = commitments;
    m.facts.push(...added);
    await saveMemory();
  }
  await Promise.all(pending);
  return true;
}

// ---------- facts (long-term memory about the user) ----------

let memoryPermission = createCentralCore().canChangeMemory;
let authorizationEvent = () => {};
export function configureMemoryAuthorization({ permission, publish }) {
  memoryPermission = permission;
  authorizationEvent = publish;
}
const authorizationFile = path.join(DIR, 'memory-authorization.json');
const memoryAuthorization = createMemoryAuthorization({
  read: () => {
    try { return JSON.parse(readFileSync(authorizationFile, 'utf8')); }
    catch (error) { if (error.code !== 'ENOENT') throw error; return []; }
  },
  write: (records) => writeJson(authorizationFile, records, { strict: true }),
  permission: (via) => memoryPermission(via),
  publish: (...args) => authorizationEvent(...args),
  applied: (id) => loadMemory().memoryHistory?.find((entry) => entry.id === id),
  apply: applyMemoryAuthorization,
});
export const listMemoryAuthorizations = memoryAuthorization.list;
export const resolveMemoryAuthorization = memoryAuthorization.resolve;
const operationalFile = path.join(DIR, 'operational-memory.json');
export const operationalMemory = createOperationalMemory({
  read: () => readJson(operationalFile) ?? [],
  write: (records) => writeJson(operationalFile, records, { strict: true }),
  permission: () => memoryPermission('operational'),
});

function findMemory(id) {
  const { facts, pinpoints } = loadMemory();
  return facts.find((record) => record.id === id) ?? pinpoints.find((record) => record.id === id);
}

async function applyMemoryAuthorization(request, decidedAt) {
  const { id, memoryId, action, proposed, origin, reason } = request;
  const record = findMemory(memoryId);
  if (!record || memoryReadOnly || memoryRevision(record) !== request.revision ||
      deletedSessions.has(proposed.metadata?.source?.sessionId)) return false;
  const previous = structuredClone(record);
  const before = structuredClone(memory);
  try {
    if (action === 'delete') removeMemory(record);
    else if (proposed.record) {
      for (const key of Object.keys(record)) if (!Object.hasOwn(proposed.record, key)) delete record[key];
      Object.assign(record, proposed.record, protectedMemory, { updatedAt: decidedAt });
      if (record.text !== undefined && previous.text !== record.text) refreshFactPinpoint(record, record.source, false);
    } else if (proposed.duplicate) updateDuplicateFact(record, proposed.metadata);
    else updateFact(record, proposed.text, proposed.metadata, { origin, decidedAt });
    (memory.memoryHistory ??= []).push({ id, memoryId, action, previous, origin, reason, decidedAt });
    await saveMemory({ purge: action === 'delete', strict: true });
  } catch (error) {
    // A purge can fail after the primary file was committed. Keep the committed decision in that case.
    const durable = readJson(MEMORY)?.memoryHistory?.some((entry) => entry.id === id);
    if (!durable) memory = before;
    throw error;
  }
  memoryWritten(pinpointIdsFor({ factIds: [memoryId] }));
  return true;
}
const verification = new Set(['verified', 'inferred', 'unverified']);
function factView(fact) {
  const history = fact.corrections?.history ?? [];
  return {
    ...structuredClone(fact),
    ...protectedMemory,
    source: structuredClone(fact.source ?? null),
    createdAt: fact.createdAt ?? null,
    updatedAt: fact.updatedAt ?? fact.createdAt ?? null,
    verificationStatus: verification.has(fact.verificationStatus) ? fact.verificationStatus : 'unverified',
    corrections: { ...structuredClone(fact.corrections), history: structuredClone(history), count: fact.corrections?.count ?? history.length },
    relationships: structuredClone(factRelationships(fact)),
  };
}
export const listFacts = () => loadMemory().facts.map(factView);

const factText = (text) => String(text).trim().replace(/\s+/g, ' ').slice(0, 240);
const factKey = (text) => factText(text).normalize('NFKC').toLowerCase().replace(/[^\p{L}\p{N} ]/gu, '');

function factMetadata({ source, verificationStatus, relationships }) {
  return {
    ...(source != null && { source: structuredClone(source) }),
    ...(verification.has(verificationStatus) && { verificationStatus }),
    ...(Array.isArray(relationships) && { relationships: structuredClone(relationships) }),
  };
}

const addRelationship = (fact, edge) => {
  const list = fact.relationships ??= [];
  if (!list.some((item) => item.type === edge.type && item.id === edge.id && item.revision === edge.revision)) list.push(relationshipProvider.legacy(edge));
};

function factRelationships(fact) {
  const links = [...fact.relationships ?? []];
  for (const other of loadMemory().facts) {
    if (other.id !== fact.id && other.relationships?.some(({ type, id }) => type === 'related' && id === fact.id) &&
        !links.some(({ type, id }) => type === 'related' && id === other.id)) links.push({ type: 'related', id: other.id });
  }
  return links.map(relationshipProvider.legacy);
}

function linkFact(fact, source, corrected = false) {
  relationshipProvider.linkFact({ fact, facts: loadMemory().facts, source, corrected, tokenize: knowledgeWords, add: addRelationship });
}

function unlinkRelatedFacts(id) {
  for (const fact of loadMemory().facts) {
    if (fact.relationships) fact.relationships = fact.relationships.filter((edge) => edge.id !== id && edge.targetId !== id);
  }
}

async function unlinkConversationFacts(id, nodeIds, changed = false) {
  const withoutConversation = (source) => {
    if (source?.sessionId !== id && !nodeIds.has(source?.nodeId)) return source;
    const { sessionId, nodeId, ...rest } = source;
    changed = true;
    return rest;
  };
  const { facts, memoryHistory = [] } = loadMemory();
  for (const fact of [...facts, ...memoryHistory.map(({ previous }) => previous)]) {
    if (fact.sources) {
      const remaining = fact.sources.filter((source) => source.sessionId !== id && !nodeIds.has(source.nodeId));
      changed ||= remaining.length !== fact.sources.length;
      fact.sources = remaining;
    }
    if (fact.source) fact.source = withoutConversation(fact.source);
    for (const entry of fact.corrections?.history ?? []) entry.source = withoutConversation(entry.source);
    if (fact.relationships) {
      const remaining = fact.relationships.filter((edge) =>
        edge.id !== id && edge.targetId !== id && !nodeIds.has(edge.targetId) && !nodeIds.has(edge.nodeId));
      changed ||= remaining.length !== fact.relationships.length;
      fact.relationships = remaining;
    }
  }
  if (changed) await saveMemory({ purge: true });
}

function installedPlacement() {
  const ply = process.env.GRIFFIN_REGION_PLY;
  if (!ply) return createPlacement();
  try {
    const pointMap = mapPly(readFileSync(ply));
    const directory = process.env.GRIFFIN_REGION_MAP_DIR ?? path.join(DIR, 'region-map');
    const manifest = JSON.parse(readFileSync(path.join(directory, 'manifest.json'), 'utf8'));
    const map = readFileSync(path.join(directory, 'regions.bin'));
    if (manifest.mapSha256 !== pointMap.manifest.mapSha256 || !map.equals(pointMap.map)) throw new Error('Map mismatch');
    return createPlacement({ pointMap });
  } catch {
    console.error('[store] region map unavailable; using the built-in brain samples');
    return createPlacement();
  }
}

let placePinpoint;
const pinpointStore = createPinpointStore({
  records: () => loadMemory().pinpoints,
  tag: (record) => tagPinpoint(record),
  place: (...args) => (placePinpoint ??= installedPlacement())(...args),
});
// Removes the matching sources, and the pinpoints left with none from any project that lists them.
function removePinpointSources(matches) {
  const before = loadMemory().pinpoints.map(({ id }) => id);
  if (!pinpointStore.removeSources(matches)) return false;
  const kept = new Set(loadMemory().pinpoints.map(({ id }) => id));
  const gone = before.filter((id) => !kept.has(id));
  if (gone.length) projects.forget({ pinpointIds: gone }).catch((e) => console.error('[store] project references', e.message));
  return true;
}
function pinpointGraph(pinpoints = pinpointStore.list(), facts = loadMemory().facts, provider = relationshipProvider) {
  const edges = provider.edges({ pinpoints, facts, tokenize: knowledgeWords });
  return { edges, pinpoints: annotatePinpoints(pinpoints, edges) };
}
export const listPinpoints = () => pinpointGraph().pinpoints.map((record) => ({ ...record, ...protectedMemory }));
export const listPinpointRelationships = () => pinpointGraph().edges;
export function pinpointIdsFor({ factIds = [], nodeIds = [] }) {
  const facts = new Set(factIds), nodes = new Set(nodeIds);
  return loadMemory().pinpoints.filter(({ sources }) =>
    sources.some(({ factId, nodeId }) => (factId != null && facts.has(factId)) || (nodeId != null && nodes.has(nodeId)))).slice(0, 100).map(({ id }) => id);
}

function memoryWritten(ids) {
  for (const listener of memoryWriteListeners) {
    try { listener(ids); } catch { /* activity has no effect on persistence */ }
  }
}

/** An explicit anchor migration (pinpoints.mjs migrateAnchors); nothing in the app runs it by itself. */
export async function migratePinpointAnchors(options) {
  const { pinpoints } = loadMemory();
  if (memoryReadOnly) return new Map();
  const candidates = structuredClone(pinpoints);
  const moved = migrateAnchors(candidates, options);
  for (const record of candidates.filter(({ id }) => moved.has(id))) {
    await memoryAuthorization.propose(findMemory(record.id), 'recategorize', { record }, 'Pinpoint anchor migration', 'autonomous');
  }
  return moved;
}
const neuralIndex = path.join(DIR, 'chat-search-v1', 'neural-memory.json');
const neuralSearch = createUnifiedSearch({
  sources: () => memorySearchRows({ pinpoints: listPinpoints(), facts: listFacts(), place: placeFact, projectIdsOf: factProjectIds }),
  read() {
    try { return JSON.parse(readFileSync(neuralIndex, 'utf8')); } catch { return null; }
  },
  write: (data) => writeJson(neuralIndex, data, { strict: true }),
  remove: () => fs.rm(neuralIndex, { force: true }),
});
const placeFact = createPlacement();
export const searchMemory = (options) => neuralSearch.search(options);
export async function capturePinpoint(input) {
  loadMemory();
  if (memoryReadOnly || deletedSessions.has(input.source?.sessionId)) return null;
  if (input.fact) {
    const fact = loadMemory().facts.find(({ id }) => id === input.fact.id);
    if (!fact || input.fact.text !== fact.text) return null;
    input = { ...input, fact, kind: 'fact' };
  }
  const candidate = provisionalPinpointExtractor.extract(input);
  if (candidate?.kind === 'fact' && !input.fact) {
    const fact = await addFact(candidate.content, { source: candidate.source, explicit: true, projectIds: input.projectIds });
    return fact ? listPinpoints().find(({ sources }) => sources.some(({ factId }) => factId === fact.id)) ?? null : null;
  }
  const record = pinpointStore.capture(input, (existing, next) => {
    next.updatedAt = existing.updatedAt;
    if (JSON.stringify(existing) === JSON.stringify(next)) return null;
    return memoryAuthorization.propose(existing, 'update', { record: next }, 'Pinpoint rewrite', 'autonomous');
  });
  if (record instanceof Promise) { await record; return null; }
  if (record) {
    await saveMemory();
    memoryWritten([record.id]);
  }
  return record;
}

/** Saves a fact, retaining metadata on a duplicate and respecting explicit corrections. */
export async function addFact(text, metadata = {}) {
  if (deletedSessions.has(metadata.source?.sessionId)) return null;
  const t = factText(text), key = factKey(t), facts = loadMemory().facts;
  const same = facts.find((f) => factKey(f.text) === key);
  const corrected = facts.find((f) => f.corrections?.history?.some((entry) => factKey(entry.previousText) === key));
  if (corrected && !same) return factView(corrected);
  if (!t || memoryReadOnly) return null;
  const meta = factMetadata(metadata);
  const superseded = meta.relationships?.find(({ type }) => type === 'supersedes');
  if (superseded) {
    const target = findMemory(superseded.id ?? superseded.targetId);
    if (!target || !facts.includes(target)) return null;
    return correctFact(target.id, text, { ...metadata, relationships: meta.relationships.filter(({ type }) => type !== 'supersedes') });
  }
  if (same) {
    if (!Object.keys(meta).length && !metadata.explicit) return factView(same);
    const next = { ...meta, explicit: metadata.explicit === true, projectIds: metadata.projectIds };
    await memoryAuthorization.propose(same, 'update', { text: same.text, duplicate: true, metadata: next }, 'Refresh existing fact evidence', 'autonomous');
    return factView(same);
  }
  const now = Date.now();
  const f = { id: newId('f'), text: t, ...protectedMemory, createdAt: now, updatedAt: now, ...meta };
  facts.push(f);
  linkFact(f, metadata.source);
  if (metadata.explicit) pinpointStore.capture({ fact: f, source: metadata.source, explicit: true, projectIds: metadata.projectIds });
  await saveMemory();
  memoryWritten(pinpointIdsFor({ factIds: [f.id] }));
  return factView(f);
}

function updateDuplicateFact(fact, metadata) {
  const meta = factMetadata(metadata);
  if (!fact.corrections?.count && (fact.verificationStatus !== 'verified' || meta.verificationStatus === 'verified')) {
    Object.assign(fact, { ...meta, relationships: [...(fact.relationships ?? []), ...(meta.relationships ?? [])] });
  }
  fact.updatedAt = Date.now();
  linkFact(fact, metadata.source);
  tagFact(fact);
  if (metadata.explicit && !fact.corrections?.count) pinpointStore.capture({ fact, source: metadata.source, explicit: true, projectIds: metadata.projectIds });
}

function proposeFactUpdate(id, text, metadata, origin) {
  const fact = loadMemory().facts.find((item) => item.id === id);
  if (!fact || memoryReadOnly || deletedSessions.has(metadata.source?.sessionId)) return null;
  const t = factText(text);
  if (!t || (!metadata.explicit && (factKey(fact.text) === factKey(t) ||
      fact.corrections?.history?.some((entry) => factKey(entry.previousText) === factKey(t))))) return null;
  const meta = factMetadata(metadata);
  if (meta.relationships) meta.relationships = meta.relationships.filter(({ type }) => type !== 'supersedes');
  return memoryAuthorization.propose(fact, 'update', { text: t, metadata: { ...meta, explicit: metadata.explicit === true } },
    'Update existing fact', origin);
}

export const correctFact = (id, text, metadata = {}) => proposeFactUpdate(id, text, metadata, 'autonomous');
export const proposeVerbalCorrection = (id, text, metadata) => proposeFactUpdate(id, text, metadata, 'correction');

function updateFact(fact, t, { explicit = false, ...metadata }, provenance) {
  const before = factView(fact), { id } = fact;
  const at = Date.now();
  const entry = { at, previousText: fact.text, text: t, source: structuredClone(metadata.source ?? null), ...provenance };
  const meta = factMetadata(metadata);
  if (meta.relationships) meta.relationships = [...before.relationships, ...meta.relationships];
  Object.assign(fact, meta, {
    text: t, ...protectedMemory, updatedAt: at,
    corrections: { ...before.corrections, count: before.corrections.count + 1, history: [...before.corrections.history, entry] },
  });
  addRelationship(fact, { type: 'supersedes', id, revision: before.corrections.count });
  linkFact(fact, metadata.source, true);
  refreshFactPinpoint(fact, metadata.source ?? fact.source, explicit);
}

function refreshFactPinpoint(fact, source, explicit) {
  const { id } = fact;
  const existing = loadMemory().pinpoints.some(({ sources }) => sources.some(({ factId }) => factId === id));
  if ((explicit || existing) && !pinpointStore.capture({ fact, source, explicit: true })) {
    removePinpointSources(({ factId }) => factId === id);
  }
  tagFact(fact);
}

// ---------- projects (projects.mjs) ----------

let projectHooks = {};
const projectListeners = new Set();
/** limits(): overrides for projects.mjs projectDefaults. openSession(id): a session the app holds that may not be on disk yet. */
export function configureProjects(hooks) { projectHooks = { ...projectHooks, ...hooks }; }
export function onProjectChange(listener) { projectListeners.add(listener); return () => projectListeners.delete(listener); }
const sessionExists = async (id) => !deletedSessions.has(id) && (projectHooks.openSession?.(id) != null || (await loadSession(id)) != null);
const projects = createProjectStore({
  ...projectFile(PROJECTS, { readJson, writeJson, setAside }),
  limits: () => projectHooks.limits?.(),
  check: async (type, { sessionId, pinpointId }) => (type === 'session' ? sessionExists(sessionId)
    : type !== 'decision' || loadMemory().pinpoints.some(({ id, kind }) => id === pinpointId && kind === 'decision')),
  applied: applyProjectLinks,
  changed: (change) => { for (const listener of projectListeners) listener(change); },
});

// projects.json says what belongs to a project. Sessions and pinpoints carry projectIds that follow it: a pinpoint's are
// the projects it was linked to itself, those of the conversations it came from, and those that list it as a decision.
const sessionsOfFact = (fact) => [fact.source?.sessionId, ...(fact.relationships ?? [])
  .filter(({ type }) => type === 'learned_from' || type === 'corrected_in').map(({ id }) => id)].filter(Boolean);
function contributingSessions(point) {
  const facts = new Set(point.sources.map(({ factId }) => factId).filter(Boolean));
  return new Set([...point.sources.map(({ sessionId }) => sessionId).filter(Boolean),
    ...(facts.size ? loadMemory().facts.filter(({ id }) => facts.has(id)).flatMap(sessionsOfFact) : [])]);
}
let linkCache = {};
function linksNow() {
  const state = projects.state();
  if (linkCache.state !== state) linkCache = { state, links: projectLinks(state) };
  return linkCache.links;
}
const projectsOfSessions = (ids) => [...ids].flatMap((id) => [...linksNow().session.get(id) ?? []]);
function factProjectIds(fact) {
  const ids = [...new Set(projectsOfSessions(sessionsOfFact(fact)))];
  return ids.length ? ids : undefined;
}
/** Brings a pinpoint's projectIds up to date. True when they changed. */
function tagPinpoint(point) {
  const ids = [...new Set([...(point.directProjectIds ?? []), ...projectsOfSessions(contributingSessions(point)), ...linksNow().decision.get(point.id) ?? []])];
  if (JSON.stringify(ids) === JSON.stringify(point.projectIds ?? [])) return false;
  if (ids.length) point.projectIds = ids; else delete point.projectIds;
  return true;
}
const tagFact = (fact) => loadMemory().pinpoints.filter(({ sources }) => sources.some(({ factId }) => factId === fact.id)).forEach(tagPinpoint);

async function applyProjectLinks({ before, after }) {
  const old = projectLinks(before), links = projectLinks(after);
  const changedIn = (type) => [...new Set([...old[type].keys(), ...links[type].keys()])]
    .filter((id) => [...old[type].get(id) ?? []].sort().join() !== [...links[type].get(id) ?? []].sort().join());
  const sessions = changedIn('session'), decisions = new Set(changedIn('decision')), changed = new Set(sessions);
  const left = new Set(after.projects.map(({ id }) => id));
  const gone = new Set(before.projects.map(({ id }) => id).filter((id) => !left.has(id)));
  linkCache = { state: after, links };
  try {
    let dirty = false;
    for (const point of loadMemory().pinpoints) {
      const direct = point.directProjectIds?.filter((id) => !gone.has(id));
      if (direct && direct.length !== point.directProjectIds.length) {
        if (direct.length) point.directProjectIds = direct; else delete point.directProjectIds;
        dirty = true;
      } else if (!decisions.has(point.id) && !point.projectIds?.some((id) => gone.has(id)) &&
        ![...contributingSessions(point)].some((id) => changed.has(id))) continue;
      dirty = tagPinpoint(point) || dirty;
    }
    if (dirty) await saveMemory({ purge: gone.size > 0 });
    for (const id of sessions) {
      const set = (session) => {
        const ids = [...links.session.get(id) ?? []];
        if (ids.length) session.projectIds = ids; else delete session.projectIds;
      };
      const open = projectHooks.openSession?.(id);
      if (open) { set(open); await saveSession(open); } else await updateSession(id, set);
    }
  } catch (e) { console.error('[store] project links', e.message); }
}

/** Links a pinpoint itself to projects, or undoes that. It stays in those its conversations belong to. */
function setPinpointLinks({ data }, link) {
  return projects.exclusive(async () => {
    const { pinpointId, projectIds } = data ?? {};
    if (!Array.isArray(projectIds) || !projectIds.length || projectIds.length > 1000) return { errorCode: 'invalid_input' };
    if (memoryReadOnly) return { errorCode: 'read_only' };
    const point = loadMemory().pinpoints.find(({ id }) => id === pinpointId);
    if (!point || !projectIds.every(projects.has)) return { errorCode: 'not_found' };
    const direct = new Set(point.directProjectIds);
    for (const id of projectIds) { if (link) direct.add(id); else direct.delete(id); }
    if (direct.size) point.directProjectIds = [...direct]; else delete point.directProjectIds;
    tagPinpoint(point);
    await saveMemory();
    return { pinpointId, projectIds: [...point.projectIds ?? []] };
  });
}
export function runProject(op, input = {}) {
  if (op === 'pinpointLink' || op === 'pinpointUnlink') return setPinpointLinks(input, op === 'pinpointLink');
  return projects.run(op, input);
}

// Picks which facts go into the prompt: the newest few always, then the ones that share words with
// what's being talked about, then the most recently used. Keeps the prompt small as memory grows.
const STOP = new Set('the a an and or but to of in on at for with is are was were be it this that my me i you your his her its our their what how when where why can do does just like about from have has had will would should could not no yes so if then than'.split(' '));
export const knowledgeWords = (t) => new Set(String(t).normalize('NFKC').toLowerCase().match(/[\p{L}\p{N}]{3,}/gu)?.filter((w) => !STOP.has(w)) ?? []);
export function pickFacts(context = '', limit = 40) {
  const facts = loadMemory().facts;
  if (facts.length <= limit) return facts.map(factView);
  const ctx = knowledgeWords(context), byNew = facts.slice().sort((a, b) => (b.updatedAt ?? b.createdAt) - (a.updatedAt ?? a.createdAt));
  const chosen = new Set(byNew.slice(0, Math.min(8, limit)).map((f) => f.id));
  const scored = facts.filter((f) => !chosen.has(f.id)).map((f) => {
    let hit = 0; for (const w of knowledgeWords(f.text)) if (ctx.has(w)) hit++;
    return { f, score: hit * 10 + ((factUsage.get(f.id) ?? f.usedAt ?? f.updatedAt ?? f.createdAt) / 1e12) };
  }).sort((a, b) => b.score - a.score);
  for (const { f } of scored) { if (chosen.size >= limit) break; chosen.add(f.id); }
  return facts.filter((f) => chosen.has(f.id)).map(factView);
}

/** Marks facts as used (they were in the prompt for a turn), so useful ones stay near the top. */
const factUsage = new Map();
export function touchFacts(ids) {
  const now = Date.now(), set = new Set(ids);
  for (const id of set) factUsage.set(id, now);
}

export function clearFacts() {
  return memoryAuthorization.exclusive(async () => {
    const { facts } = loadMemory();
    if (memoryReadOnly || !memoryPermission('ui')) return 0;
    memory.facts = [];
    removePinpointSources(({ factId }) => !!factId);
    await saveMemory({ purge: true });
    return facts.length;
  });
}

function removeMemory(record) {
  const { facts, pinpoints } = loadMemory();
  if (facts.includes(record)) {
    facts.splice(facts.indexOf(record), 1);
    unlinkRelatedFacts(record.id);
    removePinpointSources(({ factId }) => factId === record.id);
  } else {
    pinpoints.splice(pinpoints.indexOf(record), 1);
    projects.forget({ pinpointIds: [record.id] }).catch((e) => console.error('[store] project references', e.message));
  }
}

export function forgetFact(id) {
  const fact = loadMemory().facts.find((item) => item.id === id);
  return fact && !memoryReadOnly ? memoryAuthorization.propose(fact, 'delete', {}, 'Forget existing fact', 'tool') : null;
}

// Only the native UI IPC dispatch uses this direct-write entry point. No origin or token comes from the message.
export function editMemoryFromUI(id, action, text) {
  return memoryAuthorization.exclusive(async () => {
    const record = findMemory(id);
    if (!record || memoryReadOnly || !memoryPermission('ui')) return null;
    if (action === 'update' && (!loadMemory().facts.includes(record) || typeof text !== 'string' || !factText(text))) return null;
    if (action !== 'update' && action !== 'delete') return null;
    const decidedAt = Date.now(), previous = structuredClone(record);
    if (action === 'delete') removeMemory(record);
    else updateFact(record, factText(text), { explicit: true, verificationStatus: 'verified' }, { origin: 'user', decidedAt });
    (memory.memoryHistory ??= []).push({ memoryId: id, action, previous, origin: 'user', decidedAt });
    await saveMemory({ purge: action === 'delete', strict: true });
    return previous;
  });
}

/** Open commitments whose time has come and that haven't been reminded yet. Marks them reminded; plain
 *  reminders are done once they've fired, so they never hang around as overdue. */
export async function takeDueReminders(now = Date.now()) {
  // A repeating commitment left undone past its next time: it moves on to the latest time that has come, and is
  // nudged again (marked `missed`), so skipping Monday's gym doesn't silence Tuesday's.
  const missed = new Set();
  for (const c of openCommitments()) {
    let t = missedAt(c);
    if (t == null || t > now) continue;
    const r = parseRepeat(c.repeat);
    for (let i = 0, n; i < 10_000 && (n = nextOccurrence(r.rule, c.repeatFrom ?? c.due, t)) != null && n <= now; i++) t = n;
    c.due = t; c.remindedAt = null; missed.add(c.id);
  }
  const due = openCommitments().filter((c) => c.due && c.due <= now && !c.remindedAt);
  if (!due.length) return [];
  const fired = due.map((c) => ({ ...c }));
  for (const c of due) {
    c.remindedAt = now;
    // A repeating reminder moves on to its next time; times missed while the computer slept are skipped, not stacked.
    if (c.kind === 'reminder' && c.repeat && advance(c, now)) continue;
    if (c.kind === 'reminder') { c.status = 'done'; c.doneAt = now; }
  }
  await saveMemory();
  return fired.map((c, i) => ({ ...c, missed: missed.has(c.id), next: due[i].repeat && due[i].status === 'open' && due[i].due !== c.due ? due[i].due : null }));
}
