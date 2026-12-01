// Operating modes of a conversation: chat or work. Sessions from before modes have none, and read as chat.
export const MODES = Object.freeze(['chat', 'work']);
export const DEFAULT_MODE = 'chat';
export const isMode = (mode) => MODES.includes(mode);
export const modeOf = (item) => (isMode(item?.mode) ? item.mode : DEFAULT_MODE);

// What a mode changes at run time. null leaves the app's own value in place, so neither mode has a limit of its own.
// Provisional: what work mode should really do (how much it extracts, above all) is still to be decided.
export const defaultModeOptions = Object.freeze({
  chat: Object.freeze({ extractionDetail: 'default', contextBudgetTokens: null, toolAccess: null }),
  work: Object.freeze({ extractionDetail: 'default', contextBudgetTokens: null, toolAccess: null }),
});

/** read() returns overrides by mode (settings.json `modes`); a value of the wrong kind leaves the default in place. */
export function createModeOptions({ read = () => ({}), defaults = defaultModeOptions } = {}) {
  const valid = {
    extractionDetail: (value) => typeof value === 'string' && value.length > 0 && value.length <= 40,
    contextBudgetTokens: (value) => value === null || (Number.isSafeInteger(value) && value > 0),
    toolAccess: (value) => value === null || (Array.isArray(value) && value.every((name) => typeof name === 'string')),
  };
  return (mode) => {
    const key = isMode(mode) ? mode : DEFAULT_MODE;
    const overrides = read()?.[key];
    const options = { ...defaults[key] };
    for (const [name, check] of Object.entries(valid)) {
      if (overrides && Object.hasOwn(overrides, name) && check(overrides[name])) options[name] = overrides[name];
    }
    return options;
  };
}

/** The tools a mode may use. It only ever narrows the list: what a tool may do is still up to safety.mjs. */
export const toolsFor = (tools, { toolAccess }) => (toolAccess ? tools.filter(({ name }) => toolAccess.includes(name)) : tools);

/**
 * Reads and changes a session's mode. live(id) returns a session this process holds (id null: the current one),
 * stored(id) one on disk, or null; save(session) and update(id, change) keep the change. allowed(mode) is the
 * entitlement check. publish gets mode.changed once the change is kept.
 */
export function createModeControl({ live, stored, save, update, allowed = () => true, publish = () => {}, onChange = () => {}, now = Date.now }) {
  let work = Promise.resolve();
  const inTurn = (run) => {
    const next = work.then(run);
    work = next.catch(() => {});
    return next;
  };
  const get = (sessionId = null) => inTurn(async () => {
    const session = live(sessionId) ?? (sessionId == null ? null : await stored(sessionId));
    if (!session) return sessionId == null ? { sessionId: null, mode: DEFAULT_MODE } : { errorCode: 'not_found' };
    return { sessionId: session.id, mode: modeOf(session) };
  });
  const set = (sessionId, mode) => inTurn(async () => {
    if (!isMode(mode)) return { errorCode: 'invalid_mode' };
    if (!allowed(mode)) return { errorCode: 'not_entitled' };
    const session = live(sessionId);
    let from = modeOf(session), id = session?.id;
    if (session) {
      if (from !== mode) {
        session.mode = mode;
        await save(session);
      }
    } else {
      if (sessionId == null) return { errorCode: 'not_found' };
      const kept = await update(sessionId, (item) => { from = modeOf(item); item.mode = mode; });
      if (!kept) return { errorCode: 'not_found' };
      id = sessionId;
    }
    const at = now();
    if (from !== mode) {
      publish('mode.changed', { sessionId: id, from, to: mode, at });
      onChange({ sessionId: id, from, to: mode });
    }
    return { sessionId: id, mode, from };
  });
  /** The mode a turn runs in: work only while it's allowed, whatever the session says. */
  const effective = (session) => {
    const mode = modeOf(session);
    return mode === DEFAULT_MODE || allowed(mode) ? mode : DEFAULT_MODE;
  };
  return { get, set, effective };
}
