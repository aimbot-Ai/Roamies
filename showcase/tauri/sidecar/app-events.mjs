import { randomUUID } from 'node:crypto';

export function createAppEvents(deliver, { epoch = randomUUID(), now = Date.now } = {}) {
  const subscribers = new Map();
  const agents = new Map();
  let seq = 0, activeTurn = null;

  function send(source, msg) {
    try { deliver(source, msg); } catch { subscribers.delete(source); }
  }

  function subscribe(source, { requestId }) {
    if (typeof source !== 'string' || typeof requestId !== 'string' || requestId.length > 80) return;
    subscribers.set(source, now());
    send(source, {
      type: 'app_snapshot', requestId, epoch, throughSeq: seq,
      state: { agents: [...agents.values()] }, activeTurn,
    });
  }

  function publish(kind, payload, turnId) {
    const event = { type: 'app_event', version: 1, epoch, seq: ++seq, at: now(), kind, ...(turnId ? { turnId } : {}), payload };
    if (kind === 'turn.started') activeTurn = { turnId, ...payload, text: '' };
    if (kind === 'reply.delta' && activeTurn?.turnId === turnId) {
      activeTurn = { ...activeTurn, text: (activeTurn.text + payload.text).slice(-64_000) };
    }
    if (kind === 'turn.finished' && activeTurn?.turnId === turnId) activeTurn = null;
    if (kind === 'agent.state') {
      agents.delete(payload.agentId);
      if (payload.status !== 'removed') agents.set(payload.agentId, payload);
      if (agents.size > 100) agents.delete(agents.keys().next().value);
    }
    for (const [source, lastSeen] of subscribers) {
      if (event.at - lastSeen > 60_000) subscribers.delete(source);
      else send(source, event);
    }
  }

  return { subscribe, publish, send };
}
