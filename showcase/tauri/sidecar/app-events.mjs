import { randomUUID } from 'node:crypto';

export function createAppEvents(deliver, { epoch = randomUUID(), now = Date.now, replayCount = 512, replayBytes = 512 * 1024, state = () => ({}) } = {}) {
  const subscribers = new Map();
  const agents = new Map();
  const replay = [];
  let seq = 0, activeTurn = null, bytes = 0;

  function send(source, msg) {
    try { deliver(source, msg); } catch { subscribers.delete(source); }
  }

  function subscribe(source, { requestId, epoch: resumeEpoch, afterSeq }) {
    if (typeof source !== 'string' || typeof requestId !== 'string' || requestId.length > 80) return;
    subscribers.set(source, now());
    if (resumeEpoch === epoch && Number.isSafeInteger(afterSeq) && afterSeq >= (replay[0]?.event.seq ?? seq + 1) - 1 && afterSeq <= seq) {
      for (const { event } of replay) if (event.seq > afterSeq) send(source, event);
      send(source, { type: 'app_ready', requestId, epoch, throughSeq: seq });
      return;
    }
    send(source, {
      type: 'app_snapshot', requestId, epoch, throughSeq: seq,
      state: { ...state(), agents: [...agents.values()] }, activeTurn,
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
    const size = Buffer.byteLength(JSON.stringify(event));
    replay.push({ event, size });
    bytes += size;
    while (replay.length > replayCount || bytes > replayBytes) bytes -= replay.shift().size;
    broadcast(event);
  }

  // To every window, outside the durable sequence (meters): never replayed, so a missed one leaves no gap.
  function broadcast(message) {
    const at = now();
    for (const [source, lastSeen] of subscribers) {
      if (at - lastSeen > 60_000) subscribers.delete(source);
      else send(source, message);
    }
  }

  return { subscribe, publish, broadcast, send };
}

const CORE_FIELDS = {
  lookup_started: ['factual'],
  lookup_finished: ['facts', 'excerpts', 'coverage', 'needsWeb'],
  history_unavailable: [],
  web_search: [],
  web_search_failed: [],
  correction_saved: ['count'],
  correction_needs_clarification: ['candidates'],
  subjective_framing_rewritten: [],
  provenance_guarded: [],
};

export function publishCoreEvent(publish, event, details, turnId) {
  if (!Object.hasOwn(CORE_FIELDS, event)) return;
  const payload = {};
  for (const key of CORE_FIELDS[event]) {
    const value = details[key];
    if (typeof value === 'boolean' || Number.isSafeInteger(value)) payload[key] = value;
  }
  publish(`core.${event}`, payload, turnId);
}
