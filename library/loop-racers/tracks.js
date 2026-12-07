// Loop Racers tracks: pure data plus the geometry builder (no SDK, so node can
// import it to check the layouts).
//
// The world is a fixed 1920×1080 field. A track is either Catmull–Rom control
// points or a turtle path (straights and arcs), resampled at even spacing.
// Sample 0 is the start/finish line, and the grid sits on the straight behind it.
//
// Per track:
//   laps    race length (a lap is ~13–19 s flat out)
//   tip     one line shown before the race
//   panel   { x, y, w }: the standings panel, in a patch of infield with no track
//   lobbyY  optional higher top for it in the lobby, when the engine's info box covers the lower infield
//   mid     [x, y]: centre for the countdown and banners
//   pads    boost pads: [fraction along the lap, lateral offset -1..1]
//   boxes   rows of pickup boxes across the track: fraction along the lap
//   cut     optional shortcut through a gravel trap: polyline of [x, y], as wide as the track
//   cross   optional [x, y] of a flat crossing (figure 8), painted with a hatch
//   gates   optional checkpoint gates shown on the track: the sectors they open (default 4, 8, 12).
//           The finish line is the last gate. Keep them off the cut's bypassed bend and the crossing.
//
// Barriers: everything within WALL of the centre line (and within HALF of a cut's
// polyline) is drivable. The barriers are drawn as the outline of exactly that
// region, and T.wall() measures the same region, so what you see is what you hit.

export const W = 1920, H = 1080;
export const TW = 150, HALF = TW / 2, KERB = 12;
export const WALL = HALF + KERB;   // the barriers stand this far from the centre line
export const BARRIER = 14;         // how thick they're drawn (outside WALL)
export const NSEC = 16;            // checkpoint sectors per lap

export const TRACKS = [
  {
    id: 'maple',
    name: 'Maple Loop',
    laps: 3,
    tip: 'Tuck in behind a rival on the straight for a tow',
    points: [
      [960, 150], [1420, 150], [1725, 180], [1840, 330], [1770, 500], [1550, 560],
      [1455, 700], [1620, 840], [1515, 965], [1105, 950], [750, 960], [540, 880],
      [580, 690], [405, 570], [175, 680], [85, 430], [225, 200], [540, 150],
    ],
    smooth: [14, 8],
    panel: { x: 805, y: 410, w: 420 },
    mid: [1015, 320],
    pads: [[0.06, -0.45], [0.32, 0.4], [0.55, 0], [0.80, 0.45]],
    boxes: [0.16, 0.63],
  },
  {
    id: 'crossroads',
    name: 'Crossroads',
    laps: 3,
    tip: 'Mind the crossing: traffic comes from the side',
    // A figure 8: the right lobe runs clockwise, the left one anticlockwise,
    // and the two diagonals meet flat in the middle. Watch for side-swipes.
    points: [
      [1172, 175], [1462, 135], [1722, 205], [1809, 420], [1742, 640], [1790, 850],
      [1578, 960], [1288, 930], [1124, 760],
      [960, 540],
      [796, 320], [613, 175], [352, 160], [140, 300], [120, 560], [188, 820],
      [420, 955], [690, 905], [806, 740],
      [960, 540],
    ],
    start: 1,
    smooth: [8, 5],
    panel: { x: 1278, y: 330, w: 380 },
    mid: [516, 380],
    cross: [960, 540],
    pads: [[0.12, 0.35], [0.47, -0.4], [0.62, 0.4], [0.97, -0.35]],
    boxes: [0.22, 0.72],
  },
  {
    id: 'paperclip',
    name: 'Paperclip',
    laps: 2,
    tip: 'Brake + steer through hairpins, let go to shoot out',
    // Long straights folded with hairpins: brake-drift the hairpins, slipstream the straights.
    turtle: {
      start: [900, 150, 0],
      path: [
        ['s', 700], ['r', 180, 130], ['s', 600], ['l', 180, 130], ['s', 600], ['r', 180, 130],
        ['s', 600], ['r', 30, 300], ['l', 60, 300], ['r', 30, 300], ['s', 100],
        ['r', 90, 130], ['s', 520], ['r', 90, 130], ['s', 600],
      ],
    },
    smooth: [5, 3],
    panel: { x: 300, y: 330, w: 420 },
    lobbyY: 252,
    mid: [510, 262],
    pads: [[0.05, 0.4], [0.40, -0.4], [0.66, 0], [0.845, 0.4]],
    boxes: [0.21, 0.56, 0.80],
    gates: [4, 7, 10, 13],   // on the straights, not in the hairpins
  },
  {
    id: 'gravel',
    name: 'Gravel Gamble',
    laps: 3,
    tip: 'The gravel cuts the U-bend, but only with a boost',
    // A deep U-bend with a gravel trap across its mouth. Gravel is slower than
    // grass, so cutting through loses time, unless you carry a boost through it.
    turtle: {
      start: [700, 150, 0],
      path: [
        ['s', 900], ['r', 90, 170], ['s', 8], ['r', 45, 150], ['l', 90, 150], ['r', 45, 150], ['s', 8],
        ['r', 90, 170], ['s', 100],
        ['r', 90, 110], ['s', 140], ['l', 180, 200], ['s', 140], ['r', 90, 110],
        ['s', 560], ['r', 90, 170], ['s', 440], ['r', 90, 170], ['s', 380],
      ],
    },
    smooth: [5, 3],
    panel: { x: 330, y: 390, w: 420 },
    lobbyY: 262,
    mid: [540, 305],
    cut: [[1470, 930], [1180, 935], [900, 930]],
    gates: [4, 11, 13],   // none in the U-bend, so the cut skips no gate
    pads: [[0.05, 0.4], [0.27, -0.35], [0.51, -0.3], [0.80, -0.4]],
    boxes: [0.17, 0.70],
  },
];

// ---- geometry ----------------------------------------------------------------
function catmull(p0, p1, p2, p3, u) {
  // centripetal Catmull–Rom (no cusps or loops between uneven points)
  const d = (a, b) => Math.max(1e-3, Math.hypot(b[0] - a[0], b[1] - a[1]) ** 0.5);
  const t0 = 0, t1 = t0 + d(p0, p1), t2 = t1 + d(p1, p2), t3 = t2 + d(p2, p3);
  const t = t1 + (t2 - t1) * u;
  const lerp = (a, b, ta, tb) => [
    ((tb - t) * a[0] + (t - ta) * b[0]) / (tb - ta),
    ((tb - t) * a[1] + (t - ta) * b[1]) / (tb - ta),
  ];
  const a1 = lerp(p0, p1, t0, t1), a2 = lerp(p1, p2, t1, t2), a3 = lerp(p2, p3, t2, t3);
  const b1 = lerp(a1, a2, t0, t2), b2 = lerp(a2, a3, t1, t3);
  return lerp(b1, b2, t1, t2);
}

function splinePoints(pts, start = 0) {
  const n = pts.length;
  const out = [];
  for (let k = 0; k < n; k++) {
    const i = (k + start) % n;
    const p0 = pts[(i - 1 + n) % n], p1 = pts[i], p2 = pts[(i + 1) % n], p3 = pts[(i + 2) % n];
    for (let s = 0; s < 80; s++) out.push(catmull(p0, p1, p2, p3, s / 80));
  }
  return out;
}

// Turtle: ['s', length] straight, ['r'|'l', degrees, radius] arc turning right / left
// (on screen, y down). Heading 0 = +x.
export function turtlePoints({ start: [x0, y0, h0], path }) {
  let x = x0, y = y0, h = h0 * Math.PI / 180;
  const out = [[x, y]];
  for (const [op, a, r] of path) {
    if (op === 's') {
      const n = Math.max(1, Math.round(a / 4));
      for (let i = 1; i <= n; i++) out.push([x + Math.cos(h) * a * i / n, y + Math.sin(h) * a * i / n]);
      x += Math.cos(h) * a; y += Math.sin(h) * a;
    } else {
      const dir = op === 'r' ? 1 : -1;
      const cx = x + Math.cos(h + dir * Math.PI / 2) * r, cy = y + Math.sin(h + dir * Math.PI / 2) * r;
      const sweep = a * Math.PI / 180;
      const n = Math.max(2, Math.round(sweep * r / 4));
      const a0 = Math.atan2(y - cy, x - cx);
      for (let i = 1; i <= n; i++) {
        const t = a0 + dir * sweep * i / n;
        out.push([cx + Math.cos(t) * r, cy + Math.sin(t) * r]);
      }
      x = cx + Math.cos(a0 + dir * sweep) * r; y = cy + Math.sin(a0 + dir * sweep) * r;
      h += dir * sweep;
    }
  }
  out.pop();   // the last point is the start again
  return out;
}

// Even spacing along a closed polyline.
function resample(pts, spacing) {
  const n = pts.length;
  const cum = [0];
  for (let i = 1; i <= n; i++) {
    const a = pts[i - 1], b = pts[i % n];
    cum.push(cum[i - 1] + Math.hypot(b[0] - a[0], b[1] - a[1]));
  }
  const L = cum[n];
  const M = Math.round(L / spacing);
  const out = [];
  let j = 0;
  for (let i = 0; i < M; i++) {
    const target = i * L / M;
    while (cum[j + 1] < target) j++;
    const a = pts[j], b = pts[(j + 1) % n];
    const f = (target - cum[j]) / (cum[j + 1] - cum[j] || 1);
    out.push([a[0] + (b[0] - a[0]) * f, a[1] + (b[1] - a[1]) * f]);
  }
  return { pts: out, L };
}

// Moving average around the loop: rounds off bends too tight for the track's width.
function smooth(pts, half, passes) {
  const n = pts.length;
  let cur = pts;
  for (let p = 0; p < passes; p++) {
    cur = cur.map((_, i) => {
      let sx = 0, sy = 0;
      for (let k = -half; k <= half; k++) {
        const q = cur[(i + k + n) % n];
        sx += q[0]; sy += q[1];
      }
      return [sx / (2 * half + 1), sy / (2 * half + 1)];
    });
  }
  return cur;
}

export function buildTrack(def) {
  const raw = def.turtle ? turtlePoints(def.turtle) : splinePoints(def.points, def.start ?? 0);
  const [half, passes] = def.smooth ?? [14, 8];
  const { pts: P, L } = resample(smooth(resample(raw, 6).pts, half, passes), 6);
  const M = P.length, ds = L / M;
  const X = new Float32Array(M), Y = new Float32Array(M);
  const TX = new Float32Array(M), TY = new Float32Array(M), K = new Float32Array(M);
  P.forEach(([x, y], i) => { X[i] = x; Y[i] = y; });
  for (let i = 0; i < M; i++) {
    const p = (i - 1 + M) % M, q = (i + 1) % M;
    const dx = X[q] - X[p], dy = Y[q] - Y[p];
    const len = Math.hypot(dx, dy) || 1;
    TX[i] = dx / len; TY[i] = dy / len;
  }
  for (let i = 0; i < M; i++) {
    const p = (i - 3 + M) % M, q = (i + 3) % M;
    const turn = Math.atan2(TX[p] * TY[q] - TY[p] * TX[q], TX[p] * TX[q] + TY[p] * TY[q]);
    K[i] = turn / (6 * ds);                 // signed curvature (1 / radius)
  }
  const T = { def, X, Y, TX, TY, K, M, L, ds };
  T.sectorOf = i => Math.floor(i * NSEC / M);
  T.nearest = (x, y) => {
    let best = 0, bd = Infinity;
    for (let i = 0; i < M; i++) {
      const dx = x - X[i], dy = y - Y[i];
      const d = dx * dx + dy * dy;
      if (d < bd) { bd = d; best = i; }
    }
    return [best, Math.sqrt(bd)];
  };
  // A point at a fraction of the lap, nudged sideways (lat -1..1 of the half width).
  T.at = (frac, lat = 0) => {
    const i = ((Math.round(frac * M) % M) + M) % M;
    const side = lat * HALF;
    return { i, x: X[i] - TY[i] * side, y: Y[i] + TX[i] * side, a: Math.atan2(TY[i], TX[i]) };
  };
  // The cut: the checkpoint sectors at its ends. A car whose last checkpoint and
  // new sector both lie in that span may skip ahead through it.
  if (def.cut) {
    const a = T.sectorOf(T.nearest(...def.cut[0])[0]);
    const b = T.sectorOf(T.nearest(...def.cut[def.cut.length - 1])[0]);
    T.cutSpan = [(a - 1 + NSEC) % NSEC, (b + 1) % NSEC];
    const segs = def.cut.slice(1).map((q, k) => [def.cut[k], q]);
    T.inCut = (x, y) => segs.some(([[ax, ay], [bx, by]]) => {
      const dx = bx - ax, dy = by - ay;
      const f = Math.max(0, Math.min(1, ((x - ax) * dx + (y - ay) * dy) / (dx * dx + dy * dy)));
      return Math.hypot(x - ax - dx * f, y - ay - dy * f) < HALF;
    });
  }
  T.wall = wallField(T, def);
  // Gates: the sector a car opens by passing each one, where it stands, and its number.
  T.gates = [...(def.gates ?? [4, 8, 12]), 0].map((sec, k) => {
    const i = Math.ceil(sec * M / NSEC) % M;
    return { sec, i, n: k + 1, finish: sec === 0, x: X[i], y: Y[i], tx: TX[i], ty: TY[i] };
  });
  return T;
}

// ---- barriers ------------------------------------------------------------------
// The drivable region is the union of "capsule bands": within WALL of each
// centre-line segment, and within HALF of each segment of the cut. wall(x, y)
// returns how deep the point is inside that region (negative: outside, behind a
// barrier) and the unit normal pointing deeper in. A coarse grid keeps the lookup
// to the few segments near the point.
function segDist(x, y, ax, ay, bx, by) {
  const dx = bx - ax, dy = by - ay;
  const f = Math.max(0, Math.min(1, ((x - ax) * dx + (y - ay) * dy) / (dx * dx + dy * dy || 1)));
  const qx = ax + dx * f, qy = ay + dy * f;
  return [Math.hypot(qx - x, qy - y), qx, qy];
}

function wallField(T, def) {
  const segs = [];   // [ax, ay, bx, by, limit]
  for (let i = 0; i < T.M; i++) {
    const j = (i + 1) % T.M;
    segs.push([T.X[i], T.Y[i], T.X[j], T.Y[j], WALL]);
  }
  if (def.cut) for (let k = 1; k < def.cut.length; k++) segs.push([...def.cut[k - 1], ...def.cut[k], HALF]);
  // A point up to REACH behind a barrier still finds that barrier's segments.
  const CELL = 40, REACH = 80, PAD = 2;
  const cols = Math.ceil(W / CELL) + 2 * PAD, rows = Math.ceil(H / CELL) + 2 * PAD;
  const grid = Array.from({ length: cols * rows }, () => []);
  segs.forEach(([ax, ay, bx, by, lim], s) => {
    const r = lim + REACH + CELL;
    const c0 = Math.max(0, Math.floor((Math.min(ax, bx) - r) / CELL) + PAD), c1 = Math.min(cols - 1, Math.floor((Math.max(ax, bx) + r) / CELL) + PAD);
    const r0 = Math.max(0, Math.floor((Math.min(ay, by) - r) / CELL) + PAD), r1 = Math.min(rows - 1, Math.floor((Math.max(ay, by) + r) / CELL) + PAD);
    for (let cy = r0; cy <= r1; cy++) {
      for (let cx = c0; cx <= c1; cx++) {
        const mx = (cx - PAD + 0.5) * CELL, my = (cy - PAD + 0.5) * CELL;
        if (segDist(mx, my, ax, ay, bx, by)[0] <= lim + REACH + CELL * 0.71) grid[cy * cols + cx].push(s);
      }
    }
  });
  return (x, y) => {
    const cx = Math.min(cols - 1, Math.max(0, Math.floor(x / CELL) + PAD));
    const cy = Math.min(rows - 1, Math.max(0, Math.floor(y / CELL) + PAD));
    let depth = -Infinity, nx = 0, ny = 0;
    for (const s of grid[cy * cols + cx]) {
      const [ax, ay, bx, by, lim] = segs[s];
      const [d, qx, qy] = segDist(x, y, ax, ay, bx, by);
      if (lim - d > depth) {
        depth = lim - d;
        nx = d > 1e-6 ? (qx - x) / d : 0;
        ny = d > 1e-6 ? (qy - y) / d : 0;
      }
    }
    return { depth, nx, ny };
  };
}
