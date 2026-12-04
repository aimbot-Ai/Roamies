// Virtual Monitor, from the draft: the Griffin menu on the left, the computer's desktop in the centre with the agent's
// animation at the top centre, Connections / Output / Terminal on the right. The shared Worker / Main Computer shows the
// dark Windows Store desktop; each Browser Neuron its own silver Chrome desktop. Full screen hides both sidebars, minus
// steps down (full screen -> normal -> minimized), X minimizes (never closes), Escape returns to normal.
// No live computer session exists yet, so the desktop is a labelled Preview: Watching is read-only, and Take control is a
// separate mode that only says "Control mode · Preview" — nothing is sent to any computer.
import { avatar } from './workforce.js';
import { STATUS_TEXT, subscribe } from './workforce-feed.js';

const COMPUTERS = {
  main: { label: 'Main Computer', sub: 'Shared Neuron computer', kind: 'worker', art: 'assets/monitor/desktop-worker.jpg', variant: 'dark' },
  'browser-1': { label: 'Browser Neuron 1', sub: 'Browser Neuron 1’s isolated computer', kind: 'browser', art: 'assets/monitor/desktop-browser.jpg', variant: 'silver' },
  'browser-2': { label: 'Browser Neuron 2', sub: 'Browser Neuron 2’s isolated computer', kind: 'browser', art: 'assets/monitor/desktop-browser.jpg', variant: 'silver' },
};

function h(tag, attrs = {}, ...kids) {
  const n = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) {
    if (v == null || v === false) continue;
    if (k === 'class') n.className = v;
    else if (k === 'html') n.innerHTML = v; // static markup only
    else if (k.startsWith('on')) n.addEventListener(k.slice(2), v);
    else n.setAttribute(k, v === true ? '' : v);
  }
  for (const k of kids.flat()) if (k != null && k !== false) n.append(k instanceof Node ? k : String(k));
  return n;
}
const svg = (paths, size = 18) => h('span', { class: 'ico', html: `<svg viewBox="0 0 24 24" width="${size}" height="${size}" aria-hidden="true">${paths}</svg>` });
const I = {
  back: '<path d="M14 6l-6 6 6 6" stroke="currentColor" stroke-width="1.8" fill="none" stroke-linecap="round" stroke-linejoin="round"/>',
  expand: '<path d="M4 9V4h5M20 9V4h-5M4 15v5h5M20 15v5h-5" stroke="currentColor" stroke-width="1.7" fill="none" stroke-linecap="round" stroke-linejoin="round"/>',
  shrink: '<path d="M9 4v5H4M15 4v5h5M9 20v-5H4M15 20v-5h5" stroke="currentColor" stroke-width="1.7" fill="none" stroke-linecap="round" stroke-linejoin="round"/>',
  minus: '<path d="M5 12h14" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"/>',
  x: '<path d="M6 6l12 12M18 6L6 18" stroke="currentColor" stroke-width="1.7" stroke-linecap="round"/>',
  eye: '<path d="M2.5 12S6 5.5 12 5.5 21.5 12 21.5 12 18 18.5 12 18.5 2.5 12 2.5 12z" stroke="currentColor" stroke-width="1.6" fill="none"/><circle cx="12" cy="12" r="2.8" stroke="currentColor" stroke-width="1.6" fill="none"/>',
  cloud: '<path d="M7 18h10a4 4 0 00.5-8 6 6 0 00-11.3 1.5A3.3 3.3 0 007 18z" stroke="currentColor" stroke-width="1.5" fill="none" stroke-linejoin="round"/>',
  laptop: '<rect x="5" y="5.5" width="14" height="9.5" rx="1.2" stroke="currentColor" stroke-width="1.5" fill="none"/><path d="M3 18.5h18" stroke="currentColor" stroke-width="1.5" stroke-linecap="round"/>',
  plus: '<path d="M12 5v14M5 12h14" stroke="currentColor" stroke-width="1.7" stroke-linecap="round"/>',
  monitor: '<rect x="3" y="4" width="18" height="12.5" rx="1.8" stroke="currentColor" stroke-width="1.6" fill="none"/><path d="M8.5 20h7M12 16.5V20" stroke="currentColor" stroke-width="1.6" stroke-linecap="round"/>',
  gear: '<circle cx="12" cy="12" r="3" stroke="currentColor" stroke-width="1.6" fill="none"/><path d="M19.4 13.5a7.6 7.6 0 000-3l2-1.5-2-3.4-2.3.9a7.5 7.5 0 00-2.6-1.5L14 2.5h-4l-.5 2.5a7.5 7.5 0 00-2.6 1.5l-2.3-.9-2 3.4 2 1.5a7.6 7.6 0 000 3l-2 1.5 2 3.4 2.3-.9a7.5 7.5 0 002.6 1.5l.5 2.5h4l.5-2.5a7.5 7.5 0 002.6-1.5l2.3.9 2-3.4z" stroke="currentColor" stroke-width="1.5" fill="none" stroke-linejoin="round"/>',
  newchat: '<path d="M13.5 4.5H6a1.5 1.5 0 00-1.5 1.5v12A1.5 1.5 0 006 19.5h12a1.5 1.5 0 001.5-1.5v-7.5" stroke="currentColor" stroke-width="1.8" fill="none" stroke-linecap="round"/><path d="M17.8 3.7a1.6 1.6 0 012.3 2.3l-7.4 7.4-3.1.8.8-3.1z" stroke="currentColor" stroke-width="1.8" fill="none" stroke-linejoin="round"/>',
  collapse: '<path d="M12 6l-6 6 6 6M19 6l-6 6 6 6" stroke="currentColor" stroke-width="1.7" fill="none" stroke-linecap="round" stroke-linejoin="round"/>',
  search: '<circle cx="10.5" cy="10.5" r="6.5" stroke="currentColor" stroke-width="1.8" fill="none"/><path d="M15.5 15.5l5 5" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"/>',
};

export function mountMonitor(root, { getLists, onClose, openChat, goHome, goWorkforce, newChat, openSettings, openSearch }) {
  const st = { open: false, state: 'normal', computer: 'main', watch: true, rightTab: 'connections', origin: 'home', leftHidden: false, feed: null };
  subscribe((f) => { st.feed = f; if (st.open && st.rightTab === 'output') render(); });

  function setState(s) { st.state = s; render(); }
  const minus = () => setState(st.state === 'expanded' ? 'normal' : 'minimized');

  function navItem(label, paths, onclick, disabled) {
    return h('button', { type: 'button', class: 'nav-item', 'aria-disabled': disabled ? 'true' : null, title: disabled ? `${label} · Coming soon` : null, onclick: disabled ? null : onclick }, svg(paths, 24), h('span', {}, label));
  }

  function left() {
    const { pinned = [], chats = [] } = getLists();
    const list = (items) => items.length ? h('ul', {}, items.slice(0, 6).map((c) => h('li', {}, h('button', { type: 'button', class: 'vm-chat', title: c.title, onclick: () => { close(); openChat(c.id); } }, c.title)))) : h('p', { class: 'empty' }, 'None yet.');
    return h('aside', { class: 'vm-left', 'aria-label': 'Griffin menu' },
      h('div', { class: 'vm-left-top' },
        h('button', { type: 'button', class: 'search-box vm-search', onclick: () => { close(); openSearch(); } }, svg(I.search, 20), h('span', {}, 'Search')),
        h('button', { type: 'button', class: 'icon-btn', 'aria-label': 'Collapse menu', title: 'Collapse', onclick: () => { st.leftHidden = true; render(); } }, svg(I.collapse, 20))),
      h('div', { class: 'vm-left-body' },
        h('nav', { class: 'vm-nav' },
          navItem('Home', '<path d="M4 10.5l8-6.5 8 6.5V20H14.5v-5.5h-5V20H4z" stroke="currentColor" stroke-width="1.6" fill="none" stroke-linejoin="round"/>', () => { close(); goHome(); }),
          navItem('Workforce', '<circle cx="7" cy="7" r="3.2" stroke="currentColor" stroke-width="1.6" fill="none"/><circle cx="17" cy="7" r="3.2" stroke="currentColor" stroke-width="1.6" fill="none"/><circle cx="7" cy="17" r="3.2" stroke="currentColor" stroke-width="1.6" fill="none"/><circle cx="17" cy="17" r="3.2" stroke="currentColor" stroke-width="1.6" fill="none"/>', () => { close(); goWorkforce(); }),
          navItem('Projects', '<path d="M3.5 6.5a1 1 0 011-1h5l2 2.2h8a1 1 0 011 1V18a1 1 0 01-1 1h-15a1 1 0 01-1-1z" stroke="currentColor" stroke-width="1.6" fill="none" stroke-linejoin="round"/>', null, true),
          navItem('Connections', '<path d="M9 3.5h3.2v2.2a1.8 1.8 0 103.6 0V3.5H19a1.5 1.5 0 011.5 1.5v4.2h-2.2a1.8 1.8 0 100 3.6h2.2V19a1.5 1.5 0 01-1.5 1.5h-4v-2.2a1.8 1.8 0 10-3.6 0v2.2H5A1.5 1.5 0 013.5 19v-4.2h2.2a1.8 1.8 0 100-3.6H3.5V5A1.5 1.5 0 015 3.5z" fill="currentColor"/>', null, true),
          navItem('More', '<circle cx="5" cy="12" r="1.7" fill="currentColor"/><circle cx="12" cy="12" r="1.7" fill="currentColor"/><circle cx="19" cy="12" r="1.7" fill="currentColor"/>', null, true)),
        h('h3', {}, 'Pinned'), list(pinned),
        h('h3', {}, 'Recents'), list(chats)),
      h('div', { class: 'rail-foot' },
        h('div', { class: 'foot-cluster' },
          h('button', { type: 'button', onclick: () => { close(); newChat(); } }, svg(I.newchat), 'New'),
          h('button', { type: 'button', class: 'foot-icon on', 'aria-pressed': 'true', 'aria-label': 'Virtual Monitor (open)', title: 'Virtual Monitor' }, svg(I.monitor, 20)),
          h('button', { type: 'button', class: 'foot-icon', 'aria-label': 'Settings', title: 'Settings', onclick: () => openSettings() }, svg(I.gear, 20))),
        h('div', { class: 'avatar', 'aria-label': 'Owner' }, 'M')));
  }

  function chrome() {
    const expanded = st.state === 'expanded';
    return h('div', { class: 'vm-chrome' },
      h('button', { type: 'button', 'data-testid': 'vm-fullscreen', 'aria-label': expanded ? 'Exit full screen' : 'Full screen', title: expanded ? 'Exit full screen' : 'Full screen', onclick: () => setState(expanded ? 'normal' : 'expanded') }, svg(expanded ? I.shrink : I.expand, 16)),
      h('button', { type: 'button', 'data-testid': 'vm-minus', 'aria-label': expanded ? 'Minimize to normal view' : 'Minimize', title: expanded ? 'Minimize to normal view' : 'Minimize', onclick: minus }, svg(I.minus, 16)),
      h('button', { type: 'button', 'data-testid': 'vm-x', 'aria-label': 'Minimize the Virtual Monitor', title: 'X: minimize monitor (doesn’t close)', onclick: () => setState('minimized') }, svg(I.x, 16)));
  }

  function centre() {
    const c = COMPUTERS[st.computer];
    const backLabel = st.origin === 'workforce' ? 'Back to Workplace' : 'Back to Home';
    const screen = h('div', { class: `vm-screen ${c.variant}`, 'data-testid': 'vm-screen', 'data-desktop': c.variant, role: 'img', 'aria-label': `${c.label} desktop (preview)`, style: `background-image:url("${c.art}")` },
      h('span', { class: 'vm-badge' }, 'Preview · No live session connected'),
      st.watch ? null : h('span', { class: 'vm-badge control', 'data-testid': 'vm-control-badge' }, 'Control mode · Preview'));
    return h('main', { class: 'vm-centre' },
      h('div', { class: 'vm-top' },
        h('button', { type: 'button', class: 'vm-back', 'data-testid': 'vm-back', onclick: close }, svg(I.back, 14), backLabel),
        h('div', { class: 'vm-agent', title: c.label }, avatar(c.kind, 46)),
        h('div', { class: 'vm-top-right' }, h('button', { type: 'button', class: 'vm-share', 'aria-disabled': 'true', title: 'Share · Preview' }, 'Share'), chrome())),
      h('div', { class: 'vm-switch', role: 'tablist', 'aria-label': 'Computer' },
        Object.entries(COMPUTERS).map(([id, x]) => h('button', { type: 'button', role: 'tab', class: st.computer === id ? 'on' : '', 'aria-selected': String(st.computer === id), 'data-computer': id,
          // Switching computers always goes back to Watching, and never carries another agent's feed over.
          onclick: () => { st.computer = id; st.watch = true; render(); } }, x.label))),
      h('div', { class: 'vm-screen-wrap' }, screen),
      h('div', { class: 'vm-mode', role: 'group', 'aria-label': 'Mode' },
        h('button', { type: 'button', class: st.watch ? 'on' : '', 'aria-pressed': String(st.watch), 'data-testid': 'vm-watch', onclick: () => { st.watch = true; render(); } }, svg(I.eye, 16), 'Watching'),
        h('button', { type: 'button', class: st.watch ? '' : 'on', 'aria-pressed': String(!st.watch), 'data-testid': 'vm-take-control', title: 'Preview: no live session is connected, so nothing is controlled', onclick: () => { st.watch = false; render(); } }, 'Take control')));
  }

  function right() {
    const c = COMPUTERS[st.computer];
    const body = h('div', { class: 'vm-right-body' });
    if (st.rightTab === 'connections') {
      const conn = (ico, name) => h('div', { class: 'vm-conn' }, svg(ico, 20), h('div', {}, h('strong', {}, name), h('small', {}, h('i', { class: 'dot' }), 'Not connected · Preview')),
        h('span', { class: 'toggle', role: 'switch', 'aria-checked': 'false', 'aria-disabled': 'true', title: 'Preview' }));
      body.append(
        h('div', { class: 'vm-right-head' }, h('h2', {}, 'Connections'), h('button', { type: 'button', class: 'link-blue', 'aria-disabled': 'true', title: 'Preview' }, 'Disconnect All')),
        h('div', { class: 'vm-card' }, conn(I.cloud, 'Cloud'), conn(I.laptop, 'Main-DESKTOP'), conn(I.laptop, 'Laptop'),
          h('button', { type: 'button', class: 'vm-add', 'aria-disabled': 'true', title: 'Preview' }, svg(I.plus, 18), 'Add connection')),
        h('p', { class: 'vm-note' }, 'No computer is connected to this preview.'),
        h('h2', { class: 'vm-h2' }, 'Virtual Computer'), h('p', { class: 'vm-sub' }, c.sub),
        h('div', { class: 'vm-card vm-row' }, h('span', {}, 'Disk space'), h('span', { class: 'muted' }, 'Preview')),
        h('button', { type: 'button', class: 'vm-card vm-reset', 'aria-disabled': 'true', title: 'Preview · not wired' }, h('strong', {}, 'Reset computer'), h('small', {}, 'Rebuild from the last saved snapshot. Recent changes may be lost. (Preview)')));
    } else if (st.rightTab === 'output') {
      body.append(h('div', { class: 'vm-right-head' }, h('h2', {}, 'Output')));
      // Only the shared Worker computer shows the Workforce's real task steps; a Browser Neuron's computer never shows
      // another agent's feed.
      const evs = st.computer === 'main' ? (st.feed?.task?.events ?? []) : [];
      if (!evs.length) body.append(h('p', { class: 'vm-note' }, 'No live session connected.'));
      for (const e of evs) body.append(h('div', { class: 'out-row' }, h('span', { class: 'out-time' }, new Date(e.at).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })), h('span', {}, STATUS_TEXT[e.status] ?? e.status)));
    } else {
      body.append(h('div', { class: 'vm-right-head' }, h('h2', {}, 'Terminal')), h('div', { class: 'term-head' }, 'Windows PowerShell · Read-only · Sample'),
        h('pre', { class: 'term' }, 'PS C:\\> # No live session connected.\nPS C:\\> _'));
    }
    return h('aside', { class: 'vm-right', 'aria-label': 'Monitor inspector' }, body,
      h('div', { class: 'vm-right-tabs', role: 'tablist' }, [['connections', 'Connections'], ['output', 'Output'], ['terminal', 'Terminal']].map(([id, label]) =>
        h('button', { type: 'button', role: 'tab', class: st.rightTab === id ? 'on' : '', 'aria-selected': String(st.rightTab === id), onclick: () => { st.rightTab = id; render(); } }, label))));
  }

  function minimized() {
    const c = COMPUTERS[st.computer];
    return h('div', { class: 'vm-min', 'data-testid': 'vm-minimized' },
      h('div', { class: 'vm-min-card' }, avatar(c.kind, 64),
        h('p', {}, `${c.label} · minimized`),
        h('button', { type: 'button', class: 'vm-restore', 'data-testid': 'vm-restore', onclick: () => setState('normal') }, 'Restore Virtual Monitor'),
        h('button', { type: 'button', class: 'vm-pip', 'aria-disabled': 'true', title: 'Picture-in-Picture · Preview (a view only, never a permission)' }, 'Picture-in-Picture · Preview'),
        h('button', { type: 'button', class: 'vm-back', onclick: close }, svg(I.back, 14), st.origin === 'workforce' ? 'Back to Workplace' : 'Back to Home')));
  }

  function render() {
    root.hidden = !st.open;
    root.textContent = '';
    if (!st.open) return;
    root.dataset.state = st.state;
    root.dataset.computer = st.computer;
    if (st.state === 'minimized') { root.append(minimized()); return; }
    const showLeft = st.state === 'normal' && !st.leftHidden;
    const shell = h('div', { class: `vm-shell ${st.state}${showLeft ? '' : ' no-left'}` },
      showLeft ? left() : null,
      st.state === 'normal' && st.leftHidden ? h('button', { type: 'button', class: 'vm-left-open icon-btn', 'aria-label': 'Show menu', onclick: () => { st.leftHidden = false; render(); } }, svg('<path d="M12 6l6 6-6 6M5 6l6 6-6 6" stroke="currentColor" stroke-width="1.7" fill="none" stroke-linecap="round" stroke-linejoin="round"/>', 20)) : null,
      centre(),
      st.state === 'normal' ? right() : null);
    root.append(shell);
  }

  function open({ computer = 'main', origin = 'home' } = {}) {
    st.open = true; st.state = 'normal'; st.watch = true; st.computer = COMPUTERS[computer] ? computer : 'main'; st.origin = origin;
    document.body.classList.add('monitor-open');
    render();
  }
  function close() {
    st.open = false;
    document.body.classList.remove('monitor-open');
    render();
    onClose(st.origin);
  }
  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && st.open && st.state !== 'normal') { e.stopPropagation(); setState('normal'); }
  });
  return { open, close, get isOpen() { return st.open; }, refresh() { if (st.open && st.state === 'normal') render(); }, get state() { return { ...st, feed: undefined }; } };
}
