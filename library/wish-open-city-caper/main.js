// Caper City: a top-down cartoon open-city caper for 1–16 drivers.
//
// Midnight to sunrise in a neon city. Glowing loot appears around town (a giant
// donut, a disco ball, the ice-cream truck itself…); grab it and drive it to
// where it's wanted for a big payout. Anyone can ram the carrier to steal it.
// Mayhem pays too: smash fruit stands, fly off ramps, scare (never hit)
// pedestrians, who dive out of the way. All of it raises your heat, and heat
// brings the bumbling cops: touch one while you have stars and you're BUSTED
// (you drop the loot and pay a ticket). Honk to spook them. Most cash at
// sunrise is the legend of the night.
//
// The whole city fits the screen: one shared view, nobody off-camera.
import vn from '/sdk/vibenight.js';
import {
  W, H, XS, YS, nodes, routeStep, entryNodes, blocks, billboard, places, rects, circles, FOUNTAIN, POND,
  surfaceAt, ramps, walkLoops, loopPoint, loopLen, propSpots, spawnNodes, renderCity, HARB,
} from './city.js';
import { drawVehicle, drawItem, drawPed, drawProp, glow, headlightCone, outlinedText, star4, star5, shade, alpha, FONT } from './art.js';
import { createSound } from './sound.js';

const TAU = Math.PI * 2;
const rand = () => vn.random();                    // game decisions: the same on every projector
const fx = Math.random;                            // cosmetic only
const pick = arr => arr[Math.floor(rand() * arr.length) % arr.length];
const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));
const wrap = a => Math.atan2(Math.sin(a), Math.cos(a));
const money = n => '$' + Math.round(n).toLocaleString('en-US');
const params = new URLSearchParams(location.search);

// ---- tuning ---------------------------------------------------------------------------
const ROUND = Number(params.get('round')) || 120;   // seconds from midnight to sunrise
const DOUBLE_LAST = 25;                             // the last stretch pays double
const MAXV = 330, ACC = 620, COAST = 280, TURN = 5.0, GRIP = 7.5;
const BOOST_V = 1.6, BOOST_A = 2.4, BOOST_DRAIN = 1 / 1.1, BOOST_FILL = 0.42;
const FINE = 50;
const RIVALS = [
  { name: 'Big Lou', color: '#ff2bd6' },
  { name: 'Moxie', color: '#39ff88' },
  { name: 'Ziggy', color: '#ffb000' },
  { name: 'Turbo Tina', color: '#00e5ff' },
];
const TRAFFIC = [
  { look: 'taxi', body: '#f2c230' }, { look: 'car', body: '#6b7fa8' }, { look: 'van', body: '#9aa3b5' },
  { look: 'car', body: '#7f5aa8' }, { look: 'taxi', body: '#f2c230' }, { look: 'car', body: '#4a8a76' },
  { look: 'van', body: '#b5655a' }, { look: 'car', body: '#c9c3b4' },
];
const CAPERS = [
  { id: 'donut', title: 'THE GREAT DONUT HEIST', item: 'donut', name: 'Giant Donut', from: 'donut', to: 'hall', color: '#ff6fae' },
  { id: 'truck', title: 'SCOOP DREAMS', item: 'truck', name: 'Ice-Cream Truck', from: null, to: 'pier', color: '#ff8fc7' },
  { id: 'disco', title: 'GRANNY GROOVE NIGHT', item: 'disco', name: 'Disco Ball', from: 'disco', to: 'manor', color: '#c77dff' },
  { id: 'duck', title: 'QUACK ATTACK', item: 'duck', name: 'Giant Rubber Duck', from: 'park', to: 'karaoke', color: '#ffd23f' },
  { id: 'trophy', title: 'TROPHY TROUBLE', item: 'trophy', name: 'Golden Trophy', from: 'museum', to: 'bowl', color: '#f0c43a' },
  { id: 'cake', title: 'THE BIG CAKE CAPER', item: 'cake', name: 'Wedding Cake', from: 'bakery', to: 'chapel', color: '#ffb3d9' },
  { id: 'mic', title: 'THE GOLDEN MIC', item: 'mic', name: 'Golden Mic', from: 'karaoke', to: 'pier', color: '#ffd23f' },
];
const HINTS = [
  'Grab the glowing loot, drive it to the beacon',
  'Ram whoever has the loot to steal it',
  'Got stars? Don’t touch the cops! Honk to spook them',
  'Hit a ramp fast for BIG AIR cash',
  'Smash fruit stands for cash (and heat)',
];

// ---- state -------------------------------------------------------------------------------
let mode = 'attract';          // attract (intro + lobby) → play → done
let roundT = 0, doneT = 0, clock = 0;
let started = false;
const vehicles = [];
const players = new Map();     // phone id → vehicle
const departed = new Map();    // phone id → their numbers, kept if they leave
let capers = [];
let caperWait = 0;
const recent = [];
const peds = [], props = [], parts = [], floaters = [], skids = [], rockets = [];
const drivers = [];            // ice-cream truck drivers, tumbling out and shaking a fist
const banners = [];
let shake = 0, pulse = 0, lastCount = -1;
let uid = 0, playerSeq = 0;
const sound = createSound(vn);

const isCrook = v => v.role === 'player' || v.role === 'rival';
const stars = v => Math.floor(v.heat);
const doubleOn = () => mode === 'play' && roundT > ROUND - DOUBLE_LAST;

function makeVehicle(role, o = {}) {
  return Object.assign({
    uid: ++uid, role, id: null, name: '', color: '#ffffff', body: '#888888', stripe: null, look: 'car',
    L: 37, Wd: 19, r: 14.5,
    x: 0, y: 0, a: 0, vx: 0, vy: 0, slide: 0,
    speedMul: 1, grip: GRIP, turn: TURN,
    inp: { dx: 1, dy: 0, thr: 0, boost: false, rev: false },
    fuel: 1, boosting: false, boostLock: false,
    air: 0, airMax: 0, airSpin: 0, rampCd: 0,
    spin: 0, spinDir: 1, ghost: 0, bustImmune: 0, stun: 0, onBreak: 0, leaving: 0, dizzyCd: 0,
    heat: 0, heatT: 99, cash: 0, capers: 0, busts: 0, smashes: 0, bestAir: 0,
    loot: null, honkT: 0, honkCd: 0, stunCd: 0, nearCd: 0,
    ai: { tn: -1, pn: -1, goal: null, caper: null, goalT: 0, stuckT: 0, unstuck: 0, waitT: 0, pushT: 0, target: null, targetT: 0, lazy: 0, lazyT: 4 + rand() * 4 },
    skid: null, phoneT: 0, lastPhone: '', note: '', noteT: 0, index: 0,
  }, o);
}

function place(v, x, y, a) {
  Object.assign(v, { x, y, a, vx: 0, vy: 0 });
  v.ai.tn = -1;
  v.ai.pn = -1;
  return v;
}

function safeSpot(avoidCops = 1) {
  let best = spawnNodes[0], bs = -Infinity;
  for (const n of spawnNodes) {
    let dmin = 600;
    for (const o of vehicles) {
      const d = Math.hypot(o.x - n.x, o.y - n.y) * (o.role === 'cop' ? 0.5 / avoidCops : 1);
      dmin = Math.min(dmin, d);
    }
    // keep newcomers out from under the engine's info box (lower-left) and toasts (top-right)
    const s = dmin + rand() * 140 - (n.x < 500 && n.y > 600 ? 200 : 0) - (n.x > 1450 && n.y < 200 ? 150 : 0);
    if (s > bs) { bs = s; best = n; }
  }
  const nb = nodes[pick(best.nb)];
  return { x: best.x, y: best.y, a: Math.atan2(nb.y - best.y, nb.x - best.x) };
}

// ---- spawning ------------------------------------------------------------------------------
function addRival(k) {
  const d = RIVALS[k % RIVALS.length];
  const s = safeSpot();
  // rivals are a foil, not a juggernaut: a bit slower than you, and easily distracted
  const v = makeVehicle('rival', { name: d.name, color: d.color, body: '#24212f', stripe: d.color, speedMul: 0.78, index: 20 + k, rivalIx: k });
  place(v, s.x, s.y, s.a);
  v.ghost = 1;
  vehicles.push(v);
  return v;
}
function addTraffic(k) {
  const d = TRAFFIC[k % TRAFFIC.length];
  const n = spawnNodes[(k * 5 + 3) % spawnNodes.length];
  const v = makeVehicle('traffic', { look: d.look, body: d.body, speedMul: 0.5 + rand() * 0.08 });
  if (d.look === 'van') Object.assign(v, { L: 44, Wd: 21, r: 16 });
  const nb = nodes[pick(n.nb)];
  place(v, n.x, n.y, Math.atan2(nb.y - n.y, nb.x - n.x));
  v.ai.tn = nb.id;
  v.ai.pn = n.id;
  vehicles.push(v);
  return v;
}
function addCop(atStation = true) {
  const st = places.police;
  let x = st.x, y = st.y, a = Math.PI;
  if (!atStation || vehicles.some(o => Math.hypot(o.x - x, o.y - y) < 40)) {
    const s = safeSpot(0.3);
    x = s.x; y = s.y; a = s.a;
  }
  const v = makeVehicle('cop', { look: 'cop', body: '#f4f4fa', L: 39, speedMul: 0.84, grip: 4.4, turn: 3.9 });
  place(v, x, y, a);
  v.ghost = 0.8;
  vehicles.push(v);
  return v;
}
function removeVehicle(v) {
  const i = vehicles.indexOf(v);
  if (i >= 0) vehicles.splice(i, 1);
}

// ---- pedestrians and props -------------------------------------------------------------------
const SKIN = ['#f1c7a3', '#d9a27a', '#a8714f', '#7a4b32', '#5a3624', '#ffd9b8'];
const HAIR = ['#2a1a12', '#5a3a1a', '#e8c25a', '#a02a2a', '#1a1a1a', '#c0c0c8', '#ff6fae', '#5ad1ff'];
const SHIRT = ['#ff5d5d', '#4dabff', '#ffd23f', '#4ce08a', '#c77dff', '#ff9f43', '#00d2d3', '#ff6bcb', '#f8fafc', '#a3e635'];
function makePeds() {
  for (let k = 0; k < 40; k++) {
    const L = walkLoops[k % walkLoops.length];
    peds.push({
      loop: L, s: fx() * loopLen(L), speed: 14 + fx() * 16, dir: fx() < 0.5 ? -1 : 1,
      x: 0, y: 0, ox: 0, oy: 0, vx: 0, vy: 0, state: 'walk', t: 0, hop: 0, face: 0, step: fx() * 6, cd: 0,
      skin: SKIN[k % SKIN.length], hair: HAIR[(k * 3) % HAIR.length], shirt: SHIRT[(k * 7) % SHIRT.length],
      pants: ['#2a2f4a', '#3a2a1a', '#1a3a4a', '#4a2a4a'][k % 4], hat: k % 5 === 0 ? SHIRT[(k * 3 + 1) % SHIRT.length] : null,
    });
  }
}
function makeProps() {
  for (const s of propSpots()) props.push({ ...s, r: s.kind === 'fruit' ? 16 : 9, broken: 0, wobble: 0, geyser: 0 });
}

// ---- capers ------------------------------------------------------------------------------------
function caperSlots() {
  if (mode === 'attract') return 2;
  const n = vehicles.filter(isCrook).length;
  return clamp(1 + Math.floor(n / 3), 1, 3);
}
function startCaper() {
  const used = new Set();
  for (const c of capers) { used.add(c.def.to); if (c.def.from) used.add(c.def.from); }
  const ok = CAPERS.filter(d => !capers.some(c => c.def.id === d.id) && !recent.includes(d.id) && !used.has(d.to) && !(d.from && used.has(d.from)));
  const pool = ok.length ? ok : CAPERS.filter(d => !capers.some(c => c.def.id === d.id));
  if (!pool.length) return;
  const def = pick(pool);
  const c = { def, state: 'ground', x: 0, y: 0, holder: null, truck: null, lockT: 0, pop: 0.6, noGrab: null, noGrabT: 0, age: 0 };
  if (def.item === 'truck') {
    const s = safeSpot();
    const t = makeVehicle('traffic', { look: 'truck', L: 46, Wd: 22, r: 17, speedMul: 0.5, caper: c });
    place(t, s.x, s.y, s.a);
    t.ai.tn = entryNodes(s.x + Math.cos(s.a) * 50, s.y + Math.sin(s.a) * 50)[0];
    vehicles.push(t);
    c.state = 'roaming';
    c.truck = t;
  } else {
    const p = places[def.from];
    c.x = p.x; c.y = p.y;
  }
  capers.push(c);
  recent.push(def.id);
  while (recent.length > 2) recent.shift();
  if (mode !== 'attract' || clock > 1) {
    const where = def.from ? places[def.from].name : 'somewhere in town';
    banner(def.title, def.item === 'truck' ? 'The ice-cream truck is out! Ram it to hijack it' : `${def.name} up for grabs at ${where}`, def.color);
  }
}

function grab(v, c) {
  c.state = 'carried';
  c.holder = v;
  c.lockT = 1.2;
  v.loot = c;
  addHeat(v, Math.max(0, 1.4 - v.heat) + 0.4);
  sound.coin();
  floater(v.x, v.y - 34, `GOT THE ${c.def.name.toUpperCase()}!`, c.def.color, 20);
  burst(v.x, v.y, c.def.color, 14);
  note(v, `You've got the ${c.def.name}! Drive it to ${places[c.def.to].name}`, 3);
  buzz(v, 60);
}

function hijack(v, truck) {
  const c = truck.caper;
  removeVehicle(truck);
  c.truck = null;
  grab(v, c);
  floater(truck.x, truck.y - 24, 'MY SPRINKLES!', '#ffffff', 16, 1.8);
  // the driver tumbles out, unhurt and furious
  const ax = truck.x - v.x, ay = truck.y - v.y, l = Math.hypot(ax, ay) || 1;
  drivers.push({
    x: truck.x, y: truck.y, vx: -ay / l * 170, vy: ax / l * 170, state: 'dive', t: 0.45, hop: 0, face: Math.atan2(ax, -ay), step: 0, life: 4,
    skin: '#f1c7a3', hair: '#5a3a1a', shirt: '#ffffff', pants: '#ff8fc7', hat: '#ff8fc7',
  });
  sound.steal();
}

function dropLoot(v, why) {
  const c = v.loot;
  if (!c) return;
  v.loot = null;
  c.holder = null;
  c.state = 'ground';
  const side = rand() < 0.5 ? 1 : -1;
  let x = v.x - Math.sin(v.a) * 34 * side, y = v.y + Math.cos(v.a) * 34 * side;
  if (blocked(x, y, 10)) { x = v.x; y = v.y; }
  c.x = x; c.y = y;
  c.pop = 0.6;
  c.noGrab = v;
  c.noGrabT = why === 'left' ? 0 : 1.4;
  floater(x, y - 26, 'DROPPED!', c.def.color, 16);
}

function deliver(v, c) {
  const p = places[c.def.to];
  const pay = award(v, 400 + 100 * stars(v), null);
  v.capers++;
  v.loot = null;
  if (v.role === 'rival') { v.ai.lazy = 3 + rand() * 2; v.ai.goal = pick(ramps); v.ai.caper = null; }
  capers = capers.filter(q => q !== c);
  caperWait = 2.5;
  sound.fanfare();
  confetti(p.x, p.y, 60);
  burst(p.x, p.y, c.def.color, 26);
  shake = Math.max(shake, 6);
  stamp(p.x, p.y - 40, `+${money(pay)}`, '#7cff6b');
  banner('CAPER COMPLETE!', `${v.name} delivered the ${c.def.name} to ${p.name}`, v.color);
  note(v, `CAPER COMPLETE! +${money(pay)}. Find the next one!`, 3);
  buzz(v, [80, 60, 120]);
}

function steal(thief, victim) {
  const c = victim.loot;
  victim.loot = null;
  thief.loot = c;
  c.holder = thief;
  c.lockT = 1.5;
  victim.spin = Math.max(victim.spin, 0.45);
  award(thief, 50, 'STOLEN!');
  addHeat(thief, 0.4);
  sound.steal();
  stamp(thief.x, thief.y - 30, 'STOLEN!', thief.color);
  note(thief, `You stole the ${c.def.name}! Take it to ${places[c.def.to].name}`, 3);
  note(victim, `${thief.name} stole the ${c.def.name}! Ram them to get it back`, 3);
  buzz(thief, 50);
  buzz(victim, 160);
}

function bust(v, cop) {
  if (v.heat < 1 || v.bustImmune > 0 || v.ghost > 0 || cop.stun > 0 || cop.onBreak > 0 || v.air > 0) return false;
  const fine = mode === 'play' ? Math.min(v.cash, FINE) : 0;
  v.cash -= fine;
  v.busts++;
  dropLoot(v, 'bust');
  v.heat = 0;
  v.spin = 1.2;
  v.spinDir = rand() < 0.5 ? 1 : -1;
  v.bustImmune = 3.2;
  cop.onBreak = 4.5;
  cop.ai.target = null;
  stamp(v.x, v.y - 30, 'BUSTED!', '#ff4060');
  if (fine) floater(v.x, v.y + 24, `TICKET -${money(fine)}`, '#ff8a8a', 16);
  sound.busted();
  shake = Math.max(shake, 5);
  note(v, fine ? `BUSTED! -${money(fine)} ticket. Shake it off!` : 'BUSTED! Shake it off and get back out there', 3);
  buzz(v, [200, 80, 200]);
  return true;
}

// ---- money, heat, notes ----------------------------------------------------------------------------
function award(v, base, label, color) {
  if (!isCrook(v) || mode === 'done') return 0;
  const mult = (1 + 0.25 * stars(v)) * (doubleOn() ? 2 : 1);
  const amt = Math.max(5, Math.round(base * mult / 5) * 5);
  v.cash += amt;
  if (label) floater(v.x, v.y - 30, `${label} +${money(amt)}`, color ?? v.color, 15);
  sound.coin();
  return amt;
}
function addHeat(v, k) {
  if (!isCrook(v) || mode === 'done') return;
  const before = stars(v);
  v.heat = Math.min(5, v.heat + k);
  v.heatT = 0;
  if (stars(v) > before && stars(v) >= 2 && v.role === 'player') note(v, `${'★'.repeat(stars(v))} heat! The cops are coming`, 2);
}
function note(v, text, secs) {
  if (v.role !== 'player') return;
  v.note = text;
  v.noteT = secs;
  v.phoneT = 0;
}
function buzz(v, ms) {
  if (v.role === 'player') vn.vibrate(v.id, ms);
}

// ---- effects -------------------------------------------------------------------------------------
function particle(o) {
  if (parts.length > 700) parts.shift();
  parts.push(Object.assign({ x: 0, y: 0, z: 0, vx: 0, vy: 0, vz: 0, life: 1, max: 1, kind: 'dot', color: '#fff', size: 3, rot: 0, vr: 0 }, o));
}
function burst(x, y, color, n) {
  for (let k = 0; k < n; k++) {
    const a = fx() * TAU, s = 80 + fx() * 220;
    particle({ x, y, vx: Math.cos(a) * s, vy: Math.sin(a) * s, life: 0.5, max: 0.5, kind: 'spark', color, size: 2 });
  }
}
function confetti(x, y, n) {
  const cols = ['#ff4fd8', '#00e5ff', '#ffd23f', '#7cff6b', '#ff8a3a', '#ffffff'];
  for (let k = 0; k < n; k++) {
    const a = fx() * TAU, s = 40 + fx() * 160;
    particle({ x, y, vx: Math.cos(a) * s, vy: Math.sin(a) * s, z: 10, vz: 200 + fx() * 260, life: 2.2, max: 2.2, kind: 'confetti', color: cols[k % cols.length], size: 4, rot: fx() * 6, vr: (fx() - 0.5) * 20 });
  }
}
function debris(x, y, kind, vx, vy) {
  const n = kind === 'fruit' ? 16 : 8;
  const cols = kind === 'fruit' ? ['#ff8a1a', '#ff3b3b', '#7cff6b', '#ffd23f', '#c77dff'] : kind === 'cone' ? ['#ff7a1a', '#ffffff'] : kind === 'news' ? ['#e8eef8', '#2f6fd6'] : ['#8a98a8', '#5d6b7a', '#e23b3b'];
  for (let k = 0; k < n; k++) {
    const a = fx() * TAU, s = 60 + fx() * 160;
    particle({
      x, y, vx: vx * 0.5 + Math.cos(a) * s, vy: vy * 0.5 + Math.sin(a) * s, z: 4, vz: 120 + fx() * 220,
      life: 1.6, max: 1.6, kind: kind === 'fruit' ? 'fruit' : 'shard', color: cols[k % cols.length], size: kind === 'fruit' ? 3 : 3, rot: fx() * 6, vr: (fx() - 0.5) * 16,
    });
  }
}
function smoke(x, y, n = 6, color = 'rgba(200,190,230,') {
  for (let k = 0; k < n; k++) {
    const a = fx() * TAU, s = 20 + fx() * 60;
    particle({ x, y, vx: Math.cos(a) * s, vy: Math.sin(a) * s, life: 0.7, max: 0.7, kind: 'smoke', color, size: 6 + fx() * 6 });
  }
}
function floater(x, y, text, color, size = 16, life = 1.3) {
  if (floaters.length > 40) floaters.shift();
  floaters.push({ x, y, text, color, size, life, max: life, stamp: false });
}
function stamp(x, y, text, color) {
  floaters.push({ x, y, text, color, size: 34, life: 1.5, max: 1.5, stamp: true, rot: (fx() - 0.5) * 0.3 });
}
function banner(text, sub, color) {
  banners.push({ text, sub, color, t: 0, dur: 3 });
  while (banners.length > 3) banners.shift();
}
function skid(v) {
  const bx = v.x - Math.cos(v.a) * v.L * 0.35, by = v.y - Math.sin(v.a) * v.L * 0.35;
  if (v.skid && (v.slide > 70 || v.boosting)) {
    const nx = -Math.sin(v.a) * v.Wd * 0.35, ny = Math.cos(v.a) * v.Wd * 0.35;
    if (skids.length > 500) skids.splice(0, 2);
    const a = v.boosting ? 0.25 : Math.min(0.4, v.slide / 600);
    skids.push([v.skid[0] + nx, v.skid[1] + ny, bx + nx, by + ny, a, 6]);
    skids.push([v.skid[0] - nx, v.skid[1] - ny, bx - nx, by - ny, a, 6]);
  }
  v.skid = [bx, by];
}

// ---- collisions -------------------------------------------------------------------------------------
function blocked(x, y, r) {
  for (const R of rects) if (x + r > R.x0 && x - r < R.x1 && y + r > R.y0 && y - r < R.y1) return true;
  for (const c of circles) if (Math.hypot(x - c.x, y - c.y) < c.r + r) return true;
  return false;
}
function hitStatic(v) {
  let hit = 0, hx = 0, hy = 0;
  const resolve = (nx, ny, pen) => {
    v.x += nx * pen; v.y += ny * pen;
    const vn_ = v.vx * nx + v.vy * ny;
    if (vn_ < 0) {
      v.vx -= 1.3 * vn_ * nx; v.vy -= 1.3 * vn_ * ny;
      v.vx *= 0.97; v.vy *= 0.97;
      if (-vn_ > hit) { hit = -vn_; hx = v.x - nx * v.r; hy = v.y - ny * v.r; }
    }
  };
  for (const R of rects) {
    if (v.x + v.r < R.x0 || v.x - v.r > R.x1 || v.y + v.r < R.y0 || v.y - v.r > R.y1) continue;
    const cx = clamp(v.x, R.x0, R.x1), cy = clamp(v.y, R.y0, R.y1);
    const dx = v.x - cx, dy = v.y - cy, d = Math.hypot(dx, dy);
    if (d >= v.r) continue;
    if (d > 0.01) { resolve(dx / d, dy / d, v.r - d); continue; }
    // the centre got inside: leave by the nearest side
    const l = v.x - R.x0, r = R.x1 - v.x, t = v.y - R.y0, b = R.y1 - v.y, m = Math.min(l, r, t, b);
    if (m === l) resolve(-1, 0, l + v.r); else if (m === r) resolve(1, 0, r + v.r);
    else if (m === t) resolve(0, -1, t + v.r); else resolve(0, 1, b + v.r);
  }
  for (const c of circles) {
    const dx = v.x - c.x, dy = v.y - c.y, d = Math.hypot(dx, dy);
    if (d < c.r + v.r && d > 0.01) resolve(dx / d, dy / d, c.r + v.r - d);
  }
  return hit > 0 ? { s: hit, x: hx, y: hy } : null;
}

function collidePair(a, b) {
  const dx = b.x - a.x, dy = b.y - a.y, d = Math.hypot(dx, dy), R = a.r + b.r;
  if (d >= R || d < 0.01) return;
  const nx = dx / d, ny = dy / d;
  const ma = a.look === 'truck' || a.look === 'van' ? 1.6 : 1, mb = b.look === 'truck' || b.look === 'van' ? 1.6 : 1;
  const pen = R - d;
  a.x -= nx * pen * mb / (ma + mb); a.y -= ny * pen * mb / (ma + mb);
  b.x += nx * pen * ma / (ma + mb); b.y += ny * pen * ma / (ma + mb);
  const rel = (a.vx - b.vx) * nx + (a.vy - b.vy) * ny;   // closing speed
  if (rel <= 0) return;
  const j = (1 + 0.55) * rel / (1 / ma + 1 / mb);
  a.vx -= j / ma * nx; a.vy -= j / ma * ny;
  b.vx += j / mb * nx; b.vy += j / mb * ny;
  if (rel > 60) bump(a, b, rel, a.x + nx * a.r, a.y + ny * a.r, nx, ny);
}

function bump(a, b, s, x, y, nx, ny) {
  if (s > 120) {
    sound.bonk(Math.min(1.6, s / 250));
    for (let k = 0; k < 6; k++) {
      const an = fx() * TAU, sp = 60 + fx() * 200;
      particle({ x, y, vx: Math.cos(an) * sp, vy: Math.sin(an) * sp, life: 0.35, max: 0.35, kind: 'spark', color: '#ffe9a0', size: 2 });
    }
    if (s > 220) { shake = Math.max(shake, 2.5); floater(x, y - 10, pick(['BONK!', 'CRUNCH!', 'BOINK!', 'WHAM!']), '#fff3c0', 15, 0.8); }
  }
  for (const [p, q, sign] of [[a, b, 1], [b, a, -1]]) {
    // cops
    if (p.role === 'cop' && isCrook(q)) {
      if (!bust(q, p) && q.heat < 1 && s > 160 && p.stun <= 0 && p.dizzyCd <= 0) {
        // a crook with no stars rammed a cop: the cop's dizzy, and you're wanted now
        p.stun = 1.1; p.dizzyCd = 2; p.spinDir = sign;
        addHeat(q, 0.9);
        award(q, 20, 'COP BONK!');
        sound.stun();
      }
    }
    if (p.role === 'cop' && q.role === 'cop' && s > 120 && p.dizzyCd <= 0) {
      p.stun = 1; p.dizzyCd = 2.5;
      floater(p.x, p.y - 22, pick(['OOF!', 'SORRY SARGE!', 'MY BAD!']), '#9cc8ff', 13, 1);
    }
    // the ice-cream truck
    if (q.caper && q.caper.state === 'roaming' && isCrook(p) && p.air <= 0 && p.spin <= 0) { hijack(p, q); return; }
    // steal the loot
    if (isCrook(p) && isCrook(q) && q.loot && !p.loot && q.loot.lockT <= 0 && s > 90 && p.spin <= 0 && p.ghost <= 0) {
      steal(p, q);
      return;
    }
    // traffic
    if (p.role === 'traffic' && isCrook(q) && s > 90 && p.spin <= 0 && !p.caper) {
      p.spin = 0.6; p.spinDir = sign;
      floater(p.x, p.y - 20, pick(['HEY!', 'WATCH IT!', 'MY CAR!', 'HONK HONK!']), '#ffffff', 13, 1);
      award(q, 10, 'FENDER BENDER');
      addHeat(q, 0.12);
    }
  }
  if (a.role === 'player') buzz(a, 30);
  if (b.role === 'player') buzz(b, 30);
}

// ---- driving ------------------------------------------------------------------------------------------
function drive(v, h) {
  if (v.air > 0) {
    v.x += v.vx * h; v.y += v.vy * h;
    return;
  }
  const inp = v.inp;
  let thr = clamp(inp.thr, 0, 1);
  const sp = Math.hypot(v.vx, v.vy);
  if (v.spin > 0) { v.a += v.spinDir * 9 * h; thr = 0; }
  else if (v.stun > 0) { v.a += v.spinDir * 7 * h; thr = 0; }
  else if (v.onBreak > 0 || v.leaving > 0 && v.role !== 'traffic') thr = 0;
  else if (inp.rev) v.a += v.spinDir * 1.8 * h;
  else if (thr > 0) {
    const diff = wrap(Math.atan2(inp.dy, inp.dx) - v.a);
    const k = v.turn * h * (0.6 + 0.4 * Math.min(1, sp / 140));
    v.a += clamp(diff, -k, k);
    if (Math.abs(diff) > 1.9) thr *= 0.3;
  }
  const fxv = Math.cos(v.a), fyv = Math.sin(v.a);
  let vf = v.vx * fxv + v.vy * fyv;
  let vl = -v.vx * fyv + v.vy * fxv;
  const surf = surfaceAt(v.x, v.y);
  const sm = surf === 'pond' ? 0.5 : surf === 'grass' ? 0.72 : 1;
  const heavy = v.loot?.def.item === 'truck' ? 0.9 : 1;
  const maxv = MAXV * v.speedMul * sm * heavy * (v.boosting ? BOOST_V : 1);
  if (inp.rev && v.spin <= 0 && v.stun <= 0) {
    vf = Math.max(-140, vf - ACC * h);
  } else {
    const want = thr * maxv;
    if (vf < want) vf = Math.min(want, vf + ACC * (v.boosting ? BOOST_A : 1) * h);
    else vf = Math.max(want, vf - (thr > 0 ? 700 : COAST) * h);
  }
  const grip = v.grip * (v.boosting ? 0.55 : 1) * (surf === 'road' ? 1 : 0.55) * (v.spin > 0 ? 0.25 : 1);
  vl *= Math.exp(-grip * h);
  v.vx = fxv * vf - fyv * vl;
  v.vy = fyv * vf + fxv * vl;
  v.x += v.vx * h;
  v.y += v.vy * h;
  v.slide = Math.abs(vl);
}

function steerTo(v, gx, gy, thrMax, direct = false) {
  let tx = gx, ty = gy, thr = thrMax;
  const sp = Math.hypot(v.vx, v.vy);
  if (!direct) {
    const st = routeStep(v.x, v.y, gx, gy);
    tx = st.x; ty = st.y;
    if (st.after && st.node !== undefined) {
      const a1 = Math.atan2(st.y - v.y, st.x - v.x), a2 = Math.atan2(st.after.y - st.y, st.after.x - st.x);
      const turn = Math.abs(wrap(a2 - a1));
      const d = Math.hypot(st.x - v.x, st.y - v.y);
      if (turn > 0.5 && sp > 120 + d * 1.25) thr = 0.1;
    }
  }
  v.inp.dx = tx - v.x;
  v.inp.dy = ty - v.y;
  v.inp.thr = thr;
}

function wander(v, dt, speed, lane) {
  const ai = v.ai;
  if (ai.tn < 0) {
    const e = entryNodes(v.x, v.y);
    let best = e[0], bd = -Infinity;
    for (const id of e) {
      const n = nodes[id];
      const d = (n.x - v.x) * Math.cos(v.a) + (n.y - v.y) * Math.sin(v.a);
      if (d > bd) { bd = d; best = id; }
    }
    ai.tn = best;
    ai.pn = -1;
  }
  const n = nodes[ai.tn];
  const from = ai.pn >= 0 ? nodes[ai.pn] : v;
  let dx = n.x - from.x, dy = n.y - from.y;
  const l = Math.hypot(dx, dy) || 1;
  dx /= l; dy /= l;
  const tx = n.x - dy * lane, ty = n.y + dx * lane;
  if (Math.hypot(tx - v.x, ty - v.y) < 30) {
    let opts = n.nb.filter(m => m !== ai.pn);
    if (!opts.length) opts = n.nb;
    ai.pn = ai.tn;
    ai.tn = pick(opts);
  }
  let thr = speed;
  // traffic waits for whoever is in front (but not forever)
  if (lane && ai.pushT <= 0) {
    const hx = Math.cos(v.a), hy = Math.sin(v.a);
    let blockedAhead = false;
    for (const o of vehicles) {
      if (o === v) continue;
      const rx = o.x - v.x, ry = o.y - v.y, d = Math.hypot(rx, ry);
      if (d < 56 && d > 1 && (rx * hx + ry * hy) / d > 0.82) { blockedAhead = true; break; }
    }
    if (blockedAhead) {
      thr = 0;
      ai.waitT += dt;
      if (ai.waitT > 1.4) { ai.pushT = 1.2; ai.waitT = 0; }
    } else ai.waitT = 0;
  }
  ai.pushT -= dt;
  v.inp.dx = tx - v.x;
  v.inp.dy = ty - v.y;
  v.inp.thr = thr;
}

function unstick(v, dt) {
  const ai = v.ai;
  if (ai.unstuck > 0) {
    ai.unstuck -= dt;
    v.inp.rev = true;
    return true;
  }
  v.inp.rev = false;
  const sp = Math.hypot(v.vx, v.vy);
  if (v.inp.thr > 0.5 && sp < 30 && v.spin <= 0 && v.stun <= 0 && v.onBreak <= 0) {
    ai.stuckT += dt;
    if (ai.stuckT > 0.9) { ai.stuckT = 0; ai.unstuck = 0.5; v.spinDir = rand() < 0.5 ? 1 : -1; }
  } else ai.stuckT = 0;
  return false;
}

// ---- the thinkers ------------------------------------------------------------------------------------
function thinkPlayer(v) {
  const p = vn.pad(v.id) ?? { x: 0, y: 0, a: false, b: false };
  const m = Math.hypot(p.x || 0, p.y || 0);
  if (m > 0.15) { v.inp.dx = p.x; v.inp.dy = p.y; }
  v.inp.thr = clamp((m - 0.15) / 0.6, 0, 1);
  v.inp.boost = !!p.a;
  const pressed = vn.presses(v.id);
  if (pressed.has('b')) honk(v);
}

function thinkRival(v, dt) {
  const ai = v.ai;
  if (unstick(v, dt)) return;
  ai.goalT -= dt;
  ai.lazyT -= dt;
  ai.lazy -= dt;
  if (ai.lazy > 0 && ai.goal && Math.hypot(ai.goal.x - v.x, ai.goal.y - v.y) < 40) ai.goal = pick(rand() < 0.6 ? ramps : spawnNodes);
  if (ai.lazyT <= 0) {
    ai.lazyT = 4 + rand() * 4;
    if (!v.loot && rand() < (mode === 'attract' ? 0.3 : 0.5)) { ai.lazy = 2.5 + rand() * 2.5; ai.goal = pick(rand() < 0.6 ? ramps : spawnNodes); ai.caper = null; }
  }
  if (ai.goalT <= 0 && ai.lazy <= 0) {
    ai.goalT = 0.7 + rand() * 0.6;
    ai.caper = null;
    ai.goal = null;
    if (v.loot) ai.goal = places[v.loot.def.to];
    else {
      let best = null, bd = Infinity;
      for (const c of capers) {
        let tx, ty, k = 1;
        if (c.state === 'ground') { tx = c.x; ty = c.y; }
        else if (c.state === 'roaming' && c.truck) { tx = c.truck.x; ty = c.truck.y; }
        else if (c.state === 'carried' && c.holder !== v) { tx = c.holder.x; ty = c.holder.y; k = 1.5; }
        else continue;
        const d = Math.hypot(tx - v.x, ty - v.y) * k;
        if (d < bd) { bd = d; best = c; }
      }
      ai.caper = best;
      if (!best) ai.goal = pick(spawnNodes);
    }
  }
  let gx, gy;
  const c = ai.caper;
  if (c && !v.loot) {
    if (c.state === 'ground') { gx = c.x; gy = c.y; }
    else if (c.state === 'roaming' && c.truck) { gx = c.truck.x; gy = c.truck.y; }
    else if (c.state === 'carried' && c.holder && c.holder !== v) { gx = c.holder.x + c.holder.vx * 0.25; gy = c.holder.y + c.holder.vy * 0.25; }
  }
  if (gx === undefined) {
    const g = v.loot ? places[v.loot.def.to] : ai.goal;
    if (!g) return;
    gx = g.x; gy = g.y;
    if (!v.loot && Math.hypot(gx - v.x, gy - v.y) < 40) ai.goalT = 0;
  }
  const close = Math.hypot(gx - v.x, gy - v.y) < 150;
  steerTo(v, gx, gy, 1, close);
  // boost down the straights, honk at cops that get close
  const aim = Math.abs(wrap(Math.atan2(v.inp.dy, v.inp.dx) - v.a));
  let copNear = null;
  for (const o of vehicles) if (o.role === 'cop' && o.stun <= 0 && Math.hypot(o.x - v.x, o.y - v.y) < 150) { copNear = o; break; }
  if (copNear && stars(v) >= 1 && v.stunCd <= 0 && rand() < 0.08) honk(v);
  v.inp.boost = (aim < 0.25 && v.fuel > 0.8 && Math.hypot(gx - v.x, gy - v.y) > 320 && rand() < 0.5) || (copNear && stars(v) >= 1 && aim < 0.6);
}

function thinkCop(v, dt) {
  const ai = v.ai;
  if (unstick(v, dt)) return;
  ai.targetT -= dt;
  if (ai.targetT <= 0) {
    ai.targetT = 0.8 + rand() * 0.5;
    let best = null, bs = -Infinity;
    for (const o of vehicles) {
      if (!isCrook(o) || o.heat < 1 || o.bustImmune > 0 || o.ghost > 0) continue;
      const chasers = vehicles.filter(q => q.role === 'cop' && q !== v && q.ai.target === o).length;
      const s = stars(o) * 220 + (o.loot ? 260 : 0) - Math.hypot(o.x - v.x, o.y - v.y) - chasers * 260;
      if (s > bs) { bs = s; best = o; }
    }
    ai.target = best;
  }
  const t = ai.target;
  if (t && (t.heat < 1 || t.bustImmune > 0 || !vehicles.includes(t))) ai.target = null;
  if (ai.target && v.onBreak <= 0) {
    const d = Math.hypot(t.x - v.x, t.y - v.y);
    const lead = Math.min(0.5, d / 600);
    steerTo(v, t.x + t.vx * lead, t.y + t.vy * lead, 1, d < 170);
    v.speedMul = 0.84;
  } else {
    wander(v, dt, 0.62, 0);
    v.speedMul = 0.84;
  }
}

function honk(v) {
  if (v.honkCd > 0) return;
  v.honkCd = 0.45;
  v.honkT = 0.4;
  sound.honk(v.index);
  for (const p of peds) {
    const d = Math.hypot(p.x - v.x, p.y - v.y);
    if (d < 140 && p.state === 'walk') {
      if (d < 80) dive(p, p.x - v.x, p.y - v.y, false);
      else { p.state = 'shake'; p.t = 0.5; }
    }
  }
  if (v.stunCd <= 0) {
    let spooked = 0;
    for (const o of vehicles) {
      if (o.role !== 'cop' || o.stun > 0 || o.onBreak > 0) continue;
      if (Math.hypot(o.x - v.x, o.y - v.y) < 175) {
        o.stun = 1.4;
        o.spinDir = rand() < 0.5 ? 1 : -1;
        floater(o.x, o.y - 22, pick(['YIKES!', 'WAAH!', '?!', 'EEP!']), '#9cc8ff', 15, 1);
        spooked++;
      }
    }
    if (spooked) {
      v.stunCd = 4;
      sound.stun();
      award(v, 15 * spooked, 'SPOOKED A COP');
      addHeat(v, 0.25);
    }
  }
}

// ---- pedestrians ------------------------------------------------------------------------------------
function dive(p, ax, ay, fromTruck) {
  // leap away from where the danger is heading, to whichever side is away from it
  const l = Math.hypot(ax, ay) || 1;
  p.state = 'dive';
  p.t = 0.45;
  p.vx = ax / l * 230;
  p.vy = ay / l * 230;
  p.face = Math.atan2(p.vy, p.vx);
  if (!fromTruck && fx() < 0.4) floater(p.x, p.y - 14, pick(['EEK!', 'WHOA!', 'YIPE!', 'AAH!', 'NOPE!']), '#ffffff', 12, 0.9);
  sound.eek();
}
function updatePeds(dt) {
  for (const p of peds) {
    p.cd -= dt;
    if (p.state === 'walk' || p.state === 'shake') {
      if (p.state === 'walk') p.s += p.dir * p.speed * dt;
      p.step += dt * 10;
      // drift back onto the sidewalk after a dive
      const ol = Math.hypot(p.ox, p.oy);
      if (ol > 0.5) {
        const k = Math.min(ol, 26 * dt) / ol;
        p.ox -= p.ox * k; p.oy -= p.oy * k;
      }
      if (p.state === 'shake') { p.t -= dt; p.hop = Math.abs(Math.sin(p.t * 20)) * 0.3; if (p.t <= 0) { p.state = 'walk'; p.hop = 0; } }
    } else if (p.state === 'dive') {
      p.t -= dt;
      p.ox += p.vx * dt; p.oy += p.vy * dt;
      p.hop = Math.sin(Math.PI * clamp(1 - p.t / 0.45, 0, 1));
      const ol = Math.hypot(p.ox, p.oy);
      if (ol > 75) { p.ox *= 75 / ol; p.oy *= 75 / ol; }
      if (p.t <= 0) { p.state = 'dazed'; p.t = 1.1; p.hop = 0; }
    } else if (p.state === 'dazed') {
      p.t -= dt;
      if (p.t <= 0) p.state = 'walk';
    }
    const [bx, by] = loopPoint(p.loop, p.s);
    const nx = bx + p.ox, ny = by + p.oy;
    if (p.state === 'walk') {
      const [ax, ay] = loopPoint(p.loop, p.s + p.dir * 2);
      p.face = Math.atan2(ay - by, ax - bx);
      if (Math.hypot(p.ox, p.oy) > 2) p.face = Math.atan2(-p.oy, -p.ox);
    }
    p.x = nx; p.y = ny;
    if (p.state !== 'walk' && p.state !== 'shake') continue;
    // danger! a car is coming
    for (const v of vehicles) {
      if (v.air > 0) continue;
      const sp = Math.hypot(v.vx, v.vy);
      if (sp < 50) continue;
      const rx = p.x - v.x, ry = p.y - v.y, d = Math.hypot(rx, ry);
      const reach = 24 + sp * 0.13;
      if (d > reach) continue;
      if ((rx * v.vx + ry * v.vy) < 0 && d > 18) continue;   // it's going away
      // dive sideways relative to the car's path
      const side = (v.vx * ry - v.vy * rx) >= 0 ? 1 : -1;
      dive(p, -v.vy / sp * side + rx / (d || 1) * 0.5, v.vx / sp * side + ry / (d || 1) * 0.5, false);
      if (isCrook(v) && p.cd <= 0 && v.nearCd <= 0) {
        award(v, 10, 'NEAR MISS');
        addHeat(v, 0.06);
        v.nearCd = 0.5;
      }
      p.cd = 2;
      break;
    }
  }
}

// ---- props -------------------------------------------------------------------------------------------
function updateProps(dt) {
  for (const p of props) {
    p.wobble = Math.max(0, p.wobble - dt * 3);
    if (p.geyser > 0) {
      p.geyser -= dt;
      for (let k = 0; k < 2; k++) particle({ x: p.x, y: p.y, vx: (fx() - 0.5) * 40, vy: (fx() - 0.5) * 40, z: 2, vz: 260 + fx() * 140, life: 1, max: 1, kind: 'water', color: '#8fd8ff', size: 2.5 });
    }
    if (p.broken > 0) { p.broken -= dt; continue; }
    for (const v of vehicles) {
      if (v.air > 0) continue;
      const d = Math.hypot(p.x - v.x, p.y - v.y);
      if (d > p.r + v.r - 3) continue;
      const sp = Math.hypot(v.vx, v.vy);
      if (sp < 70) { p.wobble = 1; continue; }
      p.broken = 14;
      debris(p.x, p.y, p.kind, v.vx, v.vy);
      if (p.kind === 'hydrant') p.geyser = 2.5;
      v.vx *= 0.86; v.vy *= 0.86;
      sound.smash(p.kind);
      if (isCrook(v)) {
        v.smashes++;
        award(v, p.kind === 'fruit' ? 25 : 15, p.kind === 'fruit' ? 'FRUIT SALAD!' : p.kind === 'hydrant' ? 'SPLASH!' : 'SMASH!');
        addHeat(v, p.kind === 'fruit' ? 0.3 : 0.2);
      } else if (v.role === 'cop' && v.dizzyCd <= 0) {
        v.stun = 0.6; v.dizzyCd = 2;
        floater(v.x, v.y - 22, 'OOPS!', '#9cc8ff', 13, 1);
      }
      break;
    }
  }
}

// ---- the world tick -------------------------------------------------------------------------------------
function rivalTarget() {
  const humans = players.size;
  if (mode === 'attract') return 4;
  return humans <= 2 ? 2 : humans <= 7 ? 1 : 0;
}

let manageT = 0;
function manage(dt) {
  manageT -= dt;
  if (manageT > 0) return;
  manageT = 0.5;
  // rivals
  const rv = vehicles.filter(v => v.role === 'rival' && v.leaving <= 0);
  const want = rivalTarget();
  if (rv.length < want) {
    const used = new Set(rv.map(v => v.rivalIx));
    const k = [0, 1, 2, 3].find(i => !used.has(i));
    if (k !== undefined) addRival(k);
  } else if (rv.length > want) {
    const v = rv.find(q => !q.loot) ?? rv[0];
    if (v.loot) dropLoot(v, 'left');
    v.leaving = 0.8;
    floater(v.x, v.y - 28, `${v.name} heads home`, v.color, 14, 1.4);
  }
  // cops: more heat, more cops
  const crooks = vehicles.filter(isCrook);
  const totalStars = crooks.reduce((s, v) => s + stars(v), 0);
  const maxCops = Math.min(8, 3 + Math.ceil(crooks.length / 3));
  const wantCops = clamp(1 + Math.round(totalStars * 0.7), 1, maxCops);
  const cops = vehicles.filter(v => v.role === 'cop' && v.leaving <= 0);
  if (cops.length < wantCops) addCop(cops.length % 2 === 0);
  else if (cops.length > wantCops) {
    const idle = cops.find(c => !c.ai.target);
    if (idle) idle.leaving = 0.8;
  }
  // capers
  if (caperWait <= 0 && capers.length < caperSlots()) { startCaper(); caperWait = 1.5; }
}

function update(dt) {
  clock += dt;
  pulse = Math.max(0, pulse - dt * 2.5);
  shake = Math.max(0, shake - dt * 12);
  caperWait -= dt;
  if (mode === 'play') {
    const before = Math.ceil(ROUND - roundT);
    roundT += dt;
    const after = Math.ceil(ROUND - roundT);
    if (after !== before && after <= 10 && after > 0) sound.tick10();
    if (before > DOUBLE_LAST && after <= DOUBLE_LAST) { banner('LAST CALL: DOUBLE CASH!', 'Everything pays double until sunrise', '#ffd23f'); sound.go(); }
    if (roundT >= ROUND || vn.timeLeft() < 1.5) finish();
  } else if (mode === 'done') doneT += dt;
  manage(dt);

  // brains
  for (const v of vehicles) {
    v.honkCd -= dt; v.honkT -= dt; v.stunCd -= dt; v.nearCd -= dt; v.rampCd -= dt; v.dizzyCd -= dt;
    v.spin = Math.max(0, v.spin - dt);
    v.stun = Math.max(0, v.stun - dt);
    v.onBreak = Math.max(0, v.onBreak - dt);
    v.ghost = Math.max(0, v.ghost - dt);
    v.bustImmune = Math.max(0, v.bustImmune - dt);
    v.noteT -= dt;
    if (v.role === 'player') { if (mode !== 'done') thinkPlayer(v); else v.inp.thr = 0; }
    else if (v.role === 'rival') thinkRival(v, dt);
    else if (v.role === 'cop') thinkCop(v, dt);
    else { if (!unstick(v, dt)) wander(v, dt, v.caper ? 0.55 : 1, 17); }
    // boost fuel
    if (v.inp.boost && !v.boostLock && v.fuel > 0 && v.air <= 0 && v.spin <= 0) {
      if (!v.boosting) { sound.boost(); smoke(v.x - Math.cos(v.a) * 16, v.y - Math.sin(v.a) * 16, 4); }
      v.boosting = true;
      v.fuel -= dt * BOOST_DRAIN;
      if (v.fuel <= 0) { v.fuel = 0; v.boostLock = true; }
    } else {
      v.boosting = false;
      v.fuel = Math.min(1, v.fuel + dt * BOOST_FILL);
      if (v.fuel > 0.35) v.boostLock = false;
    }
    if (v.boosting) {
      const bx = v.x - Math.cos(v.a) * v.L * 0.55, by = v.y - Math.sin(v.a) * v.L * 0.55;
      for (let k = 0; k < 2; k++) particle({ x: bx, y: by, vx: -Math.cos(v.a) * 120 + (fx() - 0.5) * 60, vy: -Math.sin(v.a) * 120 + (fx() - 0.5) * 60, life: 0.3, max: 0.3, kind: 'flame', color: k ? '#ffb347' : '#ff4fd8', size: 5 });
    }
    // heat
    if (isCrook(v)) {
      v.heatT += dt;
      if (v.loot) v.heat = Math.min(5, v.heat + dt * 0.09);
      else if (v.heatT > 3) {
        const chased = vehicles.some(o => o.role === 'cop' && o.ai.target === v && Math.hypot(o.x - v.x, o.y - v.y) < 300);
        if (!chased) v.heat = Math.max(0, v.heat - dt * 0.16);
      }
    }
  }

  // physics in small steps, so nothing tunnels through a wall in a slow frame
  const steps = Math.max(1, Math.ceil(dt / (1 / 60)));
  const h = dt / steps;
  for (let s = 0; s < steps; s++) {
    for (const v of vehicles) {
      drive(v, h);
      const hit = hitStatic(v);
      if (hit && hit.s > 170 && v.air <= 0) {
        sound.bonk(Math.min(1.4, hit.s / 300));
        for (let k = 0; k < 5; k++) {
          const a = fx() * TAU, sp = 60 + fx() * 160;
          particle({ x: hit.x, y: hit.y, vx: Math.cos(a) * sp, vy: Math.sin(a) * sp, life: 0.3, max: 0.3, kind: 'spark', color: '#ffe9a0', size: 2 });
        }
        if (v.role === 'cop' && v.dizzyCd <= 0 && hit.s > 220) {
          v.stun = 0.8; v.dizzyCd = 2.5;
          floater(v.x, v.y - 22, pick(['OOPS!', 'MY HAT!', 'WHOOPS!']), '#9cc8ff', 13, 1);
        }
        if (v.role === 'player') buzz(v, 40);
      }
    }
    for (let i = 0; i < vehicles.length; i++) {
      const a = vehicles[i];
      if (a.air > 0 || a.leaving > 0) continue;
      for (let j = i + 1; j < vehicles.length; j++) {
        const b = vehicles[j];
        if (b.air > 0 || b.leaving > 0) continue;
        if ((a.ghost > 0 || b.ghost > 0) && !(a.role === 'traffic' && b.role === 'traffic')) continue;
        collidePair(a, b);
      }
    }
  }

  // air, ramps, splashes, skids
  for (const v of vehicles) {
    if (v.air > 0) {
      v.air -= dt;
      if (v.air <= 0) {
        v.air = 0;
        sound.land();
        smoke(v.x, v.y, 8);
        shake = Math.max(shake, 2);
        if (isCrook(v)) {
          const pay = 10 + v.airMax * 90 * (v.airSpin ? 1.5 : 1);
          award(v, pay, v.airSpin ? 'SPIN JUMP!' : 'BIG AIR!');
          addHeat(v, 0.1);
          v.bestAir = Math.max(v.bestAir, v.airMax);
        }
        v.airSpin = 0;
      }
    } else if (v.rampCd <= 0) {
      for (const rp of ramps) {
        if (Math.abs(v.x - rp.x) < rp.w / 2 + 4 && Math.abs(v.y - rp.y) < rp.h / 2) {
          const along = rp.horiz ? Math.abs(v.vx) : Math.abs(v.vy);
          v.rampCd = 0.6;
          if (along > 150 && v.spin <= 0) {
            v.air = v.airMax = clamp(along / MAXV * 0.75, 0.4, 1.25);
            v.airSpin = v.boosting ? (rand() < 0.5 ? 1 : -1) : 0;
            sound.jump();
            if (isCrook(v)) floater(v.x, v.y - 30, 'WHEEE!', '#fff3c0', 14, 0.7);
          }
        }
      }
    }
    if (v.air <= 0 && surfaceAt(v.x, v.y) === 'pond' && Math.hypot(v.vx, v.vy) > 60) {
      sound.splash();
      if (fx() < 0.5) particle({ x: v.x, y: v.y, vx: (fx() - 0.5) * 120, vy: (fx() - 0.5) * 120, z: 2, vz: 120 + fx() * 120, life: 0.7, max: 0.7, kind: 'water', color: '#8fd8ff', size: 2.5 });
    }
    if (v.air <= 0) skid(v); else v.skid = null;
    if (v.leaving > 0) {
      v.leaving -= dt;
      if (v.leaving <= 0) { smoke(v.x, v.y, 10); v.leaving = -1; }
    }
  }
  for (const v of vehicles.filter(q => q.leaving < 0)) removeVehicle(v);

  // capers: grabs, deliveries
  for (const c of capers) {
    c.age += dt;
    c.pop = Math.max(0, c.pop - dt);
    c.lockT = Math.max(0, c.lockT - dt);
    c.noGrabT -= dt;
    if (c.state === 'ground') {
      for (const v of vehicles) {
        if (!isCrook(v) || v.loot || v.air > 0 || v.spin > 0 || v.leaving > 0) continue;
        if (c.noGrab === v && c.noGrabT > 0) continue;
        if (Math.hypot(v.x - c.x, v.y - c.y) < 32) { grab(v, c); break; }
      }
    } else if (c.state === 'carried') {
      const v = c.holder;
      const p = places[c.def.to];
      if (Math.hypot(v.x - p.x, v.y - p.y) < 46 && v.air <= 0) deliver(v, c);
    }
  }
  sound.jingle = capers.some(c => c.def.item === 'truck');
  sound.chase = vehicles.filter(v => v.role === 'cop' && v.ai.target && v.onBreak <= 0).length;
  sound.heat = Math.max(0, ...vehicles.filter(isCrook).map(stars));

  updatePeds(dt);
  updateProps(dt);
  for (const d of drivers) {
    d.life -= dt;
    if (d.state === 'dive') {
      d.t -= dt;
      d.x += d.vx * dt; d.y += d.vy * dt;
      d.hop = Math.sin(Math.PI * clamp(1 - d.t / 0.45, 0, 1));
      if (d.t <= 0) { d.state = 'shake'; d.hop = 0; d.face += Math.PI; }
    }
  }
  for (let i = drivers.length - 1; i >= 0; i--) if (drivers[i].life <= 0) drivers.splice(i, 1);

  // particles
  for (const p of parts) {
    p.life -= dt;
    p.x += p.vx * dt; p.y += p.vy * dt;
    p.rot += p.vr * dt;
    if (p.kind === 'spark' || p.kind === 'flame' || p.kind === 'smoke') { p.vx *= 1 - dt * 3; p.vy *= 1 - dt * 3; }
    else {
      p.vz -= (p.kind === 'confetti' ? 220 : 700) * dt;
      p.z += p.vz * dt;
      if (p.kind === 'confetti') { p.vx *= 1 - dt * 1.5; p.vy *= 1 - dt * 1.5; if (p.vz < -60) p.vz = -60; }
      if (p.z < 0) { p.z = 0; p.vz *= -0.3; p.vx *= 0.5; p.vy *= 0.5; p.vr *= 0.5; }
    }
  }
  for (let i = parts.length - 1; i >= 0; i--) if (parts[i].life <= 0) parts.splice(i, 1);
  for (const f of floaters) { f.life -= dt; if (!f.stamp) f.y -= dt * 26; }
  for (let i = floaters.length - 1; i >= 0; i--) if (floaters[i].life <= 0) floaters.splice(i, 1);
  for (const s of skids) s[5] -= dt;
  while (skids.length && skids[0][5] <= 0) skids.shift();
  for (const r of rockets) {
    r.t -= dt;
    r.y += r.vy * dt;
    if (r.t <= 0) {
      r.done = true;
      sound.firework();
      for (let k = 0; k < 36; k++) {
        const a = k / 36 * TAU, s = 90 + fx() * 70;
        particle({ x: r.x, y: r.y, vx: Math.cos(a) * s, vy: Math.sin(a) * s, life: 1.1, max: 1.1, kind: 'spark', color: r.color, size: 2.5 });
      }
    }
  }
  for (let i = rockets.length - 1; i >= 0; i--) if (rockets[i].done) rockets.splice(i, 1);
  if (banners.length) { banners[0].t += dt; if (banners[0].t > banners[0].dur) banners.shift(); }

  // phones
  for (const v of players.values()) phoneTick(v, dt);
  sound.tick(dt);
}

function phoneTick(v, dt) {
  v.phoneT -= dt;
  if (v.phoneT > 0) return;
  v.phoneT = 0.8;
  let text;
  if (mode === 'done') text = v.note;
  else if (v.noteT > 0) text = v.note;
  else if (v.loot) text = `${v.loot.def.name} on board! Drive to ${places[v.loot.def.to].name}`;
  else {
    const st = stars(v);
    text = `${money(v.cash)}${st ? ' · ' + '★'.repeat(st) : ''} · ${HINTS[Math.floor(clock / 6) % HINTS.length]}`;
  }
  text = text.slice(0, 80);
  if (text !== v.lastPhone) {
    v.lastPhone = text;
    vn.toPhone(v.id, { text });
  }
}

function finish() {
  if (mode === 'done') return;
  mode = 'done';
  doneT = 0;
  const all = new Map(departed);
  for (const v of players.values()) all.set(v.id, v);
  const humans = [...all.values()].sort((a, b) => b.cash - a.cash || b.capers - a.capers);
  const top = humans[0];
  const bits = [];
  if (top && top.cash > 0) {
    bits.push(top.capers
      ? `${money(top.cash)} and ${top.capers} caper${top.capers === 1 ? '' : 's'}: legend of the night!`
      : `${money(top.cash)} of pure mayhem: legend of the night!`);
    const rival = vehicles.filter(v => v.role === 'rival').sort((a, b) => b.cash - a.cash)[0];
    if (rival && rival.cash > top.cash) bits.push(`(but ${rival.name} made ${money(rival.cash)}!)`);
    const airy = humans.filter(h => h.bestAir >= 0.7).sort((a, b) => b.bestAir - a.bestAir)[0];
    if (airy && humans.length > 1) bits.push(`Biggest air: ${airy.name}`);
    const nabbed = humans.filter(h => h.busts >= 2).sort((a, b) => b.busts - a.busts)[0];
    if (nabbed) bits.push(`Most busted: ${nabbed.name} (${nabbed.busts}×)`);
  } else bits.push('A quiet night in Caper City. The donuts are safe, for now.');
  let message = bits.join(' · ');
  while (message.length > 120 && bits.length > 1) { bits.pop(); message = bits.join(' · '); }
  vn.end({
    winner: top && top.cash > 0 ? top.name.slice(0, 40) : undefined,
    message: message.slice(0, 120),
    scores: humans.slice(0, 16).map(h => ({ name: h.name, score: money(h.cash), color: h.color })),
  });
  sound.sunrise();
  humans.forEach((h, i) => {
    const v = players.get(h.id);
    if (v) { note(v, `Sunrise! You finished #${i + 1} with ${money(h.cash)}`, 99); v.phoneT = 0; }
  });
}

// ---- SDK wiring -----------------------------------------------------------------------------------------
function textColor(c) {
  const n = parseInt(c.slice(1), 16);
  const l = 0.3 * (n >> 16) + 0.59 * ((n >> 8) & 255) + 0.11 * (n & 255);
  return l > 200 ? '#2a2733' : 'rgba(255,255,255,0.85)';
}

vn.onJoin(p => {
  if (players.has(p.id)) return;
  const s = safeSpot();
  const v = makeVehicle('player', {
    id: p.id, name: String(p.name ?? 'Driver').slice(0, 14), color: p.color, body: p.color, stripe: textColor(p.color),
    index: p.index ?? playerSeq++,
  });
  place(v, s.x, s.y, s.a);
  v.ghost = 2;
  const back = departed.get(p.id);
  if (back && mode === 'play') {   // welcome back: your cash waited for you
    Object.assign(v, { cash: back.cash, capers: back.capers, busts: back.busts, bestAir: back.bestAir });
    departed.delete(p.id);
  }
  players.set(p.id, v);
  vehicles.push(v);
  confetti(s.x, s.y, 18);
  floater(s.x, s.y - 30, mode === 'play' ? `${v.name} JUMPED IN!` : `${v.name} is here!`, v.color, 17, 1.6);
  if (started) sound.coin();
  note(v, mode === 'done' ? 'The sun is up! Catch the next round' : 'Stick = drive · Boost = zoom · Honk spooks cops', 4);
});

vn.onLeave(p => {
  const v = players.get(p.id);
  if (!v) return;
  dropLoot(v, 'left');
  players.delete(p.id);
  departed.set(p.id, { id: v.id, name: v.name, color: v.color, cash: v.cash, capers: v.capers, busts: v.busts, bestAir: v.bestAir });
  smoke(v.x, v.y, 10);
  removeVehicle(v);
});

vn.onStart(() => {
  started = true;
  mode = 'play';
  roundT = 0;
  sound.start();
  sound.go();
  // a fresh night: everyone's numbers start from zero, and new capers go out
  for (const v of vehicles) {
    if (!isCrook(v)) continue;
    Object.assign(v, { cash: 0, capers: 0, busts: 0, smashes: 0, bestAir: 0, heat: 0, loot: null, bustImmune: 0 });
  }
  departed.clear();
  for (const c of capers) if (c.truck) removeVehicle(c.truck);
  capers = [];
  caperWait = 0;
  for (const v of vehicles) if (v.role === 'cop') { v.ai.target = null; v.onBreak = 0; }
  banner('MIDNIGHT IN CAPER CITY', 'Pull off capers, cause mayhem, stack cash before sunrise!', '#ff4fd8');
  manageT = 0;
});

vn.onEnd(() => sound.stop());

vn.onReact((emoji, name, player) => {
  const v = player ? players.get(player.id) : null;
  const x = v ? v.x : 200 + fx() * (W - 400);
  const cols = ['#ff4fd8', '#00e5ff', '#ffd23f', '#7cff6b', '#ff8a3a', '#c77dff'];
  rockets.push({ x, y: v ? v.y : 300 + fx() * 300, vy: -260, t: 0.7 + fx() * 0.3, color: v ? v.color : cols[Math.floor(fx() * cols.length)] });
  if (rockets.length > 12) rockets.shift();
});

vn.onBeat(() => { pulse = 1; });

// ---- drawing -------------------------------------------------------------------------------------------
const c = vn.canvas({ background: '#07060f' });
let cityCv = null, cityScale = 0;
let view = { s: 1, ox: 0, oy: 0 };

function fitView() {
  const s = Math.min(c.width / W, c.height / H);
  view = { s, ox: (c.width - W * s) / 2, oy: (c.height - H * s) / 2 };
  const want = clamp(Math.round(s * c.dpr * 4) / 4, 0.5, 2);
  if (want !== cityScale) { cityScale = want; cityCv = renderCity(want); }
}

function draw(t) {
  const g = c.ctx;
  fitView();
  g.setTransform(c.dpr, 0, 0, c.dpr, 0, 0);
  g.fillStyle = '#07060f';
  g.fillRect(0, 0, c.width, c.height);
  const sx = shake ? (fx() - 0.5) * shake * 2 : 0, sy = shake ? (fx() - 0.5) * shake * 2 : 0;
  g.setTransform(c.dpr * view.s, 0, 0, c.dpr * view.s, c.dpr * (view.ox + sx), c.dpr * (view.oy + sy));
  g.imageSmoothingEnabled = true;
  g.drawImage(cityCv, 0, 0, W, H);

  drawAmbient(g, t);
  drawSkids(g);
  drawBeacons(g, t, false);
  for (const p of props) if (p.broken <= 0) drawProp(g, p, t);
  for (const p of peds) if (p.state !== 'dive') drawPed(g, p, t);
  drawGroundLoot(g, t);
  drawLights(g, t);
  const ground = vehicles.filter(v => v.air <= 0), flying = vehicles.filter(v => v.air > 0);
  for (const v of ground) drawCar(g, v, t);
  for (const p of peds) if (p.state === 'dive') drawPed(g, p, t);
  for (const d of drivers) { g.globalAlpha = clamp(d.life, 0, 1); drawPed(g, d, t); g.globalAlpha = 1; }
  drawParticles(g);
  for (const v of flying) drawCar(g, v, t);
  drawBeacons(g, t, true);
  drawTags(g, t);
  drawFloaters(g);
  drawSky(g, t);
  drawHud(g, t);
}

function drawAmbient(g, t) {
  // harbour shimmer
  g.save();
  g.globalCompositeOperation = 'lighter';
  g.strokeStyle = 'rgba(120,180,255,0.10)';
  g.lineWidth = 2;
  for (let k = 0; k < 14; k++) {
    const y = HARB.y0 + 20 + k * 24;
    const x = ((k * 137 + t * (12 + k % 3 * 6)) % (HARB.x1 + 80)) - 40;
    g.beginPath(); g.moveTo(x, y); g.lineTo(x + 40, y); g.stroke();
  }
  // fountain spray
  for (let k = 0; k < 18; k++) {
    const a = k / 18 * TAU + t * 0.6, ph = (t * 1.3 + k * 0.37) % 1;
    const r = 6 + ph * 24;
    g.fillStyle = `rgba(160,220,255,${0.6 * (1 - ph)})`;
    g.beginPath(); g.arc(FOUNTAIN.x + Math.cos(a) * r, FOUNTAIN.y + Math.sin(a) * r, 2, 0, TAU); g.fill();
  }
  // landmark signs breathe (and kick on the beat when the host is listening)
  const k0 = 0.1 + 0.05 * Math.sin(t * 2) + pulse * 0.25;
  g.globalAlpha = k0;
  for (const b of blocks) {
    if (!b.color || b.kind === 'plaza' || b.kind === 'park') continue;
    g.drawImage(glow(b.color, 64), b.cx - 110, b.by1 - 24 - 40, 220, 80);
  }
  g.restore();
  // pond ripples
  g.strokeStyle = 'rgba(140,210,255,0.25)';
  g.lineWidth = 1.5;
  for (let k = 0; k < 2; k++) {
    const ph = (t * 0.4 + k * 0.5) % 1;
    g.globalAlpha = 1 - ph;
    g.beginPath(); g.ellipse(POND.x - 10, POND.y + 4, 8 + ph * 40, 5 + ph * 24, 0, 0, TAU); g.stroke();
  }
  g.globalAlpha = 1;
}

function drawSkids(g) {
  g.lineCap = 'round';
  g.lineWidth = 3.5;
  for (const s of skids) {
    g.strokeStyle = `rgba(0,0,0,${s[4] * Math.min(1, s[5] / 2)})`;
    g.beginPath(); g.moveTo(s[0], s[1]); g.lineTo(s[2], s[3]); g.stroke();
  }
}

function caperPos(cp) {
  if (cp.state === 'ground') return [cp.x, cp.y];
  if (cp.state === 'roaming' && cp.truck) return [cp.truck.x, cp.truck.y];
  if (cp.state === 'carried' && cp.holder) return [cp.holder.x, cp.holder.y];
  return null;
}

function drawBeacons(g, t, beams) {
  for (const cp of capers) {
    // where it's going: only once someone has it
    if (cp.state === 'carried') {
      const p = places[cp.def.to];
      const col = cp.holder?.color ?? cp.def.color;
      if (!beams) {
        for (let k = 0; k < 3; k++) {
          const ph = (t * 0.8 + k / 3) % 1;
          g.strokeStyle = alpha(cp.def.color, 0.8 * (1 - ph));
          g.lineWidth = 4;
          g.beginPath(); g.arc(p.x, p.y, 16 + ph * 42, 0, TAU); g.stroke();
        }
        g.fillStyle = alpha(cp.def.color, 0.18);
        g.beginPath(); g.arc(p.x, p.y, 44, 0, TAU); g.fill();
        g.strokeStyle = col;
        g.lineWidth = 3;
        g.setLineDash([8, 6]);
        g.lineDashOffset = -t * 30;
        g.beginPath(); g.arc(p.x, p.y, 46, 0, TAU); g.stroke();
        g.setLineDash([]);
      } else {
        g.save();
        g.globalCompositeOperation = 'lighter';
        const grad = g.createLinearGradient(0, p.y - 170, 0, p.y);
        grad.addColorStop(0, alpha(cp.def.color, 0));
        grad.addColorStop(1, alpha(cp.def.color, 0.35));
        g.fillStyle = grad;
        g.fillRect(p.x - 16, p.y - 170, 32, 170);
        g.restore();
        outlinedText(g, `DROP: ${p.name}`, clamp(p.x, 110, W - 110), p.y - 62 + Math.sin(t * 3) * 3, 15, cp.def.color);
      }
    } else if (cp.state === 'ground' && beams) {
      g.save();
      g.globalCompositeOperation = 'lighter';
      const grad = g.createLinearGradient(0, cp.y - 200, 0, cp.y);
      grad.addColorStop(0, alpha(cp.def.color, 0));
      grad.addColorStop(1, alpha(cp.def.color, 0.45));
      g.fillStyle = grad;
      g.fillRect(cp.x - 12, cp.y - 200, 24, 200);
      g.restore();
    }
  }
}

function drawGroundLoot(g, t) {
  for (const cp of capers) {
    if (cp.state !== 'ground') continue;
    const pop = cp.pop > 0 ? Math.sin((1 - cp.pop / 0.6) * Math.PI) * 30 : 0;
    const bob = Math.sin(t * 4 + cp.age) * 3;
    g.save();
    g.globalCompositeOperation = 'lighter';
    g.globalAlpha = 0.7 + 0.3 * Math.sin(t * 5);
    g.drawImage(glow(cp.def.color, 48), cp.x - 48, cp.y - 48, 96, 96);
    g.restore();
    g.strokeStyle = alpha(cp.def.color, 0.9);
    g.lineWidth = 3;
    g.beginPath(); g.arc(cp.x, cp.y, 26 + Math.sin(t * 6) * 2, 0, TAU); g.stroke();
    g.save();
    g.translate(cp.x, cp.y - 6 + bob - pop);
    drawItem(g, cp.def.item, cp.def.item === 'truck' ? 46 : 34, t);
    g.restore();
  }
}

function drawLights(g, t) {
  g.save();
  g.globalCompositeOperation = 'lighter';
  const cone = headlightCone();
  for (const v of vehicles) {
    const lift = v.air > 0 ? Math.sin(Math.PI * (1 - v.air / v.airMax)) : 0;
    if (lift > 0.3) continue;
    g.save();
    g.translate(v.x, v.y);
    g.rotate(v.a);
    g.globalAlpha = v.role === 'traffic' ? 0.6 : 0.9;
    g.drawImage(cone, v.L / 2 - 2, -55, 150, 110);
    g.restore();
    if (v.role === 'cop') {
      const on = Math.floor(t * 8) % 2;
      const chasing = v.ai.target && v.onBreak <= 0;
      g.globalAlpha = chasing ? 0.9 : 0.45;
      g.drawImage(glow(on ? '#ff2a4a' : '#2a6bff', 40), v.x - 40, v.y - 40, 80, 80);
    }
    if (v.loot) {
      g.globalAlpha = 0.55;
      g.drawImage(glow(v.loot.def.color, 50), v.x - 50, v.y - 50, 100, 100);
    }
    g.globalAlpha = 1;
  }
  g.restore();
}

function drawCar(g, v, t) {
  const lift = v.air > 0 ? Math.sin(Math.PI * (1 - v.air / v.airMax)) : 0;
  const sc = 1 + lift * 0.45;
  const fade = v.leaving > 0 ? v.leaving / 0.8 : 1;
  const blink = v.ghost > 0 && Math.floor(t * 12) % 2 === 0;
  g.save();
  g.globalAlpha = fade * (blink ? 0.45 : 1);
  // shadow
  g.fillStyle = 'rgba(0,0,0,0.45)';
  g.save();
  g.translate(v.x + 4 + lift * 16, v.y + 6 + lift * 22);
  g.rotate(v.a);
  g.beginPath(); g.roundRect(-v.L / 2, -v.Wd / 2, v.L, v.Wd, 6); g.fill();
  g.restore();
  g.translate(v.x, v.y);
  let a = v.a;
  if (v.airSpin && v.air > 0) a += v.airSpin * TAU * (1 - v.air / v.airMax);
  g.rotate(a);
  g.scale(sc * fade + (1 - fade) * 0.3, sc * fade + (1 - fade) * 0.3);
  const look = v.loot?.def.item === 'truck' ? 'truck' : v.look;
  drawVehicle(g, look === v.look ? v : { ...v, look, L: 46, Wd: 22, stripe: v.color }, t);
  if (v.boosting) {
    g.save();
    g.globalCompositeOperation = 'lighter';
    g.drawImage(glow('#ff8a3a', 24), -v.L / 2 - 30, -16, 32, 32);
    g.restore();
  }
  g.restore();
  // a cop on a donut break, or seeing stars
  if (v.role === 'cop' && v.onBreak > 0) {
    g.save();
    g.translate(v.x, v.y - 24 + Math.sin(t * 5) * 2);
    drawItem(g, 'donut', 16, t);
    g.restore();
  }
  if (v.stun > 0 || v.spin > 0 && v.role !== 'traffic') {
    for (let k = 0; k < 3; k++) {
      const an = t * 6 + k * TAU / 3;
      star4(g, v.x + Math.cos(an) * 16, v.y - 16 + Math.sin(an) * 5, 4, '#ffe066');
    }
  }
}

function drawParticles(g) {
  for (const p of parts) {
    const k = clamp(p.life / p.max, 0, 1);
    if (p.kind === 'spark' || p.kind === 'flame') {
      g.save();
      g.globalCompositeOperation = 'lighter';
      g.globalAlpha = k;
      g.strokeStyle = p.color;
      g.lineWidth = p.kind === 'flame' ? p.size * k + 1 : p.size;
      g.lineCap = 'round';
      g.beginPath(); g.moveTo(p.x, p.y); g.lineTo(p.x - p.vx * 0.04, p.y - p.vy * 0.04); g.stroke();
      g.restore();
    } else if (p.kind === 'smoke') {
      g.fillStyle = p.color + (0.35 * k) + ')';
      g.beginPath(); g.arc(p.x, p.y, p.size * (1.8 - k), 0, TAU); g.fill();
    } else {
      const y = p.y - p.z;
      g.globalAlpha = Math.min(1, k * 2);
      if (p.z > 1) { g.fillStyle = 'rgba(0,0,0,0.25)'; g.fillRect(p.x - 1.5, p.y - 1, 3, 2); }
      g.fillStyle = p.color;
      if (p.kind === 'fruit' || p.kind === 'water') { g.beginPath(); g.arc(p.x, y, p.size, 0, TAU); g.fill(); }
      else {
        g.save();
        g.translate(p.x, y);
        g.rotate(p.rot);
        g.fillRect(-p.size, -p.size * 0.5, p.size * 2, p.size);
        g.restore();
      }
      g.globalAlpha = 1;
    }
  }
  for (const r of rockets) {
    g.save();
    g.globalCompositeOperation = 'lighter';
    g.drawImage(glow(r.color, 16), r.x - 16, r.y - 16, 32, 32);
    g.restore();
  }
}

function drawTags(g, t) {
  for (const v of vehicles) {
    if (!isCrook(v) || v.leaving > 0) continue;
    const lift = v.air > 0 ? Math.sin(Math.PI * (1 - v.air / v.airMax)) : 0;
    const y0 = v.y - 26 - lift * 18;
    // carried loot rides on the roof
    if (v.loot && v.loot.def.item !== 'truck') {
      g.save();
      g.translate(v.x, v.y - 8 - lift * 18 + Math.sin(t * 6) * 2);
      drawItem(g, v.loot.def.item, 30, t);
      g.restore();
    }
    const st = stars(v);
    const name = v.role === 'rival' ? v.name : v.name;
    const ty = v.loot && v.loot.def.item !== 'truck' ? y0 - 18 : y0;
    outlinedText(g, name, v.x, ty, v.role === 'rival' ? 13 : 15, v.color, { weight: v.role === 'rival' ? 700 : 900 });
    if (st) {
      const w = st * 11;
      for (let k = 0; k < st; k++) star5(g, v.x - w / 2 + 5.5 + k * 11, ty - 14, 5, '#ffd23f', 'rgba(10,6,24,0.9)');
    }
    // the way to the drop-off
    if (v.loot) {
      const p = places[v.loot.def.to];
      const d = Math.hypot(p.x - v.x, p.y - v.y);
      if (d > 90) {
        const an = Math.atan2(p.y - v.y, p.x - v.x);
        const r = 34 + Math.sin(t * 8) * 3;
        g.save();
        g.translate(v.x + Math.cos(an) * r, v.y + Math.sin(an) * r);
        g.rotate(an);
        g.fillStyle = v.color;
        g.strokeStyle = 'rgba(10,6,24,0.9)';
        g.lineWidth = 2;
        g.beginPath(); g.moveTo(10, 0); g.lineTo(-5, -8); g.lineTo(-2, 0); g.lineTo(-5, 8); g.closePath();
        g.stroke(); g.fill();
        g.restore();
      }
    }
    if (v.honkT > 0) {
      const k = v.honkT / 0.4;
      g.strokeStyle = alpha(v.color.length === 7 ? v.color : '#ffffff', k);
      g.lineWidth = 3;
      g.beginPath(); g.arc(v.x, v.y, 20 + (1 - k) * 60, 0, TAU); g.stroke();
      outlinedText(g, 'HONK!', v.x + 26, v.y + 20, 14, '#ffffff');
    }
    // boost fuel, only while it's refilling
    if (v.role === 'player' && v.fuel < 0.999) {
      g.strokeStyle = 'rgba(0,0,0,0.5)';
      g.lineWidth = 4;
      g.beginPath(); g.arc(v.x, v.y, 21, Math.PI * 0.6, Math.PI * 2.4); g.stroke();
      g.strokeStyle = v.boostLock ? '#ff6060' : '#ffb347';
      g.lineWidth = 3;
      g.beginPath(); g.arc(v.x, v.y, 21, Math.PI * 0.6, Math.PI * (0.6 + 1.8 * v.fuel)); g.stroke();
    }
  }
}

function drawFloaters(g) {
  for (const f of floaters) {
    const k = f.life / f.max;
    g.save();
    g.globalAlpha = Math.min(1, k * 3);
    const x = clamp(f.x, f.stamp ? 130 : 90, W - (f.stamp ? 130 : 90));
    if (f.stamp) {
      const s = 1 + Math.max(0, (k - 0.8) / 0.2) * 1.2;
      g.translate(x, f.y);
      g.rotate(f.rot);
      g.scale(s, s);
      outlinedText(g, f.text, 0, 0, f.size, f.color, { width: 8 });
    } else outlinedText(g, f.text, x, f.y, f.size, f.color);
    g.restore();
  }
}

function drawSky(g, t) {
  // dawn creeps in over the last stretch of the night
  let dawn = 0;
  if (mode === 'play') dawn = clamp((roundT - (ROUND - 30)) / 30, 0, 1) * 0.6;
  if (mode === 'done') dawn = 0.6 + clamp(doneT / 2, 0, 1) * 0.25;
  if (dawn <= 0) return;
  g.save();
  const grad = g.createLinearGradient(W, 0, W * 0.3, H);
  grad.addColorStop(0, `rgba(255,170,90,${0.55 * dawn})`);
  grad.addColorStop(0.5, `rgba(255,110,150,${0.25 * dawn})`);
  grad.addColorStop(1, 'rgba(255,110,150,0)');
  g.fillStyle = grad;
  g.globalCompositeOperation = 'screen';
  g.fillRect(0, 0, W, H);
  g.restore();
}

// ---- HUD -------------------------------------------------------------------------------------------------
function fitFont(g, text, maxW, size, weight = 800) {
  let s = size;
  g.font = `${weight} ${s}px ${FONT}`;
  while (g.measureText(text).width > maxW && s > 9) { s -= 1; g.font = `${weight} ${s}px ${FONT}`; }
  return s;
}

function clockText() {
  const mins = mode === 'attract' ? 0 : mode === 'done' ? 360 : Math.min(359, Math.floor(roundT / ROUND * 360));
  const h = Math.floor(mins / 60), m = mins % 60;
  return `${h === 0 ? 12 : h}:${String(m).padStart(2, '0')} AM`;
}

function drawHud(g, t) {
  // top band over the rooftops
  const grad = g.createLinearGradient(0, 0, 0, 80);
  grad.addColorStop(0, 'rgba(8,5,20,0.92)');
  grad.addColorStop(1, 'rgba(8,5,20,0.55)');
  g.fillStyle = grad;
  g.fillRect(0, 0, W, 78);

  // logo + clock
  g.save();
  g.font = `italic 900 34px ${FONT}`;
  g.textAlign = 'left';
  g.textBaseline = 'middle';
  g.shadowBlur = 16;
  g.shadowColor = '#ff4fd8';
  g.fillStyle = '#ff4fd8';
  g.fillText('CAPER', 22, 28);
  const cw = g.measureText('CAPER ').width;
  g.shadowColor = '#00e5ff';
  g.fillStyle = '#00e5ff';
  g.fillText('CITY', 22 + cw, 28);
  g.restore();
  g.textAlign = 'left';
  g.font = `800 19px ${FONT}`;
  g.fillStyle = '#ffd23f';
  g.textBaseline = 'middle';
  g.fillText(clockText(), 24, 60);
  const sub = mode === 'attract' ? 'Join on your phone to drive!' : mode === 'done' ? 'SUNRISE' : `sunrise in ${Math.ceil(ROUND - roundT)}s`;
  g.font = `700 14px ${FONT}`;
  g.fillStyle = 'rgba(220,210,255,0.75)';
  g.fillText(sub, 122, 61);
  if (doubleOn() && Math.floor(t * 3) % 2 === 0) outlinedText(g, '×2 CASH', 300, 60, 18, '#ffd23f', { align: 'left' });

  // caper cards
  const cards = capers.slice(0, 3);
  const CW = 310, GAP = 12;
  let x = 960 - (cards.length * CW + (cards.length - 1) * GAP) / 2;
  for (const cp of cards) {
    drawCard(g, cp, x, 8, CW, 62, t);
    x += CW + GAP;
  }
  if (!cards.length && mode === 'play') {
    outlinedText(g, 'New capers incoming…', 960, 38, 18, '#d8d0ff');
  }

  drawBillboard(g, t);

  // banner under the top band
  const b = banners[0];
  if (b) {
    const k = b.t < 0.25 ? b.t / 0.25 : b.t > b.dur - 0.4 ? (b.dur - b.t) / 0.4 : 1;
    g.save();
    g.globalAlpha = clamp(k, 0, 1);
    const y = 112 - (1 - clamp(k, 0, 1)) * 20;
    g.fillStyle = 'rgba(8,5,20,0.78)';
    g.font = `900 30px ${FONT}`;
    const w = Math.max(g.measureText(b.text).width, (g.font = `700 17px ${FONT}`, g.measureText(b.sub).width)) + 60;
    g.beginPath(); g.roundRect(960 - w / 2, y - 26, w, 64, 14); g.fill();
    g.strokeStyle = b.color;
    g.lineWidth = 2;
    g.stroke();
    outlinedText(g, b.text, 960, y - 4, 30, b.color);
    outlinedText(g, b.sub, 960, y + 24, 17, '#ffffff', { weight: 700 });
    g.restore();
  }

  // the final countdown
  if (mode === 'play') {
    const left = ROUND - roundT;
    if (left <= 10 && left > 0) {
      const n = Math.ceil(left), f = left - Math.floor(left);
      g.save();
      g.globalAlpha = 0.25 + 0.55 * f;
      outlinedText(g, String(n), 960, 560, 140 + (1 - f) * 40, '#ffd23f', { width: 14 });
      g.restore();
    }
  }
}

function drawCard(g, cp, x, y, w, h, t) {
  const col = cp.def.color;
  g.fillStyle = 'rgba(20,12,40,0.92)';
  g.beginPath(); g.roundRect(x, y, w, h, 12); g.fill();
  g.strokeStyle = col;
  g.lineWidth = 2;
  g.stroke();
  g.save();
  g.translate(x + 32, y + h / 2);
  drawItem(g, cp.def.item, cp.def.item === 'truck' ? 44 : 36, t);
  g.restore();
  const tx = x + 62, tw = w - 72;
  g.textAlign = 'left';
  g.textBaseline = 'middle';
  fitFont(g, cp.def.title, tw, 17, 900);
  g.fillStyle = col;
  g.fillText(cp.def.title, tx, y + 20);
  let line, lc = '#e8e2ff';
  const to = places[cp.def.to].name;
  if (cp.state === 'carried' && cp.holder) { line = `${cp.holder.name} → ${to}`; lc = cp.holder.color; }
  else if (cp.state === 'roaming') line = `Ram the truck! → ${to}`;
  else if (cp.state === 'ground' && cp.def.from && Math.hypot(cp.x - places[cp.def.from].x, cp.y - places[cp.def.from].y) < 5) line = `${places[cp.def.from].name} → ${to}`;
  else { line = `DROPPED! → ${to}`; lc = '#ffd23f'; }
  fitFont(g, line, tw, 16, 800);
  g.fillStyle = lc;
  g.fillText(line, tx, y + 44);
}

function drawBillboard(g, t) {
  const b = billboard;
  const x = b.bx0 + 4, y = b.by0 + 4, w = b.bx1 - b.bx0 - 8, h = b.by1 - b.by0 - 8;
  g.fillStyle = 'rgba(12,6,28,0.94)';
  g.beginPath(); g.roundRect(x, y, w, h, 10); g.fill();
  g.save();
  g.shadowColor = '#ff4fd8';
  g.shadowBlur = 0;
  g.strokeStyle = '#ff4fd8';
  g.lineWidth = 2.5;
  g.stroke();
  g.restore();
  // marquee bulbs
  for (let k = 0; k < 22; k++) {
    const on = (k + Math.floor(t * 6)) % 3 === 0;
    g.fillStyle = on ? '#ffe680' : 'rgba(255,230,128,0.25)';
    g.beginPath(); g.arc(x + 8 + k * (w - 16) / 21, y + 5, 2, 0, TAU); g.fill();
  }
  outlinedText(g, 'LEGENDS OF THE NIGHT', x + w / 2, y + 22, 15, '#ff7ae0', { width: 3 });
  const crooks = vehicles.filter(isCrook).filter(v => v.leaving <= 0).sort((a, b) => b.cash - a.cash);
  if (!crooks.length) {
    outlinedText(g, 'Nobody yet. Be the first!', x + w / 2, y + h / 2 + 10, 13, '#d8d0ff', { weight: 700 });
    return;
  }
  const rows = Math.min(6, crooks.length);
  for (let i = 0; i < rows; i++) {
    const v = crooks[i];
    const ry = y + 46 + i * 21;
    g.textBaseline = 'middle';
    g.textAlign = 'left';
    g.font = `800 13px ${FONT}`;
    g.fillStyle = 'rgba(220,210,255,0.6)';
    g.fillText(`${i + 1}`, x + 8, ry);
    g.fillStyle = v.color;
    g.beginPath(); g.arc(x + 26, ry, 5, 0, TAU); g.fill();
    let nm = v.name;
    g.font = `${v.role === 'rival' ? 'italic 700' : '800'} 14px ${FONT}`;
    while (g.measureText(nm).width > 100 && nm.length > 3) nm = nm.slice(0, -1);
    g.fillStyle = v.role === 'rival' ? 'rgba(255,255,255,0.7)' : '#ffffff';
    g.fillText(nm, x + 36, ry);
    g.textAlign = 'right';
    g.font = `900 14px ${FONT}`;
    g.fillStyle = '#7cff6b';
    g.fillText(money(v.cash), x + w - 8, ry);
    const st = stars(v);
    if (st) {
      star5(g, x + 146, ry, 5, '#ffd23f');
      g.textAlign = 'left';
      g.font = `900 11px ${FONT}`;
      g.fillStyle = '#ffd23f';
      g.fillText(String(st), x + 153, ry + 1);
    }
  }
  if (crooks.length > rows) {
    g.textAlign = 'center';
    g.font = `700 11px ${FONT}`;
    g.fillStyle = 'rgba(220,210,255,0.6)';
    g.fillText(`+${crooks.length - rows} more`, x + w / 2, y + h - 8);
  }
}

// ---- go ------------------------------------------------------------------------------------------------------
makePeds();
makeProps();
for (let k = 0; k < 7; k++) addTraffic(k);
for (let k = 0; k < 4; k++) {
  const v = addRival(k);
  v.ghost = 0;
  v.heat = k === 0 ? 2.2 : k === 1 ? 1.2 : 0;
}
addCop(true);
addCop(false);
// run the city for a few seconds before anyone sees it, so it's already busy
for (let k = 0; k < 120; k++) update(1 / 30);
floaters.length = 0;
banners.length = 0;

vn.loop((dt, t) => {
  update(dt);
  draw(t);
});

// A peek for local test scripts; the game never reads it.
window.__caper = {
  vehicles, players, capers: () => capers,
  get mode() { return mode; }, get roundT() { return roundT; },
  skip(left) { roundT = Math.max(roundT, ROUND - left); },   // jump the clock to `left` seconds before sunrise
};

vn.ready();
