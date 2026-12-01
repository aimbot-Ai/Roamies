import { randomUUID } from 'node:crypto';
import { validateActivity } from './cognitive-activity.mjs';
export { validateActivity } from './cognitive-activity.mjs';

export function createAppEvents(deliver, { epoch = randomUUID(), now = Date.now, replayCount = 512, replayBytes = 512 * 1024, state = () => ({}) } = {}) {
  const subscribers = new Map();
  const agents = new Map();
  const replay = [], activityReplay = [];
  const activityTimes = new Map();
  let seq = 0, activitySeq = 0, activeTurn = null, bytes = 0;

  function send(source, msg) {
    try { deliver(source, msg); } catch { subscribers.delete(source); }
  }

  function subscribe(source, { requestId, epoch: resumeEpoch, afterSeq }) {
    if (typeof source !== 'string' || typeof requestId !== 'string' || requestId.length > 80) return;
    const alreadySubscribed = subscribers.has(source);
    subscribers.set(source, now());
    const catchUpActivity = () => {
      for (const event of activityReplay) send(source, event);
    };
    if (resumeEpoch === epoch && Number.isSafeInteger(afterSeq) && afterSeq >= (replay[0]?.event.seq ?? seq + 1) - 1 && afterSeq <= seq) {
      for (const { event } of replay) if (event.seq > afterSeq) send(source, event);
      send(source, { type: 'app_ready', requestId, epoch, throughSeq: seq });
      if (!alreadySubscribed || afterSeq < seq) catchUpActivity();
      return;
    }
    send(source, {
      type: 'app_snapshot', requestId, epoch, throughSeq: seq,
      state: { ...state(), agents: [...agents.values()] }, activeTurn,
    });
    catchUpActivity();
  }

  function publish(kind, payload, turnId) {
    if (kind === 'activity') return false;
    const event = { type: 'app_event', version: 1, epoch, seq: ++seq, at: now(), kind, ...(turnId ? { turnId } : {}), payload };
    if (kind === 'turn.started') {
      activityReplay.length = 0;
      activeTurn = { turnId, ...payload, text: '' };
    }
    if (kind === 'reply.delta' && activeTurn?.turnId === turnId) {
      activeTurn = { ...activeTurn, text: (activeTurn.text + payload.text).slice(-64_000) };
    }
    if (kind === 'turn.finished' && activeTurn?.turnId === turnId) {
      activeTurn = null;
      activityReplay.length = 0;
    }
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

  // Activity has a separate sequence so dropping ephemeral samples cannot create app-event replay gaps.
  function backendActivity(input) {
    if (input?.source !== undefined && input.source !== 'backend') return false;
    const event = validateActivity({ ...input, kind: 'activity', source: 'backend', at: now() });
    if (!event) return false;
    // Ends have their own budget, so a burst of starts cannot leave a capability looking active.
    const key = event.phase === 'end' ? `${event.capability}:end` : event.capability;
    const window = (activityTimes.get(key) ?? []).filter((at) => event.at - at < 1000);
    const limit = event.capability === 'routing' ? 4 : 20;
    if (window.length >= limit || (event.phase === 'progress' && window.length >= limit - 2 && limit > 4)) return false;
    activityTimes.set(key, [...window, event.at]);
    const envelope = { type: 'app_activity', version: 1, epoch, activitySeq: ++activitySeq, ...event };
    if (activeTurn && event.turnId === activeTurn.turnId && event.phase !== 'progress') {
      const { intensity, ...replayable } = envelope;
      activityReplay.push(replayable);
      if (activityReplay.length > 128) activityReplay.shift();
    }
    broadcast(envelope);
    return true;
  }
  return { subscribe, publish, broadcast, send, backendActivity };
}

const CORE_FIELDS = {
  lookup_started: ['factual'],
  lookup_finished: ['facts', 'excerpts', 'coverage', 'needsWeb'],
  history_unavailable: [],
  web_search: [],
  web_search_failed: [],
  correction_pending: [],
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
