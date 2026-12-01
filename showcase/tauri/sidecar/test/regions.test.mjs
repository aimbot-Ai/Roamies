import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import {
  createRegionSegmenterV2, regions, registryVersion, regionSegmenter, regionSegmenters, regionSegmenterV1, regionSegmenterV2, skeleton, volumesV2,
} from '../regions.mjs';

const at = (segmenter, [x, y, z]) => segmenter.regionAt({ x, y, z });
assert.equal(new Set(regions.flatMap((region) => region.capabilities)).size,
  regions.flatMap((region) => region.capabilities).length);

// V1 stays as it was, for records made with it.
const samplesV1 = [
  [285, 0, 202], [220, 10, 202], [220, -34, 245], [170, 0, 202],
  [175.7, -38.6, 203.1], [220, -66, 202], [246.1, -22.7, 202],
];
assert.deepEqual(samplesV1.map((point) => at(regionSegmenterV1, point)), regions.map(({ id }) => id));
assert.equal(regionSegmenters[1], regionSegmenterV1);
assert.equal(regionSegmenters[2], regionSegmenterV2);
assert.equal(regionSegmenter, regionSegmenterV2);
assert.deepEqual([registryVersion, regionSegmenterV1.version, regionSegmenterV2.version], [2, 1, 2]);

const { frame } = skeleton;
assert.deepEqual([frame.anterior, frame.posterior, frame.superior, frame.inferior, frame.right, frame.midlineZ],
  ['-x', '+x', '-y', '+y', '+z', 202]);

// Anatomical landmarks in the corrected frame.
for (const [region, points] of Object.entries({
  frontal_lobe: [[138, -20, 202], [150, -40, 230], [160, -5, 190]],
  parietal_lobe: [[230, -85, 202], [240, -50, 240]],
  temporal_lobe: [[220, 0, 140], [220, 0, 264], [200, 10, 150]],
  occipital_lobe: [[312, -20, 202], [295, -40, 220], [300, -12, 202]],
  cerebellum: [[275, 15, 202], [265, 20, 170], [265, 20, 234]],
  spinal_cord: [[243, 16, 202], [257, 46, 202]],
  central_core: [[222, -12, 202], [222, -1, 202]],
})) for (const point of points) assert.equal(at(regionSegmenterV2, point), region, `${region} ${point}`);

// Edges of the rules.
for (const [point, region] of [
  [[222, 0, 202], 'central_core'],
  [[246, -8, 262], 'cerebellum'], [[246, -8, 262.1], 'temporal_lobe'],
  [[262, -15, 202], 'occipital_lobe'], [[261.9, -15, 202], 'parietal_lobe'],
  [[269.1, -25, 202], 'occipital_lobe'], [[268.9, -25, 202], 'parietal_lobe'],
  [[208, -17, 220], 'temporal_lobe'], [[208, -18, 220], 'frontal_lobe'],
  [[208, -17, 219.9], 'frontal_lobe'], [[208.1, -18, 220], 'parietal_lobe'],
]) assert.equal(at(regionSegmenterV2, point), region, String(point));
// The tube runs 5 past its end, and no further.
const [dx, dy] = [30, 62].map((value) => value / Math.hypot(30, 62));
assert.equal(at(regionSegmenterV2, [258 + dx * 4.9, 47 + dy * 4.9, 202]), 'spinal_cord');
assert.notEqual(at(regionSegmenterV2, [258 + dx * 5.1, 47 + dy * 5.1, 202]), 'spinal_cord');
// Its side is 11 out from the axis.
assert.equal(at(regionSegmenterV2, [243, 16, 212.9]), 'spinal_cord');
assert.notEqual(at(regionSegmenterV2, [243, 16, 213.1]), 'spinal_cord');
// The numbers are config: replacing them changes the volumes.
assert.equal(at(createRegionSegmenterV2({ ...volumesV2, frontal: { maxX: 100 } }), [138, -20, 202]), 'parietal_lobe');

// The shipped artifact is the one that was derived, and every region keeps a real share of the brain.
const bytes = readFileSync(new URL('../assets/brain-region-samples-v2.json', import.meta.url));
assert.equal(createHash('sha256').update(bytes).digest('hex'), '267790c11af408470830b6c036ed2f940d027fa5105d89bfdfdcfa692a99a74c');
const artifact = JSON.parse(bytes);
assert.equal(artifact.sourceSha256, skeleton.sha256);
assert.equal(artifact.segmenterVersion, regionSegmenterV2.version);
const virtual = regions.filter((region) => region.virtual).map(({ id }) => id);
assert.deepEqual(virtual, ['spinal_cord', 'central_core']);
const minimum = (id) => (virtual.includes(id) ? 0 : 0.05);

assert.deepEqual(artifact.regionCounts, { frontal_lobe: 293540, parietal_lobe: 428746, temporal_lobe: 180122,
  occipital_lobe: 92097, cerebellum: 175815, spinal_cord: 16831, central_core: 5522 });
assert.equal(Object.values(artifact.regionCounts).reduce((sum, count) => sum + count), skeleton.pointCount);
for (const { id } of regions) {
  const share = artifact.regionCounts[id] / skeleton.pointCount;
  assert.ok(share > 0 && share >= minimum(id), `${id} has ${share} of the points`);
  assert.equal(artifact.samples[id].length, 1024);
  for (const [, x, y, z] of artifact.samples[id]) assert.equal(at(regionSegmenterV2, [x, y, z]), id);
}

const { origin, cell, dims, base64, occupiedCells } = artifact.occupancy;
const bits = Buffer.from(base64, 'base64');
const cells = Object.fromEntries(regions.map(({ id }) => [id, 0]));
let total = 0;
for (let i = 0; i < dims[0]; i++) for (let j = 0; j < dims[1]; j++) for (let k = 0; k < dims[2]; k++) {
  const index = (i * dims[1] + j) * dims[2] + k;
  if (!((bits[index >> 3] >> (index & 7)) & 1)) continue;
  total++;
  cells[at(regionSegmenterV2, [i, j, k].map((n, axis) => origin[axis] + (n + 0.5) * cell))]++;
}
assert.equal(total, occupiedCells);
for (const { id } of regions) {
  const share = cells[id] / total;
  assert.ok(share > 0 && share >= minimum(id), `${id} has ${share} of the occupied cells`);
}
console.log('region tests: passed');
