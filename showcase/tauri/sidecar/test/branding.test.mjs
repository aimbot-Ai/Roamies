// What people see says G.R.I.F.F.I.N. (Griffin where space is tight), never the upstream name, apart from the list below.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { test } from 'node:test';
import { wakeName } from '../wakename.mjs';

const ROOT = new URL('../../../', import.meta.url); // showcase/
const at = (name) => new URL(name, ROOT);
const read = (name) => fs.readFileSync(at(name), 'utf8').replace(/\r\n/g, '\n');
const inDir = (dir, re) => fs.readdirSync(at(dir)).filter((name) => re.test(name)).map((name) => dir + name);

const files = [
  'desktop.html', ...inDir('panel/', /\.(html|js|css|json)$/), ...inDir('onboarding/', /\.(html|js|css)$/), ...inDir('roamies/', /\.js$/),
  ...inDir('tauri/sidecar/', /\.mjs$/),
  ...inDir('tauri/src-tauri/', /^tauri\..*json$|^Info\.plist$|^Cargo\.toml$/), ...inDir('tauri/src-tauri/src/', /\.rs$/), ...inDir('tauri/src-tauri/src/bin/', /\.rs$/),
  ...['hands-win', 'voice-win'].flatMap((helper) => inDir(`tauri/src-tauri/${helper}/src/`, /\.rs$/)),
  ...['hands', 'voice', 'shared'].flatMap((helper) => inDir(`tauri/src-tauri/${helper}/`, /\.swift$/)),
];

// What may stay, and why. Each is as narrow as it can be, and has to be in use.
const allowed = [
  // attribution
  [/Based on Roamies by Ken Kai, licensed AGPL-3\.0/g, /panel\.js$/],
  // the data folder and what's in it, by its real name on disk
  [/[~{}\w]*[\/\\]+Roamies(?=[\/\\]|["'`)\s,]|$)/g, /\.(mjs|rs)$/], [/Roamies(\/|\\\/)\(?(Data|Skills|Agents)/g, /\.mjs$/], [/'Roamies'(, 'Data'|\)|, '\.Data)/g, /(datadir|owner-file)\.mjs$/],
  [/\\bRoamies\\b/g, /safety\.mjs$/], [/join\("Roamies"\)/g, /main\.rs$/], [/path\.join\(process\.env\.LOCALAPPDATA, 'Roamies'\)/g, /voicemodel\.mjs$/],
  [/(One Roamies folder|the Roamies folder in (your|their) home folder)/g, /(whatsnew\.json|about\.mjs)$/], [/SUBDIR = 'Roamies Sync'/g, /sync\.mjs$/],
  // the key store's label
  [/`Roamies: \$\{name\}`/g, /secrets\.mjs$/], [/"Roamies \(\\\(name\)\)"/g, /hands\/main\.swift$/],
  // upstream's repository, as package metadata and for the updater that's off
  [/KenKaiii\/Roamies/g, /(sidekick\.mjs|linux\.rs|Cargo\.toml)$/],
  // internal: JavaScript and Swift names, fonts, request headers, the Run key, window class, entitlements file, the wake
  // matcher's built-in name (no longer offered)
  [/\b(window|globalThis)\??\.Roamie\b|\bRoamie\??\.(?=[A-Za-z_$])|= Roamie;|\(Roamie\)/g, /^(desktop\.html|roamies\/.*\.js|panel\/panel\.js|onboarding\/onboarding\.js|tauri\/src-tauri\/src\/.*\.rs)$/],
  [/about(Roamies)\b/g, /\.mjs$/], [/\bisRoamies\b/g, /\.swift$/], [/"Roamies Arabic( RTL)?"/g, /\.(html|css|js)$/],
  [/'user-agent': 'Roamies(-Sidekick)?'/g, /(draw|skills)\.mjs$/], [/"\/v", "Roamies"/g, /main\.rs$/], [/"RoamiesSnap"/g, /select\.rs$/],
  [/"Roamies\.entitlements"/g, /tauri\.macos\.conf\.json$/], [/static var hints: \[String\] \{ \["Roamies", "Roamie"/g, /voice\/main\.swift$/],
  // tests inside source files
  [/"Roamies smoke 4711 /g, /hands-win\/src\/main\.rs$/],
  [/check\("[^"]*", (nil|"[^"]*")\)/g, /voice\/main\.swift$/],
];

/** Without comments, which nobody using the app sees (a // inside a string or a URL stays), and Rust's tests. */
function shown(name, text) {
  let out = text;
  if (/\.rs$/.test(name)) out = out.replace(/\n#\[cfg\((?:all\()?test[^\n]*\n+mod tests \{[\s\S]*$/, '\n');
  if (/\.(html|plist)$/.test(name)) return out.replace(/<!--[\s\S]*?-->/g, '');
  if (/\.toml$/.test(name)) return out.replace(/^#.*$/gm, '');
  if (/\.json$/.test(name)) return out;
  return out.replace(/^\s*(\/\*[\s\S]*?\*\/|\*.*$|\/\/.*$|\/\*\*[\s\S]*?\*\/)/gm, '').replace(/\/\*(?:(?!\*\/)[^'"`])*\*\//g, '').replace(/(^|[\s;{},)])\/\/ .*$/gm, '$1');
}
const uses = allowed.map(() => 0);
function visible(name, text) {
  let out = shown(name, text);
  allowed.forEach(([re, where], i) => {
    if (where.test(name)) out = out.replace(re, () => { uses[i]++; return ''; });
  });
  return out.split('\n').filter((line) => /\bRoamies?(?![A-Za-z])|hey,? roamies?|>\s*roamies?\s*</.test(line) || /\bhey roamies?\b/i.test(line)).map((line) => line.trim().slice(0, 200));
}

test('nothing people see says Roamies', () => {
  const found = files.flatMap((name) => visible(name, read(name)).map((line) => `${name}: ${line}`));
  assert.deepEqual(found, []);
  assert.deepEqual(allowed.filter((_, i) => !uses[i]).map(([re]) => String(re)), [], 'every exception is in use');
});

test('the scan catches a new one', () => {
  for (const [name, line] of [
    ['panel/index.html', '<h1>Roamies</h1>'], ['panel/panel.js', "toast('Say Hey Roamies to talk');"], ['onboarding/onboarding.js', "quip('Hi, I am your Roamie!');"],
    ['tauri/sidecar/sidekick.mjs', "say('Roamies is ready.');"], ['tauri/sidecar/tools.mjs', "throw new Error('Open Roamies first.');"], ['tauri/sidecar/errors.mjs', "() => 'say hey roamies'"],
    ['tauri/src-tauri/src/main.rs', '.tooltip("Roamies")'], ['tauri/src-tauri/src/sidecar.rs', 'fallback_menu(app, "Roamies stopped");'], ['tauri/src-tauri/tauri.conf.json', '"productName": "Roamies",'],
    ['tauri/src-tauri/Info.plist', '<string>Roamies listens.</string>'], ['tauri/src-tauri/hands/main.swift', 'fail("Roamies needs Accessibility")'],
  ]) assert.equal(visible(name, `${line}\n`).length, 1, `${name}: ${line}`);
  assert.deepEqual(visible('panel/panel.js', "// Roamies, in a comment\nconst text = 'Based on Roamies by Ken Kai, licensed AGPL-3.0';\nwindow.Roamie.wake();\n"), []);
});

test('the names people see, and the ones that must not move', () => {
  const conf = JSON.parse(read('tauri/src-tauri/tauri.conf.json')), rust = read('tauri/src-tauri/src/main.rs');
  // No last dot: it names the install folder and the .app, and Windows drops a folder name's last dot.
  assert.equal(conf.productName, 'G.R.I.F.F.I.N');
  assert.match(read('tauri/src-tauri/Cargo.toml'), /^description = "G\.R\.I\.F\.F\.I\.N\./m); // Windows' FileDescription
  assert.match(rust, /\.tooltip\("G\.R\.I\.F\.F\.I\.N\."\)/);
  assert.match(rust, /"Welcome to G\.R\.I\.F\.F\.I\.N\."/);
  for (const page of ['desktop.html', 'panel/index.html']) assert.match(read(page), /<title>G\.R\.I\.F\.F\.I\.N\./);
  assert.match(read('panel/index.html'), /<h1 id="title">G\.R\.I\.F\.F\.I\.N\.<\/h1>/);
  // What's shown is what the voice helper listens for.
  assert.equal(wakeName({}), 'Griffin');
  assert.match(read('tauri/sidecar/sidekick.mjs'), /type: 'voice_config',.* wakeName: wakeName\(config\),/);
  assert.match(read('onboarding/index.html'), /Say “Hey Griffin” to talk/);

  assert.equal(conf.identifier, 'com.praxisinc.griffin');
  assert.deepEqual(conf.bundle.externalBin, ['binaries/roamies-node']);
  assert.match(read('tauri/src-tauri/Cargo.toml'), /^name = "roamies"$/m);
  assert.match(read('tauri/sidecar/secrets.mjs'), /'com\.kenkai\.roamies'/);
  assert.match(read('tauri/src-tauri/hands/main.swift'), /let secretService = "com\.kenkai\.roamies"/);
  assert.match(read('tauri/sidecar/datadir.mjs'), /path\.join\(baseDir\(env\), 'Roamies'\)/);
  assert.match(rust, /with_id\("roamies"\)/);
  // Attribution and licence.
  assert.match(read('panel/panel.js'), /Based on Roamies by Ken Kai, licensed AGPL-3\.0/);
  assert.match(read('panel/index.html'), /Precision AI · Praxis Incorporated/);
  assert.match(read('tauri/sidecar/about.mjs'), /Precision AI desktop assistant from Praxis Incorporated/);
  assert.match(read('../LICENSE'), /GNU AFFERO GENERAL PUBLIC LICENSE/);
  assert.match(read('../THIRD_PARTY_NOTICES.md'), /Roamies is licensed under \[AGPL-3\.0\]/);
  assert.equal(JSON.parse(read('tauri/sidecar/package.json')).license, 'AGPL-3.0-only');
});
