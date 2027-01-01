// The timeline. T is seconds to midnight in California, negative before it, and everything on screen follows from it.
import * as THREE from 'three';
import vn from 'vibenight';
import { makePost } from './post.js';
import { makeSky, makeBall, makePlanets, makeEarth, makeRush, dirOf } from './space.js';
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
const sky = makeSky(renderer, { soft }), ball = makeBall(sky), planets = makePlanets(renderer, { soft }), earth = makeEarth(renderer, { soft }), rush = makeRush();
const space = new THREE.Scene(), cam = new THREE.PerspectiveCamera(40, 16 / 9, 0.05, 3000);
space.add(sky.group, earth.mesh, planets.group, rush.streaks, ...rush.flames);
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
const KM = 1 / 6371, SF = { lat: 37.79, lon: -122.42 }, SF_AT = dirOf(SF.lat, SF.lon);
const logs = keys => { const f = track(keys.map(([t, v]) => [t, Math.log(v)])); return T => Math.exp(f(T)); };
const altitude = logs([[-1800, 900], [-1200, 260], [-900, 95], [-600, 27], [-300, 2.35], [-180, 0.30], [-120, 62 * KM], [-60, 50 * KM], [-37, 6.5 * KM]]);   // in Earth radii
const lean = track([[-300, 0], [-180, 0.28], [-120, 1.5], [-60, 1.5], [-37, 1.75]]);   // how far back from overhead it comes in
const over = track([[-600, [14, -112]], [-300, [31, -128]], [-180, [SF.lat, SF.lon]]], ease);
const sunLon = track([[-600, 205], [-440, 192], [-300, 158], [-180, 130], [-120, 118]]);   // night falls over California on the way in
const ballSpot = track([[-600, [-0.30, -0.34]], [-420, [-0.34, -0.34]], [-300, [-0.20, -0.40]], [-170, [0, -0.52]], [-37, [0, -0.50]]], ease);
const earthSpot = track([[-600, [0.22, 0.06]], [-420, [0.14, 0.02]], [-300, [0.04, -0.04]], [-180, [0, 0.10]], [-37, [0, 0.14]]], ease);
const ballFar = track([[-600, 6.6], [-300, 7.6], [-180, 10.5], [-60, 11], [-37, 10]]);
const burning = track([[-235, 0], [-180, 0.22], [-150, 0.62], [-124, 1], [-37, 1]]);

const UP = V(0, 1, 0), FWD = V(0, 0, -1), look = new THREE.Matrix4(), q1 = new THREE.Quaternion(), ray = V();
// The camera turn that puts direction `dir` at spot [x, y] on screen (-1 to 1).
function aim(out, dir, [x, y], up = UP) {
  const t = Math.tan(cam.fov * Math.PI / 360);
  ray.set(x * t * cam.aspect, y * t, -1).normalize();
  out.setFromRotationMatrix(look.lookAt(V(), dir, up));
  return out.multiply(q1.setFromUnitVectors(ray, FWD));
}
const rayTo = (spot, far) => { const t = Math.tan(cam.fov * Math.PI / 360); return V(spot[0] * t * cam.aspect, spot[1] * t, -1).multiplyScalar(far); };
const wobble = (t, k) => V(Math.sin(t * 31) + Math.sin(t * 47.3), Math.sin(t * 37.1) + Math.cos(t * 53), 0).multiplyScalar(k);
const comets = [], FIRE = V(1, 0.34, 0.06), WHITE = V(1, 0.95, 0.84);   // what the cuts flash to

function drawSpace(T, t) {
  const alt = altitude(T), d = 1 + alt, [lat, lon] = over(T), back = lean(T) * alt * 57.3;
  const u = dirOf(Math.max(-60, lat - back), lon), P = u.clone().multiplyScalar(d), home = u.clone().negate();
  const sun = dirOf(-16, sunLon(T));
  // circling the ball
  const az = T * 2 * Math.PI / 170, el = 0.20 + 0.22 * Math.sin(T * 2 * Math.PI / 260), far = 5.4 + 0.9 * Math.sin(T * 2 * Math.PI / 117);
  const out = V(Math.cos(az) * Math.cos(el), Math.sin(el), Math.sin(az) * Math.cos(el)).negate();
  const spotA = [0.10 * Math.sin(T * 2 * Math.PI / 143), -0.16];
  const rot = aim(new THREE.Quaternion(), out, spotA), at = rayTo(spotA, far);
  // then following it down
  const k = between(T, -606, -588);
  if (k > 0) {
    const g = between(T, -430, -230), goal = home.clone().multiplyScalar(d).lerp(SF_AT.clone().sub(P), g).normalize();
    const b = aim(new THREE.Quaternion(), goal, earthSpot(T)), turn = 0.10 * Math.sin(T / 23) * between(T, -560, -500) * (1 - between(T, -200, -140));
    b.multiply(q1.setFromAxisAngle(V(0, 0, 1), turn));
    rot.slerp(b, k); at.lerp(rayTo(ballSpot(T), ballFar(T)), k);
  }
  const fire = burning(T), shake = wobble(t, 0.010 * fire * fire + 0.002 * between(T, -600, -300));
  at.add(shake.clone().multiplyScalar(2.2));
  cam.quaternion.copy(rot); cam.updateMatrixWorld();
  const tanY = Math.tan(cam.fov * Math.PI / 360), tanX = tanY * cam.aspect, m3 = new THREE.Matrix3().setFromMatrix4(cam.matrixWorld);
  const ballAt = at.clone().applyQuaternion(rot), day = T < -240 ? 1 : 1 - 0.75 * between(T, -240, -180);

  sky.back.rot.value.copy(m3); sky.back.fov.value.set(tanX, tanY); sky.back.gain.value = sky.stars.gain.value = 1 - 0.65 * between(T, -330, -190); sky.stars.t.value = t; sky.stars.px.value = H / 1080;
  const e = earth.u; e.rot.value.copy(m3); e.fov.value.set(tanX, tanY); e.P.value.copy(P); e.sun.value.copy(sun); e.pix.value = 2 * tanY / H; e.t.value = T; e.cloudy.value = 1 - 0.95 * between(T, -290, -200);
  const near = T > -61 ? 1 : 0; e.fireK.value = 0.9 * fire * between(T, -190, -125) * (near ? 0.75 : 0.35); e.fireR.value = near ? 0.0013 : 0.006;
  earth.mesh.visible = alt < 700;

  if (ball.group.parent !== space) space.add(ball.group);
  ball.group.position.copy(ballAt); ball.group.scale.setScalar(1);
  ball.spinner.rotation.set(0.35, T * 0.16, 0.18); ball.beams.quaternion.copy(rot); ball.beams.visible = true;
  const b = ball.u; b.sun.value.copy(sun).multiplyScalar(1); b.t.value = t; b.px.value = H / 1080; b.fireAmt.value = fire * 1.1; b.heading.value.copy(SF_AT).sub(P).normalize(); b.gain.value = 0.35 + 0.65 * day;
  const toEarth = home; b.earth.value.set(toEarth.x, toEarth.y, toEarth.z, d > 1.0001 ? Math.sqrt(Math.max(0, 1 - 1 / (d * d))) : 0);
  ball.beam.k.value = (1 - fire) * (1 - 0.6 * between(T, -600, -300));

  planets.update(T, { rot, tanX, sun, ballAt, until: -640 });
  rush.streaks.quaternion.copy(rot).multiply(q1.setFromUnitVectors(FWD, rayTo(earthSpot(T), 1).normalize()));
  rush.u.t.value = T * (1 + 0.8 * near); rush.u.k.value = between(T, -604, -575) * (0.35 + 0.65 * between(T, -560, -330)) * (1 - 0.8 * between(T, -215, -160)); rush.streaks.visible = rush.u.k.value > 0;
  if (rush.u.k.value) rush.u.t.value = T * 0.9;
  for (const [i, f] of rush.flames.entries()) { f.visible = fire > 0; f.position.copy(at).multiplyScalar(i ? 0.86 : 1.02).applyQuaternion(rot); f.quaternion.copy(rot); f.material.uniforms.k.value = fire; }
  for (const c of comets) { const s = (t - c.t) / 1.3; c.m.visible = s < 1; if (s < 1) { c.m.position.set(...c.a).lerp(V(...c.b), s).applyQuaternion(rot); c.m.quaternion.copy(rot).multiply(c.turn); c.m.material.uniforms.k.value = Math.sin(Math.PI * s); } }
  renderer.setRenderTarget(post.target); renderer.clear(); renderer.render(space, cam);

  post.u.shake.value.set(shake.x * 0.10, shake.y * 0.10);
  // it ends in fire, just before the cut to the bay
  post.u.flash.value = (T < -119 ? 0.16 * between(T, -121.4, -120) : 0) + (T > -61 ? 0.16 * between(T, -38, -37) : 0) + 0.16 * (T > -61 ? 1 - between(T, -60, -59.2) : 0);
  post.u.tint.value.copy(FIRE);
  post.u.warm.value = 0.5 * fire;
}

// ---- San Francisco -------------------------------------------------------------------
const LOOK = V(-9, 12.6, -20);
// where the fireball is: [across, up, how far], on the city camera's screen
const approach = track([[-120, [0.99, 1.14, 330]], [-112, [0.84, 0.86, 310]], [-60, [0.50, 0.40, 240]], [-37, [0.80, 0.70, 215]]]);
function drawCity(T, t) {
  const settle = between(T, -120, -106), wide = between(T, 0.5, 9);
  cityCam.position.set(3 + 1.1 * Math.sin(T / 41), 2.7 + 0.25 * Math.sin(T / 29), 46 + 3 * wide - 3 * between(T, -37, 0));
  const aimAt = LOOK.clone(); aimAt.y += 9 * (1 - settle) + 3.4 * wide;
  const final = T > -12 ? clamp((T + 12) / 12) : 0, shake = T < 0 ? wobble(t, 0.0012 + 0.006 * final ** 2) : wobble(t, 0.02 * Math.exp(-T * 1.1));
  cityCam.up.set(0, 1, 0); cityCam.lookAt(aimAt); cityCam.updateMatrixWorld();
  const un = ([x, y, far]) => { const a = Math.tan(cityCam.fov * Math.PI / 360); return V(x * a * cityCam.aspect, y * a, -1).multiplyScalar(far).applyMatrix4(cityCam.matrixWorld); };
  // the last stretch bends in from the right, so it stays clear of the countdown
  const where = T => { if (T < -37) return un(approach(T)); const k = clamp((T + 37) / 37) ** 1.4, bend = un([0.80, -0.02, 130]); return un(approach(-37)).multiplyScalar((1 - k) ** 2).addScaledVector(bend, 2 * k * (1 - k)).addScaledVector(IMPACT, k * k); };
  const at = where(Math.min(T, 0)), before = where(Math.min(T, 0) - 0.5), v = at.clone().sub(before);
  const R = T < -60 ? 4 + 2.6 * between(T, -120, -60) : 6.4 - 2.0 * between(T, -30, 0), on = T < 0 ? 1 : 0;
  city.fireball(at, v, R, on, cityCam);
  const L = city.light; L.t.value = t; L.px.value = H / 1080;
  const close = at.distanceTo(IMPACT), flicker = 0.93 + 0.07 * Math.sin(t * 17);
  L.fireAt.value.copy(on ? at : IMPACT);
  if (!on) L.fireAt.value.y += 10;
  L.fireK.value = on ? (0.30 + 0.35 * between(T, -60, -8) + 2.6 * Math.exp(-close / 22)) * flicker * (1 + close * close * 0.00042) : 9 * Math.exp(-T * 0.8);   // on the city
  L.skyK.value = on ? (0.75 + 0.9 * between(T, -60, 0)) * flicker : 3.5 * Math.exp(-T * 0.7);   // on the clouds
  if (ball.group.parent !== city.ballAt) city.ballAt.add(ball.group);
  ball.group.position.set(0, 0, 0); ball.group.scale.setScalar(1); ball.beams.visible = false; ball.spinner.rotation.set(0.35, T * 0.5, 0.18);
  const b = ball.u; b.t.value = t; b.px.value = H / 1080; b.fireAmt.value = 1.5; b.heading.value.copy(v).normalize(); b.gain.value = 1; b.earth.value.w = 2; b.sun.value.set(0.3, 0.5, 0.8).normalize();
  city.dome.smoke.value = T < 0 ? 0 : between(T, 0.5, 6);
  city.after(T, cityCam);
  city.draw(renderer, cityCam, post.target);
  post.u.shake.value.set(shake.x, shake.y);
  post.u.flash.value = T < 0 ? Math.max(0.16 * (1 - between(T, -120, -118.8)), T > -37 ? 0.16 * (1 - between(T, -37, -35.8)) : 0, T < -58 ? 0.16 * between(T, -61, -60) : 0) : 1.5 * Math.exp(-T * 4.5);
  post.u.tint.value.copy(T < -1 ? FIRE : WHITE);
  post.u.warm.value = T < 0 ? 0.25 + 0.5 * final : 0.15;
}

// ---- words ---------------------------------------------------------------------------
const SAY = [[-600, "It's heading for Earth"], [-300, "It's heading for California"], [-180, "It's heading for San Francisco!"], [-120, "It's a fireball!"], [-60, "It's heading right for us!"]];
const hms = new Intl.DateTimeFormat('en-US', { timeZone: 'America/Los_Angeles', hour: 'numeric', minute: '2-digit', second: '2-digit', hour12: true });
const shown = {};
const show = (key, value, put) => { if (shown[key] !== value) { shown[key] = value; put(value); } };
$('#year h1').textContent = year;
function words(T) {
  const text = hms.format(midnight + Math.floor(T) * 1000).replace(/\s?[AP]M/i, ''), last = T >= -10 && T < 0;
  show('time', text, x => { $('#clock').innerHTML = [...x].map(c => `<i${c === ':' ? ' class="c"' : ''}>${c}</i>`).join(''); });
  show('size', T >= -60 && T < 0 ? 'huge' : T >= -600 && T < 0 ? 'big' : '', x => { $('#clock').classList.remove('big', 'huge'); if (x) $('#clock').classList.add(x); });
  show('off', T >= -10 && T < 45, x => $('#clock').classList.toggle('off', x));
  const line = SAY.find(([at]) => T >= at && T < at + 12)?.[1] ?? '';
  show('say', line, x => { if (x) $('#say').textContent = x; $('#say').classList.toggle('on', !!x); });
  show('last', last, x => $('#count').classList.toggle('on', x));
  if (last) { show('n', Math.ceil(-T), x => { $('#count b').textContent = x; $('#count b').animate([{ transform: 'scale(1.35)', opacity: 0.2 }, { transform: 'scale(1)', opacity: 1 }], { duration: 260, easing: 'ease-out' }); }); $('#count circle + circle').style.strokeDashoffset = 289.03 * (1 - ((-T) % 1 || 1)); }
  show('year', T >= 1.3 && T < 44, x => $('#year').classList.toggle('on', x));
  show('small', T >= 12, x => $('#year').classList.toggle('small', x));
}

// ---- go --------------------------------------------------------------------------------
const sparkGeo = new THREE.PlaneGeometry(2, 0.05);
vn.onReact(() => {
  const T = clockT();
  if (T > -120 && !(T > -60 && T < -37)) return city.launch(T, Math.random());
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
const inCity = T => (T >= -120 && T < -60) || T >= -37;
function frame(t) {
  words(T);
  (inCity(T) ? drawCity : drawSpace)(T, t);
  post.u.t.value = t % 100;
  post.finish();
}
if (!soft) for (const x of [-700, -130, -50, -20, 5]) (inCity(x) ? drawCity : drawSpace)(x, 0);   // get every shader ready now, not at the cut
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
