// Griffin brain environment: real point cloud renderer, navigation, picking and labels.
import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';

// ---------------------------------------------------------------------------
// Loading / parsing
// ---------------------------------------------------------------------------
export async function fetchWithProgress(url, onProgress) {
  const res = await fetch(url);
  if (!res.ok) throw new Error(`${url}: HTTP ${res.status}`);
  const total = Number(res.headers.get('Content-Length')) || 0;
  if (!res.body || !total) { const b = await res.arrayBuffer(); onProgress?.(1); return b; }
  const out = new Uint8Array(total);
  const reader = res.body.getReader();
  let got = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    out.set(value, got); got += value.length;
    onProgress?.(got / total);
  }
  return out.buffer;
}

const PLY_SIZES = { char: 1, int8: 1, uchar: 1, uint8: 1, short: 2, int16: 2, ushort: 2, uint16: 2, int: 4, int32: 4, uint: 4, uint32: 4, float: 4, float32: 4, double: 8, float64: 8 };

/** Parses a binary little-endian PLY point cloud (x,y,z + optional red/green/blue). */
export function parsePLY(buffer) {
  const bytes = new Uint8Array(buffer);
  const scanLen = Math.min(bytes.length, 8192);
  const headText = new TextDecoder('latin1').decode(bytes.subarray(0, scanLen));
  const endIdx = headText.indexOf('end_header');
  if (!headText.startsWith('ply') || endIdx < 0) throw new Error('Not a PLY file');
  const dataStart = headText.indexOf('\n', endIdx) + 1;
  const lines = headText.slice(0, endIdx).split(/\r?\n/);
  if (!lines.some((l) => /^format binary_little_endian 1\.0/.test(l))) throw new Error('PLY must be binary_little_endian');
  let vertexCount = 0, faceCount = 0, el = null, stride = 0;
  const props = {};
  for (const l of lines) {
    const p = l.trim().split(/\s+/);
    if (p[0] === 'element') { el = p[1]; if (el === 'vertex') vertexCount = +p[2]; if (el === 'face') faceCount = +p[2]; }
    if (p[0] === 'property' && el === 'vertex' && p[1] !== 'list') { props[p[2]] = { type: p[1], offset: stride }; stride += PLY_SIZES[p[1]]; }
  }
  const need = dataStart + vertexCount * stride;
  if (bytes.length < need) throw new Error(`PLY truncated: ${bytes.length} < ${need}`);
  const dv = new DataView(buffer, dataStart, vertexCount * stride);
  const positions = new Float32Array(vertexCount * 3);
  const colors = new Uint8Array(vertexCount * 3);
  const ox = props.x.offset, oy = props.y.offset, oz = props.z.offset;
  const hasColor = props.red && props.green && props.blue;
  const fastPath = props.x.type.startsWith('float') && props.y.type.startsWith('float') && props.z.type.startsWith('float') && stride % 4 === 0 && ox % 4 === 0;
  if (fastPath) {
    // aligned copy, then strided Float32 reads (fast)
    const aligned = bytes.slice(dataStart, dataStart + vertexCount * stride);
    const f32 = new Float32Array(aligned.buffer);
    const s4 = stride / 4;
    for (let i = 0; i < vertexCount; i++) {
      const b = i * s4;
      positions[i * 3] = f32[b + ox / 4]; positions[i * 3 + 1] = f32[b + oy / 4]; positions[i * 3 + 2] = f32[b + oz / 4];
    }
    if (hasColor) {
      const r = props.red.offset, g = props.green.offset, bl = props.blue.offset;
      for (let i = 0; i < vertexCount; i++) {
        const b = i * stride;
        colors[i * 3] = aligned[b + r]; colors[i * 3 + 1] = aligned[b + g]; colors[i * 3 + 2] = aligned[b + bl];
      }
    }
  } else {
    for (let i = 0; i < vertexCount; i++) {
      const b = i * stride;
      positions[i * 3] = dv.getFloat32(b + ox, true); positions[i * 3 + 1] = dv.getFloat32(b + oy, true); positions[i * 3 + 2] = dv.getFloat32(b + oz, true);
      if (hasColor) { colors[i * 3] = dv.getUint8(b + props.red.offset); colors[i * 3 + 1] = dv.getUint8(b + props.green.offset); colors[i * 3 + 2] = dv.getUint8(b + props.blue.offset); }
    }
  }
  return { vertexCount, faceCount, stride, positions, colors, properties: Object.keys(props) };
}

// ---------------------------------------------------------------------------
// Orientation: raw PLY coordinates have the frontal lobe at -x and the cerebellum
// at +y. A proper 180° rotation about Z (no mirroring) gives the verified display
// frame: +x front, +y top, +z right. The cloud is also centred on its centroid.
// ---------------------------------------------------------------------------
export function makeDisplayTransform(center) {
  const [cx, cy, cz] = center;
  return (p) => new THREE.Vector3(-(p[0] - cx), -(p[1] - cy), p[2] - cz);
}

// ---------------------------------------------------------------------------
// Shaders
// ---------------------------------------------------------------------------
const vertexShader = /* glsl */ `
uniform float uSize;
uniform float uScale;
uniform float uFocus;
uniform float uFocusMix;
uniform float uPrevFocus;
uniform float uPrevMix;
uniform float uActivity[7];
uniform float uFadeNear;
uniform float uFadeFar;
uniform float uTintAmount;
uniform float uRegionDebug;
uniform float uDotSize;   // world-space sprite diameter (PLY lattice spacing is 1.0)
uniform float uMaxPx;     // clamp on sprite size in device pixels
uniform float uWideGain;  // brightness when sprites are tiny and overlap (wide view)
uniform float uNearGain;  // brightness when dots are resolved (close-up)
uniform float uTime;
uniform float uPulse;     // calm per-point brightness pulse amplitude (never moves points)
uniform float uLocal;     // 0 at wide view -> 1 when zoomed in
uniform float uTargetDist;
attribute vec3 color;
attribute vec2 aAttr;    // x = region index, y = voxel depth below surface (cells)
attribute vec3 aNormal;  // outward surface normal (raw PLY frame)
varying vec3 vColor;
varying float vAlpha;
varying float vCore;     // core radius as a fraction of the sprite radius
varying float vHalo;     // halo strength (0 at the wide view: no fog)

float hash(vec3 p) { p = fract(p * 0.3183099 + 0.1); p *= 17.0; return fract(p.x * p.y * p.z * (p.x + p.y + p.z)); }
float noise(vec3 x) {
  vec3 i = floor(x); vec3 f = fract(x); f = f * f * (3.0 - 2.0 * f);
  return mix(mix(mix(hash(i + vec3(0,0,0)), hash(i + vec3(1,0,0)), f.x), mix(hash(i + vec3(0,1,0)), hash(i + vec3(1,1,0)), f.x), f.y),
             mix(mix(hash(i + vec3(0,0,1)), hash(i + vec3(1,0,1)), f.x), mix(hash(i + vec3(0,1,1)), hash(i + vec3(1,1,1)), f.x), f.y), f.z);
}

void main() {
  // every point is drawn at its exact PLY position (no jitter, no displacement)
  vec3 p = position;

  float region = aAttr.x;
  float depth = aAttr.y;
  float shell = 1.0 - smoothstep(0.0, 4.0, depth);       // 1 at the cortical surface
  float core  = 1.0 - smoothstep(4.0, 22.0, depth);

  // surface normal (stored in raw PLY frame; rotate 180° about Z into display frame)
  vec3 nrm = normalize(vec3(-aNormal.x, -aNormal.y, aNormal.z) + 1e-4);
  vec3 V = normalize(cameraPosition - p);
  float ndv = dot(nrm, V);
  float rim = pow(1.0 - abs(ndv), 2.2);          // silhouettes and sulcal folds
  float front = smoothstep(-0.1, 0.6, ndv);
  vec3 L = normalize(vec3(0.45, 0.8, 0.4));
  float diff = max(dot(nrm, L), 0.0);

  // neural fibre streaks: thin ridges of warped noise, strongest near the surface
  float n = noise(p * 0.05);
  float fibre = pow(1.0 - abs(sin(dot(p, vec3(0.12, 0.16, 0.14)) + n * 8.0)), 10.0);
  float n2 = noise(p * 0.12 + 11.0);
  fibre = max(fibre, 0.8 * pow(1.0 - abs(sin(dot(p, vec3(-0.2, 0.08, 0.15)) + n2 * 6.0)), 12.0));

  vec3 navy = vec3(0.02, 0.06, 0.22);
  vec3 blue = vec3(0.09, 0.30, 0.95);
  vec3 cyan = vec3(0.32, 0.82, 1.0);
  vec3 c = mix(navy, blue, 0.25 + 0.5 * shell + 0.25 * diff * shell);
  c = mix(c, cyan, clamp(rim * shell * 0.9 + fibre * 0.55, 0.0, 1.0));

  // subtle cold/hot tint from the PLY colours (they mostly encode depth: cold surface, hot interior)
  float heat = (color.r - color.b);
  c += uTintAmount * heat * vec3(0.06, 0.0, -0.05);

  float a = 0.012 + 0.035 * core
          + shell * (0.07 + 0.10 * diff * front + 0.42 * rim)
          + 0.18 * fibre * (0.25 + shell);
  // focus highlight (rest of the brain stays visible, slightly receded)
  float isF = 1.0 - step(0.5, abs(region - uFocus));
  float isP = 1.0 - step(0.5, abs(region - uPrevFocus));
  float hl = isF * uFocusMix + isP * uPrevMix;
  float anyFocus = max(uFocusMix, uPrevMix);
  // highlight = contrast (others recede) + a cooler, crisper cyan; never blown out
  vec3 hiCol = mix(vec3(0.20, 0.80, 1.0), vec3(0.62, 0.95, 1.0), clamp(rim * shell + 0.5 * fibre, 0.0, 1.0));
  vec3 dimCol = mix(c, navy * 1.6, 0.45);
  c = mix(mix(c, dimCol, anyFocus * (1.0 - hl)), hiCol, hl * 0.8);
  a *= mix(1.0 - 0.58 * anyFocus, 1.25 + 0.3 * rim * shell, hl);

  // real activity hook (glow per region; driven only by explicit activity signals)
  float act = 0.0;
  for (int r = 0; r < 7; r++) { act += uActivity[r] * (1.0 - step(0.5, abs(region - float(r)))); }
  c = mix(c, vec3(0.75, 0.95, 1.0), act * 0.6);
  a *= 1.0 + act * 1.5;

  // dev-only: flat region colours for verifying the segmentation
  if (uRegionDebug > 0.5) {
    vec3 pal[7] = vec3[7](vec3(1.,.3,.3), vec3(.3,1.,.3), vec3(.3,.5,1.), vec3(1.,1.,.2), vec3(1.,.3,1.), vec3(.2,1.,1.), vec3(1.,1.,1.));
    c = pal[int(region + 0.5)]; a = 0.05 + 0.25 * shell;
    if (uRegionDebug > 1.5) c = color;
  }
  vec4 mv = modelViewMatrix * vec4(p, 1.0);
  float dist = -mv.z;
  // depth fade: far side recedes, giving transparent depth
  a *= mix(1.0, 0.38, smoothstep(uFadeNear, uFadeFar, dist));
  // size attenuation: a fixed world-space dot (smaller than the 1.0 lattice spacing, so dark
  // space shows between neighbours), clamped in pixels
  float size = uDotSize * uScale / max(dist, 0.05);
  size *= 0.9 + 0.2 * shell + 0.12 * hl;
  float px = clamp(size, 1.0, uMaxPx);
  gl_PointSize = px;
  // overdraw control: at the wide view many dots share a pixel, so each one is dim and halo-free;
  // once dots are resolved (close-up) they get their full brightness and a soft halo
  float resolved = smoothstep(2.0, 10.0, size);
  // close-up: surface dots get the boost, deep interior dots stay dim so dark space shows through
  a *= mix(uWideGain, uNearGain * (0.08 + 0.92 * shell), resolved);
  // zoomed in: tissue far behind the orbit target recedes, so the local dots read clearly
  a *= 1.0 - 0.85 * uLocal * smoothstep(uTargetDist * 1.5, uTargetDist * 4.0, dist);
  a *= clamp(size * size, 0.12, 1.0); // sub-pixel energy when clamped to 1px
  // calm per-point pulse: brightness only, phase from a hash of the (unchanged) position
  float ph = hash(position * 0.731 + 5.3) * 6.2831853;
  a *= 1.0 + uPulse * sin(uTime * 0.55 + ph);
  vCore = clamp(1.25 / px, 0.2, 1.0);
  vHalo = 0.5 * resolved;
  vColor = mix(c, vec3(0.80, 0.94, 1.0), 0.25 * resolved);
  vAlpha = a;
  gl_Position = projectionMatrix * mv;
}`;

const fragmentShader = /* glsl */ `
varying vec3 vColor;
varying float vAlpha;
varying float vCore;
varying float vHalo;
void main() {
  // crisp bright core + soft circular radial halo; nothing outside the circle
  float r = length(gl_PointCoord - 0.5) * 2.0;
  if (r > 1.0) discard;
  float core = 1.0 - smoothstep(vCore * 0.5, vCore, r);
  float halo = vHalo * (1.0 - r) * (1.0 - r);
  float I = core + halo * (1.0 - core);
  gl_FragColor = vec4(vColor * vAlpha * I, 1.0);
}`;

// Preview branch lines (VISUAL ONLY): hair-thin translucent curves between nearby sampled
// points. They are NOT real memory relationships or connectivity and carry no meaning.
const branchVertexShader = /* glsl */ `
attribute float aT;   // 0..1 along the curve
attribute float aW;   // per-curve alpha weight
varying float vA;
void main() {
  vA = aW * (0.3 + 0.7 * sin(3.14159265 * aT)); // fade toward the ends
  gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
}`;
const branchFragmentShader = /* glsl */ `
uniform vec3 uColor;
uniform float uAlpha;
varying float vA;
void main() { gl_FragColor = vec4(uColor * vA * uAlpha, 1.0); }`;
const beadVertexShader = /* glsl */ `
attribute float aA;
uniform float uScale;
varying float vA;
void main() {
  vA = aA;
  vec4 mv = modelViewMatrix * vec4(position, 1.0);
  gl_PointSize = clamp(0.5 * uScale / max(-mv.z, 0.05), 2.0, 7.0);
  gl_Position = projectionMatrix * mv;
}`;
const beadFragmentShader = /* glsl */ `
uniform vec3 uColor;
uniform float uAlpha;
varying float vA;
void main() {
  float r = length(gl_PointCoord - 0.5) * 2.0;
  if (r > 1.0) discard;
  float f = 1.0 - smoothstep(0.2, 1.0, r);
  gl_FragColor = vec4(uColor * vA * uAlpha * f, 1.0);
}`;

const HOME_FILL_H = 0.5;   // brain's projected height at launch, as a fraction of the viewport height
const HOME_FILL_W = 0.62;  // never wider than this fraction of the viewport width
const MAX_BRANCHES = 200;  // hard cap on preview branch curves
const BRANCH_SEGMENTS = 14;

// ---------------------------------------------------------------------------
// Brain environment
// ---------------------------------------------------------------------------
const ease = (t) => (t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2);

export class BrainEnvironment extends EventTarget {
  constructor(canvas, { ply, attrs, normals, meta }) {
    super();
    this.canvas = canvas;
    this.meta = meta;
    this.vertexCount = ply.vertexCount;
    this.toDisplay = makeDisplayTransform(meta.bounds.center);

    // ---- renderer ----
    this.renderer = new THREE.WebGLRenderer({ canvas, antialias: false, alpha: false, powerPreference: 'high-performance', preserveDrawingBuffer: false });
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    this.renderer.setClearColor(0x030812, 1);
    this.renderer.outputColorSpace = THREE.LinearSRGBColorSpace; // shader colours are authored for direct output
    this.scene = new THREE.Scene();
    // small near plane so the camera can travel right up to individual dots without clipping
    this.camera = new THREE.PerspectiveCamera(38, 1, 0.05, 4000);

    // ---- geometry (all vertices, display frame) ----
    const n = ply.vertexCount;
    const pos = new Float32Array(n * 3);
    const [cx, cy, cz] = meta.bounds.center;
    for (let i = 0; i < n; i++) {
      pos[i * 3] = -(ply.positions[i * 3] - cx);
      pos[i * 3 + 1] = -(ply.positions[i * 3 + 1] - cy);
      pos[i * 3 + 2] = ply.positions[i * 3 + 2] - cz;
    }
    this.positions = pos;
    this.attrs = attrs; // Uint8 [region, depth] * n
    this.normals = normals; // Int8 [nx, ny, nz] * n, raw PLY frame
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    geo.setAttribute('color', new THREE.BufferAttribute(ply.colors, 3, true));
    geo.setAttribute('aAttr', new THREE.BufferAttribute(attrs, 2, false));
    geo.setAttribute('aNormal', new THREE.BufferAttribute(normals, 3, true));
    geo.setDrawRange(0, n);
    geo.computeBoundingSphere();
    this.geometry = geo;

    this.uniforms = {
      uSize: { value: 0.62 }, uScale: { value: 1 },
      uFocus: { value: -10 }, uFocusMix: { value: 0 }, uPrevFocus: { value: -10 }, uPrevMix: { value: 0 },
      uActivity: { value: new Array(7).fill(0) },
      uFadeNear: { value: 100 }, uFadeFar: { value: 300 }, uTintAmount: { value: 0.6 }, uRegionDebug: { value: 0 },
      uDotSize: { value: 0.55 }, uMaxPx: { value: 44 }, uWideGain: { value: 1.25 }, uNearGain: { value: 2.6 },
      uTime: { value: 0 }, uPulse: { value: 0.1 }, uLocal: { value: 0 }, uTargetDist: { value: 400 },
    };
    this.material = new THREE.ShaderMaterial({
      vertexShader, fragmentShader, uniforms: this.uniforms,
      transparent: true, depthWrite: false, depthTest: false,
      blending: THREE.CustomBlending, blendEquation: THREE.AddEquation, blendSrc: THREE.OneFactor, blendDst: THREE.OneFactor,
    });
    this.points = new THREE.Points(geo, this.material);
    this.points.frustumCulled = false;
    this.scene.add(this.points);

    // ---- regions & labels in display frame ----
    this.regions = meta.regions.map((r) => ({ ...r, centroidV: this.toDisplay(r.centroid), anchorV: this.toDisplay(r.anchor), outwardV: this.toDisplay([meta.bounds.center[0] + r.outward[0], meta.bounds.center[1] + r.outward[1], meta.bounds.center[2] + r.outward[2]]).normalize() }));
    this.regionById = Object.fromEntries(this.regions.map((r) => [r.id, r]));
    this.labelDefs = meta.labels.map((l) => ({ ...l, anchorV: this.toDisplay(l.anchor) }));
    this.radius = geo.boundingSphere.radius;

    // ---- camera / controls ----
    this.controls = new OrbitControls(this.camera, canvas);
    Object.assign(this.controls, { enableDamping: true, dampingFactor: 0.075, rotateSpeed: 0.55, panSpeed: 0.8, enableZoom: false, screenSpacePanning: true });
    this.controls.mouseButtons = { LEFT: THREE.MOUSE.ROTATE, MIDDLE: THREE.MOUSE.PAN, RIGHT: THREE.MOUSE.PAN };
    this.homeDir = new THREE.Vector3(0.3, 0.26, 1).normalize();
    // subtle bloom: the glow of the fibres / silhouettes (not a decorative pulse)
    this.composer = new EffectComposer(this.renderer);
    this.composer.addPass(new RenderPass(this.scene, this.camera));
    this.bloom = new UnrealBloomPass(new THREE.Vector2(256, 256), 0.32, 0.35, 0.2);
    this.composer.addPass(this.bloom);
    this.composer.addPass(new OutputPass());
    this.resize();
    this.home = this.computeHome();
    this.camera.position.copy(this.home.position);
    this.controls.target.copy(this.home.target);
    this.controls.update();

    this.zoom = { vel: 0, ndc: new THREE.Vector2(), anchor: null };
    this.glide = null;
    this.focus = null;
    this.focusMix = { cur: 0, prev: 0 };
    this.labelMode = 'auto';
    this.devDemo = false;
    this.activity = new Array(7).fill(0);
    this.viewShift = { cur: 0, target: 0, curY: 0, targetY: 0 };
    this.frames = 0;
    this.lastT = performance.now();
    this.fps = 0;
    this.glErrors = [];
    this.lastInteraction = null;

    this.buildPickIndex();
    this.initBranches();
    this.bindInput();
    this.labelsEl = document.getElementById('labels');
    this.buildLabels();

    window.addEventListener('resize', () => this.resize());
    this.controls.addEventListener('start', () => { this.glide = null; this.canvas.classList.add('dragging'); });
    this.controls.addEventListener('end', () => this.canvas.classList.remove('dragging'));
    this.renderer.setAnimationLoop((t) => this.tick(t));
  }

  computeHome() {
    // Opening view: the whole brain floats in the centre at ~HOME_FILL_H of the viewport height.
    // Start from the bounding sphere + current FOV/aspect, then refine against the projected extents
    // of a sample of the real points (and re-centre), so the fit holds on any window size.
    const tanV = Math.tan(THREE.MathUtils.degToRad(this.camera.fov) / 2);
    const tanH = tanV * this.camera.aspect;
    // "fills the window" distance (the pre-revision opening view). Label thresholds and region-focus
    // distances stay relative to it, so their behaviour is unchanged.
    const legacy = Math.max(74 / tanV, 100 / tanH) * 1.1 + 22;
    const dir = this.homeDir;
    const target = new THREE.Vector3(0, -4, 0);
    let dist = this.radius / (tanV * HOME_FILL_H);
    const f = dir.clone().negate();
    const right = new THREE.Vector3().crossVectors(f, new THREE.Vector3(0, 1, 0)).normalize();
    const up = new THREE.Vector3().crossVectors(right, f);
    const pos = this.positions, n = this.vertexCount, stride = 61;
    for (let it = 0; it < 6; it++) {
      const cx = target.x + dir.x * dist, cy = target.y + dir.y * dist, cz = target.z + dir.z * dist;
      let x0 = Infinity, x1 = -Infinity, y0 = Infinity, y1 = -Infinity;
      for (let i = 0; i < n; i += stride) {
        const rx = pos[i * 3] - cx, ry = pos[i * 3 + 1] - cy, rz = pos[i * 3 + 2] - cz;
        const z = rx * f.x + ry * f.y + rz * f.z;
        if (z <= 1e-3) continue;
        const sx = (rx * right.x + ry * right.y + rz * right.z) / (z * tanH);
        const sy = (rx * up.x + ry * up.y + rz * up.z) / (z * tanV);
        if (sx < x0) x0 = sx; if (sx > x1) x1 = sx; if (sy < y0) y0 = sy; if (sy > y1) y1 = sy;
      }
      // re-centre the projected brain, then scale the distance to hit the target fill
      target.addScaledVector(right, ((x0 + x1) / 2) * dist * tanH).addScaledVector(up, ((y0 + y1) / 2) * dist * tanV);
      dist *= Math.max((y1 - y0) / 2 / HOME_FILL_H, (x1 - x0) / 2 / HOME_FILL_W);
    }
    return { target, position: target.clone().addScaledVector(dir, dist), distance: dist, legacy, k: dist / legacy };
  }

  resize() {
    const w = window.innerWidth, h = window.innerHeight;
    this.renderer.setSize(w, h, false);
    if (this.composer) { this.composer.setPixelRatio(this.renderer.getPixelRatio()); this.composer.setSize(w, h); }
    this.camera.aspect = w / h;
    if (this.viewShift && (this.viewShift.cur || this.viewShift.curY)) this.camera.setViewOffset(w, h, this.viewShift.cur, this.viewShift.curY, w, h);
    this.camera.updateProjectionMatrix();
    this.uniforms.uScale.value = (h * this.renderer.getPixelRatio()) / (2 * Math.tan(THREE.MathUtils.degToRad(this.camera.fov) / 2));
    if (this.home) {
      const before = this.home.distance;
      this.home = this.computeHome();
      this.homeRatio = this.home.distance / before;
    }
  }

  // ---- input ---------------------------------------------------------------
  bindInput() {
    const c = this.canvas;
    let down = null;
    c.addEventListener('pointerdown', (e) => { down = { x: e.clientX, y: e.clientY, t: performance.now(), b: e.button }; this.glide = null; });
    c.addEventListener('pointerup', (e) => {
      if (!down) return;
      const moved = Math.hypot(e.clientX - down.x, e.clientY - down.y);
      const quick = performance.now() - down.t < 600;
      if (down.b === 0 && moved < 6 && quick) this.handleClick(e.clientX, e.clientY);
      down = null;
    });
    c.addEventListener('contextmenu', (e) => e.preventDefault());
    c.addEventListener('wheel', (e) => {
      e.preventDefault();
      this.glide = null;
      let dy = e.deltaY;
      if (e.deltaMode === 1) dy *= 16; else if (e.deltaMode === 2) dy *= 400;
      const k = e.ctrlKey ? 0.01 : 0.0016; // pinch-zoom on trackpads arrives as ctrl+wheel
      this.zoom.vel += THREE.MathUtils.clamp(-dy * k, -0.6, 0.6);
      const r = c.getBoundingClientRect();
      this.zoom.ndc.set(((e.clientX - r.left) / r.width) * 2 - 1, -((e.clientY - r.top) / r.height) * 2 + 1);
      // anchor on the tissue under the cursor (re-picked when the gesture starts or the cursor moves)
      const now = performance.now();
      const z = this.zoom;
      if (!z.lastWheel || now - z.lastWheel > 260 || Math.hypot(e.clientX - z.lastX, e.clientY - z.lastY) > 4) {
        const hit = this.pick(e.clientX, e.clientY, 4);
        z.anchor = hit ? hit.point : null;
      }
      z.lastWheel = now; z.lastX = e.clientX; z.lastY = e.clientY;
      this.lastInteraction = 'zoom';
    }, { passive: false });
  }

  handleClick(x, y) {
    const hit = this.pick(x, y);
    this.lastPick = hit;
    if (!hit) return;
    this.focusRegion(hit.regionId, { point: hit.point, source: 'click' });
  }

  // ---- picking: uniform grid spatial index + ray march ----------------------
  buildPickIndex() {
    const t0 = performance.now();
    const n = this.vertexCount, pos = this.positions;
    const bb = new THREE.Box3();
    bb.setFromBufferAttribute(this.geometry.attributes.position);
    bb.expandByScalar(1);
    const cs = 4;
    const dims = [0, 1, 2].map((a) => Math.ceil((bb.max.getComponent(a) - bb.min.getComponent(a)) / cs));
    const cellOf = new Uint32Array(n);
    const counts = new Uint32Array(dims[0] * dims[1] * dims[2] + 1);
    const mn = bb.min;
    for (let i = 0; i < n; i++) {
      const a = Math.floor((pos[i * 3] - mn.x) / cs), b = Math.floor((pos[i * 3 + 1] - mn.y) / cs), c = Math.floor((pos[i * 3 + 2] - mn.z) / cs);
      const id = (a * dims[1] + b) * dims[2] + c;
      cellOf[i] = id; counts[id + 1]++;
    }
    for (let i = 1; i < counts.length; i++) counts[i] += counts[i - 1];
    const start = counts.slice();
    const order = new Uint32Array(n);
    const fill = counts.slice();
    for (let i = 0; i < n; i++) order[fill[cellOf[i]]++] = i;
    this.pickIndex = { bb, cs, dims, start, order };
    this.pickIndexMs = performance.now() - t0;
  }

  /** Returns nearest visible point under the screen position (first surface hit along the ray). */
  pick(clientX, clientY, tolPx = 6) {
    const r = this.canvas.getBoundingClientRect();
    const ndc = new THREE.Vector2(((clientX - r.left) / r.width) * 2 - 1, -((clientY - r.top) / r.height) * 2 + 1);
    const ray = new THREE.Raycaster();
    ray.setFromCamera(ndc, this.camera);
    const { origin, direction: dir } = ray.ray;
    const { bb, cs, dims, start, order } = this.pickIndex;
    const enter = new THREE.Vector3();
    if (!ray.ray.intersectBox(bb, enter)) return null;
    const t0 = Math.max(0, enter.distanceTo(origin));
    const pxWorld = (2 * Math.tan(THREE.MathUtils.degToRad(this.camera.fov) / 2)) / r.height; // world units per px at distance 1
    const pos = this.positions;
    const visited = new Set();
    const step = cs * 0.5;
    const maxT = t0 + bb.getSize(new THREE.Vector3()).length();
    for (let t = t0; t <= maxT; t += step) {
      const px = origin.x + dir.x * t, py = origin.y + dir.y * t, pz = origin.z + dir.z * t;
      const ca = Math.floor((px - bb.min.x) / cs), cb = Math.floor((py - bb.min.y) / cs), cc = Math.floor((pz - bb.min.z) / cs);
      let best = null;
      for (let a = ca - 1; a <= ca + 1; a++) for (let b = cb - 1; b <= cb + 1; b++) for (let c = cc - 1; c <= cc + 1; c++) {
        if (a < 0 || b < 0 || c < 0 || a >= dims[0] || b >= dims[1] || c >= dims[2]) continue;
        const id = (a * dims[1] + b) * dims[2] + c;
        if (visited.has(id)) continue;
        visited.add(id);
        for (let k = start[id]; k < start[id + 1]; k++) {
          const i = order[k];
          const vx = pos[i * 3] - origin.x, vy = pos[i * 3 + 1] - origin.y, vz = pos[i * 3 + 2] - origin.z;
          const along = vx * dir.x + vy * dir.y + vz * dir.z;
          if (along <= 0) continue;
          const d2 = vx * vx + vy * vy + vz * vz - along * along;
          const tol = Math.max(0.9, tolPx * pxWorld * along);
          if (d2 < tol * tol && (!best || along < best.along)) best = { i, along };
        }
      }
      if (best) {
        const i = best.i;
        const region = this.regions[this.attrs[i * 2]];
        return { index: i, regionId: region.id, regionName: region.name, distance: best.along, point: new THREE.Vector3(pos[i * 3], pos[i * 3 + 1], pos[i * 3 + 2]) };
      }
    }
    return null;
  }

  // ---- focus / camera glide ---------------------------------------------------
  focusRegion(id, { point = null, source = 'api', label = null } = {}) {
    const r = this.regionById[id];
    if (!r) return false;
    const changed = !this.focus || this.focus.id !== id;
    if (changed) {
      this.uniforms.uPrevFocus.value = this.uniforms.uFocus.value;
      this.focusMix.prev = this.focusMix.cur;
      this.uniforms.uFocus.value = r.index;
      this.focusMix.cur = 0;
    }
    // focus target: inside the region, pulled towards the clicked point / its surface anchor
    const anchor = label ? label.anchorV : r.anchorV;
    const target = r.centroidV.clone().lerp(point || anchor, point ? 0.45 : 0.3);
    const curDir = this.camera.position.clone().sub(this.controls.target).normalize();
    let viewDir;
    if (id === 'central_core') viewDir = curDir; // deep structure: keep the current viewing angle
    else {
      // readable, anatomically conventional viewpoint per region (display frame), kept on the
      // hemisphere the user is currently looking at
      const pref = { frontal_lobe: [0.85, 0.3, 0.5], parietal_lobe: [-0.1, 0.85, 0.5], temporal_lobe: [0.2, -0.05, 1], occipital_lobe: [-0.85, 0.25, 0.5], cerebellum: [-0.8, 0.05, 0.6], spinal_cord: [-0.45, -0.3, 0.85] }[id];
      const pv = pref ? new THREE.Vector3(pref[0], pref[1], Math.sign(curDir.z || 1) * Math.abs(pref[2])).normalize() : r.outwardV;
      viewDir = curDir.clone().lerp(pv, 0.8).normalize();
    }
    const minY = id === 'spinal_cord' ? -0.45 : -0.2; // avoid disorienting views from underneath
    if (viewDir.y < minY) { viewDir.y = minY; viewDir.normalize(); }
    const size = { frontal_lobe: 1.0, parietal_lobe: 1.12, temporal_lobe: 0.88, occipital_lobe: 0.8, cerebellum: 0.95, spinal_cord: 0.9, central_core: 0.72 }[id] ?? 0.85;
    const dist = this.home.legacy * 0.7 * size * (label && label.level === 3 ? 0.8 : 1);
    this.startGlide(target, target.clone().addScaledVector(viewDir, dist));
    this.branches.dirty = true; // new focus: fade out and re-sample the local preview branches
    this.focus = { id, name: label ? (label.side ? `${label.text} · ${label.side}` : label.text) : r.name, regionName: r.name, index: r.index, source, at: performance.now(), labelId: label?.id || r.id };
    this.dispatchEvent(new CustomEvent('focus', { detail: this.focus }));
    return true;
  }

  focusLabel(labelId) {
    const l = this.labelDefs.find((d) => d.id === labelId);
    if (!l) return false;
    return this.focusRegion(l.region, { label: l, source: 'search' });
  }

  clearFocus({ resetView = false } = {}) {
    if (this.focus) {
      this.uniforms.uPrevFocus.value = this.uniforms.uFocus.value;
      this.focusMix.prev = this.focusMix.cur;
      this.uniforms.uFocus.value = -10;
      this.focusMix.cur = 0;
    }
    this.focus = null;
    this.branches.dirty = true;
    this.dispatchEvent(new CustomEvent('focus', { detail: null }));
    if (resetView) this.resetView();
  }

  resetView() { this.home = this.computeHome(); this.startGlide(this.home.target.clone(), this.home.position.clone()); }

  startGlide(target, position, duration = 1250) {
    this.zoom.vel = 0;
    this.glide = { t0: performance.now(), duration, fromT: this.controls.target.clone(), toT: target, fromO: this.camera.position.clone().sub(this.controls.target), toO: position.clone().sub(target) };
  }

  stepGlide(now) {
    const g = this.glide;
    const u = Math.min(1, (now - g.t0) / g.duration);
    const e = ease(u);
    const tgt = g.fromT.clone().lerp(g.toT, e);
    const d0 = g.fromO.length(), d1 = g.toO.length();
    const q0 = new THREE.Quaternion(), q = new THREE.Quaternion();
    q0.setFromUnitVectors(g.fromO.clone().normalize(), g.toO.clone().normalize());
    q.slerpQuaternions(new THREE.Quaternion(), q0, e);
    const dir = g.fromO.clone().normalize().applyQuaternion(q);
    const len = Math.exp(THREE.MathUtils.lerp(Math.log(d0), Math.log(d1), e));
    this.controls.target.copy(tgt);
    this.camera.position.copy(tgt).addScaledVector(dir, len);
    if (u >= 1) this.glide = null;
  }

  // ---- Google-Maps style zoom: damped, anchored on the point under the cursor --
  stepZoom(dt) {
    if (Math.abs(this.zoom.vel) < 1e-4) { this.zoom.vel = 0; return; }
    const k = 1 - Math.pow(1 - 0.16, dt * 60);
    const a = this.zoom.vel * k;
    this.zoom.vel -= a;
    const cam = this.camera, tgt = this.controls.target;
    const dist = cam.position.distanceTo(tgt);
    // zoom travels from beyond the floating view all the way in to individual dots (lattice = 1 unit)
    const minD = 2.5, maxD = this.home.distance * 1.8;
    const newDist = THREE.MathUtils.clamp(dist * Math.exp(-a), minD, maxD);
    const s = newDist / dist;
    if (Math.abs(1 - s) < 1e-6) { this.zoom.vel = 0; return; }
    // anchor = point under the cursor on the plane through the orbit target
    const P = new THREE.Vector3();
    if (this.zoom.anchor) {
      P.copy(this.zoom.anchor);
      // never fly through the surface: keep a minimum stand-off from the anchored tissue
      const standOff = cam.position.distanceTo(P);
      if (s < 1 && standOff * s < 1.6) { this.zoom.vel = 0; return; }
    } else {
      // off the brain: anchor on the plane through the orbit target (classic zoom-to-cursor)
      const ray = new THREE.Raycaster();
      ray.setFromCamera(this.zoom.ndc, cam);
      const n = cam.getWorldDirection(new THREE.Vector3());
      const plane = new THREE.Plane().setFromNormalAndCoplanarPoint(n, tgt);
      if (!ray.ray.intersectPlane(plane, P)) P.copy(tgt);
    }
    cam.position.sub(P).multiplyScalar(s).add(P);
    tgt.sub(P).multiplyScalar(s).add(P);
  }

  // ---- activity hook (reserved for real activity) -----------------------------
  setRegionActivity(id, level) {
    const r = this.regionById[id];
    if (!r) return;
    this.activity[r.index] = THREE.MathUtils.clamp(level, 0, 1);
  }

  // ---- labels -------------------------------------------------------------
  buildLabels() {
    this.labelEls = this.labelDefs.map((l) => {
      const el = document.createElement('div');
      el.className = `lbl l${l.level}`;
      el.textContent = l.text;
      el.dataset.id = l.id;
      this.labelsEl.appendChild(el);
      return el;
    });
    this.visibleLabels = [];
  }

  zoomRatio() { return this.home.distance / this.camera.position.distanceTo(this.controls.target); }

  /** zoom relative to the pre-revision "brain fills the window" view (1 = filled, ~0.55 at the new opening view) */
  legacyZoom() { return this.home.legacy / this.camera.position.distanceTo(this.controls.target); }

  labelLevel() {
    // same thresholds as before, measured against the old filled view, so labels appear at the
    // same on-screen brain sizes even though the opening camera is now pulled back
    const z = this.legacyZoom();
    return z >= 2.5 ? 3 : z >= 1.65 ? 2 : z >= 1.15 ? 1 : 0;
  }

  updateLabels() {
    const w = this.canvas.clientWidth, h = this.canvas.clientHeight;
    const level = this.labelMode === 'off' ? -1 : this.labelMode === 'all' ? 3 : this.labelLevel();
    const camPos = this.camera.position;
    // floating UI is treated as already-occupied space so labels never sit under it
    if (!this._uiRects || this.frames % 15 === 0) {
      this._uiRects = ['#menuBtn', '#search', '#chatDock', '#sidebar', '#sidePanel'].map((sel) => document.querySelector(sel)).filter((el) => el && getComputedStyle(el).visibility !== 'hidden')
        .map((el) => el.getBoundingClientRect()).filter((r) => r.width > 0 && r.right > 0).map((r) => [r.left - 8, r.top - 6, r.right + 8, r.bottom + 6]);
    }
    const placed = [...this._uiRects];
    const visible = [];
    const v = new THREE.Vector3();
    const facing = this.labelDefs.map((l) => (['central_core', 'spinal_cord'].includes(l.id) ? 1 : l.anchorV.clone().normalize().dot(camPos.clone().sub(l.anchorV).normalize())));
    // identification label for the focused region: explicit label, else its best-facing lobe label
    let focusLabelId = null;
    if (this.focus) {
      if (this.labelDefs.some((l) => l.id === this.focus.labelId)) focusLabelId = this.focus.labelId;
      else {
        let best = -Infinity;
        this.labelDefs.forEach((l, i) => { if (l.region === this.focus.id && l.level === 1 && facing[i] > best) { best = facing[i]; focusLabelId = l.id; } });
      }
    }
    // focused label first, then by level, then most camera-facing
    const orderIdx = this.labelDefs.map((_, i) => i).sort((a, b) => {
      const fa = this.labelDefs[a].id === focusLabelId ? -1 : this.labelDefs[a].level;
      const fb = this.labelDefs[b].id === focusLabelId ? -1 : this.labelDefs[b].level;
      return fa - fb || facing[b] - facing[a];
    });
    const placedText = new Set();
    for (const i of orderIdx) {
      const l = this.labelDefs[i], el = this.labelEls[i];
      const isFocus = l.id === focusLabelId && this.labelMode !== 'off';
      let show = isFocus || l.level <= level;
      // hide labels on the far side of the brain, and duplicate hemisphere twins
      if (show && !isFocus && (facing[i] < 0.08 || placedText.has(l.text))) show = false;
      let x = 0, y = 0;
      if (show) {
        v.copy(l.anchorV).project(this.camera);
        x = (v.x * 0.5 + 0.5) * w; y = (-v.y * 0.5 + 0.5) * h;
        if (v.z > 1 || x < 10 || y < 14 || x > w - 60 || y > h - 14) show = false; // keep clear of window edges
      }
      if (show && !isFocus) {
        const bw = l.text.length * 7.2 + 18, bh = 18;
        const rect = [x - 6, y - bh / 2, x + bw, y + bh / 2];
        if (placed.some((p) => rect[0] < p[2] && rect[2] > p[0] && rect[1] < p[3] && rect[3] > p[1])) show = false;
        else placed.push(rect);
      } else if (show) {
        const rect = [x - 6, y - 12, x + l.text.length * 8.5 + 22, y + 12];
        if (this._uiRects.some((p) => rect[0] < p[2] && rect[2] > p[0] && rect[1] < p[3] && rect[3] > p[1])) show = false; // identification stays in the search chip
        else placed.push(rect);
      }
      el.classList.toggle('show', show);
      el.classList.toggle('focus', isFocus);
      if (show) { el.style.transform = `translate(${(x - 4).toFixed(1)}px, ${(y - 9).toFixed(1)}px)`; visible.push(l.id); placedText.add(l.text); }
    }
    this.visibleLabels = visible;
  }

  /** Re-centres the brain in the space left of a side panel (projection offset only; camera pose untouched). */
  setRightInset(px) { this.viewShift.target = px / 2; }
  /** Same for a bottom panel: lifts the brain into the space above it. */
  setBottomInset(px) { this.viewShift.targetY = px / 2; }

  applyViewShift(dt) {
    const vs = this.viewShift;
    if (vs.cur === vs.target && vs.curY === vs.targetY) return;
    const k = 1 - Math.pow(0.002, dt);
    vs.cur += (vs.target - vs.cur) * k;
    vs.curY += (vs.targetY - vs.curY) * k;
    if (Math.abs(vs.target - vs.cur) < 0.25) vs.cur = vs.target;
    if (Math.abs(vs.targetY - vs.curY) < 0.25) vs.curY = vs.targetY;
    this.updateViewOffset();
  }

  updateViewOffset() {
    const vs = this.viewShift, w = window.innerWidth, h = window.innerHeight;
    if (vs.cur === 0 && vs.curY === 0) this.camera.clearViewOffset();
    else this.camera.setViewOffset(w, h, vs.cur, vs.curY, w, h);
  }

  // ---- frame loop ---------------------------------------------------------
  tick(now) {
    const dt = Math.min(0.1, (now - this.lastT) / 1000);
    this.lastT = now;
    this.fps = this.fps ? this.fps * 0.9 + (1 / Math.max(dt, 1e-3)) * 0.1 : 1 / Math.max(dt, 1e-3);
    this.applyViewShift(dt);
    if (this.glide) this.stepGlide(now);
    this.stepZoom(dt);
    this.controls.update();

    // focus highlight transitions
    const k = 1 - Math.pow(0.0015, dt);
    this.focusMix.cur += ((this.focus ? 1 : 0) - this.focusMix.cur) * k;
    this.focusMix.prev += (0 - this.focusMix.prev) * k;
    this.uniforms.uFocusMix.value = this.focusMix.cur;
    this.uniforms.uPrevMix.value = this.focusMix.prev;

    // activity: real signals only; the dev demo is explicit opt-in
    if (this.devDemo) {
      const r = Math.floor(now / 2600) % 7;
      for (let i = 0; i < 7; i++) this.activity[i] = i === r ? 0.5 + 0.5 * Math.sin(((now % 2600) / 2600) * Math.PI) : 0;
    }
    const act = this.uniforms.uActivity.value;
    for (let i = 0; i < 7; i++) act[i] += (this.activity[i] - act[i]) * k;

    const camDist = this.camera.position.length();
    this.uniforms.uFadeNear.value = Math.max(1, camDist - this.radius * 0.6);
    this.uniforms.uFadeFar.value = camDist + this.radius * 0.9;
    this.uniforms.uTime.value = now / 1000;
    this.uniforms.uTargetDist.value = this.camera.position.distanceTo(this.controls.target);
    this.uniforms.uLocal.value = THREE.MathUtils.smoothstep(this.legacyZoom(), 2, 6);
    this.updateBranches(now, dt);

    this.composer.render();
    this.updateLabels();
    this.frames++;
    if (this.frames <= 3) this.checkGlErrors();
  }

  checkGlErrors() {
    const gl = this.renderer.getContext();
    for (let i = 0; i < 8; i++) {
      const e = gl.getError();
      if (e === gl.NO_ERROR) break;
      this.glErrors.push({ frame: this.frames, code: e });
    }
    return this.glErrors;
  }

  cameraState() {
    const p = this.camera.position, t = this.controls.target;
    const r3 = (v) => [+v.x.toFixed(3), +v.y.toFixed(3), +v.z.toFixed(3)];
    return { position: r3(p), target: r3(t), distance: +p.distanceTo(t).toFixed(3), zoomRatio: +this.zoomRatio().toFixed(3), legacyZoom: +this.legacyZoom().toFixed(3), homeDistance: +this.home.distance.toFixed(3), labelLevel: this.labelLevel(), gliding: !!this.glide, zoomVelocity: +this.zoom.vel.toFixed(5) };
  }

  // ---- preview branches (VISUAL ONLY) -------------------------------------------
  // Hindsight-style curved lines between a small, curated set of nearby sampled points around the
  // current focus / view centre. They are decorative preview branches: they do NOT represent real
  // memory relationships, connectivity or any data, and must never be labelled as such.
  initBranches() {
    const maxV = MAX_BRANCHES * BRANCH_SEGMENTS * 2;
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(maxV * 3), 3));
    geo.setAttribute('aT', new THREE.BufferAttribute(new Float32Array(maxV), 1));
    geo.setAttribute('aW', new THREE.BufferAttribute(new Float32Array(maxV), 1));
    geo.setDrawRange(0, 0);
    const additive = { transparent: true, depthWrite: false, depthTest: false, blending: THREE.CustomBlending, blendEquation: THREE.AddEquation, blendSrc: THREE.OneFactor, blendDst: THREE.OneFactor };
    const lineMat = new THREE.ShaderMaterial({ vertexShader: branchVertexShader, fragmentShader: branchFragmentShader, uniforms: { uColor: { value: new THREE.Color(0.38, 0.78, 1.0) }, uAlpha: { value: 0 } }, ...additive });
    const lines = new THREE.LineSegments(geo, lineMat);
    lines.frustumCulled = false; lines.visible = false; lines.renderOrder = 1;
    lines.name = 'preview-branches-visual-only';
    const bgeo = new THREE.BufferGeometry();
    bgeo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(MAX_BRANCHES * 3), 3));
    bgeo.setAttribute('aA', new THREE.BufferAttribute(new Float32Array(MAX_BRANCHES), 1));
    bgeo.setDrawRange(0, 0);
    const beadMat = new THREE.ShaderMaterial({ vertexShader: beadVertexShader, fragmentShader: beadFragmentShader, uniforms: { uColor: { value: new THREE.Color(0.75, 0.93, 1.0) }, uAlpha: { value: 0 }, uScale: this.uniforms.uScale }, ...additive });
    const beads = new THREE.Points(bgeo, beadMat);
    beads.frustumCulled = false; beads.visible = false; beads.renderOrder = 2;
    this.scene.add(lines, beads);
    this.branches = { lines, beads, curves: [], center: null, radius: 0, fade: 0, alpha: 0, dirty: false, lastCheck: 0, builds: 0 };
  }

  /** How strongly branches should show for the current view: none at the wide view, fade in with zoom/focus. */
  branchVisibility() {
    const z = this.legacyZoom();
    const zoomFade = THREE.MathUtils.smoothstep(z, 0.95, 1.6);
    const focusFade = this.focus ? this.focusMix.cur * THREE.MathUtils.smoothstep(z, 0.8, 1.15) : 0;
    return Math.max(zoomFade, focusFade);
  }

  updateBranches(now, dt) {
    const B = this.branches;
    const want = this.branchVisibility();
    const settled = !this.glide && Math.abs(this.zoom.vel) < 0.02;
    if (want > 0.01 && now - B.lastCheck > 250) {
      B.lastCheck = now;
      const t = this.controls.target, d = this.camera.position.distanceTo(t);
      const r = THREE.MathUtils.clamp(d * 0.22, 4, 30);
      if (!B.curves.length || !B.center || B.center.distanceTo(t) > B.radius * 0.45 || r / B.radius > 1.45 || r / B.radius < 0.69) B.dirty = true;
    }
    // swap sets via a short fade-out, rebuild once the camera has settled, then fade back in
    const k = 1 - Math.pow(0.02, dt);
    if (B.dirty) {
      B.fade += (0 - B.fade) * k;
      if (B.fade < 0.02 && settled && want > 0.01) { this.buildBranches(); B.dirty = false; }
      else if (B.fade < 0.02 && want <= 0.01) { B.curves = []; B.lines.geometry.setDrawRange(0, 0); B.dirty = false; }
    } else B.fade += (1 - B.fade) * k;
    B.alpha = want * B.fade;
    const on = B.alpha > 0.004 && B.curves.length > 0;
    B.lines.visible = on;
    B.lines.material.uniforms.uAlpha.value = B.alpha;
    // small light beads travel only the focused curves: u = (time*0.22 + (i%13)/13) % 1
    let nb = 0;
    if (on) {
      const bp = B.beads.geometry.attributes.position, ba = B.beads.geometry.attributes.aA;
      const time = now / 1000;
      for (let i = 0; i < B.curves.length; i++) {
        const c = B.curves[i];
        if (!c.focused) continue;
        const u = (time * 0.22 + (i % 13) / 13) % 1, w = 1 - u;
        bp.setXYZ(nb, w * w * c.a.x + 2 * w * u * c.c.x + u * u * c.b.x, w * w * c.a.y + 2 * w * u * c.c.y + u * u * c.b.y, w * w * c.a.z + 2 * w * u * c.c.z + u * u * c.b.z);
        ba.setX(nb, 0.55 * Math.sin(u * Math.PI));
        nb++;
      }
      bp.needsUpdate = true; ba.needsUpdate = true;
    }
    B.beads.geometry.setDrawRange(0, nb);
    B.beads.visible = on && nb > 0;
    B.beads.material.uniforms.uAlpha.value = B.alpha;
  }

  /** Sample a few dozen surface points near the view centre and join near neighbours with curves. */
  buildBranches() {
    const B = this.branches;
    const cam = this.camera, t = this.controls.target;
    const d = cam.position.distanceTo(t);
    const R = THREE.MathUtils.clamp(d * 0.22, 4, 30);
    // centre on the visible tissue in front of the orbit target (fall back to the target itself)
    const sp = t.clone().project(cam), rect = this.canvas.getBoundingClientRect();
    const hit = Math.abs(sp.x) < 1 && Math.abs(sp.y) < 1 ? this.pick(rect.left + (sp.x * 0.5 + 0.5) * rect.width, rect.top + (-sp.y * 0.5 + 0.5) * rect.height, 4) : null;
    const C = hit ? hit.point : t.clone();
    B.center = t.clone(); B.radius = R; B.builds++;
    const { bb, cs, dims, start, order } = this.pickIndex;
    const pos = this.positions, attrs = this.attrs, nrm = this.normals, P = cam.position;
    const lo = [0, 1, 2].map((a) => Math.max(0, Math.floor((C.getComponent(a) - R - bb.min.getComponent(a)) / cs)));
    const hi = [0, 1, 2].map((a) => Math.min(dims[a] - 1, Math.floor((C.getComponent(a) + R - bb.min.getComponent(a)) / cs)));
    const hash = (i) => { let h = Math.imul(i ^ 0x9e3779b9, 0x85ebca6b); h ^= h >>> 13; h = Math.imul(h, 0xc2b2ae35); return ((h ^ (h >>> 16)) >>> 0) / 4294967296; };
    const cand = [];
    for (let a = lo[0]; a <= hi[0]; a++) for (let b = lo[1]; b <= hi[1]; b++) for (let c = lo[2]; c <= hi[2]; c++) {
      const id = (a * dims[1] + b) * dims[2] + c;
      for (let s = start[id]; s < start[id + 1]; s++) {
        const i = order[s];
        if (attrs[i * 2 + 1] > 2) continue; // near the cortical surface only
        const x = pos[i * 3], y = pos[i * 3 + 1], z = pos[i * 3 + 2];
        if ((x - C.x) ** 2 + (y - C.y) ** 2 + (z - C.z) ** 2 > R * R) continue;
        // facing the camera (normals are stored in the raw frame: rotate 180° about Z)
        if (-nrm[i * 3] * (P.x - x) - nrm[i * 3 + 1] * (P.y - y) + nrm[i * 3 + 2] * (P.z - z) < 0) continue;
        cand.push(i);
      }
    }
    cand.sort((p, q) => hash(p) - hash(q));
    // well-spread nodes (minimum separation), a few dozen at most
    const minSep2 = (R * 0.13) ** 2, nodes = [];
    for (const i of cand) {
      if (nodes.length >= 110) break;
      const x = pos[i * 3], y = pos[i * 3 + 1], z = pos[i * 3 + 2];
      if (nodes.every((j) => (pos[j * 3] - x) ** 2 + (pos[j * 3 + 1] - y) ** 2 + (pos[j * 3 + 2] - z) ** 2 >= minSep2)) nodes.push(i);
    }
    const V = (i) => new THREE.Vector3(pos[i * 3], pos[i * 3 + 1], pos[i * 3 + 2]);
    const N = (i) => new THREE.Vector3(-nrm[i * 3], -nrm[i * 3 + 1], nrm[i * 3 + 2]).normalize();
    const nodeV = nodes.map(V);
    // "focused" = the handful of nodes nearest the focus point; only their curves are brighter and carry beads
    const nearC = nodeV.map((v, k) => [v.distanceToSquared(C), k]).sort((p, q) => p[0] - q[0]).slice(0, 10).map((e) => e[1]);
    const focusSet = new Set(this.focus ? nearC : []);
    // join each node to at most 2 nearest neighbours within a short radius (degree capped at 3)
    const linkR2 = (R * 0.4) ** 2, deg = new Uint8Array(nodes.length), seen = new Set(), curves = [];
    for (let k = 0; k < nodes.length && curves.length < MAX_BRANCHES; k++) {
      const near = [];
      for (let m = 0; m < nodes.length; m++) if (m !== k) { const d2 = nodeV[k].distanceToSquared(nodeV[m]); if (d2 <= linkR2) near.push([d2, m]); }
      near.sort((p, q) => p[0] - q[0]);
      let made = 0;
      for (const [, m] of near) {
        if (made >= 2 || curves.length >= MAX_BRANCHES) break;
        const key = k < m ? `${k}-${m}` : `${m}-${k}`;
        if (seen.has(key) || deg[k] >= 3 || deg[m] >= 3) continue;
        seen.add(key); deg[k]++; deg[m]++; made++;
        const a = nodeV[k], b = nodeV[m], dist = a.distanceTo(b);
        const n = N(nodes[k]).add(N(nodes[m])).normalize();
        // quadratic Bezier: control = midpoint + perpendicular * 0.08 * distance (Hindsight constellation style)
        const perp = new THREE.Vector3().subVectors(b, a).cross(n).normalize().multiplyScalar((curves.length % 2 ? 1 : -1) * 0.08 * dist);
        const c = a.clone().add(b).multiplyScalar(0.5).add(perp).addScaledVector(n, 0.04 * dist);
        const focused = focusSet.has(k) || focusSet.has(m);
        curves.push({ a, b, c, focused, w: focused ? 0.5 : 0.07 + 0.1 * hash(nodes[k] + nodes[m]) });
      }
    }
    // tessellate into one LineSegments buffer
    const g = B.lines.geometry, gp = g.attributes.position, gt = g.attributes.aT, gw = g.attributes.aW;
    let v = 0;
    const q = (c, u) => { const w = 1 - u; return [w * w * c.a.x + 2 * w * u * c.c.x + u * u * c.b.x, w * w * c.a.y + 2 * w * u * c.c.y + u * u * c.b.y, w * w * c.a.z + 2 * w * u * c.c.z + u * u * c.b.z]; };
    for (const c of curves) {
      for (let s = 0; s < BRANCH_SEGMENTS; s++) {
        for (const u of [s / BRANCH_SEGMENTS, (s + 1) / BRANCH_SEGMENTS]) {
          const [x, y, z] = q(c, u);
          gp.setXYZ(v, x, y, z); gt.setX(v, u); gw.setX(v, c.w); v++;
        }
      }
    }
    gp.needsUpdate = true; gt.needsUpdate = true; gw.needsUpdate = true;
    g.setDrawRange(0, v);
    B.curves = curves;
    B.nodeCount = nodes.length;
  }

  branchState() {
    const B = this.branches;
    return { curves: B.curves.length, drawn: B.lines.visible ? B.curves.length : 0, focusedCurves: B.curves.filter((c) => c.focused).length, beads: B.beads.visible ? B.beads.geometry.drawRange.count : 0, alpha: +B.alpha.toFixed(3), nodes: B.nodeCount || 0, builds: B.builds, visualOnly: true };
  }
}
