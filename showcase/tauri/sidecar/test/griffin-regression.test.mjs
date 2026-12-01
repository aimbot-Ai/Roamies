// Steps 29 to 34 together: what each module's own tests don't reach.
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs/promises';
import { createServer } from 'node:http';
import path from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { isInsideBrain, placementVersion } from '../pinpoints.mjs';
import { regionSegmenter, registryVersion } from '../regions.mjs';
import { startSidecar } from './sidecar-harness.mjs';

const sidecar = fileURLToPath(new URL('..', import.meta.url));

test('the raw brain scan is not in the repository', (t) => {
  const { status, stdout } = spawnSync('git', ['ls-files', '--', ':(top)*.ply', ':(top,icase)*.ply'], { cwd: sidecar, encoding: 'utf8' });
  if (status !== 0) return t.skip('not a git checkout');
  assert.equal(stdout.trim(), '');
});

test('the bundled data matches what the modules expect, and the bundler inlines it', async () => {
  const source = await fs.readFile(path.join(sidecar, 'brain-samples.mjs'), 'utf8');
  assert.match(source, /import artifact from '\.\/assets\/brain-region-samples-v2\.json' with \{ type: 'json' \}/);
  assert.equal(/bbox|Math\.random/.test(await fs.readFile(path.join(sidecar, 'pinpoints.mjs'), 'utf8')), false); // no made-up points
});

test('a work-mode conversation in a project, from first turn to deletion, across restarts', { timeout: 90_000 }, async (t) => {
  const app = await startSidecar(t);
  await app.request('app_subscribe');
  await app.request('session_mode_set', { mode: 'work' }); // before there's any conversation
  const turnId = await app.turn('We decided to ship the beacon on Friday.');
  assert.equal(app.messages.find((m) => m.kind === 'turn.started' && m.turnId === turnId).payload.mode, 'work');
  const search = (fields = {}) => app.request('neural_search', { search: { query: 'beacon', type: 'pinpoint', ...fields } });
  const [pin] = (await search()).items;
  assert.equal(pin.regionId, 'frontal_lobe');
  assert.ok(isInsideBrain(pin.anchor) && regionSegmenter.regionAt(pin.anchor) === pin.regionId);
  const { sessionId } = pin.sources[0];
  const { project: { id: projectId } } = await app.request('project_create', { data: { name: 'Beacon' } });
  await app.request('session_project_link', { data: { sessionId, projectIds: [projectId] } });
  await app.request('project_item_create', { projectId, data: { type: 'decision', pinpointId: pin.id } });
  const file = path.join(app.data, 'sessions', `${sessionId}.json`);
  await app.until(async () => (await fs.readFile(file, 'utf8').catch(() => '')).includes(projectId), 'the linked session');

  await app.restart();
  const [again] = (await search({ projectIds: [projectId] })).items;
  assert.deepEqual([again.id, again.anchor, again.projectIds], [pin.id, pin.anchor, [projectId]]);
  assert.equal((await app.request('session_mode_get')).mode, 'work');
  const { pinpoints: [stored] } = JSON.parse(await fs.readFile(path.join(app.data, 'memory.json'), 'utf8'));
  assert.deepEqual([stored.placementVersion, stored.regionVersion], [placementVersion, registryVersion]);
  assert.ok(Number.isInteger(stored.anchor.pointIndex));

  assert.equal((await app.request('chat_session_delete', { sessionId })).deleted, true);
  assert.deepEqual((await search()).items, []);
  assert.deepEqual((await app.request('project_get', { projectId })).project.items, []);
  assert.equal((await app.request('session_mode_set', { sessionId, mode: 'chat' })).errorCode, 'not_found');
  // A clean conversation starts in chat mode.
  assert.equal((await app.request('session_mode_get')).mode, 'chat');
});

test('an old anchor is served as it is until a migration is asked for', { timeout: 60_000 }, async (t) => {
  const anchor = { x: 250.5, y: -60.25, z: 140.125 };
  const app = await startSidecar(t, { files: { 'memory.json': { version: 1, commitments: [], facts: [], pinpoints: [{
    id: 'pp_0d4b6e0e-0000-4000-8000-000000000001', regionId: 'frontal_lobe', regionVersion: 1, placementVersion: 1, anchor,
    kind: 'decision', title: 'Keep the old lantern', content: 'Keep the old lantern', sources: [{ type: 'conversation', sessionId: '20260101-100000-abcdef' }],
    relationships: [], provisional: true, createdAt: 1, updatedAt: 1 }] } } });
  await app.request('app_subscribe');
  assert.deepEqual((await app.request('neural_search', { search: { query: 'lantern' } })).items[0].anchor, anchor);
  await app.turn('We decided to keep the new lantern.');
  assert.deepEqual((await app.request('neural_search', { search: { query: 'old lantern' } })).items[0].anchor, anchor);
});

test('memory from a newer app is left alone by project links', { timeout: 60_000 }, async (t) => {
  const newer = JSON.stringify({ version: 2, commitments: [], brain: 'new' });
  const app = await startSidecar(t, { files: { 'memory.json': newer } });
  const { project: { id } } = await app.request('project_create', { data: { name: 'P' } });
  assert.equal((await app.request('pinpoint_project_link', { data: { pinpointId: 'pp_01ARZ3NDEKTSV4RRFFQ69G5FAV', projectIds: [id] } })).errorCode, 'read_only');
  assert.equal((await app.request('project_delete', { projectId: id })).deleted, true);
  assert.equal(await fs.readFile(path.join(app.data, 'memory.json'), 'utf8'), newer);
});

// A stand-in HTTP server, so what a turn sends can be seen. This is not live validation of any model.
test('a mode narrows the tools a turn is given, and switching back restores them', { timeout: 60_000 }, async (t) => {
  const bodies = [];
  const server = createServer((request, response) => {
    let body = '';
    request.setEncoding('utf8').on('data', (chunk) => { body += chunk; }).on('end', () => {
      if (body) bodies.push(JSON.parse(body));
      response.writeHead(200, { 'content-type': 'text/event-stream' });
      const chunk = (delta, finish_reason = null) => response.write(`data: ${JSON.stringify({ id: 'c', object: 'chat.completion.chunk', created: 1, model: 'stand-in', choices: [{ index: 0, delta, finish_reason }] })}\n\n`);
      chunk({ role: 'assistant', content: 'Hello.' });
      chunk({}, 'stop');
      response.end('data: [DONE]\n\n');
    });
  });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  t.after(() => { server.closeAllConnections(); server.close(); });
  const app = await startSidecar(t, {
    settings: { modes: { work: { toolAccess: ['read_file', 'not_a_tool'] } } },
    env: { GRIFFIN_MODEL_MODE: 'live', GRIFFIN_QWEN_BASE_URL: `http://127.0.0.1:${server.address().port}/v1`, GRIFFIN_QWEN_MODEL: 'stand-in', GRIFFIN_QWEN_API_KEY: '' },
  });
  await app.request('app_subscribe');
  const toolsOf = async (text) => {
    await app.turn(text);
    const asked = bodies.findLast((body) => JSON.stringify(body.messages.findLast((m) => m.role === 'user') ?? '').includes(text));
    return (asked?.tools ?? []).map((tool) => tool.function.name);
  };
  const before = await toolsOf('Good morning to you.');
  assert.ok(before.includes('read_file') && before.length > 5, before.join());
  await app.request('session_mode_set', { mode: 'work' });
  assert.deepEqual(await toolsOf('Good afternoon to you.'), ['read_file']);
  await app.request('session_mode_set', { mode: 'chat' });
  assert.deepEqual(await toolsOf('Good evening to you.'), before);
});
