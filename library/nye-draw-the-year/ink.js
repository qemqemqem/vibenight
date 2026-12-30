// Drawings, shared by the big screen and the phones.
//
// A drawing is a list of strokes. A stroke is a flat array [color, pen, x0, y0, x1, y1, …]: color indexes INK,
// pen indexes PENS (or is FILL), and x, y are whole numbers from 0 to 1000 across a square sheet of paper.
// On the wire it's text: 1 character for the color, 1 for the pen and 4 for each point, with '.' between strokes.

export const PAPER = '#fffdf7';
export const INK = ['#1f1a24', '#e2352f', '#f6861f', '#ffc81f', '#2f9a4b', '#45b4e8', '#2a55d4', '#8745c4', '#ff86b3', '#f2c08d', '#8a5430', PAPER];
export const COLOR_NAMES = ['black', 'red', 'orange', 'yellow', 'green', 'light blue', 'blue', 'purple', 'pink', 'tan', 'brown', 'eraser'];
export const ERASER = INK.length - 1;
export const PENS = [0.011, 0.028, 0.07];   // line widths, as a share of the sheet
export const FILL = PENS.length;            // draws an outline and fills it in
export const MAX_POINTS = 2400;             // about 10 KB on the wire
const ROUND = 24;                           // how far from a corner its rounding may start
const BALLOT_BYTES = 180_000;               // vn.phoneState holds 200 KB: a whole ballot has to fit

export const countPoints = strokes => strokes.reduce((n, s) => n + (s.length - 2) / 2, 0);
/** How many points each of n drawings may keep, for all of them to fit in one phone state. */
export const ballotPoints = n => Math.min(MAX_POINTS, Math.floor(BALLOT_BYTES / Math.max(1, n) / 4.6));

const ABC = '0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz-_';
export function pack(strokes) {
  return strokes.map(s => {
    let t = ABC[s[0]] + ABC[s[1]];
    for (let i = 2; i < s.length; i++) t += ABC[s[i] >> 6] + ABC[s[i] & 63];
    return t;
  }).join('.');
}
/** Back to strokes, or null if it isn't a drawing. */
export function unpack(text) {
  if (text === '') return [];
  if (typeof text !== 'string' || !/^[\w-]{2}([\w-]{4})+(\.[\w-]{2}([\w-]{4})+)*$/.test(text)) return null;
  const out = [];
  for (const t of text.split('.')) {
    const s = [ABC.indexOf(t[0]), ABC.indexOf(t[1])];
    if (s[0] >= INK.length || s[1] > FILL) return null;
    for (let i = 2; i < t.length; i += 2) s.push(Math.min(1000, ABC.indexOf(t[i]) * 64 + ABC.indexOf(t[i + 1])));
    out.push(s);
  }
  return out;
}

/** Drop the points of a stroke that lie within eps of the line through their neighbors (Ramer–Douglas–Peucker). */
export function thin(stroke, eps) {
  const n = (stroke.length - 2) / 2, X = i => stroke[2 + 2 * i], Y = i => stroke[3 + 2 * i];
  if (n <= 2) return stroke;
  const keep = new Uint8Array(n);
  keep[0] = keep[n - 1] = 1;
  const todo = [[0, n - 1]];
  while (todo.length) {
    const [a, b] = todo.pop(), dx = X(b) - X(a), dy = Y(b) - Y(a), len = Math.hypot(dx, dy);
    let far = eps, at = -1;
    for (let i = a + 1; i < b; i++) {
      const px = X(i) - X(a), py = Y(i) - Y(a), d = len < 1 ? Math.hypot(px, py) : Math.abs(px * dy - py * dx) / len;
      if (d > far) { far = d; at = i; }
    }
    if (at >= 0) { keep[at] = 1; todo.push([a, at], [at, b]); }
  }
  const out = stroke.slice(0, 2);
  for (let i = 0; i < n; i++) if (keep[i]) out.push(X(i), Y(i));
  return out;
}
/** The same drawing in at most max points, changed as little as that takes. */
export function simplify(strokes, max = MAX_POINTS) {
  if (countPoints(strokes) <= max) return strokes;
  const at = eps => strokes.map(s => thin(s, eps));
  let lo = 0, hi = 60, best = at(hi);
  if (countPoints(best) > max) {           // thousands of dots: keep the first ones
    let n = 0;
    return best.filter(s => (n += (s.length - 2) / 2) <= max);
  }
  while (hi - lo > 0.4) {
    const mid = (lo + hi) / 2, out = at(mid);
    if (countPoints(out) <= max) { hi = mid; best = out; } else lo = mid;
  }
  return best;
}

// A finger that runs off the paper leaves points on its border. A corner there stays square, so a filled sky reaches it.
const border = (s, i) => [s[2 + 2 * i], s[3 + 2 * i]].some(v => v === 0 || v === 1000);

/**
 * Draw strokes on a square of the given size. progress below 1 stops partway, to replay the drawing.
 * Returns where the pen ended up: { x, y } from 0 to 1000 and its color, or null if nothing was drawn.
 */
export function paint(ctx, strokes, size, progress = 1) {
  let left = progress >= 1 ? Infinity : Math.round(countPoints(strokes) * progress), pen = null;
  const k = size / 1000;
  ctx.lineCap = ctx.lineJoin = 'round';
  for (const s of strokes) {
    const all = (s.length - 2) / 2, n = Math.min(all, left);
    if (n <= 0) return pen;
    left -= all;
    pen = { x: s[2 * n], y: s[1 + 2 * n], color: INK[s[0]] };
    const X = i => s[2 + 2 * i] * k, Y = i => s[3 + 2 * i] * k, fill = s[1] === FILL;
    ctx.fillStyle = ctx.strokeStyle = INK[s[0]];
    ctx.lineWidth = Math.max(0.8, (fill ? PENS[0] : PENS[s[1]]) * size);
    ctx.beginPath();
    if (n === 1) { ctx.arc(X(0), Y(0), ctx.lineWidth / 2, 0, 7); ctx.fill(); continue; }
    ctx.moveTo(X(0), Y(0));
    // Round each corner a little. Close points make a smooth curve this way, and a box with four points stays a box.
    for (let i = 1; i < n - 1; i++) {
      const a = Math.hypot(X(i) - X(i - 1), Y(i) - Y(i - 1)), b = Math.hypot(X(i + 1) - X(i), Y(i + 1) - Y(i)), r = border(s, i) ? 0 : Math.min(ROUND * k, a / 2, b / 2);
      ctx.lineTo(X(i) + (X(i - 1) - X(i)) * r / (a || 1), Y(i) + (Y(i - 1) - Y(i)) * r / (a || 1));
      ctx.quadraticCurveTo(X(i), Y(i), X(i) + (X(i + 1) - X(i)) * r / (b || 1), Y(i) + (Y(i + 1) - Y(i)) * r / (b || 1));
    }
    ctx.lineTo(X(n - 1), Y(n - 1));
    if (fill) { ctx.closePath(); ctx.fill(); }
    ctx.stroke();
  }
  return pen;
}
/** Clear a canvas to paper and draw on it, at its full pixel size. */
export function paintSheet(canvas, strokes, progress = 1) {
  const ctx = canvas.getContext('2d');
  ctx.fillStyle = PAPER;
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  return paint(ctx, strokes, canvas.width, progress);
}
