// The New Year's ball: a faceted sphere that hangs on a pole, counts a question down, and lands on the answer.
// Everything is in u (1u = 1% of the 16:9 stage's width); stage.js scales the canvas.

const FACES = (() => {
  // an icosahedron, each face split twice: 320 little panes, like the real one's crystal triangles
  const g = (1 + Math.sqrt(5)) / 2;
  const norm = v => { const l = Math.hypot(...v); return v.map(c => c / l); };
  const V = [[-1, g, 0], [1, g, 0], [-1, -g, 0], [1, -g, 0], [0, -1, g], [0, 1, g], [0, -1, -g], [0, 1, -g], [g, 0, -1], [g, 0, 1], [-g, 0, -1], [-g, 0, 1]].map(norm);
  let tris = [[0, 11, 5], [0, 5, 1], [0, 1, 7], [0, 7, 10], [0, 10, 11], [1, 5, 9], [5, 11, 4], [11, 10, 2], [10, 7, 6], [7, 1, 8],
    [3, 9, 4], [3, 4, 2], [3, 2, 6], [3, 6, 8], [3, 8, 9], [4, 9, 5], [2, 4, 11], [6, 2, 10], [8, 6, 7], [9, 8, 1]].map(t => t.map(i => V[i]));
  const mid = (a, b) => norm(a.map((c, i) => c + b[i]));
  for (let k = 0; k < 2; k++) {
    tris = tris.flatMap(([a, b, c]) => {
      const ab = mid(a, b), bc = mid(b, c), ca = mid(c, a);
      return [[a, ab, ca], [ab, b, bc], [ca, bc, c], [ab, bc, ca]];
    });
  }
  return tris.map((t, i) => ({ t, n: norm(t[0].map((_, k) => t[0][k] + t[1][k] + t[2][k])), phase: (i * 2.399) % 6.283, pane: (i * 7) % 5 }));
})();

const LIGHT = [-0.45, -0.6, 0.66];
const PANES = [[255, 214, 92], [255, 247, 224], [244, 178, 40], [255, 236, 170], [255, 255, 255]];

export function makeBall() {
  const b = { x: 80, y: 14, r: 7, spin: 0.35, turn: 0, text: '', glow: 0.35, pole: null, shown: true, anim: null };

  /** Move (and resize) over ms. ease: 'io' (default), 'fall' (gathers speed, then a small bounce), 'lin'. Resolves when there. */
  b.to = (target, ms, ease = 'io') => new Promise(resolve => {
    b.anim?.resolve();
    const from = {};
    for (const k of Object.keys(target)) from[k] = b[k];
    b.anim = { from, target, ms, t: 0, ease, resolve };
  });
  /** Put it somewhere at once, dropping any move under way. */
  b.set = props => { b.anim?.resolve(); b.anim = null; Object.assign(b, props); };

  const EASE = {
    lin: x => x,
    io: x => (x < 0.5 ? 4 * x ** 3 : 1 - (-2 * x + 2) ** 3 / 2),
    fall: x => (x < 0.7 ? (x / 0.7) ** 2 : 1 - 0.16 * Math.sin(((x - 0.7) / 0.3) * Math.PI)),
  };

  b.step = dt => {
    b.turn += b.spin * dt;
    const a = b.anim;
    if (!a) return;
    a.t = Math.min(1, a.t + (dt * 1000) / a.ms);
    const e = EASE[a.ease](a.t);
    for (const k of Object.keys(a.target)) b[k] = a.from[k] + (a.target[k] - a.from[k]) * e;
    if (a.t >= 1) { b.anim = null; a.resolve(); }
  };

  b.draw = (ctx, time) => {
    if (b.pole) {
      const { x, top, bottom } = b.pole;
      ctx.fillStyle = 'rgba(255, 250, 240, 0.28)';
      ctx.fillRect(x - 0.2, top, 0.4, bottom - top);
      ctx.fillRect(x - 1.6, bottom, 3.2, 0.5);
    }
    if (!b.shown) return;
    const { x, y, r } = b;
    const halo = ctx.createRadialGradient(x, y, r * 0.8, x, y, r * 2.1);
    halo.addColorStop(0, `rgba(255, 220, 120, ${0.55 * b.glow})`);
    halo.addColorStop(1, 'rgba(255, 220, 120, 0)');
    ctx.fillStyle = halo;
    ctx.fillRect(x - r * 2.2, y - r * 2.2, r * 4.4, r * 4.4);
    const cy = Math.cos(b.turn), sy = Math.sin(b.turn), cx = Math.cos(0.38), sx = Math.sin(0.38);
    const rot = ([px, py, pz]) => {
      const x1 = px * cy + pz * sy, z1 = -px * sy + pz * cy;
      return [x1, py * cx - z1 * sx, py * sx + z1 * cx];
    };
    ctx.lineWidth = r * 0.018;
    ctx.strokeStyle = 'rgba(70, 40, 0, 0.4)';
    ctx.lineJoin = 'round';
    for (const f of FACES) {
      const n = rot(f.n);
      if (n[2] <= 0) continue;
      const lit = Math.max(0, n[0] * LIGHT[0] + n[1] * LIGHT[1] + n[2] * LIGHT[2]);
      const twinkle = Math.max(0, Math.sin(time * 2.2 + f.phase)) ** 14;
      const k = Math.min(1, 0.36 + 0.6 * lit + twinkle * 0.5 + b.glow * 0.12);
      const c = PANES[f.pane];
      ctx.fillStyle = `rgb(${(c[0] * k) | 0}, ${(c[1] * k) | 0}, ${(c[2] * k) | 0})`;
      ctx.beginPath();
      f.t.forEach((v, i) => { const p = rot(v); ctx[i ? 'lineTo' : 'moveTo'](x + p[0] * r, y + p[1] * r); });
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
    }
    if (b.text) {
      ctx.font = `${r * (b.text.length > 2 ? 0.8 : 1.15)}px Shrikhand, serif`;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.lineWidth = r * 0.3;
      ctx.strokeStyle = '#2a1600';
      ctx.strokeText(b.text, x, y + r * 0.06);
      ctx.fillStyle = '#fffaf0';
      ctx.fillText(b.text, x, y + r * 0.06);
    }
  };
  return b;
}
