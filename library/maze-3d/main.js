// maze-3d: a first-person walk through endless procedurally generated mazes.
// Watch-only. The camera follows the solved path from a dead end to a glowing
// portal, then a fresh maze (in the next colour theme) is built and it walks on.
import vn from '/sdk/vibenight.js';
import * as THREE from '/vendor/three.module.min.js';
import { themeTextures, glowTexture } from './textures.js';

// ---- tuning -----------------------------------------------------------------
const COLS = 11, ROWS = 11;      // maze size in cells
const CELL = 3;                  // cell size (world units)
const WALL_H = 3;                // floor to ceiling
const WALL_T = 0.3;              // wall thickness
const POST_W = 0.5;              // pillars at every wall corner
const EYE = 1.4;                 // camera height
const SPEED = 3.0;               // units per second along the path
const LOOK_AHEAD = 1.7;          // where the camera aims, further along the path
const TARGET_STEPS = 22;         // aim for exits about this many cells from the start
const EXTRA_LOOPS = 6;           // walls knocked out after carving, for a few junctions
const FADE_OUT = 0.55, FADE_IN = 0.9;

// ---- colour themes (one per maze, in turn) ------------------------------------
// h/s/l triples are jittered per brick or tile; hex numbers are light colours.
const THEMES = [
  { // warm terracotta brick, cream tiles, torchlight
    brick: [16, 42, 42], mortar: '#cdb999', stainRgb: '60,30,10',
    tileA: [36, 38, 80], tileB: [32, 32, 72], inlay: [190, 55, 32], grout: '#3a2a1e',
    beam: [24, 40, 24], panel: [30, 30, 54], pillar: [38, 26, 64],
    fog: 0x22130a, sky: 0xffd9a8, ground: 0x8a5a3a, lamp: 0xffbf73,
    portal: 0x5ff7ff, accents: [0x52e0ff, 0xffd34d, 0xff5fa2],
  },
  { // mossy grey-green stone, slate floor, brass inlays
    brick: [135, 7, 34], mortar: '#262e29', stainRgb: '40,90,30',
    tileA: [195, 12, 40], tileB: [200, 10, 32], inlay: [44, 62, 50], grout: '#121816',
    beam: [160, 14, 22], panel: [150, 12, 44], pillar: [130, 10, 48],
    fog: 0x0a1a14, sky: 0xd0e8dc, ground: 0x4a6050, lamp: 0xfff0c8,
    portal: 0xff9a3c, accents: [0xa6ff4d, 0x4dffd2, 0xffe14d],
  },
  { // indigo night palace, black and white marble, gold
    brick: [252, 30, 30], mortar: '#16122c', stainRgb: '120,60,200',
    tileA: [240, 8, 86], tileB: [252, 18, 16], inlay: [44, 80, 54], grout: '#0b0a14',
    beam: [255, 28, 20], panel: [250, 30, 40], pillar: [44, 34, 62],
    fog: 0x110b2e, sky: 0xb8b0ff, ground: 0x4a3f80, lamp: 0xe6deff,
    portal: 0xff5ce1, accents: [0xff5ce1, 0x5cc8ff, 0xfff05c],
  },
  { // pale glacier ice, frosted tiles, deep blue
    brick: [206, 34, 56], mortar: '#c4d4e4', stainRgb: '40,90,160',
    tileA: [200, 20, 70], tileB: [206, 24, 60], inlay: [214, 62, 38], grout: '#2a3a4c',
    beam: [212, 24, 24], panel: [204, 26, 52], pillar: [198, 14, 66],
    fog: 0x12223a, sky: 0xdff0ff, ground: 0x6a8098, lamp: 0xffffff,
    portal: 0xffb347, accents: [0xff7aa8, 0x7affc6, 0xffd166],
  },
];

// ---- renderer, scene, camera --------------------------------------------------
document.documentElement.style.background = '#000';
Object.assign(document.body.style, { margin: '0', overflow: 'hidden', background: '#000' });

const renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: 'high-performance' });
renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 1.5));
renderer.setSize(innerWidth, innerHeight);
renderer.outputColorSpace = THREE.SRGBColorSpace;
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 1.15;
Object.assign(renderer.domElement.style, { position: 'fixed', inset: '0', display: 'block' });
document.body.appendChild(renderer.domElement);

const fadeEl = document.createElement('div');
Object.assign(fadeEl.style, { position: 'fixed', inset: '0', background: '#000', opacity: '0', pointerEvents: 'none' });
document.body.appendChild(fadeEl);

const scene = new THREE.Scene();
scene.fog = new THREE.Fog(0x000000, 1.5, 17);
scene.background = new THREE.Color(0x000000);

const camera = new THREE.PerspectiveCamera(66, innerWidth / innerHeight, 0.05, 80);
camera.rotation.order = 'YXZ';

window.addEventListener('resize', () => {
  renderer.setSize(innerWidth, innerHeight);
  camera.aspect = innerWidth / innerHeight;
  camera.updateProjectionMatrix();
});

const hemi = new THREE.HemisphereLight(0xffffff, 0x222222, 0.4);
scene.add(hemi);
const lamp = new THREE.PointLight(0xffffff, 6, 0, 1.2);   // the walker's lantern
scene.add(lamp);
const portalLight = new THREE.PointLight(0xffffff, 10, 5.5, 1.6);   // short range: lights don't stop at walls
scene.add(portalLight);

// ---- materials and textures ---------------------------------------------------
const rand = vn.rng(Date.now());
const anisotropy = Math.min(8, renderer.capabilities.getMaxAnisotropy());
const repeats = {
  wall: [(CELL - POST_W) / 1.5, WALL_H / 1.5],   // one brick tile per 1.5 units
  floor: [COLS * 2, ROWS * 2],                     // 4 tiles across each cell
  ceiling: [COLS, ROWS],                           // one coffer per cell
  pillar: [1, 1],
};
const texCache = new Map();
const texturesFor = i => {
  if (!texCache.has(i)) texCache.set(i, themeTextures(THEMES[i], rand, repeats, anisotropy));
  return texCache.get(i);
};

const wallMat = new THREE.MeshStandardMaterial({ roughness: 0.92, metalness: 0, bumpScale: 1.6 });
const pillarMat = new THREE.MeshStandardMaterial({ roughness: 0.85, metalness: 0, bumpScale: 1.6 });
const floorMat = new THREE.MeshStandardMaterial({ roughness: 0.42, metalness: 0.05, bumpScale: 0.9 });
// the ceiling glows faintly from its own texture, so it never reads as a black void
const ceilMat = new THREE.MeshStandardMaterial({ roughness: 0.9, metalness: 0, bumpScale: 1.4, emissive: 0xffffff, emissiveIntensity: 0.18 });

// ---- static geometry: walls and pillars (instanced), floor, ceiling ------------
const maxWalls = COLS * (ROWS + 1) + (COLS + 1) * ROWS;
const walls = new THREE.InstancedMesh(new THREE.BoxGeometry(CELL - POST_W, WALL_H, WALL_T), wallMat, maxWalls);
const pillars = new THREE.InstancedMesh(new THREE.BoxGeometry(POST_W, WALL_H, POST_W), pillarMat, (COLS + 1) * (ROWS + 1));
walls.frustumCulled = pillars.frustumCulled = false;
scene.add(walls, pillars);

const floorMesh = new THREE.Mesh(new THREE.PlaneGeometry(COLS * CELL, ROWS * CELL), floorMat);
floorMesh.rotation.x = -Math.PI / 2;
const ceilMesh = new THREE.Mesh(new THREE.PlaneGeometry(COLS * CELL, ROWS * CELL), ceilMat);
ceilMesh.rotation.x = Math.PI / 2;
ceilMesh.position.y = WALL_H;
scene.add(floorMesh, ceilMesh);

// cell (i, j) centre, and grid-line positions
const cx = i => (i - (COLS - 1) / 2) * CELL;
const cz = j => (j - (ROWS - 1) / 2) * CELL;
const lineX = k => (k - COLS / 2) * CELL;
const lineZ = k => (k - ROWS / 2) * CELL;

// pillars never move: one at every grid corner (in a perfect maze each corner touches a wall)
{
  const m = new THREE.Matrix4();
  let n = 0;
  for (let k = 0; k <= COLS; k++) {
    for (let l = 0; l <= ROWS; l++) pillars.setMatrixAt(n++, m.makeTranslation(lineX(k), WALL_H / 2, lineZ(l)));
  }
  pillars.instanceMatrix.needsUpdate = true;
}

// ---- the exit portal ------------------------------------------------------------
const glow = glowTexture();
const portal = new THREE.Group();
const ringMat = new THREE.MeshStandardMaterial({ color: 0x111111, emissive: 0xffffff, emissiveIntensity: 2.2, roughness: 0.3, metalness: 0.6 });
const ring = new THREE.Mesh(new THREE.TorusGeometry(0.78, 0.06, 16, 72), ringMat);
const ring2 = new THREE.Mesh(new THREE.TorusGeometry(0.62, 0.025, 8, 60), ringMat);
const portalGlow = new THREE.Sprite(new THREE.SpriteMaterial({ map: glow, color: 0xffffff, blending: THREE.AdditiveBlending, depthWrite: false, transparent: true }));
portalGlow.scale.set(2.6, 2.6, 1);
const portalCore = new THREE.Sprite(new THREE.SpriteMaterial({ map: glow, color: 0xffffff, blending: THREE.AdditiveBlending, depthWrite: false, transparent: true, opacity: 0.6 }));
portalCore.scale.set(1.2, 1.2, 1);
portal.add(ring, ring2, portalGlow, portalCore);
scene.add(portal);

// ---- floating curios at junctions -------------------------------------------------
function stellaGeometry() {
  // two interlocking tetrahedra, merged into one geometry
  const a = new THREE.TetrahedronGeometry(0.3);   // polyhedra are already non-indexed
  const b = a.clone().rotateY(Math.PI / 2).rotateX(Math.PI);
  const pos = new Float32Array([...a.attributes.position.array, ...b.attributes.position.array]);
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  g.computeVertexNormals();
  return g;
}
const SHAPES = [
  new THREE.OctahedronGeometry(0.26).scale(1, 1.7, 1),
  new THREE.IcosahedronGeometry(0.24),
  new THREE.TorusKnotGeometry(0.16, 0.05, 80, 10, 2, 3),
  stellaGeometry(),
  new THREE.DodecahedronGeometry(0.22),
];
const SHAPE_EDGES = SHAPES.map(g => new THREE.EdgesGeometry(g, 20));
const accentMats = [0, 1, 2].map(() => new THREE.MeshStandardMaterial({ color: 0x222222, emissive: 0xffffff, emissiveIntensity: 0.7, roughness: 0.25, metalness: 0.5, flatShading: true }));
const edgeMats = [0, 1, 2].map(() => new THREE.LineBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.85 }));
const haloMats = [0, 1, 2].map(() => new THREE.SpriteMaterial({ map: glow, color: 0xffffff, blending: THREE.AdditiveBlending, depthWrite: false, transparent: true, opacity: 0.45 }));
const curioGroup = new THREE.Group();
scene.add(curioGroup);
let curios = [];

// ---- drifting motes in the lantern light ---------------------------------------
const MOTES = 260, MOTE_BOX = 7;
const moteGeo = new THREE.BufferGeometry();
const moteBase = new Float32Array(MOTES * 3), motePos = new Float32Array(MOTES * 3);
for (let i = 0; i < MOTES; i++) {
  moteBase[i * 3] = (rand() - 0.5) * MOTE_BOX * 2;
  moteBase[i * 3 + 1] = rand() * WALL_H;
  moteBase[i * 3 + 2] = (rand() - 0.5) * MOTE_BOX * 2;
}
moteGeo.setAttribute('position', new THREE.BufferAttribute(motePos, 3));
const moteMat = new THREE.PointsMaterial({ map: glow, size: 0.05, color: 0xffffff, transparent: true, opacity: 0.55, depthWrite: false, blending: THREE.AdditiveBlending });
const motes = new THREE.Points(moteGeo, moteMat);
motes.frustumCulled = false;
scene.add(motes);

// ---- maze generation --------------------------------------------------------------
const N = 1, E = 2, S = 4, W = 8;
const DIRS = [[0, -1, N, S], [1, 0, E, W], [0, 1, S, N], [-1, 0, W, E]];
const bits = v => (v & 1) + (v >> 1 & 1) + (v >> 2 & 1) + (v >> 3 & 1);

// Recursive backtracker (iterative), then a few extra openings for loops.
function carve() {
  const open = new Uint8Array(COLS * ROWS);
  const seen = new Uint8Array(COLS * ROWS);
  const start = (rand() * COLS | 0) + (rand() * ROWS | 0) * COLS;
  const stack = [start];
  seen[start] = 1;
  while (stack.length) {
    const c = stack[stack.length - 1], x = c % COLS, y = c / COLS | 0;
    const options = [];
    for (const [dx, dy, b, ob] of DIRS) {
      const nx = x + dx, ny = y + dy;
      if (nx >= 0 && ny >= 0 && nx < COLS && ny < ROWS && !seen[nx + ny * COLS]) options.push([nx + ny * COLS, b, ob]);
    }
    if (!options.length) { stack.pop(); continue; }
    const [n, b, ob] = options[rand() * options.length | 0];
    open[c] |= b; open[n] |= ob; seen[n] = 1;
    stack.push(n);
  }
  for (let k = 0, tries = 0; k < EXTRA_LOOPS && tries < 200; tries++) {
    const x = 1 + (rand() * (COLS - 2) | 0), y = 1 + (rand() * (ROWS - 2) | 0), c = x + y * COLS;
    const [dx, dy, b, ob] = DIRS[rand() * 4 | 0];
    const n = (x + dx) + (y + dy) * COLS;
    if (open[c] & b) continue;
    open[c] |= b; open[n] |= ob; k++;
  }
  return open;
}

function bfs(open, from) {
  const dist = new Int32Array(COLS * ROWS).fill(-1), prev = new Int32Array(COLS * ROWS).fill(-1);
  const q = [from];
  dist[from] = 0;
  for (let h = 0; h < q.length; h++) {
    const c = q[h], x = c % COLS, y = c / COLS | 0;
    for (const [dx, dy, b] of DIRS) {
      if (!(open[c] & b)) continue;
      const n = (x + dx) + (y + dy) * COLS;
      if (dist[n] < 0) { dist[n] = dist[c] + 1; prev[n] = c; q.push(n); }
    }
  }
  return { dist, prev };
}

// ---- the walk: a polyline through cell centres with rounded corners -----------
function buildPath(cells) {
  const pts = cells.map(c => new THREE.Vector2(cx(c % COLS), cz(c / COLS | 0)));
  const out = [pts[0].clone()];
  const r = CELL / 2;
  for (let i = 1; i < pts.length - 1; i++) {
    const d1 = pts[i].clone().sub(pts[i - 1]).normalize();
    const d2 = pts[i + 1].clone().sub(pts[i]).normalize();
    if (d1.dot(d2) > 0.99) { out.push(pts[i].clone()); continue; }
    const p0 = pts[i].clone().addScaledVector(d1, -r), p2 = pts[i].clone().addScaledVector(d2, r);
    for (let k = 0; k <= 12; k++) {
      const t = k / 12, u = 1 - t;
      out.push(new THREE.Vector2(
        u * u * p0.x + 2 * u * t * pts[i].x + t * t * p2.x,
        u * u * p0.y + 2 * u * t * pts[i].y + t * t * p2.y,
      ));
    }
  }
  const last = pts[pts.length - 1];
  const dEnd = last.clone().sub(pts[pts.length - 2]).normalize();
  out.push(last.clone());
  const cum = [0];
  for (let i = 1; i < out.length; i++) cum.push(cum[i - 1] + out[i].distanceTo(out[i - 1]));
  return { pts: out, cum, len: cum[cum.length - 1], dEnd, exit: last.clone() };
}

// Position at arc length s (extrapolated straight on past either end).
function sampleAt(path, s, out) {
  const { pts, cum, len } = path;
  if (s <= 0) {
    const d = pts[1].clone().sub(pts[0]).normalize();
    return out.copy(pts[0]).addScaledVector(d, s);
  }
  if (s >= len) return out.copy(pts[pts.length - 1]).addScaledVector(path.dEnd, s - len);
  let lo = 0, hi = cum.length - 1;
  while (hi - lo > 1) {
    const mid = (lo + hi) >> 1;
    if (cum[mid] <= s) lo = mid; else hi = mid;
  }
  const t = (s - cum[lo]) / (cum[hi] - cum[lo] || 1);
  return out.copy(pts[lo]).lerp(pts[hi], t);
}

// ---- building a maze ----------------------------------------------------------------
let theme = rand() * THEMES.length | 0;   // the theme for the next maze built
let path = null;
let fadeColor = '#fff';   // the current maze's portal colour, for the fade into the next

function applyTheme(i) {
  const th = THEMES[i], tx = texturesFor(i);
  wallMat.map = tx.wall.map; wallMat.bumpMap = tx.wall.bump;
  pillarMat.map = tx.pillar.map; pillarMat.bumpMap = tx.pillar.bump;
  floorMat.map = tx.floor.map; floorMat.bumpMap = tx.floor.bump;
  ceilMat.map = ceilMat.emissiveMap = tx.ceiling.map; ceilMat.bumpMap = tx.ceiling.bump;
  for (const m of [wallMat, pillarMat, floorMat, ceilMat]) m.needsUpdate = true;
  scene.fog.color.set(th.fog);
  scene.background.set(th.fog);
  hemi.color.set(th.sky);
  hemi.groundColor.set(th.ground);
  lamp.color.set(th.lamp);
  portalLight.color.set(th.portal);
  ringMat.emissive.set(th.portal);
  portalGlow.material.color.set(th.portal);
  moteMat.color.set(th.lamp);
  th.accents.forEach((c, k) => {
    accentMats[k].emissive.set(c);
    edgeMats[k].color.set(c);
    haloMats[k].color.set(c);
  });
  fadeColor = new THREE.Color(th.portal).lerp(new THREE.Color(0xffffff), 0.35).getStyle();
}

function newMaze() {
  const open = carve();

  // walls on the grid lines that aren't open
  const m = new THREE.Matrix4(), rotY = new THREE.Matrix4().makeRotationY(Math.PI / 2);
  let n = 0;
  for (let y = 0; y <= ROWS; y++) {
    for (let x = 0; x < COLS; x++) {
      if (y > 0 && y < ROWS && (open[x + y * COLS] & N)) continue;
      walls.setMatrixAt(n++, m.makeTranslation(cx(x), WALL_H / 2, lineZ(y)));
    }
  }
  for (let x = 0; x <= COLS; x++) {
    for (let y = 0; y < ROWS; y++) {
      if (x > 0 && x < COLS && (open[x + y * COLS] & W)) continue;
      walls.setMatrixAt(n++, m.makeTranslation(lineX(x), WALL_H / 2, cz(y)).multiply(rotY));
    }
  }
  walls.count = n;
  walls.instanceMatrix.needsUpdate = true;

  // start in a dead end; exit at another dead end about TARGET_STEPS away
  // (the extra loops could in theory remove dead ends, so fall back to any cell)
  const all = [...open.keys()];
  const deadEnds = all.filter(c => bits(open[c]) === 1);
  const start = (deadEnds.length ? deadEnds : all)[rand() * (deadEnds.length || all.length) | 0];
  const { dist, prev } = bfs(open, start);
  let candidates = deadEnds.filter(c => c !== start);
  if (!candidates.length) candidates = all.filter(c => c !== start);
  const ranked = candidates
    .map(c => ({ c, score: Math.abs(dist[c] - TARGET_STEPS) + rand() * 3 }))
    .sort((a, b) => a.score - b.score);
  const exit = ranked[0].c;
  const cells = [];
  for (let c = exit; c >= 0; c = prev[c]) cells.push(c);
  cells.reverse();
  path = buildPath(cells);

  portal.position.set(path.exit.x, EYE, path.exit.y);
  portal.rotation.y = Math.atan2(path.dEnd.x, path.dEnd.y);
  portalLight.position.set(path.exit.x - path.dEnd.x * 0.6, EYE + 0.3, path.exit.y - path.dEnd.y * 0.6);

  // curios hover at junctions (not in the start or exit cell)
  curioGroup.clear();
  curios = [];
  for (let c = 0; c < COLS * ROWS; c++) {
    if (bits(open[c]) < 3 || c === start || c === exit) continue;
    const k = rand() * 3 | 0, shape = rand() * SHAPES.length | 0;
    const obj = new THREE.Group();
    obj.add(new THREE.Mesh(SHAPES[shape], accentMats[k]));
    const edges = new THREE.LineSegments(SHAPE_EDGES[shape], edgeMats[k]);
    edges.scale.setScalar(1.12);
    obj.add(edges);
    const halo = new THREE.Sprite(haloMats[k]);
    halo.scale.set(1.3, 1.3, 1);
    obj.add(halo);
    const x = cx(c % COLS), z = cz(c / COLS | 0);
    obj.position.set(x, 2.15, z);
    curioGroup.add(obj);
    curios.push({ obj, x, z, phase: rand() * Math.PI * 2, spin: 0.6 + rand() * 0.8, taken: -1 });
  }

  applyTheme(theme);
  theme = (theme + 1) % THEMES.length;
}

// ---- running it ----------------------------------------------------------------------
const pos = new THREE.Vector2(), ahead = new THREE.Vector2();
let s = 0, yaw = 0, mode = 'walk', fade = 0, ending = false;
const angleWrap = a => Math.atan2(Math.sin(a), Math.cos(a));
const CHIME = [523.25, 587.33, 659.25, 783.99, 880, 1046.5];

function placeCamera(dt, t, snap) {
  sampleAt(path, s, pos);
  sampleAt(path, s + LOOK_AHEAD, ahead);
  const target = Math.atan2(-(ahead.x - pos.x), -(ahead.y - pos.y));
  yaw = snap ? target : yaw + angleWrap(target - yaw) * (1 - Math.exp(-dt * 5));
  camera.position.set(pos.x, EYE + Math.sin(s * 2.1) * 0.03, pos.y);
  camera.rotation.set(-0.03 + Math.sin(t * 0.37) * 0.015, yaw + Math.sin(t * 0.23) * 0.02, Math.sin(s * 1.05) * 0.006);
  lamp.position.set(pos.x, EYE + 0.35, pos.y);
}

function step(dt, t) {
  // walk; once past the portal stop a little short of the wall behind it
  s = Math.min(s + SPEED * dt, path.len + CELL / 2 - WALL_T - 0.4);
  placeCamera(dt, t, false);

  if (mode === 'walk' && s > path.len - 0.4) {
    mode = 'out';
    fadeEl.style.background = fadeColor;   // kept through the fade back in, so the colour never jumps
  }
  if (mode === 'out') {
    fade = Math.min(1, fade + dt / FADE_OUT);
    if (fade >= 1) {
      newMaze();
      s = 0;
      placeCamera(dt, t, true);
      mode = 'walk';
    }
  } else if (!ending) {
    fade = Math.max(0, fade - dt / FADE_IN);
  }
  if (ending) {
    fadeEl.style.background = '#000';
    fade = Math.min(1, fade + dt / 0.9);
  }
  fadeEl.style.opacity = fade.toFixed(3);

  // portal shimmer
  ring.rotation.z = t * 0.6;
  ring2.rotation.z = -t * 1.1;
  ring2.rotation.x = Math.sin(t * 0.7) * 0.5;
  const pulse = 1 + Math.sin(t * 3) * 0.08;
  portalGlow.scale.set(2.6 * pulse, 2.6 * pulse, 1);
  portalLight.intensity = 10 * pulse;

  // curios bob and spin; the walker passing beneath sends them spinning up
  for (const cu of curios) {
    const o = cu.obj;
    if (cu.taken < 0 && Math.hypot(cu.x - pos.x, cu.z - pos.y) < 1.9) {
      cu.taken = t;
      if (!ending) vn.tone(CHIME[rand() * CHIME.length | 0], 0.6, { type: 'sine', gain: 0.035 });
    }
    const k = cu.taken < 0 ? 0 : Math.min(1, (t - cu.taken) / 0.7);
    o.visible = k < 1;
    o.position.y = 2.15 + Math.sin(t * 1.3 + cu.phase) * 0.12 + k * k * 0.9;
    o.rotation.y = t * cu.spin * (1 + k * 10) + cu.phase;
    o.rotation.x = Math.sin(t * 0.8 + cu.phase) * 0.3;
    o.scale.setScalar(1 - k * k);
  }

  // motes drift and wrap around the camera
  for (let i = 0; i < MOTES; i++) {
    const bx = moteBase[i * 3] + Math.sin(t * 0.2 + i) * 0.4;
    const bz = moteBase[i * 3 + 2] + Math.cos(t * 0.17 + i * 1.3) * 0.4;
    motePos[i * 3] = pos.x + (((bx - pos.x) % (MOTE_BOX * 2)) + MOTE_BOX * 3) % (MOTE_BOX * 2) - MOTE_BOX;
    motePos[i * 3 + 1] = (moteBase[i * 3 + 1] + t * 0.05 * (1 + (i % 5) * 0.2)) % WALL_H;
    motePos[i * 3 + 2] = pos.y + (((bz - pos.y) % (MOTE_BOX * 2)) + MOTE_BOX * 3) % (MOTE_BOX * 2) - MOTE_BOX;
  }
  moteGeo.attributes.position.needsUpdate = true;

  renderer.render(scene, camera);
}

newMaze();
placeCamera(0, 0, true);
renderer.render(scene, camera);   // compile shaders and upload textures before we're shown
vn.onEnd(() => { ending = true; });
vn.loop(step);
vn.ready();
