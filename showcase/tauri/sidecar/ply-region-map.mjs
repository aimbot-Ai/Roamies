import { createHash } from 'node:crypto';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { regions, registryVersion, skeleton, regionSegmenterV1 } from './regions.mjs';

export function mapPly(bytes, { expectedHash = skeleton.sha256, segmenter = regionSegmenterV1 } = {}) {
  const sha256 = createHash('sha256').update(bytes).digest('hex');
  if (sha256 !== expectedHash) throw new Error('PLY SHA-256 mismatch');
  const end = /(?:^|\n)end_header\r?\n/.exec(bytes.subarray(0, 8192).toString('ascii'));
  if (!end) throw new Error('Missing PLY header terminator');
  const headerBytes = end.index + end[0].length;
  const lines = bytes.subarray(0, end.index).toString('ascii').split(/\r?\n/).filter((line) => !/^(comment|obj_info) /.test(line));
  const count = Number(/^element vertex ([1-9]\d*)$/.exec(lines[2])?.[1]);
  if (lines[0] !== 'ply' || lines[1] !== 'format binary_little_endian 1.0' || !Number.isSafeInteger(count) ||
      lines.slice(3, 6).join(',') !== 'property float x,property float y,property float z') throw new Error('Unsupported PLY vertex header');
  const tail = lines.slice(6);
  const face = tail.indexOf('element face 0');
  const fields = face < 0 ? tail : tail.slice(0, face);
  if (face >= 0 && tail.slice(face + 1).some((line) =>
    !/^property list (?:uchar|uint8) (?:int|int32) vertex_ind(?:ex|ices)$/.test(line))) {
    throw new Error('Unsupported PLY face header');
  }
  const colors = fields.join(',');
  if (colors && !/^property uchar (?:red|r),property uchar (?:green|g),property uchar (?:blue|b)(?:,property uchar (?:alpha|a))?$/.test(colors)) {
    throw new Error('Unsupported PLY properties');
  }
  const stride = 12 + fields.length;
  if (bytes.length !== headerBytes + count * stride) throw new Error('PLY payload size mismatch');
  const map = Buffer.alloc(count);
  const coordinates = bytes.subarray(headerBytes);
  const stats = new Map(regions.map(({ id, index }) => [id, {
    index, count: 0, min: [Infinity, Infinity, Infinity], max: [-Infinity, -Infinity, -Infinity], sum: [0, 0, 0],
  }]));
  for (let i = 0; i < count; i++) {
    const offset = i * stride;
    const xyz = [coordinates.readFloatLE(offset), coordinates.readFloatLE(offset + 4), coordinates.readFloatLE(offset + 8)];
    if (!xyz.every(Number.isFinite)) throw new Error('Non-finite PLY coordinate');
    const [x, y, z] = xyz;
    const stat = stats.get(segmenter.regionAt({ x, y, z }, i));
    if (!stat) throw new Error('Unknown segmenter region');
    map[i] = stat.index;
    stat.count++;
    for (let axis = 0; axis < 3; axis++) {
      stat.min[axis] = Math.min(stat.min[axis], xyz[axis]);
      stat.max[axis] = Math.max(stat.max[axis], xyz[axis]);
      stat.sum[axis] += xyz[axis];
    }
  }
  const manifest = {
    sha256, count, registryVersion, segmenterVersion: segmenter.version,
    mapSha256: createHash('sha256').update(map).digest('hex'),
    regions: Object.fromEntries([...stats].map(([id, { index, count, min, max, sum }]) => [id, {
      index, count, bounds: count ? { min, max } : null, centroid: count ? sum.map((value) => value / count) : null,
    }])),
  };
  return { map, manifest, pointAt(index) {
    if (!Number.isInteger(index) || index < 0 || index >= count) return null;
    const offset = index * stride;
    return { x: coordinates.readFloatLE(offset), y: coordinates.readFloatLE(offset + 4), z: coordinates.readFloatLE(offset + 8) };
  } };
}

async function main([input, output = path.join(os.homedir(), 'griffin-steps23-28-data', 'region-map')]) {
  if (!input) throw new Error('Usage: node ply-region-map.mjs EXTERNAL.ply [OUTPUT_DIR]');
  const { map, manifest } = mapPly(await readFile(input));
  await mkdir(output, { recursive: true });
  await writeFile(path.join(output, 'regions.bin'), map, { flag: 'wx' });
  await writeFile(path.join(output, 'manifest.json'), JSON.stringify(manifest, null, 2) + '\n', { flag: 'wx' });
}

// esbuild embeds this module in the sidecar entry point, where import.meta.url is sidekick.mjs.
if (process.argv[1] && path.basename(process.argv[1]) === 'ply-region-map.mjs' &&
    path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main(process.argv.slice(2)).catch((error) => { console.error(error.message); process.exitCode = 1; });
}
