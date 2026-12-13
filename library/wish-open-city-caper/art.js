// Caper City: the cartoon art. Everything is drawn with canvas paths, no images.

export const FONT = '"Trebuchet MS", "Segoe UI", system-ui, sans-serif';
const TAU = Math.PI * 2;

export function shade(hex, f) {
  const m = /^#?([0-9a-f]{6})$/i.exec(hex);
  if (!m) return hex;
  const n = parseInt(m[1], 16);
  const ch = s => Math.max(0, Math.min(255, Math.round(f < 0 ? s * (1 + f) : s + (255 - s) * f)));
  return `rgb(${ch(n >> 16)},${ch((n >> 8) & 255)},${ch(n & 255)})`;
}
export function alpha(hex, a) {
  const n = parseInt(hex.slice(1), 16);
  return `rgba(${n >> 16},${(n >> 8) & 255},${n & 255},${a})`;
}

// ---- glow sprites (made once, drawn additively) --------------------------------------
const glowCache = new Map();
export function glow(color, size = 64) {
  const k = color + size;
  if (glowCache.has(k)) return glowCache.get(k);
  const c = document.createElement('canvas');
  c.width = c.height = size * 2;
  const g = c.getContext('2d');
  const grad = g.createRadialGradient(size, size, 0, size, size, size);
  grad.addColorStop(0, alpha(color, 0.9));
  grad.addColorStop(0.25, alpha(color, 0.45));
  grad.addColorStop(1, alpha(color, 0));
  g.fillStyle = grad;
  g.fillRect(0, 0, size * 2, size * 2);
  glowCache.set(k, c);
  return c;
}
let cone = null;
export function headlightCone() {
  if (cone) return cone;
  cone = document.createElement('canvas');
  cone.width = 170; cone.height = 110;
  const g = cone.getContext('2d');
  const grad = g.createLinearGradient(0, 0, 170, 0);
  grad.addColorStop(0, 'rgba(255,240,190,0.38)');
  grad.addColorStop(1, 'rgba(255,240,190,0)');
  g.fillStyle = grad;
  g.beginPath();
  g.moveTo(0, 46); g.lineTo(170, 0); g.lineTo(170, 110); g.lineTo(0, 64);
  g.closePath();
  g.fill();
  return cone;
}

// ---- vehicles (drawn pointing along +x, centred) ------------------------------------------
export function drawVehicle(g, v, t) {
  if (v.look === 'truck') return drawTruck(g, v, t);
  const L = v.L, Wd = v.Wd;
  const body = v.body;
  // body
  g.fillStyle = shade(body, -0.45);
  g.beginPath(); g.roundRect(-L / 2 - 1, -Wd / 2 - 1, L + 2, Wd + 2, 7); g.fill();
  g.fillStyle = body;
  g.beginPath(); g.roundRect(-L / 2, -Wd / 2, L, Wd, 6); g.fill();
  if (v.look === 'cop') {
    g.fillStyle = '#16161f';
    g.beginPath(); g.roundRect(L * 0.12, -Wd / 2, L * 0.38, Wd, [0, 6, 6, 0]); g.fill();
    g.beginPath(); g.roundRect(-L / 2, -Wd / 2, L * 0.2, Wd, [6, 0, 0, 6]); g.fill();
  }
  // stripe
  if (v.stripe) {
    g.fillStyle = v.stripe;
    g.fillRect(-L / 2 + 2, -2.5, L - 4, 5);
  }
  // glass
  g.fillStyle = '#1a2238';
  g.beginPath(); g.roundRect(L * 0.06, -Wd / 2 + 3, L * 0.17, Wd - 6, 3); g.fill();
  g.beginPath(); g.roundRect(-L * 0.36, -Wd / 2 + 3, L * 0.11, Wd - 6, 3); g.fill();
  // roof
  g.fillStyle = v.look === 'cop' ? '#f2f2f7' : shade(body, 0.18);
  g.beginPath(); g.roundRect(-L * 0.24, -Wd / 2 + 2.5, L * 0.3, Wd - 5, 4); g.fill();
  if (v.stripe) { g.fillStyle = v.stripe; g.fillRect(-L * 0.24, -2.5, L * 0.3, 5); }
  // glass shine
  g.fillStyle = 'rgba(160,200,255,0.35)';
  g.fillRect(L * 0.08, -Wd / 2 + 4, 2, Wd - 8);
  // lights
  g.fillStyle = '#fff6d0';
  g.fillRect(L / 2 - 3, -Wd / 2 + 2, 3, 4);
  g.fillRect(L / 2 - 3, Wd / 2 - 6, 3, 4);
  g.fillStyle = v.braking ? '#ff3b3b' : '#a3172a';
  g.fillRect(-L / 2, -Wd / 2 + 2, 3, 4);
  g.fillRect(-L / 2, Wd / 2 - 6, 3, 4);
  if (v.look === 'cop') {
    const on = Math.floor(t * 8) % 2;
    g.fillStyle = on ? '#ff2a4a' : '#5a1020';
    g.fillRect(-L * 0.1, -Wd / 2 + 2, 5, Wd / 2 - 2);
    g.fillStyle = on ? '#1b3a8a' : '#3a8bff';
    g.fillRect(-L * 0.1, 0, 5, Wd / 2 - 2);
  } else if (v.look === 'taxi') {
    g.fillStyle = '#ffe680';
    g.fillRect(-L * 0.14, -4, 7, 8);
  }
}

function drawTruck(g, v, t) {
  const L = v.L, Wd = v.Wd;
  g.fillStyle = 'rgba(0,0,0,0.5)';
  g.beginPath(); g.roundRect(-L / 2 - 1, -Wd / 2 - 1, L + 2, Wd + 2, 6); g.fill();
  // box
  g.fillStyle = '#fdf6fb';
  g.beginPath(); g.roundRect(-L / 2, -Wd / 2, L * 0.72, Wd, 5); g.fill();
  // cab
  g.fillStyle = v.stripe ?? '#ff8fc7';
  g.beginPath(); g.roundRect(L * 0.22, -Wd / 2 + 1, L * 0.28, Wd - 2, [3, 7, 7, 3]); g.fill();
  g.fillStyle = '#1a2238';
  g.fillRect(L * 0.32, -Wd / 2 + 3, L * 0.09, Wd - 6);
  // candy stripes on the box
  g.fillStyle = v.stripe ?? '#ff8fc7';
  for (let k = 0; k < 4; k++) g.fillRect(-L / 2 + 4 + k * 8, -Wd / 2, 4, Wd);
  // the cone on the roof
  g.save();
  g.translate(-L * 0.08, 0);
  g.rotate(Math.sin(t * 6) * 0.12);
  g.fillStyle = '#e0a458';
  g.beginPath(); g.moveTo(-3, -7); g.lineTo(16, 0); g.lineTo(-3, 7); g.closePath(); g.fill();
  g.fillStyle = '#ff7ab8';
  g.beginPath(); g.arc(-4, 0, 8, 0, TAU); g.fill();
  g.fillStyle = '#fff';
  g.beginPath(); g.arc(-6, -2, 2.5, 0, TAU); g.fill();
  g.restore();
  g.fillStyle = '#fff6d0';
  g.fillRect(L / 2 - 3, -Wd / 2 + 2, 3, 4);
  g.fillRect(L / 2 - 3, Wd / 2 - 6, 3, 4);
}

// ---- loot (drawn upright, as an icon about `s` px across) -----------------------------------
export function drawItem(g, kind, s, t) {
  const r = s / 2;
  g.save();
  if (kind === 'donut') {
    g.fillStyle = '#c98a45';
    g.beginPath(); g.arc(0, 0, r, 0, TAU); g.arc(0, 0, r * 0.36, 0, TAU, true); g.fill();
    g.fillStyle = '#ff6fae';
    g.beginPath();
    for (let k = 0; k <= 24; k++) {
      const a = k / 24 * TAU, rr = r * (0.84 + 0.06 * Math.sin(k * 2.3));
      g.lineTo(Math.cos(a) * rr, Math.sin(a) * rr);
    }
    g.arc(0, 0, r * 0.42, 0, TAU, true);
    g.fill();
    const sp = ['#5ad1ff', '#ffd23f', '#7cff6b', '#ffffff', '#c77dff'];
    g.lineWidth = Math.max(1.5, s * 0.05);
    g.lineCap = 'round';
    for (let k = 0; k < 14; k++) {
      const a = k * 0.45 + 0.3, rr = r * (0.55 + (k % 3) * 0.1);
      g.strokeStyle = sp[k % sp.length];
      g.beginPath();
      g.moveTo(Math.cos(a) * rr, Math.sin(a) * rr);
      g.lineTo(Math.cos(a) * rr + Math.cos(a * 3) * s * 0.07, Math.sin(a) * rr + Math.sin(a * 3) * s * 0.07);
      g.stroke();
    }
    g.fillStyle = 'rgba(255,255,255,0.35)';
    g.beginPath(); g.ellipse(-r * 0.4, -r * 0.5, r * 0.25, r * 0.1, -0.6, 0, TAU); g.fill();
  } else if (kind === 'disco') {
    g.fillStyle = '#b9c2d8';
    g.beginPath(); g.arc(0, 0, r, 0, TAU); g.fill();
    g.save();
    g.beginPath(); g.arc(0, 0, r, 0, TAU); g.clip();
    const n = 6;
    for (let i = -n; i <= n; i++) for (let j = -n; j <= n; j++) {
      const x = i * r / n * 1.7, y = j * r / n * 1.7;
      const b = 0.5 + 0.5 * Math.sin(i * 1.3 + j * 0.7 + t * 6);
      g.fillStyle = `hsl(${(i * 30 + j * 20 + t * 120) % 360},70%,${55 + b * 35}%)`;
      g.fillRect(x - r / n * 0.8, y - r / n * 0.8, r / n * 1.5, r / n * 1.5);
    }
    g.restore();
    g.strokeStyle = 'rgba(255,255,255,0.6)';
    g.lineWidth = 1;
    g.beginPath(); g.arc(0, 0, r, 0, TAU); g.stroke();
    g.fillStyle = '#ddd';
    g.fillRect(-1.5, -r - 6, 3, 6);
    const sp = (Math.sin(t * 7) + 1) / 2;
    star4(g, r * 0.6, -r * 0.6, 3 + sp * 5, '#fff');
  } else if (kind === 'duck') {
    g.fillStyle = '#ffd23f';
    g.beginPath(); g.ellipse(0, r * 0.25, r * 0.95, r * 0.6, 0, 0, TAU); g.fill();
    g.beginPath(); g.moveTo(-r * 0.9, r * 0.1); g.lineTo(-r * 1.05, -r * 0.3); g.lineTo(-r * 0.55, 0); g.fill();
    g.beginPath(); g.arc(r * 0.35, -r * 0.45, r * 0.48, 0, TAU); g.fill();
    g.fillStyle = '#ff8a3a';
    g.beginPath(); g.ellipse(r * 0.85, -r * 0.35, r * 0.28, r * 0.13, 0.15, 0, TAU); g.fill();
    g.fillStyle = '#1a1a26';
    g.beginPath(); g.arc(r * 0.48, -r * 0.58, r * 0.09, 0, TAU); g.fill();
    g.fillStyle = '#f0b000';
    g.beginPath(); g.ellipse(-r * 0.1, r * 0.2, r * 0.45, r * 0.25, 0.3, 0, TAU); g.fill();
    g.fillStyle = 'rgba(255,255,255,0.5)';
    g.beginPath(); g.ellipse(r * 0.2, -r * 0.7, r * 0.15, r * 0.07, -0.4, 0, TAU); g.fill();
  } else if (kind === 'trophy') {
    g.fillStyle = '#e8b923';
    g.beginPath(); g.moveTo(-r * 0.7, -r * 0.8); g.lineTo(r * 0.7, -r * 0.8); g.quadraticCurveTo(r * 0.65, r * 0.2, 0, r * 0.3); g.quadraticCurveTo(-r * 0.65, r * 0.2, -r * 0.7, -r * 0.8); g.fill();
    g.strokeStyle = '#e8b923';
    g.lineWidth = r * 0.16;
    g.beginPath(); g.arc(-r * 0.72, -r * 0.4, r * 0.28, Math.PI * 0.5, Math.PI * 1.5); g.stroke();
    g.beginPath(); g.arc(r * 0.72, -r * 0.4, r * 0.28, -Math.PI * 0.5, Math.PI * 0.5); g.stroke();
    g.fillStyle = '#c99a10';
    g.fillRect(-r * 0.12, r * 0.28, r * 0.24, r * 0.35);
    g.fillStyle = '#7a4b2a';
    g.fillRect(-r * 0.5, r * 0.62, r, r * 0.3);
    g.fillStyle = 'rgba(255,255,255,0.55)';
    g.fillRect(-r * 0.45, -r * 0.7, r * 0.12, r * 0.6);
    star4(g, r * 0.1, -r * 0.35, r * 0.25, '#fff7c0');
  } else if (kind === 'cake') {
    const tiers = [[r * 0.95, r * 0.45, r * 0.38], [r * 0.7, r * 0.0, r * 0.38], [r * 0.45, -r * 0.42, r * 0.36]];
    for (const [hw, y, h] of tiers) {
      g.fillStyle = '#fff5f8';
      g.beginPath(); g.roundRect(-hw, y - h / 2, hw * 2, h, 3); g.fill();
      g.fillStyle = '#ff8fc7';
      g.beginPath();
      g.moveTo(-hw, y - h / 2);
      for (let x = -hw; x <= hw; x += hw / 3) g.quadraticCurveTo(x + hw / 6, y - h / 2 + h * 0.45, x + hw / 3, y - h / 2);
      g.fill();
    }
    g.fillStyle = '#ff4f6a';
    g.beginPath(); g.arc(0, -r * 0.72, r * 0.13, 0, TAU); g.fill();
    g.fillStyle = '#ffd23f';
    g.fillRect(-1, -r * 0.98, 2, r * 0.16);
  } else if (kind === 'mic') {
    g.rotate(-0.5);
    g.fillStyle = '#e8b923';
    g.beginPath(); g.roundRect(-r * 0.16, -r * 0.1, r * 0.32, r * 1.0, r * 0.12); g.fill();
    g.fillStyle = '#d0d4e0';
    g.beginPath(); g.arc(0, -r * 0.42, r * 0.42, 0, TAU); g.fill();
    g.strokeStyle = 'rgba(60,60,80,0.6)';
    g.lineWidth = 1;
    for (let k = -2; k <= 2; k++) {
      g.beginPath(); g.moveTo(-r * 0.4, -r * 0.42 + k * r * 0.14); g.lineTo(r * 0.4, -r * 0.42 + k * r * 0.14); g.stroke();
    }
    g.fillStyle = 'rgba(255,255,255,0.6)';
    g.beginPath(); g.arc(-r * 0.15, -r * 0.6, r * 0.1, 0, TAU); g.fill();
    star4(g, r * 0.5, -r * 0.8, 3 + 3 * (Math.sin(t * 5) + 1) / 2, '#fff');
  } else if (kind === 'truck') {
    g.scale(s / 46, s / 46);
    drawTruck(g, { L: 46, Wd: 22, stripe: '#ff8fc7' }, t);
  }
  g.restore();
}

export function star4(g, x, y, r, color) {
  g.fillStyle = color;
  g.beginPath();
  g.moveTo(x, y - r); g.lineTo(x + r * 0.25, y - r * 0.25); g.lineTo(x + r, y); g.lineTo(x + r * 0.25, y + r * 0.25);
  g.lineTo(x, y + r); g.lineTo(x - r * 0.25, y + r * 0.25); g.lineTo(x - r, y); g.lineTo(x - r * 0.25, y - r * 0.25);
  g.closePath();
  g.fill();
}

export function star5(g, x, y, r, fill, stroke) {
  g.beginPath();
  for (let k = 0; k < 10; k++) {
    const a = -Math.PI / 2 + k * Math.PI / 5, rr = k % 2 ? r * 0.45 : r;
    g.lineTo(x + Math.cos(a) * rr, y + Math.sin(a) * rr);
  }
  g.closePath();
  if (fill) { g.fillStyle = fill; g.fill(); }
  if (stroke) { g.strokeStyle = stroke; g.lineWidth = 1; g.stroke(); }
}

// ---- pedestrians ------------------------------------------------------------------------------
export function drawPed(g, p, t) {
  const hop = p.hop ?? 0;
  const sc = 1 + hop * 0.6;
  g.save();
  g.translate(p.x, p.y);
  // shadow
  g.fillStyle = 'rgba(0,0,0,0.35)';
  g.beginPath(); g.ellipse(hop * 6, hop * 8, 5, 3.5, 0, 0, TAU); g.fill();
  g.translate(0, -hop * 10);
  g.scale(sc, sc);
  g.rotate(p.face);
  if (p.state === 'dive') {
    // stretched out mid-leap, arms forward
    g.fillStyle = p.shirt;
    g.beginPath(); g.ellipse(0, 0, 7, 4.5, 0, 0, TAU); g.fill();
    g.strokeStyle = p.skin;
    g.lineWidth = 2;
    g.beginPath(); g.moveTo(4, -3); g.lineTo(11, -5); g.moveTo(4, 3); g.lineTo(11, 5); g.stroke();
    g.strokeStyle = p.pants;
    g.beginPath(); g.moveTo(-5, -2); g.lineTo(-11, -4); g.moveTo(-5, 2); g.lineTo(-11, 4); g.stroke();
    g.fillStyle = p.skin;
    g.beginPath(); g.arc(6, 0, 3.6, 0, TAU); g.fill();
    g.fillStyle = p.hair;
    g.beginPath(); g.arc(5, 0, 3.2, Math.PI * 0.5, Math.PI * 1.5); g.fill();
  } else {
    const sw = p.state === 'walk' ? Math.sin(p.step) * 3 : 0;
    // legs
    g.strokeStyle = p.pants;
    g.lineWidth = 2.2;
    g.beginPath(); g.moveTo(0, -2); g.lineTo(sw, -2.5); g.moveTo(0, 2); g.lineTo(-sw, 2.5); g.stroke();
    // body
    g.fillStyle = p.shirt;
    g.beginPath(); g.ellipse(0, 0, 3.6, 5.2, 0, 0, TAU); g.fill();
    // arms
    g.strokeStyle = p.skin;
    g.lineWidth = 1.8;
    if (p.state === 'dazed' || p.state === 'shake') {
      const w = Math.sin(t * 18) * 3;
      g.beginPath(); g.moveTo(0, -5); g.lineTo(4 + w, -8); g.moveTo(0, 5); g.lineTo(4 - w, 8); g.stroke();
    } else {
      g.beginPath(); g.moveTo(0, -5); g.lineTo(-sw, -6.5); g.moveTo(0, 5); g.lineTo(sw, 6.5); g.stroke();
    }
    // head
    g.fillStyle = p.skin;
    g.beginPath(); g.arc(0.5, 0, 3.4, 0, TAU); g.fill();
    g.fillStyle = p.hair;
    g.beginPath(); g.arc(-0.3, 0, 3.4, Math.PI * 0.55, Math.PI * 1.45); g.fill();
    if (p.hat) { g.fillStyle = p.hat; g.beginPath(); g.arc(0, 0, 2.6, 0, TAU); g.fill(); }
  }
  g.restore();
  if (p.state === 'dazed') {
    for (let k = 0; k < 3; k++) {
      const a = t * 5 + k * TAU / 3;
      star4(g, p.x + Math.cos(a) * 8, p.y - 9 + Math.sin(a) * 3, 2.5, '#ffe066');
    }
  }
}

// ---- props --------------------------------------------------------------------------------------
export function drawProp(g, p, t) {
  g.save();
  g.translate(p.x, p.y);
  if (p.wobble > 0) g.rotate(Math.sin(t * 40) * p.wobble * 0.3);
  if (p.kind === 'fruit') {
    g.fillStyle = 'rgba(0,0,0,0.35)';
    g.fillRect(-14, -7, 30, 18);
    g.fillStyle = '#7a4b2a';
    g.fillRect(-15, -9, 30, 18);
    const fr = ['#ff8a1a', '#ff3b3b', '#7cff6b', '#ffd23f', '#ff8a1a', '#c77dff'];
    for (let k = 0; k < 10; k++) {
      g.fillStyle = fr[k % fr.length];
      g.beginPath(); g.arc(-11 + (k % 5) * 5.5, -4 + Math.floor(k / 5) * 7, 2.8, 0, TAU); g.fill();
    }
    // striped awning on one side
    for (let k = 0; k < 6; k++) {
      g.fillStyle = k % 2 ? '#fff' : '#ff4f6a';
      g.fillRect(-15 + k * 5, 6, 5, 5);
    }
  } else if (p.kind === 'hydrant') {
    g.fillStyle = 'rgba(0,0,0,0.35)';
    g.beginPath(); g.arc(2, 2, 6, 0, TAU); g.fill();
    g.fillStyle = '#e23b3b';
    g.beginPath(); g.arc(0, 0, 6, 0, TAU); g.fill();
    g.fillStyle = '#ff8080';
    g.beginPath(); g.arc(-1, -1, 3, 0, TAU); g.fill();
    g.fillStyle = '#b02020';
    g.fillRect(-8, -1.5, 16, 3);
  } else if (p.kind === 'cone') {
    g.fillStyle = 'rgba(0,0,0,0.3)';
    g.fillRect(-5, -4, 12, 12);
    g.fillStyle = '#ff7a1a';
    g.fillRect(-6, -6, 12, 12);
    g.fillStyle = '#ff9a3a';
    g.beginPath(); g.arc(0, 0, 4.5, 0, TAU); g.fill();
    g.strokeStyle = '#fff';
    g.lineWidth = 1.5;
    g.beginPath(); g.arc(0, 0, 3, 0, TAU); g.stroke();
  } else if (p.kind === 'trash') {
    g.fillStyle = 'rgba(0,0,0,0.35)';
    g.beginPath(); g.arc(2, 2, 7, 0, TAU); g.fill();
    g.fillStyle = '#5d6b7a';
    g.beginPath(); g.arc(0, 0, 7, 0, TAU); g.fill();
    g.strokeStyle = '#8a98a8';
    g.lineWidth = 1.5;
    g.beginPath(); g.arc(0, 0, 4, 0, TAU); g.stroke();
  } else if (p.kind === 'news') {
    g.fillStyle = 'rgba(0,0,0,0.35)';
    g.fillRect(-5, -5, 12, 12);
    g.fillStyle = '#2f6fd6';
    g.fillRect(-6, -6, 12, 12);
    g.fillStyle = '#e8eef8';
    g.fillRect(-4, -2, 8, 4);
  }
  g.restore();
}

// ---- text helpers ---------------------------------------------------------------------------------
export function outlinedText(g, text, x, y, size, fill, { align = 'center', weight = 900, stroke = 'rgba(10,6,24,0.9)', width } = {}) {
  g.font = `${weight} ${size}px ${FONT}`;
  g.textAlign = align;
  g.textBaseline = 'middle';
  g.lineJoin = 'round';
  g.lineWidth = width ?? Math.max(3, size * 0.22);
  g.strokeStyle = stroke;
  g.strokeText(text, x, y);
  g.fillStyle = fill;
  g.fillText(text, x, y);
}
