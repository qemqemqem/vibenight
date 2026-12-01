// Ringout Rumble: everything you see. A twilight sky over a cloud sea, the floating
// island and its platforms, blobby brawlers, effects and the HUD. Plain 2D canvas.
import { WORLD_W, WORLD_H, MAIN, SOLIDS, PLATS, HALO_Y, BODY_H, MOVES, CHARGE_MAX, ITEM_R, surfaces } from './game.js';

const TAU = Math.PI * 2;
const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));
const lerp = (a, b, t) => a + (b - a) * t;
const INK = '#150d26';

// ---- colours ------------------------------------------------------------------------------
function hexRgb(hex) {
  const h = hex.replace('#', '');
  const n = parseInt(h.length === 3 ? h.split('').map(c => c + c).join('') : h, 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}
const shadeCache = new Map();
export function shade(hex, k) {
  const key = hex + k;
  let v = shadeCache.get(key);
  if (!v) {
    const [r, g, b] = hexRgb(hex);
    const f = c => Math.round(k < 0 ? c * (1 + k) : c + (255 - c) * k);
    v = `rgb(${f(r)},${f(g)},${f(b)})`;
    shadeCache.set(key, v);
  }
  return v;
}
const rgba = (hex, a) => { const [r, g, b] = hexRgb(hex); return `rgba(${r},${g},${b},${a})`; };

export function damageColor(d) {
  const stops = [[0, [255, 255, 255]], [45, [255, 236, 120]], [90, [255, 160, 60]], [140, [255, 70, 60]], [220, [170, 20, 40]]];
  for (let i = 1; i < stops.length; i++) {
    if (d <= stops[i][0]) {
      const [a, ca] = stops[i - 1], [b, cb] = stops[i];
      const t = (d - a) / (b - a);
      return `rgb(${ca.map((c, j) => Math.round(lerp(c, cb[j], t))).join(',')})`;
    }
  }
  return 'rgb(170,20,40)';
}

// ---- cached layers ----------------------------------------------------------------------------
let sky = null, skyKey = '';
let stageImg = null, stageKey = '';
const cloudSprites = [];
const islandSprites = [];

function makeCanvas(w, h) {
  const c = document.createElement('canvas');
  c.width = Math.max(1, Math.ceil(w)); c.height = Math.max(1, Math.ceil(h));
  return c;
}

// deterministic sprinkle for cached art
function seeded(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6D2B79F5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function buildSky(W, H, dpr) {
  const c = makeCanvas(W * dpr, H * dpr);
  const g = c.getContext('2d');
  g.scale(dpr, dpr);
  const grad = g.createLinearGradient(0, 0, 0, H);
  grad.addColorStop(0, '#07081f');
  grad.addColorStop(0.42, '#1f1752');
  grad.addColorStop(0.7, '#5a2670');
  grad.addColorStop(0.84, '#c2557a');
  grad.addColorStop(0.9, '#f08a78');
  grad.addColorStop(1, '#2a0f3c');
  g.fillStyle = grad;
  g.fillRect(0, 0, W, H);
  const r = seeded(7);
  // stars
  for (let i = 0; i < 260; i++) {
    const x = r() * W, y = r() * H * 0.62;
    const a = (1 - y / (H * 0.62)) * (0.25 + r() * 0.75);
    g.fillStyle = `rgba(255,255,255,${a.toFixed(3)})`;
    const s = r() < 0.08 ? 2.2 : r() < 0.4 ? 1.4 : 0.9;
    g.fillRect(x, y, s, s);
  }
  // ringed planet
  const px = W * 0.8, py = H * 0.25, pr = H * 0.12;
  const ringBack = () => {
    g.save(); g.translate(px, py); g.rotate(-0.32);
    g.strokeStyle = 'rgba(255,214,170,0.35)'; g.lineWidth = pr * 0.1;
    g.beginPath(); g.ellipse(0, 0, pr * 1.75, pr * 0.42, 0, Math.PI, TAU); g.stroke();
    g.strokeStyle = 'rgba(255,190,150,0.2)'; g.lineWidth = pr * 0.05;
    g.beginPath(); g.ellipse(0, 0, pr * 2.0, pr * 0.5, 0, Math.PI, TAU); g.stroke();
    g.restore();
  };
  ringBack();
  const pg = g.createRadialGradient(px - pr * 0.4, py - pr * 0.45, pr * 0.1, px, py, pr);
  pg.addColorStop(0, '#b9f0ff');
  pg.addColorStop(0.55, '#6c8cf0');
  pg.addColorStop(1, '#3a2c8a');
  g.fillStyle = pg;
  g.beginPath(); g.arc(px, py, pr, 0, TAU); g.fill();
  g.save(); g.beginPath(); g.arc(px, py, pr, 0, TAU); g.clip();
  g.fillStyle = 'rgba(255,255,255,0.08)';
  for (let i = -3; i <= 3; i++) g.fillRect(px - pr, py + i * pr * 0.26, pr * 2, pr * 0.09);
  g.restore();
  g.save(); g.translate(px, py); g.rotate(-0.32);
  g.strokeStyle = 'rgba(255,214,170,0.55)'; g.lineWidth = pr * 0.1;
  g.beginPath(); g.ellipse(0, 0, pr * 1.75, pr * 0.42, 0, 0, Math.PI); g.stroke();
  g.strokeStyle = 'rgba(255,190,150,0.3)'; g.lineWidth = pr * 0.05;
  g.beginPath(); g.ellipse(0, 0, pr * 2.0, pr * 0.5, 0, 0, Math.PI); g.stroke();
  g.restore();
  // a small moon
  g.fillStyle = 'rgba(255,236,214,0.85)';
  g.beginPath(); g.arc(W * 0.14, H * 0.13, H * 0.028, 0, TAU); g.fill();
  g.fillStyle = 'rgba(31,23,82,0.9)';
  g.beginPath(); g.arc(W * 0.14 + H * 0.012, H * 0.13 - H * 0.006, H * 0.026, 0, TAU); g.fill();
  // horizon glow band
  const hg = g.createRadialGradient(W * 0.5, H * 0.9, 0, W * 0.5, H * 0.9, W * 0.6);
  hg.addColorStop(0, 'rgba(255,190,140,0.35)');
  hg.addColorStop(1, 'rgba(255,190,140,0)');
  g.fillStyle = hg;
  g.fillRect(0, H * 0.5, W, H * 0.5);
  return c;
}

function buildClouds() {
  if (cloudSprites.length) return;
  for (let k = 0; k < 3; k++) {
    const w = 520, h = 120;
    const c = makeCanvas(w, h);
    const g = c.getContext('2d');
    const r = seeded(30 + k);
    for (let i = 0; i < 14; i++) {
      const x = 60 + r() * (w - 120), y = h * 0.55 + (r() - 0.5) * 30, rad = 30 + r() * 40;
      const gr = g.createRadialGradient(x, y, 0, x, y, rad);
      gr.addColorStop(0, 'rgba(255,220,235,0.22)');
      gr.addColorStop(1, 'rgba(255,220,235,0)');
      g.fillStyle = gr;
      g.beginPath(); g.ellipse(x, y, rad * 1.8, rad * 0.6, 0, 0, TAU); g.fill();
    }
    cloudSprites.push(c);
  }
  for (let k = 0; k < 4; k++) {
    const w = 220, h = 170;
    const c = makeCanvas(w, h);
    const g = c.getContext('2d');
    const r = seeded(60 + k);
    const top = 40;
    g.fillStyle = '#2a1a4c';
    g.beginPath();
    g.moveTo(20, top);
    for (let x = 20; x <= 200; x += 20) g.lineTo(x, top - r() * 10);
    g.lineTo(200, top + 10);
    g.lineTo(150 + r() * 20, top + 60);
    g.lineTo(115 + r() * 10, top + 120);
    g.lineTo(90, top + 70);
    g.lineTo(40, top + 30);
    g.closePath();
    g.fill();
    g.fillStyle = '#5a3f8c';
    g.fillRect(20, top - 6, 180, 8);
    g.fillStyle = 'rgba(120,255,214,0.35)';
    g.fillRect(24, top - 8, 172, 3);
    islandSprites.push(c);
  }
}

// The island and platforms, drawn once into world space at the fight scale.
function buildStage(scale) {
  const c = makeCanvas(WORLD_W * scale, WORLD_H * scale);
  const g = c.getContext('2d');
  g.scale(scale, scale);
  const r = seeded(11);

  // hanging crystals and the island's tapering underside
  const tipY = 1010;
  g.fillStyle = '#24183f';
  g.beginPath();
  g.moveTo(MAIN.x0 + 10, MAIN.y1 - 6);
  g.lineTo(SOLIDS[1].x0, SOLIDS[1].y0 + 10);
  g.lineTo(SOLIDS[1].x0 + 30, SOLIDS[1].y1);
  g.lineTo(760, 905);
  g.lineTo(860, 960);
  g.lineTo(930, tipY);
  g.lineTo(990, 975);
  g.lineTo(1080, 950);
  g.lineTo(1170, 905);
  g.lineTo(SOLIDS[1].x1 - 30, SOLIDS[1].y1);
  g.lineTo(SOLIDS[1].x1, SOLIDS[1].y0 + 10);
  g.lineTo(MAIN.x1 - 10, MAIN.y1 - 6);
  g.closePath();
  g.fill();
  // strata on the underside
  g.strokeStyle = 'rgba(120,90,190,0.35)'; g.lineWidth = 3;
  for (let i = 0; i < 9; i++) {
    const y = 820 + i * 18;
    const half = Math.max(30, 470 - i * 55);
    g.beginPath(); g.moveTo(960 - half + r() * 30, y); g.lineTo(960 + half - r() * 30, y + (r() - 0.5) * 6); g.stroke();
  }
  // glowing crystals hanging below
  const crystal = (x, y, h, w) => {
    const gl = g.createRadialGradient(x, y + h * 0.5, 0, x, y + h * 0.5, h * 1.2);
    gl.addColorStop(0, 'rgba(110,255,230,0.35)');
    gl.addColorStop(1, 'rgba(110,255,230,0)');
    g.fillStyle = gl;
    g.beginPath(); g.arc(x, y + h * 0.5, h * 1.2, 0, TAU); g.fill();
    g.fillStyle = '#7ff5e6';
    g.beginPath(); g.moveTo(x - w, y); g.lineTo(x + w, y); g.lineTo(x, y + h); g.closePath(); g.fill();
    g.fillStyle = 'rgba(255,255,255,0.6)';
    g.beginPath(); g.moveTo(x - w * 0.2, y); g.lineTo(x + w * 0.35, y); g.lineTo(x, y + h * 0.7); g.closePath(); g.fill();
  };
  crystal(930, tipY - 8, 46, 12);
  crystal(860, 950, 34, 10);
  crystal(1070, 940, 30, 9);
  crystal(700, 880, 26, 8);
  crystal(1220, 880, 28, 8);

  // main slab body
  const top = MAIN.y0;
  const body = g.createLinearGradient(0, top, 0, MAIN.y1 + 70);
  body.addColorStop(0, '#5a4290');
  body.addColorStop(1, '#2c1f4d');
  g.fillStyle = body;
  g.beginPath();
  g.moveTo(MAIN.x0, top);
  g.lineTo(MAIN.x1, top);
  g.lineTo(MAIN.x1, MAIN.y1 - 18);
  g.quadraticCurveTo(MAIN.x1, MAIN.y1, MAIN.x1 - 22, MAIN.y1);
  g.lineTo(SOLIDS[1].x1, MAIN.y1);
  g.lineTo(SOLIDS[1].x1, SOLIDS[1].y1 - 16);
  g.lineTo(SOLIDS[1].x1 - 24, SOLIDS[1].y1);
  g.lineTo(SOLIDS[1].x0 + 24, SOLIDS[1].y1);
  g.lineTo(SOLIDS[1].x0, SOLIDS[1].y1 - 16);
  g.lineTo(SOLIDS[1].x0, MAIN.y1);
  g.lineTo(MAIN.x0 + 22, MAIN.y1);
  g.quadraticCurveTo(MAIN.x0, MAIN.y1, MAIN.x0, MAIN.y1 - 18);
  g.closePath();
  g.fill();
  // rock blocks on the face
  g.strokeStyle = 'rgba(20,10,40,0.45)'; g.lineWidth = 3;
  for (let row = 0; row < 2; row++) {
    const y0 = top + 22 + row * 28;
    let x = MAIN.x0 + 8 + (row ? 40 : 0);
    while (x < MAIN.x1 - 40) {
      const w = 70 + r() * 70;
      g.beginPath(); g.moveTo(x, y0); g.lineTo(x, y0 + 22); g.stroke();
      x += w;
    }
    g.beginPath(); g.moveTo(MAIN.x0 + 6, y0 + 24); g.lineTo(MAIN.x1 - 6, y0 + 24); g.stroke();
  }
  for (let row = 0; row < 2; row++) {
    const y0 = MAIN.y1 + 10 + row * 28;
    let x = SOLIDS[1].x0 + 20 + (row ? 30 : 0);
    while (x < SOLIDS[1].x1 - 40) {
      g.beginPath(); g.moveTo(x, y0); g.lineTo(x, y0 + 20); g.stroke();
      x += 60 + r() * 80;
    }
  }
  // moss lip
  g.fillStyle = '#1fae8a';
  g.beginPath();
  g.moveTo(MAIN.x0 - 6, top - 4);
  g.lineTo(MAIN.x1 + 6, top - 4);
  g.lineTo(MAIN.x1 + 6, top + 10);
  for (let x = MAIN.x1; x > MAIN.x0; x -= 26) g.lineTo(x - 13, top + 16 + r() * 14);
  g.lineTo(MAIN.x0 - 6, top + 10);
  g.closePath();
  g.fill();
  g.fillStyle = '#5ff2c4';
  g.fillRect(MAIN.x0 - 6, top - 6, MAIN.x1 - MAIN.x0 + 12, 7);
  g.fillStyle = 'rgba(220,255,240,0.8)';
  g.fillRect(MAIN.x0 - 4, top - 6, MAIN.x1 - MAIN.x0 + 8, 2);
  // grass tufts
  g.strokeStyle = '#7dffd2'; g.lineWidth = 2.5;
  for (let i = 0; i < 40; i++) {
    const x = MAIN.x0 + 20 + r() * (MAIN.x1 - MAIN.x0 - 40);
    g.beginPath(); g.moveTo(x, top - 5); g.lineTo(x - 4, top - 14 - r() * 6); g.moveTo(x, top - 5); g.lineTo(x + 5, top - 12 - r() * 6); g.stroke();
  }

  // platforms: floating stone slabs with glowing rims
  for (const p of PLATS) {
    const w = p.x1 - p.x0;
    const cx = (p.x0 + p.x1) / 2;
    const gl = g.createRadialGradient(cx, p.y + 26, 0, cx, p.y + 26, w * 0.55);
    gl.addColorStop(0, 'rgba(120,230,255,0.28)');
    gl.addColorStop(1, 'rgba(120,230,255,0)');
    g.fillStyle = gl;
    g.beginPath(); g.ellipse(cx, p.y + 26, w * 0.55, 46, 0, 0, TAU); g.fill();
    // little floating rock under it
    g.fillStyle = '#2c1f4d';
    g.beginPath();
    g.moveTo(cx - w * 0.3, p.y + 14);
    g.lineTo(cx + w * 0.3, p.y + 14);
    g.lineTo(cx + w * 0.12, p.y + 40);
    g.lineTo(cx, p.y + 56);
    g.lineTo(cx - w * 0.14, p.y + 38);
    g.closePath();
    g.fill();
    const pg = g.createLinearGradient(0, p.y - 4, 0, p.y + 18);
    pg.addColorStop(0, '#8a74d6');
    pg.addColorStop(1, '#4a3a86');
    g.fillStyle = pg;
    roundRect(g, p.x0, p.y - 3, w, 20, 9);
    g.fill();
    g.fillStyle = '#d8ccff';
    roundRect(g, p.x0 + 4, p.y - 4, w - 8, 5, 3);
    g.fill();
    g.fillStyle = 'rgba(120,240,255,0.9)';
    roundRect(g, p.x0 + 10, p.y + 14, w - 20, 4, 2);
    g.fill();
  }
  return c;
}

function roundRect(g, x, y, w, h, r) {
  r = Math.min(r, w / 2, h / 2);
  g.beginPath();
  g.moveTo(x + r, y);
  g.arcTo(x + w, y, x + w, y + h, r);
  g.arcTo(x + w, y + h, x, y + h, r);
  g.arcTo(x, y + h, x, y, r);
  g.arcTo(x, y, x + w, y, r);
  g.closePath();
}

// ---- background (screen space) --------------------------------------------------------------
export function drawBackground(ctx, W, H, dpr, t, cam, low) {
  const key = `${W}x${H}@${dpr}`;
  if (skyKey !== key) { sky = buildSky(W, H, dpr); skyKey = key; }
  buildClouds();
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.drawImage(sky, 0, 0);
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  // twinkles
  if (!low) {
    for (let i = 0; i < 18; i++) {
      const x = ((i * 397) % 1000) / 1000 * W, y = ((i * 211) % 1000) / 1000 * H * 0.5;
      const a = 0.5 + 0.5 * Math.sin(t * (1.3 + (i % 5) * 0.4) + i);
      ctx.fillStyle = `rgba(255,255,255,${(a * 0.8).toFixed(3)})`;
      ctx.fillRect(x - 1, y - 1, 2.5, 2.5);
    }
  }
  const u = H / 1080;
  const par = (cam.ox - W / 2) * 0.06;
  // distant islands, bobbing
  const isl = [[0.06, 0.52, 0.9], [0.9, 0.58, 0.8], [0.24, 0.66, 0.55], [0.72, 0.7, 0.5]];
  isl.forEach(([fx, fy, s], i) => {
    const img = islandSprites[i];
    const w = img.width * s * u * 1.2, h = img.height * s * u * 1.2;
    ctx.globalAlpha = 0.55 + s * 0.3;
    ctx.drawImage(img, fx * W - w / 2 + par * s, fy * H + Math.sin(t * 0.4 + i * 1.7) * 8 * u, w, h);
  });
  ctx.globalAlpha = 1;
  // drifting cloud wisps
  if (!low) {
    for (let i = 0; i < 5; i++) {
      const img = cloudSprites[i % 3];
      const sp = 8 + i * 5;
      const w = img.width * u * (1.4 + (i % 2) * 0.6), h = img.height * u * (1.2 + (i % 2) * 0.5);
      const span = W + w;
      const x = ((t * sp * u + i * 613) % span) - w;
      ctx.drawImage(img, x, H * (0.38 + i * 0.09), w, h);
    }
  }
  // the cloud sea far below
  const seaY = H * 0.86;
  ctx.fillStyle = 'rgba(255,170,190,0.18)';
  for (let i = 0; i < 9; i++) {
    const x = ((i * 0.13 + t * 0.006 * (1 + (i % 3))) % 1.2 - 0.1) * W;
    ctx.beginPath(); ctx.ellipse(x, seaY + (i % 3) * 18 * u, W * 0.16, 34 * u, 0, 0, TAU); ctx.fill();
  }
  const void_ = ctx.createLinearGradient(0, seaY, 0, H);
  void_.addColorStop(0, 'rgba(40,12,60,0)');
  void_.addColorStop(1, 'rgba(18,6,34,0.85)');
  ctx.fillStyle = void_;
  ctx.fillRect(0, seaY, W, H - seaY);
}

// ---- stage (world space) -------------------------------------------------------------------
export function drawStage(ctx, cam, dpr, fightScale, t) {
  const scale = fightScale * dpr;
  const key = scale.toFixed(3);
  if (stageKey !== key) { stageImg = buildStage(scale); stageKey = key; }
  ctx.drawImage(stageImg, 0, 0, WORLD_W, WORLD_H);
  // lanterns on the island's ends
  for (const x of [MAIN.x0 + 30, MAIN.x1 - 30]) {
    const y = MAIN.y0 - 6;
    ctx.strokeStyle = '#2a1d45'; ctx.lineWidth = 6;
    ctx.beginPath(); ctx.moveTo(x, y); ctx.lineTo(x, y - 70); ctx.stroke();
    const fl = 0.85 + 0.15 * Math.sin(t * 7 + x);
    const gl = ctx.createRadialGradient(x, y - 78, 0, x, y - 78, 60);
    gl.addColorStop(0, `rgba(255,200,110,${0.45 * fl})`);
    gl.addColorStop(1, 'rgba(255,200,110,0)');
    ctx.fillStyle = gl;
    ctx.beginPath(); ctx.arc(x, y - 78, 60, 0, TAU); ctx.fill();
    ctx.fillStyle = '#ffcf7a';
    roundRect(ctx, x - 11, y - 92, 22, 28, 8); ctx.fill();
    ctx.fillStyle = '#7a3b1c';
    ctx.fillRect(x - 13, y - 95, 26, 5);
    ctx.fillRect(x - 13, y - 66, 26, 4);
  }
}

// ---- particles --------------------------------------------------------------------------------
export const parts = [];
export const beams = [];
const MAX_PARTS = 420;
const rnd = Math.random;

function add(p) { if (parts.length < MAX_PARTS) parts.push(p); }

export const fx = {
  hit(x, y, dmg, color, strong) {
    const n = Math.round(clamp(5 + dmg * 0.7, 6, 18));
    for (let i = 0; i < n; i++) {
      const a = rnd() * TAU, sp = 300 + rnd() * (500 + dmg * 50);
      add({ k: 'spark', x, y, vx: Math.cos(a) * sp, vy: Math.sin(a) * sp, life: 0.18 + rnd() * 0.15, max: 0.33, r: 3 + dmg * 0.2, c: i % 3 ? '#fff6c8' : color });
    }
    add({ k: 'flash', x, y, life: 0.12, max: 0.12, r: 30 + dmg * 3, c: '#ffffff' });
    add({ k: 'ring', x, y, life: 0.25, max: 0.25, r: 20 + dmg * 2, grow: 260 + dmg * 20, c: strong ? '#ffe36b' : '#ffffff', w: strong ? 8 : 5 });
    if (strong) add({ k: 'star', x, y, life: 0.3, max: 0.3, r: 60 + dmg * 3, c: '#fff1a8', rot: rnd() * TAU });
  },
  block(x, y, color) {
    add({ k: 'ring', x, y, life: 0.2, max: 0.2, r: 30, grow: 160, c: color, w: 6 });
    for (let i = 0; i < 6; i++) {
      const a = rnd() * TAU;
      add({ k: 'spark', x, y, vx: Math.cos(a) * 300, vy: Math.sin(a) * 300, life: 0.15, max: 0.15, r: 3, c: '#bfe9ff' });
    }
  },
  dust(x, y, n = 6, s = 1) {
    for (let i = 0; i < n; i++) {
      const dir = i % 2 ? 1 : -1;
      add({ k: 'dust', x: x + dir * rnd() * 20, y: y - 6, vx: dir * (80 + rnd() * 200) * s, vy: -40 - rnd() * 90, life: 0.4 + rnd() * 0.25, max: 0.65, r: (10 + rnd() * 10) * s, c: '#e9dcff' });
    }
  },
  ring(x, y, r, color, grow = 300, life = 0.35, w = 6) { add({ k: 'ring', x, y, life, max: life, r, grow, c: color, w }); },
  puff(x, y, color) { add({ k: 'dust', x, y, vx: (rnd() - 0.5) * 60, vy: (rnd() - 0.5) * 60, life: 0.35, max: 0.35, r: 10 + rnd() * 8, c: color }); },
  quake(x, y, big) {
    add({ k: 'ring', x, y: y - 6, life: 0.35, max: 0.35, r: 20, grow: big ? 520 : 380, c: '#fff1c4', w: 7, flat: true });
    this.dust(x, y, big ? 14 : 8, 1.3);
  },
  ko(x, y, color, ang) {
    beams.push({ x, y, ang, c: color, life: 1.1, max: 1.1 });
    add({ k: 'flash', x, y, life: 0.25, max: 0.25, r: 260, c: '#ffffff' });
    for (let i = 0; i < 30; i++) {
      const a = ang + (rnd() - 0.5) * 1.6, sp = 400 + rnd() * 1100;
      add({ k: 'spark', x, y, vx: Math.cos(a) * sp, vy: Math.sin(a) * sp, life: 0.4 + rnd() * 0.4, max: 0.8, r: 5 + rnd() * 6, c: i % 2 ? color : '#ffffff' });
    }
    add({ k: 'ring', x, y, life: 0.6, max: 0.6, r: 40, grow: 900, c: color, w: 14 });
  },
  sparkle(x, y, color, n = 8) {
    for (let i = 0; i < n; i++) {
      const a = rnd() * TAU, sp = 60 + rnd() * 200;
      add({ k: 'star', x, y, vx: Math.cos(a) * sp, vy: Math.sin(a) * sp - 60, life: 0.5 + rnd() * 0.4, max: 0.9, r: 8 + rnd() * 8, c: color, rot: rnd() * TAU });
    }
  },
  // a pop-up word ("HEAL!", "BONK!") that floats up and fades
  word(x, y, text, color, size = 40) {
    add({ k: 'word', x, y, vx: 0, vy: -140, life: 0.8, max: 0.8, text, c: color, r: size });
  },
  comet(x, y) {
    add({ k: 'flash', x, y, life: 0.25, max: 0.25, r: 200, c: '#ffd27a' });
    add({ k: 'ring', x, y, life: 0.5, max: 0.5, r: 40, grow: 600, c: '#ff9a4a', w: 12 });
    for (let i = 0; i < 24; i++) {
      const a = rnd() * TAU, sp = 300 + rnd() * 700;
      add({ k: 'spark', x, y, vx: Math.cos(a) * sp, vy: Math.sin(a) * sp, life: 0.4 + rnd() * 0.3, max: 0.7, r: 5 + rnd() * 5, c: i % 2 ? '#ffb347' : '#fff3c4' });
    }
  },
};

export function stepParts(dt) {
  for (const p of parts) {
    p.life -= dt;
    if (p.vx !== undefined) {
      p.x += p.vx * dt; p.y += p.vy * dt;
      const drag = p.k === 'spark' ? 4 : 3;
      p.vx *= Math.exp(-drag * dt); p.vy *= Math.exp(-drag * dt);
      if (p.k === 'star') p.vy += 300 * dt;
    }
    if (p.grow) p.r += p.grow * dt;
  }
  for (let i = parts.length - 1; i >= 0; i--) if (parts[i].life <= 0) parts.splice(i, 1);
  for (const b of beams) b.life -= dt;
  for (let i = beams.length - 1; i >= 0; i--) if (beams[i].life <= 0) beams.splice(i, 1);
}

export function drawParts(ctx) {
  for (const p of parts) {
    const a = clamp(p.life / p.max, 0, 1);
    switch (p.k) {
      case 'spark': {
        ctx.strokeStyle = p.c; ctx.globalAlpha = a; ctx.lineWidth = p.r; ctx.lineCap = 'round';
        ctx.beginPath(); ctx.moveTo(p.x, p.y); ctx.lineTo(p.x - p.vx * 0.03, p.y - p.vy * 0.03); ctx.stroke();
        break;
      }
      case 'dust':
        ctx.fillStyle = p.c; ctx.globalAlpha = a * 0.5;
        ctx.beginPath(); ctx.arc(p.x, p.y, p.r * (1.6 - a * 0.6), 0, TAU); ctx.fill();
        break;
      case 'flash':
        ctx.fillStyle = p.c; ctx.globalAlpha = a * 0.7;
        ctx.beginPath(); ctx.arc(p.x, p.y, p.r * (1.2 - a * 0.4), 0, TAU); ctx.fill();
        break;
      case 'ring':
        ctx.strokeStyle = p.c; ctx.globalAlpha = a; ctx.lineWidth = p.w * a + 1;
        ctx.beginPath();
        if (p.flat) ctx.ellipse(p.x, p.y, p.r, p.r * 0.22, 0, 0, TAU);
        else ctx.arc(p.x, p.y, p.r, 0, TAU);
        ctx.stroke();
        break;
      case 'word': {
        const pop = a > 0.85 ? 0.6 + (1 - a) / 0.15 * 0.5 : 1.1 - (0.85 - a) * 0.15;
        ctx.globalAlpha = Math.min(1, a * 2);
        ctx.font = `900 ${p.r * pop}px system-ui, sans-serif`;
        ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
        ctx.lineWidth = 7; ctx.lineJoin = 'round'; ctx.strokeStyle = INK;
        ctx.strokeText(p.text, p.x, p.y);
        ctx.fillStyle = p.c;
        ctx.fillText(p.text, p.x, p.y);
        break;
      }
      case 'star': {
        ctx.fillStyle = p.c; ctx.globalAlpha = a;
        star(ctx, p.x, p.y, p.r * (p.vx === undefined ? 1.3 - a * 0.3 : 1), p.rot + (1 - a) * 2);
        break;
      }
    }
  }
  ctx.globalAlpha = 1;
}

function star(ctx, x, y, r, rot = 0, points = 4) {
  ctx.beginPath();
  for (let i = 0; i < points * 2; i++) {
    const rr = i % 2 ? r * 0.28 : r;
    const a = rot + (i * Math.PI) / points;
    ctx.lineTo(x + Math.cos(a) * rr, y + Math.sin(a) * rr);
  }
  ctx.closePath();
  ctx.fill();
}

export function drawBeams(ctx) {
  for (const b of beams) {
    const a = clamp(b.life / b.max, 0, 1);
    const len = 1400 * (1.15 - a * 0.4);
    const wid = 240 * (0.4 + a * 0.6);
    ctx.save();
    ctx.translate(b.x, b.y);
    ctx.rotate(b.ang);
    const g = ctx.createLinearGradient(0, 0, len, 0);
    g.addColorStop(0, rgba('#ffffff', 0.9 * a));
    g.addColorStop(0.15, rgba(b.c, 0.75 * a));
    g.addColorStop(1, rgba(b.c, 0));
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.moveTo(-20, 0);
    ctx.lineTo(len, -wid);
    ctx.lineTo(len, wid);
    ctx.closePath();
    ctx.fill();
    ctx.fillStyle = rgba('#ffffff', 0.85 * a);
    ctx.beginPath();
    ctx.moveTo(-10, 0);
    ctx.lineTo(len * 0.7, -wid * 0.18);
    ctx.lineTo(len * 0.7, wid * 0.18);
    ctx.closePath();
    ctx.fill();
    ctx.restore();
  }
}

// ---- fighters ---------------------------------------------------------------------------------
const SURFS = surfaces();
function groundBelow(f) {
  let best = null;
  for (const s of SURFS) {
    if (f.x < s.x0 || f.x > s.x1 || s.y < f.y - 2) continue;
    if (!best || s.y < best.y) best = s;
  }
  return best;
}

// limb positions relative to the feet, in facing space (x forward)
function limbPose(f) {
  const m = f.move;
  if (f.state !== 'attack' || !m) return null;
  const b = m.boxes[0];
  const mf = f.mf;
  if (m === MOVES.shot) {
    const c = f.charge / CHARGE_MAX;
    return { kind: 'palm', x: 40, y: -42, orb: 10 + 15 * c, active: mf >= 3 };
  }
  if (!b) return null;
  const pre = clamp(mf / b.f0, 0, 1);
  const on = mf >= b.f0 && mf <= b.f1;
  const after = mf > b.f1 ? clamp((mf - b.f1) / 8, 0, 1) : 0;
  const ext = on ? 1 : mf < b.f0 ? -0.35 * pre : 1 - after;
  const tx = b.dx, ty = b.dy - BODY_H / 2;
  const rest = { x: 26, y: -36 };
  const pos = ext >= 0 ? { x: lerp(rest.x, tx, ext), y: lerp(rest.y, ty, ext) } : { x: rest.x + ext * 30, y: rest.y };
  return { kind: m.limb, ...pos, on, both: !!b.both, r: b.r, charge: f.charge };
}

export function drawFighter(ctx, f, t, opts = {}) {
  const { frame = 0, look = null, showTag = true, tagDamage = false, scale = 1 } = opts;
  let x = f.x, y = f.y;
  if (f.hitlag > 0 && f.state === 'hitstun') x += Math.sin(t * 95) * 6;
  if (f.state === 'attack' && f.charge > 0 && f.move?.chargeAt === f.mf) x += Math.sin(t * 70) * 2.5;
  const blinkOn = f.invuln > 0 && f.state !== 'respawn' && Math.floor(frame / 4) % 2 === 0;

  ctx.save();
  ctx.translate(x, y);
  if (scale !== 1) ctx.scale(scale, scale);

  // ground shadow
  if (f.state !== 'respawn' && !opts.noShadow) {
    const gb = groundBelow(f);
    if (gb) {
      const h = gb.y - f.y;
      const a = clamp(0.45 - h / 900, 0, 0.45);
      if (a > 0.02) {
        ctx.fillStyle = `rgba(10,4,24,${a})`;
        ctx.beginPath(); ctx.ellipse(0, h, 34 * (1 - h / 1600), 9, 0, 0, TAU); ctx.fill();
      }
    }
  }
  // respawn halo
  if (f.state === 'respawn') {
    const pulse = 0.7 + 0.3 * Math.sin(t * 6);
    ctx.fillStyle = `rgba(255,240,190,${0.25 * pulse})`;
    ctx.beginPath(); ctx.ellipse(0, 4, 70, 18, 0, 0, TAU); ctx.fill();
    ctx.strokeStyle = `rgba(255,236,160,${0.9 * pulse})`; ctx.lineWidth = 6;
    ctx.beginPath(); ctx.ellipse(0, 4, 54, 12, 0, 0, TAU); ctx.stroke();
  }
  if (blinkOn) ctx.globalAlpha = 0.45;

  // power-up: a flickering golden aura (it flickers faster as it runs out)
  if (f.powerT > 0) {
    const ending = f.powerT < 90 && Math.floor(f.powerT / 6) % 2 === 0;
    if (!ending) {
      const p = 0.5 + 0.5 * Math.sin(t * 14);
      const g = ctx.createRadialGradient(0, -40, 20, 0, -40, 78 + p * 8);
      g.addColorStop(0, 'rgba(255,230,120,0)');
      g.addColorStop(0.6, 'rgba(255,210,63,0.35)');
      g.addColorStop(1, 'rgba(255,150,40,0)');
      ctx.fillStyle = g;
      ctx.beginPath(); ctx.arc(0, -40, 86, 0, TAU); ctx.fill();
      ctx.fillStyle = '#ffe36b';
      for (let i = 0; i < 3; i++) {
        const a = t * 3 + (i * TAU) / 3;
        star(ctx, Math.cos(a) * 54, -40 + Math.sin(a) * 54, 7, a);
      }
    }
  }

  // squash & stretch
  let sx = 1 + f.squash * 0.24, sy = 1 - f.squash * 0.24;
  if (f.ground && f.state === 'normal' && opts.crouch) { sx *= 1.08; sy *= 0.84; }
  if (f.state === 'squat') { sx *= 1.12; sy *= 0.82; }
  if (f.state === 'shield') { sx *= 1.04; sy *= 0.92; }
  if (f.smashT > 0) {   // stomped flat like a pancake, then springing back
    const k = f.smashT > 24 ? 1 : f.smashT / 24;
    const wob = f.smashT < 24 ? Math.sin(f.smashT * 0.9) * 0.08 * k : 0;
    sx *= 1 + 0.5 * k + wob; sy *= 1 - 0.55 * k - wob;
  }
  const bob = f.ground && f.state === 'normal' ? Math.sin(t * 5 + f.look) * 1.5 : 0;
  const R = 38;
  const cy = -40 * sy + bob;
  const fc = f.facing || 1;
  const col = f.flash > 0 ? '#ffffff' : f.color;

  // spin while tumbling / spinning moves
  let rot = 0;
  if (f.state === 'hitstun' && f.spin > 0) rot = (frame * 0.38) * (f.lvx >= 0 ? 1 : -1);
  else if (f.state === 'attack' && f.move?.limb === 'spin') rot = f.mf * 0.55 * fc;
  else if (f.spin > 0 && f.state !== 'hitstun') rot = (1 - f.spin) * TAU * fc;
  else if (f.state === 'roll') rot = (f.st / 22) * TAU * (f.rollDir || 1);

  ctx.save();
  ctx.translate(0, cy);
  ctx.rotate(rot);

  const pose = limbPose(f);
  // feet
  const footY = -cy - 4;
  const walk = f.ground && Math.abs(f.vx) > 60 && f.state === 'normal' ? Math.sin(t * 16) * 8 : 0;
  ctx.fillStyle = shade(f.color, -0.35);
  ctx.strokeStyle = INK; ctx.lineWidth = 3;
  for (const s of [-1, 1]) {
    let fx = s * 16 + walk * s, fy = footY;
    if (pose && (pose.kind === 'kick' && s === 1)) { fx = pose.x * fc; fy = pose.y - cy; }
    else if (pose && pose.kind === 'sweep') { fx = s * pose.x * (pose.both ? 1 : (s === 1 ? 1 : 0.4)); fy = pose.y - cy; }
    else if (pose && pose.kind === 'stomp') { fx = s * 12; fy = pose.y - cy; }
    else fx *= fc;
    ctx.beginPath(); ctx.ellipse(fx, fy, 13, 8, 0, 0, TAU); ctx.fill(); ctx.stroke();
  }

  // body
  ctx.fillStyle = INK;
  ctx.beginPath(); ctx.ellipse(0, 0, R * sx + 4, R * sy * 1.04 + 4, 0, 0, TAU); ctx.fill();
  ctx.fillStyle = col;
  ctx.beginPath(); ctx.ellipse(0, 0, R * sx, R * sy * 1.04, 0, 0, TAU); ctx.fill();
  ctx.save();
  ctx.beginPath(); ctx.ellipse(0, 0, R * sx, R * sy * 1.04, 0, 0, TAU); ctx.clip();
  ctx.fillStyle = 'rgba(20,6,40,0.28)';
  ctx.beginPath(); ctx.ellipse(10, 26, R * 1.1, R * 0.7, 0, 0, TAU); ctx.fill();
  ctx.fillStyle = 'rgba(255,255,255,0.28)';
  ctx.beginPath(); ctx.ellipse(-14, -20, 13, 8, -0.5, 0, TAU); ctx.fill();
  ctx.restore();

  drawAccessory(ctx, f, R * sy * 1.04, t, fc);
  drawFace(ctx, f, sx, sy, t, frame, fc, look);

  // hands
  ctx.fillStyle = col;
  ctx.strokeStyle = INK; ctx.lineWidth = 3;
  const hand = (hx, hy, r = 11) => { ctx.beginPath(); ctx.arc(hx, hy, r, 0, TAU); ctx.fill(); ctx.stroke(); };
  const swing = f.ground && f.state === 'normal' ? Math.sin(t * 16) * 6 * Math.min(1, Math.abs(f.vx) / 300) : 0;
  if (pose && (pose.kind === 'fist' || pose.kind === 'up' || pose.kind === 'palm')) {
    const hx = pose.x * fc, hy = pose.y - cy;
    if (pose.on) {
      ctx.save();
      ctx.strokeStyle = 'rgba(255,255,255,0.55)'; ctx.lineWidth = 16; ctx.lineCap = 'round';
      ctx.beginPath(); ctx.moveTo(hx * 0.3, hy * 0.3); ctx.lineTo(hx, hy); ctx.stroke();
      ctx.restore();
    }
    hand(hx, hy, pose.on ? 15 : 12);
    hand(-fc * 30, 6 + swing, 10);
    if (pose.kind === 'palm') {
      const orb = pose.orb;
      const g = ctx.createRadialGradient(hx + fc * orb * 0.6, hy, 0, hx + fc * orb * 0.6, hy, orb * 1.8);
      g.addColorStop(0, 'rgba(255,255,255,0.95)');
      g.addColorStop(0.4, rgba(f.color, 0.8));
      g.addColorStop(1, rgba(f.color, 0));
      ctx.fillStyle = g;
      ctx.beginPath(); ctx.arc(hx + fc * orb * 0.6, hy, orb * 1.8, 0, TAU); ctx.fill();
    }
  } else if (pose && pose.kind === 'spin') {
    ctx.strokeStyle = 'rgba(255,255,255,0.45)'; ctx.lineWidth = 10;
    ctx.beginPath(); ctx.arc(0, 0, 58, 0, TAU); ctx.stroke();
    hand(46, 0); hand(-46, 0);
  } else {
    hand(fc * 32, 8 - swing, 10);
    hand(-fc * 30, 6 + swing, 10);
  }
  if (pose && pose.on && (pose.kind === 'kick' || pose.kind === 'sweep' || pose.kind === 'stomp')) {
    ctx.strokeStyle = 'rgba(255,255,255,0.5)'; ctx.lineWidth = 12; ctx.lineCap = 'round';
    ctx.beginPath();
    if (pose.kind === 'stomp') { ctx.moveTo(-20, pose.y - cy - 20); ctx.lineTo(0, pose.y - cy + 14); ctx.lineTo(20, pose.y - cy - 20); }
    else { ctx.arc(0, 20, Math.abs(pose.x) + 8, pose.kind === 'kick' ? (fc > 0 ? -0.6 : Math.PI - 0.6) : 0.2, pose.kind === 'kick' ? (fc > 0 ? 0.6 : Math.PI + 0.6) : Math.PI - 0.2); }
    ctx.stroke();
  }
  // charging glow
  if (f.state === 'attack' && f.charge > 0 && f.move?.chargeAt === f.mf) {
    const c = f.charge / CHARGE_MAX;
    ctx.strokeStyle = rgba('#fff3b0', 0.4 + 0.4 * Math.sin(t * 30));
    ctx.lineWidth = 4 + c * 6;
    ctx.beginPath(); ctx.arc(0, 0, R + 12 + c * 14, 0, TAU); ctx.stroke();
  }
  ctx.restore();   // body rotation

  // shield bubble
  if (f.state === 'shield') {
    const r = 30 + 34 * clamp(f.shield / 100, 0, 1);
    const perfect = f.st <= 10;   // the perfect-shield window glows white
    ctx.fillStyle = rgba(perfect ? '#ffffff' : f.color, perfect ? 0.38 : 0.28);
    ctx.strokeStyle = perfect ? '#ffffff' : 'rgba(255,255,255,0.75)'; ctx.lineWidth = perfect ? 7 : 4;
    ctx.beginPath(); ctx.arc(0, -40, r * (perfect && f.st < 3 ? 1.12 : 1), 0, TAU); ctx.fill(); ctx.stroke();
    ctx.fillStyle = 'rgba(255,255,255,0.35)';
    ctx.beginPath(); ctx.ellipse(-r * 0.35, -40 - r * 0.45, r * 0.25, r * 0.12, -0.6, 0, TAU); ctx.fill();
  }
  // a bomb held overhead
  if (f.held) drawItem(ctx, f.held, 0, -104 + Math.sin(t * 8) * 2, t);
  // dizzy stars
  if (f.smashT > 0) {
    ctx.fillStyle = '#ffe66b';
    const top = -40 * 2 * (1 - 0.55 * Math.min(1, f.smashT / 24)) - 18;
    for (let i = 0; i < 3; i++) {
      const a = t * 9 + (i * TAU) / 3;
      star(ctx, Math.cos(a) * 40, top + Math.sin(a) * 8, 9, a);
    }
  }
  if (f.state === 'stunned') {
    ctx.fillStyle = '#ffe66b';
    for (let i = 0; i < 3; i++) {
      const a = t * 5 + (i * TAU) / 3;
      star(ctx, Math.cos(a) * 36, -96 + Math.sin(a) * 9, 9, a);
    }
  }
  ctx.globalAlpha = 1;

  // name tag
  if (showTag) {
    const ty = -112 - (f.look === 0 || f.look === 2 ? 14 : 0);
    ctx.font = '700 22px system-ui, sans-serif';
    ctx.textAlign = 'center'; ctx.textBaseline = 'alphabetic';
    const label = f.tag ?? f.name;
    ctx.lineWidth = 5; ctx.strokeStyle = 'rgba(10,4,24,0.85)'; ctx.lineJoin = 'round';
    ctx.strokeText(label, 0, ty);
    ctx.fillStyle = f.color;
    ctx.fillText(label, 0, ty);
    ctx.fillStyle = f.color;
    ctx.beginPath(); ctx.moveTo(-7, ty + 6); ctx.lineTo(7, ty + 6); ctx.lineTo(0, ty + 14); ctx.closePath(); ctx.fill();
    if (tagDamage) {
      ctx.font = '900 22px system-ui, sans-serif';
      ctx.strokeText(`${Math.floor(f.damage)}%`, 0, ty - 24);
      ctx.fillStyle = damageColor(f.damage);
      ctx.fillText(`${Math.floor(f.damage)}%`, 0, ty - 24);
    }
  }
  ctx.restore();
}

function drawFace(ctx, f, sx, sy, t, frame, fc, look) {
  const ex = fc * 9;
  const eyeY = -8 * sy;
  const hurt = f.hurtT > 0 && (f.state === 'hitstun' || f.state === 'land');
  const dizzy = f.state === 'stunned' || (f.state === 'hitstun' && f.spin > 0);
  const attacking = f.state === 'attack';
  const charging = attacking && f.charge > 0 && f.move?.chargeAt === f.mf;
  const blink = ((frame + f.look * 97) % 230) < 7;
  ctx.lineCap = 'round';
  if (dizzy) {
    ctx.strokeStyle = INK; ctx.lineWidth = 3.5;
    for (const s of [-1, 1]) {
      const cx = ex + s * 12;
      ctx.beginPath();
      for (let a = 0; a < 10; a += 0.5) ctx.lineTo(cx + Math.cos(a + t * 8) * a * 0.75, eyeY + Math.sin(a + t * 8) * a * 0.75);
      ctx.stroke();
    }
  } else if (hurt) {
    ctx.strokeStyle = INK; ctx.lineWidth = 4;
    for (const s of [-1, 1]) {
      const cx = ex + s * 12;
      ctx.beginPath(); ctx.moveTo(cx - 6 * s, eyeY - 6); ctx.lineTo(cx + 5 * s, eyeY); ctx.lineTo(cx - 6 * s, eyeY + 6); ctx.stroke();
    }
  } else {
    let px = fc * 3, py = 1;
    if (look) {
      const dx = look.x - f.x, dy = look.y - (f.y - 48);
      const m = Math.hypot(dx, dy) || 1;
      px = (dx / m) * 3.5; py = (dy / m) * 3;
    }
    for (const s of [-1, 1]) {
      const cx = ex + s * 12;
      const ry = blink ? 1.5 : charging ? 5 : 10;
      ctx.fillStyle = '#fff';
      ctx.beginPath(); ctx.ellipse(cx, eyeY, 7.5, ry, 0, 0, TAU); ctx.fill();
      if (!blink) {
        ctx.fillStyle = INK;
        ctx.beginPath(); ctx.arc(cx + px, eyeY + py, charging ? 3 : 4.5, 0, TAU); ctx.fill();
        ctx.fillStyle = '#fff';
        ctx.beginPath(); ctx.arc(cx + px - 1.5, eyeY + py - 2, 1.4, 0, TAU); ctx.fill();
      }
    }
    if (attacking || f.state === 'shield') {
      ctx.strokeStyle = INK; ctx.lineWidth = 4;
      for (const s of [-1, 1]) {
        const cx = ex + s * 12;
        ctx.beginPath(); ctx.moveTo(cx - 8, eyeY - 14 + (s === fc ? 4 : -2) * 0 + (s * fc > 0 ? 3 : -1)); ctx.lineTo(cx + 8, eyeY - 14 + (s * fc > 0 ? -1 : 3)); ctx.stroke();
      }
    }
  }
  // mouth
  const my = 14 * sy;
  ctx.strokeStyle = INK; ctx.fillStyle = INK; ctx.lineWidth = 3.5;
  if (hurt || dizzy) {
    ctx.beginPath(); ctx.ellipse(ex, my, 6, 8, 0, 0, TAU); ctx.fill();
  } else if (attacking) {
    ctx.beginPath(); ctx.moveTo(ex - 10, my - 2); ctx.lineTo(ex + 10, my - 2); ctx.arc(ex, my - 2, 10, 0, Math.PI); ctx.closePath(); ctx.fill();
    ctx.fillStyle = '#fff';
    ctx.fillRect(ex - 7, my - 2, 14, 3.5);
  } else {
    ctx.beginPath(); ctx.arc(ex, my - 5, 8, 0.25, Math.PI - 0.25); ctx.stroke();
  }
}

function drawAccessory(ctx, f, ry, t, fc) {
  const top = -ry;
  const dark = shade(f.color, -0.4);
  ctx.strokeStyle = INK; ctx.lineWidth = 3; ctx.lineJoin = 'round';
  switch (f.look % 6) {
    case 0: { // sprout
      ctx.strokeStyle = '#2f9e5a'; ctx.lineWidth = 4;
      ctx.beginPath(); ctx.moveTo(0, top + 2); ctx.quadraticCurveTo(-fc * 4, top - 14, 0, top - 22); ctx.stroke();
      ctx.fillStyle = '#7cf29a'; ctx.strokeStyle = INK; ctx.lineWidth = 2.5;
      for (const s of [-1, 1]) {
        ctx.beginPath(); ctx.ellipse(s * 11, top - 22, 11, 5.5, s * 0.5 + Math.sin(t * 3) * 0.1, 0, TAU); ctx.fill(); ctx.stroke();
      }
      break;
    }
    case 1: // horns
      ctx.fillStyle = '#ffe9c7';
      for (const s of [-1, 1]) {
        ctx.beginPath(); ctx.moveTo(s * 14, top + 8); ctx.quadraticCurveTo(s * 30, top - 4, s * 26, top - 18); ctx.lineTo(s * 24, top + 10); ctx.closePath(); ctx.fill(); ctx.stroke();
      }
      break;
    case 2: { // antenna
      ctx.strokeStyle = INK; ctx.lineWidth = 3.5;
      const wob = Math.sin(t * 6) * 4;
      ctx.beginPath(); ctx.moveTo(0, top + 2); ctx.quadraticCurveTo(wob, top - 14, wob * 1.5, top - 26); ctx.stroke();
      ctx.fillStyle = shade(f.color, 0.55);
      ctx.beginPath(); ctx.arc(wob * 1.5, top - 28, 7, 0, TAU); ctx.fill(); ctx.stroke();
      break;
    }
    case 3: // crest
      ctx.fillStyle = dark;
      ctx.beginPath();
      ctx.moveTo(-fc * 18, top + 8);
      ctx.lineTo(-fc * 14, top - 12); ctx.lineTo(-fc * 4, top + 2);
      ctx.lineTo(fc * 2, top - 18); ctx.lineTo(fc * 8, top + 1);
      ctx.lineTo(fc * 16, top - 10); ctx.lineTo(fc * 18, top + 8);
      ctx.closePath(); ctx.fill(); ctx.stroke();
      break;
    case 4: // round ears
      for (const s of [-1, 1]) {
        ctx.fillStyle = f.color;
        ctx.beginPath(); ctx.arc(s * 24, top + 8, 11, 0, TAU); ctx.fill(); ctx.stroke();
        ctx.fillStyle = 'rgba(255,170,200,0.9)';
        ctx.beginPath(); ctx.arc(s * 24, top + 8, 5.5, 0, TAU); ctx.fill();
      }
      break;
    case 5: { // headband with tails
      ctx.fillStyle = '#ffffff';
      ctx.beginPath(); ctx.ellipse(0, top + 15, 37, 7, 0, Math.PI, TAU); ctx.lineTo(37, top + 21); ctx.ellipse(0, top + 21, 37, 7, 0, 0, Math.PI, true); ctx.closePath();
      ctx.fill(); ctx.stroke();
      const wave = Math.sin(t * 9) * 5;
      ctx.beginPath();
      ctx.moveTo(-fc * 30, top + 16);
      ctx.quadraticCurveTo(-fc * 48, top + 6 + wave, -fc * 62, top + 14 - wave);
      ctx.lineTo(-fc * 58, top + 22 - wave);
      ctx.quadraticCurveTo(-fc * 46, top + 16 + wave, -fc * 30, top + 22);
      ctx.closePath(); ctx.fill(); ctx.stroke();
      ctx.fillStyle = '#ff4d6d';
      ctx.beginPath(); ctx.arc(fc * 4, top + 16, 3.5, 0, TAU); ctx.fill();
      break;
    }
  }
}

// ---- shots & comets ---------------------------------------------------------------------------
export function drawShots(ctx, G, t) {
  for (const s of G.shots) {
    if (s.pellet) {   // a small bright bolt with a streak
      ctx.strokeStyle = rgba(s.owner.color, 0.6); ctx.lineWidth = 8; ctx.lineCap = 'round';
      ctx.beginPath(); ctx.moveTo(s.x, s.y); ctx.lineTo(s.x - Math.sign(s.vx) * 34, s.y); ctx.stroke();
      ctx.fillStyle = '#ffffff';
      ctx.beginPath(); ctx.arc(s.x, s.y, s.r * 0.8, 0, TAU); ctx.fill();
      ctx.strokeStyle = s.owner.color; ctx.lineWidth = 3;
      ctx.beginPath(); ctx.arc(s.x, s.y, s.r, 0, TAU); ctx.stroke();
      continue;
    }
    const g = ctx.createRadialGradient(s.x, s.y, 0, s.x, s.y, s.r * 2.2);
    g.addColorStop(0, 'rgba(255,255,255,1)');
    g.addColorStop(0.35, rgba(s.owner.color, 0.95));
    g.addColorStop(1, rgba(s.owner.color, 0));
    ctx.fillStyle = g;
    ctx.beginPath(); ctx.arc(s.x, s.y, s.r * 2.2, 0, TAU); ctx.fill();
    ctx.fillStyle = rgba(s.owner.color, 0.35);
    for (let i = 1; i <= 3; i++) {
      ctx.beginPath(); ctx.arc(s.x - Math.sign(s.vx) * i * s.r * 0.9, s.y + Math.sin(t * 20 + i) * 3, s.r * (1 - i * 0.22), 0, TAU); ctx.fill();
    }
  }
}

// Items: a heart (heal), a gold star (power) and a fizzing bomb, in the fighters' ink style.
function drawItem(ctx, it, x, y, t) {
  const r = ITEM_R;
  ctx.save();
  ctx.translate(x, y);
  ctx.lineWidth = 4; ctx.strokeStyle = INK; ctx.lineJoin = 'round';
  if (it.kind === 'heal') {
    const k = 1 + Math.sin(t * 6) * 0.06;
    ctx.scale(k, k);
    ctx.beginPath();
    ctx.moveTo(0, r * 0.85);
    ctx.bezierCurveTo(-r * 1.5, -r * 0.1, -r * 0.7, -r * 1.2, 0, -r * 0.45);
    ctx.bezierCurveTo(r * 0.7, -r * 1.2, r * 1.5, -r * 0.1, 0, r * 0.85);
    ctx.closePath();
    ctx.fillStyle = '#ff5f8f'; ctx.fill(); ctx.stroke();
    ctx.fillStyle = 'rgba(255,255,255,0.55)';
    ctx.beginPath(); ctx.ellipse(-r * 0.45, -r * 0.35, r * 0.2, r * 0.12, -0.6, 0, TAU); ctx.fill();
    ctx.fillStyle = '#fff';
    ctx.fillRect(-3, -r * 0.2, 6, r * 0.6); ctx.fillRect(-r * 0.3, 0, r * 0.6, 6);
  } else if (it.kind === 'power') {
    ctx.rotate(Math.sin(t * 3) * 0.25);
    const g = ctx.createRadialGradient(0, 0, 0, 0, 0, r * 1.8);
    g.addColorStop(0, 'rgba(255,240,150,0.6)'); g.addColorStop(1, 'rgba(255,200,60,0)');
    ctx.fillStyle = g;
    ctx.beginPath(); ctx.arc(0, 0, r * 1.8, 0, TAU); ctx.fill();
    ctx.beginPath();
    for (let i = 0; i < 10; i++) {
      const rr = i % 2 ? r * 0.48 : r * 1.1, a = -Math.PI / 2 + (i * Math.PI) / 5;
      ctx.lineTo(Math.cos(a) * rr, Math.sin(a) * rr);
    }
    ctx.closePath();
    ctx.fillStyle = '#ffd23f'; ctx.fill(); ctx.stroke();
    ctx.fillStyle = INK;
    for (const s of [-1, 1]) { ctx.beginPath(); ctx.ellipse(s * 6, -2, 2.5, 4.5, 0, 0, TAU); ctx.fill(); }
  } else {
    ctx.fillStyle = '#3a3150';
    ctx.beginPath(); ctx.arc(0, 2, r * 0.95, 0, TAU); ctx.fill(); ctx.stroke();
    ctx.fillStyle = 'rgba(255,255,255,0.3)';
    ctx.beginPath(); ctx.ellipse(-r * 0.35, -r * 0.3, r * 0.25, r * 0.15, -0.6, 0, TAU); ctx.fill();
    ctx.fillStyle = '#8a7fa8';
    ctx.fillRect(-7, -r - 4, 14, 9); ctx.strokeRect(-7, -r - 4, 14, 9);
    ctx.strokeStyle = '#c9b98a'; ctx.lineWidth = 3;
    ctx.beginPath(); ctx.moveTo(0, -r - 4); ctx.quadraticCurveTo(8, -r - 16, 14, -r - 14); ctx.stroke();
    const sp = 0.6 + 0.4 * Math.sin(t * 40);
    ctx.fillStyle = '#ffe36b';
    star(ctx, 14, -r - 14, 7 * sp + 3, t * 10);
  }
  ctx.restore();
}

export function drawItems(ctx, G, t) {
  for (const it of G.items) {
    if (it.ground && it.life < 120 && Math.floor(it.life / 6) % 2 === 0) continue;   // blinks before vanishing
    // falling: a little parachute of streaks so it reads as "incoming"
    if (!it.ground && !it.thrown) {
      ctx.strokeStyle = 'rgba(255,255,255,0.35)'; ctx.lineWidth = 3;
      for (const s of [-1, 0, 1]) { ctx.beginPath(); ctx.moveTo(it.x + s * 12, it.y - ITEM_R * 2 - 10); ctx.lineTo(it.x + s * 12, it.y - ITEM_R * 2 - 50); ctx.stroke(); }
    }
    const bob = it.ground ? Math.sin(t * 4 + it.x) * 3 - 4 : 0;
    ctx.save();
    if (it.thrown) { ctx.translate(it.x, it.y); ctx.rotate(it.t * 0.3 * Math.sign(it.vx || 1)); ctx.translate(-it.x, -it.y); }
    drawItem(ctx, it, it.x, it.y - ITEM_R + bob, t);
    ctx.restore();
  }
}

export function drawComets(ctx, G, t) {
  for (const c of G.comets) {
    if (c.warn > 0) {
      const a = 0.35 + 0.35 * Math.sin(t * 20);
      ctx.fillStyle = `rgba(255,80,60,${a * 0.25})`;
      ctx.fillRect(c.x - 50, 0, 100, WORLD_H);
      ctx.strokeStyle = `rgba(255,120,80,${a + 0.2})`; ctx.lineWidth = 5;
      ctx.setLineDash([18, 14]);
      ctx.beginPath(); ctx.moveTo(c.x, 0); ctx.lineTo(c.x, WORLD_H); ctx.stroke();
      ctx.setLineDash([]);
      ctx.fillStyle = '#ff6a4a';
      ctx.font = '900 64px system-ui, sans-serif'; ctx.textAlign = 'center';
      ctx.fillText('!', c.x, 90);
      continue;
    }
    const g = ctx.createLinearGradient(c.x, c.y - 260, c.x, c.y);
    g.addColorStop(0, 'rgba(255,140,60,0)');
    g.addColorStop(1, 'rgba(255,200,110,0.85)');
    ctx.fillStyle = g;
    ctx.beginPath(); ctx.moveTo(c.x - 34, c.y); ctx.lineTo(c.x, c.y - 280); ctx.lineTo(c.x + 34, c.y); ctx.closePath(); ctx.fill();
    ctx.fillStyle = '#5a3a3a'; ctx.strokeStyle = '#ffcf7a'; ctx.lineWidth = 5;
    ctx.beginPath(); ctx.arc(c.x, c.y, 34, 0, TAU); ctx.fill(); ctx.stroke();
  }
}

// ---- HUD (screen space) ---------------------------------------------------------------------
export function drawFace2D(ctx, x, y, r, f, grey = false) {
  ctx.fillStyle = INK;
  ctx.beginPath(); ctx.arc(x, y, r + 2.5, 0, TAU); ctx.fill();
  ctx.fillStyle = grey ? '#555066' : f.color;
  ctx.beginPath(); ctx.arc(x, y, r, 0, TAU); ctx.fill();
  ctx.fillStyle = '#fff';
  for (const s of [-1, 1]) { ctx.beginPath(); ctx.ellipse(x + s * r * 0.32, y - r * 0.15, r * 0.18, r * 0.25, 0, 0, TAU); ctx.fill(); }
  ctx.fillStyle = INK;
  for (const s of [-1, 1]) { ctx.beginPath(); ctx.arc(x + s * r * 0.32 + r * 0.05, y - r * 0.12, r * 0.1, 0, TAU); ctx.fill(); }
}

export function drawHud(ctx, W, H, hud) {
  const u = Math.min(W / 1920, H / 1080);
  const fs = hud.fighters;
  const clockW = 150 * u, gap = 12 * u;
  const x0 = 24 * u, y0 = 18 * u, h = 84 * u;
  const maxRight = W * 0.76;
  let cw = 210 * u;
  if (x0 + clockW + gap + fs.length * (cw + gap) > maxRight) cw = Math.max(120 * u, (maxRight - x0 - clockW - gap) / fs.length - gap);

  // clock
  if (hud.clock !== null) {
    const sudden = hud.sudden;
    ctx.fillStyle = sudden ? 'rgba(90,10,20,0.8)' : 'rgba(12,8,28,0.72)';
    roundRect(ctx, x0, y0, clockW, h, 16 * u); ctx.fill();
    ctx.strokeStyle = sudden ? '#ff5a5a' : 'rgba(255,255,255,0.18)'; ctx.lineWidth = 3 * u; ctx.stroke();
    ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    ctx.fillStyle = sudden ? '#ffb0b0' : '#bfb6e8';
    ctx.font = `800 ${14 * u}px system-ui, sans-serif`;
    ctx.fillText(sudden ? 'SUDDEN DEATH' : 'TIME', x0 + clockW / 2, y0 + 20 * u);
    const s = Math.max(0, Math.ceil(hud.clock));
    ctx.fillStyle = s <= 10 ? '#ff7a6a' : '#ffffff';
    ctx.font = `900 ${38 * u}px system-ui, sans-serif`;
    ctx.fillText(`${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`, x0 + clockW / 2, y0 + 54 * u);
  }

  // fighter cards
  fs.forEach((f, i) => {
    const x = x0 + clockW + gap + i * (cw + gap), y = y0;
    const out = f.state === 'out';
    ctx.globalAlpha = out ? 0.5 : 1;
    ctx.fillStyle = 'rgba(12,8,28,0.74)';
    roundRect(ctx, x, y, cw, h, 16 * u); ctx.fill();
    ctx.strokeStyle = f.color; ctx.lineWidth = 3.5 * u; ctx.stroke();
    ctx.fillStyle = f.color;
    roundRect(ctx, x, y, 8 * u, h, 4 * u); ctx.fill();
    const fr = 20 * u;
    drawFace2D(ctx, x + 18 * u + fr, y + h / 2 - 8 * u, fr, f, out);
    // stocks under the face
    const stocks = hud.infinite ? 0 : Math.max(0, f.stocks);
    for (let k = 0; k < hud.maxStocks; k++) {
      const sx = x + 18 * u + fr + (k - (hud.maxStocks - 1) / 2) * 13 * u, sy = y + h - 13 * u;
      ctx.beginPath(); ctx.arc(sx, sy, 5 * u, 0, TAU);
      if (k < stocks) { ctx.fillStyle = f.color; ctx.fill(); }
      ctx.strokeStyle = 'rgba(255,255,255,0.6)'; ctx.lineWidth = 1.5 * u; ctx.stroke();
    }
    // name
    ctx.textAlign = 'left'; ctx.textBaseline = 'middle';
    ctx.fillStyle = '#ffffff';
    ctx.font = `700 ${16 * u}px system-ui, sans-serif`;
    const nameX = x + 26 * u + fr * 2;
    const name = fitText(ctx, f.tag ?? f.name, cw - (nameX - x) - 10 * u);
    ctx.fillText(name, nameX, y + 21 * u);
    if (f.cpu) {
      ctx.fillStyle = '#9d94c8';
      ctx.font = `800 ${12 * u}px system-ui, sans-serif`;
      ctx.fillText('CPU', nameX, y + 40 * u);
    }
    // damage
    ctx.textAlign = 'right';
    if (out) {
      ctx.fillStyle = '#c9c2e6';
      ctx.font = `900 ${26 * u}px system-ui, sans-serif`;
      ctx.fillText(f.place ? ordinal(f.place) : 'OUT', x + cw - 12 * u, y + 56 * u);
    } else if (f.state === 'ko') {
      ctx.fillStyle = '#ffffff';
      ctx.font = `900 ${30 * u}px system-ui, sans-serif`;
      ctx.fillText('KO!', x + cw - 12 * u, y + 56 * u);
    } else {
      const shake = f.hurtT > 18 ? (Math.random() - 0.5) * 6 * u : 0;
      const d = Math.floor(f.damage);
      ctx.font = `900 ${40 * u}px system-ui, sans-serif`;
      const pctW = 18 * u;
      ctx.lineWidth = 5 * u; ctx.strokeStyle = INK; ctx.lineJoin = 'round';
      ctx.strokeText(String(d), x + cw - 12 * u - pctW + shake, y + 56 * u + shake);
      ctx.fillStyle = damageColor(d);
      ctx.fillText(String(d), x + cw - 12 * u - pctW + shake, y + 56 * u + shake);
      ctx.font = `900 ${20 * u}px system-ui, sans-serif`;
      ctx.fillText('%', x + cw - 10 * u, y + 62 * u);
    }
    ctx.globalAlpha = 1;
  });
}

function fitText(ctx, s, w) {
  if (ctx.measureText(s).width <= w) return s;
  let t = s;
  while (t.length > 1 && ctx.measureText(t + '…').width > w) t = t.slice(0, -1);
  return t + '…';
}

export const ordinal = n => { const s = ['th', 'st', 'nd', 'rd'], v = n % 100; return n + (s[(v - 20) % 10] || s[v] || s[0]); };

// Bubbles at the screen edge for fighters flying out of view.
export function drawOffscreen(ctx, W, H, cam, G, t) {
  const u = Math.min(W / 1920, H / 1080);
  for (const f of G.fighters) {
    if (f.state === 'out' || f.state === 'ko') continue;
    const sx = cam.ox + f.x * cam.s, sy = cam.oy + (f.y - BODY_H / 2) * cam.s;
    if (sx > 0 && sx < W && sy > 0 && sy < H) continue;
    const m = 44 * u;
    const bx = clamp(sx, m, W - m), by = clamp(sy, m + 100 * u, H - m);
    const ang = Math.atan2(sy - by, sx - bx);
    ctx.fillStyle = 'rgba(12,8,28,0.8)';
    ctx.beginPath(); ctx.arc(bx, by, 30 * u, 0, TAU); ctx.fill();
    ctx.fillStyle = f.color;
    ctx.beginPath();
    ctx.moveTo(bx + Math.cos(ang) * 44 * u, by + Math.sin(ang) * 44 * u);
    ctx.lineTo(bx + Math.cos(ang + 0.5) * 30 * u, by + Math.sin(ang + 0.5) * 30 * u);
    ctx.lineTo(bx + Math.cos(ang - 0.5) * 30 * u, by + Math.sin(ang - 0.5) * 30 * u);
    ctx.closePath(); ctx.fill();
    drawFace2D(ctx, bx, by, 20 * u, f);
  }
}

export function bigText(ctx, text, x, y, size, { fill = '#fff', stroke = INK, alpha = 1, scale = 1, grad = null } = {}) {
  ctx.save();
  ctx.globalAlpha = alpha;
  ctx.translate(x, y);
  ctx.scale(scale, scale);
  ctx.font = `900 ${size}px system-ui, sans-serif`;
  ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
  ctx.lineJoin = 'round';
  ctx.lineWidth = size * 0.16; ctx.strokeStyle = stroke;
  ctx.strokeText(text, 0, 0);
  if (grad) {
    const g = ctx.createLinearGradient(0, -size / 2, 0, size / 2);
    grad.forEach((c, i) => g.addColorStop(i / (grad.length - 1), c));
    ctx.fillStyle = g;
  } else ctx.fillStyle = fill;
  ctx.fillText(text, 0, 0);
  ctx.restore();
}

export const STAGE_HALO_Y = HALO_Y;
export { roundRect, star, rgba };
