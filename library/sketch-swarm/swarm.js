// Sketch Swarm: doodles drawn on phones come alive and swim around the big screen.
//
// The controller (controller.html) sends { type: 'creature', strokes: [[x, y, x, y, …], …] }
// with points in 0..1. Each drawing becomes a creature with one of four personalities.
import vn from '/sdk/vibenight.js';
import { makeDoodles } from './doodles.js';

const c = vn.canvas({ background: '#04101f' });
const ctx = c.ctx;
const rand = Math.random;
const TAU = Math.PI * 2;
const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));
const easeOutBack = x => 1 + 2.7 * (x - 1) ** 3 + 1.7 * (x - 1) ** 2;
const easeInOut = x => x < 0.5 ? 2 * x * x : 1 - (-2 * x + 2) ** 2 / 2;

const MAX_CREATURES = 40;    // the oldest retires when a new one arrives
const MAX_PER_PLAYER = 5;    // the same per player, so one phone can't flood the pond
const SEEDS_GIVE_WAY = 8;    // once this many player creatures swim, built-in doodles start leaving
const MAX_POINTS = 600;      // the controller sends ≤ 300; anything past this is dropped
const MAX_STROKES = 60;
const COOLDOWN = 1.2;        // seconds between releases from one player

const KINDS = {
  swimmer: { label: 'graceful swimmer', amp: 0.08, waves: 0.9, freq: 1.5 },
  darter:  { label: 'speedy darter',    amp: 0.05, waves: 1.1, freq: 2.4 },
  drifter: { label: 'dreamy drifter',   amp: 0,    waves: 0,   freq: 1.0 },
  hopper:  { label: 'bouncy hopper',    amp: 0.025, waves: 1,  freq: 2.8 },
};

let creatures = [];
let nextId = 1;
const lastRelease = new Map();   // player id → time of their last creature
let W = 0, H = 0, S = 1, floorY = 0, crowd = 1;
let time = 0, ending = false, fadeOut = 0, lastReact = -1, lastReactSound = -1;
const ambient = [];   // rising background bubbles { fx, y, r, vy, ph }
const fx = [];        // rings, hearts, puffs of bubbles
const notes = [];     // top-centre announcements

function layout() {
  W = c.width; H = c.height;
  S = Math.max(0.35, Math.min(W / 1920, H / 1080));
  floorY = H - 70 * S - 8;
  const alive = creatures.reduce((n, k) => n + (k.leaving ? 0 : 1), 0);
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

function makeCreature({ strokes, color, name, kind = null, owner = null, x, y }) {
  const n = normalise(strokes);
  return {
    id: nextId++, owner, color, kind: kind ?? pickKind(n.w / Math.max(0.05, n.h)),
    name: String(name ?? '').slice(0, 18),
    strokes: n.strokes, w: n.w, h: n.h,
    x, y, vx: (rand() - 0.5) * 80, vy: 0,
    sizeMul: 0.85 + rand() * 0.3, speedMul: 0.75 + rand() * 0.5,
    heading: rand() * TAU, dir: rand() < 0.5 ? -1 : 1, face: rand() < 0.5 ? -1 : 1,
    phase: rand() * 10, tilt: 0, timer: rand() * 2,
    grow: 0, leaving: 0, flash: owner ? 3 : 0, bubbleIn: 2 + rand() * 5,
    squash: 0, onFloor: false, spinT: null, puffT: null, giggle: 0, dead: 0, flip: 1, fire: 0,
    tagW: 0, tagFont: 0,
  };
}

const sizeOf = k => 165 * S * k.sizeMul * crowd;

function retire(k) {
  if (k.leaving) return;
  k.leaving = 0.001;
  const size = sizeOf(k);
  for (let i = 0; i < 8; i++) {
    fx.push({ type: 'bubble', x: k.x + (rand() - 0.5) * size * 0.6, y: k.y + (rand() - 0.5) * size * 0.4,
      vx: (rand() - 0.5) * 40, vy: -60 - rand() * 80, r: 3 + rand() * 6, life: 1.2 + rand() * 0.8, color: k.color });
  }
}

function release(p, strokes) {
  const k = makeCreature({ strokes, color: p.color, name: p.name, owner: p.id,
    x: W * (0.22 + rand() * 0.56), y: H * (0.3 + rand() * 0.32) });
  creatures.push(k);
  fx.push({ type: 'ring', x: k.x, y: k.y, r: 10, life: 1, color: k.color });
  fx.push({ type: 'ring', x: k.x, y: k.y, r: 0, life: 1.3, color: '#ffffff' });

  const alive = creatures.filter(o => !o.leaving);
  const mine = alive.filter(o => o.owner === p.id);
  if (mine.length > MAX_PER_PLAYER) retire(mine[0]);
  const fromPlayers = alive.filter(o => o.owner).length;
  const seed = alive.find(o => !o.owner && !o.leaving);
  if (seed && fromPlayers > SEEDS_GIVE_WAY) retire(seed);
  const still = creatures.filter(o => !o.leaving);
  if (still.length > MAX_CREATURES) retire(still[0]);

  notes.push({ text: `${k.name || 'Someone'} released a ${KINDS[k.kind].label}`, color: k.color, life: 4 });
  if (notes.length > 3) notes.shift();
  vn.tone(240, 0.2, { type: 'sine', gain: 0.12, slide: 700 });
  vn.tone(520, 0.14, { type: 'sine', gain: 0.07, slide: 1040, when: 0.09 });
  return k;
}

// Phones are untrusted: keep only finite numbers, clamp, and cap the size.
function cleanStrokes(raw) {
  if (!Array.isArray(raw)) return null;
  const out = [];
  let total = 0;
  for (const s of raw.slice(0, MAX_STROKES)) {
    if (!Array.isArray(s)) continue;
    const pts = [];
    for (let i = 0; i + 1 < s.length && total < MAX_POINTS; i += 2) {
      const x = Number(s[i]), y = Number(s[i + 1]);
      if (!Number.isFinite(x) || !Number.isFinite(y)) continue;
      pts.push(clamp(x, 0, 1), clamp(y, 0, 1));
      total++;
    }
    if (pts.length >= 2) out.push(pts);
  }
  return total >= 2 ? out : null;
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

  if (k.dead > 0) {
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
      if (k.timer <= 0 && k.dead <= 0) {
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
  const path = new Path2D();
  for (const s of k.strokes) {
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
  }
  return path;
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
  const path = creaturePath(k, size);
  const lw = Math.max(2, size * 0.022);
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  if (k.flash > 0 || k.fire > 0) {
    ctx.globalAlpha = alpha * Math.min(0.35, Math.max(k.flash, k.fire) * 0.18);
    ctx.strokeStyle = k.fire > 0 ? '#ffb347' : k.color;
    ctx.lineWidth = lw * 7;
    ctx.stroke(path);
  }
  ctx.strokeStyle = k.color;
  ctx.globalAlpha = alpha * 0.25;
  ctx.lineWidth = lw * 3.4;
  ctx.stroke(path);
  ctx.globalAlpha = alpha;
  ctx.lineWidth = lw;
  ctx.stroke(path);
  ctx.globalAlpha = alpha * 0.5;
  ctx.strokeStyle = '#ffffff';
  ctx.lineWidth = lw * 0.35;
  ctx.stroke(path);
  ctx.restore();
}

const fadeIn = k => Math.min(1, k.grow * 3);

function drawTag(k) {
  if (!k.name || k.grow < 0.4 || k.leaving > 0.5) return;
  const size = sizeOf(k);
  const font = Math.round(Math.max(11, 17 * S));
  ctx.font = `${k.owner ? 700 : 'italic 600'} ${font}px system-ui, sans-serif`;
  if (k.tagFont !== font) { k.tagFont = font; k.tagW = ctx.measureText(k.name).width; }
  const halfH = k.h * size / 2 * (k.tagScale ?? 1);
  let y = k.y + halfH + font * 0.95 + 4;
  if (y > floorY - font * 0.6) y = k.y - halfH - font * 0.95 - 4;
  const w = k.tagW + font * 1.1, h = font * 1.5;
  ctx.globalAlpha = 1 - k.leaving * 2;
  ctx.beginPath();
  ctx.roundRect(k.x - w / 2, y - h / 2, w, h, h / 2);
  ctx.fillStyle = 'rgba(4, 10, 26, 0.72)';
  ctx.fill();
  if (k.owner) {
    ctx.strokeStyle = k.color;
    ctx.lineWidth = 1.5;
    ctx.stroke();
  }
  ctx.fillStyle = k.owner ? k.color : 'rgba(200, 216, 240, 0.7)';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(k.name, k.x, y + 1);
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
  ctx.fillText('Draw a creature on your phone, then tap Release!', 28 * S, 24 * S);
  ctx.font = `600 ${Math.round(f * 0.7)}px system-ui, sans-serif`;
  ctx.fillStyle = 'rgba(180, 205, 235, 0.7)';
  const n = creatures.filter(k => !k.leaving).length;
  ctx.fillText(`${n} creatures in the pond${players ? ` · ${players} artist${players === 1 ? '' : 's'}` : ''}`, 28 * S, 24 * S + f * 1.3);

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
    const k = makeCreature({ strokes: d.strokes, color: vn.palette[(i * 5 + 1) % vn.palette.length], name: d.name, kind: d.kind,
      x: W * (0.1 + (i + 0.5) / doodles.length * 0.8), y: H * (0.25 + rand() * 0.45) });
    k.grow = 1;
    k.sizeMul *= 0.85;   // a touch smaller than the drawings people send
    creatures.push(k);
  });
}

vn.onJoin(p => vn.toPhone(p.id, { text: 'Draw a creature, then tap Release!' }));

vn.onInput((p, input) => {
  if (input.type !== 'custom' || !input.data || input.data.type !== 'creature') return;
  const strokes = cleanStrokes(input.data.strokes);
  if (!strokes) { vn.toPhone(p.id, { text: 'Draw a little more, then Release!' }); return; }
  if (time - (lastRelease.get(p.id) ?? -99) < COOLDOWN) { vn.toPhone(p.id, { text: 'One at a time! Try again in a second.' }); return; }
  lastRelease.set(p.id, time);
  const k = release(p, strokes);
  vn.toPhone(p.id, { text: `Your creature is swimming! It's a ${KINDS[k.kind].label}.` });
  vn.vibrate(p.id, 60);
});

vn.onEnd(() => { ending = true; });

vn.loop(dt => {
  time += dt;
  layout();
  drawBackground(time, dt);
  drawFloor(time);
  for (const k of creatures) update(k, dt);
  creatures = creatures.filter(k => k.leaving < 1);
  for (const k of creatures) drawCreature(k);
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
