// Griffin's Home screen: New, Chats, Pinned and Search over the chats the sidecar saves (griffin-home.mjs). Every chat,
// reply and error shown here comes from the sidecar; nothing is made up in the page: the Thinking Orb shows only while a
// real reply is pending (no timer), and a failed or stopped reply leaves the user's message and invents nothing.
// Visual layer from the Griffin Desktop Framer draft (docs/design/framer-port). Workforce (home/workforce.js) and the
// Virtual Monitor (home/monitor.js) open inside this window. The attachment control is visual only.
import { mountWorkforce } from './workforce.js';
import { mountMonitor } from './monitor.js';
import { griffinFooter } from './footer.js';
import { mountSidePanels } from './side-panels.js';
import { LiveVoiceSession, localVoice } from './live-voice.js';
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

// [label, svg, action]: an action makes the shortcut live; the rest stay visible and marked "Coming soon".
const SHORTCUTS = [
  ['Images', '<rect x="3" y="4.5" width="18" height="15" rx="2" stroke="currentColor" stroke-width="1.4" fill="none"/><circle cx="15.5" cy="9" r="1.8" stroke="currentColor" stroke-width="1.3" fill="none"/><path d="M3.5 17l5.5-5.5 4.5 4.5 2.5-2.5 4.5 4.5" stroke="currentColor" stroke-width="1.4" fill="none" stroke-linejoin="round"/>'],
  ['Music', '<path d="M9 18V6l10-2v12" stroke="currentColor" stroke-width="1.5" fill="none" stroke-linejoin="round"/><ellipse cx="6.8" cy="18" rx="2.4" ry="1.9" fill="currentColor"/><ellipse cx="16.8" cy="16" rx="2.4" ry="1.9" fill="currentColor"/>'],
  ['Movies', '<rect x="3" y="9" width="18" height="11" rx="1.5" stroke="currentColor" stroke-width="1.4" fill="none"/><path d="M3 9l1.2-4.2 16.3 2.2L21 9M7.5 5.4l1.6 3.4M12.4 6l1.6 3.2M17 6.6l1.4 2.4" stroke="currentColor" stroke-width="1.3" fill="none"/>'],
  ['Workforce', '<circle cx="12" cy="12" r="3.4" stroke="currentColor" stroke-width="1.4" fill="none"/><circle cx="10.8" cy="12" r=".7" fill="currentColor"/><circle cx="13.2" cy="12" r=".7" fill="currentColor"/><path d="M12 2.5v5.6M12 15.9v5.6M2.5 12h6.1M15.4 12h6.1M5.2 5.2l4.4 4.4M14.4 14.4l4.4 4.4M5.2 18.8l4.4-4.4M14.4 9.6l4.4-4.4M10.4 3.6L12 5l1.6-1.4M10.4 20.4L12 19l1.6 1.4M3.6 10.4L5 12l-1.4 1.6M20.4 10.4L19 12l1.4 1.6" stroke="currentColor" stroke-width="1.3" stroke-linecap="round" fill="none"/>', () => showWorkforce()],
  ['Live Voice', '<path d="M4 10v4M8 7v10M12 4v16M16 7v10M20 10v4" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"/>', () => openLiveVoice()],
  ['Browser Research', '<circle cx="12" cy="12" r="7.5" stroke="currentColor" stroke-width="1.4" fill="none"/><path d="M4.5 12h15M12 4.5c2.6 2.4 2.6 12.6 0 15M12 4.5c-2.6 2.4-2.6 12.6 0 15M6 7.5h12M6 16.5h12" stroke="currentColor" stroke-width="1.2" fill="none"/><circle cx="12.5" cy="3.6" r="1.4" fill="#2fb4ff"/>'],
  ['Tools', '<circle cx="7.5" cy="7.5" r="3.3" stroke="currentColor" stroke-width="1.5" fill="none"/><circle cx="16.5" cy="7.5" r="3.3" stroke="currentColor" stroke-width="1.5" fill="none"/><circle cx="7.5" cy="16.5" r="3.3" stroke="currentColor" stroke-width="1.5" fill="none"/><circle cx="16.5" cy="16.5" r="3.3" stroke="currentColor" stroke-width="1.5" fill="none"/>'],
];
const EMOJI = ['👍', '❤️', '😂', '😮', '🙌', '🔥'];
const ACTION_ICONS = {
  copy: '<rect x="8" y="8" width="11.5" height="11.5" rx="2" stroke="currentColor" stroke-width="1.6" fill="none"/><path d="M15.5 8V6a1.5 1.5 0 00-1.5-1.5H6A1.5 1.5 0 004.5 6v8A1.5 1.5 0 006 15.5h2" stroke="currentColor" stroke-width="1.6" fill="none"/>',
  down: '<path d="M16.5 4.5h3v9h-3zM16.5 13.5l-4 6.5a1.8 1.8 0 01-3.2-1.5l1-4H5.6a1.8 1.8 0 01-1.8-2.1l1.1-6.5a1.8 1.8 0 011.8-1.4h9.8" stroke="currentColor" stroke-width="1.6" fill="none" stroke-linejoin="round"/>',
  share: '<path d="M12 15V3.5M7.5 8L12 3.5 16.5 8M5 12.5v6a1.5 1.5 0 001.5 1.5h11a1.5 1.5 0 001.5-1.5v-6" stroke="currentColor" stroke-width="1.6" fill="none" stroke-linecap="round" stroke-linejoin="round"/>',
  read: '<path d="M4 9.5h3.5L12 5.5v13l-4.5-4H4z" stroke="currentColor" stroke-width="1.6" fill="none" stroke-linejoin="round"/><path d="M15.5 9a4 4 0 010 6M18 6.5a7.5 7.5 0 010 11" stroke="currentColor" stroke-width="1.6" fill="none" stroke-linecap="round"/>',
  more: '<circle cx="5.5" cy="12" r="1.6" fill="currentColor"/><circle cx="12" cy="12" r="1.6" fill="currentColor"/><circle cx="18.5" cy="12" r="1.6" fill="currentColor"/>',
  check: '<path d="M5 12.5l4.5 4.5L19 7.5" stroke="currentColor" stroke-width="2" fill="none" stroke-linecap="round" stroke-linejoin="round"/>',
};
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
  view: 'home', // 'home' | 'workforce'
  picker: null, // the reply whose emoji picker is open
};
// Unsent composer text per chat (key: chat id, '' for a New chat not sent yet). Kept in this window's memory only, so a
// draft survives Home / Workforce / Monitor / Settings and switching chats, and is never written anywhere.
const drafts = new Map();
const draftKey = () => state.chatId ?? '';
function stashDraft() {
  const v = $('#composerInput').value;
  if (v) drafts.set(draftKey(), v); else drafts.delete(draftKey());
}
function restoreDraft() { $('#composerInput').value = drafts.get(draftKey()) ?? ''; autosize(); }
// Where the transcript was when Home was left, so coming back lands on the same spot.
let homeScroll = null;
// Per-reply UI marks (reactions, thumbs-down), kept for this window only; never saved and never sent anywhere.
const marks = new Map();
const markOf = (key) => { if (!marks.has(key)) marks.set(key, { reactions: new Set(), down: false }); return marks.get(key); };
window.__griffinHome = { get state() { return structuredClone(state); }, get draft() { return $('#composerInput').value; }, get drafts() { return Object.fromEntries(drafts); } };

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
  for (const [label, path, action] of SHORTCUTS) {
    const b = el('button', action
      ? { type: 'button', class: 'shortcut live', title: label, 'aria-label': label, 'data-testid': 'shortcut' }
      : { type: 'button', class: 'shortcut', 'aria-disabled': 'true', title: `${label} · Coming soon`, 'aria-label': `${label} (coming soon)`, 'data-testid': 'shortcut' });
    b.innerHTML = `<svg viewBox="0 0 24 24" aria-hidden="true">${path}</svg>`;
    if (action) b.addEventListener('click', action);
    row.appendChild(b);
  }
}

function toast(text) {
  let t = document.getElementById('toast');
  if (!t) { t = el('div', { id: 'toast', role: 'status' }); document.body.appendChild(t); }
  t.textContent = text;
  t.hidden = false;
  clearTimeout(toast.timer);
  toast.timer = setTimeout(() => { t.hidden = true; }, 1800);
}

async function copyText(text) {
  try { await navigator.clipboard.writeText(text); return true; } catch { /* fall through */ }
  const ta = el('textarea'); ta.value = text; ta.style.cssText = 'position:fixed;opacity:0'; document.body.appendChild(ta); ta.select();
  const ok = document.execCommand('copy'); ta.remove(); return ok;
}

// Read aloud with a voice installed on this computer only (localService), never an online voice.
function readAloud(text, button) {
  const synth = window.speechSynthesis;
  if (voice.id != null) { toast('Read aloud is available after Live voice ends.'); return; }
  if (!synth) { toast('Read aloud isn’t available here.'); return; }
  if (synth.speaking) { synth.cancel(); button.setAttribute('aria-pressed', 'false'); return; }
  const installed = localVoice();
  if (!installed) { toast('No voice is installed on this computer.'); return; }
  const u = new SpeechSynthesisUtterance(text);
  u.voice = installed;
  u.onend = u.onerror = () => button.setAttribute('aria-pressed', 'false');
  button.setAttribute('aria-pressed', 'true');
  synth.speak(u);
}

function actionButton(name, label, onClick, extra = {}) {
  const b = el('button', { type: 'button', 'aria-label': label, title: label, 'data-action': name, ...extra, html: `<svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true">${ACTION_ICONS[name]}</svg>` });
  b.addEventListener('click', (e) => onClick(b, e));
  return b;
}

function replyActions(m, key) {
  const mark = markOf(key);
  const bar = el('div', { class: 'reply-actions', 'data-testid': 'reply-actions' });
  const flash = (b) => { b.classList.add('done'); b.innerHTML = `<svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true">${ACTION_ICONS.check}</svg>`; };
  bar.append(
    actionButton('copy', 'Copy', async (b) => { if (await copyText(m.text)) flash(b); }),
    actionButton('down', 'Not helpful', (b) => { mark.down = !mark.down; b.setAttribute('aria-pressed', String(mark.down)); }, { 'aria-pressed': String(mark.down) }),
    actionButton('share', 'Share', async (b) => {
      if (navigator.share) { try { await navigator.share({ text: m.text }); return; } catch (err) { if (err?.name === 'AbortError') return; } }
      if (await copyText(m.text)) { flash(b); toast('Copied, ready to share'); }
    }),
    actionButton('read', 'Read aloud', (b) => readAloud(m.text, b), { 'aria-pressed': 'false' }),
    actionButton('more', 'React', () => { state.picker = state.picker === key ? null : key; renderMessages(); }, { 'aria-expanded': String(state.picker === key) }),
  );
  if (state.picker === key) {
    const picker = el('div', { class: 'emoji-picker', role: 'menu', 'aria-label': 'Reactions', 'data-testid': 'emoji-picker' });
    for (const e of EMOJI) {
      const b = el('button', { type: 'button', role: 'menuitemcheckbox', 'aria-checked': String(mark.reactions.has(e)), 'aria-pressed': String(mark.reactions.has(e)), 'aria-label': `React ${e}` }, e);
      b.addEventListener('click', () => { if (mark.reactions.has(e)) mark.reactions.delete(e); else mark.reactions.add(e); state.picker = null; renderMessages(); });
      picker.appendChild(b);
    }
    bar.appendChild(picker);
  }
  return bar;
}

const atBottom = (list) => list.scrollHeight - list.scrollTop - list.clientHeight < 80; // "near bottom": follow new messages
function updateJump() {
  const list = $('#messageList');
  $('#jumpLatest').hidden = !state.chat || atBottom(list);
}

// Rebuilds the transcript. It follows new messages only when the reader is already at the bottom (or forceBottom).
function renderMessages({ forceBottom = false } = {}) {
  const list = $('#messageList');
  const follow = forceBottom || atBottom(list);
  const keep = list.scrollTop;
  list.textContent = '';
  for (const m of state.chat?.messages ?? []) {
    const assistant = m.role === 'assistant';
    const li = el('li', { class: `msg ${assistant ? 'assistant' : 'user'}`, 'data-testid': assistant ? 'message-assistant' : 'message-user', 'data-role': m.role });
    li.appendChild(el('div', { class: 'bubble' }, m.text));
    if (assistant) {
      const key = `${state.chatId}|${m.at}`;
      const r = marks.get(key)?.reactions;
      if (r?.size) { const box = el('div', { class: 'reactions', 'aria-label': 'Reactions' }); for (const e of r) box.appendChild(el('span', {}, e)); li.appendChild(box); }
      li.appendChild(replyActions(m, key));
    }
    list.appendChild(li);
  }
  if (state.pending) {
    const li = el('li', { class: 'msg assistant', 'data-testid': 'message-thinking' });
    const pill = el('div', { class: 'thinking-pill', role: 'status' });
    pill.append(el('span', { class: 'orb', 'aria-hidden': 'true' }), el('span', {}, 'Thinking…'));
    li.appendChild(pill);
    list.appendChild(li);
  }
  list.scrollTop = follow ? list.scrollHeight : keep;
  updateJump();
}

function render(opts) {
  const open = !!state.chat && state.view === 'home';
  body.classList.toggle('chat-view', open);
  body.classList.toggle('home-view', !open && state.view === 'home');
  body.classList.toggle('view-home', state.view === 'home');
  body.classList.toggle('view-workforce', state.view === 'workforce');
  $('#navHome').classList.toggle('active', state.view === 'home');
  $('#navWorkforce').classList.toggle('active', state.view === 'workforce');
  // The error bar changes the transcript's height, so it is placed before the transcript decides where to scroll.
  const err = $('#chatError');
  err.hidden = !state.error || state.view !== 'home';
  const list = $('#messageList');
  const wasBottom = atBottom(list);
  body.classList.toggle('has-error', !!state.error);
  $('#conversation').hidden = !open;
  if (open) {
    $('#chatTitle').textContent = state.chat.title;
    renderMessages({ forceBottom: wasBottom, ...opts });
  }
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
  monitor?.refresh();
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
  const blocked = sending || state.pending || (state.chat?.awaitingReply ?? false);
  $('#sendButton').hidden = !text || state.pending;
  $('#sendButton').disabled = blocked;
  const mic = $('#micButton');
  mic.hidden = state.pending;
  mic.disabled = !!voice.utterance || voice.phase === 'thinking';
  mic.title = mic.disabled ? 'Dictation is available after the reply' : 'Dictate';
  mic.setAttribute('aria-pressed', String(voice.dictationId != null));
  $('#liveVoiceOpen').hidden = voice.view === 'full' || (!state.chat && voice.view === 'closed');
}

// ---------- data ----------
async function refreshLists() {
  const r = await request('griffin_home_list');
  if (r.errorCode) return;
  state.chats = r.chats; state.pinned = r.pinned;
  renderLists();
}

async function openChat(id) {
  if (sending) return;
  if (voice.id != null) {
    goHome();
    if (id !== state.chatId) toast('End Live voice before switching chats.');
    return;
  }
  voice.stopDictation();
  const r = await request('griffin_home_get', { chatId: id });
  if (r.errorCode) { state.error = r.errorCode; render(); return; }
  if (sending || (voice.id != null && id !== state.chatId)) return;
  stashDraft();
  state.chatId = id;
  restoreDraft();
  state.chat = r.chat;
  state.pending = r.chat.pending;
  state.error = r.chat.error ?? (r.chat.awaitingReply ? 'no_reply' : null);
  state.picker = null;
  showView('home');
  render({ forceBottom: true });
  $('#composerInput').focus();
}
ERRORS.no_reply = 'Griffin hasn’t answered this message yet.';

function newChat() {
  if (sending) return;
  if (voice.id != null) {
    goHome();
    toast('End Live voice before starting a new chat.');
    return;
  }
  voice.stopDictation();
  // A New chat exists only here until its first message is sent: nothing is saved for it. The chat that was open stays
  // in the store (Chats / Pinned), and its unsent draft is kept for when it's reopened.
  stashDraft();
  state.chatId = null; state.chat = null; state.pending = false; state.error = null; state.picker = null;
  drafts.delete('');
  homeScroll = null;
  $('#composerInput').value = '';
  autosize();
  closeSidebar();
  if (monitor.isOpen) monitor.close();
  showView('home');
  render();
  $('#composerInput').focus();
}

let sending = false;
async function send(spoken) {
  const input = $('#composerInput');
  const draft = input.value;
  const text = (spoken ?? draft).trim();
  if (!text || sending || state.pending || state.chat?.awaitingReply) return;
  sending = true;
  voice.beginTurn();
  voice.stopDictation();
  updateSend();
  state.error = null;
  const r = await request('griffin_home_send', { chatId: state.chatId, text });
  sending = false;
  if (r.errorCode) {
    state.error = r.errorCode;
    if (voice.id != null) voice.update('paused', say(r.errorCode));
    render();
    return;
  }
  if (spoken == null && input.value === draft) {
    input.value = '';
    autosize();
  }
  state.chatId = r.chatId;
  state.chat = r.chat;
  if (voice.id != null) voice.chatId = r.chatId;
  state.pending = true;
  // The reply can finish before the send acknowledgment arrives.
  const early = finished.get(r.chatId);
  if (early) applyEvent(early);
  render();
  refreshLists();
}

async function retry() {
  if (!state.chatId || sending || state.pending) return;
  sending = true;
  voice.beginTurn();
  state.error = null;
  const r = await request('griffin_home_retry', { chatId: state.chatId });
  sending = false;
  if (r.errorCode) {
    state.error = r.errorCode;
    if (voice.id != null) voice.update('paused', say(r.errorCode));
  } else {
    state.pending = true;
    const early = finished.get(state.chatId);
    if (early) applyEvent(early);
  }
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
    if (voice.chatId === m.chatId && voice.phase === 'thinking') voice.reply(voice.id, m.message);
  } else if (m.status === 'error') {
    state.pending = false;
    state.chat.awaitingReply = state.chat.messages.at(-1)?.role === 'user';
    state.error = m.errorCode;
    if (voice.id != null && voice.chatId === m.chatId) voice.update('paused', say(m.errorCode));
  }
}
window.addEventListener('griffin-app-message', ({ detail: m }) => {
  if (m?.type !== 'griffin_home_event') return;
  if (m.status !== 'thinking') { finished.set(m.chatId, m); if (finished.size > 20) finished.delete(finished.keys().next().value); }
  if ((!sending || m.status === 'thinking') && m.chatId === state.chatId && state.chat) {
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
function openSidebar({ focusSearch = false, panel = null } = {}) {
  clearTimeout(panelResetTimer);
  if (panel) panels.open(panel); else if (!body.classList.contains('sidebar-open')) panels.reset();
  body.classList.add('sidebar-open');
  $('#sidebar').setAttribute('aria-hidden', 'false');
  $('#sidebarToggle').setAttribute('aria-expanded', 'true');
  refreshLists();
  if (focusSearch) setTimeout(() => $('#searchInput').focus(), 60);
}
let panelResetTimer = null;
function closeSidebar() {
  const was = body.classList.contains('sidebar-open');
  body.classList.remove('sidebar-open');
  $('#sidebar').setAttribute('aria-hidden', 'true');
  $('#sidebarToggle').setAttribute('aria-expanded', 'false');
  // Like the draft's close(): the drawer comes back on its main view next time (after it has slid away).
  clearTimeout(panelResetTimer);
  if (was) panelResetTimer = setTimeout(() => { if (!body.classList.contains('sidebar-open')) panels.reset(); }, 900);
  else panels.reset();
}

// ---------- composer ----------
function autosize() {
  const t = $('#composerInput');
  t.style.height = 'auto';
  t.style.height = `${Math.min(t.scrollHeight, 180)}px`;
  const composerHeight = $('#composer').offsetHeight;
  body.style.setProperty('--live-composer-height', `${Math.max(54, composerHeight)}px`);
  body.style.setProperty('--live-draft-extra', `${Math.max(0, composerHeight - 54)}px`);
}

// ---------- views: Home, Workforce and the Virtual Monitor live in this one window ----------
const invoke = window.__TAURI__?.core?.invoke;
// The existing Settings window (every real setting): "More settings…" and the rows the app already backs open it.
function openLegacySettings() {
  if (!invoke) { toast('Settings open from the Griffin app.'); return; }
  invoke('open_griffin_settings').catch(() => toast('Couldn’t open Settings.'));
}
// The footer's Settings: the in-drawer Settings view, over whichever surface is showing. Pressed again, back to the menu.
function openSettings() {
  const inSettings = body.classList.contains('sidebar-open') && ['settings', 'usage', 'unavailable'].includes(panels.view);
  if (inSettings) { panels.reset(); return; }
  openSidebar({ panel: 'settings' });
}
function openConnections() { openSidebar({ panel: 'connections' }); }
function showView(view) {
  if (state.view === view) return;
  if (view !== 'home') voice.minimize();
  const list = $('#messageList');
  if (state.view === 'home') homeScroll = { chatId: state.chatId, top: list.scrollTop, bottom: atBottom(list) };
  state.view = view;
  if (view === 'workforce') workforce.show(); else workforce.hide();
  render();
  // Back on Home: the same chat, at the same place in its transcript (or still following the newest message).
  if (view === 'home' && homeScroll && homeScroll.chatId === state.chatId && state.chat) {
    list.scrollTop = homeScroll.bottom ? list.scrollHeight : homeScroll.top;
    updateJump();
  }
}
function showWorkforce() { closeSidebar(); if (monitor.isOpen) monitor.close(); showView('workforce'); }
// Home: back to the current Griffin conversation (same chat, transcript and unsent draft), or the ordinary Home when
// there's none. It never creates a chat, clears the composer, stops a Workforce task or ends a Monitor session.
function goHome() { voice.minimize(); closeSidebar(); if (monitor.isOpen) monitor.close(); showView('home'); }
function openMonitorFrom(origin) { voice.minimize(); closeSidebar(); monitor.open({ computer: 'main', origin }); }

const panels = mountSidePanels($('#sidePanel'), {
  request,
  openLegacySettings,
  openMonitor: () => openMonitorFrom(state.view),
  onChange: (view) => {
    body.classList.toggle('side-panel', !!view);
    sidebarFooter.setActive(['settings', 'usage', 'unavailable'].includes(view) ? 'settings' : null);
  },
});
const sidebarFooter = griffinFooter('sidebar', {
  onNew: () => newChat(),
  onHome: () => goHome(),
  onMonitor: () => (monitor.isOpen ? closeSidebar() : openMonitorFrom(state.view)),
  onSettings: () => openSettings(),
});
sidebarFooter.el.id = 'sidebarFoot';
$('#sidebarFoot').replaceWith(sidebarFooter.el);
window.__griffinPanels = panels;

const workforce = mountWorkforce($('#workforce'), {
  openMonitor: (computer) => { closeSidebar(); monitor.open({ computer, origin: 'workforce' }); },
  openMenu: () => openSidebar(),
  openSettings,
  newChat: () => newChat(),
  goHome: () => goHome(),
});
const monitor = mountMonitor($('#monitor'), {
  getLists: () => ({ pinned: state.pinned, chats: state.chats }),
  onClose: () => {},
  openChat: (id) => openChat(id),
  goHome,
  goWorkforce: showWorkforce,
  newChat: () => newChat(),
  openSettings,
  openConnections,
  openSearch: () => openSidebar({ focusSearch: true }),
});
window.__griffinViews = { workforce, monitor };

const VOICE_STATUS = {
  starting: 'Opening microphone…',
  waiting: 'Waiting',
  hearing: 'Hearing you',
  transcribing: 'Transcribing…',
  thinking: 'Thinking…',
  dictating: 'Dictating…',
  replying: 'Replying',
};
function renderVoice() {
  const full = voice.view === 'full';
  const dock = voice.view === 'dock';
  const changed = body.classList.contains('live-voice-full') !== full ||
    body.classList.contains('live-voice-dock') !== dock;
  const list = $('#messageList');
  const follows = changed && (body.classList.contains('live-voice-full') ? voiceFollow : atBottom(list));
  if (full && changed) voiceFollow = follows;
  body.classList.toggle('live-voice-full', full);
  body.classList.toggle('live-voice-dock', dock);
  $('#conversation').inert = full;
  $('#liveVoiceStage').hidden = !full;
  $('#liveVoiceBack').hidden = !full;
  $('#liveVoiceDock').hidden = !dock;
  $('#liveVoiceSetup').hidden = voice.phase !== 'unavailable';
  const status = voice.note || VOICE_STATUS[voice.phase] || '';
  const expand = $('#liveVoiceExpand');
  expand.title = status ? `Expand live voice · ${status}` : 'Expand live voice';
  $('#liveVoiceStage').dataset.phase = voice.phase;
  $('#liveVoiceDock').dataset.phase = voice.phase;
  $('#liveVoiceStage').style.setProperty('--voice-level', voice.level);
  if ($('#liveVoiceStatus').textContent !== status) $('#liveVoiceStatus').textContent = status;
  const captions = $('#liveVoiceCaptions');
  captions.textContent = voice.caption;
  captions.hidden = !voice.caption;
  updateSend();
  if (changed) {
    autosize();
    if (follows) list.scrollTop = list.scrollHeight;
    updateJump();
  }
}
let voiceFollow = false;
const voice = new LiveVoiceSession({
  render: renderVoice,
  conversation: () => ({ id: state.chatId, pending: state.pending || sending, awaiting: state.chat?.awaitingReply }),
  submit: send,
  dictate: (text) => {
    const input = $('#composerInput');
    const space = input.value && !/\s$/u.test(input.value) ? ' ' : '';
    input.value = (input.value + space + text).slice(0, input.maxLength);
    autosize();
    input.focus();
  },
  notify: toast,
});
function openLiveVoice() {
  closeSidebar();
  voice.open();
  $('#liveVoiceBack').focus();
}
function minimizeLiveVoice() {
  closeSidebar();
  voice.minimize();
  $('#liveVoiceExpand').focus();
}

// ---------- wiring ----------
renderShortcuts();
$('#liveVoiceOpen').addEventListener('click', openLiveVoice);
$('#liveVoiceExpand').addEventListener('click', openLiveVoice);
$('#liveVoiceBack').addEventListener('click', minimizeLiveVoice);
$('#liveVoiceEnd').addEventListener('click', () => { voice.end(); $('#composerInput').focus(); });
$('#liveVoiceSetup').addEventListener('click', openLegacySettings);
$('#micButton').addEventListener('click', () => voice.toggleDictation());
$('#sidebarToggle').addEventListener('click', () => (body.classList.contains('sidebar-open') ? closeSidebar() : openSidebar()));
$('#searchButton').addEventListener('click', () => openSidebar({ focusSearch: true }));
$('#sidebarClose').addEventListener('click', closeSidebar);
$('#scrim').addEventListener('click', closeSidebar);
$('#navHome').addEventListener('click', goHome);
$('#navWorkforce').addEventListener('click', showWorkforce);
$('#navConnections').addEventListener('click', openConnections);
$('#monitorOpen').addEventListener('click', () => openMonitorFrom('home'));
$('#pinnedSeeAll').addEventListener('click', () => { state.showAllPinned = !state.showAllPinned; renderLists(); });
$('#retryButton').addEventListener('click', retry);
$('#stopButton').addEventListener('click', stop);
$('#searchInput').addEventListener('input', runSearch);
$('#messageList').addEventListener('scroll', updateJump, { passive: true });
$('#jumpLatest').addEventListener('click', () => { const l = $('#messageList'); l.scrollTop = l.scrollHeight; updateJump(); });
$('#composer').addEventListener('submit', (e) => { e.preventDefault(); send(); });
$('#composerInput').addEventListener('input', () => { autosize(); updateSend(); });
$('#composerInput').addEventListener('keydown', (e) => {
  if (e.key === 'Enter' && !e.shiftKey && !e.isComposing) { e.preventDefault(); send(); }
});
document.addEventListener('keydown', (e) => {
  if (voice.view === 'full' && (e.key === 'Escape' || e.key === 'BrowserBack' || (e.altKey && e.key === 'ArrowLeft'))) {
    e.preventDefault();
    minimizeLiveVoice();
    return;
  }
  if (e.key === 'Escape' && state.picker) { state.picker = null; renderMessages(); }
  if (e.key === 'Escape' && body.classList.contains('sidebar-open')) closeSidebar();
  if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') { e.preventDefault(); openSidebar({ focusSearch: true }); }
});
document.addEventListener('click', (e) => {
  if (state.picker && !e.target.closest('.reply-actions')) { state.picker = null; renderMessages(); }
});
// The window never scrolls (a focused field or a stray wheel can't shift it); only inner panels do.
window.addEventListener('scroll', () => { if (window.scrollX || window.scrollY) window.scrollTo(0, 0); });
document.addEventListener('scroll', (e) => { if (e.target === document) { document.documentElement.scrollTop = 0; document.body.scrollTop = 0; } }, true);
render();
if (!app) { state.error = 'no_app'; render(); }
else refreshLists();
