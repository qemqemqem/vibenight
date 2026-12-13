// The painting: a snowy mountainside at night, an aurora with shooting stars, and a
// campfire with everyone sitting round it. The still parts (sky, mountains, pines, snow)
// are painted once per screen size with a few thousand brush dabs; the living parts
// (aurora, fire, people, snowfall) are drawn every frame on top.

const TAU = Math.PI * 2;
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const lerp = (a, b, t) => a + (b - a) * t;
function mulberry(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6D2B79F5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
const hexRgb = hex => {
  const h = hex.replace('#', '');
  const n = parseInt(h.length === 3 ? h.split('').map(c => c + c).join('') : h, 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
};
const mix = (a, b, t) => a.map((v, i) => Math.round(lerp(v, b[i], t)));
const rgb = (c, a = 1) => `rgba(${c[0]},${c[1]},${c[2]},${a})`;
const mk = (w, h) => {
  const cv = document.createElement('canvas');
  cv.width = Math.max(1, Math.round(w));
  cv.height = Math.max(1, Math.round(h));
  return cv;
};

// soft round glow sprites, one per colour
const glowCache = new Map();
function glow(c) {
  const key = c.join(',');
  let s = glowCache.get(key);
  if (s) return s;
  s = mk(64, 64);
  const g = s.getContext('2d');
  const gr = g.createRadialGradient(32, 32, 0, 32, 32, 32);
  gr.addColorStop(0, rgb(c, 1));
  gr.addColorStop(0.35, rgb(c, 0.5));
  gr.addColorStop(1, rgb(c, 0));
  g.fillStyle = gr;
  g.fillRect(0, 0, 64, 64);
  glowCache.set(key, s);
  return s;
}

const HOT = [255, 240, 200], MID = [255, 170, 60], COOL = [235, 90, 30], DEEP = [150, 40, 20];
const fireColor = life => (life > 0.86 ? [255, 214, 140] : life > 0.5 ? MID : life > 0.22 ? COOL : DEEP);

// Seats round the fire, in the order they fill: [x from the fire in widths, row]. Row −1 sits
// behind the fire (facing us), row 1 in front (backs to us). The middle and right fill first,
// clear of the engine's lobby box in the lower left.
const SEATS = [[0.1, -1], [-0.1, -1], [0.2, -1], [0.15, 1], [-0.15, 1], [-0.2, -1], [0.3, -1], [0.28, 1], [-0.28, 1], [-0.3, -1], [0.39, 1], [-0.39, 1]];

// What each reaction does to the sky and the fire.
const REACT = {
  '🔥': { star: [255, 170, 80], flare: 0.55 },
  '❤️': { star: [255, 120, 170], tint: [255, 110, 170] },
  '😍': { star: [255, 140, 200], tint: [255, 120, 200] },
  '😂': { star: [255, 225, 120], giggle: true },
  '🤯': { star: [140, 220, 255], aurora: 1 },
  '😱': { star: [170, 160, 255], aurora: 0.7 },
  '🎉': { star: [255, 255, 255], shower: 4 },
  '👏': { star: [255, 210, 120], sparks: 30 },
  '💀': { star: [170, 255, 220], tint: [140, 255, 210] },
  '👍': { star: [220, 240, 255] },
  '👎': { star: [180, 170, 210] },
};

export function createScene(c, vn) {
  const ctx = c.ctx;
  let W = 0, H = 0, u = 1;
  let FX = 0, FY = 0, RX = 0, RY = 0;
  let sky = null, land = null, vignette = null;
  let aur = null, actx = null;
  const strips = [];
  const look = mulberry(0x5eed);   // looks only: never feeds a game decision

  const figs = new Map();          // id → figure
  const seatTaken = new Array(SEATS.length).fill(null);
  const flames = [], sparks = [], smoke = [], stars = [], logsFlying = [], motes = [], flakes = [];
  const twinkles = [];
  let warmth = 1, flick = 1, auroraBoost = 0, tint = null, tintAmt = 0;
  let starTimer = 2.5, flameAcc = 0, emberAcc = 0, smokeAcc = 0;
  let showPicks = false;
  let tent = null;
  const api = { onLogLand: null, onStar: null };

  // ---- painting the still layers -------------------------------------------------------
  function dabs(g, w, h, count, { y0 = 0, y1 = h, len = [6, 16], alpha = 0.5, jitter = 14, angle = () => 0, minA = 200 }) {
    const R = mulberry(count ^ Math.round(w));
    const data = g.getImageData(0, 0, w, h).data;
    for (let i = 0; i < count; i++) {
      const x = R() * w, y = y0 + R() * (y1 - y0);
      const idx = ((y | 0) * w + (x | 0)) * 4;
      if (data[idx + 3] < minA) continue;
      const j = (R() - 0.5) * jitter;
      g.fillStyle = `rgba(${clamp(data[idx] + j, 0, 255) | 0},${clamp(data[idx + 1] + j, 0, 255) | 0},${clamp(data[idx + 2] + j * 1.3, 0, 255) | 0},${alpha})`;
      const l = (len[0] + R() * (len[1] - len[0])) * u;
      g.beginPath();
      g.ellipse(x, y, l, l * (0.22 + R() * 0.18), angle(x, y, R) + (R() - 0.5) * 0.45, 0, TAU);
      g.fill();
    }
  }

  // peaky ridge lines: sums of folded sines
  function ridge(seed, x, octaves) {
    let v = 0;
    for (const [f, a, p] of octaves) v += (1 - Math.abs(Math.sin(x * f + p + seed))) ** 1.6 * a;
    return v;
  }

  function paintSky() {
    const cv = mk(W, H);
    const g = cv.getContext('2d');
    const gr = g.createLinearGradient(0, 0, 0, H * 0.72);
    gr.addColorStop(0, '#060818');
    gr.addColorStop(0.3, '#0c1234');
    gr.addColorStop(0.62, '#1a1d4b');
    gr.addColorStop(0.86, '#2f2a5c');
    gr.addColorStop(1, '#45325f');
    g.fillStyle = gr;
    g.fillRect(0, 0, W, H);
    dabs(g, W, H, Math.round(W * H / 160), { y1: H * 0.72, len: [14, 34], alpha: 0.28, jitter: 12, angle: (x, y) => 0.18 * Math.sin(x * 0.004 + y * 0.01) });
    const R = mulberry(42);
    for (let i = 0; i < 420; i++) {
      const x = R() * W, y = (R() ** 1.35) * H * 0.66;
      const big = R() < 0.06;
      const r = (big ? 1.4 + R() * 1.2 : 0.4 + R() * 0.9) * u * 1.3;
      const col = R() < 0.2 ? [255, 228, 196] : R() < 0.4 ? [200, 220, 255] : [255, 255, 255];
      if (big) {
        g.globalAlpha = 0.35;
        g.drawImage(glow(col), x - r * 4, y - r * 4, r * 8, r * 8);
        twinkles.push({ x: x / W, y: y / H, r: r / u, col, p: R() * TAU, s: 0.6 + R() * 1.6 });
      }
      g.globalAlpha = 0.35 + R() * 0.6;
      g.fillStyle = rgb(col);
      g.beginPath();
      g.arc(x, y, r, 0, TAU);
      g.fill();
    }
    g.globalAlpha = 1;
    return cv;
  }

  function pine(g, x, base, h, w, body, snow, R) {
    g.fillStyle = '#140f1c';
    g.fillRect(x - w * 0.045, base - h * 0.14, w * 0.09, h * 0.15);
    const tiers = 6 + ((R() * 3) | 0);
    for (let k = 0; k < tiers; k++) {
      const t0 = k / tiers;
      const yb = base - h * 0.1 - t0 * h * 0.8;
      const th = h * 0.26 * (1 - t0 * 0.35);
      const tw = w * 0.5 * (1 - t0 * 0.9) + w * 0.05;
      const droop = th * (0.1 + R() * 0.08);
      g.fillStyle = body;
      g.beginPath();
      g.moveTo(x, yb - th);
      g.quadraticCurveTo(x - tw * 0.4, yb - th * 0.4, x - tw, yb + droop);
      g.quadraticCurveTo(x - tw * 0.45, yb - th * 0.02, x, yb + droop * 0.3);
      g.quadraticCurveTo(x + tw * 0.45, yb - th * 0.02, x + tw, yb + droop);
      g.quadraticCurveTo(x + tw * 0.4, yb - th * 0.4, x, yb - th);
      g.fill();
      // snow resting on the branches, heavier on the moonlit left
      g.fillStyle = snow;
      g.beginPath();
      g.moveTo(x, yb - th * 1.02);
      g.quadraticCurveTo(x - tw * 0.4, yb - th * 0.45, x - tw * 0.98, yb + droop * 0.6);
      g.quadraticCurveTo(x - tw * 0.6, yb - th * (0.2 + R() * 0.12), x - tw * 0.1, yb - th * 0.62);
      g.quadraticCurveTo(x + tw * 0.4, yb - th * 0.42, x + tw * 0.9, yb + droop * 0.5);
      g.quadraticCurveTo(x + tw * 0.45, yb - th * 0.52, x, yb - th * 1.02);
      g.fill();
    }
  }

  function paintLand() {
    const cv = mk(W, H);
    const g = cv.getContext('2d');
    const R = mulberry(7);
    const step = Math.max(1, Math.round(2 * u));

    // far range: lower in the middle so the tale has open sky above the fire
    const farOct = [[3.1 / W, 0.07, 0.3], [7.3 / W, 0.035, 1.7], [17 / W, 0.012, 4.1]];
    const bump = (x, c0, w0, h0) => h0 * Math.exp(-((((x / W) - c0) / w0) ** 2));
    const farY = x => H * (0.6 - ridge(0.2, x, farOct) * (0.85 + 1.15 * Math.abs(x / W - 0.5) * 2) - 0.03
      - bump(x, 0.17, 0.09, 0.11) - bump(x, 0.86, 0.08, 0.14) - bump(x, 0.64, 0.05, 0.04));
    const midOct = [[5.3 / W, 0.04, 2.2], [11 / W, 0.018, 0.4], [31 / W, 0.006, 1.1]];
    const midY = x => H * (0.655 - ridge(1.3, x, midOct) * (0.6 + 0.8 * Math.abs(x / W - 0.5) * 2));
    const range = (yOf, base, rockLit, rockDark, snowLit, snowDark, snowFrac) => {
      for (let x = 0; x < W; x += step) {
        const y = yOf(x);
        const slope = (yOf(x + 6 * u) - yOf(x - 6 * u)) / (12 * u);
        const k = clamp(0.5 - slope * 2.2, 0, 1);                  // rising to the right faces the moon
        const n1 = Math.sin(x * 0.031 / u + y * 0.01) * Math.sin(x * 0.0083 / u + 2);
        const streak = Math.max(0, Math.sin(x * 0.045 / u + Math.sin(x * 0.011 / u) * 4)) ** 14 * (0.5 + 0.5 * Math.sin(x * 0.007 / u + 1));
        const depth = (base - y) * snowFrac * (0.42 + 0.3 * n1 + 0.5 * streak);
        g.fillStyle = rgb(mix(rockDark, rockLit, k));
        g.fillRect(x, y, step + 0.5, H * 0.8 - y);
        g.fillStyle = rgb(mix(snowDark, snowLit, k));
        g.fillRect(x, y - 0.5, step + 0.5, Math.max(1.5 * u, depth));
      }
    };
    range(farY, H * 0.62, [52, 62, 120], [29, 34, 80], [190, 200, 240], [110, 122, 190], 0.5);
    // haze at the foot of the far range
    const hz = g.createLinearGradient(0, H * 0.48, 0, H * 0.64);
    hz.addColorStop(0, 'rgba(60,55,110,0)');
    hz.addColorStop(1, 'rgba(70,60,115,0.65)');
    g.fillStyle = hz;
    g.globalCompositeOperation = 'source-atop';
    g.fillRect(0, H * 0.45, W, H * 0.25);
    g.globalCompositeOperation = 'source-over';
    range(midY, H * 0.67, [38, 46, 96], [20, 24, 58], [150, 162, 220], [80, 92, 160], 0.4);

    // the far treeline
    for (let x = -10 * u; x < W + 10 * u; x += (5 + R() * 7) * u) {
      const base = H * (0.655 + R() * 0.02);
      const h = (16 + R() * 26) * u;
      pine(g, x, base, h, h * 0.5, '#111733', '#5d69a6', R);
    }

    // snowy ground with soft drifts
    const gy = H * 0.66;
    const gg = g.createLinearGradient(0, gy, 0, H);
    gg.addColorStop(0, '#46508e');
    gg.addColorStop(0.35, '#3d4886');
    gg.addColorStop(1, '#2e3872');
    g.fillStyle = gg;
    g.beginPath();
    g.moveTo(0, H);
    for (let x = 0; x <= W; x += 8 * u) g.lineTo(x, gy + Math.sin(x * 0.004 + 1) * 6 * u + Math.sin(x * 0.011) * 3 * u);
    g.lineTo(W, H);
    g.closePath();
    g.fill();
    g.lineCap = 'round';
    for (let i = 0; i < 16; i++) {
      const y = gy + (0.03 + R() * 0.3) * H;
      const x = R() * W, len = (120 + R() * 320) * u;
      g.strokeStyle = R() < 0.6 ? 'rgba(120,134,205,0.45)' : 'rgba(28,34,78,0.45)';
      g.lineWidth = (3 + R() * 7) * u;
      g.beginPath();
      g.moveTo(x - len / 2, y + 8 * u);
      g.quadraticCurveTo(x, y - (6 + R() * 10) * u, x + len / 2, y + 6 * u);
      g.stroke();
    }

    // mid-distance pines either side of the clearing
    const mids = [];
    for (let i = 0; i < 16; i++) {
      const left = i % 2 === 0;
      const fx = left ? 0.02 + R() * 0.24 : 0.76 + R() * 0.22;
      mids.push({ x: fx * W, base: H * (0.64 + R() * 0.07), h: H * (0.12 + R() * 0.16) });
    }
    mids.sort((a, b) => a.base - b.base);
    for (const t of mids) pine(g, t.x, t.base, t.h, t.h * 0.46, '#0d1730', '#8392d0', R);

    // a little tent, glowing from inside
    {
      const tx = W * 0.225, ty = H * 0.705, tw = 92 * u, th = 96 * u;
      g.fillStyle = 'rgba(10,12,34,0.45)';
      g.beginPath(); g.ellipse(tx + 6 * u, ty + 3 * u, tw * 1.25, 10 * u, 0, 0, TAU); g.fill();
      g.fillStyle = '#5a2a26';
      g.beginPath(); g.moveTo(tx - tw, ty); g.lineTo(tx - 6 * u, ty - th); g.lineTo(tx + 10 * u, ty - th * 0.98); g.lineTo(tx + tw * 1.15, ty); g.closePath(); g.fill();
      g.fillStyle = '#8a4434';
      g.beginPath(); g.moveTo(tx - tw, ty); g.lineTo(tx - 6 * u, ty - th); g.lineTo(tx + tw * 0.35, ty); g.closePath(); g.fill();
      const door = g.createLinearGradient(tx, ty - th * 0.6, tx, ty);
      door.addColorStop(0, '#ffcf7a'); door.addColorStop(1, '#ff8a3a');
      g.fillStyle = door;
      g.beginPath(); g.moveTo(tx - tw * 0.42, ty); g.lineTo(tx - 6 * u, ty - th * 0.62); g.lineTo(tx + tw * 0.12, ty); g.closePath(); g.fill();
      g.fillStyle = '#c7d1f4';
      g.beginPath(); g.moveTo(tx - 16 * u, ty - th * 0.9); g.lineTo(tx - 6 * u, ty - th - 4 * u); g.lineTo(tx + 14 * u, ty - th * 1.0);
      g.quadraticCurveTo(tx + 30 * u, ty - th * 0.8, tx + 36 * u, ty - th * 0.66); g.quadraticCurveTo(tx + 6 * u, ty - th * 0.82, tx - 16 * u, ty - th * 0.9); g.fill();
      tent = { x: tx - 6 * u, y: ty - th * 0.25, r: 70 * u };
    }
    // a woodpile with a snowy top
    {
      const wx = W * 0.752, wy = H * 0.69, r = 13 * u;
      const rows = [[0, 0], [2.1, 0], [4.2, 0], [1.05, -1.8], [3.15, -1.8], [2.1, -3.6]];
      for (const [cx, cy] of rows) {
        g.fillStyle = '#4a2c1c';
        g.beginPath(); g.ellipse(wx + cx * r - 2 * u, wy + cy * r, r * 1.05, r, 0, 0, TAU); g.fill();
        g.fillStyle = '#a77a52';
        g.beginPath(); g.ellipse(wx + cx * r, wy + cy * r, r * 0.8, r * 0.78, 0, 0, TAU); g.fill();
        g.strokeStyle = 'rgba(90,55,30,0.8)'; g.lineWidth = 1.2 * u;
        g.beginPath(); g.arc(wx + cx * r, wy + cy * r, r * 0.4, 0, TAU); g.stroke();
      }
      g.fillStyle = '#d3dcf6';
      g.beginPath(); g.ellipse(wx + 2.1 * r, wy - 4.4 * r, r * 1.3, r * 0.45, 0, 0, TAU); g.fill();
      g.beginPath(); g.ellipse(wx + 2.1 * r, wy - 2.55 * r, r * 2.6, r * 0.32, 0, 0, TAU); g.fill();
    }
    // footprints wandering in to the fire
    const prints = (pts, n) => {
      for (let i = 0; i < n; i++) {
        const t0 = i / n, t1 = (i + 1) / n;
        const P = tt => {
          const [a, b, c2] = pts, m = 1 - tt;
          return [m * m * a[0] + 2 * m * tt * b[0] + tt * tt * c2[0], m * m * a[1] + 2 * m * tt * b[1] + tt * tt * c2[1]];
        };
        const [x, y] = P(t0), [x2, y2] = P(t1);
        const ang = Math.atan2(y2 - y, x2 - x);
        const side = i % 2 ? 1 : -1;
        const sc = 0.55 + 0.45 * (y - H * 0.7) / (H * 0.3);
        const ox = -Math.sin(ang) * 6 * u * side * sc, oy = Math.cos(ang) * 6 * u * side * sc;
        g.fillStyle = 'rgba(26,32,76,0.5)';
        g.beginPath(); g.ellipse(x + ox, y + oy, 6.5 * u * sc, 3.6 * u * sc, ang, 0, TAU); g.fill();
      }
    };
    prints([[W * 0.12, H * 1.02], [W * 0.2, H * 0.86], [FX - RX * 1.12, FY + 6 * u]], 22);
    prints([[W * 0.96, H * 0.95], [W * 0.84, H * 0.82], [FX + RX * 1.1, FY + RY * 0.4]], 18);

    // the big pines framing the scene
    const frame = [[-0.03, 1.04, 0.95], [0.07, 1.08, 0.8], [0.13, 1.1, 0.55], [1.02, 1.05, 0.92], [0.94, 1.09, 0.78], [0.885, 1.12, 0.5]];
    for (const [fx, fb, fh] of frame) pine(g, fx * W, fb * H, fh * H, fh * H * 0.42, '#081126', '#a9b7ec', R);

    // the brushwork
    dabs(g, W, H, Math.round(W * H / 95), {
      y0: H * 0.3, len: [5, 14], alpha: 0.55, jitter: 16,
      angle: (x, y, r) => (y > gy ? (r() - 0.5) * 0.25 : ((x / (40 * u)) | 0) % 2 ? -0.75 : 0.75),
    });
    return cv;
  }

  function paintVignette() {
    const cv = mk(W, H);
    const g = cv.getContext('2d');
    const gr = g.createRadialGradient(W * 0.5, H * 0.55, Math.min(W, H) * 0.35, W * 0.5, H * 0.55, Math.max(W, H) * 0.78);
    gr.addColorStop(0, 'rgba(4,4,14,0)');
    gr.addColorStop(1, 'rgba(4,4,14,0.62)');
    g.fillStyle = gr;
    g.fillRect(0, 0, W, H);
    return cv;
  }

  function stripFor(lo, hi) {
    const cv = mk(1, 128);
    const g = cv.getContext('2d');
    const gr = g.createLinearGradient(0, 0, 0, 128);
    gr.addColorStop(0, rgb(hi, 0));
    gr.addColorStop(0.45, rgb(hi, 0.35));
    gr.addColorStop(0.8, rgb(lo, 0.85));
    gr.addColorStop(0.93, rgb(lo, 1));
    gr.addColorStop(1, rgb(lo, 0));
    g.fillStyle = gr;
    g.fillRect(0, 0, 1, 128);
    return cv;
  }

  function rebuild() {
    W = c.width; H = c.height;
    u = Math.min(W / 1920, H / 1080);
    FX = W * 0.52; FY = H * 0.79;
    RX = W * 0.22; RY = H * 0.088;
    twinkles.length = 0;
    sky = paintSky();
    land = paintLand();
    vignette = paintVignette();
    aur = mk(Math.ceil(W / 5), Math.ceil(H * 0.66 / 5));
    actx = aur.getContext('2d');
    if (!strips.length) {
      strips.push(stripFor([70, 255, 160], [150, 90, 255]), stripFor([60, 230, 255], [120, 120, 255]), stripFor([150, 255, 140], [255, 90, 190]));
    }
    for (const f of figs.values()) { f.sprite = null; place(f); }
    flakes.length = 0;
    const R = mulberry(99);
    for (let i = 0; i < 150; i++) flakes.push({ x: R() * W, y: R() * H, z: 0.3 + R() * 0.7, p: R() * TAU });
  }

  // ---- people ------------------------------------------------------------------------------
  function place(f) {
    const [dx, row] = SEATS[f.seat];
    const k = Math.abs(dx) / 0.4;
    f.x = FX + dx * W;
    f.y = row < 0 ? FY - H * (0.072 - 0.03 * k * k) : FY + H * (0.105 - 0.035 * k * k);
    const depth = clamp((f.y - (FY - H * 0.075)) / (H * 0.18), 0, 1);   // 0 behind the fire … 1 in front
    f.s = u * (1.1 + 0.4 * depth);
    f.front = row > 0;                                  // we see their backs
    f.side = Math.sign(FX - f.x) || 1;                  // which way the fire is
  }

  function hashStr(s) { let h = 2166136261; for (const ch of s) h = Math.imul(h ^ ch.charCodeAt(0), 16777619); return h >>> 0; }

  // A figure is painted once into two small sprites: as it is, and lit by the fire.
  function paintFigure(f) {
    const S = f.s * Math.min(2, c.dpr || 1);
    const w = 150, h = 170;                             // local box: x −75…75, y −150…20
    const base = mk(w * S, h * S), lit = mk(w * S, h * S);
    const R = mulberry(hashStr(f.id));
    const col = hexRgb(f.color);
    const coat = mix(col, [24, 22, 48], 0.62);
    const coatDark = mix(coat, [8, 8, 20], 0.35);
    const skin = [[232, 176, 137], [196, 140, 100], [150, 100, 70], [245, 200, 160]][(R() * 4) | 0];
    const hasStick = R() < 0.55;
    const draw = (g, isLit) => {
      g.setTransform(S, 0, 0, S, 75 * S, 150 * S);
      // log seat
      g.fillStyle = '#3b2519';
      g.beginPath(); g.roundRect(-44, -12, 88, 15, 7); g.fill();
      g.fillStyle = '#6b4330';
      g.beginPath(); g.ellipse(f.side * 42, -4.5, 5, 7.5, 0, 0, TAU); g.fill();
      // body: a cosy coat / blanket
      g.fillStyle = rgb(f.front ? coatDark : coat);
      g.beginPath();
      g.moveTo(-36, -4);
      g.bezierCurveTo(-40, -30, -32, -58, -21, -64);
      g.quadraticCurveTo(0, -72, 21, -64);
      g.bezierCurveTo(32, -58, 40, -30, 36, -4);
      g.closePath();
      g.fill();
      // arm reaching for the fire, maybe with a marshmallow
      g.strokeStyle = rgb(f.front ? coatDark : coat);
      g.lineWidth = 11; g.lineCap = 'round';
      g.beginPath(); g.moveTo(f.side * 18, -46); g.quadraticCurveTo(f.side * 34, -36, f.side * 40, -26); g.stroke();
      if (hasStick) {
        g.strokeStyle = '#7a5236'; g.lineWidth = 2.4;
        g.beginPath(); g.moveTo(f.side * 38, -24); g.lineTo(f.side * 72, f.front ? -54 : -6); g.stroke();
        g.fillStyle = '#fff4e0';
        g.beginPath(); g.ellipse(f.side * 72, f.front ? -55 : -7, 5, 4, 0.4, 0, TAU); g.fill();
      } else if (!f.front) {
        g.fillStyle = rgb(mix(col, [255, 255, 255], 0.55));
        g.beginPath(); g.roundRect(f.side * 30 - 7, -36, 14, 15, 3); g.fill();
        g.fillStyle = '#4a2a1a';
        g.fillRect(f.side * 30 - 6, -35, 12, 3);
      }
      // scarf
      g.fillStyle = rgb(col);
      g.beginPath(); g.roundRect(-20, -70, 40, 11, 5); g.fill();
      g.beginPath(); g.roundRect(f.side * -14 - 5, -62, 10, 26, 4); g.fill();
      g.fillStyle = rgb(mix(col, [0, 0, 0], 0.25));
      for (let i = 0; i < 3; i++) g.fillRect(f.side * -14 - 5, -55 + i * 7, 10, 2);
      // head
      if (f.front) {
        g.fillStyle = '#2b1d1a';
        g.beginPath(); g.arc(0, -84, 17, 0, TAU); g.fill();
      } else {
        g.fillStyle = rgb(skin);
        g.beginPath(); g.arc(0, -84, 17, 0, TAU); g.fill();
        g.fillStyle = 'rgba(255,120,120,0.45)';
        g.beginPath(); g.arc(-9, -79, 3.6, 0, TAU); g.arc(9, -79, 3.6, 0, TAU); g.fill();
        g.strokeStyle = '#3a2418'; g.lineWidth = 2; g.lineCap = 'round';
        g.beginPath(); g.arc(-6.5, -84, 3, Math.PI * 1.1, Math.PI * 1.9); g.stroke();
        g.beginPath(); g.arc(6.5, -84, 3, Math.PI * 1.1, Math.PI * 1.9); g.stroke();
        g.beginPath(); g.arc(0, -78, 3.5, Math.PI * 0.15, Math.PI * 0.85); g.stroke();
      }
      // beanie with a pom-pom
      g.fillStyle = rgb(col);
      g.beginPath(); g.moveTo(-18, -88); g.bezierCurveTo(-18, -112, 18, -112, 18, -88); g.closePath(); g.fill();
      g.fillStyle = rgb(mix(col, [255, 255, 255], 0.3));
      g.beginPath(); g.roundRect(-19, -92, 38, 8, 4); g.fill();
      g.fillStyle = rgb(mix(col, [255, 255, 255], 0.6));
      g.beginPath(); g.arc(0, -110, 6.5, 0, TAU); g.fill();
      if (isLit) {
        // the fire's light, from where the fire is
        g.setTransform(1, 0, 0, 1, 0, 0);
        g.globalCompositeOperation = 'source-atop';
        const lx = (75 + f.side * 55) * S, ly = (f.front ? 40 : 150) * S;
        const gr = g.createRadialGradient(lx, ly, 0, lx, ly, (f.front ? 120 : 170) * S);
        gr.addColorStop(0, 'rgba(255,170,80,0.95)');
        gr.addColorStop(0.5, 'rgba(255,120,50,0.45)');
        gr.addColorStop(1, 'rgba(255,90,40,0)');
        g.fillStyle = gr;
        g.fillRect(0, 0, w * S, h * S);
        g.globalCompositeOperation = 'source-over';
      }
    };
    draw(base.getContext('2d'), false);
    draw(lit.getContext('2d'), true);
    f.sprite = { base, lit, w, h };
  }

  function drawFigure(f, t) {
    if (!f.sprite) paintFigure(f);
    const a = f.appear;
    if (a <= 0.01) return;
    const s = f.s;
    const hop = Math.max(0, Math.sin(Math.min(1, f.hop) * Math.PI)) * 14 * s;
    const breathe = 1 + 0.018 * Math.sin(t * 1.7 + f.ph);
    const wob = f.giggle > 0 ? Math.sin(t * 28) * 0.05 * f.giggle : 0;
    const x = f.x, y = f.y + (1 - a) * 30 * u - hop;

    // halo while their words are being told
    if (f.glow > 0.02) {
      ctx.globalCompositeOperation = 'lighter';
      ctx.globalAlpha = f.glow * 0.75 * a;
      const r = 120 * s;
      ctx.drawImage(glow(hexRgb(f.color)), x - r, y - 70 * s - r, r * 2, r * 2);
      ctx.globalCompositeOperation = 'source-over';
    }
    // shadow on the snow
    ctx.globalAlpha = 0.35 * a;
    ctx.fillStyle = '#0a0b22';
    ctx.beginPath(); ctx.ellipse(f.x, f.y + 3 * s, 50 * s, 10 * s, 0, 0, TAU); ctx.fill();

    ctx.save();
    ctx.translate(x, y);
    ctx.rotate(wob);
    ctx.scale(1, breathe);
    const { base, lit, w, h } = f.sprite;
    ctx.globalAlpha = a;
    ctx.drawImage(base, -75 * s, -150 * s, w * s, h * s);
    ctx.globalAlpha = a * clamp((f.front ? 0.55 : 0.8) * flick * Math.min(1.25, warmth) + f.glow * 0.3, 0, 1);
    ctx.drawImage(lit, -75 * s, -150 * s, w * s, h * s);
    ctx.restore();

    // name, under them
    ctx.globalAlpha = a;
    const fs = Math.max(11, 17 * s);
    ctx.font = `700 ${fs}px system-ui, -apple-system, "Segoe UI", sans-serif`;
    ctx.textAlign = 'center'; ctx.textBaseline = 'top';
    ctx.lineWidth = 3.5 * s; ctx.strokeStyle = 'rgba(8,8,24,0.85)'; ctx.lineJoin = 'round';
    const label = f.name.length > 14 ? `${f.name.slice(0, 13)}…` : f.name;
    ctx.strokeText(label, f.x, f.y + 12 * s);
    ctx.fillStyle = f.color;
    ctx.fillText(label, f.x, f.y + 12 * s);

    // four little flames for the four words they've picked
    if (showPicks && f.active) {
      for (let i = 0; i < 4; i++) {
        const px = x + (i - 1.5) * 13 * s, py = y - 132 * s;
        const on = i < f.picks;
        if (on) {
          ctx.globalCompositeOperation = 'lighter';
          ctx.globalAlpha = a * (f.done ? 0.75 + 0.25 * Math.sin(t * 5 + i) : 0.9);
          const r = 11 * s;
          ctx.drawImage(glow(f.done ? MID : hexRgb(f.color)), px - r, py - r, r * 2, r * 2);
          ctx.globalCompositeOperation = 'source-over';
          ctx.globalAlpha = a;
          ctx.fillStyle = f.done ? '#ffe7b0' : f.color;
        } else {
          ctx.globalAlpha = a * 0.5;
          ctx.fillStyle = 'rgba(200,205,240,0.5)';
        }
        ctx.beginPath(); ctx.arc(px, py, (on ? 3.6 : 2.6) * s, 0, TAU); ctx.fill();
      }
    }
    ctx.globalAlpha = 1;
  }

  // ---- the fire ------------------------------------------------------------------------------
  const LOGS = [[-0.25, 150, -12, 6], [0.28, 140, 14, 4], [-0.55, 105, -22, 8], [0.6, 110, 20, 6], [0.05, 160, 0, 10]];
  function drawLogs() {
    for (const [ang, len, off, dy] of LOGS) {
      ctx.save();
      ctx.translate(FX + off * u, FY - (12 + dy) * u);
      ctx.rotate(ang);
      const L = len * u, r = 11 * u;
      ctx.fillStyle = '#3a2216';
      ctx.beginPath(); ctx.roundRect(-L / 2, -r, L, r * 2, r); ctx.fill();
      ctx.globalCompositeOperation = 'lighter';
      ctx.strokeStyle = `rgba(255,${120 + 60 * flick | 0},40,${0.55 * flick})`;
      ctx.lineWidth = 2.5 * u;
      ctx.beginPath(); ctx.moveTo(-L * 0.3, r * 0.5); ctx.lineTo(L * 0.05, r * 0.75); ctx.lineTo(L * 0.3, r * 0.5); ctx.stroke();
      ctx.globalCompositeOperation = 'source-over';
      ctx.fillStyle = '#8a6040';
      ctx.beginPath(); ctx.ellipse(L / 2 - r * 0.3, 0, r * 0.45, r * 0.9, 0, 0, TAU); ctx.fill();
      ctx.restore();
    }
  }
  const STONES = Array.from({ length: 13 }, (_, i) => ({ a: (i / 13) * TAU + 0.1, s: 0.8 + ((i * 7919) % 10) / 25 }));
  function drawStones(front) {
    for (const st of STONES) {
      const sy = Math.sin(st.a);
      if ((sy > 0) !== front) continue;
      const x = FX + Math.cos(st.a) * 108 * u, y = FY - 4 * u + sy * 30 * u;
      const lit = 40 + 80 * flick * Math.min(1.3, warmth) * (front ? 0.55 : 1);
      ctx.fillStyle = `rgb(${lit * 0.85 | 0},${lit * 0.62 | 0},${lit * 0.6 | 0})`;
      ctx.beginPath(); ctx.ellipse(x, y, 26 * u * st.s, 17 * u * st.s, 0, 0, TAU); ctx.fill();
      ctx.fillStyle = 'rgba(160,180,240,0.35)';
      ctx.beginPath(); ctx.ellipse(x - 4 * u, y - 9 * u * st.s, 15 * u * st.s, 5 * u * st.s, 0, 0, TAU); ctx.fill();
    }
  }

  // painted flames: opaque teardrops, red outside to gold inside, swaying, with soft light on top
  const FLAMES = [
    { x: 0, w: 50, h: 205, ph: 0 }, { x: -34, w: 38, h: 140, ph: 1.3 }, { x: 36, w: 36, h: 150, ph: 2.6 },
    { x: -60, w: 24, h: 88, ph: 3.7 }, { x: 62, w: 22, h: 84, ph: 4.4 }, { x: -14, w: 26, h: 172, ph: 5.1 }, { x: 18, w: 24, h: 160, ph: 0.7 },
  ];
  function flame(fl, t, k, phase = 0) {
    const tt = t + phase;
    const hgt = fl.h * k * u * (0.84 + 0.11 * Math.sin(tt * 3.3 + fl.ph) + 0.05 * Math.sin(tt * 8.1 + fl.ph * 2)) * Math.min(1.35, 0.6 + warmth * 0.4);
    const w = fl.w * Math.pow(k, 0.65) * u * (0.95 + 0.05 * Math.sin(tt * 2.1 + fl.ph));
    const cx = FX + fl.x * u * (0.85 + 0.15 * warmth);
    const by = FY - (10 + (1 - k) * 10) * u;
    const sway = (Math.sin(tt * 4 + fl.ph) * 13 + Math.sin(tt * 9.3 + fl.ph * 1.7) * 5) * u * (1.15 - k * 0.35);
    ctx.beginPath();
    ctx.moveTo(cx - w, by);
    ctx.bezierCurveTo(cx - w * 1.3, by - hgt * 0.36, cx - w * 0.3 + sway * 0.5, by - hgt * 0.58, cx + sway, by - hgt);
    ctx.bezierCurveTo(cx + w * 0.4 + sway * 0.5, by - hgt * 0.52, cx + w * 1.3, by - hgt * 0.32, cx + w, by);
    ctx.quadraticCurveTo(cx, by + w * 0.35, cx - w, by);
    ctx.fill();
  }
  function drawTongues(t) {
    const tw = tint && tintAmt > 0 ? Math.min(0.55, tintAmt * 0.5) : 0;
    const paint = (base, k, alpha, which = FLAMES) => {
      const col = tw ? mix(base, tint, tw) : base;
      ctx.fillStyle = rgb(col, alpha * 0.5);
      for (const fl of which) flame(fl, t, k, 0.37);        // a feathered second stroke
      ctx.fillStyle = rgb(col, alpha);
      for (const fl of which) flame(fl, t, k);
    };
    paint([214, 64, 26], 1, 0.82);
    paint([255, 132, 36], 0.72, 0.9);
    paint([255, 198, 78], 0.46, 0.92);
    paint([255, 240, 186], 0.22, 0.9, FLAMES.slice(0, 3));
    // light spilling off the flames
    ctx.globalCompositeOperation = 'lighter';
    ctx.globalAlpha = 0.3 * flick;
    const r = 150 * u * Math.min(1.4, 0.7 + warmth * 0.3);
    ctx.drawImage(glow([255, 150, 60]), FX - r, FY - 90 * u - r, r * 2, r * 2);
    ctx.globalAlpha = 1;
    ctx.globalCompositeOperation = 'source-over';
  }

  // ---- shooting stars ----------------------------------------------------------------------
  function shootingStar(col = [235, 245, 255], { big = false } = {}) {
    const dir = look() < 0.5 ? -1 : 1;
    const ang = (0.25 + look() * 0.35);
    const speed = (900 + look() * 700) * u * (big ? 1.2 : 1);
    stars.push({
      x: W * (dir > 0 ? 0.05 + look() * 0.55 : 0.4 + look() * 0.55), y: H * (0.02 + look() * 0.25),
      vx: Math.cos(ang) * speed * dir, vy: Math.sin(ang) * speed, t: 0, life: 0.9 + look() * 0.6,
      len: (140 + look() * 160) * u * (big ? 1.5 : 1), col, w: (big ? 3.2 : 2.2) * u,
    });
    api.onStar?.();
  }

  // ---- the frame -----------------------------------------------------------------------------
  function draw(dt, t) {
    if (c.width !== W || c.height !== H || !sky) rebuild();
    const lowFps = vn.fps && vn.fps < 22;
    ctx.globalAlpha = 1;
    ctx.globalCompositeOperation = 'source-over';
    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = 'high';

    warmth += (1 - warmth) * Math.min(1, dt * 0.35);
    flick = 0.9 + 0.06 * Math.sin(t * 9) * Math.sin(t * 5.3 + 1) + 0.04 * Math.sin(t * 17.3);
    auroraBoost = Math.max(0, auroraBoost - dt * 0.25);
    tintAmt = Math.max(0, tintAmt - dt * 0.45);

    // sky, stars, aurora
    ctx.drawImage(sky, 0, 0, W, H);
    for (const s of twinkles) {
      ctx.globalAlpha = 0.25 + 0.5 * (0.5 + 0.5 * Math.sin(t * s.s + s.p));
      const r = s.r * u * 3.2;
      ctx.drawImage(glow(s.col), s.x * W - r, s.y * H - r, r * 2, r * 2);
    }
    ctx.globalAlpha = 1;
    drawAurora(t);

    starTimer -= dt;
    if (starTimer <= 0) { shootingStar(); starTimer = 3 + look() * 6; }
    ctx.globalCompositeOperation = 'lighter';
    ctx.lineCap = 'round';
    for (let i = stars.length - 1; i >= 0; i--) {
      const s = stars[i];
      s.t += dt;
      if (s.t >= s.life) { stars.splice(i, 1); continue; }
      const a = Math.sin(Math.PI * s.t / s.life);
      const x = s.x + s.vx * s.t, y = s.y + s.vy * s.t;
      const sp = Math.hypot(s.vx, s.vy);
      const tx = x - s.vx / sp * s.len, ty = y - s.vy / sp * s.len;
      const gr = ctx.createLinearGradient(x, y, tx, ty);
      gr.addColorStop(0, rgb(s.col, 0.95 * a));
      gr.addColorStop(1, rgb(s.col, 0));
      ctx.strokeStyle = gr;
      ctx.lineWidth = s.w;
      ctx.beginPath(); ctx.moveTo(x, y); ctx.lineTo(tx, ty); ctx.stroke();
      ctx.globalAlpha = a;
      const r = 16 * u;
      ctx.drawImage(glow(s.col), x - r, y - r, r * 2, r * 2);
      ctx.globalAlpha = 1;
    }
    ctx.globalCompositeOperation = 'source-over';

    // the land
    ctx.drawImage(land, 0, 0, W, H);

    // firelight on the snow
    ctx.globalCompositeOperation = 'lighter';
    const fireCol = tint && tintAmt > 0 ? mix([255, 140, 60], tint, Math.min(1, tintAmt)) : [255, 140, 60];
    const R = W * 0.4 * (0.92 + 0.08 * flick) * Math.min(1.35, 0.8 + warmth * 0.2);
    const wash = ctx.createRadialGradient(FX, FY - 40 * u, 0, FX, FY - 40 * u, R);
    wash.addColorStop(0, rgb(fireCol, 0.3 * flick));
    wash.addColorStop(0.4, rgb(fireCol, 0.1 * flick));
    wash.addColorStop(1, rgb(fireCol, 0));
    ctx.fillStyle = wash;
    ctx.fillRect(0, 0, W, H);
    ctx.save();
    ctx.translate(FX, FY);
    ctx.scale(1, 0.32);
    const pool = ctx.createRadialGradient(0, 0, 0, 0, 0, RX * 1.25);
    pool.addColorStop(0, rgb(fireCol, 0.42 * flick));
    pool.addColorStop(0.55, rgb(fireCol, 0.14 * flick));
    pool.addColorStop(1, rgb(fireCol, 0));
    ctx.fillStyle = pool;
    ctx.beginPath(); ctx.arc(0, 0, RX * 1.25, 0, TAU); ctx.fill();
    ctx.restore();
    ctx.globalCompositeOperation = 'source-over';

    if (tent) {
      ctx.globalCompositeOperation = 'lighter';
      ctx.globalAlpha = 0.32 + 0.06 * Math.sin(t * 3.3) * Math.sin(t * 1.7);
      ctx.drawImage(glow([255, 160, 70]), tent.x - tent.r, tent.y - tent.r, tent.r * 2, tent.r * 2);
      ctx.globalAlpha = 1;
      ctx.globalCompositeOperation = 'source-over';
    }

    // smoke drifting up behind everything near the fire
    smokeAcc += dt * 3.5;
    while (smokeAcc > 1) {
      smokeAcc--;
      smoke.push({ x: FX + (look() - 0.5) * 60 * u, y: FY - 220 * u * Math.min(1.4, warmth), vx: (look() * 30 - 8) * u, vy: -(30 + look() * 25) * u, life: 1, r: (30 + look() * 30) * u });
    }
    for (let i = smoke.length - 1; i >= 0; i--) {
      const s = smoke[i];
      s.life -= dt * 0.11;
      if (s.life <= 0) { smoke.splice(i, 1); continue; }
      s.x += (s.vx + Math.sin(t * 0.6 + s.r) * 10 * u) * dt; s.y += s.vy * dt; s.r += 16 * u * dt;
      ctx.globalAlpha = 0.07 * s.life;
      ctx.drawImage(glow([110, 105, 135]), s.x - s.r, s.y - s.r, s.r * 2, s.r * 2);
    }
    ctx.globalAlpha = 1;

    // people behind the fire, the fire, people in front
    const list = [...figs.values()];
    for (const f of list) {
      f.appear = clamp(f.appear + dt * (f.leaving ? -1.2 : 1.4), 0, 1);
      f.glow = Math.max(0, f.glow - dt * 0.6);
      f.hop = f.hop > 0 && f.hop < 1 ? f.hop + dt * 2.6 : 0;
      f.giggle = Math.max(0, f.giggle - dt * 0.8);
      if (f.leaving && f.appear <= 0) { figs.delete(f.id); if (seatTaken[f.seat] === f.id) seatTaken[f.seat] = null; }
    }
    list.sort((a, b) => a.y - b.y);
    for (const f of list) if (f.y <= FY) drawFigure(f, t);

    drawStones(false);
    ctx.globalCompositeOperation = 'lighter';
    ctx.globalAlpha = 0.45;
    const core = 150 * u * Math.min(1.5, 0.7 + warmth * 0.35) * flick;
    ctx.drawImage(glow([255, 120, 40]), FX - core, FY - 30 * u - core, core * 2, core * 2);
    ctx.globalAlpha = 1;
    ctx.globalCompositeOperation = 'source-over';
    drawLogs();
    drawTongues(t);

    // flame particles
    ctx.globalCompositeOperation = 'lighter';
    const spread = (50 + 30 * warmth) * u;
    flameAcc += dt * (lowFps ? 25 : 45) * (0.6 + warmth * 0.5);
    while (flameAcc > 1) {
      flameAcc--;
      const off = (look() + look() - 1) * spread;
      flames.push({
        x: FX + off * 0.8, y: FY - 90 * u, vx: -off * 0.3 + (look() - 0.5) * 30 * u,
        vy: -(150 + look() * 130) * u * (0.75 + warmth * 0.35) * (1 - Math.abs(off) / spread * 0.5),
        life: 1, decay: 1.3 + look() * 0.8, size: (28 + look() * 30) * u * (0.8 + warmth * 0.25),
        tint: tint && look() < tintAmt * 0.6 ? tint : null,
      });
    }
    for (let i = flames.length - 1; i >= 0; i--) {
      const f = flames[i];
      f.life -= dt * f.decay;
      if (f.life <= 0) { flames.splice(i, 1); continue; }
      f.x += (f.vx + Math.sin(t * 6 + f.y * 0.02) * 26 * u) * dt; f.y += f.vy * dt; f.vx *= 0.96;
      ctx.globalAlpha = 0.2 * Math.min(1, f.life * 2);
      const sz = f.size * (0.35 + f.life * 0.65);
      ctx.drawImage(glow(f.tint && f.life < 0.75 ? f.tint : fireColor(f.life)), f.x - sz / 2, f.y - sz / 2, sz, sz);
    }
    // embers
    emberAcc += dt * (4 + warmth * 7);
    while (emberAcc > 1) {
      emberAcc--;
      sparks.push({ x: FX + (look() - 0.5) * 110 * u, y: FY - 50 * u, vx: (look() - 0.5) * 80 * u, vy: -(120 + look() * 160) * u, life: 1 + look() * 1.6, col: MID });
    }
    for (let i = sparks.length - 1; i >= 0; i--) {
      const s = sparks[i];
      s.life -= dt;
      if (s.life <= 0 || s.y < -20) { sparks.splice(i, 1); continue; }
      s.vx += Math.sin(t * 3 + i) * 40 * u * dt; s.vy += 30 * u * dt; s.vy *= 0.995;
      s.x += s.vx * dt; s.y += s.vy * dt;
      ctx.globalAlpha = Math.min(1, s.life);
      const r = 6 * u;
      ctx.drawImage(glow(s.col), s.x - r, s.y - r, r * 2, r * 2);
      ctx.drawImage(glow(HOT), s.x - r * 0.35, s.y - r * 0.35, r * 0.7, r * 0.7);
    }
    ctx.globalAlpha = 1;
    ctx.globalCompositeOperation = 'source-over';

    drawStones(true);
    for (const f of list) if (f.y > FY) drawFigure(f, t);

    // logs tossed on by phones
    for (let i = logsFlying.length - 1; i >= 0; i--) {
      const L = logsFlying[i];
      L.t += dt;
      const p = Math.min(1, L.t / L.dur);
      const x = lerp(L.x0, FX, p), y = lerp(L.y0, FY - 30 * u, p) - Math.sin(p * Math.PI) * H * 0.18;
      ctx.save();
      ctx.translate(x, y);
      ctx.rotate(L.spin * L.t);
      ctx.fillStyle = '#5a3824';
      ctx.beginPath(); ctx.roundRect(-38 * u, -8 * u, 76 * u, 16 * u, 8 * u); ctx.fill();
      ctx.fillStyle = '#b48455';
      ctx.beginPath(); ctx.ellipse(36 * u, 0, 4 * u, 7 * u, 0, 0, TAU); ctx.fill();
      ctx.restore();
      if (p >= 1) {
        logsFlying.splice(i, 1);
        flare(0.35);
        burst(26, L.col);
        api.onLogLand?.();
      }
    }

    // motes: a word travelling from its picker up into the tale
    ctx.globalCompositeOperation = 'lighter';
    for (let i = motes.length - 1; i >= 0; i--) {
      const m = motes[i];
      m.t += dt;
      const p = Math.min(1, m.t / m.dur);
      const e = p * p * (3 - 2 * p);
      const x = lerp(m.x0, m.x1, e) + Math.sin(p * Math.PI) * m.bend, y = lerp(m.y0, m.y1, e);
      m.trail.push([x, y]);
      if (m.trail.length > 14) m.trail.shift();
      m.trail.forEach(([tx, ty], k) => {
        ctx.globalAlpha = (k / m.trail.length) * 0.6 * (1 - Math.max(0, p - 0.85) / 0.15);
        const r = (4 + k * 0.9) * u;
        ctx.drawImage(glow(m.col), tx - r, ty - r, r * 2, r * 2);
      });
      if (p >= 1) motes.splice(i, 1);
    }
    ctx.globalAlpha = 1;
    ctx.globalCompositeOperation = 'source-over';

    // snowfall
    const wind = Math.sin(t * 0.2) * 14 * u;
    ctx.fillStyle = '#eef2ff';
    const nFlakes = lowFps ? 60 : flakes.length;
    for (let i = 0; i < nFlakes; i++) {
      const f = flakes[i];
      f.y += (12 + f.z * 26) * u * dt;
      f.x += (wind * f.z + Math.sin(t * 0.8 + f.p) * 8 * u) * dt;
      if (f.y > H + 5) { f.y = -5; f.x = look() * W; }
      if (f.x < -5) f.x += W + 10; else if (f.x > W + 5) f.x -= W + 10;
      ctx.globalAlpha = 0.25 + f.z * 0.55;
      ctx.beginPath(); ctx.arc(f.x, f.y, (0.8 + f.z * 2.2) * u, 0, TAU); ctx.fill();
    }
    ctx.globalAlpha = 1;
    ctx.drawImage(vignette, 0, 0, W, H);
  }

  function drawAurora(t) {
    const aw = aur.width, ah = aur.height;
    actx.globalCompositeOperation = 'source-over';
    actx.clearRect(0, 0, aw, ah);
    actx.globalCompositeOperation = 'lighter';
    const boost = 1 + auroraBoost * 0.9;
    const curtains = [
      { y0: 0.42, amp: 0.1, h: 0.42, f1: 2.1, f2: 5.3, s1: 0.11, s2: 0.17, ph: 0, strip: 0, a: 0.5 },
      { y0: 0.58, amp: 0.08, h: 0.34, f1: 3.3, f2: 7.1, s1: -0.08, s2: 0.21, ph: 2, strip: 1, a: 0.36 },
      { y0: 0.3, amp: 0.07, h: 0.3, f1: 1.6, f2: 4.2, s1: 0.06, s2: -0.13, ph: 4, strip: 2, a: 0.28 },
    ];
    for (const cu of curtains) {
      const strip = strips[cu.strip];
      for (let x = 0; x < aw; x++) {
        const nx = x / aw;
        const base = (cu.y0 + cu.amp * Math.sin(nx * cu.f1 * TAU * 0.5 + t * cu.s1 * TAU + cu.ph) + cu.amp * 0.5 * Math.sin(nx * cu.f2 * TAU * 0.5 - t * cu.s2 * TAU)) * ah;
        const hh = cu.h * ah * (0.7 + 0.3 * Math.sin(nx * 9 + t * 0.5 + cu.ph));
        let k = (0.5 + 0.5 * Math.sin(nx * 7.1 + t * 0.35 + cu.ph)) * (0.55 + 0.45 * Math.sin(nx * 3.3 - t * 0.22 + cu.ph * 1.3));
        k *= 0.8 + 0.2 * Math.sin(nx * 80 + t * 2.4 + cu.ph);
        k *= Math.min(1, nx * 6, (1 - nx) * 6);
        actx.globalAlpha = clamp(k * cu.a * boost, 0, 1);
        actx.drawImage(strip, x, base - hh, 1.6, hh);
      }
    }
    ctx.globalCompositeOperation = 'lighter';
    ctx.globalAlpha = 0.85;
    ctx.drawImage(aur, 0, 0, W, H * 0.66);
    ctx.globalAlpha = 1;
    ctx.globalCompositeOperation = 'source-over';
  }

  function flare(k) { warmth = Math.min(2, warmth + k); }
  function burst(n, col = MID) {
    for (let i = 0; i < n; i++) {
      sparks.push({ x: FX + (look() - 0.5) * 60 * u, y: FY - 40 * u, vx: (look() - 0.5) * 420 * u, vy: -(200 + look() * 380) * u, life: 0.8 + look() * 1.3, col });
    }
  }

  // ---- the public face -------------------------------------------------------------------------
  Object.assign(api, {
    draw,
    get fire() { return { x: FX, y: FY, u }; },
    join(p) {
      const old = figs.get(p.id);
      if (old) { old.leaving = false; return; }
      let seat = seatTaken.indexOf(null);
      if (seat < 0) seat = figs.size % SEATS.length;
      seatTaken[seat] = p.id;
      const f = { id: p.id, name: p.name, color: p.color, seat, appear: 0, glow: 0, hop: 0, giggle: 0, ph: look() * TAU, picks: 0, done: false, active: true, leaving: false, sprite: null };
      if (W) place(f);
      figs.set(p.id, f);
    },
    leave(id) { const f = figs.get(id); if (f) f.leaving = true; },
    setPicks(id, n, done, active = true) { const f = figs.get(id); if (f) { f.picks = n; f.done = done; f.active = active; } },
    showPicks(on) { showPicks = on; },
    /** The spot above someone's head, for motes and logs. */
    headOf(id) {
      const f = figs.get(id);
      if (!f) return { x: FX, y: FY - 120 * u };
      return { x: f.x, y: f.y - 100 * f.s };
    },
    /** Their word is being told: they glow, hop, and a mote flies up to it. */
    credit(id, x, y, color) {
      const f = figs.get(id);
      const from = f ? { x: f.x, y: f.y - 100 * f.s } : { x: FX, y: FY - 140 * u };
      if (f) { f.glow = 1; f.hop = 0.001; }
      motes.push({ x0: from.x, y0: from.y, x1: x, y1: y, t: 0, dur: 0.75, bend: (look() - 0.5) * 160 * u, col: hexRgb(color), trail: [] });
    },
    tossLog(id, color) {
      const f = figs.get(id);
      const from = f ? { x: f.x, y: f.y - 60 * f.s } : { x: look() < 0.5 ? 0 : W, y: H * 0.8 };
      logsFlying.push({ x0: from.x, y0: from.y, t: 0, dur: 0.75, spin: (look() < 0.5 ? -1 : 1) * (5 + look() * 4), col: hexRgb(color ?? '#ffaa55') });
      if (f) f.hop = 0.001;
    },
    react(emoji, player) {
      const r = REACT[emoji] ?? { star: [255, 220, 170] };
      shootingStar(r.star, { big: true });
      if (r.flare) { flare(r.flare); burst(30); }
      if (r.tint) { tint = r.tint; tintAmt = 0.9; }
      if (r.aurora) auroraBoost = Math.min(1.5, auroraBoost + r.aurora);
      if (r.shower) for (let i = 1; i < r.shower; i++) setTimeout(() => shootingStar(r.star), i * 180);
      if (r.sparks) burst(r.sparks, [255, 210, 120]);
      if (r.giggle) for (const f of figs.values()) f.giggle = Math.max(f.giggle, player && f.id === player.id ? 1.4 : 0.6);
      if (player) { const f = figs.get(player.id); if (f) f.hop = 0.001; }
    },
    shower(n = 6, col) { for (let i = 0; i < n; i++) setTimeout(() => shootingStar(col ?? [235, 245, 255], { big: i % 2 === 0 }), i * 260); },
    flare(k = 0.5) { flare(k); burst(Math.round(k * 50)); },
    glowAll() { for (const f of figs.values()) { f.glow = 1; f.hop = 0.001; } },
  });
  return api;
}
