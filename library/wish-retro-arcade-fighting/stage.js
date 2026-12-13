// The neon rooftop at night: a dithered sky, a striped moon, two layers of skyline with
// flickering neon, the title billboard, rooftop props and a crowd, and a perspective
// neon grid floor. Static layers are pre-rendered once per buffer size; the rest is cheap.
import { drawText, textWidth, hex } from './font.js';
import { FLOOR } from './fighters.js';

export const ARENA_W = 720;
const BACK = 214;            // the rooftop's back edge (floor starts here)
const VANISH = 186;          // horizon of the floor plane, for the grid's perspective

const BAYER = [0, 8, 2, 10, 12, 4, 14, 6, 3, 11, 1, 9, 15, 7, 13, 5];
const SKY = ['#06021a', '#0b0526', '#120832', '#1c0c42', '#2a0f52', '#3e1360', '#581868', '#781c6e', '#a02670', '#cc3470', '#f04a6e'];

function canvas(w, h) {
  const c = document.createElement('canvas');
  c.width = Math.max(1, Math.ceil(w)); c.height = Math.max(1, Math.ceil(h));
  return c;
}
function seeded(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6D2B79F5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export class Stage {
  constructor() { this.bw = 0; this.bh = 0; }

  build(bw, bh) {
    if (bw === this.bw && bh === this.bh) return;
    this.bw = bw; this.bh = bh;
    const rnd = seeded(1211);
    // ---- sky with ordered dithering
    this.sky = canvas(bw, bh);
    {
      const c = this.sky.getContext('2d');
      const img = c.createImageData(bw, bh);
      const u = new Uint32Array(img.data.buffer);
      const cols = SKY.map(h => { const [r, g, b] = hex(h); return (255 << 24 | b << 16 | g << 8 | r) >>> 0; });
      for (let y = 0; y < bh; y++) {
        const v = Math.min(SKY.length - 1.001, (y / 212) ** 1.25 * (SKY.length - 1));
        const i = Math.floor(v), fr = v - i;
        for (let x = 0; x < bw; x++) u[y * bw + x] = BAYER[(y & 3) * 4 + (x & 3)] / 16 < fr ? cols[i + 1] : cols[i];
      }
      c.putImageData(img, 0, 0);
      this.stars = [];
      for (let i = 0; i < 90; i++) {
        const x = Math.floor(rnd() * bw), y = Math.floor(rnd() * 150);
        const b = rnd();
        c.fillStyle = b > 0.85 ? '#ffffff' : b > 0.5 ? '#c8b8ff' : '#7a6aa8';
        c.fillRect(x, y, 1, 1);
        if (b > 0.93) this.stars.push([x, y]);
      }
    }
    // ---- the moon: big, peachy, striped like an old arcade sunset
    this.moon = canvas(80, 80);
    {
      const c = this.moon.getContext('2d');
      const R = 31, cx = 40, cy = 40;
      c.fillStyle = 'rgba(255,120,170,0.10)';
      for (let y = 0; y < 80; y++) for (let x = 0; x < 80; x++) { const d = Math.hypot(x - cx + 0.5, y - cy + 0.5); if (d < R + 8 && d >= R) c.fillRect(x, y, 1, 1); }
      for (let y = -R; y <= R; y++) {
        const rel = y + R;
        if (y > 2 && (y % 7) < 1 + (y - 2) / 7) continue;
        const k = rel / (2 * R);
        const col = [255, Math.round(232 - 150 * k), Math.round(170 - 40 * k)];
        for (let x = -R; x <= R; x++) {
          if (x * x + y * y > R * R) continue;
          const dith = BAYER[((y + 64) & 3) * 4 + ((x + 64) & 3)] / 16;
          const shade = (x + y) / (2 * R) > 0.25 + dith * 0.3 ? 0.88 : 1;
          c.fillStyle = `rgb(${col.map(v => Math.round(v * shade)).join(',')})`;
          c.fillRect(cx + x, cy + y, 1, 1);
        }
      }
      c.fillStyle = 'rgba(200,90,120,0.35)';
      for (const [x, y, r] of [[-10, -14, 4], [8, -8, 3], [-2, -22, 2], [14, -18, 2]]) {
        for (let yy = -r; yy <= r; yy++) for (let xx = -r; xx <= r; xx++) if (xx * xx + yy * yy <= r * r) c.fillRect(cx + x + xx, cy + y + yy, 1, 1);
      }
    }
    // ---- skylines
    const layer = (p, opts) => {
      const w = bw + (ARENA_W + 200) * p + 40;
      const cv = canvas(w, bh);
      const c = cv.getContext('2d');
      const lights = [];
      const signs = [];
      let x = -10;
      while (x < w) {
        const bwid = opts.wMin + Math.floor(rnd() * (opts.wMax - opts.wMin));
        const top = opts.top + Math.floor(rnd() * opts.vary);
        c.fillStyle = opts.color;
        c.fillRect(x, top, bwid, bh - top);
        c.fillStyle = opts.edge;
        c.fillRect(x, top, 1, bh - top);
        c.fillRect(x, top, bwid, 1);
        if (rnd() < 0.3) {   // stepped crown
          const iw = Math.floor(bwid * 0.5), ix = x + Math.floor((bwid - iw) / 2);
          c.fillStyle = opts.color; c.fillRect(ix, top - 6, iw, 6);
          c.fillStyle = opts.edge; c.fillRect(ix, top - 6, iw, 1);
        }
        if (rnd() < 0.45) { const ax = x + Math.floor(bwid / 2); c.fillStyle = opts.edge; c.fillRect(ax, top - 12, 1, 12); lights.push([ax, top - 13]); }
        // windows
        for (let wy = top + 4; wy < bh - 4; wy += opts.wy) {
          for (let wx = x + 3; wx < x + bwid - 3; wx += opts.wx) {
            const r = rnd();
            if (r > opts.lit) continue;
            c.fillStyle = r < opts.lit * 0.15 ? '#ff7ad8' : r < opts.lit * 0.3 ? '#7af0ff' : r < opts.lit * 0.55 ? '#ffd27a' : opts.dim;
            c.fillRect(wx, wy, opts.wsz, 1);
          }
        }
        if (opts.signs && rnd() < 0.5 && bwid > 30) signs.push({ x: x + 4 + Math.floor(rnd() * (bwid - 16)), y: top + 8, text: opts.signs[Math.floor(rnd() * opts.signs.length)], col: ['#ff4fc8', '#4ff0ff', '#ffe04f', '#ff7a3a'][Math.floor(rnd() * 4)], seed: rnd() });
        x += bwid + Math.floor(rnd() * opts.gap);
      }
      return { cv, p, lights, signs };
    };
    this.far = layer(0.22, { wMin: 14, wMax: 40, top: 150, vary: 46, color: '#1b0c3c', edge: '#2c1658', dim: '#3a2470', wx: 4, wy: 5, wsz: 1, lit: 0.18, gap: 4 });
    this.mid = layer(0.48, { wMin: 34, wMax: 72, top: 112, vary: 70, color: '#100620', edge: '#2a1450', dim: '#2e1a54', wx: 5, wy: 6, wsz: 2, lit: 0.3, gap: 18, signs: ['HOTEL', 'BAR', '24H', 'DISCO', 'GLAM', 'NOODLE', 'CLUB', 'LUXE', 'SPA', 'KARAOKE'] });

    // ---- floor grid pattern (one row, repeated cells of 28 px)
    this.grid = canvas(1400, 1);
    {
      const c = this.grid.getContext('2d');
      c.fillStyle = '#ff2fb0';
      for (let x = 0; x < 1400; x += 28) c.fillRect(x, 0, 2, 1);
    }
    this.floorBg = canvas(bw, bh - BACK);
    {
      const c = this.floorBg.getContext('2d');
      const n = bh - BACK;
      for (let y = 0; y < n; y++) {
        const k = y / n;
        const a = [52 - 36 * k, 14 - 8 * k, 70 - 40 * k].map(Math.round);
        c.fillStyle = `rgb(${a.join(',')})`;
        c.fillRect(0, y, bw, 1);
      }
    }
    // ---- the crowd at the back of the roof
    const crnd = seeded(77);
    this.crowd = [];
    for (let x = 30; x < ARENA_W * 0.85 + bw; x += 12 + Math.floor(crnd() * 12)) {
      this.crowd.push({ x, h: 14 + Math.floor(crnd() * 6), hue: Math.floor(crnd() * 4), phase: crnd() * 6, phone: crnd() < 0.35, jump: 0 });
    }
  }

  /** Make a spectator cheer (a reaction came in). Returns where they stand on screen. */
  cheer(r, camX) {
    if (!this.crowd.length) return null;
    // prefer someone on screen
    const vis = this.crowd.filter(s => { const sx = s.x - camX * 0.85; return sx > 8 && sx < this.bw - 8; });
    const pool = vis.length ? vis : this.crowd;
    const s = pool[Math.floor(r * pool.length) % pool.length];
    s.jump = 1;
    return [s.x - camX * 0.85, BACK - s.h - 4];
  }

  draw(c, camX, t, beat, hype) {
    const bw = this.bw, bh = this.bh;
    c.drawImage(this.sky, 0, 0);
    // twinkle
    for (let i = 0; i < this.stars.length; i++) {
      const [x, y] = this.stars[i];
      const on = Math.sin(t * 2.3 + i * 1.7) > 0.6;
      if (on) { c.fillStyle = '#ffffff'; c.fillRect(x - 1, y, 3, 1); c.fillRect(x, y - 1, 1, 3); }
    }
    // moon
    c.drawImage(this.moon, Math.round(bw * 0.83 - 40 - camX * 0.05), 22);
    // searchlights
    c.save();
    for (let i = 0; i < 2; i++) {
      const ox = bw * (i ? 0.82 : 0.18) - camX * 0.15, oy = 210;
      const a = -Math.PI / 2 + Math.sin(t * 0.35 + i * 2.2) * 0.55;
      const len = 260, wid = 0.07;
      c.fillStyle = i ? 'rgba(120,240,255,0.07)' : 'rgba(255,120,220,0.07)';
      c.beginPath();
      c.moveTo(ox, oy);
      c.lineTo(ox + Math.cos(a - wid) * len, oy + Math.sin(a - wid) * len);
      c.lineTo(ox + Math.cos(a + wid) * len, oy + Math.sin(a + wid) * len);
      c.closePath();
      c.fill();
    }
    c.restore();
    // far skyline
    this.layerDraw(c, this.far, camX, t, false);
    // haze band
    c.fillStyle = 'rgba(255,70,140,0.10)';
    c.fillRect(0, 178, bw, 30);
    // billboard
    this.billboard(c, camX, t, hype);
    // mid skyline + neon signs
    this.layerDraw(c, this.mid, camX, t, true);
    // rooftop props
    this.props(c, camX, t, beat);
    // floor
    this.floor(c, camX, t);
  }

  layerDraw(c, L, camX, t, signs) {
    const off = Math.round(camX * L.p + 20);
    c.drawImage(L.cv, -off, 0);
    for (let i = 0; i < L.lights.length; i++) {
      const [x, y] = L.lights[i];
      if (((t * 1.2 + i * 0.37) % 2) < 1) { c.fillStyle = '#ff3a4a'; c.fillRect(x - off, y, 1, 1); }
    }
    if (!signs) return;
    for (const s of L.signs) {
      const sx = s.x - off;
      if (sx < -12 || sx > this.bw + 4) continue;
      // flicker now and then
      const fl = Math.sin(t * 13 + s.seed * 40) > 0.97 || (Math.sin(t * 0.7 + s.seed * 9) > 0.92 && Math.sin(t * 31) > 0);
      const chars = [...s.text];
      c.fillStyle = '#08030f';
      c.fillRect(sx - 2, s.y - 2, 9, chars.length * 8 + 3);
      chars.forEach((ch, i) => drawText(c, ch, sx, s.y + i * 8, { color: fl ? '#3a2a4a' : s.col, outline: fl ? null : shadow(s.col) }));
    }
  }

  billboard(c, camX, t, hype) {
    const p = 0.62;
    const W = 188, H = 34;
    const cx = Math.round(this.bw / 2 - camX * p + ((ARENA_W - this.bw) / 2) * p);
    const x = cx - W / 2, y = 62;
    // scaffold legs
    c.fillStyle = '#1e0f3a';
    for (const lx of [x + 20, x + W - 22]) { c.fillRect(lx, y + H, 3, 214 - y - H); c.fillRect(lx - 6, y + H + 20, 15, 2); }
    c.fillStyle = '#2c1a52';
    for (let yy = y + H + 6; yy < 200; yy += 12) { c.fillRect(x + 22, yy, W - 42, 1); }
    // panel
    c.fillStyle = '#0a0418';
    c.fillRect(x, y, W, H);
    c.fillStyle = '#3a2266';
    c.fillRect(x, y, W, 1); c.fillRect(x, y + H - 1, W, 1); c.fillRect(x, y, 1, H); c.fillRect(x + W - 1, y, 1, H);
    // bulbs chasing round the frame
    for (let i = 0; i < 46; i++) {
      const k = i / 46;
      const per = 2 * (W + H);
      let d = k * per, bx, by;
      if (d < W) { bx = x + d; by = y - 2; } else if ((d -= W) < H) { bx = x + W + 1; by = y + d; } else if ((d -= H) < W) { bx = x + W - d; by = y + H + 1; } else { d -= W; bx = x - 2; by = y + H - d; }
      const on = ((i + Math.floor(t * 8)) % 4) === 0;
      c.fillStyle = on ? '#fff3b0' : '#6a4a2a';
      c.fillRect(Math.round(bx), Math.round(by), 1, 1);
    }
    // the title in neon: flicker on the "L" now and then
    const flick = Math.sin(t * 17) > 0.9 && Math.sin(t * 0.9) > 0.4;
    const pink = '#ff4fc8';
    drawText(c, 'HAIR FLIP', cx - 2, y + 5, { scale: 2, color: '#ffd0f0', outline: pink, align: 'center' });
    drawText(c, 'FURY', cx, y + 22, { scale: 1, color: flick ? '#40304a' : '#c8ffff', outline: flick ? null : '#28b8ff', align: 'center' });
    // flame and heart neons either side, glowing with each side's hype
    icon(c, 'flame', x - 18, y + 9, 2, 0.45 + 0.55 * hype[0]);
    icon(c, 'heart', x + W + 4, y + 11, 2, 0.45 + 0.55 * hype[1]);
  }

  props(c, camX, t, beat) {
    const p = 0.85;
    const o = Math.round(camX * p);
    const bw = this.bw;
    // string lights between poles
    const poles = [60, 240, 420, 600, 780];
    c.fillStyle = '#1a0c30';
    for (const px of poles) { const sx = px - o; if (sx > -4 && sx < bw + 4) c.fillRect(sx, 150, 2, BACK - 150); }
    for (let i = 0; i < poles.length - 1; i++) {
      const a = poles[i] - o, b = poles[i + 1] - o;
      if (b < -4 || a > bw + 4) continue;
      for (let x = a; x <= b; x++) {
        const k = (x - a) / (b - a);
        const y = 151 + Math.round(Math.sin(k * Math.PI) * 16);
        c.fillStyle = '#2a1640';
        c.fillRect(x, y, 1, 1);
        if (((x - a) % 9) === 4) {
          const on = ((Math.floor((x + o) / 9) + Math.floor(t * 3)) % 3) !== 0;
          c.fillStyle = on ? ['#ffe07a', '#ff7ad8', '#7af0ff'][Math.floor((x + o) / 9) % 3] : '#3a2a3a';
          c.fillRect(x, y + 1, 1, 2);
        }
      }
    }
    // water tower (left) and an antenna with a dish (right)
    const wx = 30 - o;
    if (wx > -60 && wx < bw) {
      c.fillStyle = '#160a2c';
      c.fillRect(wx + 4, 150, 3, BACK - 150); c.fillRect(wx + 33, 150, 3, BACK - 150);
      c.fillRect(wx, 120, 40, 32);
      c.fillStyle = '#26124a';
      for (let yy = 124; yy < 150; yy += 5) c.fillRect(wx, yy, 40, 1);
      c.fillStyle = '#160a2c';
      c.beginPath(); c.moveTo(wx - 2, 120); c.lineTo(wx + 20, 106); c.lineTo(wx + 42, 120); c.fill();
      drawText(c, '♥', wx + 18, 133, { color: '#ff4fa8', outline: null });
    }
    const ax = ARENA_W * p + bw - 60 - o;
    if (ax > -40 && ax < bw + 40) {
      c.fillStyle = '#160a2c';
      c.fillRect(ax, 120, 2, BACK - 120);
      c.fillRect(ax - 8, 140, 18, 2);
      c.fillRect(ax - 5, 128, 12, 2);
      if (Math.floor(t * 1.4) % 2) { c.fillStyle = '#ff3a4a'; c.fillRect(ax, 118, 2, 2); }
      c.fillStyle = '#1e1038';
      c.beginPath(); c.arc(ax + 14, 170, 10, Math.PI * 0.6, Math.PI * 1.6); c.fill();
    }
    // AC units
    for (const ux of [150, 470, 690]) {
      const sx = ux - o;
      if (sx < -30 || sx > bw) continue;
      c.fillStyle = '#1a0e34'; c.fillRect(sx, 196, 26, 16);
      c.fillStyle = '#2c1a52'; c.fillRect(sx, 196, 26, 1);
      const fan = Math.floor(t * 12) % 2;
      c.fillStyle = '#0c0618'; c.fillRect(sx + 4, 199, 10, 10);
      c.fillStyle = '#3a2a5a'; c.fillRect(sx + 8 + fan, 199, 2 - fan, 10); c.fillRect(sx + 4, 203 + fan, 10, 2 - fan);
    }
    // crowd behind the railing
    for (const s of this.crowd) {
      const sx = Math.round(s.x - o);
      if (sx < -8 || sx > bw + 8) continue;
      s.jump = Math.max(0, s.jump - 0.03);
      const bob = (beat > 0.5 && ((s.phase * 10) | 0) % 2 ? 1 : 0) + Math.round(Math.sin(s.jump * Math.PI) * 6);
      const top = BACK - s.h - bob;
      const body = ['#1a0c30', '#200e3a', '#160a2a', '#241040'][s.hue];
      c.fillStyle = body;
      c.fillRect(sx - 3, top + 5, 7, s.h - 5);
      c.fillRect(sx - 2, top, 5, 5);
      c.fillStyle = s.hue % 2 ? '#ff5cc8' : '#5cf2ff';
      c.fillRect(sx + (s.hue % 2 ? -3 : 3), top + 6, 1, s.h - 8);
      if (s.jump > 0) { c.fillStyle = body; c.fillRect(sx - 5, top - 3, 2, 8); c.fillRect(sx + 4, top - 3, 2, 8); }
      else if (s.phone) {
        const glow = Math.sin(t * 2 + s.phase) > 0;
        c.fillStyle = glow ? '#e8f8ff' : '#7ad0ff';
        c.fillRect(sx + 3, top - 1, 2, 3);
      }
    }
    // railing
    c.fillStyle = '#2a1650';
    c.fillRect(0, BACK - 10, bw, 2);
    c.fillRect(0, BACK - 5, bw, 1);
    for (let x = -(o % 16); x < bw; x += 16) c.fillRect(x, BACK - 10, 2, 10);
    c.fillStyle = '#5cf2ff';
    c.fillRect(0, BACK - 1, bw, 1);
  }

  floor(c, camX, t) {
    const bw = this.bw, bh = this.bh;
    c.drawImage(this.floorBg, 0, BACK);
    const cxw = camX + bw / 2;
    for (let y = BACK; y < bh; y++) {
      const p = (y - VANISH) / (FLOOR - VANISH);
      // horizontal lines where the depth crosses a grid step
      const z = 1 / p, z2 = 1 / ((y + 1 - VANISH) / (FLOOR - VANISH));
      const step = 0.22;
      const fade = Math.min(1, (y - BACK) / 30 + 0.25);
      if (Math.floor(z / step) !== Math.floor(z2 / step) || y === BACK) {
        c.globalAlpha = 0.35 + 0.5 * fade;
        c.fillStyle = '#ff2fb0';
        c.fillRect(0, y, bw, 1);
        c.globalAlpha = 1;
        continue;
      }
      // vertical lines: a slice of the pattern, scaled by depth
      const srcW = bw / p;
      let sx = (cxw - srcW / 2) % 28;
      if (sx < 0) sx += 28;
      c.globalAlpha = 0.25 + 0.6 * fade;
      c.drawImage(this.grid, sx, 0, Math.min(1400 - sx, srcW), 1, 0, y, bw, 1);
      c.globalAlpha = 1;
    }
  }
}

function shadow(col) {
  const [r, g, b] = hex(col);
  return `rgba(${r >> 1},${g >> 2},${b >> 1},0.9)`;
}

// ---- pixel icons: flame and heart ---------------------------------------------------------------
const ICONS = {
  flame: { rows: ['...a...', '..aa...', '..aba..', '.abba..', '.abbba.', 'abbcba.', 'abccbaa', 'abcccba', '.abcba.', '..aaa..'], cols: { a: '#e8281e', b: '#ff8a1e', c: '#ffe86a' } },
  heart: { rows: ['.aa.aa.', 'abbabba', 'abcbbba', 'abbbbba', '.abbba.', '..aba..', '...a...'], cols: { a: '#b0124a', b: '#ff2f78', c: '#ffc0d8' } },
  crown: { rows: ['a.a.a', 'aaaaa', 'abbba'], cols: { a: '#ffd23f', b: '#ff9a1e' } },
};
const iconCache = new Map();
export function icon(c, name, x, y, scale = 1, alpha = 1) {
  const key = `${name}${scale}`;
  let cv = iconCache.get(key);
  if (!cv) {
    const d = ICONS[name];
    cv = canvas(d.rows[0].length * scale + 2, d.rows.length * scale + 2);
    const g = cv.getContext('2d');
    g.fillStyle = '#12061e';
    d.rows.forEach((r, yy) => [...r].forEach((ch, xx) => { if (ch !== '.') g.fillRect(xx * scale, yy * scale, scale + 2, scale + 2); }));
    d.rows.forEach((r, yy) => [...r].forEach((ch, xx) => { if (ch !== '.') { g.fillStyle = d.cols[ch]; g.fillRect(xx * scale + 1, yy * scale + 1, scale, scale); } }));
    iconCache.set(key, cv);
  }
  if (alpha < 1) c.globalAlpha = Math.max(0, alpha);
  c.drawImage(cv, Math.round(x) - 1, Math.round(y) - 1);
  c.globalAlpha = 1;
}
export function iconSize(name, scale = 1) { const d = ICONS[name]; return [d.rows[0].length * scale, d.rows.length * scale]; }
export { BACK, textWidth };
