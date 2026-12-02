// Arenas: rock layouts for the tide to flow around. Each generator draws rock
// into a W×H grid with a seeded random source; finish() then frames it, plugs
// diagonal gaps that ink could squeeze through, and fills any pocket of water
// that isn't connected to the main pool.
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

const GENERATORS = {
  'Basalt Reef'(rand) {
    const g = grid();
    const a = noise(rand, 38), b = noise(rand, 15);
    for (let y = 0; y < H; y++) {
      for (let x = 0; x < W; x++) {
        const v = a(x, y) * 0.72 + b(x, y) * 0.28;
        if (v > 0.63) g[y * W + x] = 1;
      }
    }
    return g;
  },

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

  'The Canals'(rand) {
    const g = grid();
    const bands = 3;
    for (let i = 1; i <= bands; i++) {
      const y = Math.round(i * H / (bands + 1));
      box(g, 0, y - 2, W - 1, y + 2);
      const gaps = 3 + (i % 2);
      for (let k = 0; k < gaps; k++) {
        const gx = ((k + 0.5 + (i % 2) * 0.5) / gaps) * W + (rand() - 0.5) * 30;
        for (let yy = y - 3; yy <= y + 3; yy++) for (let x = Math.round(gx - 11); x <= Math.round(gx + 11); x++) {
          if (x > 0 && x < W - 1) g[yy * W + x] = 0;
        }
      }
    }
    for (let i = 0; i < 10; i++) blob(g, rand, 20 + rand() * (W - 40), 15 + rand() * (H - 30), 3 + rand() * 4);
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

  'Open Lagoon'(rand) {
    const g = grid();
    const n = 5 + Math.floor(rand() * 3);
    for (let i = 0; i < n; i++) blob(g, rand, 40 + rand() * (W - 80), 30 + rand() * (H - 60), 10 + rand() * 9);
    return g;
  },
};

export const ARENA_NAMES = Object.keys(GENERATORS);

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

/** Build an arena. pickRand chooses which one (vn.random); shapeRand shapes it. */
export function makeArena(name, shapeRand) {
  for (let attempt = 0; attempt < 6; attempt++) {
    const g = GENERATORS[name](shapeRand);
    const open = finish(g);
    if (open > N * 0.55) return g;
  }
  const g = GENERATORS['Open Lagoon'](shapeRand);
  finish(g);
  return g;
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
