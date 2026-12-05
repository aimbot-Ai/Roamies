// Views that replace the drawer's content while keeping its shell and footer: Settings (from the draft's
// GriffinGlassMenu `sections`), Usage & storage (`UsageStorage`), and the main Connections page (the owner's
// Connections-Landing mock, then the API/MCP preview: catalog and MCP setup form).
//
// Honesty rules for this file:
// - Settings rows open the real thing when the app has it (the existing Settings window, the Virtual Monitor, Usage &
//   storage); the rest say "Not available yet". Nothing pretends to save.
// - Usage & storage shows a value only when the sidecar has an authoritative one (entitlements_get). The design's
//   figures appear only with ?demo=1 in the page URL; the app never loads that.
// - Connections shows the owner's real approval mode and the MCP connections they already added (griffin_connections_get,
//   read-only). The catalog and the MCP form are visual: nothing connects, runs, is sent, or is saved (not even to
//   localStorage). Form values live in this view only and are dropped when it closes.
export const DEMO = new URLSearchParams(location.search).get('demo') === '1';

function h(tag, attrs = {}, ...kids) {
  const n = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) {
    if (v == null || v === false) continue;
    if (k === 'class') n.className = v;
    else if (k === 'html') n.innerHTML = v; // static markup only, never data
    else if (k.startsWith('on')) n.addEventListener(k.slice(2), v);
    else if (k === 'value') n.value = v;
    else n.setAttribute(k, v === true ? '' : v);
  }
  for (const k of kids.flat()) if (k != null && k !== false) n.append(k instanceof Node ? k : String(k));
  return n;
}
const svg = (paths, size = 18, sw = 1.7) => h('span', { class: 'sp-ico', html: `<svg viewBox="0 0 24 24" width="${size}" height="${size}" fill="none" stroke="currentColor" stroke-width="${sw}" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${paths}</svg>` });

// GriffinGlassMenu.tsx `settingGlyphs` (+ VM from `glyphs`).
const G = {
  Customize: '<path d="M3 8h9m4 0h5M3 16h4m4 0h10"/><circle cx="14" cy="8" r="2"/><circle cx="9" cy="16" r="2"/>',
  Usage: '<rect x="3" y="4" width="18" height="16" rx="3"/><path d="m5 15 4-4 3 2 4-5 3 3"/>',
  Notifications: '<path d="M5 16c2-2 2-3 2-7a5 5 0 0 1 10 0c0 4 0 5 2 7H5Zm5 3a2 2 0 0 0 4 0"/>',
  Voice: '<path d="M4 10v4m4-7v10m4-14v18m4-14v10m4-7v4"/>',
  VM: '<rect x="3" y="4" width="18" height="13" rx="2"/><path d="M8 21h8m-4-4v4"/>',
  Devices: '<path d="m9 15 6-6m-7 2-3 3a3 3 0 0 0 4 4l3-3m0-6 3-3a3 3 0 0 1 4 4l-3 3"/>',
  Memory: '<ellipse cx="12" cy="6" rx="7" ry="3"/><path d="M5 6v12c0 4 14 4 14 0V6M5 12c0 4 14 4 14 0"/>',
  Import: '<path d="M12 3v12m-4-4 4 4 4-4M4 15v5h16v-5"/>',
  Safety: '<path d="m12 3 7 3v6c0 5-4 8-7 9-3-1-7-4-7-9V6l7-3Z"/><path d="m9 12 2 2 4-4"/>',
  Security: '<rect x="5" y="10" width="14" height="11" rx="2"/><path d="M8 10V7a4 4 0 0 1 8 0v3m-4 4v3"/>',
  Storage: '<path d="M4 11h16l-2-6H6l-2 6Z"/><rect x="4" y="11" width="16" height="8" rx="2"/><path d="M7 15h4"/>',
  Data: '<rect x="4" y="4" width="16" height="4" rx="1"/><path d="M5 8v11h14V8m-9 4h4"/>',
  More: '<path d="M10 4H5a1 1 0 0 0-1 1v14a1 1 0 0 0 1 1h14a1 1 0 0 0 1-1v-5M14 4h6v6M20 4l-9 9"/>',
  Back: '<path d="m15 5-7 7 7 7"/>',
  Close: '<path d="M6 6l12 12M18 6 6 18"/>',
  Info: '<circle cx="12" cy="12" r="9"/><path d="M12 11v5m0-8h.01"/>',
  Next: '<path d="m9 5 7 7-7 7"/>',
  Puzzle: '<path d="M9 4.5a2 2 0 1 1 4 0V6h3.5a1 1 0 0 1 1 1v3.5H19a2 2 0 1 1 0 4h-1.5V18a1 1 0 0 1-1 1H13v-1.5a2 2 0 1 0-4 0V19H5.5a1 1 0 0 1-1-1v-3.5H6a2 2 0 1 0 0-4H4.5V7a1 1 0 0 1 1-1H9z"/>',
  Branch: '<circle cx="12" cy="4.5" r="2"/><circle cx="5" cy="19" r="2"/><circle cx="19" cy="19" r="2"/><path d="M12 6.5V12m0 0-5.6 5.6M12 12l5.6 5.6"/>',
  Search: '<circle cx="10.6" cy="10.6" r="6.3"/><path d="m16 16 5 5"/>',
  Plus: '<path d="M12 5v14M5 12h14"/>',
};

// [glyph, label, route]. route: 'usage' | 'storage' | 'legacy' | 'monitor' | null (not available yet).
const SECTIONS = [
  [['Usage', 'Usage & credits', 'usage'], ['Notifications', 'Notifications', null], ['Voice', 'Voice', 'legacy']],
  [['VM', 'Virtual Computer', 'monitor'], ['Devices', 'Connected devices', null], ['Memory', 'Memory Vault', 'legacy'], ['Import', 'Import memory', null]],
  [['Safety', 'Safety & permissions', 'legacy'], ['Security', 'Security & Passcode', null], ['Storage', 'Storage', 'storage'], ['Data', 'Data controls', null]],
];
const LEGACY_HINT = 'Opens Griffin settings';

// The six catalog entries. A personal list of names, not a claim that these companies offer an MCP server.
const PROVIDERS = [
  ['Figma', 'figma'], ['Framer', 'framer'], ['GitHub', 'github'], ['Gmail', 'gmail'], ['Google Drive', 'google-drive'], ['Linear', 'linear'],
];

// The design's figures (Griffin-Usage-and-Storage.png). Shown only with ?demo=1.
const DEMO_USAGE = {
  five: { value: 100, text: '100% remaining' }, weekly: { value: 99, text: '99% remaining' }, resets: 'Resets Thu at 4:53 AM',
  cloud: { value: 43.2, text: '4.32 GB of 10 GB used' }, documents: '3.25 GB', images: '1.07 GB', credits: '0 credits',
};
const NA = 'Not available in this build';

export function mountSidePanels(root, { request, openLegacySettings, openMonitor, onChange = () => {} }) {
  const stack = [];
  let connections = null; // the last griffin_connections_get answer
  let usage = null; // the last entitlements_get answer

  const top = () => stack.at(-1) ?? null;
  function round(label, glyph, onclick, testid) {
    return h('button', { type: 'button', class: 'sp-round', 'aria-label': label, title: label, 'data-testid': testid, onclick }, svg(G[glyph], 18));
  }
  function header(title, { left, right, testid } = {}) {
    return h('div', { class: 'sp-head' }, left ?? h('span'), h('h2', { 'data-testid': testid ?? 'sp-title' }, title), right ?? h('span'));
  }
  const backButton = (label = 'Back') => round(label, 'Back', back, 'sp-back');

  // ---------- Settings ----------
  function settingsView(f) {
    const info = f.info ? h('div', { class: 'sp-info', role: 'status' }, 'Rows marked “', LEGACY_HINT, '” open the existing Settings window. Rows that say “Not available yet” aren’t connected in this build.') : null;
    const row = ([glyph, label, route], i) => h('button', {
      type: 'button', class: `sp-row${i ? ' div' : ''}`, 'data-testid': 'settings-row', 'data-setting': label,
      title: route === 'legacy' ? LEGACY_HINT : route ? null : 'Not available yet',
      onclick: () => routeSetting(label, route),
    }, svg(G[glyph], 18), h('span', { class: 'sp-row-label' }, label,
      route === 'legacy' ? h('small', {}, LEGACY_HINT) : route ? null : h('small', {}, 'Not available yet')),
    svg(route === 'legacy' ? G.More : G.Next, 12));
    return [
      header('Settings', {
        left: round('Back to sidebar', 'Back', back, 'sp-back'),
        right: h('button', { type: 'button', class: 'sp-round', 'aria-label': 'Settings information', 'aria-expanded': String(!!f.info), onclick: () => { f.info = !f.info; render(); } }, svg(G.Info, 20)),
      }),
      h('div', { class: 'sp-scroll', 'data-testid': 'settings-list' },
        info,
        h('div', { class: 'sp-group' }, h('button', { type: 'button', class: 'sp-row tall', 'data-setting': 'Customize Griffin', title: LEGACY_HINT, onclick: () => routeSetting('Customize Griffin', 'legacy') },
          svg(G.Customize, 18), h('span', { class: 'sp-row-label' }, h('strong', {}, 'Customize Griffin'), h('small', {}, 'Personality and preferences · ', LEGACY_HINT)), svg(G.More, 12))),
        SECTIONS.map((group) => h('div', { class: 'sp-group' }, group.map(row))),
        h('div', { class: 'sp-group' }, h('button', { type: 'button', class: 'sp-row', 'data-testid': 'settings-more', 'data-setting': 'More settings', onclick: () => openLegacySettings() },
          svg(G.More, 18), h('span', { class: 'sp-row-label' }, 'More settings…', h('small', {}, 'Every setting in the Griffin settings window')), svg(G.Next, 12)))),
    ];
  }
  function routeSetting(label, route) {
    if (route === 'usage') push({ view: 'usage', storageFirst: false });
    else if (route === 'storage') push({ view: 'usage', storageFirst: true });
    else if (route === 'legacy') openLegacySettings();
    else if (route === 'monitor') openMonitor();
    else push({ view: 'unavailable', title: label });
  }
  function unavailableView(f) {
    return [
      header(f.title, { left: backButton('Back to Settings') }),
      h('div', { class: 'sp-scroll' }, h('div', { class: 'sp-group sp-pad', 'data-testid': 'sp-unavailable' }, h('strong', {}, 'Not available yet'),
        h('small', {}, 'This setting isn’t connected in this build. Nothing here is saved.'),
        h('button', { type: 'button', class: 'sp-link', onclick: () => openLegacySettings() }, 'Open Griffin settings'))),
    ];
  }

  // ---------- Usage & storage ----------
  function meter(kind, label, value) {
    const known = Number.isFinite(value);
    return h('div', { class: `sp-meter${known ? '' : ' unknown'}`, role: 'progressbar', 'aria-label': label, 'aria-valuemin': '0', 'aria-valuemax': '100', 'aria-valuenow': known ? String(value) : null, 'aria-valuetext': known ? null : 'Not available', 'data-testid': `meter-${kind}` },
      h('div', { class: `sp-fill ${kind}`, style: `width:${known ? Math.max(0, Math.min(100, value)) : 0}%` }));
  }
  function infoHeading(f, key, label, note) {
    const open = f.infoOpen === key;
    return [h('h3', { class: 'sp-h3' }, label, note ? h('button', { type: 'button', class: 'sp-i', 'aria-label': `About ${label}`, 'aria-expanded': String(open), onclick: () => { f.infoOpen = open ? null : key; render(); } }, svg(G.Info, 15)) : null),
      open ? h('p', { class: 'sp-note' }, note) : null];
  }
  function usageFigures() {
    if (DEMO) return DEMO_USAGE;
    const u = usage?.usage, e = usage?.entitlements;
    let five;
    if (u?.enforced && Number.isFinite(u.limit) && u.limit > 0 && Number.isFinite(u.used)) {
      const left = Math.max(0, Math.round((1 - u.used / u.limit) * 100));
      five = { value: left, text: `${left}% remaining` };
    } else if (u?.unlimited) five = { value: null, text: 'No limit', sub: 'This account isn’t metered.' };
    else five = { value: null, text: '—', sub: usage ? 'Not tracked in this build' : (usage === null ? 'Checking…' : NA) };
    const quota = e?.storageAllowanceBytes;
    return {
      five,
      weekly: { value: null, text: '—', sub: 'Not tracked in this build' },
      resets: u?.enforced && u.resetsAt ? `Resets ${new Date(u.resetsAt).toLocaleString([], { weekday: 'short', hour: 'numeric', minute: '2-digit' })}` : `Resets: ${NA.toLowerCase()}`,
      cloud: { value: null, text: '— used', sub: `Cloud storage isn’t connected in this build. Quota: ${Number.isFinite(quota) ? `${(quota / 1e9).toFixed(quota % 1e9 ? 2 : 0)} GB` : 'not set for this account'}.` },
      documents: '—', images: '—', credits: '—', creditsSub: NA,
    };
  }
  function usageView(f) {
    const d = usageFigures();
    const pair = (a, b, sub, divided) => h('div', { class: `sp-pair${divided ? ' div' : ''}` }, h('span', {}, a, sub ? h('small', {}, sub) : null), h('span', { class: 'sp-val' }, b));
    const scroll = h('div', { class: 'sp-scroll', 'aria-label': 'Usage & storage', 'data-testid': 'usage-storage' });
    const cloud = h('section', { class: 'sp-sec', 'aria-label': 'Cloud storage', 'data-testid': 'cloud-storage' },
      infoHeading(f, 'cloud', 'Cloud storage', 'Space your Griffin account keeps in the cloud. The quota depends on the account (standard or developer).'),
      h('div', { class: 'sp-cloud' }, h('span', { 'data-testid': 'cloud-used' }, d.cloud.text), meter('cloud', 'Cloud storage used', d.cloud.value), d.cloud.sub ? h('small', {}, d.cloud.sub) : null),
      h('div', { class: 'sp-group' }, pair('Documents', d.documents), pair('Images', d.images, null, true)));
    scroll.append(
      h('section', { class: 'sp-sec', 'aria-label': 'Agentic usage limit' },
        infoHeading(f, 'limit', 'Agentic usage limit', 'How much agent work this account can run in a rolling 5-hour window and in a week.'),
        h('div', { class: 'sp-group' },
          h('div', { class: 'sp-usage' }, h('div', { class: 'sp-line' }, h('span', {}, '5-hour usage'), h('span', { class: 'sp-val', 'data-testid': 'usage-five' }, d.five.text)), meter('five', '5-hour usage remaining', d.five.value), d.five.sub ? h('small', {}, d.five.sub) : null),
          h('div', { class: 'sp-usage div' }, h('div', { class: 'sp-line' }, h('span', {}, 'Weekly usage'), h('span', { class: 'sp-val', 'data-testid': 'usage-weekly' }, d.weekly.text)), meter('week', 'Weekly usage remaining', d.weekly.value), d.weekly.sub ? h('small', {}, d.weekly.sub) : null,
            h('small', { class: 'sp-resets' }, d.resets)))),
      cloud,
      h('section', { class: 'sp-sec', 'aria-label': 'Usage resets' },
        infoHeading(f, 'resets', 'Usage resets', 'A full reset restores both the weekly and the 5-hour limit.'),
        h('div', { class: 'sp-group' }, h('div', { class: 'sp-pair' }, h('span', {}, 'Full reset', h('small', {}, 'Weekly + 5 hr')), h('span', { class: 'sp-val muted' }, DEMO ? '' : 'Not available')))),
      h('section', { class: 'sp-sec', 'aria-label': 'Credits' }, h('h3', { class: 'sp-h3' }, 'Credits'),
        h('div', { class: 'sp-group' }, pair('Credits remaining', d.credits, d.creditsSub)),
        h('button', { type: 'button', class: 'sp-group sp-pair sp-buy', disabled: true, 'aria-disabled': 'true', title: 'Purchases are not connected', 'data-testid': 'buy-credits' }, h('span', {}, 'Buy credits'), svg(G.Next, 12))));
    if (f.storageFirst && !f.scrolled) requestAnimationFrame(() => { scroll.scrollTop = cloud.offsetTop - 12; f.scrolled = true; });
    else if (f.scrollTop) requestAnimationFrame(() => { scroll.scrollTop = f.scrollTop; });
    scroll.addEventListener('scroll', () => { f.scrollTop = scroll.scrollTop; }, { passive: true });
    return [header('Usage & storage', { left: backButton('Back to Settings') }), scroll];
  }
  async function loadUsage() {
    if (DEMO) return;
    const r = await request('entitlements_get');
    usage = r?.errorCode ? false : r;
    if (top()?.view === 'usage') render();
  }

  // ---------- Connections ----------
  const providerLogo = (slug, name) => h('span', { class: 'sp-logo' }, h('img', { src: `assets/logos/${slug}.svg`, alt: '', width: '18', height: '18', draggable: 'false', 'data-logo': slug, title: name }));
  function connectionsView(f) {
    const perm = connections?.permissions;
    const permLabel = perm?.label ?? 'Ask before changes';
    const list = h('div', { class: 'sp-added', 'data-testid': 'connections-added' });
    const fill = () => {
      list.textContent = '';
      const all = connections?.connections ?? [];
      const shown = all.filter((c) => !f.query || c.name.toLowerCase().includes(f.query.trim().toLowerCase()));
      if (!all.length) list.append(h('div', { class: 'sp-empty', 'data-testid': 'connections-empty' }, connections === null ? 'Checking…' : 'No connections added'));
      else if (!shown.length) list.append(h('div', { class: 'sp-empty' }, 'No connections match'));
      else list.append(h('div', { class: 'sp-group' }, shown.map((c, i) => h('div', { class: `sp-pair${i ? ' div' : ''}`, 'data-testid': 'connection-row' },
        h('span', {}, c.name, h('small', {}, c.remote ? 'Remote server' : 'Runs on this computer', c.trust === 'always' ? ' · always allowed' : '')),
        h('span', { class: 'sp-val' }, STATE_TEXT[c.state] ?? c.state)))));
    };
    fill();
    const search = h('input', { type: 'search', placeholder: 'Search connections', 'aria-label': 'Search connections', 'data-testid': 'connections-search', autocomplete: 'off', spellcheck: 'false', value: f.query ?? '',
      oninput: (e) => { f.query = e.target.value; fill(); } });
    return [
      header('Connections', { left: round('Close Connections', 'Close', back, 'sp-close'), testid: 'connections-title' }),
      h('div', { class: 'sp-scroll sp-conn', 'data-testid': 'connections-landing' },
        h('button', { type: 'button', class: 'sp-perm', 'data-testid': 'connections-permissions', 'data-mode': perm?.mode ?? 'preview',
          title: perm ? `${perm.detail} Change it in Griffin settings (General).` : 'Preview · the app’s approval mode couldn’t be read',
          'aria-disabled': perm ? null : 'true', onclick: perm ? () => openLegacySettings() : null },
        h('span', {}, 'Permissions'), h('span', { class: 'sp-val' }, permLabel, svg(G.Next, 12))),
        h('p', { class: 'sp-help' }, 'Choose when Griffin asks for approval.'),
        h('button', { type: 'button', class: 'sp-card', 'data-testid': 'connections-plugins', onclick: () => push({ view: 'catalog', tab: 'api' }) },
          svg(G.Puzzle, 26, 1.6), h('span', {}, h('strong', {}, 'Plugins'), h('small', {}, 'Browse ready-made integrations')), svg(G.Next, 14)),
        h('button', { type: 'button', class: 'sp-card', 'data-testid': 'connections-mcps', onclick: () => push({ view: 'catalog', tab: 'mcp' }) },
          svg(G.Branch, 26, 1.6), h('span', {}, h('strong', {}, 'Custom MCPs'), h('small', {}, 'Add your own MCP server')), svg(G.Next, 14)),
        h('h3', { class: 'sp-added-h' }, 'Added'),
        h('label', { class: 'sp-search' }, svg(G.Search, 17), search),
        list),
    ];
  }
  const STATE_TEXT = { off: 'Off', idle: 'Not started', connecting: 'Connecting', connected: 'Connected', 'needs-key': 'Needs a key', 'needs-login': 'Needs sign-in', error: 'Error' };
  async function loadConnections() {
    const r = await request('griffin_connections_get');
    connections = r?.errorCode ? { permissions: null, connections: [] } : r;
    if (top()?.view === 'connections') render();
  }

  function catalogView(f) {
    const api = f.tab === 'api';
    const tabs = h('div', { class: 'sp-seg', role: 'tablist', 'aria-label': 'Connection kind' },
      [['api', 'API plugins'], ['mcp', 'MCPs']].map(([id, label]) => h('button', { type: 'button', role: 'tab', 'aria-selected': String(f.tab === id), class: f.tab === id ? 'on' : '', 'data-testid': `catalog-tab-${id}`, onclick: () => { f.tab = id; render(); } }, label)));
    const rows = h('div', { class: 'sp-group sp-catalog', 'data-testid': api ? 'catalog-api' : 'catalog-mcp' },
      PROVIDERS.map(([name, slug], i) => api
        ? h('div', { class: `sp-prov${i ? ' div' : ''}`, 'data-testid': 'catalog-row', 'data-provider': name, 'aria-disabled': 'true' }, providerLogo(slug, name), h('span', {}, name), h('span', { class: 'sp-chip' }, 'Coming soon'))
        : h('button', { type: 'button', class: `sp-prov${i ? ' div' : ''}`, 'data-testid': 'catalog-row', 'data-provider': name, onclick: () => push({ view: 'mcp-form', provider: name, transport: 'stdio', values: { name } }) },
          providerLogo(slug, name), h('span', {}, name), svg(G.Next, 13))));
    const add = api
      ? h('button', { type: 'button', class: 'sp-add', disabled: true, 'aria-disabled': 'true', title: 'API setup isn’t available in this build', 'data-testid': 'add-api' }, svg(G.Plus, 15, 2), 'Add API')
      : h('button', { type: 'button', class: 'sp-add', 'data-testid': 'add-custom-mcp', onclick: () => push({ view: 'mcp-form', provider: null, transport: 'stdio', values: {} }) }, svg(G.Plus, 15, 2), 'Add custom MCP');
    return [
      header('Connections', { left: backButton('Back to Connections'), testid: 'catalog-title' }),
      h('div', { class: 'sp-scroll' },
        h('p', { class: 'sp-help top' }, 'Choose how Griffin connects to your tools.'),
        tabs, rows, add,
        h('p', { class: 'sp-foot-note' }, 'No accounts are connected in this preview.'),
        api ? null : h('p', { class: 'sp-foot-note' }, 'A list for your own servers. It doesn’t mean these companies offer an MCP.')),
    ];
  }

  function mcpFormView(f) {
    const v = f.values;
    const field = (key, label, placeholder) => h('label', { class: 'sp-field' }, h('span', {}, label),
      h('input', { type: 'text', placeholder, value: v[key] ?? '', autocomplete: 'off', spellcheck: 'false', 'data-field': key, oninput: (e) => { v[key] = e.target.value; } }));
    const kv = (prefix, label) => h('div', { class: 'sp-field' }, h('span', {}, label),
      h('div', { class: 'sp-kv' },
        h('input', { type: 'text', placeholder: 'Key', 'aria-label': `${label} key`, value: v[`${prefix}Key`] ?? '', autocomplete: 'off', spellcheck: 'false', 'data-field': `${prefix}Key`, oninput: (e) => { v[`${prefix}Key`] = e.target.value; } }),
        h('input', { type: 'text', placeholder: 'Value', 'aria-label': `${label} value`, value: v[`${prefix}Value`] ?? '', autocomplete: 'off', spellcheck: 'false', 'data-field': `${prefix}Value`, oninput: (e) => { v[`${prefix}Value`] = e.target.value; } })));
    const stdio = f.transport === 'stdio';
    const fields = stdio
      ? [field('command', 'Command to launch', 'Executable name or path'), field('args', 'Arguments', 'Optional'), kv('env', 'Environment variables'),
        field('passthrough', 'Environment variable passthrough', 'Optional variable names'), field('cwd', 'Working directory', 'Optional folder path')]
      : [field('url', 'Server URL', 'Server address')];
    const title = f.provider ? `${f.provider} MCP` : 'Custom MCP';
    return [
      header(title, { left: backButton('Back to the catalog'), testid: 'mcp-form-title' }),
      h('form', { class: 'sp-scroll sp-form', 'data-testid': 'mcp-form', 'data-transport': f.transport, autocomplete: 'off', onsubmit: (e) => e.preventDefault() },
        h('h3', { class: 'sp-form-h' }, 'Connect to an MCP server'),
        h('p', { class: 'sp-form-sub' }, 'Setup preview. No server or account is connected.'),
        field('name', 'Name', f.provider ? '' : 'Name'),
        h('div', { class: 'sp-field' }, h('span', {}, 'Connection type'),
          h('div', { class: 'sp-seg', role: 'radiogroup', 'aria-label': 'Connection type' },
            [['stdio', 'STDIO'], ['http', 'Streamable HTTP']].map(([id, label]) => h('button', { type: 'button', role: 'radio', 'aria-checked': String(f.transport === id), class: f.transport === id ? 'on' : '', 'data-testid': `transport-${id}`, onclick: () => { f.transport = id; render(); } }, label)))),
        fields,
        h('div', { class: 'sp-form-foot' }, h('small', {}, 'Nothing is sent or saved.'),
          h('button', { type: 'button', class: 'sp-save', disabled: true, 'aria-disabled': 'true', title: 'Preview · nothing is saved', 'data-testid': 'mcp-save' }, 'Save'))),
    ];
  }

  // ---------- stack ----------
  const VIEWS = { settings: settingsView, usage: usageView, unavailable: unavailableView, connections: connectionsView, catalog: catalogView, 'mcp-form': mcpFormView };
  function render() {
    const f = top();
    root.textContent = '';
    root.hidden = !f;
    if (f) {
      root.dataset.view = f.view;
      root.append(...VIEWS[f.view](f));
    } else delete root.dataset.view;
    onChange(f?.view ?? null);
  }
  function enter(f) {
    if (f.view === 'usage' && !DEMO) { usage = null; loadUsage(); }
    if (f.view === 'connections') { connections = null; loadConnections(); }
  }
  function push(f) { stack.push(f); enter(f); render(); root.querySelector('.sp-head button')?.focus({ preventScroll: true }); }
  function back() { stack.pop(); render(); root.querySelector('.sp-head button')?.focus({ preventScroll: true }); }
  /** Opens a view on its own (the footer's Settings, the nav's Connections). On top of Settings, Connections stacks. */
  function open(view, extra = {}) {
    const f = { view, ...extra };
    if (view === 'settings') stack.length = 0;
    push(f);
  }
  function reset() { if (!stack.length) return; stack.length = 0; render(); }
  return { open, push, back, reset, get view() { return top()?.view ?? null; }, get depth() { return stack.length; } };
}
