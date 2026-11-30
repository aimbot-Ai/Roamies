// In-app updates are one switch in two places: UPDATES_ON in sidekick.mjs and the updater's endpoints and pubkey in
// tauri.conf.json. This fails when one is on without the other. Run: npm test
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const read = (p) => readFileSync(new URL(p, import.meta.url), 'utf8').replace(/\r\n/g, '\n');
const src = read('../sidekick.mjs');
const panel = read('../../../panel/panel.js');
const conf = JSON.parse(read('../../src-tauri/tauri.conf.json'));

const flags = [...src.matchAll(/^const UPDATES_ON = (true|false);$/gm)];
assert.equal(flags.length, 1, 'one UPDATES_ON flag in sidekick.mjs');
const on = flags[0][1] === 'true';

const updater = conf.plugins?.updater;
assert.ok(updater, 'the updater block stays: the plugin needs it to start');
assert.ok(Array.isArray(updater.endpoints) && typeof updater.pubkey === 'string', 'the plugin requires both fields');
assert.equal(updater.endpoints.length > 0, on, 'endpoints are set exactly when UPDATES_ON is true');
assert.equal(updater.pubkey.trim() !== '', on, 'pubkey is set exactly when UPDATES_ON is true');
assert.equal(!!conf.bundle.createUpdaterArtifacts, on, 'update bundles are made exactly when UPDATES_ON is true');
assert.equal(updater.windows?.installMode, 'passive');
for (const e of updater.endpoints) assert.ok(!/KenKaiii\/Roamies/i.test(e), "never Roamies' feed");

// The flag stops every way in: both functions return first, and nothing else asks Rust to update.
for (const f of ['checkUpdates(manual = false)', 'installUpdate()']) {
  assert.ok(src.includes(`function ${f} {\n  if (!UPDATES_ON) return;\n`), `${f} returns first when updates are off`);
}
assert.equal([...src.matchAll(/type: 'update'/g)].length, 2, 'only those two functions send the update message');
assert.match(src, /update: \{ off: !UPDATES_ON,/, 'the panel is told');
assert.match(panel, /b\.hidden = !!u\.off;/, 'the panel hides its update button');
console.log('updates tests: passed');
