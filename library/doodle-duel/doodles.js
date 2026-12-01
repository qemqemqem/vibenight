// Shared by the projector (main.js) and the phone (controller.js).
//
// A drawing is a list of strokes; each stroke is a flat array
//   [colourIndex, sizeIndex, x0, y0, x1, y1, ...]
// with x, y integers 0..1000 across a square sheet of paper. Compact, JSON-friendly,
// and well under the 64 KB websocket limit once simplified (MAX_POINTS).

export const PAPER = '#fffdf6';
export const INK = ['#1d1b22', '#e5383b', '#f48c06', '#ffc300', '#2b9348', '#2563eb', '#8e44ad', '#ff70a6', '#8b5a2b', PAPER];
export const ERASER = INK.length - 1;              // paints paper colour
export const SIZES = [0.010, 0.024, 0.055];        // line width as a fraction of the sheet
export const MAX_POINTS = 2400;                    // ≈ 20 KB of JSON
export const THUMB_POINTS = 700;                   // for the phone's vote buttons

const clampInt = (v, lo, hi) => Math.max(lo, Math.min(hi, Math.round(Number(v) || 0)));

export function countPoints(strokes) {
  let n = 0;
  for (const s of strokes) n += (s.length - 2) >> 1;
  return n;
}

/** Ramer–Douglas–Peucker on a flat [x0, y0, x1, y1, ...] array. */
export function rdp(p, eps) {
  const n = p.length >> 1;
  if (n <= 2 || eps <= 0) return p.slice();
  const keep = new Uint8Array(n);
  keep[0] = 1; keep[n - 1] = 1;
  const stack = [0, n - 1];
  while (stack.length) {
    const b = stack.pop(), a = stack.pop();
    const ax = p[2 * a], ay = p[2 * a + 1], bx = p[2 * b], by = p[2 * b + 1];
    const dx = bx - ax, dy = by - ay, len = Math.hypot(dx, dy);
    let best = -1, bi = -1;
    for (let i = a + 1; i < b; i++) {
      const px = p[2 * i] - ax, py = p[2 * i + 1] - ay;
      const d = len < 1e-6 ? Math.hypot(px, py) : Math.abs(px * dy - py * dx) / len;
      if (d > best) { best = d; bi = i; }
    }
    if (best > eps) { keep[bi] = 1; stack.push(a, bi, bi, b); }
  }
  const out = [];
  for (let i = 0; i < n; i++) if (keep[i]) out.push(p[2 * i], p[2 * i + 1]);
  return out;
}

/** Simplify a drawing until it has at most maxPoints points. */
export function simplify(strokes, maxPoints = MAX_POINTS) {
  let out = strokes;
  for (const eps of [1.5, 3, 5, 8, 12, 18, 26]) {
    out = strokes.map(s => [s[0], s[1], ...rdp(s.slice(2), eps)]);
    if (countPoints(out) <= maxPoints) return out;
  }
  const kept = [];
  let n = 0;
  for (const s of out) {
    const k = (s.length - 2) >> 1;
    if (n + k > maxPoints) break;
    kept.push(s);
    n += k;
  }
  return kept;
}

/** Validate a drawing that came over the network. */
export function sanitize(raw, maxPoints = MAX_POINTS) {
  if (!Array.isArray(raw)) return [];
  const out = [];
  let n = 0;
  for (const s of raw.slice(0, 600)) {
    if (!Array.isArray(s) || s.length < 4) continue;
    const st = [clampInt(s[0], 0, INK.length - 1), clampInt(s[1], 0, SIZES.length - 1)];
    for (let i = 2; i + 1 < s.length && n < maxPoints; i += 2, n++) st.push(clampInt(s[i], 0, 1000), clampInt(s[i + 1], 0, 1000));
    if (st.length >= 4) out.push(st);
    if (n >= maxPoints) break;
  }
  return out;
}

/**
 * Draw strokes onto a square at (x, y) of side `size`. `progress` 0..1 replays the
 * drawing stroke by stroke (by point count), for the draw-on animation.
 */
export function drawDoodle(ctx, strokes, x, y, size, progress = 1) {
  let budget = progress >= 1 ? Infinity : Math.floor(countPoints(strokes) * Math.max(0, progress));
  const k = size / 1000;
  ctx.save();
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  for (const s of strokes) {
    if (budget <= 0) break;
    const n = (s.length - 2) >> 1;
    const m = Math.min(n, budget);
    budget -= n;
    const col = INK[s[0]] ?? INK[0];
    const lw = Math.max(1, (SIZES[s[1]] ?? SIZES[1]) * size);
    const X = i => x + s[2 + 2 * i] * k, Y = i => y + s[3 + 2 * i] * k;
    if (m === 1) {
      ctx.beginPath();
      ctx.arc(X(0), Y(0), lw / 2, 0, Math.PI * 2);
      ctx.fillStyle = col;
      ctx.fill();
      continue;
    }
    ctx.beginPath();
    ctx.moveTo(X(0), Y(0));
    if (m === 2) ctx.lineTo(X(1), Y(1));
    else {
      for (let i = 1; i < m - 1; i++) ctx.quadraticCurveTo(X(i), Y(i), (X(i) + X(i + 1)) / 2, (Y(i) + Y(i + 1)) / 2);
      ctx.lineTo(X(m - 1), Y(m - 1));
    }
    ctx.strokeStyle = col;
    ctx.lineWidth = lw;
    ctx.stroke();
  }
  ctx.restore();
}

// ---- house doodles ----------------------------------------------------------
// "The House" draws procedurally, with a deliberately wobbly hand, and never
// reads the prompt. These also fill the lobby's attract mode.

const TAU = Math.PI * 2;

function pen(r) {
  const strokes = [];
  const q = v => clampInt(v * 1000, 0, 1000);
  const wob = (amp) => {
    const a = r() * TAU, b = r() * TAU, f1 = 2 + r() * 3, f2 = 5 + r() * 4;
    return t => amp * (Math.sin(t * f1 + a) * 0.7 + Math.sin(t * f2 + b) * 0.3);
  };
  const P = {
    strokes,
    path(pts, c, w) {
      const s = [c, w];
      for (const [x, y] of pts) s.push(q(x), q(y));
      strokes.push(s);
      return P;
    },
    line(x0, y0, x1, y1, c, w, amp = 0.006) {
      const len = Math.hypot(x1 - x0, y1 - y0);
      const n = Math.max(2, Math.ceil(len / 0.03));
      const nx = -(y1 - y0) / (len || 1), ny = (x1 - x0) / (len || 1);
      const f = wob(amp);
      const pts = [];
      for (let i = 0; i <= n; i++) {
        const t = i / n, o = f(t * 3) * Math.sin(Math.PI * t);
        pts.push([x0 + (x1 - x0) * t + nx * o, y0 + (y1 - y0) * t + ny * o]);
      }
      return P.path(pts, c, w);
    },
    poly(pts, c, w, closed = false, amp = 0.005) {
      const all = closed ? [...pts, pts[0]] : pts;
      const out = [];
      const f = wob(amp);
      for (let i = 0; i < all.length - 1; i++) {
        const [x0, y0] = all[i], [x1, y1] = all[i + 1];
        const n = Math.max(1, Math.ceil(Math.hypot(x1 - x0, y1 - y0) / 0.03));
        for (let j = 0; j < n; j++) {
          const t = j / n;
          out.push([x0 + (x1 - x0) * t + f(i + t) * 0.5, y0 + (y1 - y0) * t + f(i + t + 7)]);
        }
      }
      out.push(all[all.length - 1]);
      return P.path(out, c, w);
    },
    ellipse(cx, cy, rx, ry, c, w, { start = r() * TAU, sweep = TAU * (1.04 + r() * 0.08), amp = 0.06 } = {}) {
      const n = Math.max(14, Math.ceil(((rx + ry) * Math.PI) / 0.025 * (sweep / TAU)));
      const f = wob(amp);
      const pts = [];
      for (let i = 0; i <= n; i++) {
        const a = start + (sweep * i) / n, k = 1 + f(a);
        pts.push([cx + Math.cos(a) * rx * k, cy + Math.sin(a) * ry * k]);
      }
      return P.path(pts, c, w);
    },
    dot(x, y, c, w) { strokes.push([c, w, q(x), q(y)]); return P; },
    spiral(cx, cy, r0, turns, c, w) {
      const pts = [];
      const n = Math.ceil(turns * 28);
      for (let i = 0; i <= n; i++) {
        const t = i / n, a = t * turns * TAU;
        pts.push([cx + Math.cos(a) * r0 * t, cy + Math.sin(a) * r0 * t]);
      }
      return P.path(pts, c, w);
    },
    wave(x0, x1, y, amp, waves, c, w) {
      const pts = [];
      const n = Math.ceil(waves * 12);
      for (let i = 0; i <= n; i++) {
        const t = i / n;
        pts.push([x0 + (x1 - x0) * t, y + Math.sin(t * waves * TAU) * amp]);
      }
      return P.path(pts, c, w);
    },
  };
  return P;
}

const pick = (r, a) => a[Math.floor(r() * a.length)];
const bright = [1, 2, 3, 4, 5, 6, 7];

const DOODLES = {
  stickFigure(P, r) {
    const hx = 0.5 + (r() - 0.5) * 0.08, hy = 0.3;
    P.ellipse(hx, hy, 0.085, 0.09, 0, 1);
    P.dot(hx - 0.03, hy - 0.01, 0, 1).dot(hx + 0.03, hy - 0.01, 0, 1);
    P.ellipse(hx, hy + 0.025, 0.035, 0.02, 0, 0, { start: 0.3, sweep: Math.PI - 0.6, amp: 0.02 });
    P.line(hx, hy + 0.09, 0.5, 0.64, 0, 1);
    P.line(0.5, 0.46, 0.3, 0.36 + r() * 0.1, 0, 1).line(0.5, 0.46, 0.7, 0.4 + r() * 0.14, 0, 1);
    P.line(0.5, 0.64, 0.38, 0.86, 0, 1).line(0.5, 0.64, 0.63, 0.86, 0, 1);
    const hat = Math.floor(r() * 3);
    const hc = pick(r, bright);
    if (hat === 0) P.poly([[hx - 0.06, hy - 0.08], [hx, hy - 0.24], [hx + 0.06, hy - 0.08]], hc, 1).dot(hx, hy - 0.25, 3, 2);
    else if (hat === 1) P.poly([[hx - 0.12, hy - 0.08], [hx + 0.12, hy - 0.08]], 0, 1).poly([[hx - 0.06, hy - 0.08], [hx - 0.06, hy - 0.22], [hx + 0.06, hy - 0.22], [hx + 0.06, hy - 0.08]], 0, 1);
    else P.poly([[hx - 0.07, hy - 0.08], [hx - 0.08, hy - 0.2], [hx - 0.035, hy - 0.13], [hx, hy - 0.22], [hx + 0.035, hy - 0.13], [hx + 0.08, hy - 0.2], [hx + 0.07, hy - 0.08]], 3, 1, true);
    const bc = pick(r, bright);
    P.ellipse(0.78, 0.18, 0.08, 0.1, bc, 1).line(0.78, 0.28, 0.7, 0.45, 0, 0);
  },
  cat(P, r) {
    const c = pick(r, [0, 2, 8]);
    P.ellipse(0.5, 0.55, 0.28, 0.24, c, 1);
    P.poly([[0.3, 0.42], [0.27, 0.18], [0.43, 0.33]], c, 1).poly([[0.57, 0.33], [0.73, 0.18], [0.7, 0.42]], c, 1);
    P.ellipse(0.4, 0.5, 0.035, 0.045, 4, 1).ellipse(0.6, 0.5, 0.035, 0.045, 4, 1);
    P.dot(0.4, 0.5, 0, 1).dot(0.6, 0.5, 0, 1);
    P.poly([[0.47, 0.59], [0.53, 0.59], [0.5, 0.63]], 7, 1, true);
    P.ellipse(0.47, 0.66, 0.03, 0.025, 0, 0, { start: 0, sweep: Math.PI, amp: 0.02 }).ellipse(0.53, 0.66, 0.03, 0.025, 0, 0, { start: 0, sweep: Math.PI, amp: 0.02 });
    for (const s of [-1, 1]) for (const dy of [-0.03, 0, 0.03]) P.line(0.5 + s * 0.12, 0.62 + dy, 0.5 + s * 0.33, 0.6 + dy * 2.2, 0, 0, 0.004);
  },
  house(P, r) {
    const wc = pick(r, [1, 2, 6, 8]);
    P.poly([[0.22, 0.48], [0.68, 0.48], [0.68, 0.86], [0.22, 0.86]], 0, 1, true);
    P.poly([[0.17, 0.5], [0.45, 0.22], [0.73, 0.5]], wc, 2);
    P.poly([[0.38, 0.86], [0.38, 0.68], [0.5, 0.68], [0.5, 0.86]], 8, 1);
    P.dot(0.475, 0.77, 3, 1);
    P.poly([[0.55, 0.56], [0.64, 0.56], [0.64, 0.65], [0.55, 0.65]], 5, 1, true).line(0.595, 0.56, 0.595, 0.65, 5, 0).line(0.55, 0.605, 0.64, 0.605, 5, 0);
    P.ellipse(0.85, 0.16, 0.07, 0.07, 3, 2);
    for (let i = 0; i < 8; i++) {
      const a = (i / 8) * TAU + r() * 0.3;
      P.line(0.85 + Math.cos(a) * 0.1, 0.16 + Math.sin(a) * 0.1, 0.85 + Math.cos(a) * 0.14, 0.16 + Math.sin(a) * 0.14, 2, 0, 0.002);
    }
    P.line(0.05, 0.87, 0.95, 0.88, 4, 1);
    P.wave(0.75, 0.92, 0.84, 0.015, 3, 4, 0);
  },
  flower(P, r) {
    P.poly([[0.36, 0.7], [0.64, 0.7], [0.6, 0.9], [0.4, 0.9]], 2, 1, true);
    P.path([[0.5, 0.7], [0.48, 0.58], [0.52, 0.46], [0.5, 0.36]], 4, 1);
    P.ellipse(0.42, 0.56, 0.06, 0.025, 4, 1).ellipse(0.58, 0.5, 0.06, 0.025, 4, 1);
    const pc = pick(r, [1, 6, 7, 5]);
    const n = 5 + Math.floor(r() * 3);
    for (let i = 0; i < n; i++) {
      const a = (i / n) * TAU;
      P.ellipse(0.5 + Math.cos(a) * 0.1, 0.27 + Math.sin(a) * 0.1, 0.06, 0.06, pc, 1);
    }
    P.ellipse(0.5, 0.27, 0.045, 0.045, 3, 2);
    if (r() < 0.6) P.dot(0.5 - 0.015, 0.265, 0, 1).dot(0.5 + 0.015, 0.265, 0, 1);
  },
  fish(P, r) {
    const c = pick(r, [2, 5, 6, 7]);
    P.ellipse(0.45, 0.52, 0.25, 0.15, c, 1);
    P.poly([[0.69, 0.52], [0.86, 0.38], [0.86, 0.66]], c, 1, true);
    P.ellipse(0.32, 0.48, 0.03, 0.03, 0, 1).dot(0.32, 0.48, 0, 1);
    P.ellipse(0.27, 0.58, 0.03, 0.015, 0, 0, { start: 0, sweep: Math.PI, amp: 0.02 });
    P.path([[0.45, 0.38], [0.52, 0.27], [0.58, 0.39]], c, 1);
    for (let i = 0; i < 3; i++) P.ellipse(0.2 - i * 0.03, 0.34 - i * 0.09, 0.02 + i * 0.008, 0.02 + i * 0.008, 5, 0);
    P.wave(0.05, 0.95, 0.88, 0.02, 4, 5, 0);
  },
  coolSun(P, r) {
    P.ellipse(0.5, 0.5, 0.22, 0.22, 3, 2);
    for (let i = 0; i < 12; i++) {
      const a = (i / 12) * TAU;
      P.line(0.5 + Math.cos(a) * 0.28, 0.5 + Math.sin(a) * 0.28, 0.5 + Math.cos(a) * 0.38, 0.5 + Math.sin(a) * 0.38, 2, 1, 0.003);
    }
    P.ellipse(0.42, 0.46, 0.06, 0.04, 0, 2).ellipse(0.58, 0.46, 0.06, 0.04, 0, 2).line(0.47, 0.45, 0.53, 0.45, 0, 1);
    P.ellipse(0.5, 0.56, 0.08, 0.05, 0, 1, { start: 0.2, sweep: Math.PI - 0.4, amp: 0.02 });
  },
  rocket(P, r) {
    const c = pick(r, [1, 5, 6]);
    P.path([[0.42, 0.75], [0.4, 0.45], [0.5, 0.16], [0.6, 0.45], [0.58, 0.75]], 0, 1).line(0.42, 0.75, 0.58, 0.75, 0, 1);
    P.ellipse(0.5, 0.44, 0.045, 0.045, 5, 1);
    P.poly([[0.42, 0.62], [0.32, 0.8], [0.42, 0.75]], c, 1, true).poly([[0.58, 0.62], [0.68, 0.8], [0.58, 0.75]], c, 1, true);
    P.path([[0.44, 0.78], [0.47, 0.9], [0.5, 0.81], [0.53, 0.93], [0.56, 0.78]], 2, 1);
    for (let i = 0; i < 6; i++) P.dot(0.1 + r() * 0.8, 0.08 + r() * 0.3, 3, 1);
  },
  snail(P, r) {
    const c = pick(r, [2, 8, 7]);
    P.path([[0.15, 0.75], [0.8, 0.75], [0.86, 0.68], [0.85, 0.58], [0.79, 0.56]], 4, 1);
    P.spiral(0.52, 0.55, 0.2, 2.6, c, 1);
    P.line(0.82, 0.58, 0.8, 0.42, 0, 0).line(0.86, 0.6, 0.9, 0.44, 0, 0).dot(0.8, 0.41, 0, 2).dot(0.9, 0.43, 0, 2);
    P.wave(0.12, 0.3, 0.82, 0.01, 2, 5, 0);
  },
  ghost(P, r) {
    const pts = [[0.3, 0.8]];
    for (let i = 0; i <= 12; i++) { const a = Math.PI + (i / 12) * Math.PI; pts.push([0.5 + Math.cos(a) * 0.2, 0.42 + Math.sin(a) * 0.24]); }
    pts.push([0.7, 0.8]);
    for (let i = 0; i <= 6; i++) pts.push([0.7 - i * (0.4 / 6), 0.8 + (i % 2 ? 0.05 : 0)]);
    P.path(pts, 0, 1);
    P.ellipse(0.43, 0.42, 0.03, 0.045, 0, 2).ellipse(0.57, 0.42, 0.03, 0.045, 0, 2);
    P.ellipse(0.5, 0.56, 0.035, 0.045, 0, 1);
    P.line(0.18, 0.3, 0.24, 0.34, 5, 0).line(0.15, 0.45, 0.24, 0.46, 5, 0).line(0.76, 0.34, 0.83, 0.28, 5, 0);
  },
  monster(P, r) {
    const c = pick(r, [4, 6, 5]);
    P.ellipse(0.5, 0.55, 0.3, 0.27, c, 2, { amp: 0.12 });
    const eyes = 2 + Math.floor(r() * 3);
    for (let i = 0; i < eyes; i++) {
      const ex = 0.5 + (i - (eyes - 1) / 2) * 0.12, ey = 0.44 + (r() - 0.5) * 0.06;
      P.ellipse(ex, ey, 0.045, 0.045, 0, 1).dot(ex + 0.01, ey, 0, 2);
    }
    const teeth = [];
    for (let i = 0; i <= 6; i++) teeth.push([0.36 + i * 0.047, 0.64 + (i % 2 ? 0.04 : 0)]);
    P.path(teeth, 0, 1);
    P.line(0.21, 0.6, 0.1, 0.52, c, 1).line(0.79, 0.6, 0.9, 0.5, c, 1);
  },
  tree(P, r) {
    P.line(0.46, 0.88, 0.47, 0.55, 8, 2).line(0.56, 0.88, 0.54, 0.55, 8, 2);
    P.ellipse(0.5, 0.38, 0.27, 0.22, 4, 2, { amp: 0.1 });
    const n = 3 + Math.floor(r() * 4);
    for (let i = 0; i < n; i++) P.dot(0.32 + r() * 0.36, 0.26 + r() * 0.24, 1, 2);
    P.line(0.08, 0.89, 0.92, 0.88, 4, 1);
  },
  mug(P, r) {
    const c = pick(r, [1, 5, 7, 6]);
    P.poly([[0.28, 0.42], [0.66, 0.42], [0.62, 0.86], [0.32, 0.86]], c, 2, true);
    P.ellipse(0.7, 0.6, 0.08, 0.1, c, 2, { start: -1.4, sweep: 2.8, amp: 0.03 });
    for (const x of [0.38, 0.47, 0.56]) P.path([[x, 0.36], [x - 0.02, 0.3], [x + 0.02, 0.24], [x, 0.17]], 0, 0);
    P.dot(0.41, 0.58, 0, 1).dot(0.53, 0.58, 0, 1);
    P.ellipse(0.47, 0.66, 0.04, 0.025, 0, 1, { start: 0.2, sweep: Math.PI - 0.4, amp: 0.02 });
  },
};

export const HOUSE_KINDS = Object.keys(DOODLES);

/** A procedural doodle by "The House": strokes in the shared format. */
export function houseDoodle(r, kind = pick(r, HOUSE_KINDS)) {
  const P = pen(r);
  DOODLES[kind](P, r);
  return P.strokes;
}
