import { createHash, randomBytes } from 'node:crypto';
import { brainSamples, isInsideBrain } from './brain-samples.mjs';
import { redact } from './diagnostics.mjs';
import { regionFor, registryVersion } from './regions.mjs';

export { isInsideBrain };

export const placementVersion = 2; // 2: real brain points only, regions by segmenter V2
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

/**
 * A deterministic anchor for a pinpoint: a real brain vertex of its region, probing past anchors already taken, and
 * reusing one once the region is full. pointMap (ply-region-map.mjs) places over the whole PLY instead of the samples.
 * Anchors are stored on the record and never placed again, so changing any of this needs a new placementVersion.
 */
export function createPlacement({ samples = brainSamples, pointMap } = {}) {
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
    const mapped = indices.get(region.index);
    const candidates = mapped ?? samples.get(regionId) ?? [];
    if (!candidates.length) throw new Error('No available anchor in region');
    const anchorAt = (i) => mapped ? { pointIndex: mapped[i], ...pointMap.pointAt(mapped[i]) } : { ...candidates[i] };
    const used = new Set(records.map(({ anchor }) => anchor?.pointIndex));
    const start = seed(`${id}:${placementVersion}`).readUInt32LE() % candidates.length;
    for (let probe = 0; probe < candidates.length; probe++) {
      const i = (start + probe) % candidates.length;
      if (!used.has(mapped ? mapped[i] : candidates[i].pointIndex)) return anchorAt(i);
    }
    return anchorAt(start);
  };
}

/**
 * Explicit, never run on its own: re-places the anchors made by placement `from`, and any that are outside the brain.
 * Every other anchor stays where it is. Changes the records in place and returns Map(id → { from, to }).
 */
export function migrateAnchors(records, { from = placementVersion - 1, to = placementVersion, place = createPlacement() } = {}) {
  if (to !== placementVersion || !Number.isSafeInteger(from) || from >= to) throw new Error('Unsupported anchor migration');
  const moved = new Map();
  for (const record of records) {
    const version = record.placementVersion ?? 1;
    if (version > to || (version !== from && isInsideBrain(record.anchor))) continue;
    const anchor = place(record.id, record.regionId, records.filter((other) => other !== record));
    moved.set(record.id, { from: record.anchor, to: anchor });
    Object.assign(record, { anchor, placementVersion: to, regionVersion: registryVersion });
  }
  return moved;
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

// The projects a pinpoint was linked to itself; store.mjs adds the ones its conversations belong to.
const tagDirect = (record) => {
  if (record.directProjectIds?.length) record.projectIds = [...record.directProjectIds];
  else delete record.projectIds;
};

// There is one brain: projectIds only group what's in it. tag(record) sets them whenever a record's sources change.
export function createPinpointStore({ records, extractor = provisionalPinpointExtractor, place = createPlacement(), tag = tagDirect, now = Date.now }) {
  function capture(input, authorize) {
    const candidate = extractor.extract(input);
    if (!candidate) return null;
    const { content, regionId, kind, source } = candidate;
    const list = records();
    const existing = list.find((item) => item.sources.some((ref) =>
      source.factId ? ref.factId === source.factId :
        source.nodeId && ref.nodeId === source.nodeId && ref.sessionId === source.sessionId));
    const at = now();
    const direct = Array.isArray(input.projectIds) ? input.projectIds : [];
    const linkTo = (record) => {
      if (direct.length) record.directProjectIds = [...new Set([...(record.directProjectIds ?? []), ...direct])];
      tag(record);
    };
    const title = content.slice(0, 100);
    if (existing) {
      const next = { ...structuredClone(existing), owner: 'user', title, content, updatedAt: at, sources: [source] };
      linkTo(next);
      if (authorize) return authorize(existing, next);
      Object.assign(existing, next);
      return structuredClone(existing);
    }
    const id = newPinpointId(at);
    const record = {
      id, regionId, regionVersion: registryVersion, placementVersion, anchor: place(id, regionId, list),
      owner: 'user', kind, title, content, sources: [source], relationships: [], provisional: extractor.provisional === true,
      createdAt: at, updatedAt: at,
    };
    linkTo(record);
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
