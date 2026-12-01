// Griffin's desktop presence: no character by default, and while he has the mouse only his Stop button takes clicks.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';

const src = (p) => fs.readFileSync(new URL('../../../' + p, import.meta.url), 'utf8');
const noop = () => {};
const el = () => new Proxy({ style: {} }, { get: (t, k) => (k in t ? t[k] : noop) });
const calls = [];
let options = null, over = false, onStop = false;
const window = {
  __TAURI__: { core: { invoke: (cmd, args) => { calls.push([cmd, args]); return Promise.resolve(true); } } },
  Roamie: { ptr: () => over, askBar: { ptr: noop, close: noop } },
  createGriffinDesktopControls: (o) => { options = o; return { hit: () => onStop, rects: () => [], close: noop, level: noop, rest: noop, focus: noop }; },
};
const ctx = {
  window, Roamie: window.Roamie, navigator: { platform: 'Win32' }, performance, crypto, Math, JSON, Promise, Set, Map, Array, Object, String, Number, RegExp, Date,
  document: { createElement: el, addEventListener: noop, body: el(), hidden: false },
  addEventListener: noop, setTimeout: noop, clearTimeout: noop, clearInterval: noop, setInterval: noop,
  matchMedia: () => ({ matches: false, addEventListener: noop }), requestAnimationFrame: noop, innerWidth: 1512, innerHeight: 982,
};
vm.runInNewContext(src('roamies/turn-controller.js'), ctx);
vm.runInNewContext(src('roamies/host.js'), ctx);
const hot = () => calls.filter(([c]) => c === 'set_hot').map(([, a]) => a.hot).at(-1);

over = true;
window.__roamiePtr(300, 300, 0);
assert.equal(hot(), true, 'a bubble takes clicks');
window.__roamieHost({ kind: 'hands', on: true });
assert.equal(hot(), false, 'while Griffin controls another app its clicks go through');
assert.equal(options.state().controlling, true);
assert.equal(options.state().target, null, 'no crosshair until a real step lands somewhere');
window.__roamieHost({ kind: 'hands', step: { bounds: [100, 200, 40, 20] } });
assert.deepEqual([...options.state().target], [120, 210], 'the crosshair is where the step lands');
window.__roamiePtr(310, 300, 0);
assert.equal(hot(), false);
onStop = true;
window.__roamiePtr(320, 300, 0);
assert.equal(hot(), true, 'Stop still takes the click');
onStop = false;
window.__roamieHost({ kind: 'hands', on: false });
assert.equal(options.state().controlling, false);
assert.equal(options.state().target, null, 'the crosshair goes when control ends');

// Listening is the mic's own state, never assumed.
assert.equal(options.state().listening, false);
window.__roamieHost({ kind: 'voice', type: 'state', state: 'listening' });
assert.equal(options.state().listening, true);
window.__roamieHost({ kind: 'voice', type: 'state', state: 'idle' });
assert.equal(options.state().listening, false);

// No character is drawn by default; its source files stay.
const page = src('desktop.html');
assert.match(page, /ROAMIE_ONLY \?\?= \['sidekick'\]/);
assert.match(src('roamies/12-sidekick.js'), /body: false/);
for (const file of ['10-dither', '12-sidekick', 'jarvis', 'people', 'minis', 'world']) assert.ok(src(`roamies/${file}.js`).length > 0, file);
assert.deepEqual([...page.matchAll(/data-action="(\w+)"/g)].map((m) => m[1]), ['talk', 'type', 'look', 'mode', 'open', 'settings', 'stop']);
console.log('griffin sphere tests: passed');
