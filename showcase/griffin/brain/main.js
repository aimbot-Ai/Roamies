// Griffin's 3D brain workspace (the approved design, from the standalone preview) — UI glue. Milestone 5: the floating
// chat drives the real Workforce through task-chat.js; the brain assets ship inside the app (brain-data/, see build.sh).
import { BrainEnvironment, fetchWithProgress, parsePLY } from './brain.js';
import { createTaskChat } from './task-chat.js';

const $ = (s) => document.querySelector(s);
const body = document.body;
const params = new URLSearchParams(location.search);

// ---------------------------------------------------------------------------
// Exposed state for verification / dev tooling
// ---------------------------------------------------------------------------
const preview = {
  ready: false, error: null, stage: 'init',
  vertexCount: null, parsedVertexCount: null, renderedVertexCount: null,
  timings: {},
  ui: { sidebarOpen: false, chatOpen: false, chatMode: localStorage.getItem('griffin.chatMode') || 'side', labelMode: localStorage.getItem('griffin.labelMode') || 'auto' },
  get camera() { return env ? env.cameraState() : null; },
  get focus() { return env?.focus ? { id: env.focus.id, name: env.focus.name, regionName: env.focus.regionName, source: env.focus.source } : null; },
  get labels() { return env ? { mode: env.labelMode, level: env.labelLevel(), visible: env.visibleLabels.slice(), visibleLevels: env.visibleLabels.map((id) => env.labelDefs.find((l) => l.id === id)?.level) } : null; },
  get fps() { return env ? +env.fps.toFixed(1) : 0; },
  get frames() { return env ? env.frames : 0; },
  get glErrors() { return env ? env.glErrors.slice() : []; },
  // preview branches (visual only): decorative curves, not real memory relationships
  get branches() { return env ? env.branchState() : null; },
  get lastPick() { return env?.lastPick ? { index: env.lastPick.index, regionId: env.lastPick.regionId } : null; },
  api: {},
  dev: {},
};
window.__preview = preview;
let env = null;
Object.defineProperty(window, "__env", { get: () => env });

// ---------------------------------------------------------------------------
// Loading
// ---------------------------------------------------------------------------
const loaderFill = $('#loaderFill'), loaderText = $('#loaderText');
function progress(f, text) { loaderFill.style.width = `${Math.round(f * 100)}%`; if (text) loaderText.textContent = text; }

async function boot() {
  const t0 = performance.now();
  preview.stage = 'download';
  const [plyBuf, attrBuf, normalBuf, meta] = await Promise.all([
    fetchWithProgress('brain-data/Brain_pc_coldhot_ed.ply', (f) => progress(f * 0.85, `Loading neural map · ${Math.round(f * 100)}%`)),
    fetchWithProgress('brain-data/point-attrs.bin'),
    fetchWithProgress('brain-data/point-normals.bin'),
    fetch('brain-data/regions.json').then((r) => r.json()),
  ]);
  preview.timings.downloadMs = Math.round(performance.now() - t0);
  preview.stage = 'parse';
  progress(0.9, 'Mapping regions…');
  await new Promise((r) => setTimeout(r, 0));
  const t1 = performance.now();
  const ply = parsePLY(plyBuf);
  preview.timings.parseMs = Math.round(performance.now() - t1);
  preview.vertexCount = ply.vertexCount;
  preview.parsedVertexCount = ply.positions.length / 3;
  const attrs = new Uint8Array(attrBuf);
  if (attrs.length !== ply.vertexCount * 2) throw new Error(`region attributes (${attrs.length / 2}) do not match vertex count (${ply.vertexCount})`);

  preview.stage = 'gpu';
  const t2 = performance.now();
  const normals = new Int8Array(normalBuf);
  if (normals.length !== ply.vertexCount * 3) throw new Error('normals do not match vertex count');
  env = new BrainEnvironment($('#brain'), { ply, attrs, normals, meta });
  preview.timings.initMs = Math.round(performance.now() - t2);
  preview.timings.pickIndexMs = Math.round(env.pickIndexMs);
  preview.renderedVertexCount = env.geometry.drawRange.count === Infinity ? env.geometry.attributes.position.count : Math.min(env.geometry.drawRange.count, env.geometry.attributes.position.count);
  preview.regions = env.regions.map((r) => ({ id: r.id, name: r.name, pointCount: r.pointCount }));
  try {
    const gl = env.renderer.getContext();
    const dbg = gl.getExtension('WEBGL_debug_renderer_info');
    preview.gpu = dbg ? gl.getParameter(dbg.UNMASKED_RENDERER_WEBGL) : gl.getParameter(gl.RENDERER);
  } catch { preview.gpu = 'unknown'; }

  env.labelMode = preview.ui.labelMode;
  env.addEventListener('focus', (e) => onFocusChanged(e.detail));
  setupUI(meta);
  if (params.get('devDemo') === '1') setDevDemo(true);
  // DEV ONLY: ?debugRegions=1 shows flat region colours (segmentation check), =2 shows raw PLY colours
  if (params.get('debugRegions')) env.uniforms.uRegionDebug.value = Number(params.get('debugRegions')) || 1;

  // first frame rendered -> hide loader
  const waitFrame = () => new Promise((r) => { const f = () => (env.frames > 0 ? r() : requestAnimationFrame(f)); f(); });
  await waitFrame();
  progress(1);
  $('#loader').classList.add('done');
  setTimeout(() => $('#loader').remove(), 600);
  preview.timings.totalMs = Math.round(performance.now() - t0);
  preview.stage = 'ready';
  preview.ready = true;
}

boot().catch((err) => {
  console.error('[griffin] the neural map failed to load:', err);
  preview.error = String(err?.message || err);
  preview.stage = 'error';
  loaderText.textContent = 'Could not load the neural map — see console.';
});

// ---------------------------------------------------------------------------
// UI
// ---------------------------------------------------------------------------
const ICONS = {
  history: '<path d="M4 12a8 8 0 108-8 8 8 0 00-6.2 3M4 4v4h4M12 8v4l3 2" stroke="currentColor" stroke-width="1.6" fill="none" stroke-linecap="round" stroke-linejoin="round"/>',
  search: '<circle cx="11" cy="11" r="6.5" stroke="currentColor" stroke-width="1.6" fill="none"/><path d="M16 16l4 4" stroke="currentColor" stroke-width="1.6" stroke-linecap="round"/>',
  brain: '<path d="M9 4.5a3 3 0 00-3 3 3 3 0 00-1.5 5.3A3.2 3.2 0 007 18.5a2.5 2.5 0 005 0V6.5a2 2 0 00-3-2zM15 4.5a3 3 0 013 3 3 3 0 011.5 5.3 3.2 3.2 0 01-2.5 5.7 2.5 2.5 0 01-5 0" stroke="currentColor" stroke-width="1.5" fill="none" stroke-linejoin="round"/>',
  neurons: '<circle cx="12" cy="12" r="2.4" stroke="currentColor" stroke-width="1.6" fill="none"/><circle cx="5" cy="6" r="1.6" stroke="currentColor" stroke-width="1.4" fill="none"/><circle cx="19" cy="7" r="1.6" stroke="currentColor" stroke-width="1.4" fill="none"/><circle cx="17" cy="19" r="1.6" stroke="currentColor" stroke-width="1.4" fill="none"/><path d="M6.3 7l3.9 3.4M17.6 8l-3.8 2.8M13.6 13.8l2.6 3.7" stroke="currentColor" stroke-width="1.4"/>',
  memory: '<ellipse cx="12" cy="6" rx="7" ry="2.6" stroke="currentColor" stroke-width="1.6" fill="none"/><path d="M5 6v6c0 1.4 3.1 2.6 7 2.6s7-1.2 7-2.6V6M5 12v6c0 1.4 3.1 2.6 7 2.6s7-1.2 7-2.6v-6" stroke="currentColor" stroke-width="1.6" fill="none"/>',
  settings: '<circle cx="12" cy="12" r="3" stroke="currentColor" stroke-width="1.6" fill="none"/><path d="M12 3v2.5M12 18.5V21M3 12h2.5M18.5 12H21M5.6 5.6l1.8 1.8M16.6 16.6l1.8 1.8M5.6 18.4l1.8-1.8M16.6 7.4l1.8-1.8" stroke="currentColor" stroke-width="1.6" stroke-linecap="round"/>',
};
const svg = (k) => `<svg viewBox="0 0 24 24" width="19" height="19" aria-hidden="true">${ICONS[k]}</svg>`;
const NAV = [
  { id: 'chat-history', label: 'Chat History', icon: 'history' },
  { id: 'search', label: 'Search', icon: 'search' },
  { id: 'brain-regions', label: 'Brain Regions', icon: 'brain' },
  { id: 'autonomous-neurons', label: 'Autonomous Neurons', icon: 'neurons' },
  { id: 'memory-knowledge', label: 'Memory and Knowledge', icon: 'memory' },
  { id: 'settings', label: 'Settings', icon: 'settings' },
];

let searchItems = [];
function setupUI(meta) {
  // ---- sidebar ----
  const list = $('#navList');
  for (const item of NAV) {
    const li = document.createElement('li');
    li.innerHTML = `<button class="nav-item" data-nav="${item.id}" aria-expanded="false">${svg(item.icon)}<span>${item.label}</span></button><div class="nav-sub" hidden></div>`;
    list.appendChild(li);
    const btn = li.querySelector('.nav-item'), sub = li.querySelector('.nav-sub');
    sub.innerHTML = navSubContent(item.id);
    btn.addEventListener('click', () => {
      if (item.id === 'search') { $('#searchInput').focus(); return; }
      const open = btn.getAttribute('aria-expanded') !== 'true';
      btn.setAttribute('aria-expanded', String(open));
      sub.hidden = !open;
    });
  }
  list.querySelectorAll('.region-link').forEach((b) => b.addEventListener('click', () => {
    if (b.dataset.region === '__overview') { env.clearFocus({ resetView: true }); return; }
    env.focusRegion(b.dataset.region, { source: 'sidebar' });
  }));
  list.querySelectorAll('.seg button').forEach((b) => b.addEventListener('click', () => {
    if (b.dataset.labels) setLabelMode(b.dataset.labels);
    if (b.dataset.chatmode) setChatMode(b.dataset.chatmode);
  }));
  $('#devDemo')?.addEventListener('change', (e) => setDevDemo(e.target.checked));
  syncSettings();
  $('#menuBtn').addEventListener('click', () => setSidebar(!preview.ui.sidebarOpen));

  // ---- search ----
  searchItems = [
    { id: '__overview', text: 'Whole brain', kind: 'Overview', run: () => env.clearFocus({ resetView: true }) },
    ...env.regions.map((r) => ({ id: r.id, text: r.name, kind: 'Region', run: () => env.focusRegion(r.id, { source: 'search' }) })),
    ...env.labelDefs.filter((l) => l.level >= 2 && !env.regionById[l.id]).map((l) => ({ id: l.id, text: l.side ? `${l.text} · ${l.side}` : l.text, kind: env.regionById[l.region].name, run: () => env.focusLabel(l.id) })),
  ];
  setupSearch();

  // ---- chat ----
  setupChat();
  setChatMode(preview.ui.chatMode, { silent: true });

  // ---- keyboard ----
  window.addEventListener('keydown', (e) => {
    const typing = /^(INPUT|TEXTAREA)$/.test(document.activeElement?.tagName);
    if (e.altKey && (e.key === 'm' || e.key === 'M')) { e.preventDefault(); setChatMode(preview.ui.chatMode === 'side' ? 'bottom' : 'side'); return; }
    if (e.altKey && (e.key === 'c' || e.key === 'C')) { e.preventDefault(); setChatOpen(!preview.ui.chatOpen); return; }
    if (e.altKey && (e.key === 'l' || e.key === 'L')) { e.preventDefault(); setLabelMode({ auto: 'all', all: 'off', off: 'auto' }[env.labelMode]); return; }
    if (e.key === 'Escape') {
      if (typing) { document.activeElement.blur(); closeResults(); return; }
      if (preview.ui.chatOpen) { setChatOpen(false); return; }
      if (env.focus) { env.clearFocus({ resetView: true }); return; }
      if (preview.ui.sidebarOpen) setSidebar(false);
      return;
    }
    if (!typing && e.key === '/') { e.preventDefault(); $('#searchInput').focus(); }
  });

  // ---- API for verification & future wiring ----
  Object.assign(preview.api, {
    focusRegion: (id) => env.focusRegion(id, { source: 'api' }),
    clearFocus: (resetView = true) => env.clearFocus({ resetView }),
    resetView: () => env.resetView(),
    setChatMode, setChatOpen, setLabelMode, setSidebar,
    pickAt: (x, y) => { const h = env.pick(x, y); return h ? { index: h.index, regionId: h.regionId } : null; },
    projectRegion: (id) => projectToScreen(env.regionById[id]?.anchorV),
    projectCentroid: (id) => projectToScreen(env.regionById[id]?.centroidV),
    projectLabel: (id) => projectToScreen(env.labelDefs.find((l) => l.id === id)?.anchorV),
    labelInfo: () => env.labelDefs.map((l) => ({ id: l.id, level: l.level, ...projectToScreen(l.anchorV), facing: +l.anchorV.clone().normalize().dot(env.camera.position.clone().sub(l.anchorV).normalize()).toFixed(3) })),
    /** projected screen-space bounds of the brain (sample of the real points), in CSS px */
    brainScreenBounds: (stride = 37) => {
      const p = env.positions, v = env.camera.position.clone();
      let x0 = Infinity, x1 = -Infinity, y0 = Infinity, y1 = -Infinity;
      for (let i = 0; i < env.vertexCount; i += stride) {
        const s = projectToScreen(v.set(p[i * 3], p[i * 3 + 1], p[i * 3 + 2]));
        x0 = Math.min(x0, s.x); x1 = Math.max(x1, s.x); y0 = Math.min(y0, s.y); y1 = Math.max(y1, s.y);
      }
      return { left: x0, right: x1, top: y0, bottom: y1, width: x1 - x0, height: y1 - y0, heightFrac: (y1 - y0) / innerHeight, widthFrac: (x1 - x0) / innerWidth };
    },
    setRegionActivity: (id, level) => env.setRegionActivity(id, level),
    checkGlErrors: () => env.checkGlErrors().slice(),
  });
  preview.dev.demoActivity = setDevDemo; // DEV ONLY — off by default
}

function projectToScreen(v) {
  if (!v) return null;
  const p = v.clone().project(env.camera);
  return { x: (p.x * 0.5 + 0.5) * window.innerWidth, y: (-p.y * 0.5 + 0.5) * window.innerHeight };
}

function navSubContent(id) {
  if (id === 'brain-regions') {
    return `<button class="region-link" data-region="__overview"><span class="sw" style="opacity:.4"></span>Whole brain</button>` +
      env.regions.map((r) => `<button class="region-link" data-region="${r.id}"><span class="sw"></span>${r.name}</button>`).join('');
  }
  if (id === 'settings') {
    return `
      <div class="setting"><span>Region labels</span>
        <div class="seg" role="group" aria-label="Region labels">
          <button data-labels="auto">Zoom</button><button data-labels="all">All</button><button data-labels="off">Off</button>
        </div></div>
      <div class="setting"><span>Chat panel</span>
        <div class="seg" role="group" aria-label="Chat panel mode">
          <button data-chatmode="side">Side</button><button data-chatmode="bottom">Bottom</button>
        </div></div>
      <div class="kbd">Alt+M panel mode · Alt+C chat · Alt+L labels · / search · Esc back</div>
      <label class="dev-row"><input type="checkbox" id="devDemo" /> Dev only: demo activity glow</label>`;
  }
  const notes = {
    'chat-history': 'Not connected yet.',
    'autonomous-neurons': 'Placeholder — not connected.',
    'memory-knowledge': 'Placeholder — not connected.',
  };
  return `<div class="muted">${notes[id] || ''}</div>`;
}

function syncSettings() {
  document.querySelectorAll('[data-labels]').forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.labels === preview.ui.labelMode)));
  document.querySelectorAll('[data-chatmode]').forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.chatmode === preview.ui.chatMode)));
  document.querySelectorAll('.region-link').forEach((b) => b.classList.toggle('active', !!env?.focus && b.dataset.region === env.focus.id));
}

function setSidebar(open) {
  preview.ui.sidebarOpen = open;
  body.classList.toggle('sidebar-open', open);
  $('#menuBtn').setAttribute('aria-expanded', String(open));
  $('#menuBtn').setAttribute('aria-label', open ? 'Close menu' : 'Open menu');
  $('#sidebar').setAttribute('aria-hidden', String(!open));
}

function setLabelMode(mode) {
  preview.ui.labelMode = mode;
  localStorage.setItem('griffin.labelMode', mode);
  if (env) env.labelMode = mode;
  syncSettings();
}

function setDevDemo(on) {
  env.devDemo = !!on;
  if (!on) env.activity.fill(0);
  const cb = $('#devDemo'); if (cb) cb.checked = !!on;
  preview.dev.demoOn = !!on;
}

function onFocusChanged(f) {
  const chip = $('#focusChip');
  chip.hidden = !f;
  if (f) $('#focusChipText').textContent = f.name;
  syncSettings();
}

// ---- search ---------------------------------------------------------------
let resultSel = 0, results = [];
function setupSearch() {
  const input = $('#searchInput'), ul = $('#searchResults'), box = $('#search');
  const render = () => {
    const q = input.value.trim().toLowerCase();
    results = q ? searchItems.filter((it) => it.text.toLowerCase().includes(q) || it.kind.toLowerCase().includes(q) || it.id.includes(q.replace(/\s+/g, '_'))) : searchItems.filter((it) => it.kind === 'Region' || it.kind === 'Overview');
    results.sort((a, b) => (b.text.toLowerCase().startsWith(q) ? 1 : 0) - (a.text.toLowerCase().startsWith(q) ? 1 : 0));
    resultSel = Math.min(resultSel, Math.max(0, results.length - 1));
    ul.innerHTML = results.length
      ? results.map((r, i) => `<li role="option" data-i="${i}" aria-selected="${i === resultSel}"><span>${r.text}</span><span class="kind">${r.kind}</span></li>`).join('')
      : '<li class="empty">No matching region</li>';
    ul.hidden = false;
    box.setAttribute('aria-expanded', 'true');
  };
  input.addEventListener('focus', render);
  input.addEventListener('input', () => { resultSel = 0; render(); });
  input.addEventListener('keydown', (e) => {
    if (e.key === 'ArrowDown') { e.preventDefault(); resultSel = Math.min(results.length - 1, resultSel + 1); render(); }
    else if (e.key === 'ArrowUp') { e.preventDefault(); resultSel = Math.max(0, resultSel - 1); render(); }
    else if (e.key === 'Enter') { e.preventDefault(); if (results[resultSel]) choose(results[resultSel]); }
  });
  ul.addEventListener('mousedown', (e) => {
    const li = e.target.closest('li[data-i]');
    if (!li) return;
    e.preventDefault();
    choose(results[+li.dataset.i]);
  });
  input.addEventListener('blur', () => setTimeout(closeResults, 120));
  $('#focusChip').addEventListener('click', () => env.clearFocus({ resetView: true }));
  function choose(item) {
    item.run();
    input.value = '';
    closeResults();
    input.blur();
  }
}
function closeResults() { $('#searchResults').hidden = true; $('#search').setAttribute('aria-expanded', 'false'); }

// ---- chat -----------------------------------------------------------------
// The floating chat runs real two-file tasks (task-chat.js -> sidecar -> Neuron Core, Speaker, sandboxed worker).
let taskChat = null;
function setupChat() {
  const form = $('#chatForm'), input = $('#chatInput');
  taskChat = createTaskChat({ onChange: renderMessages, openChat: () => setChatOpen(true) });
  const grow = () => { input.style.height = 'auto'; input.style.height = `${Math.min(110, input.scrollHeight)}px`; };
  input.addEventListener('input', grow);
  input.addEventListener('keydown', (e) => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); form.requestSubmit(); } });
  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    const text = input.value.trim();
    setChatOpen(true);
    if (!text) return;
    if (await taskChat.submit(text)) { if (input.value.trim() === text) input.value = ''; grow(); }
  });
  const attachRow = document.createElement('div');
  attachRow.className = 'attach-chips'; attachRow.id = 'attachChips';
  form.before(attachRow);
  $('#attachBtn').addEventListener('click', () => taskChat.pick());
  $('#stopBtn').addEventListener('click', () => taskChat.stop());
  $('#micBtn').addEventListener('click', (e) => { const b = e.currentTarget; b.setAttribute('aria-pressed', String(b.getAttribute('aria-pressed') !== 'true')); });
  document.querySelectorAll('[data-act="close-chat"]').forEach((b) => b.addEventListener('click', () => setChatOpen(false)));
  document.querySelectorAll('[data-act="swap-mode"]').forEach((b) => b.addEventListener('click', () => setChatMode(preview.ui.chatMode === 'side' ? 'bottom' : 'side')));
  renderMessages();
}
function renderMessages() {
  if (!taskChat) return;
  taskChat.renderFiles($('#attachChips'));
  $('#stopBtn').hidden = !taskChat.running();
  for (const id of ['#sideLog', '#dockLog']) taskChat.renderLog($(id));
}
function setChatOpen(open) {
  preview.ui.chatOpen = open;
  body.classList.toggle('chat-open', open);
  $('#sidePanel').setAttribute('aria-hidden', String(!(open && preview.ui.chatMode === 'side')));
  $('#dockPanel').setAttribute('aria-hidden', String(!(open && preview.ui.chatMode === 'bottom')));
  if (open) renderMessages();
  syncViewInset();
}
function syncViewInset() {
  if (!env) return;
  const side = preview.ui.chatOpen && preview.ui.chatMode === 'side';
  const edge = parseFloat(getComputedStyle(document.documentElement).getPropertyValue('--edge')) || 14;
  env.setRightInset(side ? Math.min(380, window.innerWidth * 0.42) + edge : 0);
  const bottom = preview.ui.chatOpen && preview.ui.chatMode === 'bottom';
  // panel height = min(46vh, 440px); lift by part of it so the focus stays clear of the glass
  env.setBottomInset(bottom ? Math.min(window.innerHeight * 0.46, 440) * 0.8 : 0);
}
window.addEventListener('resize', () => syncViewInset());
function setChatMode(mode, { silent = false } = {}) {
  if (!['side', 'bottom'].includes(mode)) return;
  preview.ui.chatMode = mode;
  localStorage.setItem('griffin.chatMode', mode);
  body.classList.toggle('mode-side', mode === 'side');
  body.classList.toggle('mode-bottom', mode === 'bottom');
  if (!silent) setChatOpen(preview.ui.chatOpen);
  else setChatOpen(false);
  syncSettings();
}
