// The sidecar ends itself when its stdin (the pipe from the app) closes, so a closed, crashed or killed Griffin.exe
// never leaves roamies-node running. Real sidekick.mjs, isolated temp home and data dir; generous time limits.
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { after, test } from 'node:test';
import { fileURLToPath } from 'node:url';

const sidecar = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const tmp = fs.realpathSync.native(fs.mkdtempSync(path.join(os.tmpdir(), 'griffin-sidecar-exit-')));
after(() => fs.rmSync(tmp, { recursive: true, force: true }));

test('the sidecar exits on its own once the app closes its stdin', async () => {
  const env = { ...process.env, ROAMIES_DATA_DIR: path.join(tmp, 'Data'), HOME: tmp, USERPROFILE: tmp };
  const child = spawn(process.execPath, ['sidekick.mjs'], { cwd: sidecar, env, stdio: ['pipe', 'ignore', 'ignore'] });
  const exited = new Promise((resolve) => child.on('exit', (code, signal) => resolve({ code, signal })));
  await new Promise((r) => setTimeout(r, 2500)); // let it start (it's still running: no early exit)
  assert.equal(child.exitCode, null, 'still running while the app is open');
  const closedAt = Date.now();
  child.stdin.end();
  const timeout = new Promise((resolve) => setTimeout(() => resolve('timeout'), 10_000));
  const result = await Promise.race([exited, timeout]);
  if (result === 'timeout') child.kill();
  assert.notEqual(result, 'timeout', 'the sidecar must exit within 10 s of stdin closing');
  assert.equal(result.code, 0);
  assert.ok(Date.now() - closedAt < 10_000);
});
