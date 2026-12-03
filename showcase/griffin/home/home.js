// Griffin's Home screen: New, Chats, Pinned and Search over the chats the sidecar saves (griffin-home.mjs). Every chat,
// reply and error shown here comes from the sidecar; nothing is made up in the page. The shortcut icons, the computer
// pill, + and the mic are visual only in this build (marked "Coming soon").
const $ = (s) => document.querySelector(s);
const app = window.griffinApp;
const body = document.body;

const ERRORS = {
  model_unreachable: 'Griffin couldn’t reach the local model. Is Ollama running on this computer?',
  model_http: 'The local model answered with an error. Check that Griffin’s model is installed in Ollama.',
  model_malformed: 'The local model sent back an empty or unreadable reply.',
  model_not_local: 'Griffin only talks to a model on this computer.',
  timeout: 'The local model took too long to answer.',
  stopped: 'You stopped the reply. Nothing was saved from it.',
  store_unavailable: 'Griffin couldn’t save this chat.',
  no_app: 'This page isn’t connected to Griffin.',
  timeout_ipc: 'Griffin didn’t answer in time.',
  awaiting_reply: 'Retry the last message first.',
  busy: 'Griffin is still answering.',
  not_found: 'That chat no longer exists.',
  too_long: 'That message is too long.',
};
const say = (code) => ERRORS[code] ?? 'Something went wrong.';

const SHORTCUTS = [
  ['Images', '<rect x="3" y="4.5" width="18" height="15" rx="2" stroke="currentColor" stroke-width="1.4" fill="none"/><circle cx="15.5" cy="9" r="1.8" stroke="currentColor" stroke-width="1.3" fill="none"/><path d="M3.5 17l5.5-5.5 4.5 4.5 2.5-2.5 4.5 4.5" stroke="currentColor" stroke-width="1.4" fill="none" stroke-linejoin="round"/>'],
  ['Music', '<path d="M9 18V6l10-2v12" stroke="currentColor" stroke-width="1.5" fill="none" stroke-linejoin="round"/><ellipse cx="6.8" cy="18" rx="2.4" ry="1.9" fill="currentColor"/><ellipse cx="16.8" cy="16" rx="2.4" ry="1.9" fill="currentColor"/>'],
  ['Video', '<rect x="3" y="9" width="18" height="11" rx="1.5" stroke="currentColor" stroke-width="1.4" fill="none"/><path d="M3 9l1.2-4.2 16.3 2.2L21 9M7.5 5.4l1.6 3.4M12.4 6l1.6 3.2M17 6.6l1.4 2.4" stroke="currentColor" stroke-width="1.3" fill="none"/>'],
  ['Speaker', '<circle cx="12" cy="12" r="3" stroke="currentColor" stroke-width="1.4" fill="none"/><path d="M12 2.5v5M12 16.5v5M2.5 12h5M16.5 12h5M5.3 5.3l3.5 3.5M15.2 15.2l3.5 3.5M5.3 18.7l3.5-3.5M15.2 8.8l3.5-3.5" stroke="currentColor" stroke-width="1.4" stroke-linecap="round"/>'],
  ['Voice', '<path d="M4 10v4M8 7v10M12 4v16M16 7v10M20 10v4" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"/>'],
  ['Network', '<circle cx="12" cy="12" r="7.5" stroke="currentColor" stroke-width="1.4" fill="none"/><path d="M4.5 12h15M12 4.5c2.6 2.4 2.6 12.6 0 15M12 4.5c-2.6 2.4-2.6 12.6 0 15M6 7.5h12M6 16.5h12" stroke="currentColor" stroke-width="1.2" fill="none"/>'],
  ['Apps', '<circle cx="7.5" cy="7.5" r="3.3" stroke="currentColor" stroke-width="1.5" fill="none"/><circle cx="16.5" cy="7.5" r="3.3" stroke="currentColor" stroke-width="1.5" fill="none"/><circle cx="7.5" cy="16.5" r="3.3" stroke="currentColor" stroke-width="1.5" fill="none"/><circle cx="16.5" cy="16.5" r="3.3" stroke="currentColor" stroke-width="1.5" fill="none"/>'],
];
const PIN_ICON = '<svg viewBox="0 0 24 24" width="16" height="16" aria-hidden="true"><path d="M9 4h6l-1 5 3 3v2H7v-2l3-3zM12 14v6" stroke="currentColor" stroke-width="1.6" fill="none" stroke-linejoin="round" stroke-linecap="round"/></svg>';

// ---------- state ----------
const state = {
  chatId: null, // null: Home / a New chat not yet sent (nothing saved)
  chat: null,
  pending: false,
  error: null,
  chats: [],
  pinned: [],
  showAllPinned: false,
};
window.__griffinHome = { get state() { return structuredClone(state); } };

function request(type, data = {}) {
  if (!app) return Promise.resolve({ errorCode: 'no_app' });
  return app.request(type, data).then((r) => (r?.errorCode === 'timeout' ? { ...r, errorCode: 'timeout_ipc' } : r));
}

// ---------- rendering ----------
function el(tag, attrs = {}, text) {
  const node = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) {
    if (k === 'class') node.className = v;
    else if (k === 'html') node.innerHTML = v;
    else node.setAttribute(k, v);
  }
  if (text != null) node.textContent = text;
  return node;
}

function renderShortcuts() {
  const row = $('#shortcuts');
  for (const [label, path] of SHORTCUTS) {
    const b = el('button', { type: 'button', class: 'shortcut', 'aria-disabled': 'true', title: `${label} · Coming soon`, 'aria-label': `${label} (coming soon)`, 'data-testid': 'shortcut' });
    b.innerHTML = `<svg viewBox="0 0 24 24" aria-hidden="true">${path}</svg>`;
    row.appendChild(b);
  }
}

function renderMessages() {
  const list = $('#messageList');
  list.textContent = '';
  for (const m of state.chat?.messages ?? []) {
    const li = el('li', { class: `msg ${m.role === 'assistant' ? 'assistant' : 'user'}`, 'data-testid': m.role === 'assistant' ? 'message-assistant' : 'message-user', 'data-role': m.role });
    if (m.role === 'assistant') li.appendChild(el('span', { class: 'who' }, 'Griffin'));
    li.appendChild(document.createTextNode(m.text));
    list.appendChild(li);
  }
  if (state.pending) {
    const li = el('li', { class: 'msg assistant thinking', 'data-testid': 'message-thinking' });
    li.appendChild(el('span', { class: 'who' }, 'Griffin'));
    li.appendChild(document.createTextNode('Thinking…'));
    list.appendChild(li);
  }
  list.scrollTop = list.scrollHeight;
}

function render() {
  const open = !!state.chat;
  body.classList.toggle('chat-view', open);
  body.classList.toggle('home-view', !open);
  $('#conversation').hidden = !open;
  if (open) {
    $('#chatTitle').textContent = state.chat.title;
    const pin = $('#pinToggle');
    pin.setAttribute('aria-pressed', String(state.chat.pinned));
    pin.textContent = state.chat.pinned ? 'Unpin' : 'Pin';
    pin.dataset.chatId = state.chat.id;
    renderMessages();
  }
  const err = $('#chatError');
  err.hidden = !state.error;
  body.classList.toggle('has-error', !!state.error);
  if (state.error) {
    $('#chatErrorText').textContent = say(state.error);
    err.dataset.errorCode = state.error;
    // Retry answers the saved, unanswered message again (only when there is one).
    $('#retryButton').hidden = !(state.chat?.awaitingReply || state.chat?.messages.at(-1)?.role === 'user');
  }
  $('#stopButton').hidden = !state.pending;
  updateSend();
  renderLists();
}

function chatItem(c, where) {
  const li = el('li', { class: `chat-item${c.id === state.chatId ? ' current' : ''}`, 'data-chat-id': c.id });
  const row = el('button', { type: 'button', class: 'chat-row', 'data-testid': where === 'pinned' ? 'pinned-row' : 'chat-row', 'data-chat-id': c.id, title: c.title }, c.title);
  row.addEventListener('click', () => { openChat(c.id); closeSidebar(); });
  const pin = el('button', {
    type: 'button', class: 'chat-pin', 'data-testid': where === 'pinned' ? 'pinned-unpin' : 'chat-pin', 'data-chat-id': c.id,
    'aria-pressed': String(c.pinned), 'aria-label': c.pinned ? `Unpin ${c.title}` : `Pin ${c.title}`, title: c.pinned ? 'Unpin' : 'Pin', html: PIN_ICON,
  });
  pin.addEventListener('click', (e) => { e.stopPropagation(); setPinned(c.id, !c.pinned); });
  li.append(row, pin);
  return li;
}

function renderLists() {
  const pinned = $('#pinnedList'), chats = $('#chatsList');
  pinned.textContent = ''; chats.textContent = '';
  const shownPinned = state.showAllPinned ? state.pinned : state.pinned.slice(0, 3);
  for (const c of shownPinned) pinned.appendChild(chatItem(c, 'pinned'));
  if (!state.pinned.length) pinned.appendChild(el('li', { class: 'empty' }, 'Pin a chat to keep it here.'));
  const seeAll = $('#pinnedSeeAll');
  seeAll.hidden = state.pinned.length <= 3;
  seeAll.textContent = state.showAllPinned ? 'Show less' : 'See all';
  for (const c of state.chats) chats.appendChild(chatItem(c, 'chats'));
  if (!state.chats.length) chats.appendChild(el('li', { class: 'empty' }, 'No chats yet.'));
}

function updateSend() {
  const text = $('#composerInput').value.trim();
  const blocked = state.pending || (state.chat?.awaitingReply ?? false);
  $('#sendButton').hidden = !text || state.pending;
  $('#sendButton').disabled = blocked;
}

// ---------- data ----------
async function refreshLists() {
  const r = await request('griffin_home_list');
  if (r.errorCode) return;
  state.chats = r.chats; state.pinned = r.pinned;
  renderLists();
}

async function openChat(id) {
  const r = await request('griffin_home_get', { chatId: id });
  if (r.errorCode) { state.error = r.errorCode; render(); return; }
  state.chatId = id;
  state.chat = r.chat;
  state.pending = r.chat.pending;
  state.error = r.chat.error ?? (r.chat.awaitingReply ? 'no_reply' : null);
  render();
  $('#composerInput').focus();
}
ERRORS.no_reply = 'Griffin hasn’t answered this message yet.';

function newChat() {
  // A New chat exists only here until its first message is sent: nothing is saved for it.
  state.chatId = null; state.chat = null; state.pending = false; state.error = null;
  $('#composerInput').value = '';
  render();
  closeSidebar();
  $('#composerInput').focus();
}

async function send() {
  const input = $('#composerInput');
  const text = input.value.trim();
  if (!text || state.pending || state.chat?.awaitingReply) return;
  state.error = null;
  const r = await request('griffin_home_send', { chatId: state.chatId, text });
  if (r.errorCode) { state.error = r.errorCode; render(); return; }
  input.value = '';
  autosize();
  state.chatId = r.chatId;
  state.chat = r.chat;
  state.pending = true;
  // The reply can finish before this answer arrives (a model that's down fails fast): apply it now.
  const early = finished.get(r.chatId);
  if (early) applyEvent(early);
  render();
  refreshLists();
}

async function retry() {
  if (!state.chatId) return;
  state.error = null;
  const r = await request('griffin_home_retry', { chatId: state.chatId });
  if (r.errorCode) { state.error = r.errorCode; render(); return; }
  state.pending = true;
  render();
}

async function stop() {
  if (!state.chatId) return;
  await request('griffin_home_stop', { chatId: state.chatId });
}

async function setPinned(id, pinned) {
  const r = await request('griffin_home_pin', { chatId: id, pinned });
  if (r.errorCode) return;
  if (state.chat?.id === id) state.chat.pinned = pinned;
  await refreshLists();
  render();
}

const finished = new Map(); // chatId -> the last finished reply event (replied / error)
function applyEvent(m) {
  if (m.status === 'thinking') { state.pending = true; state.error = null; return; }
  finished.delete(m.chatId);
  if (m.status === 'replied') {
    state.pending = false; state.error = null;
    if (!state.chat.messages.some((x) => x.at === m.message.at && x.role === 'assistant')) state.chat.messages.push(m.message);
    state.chat.awaitingReply = false;
  } else if (m.status === 'error') {
    state.pending = false;
    state.chat.awaitingReply = state.chat.messages.at(-1)?.role === 'user';
    state.error = m.errorCode;
  }
}
window.addEventListener('griffin-app-message', ({ detail: m }) => {
  if (m?.type !== 'griffin_home_event') return;
  if (m.status !== 'thinking') { finished.set(m.chatId, m); if (finished.size > 20) finished.delete(finished.keys().next().value); }
  if (m.chatId === state.chatId && state.chat) {
    applyEvent(m);
    render();
  }
  if (m.status !== 'thinking') refreshLists();
});
// ---------- search (local, in the sidecar) ----------
let searchSeq = 0;
async function runSearch() {
  const q = $('#searchInput').value.trim();
  const box = $('#searchResults');
  body.classList.toggle('searching', !!q);
  box.hidden = !q;
  if (!q) { box.textContent = ''; return; }
  const seq = ++searchSeq;
  const r = await request('griffin_home_search', { query: q });
  if (seq !== searchSeq) return;
  box.textContent = '';
  const results = r.results ?? [];
  box.dataset.count = String(results.length);
  if (!results.length) { box.appendChild(el('div', { class: 'empty', 'data-testid': 'search-empty' }, r.errorCode ? say(r.errorCode) : 'No chats match.')); return; }
  for (const hit of results) {
    const b = el('button', { type: 'button', class: 'result', 'data-testid': 'search-result', 'data-chat-id': hit.chatId });
    b.appendChild(el('span', { class: 'r-title' }, hit.title));
    b.appendChild(el('span', { class: 'r-snippet', 'data-testid': 'search-snippet' }, hit.snippet));
    b.addEventListener('click', () => { openChat(hit.chatId); closeSidebar(); });
    box.appendChild(b);
  }
}

// ---------- sidebar ----------
function openSidebar({ focusSearch = false } = {}) {
  body.classList.add('sidebar-open');
  $('#sidebar').setAttribute('aria-hidden', 'false');
  $('#sidebarToggle').setAttribute('aria-expanded', 'true');
  $('#scrim').hidden = false;
  refreshLists();
  if (focusSearch) setTimeout(() => $('#searchInput').focus(), 60);
}
function closeSidebar() {
  body.classList.remove('sidebar-open');
  $('#sidebar').setAttribute('aria-hidden', 'true');
  $('#sidebarToggle').setAttribute('aria-expanded', 'false');
  $('#scrim').hidden = true;
}

// ---------- composer ----------
function autosize() {
  const t = $('#composerInput');
  t.style.height = 'auto';
  t.style.height = `${Math.min(t.scrollHeight, 180)}px`;
}

// ---------- wiring ----------
renderShortcuts();
$('#sidebarToggle').addEventListener('click', () => (body.classList.contains('sidebar-open') ? closeSidebar() : openSidebar()));
$('#searchButton').addEventListener('click', () => openSidebar({ focusSearch: true }));
$('#sidebarClose').addEventListener('click', closeSidebar);
$('#scrim').addEventListener('click', closeSidebar);
$('#navHome').addEventListener('click', newChat);
$('#newChatButton').addEventListener('click', newChat);
$('#pinnedSeeAll').addEventListener('click', () => { state.showAllPinned = !state.showAllPinned; renderLists(); });
$('#pinToggle').addEventListener('click', () => state.chat && setPinned(state.chat.id, !state.chat.pinned));
$('#retryButton').addEventListener('click', retry);
$('#stopButton').addEventListener('click', stop);
$('#searchInput').addEventListener('input', runSearch);
$('#composer').addEventListener('submit', (e) => { e.preventDefault(); send(); });
$('#composerInput').addEventListener('input', () => { autosize(); updateSend(); });
$('#composerInput').addEventListener('keydown', (e) => {
  if (e.key === 'Enter' && !e.shiftKey && !e.isComposing) { e.preventDefault(); send(); }
});
document.addEventListener('keydown', (e) => {
  if (e.key === 'Escape' && body.classList.contains('sidebar-open')) closeSidebar();
  if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') { e.preventDefault(); openSidebar({ focusSearch: true }); }
});
render();
if (!app) { state.error = 'no_app'; render(); }
else refreshLists();
