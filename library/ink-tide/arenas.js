// Arenas: rock layouts for the tide to flow around. Each generator draws rock
// into a W×H grid with a seeded random source; finish() then frames it, plugs
// diagonal gaps that ink could squeeze through, and fills any pocket of water
// that isn't connected to the main pool.
//
// Most pools are procedural (caves, symmetric isles, loose channels, reef
// cells, sandbanks) and get a generated name, so most matches are on a pool
// nobody has seen before. A few hand-themed layouts stay in the mix.
import { W, H, N } from './sim.js';

function grid() { return new Uint8Array(N); }

function disc(g, cx, cy, r) {
  const r2 = r * r;
  for (let y = Math.max(0, Math.floor(cy - r)); y <= Math.min(H - 1, Math.ceil(cy + r)); y++) {
    for (let x = Math.max(0, Math.floor(cx - r)); x <= Math.min(W - 1, Math.ceil(cx + r)); x++) {
      if ((x - cx) ** 2 + (y - cy) ** 2 <= r2) g[y * W + x] = 1;
    }
  }
}

function box(g, x0, y0, x1, y1) {
  for (let y = Math.max(0, Math.round(y0)); y <= Math.min(H - 1, Math.round(y1)); y++) {
    for (let x = Math.max(0, Math.round(x0)); x <= Math.min(W - 1, Math.round(x1)); x++) g[y * W + x] = 1;
  }
}

// A ring of rock with `gaps` openings (angles in radians, width in cells).
function ring(g, cx, cy, r, thick, gaps, gapWidth) {
  for (let y = Math.max(0, Math.floor(cy - r - thick)); y <= Math.min(H - 1, Math.ceil(cy + r + thick)); y++) {
    for (let x = Math.max(0, Math.floor(cx - r - thick)); x <= Math.min(W - 1, Math.ceil(cx + r + thick)); x++) {
      const d = Math.hypot(x - cx, y - cy);
      if (Math.abs(d - r) > thick / 2) continue;
      const a = Math.atan2(y - cy, x - cx);
      let inGap = false;
      for (const ga of gaps) {
        let da = Math.abs(a - ga) % (Math.PI * 2);
        if (da > Math.PI) da = Math.PI * 2 - da;
        if (da * r < gapWidth / 2) { inGap = true; break; }
      }
      if (!inGap) g[y * W + x] = 1;
    }
  }
}

function noise(rand, cell) {
  const gw = Math.ceil(W / cell) + 2, gh = Math.ceil(H / cell) + 2;
  const v = new Float32Array(gw * gh);
  for (let i = 0; i < v.length; i++) v[i] = rand();
  const s = t => t * t * (3 - 2 * t);
  return (x, y) => {
    const fx = x / cell, fy = y / cell;
    const ix = Math.floor(fx), iy = Math.floor(fy);
    const tx = s(fx - ix), ty = s(fy - iy);
    const a = v[iy * gw + ix], b = v[iy * gw + ix + 1], c = v[(iy + 1) * gw + ix], d = v[(iy + 1) * gw + ix + 1];
    return a + (b - a) * tx + (c - a) * ty + (a - b - c + d) * tx * ty;
  };
}

// Blobby rock: a disc whose edge wobbles with noise.
function blob(g, rand, cx, cy, r) {
  const n = noise(rand, Math.max(4, r * 0.6));
  for (let y = Math.max(0, Math.floor(cy - r * 1.4)); y <= Math.min(H - 1, Math.ceil(cy + r * 1.4)); y++) {
    for (let x = Math.max(0, Math.floor(cx - r * 1.4)); x <= Math.min(W - 1, Math.ceil(cx + r * 1.4)); x++) {
      const d = Math.hypot(x - cx, (y - cy) * 1.1);
      if (d < r * (0.7 + 0.6 * n(x, y))) g[y * W + x] = 1;
    }
  }
}

// A line of rock from (x0, y0) to (x1, y1), `r` cells either side, with round ends.
function capsule(g, x0, y0, x1, y1, r) {
  const dx = x1 - x0, dy = y1 - y0, L2 = dx * dx + dy * dy || 1;
  for (let y = Math.max(0, Math.floor(Math.min(y0, y1) - r)); y <= Math.min(H - 1, Math.ceil(Math.max(y0, y1) + r)); y++) {
    for (let x = Math.max(0, Math.floor(Math.min(x0, x1) - r)); x <= Math.min(W - 1, Math.ceil(Math.max(x0, x1) + r)); x++) {
      const t = Math.max(0, Math.min(1, ((x - x0) * dx + (y - y0) * dy) / L2));
      if ((x - x0 - t * dx) ** 2 + (y - y0 - t * dy) ** 2 <= r * r) g[y * W + x] = 1;
    }
  }
}

// Make g symmetric: the union of g and its mirror images.
function symmetrize(g, kind) {
  const src = g.slice();
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    const mx = W - 1 - x, my = H - 1 - y;
    let v = src[y * W + x];
    if (kind === 'mirror-x' || kind === 'quad') v |= src[y * W + mx];
    if (kind === 'mirror-y' || kind === 'quad') v |= src[my * W + x];
    if (kind === 'quad' || kind === 'turn') v |= src[my * W + mx];
    g[y * W + x] = v;
  }
}

const pickOf = (rand, list) => list[Math.floor(rand() * list.length)];

// Procedural pools: a fresh shape every time, and a generated name to go with it.
const PROCEDURAL = {
  // Cellular-automaton caves grown on a coarse grid, then smoothed up to full size with ragged edges.
  caves: {
    names: ['Grottoes', 'Hollows', 'Caverns', 'Sea Caves', 'Undercroft', 'Burrows'],
    make(rand) {
      const S = 8, cw = Math.ceil(W / S), ch = Math.ceil(H / S);
      let a = new Uint8Array(cw * ch), b = new Uint8Array(cw * ch);
      const fill = 0.40 + rand() * 0.06;
      for (let i = 0; i < a.length; i++) a[i] = rand() < fill ? 1 : 0;
      for (let pass = 0; pass < 5; pass++) {
        for (let y = 0; y < ch; y++) for (let x = 0; x < cw; x++) {
          let n = 0;
          for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
            if (!dx && !dy) continue;
            const xx = x + dx, yy = y + dy;
            n += xx >= 0 && yy >= 0 && xx < cw && yy < ch ? a[yy * cw + xx] : 1;   // beyond the edge counts as rock
          }
          b[y * cw + x] = n >= 5 ? 1 : n <= 3 ? 0 : a[y * cw + x];
        }
        [a, b] = [b, a];
      }
      const g = grid();
      const rag = noise(rand, 6);
      for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
        const fx = Math.min(cw - 1.001, Math.max(0, x / S - 0.5)), fy = Math.min(ch - 1.001, Math.max(0, y / S - 0.5));
        const ix = fx | 0, iy = fy | 0;
        const tx = (fx - ix) ** 2 * (3 - 2 * (fx - ix)), ty = (fy - iy) ** 2 * (3 - 2 * (fy - iy));
        const v = a[iy * cw + ix] * (1 - tx) * (1 - ty) + a[iy * cw + ix + 1] * tx * (1 - ty)
                + a[(iy + 1) * cw + ix] * (1 - tx) * ty + a[(iy + 1) * cw + ix + 1] * tx * ty;
        if (v + (rag(x, y) - 0.5) * 0.35 > 0.5) g[y * W + x] = 1;
      }
      return g;
    },
  },

  // Islands of every size, mirrored or turned so every side of the pool gets the same ground.
  isles: {
    names: ['Shoals', 'Isles', 'Keys', 'Skerries', 'Atolls', 'Stacks'],
    make(rand) {
      const g = grid();
      const sym = pickOf(rand, ['mirror-x', 'mirror-y', 'quad', 'turn']);
      const big = 2 + Math.floor(rand() * 3), small = 4 + Math.floor(rand() * 6), bars = Math.floor(rand() * 3);
      const n = sym === 'quad' ? 0.5 : 1;   // four copies: fewer, smaller pieces
      for (let i = 0; i < Math.round(big * n + 0.4); i++) blob(g, rand, 30 + rand() * (W - 60), 24 + rand() * (H - 48), 12 + rand() * 10);
      for (let i = 0; i < Math.round(small * n + 0.4); i++) blob(g, rand, 16 + rand() * (W - 32), 14 + rand() * (H - 28), 4 + rand() * 5);
      for (let i = 0; i < bars; i++) {
        const x = 40 + rand() * (W - 80), y = 30 + rand() * (H - 60), a = rand() * Math.PI, L = 14 + rand() * 22;
        capsule(g, x - Math.cos(a) * L, y - Math.sin(a) * L, x + Math.cos(a) * L, y + Math.sin(a) * L, 2.5 + rand() * 1.5);
      }
      symmetrize(g, sym);
      return g;
    },
  },

  // A loose maze: rooms on a coarse grid joined by a random spanning tree, plus some
  // extra openings, with wobbling walls and wide doorways so it never gets cramped.
  channels: {
    names: ['Channels', 'Sluices', 'Narrows', 'Locks', 'Waterways', 'Spillways'],
    make(rand) {
      const g = grid();
      const cols = 5 + Math.floor(rand() * 4), rows = 3 + Math.floor(rand() * 2);
      const cw = W / cols, ch = H / rows;
      const open = new Uint8Array(cols * rows * 2);   // per room: [0] wall to the east open, [1] wall to the south open
      const seen = new Uint8Array(cols * rows);
      const stack = [Math.floor(rand() * cols * rows)];
      seen[stack[0]] = 1;
      while (stack.length) {
        const r = stack[stack.length - 1], x = r % cols, y = (r / cols) | 0;
        const nbs = [];
        if (x > 0 && !seen[r - 1]) nbs.push([r - 1, (r - 1) * 2]);
        if (x < cols - 1 && !seen[r + 1]) nbs.push([r + 1, r * 2]);
        if (y > 0 && !seen[r - cols]) nbs.push([r - cols, (r - cols) * 2 + 1]);
        if (y < rows - 1 && !seen[r + cols]) nbs.push([r + cols, r * 2 + 1]);
        if (!nbs.length) { stack.pop(); continue; }
        const [nr, wall] = pickOf(rand, nbs);
        open[wall] = 1; seen[nr] = 1; stack.push(nr);
      }
      for (let i = 0; i < open.length; i++) if (rand() < 0.3) open[i] = 1;
      const wobX = noise(rand, 30), wobY = noise(rand, 30);
      const th = 2.4 + rand() * 1.2;
      const seg = (x0, y0, x1, y1) => {
        const steps = Math.ceil(Math.hypot(x1 - x0, y1 - y0) / 4);
        let px = x0, py = y0;
        for (let k = 1; k <= steps; k++) {
          const t = k / steps, x = x0 + (x1 - x0) * t, y = y0 + (y1 - y0) * t;
          const cx = Math.max(0, Math.min(W - 1, x)), cy = Math.max(0, Math.min(H - 1, y));
          const ox = (wobX(cx, cy) - 0.5) * 12, oy = (wobY(cx, cy) - 0.5) * 12;
          capsule(g, px, py, x + ox, y + oy, th);
          px = x + ox; py = y + oy;
        }
      };
      for (let y = 0; y < rows; y++) for (let x = 0; x < cols; x++) {
        const r = y * cols + x;
        // a closed wall is drawn whole; an open one keeps short stubs at each end
        if (x < cols - 1) {
          const wx = (x + 1) * cw, y0 = y * ch, y1 = (y + 1) * ch;
          if (!open[r * 2]) seg(wx, y0, wx, y1);
          else if (rand() < 0.6) { seg(wx, y0, wx, y0 + ch * 0.22); seg(wx, y1 - ch * 0.22, wx, y1); }
        }
        if (y < rows - 1) {
          const wy = (y + 1) * ch, x0 = x * cw, x1 = (x + 1) * cw;
          if (!open[r * 2 + 1]) seg(x0, wy, x1, wy);
          else if (rand() < 0.6) { seg(x0, wy, x0 + cw * 0.22, wy); seg(x1 - cw * 0.22, wy, x1, wy); }
        }
      }
      return g;
    },
  },

  // Reef cells: rock along the borders of random Voronoi cells, broken up by gaps,
  // with the odd rock in the middle of a cell.
  cells: {
    names: ['Reef', 'Combs', 'Cells', 'Lattice', 'Breakers', 'Coral'],
    make(rand) {
      const g = grid();
      const n = 9 + Math.floor(rand() * 8);
      const px = [], py = [];
      for (let tries = 0; px.length < n && tries < 400; tries++) {
        const x = 10 + rand() * (W - 20), y = 8 + rand() * (H - 16);
        if (px.every((sx, i) => Math.hypot(sx - x, py[i] - y) > 44)) { px.push(x); py.push(y); }
      }
      const m = px.length;
      const keep = new Uint8Array(m * m);
      for (let i = 0; i < m; i++) for (let j = i + 1; j < m; j++) keep[i * m + j] = keep[j * m + i] = rand() < 0.75 ? 1 : 0;
      const gaps = noise(rand, 16);
      const th = 2.2 + rand() * 1.2;
      for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
        let d1 = Infinity, d2 = Infinity, i1 = 0, i2 = 0;
        for (let i = 0; i < m; i++) {
          const d = (x - px[i]) ** 2 + (y - py[i]) ** 2;
          if (d < d1) { d2 = d1; i2 = i1; d1 = d; i1 = i; } else if (d < d2) { d2 = d; i2 = i; }
        }
        // distance to the bisector between the two nearest seeds
        const gap = (d2 - d1) / (2 * Math.hypot(px[i1] - px[i2], py[i1] - py[i2]));
        if (gap < th && keep[i1 * m + i2] && gaps(x, y) > 0.33) g[y * W + x] = 1;
      }
      for (let i = 0; i < m; i++) if (rand() < 0.35) blob(g, rand, px[i], py[i], 4 + rand() * 4);
      return g;
    },
  },

  // Sandbanks: rock wherever two layers of smooth noise pile up high enough.
  banks: {
    names: ['Banks', 'Flats', 'Shallows', 'Sandbars', 'Tidepools', 'Basalt'],
    make(rand) {
      const g = grid();
      const a = noise(rand, 30 + rand() * 16), b = noise(rand, 12 + rand() * 6);
      const cut = 0.6 + rand() * 0.05;
      for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
        if (a(x, y) * 0.72 + b(x, y) * 0.28 > cut) g[y * W + x] = 1;
      }
      return g;
    },
  },
};

const ADJECTIVES = ['Cinder', 'Glass', 'Salt', 'Ember', 'Moon', 'Pale', 'Drowned', 'Silver', 'Copper', 'Lantern',
  'Brine', 'Velvet', 'Storm', 'Hollow', 'Ash', 'Indigo', 'Quiet', 'Broken', 'Sunken', 'Gull', 'Kelp', 'Tallow',
  'Iron', 'Amber', 'Fog', 'Slate', 'Ochre', 'Mist', 'Thorn', 'Ink', 'Tin', 'Heron', 'Lamp', 'Rust', 'Oyster', 'Night'];

// Hand-themed pools: fixed layouts with a little jitter, kept for variety.
const THEMED = {
  'Pillar Grove'(rand) {
    const g = grid();
    const sx = 44 + rand() * 10, sy = sx * 0.88;
    for (let row = 0, y = 26; y < H - 14; row++, y += sy) {
      for (let x = 30 + (row % 2) * sx / 2; x < W - 14; x += sx) {
        if (rand() < 0.18) continue;
        disc(g, x + (rand() - 0.5) * 10, y + (rand() - 0.5) * 8, 5 + rand() * 6);
      }
    }
    return g;
  },

  'Twin Atolls'(rand) {
    const g = grid();
    const r = 48 + rand() * 10;
    for (const cx of [W * 0.27, W * 0.73]) {
      const turn = rand() * Math.PI;
      const gaps = [0, 1, 2, 3].map(i => turn + i * Math.PI / 2);
      ring(g, cx, H / 2, r, 5, gaps, 18);
      blob(g, rand, cx, H / 2, 9 + rand() * 4);
    }
    for (let i = 0; i < 4; i++) blob(g, rand, W / 2 + (rand() - 0.5) * 30, 26 + i * (H - 52) / 3, 6 + rand() * 4);
    return g;
  },

  'Crossroads'(rand) {
    const g = grid();
    const cx = W / 2, cy = H / 2, arm = 64 + rand() * 16, gap = 12;
    box(g, cx - arm, cy - 3, cx - gap, cy + 3);
    box(g, cx + gap, cy - 3, cx + arm, cy + 3);
    box(g, cx - 3, cy - arm * 0.62, cx + 3, cy - gap);
    box(g, cx - 3, cy + gap, cx + 3, cy + arm * 0.62);
    // corner bastions
    for (const [sx, sy] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) {
      const bx = cx + sx * W * 0.33, by = cy + sy * H * 0.3;
      box(g, Math.min(bx, bx + sx * 26), by - 2, Math.max(bx, bx + sx * 26), by + 2);
      box(g, bx - 2, Math.min(by, by + sy * 22), bx + 2, Math.max(by, by + sy * 22));
    }
    for (let i = 0; i < 6; i++) blob(g, rand, 20 + rand() * (W - 40), 15 + rand() * (H - 30), 3 + rand() * 3);
    return g;
  },
};

export const PROCEDURAL_KINDS = Object.keys(PROCEDURAL);
export const THEMED_KINDS = Object.keys(THEMED);
export const ARENA_KINDS = [...PROCEDURAL_KINDS, ...THEMED_KINDS];
const PROCEDURAL_SHARE = 0.75;   // three pools in four are freshly generated

/** Choose the next pool's kind with `pick` (vn.random, so every projector agrees), never the same kind twice running. */
export function pickKind(pick, last) {
  const list = (pick() < PROCEDURAL_SHARE ? PROCEDURAL_KINDS : THEMED_KINDS).filter(k => k !== last);
  return list[Math.floor(pick() * list.length)];
}

function finish(g) {
  // drop slivers of rock thinner than three cells (they'd be too thin to see)
  const eroded = new Uint8Array(N);
  for (let y = 1; y < H - 1; y++) for (let x = 1; x < W - 1; x++) {
    const c = y * W + x;
    eroded[c] = g[c] && g[c + 1] && g[c - 1] && g[c + W] && g[c - W] ? 1 : 0;
  }
  for (let y = 1; y < H - 1; y++) for (let x = 1; x < W - 1; x++) {
    const c = y * W + x;
    g[c] = eroded[c] || eroded[c + 1] || eroded[c - 1] || eroded[c + W] || eroded[c - W] ? 1 : 0;
  }
  // a frame of rock two cells thick (the sim relies on the border being rock)
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    if (x < 2 || y < 2 || x >= W - 2 || y >= H - 2) g[y * W + x] = 1;
  }
  // diagonal pinches (two rocks touching only at a corner): chip one rock so the
  // water on either side joins up straight, rather than leaking through a corner
  for (let pass = 0; pass < 3; pass++) {
    for (let y = 2; y < H - 3; y++) for (let x = 2; x < W - 3; x++) {
      const a = g[y * W + x], b = g[y * W + x + 1], c = g[(y + 1) * W + x], d = g[(y + 1) * W + x + 1];
      if (a && d && !b && !c) g[y * W + x] = 0;
      else if (b && c && !a && !d) g[y * W + x + 1] = 0;
    }
  }
  // keep only the largest pool of water
  const label = new Int32Array(N).fill(-1);
  const q = new Int32Array(N);
  let best = -1, bestSize = 0, id = 0;
  for (let s = 0; s < N; s++) {
    if (g[s] || label[s] >= 0) continue;
    let head = 0, tail = 0;
    q[tail++] = s; label[s] = id;
    while (head < tail) {
      const c = q[head++];
      for (const nb of [c + 1, c - 1, c + W, c - W]) {
        if (!g[nb] && label[nb] < 0) { label[nb] = id; q[tail++] = nb; }
      }
    }
    if (tail > bestSize) { bestSize = tail; best = id; }
    id++;
  }
  for (let c = 0; c < N; c++) if (!g[c] && label[c] !== best) g[c] = 1;
  return bestSize;
}

/** Share of the water that has open water at least `r` cells all round (room to pour a tide in). */
export function roominess(g, r = 4) {
  const d = new Int32Array(N).fill(-1);
  const q = new Int32Array(N);
  let tail = 0, open = 0, roomy = 0;
  for (let c = 0; c < N; c++) if (g[c]) { d[c] = 0; q[tail++] = c; } else open++;
  for (let head = 0; head < tail; head++) {
    const c = q[head];
    for (const nb of [c + 1, c - 1, c + W, c - W]) {
      if (nb >= 0 && nb < N && d[nb] < 0) { d[nb] = d[c] + 1; if (d[nb] > r) roomy++; q[tail++] = nb; }
    }
  }
  return roomy / Math.max(1, open);
}

const MIN_OPEN = 0.55, MAX_OPEN = 0.97, MIN_ROOMY = 0.5;

/** Build a pool of the given kind with shapeRand: { wall, name }. */
export function makeArena(kind, shapeRand) {
  const proc = PROCEDURAL[kind];
  for (let attempt = 0; attempt < 8; attempt++) {
    const g = proc ? proc.make(shapeRand) : THEMED[kind](shapeRand);
    const open = finish(g) / N;
    if (open >= MIN_OPEN && open <= MAX_OPEN && roominess(g) >= MIN_ROOMY) {
      return { wall: g, name: proc ? `${pickOf(shapeRand, ADJECTIVES)} ${pickOf(shapeRand, proc.names)}` : kind };
    }
  }
  // nothing fit: an open pool with a few islands always does
  const g = grid();
  for (let i = 0; i < 4; i++) blob(g, shapeRand, 50 + shapeRand() * (W - 100), 40 + shapeRand() * (H - 80), 8 + shapeRand() * 6);
  finish(g);
  return { wall: g, name: `${pickOf(shapeRand, ADJECTIVES)} Lagoon` };
}

/** A smooth height map of the rock (0..255) for the renderer's bevels and shadows. */
export function wallHeight(wall) {
  let a = new Float32Array(N), b = new Float32Array(N);
  for (let c = 0; c < N; c++) a[c] = wall[c];
  const R = 2;
  for (let pass = 0; pass < 2; pass++) {
    for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
      let s = 0;
      for (let k = -R; k <= R; k++) s += a[y * W + Math.max(0, Math.min(W - 1, x + k))];
      b[y * W + x] = s / (2 * R + 1);
    }
    for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
      let s = 0;
      for (let k = -R; k <= R; k++) s += b[Math.max(0, Math.min(H - 1, y + k)) * W + x];
      a[y * W + x] = s / (2 * R + 1);
    }
  }
  const out = new Uint8Array(N);
  for (let c = 0; c < N; c++) out[c] = Math.round(a[c] * 255);
  return out;
}
