import assert from 'node:assert/strict';
import { regions, regionSegmenterV1 } from '../regions.mjs';

const samples = [
  [285, 0, 202], [220, 10, 202], [220, -34, 245], [170, 0, 202],
  [175.7, -38.6, 203.1], [220, -66, 202], [246.1, -22.7, 202],
];
assert.equal(new Set(regions.flatMap((region) => region.capabilities)).size,
  regions.flatMap((region) => region.capabilities).length);
assert.deepEqual(samples.map(([x,y,z]) => regionSegmenterV1.regionAt({ x,y,z })), regions.map(({ id }) => id));
