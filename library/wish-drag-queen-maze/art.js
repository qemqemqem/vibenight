// Pixel art, all drawn in code on the low-resolution buffer: a 5×7 font,
// the queen, the zombies, the drinks and little icons.

// ---- 5×7 pixel font ------------------------------------------------------------
const GLYPHS = {
  A: '.###.|#...#|#...#|#####|#...#|#...#|#...#', B: '####.|#...#|#...#|####.|#...#|#...#|####.',
  C: '.###.|#...#|#....|#....|#....|#...#|.###.', D: '####.|#...#|#...#|#...#|#...#|#...#|####.',
  E: '#####|#....|#....|####.|#....|#....|#####', F: '#####|#....|#....|####.|#....|#....|#....',
  G: '.###.|#...#|#....|#.###|#...#|#...#|.####', H: '#...#|#...#|#...#|#####|#...#|#...#|#...#',
  I: '.###.|..#..|..#..|..#..|..#..|..#..|.###.', J: '..###|...#.|...#.|...#.|...#.|#..#.|.##..',
  K: '#...#|#..#.|#.#..|##...|#.#..|#..#.|#...#', L: '#....|#....|#....|#....|#....|#....|#####',
  M: '#...#|##.##|#.#.#|#.#.#|#...#|#...#|#...#', N: '#...#|#...#|##..#|#.#.#|#..##|#...#|#...#',
  O: '.###.|#...#|#...#|#...#|#...#|#...#|.###.', P: '####.|#...#|#...#|####.|#....|#....|#....',
  Q: '.###.|#...#|#...#|#...#|#.#.#|#..#.|.##.#', R: '####.|#...#|#...#|####.|#.#..|#..#.|#...#',
  S: '.####|#....|#....|.###.|....#|....#|####.', T: '#####|..#..|..#..|..#..|..#..|..#..|..#..',
  U: '#...#|#...#|#...#|#...#|#...#|#...#|.###.', V: '#...#|#...#|#...#|#...#|#...#|.#.#.|..#..',
  W: '#...#|#...#|#...#|#.#.#|#.#.#|#.#.#|.#.#.', X: '#...#|#...#|.#.#.|..#..|.#.#.|#...#|#...#',
  Y: '#...#|#...#|.#.#.|..#..|..#..|..#..|..#..', Z: '#####|....#|...#.|..#..|.#...|#....|#####',
  0: '.###.|#...#|#..##|#.#.#|##..#|#...#|.###.', 1: '..#..|.##..|..#..|..#..|..#..|..#..|.###.',
  2: '.###.|#...#|....#|...#.|..#..|.#...|#####', 3: '####.|....#|....#|.###.|....#|....#|####.',
  4: '...#.|..##.|.#.#.|#..#.|#####|...#.|...#.', 5: '#####|#....|####.|....#|....#|#...#|.###.',
  6: '..##.|.#...|#....|####.|#...#|#...#|.###.', 7: '#####|....#|...#.|..#..|.#...|.#...|.#...',
  8: '.###.|#...#|#...#|.###.|#...#|#...#|.###.', 9: '.###.|#...#|#...#|.####|....#|...#.|.##..',
  '!': '..#..|..#..|..#..|..#..|..#..|.....|..#..', '?': '.###.|#...#|....#|...#.|..#..|.....|..#..',
  '.': '.....|.....|.....|.....|.....|.....|..#..', ',': '.....|.....|.....|.....|.....|..#..|.#...',
  "'": '..#..|..#..|.....|.....|.....|.....|.....', '-': '.....|.....|.....|.###.|.....|.....|.....',
  ':': '.....|..#..|.....|.....|.....|..#..|.....', '+': '.....|..#..|..#..|#####|..#..|..#..|.....',
  '/': '....#|...#.|...#.|..#..|.#...|.#...|#....', '&': '.##..|#..#.|#.#..|.#...|#.#.#|#..#.|.##.#',
  '(': '...#.|..#..|.#...|.#...|.#...|..#..|...#.', ')': '.#...|..#..|...#.|...#.|...#.|..#..|.#...',
  '#': '.#.#.|.#.#.|#####|.#.#.|#####|.#.#.|.#.#.', '*': '.....|..#..|#.#.#|.###.|#.#.#|..#..|.....',
  '=': '.....|.....|#####|.....|#####|.....|.....', '"': '.#.#.|.#.#.|.....|.....|.....|.....|.....',
  '%': '##..#|##.#.|...#.|..#..|.#...|.#.##|#..##', '<': '...#.|..#..|.#...|#....|.#...|..#..|...#.',
  '>': '.#...|..#..|...#.|....#|...#.|..#..|.#...',
  ' ': '.....|.....|.....|.....|.....|.....|.....',
};
GLYPHS['~'] = '.....|.#.#.|#####|#####|.###.|..#..|.....';   // ~ draws a heart
const BITS = {};
for (const [k, v] of Object.entries(GLYPHS)) BITS[k] = v.split('|').map(r => [...r].map(ch => ch === '#'));

export const GLYPH_W = 6;   // advance per glyph at scale 1 (5 + 1 gap)
export const textWidth = (str, scale = 1) => Math.max(0, String(str).length * GLYPH_W * scale - scale);

const cache = new Map();
// Renders text (with a dark outline) to a small canvas, cached.
export function textCanvas(str, scale = 1, color = '#fff', outline = '#12051c') {
  str = String(str).toUpperCase();
  const key = `${str}|${scale}|${color}|${outline}`;
  let cv = cache.get(key);
  if (cv) return cv;
  if (cache.size > 400) cache.clear();
  const pad = outline ? 1 : 0;
  cv = document.createElement('canvas');
  cv.width = Math.max(1, textWidth(str, scale) + pad * 2);
  cv.height = 7 * scale + pad * 2;
  const g = cv.getContext('2d');
  const paint = (ox, oy, col) => {
    g.fillStyle = col;
    let x = pad + ox;
    for (const ch of str) {
      const bits = BITS[ch] ?? BITS['?'];
      for (let r = 0; r < 7; r++) for (let c = 0; c < 5; c++) if (bits[r][c]) g.fillRect(x + c * scale, pad + oy + r * scale, scale, scale);
      x += GLYPH_W * scale;
    }
  };
  if (outline) for (const [dx, dy] of [[-1, 0], [1, 0], [0, -1], [0, 1], [-1, -1], [1, 1], [-1, 1], [1, -1]]) paint(dx, dy, outline);
  paint(0, 0, color);
  cache.set(key, cv);
  return cv;
}

// align: 'left' | 'center' | 'right'; (x, y) is the top of the text.
export function text(g, str, x, y, { scale = 1, color = '#fff', outline = '#12051c', align = 'left', alpha = 1 } = {}) {
  const cv = textCanvas(str, scale, color, outline);
  const pad = outline ? 1 : 0;
  let dx = x - pad;
  if (align === 'center') dx = x - Math.floor(cv.width / 2);
  else if (align === 'right') dx = x - cv.width + pad;
  if (alpha < 1) g.globalAlpha = alpha;
  g.drawImage(cv, Math.round(dx), Math.round(y - pad));
  if (alpha < 1) g.globalAlpha = 1;
}

// ---- colours ---------------------------------------------------------------------
export function shade(hex, f) {
  const m = /^#?([0-9a-f]{6})$/i.exec(hex ?? '');
  if (!m) return hex;
  const n = parseInt(m[1], 16);
  const ch = s => Math.max(0, Math.min(255, Math.round(f < 0 ? s * (1 + f) : s + (255 - s) * f)));
  return `rgb(${ch(n >> 16)},${ch((n >> 8) & 255)},${ch(n & 255)})`;
}
export const OUT = '#14061d';

// A pixel painter around a feet point, optionally mirrored left↔right.
function painter(g, x, y, mirror) {
  return (px, py, w, h, c) => {
    g.fillStyle = c;
    g.fillRect(mirror ? x - px - w + 1 : x + px, y + py, w, h);
  };
}

// ---- the queen ---------------------------------------------------------------------
// o: { face: 'D'|'U'|'L'|'R', step: 0..3 walk frame (or -1 standing), dress, wig, skin, t, wave }
export function queen(g, x, y, o) {
  x = Math.round(x); y = Math.round(y);
  const face = o.face ?? 'D';
  const side = face === 'L' || face === 'R';
  const P = painter(g, x, y, face === 'L');
  const dress = o.dress ?? '#ff4fd8', dressD = shade(dress, -0.35), dressL = shade(dress, 0.35);
  const wig = o.wig ?? '#fff2a8', wigD = shade(wig, -0.3), wigL = shade(wig, 0.5);
  const skin = o.skin ?? '#e9b48a', skinD = shade(skin, -0.2);
  const heel = '#ff2a5a';
  const step = o.step ?? -1;
  const t = Math.max(0, o.t ?? 0);
  const sway = step < 0 ? 0 : (step % 2 === 0 ? 1 : -1) * (side ? 0 : 1);

  // shadow
  g.fillStyle = 'rgba(0,0,0,0.45)';
  g.fillRect(x - 4, y, 9, 1); g.fillRect(x - 3, y + 1, 7, 1);

  // legs + heels
  if (side) {
    const fwd = step < 0 ? 0 : [2, 1, -1, 1][step];
    const back = -fwd;
    P(back, -6, 1, 5, skinD); P(back - 1, -1, 2, 1, shade(heel, -0.3));
    P(fwd, -6, 1, 5, skin); P(fwd, -1, 2, 1, heel); P(fwd + 1, -1, 1, 1, OUT);
  } else {
    const lift = step < 0 ? -1 : step % 2;
    const lL = lift === 0 ? 1 : 0, lR = lift === 1 ? 1 : 0;
    P(-2, -6 - lL, 1, 5, skin); P(-3, -1 - lL, 2, 1, heel);
    P(2, -6 - lR, 1, 5, skinD); P(2, -1 - lR, 2, 1, heel);
  }

  // dress: an hourglass, the skirt swinging with her hips
  const rows = side
    ? [[-7, -2, 5], [-8, -2, 5], [-9, -1, 4], [-10, -1, 3], [-11, -2, 4], [-12, -2, 4], [-13, -1, 3]]
    : [[-7, -3 + sway, 7], [-8, -3 + sway, 7], [-9, -2 + sway, 5], [-10, -1, 3], [-11, -2, 5], [-12, -2, 5], [-13, -2, 5]];
  for (const [ry, rx, w] of rows) {
    P(rx, ry, w, 1, dress);
    P(rx + w - 1, ry, 1, 1, dressD);
  }
  P(side ? -1 : -1, -10, side ? 3 : 3, 1, '#ffd23f');   // gold belt
  // sequins catch the light
  for (let k = 0; k < 3; k++) {
    const r = rows[(Math.floor(t * 7) + k * 3) % rows.length];
    const sx = r[1] + ((Math.floor(t * 5) + k * 2) % r[2]);
    P(sx, r[0], 1, 1, k === 0 ? '#ffffff' : dressL);
  }
  // shoulders + neck
  if (!side) { P(-2, -14, 5, 1, skin); P(0, -15, 1, 1, skinD); } else { P(-1, -14, 3, 1, skin); }

  // arms: one hand on her hip, the other up in a vogue (waving)
  const wave = o.wave ?? Math.sin(t * 6);
  if (face === 'D') {
    P(-3, -13, 1, 2, skin); P(-4, -11, 1, 1, skin); P(-3, -10, 1, 1, skin);          // hand on hip
    const up = wave > 0;
    P(3, -14, 1, 1, skin); P(4, up ? -16 : -15, 1, 2, skin); P(up ? 5 : 4, up ? -17 : -16, 1, 1, skin);
    if (up) P(5, -19, 2, 2, '#59f3ff');   // a little fan
  } else if (face === 'U') {
    P(-3, -13, 1, 3, skinD); P(3, -13, 1, 3, skinD);
  } else {
    const sw = step < 0 ? 0 : (step % 2 ? 1 : -1);
    P(sw, -12, 1, 3, skinD); P(sw + 1, -10, 1, 1, skinD);
  }

  // head
  const hx = side ? 0 : -2;
  if (face !== 'U') {
    P(hx, -19, side ? 4 : 5, 4, skin);
    P(side ? 1 : -1, -15, 3, 1, skin);
  }
  // wig: big volume behind and around the head
  const wigRows = side
    ? [[-26, -3, 5], [-25, -5, 8], [-24, -6, 9], [-23, -6, 9], [-22, -6, 6], [-21, -6, 5], [-20, -6, 5], [-19, -6, 5], [-18, -6, 5], [-17, -5, 4], [-16, -5, 3], [-15, -4, 2]]
    : [[-26, -2, 5], [-25, -4, 9], [-24, -5, 11], [-23, -5, 11], [-22, -5, 11], [-21, -6, 3], [-20, -6, 3], [-19, -6, 3], [-18, -6, 3], [-17, -5, 2], [-16, -5, 2], [-15, -4, 1]];
  for (const [ry, rx, w] of wigRows) P(rx, ry, w, 1, wig);
  if (!side) for (const [ry, rx, w] of wigRows.slice(5)) P(-rx - w + 1, ry, w, 1, wigD);
  if (face === 'U') { P(-5, -21, 11, 7, wig); P(1, -21, 5, 7, wigD); }
  // bangs + highlights
  if (face === 'D') { P(-3, -21, 7, 1, wig); P(-2, -20, 2, 1, wig); P(2, -20, 1, 1, wigD); }
  else if (side) { P(-1, -21, 5, 1, wig); P(2, -20, 2, 1, wig); }
  P(-3, -25, 2, 1, wigL); P(-4, -24, 1, 2, wigL);
  // tiara
  P(-2, -27, 1, 1, '#ffd23f'); P(0, -28, 1, 2, '#ffd23f'); P(2, -27, 1, 1, '#ffd23f'); P(-1, -27, 3, 1, '#ffd23f');
  if (Math.floor(t * 3) % 4 === 0) P(0, -29, 1, 1, '#ffffff');
  // face
  if (face === 'D') {
    P(-1, -19, 1, 1, '#b46bff'); P(1, -19, 1, 1, '#b46bff');      // eyeshadow
    P(-1, -18, 1, 1, OUT); P(1, -18, 1, 1, OUT);                  // eyes
    P(-2, -17, 1, 1, '#ff7aa8'); P(2, -17, 1, 1, '#ff7aa8');      // blush
    P(-1, -16, 3, 1, '#ff2a5a'); P(0, -16, 1, 1, '#c8103c');     // lips
  } else if (side) {
    P(2, -19, 1, 1, '#b46bff'); P(2, -18, 1, 1, OUT); P(3, -18, 1, 1, OUT);
    P(2, -16, 2, 1, '#ff2a5a'); P(1, -17, 1, 1, '#ff7aa8');
  }
}

// ---- zombies -------------------------------------------------------------------------
// o: { face, step, shirt, t, scared, flash, wig (a snatched wig colour or null), seed }
export function zombie(g, x, y, o) {
  x = Math.round(x); y = Math.round(y);
  const face = o.face ?? 'D';
  const side = face === 'L' || face === 'R';
  const P = painter(g, x, y, face === 'L');
  const t = Math.max(0, o.t ?? 0);
  const seed = o.seed ?? 0;
  const scared = !!o.scared;
  const flash = scared && o.flash;
  const skin = flash ? '#ffffff' : scared ? '#c9b6ff' : '#86c95a';
  const skinD = flash ? '#d8d0ff' : scared ? '#9a86e0' : '#5f9a3e';
  const shirt = flash ? '#e8e4ff' : scared ? '#4a5ae8' : (o.shirt ?? '#3a6ea5');
  const shirtD = shade(shirt, -0.35);
  const pants = '#2a2d44';
  const step = o.step ?? -1;
  const bob = step < 0 ? 0 : step % 2;
  const loll = Math.floor(t * 1.7 + seed) % 3 === 0 ? 1 : 0;   // the head lolls now and then

  g.fillStyle = 'rgba(0,0,0,0.45)';
  g.fillRect(x - 4, y, 9, 1); g.fillRect(x - 3, y + 1, 7, 1);

  // legs: one stiff, one dragging
  if (side) {
    const a = step < 0 ? 0 : [1, 0, -1, 0][step];
    P(-1 - a, -5, 1, 4, pants); P(-2 - a, -1, 2, 1, '#14141c');
    P(1 + a, -5, 1, 4, shade(pants, 0.15)); P(1 + a, -1, 2, 1, '#14141c');
  } else {
    P(-2, -5 + (bob ? 1 : 0), 1, 4 - (bob ? 1 : 0), pants); P(-3, -1, 2, 1, '#14141c');
    P(1, -5, 1, 4, pants); P(1, -1, 2, 1, '#14141c');
  }
  // shirt with a torn hem
  P(-2, -11 + bob, 5, 6 - bob, shirt);
  P(2, -11 + bob, 1, 6 - bob, shirtD);
  P(-2, -5, 1, 1, shirt); P(0, -5, 1, 1, shirt); P(2, -5, 1, 1, shirtD);
  P(-1, -9 + bob, 1, 1, shade(shirt, 0.3));   // a stain of party punch

  const glow = ['#59f3ff', '#ff4fd8', '#b6ff3f', '#ffd23f'][seed % 4];
  if (scared) {
    // starstruck: arms flailing up
    const f = Math.floor(t * 10) % 2;
    P(-4, -15 - f, 1, 4, skin); P(-5, -16 - f, 1, 1, skin);
    P(4, -15 - (1 - f), 1, 4, skin); P(5, -16 - (1 - f), 1, 1, skin);
  } else if (side) {
    // arms straight out in front, shambling
    const a = Math.sin(t * 5 + seed) > 0 ? 0 : 1;
    P(2, -10 + bob + a, 5, 1, skinD); P(7, -10 + bob + a, 1, 1, skinD);
    P(2, -9 + bob, 5, 1, skin); P(7, -9 + bob, 1, 2, skin);
    P(8, -11 + bob, 1, 3, glow);
  } else if (face === 'D') {
    P(-4, -9 + bob, 2, 2, skin); P(3, -9 + bob, 2, 2, skin);
    P(4, -12 + bob, 1, 3, glow);
  } else {
    P(-3, -11 + bob, 1, 3, skinD); P(3, -11 + bob, 1, 3, skinD);
  }

  // head
  const hy = -16 + bob, hx = -2 + (side ? loll : 0);
  P(hx, hy, 5, 5, skin);
  P(hx + 4, hy, 1, 5, skinD);
  if (o.wig) {
    const w = o.wig, wd = shade(o.wig, -0.3);
    P(hx - 1, hy - 3, 7, 3, w); P(hx - 1, hy, 1, 3, w); P(hx + 5, hy, 1, 3, wd); P(hx, hy - 4, 4, 1, w);
    P(hx + 1, hy - 3, 2, 1, shade(o.wig, 0.5));
  } else {
    P(hx, hy - 1, 4, 1, '#3a2a4a'); P(hx + 1, hy - 2, 1, 1, '#3a2a4a'); P(hx + 3, hy - 2, 1, 1, '#3a2a4a');
  }
  if (face === 'U') return;
  if (scared) {
    const e = side ? [hx + 2, hx + 4] : [hx + 1, hx + 3];
    P(e[0], hy + 1, 1, 1, '#ff3fa8'); P(e[1], hy + 1, 1, 1, '#ff3fa8');
    P(side ? hx + 3 : hx + 2, hy + 3, 1, 1, OUT);
  } else if (side) {
    P(hx + 2, hy + 1, 2, 2, '#f4f4e0'); P(hx + 3, hy + 2, 1, 1, OUT);
    P(hx + 3, hy + 4, 2, 1, '#3a1a2a'); P(hx + 4, hy + 4, 1, 1, '#f4f4e0');
  } else {
    P(hx, hy + 1, 2, 2, '#f4f4e0'); P(hx + 1, hy + 2, 1, 1, OUT);
    P(hx + 3, hy + 2, 1, 1, OUT);
    P(hx + 1, hy + 4, 3, 1, '#3a1a2a'); P(hx + 2, hy + 4, 1, 1, '#f4f4e0');
  }
}

// ---- drinks ------------------------------------------------------------------------
export const DRINKS = [
  { name: 'COSMO', liquid: '#ff4f9a', garnish: '#ff2a3a' },
  { name: 'BLUE LAGOON', liquid: '#3fb8ff', garnish: '#ffd23f' },
  { name: 'APPLETINI', liquid: '#9bff4f', garnish: '#ff4fd8' },
  { name: 'SUNRISE', liquid: '#ff9a2a', garnish: '#59f3ff' },
];
export function cocktail(g, x, y, kind, t) {
  x = Math.round(x); y = Math.round(y);
  const d = DRINKS[kind % DRINKS.length];
  const P = (px, py, w, h, c) => { g.fillStyle = c; g.fillRect(x + px, y + py, w, h); };
  P(-3, -4, 7, 1, '#d8f6ff');                    // rim
  P(-3, -3, 7, 1, d.liquid); P(-2, -2, 5, 1, d.liquid); P(-1, -1, 3, 1, d.liquid);
  P(-2, -3, 1, 1, shade(d.liquid, 0.5));
  P(0, 0, 1, 3, '#d8f6ff'); P(-2, 3, 5, 1, '#d8f6ff');
  // umbrella + garnish
  P(2, -7, 1, 3, '#ffffff');
  P(1, -8, 4, 1, d.garnish); P(2, -9, 2, 1, d.garnish);
  if (Math.floor(t * 4) % 2) P(-3, -4, 1, 1, '#ffffff');
}
export function bubbly(g, x, y, t) {
  x = Math.round(x); y = Math.round(y);
  const P = (px, py, w, h, c) => { g.fillStyle = c; g.fillRect(x + px, y + py, w, h); };
  P(-2, -4, 5, 8, '#1f6b3a'); P(2, -4, 1, 8, '#134526');
  P(-1, -7, 3, 3, '#1f6b3a'); P(-1, -9, 3, 2, '#ffd23f'); P(-2, -1, 5, 2, '#fff2a8');
  P(-1, -6, 1, 2, '#6fe39a');
  const f = Math.floor(t * 8);
  for (let k = 0; k < 3; k++) {
    const by = -10 - ((f + k * 3) % 8);
    P(((f + k) % 3) - 1, by, 1, 1, '#fff6d0');
  }
}

// ---- icons -----------------------------------------------------------------------
export function wigIcon(g, x, y, color, lost) {
  const c = lost ? '#3a2a4a' : color, d = lost ? '#2a1d38' : shade(color, -0.3);
  const P = (px, py, w, h, col) => { g.fillStyle = col; g.fillRect(x + px, y + py, w, h); };
  P(1, 0, 5, 1, c); P(0, 1, 7, 2, c); P(0, 3, 2, 3, c); P(5, 3, 2, 3, d); P(2, 3, 3, 1, c);
  if (!lost) P(1, 1, 2, 1, shade(color, 0.5));
  else { P(0, 0, 1, 1, '#ff2a5a'); P(1, 1, 1, 1, '#ff2a5a'); P(5, 4, 1, 1, '#ff2a5a'); P(6, 5, 1, 1, '#ff2a5a'); P(6, 0, 1, 1, '#ff2a5a'); P(5, 1, 1, 1, '#ff2a5a'); P(0, 5, 1, 1, '#ff2a5a'); P(1, 4, 1, 1, '#ff2a5a'); }
}
export function crownIcon(g, x, y) {
  const P = (px, py, w, h, col) => { g.fillStyle = col; g.fillRect(x + px, y + py, w, h); };
  P(0, 1, 1, 3, '#ffd23f'); P(2, 0, 1, 4, '#ffd23f'); P(4, 1, 1, 3, '#ffd23f'); P(0, 3, 5, 2, '#ffd23f');
  P(2, 3, 1, 1, '#ff4fd8');
}
export function zombieIcon(g, x, y) {
  const P = (px, py, w, h, col) => { g.fillStyle = col; g.fillRect(x + px, y + py, w, h); };
  P(0, 0, 5, 5, '#86c95a'); P(0, 1, 2, 2, '#f4f4e0'); P(1, 2, 1, 1, OUT); P(3, 2, 1, 1, OUT); P(1, 4, 3, 1, '#3a1a2a');
}
