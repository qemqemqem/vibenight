// Lantern Royale: the phone's own view of the game, centred on your lantern like a survivors game.
// The projector runs the game and sends each phone a snapshot of everything near it ~12 times a second
// (main.js, snapshot()). Here we draw it with the same sprites, interpolate between snapshots, and
// predict your own movement from your finger, so steering feels instant.
import { BUGS } from './data.js';
import { glow, solidGlow, bugSprites, groundTile, propSprites, drawBearer, propAt, PROP_CELL } from './art.js';

const TAU = Math.PI * 2;
const BUG_IDS = Object.keys(BUGS);
const SPR = bugSprites(BUGS);
const PROPS = propSprites();
const WORLD_ACROSS = 470;  // world units across the phone's narrow side
const LR = 15, DRAW_R = LR * 1.25;
const rnd = (a, b) => a + Math.random() * (b - a);
const lerp = (a, b, k) => a + (b - a) * k;

export function startView(cv, input) {
  const ctx = cv.getContext('2d');
  const light = document.createElement('canvas'), lx = light.getContext('2d');
  let pat = null, prev = null, cur = null, interval = 1 / 12;
  const me = { x: 0, y: 0, set: false, walk: 0 };
  const parts = [];
  const walkers = new Map(); // lantern name → walk phase, for the swinging lantern animation

  function onFrame(s) {
    const now = performance.now() / 1000;
    s.at = now;
    if (cur) {
      interval = lerp(interval, Math.min(0.3, Math.max(0.04, now - cur.at)), 0.2);
      // bugs that vanished close by were (almost always) killed: pop them here too
      const ids = new Set(s.B.map(b => b[0]));
      for (const b of cur.B) if (!ids.has(b[0])) {
        const T = BUGS[BUG_IDS[b[1]]];
        for (let i = 0; i < 8 + T.r / 2; i++) { const a = Math.random() * TAU, v = rnd(30, 140); parts.push({ x: b[2], y: b[3], vx: Math.cos(a) * v, vy: Math.sin(a) * v, life: 0.45, max: 0.45, c: i % 2 ? T.color : '#ffffff', s: 3 }); }
      }
    }
    prev = cur; cur = s;
    s.bugMap = new Map(s.B.map(b => [b[0], b]));
    const mine = s.L.find(l => l[8]);
    if (mine && (!me.set || Math.hypot(mine[0] - me.x, mine[1] - me.y) > 200)) { me.x = mine[0]; me.y = mine[1]; me.set = true; }
  }

  let last = performance.now() / 1000;
  function draw() {
    requestAnimationFrame(draw);
    const now = performance.now() / 1000, dt = Math.min(0.1, now - last); last = now;
    const dpr = Math.min(2, devicePixelRatio || 1), r = cv.getBoundingClientRect();
    const W = r.width, H = r.height;
    if (cv.width !== Math.round(W * dpr) || cv.height !== Math.round(H * dpr)) { cv.width = Math.round(W * dpr); cv.height = Math.round(H * dpr); }
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.globalCompositeOperation = 'source-over'; ctx.globalAlpha = 1;
    ctx.fillStyle = '#04050c'; ctx.fillRect(0, 0, W, H);
    if (!cur) return;
    pat ??= ctx.createPattern(groundTile(), 'repeat');
    const t = now, s = cur;
    // interpolate from the previous snapshot to the latest over one snapshot interval
    const k = prev ? Math.min(1, (now - s.at) / interval) : 1;
    const ip = (a, b) => (a === undefined ? b : lerp(a, b, k));
    const age = now - s.at;

    // your own lantern: move with your finger now, and ease toward where the projector says you are
    const mine = s.L.find(l => l[8]);
    let cx, cy;
    if (mine) {
      const sx = mine[0] + (mine[5] ? input.x * s.spd * Math.min(age, 0.25) : 0), sy = mine[1] + (mine[5] ? input.y * s.spd * Math.min(age, 0.25) : 0);
      me.x += input.x * s.spd * dt; me.y += input.y * s.spd * dt;
      const pull = 1 - Math.exp(-dt * 6);
      me.x += (sx - me.x) * pull; me.y += (sy - me.y) * pull;
      cx = me.x; cy = me.y;
    } else { // spectating: follow whoever the snapshot is centred on
      const pc = prev?.c ?? s.c;
      cx = ip(pc[0], s.c[0]); cy = ip(pc[1], s.c[1]);
      me.set = false;
    }
    const z = Math.min(W, H) / WORLD_ACROSS;
    ctx.save();
    ctx.translate(W / 2, H / 2); ctx.scale(z, z); ctx.translate(-cx, -cy);
    const x0 = cx - W / 2 / z - 30, y0 = cy - H / 2 / z - 30, x1 = cx + W / 2 / z + 30, y1 = cy + H / 2 / z + 30;
    const lights = [];

    ctx.fillStyle = pat; ctx.fillRect(x0, y0, x1 - x0, y1 - y0);
    const props = [];
    for (let i = Math.floor((x0 - 60) / PROP_CELL); i <= Math.floor((x1 + 60) / PROP_CELL); i++)
      for (let j = Math.floor((y0 - 60) / PROP_CELL); j <= Math.floor((y1 + 60) / PROP_CELL); j++) {
        const p = propAt(PROPS, i, j);
        if (!p || Math.hypot(p.x, p.y) > s.A * 1.25) continue;
        props.push(p);
        ctx.drawImage(p.s.c, p.x - p.s.w / 2, p.y - p.s.h / 2, p.s.w, p.s.h);
        if (p.s.light) lights.push([p.x, p.y, 95, 0.6]);
      }
    for (const [x, y, pr] of s.P) { ctx.globalAlpha = 0.7; ctx.fillStyle = '#4a1406'; ctx.beginPath(); ctx.ellipse(x, y, pr, pr * 0.55, 0, 0, TAU); ctx.fill(); lights.push([x, y, pr * 2.2, 0.4]); }
    ctx.globalAlpha = 1;
    for (const [x, y, kind] of s.M) {
      if (kind === 2) { ctx.fillStyle = '#5a3a10'; ctx.fillRect(x - 11, y - 8, 22, 15); ctx.fillStyle = '#ffd23f'; ctx.fillRect(x - 11, y - 8, 22, 4); ctx.fillRect(x - 2, y - 8, 4, 15); lights.push([x, y, 80, 0.8]); }
      else { ctx.fillStyle = kind ? '#ff7f9f' : '#c8ffc0'; ctx.beginPath(); ctx.moveTo(x, y - 5); ctx.lineTo(x + 4, y); ctx.lineTo(x, y + 5); ctx.lineTo(x - 4, y); ctx.fill(); }
    }
    for (const [x, y] of s.G) { ctx.fillStyle = '#c6ff4a'; ctx.beginPath(); ctx.arc(x, y, 6, 0, TAU); ctx.fill(); }

    // bugs, interpolated
    for (const b of s.B) {
      const p = prev?.bugMap.get(b[0]), x = ip(p?.[2], b[2]), y = ip(p?.[3], b[3]);
      const id = BUG_IDS[b[1]], S = SPR[id], T = BUGS[id], f = (Math.sin(t * (T.ai === 'hop' ? 10 : 18) + b[0]) > 0) | 0;
      const img = b[5] && Math.floor(t * 14) % 2 ? S.white[f] : S.frames[f], sz = S.size * 1.2;
      if (T.face) { ctx.save(); ctx.translate(x, y); ctx.rotate(b[4]); ctx.drawImage(img, -sz / 2, -sz / 2, sz, sz); ctx.restore(); }
      else ctx.drawImage(img, x - sz / 2, y - sz / 2, sz, sz);
      if (b[6] >= 0) { const w = T.r * 2; ctx.fillStyle = 'rgba(0,0,0,0.6)'; ctx.fillRect(x - w / 2, y - T.r - 9, w, 4); ctx.fillStyle = T.color; ctx.fillRect(x - w / 2, y - T.r - 9, w * b[6] / 20, 4); }
      if (T.ai === 'elite') lights.push([x, y, 120, 0.35]);
    }

    // lanterns
    const prevL = new Map((prev?.L ?? []).map(l => [l[7], l]));
    const drawn = [];
    for (const l of s.L) {
      const p = prevL.get(l[7]);
      let x = ip(p?.[0], l[0]), y = ip(p?.[1], l[1]);
      if (l[8]) { x = cx; y = cy; }
      drawn.push([x, y, l]);
      if (Math.abs(x - cx) > W / z || Math.abs(y - cy) > H / z) continue;
      const w = (walkers.get(l[7]) ?? 0) + (l[5] ? dt * 11 : 0); walkers.set(l[7], w);
      const color = s.K[l[2]], moving = l[8] ? Math.hypot(input.x, input.y) > 0.1 : l[5];
      const fx = l[8] && Math.abs(input.x) > 0.1 ? Math.sign(input.x) : l[4];
      drawBearer(ctx, { x, y, mx: moving ? fx : 0, my: 0, fx, walk: w, bob: l[7].length, flash: l[6] ? 1 : 0, color }, t, DRAW_R);
      if (l[9]) { ctx.strokeStyle = 'rgba(143,240,255,0.7)'; ctx.lineWidth = 2; ctx.beginPath(); for (let i = 0; i <= 6; i++) { const a = i * TAU / 6 + t * 0.5; ctx.lineTo(x + Math.cos(a) * (LR + 9), y + Math.sin(a) * (LR + 9)); } ctx.stroke(); }
      for (let i = 0; i < l[10]; i++) {
        const a = l[11] + (age * 3.4) + i * TAU / l[10], bx = x + Math.cos(a) * 50, by = y + Math.sin(a) * 50;
        ctx.save(); ctx.translate(bx, by); ctx.rotate(a + Math.PI / 2); ctx.fillStyle = '#d9ccff';
        ctx.beginPath(); ctx.ellipse(-4, 0, 9, 4, 0.5, 0, TAU); ctx.ellipse(4, 0, 9, 4, -0.5, 0, TAU); ctx.fill(); ctx.restore();
      }
      lights.push([x + fx * DRAW_R * 0.95, y, 250, 1]);
    }

    // darkness, with light burned through it
    const ls = 0.5, lw = Math.ceil(W * ls), lh = Math.ceil(H * ls);
    if (light.width !== lw || light.height !== lh) { light.width = lw; light.height = lh; }
    lx.globalCompositeOperation = 'source-over'; lx.globalAlpha = 1; lx.clearRect(0, 0, lw, lh);
    lx.fillStyle = 'rgba(3,4,14,0.72)'; lx.fillRect(0, 0, lw, lh);
    lx.globalCompositeOperation = 'destination-out';
    const hole = (x, y, R, a) => { const px = ((x - cx) * z + W / 2) * ls, py = ((y - cy) * z + H / 2) * ls, rr = R * z * ls; lx.globalAlpha = a; lx.drawImage(solidGlow, px - rr, py - rr, rr * 2, rr * 2); };
    for (const [x, y, R, a] of lights) hole(x, y, R, a);
    for (const sp of s.S) hole(sp[0] + sp[2] * age, sp[1] + sp[3] * age, sp[5] ? 70 : 36, 0.6);
    ctx.restore();
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.drawImage(light, 0, 0, W, H);
    ctx.save();
    ctx.translate(W / 2, H / 2); ctx.scale(z, z); ctx.translate(-cx, -cy);

    // glow on top
    ctx.globalCompositeOperation = 'lighter';
    const g = (x, y, R, c, a) => { ctx.globalAlpha = a; ctx.drawImage(glow(c), x - R, y - R, R * 2, R * 2); };
    for (const [x, y, l] of drawn) { const fx = l[8] && Math.abs(input.x) > 0.1 ? Math.sign(input.x) : l[4]; g(x + fx * DRAW_R * 0.95, y, 110, '#ff9a3a', 0.35); g(x + fx * DRAW_R * 0.95, y, 20, '#fff0c0', 0.9); }
    for (const p of props) if (p.s.light) g(p.x, p.y, 46, p.s.light, 0.4);
    for (const [x, y, pr] of s.P) g(x, y, pr * 1.6, '#ff6a1a', 0.5);
    for (const [x, y, kind] of s.M) g(x, y, kind === 2 ? 40 : 14, kind === 1 ? '#ff7f9f' : kind === 2 ? '#ffd23f' : '#9dff9a', 0.6);
    for (const [x, y] of s.F) { g(x, y, 18, '#e8ff7a', 0.8); }
    ctx.lineCap = 'round';
    for (const sp of s.S) {
      const x = sp[0] + sp[2] * age, y = sp[1] + sp[3] * age, col = s.K[sp[4]], w = sp[6] / 10;
      if (sp[5]) { g(x, y, 26, col, 0.8); ctx.globalAlpha = 1; ctx.fillStyle = '#fff'; ctx.beginPath(); ctx.arc(x, y, 5, 0, TAU); ctx.fill(); continue; }
      g(x, y, 14 * w, col, 0.7); ctx.globalAlpha = 1;
      ctx.strokeStyle = col; ctx.lineWidth = 6 * w; ctx.beginPath(); ctx.moveTo(x - sp[2] * 0.03, y - sp[3] * 0.03); ctx.lineTo(x, y); ctx.stroke();
      ctx.strokeStyle = '#fff6d8'; ctx.lineWidth = 2.5 * w; ctx.beginPath(); ctx.moveTo(x - sp[2] * 0.02, y - sp[3] * 0.02); ctx.lineTo(x, y); ctx.stroke();
    }
    for (const [x, y, ct, cr] of s.C) {
      const kk = Math.max(0, ct - age) / 0.55, hx = x - 260 * kk, hy = y - 420 * kk;
      ctx.globalAlpha = 0.5; ctx.strokeStyle = '#c4b0ff'; ctx.lineWidth = 2; ctx.beginPath(); ctx.arc(x, y, cr, 0, TAU); ctx.stroke();
      g(hx, hy, 34, '#c4b0ff', 1);
    }
    for (const pts of s.X) {
      ctx.globalAlpha = Math.max(0, 1 - age * 5);
      for (const [c, w] of [['#6ab8ff', 7], ['#ffffff', 2.5]]) {
        ctx.strokeStyle = c; ctx.lineWidth = w; ctx.beginPath(); ctx.moveTo(pts[0][0], pts[0][1]);
        for (let i = 1; i < pts.length; i++) ctx.lineTo(pts[i][0] + rnd(-6, 6), pts[i][1] + rnd(-6, 6));
        ctx.stroke();
      }
    }
    for (let i = parts.length - 1; i >= 0; i--) {
      const p = parts[i];
      p.x += p.vx * dt; p.y += p.vy * dt; p.vx *= 0.93; p.vy *= 0.93;
      if ((p.life -= dt) <= 0) { parts.splice(i, 1); continue; }
      ctx.globalAlpha = p.life / p.max; ctx.fillStyle = p.c; ctx.fillRect(p.x - p.s / 2, p.y - p.s / 2, p.s, p.s);
    }
    // embers off every lantern
    for (const [x, y, l] of drawn) if (Math.random() < 0.35 && parts.length < 300) parts.push({ x: x + l[4] * DRAW_R * 0.95 + rnd(-3, 3), y: y - 4, vx: rnd(-12, 12), vy: rnd(-50, -20), life: 0.7, max: 0.7, c: '#ffcf6b', s: 2.5 });
    ctx.globalCompositeOperation = 'source-over'; ctx.globalAlpha = 1;

    // the dark outside the circle, and the next circle
    const [zx, zy, zr, tx, ty, tr] = s.Z;
    ctx.beginPath(); ctx.rect(x0, y0, x1 - x0, y1 - y0); ctx.arc(zx, zy, Math.max(0.5, zr), 0, TAU, true);
    ctx.fillStyle = 'rgba(58,6,52,0.55)'; ctx.fill('evenodd');
    ctx.strokeStyle = '#ff5ccf'; ctx.lineWidth = 4; ctx.setLineDash([24, 12]); ctx.lineDashOffset = -t * 40;
    ctx.beginPath(); ctx.arc(zx, zy, Math.max(0.5, zr), 0, TAU); ctx.stroke();
    if (tr < zr - 1) { ctx.strokeStyle = 'rgba(255,255,255,0.45)'; ctx.lineWidth = 2; ctx.setLineDash([10, 14]); ctx.beginPath(); ctx.arc(tx, ty, Math.max(0.5, tr), 0, TAU); ctx.stroke(); }
    ctx.setLineDash([]);
    ctx.restore();

    // names and health over the lanterns; arrows at the edge for rivals out of sight and the circle
    ctx.textAlign = 'center'; ctx.textBaseline = 'bottom';
    for (const [x, y, l] of drawn) {
      const sx = (x - cx) * z + W / 2, sy = (y - cy) * z + H / 2, color = s.K[l[2]];
      if (sx < -20 || sx > W + 20 || sy < -20 || sy > H + 20) {
        const a = Math.atan2(sy - H / 2, sx - W / 2), m = 26, ex = Math.min(W - m, Math.max(m, W / 2 + Math.cos(a) * W)), ey = Math.min(H - m, Math.max(m + 60, H / 2 + Math.sin(a) * H));
        ctx.save(); ctx.translate(ex, ey); ctx.rotate(a); ctx.fillStyle = color; ctx.strokeStyle = '#000'; ctx.lineWidth = 2;
        ctx.beginPath(); ctx.moveTo(12, 0); ctx.lineTo(-8, -9); ctx.lineTo(-8, 9); ctx.closePath(); ctx.fill(); ctx.stroke(); ctx.restore();
        continue;
      }
      const top = sy - (DRAW_R + 12) * z, bw = 40;
      ctx.fillStyle = 'rgba(0,0,0,0.65)'; ctx.fillRect(sx - bw / 2 - 1, top - 1, bw + 2, 7);
      const f = l[3] / 20; ctx.fillStyle = f > 0.5 ? '#7dff8a' : f > 0.25 ? '#ffd23f' : '#ff4f5e'; ctx.fillRect(sx - bw / 2, top, bw * f, 5);
      if (!l[8]) { ctx.font = '800 12px system-ui, sans-serif'; ctx.lineWidth = 3; ctx.strokeStyle = 'rgba(0,0,0,0.85)'; ctx.strokeText(`${l[7]} ${l[12]}`, sx, top - 2); ctx.fillStyle = color; ctx.fillText(`${l[7]} ${l[12]}`, sx, top - 2); }
    }
    if (mine && Math.hypot(cx - zx, cy - zy) > zr) { // outside: point home
      const a = Math.atan2(zy - cy, zx - cx);
      ctx.save(); ctx.translate(W / 2 + Math.cos(a) * 70, H / 2 + Math.sin(a) * 70); ctx.rotate(a);
      ctx.fillStyle = '#ff7ad9'; ctx.beginPath(); ctx.moveTo(20, 0); ctx.lineTo(-10, -13); ctx.lineTo(-10, 13); ctx.fill(); ctx.restore();
    }
  }
  requestAnimationFrame(draw);
  return { onFrame };
}
