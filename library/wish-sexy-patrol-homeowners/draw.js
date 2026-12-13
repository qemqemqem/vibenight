// Everything you see: deep space, the floating lawn, glitter vs. mowed stripes, raypunk babes,
// suburban dads, bubbles, citations, and a lot of particles. World coordinates are 1920 × 1080.
import {
  W, H, CELL, COLS, LAWN, OBST, BASES, TEAMS, PATROL, HOME, TAU, BLOW_RANGE, BLOW_ARC, points,
} from './sim.js';

const FONT = '"Arial Black", "Helvetica Neue", Arial, sans-serif';
const SKIN = ['#f6d2b8', '#e2a984', '#c48a5f', '#93623f', '#6b4430', '#f0c4a0'];
const HAIR = ['#ff4fd2', '#45e0ff', '#ffd23f', '#b98cff', '#7dffb0', '#ff7a4a', '#ffffff', '#ff3b6b'];
const LIP = '#ff2f6d';
const rnd = (a, b) => a + Math.random() * (b - a);
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const ease = t => 1 - Math.pow(1 - clamp(t, 0, 1), 3);
const back = t => { t = clamp(t, 0, 1); const c = 1.9; return 1 + (c + 1) * Math.pow(t - 1, 3) + c * Math.pow(t - 1, 2); };

let c, g;                       // the vn.canvas and its context
let terr, tg, pats = {};        // territory canvas (world-sized), its context, the paint patterns
let island = null;              // cached rock underside
let bg = null, bgKey = '';      // cached space backdrop at screen resolution
let lawnPath, dirtPath;
let mainPats = null;
const parts = [];               // particles
const texts = [];               // floating words
const beams = [];               // spawn beams
let shake = 0;
const debris = [];
let shooting = null;
let shownP = [0, 0];            // smoothed bar values

// ---- small drawing helpers -----------------------------------------------------------------
function rr(x, y, w, h, r) { g.beginPath(); g.roundRect(x, y, w, h, r); }
function circle(x, y, r) { g.beginPath(); g.arc(x, y, r, 0, TAU); }
function heartPath(ctx, x, y, s) {
  ctx.beginPath();
  ctx.moveTo(x, y + s * 0.9);
  ctx.bezierCurveTo(x - s * 1.4, y - s * 0.1, x - s * 0.6, y - s * 1.1, x, y - s * 0.35);
  ctx.bezierCurveTo(x + s * 0.6, y - s * 1.1, x + s * 1.4, y - s * 0.1, x, y + s * 0.9);
  ctx.closePath();
}
function star4(ctx, x, y, r) {
  ctx.beginPath();
  ctx.moveTo(x, y - r); ctx.quadraticCurveTo(x, y, x + r, y); ctx.quadraticCurveTo(x, y, x, y + r);
  ctx.quadraticCurveTo(x, y, x - r, y); ctx.quadraticCurveTo(x, y, x, y - r); ctx.closePath();
}
function text(str, x, y, { size = 24, color = '#fff', stroke = 'rgba(20,6,40,0.9)', lw = 0, align = 'center', italic = false, base = 'middle', font = FONT } = {}) {
  g.font = `${italic ? 'italic ' : ''}900 ${size}px ${font}`;
  g.textAlign = align; g.textBaseline = base;
  if (stroke) { g.lineJoin = 'round'; g.lineWidth = lw || Math.max(3, size * 0.18); g.strokeStyle = stroke; g.strokeText(str, x, y); }
  g.fillStyle = color; g.fillText(str, x, y);
}
function squircle(dx = 0, dy = 0, sx = 1, sy = 1) {
  const p = new Path2D();
  for (let i = 0; i <= 180; i++) {
    const a = i / 180 * TAU, co = Math.cos(a), si = Math.sin(a);
    const x = LAWN.cx + dx + LAWN.rx * sx * Math.sign(co) * Math.sqrt(Math.abs(co));
    const y = LAWN.cy + dy + LAWN.ry * sy * Math.sign(si) * Math.sqrt(Math.abs(si));
    if (i) p.lineTo(x, y); else p.moveTo(x, y);
  }
  p.closePath();
  return p;
}
const edgeY = (x, top = true) => {
  const k = Math.pow(Math.max(0, 1 - Math.pow(Math.abs(x - LAWN.cx) / LAWN.rx, 4)), 0.25);
  return LAWN.cy + (top ? -1 : 1) * LAWN.ry * k;
};
function luminance(hex) {
  const n = parseInt(hex.slice(1), 16);
  return (0.299 * (n >> 16) + 0.587 * ((n >> 8) & 255) + 0.114 * (n & 255)) / 255;
}

// ---- textures ------------------------------------------------------------------------------
function tex(size, fn) {
  const cv = document.createElement('canvas');
  cv.width = cv.height = size;
  const x = cv.getContext('2d');
  fn(x, size);
  return cv;
}
// draw something at (x, y) and at its wrapped copies, so the texture tiles seamlessly
function wrapDraw(s, x, y, fn) { for (const ox of [0, -s, s]) for (const oy of [0, -s, s]) fn(x + ox, y + oy); }

function makeTextures() {
  const dry = tex(192, (x, s) => {
    x.fillStyle = '#b39a55'; x.fillRect(0, 0, s, s);
    for (let i = 0; i < 26; i++) {
      const px = rnd(0, s), py = rnd(0, s), r = rnd(8, 26);
      x.fillStyle = Math.random() < 0.5 ? 'rgba(140,112,58,0.5)' : 'rgba(206,182,110,0.45)';
      wrapDraw(s, px, py, (a, b) => { x.beginPath(); x.ellipse(a, b, r, r * 0.7, 0, 0, TAU); x.fill(); });
    }
    x.lineCap = 'round';
    for (let i = 0; i < 520; i++) {
      const px = rnd(0, s), py = rnd(0, s), l = rnd(3, 8), an = -Math.PI / 2 + rnd(-0.6, 0.6);
      x.strokeStyle = ['#8d7638', '#cdb46e', '#7f8a3e', '#a58c4a', '#93a048'][i % 5];
      x.lineWidth = rnd(1, 2);
      wrapDraw(s, px, py, (a, b) => { x.beginPath(); x.moveTo(a, b); x.lineTo(a + Math.cos(an) * l, b + Math.sin(an) * l); x.stroke(); });
    }
    for (let i = 0; i < 10; i++) {
      const px = rnd(0, s), py = rnd(0, s);
      wrapDraw(s, px, py, (a, b) => {
        x.fillStyle = '#ffd83a'; x.beginPath(); x.arc(a, b, 3, 0, TAU); x.fill();
        x.fillStyle = '#e89a1c'; x.beginPath(); x.arc(a, b, 1.2, 0, TAU); x.fill();
      });
    }
  });
  const mowed = tex(120, (x, s) => {
    x.fillStyle = '#56d04a'; x.fillRect(0, 0, s / 2, s);
    x.fillStyle = '#3cad3e'; x.fillRect(s / 2, 0, s / 2, s);
    x.lineCap = 'round';
    for (let i = 0; i < 380; i++) {
      const px = rnd(0, s), py = rnd(0, s), dark = px > s / 2;
      x.strokeStyle = dark ? (i % 2 ? '#35a038' : '#44b845') : (i % 2 ? '#66dc58' : '#4cc443');
      x.lineWidth = 1.4;
      wrapDraw(s, px, py, (a, b) => { x.beginPath(); x.moveTo(a, b); x.lineTo(a + rnd(-1, 1), b - rnd(3, 6)); x.stroke(); });
    }
  });
  const glitter = tex(128, (x, s) => {
    x.fillStyle = '#d23ccf'; x.fillRect(0, 0, s, s);
    for (let i = 0; i < 34; i++) {
      const px = rnd(0, s), py = rnd(0, s), r = rnd(6, 20);
      x.fillStyle = ['rgba(255,95,216,0.6)', 'rgba(170,60,240,0.55)', 'rgba(255,140,232,0.5)', 'rgba(140,40,220,0.45)'][i % 4];
      wrapDraw(s, px, py, (a, b) => { x.beginPath(); x.arc(a, b, r, 0, TAU); x.fill(); });
    }
    for (let i = 0; i < 170; i++) {
      const px = rnd(0, s), py = rnd(0, s), z = rnd(1, 2.6);
      x.fillStyle = ['#ffffff', '#fff2a8', '#8ff7ff', '#ffd1f7', '#ffe14d'][i % 5];
      wrapDraw(s, px, py, (a, b) => x.fillRect(a, b, z, z));
    }
    for (let i = 0; i < 5; i++) {
      const px = rnd(0, s), py = rnd(0, s);
      x.fillStyle = 'rgba(255,255,255,0.9)';
      wrapDraw(s, px, py, (a, b) => { star4(x, a, b, 4); x.fill(); });
    }
    for (let i = 0; i < 3; i++) {
      const px = rnd(0, s), py = rnd(0, s);
      x.fillStyle = '#ff2f7a';
      wrapDraw(s, px, py, (a, b) => { heartPath(x, a, b, 3.5); x.fill(); });
    }
  });
  return { dry, mowed, glitter };
}

let sprites = {};
function makeSprites() {
  const glow = col => tex(64, (x, s) => {
    const gr = x.createRadialGradient(s / 2, s / 2, 0, s / 2, s / 2, s / 2);
    gr.addColorStop(0, col); gr.addColorStop(1, 'rgba(0,0,0,0)');
    x.fillStyle = gr; x.fillRect(0, 0, s, s);
  });
  sprites.pink = glow('rgba(255,90,215,0.9)');
  sprites.cyan = glow('rgba(80,230,255,0.9)');
  sprites.gold = glow('rgba(255,220,90,0.9)');
  sprites.green = glow('rgba(130,255,110,0.85)');
  sprites.white = glow('rgba(255,255,255,0.9)');
  sprites.bubble = tex(64, (x, s) => {
    const m = s / 2;
    const gr = x.createRadialGradient(m - 6, m - 6, 2, m, m, m - 2);
    gr.addColorStop(0, 'rgba(255,255,255,0.05)'); gr.addColorStop(0.7, 'rgba(180,240,255,0.18)'); gr.addColorStop(1, 'rgba(255,170,240,0.55)');
    x.fillStyle = gr; x.beginPath(); x.arc(m, m, m - 2, 0, TAU); x.fill();
    x.lineWidth = 2.5;
    x.strokeStyle = 'rgba(120,240,255,0.85)'; x.beginPath(); x.arc(m, m, m - 3, 0.2, 2.2); x.stroke();
    x.strokeStyle = 'rgba(255,120,230,0.85)'; x.beginPath(); x.arc(m, m, m - 3, 2.3, 4.2); x.stroke();
    x.strokeStyle = 'rgba(255,240,120,0.8)'; x.beginPath(); x.arc(m, m, m - 3, 4.3, 6.1); x.stroke();
    x.fillStyle = 'rgba(255,255,255,0.9)'; x.beginPath(); x.ellipse(m - 10, m - 12, 7, 4, -0.6, 0, TAU); x.fill();
  });
}

// ---- setup ---------------------------------------------------------------------------------
export function initRender(canvas) {
  c = canvas; g = c.ctx;
  terr = document.createElement('canvas'); terr.width = W; terr.height = H;
  tg = terr.getContext('2d');
  const t = makeTextures();
  pats = { dry: tg.createPattern(t.dry, 'repeat'), mowed: tg.createPattern(t.mowed, 'repeat'), glitter: tg.createPattern(t.glitter, 'repeat') };
  mainPats = { mowed: g.createPattern(t.mowed, 'repeat'), glitter: g.createPattern(t.glitter, 'repeat'), dry: g.createPattern(t.dry, 'repeat') };
  lawnPath = squircle();
  dirtPath = squircle(0, 26, 0.995, 1);
  tg.save(); tg.clip(lawnPath);
  makeSprites();
  buildIsland();
  for (let i = 0; i < 6; i++) debris.push(newDebris(i, true));
}

function newDebris(i, anywhere) {
  const kinds = ['flamingo', 'chair', 'gnome', 'mailbox', 'flamingo', 'tv'];
  const top = Math.random() < 0.6;
  return {
    kind: kinds[i % kinds.length], i,
    x: anywhere ? rnd(0, W) : (Math.random() < 0.5 ? -80 : W + 80),
    y: top ? rnd(20, 150) : rnd(990, 1070),
    vx: rnd(12, 30) * (Math.random() < 0.5 ? -1 : 1), vy: rnd(-3, 3),
    rot: rnd(0, TAU), vr: rnd(-0.4, 0.4), s: rnd(0.7, 1.1),
  };
}

function buildIsland() {
  island = document.createElement('canvas'); island.width = W; island.height = H;
  const x = island.getContext('2d');
  // the rocky underside, with a cosmic glow beneath it
  const glow = x.createRadialGradient(LAWN.cx, LAWN.cy + LAWN.ry + 40, 20, LAWN.cx, LAWN.cy + LAWN.ry + 40, 700);
  glow.addColorStop(0, 'rgba(255,80,200,0.35)'); glow.addColorStop(1, 'rgba(255,80,200,0)');
  x.fillStyle = glow; x.fillRect(0, 0, W, H);
  const rock = squircle(0, 78, 0.93, 0.97);
  const gr = x.createLinearGradient(0, LAWN.cy, 0, LAWN.cy + LAWN.ry + 90);
  gr.addColorStop(0, '#6b4630'); gr.addColorStop(0.6, '#4a2a33'); gr.addColorStop(1, '#2a1236');
  x.fillStyle = gr; x.fill(rock);
  x.save(); x.clip(rock);
  x.strokeStyle = 'rgba(0,0,0,0.22)'; x.lineWidth = 3;
  for (let k = 0; k < 7; k++) {
    x.beginPath();
    const yy = LAWN.cy + LAWN.ry - 40 + k * 18;
    for (let px = 0; px <= W; px += 40) x.lineTo(px, yy + Math.sin(px * 0.01 + k) * 6);
    x.stroke();
  }
  x.restore();
  // crystals and dangling roots under the island
  for (let k = 0; k < 16; k++) {
    const px = LAWN.cx - 640 + k * 85 + rnd(-20, 20), base = edgeY(px, false) + 60 + rnd(0, 20);
    if (k % 3 === 0) {
      x.fillStyle = k % 2 ? '#45e0ff' : '#ff6be0';
      x.beginPath(); x.moveTo(px - 10, base); x.lineTo(px + 10, base); x.lineTo(px + rnd(-4, 4), base + rnd(30, 55)); x.closePath(); x.fill();
      x.fillStyle = 'rgba(255,255,255,0.45)';
      x.beginPath(); x.moveTo(px - 4, base); x.lineTo(px + 1, base); x.lineTo(px - 1, base + 24); x.closePath(); x.fill();
    } else {
      x.strokeStyle = '#3d2618'; x.lineWidth = 2.5;
      x.beginPath(); x.moveTo(px, base - 6);
      x.bezierCurveTo(px + rnd(-14, 14), base + 14, px + rnd(-14, 14), base + 26, px + rnd(-10, 10), base + rnd(30, 50)); x.stroke();
    }
  }
  // the dirt side of the lawn, visible along its front edge
  x.fillStyle = '#5a3a22'; x.fill(dirtPath);
  x.fillStyle = 'rgba(0,0,0,0.25)'; x.fill(squircle(0, 30, 0.99, 1));
}

export function resetTerritory(G) {
  tg.fillStyle = pats.dry;
  tg.fillRect(0, 0, W, H);
  for (const i of G.lawnIdx) if (G.cells[i]) drawCell(i, G.cells[i]);
  G.dirty.length = 0;
  G.allDirty = false;
}

function drawCell(i, owner) {
  const x = (i % COLS + 0.5) * CELL, y = (Math.floor(i / COLS) + 0.5) * CELL;
  tg.fillStyle = owner === 1 ? pats.glitter : owner === 2 ? pats.mowed : pats.dry;
  tg.beginPath(); tg.arc(x, y, CELL * 0.8, 0, TAU); tg.fill();
}

// ---- particles and words -------------------------------------------------------------------
let fpsNow = 60;
export function setFps(v) { fpsNow = v; }
const lowFx = () => fpsNow < 24;
function part(p) {
  if (parts.length > (lowFx() ? 220 : 650)) return;
  parts.push({ vx: 0, vy: 0, g: 0, drag: 2, rot: rnd(0, TAU), vr: rnd(-8, 8), size: 4, life: 0.8, t: 0, ...p });
}
export function burst(x, y, n, opts) {
  if (lowFx()) n = Math.ceil(n * 0.4);
  for (let i = 0; i < n; i++) {
    const a = rnd(0, TAU), sp = rnd(opts.min ?? 60, opts.max ?? 260);
    const kinds = opts.kinds ?? [opts.kind ?? 'spark'];
    const cols = opts.colors ?? ['#fff'];
    part({ x, y, vx: Math.cos(a) * sp, vy: Math.sin(a) * sp * (opts.flat ?? 0.7) - (opts.up ?? 0), kind: kinds[i % kinds.length],
      color: cols[i % cols.length], size: rnd(opts.smin ?? 3, opts.smax ?? 7), life: rnd(0.5, 1) * (opts.life ?? 0.9), g: opts.g ?? 0 });
  }
}
export function say(x, y, str, opts = {}) {
  texts.push({ x, y, str, t: 0, life: opts.life ?? 1.3, size: opts.size ?? 34, color: opts.color ?? '#fff', rot: opts.rot ?? 0, style: opts.style ?? 'pop', vy: opts.vy ?? -40 });
  if (texts.length > 24) texts.shift();
}
export function addShake(v) { shake = Math.min(18, shake + v); }
export function beam(x, y, team) { beams.push({ x, y, team, t: 0 }); }

const GLITTER_COLS = ['#ff4fd2', '#ffffff', '#fff27a', '#8ff7ff', '#c77dff'];
const GRASS_COLS = ['#56d04a', '#3cad3e', '#9cff7a', '#2f8f2a'];
const PAPER_COLS = ['#fffbe0', '#fff3b0', '#ffffff'];

// React visually to what the simulation reported.
export function fx(ev) {
  const f = ev.f;
  switch (ev.type) {
    case 'pop':
      if (ev.kind === 'bubble') {
        part({ x: ev.x, y: ev.y - 20, kind: 'ring', color: 'rgba(200,250,255,0.9)', size: 10, life: 0.3, vr: 0 });
        burst(ev.x, ev.y - 12, ev.hit ? 10 : 5, { kinds: ['square', 'spark'], colors: GLITTER_COLS, min: 40, max: 200, life: 0.7 });
      } else {
        burst(ev.x, ev.y - 12, ev.hit ? 7 : 4, { kinds: ['paper', 'grass'], colors: ev.hit ? PAPER_COLS : GRASS_COLS, min: 40, max: 180, life: 0.7, g: 200 });
      }
      break;
    case 'hit':
      burst(f.x, f.y - 34, 6, { kind: 'spark', colors: f.team === HOME ? ['#8ff7ff', '#ffffff'] : ['#ff5050', '#fff3b0'], min: 80, max: 220, life: 0.5 });
      break;
    case 'trap':
      addShake(5);
      if (f.team === HOME) {
        part({ x: f.x, y: f.y - 40, kind: 'ring', color: 'rgba(160,240,255,1)', size: 20, life: 0.5, vr: 0 });
        burst(f.x, f.y - 40, 22, { kinds: ['square', 'spark', 'heart'], colors: GLITTER_COLS, min: 120, max: 420, life: 1 });
        say(f.x, f.y - 62, 'BUBBLED!', { color: '#8ff7ff', size: 40, rot: rnd(-0.12, 0.12), vy: -25 });
      } else {
        burst(f.x, f.y - 40, 16, { kinds: ['paper'], colors: PAPER_COLS, min: 120, max: 380, life: 1.2, g: 300 });
        say(f.x, f.y - 50, 'CITED!', { color: '#ff3b3b', size: 40, rot: rnd(-0.25, 0.25), style: 'stamp', vy: 0, life: 1.1 });
      }
      break;
    case 'free':
      if (ev.by) {
        burst(f.x, f.y - 40, 12, { kind: 'heart', colors: ['#ff4f8a', '#ff9ad5', '#ffffff'], min: 60, max: 220, life: 1.1, up: 80 });
        say(f.x, f.y - 110, 'RESCUED!', { color: TEAMS[f.team].light, size: 30 });
      } else if (f.team === HOME) {
        part({ x: f.x, y: f.y - 40, kind: 'ring', color: 'rgba(200,250,255,0.9)', size: 30, life: 0.35, vr: 0 });
        burst(f.x, f.y - 40, 12, { kind: 'drop', colors: ['#bff6ff', '#ffffff'], min: 120, max: 300, life: 0.6, g: 300 });
      } else {
        burst(f.x, f.y - 40, 10, { kind: 'tape', colors: ['#e0242f', '#ff5a5a'], min: 120, max: 300, life: 0.8, g: 300 });
      }
      break;
    case 'dash':
      burst(f.x, f.y - 30, 10, { kinds: ['spark', 'heart'], colors: GLITTER_COLS, min: 60, max: 200, life: 0.6 });
      break;
    case 'boing':
      if (Math.random() < 0.35) say(f.x, f.y - 100, Math.random() < 0.5 ? 'boing!' : 'bloop!', { size: 22, color: '#ffffff', life: 0.7 });
      break;
    case 'bonk':
      if (Math.random() < 0.35) say(ev.x, ev.y - 70, 'SQUEAK!', { size: 24, color: '#ff9ad5', life: 0.8 });
      break;
    case 'floatyPop':
      part({ x: ev.x, y: ev.y - 30, kind: 'ring', color: 'rgba(255,150,220,1)', size: 30, life: 0.4, vr: 0 });
      burst(ev.x, ev.y - 30, 14, { kinds: ['square', 'spark'], colors: ['#ff7fc8', '#ffffff', '#ffd1ef'], min: 100, max: 300, life: 0.8 });
      break;
    case 'puff':
      part({ x: ev.x, y: ev.y - 20, kind: 'smoke', color: 'rgba(255,255,255,0.6)', size: 10, life: 0.4, vr: 0 });
      break;
    case 'drop': {
      const d = ev.d, col = TEAMS[d.team].color;
      addShake(10);
      part({ x: d.x, y: d.y, kind: 'ring', color: col, size: 40, life: 0.6, vr: 0 });
      burst(d.x, d.y - 10, 30, { kinds: d.team === PATROL ? ['square', 'spark', 'heart'] : ['grass', 'leaf', 'paper'],
        colors: d.team === PATROL ? GLITTER_COLS : GRASS_COLS.concat(PAPER_COLS), min: 150, max: 520, life: 1.1, up: 120, g: 260 });
      say(d.x, d.y - 70, d.name ? `from ${d.name}` : 'CARE PACKAGE!', { size: 20, color: TEAMS[d.team].light, life: 1.1 });
      break;
    }
    case 'confetti': {
      const pink = ev.team === PATROL;
      part({ x: ev.x, y: ev.y, kind: 'ring', color: TEAMS[ev.team].color, size: 30, life: 0.6, vr: 0 });
      burst(ev.x, ev.y - 10, 26, { kinds: pink ? ['square', 'spark', 'heart'] : ['grass', 'leaf', 'paper'],
        colors: pink ? GLITTER_COLS : GRASS_COLS.concat(PAPER_COLS), min: 150, max: 480, life: 1.2, up: 140, g: 260 });
      break;
    }
    case 'join':
      beam(f.x, f.y, f.team);
      say(f.x, f.y - 120, f.team === PATROL ? 'BEAMED DOWN!' : 'MOVED IN!', { size: 28, color: TEAMS[f.team].light, life: 1.6 });
      break;
    case 'poof':
      part({ x: f.x, y: f.y - 30, kind: 'smoke', color: 'rgba(255,255,255,0.7)', size: 24, life: 0.6, vr: 0 });
      burst(f.x, f.y - 30, 10, { kind: 'spark', colors: GLITTER_COLS, min: 60, max: 200, life: 0.6 });
      break;
  }
}

// ---- backdrop ------------------------------------------------------------------------------
function buildBg(view) {
  const key = `${c.canvas.width}x${c.canvas.height}`;
  if (bg && bgKey === key) return;
  bgKey = key;
  bg = document.createElement('canvas');
  bg.width = c.canvas.width; bg.height = c.canvas.height;
  const x = bg.getContext('2d');
  const gr = x.createLinearGradient(0, 0, 0, bg.height);
  gr.addColorStop(0, '#1d0840'); gr.addColorStop(0.55, '#2c0b52'); gr.addColorStop(1, '#13052a');
  x.fillStyle = gr; x.fillRect(0, 0, bg.width, bg.height);
  x.setTransform(view.k, 0, 0, view.k, view.ox, view.oy);
  for (const [px, py, r, col] of [[300, 200, 650, 'rgba(255,60,200,0.30)'], [1650, 920, 760, 'rgba(40,230,210,0.20)'],
    [1480, 120, 520, 'rgba(150,90,255,0.30)'], [520, 1040, 560, 'rgba(255,170,60,0.16)'], [960, 560, 900, 'rgba(120,40,200,0.18)']]) {
    const n = x.createRadialGradient(px, py, 0, px, py, r);
    n.addColorStop(0, col); n.addColorStop(1, 'rgba(0,0,0,0)');
    x.fillStyle = n; x.fillRect(-W, -H, W * 3, H * 3);
  }
  for (let i = 0; i < 420; i++) {
    const s = Math.random() < 0.92 ? rnd(0.6, 1.6) : rnd(1.8, 3);
    x.fillStyle = `rgba(255,${200 + Math.floor(rnd(0, 55))},255,${rnd(0.35, 0.95)})`;
    x.fillRect(rnd(-200, W + 200), rnd(-200, H + 200), s, s);
  }
  // a ringed planet, top right
  const px = 1740, py = 112, pr = 64;
  x.strokeStyle = 'rgba(255,224,168,0.55)'; x.lineWidth = 7;
  x.beginPath(); x.ellipse(px, py, pr * 1.9, pr * 0.45, -0.3, Math.PI, TAU); x.stroke();
  const pg = x.createLinearGradient(px - pr, py - pr, px + pr, py + pr);
  pg.addColorStop(0, '#ffcf7a'); pg.addColorStop(0.5, '#ff7a8a'); pg.addColorStop(1, '#8a3cc8');
  x.fillStyle = pg; x.beginPath(); x.arc(px, py, pr, 0, TAU); x.fill();
  x.save(); x.beginPath(); x.arc(px, py, pr, 0, TAU); x.clip();
  x.fillStyle = 'rgba(255,255,255,0.12)';
  for (let k = -2; k <= 2; k++) { x.beginPath(); x.ellipse(px, py + k * 22, pr * 1.2, 6, -0.3, 0, TAU); x.fill(); }
  x.restore();
  x.beginPath(); x.ellipse(px, py, pr * 1.9, pr * 0.45, -0.3, 0, Math.PI); x.stroke();
  // a little spiral galaxy, top left
  x.save(); x.translate(420, 96); x.rotate(-0.4);
  for (let k = 0; k < 140; k++) {
    const a = k * 0.18, r = k * 0.42;
    x.fillStyle = `rgba(255,${180 + (k % 60)},255,${0.7 - k / 220})`;
    x.fillRect(Math.cos(a) * r, Math.sin(a) * r * 0.45, 2, 2);
    x.fillRect(-Math.cos(a) * r, -Math.sin(a) * r * 0.45, 2, 2);
  }
  x.restore();
}

function drawDebris(t, dt) {
  for (let i = 0; i < debris.length; i++) {
    const d = debris[i];
    d.x += d.vx * dt; d.y += d.vy * dt; d.rot += d.vr * dt;
    if (d.x < -120 || d.x > W + 120) debris[i] = newDebris(d.i, false);
    g.save(); g.translate(d.x, d.y); g.rotate(d.rot); g.scale(d.s, d.s); g.globalAlpha = 0.85;
    if (d.kind === 'flamingo') flamingoShape(0, 0, 1, '#ff7fc8');
    else if (d.kind === 'chair') {
      g.fillStyle = '#ffffff'; g.fillRect(-18, -4, 36, 4); g.fillRect(-18, -4, 4, 26); g.fillRect(14, -4, 4, 26);
      for (let k = 0; k < 5; k++) { g.fillStyle = k % 2 ? '#ffd23f' : '#3ec8ff'; g.fillRect(-14, -24 + k * 5, 28, 5); }
    } else if (d.kind === 'gnome') gnomeShape(0, 0, 0.9);
    else if (d.kind === 'mailbox') {
      g.fillStyle = '#6a4a2a'; g.fillRect(-3, 0, 6, 26);
      g.fillStyle = '#3a6ee8'; rr(-16, -16, 32, 18, [9, 9, 2, 2]); g.fill();
      g.fillStyle = '#ff3b3b'; g.fillRect(12, -20, 3, 12);
    } else {
      g.fillStyle = '#8a6a4a'; rr(-22, -16, 44, 32, 6); g.fill();
      g.fillStyle = '#9ff'; rr(-17, -12, 30, 24, 5); g.fill();
      g.fillStyle = '#ff4fd2'; g.fillRect(-12, -6, 20, 3);
      g.strokeStyle = '#ccc'; g.lineWidth = 2; g.beginPath(); g.moveTo(-6, -16); g.lineTo(-14, -28); g.moveTo(4, -16); g.lineTo(12, -28); g.stroke();
    }
    g.restore();
  }
  if (!shooting && Math.random() < dt * 0.25) shooting = { x: rnd(200, 1700), y: rnd(10, 120), t: 0 };
  if (shooting) {
    shooting.t += dt;
    const k = shooting.t / 0.8, x = shooting.x + k * 500, y = shooting.y + k * 160;
    const gr = g.createLinearGradient(x - 160, y - 50, x, y);
    gr.addColorStop(0, 'rgba(255,255,255,0)'); gr.addColorStop(1, `rgba(255,240,255,${0.9 * (1 - k)})`);
    g.strokeStyle = gr; g.lineWidth = 3; g.beginPath(); g.moveTo(x - 160, y - 50); g.lineTo(x, y); g.stroke();
    if (k >= 1) shooting = null;
  }
}

// ---- lawn decorations and bases -------------------------------------------------------------
function flamingoShape(x, y, s, col = '#ff6fbf') {
  g.save(); g.translate(x, y); g.scale(s, s);
  g.strokeStyle = '#333'; g.lineWidth = 1.6;
  g.beginPath(); g.moveTo(-2, 0); g.lineTo(-2, 22); g.moveTo(3, 0); g.lineTo(5, 22); g.stroke();
  g.fillStyle = col;
  g.beginPath(); g.ellipse(0, -4, 13, 8, -0.2, 0, TAU); g.fill();
  g.strokeStyle = col; g.lineWidth = 4; g.lineCap = 'round';
  g.beginPath(); g.moveTo(8, -8); g.quadraticCurveTo(14, -18, 6, -22); g.quadraticCurveTo(0, -27, 6, -31); g.stroke();
  g.fillStyle = col; g.beginPath(); g.arc(7, -31, 4, 0, TAU); g.fill();
  g.fillStyle = '#222'; g.beginPath(); g.moveTo(10, -32); g.lineTo(16, -29); g.lineTo(10, -28); g.closePath(); g.fill();
  g.restore();
}
function gnomeShape(x, y, s) {
  g.save(); g.translate(x, y); g.scale(s, s);
  g.fillStyle = '#3a6ee8'; rr(-10, -10, 20, 20, 6); g.fill();
  g.fillStyle = '#ffffff'; g.beginPath(); g.moveTo(-8, -14); g.quadraticCurveTo(0, 8, 8, -14); g.closePath(); g.fill();
  g.fillStyle = '#f6d2b8'; g.beginPath(); g.arc(0, -16, 6, 0, TAU); g.fill();
  g.fillStyle = '#e0242f'; g.beginPath(); g.moveTo(-9, -18); g.lineTo(9, -18); g.lineTo(2, -40); g.closePath(); g.fill();
  g.restore();
}

function drawObstacle(o, t) {
  if (o.kind === 'birdbath') {
    g.fillStyle = 'rgba(0,0,0,0.25)'; g.beginPath(); g.ellipse(o.x, o.y + 6, 66, 22, 0, 0, TAU); g.fill();
    g.fillStyle = '#d9d2c2'; rr(o.x - 18, o.y - 46, 36, 50, 8); g.fill();
    g.fillStyle = '#bfb6a3'; g.fillRect(o.x - 18, o.y - 20, 36, 6);
    g.fillStyle = '#e8e2d4'; g.beginPath(); g.ellipse(o.x, o.y - 50, 66, 24, 0, 0, TAU); g.fill();
    g.fillStyle = '#b9b0a0'; g.beginPath(); g.ellipse(o.x, o.y - 46, 66, 22, 0, 0, Math.PI); g.fill();
    g.fillStyle = '#4fc6ff'; g.beginPath(); g.ellipse(o.x, o.y - 52, 54, 17, 0, 0, TAU); g.fill();
    g.strokeStyle = 'rgba(255,255,255,0.6)'; g.lineWidth = 2;
    for (let k = 0; k < 2; k++) {
      const r = ((t * 0.6 + k * 0.5) % 1);
      g.globalAlpha = 1 - r; g.beginPath(); g.ellipse(o.x - 14, o.y - 52, 6 + r * 30, 2 + r * 10, 0, 0, TAU); g.stroke();
    }
    g.globalAlpha = 1;
    flamingoShape(o.x + 18, o.y - 62, 1.1, '#ff6fbf');
    text('DISPUTED BIRDBATH', o.x, o.y + 22, { size: 13, color: '#fff6dc', stroke: 'rgba(40,20,10,0.8)' });
  } else if (o.kind === 'poodle') {
    g.fillStyle = 'rgba(0,0,0,0.25)'; g.beginPath(); g.ellipse(o.x, o.y + 4, 44, 16, 0, 0, TAU); g.fill();
    g.fillStyle = '#c8643a'; g.beginPath(); g.moveTo(o.x - 22, o.y - 22); g.lineTo(o.x + 22, o.y - 22); g.lineTo(o.x + 16, o.y + 4); g.lineTo(o.x - 16, o.y + 4); g.closePath(); g.fill();
    g.fillStyle = '#a84e2c'; g.fillRect(o.x - 24, o.y - 26, 48, 7);
    const bush = (x, y, r) => {
      g.fillStyle = '#2f8f2a'; circle(x, y, r); g.fill();
      g.fillStyle = '#48b23c'; circle(x - r * 0.25, y - r * 0.25, r * 0.7); g.fill();
    };
    g.fillStyle = '#5b3a1e'; g.fillRect(o.x - 3, o.y - 50, 6, 26); g.fillRect(o.x + 16, o.y - 64, 4, 18); g.fillRect(o.x - 22, o.y - 62, 4, 18);
    bush(o.x - 20, o.y - 52, 10); bush(o.x + 18, o.y - 52, 10);
    bush(o.x, o.y - 66, 20);
    bush(o.x + 22, o.y - 88, 13);
    bush(o.x - 26, o.y - 78, 8);
    g.fillStyle = '#ff4fd2'; heartPath(g, o.x + 28, o.y - 98, 4); g.fill();
  } else if (o.kind === 'flamingos') {
    g.fillStyle = 'rgba(0,0,0,0.22)'; g.beginPath(); g.ellipse(o.x, o.y + 4, 42, 14, 0, 0, TAU); g.fill();
    flamingoShape(o.x - 20, o.y - 22, 1.3, '#ff6fbf');
    flamingoShape(o.x + 18, o.y - 26, 1.3, '#ff86cf');
    flamingoShape(o.x, o.y - 14, 1.45, '#ff5bb4');
  } else if (o.kind === 'ship') drawShip(o.x, o.y, t);
  else if (o.kind === 'house') drawHouse(o.x, o.y, t);
}

function drawShip(x, y, t) {
  const bob = Math.sin(t * 1.6) * 5;
  g.fillStyle = 'rgba(255,79,210,0.18)'; g.beginPath(); g.ellipse(x, y + 12, 96, 26, 0, 0, TAU); g.fill();
  g.save(); g.translate(x, y - 40 + bob);
  // landing legs
  g.strokeStyle = '#c9c3e8'; g.lineWidth = 5;
  g.beginPath(); g.moveTo(-50, 6); g.lineTo(-66, 46 - bob); g.moveTo(50, 6); g.lineTo(66, 46 - bob); g.moveTo(0, 12); g.lineTo(0, 50 - bob); g.stroke();
  // fins
  g.fillStyle = '#ff2f8a';
  g.beginPath(); g.moveTo(-70, -2); g.lineTo(-104, -40); g.lineTo(-92, 4); g.closePath(); g.fill();
  g.beginPath(); g.moveTo(70, -2); g.lineTo(104, -40); g.lineTo(92, 4); g.closePath(); g.fill();
  // saucer
  const sg = g.createLinearGradient(0, -24, 0, 22);
  sg.addColorStop(0, '#ffffff'); sg.addColorStop(0.45, '#cfc8f2'); sg.addColorStop(1, '#7b6fb8');
  g.fillStyle = sg; g.beginPath(); g.ellipse(0, 0, 100, 26, 0, 0, TAU); g.fill();
  g.strokeStyle = '#ff4fd2'; g.lineWidth = 3; g.stroke();
  // blinking rim lights
  for (let k = 0; k < 9; k++) {
    const a = Math.PI * (0.1 + k * 0.1), lx = Math.cos(a) * 88, ly = Math.sin(a) * 18 + 3;
    const on = (Math.floor(t * 6) + k) % 3 === 0;
    g.fillStyle = on ? '#fff27a' : (k % 2 ? '#45e0ff' : '#ff4fd2');
    circle(lx, ly, on ? 5 : 3.5); g.fill();
  }
  // glass dome with a heart inside
  g.fillStyle = 'rgba(160,235,255,0.35)'; g.beginPath(); g.ellipse(0, -18, 46, 36, 0, Math.PI, TAU); g.fill();
  g.strokeStyle = 'rgba(255,255,255,0.8)'; g.lineWidth = 2; g.stroke();
  const pulse = 1 + Math.sin(t * 5) * 0.12;
  g.drawImage(sprites.pink, -30 * pulse, -60 * pulse + 6, 60 * pulse, 60 * pulse);
  g.fillStyle = '#ff2f7a'; heartPath(g, 0, -30, 12 * pulse); g.fill();
  g.fillStyle = 'rgba(255,255,255,0.7)'; g.beginPath(); g.ellipse(-20, -36, 8, 4, -0.7, 0, TAU); g.fill();
  g.restore();
  // flickering neon sign
  const flick = Math.sin(t * 23) > -0.85 ? 1 : 0.35;
  g.globalAlpha = flick;
  g.drawImage(sprites.pink, x - 120, y - 190, 240, 90);
  text('SEXY', x - 4, y - 156, { size: 30, color: '#ffe2f8', stroke: '#ff2fb4', lw: 7, italic: true });
  text('PATROL', x + 6, y - 126, { size: 24, color: '#e8fbff', stroke: '#1fb8e6', lw: 6, italic: true });
  g.globalAlpha = 1;
}

function drawHouse(x, y, t) {
  g.fillStyle = 'rgba(0,0,0,0.25)'; g.beginPath(); g.ellipse(x, y + 22, 96, 22, 0, 0, TAU); g.fill();
  const bx = x - 78, by = y - 92, bw = 156, bh = 108;
  g.fillStyle = '#efe3c3'; g.fillRect(bx, by, bw, bh);
  g.strokeStyle = 'rgba(160,130,90,0.35)'; g.lineWidth = 1.5;
  for (let k = 1; k < 9; k++) { g.beginPath(); g.moveTo(bx, by + k * 12); g.lineTo(bx + bw, by + k * 12); g.stroke(); }
  // roof
  g.fillStyle = '#9a4a3a';
  g.beginPath(); g.moveTo(bx - 14, by + 4); g.lineTo(x, by - 64); g.lineTo(bx + bw + 14, by + 4); g.closePath(); g.fill();
  g.fillStyle = '#7d3a2d'; g.fillRect(bx - 14, by, bw + 28, 7);
  g.fillStyle = '#efe3c3'; circle(x, by - 24, 12); g.fill();
  g.fillStyle = '#7ad0ff'; circle(x, by - 24, 8); g.fill();
  // windows with flower boxes
  for (const wx of [bx + 14, bx + bw - 48]) {
    g.fillStyle = '#ffffff'; g.fillRect(wx - 3, by + 18, 40, 34);
    g.fillStyle = '#ffe9a0'; g.fillRect(wx, by + 21, 34, 28);
    g.fillStyle = '#ffffff'; g.fillRect(wx + 16, by + 21, 2, 28); g.fillRect(wx, by + 34, 34, 2);
    g.fillStyle = '#2f8f2a'; g.fillRect(wx - 3, by + 52, 40, 7);
    for (let k = 0; k < 5; k++) { g.fillStyle = k % 2 ? '#ff4f8a' : '#ffd23f'; circle(wx + 2 + k * 8, by + 52, 3.5); g.fill(); }
  }
  // door with a wreath
  g.fillStyle = '#3a6ee8'; g.fillRect(x - 15, by + 56, 30, 52);
  g.fillStyle = '#ffd23f'; circle(x + 9, by + 84, 2.5); g.fill();
  g.strokeStyle = '#2f8f2a'; g.lineWidth = 4; circle(x, by + 70, 7); g.stroke();
  // the HOA sign
  g.fillStyle = '#6a4a2a'; g.fillRect(x + 92, y - 14, 4, 36);
  g.fillStyle = '#fff8e0'; rr(x + 66, y - 44, 56, 32, 4); g.fill();
  g.strokeStyle = '#c0392b'; g.lineWidth = 2; g.stroke();
  text('KEEP OFF', x + 94, y - 35, { size: 10, color: '#c0392b', stroke: null });
  text('THE GRASS', x + 94, y - 21, { size: 10, color: '#c0392b', stroke: null });
  // the mailbox
  g.fillStyle = '#6a4a2a'; g.fillRect(x - 104, y - 18, 5, 36);
  g.fillStyle = '#e8e8f0'; rr(x - 118, y - 34, 32, 18, [9, 9, 2, 2]); g.fill();
  g.fillStyle = '#ff3b3b'; g.fillRect(x - 90, y - 44, 3, 14);
  text('HOA', x - 102, y - 25, { size: 9, color: '#333', stroke: null });
  // a sprinkler, going tick-tick-tick
  const a = Math.sin(t * 2.2) * 0.9 - Math.PI / 2;
  g.strokeStyle = 'rgba(170,230,255,0.7)'; g.lineWidth = 2;
  for (let k = 0; k < 6; k++) {
    const r = 18 + k * 9;
    g.beginPath(); g.arc(x - 60 + Math.cos(a) * r, y + 30 + Math.sin(a) * r * 0.5 - k * 3, 1.8, 0, TAU); g.stroke();
  }
}

function drawLawnTrim(t) {
  // picket fence along the Homeowners' back edge
  for (let x = 1300; x <= 1660; x += 20) {
    const y = edgeY(x, true) + 4;
    g.fillStyle = '#ffffff';
    g.beginPath(); g.moveTo(x - 5, y); g.lineTo(x - 5, y - 30); g.lineTo(x, y - 37); g.lineTo(x + 5, y - 30); g.lineTo(x + 5, y); g.closePath(); g.fill();
    g.fillStyle = 'rgba(0,0,0,0.12)'; g.fillRect(x + 2, y - 30, 3, 30);
  }
  const fy0 = edgeY(1300, true), fy1 = edgeY(1660, true);
  g.fillStyle = '#f4efe6'; g.save(); g.lineWidth = 5; g.strokeStyle = '#f4efe6';
  g.beginPath(); g.moveTo(1295, fy0 - 10); for (let x = 1300; x <= 1665; x += 20) g.lineTo(x, edgeY(x, true) - 10); g.stroke();
  g.beginPath(); g.moveTo(1295, fy0 - 22); for (let x = 1300; x <= 1665; x += 20) g.lineTo(x, edgeY(x, true) - 22); g.stroke();
  g.restore();
  void fy1;
  // the Patrol's runway lights along the other back edge
  for (let k = 0; k < 18; k++) {
    const x = 260 + k * 22, y = edgeY(x, true) + 2;
    const on = (Math.floor(t * 8) - k) % 6 === 0;
    g.fillStyle = on ? '#ffffff' : (k % 2 ? '#ff4fd2' : '#45e0ff');
    circle(x, y, on ? 5 : 3); g.fill();
    if (on) g.drawImage(sprites.pink, x - 14, y - 14, 28, 28);
  }
}

// ---- people --------------------------------------------------------------------------------
function drawPatrol(f, t, dir) {
  const sk = SKIN[f.look % SKIN.length], hair = HAIR[f.look % HAIR.length];
  const ph = f.walk * 2.2, sw = Math.sin(ph) * f.moving, bob = Math.abs(Math.cos(ph)) * 3 * f.moving;
  g.save(); g.scale(dir, 1);
  const gy = -bob;
  // cape in the player's colour, flapping
  const flap = Math.sin(t * 10 + f.x * 0.02) * 3 + f.moving * 10;
  g.fillStyle = f.color;
  g.beginPath(); g.moveTo(-9, -42 + gy); g.lineTo(9, -42 + gy); g.lineTo(-2 - flap * 0.4, -4); g.lineTo(-22 - flap, -10 + flap * 0.2); g.closePath(); g.fill();
  g.strokeStyle = 'rgba(0,0,0,0.25)'; g.lineWidth = 1.5; g.stroke();
  // white go-go boots
  g.strokeStyle = '#2a1840'; g.lineWidth = 2;
  for (const [lx, o] of [[-10, sw], [2, -sw]]) {
    g.fillStyle = '#ffffff'; rr(lx + o * 3, -17, 8, 17, 3); g.fill(); g.stroke();
    g.fillStyle = '#ff4fd2'; g.fillRect(lx + o * 3, -17, 8, 4);
  }
  // chrome suit
  const sg = g.createLinearGradient(-14, -46, 14, -12);
  sg.addColorStop(0, '#ffffff'); sg.addColorStop(0.5, '#ddd6ff'); sg.addColorStop(1, '#a294ff');
  g.fillStyle = sg; rr(-14, -46 + gy, 28, 32, 10); g.fill(); g.stroke();
  g.fillStyle = '#ff2fa0';
  g.beginPath(); g.moveTo(3, -44 + gy); g.lineTo(-6, -30 + gy); g.lineTo(0, -30 + gy); g.lineTo(-4, -16 + gy); g.lineTo(8, -34 + gy); g.lineTo(2, -34 + gy); g.closePath(); g.fill();
  g.fillStyle = '#ffd23f'; g.fillRect(-14, -21 + gy, 28, 4);
  // shoulder pads
  g.fillStyle = f.color;
  g.beginPath(); g.arc(-13, -42 + gy, 7, Math.PI, TAU); g.fill();
  g.beginPath(); g.arc(13, -42 + gy, 7, Math.PI, TAU); g.fill();
  // head and enormous hair
  const hy = -57 + gy;
  g.fillStyle = hair;
  for (const [hx, hyy, r] of [[-9, -9, 11], [7, -12, 12], [0, -18, 11], [12, -2, 8], [-13, 0, 8]]) { circle(hx, hy + hyy, r); g.fill(); }
  g.fillStyle = sk; circle(0, hy, 12); g.fill();
  g.strokeStyle = 'rgba(60,20,40,0.5)'; g.lineWidth = 1.5; g.stroke();
  // heart sunglasses and a smirk
  g.fillStyle = LIP; heartPath(g, -1, hy - 2, 5); g.fill(); heartPath(g, 8, hy - 2, 5); g.fill();
  g.fillStyle = 'rgba(255,255,255,0.8)'; g.fillRect(-3, hy - 5, 2, 2); g.fillRect(6, hy - 5, 2, 2);
  g.strokeStyle = '#8a1840'; g.lineWidth = 2;
  g.beginPath(); g.arc(4, hy + 4, 4, 0.2, Math.PI - 0.6); g.stroke();
  // fishbowl helmet with a bobbing antenna
  g.fillStyle = 'rgba(170,235,255,0.16)'; g.strokeStyle = 'rgba(230,250,255,0.85)'; g.lineWidth = 2;
  circle(0, hy - 5, 23); g.fill(); g.stroke();
  g.strokeStyle = 'rgba(255,255,255,0.75)'; g.lineWidth = 3;
  g.beginPath(); g.arc(0, hy - 5, 18, Math.PI * 1.1, Math.PI * 1.45); g.stroke();
  const ant = Math.sin(t * 6 + f.x * 0.05) * 4;
  g.strokeStyle = '#d0d0e8'; g.lineWidth = 2;
  g.beginPath(); g.moveTo(0, hy - 28); g.quadraticCurveTo(ant * 0.5, hy - 34, ant, hy - 40); g.stroke();
  g.drawImage(sprites.pink, ant - 10, hy - 50, 20, 20);
  g.fillStyle = '#ff4fd2'; circle(ant, hy - 40, 4); g.fill();
  g.restore();
  // the bubble blaster
  g.save(); g.translate(dir * 9, -30 + gy); g.rotate(f.aim);
  if (Math.cos(f.aim) < 0) g.scale(1, -1);
  const kick = f.flash > 0 ? -3 : 0;
  g.translate(kick, 0);
  g.fillStyle = '#ff2f8a';
  g.beginPath(); g.moveTo(-2, -5); g.lineTo(-10, -13); g.lineTo(4, -5); g.closePath(); g.fill();
  g.beginPath(); g.moveTo(-2, 5); g.lineTo(-10, 13); g.lineTo(4, 5); g.closePath(); g.fill();
  g.fillStyle = '#eeeefa'; rr(-4, -6, 26, 12, 6); g.fill();
  g.strokeStyle = '#4a3a7a'; g.lineWidth = 1.5; g.stroke();
  g.fillStyle = '#ff4fd2'; circle(8, -8, 5); g.fill();
  g.strokeStyle = '#45e0ff'; g.lineWidth = 3; circle(27, 0, 6); g.stroke();
  if (f.flash > 0) { g.drawImage(sprites.cyan, 14, -13, 26, 26); }
  g.restore();
}

function drawHomeowner(f, t, dir) {
  const sk = SKIN[(f.look + 2) % SKIN.length], look = f.look % 6;
  const ph = f.walk * 2.2, sw = Math.sin(ph) * f.moving, bob = Math.abs(Math.cos(ph)) * 3 * f.moving;
  const gy = -bob;
  g.save(); g.scale(dir, 1);
  g.strokeStyle = 'rgba(40,30,20,0.6)'; g.lineWidth = 1.5;
  // legs, tube socks and sandals
  for (const [lx, o] of [[-9, sw], [3, -sw]]) {
    const x = lx + o * 3;
    g.fillStyle = sk; g.fillRect(x, -16, 6, 8);
    g.fillStyle = '#ffffff'; g.fillRect(x, -9, 6, 8);
    g.fillStyle = '#e0242f'; g.fillRect(x, -8, 6, 1.5);
    g.fillStyle = '#3a6ee8'; g.fillRect(x, -5.5, 6, 1.5);
    g.fillStyle = '#7a4a22'; g.beginPath(); g.ellipse(x + 4, 0, 6, 2.5, 0, 0, TAU); g.fill();
  }
  // khaki shorts and a polo in the player's colour
  g.fillStyle = '#cdb88a'; rr(-13, -25 + gy, 26, 12, 3); g.fill(); g.stroke();
  g.fillStyle = f.color; rr(-15, -46 + gy, 30, 24, 9); g.fill(); g.stroke();
  g.fillStyle = 'rgba(255,255,255,0.18)'; g.beginPath(); g.ellipse(2, -30 + gy, 9, 6, 0, 0, TAU); g.fill();
  g.fillStyle = '#ffffff';
  g.beginPath(); g.moveTo(-7, -46 + gy); g.lineTo(0, -38 + gy); g.lineTo(-1, -46 + gy); g.closePath(); g.fill();
  g.beginPath(); g.moveTo(7, -46 + gy); g.lineTo(0, -38 + gy); g.lineTo(1, -46 + gy); g.closePath(); g.fill();
  // head
  const hy = -57 + gy;
  g.fillStyle = sk; circle(0, hy, 12); g.fill(); g.stroke();
  // the hat (or hair) defines the neighbour
  if (look === 0) {          // visor
    g.fillStyle = '#ffffff'; g.fillRect(-6, hy - 14, 12, 4);
    g.fillStyle = '#2fa84f'; g.fillRect(-12, hy - 9, 24, 4);
    g.beginPath(); g.ellipse(9, hy - 7, 10, 3, 0.1, 0, TAU); g.fill();
  } else if (look === 1) {   // bucket hat
    g.fillStyle = '#e9dfc3'; g.beginPath(); g.ellipse(0, hy - 8, 18, 5, 0, 0, TAU); g.fill();
    rr(-11, hy - 20, 22, 13, 6); g.fill();
  } else if (look === 2) {   // curlers and a headscarf
    for (let k = 0; k < 4; k++) { g.fillStyle = ['#ff7ab8', '#7ad0ff', '#ffd23f', '#9cff7a'][k]; rr(-13 + k * 7, hy - 19, 6, 9, 2); g.fill(); }
    g.fillStyle = '#c77dff'; g.beginPath(); g.moveTo(-13, hy - 8); g.quadraticCurveTo(0, hy - 13, 13, hy - 8); g.lineTo(13, hy - 5); g.lineTo(-13, hy - 5); g.closePath(); g.fill();
  } else if (look === 3) {   // straw sunhat
    g.fillStyle = '#e8c66a'; g.beginPath(); g.ellipse(0, hy - 8, 23, 6, 0, 0, TAU); g.fill();
    rr(-10, hy - 20, 20, 13, 7); g.fill();
    g.fillStyle = '#ff4f8a'; g.fillRect(-10, hy - 11, 20, 3);
  } else if (look === 4) {   // a backwards cap
    g.fillStyle = '#3a6ee8'; g.beginPath(); g.arc(0, hy - 6, 12.5, Math.PI, TAU); g.fill();
    g.fillRect(-20, hy - 8, 10, 4);
  } else {                   // the combover
    g.strokeStyle = '#6b4a2a'; g.lineWidth = 2;
    for (let k = 0; k < 3; k++) { g.beginPath(); g.arc(4, hy + 2 + k * 2, 13, Math.PI * 1.15, Math.PI * 1.75); g.stroke(); }
  }
  // glasses, brows, mustache, mouth
  if (look === 0 || look === 3 || look === 4) {
    g.fillStyle = '#1a1a22'; rr(-4, hy - 4, 16, 6, 2); g.fill();
    g.fillStyle = 'rgba(120,200,255,0.6)'; g.fillRect(-1, hy - 3, 4, 1.5);
  } else {
    g.strokeStyle = '#2a2a2a'; g.lineWidth = 1.5;
    circle(1, hy - 1, 3.6); g.stroke(); circle(9, hy - 1, 3.6); g.stroke();
    g.fillStyle = '#222'; circle(2, hy - 1, 1.4); g.fill(); circle(10, hy - 1, 1.4); g.fill();
  }
  g.strokeStyle = '#3a2a1a'; g.lineWidth = 2;
  g.beginPath(); g.moveTo(-2, hy - 8); g.lineTo(4, hy - 6); g.moveTo(7, hy - 6); g.lineTo(12, hy - 8); g.stroke();
  if (look === 0 || look === 4 || look === 5) { g.fillStyle = '#6b4a2a'; rr(1, hy + 3, 11, 4, 2); g.fill(); }
  g.strokeStyle = '#6a2a2a'; g.lineWidth = 2;
  if (f.blowT > 0) { circle(7, hy + 8, 2.5); g.stroke(); }
  else { g.beginPath(); g.moveTo(3, hy + 8); g.lineTo(10, hy + 7); g.stroke(); }
  g.restore();
  // the leaf blower (modified, for legal reasons, to fire citations)
  g.save(); g.translate(dir * 8, -31 + gy); g.rotate(f.aim);
  if (Math.cos(f.aim) < 0) g.scale(1, -1);
  if (f.blowT > 0) g.translate(rnd(-1.2, 1.2), rnd(-1.2, 1.2));
  g.translate(f.flash > 0 ? -3 : 0, 0);
  g.fillStyle = '#8a8f9a'; g.fillRect(6, -3, 24, 6);
  g.fillStyle = '#5b6070'; rr(28, -5, 7, 10, 2); g.fill();
  g.fillStyle = '#ff8a1f'; rr(-10, -9, 18, 16, 4); g.fill();
  g.strokeStyle = '#6a3a0a'; g.lineWidth = 1.5; g.stroke();
  g.fillStyle = '#333'; g.fillRect(-6, -5, 8, 3);
  g.restore();
}

function drawTrapped(f, t) {
  const left = clamp(f.trapped / f.trapLen, 0, 1);
  const wig = f.wiggleT > 0 ? rnd(-3, 3) : 0;
  if (f.team === HOME) {
    const fy = -46 + Math.sin(t * 2.4 + f.x * 0.01) * 5;
    g.save(); g.translate(wig, fy);
    g.save(); g.rotate(Math.sin(t * 1.7 + f.y) * 0.5); g.translate(0, 30); g.scale(0.8, 0.8);
    drawHomeowner(f, t, Math.sin(t * 0.9 + f.x) > 0 ? 1 : -1);
    g.restore();
    g.drawImage(sprites.bubble, -44, -44, 88, 88);
    g.restore();
    ring(f, -46, 50, left);
  } else {
    g.save(); g.translate(wig, 0); g.rotate(Math.sin(t * 9) * 0.06);
    drawPatrol(f, t, 1);
    g.strokeStyle = '#d61f2c'; g.lineWidth = 7;
    for (const [y0, y1] of [[-60, -40], [-44, -24], [-28, -8], [-70, -12]]) {
      g.beginPath(); g.moveTo(-18, y0); g.lineTo(18, y1); g.stroke();
    }
    g.fillStyle = '#ffe14d'; g.font = `900 7px ${FONT}`; g.textAlign = 'center'; g.textBaseline = 'middle';
    // the citation itself, slapped on the front
    g.save(); g.translate(8, -34); g.rotate(0.18);
    g.fillStyle = '#fff8d6'; g.fillRect(-15, -19, 30, 38);
    g.fillStyle = '#d61f2c'; g.fillRect(-15, -19, 30, 7);
    g.fillStyle = 'rgba(0,0,0,0.35)'; for (let k = 0; k < 4; k++) g.fillRect(-11, -7 + k * 6, 22 - (k % 2) * 6, 2);
    g.strokeStyle = 'rgba(214,31,44,0.8)'; g.lineWidth = 2; circle(6, 10, 7); g.stroke();
    g.restore();
    g.restore();
    ring(f, -36, 46, left);
  }
}
function ring(f, y, r, left) {
  g.strokeStyle = 'rgba(255,255,255,0.75)'; g.lineWidth = 4; g.lineCap = 'round';
  g.beginPath(); g.arc(0, y, r, -Math.PI / 2, -Math.PI / 2 + TAU * left); g.stroke();
  g.lineCap = 'butt';
}

function drawFighter(f, t) {
  g.save(); g.translate(f.x, f.y);
  const team = TEAMS[f.team];
  // team ring under the feet
  g.strokeStyle = team.color; g.lineWidth = f.bot ? 3 : 5; g.globalAlpha = f.bot ? 0.75 : 1;
  g.beginPath(); g.ellipse(0, 1, 28, 10, 0, 0, TAU); g.stroke();
  g.globalAlpha = 1;
  if (f.spawnT > 0) { const s = back(1 - f.spawnT / 0.7); g.scale(s, s); }
  g.scale(1.25, 1.25);
  if (f.inv > 0 && f.trapped <= 0 && Math.floor(t * 14) % 2 === 0) g.globalAlpha = 0.5;
  if (f.trapped > 0) drawTrapped(f, t);
  else {
    const dir = Math.cos(f.aim) < 0 ? -1 : 1;
    if (f.hurtT > 0) g.translate(rnd(-2, 2), 0);
    if (f.team === PATROL) drawPatrol(f, t, dir); else drawHomeowner(f, t, dir);
  }
  g.restore();
}

function drawTag(f, t) {
  const y = f.y - (f.trapped > 0 ? (f.team === HOME ? 170 : 130) : 114);
  if (!f.bot) {
    g.font = `900 19px ${FONT}`;
    const w = Math.min(220, g.measureText(f.name).width) + 18;
    g.fillStyle = f.color; rr(f.x - w / 2, y - 13, w, 26, 13); g.fill();
    g.strokeStyle = TEAMS[f.team].color; g.lineWidth = 3; g.stroke();
    g.fillStyle = luminance(f.color) > 0.6 ? '#1a0a22' : '#ffffff';
    g.textAlign = 'center'; g.textBaseline = 'middle';
    g.fillText(f.name, f.x, y + 1, 210);
    if (f.auto) text('autopilot', f.x, y + 22, { size: 12, color: 'rgba(255,255,255,0.75)', lw: 3 });
  } else {
    text(f.name, f.x, y + 2, { size: 15, color: TEAMS[f.team].light, stroke: 'rgba(20,6,40,0.85)', lw: 4 });
  }
  if (f.fizz > 0 && f.trapped <= 0) {
    for (let k = 0; k < 3; k++) {
      const px = f.x - 16 + k * 16, py = y + (f.auto ? 38 : 22);
      if (f.team === HOME) {
        g.globalAlpha = k < f.fizz ? 1 : 0.25;
        g.drawImage(sprites.bubble, px - 7, py - 7, 14, 14);
      } else {
        g.fillStyle = k < f.fizz ? '#fff3b0' : 'rgba(255,255,255,0.25)'; g.fillRect(px - 5, py - 6, 10, 12);
        if (k < f.fizz) { g.fillStyle = '#d61f2c'; g.fillRect(px - 5, py - 6, 10, 3); }
      }
      g.globalAlpha = 1;
    }
  }
  if (f.quipT > 0 && f.trapped > 0) {
    const a = clamp(f.quipT / 0.3, 0, 1);
    g.globalAlpha = a;
    const str = f.team === PATROL ? `§ ${f.violation}` : f.quip;
    g.font = `900 17px ${FONT}`;
    const w = g.measureText(str).width + 22, qy = y - 36;
    g.fillStyle = f.team === PATROL ? '#fff3b0' : '#ffffff';
    rr(f.x - w / 2, qy - 16, w, 32, 10); g.fill();
    g.beginPath(); g.moveTo(f.x - 6, qy + 15); g.lineTo(f.x + 6, qy + 15); g.lineTo(f.x, qy + 25); g.closePath(); g.fill();
    g.fillStyle = f.team === PATROL ? '#c0182a' : '#2a1a40';
    g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText(str, f.x, qy + 1);
    g.globalAlpha = 1;
  }
}

function drawShots(G, t) {
  for (const s of G.shots) {
    g.fillStyle = 'rgba(0,0,0,0.2)'; g.beginPath(); g.ellipse(s.x, s.y + 2, 8, 3, 0, 0, TAU); g.fill();
  }
  for (const s of G.shots) {
    const z = 26 + Math.sin(s.age * 12 + s.seed * 6) * 3;
    if (s.kind === 'bubble') {
      const r = s.r * (1 + Math.sin(s.age * 20 + s.seed * 9) * 0.08);
      g.drawImage(sprites.bubble, s.x - r, s.y - z - r, r * 2, r * 2);
    } else {
      g.save(); g.translate(s.x, s.y - z); g.rotate(s.age * 14 + s.seed * 6);
      g.fillStyle = '#fffbe0'; g.fillRect(-10, -7, 20, 14);
      g.fillStyle = '#d61f2c'; g.fillRect(-10, -7, 20, 4);
      g.fillStyle = 'rgba(0,0,0,0.35)'; g.fillRect(-7, 0, 14, 1.5); g.fillRect(-7, 3.5, 10, 1.5);
      g.restore();
    }
  }
}

function drawFloaty(q, t) {
  const bob = Math.sin(q.t * 5 + q.spin) * 6;
  g.fillStyle = 'rgba(0,0,0,0.2)'; g.beginPath(); g.ellipse(q.x, q.y + 4, 30, 10, 0, 0, TAU); g.fill();
  g.save(); g.translate(q.x, q.y - 34 + bob); g.rotate(Math.sin(q.t * 3 + q.spin) * 0.25);
  if (q.vx < 0) g.scale(-1, 1);
  g.scale(2.3, 2.3);
  // an inflatable lawn flamingo, shiny
  g.fillStyle = q.hue < 0.5 ? '#ff6fbf' : '#ff8ad0';
  g.beginPath(); g.ellipse(0, 0, 14, 9, -0.15, 0, TAU); g.fill();
  g.lineCap = 'round'; g.strokeStyle = g.fillStyle; g.lineWidth = 5;
  g.beginPath(); g.moveTo(9, -4); g.quadraticCurveTo(16, -14, 8, -18); g.quadraticCurveTo(2, -22, 8, -26); g.stroke();
  circle(9, -26, 4.5); g.fill();
  g.fillStyle = '#222'; g.beginPath(); g.moveTo(12, -27); g.lineTo(18, -24); g.lineTo(12, -23); g.closePath(); g.fill();
  g.fillStyle = '#fff'; circle(9, -27.5, 1.4); g.fill();
  g.fillStyle = 'rgba(255,255,255,0.6)'; g.beginPath(); g.ellipse(-4, -4, 6, 2.5, -0.3, 0, TAU); g.fill();
  g.restore();
}

function drawDrops(G, t) {
  for (const d of G.drops) {
    const k = clamp(1 - d.h / 1150, 0, 1);
    // landing marker
    g.strokeStyle = TEAMS[d.team].color; g.lineWidth = 3; g.globalAlpha = 0.4 + k * 0.5;
    g.beginPath(); g.ellipse(d.x, d.y, 30 + k * 60, (30 + k * 60) * 0.38, 0, 0, TAU); g.stroke();
    g.globalAlpha = 1;
  }
  for (const d of G.drops) {
    const y = d.y - d.h - 40;
    g.save(); g.translate(d.x, y); g.rotate(Math.sin(d.t * 5 + d.spin) * 0.3);
    g.drawImage(d.team === PATROL ? sprites.pink : sprites.green, -50, -50, 100, 100);
    // a gift-wrapped crate
    g.fillStyle = d.team === PATROL ? '#ff4fd2' : '#6be24f'; rr(-26, -22, 52, 44, 6); g.fill();
    g.fillStyle = '#fff27a'; g.fillRect(-4, -22, 8, 44); g.fillRect(-26, -4, 52, 8);
    g.font = `36px ${FONT}`; g.textAlign = 'center'; g.textBaseline = 'middle';
    g.fillText(d.emoji, 0, -44);
    g.restore();
  }
}

function drawBlowers(G, t) {
  for (const f of G.fighters) {
    if (f.blowT <= 0 || f.trapped > 0) continue;
    g.save(); g.translate(f.x, f.y - 30); g.rotate(f.aim);
    const gr = g.createLinearGradient(0, 0, BLOW_RANGE, 0);
    gr.addColorStop(0, 'rgba(255,255,255,0.35)'); gr.addColorStop(1, 'rgba(255,255,255,0)');
    g.fillStyle = gr;
    g.beginPath(); g.moveTo(30, 0); g.arc(0, 0, BLOW_RANGE, -BLOW_ARC * 0.8, BLOW_ARC * 0.8); g.closePath(); g.fill();
    g.strokeStyle = 'rgba(255,255,255,0.5)'; g.lineWidth = 2;
    for (let k = 0; k < 4; k++) {
      const r = ((t * 3 + k * 0.25) % 1) * BLOW_RANGE, a = (k - 1.5) * 0.25;
      g.beginPath(); g.arc(0, 0, r, a - 0.12, a + 0.12); g.stroke();
    }
    g.restore();
    if (Math.random() < 0.6) {
      const an = f.aim + rnd(-0.4, 0.4), sp = rnd(300, 520);
      part({ x: f.x + Math.cos(f.aim) * 40, y: f.y - 30 + Math.sin(f.aim) * 40, vx: Math.cos(an) * sp, vy: Math.sin(an) * sp,
        kind: 'leaf', color: ['#ff8a1f', '#d9a21b', '#b5541c', '#7ac843'][Math.floor(rnd(0, 4))], size: rnd(5, 8), life: 0.7, drag: 2.5 });
    }
  }
}

function drawDashTrails(G) {
  for (const f of G.fighters) {
    if (f.dashT <= 0) continue;
    const c0 = Math.cos(f.dashDir), s0 = Math.sin(f.dashDir);
    g.globalCompositeOperation = 'lighter';
    g.strokeStyle = 'rgba(255,90,215,0.35)'; g.lineWidth = 34; g.lineCap = 'round';
    g.beginPath(); g.moveTo(f.x - c0 * 120, f.y - 30 - s0 * 120); g.lineTo(f.x, f.y - 30); g.stroke();
    g.globalCompositeOperation = 'source-over'; g.lineCap = 'butt';
    part({ x: f.x + rnd(-10, 10), y: f.y - rnd(10, 60), kind: Math.random() < 0.3 ? 'heart' : 'spark', color: GLITTER_COLS[Math.floor(rnd(0, 5))], size: rnd(4, 8), life: 0.6 });
  }
}

function drawTwinkles(G, t) {
  if (lowFx()) return;
  g.globalCompositeOperation = 'lighter';
  for (let k = 0; k < 90; k++) {
    const i = G.lawnIdx[(k * 7919 + Math.floor(t * 3) * 104729) % G.lawnIdx.length];
    if (G.cells[i] !== 1) continue;
    const x = (i % COLS + 0.5) * CELL + ((i * 37) % 17) - 8, y = (Math.floor(i / COLS) + 0.5) * CELL + ((i * 53) % 15) - 7;
    const a = Math.sin(t * 6 + i);
    if (a < 0.3) continue;
    g.fillStyle = `rgba(255,255,255,${a * 0.9})`;
    star4(g, x, y, 3 + a * 5); g.fill();
  }
  g.globalCompositeOperation = 'source-over';
}

function drawDisco(view, t) {
  const k = ease(view.discoT / 2);
  const bx = 960, by = -60 + k * 190;
  g.globalCompositeOperation = 'lighter';
  const cols = ['rgba(255,80,210,', 'rgba(80,230,255,', 'rgba(255,230,90,', 'rgba(140,255,120,'];
  for (let i = 0; i < 6; i++) {
    const a = Math.PI / 2 + Math.sin(t * 0.9 + i * 1.7) * 1.1;
    const gr = g.createLinearGradient(bx, by, bx + Math.cos(a) * 900, by + Math.sin(a) * 900);
    gr.addColorStop(0, cols[i % 4] + (0.32 * k) + ')'); gr.addColorStop(1, cols[i % 4] + '0)');
    g.fillStyle = gr;
    g.beginPath(); g.moveTo(bx, by);
    g.lineTo(bx + Math.cos(a - 0.07) * 1000, by + Math.sin(a - 0.07) * 1000);
    g.lineTo(bx + Math.cos(a + 0.07) * 1000, by + Math.sin(a + 0.07) * 1000); g.closePath(); g.fill();
  }
  g.globalCompositeOperation = 'source-over';
  g.strokeStyle = '#ddd'; g.lineWidth = 2; g.beginPath(); g.moveTo(bx, 100); g.lineTo(bx, by - 34); g.stroke();
  g.save(); g.beginPath(); g.arc(bx, by, 34, 0, TAU); g.clip();
  for (let yy = -34; yy < 34; yy += 8) for (let xx = -34; xx < 34; xx += 8) {
    const v = Math.sin(xx * 0.3 + yy * 0.2 + t * 7) * 0.5 + 0.5;
    g.fillStyle = `rgb(${150 + v * 105},${150 + v * 105},${170 + v * 85})`;
    g.fillRect(bx + xx, by + yy, 7, 7);
  }
  g.restore();
  g.drawImage(sprites.white, bx - 40, by - 40, 80, 80);
}

function drawBeams(dt) {
  for (const b of beams) {
    b.t += dt;
    const a = Math.sin(clamp(b.t / 1.2, 0, 1) * Math.PI);
    g.globalCompositeOperation = 'lighter';
    const gr = g.createLinearGradient(b.x - 40, 0, b.x + 40, 0);
    const col = b.team === PATROL ? '255,90,215' : '140,255,110';
    gr.addColorStop(0, `rgba(${col},0)`); gr.addColorStop(0.5, `rgba(${col},${0.55 * a})`); gr.addColorStop(1, `rgba(${col},0)`);
    g.fillStyle = gr; g.fillRect(b.x - 40, 0, 80, b.y + 10);
    g.globalCompositeOperation = 'source-over';
  }
  for (let i = beams.length - 1; i >= 0; i--) if (beams[i].t > 1.2) beams.splice(i, 1);
}

function drawParts(dt) {
  for (const p of parts) {
    p.t += dt;
    const d = Math.exp(-p.drag * dt);
    p.vx *= d; p.vy = p.vy * d + p.g * dt;
    p.x += p.vx * dt; p.y += p.vy * dt; p.rot += p.vr * dt;
    const a = 1 - p.t / p.life;
    if (a <= 0) continue;
    g.globalAlpha = Math.min(1, a * 1.5);
    g.fillStyle = p.color;
    switch (p.kind) {
      case 'spark': g.globalCompositeOperation = 'lighter'; star4(g, p.x, p.y, p.size * (0.6 + a)); g.fill(); g.globalCompositeOperation = 'source-over'; break;
      case 'square': g.save(); g.translate(p.x, p.y); g.rotate(p.rot); g.fillRect(-p.size / 2, -p.size / 2, p.size, p.size * 0.6); g.restore(); break;
      case 'heart': heartPath(g, p.x, p.y, p.size * 0.8); g.fill(); break;
      case 'paper': g.save(); g.translate(p.x, p.y); g.rotate(p.rot); g.fillRect(-p.size, -p.size * 0.7, p.size * 2, p.size * 1.4); g.fillStyle = '#d61f2c'; g.fillRect(-p.size, -p.size * 0.7, p.size * 2, p.size * 0.4); g.restore(); break;
      case 'tape': g.save(); g.translate(p.x, p.y); g.rotate(p.rot); g.fillRect(-p.size, -2, p.size * 2, 4); g.restore(); break;
      case 'grass': g.save(); g.translate(p.x, p.y); g.rotate(p.rot); g.fillRect(-1, -p.size, 2.5, p.size * 2); g.restore(); break;
      case 'leaf': g.save(); g.translate(p.x, p.y); g.rotate(p.rot); g.beginPath(); g.ellipse(0, 0, p.size, p.size * 0.5, 0, 0, TAU); g.fill(); g.restore(); break;
      case 'drop': circle(p.x, p.y, p.size * 0.5); g.fill(); break;
      case 'ring': g.strokeStyle = p.color; g.lineWidth = 4 * a; circle(p.x, p.y, p.size + (1 - a) * 70); g.stroke(); break;
      case 'smoke': circle(p.x, p.y, p.size * (1 + (1 - a) * 2)); g.fill(); break;
    }
  }
  g.globalAlpha = 1;
  for (let i = parts.length - 1; i >= 0; i--) if (parts[i].t >= parts[i].life) parts.splice(i, 1);
}

function drawTexts(dt) {
  for (const w of texts) {
    w.t += dt;
    const k = w.t / w.life;
    if (k >= 1) continue;
    const s = w.style === 'stamp' ? (w.t < 0.12 ? 2 - w.t / 0.12 : 1) : back(w.t / 0.25);
    g.save(); g.translate(w.x, w.y + w.vy * w.t); g.rotate(w.rot); g.scale(s, s);
    g.globalAlpha = k > 0.75 ? (1 - k) / 0.25 : 1;
    if (w.style === 'stamp') {
      g.font = `900 ${w.size}px ${FONT}`;
      const tw = g.measureText(w.str).width + 20;
      g.strokeStyle = w.color; g.lineWidth = 5; rr(-tw / 2, -w.size * 0.65, tw, w.size * 1.3, 6); g.stroke();
      text(w.str, 0, 2, { size: w.size, color: w.color, stroke: '#fff8e0', lw: 6 });
    } else text(w.str, 0, 0, { size: w.size, color: w.color });
    g.restore();
  }
  g.globalAlpha = 1;
  for (let i = texts.length - 1; i >= 0; i--) if (texts[i].t >= texts[i].life) texts.splice(i, 1);
}

// ---- HUD -----------------------------------------------------------------------------------
function lipsIcon(x, y, s) {
  g.fillStyle = LIP;
  g.beginPath();
  g.moveTo(x - 14 * s, y);
  g.quadraticCurveTo(x - 7 * s, y - 10 * s, x, y - 4 * s);
  g.quadraticCurveTo(x + 7 * s, y - 10 * s, x + 14 * s, y);
  g.quadraticCurveTo(x, y + 12 * s, x - 14 * s, y);
  g.fill();
  g.strokeStyle = '#8a0f3a'; g.lineWidth = 1.5 * s; g.beginPath(); g.moveTo(x - 12 * s, y); g.quadraticCurveTo(x, y + 3 * s, x + 12 * s, y); g.stroke();
}
function houseIcon(x, y, s) {
  g.fillStyle = '#efe3c3'; g.fillRect(x - 10 * s, y - 4 * s, 20 * s, 14 * s);
  g.fillStyle = '#c0533a'; g.beginPath(); g.moveTo(x - 14 * s, y - 3 * s); g.lineTo(x, y - 15 * s); g.lineTo(x + 14 * s, y - 3 * s); g.closePath(); g.fill();
  g.fillStyle = '#3a6ee8'; g.fillRect(x - 3 * s, y + 2 * s, 6 * s, 8 * s);
}
function crown(x, y, s, t) {
  y += Math.sin(t * 5) * 1.5;
  g.fillStyle = '#ffd23f';
  g.beginPath(); g.moveTo(x - 12 * s, y + 6 * s); g.lineTo(x - 13 * s, y - 6 * s); g.lineTo(x - 6 * s, y); g.lineTo(x, y - 9 * s);
  g.lineTo(x + 6 * s, y); g.lineTo(x + 13 * s, y - 6 * s); g.lineTo(x + 12 * s, y + 6 * s); g.closePath(); g.fill();
  g.strokeStyle = '#8a5a00'; g.lineWidth = 1.5; g.stroke();
}

function drawHud(G, view, t, dt) {
  const p0 = G.counts[1] / G.lawn, p1 = G.counts[2] / G.lawn;
  shownP[0] += (p0 - shownP[0]) * Math.min(1, dt * 4);
  shownP[1] += (p1 - shownP[1]) * Math.min(1, dt * 4);
  const x0 = 560, x1 = 1360, y0 = 12, h = 98;
  g.fillStyle = 'rgba(18,6,40,0.8)'; rr(x0, y0, x1 - x0, h, 24); g.fill();
  g.strokeStyle = 'rgba(255,255,255,0.18)'; g.lineWidth = 2; g.stroke();
  lipsIcon(x0 + 36, y0 + 30, 1.1);
  text('SEXY PATROL', x0 + 60, y0 + 31, { size: 24, color: TEAMS[0].color, align: 'left', italic: true });
  houseIcon(x1 - 36, y0 + 30, 1.1);
  text('HOMEOWNERS', x1 - 60, y0 + 31, { size: 24, color: TEAMS[1].color, align: 'right' });
  // the timer
  let clock = 'WARM-UP', urgent = false;
  if (view.mode === 'count' || view.mode === 'fight') {
    const s = Math.max(0, Math.ceil(view.left));
    clock = `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
    urgent = view.mode === 'fight' && s <= 10;
  } else if (view.mode === 'final' || view.mode === 'over') clock = 'TIME!';
  const ps = urgent ? 1 + Math.max(0, Math.sin(t * Math.PI * 2)) * 0.12 : 1;
  g.save(); g.translate(960, y0 + 31); g.scale(ps, ps);
  text(clock, 0, 0, { size: clock.length > 5 ? 24 : 32, color: urgent ? '#ff5a5a' : '#ffffff' });
  g.restore();
  // the tug-of-war bar: pink from the left, green from the right, scruffy lawn in between
  const bx = x0 + 22, bw = x1 - x0 - 44, by = y0 + 56, bh = 32;
  g.save(); rr(bx, by, bw, bh, 16); g.clip();
  g.fillStyle = mainPats.dry; g.fillRect(bx, by, bw, bh);
  const w0 = bw * shownP[0], w1 = bw * shownP[1];
  g.fillStyle = mainPats.glitter; g.fillRect(bx, by, w0, bh);
  g.fillStyle = mainPats.mowed; g.fillRect(bx + bw - w1, by, w1, bh);
  g.fillStyle = 'rgba(255,255,255,0.18)'; g.fillRect(bx, by, bw, bh * 0.35);
  g.restore();
  g.strokeStyle = 'rgba(255,255,255,0.7)'; g.lineWidth = 2.5; rr(bx, by, bw, bh, 16); g.stroke();
  g.strokeStyle = 'rgba(255,255,255,0.5)'; g.lineWidth = 2; g.setLineDash([4, 4]);
  g.beginPath(); g.moveTo(bx + bw / 2, by - 3); g.lineTo(bx + bw / 2, by + bh + 3); g.stroke(); g.setLineDash([]);
  text(`${Math.round(shownP[0] * 100)}%`, bx + 12, by + bh / 2 + 1, { size: 22, align: 'left' });
  text(`${Math.round(shownP[1] * 100)}%`, bx + bw - 12, by + bh / 2 + 1, { size: 22, align: 'right' });
  text('FABULOUSNESS', bx + 8, y0 + h + 14, { size: 13, color: TEAMS[0].light, align: 'left', lw: 4 });
  text('PROPERTY VALUES', bx + bw - 8, y0 + h + 14, { size: 13, color: TEAMS[1].light, align: 'right', lw: 4 });
  if (view.mode !== 'demo' && Math.abs(p0 - p1) > 0.005) {
    if (p0 > p1) crown(x0 + 36, y0 + 13, 0.75, t); else crown(x1 - 36, y0 + 13, 0.75, t);
  }
}

function drawFeed(G, t) {
  const items = G.feed.filter(e => G.clock - e.t < 6).slice(-5);
  let y = 26;
  for (const e of items) {
    const age = G.clock - e.t;
    const a = clamp(Math.min(age / 0.2, (6 - age) / 0.6), 0, 1);
    const segs = [];
    const nm = f => [f.name, TEAMS[f.team].color];
    if (e.kind === 'bubble') segs.push(e.by ? nm(e.by) : ['A care package', '#ffffff'], [' bubbled ', '#ffffff'], nm(e.f));
    else if (e.kind === 'cite') segs.push(e.by ? nm(e.by) : ['A care package', '#ffffff'], [' cited ', '#ffffff'], nm(e.f), [`: ${e.text}`, '#fff3b0']);
    else if (e.kind === 'rescue') segs.push(nm(e.by), [' rescued ', '#ffffff'], nm(e.f));
    else if (e.kind === 'join') segs.push(nm(e.f), [` joined the ${e.f.team === PATROL ? 'Sexy Patrol' : 'Homeowners'}!`, '#ffffff']);
    else if (e.kind === 'note') segs.push([e.text, e.color ?? '#ffffff']);
    g.font = `900 19px ${FONT}`;
    let w = 0; for (const [s] of segs) w += g.measureText(s).width;
    g.globalAlpha = a;
    g.fillStyle = 'rgba(18,6,40,0.75)'; rr(20, y - 16, w + 46, 32, 16); g.fill();
    const icon = e.kind === 'bubble' ? 'bubble' : e.kind === 'cite' ? 'cite' : e.kind === 'rescue' ? 'heart' : 'star';
    if (icon === 'bubble') g.drawImage(sprites.bubble, 28, y - 10, 20, 20);
    else if (icon === 'cite') { g.fillStyle = '#fff8d6'; g.fillRect(31, y - 9, 14, 18); g.fillStyle = '#d61f2c'; g.fillRect(31, y - 9, 14, 5); }
    else if (icon === 'heart') { g.fillStyle = '#ff4f8a'; heartPath(g, 38, y, 7); g.fill(); }
    else { g.fillStyle = '#ffd23f'; star4(g, 38, y, 9); g.fill(); }
    let x = 54;
    g.textAlign = 'left'; g.textBaseline = 'middle';
    for (const [s, col] of segs) { g.fillStyle = col; g.fillText(s, x, y + 1); x += g.measureText(s).width; }
    g.globalAlpha = 1;
    y += 38;
  }
}

function drawBanner(view, t) {
  const b = view.banner;
  if (!b) return;
  const k = b.t / b.dur;
  if (k >= 1) return;
  const s = back(b.t / 0.3) * (b.big ? 1 : 1);
  const a = k > 0.8 ? (1 - k) / 0.2 : 1;
  g.save(); g.translate(960, b.y ?? 470); g.scale(s, s); g.globalAlpha = a;
  if (b.glow) g.drawImage(b.glow, -420, -160, 840, 320);
  text(b.text, 0, 0, { size: b.size ?? 120, color: b.color ?? '#ffffff', lw: (b.size ?? 120) * 0.14, italic: b.italic });
  if (b.sub) text(b.sub, 0, (b.size ?? 120) * 0.62 + 10, { size: 32, color: '#ffffff' });
  g.restore();
  g.globalAlpha = 1;
}

// ---- the frame -----------------------------------------------------------------------------
export function render(G, view, t, dt) {
  const k = Math.min(c.width / W, c.height / H);
  const ox = (c.width - W * k) / 2, oy = (c.height - H * k) / 2;
  const dpr = c.dpr;
  buildBg({ k: k * dpr, ox: ox * dpr, oy: oy * dpr });
  g.setTransform(1, 0, 0, 1, 0, 0);
  g.drawImage(bg, 0, 0);
  shake *= Math.exp(-dt * 8);
  const sx = shake > 0.3 ? rnd(-shake, shake) : 0, sy = shake > 0.3 ? rnd(-shake, shake) : 0;
  g.setTransform(k * dpr, 0, 0, k * dpr, (ox + sx * k) * dpr, (oy + sy * k) * dpr);

  drawDebris(t, dt);
  if (G.allDirty) resetTerritory(G);
  for (const i of G.dirty) drawCell(i, G.cells[i]);
  G.dirty.length = 0;

  g.drawImage(island, 0, 0);
  g.drawImage(terr, 0, 0);
  drawTwinkles(G, t);
  g.strokeStyle = 'rgba(60,40,20,0.5)'; g.lineWidth = 12; g.stroke(lawnPath);
  g.strokeStyle = '#efe6d2'; g.lineWidth = 7; g.stroke(lawnPath);
  drawLawnTrim(t);
  if (view.disco) drawDisco(view, t);
  drawBeams(dt);

  // shadows, then everything standing on the lawn, sorted by depth
  g.fillStyle = 'rgba(0,0,0,0.28)';
  for (const f of G.fighters) {
    const lift = f.trapped > 0 && f.team === HOME ? 0.6 : 1;
    g.beginPath(); g.ellipse(f.x, f.y, 22 * lift, 8 * lift, 0, 0, TAU); g.fill();
  }
  const list = [];
  for (const o of OBST) list.push({ y: o.y + (o.kind === 'ship' || o.kind === 'house' ? 20 : 0), draw: () => drawObstacle(o, t) });
  for (const f of G.fighters) list.push({ y: f.y, draw: () => drawFighter(f, t) });
  for (const q of G.floaties) list.push({ y: q.y, draw: () => drawFloaty(q, t) });
  list.sort((a, b) => a.y - b.y);
  drawDashTrails(G);
  for (const it of list) it.draw();
  drawBlowers(G, t);
  drawShots(G, t);
  for (const f of G.fighters) drawTag(f, t);
  drawDrops(G, t);
  drawParts(dt);
  drawTexts(dt);

  g.setTransform(k * dpr, 0, 0, k * dpr, ox * dpr, oy * dpr);
  drawHud(G, view, t, dt);
  drawFeed(G, t);
  drawBanner(view, t);
  if (view.flash > 0) {
    g.fillStyle = view.flashColor ?? '#fff'; g.globalAlpha = view.flash;
    g.fillRect(0, 0, W, H); g.globalAlpha = 1;
  }
}

export { sprites, points };
