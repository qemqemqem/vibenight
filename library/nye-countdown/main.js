// The timeline. T is seconds to midnight in California, negative before it, and everything on screen follows from it.
import * as THREE from 'three';
import vn from 'vibenight';
import { makePost } from './post.js';
import { makeSky, makeBall, makePlanets, makeEarth, makeDrift, tumble, chaos, dirOf, GOAL } from './space.js';
import { makeFire, makeStar } from './fire.js';
import { makeCity, IMPACT } from './city.js';
import { makeSound } from './sound.js';

const $ = s => document.querySelector(s), V = (...a) => new THREE.Vector3(...a);
const clamp = (x, a = 0, b = 1) => Math.min(b, Math.max(a, x)), ease = x => { x = clamp(x); return x * x * (3 - 2 * x); }, between = (T, a, b) => ease((T - a) / (b - a));
// A value through time: [[T, value], …], eased from each to the next. Values are numbers or lists.
const mix = (a, b, k) => (Array.isArray(a) ? a.map((x, i) => x + (b[i] - x) * k) : a + (b - a) * k);
const track = (keys, curve = x => x) => T => { if (T <= keys[0][0]) return keys[0][1]; for (let i = 1; i < keys.length; i++) if (T < keys[i][0]) return mix(keys[i - 1][1], keys[i][1], curve((T - keys[i - 1][0]) / (keys[i][0] - keys[i - 1][0]))); return keys.at(-1)[1]; };

// ---- time --------------------------------------------------------------------------
// The New Year's midnight in California (08:00 UTC, January 1) that's next, or that was less than half a day ago.
function newYear(now) { const y = new Date(now).getUTCFullYear(); return [y, y + 1].map(y => Date.UTC(y, 0, 1, 8)).find(t => t > now - 12 * 3600e3); }
const q = new URLSearchParams(location.search), jump = /^(\d\d):(\d\d)(?::(\d\d))?$/.exec(q.get('at') ?? '');
const midnight = newYear(vn.serverNow()), year = new Date(midnight).getUTCFullYear();
let born = performance.now();
const speed = Number(q.get('speed') ?? 1);
let start = jump && ((+jump[1] * 3600 + +jump[2] * 60 + +(jump[3] ?? 0) + 43200) % 86400) - 43200;
const clockT = () => (jump ? start + (performance.now() - born) / 1000 * speed : (vn.serverNow() - midnight) / 1000);

// ---- drawing -----------------------------------------------------------------------
const renderer = new THREE.WebGLRenderer({ antialias: false, powerPreference: 'high-performance', preserveDrawingBuffer: q.has('shot') });
renderer.autoClear = false; renderer.setPixelRatio(1); renderer.setClearColor(0, 1);
document.body.prepend(renderer.domElement);
const gl = renderer.getContext(), info = gl.getExtension('WEBGL_debug_renderer_info');
const soft = /swiftshader|llvmpipe|software/i.test(info ? gl.getParameter(info.UNMASKED_RENDERER_WEBGL) : '');   // no graphics card (GitHub's test machine)
const SCALES = [1, 0.8, 0.65, 0.5, 0.36];
let level = soft ? 4 : 0, W = 1, H = 1;
const post = makePost(renderer, { samples: soft ? 0 : 4 });
const sky = makeSky(renderer, { soft }), ball = makeBall(sky), planets = makePlanets(renderer, { soft }), earth = makeEarth(renderer, { soft }), drift = makeDrift(), trail = makeFire({ soft }), star = makeStar();
const space = new THREE.Scene(), cam = new THREE.PerspectiveCamera(40, 16 / 9, 0.05, 3000);
space.add(sky.group, earth.mesh, planets.group, drift.motes, ...drift.flames, trail.group, star.mesh);
const city = makeCity(sky, { soft }), cityCam = new THREE.PerspectiveCamera(40, 16 / 9, 0.1, 3000);

function resize() {
  const w = innerWidth, h = innerHeight, s = SCALES[level] * Math.min(1, 1920 / w);
  W = Math.max(16, Math.round(w * s)); H = Math.max(9, Math.round(h * s));
  renderer.setSize(W, H, false); post.size(W, H); city.size(W, H);
  for (const c of [cam, cityCam]) { c.aspect = w / h; c.updateProjectionMatrix(); }
}
addEventListener('resize', resize);
resize();

// ---- the fall ----------------------------------------------------------------------
const KM = 1 / 6371, DEG = Math.PI / 180, UP = V(0, 1, 0), FWD = V(0, 0, -1), THERE = dirOf(GOAL.lat, GOAL.lon);
const smoother = x => { x = clamp(x); return x * x * x * (x * (6 * x - 15) + 10); };
const logs = keys => { const f = track(keys.map(([t, v]) => [t, Math.log(v)])); return T => Math.exp(f(T)); };
const altitude = logs([[-1800, 900], [-1200, 260], [-900, 95], [-600, 27], [-300, 2.35], [-180, 0.30], [-120, 52 * KM], [-78, 40 * KM], [-56, 8 * KM], [-34, 0.85 * KM]]);   // in Earth radii
const lean = track([[-300, 0], [-180, 0.28], [-120, 1.5], [-56, 1.5], [-34, 0.8]]);   // how far back from overhead it comes in
const over = track([[-600, [14, -112]], [-300, [31, -128]], [-180, [GOAL.lat, GOAL.lon]]], ease);
const sunLon = track([[-600, 205], [-440, 192], [-300, 158], [-180, 130], [-120, 118]]);   // night falls over California on the way in
const heat = track([[-262, 0], [-200, 0.35], [-165, 0.8], [-130, 1]]), glitter = track([[-1800, 0.25], [-600, 0.45], [-420, 1], [-230, 1], [-170, 0.3]]);
const east = UP.clone().cross(THERE).normalize(), north = THERE.clone().cross(east), inFrom = east.clone().multiplyScalar(-0.94).addScaledVector(north, -0.34).normalize();   // over San Francisco, from the sea

// Where the ball is at time T, as a place above the Earth.
function place(T) {
  const alt = altitude(T), [lat, lon] = over(T), u = dirOf(lat, lon), back = lean(T) * alt;
  if (back) u.multiplyScalar(Math.cos(back)).addScaledVector(inFrom, Math.sin(back)).normalize();
  return u.multiplyScalar(1 + alt);
}

// ---- cameras in space --------------------------------------------------------------
// Each gives the camera's place above the Earth (P), its rotation (rot), and where the ball is in its view (at).
let tanY = 0.364, tanX = 0.647;
const look = new THREE.Matrix4();
const rayTo = ([x, y], far = 1) => V(x * tanX, y * tanY, -1).multiplyScalar(far);
// The rotation that puts direction `dir` at spot [x, y] on screen (-1 to 1).
function aim(dir, spot, up = UP, roll = 0) {
  const q = new THREE.Quaternion().setFromRotationMatrix(look.lookAt(V(), dir, up)).multiply(new THREE.Quaternion().setFromUnitVectors(rayTo(spot).normalize(), FWD));
  return roll ? q.multiply(new THREE.Quaternion().setFromAxisAngle(V(0, 0, 1), roll * DEG)) : q;
}
// Circling the ball: [time, how far round it has turned, how high, how far off, ball's spot x, y, roll]. 0 round is straight behind it.
// Moves and rests take turns, and the ball isn't always in the middle.
const ROUND = [
  [-1800, 0, 14, 7.5, 0, -0.12, 0], [-1745, 115, 8, 5.6, 0.08, -0.16, 0], [-1722, 121, 8, 5.4, 0.10, -0.16, 0],
  [-1665, 232, -14, 3.0, -0.44, -0.20, 4], [-1642, 238, -14, 2.9, -0.46, -0.21, 4],
  [-1580, 332, 24, 9.5, 0.36, -0.10, 0], [-1550, 339, 24, 10, 0.38, -0.10, 0],
  [-1490, 470, 36, 5.2, -0.05, -0.18, -5], [-1430, 606, 4, 2.25, 0.62, -0.40, -3], [-1405, 612, 3, 2.2, 0.64, -0.42, -3],
  [-1340, 735, -26, 6.5, -0.30, 0.0, 0], [-1280, 852, -6, 14, -0.50, -0.25, 0], [-1248, 860, -5, 15, -0.50, -0.25, 0],
  [-1185, 1000, 10, 4.6, 0.25, -0.15, 3], [-1100, 1130, 20, 10, 0.05, -0.06, 0],
  [-1040, 1285, 0, 4.4, -0.35, -0.12, -4], [-1012, 1292, 0, 4.2, -0.36, -0.12, -4],
  [-950, 1440, -30, 3.4, 0.38, 0, 5], [-895, 1545, -5, 6, 0.10, -0.15, 0], [-800, 1690, 16, 5.5, -0.15, -0.15, 0],
  [-742, 1862, 30, 3.2, 0.45, -0.25, 4], [-718, 1868, 30, 3.1, 0.46, -0.25, 4],
  [-655, 2010, 10, 9, -0.35, -0.16, 0], [-598, 2139, 8, 7, -0.32, -0.34, 0], [-540, 2147, 6, 6.6, -0.34, -0.34, 0], [-470, 2178, 4, 5.2, -0.46, -0.30, 0],
];
// From ahead of it, round its side with the trail in full view, to behind it as the Earth swings in.
const SWING = [[-440, 142, -8, 5.2, 0.34, -0.12, 0], [-402, 122, -4, 7.5, 0.40, -0.16, 3], [-380, 112, 0, 8, 0.38, -0.16, 3], [-338, -2, 12, 8.5, -0.30, -0.30, 0], [-318, -14, 12, 8, -0.34, -0.36, 0]];
const circle = keys => { const f = track(keys.map(([t, ...v]) => [t, v]), smoother); return T => {
  const [yaw, high, far, x, y, roll] = f(T), P = place(T), fwd = P.clone().negate().normalize(), right = fwd.clone().cross(UP).normalize(), up = right.clone().cross(fwd), a = yaw * DEG, h = high * DEG;
  const out = fwd.multiplyScalar(Math.cos(a) * Math.cos(h)).addScaledVector(right, Math.sin(a) * Math.cos(h)).addScaledVector(up, -Math.sin(h));
  return { P, rot: aim(out, [x, y], UP, roll), at: rayTo([x, y], far), yaw };
}; };
// Close to the Earth, beside the ball, with the horizon level. keys: [time, compass bearing of the view, how far down, how far off, x, y]
const beside = keys => { const f = track(keys.map(([t, ...v]) => [t, v]), smoother); return T => {
  const [az, down, off, x, y] = f(T), P = place(T), u = P.clone().normalize(), e = UP.clone().cross(u).normalize(), n = u.clone().cross(e);
  const out = n.multiplyScalar(Math.cos(az * DEG) * Math.cos(down * DEG)).addScaledVector(e, Math.sin(az * DEG) * Math.cos(down * DEG)).addScaledVector(u, -Math.sin(down * DEG));
  return { P, rot: aim(out, [x, y], u), at: rayTo([x, y], off) };
}; };
// The Earth alone, and a far-off glint on its way.
function earthrise(T) {
  const k = (T + 1150) / 60, P = dirOf(27 + 5 * k, -96 - 10 * k).multiplyScalar(3.4 - 0.5 * k);
  return { P, rot: aim(P.clone().negate().normalize(), [0.16 - 0.10 * k, -0.24], UP, -8), at: rayTo([-0.52 + 0.14 * k, 0.40 - 0.10 * k], 400), sun: 196, clouds: 0.6 };
}
// Looking down at the map, north at the top, and moving in on the goal. keys: [time, height in Earth radii, how far off to the
// south and east in degrees per radius of height, where the goal is on screen]
const chart = (keys, more) => { const f = track(keys.map(([t, high, ...v]) => [t, [Math.log(high), ...v]]), smoother); return T => {
  const [l, south, east, x, y] = f(T), high = Math.exp(l), ground = dirOf(GOAL.lat - south * high, GOAL.lon + east * high), P = ground.multiplyScalar(1 + high), rot = aim(THERE.clone().sub(P).normalize(), [x, y], UP);
  return { P, rot, high, spot: [x, y], ...more(T, rot, high) };
}; };
// The ball on a map shot: [time, x, y, how far], falling toward the goal.
const falling = (keys, goal) => { const f = track(keys.map(([t, ...v]) => [t, v]), smoother); return (T, rot, spot) => { const [x, y, far] = f(T), at = rayTo([x, y], far); return { at, heading: rayTo(spot, goal).sub(at).normalize().applyQuaternion(rot) }; }; };
// Waiting above North America: it comes in over our shoulder and falls away toward the coast.
const passing = track([[-340, [1.25, 1.7, Math.log(3.4)]], [-312, [0.66, 0.44, Math.log(9)]], [-285, [0.42, 0.20, Math.log(20)]], [-225, [0.06, 0.05, Math.log(90)]]]);
const overhead = chart([[-340, 1.62, 1, 15, -0.34, 0.02], [-314, 1.55, 1, 15, -0.34, 0.02], [-262, 0.30, 4, 10, -0.06, 0.02], [-236, 0.27, 4, 10, -0.05, 0.02]], (T, rot) => {
  const spot = T => { const [x, y, far] = passing(T); return rayTo([x, y], Math.exp(far)); };
  return { at: spot(T), heading: spot(T + 1).sub(spot(T - 1)).normalize().applyQuaternion(rot), clouds: 0.35, sun: 192 - 26 * between(T, -334, -236) };
});
const toBay = falling([[-170, -0.95, -0.80, 9], [-146, -0.52, -0.46, 13], [-114, -0.44, -0.40, 14]], 60), toTown = falling([[-90, -0.62, -0.62, 11], [-66, -0.44, -0.46, 13], [-46, -0.04, -0.36, 12], [-34, 0, -0.34, 11]], 60);
const coast = chart([[-170, 0.17, 6, 3, 0.06, -0.02], [-158, 0.16, 6, 3, 0.06, -0.02], [-134, 0.0215, 10, 0, 0.10, 0.10], [-112, 0.0185, 10, 0, 0.10, 0.10]], (T, rot, high) => ({ ...toBay(T, rot, [0.1, 0.1]), clouds: 0, glow: [0.5 * between(T, -142, -126), 0.0016] }));
const dive = chart([[-90, 0.0165, 10, 0, 0.12, 0.10], [-72, 0.0135, 12, 0, 0.14, 0.10], [-57, 0.0042, 20, 0, 0.10, 0.06], [-51, 0.0036, 22, 0, 0.08, 0.06], [-34, 0.00013, 30, 0, 0, 0.14]], (T, rot, high) => ({ ...toTown(T, rot, [0.1, 0.1]), clouds: 0, glow: [0.45 + 0.1 * between(T, -60, -40), Math.max(0.00009, Math.min(0.0016, high * 0.42))] }));
const deep = circle(ROUND), swing = circle(SWING);
const entry = beside([[-204, 262, 16, 8.5, 0.10, 0.02], [-184, 272, 20, 8, 0.12, 0], [-150, 300, 20, 7.5, 0.10, 0]]);
const comets = [], wobble = (t, k) => V(Math.sin(t * 31) + Math.sin(t * 47.3), Math.sin(t * 37.1) + Math.cos(t * 53), 0).multiplyScalar(k);
const BOLT = V(1, 0.95, 0.84);
// The air throws it about as it falls: how far it's knocked off its line, across and up, in ball radii.
const knocked = T => { const k = 0.34 * heat(T) * chaos(T) ** 2; return V(Math.sin(T * 1.1) + 0.6 * Math.sin(T * 2.7 + 1) + 0.3 * Math.sin(T * 6.1), Math.sin(T * 1.37 + 2) + 0.6 * Math.sin(T * 3.1) + 0.3 * Math.sin(T * 5.3 + 1), 0).multiplyScalar(k); };

// Draws the view from space into `target`. Returns the camera shake and warmth for the finish.
function drawSpace(T, t, target, view) {
  cam.fov = 40; tanY = Math.tan(20 * DEG); tanX = tanY * cam.aspect;
  const { P, rot, at, sun: noon, heading, clouds, glow } = view(T), d = P.length(), alt = d - 1, down = P.clone().multiplyScalar(-1 / d), sun = dirOf(-16, noon ?? sunLon(T));
  const fire = heat(T), dust = glitter(T) * (1 - fire), lone = view === earthrise, shake = wobble(t, 0.007 * fire * fire * (lone ? 0 : 1)), toGoal = heading ?? THERE.clone().sub(P).normalize();
  at.add(shake.clone().multiplyScalar(2)); if (!lone) at.add(knocked(T));
  cam.quaternion.copy(rot); cam.updateMatrixWorld();
  const m3 = new THREE.Matrix3().setFromMatrix4(cam.matrixWorld), ballAt = at.clone().applyQuaternion(rot), far = at.length(), day = 1 - 0.7 * between(T, -240, -180);

  sky.back.rot.value.copy(m3); sky.back.fov.value.set(tanX, tanY); sky.back.gain.value = sky.stars.gain.value = 1 - 0.6 * between(T, -330, -190); sky.stars.t.value = t; sky.stars.px.value = H / 1080;
  const e = earth.u; e.rot.value.copy(m3); e.fov.value.set(tanX, tanY); earth.place(P); e.sun.value.copy(sun); e.pix.value = 2 * tanY / H; e.t.value = T; e.cloudy.value = clouds ?? 1 - 0.95 * between(T, -290, -200);
  [e.fireK.value, e.fireR.value] = glow ?? [0, 1];
  earth.mesh.visible = alt < 700;

  if (ball.group.parent !== space) space.add(ball.group);
  ball.group.visible = !lone; ball.group.position.copy(ballAt); ball.group.scale.setScalar(1); tumble(T, ball.spinner.quaternion); ball.spinner.updateMatrixWorld();
  const b = ball.u; b.sun.value.copy(sun); b.t.value = t; b.px.value = H / 1080; b.fireAmt.value = fire * 1.1; b.heading.value.copy(toGoal); b.gain.value = 0.35 + 0.65 * day;
  b.earth.value.set(down.x, down.y, down.z, Math.sqrt(Math.max(0, 1 - 1 / (d * d))));
  ball.rays.k.value = (1 - 0.75 * fire) * (far > 60 ? 0.3 : 1);
  trail.set({ at: ballAt, dir: toGoal, R: 1, k: lone ? 0 : fire, dust: lone ? 0 : dust, t, pix: 2 * tanY / H, toCam: ballAt.clone().negate(), long: 26 });
  star.set({ at: ballAt, k: lone ? 1 : between(far, 45, 110) * 0.8, t, size: lone ? 0.05 : 0.07, gold: fire });

  const circling = view === deep || view === swing;
  planets.group.visible = circling;
  if (circling) planets.update(T, { rot, tanX, tanY, sun, ballAt, view, until: view === deep ? -680 : -9999, moon: view === swing && -368 });
  drift.u.t.value = T * 0.9; drift.u.px.value = H / 1080; drift.u.k.value = view === deep ? 1 - between(T, -560, -480) : 0; drift.motes.visible = drift.u.k.value > 0;
  const along = Math.abs(toGoal.dot(ballAt) / far) ** 3;   // from behind, the flames fan out round it
  for (const [i, f] of drift.flames.entries()) { f.visible = !lone && fire * along > 0.02; f.position.copy(at).multiplyScalar(i ? 0.86 : 1.02).applyQuaternion(rot); f.quaternion.copy(rot); f.material.uniforms.k.value = fire * along * 0.85; }
  for (const c of comets) { const s = (t - c.t) / 1.3; c.m.visible = s < 1; if (s < 1) { c.m.position.set(...c.a).lerp(V(...c.b), s).applyQuaternion(rot); c.m.quaternion.copy(rot).multiply(c.turn); c.m.material.uniforms.k.value = Math.sin(Math.PI * s); } }
  renderer.setRenderTarget(target); renderer.clear(); renderer.render(space, cam);
  return { shake: shake.multiplyScalar(0.10), warm: 0.4 * fire };
}

// ---- cameras over San Francisco ------------------------------------------------------
// [time, place, looking at]
const path = (...keys) => { const f = track(keys.map(([t, a, b]) => [t, [...a, ...b]]), smoother); return T => { const v = f(T); return { from: V(v[0], v[1], v[2]), to: V(v[3], v[4], v[5]) }; }; };
const STREETS = [-9, 12.6, -20];
const calm = path([-862, [9, 1.5, 42], [-9, 3.5, -20]], [-795, [3, 3.6, 44], [-8, 17, -20]]);                // a quiet night, and a new star
const closer = path([-482, [-36, 2.6, 21], [-20, 8, -27]], [-425, [-24, 4.4, 18], [-17, 14, -27]]);            // downtown, and it's brighter
const bridge = path([-250, [27, 1.5, 34], [4, 9, -16]], [-190, [21, 3.2, 38], [0, 15, -18]]);                  // under the bridge, and it's on fire
const night = path([-126, [13, 2.4, 47], [-3, 13.5, -20]], [-78, [4, 2.7, 46], [-8, 12.8, -20]]);
const strike = path([-42, [15, 2.3, 47], [3, 16.5, -20]], [-13, [6, 2.6, 44], [-5, 13.6, -20]], [0, [3, 2.55, 41.3], STREETS], [16, [2, 2.55, 44.5], [-9, 13.4, -20]],
  // the fire crews: the boats come in, we join one, go up to the ladders, and pull back as the last fires go out
  [27, [2.6, 2.75, 43.5], [-9, 13, -20]], [47, [-3, 3.8, 36.5], [-12, 11, -20]], [70, [-15.0, 1.2, 11.9], [-16.4, 3.7, -20]], [100, [-16.2, 1.2, 11.8], [-17.1, 3.8, -20]], [122, [-23.2, 7.8, -4.6], [-26.0, 9.4, -28]], [142, [-23.9, 7.7, -5.0], [-25.6, 9.4, -28]], [176, [1, 5.5, 45], [-10, 13, -22]],
  [225, [-6, 15, 41], [-13, 8, -24]], [250, [-3, 15.5, 42], [-12, 8.5, -24]], 
  // down among the partiers, over to the party boat and the city, and back to the pier to the end
  [300, [7, 2.35, 41.6], [-4, 12.6, -20]], [352, [-1, 2.35, 41.2], [-9, 12.8, -20]], [378, [-6, 4.4, 34], [-14, 11, -24]], [425, [-10.2, 1.9, 14.6], [-16, 6.2, -27]], [455, [-12.4, 1.85, 13.6], [-16.5, 6.2, -27]], [500, [-6, 4.6, 33], [-13, 12, -22]], [535, [1.5, 2.35, 41.8], [-7.5, 12.8, -20]], [600, [4.5, 2.35, 41.4], [-7, 12.8, -20]]);
const CROWD = new Map([[calm, 'calm'], [closer, 'closer'], [bridge, 'bridge'], [night, 'main'], [strike, 'main']]);   // the partiers in front of each
// where the ball is on each one's screen: [across, up, how far, how big]
const SKY = new Map([
  [calm, track([[-862, [0.34, 0.62, 600, 0]], [-795, [0.20, 0.30, 600, 0]]])],
  [closer, track([[-482, [0.44, 0.80, 600, 0]], [-425, [0.30, 0.42, 600, 0]]])],
  [bridge, track([[-250, [-0.52, 0.86, 560, 1.4]], [-190, [-0.40, 0.42, 420, 2.6]]])],
  [night, track([[-126, [1.02, 0.98, 320, 4.2]], [-78, [0.40, 0.36, 235, 6.4]]])],
  [strike, track([[-42, [0.86, 0.66, 215, 6.4]], [-41, [0.86, 0.66, 215, 6.4]]])],
]);
function drawCity(T, t, target, shot) {
  const { from, to } = shot(T), final = T > -12 ? clamp((T + 12) / 12) : 0, shake = T < 0 ? wobble(t, 0.0035 * final ** 2 + (T > -126 ? 0.0006 : 0)) : wobble(t, 0.02 * Math.exp(-T * 1.1));
  from.x += 0.5 * Math.sin(T / 41); from.y += 0.15 * Math.sin(T / 29);
  cityCam.position.copy(from); cityCam.up.set(0, 1, 0); cityCam.lookAt(to); cityCam.updateMatrixWorld();
  const a = Math.tan(20 * DEG), un = ([x, y, far]) => V(x * a * cityCam.aspect, y * a, -1).multiplyScalar(far).applyMatrix4(cityCam.matrixWorld), seen = SKY.get(shot);
  // the last stretch bends in from the right, down to the city
  const where = T => { if (shot !== strike) return un(seen(T)); const k = clamp((T + 41) / 41) ** 1.4; return un(seen(-41)).multiplyScalar((1 - k) ** 2).addScaledVector(un([0.80, -0.02, 130]), 2 * k * (1 - k)).addScaledVector(IMPACT, k * k); };
  const now = Math.min(T, 0), at = where(now), v = at.clone().sub(where(now - 0.5)), on = T < 0, hot = on ? heat(T) : 0, starry = shot === calm || shot === closer;
  const R = shot === strike ? 6.4 - 2.0 * between(T, -30, 0) : seen(T)[3], near = T > -127 ? 1 : shot === bridge ? 0.35 * hot : 0;
  if (on) at.add(knocked(T).multiplyScalar(R * 0.8 * clamp(-T / 4)).applyQuaternion(cityCam.quaternion));
  if (shot === bridge) v.copy(un([0.2, -0.5, 300]).sub(un([-0.5, 0.9, 560])));   // too far off to see it move
  const ahead = at.clone().sub(cityCam.position).normalize(); if (shot === strike) v.addScaledVector(ahead, -0.8 * v.dot(ahead));   // so the trail shows at its full length
  const L = city.light, close = at.distanceTo(IMPACT), flicker = 0.93 + 0.07 * Math.sin(t * 17), left = on ? 0 : city.left(T), flames = between(T, 1, 14) * left, lick = 0.84 + 0.10 * Math.sin(t * 7.3) + 0.06 * Math.sin(t * 17.9);
  L.t.value = t; L.px.value = H / 1080;
  L.fireAt.value.copy(on ? at : IMPACT); if (!on) L.fireAt.value.set(IMPACT.x + 3, 10, IMPACT.z + 9);
  L.fireK.value = on ? near * (0.30 + 0.35 * between(T, -60, -8) + 2.6 * Math.exp(-close / 22)) * flicker * (1 + close * close * 0.00042) : 9 * Math.exp(-T * 0.8) + 1.5 * flames * lick;   // on the city
  L.skyK.value = on ? near * (0.75 + 0.9 * between(T, -60, 0)) * flicker : 3.5 * Math.exp(-T * 0.7) + 0.55 * flames * lick;   // on the clouds
  if (ball.group.parent !== city.ballAt) city.ballAt.add(ball.group);
  ball.group.visible = true; city.ballAt.visible = on && !starry && R > 0; city.ballAt.position.copy(at); city.ballAt.scale.setScalar(Math.max(R, 0.01));
  ball.group.position.set(0, 0, 0); ball.group.scale.setScalar(1); tumble(T, ball.spinner.quaternion); ball.rays.k.value = 0.5 * (1 - hot);
  const b = ball.u; b.t.value = t; b.px.value = H / 1080; b.fireAmt.value = 1.1 * hot; b.heading.value.copy(v).normalize(); b.gain.value = 1; b.earth.value.w = 2; b.sun.value.set(0.3, 0.5, 0.8).normalize();
  city.fire.set({ at, dir: v, R: Math.max(R, 0.01), k: on && !starry ? hot : 0, t, pix: 2 * a / H, toCam: cityCam.position.clone().sub(at), long: shot === strike ? 34 : 30 });
  city.star.set({ at, k: !on ? 0 : shot === calm ? 0.45 + 0.35 * between(T, -862, -795) : shot === closer ? 1.3 : shot === bridge ? 0.8 : 0, t, size: shot === closer ? 0.15 : 0.11, gold: shot === bridge ? 0.9 : 0.1 });
  city.dome.smoke.value = on ? 0 : between(T, 0.5, 10) * (1 - between(T, 100, 210));
  city.after(T, cityCam, CROWD.get(shot));
  city.draw(renderer, cityCam, target);
  return { shake, warm: on ? 0.25 * near + 0.5 * final : 0.25 * left, flash: on ? 0 : 1.5 * Math.exp(-T * 4.5) };
}

// ---- the cut -------------------------------------------------------------------------
// [when it starts, how long it takes to dissolve in, what draws it, its camera]
const SHOTS = [
  [-Infinity, 0, drawSpace, deep],
  [-1150, 9, drawSpace, earthrise],
  [-1098, 9, drawSpace, deep],
  [-858, 9, drawCity, calm],
  [-806, 9, drawSpace, deep],
  [-480, 8, drawCity, closer],
  [-436, 8, drawSpace, swing],
  [-334, 8, drawSpace, overhead],
  [-246, 8, drawCity, bridge],
  [-202, 8, drawSpace, entry],
  [-166, 8, drawSpace, coast],
  [-124, 7, drawCity, night],
  [-84, 7, drawSpace, dive],
  [-42, 6, drawCity, strike],
];
const shotAt = T => SHOTS.findLastIndex(([from]) => T >= from);
const inCity = T => SHOTS[shotAt(T)][2] === drawCity;
function draw(T, t) {
  const i = shotAt(T), [from, long, paint, view] = SHOTS[i], k = long ? smoother((T - from) / long) : 1;
  const now = k < 1 ? SHOTS[i - 1] : SHOTS[i], a = now[2](T, t, post.target, now[3]), b = k < 1 ? paint(T, t, post.second, view) : a, m = k < 1 ? k : 0;
  post.u.shake.value.set(a.shake.x + (b.shake.x - a.shake.x) * m, a.shake.y + (b.shake.y - a.shake.y) * m);
  post.u.warm.value = a.warm + (b.warm - a.warm) * m; post.u.flash.value = a.flash ?? 0; post.u.tint.value.copy(BOLT);
  return m;
}

// ---- words ---------------------------------------------------------------------------
const hms = new Intl.DateTimeFormat('en-US', { timeZone: 'America/Los_Angeles', hour: 'numeric', minute: '2-digit', second: '2-digit', hour12: true });
const TITLES = [[-1793, 18], [-1360, 15], [-846, 24], [-470, 18], [-324, 16], [-116, 17]];   // when the show's name comes up, and for how long
const shown = {};
const show = (key, value, put) => { if (shown[key] !== value) { shown[key] = value; put(value); } };
$('#year h1').textContent = year;
function words(T) {
  const text = hms.format(midnight + Math.floor(T) * 1000).replace(/\s?[AP]M/i, ''), last = T >= -10 && T < 0;
  show('time', text, x => { $('#clock').innerHTML = [...x].map(c => `<i${c === ':' ? ' class="c"' : ''}>${c}</i>`).join(''); });
  show('size', T >= -60 && T < 0 ? 'huge' : T >= -600 && T < 0 ? 'big' : '', x => { $('#clock').classList.remove('big', 'huge'); if (x) $('#clock').classList.add(x); });
  show('off', T >= -11.5 && T < 12, x => $('#clock').classList.toggle('off', x));
  show('late', T >= 0, x => $('#clock').classList.toggle('late', x));
  show('last', T >= -11.2 && T < 0, x => $('#count').classList.toggle('on', x));
  if (last) { show('n', Math.ceil(-T), x => { $('#count b').textContent = x; $('#count b').animate([{ transform: 'scale(1.18)', opacity: 0 }, { transform: 'scale(1)', opacity: 1, offset: 0.16, easing: 'ease-in' }, { transform: 'scale(.97)', opacity: 0.45 }], { duration: 1000, fill: 'forwards' }); }); $('#count circle + circle').style.strokeDashoffset = 289.03 * (1 - ((-T) % 1 || 1)); }
  show('year', T >= 1.3, x => $('#year').classList.toggle('on', x));
  show('title', TITLES.some(([from, long]) => T >= from && T < from + long), x => $('#title').classList.toggle('on', x));
}

// ---- go --------------------------------------------------------------------------------
const sparkGeo = new THREE.PlaneGeometry(2, 0.05);
vn.onReact(() => {
  const T = clockT();
  if (inCity(T)) return city.launch(T, Math.random());
  const c = comets.find(c => !c.m.visible) ?? (comets.length < 8 && { m: new THREE.Mesh(sparkGeo, new THREE.ShaderMaterial({ transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, uniforms: { k: { value: 0 } },
    vertexShader: 'varying vec2 u; void main(){ u = uv; gl_Position = projectionMatrix*modelViewMatrix*vec4(position,1.); }',
    fragmentShader: 'precision highp float; varying vec2 u; uniform float k; void main(){ gl_FragColor = vec4(vec3(1.,.88,.62)*k*6.*pow(u.x,3.)*pow(max(0.,1.-abs(u.y-.5)*2.),2.), 1.); }' })) });
  if (!c) return;
  if (!comets.includes(c)) { comets.push(c); space.add(c.m); }
  const r = Math.random, side = r() < 0.5 ? -1 : 1;
  c.a = [side * (2 + 6 * r()), 2 + 3 * r(), -16]; c.b = [c.a[0] - side * (5 + 4 * r()), c.a[1] - 2 - 2 * r(), -16];
  c.turn = new THREE.Quaternion().setFromAxisAngle(V(0, 0, 1), Math.atan2(c.b[1] - c.a[1], c.b[0] - c.a[0])); c.t = performance.now() / 1000; c.m.visible = true;
});

let T = clockT(), slowFor = 0;
function frame(t) {
  words(T);
  const k = draw(T, t);
  post.u.t.value = t % 100;
  post.finish(k);
}
if (!soft) for (const x of [-1700, -1120, -830, -450, -360, -220, -150, -100, -60, -20, 5, 40, 80]) draw(x, 0);   // get every shader ready now, not at the cut
let sound = null;
vn.onStart(() => { sound ??= makeSound(); });
vn.onEnd(() => sound?.stop());
vn.loop((dt, t) => {
  const real = clockT();
  T += dt * (jump ? speed : 1);
  T = Math.abs(real - T) > 0.4 ? real : T + (real - T) * 0.08;   // smooth between the server's clock ticks
  frame(t);
  sound?.update(T);
  // not keeping up: draw fewer pixels
  slowFor = vn.fps && vn.fps < 38 && !document.hidden ? slowFor + dt : 0;
  if (slowFor > 2.5 && level < SCALES.length - 1) { level++; slowFor = -2; resize(); }
});
window.show = { jump: x => { start = x; born = performance.now(); }, get T() { return T; }, get level() { return level; }, size: () => [W, H], frame: (x, t = x + 2000) => { T = x; frame(t); }, loaded: earth.load() };
vn.ready();
