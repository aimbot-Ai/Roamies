// The live 3D brain on Griffin's Home screen: the same BrainEnvironment as the brain workspace (brain/brain.js, every
// point, same look, same orbit and wheel / trackpad / pinch zoom), with the opening camera pulled back so the whole brain
// sits between the wordmark and the greeting. The data ships with the app in brain-data/ (build.sh), as in the workspace.
import { BrainEnvironment, fetchWithProgress, parsePLY } from '../brain/brain.js';

const TOP = 92; // the top bar, px
const BOTTOM = 290; // greeting + shortcuts + composer, px
const status = document.getElementById('brainStatus');
const state = { ready: false, error: null, stage: 'init', vertexCount: null, renderedVertexCount: null };
let env = null;
Object.defineProperty(state, 'camera', { get: () => (env ? env.cameraState() : null), enumerable: true });
window.__homeBrain = state;

// The brain's height at launch, as a fraction of the window: what fits in the space between the bars.
const fill = () => {
  const h = Math.max(1, window.innerHeight);
  return Math.max(0.12, Math.min(0.46, (0.88 * Math.max(0, h - TOP - BOTTOM)) / h));
};

class HomeBrain extends BrainEnvironment {
  // The workspace frames the brain at half the window's height; Home moves the camera back along the same view
  // direction so the whole brain fits the space between the bars. Zoom limits stay relative to this view.
  computeHome() {
    const home = super.computeHome();
    const k = 0.5 / fill();
    const offset = home.position.clone().sub(home.target).multiplyScalar(k);
    return { ...home, position: home.target.clone().add(offset), distance: home.distance * k, k: home.k * k };
  }
}

// Centre the brain in the band between the top bar and the greeting (the camera's view offset, as the workspace uses).
function place() {
  if (!env) return;
  const h = window.innerHeight;
  const bandCentre = (TOP + (h - BOTTOM)) / 2;
  env.setBottomInset(Math.max(0, (h / 2 - bandCentre) * 2));
}

async function boot() {
  state.stage = 'download';
  const [plyBuf, attrBuf, normalBuf, meta] = await Promise.all([
    fetchWithProgress('brain-data/Brain_pc_coldhot_ed.ply', (f) => { status.textContent = `Loading neural map · ${Math.round(f * 100)}%`; }),
    fetchWithProgress('brain-data/point-attrs.bin'),
    fetchWithProgress('brain-data/point-normals.bin'),
    fetch('brain-data/regions.json').then((r) => { if (!r.ok) throw new Error(`regions.json: HTTP ${r.status}`); return r.json(); }),
  ]);
  state.stage = 'parse';
  const ply = parsePLY(plyBuf);
  state.vertexCount = ply.vertexCount;
  const attrs = new Uint8Array(attrBuf);
  const normals = new Int8Array(normalBuf);
  if (attrs.length !== ply.vertexCount * 2 || normals.length !== ply.vertexCount * 3) throw new Error('brain data does not match the point cloud');
  state.stage = 'gpu';
  env = new HomeBrain(document.getElementById('brain'), { ply, attrs, normals, meta });
  env.renderer.setClearColor(0x000000, 1); // Home is black
  const geo = env.geometry;
  state.renderedVertexCount = Math.min(geo.drawRange.count, geo.attributes.position.count);
  place();
  // Start already in place (no glide up from the centre on launch).
  env.viewShift.cur = env.viewShift.target; env.viewShift.curY = env.viewShift.targetY; env.updateViewOffset();
  window.addEventListener('resize', place);
  await new Promise((resolve) => { const f = () => (env.frames > 0 ? resolve() : requestAnimationFrame(f)); f(); });
  status.classList.add('done');
  state.stage = 'ready';
  state.ready = true;
}

boot().catch((err) => {
  console.error('[griffin] the neural map failed to load:', err);
  state.error = String(err?.message || err);
  state.stage = 'error';
  status.textContent = 'The neural map could not load.';
});
