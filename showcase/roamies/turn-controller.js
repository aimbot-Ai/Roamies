// A turn's voice and its end, whether or not a character is on screen: which turn's audio plays, and telling the
// sidecar once when the reply has been shown and said (reply_presented), then opening the mic again if it asked for that.
(() => {
  function create({ send, audio, typing = () => false, blocked = () => false, clock = Date.now, schedule = setInterval, cancel = clearInterval }) {
    const seen = new Set();
    let turnId = null, playbackId = null, lastChunk = 0, finished = false;
    let timer = null, listen = null;

    function stop() {
      if (timer != null) cancel(timer);
      timer = listen = null;
    }

    function start(id) {
      if (!id || seen.has(id)) return;
      seen.add(id);
      if (seen.size > 50) seen.delete(seen.values().next().value);
      stop();
      turnId = id;
      playbackId = null;
      lastChunk = 0;
      finished = false;
    }

    // Audio that belongs to no turn (the tour, a voice's preview, stop) always plays; a turn's only once, in its turn.
    function packet(message) {
      if (message.turnId) {
        if (message.turnId !== turnId || message.chunkSeq <= lastChunk) return;
        if (playbackId && message.playbackId !== playbackId) return;
        playbackId = message.playbackId;
        lastChunk = message.chunkSeq;
      }
      audio()?.handle(message);
    }

    function finish({ turnId: id, speech, listen: then, error }) {
      start(id); // a page that came up mid-turn never saw its start
      if (!id || id !== turnId || finished) return;
      finished = true;
      stop();
      listen = then ?? null;
      const began = clock();
      let quietAt = null, reported = false;
      timer = schedule(() => {
        const now = clock(), expired = now - began >= 90_000;
        if (expired || blocked()) listen = null;
        const done = !typing() && (audio()?.finished(speech) ?? true);
        if (!done && !expired) { quietAt = null; return; }
        if (!reported) {
          reported = true;
          send({ type: 'reply_presented', turnId: id, ...(speech ? { playbackId: speech } : {}), outcome: !done ? 'timeout' : error ? 'error' : 'ok' });
        }
        if (!listen) return stop();
        quietAt ??= now;
        if (now - quietAt < 400) return;
        const { turn } = listen;
        stop();
        send({ type: 'auto_listen', turn });
      }, 100);
    }

    return { start, packet, finish, cancelListen() { listen = null; } };
  }
  window.createGriffinTurnController = create;
})();
