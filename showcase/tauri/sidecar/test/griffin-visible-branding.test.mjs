import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { test } from 'node:test';
import ts from 'typescript';

const root = new URL('../../../', import.meta.url);
const read = (p) => readFileSync(new URL(p, root), 'utf8');
const files = (dir, extensions) => readdirSync(new URL(dir, root), { recursive: true })
  .map((name) => dir + name.split(path.sep).join('/')).filter((name) => extensions.test(name));

const frontend = ['desktop.html', ...['griffin/', 'roamies/', 'panel/', 'onboarding/']
  .flatMap((dir) => files(dir, /\.(?:html|css|m?js|json|svg)$/))];
// Only runtime sidecar modules. Build scripts, fixtures, third-party modules and generated bundles are excluded.
const sidecar = readdirSync(new URL('tauri/sidecar/', root)).filter((p) => /\.mjs$/.test(p))
  .map((p) => 'tauri/sidecar/' + p);
const brand = /\b(?:roamies?|sidekicks?|ken[ \t]+kai)\b/i;

const allow = [
  [/^panel\/panel\.js$/, /Based on Roamies by Ken Kai, licensed AGPL-3\.0/g],
  [/^(?:griffin|desktop|panel|onboarding|roamies)/, /"Roamies Arabic(?: RTL)?"/g],
  [/^(?:griffin|desktop|panel|onboarding|roamies)/, /(?:\.\.\/)?roamies\/[\w./-]+|\bRoamie\.(?=[\w$])/g],
  [/^onboarding\/index\.html$/, /(?:class|id)="roamie"/g],
  [/^onboarding\/onboarding\.css$/, /\.roamie\b/g],
  [/^onboarding\/onboarding\.js$/, /^roamie$/g],
  [/^roamies\/(10-dither|12-sidekick)\.js$/, /^sidekick$/g],
  // the folder on disk, by its real name
  [/\/about\.mjs$/, /the Roamies folder in (?:their|your) home folder/g],
  // the drawing engine's internal id
  [/^desktop\.html$/, /ROAMIE_ONLY \?\?= \['sidekick'\]/g],
  [/^roamies\/(?:sfx|sidebar)\.js$/, /^roamie-(?:sound|sidebar)$/g],
  [/^roamies\/agent-panel\.js$/, /^roamies\.cardPos$/g],
  // temporary folder prefixes, command names and log file names
  [/\/(?:agentrun|sidekick)\.mjs$/, /^roamies(?:-agent)?-?$/g],
  [/\/mcp\.mjs$/, /@roamies-secret/g],
  [/\/sync\.mjs$/, /^roamies-sync$/g],
  [/\/sidekick\.mjs$/, /\(sidekick(?:-voice|-guide)?\.log\)/g],
  [/\/datadir\.mjs$/, /^(?:Roamies|sidekick(?:\.json)?)$/g],
  [/\/(?:owner-file|voicemodel)\.mjs$/, /^Roamies$/g],
  [/\/secrets\.mjs$/, /^Roamies: $/g],
  [/\/sync\.mjs$/, /^Roamies Sync$/g],
  [/\/(?:sidekick|draw|skills)\.mjs$/, /^(?:KenKaiii\/Roamies|Roamies(?:-Sidekick)?|sidekick|sidekick(?:-voice|-guide)?\.log)$/g],
  [/\/(?:tools|sidekick)\.mjs$/, /^sidekick-(?:area-)?$|(?:^|[\s/])~?\/Roamies\/[\w/.-]+/g],
  [/\/agents\.mjs$/, /~\/Roamies\/Agents\b/g],
  [/^tauri\/sidecar\//, /(?:\.\/)?sidekick\.mjs\b|\bcom\.kenkai\.roamies\b|\broamies-(?:voice|hands|overlay|node)\b/g],
];
// Module and template parsing avoids treating identifiers or comments as user-visible strings.
const jsx = /\.m?js$/;
function sourceParts(path, source) {
  if (!jsx.test(path)) {
    const noComments = source.replace(/<!--[\s\S]*?-->|\/\*[\s\S]*?\*\//g, '');
    return noComments.split('\n').map((text, i) => ({ text, line: i + 1 }));
  }
  const file = ts.createSourceFile(path, source, ts.ScriptTarget.Latest, true, ts.ScriptKind.JS);
  const parts = [];
  function visit(node) {
    if (ts.isStringLiteralLike(node) || ts.isTemplateLiteralToken(node)) {
      parts.push({ text: node.text, line: file.getLineAndCharacterOfPosition(node.getStart(file)).line + 1 });
    }
    ts.forEachChild(node, visit);
  }
  visit(file);
  return parts;
}

function branded(path, source) {
  return sourceParts(path, source).filter(({ text }) => {
    text = text.replace(/\/\*[\s\S]*?\*\//g, ''); // CSS comments inside a script's stylesheet
    for (const [scope, allowed] of allow) if (scope.test(path)) text = text.replace(allowed, '');
    return brand.test(text);
  });
}
const credentialPatterns = [
  /\b(?:sk-(?:proj-|ant-)?|gh[pousr]_|github_pat_|xox[baprs]-|AIza|hf_)[a-z\d_-]{20,}/i,
  /\b(?:AKIA|ASIA)[A-Z\d]{16}\b/,
  /\beyJ[a-z\d_-]{10,}\.[a-z\d_-]{10,}\.[a-z\d_-]{10,}/i,
  /-----BEGIN (?:[A-Z]+ )*PRIVATE KEY-----/,
  /\bBearer [a-z\d_./+=-]{20,}/i,
  /\b(?:api[_-]?key|client[_-]?secret|access[_-]?token|password)\s*["']?\s*[:=]\s*["'][a-z\d_+./=-]{20,}["']/i,
];
const privatePath = /\b(?:owner\.json|secrets\.json|\.gg[\\/]auth\.json)\b/i;
function credentials(source) {
  return credentialPatterns.some((pattern) => pattern.test(source));
}

test('the scan covers every shipped page and the sidecar', () => {
  for (const name of ['desktop.html', 'griffin/index.html', 'griffin/workspace.js', 'griffin/voice-sphere.js', 'griffin/splash.js', 'panel/panel.js', 'panel/whatsnew.json', 'onboarding/index.html', 'roamies/host.js']) assert.ok(frontend.includes(name), name);
  for (const name of ['sidekick', 'tools', 'about', 'intro']) assert.ok(sidecar.includes(`tauri/sidecar/${name}.mjs`), name);
});

test('shipped Griffin text has no legacy branding outside explicit compatibility identifiers and attribution', () => {
  assert.deepEqual([...frontend, ...sidecar].flatMap((path) =>
    branded(path, read(path)).map(({ text, line }) => `${path}:${line} ${text.trim().slice(0, 160)}`)), []);
});

test('frontend files carry no credential literals or references to private owner files', () => {
  const findings = frontend.filter((p) => {
    const source = read(p);
    return credentials(source) || privatePath.test(source);
  });
  // Report paths only. A failure must never display the credential.
  assert.deepEqual(findings, []);
});

test('the scanners catch legacy tooltips, assistant introductions and credential assignments', () => {
  assert.equal(branded('griffin/index.html', '<button title="Open Roamies">Open</button>').length, 1);
  assert.equal(branded('griffin/workspace.js', '// old Sidekick\nconst name = window.Roamie; say(`Hi, I am your sidekick.`);').length, 1);
  assert.equal(branded('tauri/sidecar/sidekick.mjs', 'const label = "Ask Ken Kai";').length, 1);
  assert.equal(credentials('const apiKey = "' + 'a9z8'.repeat(9) + '"'), true);
  assert.equal(credentials('const test = "sk-' + 'a9z8'.repeat(9) + '"'), true);
  assert.equal(credentials('input.placeholder = "Paste your API key"'), false);
});
