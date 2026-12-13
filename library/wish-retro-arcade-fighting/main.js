// Hair Flip Fury: a retro arcade fighter on a neon rooftop. Two fight, the room cheers:
// 🔥 powers up the left fighter, ❤️ the right one, and every special ends in a slow-motion hair flip.
// Winner stays on; everyone else waits in line (their phone shows where they stand).
//
// Standalone keys: arrows/WASD move (up jumps, down crouches, away from the foe blocks),
// Z = Punch, X = Kick, 3 = Special (or Z+X together). Alt+1 = 🔥, Alt+4 = ❤️.
import vn from '/sdk/vibenight.js';
import { G, step, tick, initDemo, beginTourney, playerJoined, playerLeft, addHype, fighterOf, queuePos, part, SPECIAL_COST, startFlip, setChar } from './game.js';
import { paintFighter, FLOOR, ROSTER } from './fighters.js';
import { Stage, ARENA_W, icon, BACK } from './stage.js';
import { drawText, textWidth, ramp7, shout } from './font.js';
import { soundOn, frame as soundFrame, music, beatPhase, sfx } from './audio.js';

const BH = 270;
const c = vn.canvas({ background: '#06021a' });
const stage = new Stage();
let BW = 480;
let world, wctx, hud, hctx;
let camX = (ARENA_W - BW) / 2, zoom = 1, focus = [BW / 2, 160];
let started = false, ended = false;

function buffers() {
  const want = Math.max(300, Math.min(720, Math.round(BH * c.width / Math.max(1, c.height))));
  if (world && want === BW) return;
  BW = want;
  G.bw = BW;
  world = document.createElement('canvas'); world.width = BW; world.height = BH;
  wctx = world.getContext('2d');
  hud = document.createElement('canvas'); hud.width = BW; hud.height = BH;
  hctx = hud.getContext('2d');
  stage.build(BW, BH);
}
buffers();

// a soft vignette for the hair-flip spotlight
const vignette = (() => {
  const v = document.createElement('canvas'); v.width = v.height = 256;
  const g = v.getContext('2d');
  const gr = g.createRadialGradient(128, 128, 30, 128, 128, 128);
  gr.addColorStop(0, 'rgba(10,2,24,0)'); gr.addColorStop(1, 'rgba(10,2,24,0.85)');
  g.fillStyle = gr; g.fillRect(0, 0, 256, 256);
  return v;
})();

// ---- SDK wiring ------------------------------------------------------------------------------------
initDemo();
vn.onJoin(p => playerJoined(p));
vn.onLeave(p => playerLeft(p));
vn.onStart(() => {
  started = true;
  beginTourney();
  soundOn(true);
});
vn.onEnd(() => { ended = true; soundOn(false); });

// cheering: 🔥 → left fighter, ❤️ → right fighter. Waiting phones get the same two buttons.
const lastCheer = new Map();
function cheer(side, who, color) {
  const now = performance.now();
  const key = `${who}|${side}`;
  const gap = now - (lastCheer.get(key) ?? 0);
  lastCheer.set(key, now);
  addHype(side, gap < 250 ? 3 : 8, 'room');
  sfx.react(side ? 'heart' : 'fire');
  const from = stage.cheer(Math.random(), camX) ?? [BW / 2, BACK - 20];
  const to = meterPos(side);
  flyers.push({ x: from[0], y: from[1], tx: to[0], ty: to[1], t: 0, dur: 0.75 + Math.random() * 0.25, kind: side ? 'heart' : 'flame', color });
}
vn.onReact((emoji, name, player) => {
  if (emoji === '🔥') cheer(0, name, player?.color);
  else if (emoji === '❤️' || emoji === '❤') cheer(1, name, player?.color);
  else {
    // any other reaction: the crowd goes wild and the cameras flash
    const at = stage.cheer(Math.random(), camX);
    if (at) for (let i = 0; i < 6; i++) part({ kind: 'glitter', x: at[0] + camX + (Math.random() - 0.5) * 14, y: at[1] - 4, vx: (Math.random() - 0.5) * 1.5, vy: -1 - Math.random(), life: 30, col: emoji === '🎉' ? ['#ffe04f', '#4ff0ff', '#ff4fc8'][i % 3] : '#ffffff' });
    flashes.push({ x: Math.random() * BW, y: BACK - 18 - Math.random() * 10, t: 0 });
  }
});
vn.onInput((p, input) => {
  if (input.type !== 'custom' || !input.data) return;
  const d = input.data.cheer;
  if (d === 'fire' || d === 'heart') cheer(d === 'fire' ? 0 : 1, p.id, p.color);
});

// ---- helpers --------------------------------------------------------------------------------------
const flyers = [];   // reactions flying from the crowd into a meter (HUD space)
const flashes = [];  // camera flashes in the crowd
const M = 8;         // HUD margin
function meterPos(side) { return side ? [BW - M - 4, 34] : [M + 3, 34]; }

const sideCol = side => (side ? '#ff5aa8' : '#ff9a2a');

// ---- the main loop -----------------------------------------------------------------------------------
const DT = 1 / 60;
let acc = 0, busyT = 0, endSent = false;
vn.loop((dt, t) => {
  buffers();
  soundFrame();
  music();
  const res = tick(dt);
  if (res === 'end' && !endSent) { endSent = true; vn.end(G.result); }
  const scale = G.slow ? G.slow.scale : 1;
  acc += dt * scale;
  let n = 0;
  while (acc >= DT && n < 6 && !hooks.paused) { acc -= DT; step(); n++; }
  if (n >= 6) acc = 0;
  if (started && !ended && (G.phase !== 'fight' || G.slow) && (busyT -= dt) <= 0) { vn.busy(); busyT = 1; }
  updateCamera(dt);
  drawWorld(t);
  drawHud(t, dt);
  composite();
  updatePhones(performance.now());
});

function updateCamera(dt) {
  const [a, b] = G.fighters;
  if (!a || !b) return;
  const mid = (a.x + b.x) / 2;
  let want = mid - BW / 2;
  // while the engine's info box fills the lower left, frame the fight to its right
  const info = vn.overlays?.info;
  const sc = c.height / BH;
  if (info && info.w > c.width * 0.18 && info.h > c.height * 0.12) {
    const freeX = (info.x + info.w + c.width) / 2 / sc;
    want = mid - freeX;
  } else want = Math.max(0, Math.min(ARENA_W - BW, want));
  want = Math.max(-40, Math.min(ARENA_W - BW + 40, want));
  camX += (want - camX) * Math.min(1, dt * 5);
  // zoom in on a hair flip (or a K.O.)
  let z = 1, fx = BW / 2, fy = 150;
  const s = G.slow;
  if (s?.f) { z = s.real > 2 ? 1.7 : 1.45; fx = s.f.x - camX; fy = FLOOR - s.f.y - 72; }
  else if (s?.ko) { const l = G.finish?.l; z = 1.25; if (l) { fx = l.x - camX; fy = FLOOR - 70; } }
  zoom += (z - zoom) * Math.min(1, dt * (z > zoom ? 7 : 3));
  focus[0] += (fx - focus[0]) * Math.min(1, dt * 6);
  focus[1] += (fy - focus[1]) * Math.min(1, dt * 6);
}

// ---- world -------------------------------------------------------------------------------------------
function drawWorld(t) {
  const ctx = wctx;
  ctx.imageSmoothingEnabled = false;
  const cx = Math.round(camX);
  const hy = [G.hype[0] / 100, G.hype[1] / 100];
  stage.draw(ctx, cx, t, beatPhase() < 0.25 ? 1 : 0, hy);
  // camera flashes in the crowd
  for (const f of flashes) f.t += 1 / 60;
  while (flashes.length && flashes[0].t > 0.25) flashes.shift();
  for (const f of flashes) { ctx.fillStyle = `rgba(255,255,255,${0.9 - f.t * 3.4})`; ctx.fillRect(f.x - 2, f.y, 5, 1); ctx.fillRect(f.x, f.y - 2, 1, 5); }

  // a hair flip gets a sunburst behind it
  const s = G.slow;
  if (s?.f) {
    const f = s.f;
    const ox = f.x - cx, oy = FLOOR - f.y - 72;
    ctx.save();
    ctx.globalAlpha = Math.min(1, s.t * 4) * 0.22;
    for (let i = 0; i < 16; i++) {
      const a0 = (i / 16) * Math.PI * 2 + t * 0.4, a1 = a0 + Math.PI / 16;
      ctx.fillStyle = i % 2 ? '#ffffff' : f.side ? '#ff4fa8' : '#ffa030';
      ctx.beginPath(); ctx.moveTo(ox, oy); ctx.lineTo(ox + Math.cos(a0) * 400, oy + Math.sin(a0) * 400); ctx.lineTo(ox + Math.cos(a1) * 400, oy + Math.sin(a1) * 400); ctx.fill();
    }
    ctx.restore();
  }

  const fs = G.fighters;
  // paint sprites first (they're reused for reflections, shadows and afterimages)
  for (const f of fs) {
    paintFighter(f.sprite, f, t);
    // fever: the outline pulses orange (fire) or pink (love); colours are ABGR
    const fever = G.hype[f.side] >= 100 && f.state !== 'ko' && Math.floor(t * 12) % 2;
    f.sprite.finish(f.pal, { flash: f.flash > 0, aura: fever ? (f.side ? 0xffa84fff : 0xff1e8aff) : null });
  }
  // reflections on the wet floor
  ctx.save();
  ctx.globalAlpha = 0.2;
  ctx.setTransform(1, 0, 0, -0.55, 0, FLOOR * 1.55 + 2);
  for (const f of fs) ctx.drawImage(f.sprite.canvas, f.sprite.drawX - cx, f.sprite.drawY);
  ctx.restore();
  // shadows
  for (const f of fs) {
    const w = Math.max(8, 22 - f.y * 0.12);
    ctx.fillStyle = 'rgba(8,0,20,0.55)';
    ctx.fillRect(Math.round(f.x - cx - w / 2), FLOOR - 1, Math.round(w), 2);
    ctx.fillRect(Math.round(f.x - cx - w / 2 + 3), FLOOR + 1, Math.round(w - 6), 1);
  }
  // fever: flames or hearts circling the fighter
  for (const f of fs) {
    if (G.hype[f.side] < 100 || f.state === 'ko') continue;
    for (let i = 0; i < 3; i++) {
      const a = t * 3 + i * 2.1;
      icon(ctx, f.side ? 'heart' : 'flame', f.x - cx + Math.cos(a) * 22 - 3, FLOOR - f.y - 60 + Math.sin(a) * 36, 1, 0.9);
    }
  }
  // afterimages
  ctx.save();
  ctx.globalCompositeOperation = 'lighter';
  for (const f of fs) for (const g of f.ghosts) { ctx.globalAlpha = 0.35 * (1 - g.t / 12); ctx.drawImage(f.sprite.canvas, g.x - cx, g.y); }
  ctx.restore();
  // fighters: the one attacking is drawn in front
  const order = [...fs].sort((a, b) => (a.state === 'attack' || a.state === 'special' ? 1 : 0) - (b.state === 'attack' || b.state === 'special' ? 1 : 0));
  for (const f of order) ctx.drawImage(f.sprite.canvas, f.sprite.drawX - cx, f.sprite.drawY);

  for (const p of G.projs) drawProjectile(ctx, p, cx, t);
  drawParts(ctx, cx, t);

  if (s?.f) {
    // spotlight: dim everything but the flipper
    const f = s.f;
    const k = Math.min(1, s.t * 3) * Math.min(1, (s.real - s.t) * 3);
    ctx.globalAlpha = 0.75 * k;
    const R = 150;
    ctx.drawImage(vignette, f.x - cx - R, FLOOR - f.y - 72 - R, R * 2, R * 2);
    ctx.fillStyle = 'rgba(10,2,24,0.85)';
    ctx.fillRect(0, 0, Math.max(0, f.x - cx - R), BH);
    ctx.fillRect(f.x - cx + R, 0, BW, BH);
    ctx.fillRect(0, 0, BW, Math.max(0, FLOOR - f.y - 72 - R));
    ctx.globalAlpha = 1;
  }
  if (G.flash > 0) { ctx.fillStyle = `rgba(255,255,255,${Math.min(0.6, G.flash * 0.5)})`; ctx.fillRect(0, 0, BW, BH); }
}

function drawProjectile(ctx, p, cx, t) {
  const x = Math.round(p.x - cx), y = Math.round(FLOOR - p.h);
  const S = p.big ? 2 : 1;
  if (p.fx === 'kiss') { icon(ctx, 'heart', x - 4 * S, y - 3 * S, S * 1.4 | 0 || 1); return; }
  const spin = Math.floor(t * 16) % 2;
  if (p.fx === 'diamond') {
    const r = 6 * S;
    for (let i = -r; i <= r; i++) {
      const w = r - Math.abs(i);
      ctx.fillStyle = Math.abs(i) < 2 ? '#ffffff' : i < 0 ? '#9ff8ff' : '#38b8e8';
      ctx.fillRect(x - w, y + i, w * 2 + 1, 1);
    }
    ctx.fillStyle = '#12061e'; if (spin) ctx.fillRect(x - 1, y - r, 1, r * 2);
    return;
  }
  // a golden gust: a spinning star with a glowing core
  const r = 7 * S;
  ctx.fillStyle = '#ffd23f';
  ctx.fillRect(x - r, y - (spin ? 1 : 0), r * 2 + 1, spin ? 3 : 1);
  ctx.fillRect(x - (spin ? 1 : 0), y - r, spin ? 3 : 1, r * 2 + 1);
  for (let i = 1; i < r * 0.7; i++) { ctx.fillRect(x + i, y + i, 1, 1); ctx.fillRect(x - i, y - i, 1, 1); ctx.fillRect(x + i, y - i, 1, 1); ctx.fillRect(x - i, y + i, 1, 1); }
  ctx.fillStyle = '#ffffff';
  ctx.fillRect(x - 2 * S, y - 2 * S, 4 * S + 1, 4 * S + 1);
}

function drawParts(ctx, cx, t) {
  for (const p of G.parts) {
    const x = Math.round(p.x - cx), y = Math.round(p.y);
    const k = 1 - p.t / p.life;
    switch (p.kind) {
      case 'spark': {
        ctx.fillStyle = p.col;
        const l = 3;
        for (let i = 0; i < l; i++) ctx.fillRect(Math.round(x - p.vx * i * 0.6), Math.round(y - p.vy * i * 0.6), 1, 1);
        break;
      }
      case 'dot': ctx.globalAlpha = Math.min(1, k * 2); ctx.fillStyle = p.col; ctx.fillRect(x, y, p.size, p.size); ctx.globalAlpha = 1; break;
      case 'petal': ctx.fillStyle = p.col; ctx.fillRect(x, y, 2, 1); ctx.fillRect(x + (p.t % 20 < 10 ? 1 : 0), y + 1, 1, 1); break;
      case 'streak': ctx.fillStyle = p.col; ctx.fillRect(x, y, 5, 1); break;
      case 'glitter': {
        ctx.fillStyle = p.col;
        if ((p.t + (p.x | 0)) % 8 < 4) { ctx.fillRect(x - 1, y, 3, 1); ctx.fillRect(x, y - 1, 1, 3); }
        else ctx.fillRect(x, y, 1, 1);
        break;
      }
      case 'ring': {
        const r = (3 + (p.t / p.life) * 16) * p.size;
        ctx.fillStyle = p.col;
        ctx.globalAlpha = k;
        for (let i = 0; i < 20; i++) { const a = (i / 20) * Math.PI * 2; ctx.fillRect(Math.round(x + Math.cos(a) * r), Math.round(y + Math.sin(a) * r), 1, 1); }
        ctx.globalAlpha = 1;
        break;
      }
      case 'heart': icon(ctx, 'heart', x - 3, y - 3, 1, Math.min(1, k * 2)); break;
      case 'word': drawText(ctx, p.text, x, y, { scale: 2, color: p.col, outline: '#12061e', shadow: '#12061e', align: 'center', alpha: Math.min(1, k * 3) }); break;
    }
  }
}

// ---- HUD -------------------------------------------------------------------------------------------
const GOLD = ramp7('#fff7c0', '#ffb01e');
const PINK = ramp7('#ffe0f4', '#ff3aa8');
const CYAN = ramp7('#e8ffff', '#38c8ff');
const RED = ramp7('#fff0a0', '#ff2a3a');

function drawHud(t, dt) {
  const h = hctx;
  h.imageSmoothingEnabled = false;
  h.clearRect(0, 0, BW, BH);
  const [a, b] = G.fighters;
  const cx = Math.round(BW / 2);
  if (!a || !b) return;
  const barW = cx - 26 - M;
  for (const f of [a, b]) {
    const L = f.side === 0;
    const x0 = L ? M : cx + 26;
    // health: anchored at the centre, drains outward
    h.fillStyle = '#12061e'; h.fillRect(x0 - 1, 7, barW + 2, 11);
    h.fillStyle = '#3a0a1e'; h.fillRect(x0, 8, barW, 9);
    const hw = Math.round(barW * f.hp / 100), lw = Math.round(barW * Math.max(f.hp, f.hpLag) / 100);
    const low = f.hp < 25 && Math.floor(t * 4) % 2;
    h.fillStyle = '#ff3b3b';
    h.fillRect(L ? x0 + barW - lw : x0, 8, lw, 9);
    h.fillStyle = low ? '#ff8a2a' : '#ffd84a';
    h.fillRect(L ? x0 + barW - hw : x0, 8, hw, 9);
    h.fillStyle = low ? '#ffc08a' : '#fff6b8';
    h.fillRect(L ? x0 + barW - hw : x0, 8, hw, 2);
    h.fillStyle = '#c8901a';
    h.fillRect(L ? x0 + barW - hw : x0, 15, hw, 2);
    // names: the player (in their colour) and who they're playing
    const who = f.pid ? shout(f.name, 12) : 'CPU';
    const rec = f.pid ? G.players.get(f.pid) : null;
    const nm = f.ch.name;
    if (L) {
      const w = drawText(h, who, M, 21, { color: f.pid ? f.color : '#c8b8e8' });
      drawText(h, nm, M + w + 6, 21, { color: '#e8d8ff' });
      if (rec?.streak) for (let i = 0; i < Math.min(5, rec.streak); i++) icon(h, 'crown', M + w + 6 + textWidth(nm) + 6 + i * 7, 22);
    } else {
      const w = drawText(h, who, BW - M, 21, { color: f.pid ? f.color : '#c8b8e8', align: 'right' });
      drawText(h, nm, BW - M - w - 6, 21, { color: '#e8d8ff', align: 'right' });
      if (rec?.streak) for (let i = 0; i < Math.min(5, rec.streak); i++) icon(h, 'crown', BW - M - w - 6 - textWidth(nm) - 12 - i * 7, 22);
    }
    // hype meter: the room's fire (left) or love (right)
    const hype = G.hype[f.side];
    const mw = Math.min(110, barW - 20), my = 32;
    const mx = L ? M + 12 : BW - M - 12 - mw;
    icon(h, L ? 'flame' : 'heart', L ? M : BW - M - 7, L ? my - 3 : my - 1, 1);
    h.fillStyle = '#12061e'; h.fillRect(mx - 1, my - 1, mw + 2, 7);
    h.fillStyle = '#2a0c32'; h.fillRect(mx, my, mw, 5);
    const fw = Math.round(mw * hype / 100);
    const full = hype >= 100;
    for (let i = 0; i < fw; i++) {
      const k = i / mw;
      const flick = (Math.floor(t * 20) + i) % 7 === 0;
      h.fillStyle = full ? (Math.floor(t * 12 + i * 0.3) % 2 ? '#ffffff' : L ? '#ffd040' : '#ff9ad8') : L ? (flick ? '#fff0a0' : k < 0.5 ? '#ff5a1e' : '#ffb01e') : (flick ? '#ffe0f0' : k < 0.5 ? '#ff2a78' : '#ff70c0');
      h.fillRect(L ? mx + i : mx + mw - 1 - i, my, 1, 5);
    }
    h.fillStyle = '#ffffff'; h.fillRect(mx + Math.round(mw / 2), my - 1, 1, 7);
    if (hype >= SPECIAL_COST && Math.floor(t * 3) % 2) {
      const lab = full ? 'SUPER!' : 'SPECIAL!';
      drawText(h, lab, L ? mx + mw + 5 : mx - 5, my - 1, { color: full ? '#ffffff' : L ? '#ffc04a' : '#ff9ad8', align: L ? 'left' : 'right' });
    }
    // callouts: specials, combos, hair flips
    let cy = 46;
    for (const co of G.callouts[f.side]) {
      const pop = Math.min(1, co.t * 8);
      const big = co.kind === 'special' || co.kind === 'flip';
      const sc = big ? 2 : 1;
      const fade = co.t > 1.3 ? 1 - (co.t - 1.3) / 0.3 : 1;
      const ox = Math.round((1 - pop) * (L ? -30 : 30));
      drawText(h, co.text, L ? M + ox : BW - M + ox, cy, { scale: sc, color: co.color || '#fff', colors: co.kind === 'flip' ? PINK : co.kind === 'special' ? (L ? GOLD : PINK) : null, align: L ? 'left' : 'right', alpha: fade });
      cy += big ? 18 : 10;
    }
  }
  // timer
  const tm = G.mode === 'tourney' || G.mode === 'done' ? String(Math.ceil(G.clock)).padStart(2, '0') : '--';
  h.fillStyle = '#12061e'; h.fillRect(cx - 18, 3, 36, 21);
  h.fillStyle = '#3a1a5a'; h.fillRect(cx - 17, 4, 34, 19);
  drawText(h, tm, cx, 6, { scale: 2, colors: G.clock <= 5 && G.phase === 'fight' && Math.floor(t * 4) % 2 ? RED : GOLD, align: 'center' });
  const sub = G.mode === 'warmup' ? (vn.inEngine ? 'WARM-UP' : 'DEMO') : G.final ? 'FINAL' : `BOUT ${G.bout}`;
  drawText(h, sub, cx, 27, { color: G.final ? '#ff6a8a' : '#c8b8e8', align: 'center' });
  // who's next
  const names = G.queue.map(id => G.players.get(id)).filter(r => r?.present).map(r => shout(r.name, 8));
  if (names.length && G.mode !== 'done') {
    const shown = names.slice(0, 3).join(' · ') + (names.length > 3 ? ` +${names.length - 3}` : '');
    drawText(h, `NEXT: ${shown}`, cx, 37, { color: '#9a8ac8', align: 'center' });
  } else if (G.mode === 'warmup' && vn.inEngine) {
    drawText(h, 'JOIN ON YOUR PHONE!', cx, 37, { color: Math.floor(t * 2) % 2 ? '#ffffff' : '#9a8ac8', align: 'center' });
  }
  // the latest event line (joins, retirements)
  if (G.events.length) {
    const e = G.events[0];
    e.t = (e.t ?? 0) + dt;
    drawText(h, e.text, cx, 47, { color: e.color || '#ffffff', align: 'center', alpha: Math.min(1, (2.6 - e.t) * 3) });
    if (e.t > 2.6) G.events.shift();
  }
  // big centre messages
  const m = G.msgs[G.msgs.length - 1];
  if (m) drawMsg(h, m, t);
  // the winner's line under the message
  if (G.phase === 'finish' && G.finish?.cheered && G.mode !== 'done') {
    const q = `"${G.finish.quote}"`;
    const sc = textWidth(q, 2) < BW - 40 ? 2 : 1;
    const qy = 200;
    const qw = textWidth(q, sc);
    h.fillStyle = 'rgba(12,4,28,0.8)'; h.fillRect(cx - qw / 2 - 6, qy - 4, qw + 12, 7 * sc + 8);
    h.fillStyle = sideCol(G.finish.w.side); h.fillRect(cx - qw / 2 - 6, qy - 4, qw + 12, 1); h.fillRect(cx - qw / 2 - 6, qy + 7 * sc + 3, qw + 12, 1);
    drawText(h, q, cx, qy, { scale: sc, color: '#ffffff', align: 'center' });
  }
  // reaction flyers
  for (const f of flyers) f.t += dt;
  for (let i = flyers.length - 1; i >= 0; i--) {
    const f = flyers[i];
    const k = Math.min(1, f.t / f.dur);
    const e = k * k * (3 - 2 * k);
    const x = f.x + (f.tx - f.x) * e, y = f.y + (f.ty - f.y) * e - Math.sin(k * Math.PI) * 40;
    icon(h, f.kind, x - 3, y - 4, k < 0.15 ? 2 : 1);
    if (k >= 1) {
      flyers.splice(i, 1);
      for (let j = 0; j < 5; j++) hudBits.push({ x: f.tx, y: f.ty, vx: (Math.random() - 0.5) * 60, vy: (Math.random() - 0.7) * 60, t: 0, col: f.kind === 'flame' ? '#ffd040' : '#ff9ad8' });
    }
  }
  for (const p of hudBits) { p.t += dt; p.x += p.vx * dt; p.y += p.vy * dt; h.fillStyle = p.col; h.fillRect(Math.round(p.x), Math.round(p.y), 1, 1); }
  while (hudBits.length && hudBits[0].t > 0.4) hudBits.shift();
}
const hudBits = [];

function drawMsg(h, m, t) {
  const cx = Math.round(BW / 2);
  const k = m.t / m.dur;
  const fade = k > 0.85 ? 1 - (k - 0.85) / 0.15 : 1;
  if (m.kind === 'fight') {
    const sc = m.t < 0.08 ? 8 : 6;
    drawText(h, m.text, cx, 82 - sc * 3.5, { scale: sc, colors: RED, outline: '#12061e', shadow: '#5a0a1a', align: 'center', alpha: fade });
  } else if (m.kind === 'ko') {
    const blink = Math.floor(t * 10) % 2;
    const sc = textWidth(m.text, 6) < BW - 30 ? 6 : 4;
    drawText(h, m.text, cx, 82 - sc * 3.5, { scale: sc, colors: blink ? RED : GOLD, outline: '#12061e', shadow: '#5a0a1a', align: 'center', alpha: fade });
  } else if (m.kind === 'challenger') {
    if (Math.floor(t * 6) % 3) drawText(h, m.text, cx, 70, { scale: textWidth(m.text, 2) < BW - 20 ? 2 : 1, colors: CYAN, align: 'center', alpha: fade });
    drawText(h, m.sub ?? '', cx, 92, { scale: 3, colors: GOLD, align: 'center', alpha: fade });
  } else {
    // bout cards and the winner's name
    const sc = textWidth(m.text, 4) < BW - 30 ? 4 : textWidth(m.text, 3) < BW - 20 ? 3 : 2;
    const slide = Math.round(Math.max(0, 1 - m.t * 6) * BW * 0.6);
    // the winner's name sits in the lower third, so the zoomed-in hair flip stays visible
    const y = m.kind === 'win' ? 148 : 66;
    drawText(h, m.text, cx - slide, y, { scale: sc, colors: m.kind === 'win' ? GOLD : PINK, outline: '#12061e', shadow: '#3a0a3a', align: 'center', alpha: fade });
    if (m.sub) drawText(h, m.sub, cx + slide, y + sc * 7 + 6, { scale: m.kind === 'win' ? 2 : 1, colors: m.kind === 'win' ? PINK : CYAN, align: 'center', alpha: fade });
  }
}

// ---- compositing ---------------------------------------------------------------------------------------
function composite() {
  const ctx = c.ctx;
  const W = c.width, H = c.height;
  ctx.setTransform(c.dpr, 0, 0, c.dpr, 0, 0);
  ctx.imageSmoothingEnabled = false;
  const sw = BW / zoom, sh = BH / zoom;
  const sx = Math.max(0, Math.min(BW - sw, focus[0] - sw / 2));
  const sy = Math.max(0, Math.min(BH - sh, focus[1] - sh * 0.5));
  const sk = G.shake * (H / BH) * 0.6;
  const ox = (Math.random() - 0.5) * sk, oy = (Math.random() - 0.5) * sk;
  ctx.fillStyle = '#06021a';
  ctx.fillRect(0, 0, W, H);
  ctx.drawImage(world, sx, sy, sw, sh, ox, oy, W, H);
  // cinematic bars during a hair flip
  if (G.letterbox > 0.01) {
    const bh = Math.round(G.letterbox * H * 0.085);
    ctx.fillStyle = '#000';
    ctx.fillRect(0, 0, W, bh);
    ctx.fillRect(0, H - bh, W, bh);
  }
  ctx.drawImage(hud, 0, 0, BW, BH, 0, 0, W, H);
}

// ---- phones -------------------------------------------------------------------------------------------
const sent = new Map();
function updatePhones(now) {
  for (const rec of G.players.values()) {
    if (!rec.present) continue;
    const f = fighterOf(rec.id);
    const ch = ROSTER[rec.ch];
    let st;
    if (G.mode === 'done') {
      const won = G.topId === rec.id;
      st = { role: 'done', title: won ? 'YOU WON THE ROOFTOP!' : 'GOOD GAME!', text: `${rec.wins} win${rec.wins === 1 ? '' : 's'} · ${rec.losses} loss${rec.losses === 1 ? '' : 'es'} as ${ch.name}`, color: rec.color };
    } else if (f) {
      const L = f.side === 0;
      st = {
        role: 'fight', side: L ? 'L' : 'R', color: rec.color,
        title: G.mode === 'warmup' ? 'WARM-UP: GO FOR IT!' : L ? "YOU'RE UP · 🔥 LEFT" : "YOU'RE UP · ❤️ RIGHT",
        text: `${ch.name} · special: ${ch.special.name}`,
        hp: Math.ceil(f.hp / 5) * 5, hype: Math.floor(G.hype[f.side] / 5) * 5, special: ch.special.name,
      };
    } else {
      const pos = queuePos(rec.id);
      const [a, b] = G.fighters;
      const now2 = a && b ? `${a.pid ? a.name : 'CPU'} vs ${b.pid ? b.name : 'CPU'}` : '';
      st = { role: 'queue', color: rec.color, pos, title: pos <= 1 ? "YOU'RE NEXT!" : `#${pos} IN LINE`, text: `Now: ${now2} · cheer while you wait!`, char: ch.name };
    }
    const json = JSON.stringify(st);
    const last = sent.get(rec.id);
    if (last?.json === json) continue;
    if (last && last.role === st.role && now - last.at < 150) continue;
    sent.set(rec.id, { json, at: now, role: st.role });
    vn.phoneState(rec.id, st);
  }
}

// for scripted tests
const hooks = { G, paused: false, step, startFlip, setChar, get camX() { return camX; }, get zoom() { return zoom; } };
window.__hff = hooks;

vn.ready();
