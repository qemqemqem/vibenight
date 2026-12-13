// A hand-made 5×7 arcade font, drawn pixel by pixel into the low-res buffers.
// Characters it doesn't know (accents, emoji in names) are rasterised from the
// system font once and thresholded, so every name still comes out as pixels.
// Rendered strings are cached as small canvases, so the HUD costs a few drawImage calls.

const RAW = {
  A: '.###.#...##...#######...##...##...#', B: '####.#...##...#####.#...##...#####.',
  C: '.###.#...##....#....#....#...#.###.', D: '####.#...##...##...##...##...#####.',
  E: '######....#....####.#....#....#####', F: '######....#....####.#....#....#....',
  G: '.###.#...##....#.####...##...#.###.', H: '#...##...##...#######...##...##...#',
  I: '.###...#....#....#....#....#...###.', J: '..###...#....#....#....#.#..#..##..',
  K: '#...##..#.#.#..##...#.#..#..#.#...#', L: '#....#....#....#....#....#....#####',
  M: '#...###.###.#.##.#.##...##...##...#', N: '#...##...###..##.#.##..###...##...#',
  O: '.###.#...##...##...##...##...#.###.', P: '####.#...##...#####.#....#....#....',
  Q: '.###.#...##...##...##.#.##..#..##.#', R: '####.#...##...#####.#.#..#..#.#...#',
  S: '.#####....#.....###.....#....#####.', T: '#####..#....#....#....#....#....#..',
  U: '#...##...##...##...##...##...#.###.', V: '#...##...##...##...##...#.#.#...#..',
  W: '#...##...##...##.#.##.#.##.#.#.#.#.', X: '#...##...#.#.#...#...#.#.#...##...#',
  Y: '#...##...#.#.#...#....#....#....#..', Z: '#####....#...#...#...#...#....#####',
  0: '.###.#...##..###.#.###..##...#.###.', 1: '..#...##....#....#....#....#...###.',
  2: '.###.#...#....#...#...#...#...#####', 3: '#####...#...#.....#.....##...#.###.',
  4: '...#...##..#.#.#..#.#####...#....#.', 5: '######....####.....#....##...#.###.',
  6: '..##..#...#....####.#...##...#.###.', 7: '#####....#...#...#...#....#....#...',
  8: '.###.#...##...#.###.#...##...#.###.', 9: '.###.#...##...#.####....#...#..##..',
  '!': '..#....#....#....#....#.........#..', '?': '.###.#...#....#...#...#.........#..',
  '.': '................................#..', ',': '...........................#...#...',
  ':': '.......#...................#.......', '-': '................###................',
  '+': '.......#....#..#####..#....#.......', "'": '..#....#...#.......................',
  '/': '....#...#....#...#...#....#...#....', '#': '.#.#.#####.#.#..#.#..#.#.#####.#.#.',
  '%': '##..###..#...#...#...#...#..###..##', '&': '.##..#..#.#.#...#...#.#.##..#..##.#',
  '(': '...#...#...#....#....#.....#.....#.', ')': '.#.....#.....#....#....#...#...#...',
  '*': '..#....#...###.#####.###...#....#..', '♥': '......#.#.##########.###...#.......',
  '"': '.#.#..#.#..........................', '=': '..........#####.....#####..........',
  '·': '.................#.................', ' ': '...................................',
};
const NARROW = new Set(['!', '.', ',', ':', "'", '(', ')', '·', '"']);
const ALIAS = { '✦': '*', '❤': '♥', '❤️': '♥', '—': '-', '–': '-', '…': '.', '’': "'", '‘': "'", '“': '"', '”': '"', '×': 'X' };

const glyphs = new Map();   // char → { w, rows: [[0/1 × w] × 7] }

function makeGlyph(bits) {
  const rows = [];
  for (let y = 0; y < 7; y++) rows.push([...bits.slice(y * 5, y * 5 + 5)].map(c => (c === '#' ? 1 : 0)));
  return { w: 5, rows };
}
for (const [ch, bits] of Object.entries(RAW)) {
  const g = makeGlyph(bits);
  if (NARROW.has(ch)) {
    let lo = 5, hi = -1;
    for (const r of g.rows) r.forEach((v, x) => { if (v) { lo = Math.min(lo, x); hi = Math.max(hi, x); } });
    if (hi >= lo) { g.rows = g.rows.map(r => r.slice(lo, hi + 1)); g.w = hi - lo + 1; }
  }
  if (ch === ' ') g.w = 3;
  glyphs.set(ch, g);
}

// Anything else: draw it with the system font at 9 px, threshold the alpha, keep the pixels.
let scratch = null;
function fallbackGlyph(ch) {
  scratch ??= document.createElement('canvas');
  scratch.width = 16; scratch.height = 12;
  const c = scratch.getContext('2d', { willReadFrequently: true });
  c.clearRect(0, 0, 16, 12);
  c.font = 'bold 9px sans-serif';
  c.textBaseline = 'alphabetic';
  c.fillStyle = '#fff';
  c.fillText(ch, 1, 8);
  const w = Math.max(3, Math.min(14, Math.ceil(c.measureText(ch).width)));
  const d = c.getImageData(1, 1, w, 9).data;
  // fit 9 rows into 7: keep rows 1..7 of the scratch (ascender row dropped), so caps line up
  const rows = [];
  let any = false;
  for (let y = 0; y < 7; y++) {
    const r = [];
    for (let x = 0; x < w; x++) { const on = d[((y + 1) * w + x) * 4 + 3] > 110 ? 1 : 0; r.push(on); any ||= !!on; }
    rows.push(r);
  }
  return any ? { w, rows } : glyphs.get('?');
}

function glyph(ch) {
  ch = ALIAS[ch] ?? ch;
  let g = glyphs.get(ch);
  if (g) return g;
  const up = ch.toUpperCase();
  if (up !== ch && glyphs.has(up)) return glyphs.get(up);
  g = fallbackGlyph(ch);
  glyphs.set(ch, g);
  return g;
}

const chars = s => [...String(s).replace(/️/g, '')];

/** Width in buffer pixels of a string at a scale. */
export function textWidth(str, scale = 1) {
  const cs = chars(str);
  if (!cs.length) return 0;
  let w = 0;
  for (const ch of cs) w += (glyph(ch).w + 1) * scale;
  return w - scale;
}

const cache = new Map();
/**
 * A cached canvas with the string drawn on it.
 * opts: scale, color (or colors: one per row of the 7, a vertical gradient), outline (colour, 1 px), shadow (colour, 1 px down-right).
 */
function render(str, { scale = 1, color = '#fff', colors = null, outline = '#10061c', shadow = null } = {}) {
  const key = `${str}|${scale}|${color}|${colors?.join(',')}|${outline}|${shadow}`;
  let cv = cache.get(key);
  if (cv) return cv;
  if (cache.size > 400) cache.clear();
  const cs = chars(str);
  const pad = 2;
  const w = textWidth(str, scale) + pad * 2 + 1;
  const h = 7 * scale + pad * 2 + 1;
  cv = document.createElement('canvas');
  cv.width = Math.max(1, w); cv.height = h;
  const c = cv.getContext('2d');
  const cells = [];
  let x = pad;
  for (const ch of cs) {
    const g = glyph(ch);
    g.rows.forEach((r, gy) => r.forEach((on, gx) => { if (on) cells.push([x + gx * scale, pad + gy * scale, gy]); }));
    x += (g.w + 1) * scale;
  }
  if (outline) {
    c.fillStyle = outline;
    for (const [px, py] of cells) c.fillRect(px - 1, py - 1, scale + 2, scale + 2);
  }
  if (shadow) {
    c.fillStyle = shadow;
    for (const [px, py] of cells) c.fillRect(px + 1, py + 1, scale, scale);
  }
  for (const [px, py, gy] of cells) {
    c.fillStyle = colors ? colors[gy] : color;
    c.fillRect(px, py, scale, scale);
  }
  cv.pad = pad;
  cache.set(key, cv);
  return cv;
}

/** Draw text at (x, y) = top-left of the glyphs; align 'left' | 'center' | 'right'. Returns the width. */
export function drawText(ctx, str, x, y, opts = {}) {
  if (str === '' || str == null) return 0;
  const cv = render(String(str), opts);
  const w = cv.width - cv.pad * 2 - 1;
  let dx = x;
  if (opts.align === 'center') dx = x - Math.round(w / 2);
  else if (opts.align === 'right') dx = x - w;
  const a = opts.alpha ?? 1;
  if (a < 1) ctx.globalAlpha = a;
  ctx.drawImage(cv, Math.round(dx - cv.pad), Math.round(y - cv.pad));
  if (a < 1) ctx.globalAlpha = 1;
  return w;
}

/** Vertical 7-row gradient between two hex colours (for big arcade titles). */
export function ramp7(a, b) {
  const pa = hex(a), pb = hex(b);
  return Array.from({ length: 7 }, (_, i) => {
    const t = i / 6;
    return `rgb(${pa.map((v, j) => Math.round(v + (pb[j] - v) * t)).join(',')})`;
  });
}
export function hex(h) {
  const n = parseInt(h.slice(1), 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}

/** Upper-case for the arcade look, limited to a length, for player names. */
export function shout(s, max = 14) {
  const clean = String(s ?? '').replace(/[\p{Extended_Pictographic}\u200d\uFE0F]/gu, '').replace(/\s+/g, ' ').trim();
  const cs = chars((clean || 'PLAYER').toUpperCase());
  return cs.length > max ? cs.slice(0, max - 1).join('') + '.' : cs.join('');
}
