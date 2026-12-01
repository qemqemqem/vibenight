// Sketch Swarm: doodles drawn on phones come alive and swim around the big screen.
//
// The controller (controller.html) sends { type: 'creature', strokes: [[x, y, x, y, …], …], colors }
// with points in 0..1 and colors[i] = stroke i's ink ('#rrggbb', or null for the player's colour). Each drawing becomes a creature with one of four personalities.
// After releasing, the phone switches to steering: pad input (stick, buttons = the creature's actions)
// moves the player's chosen creature, { type: 'pick', id } chooses which one. The pond's
// creatures go to phones as vn.phoneState('*', { pond }) so they can pick from thumbnails;
// each player's own { me: { steering } } says which one they hold.
import vn from '/sdk/vibenight.js';
import { makeDoodles } from './doodles.js';

const c = vn.canvas({ background: '#04101f' });
const ctx = c.ctx;
const rand = Math.random;
const TAU = Math.PI * 2;
const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));
const easeOutBack = x => 1 + 2.7 * (x - 1) ** 3 + 1.7 * (x - 1) ** 2;
const easeInOut = x => x < 0.5 ? 2 * x * x : 1 - (-2 * x + 2) ** 2 / 2;

const MAX_CREATURES = 20;    // pond cap: past this the oldest player creature swims off
const MAX_PER_PLAYER = 4;    // the same per player, so one phone can't flood the pond
// Each release sends one built-in doodle swimming off-screen, until none are left.
// New creatures appear in the emptiest of REGIONS (columns × rows of the pond).
const REGIONS = [3, 2];
const MAX_POINTS = 600;      // the controller sends ≤ 300; anything past this is dropped
const MAX_STROKES = 60;
const COOLDOWN = 1.2;        // seconds between releases from one player
const STEER_IDLE = 3;        // seconds without stick or buttons before a creature swims on its own again
const STALE_INPUT = 2.5;     // held input repeats every second; silence this long = the phone went away
const THUMB_POINTS = 70;     // points per creature thumbnail sent to phones

// `actions` are what the phone shows as buttons while you steer one (button i = actions[i]).
// They name entries in ACTIONS (below), with a per-kind label and icon.
const KINDS = {
  swimmer: { label: 'graceful swimmer', amp: 0.08, waves: 0.9, freq: 1.5,
    actions: [{ id: 'dash', label: 'Dash', icon: '💨' }, { id: 'bubbles', label: 'Bubbles', icon: '🫧' }] },
  darter:  { label: 'speedy darter',    amp: 0.05, waves: 1.1, freq: 2.4,
    actions: [{ id: 'dash', label: 'Zip', icon: '⚡' }, { id: 'bubbles', label: 'Bubbles', icon: '🫧' }] },
  drifter: { label: 'dreamy drifter',   amp: 0,    waves: 0,   freq: 1.0,
    actions: [{ id: 'dash', label: 'Pulse', icon: '🌀' }, { id: 'bubbles', label: 'Bubbles', icon: '🫧' }] },
  hopper:  { label: 'bouncy hopper',    amp: 0.025, waves: 1,  freq: 2.8,
    actions: [{ id: 'dash', label: 'Leap', icon: '🦘' }, { id: 'bubbles', label: 'Bubbles', icon: '🫧' }] },
};

let creatures = [];
let nextId = 1;
const lastRelease = new Map();   // player id → time of their last creature
let W = 0, H = 0, S = 1, floorY = 0, crowd = 1;
let time = 0, ending = false, fadeOut = 0, lastReact = -1, lastReactSound = -1;
const ambient = [];   // rising background bubbles { fx, y, r, vy, ph }
const fx = [];        // rings, hearts, puffs of bubbles
const notes = [];     // top-centre announcements
// player id → { target: creature id | null, pad, lastInput, lastActive, prevA, prevB, dashAt, bubbleAt, name, color }
const pilots = new Map();
let pondDirty = true, pondSentAt = -99;

function layout() {
  W = c.width; H = c.height;
  S = Math.max(0.35, Math.min(W / 1920, H / 1080));
  floorY = H - 70 * S - 8;
  const alive = creatures.reduce((n, k) => n + (here(k) ? 1 : 0), 0);
  crowd = alive <= 10 ? 1 : Math.max(0.62, 1 - (alive - 10) * 0.013);
}

// ---- creatures --------------------------------------------------------------

// Re-centre a drawing in a box of size 1 around (0, 0), keeping its proportions.
function normalise(strokes) {
  let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
  for (const s of strokes) {
    for (let i = 0; i < s.length; i += 2) {
      minX = Math.min(minX, s[i]); maxX = Math.max(maxX, s[i]);
      minY = Math.min(minY, s[i + 1]); maxY = Math.max(maxY, s[i + 1]);
    }
  }
  const ext = Math.max(maxX - minX, maxY - minY, 0.2);
  const ox = (minX + maxX) / 2, oy = (minY + maxY) / 2;
  return {
    strokes: strokes.map(s => {
      const a = new Float32Array(s.length);
      for (let i = 0; i < s.length; i += 2) { a[i] = (s[i] - ox) / ext; a[i + 1] = (s[i + 1] - oy) / ext; }
      return a;
    }),
    w: (maxX - minX) / ext,
    h: (maxY - minY) / ext,
  };
}

function pickKind(aspect) {
  const r = rand();
  if (aspect > 1.5) return r < 0.7 ? 'swimmer' : 'darter';
  if (aspect < 0.75) return r < 0.65 ? 'drifter' : 'hopper';
  return ['swimmer', 'darter', 'drifter', 'hopper'][Math.floor(r * 4)];
}

// per-stroke ink: '#rrggbb' or null (= the creature's colour)
const HEX = /^#[0-9a-f]{6}$/i;
const cleanColors = (raw, n) => Array.from({ length: n }, (_, i) => (Array.isArray(raw) && typeof raw[i] === 'string' && HEX.test(raw[i])) ? raw[i].toLowerCase() : null);

function makeCreature({ strokes, colors = null, color, name, kind = null, owner = null, x, y }) {
  const n = normalise(strokes);
  return {
    id: nextId++, owner, color, kind: kind ?? pickKind(n.w / Math.max(0.05, n.h)),
    name: String(name ?? '').slice(0, 18),
    strokes: n.strokes, w: n.w, h: n.h, colors: cleanColors(colors, n.strokes.length),
    x, y, vx: (rand() - 0.5) * 80, vy: 0,
    sizeMul: 0.85 + rand() * 0.3, speedMul: 0.75 + rand() * 0.5,
    heading: rand() * TAU, dir: rand() < 0.5 ? -1 : 1, face: rand() < 0.5 ? -1 : 1,
    phase: rand() * 10, tilt: 0, timer: rand() * 2,
    grow: 0, leaving: 0, flash: owner ? 3 : 0, bubbleIn: 2 + rand() * 5,
    squash: 0, onFloor: false, spinT: null, puffT: null, giggle: 0, dead: 0, flip: 1, fire: 0,
    tagW: 0, tagFont: 0, tagText: '', born: time,
    pilot: null, glow: 0, thumb: null,
  };
}

// Still in the pond: not fading out, not swimming away.
const here = k => !k.leaving && !k.exit;

const sizeOf = k => 165 * S * k.sizeMul * crowd;

function retire(k) {
  if (k.leaving) return;
  k.leaving = 0.001;
  pondDirty = true;
  const size = sizeOf(k);
  for (let i = 0; i < 8; i++) {
    fx.push({ type: 'bubble', x: k.x + (rand() - 0.5) * size * 0.6, y: k.y + (rand() - 0.5) * size * 0.4,
      vx: (rand() - 0.5) * 40, vy: -60 - rand() * 80, r: 3 + rand() * 6, life: 1.2 + rand() * 0.8, color: k.color });
  }
}

// A starter doodle making room: it swims off the nearest side of the screen.
function swimAway(k) {
  if (!here(k)) return;
  k.exit = k.x < W / 2 ? -1 : 1;
  k.dead = 0;
  pondDirty = true;
}

// The centre of the least crowded region, jittered.
function spawnPoint() {
  const [cols, rows] = REGIONS, top = H * 0.18, bot = floorY - H * 0.12;
  const count = new Array(cols * rows).fill(0);
  const cell = (x, y) => clamp(Math.floor(x / W * cols), 0, cols - 1) + cols * clamp(Math.floor((y - top) / (bot - top) * rows), 0, rows - 1);
  for (const k of creatures) if (here(k)) count[cell(k.x, k.y)]++;
  const least = Math.min(...count);
  const options = count.map((n, i) => n === least ? i : -1).filter(i => i >= 0);
  const i = options[Math.floor(rand() * options.length)];
  const cx = (i % cols + 0.5) / cols, cy = (Math.floor(i / cols) + 0.5) / rows;
  return { x: W * clamp(cx + (rand() - 0.5) * 0.15, 0.1, 0.9), y: top + (bot - top) * (cy + (rand() - 0.5) * 0.25) };
}

function release(p, { strokes, colors }) {
  const k = makeCreature({ strokes, colors, color: p.color, name: p.name, owner: p.id, ...spawnPoint() });
  creatures.push(k);
  pondDirty = true;
  fx.push({ type: 'ring', x: k.x, y: k.y, r: 10, life: 1, color: k.color });
  fx.push({ type: 'ring', x: k.x, y: k.y, r: 0, life: 1.3, color: '#ffffff' });

  const mine = creatures.filter(o => here(o) && o.owner === p.id);
  if (mine.length > MAX_PER_PLAYER) retire(mine[0]);
  const seed = creatures.find(o => here(o) && !o.owner && !heldBy(o.id)) ?? creatures.find(o => here(o) && !o.owner);
  if (seed) swimAway(seed);
  const still = creatures.filter(here);
  if (still.length > MAX_CREATURES) retire(still.find(o => o.owner && o !== k) ?? still[0]);

  notes.push({ text: `${k.name || 'Someone'} released a ${KINDS[k.kind].label}`, color: k.color, life: 4 });
  if (notes.length > 3) notes.shift();
  vn.tone(240, 0.2, { type: 'sine', gain: 0.12, slide: 700 });
  vn.tone(520, 0.14, { type: 'sine', gain: 0.07, slide: 1040, when: 0.09 });
  return k;
}

// Phones are untrusted: keep only finite numbers, clamp, and cap the size.
function cleanStrokes(raw, rawColors) {
  if (!Array.isArray(raw)) return null;
  const out = [], colors = [];
  let total = 0;
  raw.slice(0, MAX_STROKES).forEach((s, si) => {
    if (!Array.isArray(s)) return;
    const pts = [];
    for (let i = 0; i + 1 < s.length && total < MAX_POINTS; i += 2) {
      const x = Number(s[i]), y = Number(s[i + 1]);
      if (!Number.isFinite(x) || !Number.isFinite(y)) continue;
      pts.push(clamp(x, 0, 1), clamp(y, 0, 1));
      total++;
    }
    if (pts.length >= 2) { out.push(pts); colors.push(Array.isArray(rawColors) ? rawColors[si] : null); }
  });
  return total >= 2 ? { strokes: out, colors } : null;
}

// ---- motion -----------------------------------------------------------------

function update(k, dt) {
  const size = sizeOf(k);
  const halfW = k.w * size / 2, halfH = k.h * size / 2;
  const left = halfW + 12, right = W - halfW - 12;
  const top = halfH + 64 * S, bottom = floorY - halfH;
  const sp = k.speedMul * S;

  k.grow = Math.min(1, k.grow + dt / 0.7);
  if (k.leaving) k.leaving = Math.min(1, k.leaving + dt / 0.8);
  k.flash = Math.max(0, k.flash - dt);
  k.fire = Math.max(0, k.fire - dt);
  k.giggle = Math.max(0, k.giggle - dt);
  k.squash *= Math.exp(-7 * dt);
  if (k.spinT !== null) { k.spinT += dt / 0.8; if (k.spinT >= 1) k.spinT = null; }
  if (k.puffT !== null) { k.puffT += dt / 0.9; if (k.puffT >= 1) k.puffT = null; }
  k.flip += ((k.dead > 0 ? -1 : 1) - k.flip) * Math.min(1, dt * 6);

  const pl = k.pilot ? pilots.get(k.pilot) : null;
  if (k.exit) {
    // swimming off-screen for good: head for the side, ignore the walls
    k.vx += (k.exit * 320 * sp - k.vx) * Math.min(1, 1.5 * dt);
    k.vy += (-25 * sp - k.vy) * Math.min(1, 1.5 * dt);
    k.x += k.vx * dt; k.y += k.vy * dt;
    if (k.x < -halfW - 40 || k.x > W + halfW + 40) k.leaving = 1;
    k.face += (k.exit - k.face) * Math.min(1, dt * 3);
    k.tilt += (0 - k.tilt) * Math.min(1, dt * 4);
    k.phase += dt * KINDS[k.kind].freq * TAU * 1.3;
    k.grow = Math.min(1, k.grow + dt / 0.7);
    return;
  }
  if (pl && k.dead <= 0) {
    steer(k, dt, pl, sp);
  } else if (k.dead > 0) {
    // playing dead: belly up, sinking slowly
    k.dead -= dt;
    k.vx *= Math.exp(-2 * dt);
    k.vy += (k.kind === 'hopper' ? 900 * S : (40 * S - k.vy) * 2) * dt;
  } else if (k.kind === 'swimmer') {
    k.heading += (rand() - 0.5) * 2.4 * dt + Math.sin(time * 0.3 + k.id) * 0.3 * dt;
    const tx = Math.cos(k.heading) * 95 * sp, ty = Math.sin(k.heading) * 45 * sp;
    k.vx += (tx - k.vx) * 1.2 * dt;
    k.vy += (ty - k.vy) * 1.2 * dt;
  } else if (k.kind === 'darter') {
    k.timer -= dt;
    if (k.timer <= 0) {
      k.timer = 0.9 + rand() * 2.2;
      k.heading += (rand() - 0.5) * 2.6;
      const burst = (260 + rand() * 220) * sp;
      k.vx += Math.cos(k.heading) * burst;
      k.vy += Math.sin(k.heading) * burst * 0.6;
    }
    const drag = Math.exp(-2.2 * dt);
    k.vx *= drag; k.vy *= drag;
  } else if (k.kind === 'drifter') {
    k.timer -= dt;
    if (k.timer <= 0) {
      k.timer = 1.4 + rand() * 1.4;
      const low = clamp((k.y - H * 0.1) / (H * 0.5), 0.25, 1.1);   // weaker pulses up high, so they hover mid-pond
      k.vy -= (100 + rand() * 70) * sp * low;
      k.vx += (rand() - 0.5) * 90 * sp;
    }
    k.vy += 45 * sp * dt;
    const drag = Math.exp(-1.3 * dt);
    k.vx *= drag; k.vy *= drag;
  } else {
    k.vy += 900 * S * dt;   // hopper: gravity
  }

  k.x += k.vx * dt;
  k.y += k.vy * dt;

  // walls: bounce, and turn the wanderers around
  if (k.x < left) { k.x = left; k.vx = Math.abs(k.vx) * 0.6; k.dir = 1; if (Math.cos(k.heading) < 0) k.heading = Math.PI - k.heading; }
  if (k.x > right) { k.x = Math.max(left, right); k.vx = -Math.abs(k.vx) * 0.6; k.dir = -1; if (Math.cos(k.heading) > 0) k.heading = Math.PI - k.heading; }
  if (k.y < top) { k.y = top; k.vy = Math.abs(k.vy) * 0.5; if (Math.sin(k.heading) < 0) k.heading = -k.heading; }
  k.onFloor = false;
  if (k.y >= bottom) {
    k.y = bottom;
    if (k.kind === 'hopper') {
      if (k.vy > 200 * S) { k.squash = Math.min(1, k.vy / (900 * S)); }
      k.vy = 0;
      k.vx *= Math.exp(-7 * dt);
      k.onFloor = true;
      k.timer -= dt;
      if (pl && k.dead <= 0) hopSteered(k, pl, sp);
      else if (k.timer <= 0 && k.dead <= 0) {
        k.timer = 0.35 + rand() * 1.1;
        if (rand() < 0.15) k.dir = -k.dir;
        k.vy = -(380 + rand() * 280) * S;
        k.vx = k.dir * (90 + rand() * 140) * sp;
      }
    } else {
      k.vy = -Math.abs(k.vy) * 0.5;
      if (Math.sin(k.heading) > 0) k.heading = -k.heading;
    }
  }

  // look where you're going (the drawing stays upright; only its tail end changes)
  const speed = Math.hypot(k.vx, k.vy);
  if (Math.abs(k.vx) > 8 * S) k.face += (Math.sign(k.vx) - k.face) * Math.min(1, dt * 3);
  let tiltTo = 0;
  if (k.kind === 'swimmer' || k.kind === 'darter') tiltTo = clamp(0.5 * Math.atan2(k.vy, Math.abs(k.vx) + 30 * S) * Math.sign(k.face || 1), -0.4, 0.4);
  else if (k.kind === 'drifter') tiltTo = 0.12 * Math.sin(time * 0.8 + k.id);
  else if (!k.onFloor) tiltTo = clamp(k.vx / (900 * S), -0.25, 0.25);
  k.tilt += (tiltTo - k.tilt) * Math.min(1, dt * 4);
  k.phase += dt * KINDS[k.kind].freq * TAU * (k.kind === 'drifter' ? 1 : 0.55 + Math.min(1.3, speed / (140 * S))) * (k.giggle > 0 ? 2.2 : 1);

  // the odd bubble from the front
  k.bubbleIn -= dt;
  if (k.bubbleIn <= 0 && !k.leaving) {
    k.bubbleIn = 2.5 + rand() * 5;
    fx.push({ type: 'bubble', x: k.x + k.face * halfW * 0.7, y: k.y - halfH * 0.3, vx: 0, vy: -45 - rand() * 30,
      r: 2.5 + rand() * 3.5, life: 2.5, color: '#bfe3ff' });
  }
}

// ---- steering -------------------------------------------------------------------

// The stick, ignoring a stale one (a phone that vanished mid-hold stops repeating it).
function stickOf(pl) {
  if (time - pl.lastInput > STALE_INPUT) return { x: 0, y: 0, m: 0 };
  const x = clamp(pl.pad.x, -1, 1), y = clamp(pl.pad.y, -1, 1), m = Math.min(1, Math.hypot(x, y));
  return m < 0.12 ? { x: 0, y: 0, m: 0 } : { x, y, m };
}

// Each personality steers its own way: swimmers glide, darters snap, drifters lag dreamily,
// hoppers keep hopping (handled on the floor by hopSteered, steered in the air here).
const STEER = {
  swimmer: { speed: 300, grip: 2.4 },
  darter:  { speed: 400, grip: 4.5 },
  drifter: { speed: 210, grip: 1.3 },
  hopper:  { speed: 280, grip: 2.2 },
};

function steer(k, dt, pl, sp) {
  const st = stickOf(pl), P = STEER[k.kind];
  if (k.kind === 'hopper') {
    k.vy += 900 * S * dt * (st.y < -0.3 ? 0.7 : 1);   // pushing up makes the hops floatier
    k.vx += (st.x * P.speed * sp - k.vx) * P.grip * dt * (k.onFloor ? 0 : 1);
    if (st.m) k.dir = st.x < 0 ? -1 : st.x > 0 ? 1 : k.dir;
    return;
  }
  const tx = st.x * P.speed * sp, ty = st.y * P.speed * sp * 0.85;
  let grip = P.grip;
  if (k.kind === 'darter' && st.m) {
    // little flicks of the tail on top of the steady pull, so it still darts
    k.timer -= dt;
    if (k.timer <= 0) { k.timer = 0.45 + rand() * 0.5; k.vx += st.x * 160 * sp; k.vy += st.y * 120 * sp; }
  }
  if (k.kind === 'drifter') {
    k.vy += 18 * sp * dt;   // a gentle sink, so it still feels like it floats
    // pulses push it the way you're steering
    k.timer -= dt;
    if (k.timer <= 0 && st.m) { k.timer = 0.9 + rand() * 0.5; k.vx += st.x * 70 * sp; k.vy += st.y * 70 * sp - 20 * sp; }
  }
  if (!st.m) grip *= 0.35;   // let go: coast to a stop
  k.vx += (tx - k.vx) * Math.min(1, grip * dt);
  k.vy += (ty - k.vy) * Math.min(1, grip * dt);
  if (st.m) k.heading = Math.atan2(st.y, st.x);   // so it carries on the same way when you let go
}

function hopSteered(k, pl, sp) {
  const st = stickOf(pl);
  if (!st.m || st.y > 0.6) { k.vx *= 0.9; return; }   // stick down (or let go): sit tight
  if (k.timer > 0.3) k.timer = 0.3;
  if (k.timer > 0) return;
  k.timer = 0.12 + rand() * 0.15;
  k.vy = -(320 + 420 * Math.max(0, -st.y)) * S;
  k.vx = st.x * STEER.hopper.speed * sp;
}

function dash(k, pl) {
  const st = stickOf(pl);
  const a = st.m ? Math.atan2(st.y, st.x) : (k.face >= 0 ? 0 : Math.PI);
  k.vx += Math.cos(a) * 620 * S; k.vy += Math.sin(a) * (k.kind === 'hopper' ? 520 : 420) * S;
  k.flash = Math.max(k.flash, 1.4);
  k.giggle = Math.max(k.giggle, 0.3);
  const size = sizeOf(k);
  for (let i = 0; i < 7 && fx.length < 260; i++) {
    fx.push({ type: 'bubble', x: k.x - Math.cos(a) * size * 0.4 + (rand() - 0.5) * 20 * S, y: k.y - Math.sin(a) * size * 0.3 + (rand() - 0.5) * 20 * S,
      vx: -Math.cos(a) * 60, vy: -30 - rand() * 50, r: 2 + rand() * 4, life: 1 + rand() * 0.6, color: pl.color });
  }
  vn.tone(180, 0.16, { type: 'triangle', gain: 0.06, slide: 520 });
}

function bubbles(k, pl) {
  if (k.puffT === null) k.puffT = 0;
  const size = sizeOf(k);
  for (let i = 0; i < 12 && fx.length < 260; i++) {
    const a = (i / 12) * TAU;
    fx.push({ type: 'bubble', x: k.x + Math.cos(a) * size * 0.35, y: k.y + Math.sin(a) * size * 0.3,
      vx: Math.cos(a) * 50, vy: -50 - rand() * 60, r: 3 + rand() * 6, life: 1.4 + rand() * 0.8, color: i % 3 ? pl.color : '#bfe3ff' });
  }
  fx.push({ type: 'ring', x: k.x, y: k.y, r: size * 0.2, life: 0.8, color: pl.color });
  vn.tone(620 + rand() * 200, 0.08, { type: 'sine', gain: 0.05, slide: 1200 });
  vn.tone(820 + rand() * 200, 0.08, { type: 'sine', gain: 0.04, slide: 1500, when: 0.07 });
}

// Every action a creature can have: what it does and how often. Add new ones here and list
// them in a kind's `actions`; the phone builds its buttons from that list.
const ACTIONS = {
  dash: { cooldown: 0.7, run: dash },
  bubbles: { cooldown: 0.6, run: bubbles },
};
const actionsOf = k => KINDS[k.kind].actions;

const live = id => creatures.find(k => k.id === id && here(k));
const heldBy = id => { for (const [pid, pl] of pilots) if (pl.target === id) return pid; return null; };

function pilotFor(p) {
  let pl = pilots.get(p.id);
  if (!pl) {
    pl = { target: null, pad: { x: 0, y: 0, buttons: [] }, lastInput: -99, lastActive: -99,
      prev: [], usedAt: {}, name: p.name, color: p.color, sentTarget: undefined };
    pilots.set(p.id, pl);
  }
  pl.name = p.name; pl.color = p.color;
  return pl;
}

// Point a player at a creature; whoever held it before falls back to one of their own.
function assign(pid, id) {
  const prev = heldBy(id);
  if (prev && prev !== pid) {
    const other = pilots.get(prev);
    other.target = fallback(prev, id);
    const k = live(id), who = pilots.get(pid)?.name || 'Someone';
    vn.toPhone(prev, { text: `${who} grabbed ${k?.name || 'that one'}! Pick another.` });
  }
  const pl = pilots.get(pid);
  if (pl) pl.target = id;
  pondDirty = true;
}

// The player's newest creature nobody else is holding (or null).
function fallback(pid, not = null) {
  const mine = creatures.filter(k => k.owner === pid && here(k) && k.id !== not && !heldBy(k.id));
  return mine.length ? mine[mine.length - 1].id : null;
}

// A phone moving its stick with nothing to steer (a bot, or someone who hasn't drawn yet)
// takes their own newest creature, else the oldest built-in doodle nobody holds.
function adopt(pid) {
  const own = fallback(pid);
  if (own) return own;
  const free = creatures.find(k => !k.owner && here(k) && !heldBy(k.id));
  return free ? free.id : null;
}

function onPad(p, input) {
  const pl = pilotFor(p);
  const btn = Array.isArray(input.buttons) ? input.buttons.slice(0, 6).map(Boolean) : [];
  if (input.a) btn[0] = true;
  if (input.b) btn[1] = true;
  pl.pad = { x: Number(input.x) || 0, y: Number(input.y) || 0, buttons: btn };
  pl.lastInput = time;
  const st = stickOf(pl);
  const pressed = btn.map((v, i) => v && !pl.prev[i]);
  pl.prev = btn;
  if (!st.m && !btn.some(Boolean)) return;
  pl.lastActive = time;
  if (!live(pl.target)) { const id = adopt(p.id); if (id) assign(p.id, id); }
  const k = live(pl.target);
  if (!k) return;
  k.pilot = p.id;
  actionsOf(k).forEach((a, i) => {
    const act = ACTIONS[a.id];
    if (!pressed[i] || !act || time - (pl.usedAt[a.id] ?? -99) < act.cooldown) return;
    pl.usedAt[a.id] = time;
    act.run(k, pl);
  });
}

// Once a frame: who's actively steering what, and keep phones up to date.
function updatePilots() {
  for (const k of creatures) k.pilot = null;
  for (const [pid, pl] of pilots) {
    if (pl.target !== null && !live(pl.target)) { pl.target = fallback(pid, pl.target); pondDirty = true; }
    const k = live(pl.target);
    if (k && time - pl.lastActive < STEER_IDLE && time - pl.lastInput < STEER_IDLE) k.pilot = pid;
    if (pl.target !== pl.sentTarget) {
      pl.sentTarget = pl.target;
      vn.phoneState(pid, { me: { steering: pl.target } });
    }
  }
  if (pondDirty && time - pondSentAt > 0.5) {
    pondDirty = false;
    pondSentAt = time;
    vn.phoneState('*', { pond: pondList() });
  }
}

// A light copy of each creature for the phones' pick view: newest first, thinned strokes.
function pondList() {
  return creatures.filter(here).reverse().map(k => {
    const by = heldBy(k.id);
    return { id: k.id, name: k.name, color: k.color, kind: KINDS[k.kind].label, owner: k.owner,
      actions: actionsOf(k).map(({ id, label, icon }) => ({ id, label, icon })),
      by, byName: by ? pilots.get(by)?.name ?? '' : '', t: k.thumb ??= thumbOf(k),
      ...(k.colors.some(Boolean) ? { tc: k.colors } : {}) };
  });
}

function thumbOf(k) {
  const total = k.strokes.reduce((n, s) => n + s.length / 2, 0);
  const step = Math.max(1, Math.ceil(total / THUMB_POINTS));
  const r2 = v => Math.round((v + 0.5) * 100) / 100;
  return k.strokes.map(s => {
    const out = [], n = s.length / 2;
    for (let i = 0; i < n; i += step) out.push(r2(s[2 * i]), r2(s[2 * i + 1]));
    if ((n - 1) % step) out.push(r2(s[2 * n - 2]), r2(s[2 * n - 1]));
    return out;
  });
}

// ---- reactions ----------------------------------------------------------------

function react(k, emoji) {
  switch (emoji) {
    case '🎉': if (k.spinT === null) k.spinT = -rand() * 0.35; break;
    case '😱': {
      const dx = k.x - W / 2, dy = k.y - H / 2, d = Math.hypot(dx, dy) || 1;
      k.vx += dx / d * 450 * S; k.vy += dy / d * 320 * S;
      k.giggle = Math.max(k.giggle, 0.5);
      break;
    }
    case '💀': k.dead = 2.5 + rand() * 1.5; break;
    case '🤯': if (k.puffT === null) k.puffT = -rand() * 0.2; break;
    case '😂': k.giggle = 2.2; break;
    case '🔥': {
      const a = Math.atan2(k.vy, k.vx || k.face);
      k.vx += Math.cos(a) * 520 * S; k.vy += Math.sin(a) * 260 * S;
      k.fire = 1.6; k.heading = a;
      break;
    }
    case '❤️':
      if (fx.length < 260) fx.push({ type: 'heart', x: k.x, y: k.y - k.h * sizeOf(k) / 2, vx: (rand() - 0.5) * 30, vy: -70, r: 9 * S, life: 1.6, color: '#ff6b9a' });
      k.vy -= 140 * S;
      break;
    default:   // 👏 and anything else: a happy jump
      k.vy = Math.min(k.vy, 0) - (300 + rand() * 160) * S;
      if (k.kind === 'hopper') k.squash = 0.4;
  }
}

vn.onReact(emoji => {
  if (time - lastReact < 0.12) return;
  lastReact = time;
  for (const k of creatures) if (!k.leaving) react(k, emoji);
  if (time - lastReactSound > 0.3) {
    lastReactSound = time;
    vn.tone(420 + rand() * 260, 0.12, { type: 'triangle', gain: 0.05, slide: 900 });
  }
});

// ---- drawing ------------------------------------------------------------------

function drawBackground(t, dt) {
  const g = ctx.createLinearGradient(0, 0, 0, H);
  g.addColorStop(0, '#0c3058');
  g.addColorStop(0.55, '#081c3a');
  g.addColorStop(1, '#030a18');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, W, H);

  // shafts of light from the surface
  ctx.save();
  ctx.globalCompositeOperation = 'lighter';
  for (let i = 0; i < 6; i++) {
    const x = W * (0.08 + i * 0.17) + Math.sin(t * 0.13 + i * 1.7) * 60 * S;
    const lean = Math.sin(i * 2.1 + 0.5) * W * 0.12;
    const spread = (110 + 40 * Math.sin(t * 0.2 + i)) * S;
    const rg = ctx.createLinearGradient(0, 0, 0, H * 0.85);
    rg.addColorStop(0, `rgba(140, 205, 255, ${0.07 + 0.03 * Math.sin(t * 0.5 + i * 2)})`);
    rg.addColorStop(1, 'rgba(140, 205, 255, 0)');
    ctx.fillStyle = rg;
    ctx.beginPath();
    ctx.moveTo(x - 26 * S, 0);
    ctx.lineTo(x + 26 * S, 0);
    ctx.lineTo(x + lean + spread, H * 0.85);
    ctx.lineTo(x + lean - spread, H * 0.85);
    ctx.fill();
  }
  ctx.restore();

  // slow rising specks and bubbles
  while (ambient.length < 46) ambient.push({ fx: rand(), y: rand() * H, r: 1 + rand() * 3.5, vy: 12 + rand() * 30, ph: rand() * TAU });
  ctx.strokeStyle = 'rgba(190, 225, 255, 0.22)';
  ctx.lineWidth = 1.2;
  for (const b of ambient) {
    b.y -= b.vy * S * dt;
    if (b.y < -10) { b.y = H + 10; b.fx = rand(); }
    ctx.beginPath();
    ctx.arc(b.fx * W + Math.sin(time * 0.9 + b.ph) * 8 * S, b.y, b.r * S + 0.5, 0, TAU);
    ctx.stroke();
  }
}

// sea floor: a wavy sandbank with doodled weeds
const weeds = Array.from({ length: 11 }, (_, i) => ({ fx: (i + 0.2 + rand() * 0.6) / 11, h: 60 + rand() * 120, ph: rand() * TAU, hue: rand() < 0.5 ? 160 : 120 }));
const floorAt = x => floorY + 5 * S * Math.sin(x * 0.006 + 1) + 3 * S * Math.sin(x * 0.019);

function drawFloor(t) {
  for (const w of weeds) {
    const bx = w.fx * W, by = floorAt(bx) + 6 * S, h = w.h * S;
    ctx.beginPath();
    for (let i = 0; i <= 12; i++) {
      const f = i / 12;
      const x = bx + Math.sin(t * 1.1 + f * 3.2 + w.ph) * 14 * S * f + Math.sin(f * 9 + w.ph) * 5 * S;
      const y = by - h * f;
      i ? ctx.lineTo(x, y) : ctx.moveTo(x, y);
    }
    ctx.lineCap = 'round'; ctx.lineJoin = 'round';
    ctx.strokeStyle = `hsla(${w.hue}, 60%, 55%, 0.16)`; ctx.lineWidth = 9 * S; ctx.stroke();
    ctx.strokeStyle = `hsla(${w.hue}, 60%, 60%, 0.55)`; ctx.lineWidth = 2.5 * S; ctx.stroke();
  }
  const g = ctx.createLinearGradient(0, floorY - 10 * S, 0, H);
  g.addColorStop(0, '#1d2e4a');
  g.addColorStop(1, '#0a1222');
  ctx.beginPath();
  ctx.moveTo(0, H);
  for (let x = 0; x <= W + 40; x += 40) ctx.lineTo(x, floorAt(x));
  ctx.lineTo(W, H);
  ctx.closePath();
  ctx.fillStyle = g;
  ctx.fill();
  ctx.beginPath();
  for (let x = 0; x <= W + 40; x += 40) x ? ctx.lineTo(x, floorAt(x)) : ctx.moveTo(x, floorAt(x));
  ctx.strokeStyle = 'rgba(170, 200, 240, 0.35)';
  ctx.lineWidth = 2 * S;
  ctx.stroke();
}

function creaturePath(k, size) {
  const P = KINDS[k.kind];
  const speed = Math.hypot(k.vx, k.vy);
  const amp = (P.amp + (k.giggle > 0 ? 0.06 : 0)) * size * (0.5 + Math.min(1, speed / (140 * S)));
  const face = k.face, drift = k.kind === 'drifter';
  const paths = new Map();   // ink colour → Path2D
  k.strokes.forEach((s, si) => {
    const ink = k.colors[si] ?? k.color;
    let path = paths.get(ink);
    if (!path) paths.set(ink, path = new Path2D());
    const n = s.length / 2;
    let px = 0, py = 0;
    for (let i = 0; i < n; i++) {
      const u = s[2 * i], v = s[2 * i + 1];
      let x = u * size, y = v * size;
      if (amp) {
        const behind = clamp(0.5 - u * face, 0, 1);   // 0 at the nose, 1 at the tail
        y += amp * behind ** 1.5 * Math.sin(behind * P.waves * TAU - k.phase);
      }
      if (drift && v > 0) x += v * size * 0.18 * Math.sin(v * 9 - k.phase * 1.3);
      if (i === 0) path.moveTo(x, y);
      else if (i === 1) path.lineTo((px + x) / 2, (py + y) / 2);
      else path.quadraticCurveTo(px, py, (px + x) / 2, (py + y) / 2);
      px = x; py = y;
    }
    path.lineTo(n === 1 ? px + 0.5 : px, py);
  });
  return paths;
}

// A soft halo and a slowly turning dashed ring in the steering player's colour.
function drawGlow(k, dt) {
  k.glow += ((k.pilot ? 1 : 0) - k.glow) * Math.min(1, dt * 5);
  if (k.glow < 0.02 || k.leaving) return;
  const pl = pilots.get(k.pilot) ?? k.lastPilot;
  if (k.pilot) k.lastPilot = pilots.get(k.pilot);
  let color = pl?.color ?? k.color;
  if (!/^#[0-9a-f]{6}$/i.test(color)) color = '#bfe3ff';
  const size = sizeOf(k);
  const r = Math.max(k.w, k.h) * size * 0.62 + 18 * S;
  const a = k.glow * (1 - k.leaving);
  ctx.save();
  ctx.translate(k.x, k.y);
  const g = ctx.createRadialGradient(0, 0, r * 0.2, 0, 0, r * 1.25);
  g.addColorStop(0, color + '00');
  g.addColorStop(0.6, color + '30');
  g.addColorStop(1, color + '00');
  ctx.globalAlpha = a;
  ctx.fillStyle = g;
  ctx.beginPath();
  ctx.arc(0, 0, r * 1.25, 0, TAU);
  ctx.fill();
  ctx.rotate(time * 0.6);
  ctx.setLineDash([14 * S, 10 * S]);
  ctx.lineWidth = 3 * S;
  ctx.strokeStyle = color;
  ctx.globalAlpha = a * (0.65 + 0.25 * Math.sin(time * 4));
  ctx.beginPath();
  ctx.arc(0, 0, r, 0, TAU);
  ctx.stroke();
  ctx.restore();
}

function drawCreature(k) {
  const size = sizeOf(k);
  const alpha = (1 - k.leaving) * fadeIn(k);
  if (alpha <= 0.01) return;
  let sx = 1, sy = 1;
  if (k.kind === 'drifter') { const p = Math.sin(k.phase); sx = 1 + 0.1 * p; sy = 1 - 0.1 * p; }
  if (k.kind === 'hopper') {
    const st = k.onFloor ? 0 : clamp(Math.abs(k.vy) / (900 * S), 0, 0.3);
    sx = 1 + 0.3 * k.squash - st * 0.4; sy = 1 - 0.3 * k.squash + st;
  }
  const breathe = 1 + 0.025 * Math.sin(time * 2 + k.id);
  const puff = k.puffT !== null && k.puffT > 0 ? 1 + 0.5 * Math.sin(k.puffT * Math.PI) : 1;
  const scale = easeOutBack(k.grow) * breathe * puff * (1 - 0.7 * k.leaving ** 2);
  const spin = k.spinT !== null && k.spinT > 0 ? easeInOut(k.spinT) * TAU * (k.face >= 0 ? 1 : -1) : 0;
  const shake = k.giggle > 0 ? Math.sin(time * 45 + k.id) * 3 * S * Math.min(1, k.giggle) : 0;
  const bob = k.kind === 'swimmer' ? Math.sin(k.phase * 0.5) * 3 * S : 0;

  k.tagScale = Math.abs(sy * scale);
  ctx.save();
  ctx.translate(k.x + shake, k.y + bob);
  ctx.rotate(k.tilt + spin);
  ctx.scale(sx * scale, sy * scale * k.flip);
  const paths = creaturePath(k, size);
  const lw = Math.max(2, size * 0.022);
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  if (k.flash > 0 || k.fire > 0) {
    ctx.globalAlpha = alpha * Math.min(0.35, Math.max(k.flash, k.fire) * 0.18);
    ctx.lineWidth = lw * 7;
    for (const [ink, path] of paths) { ctx.strokeStyle = k.fire > 0 ? '#ffb347' : ink; ctx.stroke(path); }
  }
  // neon: a wide faint halo, the ink itself, then a thin white-hot core, per colour
  for (const [ink, path] of paths) {
    ctx.strokeStyle = ink;
    ctx.globalAlpha = alpha * 0.25;
    ctx.lineWidth = lw * 3.4;
    ctx.stroke(path);
    ctx.globalAlpha = alpha;
    ctx.lineWidth = lw;
    ctx.stroke(path);
  }
  ctx.globalAlpha = alpha * 0.5;
  ctx.strokeStyle = '#ffffff';
  ctx.lineWidth = lw * 0.35;
  for (const path of paths.values()) ctx.stroke(path);
  ctx.restore();
}

const fadeIn = k => Math.min(1, k.grow * 3);

function drawTag(k) {
  if (!k.name || k.grow < 0.4 || k.leaving > 0.5) return;
  const size = sizeOf(k);
  const font = Math.round(Math.max(11, 17 * S));
  const pl = k.pilot ? pilots.get(k.pilot) : null;
  const text = !pl ? k.name : k.pilot === k.owner ? `🎮 ${k.name}` : `${k.name} · 🎮 ${pl.name}`;
  ctx.font = `${k.owner || pl ? 700 : 'italic 600'} ${font}px system-ui, sans-serif`;
  if (k.tagFont !== font || k.tagText !== text) { k.tagFont = font; k.tagText = text; k.tagW = ctx.measureText(text).width; }
  const halfH = k.h * size / 2 * (k.tagScale ?? 1);
  let y = k.y + halfH + font * 0.95 + 4;
  if (y > floorY - font * 0.6) y = k.y - halfH - font * 0.95 - 4;
  const w = k.tagW + font * 1.1, h = font * 1.5;
  ctx.globalAlpha = 1 - k.leaving * 2;
  ctx.beginPath();
  ctx.roundRect(k.x - w / 2, y - h / 2, w, h, h / 2);
  ctx.fillStyle = 'rgba(4, 10, 26, 0.72)';
  ctx.fill();
  if (k.owner || pl) {
    ctx.strokeStyle = pl ? pl.color : k.color;
    ctx.lineWidth = pl ? 2.5 : 1.5;
    ctx.stroke();
  }
  ctx.fillStyle = pl ? pl.color : k.owner ? k.color : 'rgba(200, 216, 240, 0.7)';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(text, k.x, y + 1);
  ctx.globalAlpha = 1;
}

function heart(x, y, r) {
  ctx.beginPath();
  ctx.moveTo(x, y + r * 0.9);
  ctx.bezierCurveTo(x - r * 1.6, y - r * 0.2, x - r * 0.7, y - r * 1.4, x, y - r * 0.5);
  ctx.bezierCurveTo(x + r * 0.7, y - r * 1.4, x + r * 1.6, y - r * 0.2, x, y + r * 0.9);
  ctx.fill();
}

function drawFx(dt) {
  for (let i = fx.length - 1; i >= 0; i--) {
    const e = fx[i];
    e.life -= dt;
    if (e.life <= 0) { fx.splice(i, 1); continue; }
    if (e.type === 'ring') {
      e.r += 260 * S * dt;
      ctx.globalAlpha = Math.min(1, e.life) * 0.7;
      ctx.strokeStyle = e.color;
      ctx.lineWidth = 3 * S;
      ctx.beginPath();
      ctx.arc(e.x, e.y, e.r, 0, TAU);
      ctx.stroke();
    } else if (e.type === 'bubble') {
      e.x += (e.vx + Math.sin(e.life * 5) * 12) * S * dt;
      e.y += e.vy * S * dt;
      ctx.globalAlpha = Math.min(1, e.life) * 0.6;
      ctx.strokeStyle = e.color;
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.arc(e.x, e.y, e.r * S + 0.5, 0, TAU);
      ctx.stroke();
    } else if (e.type === 'heart') {
      e.x += e.vx * S * dt;
      e.y += e.vy * S * dt;
      ctx.globalAlpha = Math.min(1, e.life);
      ctx.fillStyle = e.color;
      heart(e.x, e.y, e.r * (1 + (1.6 - e.life) * 0.3));
    }
  }
  ctx.globalAlpha = 1;
}

// top-left: how to play; top-centre: who just released what
function drawHud(dt) {
  const players = vn.players.length;
  const f = Math.round(Math.max(12, 24 * S));
  ctx.textAlign = 'left';
  ctx.textBaseline = 'top';
  ctx.font = `800 ${f}px system-ui, sans-serif`;
  ctx.fillStyle = 'rgba(235, 245, 255, 0.85)';
  ctx.fillText('Draw a creature on your phone, Release it, then steer it!', 28 * S, 24 * S);
  ctx.font = `600 ${Math.round(f * 0.7)}px system-ui, sans-serif`;
  ctx.fillStyle = 'rgba(180, 205, 235, 0.7)';
  const n = creatures.filter(here).length;
  const steering = creatures.filter(k => k.pilot).length;
  ctx.fillText(`${n} creatures in the pond${players ? ` · ${players} artist${players === 1 ? '' : 's'}` : ''}${steering ? ` · ${steering} steered` : ''}`, 28 * S, 24 * S + f * 1.3);

  const nf = Math.round(Math.max(13, 26 * S));
  ctx.textAlign = 'center';
  let y = 92 * S;
  for (let i = notes.length - 1; i >= 0; i--) {
    const m = notes[i];
    m.life -= dt;
    if (m.life <= 0) { notes.splice(i, 1); continue; }
  }
  for (const m of notes) {
    ctx.globalAlpha = Math.min(1, m.life, (4 - m.life) * 4);
    ctx.font = `800 ${nf}px system-ui, sans-serif`;
    ctx.fillStyle = m.color;
    ctx.fillText(m.text, W / 2, y);
    y += nf * 1.4;
  }
  ctx.globalAlpha = 1;
}

// ---- wiring -------------------------------------------------------------------

layout();
{
  const doodles = makeDoodles(rand);
  doodles.forEach((d, i) => {
    const k = makeCreature({ strokes: d.strokes, colors: d.colors, color: vn.palette[(i * 5 + 1) % vn.palette.length], name: d.name, kind: d.kind,
      x: W * (0.1 + (i + 0.5) / doodles.length * 0.8), y: H * (0.25 + rand() * 0.45) });
    k.grow = 1;
    k.sizeMul *= 0.85;   // a touch smaller than the drawings people send
    creatures.push(k);
  });
}

vn.onJoin(p => { pilotFor(p); vn.toPhone(p.id, { text: 'Draw a creature, then tap Release!' }); });
vn.onLeave(p => {
  if (pilots.delete(p.id)) pondDirty = true;
});

vn.onInput((p, input) => {
  if (input.type === 'pad') { onPad(p, input); return; }
  if (input.type !== 'custom' || !input.data) return;
  if (input.data.type === 'pick') {
    const k = live(Number(input.data.id));
    if (!k) { vn.toPhone(p.id, { text: 'That one swam off! Pick another.' }); pondDirty = true; return; }
    pilotFor(p);
    assign(p.id, k.id);
    const pl = pilots.get(p.id);
    pl.lastActive = time; pl.lastInput = time;   // light it up straight away
    vn.toPhone(p.id, { text: `You're steering ${k.name || 'a creature'} (${KINDS[k.kind].label}).` });
    vn.vibrate(p.id, 30);
    return;
  }
  if (input.data.type !== 'creature') return;
  const strokes = cleanStrokes(input.data.strokes, input.data.colors);
  if (!strokes) { vn.toPhone(p.id, { text: 'Draw a little more, then Release!' }); return; }
  if (time - (lastRelease.get(p.id) ?? -99) < COOLDOWN) { vn.toPhone(p.id, { text: 'One at a time! Try again in a second.' }); return; }
  lastRelease.set(p.id, time);
  const k = release(p, strokes);
  pilotFor(p);
  assign(p.id, k.id);   // steer the newest
  vn.toPhone(p.id, { text: `It's a ${KINDS[k.kind].label}! Drag to steer it.` });
  vn.vibrate(p.id, 60);
});

vn.onEnd(() => { ending = true; });

vn.loop(dt => {
  time += dt;
  layout();
  drawBackground(time, dt);
  drawFloor(time);
  updatePilots();
  for (const k of creatures) update(k, dt);
  creatures = creatures.filter(k => k.leaving < 1);
  for (const k of creatures) drawGlow(k, dt);
  for (const k of creatures) if (!k.pilot) drawCreature(k);
  for (const k of creatures) if (k.pilot) drawCreature(k);   // steered ones on top
  for (const k of creatures) drawTag(k);
  drawFx(dt);
  drawHud(dt);
  if (ending) {
    fadeOut = Math.min(1, fadeOut + dt * 1.2);
    ctx.fillStyle = `rgba(2, 6, 14, ${fadeOut})`;
    ctx.fillRect(0, 0, W, H);
  }
});

vn.ready();
