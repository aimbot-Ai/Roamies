import { randomUUID } from 'node:crypto';

export function createSharedSettings({ rules, read, commit, publish }) {
  let revision = 0;
  let tail = Promise.resolve();
  const snapshot = () => ({ revision, values: Object.fromEntries(Object.keys(rules).map((key) => [key, read(key)])) });
  function set({ key, value, expectedRevision }) {
    const change = tail.then(async () => {
      if (!Object.hasOwn(rules, key) || !rules[key](value)) return { status: 'error', errorCode: 'invalid_setting', revision };
      const current = read(key);
      if (Object.is(current, value)) return { status: 'ok', revision, key, value };
      if (expectedRevision != null && expectedRevision !== revision) return { status: 'conflict', revision, key, value: current };
      try { await commit(key, value); } catch { return { status: 'error', errorCode: 'write_failed', revision, key, value: current }; }
      const result = { revision: ++revision, key, value };
      publish('settings.changed', result);
      return { status: 'ok', ...result };
    });
    tail = change.catch(() => {});
    return change;
  }
  return { set, snapshot };
}

// ttl: how long an unanswered prompt waits before it counts as a no. summary is all other windows see of the question.
export function createApprovals({ publish, now = Date.now, ttl = 600_000 }) {
  const pending = new Map(), closed = new Map();
  function open(details, complete, wait = ttl) {
    const approvalId = randomUUID();
    const record = { ...details, approvalId, expiresAt: now() + wait };
    const timer = setTimeout(() => resolve(approvalId, false, 'expired'), wait);
    timer.unref?.();
    pending.set(approvalId, { record, complete, timer });
    publish('approval.opened', record);
    return approvalId;
  }
  function resolve(approvalId, allow, reason = 'answered') {
    const item = pending.get(approvalId);
    if (!item) return closed.get(approvalId) ?? null;
    pending.delete(approvalId);
    clearTimeout(item.timer);
    if (now() >= item.record.expiresAt) { allow = false; reason = 'expired'; }
    const result = { approvalId, decision: allow ? 'allow' : 'deny', reason };
    closed.set(approvalId, result);
    if (closed.size > 128) closed.delete(closed.keys().next().value);
    try { item.complete(allow, reason); } finally { publish('approval.closed', result); }
    return result;
  }
  const snapshot = () => [...pending.values()].map(({ record }) => record);
  return { open, resolve, snapshot };
}

export function createMeters({ emit, now = Date.now }) {
  const streamId = randomUUID();
  const lastAt = new Map();
  let sampleSeq = 0;
  function sample(channel, level, reset = false) {
    if (!Number.isFinite(level)) return;
    const at = now();
    if (!reset && at - (lastAt.get(channel) ?? -Infinity) < 50) return;
    lastAt.set(channel, at);
    emit({ type: 'meter', channel, streamId, sampleSeq: ++sampleSeq, level: reset ? 0 : Math.max(0, Math.min(1, level)) });
  }
  return { sample };
}
