// The firefighters. Fireboats come in under the bridge and ladder trucks along the waterfront, and every fire in the city has a
// hose that gets to it: a jet stays on one until it's out, then swings to the next. By 12:03 they're all out, and the crews leave.
import * as THREE from 'three';
import { NOISE } from './glsl.js';
import { TURB, turbulence, rngOf } from './fire.js';

const V = (...a) => new THREE.Vector3(...a), UP = V(0, 1, 0);
const clamp = x => Math.min(1, Math.max(0, x)), ease = x => { x = clamp(x); return x * x * (3 - 2 * x); }, between = (T, a, b) => ease((T - a) / (b - a)), lerp = (a, b, k) => a + (b - a) * k;

// Seconds after midnight.
const FIRST = 44, LAST = 172, HOME = 182, GONE = 226;
const BOATS = [{ x: -31, z: 1, from: [44, 3], go: 4, stop: 44, hoses: [1.3] }, { x: -17, z: 7, from: [50, 5], go: 12, stop: 50, hoses: [0.75, 1.85] }, { x: 3, z: 2, from: [46, 4], go: 24, stop: 56, hoses: [1.3] }];
const TRUCKS = [{ x: -33, from: -49, go: 9, stop: 31 }, { x: -24.5, from: -49, go: 6, stop: 30 }, { x: -14.5, from: 16, go: 7, stop: 32 }, { x: -5, from: 16, go: 11, stop: 33 }];
const ONFOOT = [-38, -29, -21, -18, -10, -1];   // pairs with a hose on the waterfront

// ---- models: colored shapes baked into one mesh ----
function model() {
  const pos = [], nor = [], paint = [];
  const me = {
    add(g, color, glow = 0) { if (g.index) g = g.toNonIndexed(); pos.push(...g.attributes.position.array); nor.push(...g.attributes.normal.array); for (let i = 0; i < g.attributes.position.count; i++) paint.push(...color, glow); return me; },
    done() { const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3)); g.setAttribute('paint', new THREE.Float32BufferAttribute(paint, 4)); return g; },
  };
  return me;
}
const box = (w, h, d, x, y, z) => new THREE.BoxGeometry(w, h, d).translate(x, y, z);
let round = 1;   // how finely round things are made: 1 for close up
const rod = (a, b, r0, r1 = r0, n = Math.round(12 * round)) => { const p = V(...a), d = V(...b).sub(p), l = d.length(); return new THREE.CylinderGeometry(r1, r0, l, n).translate(0, l / 2, 0).applyQuaternion(new THREE.Quaternion().setFromUnitVectors(UP, d.normalize())).translate(...a); };
const blob = (r, x, y, z, sx = 1, sy = 1, sz = 1) => new THREE.SphereGeometry(r, Math.round(16 * round), Math.round(12 * round)).scale(sx, sy, sz).translate(x, y, z);
const RED = [0.55, 0.035, 0.02], WHITE = [0.62, 0.59, 0.54], DARK = [0.03, 0.03, 0.035], STEEL = [0.30, 0.30, 0.32], BAND = [0.95, 0.80, 0.34], COAT = [0.13, 0.10, 0.065], LAMP = [1, 0.50, 0.17];

// One unit tall, facing -z, feet braced. The one in front has the nozzle, and the one behind carries the hose.
const NOZZLE = V(0, 0.79, -0.43);
function firefighter(front, near) {
  round = near ? 1 : 0.42;
  const m = model(), HAT = front ? [0.90, 0.55, 0.05] : [0.62, 0.05, 0.03];
  for (const [x, z] of [[-0.11, -0.13], [0.12, 0.13]]) {
    m.add(rod([x * 0.6, 0.47, 0], [x, 0.12, z], 0.082, 0.064), COAT).add(rod([x * 0.97, 0.19, z * 0.9], [x * 0.99, 0.225, z * 0.86], 0.074), BAND, 0.45);
    m.add(rod([x, 0.02, z], [x, 0.15, z], 0.066), DARK).add(box(0.115, 0.07, 0.20, x, 0.035, z - 0.04), DARK);
  }
  m.add(rod([0, 0.40, 0.01], [0, 0.63, 0], 0.168, 0.142), COAT).add(rod([0, 0.63, 0], [0, 0.80, -0.03], 0.142, 0.132), COAT).add(blob(0.14, 0, 0.79, -0.03, 1.28, 0.62, 0.92), COAT);
  m.add(rod([0, 0.425, 0.01], [0, 0.462, 0.01], 0.172), BAND, 0.5).add(rod([0, 0.60, 0], [0, 0.632, 0], 0.151), BAND, 0.5);
  m.add(rod([0, 0.50, 0.185], [0, 0.74, 0.150], 0.062), [0.62, 0.50, 0.08]).add(blob(0.062, 0, 0.74, 0.150), [0.62, 0.50, 0.08]).add(blob(0.062, 0, 0.50, 0.185), DARK);   // air tank
  for (const s of [-1, 1]) {
    const hand = front ? [s * 0.03, 0.665 + (s > 0 ? 0 : 0.045), s > 0 ? -0.24 : -0.32] : [s * 0.05, 0.56, -0.26], elbow = [s * 0.225, 0.63, -0.13];
    m.add(rod([s * 0.155, 0.785, -0.03], elbow, 0.058, 0.05), COAT).add(rod(elbow, hand, 0.052, 0.043), COAT).add(blob(0.052, ...elbow), COAT).add(blob(0.05, ...hand), DARK);
    m.add(rod(elbow.map((v, i) => lerp(v, hand[i], 0.50)), elbow.map((v, i) => lerp(v, hand[i], 0.68)), 0.054, 0.052), BAND, 0.5);
  }
  m.add(blob(0.08, 0, 0.885, -0.045), [0.20, 0.12, 0.08]).add(rod([0, 0.82, -0.03], [0, 0.87, -0.035], 0.085), DARK);
  m.add(blob(0.108, 0, 0.935, -0.045, 1, 0.92, 1.12), HAT).add(new THREE.CylinderGeometry(0.135, 0.150, 0.022, near ? 20 : 8).scale(0.95, 1, 1.32).translate(0, 0.915, -0.015), HAT).add(box(0.022, 0.05, 0.21, 0, 1.028, -0.045), HAT).add(box(0.07, 0.09, 0.02, 0, 0.985, -0.17), BAND, 0.3);
  const hose = pts => m.add(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts.map(p => V(...p))), near ? 24 : 7, 0.032, near ? 8 : 4), [0.50, 0.40, 0.22]);
  if (front) { m.add(rod([0, 0.64, -0.21], [0, 0.72, -0.33], 0.036), DARK).add(rod([0, 0.72, -0.33], NOZZLE.toArray(), 0.040, 0.024), [0.70, 0.52, 0.18]); hose([[0, 0.64, -0.21], [0.02, 0.55, -0.02], [0.13, 0.50, 0.22], [0.16, 0.50, 0.50]]); }
  else hose([[-0.05, 0.54, -0.50], [0, 0.55, -0.26], [0.16, 0.42, 0.05], [0.24, 0.05, 0.42], [0.10, 0.035, 0.75]]);
  round = 1;
  return m.done();
}

// Bow to the left (-x), on the water at y = 0. The crew works on the open deck at the back.
const DECK = 0.55;
function fireboat() {
  const m = model(), L = 5.4;
  const hull = (y0, y1, beam, color) => {
    const g = new THREE.BoxGeometry(L, y1 - y0, beam * 2, 27, 1, 1).translate(0, (y0 + y1) / 2, 0), p = g.attributes.position;
    for (let i = 0; i < p.count; i++) { const x = p.getX(i), y = p.getY(i), bow = clamp((-x - 0.6) / 2.1), high = y / DECK; p.setXYZ(i, x - bow * 0.45 * high, y + (y > 0.01 ? 0.26 * bow * bow * high : 0), p.getZ(i) * (1 - 0.97 * bow ** 2.2) * (0.86 + 0.14 * high)); }
    const flat = g.toNonIndexed(); flat.computeVertexNormals(); m.add(flat, color);
  };
  hull(-0.05, 0.38, 0.74, RED); hull(0.38, 0.45, 0.755, WHITE); hull(0.45, DECK, 0.75, RED);
  m.add(box(3.2, 0.012, 1.34, 1.05, DECK + 0.004, 0), [0.09, 0.09, 0.10]);
  m.add(box(1.5, 0.52, 1.0, -0.62, DECK + 0.26, 0), WHITE).add(box(0.95, 0.40, 0.80, -0.72, DECK + 0.72, 0), WHITE).add(box(1.1, 0.045, 0.94, -0.72, DECK + 0.94, 0), RED);
  for (let i = 0; i < 4; i++) for (const s of [-1, 1]) m.add(box(0.22, 0.17, 0.02, -1.14 + i * 0.345, DECK + 0.31, s * 0.50), LAMP, 0.8);
  for (let i = 0; i < 3; i++) for (const s of [-1, 1]) m.add(box(0.24, 0.17, 0.02, -1.02 + i * 0.30, DECK + 0.77, s * 0.40), LAMP, 1);
  m.add(box(0.02, 0.17, 0.6, -1.20, DECK + 0.77, 0), LAMP, 1);
  m.add(rod([-0.02, DECK + 0.5, 0], [0.05, DECK + 1.0, 0], 0.14, 0.12), RED).add(rod([0.035, DECK + 0.86, 0], [0.05, DECK + 0.94, 0], 0.132), WHITE);
  m.add(rod([-0.5, DECK + 0.95, 0], [-0.42, DECK + 1.85, 0], 0.028, 0.016), STEEL).add(box(0.42, 0.045, 0.06, -0.5, DECK + 1.32, 0), WHITE).add(rod([-0.46, DECK + 1.5, -0.25], [-0.46, DECK + 1.5, 0.25], 0.012), STEEL);
  for (const [x, y] of [[-0.95, DECK + 0.96], [-1.75, DECK + 0.1]]) m.add(rod([x, y, 0], [x, y + 0.16, 0], 0.06, 0.05), STEEL).add(rod([x, y + 0.15, 0.08], [x, y + 0.40, -0.34], 0.055, 0.032), RED);   // water cannons
  for (const s of [-1, 1]) { for (let x = 0.35; x < 2.65; x += 0.32) m.add(rod([x, DECK, s * 0.70], [x, DECK + 0.24, s * 0.70], 0.010, 0.010, 6), WHITE); for (const y of [0.13, 0.24]) m.add(rod([0.35, DECK + y, s * 0.70], [2.62, DECK + y, s * 0.70], 0.011, 0.011, 6), WHITE); }
  m.add(rod([1.3, DECK, 0.42], [1.3, DECK + 0.10, 0.42], 0.15), [0.50, 0.40, 0.22]).add(box(0.34, 0.20, 0.30, 2.35, DECK + 0.10, 0.3), STEEL);
  return m.done();
}
const CANNON = V(-0.95, DECK + 1.36, -0.34);

// Cab to the left (-x).
function ladderTruck() {
  const m = model(), GLASS = [0.05, 0.07, 0.10];
  m.add(box(2.0, 0.34, 0.60, 0.34, 0.42, 0), RED).add(box(0.72, 0.60, 0.62, -1.02, 0.50, 0), RED).add(box(2.74, 0.055, 0.635, 0, 0.36, 0), BAND, 0.35).add(box(2.6, 0.10, 0.50, 0, 0.22, 0), DARK);
  m.add(box(0.03, 0.24, 0.52, -1.375, 0.64, 0), GLASS).add(box(0.44, 0.20, 0.632, -1.04, 0.66, 0), GLASS).add(box(0.74, 0.04, 0.60, -1.02, 0.815, 0), WHITE);
  for (let i = 0; i < 4; i++) m.add(box(0.36, 0.17, 0.612, -0.30 + i * 0.42, 0.46, 0), [0.34, 0.03, 0.02]);
  for (const x of [-0.98, 0.55, 0.98]) for (const s of [-1, 1]) m.add(rod([x, 0.16, s * 0.20], [x, 0.16, s * 0.335], 0.16), DARK).add(rod([x, 0.16, s * 0.33], [x, 0.16, s * 0.342], 0.08), STEEL);
  for (const s of [-1, 1]) m.add(box(0.03, 0.07, 0.10, -1.39, 0.34, s * 0.22), [1, 0.92, 0.75], 3);
  return m.add(rod([0.55, 0.58, 0], [0.55, 0.72, 0], 0.24, 0.20), STEEL).done();
}
const LADDER = 6.4;
function ladder() {
  const m = model(), c = [0.55, 0.54, 0.52];
  for (const s of [-1, 1]) for (const z of [0, 0.10]) m.add(box(0.035, LADDER, 0.03, s * 0.15, LADDER / 2, z), c);
  for (let y = 0.1; y < LADDER; y += 0.19) m.add(box(0.28, 0.026, 0.026, 0, y, 0), c);
  return m.done();
}
function basket() {
  const m = model(), c = [0.60, 0.58, 0.55];
  m.add(box(0.50, 0.03, 0.44, 0, 0, 0), STEEL);
  for (const y of [0.11, 0.20]) { for (const s of [-1, 1]) m.add(box(0.50, 0.018, 0.018, 0, y, s * 0.21), c).add(box(0.018, 0.018, 0.44, s * 0.24, y, 0), c); }
  for (const x of [-0.24, 0.24]) for (const z of [-0.21, 0.21]) m.add(box(0.02, 0.20, 0.02, x, 0.10, z), c);
  return m.done();
}

// fires: [{ x, y, z, power }]. Gives each one the moment it's out. quay: where the waterfront road runs, as quay(x) → { z, y, yaw }.
export function makeCrew({ light, LIT, fires, quay, soft }) {
  const group = new THREE.Group(), r = rngOf(1849), pix = { value: 0.0008 };
  const paint = new THREE.ShaderMaterial({ uniforms: light,
    vertexShader: 'attribute vec4 paint; varying vec3 w, n, v; varying vec4 k; void main(){ k = paint; n = normalize(mat3(modelMatrix)*normal); vec4 p = modelMatrix*vec4(position,1.); w = p.xyz; v = cameraPosition-w; gl_Position = projectionMatrix*viewMatrix*p; }',
    fragmentShader: `${NOISE} ${LIT} varying vec3 w, n, v; varying vec4 k; void main(){ vec3 N = normalize(n); float rim = pow(1.-max(0., dot(N, normalize(v))), 2.4);
      vec3 c = k.rgb*(vec3(.085,.095,.12)*(1.+.6*N.y) + lit(w, N)*1.9 + k.a*(.35+min(1.,fireK)*.35)) + rim*vec3(1.,.48,.16)*fireK*.16 + rim*burst*.5; gl_FragColor = vec4(c, 1.); }` });
  const put = g => { const m = new THREE.Mesh(g, paint); m.frustumCulled = false; group.add(m); return m; };

  // ---- who stands where ----
  const shapes = { front: firefighter(true, true), back: firefighter(false, true), farFront: firefighter(true), farBack: firefighter(false), boat: fireboat(), truck: ladderTruck(), ladder: ladder(), basket: basket() };
  const beacons = [], jets = [], people = [];
  const person = (shape, size, place) => { const p = { mesh: put(shape), size, place, lean: r() * 9, yaw: 0, tip: V() }; people.push(p); return p; };
  const jet = (on, from, who, wide = 1) => { const j = { on, from, who, wide, x: 0, todo: [] }; jets.push(j); return j; };

  for (const b of BOATS) {
    b.mesh = put(shapes.boat); b.pos = V();
    b.where = T => { const k = between(T, b.go, b.stop), out = between(T, HOME + 2, GONE + 8); return [lerp(lerp(b.from[0], b.x, k), -95, out * out), lerp(b.from[1], b.z, k)]; };
    const near = b.hoses.length > 1;   // the one the camera joins
    for (const x of b.hoses) {
      const p = person(near ? shapes.front : shapes.farFront, 0.62, () => V(b.pos.x + x, b.pos.y + DECK, b.pos.z - 0.36));
      person(near ? shapes.back : shapes.farBack, 0.60, () => V(b.pos.x + x + 0.12, b.pos.y + DECK, b.pos.z + 0.06)).follows = p;
      jet(b.stop + 3 + 4 * r(), () => p.tip, p).x = b.x + x;
    }
    jet(b.stop - 1 + 2 * r(), () => V().copy(b.pos).add(CANNON), null, 1.7).x = b.x - 1;
    b.lights = [[-0.42, DECK + 1.9, 0, 1, 0.10, 0.04, 9], [-1.15, DECK + 1.02, 0.4, 1, 0.08, 0.03, 7], [-0.25, DECK + 1.02, 0.4, 0.75, 0.85, 1, 6], [2.6, DECK + 0.3, 0.6, 1, 0.08, 0.03, 5]];
    beacons.push(b);
  }
  for (const k of TRUCKS) {
    k.mesh = put(shapes.truck); k.rungs = put(shapes.ladder); k.basket = put(shapes.basket); k.pos = V(); k.tip = V(); k.way = Math.sign(k.x - k.from);
    k.where = T => lerp(lerp(k.from, k.x, between(T, k.go, k.stop)), k.from, between(T, HOME + 4, GONE) ** 1.3);
    const p = person(shapes.front, 0.44, () => V(k.tip.x, k.tip.y + 0.02, k.tip.z));
    jet(k.stop + 10 + 2 * r(), () => p.tip, p, 1.25).x = k.x;
    k.lights = [[-1.02, 0.90, -0.2, 1, 0.08, 0.03, 7], [-1.02, 0.90, 0.2, 0.75, 0.85, 1, 6], [1.32, 0.64, 0, 1, 0.08, 0.03, 5]];
    beacons.push(k);
  }
  for (const x of ONFOOT) {
    const near = TRUCKS.reduce((a, b) => (Math.abs(a.x - x) < Math.abs(b.x - x) ? a : b)), q = quay(x), h = quay(near.x);
    const walk = (dx, dz, late) => (T => { const k = between(T, near.stop + late, near.stop + 8 + late) * (1 - between(T, HOME - 6, HOME + 3)), at = quay(lerp(near.x, x, k) + dx); return V(lerp(near.x, x, k) + dx, at.y, at.z + 0.55 + dz); });
    const p = person(shapes.farFront, 0.44, walk(0, 0.08, 0)); p.from = near.stop; p.to = HOME + 3;
    const b = person(shapes.farBack, 0.43, walk(0.10, -0.24, 0.6)); b.follows = p; b.from = near.stop; b.to = HOME + 3;
    jet(near.stop + 10 + 3 * r(), () => p.tip, p, 0.9).x = x;
  }

  // ---- which hose puts out which fire, and when ----
  jets.sort((a, b) => a.x - b.x);
  const byX = [...fires].sort((a, b) => a.x - b.x);
  byX.forEach((f, i) => jets[Math.floor(i * jets.length / byX.length)].todo.push(f));
  for (const j of jets) {
    for (const f of j.todo) f.turn = -0.5 * f.z + 0.12 * f.power + 9 * r();   // mostly the near ones first, and the big ones last
    j.todo.sort((a, b) => a.turn - b.turn);
    const from = Math.max(FIRST, j.on + 5), to = LAST - 12 * r() ** 2;
    j.todo.forEach((f, i) => { f.out = lerp(from, to, ((i + 1) / j.todo.length) ** 0.62); });
    j.off = to + 2.5;
  }
  const power = fires.reduce((s, f) => s + f.power, 0);
  const aimAt = (j, T, out) => {   // it swings from each fire to the next
    let i = j.todo.findIndex(f => f.out > T); if (i < 0) i = j.todo.length - 1;
    const f = j.todo[i], e = j.todo[Math.max(0, i - 1)], k = i ? ease((T - e.out) / 1.8) : 1;
    return out.set(lerp(e.x, f.x, k) + 0.25 * Math.sin(T * 1.9 + j.x), lerp(e.y, f.y, k) + 0.3, lerp(e.z, f.z, k) + 0.15 * Math.sin(T * 2.7 + j.x));
  };

  // ---- water: each jet is a ribbon along its arc, in a wider one of mist ----
  const strip = new THREE.PlaneGeometry(1, 1, 1, 36), N = jets.length * 2, wg = new THREE.InstancedBufferGeometry();
  wg.setAttribute('position', strip.attributes.position); wg.setIndex(strip.index); wg.instanceCount = N;
  const A = new THREE.InstancedBufferAttribute(new Float32Array(N * 4), 4), B = new THREE.InstancedBufferAttribute(new Float32Array(N * 4), 4), K = new THREE.InstancedBufferAttribute(new Float32Array(N * 3), 3);
  A.setUsage(THREE.DynamicDrawUsage); B.setUsage(THREE.DynamicDrawUsage); wg.setAttribute('a', A); wg.setAttribute('b', B); wg.setAttribute('kind', K);
  jets.forEach((j, i) => { K.setXYZ(i * 2, 1, i * 1.7, j.wide); K.setXYZ(i * 2 + 1, 0, i * 1.7, j.wide); });
  const wet = { ...light, turb: { value: turbulence() }, pix };
  const water = new THREE.Mesh(wg, new THREE.ShaderMaterial({ transparent: true, depthWrite: false, side: THREE.DoubleSide, uniforms: wet,
    vertexShader: `attribute vec4 a, b; attribute vec3 kind; uniform float t, pix; varying vec2 q; varying vec3 w; varying float len, id, mist, thin;
      vec3 arc(float k, float H){ return mix(a.xyz, b.xyz, k) + vec3(0., H*4.*k*(1.-k), 0.); }
      void main(){ mist = kind.x; id = kind.y; len = distance(a.xyz, b.xyz); float H = .7+.15*len, s = mix(b.w, a.w, position.y+.5); q = vec2(position.x*2., s);
        vec3 p = arc(s, H); p.x += sin(t*2.1-s*5.+id)*.22*s*s; w = p; vec3 v = (modelViewMatrix*vec4(p,1.)).xyz, d = (modelViewMatrix*vec4(arc(s+.01,H)-arc(s-.01,H),0.)).xyz, side = normalize(cross(d, v));
        float wide = (mist > .5 ? .10+1.9*s*s+.5*s : .030+.10*s+.50*s*s)*kind.z, least = -v.z*pix*2.2; thin = min(1., wide/least); wide = max(wide, least);
        gl_Position = a.w > b.w ? projectionMatrix*vec4(v + side*position.x*wide, 1.) : vec4(2.,2.,2.,1.); }`,
    fragmentShader: `${TURB} ${LIT} varying vec2 q; varying vec3 w; varying float len, id, mist, thin; void main(){ float s = q.y, L = s*len, e = 1.-abs(q.x);
      float n = tur(vec2(q.x*.45+id*3.1, L*.34-t*3.4)), m = tur(vec2(q.x*1.5+id*5.3, L*1.15-t*9.)), a;
      if (mist > .5) a = smoothstep(0.,.9,e)*smoothstep(.30,.75,n*.6+m*.45)*(.10+.34*s)*smoothstep(0.,.12,s);
      else a = smoothstep(0.,.5,e)*mix(1., smoothstep(.28,.62,n*.5+m*.55), smoothstep(.12,.8,s))*(.95-.25*s);
      vec3 c = vec3(.30,.36,.44)*(.55+.9*m) + lit(w, vec3(0.,1.,0.))*(.35+.5*m) + burst*.5; gl_FragColor = vec4(c, clamp(a, 0., 1.)*mix(.55, 1., thin)*smoothstep(1.,.93,s)); }` }));
  water.frustumCulled = false; water.renderOrder = 4; group.add(water);

  // ---- steam, where the water meets the fire ----
  const ga = [], gb = [];
  fires.forEach((f, i) => { if (i % (soft ? 4 : 2)) return; ga.push(f.x + r() - 0.5, f.y - 0.2, f.z + 0.6, f.out); gb.push(3.2 + 3.4 * r(), 6 + 6.5 * r(), r() * 60, 0.45 + 0.4 * r()); });
  const sg = new THREE.InstancedBufferGeometry(); sg.setAttribute('position', new THREE.Float32BufferAttribute([-0.5, 0, 0, 0.5, 0, 0, 0.5, 1, 0, -0.5, 1, 0], 3)); sg.setIndex([0, 1, 2, 0, 2, 3]);
  sg.setAttribute('at', new THREE.InstancedBufferAttribute(new Float32Array(ga), 4)); sg.setAttribute('look', new THREE.InstancedBufferAttribute(new Float32Array(gb), 4)); sg.instanceCount = ga.length / 4;
  const now = { value: 0 };
  const steam = new THREE.Mesh(sg, new THREE.ShaderMaterial({ transparent: true, depthWrite: false, side: THREE.DoubleSide, uniforms: { ...wet, s: now },
    vertexShader: `attribute vec4 at, look; uniform float s; varying vec2 q; varying float id, k; varying vec3 w; void main(){ vec3 f = normalize(vec3(cameraPosition.x-at.x, 0., cameraPosition.z-at.z)), sd = vec3(f.z, 0., -f.x); q = vec2(position.x+.5, position.y); id = look.z;
      float e = s-at.w, up = smoothstep(-5., 7., e); k = look.w*smoothstep(-5., 0., e)*smoothstep(17., 4., e); w = at.xyz + sd*position.x*look.x*(.35+.9*position.y)*(.5+.7*up) + vec3(2.6*position.y*position.y, position.y*look.y*(.25+.9*up), 0.);
      gl_Position = k > .002 ? projectionMatrix*modelViewMatrix*vec4(w, 1.) : vec4(2.,2.,2.,1.); }`,
    fragmentShader: `${TURB} ${LIT} varying vec2 q; varying float id, k; varying vec3 w; void main(){ vec2 c = vec2((q.x-.5)*2., clamp(q.y, 0., 1.)), b = vec2(c.x*(.5+c.y)*1.2, c.y*3.2-t*.42); float n = tur(b*.8+id), m = tur(b*2.2-id+n);
      float a = smoothstep(.26,.66, n*.7+m*.34)*smoothstep(1.,.25,abs(c.x)+(n-.5)*.9)*smoothstep(0.,.14,c.y)*smoothstep(1.,.25,c.y)*k; vec3 col = vec3(.115,.120,.135)*(.5+m) + lit(w, vec3(0.,1.,0.))*(.20+.35*m) + burst*.35*m; gl_FragColor = vec4(col, a); }` }));
  steam.frustumCulled = false; steam.renderOrder = 3; group.add(steam);

  // ---- flashing lights ----
  const lp = [], lc = []; for (const b of beacons) for (const l of b.lights) { lp.push(0, -9, 0); lc.push(...l.slice(3)); }
  const lg = new THREE.BufferGeometry(), at = new THREE.Float32BufferAttribute(lp, 3); at.setUsage(THREE.DynamicDrawUsage); lg.setAttribute('position', at); lg.setAttribute('look', new THREE.Float32BufferAttribute(lc, 4));
  const flash = new THREE.Points(lg, new THREE.ShaderMaterial({ transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, uniforms: light,
    vertexShader: 'attribute vec4 look; uniform float px, t; varying vec3 c; void main(){ vec4 p = modelViewMatrix*vec4(position,1.); gl_Position = projectionMatrix*p; float f = float(gl_VertexID), b = pow(.5+.5*sin(t*(7.+mod(f,3.))+f*2.4), 6.); c = look.rgb*look.w*(.10+b); gl_PointSize = clamp(px*1300./-p.z, 8., 220.); }',
    fragmentShader: 'precision highp float; varying vec3 c; void main(){ float d = length(gl_PointCoord-.5)*2.; gl_FragColor = vec4(c*(exp(-d*d*130.)*1.6 + exp(-d*7.)*.16*smoothstep(1.,.5,d)), 1.); }' }));
  flash.frustumCulled = false; flash.renderOrder = 7; group.add(flash);
  // the wash behind a moving boat
  const washes = BOATS.map(b => { const k = { value: 0 }, m = new THREE.Mesh(new THREE.PlaneGeometry(9, 2.6).rotateX(-Math.PI / 2), new THREE.ShaderMaterial({ transparent: true, depthWrite: false, uniforms: { ...wet, k }, vertexShader: 'varying vec2 q; varying vec3 w; void main(){ q = uv; w = (modelMatrix*vec4(position,1.)).xyz; gl_Position = projectionMatrix*viewMatrix*vec4(w,1.); }',
    fragmentShader: `${TURB} ${LIT} varying vec2 q; varying vec3 w; uniform float k; void main(){ float y = abs(q.y-.5)*2., wide = .30+.65*q.x; float a = smoothstep(.30,.62,tur(w.xz*1.4+vec2(-t*.4,0.)))*smoothstep(wide,wide*.5,y)*smoothstep(1.,.2,q.x)*smoothstep(0.,.08,q.x)*k; gl_FragColor = vec4(vec3(.20,.23,.26)+lit(w,vec3(0.,1.,0.))*.4+burst*.3, a*.7); }` })); m.frustumCulled = false; m.renderOrder = 1; group.add(m); return { m, k, b }; });

  const X = V(), Y = V(), Z = V(), aim = V(), basis = new THREE.Matrix4(), raised = V();
  const reach = T => { let s = 0; for (const f of fires) s += f.power * (1 - ease((T - f.out + 4) / 4)); return s / power; };
  return { group, left: reach,
    mirrored(on) { steam.visible = !on; for (const p of people) p.mesh.visible = !on && p.here; for (const k of TRUCKS) k.basket.visible = !on; },   // the water shows only the big things
    update(T, t, height) {
      group.visible = T > 2 && T < GONE + 10; if (!group.visible) return;
      now.value = T; pix.value = 0.728 / height;
      for (const b of BOATS) {
        const [x, z] = b.where(T), [x1] = b.where(T + 0.5), fast = clamp(Math.abs(x1 - x) / 0.9);
        b.pos.set(x, 0.035 * Math.sin(t * 1.3 + b.x), z); b.mesh.position.copy(b.pos); b.mesh.rotation.set(0.018 * Math.sin(t * 1.1 + b.x), 0, -0.03 * fast + 0.012 * Math.sin(t * 0.9 + b.x)); b.speed = fast;
      }
      for (const { m, k, b } of washes) { k.value = b.speed; m.visible = b.speed > 0.02; m.position.set(b.pos.x + 6, 0.03, b.pos.z); }
      for (const k of TRUCKS) {
        const x = k.where(T), q = quay(x), turn = between(T, HOME, HOME + 5), up = between(T, k.stop, k.stop + 9) * (1 - between(T, HOME - 7, HOME + 1));
        k.pos.set(x, q.y, q.z); k.mesh.position.copy(k.pos); k.mesh.rotation.y = q.yaw + (k.way < 0 ? 0 : Math.PI) + Math.PI * turn;
        // the ladder lies along the truck, then swings up toward the city
        const h = k.mesh.rotation.y, ahead = X.set(-Math.cos(h), 0.05, Math.sin(h)); raised.set(0.10 * Math.sin(k.x), 0.88, -0.44).normalize(); Y.copy(ahead).lerp(raised, up).normalize();
        const long = lerp(0.34, 1, up); k.rungs.position.set(k.pos.x + 0.55 * Math.cos(h), k.pos.y + 0.76, k.pos.z - 0.55 * Math.sin(h)); k.tip.copy(k.rungs.position).addScaledVector(Y, LADDER * long);
        X.crossVectors(UP, Y).normalize(); Z.crossVectors(X, Y); k.rungs.quaternion.setFromRotationMatrix(basis.makeBasis(X, Y, Z)); k.rungs.scale.set(1, long, 1); k.basket.position.copy(k.tip);
      }
      let i = 0;
      for (const b of beacons) { b.mesh.updateMatrix(); for (const l of b.lights) { X.set(l[0], l[1], l[2]).applyMatrix4(b.mesh.matrix); at.setXYZ(i++, X.x, X.y, X.z); } }
      at.needsUpdate = true;
      for (const j of jets) if (j.who) { aimAt(j, T, aim); const p = j.who.place(T); j.who.yaw = Math.atan2(p.x - aim.x, p.z - aim.z); }
      for (const p of people) {
        const at = p.place(T); p.mesh.visible = p.here = T > (p.from ?? 0) && T < (p.to ?? 999); p.mesh.position.copy(at); p.mesh.scale.setScalar(p.size);
        p.mesh.rotation.set(-0.05 + 0.025 * Math.sin(t * 2.3 + p.lean), p.follows ? p.follows.yaw : p.yaw, 0.02 * Math.sin(t * 1.7 + p.lean), 'YXZ'); p.mesh.updateMatrix(); p.tip.copy(NOZZLE).applyMatrix4(p.mesh.matrix);
      }
      jets.forEach((j, i) => {
        const from = j.from(), front = clamp((T - j.on) / 1.7), tail = clamp((T - j.off) / 1.7); aimAt(j, T, aim);
        for (const n of [i * 2, i * 2 + 1]) { A.setXYZW(n, from.x, from.y, from.z, front); B.setXYZW(n, aim.x, aim.y, aim.z, tail); }
      });
      A.needsUpdate = B.needsUpdate = true;
    } };
}
