import { createHash } from 'node:crypto';
import { redact } from './diagnostics.mjs';

const digest = (value) => createHash('sha256').update(JSON.stringify(value)).digest('hex');
const normalize = (text) => text.normalize('NFKC').toLowerCase();
const terms = (text) => [...new Set(normalize(text).match(/[\p{L}\p{N}]+/gu) ?? [])];
const PAGE_SIZE = 20;

export const keywordRanker = Object.freeze({
  score(row, query) {
    if (!query.every((word) => row.text.includes(word))) return null;
    return query.reduce((score, word) => score + (row.titleText.includes(word) ? 3 : 1), 0);
  },
});

export function memorySearchRows({ pinpoints, facts, place, projectIdsOf = () => undefined }) {
  const byFact = new Map(pinpoints.flatMap((pinpoint) => pinpoint.sources
    .filter(({ factId }) => factId).map(({ factId }) => [factId, pinpoint])));
  const rows = pinpoints.map((item) => ({
    ...item, type: 'pinpoint', relatedIds: [...(item.relatedIds ?? []),
      ...item.sources.flatMap(({ factId, sessionId, nodeId }) => [factId, sessionId, nodeId].filter(Boolean))],
  }));
  for (const fact of facts) {
    const pinpoint = byFact.get(fact.id);
    const content = redact(fact.text);
    const regionId = pinpoint?.regionId ?? 'temporal_lobe';
    const { sessionId, nodeId } = fact.source ?? {};
    rows.push({
      id: fact.id, type: 'fact', kind: 'fact', content, title: content.slice(0, 100), regionId,
      anchor: pinpoint?.anchor ?? place(fact.id, regionId),
      sources: [{ type: 'fact', factId: fact.id, ...(sessionId && { sessionId }), ...(nodeId && { nodeId }) }],
      projectIds: pinpoint ? pinpoint.projectIds : projectIdsOf(fact), updatedAt: fact.updatedAt, verificationStatus: fact.verificationStatus,
      relatedIds: [...(pinpoint ? [pinpoint.id, ...(pinpoint.relatedIds ?? [])] : []),
        ...(fact.relationships ?? []).flatMap(({ id, targetId, nodeId }) => [id, targetId, nodeId].filter(Boolean))],
    });
  }
  return rows;
}

// The catalog lives alongside the per-session shards and shares their JSON persistence.
// projectId or projectIds narrow a search to what's linked to them; without either it spans the whole brain.
// A replacement ranker supplies score(row, terms), returning null for a non-match.
export function createUnifiedSearch({ sources, read, write, remove, ranker = keywordRanker }) {
  let current;
  let pending = Promise.resolve();
  function search(options = {}) {
    const run = pending.then(async () => {
      const items = sources();
      const fingerprint = digest(items);
      if (current?.fingerprint !== fingerprint) {
        const saved = read();
        if (saved?.version === 1 && saved.fingerprint === fingerprint && Array.isArray(saved.rows) && saved.checksum === digest(saved.rows)) {
          current = saved;
        } else {
          const rows = items.map(({ content, ...item }) => ({
            ...item, titleText: normalize(item.title), text: normalize(content), snippet: content.slice(0, 240),
          }));
          const fresh = { version: 1, fingerprint, rows, checksum: digest(rows) };
          await write(fresh);
          current = fresh;
        }
      }
      const { regionId, type, projectId, relatedTo, regionIds, projectIds, kinds, from, to, verificationStatus, cursor } = options;
      const query = terms(typeof options.query === 'string' ? options.query.slice(0, 240) : '');
      const token = digest([fingerprint, query, regionId, type, projectId, relatedTo, regionIds, projectIds, kinds, from, to, verificationStatus]);
      const offset = typeof cursor === 'string' ? Number(cursor.split('.')[1]) : 0;
      if (!Number.isSafeInteger(offset) || offset < 0 || (cursor != null && cursor !== `${token}.${offset}`)) {
        return { items: [], errorCode: 'stale_cursor' };
      }
      const matches = [];
      for (const row of current.rows) {
        const projects = row.projectIds ?? [];
        if ((regionId && regionId !== row.regionId) || (type && type !== row.type) ||
            (projectId && !projects.includes(projectId)) || (relatedTo && !row.relatedIds?.includes(relatedTo)) ||
            (Array.isArray(regionIds) && !regionIds.includes(row.regionId)) ||
            (Array.isArray(projectIds) && !projectIds.some((id) => projects.includes(id))) ||
            (Array.isArray(kinds) && !kinds.includes(row.kind)) ||
            (Number.isFinite(from) && (row.updatedAt ?? -Infinity) < from) ||
            (Number.isFinite(to) && (row.updatedAt ?? Infinity) > to) ||
            (verificationStatus && verificationStatus !== row.verificationStatus)) continue;
        const score = ranker.score(row, query);
        if (!Number.isFinite(score)) continue;
        const { id, kind, title, snippet, anchor: { x, y, z }, sources, updatedAt } = row;
        matches.push({ id, kind, type: row.type, title, snippet, regionId: row.regionId,
          anchor: { x, y, z }, sources, projectIds: projects, score, updatedAt });
      }
      matches.sort((a, b) => b.score - a.score || (b.updatedAt ?? 0) - (a.updatedAt ?? 0) || a.id.localeCompare(b.id));
      return {
        items: structuredClone(matches.slice(offset, offset + PAGE_SIZE)),
        ...(offset + PAGE_SIZE < matches.length && { nextCursor: `${token}.${offset + PAGE_SIZE}` }),
      };
    });
    pending = run.catch(() => {});
    return run;
  }
  function purge() {
    const run = pending.then(async () => {
      current = undefined;
      await remove();
    });
    pending = run.catch(() => {});
    return run;
  }
  return { search, purge };
}
