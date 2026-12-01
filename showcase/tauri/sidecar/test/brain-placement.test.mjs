import assert from 'node:assert/strict';
import { readFile, mkdtemp, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { brainSampleCredit, brainSampleManifest, brainSamples } from '../brain-samples.mjs';
import { createPinpointStore, createPlacement, isInsideBrain, migrateAnchors, placementVersion } from '../pinpoints.mjs';
import { regions, registryVersion, regionSegmenter, regionSegmenterV1, skeleton } from '../regions.mjs';
import { readJson, writeJson } from '../store.mjs';

// The credit travels with the data.
assert.match(brainSampleCredit, /Brain Point Cloud.*Terrie Simmons-Ehrhardt.*CC BY 4\.0/);
assert.equal(brainSampleManifest.license, 'CC-BY-4.0');
assert.match(await readFile(new URL('../assets/NOTICE.md', import.meta.url), 'utf8'),
  /Derived from 'Brain Point Cloud' by Terrie Simmons-Ehrhardt \(Sketchfab\), CC BY 4\.0; raw PLY not included\./);

for (const point of [{ x: 222, y: -12, z: 202 }, { x: 275, y: 15, z: 202 }]) assert.equal(isInsideBrain(point), true);
for (const point of [{ x: 136, y: 47, z: 130 }, { x: 0, y: 0, z: 0 }, { x: 1e9, y: 0, z: 202 }, { x: NaN, y: 0, z: 202 }, { x: 222, y: -12 }, {}, null]) {
  assert.equal(isInsideBrain(point), false);
}

const folder = await mkdtemp(path.join(os.tmpdir(), 'brain-placement-'));
try {
  // 5,000 pinpoints over every region: all on the brain, in their own region, none sharing a point.
  const file = path.join(folder, 'pinpoints.json');
  const extractor = { provisional: true, extract: ({ n }) => ({ content: `Point ${n}`, kind: 'fact', regionId: regions[n % regions.length].id, source: { type: 'fact', factId: `f${n}` } }) };
  let data = [];
  const open = () => createPinpointStore({ records: () => data, extractor });
  const store = open();
  for (let n = 0; n < 5000; n++) store.capture({ n });
  assert.equal(data.length, 5000);
  for (const { anchor, regionId, placementVersion: version, regionVersion } of data) {
    assert.equal(isInsideBrain(anchor), true);
    assert.equal(regionSegmenter.regionAt(anchor), regionId);
    assert.ok(Number.isInteger(anchor.pointIndex) && anchor.pointIndex < skeleton.pointCount);
    assert.deepEqual([version, regionVersion], [placementVersion, registryVersion]);
  }
  assert.equal(new Set(data.map(({ anchor }) => anchor.pointIndex)).size, 5000);

  // A restart reads the same anchors back, and touching a record again never moves it.
  await writeJson(file, data, { strict: true });
  const before = structuredClone(data);
  data = readJson(file);
  assert.deepEqual(open().list(), before);
  const again = open().capture({ n: 41 });
  assert.deepEqual(again.anchor, before[41].anchor);

  // The same record gets the same place in any process; a full region reuses its points, still on the brain.
  const place = createPlacement();
  assert.deepEqual(place('pp_one', 'cerebellum'), createPlacement()('pp_one', 'cerebellum'));
  const full = [];
  for (let n = 0; n < 1200; n++) full.push({ anchor: place(`pp_${n}`, 'central_core', full) });
  assert.equal(new Set(full.slice(0, 1024).map(({ anchor }) => anchor.pointIndex)).size, 1024);
  assert.ok(full.every(({ anchor }) => isInsideBrain(anchor) && regionSegmenter.regionAt(anchor) === 'central_core'));
  assert.deepEqual(place('pp_1100', 'central_core', full), place('pp_1100', 'central_core', full));
  assert.deepEqual(place('pp_1100', 'central_core', full), place('pp_1100', 'central_core'));
  // A caller can't change the shared samples through an anchor.
  place('pp_one', 'cerebellum').x = 0;
  assert.ok(brainSamples.get('cerebellum').every(({ x }) => x > 0));
  assert.throws(() => place('pp_one', 'nowhere'), /Unknown pinpoint region/);
  // Nothing to place on is an error, never a made-up point.
  assert.throws(() => createPlacement({ samples: new Map() })('pp_one', 'cerebellum'), /No available anchor/);
} finally { await rm(folder, { recursive: true, force: true }); }

// Migration: old-version and out-of-brain anchors move; current ones inside the brain don't.
const outside = { x: 136, y: 47, z: 130 }, insideOld = { x: 285, y: 0, z: 202 };
assert.equal(regionSegmenterV1.regionAt(insideOld), 'frontal_lobe');
const current = createPlacement()('pp_current', 'frontal_lobe');
const records = [
  { id: 'pp_old', regionId: 'frontal_lobe', regionVersion: 1, placementVersion: 1, anchor: insideOld },
  { id: 'pp_out', regionId: 'temporal_lobe', regionVersion: 2, placementVersion: 2, anchor: outside },
  { id: 'pp_current', regionId: 'frontal_lobe', regionVersion: 2, placementVersion: 2, anchor: current },
  { id: 'pp_newer', regionId: 'frontal_lobe', regionVersion: 3, placementVersion: 3, anchor: outside },
];
const untouched = structuredClone(records);
const moved = migrateAnchors(records, { from: 1, to: placementVersion });
assert.deepEqual([...moved.keys()], ['pp_old', 'pp_out']);
assert.deepEqual(moved.get('pp_old'), { from: insideOld, to: records[0].anchor });
for (const record of records.slice(0, 2)) {
  assert.equal(regionSegmenter.regionAt(record.anchor), record.regionId);
  assert.ok(isInsideBrain(record.anchor));
  assert.equal(record.placementVersion, placementVersion);
}
assert.deepEqual(records.slice(2), untouched.slice(2));
assert.equal(migrateAnchors(records).size, 0);
assert.throws(() => migrateAnchors(records, { from: 2, to: 1 }), /Unsupported/);
assert.throws(() => migrateAnchors(records, { from: 2, to: 2 }), /Unsupported/);

// The real store: anchors survive a restart exactly, old ones stay until a migration is asked for.
const first = await import('../store.mjs');
const { id: sessionId } = first.newSession('mock', 'mock');
for (let n = 0; n < 5; n++) await first.capturePinpoint({ text: `We decided to ship part ${n} on Friday.`, source: { sessionId, nodeId: `t${n}` } });
await first.flushWrites();
const file = path.join(first.DIR, 'memory.json');
const memory = JSON.parse(await readFile(file, 'utf8'));
Object.assign(memory.pinpoints[0], { placementVersion: 1, regionVersion: 1, anchor: outside });
await writeJson(file, memory, { strict: true });
const second = await import('../store.mjs?restart');
const anchors = (points) => points.map(({ id, anchor }) => ({ id, anchor }));
assert.deepEqual(anchors(second.listPinpoints()), anchors(memory.pinpoints));
assert.ok(anchors(memory.pinpoints).slice(1).every(({ anchor }) => isInsideBrain(anchor)));
const migrated = await second.migratePinpointAnchors({ from: 1 });
assert.deepEqual([...migrated.keys()], [memory.pinpoints[0].id]);
assert.deepEqual(anchors(second.listPinpoints()), anchors(memory.pinpoints));
const [migration] = await second.listMemoryAuthorizations();
assert.equal((await second.resolveMemoryAuthorization(migration.id, 'accept')).decision, 'accept');
const third = await import('../store.mjs?migrated');
assert.deepEqual(anchors(third.listPinpoints()), anchors(second.listPinpoints()));
assert.ok(third.listPinpoints().every(({ anchor, regionId }) => isInsideBrain(anchor) && regionSegmenter.regionAt(anchor) === regionId));
// Facts that have no pinpoint show up in search on the brain too.
await third.addFact('Tea is kept in the blue tin.');
const { items } = await third.searchMemory({ query: 'blue tin' });
assert.ok(items.length && items.every(({ anchor }) => isInsideBrain(anchor)));
console.log('brain placement tests: passed');
