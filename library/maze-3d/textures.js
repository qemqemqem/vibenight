// Procedural textures for maze-3d. Everything is drawn on canvases here:
// no image files. Each surface gets a colour map and a matching bump map.
import * as THREE from '/vendor/three.module.min.js';

const clamp = (v, lo = 0, hi = 100) => Math.min(hi, Math.max(lo, v));
const hsl = ([h, s, l]) => `hsl(${h} ${clamp(s)}% ${clamp(l)}%)`;

// A colour near `base` ([h, s, l]) with random spread.
function jitter(base, rand, dh, ds, dl) {
  return [base[0] + (rand() - 0.5) * 2 * dh, base[1] + (rand() - 0.5) * 2 * ds, base[2] + (rand() - 0.5) * 2 * dl];
}

function canvas(w, h) {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  return { c, g: c.getContext('2d', { willReadFrequently: true }), w, h };
}

// Per-pixel brightness noise (keeps the texture tileable).
function grain({ g, w, h }, rand, amount) {
  const img = g.getImageData(0, 0, w, h);
  const d = img.data;
  for (let i = 0; i < d.length; i += 4) {
    const n = (rand() - 0.5) * amount;
    d[i] += n; d[i + 1] += n; d[i + 2] += n;
  }
  g.putImageData(img, 0, 0);
}

// Soft stains, drawn wrapped around the edges so the texture still tiles.
function stains({ g, w, h }, rand, count, rgb, alphaMax, rMin, rMax) {
  for (let i = 0; i < count; i++) {
    const x = rand() * w, y = rand() * h, r = rMin + rand() * (rMax - rMin), a = rand() * alphaMax;
    for (const ox of [-w, 0, w]) {
      for (const oy of [-h, 0, h]) {
        const cx = x + ox, cy = y + oy;
        if (cx + r < 0 || cx - r > w || cy + r < 0 || cy - r > h) continue;
        const gr = g.createRadialGradient(cx, cy, 0, cx, cy, r);
        gr.addColorStop(0, `rgba(${rgb},${a})`);
        gr.addColorStop(1, `rgba(${rgb},0)`);
        g.fillStyle = gr;
        g.fillRect(cx - r, cy - r, 2 * r, 2 * r);
      }
    }
  }
}

// A slab with a lit top edge and a shaded bottom edge.
function bevelRect(g, x, y, w, h, color, r = 3, light = 0.2, dark = 0.3) {
  g.beginPath();
  g.roundRect(x, y, w, h, r);
  g.fillStyle = color;
  g.fill();
  const gr = g.createLinearGradient(0, y, 0, y + h);
  gr.addColorStop(0, `rgba(255,255,255,${light})`);
  gr.addColorStop(0.22, 'rgba(255,255,255,0)');
  gr.addColorStop(0.75, 'rgba(0,0,0,0)');
  gr.addColorStop(1, `rgba(0,0,0,${dark})`);
  g.fillStyle = gr;
  g.fill();
}

// ---- walls: running-bond brick ---------------------------------------------
function brick(theme, rand) {
  const col = canvas(512, 512), bump = canvas(512, 512);
  const rows = 8, cols = 4, mortar = 7;
  const bh = col.h / rows, bw = col.w / cols;
  col.g.fillStyle = theme.mortar;
  col.g.fillRect(0, 0, col.w, col.h);
  bump.g.fillStyle = '#000';
  bump.g.fillRect(0, 0, bump.w, bump.h);
  for (let r = 0; r < rows; r++) {
    const off = (r % 2) * bw / 2;
    for (let i = 0; i < cols; i++) {
      const x0 = i * bw - off;
      const c = hsl(jitter(theme.brick, rand, 5, 8, 8));
      const b = 150 + rand() * 70 | 0;
      for (const x of x0 < 0 ? [x0, x0 + col.w] : [x0]) {
        bevelRect(col.g, x + mortar / 2, r * bh + mortar / 2, bw - mortar, bh - mortar, c);
        bevelRect(bump.g, x + mortar / 2, r * bh + mortar / 2, bw - mortar, bh - mortar, `rgb(${b},${b},${b})`, 5, 0.25, 0.35);
      }
    }
  }
  stains(col, rand, 26, '0,0,0', 0.22, 20, 90);
  stains(col, rand, 10, theme.stainRgb, 0.18, 30, 110);
  grain(col, rand, 26);
  grain(bump, rand, 60);
  return { map: col.c, bump: bump.c };
}

// ---- floor: octagon tiles with small diamond inlays ------------------------
function floor(theme, rand) {
  const col = canvas(512, 512), bump = canvas(512, 512);
  const n = 2, ts = col.w / n, grout = 6, cut = ts * 0.22;
  col.g.fillStyle = theme.grout;
  col.g.fillRect(0, 0, col.w, col.h);
  bump.g.fillStyle = '#000';
  bump.g.fillRect(0, 0, bump.w, bump.h);
  const octagon = (g, x, y, s, c) => {
    g.beginPath();
    g.moveTo(x + c, y); g.lineTo(x + s - c, y); g.lineTo(x + s, y + c); g.lineTo(x + s, y + s - c);
    g.lineTo(x + s - c, y + s); g.lineTo(x + c, y + s); g.lineTo(x, y + s - c); g.lineTo(x, y + c);
    g.closePath();
  };
  for (let i = 0; i < n; i++) {
    for (let j = 0; j < n; j++) {
      const x = i * ts + grout / 2, y = j * ts + grout / 2, s = ts - grout;
      const base = (i + j) % 2 ? theme.tileA : theme.tileB;
      octagon(col.g, x, y, s, cut - grout / 2);
      col.g.fillStyle = hsl(jitter(base, rand, 3, 4, 4));
      col.g.fill();
      // a soft sheen across each tile
      const gr = col.g.createLinearGradient(x, y, x + s, y + s);
      gr.addColorStop(0, 'rgba(255,255,255,0.12)');
      gr.addColorStop(0.5, 'rgba(255,255,255,0)');
      gr.addColorStop(1, 'rgba(0,0,0,0.14)');
      col.g.fillStyle = gr;
      col.g.fill();
      octagon(bump.g, x, y, s, cut - grout / 2);
      bump.g.fillStyle = '#c8c8c8';
      bump.g.fill();
    }
  }
  // diamond inlays where four tiles meet (including the wrapped edges)
  const d = cut - grout * 1.2;
  for (let i = 0; i <= n; i++) {
    for (let j = 0; j <= n; j++) {
      const cx = i * ts, cy = j * ts;
      for (const [g, fill] of [[col.g, hsl(theme.inlay)], [bump.g, '#909090']]) {
        g.beginPath();
        g.moveTo(cx, cy - d); g.lineTo(cx + d, cy); g.lineTo(cx, cy + d); g.lineTo(cx - d, cy);
        g.closePath();
        g.fillStyle = fill;
        g.fill();
      }
    }
  }
  stains(col, rand, 30, '0,0,0', 0.18, 15, 70);
  grain(col, rand, 18);
  grain(bump, rand, 30);
  return { map: col.c, bump: bump.c };
}

// ---- ceiling: one coffered panel per maze cell -----------------------------
function ceiling(theme, rand) {
  const col = canvas(512, 512), bump = canvas(512, 512);
  const S = col.w, beam = 58;
  // beams, with streaky grain running both ways
  col.g.fillStyle = hsl(theme.beam);
  col.g.fillRect(0, 0, S, S);
  for (let k = 0; k < 220; k++) {
    const l = theme.beam[2] + (rand() - 0.5) * 10;
    col.g.fillStyle = hsl([theme.beam[0], theme.beam[1], l]);
    const t = rand() * beam, len = 40 + rand() * 200, p = rand() * S;
    if (k % 2) {
      col.g.fillRect(p, rand() < 0.5 ? t : S - t, len, 1.5);
    } else {
      col.g.fillRect(rand() < 0.5 ? t : S - t, p, 1.5, len);
    }
  }
  bump.g.fillStyle = '#e0e0e0';
  bump.g.fillRect(0, 0, S, S);
  // recessed panel: two steps down, lit from one side
  const steps = [[beam, 0.22, 0.32], [beam + 22, 0.14, 0.22]];
  steps.forEach(([inset, light, dark], k) => {
    const x = inset, w = S - 2 * inset;
    const c = hsl([theme.panel[0], theme.panel[1], theme.panel[2] - (1 - k) * 6]);
    col.g.fillStyle = c;
    col.g.fillRect(x, x, w, w);
    col.g.fillStyle = `rgba(255,255,255,${light})`;
    col.g.fillRect(x, x, w, 6);
    col.g.fillRect(x, x, 6, w);
    col.g.fillStyle = `rgba(0,0,0,${dark})`;
    col.g.fillRect(x, x + w - 6, w, 6);
    col.g.fillRect(x + w - 6, x, 6, w);
    const b = 140 - k * 50;
    bump.g.fillStyle = `rgb(${b},${b},${b})`;
    bump.g.fillRect(x, x, w, w);
  });
  // a medallion in the middle
  const cx = S / 2, r = 46;
  const gr = col.g.createRadialGradient(cx - 10, cx - 10, 4, cx, cx, r);
  gr.addColorStop(0, hsl([theme.inlay[0], theme.inlay[1], theme.inlay[2] + 22]));
  gr.addColorStop(0.7, hsl(theme.inlay));
  gr.addColorStop(1, hsl([theme.inlay[0], theme.inlay[1], theme.inlay[2] - 15]));
  col.g.fillStyle = gr;
  for (let k = 0; k < 8; k++) {
    // eight petals around a disc
    const a = k * Math.PI / 4;
    col.g.beginPath();
    col.g.ellipse(cx + Math.cos(a) * r * 0.55, cx + Math.sin(a) * r * 0.55, r * 0.42, r * 0.2, a, 0, Math.PI * 2);
    col.g.fill();
  }
  col.g.beginPath();
  col.g.arc(cx, cx, r * 0.42, 0, Math.PI * 2);
  col.g.fill();
  const bg = bump.g.createRadialGradient(cx, cx, 0, cx, cx, r);
  bg.addColorStop(0, '#fff');
  bg.addColorStop(1, 'rgba(90,90,90,1)');
  bump.g.fillStyle = bg;
  bump.g.beginPath();
  bump.g.arc(cx, cx, r, 0, Math.PI * 2);
  bump.g.fill();
  stains(col, rand, 14, '0,0,0', 0.2, 30, 120);
  grain(col, rand, 16);
  grain(bump, rand, 20);
  return { map: col.c, bump: bump.c };
}

// ---- pillars: stacked dressed stone, floor to ceiling ----------------------
function pillar(theme, rand) {
  const col = canvas(128, 512), bump = canvas(128, 512);
  const gap = 5;
  col.g.fillStyle = theme.mortar;
  col.g.fillRect(0, 0, col.w, col.h);
  bump.g.fillStyle = '#000';
  bump.g.fillRect(0, 0, bump.w, bump.h);
  // a plinth at the bottom and a capital at the top, stone blocks between
  const blocks = [[col.h - 46, 46, 1.15], [0, 34, 1.1]];
  let y = 34;
  while (y < col.h - 46) {
    let h = 46 + rand() * 34;
    if (y + h > col.h - 46 - 30) h = col.h - 46 - y;
    blocks.push([y, h, 1]);
    y += h;
  }
  for (const [by, h, lift] of blocks) {
    const c = jitter(theme.pillar, rand, 4, 6, 7);
    c[2] *= lift;
    bevelRect(col.g, gap / 2, by + gap / 2, col.w - gap, h - gap, hsl(c), 4, 0.25, 0.35);
    const b = 150 + rand() * 80 | 0;
    bevelRect(bump.g, gap / 2, by + gap / 2, bump.w - gap, h - gap, `rgb(${b},${b},${b})`, 6, 0.3, 0.4);
  }
  stains(col, rand, 8, '0,0,0', 0.2, 10, 40);
  grain(col, rand, 22);
  grain(bump, rand, 50);
  return { map: col.c, bump: bump.c };
}

// ---- a soft round glow for sprites -----------------------------------------
export function glowTexture() {
  const { c, g } = canvas(128, 128);
  const gr = g.createRadialGradient(64, 64, 0, 64, 64, 64);
  gr.addColorStop(0, 'rgba(255,255,255,1)');
  gr.addColorStop(0.25, 'rgba(255,255,255,0.45)');
  gr.addColorStop(0.6, 'rgba(255,255,255,0.1)');
  gr.addColorStop(1, 'rgba(255,255,255,0)');
  g.fillStyle = gr;
  g.fillRect(0, 0, 128, 128);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

function toTextures({ map, bump }, repeat, anisotropy) {
  const make = (c, srgb) => {
    const t = new THREE.CanvasTexture(c);
    t.wrapS = t.wrapT = THREE.RepeatWrapping;
    t.repeat.set(repeat[0], repeat[1]);
    t.anisotropy = anisotropy;
    if (srgb) t.colorSpace = THREE.SRGBColorSpace;
    return t;
  };
  return { map: make(map, true), bump: make(bump, false) };
}

/**
 * All the textures for one theme.
 * repeats: { wall, floor, ceiling, pillar } as [u, v] texture repeats per face.
 */
export function themeTextures(theme, rand, repeats, anisotropy) {
  return {
    wall: toTextures(brick(theme, rand), repeats.wall, anisotropy),
    floor: toTextures(floor(theme, rand), repeats.floor, anisotropy),
    ceiling: toTextures(ceiling(theme, rand), repeats.ceiling, anisotropy),
    pillar: toTextures(pillar(theme, rand), repeats.pillar, anisotropy),
  };
}
