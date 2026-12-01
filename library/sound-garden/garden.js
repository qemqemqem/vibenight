// The garden: a moonlit meadow that grows from the music. Each instrument
// grows its own plant in the player's colour; everything pulses on the beat.
//
//   bells → bellflowers · pluck → daisies · bass → mushrooms · pads → vines (grow while held)
//   choir → lantern lilies that shed glowing seeds · arp → ferns, a leaflet per note
//   drums → ripples, pollen bursts, puffballs, star flowers and grass tufts
//
// Positions are stored as fractions of the screen so a resize just works.
// Old plants are baked into an offscreen layer so the live list stays small.
import { INST, BPM, KEY_NAME } from './shared.js';

const MOON = ['#a9e8ff', '#cbb8ff', '#e6f0ff', '#a6ffd9', '#ffd6f0'];
const FIREFLY = '#e4ff9a';
const MAX_LIVE = 200;

export function createGarden(c, { rng = Math.random } = {}) {
  const ctx = c.ctx;
  const plants = [];
  const particles = [];
  const ripples = [];
  const pending = [];
  const players = new Map();            // pid → { name, color, inst, home, vine, lily, fern }
  const stars = Array.from({ length: 170 }, () => ({ x: rng(), y: rng() * 0.62, r: 0.4 + rng() * 1.3, ph: rng() * 7, sp: 0.5 + rng() * 2 }));
  const grass = Array.from({ length: 260 }, () => ({ x: rng(), z: rng(), h: 0.012 + rng() * 0.03, ph: rng() * 7, lean: (rng() - 0.5) * 0.6 }))
    .sort((a, b) => a.z - b.z);
  const flies = Array.from({ length: 70 }, (_, i) => ({ i, x: rng(), y: 0.55 + rng() * 0.38, ph: rng() * 50, sp: 0.4 + rng() * 0.8 }));
  let bake = null;                      // { canvas, ctx, w, h, dpr }
  let bakedRecent = 0;
  let pulse = 0, kick = 0, chordGlow = 0;
  let beat = 0, chord = '', nextChord = '';
  let growth = 0;                       // 0..1: how far the garden has come
  let notes = 0;
  let started = 0;
  let progress = null;                  // 0..1 through the piece's run, from the engine clock
  let showHud = true;

  // ---- geometry -------------------------------------------------------------
  const W = () => c.width, H = () => c.height;
  const baseY = z => H() * (0.68 + 0.27 * z);
  const scaleZ = z => 0.55 + 0.75 * z;
  const homeOf = index => 0.1 + 0.8 * ((0.5 + index * 0.618034) % 1);
  const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
  const ease = t => 1 - (1 - clamp(t, 0, 1)) ** 3;
  const gauss = () => (rng() + rng() + rng() - 1.5) / 1.5;

  // ---- colour ---------------------------------------------------------------------
  const rgbCache = new Map();
  function rgb(hex) {
    let v = rgbCache.get(hex);
    if (!v) {
      const h = hex.replace('#', '');
      const n = parseInt(h.length === 3 ? h.split('').map(x => x + x).join('') : h, 16);
      v = [(n >> 16) & 255, (n >> 8) & 255, n & 255];
      rgbCache.set(hex, v);
    }
    return v;
  }
  const mixCache = new Map();
  function mix(a, b, t, alpha = 1) {
    const key = `${a}${b}${t}${alpha}`;
    let s = mixCache.get(key);
    if (!s) {
      const A = rgb(a), B = rgb(b);
      const m = A.map((x, i) => Math.round(x + (B[i] - x) * t));
      s = `rgba(${m[0]},${m[1]},${m[2]},${alpha})`;
      if (mixCache.size > 4000) mixCache.clear();
      mixCache.set(key, s);
    }
    return s;
  }
  const sprites = new Map();
  function sprite(color) {
    let s = sprites.get(color);
    if (s) return s;
    s = document.createElement('canvas');
    s.width = s.height = 64;
    const g = s.getContext('2d');
    const [r, gg, b] = rgb(color);
    const grd = g.createRadialGradient(32, 32, 0, 32, 32, 32);
    grd.addColorStop(0, `rgba(${r},${gg},${b},1)`);
    grd.addColorStop(0.18, `rgba(${r},${gg},${b},0.6)`);
    grd.addColorStop(0.45, `rgba(${r},${gg},${b},0.16)`);
    grd.addColorStop(1, `rgba(${r},${gg},${b},0)`);
    g.fillStyle = grd;
    g.fillRect(0, 0, 64, 64);
    sprites.set(color, s);
    return s;
  }
  function glow(g, x, y, r, color, a, ry = r) {
    if (a <= 0.01 || r <= 0.5) return;
    g.globalAlpha = Math.min(1, a);
    g.drawImage(sprite(color), x - r, y - ry, r * 2, ry * 2);
  }

  // ---- plants -------------------------------------------------------------------------
  function addPlant(type, { pid = null, color, x, z, pitch = 0.5, preGrown = false, at }) {
    const now = at ?? performance.now() / 1000;
    const p = {
      type, pid, color, x: clamp(x, 0.02, 0.98), z, pitch, seed: rng(), lean: (rng() - 0.5) * 1.6,
      born: preGrown ? now - 40 : now, grow: 1.1, ambient: pid == null,
    };
    p.stem = mix(color, '#0b2a1c', 0.62);
    if (type === 'bell') { p.h = 0.1 + 0.24 * pitch; p.bells = 1 + Math.floor(rng() * 3); p.grow = 1.3; }
    else if (type === 'daisy') { p.h = 0.07 + 0.2 * pitch; p.petals = 7 + Math.floor(rng() * 5); p.size = 0.6 + rng() * 0.6; }
    else if (type === 'mushroom') {
      p.h = 0.025 + 0.04 * (1 - pitch); p.capW = 0.03 + 0.045 * (1 - pitch); p.grow = 0.9;
      p.cluster = Array.from({ length: 1 + Math.floor(rng() * 3) }, (_, i) => ({ dx: i ? (rng() - 0.5) * 0.05 : 0, k: i ? 0.45 + rng() * 0.35 : 1 }));
    } else if (type === 'puff') { p.h = 0.008 + rng() * 0.018; p.r = 0.005 + rng() * 0.006; p.grow = 0.5; }
    else if (type === 'star') { p.h = 0.02 + rng() * 0.035; p.r = 0.007 + rng() * 0.005; p.grow = 0.6; }
    else if (type === 'tuft') { p.h = 0.015 + rng() * 0.025; p.blades = 3 + Math.floor(rng() * 3); p.grow = 0.5; }
    else if (type === 'lily') { p.hT = 0.15 + 0.3 * pitch; p.hC = preGrown ? p.hT : 0.02; p.sing = preGrown ? 0 : 1; p.held = false; p.grow = 1.5; }
    else if (type === 'fern') { p.L = 0.16 + rng() * 0.1; p.max = 24; p.count = preGrown ? 24 : 0; p.active = !preGrown; p.lastAdd = now; }
    else if (type === 'vine') {
      p.pts = [[p.x, 0]];                 // [x fraction, height fraction above base]
      p.leaves = []; p.growing = true; p.bloom = 0; p.tx = p.x; p.len = 0; p.grow = 0.01;
    }
    if (preGrown && type === 'vine') { p.growing = false; }
    // keep the list sorted far → near
    let i = plants.length;
    while (i > 0 && plants[i - 1].z > z) i--;
    plants.splice(i, 0, p);
    return p;
  }

  function spot(pid) {
    const pl = pid != null ? players.get(pid) : null;
    if (pl) pl.home = clamp(pl.home + (rng() - 0.5) * 0.012, 0.06, 0.94);   // patches wander, so the garden fills
    const x = pl ? pl.home + gauss() * 0.11 : 0.03 + rng() * 0.94;
    const z = 0.12 + rng() * 0.88;
    const color = pl ? pl.color : MOON[Math.floor(rng() * MOON.length)];
    return { x, z, color };
  }

  // ---- events from the band ------------------------------------------------------------
  function event(ev) { pending.push(ev); }

  function apply(ev, now) {
    if (ev.kind === 'beat') { beat = ev.beat; pulse = ev.beat === 0 ? 1 : 0.6; return; }
    if (ev.kind === 'chord') { chord = ev.chord; nextChord = ev.next; chordGlow = 1; return; }
    const pl = ev.pid != null ? players.get(ev.pid) : null;
    if (pl && ev.inst && ev.inst !== 'drums') pl.inst = ev.inst;
    if (pl && ev.inst === 'drums') pl.inst = 'drums';
    if (ev.kind === 'note') {
      notes++;
      const s = spot(ev.pid);
      if (ev.x != null) s.x = ev.x;
      if (ev.inst === 'bells') addPlant('bell', { ...s, pid: ev.pid, pitch: ev.pitch, at: now });
      else if (ev.inst === 'pluck') addPlant('daisy', { ...s, pid: ev.pid, pitch: ev.pitch, at: now });
      else if (ev.inst === 'bass') {
        // a new mushroom now and then; in between, the last one glows again
        if (pl?.shroom && now - pl.shroom.born < 2.6) { pl.shroom.flash = now; ripple(pl.shroom.x, pl.shroom.z, s.color, 0.6); }
        else {
          const m = addPlant('mushroom', { ...s, z: 0.55 + rng() * 0.45, pid: ev.pid, pitch: ev.pitch, at: now });
          if (pl) pl.shroom = m;
          ripple(m.x, m.z, s.color, 0.6);
        }
      }
      else if (ev.inst === 'choir') {
        const lily = addPlant('lily', { ...s, pid: ev.pid, pitch: ev.pitch, at: now });
        lily.until = now + 2.6;
      } else if (ev.inst === 'arp') arpNote(pl, ev, now);
    } else if (ev.kind === 'drum') {
      notes += 0.5;
      const s = spot(ev.pid);
      const d = ev.drum;
      if (d === 'kick') { ripple(s.x, 0.7 + rng() * 0.3, s.color, 1); kick = 1; if (rng() < 0.25) addPlant('puff', { ...s, pid: ev.pid, at: now }); }
      else if (d === 'snare' || d === 'clap') { burst(s.x, s.z, s.color, 14); if (rng() < 0.3) addPlant('star', { ...s, pid: ev.pid, at: now }); }
      else if (d === 'lowtom' || d === 'hightom') { ripple(s.x, s.z, s.color, 0.5); if (rng() < 0.55) addPlant('puff', { ...s, pid: ev.pid, at: now }); }
      else { burst(s.x, s.z, s.color, 3); if (rng() < 0.35) addPlant('tuft', { ...s, pid: ev.pid, at: now }); }
    } else if (ev.kind === 'hold' && pl) {
      hold(pl, ev, now);
    }
  }

  function hold(pl, ev, now) {
    if (ev.ph === 's' || ev.ph === 'm') pl.aurT = ev.inst === 'arp' ? 0.55 : 1;
    else if (ev.ph === 'e') pl.aurT = 0;
    if (ev.inst === 'pads') {
      if (ev.ph === 's') {
        if (pl.vine) finishVine(pl.vine, now);
        const s = spot(pl.id);
        pl.vine = addPlant('vine', { ...s, z: 0.35 + rng() * 0.6, pid: pl.id, at: now });
        pl.vine.tx = clamp(pl.home + (ev.x - 0.5) * 0.3, 0.03, 0.97);
        pl.vine.speed = 0.05 + ev.y * 0.07;
      } else if (ev.ph === 'm' && pl.vine) {
        pl.vine.tx = clamp(pl.home + (ev.x - 0.5) * 0.3, 0.03, 0.97);
        pl.vine.speed = 0.05 + ev.y * 0.07;
      } else if (ev.ph === 'e' && pl.vine) { finishVine(pl.vine, now); pl.vine = null; }
    } else if (ev.inst === 'choir') {
      if (ev.ph === 's') {
        if (pl.lily) pl.lily.held = false;
        const s = spot(pl.id);
        pl.lily = addPlant('lily', { ...s, pid: pl.id, pitch: ev.y, at: now });
        pl.lily.held = true;
      } else if (ev.ph === 'm' && pl.lily) {
        pl.lily.hT = 0.15 + 0.3 * ev.y;
      } else if (ev.ph === 'e' && pl.lily) { pl.lily.held = false; pl.lily = null; }
    } else if (ev.inst === 'arp') {
      if (ev.ph === 's') {
        if (pl.fern) pl.fern.active = false;
        pl.fern = addPlant('fern', { ...spot(pl.id), pid: pl.id, at: now });
      } else if (ev.ph === 'e' && pl.fern) { pl.fern.active = false; pl.fern = null; }
    }
  }

  function arpNote(pl, ev, now) {
    if (!pl) return;
    if (!pl.fern || pl.fern.count >= pl.fern.max) {
      if (pl.fern) pl.fern.active = false;
      pl.fern = addPlant('fern', { ...spot(pl.id), pid: pl.id, at: now });
    }
    pl.fern.count++;
    pl.fern.lastAdd = now;
  }

  function finishVine(v, now) {
    v.growing = false;
    v.bloomAt = now;
    v.born = now - v.grow;                 // counts as grown from here
  }

  function ripple(x, z, color, size) { ripples.push({ x, z, color, size, t: 0 }); if (ripples.length > 40) ripples.shift(); }
  function burst(x, z, color, n) {
    for (let i = 0; i < n; i++) {
      const a = -Math.PI / 2 + (rng() - 0.5) * 2.2;
      const sp = 0.05 + rng() * 0.18;
      particles.push({ x, y: baseYf(z) - 0.01, vx: Math.cos(a) * sp * 0.6, vy: Math.sin(a) * sp, life: 0, max: 0.8 + rng() * 0.9, color, size: 0.004 + rng() * 0.005, kind: 'pollen' });
    }
    if (particles.length > 500) particles.splice(0, particles.length - 500);
  }
  const baseYf = z => 0.68 + 0.27 * z;

  // ---- per-frame update ------------------------------------------------------------------
  function update(now, dt) {
    if (!started) started = now;
    let keep = 0;
    for (const ev of pending) {                 // due events in the order they were made
      if (ev.at <= now) apply(ev, now);
      else pending[keep++] = ev;
    }
    pending.length = keep;
    pulse *= Math.exp(-dt * 5);
    kick *= Math.exp(-dt * 7);
    chordGlow *= Math.exp(-dt * 0.5);
    for (const pl of players.values()) {
      const d = (pl.aurT ?? 0) - (pl.aur ?? 0);
      pl.aur = (pl.aur ?? 0) + d * Math.min(1, dt * (d > 0 ? 1.6 : 0.45));
    }
    const elapsed = now - started;
    growth = clamp(0.12 + elapsed / 150 + notes / 500, 0, 1);

    for (const p of plants) {
      if (p.type === 'vine' && p.growing) growVine(p, dt, now);
      else if (p.type === 'lily') {
        p.hC += (p.hT - p.hC) * Math.min(1, dt * 2.2);
        const singing = p.held || (p.until && now < p.until);
        p.sing += ((singing ? 1 : 0.15) - p.sing) * Math.min(1, dt * 3);
        if (singing && rng() < dt * 7) seed(p);
      } else if (p.type === 'fern' && p.active && now - p.lastAdd > 4) p.active = false;
    }
    for (const r of ripples) r.t += dt;
    while (ripples.length && ripples[0].t > 1.2) ripples.shift();
    for (const q of particles) {
      q.life += dt;
      q.x += q.vx * dt * (H() / W());
      q.y += q.vy * dt;
      if (q.kind === 'pollen') { q.vy += 0.12 * dt; q.vx *= 1 - dt * 0.8; }
      else { q.x += Math.sin(q.life * 2 + q.ph) * 0.004 * dt * 10; }
    }
    for (let i = particles.length - 1; i >= 0; i--) if (particles[i].life > particles[i].max) particles.splice(i, 1);

    // bake old plants (a few per frame) so the live list stays small
    let baked = 0;
    for (let i = 0; i < plants.length && baked < 6; i++) {
      const p = plants[i];
      if (!settled(p, now)) continue;
      if (now - p.born > p.grow + 14 || plants.length > MAX_LIVE) { bakePlant(p, now); plants.splice(i, 1); i--; baked++; }
    }
  }

  function settled(p, now) {
    if (p.type === 'vine') return !p.growing && now - (p.bloomAt ?? 0) > 2;
    if (p.type === 'lily') return !p.held && !(p.until && now < p.until + 2) && Math.abs(p.hT - p.hC) < 0.002;
    if (p.type === 'fern') return !p.active;
    return now - p.born > p.grow + 1;
  }

  function growVine(v, dt, now) {
    if (v.len > 0.48) return;
    v.acc = (v.acc ?? 0) + v.speed * dt;
    if (v.acc < 0.008) return;
    const last = v.pts[v.pts.length - 1];
    const age = now - v.born;
    const ny = last[1] + v.acc;
    v.acc = 0;
    const nx = last[0] + clamp(v.tx - last[0], -0.005, 0.005) + Math.sin(age * 2.4 + v.seed * 9) * 0.0035;
    v.len += Math.hypot((nx - last[0]) * W() / H(), ny - last[1]);
    v.pts.push([nx, ny]);
    if (v.pts.length % 3 === 0) v.leaves.push({ i: v.pts.length - 1, side: v.leaves.length % 2 ? 1 : -1, born: now, size: 0.7 + rng() * 0.5 });
  }

  function seed(p) {
    const x = p.x, y = baseYf(p.z) - p.hC * scaleZ(p.z) - 0.015;
    particles.push({ x: x + (rng() - 0.5) * 0.01, y, vx: (rng() - 0.5) * 0.02, vy: -0.03 - rng() * 0.05, life: 0, max: 3 + rng() * 2.5, color: p.color, size: 0.004 + rng() * 0.004, kind: 'seed', ph: rng() * 7 });
  }

  // ---- drawing -------------------------------------------------------------------------
  function bakePlant(p, now) {
    ensureBake();
    const g = bake.ctx;
    g.setTransform(bake.dpr, 0, 0, bake.dpr, 0, 0);
    g.globalAlpha = 1;
    drawPlant(g, p, now, 0, true);
    g.globalCompositeOperation = 'source-over';
    g.globalAlpha = 1;
    bakedRecent++;
  }

  function ensureBake() {
    const cw = c.canvas.width, ch = c.canvas.height;
    if (bake && bake.canvas.width === cw && bake.canvas.height === ch) return;
    const cv = document.createElement('canvas');
    cv.width = cw; cv.height = ch;
    const g = cv.getContext('2d');
    if (bake) g.drawImage(bake.canvas, 0, 0, cw, ch);
    bake = { canvas: cv, ctx: g, dpr: c.dpr };
  }

  // Fade the baked layer a touch when lots is being baked, so a busy room never turns to mush.
  let fadeClock = 0;
  function fadeBake(dt) {
    fadeClock += dt;
    if (fadeClock < 2 || !bake) return;
    fadeClock = 0;
    if (bakedRecent > 40) {
      const g = bake.ctx;
      g.setTransform(1, 0, 0, 1, 0, 0);
      g.globalCompositeOperation = 'destination-out';
      g.globalAlpha = Math.min(0.12, bakedRecent / 1000);
      g.fillStyle = '#000';
      g.fillRect(0, 0, bake.canvas.width, bake.canvas.height);
      g.globalCompositeOperation = 'source-over';
      g.globalAlpha = 1;
    }
    bakedRecent = 0;
  }

  function drawPlant(g, p, now, pul, baked = false) {
    const Wd = W(), Hd = H();
    const s = scaleZ(p.z);
    const bx = p.x * Wd, by = baseY(p.z);
    const age = now - p.born;
    const gr = ease(age / p.grow);
    const fresh = baked ? 0 : Math.max(0, 1 - age / 0.6, p.flash ? 1 - (now - p.flash) / 0.5 : 0);
    const beatAmp = baked ? 0 : pul * (0.35 + 0.65 * Math.exp(-age / 10));
    const sway = baked ? 0 : Math.sin(now * 0.8 + p.seed * 10 + p.x * 3) * 0.02;
    const dim = p.ambient ? 0.7 : 1;
    const depthA = (0.55 + 0.45 * p.z) * dim * (baked ? 0.8 : 1);
    g.globalCompositeOperation = 'source-over';
    g.lineCap = 'round';

    switch (p.type) {
      case 'bell': {
        const hp = p.h * Hd * s;
        const gs = Math.min(1, gr / 0.7);
        const x1 = bx + p.lean * hp * 0.45 + sway * hp, y1 = by - hp * 0.8;
        const cx = bx + p.lean * hp * 0.05 + sway * hp * 0.5, cy = by - hp * 1.15;
        g.globalAlpha = depthA;
        g.strokeStyle = p.stem;
        g.lineWidth = Math.max(1, 2 * s);
        quadPart(g, bx, by, cx, cy, x1, y1, gs);
        const open = ease((gr - 0.55) / 0.45);
        if (open <= 0) break;
        for (let k = 0; k < p.bells; k++) {
          const t = 1 - k * 0.2;
          const [qx, qy] = quadAt(bx, by, cx, cy, x1, y1, t);
          const r = Hd * 0.015 * s * (1 - k * 0.12) * open * (1 + 0.18 * beatAmp);
          const mx = qx, my = qy + r * 0.8;
          g.globalAlpha = depthA;
          g.strokeStyle = p.stem;
          g.lineWidth = Math.max(0.8, s);
          g.beginPath(); g.moveTo(qx, qy); g.lineTo(mx, my - r * 0.2); g.stroke();
          g.fillStyle = mix(p.color, '#ffffff', 0.15);
          g.beginPath();
          g.moveTo(mx, my - r * 0.25);
          g.quadraticCurveTo(mx + r * 0.95, my, mx + r * 0.85, my + r * 1.15);
          g.quadraticCurveTo(mx, my + r * 0.85, mx - r * 0.85, my + r * 1.15);
          g.quadraticCurveTo(mx - r * 0.95, my, mx, my - r * 0.25);
          g.fill();
          g.globalCompositeOperation = 'lighter';
          glow(g, mx, my + r * 1.1, r * (2.8 + 3 * fresh), p.color, (0.3 + 0.45 * beatAmp + fresh) * depthA);
          g.globalCompositeOperation = 'source-over';
        }
        break;
      }
      case 'daisy': {
        const hp = p.h * Hd * s;
        const gs = Math.min(1, gr / 0.6);
        const tx = bx + p.lean * hp * 0.18 + sway * hp, ty = by - hp;
        const cx = bx + p.lean * hp * 0.02, cy = by - hp * 0.5;
        g.globalAlpha = depthA;
        g.strokeStyle = p.stem;
        g.lineWidth = Math.max(1, 1.8 * s);
        quadPart(g, bx, by, cx, cy, tx, ty, gs);
        if (gs > 0.4) {
          const [lx, ly] = quadAt(bx, by, cx, cy, tx, ty, 0.3);
          g.fillStyle = mix(p.color, '#1d5a3a', 0.7, 1);
          const L = hp * 0.13 * ease((gs - 0.4) / 0.6);
          leaf(g, lx, ly, L, -0.9 + p.lean * 0.2);
          leaf(g, lx, ly, L * 0.8, Math.PI + 0.9 + p.lean * 0.2);
        }
        const open = ease((gr - 0.5) / 0.5);
        if (open <= 0) break;
        const r = Hd * 0.019 * s * p.size * open * (1 + 0.15 * beatAmp);
        g.globalCompositeOperation = 'lighter';
        glow(g, tx, ty, r * (3 + 3 * fresh), p.color, (0.22 + 0.35 * beatAmp + fresh) * depthA);
        g.globalCompositeOperation = 'source-over';
        g.globalAlpha = depthA * 0.92;
        g.fillStyle = mix(p.color, '#ffffff', 0.12);
        for (let i = 0; i < p.petals; i++) {
          const a = (i / p.petals) * Math.PI * 2 + p.seed * 6;
          g.beginPath();
          g.ellipse(tx + Math.cos(a) * r * 0.62, ty + Math.sin(a) * r * 0.62 * 0.8, r * 0.6, r * 0.2, a, 0, Math.PI * 2);
          g.fill();
        }
        g.fillStyle = mix(p.color, '#fff4c8', 0.75);
        g.beginPath(); g.arc(tx, ty, r * 0.28, 0, Math.PI * 2); g.fill();
        break;
      }
      case 'mushroom': {
        for (const m of p.cluster) {
          const x = bx + m.dx * Hd * s;
          const sh = p.h * Hd * s * m.k * ease(gr / 0.5);
          const cw = p.capW * Hd * s * m.k * ease((gr - 0.25) / 0.75) * (1 + 0.1 * beatAmp);
          g.globalAlpha = depthA * 0.8;
          g.fillStyle = mix(p.color, '#b9b4ab', 0.55);
          const sw = Math.max(1.5, cw * 0.14 + 2 * s);
          g.beginPath();
          g.moveTo(x - sw * 0.6, by);
          g.quadraticCurveTo(x - sw * 0.35, by - sh * 0.5, x - sw * 0.4, by - sh);
          g.lineTo(x + sw * 0.4, by - sh);
          g.quadraticCurveTo(x + sw * 0.35, by - sh * 0.5, x + sw * 0.6, by);
          g.fill();
          if (cw > 1) {
            g.globalCompositeOperation = 'lighter';
            glow(g, x, by - sh + cw * 0.08, cw * (1.1 + fresh), p.color, (0.25 + 0.4 * beatAmp + fresh) * depthA);
            g.globalCompositeOperation = 'source-over';
            g.globalAlpha = depthA;
            const grd = g.createLinearGradient(x, by - sh - cw * 0.35, x, by - sh);
            grd.addColorStop(0, mix(p.color, '#ffffff', 0.25));
            grd.addColorStop(1, mix(p.color, '#120818', 0.35));
            g.fillStyle = grd;
            g.beginPath();
            g.ellipse(x, by - sh, cw * 0.5, cw * 0.34, 0, Math.PI, Math.PI * 2);
            g.closePath();
            g.fill();
            g.fillStyle = mix(p.color, '#ffffff', 0.8, 0.85);
            for (let k = 0; k < 3; k++) {
              const a = Math.PI * (1.2 + k * 0.3 + p.seed * 0.1);
              g.beginPath();
              g.arc(x + Math.cos(a) * cw * 0.3, by - sh + Math.sin(a) * cw * 0.2, cw * 0.045, 0, Math.PI * 2);
              g.fill();
            }
          }
        }
        break;
      }
      case 'puff': {
        const sh = p.h * Hd * s * gr;
        const r = p.r * Hd * s * gr * (1 + 0.25 * beatAmp);
        g.globalAlpha = depthA;
        g.strokeStyle = p.stem;
        g.lineWidth = Math.max(0.8, s);
        g.beginPath(); g.moveTo(bx, by); g.lineTo(bx + sway * sh, by - sh); g.stroke();
        g.globalCompositeOperation = 'lighter';
        glow(g, bx + sway * sh, by - sh, r * (3.2 + 3 * fresh), p.color, (0.35 + 0.4 * beatAmp + fresh) * depthA);
        g.globalCompositeOperation = 'source-over';
        g.globalAlpha = depthA * 0.9;
        g.fillStyle = mix(p.color, '#ffffff', 0.45);
        g.beginPath(); g.arc(bx + sway * sh, by - sh, r, 0, Math.PI * 2); g.fill();
        break;
      }
      case 'star': {
        const sh = p.h * Hd * s * Math.min(1, gr * 1.4);
        const r = p.r * Hd * s * ease((gr - 0.3) / 0.7) * (1 + 0.3 * beatAmp);
        const tx = bx + sway * sh, ty = by - sh;
        g.globalAlpha = depthA;
        g.strokeStyle = p.stem;
        g.lineWidth = Math.max(0.8, s);
        g.beginPath(); g.moveTo(bx, by); g.lineTo(tx, ty); g.stroke();
        if (r > 0.5) {
          g.globalCompositeOperation = 'lighter';
          glow(g, tx, ty, r * (3 + 3 * fresh), p.color, (0.35 + 0.45 * beatAmp + fresh) * depthA);
          g.globalCompositeOperation = 'source-over';
          g.fillStyle = mix(p.color, '#ffffff', 0.5);
          g.globalAlpha = depthA;
          g.beginPath();
          for (let i = 0; i < 8; i++) {
            const a = (i / 8) * Math.PI * 2 + p.seed;
            const rr = i % 2 ? r * 0.3 : r;
            g.lineTo(tx + Math.cos(a) * rr, ty + Math.sin(a) * rr);
          }
          g.closePath(); g.fill();
        }
        break;
      }
      case 'tuft': {
        const hp = p.h * Hd * s * gr;
        for (let i = 0; i < p.blades; i++) {
          const a = (i / (p.blades - 1 || 1) - 0.5) * 1.1 + p.lean * 0.2;
          const tx = bx + Math.sin(a) * hp * 0.7 + sway * hp, ty = by - Math.cos(a) * hp * (1 - Math.abs(a) * 0.2);
          g.globalAlpha = depthA;
          g.strokeStyle = mix(p.color, '#123c2a', 0.55);
          g.lineWidth = Math.max(0.8, 1.4 * s);
          g.beginPath(); g.moveTo(bx + i - p.blades / 2, by); g.quadraticCurveTo(bx, by - hp * 0.5, tx, ty); g.stroke();
          g.globalCompositeOperation = 'lighter';
          glow(g, tx, ty, Hd * 0.006 * s * (1 + 2 * fresh + beatAmp), p.color, (0.5 + fresh) * depthA);
          g.globalCompositeOperation = 'source-over';
        }
        break;
      }
      case 'lily': {
        const hp = p.hC * Hd * s;
        const tx = bx + sway * hp * 0.8, ty = by - hp;
        g.globalAlpha = depthA;
        g.strokeStyle = p.stem;
        g.lineWidth = Math.max(1, 1.6 * s);
        g.beginPath(); g.moveTo(bx, by); g.quadraticCurveTo(bx + p.lean * hp * 0.1, by - hp * 0.5, tx, ty); g.stroke();
        g.fillStyle = mix(p.color, '#1d5a3a', 0.72);
        leaf(g, bx, by, hp * 0.3, -1.25 + p.lean * 0.1);
        leaf(g, bx, by, hp * 0.24, Math.PI + 1.3);
        const r = Hd * 0.017 * s * (1 + 0.08 * beatAmp + 0.15 * p.sing);
        g.globalCompositeOperation = 'lighter';
        glow(g, tx, ty - r * 0.6, r * (4 + 4 * p.sing), p.color, (0.25 + 0.55 * p.sing + 0.25 * beatAmp) * depthA);
        g.globalCompositeOperation = 'source-over';
        g.globalAlpha = depthA * 0.95;
        const grd = g.createRadialGradient(tx, ty - r * 0.6, 0, tx, ty - r * 0.6, r * 1.4);
        grd.addColorStop(0, mix(p.color, '#ffffff', 0.25 + 0.5 * p.sing));
        grd.addColorStop(1, mix(p.color, '#1a0f2a', 0.3));
        g.fillStyle = grd;
        g.beginPath();
        g.moveTo(tx, ty + r * 0.2);
        g.bezierCurveTo(tx + r * 1.2, ty, tx + r * 0.7, ty - r * 1.5, tx, ty - r * 1.9);
        g.bezierCurveTo(tx - r * 0.7, ty - r * 1.5, tx - r * 1.2, ty, tx, ty + r * 0.2);
        g.fill();
        break;
      }
      case 'fern': {
        const L = p.L * Hd * s;
        const x1 = bx + p.lean * L * 0.55 + sway * L, y1 = by - L * 0.85;
        const cx = bx + p.lean * L * 0.1, cy = by - L * 1.2;
        const reveal = Math.min(1, (p.count + 1.5) / (p.max + 1.5));
        g.globalAlpha = depthA;
        g.strokeStyle = p.stem;
        g.lineWidth = Math.max(1, 1.8 * s);
        quadPart(g, bx, by, cx, cy, x1, y1, reveal);
        g.fillStyle = mix(p.color, '#ffffff', 0.05, 1);
        for (let i = 0; i < p.count; i++) {
          const t = (i + 1) / (p.max + 1.5);
          const [qx, qy] = quadAt(bx, by, cx, cy, x1, y1, t);
          const [dx, dy] = quadTan(bx, by, cx, cy, x1, y1, t);
          const a = Math.atan2(dy, dx);
          const len = L * 0.16 * (1 - t * 0.55);
          const isNew = !baked && i === p.count - 1 && now - p.lastAdd < 0.4;
          g.globalAlpha = depthA * 0.85;
          leaf(g, qx, qy, len, a - 1.1);
          leaf(g, qx, qy, len, a + 1.1);
          if (isNew) {
            g.globalCompositeOperation = 'lighter';
            glow(g, qx, qy, len * 2.2, p.color, 0.9 * depthA);
            g.globalCompositeOperation = 'source-over';
          }
        }
        if (p.active || reveal < 1) {
          // the fiddlehead curl at the growing tip
          const [qx, qy] = quadAt(bx, by, cx, cy, x1, y1, reveal);
          g.globalAlpha = depthA;
          g.strokeStyle = mix(p.color, '#ffffff', 0.2);
          g.lineWidth = Math.max(1, 1.5 * s);
          g.beginPath();
          const r0 = L * 0.05;
          for (let k = 0; k <= 20; k++) {
            const a = k * 0.5 + (p.lean > 0 ? 0 : Math.PI);
            const rr = r0 * (1 - k / 22);
            const px = qx + Math.cos(a) * rr * (p.lean > 0 ? 1 : -1), py = qy - r0 + Math.sin(a) * rr;
            k ? g.lineTo(px, py) : g.moveTo(px, py);
          }
          g.stroke();
          if (!baked) {
            g.globalCompositeOperation = 'lighter';
            glow(g, qx, qy - r0, L * 0.12, p.color, (0.4 + 0.5 * beatAmp) * depthA);
            g.globalCompositeOperation = 'source-over';
          }
        }
        break;
      }
      case 'vine': {
        if (p.pts.length < 2) break;
        const pts = p.pts.map(([x, h]) => [x * Wd, by - h * Hd * s]);
        const swayAt = (i) => (baked ? 0 : Math.sin(now * 0.9 + i * 0.15 + p.seed * 7) * (i / pts.length) * Hd * 0.006);
        g.globalAlpha = depthA;
        g.strokeStyle = p.stem;
        g.lineWidth = Math.max(1.2, 2.6 * s);
        g.beginPath();
        g.moveTo(pts[0][0], pts[0][1]);
        for (let i = 1; i < pts.length; i++) g.lineTo(pts[i][0] + swayAt(i), pts[i][1]);
        g.stroke();
        g.fillStyle = mix(p.color, '#2f7a4c', 0.55, 1);
        for (const lf of p.leaves) {
          const a = pts[lf.i], b = pts[Math.max(0, lf.i - 1)];
          if (!a) continue;
          const ang = Math.atan2(a[1] - b[1], a[0] - b[0]) + lf.side * 1.0;
          const L = Hd * 0.018 * s * lf.size * (baked ? 1 : ease((now - lf.born) / 0.6));
          g.globalAlpha = depthA * 0.9;
          leaf(g, a[0] + swayAt(lf.i), a[1], L, ang);
        }
        const tip = pts[pts.length - 1];
        const tx = tip[0] + swayAt(pts.length - 1), ty = tip[1];
        if (p.growing && !baked) {
          g.globalCompositeOperation = 'lighter';
          glow(g, tx, ty, Hd * 0.03 * s * (1 + 0.4 * beatAmp), p.color, 0.8 * depthA);
          g.globalCompositeOperation = 'source-over';
        }
        if (p.bloomAt) {
          const open = baked ? 1 : ease((now - p.bloomAt) / 0.9);
          const r = Hd * 0.02 * s * open * (1 + 0.15 * beatAmp);
          g.globalCompositeOperation = 'lighter';
          glow(g, tx, ty, r * 3.5, p.color, (0.35 + 0.4 * beatAmp) * depthA);
          g.globalCompositeOperation = 'source-over';
          g.globalAlpha = depthA * 0.95;
          g.fillStyle = mix(p.color, '#ffffff', 0.2);
          for (let i = 0; i < 5; i++) {
            const a = (i / 5) * Math.PI * 2 + p.seed * 3;
            g.beginPath();
            g.ellipse(tx + Math.cos(a) * r * 0.55, ty + Math.sin(a) * r * 0.55, r * 0.55, r * 0.33, a, 0, Math.PI * 2);
            g.fill();
          }
          g.fillStyle = mix(p.color, '#fff4c8', 0.8);
          g.beginPath(); g.arc(tx, ty, r * 0.25, 0, Math.PI * 2); g.fill();
        }
        break;
      }
    }
    g.globalAlpha = 1;
    g.globalCompositeOperation = 'source-over';
  }

  function leaf(g, x, y, len, ang) {
    if (len < 0.8) return;
    const ex = x + Math.cos(ang) * len, ey = y + Math.sin(ang) * len;
    const nx = -Math.sin(ang) * len * 0.32, ny = Math.cos(ang) * len * 0.32;
    const mx = (x + ex) / 2, my = (y + ey) / 2;
    g.beginPath();
    g.moveTo(x, y);
    g.quadraticCurveTo(mx + nx, my + ny, ex, ey);
    g.quadraticCurveTo(mx - nx, my - ny, x, y);
    g.fill();
  }

  function quadAt(x0, y0, cx, cy, x1, y1, t) {
    const u = 1 - t;
    return [u * u * x0 + 2 * u * t * cx + t * t * x1, u * u * y0 + 2 * u * t * cy + t * t * y1];
  }
  function quadTan(x0, y0, cx, cy, x1, y1, t) {
    return [2 * (1 - t) * (cx - x0) + 2 * t * (x1 - cx), 2 * (1 - t) * (cy - y0) + 2 * t * (y1 - cy)];
  }
  // Stroke the first fraction t of a quadratic curve (de Casteljau split).
  function quadPart(g, x0, y0, cx, cy, x1, y1, t) {
    if (t <= 0) return;
    const ax = x0 + (cx - x0) * t, ay = y0 + (cy - y0) * t;
    const [ex, ey] = quadAt(x0, y0, cx, cy, x1, y1, t);
    g.beginPath();
    g.moveTo(x0, y0);
    g.quadraticCurveTo(ax, ay, ex, ey);
    g.stroke();
  }

  // ---- the scene -------------------------------------------------------------------------------
  function lerpHex(a, b, t) { return mix(a, b, Math.round(clamp(t, 0, 1) * 100) / 100); }

  function draw(now, dt) {
    const Wd = W(), Hd = H();
    ctx.setTransform(c.dpr, 0, 0, c.dpr, 0, 0);
    ctx.globalCompositeOperation = 'source-over';
    ctx.globalAlpha = 1;
    const prog = clamp(progress ?? (now - started) / 90, 0, 1);
    const horizonY = Hd * 0.64;

    // sky, warming from night towards a violet pre-dawn over the run
    const sky = ctx.createLinearGradient(0, 0, 0, horizonY);
    sky.addColorStop(0, lerpHex('#04061a', '#0a0a2a', prog));
    sky.addColorStop(0.55, lerpHex('#0b1638', '#251a4a', prog));
    sky.addColorStop(1, lerpHex('#1b2d5c', '#7a4a78', prog));
    ctx.fillStyle = sky;
    ctx.fillRect(0, 0, Wd, horizonY + 2);

    // stars
    ctx.fillStyle = '#ffffff';
    for (const st of stars) {
      const tw = 0.45 + 0.55 * Math.sin(now * st.sp + st.ph) ** 2;
      ctx.globalAlpha = tw * (1 - prog * 0.5) * (0.4 + 0.6 * (1 - st.y / 0.62));
      ctx.fillRect(st.x * Wd, st.y * Hd, st.r, st.r);
    }
    ctx.globalAlpha = 1;

    // moon
    ctx.globalCompositeOperation = 'lighter';
    const mx = Wd * 0.8, my = Hd * 0.17, mr = Hd * 0.04;
    glow(ctx, mx, my, mr * 7, '#6b7fd6', 0.35 + 0.08 * pulse);
    glow(ctx, mx, my, mr * 2.4, '#e9ecff', 0.5);
    ctx.globalCompositeOperation = 'source-over';
    ctx.globalAlpha = 1;
    ctx.fillStyle = '#eef0ff';
    ctx.beginPath(); ctx.arc(mx, my, mr, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = 'rgba(160,170,220,0.35)';
    ctx.beginPath(); ctx.arc(mx - mr * 0.3, my - mr * 0.2, mr * 0.22, 0, Math.PI * 2); ctx.fill();
    ctx.beginPath(); ctx.arc(mx + mr * 0.35, my + mr * 0.3, mr * 0.14, 0, Math.PI * 2); ctx.fill();

    drawAurora(now, Wd, Hd);

    // horizon glow and hills
    ctx.globalCompositeOperation = 'lighter';
    glow(ctx, Wd * 0.5, horizonY, Wd * 0.7, lerpHex('#24346e', '#8a4a7a', prog), 0.35 + 0.1 * pulse, Hd * 0.14);
    ctx.globalCompositeOperation = 'source-over';
    hills(Wd, Hd, horizonY - Hd * 0.045, Hd * 0.04, 0.0021, 1.3, lerpHex('#101b3d', '#24204a', prog));
    hills(Wd, Hd, horizonY - Hd * 0.01, Hd * 0.03, 0.0037, 4.1, lerpHex('#0a1229', '#171631', prog));

    // ground
    const gy = horizonY + Hd * 0.01;
    const grd = ctx.createLinearGradient(0, gy, 0, Hd);
    grd.addColorStop(0, '#0a1622');
    grd.addColorStop(0.4, '#08141a');
    grd.addColorStop(1, '#040a0c');
    ctx.fillStyle = grd;
    ctx.fillRect(0, gy, Wd, Hd - gy);
    // a soft light pool under each player's patch, and a pulse on the kick
    ctx.globalCompositeOperation = 'lighter';
    for (const pl of players.values()) glow(ctx, pl.home * Wd, Hd * 0.84, Wd * 0.09, pl.color, 0.12 + 0.12 * pulse, Hd * 0.06);
    if (kick > 0.02) glow(ctx, Wd * 0.5, Hd * 0.9, Wd * 0.6, '#3a5a8a', kick * 0.18, Hd * 0.12);
    ctx.globalCompositeOperation = 'source-over';
    ctx.globalAlpha = 1;

    if (bake) ctx.drawImage(bake.canvas, 0, 0, Wd, Hd);

    drawGrass(now, 0, 0.5);
    for (const p of plants) drawPlant(ctx, p, now, pulse);
    drawGrass(now, 0.5, 1.01);

    // ripples on the ground
    ctx.globalCompositeOperation = 'lighter';
    for (const r of ripples) {
      const k = r.t / 1.2;
      const rx = Hd * 0.13 * r.size * scaleZ(r.z) * ease(k * 1.4);
      ctx.globalAlpha = (1 - k) * 0.7;
      ctx.strokeStyle = r.color;
      ctx.lineWidth = Math.max(1, 3 * (1 - k));
      ctx.beginPath();
      ctx.ellipse(r.x * Wd, baseY(r.z), rx, rx * 0.16, 0, 0, Math.PI * 2);
      ctx.stroke();
    }
    // pollen and seeds
    for (const q of particles) {
      const a = Math.min(1, q.life * 4) * (1 - q.life / q.max);
      glow(ctx, q.x * Wd, q.y * Hd, q.size * Hd * 2.2, q.color, a);
    }
    // fireflies: more of them as the garden grows
    const nFlies = Math.floor(18 + growth * 52);
    for (let i = 0; i < nFlies; i++) {
      const f = flies[i];
      const t = now * f.sp * 0.1 + f.ph;
      const x = (f.x + Math.sin(t * 1.3) * 0.04 + Math.sin(t * 0.37) * 0.06 + 1) % 1;
      const y = f.y + Math.sin(t * 1.7 + f.i) * 0.03;
      const blink = Math.max(0, Math.sin(now * (0.6 + f.sp) + f.ph * 3)) ** 3;
      glow(ctx, x * Wd, y * Hd, Hd * 0.012 * (0.6 + 0.6 * pulse), FIREFLY, 0.15 + blink * 0.7);
    }
    ctx.globalCompositeOperation = 'source-over';
    ctx.globalAlpha = 1;

    if (showHud) hud(Wd, Hd, now);
    fadeBake(dt);
  }

  // Aurora curtains: a faint one always breathing with the chords, and one in each
  // player's colour while they hold pads, choir or arp.
  const curtains = new Map();
  function curtain(color) {
    let cv = curtains.get(color);
    if (cv) return cv;
    cv = document.createElement('canvas');
    cv.width = 2; cv.height = 128;
    const g = cv.getContext('2d');
    const [r, gg, b] = rgb(color);
    const grd = g.createLinearGradient(0, 0, 0, 128);
    grd.addColorStop(0, `rgba(${r},${gg},${b},0)`);
    grd.addColorStop(0.7, `rgba(${r},${gg},${b},0.45)`);
    grd.addColorStop(0.9, `rgba(${r},${gg},${b},1)`);
    grd.addColorStop(1, `rgba(${r},${gg},${b},0)`);
    g.fillStyle = grd;
    g.fillRect(0, 0, 2, 128);
    curtains.set(color, cv);
    return cv;
  }
  function drawAurora(now, Wd, Hd) {
    const bands = [{ color: '#58e0c0', a: 0.09 + 0.04 * Math.sin(now * 0.23) + chordGlow * 0.1, ph: 0.7, y: 0.36 }];
    for (const pl of players.values()) {
      if ((pl.aur ?? 0) > 0.01) bands.push({ color: pl.color, a: pl.aur * 0.32, ph: pl.home * 13, y: 0.24 + pl.home * 0.16 });
    }
    // many players holding at once share the sky rather than whiting it out
    for (let i = 1, k = Math.min(1, 1.7 / Math.sqrt(bands.length)); i < bands.length; i++) bands[i].a *= k;
    ctx.globalCompositeOperation = 'lighter';
    const step = Math.max(4, Math.round(Wd / 220));
    for (const b of bands) {
      const sp = curtain(b.color);
      const thick = Hd * 0.16;
      for (let x = 0; x < Wd; x += step) {
        const k = x / Wd;
        const yc = Hd * b.y + Math.sin(k * 5.1 + now * 0.31 + b.ph) * Hd * 0.045 + Math.sin(k * 11.3 - now * 0.17 + b.ph * 2) * Hd * 0.018;
        const ray = 0.35 + 0.65 * Math.sin(k * 37 + now * 0.9 + b.ph) ** 2;
        const edge = Math.min(1, k * 6, (1 - k) * 6);
        ctx.globalAlpha = Math.min(1, b.a * ray * edge * (1 + 0.25 * pulse));
        ctx.drawImage(sp, x, yc - thick * ray, step + 1, thick * (0.4 + ray) * 1.05);
      }
    }
    ctx.globalCompositeOperation = 'source-over';
    ctx.globalAlpha = 1;
  }

  function hills(Wd, Hd, y, amp, freq, ph, color) {
    ctx.fillStyle = color;
    ctx.beginPath();
    ctx.moveTo(0, Hd);
    for (let x = 0; x <= Wd + 20; x += 20) {
      const k = x / Hd;
      ctx.lineTo(x, y - amp * (Math.sin(k * freq * 1000 + ph) * 0.6 + Math.sin(k * freq * 2300 + ph * 2) * 0.3 + 0.5));
    }
    ctx.lineTo(Wd, Hd);
    ctx.closePath();
    ctx.fill();
  }

  function drawGrass(now, z0, z1) {
    const Wd = W(), Hd = H();
    const hk = 0.3 + 0.7 * growth;
    ctx.globalAlpha = 1;
    ctx.lineCap = 'round';
    for (const [lo, hi, col, wdt] of [[0, 0.34, '#10261f', 1], [0.34, 0.67, '#143326', 1.4], [0.67, 1.01, '#18402c', 1.9]]) {
      const a = Math.max(lo, z0), b = Math.min(hi, z1);
      if (a >= b) continue;
      ctx.strokeStyle = col;
      ctx.lineWidth = wdt * (Hd / 1080) * 1.6;
      ctx.beginPath();
      for (const gb of grass) {
        if (gb.z < a || gb.z >= b) continue;
        const x = gb.x * Wd, y = baseY(gb.z);
        const h = gb.h * Hd * scaleZ(gb.z) * hk;
        const sw = Math.sin(now * 1.1 + gb.ph + gb.x * 4) * h * 0.25 + gb.lean * h;
        ctx.moveTo(x, y);
        ctx.quadraticCurveTo(x + sw * 0.3, y - h * 0.6, x + sw, y - h);
      }
      ctx.stroke();
    }
  }

  // Top-left: who's playing what. Top-centre: the chord and the beat.
  function hud(Wd, Hd, now) {
    const u = Hd / 1080;
    ctx.textBaseline = 'middle';
    // chord
    ctx.textAlign = 'center';
    ctx.globalAlpha = 0.9;
    ctx.fillStyle = '#eef2ff';
    ctx.font = `600 ${Math.round(40 * u)}px system-ui, -apple-system, Segoe UI, sans-serif`;
    if (chord) ctx.fillText(chord, Wd / 2, 52 * u);
    ctx.globalAlpha = 0.5;
    ctx.font = `500 ${Math.round(18 * u)}px system-ui, -apple-system, Segoe UI, sans-serif`;
    ctx.fillText(`${KEY_NAME} · ${BPM} bpm${nextChord ? ` · next ${nextChord}` : ''}`, Wd / 2, 88 * u);
    for (let i = 0; i < 4; i++) {
      const on = i === beat;
      ctx.globalAlpha = on ? 0.55 + 0.45 * pulse : 0.22;
      ctx.fillStyle = on ? '#ffffff' : '#9aa8d8';
      ctx.beginPath();
      ctx.arc(Wd / 2 + (i - 1.5) * 22 * u, 112 * u, (on ? 5 + 2 * pulse : 4) * u, 0, Math.PI * 2);
      ctx.fill();
    }
    // players
    ctx.textAlign = 'left';
    const list = [...players.values()];
    const row = 30 * u;
    let y = 40 * u;
    if (!list.length) {
      ctx.globalAlpha = 0.55 + 0.15 * Math.sin(now * 1.5);
      ctx.fillStyle = '#dfe6ff';
      ctx.font = `500 ${Math.round(20 * u)}px system-ui, -apple-system, Segoe UI, sans-serif`;
      ctx.fillText('📱 Join on your phone and play an instrument', 32 * u, y);
    }
    ctx.font = `600 ${Math.round(19 * u)}px system-ui, -apple-system, Segoe UI, sans-serif`;
    for (const pl of list.slice(0, 16)) {
      const inst = INST[pl.inst];
      ctx.globalAlpha = 0.9;
      ctx.fillStyle = pl.color;
      ctx.beginPath(); ctx.arc(40 * u, y, 8 * u, 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = '#f2f4ff';
      ctx.fillText(pl.name.slice(0, 16), 58 * u, y);
      const w = ctx.measureText(pl.name.slice(0, 16)).width;
      ctx.globalAlpha = 0.6;
      ctx.fillText(inst ? `${inst.emoji} ${inst.name}` : '', 58 * u + w + 12 * u, y);
      y += row;
    }
    ctx.globalAlpha = 1;
  }

  // ---- public ------------------------------------------------------------------------------
  function seedGarden(n) {
    const now = performance.now() / 1000;
    const types = ['daisy', 'daisy', 'bell', 'bell', 'mushroom', 'fern', 'lily', 'tuft', 'tuft', 'puff', 'star'];
    for (let i = 0; i < n; i++) {
      const t = types[Math.floor(rng() * types.length)];
      addPlant(t, { x: 0.03 + rng() * 0.94, z: 0.1 + rng() * 0.9, color: MOON[Math.floor(rng() * MOON.length)], pitch: rng(), preGrown: true, at: now });
    }
  }

  return {
    event, update, draw, seedGarden,
    addPlayer(p, inst) {
      players.set(p.id, { id: p.id, name: p.name, color: p.color, inst, home: homeOf(p.index), vine: null, lily: null, fern: null });
    },
    removePlayer(id) {
      const pl = players.get(id);
      if (!pl) return;
      if (pl.vine) finishVine(pl.vine, performance.now() / 1000);
      if (pl.lily) pl.lily.held = false;
      if (pl.fern) pl.fern.active = false;
      players.delete(id);
    },
    setInstrument(id, inst) { const pl = players.get(id); if (pl) pl.inst = inst; },
    set progress(v) { progress = v; },
    set hud(v) { showHud = v; },
    get stats() { return { live: plants.length, particles: particles.length, notes, growth }; },
  };
}
