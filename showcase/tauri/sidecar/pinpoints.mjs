import { createHash, randomBytes } from 'node:crypto';
import { redact } from './diagnostics.mjs';
import { regionFor, registryVersion, regionSegmenterV1, skeleton } from './regions.mjs';

const placementVersion = 1;
const coordinateKey = ({ x, y, z }) => `${x},${y},${z}`;
const seed = (key) => createHash('sha256').update(key).digest();
const ulidAlphabet = '0123456789ABCDEFGHJKMNPQRSTVWXYZ';
function newPinpointId(at) {
  const randomness = BigInt(`0x${randomBytes(10).toString('hex')}`);
  let value = (BigInt(at) << 80n) | randomness;
  let encoded = '';
  for (let digit = 0; digit < 26; digit++) {
    encoded = ulidAlphabet[Number(value & 31n)] + encoded;
    value >>= 5n;
  }
  return `pp_${encoded}`;
}

export function createPlacement({ segmenter = regionSegmenterV1, pointMap } = {}) {
  const indices = new Map();
  if (pointMap) {
    for (const [index, region] of pointMap.map.entries()) {
      if (!indices.has(region)) indices.set(region, []);
      indices.get(region).push(index);
    }
  }
  return (id, regionId, records = []) => {
    const region = regionFor(regionId);
    if (!region) throw new Error('Unknown pinpoint region');
    const used = new Set(records.map(({ anchor }) => coordinateKey(anchor)));
    const key = `${id}:${placementVersion}`;
    const candidates = indices.get(region.index) ?? [];
    const start = candidates.length ? seed(key).readUInt32LE() % candidates.length : 0;
    for (let probe = 0; probe < candidates.length; probe++) {
      const pointIndex = candidates[(start + probe) % candidates.length];
      const anchor = pointMap.pointAt(pointIndex);
      if (anchor && !used.has(coordinateKey(anchor))) return { pointIndex, ...anchor };
    }
    for (let probe = 0; probe < 100000; probe++) {
      const bytes = seed(`${key}:${probe}`);
      const anchor = Object.fromEntries(Object.entries(skeleton.bbox).map(([axis, [min, max]], index) =>
        [axis, min + (max - min) * bytes.readUInt32LE(index * 4) / 2 ** 32]));
      if (segmenter.regionAt(anchor) === regionId && !used.has(coordinateKey(anchor))) return anchor;
    }
    throw new Error('No available anchor in region');
  };
}

const confidential = /\b(?:password|passphrase|api[ -]?key|private[ -]?key|access[ -]?token|secret|credential)s?\b/i;

// Extractors accept a trusted backend input and return a candidate or null.
export const provisionalPinpointExtractor = Object.freeze({
  provisional: true,
  extract({ fact, text, source, explicit = false, kind = 'fact' }) {
    if (!explicit && !fact) {
      const match = /^(remember (?:that|this fact:)|(?:we|i) decided(?: that| to|:))\s+([^\n]{4,240})$/i.exec(text ?? '');
      if (!match) return null;
      const decision = /decided/i.test(match[1]);
      return this.extract({ text: match[2], source, explicit: true,
        fact: null, kind: decision ? 'decision' : 'fact' });
    }
    if (!explicit) return null;
    const content = String(fact?.text ?? text).trim();
    if (!content || confidential.test(content)) return null;
    return {
      content: redact(content).slice(0, 240), kind,
      regionId: kind === 'decision' ? 'frontal_lobe' : 'temporal_lobe',
      source: { type: fact ? 'fact' : 'conversation',
        ...(fact && { factId: fact.id }),
        ...(source?.sessionId && { sessionId: source.sessionId }),
        ...(source?.nodeId && { nodeId: source.nodeId }) },
    };
  },
});

export function createPinpointStore({ records, extractor = provisionalPinpointExtractor, place = createPlacement(), now = Date.now }) {
  function capture(input) {
    const candidate = extractor.extract(input);
    if (!candidate) return null;
    const { content, regionId, kind, source } = candidate;
    const list = records();
    const existing = list.find((item) => item.sources.some((ref) =>
      source.factId ? ref.factId === source.factId :
        source.nodeId && ref.nodeId === source.nodeId && ref.sessionId === source.sessionId));
    const at = now();
    const title = content.slice(0, 100);
    if (existing) {
      Object.assign(existing, { title, content, updatedAt: at, sources: [source] });
      return structuredClone(existing);
    }
    const id = newPinpointId(at);
    const record = {
      id, regionId, regionVersion: registryVersion, placementVersion, anchor: place(id, regionId, list),
      kind, title, content, sources: [source], relationships: [], provisional: extractor.provisional === true,
      createdAt: at, updatedAt: at,
    };
    if (Array.isArray(input.projectIds) && input.projectIds.length) record.projectIds = [...new Set(input.projectIds)];
    list.push(record);
    return structuredClone(record);
  }
  function removeSources(matches) {
    const list = records();
    let changed = false;
    for (let i = list.length - 1; i >= 0; i--) {
      const record = list[i];
      const keep = record.sources.filter((source) => !matches(source));
      if (keep.length === record.sources.length) continue;
      changed = true;
      if (!keep.length) list.splice(i, 1);
      else Object.assign(record, { sources: keep, updatedAt: now() });
    }
    return changed;
  }
  return { capture, removeSources, list: () => structuredClone(records()) };
}
