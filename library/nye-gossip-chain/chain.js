// The gold chain: oval links of polished wire, every other one turned on its side, as a jeweller makes them.
// Each link is worked out here in the round, once for each size, metal and way the light can fall, and kept as a picture.
// drawChain() puts the pictures in a row, and Rope is a chain that hangs, swings and can snap.

const RX = 1, RY = 0.64, WIRE = 0.155, LIGHTS = 14, SS = 2;      // a link is 2 long, before the wire's own thickness
/** From the middle of one link to the middle of the next, in half-lengths of a link. */
export const PITCH = 2 * (RX - WIRE);

// What each metal looks like from its darkest to its brightest.
const METALS = {
  gold: [[26, 13, 3], [118, 70, 18], [212, 150, 56], [250, 212, 128], [255, 250, 232]],
  white: [[20, 20, 22], [92, 90, 90], [184, 180, 174], [236, 232, 224], [255, 255, 252]],
  rose: [[30, 11, 7], [132, 60, 40], [219, 128, 98], [250, 190, 164], [255, 243, 236]],
};
const bump = (v, at, wide) => Math.exp(-(((v - at) / wide) ** 2));
const inks = (metal, v) => { const m = METALS[metal], f = Math.max(0, Math.min(3.999, v * 4)), i = f | 0, k = f - i; return m[i].map((c, j) => c + (m[i + 1][j] - c) * k); };

/** One link, as a strip of pictures, one for each light; light(n) fills in the nth. turn: how far it's rolled about the chain. part: all of it, or its near or far side. */
function make(metal, half, { turn, part }) {
  const R = half * SS, w = Math.ceil((RX + WIRE) * R) + 2 * SS, h = Math.ceil((RY * Math.abs(Math.cos(turn)) + WIRE) * R) + 2 * SS, W = 2 * w, H = 2 * h, wire = WIRE * R;
  const deep = new Float32Array(W * H).fill(-1e9), N = new Float32Array(W * H * 2), on = [];
  const steps = Math.ceil(7 * R);
  for (let s = 0; s < steps; s++) {
    const t = s / steps * Math.PI * 2, c = Math.cos(t), q = Math.sin(t), y = Math.sign(q) * Math.abs(q) ** 0.84 * RY * R, z = y * Math.sin(turn);
    if (part && (part > 0 ? z < -0.5 : z > 0.5)) continue;
    const cx = w + Math.sign(c) * Math.abs(c) ** 0.84 * RX * R, cy = h + y * Math.cos(turn);
    for (let py = Math.max(0, Math.ceil(cy - wire)); py <= Math.min(H - 1, cy + wire); py++) for (let px = Math.max(0, Math.ceil(cx - wire)); px <= Math.min(W - 1, cx + wire); px++) {
      const dx = (px - cx) / wire, dy = (py - cy) / wire, d = dx * dx + dy * dy;
      if (d >= 1) continue;
      const up = Math.sqrt(1 - d), i = py * W + px, at = z + up * wire;
      if (at > deep[i]) { deep[i] = at; N[i * 2] = dx; N[i * 2 + 1] = dy; }
    }
  }
  for (let i = 0; i < deep.length; i++) if (deep[i] > -1e9) on.push(i);
  const cw = w, ch = h, strip = document.createElement('canvas');      // cw × ch: one picture, in real pixels
  strip.width = cw * LIGHTS; strip.height = ch;
  const g = strip.getContext('2d'), one = g.createImageData(cw, ch), sum = new Float32Array(cw * ch * 4);
  const light = p => {
    const a = -1.5 + 3 * p / (LIGHTS - 1), kx = Math.sin(a) * 0.86, kl = Math.hypot(kx, 0.5, 0.8);
    sum.fill(0);
    for (const i of on) {
      const nx = N[i * 2], ny = N[i * 2 + 1], nz = Math.sqrt(Math.max(0, 1 - nx * nx - ny * ny)), ry = 2 * nz * ny, rx = 2 * nz * nx, lit = Math.max(0, (nx * kx - ny * 0.5 + nz * 0.8) / kl);
      const px = i % W, py = (i / W) | 0, end = Math.abs(px - w) / R, touch = part ? 0 : 0.5 * bump(end, RX - 2.1 * WIRE, 0.2) * bump(py, h, 0.34 * R);   // a neighbor's shadow
      const v = (0.13 + 0.62 * bump(ry, -0.7, 0.34) + 0.34 * bump(ry, 0.72, 0.2) + 0.16 * bump(rx, -0.7, 0.3) + 1.25 * lit ** 34 + 0.12 * lit) * (1 - touch) * (part < 0 ? 0.5 : 1);
      const [r, gg, b] = inks(metal, Math.min(1, v)), o = (((py / SS) | 0) * cw + ((px / SS) | 0)) * 4;
      sum[o] += r; sum[o + 1] += gg; sum[o + 2] += b; sum[o + 3] += 1;
    }
    for (let o = 0; o < sum.length; o += 4) { const n = sum[o + 3] || 1; one.data[o] = sum[o] / n; one.data[o + 1] = sum[o + 1] / n; one.data[o + 2] = sum[o + 2] / n; one.data[o + 3] = 255 * sum[o + 3] / (SS * SS); }
    g.putImageData(one, p * cw, 0);
  };
  return { strip, cw, ch, light, lit: new Set() };
}
const KINDS = { flat: { turn: 0.3, part: 0 }, near: { turn: 1.2, part: 1 }, far: { turn: 1.2, part: -1 } }, kept = new Map();
/** Links are made at a few sizes, each a fifth bigger than the last, and drawn a little smaller where need be. */
function picture(metal, kind, half) {
  const size = Math.max(5, Math.ceil(5 * 1.2 ** Math.ceil(Math.log(Math.max(half, 5) / 5) / Math.log(1.2) - 1e-6))), key = `${metal} ${kind} ${size}`;
  let p = kept.get(key);
  if (!p) kept.set(key, p = { ...make(metal, size, KINDS[kind]), size });
  return p;
}
const lit = (p, n) => { if (!p.lit.has(n)) { p.lit.add(n); p.light(n); } };

let star = null;
/** A four-pointed glint. */
function starry() {
  const c = document.createElement('canvas'), n = c.width = c.height = 128, g = c.getContext('2d');
  const soft = (r, a) => { const s = g.createRadialGradient(64, 64, 0, 64, 64, r); s.addColorStop(0, `rgba(255, 248, 222, ${a})`); s.addColorStop(0.35, `rgba(255, 224, 150, ${a * 0.28})`); s.addColorStop(1, 'rgba(255, 205, 110, 0)'); return s; };
  g.fillStyle = soft(30, 1); g.fillRect(0, 0, n, n);
  for (const [sx, sy] of [[1, 0.045], [0.045, 1]]) { g.save(); g.translate(64, 64); g.scale(sx, sy); g.translate(-64, -64); g.fillStyle = soft(64, 1); g.fillRect(-1e4, -1e4, 2e4, 2e4); g.restore(); }
  return c;
}
export function glint(ctx, x, y, r, power = 1) {
  star ??= starry();
  ctx.save(); ctx.globalCompositeOperation = 'lighter'; ctx.globalAlpha = Math.min(1, power); ctx.drawImage(star, x - r, y - r, 2 * r, 2 * r); ctx.restore();
}

const rough = i => { const s = Math.sin(i * 127.1 + 11.7) * 43758.5453; return s - Math.floor(s); };
/**
 * A chain on a canvas, in the canvas's own pixels. links: [{ x, y, a: its angle, i: its number, metal, alpha, half }].
 * half: half a link's length. t: seconds, which move the light. glow: 0 to 1, for a chain that shines.
 */
export function drawChain(ctx, links, { half, t = 0, metal = 'gold', glow = 0, shine = 0.13 }) {
  const put = (l, kind) => {
    const r = l.half ?? half, p = picture(l.metal ?? metal, kind, r), k = r / p.size, f = l.x / (half * 46) - t * shine, n = Math.floor((f - Math.floor(f)) * LIGHTS);
    lit(p, n);
    const c = Math.cos(l.a) * k, s = Math.sin(l.a) * k;
    ctx.setTransform(c, s, -s, c, l.x, l.y);
    ctx.globalAlpha = l.alpha ?? 1;
    ctx.drawImage(p.strip, n * p.cw, 0, p.cw, p.ch, -p.cw / 2, -p.ch / 2, p.cw, p.ch);
  };
  ctx.save();
  if (glow > 0.01) {
    star ??= starry();
    ctx.globalCompositeOperation = 'lighter';
    for (const l of links) { ctx.setTransform(1, 0, 0, 1, l.x, l.y); ctx.globalAlpha = 0.3 * glow; const r = half * 7; ctx.drawImage(star, 34, 34, 60, 60, -r, -r, 2 * r, 2 * r); }
    ctx.globalCompositeOperation = 'source-over';
  }
  for (const l of links) if (l.i % 2) put(l, 'far');
  for (const l of links) if (!(l.i % 2)) put(l, 'flat');
  for (const l of links) if (l.i % 2) put(l, 'near');
  // Now and then a link catches the light full on.
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  for (const l of links) {
    const seed = rough(l.i + (l.seed ?? 0)), f = l.x / (half * 46) - t * shine, k = Math.max(0, 1 - Math.abs(f - Math.floor(f) - 0.5) * 26);
    if (seed > 0.72 && k > 0) glint(ctx, l.x - Math.sin(l.a) * -half * 0.4, l.y - Math.cos(l.a) * half * 0.4, half * (1.5 + seed * 1.4), k * (l.alpha ?? 1));
    if (l.flash > 0) glint(ctx, l.x, l.y, half * 4.2, l.flash);
  }
  ctx.restore();
}
/** Make the pictures a chain of this size will need, before it's on screen. */
export const ready = (half, metals = ['gold']) => { for (const m of metals) for (const k in KINDS) for (let n = 0; n < LIGHTS; n++) lit(picture(m, k, half), n); };

/** Links along a curve: at(f) is a point for f from 0 to 1. Half the size of a link comes back too, adjusted so that whole links fit. */
export function along(at, half, first = 0) {
  const pts = Array.from({ length: 161 }, (_, i) => at(i / 160)), far = [0];
  for (let i = 1; i < pts.length; i++) far.push(far[i - 1] + Math.hypot(pts[i].x - pts[i - 1].x, pts[i].y - pts[i - 1].y));
  const n = Math.max(1, Math.round(far.at(-1) / (half * PITCH))), step = far.at(-1) / n, out = [];
  for (let i = 0, j = 1; i < n; i++) {
    const d = (i + 0.5) * step;
    while (j < 160 && far[j] < d) j++;
    const k = (d - far[j - 1]) / (far[j] - far[j - 1] || 1), p = pts[j - 1], q = pts[j];
    out.push({ x: p.x + (q.x - p.x) * k, y: p.y + (q.y - p.y) * k, a: Math.atan2(q.y - p.y, q.x - p.x), i: i + first, f: d / far.at(-1) });
  }
  return { links: out, half: step / PITCH };
}

/** A chain between two points that hangs and swings (Verlet integration), in whatever units the points are in. */
export class Rope {
  constructor(a, b, half, slack = 1.06) {
    const n = Math.max(2, Math.round(Math.hypot(b.x - a.x, b.y - a.y) * slack / (half * PITCH)));
    Object.assign(this, { a, b, half, n, step: Math.hypot(b.x - a.x, b.y - a.y) * slack / n, cut: -1, shown: n, late: 0, loose: null });
    this.p = Array.from({ length: n + 1 }, (_, i) => { const f = i / n, x = a.x + (b.x - a.x) * f, y = a.y + (b.y - a.y) * f + Math.sqrt(slack * slack - 1) * 0.6 * Math.hypot(b.x - a.x, b.y - a.y) * 4 * f * (1 - f) * 0.55; return { x, y, ox: x, oy: y }; });
  }
  /** Break it at a link, which falls away. */
  snap(at = this.n >> 1) {
    const p = this.p[at], q = this.p[at + 1];
    this.cut = at;
    this.loose = { x: (p.x + q.x) / 2, y: (p.y + q.y) / 2, a: Math.atan2(q.y - p.y, q.x - p.x), vx: this.half * 2.5, vy: -this.half * 9, va: 5, i: at };
    // the ends jump apart
    for (let i = 0; i <= this.n; i++) { const pull = 1 - Math.min(1, Math.abs(i - at - 0.5) / (this.n * 0.5)); this.p[i].ox += (i <= at ? 1 : -1) * pull * this.half * 0.32; this.p[i].oy += pull * this.half * 0.12; }
  }
  move(dt, fall = 60) {
    this.late = Math.min(0.1, this.late + dt);
    const h = 1 / 120, last = this.n;
    for (; this.late >= h; this.late -= h) {
      for (const q of this.p) { const vx = (q.x - q.ox) * 0.985, vy = (q.y - q.oy) * 0.985; q.ox = q.x; q.oy = q.y; q.x += vx; q.y += vy + fall * h * h; }
      for (let k = 0; k < 24; k++) {
        this.p[0].x = this.a.x; this.p[0].y = this.a.y; this.p[last].x = this.b.x; this.p[last].y = this.b.y;
        for (let i = 0; i < last; i++) {
          if (i === this.cut) continue;
          const p = this.p[i], q = this.p[i + 1], dx = q.x - p.x, dy = q.y - p.y, d = Math.hypot(dx, dy) || 1e-6, m = (d - this.step) / d / 2;
          p.x += dx * m; p.y += dy * m; q.x -= dx * m; q.y -= dy * m;
        }
      }
      this.p[0].x = this.a.x; this.p[0].y = this.a.y; this.p[last].x = this.b.x; this.p[last].y = this.b.y;
      const l = this.loose;
      if (l) { l.vy += fall * h; l.x += l.vx * h; l.y += l.vy * h; l.a += l.va * h; }
    }
  }
  links() {
    const out = [];
    for (let i = 0; i < Math.min(this.n, Math.floor(this.shown)); i++) {
      if (i === this.cut) continue;
      const p = this.p[i], q = this.p[i + 1];
      out.push({ x: (p.x + q.x) / 2, y: (p.y + q.y) / 2, a: Math.atan2(q.y - p.y, q.x - p.x), i });
    }
    if (this.loose) out.push({ ...this.loose });
    return out;
  }
}
