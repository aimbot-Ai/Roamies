// Real brain points for placing pinpoints, without the raw PLY (assets/NOTICE.md has the credit). The JSON import is
// inlined by the bundler, so the packaged sidecar needs no file beside it.
import artifact from './assets/brain-region-samples-v2.json' with { type: 'json' };
import { regions, regionSegmenter, skeleton } from './regions.mjs';

if (artifact.version !== 2 || artifact.sourceSha256 !== skeleton.sha256 || artifact.segmenterVersion !== regionSegmenter.version) {
  throw new Error('Brain region samples do not match the region registry');
}

export const brainSampleCredit = artifact.credit;
export const brainSampleManifest = Object.freeze({
  credit: artifact.credit, license: artifact.license, sourceSha256: artifact.sourceSha256,
  segmenterVersion: artifact.segmenterVersion, regionCounts: Object.freeze({ ...artifact.regionCounts }),
});

/** Candidate anchors for a region: { pointIndex, x, y, z }, where pointIndex is the vertex in the source PLY. */
export const brainSamples = new Map(regions.map(({ id }) => [id,
  artifact.samples[id].map(([pointIndex, x, y, z]) => ({ pointIndex, x, y, z }))]));

const { origin, cell, dims, base64 } = artifact.occupancy;
const occupied = Buffer.from(base64, 'base64');

/** Whether the point's 2-unit cell holds any of the real brain. */
export function isInsideBrain(point) {
  const at = [point?.x, point?.y, point?.z].map((value, axis) => Math.floor((value - origin[axis]) / cell));
  if (!at.every((value, axis) => value >= 0 && value < dims[axis])) return false; // NaN is outside too
  const index = (at[0] * dims[1] + at[1]) * dims[2] + at[2];
  return ((occupied[index >> 3] >> (index & 7)) & 1) === 1;
}
