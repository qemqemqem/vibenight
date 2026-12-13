// Caper City: the map. Roads, blocks, landmarks, ramps, the road graph the AI
// drivers navigate by, and the night-time picture of it all, drawn once.
//
// The world is a fixed 1920×1080 field, scaled to fit the screen, so everyone
// shares one view of the whole city. The lower-left is the harbour: the engine's
// info box sits there during the intro and lobby, so nothing important happens
// under it.

export const W = 1920, H = 1080;
export const RW = 76, HALF = 38, SW = 16;              // road width, half, sidewalk width
export const XS = [90, 440, 790, 1140, 1490, 1830];    // vertical road centres
export const YS = [130, 405, 680, 955];                // horizontal road centres

// ---- the road graph ---------------------------------------------------------------
export const nodes = [];
const nodeAt = new Map();
function node(x, y) {
  const k = `${x},${y}`;
  if (!nodeAt.has(k)) { nodeAt.set(k, nodes.length); nodes.push({ x, y, id: nodes.length, nb: [] }); }
  return nodeAt.get(k);
}
export const edges = [];   // { a, b, horiz, x0, y0, x1, y1 }: the asphalt between two nodes
function road(ax, ay, bx, by) {
  const a = node(ax, ay), b = node(bx, by);
  nodes[a].nb.push(b);
  nodes[b].nb.push(a);
  const horiz = ay === by;
  edges.push(horiz
    ? { a, b, horiz, x0: Math.min(ax, bx), x1: Math.max(ax, bx), y0: ay - HALF, y1: ay + HALF }
    : { a, b, horiz, x0: ax - HALF, x1: ax + HALF, y0: Math.min(ay, by), y1: Math.max(ay, by) });
}
for (const [j, i0, i1] of [[0, 0, 5], [1, 0, 5], [2, 0, 5], [3, 2, 5]])
  for (let i = i0; i < i1; i++) road(XS[i], YS[j], XS[i + 1], YS[j]);
for (const [i, j0, j1] of [[0, 0, 2], [1, 0, 2], [2, 0, 3], [3, 0, 3], [4, 0, 3], [5, 0, 3]])
  for (let j = j0; j < j1; j++) road(XS[i], YS[j], XS[i], YS[j + 1]);
export const PIER = { x0: 584, x1: 790, y0: 929, y1: 981 };
road(612, 955, 790, 955);   // the pier, out over the harbour

// all-pairs shortest paths (a couple of dozen nodes)
const N = nodes.length;
export const dist = Array.from({ length: N }, () => new Array(N).fill(Infinity));
export const nextHop = Array.from({ length: N }, () => new Array(N).fill(-1));
for (const n of nodes) {
  dist[n.id][n.id] = 0;
  nextHop[n.id][n.id] = n.id;
  for (const m of n.nb) {
    dist[n.id][m] = Math.hypot(n.x - nodes[m].x, n.y - nodes[m].y);
    nextHop[n.id][m] = m;
  }
}
for (let k = 0; k < N; k++)
  for (let i = 0; i < N; i++)
    for (let j = 0; j < N; j++)
      if (dist[i][k] + dist[k][j] < dist[i][j]) {
        dist[i][j] = dist[i][k] + dist[k][j];
        nextHop[i][j] = nextHop[i][k];
      }

/** The nodes a point can head for directly: the ends of the road it's on (or the nearest node). */
export function entryNodes(x, y) {
  const pad = HALF + SW - 4;
  for (const n of nodes) if (Math.abs(n.x - x) < pad && Math.abs(n.y - y) < pad) return [n.id];
  for (const e of edges) {
    if (x >= e.x0 - SW && x <= e.x1 + SW && y >= e.y0 - SW && y <= e.y1 + SW) return [e.a, e.b];
  }
  let best = 0, bd = Infinity;
  for (const n of nodes) {
    const d = Math.hypot(n.x - x, n.y - y);
    if (d < bd) { bd = d; best = n.id; }
  }
  return [best];
}

/** Where an AI should aim next to get from (x, y) to the goal point. */
export function routeStep(x, y, gx, gy) {
  const from = entryNodes(x, y), to = entryNodes(gx, gy);
  // same road (or both near one node): go straight there
  if (from.length === 2 && to.length === 2 && from[0] === to[0] && from[1] === to[1]) return { x: gx, y: gy, direct: true };
  let best = null, bc = Infinity;
  for (const a of from) for (const b of to) {
    const c = Math.hypot(nodes[a].x - x, nodes[a].y - y) + dist[a][b] + Math.hypot(nodes[b].x - gx, nodes[b].y - gy);
    if (c < bc) { bc = c; best = [a, b]; }
  }
  const [a, b] = best;
  const na = nodes[a];
  if (Math.hypot(na.x - x, na.y - y) < 34) {
    if (a === b) return { x: gx, y: gy, direct: true };
    const h = nodes[nextHop[a][b]];
    return { x: h.x, y: h.y, node: h.id, after: nodes[nextHop[h.id][b]] };
  }
  const after = a === b ? { x: gx, y: gy } : nodes[nextHop[a][b]];
  return { x: na.x, y: na.y, node: a, after };
}

// ---- blocks, landmarks and obstacles -------------------------------------------------
const BLOCK_INFO = {
  '0,0': { kind: 'billboard' },
  '1,0': { kind: 'landmark', id: 'donut', name: 'DOUGH PALACE', color: '#ff6fae', side: 'S' },
  '2,0': { kind: 'landmark', id: 'museum', name: 'MUSEUM', color: '#ffd23f', side: 'W' },
  '3,0': { kind: 'landmark', id: 'hall', name: 'CITY HALL', color: '#5ad1ff', side: 'S' },
  '4,0': { kind: 'landmark', id: 'bowl', name: 'BOWL-O-RAMA', color: '#ff5d5d', side: 'S' },
  '0,1': { kind: 'landmark', id: 'disco', name: 'ROLLER DISCO', color: '#c77dff', side: 'W' },
  '1,1': { kind: 'park', id: 'park', name: 'DUCKPOND PARK', color: '#4ce08a', side: 'W' },
  '2,1': { kind: 'plaza', id: 'plaza', name: 'NEON PLAZA', color: '#00d2d3' },
  '3,1': { kind: 'police', id: 'police', name: 'POLICE', color: '#4dabff', side: 'S' },
  '4,1': { kind: 'landmark', id: 'karaoke', name: 'KARAOKE KASTLE', color: '#ff9f43', side: 'E' },
  '2,2': { kind: 'landmark', id: 'bakery', name: 'SUGAR RUSH', color: '#ffb3d9', side: 'W' },
  '3,2': { kind: 'landmark', id: 'chapel', name: 'NEON CHAPEL', color: '#f8fafc', side: 'W' },
  '4,2': { kind: 'landmark', id: 'manor', name: 'SUNSET MANOR', color: '#ffa53a', side: 'E' },
};

export const blocks = [];
for (let i = 0; i < 5; i++) for (let j = 0; j < 3; j++) {
  if (j === 2 && i < 2) continue;   // harbour
  const info = BLOCK_INFO[`${i},${j}`] ?? { kind: 'building' };
  const b = {
    i, j, ...info,
    x0: XS[i] + HALF, x1: XS[i + 1] - HALF, y0: YS[j] + HALF, y1: YS[j + 1] - HALF,
  };
  b.bx0 = b.x0 + SW; b.bx1 = b.x1 - SW; b.by0 = b.y0 + SW; b.by1 = b.y1 - SW;   // the building itself
  b.cx = (b.x0 + b.x1) / 2; b.cy = (b.y0 + b.y1) / 2;
  blocks.push(b);
}
export const billboard = blocks.find(b => b.kind === 'billboard');

// Pickup / drop-off spots: on the road in front of each landmark.
export const places = {};
for (const b of blocks) {
  if (!b.id || !b.side) continue;
  const sx = b.side === 'W' ? XS[b.i] : b.side === 'E' ? XS[b.i + 1] : b.cx;
  const sy = b.side === 'N' ? YS[b.j] : b.side === 'S' ? YS[b.j + 1] : b.cy;
  places[b.id] = { id: b.id, name: b.name, color: b.color, x: sx, y: sy, block: b };
}
places.pier = { id: 'pier', name: 'THE PIER', color: '#00d2d3', x: 634, y: 955, block: null };

// Obstacles: buildings and water are rectangles; trees and the fountain are circles.
export const rects = [];
for (const b of blocks) if (b.kind !== 'park' && b.kind !== 'plaza') rects.push({ x0: b.bx0, y0: b.by0, x1: b.bx1, y1: b.by1 });
const TOP = YS[0] - HALF - SW, LEFT = XS[0] - HALF - SW, RIGHT = XS[5] + HALF + SW, BOTTOM = YS[3] + HALF + SW;
export const HARB = { x0: 0, y0: YS[2] + HALF + SW, x1: XS[2] - HALF - SW, y1: H };
rects.push({ x0: -100, y0: -100, x1: W + 100, y1: TOP });            // top rooftops
rects.push({ x0: -100, y0: -100, x1: LEFT, y1: H + 100 });           // left edge
rects.push({ x0: RIGHT, y0: -100, x1: W + 100, y1: H + 100 });       // right edge
rects.push({ x0: HARB.x1, y0: BOTTOM, x1: W + 100, y1: H + 100 });   // bottom rooftops
export const water = [
  { x0: -100, y0: HARB.y0, x1: HARB.x1, y1: PIER.y0 },
  { x0: -100, y0: PIER.y0, x1: PIER.x0, y1: PIER.y1 },
  { x0: -100, y0: PIER.y1, x1: HARB.x1, y1: H + 100 },
];
rects.push(...water);

const park = blocks.find(b => b.kind === 'park');
const plaza = blocks.find(b => b.kind === 'plaza');
export const POND = { x: park.cx + 18, y: park.cy + 6, rx: 62, ry: 40 };
export const circles = [
  { x: plaza.cx, y: plaza.cy, r: 36, kind: 'fountain' },
  ...[[-100, -64], [-104, 62], [96, -66], [104, 64], [-30, -78], [40, 80]].map(([dx, dy]) => ({ x: park.cx + dx, y: park.cy + dy, r: 15, kind: 'tree' })),
];
export const FOUNTAIN = circles[0];
export function surfaceAt(x, y) {
  if (((x - POND.x) / POND.rx) ** 2 + ((y - POND.y) / POND.ry) ** 2 < 1) return 'pond';
  if (x > park.x0 + SW && x < park.x1 - SW && y > park.y0 + SW && y < park.y1 - SW) return 'grass';
  return 'road';
}

// Kickers: drive over one fast and you fly. `horiz` = launched by travel along x.
export const ramps = [
  { x: 965, y: YS[2], horiz: true },
  { x: XS[3], y: 267, horiz: false },
  { x: 1315, y: YS[3], horiz: true },
  { x: XS[4], y: 542, horiz: false },
  { x: XS[1], y: 267, horiz: false },
].map(r => ({ ...r, w: r.horiz ? 30 : RW - 10, h: r.horiz ? RW - 10 : 30 }));

// Sidewalk loops for pedestrians: the middle of the sidewalk around each block.
export const walkLoops = blocks.map(b => {
  const m = SW / 2;
  return { x0: b.x0 + m, y0: b.y0 + m, x1: b.x1 - m, y1: b.y1 - m };
});
export function loopPoint(L, s) {
  const w = L.x1 - L.x0, h = L.y1 - L.y0, P = 2 * (w + h);
  s = ((s % P) + P) % P;
  if (s < w) return [L.x0 + s, L.y0];
  if (s < w + h) return [L.x1, L.y0 + (s - w)];
  if (s < 2 * w + h) return [L.x1 - (s - w - h), L.y1];
  return [L.x0, L.y1 - (s - 2 * w - h)];
}
export const loopLen = L => 2 * ((L.x1 - L.x0) + (L.y1 - L.y0));

// Props along the sidewalks and in the plaza: things that are fun to smash.
export function propSpots() {
  const out = [];
  const kinds = ['fruit', 'hydrant', 'cone', 'trash', 'news', 'fruit', 'cone', 'hydrant'];
  let k = 0;
  for (const b of blocks) {
    if (b.kind === 'park') continue;
    const m = SW / 2;
    if (b.kind === 'plaza') {
      for (const [dx, dy, kind] of [[-92, -62, 'fruit'], [92, -62, 'fruit'], [-92, 62, 'fruit'], [92, 62, 'fruit'], [0, -76, 'cone'], [0, 76, 'cone'], [-70, 0, 'trash'], [70, 0, 'news']])
        out.push({ x: b.cx + dx, y: b.cy + dy, kind });
      continue;
    }
    // two or three per block, on the sidewalk, away from the corners
    const spots = [
      [b.x0 + (b.x1 - b.x0) * 0.3, b.y1 - m], [b.x0 + (b.x1 - b.x0) * 0.7, b.y0 + m],
      [b.x1 - m, b.y0 + (b.y1 - b.y0) * 0.55], [b.x0 + m, b.y0 + (b.y1 - b.y0) * 0.4],
    ];
    const n = b.j === 0 ? 3 : 4;
    for (let q = 0; q < n; q++) {
      const [x, y] = spots[q];
      if (Object.values(places).some(p => Math.hypot(p.x - x, p.y - y) < 60)) continue;
      out.push({ x, y, kind: kinds[k++ % kinds.length] });
    }
  }
  return out;
}

// Safe places to drop a car in: every node except the pier end.
export const spawnNodes = nodes.filter(n => !(n.y === YS[3] && n.x < XS[2]));

// ---- the picture ------------------------------------------------------------------------
// Cosmetic randomness only (the same on every run, so screenshots are stable).
function prng(seed) {
  let s = seed >>> 0;
  return () => { s = (s * 1664525 + 1013904223) >>> 0; return s / 4294967296; };
}

const NEON = ['#ff4fd8', '#00e5ff', '#ffd23f', '#7cff6b', '#c77dff', '#ff8a3a', '#5ad1ff'];
const FONT = '"Trebuchet MS", "Segoe UI", system-ui, sans-serif';

/** Draw the whole static city into a canvas at `scale` px per world unit. */
export function renderCity(scale) {
  const cv = document.createElement('canvas');
  cv.width = Math.round(W * scale);
  cv.height = Math.round(H * scale);
  const g = cv.getContext('2d');
  g.scale(scale, scale);
  const R = prng(7);

  // ground: sidewalk everywhere, then roads on top
  g.fillStyle = '#26243a';
  g.fillRect(0, 0, W, H);

  // asphalt
  g.fillStyle = '#16152a';
  for (const e of edges) {
    if (e.horiz) g.fillRect(e.x0 - HALF, e.y0, e.x1 - e.x0 + RW, RW);
    else g.fillRect(e.x0, e.y0 - HALF, RW, e.y1 - e.y0 + RW);
  }
  // asphalt grain
  for (let n = 0; n < 9000; n++) {
    const e = edges[Math.floor(R() * edges.length)];
    const x = e.x0 - (e.horiz ? HALF : 0) + R() * (e.x1 - e.x0 + (e.horiz ? RW : 0));
    const y = e.y0 - (e.horiz ? 0 : HALF) + R() * (e.y1 - e.y0 + (e.horiz ? 0 : RW));
    g.fillStyle = R() < 0.5 ? 'rgba(255,255,255,0.025)' : 'rgba(0,0,0,0.12)';
    g.fillRect(x, y, 2, 2);
  }

  // kerbs: a faint lighter line around every block and strip
  g.strokeStyle = 'rgba(160,150,220,0.22)';
  g.lineWidth = 2;
  for (const b of blocks) g.strokeRect(b.x0, b.y0, b.x1 - b.x0, b.y1 - b.y0);

  // lane markings and crosswalks
  g.save();
  g.strokeStyle = 'rgba(255,214,102,0.55)';
  g.lineWidth = 3;
  g.setLineDash([18, 16]);
  for (const e of edges) {
    g.beginPath();
    if (e.horiz) { const y = (e.y0 + e.y1) / 2; g.moveTo(e.x0 + HALF + 8, y); g.lineTo(e.x1 - HALF - 8, y); }
    else { const x = (e.x0 + e.x1) / 2; g.moveTo(x, e.y0 + HALF + 8); g.lineTo(x, e.y1 - HALF - 8); }
    g.stroke();
  }
  g.restore();
  g.fillStyle = 'rgba(235,235,255,0.22)';
  for (const n of nodes) {
    for (const m of n.nb) {
      const o = nodes[m];
      const dx = Math.sign(o.x - n.x), dy = Math.sign(o.y - n.y);
      for (let s = -HALF + 6; s < HALF - 6; s += 11) {
        if (dx) g.fillRect(n.x + dx * (HALF + 3) - (dx < 0 ? 10 : 0), n.y + s, 10, 6);
        else g.fillRect(n.x + s, n.y + dy * (HALF + 3) - (dy < 0 ? 10 : 0), 6, 10);
      }
    }
  }

  // ramps' skid-scuffed approach
  for (const r of ramps) {
    const grad = g.createRadialGradient(r.x, r.y, 4, r.x, r.y, 70);
    grad.addColorStop(0, 'rgba(0,0,0,0.25)');
    grad.addColorStop(1, 'rgba(0,0,0,0)');
    g.fillStyle = grad;
    g.fillRect(r.x - 70, r.y - 70, 140, 140);
  }

  // edge strips: rooftops
  drawStrip(g, R, -10, -10, W + 20, TOP + 10, true);
  drawStrip(g, R, -10, TOP, LEFT + 10, HARB.y0 - TOP, false);
  drawStrip(g, R, RIGHT, TOP, W - RIGHT + 10, H - TOP + 10, false);
  drawStrip(g, R, HARB.x1, BOTTOM, W - HARB.x1, H - BOTTOM + 10, true);

  // harbour
  drawHarbour(g, R);

  // blocks
  for (const b of blocks) {
    if (b.kind === 'park') drawPark(g, R, b);
    else if (b.kind === 'plaza') drawPlaza(g, R, b);
    else drawBuilding(g, R, b);
  }

  // street lamps: light pools at block corners
  g.save();
  g.globalCompositeOperation = 'lighter';
  for (const b of blocks) {
    for (const [x, y] of [[b.x0 + 6, b.y0 + 6], [b.x1 - 6, b.y0 + 6], [b.x0 + 6, b.y1 - 6], [b.x1 - 6, b.y1 - 6]]) {
      const grad = g.createRadialGradient(x, y, 2, x, y, 58);
      grad.addColorStop(0, 'rgba(255,200,120,0.22)');
      grad.addColorStop(1, 'rgba(255,200,120,0)');
      g.fillStyle = grad;
      g.fillRect(x - 58, y - 58, 116, 116);
    }
  }
  // neon spill from the landmark signs onto the wet street
  for (const b of blocks) {
    if (!b.color) continue;
    const p = places[b.id];
    const x = p ? p.x : b.cx, y = p ? p.y : b.cy;
    const grad = g.createRadialGradient(x, y, 4, x, y, 120);
    grad.addColorStop(0, hexA(b.color, 0.16));
    grad.addColorStop(1, hexA(b.color, 0));
    g.fillStyle = grad;
    g.fillRect(x - 120, y - 120, 240, 240);
  }
  g.restore();
  // the lamp posts themselves
  for (const b of blocks) {
    for (const [x, y] of [[b.x0 + 6, b.y0 + 6], [b.x1 - 6, b.y0 + 6], [b.x0 + 6, b.y1 - 6], [b.x1 - 6, b.y1 - 6]]) {
      g.fillStyle = '#3b3852';
      g.beginPath(); g.arc(x, y, 3.5, 0, Math.PI * 2); g.fill();
      g.fillStyle = '#ffe2a8';
      g.beginPath(); g.arc(x, y, 1.6, 0, Math.PI * 2); g.fill();
    }
  }

  // ramps
  for (const r of ramps) drawRamp(g, r);
  return cv;
}

export function hexA(hex, a) {
  const n = parseInt(hex.slice(1), 16);
  return `rgba(${n >> 16},${(n >> 8) & 255},${n & 255},${a})`;
}

function roof(g, R, x, y, w, h, base) {
  const grad = g.createLinearGradient(x, y, x + w, y + h);
  grad.addColorStop(0, shadeHex(base, 0.12));
  grad.addColorStop(1, shadeHex(base, -0.18));
  g.fillStyle = grad;
  g.fillRect(x, y, w, h);
  // parapet
  g.strokeStyle = shadeHex(base, 0.3);
  g.lineWidth = 3;
  g.strokeRect(x + 1.5, y + 1.5, w - 3, h - 3);
  g.strokeStyle = 'rgba(0,0,0,0.35)';
  g.lineWidth = 2;
  g.strokeRect(x + 5, y + 5, w - 10, h - 10);
}

function details(g, R, x, y, w, h, n) {
  for (let k = 0; k < n; k++) {
    const t = R();
    const dx = x + 12 + R() * Math.max(1, w - 50), dy = y + 12 + R() * Math.max(1, h - 46);
    if (t < 0.45) {   // AC unit
      g.fillStyle = '#4a4762';
      g.fillRect(dx, dy, 22, 16);
      g.strokeStyle = '#2b2940';
      g.lineWidth = 1;
      g.beginPath(); g.arc(dx + 11, dy + 8, 5, 0, Math.PI * 2); g.stroke();
    } else if (t < 0.65) {   // water tower
      g.fillStyle = '#5b4a3e';
      g.beginPath(); g.arc(dx + 12, dy + 12, 11, 0, Math.PI * 2); g.fill();
      g.strokeStyle = '#3b2f28';
      g.lineWidth = 2;
      g.beginPath(); g.arc(dx + 12, dy + 12, 7, 0, Math.PI * 2); g.stroke();
    } else if (t < 0.8) {   // skylight
      g.fillStyle = 'rgba(255,220,150,0.5)';
      g.fillRect(dx, dy, 26, 12);
      g.strokeStyle = 'rgba(255,240,200,0.6)';
      g.lineWidth = 1;
      g.strokeRect(dx, dy, 26, 12);
    } else {   // vent pipes
      g.fillStyle = '#6a6784';
      for (let q = 0; q < 3; q++) { g.beginPath(); g.arc(dx + q * 9, dy, 3, 0, Math.PI * 2); g.fill(); }
    }
  }
}

function neonRect(g, x, y, w, h, color, width = 2.5) {
  g.save();
  g.shadowColor = color;
  g.shadowBlur = 14;
  g.strokeStyle = color;
  g.lineWidth = width;
  g.strokeRect(x, y, w, h);
  g.shadowBlur = 0;
  g.strokeStyle = 'rgba(255,255,255,0.7)';
  g.lineWidth = 1;
  g.strokeRect(x, y, w, h);
  g.restore();
}

function neonText(g, text, x, y, size, color, maxW) {
  g.save();
  g.font = `900 ${size}px ${FONT}`;
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  let s = size;
  while (maxW && g.measureText(text).width > maxW && s > 10) { s -= 1; g.font = `900 ${s}px ${FONT}`; }
  g.shadowColor = color;
  g.shadowBlur = 18;
  g.fillStyle = color;
  g.fillText(text, x, y);
  g.shadowBlur = 6;
  g.fillStyle = 'rgba(255,255,255,0.85)';
  g.fillText(text, x, y);
  g.restore();
}

function drawStrip(g, R, x, y, w, h, horiz) {
  // a run of rooftops of different heights
  const len = horiz ? w : h;
  let p = 0;
  while (p < len) {
    const seg = Math.min(len - p, 90 + R() * 160);
    const base = ['#2d2846', '#262a44', '#33284a', '#2a2f4a'][Math.floor(R() * 4)];
    const bx = horiz ? x + p : x, by = horiz ? y : y + p;
    const bw = horiz ? seg - 4 : w, bh = horiz ? h : seg - 4;
    roof(g, R, bx, by, bw, bh, base);
    if (bw > 40 && bh > 40) details(g, R, bx, by, bw, bh, 1 + Math.floor(R() * 2));
    if (R() < 0.5) neonRect(g, bx + 3, by + 3, bw - 6, bh - 6, NEON[Math.floor(R() * NEON.length)], 1.5);
    p += seg;
  }
}

function drawBuilding(g, R, b) {
  const x = b.bx0, y = b.by0, w = b.bx1 - b.bx0, h = b.by1 - b.by0;
  const bases = { landmark: '#30284c', police: '#22324e', billboard: '#2a2844', building: '#2b2a48' };
  roof(g, R, x, y, w, h, bases[b.kind] ?? '#2b2a48');
  const cx = (b.bx0 + b.bx1) / 2, cy = (b.by0 + b.by1) / 2;
  if (b.kind === 'billboard') {
    details(g, R, x, y, w, h, 2);
    return;   // the scoreboard is drawn live on this roof
  }
  if (b.kind === 'building') {
    details(g, R, x, y, w, h, 5);
    neonRect(g, x + 4, y + 4, w - 8, h - 8, NEON[Math.floor(R() * NEON.length)], 2);
    return;
  }
  details(g, R, x, y, w, h, 2);
  neonRect(g, x + 4, y + 4, w - 8, h - 8, b.color, 3);
  // a landmark motif on the roof, then its sign
  g.save();
  g.translate(cx, cy - 12);
  motif(g, b.id, b.color);
  g.restore();
  neonText(g, b.name, cx, b.by1 - 24, 26, b.color, w - 28);
}

function motif(g, id, color) {
  g.lineWidth = 4;
  g.shadowColor = color;
  g.shadowBlur = 16;
  g.strokeStyle = color;
  if (id === 'donut') {
    g.beginPath(); g.arc(0, 0, 34, 0, Math.PI * 2); g.stroke();
    g.beginPath(); g.arc(0, 0, 13, 0, Math.PI * 2); g.stroke();
    const sp = ['#5ad1ff', '#ffd23f', '#7cff6b', '#fff'];
    g.shadowBlur = 6;
    for (let k = 0; k < 10; k++) {
      const a = k * 0.63, r = 23;
      g.strokeStyle = sp[k % 4];
      g.lineWidth = 3;
      g.beginPath(); g.moveTo(Math.cos(a) * r - 3, Math.sin(a) * r); g.lineTo(Math.cos(a) * r + 3, Math.sin(a) * r + 2); g.stroke();
    }
  } else if (id === 'museum') {
    g.beginPath(); g.moveTo(-50, -12); g.lineTo(0, -40); g.lineTo(50, -12); g.closePath(); g.stroke();
    for (let k = -2; k <= 2; k++) { g.beginPath(); g.moveTo(k * 20, -6); g.lineTo(k * 20, 26); g.stroke(); }
    g.beginPath(); g.moveTo(-54, 30); g.lineTo(54, 30); g.stroke();
  } else if (id === 'hall') {
    g.beginPath(); g.arc(0, 4, 36, Math.PI, 0); g.stroke();
    g.beginPath(); g.moveTo(-50, 6); g.lineTo(50, 6); g.stroke();
    g.beginPath(); g.moveTo(0, -32); g.lineTo(0, -48); g.stroke();
    g.beginPath(); g.arc(0, -50, 4, 0, Math.PI * 2); g.stroke();
    for (let k = -2; k <= 2; k++) { g.beginPath(); g.moveTo(k * 18, 12); g.lineTo(k * 18, 30); g.stroke(); }
  } else if (id === 'bowl') {
    for (const dx of [-26, 0, 26]) {
      g.beginPath(); g.ellipse(dx, 6, 8, 20, 0, 0, Math.PI * 2); g.stroke();
      g.beginPath(); g.arc(dx, -20, 6, 0, Math.PI * 2); g.stroke();
    }
  } else if (id === 'disco') {
    g.beginPath(); g.arc(0, 0, 32, 0, Math.PI * 2); g.stroke();
    g.lineWidth = 2;
    for (let k = -2; k <= 2; k++) { g.beginPath(); g.moveTo(-30, k * 11); g.lineTo(30, k * 11); g.stroke(); }
    for (let k = -2; k <= 2; k++) { g.beginPath(); g.ellipse(0, 0, Math.abs(k) * 11 + 1, 32, 0, 0, Math.PI * 2); g.stroke(); }
  } else if (id === 'police') {
    g.beginPath();
    for (let k = 0; k < 10; k++) {
      const a = -Math.PI / 2 + k * Math.PI / 5, r = k % 2 ? 16 : 36;
      g.lineTo(Math.cos(a) * r, Math.sin(a) * r);
    }
    g.closePath(); g.stroke();
  } else if (id === 'karaoke') {
    g.beginPath(); g.arc(-8, -10, 16, 0, Math.PI * 2); g.stroke();
    g.beginPath(); g.moveTo(2, 2); g.lineTo(30, 34); g.stroke();
    g.beginPath(); g.moveTo(34, -30); g.lineTo(34, -6); g.arc(28, -6, 6, 0, Math.PI); g.stroke();
  } else if (id === 'bakery') {
    g.strokeRect(-40, 4, 80, 22);
    g.strokeRect(-28, -16, 56, 20);
    g.strokeRect(-16, -32, 32, 16);
    g.beginPath(); g.moveTo(0, -32); g.lineTo(0, -44); g.stroke();
  } else if (id === 'chapel') {
    g.beginPath(); g.moveTo(0, -40); g.bezierCurveTo(-40, -70, -60, -10, 0, 26); g.bezierCurveTo(60, -10, 40, -70, 0, -40); g.stroke();
  } else if (id === 'manor') {
    g.beginPath(); g.arc(0, 18, 34, Math.PI, 0); g.stroke();
    for (let k = 0; k < 7; k++) {
      const a = Math.PI + (k + 0.5) * Math.PI / 7;
      g.beginPath(); g.moveTo(Math.cos(a) * 42, 18 + Math.sin(a) * 42); g.lineTo(Math.cos(a) * 54, 18 + Math.sin(a) * 54); g.stroke();
    }
    g.beginPath(); g.moveTo(-60, 18); g.lineTo(60, 18); g.stroke();
  }
  g.shadowBlur = 0;
}

function drawPark(g, R, b) {
  const x = b.x0 + SW, y = b.y0 + SW, w = b.x1 - b.x0 - 2 * SW, h = b.y1 - b.y0 - 2 * SW;
  g.fillStyle = '#163a2c';
  g.fillRect(x, y, w, h);
  for (let n = 0; n < 900; n++) {
    g.fillStyle = R() < 0.5 ? 'rgba(90,200,120,0.10)' : 'rgba(0,0,0,0.12)';
    g.fillRect(x + R() * w, y + R() * h, 2, 3);
  }
  // footpath loop
  g.strokeStyle = 'rgba(200,180,140,0.18)';
  g.lineWidth = 10;
  g.beginPath(); g.ellipse(POND.x, POND.y, POND.rx + 34, POND.ry + 28, 0, 0, Math.PI * 2); g.stroke();
  // pond
  const grad = g.createRadialGradient(POND.x, POND.y, 5, POND.x, POND.y, POND.rx);
  grad.addColorStop(0, '#1d4f7a');
  grad.addColorStop(1, '#123350');
  g.fillStyle = grad;
  g.beginPath(); g.ellipse(POND.x, POND.y, POND.rx, POND.ry, 0, 0, Math.PI * 2); g.fill();
  g.strokeStyle = 'rgba(120,200,255,0.35)';
  g.lineWidth = 2;
  g.stroke();
  // lily pads
  for (const [dx, dy] of [[-30, -10], [24, 14], [8, -20]]) {
    g.fillStyle = '#2f7a46';
    g.beginPath(); g.arc(POND.x + dx, POND.y + dy, 6, 0.4, Math.PI * 2 - 0.2); g.lineTo(POND.x + dx, POND.y + dy); g.fill();
  }
  // trees
  for (const c of circles) {
    if (c.kind !== 'tree') continue;
    g.fillStyle = 'rgba(0,0,0,0.35)';
    g.beginPath(); g.arc(c.x + 5, c.y + 6, c.r + 2, 0, Math.PI * 2); g.fill();
    g.fillStyle = '#1f6b3c';
    g.beginPath(); g.arc(c.x, c.y, c.r + 3, 0, Math.PI * 2); g.fill();
    g.fillStyle = '#2f8f52';
    g.beginPath(); g.arc(c.x - 3, c.y - 3, c.r - 2, 0, Math.PI * 2); g.fill();
    g.fillStyle = 'rgba(160,255,170,0.25)';
    g.beginPath(); g.arc(c.x - 6, c.y - 6, 5, 0, Math.PI * 2); g.fill();
  }
  // fairy lights around the edge
  g.save();
  g.globalCompositeOperation = 'lighter';
  for (let s = 0; s < 1; s += 1 / 44) {
    const L = { x0: x + 4, y0: y + 4, x1: x + w - 4, y1: y + h - 4 };
    const [px, py] = loopPoint(L, s * loopLen(L));
    g.fillStyle = NEON[Math.floor(s * 44) % NEON.length];
    g.globalAlpha = 0.8;
    g.beginPath(); g.arc(px, py, 2, 0, Math.PI * 2); g.fill();
  }
  g.restore();
  neonText(g, b.name, b.cx, b.y0 + SW + 18, 18, b.color, w - 20);
}

function drawPlaza(g, R, b) {
  const x = b.x0 + 4, y = b.y0 + 4, w = b.x1 - b.x0 - 8, h = b.y1 - b.y0 - 8;
  g.fillStyle = '#2c2944';
  g.fillRect(x, y, w, h);
  g.strokeStyle = 'rgba(255,255,255,0.05)';
  g.lineWidth = 1;
  for (let q = x; q < x + w; q += 22) { g.beginPath(); g.moveTo(q, y); g.lineTo(q, y + h); g.stroke(); }
  for (let q = y; q < y + h; q += 22) { g.beginPath(); g.moveTo(x, q); g.lineTo(x + w, q); g.stroke(); }
  // ring mosaic
  for (let r = 90; r > 40; r -= 16) {
    g.strokeStyle = r % 32 ? 'rgba(0,229,255,0.12)' : 'rgba(255,79,216,0.12)';
    g.lineWidth = 6;
    g.beginPath(); g.arc(b.cx, b.cy, r, 0, Math.PI * 2); g.stroke();
  }
  // fountain basin
  const f = FOUNTAIN;
  g.fillStyle = '#4a4766';
  g.beginPath(); g.arc(f.x, f.y, f.r + 4, 0, Math.PI * 2); g.fill();
  const grad = g.createRadialGradient(f.x, f.y, 4, f.x, f.y, f.r);
  grad.addColorStop(0, '#3a9bd8');
  grad.addColorStop(1, '#1a4e7a');
  g.fillStyle = grad;
  g.beginPath(); g.arc(f.x, f.y, f.r - 2, 0, Math.PI * 2); g.fill();
  g.fillStyle = '#8a86a8';
  g.beginPath(); g.arc(f.x, f.y, 8, 0, Math.PI * 2); g.fill();
}

function drawHarbour(g, R) {
  const { x0, y0, x1, y1 } = HARB;
  const grad = g.createLinearGradient(0, y0, 0, y1);
  grad.addColorStop(0, '#0d2340');
  grad.addColorStop(1, '#071426');
  g.fillStyle = grad;
  g.fillRect(x0 - 10, y0, x1 - x0 + 10, y1 - y0);
  // reflections of the city lights
  g.save();
  g.globalCompositeOperation = 'lighter';
  for (let n = 0; n < 60; n++) {
    const x = R() * x1, y = y0 + 10 + R() * (y1 - y0 - 20);
    g.strokeStyle = hexA(NEON[n % NEON.length], 0.12 + R() * 0.12);
    g.lineWidth = 2;
    g.beginPath(); g.moveTo(x, y); g.lineTo(x + 14 + R() * 30, y); g.stroke();
  }
  g.restore();
  // sea wall
  g.fillStyle = '#3a3656';
  g.fillRect(x0 - 10, y0 - 4, x1 - x0 + 10, 5);
  g.fillRect(x1 - 1, y0 - 4, 5, y1 - y0 + 4);
  // boats
  for (const [bx, by, len, col] of [[150, 830, 120, '#e8e4f0'], [330, 1010, 90, '#ff9f43'], [80, 980, 70, '#5ad1ff']]) boat(g, bx, by, len, col);
  // the party yacht by the pier
  boat(g, 470, 885, 150, '#f8fafc', true);
  // pier planks
  const P = PIER;
  g.fillStyle = '#5a4130';
  g.fillRect(P.x0, P.y0, HARB.x1 + 2 - P.x0, P.y1 - P.y0);
  g.strokeStyle = 'rgba(0,0,0,0.35)';
  g.lineWidth = 1.5;
  for (let q = P.x0 + 8; q < HARB.x1; q += 10) { g.beginPath(); g.moveTo(q, P.y0); g.lineTo(q, P.y1); g.stroke(); }
  g.fillStyle = '#3b2a1f';
  for (let q = P.x0 + 4; q < HARB.x1 - 10; q += 36) { g.fillRect(q, P.y0 - 4, 6, 4); g.fillRect(q, P.y1, 6, 4); }
  neonText(g, 'THE PIER', 650, P.y1 + 26, 20, '#00d2d3', 160);
}

function boat(g, x, y, len, col, party = false) {
  g.save();
  g.translate(x, y);
  g.fillStyle = 'rgba(0,0,0,0.3)';
  g.beginPath(); g.ellipse(4, 6, len / 2, len / 7, 0, 0, Math.PI * 2); g.fill();
  g.fillStyle = col;
  g.beginPath();
  g.moveTo(-len / 2, -len / 9); g.lineTo(len / 3, -len / 9); g.quadraticCurveTo(len / 2 + 6, 0, len / 3, len / 9); g.lineTo(-len / 2, len / 9); g.closePath();
  g.fill();
  g.fillStyle = 'rgba(40,40,70,0.6)';
  g.fillRect(-len / 4, -len / 16, len / 3, len / 8);
  if (party) {
    g.globalCompositeOperation = 'lighter';
    for (let k = 0; k < 12; k++) {
      g.fillStyle = NEON[k % NEON.length];
      g.beginPath(); g.arc(-len / 2 + 6 + k * (len - 12) / 11, -len / 9 - 2, 2.2, 0, Math.PI * 2); g.fill();
    }
  }
  g.restore();
}

function drawRamp(g, r) {
  g.save();
  g.translate(r.x, r.y);
  if (!r.horiz) g.rotate(Math.PI / 2);
  const w = 30, h = RW - 10;
  // a two-way kicker: yellow/black chevrons
  g.fillStyle = '#ffcc33';
  g.fillRect(-w / 2, -h / 2, w, h);
  g.fillStyle = '#1c1a26';
  for (let s = -h / 2; s < h / 2; s += 12) {
    g.beginPath(); g.moveTo(-w / 2, s); g.lineTo(-w / 2 + 6, s); g.lineTo(-w / 2, s + 6); g.fill();
    g.beginPath(); g.moveTo(w / 2, s + 6); g.lineTo(w / 2 - 6, s + 6); g.lineTo(w / 2, s + 12); g.fill();
  }
  g.fillStyle = 'rgba(0,0,0,0.25)';
  g.fillRect(-2, -h / 2, 4, h);
  g.strokeStyle = '#fff3c0';
  g.lineWidth = 2;
  g.strokeRect(-w / 2, -h / 2, w, h);
  // arrows on the approach: this way up!
  g.fillStyle = 'rgba(255,214,80,0.55)';
  for (const dir of [-1, 1]) {
    for (let k = 0; k < 2; k++) {
      const x = dir * (w / 2 + 12 + k * 14);
      g.beginPath();
      g.moveTo(x + dir * 6, -12); g.lineTo(x, 0); g.lineTo(x + dir * 6, 12);
      g.lineTo(x + dir * 10, 12); g.lineTo(x + dir * 4, 0); g.lineTo(x + dir * 10, -12);
      g.closePath();
      g.fill();
    }
  }
  g.restore();
}

export function shadeHex(hex, f) {
  const n = parseInt(hex.slice(1), 16);
  const ch = s => Math.max(0, Math.min(255, Math.round(f < 0 ? s * (1 + f) : s + (255 - s) * f)));
  return `rgb(${ch(n >> 16)},${ch((n >> 8) & 255)},${ch(n & 255)})`;
}
