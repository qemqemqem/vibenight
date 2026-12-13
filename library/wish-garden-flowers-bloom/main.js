// Flattery Gets You Flowers: Nad's wish from 2026-12-11.
// "A garden where flowers bloom only when complimented, so heart reactions make it
// explode into spring."
//
// A shy meadow waits at dawn, all buds. Kind reactions (❤️ 😍 👏 🎉 👍 🔥) fly a heart
// to a bud and it blooms. Players get a butterfly: fly it to a bud from the phone
// and whisper it a compliment, and it blooms in your colour. A flurry of compliments,
// or enough of them, and the whole garden explodes into spring.
import vn from '/sdk/vibenight.js';
import { COMPLIMENTS, KIND, QUIPS, WHISPERS, BAND } from './words.js';
import { makeSound } from './sound.js';

const c = vn.canvas({ background: '#151a3f' });
const ctx = c.ctx;
const sound = makeSound(vn);

const TAU = Math.PI * 2;
const lerp = (a, b, t) => a + (b - a) * t;
const clamp = (v, a = 0, b = 1) => Math.max(a, Math.min(b, v));
const smooth = t => { t = clamp(t); return t * t * (3 - 2 * t); };
const rnd = (a, b) => a + Math.random() * (b - a);            // looks only
const decide = arr => arr[Math.floor(vn.random() * arr.length)]; // choices, same on every projector
const hex = h => { const n = parseInt(h.slice(1, 7), 16); return [n >> 16 & 255, n >> 8 & 255, n & 255]; };
const mix = (a, b, t) => [lerp(a[0], b[0], t), lerp(a[1], b[1], t), lerp(a[2], b[2], t)];
const css = (k, a = 1) => `rgba(${k[0] | 0},${k[1] | 0},${k[2] | 0},${a})`;
const hsl = (h, s, l) => {
  const f = n => { const k = (n + h / 30) % 12; return l - s * Math.min(l, 1 - l) * Math.max(-1, Math.min(k - 3, 9 - k, 1)); };
  return [f(0) * 255, f(8) * 255, f(4) * 255];
};
const WHITE = [255, 255, 255];
const qb = (a, b, c2, t) => (1 - t) * (1 - t) * a + 2 * (1 - t) * t * b + t * t * c2;
const ell = (x, y, rx, ry, rot = 0) => ctx.ellipse(x, y, Math.max(0.1, rx), Math.max(0.1, ry), rot, 0, TAU);
const circle = (x, y, r) => { ctx.moveTo(x + Math.max(0.1, r), y); ctx.arc(x, y, Math.max(0.1, r), 0, TAU); };

// ---- glow sprites, cached per (quantised) colour ----
const sprites = new Map();
function sprite(k) {
  const key = `${k[0] >> 4},${k[1] >> 4},${k[2] >> 4}`;
  let s = sprites.get(key);
  if (s) return s;
  s = document.createElement('canvas');
  s.width = s.height = 64;
  const g = s.getContext('2d');
  const rgb = `${k[0] | 0},${k[1] | 0},${k[2] | 0}`;
  const grad = g.createRadialGradient(32, 32, 0, 32, 32, 32);
  grad.addColorStop(0, `rgba(${rgb},1)`);
  grad.addColorStop(0.3, `rgba(${rgb},0.5)`);
  grad.addColorStop(1, `rgba(${rgb},0)`);
  g.fillStyle = grad;
  g.fillRect(0, 0, 64, 64);
  sprites.set(key, s);
  return s;
}
function glow(k, x, y, size, alpha) {
  if (alpha <= 0.004 || size <= 1) return;
  ctx.globalAlpha = Math.min(1, alpha);
  ctx.drawImage(sprite(k), x - size / 2, y - size / 2, size, size);
  ctx.globalAlpha = 1;
}

// ---- the scene, laid out from the play's seed so every projector shows the same garden ----
const R = vn.rng((vn.seed ^ 0x5eed) >>> 0);
const RR = (a, b) => a + R() * (b - a);

const stars = Array.from({ length: 140 }, () => ({ x: R(), y: R() ** 1.4 * 0.5, r: RR(0.6, 1.8), p: R() * TAU, s: RR(0.6, 2.2) }));
const clouds = Array.from({ length: 7 }, () => ({
  x: R(), y: RR(0.08, 0.36), s: RR(0.7, 1.4), v: RR(0.004, 0.011),
  puffs: Array.from({ length: 6 }, (_, i) => [(i - 2.5) * RR(28, 42), RR(-18, 8), RR(30, 52)]),
}));
const HILLS = [
  { base: 0.545, amp: 0.045, f: [2.1, 5.3, 11], p: [R() * 6, R() * 6, R() * 6], q: { a: [74, 70, 128], b: [126, 176, 150] } },
  { base: 0.6, amp: 0.032, f: [1.6, 4.1, 9], p: [R() * 6, R() * 6, R() * 6], q: { a: [52, 64, 108], b: [92, 160, 104] } },
  { base: 0.648, amp: 0.016, f: [1.2, 3.3, 7.7], p: [R() * 6, R() * 6, R() * 6], q: { a: [36, 58, 76], b: [70, 140, 74] } },
];
const hillY = (h, xn) => h.base - h.amp * (0.55 * Math.sin(xn * h.f[0] + h.p[0]) + 0.3 * Math.sin(xn * h.f[1] + h.p[1]) + 0.15 * Math.sin(xn * h.f[2] + h.p[2]));

function makeTree(xn, hill, height) {
  const segs = [], tips = [];
  const grow = (x, y, a, len, w, d) => {
    const x2 = x + Math.cos(a) * len, y2 = y + Math.sin(a) * len;
    segs.push({ x, y, x2, y2, w, d });
    if (d >= 5) { tips.push({ x: x2, y: y2, th: R(), s: RR(0.7, 1.25), k: R() * TAU }); return; }
    const kids = d < 2 ? 2 : 2 + (R() < 0.4 ? 1 : 0);
    for (let i = 0; i < kids; i++) {
      const spread = kids === 2 ? (i ? 1 : -1) * RR(0.3, 0.6) : (i - 1) * RR(0.45, 0.65);
      grow(x2, y2, a + spread + RR(-0.12, 0.12), len * RR(0.66, 0.8), w * 0.66, d + 1);
    }
  };
  grow(0, 0, -Math.PI / 2 + RR(-0.08, 0.08), height * 0.3, height * 0.05, 0);
  return { xn, hill, segs, tips };
}
const trees = [makeTree(0.15, 1, 330), makeTree(0.885, 1, 300), makeTree(0.43, 0, 150)];

function grassBand(n, y0, y1, l0, l1) {
  return Array.from({ length: n }, () => ({ x: RR(-0.02, 1.02), y: RR(y0, y1), len: RR(l0, l1), w: RR(2.5, 5), lean: RR(-0.25, 0.25), p: R() * TAU, dark: R() < 0.5 }));
}
const grass = [grassBand(150, 0.645, 0.71, 16, 36), grassBand(150, 0.7, 0.81, 24, 56), grassBand(150, 0.8, 0.93, 34, 78), grassBand(120, 0.93, 1.04, 50, 120)];

const NATURAL = ['#ff6fa8', '#ff8a5c', '#ffd23f', '#c792ff', '#fff1e0', '#ff4d6d', '#7cc4ff', '#ffa3d1', '#ff9f1c', '#e07bff', '#fffbe8', '#ff7eb6'].map(hex);
const SPECIES = {
  daisy: { pl: 1.05, pw: 0.24, n: () => 13 + Math.floor(R() * 5) },
  cosmos: { pl: 1.0, pw: 0.5, n: () => 8 },
  poppy: { pl: 0.95, pw: 0.95, n: () => 5 },
  star: { pl: 1.08, pw: 0.34, n: () => 6 },
  tulip: { n: () => 5 },
  rose: { n: () => 3 },
};
const SPECIES_NAMES = Object.keys(SPECIES);
const flowers = [];
const rows = [];
function makeRow(count, y0, y1, s0, s1) {
  const row = [];
  for (let i = 0; i < count; i++) {
    const species = SPECIES_NAMES[Math.floor(R() * SPECIES_NAMES.length)];
    const sc = RR(s0, s1);
    const f = {
      id: flowers.length, row: rows.length, species,
      x: (i + 0.5 + (R() - 0.5) * 0.8) / count * 1.04 - 0.02, y: RR(y0, y1),
      sc, stem: RR(150, 260) * sc, r: RR(36, 46) * sc, n: SPECIES[species].n(),
      rot: R() * TAU, phase: R() * TAU, leaf: R() < 0.5 ? -1 : 1,
      natural: NATURAL[Math.floor(R() * NATURAL.length)],
      // state
      open: 0, vel: 0, target: 0, love: 0, color: null, rainbow: false, pending: false,
      glow: 0, wiggle: 0, droop: 0, droopT: 0, shiver: 0, size: 1, hx: 0, hy: 0, hr: 0, lean: 0,
    };
    row.push(f);
    flowers.push(f);
  }
  row.sort((a, b) => a.y - b.y);
  rows.push(row);
}
makeRow(16, 0.665, 0.705, 0.58, 0.7);
makeRow(15, 0.75, 0.8, 0.78, 0.92);
makeRow(10, 0.855, 0.925, 1.0, 1.2);
// a few already awake at dawn, so the meadow isn't all green
for (let k = 0; k < 4; k++) { const f = flowers[Math.floor(R() * flowers.length)]; f.open = f.target = 1; f.love = 1e9; f.color = f.natural; }

// ---- state ----
let W = c.width, H = c.height, u = 1;
let season = 0;          // 0 dawn … 1 full spring (smoothed, drives the colours)
let charge = 0;          // the spring meter
let heat = 0;            // compliments in the last few seconds
let fullSpring = 0;      // seconds of full spring left
let cooldown = 0;
let springs = 0;
let quiet = 0;           // seconds since the last compliment
let windBoost = 0, flash = 0, frost = 0;
let wave = null;
let banner = null;
let compliments = 0;
let started = false;
const talkers = new Map();   // name → { name, col, n, last }
const recent = [];            // names of recent sweet-talkers, for the thank-you line
const petals = [], sparks = [], rings = [], hearts = [], bubbles = [], quips = [], seeds = [], birds = [], wild = [];
const motes = Array.from({ length: 34 }, () => ({ x: Math.random(), y: rnd(0.4, 0.9), p: Math.random() * TAU, s: rnd(0.5, 1.2) }));
const flies = new Map();     // player id → butterfly
let clock = 0;

const layout = () => { W = c.width; H = c.height; u = Math.min(W / 1920, H / 1080); };
layout();

function windAt(xn, t) {
  const gx = ((t * 0.21) % 1.9) - 0.45;
  const gust = Math.exp(-((xn - gx) ** 2) / 0.025) * (0.55 + 0.35 * Math.sin(t * 0.31));
  return Math.sin(t * 0.85 - xn * 4) * 0.42 + Math.sin(t * 2.1 - xn * 9 + 1.7) * 0.14 + gust
    + windBoost * (0.7 + 0.3 * Math.sin(t * 3 - xn * 6));
}

function underOverlay(x, y) {
  const o = vn.overlays;
  for (const r of [o?.info, o?.qr, o?.votes]) {
    if (r && x > r.x - 30 && x < r.x + r.w + 30 && y > r.y - 50 && y < r.y + r.h + 20) return true;
  }
  return false;
}

// ---- blooming ----
function pastel(k, t = 0.12) { return mix(k, WHITE, t); }
function petalColor(f, i) {
  if (f.rainbow) return hsl((f.id * 47 + i * (360 / f.n)) % 360, 0.9, 0.66);
  return f.color || f.natural;
}

function bloom(f, { color = null, rainbow = false, love = 45, wave: inWave = false } = {}) {
  const was = f.target > 0.5 && f.open > 0.6;
  if (color) { f.color = color; f.rainbow = rainbow; }
  else if (!f.color) f.color = f.natural;
  f.target = 1;
  f.love = Math.max(f.love, love);
  f.vel += was ? 2.5 : 5.5;
  f.glow = 1;
  f.droopT = 0;
  if (was) f.size = Math.min(1.5, f.size + 0.12);
  burst(f, was ? 9 : inWave ? 8 : 16, inWave ? 5 : 14);
  rings.push({ x: f.hx, y: f.hy, r: f.hr * 0.6, life: 1, col: petalColor(f, 0) });
  if (!inWave) (was ? sound.sparkle() : sound.chime(!inWave));
  else sound.chime(false);
  stateDirty = true;
}

function burst(f, nPetals, nSparks) {
  for (let i = 0; i < nPetals && petals.length < 520; i++) {
    const a = rnd(0, TAU), sp = rnd(80, 320) * u;
    petals.push({ x: f.hx, y: f.hy, vx: Math.cos(a) * sp, vy: Math.sin(a) * sp - 120 * u, rot: rnd(0, TAU), vr: rnd(-6, 6), s: rnd(7, 13) * u * Math.max(0.7, f.sc), col: petalColor(f, i), life: rnd(2.2, 4) });
  }
  for (let i = 0; i < nSparks && sparks.length < 420; i++) {
    const a = rnd(0, TAU), sp = rnd(60, 380) * u;
    sparks.push({ x: f.hx, y: f.hy, vx: Math.cos(a) * sp, vy: Math.sin(a) * sp, life: rnd(0.5, 1.1), col: i % 3 ? [255, 236, 170] : petalColor(f, i) });
  }
}

function chooseForReaction() {
  const ok = f => !f.pending && !underOverlay(f.hx, f.hy);
  let pool = flowers.filter(f => f.target === 0 && ok(f));
  if (!pool.length) pool = flowers.filter(ok);
  if (!pool.length) pool = flowers;
  return decide(pool);
}

function chooseNear(x, y) {
  let best = null, bd = Infinity, any = null, ad = Infinity;
  for (const f of flowers) {
    if (f.pending) continue;
    const d = Math.hypot(f.hx - x, f.hy - y);
    if (d < ad) { ad = d; any = f; }
    if (f.target === 0 && d < bd) { bd = d; best = f; }
  }
  return best && bd < H * 0.2 ? best : any || flowers[0];
}

function thanks(name, col) {
  const k = talkers.get(name) || { name, col, n: 0, last: 0 };
  k.n++; k.last = clock; k.col = col;
  talkers.set(name, k);
  recent.push({ name, t: clock });
}

function landCompliment(f, { col, rainbow, name }) {
  f.pending = false;
  bloom(f, { color: col, rainbow });
  compliments++;
  quiet = 0;
  heat += 1;
  if (fullSpring <= 0) charge = Math.min(1, charge + 0.09);
  thanks(name, rainbow ? hsl((clock * 90) % 360, 0.8, 0.7) : col);
  if (fullSpring <= 0 && cooldown <= 0 && (charge >= 1 || heat >= 4.5)) explode(f.hx, f.hy);
  else if (fullSpring > 0 && wild.length < 14 && Math.random() < 0.5) addWild(f.hx, f.hy);
}

// a kind reaction: a heart flies up from the audience to a waiting bud
function kindReaction(emoji, name) {
  const k = KIND[emoji] || { color: '#ffd166', words: ['How lovely!'] };
  const f = chooseForReaction();
  const words = vn.random() < 0.55 ? decide(k.words) : decide(COMPLIMENTS);
  const rainbow = k.color === 'rainbow';
  const col = rainbow ? hsl(f.id * 47 % 360, 0.9, 0.66) : hex(k.color);
  f.pending = true;
  const x0 = clamp(f.hx + rnd(-0.18, 0.18) * W, 40, W - 40);
  hearts.push({
    x0, y0: H + 40 * u, x1: f.hx, y1: f.hy, t: 0, dur: rnd(0.8, 1.05), col, rainbow, name, words, f, size: 26,
    arc: rnd(0.08, 0.2) * H,
  });
}

// ---- butterflies: one per joined player ----
function addFly(p) {
  if (flies.has(p.id)) return;
  const fromLeft = vn.random() < 0.5;
  const ty = lerp(BAND.y0 + 0.05, BAND.y1 - 0.1, vn.random());
  flies.set(p.id, {
    p, x: fromLeft ? -0.04 : 1.04, y: ty - 0.1, vx: 0, vy: 0, ax: fromLeft ? rnd(0.1, 0.45) : rnd(0.55, 0.9), ay: ty,
    flap: rnd(0, TAU), phase: rnd(0, TAU), lastInput: -99, lastSay: -99, blooms: 0, wander: 0, leaving: false, hello: 4,
  });
}
function complimentFromFly(b, idx) {
  if (clock - b.lastSay < 0.28) return;
  b.lastSay = clock;
  const words = Number.isInteger(idx) && COMPLIMENTS[idx] ? COMPLIMENTS[idx] : decide(COMPLIMENTS);
  const f = chooseNear(b.ax * W, b.ay * H);
  f.pending = true;
  const col = pastel(hex(b.p.color));
  addBubble(words, b.x * W, b.y * H - 34 * u, b.p.name, col, 'say', b.p.id);
  hearts.push({ x0: b.x * W, y0: b.y * H, x1: f.hx, y1: f.hy, t: 0, dur: 0.42, col, name: b.p.name, words: null, f, size: 18, arc: 50 * u, fly: b });
  b.ax = f.hx / W; b.ay = f.hy / H;
}

vn.onJoin(p => addFly(p));
vn.onLeave(p => { const b = flies.get(p.id); if (b) b.leaving = true; });

vn.onInput((p, input) => {
  const b = flies.get(p.id);
  if (!b) return;
  b.lastInput = clock;
  if (input.type === 'touch') {
    b.ax = clamp(input.x, 0.02, 0.98);
    b.ay = BAND.y0 + clamp(input.y) * (BAND.y1 - BAND.y0);
  } else if (input.type === 'custom' && input.data && typeof input.data === 'object') {
    if ('say' in input.data) complimentFromFly(b, Number(input.data.say));
  }
});

// ---- the other reactions: no blooms, but the flowers have feelings ----
function quipOn(f, text, col = [255, 255, 255]) {
  quips.push({ x: f.hx + rnd(-10, 10) * u, y: f.hy - f.hr - 20 * u, text, col, life: 1.7, vy: -36 * u });
}
function someFlowers(n, filter = () => true) {
  const pool = flowers.filter(f => filter(f) && !underOverlay(f.hx, f.hy));
  const out = [];
  for (let i = 0; i < n && pool.length; i++) out.push(pool.splice(Math.floor(vn.random() * pool.length), 1)[0]);
  return out;
}
const REACT = {
  '😂': () => {
    for (const f of flowers) f.wiggle = Math.max(f.wiggle, rnd(0.7, 1));
    for (const f of someFlowers(3)) quipOn(f, decide(QUIPS['😂']), [255, 236, 140]);
    sound.giggle();
  },
  '😱': () => {
    for (const f of flowers) { f.shiver = 1.4; if (f.target > 0) f.vel -= 3; }
    for (const f of someFlowers(2)) quipOn(f, decide(QUIPS['😱']), [200, 220, 255]);
    sound.eek();
  },
  '🤯': () => {
    for (const f of flowers) if (f.open > 0.5) { f.vel += 2.5; burst(f, 2, 5); }
    for (const f of someFlowers(2)) quipOn(f, decide(QUIPS['🤯']), [255, 210, 120]);
    sound.boing();
  },
  '💀': () => {
    frost = 1;
    for (const f of flowers) f.shiver = 1.8;
    charge = Math.max(0, charge - 0.05);
    for (const f of someFlowers(2)) quipOn(f, decide(QUIPS['💀']), [190, 230, 255]);
    sound.brr();
  },
  '👎': () => {
    const sulky = someFlowers(4);
    for (const f of sulky) f.droopT = 4;
    const open = someFlowers(1, f => f.target > 0 && f.love < 1e8);
    for (const f of open) { f.target = 0; f.love = 0; f.droopT = 4; }
    for (const f of sulky.slice(0, 2)) quipOn(f, decide(QUIPS['👎']), [255, 160, 160]);
    charge = Math.max(0, charge - 0.04);
    sound.hmph();
  },
};

vn.onReact((emoji, name, player) => {
  const who = String(name || player?.name || 'someone').slice(0, 18);
  if (REACT[emoji]) REACT[emoji]();
  else kindReaction(emoji, who);   // ❤️ 😍 👏 🎉 👍 🔥, and anything new is taken kindly too
});

// ---- spring! ----
function addWild(x, y) {
  wild.push({ x: x / W, y: y / H, vx: rnd(-0.05, 0.05), vy: -0.08, tx: Math.random(), ty: rnd(0.2, 0.75), flap: rnd(0, TAU), col: pastel(hsl(rnd(0, 360), 0.85, 0.68), 0.1), life: rnd(14, 22), s: rnd(0.55, 0.8) });
}
function explode(x, y) {
  springs++;
  fullSpring = 14;
  cooldown = 16;
  charge = 1;
  heat = 0;
  wave = { x, y, r: 0 };
  flash = 1;
  windBoost = 1.6;
  for (let i = 0; i < 9; i++) addWild(rnd(0.1, 0.9) * W, rnd(0.55, 0.8) * H);
  for (let i = 0; i < 160; i++) {
    const fromTree = trees[i % 2];
    const tx = fromTree.xn * W, ty = hillY(HILLS[1], fromTree.xn) * H - rnd(80, 300) * u;
    petals.push({
      x: i % 3 ? rnd(-0.1, 0.6) * W : tx + rnd(-90, 90) * u, y: i % 3 ? rnd(0.05, 0.8) * H : ty,
      vx: rnd(120, 420) * u, vy: rnd(-90, 60) * u, rot: rnd(0, TAU), vr: rnd(-7, 7), s: rnd(7, 12) * u,
      col: mix([255, 182, 210], WHITE, rnd(0, 0.5)), life: rnd(3, 6),
    });
  }
  const names = [];
  for (let i = recent.length - 1; i >= 0 && names.length < 40; i--) if (clock - recent[i].t < 20 && !names.includes(recent[i].name)) names.push(recent[i].name);
  const sub = !names.length ? 'the garden thanks you'
    : names.length <= 3 ? `thank you, ${names.join(names.length === 2 ? ' & ' : ', ')}`
      : `thank you, ${names.slice(0, 2).join(', ')} & ${names.length - 2} more`;
  banner = { t: 0, text: springs > 1 ? 'Spring again!' : 'Spring has sprung!', sub };
  sound.spring();
  vn.vibrate('*', 120);
  vn.toPhone('*', { text: '🌸 Spring has sprung! 🌸', spring: true });
  stateDirty = true;
}

// ---- speech ----
function addBubble(text, x, y, name, col, kind, owner = null) {
  // one bubble per speaker at a time, and never too many at once
  if (owner) for (let i = bubbles.length - 1; i >= 0; i--) if (bubbles[i].owner === owner) bubbles.splice(i, 1);
  bubbles.push({ text, x, y, name, col, kind, owner, t: 0, life: kind === 'whisper' ? 3.4 : 3, w: 0, h: 0, cx: x });
  while (bubbles.length > 7) bubbles.shift();
}
let whisperIn = 1.6;
function whisper() {
  const shy = someFlowers(1, f => f.target === 0 && !f.pending && f.hy > H * 0.45);
  if (!shy.length) return;
  const f = shy[0];
  f.wiggle = Math.max(f.wiggle, 0.35);
  addBubble(decide(WHISPERS), f.hx, f.hy - f.hr * 0.9 - 8 * u, null, null, 'whisper');
}

// ---- phones see the garden as a little map ----
let stateDirty = true, stateAt = 0, lastMeter = -1;
function sendState() {
  const m = Math.round(meter() * 100);
  vn.phoneState('*', {
    a: +(W / H).toFixed(3),
    m,
    b: flowers.map(f => {
      const k = f.rainbow ? hsl(f.id * 47 % 360, 0.9, 0.66) : (f.color || f.natural);
      return [Math.round(f.x * 1000), Math.round(clamp(((f.y * H - f.stem * u) / H - BAND.y0) / (BAND.y1 - BAND.y0)) * 1000),
        '#' + k.map(v => Math.round(v).toString(16).padStart(2, '0')).join(''), f.target > 0 ? 1 : 0];
    }),
  });
  lastMeter = m;
  stateDirty = false;
}
const meter = () => fullSpring > 0 ? 1 : clamp(Math.max(charge, heat / 4.5));

// ---- sound starts with the play ----
vn.onStart(() => { started = true; sound.start(); });
vn.onEnd(() => sound.fadeOut());

// ---- drawing ----
const SKY = {
  top: { a: [16, 20, 56], b: [64, 120, 206] },
  mid: { a: [62, 52, 118], b: [150, 190, 236] },
  low: { a: [236, 150, 160], b: [255, 222, 168] },
};
const at = (q, t) => mix(q.a, q.b, t);

function drawSky(t, s) {
  const horizon = HILLS[0].base * H;
  const g = ctx.createLinearGradient(0, 0, 0, horizon);
  g.addColorStop(0, css(at(SKY.top, s)));
  g.addColorStop(0.6, css(at(SKY.mid, s)));
  g.addColorStop(1, css(at(SKY.low, s)));
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, W, H);

  const starA = clamp(1 - s * 1.6);
  if (starA > 0.02) {
    ctx.fillStyle = '#fff';
    for (const st of stars) {
      ctx.globalAlpha = starA * (0.3 + 0.5 * (0.5 + 0.5 * Math.sin(t * st.s + st.p)));
      const r = st.r * u;
      ctx.fillRect(st.x * W - r / 2, st.y * H - r / 2, r, r);
    }
    ctx.globalAlpha = 1;
  }

  // the sun climbs as the garden warms
  const sx = 0.7 * W, sy = lerp(0.57, 0.22, s) * H;
  const sunCol = mix([255, 150, 150], [255, 226, 150], s);
  ctx.globalCompositeOperation = 'lighter';
  glow(sunCol, sx, sy, (900 + 300 * s) * u, 0.45 - 0.12 * s);
  if (s > 0.25) {
    ctx.save();
    ctx.translate(sx, sy);
    ctx.rotate(t * 0.03);
    ctx.fillStyle = css([255, 236, 190], 0.03 * smooth((s - 0.25) / 0.5));
    for (let i = 0; i < 14; i++) {
      ctx.rotate(TAU / 14);
      ctx.beginPath(); ctx.moveTo(0, 0); ctx.lineTo(1400 * u, -60 * u); ctx.lineTo(1400 * u, 60 * u); ctx.closePath(); ctx.fill();
    }
    ctx.restore();
  }
  ctx.globalCompositeOperation = 'source-over';
  ctx.fillStyle = css(mix([255, 196, 176], [255, 246, 214], s));
  ctx.beginPath(); circle(sx, sy, 62 * u); ctx.fill();

  // clouds
  const cloudCol = mix([255, 178, 206], [255, 255, 255], s);
  ctx.fillStyle = css(cloudCol, 0.16 + 0.22 * s);
  for (const cl of clouds) {
    const x = (((cl.x + t * cl.v) % 1.3) - 0.15) * W, y = cl.y * H;
    ctx.beginPath();
    for (const [dx, dy, r] of cl.puffs) circle(x + dx * cl.s * u, y + dy * cl.s * u, r * cl.s * u);
    ctx.fill();
  }
}

function drawHill(h, s, i) {
  ctx.fillStyle = css(at(h.q, s));
  ctx.beginPath();
  ctx.moveTo(0, H);
  for (let k = 0; k <= 64; k++) { const xn = k / 64; ctx.lineTo(xn * W, hillY(h, xn) * H); }
  ctx.lineTo(W, H);
  ctx.closePath();
  ctx.fill();
  // a lit rim along the crest
  ctx.strokeStyle = css(mix([255, 190, 200], [255, 240, 190], s), 0.14 - i * 0.03);
  ctx.lineWidth = 3 * u;
  ctx.beginPath();
  for (let k = 0; k <= 64; k++) { const xn = k / 64; ctx[k ? 'lineTo' : 'moveTo'](xn * W, hillY(h, xn) * H + 1); }
  ctx.stroke();
}

function drawTree(tr, s, t) {
  const bx = tr.xn * W, by = hillY(HILLS[tr.hill], tr.xn) * H + 6 * u;
  const sc = u * (tr.hill === 0 ? 0.8 : 1);
  const sway = Math.sin(t * 0.7 + tr.xn * 5) * 0.012;
  ctx.strokeStyle = css(mix([40, 30, 52], [84, 58, 52], s));
  ctx.lineCap = 'round';
  for (const sg of tr.segs) {
    const k = sg.d * sway;
    ctx.lineWidth = Math.max(1, sg.w * sc);
    ctx.beginPath();
    ctx.moveTo(bx + (sg.x + sg.y * -k) * sc, by + sg.y * sc);
    ctx.lineTo(bx + (sg.x2 + sg.y2 * -(k + sway)) * sc, by + sg.y2 * sc);
    ctx.stroke();
  }
  // blossoms fill in as spring comes
  const level = clamp(s * 1.15 + (fullSpring > 0 ? 0.3 : 0));
  for (const tp of tr.tips) {
    const x = bx + (tp.x - tp.y * 6 * sway) * sc, y = by + tp.y * sc;
    const g = smooth((level - tp.th * 0.85) * 5);
    if (g < 0.05) {
      ctx.fillStyle = css([150, 70, 100], 0.8);
      ctx.beginPath(); circle(x, y, 2.4 * sc); ctx.fill();
      continue;
    }
    const r = 15 * sc * tp.s * g;
    for (let j = 0; j < 4; j++) {
      const a = tp.k + j * 1.7;
      ctx.fillStyle = css(j === 3 ? [255, 236, 244] : mix([255, 160, 196], [255, 206, 226], j / 3), 0.92);
      ctx.beginPath(); circle(x + Math.cos(a) * r * 0.7, y + Math.sin(a) * r * 0.6, r * (0.8 - j * 0.1)); ctx.fill();
    }
  }
}

function mist(y, h, a) {
  if (a < 0.01) return;
  const g = ctx.createLinearGradient(0, y - h, 0, y + h);
  g.addColorStop(0, 'rgba(225,205,255,0)');
  g.addColorStop(0.5, `rgba(225,205,255,${a})`);
  g.addColorStop(1, 'rgba(225,205,255,0)');
  ctx.fillStyle = g;
  ctx.fillRect(0, y - h, W, h * 2);
}

function drawGrass(band, s, t, front) {
  const base = front ? mix([18, 34, 34], [34, 86, 40], s) : mix([40, 78, 70], [86, 160, 70], s);
  const light = front ? mix([30, 52, 46], [52, 116, 52], s) : mix([62, 108, 88], [128, 196, 92], s);
  for (const dark of [true, false]) {
    ctx.fillStyle = css(dark ? base : light);
    ctx.beginPath();
    for (const b of band) {
      if (b.dark !== dark) continue;
      const x = b.x * W, y = b.y * H, len = b.len * u, w = b.w * u;
      const bend = (windAt(b.x, t) * 0.45 + b.lean) * len;
      const tx = x + bend, ty = y - len * (1 - Math.abs(bend) / len * 0.25);
      ctx.moveTo(x - w, y);
      ctx.quadraticCurveTo(x + bend * 0.3, y - len * 0.55, tx, ty);
      ctx.quadraticCurveTo(x + bend * 0.3 + w * 0.5, y - len * 0.5, x + w, y);
    }
    ctx.fill();
  }
}

function leaf(x, y, a, len, wid) {
  ctx.save(); ctx.translate(x, y); ctx.rotate(a);
  ctx.beginPath(); ctx.moveTo(0, 0);
  ctx.quadraticCurveTo(len * 0.45, -wid, len, 0);
  ctx.quadraticCurveTo(len * 0.45, wid, 0, 0);
  ctx.fill();
  ctx.restore();
}

function updateFlower(f, dt, t) {
  // springy opening, with overshoot
  f.vel += (f.target - f.open) * 60 * dt;
  f.vel *= Math.exp(-8.5 * dt);
  f.open += f.vel * dt;
  if (f.open < 0) { f.open = 0; f.vel = Math.max(0, f.vel); }
  f.glow = Math.max(0, f.glow - dt * 0.9);
  f.wiggle = Math.max(0, f.wiggle - dt * 0.8);
  f.shiver = Math.max(0, f.shiver - dt);
  f.size += (1 - f.size) * dt * 0.08;
  f.droopT = Math.max(0, f.droopT - dt);
  f.droop += ((f.droopT > 0 ? 1 : 0) - f.droop) * Math.min(1, dt * 4);
  if (f.target > 0 && f.love < 1e8) {
    f.love -= dt;
    if (f.love <= 0) { f.target = 0; stateDirty = true; }
  }
  const bx = f.x * W, by = f.y * H;
  const w = windAt(f.x, t);
  const stem = f.stem * u;
  let dx = w * stem * 0.11 + Math.sin(t * 1.3 + f.phase) * 3 * u;
  dx += Math.sin(t * 31 + f.phase) * f.wiggle * 7 * u + Math.sin(t * 47 + f.phase) * Math.min(1, f.shiver) * 3 * u;
  const breathe = f.target === 0 ? 1 + Math.sin(t * 2 + f.phase) * 0.03 : 1;
  f.hr = f.r * u * f.size * breathe;
  f.hx = bx + dx + f.leaf * f.droop * f.hr * 0.6;
  f.hy = by - stem + f.droop * f.hr * 0.7;
  f.lean = w * 0.12 + Math.sin(t * 28 + f.phase) * f.wiggle * 0.18 + f.leaf * f.droop * 0.9;
}

function drawFlower(f, s, t) {
  const bx = f.x * W, by = f.y * H;
  const stemCol = mix([46, 86, 66], [70, 150, 62], s);
  const leafCol = mix([56, 102, 78], [92, 172, 76], s);
  // stem
  const cx = bx + (f.hx - bx) * 0.15, cy = (by + f.hy) / 2;
  ctx.strokeStyle = css(stemCol);
  ctx.lineWidth = Math.max(1.5, 4.2 * u * f.sc);
  ctx.lineCap = 'round';
  ctx.beginPath(); ctx.moveTo(bx, by); ctx.quadraticCurveTo(cx, cy, f.hx, f.hy); ctx.stroke();
  ctx.fillStyle = css(leafCol);
  for (let k = 0; k < 2; k++) {
    const p = k ? 0.5 : 0.22;
    const side = (k ? -1 : 1) * f.leaf;
    const lx = qb(bx, cx, f.hx, p), ly = qb(by, cy, f.hy, p);
    const a = (side > 0 ? -0.55 : Math.PI + 0.55) + Math.sin(t * 1.4 + f.phase + k) * 0.08 + windAt(f.x, t) * 0.1;
    const len = f.r * u * (1.0 - k * 0.25) * (0.85 + 0.15 * s);
    leaf(lx, ly, a, len, len * 0.3);
  }
  // halo while it's freshly bloomed, and softly in full spring
  const e = clamp(f.open);
  const hc = petalColor(f, 0);
  ctx.globalCompositeOperation = 'lighter';
  glow(hc, f.hx, f.hy, f.hr * (3 + 3 * f.glow), 0.5 * f.glow + 0.1 * e * smooth((fullSpring - 0) / 3));
  if (e < 0.6) glow(hc, f.hx, f.hy - f.hr * 0.3, f.hr * 3.2, (0.13 + 0.07 * Math.sin(t * 1.6 + f.phase)) * (1 - e / 0.6) * (1 - s * 0.6));
  ctx.globalCompositeOperation = 'source-over';
  drawHead(f, f.hx, f.hy, f.hr, f.open, t);
}

function drawHead(f, x, y, r, open, t) {
  const e = clamp(open);
  const ee = smooth(e);
  ctx.save();
  ctx.translate(x, y);
  ctx.rotate(f.lean);
  const green = [70, 130, 70];
  const sepal = [60, 120, 64];

  // sepals behind: hug the bud when closed, fold back into a green star when open
  ctx.fillStyle = css(sepal);
  for (let i = 0; i < 4; i++) {
    const side = i % 2 ? 1 : -1, outer = i < 2;
    const a = -Math.PI / 2 + side * lerp(outer ? 0.32 : 0.12, outer ? 2.2 : 1.6, ee);
    leaf(0, r * 0.12, a, r * lerp(0.62, 0.55, ee), r * 0.16);
  }

  if (f.species === 'tulip') drawTulip(f, r, open, green);
  else if (f.species === 'rose') drawRose(f, r, open, green);
  else drawRadial(f, r, open, green);

  // the calyx cup in front, only while it's a bud
  if (ee < 0.98) {
    ctx.fillStyle = css(sepal, 1 - ee);
    ctx.beginPath(); ell(0, r * 0.08, r * 0.24, r * 0.17); ctx.fill();
    ctx.fillStyle = css(mix(sepal, [255, 255, 255], 0.15), (1 - ee) * 0.9);
    for (const side of [-1, 1]) leaf(0, r * 0.12, -Math.PI / 2 + side * 0.35, r * 0.42, r * 0.11);
  }
  // a dewdrop sparkle on waiting buds
  if (e < 0.2) {
    const tw = 0.5 + 0.5 * Math.sin(t * 2.6 + f.phase * 3);
    ctx.globalCompositeOperation = 'lighter';
    glow([220, 240, 255], -r * 0.14, -r * 0.38, r * 0.5, 0.35 * tw * (1 - e * 5));
    ctx.globalCompositeOperation = 'source-over';
  }
  ctx.restore();
}

function drawRadial(f, r, open, green) {
  const sp = SPECIES[f.species];
  const e = clamp(open), ee = smooth(e);
  const n = f.n;
  ctx.save();
  ctx.scale(1, lerp(1, 0.8, ee));
  for (let i = 0; i < n; i++) {
    const full = f.rot + (i * TAU) / n;
    const closed = -Math.PI / 2 + ((i + 0.5) / n - 0.5) * 0.75;
    let d = ((full - closed) % TAU + TAU + Math.PI) % TAU - Math.PI;
    const a = closed + d * ee;
    const len = r * lerp(0.62, sp.pl, Math.max(0, open)) ;
    const wid = r * lerp(Math.max(0.3, sp.pw * 0.5), sp.pw, ee);
    const col = mix(petalColor(f, i), green, 0.32 * (1 - ee));
    ctx.save();
    ctx.rotate(a);
    ctx.translate(r * 0.06 + len / 2, 0);
    ctx.fillStyle = css(col);
    ctx.beginPath(); ell(0, 0, len / 2, wid / 2); ctx.fill();
    if (f.species === 'star') {
      ctx.fillStyle = css(mix(col, [120, 40, 90], 0.3), 0.6);
      ctx.beginPath(); ell(-len * 0.12, 0, len * 0.3, wid * 0.08); ctx.fill();
    }
    ctx.fillStyle = css(WHITE, 0.2 * ee);
    ctx.beginPath(); ell(len * 0.1, -wid * 0.12, len * 0.26, wid * 0.2); ctx.fill();
    ctx.restore();
  }
  // the centre appears as it opens
  if (ee > 0.05) {
    const cr = r * (f.species === 'daisy' ? 0.27 : f.species === 'poppy' ? 0.27 : 0.2) * ee;
    ctx.fillStyle = css([0, 0, 0], 0.18);
    ctx.beginPath(); circle(0, 0, cr * 1.5); ctx.fill();
    if (f.species === 'poppy') {
      ctx.fillStyle = '#2a1630';
      ctx.beginPath(); circle(0, 0, cr); ctx.fill();
      ctx.fillStyle = '#1a0d1e';
      ctx.beginPath();
      for (let k = 0; k < 12; k++) { const a = (k / 12) * TAU; circle(Math.cos(a) * cr * 1.25, Math.sin(a) * cr * 1.25, cr * 0.16); }
      ctx.fill();
      ctx.fillStyle = '#b6a14a';
      ctx.beginPath(); circle(0, 0, cr * 0.35); ctx.fill();
    } else {
      ctx.fillStyle = f.species === 'cosmos' ? '#ffb02e' : '#ffcf3a';
      ctx.beginPath(); circle(0, 0, cr); ctx.fill();
      ctx.fillStyle = 'rgba(190,110,20,0.55)';
      ctx.beginPath();
      for (let k = 0; k < 7; k++) { const a = k * 2.4 + f.rot; circle(Math.cos(a) * cr * 0.55, Math.sin(a) * cr * 0.55, cr * 0.13); }
      ctx.fill();
      ctx.fillStyle = 'rgba(255,255,220,0.5)';
      ctx.beginPath(); circle(-cr * 0.3, -cr * 0.3, cr * 0.3); ctx.fill();
    }
  }
  ctx.restore();
}

function petalShape(w, h) {
  ctx.beginPath();
  ctx.moveTo(0, 0);
  ctx.bezierCurveTo(w, -h * 0.12, w * 0.95, -h * 0.85, 0, -h);
  ctx.bezierCurveTo(-w * 0.95, -h * 0.85, -w, -h * 0.12, 0, 0);
}
function drawTulip(f, r, open, green) {
  const e = clamp(open), ee = smooth(e);
  const col = mix(petalColor(f, 0), green, 0.3 * (1 - ee));
  const h = r * lerp(0.95, 1.25, Math.max(0, open)), w = r * 0.45;
  const y0 = r * 0.25;
  // back petals
  ctx.fillStyle = css(mix(col, [40, 10, 40], 0.3));
  for (const side of [-1, 1]) {
    ctx.save(); ctx.translate(side * r * 0.08, y0); ctx.rotate(side * lerp(0.2, 0.55, ee)); petalShape(w, h); ctx.fill(); ctx.restore();
  }
  // stamens when open
  if (ee > 0.4) {
    ctx.strokeStyle = css([60, 30, 40], ee); ctx.lineWidth = r * 0.04;
    ctx.fillStyle = css([50, 20, 30], ee);
    for (let k = -2; k <= 2; k++) {
      ctx.beginPath(); ctx.moveTo(k * r * 0.05, y0); ctx.lineTo(k * r * 0.12, y0 - h * 0.55); ctx.stroke();
      ctx.beginPath(); ell(k * r * 0.12, y0 - h * 0.58, r * 0.04, r * 0.08); ctx.fill();
    }
  }
  // front petals
  for (const side of [-1, 1]) {
    ctx.fillStyle = css(mix(col, [255, 255, 255], 0.06));
    ctx.save(); ctx.translate(side * r * 0.12, y0); ctx.rotate(side * lerp(0.08, 0.95, ee)); petalShape(w * 0.95, h * 0.95); ctx.fill();
    ctx.fillStyle = css(WHITE, 0.16); ctx.beginPath(); ell(-side * w * 0.2, -h * 0.55, w * 0.18, h * 0.28); ctx.fill();
    ctx.restore();
  }
  ctx.fillStyle = css(mix(col, [255, 255, 255], 0.12));
  ctx.save(); ctx.translate(0, y0 + r * 0.04); ctx.scale(1, lerp(1, 0.55, ee)); petalShape(w * 0.85, h * 0.92); ctx.fill(); ctx.restore();
}

function drawRose(f, r, open, green) {
  const e = clamp(open), ee = smooth(e);
  const base = mix(petalColor(f, 0), green, 0.3 * (1 - ee));
  // a pointed bud that the rings unfold from
  if (ee < 0.9) {
    ctx.fillStyle = css(base);
    ctx.save(); ctx.translate(0, r * 0.2); ctx.scale(lerp(1, 0.4, ee), lerp(1, 0.4, ee)); petalShape(r * 0.38, r * 0.85); ctx.fill(); ctx.restore();
  }
  if (ee < 0.08) return;
  ctx.save();
  ctx.scale(1, 0.85);
  const ringsDef = [[8, 0.62, 0.42], [6, 0.4, 0.36], [5, 0.2, 0.3]];
  ringsDef.forEach(([k, rad, size], ri) => {
    const ro = smooth(clamp(e * 1.5 - ri * 0.22));
    if (ro <= 0.01) return;
    const col = mix(base, [60, 0, 30], ri * 0.1);
    for (let j = 0; j < k; j++) {
      const a = (j / k) * TAU + ri * 0.55 + f.rot;
      const px = Math.cos(a) * rad * r * ro, py = Math.sin(a) * rad * r * ro;
      ctx.fillStyle = css(col);
      ctx.beginPath(); circle(px, py, size * r * (0.4 + 0.6 * ro) * Math.max(0.4, open)); ctx.fill();
      ctx.strokeStyle = css(mix(col, WHITE, 0.45), 0.55);
      ctx.lineWidth = Math.max(1, r * 0.035);
      ctx.beginPath(); ctx.arc(px, py, Math.max(0.1, size * r * (0.4 + 0.6 * ro) * Math.max(0.4, open)), a - 1.1, a + 1.1); ctx.stroke();
    }
  });
  // spiral heart
  ctx.strokeStyle = css(mix(base, [60, 0, 30], 0.35), 0.8);
  ctx.lineWidth = Math.max(1, r * 0.05);
  ctx.beginPath();
  for (let k = 0; k <= 24; k++) {
    const a = k * 0.5 + f.rot, rr = r * 0.012 * k * ee;
    ctx[k ? 'lineTo' : 'moveTo'](Math.cos(a) * rr, Math.sin(a) * rr);
  }
  ctx.stroke();
  ctx.restore();
}

function heartPath(x, y, s) {
  ctx.beginPath();
  ctx.moveTo(x, y + s * 0.4);
  ctx.bezierCurveTo(x - s * 1.05, y - s * 0.25, x - s * 0.5, y - s * 1.05, x, y - s * 0.45);
  ctx.bezierCurveTo(x + s * 0.5, y - s * 1.05, x + s * 1.05, y - s * 0.25, x, y + s * 0.4);
  ctx.closePath();
}

function drawButterfly(x, y, s, col, flap, tilt, alpha = 1) {
  ctx.save();
  ctx.translate(x, y);
  ctx.rotate(tilt);
  ctx.globalAlpha = alpha;
  const k = 0.2 + 0.8 * Math.abs(Math.cos(flap));
  const dark = mix(col, [30, 10, 40], 0.35);
  for (const side of [-1, 1]) {
    ctx.save();
    ctx.scale(side * k, 1);
    ctx.fillStyle = css(col);
    ctx.beginPath(); ctx.moveTo(0, -s * 0.05);
    ctx.bezierCurveTo(s * 0.35, -s * 1.15, s * 1.3, -s * 0.95, s * 0.98, -s * 0.12);
    ctx.bezierCurveTo(s * 0.82, s * 0.14, s * 0.3, s * 0.1, 0, 0); ctx.fill();
    ctx.fillStyle = css(dark);
    ctx.beginPath(); ctx.moveTo(0, 0);
    ctx.bezierCurveTo(s * 0.62, s * 0.08, s * 0.88, s * 0.68, s * 0.46, s * 0.82);
    ctx.bezierCurveTo(s * 0.2, s * 0.88, s * 0.05, s * 0.4, 0, s * 0.1); ctx.fill();
    ctx.fillStyle = 'rgba(255,255,255,0.85)';
    ctx.beginPath(); circle(s * 0.68, -s * 0.48, s * 0.13); circle(s * 0.45, s * 0.5, s * 0.08); ctx.fill();
    ctx.restore();
  }
  ctx.fillStyle = '#2a1d2e';
  ctx.beginPath(); ell(0, s * 0.15, s * 0.09, s * 0.5); ctx.fill();
  ctx.strokeStyle = '#2a1d2e'; ctx.lineWidth = Math.max(1, s * 0.05);
  ctx.beginPath();
  ctx.moveTo(0, -s * 0.3); ctx.quadraticCurveTo(-s * 0.08, -s * 0.7, -s * 0.3, -s * 0.85);
  ctx.moveTo(0, -s * 0.3); ctx.quadraticCurveTo(s * 0.08, -s * 0.7, s * 0.3, -s * 0.85);
  ctx.stroke();
  ctx.restore();
}

function roundRect(x, y, w, h, r) {
  ctx.beginPath();
  ctx.roundRect(x, y, w, h, r);
}

function drawSign(s, t) {
  const x = 0.915 * W, gy = 0.86 * H;
  const bw = 250 * u, bh = 128 * u, by = 0.53 * H;
  const wood = mix([96, 64, 60], [150, 98, 58], s);
  ctx.fillStyle = css(mix(wood, [0, 0, 0], 0.25));
  ctx.fillRect(x - 9 * u, by + bh * 0.5, 18 * u, gy - by - bh * 0.5);
  ctx.save();
  ctx.translate(x, by + bh / 2);
  ctx.rotate(-0.035 + Math.sin(t * 0.8) * 0.006);
  ctx.fillStyle = css(mix(wood, [0, 0, 0], 0.35));
  roundRect(-bw / 2 + 4 * u, -bh / 2 + 6 * u, bw, bh, 12 * u); ctx.fill();
  ctx.fillStyle = css(wood);
  roundRect(-bw / 2, -bh / 2, bw, bh, 12 * u); ctx.fill();
  ctx.strokeStyle = css(mix(wood, [0, 0, 0], 0.3), 0.6); ctx.lineWidth = 2 * u;
  ctx.beginPath(); ctx.moveTo(-bw / 2 + 10 * u, -bh * 0.18); ctx.lineTo(bw / 2 - 10 * u, -bh * 0.15);
  ctx.moveTo(-bw / 2 + 10 * u, bh * 0.2); ctx.lineTo(bw / 2 - 10 * u, bh * 0.17); ctx.stroke();
  ctx.fillStyle = '#fff4dc';
  ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
  ctx.font = `700 ${21 * u}px Georgia, 'Times New Roman', serif`;
  ctx.fillText('PLEASE', 0, -bh * 0.3);
  ctx.font = `800 ${29 * u}px Georgia, 'Times New Roman', serif`;
  ctx.fillText('COMPLIMENT', 0, 0);
  ctx.font = `700 ${21 * u}px Georgia, 'Times New Roman', serif`;
  ctx.fillText('THE FLOWERS', 0, bh * 0.3);
  ctx.fillStyle = '#ff6f91';
  const beat = 1 + 0.12 * Math.max(0, Math.sin(t * 4)) ** 8;
  heartPath(bw / 2 - 22 * u, -bh / 2 + 22 * u, 11 * u * beat); ctx.fill();
  ctx.restore();
}

function drawBubble(b) {
  const life = b.t / b.life;
  const a = Math.min(1, b.t / 0.15, (b.life - b.t) / 0.5);
  if (a <= 0) return;
  const pop = b.t < 0.25 ? 0.7 + 0.3 * Math.sin((b.t / 0.25) * Math.PI / 2) + Math.sin((b.t / 0.25) * Math.PI) * 0.12 : 1;
  const whisper = b.kind === 'whisper';
  const fs = (whisper ? 21 : 27) * u;
  ctx.font = `italic ${whisper ? 500 : 700} ${fs}px Georgia, 'Times New Roman', serif`;
  const tw = ctx.measureText(b.text).width;
  ctx.font = `700 ${17 * u}px system-ui, sans-serif`;
  const nw = b.name ? ctx.measureText(`— ${b.name}`).width : 0;
  const pad = 16 * u;
  const w = Math.max(tw, nw) + pad * 2;
  const h = fs * 1.35 + (b.name ? 22 * u : 0) + pad * 0.7;
  const x = clamp(b.x, w / 2 + 10, W - w / 2 - 10);
  const y = b.y - (whisper ? life * 18 * u : 0);
  b.w = w; b.h = h; b.cx = x;
  ctx.save();
  ctx.globalAlpha = a * (whisper ? 0.82 : 1);
  ctx.translate(x, y);
  ctx.scale(pop, pop);
  ctx.translate(0, -h - 12 * u);
  ctx.fillStyle = whisper ? 'rgba(244,240,255,0.88)' : 'rgba(255,251,244,0.96)';
  if (whisper) {
    roundRect(-w / 2, 0, w, h, h / 2); ctx.fill();
    ctx.beginPath(); circle(b.x - x - 6 * u, h + 7 * u, 6 * u); circle(b.x - x - 12 * u, h + 17 * u, 3.5 * u); ctx.fill();
  } else {
    roundRect(-w / 2, 0, w, h, 16 * u); ctx.fill();
    const tx = clamp(b.x - x, -w / 2 + 20 * u, w / 2 - 20 * u);
    ctx.beginPath(); ctx.moveTo(tx - 10 * u, h - 1); ctx.lineTo(tx, h + 13 * u); ctx.lineTo(tx + 10 * u, h - 1); ctx.closePath(); ctx.fill();
    if (b.col) { ctx.fillStyle = css(b.col); roundRect(-w / 2, 0, 7 * u, h, [16 * u, 0, 0, 16 * u]); ctx.fill(); }
  }
  ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
  ctx.fillStyle = whisper ? '#5a4a78' : '#3a2238';
  ctx.font = `italic ${whisper ? 500 : 700} ${fs}px Georgia, 'Times New Roman', serif`;
  ctx.fillText(b.text, 0, pad * 0.45 + fs * 0.68);
  if (b.name) {
    ctx.font = `700 ${17 * u}px system-ui, sans-serif`;
    ctx.fillStyle = css(mix(b.col || [120, 80, 120], [40, 20, 40], 0.45));
    ctx.fillText(`— ${b.name}`, 0, pad * 0.45 + fs * 1.35 + 11 * u);
  }
  ctx.restore();
}

function drawHud(t) {
  // the spring meter, top left
  const x = 44 * u, y = 40 * u, bw = 360 * u, bh = 18 * u;
  const m = meter();
  const list = [...talkers.values()].sort((a, b) => b.n - a.n || b.last - a.last).slice(0, 5);
  ctx.fillStyle = `rgba(24,14,48,${0.3 + 0.14 * season})`;
  roundRect(x - 20 * u, y - 30 * u, bw + 92 * u, (list.length ? 104 + list.length * 30 : 52) * u, 18 * u); ctx.fill();
  ctx.textAlign = 'left'; ctx.textBaseline = 'alphabetic';
  ctx.font = `800 ${19 * u}px system-ui, sans-serif`;
  ctx.fillStyle = 'rgba(255,240,250,0.85)';
  ctx.fillText(fullSpring > 0 ? 'FULL BLOOM!' : 'SPRING IS COMING', x, y);
  ctx.fillStyle = 'rgba(10,10,30,0.4)';
  roundRect(x, y + 10 * u, bw, bh, bh / 2); ctx.fill();
  if (m > 0.005) {
    const g = ctx.createLinearGradient(x, 0, x + bw, 0);
    g.addColorStop(0, '#7ee07a'); g.addColorStop(0.55, '#ffd166'); g.addColorStop(1, '#ff7eb6');
    ctx.fillStyle = g;
    roundRect(x, y + 10 * u, Math.max(bh, bw * m), bh, bh / 2); ctx.fill();
    // leaves along the vine
    ctx.fillStyle = 'rgba(40,110,50,0.8)';
    for (let k = 1; k < 10; k++) {
      if (k / 10 > m) break;
      leaf(x + bw * k / 10, y + 10 * u + bh / 2, k % 2 ? -0.8 : 0.8, 13 * u, 4 * u);
    }
  }
  if (fullSpring > 0) {
    ctx.globalCompositeOperation = 'lighter';
    glow([255, 170, 210], x + bw * 0.5, y + 19 * u, bw * 1.3, 0.25 + 0.1 * Math.sin(t * 5));
    ctx.globalCompositeOperation = 'source-over';
  }
  // a flower at the end of the vine that opens with the meter
  const fx = x + bw + 26 * u, fy = y + 10 * u + bh / 2;
  ctx.save(); ctx.translate(fx, fy);
  for (let i = 0; i < 6; i++) {
    const a = lerp(-Math.PI / 2 + ((i + 0.5) / 6 - 0.5) * 0.8, (i * TAU) / 6, m);
    ctx.save(); ctx.rotate(a); ctx.fillStyle = css(mix([110, 160, 100], [255, 126, 182], m));
    ctx.beginPath(); ell(10 * u, 0, 10 * u, 5 * u); ctx.fill(); ctx.restore();
  }
  ctx.fillStyle = '#ffd166'; ctx.beginPath(); circle(0, 0, 5 * u * Math.max(0.3, m)); ctx.fill();
  ctx.restore();

  // the sweet-talkers
  if (list.length) {
    ctx.font = `700 ${16 * u}px system-ui, sans-serif`;
    ctx.fillStyle = 'rgba(255,235,245,0.85)';
    ctx.fillText(`${compliments} compliment${compliments === 1 ? '' : 's'} so far`, x, y + 58 * u);
    list.forEach((k, i) => {
      const ly = y + (88 + i * 30) * u;
      ctx.globalAlpha = 1 - i * 0.12;
      ctx.fillStyle = css(k.col);
      heartPath(x + 9 * u, ly - 6 * u, 9 * u); ctx.fill();
      ctx.font = `700 ${21 * u}px system-ui, sans-serif`;
      ctx.fillStyle = '#fff6fb';
      ctx.fillText(k.name, x + 26 * u, ly);
      const nw = ctx.measureText(k.name).width;
      ctx.font = `600 ${17 * u}px system-ui, sans-serif`;
      ctx.fillStyle = css(mix(k.col, WHITE, 0.3));
      ctx.fillText(`× ${k.n}`, x + 34 * u + nw, ly);
    });
    ctx.globalAlpha = 1;
  }

  // top centre: the big moment, or a gentle nudge when it's been quiet
  if (banner) {
    const bt = banner.t;
    const a = Math.min(1, bt / 0.3, (5 - bt) / 0.8);
    if (a > 0) {
      const sc = bt < 0.5 ? 0.6 + 0.4 * Math.sin((bt / 0.5) * Math.PI / 2) + Math.sin((bt / 0.5) * Math.PI) * 0.15 : 1;
      ctx.globalAlpha = a * 0.5;
      ctx.drawImage(sprite([40, 12, 56]), W / 2 - 620 * u, H * 0.13 - 190 * u, 1240 * u, 380 * u);
      ctx.save();
      ctx.translate(W / 2, H * 0.13);
      ctx.scale(sc, sc);
      ctx.globalAlpha = a;
      ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
      ctx.font = `italic 800 ${92 * u}px Georgia, 'Times New Roman', serif`;
      ctx.lineWidth = 12 * u; ctx.strokeStyle = 'rgba(70,16,60,0.75)'; ctx.lineJoin = 'round';
      ctx.strokeText(banner.text, 0, 0);
      const g = ctx.createLinearGradient(-400 * u, 0, 400 * u, 0);
      g.addColorStop(0, '#ff6fae'); g.addColorStop(0.5, '#ffe680'); g.addColorStop(1, '#ff8f5a');
      ctx.fillStyle = g;
      ctx.fillText(banner.text, 0, 0);
      ctx.font = `700 ${28 * u}px system-ui, sans-serif`;
      ctx.lineWidth = 6 * u; ctx.strokeStyle = 'rgba(60,14,56,0.7)';
      ctx.strokeText(banner.sub, 0, 72 * u);
      ctx.fillStyle = '#fff8f0';
      ctx.fillText(banner.sub, 0, 72 * u);
      ctx.restore();
    }
  } else if (quiet > 9 && fullSpring <= 0) {
    const a = smooth((quiet - 9) / 2) * (0.55 + 0.2 * Math.sin(t * 1.7));
    ctx.globalAlpha = a;
    ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    ctx.font = `italic 500 ${32 * u}px Georgia, 'Times New Roman', serif`;
    ctx.fillStyle = '#fff2f8';
    ctx.fillText('the flowers are shy… they only bloom for compliments', W / 2, H * 0.12);
    ctx.font = `600 ${20 * u}px system-ui, sans-serif`;
    ctx.fillStyle = '#ffd6e8';
    ctx.fillText('send hearts, claps, cheers and thumbs-ups from your phone', W / 2, H * 0.12 + 40 * u);
    ctx.globalAlpha = 1;
  }
}

// ---- the loop ----
vn.loop((dt, t) => {
  layout();
  clock = t;
  const busy = vn.fps && vn.fps < 22;

  // the season follows the meter, the blooms and any full spring
  let openCount = 0;
  for (const f of flowers) if (f.target > 0) openCount++;
  const target = fullSpring > 0 ? 1 : clamp(0.08 + 0.55 * (openCount / flowers.length) + 0.4 * charge);
  season += (target - season) * Math.min(1, dt * (fullSpring > 0 && season < 0.9 ? 1.6 : 0.35));
  const s = smooth(season);

  heat *= Math.exp(-dt / 2.4);
  quiet += dt;
  if (quiet > 6 && fullSpring <= 0) charge = Math.max(0, charge - dt * 0.012);
  if (fullSpring > 0) { fullSpring -= dt; if (fullSpring <= 0) { charge = 0.55; stateDirty = true; } }
  cooldown -= dt;
  windBoost = Math.max(0, windBoost - dt * 0.35);
  flash = Math.max(0, flash - dt * 1.2);
  frost = Math.max(0, frost - dt * 0.6);
  if (banner) { banner.t += dt; if (banner.t > 5) banner = null; }
  while (recent.length && clock - recent[0].t > 30) recent.shift();

  // whispers from shy buds when it's quiet
  whisperIn -= dt;
  if (whisperIn <= 0) {
    if ((quiet > 3 || compliments === 0) && fullSpring <= 0) whisper();
    whisperIn = rnd(3.5, 6);
  }

  for (const f of flowers) updateFlower(f, dt, t);

  // the spring wave blooms everything it passes
  if (wave) {
    wave.r += dt * Math.max(W, H) * 0.85;
    for (const f of flowers) {
      if (f.target === 0 && Math.hypot(f.hx - wave.x, f.hy - wave.y) < wave.r) bloom(f, { wave: true, love: 38 + Math.random() * 18 });
    }
    if (wave.r > Math.hypot(W, H)) wave = null;
  }

  // ---- paint ----
  ctx.globalAlpha = 1;
  ctx.globalCompositeOperation = 'source-over';
  drawSky(t, s);
  // birds once it's warm
  if (s > 0.45 && birds.length < 6 && Math.random() < dt * 0.25) {
    const y = rnd(0.1, 0.32), n = 3 + (Math.random() * 3 | 0), dir = Math.random() < 0.5 ? 1 : -1;
    for (let i = 0; i < n; i++) birds.push({ x: dir > 0 ? -0.05 - i * 0.025 : 1.05 + i * 0.025, y: y + i * 0.012 * (i % 2 ? 1 : -1), v: dir * rnd(0.06, 0.08), p: rnd(0, TAU) });
  }
  ctx.strokeStyle = css(mix([60, 50, 90], [70, 70, 100], s), 0.8);
  ctx.lineWidth = 2.4 * u;
  for (let i = birds.length - 1; i >= 0; i--) {
    const b = birds[i];
    b.x += b.v * dt;
    if (b.x < -0.2 || b.x > 1.2) { birds.splice(i, 1); continue; }
    const fl = Math.sin(t * 9 + b.p) * 7 * u, x = b.x * W, y = b.y * H;
    ctx.beginPath(); ctx.moveTo(x - 12 * u, y - fl); ctx.quadraticCurveTo(x - 5 * u, y - 4 * u, x, y); ctx.quadraticCurveTo(x + 5 * u, y - 4 * u, x + 12 * u, y - fl); ctx.stroke();
  }
  drawHill(HILLS[0], s, 0);
  drawTree(trees[2], s, t);
  drawHill(HILLS[1], s, 1);
  drawTree(trees[0], s, t);
  drawTree(trees[1], s, t);
  mist(HILLS[1].base * H - 10 * u, 90 * u, 0.2 * (1 - s * 0.7));
  drawHill(HILLS[2], s, 2);
  // the meadow floor
  const mg = ctx.createLinearGradient(0, HILLS[2].base * H, 0, H);
  mg.addColorStop(0, css(mix([36, 58, 76], [70, 140, 74], s)));
  mg.addColorStop(1, css(mix([16, 30, 36], [36, 92, 46], s)));
  ctx.fillStyle = mg;
  ctx.fillRect(0, (HILLS[2].base + 0.02) * H, W, H);

  drawGrass(grass[0], s, t, false);
  for (const f of rows[0]) drawFlower(f, s, t);
  mist(0.7 * H, 70 * u, 0.1 * (1 - s * 0.8));
  drawGrass(grass[1], s, t, false);
  for (const f of rows[1]) drawFlower(f, s, t);
  drawSign(s, t);
  drawGrass(grass[2], s, t, false);
  for (const f of rows[2]) drawFlower(f, s, t);
  drawGrass(grass[3], s, t, true);

  // spring wave ring
  if (wave) {
    ctx.globalCompositeOperation = 'lighter';
    ctx.strokeStyle = 'rgba(255,220,240,0.25)';
    ctx.lineWidth = 40 * u;
    ctx.beginPath(); ctx.arc(wave.x, wave.y, Math.max(1, wave.r), 0, TAU); ctx.stroke();
    ctx.globalCompositeOperation = 'source-over';
  }

  // floating things: fireflies at dawn, pollen in spring
  ctx.globalCompositeOperation = 'lighter';
  const moteCol = mix([200, 255, 150], [255, 226, 140], s);
  for (const m of motes) {
    m.x += (windAt(m.x, t) * 0.012 + Math.sin(t * 0.6 + m.p) * 0.004) * dt * m.s * 2;
    m.y += Math.sin(t * 0.8 + m.p * 2) * 0.006 * dt;
    if (m.x > 1.05) m.x -= 1.1; if (m.x < -0.05) m.x += 1.1;
    const tw = 0.5 + 0.5 * Math.sin(t * (1.5 + m.s) + m.p);
    glow(moteCol, m.x * W, m.y * H, (16 + 10 * tw) * u * m.s, 0.55 * tw);
  }
  ctx.globalCompositeOperation = 'source-over';
  // dandelion seeds ride the breeze
  if (seeds.length < 16 && Math.random() < dt * 0.9) seeds.push({ x: -0.03, y: rnd(0.25, 0.8), p: rnd(0, TAU), s: rnd(0.7, 1.2) });
  ctx.strokeStyle = 'rgba(255,255,255,0.55)';
  ctx.fillStyle = 'rgba(255,255,255,0.75)';
  ctx.lineWidth = Math.max(1, 1.2 * u);
  for (let i = seeds.length - 1; i >= 0; i--) {
    const sd = seeds[i];
    sd.x += (0.03 + windAt(sd.x, t) * 0.03 + windBoost * 0.05) * dt * sd.s;
    sd.y += (Math.sin(t * 1.3 + sd.p) * 0.012 - 0.004) * dt;
    if (sd.x > 1.05) { seeds.splice(i, 1); continue; }
    const x = sd.x * W, y = sd.y * H, r = 7 * u * sd.s;
    ctx.beginPath();
    for (let k = 0; k < 6; k++) { const a = -Math.PI / 2 + (k - 2.5) * 0.4 + Math.sin(t * 2 + sd.p) * 0.1; ctx.moveTo(x, y); ctx.lineTo(x + Math.cos(a) * r, y + Math.sin(a) * r); }
    ctx.moveTo(x, y); ctx.lineTo(x + 1.5 * u, y + r * 0.9);
    ctx.stroke();
  }

  // ambient petals drift off open flowers
  if (!busy && openCount && Math.random() < dt * openCount * 0.05) {
    const f = flowers[Math.floor(Math.random() * flowers.length)];
    if (f.open > 0.7 && petals.length < 520) petals.push({ x: f.hx, y: f.hy, vx: rnd(20, 60) * u, vy: rnd(-20, 10) * u, rot: rnd(0, TAU), vr: rnd(-3, 3), s: rnd(6, 10) * u * f.sc, col: petalColor(f, 1), life: rnd(3, 5) });
  }
  for (let i = petals.length - 1; i >= 0; i--) {
    const p = petals[i];
    p.life -= dt;
    if (p.life <= 0 || p.y > H + 30 || p.x > W + 40) { petals.splice(i, 1); continue; }
    p.vx += (windAt(p.x / W, t) * 60 * u + windBoost * 120 * u - p.vx * 0.9) * dt;
    p.vy += (40 * u - p.vy * 0.7) * dt + Math.sin(t * 3 + p.rot) * 30 * u * dt;
    p.x += p.vx * dt; p.y += p.vy * dt; p.rot += p.vr * dt;
    ctx.fillStyle = css(p.col, Math.min(1, p.life));
    ctx.beginPath(); ell(p.x, p.y, p.s, p.s * 0.55 * Math.abs(Math.cos(p.rot)) + 0.5, p.rot * 0.5); ctx.fill();
  }

  // sparkles and rings
  ctx.globalCompositeOperation = 'lighter';
  for (let i = sparks.length - 1; i >= 0; i--) {
    const p = sparks[i];
    p.life -= dt;
    if (p.life <= 0) { sparks.splice(i, 1); continue; }
    p.vx *= Math.exp(-2.5 * dt); p.vy = p.vy * Math.exp(-2.5 * dt) + 60 * u * dt;
    p.x += p.vx * dt; p.y += p.vy * dt;
    glow(p.col, p.x, p.y, 16 * u, Math.min(1, p.life * 1.5));
  }
  for (let i = rings.length - 1; i >= 0; i--) {
    const r = rings[i];
    r.life -= dt * 1.6;
    if (r.life <= 0) { rings.splice(i, 1); continue; }
    r.r += dt * 260 * u;
    ctx.strokeStyle = css(r.col, r.life * 0.6);
    ctx.lineWidth = 5 * u * r.life;
    ctx.beginPath(); ctx.arc(r.x, r.y, Math.max(0.1, r.r), 0, TAU); ctx.stroke();
  }
  ctx.globalCompositeOperation = 'source-over';

  // hearts in flight
  for (let i = hearts.length - 1; i >= 0; i--) {
    const h = hearts[i];
    h.t += dt;
    const p = Math.min(1, h.t / h.dur);
    const ep = 1 - (1 - p) * (1 - p);
    h.x1 = h.f.hx; h.y1 = h.f.hy;
    const x = lerp(h.x0, h.x1, ep), y = lerp(h.y0, h.y1, ep) - Math.sin(p * Math.PI) * h.arc;
    const col = h.rainbow ? hsl((t * 240 + i * 50) % 360, 0.9, 0.65) : h.col;
    ctx.globalCompositeOperation = 'lighter';
    glow(col, x, y, h.size * 4 * u, 0.6);
    if (Math.random() < 0.8) sparks.push({ x, y, vx: rnd(-40, 40) * u, vy: rnd(-20, 40) * u, life: rnd(0.3, 0.6), col });
    ctx.globalCompositeOperation = 'source-over';
    const beat = 1 + 0.15 * Math.sin(h.t * 18);
    ctx.fillStyle = css(col);
    heartPath(x, y, h.size * u * beat); ctx.fill();
    ctx.fillStyle = 'rgba(255,255,255,0.55)';
    ctx.beginPath(); circle(x - h.size * 0.35 * u, y - h.size * 0.45 * u, h.size * 0.16 * u); ctx.fill();
    if (h.name && !h.fly) {
      ctx.font = `700 ${18 * u}px system-ui, sans-serif`;
      ctx.textAlign = 'center'; ctx.textBaseline = 'top';
      ctx.lineWidth = 4 * u; ctx.strokeStyle = 'rgba(20,10,30,0.55)'; ctx.lineJoin = 'round';
      ctx.strokeText(h.name, x, y + h.size * 0.7 * u);
      ctx.fillStyle = css(mix(col, WHITE, 0.4));
      ctx.fillText(h.name, x, y + h.size * 0.7 * u);
    }
    if (p >= 1) {
      hearts.splice(i, 1);
      landCompliment(h.f, { col: h.col, rainbow: h.rainbow, name: h.name });
      if (h.words) addBubble(h.words, h.f.hx, h.f.hy - h.f.hr - 6 * u, h.name, h.rainbow ? hsl(h.f.id * 47 % 360, 0.9, 0.66) : h.col, 'say', `react:${h.name}`);
      if (h.fly) {
        h.fly.blooms++;
        vn.toPhone(h.fly.p.id, { blooms: h.fly.blooms, text: h.fly.blooms === 1 ? 'You made a flower bloom! 🌸' : `${h.fly.blooms} flowers bloomed for you 🌸` });
      }
    }
  }

  // ambient butterflies of full spring
  for (let i = wild.length - 1; i >= 0; i--) {
    const b = wild[i];
    b.life -= dt;
    if (b.life <= 0 && (b.y < -0.1 || b.x < -0.1 || b.x > 1.1)) { wild.splice(i, 1); continue; }
    if (b.life <= 0) { b.ty = -0.3; }
    else if (Math.hypot(b.tx - b.x, b.ty - b.y) < 0.05) { b.tx = Math.random(); b.ty = rnd(0.15, 0.75); }
    b.vx += ((b.tx - b.x) * 0.6 - b.vx) * dt * 1.5;
    b.vy += ((b.ty - b.y) * 0.6 - b.vy) * dt * 1.5;
    b.x += b.vx * dt; b.y += b.vy * dt + Math.sin(t * 6 + b.flap) * 0.0015;
    b.flap += dt * 14;
    drawButterfly(b.x * W, b.y * H, 22 * u * b.s, b.col, b.flap, b.vx * 2, 0.9);
  }

  // players' butterflies
  for (const [id, b] of flies) {
    b.hello = Math.max(0, b.hello - dt);
    const idle = clock - b.lastInput > 6;
    if (!b.leaving && idle) {
      b.wander -= dt;
      if (b.wander <= 0) {
        const f = flowers[Math.floor(Math.random() * flowers.length)];
        b.ax = f.hx / W; b.ay = f.hy / H; b.wander = rnd(2.5, 5);
      }
    }
    // pad input (bots, keyboards): steer and press A to compliment
    const pad = vn.pad(id);
    if (pad && (pad.x || pad.y)) {
      b.ax = clamp(b.ax + pad.x * dt * 0.45, 0.02, 0.98);
      b.ay = clamp(b.ay + pad.y * dt * 0.35, BAND.y0, BAND.y1);
    }
    const pr = vn.presses(id);
    if (pr.has('a') || pr.has('b') || pr.has('0') || pr.has('1')) complimentFromFly(b, null);

    const tx = b.ax, ty = b.leaving ? -0.3 : b.ay - 0.065;
    b.vx += ((tx - b.x) * 9 - b.vx * 5) * dt;
    b.vy += ((ty - b.y) * 9 - b.vy * 5) * dt;
    b.x += b.vx * dt; b.y += b.vy * dt;
    b.flap += dt * (12 + Math.hypot(b.vx, b.vy) * 40);
    if (b.leaving && b.y < -0.15) { flies.delete(id); continue; }
    const x = b.x * W, y = b.y * H + Math.sin(t * 5 + b.phase) * 6 * u;
    const col = pastel(hex(b.p.color));
    // ring the bud it would talk to
    if (!b.leaving && clock - b.lastInput < 8) {
      const f = chooseNear(b.ax * W, b.ay * H);
      ctx.strokeStyle = css(col, 0.55 + 0.25 * Math.sin(t * 6));
      ctx.lineWidth = 3 * u;
      ctx.setLineDash([8 * u, 7 * u]);
      ctx.lineDashOffset = -t * 30 * u;
      ctx.beginPath(); ctx.arc(f.hx, f.hy, Math.max(1, f.hr * 1.35), 0, TAU); ctx.stroke();
      ctx.setLineDash([]);
    }
    ctx.globalCompositeOperation = 'lighter';
    glow(col, x, y, 120 * u, 0.3);
    ctx.globalCompositeOperation = 'source-over';
    drawButterfly(x, y, 30 * u, col, b.flap, clamp(b.vx * 3, -0.5, 0.5));
    ctx.font = `800 ${19 * u}px system-ui, sans-serif`;
    ctx.textAlign = 'center'; ctx.textBaseline = 'bottom';
    ctx.lineWidth = 4 * u; ctx.strokeStyle = 'rgba(20,10,30,0.6)'; ctx.lineJoin = 'round';
    const label = b.hello > 0 ? `${b.p.name} is here!` : b.p.name;
    ctx.strokeText(label, x, y - 36 * u);
    ctx.fillStyle = css(mix(col, WHITE, 0.25));
    ctx.fillText(label, x, y - 36 * u);
  }

  // words
  for (let i = quips.length - 1; i >= 0; i--) {
    const q = quips[i];
    q.life -= dt;
    if (q.life <= 0) { quips.splice(i, 1); continue; }
    q.y += q.vy * dt;
    const a = Math.min(1, q.life * 1.5);
    const sc = 1 + Math.max(0, (q.life - 1.45)) * 2;
    ctx.save(); ctx.translate(q.x, q.y); ctx.scale(sc, sc);
    ctx.globalAlpha = a;
    ctx.font = `italic 800 ${26 * u}px Georgia, 'Times New Roman', serif`;
    ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    ctx.lineWidth = 5 * u; ctx.strokeStyle = 'rgba(30,10,40,0.6)'; ctx.lineJoin = 'round';
    ctx.strokeText(q.text, 0, 0);
    ctx.fillStyle = css(q.col);
    ctx.fillText(q.text, 0, 0);
    ctx.restore();
  }
  for (let i = bubbles.length - 1; i >= 0; i--) {
    const b = bubbles[i];
    b.t += dt;
    if (b.t > b.life) { bubbles.splice(i, 1); continue; }
  }
  // newer bubbles float up out of the way of older ones
  for (let i = 0; i < bubbles.length; i++) {
    const a = bubbles[i];
    if (!a.w) continue;
    for (let j = 0; j < i; j++) {
      const b = bubbles[j];
      if (!b.w) continue;
      const ox = (a.w + b.w) / 2 + 8 * u - Math.abs(a.cx - b.cx);
      const oy = (a.h + b.h) / 2 + 8 * u - Math.abs(a.y - b.y);
      if (ox > 0 && oy > 0) a.y -= Math.min(oy, 900 * u * dt);
    }
    a.y = Math.max(a.y, H * 0.2 + a.h);
  }
  for (const b of bubbles) drawBubble(b);

  // a cold snap, a flash of spring
  if (frost > 0) {
    ctx.fillStyle = css([190, 225, 255], frost * 0.22);
    ctx.fillRect(0, 0, W, H);
  }
  if (flash > 0) {
    ctx.globalCompositeOperation = 'lighter';
    ctx.fillStyle = css([255, 230, 200], flash * flash * 0.45);
    ctx.fillRect(0, 0, W, H);
    ctx.globalCompositeOperation = 'source-over';
  }

  drawHud(t);

  sound.update(windAt(0.5, t) + windBoost, s, dt);

  stateAt -= dt;
  if (stateAt <= 0 && (stateDirty || Math.abs(Math.round(meter() * 100) - lastMeter) >= 4)) { sendState(); stateAt = 0.4; }
});

vn.ready();
