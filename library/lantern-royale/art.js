// Lantern Royale: art. Everything is drawn in code and pre-rendered once into small canvases,
// so a frame is mostly drawImage calls (CI renders without a GPU).
const TAU = Math.PI * 2;
const SC = 2; // sprites are rendered at 2× their world size, so they stay crisp when zoomed in

function canvas(w, h) {
  const c = document.createElement('canvas');
  c.width = Math.ceil(w); c.height = Math.ceil(h);
  return c;
}

function shade(hex, k) { // k < 0 darkens, k > 0 lightens
  const n = parseInt(hex.slice(1), 16), f = v => Math.round(k < 0 ? v * (1 + k) : v + (255 - v) * k);
  return `rgb(${f(n >> 16)},${f((n >> 8) & 255)},${f(n & 255)})`;
}

// ---------------------------------------------------------------- glow

const glowCache = new Map();
/** A soft radial glow, 128 px, in one colour. Draw it with 'lighter' or 'destination-out'. */
export function glow(color = '#ffffff') {
  let g = glowCache.get(color);
  if (g) return g;
  g = canvas(128, 128);
  const x = g.getContext('2d'), gr = x.createRadialGradient(64, 64, 0, 64, 64, 64);
  gr.addColorStop(0, color); gr.addColorStop(0.25, color + 'aa'); gr.addColorStop(0.6, color + '33'); gr.addColorStop(1, color + '00');
  x.fillStyle = gr; x.fillRect(0, 0, 128, 128);
  glowCache.set(color, g);
  return g;
}
const solidGlow = (() => { // a hard-centred white glow for punching holes in the darkness
  const g = canvas(128, 128), x = g.getContext('2d'), gr = x.createRadialGradient(64, 64, 0, 64, 64, 64);
  gr.addColorStop(0, 'rgba(255,255,255,1)'); gr.addColorStop(0.45, 'rgba(255,255,255,0.75)'); gr.addColorStop(1, 'rgba(255,255,255,0)');
  x.fillStyle = gr; x.fillRect(0, 0, 128, 128);
  return g;
})();
export { solidGlow };

// ---------------------------------------------------------------- bugs

function eyes(x, r, ex, ey, er, col = '#fff6c8') {
  x.fillStyle = col;
  x.beginPath(); x.arc(ex, -ey, er, 0, TAU); x.arc(ex, ey, er, 0, TAU); x.fill();
}

const DRAW = {
  gnat(x, r, f, T) { // a moth: two pairs of dusty wings
    const flap = f ? 0.55 : 1;
    x.fillStyle = T.color + 'bb';
    for (const s of [-1, 1]) {
      x.beginPath(); x.ellipse(-r * 0.2, s * r * 0.75 * flap, r * 0.75, r * 0.6 * flap, s * 0.5, 0, TAU); x.fill();
      x.beginPath(); x.ellipse(-r * 0.75, s * r * 0.5 * flap, r * 0.45, r * 0.4 * flap, s * 0.9, 0, TAU); x.fill();
    }
    x.fillStyle = '#e9dcff';
    for (const s of [-1, 1]) { x.beginPath(); x.arc(-r * 0.15, s * r * 0.8 * flap, r * 0.16, 0, TAU); x.fill(); }
    x.fillStyle = '#2a1846';
    x.beginPath(); x.ellipse(0, 0, r * 0.75, r * 0.28, 0, 0, TAU); x.fill();
    x.strokeStyle = '#2a1846'; x.lineWidth = r * 0.08;
    x.beginPath(); x.moveTo(r * 0.6, -r * 0.1); x.quadraticCurveTo(r * 1.1, -r * 0.4, r * 1.2, -r * 0.6); x.moveTo(r * 0.6, r * 0.1); x.quadraticCurveTo(r * 1.1, r * 0.4, r * 1.2, r * 0.6); x.stroke();
    eyes(x, r, r * 0.55, r * 0.12, r * 0.1);
  },
  wisp(x, r, f, T) { // a ghost flame with a trailing tail
    const g = x.createLinearGradient(-r * 2, 0, r, 0);
    g.addColorStop(0, T.color + '00'); g.addColorStop(0.6, T.color + 'aa'); g.addColorStop(1, '#e8fdff');
    x.fillStyle = g;
    x.beginPath(); x.moveTo(r, 0);
    x.bezierCurveTo(r, -r * 1.1, -r * 0.6, -r * 0.9, -r * 2, (f ? 0.4 : -0.4) * r);
    x.bezierCurveTo(-r * 0.6, r * 0.9, r, r * 1.1, r, 0); x.fill();
    x.fillStyle = '#0a1830';
    x.beginPath(); x.ellipse(r * 0.35, -r * 0.3, r * 0.14, r * 0.22, 0, 0, TAU); x.ellipse(r * 0.35, r * 0.3, r * 0.14, r * 0.22, 0, 0, TAU); x.fill();
  },
  slime(x, r, f, T) { // a wobbling jelly
    const sq = f ? 1.12 : 0.92;
    x.fillStyle = T.color + 'cc';
    x.beginPath(); x.ellipse(0, r * 0.1, r * sq, r / sq, 0, 0, TAU); x.fill();
    x.strokeStyle = shade(T.color, -0.35); x.lineWidth = r * 0.1; x.stroke();
    x.fillStyle = 'rgba(255,255,255,0.55)';
    x.beginPath(); x.ellipse(-r * 0.35, -r * 0.35, r * 0.28, r * 0.16, -0.6, 0, TAU); x.fill();
    x.fillStyle = '#0d2b1c';
    x.beginPath(); x.arc(-r * 0.25, r * 0.05, r * 0.13, 0, TAU); x.arc(r * 0.25, r * 0.05, r * 0.13, 0, TAU); x.fill();
  },
  slimelet(x, r, f, T) { DRAW.slime(x, r, f, T); },
  beetle(x, r, f, T) { // a shelled beetle, legs scuttling
    x.strokeStyle = '#1b2a12'; x.lineWidth = r * 0.12;
    for (const s of [-1, 1]) for (let k = -1; k <= 1; k++) {
      const sw = (f ? 1 : -1) * k * 0.25;
      x.beginPath(); x.moveTo(k * r * 0.4, s * r * 0.5); x.lineTo(k * r * 0.5 + sw * r, s * r * 1.05); x.stroke();
    }
    x.fillStyle = shade(T.color, -0.25);
    x.beginPath(); x.ellipse(0, 0, r * 0.95, r * 0.75, 0, 0, TAU); x.fill();
    x.fillStyle = T.color;
    x.beginPath(); x.ellipse(-r * 0.05, 0, r * 0.85, r * 0.66, 0, 0, TAU); x.fill();
    x.strokeStyle = shade(T.color, -0.45); x.lineWidth = r * 0.08;
    x.beginPath(); x.moveTo(-r * 0.85, 0); x.lineTo(r * 0.55, 0); x.stroke();
    x.fillStyle = 'rgba(255,255,255,0.35)';
    x.beginPath(); x.ellipse(-r * 0.25, -r * 0.35, r * 0.35, r * 0.12, 0, 0, TAU); x.fill();
    x.fillStyle = '#1b2a12';
    x.beginPath(); x.ellipse(r * 0.8, 0, r * 0.32, r * 0.4, 0, 0, TAU); x.fill();
    eyes(x, r, r * 0.9, r * 0.18, r * 0.09, '#d8ff9a');
  },
  hornet(x, r, f, T) { // striped body, buzzing wings, stinger
    x.fillStyle = 'rgba(220,240,255,0.55)';
    const fl = f ? 0.6 : 1;
    for (const s of [-1, 1]) { x.beginPath(); x.ellipse(-r * 0.1, s * r * 0.7 * fl, r * 0.6, r * 0.3, s * 0.4, 0, TAU); x.fill(); }
    x.fillStyle = '#1a1406';
    x.beginPath(); x.moveTo(-r * 1.35, 0); x.lineTo(-r * 0.8, -r * 0.18); x.lineTo(-r * 0.8, r * 0.18); x.fill();
    x.fillStyle = T.color;
    x.beginPath(); x.ellipse(-r * 0.3, 0, r * 0.65, r * 0.42, 0, 0, TAU); x.fill();
    x.fillStyle = '#1a1406';
    for (const k of [-0.55, -0.15]) x.fillRect(k * r - r * 0.09, -r * 0.42, r * 0.18, r * 0.84);
    x.beginPath(); x.ellipse(r * 0.55, 0, r * 0.38, r * 0.34, 0, 0, TAU); x.fill();
    eyes(x, r, r * 0.7, r * 0.17, r * 0.11, '#ff5a3a');
  },
  spitter(x, r, f, T) { // a bulb with a gaping mouth
    x.fillStyle = shade(T.color, -0.4);
    x.beginPath(); x.arc(0, 0, r, 0, TAU); x.fill();
    x.fillStyle = T.color;
    x.beginPath(); x.arc(-r * 0.08, -r * 0.08, r * 0.86, 0, TAU); x.fill();
    x.fillStyle = shade(T.color, 0.4);
    for (let k = 0; k < 5; k++) { const a = k * TAU / 5; x.beginPath(); x.arc(Math.cos(a) * r * 0.55, Math.sin(a) * r * 0.55, r * 0.12, 0, TAU); x.fill(); }
    x.fillStyle = '#1c2406';
    x.beginPath(); x.ellipse(0, r * 0.25, r * 0.4, (f ? 0.35 : 0.15) * r, 0, 0, TAU); x.fill();
    x.fillStyle = '#1c2406';
    x.beginPath(); x.arc(-r * 0.3, -r * 0.25, r * 0.12, 0, TAU); x.arc(r * 0.3, -r * 0.25, r * 0.12, 0, TAU); x.fill();
  },
  puffball(x, r, f, T) { // a spiky spore pod, ready to burst
    x.fillStyle = shade(T.color, -0.35);
    x.beginPath();
    for (let k = 0; k < 24; k++) { const a = k * TAU / 24, rr = r * (k % 2 ? 0.8 : 1.12); x.lineTo(Math.cos(a) * rr, Math.sin(a) * rr); }
    x.fill();
    x.fillStyle = T.color;
    x.beginPath(); x.arc(0, 0, r * 0.78, 0, TAU); x.fill();
    x.fillStyle = shade(T.color, 0.45);
    for (let k = 0; k < 6; k++) { const a = k * 1.3 + 0.4; x.beginPath(); x.arc(Math.cos(a) * r * 0.45, Math.sin(a) * r * 0.45, r * 0.1, 0, TAU); x.fill(); }
    x.fillStyle = '#3a1500';
    x.beginPath(); x.arc(-r * 0.28, -r * 0.1, r * 0.12, 0, TAU); x.arc(r * 0.28, -r * 0.1, r * 0.12, 0, TAU); x.fill();
    if (f) { x.strokeStyle = '#3a1500'; x.lineWidth = r * 0.08; x.beginPath(); x.arc(0, r * 0.15, r * 0.2, 0.2, Math.PI - 0.2); x.stroke(); }
  },
  brute(x, r, f, T) { // a hulking horned lump with teeth
    x.fillStyle = shade(T.color, -0.45);
    for (const s of [-1, 1]) { x.beginPath(); x.moveTo(s * r * 0.5, -r * 0.6); x.lineTo(s * r * 1.05, -r * 1.25); x.lineTo(s * r * 0.85, -r * 0.45); x.fill(); }
    x.fillStyle = shade(T.color, -0.25);
    x.beginPath(); x.ellipse(0, r * 0.08, r, r * (f ? 0.9 : 0.95), 0, 0, TAU); x.fill();
    x.fillStyle = T.color;
    x.beginPath(); x.ellipse(0, -r * 0.05, r * 0.85, r * 0.78, 0, 0, TAU); x.fill();
    x.fillStyle = '#2a0904';
    x.beginPath(); x.ellipse(0, r * 0.35, r * 0.55, r * 0.22, 0, 0, TAU); x.fill();
    x.fillStyle = '#fff0d8';
    for (let k = -2; k <= 2; k++) { x.beginPath(); x.moveTo(k * r * 0.18 - r * 0.06, r * 0.2); x.lineTo(k * r * 0.18, r * 0.34); x.lineTo(k * r * 0.18 + r * 0.06, r * 0.2); x.fill(); }
    eyes(x, r, 0, r * 0.32, r * 0.11, '#ffe14a');
    x.fillStyle = '#2a0904'; x.fillRect(-r * 0.45, -r * 0.42, r * 0.3, r * 0.08); x.fillRect(r * 0.15, -r * 0.42, r * 0.3, r * 0.08);
  },
  shade(x, r, f, T) { // an elite wraith: tattered hood, a crown of eyes
    x.fillStyle = 'rgba(20,6,40,0.9)';
    x.beginPath(); x.moveTo(0, -r * 1.05);
    x.bezierCurveTo(r * 0.95, -r * 0.9, r * 1.05, r * 0.3, r * 0.9, r * 1.05);
    for (let k = 4; k >= -4; k--) x.lineTo(k * r * 0.22, r * (k % 2 ? 0.75 : 1.05) + (f ? 0.06 : 0) * r);
    x.bezierCurveTo(-r * 1.05, r * 0.3, -r * 0.95, -r * 0.9, 0, -r * 1.05); x.fill();
    x.strokeStyle = T.color; x.lineWidth = r * 0.07; x.stroke();
    x.fillStyle = '#05000c';
    x.beginPath(); x.ellipse(0, -r * 0.2, r * 0.5, r * 0.55, 0, 0, TAU); x.fill();
    x.fillStyle = '#f0c4ff';
    for (let k = 0; k < 5; k++) { const a = -Math.PI / 2 + (k - 2) * 0.42; x.beginPath(); x.arc(Math.cos(a) * r * 0.33, -r * 0.2 + Math.sin(a) * r * 0.33 + r * 0.12, r * 0.07, 0, TAU); x.fill(); }
    x.fillStyle = '#ffffff';
    x.beginPath(); x.arc(-r * 0.15, -r * 0.1, r * 0.08, 0, TAU); x.arc(r * 0.15, -r * 0.1, r * 0.08, 0, TAU); x.fill();
  },
};

/** Pre-render every bug: two animation frames, plus a white silhouette for hit flashes. */
export function bugSprites(BUGS) {
  const out = {};
  for (const [id, T] of Object.entries(BUGS)) {
    const r = T.r, size = r * 2.9 * SC, frames = [];
    for (const white of [false, true]) for (const f of [0, 1]) {
      const c = canvas(size, size), x = c.getContext('2d');
      x.translate(size / 2, size / 2); x.scale(SC, SC);
      // a soft shadow and a halo in the bug's colour
      x.fillStyle = 'rgba(0,0,0,0.35)';
      x.beginPath(); x.ellipse(0, r * 0.85, r * 0.9, r * 0.3, 0, 0, TAU); x.fill();
      DRAW[id](x, r, f, T);
      if (white) { x.globalCompositeOperation = 'source-atop'; x.fillStyle = '#ffffff'; x.fillRect(-size, -size, size * 2, size * 2); }
      frames.push(c);
    }
    out[id] = { frames: frames.slice(0, 2), white: frames.slice(2), size: size / SC };
  }
  return out;
}

// ---------------------------------------------------------------- the ground

/** A 512 px tile of dark moss, stones and grass to fill the field with. */
export function groundTile() {
  const S = 512, c = canvas(S, S), x = c.getContext('2d');
  x.fillStyle = '#0a0d1b'; x.fillRect(0, 0, S, S);
  const wrap = (fn) => { for (const dx of [-S, 0, S]) for (const dy of [-S, 0, S]) fn(dx, dy); };
  for (let i = 0; i < 26; i++) { // moss patches
    const px = Math.random() * S, py = Math.random() * S, r = 30 + Math.random() * 70;
    const col = Math.random() < 0.6 ? '18,44,40' : '30,26,60';
    wrap((dx, dy) => {
      const g = x.createRadialGradient(px + dx, py + dy, 0, px + dx, py + dy, r);
      g.addColorStop(0, `rgba(${col},0.5)`); g.addColorStop(1, `rgba(${col},0)`);
      x.fillStyle = g; x.fillRect(px + dx - r, py + dy - r, r * 2, r * 2);
    });
  }
  for (let i = 0; i < 70; i++) { // pebbles
    const px = Math.random() * S, py = Math.random() * S, r = 1.5 + Math.random() * 4;
    wrap((dx, dy) => {
      x.fillStyle = '#1a1f38'; x.beginPath(); x.ellipse(px + dx, py + dy, r, r * 0.75, 0, 0, TAU); x.fill();
      x.fillStyle = 'rgba(120,130,190,0.12)'; x.beginPath(); x.ellipse(px + dx - r * 0.3, py + dy - r * 0.3, r * 0.4, r * 0.25, 0, 0, TAU); x.fill();
    });
  }
  x.lineCap = 'round';
  for (let i = 0; i < 90; i++) { // grass tufts
    const px = Math.random() * S, py = Math.random() * S;
    wrap((dx, dy) => {
      x.strokeStyle = Math.random() < 0.5 ? '#17352c' : '#1c2a40'; x.lineWidth = 1.5;
      x.beginPath();
      for (let k = -2; k <= 2; k++) { x.moveTo(px + dx + k * 2, py + dy); x.lineTo(px + dx + k * 3.5, py + dy - 7 - Math.abs(k) * -1.5); }
      x.stroke();
    });
  }
  for (let i = 0; i < 18; i++) { // tiny pale flowers
    const px = Math.random() * S, py = Math.random() * S, col = ['#3d4a8a', '#4a3a7a', '#2f6a64'][i % 3];
    wrap((dx, dy) => { x.fillStyle = col; for (let k = 0; k < 5; k++) { const a = k * TAU / 5; x.beginPath(); x.arc(px + dx + Math.cos(a) * 2.2, py + dy + Math.sin(a) * 2.2, 1.4, 0, TAU); x.fill(); } });
  }
  return c;
}

/** Props scattered on the field: glowing mushrooms, rocks, stumps. Each sprite carries its light colour. */
export function propSprites() {
  const make = (w, h, draw) => { const c = canvas(w * SC, h * SC), x = c.getContext('2d'); x.scale(SC, SC); x.translate(w / 2, h / 2); draw(x); return { c, w, h }; };
  const mush = col => make(60, 60, x => {
    const caps = [[-10, 6, 9], [6, 2, 12], [16, 12, 6], [-2, 16, 6]];
    for (const [cx, cy, r] of caps) {
      x.fillStyle = 'rgba(0,0,0,0.35)'; x.beginPath(); x.ellipse(cx, cy + r * 0.9, r * 0.8, r * 0.25, 0, 0, TAU); x.fill();
      x.fillStyle = '#d8d0c0'; x.fillRect(cx - r * 0.18, cy - r * 0.1, r * 0.36, r * 0.9);
      x.fillStyle = col; x.beginPath(); x.ellipse(cx, cy - r * 0.15, r, r * 0.6, 0, Math.PI, TAU); x.fill();
      x.fillStyle = 'rgba(255,255,255,0.6)';
      x.beginPath(); x.arc(cx - r * 0.35, cy - r * 0.45, r * 0.12, 0, TAU); x.arc(cx + r * 0.25, cy - r * 0.55, r * 0.09, 0, TAU); x.fill();
    }
  });
  const rock = (w) => make(w * 2.4, w * 2, x => {
    x.fillStyle = 'rgba(0,0,0,0.4)'; x.beginPath(); x.ellipse(0, w * 0.55, w * 1.05, w * 0.3, 0, 0, TAU); x.fill();
    x.fillStyle = '#20243c';
    x.beginPath(); x.moveTo(-w, w * 0.5); x.lineTo(-w * 0.8, -w * 0.3); x.lineTo(-w * 0.2, -w * 0.7); x.lineTo(w * 0.6, -w * 0.45); x.lineTo(w, w * 0.5); x.fill();
    x.fillStyle = '#2d3354';
    x.beginPath(); x.moveTo(-w * 0.8, -w * 0.3); x.lineTo(-w * 0.2, -w * 0.7); x.lineTo(w * 0.6, -w * 0.45); x.lineTo(w * 0.1, -w * 0.1); x.fill();
    x.fillStyle = '#1b4a3c'; x.beginPath(); x.ellipse(-w * 0.3, -w * 0.45, w * 0.3, w * 0.12, -0.3, 0, TAU); x.fill();
  });
  const stump = make(50, 46, x => {
    x.fillStyle = 'rgba(0,0,0,0.4)'; x.beginPath(); x.ellipse(0, 14, 20, 6, 0, 0, TAU); x.fill();
    x.fillStyle = '#2a1e1a'; x.fillRect(-14, -6, 28, 20);
    for (const s of [-1, 1]) { x.beginPath(); x.moveTo(s * 14, 8); x.lineTo(s * 22, 15); x.lineTo(s * 12, 14); x.fill(); }
    x.fillStyle = '#4a3528'; x.beginPath(); x.ellipse(0, -6, 14, 6, 0, 0, TAU); x.fill();
    x.strokeStyle = '#2a1e1a'; x.lineWidth = 1; x.beginPath(); x.ellipse(0, -6, 8, 3.4, 0, 0, TAU); x.stroke();
  });
  return [
    { ...mush('#4ff2ff'), light: '#4ff2ff' }, { ...mush('#ff6bd6'), light: '#ff6bd6' }, { ...mush('#ffb347'), light: '#ffb347' },
    { ...rock(18) }, { ...rock(26) }, { ...stump },
  ];
}

// ---------------------------------------------------------------- the lantern bearers

/** A hooded bearer in the player's colour, carrying a lantern on the side they face. */
export function drawBearer(x, L, t, r) {
  const moving = Math.hypot(L.mx, L.my) > 0.1, side = L.fx >= 0 ? 1 : -1;
  const bob = moving ? Math.abs(Math.sin(L.walk)) * r * 0.12 : Math.sin(t * 2 + L.bob) * r * 0.03;
  const lean = moving ? L.fx * 0.12 : 0;
  x.save();
  x.translate(L.x, L.y);
  x.fillStyle = 'rgba(0,0,0,0.45)';
  x.beginPath(); x.ellipse(0, r * 0.95, r * 1.05, r * 0.32, 0, 0, TAU); x.fill();
  x.translate(0, -bob); x.rotate(lean);
  const col = L.flash > 0 ? '#ffffff' : L.color;
  // cloak
  x.fillStyle = col;
  x.beginPath();
  x.moveTo(-r * 0.45, -r * 0.6);
  x.quadraticCurveTo(-r * 0.95, r * 0.2, -r * 0.85 - (moving ? Math.sin(L.walk) * r * 0.1 : 0), r * 0.92);
  x.lineTo(r * 0.85 + (moving ? Math.sin(L.walk) * r * 0.1 : 0), r * 0.92);
  x.quadraticCurveTo(r * 0.95, r * 0.2, r * 0.45, -r * 0.6);
  x.closePath(); x.fill();
  x.fillStyle = 'rgba(0,0,0,0.28)';
  x.beginPath(); x.moveTo(-r * 0.8, r * 0.35); x.lineTo(r * 0.8, r * 0.35); x.lineTo(r * 0.86, r * 0.92); x.lineTo(-r * 0.86, r * 0.92); x.fill();
  // hood
  x.fillStyle = col;
  x.beginPath(); x.arc(0, -r * 0.62, r * 0.56, 0, TAU); x.fill();
  x.fillStyle = 'rgba(255,255,255,0.18)';
  x.beginPath(); x.arc(-r * 0.18, -r * 0.82, r * 0.22, 0, TAU); x.fill();
  x.fillStyle = '#0a0612';
  x.beginPath(); x.ellipse(side * r * 0.12, -r * 0.55, r * 0.33, r * 0.3, 0, 0, TAU); x.fill();
  x.fillStyle = '#ffe9a8';
  x.beginPath(); x.arc(side * r * 0.24 - r * 0.1, -r * 0.57, r * 0.07, 0, TAU); x.arc(side * r * 0.24 + r * 0.1, -r * 0.57, r * 0.07, 0, TAU); x.fill();
  x.strokeStyle = 'rgba(0,0,0,0.5)'; x.lineWidth = 1.2;
  x.beginPath(); x.arc(0, -r * 0.62, r * 0.56, 0, TAU); x.stroke();
  // the lantern, swinging
  const sw = moving ? Math.sin(L.walk * 2) * 0.3 : Math.sin(t * 1.5 + L.bob) * 0.08;
  x.translate(side * r * 0.95, -r * 0.05); x.rotate(sw);
  x.strokeStyle = '#2a2230'; x.lineWidth = 1.6;
  x.beginPath(); x.arc(0, -r * 0.45, r * 0.22, Math.PI, TAU); x.stroke();
  x.fillStyle = '#2a2230';
  x.beginPath(); x.moveTo(-r * 0.3, -r * 0.42); x.lineTo(r * 0.3, -r * 0.42); x.lineTo(r * 0.2, -r * 0.3); x.lineTo(-r * 0.2, -r * 0.3); x.fill();
  const fl = 1 + Math.sin(t * 23 + L.bob) * 0.12 + Math.sin(t * 37) * 0.06;
  x.fillStyle = '#ffcf6b'; x.fillRect(-r * 0.24, -r * 0.3, r * 0.48, r * 0.58);
  x.fillStyle = '#fff6d8';
  x.beginPath(); x.ellipse(0, r * 0.02, r * 0.12 * fl, r * 0.22 * fl, 0, 0, TAU); x.fill();
  x.strokeStyle = '#2a2230'; x.lineWidth = 1.3;
  x.strokeRect(-r * 0.24, -r * 0.3, r * 0.48, r * 0.58);
  x.beginPath(); x.moveTo(0, -r * 0.3); x.lineTo(0, r * 0.28); x.stroke();
  x.fillStyle = '#2a2230'; x.fillRect(-r * 0.3, r * 0.28, r * 0.6, r * 0.12);
  x.restore();
}

/** Where the lantern itself hangs, for lights and embers. */
export function lanternPos(L, r) {
  const side = L.fx >= 0 ? 1 : -1;
  return [L.x + side * r * 0.95, L.y - r * 0.05];
}

// ---------------------------------------------------------------- shared layout

const hash = (i, j) => { const s = Math.sin(i * 127.1 + j * 311.7) * 43758.5453; return s - Math.floor(s); };
export const PROP_CELL = 230;
/** The prop (if any) in grid cell (i, j): the same everywhere, so phones and projectors agree. */
export function propAt(PROPS, i, j) {
  const h = hash(i, j);
  if (h < 0.55) return null;
  const k = h < 0.7 ? 3 + ((h * 97) | 0) % 3 : ((h * 131) | 0) % 3; // rocks and stumps, or glowing mushrooms
  return { s: PROPS[k], x: (i + 0.2 + hash(j, i) * 0.6) * PROP_CELL, y: (j + 0.2 + hash(i + 7, j) * 0.6) * PROP_CELL };
}
