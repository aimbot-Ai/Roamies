(() => {
  const invoke = window.__TAURI__?.core?.invoke;
  if (!invoke) return;
  let epoch, seq, requestId, lastRequest = 0;

  function send(msg) {
    return invoke('sidecar_send', { msg }).catch(() => {});
  }

  function subscribe() {
    lastRequest = Date.now();
    requestId = crypto.randomUUID();
    send({ type: 'app_subscribe', requestId, epoch, afterSeq: seq });
  }

  window.__griffinAppEvent = (message) => {
    if (message.type === 'app_snapshot') {
      if (message.requestId !== requestId) return;
      epoch = message.epoch;
      seq = message.throughSeq;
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
    }
    window.dispatchEvent(new CustomEvent('griffin-app-message', { detail: message }));
  };
  window.griffinApp = {
    send,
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
})();
