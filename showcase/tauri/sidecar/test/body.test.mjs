import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';

const canvas = {
  createImageData: (w, h) => ({ data: new Uint8ClampedArray(w * h * 4) }),
  putImageData(image) { this.image = image; },
  save() {}, restore() {}, drawImage() {}, clearRect() {},
};
const registered = new Map();
const api = {};
let held = false, extent = null, overlays = 0;
const Roamie = {
  register(definition) { registered.set(definition.id, definition); },
  clamp: (value, min, max) => Math.min(max, Math.max(min, value)),
  rand: (min, max) => (min + max) / 2,
  unit: () => 110,
  Mover: class { x = 160; y = 120; speed = 0; ang = 0; stretch = 0; },
  Face: class {},
  Spring: class { x = 0; },
  agentPlugin: () => ({ api, ghost: () => held, extent: () => extent, over: () => overlays++ }),
};
const context = vm.createContext({ Roamie, document: { createElement: () => ({ getContext: () => canvas }) } });
for (const name of ['10-dither.js', '12-sidekick.js']) {
  const file = new URL('../../../roamies/' + name, import.meta.url);
  vm.runInContext(readFileSync(file, 'utf8'), context, { filename: name });
}
const env = { w: 320, h: 240, transparent: true };
const sidekick = registered.get('sidekick').create(env);
sidekick.resize(env);
assert.equal(sidekick.agent, api);
assert.equal(sidekick.paint(env), null, 'default body is hidden');
sidekick.setForm('cursor');
assert.equal(sidekick.paint(env), null, 'saved cursor size stays hidden when idle');

held = true;
assert.ok(sidekick.paint(env), 'an active pen has an arrow');
sidekick.draw(canvas, env);
const arrow = canvas.image.data.slice();
assert.ok(arrow.some((value) => value !== 0), 'the arrow writes visible pixels');
Object.assign(sidekick.face, { lookX: 1, lookY: 1, open: 1, happy: 1 });
sidekick.paint(env);
sidekick.draw(canvas, env);
assert.deepEqual(canvas.image.data, arrow, 'face state cannot change the arrow');

held = false;
assert.equal(sidekick.paint(env), null, 'releasing the pen clears its arrow');
extent = [80, 40, 200, 90];
const area = sidekick.paint(env);
assert.ok(area.x0 <= 80 && area.y0 <= 40 && area.x1 >= 200 && area.y1 >= 90);
const previous = overlays;
sidekick.draw(canvas, env);
assert.equal(overlays, previous + 1, 'the agent can draw prompts without the body');
assert.ok(canvas.image.data.every((value) => value === 0), 'no old sprite pixels behind the prompt');

console.log('hidden body and cursor tests: passed');
