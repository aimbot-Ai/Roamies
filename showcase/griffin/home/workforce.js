// Workforce: one Workplace shell (left roster, centre Group Chat / Personal / Output, right Activity / Terminal / Library),
// ported from the draft's SpeakerChatReference. The Speaker is pinned and selected first; then four Worker Neurons and two
// Browser Neurons. Selecting an agent changes the header and content, never the shell. Neurons are not chat or voice
// assistants: nothing here sends them messages. What's real comes from the task bridge (workforce-feed.js); everything
// else is labelled Sample or Preview.
import { STATUS_TEXT, subscribe, refresh, stop, active } from './workforce-feed.js';
import { griffinFooter } from './footer.js';

export const WORKER_ART = 'assets/neurons/worker-loop.webp';
export const BROWSER_ART = 'assets/neurons/browser-loop.webp';
// The draft's Speaker artwork (SpeakerChatReference artwork.Speaker): static 88×73 WebP, transparent background.
export const SPEAKER_ART = 'assets/neurons/speaker.webp';

const AGENTS = [
  { id: 'speaker', name: 'Speaker', kind: 'speaker' },
  { id: 'neuron-1', name: 'Neuron 1', kind: 'worker' },
  { id: 'neuron-2', name: 'Neuron 2', kind: 'worker' },
  { id: 'neuron-3', name: 'Neuron 3', kind: 'worker' },
  { id: 'neuron-4', name: 'Neuron 4', kind: 'worker' },
  { id: 'browser-1', name: 'Browser Neuron 1', kind: 'browser' },
  { id: 'browser-2', name: 'Browser Neuron 2', kind: 'browser' },
];
// The one real worker the Core registers today (the evidence Neuron) is shown as Neuron 1.
const REAL_WORKER = 'neuron-1';

// The draft's sample Collective conversation: shown only when no real task exists, and labelled as a sample.
const SAMPLE = [
  { from: 'Speaker', to: 'Browser Neuron 1', text: 'Can you check the launch date?' },
  { from: 'Browser Neuron 1', to: 'Speaker', text: 'The announcement doesn’t give a date. I attached the source notes.', file: 'Source notes.md' },
  { from: 'Speaker', to: 'Neuron 1', text: 'Use the notes and leave the date unconfirmed.' },
  { from: 'Neuron 1', to: 'Speaker', text: 'Got it. I’ll flag it in the draft.' },
];
const COMMANDS = ['/revise', '/redirect', '/question', '/permissions', '/showreasoning', '/proof'];
const RISK = { High: 'Approve every computer command.', Medium: 'Approve commands that change files or settings.', Low: 'Approve only commands the Core marks risky.' };

function h(tag, attrs = {}, ...kids) {
  const n = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) {
    if (v == null || v === false) continue;
    if (k === 'class') n.className = v;
    else if (k === 'html') n.innerHTML = v; // static markup only, never data
    else if (k.startsWith('on')) n.addEventListener(k.slice(2), v);
    else n.setAttribute(k, v === true ? '' : v);
  }
  for (const k of kids.flat()) if (k != null && k !== false) n.append(k instanceof Node ? k : String(k));
  return n;
}
const icon = (paths, size = 18) => h('span', { class: 'ico', html: `<svg viewBox="0 0 24 24" width="${size}" height="${size}" aria-hidden="true">${paths}</svg>` });
const MONITOR_ICON = '<rect x="3" y="4" width="18" height="12.5" rx="1.8" stroke="currentColor" stroke-width="1.6" fill="none"/><path d="M8.5 20h7M12 16.5V20" stroke="currentColor" stroke-width="1.6" stroke-linecap="round"/>';
const PENCIL_ICON = '<path d="M4 20l1-4L16.5 4.5a2 2 0 012.8 2.8L7.8 18.8z" stroke="currentColor" stroke-width="1.6" fill="none" stroke-linejoin="round"/>';
const CHEVRON = '<path d="M9 6l6 6-6 6" stroke="currentColor" stroke-width="1.8" fill="none" stroke-linecap="round" stroke-linejoin="round"/>';

/** The Neuron artwork: the animated Worker/Browser loops and the Speaker's static art. One place for every avatar. */
export function avatar(kind, size = 36, extra = '') {
  const src = kind === 'speaker' ? SPEAKER_ART : kind === 'browser' ? BROWSER_ART : WORKER_ART;
  return h('span', { class: `agent-av ${kind} ${extra}`, style: `width:${size}px;height:${size}px` },
    h('img', { src, alt: '', draggable: 'false', width: size, height: size, 'data-neuron-art': kind }));
}

function readJson(key, fallback) {
  try { const v = JSON.parse(localStorage.getItem(key)); return v && typeof v === typeof fallback && Array.isArray(v) === Array.isArray(fallback) ? v : fallback; } catch { return fallback; }
}
const STAR = '<path d="M12 3.6l2.5 5.2 5.7.8-4.1 4 1 5.6-5.1-2.7-5.1 2.7 1-5.6-4.1-4 5.7-.8z" stroke="currentColor" stroke-width="1.5" fill="currentColor" stroke-linejoin="round"/>';
const PIN = '<path d="M9 4h6l-1 5 3 3v2H7v-2l3-3zM12 14v6" stroke="currentColor" stroke-width="1.5" fill="FILL" stroke-linejoin="round" stroke-linecap="round"/>';
const time = (iso) => { const d = new Date(iso); return Number.isNaN(d.getTime()) ? '' : d.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' }); };
const base = (p) => String(p ?? '').split(/[\\/]/).pop();

/** Real task events as the team's Group Chat: named sender -> @recipient, from the bridge's statuses only. */
function teamMessages(task) {
  const out = [];
  if (task.question) out.push({ from: 'Griffin', to: 'Speaker', text: task.question, at: task.events[0]?.at });
  let last = null;
  for (const e of task.events) {
    const d = e.detail ?? {};
    let m = null;
    if (e.status === 'delegating' && !d.briefed) m = { from: 'Speaker', to: 'Neuron 1', text: 'Take this one. Answer only from the two approved files.' };
    else if (e.status === 'delegating' && d.briefed) m = { from: 'Speaker', to: 'Neuron 1', text: `Briefed with ${Array.isArray(d.files) ? d.files.length : 'the approved'} files.` };
    else if (e.status === 'worker_running') m = { from: 'Neuron 1', to: 'Speaker', text: `Started in my sandbox${d.pid ? ` (pid ${d.pid})` : ''}. No network.` };
    else if (e.status === 'model_reasoning') m = { from: 'Neuron 1', to: 'Speaker', text: 'Reasoning with the local model (the Core makes the call).' };
    else if (e.status === 'speaker_reviewing') m = { from: 'Speaker', to: 'Griffin', text: 'Reviewing Neuron 1’s answer.' };
    else if (e.status === 'waiting_for_decision') m = { from: 'Speaker', to: 'Griffin', text: `I need the owner’s decision${d.issue ? `: ${d.issue}` : '.'}` };
    else if (e.status === 'decision_applied') m = { from: 'Speaker', to: 'Neuron 1', text: 'The owner decided. Applying it.' };
    else if (e.status === 'saved') m = { from: 'Speaker', to: 'Griffin', text: 'Report saved.', file: d.path ? base(d.path) : null };
    else if (e.status === 'wiped') m = { from: 'Neuron 1', to: 'Speaker', text: 'Done. My sandbox was wiped.' };
    else if (e.status === 'completed') m = { from: 'Speaker', to: 'Griffin', text: d.outcome === 'supported' && d.answer ? String(d.answer) : `Finished: ${d.outcome ?? 'completed'}.` };
    else if (e.status === 'stopped') m = { from: 'Speaker', to: 'Griffin', text: 'Stopped by the emergency stop. Nothing was saved as an answer.' };
    else if (e.status === 'failed') m = { from: 'Speaker', to: 'Griffin', text: `The task failed (${d.reason ?? 'error'}).` };
    if (!m) continue;
    if (last && last.from === m.from && last.text === m.text) continue;
    out.push({ ...m, at: e.at });
    last = m;
  }
  return out;
}

/** First-person work log of one agent, from real events only. */
function personalLog(task, agentId) {
  if (!task) return [];
  const lines = [];
  for (const e of task.events) {
    const d = e.detail ?? {};
    let t = null;
    if (agentId === 'speaker') {
      if (e.status === 'delegating' && !d.briefed) t = 'I assigned the task to Neuron 1.';
      else if (e.status === 'speaker_reviewing') t = 'I’m reviewing Neuron 1’s answer.';
      else if (e.status === 'waiting_for_decision') t = 'I asked the owner for a decision.';
      else if (e.status === 'saved') t = 'I saved the report.';
      else if (e.status === 'completed') t = 'I handed the result back to Griffin.';
      else if (e.status === 'stopped') t = 'I stopped when the emergency stop was pressed.';
      else if (e.status === 'failed') t = 'I couldn’t finish the task.';
    } else if (agentId === REAL_WORKER) {
      if (e.status === 'worker_running') t = `I started in my sandbox${d.pid ? ` (pid ${d.pid})` : ''}.`;
      else if (e.status === 'model_reasoning' && d.who !== 'speaker') t = 'I’m reasoning over the approved files.';
      else if (e.status === 'wiped') t = 'I finished, and my workspace was wiped.';
    }
    if (t && lines.at(-1)?.text !== t) lines.push({ text: t, at: e.at });
  }
  return lines;
}

function outputKind(status) {
  if (['delegating', 'checking_model', 'decision_sent'].includes(status)) return 'request';
  if (['completed', 'saved', 'wiped', 'decision_applied'].includes(status)) return 'result';
  return 'handoff';
}

export function mountWorkforce(root, { openMonitor, openMenu, openSettings, newChat, goHome }) {
  const st = {
    selected: 'speaker', tab: 'group', inspectorTab: 'activity', inspectorOpen: true, risk: 'High', filter: '', suggestedHidden: false,
    speakerName: localStorage.getItem('griffin.speakerName') || 'Speaker', renaming: false, feed: null, plusOpen: false,
    // Roster pins (in the order they were pinned) and display names, in the same local store as the Speaker's name.
    pins: readJson('griffin.workforcePins', []).filter((id) => AGENTS.some((a) => a.id === id && a.id !== 'speaker')),
    names: readJson('griffin.workforceNames', {}), editing: null,
  };
  const agent = () => AGENTS.find((a) => a.id === st.selected);
  // Display names only: renaming never changes an agent's role, kind or access.
  const nameOf = (a) => (a.id === 'speaker' ? st.speakerName : (typeof st.names[a.id] === 'string' && st.names[a.id]) || a.name);
  const labelOf = (name) => { const a = AGENTS.find((x) => x.name === name); return a ? nameOf(a) : name; };
  // Speaker first, always; then pinned rows in pin order; then the rest in their natural order.
  const ordered = () => [AGENTS[0], ...st.pins.map((id) => AGENTS.find((a) => a.id === id)), ...AGENTS.slice(1).filter((a) => !st.pins.includes(a.id))];
  const computerOf = (a) => (a.kind === 'browser' ? a.id : 'main');

  // ---------- shell (built once; the parts below re-render in place) ----------
  const rosterList = h('ul', { class: 'wp-roster', 'data-testid': 'wp-roster' });
  const railSearch = h('input', { type: 'search', placeholder: 'Search', 'aria-label': 'Search the Workforce', spellcheck: 'false', oninput: (e) => { st.filter = e.target.value.trim().toLowerCase(); renderRoster(); } });
  const rail = h('aside', { class: 'wp-rail', 'aria-label': 'Workforce roster' },
    h('div', { class: 'wp-rail-top' },
      h('label', { class: 'search-box' }, icon('<circle cx="10.5" cy="10.5" r="6.5" stroke="currentColor" stroke-width="1.8" fill="none"/><path d="M15.5 15.5l5 5" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"/>', 18), railSearch),
      h('button', { class: 'icon-btn', type: 'button', 'aria-label': 'Open the Griffin menu', title: 'Menu', onclick: () => openMenu() }, icon('<path d="M4 6h16M10 12h10M4 18h16M7 9.5L4 12l3 2.5" stroke="currentColor" stroke-width="1.7" fill="none" stroke-linecap="round" stroke-linejoin="round"/>', 22))),
    rosterList,
    // The shared footer. Leaving Workforce (Home, New, Monitor) never stops a task or resets the selection.
    griffinFooter('workplace', {
      onNew: () => newChat(),
      onHome: () => goHome(),
      onMonitor: () => openMonitor(computerOf(agent())),
      onSettings: () => openSettings(),
    }).el);

  const headPill = h('div', { class: 'wp-head-pill', 'data-testid': 'wp-header' });
  const stopBtn = h('button', { type: 'button', class: 'wp-stop', 'data-testid': 'wp-stop', hidden: true, title: 'Emergency stop: ends the running task', onclick: async () => { stopBtn.disabled = true; await stop(); stopBtn.disabled = false; } }, icon('<rect x="6" y="6" width="12" height="12" rx="2.5" fill="currentColor"/>', 14), 'Stop');
  const inspectorToggle = h('button', { type: 'button', class: 'icon-btn wp-insp-toggle', hidden: true, 'aria-label': 'Show the inspector', title: 'Inspector', onclick: () => { st.inspectorOpen = true; render(); } }, icon('<rect x="3.5" y="4.5" width="17" height="15" rx="2" stroke="currentColor" stroke-width="1.6" fill="none"/><path d="M14.5 4.5v15" stroke="currentColor" stroke-width="1.6"/>', 20));
  const tabs = h('div', { class: 'wp-tabs', role: 'tablist' });
  const content = h('div', { class: 'wp-content', 'data-testid': 'wp-content' });
  const commandBox = buildCommandBox();
  const main = h('main', { class: 'wp-main' },
    h('header', { class: 'wp-head' }, h('span'), headPill, h('div', { class: 'wp-head-right' }, stopBtn,
      h('button', { type: 'button', class: 'wp-share', 'aria-disabled': 'true', title: 'Share · Preview' }, 'Share'), inspectorToggle)),
    tabs, content, commandBox);

  const inspector = h('aside', { class: 'wp-inspector', 'aria-label': 'Inspector', 'data-testid': 'wp-inspector' });
  root.append(h('div', { class: 'wp-shell' }, rail, main, inspector));

  content.addEventListener('scroll', () => { st.atBottom = content.scrollHeight - content.scrollTop - content.clientHeight < 40; });

  function buildCommandBox() {
    const ta = h('textarea', { rows: '2', placeholder: 'Ask the Speaker · Preview', 'aria-label': 'Speaker command (preview)', maxlength: '2000' });
    const chips = h('div', { class: 'cmd-chips' }, COMMANDS.map((c) => h('button', { type: 'button', onclick: () => { ta.value = `${c} ${ta.value.replace(/^\/\w+\s*/, '')}`; ta.focus(); } }, c)));
    const plusMenu = h('div', { class: 'cmd-plus-menu', hidden: true },
      h('div', { class: 'menu-note' }, 'Preview · not wired'),
      h('button', { type: 'button', 'aria-disabled': 'true' }, 'Add files'),
      h('button', { type: 'button', 'aria-disabled': 'true' }, 'Choose model'));
    const plus = h('button', { type: 'button', class: 'cmd-plus', 'aria-label': 'More (preview)', onclick: () => { plusMenu.hidden = !plusMenu.hidden; } }, icon('<path d="M12 5v14M5 12h14" stroke="currentColor" stroke-width="1.7" stroke-linecap="round"/>', 20));
    return h('div', { class: 'wp-command', 'data-testid': 'wp-command' }, chips, ta,
      h('div', { class: 'cmd-foot' }, plus, plusMenu, h('span', { class: 'preview-tag' }, 'Preview · Speaker commands aren’t routed from here yet'),
        h('button', { type: 'button', class: 'cmd-send', disabled: true, 'aria-label': 'Send (preview, not wired)', title: 'Preview · not wired' }, icon('<path d="M12 19V5M6 11l6-6 6 6" stroke="currentColor" stroke-width="2.2" fill="none" stroke-linecap="round" stroke-linejoin="round"/>', 16))));
  }

  // ---------- roster ----------
  function rosterStatus(a) {
    const t = st.feed?.task;
    if (a.id === 'speaker') return t ? (STATUS_TEXT[t.status] ?? 'Working') : 'Priority · always first';
    if (a.id === REAL_WORKER && t) return personalLog(t, a.id).at(-1)?.text ?? 'Assigned';
    return a.kind === 'browser' ? 'Research only · no assignment' : 'No assignment';
  }
  function savePins() { localStorage.setItem('griffin.workforcePins', JSON.stringify(st.pins)); }
  function togglePin(id) {
    st.pins = st.pins.includes(id) ? st.pins.filter((x) => x !== id) : [...st.pins, id];
    savePins();
    renderRoster();
    rosterList.querySelector(`[data-pin="${id}"]`)?.focus();
  }
  function finishRename(id, value) {
    if (st.editing !== id) return;
    st.editing = null;
    if (value != null) {
      const v = value.trim().slice(0, 32);
      const a = AGENTS.find((x) => x.id === id);
      if (v && v !== a.name) st.names[id] = v; else delete st.names[id];
      localStorage.setItem('griffin.workforceNames', JSON.stringify(st.names));
    }
    render();
    rosterList.querySelector(`[data-edit="${id}"]`)?.focus();
  }
  function renderRoster() {
    rosterList.textContent = '';
    for (const a of ordered()) {
      if (st.filter && !nameOf(a).toLowerCase().includes(st.filter)) continue;
      const live = st.feed?.task && !st.feed.task.final && (a.id === 'speaker' || a.id === REAL_WORKER);
      const speaker = a.id === 'speaker';
      const pinned = st.pins.includes(a.id);
      const editing = st.editing === a.id;
      const nameEl = editing
        ? h('input', { class: 'wp-rename', value: nameOf(a), maxlength: '32', 'aria-label': `Rename ${a.name}`, 'data-testid': 'wp-rename',
          onclick: (e) => e.stopPropagation(),
          onkeydown: (e) => { e.stopPropagation(); if (e.key === 'Enter') { e.preventDefault(); finishRename(a.id, e.target.value); } if (e.key === 'Escape') { e.preventDefault(); finishRename(a.id, null); } },
          onblur: (e) => finishRename(a.id, e.target.value) })
        : h('span', { class: 'wp-agent-name' }, nameOf(a));
      const row = h(editing ? 'div' : 'button', { type: editing ? null : 'button', class: `wp-agent${a.id === st.selected ? ' selected' : ''}`, 'data-agent': a.id, 'aria-pressed': editing ? null : String(a.id === st.selected), onclick: editing ? null : () => select(a.id) },
        avatar(a.kind, 40),
        h('span', { class: 'wp-agent-text' }, nameEl, h('span', { class: 'wp-agent-sub' }, rosterStatus(a))),
        live ? h('span', { class: 'live-dot', title: 'Working' }) : null);
      // The Speaker's star marks the priority agent: always first, not a toggle. Other rows: pin + rename.
      const tools = speaker
        ? h('span', { class: 'wp-star', role: 'img', 'aria-label': 'Priority agent · always first', title: 'Priority agent · always first', 'data-testid': 'wp-star', html: `<svg viewBox="0 0 24 24" width="14" height="14" aria-hidden="true">${STAR}</svg>` })
        : h('span', { class: 'wp-tools' },
          h('button', { type: 'button', class: `wp-tool${pinned ? ' on' : ''}`, 'data-pin': a.id, 'aria-pressed': String(pinned), 'aria-label': `${pinned ? 'Unpin' : 'Pin'} ${nameOf(a)}`, title: pinned ? 'Unpin' : 'Pin',
            onclick: (e) => { e.stopPropagation(); togglePin(a.id); }, html: `<svg viewBox="0 0 24 24" width="14" height="14" aria-hidden="true">${PIN.replace('FILL', pinned ? 'currentColor' : 'none')}</svg>` }),
          h('button', { type: 'button', class: 'wp-tool', 'data-edit': a.id, 'aria-label': `Rename ${nameOf(a)}`, title: 'Rename',
            onclick: (e) => { e.stopPropagation(); st.editing = a.id; renderRoster(); const i = rosterList.querySelector('.wp-rename'); i?.focus(); i?.select(); }, html: `<svg viewBox="0 0 24 24" width="14" height="14" aria-hidden="true">${PENCIL_ICON}</svg>` }));
      rosterList.append(h('li', { class: `wp-row${pinned ? ' is-pinned' : ''}${speaker ? ' is-speaker' : ''}${editing ? ' is-editing' : ''}`, 'data-row': a.id }, row, tools));
    }
  }

  // ---------- header + tabs ----------
  function renderHead() {
    const a = agent();
    headPill.textContent = '';
    headPill.append(avatar(a.kind, 26), h('span', {}, nameOf(a)));
    stopBtn.hidden = !active();
    inspectorToggle.hidden = st.inspectorOpen;
    tabs.textContent = '';
    for (const [id, label] of [['group', 'Group Chat'], ['personal', 'Personal'], ['output', 'Output']]) {
      tabs.append(h('button', { type: 'button', role: 'tab', class: st.tab === id ? 'on' : '', 'aria-selected': String(st.tab === id), 'data-tab': id, onclick: () => { st.tab = id; render(); } }, label));
    }
    commandBox.hidden = !(a.id === 'speaker' && st.tab === 'group');
  }

  // ---------- centre ----------
  function teamBubble(m, live) {
    const who = AGENTS.find((x) => x.name === m.from || (x.id === 'speaker' && m.from === 'Speaker'));
    const kind = who?.kind ?? 'griffin';
    const av = kind === 'griffin' ? h('span', { class: 'agent-av griffin', html: '<svg viewBox="0 0 24 24" aria-hidden="true"><text x="12" y="16.5" text-anchor="middle" font-size="12" font-family="Arial Black, sans-serif" fill="currentColor">G</text></svg>' }) : avatar(kind, 30);
    return h('div', { class: 'team-msg' }, av,
      h('div', { class: 'team-body' },
        h('div', { class: 'team-from' }, labelOf(m.from), live && m.at ? h('span', { class: 'team-time' }, time(m.at)) : null),
        h('div', { class: 'team-bubble' }, h('span', { class: 'mention' }, `@${labelOf(m.to)}`), ' ', m.text),
        m.file ? h('div', { class: 'team-file' }, icon('<path d="M6 3.5h8l4 4V20.5H6z" stroke="currentColor" stroke-width="1.5" fill="none" stroke-linejoin="round"/>', 14), m.file) : null));
  }
  function renderContent() {
    const keepBottom = st.atBottom !== false;
    content.textContent = '';
    const a = agent();
    const task = st.feed?.task;
    if (st.tab === 'group') {
      if (task) {
        content.append(h('div', { class: 'wp-section-head' }, h('h2', {}, 'Collective'), h('p', {}, `Live Workforce task · ${task.final ? STATUS_TEXT[task.status] ?? task.status : 'running'}`)));
        for (const m of teamMessages(task)) content.append(teamBubble(m, true));
      } else {
        content.append(h('div', { class: 'wp-section-head' }, h('h2', {}, 'Collective'), h('p', {}, 'Research report · Sample conversation')));
        for (const m of SAMPLE) content.append(teamBubble(m, false));
      }
    } else if (st.tab === 'personal') {
      const lines = personalLog(task, a.id);
      content.append(h('div', { class: 'wp-section-head' }, h('h2', {}, `${nameOf(a)} · Personal`), h('p', {}, 'Work log · read-only')));
      if (!lines.length) content.append(h('p', { class: 'wp-empty' }, a.kind === 'browser' ? 'I’m a research-only Browser Neuron. I haven’t been given any work yet.' : a.id === 'speaker' ? 'I haven’t coordinated a task yet.' : 'I haven’t been given any work yet.'));
      for (const l of lines) content.append(h('div', { class: 'log-line' }, h('span', { class: 'log-time' }, time(l.at)), h('span', {}, l.text)));
    } else {
      content.append(h('div', { class: 'wp-section-head' }, h('h2', {}, 'Output'), h('p', {}, 'Inputs and outputs, newest last')));
      const evs = task?.events ?? [];
      if (!evs.length) content.append(h('p', { class: 'wp-empty' }, 'No Workforce activity yet. Each step of a task appears here as it happens.'));
      if (task?.question) content.append(h('div', { class: 'out-row' }, h('span', { class: 'out-time' }, time(evs[0]?.at)), h('span', { class: 'out-kind request' }, 'request'), h('span', {}, `Griffin → Speaker: ${task.question}`)));
      for (const e of evs) {
        const kind = outputKind(e.status);
        const extra = e.detail?.path ? ` · ${base(e.detail.path)}` : e.detail?.pid ? ` · pid ${e.detail.pid}` : '';
        content.append(h('div', { class: 'out-row' }, h('span', { class: 'out-time' }, time(e.at)), h('span', { class: `out-kind ${kind}` }, kind), h('span', {}, `${STATUS_TEXT[e.status] ?? e.status}${extra}`)));
      }
    }
    if (keepBottom) content.scrollTop = content.scrollHeight;
  }

  // ---------- inspector ----------
  function row(label, value, opts = {}) {
    return h('button', { type: 'button', class: 'insp-row', 'aria-disabled': 'true', title: opts.title ?? 'Preview' }, h('span', {}, label), h('span', { class: 'insp-val' }, value, icon(CHEVRON, 14)));
  }
  function renderInspector() {
    inspector.hidden = !st.inspectorOpen;
    inspector.textContent = '';
    if (!st.inspectorOpen) return;
    const a = agent();
    const nameEl = st.renaming && a.id === 'speaker'
      ? h('input', { class: 'rename', value: st.speakerName, maxlength: '32', 'aria-label': 'Speaker name', onkeydown: (e) => { if (e.key === 'Enter') e.target.blur(); if (e.key === 'Escape') { st.renaming = false; render(); } }, onblur: (e) => { const v = e.target.value.trim(); if (v) { st.speakerName = v; localStorage.setItem('griffin.speakerName', v); } st.renaming = false; render(); } })
      : h('div', { class: 'insp-name' }, nameOf(a), a.id === 'speaker' ? h('button', { type: 'button', class: 'icon-btn', 'aria-label': 'Rename the Speaker', onclick: () => { st.renaming = true; render(); inspector.querySelector('.rename')?.focus(); } }, icon(PENCIL_ICON, 15)) : null);
    inspector.append(
      h('div', { class: 'insp-top' }, h('button', { type: 'button', class: 'insp-close', 'aria-label': 'Hide the inspector', onclick: () => { st.inspectorOpen = false; render(); } }, icon('<path d="M6 6l12 12M18 6L6 18" stroke="currentColor" stroke-width="1.7" stroke-linecap="round"/>', 16))),
      h('div', { class: 'insp-hero' }, avatar(a.kind, 72, 'big'), nameEl),
      h('div', { class: 'insp-tabs', role: 'tablist' }, [['activity', 'Activity'], ['terminal', 'Terminal'], ['library', 'Library']].map(([id, label]) =>
        h('button', { type: 'button', role: 'tab', class: st.inspectorTab === id ? 'on' : '', 'aria-selected': String(st.inspectorTab === id), onclick: () => { st.inspectorTab = id; render(); } }, label))));
    const body = h('div', { class: 'insp-body' });
    inspector.append(body);
    if (st.inspectorTab === 'activity') {
      if (!st.suggestedHidden) {
        body.append(h('div', { class: 'insp-sub' }, h('span', {}, 'Suggested'), h('button', { type: 'button', class: 'link', onclick: () => { st.suggestedHidden = true; render(); } }, 'Hide')),
          h('button', { type: 'button', class: 'insp-rule', 'aria-disabled': 'true', title: 'Preview' }, icon('<path d="M6 3.5h8l4 4V20.5H6z" stroke="currentColor" stroke-width="1.5" fill="none" stroke-linejoin="round"/>', 16), h('span', {}, a.id === 'speaker' ? 'Speaker Rules' : 'Neuron Rules'), icon(CHEVRON, 14)));
      }
      body.append(...[h('div', { class: 'insp-sep' }),
        h('div', { class: 'insp-sub strong' }, h('span', {}, 'Risk Profile'), a.id === 'speaker' ? h('span', { class: 'perm', title: 'Permissions never grant extra access' }, icon('<path d="M12 3l7 3v5c0 4.5-3 8-7 10-4-2-7-5.5-7-10V6z" stroke="currentColor" stroke-width="1.6" fill="none" stroke-linejoin="round"/>', 12), 'Permissions') : null),
        h('div', { class: 'seg' }, Object.keys(RISK).map((k) => h('button', { type: 'button', class: st.risk === k ? 'on' : '', 'aria-pressed': String(st.risk === k), onclick: () => { st.risk = k; render(); } }, k))),
        h('p', { class: 'insp-note' }, RISK[st.risk]),
        h('div', { class: 'insp-reset' }, h('span', { class: 'preview-tag' }, 'Preview · the Core’s access rules don’t change here'), h('button', { type: 'button', class: 'link', onclick: () => { st.risk = 'High'; render(); } }, 'Reset')),
        h('div', { class: 'insp-sep' }),
        row('Personality', 'Default'),
        row('Model', st.feed?.model?.label ?? 'Auto-select', { title: st.feed?.model ? 'The Core’s local model' : 'Preview' }),
        a.id === 'speaker' ? row('Voice', 'Helios 1.0×') : null,
        row('Language', 'Auto-detect'),
        h('div', { class: 'insp-sep' }),
        h('button', { type: 'button', class: 'insp-computer', 'data-testid': 'monitor-open-inspector', onclick: () => openMonitor(computerOf(a)), title: 'Open the Virtual Monitor' },
          h('span', {}, h('strong', {}, a.kind === 'browser' ? `${a.name}’s computer` : 'Main Computer'), h('small', {}, 'No live session · Preview')), icon(MONITOR_ICON, 20))].filter(Boolean));
    } else if (st.inspectorTab === 'terminal') {
      body.append(h('div', { class: 'term-head' }, 'Windows PowerShell · Read-only · Sample'),
        h('pre', { class: 'term' }, 'PS C:\\Griffin\\workspace> Get-ChildItem\n\n    Directory: C:\\Griffin\\workspace\n\nMode      LastWriteTime     Length Name\n----      -------------     ------ ----\n-a---     12/4/2026  1:52 AM  2048 notes.md\n\nPS C:\\Griffin\\workspace> _'));
    } else {
      const saved = (st.feed?.task?.events ?? []).filter((e) => e.status === 'saved' && e.detail?.path);
      if (!saved.length) body.append(h('p', { class: 'wp-empty' }, 'Nothing saved yet. Reports the Speaker saves appear here.'));
      for (const e of saved) body.append(h('div', { class: 'lib-item', title: e.detail.path }, icon('<path d="M6 3.5h8l4 4V20.5H6z" stroke="currentColor" stroke-width="1.5" fill="none" stroke-linejoin="round"/>', 16), h('span', {}, base(e.detail.path)), h('small', {}, time(e.at))));
    }
  }

  function render() { renderRoster(); renderHead(); renderContent(); renderInspector(); root.classList.toggle('insp-closed', !st.inspectorOpen); }

  function select(id) {
    st.selected = id;
    st.tab = id === 'speaker' ? 'group' : 'personal';
    st.atBottom = true;
    render();
  }

  subscribe((f) => { st.feed = f; if (!root.hidden) render(); });
  let poll = null;
  let shown = false;
  return {
    /** The first visit selects the pinned Speaker; coming back keeps the agent and tab that were selected. */
    show() {
      root.hidden = false;
      if (!shown) { shown = true; select('speaker'); } else render();
      refresh();
      clearInterval(poll);
      poll = setInterval(() => { if (!root.hidden && document.visibilityState === 'visible') refresh(); }, 4000);
    },
    hide() { root.hidden = true; clearInterval(poll); poll = null; },
    get selection() { return { agent: st.selected, tab: st.tab, inspectorTab: st.inspectorTab }; },
  };
}
