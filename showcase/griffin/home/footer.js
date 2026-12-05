// The one footer every Griffin surface uses (Home drawer, Workforce rail, Virtual Monitor rail), from the draft's
// GriffinGlassMenu: a glossy bar with New · Home · Monitor · Settings, and the account circle beside it. One renderer,
// so the copies can't drift. Each surface passes its own actions; `active` marks the button for the surface it's on.
const SVG = (paths, size, sw = 1.7) => `<svg viewBox="0 0 24 24" width="${size}" height="${size}" fill="none" stroke="currentColor" stroke-width="${sw}" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${paths}</svg>`;
// Glyphs from GriffinGlassMenu.tsx (`glyphs`).
export const GLYPHS = {
  new: '<path d="M12 5H5a2 2 0 0 0-2 2v12a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-7M10 15l1-4 8-8 3 3-8 8Z"/>',
  home: '<path d="M3 10.5 12 3l9 7.5V21h-6v-5a3 3 0 0 0-6 0v5H3z"/>',
  vm: '<rect x="3" y="4" width="18" height="13" rx="2"/><path d="M8 21h8m-4-4v4"/>',
  settings: '<path d="m10 3 4 0 .7 2.4 2 .9L19 5.7l2 3.5-1.8 1.7v2.2l1.8 1.7-2 3.5-2.3-.6-2 .9-.7 2.4h-4l-.7-2.4-2-.9-2.3.6-2-3.5 1.8-1.7v-2.2L3 9.2l2-3.5 2.3.6 2-.9Z"/><circle cx="12" cy="12" r="3"/>',
};

function button({ cls = '', label, title, testid, pressed, html, text, onClick }) {
  const b = document.createElement('button');
  b.type = 'button';
  if (cls) b.className = cls;
  b.setAttribute('aria-label', label);
  b.title = title ?? label;
  if (testid) b.dataset.testid = testid;
  if (pressed != null) b.setAttribute('aria-pressed', String(pressed));
  b.innerHTML = html;
  if (text) b.append(text);
  if (onClick) b.addEventListener('click', onClick);
  return b;
}

/**
 * Builds the footer. where: a short name for test ids ('sidebar', 'workplace', 'monitor').
 * actions: { onNew, onHome, onMonitor, onSettings }. active: 'monitor' | 'settings' | null.
 * Returns the element plus setActive(name) to update the pressed state in place.
 */
export function griffinFooter(where, { onNew, onHome, onMonitor, onSettings }, active = null) {
  const foot = document.createElement('div');
  foot.className = 'rail-foot griffin-foot';
  foot.dataset.testid = `footer-${where}`;
  const bar = document.createElement('div');
  bar.className = 'foot-cluster';
  const parts = {
    new: button({ cls: 'foot-new', label: 'New chat', title: 'New chat', testid: `foot-new-${where}`, html: SVG(GLYPHS.new, 17), text: 'New', onClick: onNew }),
    home: button({ cls: 'foot-icon', label: 'Home', title: 'Return to Griffin chat', testid: `foot-home-${where}`, html: SVG(GLYPHS.home, 20), onClick: onHome }),
    monitor: button({ cls: 'foot-icon', label: 'Virtual Computer', title: 'Open Virtual Monitor', testid: `foot-monitor-${where}`, html: SVG(GLYPHS.vm, 20), onClick: onMonitor }),
    settings: button({ cls: 'foot-icon', label: 'Settings', title: 'Settings', testid: `foot-settings-${where}`, html: SVG(GLYPHS.settings, 19), onClick: onSettings }),
  };
  bar.append(parts.new, parts.home, parts.monitor, parts.settings);
  const avatar = document.createElement('div');
  avatar.className = 'avatar';
  avatar.setAttribute('aria-label', 'Account');
  avatar.dataset.testid = 'avatar';
  avatar.textContent = 'M';
  foot.append(bar, avatar);
  const setActive = (name) => {
    for (const k of ['monitor', 'settings']) {
      parts[k].classList.toggle('on', k === name);
      parts[k].setAttribute('aria-pressed', String(k === name));
    }
  };
  setActive(active);
  return { el: foot, setActive, parts };
}
