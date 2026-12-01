import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { mapPly } from '../ply-region-map.mjs';

const header = Buffer.from('ply\nformat binary_little_endian 1.0\nelement vertex 2\nproperty float x\nproperty float y\nproperty float z\nend_header\n');
const points = Buffer.alloc(24);
[140, -20, 202, 245, 20, 202].forEach((value, index) => points.writeFloatLE(value, index * 4));
const bytes = Buffer.concat([header, points]);
const expectedHash = createHash('sha256').update(bytes).digest('hex');
assert.throws(() => mapPly(bytes), /SHA-256/);
const { map, manifest, pointAt } = mapPly(bytes, { expectedHash });
assert.deepEqual([...map], [1, 6]);
assert.deepEqual([manifest.registryVersion, manifest.segmenterVersion], [2, 2]);
assert.deepEqual(manifest.regions.spinal_cord.centroid, [245, 20, 202]);
assert.deepEqual(pointAt(0), { x: 140, y: -20, z: 202 });

const coloredHeader = Buffer.from(header.toString().replace('element vertex 2', 'comment Synthetic fixture\nelement vertex 1')
  .replace('end_header', 'property uchar red\nproperty uchar green\nproperty uchar blue\nproperty uchar alpha\nelement face 0\nproperty list uchar int vertex_indices\nend_header'));
const colored = Buffer.concat([coloredHeader, points.subarray(0, 12), Buffer.from([1, 2, 3, 4])]);
assert.deepEqual([...mapPly(colored, { expectedHash: createHash('sha256').update(colored).digest('hex') }).map], [1]);
