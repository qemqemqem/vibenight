// Reaction Fireworks: every emoji reaction from a phone launches its own
// firework over a harbour skyline. A quiet room gets a gentle ambient show;
// a busy one tips it into a finale.
import vn from '/sdk/vibenight.js';
import { createSound } from './sound.js';

const EMOJI = ['❤️', '💀', '🎉', '🔥', '😂', '🤯', '👏', '😱', '😍', '👍', '👎'];
const FINALE_ON = 9;      // heat (reactions, decaying with a 5 s time constant) that starts the finale
const FINALE_OFF = 5;
const MAX_SPARKS = 2600;  // at full quality
const K = 2.1;            // drag for shaped bursts: one drag for every spark keeps a shape intact as it slows

const c = vn.canvas({ background: '#010208' });
const ctx = c.ctx;
const sound = createSound(vn);

const rand = Math.random;
const R = (a, b) => a + (b - a) * rand();
const pick = a => a[(rand() * a.length) | 0];
const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));
const TAU = Math.PI * 2;

function rgba(hex, a) {
  const n = parseInt(hex.slice(1), 16);
  return `rgba(${n >> 16},${(n >> 8) & 255},${n & 255},${a})`;
}
function offscreen(w, h) {
  const el = document.createElement('canvas');
  el.width = Math.max(1, Math.round(w));
  el.height = Math.max(1, Math.round(h));
  return el;
}

// ---- sprites ---------------------------------------------------------------
const sprites = new Map();
// a spark: white-hot centre, coloured glow
function glow(color) {
  let g = sprites.get(color);
  if (g) return g;
  g = offscreen(32, 32);
  const x = g.getContext('2d');
  const gr = x.createRadialGradient(16, 16, 0, 16, 16, 16);
  gr.addColorStop(0, '#ffffff');
  gr.addColorStop(0.24, color);
  gr.addColorStop(0.5, rgba(color, 0.4));
  gr.addColorStop(1, rgba(color, 0));
  x.fillStyle = gr;
  x.fillRect(0, 0, 32, 32);
  sprites.set(color, g);
  return g;
}
// a soft light: burst flashes, fountain glow, smoke
function soft(color, core = 0.55) {
  const key = `soft${color}${core}`;
  let g = sprites.get(key);
  if (g) return g;
  g = offscreen(64, 64);
  const x = g.getContext('2d');
  const gr = x.createRadialGradient(32, 32, 0, 32, 32, 32);
  gr.addColorStop(0, rgba(color, core));
  gr.addColorStop(0.35, rgba(color, core * 0.4));
  gr.addColorStop(1, rgba(color, 0));
  x.fillStyle = gr;
  x.fillRect(0, 0, 64, 64);
  sprites.set(key, g);
  return g;
}

// ---- shapes (polylines, normalised to about -1..1, y down) -------------------
function norm(polys) {
  let x0 = Infinity, x1 = -Infinity, y0 = Infinity, y1 = -Infinity;
  for (const p of polys) for (const [x, y] of p) {
    x0 = Math.min(x0, x); x1 = Math.max(x1, x);
    y0 = Math.min(y0, y); y1 = Math.max(y1, y);
  }
  const cx = (x0 + x1) / 2, cy = (y0 + y1) / 2, s = 2 / Math.max(x1 - x0, y1 - y0);
  return polys.map(p => p.map(([x, y]) => [(x - cx) * s, (y - cy) * s]));
}
const arc = (cx, cy, r, a0, a1, n) =>
  Array.from({ length: n + 1 }, (_, i) => { const a = a0 + (a1 - a0) * i / n; return [cx + r * Math.cos(a), cy + r * Math.sin(a)]; });

const HEART = norm([Array.from({ length: 201 }, (_, i) => {
  const t = i / 200 * TAU;
  return [16 * Math.sin(t) ** 3, -(13 * Math.cos(t) - 5 * Math.cos(2 * t) - 2 * Math.cos(3 * t) - Math.cos(4 * t))];
})]);

// 😍: two little hearts for eyes over a smile, in the same frame as HEART
const EYES = [-1, 1].map(s => HEART[0].map(([x, y]) => [s * 0.5 + x * 0.36, -0.28 + y * 0.36]));
const SMILE = [arc(0, 0.05, 0.62, 0.2 * Math.PI, 0.8 * Math.PI, 40)];

const SKULL = (() => {
  const d = Math.PI / 180;
  return norm([
    arc(0, -0.15, 0.85, 150 * d, 390 * d, 80),                                       // cranium
    [[0.736, 0.275], [0.5, 0.52], [0.46, 0.86], [-0.46, 0.86], [-0.5, 0.52], [-0.736, 0.275]],   // cheeks and jaw
    arc(-0.34, 0.12, 0.2, 0, TAU, 30), arc(0.34, 0.12, 0.2, 0, TAU, 30),              // eye sockets
    [[0, 0.36], [-0.09, 0.53], [0.09, 0.53], [0, 0.36]],                              // nose
    ...[-0.24, -0.08, 0.08, 0.24].map(x => [[x, 0.66], [x, 0.86]]),                    // teeth
  ]);
})();

// n points spread evenly along the polylines
function sampleShape(polys, n) {
  const segs = [];
  let total = 0;
  for (const p of polys) for (let i = 1; i < p.length; i++) {
    const L = Math.hypot(p[i][0] - p[i - 1][0], p[i][1] - p[i - 1][1]);
    segs.push([p[i - 1], p[i], L]);
    total += L;
  }
  const out = [];
  const step = total / n;
  let target = step / 2, run = 0;
  for (const [a, b, L] of segs) {
    while (target <= run + L && out.length < n) {
      const f = (target - run) / L;
      out.push([a[0] + (b[0] - a[0]) * f, a[1] + (b[1] - a[1]) * f]);
      target += step;
    }
    run += L;
  }
  return out;
}

// ---- layout and scenery -------------------------------------------------------
let W = 0, H = 0, DPR = 1, S = 1, waterY = 0, waterH = 0;
let bg, skyline, skyCtx, skyTop = 0, skylinePath, roofs = [], beacons = [], windows = [], twinklers = [];
let reflect, rctx, bandTop = 0, waterShade;
const REFLECT_SQUASH = 0.42;   // the water mirrors a band this many times taller than itself
const NEAR = '#03040b';
const WARM = ['#ffd58a', '#ffc46b', '#ffe2a8'];
const COOL = ['#a8d8ff', '#cfe6ff'];

function layout() {
  W = c.width; H = c.height; DPR = c.dpr;
  S = Math.min(H / 1000, W / 1500);
  waterY = Math.round(H * 0.86);
  waterH = H - waterY;
  buildBackground();
  buildSkyline();
  bandTop = Math.max(0, waterY - waterH / REFLECT_SQUASH);
  reflect = offscreen(W / 2, (waterY - bandTop) / 2);
  rctx = reflect.getContext('2d');
  waterShade = ctx.createLinearGradient(0, waterY, 0, H);
  waterShade.addColorStop(0, 'rgba(2,3,14,0.2)');
  waterShade.addColorStop(1, 'rgba(1,2,8,0.88)');
}

function buildBackground() {
  bg = offscreen(W * DPR, H * DPR);
  const b = bg.getContext('2d');
  b.scale(DPR, DPR);
  const sky = b.createLinearGradient(0, 0, 0, waterY);
  sky.addColorStop(0, '#010208');
  sky.addColorStop(0.5, '#050920');
  sky.addColorStop(0.82, '#10123a');
  sky.addColorStop(1, '#2b1a3c');
  b.fillStyle = sky;
  b.fillRect(0, 0, W, waterY);
  const haze = b.createLinearGradient(0, waterY - H * 0.3, 0, waterY);
  haze.addColorStop(0, 'rgba(255,120,70,0)');
  haze.addColorStop(1, 'rgba(255,120,70,0.13)');
  b.fillStyle = haze;
  b.fillRect(0, waterY - H * 0.3, W, H * 0.3);
  // stars, thicker towards the top
  const n = Math.round(240 * (W * H) / (1920 * 1080)) + 60;
  twinklers = [];
  for (let i = 0; i < n; i++) {
    const x = rand() * W, y = rand() ** 1.5 * waterY * 0.8, r = R(0.4, 1.3) * Math.max(0.7, S);
    if (i % 6 === 0) { twinklers.push({ x, y, r, ph: rand() * TAU, f: R(1.5, 4) }); continue; }
    b.fillStyle = rgba(rand() < 0.2 ? '#ffe8c0' : '#dfe8ff', R(0.2, 0.85));
    b.fillRect(x, y, r, r);
  }
  // distant hills
  b.fillStyle = '#060818';
  b.beginPath();
  b.moveTo(0, waterY);
  const p1 = rand() * 6, p2 = rand() * 6;
  for (let x = 0; x <= W + 10; x += 10) {
    b.lineTo(x, waterY - H * (0.08 + 0.035 * Math.sin(x / W * 5 + p1) + 0.02 * Math.sin(x / W * 13 + p2)));
  }
  b.lineTo(W, waterY);
  b.closePath();
  b.fill();
  const sea = b.createLinearGradient(0, waterY, 0, H);
  sea.addColorStop(0, '#0d0e2c');
  sea.addColorStop(1, '#010207');
  b.fillStyle = sea;
  b.fillRect(0, waterY, W, waterH);
}

function buildSkyline() {
  skyTop = Math.floor(waterY - H * 0.38);
  skyline = offscreen(W * DPR, (waterY - skyTop) * DPR + 2);
  skyCtx = skyline.getContext('2d');
  const k = skyCtx;
  k.setTransform(DPR, 0, 0, DPR, 0, -skyTop * DPR);   // draw in screen coordinates
  skylinePath = new Path2D();
  roofs = []; beacons = []; windows = [];
  const rows = [
    { color: '#0b0d25', scale: 1.12, lit: 0.5, near: false },
    { color: NEAR, scale: 0.9, lit: 1, near: true },
  ];
  for (const row of rows) {
    let x = -R(0, 40) * S;
    while (x < W) {
      const bw = R(34, 95) * S * (row.near ? 1 : 0.8);
      const fx = (x + bw / 2) / W;
      const env = 70 + 160 * Math.exp(-(((fx - 0.58) / 0.13) ** 2)) + 110 * Math.exp(-(((fx - 0.22) / 0.09) ** 2)) + 60 * Math.exp(-(((fx - 0.86) / 0.07) ** 2));
      const bh = (R(0.45, 1) * env + R(20, 50)) * S * row.scale;
      let top = waterY - bh;
      k.fillStyle = row.color;
      k.fillRect(x, top, bw, bh + 1);
      if (row.near) skylinePath.rect(x, top, bw, bh);
      const roof = { x: x + bw / 2, y: top };
      if (bh > 120 * S && rand() < 0.5) {                     // setback
        const sw = bw * R(0.45, 0.7), sh = R(15, 45) * S, sx = x + (bw - sw) * R(0.2, 0.8);
        k.fillRect(sx, top - sh, sw, sh + 1);
        if (row.near) skylinePath.rect(sx, top - sh, sw, sh);
        top -= sh;
        roof.x = sx + sw / 2;
        roof.y = top;
      }
      if (bh > 170 * S && rand() < 0.45) {                    // spire with a beacon
        const sx = roof.x, sh = R(30, 70) * S;
        k.beginPath();
        k.moveTo(sx - 2.2 * S, top); k.lineTo(sx, top - sh); k.lineTo(sx + 2.2 * S, top);
        k.fill();
        if (row.near) {
          skylinePath.moveTo(sx - 2.2 * S, top); skylinePath.lineTo(sx, top - sh); skylinePath.lineTo(sx + 2.2 * S, top); skylinePath.closePath();
          beacons.push({ x: sx, y: top - sh, ph: rand() * TAU });
        }
      }
      // windows
      const p = R(0.06, 0.32) * row.lit, gx = R(7, 10) * S, gy = R(9, 12) * S;
      const ww = Math.max(1, 2.2 * S), wh = Math.max(1.5, 3 * S);
      for (let wy = waterY - bh + 6 * S; wy < waterY - 6 * S; wy += gy) {
        for (let wx = x + 4 * S; wx < x + bw - 6 * S; wx += gx) {
          const on = rand() < p;
          const color = rand() < 0.78 ? pick(WARM) : pick(COOL);
          const a = R(0.45, 0.95) * (row.near ? 1 : 0.6);
          if (on) { k.fillStyle = rgba(color, a); k.fillRect(wx, wy, ww, wh); }
          if (row.near && windows.length < 500 && rand() < 0.08) windows.push({ x: wx, y: wy, w: ww, h: wh, on, color, a });
        }
      }
      if (row.near && bw > 40 * S && roof.x > W * 0.06 && roof.x < W * 0.94) roofs.push(roof);
      x += bw + (rand() < 0.3 ? R(2, 10) * S : 0);
    }
  }
}

// someone switches a light on or off
function toggleWindow() {
  if (!windows.length) return;
  const w = pick(windows);
  w.on = !w.on;
  skyCtx.fillStyle = NEAR;
  skyCtx.fillRect(w.x, w.y, w.w, w.h);
  if (w.on) { skyCtx.fillStyle = rgba(w.color, w.a); skyCtx.fillRect(w.x, w.y, w.w, w.h); }
}

// ---- the show's moving parts ----------------------------------------------------
const sparks = [], rockets = [], emitters = [], confetti = [], smoke = [], flashes = [], labels = [], rings = [], timers = [];
const tint = { level: 0, color: '#ffffff' };   // how lit up the skyline is right now
let q = 1;                                     // quality 0.3..1, follows the frame rate
let clock = 0;
let ending = false;

const pan = x => clamp(x / W * 2 - 1, -1, 1) * 0.7;
const later = (dt, fn) => timers.push({ at: clock + dt, fn });
// how many sparks a burst gets, given the quality and what's already in the sky
const count = n => Math.max(4, Math.floor(Math.min(n * q, MAX_SPARKS * q - sparks.length)));

function spark(x, y, vx, vy, o) {
  if (sparks.length >= MAX_SPARKS) return;
  sparks.push({
    x, y, vx, vy, age: 0, life: o.life, max: o.life,
    k: o.k ?? K, g: o.g ?? 80 * S, g2: o.g2 ?? 0, gAt: o.gAt ?? 0,
    size: o.size ?? 3 * S, cols: o.cols, flick: o.flick ?? 0, tau: o.tau ?? 0.08,
    crackle: o.crackle ?? false, child: o.child ?? null,
  });
}
// a direction on a sphere seen from the side: densest at the rim, like a real shell
function sphere() {
  const u = rand() * 2 - 1, a = rand() * TAU, r = Math.sqrt(1 - u * u);
  return [r * Math.cos(a), r * Math.sin(a)];
}
function flash(x, y, color, size, life = 0.35, intensity = 1) {
  flashes.push({ x, y, color, size, life, max: life, intensity });
  tint.level = Math.min(1.5, tint.level + 0.45 * intensity);
  tint.color = color;
}

// ---- bursts ----------------------------------------------------------------
const AMBIENT = [
  ['#ff4d4d', '#ff9a6b'], ['#4dabff', '#b3e0ff'], ['#4ce08a', '#c8ffd9'], ['#ffd23f', '#fff1a8'],
  ['#c77dff', '#f0d4ff'], ['#ff6bcb', '#ffd0ee'], ['#00d2d3', '#b4fffe'], ['#ffb347', '#ffe2b8'],
];
const FIRE = ['#fff3b0', '#ffd23f', '#ff9f1c', '#ff5a1f', '#d7261e'];

function peony(x, y, sc, pal) {
  const n = count(130 * sc), v = 165 * S * sc * K;
  for (let i = 0; i < n; i++) {
    const [ux, uy] = sphere(), sp = v * R(0.92, 1.02);
    spark(x, y, ux * sp, uy * sp, { life: R(1.4, 2), size: R(2.6, 3.4) * S, cols: [pal[0], pal[0], pal[1]], flick: rand() < 0.3 ? 1 : 0 });
  }
  flash(x, y, pal[0], 260 * S * sc);
  sound.boom(pan(x), 0.9 * sc);
}

function chrysanthemum(x, y, sc, pal) {
  const n = count(120 * sc), v = 175 * S * sc * K;
  for (let i = 0; i < n; i++) {
    const [ux, uy] = sphere(), sp = v * R(0.9, 1.02);
    spark(x, y, ux * sp, uy * sp, { life: R(1.6, 2.2), size: 2.4 * S, cols: ['#ffe7a3', pal[0], pal[1]], tau: 0.09, crackle: rand() < 0.2 });
  }
  flash(x, y, pal[0], 260 * S * sc);
  sound.boom(pan(x), sc);
}

function willow(x, y, sc) {
  const n = count(100 * sc), v = 140 * S * sc * 2.6;
  for (let i = 0; i < n; i++) {
    const [ux, uy] = sphere(), sp = v * R(0.85, 1.02);
    spark(x, y, ux * sp, uy * sp, { k: 2.6, g: 55 * S, life: R(2.6, 3.4), size: 2.2 * S, cols: ['#fff1c1', '#ffd27a', '#e0a040', '#9a6424'], tau: 0.14, flick: 1 });
  }
  flash(x, y, '#ffcf70', 240 * S * sc);
  sound.boom(pan(x), 0.8 * sc);
  sound.crackle(pan(x), { delay: 1.2, gain: 0.08 });
}

function ring(x, y, sc, pal) {
  const n = count(80 * sc), v = 160 * S * sc * K, ct = Math.cos(R(0.2, 1.2)), rot = R(0, Math.PI);
  const cr = Math.cos(rot), sr = Math.sin(rot);
  for (let i = 0; i < n; i++) {
    const a = i / n * TAU, px = Math.cos(a), py = Math.sin(a) * ct;
    spark(x, y, (px * cr - py * sr) * v, (px * sr + py * cr) * v, { life: R(1.5, 1.8), size: 3 * S, cols: [pal[0], pal[1]] });
  }
  for (let i = 0, m = count(18); i < m; i++) {
    const [ux, uy] = sphere();
    spark(x, y, ux * v * 0.3, uy * v * 0.3, { life: R(0.8, 1.2), size: 2.6 * S, cols: ['#ffffff', pal[1]], flick: 1 });
  }
  flash(x, y, pal[0], 240 * S * sc);
  sound.boom(pan(x), 0.85 * sc);
}

// sparks launched along a shape; equal drag makes them hold it as they slow
function shapeBurst(x, y, pts, radius, rot, o) {
  const v = radius * K, cr = Math.cos(rot), sr = Math.sin(rot);
  for (const [px, py] of pts) {
    const j = R(0.97, 1.03);
    spark(x, y, (px * cr - py * sr) * v * j, (px * sr + py * cr) * v * j, { ...o, life: R(o.life[0], o.life[1]) });
  }
}

// ❤️ hearts
function heart(x, y, sc) {
  const rot = R(-0.25, 0.25), r = 150 * S * sc;
  shapeBurst(x, y, sampleShape(HEART, count(110 * sc)), r, rot, { g: 40 * S, life: [1.8, 2.1], size: 3.2 * S, cols: ['#ff2e63', '#ff5c8a', '#ff9ebb'] });
  shapeBurst(x, y, sampleShape(HEART, count(40 * sc)), r * 0.5, rot, { g: 40 * S, life: [1.5, 1.8], size: 2.6 * S, cols: ['#ffe3ea', '#ffb3c6'], flick: 1 });
  flash(x, y, '#ff4d7d', 280 * S * sc);
  sound.boom(pan(x), 0.75 * sc);
  sound.chime(pan(x));
}

// 😍 heart eyes: two hearts over a golden smile
function heartEyes(x, y, sc) {
  const rot = R(-0.2, 0.2), r = 160 * S * sc;
  shapeBurst(x, y, sampleShape(EYES, count(120 * sc)), r, rot, { g: 40 * S, life: [1.8, 2.1], size: 3 * S, cols: ['#ff2e8a', '#ff6fb0', '#ffc2df'] });
  shapeBurst(x, y, sampleShape(SMILE, count(36 * sc)), r, rot, { g: 40 * S, life: [1.6, 1.9], size: 2.8 * S, cols: ['#fff1a8', '#ffd23f'], flick: 1 });
  flash(x, y, '#ff5fa8', 280 * S * sc);
  sound.boom(pan(x), 0.75 * sc);
  sound.chime(pan(x), [784, 1047, 1319]);
}

// 💀 a ghostly skull that dissolves into smoke
function skull(x, y, sc) {
  const r = 140 * S * sc;
  shapeBurst(x, y, sampleShape(SKULL, count(150 * sc)), r, R(-0.12, 0.12), { g: 30 * S, life: [2, 2.4], size: 2.8 * S, cols: ['#f4fff0', '#b6ffcf', '#5fd99a'] });
  for (let i = 0, m = Math.round(14 * q + 4); i < m; i++) {
    const [ux, uy] = sphere(), life = R(3, 4.5);
    smoke.push({ x: x + ux * r * 0.6, y: y + uy * r * 0.6, vx: ux * 40 * S, vy: uy * 40 * S, r: R(30, 60) * S * sc, grow: R(14, 26) * S, life, max: life, a: R(0.3, 0.5), delay: R(0.6, 1.4) });
  }
  for (let i = 0, m = count(30); i < m; i++) {
    const [ux, uy] = sphere();
    spark(x, y, ux * 170 * S, uy * 170 * S, { k: 1.6, g: 50 * S, life: R(1.8, 2.8), size: 2.2 * S, cols: ['#8e7dff', '#5b4bb5', '#3a2f73'], flick: 1, tau: 0.03 });
  }
  flash(x, y, '#9fffc2', 220 * S * sc, 0.5, 0.7);
  sound.boom(pan(x), sc, { low: 0.6 });
  sound.moan(pan(x));
}

// 🎉 confetti
function confettiBurst(x, y, sc) {
  for (let i = 0, m = count(30); i < m; i++) {
    const [ux, uy] = sphere();
    spark(x, y, ux * 420 * S, uy * 420 * S, { k: 4, g: 60 * S, life: R(0.35, 0.6), size: 2.4 * S, cols: ['#ffffff', '#fff2b0'] });
  }
  const pal = ['#ff3b3b', '#ffd23f', '#3bc9ff', '#4ce08a', '#ff5fd2', '#a66bff', '#ff9f43'];
  const n = Math.round(150 * sc * q), v = 150 * S * sc * 3.2;
  for (let i = 0; i < n && confetti.length < 700; i++) {
    const [ux, uy] = sphere(), sp = v * R(0.4, 1.05), life = R(3, 4.4);
    confetti.push({ x, y, vx: ux * sp, vy: uy * sp, w: R(9, 15) * S, h: R(4.5, 7.5) * S, color: pick(pal), rot: rand() * TAU, rv: R(-4, 4), spin: rand() * TAU, sv: R(6, 14), sway: rand() * TAU, life, max: life });
  }
  flash(x, y, '#ffe9a0', 240 * S * sc);
  sound.pop(pan(x), 0.6);
  sound.boom(pan(x), 0.6 * sc);
  sound.arp(pan(x));
}

// 🔥 a tall crackling flame fountain on a rooftop
function fountain(x, y, sc, who) {
  const dur = 2.6;
  emitters.push({ kind: 'fountain', x, y, t: 0, dur, sc, acc: 0 });
  sound.roar(pan(x), dur);
  sound.crackle(pan(x), { delay: 0.5, gain: 0.12 });
  sound.crackle(pan(x), { delay: 1.5, gain: 0.12 });
  if (who) addLabel(who, x, Math.max(40 * S, y - H * 0.3 * Math.sqrt(sc)), null);
}

// 😂 spinning wheels
function wheels(x, y, sc) {
  const n = sc > 1.2 ? 4 : 3, a0 = rand() * TAU;
  for (let i = 0; i < n; i++) {
    const a = a0 + i / n * TAU, sp = R(90, 140) * S * sc;
    emitters.push({ kind: 'wheel', x, y, vx: Math.cos(a) * sp, vy: Math.sin(a) * sp - 30 * S, ang: rand() * TAU, spin: (rand() < 0.5 ? -1 : 1) * R(13, 19), t: 0, dur: R(1.5, 2), acc: 0, sc });
  }
  flash(x, y, '#ffe066', 200 * S * sc);
  sound.boom(pan(x), 0.55 * sc);
  sound.whirr(pan(x), 1.8);
  sound.giggle(pan(x));
}

// 🤯 a shockwave, then every star bursts again
function chain(x, y, sc) {
  rings.push({ x, y, r: 10 * S, vr: 900 * S * sc, life: 0.55, max: 0.55, color: '#d49bff' });
  const n = count(38 * sc), v = 150 * S * sc * K;
  for (let i = 0; i < n; i++) {
    const [ux, uy] = sphere(), sp = v * R(0.85, 1.05);
    spark(x, y, ux * sp, uy * sp, { g: 50 * S, life: R(0.55, 0.85), size: 3.6 * S, cols: ['#ffffff', '#d49bff'], tau: 0.07, child: miniBurst });
  }
  flash(x, y, '#c77dff', 320 * S * sc, 0.4, 1.2);
  sound.boom(pan(x), 1.1 * sc);
  sound.crackle(pan(x), { delay: 0.6, gain: 0.2, rate: 0.8 });
}
function miniBurst(s) {
  const col = pick(['#3cf0ff', '#ff4fd8', '#a46bff', '#ffffff']);
  const n = Math.max(3, Math.round(9 * q));
  for (let i = 0; i < n; i++) {
    const a = i / n * TAU + rand(), sp = R(80, 120) * S * 2.4;
    spark(s.x, s.y, Math.cos(a) * sp + s.vx * 0.3, Math.sin(a) * sp + s.vy * 0.3, { k: 2.4, g: 70 * S, life: R(0.5, 0.9), size: 2.2 * S, cols: [col], flick: 1, tau: 0.04 });
  }
  if (rand() < 0.3) flash(s.x, s.y, col, 60 * S, 0.2, 0.3);
}

// 👏 a salvo of strobing glitter, one clap per burst
function salvo(x, y, sc) {
  for (let i = 0; i < 4; i++) later(i * R(0.13, 0.19), () => {
    const bx = x + R(-130, 130) * S * sc, by = y + R(-90, 90) * S * sc;
    const m = count(55 * sc), v = 105 * S * sc * 2.4;
    const cols = rand() < 0.5 ? ['#ffffff', '#dfe7f2'] : ['#fff1c4', '#ffd98a'];
    for (let j = 0; j < m; j++) {
      const [ux, uy] = sphere(), sp = v * R(0.8, 1.05);
      spark(bx, by, ux * sp, uy * sp, { k: 2.4, g: 70 * S, life: R(1, 1.6), size: 2.6 * S, cols, flick: 2, tau: 0.04 });
    }
    flash(bx, by, '#f2f6ff', 140 * S * sc, 0.25, 0.7);
    sound.clap(pan(bx));
    if (i === 0) sound.boom(pan(bx), 0.45 * sc);
  });
}

// 😱 a screaming O, then stars that hang and plunge
function screamer(x, y, sc) {
  const n = count(64 * sc), v = 150 * S * sc * K;
  for (let i = 0; i < n; i++) {
    const a = i / n * TAU;
    spark(x, y, Math.cos(a) * v * 0.85, Math.sin(a) * v * 1.1, { g: 40 * S, life: R(1.5, 1.8), size: 3 * S, cols: ['#e6f9ff', '#7fd4ff'] });
  }
  for (let i = 0, m = count(26 * sc); i < m; i++) {
    const [ux, uy] = sphere(), sp = v * R(0.3, 0.75);
    spark(x, y, ux * sp, uy * sp, { g: 30 * S, g2: 700 * S, gAt: R(0.45, 0.7), life: R(1.6, 2.1), size: 2.6 * S, cols: ['#ffffff', '#d8c8ff', '#9a8cff'], tau: 0.08 });
  }
  flash(x, y, '#9fdcff', 240 * S * sc);
  sound.boom(pan(x), 0.85 * sc);
}

const KINDS = {
  '❤️': { burst: heart, color: '#ff6f91', trail: ['#ffd1dc', '#ff5c8a', '#c2185b'] },
  '💀': { burst: skull, color: '#b6ffcf', trail: ['#e9fff0', '#7dffb0', '#2e7d57'] },
  '🎉': { burst: confettiBurst, color: '#ffd23f' },
  '🔥': { ground: fountain, color: '#ffb347' },
  '😂': { burst: wheels, color: '#ffe066' },
  '🤯': { burst: chain, color: '#d49bff', swell: true },
  '👏': { burst: salvo, color: '#ffffff' },
  '😱': { burst: screamer, color: '#9fdcff', screamer: true, trail: ['#ffffff', '#bfefff', '#7fd4ff'] },
  // the phones' Love / Like / Meh ratings are reactions too
  '😍': { burst: heartEyes, color: '#ff6fb0', trail: ['#ffd1e6', '#ff6fb0', '#c2185b'] },
  '👍': { burst: (x, y, sc) => ring(x, y, sc, ['#ffd23f', '#fff1a8']), color: '#ffd23f' },   // a golden halo
  '👎': { burst: willow, color: '#c9a46a' },                                                // a drooping willow
};

// ---- launching ---------------------------------------------------------------
function addLabel(who, x, y, follow) {
  if (labels.length >= 12) labels.shift();
  const l = { text: who.text, color: who.color, x, y, follow, age: 0 };
  labels.push(l);
  return l;
}

function rocket(burst, sc, who, o = {}) {
  const x = R(0.07, 0.93) * W, y = waterY - R(0, 0.03) * H;
  const rad = 170 * S * sc;
  const ty = clamp(R(0.12, 0.44) * H, rad * 0.95 + 20, waterY - H * 0.35);
  const g = 1100 * S, vy = -Math.sqrt(2 * g * (y - ty)), flight = -vy / g;
  const tx = clamp(x + R(-0.07, 0.07) * W, rad, W - rad);
  const r = { x, y, vx: (tx - x) / flight, vy, g, burst, sc, t: 0, acc: 0, screamer: !!o.screamer, trail: o.trail ?? ['#fff2cc', '#ffbf69', '#ff7b39'], label: null };
  rockets.push(r);
  if (who) r.label = addLabel(who, x, y, r);
  if (o.screamer) sound.scream(pan(x), flight);
  else sound.whoosh(pan(x), flight * 0.95);
  if (o.swell) sound.swell(pan(tx), flight);
}

// launch the firework for a reaction (name = who sent it; none for the ambient show)
function fire(emoji, name, sc = 1) {
  const kind = KINDS[emoji];
  const who = name ? { text: `${emoji} ${name}`, color: kind.color } : null;
  if (kind.ground) {
    const roof = roofs.length ? pick(roofs) : { x: R(0.1, 0.9) * W, y: waterY };
    kind.ground(roof.x, roof.y, sc, who);
  } else {
    rocket(kind.burst, sc, who, kind);
  }
}

function ambient(sc = 1) {
  if (rand() < 0.28) return fire(pick(EMOJI), null, sc);
  const pal = pick(AMBIENT), r = rand();
  const burst = r < 0.42 ? (x, y, s) => peony(x, y, s, pal)
    : r < 0.68 ? (x, y, s) => chrysanthemum(x, y, s, pal)
    : r < 0.85 ? willow
    : (x, y, s) => ring(x, y, s, pal);
  rocket(burst, sc, null);
}

// ---- the audience ---------------------------------------------------------------
const queue = [];          // reactions waiting for launch
let heat = 0, finale = false, finaleAt = -99, quiet = 99, nextAmbient = 0.15, queueT = 0, windowT = 0;
let hintA = 0, meterA = 0;
// hold reactions while the title card covers us, so nobody's firework goes off unseen
const live = () => !vn.inEngine || vn.phase === 'playing';

function onReaction(emoji, name) {
  if (!KINDS[emoji] || ending) return;
  heat += 1;
  quiet = 0;
  queue.push([emoji, name || 'someone']);
  if (queue.length > 24) queue.shift();
}
vn.onReact(onReaction);

function schedule(dt) {
  if (ending) return;
  heat *= Math.exp(-dt / 5);
  quiet += dt;
  if (!finale && heat >= FINALE_ON) {
    finale = true;
    finaleAt = clock;
    for (let i = 0; i < 3; i++) later(i * 0.15, () => ambient(R(1.2, 1.5)));
  } else if (finale && heat < FINALE_OFF) {
    finale = false;
  }

  if (live()) {
    queueT -= dt;
    if (queue.length && queueT <= 0) {
      const [emoji, name] = queue.shift();
      fire(emoji, name, finale ? R(1.25, 1.5) : 1);
      if (finale) ambient(R(1.1, 1.4));
      queueT = queue.length > 6 ? 0.08 : 0.16;
    }
  }

  nextAmbient -= dt;
  if (nextAmbient <= 0) {
    if (finale) {
      ambient(R(1.2, 1.6));
      nextAmbient = R(0.25, 0.5);
    } else {
      ambient(R(0.8, 1.05));
      if (rand() < 0.22) later(R(0.1, 0.5), () => ambient(R(0.8, 1)));
      nextAmbient = R(0.9, 2.0) + Math.min(1, heat / 4) * 2.5;   // reactions fill the sky, so ambient backs off
    }
  }
}

// ---- simulation ----------------------------------------------------------------
function update(dt) {
  for (let i = timers.length - 1; i >= 0; i--) {
    if (clock >= timers[i].at) { const t = timers[i]; timers.splice(i, 1); t.fn(); }
  }

  for (let i = rockets.length - 1; i >= 0; i--) {
    const r = rockets[i];
    r.t += dt;
    r.vy += r.g * dt;
    r.x += r.vx * dt;
    r.y += r.vy * dt;
    if (r.screamer) r.x += Math.sin(r.t * 15) * 260 * S * dt;
    r.acc += dt * 120 * q;
    for (; r.acc >= 1; r.acc--) {
      spark(r.x + R(-1, 1) * S, r.y, R(-25, 25) * S + r.vx * 0.05, R(10, 50) * S, { k: 3, g: 30 * S, life: R(0.3, 0.6), size: 1.8 * S, cols: r.trail, flick: 1, tau: 0 });
    }
    if (r.vy >= 0) {
      r.burst(r.x, r.y, r.sc);
      if (r.label) { r.label.follow = null; r.label.x = r.x; r.label.y = r.y; }
      rockets.splice(i, 1);
    }
  }

  for (let i = emitters.length - 1; i >= 0; i--) {
    const e = emitters[i];
    e.t += dt;
    if (e.kind === 'fountain') {
      e.env = Math.max(0, Math.min(1, e.t / 0.25, (e.dur - e.t) / 0.5));
      e.acc += dt * 230 * q * e.sc * e.env;
      const v0 = 980 * S * Math.sqrt(e.sc);
      for (; e.acc >= 1; e.acc--) {
        const a = -Math.PI / 2 + R(-0.13, 0.13), sp = v0 * R(0.55, 1) * (0.75 + 0.25 * e.env);
        spark(e.x + R(-4, 4) * S, e.y, Math.cos(a) * sp, Math.sin(a) * sp, { k: 0.7, g: 520 * S, life: R(1, 1.6), size: R(2.4, 3.4) * S, cols: FIRE, tau: 0.06, crackle: rand() < 0.22 });
      }
      if (rand() < dt * 40 * q * e.env) {   // flame tongues licking up from the base
        spark(e.x + R(-6, 6) * S, e.y, R(-30, 30) * S, -R(150, 300) * S, { k: 3, g: -40 * S, life: R(0.25, 0.45), size: 7 * S, cols: ['#fff3b0', '#ff9f1c', '#d7261e'], tau: 0 });
      }
    } else {   // wheel
      const f = Math.exp(-1.3 * dt);
      e.vx *= f;
      e.vy = e.vy * f + 35 * S * dt;
      e.x += e.vx * dt;
      e.y += e.vy * dt;
      e.ang += e.spin * dt;
      e.acc += dt * 150 * q;
      for (; e.acc >= 1; e.acc--) {
        const a = e.ang + ((rand() * 3) | 0) * TAU / 3;
        const ta = a + Math.sign(e.spin) * Math.PI / 2, sp = R(200, 300) * S;
        const x = e.x + Math.cos(a) * 9 * S, y = e.y + Math.sin(a) * 9 * S;
        if (rand() < 0.14) spark(x, y, Math.cos(ta) * sp + e.vx, Math.sin(ta) * sp + e.vy, { k: 1.5, g: 260 * S, life: R(0.8, 1.1), size: 3 * S, cols: ['#bdeaff', '#7fd8ff'], tau: 0.05 });   // tears of laughter
        else spark(x, y, Math.cos(ta) * sp + e.vx, Math.sin(ta) * sp + e.vy, { k: 2.6, g: 70 * S, life: R(0.35, 0.65), size: 2.4 * S, cols: ['#fff6c0', '#ffd23f', '#ffb703'], tau: 0.05 });
      }
    }
    if (e.t >= e.dur) {
      if (e.kind === 'wheel') {
        for (let j = 0, m = count(26); j < m; j++) {
          const [ux, uy] = sphere();
          spark(e.x, e.y, ux * 260 * S, uy * 260 * S, { k: 2.4, g: 70 * S, life: R(0.6, 1), size: 2.6 * S, cols: ['#ffffff', '#ffe066'], flick: 1 });
        }
        flash(e.x, e.y, '#ffe066', 90 * S, 0.25, 0.5);
        sound.pop(pan(e.x), 0.2);
      }
      emitters.splice(i, 1);
    }
  }

  let crackled = false;
  for (let i = sparks.length - 1; i >= 0; i--) {
    const s = sparks[i];
    s.age += dt;
    s.life -= dt;
    if (s.life <= 0) {
      if (s.child) s.child(s);
      if (s.crackle) {
        for (let j = 0; j < 3; j++) spark(s.x, s.y, R(-60, 60) * S, R(-60, 60) * S, { k: 4, g: 0, life: R(0.06, 0.14), size: 1.6 * S, cols: ['#ffffff'], tau: 0 });
        crackled = true;
      }
      sparks[i] = sparks[sparks.length - 1];
      sparks.pop();
      continue;
    }
    const f = Math.exp(-s.k * dt);
    s.vx *= f;
    s.vy = s.vy * f + (s.g2 && s.age > s.gAt ? s.g2 : s.g) * dt;
    s.x += s.vx * dt;
    s.y += s.vy * dt;
  }
  if (crackled && rand() < 0.25) sound.crackle(rand() * 1.4 - 0.7, { delay: 0, gain: 0.07, rate: R(0.9, 1.3) });

  for (let i = confetti.length - 1; i >= 0; i--) {
    const p = confetti[i];
    p.life -= dt;
    if (p.life <= 0) { confetti[i] = confetti[confetti.length - 1]; confetti.pop(); continue; }
    const f = Math.exp(-3.2 * dt);
    p.vx *= f;
    p.vy = p.vy * f + 90 * S * dt;
    p.x += (p.vx + Math.sin(clock * 2.5 + p.sway) * 25 * S) * dt;
    p.y += p.vy * dt;
    p.rot += p.rv * dt;
    p.spin += p.sv * dt;
  }

  for (let i = smoke.length - 1; i >= 0; i--) {
    const m = smoke[i];
    if (m.delay > 0) { m.delay -= dt; continue; }
    m.life -= dt;
    if (m.life <= 0) { smoke.splice(i, 1); continue; }
    const f = Math.exp(-0.8 * dt);
    m.vx *= f;
    m.vy = m.vy * f - 6 * S * dt;
    m.x += m.vx * dt;
    m.y += m.vy * dt;
    m.r += m.grow * dt;
  }

  for (let i = flashes.length - 1; i >= 0; i--) if ((flashes[i].life -= dt) <= 0) flashes.splice(i, 1);
  for (let i = rings.length - 1; i >= 0; i--) {
    const g = rings[i];
    g.life -= dt;
    if (g.life <= 0) { rings.splice(i, 1); continue; }
    g.r += g.vr * dt;
    g.vr *= Math.exp(-3 * dt);
  }
  for (let i = labels.length - 1; i >= 0; i--) {
    const l = labels[i];
    if (!l.follow) l.age += dt;
    if (l.age > 2.6) labels.splice(i, 1);
  }
  tint.level *= Math.exp(-5 * dt);

  windowT -= dt;
  if (windowT <= 0) { toggleWindow(); windowT = R(0.3, 0.9); }
}

// ---- drawing ---------------------------------------------------------------------
const streakPaths = new Map();
const BUCKET_ALPHA = [0.25, 0.5, 0.75];

function drawSparks() {
  const streaks = q >= 0.5;
  for (const s of sparks) {
    const f = s.life / s.max;
    let a = f < 0.35 ? f / 0.35 : 1;
    if (s.flick === 1 && f < 0.6 && rand() < 0.5) a *= 0.2;
    else if (s.flick === 2 && rand() < 0.55) a *= 0.12;
    if (a < 0.03) continue;
    const col = s.age < 0.07 ? '#ffffff' : s.cols[Math.min(s.cols.length - 1, ((1 - f) * s.cols.length) | 0)];
    const r = Math.max(3, s.size * 3.2);
    ctx.globalAlpha = a;
    ctx.drawImage(glow(col), s.x - r, s.y - r, r * 2, r * 2);
    if (streaks && s.tau > 0) {
      const dx = s.vx * s.tau, dy = s.vy * s.tau;
      if (dx * dx + dy * dy > 9 * S * S) {
        const key = col + (a > 0.66 ? 2 : a > 0.33 ? 1 : 0);
        let p = streakPaths.get(key);
        if (!p) streakPaths.set(key, p = new Path2D());
        p.moveTo(s.x, s.y);
        p.lineTo(s.x - dx, s.y - dy);
      }
    }
  }
  if (streakPaths.size) {
    ctx.lineWidth = Math.max(1.2, 2.2 * S);
    for (const [key, p] of streakPaths) {
      ctx.globalAlpha = BUCKET_ALPHA[+key.slice(-1)];
      ctx.strokeStyle = key.slice(0, -1);
      ctx.stroke(p);
    }
    streakPaths.clear();
  }
}

function drawConfetti() {
  for (const p of confetti) {
    const f = p.life / p.max, flip = Math.cos(p.spin);
    ctx.globalAlpha = (f < 0.3 ? f / 0.3 : 1) * (0.5 + 0.5 * Math.abs(flip));
    ctx.fillStyle = p.color;
    const cr = Math.cos(p.rot) * DPR, sr = Math.sin(p.rot) * DPR;
    ctx.setTransform(cr, sr, -sr, cr, p.x * DPR, p.y * DPR);
    ctx.fillRect(-p.w / 2 * flip, -p.h / 2, p.w * flip, p.h);
  }
  ctx.setTransform(DPR, 0, 0, DPR, 0, 0);
}

function drawWater(t) {
  // the band just above the waterline (city and low sky) at half resolution...
  rctx.globalCompositeOperation = 'copy';
  rctx.drawImage(c.canvas, 0, bandTop * DPR, W * DPR, (waterY - bandTop) * DPR, 0, 0, reflect.width, reflect.height);
  // ...mirrored into the water in rippling strips
  ctx.globalAlpha = 0.6;
  const step = q > 0.6 ? 3 : q > 0.4 ? 6 : 12, rh = reflect.height;
  for (let d = 0; d < waterH; d += step) {
    const f = d / waterH;
    const wob = (Math.sin(t * 1.7 + d * 0.21 / S) * (1.5 + 7 * f) + Math.sin(t * 0.9 + d * 0.05 / S) * 3 * f) * S;
    ctx.drawImage(reflect, 0, Math.max(0, rh * (1 - (d + step) / waterH)), reflect.width, rh * step / waterH, wob, waterY + d, W, step + 0.5);
  }
  ctx.globalAlpha = 1;
  ctx.fillStyle = waterShade;
  ctx.fillRect(0, waterY, W, waterH);
  ctx.fillStyle = 'rgba(255,190,140,0.07)';
  ctx.fillRect(0, waterY, W, Math.max(1, 1.5 * S));
}

function text(str, x, y, size, color, alpha, weight = 700) {
  ctx.globalAlpha = alpha;
  ctx.font = `${weight} ${Math.round(size)}px system-ui, -apple-system, "Segoe UI", sans-serif`;
  const half = ctx.measureText(str).width / 2 + 12 * S;   // keep it on screen (centred text)
  x = clamp(x, half, W - half);
  y = clamp(y, size, H - size);
  ctx.lineWidth = Math.max(2, size * 0.18);
  ctx.strokeStyle = 'rgba(0,0,0,0.65)';
  ctx.strokeText(str, x, y);
  ctx.fillStyle = color;
  ctx.fillText(str, x, y);
}

function drawLabels() {
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.lineJoin = 'round';
  for (const l of labels) {
    if (l.follow) {
      // a small tag rides the rocket once it clears the rooftops
      const a = clamp((skyTop - l.follow.y) / (H * 0.08), 0, 0.7);
      if (a > 0.02) text(l.text, l.follow.x, l.follow.y + 24 * S, 16 * S, l.color, a, 600);
    } else {
      const a = l.age < 0.12 ? l.age / 0.12 : l.age > 1.7 ? Math.max(0, 1 - (l.age - 1.7) / 0.9) : 1;
      text(l.text, l.x, l.y - l.age * 14 * S, 26 * S, l.color, a);
    }
  }
}

// top-centre: a hint when the room is quiet, a heat meter when it isn't
function drawHud(dt) {
  hintA += ((quiet > 7 && !finale && !ending ? 0.75 : 0) - hintA) * Math.min(1, dt * 2);
  meterA += (((heat > 0.8 || finale) && !ending ? 1 : 0) - meterA) * Math.min(1, dt * 3);
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.lineJoin = 'round';
  const cx = W / 2;
  if (hintA > 0.02) text('Tap an emoji on your phone to launch a firework', cx, 46 * S, 26 * S, '#e8ecff', hintA, 600);
  if (meterA > 0.02) {
    const bw = 300 * S, bh = 8 * S, y = 30 * S, fill = clamp(heat / FINALE_ON, 0, 1);
    ctx.globalAlpha = meterA * 0.5;
    ctx.fillStyle = 'rgba(255,255,255,0.25)';
    ctx.fillRect(cx - bw / 2, y, bw, bh);
    const gr = ctx.createLinearGradient(cx - bw / 2, 0, cx + bw / 2, 0);
    gr.addColorStop(0, '#ffd23f');
    gr.addColorStop(0.6, '#ff6b3d');
    gr.addColorStop(1, '#ff4fd8');
    ctx.globalAlpha = meterA;
    ctx.fillStyle = gr;
    ctx.fillRect(cx - bw / 2, y, bw * (finale ? 1 : fill), bh);
    if (finale) {
      const pulse = 0.75 + 0.25 * Math.sin((clock - finaleAt) * 7);
      const grow = Math.min(1, (clock - finaleAt) / 0.3);
      text('FINALE', cx, y + 44 * S, 50 * S * (0.6 + 0.4 * grow), '#ffd86b', meterA * pulse, 800);
    } else {
      text('keep reacting for the finale', cx, y + 26 * S, 16 * S, '#ffffff', meterA * 0.65, 600);
    }
  }
}

function render(dt, t) {
  ctx.setTransform(DPR, 0, 0, DPR, 0, 0);
  ctx.globalCompositeOperation = 'source-over';
  ctx.globalAlpha = 1;
  ctx.drawImage(bg, 0, 0, W, H);

  ctx.fillStyle = '#e6edff';
  for (const s of twinklers) {
    ctx.globalAlpha = 0.35 + 0.35 * Math.sin(t * s.f + s.ph);
    ctx.fillRect(s.x, s.y, s.r, s.r);
  }

  if (q >= 0.5) {
    for (const m of smoke) {
      if (m.delay > 0) continue;
      ctx.globalAlpha = m.a * Math.min(1, m.life / m.max * 2, (m.max - m.life) / 0.5);
      ctx.drawImage(soft('#4a4560', 0.8), m.x - m.r, m.y - m.r, m.r * 2, m.r * 2);
    }
  }

  ctx.globalCompositeOperation = 'lighter';
  // big soft sprites are costly without a GPU: on a struggling machine, light only the newest few
  for (let i = q < 0.5 ? Math.max(0, flashes.length - 4) : 0; i < flashes.length; i++) {
    const f = flashes[i], k = f.life / f.max, size = f.size * (1.3 - 0.3 * k);
    ctx.globalAlpha = Math.min(1, f.intensity * k * k);
    ctx.drawImage(soft(f.color), f.x - size, f.y - size, size * 2, size * 2);
  }
  for (const e of emitters) {
    if (e.kind === 'fountain') {
      const size = 140 * S * e.sc;
      ctx.globalAlpha = e.env * R(0.45, 0.6);
      ctx.drawImage(soft('#ff8a2a'), e.x - size, e.y - size, size * 2, size * 2);
    } else {
      const size = 34 * S;
      ctx.globalAlpha = 0.8;
      ctx.drawImage(soft('#ffe066', 0.9), e.x - size, e.y - size, size * 2, size * 2);
    }
  }
  for (const g of rings) {
    ctx.globalAlpha = g.life / g.max * 0.8;
    ctx.strokeStyle = g.color;
    ctx.lineWidth = (1 + 3 * g.life / g.max) * S;
    ctx.beginPath();
    ctx.arc(g.x, g.y, g.r, 0, TAU);
    ctx.stroke();
  }
  drawSparks();
  for (const r of rockets) {
    const size = 7 * S;
    ctx.globalAlpha = 1;
    ctx.drawImage(glow(r.trail[0]), r.x - size, r.y - size, size * 2, size * 2);
  }

  ctx.globalCompositeOperation = 'source-over';
  drawConfetti();

  ctx.globalAlpha = 1;
  ctx.drawImage(skyline, 0, skyTop, W, skyline.height / DPR);
  ctx.globalCompositeOperation = 'lighter';
  if (tint.level > 0.02) {
    ctx.globalAlpha = Math.min(0.12, tint.level * 0.07);
    ctx.fillStyle = tint.color;
    ctx.fill(skylinePath);
  }
  for (const b of beacons) {
    ctx.globalAlpha = Math.sin(t * 2.4 + b.ph) > 0.5 ? 1 : 0.15;
    ctx.drawImage(glow('#ff3030'), b.x - 5 * S, b.y - 5 * S, 10 * S, 10 * S);
  }

  ctx.globalCompositeOperation = 'source-over';
  drawWater(t);
  drawLabels();
  drawHud(dt);
  ctx.globalAlpha = 1;
}

// ---- frame rate watch: shed sparks and effects if we're struggling ----------------
let frames = 0, perfT = performance.now();
function perf() {
  frames++;
  const now = performance.now();
  if (now - perfT < 1000) return;
  const fps = frames * 1000 / (now - perfT);
  frames = 0;
  perfT = now;
  if (fps < 30) q = Math.max(0.3, q - (fps < 18 ? 0.2 : 0.1));
  else if (fps > 50) q = Math.min(1, q + 0.05);
}

// ---- go ---------------------------------------------------------------------------
layout();
if (W * H * DPR * DPR > 1920 * 1080 * 1.5) q = 0.8;

vn.onEnd(() => {
  ending = true;
  sound.fadeOut();
});

vn.loop((dt, t) => {
  if (c.width !== W || c.height !== H || c.dpr !== DPR) layout();
  perf();
  clock += dt;
  schedule(dt);
  update(dt);
  render(dt, t);
});

// Standalone there are no phones: keys 1–9, 0 and - send the reactions, F sends a flood.
if (!vn.inEngine) {
  const names = ['Ada', 'Grace', 'Linus', 'Alan', 'Barbara', 'Katherine', 'Dennis', 'Margaret'];
  addEventListener('keydown', e => {
    const i = '1234567890-'.indexOf(e.key);
    if (i >= 0) onReaction(EMOJI[i], 'You');
    if (e.key === 'f' || e.key === 'F') for (let k = 0; k < 16; k++) later(k * 0.12, () => onReaction(pick(EMOJI), pick(names)));
  });
  console.log('[reaction-fireworks] keys 1-9, 0, - send', EMOJI.join(' '), '· F sends a flood');
}

// for poking at from the devtools console
window.fireworks = { stats: () => ({ q, sparks: sparks.length, confetti: confetti.length, rockets: rockets.length, heat, finale, queue: queue.length }), react: onReaction };

vn.ready();
