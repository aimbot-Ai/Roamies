import { randomUUID } from 'node:crypto';

const MAX_REQUESTS = 2048;
const TEXT_LIMIT = 16_000;

export function createTurnSubmissions({ attachments, canSubmit, send, enqueue }) {
  const results = new Map();
  return (source, { requestId, text, attachmentIds = [] }, options = {}) => {
    if (typeof source !== 'string' || typeof requestId !== 'string' || !requestId || requestId.length > 80) return;
    const key = JSON.stringify([source, requestId]);
    const previous = results.get(key);
    if (previous) { send(source, previous); return previous; }

    const reply = (status, details) => {
      const result = { type: 'turn_submit_result', requestId, status, ...details };
      if (results.size >= MAX_REQUESTS) results.delete(results.keys().next().value);
      results.set(key, result);
      send(source, result);
      return result;
    };
    if (typeof text !== 'string' || text.length > TEXT_LIMIT || !Array.isArray(attachmentIds) || (!text.trim() && !attachmentIds.length)) {
      return reply('error', { errorCode: 'invalid_turn' });
    }
    const blocked = canSubmit(options);
    if (blocked) return reply(blocked === 'busy' ? 'busy' : 'error', { errorCode: blocked });
    const files = attachments.take(source, attachmentIds);
    if (!files) return reply('error', { errorCode: 'invalid_attachment' });
    const turnId = randomUUID();
    const result = reply('accepted', { turnId });
    enqueue(text.trim() || 'Review the attached files.', { ...options, files, source, turnId });
    return result;
  };
}
