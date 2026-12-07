// Sketch Swarm: doodles drawn on phones come alive and swim around the big screen.
//
// The controller (controller.html) sends { type: 'creature', strokes: [[x, y, x, y, …], …], colors }
// with points in 0..1 and colors[i] = stroke i's ink ('#rrggbb', or null for the player's colour).
// Each drawing's shape decides its body plan (shape.js: legs → walker, fins/tail → swimmer, long →
// slitherer, round/dangly → floater, wings → flyer, legs + fins → amphibian), which decides where it
// lives and how it moves; a personality (one of four, random) flavours that.
// After releasing, the phone switches to steering: pad input (stick, buttons = the creature's actions)
// moves the player's chosen creature, { type: 'pick', id } chooses which one. The pond's
// creatures go to phones as vn.phoneState('*', { pond }) so they can pick from thumbnails;
// each player's own { me: { steering } } says which one they hold.
import vn from '/sdk/vibenight.js';
import { makeDoodles } from './doodles.js';
import { loadDrawings, saveDrawing, pickStarters } from './gallery.js';
import { analyse, axisOf, rotateStrokes, classify, mixFeatures, ARCH } from './shape.js';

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

// Personalities: a random flavour on top of the body plan. `pace` scales speed; `dash` is the
// label of the first action button for body plans that don't name their own.
const KINDS = {
  swimmer: { adj: 'graceful', pace: 1,    dash: { label: 'Dash', icon: '💨' } },
  darter:  { adj: 'speedy',   pace: 1.3,  dash: { label: 'Zip', icon: '⚡' } },
  drifter: { adj: 'dreamy',   pace: 0.7,  dash: { label: 'Pulse', icon: '🌀' } },
  hopper:  { adj: 'bouncy',   pace: 1,    dash: { label: 'Leap', icon: '🦘' } },
};

// Body plans (from shape.js): where they live and how their drawing moves.
//   amp/waves: a wave travelling down the body to the tail · freq: its speed
//   air: lives above the surface · ground: gravity holds it on the sea bed
//   dash: its own label for the first action button
const BODY = {
  walker:    { amp: 0,     waves: 0,   freq: 1.4, ground: true, dash: { label: 'Leap', icon: '🦘' } },
  amphibian: { amp: 0.035, waves: 1,   freq: 1.5, ground: true, dash: { label: 'Leap', icon: '🐸' } },
  swimmer:   { amp: 0.07,  waves: 0.9, freq: 1.6 },
  slitherer: { amp: 0.1,   waves: 1.5, freq: 1.3, dash: { label: 'Lunge', icon: '🐍' } },
  floater:   { amp: 0,     waves: 0,   freq: 1.0, dash: { label: 'Pulse', icon: '🌀' } },
  flyer:     { amp: 0,     waves: 0,   freq: 1.2, air: true, dash: { label: 'Swoop', icon: '🪽' } },
};
const labelOf = k => `${ARCH[k.arch].icon} ${KINDS[k.kind].adj} ${ARCH[k.arch].label}`;
const an = w => /^[aeiou]/.test(w) ? 'an' : 'a';

let creatures = [];
let nextId = 1;
const lastRelease = new Map();   // player id → time of their last creature
let W = 0, H = 0, S = 1, floorY = 0, surfaceY = 0, crowd = 1;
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
  surfaceY = Math.round(H * 0.24);   // above it: air, for flyers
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

// Normalise, read the body plan, and lay long thin bodies flat (a snake drawn on a slant
// slithers sideways along its length).
function shapeUp(strokes) {
  let n = normalise(strokes), a = analyse(n.strokes);
  if (a.arch === 'slitherer') {
    const { angle } = axisOf(n.strokes);
    if (Math.abs(angle) > 0.2) {
      const n2 = normalise(rotateStrokes(n.strokes, -angle)), a2 = analyse(n2.strokes);
      if (a2.arch === 'slitherer') { n = n2; a = a2; }
    }
  }
  return { ...n, ...a };
}

function makeCreature({ strokes, colors = null, color, name, kind = null, arch = null, owner = null, x, y }) {
  const n = shapeUp(strokes);
  kind ??= pickKind(n.w / Math.max(0.05, n.h));
  return {
    id: nextId++, owner, color, kind, arch: arch ?? n.arch, feat: n.features, headSide: n.headSide,
    parts: n.parts.map(p => ({ ...p, grow: 1 })),
    name: String(name ?? '').slice(0, 18),
    strokes: n.strokes, w: n.w, h: n.h, colors: cleanColors(colors, n.strokes.length),
    x, y, vx: (rand() - 0.5) * 80, vy: 0,
    sizeMul: 0.85 + rand() * 0.3, speedMul: (0.75 + rand() * 0.5) * KINDS[kind].pace,
    gait: rand() * TAU, flap: rand() * TAU, alt: 0.3 + rand() * 0.5, swim: false, pause: 0,
    heading: rand() * TAU, dir: rand() < 0.5 ? -1 : 1, face: rand() < 0.5 ? -1 : 1,
    phase: rand() * 10, tilt: 0, timer: rand() * 2,
    grow: 0, leaving: 0, flash: owner ? 3 : 0, bubbleIn: 2 + rand() * 5,
    squash: 0, onFloor: false, spinT: null, puffT: null, giggle: 0, dead: 0, flip: 1, fire: 0,
    tagW: 0, tagFont: 0, tagText: '', born: time,
    gone: false, reformAt: 0, eatT: 0, attackT: 0, chomp: 0, hurt: 0, bumpCd: 0, actCd: 3 + rand() * 6,
    boost: 0, drinkCd: 0, thirst: 10 + rand() * 25, love: 0, loveWith: null, gen: 0,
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

// Move a new creature into its home: flyers up in the air, walkers down near the sea bed.
function home(k) {
  if (BODY[k.arch].air) k.y = H * 0.1 + surfaceY * 0.45 * rand();
  else if (BODY[k.arch].ground) k.y = floorY - H * (0.08 + rand() * 0.1);
  else k.y = Math.max(k.y, surfaceY + 70 * S);
  return k;
}

function release(p, { strokes, colors }) {
  const k = home(makeCreature({ strokes, colors, color: p.color, name: p.name, owner: p.id, ...spawnPoint() }));
  creatures.push(k);
  // keep it for the starting pond of later plays (this projector browser only)
  saveDrawing({ strokes, colors: k.colors.map(c => c ?? p.color), color: p.color, name: p.name, arch: k.arch, features: k.feat, kind: k.kind });
  pondDirty = true;
  fx.push({ type: 'ring', x: k.x, y: k.y, r: 10, life: 1, color: k.color });
  fx.push({ type: 'ring', x: k.x, y: k.y, r: 0, life: 1.3, color: '#ffffff' });

  const mine = creatures.filter(o => here(o) && o.owner === p.id);
  if (mine.length > MAX_PER_PLAYER) retire(mine[0]);
  const seed = creatures.find(o => here(o) && !o.owner && !heldBy(o.id)) ?? creatures.find(o => here(o) && !o.owner);
  if (seed) swimAway(seed);
  const still = creatures.filter(here);
  if (still.length > MAX_CREATURES) retire(still.find(o => o.owner && o !== k) ?? still[0]);

  notes.push({ text: `${k.name || 'Someone'} released ${an(ARCH[k.arch].label)} ${ARCH[k.arch].label} ${ARCH[k.arch].icon}`, color: k.color, life: 4 });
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

const GRAVITY = 1100;   // for walkers on the sea bed (×S)
const grounded = k => BODY[k.arch].ground && !(k.arch === 'amphibian' && k.swim);

function update(k, dt) {
  if (k.gone) { if (time >= k.reformAt && !k.leaving) reform(k); return; }
  const size = sizeOf(k);
  const halfW = k.w * size / 2, halfH = k.h * size / 2;
  const left = halfW + 12, right = W - halfW - 12;
  const sp = k.speedMul * S * (k.boost > 0 ? 1.7 : 1);
  const B = BODY[k.arch];
  // each body plan keeps to its zone: flyers in the air, everyone else in the water
  const free = k.dead > 0 || k.love > 0 && k.loveWith !== null;
  let top = halfH + 64 * S, bottom = floorY - halfH;
  if (B.air && !free) bottom = Math.max(top, surfaceY - halfH * 0.2);
  else if (!B.air) top = Math.min(bottom, surfaceY + halfH * 0.5);

  k.grow = Math.min(1, k.grow + dt / 0.7);
  for (const t of ['eatT', 'attackT', 'chomp', 'hurt', 'bumpCd', 'actCd', 'boost', 'drinkCd', 'thirst', 'love']) if (k[t] > 0) k[t] = Math.max(0, k[t] - dt);
  for (const p of k.parts) if (p.grow < 1 && time >= p.regrowAt) p.grow = Math.min(1, p.grow + dt / 0.8);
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
    k.vy += ((B.ground ? 0 : -25 * sp) - k.vy) * Math.min(1, 1.5 * dt);
    k.x += k.vx * dt; k.y += k.vy * dt;
    if (k.x < -halfW - 40 || k.x > W + halfW + 40) k.leaving = 1;
    k.face += (k.exit - k.face) * Math.min(1, dt * 3);
    k.tilt += (0 - k.tilt) * Math.min(1, dt * 4);
    k.phase += dt * B.freq * TAU * 1.3;
    k.gait += dt * 9; k.flap += dt * 12;
    return;
  }
  if (pl && k.dead <= 0) {
    steer(k, dt, pl, sp);
  } else if (k.dead > 0) {
    // playing dead: belly up, sinking slowly (walkers drop like a stone)
    k.dead -= dt;
    k.vx *= Math.exp(-2 * dt);
    k.vy += (B.ground ? GRAVITY * S : (40 * S - k.vy) * 2) * dt;
  } else {
    wander(k, dt, sp);
  }
  if (k.dead <= 0) seekLove(k, dt);

  k.x += k.vx * dt;
  k.y += k.vy * dt;

  // walls: bounce, and turn the wanderers around
  if (k.x < left) { k.x = left; k.vx = Math.abs(k.vx) * 0.6; k.dir = 1; if (Math.cos(k.heading) < 0) k.heading = Math.PI - k.heading; }
  if (k.x > right) { k.x = Math.max(left, right); k.vx = -Math.abs(k.vx) * 0.6; k.dir = -1; if (Math.cos(k.heading) > 0) k.heading = Math.PI - k.heading; }
  if (k.y < top) { k.y = top; k.vy = Math.abs(k.vy) * 0.5; if (Math.sin(k.heading) < 0) k.heading = -k.heading; }
  k.onFloor = false;
  if (k.y >= bottom) {
    k.y = bottom;
    if (grounded(k) || k.dead > 0 && B.ground) {
      if (k.vy > 200 * S) k.squash = Math.min(1, k.vy / (GRAVITY * S));
      k.vy = 0;
      k.onFloor = true;
    } else {
      k.vy = -Math.abs(k.vy) * 0.5;
      if (Math.sin(k.heading) > 0) k.heading = -k.heading;
    }
  }

  drinkCheck(k);

  // look where you're going: the drawing flips to face its way (if we know where its head is)
  const speed = Math.hypot(k.vx, k.vy);
  if (Math.abs(k.vx) > 8 * S) k.face += (Math.sign(k.vx) - k.face) * Math.min(1, dt * 3);
  let tiltTo = 0;
  if (k.arch === 'swimmer' || k.arch === 'slitherer' || k.arch === 'amphibian' && k.swim) tiltTo = clamp(0.5 * Math.atan2(k.vy, Math.abs(k.vx) + 30 * S) * Math.sign(k.face || 1), -0.4, 0.4);
  else if (k.arch === 'floater') tiltTo = 0.12 * Math.sin(time * 0.8 + k.id);
  else if (k.arch === 'flyer') tiltTo = clamp(0.3 * Math.atan2(k.vy, Math.abs(k.vx) + 60 * S) * Math.sign(k.face || 1), -0.3, 0.3);
  else if (!k.onFloor) tiltTo = clamp(k.vx / (900 * S), -0.25, 0.25);
  k.tilt += (tiltTo - k.tilt) * Math.min(1, dt * 4);
  const gig = k.giggle > 0 ? 2.2 : 1;
  k.phase += dt * B.freq * TAU * (k.arch === 'floater' ? 1 : 0.55 + Math.min(1.3, speed / (140 * S))) * gig;
  // legs step in time with the ground going by; wings beat harder when climbing
  if (k.onFloor) k.gait += dt * Math.min(16, Math.abs(k.vx) / Math.max(8, size * 0.09)) * gig;
  else k.gait += dt * 3;
  k.flap += dt * (k.arch === 'flyer' ? (k.vy < -20 * S ? 15 : 7) : 4) * gig;

  // the odd bubble from the front (not in the air)
  k.bubbleIn -= dt;
  if (k.bubbleIn <= 0 && !k.leaving) {
    k.bubbleIn = 2.5 + rand() * 5;
    if (k.y > surfaceY) fx.push({ type: 'bubble', x: k.x + k.face * halfW * 0.7, y: k.y - halfH * 0.3, vx: 0, vy: -45 - rand() * 30,
      r: 2.5 + rand() * 3.5, life: 2.5, color: '#bfe3ff' });
  }
}

// On its own: each body plan moves its own way, flavoured by its personality.
function wander(k, dt, sp) {
  const B = BODY[k.arch];
  const spring = thirsty(k);
  if (spring !== null) {
    // head for a drink
    k.dir = spring > k.x ? 1 : -1; k.pause = 0;
    k.heading = Math.atan2(floorY - 140 * S - k.y, spring - k.x);
    if (k.arch === 'floater') k.vx += (k.dir * 60 * sp - k.vx) * dt;
  }
  if (grounded(k)) {
    walk(k, dt, sp, null);
    if (k.arch === 'amphibian') {
      // now and then an amphibian kicks off the bottom for a swim
      k.swimIn = (k.swimIn ?? 4 + rand() * 6) - dt;
      if (k.swimIn <= 0 && k.onFloor) { k.swim = true; k.swimIn = 3 + rand() * 4; k.heading = -Math.PI / 2 + (rand() - 0.5) * 1.6; }
    }
    return;
  }
  if (k.arch === 'amphibian') {
    k.swimIn -= dt;
    if (k.swimIn <= 0) { k.swim = false; k.swimIn = 5 + rand() * 7; }
  }
  if (k.arch === 'flyer') {
    // glide along, flapping back up whenever it sinks below its cruising height
    k.timer -= dt;
    if (k.timer <= 0) { k.timer = 2 + rand() * 4; if (rand() < 0.3) k.dir = -k.dir; k.alt = 0.25 + rand() * 0.55; }
    const want = 64 * S + (surfaceY - 64 * S) * k.alt;
    k.vy += 260 * S * dt;
    if (k.y > want) k.vy -= 620 * S * dt * (1 + (k.y - want) / (60 * S));
    k.vx += (k.dir * 150 * sp - k.vx) * Math.min(1, 1.2 * dt);
    k.vy *= Math.exp(-1.5 * dt);
    return;
  }
  if (k.arch === 'floater') {
    k.timer -= dt;
    if (k.timer <= 0) {
      k.timer = 1.4 + rand() * 1.4;
      const low = clamp((k.y - surfaceY) / (H * 0.45), 0.25, 1.1);   // weaker pulses up high, so they hover mid-pond
      k.vy -= (100 + rand() * 70) * sp * low;
      k.vx += (rand() - 0.5) * 90 * sp;
    }
    k.vy += 45 * sp * dt;
    const drag = Math.exp(-1.3 * dt);
    k.vx *= drag; k.vy *= drag;
    return;
  }
  // swimmers, slitherers, swimming amphibians
  if (k.kind === 'darter' && k.arch === 'swimmer') {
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
    return;
  }
  const slither = k.arch === 'slitherer';
  k.heading += (rand() - 0.5) * (slither ? 1.2 : 2.4) * dt + Math.sin(time * 0.3 + k.id) * 0.3 * dt;
  if (slither) {
    // eels like the lower water: lean the heading down when high up
    const lowWater = surfaceY + (floorY - surfaceY) * 0.6;
    if (k.y < lowWater && Math.sin(k.heading) < 0.2) k.heading += 0.25 * dt * Math.sign(Math.cos(k.heading) || 1);
  }
  const v = (slither ? 110 : 95) * sp, ty = Math.sin(k.heading) * (slither ? 35 : 45) * sp;
  const wiggle = slither ? Math.cos(k.phase * 0.5) * 40 * S : 0;   // a slither: the whole path waves
  k.vx += (Math.cos(k.heading) * v - k.vx) * 1.2 * dt;
  k.vy += (ty + wiggle - k.vy) * 1.2 * dt;
  if (k.arch === 'amphibian') k.vy += 60 * S * dt;
}

// Walking along the sea bed. `st` is the stick when someone's steering, else null.
function walk(k, dt, sp, st) {
  k.vy += GRAVITY * S * dt;
  if (!k.onFloor) { k.vx *= Math.exp(-0.6 * dt); return; }
  let target;
  if (st) {
    target = st.x * 260 * sp;
    if (st.m) k.dir = st.x < -0.1 ? -1 : st.x > 0.1 ? 1 : k.dir;
    k.timer -= dt;
    if (st.y < -0.5 && k.timer <= 0) { k.timer = 0.35; k.vy = -(450 + 350 * -st.y) * S; k.vx = st.x * 260 * sp; return; }
    if (k.kind === 'hopper' && st.m > 0.3 && k.timer <= 0) { k.timer = 0.3 + rand() * 0.2; k.vy = -(300 + rand() * 120) * S; }
  } else {
    k.timer -= dt;
    k.pause = Math.max(0, k.pause - dt);
    if (k.timer <= 0) {
      k.timer = 1.5 + rand() * 3.5;
      const r = rand();
      if (r < 0.2) k.pause = 0.6 + rand() * 1.2;
      else if (r < 0.45) k.dir = -k.dir;
      if (k.kind === 'hopper' || r > 0.9) { k.vy = -(380 + rand() * 260) * S; k.vx = k.dir * (90 + rand() * 120) * sp; return; }
    }
    if (k.kind === 'hopper' && k.timer > 0.4 && rand() < dt * 0.8) { k.vy = -(300 + rand() * 200) * S; k.vx = k.dir * (100 + rand() * 120) * sp; return; }
    const burst = k.kind === 'darter' && k.timer % 2 < 0.5 ? 2.2 : 1;
    target = k.pause > 0 ? 0 : k.dir * 80 * sp * burst;
  }
  k.vx += (target - k.vx) * Math.min(1, 5 * dt);
}

// ---- steering -------------------------------------------------------------------

// The stick, ignoring a stale one (a phone that vanished mid-hold stops repeating it).
function stickOf(pl) {
  if (time - pl.lastInput > STALE_INPUT) return { x: 0, y: 0, m: 0 };
  const x = clamp(pl.pad.x, -1, 1), y = clamp(pl.pad.y, -1, 1), m = Math.min(1, Math.hypot(x, y));
  return m < 0.12 ? { x: 0, y: 0, m: 0 } : { x, y, m };
}

// Each personality steers its own way: swimmers glide, darters snap, drifters lag dreamily;
// walkers walk (stick up jumps), amphibians swim while you push up and sink to walk when you don't.
const STEER = {
  swimmer: { speed: 300, grip: 2.4 },
  darter:  { speed: 400, grip: 4.5 },
  drifter: { speed: 210, grip: 1.3 },
  hopper:  { speed: 280, grip: 2.2 },
};

function steer(k, dt, pl, sp) {
  const st = stickOf(pl), P = STEER[k.kind];
  if (k.arch === 'walker' || k.arch === 'amphibian' && !(st.y < -0.3 || k.swim && st.m && !k.onFloor)) {
    if (k.arch === 'amphibian') k.swim = false;
    walk(k, dt, sp, st);
    return;
  }
  if (k.arch === 'amphibian') k.swim = true;
  const tx = st.x * P.speed * sp, ty = st.y * P.speed * sp * 0.85;
  let grip = P.grip;
  if (k.kind === 'darter' && st.m) {
    // little flicks of the tail on top of the steady pull, so it still darts
    k.timer -= dt;
    if (k.timer <= 0) { k.timer = 0.45 + rand() * 0.5; k.vx += st.x * 160 * sp; k.vy += st.y * 120 * sp; }
  }
  if (k.arch === 'floater') {
    k.vy += 18 * sp * dt;   // a gentle sink, so it still feels like it floats
    // pulses push it the way you're steering
    k.timer -= dt;
    if (k.timer <= 0 && st.m) { k.timer = 0.9 + rand() * 0.5; k.vx += st.x * 70 * sp; k.vy += st.y * 70 * sp - 20 * sp; }
  }
  if (k.arch === 'flyer' && !st.m) k.vy += 60 * S * dt;   // let go: glide down slowly
  if (!st.m) grip *= 0.35;   // let go: coast to a stop
  k.vx += (tx - k.vx) * Math.min(1, grip * dt);
  k.vy += (ty - k.vy) * Math.min(1, grip * dt);
  if (st.m) k.heading = Math.atan2(st.y, st.x);   // so it carries on the same way when you let go
}

function dash(k, pl) {
  const st = stickOf(pl);
  const a = st.m ? Math.atan2(st.y, st.x) : (k.face >= 0 ? 0 : Math.PI);
  k.vx += Math.cos(a) * 620 * S; k.vy += Math.sin(a) * 420 * S;
  if (grounded(k)) k.vy = Math.min(k.vy, 0) - 520 * S;   // walkers leap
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
  eat: { cooldown: 1.2, run: eatAction },
  attack: { cooldown: 1.0, run: attackAction },
  bubbles: { cooldown: 0.6, run: bubbles },
};
const actionsOf = k => k.actions ??= [
  { id: 'dash', ...(BODY[k.arch].dash ?? KINDS[k.kind].dash) },
  { id: 'eat', label: 'Eat', icon: '😋' },
  { id: 'attack', label: 'Attack', icon: '💥' },
  { id: 'bubbles', label: 'Bubbles', icon: '🫧' },
];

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
  if (!k || k.gone) return;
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
    return { id: k.id, name: k.name, color: k.color, kind: labelOf(k), arch: k.arch, owner: k.owner,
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

// ---- interactions: eat, attack, drink -----------------------------------------------
//
// When two creatures bump: a big one may eat a small one (it grows a little; the eaten one
// shatters into drifting stroke fragments and re-forms somewhere else a few seconds later), or
// one attacks (a knock-back, and a limb breaks off and grows back). Players trigger Eat and
// Attack from the steer view; unsteered creatures do it on their own now and then. Nothing
// decays over time: bitten-off parts regrow and eaten creatures come back.

const REFORM = 6;        // seconds before an eaten creature re-forms
const REGROW = 6;        // seconds before a bitten-off part starts growing back
const SPRINGS = [0.52, 0.8];   // fresh-water springs on the sea bed (fractions of the width), away from the info box
const active = k => here(k) && !k.gone;
const mass = k => k.sizeMul * k.sizeMul;
const reach = k => Math.max(k.w, k.h) * sizeOf(k) * 0.4;
const baseSize = k => k.base ??= k.sizeMul;
let lastBoop = -1;

function tell(k, text) {
  if (k.owner) vn.toPhone(k.owner, { text });
  if (k.pilot && k.pilot !== k.owner) vn.toPhone(k.pilot, { text });
}
function note(text, color) {
  notes.push({ text, color, life: 3.5 });
  if (notes.length > 3) notes.shift();
}
const who = k => k.name || 'a creature';

// A stroke of k as a free-floating fragment, in screen space.
function fragment(k, si, vx, vy) {
  const size = sizeOf(k), s = k.strokes[si], n = s.length / 2;
  const mirror = k.headSide ? Math.sign(k.face * k.headSide) || 1 : 1;
  let cx = 0, cy = 0;
  for (let i = 0; i < n; i++) { cx += s[2 * i]; cy += s[2 * i + 1]; }
  cx /= n; cy /= n;
  const pts = new Float32Array(s.length);
  for (let i = 0; i < n; i++) { pts[2 * i] = (s[2 * i] - cx) * size * mirror; pts[2 * i + 1] = (s[2 * i + 1] - cy) * size; }
  fx.push({ type: 'frag', pts, x: k.x + cx * size * mirror, y: k.y + cy * size, vx, vy, rot: k.tilt, vr: (rand() - 0.5) * 4,
    color: k.colors[si] ?? k.color, lw: Math.max(2, size * 0.022), life: 2.4 + rand() * 0.8 });
}

// Eaten: every stroke flies apart, drifts and fades; the creature re-forms later.
function shatter(k) {
  const size = sizeOf(k);
  const step = Math.max(1, Math.ceil(k.strokes.length / 24));
  for (let si = 0; si < k.strokes.length; si += step) {
    if (fx.length > 300) break;
    const s = k.strokes[si];
    const dx = s[0], dy = s[1], d = Math.hypot(dx, dy) || 1;
    const sp = (60 + rand() * 140) * S;
    fragment(k, si, k.vx * 0.3 + dx / d * sp, k.vy * 0.3 + dy / d * sp - 30 * S);
  }
  for (let i = 0; i < 10 && fx.length < 320; i++) {
    fx.push({ type: 'bubble', x: k.x + (rand() - 0.5) * size * 0.5, y: k.y + (rand() - 0.5) * size * 0.4,
      vx: (rand() - 0.5) * 60, vy: -40 - rand() * 80, r: 2 + rand() * 5, life: 1.4 + rand(), color: k.color });
  }
  k.gone = true;
  k.reformAt = time + REFORM;
  k.vx = k.vy = 0;
  k.love = 0; k.loveWith = null;
}

function reform(k) {
  const p = home({ ...spawnPoint(), arch: k.arch });
  k.x = p.x; k.y = p.y;
  k.gone = false;
  k.grow = 0;
  k.dead = 0;
  k.vx = (rand() - 0.5) * 80; k.vy = 0;
  for (const part of k.parts) { part.grow = 1; part.regrowAt = 0; }
  fx.push({ type: 'ring', x: k.x, y: k.y, r: 10, life: 1, color: k.color });
  tell(k, `${who(k)} re-formed! Back in the pond.`);
}

function eat(a, b) {
  shatter(b);
  a.sizeMul = Math.min(baseSize(a) * 1.5, a.sizeMul * 1.08);
  a.chomp = 0.4;
  a.eatT = 0;
  note(`${who(a)} ate ${who(b)}! 😋`, a.color);
  tell(b, `${who(a)} ate your ${ARCH[b.arch].label}! It re-forms in ${REFORM} s.`);
  vn.tone(160, 0.12, { type: 'square', gain: 0.05, slide: 90 });
  vn.tone(120, 0.1, { type: 'square', gain: 0.05, slide: 70, when: 0.12 });
}

// Attack: knock the other back and break off one of its limbs (it grows back).
function attack(a, b) {
  const dx = b.x - a.x, dy = b.y - a.y, d = Math.hypot(dx, dy) || 1, nx = dx / d, ny = dy / d;
  b.vx += nx * 520 * S; b.vy += ny * 360 * S - (BODY[b.arch].ground ? 300 * S : 0);
  a.vx -= nx * 140 * S; a.vy -= ny * 100 * S;
  b.hurt = 0.6; b.giggle = Math.max(b.giggle, 0.3);
  a.attackT = 0;
  const limbs = [], whole = k => k.parts.filter(p => p.role !== 'body' && p.grow >= 1).length;
  b.parts.forEach((p, i) => { if (p.role !== 'body' && p.grow >= 1) limbs.push(i); });
  if (limbs.length && whole(b) > (b.parts.length - 1) / 2) {
    const pref = limbs.filter(i => /leg|tail|fin|wing|tentacle/.test(b.parts[i].role));
    const si = (pref.length ? pref : limbs)[Math.floor(rand() * (pref.length || limbs.length))];
    fragment(b, si, nx * 160 * S + b.vx * 0.2, ny * 120 * S - 40 * S);
    b.parts[si].grow = 0;
    b.parts[si].regrowAt = time + REGROW;
  }
  fx.push({ type: 'ring', x: (a.x + b.x) / 2, y: (a.y + b.y) / 2, r: 6, life: 0.5, color: '#ff4d6d' });
  vn.tone(110, 0.14, { type: 'sawtooth', gain: 0.05, slide: 60 });
}

// Two creatures touching. Returns nothing; may eat, attack, merge or just boop.
function bump(a, b) {
  if (a.love > 0 && b.love > 0 && canMerge(a, b)) { mergeQueue.push([a, b]); return; }
  for (const [x, y] of [[a, b], [b, a]]) {
    if (x.eatT > 0) { if (mass(x) >= mass(y) * 1.05) eat(x, y); else { attack(x, y); tell(x, `${who(y)} is too big to eat: you bit it instead!`); } return; }
    if (x.attackT > 0) { attack(x, y); return; }
  }
  if (a.bumpCd > 0 || b.bumpCd > 0) return;
  a.bumpCd = b.bumpCd = 0.8;
  for (const [x, y] of rand() < 0.5 ? [[a, b], [b, a]] : [[b, a], [a, b]]) {
    if (x.pilot || x.actCd > 0 || x.dead > 0) continue;
    x.actCd = 7 + rand() * 9;
    if (mass(x) >= mass(y) * 1.25 && rand() < 0.6) { eat(x, y); return; }
    if (rand() < (x.kind === 'darter' || x.feat.legs ? 0.45 : 0.2)) { attack(x, y); return; }
  }
  a.squash = Math.max(a.squash, 0.3); b.squash = Math.max(b.squash, 0.3);
  if (time - lastBoop > 0.25) { lastBoop = time; vn.tone(300 + rand() * 200, 0.06, { type: 'sine', gain: 0.04, slide: 200 }); }
}

// Once a frame: overlapping creatures push apart and interact.
function interact() {
  const list = creatures.filter(k => active(k) && k.grow > 0.6);
  for (let i = 0; i < list.length; i++) {
    const a = list[i], ra = reach(a);
    for (let j = i + 1; j < list.length; j++) {
      const b = list[j], rb = reach(b);
      const dx = b.x - a.x, dy = b.y - a.y, min = (ra + rb) * 0.85;
      if (dx * dx + dy * dy >= min * min) continue;
      const d = Math.hypot(dx, dy) || 1, nx = dx / d, ny = dy / d, o = (min - d) * 0.25;
      a.x -= nx * o; a.y -= ny * o; b.x += nx * o; b.y += ny * o;
      const rel = (b.vx - a.vx) * nx + (b.vy - a.vy) * ny;
      if (rel < 0) { a.vx += nx * rel * 0.5; a.vy += ny * rel * 0.5; b.vx -= nx * rel * 0.5; b.vy -= ny * rel * 0.5; }
      bump(a, b);
      if (a.gone) break;
    }
  }
}

// The nearest other creature within `range` (in multiples of both reaches), or null.
function nearestTo(k, range = 2.2) {
  let best = null, bd = Infinity;
  for (const o of creatures) {
    if (o === k || !active(o)) continue;
    const d = Math.hypot(o.x - k.x, o.y - k.y);
    if (d < (reach(k) + reach(o)) * range && d < bd) { bd = d; best = o; }
  }
  return best;
}

function lunge(k, pl, power) {
  const t = nearestTo(k), st = stickOf(pl);
  const a = t ? Math.atan2(t.y - k.y, t.x - k.x) : st.m ? Math.atan2(st.y, st.x) : (k.face >= 0 ? 0 : Math.PI);
  k.vx += Math.cos(a) * power * S; k.vy += Math.sin(a) * power * S * (grounded(k) ? 0.6 : 1);
  if (grounded(k) && k.onFloor) k.vy -= 200 * S;
}

function eatAction(k, pl) {
  k.eatT = 0.5;
  k.chomp = 0.35;
  lunge(k, pl, 420);
  vn.tone(260, 0.08, { type: 'square', gain: 0.035, slide: 160 });
}

function attackAction(k, pl) {
  k.attackT = 0.5;
  k.flash = Math.max(k.flash, 0.6);
  lunge(k, pl, 560);
  vn.tone(200, 0.1, { type: 'sawtooth', gain: 0.035, slide: 120 });
}

// Springs: swim (or walk) through the bubbling column for a drink: a speed boost for a while.
const springX = f => f * W;
function drinkCheck(k) {
  if (k.gone || k.drinkCd > 0 || BODY[k.arch].air && k.y < surfaceY) return;
  const size = sizeOf(k), halfH = k.h * size / 2;
  for (const f of SPRINGS) {
    if (Math.abs(k.x - springX(f)) < 40 * S + k.w * size * 0.3 && k.y + halfH > floorY - 300 * S) {
      k.boost = 3; k.drinkCd = 8; k.thirst = 18 + rand() * 22; k.flash = Math.max(k.flash, 1.2);
      fx.push({ type: 'ring', x: k.x, y: k.y, r: 8, life: 0.8, color: '#7ff0ff' });
      if (k.pilot || k.owner) tell(k, `${who(k)} had a drink: speed boost! 💧`);
      vn.tone(500, 0.08, { type: 'sine', gain: 0.04, slide: 300 });
      vn.tone(420, 0.08, { type: 'sine', gain: 0.04, slide: 260, when: 0.1 });
      return;
    }
  }
}
// A thirsty creature heads for the nearest spring.
function thirsty(k) {
  if (k.thirst > 0 || BODY[k.arch].air) return null;
  let best = null;
  for (const f of SPRINGS) if (!best || Math.abs(springX(f) - k.x) < Math.abs(best - k.x)) best = springX(f);
  return best;
}

let springPuff = 0;
function drawSprings(dt) {
  springPuff -= dt;
  const emit = springPuff <= 0 && fx.length < 280;
  if (emit) springPuff = 0.14;
  for (const f of SPRINGS) {
    const x = springX(f), y = floorAt(x) + 4 * S;
    const g = ctx.createRadialGradient(x, y, 0, x, y, 70 * S);
    g.addColorStop(0, 'rgba(127, 240, 255, 0.35)');
    g.addColorStop(1, 'rgba(127, 240, 255, 0)');
    ctx.fillStyle = g;
    ctx.fillRect(x - 70 * S, y - 70 * S, 140 * S, 140 * S);
    ctx.beginPath();
    ctx.ellipse(x, y, 26 * S, 9 * S, 0, Math.PI, TAU);
    ctx.strokeStyle = 'rgba(127, 240, 255, 0.7)';
    ctx.lineWidth = 2.5 * S;
    ctx.stroke();
    if (emit) fx.push({ type: 'bubble', x: x + (rand() - 0.5) * 24 * S, y: y - 8 * S, vx: (rand() - 0.5) * 10, vy: -70 - rand() * 60,
      r: 2 + rand() * 4, life: 3.5, color: '#7ff0ff' });
  }
}

// ---- love and merging ---------------------------------------------------------------
//
// A ❤️ from a creature's owner (or whoever is steering a pond local) makes that creature fall
// for its nearest neighbour: they swim to each other and merge into one when they touch. A ❤️
// from anyone else gives everyone a moment of love: any two lovers who bump merge. The merged
// creature has both drawings side by side, both sets of colours, and both sets of features
// (legs + fins = amphibian). It always means one creature fewer, so the caps hold.

const MERGE_GAP = 6;     // seconds between merges anywhere in the pond
const MAX_GEN = 2;       // a creature made of 4 drawings doesn't merge again
const MIN_POND = 6;      // no merging when the pond is this empty
let lastMerge = -99;
const mergeQueue = [];

const canMerge = (a, b) => a !== b && active(a) && active(b) && a.gen < MAX_GEN && b.gen < MAX_GEN &&
  time - lastMerge > MERGE_GAP && creatures.filter(active).length > MIN_POND;

function applyMerges() {
  for (const [a, b] of mergeQueue) if (canMerge(a, b)) merge(a, b);
  mergeQueue.length = 0;
}

const HEX6 = /^#[0-9a-f]{6}$/i;
function mixColor(a, b) {
  if (!HEX6.test(a) || !HEX6.test(b)) return a;
  const ch = (c, i) => parseInt(c.slice(1 + 2 * i, 3 + 2 * i), 16);
  return '#' + [0, 1, 2].map(i => Math.round((ch(a, i) + ch(b, i)) / 2).toString(16).padStart(2, '0')).join('');
}
// "Bloop" + "Noodle" → "Bloodle"
const blendNames = (a, b) => (a.slice(0, Math.ceil(a.length / 2)) + b.slice(Math.floor(b.length / 2))).slice(0, 18) || a || b;

function merge(a, b) {
  lastMerge = time;
  const sa = sizeOf(a), sb = sizeOf(b);
  const side = b.x >= a.x ? 1 : -1;
  const hs = a.headSide || b.headSide;
  const flip = k => (k.headSide && hs ? k.headSide * hs : 1);
  // both drawings in screen units, side by side with a little overlap
  const raw = [];
  const add = (k, scale, ox) => {
    const m = flip(k);
    k.strokes.forEach((s, i) => {
      const o = new Float32Array(s.length);
      for (let j = 0; j < s.length; j += 2) { o[j] = s[j] * scale * m + ox; o[j + 1] = s[j + 1] * scale; }
      const p = k.parts[i];
      raw.push({ s: o, ink: k.colors[i] ?? k.color, len: s.length,
        part: { ...p, px: p.px * scale * m + ox, py: p.py * scale, side: p.side * m, span: p.span * scale, grow: 1, regrowAt: 0 } });
    });
  };
  add(a, sa, 0);
  add(b, sb, side * (a.w * sa + b.w * sb) / 2 * 0.8);
  // keep it within the stroke and point budgets: bodies first, then the longest strokes
  let keep = raw;
  if (keep.length > MAX_STROKES) {
    const order = [...keep].sort((x, y) => (y.part.role === 'body') - (x.part.role === 'body') || y.len - x.len).slice(0, MAX_STROKES);
    keep = keep.filter(r => order.includes(r));
  }
  let total = keep.reduce((n, r) => n + r.s.length / 2, 0);
  while (total > MAX_POINTS) {
    total = 0;
    for (const r of keep) {
      const n = r.s.length / 2;
      if (n > 4) {
        const out = [];
        for (let i = 0; i < n; i += 2) out.push(r.s[2 * i], r.s[2 * i + 1]);
        if ((n - 1) % 2) out.push(r.s[2 * n - 2], r.s[2 * n - 1]);
        r.s = Float32Array.from(out);
      }
      total += r.s.length / 2;
    }
  }
  // re-centre into a box of size 1
  let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
  for (const { s } of keep) for (let i = 0; i < s.length; i += 2) {
    minX = Math.min(minX, s[i]); maxX = Math.max(maxX, s[i]); minY = Math.min(minY, s[i + 1]); maxY = Math.max(maxY, s[i + 1]);
  }
  const ext = Math.max(maxX - minX, maxY - minY, 1), cx = (minX + maxX) / 2, cy = (minY + maxY) / 2;
  for (const r of keep) {
    for (let i = 0; i < r.s.length; i += 2) { r.s[i] = (r.s[i] - cx) / ext; r.s[i + 1] = (r.s[i + 1] - cy) / ext; }
    r.part.px = (r.part.px - cx) / ext; r.part.py = (r.part.py - cy) / ext; r.part.span /= ext;
  }

  const feat = mixFeatures(a.feat, b.feat);
  const owner = a.owner ?? b.owner;
  const name = a.owner && b.owner && a.owner !== b.owner ? `${a.name} & ${b.name}`.slice(0, 18)
    : a.owner ? a.name : b.owner ? b.name : a.earlier || b.earlier ? `${a.name} & ${b.name}`.slice(0, 18) : blendNames(a.name, b.name);
  const k = makeCreature({ strokes: [[0, 0, 1, 1]], color: mixColor(a.color, b.color), name, kind: a.kind, owner,
    x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 });
  Object.assign(k, {
    strokes: keep.map(r => r.s), colors: keep.map(r => r.ink), parts: keep.map(r => r.part),
    w: (maxX - minX) / ext, h: (maxY - minY) / ext,
    arch: classify(feat), feat, headSide: hs, face: a.face,
    sizeMul: Math.min(1.5, ext / (165 * S * crowd)), gen: Math.max(a.gen, b.gen) + 1,
    grow: 0.55, flash: 2, vx: (a.vx + b.vx) / 2, vy: (a.vy + b.vy) / 2,
  });
  k.base = k.sizeMul;
  k.earlier = !owner && (a.earlier || b.earlier);
  creatures.push(k);
  a.leaving = b.leaving = 1;   // gone this frame, into k
  for (const pl of pilots.values()) if (pl.target === a.id || pl.target === b.id) pl.target = k.id;
  pondDirty = true;

  for (let i = 0; i < 8 && fx.length < 300; i++) {
    const an2 = rand() * TAU;
    fx.push({ type: 'heart', x: k.x + Math.cos(an2) * 30 * S, y: k.y + Math.sin(an2) * 20 * S, vx: Math.cos(an2) * 60, vy: -60 - rand() * 50, r: 8 * S, life: 1.6, color: '#ff6b9a' });
  }
  fx.push({ type: 'ring', x: k.x, y: k.y, r: 10, life: 1.2, color: '#ff6b9a' });
  const L = ARCH[k.arch].label;
  note(`${who(a)} + ${who(b)} merged: ${an(L)} ${L}! ${ARCH[k.arch].icon}`, '#ff8fb3');
  for (const id of new Set([a.owner, b.owner, ...[...pilots].filter(([, pl]) => pl.target === k.id).map(([pid]) => pid)])) {
    if (id) vn.toPhone(id, { text: `❤️ ${who(a)} + ${who(b)} merged into ${an(L)} ${L}! ${ARCH[k.arch].icon}` });
  }
  vn.tone(520, 0.18, { type: 'sine', gain: 0.06, slide: 780 });
  vn.tone(660, 0.22, { type: 'sine', gain: 0.05, slide: 990, when: 0.12 });
}

// A ❤️ reaction. `player` is the sender (or null).
function fallInLove(player) {
  const pool = creatures.filter(k => active(k) && k.gen < MAX_GEN);
  if (pool.length <= MIN_POND) return;
  let a = null;
  if (player) {
    const pl = pilots.get(player.id), t = pl ? live(pl.target) : null;
    if (t && active(t) && t.gen < MAX_GEN && (t.owner === player.id || !t.owner)) a = t;
    a ??= [...pool].reverse().find(k => k.owner === player.id && k.gen < MAX_GEN) ?? null;
  }
  if (!a) { for (const k of pool) k.love = Math.max(k.love, 1.5); return; }
  let b = null, bd = Infinity;
  for (const o of pool) {
    const d = Math.hypot(o.x - a.x, o.y - a.y);
    if (o !== a && d < bd) { bd = d; b = o; }
  }
  if (!b) return;
  a.love = b.love = 9; a.loveWith = b.id; b.loveWith = a.id;
  note(`${who(a)} ❤️ ${who(b)}`, '#ff8fb3');
  vn.toPhone(player.id, { text: `${who(a)} fell for ${who(b)}: they merge when they touch!` });
}

// Lovers swim (or walk, or fly down) to each other.
function seekLove(k, dt) {
  if (!(k.love > 0) || k.loveWith === null) return false;
  const o = live(k.loveWith);
  if (!o || !active(o)) { k.loveWith = null; return false; }
  const dx = o.x - k.x, dy = o.y - k.y, d = Math.hypot(dx, dy) || 1, v = 260 * S;
  k.vx += (dx / d * v - k.vx) * Math.min(1, 3 * dt);
  k.vy += (dy / d * v - k.vy) * Math.min(1, 3 * dt);
  if (rand() < dt * 3 && fx.length < 300) fx.push({ type: 'heart', x: k.x, y: k.y - reach(k), vx: (rand() - 0.5) * 30, vy: -50, r: 6 * S, life: 1.2, color: '#ff6b9a' });
  return true;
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
    case '❤️': case '😍':   // hearts float up
      if (fx.length < 260) fx.push({ type: 'heart', x: k.x, y: k.y - k.h * sizeOf(k) / 2, vx: (rand() - 0.5) * 30, vy: -70, r: 9 * S, life: 1.6, color: '#ff6b9a' });
      k.vy -= 140 * S;
      break;
    case '👎':   // a phone's "Meh": everyone deflates and slumps for a moment
      k.vx *= 0.25; k.vy = Math.max(k.vy, 0) + 160 * S;
      k.squash = Math.max(k.squash, 0.5);
      break;
    default:   // 👏, 👍 and anything else: a happy jump
      k.vy = Math.min(k.vy, 0) - (300 + rand() * 160) * S;
      if (grounded(k)) k.squash = 0.4;
  }
}

vn.onReact((emoji, name, player) => {
  if (emoji === '❤️') fallInLove(player);   // 😍 (the phones' Love rating) only shows hearts: no merging by accident
  if (time - lastReact < 0.12) return;
  lastReact = time;
  for (const k of creatures) if (!k.leaving && !k.gone) react(k, emoji);
  if (time - lastReactSound > 0.3) {
    lastReactSound = time;
    vn.tone(420 + rand() * 260, 0.12, { type: 'triangle', gain: 0.05, slide: 900 });
  }
});

// ---- drawing ------------------------------------------------------------------

const stars = Array.from({ length: 40 }, () => ({ fx: rand(), fy: rand(), r: 0.6 + rand() * 1.4, ph: rand() * TAU }));
const surfaceAt = x => surfaceY + 4 * S * Math.sin(x * 0.011 + time * 1.3) + 2.5 * S * Math.sin(x * 0.027 - time * 2.1);

function drawBackground(t, dt) {
  // night air above the surface (the flyers' zone), water below
  const sky = ctx.createLinearGradient(0, 0, 0, surfaceY);
  sky.addColorStop(0, '#050b1c');
  sky.addColorStop(1, '#14284a');
  ctx.fillStyle = sky;
  ctx.fillRect(0, 0, W, surfaceY + 8 * S);
  for (const st of stars) {
    ctx.globalAlpha = 0.35 + 0.3 * Math.sin(t * 1.5 + st.ph);
    ctx.fillStyle = '#dfe9ff';
    ctx.fillRect(st.fx * W, st.fy * (surfaceY - 30 * S), st.r * S + 0.5, st.r * S + 0.5);
  }
  ctx.globalAlpha = 1;
  const g = ctx.createLinearGradient(0, surfaceY, 0, H);
  g.addColorStop(0, '#0e3a68');
  g.addColorStop(0.45, '#081c3a');
  g.addColorStop(1, '#030a18');
  ctx.fillStyle = g;
  ctx.beginPath();
  ctx.moveTo(0, H);
  for (let x = 0; x <= W + 30; x += 30) ctx.lineTo(x, surfaceAt(x));
  ctx.lineTo(W, H);
  ctx.closePath();
  ctx.fill();
  ctx.beginPath();
  for (let x = 0; x <= W + 30; x += 30) x ? ctx.lineTo(x, surfaceAt(x)) : ctx.moveTo(x, surfaceAt(x));
  ctx.strokeStyle = 'rgba(160, 215, 255, 0.5)';
  ctx.lineWidth = 2.5 * S;
  ctx.stroke();

  // shafts of light from the surface
  ctx.save();
  ctx.globalCompositeOperation = 'lighter';
  for (let i = 0; i < 6; i++) {
    const x = W * (0.08 + i * 0.17) + Math.sin(t * 0.13 + i * 1.7) * 60 * S;
    const lean = Math.sin(i * 2.1 + 0.5) * W * 0.12;
    const spread = (110 + 40 * Math.sin(t * 0.2 + i)) * S;
    const rg = ctx.createLinearGradient(0, surfaceY, 0, H * 0.85);
    rg.addColorStop(0, `rgba(140, 205, 255, ${0.07 + 0.03 * Math.sin(t * 0.5 + i * 2)})`);
    rg.addColorStop(1, 'rgba(140, 205, 255, 0)');
    ctx.fillStyle = rg;
    ctx.beginPath();
    ctx.moveTo(x - 26 * S, surfaceY);
    ctx.lineTo(x + 26 * S, surfaceY);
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
    if (b.y < surfaceY + 6 * S) { b.y = H + 10; b.fx = rand(); }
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

// Body kinematics: every stroke moves by its role (shape.js): legs swing about the hip in a
// walking cycle, tails wag, wings beat, fins flutter, tentacles wave, and long bodies carry a
// wave from nose to tail. One rotation per stroke and a few multiplies per point, so 20
// creatures stay cheap.
function creaturePath(k, size) {
  const P = BODY[k.arch];
  const speed = Math.hypot(k.vx, k.vy);
  const amp = (P.amp + (k.giggle > 0 ? 0.06 : 0)) * size * (0.5 + Math.min(1, speed / (140 * S)));
  const nose = k.headSide || k.face;   // in the drawing's own coordinates (it's mirrored to face its way)
  const floaty = k.arch === 'floater';
  const walking = k.onFloor ? Math.min(1, Math.abs(k.vx) / (50 * S)) : 0.35;
  const paths = new Map();   // ink colour → Path2D
  k.strokes.forEach((s, si) => {
    const part = k.parts[si];
    if (part.grow <= 0.01) return;   // bitten off, growing back
    const ink = k.colors[si] ?? k.color;
    let path = paths.get(ink);
    if (!path) paths.set(ink, path = new Path2D());
    const n = s.length / 2, role = part.role;
    // a swing about the part's joint
    let ang = 0;
    if (role === 'leg') ang = (0.42 * walking + 0.05) * Math.sin(k.gait + (part.side < 0 ? Math.PI : 0));
    else if (role === 'tail') ang = (0.22 + Math.min(0.2, speed / (900 * S))) * Math.sin(k.phase * 1.4);
    else if (role === 'wing') ang = part.side * (k.arch === 'flyer' ? 0.55 : 0.2) * Math.sin(k.flap);
    else if (role === 'fin') ang = 0.2 * Math.sin(k.phase * 2 + si);
    else if (role === 'head') ang = 0.07 * Math.sin(k.gait * 0.5 + k.phase * 0.3);
    const g = part.grow, ca = Math.cos(ang) * g, sa = Math.sin(ang) * g, jx = part.px, jy = part.py;
    const tent = role === 'tentacle' || floaty && role === 'other';
    let px = 0, py = 0;
    for (let i = 0; i < n; i++) {
      let u = s[2 * i], v = s[2 * i + 1];
      if (ang || g < 1) { const dx = u - jx, dy = v - jy; u = jx + dx * ca - dy * sa; v = jy + dx * sa + dy * ca; }
      let x = u * size, y = v * size;
      if (tent) {
        const f = clamp((v - jy) / part.span, 0, 1);
        x += f * part.span * size * 0.16 * Math.sin(f * 5 - k.phase * 1.3 + si);
      }
      if (amp) {
        const behind = clamp(0.5 - u * nose, 0, 1);   // 0 at the nose, 1 at the tail
        y += amp * behind ** 1.5 * Math.sin(behind * P.waves * TAU - k.phase);
      }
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
  if (k.glow < 0.02 || k.leaving || k.gone) return;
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
  if (k.gone) return;
  const size = sizeOf(k);
  const alpha = (1 - k.leaving) * fadeIn(k);
  if (alpha <= 0.01) return;
  let sx = 1, sy = 1;
  if (k.arch === 'floater') { const p = Math.sin(k.phase); sx = 1 + 0.1 * p; sy = 1 - 0.1 * p; }
  if (BODY[k.arch].ground) {
    const st = k.onFloor || k.swim ? 0 : clamp(Math.abs(k.vy) / (GRAVITY * S), 0, 0.2);
    sx = 1 + 0.3 * k.squash - st * 0.4; sy = 1 - 0.3 * k.squash + st;
  }
  // turn round to face the way it's going (only when we know which end is its head)
  if (k.headSide) { const m = k.face * k.headSide; sx *= Math.sign(m || 1) * Math.max(0.12, Math.abs(m)); }
  const breathe = 1 + 0.025 * Math.sin(time * 2 + k.id);
  const puff = (k.puffT !== null && k.puffT > 0 ? 1 + 0.5 * Math.sin(k.puffT * Math.PI) : 1) * (k.chomp > 0 ? 1 + 0.18 * Math.sin(k.chomp / 0.4 * Math.PI) : 1);
  const scale = easeOutBack(k.grow) * breathe * puff * (1 - 0.7 * k.leaving ** 2);
  const spin = k.spinT !== null && k.spinT > 0 ? easeInOut(k.spinT) * TAU * (k.face >= 0 ? 1 : -1) : 0;
  const shake = k.giggle > 0 ? Math.sin(time * 45 + k.id) * 3 * S * Math.min(1, k.giggle) : 0;
  const bob = k.arch === 'swimmer' ? Math.sin(k.phase * 0.5) * 3 * S
    : k.onFloor && k.feat.legs ? -Math.abs(Math.sin(k.gait)) * 4 * S * Math.min(1, Math.abs(k.vx) / (40 * S))   // a step's bounce
    : k.arch === 'flyer' ? Math.sin(k.flap) * 3 * S : 0;

  k.tagScale = Math.abs(sy * scale);
  ctx.save();
  ctx.translate(k.x + shake, k.y + bob);
  ctx.rotate(k.tilt + spin);
  ctx.scale(sx * scale, sy * scale * k.flip);
  const paths = creaturePath(k, size);
  const lw = Math.max(2, size * 0.022);
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  if (k.flash > 0 || k.fire > 0 || k.hurt > 0 || k.boost > 0) {
    ctx.globalAlpha = alpha * Math.min(0.35, Math.max(k.flash, k.fire, k.hurt, k.boost * 0.4) * 0.18 + (k.hurt > 0 ? 0.15 : 0));
    ctx.lineWidth = lw * 7;
    for (const [ink, path] of paths) { ctx.strokeStyle = k.hurt > 0 ? '#ff4d6d' : k.fire > 0 ? '#ffb347' : k.boost > 0 ? '#7ff0ff' : ink; ctx.stroke(path); }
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
  if (k.gone || !k.name || k.grow < 0.4 || k.leaving > 0.5) return;
  const size = sizeOf(k);
  const font = Math.round(Math.max(11, 17 * S));
  const pl = k.pilot ? pilots.get(k.pilot) : null;
  const icon = ARCH[k.arch].icon;
  const shown = k.earlier && !k.owner ? `by ${k.name} · earlier` : k.name;
  const text = !pl ? `${icon} ${shown}` : k.pilot === k.owner ? `🎮 ${icon} ${k.name}` : `${icon} ${k.name} · 🎮 ${pl.name}`;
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
      if (e.y < surfaceY && e.vy < 0) e.life = Math.min(e.life, 0.15);   // pops at the surface
      ctx.globalAlpha = Math.min(1, e.life) * 0.6;
      ctx.strokeStyle = e.color;
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.arc(e.x, e.y, e.r * S + 0.5, 0, TAU);
      ctx.stroke();
    } else if (e.type === 'frag') {
      // a broken-off stroke: drifts, spins slowly, sinks (falls, in the air) and fades
      e.vx *= Math.exp(-1.2 * dt); e.vy = e.vy * Math.exp(-1.2 * dt) + (e.y < surfaceY ? 500 : 25) * S * dt;
      e.x += e.vx * dt; e.y += e.vy * dt; e.rot += e.vr * dt; e.vr *= Math.exp(-dt);
      if (e.y > floorY) { e.y = floorY; e.vy = 0; }
      ctx.save();
      ctx.translate(e.x, e.y);
      ctx.rotate(e.rot);
      ctx.globalAlpha = Math.min(1, e.life / 1.2) * 0.9;
      ctx.strokeStyle = e.color;
      ctx.lineWidth = e.lw;
      ctx.lineCap = ctx.lineJoin = 'round';
      ctx.beginPath();
      for (let i = 0; i < e.pts.length; i += 2) i ? ctx.lineTo(e.pts[i], e.pts[i + 1]) : ctx.moveTo(e.pts[i], e.pts[i + 1]);
      if (e.pts.length === 2) ctx.lineTo(e.pts[0] + 0.5, e.pts[1]);
      ctx.stroke();
      ctx.restore();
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
  ctx.fillText('Draw a creature on your phone: legs walk, fins swim, wings fly!', 28 * S, 24 * S);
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
// The starting pond: drawings people released in earlier plays on this projector (a mix of body
// plans, mostly recent), topped up with the built-in doodles when there are few or none.
const STARTERS = 9;
{
  const saved = pickStarters(loadDrawings(), STARTERS, r => (ARCH[r.arch] ? r.arch : 'swimmer'), rand);
  const doodles = makeDoodles(rand);
  const list = [
    ...saved.map(r => ({ strokes: r.strokes, colors: r.colors, color: r.color, name: r.name, kind: KINDS[r.kind] ? r.kind : null, earlier: true })),
    ...doodles.slice(0, Math.max(0, STARTERS - saved.length)),
  ];
  list.forEach((d, i) => {
    const k = home(makeCreature({ strokes: d.strokes, colors: d.colors, color: d.color ?? vn.palette[(i * 5 + 1) % vn.palette.length], name: d.name, kind: d.kind,
      x: W * (0.1 + (i + 0.5) / list.length * 0.8), y: H * (0.32 + rand() * 0.4) }));
    k.grow = 1;
    k.sizeMul *= 0.85;   // a touch smaller than the drawings people send
    k.earlier = !!d.earlier;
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
    vn.toPhone(p.id, { text: `You're steering ${k.name || 'a creature'} (${labelOf(k)}).` });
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
  vn.toPhone(p.id, { text: `It's ${an(ARCH[k.arch].label)} ${ARCH[k.arch].label}! ${ARCH[k.arch].icon} ${ARCH[k.arch].says}. Drag to steer.` });
  vn.vibrate(p.id, 60);
});

vn.onEnd(() => { ending = true; });

vn.loop(dt => {
  time += dt;
  layout();
  drawBackground(time, dt);
  drawFloor(time);
  drawSprings(dt);
  updatePilots();
  for (const k of creatures) update(k, dt);
  interact();
  applyMerges();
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

// for tests (archetypes.test.mjs): a light read-out of the pond
window.__swarm = {
  snapshot: () => creatures.filter(here).map(k => ({ id: k.id, arch: k.arch, owner: k.owner, name: k.name, x: k.x, y: k.y, W, H,
    gone: !!k.gone, size: k.sizeMul, strokes: k.strokes.length, earlier: !!k.earlier })),
};

vn.ready();
