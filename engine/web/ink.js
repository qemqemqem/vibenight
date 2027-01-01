// Drawing by hand on a canvas: ink outlines that wobble, and a few easings. Everything
// here is a function of its arguments and the time given to boil(), so any moment can
// be drawn again exactly.

export const INK = '#1a0d2e';

// ---- time -----------------------------------------------------------------------------
export const clamp = (v, a = 0, b = 1) => Math.min(b, Math.max(a, v));
export const lerp = (a, b, k) => a + (b - a) * k;
export const ramp = (t, from, to) => clamp((t - from) / (to - from));       // 0 before, 1 after
export const easeOut = k => 1 - (1 - k) ** 3;
export const pop = (t, from, seconds = 0.4) => {                            // 0 → past 1 → 1
  const k = ramp(t, from, from + seconds) - 1;
  return 1 + 2.9 * k ** 3 + 1.9 * k ** 2;
};

// the same numbers for the same seeds, on every screen
export function rnd(...seeds) {
  let h = 2166136261;
  for (const s of seeds) { h = Math.imul(h ^ Math.round(s * 1000), 16777619); h ^= h >>> 13; }
  h = Math.imul(h ^ (h >>> 16), 2246822507);
  return ((h ^ (h >>> 13)) >>> 0) / 4294967296;
}

export function mix(a, b, k) {
  const at = (hex, i) => parseInt(hex.slice(1 + i * 2, 3 + i * 2), 16);
  return `#${[0, 1, 2].map(i => Math.round(lerp(at(a, i), at(b, i), k)).toString(16).padStart(2, '0')).join('')}`;
}

// ---- outlines that "boil", like a drawing done three times and flipped through ----------
const FRAMES = 3;
const paths = new Map();
let frame = 0;
export const boil = t => { frame = Math.floor(Math.max(0, t) * 7) % FRAMES; };

// An SVG path (absolute M L H V C Q Z) as a Path2D, each point off by up to `by`.
// Kept per path, so animate with the canvas transform, not by changing the path.
export function sketch(d, by = 1.1) {
  const key = `${by} ${d}`;
  if (!paths.has(key)) paths.set(key, Array.from({ length: FRAMES }, (_, f) => new Path2D(wobble(d, by, f))));
  return paths.get(key)[frame];
}
function wobble(d, by, f) {
  let x = 0, y = 0, out = '';
  for (const [, cmd, args] of d.matchAll(/([MLHVCQZ])([^MLHVCQZ]*)/g)) {
    const n = (args.match(/-?[\d.]+/g) ?? []).map(Number);
    if (cmd === 'Z') { out += 'Z'; continue; }
    const pts = cmd === 'H' ? n.flatMap(v => [v, y]) : cmd === 'V' ? n.flatMap(v => [x, v]) : n;
    out += cmd === 'H' || cmd === 'V' ? 'L' : cmd;
    // off by its position, not its index: a path that ends where it began still meets itself
    for (let i = 0; i < pts.length; i += 2) {
      [x, y] = [pts[i], pts[i + 1]];
      out += `${(x + (rnd(x, y, f) - 0.5) * 2 * by).toFixed(2)} ${(y + (rnd(y, x, f, 7) - 0.5) * 2 * by).toFixed(2)} `;
    }
  }
  return out;
}

// The shapes below give the same path for the same numbers, so each is worked out once.
const once = make => { const known = new Map(); return (...args) => { const key = args.join(); if (!known.has(key)) known.set(key, make(...args)); return known.get(key); }; };
export const oval = once((rx, ry = rx, points = 12) => {
  const at = i => [Math.cos((i / points) * 2 * Math.PI) * rx, Math.sin((i / points) * 2 * Math.PI) * ry];
  const k = 1 / Math.cos(Math.PI / points);   // pull the corners out so the curve keeps its size
  let d = `M${at(0.5).map(v => v.toFixed(2)).join(' ')}`;
  for (let i = 1; i <= points; i++) d += `Q${at(i).map(v => (v * k).toFixed(2)).join(' ')} ${at((i + 0.5) % points).map(v => v.toFixed(2)).join(' ')}`;
  return `${d}Z`;
});
// a box with soft corners around (0, 0), its long sides cut into pieces so they wobble too
export const slab = once((w, h, r = 10) => {
  const [x, y] = [w / 2, h / 2];
  const line = (x1, y1, x2, y2) => {
    const n = Math.max(1, Math.round(Math.hypot(x2 - x1, y2 - y1) / 70));
    return Array.from({ length: n }, (_, i) => `L${lerp(x1, x2, (i + 1) / n).toFixed(2)} ${lerp(y1, y2, (i + 1) / n).toFixed(2)}`).join('');
  };
  return `M${-x + r} ${-y}${line(-x + r, -y, x - r, -y)}Q${x} ${-y} ${x} ${-y + r}${line(x, -y + r, x, y - r)}Q${x} ${y} ${x - r} ${y}`
    + `${line(x - r, y, -x + r, y)}Q${-x} ${y} ${-x} ${y - r}${line(-x, y - r, -x, -y + r)}Q${-x} ${-y} ${-x + r} ${-y}Z`;
});
export const star = once((r, points = 12, inner = 0.78) => {
  return `${Array.from({ length: points * 2 }, (_, i) => {
    const a = (i / (points * 2)) * 2 * Math.PI, q = i % 2 ? r * inner : r;
    return `${i ? 'L' : 'M'}${(Math.cos(a) * q).toFixed(2)} ${(Math.sin(a) * q).toFixed(2)}`;
  }).join('')}Z`;
});

export function dot(ctx, x, y, r, color, ry = r) { ctx.fillStyle = color; ctx.beginPath(); ctx.ellipse(x, y, r, ry, 0, 0, 2 * Math.PI); ctx.fill(); }   // too small to wobble
export function ink(ctx, path, fill, line = 5, stroke = INK) {
  if (fill) { ctx.fillStyle = fill; ctx.fill(path); }
  if (line) { ctx.strokeStyle = stroke; ctx.lineWidth = line; ctx.lineJoin = ctx.lineCap = 'round'; ctx.stroke(path); }
}
// A drawing that only boils, kept as pictures: `draw` works in a w × h box, and is
// called once for each frame of the boil. For the parts that would cost most to redraw.
const SHARP = 2;
const stamps = new Map();
export function stamp(ctx, key, w, h, draw) {
  const id = `${key}/${frame}`;
  if (!stamps.has(id)) {
    const canvas = new OffscreenCanvas(w * SHARP, h * SHARP);
    const c = canvas.getContext('2d');
    c.scale(SHARP, SHARP);
    draw(c);
    stamps.set(id, canvas);
  }
  ctx.drawImage(stamps.get(id), 0, 0, w, h);
}
// draw something moved, turned and stretched
export function put(ctx, x, y, { rot = 0, sx = 1, sy = sx } = {}, draw) {
  ctx.save();
  ctx.translate(x, y);
  if (rot) ctx.rotate(rot);
  if (sx !== 1 || sy !== 1) ctx.scale(sx || 1e-4, sy || 1e-4);
  draw(ctx);
  ctx.restore();
}
