(() => {
  const invoke = window.__TAURI__?.core?.invoke;
  if (!invoke) return;
  let epoch, seq, requestId, lastRequest = 0, settingsRevision = 0;
  const requests = new Map();

  function send(msg) {
    return invoke('sidecar_send', { msg }).catch(() => {});
  }

  function subscribe() {
    lastRequest = Date.now();
    requestId = crypto.randomUUID();
    send({ type: 'app_subscribe', requestId, epoch, afterSeq: seq });
  }

  window.__griffinAppEvent = (message) => {
    const pending = requests.get(message.requestId);
    if (pending?.type === message.type) pending.finish(message);
    if (message.type === 'app_snapshot') {
      if (message.requestId !== requestId) return;
      epoch = message.epoch;
      seq = message.throughSeq;
      settingsRevision = message.state?.settings?.revision ?? 0;
    } else if (message.type === 'app_ready') {
      if (message.requestId !== requestId || message.epoch !== epoch) return;
      if (seq !== message.throughSeq) {
        if (Date.now() - lastRequest > 300) subscribe();
        return;
      }
    } else if (message.type === 'app_event') {
      if (epoch !== message.epoch || message.seq > seq + 1) {
        if (Date.now() - lastRequest > 300) subscribe();
        return;
      }
      if (message.seq <= seq) return;
      seq = message.seq;
      if (message.kind === 'settings.changed') settingsRevision = message.payload.revision;
    }
    window.dispatchEvent(new CustomEvent('griffin-app-message', { detail: message }));
  };
  window.griffinApp = {
    send,
    subscribe,
    request(type, data = {}, onResult) {
      const id = crypto.randomUUID();
      return new Promise((resolve) => {
        const finish = (message) => {
          clearTimeout(timeout);
          requests.delete(id);
          resolve(message);
          onResult?.(message);
        };
        const timeout = setTimeout(() => finish({ errorCode: 'timeout' }), 8000);
        requests.set(id, { type: `${type}_result`, finish });
        send({ ...data, type, requestId: id });
      });
    },
    searchChats(query, filters = {}) {
      const requestId = crypto.randomUUID();
      send({ ...filters, type: 'chat_search', query, requestId });
      return requestId;
    },
    getChat(nodeId) {
      const requestId = crypto.randomUUID();
      send({ type: 'chat_node_get', nodeId, requestId });
      return requestId;
    },
    // Sets a shared setting to a value; a conflict (another window changed something first) comes back as the result.
    setSetting(key, value, expectedRevision = settingsRevision) {
      const requestId = crypto.randomUUID();
      send({ type: 'settings_set', key, value, expectedRevision, requestId });
      return requestId;
    },
    resolveApproval(approvalId, decision) {
      const requestId = crypto.randomUUID();
      send({ type: 'approval_resolve', approvalId, decision, requestId });
      return requestId;
    },
    async pickAttachments(requestId = crypto.randomUUID()) {
      await send({ type: 'attachment_pick', requestId });
      if (window.ROAMIE_LINUX === 'wayland' && !window.__TAURI__?.event) await invoke('attachment_pick', {});
      return requestId;
    },
    submit(text, attachmentIds = [], requestId = crypto.randomUUID()) {
      send({ type: 'turn_submit', text, attachmentIds, requestId });
      return requestId;
    },
  };
  subscribe();
  setInterval(subscribe, 15_000);
  // The window that plays the voice says how loud it is, and once more when it goes quiet.
  const voice = window.Roamie?.voiceOut;
  let sounding = false;
  if (voice) setInterval(() => {
    const on = voice.playing();
    if (on) send({ type: 'playback_meter', level: voice.loudness() });
    else if (sounding) send({ type: 'playback_meter', level: 0, reset: true });
    sounding = on;
  }, 60);
})();
