// Fighters: the roster, poses, IK skeletons, hair physics and a small software rasteriser
// that paints each fighter into a palette-indexed grid, then adds a dark outline, a neon
// rim light (pink from the left, cyan from the right) and writes crisp pixels to a canvas.
import { hex } from './font.js';

export const FLOOR = 234;            // buffer y of the rooftop floor (fighters' feet)
export const K = 1.2;                // fighter scale: poses and shapes are authored at 1, drawn at K
const GW = 240, GH = 224, OX = 120, OY = 198;   // sprite grid and where the feet sit in it

// body proportions (buffer px)
const B = { T: 25 * K, NK: 3 * K, HR: 7 * K, UA: 14 * K, FA: 13 * K, TH: 21 * K, SH: 21 * K };

// ---- the roster: original, fabulous, a little ridiculous ---------------------------------------
const SKIN = {
  light: ['#d98b73', '#f2b896', '#ffdcc4'], tan: ['#b8714f', '#d99a6c', '#f2c296'],
  olive: ['#946640', '#bf8a5a', '#dcab7c'], brown: ['#6e4127', '#97623c', '#bb875c'],
  deep: ['#45261a', '#6b4029', '#91603f'],
};
export const ROSTER = [
  { name: 'ROXY BLAZE', skin: SKIN.tan, hair: ['#9e1230', '#ea3a2c', '#ffa03d'], hairStyle: 'mane',
    top: ['#141018', '#2b2232', '#4d4060'], legs: ['#141018', '#231c2a', '#3a3046'], boots: ['#8a0c22', '#d81e3a', '#ff6a6a'],
    trim: '#ff4a2a', build: 'f', special: { name: 'INFERNO STRUT', type: 'rush', fx: 'flame' },
    quotes: ['FEEL THE HEAT, BABE.', "HOT? I'M SCORCHING."] },
  { name: 'DUKE LUSTRE', skin: SKIN.light, hair: ['#a8701a', '#f0c040', '#fff2a8'], hairStyle: 'long',
    top: ['#a9a2c0', '#ece8f6', '#ffffff'], legs: ['#a9a2c0', '#dcd6ec', '#ffffff'], boots: ['#8a5a10', '#e0a828', '#fff080'],
    trim: '#f0c040', build: 'm', glasses: true, special: { name: 'GILDED GUST', type: 'shot', fx: 'gold' },
    quotes: ['GOLD NEVER GOES OUT OF STYLE.', "DON'T STARE. OKAY, STARE."] },
  { name: 'OPAL NOVA', sleeves: 'none', skin: SKIN.deep, hair: ['#6a4aa8', '#b49aff', '#eee2ff'], hairStyle: 'long',
    top: ['#7c82a8', '#c6cbe8', '#ffffff'], legs: ['#7c82a8', '#b0b6d8', '#eef0ff'], boots: ['#5a3a9a', '#9a6aff', '#d8c0ff'],
    trim: '#b49aff', build: 'f', sequins: true, special: { name: 'DIAMOND DAZZLE', type: 'shot', fx: 'diamond' },
    quotes: ['SHINE BRIGHT OR GO HOME.', 'DIAMONDS ARE FOREVER. SO IS THIS LOOK.'] },
  { name: 'VELVET VANCE', skin: SKIN.olive, hair: ['#2a1238', '#5a2a6e', '#a066c4'], hairStyle: 'wavy',
    top: ['#560a1e', '#981836', '#d4405a'], legs: ['#120c16', '#221a28', '#3c3046'], boots: ['#120c16', '#2a2030', '#4a4058'],
    trim: '#ff5a7a', build: 'm', vneck: true, special: { name: 'ROSE RUSH', type: 'rush', fx: 'rose' },
    quotes: ['SMOOTH AS VELVET, SHARP AS THORNS.', 'EVERY ROSE HAS ITS ROOFTOP.'] },
  { name: 'KIKI CHROME', skin: SKIN.light, hair: ['#0a8a86', '#22e6d4', '#baffff'], hairStyle: 'pony',
    top: ['#66788e', '#b2c4da', '#f2faff'], legs: ['#381a6a', '#6a30c2', '#9c64f4'], boots: ['#9aa6c0', '#eef2ff', '#ffffff'],
    trim: '#22e6d4', build: 'f', special: { name: 'CHROME CYCLONE', type: 'rise', fx: 'chrome' },
    quotes: ['SPIN CYCLE: COMPLETE.', "CHROME DON'T CRACK."] },
  { name: 'JUNO JETT', sleeves: 'none', skin: SKIN.brown, hair: ['#1a2470', '#3a5ae6', '#a4b8ff'], hairStyle: 'curls',
    top: ['#18123e', '#2c287a', '#5a56c4'], legs: ['#18123e', '#2c287a', '#5a56c4'], boots: ['#8a92b0', '#dde2f4', '#ffffff'],
    trim: '#ffe070', build: 'f', stars: true, special: { name: 'STARFALL HEEL', type: 'rise', fx: 'star' },
    quotes: ['THE STARS CAME OUT FOR ME.', "NIGHT SHIFT? I'M THE MAIN EVENT."] },
  { name: 'MARCO MIRAGE', sleeves: 'short', skin: SKIN.tan, hair: ['#84849c', '#d2d2e4', '#ffffff'], hairStyle: 'long',
    top: ['#46186a', '#7a30b2', '#b474f4'], legs: ['#120c16', '#221a28', '#3c3046'], boots: ['#120c16', '#2a2030', '#4a4058'],
    trim: '#ff7ad8', build: 'm', vneck: true, special: { name: 'MIRAGE KISS', type: 'shot', fx: 'kiss' },
    quotes: ['MWAH. YOU ARE WELCOME.', 'WAS I EVEN THERE? MIRAGE, DARLING.'] },
  { name: 'LOLA LUXE', sleeves: 'none', skin: SKIN.brown, hair: ['#a81e66', '#ff4fa8', '#ffb6de'], hairStyle: 'mane',
    top: ['#9a6a10', '#e2b232', '#fff286'], legs: ['#9a6a10', '#d6a42a', '#f8e070'], boots: ['#a81e66', '#ff4fa8', '#ffb6de'],
    trim: '#ff4fa8', build: 'f', sequins: true, special: { name: 'LUXE LIFT', type: 'rise', fx: 'gold' },
    quotes: ['VOLUME IS A LIFESTYLE.', 'LUXURY HITS DIFFERENT.'] },
];

const HAIR = {
  mane: { n: 10, seg: 4.6, r0: 8.2, r1: 3.0, curl: 2.0, stiff: 0.05, cap: 2.6 },
  long: { n: 12, seg: 4.4, r0: 5.8, r1: 1.8, curl: 0.5, stiff: 0.055, cap: 1.8 },
  wavy: { n: 11, seg: 4.4, r0: 6.4, r1: 2.2, curl: 1.8, stiff: 0.055, cap: 2.0 },
  pony: { n: 10, seg: 4.4, r0: 4.6, r1: 1.8, curl: 0.6, stiff: 0.065, high: true, cap: 1.4 },
  curls: { n: 9, seg: 4.6, r0: 8.8, r1: 4.0, curl: 2.8, stiff: 0.05, cap: 3.0 },
};
for (const h of Object.values(HAIR)) { h.seg *= K; h.r0 *= K; h.r1 *= K; h.curl *= K; h.cap *= K; }

// ---- palette slots ------------------------------------------------------------------------------
const P = {
  OUT: 1, OUTL: 2, OUTR: 3, SKIN: 4, HAIR: 7, TOP: 10, LEGS: 13, BOOTS: 16, ACC: 19,
  WHITE: 22, LIPS: 23, DARK: 24, GLINT: 25, RIML: 26, RIMR: 27, BLUSH: 28, TRIM: 29, AURA: 30,
};
const ramp = base => [base, base + 1, base + 2];
const RAMP = { skin: ramp(P.SKIN), hair: ramp(P.HAIR), top: ramp(P.TOP), legs: ramp(P.LEGS), boots: ramp(P.BOOTS), acc: ramp(P.ACC) };

function rgba(h, a = 255) {
  const [r, g, b] = hex(h);
  return ((a << 24) | (b << 16) | (g << 8) | r) >>> 0;
}
function mixHex(a, b, k) {
  const pa = hex(a), pb = hex(b);
  return '#' + pa.map((v, i) => Math.round(v + (pb[i] - v) * k).toString(16).padStart(2, '0')).join('');
}
function shadeHex(h, k) {
  const c = hex(h).map(v => Math.max(0, Math.min(255, Math.round(k > 0 ? v + (255 - v) * k : v * (1 + k)))));
  return '#' + c.map(v => v.toString(16).padStart(2, '0')).join('');
}

export function makePalette(ch, accent) {
  const pal = new Uint32Array(32);
  const put = (i, cols) => cols.forEach((c, j) => { pal[i + j] = rgba(c); });
  pal[P.OUT] = rgba('#12061e');
  pal[P.OUTL] = rgba('#5a0c52');
  pal[P.OUTR] = rgba('#0c3a5a');
  put(P.SKIN, ch.skin); put(P.HAIR, ch.hair); put(P.TOP, ch.top); put(P.LEGS, ch.legs); put(P.BOOTS, ch.boots);
  put(P.ACC, [shadeHex(accent, -0.35), accent, shadeHex(accent, 0.45)]);
  pal[P.WHITE] = rgba('#ffffff');
  pal[P.LIPS] = rgba('#d8285a');
  pal[P.DARK] = rgba('#1a0a24');
  pal[P.GLINT] = rgba('#9ff8ff');
  pal[P.RIML] = rgba('#ff5cc8');
  pal[P.RIMR] = rgba('#5cf2ff');
  pal[P.BLUSH] = rgba(mixHex(ch.skin[1], '#ff4a78', 0.45));
  pal[P.TRIM] = rgba(ch.trim);
  pal[P.AURA] = rgba('#ffffff');
  return pal;
}

// ---- poses --------------------------------------------------------------------------------------
// hands: [fwd, up, elbow] relative to the shoulder; feet: [fwd, up] relative to the feet origin.
// elbow preference: 'd' down, 'b' back, 'u' up, 'f' forward.
const pose = (o) => ({ hip: 40, hx: 0, lean: 0.05, head: 0, spin: 0, hands: [[11, 3, 'd'], [-5, -19, 'b']], feet: [[10, 0], [-9, 0]], ...o });
export const POSES = {
  idle: pose({}),
  guard: pose({ hands: [[12, 4, 'd'], [7, 9, 'd']] }),
  crouch: pose({ hip: 27, lean: 0.25, hands: [[12, 3, 'd'], [8, 7, 'd']], feet: [[12, 0], [-10, 0]] }),
  jump: pose({ hip: 40, lean: 0.05, hands: [[8, 10, 'd'], [-6, 12, 'b']], feet: [[8, 16], [-6, 20]] }),
  jab0: pose({ lean: 0.08, hands: [[4, 3, 'd'], [7, 9, 'd']] }),
  jab: pose({ lean: 0.18, hands: [[27, 3, 'd'], [6, 8, 'd']], feet: [[12, 0], [-9, 0]] }),
  jab2: pose({ lean: 0.22, hands: [[8, 6, 'd'], [27, 4, 'd']], feet: [[12, 0], [-9, 0]] }),
  hook0: pose({ lean: -0.05, hands: [[-6, 4, 'b'], [8, 9, 'd']] }),
  hook: pose({ lean: 0.34, head: 0.1, hands: [[24, 8, 'd'], [2, 6, 'd']], feet: [[13, 0], [-10, 0]] }),
  upper0: pose({ hip: 30, lean: 0.25, hands: [[6, -6, 'd'], [8, 8, 'd']], feet: [[12, 0], [-10, 0]] }),
  upper: pose({ hip: 43, lean: -0.08, head: -0.2, hands: [[10, 26, 'f'], [4, 6, 'd']], feet: [[8, 3], [-8, 0]] }),
  kick0: pose({ lean: -0.1, hands: [[8, 6, 'd'], [-10, 6, 'b']], feet: [[14, 14], [-6, 0]] }),
  kick: pose({ lean: -0.38, head: 0.15, hands: [[6, 4, 'd'], [-15, 4, 'b']], feet: [[45, 44], [-6, 0]] }),
  sweep0: pose({ hip: 24, lean: 0.35, hands: [[10, -4, 'd'], [-6, 2, 'b']], feet: [[16, 2], [-8, 0]] }),
  sweep: pose({ hip: 17, lean: 0.5, hands: [[10, -10, 'd'], [-8, -2, 'b']], feet: [[50, 1], [-6, 0]] }),
  akick: pose({ lean: -0.22, hands: [[-4, 10, 'b'], [-12, 6, 'b']], feet: [[32, 8], [-4, 22]] }),
  block: pose({ hip: 38, lean: -0.12, head: 0.1, hands: [[9, 12, 'd'], [8, 15, 'd']], feet: [[8, 0], [-11, 0]] }),
  hit: pose({ hip: 38, lean: -0.45, head: -0.45, hands: [[-8, 12, 'u'], [-2, 16, 'u']], feet: [[6, 0], [-12, 0]] }),
  air: pose({ hip: 40, lean: -0.6, head: -0.5, spin: -0.5, hands: [[-6, 14, 'u'], [2, 16, 'u']], feet: [[14, 8], [6, 14]] }),
  down: pose({ hip: 6, lean: 0, head: 0.2, spin: -1.5, hands: [[-6, 6, 'd'], [6, -12, 'd']], feet: [[8, 0], [-6, 2]] }),
  shot0: pose({ lean: -0.1, hands: [[-6, 4, 'b'], [-8, 2, 'b']], feet: [[11, 0], [-10, 0]] }),
  shot: pose({ lean: 0.28, hands: [[27, 6, 'd'], [25, 1, 'd']], feet: [[14, 0], [-11, 0]] }),
  rush0: pose({ hip: 34, lean: 0.4, hands: [[2, 0, 'd'], [-12, 6, 'b']], feet: [[12, 0], [-12, 0]] }),
  rush: pose({ hip: 37, lean: 0.6, head: -0.2, hands: [[26, 2, 'd'], [-14, 6, 'b']], feet: [[16, 2], [-16, 6]] }),
  rise0: pose({ hip: 28, lean: 0.3, hands: [[6, 0, 'd'], [-6, 2, 'b']], feet: [[12, 0], [-10, 0]] }),
  rise: pose({ hip: 40, lean: -0.1, hands: [[4, 24, 'u'], [-8, 20, 'u']], feet: [[30, 30], [-2, 10]] }),
  dip: pose({ hip: 37, lean: 0.45, head: 0.6, hands: [[9, 14, 'u'], [-5, -19, 'b']], feet: [[10, 0], [-9, 0]] }),
  whip: pose({ hip: 41, lean: -0.36, head: -0.8, hands: [[-4, 21, 'u'], [-5, -19, 'b']], feet: [[5, 0], [-9, 0]] }),
  strut: pose({ hip: 40, lean: -0.18, head: -0.35, hands: [[-2, 17, 'u'], [-5, -19, 'b']], feet: [[3, 0], [-9, 0]] }),
  vogue: pose({ hip: 40, lean: -0.08, head: -0.25, hands: [[14, 22, 'u'], [-5, -19, 'b']], feet: [[3, 0], [-10, 0]] }),
  kiss: pose({ hip: 40, lean: 0.1, head: 0.05, hands: [[20, 12, 'd'], [-5, -19, 'b']], feet: [[3, 0], [-10, 0]] }),
  sulk: pose({ hip: 39, lean: 0.12, head: 0.45, hands: [[-4, -20, 'b'], [-5, -19, 'b']], feet: [[7, 0], [-8, 0]] }),
};

for (const p of Object.values(POSES)) {
  p.hip *= K; p.hx *= K;
  for (const h of p.hands) { h[0] *= K; h[1] *= K; }
  for (const f of p.feet) { f[0] *= K; f[1] *= K; }
}

const KEYS = ['hip', 'hx', 'lean', 'head', 'spin'];
export function blendPose(cur, tgt, k) {
  for (const key of KEYS) cur[key] += (tgt[key] - cur[key]) * k;
  for (let i = 0; i < 2; i++) {
    cur.hands[i][0] += (tgt.hands[i][0] - cur.hands[i][0]) * k;
    cur.hands[i][1] += (tgt.hands[i][1] - cur.hands[i][1]) * k;
    cur.hands[i][2] = tgt.hands[i][2];
    cur.feet[i][0] += (tgt.feet[i][0] - cur.feet[i][0]) * k;
    cur.feet[i][1] += (tgt.feet[i][1] - cur.feet[i][1]) * k;
  }
}
export function clonePose(p) {
  return { ...p, hands: p.hands.map(h => [...h]), feet: p.feet.map(f => [...f]) };
}

// ---- skeleton -----------------------------------------------------------------------------------
function ik(ax, ay, tx, ty, a, b, prefX, prefY) {
  let dx = tx - ax, dy = ty - ay;
  let d = Math.hypot(dx, dy);
  const max = a + b - 0.01;
  if (d > max) { dx *= max / d; dy *= max / d; d = max; }
  if (d < 0.5) d = 0.5;
  const ux = dx / d, uy = dy / d;
  const ca = Math.max(-1, Math.min(1, (a * a + d * d - b * b) / (2 * a * d)));
  const sa = Math.sqrt(1 - ca * ca);
  // two candidates: rotate u by ±alpha
  const e1x = ax + a * (ux * ca - uy * sa), e1y = ay + a * (ux * sa + uy * ca);
  const e2x = ax + a * (ux * ca + uy * sa), e2y = ay + a * (-ux * sa + uy * ca);
  const pick = (e1x - ax) * prefX + (e1y - ay) * prefY >= (e2x - ax) * prefX + (e2y - ay) * prefY;
  return { mx: pick ? e1x : e2x, my: pick ? e1y : e2y, ex: ax + dx, ey: ay + dy };
}

/** World-space joints (buffer px) for a fighter: f.x, f.y (height above floor), f.face, f.pose. */
export function skeleton(f) {
  const s = f.face, p = f.pose;
  const ox = f.x, oy = FLOOR - f.y;
  const L = (fw, up) => [ox + s * fw, oy - up];
  const hip = L(p.hx, p.hip);
  const sl = Math.sin(p.lean), cl = Math.cos(p.lean);
  const neck = [hip[0] + s * sl * B.T, hip[1] - cl * B.T];
  const sh = [neck[0] - s * sl * 3 * K, neck[1] + cl * 3 * K];
  const ha = p.lean + p.head;
  const head = [neck[0] + s * Math.sin(ha) * (B.NK + B.HR), neck[1] - Math.cos(ha) * (B.NK + B.HR)];
  const pref = { d: [0, 1], b: [-s, 0.3], u: [0, -1], f: [s, 0.2] };
  const arms = p.hands.map(([fw, up, e], i) => {
    const sx = sh[0] + s * (i === 0 ? 1.5 : -2) * K, sy = sh[1];
    const [px, py] = pref[e] ?? pref.d;
    const r = ik(sx, sy, sx + s * fw, sy - up, B.UA, B.FA, px, py);
    return { s: [sx, sy], e: [r.mx, r.my], h: [r.ex, r.ey] };
  });
  const legs = p.feet.map(([fw, up], i) => {
    const hx = hip[0] + s * (i === 0 ? 2 : -2) * K, hy = hip[1];
    const [tx, ty] = L(fw, up);
    const r = ik(hx, hy, tx, ty, B.TH, B.SH, s, -0.15);
    return { h: [hx, hy], k: [r.mx, r.my], f: [r.ex, r.ey] };
  });
  const sk = { hip, neck, head, arms, legs, angle: s * ha, s };
  if (Math.abs(p.spin) > 0.001) {
    const a = s * p.spin, ca = Math.cos(a), sa = Math.sin(a);
    const cx = hip[0], cy = hip[1] - 8 * K;
    const rot = pt => { const dx = pt[0] - cx, dy = pt[1] - cy; pt[0] = cx + dx * ca - dy * sa; pt[1] = cy + dx * sa + dy * ca; };
    [sk.hip, sk.neck, sk.head].forEach(rot);
    for (const a2 of arms) { rot(a2.s); rot(a2.e); rot(a2.h); }
    for (const l of legs) { rot(l.h); rot(l.k); rot(l.f); }
    sk.angle += a;
  }
  return sk;
}

// Where the hair grows from, and the head's facing angle, for the hair physics.
function rotv(x, y, a) { const c = Math.cos(a), s = Math.sin(a); return [x * c - y * s, x * s + y * c]; }
export function hairAnchor(f, sk) {
  const st = HAIR[f.ch.hairStyle];
  const [ax, ay] = rotv(-sk.s * (st.high ? 3 : 4.5) * K, (st.high ? -6.5 : -3.5) * K, sk.angle);
  return [sk.head[0] + ax, sk.head[1] + ay];
}

export function initHair(f) {
  const st = HAIR[f.ch.hairStyle];
  const sk = skeleton(f);
  const [ax, ay] = hairAnchor(f, sk);
  f.hair = [];
  for (let i = 0; i < st.n; i++) {
    const x = ax - f.face * i * st.seg * 0.5, y = ay + i * st.seg * 0.85;
    f.hair.push({ x, y, ox: x, oy: y });
  }
}

// The hair-flip arc, as the direction each strand points (screen angle, facing right):
// hanging down over the face → forward → straight up → over the back, landing behind.
function flipAngle(p) {
  p = Math.max(0, Math.min(1, p));
  const e = 1 - Math.pow(1 - p, 2.2);
  return 1.15 + (-Math.PI - 0.6 - 1.15) * e;
}

/** One physics step of the hair (game time). limp: 0..1 lowers the stiffness; flip: 0..1 through a scripted flip, or -1. */
export function stepHair(f, sk, limp = 0, flip = -1) {
  const st = HAIR[f.ch.hairStyle];
  const h = f.hair;
  const [ax, ay] = hairAnchor(f, sk);
  h[0].x = h[0].ox = ax; h[0].y = h[0].oy = ay;
  const stiff = st.stiff * (1 - limp * 0.9);
  const grav = 0.16 * (1 - limp * 0.5);
  // the rest shape drapes: back from the head first, then curving down, swaying a little
  let rx = ax, ry = ay;
  const n1 = h.length - 1;
  for (let i = 1; i < h.length; i++) {
    const n = h[i];
    const vx = (n.x - n.ox) * 0.9, vy = (n.y - n.oy) * 0.9;
    n.ox = n.x; n.oy = n.y;
    let a = Math.PI / 2 + 0.85 - 0.7 * (i / n1) + Math.sin(f.hairT * 0.05 + i * 0.6) * 0.06;
    if (sk.s < 0) a = Math.PI - a;
    a += sk.angle * 0.6;
    const ca = Math.cos(a), sa = Math.sin(a);
    rx += ca * st.seg; ry += sa * st.seg;
    const curl = st.curl * Math.sin(i * 1.7 + f.hairT * 0.08);
    const tx = rx - sa * curl, ty = ry + ca * curl;
    n.x += vx + (tx - n.x) * stiff;
    n.y += vy + (ty - n.y) * stiff + grav;
  }
  if (flip >= 0) {
    // follow the scripted arc; each strand lags the one before it, so it whips
    let px = ax, py = ay;
    for (let i = 1; i < h.length; i++) {
      let a = flipAngle(flip - i * 0.04) + Math.sin(i * 0.9) * 0.1;
      if (sk.s < 0) a = Math.PI - a;
      px += Math.cos(a) * st.seg; py += Math.sin(a) * st.seg;
      const n = h[i];
      n.x += (px - n.x) * 0.5; n.y += (py - n.y) * 0.5;
    }
  }
  for (let it = 0; it < 2; it++) {
    for (let i = 1; i < h.length; i++) {
      const a = h[i - 1], b = h[i];
      const ex = b.x - a.x, ey = b.y - a.y;
      const d = Math.hypot(ex, ey) || 0.001;
      const k = (d - st.seg) / d;
      if (i === 1) { b.x -= ex * k; b.y -= ey * k; }
      else { a.x += ex * k * 0.5; a.y += ey * k * 0.5; b.x -= ex * k * 0.5; b.y -= ey * k * 0.5; }
    }
    // the floor
    for (const n of h) if (n.y > FLOOR - 1) n.y = FLOOR - 1;
  }
  f.hairT++;
}

export function hairTips(f) { return f.hair.slice(-3); }

// ---- the rasteriser ----------------------------------------------------------------------------
const LX = -0.55, LY = -0.83;   // light from the upper left
export class Sprite {
  constructor() {
    this.idx = new Uint8Array(GW * GH);
    this.canvas = document.createElement('canvas');
    this.canvas.width = GW; this.canvas.height = GH;
    this.ctx = this.canvas.getContext('2d');
    this.img = this.ctx.createImageData(GW, GH);
    this.u32 = new Uint32Array(this.img.data.buffer);
    this.prev = [0, 0, GW - 1, GH - 1];
  }

  begin(ox, oy) {
    this.idx.fill(0);
    this.ox = ox - OX; this.oy = oy - OY;     // world → grid: gx = wx - this.ox
    this.bb = [GW, GH, -1, -1];
  }

  set(x, y, v) {
    if (x < 1 || y < 1 || x >= GW - 1 || y >= GH - 1) return;
    this.idx[y * GW + x] = v;
    const b = this.bb;
    if (x < b[0]) b[0] = x; if (y < b[1]) b[1] = y; if (x > b[2]) b[2] = x; if (y > b[3]) b[3] = y;
  }

  // tapered capsule from a to b (world coords), cel-shaded with a 3-colour ramp
  capsule(ax, ay, bx, by, ra, rb, rmp, flat = false) {
    ax -= this.ox; ay -= this.oy; bx -= this.ox; by -= this.oy;
    const R = Math.max(ra, rb);
    const x0 = Math.floor(Math.min(ax, bx) - R), x1 = Math.ceil(Math.max(ax, bx) + R);
    const y0 = Math.floor(Math.min(ay, by) - R), y1 = Math.ceil(Math.max(ay, by) + R);
    const dx = bx - ax, dy = by - ay, l2 = dx * dx + dy * dy || 0.0001;
    for (let y = y0; y <= y1; y++) {
      const py = y + 0.5;
      for (let x = x0; x <= x1; x++) {
        const px = x + 0.5;
        let t = ((px - ax) * dx + (py - ay) * dy) / l2;
        t = t < 0 ? 0 : t > 1 ? 1 : t;
        const ex = px - (ax + dx * t), ey = py - (ay + dy * t);
        const r = ra + (rb - ra) * t;
        const d2 = ex * ex + ey * ey;
        if (d2 > r * r) continue;
        let c = rmp[1];
        if (!flat) {
          const d = Math.sqrt(d2);
          if (d > r * 0.42) {
            const s = (ex * LX + ey * LY) / d;
            if (s > 0.55) c = rmp[2]; else if (s < -0.3) c = rmp[0];
          }
        }
        this.set(x, y, c);
      }
    }
  }

  disc(cx, cy, r, rmp, flat = false) { this.capsule(cx, cy, cx + 0.001, cy, r, r, rmp, flat); }

  px(wx, wy, v) { this.set(Math.floor(wx - this.ox), Math.floor(wy - this.oy), v); }

  // repaint cells already painted with one of `from` that lie in a band along a→b (t0..t1), within half-width w
  band(ax, ay, bx, by, t0, t1, w, from, to) {
    ax -= this.ox; ay -= this.oy; bx -= this.ox; by -= this.oy;
    const dx = bx - ax, dy = by - ay, l = Math.hypot(dx, dy) || 1, ux = dx / l, uy = dy / l;
    const x0 = Math.floor(Math.min(ax, bx) - w), x1 = Math.ceil(Math.max(ax, bx) + w);
    const y0 = Math.floor(Math.min(ay, by) - w), y1 = Math.ceil(Math.max(ay, by) + w);
    for (let y = Math.max(1, y0); y <= Math.min(GH - 2, y1); y++) {
      for (let x = Math.max(1, x0); x <= Math.min(GW - 2, x1); x++) {
        const i = y * GW + x;
        if (!from.includes(this.idx[i])) continue;
        const qx = x + 0.5 - ax, qy = y + 0.5 - ay;
        const t = (qx * ux + qy * uy) / l;
        const perp = Math.abs(qx * -uy + qy * ux);
        if (t >= t0 && t <= t1 && perp <= (typeof w === 'function' ? w(t) : w)) this.idx[i] = to;
      }
    }
  }

  // outline + rim light, then copy to the canvas. fx: { flash, aura (uint32 colour), alpha }
  finish(pal, fx = {}) {
    const { idx, u32 } = this;
    const b = this.bb;
    if (b[2] < 0) { b[0] = b[1] = 0; b[2] = b[3] = 1; }
    const x0 = Math.max(1, b[0] - 1), y0 = Math.max(1, b[1] - 1), x1 = Math.min(GW - 2, b[2] + 1), y1 = Math.min(GH - 2, b[3] + 1);
    const outC = fx.aura ?? pal[P.OUT];
    const flash = fx.flash ? rgba('#ffffff') : 0;
    const p = this.prev;
    const ux0 = Math.min(x0, p[0]), uy0 = Math.min(y0, p[1]), ux1 = Math.max(x1, p[2]), uy1 = Math.max(y1, p[3]);
    for (let y = uy0; y <= uy1; y++) {
      for (let x = ux0; x <= ux1; x++) {
        const i = y * GW + x;
        const v = idx[i];
        if (v) {
          let c = flash || pal[v];
          if (!flash) {
            const l = idx[i - 1], r = idx[i + 1];
            if (!l && idx[i - GW] && idx[i + GW]) c = pal[P.RIML];
            else if (!r && idx[i - GW] && idx[i + GW]) c = pal[P.RIMR];
          }
          u32[i] = c;
        } else if (x >= x0 && x <= x1 && y >= y0 && y <= y1 && (idx[i - 1] || idx[i + 1] || idx[i - GW] || idx[i + GW])) {
          u32[i] = fx.aura ? outC : idx[i + 1] && !idx[i - 1] ? pal[P.OUTL] : idx[i - 1] && !idx[i + 1] ? pal[P.OUTR] : outC;
        } else u32[i] = 0;
      }
    }
    this.ctx.putImageData(this.img, 0, 0, ux0, uy0, ux1 - ux0 + 1, uy1 - uy0 + 1);
    this.prev = [x0, y0, x1, y1];
    this.drawX = this.ox; this.drawY = this.oy;
  }
}

// ---- painting a fighter ------------------------------------------------------------------------
export function paintFighter(sp, f, t) {
  const ch = f.ch, s = f.face, sk = f.sk;
  sp.begin(Math.round(f.x), Math.round(FLOOR - f.y));
  const st = HAIR[ch.hairStyle];
  const m = ch.build === 'm';
  const limb = (a, b, r0, r1, rm) => sp.capsule(a[0], a[1], b[0], b[1], r0, r1, rm);
  const armR = (m ? [3.6, 3.0, 2.8] : [3.1, 2.6, 2.4]).map(v => v * K);
  const sl = ch.sleeves ?? 'long';
  const drawArm = (arm) => {
    limb(arm.s, arm.e, armR[0], armR[1], sl === 'none' ? RAMP.skin : RAMP.top);
    limb(arm.e, arm.h, armR[1], armR[2], sl === 'long' ? RAMP.top : RAMP.skin);
    if (sl === 'long') sp.band(arm.e[0], arm.e[1], arm.h[0], arm.h[1], 0.78, 1.0, 4, RAMP.top, P.TRIM);
    sp.disc(arm.h[0], arm.h[1], armR[2] + 0.6, RAMP.skin);
  };
  const drawLeg = (leg) => {
    limb(leg.h, leg.k, (m ? 5.2 : 5.0) * K, (m ? 4.2 : 3.8) * K, RAMP.legs);
    limb(leg.k, leg.f, (m ? 4.2 : 3.6) * K, 2.8 * K, RAMP.legs);
    // boots from mid-shin, then the foot (and a heel: we are fabulous)
    const mx = leg.k[0] + (leg.f[0] - leg.k[0]) * 0.45, my = leg.k[1] + (leg.f[1] - leg.k[1]) * 0.45;
    limb([mx, my], leg.f, 3.9 * K, 3.0 * K, RAMP.boots);
    const fx = leg.f[0] + s * 5 * K, fy = leg.f[1] + 1;
    sp.capsule(leg.f[0], leg.f[1], fx, fy, 2.8 * K, 2.0 * K, RAMP.boots);
    if (!m) sp.capsule(leg.f[0] - s * 1.5 * K, leg.f[1], leg.f[0] - s * 1.5 * K, leg.f[1] + 3 * K, 1.0, 0.8, RAMP.boots, true);
  };

  // hair goes behind everything, except while a flip throws it forward over the face
  const front = f.hf && (f.hf.t < f.hf.dip || (f.hf.t - f.hf.dip) / f.hf.len < 0.3);
  if (!front) paintHair(sp, f, st, s);
  drawArm(sk.arms[1]);
  drawLeg(sk.legs[1]);
  drawLeg(sk.legs[0]);
  paintTorso(sp, f, sk, t, m);
  paintHead(sp, f, sk, st, s);
  drawArm(sk.arms[0]);
  if (front) paintHair(sp, f, st, s);
  return sp;
}

function paintHair(sp, f, st, s) {
  const hair = f.hair;
  for (let i = hair.length - 1; i >= 1; i--) {
    const k0 = (i - 1) / (hair.length - 1), k1 = i / (hair.length - 1);
    const r0 = st.r0 + (st.r1 - st.r0) * Math.pow(k0, 0.8), r1 = st.r0 + (st.r1 - st.r0) * Math.pow(k1, 0.8);
    sp.capsule(hair[i - 1].x, hair[i - 1].y, hair[i].x, hair[i].y, r0, r1, RAMP.hair);
  }
  if (f.ch.hairStyle === 'curls' || f.ch.hairStyle === 'mane') {
    for (let i = 2; i < hair.length; i += 2) sp.disc(hair[i].x + s * 1.5, hair[i].y - 1, st.r0 * 0.55, RAMP.hair);
  }
  // a darker strand down the hair, for texture
  for (let i = 2; i < hair.length - 1; i++) {
    const a = hair[i - 1], b = hair[i];
    const dx = b.x - a.x, dy = b.y - a.y, l = Math.hypot(dx, dy) || 1;
    const nx = -dy / l, ny = dx / l;
    const r = st.r0 + (st.r1 - st.r0) * Math.pow(i / (hair.length - 1), 0.8);
    sp.capsule(a.x + nx * r * 0.25, a.y + ny * r * 0.25, b.x + nx * r * 0.25, b.y + ny * r * 0.25, 0.6, 0.6, [P.HAIR, P.HAIR, P.HAIR], true);
  }
}

// an hourglass of three capsules from hip to chest, then a belt, a collar, sequins or stars
function paintTorso(sp, f, sk, t, m) {
  const ch = f.ch;
  const [hx, hy] = sk.hip, [nx, ny] = sk.neck;
  const lerp = (k) => [hx + (nx - hx) * k, hy + (ny - hy) * k];
  const waist = lerp(0.42), chest = lerp(0.78);
  const W = m ? { hip: 7.0 * K, waist: 6.6 * K, chest: 8.6 * K, sh: 7.6 * K } : { hip: 7.6 * K, waist: 5.4 * K, chest: 7.4 * K, sh: 6.4 * K };
  sp.capsule(hx, hy, waist[0], waist[1], W.hip, W.waist, RAMP.top);
  sp.capsule(waist[0], waist[1], chest[0], chest[1], W.waist, W.chest, RAMP.top);
  sp.capsule(chest[0], chest[1], nx, ny, W.chest, W.sh, RAMP.top);
  sp.band(hx, hy, nx, ny, 0.16, 0.27, 12 * K, RAMP.top, P.ACC + 1);
  if (ch.vneck || m) sp.band(nx, ny, hx, hy, -0.2, 0.34, tt => Math.max(0, 0.34 - tt) * 11 * K, RAMP.top, P.SKIN + 1);
  else sp.band(nx, ny, hx, hy, -0.2, 0.1, 9 * K, RAMP.top, P.SKIN + 1);
  sp.band(nx, ny, hx, hy, 0.1, 0.16, 9 * K, [P.SKIN + 1], P.TRIM);
  if (ch.sequins || ch.stars) {
    for (let i = 0; i < 9; i++) {
      const k = 0.2 + ((i * 37) % 60) / 100, off = (((i * 53) % 11) - 5) * 0.9 * K;
      const [bx, by] = lerp(k);
      if (((t * 6 + i * 3) | 0) % 4 === 0) sp.px(bx + off, by, ch.stars ? P.TRIM : P.WHITE);
    }
  }
}

// neck, head, the hair on top, and a face: an eye (or shades), lips, a little blush
function paintHead(sp, f, sk, st, s) {
  const ch = f.ch;
  const [nx, ny] = sk.neck;
  sp.capsule(nx, ny, sk.head[0], sk.head[1] + 2 * K, 2.6 * K, 2.6 * K, RAMP.skin);
  const [cx, cy] = sk.head;
  const A = sk.angle;
  const off = (x, y) => { const r = rotv(x * K, y * K, A); return [cx + r[0], cy + r[1]]; };
  sp.disc(cx, cy, B.HR, RAMP.skin);
  const cap = off(-s * 1.8, -1.8);
  sp.disc(cap[0], cap[1], B.HR + st.cap, RAMP.hair);
  const face = off(s * 2.0, 1.4);
  sp.disc(face[0], face[1], B.HR - 1.3 * K, RAMP.skin);
  const b0 = off(-s * 1, -7), b1 = off(s * 5.5, -3.4);
  sp.capsule(b0[0], b0[1], b1[0], b1[1], 2.8 * K, 1.5 * K, RAMP.hair);
  if (st.high) { const top = off(-s * 3, -9); sp.disc(top[0], top[1], 3 * K, RAMP.hair); }
  const closed = f.blink > 0 || f.state === 'down' || f.state === 'ko';
  if (ch.glasses && !closed) {
    for (let i = 0; i <= 5; i++) { const e = off(s * i, -1); sp.px(e[0], e[1], P.DARK); const e2 = off(s * i, 0); if (i > 1) sp.px(e2[0], e2[1], P.DARK); }
    const g = off(s * 3, -1); sp.px(g[0], g[1], P.GLINT);
  } else {
    const e1 = off(s * 3, -1), e2 = off(s * 4, -1), lash = off(s * 5, -2);
    sp.px(e1[0], e1[1], P.DARK);
    if (!closed) { sp.px(e2[0], e2[1], P.DARK); const e3 = off(s * 3, 0); sp.px(e3[0], e3[1], P.WHITE); }
    sp.px(lash[0], lash[1], P.DARK);
    const brow = off(s * 3, -3); sp.px(brow[0], brow[1], P.HAIR);
  }
  const l1 = off(s * 4, 3.4), l2 = off(s * 5, 3.4);
  sp.px(l1[0], l1[1], P.LIPS); sp.px(l2[0], l2[1], P.LIPS);
  const bl = off(s * 1.5, 1.6); sp.px(bl[0], bl[1], P.BLUSH);
  const ear = off(-s * 1, 2.5); sp.px(ear[0], ear[1], P.ACC + 2);
}
