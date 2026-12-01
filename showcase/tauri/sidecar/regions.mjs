export const registryVersion = 1;
export const skeleton = Object.freeze({
  file: 'Brain_pc_coldhot_ed.ply',
  sha256: '81a9351e9de045357a3e24bf52989ab08d724ad4ab5090ebc7e2c83b18567854',
  pointCount: 1192673, headerBytes: 281, stride: 16, faceCount: 0,
  format: 'binary_little_endian', units: 'approximately mm',
  bbox: { x: [135.645, 313.645], y: [-90.929, 47.071], z: [129.786, 274.085] },
  frame: { x: 'anterior', y: 'superior', z: 'right by convention', midlineZ: 202 },
  convention: 'The symmetric point cloud does not distinguish anatomical left and right.',
});

const rows = [
  ['frontal_lobe', 'Frontal Lobe', '#025EC4', 'reasoning,analysis,planning,creativity,problem-solving,decision-making', 'thinking,planning,creative,decision_making,orchestration'],
  ['parietal_lobe', 'Parietal Lobe', '#389CFF', 'spatial relationships,coordinates,positioning,environmental layout', 'positioning,spatial_layout'],
  ['temporal_lobe', 'Temporal Lobe', '#043780', 'language,coding,auditory processing,learning,memory', 'language,coding,auditory,memory_retrieval,memory_write,learning,web_search'],
  ['occipital_lobe', 'Occipital Lobe', '#1679F2', 'visual perception,screenshots,images,camera feeds,object recognition', 'vision,object_recognition'],
  ['cerebellum', 'Cerebellum', '#72E6FF', 'movement,computer control,action coordination', 'motor,action_sequence'],
  ['spinal_cord', 'Spinal Cord', '#020764', 'internal signal transmission,communication between systems', 'routing'],
  ['central_core', 'Central Core', '#0ECCED', 'identity,rules,permissions,governance,security', 'identity,core_rule,permission'],
];
export const regions = Object.freeze(rows.map(([id, name, color, responsibilities, capabilities], index) =>
  Object.freeze({ id, name, color, index: index + 1, responsibilities: Object.freeze(responsibilities.split(',')),
    capabilities: Object.freeze(capabilities.split(',')), virtual: index >= 5, governsAll: id === 'central_core' })));
export const regionFor = (id) => regions.find((region) => region.id === id);

// Plane inequalities and virtual volumes are in skeleton coordinates. First match wins.
const inside = ({ x, y, z }, bounds) => [x, y, z].every((value, i) => value >= bounds[i][0] && value <= bounds[i][1]);
export const volumesV1 = {
  core: { center: [246.1, -22.7, 202], radius: 12 },
  spinal: [[205, 235], [-91, -40], [190, 214]],
  cerebellum: [[135.6, 200], [-83, -5], [143, 262]],
  occipitalMaxX: 189,
  frontalMinX: 250,
  temporalMaxY: -23,
  temporalMinZOffset: 22,
};

// A replacement supplies a version and regionAt({ x, y, z }) -> registry ID.
export const regionSegmenterV1 = Object.freeze({
  version: 1,
  regionAt(point) {
    const { x, y, z } = point;
    const v = volumesV1;
    if (Math.hypot(x-v.core.center[0], y-v.core.center[1], z-v.core.center[2]) <= v.core.radius) return 'central_core';
    if (inside(point, v.spinal)) return 'spinal_cord';
    if (inside(point, v.cerebellum)) return 'cerebellum';
    if (x <= v.occipitalMaxX) return 'occipital_lobe';
    if (x >= v.frontalMinX) return 'frontal_lobe';
    if (y < v.temporalMaxY && Math.abs(z - skeleton.frame.midlineZ) >= v.temporalMinZOffset) return 'temporal_lobe';
    return 'parietal_lobe';
  },
});
