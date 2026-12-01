import { createHash, randomUUID } from 'node:crypto';
import { redact } from './diagnostics.mjs';

export const protectedMemory = Object.freeze({ owner: 'user' });
export const memoryRevision = (record) => createHash('sha256').update(JSON.stringify(record)).digest('hex');

const displayText = (value) => value == null ? null : redact(String(value)).slice(0, 240);
export function authorizationView({ id, memoryId, action, existing, proposed, reason, origin, createdAt, expiresAt }) {
  return { id, memoryId, action, existing, proposed: displayText(proposed.text ?? proposed.record?.text ?? proposed.record?.content),
    reason, origin, createdAt, expiresAt };
}

/** The journal is separate from memory so declining a proposal never rewrites memory.json. */
export function createMemoryAuthorization({ read, write, apply, applied, permission, publish, now = Date.now,
  ttl = Number(process.env.GRIFFIN_MEMORY_AUTH_TTL_MS) || 86_400_000 }) {
  ttl = Math.max(1, Math.min(ttl, 2 ** 31 - 1));
  let journal;
  let work = Promise.resolve();
  let timer;
  const records = () => journal ??= read() ?? [];
  function exclusive(fn) {
    const next = work.then(fn);
    work = next.catch(() => {});
    return next;
  }
  async function persist(next) {
    await write(next);
    journal = next;
  }
  function schedule() {
    clearTimeout(timer);
    const at = records().reduce((min, record) => record.decision ? min : Math.min(min, record.expiresAt), Infinity);
    if (Number.isFinite(at)) {
      timer = setTimeout(() => list().catch(() => {}), Math.max(100, at - now()));
      timer.unref?.();
    }
  }
  async function close(record, decision, resolution, decidedAt = now()) {
    await persist(records().map((entry) => entry.id === record.id ? { ...entry, decision, resolution, decidedAt } : entry));
    const result = { id: record.id, memoryId: record.memoryId, decision, resolution, decidedAt };
    publish('memory.authorization.resolved', result);
    return result;
  }
  async function sweep() {
    for (const record of records()) {
      if (record.decision) continue;
      const committed = applied(record.id);
      if (committed) await close(record, 'accept', 'applied', committed.decidedAt);
      else if (record.expiresAt <= now()) await close(record, 'deny', 'expired');
    }
    schedule();
  }
  const list = () => exclusive(async () => {
    await sweep();
    return records().filter(({ decision }) => !decision).map(authorizationView);
  });
  return {
    list, exclusive,
    propose: (record, action, proposed, reason, origin) => exclusive(async () => {
      await sweep();
      if (permission('proposal') !== 'approval_required') return null;
      const revision = memoryRevision(record);
      // Repeating the same correction in another turn changes its provenance only.
      const identity = origin === 'correction' ? { ...proposed, metadata: { ...proposed.metadata, source: undefined } } : proposed;
      const key = memoryRevision([record.id, revision, action, identity]);
      const duplicate = records().find((item) => !item.decision && item.key === key);
      if (duplicate) return authorizationView(duplicate);
      const createdAt = now();
      const request = { id: randomUUID(), memoryId: record.id, revision, key, action,
        existing: displayText(record.text ?? record.content), proposed, reason, origin, createdAt, expiresAt: createdAt + ttl };
      await persist([...records(), request]);
      schedule();
      publish('memory.authorization.requested', authorizationView(request));
      return authorizationView(request);
    }),
    resolve: (id, decision) => exclusive(async () => {
      await sweep();
      const record = records().find((item) => item.id === id && !item.decision);
      if (!record) return { errorCode: 'not_pending' };
      if (!['accept', 'deny'].includes(decision)) return { errorCode: 'invalid_decision' };
      if (!permission('decision')) return { errorCode: 'forbidden' };
      const decidedAt = now();
      if (decision === 'accept' && !await apply(record, decidedAt)) return close(record, 'deny', 'stale');
      const result = await close(record, decision, decision === 'accept' ? 'applied' : 'denied', decidedAt);
      schedule();
      return result;
    }),
  };
}
// Operational records carry internal event codes only. Conversation, tool output and free-form text
// cannot be persisted here, even when a caller describes them as a lesson or a workflow.
const kinds = Object.freeze({
  problem: ['index_unavailable', 'write_failed'],
  failed_attempt: ['request_timeout', 'retry_failed'],
  root_cause: ['index_stale', 'provider_unavailable'],
  fix: ['index_rebuilt', 'retried_request'],
  workflow: ['index_rebuild', 'request_retry'],
});

export function classifyMemory({ kind, code, provenance } = {}) {
  return Object.hasOwn(kinds, kind) && kinds[kind].includes(code) && provenance === 'backend_internal'
    ? { owner: 'griffin', kind } : protectedMemory;
}

export function createOperationalMemory({ read, write, permission, now = Date.now }) {
  let work = Promise.resolve();
  const list = async () => { await work; return structuredClone(read()); };
  function change(action, id, input) {
    const next = work.then(async () => {
      if (!permission()) return { errorCode: 'forbidden' };
      const records = read();
      const index = records.findIndex((item) => item.id === id);
      if (action !== 'create' && index < 0) return { errorCode: 'not_found' };
      if (action === 'delete') {
        records.splice(index, 1);
        await write(records);
        return { deleted: true };
      }
      if (!input || Object.keys(input).some((key) => !['kind', 'code', 'group'].includes(key))) {
        return { errorCode: 'protected_content' };
      }
      const previous = records[index];
      const fields = action === 'update' ? { ...previous, ...input } : input;
      if (!['runtime', 'recovery', 'learning'].includes(fields.group)) return { errorCode: 'protected_content' };
      const classification = classifyMemory({ kind: fields.kind, code: fields.code, provenance: 'backend_internal' });
      if (classification.owner !== 'griffin') return { errorCode: 'protected_content' };
      const updatedAt = now();
      const record = { id: index < 0 ? randomUUID() : id, ...classification, code: fields.code, group: fields.group,
        provenance: 'backend_internal', createdAt: records[index]?.createdAt ?? updatedAt, updatedAt };
      if (index < 0) records.push(record);
      else records[index] = record;
      await write(records);
      return record;
    });
    work = next.catch(() => {});
    return next;
  }
  return { list, create: (input) => change('create', null, input), replace: (id, input) => change('replace', id, input),
    update: (id, changes) => change('update', id, changes),
    reorganize: (id, group) => change('update', id, { group }), delete: (id) => change('delete', id) };
}
