// The Gilded Ladder: everything that gets drawn. The stage is a virtual 1920×1080
// room scaled to fit the window; the wall and the silk curtains run to the edges.

export const VW = 1920, VH = 1080;
export const SERIF = '"Didot", "Bodoni 72", "Playfair Display", "Cormorant Garamond", "Palatino Linotype", Palatino, "Book Antiqua", P052, Georgia, "Noto Serif", "DejaVu Serif", serif';
export const SCRIPT = '"Snell Roundhand", "Apple Chancery", Z003, "URW Chancery L", ' + SERIF;
export const TIERS = 8;

export const LAY = {
  frame: { x: 748, y: 58, w: 1060, h: 934 },
  inner: { x: 780, y: 90, w: 996, h: 870 },
  rail: i => 930 - i * 97,
  railX0: 790, railX1: 1768,
  plaque: { x: 796, w: 164, h: 36 },
  guestX: 1012,
  slotX0: 1072, slotX1: 1752,
  throne: { x: 1278, y: 250, half: 80 },
  oval: { x: 415, y: 300, rx: 132, ry: 158 },
  cartouche: { x: 415, y: 60, w: 470, h: 86 },
  candles: [205, 625],
};

// ---- colour helpers ------------------------------------------------------------------
export function rgb(c) {
  const h = String(c).replace('#', '');
  const n = parseInt(h.length === 3 ? h.split('').map(x => x + x).join('') : h.slice(0, 6), 16);
  return Number.isFinite(n) ? [(n >> 16) & 255, (n >> 8) & 255, n & 255] : [200, 160, 180];
}
export function mix(a, b, t) {
  const A = rgb(a), B = rgb(b);
  return `rgb(${Math.round(A[0] + (B[0] - A[0]) * t)},${Math.round(A[1] + (B[1] - A[1]) * t)},${Math.round(A[2] + (B[2] - A[2]) * t)})`;
}
export function rgba(c, a) { const [r, g, b] = rgb(c); return `rgba(${r},${g},${b},${a})`; }
export function lum(c) { const [r, g, b] = rgb(c); return (0.299 * r + 0.587 * g + 0.114 * b) / 255; }
export function mulberry(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6D2B79F5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function gilt(ctx, x0, y0, x1, y1) {
  const g = ctx.createLinearGradient(x0, y0, x1, y1);
  [[0, '#6e4a10'], [0.14, '#c99a3a'], [0.28, '#ffefb0'], [0.42, '#d7a843'], [0.58, '#8f6418'], [0.72, '#e9c66d'], [0.86, '#fff3c4'], [1, '#9a6c1c']]
    .forEach(([o, c]) => g.addColorStop(o, c));
  return g;
}
const circle = (ctx, x, y, r) => { ctx.beginPath(); ctx.arc(x, y, r, 0, Math.PI * 2); };
const ell = (ctx, x, y, rx, ry, rot = 0) => { ctx.beginPath(); ctx.ellipse(x, y, Math.max(0.01, rx), Math.max(0.01, ry), rot, 0, Math.PI * 2); };

// ---- ornaments --------------------------------------------------------------------------
export function shell(ctx, cx, cy, r, ang) {
  ctx.save();
  ctx.translate(cx, cy);
  ctx.rotate(ang);
  const n = 7;
  for (let i = 0; i < n; i++) {
    const a = -Math.PI + (i + 0.5) / n * Math.PI;
    ell(ctx, Math.cos(a) * r * 0.55, Math.sin(a) * r * 0.55, r * 0.52, r * 0.2, a);
    ctx.fillStyle = gilt(ctx, -r, -r, r, r * 0.3);
    ctx.fill();
    ctx.strokeStyle = 'rgba(80,50,8,.75)';
    ctx.lineWidth = Math.max(0.8, r * 0.05);
    ctx.stroke();
  }
  circle(ctx, 0, 0, r * 0.22);
  ctx.fillStyle = '#b8862c';
  ctx.fill();
  ctx.stroke();
  ctx.restore();
}

export function scroll(ctx, x, y, r, dir = 1, ang = 0) {
  ctx.save();
  ctx.translate(x, y);
  ctx.rotate(ang);
  ctx.scale(dir, 1);
  ctx.beginPath();
  for (let i = 0; i <= 36; i++) {
    const t = i / 36 * Math.PI * 2.1;
    const rr = r * (1 - t / (Math.PI * 2.5));
    const px = Math.cos(t) * rr, py = Math.sin(t) * rr;
    if (i) ctx.lineTo(px, py); else ctx.moveTo(px, py);
  }
  ctx.lineCap = 'round';
  ctx.lineWidth = r * 0.34;
  ctx.strokeStyle = '#7a5414';
  ctx.stroke();
  ctx.lineWidth = r * 0.22;
  ctx.strokeStyle = '#e0b65a';
  ctx.stroke();
  ctx.lineWidth = r * 0.07;
  ctx.strokeStyle = 'rgba(255,246,205,.9)';
  ctx.stroke();
  ctx.restore();
}

export function leaf(ctx, x, y, len, ang, wid = 0.32) {
  ctx.save();
  ctx.translate(x, y);
  ctx.rotate(ang);
  ctx.beginPath();
  ctx.moveTo(0, 0);
  ctx.bezierCurveTo(len * 0.3, -len * wid, len * 0.75, -len * wid * 0.8, len, 0);
  ctx.bezierCurveTo(len * 0.75, len * wid * 0.5, len * 0.3, len * wid * 0.6, 0, 0);
  ctx.fillStyle = gilt(ctx, 0, -len * 0.3, len, len * 0.3);
  ctx.fill();
  ctx.strokeStyle = 'rgba(90,60,10,.7)';
  ctx.lineWidth = Math.max(0.6, len * 0.03);
  ctx.stroke();
  ctx.beginPath();
  ctx.moveTo(len * 0.1, 0);
  ctx.quadraticCurveTo(len * 0.5, -len * 0.06, len * 0.92, 0);
  ctx.stroke();
  ctx.restore();
}

export function crownShape(ctx, x, y, w, gem = '#c8304a') {
  const h = w * 0.62;
  ctx.save();
  ctx.translate(x, y);
  ctx.beginPath();
  ctx.moveTo(-w / 2, 0);
  ctx.lineTo(-w / 2, -h * 0.5);
  ctx.lineTo(-w * 0.3, -h * 0.22);
  ctx.lineTo(-w * 0.15, -h * 0.85);
  ctx.lineTo(0, -h * 0.3);
  ctx.lineTo(w * 0.15, -h * 0.85);
  ctx.lineTo(w * 0.3, -h * 0.22);
  ctx.lineTo(w / 2, -h * 0.5);
  ctx.lineTo(w / 2, 0);
  ctx.closePath();
  ctx.fillStyle = gilt(ctx, -w / 2, -h, w / 2, 0);
  ctx.fill();
  ctx.strokeStyle = '#6e4a10';
  ctx.lineWidth = Math.max(0.6, w * 0.04);
  ctx.stroke();
  for (const px of [-0.5, -0.15, 0.15, 0.5]) {
    circle(ctx, px * w, px === -0.5 || px === 0.5 ? -h * 0.5 : -h * 0.85, w * 0.06);
    ctx.fillStyle = '#fff8e6';
    ctx.fill();
  }
  ell(ctx, 0, -h * 0.13, w * 0.09, w * 0.07);
  ctx.fillStyle = gem;
  ctx.fill();
  ctx.restore();
}

function rosette(ctx, x, y, r) {
  for (let i = 0; i < 6; i++) {
    const a = i / 6 * Math.PI * 2;
    circle(ctx, x + Math.cos(a) * r * 0.6, y + Math.sin(a) * r * 0.6, r * 0.45);
    ctx.fillStyle = '#e9c46a';
    ctx.fill();
  }
  circle(ctx, x, y, r * 0.45);
  ctx.fillStyle = '#8a5f16';
  ctx.fill();
}

function cartouchePath(ctx, x, y, w, h, r) {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.lineTo(x + w - r, y);
  ctx.arc(x + w, y, r, Math.PI, Math.PI / 2, true);
  ctx.lineTo(x + w, y + h - r);
  ctx.arc(x + w, y + h, r, Math.PI * 1.5, Math.PI, true);
  ctx.lineTo(x + r, y + h);
  ctx.arc(x, y + h, r, 0, Math.PI * 1.5, true);
  ctx.lineTo(x, y + r);
  ctx.arc(x, y, r, Math.PI / 2, 0, true);
  ctx.closePath();
}

function beadsRect(ctx, x, y, w, h, gap, r) {
  const pts = [];
  for (let s = 0; s < w; s += gap) pts.push([x + s, y], [x + s, y + h]);
  for (let s = gap; s < h; s += gap) pts.push([x, y + s], [x + w, y + s]);
  for (const [px, py] of pts) {
    circle(ctx, px, py, r);
    ctx.fillStyle = '#c89a3c';
    ctx.fill();
    circle(ctx, px - r * 0.3, py - r * 0.3, r * 0.45);
    ctx.fillStyle = '#fff2c2';
    ctx.fill();
  }
}

function ornateRectFrame(ctx, x, y, w, h, t) {
  const ring = () => { ctx.beginPath(); ctx.rect(x, y, w, h); ctx.rect(x + t, y + t, w - 2 * t, h - 2 * t); };
  ctx.save();
  ctx.shadowColor = 'rgba(8,3,0,.75)';
  ctx.shadowBlur = 40;
  ctx.shadowOffsetY = 16;
  ring();
  ctx.fillStyle = '#5a3c10';
  ctx.fill('evenodd');
  ctx.restore();
  ring();
  ctx.fillStyle = gilt(ctx, x, y, x + w * 0.3, y + h);
  ctx.fill('evenodd');
  const lines = [[1, 'rgba(55,32,4,.95)', 2], [5, 'rgba(255,240,190,.85)', 1.5], [t * 0.42, 'rgba(90,60,10,.75)', 2.5],
    [t * 0.42 + 3, 'rgba(255,236,170,.75)', 1.2], [t - 5, 'rgba(255,245,200,.9)', 1.5], [t - 1, 'rgba(50,30,5,.95)', 2]];
  for (const [i, c, lw] of lines) {
    ctx.strokeStyle = c;
    ctx.lineWidth = lw;
    ctx.strokeRect(x + i, y + i, w - 2 * i, h - 2 * i);
  }
  beadsRect(ctx, x + t * 0.72, y + t * 0.72, w - t * 1.44, h - t * 1.44, 13, 2.6);
  // corners: a shell with scrolls and acanthus along both edges
  const corners = [[x, y, 1, 1], [x + w, y, -1, 1], [x, y + h, 1, -1], [x + w, y + h, -1, -1]];
  for (const [cx, cy, sx, sy] of corners) {
    const ang = Math.atan2(-sy, -sx) + Math.PI / 2;
    leaf(ctx, cx + sx * 20, cy + sy * 10, 62, sx > 0 ? (sy > 0 ? 0.08 : -0.08) : (sy > 0 ? Math.PI - 0.08 : Math.PI + 0.08), 0.28);
    leaf(ctx, cx + sx * 10, cy + sy * 20, 62, sy > 0 ? (sx > 0 ? Math.PI / 2 - 0.08 : Math.PI / 2 + 0.08) : (sx > 0 ? -Math.PI / 2 + 0.08 : -Math.PI / 2 - 0.08), 0.28);
    scroll(ctx, cx + sx * 46, cy + sy * 14, 11, sx, 0);
    scroll(ctx, cx + sx * 14, cy + sy * 46, 11, sy, Math.PI / 2);
    shell(ctx, cx + sx * 8, cy + sy * 8, 30, ang);
  }
  // middles of the sides
  for (const [mx, my, a] of [[x, y + h / 2, -Math.PI / 2], [x + w, y + h / 2, Math.PI / 2], [x + w / 2, y + h, Math.PI]]) {
    leaf(ctx, mx, my, 40, a - Math.PI / 2 - 0.5, 0.3);
    leaf(ctx, mx, my, 40, a - Math.PI / 2 + Math.PI + 0.5, 0.3);
    shell(ctx, mx, my, 22, a);
  }
}

// ---- the wall: walnut boiserie with gilded beading --------------------------------
function woodPanel(ctx, x, y, w, h, r) {
  if (w < 20 || h < 20) return;
  const g = ctx.createLinearGradient(x, y, x + w, y + h);
  g.addColorStop(0, '#4f2e17');
  g.addColorStop(0.5, '#62391c');
  g.addColorStop(1, '#45270f');
  ctx.fillStyle = g;
  ctx.beginPath();
  ctx.roundRect(x, y, w, h, 16);
  ctx.fill();
  ctx.save();
  ctx.clip();
  // grain
  for (let i = 0; i < w / 5; i++) {
    const gx = x + r() * w;
    ctx.beginPath();
    ctx.moveTo(gx, y);
    for (let s = 0; s <= h; s += 40) ctx.lineTo(gx + Math.sin(s * 0.01 + i) * 6 + (r() - 0.5) * 3, y + s);
    ctx.strokeStyle = r() < 0.5 ? `rgba(25,12,4,${0.08 + r() * 0.1})` : `rgba(140,90,45,${0.05 + r() * 0.08})`;
    ctx.lineWidth = 0.6 + r() * 1.8;
    ctx.stroke();
  }
  ctx.restore();
  // bevel
  ctx.lineWidth = 3;
  ctx.strokeStyle = 'rgba(20,8,2,.6)';
  ctx.beginPath();
  ctx.roundRect(x + 1.5, y + 1.5, w - 3, h - 3, 15);
  ctx.stroke();
  // gold beading, with rococo notched corners
  ctx.strokeStyle = 'rgba(214,174,86,.75)';
  ctx.lineWidth = 2;
  cartouchePath(ctx, x + 12, y + 12, w - 24, h - 24, 14);
  ctx.stroke();
  ctx.strokeStyle = 'rgba(255,230,160,.25)';
  ctx.lineWidth = 1;
  cartouchePath(ctx, x + 16, y + 16, w - 32, h - 32, 12);
  ctx.stroke();
}

function drawWall(ctx, vx0, vy0, vx1, vy1, r) {
  const g = ctx.createLinearGradient(0, vy0, 0, vy1);
  g.addColorStop(0, '#22110a');
  g.addColorStop(0.45, '#3a2112');
  g.addColorStop(1, '#25140a');
  ctx.fillStyle = g;
  ctx.fillRect(vx0, vy0, vx1 - vx0, vy1 - vy0);
  const dado = 724, floor = 1004;
  // panels: the big one behind the herald's column, then a steady rhythm outwards
  const cols = [[96, 734]];
  for (let x = 96 - 330; x > vx0 - 330; x -= 330) cols.push([x, x + 290]);
  for (let x = 1830; x < vx1; x += 330) cols.push([x, x + 290]);
  for (const [a, b] of cols) {
    woodPanel(ctx, a, Math.max(vy0, 0) + 8, b - a, dado - Math.max(vy0, 0) - 22, r);
    woodPanel(ctx, a, dado + 20, b - a, floor - dado - 34, r);
  }
  // dado rail
  const dg = ctx.createLinearGradient(0, dado - 6, 0, dado + 14);
  dg.addColorStop(0, '#2a160a');
  dg.addColorStop(0.3, '#7b4c25');
  dg.addColorStop(0.6, '#4b2b14');
  dg.addColorStop(1, '#1e0e05');
  ctx.fillStyle = dg;
  ctx.fillRect(vx0, dado - 6, vx1 - vx0, 20);
  ctx.fillStyle = 'rgba(220,180,90,.7)';
  ctx.fillRect(vx0, dado - 2, vx1 - vx0, 2);
  // parquet de Versailles
  ctx.fillStyle = '#5b3517';
  ctx.fillRect(vx0, floor, vx1 - vx0, vy1 - floor);
  ctx.save();
  ctx.beginPath();
  ctx.rect(vx0, floor, vx1 - vx0, vy1 - floor);
  ctx.clip();
  ctx.strokeStyle = 'rgba(230,170,100,.18)';
  ctx.lineWidth = 2;
  for (let x = vx0 - 200; x < vx1 + 200; x += 46) {
    ctx.beginPath();
    ctx.moveTo(x, floor);
    ctx.lineTo(x + 120, vy1 + 40);
    ctx.moveTo(x + 120, floor);
    ctx.lineTo(x, vy1 + 40);
    ctx.stroke();
  }
  ctx.restore();
  ctx.fillStyle = '#2a1408';
  ctx.fillRect(vx0, floor - 4, vx1 - vx0, 6);
}

// ---- the great painting: the court climbing through the clouds to the throne ------
function cloud(ctx, cx, cy, s, tint = '#ffffff', alpha = 0.85) {
  const puffs = [[-1, 0.12, 0.5], [-0.62, -0.18, 0.6], [-0.2, -0.36, 0.66], [0.25, -0.4, 0.66], [0.7, -0.2, 0.58], [1.05, 0.1, 0.46],
    [0.55, 0.15, 0.55], [0, 0.18, 0.6], [-0.5, 0.18, 0.55]];
  for (const [px, py, pr] of puffs) {
    const x = cx + px * s, y = cy + py * s, r = pr * s * 1.15;
    const g = ctx.createRadialGradient(x, y, 0, x, y, r);
    g.addColorStop(0, rgba('#ffffff', alpha * 0.55));
    g.addColorStop(0.55, rgba(tint, alpha * 0.4));
    g.addColorStop(1, rgba(tint, 0));
    ctx.fillStyle = g;
    circle(ctx, x, y, r);
    ctx.fill();
  }
}

function tree(ctx, x, y, h, r) {
  ctx.strokeStyle = '#8b7356';
  ctx.lineWidth = h * 0.04;
  ctx.beginPath();
  ctx.moveTo(x, y);
  ctx.quadraticCurveTo(x - h * 0.05, y - h * 0.5, x + h * 0.03, y - h * 0.75);
  ctx.stroke();
  const greens = ['#9fbf8c', '#b5cf9c', '#8db07d', '#c7dcae'];
  for (let i = 0; i < 16; i++) {
    const a = r() * Math.PI * 2, d = r() * h * 0.28;
    const px = x + Math.cos(a) * d * 1.1, py = y - h * 0.72 + Math.sin(a) * d;
    circle(ctx, px, py, h * (0.1 + r() * 0.08));
    ctx.fillStyle = rgba(greens[i % greens.length], 0.85);
    ctx.fill();
  }
}

function drawTableau(ctx, r, titles) {
  const { x, y, w, h } = LAY.inner;
  ctx.save();
  ctx.beginPath();
  ctx.rect(x, y, w, h);
  ctx.clip();
  const g = ctx.createLinearGradient(0, y, 0, y + h);
  g.addColorStop(0, '#fde7a2');
  g.addColorStop(0.13, '#f9e0b6');
  g.addColorStop(0.3, '#f2dbd3');
  g.addColorStop(0.47, '#d8e5f0');
  g.addColorStop(0.72, '#d2e4ec');
  g.addColorStop(0.86, '#dcead6');
  g.addColorStop(1, '#bcd8a4');
  ctx.fillStyle = g;
  ctx.fillRect(x, y, w, h);
  // rays of glory from the throne
  const cx = LAY.throne.x, cy = 170;
  for (let i = 0; i < 40; i++) {
    const a0 = i / 40 * Math.PI * 2, a1 = a0 + Math.PI / 40;
    const rg = ctx.createRadialGradient(cx, cy, 20, cx, cy, 760);
    rg.addColorStop(0, 'rgba(255,248,214,.6)');
    rg.addColorStop(1, 'rgba(255,248,214,0)');
    ctx.fillStyle = rg;
    ctx.beginPath();
    ctx.moveTo(cx, cy);
    ctx.arc(cx, cy, 1100, a0, a1);
    ctx.closePath();
    ctx.fill();
  }
  const glow = ctx.createRadialGradient(cx, cy, 10, cx, cy, 300);
  glow.addColorStop(0, 'rgba(255,250,225,.9)');
  glow.addColorStop(1, 'rgba(255,240,200,0)');
  ctx.fillStyle = glow;
  ctx.fillRect(cx - 300, cy - 300, 600, 600);
  // distant hills, parterres, topiary and flowers at the foot
  ctx.fillStyle = 'rgba(170,196,190,.55)';
  ctx.beginPath();
  ctx.moveTo(x, 830);
  for (let px = x; px <= x + w; px += 40) ctx.lineTo(px, 812 + Math.sin(px * 0.009) * 14 + Math.sin(px * 0.023) * 6);
  ctx.lineTo(x + w, y + h);
  ctx.lineTo(x, y + h);
  ctx.fill();
  ctx.fillStyle = 'rgba(160,196,140,.75)';
  ctx.beginPath();
  ctx.moveTo(x, 862);
  for (let px = x; px <= x + w; px += 30) ctx.lineTo(px, 852 + Math.sin(px * 0.05) * 3);
  ctx.lineTo(x + w, y + h);
  ctx.lineTo(x, y + h);
  ctx.fill();
  for (let px = x + 50; px < x + w; px += 115) {
    ctx.fillStyle = 'rgba(118,160,110,.8)';
    ctx.beginPath();
    ctx.moveTo(px - 13, 868);
    ctx.quadraticCurveTo(px - 6, 830, px, 812);
    ctx.quadraticCurveTo(px + 6, 830, px + 13, 868);
    ctx.fill();
    ctx.fillStyle = 'rgba(190,220,170,.6)';
    ell(ctx, px - 3, 838, 3, 14, 0.15);
    ctx.fill();
  }
  // a fountain playing in the distance
  ctx.strokeStyle = 'rgba(255,255,255,.75)';
  ctx.lineWidth = 2;
  for (let k = -3; k <= 3; k++) {
    ctx.beginPath();
    ctx.moveTo(1420, 858);
    ctx.quadraticCurveTo(1420 + k * 9, 790, 1420 + k * 18, 850);
    ctx.stroke();
  }
  ell(ctx, 1420, 862, 34, 6);
  ctx.fillStyle = 'rgba(200,225,235,.9)';
  ctx.fill();
  const flowers = ['#f4a9bd', '#fbe1ea', '#c9b6ea', '#ffd9a8', '#ffffff', '#f7c3cf'];
  for (let i = 0; i < 240; i++) {
    const fx = x + r() * w, fy = 880 + r() * 80;
    circle(ctx, fx, fy, 1.6 + r() * 2.6);
    ctx.fillStyle = rgba(flowers[i % flowers.length], 0.8);
    ctx.fill();
  }
  tree(ctx, 1730, 860, 300, r);
  tree(ctx, 1675, 870, 210, r);
  tree(ctx, 990, 870, 190, r);
  // clouds: golden ones about the throne, white ones drifting below
  cloud(ctx, 1080, 168, 52, '#f6dc9c', 0.8);
  cloud(ctx, 1480, 160, 58, '#f6dc9c', 0.8);
  cloud(ctx, 900, 120, 40, '#f8e2b0', 0.7);
  cloud(ctx, 1680, 128, 44, '#f8e2b0', 0.7);
  cloud(ctx, 1690, 430, 46, '#e3eef8', 0.75);
  cloud(ctx, 1130, 520, 38, '#e8f1f8', 0.55);
  cloud(ctx, 1560, 640, 40, '#e8f1f8', 0.6);
  cloud(ctx, 880, 700, 36, '#eef4f8', 0.6);
  // a soft varnish, so the courtiers read clearly over the painting
  ctx.fillStyle = 'rgba(255,251,242,.16)';
  ctx.fillRect(x, y, w, h);
  ctx.restore();

  for (let i = 0; i < TIERS; i++) rail(ctx, i);
  throne(ctx);
  for (let i = 0; i < TIERS; i++) plaque(ctx, i, titles[i]);
  const F = LAY.frame;
  ornateRectFrame(ctx, F.x, F.y, F.w, F.h, 32);
  crest(ctx, LAY.throne.x, F.y + 4);
}

function rail(ctx, i) {
  const y = LAY.rail(i), x0 = LAY.railX0, x1 = LAY.railX1;
  const th = 6 + i * 0.5;
  // the ledge they stand on
  ctx.fillStyle = 'rgba(255,250,235,.35)';
  ctx.fillRect(x0, y - 7, x1 - x0, 6);
  ctx.fillStyle = 'rgba(70,40,10,.2)';
  ctx.fillRect(x0, y + th - 1, x1 - x0, 7);
  const g = ctx.createLinearGradient(0, y - 2, 0, y + th);
  g.addColorStop(0, '#fff3c0');
  g.addColorStop(0.35, '#e2b75a');
  g.addColorStop(0.7, '#a57a26');
  g.addColorStop(1, '#6e4c12');
  ctx.fillStyle = g;
  ctx.fillRect(x0, y - 2, x1 - x0, th);
  if (i >= 3) {
    const step = 170 - i * 8;
    for (let x = x0 + 230; x < x1 - 10; x += step) rosette(ctx, x, y + th / 2 - 1, 2.6 + i * 0.3);
  }
}

function plaque(ctx, i, text) {
  const { x, w, h } = LAY.plaque;
  const y = LAY.rail(i) - h - 4;
  ctx.save();
  ctx.shadowColor = 'rgba(60,30,5,.35)';
  ctx.shadowBlur = 6;
  ctx.shadowOffsetY = 2;
  cartouchePath(ctx, x, y, w, h, 9);
  if (i === TIERS - 1) ctx.fillStyle = gilt(ctx, x, y, x + w * 0.4, y + h);
  else {
    const g = ctx.createLinearGradient(0, y, 0, y + h);
    g.addColorStop(0, '#fffaf0');
    g.addColorStop(1, '#ecdcb8');
    ctx.fillStyle = g;
  }
  ctx.fill();
  ctx.restore();
  cartouchePath(ctx, x, y, w, h, 9);
  ctx.strokeStyle = gilt(ctx, x, y, x + w, y + h);
  ctx.lineWidth = 3;
  ctx.stroke();
  cartouchePath(ctx, x + 4, y + 4, w - 8, h - 8, 6);
  ctx.strokeStyle = 'rgba(110,70,20,.45)';
  ctx.lineWidth = 1;
  ctx.stroke();
  ctx.fillStyle = i === TIERS - 1 ? '#3a1d05' : '#4a2a10';
  ctx.font = `italic 600 ${i === TIERS - 1 ? 19 : 21}px ${SERIF}`;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(text, x + w / 2, y + h / 2 + 1, w - 18);
  if (i === TIERS - 1) crownShape(ctx, x + w / 2, y - 1, 26);
}

function throne(ctx) {
  const { x, y } = LAY.throne;
  // canopy: a gilded corona with blue velvet drapes held back
  const top = 96;
  for (const s of [-1, 1]) {
    ctx.beginPath();
    ctx.moveTo(x + s * 34, top + 18);
    ctx.bezierCurveTo(x + s * 120, top + 40, x + s * 70, y - 120, x + s * 112, y - 4);
    ctx.lineTo(x + s * 88, y - 4);
    ctx.bezierCurveTo(x + s * 58, y - 110, x + s * 64, top + 60, x + s * 20, top + 22);
    ctx.closePath();
    const g = ctx.createLinearGradient(x + s * 20, 0, x + s * 120, 0);
    g.addColorStop(0, '#1d2f63');
    g.addColorStop(0.5, '#3f5fae');
    g.addColorStop(1, '#16244d');
    ctx.fillStyle = g;
    ctx.fill();
    ctx.strokeStyle = '#d9b04f';
    ctx.lineWidth = 2;
    ctx.stroke();
    for (let k = 0; k < 6; k++) {
      circle(ctx, x + s * (52 + k * 7), top + 50 + k * 22, 2);
      ctx.fillStyle = '#e8c66a';
      ctx.fill();
    }
  }
  ell(ctx, x, top + 18, 40, 12);
  ctx.fillStyle = gilt(ctx, x - 40, top, x + 40, top + 30);
  ctx.fill();
  crownShape(ctx, x, top + 10, 46, '#2f6fd0');
  // the throne itself
  ctx.beginPath();
  ctx.moveTo(x - 44, y - 34);
  ctx.lineTo(x - 44, y - 92);
  ctx.bezierCurveTo(x - 44, y - 130, x + 44, y - 130, x + 44, y - 92);
  ctx.lineTo(x + 44, y - 34);
  ctx.closePath();
  const vg = ctx.createRadialGradient(x, y - 90, 5, x, y - 80, 60);
  vg.addColorStop(0, '#c23a4c');
  vg.addColorStop(1, '#6e1424');
  ctx.fillStyle = vg;
  ctx.fill();
  ctx.lineWidth = 7;
  ctx.strokeStyle = gilt(ctx, x - 44, y - 130, x + 44, y - 34);
  ctx.stroke();
  for (let k = 0; k < 3; k++) {
    for (let j = -1; j <= 1; j++) {
      const fx = x + j * 22, fy = y - 96 + k * 22;
      ctx.fillStyle = 'rgba(240,200,100,.8)';
      ctx.font = `14px ${SERIF}`;
      ctx.textAlign = 'center';
      ctx.fillText('⚜', fx, fy);
    }
  }
  shell(ctx, x, y - 126, 16, 0);
  // seat and arms
  ctx.fillStyle = gilt(ctx, x - 56, y - 40, x + 56, y - 24);
  ctx.beginPath();
  ctx.roundRect(x - 56, y - 40, 112, 14, 5);
  ctx.fill();
  ctx.fillStyle = '#9e2233';
  ctx.beginPath();
  ctx.roundRect(x - 46, y - 48, 92, 10, 5);
  ctx.fill();
  for (const s of [-1, 1]) {
    scroll(ctx, x + s * 58, y - 50, 9, s, 0);
    // cabriole legs
    ctx.beginPath();
    ctx.moveTo(x + s * 48, y - 26);
    ctx.bezierCurveTo(x + s * 60, y - 16, x + s * 40, y - 8, x + s * 52, y - 2);
    ctx.lineWidth = 6;
    ctx.strokeStyle = '#c99a3a';
    ctx.lineCap = 'round';
    ctx.stroke();
  }
}

function crest(ctx, x, y) {
  leaf(ctx, x - 24, y + 4, 70, Math.PI + 0.35, 0.3);
  leaf(ctx, x + 24, y + 4, 70, -0.35, 0.3);
  scroll(ctx, x - 60, y + 10, 12, -1, 0);
  scroll(ctx, x + 60, y + 10, 12, 1, 0);
  shell(ctx, x, y + 14, 40, 0);
  crownShape(ctx, x, y - 26, 58, '#2f6fd0');
}

// ---- the herald's column on the left ---------------------------------------------------
function ovalFrame(ctx) {
  const { x, y, rx, ry } = LAY.oval;
  const t = 22;
  ctx.save();
  ctx.shadowColor = 'rgba(5,2,0,.7)';
  ctx.shadowBlur = 30;
  ctx.shadowOffsetY = 12;
  ctx.beginPath();
  ctx.ellipse(x, y, rx + t, ry + t, 0, 0, Math.PI * 2);
  ctx.ellipse(x, y, rx, ry, 0, 0, Math.PI * 2);
  ctx.fillStyle = '#5a3c10';
  ctx.fill('evenodd');
  ctx.restore();
  ctx.beginPath();
  ctx.ellipse(x, y, rx + t, ry + t, 0, 0, Math.PI * 2);
  ctx.ellipse(x, y, rx, ry, 0, 0, Math.PI * 2);
  ctx.fillStyle = gilt(ctx, x - rx, y - ry, x + rx * 0.6, y + ry);
  ctx.fill('evenodd');
  for (const [d, c, lw] of [[t, 'rgba(50,30,5,.9)', 2], [t - 4, 'rgba(255,245,200,.85)', 1.5], [t * 0.5, 'rgba(90,60,10,.7)', 2], [1, 'rgba(50,30,5,.9)', 2]]) {
    ctx.beginPath();
    ctx.ellipse(x, y, rx + d, ry + d, 0, 0, Math.PI * 2);
    ctx.strokeStyle = c;
    ctx.lineWidth = lw;
    ctx.stroke();
  }
  for (let i = 0; i < 64; i++) {
    const a = i / 64 * Math.PI * 2;
    const bx = x + Math.cos(a) * (rx + t * 0.72), by = y + Math.sin(a) * (ry + t * 0.72);
    circle(ctx, bx, by, 2.6);
    ctx.fillStyle = '#c89a3c';
    ctx.fill();
    circle(ctx, bx - 0.8, by - 0.8, 1.1);
    ctx.fillStyle = '#fff2c2';
    ctx.fill();
  }
  // laurel garlands climbing the lower sides
  for (const s of [-1, 1]) {
    for (let i = 0; i < 9; i++) {
      const a = Math.PI / 2 + s * (0.25 + i * 0.13);
      const lx = x + Math.cos(a) * (rx + t + 4), ly = y + Math.sin(a) * (ry + t + 4);
      leaf(ctx, lx, ly, 22, a + s * 1.9, 0.35);
      leaf(ctx, lx, ly, 18, a - s * 0.2 + Math.PI, 0.35);
    }
  }
  shell(ctx, x, y + ry + t + 2, 22, Math.PI);
  // a rose silk bow on top
  const by = y - ry - t + 2;
  for (const s of [-1, 1]) {
    ctx.beginPath();
    ctx.moveTo(x, by);
    ctx.bezierCurveTo(x + s * 30, by - 34, x + s * 64, by - 10, x + s * 44, by + 8);
    ctx.bezierCurveTo(x + s * 30, by + 18, x + s * 12, by + 6, x, by);
    const bg = ctx.createLinearGradient(x, by - 30, x + s * 60, by + 10);
    bg.addColorStop(0, '#f6bfd0');
    bg.addColorStop(0.5, '#d96f8f');
    bg.addColorStop(1, '#9c3858');
    ctx.fillStyle = bg;
    ctx.fill();
    ctx.strokeStyle = 'rgba(100,30,50,.5)';
    ctx.lineWidth = 1.2;
    ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(x, by + 4);
    ctx.bezierCurveTo(x + s * 14, by + 30, x + s * 26, by + 52, x + s * 40, by + 66);
    ctx.lineTo(x + s * 30, by + 70);
    ctx.bezierCurveTo(x + s * 18, by + 52, x + s * 8, by + 30, x - s * 2, by + 6);
    ctx.fillStyle = '#c4587a';
    ctx.fill();
  }
  ell(ctx, x, by + 2, 9, 8);
  ctx.fillStyle = '#b84a6c';
  ctx.fill();
}

function candelabrum(ctx, x) {
  const base = 380, top = 258;
  ctx.lineCap = 'round';
  ctx.strokeStyle = gilt(ctx, x - 40, top, x + 40, base);
  ctx.lineWidth = 6;
  ctx.beginPath();
  ctx.moveTo(x, base);
  ctx.lineTo(x, top);
  ctx.stroke();
  for (const s of [-1, 1]) {
    ctx.beginPath();
    ctx.moveTo(x, 330);
    ctx.bezierCurveTo(x + s * 18, 352, x + s * 44, 340, x + s * 44, 300);
    ctx.lineWidth = 5;
    ctx.stroke();
  }
  // wall plate
  ell(ctx, x, base + 6, 18, 26);
  ctx.fillStyle = gilt(ctx, x - 18, base - 20, x + 18, base + 32);
  ctx.fill();
  shell(ctx, x, base + 24, 12, Math.PI);
  for (const cx of [x - 44, x, x + 44]) {
    const cy = cx === x ? top : 300;
    ell(ctx, cx, cy + 2, 12, 4);
    ctx.fillStyle = '#d9ae52';
    ctx.fill();
    const cg = ctx.createLinearGradient(cx - 5, 0, cx + 5, 0);
    cg.addColorStop(0, '#e8dcc0');
    cg.addColorStop(0.5, '#fffaf0');
    cg.addColorStop(1, '#d6c7a6');
    ctx.fillStyle = cg;
    ctx.fillRect(cx - 5, cy - 40, 10, 40);
  }
}
export function candleTips() {
  const out = [];
  for (const x of LAY.candles) out.push([x - 44, 300 - 40], [x, 258 - 40], [x + 44, 300 - 40]);
  return out;
}

function titleCartouche(ctx, title) {
  const { x, y, w, h } = LAY.cartouche;
  const x0 = x - w / 2, y0 = y - h / 2;
  ctx.save();
  ctx.shadowColor = 'rgba(0,0,0,.6)';
  ctx.shadowBlur = 16;
  ctx.shadowOffsetY = 6;
  cartouchePath(ctx, x0, y0, w, h, 16);
  const g = ctx.createLinearGradient(0, y0, 0, y0 + h);
  g.addColorStop(0, '#2c140a');
  g.addColorStop(1, '#1a0b04');
  ctx.fillStyle = g;
  ctx.fill();
  ctx.restore();
  cartouchePath(ctx, x0, y0, w, h, 16);
  ctx.strokeStyle = gilt(ctx, x0, y0, x0 + w, y0 + h);
  ctx.lineWidth = 5;
  ctx.stroke();
  cartouchePath(ctx, x0 + 7, y0 + 7, w - 14, h - 14, 11);
  ctx.strokeStyle = 'rgba(230,190,100,.5)';
  ctx.lineWidth = 1;
  ctx.stroke();
  scroll(ctx, x0 - 6, y, 14, -1, 0);
  scroll(ctx, x0 + w + 6, y, 14, 1, 0);
  ctx.font = `italic 700 46px ${SCRIPT}`;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillStyle = gilt(ctx, x0, y0 + 10, x0 + w * 0.5, y0 + h);
  ctx.fillText(title, x, y - 9, w - 50);
}

/** The static layer: wall, herald's column, the great painting with its rails and frame. */
export function buildStatic(cv, W, H, dpr, S, ox, oy, titles, gameTitle) {
  cv.width = Math.max(1, Math.round(W * dpr));
  cv.height = Math.max(1, Math.round(H * dpr));
  const ctx = cv.getContext('2d');
  const r = mulberry(1771);
  ctx.setTransform(dpr * S, 0, 0, dpr * S, dpr * ox, dpr * oy);
  const vx0 = -ox / S, vy0 = -oy / S, vx1 = (W - ox) / S, vy1 = (H - oy) / S;
  drawWall(ctx, vx0 - 2, vy0 - 2, vx1 + 2, vy1 + 2, r);
  for (const x of LAY.candles) candelabrum(ctx, x);
  ovalFrame(ctx);
  titleCartouche(ctx, gameTitle);
  drawTableau(ctx, r, titles);
}

// ---- silk curtains at the window's edges (screen space) -----------------------------
export function drawCurtains(ctx, W, H, t) {
  const cw = Math.max(50, W * 0.055);
  const tieY = H * 0.6;
  const widthAt = y => {
    const wTop = cw * 1.2, wTie = cw * 0.42, wBot = cw * 1.05;
    if (y <= tieY) { const u = y / tieY; return wTie + (wTop - wTie) * Math.pow(1 - u, 1.4); }
    const u = (y - tieY) / (H - tieY);
    return wTie + (wBot - wTie) * Math.pow(u, 0.6);
  };
  const folds = 7, steps = 18;
  for (const side of [0, 1]) {
    ctx.save();
    if (side) { ctx.translate(W, 0); ctx.scale(-1, 1); }
    for (let i = 0; i < folds; i++) {
      const u0 = i / folds, u1 = (i + 1) / folds;
      ctx.beginPath();
      for (let s = 0; s <= steps; s++) {
        const y = s / steps * H;
        const sway = Math.sin(t * 0.7 + y * 0.004 + i) * cw * 0.02 * (y / H);
        const x = u0 * widthAt(y) + sway;
        if (s) ctx.lineTo(x, y); else ctx.moveTo(x, y);
      }
      for (let s = steps; s >= 0; s--) {
        const y = s / steps * H;
        const sway = Math.sin(t * 0.7 + y * 0.004 + i + 1) * cw * 0.02 * (y / H);
        ctx.lineTo(u1 * widthAt(y) + sway + 0.6, y);
      }
      ctx.closePath();
      const xa = u0 * cw * 0.9, xb = u1 * cw * 0.9 + 1;
      const g = ctx.createLinearGradient(xa, 0, xb, 0);
      const shine = 0.5 + 0.32 * Math.sin(t * 0.9 + i * 1.7);
      g.addColorStop(0, '#5e1d33');
      g.addColorStop(Math.max(0.05, shine - 0.3), '#b4506f');
      g.addColorStop(shine, '#f7c6d4');
      g.addColorStop(Math.min(0.95, shine + 0.22), '#c25f7e');
      g.addColorStop(1, '#6a2139');
      ctx.fillStyle = g;
      ctx.fill();
    }
    // inner edge trim
    ctx.beginPath();
    for (let s = 0; s <= steps; s++) {
      const y = s / steps * H;
      const x = widthAt(y) + Math.sin(t * 0.7 + y * 0.004 + folds) * cw * 0.02 * (y / H);
      if (s) ctx.lineTo(x, y); else ctx.moveTo(x, y);
    }
    ctx.strokeStyle = '#e2bb5e';
    ctx.lineWidth = Math.max(2, cw * 0.05);
    ctx.stroke();
    // tie-back: a gold cord and tassel
    const tw = widthAt(tieY);
    ctx.beginPath();
    ctx.moveTo(-2, tieY - cw * 0.08);
    ctx.quadraticCurveTo(tw * 0.6, tieY + cw * 0.12, tw + cw * 0.05, tieY);
    ctx.strokeStyle = '#d8ac45';
    ctx.lineWidth = cw * 0.09;
    ctx.stroke();
    const tx = tw + cw * 0.06, ty = tieY + Math.sin(t * 1.3 + side) * 2;
    circle(ctx, tx, ty, cw * 0.08);
    ctx.fillStyle = gilt(ctx, tx - 10, ty - 10, tx + 10, ty + 10);
    ctx.fill();
    ctx.beginPath();
    ctx.moveTo(tx - cw * 0.06, ty + cw * 0.06);
    ctx.lineTo(tx - cw * 0.11, ty + cw * 0.36);
    ctx.lineTo(tx + cw * 0.11, ty + cw * 0.36);
    ctx.lineTo(tx + cw * 0.06, ty + cw * 0.06);
    ctx.fillStyle = '#c9972f';
    ctx.fill();
    ctx.strokeStyle = 'rgba(255,240,180,.6)';
    ctx.lineWidth = 1;
    for (let k = -3; k <= 3; k++) {
      ctx.beginPath();
      ctx.moveTo(tx + k * cw * 0.012, ty + cw * 0.08);
      ctx.lineTo(tx + k * cw * 0.03, ty + cw * 0.35);
      ctx.stroke();
    }
    // pelmet: a scalloped valance with gold fringe
    const pw = cw * 1.75, ph = Math.max(40, H * 0.075);
    ctx.beginPath();
    ctx.moveTo(0, 0);
    ctx.lineTo(pw, 0);
    ctx.lineTo(pw, ph * 0.55);
    const sc = 3;
    for (let k = sc; k > 0; k--) {
      const xa = pw * k / sc, xb = pw * (k - 1) / sc;
      ctx.quadraticCurveTo((xa + xb) / 2, ph * 1.25, xb, ph * 0.55);
    }
    ctx.closePath();
    const pg = ctx.createLinearGradient(0, 0, 0, ph);
    pg.addColorStop(0, '#6a2139');
    pg.addColorStop(0.55, '#c25f7e');
    pg.addColorStop(1, '#8a2e4b');
    ctx.fillStyle = pg;
    ctx.fill();
    ctx.strokeStyle = '#e2bb5e';
    ctx.lineWidth = 3;
    ctx.stroke();
    ctx.fillStyle = gilt(ctx, 0, 0, pw, 10);
    ctx.fillRect(0, 0, pw, 7);
    for (let k = 0; k <= sc; k++) {
      const px = pw * k / sc, py = ph * 0.55 + Math.sin(t * 1.5 + k) * 1.5;
      ctx.beginPath();
      ctx.moveTo(px - 4, py);
      ctx.lineTo(px - 7, py + 18);
      ctx.lineTo(px + 7, py + 18);
      ctx.lineTo(px + 4, py);
      ctx.fillStyle = '#d8ac45';
      ctx.fill();
    }
    ctx.restore();
  }
}

// ---- candle flames (drawn every frame over the static candelabra) -------------------
let glowSprite = null;
function glow() {
  if (glowSprite) return glowSprite;
  glowSprite = document.createElement('canvas');
  glowSprite.width = glowSprite.height = 128;
  const g = glowSprite.getContext('2d');
  const rg = g.createRadialGradient(64, 64, 2, 64, 64, 64);
  rg.addColorStop(0, 'rgba(255,220,150,.9)');
  rg.addColorStop(0.25, 'rgba(255,190,100,.35)');
  rg.addColorStop(1, 'rgba(255,160,60,0)');
  g.fillStyle = rg;
  g.fillRect(0, 0, 128, 128);
  return glowSprite;
}
export function drawFlames(ctx, t, boost = 0, tint = null) {
  const tips = candleTips();
  ctx.save();
  ctx.globalCompositeOperation = 'lighter';
  tips.forEach(([x, y], i) => {
    const f = 0.8 + 0.2 * Math.sin(t * 11 + i * 2.3) * Math.sin(t * 7.3 + i);
    const r = (70 + boost * 70) * f;
    ctx.globalAlpha = 0.55 + boost * 0.3;
    ctx.drawImage(glow(), x - r, y - 6 - r, r * 2, r * 2);
  });
  ctx.restore();
  tips.forEach(([x, y], i) => {
    const f = 1 + 0.12 * Math.sin(t * 13 + i * 1.7);
    const lean = Math.sin(t * 3 + i) * 1.6;
    const hgt = (15 + boost * 10) * f;
    ctx.beginPath();
    ctx.moveTo(x, y);
    ctx.bezierCurveTo(x - 6, y - 4, x - 3 + lean, y - hgt * 0.7, x + lean, y - hgt);
    ctx.bezierCurveTo(x + 3 + lean, y - hgt * 0.7, x + 6, y - 4, x, y);
    const g = ctx.createLinearGradient(0, y, 0, y - hgt);
    g.addColorStop(0, tint ?? '#ff9a3c');
    g.addColorStop(0.4, '#ffd36b');
    g.addColorStop(1, '#fffbe8');
    ctx.fillStyle = g;
    ctx.fill();
  });
}

// ---- courtiers on the ladder -----------------------------------------------------------
export function drawFan(ctx, x, y, r, open, rot, color) {
  if (open <= 0.02) return;
  ctx.save();
  ctx.translate(x, y);
  ctx.rotate(rot);
  const spread = open * Math.PI * 0.9;
  const a0 = -Math.PI / 2 - spread / 2, a1 = -Math.PI / 2 + spread / 2;
  ctx.beginPath();
  ctx.moveTo(0, 0);
  ctx.arc(0, 0, r, a0, a1);
  ctx.closePath();
  const g = ctx.createRadialGradient(0, 0, r * 0.2, 0, 0, r);
  g.addColorStop(0, '#fffdf6');
  g.addColorStop(1, color);
  ctx.fillStyle = g;
  ctx.fill();
  ctx.strokeStyle = 'rgba(120,70,30,.7)';
  ctx.lineWidth = Math.max(0.4, r * 0.06);
  for (let i = 0; i <= 6; i++) {
    const a = a0 + (a1 - a0) * i / 6;
    ctx.beginPath();
    ctx.moveTo(0, 0);
    ctx.lineTo(Math.cos(a) * r, Math.sin(a) * r);
    ctx.stroke();
  }
  ctx.beginPath();
  ctx.arc(0, 0, r, a0, a1);
  ctx.strokeStyle = '#c9a24a';
  ctx.lineWidth = Math.max(0.6, r * 0.1);
  ctx.stroke();
  ctx.restore();
}

function ship(ctx, x, y, s) {
  ctx.save();
  ctx.translate(x, y);
  ctx.scale(s, s);
  ctx.beginPath();
  ctx.moveTo(-10, 0);
  ctx.lineTo(10, 0);
  ctx.lineTo(7, 4);
  ctx.lineTo(-8, 4);
  ctx.closePath();
  ctx.fillStyle = '#7a4a22';
  ctx.fill();
  ctx.strokeStyle = '#4a2a10';
  ctx.lineWidth = 0.8;
  for (const mx of [-5, 1, 6]) {
    ctx.beginPath();
    ctx.moveTo(mx, 0);
    ctx.lineTo(mx, -13);
    ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(mx, -12);
    ctx.quadraticCurveTo(mx + 4, -8, mx, -3);
    ctx.closePath();
    ctx.fillStyle = '#fffdf4';
    ctx.fill();
  }
  ctx.fillStyle = '#2f6fd0';
  ctx.fillRect(1, -16, 4, 2.5);
  ctx.restore();
}

/**
 * A courtier standing on a rail, feet at (x, y), facing left.
 * o: { gown, attire: 'gown'|'coat', k, t, act, p (0..1 through the gesture), wobble, crowned, plume, mask, queen, alpha }
 */
export function drawCourtier(ctx, x, y, o) {
  const k = o.k ?? 1;
  const gown = o.gown ?? '#e8a0b4';
  const light = mix(gown, '#ffffff', 0.55), dark = mix(gown, '#2a1020', 0.45);
  let dip = 0, widen = 1, lean = 0, turn = 0, fan = 0;
  const p = o.p ?? 1;
  if (o.act === 'curtsy' && p < 1) {
    const s = Math.sin(Math.PI * p);
    if (o.attire === 'coat') { lean = 0.55 * s; dip = 1.5 * s; } else { dip = 7 * s; widen = 1 + 0.16 * s; lean = 0.25 * s; }
  } else if (o.act === 'fan' && p < 1) {
    fan = Math.min(1, Math.sin(Math.PI * p) * 1.6);
  } else if (o.act === 'snub' && p < 1) {
    turn = Math.min(1, Math.sin(Math.PI * p) * 1.8);
  }
  const t = o.t ?? 0;
  ctx.save();
  ctx.globalAlpha *= o.alpha ?? 1;
  ctx.translate(x, y);
  ctx.scale(k, k);
  ell(ctx, 0, 0, 17 * widen, 3.4);
  ctx.fillStyle = 'rgba(60,30,10,.25)';
  ctx.fill();
  if (o.wobble) ctx.rotate(Math.sin(t * 30) * 0.2 * o.wobble);
  ctx.rotate(-turn * 0.08);
  const wy = -27 + dip;
  if (o.attire === 'coat') {
    ctx.fillStyle = '#f6f1e6';
    ctx.fillRect(-4, -12, 2.6, 11);
    ctx.fillRect(1.4, -12, 2.6, 11);
    ctx.fillStyle = '#1e1414';
    ell(ctx, -3.4, -1, 3, 1.4);
    ctx.fill();
    ell(ctx, 2.6, -1, 3, 1.4);
    ctx.fill();
    ctx.fillStyle = '#e8c66a';
    ctx.fillRect(-4.3, -2, 1.6, 1);
    ctx.fillRect(1.9, -2, 1.6, 1);
    ctx.fillStyle = mix(gown, '#2a1020', 0.25);
    ctx.fillRect(-4.5, -15, 9, 4);   // breeches
  }
  // upper body pivots at the waist for bows
  if (o.attire === 'coat') {
    ctx.save();
    ctx.translate(0, wy);
    ctx.rotate(-lean);
    ctx.translate(0, -wy);
    ctx.beginPath();
    ctx.moveTo(-5, wy - 9);
    ctx.lineTo(5, wy - 9);
    ctx.bezierCurveTo(7, wy, 13 * widen, -18, 12.5, -11);
    ctx.lineTo(-12.5, -11);
    ctx.bezierCurveTo(-13 * widen, -18, -7, wy, -5, wy - 9);
    ctx.closePath();
    const cg = ctx.createLinearGradient(-13, 0, 13, 0);
    cg.addColorStop(0, dark);
    cg.addColorStop(0.35, light);
    cg.addColorStop(0.6, gown);
    cg.addColorStop(1, dark);
    ctx.fillStyle = cg;
    ctx.fill();
    ctx.strokeStyle = 'rgba(60,30,20,.55)';
    ctx.lineWidth = 0.8;
    ctx.stroke();
    ctx.fillStyle = '#f7e9c4';
    ctx.beginPath();
    ctx.moveTo(-2.4, wy - 9);
    ctx.lineTo(2.4, wy - 9);
    ctx.lineTo(1.6, -13);
    ctx.lineTo(-1.6, -13);
    ctx.fill();
    ctx.fillStyle = '#c9a24a';
    for (let b = 0; b < 4; b++) { circle(ctx, 0, wy - 6 + b * 4, 0.7); ctx.fill(); }
    ctx.strokeStyle = '#e2bb5e';
    ctx.lineWidth = 0.9;
    ctx.beginPath();
    ctx.moveTo(-12.4, -11.6);
    ctx.lineTo(12.4, -11.6);
    ctx.stroke();
    drawHead(ctx, wy, o, turn, fan, light, dark, t);
    ctx.restore();
  } else {
    const hw = 17 * widen;
    ctx.beginPath();
    ctx.moveTo(-5, wy);
    ctx.bezierCurveTo(-9, wy + 6, -hw, -12, -hw, -2);
    ctx.quadraticCurveTo(0, 1.5, hw, -2);
    ctx.bezierCurveTo(hw, -12, 9, wy + 6, 5, wy);
    ctx.closePath();
    const sg = ctx.createLinearGradient(-hw, 0, hw, 0);
    sg.addColorStop(0, dark);
    sg.addColorStop(0.32, light);
    sg.addColorStop(0.62, gown);
    sg.addColorStop(1, dark);
    ctx.fillStyle = sg;
    ctx.fill();
    ctx.strokeStyle = 'rgba(60,30,20,.55)';
    ctx.lineWidth = 0.8;
    ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(0, wy + 1);
    ctx.lineTo(-hw * 0.42, -2.6);
    ctx.quadraticCurveTo(0, -0.6, hw * 0.42, -2.6);
    ctx.closePath();
    ctx.fillStyle = '#fbf3e4';
    ctx.fill();
    ctx.strokeStyle = rgba(gown, 0.7);
    ctx.lineWidth = 0.8;
    for (const fy of [-6, -10.5]) {
      ctx.beginPath();
      const half = hw * 0.42 * (1 - (fy + 2.6) / (wy - 1));
      for (let s = -1; s <= 1.001; s += 0.25) ctx.lineTo(s * half, fy + Math.sin(s * 12) * 0.6);
      ctx.stroke();
    }
    ctx.fillStyle = 'rgba(255,255,255,.9)';
    for (let s = -hw + 2; s < hw - 1; s += 3.2) { circle(ctx, s, -1.6 + Math.abs(s) * 0.04, 1.1); ctx.fill(); }
    ctx.save();
    ctx.translate(0, wy);
    ctx.rotate(-lean);
    ctx.translate(0, -wy);
    ctx.beginPath();
    ctx.moveTo(-5, wy);
    ctx.lineTo(-4.4, wy - 9);
    ctx.lineTo(4.4, wy - 9);
    ctx.lineTo(5, wy);
    ctx.closePath();
    ctx.fillStyle = mix(gown, '#3a1030', 0.25);
    ctx.fill();
    ctx.fillStyle = '#fffaf0';
    for (let b = 0; b < 3; b++) { circle(ctx, 0, wy - 2 - b * 2.6, 0.9); ctx.fill(); }
    // arms holding the skirt out in a curtsy
    if (dip > 0.5) {
      ctx.strokeStyle = '#f5dccb';
      ctx.lineWidth = 1.6;
      for (const s of [-1, 1]) {
        ctx.beginPath();
        ctx.moveTo(s * 4.2, wy - 8);
        ctx.quadraticCurveTo(s * 8, wy - 3, s * (8 + dip * 0.6), wy + 3);
        ctx.stroke();
      }
    }
    drawHead(ctx, wy, o, turn, fan, light, dark, t);
    ctx.restore();
  }
  ctx.restore();
}

function drawHead(ctx, wy, o, turn, fan, light, dark, t) {
  const ny = wy - 9;
  const gown = o.gown ?? '#e8a0b4';
  // lace at the neck
  ctx.fillStyle = '#ffffff';
  ell(ctx, 0, ny + 0.5, 5, 1.6);
  ctx.fill();
  ctx.fillStyle = '#f5dccb';
  ctx.fillRect(-1.3, ny - 3, 2.6, 3);
  const hy = ny - 8.5;
  const face = turn > 0.5 ? 1 : -1;       // -1 faces left (the guests), +1 turned away (snub)
  ctx.save();
  ctx.translate(0, hy);
  ctx.scale(1.25, 1.25);                  // big heads read better from across the room
  if (turn > 0.5) ctx.rotate(-0.18 * turn);
  // face
  circle(ctx, 0, 0, 4.7);
  ctx.fillStyle = '#f8e3d5';
  ctx.fill();
  ctx.fillStyle = 'rgba(240,130,150,.55)';
  circle(ctx, face * 2.2, 1.6, 1.2);
  ctx.fill();
  if (o.mask) {
    ctx.fillStyle = '#1a1014';
    ell(ctx, face * 1.2, -0.8, 4.6, 1.9);
    ctx.fill();
    ctx.fillStyle = '#ff5d7a';
    circle(ctx, face * 2.4, -0.8, 0.6);
    ctx.fill();
  } else if (turn > 0.5) {
    ctx.strokeStyle = '#3a2418';
    ctx.lineWidth = 0.7;
    ctx.beginPath();
    ctx.moveTo(1.2, -1);
    ctx.lineTo(3.2, -1.6);
    ctx.stroke();
  } else {
    ctx.fillStyle = '#3a2418';
    circle(ctx, face * 2.4, -0.7, 0.65);
    ctx.fill();
    circle(ctx, face * 0.2, -0.7, 0.6);
    ctx.fill();
  }
  ctx.fillStyle = '#d0485c';
  circle(ctx, face * 1.6, 2.6, 0.75);
  ctx.fill();
  // wig
  if (o.attire === 'coat') {
    ctx.fillStyle = '#f2eee6';
    ell(ctx, 0.6, -3, 5.6, 4.4);
    ctx.fill();
    for (const s of [-1, 1]) {
      for (const cy of [-1.5, 1.8]) {
        ell(ctx, s * 5, cy, 2.2, 1.6);
        ctx.fillStyle = '#ece6da';
        ctx.fill();
        ctx.strokeStyle = 'rgba(140,140,160,.6)';
        ctx.lineWidth = 0.4;
        ctx.stroke();
      }
    }
    ctx.fillStyle = '#1a1414';
    ell(ctx, -face * 5.6, 3.6, 1.6, 1);
    ctx.fill();
  } else {
    const g = ctx.createLinearGradient(-7, -18, 7, -2);
    g.addColorStop(0, '#ffffff');
    g.addColorStop(1, '#d8d6e0');
    ctx.fillStyle = g;
    ell(ctx, 0, -9.5, 6.6, 8.6);
    ctx.fill();
    ctx.fillStyle = '#ece8e2';
    for (const [cx, cy] of [[-5.8, -2], [5.8, -2], [-6.4, -5.6], [6.4, -5.6]]) { circle(ctx, cx, cy, 2.1); ctx.fill(); }
    ctx.strokeStyle = 'rgba(150,150,175,.55)';
    ctx.lineWidth = 0.45;
    for (let r = 0; r < 3; r++) {
      ctx.beginPath();
      ctx.arc(0, -9 - r * 2.8, 4.5 - r * 0.6, Math.PI * 1.1, Math.PI * 1.9);
      ctx.stroke();
    }
    // a bow in the courtier's colour
    ctx.fillStyle = o.queen ? '#2f6fd0' : gown;
    ell(ctx, 3.2, -15.2, 2.2, 1.3, 0.5);
    ctx.fill();
    ell(ctx, 5.6, -14, 2.2, 1.3, -0.4);
    ctx.fill();
  }
  if (o.plume) {
    const sway = Math.sin(t * 2.2) * 0.12;
    ctx.save();
    ctx.translate(-2, o.attire === 'coat' ? -6 : -16);
    ctx.rotate(-0.5 + sway);
    ell(ctx, 0, -6, 2.2, 7.5);
    ctx.fillStyle = o.plume;
    ctx.fill();
    ctx.strokeStyle = 'rgba(255,255,255,.7)';
    ctx.lineWidth = 0.5;
    ctx.beginPath();
    ctx.moveTo(0, 1);
    ctx.lineTo(0, -12);
    ctx.stroke();
    ctx.restore();
  }
  if (o.queen) ship(ctx, 0.5, -18.5, 0.42);
  if (o.crowned) crownShape(ctx, 0, o.attire === 'coat' ? -7 : (o.queen ? -24 : -17.5), 8);
  ctx.restore();
  // the fan, fluttering beside the face
  if (fan > 0) {
    const flutter = Math.sin(t * 26) * 0.35;
    drawFan(ctx, -6.2, hy + 3, 8, fan, -0.6 + flutter, light);
  } else if (o.idleFan) {
    drawFan(ctx, -5.5, hy + 5, 5.5, 0.55, -0.9, light);
  }
}

// ---- portraits in the oval frame ---------------------------------------------------------
function portraitBg(ctx, g, rx, ry, t) {
  if (g.kind === 'scandal') {
    const rg = ctx.createRadialGradient(0, -20, 10, 0, 0, ry * 1.2);
    rg.addColorStop(0, '#b54469');
    rg.addColorStop(0.6, '#6e1735');
    rg.addColorStop(1, '#2c0614');
    ctx.fillStyle = rg;
    ctx.fillRect(-rx, -ry, rx * 2, ry * 2);
    for (let i = 0; i < 6; i++) {
      ell(ctx, Math.sin(t * 0.5 + i * 1.7) * 70, -100 + i * 40, 90, 16, Math.sin(t * 0.3 + i) * 0.3);
      ctx.fillStyle = 'rgba(255,170,200,.06)';
      ctx.fill();
    }
    return;
  }
  if (g.kind === 'queen') {
    const lg = ctx.createLinearGradient(0, -ry, 0, ry);
    lg.addColorStop(0, '#2a4a9a');
    lg.addColorStop(1, '#132557');
    ctx.fillStyle = lg;
    ctx.fillRect(-rx, -ry, rx * 2, ry * 2);
    ctx.fillStyle = 'rgba(235,195,100,.45)';
    ctx.font = `18px ${SERIF}`;
    ctx.textAlign = 'center';
    for (let yy = -ry + 20; yy < ry; yy += 38) for (let xx = -rx + ((yy / 38) % 2 ? 20 : 0); xx < rx; xx += 40) ctx.fillText('⚜', xx, yy);
    return;
  }
  if (g.kind === 'royal') {
    const rg = ctx.createRadialGradient(0, -30, 10, 0, 0, ry);
    rg.addColorStop(0, '#fff6d8');
    rg.addColorStop(1, '#e2b85e');
    ctx.fillStyle = rg;
    ctx.fillRect(-rx, -ry, rx * 2, ry * 2);
    return;
  }
  const lg = ctx.createLinearGradient(0, -ry, 0, ry);
  lg.addColorStop(0, '#bcd8ee');
  lg.addColorStop(0.55, '#f6e3d6');
  lg.addColorStop(1, '#c6dbb0');
  ctx.fillStyle = lg;
  ctx.fillRect(-rx, -ry, rx * 2, ry * 2);
  cloud(ctx, -60, -110, 26, '#ffffff', 0.7);
  cloud(ctx, 70, -70, 20, '#ffffff', 0.6);
  ctx.fillStyle = 'rgba(140,180,130,.8)';
  ctx.beginPath();
  ctx.moveTo(-rx, 60);
  for (let xx = -rx; xx <= rx; xx += 12) ctx.lineTo(xx, 52 + Math.sin(xx * 0.08) * 6);
  ctx.lineTo(rx, ry);
  ctx.lineTo(-rx, ry);
  ctx.fill();
  for (const tx of [-100, 105]) {
    for (let i = 0; i < 7; i++) {
      circle(ctx, tx + Math.sin(i * 2.1) * 16, 10 - i * 9, 16 - i);
      ctx.fillStyle = rgba(i % 2 ? '#9ebf88' : '#b7d39f', 0.9);
      ctx.fill();
    }
  }
}

function face(ctx, t, opts = {}) {
  const blink = (t % 3.7) < 0.12;
  ctx.fillStyle = '#f9e5d8';
  ell(ctx, 0, 0, 36, 44);
  ctx.fill();
  ctx.fillStyle = 'rgba(244,140,160,.45)';
  circle(ctx, -18, 14, 9);
  ctx.fill();
  circle(ctx, 18, 14, 9);
  ctx.fill();
  ctx.strokeStyle = '#7a5a48';
  ctx.lineWidth = 2;
  for (const s of [-1, 1]) {
    ctx.beginPath();
    ctx.arc(s * 14, -6, 9, Math.PI * 1.15, Math.PI * 1.85);
    ctx.stroke();
  }
  if (!opts.mask) {
    for (const s of [-1, 1]) {
      if (blink) {
        ctx.beginPath();
        ctx.moveTo(s * 14 - 7, 2);
        ctx.quadraticCurveTo(s * 14, 5, s * 14 + 7, 2);
        ctx.strokeStyle = '#3a2418';
        ctx.lineWidth = 2;
        ctx.stroke();
      } else {
        ell(ctx, s * 14, 2, 7, 4.2);
        ctx.fillStyle = '#ffffff';
        ctx.fill();
        circle(ctx, s * 14 + (opts.look ?? -1.5), 2, 3.4);
        ctx.fillStyle = opts.eye ?? '#4a6a9a';
        ctx.fill();
        circle(ctx, s * 14 + (opts.look ?? -1.5), 2, 1.6);
        ctx.fillStyle = '#1a1010';
        ctx.fill();
        ctx.beginPath();
        ctx.moveTo(s * 14 - 7, 0.5);
        ctx.quadraticCurveTo(s * 14, -4.5, s * 14 + 7, 0.5);
        ctx.strokeStyle = '#2a1810';
        ctx.lineWidth = 2;
        ctx.stroke();
      }
    }
  }
  ctx.strokeStyle = 'rgba(150,90,70,.6)';
  ctx.lineWidth = 1.6;
  ctx.beginPath();
  ctx.moveTo(-1, 6);
  ctx.quadraticCurveTo(-4, 15, 1, 17);
  ctx.stroke();
  // lips
  ctx.fillStyle = '#c8344f';
  ctx.beginPath();
  ctx.moveTo(-9, 26);
  ctx.quadraticCurveTo(-4, 21, 0, 24);
  ctx.quadraticCurveTo(4, 21, 9, 26);
  ctx.quadraticCurveTo(0, 31, -9, 26);
  ctx.fill();
  // a beauty mark
  circle(ctx, 14, 22, 1.6);
  ctx.fillStyle = '#2a1414';
  ctx.fill();
}

function pouf(ctx, t, color, big = 1) {
  const g = ctx.createLinearGradient(-60, -170, 60, -20);
  g.addColorStop(0, '#ffffff');
  g.addColorStop(1, '#d6d4e0');
  ctx.fillStyle = g;
  ell(ctx, 0, -60 * big - 20, 50, 70 * big);
  ctx.fill();
  for (let row = 0; row < 5; row++) {
    for (const s of [-1, 1]) {
      circle(ctx, s * (44 - row * 3), -10 - row * 22 * big, 13);
      ctx.fillStyle = row % 2 ? '#efebe4' : '#f7f4ee';
      ctx.fill();
      ctx.strokeStyle = 'rgba(140,140,170,.5)';
      ctx.lineWidth = 1.2;
      ctx.stroke();
    }
  }
  ctx.strokeStyle = 'rgba(150,150,180,.45)';
  ctx.lineWidth = 1.5;
  for (let r = 0; r < 5; r++) {
    ctx.beginPath();
    ctx.arc(0, -50 - r * 18 * big, 34 - r * 3, Math.PI * 1.1, Math.PI * 1.9);
    ctx.stroke();
  }
  // roses and pearls tucked in
  for (const [px, py] of [[-26, -90], [22, -118], [30, -60]]) {
    circle(ctx, px, py * big, 7);
    ctx.fillStyle = color;
    ctx.fill();
    circle(ctx, px, py * big, 3);
    ctx.fillStyle = mix(color, '#ffffff', 0.5);
    ctx.fill();
  }
  ctx.fillStyle = '#fffaf0';
  for (let i = 0; i < 9; i++) { circle(ctx, -30 + i * 7.5, -70 * big + Math.sin(i * 0.8) * 8, 2.4); ctx.fill(); }
}

function peruke(ctx) {
  const g = ctx.createLinearGradient(-50, -70, 50, 10);
  g.addColorStop(0, '#ffffff');
  g.addColorStop(1, '#d8d6e0');
  ctx.fillStyle = g;
  ell(ctx, 0, -30, 42, 34);
  ctx.fill();
  for (const s of [-1, 1]) {
    for (let i = 0; i < 3; i++) {
      ell(ctx, s * 40, -14 + i * 15, 12, 7.5);
      ctx.fillStyle = i % 2 ? '#eeeae2' : '#f8f5ef';
      ctx.fill();
      ctx.strokeStyle = 'rgba(140,140,170,.55)';
      ctx.lineWidth = 1.2;
      ctx.stroke();
    }
  }
}

function shoulders(ctx, g, color) {
  const lady = g.sex === 'f';
  const dark = mix(color, '#2a1020', 0.4), light = mix(color, '#ffffff', 0.45);
  ctx.beginPath();
  if (lady) {
    ctx.moveTo(-140, 170);
    ctx.bezierCurveTo(-130, 110, -100, 92, -70, 88);
    ctx.quadraticCurveTo(0, 126, 70, 88);
    ctx.bezierCurveTo(100, 92, 130, 110, 140, 170);
  } else {
    ctx.moveTo(-140, 170);
    ctx.bezierCurveTo(-130, 100, -90, 76, -40, 66);
    ctx.lineTo(40, 66);
    ctx.bezierCurveTo(90, 76, 130, 100, 140, 170);
  }
  ctx.closePath();
  const sg = ctx.createLinearGradient(-140, 0, 140, 0);
  sg.addColorStop(0, dark);
  sg.addColorStop(0.35, light);
  sg.addColorStop(0.65, color);
  sg.addColorStop(1, dark);
  ctx.fillStyle = sg;
  ctx.fill();
  if (lady) {
    // skin of the décolleté, lace along the neckline, a pearl necklace
    ctx.fillStyle = '#f7dfd0';
    ctx.beginPath();
    ctx.moveTo(-64, 90);
    ctx.quadraticCurveTo(0, 122, 64, 90);
    ctx.quadraticCurveTo(30, 60, 0, 58);
    ctx.quadraticCurveTo(-30, 60, -64, 90);
    ctx.fill();
    ctx.fillStyle = '#ffffff';
    for (let i = -6; i <= 6; i++) {
      const a = i / 6;
      circle(ctx, a * 66, 92 + (1 - a * a) * 22, 5.5);
      ctx.fill();
    }
    ctx.fillStyle = '#fffaf0';
    for (let i = -5; i <= 5; i++) {
      const a = i / 5;
      circle(ctx, a * 26, 64 + (1 - a * a) * 10, 2.8);
      ctx.fill();
    }
    ctx.fillStyle = mix(color, '#ffffff', 0.25);
    ell(ctx, -10, 118, 13, 7, 0.4);
    ctx.fill();
    ell(ctx, 10, 118, 13, 7, -0.4);
    ctx.fill();
  } else {
    // gold embroidery and a lace jabot
    ctx.strokeStyle = '#e8c66a';
    ctx.lineWidth = 3;
    for (const s of [-1, 1]) {
      ctx.beginPath();
      ctx.moveTo(s * 34, 70);
      ctx.quadraticCurveTo(s * 50, 120, s * 40, 170);
      ctx.stroke();
    }
    ctx.fillStyle = '#ffffff';
    for (let i = 0; i < 6; i++) {
      ell(ctx, 0, 68 + i * 12, 22 - i * 2, 7);
      ctx.fill();
      ctx.strokeStyle = 'rgba(160,160,180,.6)';
      ctx.lineWidth = 1;
      ctx.stroke();
    }
    ctx.fillStyle = '#f5dccb';
    ctx.fillRect(-12, 40, 24, 26);
  }
}

function poodle(ctx, t) {
  const sway = Math.sin(t * 2) * 3;
  ctx.fillStyle = '#fffdfa';
  for (let i = 0; i < 12; i++) {
    const a = i / 12 * Math.PI * 2;
    circle(ctx, Math.cos(a) * 80, 150 + Math.sin(a) * 20, 30);
    ctx.fill();
  }
  ctx.fillStyle = '#c8304a';
  ctx.fillRect(-50, 96, 100, 12);
  for (let i = -2; i <= 2; i++) { circle(ctx, i * 20, 102, 4); ctx.fillStyle = '#e8c66a'; ctx.fill(); }
  // ears
  for (const s of [-1, 1]) {
    for (let i = 0; i < 5; i++) {
      circle(ctx, s * (48 + (i % 2) * 6), -10 + i * 17 + (s > 0 ? sway : -sway) * 0.4, 16);
      ctx.fillStyle = '#f5f2ec';
      ctx.fill();
    }
  }
  ell(ctx, 0, 0, 40, 46);
  ctx.fillStyle = '#fffdfa';
  ctx.fill();
  // snout
  ell(ctx, 0, 30, 24, 20);
  ctx.fillStyle = '#f7f3ee';
  ctx.fill();
  ell(ctx, 0, 22, 7, 5);
  ctx.fillStyle = '#1a1414';
  ctx.fill();
  ctx.strokeStyle = '#1a1414';
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.moveTo(0, 27);
  ctx.quadraticCurveTo(-6, 38, -12, 34);
  ctx.moveTo(0, 27);
  ctx.quadraticCurveTo(6, 38, 12, 34);
  ctx.stroke();
  for (const s of [-1, 1]) {
    circle(ctx, s * 15, 2, 6);
    ctx.fillStyle = '#1a1414';
    ctx.fill();
    circle(ctx, s * 15 - 2, 0, 2);
    ctx.fillStyle = '#ffffff';
    ctx.fill();
  }
  ctx.fillStyle = '#ff9fb4';
  ell(ctx, 6, 40, 5, 7);
  ctx.fill();
  // topknot with a bow and a tiny crown
  for (let i = 0; i < 7; i++) {
    circle(ctx, Math.cos(i) * 20, -50 + Math.sin(i * 1.3) * 10 - i * 3, 18);
    ctx.fillStyle = '#fbf8f2';
    ctx.fill();
  }
  ctx.fillStyle = '#f07aa0';
  ell(ctx, -14, -40, 12, 7, 0.4);
  ctx.fill();
  ell(ctx, 12, -40, 12, 7, -0.4);
  ctx.fill();
  crownShape(ctx, 0, -78, 40);
}

/** The guest, painted as a bust in the oval (origin at the oval's centre). */
export function drawPortrait(ctx, g, t, rx, ry) {
  portraitBg(ctx, g, rx, ry, t);
  if (!g.look && !g.kind) return;
  const bob = Math.sin(t * 1.4) * 2;
  ctx.save();
  ctx.translate(0, 34 + bob);
  if (g.look === 'poodle') { poodle(ctx, t); ctx.restore(); return; }
  const color = g.color ?? '#9ec9e8';
  shoulders(ctx, g, color);
  if (g.look === 'ermine') {
    ctx.fillStyle = '#ffffff';
    for (let i = -6; i <= 6; i++) { if (Math.abs(i) < 2) continue; circle(ctx, i * 21, 104 + Math.abs(i) * 4, 15); ctx.fill(); }
    ctx.fillStyle = '#1a1414';
    for (let i = -5; i <= 5; i += 2) { if (Math.abs(i) < 2) continue; ell(ctx, i * 21, 104 + Math.abs(i) * 4, 2.4, 5); ctx.fill(); }
  }
  if (g.look === 'medal' || g.look === 'plume-medal') {
    ctx.fillStyle = '#2f6fd0';
    ctx.fillRect(28, 96, 16, 8);
    crownShape(ctx, 36, 122, 16);
  }
  ctx.translate(0, -16);
  const lady = g.sex === 'f';
  if (g.look === 'gardener') {
    face(ctx, t, { look: 0, eye: '#5a7a3a' });
    ctx.fillStyle = '#d8b46a';
    ell(ctx, 0, -40, 78, 16);
    ctx.fill();
    ell(ctx, 0, -58, 38, 26);
    ctx.fill();
    ctx.fillStyle = '#8fb07a';
    ctx.fillRect(-38, -50, 76, 8);
    circle(ctx, 30, -50, 6);
    ctx.fillStyle = '#e3607e';
    ctx.fill();
  } else if (g.look === 'milkmaid') {
    ctx.fillStyle = '#fffdf6';
    ell(ctx, 0, -32, 50, 40);
    ctx.fill();
    ctx.strokeStyle = 'rgba(180,180,200,.6)';
    ctx.stroke();
    face(ctx, t, { look: 0, eye: '#6a5a3a' });
    ctx.fillStyle = '#f4a9bd';
    ctx.fillRect(-40, -38, 80, 6);
  } else {
    if (lady) pouf(ctx, t, g.plume ?? '#f4a9bd', g.kind === 'queen' ? 1.15 : 1);
    else peruke(ctx);
    face(ctx, t, { mask: g.kind === 'scandal', eye: g.eye });
    if (!lady) {
      // the peruke's front roll over the brow
      ctx.fillStyle = '#f6f3ec';
      ell(ctx, 0, -38, 36, 13);
      ctx.fill();
    }
  }
  if (g.kind === 'scandal') {
    // a black domino mask on a ribbon
    ctx.fillStyle = '#140c10';
    ctx.beginPath();
    ctx.moveTo(-34, -2);
    ctx.bezierCurveTo(-30, -16, -6, -14, 0, -6);
    ctx.bezierCurveTo(6, -14, 30, -16, 34, -2);
    ctx.bezierCurveTo(30, 14, 8, 12, 0, 6);
    ctx.bezierCurveTo(-8, 12, -30, 14, -34, -2);
    ctx.fill();
    for (const s of [-1, 1]) {
      ell(ctx, s * 15, 1, 7, 3.6);
      ctx.fillStyle = '#ffd9e3';
      ctx.fill();
      circle(ctx, s * 15 + Math.sin(t * 2) * 3, 1, 2.2);
      ctx.fillStyle = '#1a1010';
      ctx.fill();
    }
    ctx.strokeStyle = '#e8c66a';
    ctx.lineWidth = 1.5;
    ctx.stroke();
  }
  if (g.look === 'monocle') {
    ctx.strokeStyle = '#d4a945';
    ctx.lineWidth = 2.5;
    circle(ctx, 14, 2, 10);
    ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(23, 6);
    ctx.quadraticCurveTo(40, 40, 30, 80);
    ctx.lineWidth = 1;
    ctx.stroke();
  }
  if (g.look === 'tricorn' && !lady) {
    ctx.fillStyle = '#1e1a22';
    ctx.beginPath();
    ctx.moveTo(-62, -40);
    ctx.quadraticCurveTo(0, -100, 62, -40);
    ctx.quadraticCurveTo(0, -58, -62, -40);
    ctx.fill();
    ctx.strokeStyle = '#e8c66a';
    ctx.lineWidth = 2.5;
    ctx.stroke();
  }
  if (g.plume && (g.look === 'plume' || g.look === 'plume-medal' || g.kind === 'scandal' || g.look === 'tricorn')) {
    const sway = Math.sin(t * 1.8) * 0.1;
    ctx.save();
    ctx.translate(lady ? 30 : 28, lady ? -120 : -56);
    ctx.rotate(0.5 + sway);
    ell(ctx, 0, -34, 11, 38);
    ctx.fillStyle = g.kind === 'scandal' ? '#d62845' : g.plume;
    ctx.fill();
    ctx.strokeStyle = 'rgba(255,255,255,.7)';
    ctx.lineWidth = 1.2;
    ctx.beginPath();
    ctx.moveTo(0, 4);
    ctx.lineTo(0, -70);
    ctx.stroke();
    for (let i = 1; i < 8; i++) {
      ctx.beginPath();
      ctx.moveTo(0, -i * 9);
      ctx.lineTo(-9, -i * 9 + 6);
      ctx.moveTo(0, -i * 9);
      ctx.lineTo(9, -i * 9 + 6);
      ctx.stroke();
    }
    ctx.restore();
  }
  if (g.look === 'crown' || g.look === 'tiara') crownShape(ctx, 0, lady ? -146 : -58, lady ? 52 : 58, '#c8304a');
  if (g.kind === 'queen') {
    ship(ctx, 0, -178, 3.4);
    crownShape(ctx, 0, -116, 60, '#2f6fd0');
  }
  ctx.restore();
}

/** Closed (0) to open (1) palace doors over the portrait. */
export function drawDoors(ctx, open, rx, ry) {
  if (open >= 1) return;
  const half = rx;
  for (const s of [-1, 1]) {
    const x0 = s < 0 ? -half - open * half : open * half;
    ctx.save();
    ctx.translate(x0, -ry);
    const g = ctx.createLinearGradient(0, 0, half, 0);
    g.addColorStop(0, '#f3ece0');
    g.addColorStop(1, '#ddd2c0');
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, half, ry * 2);
    ctx.strokeStyle = '#c9a24a';
    ctx.lineWidth = 3;
    ctx.strokeRect(14, 30, half - 28, ry - 50);
    ctx.strokeRect(14, ry + 10, half - 28, ry - 50);
    ctx.lineWidth = 1.2;
    ctx.strokeRect(22, 38, half - 44, ry - 66);
    ctx.strokeRect(22, ry + 18, half - 44, ry - 66);
    ctx.fillStyle = '#c9a24a';
    circle(ctx, s < 0 ? half - 14 : 14, ry, 6);
    ctx.fill();
    ctx.fillStyle = 'rgba(80,50,20,.35)';
    ctx.fillRect(s < 0 ? half - 2 : 0, 0, 2, ry * 2);
    ctx.restore();
  }
}

// ---- little lives in the painted sky ----------------------------------------------------
export function drawBird(ctx, x, y, s, flap, color, dir = 1) {
  ctx.save();
  ctx.translate(x, y);
  ctx.scale(s * dir, s);
  ell(ctx, 0, 0, 6, 3.2);
  ctx.fillStyle = color;
  ctx.fill();
  circle(ctx, 5, -1.6, 2.4);
  ctx.fill();
  ctx.fillStyle = '#e8a040';
  ctx.beginPath();
  ctx.moveTo(7.2, -1.6);
  ctx.lineTo(9.6, -1);
  ctx.lineTo(7.2, -0.6);
  ctx.fill();
  ctx.fillStyle = mix(color, '#ffffff', 0.35);
  const w = Math.sin(flap) * 7;
  ctx.beginPath();
  ctx.moveTo(-1, -1);
  ctx.quadraticCurveTo(-4, -2 - w, -8, -1 - w * 1.2);
  ctx.quadraticCurveTo(-3, 0, 1, 0);
  ctx.fill();
  ctx.beginPath();
  ctx.moveTo(-5, 0);
  ctx.lineTo(-10, -1.5);
  ctx.lineTo(-10, 1.5);
  ctx.fillStyle = color;
  ctx.fill();
  ctx.restore();
}

export function drawButterfly(ctx, x, y, s, flap, color) {
  ctx.save();
  ctx.translate(x, y);
  ctx.scale(s, s);
  const w = 0.35 + Math.abs(Math.sin(flap)) * 0.65;
  ctx.fillStyle = color;
  for (const d of [-1, 1]) {
    ell(ctx, d * 4 * w, -2, 4.5 * w, 3.6, d * 0.4);
    ctx.fill();
    ell(ctx, d * 3 * w, 2.5, 3 * w, 2.4, -d * 0.4);
    ctx.fill();
  }
  ctx.fillStyle = '#4a3020';
  ctx.fillRect(-0.5, -4, 1, 8);
  ctx.restore();
}

/** Small icons for the legend: a curtsying lady, an open fan, a domino mask. */
export function drawIcon(ctx, kind, x, y, s, t) {
  if (kind === 'curtsy') drawCourtier(ctx, x, y + s * 0.62, { gown: '#e79ab2', k: s / 62, act: 'curtsy', p: 0.5, t });
  else if (kind === 'fan') drawFan(ctx, x, y + s * 0.3, s * 0.55, 1, Math.sin(t * 3) * 0.15, '#9fd3c1');
  else if (kind === 'snub') {
    ctx.save();
    ctx.translate(x, y);
    ctx.scale(s / 70, s / 70);
    ctx.fillStyle = '#140c10';
    ctx.beginPath();
    ctx.moveTo(-34, -2);
    ctx.bezierCurveTo(-30, -18, -6, -16, 0, -6);
    ctx.bezierCurveTo(6, -16, 30, -18, 34, -2);
    ctx.bezierCurveTo(30, 16, 8, 14, 0, 6);
    ctx.bezierCurveTo(-8, 14, -30, 16, -34, -2);
    ctx.fill();
    ctx.strokeStyle = '#e8c66a';
    ctx.lineWidth = 2.5;
    ctx.stroke();
    for (const sx of [-1, 1]) { ell(ctx, sx * 15, 0, 7, 3.6); ctx.fillStyle = '#f4d7e0'; ctx.fill(); }
    ell(ctx, 30, -26, 6, 18, 0.5);
    ctx.fillStyle = '#d62845';
    ctx.fill();
    ctx.restore();
  }
}
