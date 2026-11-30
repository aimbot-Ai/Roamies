// Which overlay plays the voice, and whether the latest reply has been shown and said there. One owner at a time: a page
// that replaces it never replays what the old one was saying, so that reply carries on as text only.
const isOverlay = (source) => typeof source === 'string' && (source.startsWith('overlay-') || source === 'gtk-overlay');

export function createPlayback() {
  const plays = new Map();
  let owner = null, page = null, turn = null, current = null, lost = null;
  // A sidecar that restarted under a running overlay: the first one heard from is the owner.
  const owns = (source) => { if (owner == null && isOverlay(source)) owner = source; return owner != null && source === owner; };
  return {
    owns,
    /** An overlay page is up. True when it replaced another one (a reload or a different overlay). */
    ready(source, pageId) {
      if (!isOverlay(source)) return false;
      const replaced = (owner != null && owner !== source) || (page != null && page !== pageId);
      owner = source; page = pageId ?? null;
      if (replaced) { lost = current; plays.clear(); }
      return replaced;
    },
    begin(turnId, playbackId) {
      turn = turnId ?? null; current = playbackId ?? null;
      if (turnId && playbackId) { plays.set(playbackId, { turnId, seq: 0 }); if (plays.size > 8) plays.delete(plays.keys().next().value); }
    },
    /** A speech message with the turn it belongs to and its place in it. */
    stamp(msg) {
      const play = plays.get(msg.id);
      if (!play) return msg;
      if (msg.end) plays.delete(msg.id);
      return { ...msg, turnId: play.turnId, playbackId: msg.id, chunkSeq: ++play.seq };
    },
    /** The playback a finished reply should wait for: none once its page has gone. */
    speech: (id) => (id && id !== lost ? id : null),
    /** True once per turn, and only from the owner. */
    presented(source, { turnId, playbackId }) {
      if (!owns(source) || !turn || turnId !== turn || (playbackId != null && playbackId !== current)) return false;
      turn = null;
      return true;
    },
  };
}
