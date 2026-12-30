// Lantern Royale: a PvP survivors-like battle royale.
// Every lantern fires sparks on its own at the nearest target: a shadow bug, or a rival lantern.
// Bugs drop glow (XP); level-ups are picked as cards on the phone. A circle closes in stages and
// burns anyone left outside it. Last lantern burning wins.
// The big screen follows one lantern at a time and pans between players.
import vn from '/sdk/vibenight.js';
import { BUGS, UPGRADES, UP } from './data.js';
import { glow, solidGlow, bugSprites, groundTile, propSprites, drawBearer, lanternPos, propAt as propIn, PROP_CELL } from './art.js';

const cv = vn.canvas();
const TAU = Math.PI * 2;
const rnd = (a = 1, b) => (b === undefined ? Math.random() * a : a + Math.random() * (b - a));
const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
const lerp = (a, b, k) => a + (b - a) * k;
const ease = (k, dt) => 1 - Math.exp(-k * dt);
const pick = arr => arr[(Math.random() * arr.length) | 0];

const PVP = 0.5;          // sparks, blades, pulses and the rest hurt rival lanterns at half strength
const VIEW = 1000;        // world units across the screen at normal zoom
const CPU_FILL = 4;       // CPU lanterns fill the field up to this many
const CPU_NAMES = ['Wick', 'Ember', 'Cinder', 'Gloam', 'Flicker', 'Tallow'];
const BOLT_CD = 1.4, BOLT_SPEED = 520; // the ember bolt: seeks the nearest rival lantern, passes through bugs; outrun it
const SPARK_SPEED = 440, BLADE_R = 50, LR = 15;
const AUTO_PICK = 12;     // seconds before a human's level-up picks itself
const MAX_BUGS = 320, MAX_MOTES = 420, MAX_PARTS = 1400;
const SHADE_EVERY = 38;   // an elite Shade rises this often
const PARTY_POINTS = [100, 80, 65, 55, 45, 40, 35, 30, 25, 20]; // by place, CPU lanterns counted; the last one for everyone after

// The circle: [hold s, shrink s, new radius as a fraction of the current one, damage per second outside]
const STAGES = [[22, 18, 0.6, 3], [14, 16, 0.55, 6], [12, 14, 0.5, 10], [10, 12, 0.45, 16], [8, 12, 0, 30]];

const SPR = bugSprites(BUGS);
const PROPS = propSprites();
let groundPat = null;
const lightCv = document.createElement('canvas'), lctx = lightCv.getContext('2d');

let mode = 'demo';        // demo: a CPU match behind the intro and lobby · play: the real match
let over = false, overT = 0, winner = null;
let gt = 0;               // match time
let arenaR = 1200;
let lanterns = [];
const byId = new Map();
let bugs = [], sparks = [], motes = [], rings = [], feed = [], puddles = [], globs = [], comets = [], zaps = [];
const parts = [], nums = [], flies = [];
let uidN = 0, frameT = 0;
let zone, spawnAcc = 0, pickSeq = 0, phoneT = 0, busyT = 0, banner = null, nextShade = 30;
const cam = { x: 0, y: 0, z: 1, spot: null, spotT: 99, shake: 0 };
const snd = {};

// ---------------------------------------------------------------- match setup

function newMatch(humans) {
  lanterns = []; byId.clear();
  bugs = []; sparks = []; motes = []; rings = []; feed = []; puddles = []; globs = []; comets = []; zaps = [];
  parts.length = 0; nums.length = 0;
  gt = 0; spawnAcc = 0; over = false; overT = 0; winner = null; banner = null; nextShade = 30;
  const cpus = Math.max(0, CPU_FILL - humans.length);
  const n = humans.length + cpus;
  arenaR = 650 + 240 * Math.sqrt(n);
  zone = { x: 0, y: 0, r: arenaR, fx: 0, fy: 0, fr: arenaR, tx: 0, ty: 0, tr: arenaR, stage: -1, t: 0, hold: 0, shrink: 1, shrinking: false, dps: 3, nextDps: 3 };
  nextStage();
  const taken = new Set(humans.map(h => h.color));
  const free = vn.palette.filter(c => !taken.has(c));
  const slots = [...humans.map(h => ({ ...h, cpu: false }))];
  for (let i = 0; i < cpus; i++) slots.push({ id: `cpu-${i}`, name: CPU_NAMES[i % CPU_NAMES.length], color: free[i % free.length] ?? '#cccccc', cpu: true });
  for (let i = slots.length - 1; i > 0; i--) { const j = Math.floor(vn.random() * (i + 1)); [slots[i], slots[j]] = [slots[j], slots[i]]; }
  const a0 = vn.random() * TAU;
  slots.forEach((s, i) => {
    const L = makeLantern(s, s.cpu), a = a0 + i * TAU / n;
    L.x = Math.cos(a) * arenaR * 0.6; L.y = Math.sin(a) * arenaR * 0.6;
  });
  for (let i = 0; i < 14 * n; i++) { // a few bugs already about, so nobody starts in an empty field
    const L = lanterns[i % n], a = rnd(TAU), d = rnd(180, 520);
    spawnBug(pickType(), L.x + Math.cos(a) * d, L.y + Math.sin(a) * d);
  }
  cam.spot = null; cam.spotT = 99;
  const first = lanterns.find(l => !l.cpu) ?? lanterns[0];
  cam.x = first.x; cam.y = first.y;
}

function makeLantern({ id, name, color }, cpu) {
  const L = {
    id, name, color, cpu, x: 0, y: 0, mx: 0, my: 0, fx: 1, fy: 0, walk: 0,
    hp: 120, max: 120, spd: 150, dmg: 10, interval: 0.55, multi: 1, pierce: 0, magnet: 75, range: 320, regen: 0,
    sparkSize: 1, crit: 0, twin: 0, blades: 0, pulse: 0, chain: 0, trail: 0, fam: [], comet: 0,
    vamp: 0, ward: 0, wardUp: false, wardT: 0, thorns: 0, frost: 0, xpMul: 1, phoenix: false, phoenixUsed: false,
    fireT: rnd(0.5), boltT: 1 + rnd(), pulseT: 2, chainT: 1.5, trailT: 0, cometT: 2, bladeA: rnd(TAU),
    inv: 1.5, slow: 0, emberT: 0,
    lv: 1, xp: 0, need: 5, ups: {}, choices: [], pending: 0, pickT: 0, seq: 0,
    alive: true, left: false, low: 1, kills: 0, place: 0, diedAt: 0, killer: null, lastHit: null, lastHitT: -99,
    flash: 0, action: 0, spotAt: -99, bob: rnd(TAU), hitBy: new Map(), ai: { t: 0, wx: rnd(-1, 1), wy: rnd(-1, 1), dir: rnd() < 0.5 ? -1 : 1, wt: 0 },
  };
  lanterns.push(L); byId.set(id, L);
  return L;
}

const needFor = lv => { let n = 5; for (let i = 1; i < lv; i++) n = Math.round(n * 1.18 + 3); return n; };
const aliveList = () => lanterns.filter(l => l.alive);

// A late joiner drops in mid-match at a safe spot inside the circle, a little behind the field.
function lateJoin(p) {
  if (mode !== 'play' || over) return;
  const ex = byId.get(p.id);
  if (ex && (ex.alive || !ex.left)) { if (ex.alive) ex.left = false; return; } // still in, or snuffed: out until next match
  if (ex) lanterns.splice(lanterns.indexOf(ex), 1);
  const alive = aliveList();
  let best = { x: zone.x, y: zone.y }, bestD = -1;
  for (let k = 0; k < 40; k++) {
    const a = rnd(TAU), d = Math.sqrt(rnd()) * zone.r * 0.85, x = zone.x + Math.cos(a) * d, y = zone.y + Math.sin(a) * d;
    const md = alive.reduce((m, o) => Math.min(m, Math.hypot(o.x - x, o.y - y)), 1e9);
    if (md > bestD) { bestD = md; best = { x, y }; }
  }
  const L = makeLantern(p, false);
  L.x = best.x; L.y = best.y; L.inv = 3;
  const avg = alive.length ? alive.reduce((s, o) => s + o.lv, 0) / alive.length : 1;
  L.lv = Math.max(1, Math.round(avg * 0.75));
  L.need = needFor(L.lv);
  L.pending = L.lv - 1;
  if (L.pending) rollChoices(L);
  addFeed(`${L.name} dropped in`, L.color);
  addRing(L.x, L.y, 90, 0.6, L.color);
  burst(L.x, L.y, 30, [L.color, '#fff'], 220, 0.8, 4, { add: true });
}

// ---------------------------------------------------------------- the circle

function nextStage() {
  zone.stage++;
  const S = STAGES[zone.stage];
  zone.fx = zone.x; zone.fy = zone.y; zone.fr = zone.r;
  const nr = zone.r * S[2], a = rnd(TAU), d = rnd(zone.r - nr) * 0.85;
  zone.tx = zone.x + Math.cos(a) * d; zone.ty = zone.y + Math.sin(a) * d; zone.tr = nr;
  zone.hold = S[0]; zone.shrink = S[1]; zone.nextDps = S[3]; zone.t = 0; zone.shrinking = false;
}

function updateZone(dt) {
  zone.t += dt;
  if (!zone.shrinking) {
    if (zone.t < zone.hold) return;
    zone.shrinking = true; zone.t = 0; zone.dps = zone.nextDps;
    if (mode === 'play') {
      say(zone.tr > 0 ? 'The circle is closing!' : 'The last circle closes!', '#ff7ad9');
      vn.tone(90, 0.7, { type: 'sawtooth', gain: 0.12, slide: 140 });
    }
    return;
  }
  const k = Math.min(1, zone.t / zone.shrink);
  zone.x = lerp(zone.fx, zone.tx, k); zone.y = lerp(zone.fy, zone.ty, k); zone.r = lerp(zone.fr, zone.tr, k);
  if (k >= 1 && zone.stage < STAGES.length - 1) nextStage();
}

const outside = L => Math.hypot(L.x - zone.x, L.y - zone.y) > zone.r;
const inZone = (x, y, pad = 0) => Math.hypot(x - zone.x, y - zone.y) < zone.r - pad;

// ---------------------------------------------------------------- bugs

function pickType() {
  let sum = 0;
  const ws = Object.entries(BUGS).map(([id, T]) => { const w = T.w(gt); sum += w; return [id, w]; });
  let r = Math.random() * sum;
  for (const [id, w] of ws) if ((r -= w) <= 0) return id;
  return 'gnat';
}

function spawnBug(type, x, y) {
  const T = BUGS[type], hp = T.hp * (1 + gt / 80);
  const e = { uid: ++uidN, T, id: type, x, y, r: T.r, hp, max: hp, kx: 0, ky: 0, flash: 0, cd: 0, seed: rnd(TAU), dead: false, ang: rnd(TAU), st: 0, tm: rnd(0.5, 2), dx: 0, dy: 0, slow: 0, burnT: 0 };
  bugs.push(e);
  return e;
}

function spawner(dt, alive) {
  spawnAcc += (0.8 + alive.length * 0.8 + gt * 0.035) * dt;
  // fewer bugs as the circle shrinks, so the endgame is about the lanterns, not the swarm
  const cap = Math.min(MAX_BUGS, 30 + 18 * alive.length, 10 + Math.PI * zone.r * zone.r / 12000);
  while (spawnAcc >= 1) {
    spawnAcc--;
    if (bugs.length >= cap || !alive.length) break;
    const L = alive[(Math.random() * alive.length) | 0];
    for (let k = 0; k < 4; k++) {
      const a = rnd(TAU), d = rnd(420, 640), x = L.x + Math.cos(a) * d, y = L.y + Math.sin(a) * d;
      if (!inZone(x, y, 20)) continue;
      spawnBug(pickType(), x, y);
      break;
    }
  }
  // an elite Shade rises near someone every so often, guarding a chest of glow
  if (gt >= nextShade && alive.length && zone.r > 220) {
    nextShade += SHADE_EVERY;
    const L = pick(alive);
    for (let k = 0; k < 10; k++) {
      const a = rnd(TAU), x = L.x + Math.cos(a) * 380, y = L.y + Math.sin(a) * 380;
      if (!inZone(x, y, 60)) continue;
      spawnBug('shade', x, y);
      if (mode === 'play') say('A Shade rises! It guards a chest of glow', '#c48bff');
      burst(x, y, 50, ['#b06bff', '#2a0a4a', '#f0c4ff'], 260, 1.2, 5, { add: true });
      addRing(x, y, 120, 0.8, '#b06bff');
      if (onScreen(x, y)) { shake(8); vn.tone(70, 1.2, { type: 'sawtooth', gain: 0.14, slide: 45 }); }
      break;
    }
  }
}

function dropMote(x, y, val, kind = 'xp') {
  if (motes.length >= MAX_MOTES && kind === 'xp') { motes[(Math.random() * motes.length) | 0].val += val; return; }
  motes.push({ x, y, val, kind, to: null, vx: rnd(-70, 70), vy: rnd(-70, 70), seed: rnd(TAU) });
}

function killBug(e, by) {
  if (e.dead) return;
  e.dead = true;
  const T = e.T;
  burst(e.x, e.y, 8 + T.r / 2, [T.color, '#ffffff'], 140, 0.45, 3, { add: true });
  burst(e.x, e.y, 3, '#1a1030', 40, 0.7, T.r * 0.9, { kind: 'smoke' });
  if (e.id !== 'slimelet' && Math.random() < 0.5) burst(e.x, e.y, 1, T.color, 10, 1.1, 5, { kind: 'soul' });
  if (T.xp) dropMote(e.x, e.y, T.xp);
  if (T.split) for (let k = 0; k < 2; k++) { const b = spawnBug(T.split, e.x + rnd(-8, 8), e.y + rnd(-8, 8)); b.kx = rnd(-200, 200); b.ky = rnd(-200, 200); }
  if (T.ai === 'bomb') explode(e);
  if (T.ai === 'elite') {
    dropMote(e.x, e.y, 25, 'chest');
    for (let k = 0; k < 10; k++) dropMote(e.x + rnd(-40, 40), e.y + rnd(-40, 40), 3);
    burst(e.x, e.y, 70, ['#b06bff', '#f0c4ff', '#ffffff'], 380, 1.3, 6, { add: true });
    for (let k = 0; k < 3; k++) addRing(e.x, e.y, 80 + k * 60, 0.5 + k * 0.15, k === 1 ? '#ffffff' : '#b06bff');
    if (by) addFeed(`${by.name} banished a Shade`, '#c48bff');
    if (onScreen(e.x, e.y)) { shake(12); [57, 64, 69, 76].forEach((m, i) => setTimeout(() => vn.tone(440 * 2 ** ((m - 69) / 12), 0.4, { type: 'sine', gain: 0.09 }), i * 70)); }
  }
  if (by && onScreen(e.x, e.y) && gt - (snd.kill ?? 0) > 0.06) { snd.kill = gt; vn.tone(500 + rnd(300), 0.05, { type: 'triangle', gain: 0.05 }); }
}

function hitBug(e, amt, by, kx = 0, ky = 0, crit = false) {
  if (e.dead) return;
  e.hp -= amt; e.flash = 0.1;
  const heavy = e.T.ai === 'elite' ? 0.25 : 1;
  e.kx += kx * heavy; e.ky += ky * heavy;
  if (by?.vamp && by.alive) by.hp = Math.min(by.max, by.hp + amt * by.vamp);
  if (crit) { num(e.x, e.y - e.r, Math.round(amt), '#ffe14a', 1.25); burst(e.x, e.y, 6, '#ffe14a', 160, 0.3, 3, { add: true }); }
  else if (e.T.ai === 'elite' || amt >= 25) num(e.x, e.y - e.r, Math.round(amt), '#ffffff', 0.9);
  if (e.hp <= 0) killBug(e, by);
}

// A puffball's burst: hurts every bug and lantern nearby
function explode(e) {
  const R = 85;
  for (const b of bugs) if (b !== e && !b.dead && Math.hypot(b.x - e.x, b.y - e.y) < R + b.r) hitBug(b, 30, null);
  for (const L of lanterns) if (L.alive && L.inv <= 0 && Math.hypot(L.x - e.x, L.y - e.y) < R + LR) hurt(L, 18, null, 'bug');
  burst(e.x, e.y, 34, ['#ff9f43', '#ffe0a0', '#ff5d3a'], 300, 0.7, 4, { add: true });
  burst(e.x, e.y, 8, '#3a2010', 70, 1.2, 18, { kind: 'smoke' });
  addRing(e.x, e.y, R, 0.4, '#ff9f43'); addRing(e.x, e.y, R * 0.6, 0.3, '#ffffff');
  lights.push({ x: e.x, y: e.y, r: 200, a: 1, life: 0.3, max: 0.3 });
  if (onScreen(e.x, e.y)) { shake(6); vn.tone(120, 0.3, { type: 'sawtooth', gain: 0.08, slide: 40 }); }
}

function nearestLantern(x, y, alive, max) {
  let tgt = null, bd = max;
  for (const L of alive) { const d = Math.hypot(L.x - x, L.y - y); if (d < bd) { bd = d; tgt = L; } }
  return [tgt, bd];
}

function bite(e, L, dmg) {
  if (L.inv > 0 || over) return;
  hurt(L, dmg, null, 'bug');
  L.inv = Math.max(L.inv, 0.7);
  if (L.thorns) { hitBug(e, L.dmg * 1.5 * L.thorns, L); burst(e.x, e.y, 6, '#a6e06b', 120, 0.3, 3, { add: true }); }
  const d = Math.hypot(e.x - L.x, e.y - L.y) || 1;
  e.kx += (e.x - L.x) / d * 260; e.ky += (e.y - L.y) / d * 260;
}

function updateBugs(dt, alive) {
  const n = bugs.length;
  bugs.sort((a, b) => a.x - b.x); // sorted by x, so the push-apart pass can stop early
  for (let i = 0; i < n; i++) {
    const a = bugs[i];
    for (let j = i + 1; j < n; j++) {
      const b = bugs[j], dx = b.x - a.x;
      if (dx > 52) break;
      const dy = b.y - a.y, rr = a.r + b.r, d2 = dx * dx + dy * dy;
      if (d2 >= rr * rr || d2 < 0.01) continue;
      const d = Math.sqrt(d2), p = (rr - d) / d * 0.25;
      a.x -= dx * p; a.y -= dy * p; b.x += dx * p; b.y += dy * p;
    }
  }
  for (const e of bugs) {
    if (e.dead) continue;
    if (!inZone(e.x, e.y, -30)) { // the dark eats its own
      e.dead = true; burst(e.x, e.y, 5, '#ff7ad9', 60, 0.6, 3, { add: true }); continue;
    }
    const T = e.T;
    const [tgt, bd] = nearestLantern(e.x, e.y, alive, T.ai === 'elite' ? 900 : 600);
    if (!tgt) {
      let far = true;
      for (const L of alive) if (Math.abs(L.x - e.x) < 1300 && Math.abs(L.y - e.y) < 1300) { far = false; break; }
      if (far && T.ai !== 'elite') { e.dead = true; continue; }
    }
    let ux = Math.cos(e.seed + gt * 0.3), uy = Math.sin(e.seed + gt * 0.3), spd = T.spd * 0.4;
    e.tm -= dt;
    if (tgt) {
      const dx = tgt.x - e.x, dy = tgt.y - e.y, d = bd || 1;
      ux = dx / d; uy = dy / d; spd = T.spd;
      switch (T.ai) {
        case 'weave': { const w = Math.sin(gt * 4 + e.seed) * 0.9, ox = ux; ux -= uy * w; uy += ox * w; break; }
        case 'hop': spd *= Math.max(0, Math.sin(gt * 5 + e.seed)) * 2.3; break;
        case 'lunge':
          if (e.st === 0) { if (d < 170 && e.tm <= 0) { e.st = 1; e.tm = 0.55; e.dx = ux; e.dy = uy; } }
          else if (e.st === 1) { spd = 0; e.x += rnd(-1.5, 1.5); if (e.tm <= 0) { e.st = 2; e.tm = 0.32; if (onScreen(e.x, e.y)) vn.tone(700, 0.12, { type: 'sawtooth', gain: 0.03, slide: 300 }); } }
          else { ux = e.dx; uy = e.dy; spd = 500; if (Math.random() < 0.6) burst(e.x, e.y, 1, '#ffd23f', 10, 0.3, 3, { add: true }); if (e.tm <= 0) { e.st = 0; e.tm = 1.4; } }
          break;
        case 'ranged':
          if (d < 190) { ux = -ux; uy = -uy; } else if (d < 270) { const ox = ux; ux = -uy * 0.8; uy = ox * 0.8; }
          if (e.tm <= 0 && d < 400) {
            e.tm = 2.4; e.st = 0.3;
            globs.push({ x: e.x, y: e.y, vx: dx / d * 230, vy: dy / d * 230, life: 2.2, dmg: 8 });
            if (onScreen(e.x, e.y)) vn.tone(180, 0.1, { type: 'square', gain: 0.03, slide: 90 });
          }
          break;
        case 'bomb':
          if (e.st === 0 && d < 50) { e.st = 1; e.tm = 0.8; }
          if (e.st === 1) { spd *= 0.25; if (e.tm <= 0) { killBug(e, null); continue; } }
          break;
        case 'elite':
          if (e.tm <= 0 && bugs.length < 140 && zone.r > 260 && !over) { // summons a cloud of moths
            e.tm = 5;
            for (let k = 0; k < 3; k++) spawnBug('gnat', e.x + rnd(-30, 30), e.y + rnd(-30, 30));
            burst(e.x, e.y, 14, '#b06bff', 120, 0.6, 4, { add: true });
          }
          break;
      }
      if (T.dmg && d < e.r + LR && !(T.ai === 'lunge' && e.st === 1)) bite(e, tgt, T.dmg);
    }
    spd *= 1 - e.slow; e.slow = 0;
    e.x += (ux * spd + e.kx) * dt; e.y += (uy * spd + e.ky) * dt;
    const k = Math.exp(-dt * 9); e.kx *= k; e.ky *= k;
    if (T.face && (ux || uy) && spd > 1) { let da = Math.atan2(uy, ux) - e.ang; da = Math.atan2(Math.sin(da), Math.cos(da)); e.ang += da * ease(8, dt); }
    e.flash -= dt; e.cd -= dt; if (T.ai === 'ranged') e.st = Math.max(0, e.st - dt);
  }
  for (const g of globs) { // spitter globs
    g.x += g.vx * dt; g.y += g.vy * dt;
    if ((g.life -= dt) <= 0) { g.dead = true; burst(g.x, g.y, 5, '#c6ff4a', 60, 0.4, 3); continue; }
    for (const L of alive) {
      if (Math.hypot(L.x - g.x, L.y - g.y) > LR + 7) continue;
      g.dead = true;
      if (L.inv <= 0) { hurt(L, g.dmg, null, 'bug'); L.inv = Math.max(L.inv, 0.4); }
      burst(g.x, g.y, 10, ['#c6ff4a', '#6a8a10'], 120, 0.5, 3);
      break;
    }
  }
  globs = globs.filter(g => !g.dead);
}

// ---------------------------------------------------------------- glow motes

function updateMotes(dt, alive) {
  for (let i = motes.length - 1; i >= 0; i--) {
    const m = motes[i];
    m.x += m.vx * dt; m.y += m.vy * dt; m.vx *= 0.9; m.vy *= 0.9;
    if (m.to && !m.to.alive) m.to = null;
    if (!m.to) {
      for (const L of alive) {
        const dx = L.x - m.x, dy = L.y - m.y, R = m.kind === 'chest' ? LR + 20 : L.magnet;
        if (dx * dx + dy * dy < R * R) { m.to = L; break; }
      }
      if (!m.to) continue;
    }
    const L = m.to, dx = L.x - m.x, dy = L.y - m.y, d = Math.hypot(dx, dy) || 1, v = Math.max(L.spd * 1.8, 340) * dt;
    if (d > 14 && d > v) { m.x += dx / d * v; m.y += dy / d * v; continue; }
    motes[i] = motes[motes.length - 1]; motes.pop();
    if (m.kind === 'heal') {
      L.hp = Math.min(L.max, L.hp + m.val);
      burst(L.x, L.y, 12, '#ff7f9f', 120, 0.6, 4, { add: true, g: -60 });
      num(L.x, L.y - LR * 2, `+${m.val}`, '#ff9fbf', 1);
    } else if (m.kind === 'chest') {
      L.hp = Math.min(L.max, L.hp + 40); L.pending++;
      if (!L.choices.length) rollChoices(L);
      gainXp(L, m.val);
      burst(L.x, L.y, 50, ['#ffd23f', '#ffffff', '#b06bff'], 300, 1, 5, { add: true });
      addRing(L.x, L.y, 140, 0.6, '#ffd23f');
      num(L.x, L.y - LR * 2.5, '🎁 free upgrade!', '#ffd23f', 1.3);
      if (!L.cpu) vn.vibrate(L.id, 80);
    } else gainXp(L, m.val);
    if (onScreen(L.x, L.y) && gt - (snd.xp ?? 0) > 0.05) { snd.xp = gt; vn.tone(900 + Math.min(1, L.xp / L.need) * 500, 0.04, { type: 'sine', gain: 0.03 }); }
  }
}

// ---------------------------------------------------------------- levels

function gainXp(L, v) {
  L.xp += v * L.xpMul;
  while (L.xp >= L.need) {
    L.xp -= L.need; L.lv++; L.need = Math.round(L.need * 1.18 + 3); L.pending++;
    addRing(L.x, L.y, 70, 0.45, '#ffe9a8');
    for (let k = 0; k < 18; k++) { // a rising spiral of gold
      const a = k * TAU / 18;
      parts.push(mk(L.x + Math.cos(a) * 22, L.y + Math.sin(a) * 22, Math.cos(a + 1.6) * 60, Math.sin(a + 1.6) * 60 - 40, 0.9, 4, k % 2 ? '#ffe9a8' : '#ffffff', { add: true, g: -90 }));
    }
    num(L.x, L.y - LR * 2.4, 'LEVEL UP', '#ffe9a8', 1.1);
    if (!L.choices.length) rollChoices(L);
    if (!L.cpu) vn.vibrate(L.id, 30);
    if (onScreen(L.x, L.y)) [69, 76, 81].forEach((m, i) => setTimeout(() => vn.tone(440 * 2 ** ((m - 69) / 12), 0.12, { type: 'sine', gain: 0.07 }), i * 60));
  }
}

function rollChoices(L) {
  const pool = UPGRADES.filter(u => (L.ups[u.id] ?? 0) < u.max);
  L.choices = [];
  while (L.choices.length < 3 && pool.length) {
    // weapons you don't have yet turn up a little more often, so kits get varied
    const ws = pool.map(u => (u.kind === 'weapon' && !L.ups[u.id] ? 1.6 : u.kind === 'rare' ? 0.5 : 1));
    let r = Math.random() * ws.reduce((a, b) => a + b, 0), i = 0;
    while ((r -= ws[i]) > 0) i++;
    L.choices.push(pool.splice(Math.min(i, pool.length - 1), 1)[0]);
  }
  L.seq = ++pickSeq; L.pickT = 0;
}

function choose(L, id) {
  if (!L.alive || !L.choices.some(u => u.id === id)) return;
  const u = UP[id];
  u.apply(L); L.ups[id] = (L.ups[id] ?? 0) + 1;
  L.pending--; L.choices = [];
  if (L.pending > 0) rollChoices(L);
  addRing(L.x, L.y, 110, 0.45, u.color);
  burst(L.x, L.y, 24, [u.color, '#ffffff'], 220, 0.6, 4, { add: true });
  num(L.x, L.y - LR * 2.4, `${u.icon} ${u.name}`, u.color, 1);
  if (onScreen(L.x, L.y)) vn.tone(330, 0.18, { type: 'sine', gain: 0.1, slide: 990 });
}

// ---------------------------------------------------------------- lanterns

// how: '' (a rival's weapon) · 'zone' · 'bug' · 'thorns'
function hurt(L, amt, src, how = '') {
  if (!L.alive || over) return;
  if (how !== 'zone' && L.wardUp) { // the glass ward takes the hit
    L.wardUp = false; L.wardT = 11 - 2 * L.ward;
    burst(L.x, L.y, 16, ['#8ff0ff', '#ffffff'], 200, 0.5, 3, { kind: 'shard' });
    addRing(L.x, L.y, 40, 0.3, '#8ff0ff');
    if (onScreen(L.x, L.y)) vn.tone(1600, 0.12, { type: 'triangle', gain: 0.05, slide: 2400 });
    return;
  }
  if (src) {
    L.lastHit = src; L.lastHitT = gt; L.action = 1; src.action = 1;
    if (L.thorns && how !== 'thorns') hurt(src, amt * 0.15 * L.thorns, L, 'thorns');
    if (src.vamp) src.hp = Math.min(src.max, src.hp + amt * src.vamp);
    num(L.x + rnd(-8, 8), L.y - LR * 1.6, Math.max(1, Math.round(amt)), '#ff5d6e', 1);
  }
  L.hp -= amt; if (how !== 'zone') L.flash = 0.12; // the dark burns steadily: no hit flash every frame
  if (L.hp > 0) { L.low = Math.min(L.low, L.hp / L.max); return; }
  if (L.phoenix && !L.phoenixUsed) { // rise from the ashes
    L.phoenixUsed = true; L.hp = L.max / 2; L.inv = 2.5;
    burst(L.x, L.y, 60, ['#ffae3a', '#ff5d3a', '#fff6d8'], 340, 1.2, 5, { add: true, g: -120 });
    for (let k = 0; k < 3; k++) addRing(L.x, L.y, 70 + k * 50, 0.5 + k * 0.15, '#ffae3a');
    addFeed(`${L.name} rose from the ashes!`, '#ffae3a');
    lights.push({ x: L.x, y: L.y, r: 320, a: 1, life: 0.6, max: 0.6 });
    if (onScreen(L.x, L.y)) { shake(10); vn.tone(200, 0.8, { type: 'sine', gain: 0.14, slide: 900 }); }
    return;
  }
  snuff(L, src ?? (gt - L.lastHitT < 5 ? L.lastHit : null));
}

function snuff(L, killer, left = false) {
  L.alive = false; L.hp = 0; L.diedAt = gt;
  L.place = aliveList().length + 1;
  L.killer = killer && killer !== L ? killer.name : null;
  L.choices = []; L.pending = 0;
  if (killer && killer !== L) { killer.kills++; killer.hp = Math.min(killer.max, killer.hp + 25); }
  const worth = 4 + L.lv * 4, n = Math.min(14, 4 + L.lv);
  for (let i = 0; i < n; i++) dropMote(L.x + rnd(-30, 30), L.y + rnd(-30, 30), Math.max(1, Math.round(worth / n)));
  dropMote(L.x, L.y, 30, 'heal');
  burst(L.x, L.y, 60, [L.color, '#ffd27a', '#ffffff'], 360, 1.2, 5, { add: true });
  burst(L.x, L.y, 14, '#140c1e', 90, 1.6, 26, { kind: 'smoke' });
  burst(L.x, L.y, 20, '#ffcf6b', 200, 0.8, 4, { kind: 'shard' });
  for (let k = 0; k < 3; k++) addRing(L.x, L.y, 60 + k * 50, 0.4 + k * 0.15, k === 1 ? '#ffffff' : L.color);
  lights.push({ x: L.x, y: L.y, r: 380, a: 1, life: 0.7, max: 0.7 });
  addFeed(killer && killer !== L ? `${killer.name} snuffed ${L.name}` : left ? `${L.name} left` : outside(L) ? `${L.name} was lost to the dark` : `${L.name} was eaten by the swarm`, L.color);
  if (!L.cpu && !left) vn.vibrate(L.id, 400);
  if (onScreen(L.x, L.y)) shake(14);
  if (onScreen(L.x, L.y) || mode === 'play') { vn.tone(220, 0.5, { type: 'sawtooth', gain: 0.1, slide: 55 }); vn.tone(110, 0.8, { type: 'sine', gain: 0.18, slide: 40 }); }
  if (mode === 'play' && aliveList().length > 1) say(`${L.name} is out · ${aliveList().length} left`, L.color);
  checkEnd();
}

function checkEnd() {
  if (over) return;
  const alive = aliveList();
  if (alive.length > 1) return;
  over = true; overT = 0;
  winner = alive[0] ?? lanterns.reduce((b, l) => (!b || l.diedAt > b.diedAt ? l : b), null);
  if (winner) { winner.place = 1; cam.spot = winner.id; }
  if (mode !== 'play') return;
  const ranked = [...lanterns].sort((a, b) => a.place - b.place);
  highlight();
  vn.end({
    winner: winner ? winner.name.slice(0, 40) : 'Nobody',
    message: winner ? `The last lantern burning${winner.cpu ? ' (a CPU!)' : ''} · ${winner.kills} snuffed` : 'The dark won',
    scores: ranked.map(l => ({
      ...(!l.cpu && { id: l.id, points: PARTY_POINTS[Math.min(l.place, PARTY_POINTS.length) - 1] }),
      name: l.name + (l.cpu ? ' (CPU)' : ''), score: `#${l.place} · ${l.kills} KO`, color: l.color,
    })),
  });
  [64, 69, 73, 76, 81].forEach((m, i) => setTimeout(() => vn.tone(440 * 2 ** ((m - 69) / 12), 0.4, { type: 'sine', gain: 0.1 }), 200 + i * 110));
}

// The best moment of the match, if it had one, for a later show to call back to.
function highlight() {
  const W = winner, people = lanterns.filter(l => !l.cpu);
  if (!W || lanterns.length < 3) return;
  const opt = { players: [W.id], emoji: '🏮' };
  const top = [...people].sort((a, b) => b.kills - a.kills)[0];
  if (W.cpu) {
    const names = people.map(l => l.name);
    const who = names.length > 2 ? `${names[0]}, ${names[1]} and ${names.length - 2} more` : names.join(' and ');
    if (people.length > 1) vn.highlight(`A computer-played lantern named ${W.name} outlasted ${who} and won`, { players: people.map(l => l.id), emoji: '🤖' });
  } else if (W.phoenixUsed) vn.highlight(`${W.name}'s lantern went out, rose from the ashes, and was the last one burning`, { ...opt, emoji: '🔥' });
  else if (W.low <= 0.1) vn.highlight(`${W.name}'s lantern was down to ${Math.max(1, Math.round(W.low * 100))}% and still outlasted ${lanterns.length - 1} others`, opt);
  else if (W.kills === 0 && lanterns.length > 4) vn.highlight(`${W.name} won a lantern battle royale against ${lanterns.length - 1} others without snuffing out anyone`, { ...opt, emoji: '🕊️' });
  if (top?.kills >= 4) vn.highlight(`${top.name} snuffed out ${top.kills} other lanterns in a single match${top === W ? '' : ', and still lost'}`, { players: [top.id], emoji: '💨' });
}

function readHuman(L) {
  const pad = vn.pad(L.id);
  let x = pad.x || 0, y = pad.y || 0;
  const m = Math.hypot(x, y);
  if (m < 0.15) { x = 0; y = 0; } else if (m > 1) { x /= m; y /= m; }
  L.mx = x; L.my = y;
  const pr = vn.presses(L.id);
  ['1', '2', '3'].forEach((k, i) => { if (pr.has(k) && L.choices[i]) choose(L, L.choices[i].id); });
}

function think(L, dt, alive) {
  const A = L.ai;
  if ((A.t -= dt) > 0) return;
  A.t = rnd(0.18, 0.32);
  let gx = 0, gy = 0;
  // the circle comes first: head for the next one early
  const soon = zone.shrinking || zone.t > zone.hold - 7;
  const cx = soon ? zone.tx : zone.x, cy = soon ? zone.ty : zone.y, cr = soon ? zone.tr : zone.r;
  const dz = Math.hypot(L.x - cx, L.y - cy), edge = Math.max(30, cr * 0.72);
  if (dz > edge) { const w = Math.min(3, 0.6 + (dz - edge) / 120); gx += (cx - L.x) / dz * w; gy += (cy - L.y) / dz * w; }
  // rivals
  let foe = null, fd = 540;
  for (const o of alive) if (o !== L) { const d = Math.hypot(o.x - L.x, o.y - L.y); if (d < fd) { fd = d; foe = o; } }
  if (foe) {
    const ux = (foe.x - L.x) / (fd || 1), uy = (foe.y - L.y) / (fd || 1);
    if (L.hp < L.max * 0.35 && foe.hp > L.hp) { gx -= ux * 1.6; gy -= uy * 1.6; }
    else {
      const want = L.range * 0.7, rad = clamp((fd - want) / want, -1, 1);
      gx += ux * rad * 1.2 - uy * A.dir * 0.8; gy += uy * rad * 1.2 + ux * A.dir * 0.8;
      if (rnd() < 0.05) A.dir *= -1;
    }
  } else {
    let tgt = null, td = 340;
    for (const m of motes) { const d = Math.abs(m.x - L.x) + Math.abs(m.y - L.y) - (m.kind === 'chest' ? 300 : 0); if (d < td) { td = d; tgt = m; } }
    if (tgt) { const d = Math.hypot(tgt.x - L.x, tgt.y - L.y) || 1; gx += (tgt.x - L.x) / d; gy += (tgt.y - L.y) / d; }
    else {
      let b = null, bd = 420;
      for (const e of bugs) { const d = Math.abs(e.x - L.x) + Math.abs(e.y - L.y); if (d < bd) { bd = d; b = e; } }
      if (b) { const d = Math.hypot(b.x - L.x, b.y - L.y) || 1, s = d > 190 ? 0.7 : d < 100 ? -1 : 0.2; gx += (b.x - L.x) / d * s - (b.y - L.y) / d * A.dir * 0.5; gy += (b.y - L.y) / d * s + (b.x - L.x) / d * A.dir * 0.5; }
      else {
        if ((A.wt -= 0.25) <= 0) { A.wt = rnd(2, 4); A.wx = rnd(-1, 1); A.wy = rnd(-1, 1); }
        gx += A.wx * 0.6; gy += A.wy * 0.6;
      }
    }
  }
  // crowded by bugs, or a puffball about to burst: get out
  let crowd = 0, ax = 0, ay = 0;
  for (const e of bugs) {
    const dx = e.x - L.x, dy = e.y - L.y, R = e.T.ai === 'bomb' && e.st === 1 ? 110 : 70;
    if (dx * dx + dy * dy < R * R) { const w = R > 70 ? 6 : 1; crowd += w; ax += dx * w; ay += dy * w; }
  }
  if (crowd) { gx -= ax / crowd * 0.02 * crowd; gy -= ay / crowd * 0.02 * crowd; }
  const g = Math.hypot(gx, gy);
  L.mx = g > 0.1 ? gx / Math.max(1, g) : 0; L.my = g > 0.1 ? gy / Math.max(1, g) : 0;
}

const isLantern = o => !o.T;
const crit = L => L.crit > 0 && Math.random() < L.crit;

// Damage any target (a bug, or a rival at PVP strength) from lantern L
function strike(L, o, base, kx = 0, ky = 0) {
  const c = crit(L), amt = c ? base * 2 : base;
  if (isLantern(o)) { if (o.alive && o.inv <= 0) hurt(o, amt * PVP, L); }
  else hitBug(o, amt, L, kx, ky, c);
}

function nearestTarget(L, x, y, R, alive, skip) {
  let best = null, bd = R * R;
  for (const e of bugs) {
    if (e.dead || skip?.has(e)) continue;
    const dx = e.x - x, dy = e.y - y, d = dx * dx + dy * dy;
    if (d < bd) { bd = d; best = e; }
  }
  for (const o of alive) {
    if (o === L || !o.alive || skip?.has(o)) continue;
    const dx = o.x - x, dy = o.y - y, d = (dx * dx + dy * dy) * 0.6; // rivals are the juicier target
    if (d < bd) { bd = d; best = o; }
  }
  return best;
}

function fire(L, alive) {
  const best = nearestTarget(L, L.x, L.y, L.range, alive);
  if (!best) return false;
  const base = Math.atan2(best.y - L.y, best.x - L.x), life = L.range / SPARK_SPEED + 0.15, [lx, ly] = lanternPos(L, LR * 1.25);
  for (let k = 0; k < L.multi; k++) {
    const a = base + (k - (L.multi - 1) / 2) * 0.16;
    sparks.push({ x: lx, y: ly, vx: Math.cos(a) * SPARK_SPEED, vy: Math.sin(a) * SPARK_SPEED, life, owner: L, dmg: L.dmg, pierce: L.pierce, hit: [], dead: false, size: L.sparkSize });
  }
  burst(lx, ly, 2, '#fff6d8', 60, 0.15, 3, { add: true });
  if (onScreen(L.x, L.y) && gt - (snd.shot ?? 0) > 0.09) { snd.shot = gt; vn.tone(880 + rnd(200), 0.04, { type: 'triangle', gain: 0.025, slide: 520 }); }
  return true;
}

function bolt(L, alive) {
  let tgt = null, bd = L.range * 1.25;
  for (const o of alive) {
    if (o === L || !o.alive) continue;
    const d = Math.hypot(o.x - L.x, o.y - L.y);
    if (d < bd) { bd = d; tgt = o; }
  }
  if (!tgt) return false;
  const a0 = Math.atan2(tgt.y - L.y, tgt.x - L.x);
  for (let k = 0; k <= L.twin; k++) {
    const a = a0 + (k - L.twin / 2) * 0.5;
    sparks.push({ x: L.x, y: L.y, vx: Math.cos(a) * BOLT_SPEED, vy: Math.sin(a) * BOLT_SPEED, life: bd / BOLT_SPEED + 0.6, owner: L, tgt, dmg: L.dmg * 0.8, pierce: 0, hit: [], dead: false, bolt: true, trailT: 0 });
  }
  if (onScreen(L.x, L.y)) vn.tone(260, 0.12, { type: 'square', gain: 0.03, slide: 520 });
  return true;
}

// A blast of fire around (x, y): hurts bugs fully and rival lanterns at PVP strength
function blast(L, x, y, R, amt, color) {
  for (const e of bugs) {
    const dx = e.x - x, dy = e.y - y, d = Math.hypot(dx, dy) || 1;
    if (d < R + e.r) strike(L, e, amt, dx / d * 1800 / e.r, dy / d * 1800 / e.r);
  }
  for (const o of lanterns) if (o !== L && o.alive && Math.hypot(o.x - x, o.y - y) < R + LR) strike(L, o, amt);
  addRing(x, y, R, 0.35, color);
  lights.push({ x, y, r: R * 2, a: 0.8, life: 0.25, max: 0.25 });
}

function pulse(L) {
  const R = 60 + L.pulse * 16;
  blast(L, L.x, L.y, R, L.dmg * (0.7 + 0.3 * L.pulse), '#7fe9d0');
  burst(L.x, L.y, 18, '#7fe9d0', R * 2.2, 0.35, 3, { add: true });
}

function chain(L, alive) {
  const hit = new Set(), pts = [lanternPos(L, LR * 1.25)];
  let x = L.x, y = L.y;
  for (let k = 0; k < 2 + L.chain; k++) {
    const t = nearestTarget(L, x, y, k ? 210 : L.range, alive, hit);
    if (!t) break;
    hit.add(t); strike(L, t, L.dmg * 1.1);
    x = t.x; y = t.y; pts.push([x, y]);
    burst(x, y, 5, '#cfeeff', 120, 0.25, 3, { add: true });
  }
  if (pts.length < 2) return false;
  zaps.push({ pts, life: 0.2, max: 0.2 });
  for (const [px, py] of pts) lights.push({ x: px, y: py, r: 90, a: 0.8, life: 0.15, max: 0.15 });
  if (onScreen(L.x, L.y)) vn.tone(1400, 0.08, { type: 'sawtooth', gain: 0.025, slide: 300 });
  return true;
}

function starfall(L, alive) {
  const opts = [];
  for (const e of bugs) if (!e.dead && Math.hypot(e.x - L.x, e.y - L.y) < L.range * 1.3) opts.push(e);
  for (const o of alive) if (o !== L && Math.hypot(o.x - L.x, o.y - L.y) < L.range * 1.3) for (let k = 0; k < 6; k++) opts.push(o);
  if (!opts.length) return false;
  const t = pick(opts);
  comets.push({ x: t.x + rnd(-10, 10), y: t.y + rnd(-10, 10), t: 0.55, max: 0.55, owner: L, dmg: L.dmg * (2 + 0.5 * L.comet), r: 60 + 8 * L.comet });
  return true;
}

function updateFireflies(L, dt, alive) {
  L.fam.forEach((f, i) => {
    f.cd -= dt;
    if (f.tgt && (f.tgt.dead || (isLantern(f.tgt) && !f.tgt.alive) || Math.hypot(f.tgt.x - L.x, f.tgt.y - L.y) > 340)) f.tgt = null;
    if (!f.tgt && f.cd <= 0) f.tgt = nearestTarget(L, f.x, f.y, 260, alive);
    let gx, gy, sp;
    if (f.tgt && f.cd <= 0) {
      gx = f.tgt.x; gy = f.tgt.y; sp = 430;
      if (Math.hypot(gx - f.x, gy - f.y) < (f.tgt.r ?? LR) + 6) {
        strike(L, f.tgt, L.dmg * 0.9);
        burst(f.x, f.y, 6, '#e8ff7a', 110, 0.3, 3, { add: true });
        f.cd = 0.55; f.tgt = null;
      }
    } else {
      f.a += dt * 3;
      const a = f.a + i * TAU / L.fam.length;
      gx = L.x + Math.cos(a) * 36; gy = L.y - 10 + Math.sin(a) * 22; sp = 300;
    }
    const dx = gx - f.x, dy = gy - f.y, d = Math.hypot(dx, dy) || 1, s = Math.min(d, sp * dt);
    f.x += dx / d * s; f.y += dy / d * s;
  });
}

function updateLantern(L, dt, alive) {
  if (!L.alive) return;
  if (L.cpu) think(L, dt, alive); else readHuman(L);
  L.inv -= dt; L.flash -= dt; L.action = Math.max(0, L.action - dt * 0.35);
  if (L.regen) L.hp = Math.min(L.max, L.hp + L.regen * dt);
  if (L.mx || L.my) { const m = Math.hypot(L.mx, L.my); L.fx = L.mx / m; L.fy = L.my / m; }
  const slow = 1 - L.slow; L.slow = 0;
  let vx = L.mx * L.spd * slow, vy = L.my * L.spd * slow;
  L.walk += dt * 11 * Math.hypot(L.mx, L.my);
  L.x += vx * dt; L.y += vy * dt;
  const d0 = Math.hypot(L.x, L.y), lim = arenaR * 1.2;
  if (d0 > lim) { L.x *= lim / d0; L.y *= lim / d0; }
  if (outside(L)) {
    hurt(L, zone.dps * dt, null, 'zone');
    if (Math.random() < dt * 20) burst(L.x, L.y, 1, '#ff5ccf', 40, 0.6, 4, { add: true, g: -60 });
  }
  if (!L.alive) return;
  // embers rising from the lantern
  if ((L.emberT -= dt) <= 0) { L.emberT = 0.07; const [lx, ly] = lanternPos(L, LR * 1.25); parts.push(mk(lx + rnd(-3, 3), ly - 4, rnd(-12, 12), rnd(-50, -20), rnd(0.5, 1), rnd(1.5, 3), pick(['#ffcf6b', '#ff8a3a', '#fff6d8']), { add: true, kind: 'ember' })); }
  if ((L.fireT -= dt) <= 0) L.fireT = fire(L, alive) ? L.interval : 0.1;
  if ((L.boltT -= dt) <= 0) L.boltT = bolt(L, alive) ? BOLT_CD * Math.sqrt(L.interval / 0.55) : 0.15;
  if (L.pulse && (L.pulseT -= dt) <= 0) { L.pulseT = 2.6; pulse(L); }
  if (L.chain && (L.chainT -= dt) <= 0) L.chainT = chain(L, alive) ? 2.2 : 0.3;
  if (L.comet && (L.cometT -= dt) <= 0) L.cometT = starfall(L, alive) ? 3.6 - 0.45 * L.comet : 0.4;
  if (L.trail && Math.hypot(L.mx, L.my) > 0.2 && (L.trailT -= dt) <= 0) {
    L.trailT = 0.11;
    const life = 1.3 + 0.5 * L.trail;
    puddles.push({ x: L.x + rnd(-4, 4), y: L.y + LR * 0.6, r: 16 + 4 * L.trail, life, max: life, owner: L, dmg: L.dmg * (0.35 + 0.15 * L.trail), tick: 0 });
  }
  if (L.ward && !L.wardUp && (L.wardT -= dt) <= 0) { L.wardUp = true; addRing(L.x, L.y, 34, 0.35, '#8ff0ff'); }
  if (L.frost) { // slow everything nearby
    const R = 90 + 22 * L.frost, s = 0.25 + 0.1 * L.frost;
    for (const e of bugs) if (Math.abs(e.x - L.x) < R && Math.abs(e.y - L.y) < R && Math.hypot(e.x - L.x, e.y - L.y) < R) e.slow = Math.max(e.slow, s);
    for (const o of alive) if (o !== L && Math.hypot(o.x - L.x, o.y - L.y) < R) o.slow = Math.max(o.slow, s * 0.6);
    if (Math.random() < dt * 14) { const a = rnd(TAU), d = rnd(R); parts.push(mk(L.x + Math.cos(a) * d, L.y + Math.sin(a) * d, 0, -10, 0.8, 2.5, '#dff4ff', { add: true })); }
  }
  if (L.fam.length) updateFireflies(L, dt, alive);
  if (L.blades) {
    L.bladeA += dt * 3.4;
    for (let k = 0; k < L.blades; k++) {
      const a = L.bladeA + k * TAU / L.blades, bx = L.x + Math.cos(a) * BLADE_R, by = L.y + Math.sin(a) * BLADE_R;
      for (const e of bugs) {
        if (e.cd > 0 || e.dead) continue;
        const dx = e.x - bx, dy = e.y - by, rr = e.r + 10;
        if (dx * dx + dy * dy > rr * rr) continue;
        e.cd = 0.35; strike(L, e, L.dmg * 0.8);
        burst(bx, by, 3, '#d9ccff', 90, 0.25, 2, { add: true });
      }
      for (const o of alive) {
        if (o === L || o.inv > 0 || (o.hitBy.get(L.id) ?? 0) > gt) continue;
        if (Math.hypot(o.x - bx, o.y - by) > LR + 10) continue;
        o.hitBy.set(L.id, gt + 0.4); strike(L, o, L.dmg * 0.8);
      }
    }
  }
  if (L.choices.length && (L.pickT += dt) > (L.cpu ? 0.8 : AUTO_PICK)) choose(L, L.choices[(Math.random() * L.choices.length) | 0].id);
}

function updateSparks(dt, alive) {
  for (const s of sparks) {
    s.x += s.vx * dt; s.y += s.vy * dt;
    if ((s.life -= dt) <= 0) { s.dead = true; burst(s.x, s.y, 2, s.owner.color, 40, 0.2, 2, { add: true }); continue; }
    if (s.bolt) {
      if (s.tgt.alive) { // gentle homing: you can outrun or sidestep it
        const a = Math.atan2(s.tgt.y - s.y, s.tgt.x - s.x), c = Math.atan2(s.vy, s.vx);
        let da = a - c; da = Math.atan2(Math.sin(da), Math.cos(da));
        const n = c + clamp(da, -2.4 * dt, 2.4 * dt);
        s.vx = Math.cos(n) * BOLT_SPEED; s.vy = Math.sin(n) * BOLT_SPEED;
      }
      if ((s.trailT -= dt) <= 0) { s.trailT = 0.02; parts.push(mk(s.x, s.y, rnd(-15, 15), rnd(-15, 15), 0.35, 4, s.owner.color, { add: true })); }
    } else for (const e of bugs) {
      if (e.dead || s.hit.includes(e)) continue;
      const dx = e.x - s.x, dy = e.y - s.y, rr = e.r + 5 * s.size;
      if (dx * dx + dy * dy > rr * rr) continue;
      strike(s.owner, e, s.dmg, s.vx * 0.9 * s.size / e.r, s.vy * 0.9 * s.size / e.r);
      burst(s.x, s.y, 3, ['#fff6d8', s.owner.color], 120, 0.2, 2, { add: true });
      if (s.pierce-- <= 0) { s.dead = true; break; }
      s.hit.push(e);
    }
    if (s.dead) continue;
    for (const o of alive) {
      if (o === s.owner || !o.alive || s.hit.includes(o)) continue;
      const dx = o.x - s.x, dy = o.y - s.y, rr = LR + 5 * (s.size ?? 1);
      if (dx * dx + dy * dy > rr * rr) continue;
      if (o.inv <= 0) { strike(s.owner, o, s.dmg); burst(s.x, s.y, 8, [o.color, '#ffffff'], 150, 0.35, 3, { add: true }); }
      if (s.pierce-- <= 0) { s.dead = true; break; }
      s.hit.push(o);
    }
  }
  sparks = sparks.filter(s => !s.dead);
  for (const c of comets) { // starfall
    if ((c.t -= dt) > 0) continue;
    c.dead = true;
    if (!c.owner.alive) continue;
    blast(c.owner, c.x, c.y, c.r, c.dmg, '#c4b0ff');
    burst(c.x, c.y, 26, ['#c4b0ff', '#ffffff', '#8a7aff'], 260, 0.6, 4, { add: true });
    burst(c.x, c.y, 6, '#1a1430', 60, 1, 14, { kind: 'smoke' });
    if (onScreen(c.x, c.y)) { shake(5); vn.tone(90, 0.3, { type: 'sine', gain: 0.12, slide: 40 }); }
  }
  comets = comets.filter(c => !c.dead);
  for (const p of puddles) { // ember trail
    p.life -= dt;
    if ((p.tick -= dt) > 0 || !p.owner.alive) continue;
    p.tick = 0.3;
    for (const e of bugs) if (!e.dead && Math.abs(e.x - p.x) < p.r + e.r && Math.hypot(e.x - p.x, e.y - p.y) < p.r + e.r) strike(p.owner, e, p.dmg);
    for (const o of alive) if (o !== p.owner && Math.hypot(o.x - p.x, o.y - p.y) < p.r + LR) strike(p.owner, o, p.dmg);
  }
  puddles = puddles.filter(p => p.life > 0);
  for (const z of zaps) z.life -= dt;
  zaps = zaps.filter(z => z.life > 0);
}

function pushApart(alive) {
  for (let i = 0; i < alive.length; i++) for (let j = i + 1; j < alive.length; j++) {
    const a = alive[i], b = alive[j], dx = b.x - a.x, dy = b.y - a.y, d = Math.hypot(dx, dy);
    if (d >= LR * 2 || d < 0.01) continue;
    const p = (LR * 2 - d) / d * 0.5;
    a.x -= dx * p; a.y -= dy * p; b.x += dx * p; b.y += dy * p;
  }
}

// ---------------------------------------------------------------- effects

let lights = []; // short flashes of light: { x, y, r, a, life, max }

// kinds: sq (default) · ember (glowing dot) · smoke (a dark puff that grows) · shard (a spinning sliver) · soul (rises and wobbles)
function mk(x, y, vx, vy, life, size, color, o = {}) {
  return { x, y, vx, vy, life, max: life, size, color, kind: o.kind ?? 'sq', add: o.add ?? false, g: o.g ?? 0, rot: rnd(TAU), vr: rnd(-12, 12) };
}
function burst(x, y, n, color, speed, life, size, o = {}) {
  for (let i = 0; i < n && parts.length < MAX_PARTS; i++) {
    const a = rnd(TAU), s = rnd(0.25, 1) * speed;
    parts.push(mk(x, y, Math.cos(a) * s, Math.sin(a) * s, life * rnd(0.7, 1.2), size * rnd(0.7, 1.3), Array.isArray(color) ? color[i % color.length] : color, o));
  }
}
function num(x, y, txt, color, scale) { if (nums.length < 60) nums.push({ x, y, txt: String(txt), color, scale, life: 0.9, max: 0.9, vx: rnd(-20, 20) }); }
function addRing(x, y, r, life, color) { if (rings.length < 60) rings.push({ x, y, r, life, max: life, color }); }
function addFeed(txt, color) { feed.push({ txt, color, t: 0 }); if (feed.length > 5) feed.shift(); }
function say(txt, color) { banner = { txt, color, t: 0 }; }
function shake(v) { cam.shake = Math.max(cam.shake, v); }

function updateFx(dt) {
  for (let i = parts.length - 1; i >= 0; i--) {
    const p = parts[i];
    p.x += p.vx * dt; p.y += p.vy * dt; p.vy += p.g * dt; p.rot += p.vr * dt;
    const k = p.kind === 'smoke' ? 0.96 : 0.93; p.vx *= k; p.vy *= k;
    if (p.kind === 'soul') { p.vy = -40; p.vx = Math.sin(p.life * 8) * 30; }
    if ((p.life -= dt) <= 0) { parts[i] = parts[parts.length - 1]; parts.pop(); }
  }
  for (let i = rings.length - 1; i >= 0; i--) if ((rings[i].life -= dt) <= 0) rings.splice(i, 1);
  for (let i = nums.length - 1; i >= 0; i--) { const n = nums[i]; n.y -= 40 * dt; n.x += n.vx * dt; if ((n.life -= dt) <= 0) nums.splice(i, 1); }
  for (const l of lights) l.life -= dt;
  lights = lights.filter(l => l.life > 0);
  for (const f of feed) f.t += dt;
  feed = feed.filter(f => f.t < 7);
  if (banner && (banner.t += dt) > 2.6) banner = null;
  cam.shake *= Math.exp(-dt * 8);
  // fireflies drifting about the view, and smoke curling off the edge of the dark
  const hw = cv.width / 2 / cam.z, hh = cv.height / 2 / cam.z;
  while (flies.length < 26) flies.push({ x: cam.x + rnd(-hw, hw), y: cam.y + rnd(-hh, hh), s: rnd(TAU), p: rnd(0.6, 1.4) });
  for (const f of flies) {
    f.s += dt * f.p; f.x += Math.cos(f.s * 1.3) * 14 * dt; f.y += Math.sin(f.s) * 10 * dt;
    if (Math.abs(f.x - cam.x) > hw + 60 || Math.abs(f.y - cam.y) > hh + 60) { f.x = cam.x + rnd(-hw, hw); f.y = cam.y + rnd(-hh, hh); }
  }
  for (let k = 0; k < 6 && parts.length < MAX_PARTS - 100; k++) {
    const a = rnd(TAU), x = zone.x + Math.cos(a) * zone.r, y = zone.y + Math.sin(a) * zone.r;
    if (!onScreen(x, y)) continue;
    parts.push(mk(x, y, Math.cos(a) * rnd(-20, 30), Math.sin(a) * rnd(-20, 30) - 10, rnd(1, 2), rnd(14, 30), pick(['#5a1250', '#3a0a40', '#7a1a68']), { kind: 'smoke' }));
  }
}

// ---------------------------------------------------------------- camera director

function onScreen(x, y) {
  const hw = cv.width / 2 / cam.z + 40, hh = cv.height / 2 / cam.z + 40;
  return Math.abs(x - cam.x) < hw && Math.abs(y - cam.y) < hh;
}

function updateCam(dt, alive) {
  const W = cv.width, H = cv.height, base = Math.min(W / VIEW, H / (VIEW * 0.5625));
  cam.spotT += dt;
  let spot = byId.get(cam.spot);
  if (over && winner) spot = winner;
  else if (!spot || !spot.alive || cam.spotT > (spot.action > 0.4 ? 11 : 7)) {
    // pan to whoever is most worth watching: people over CPUs, fights over farming, and everyone gets a turn
    let best = null, bs = -1e9;
    for (const L of alive) {
      let near = 0;
      for (const o of alive) if (o !== L && Math.hypot(o.x - L.x, o.y - L.y) < 520) near++;
      const s = (L.cpu ? 0 : 3) + L.action * 4 + near * 1.5 + Math.min(4, (gt - L.spotAt) / 10) - (L === spot ? 5 : 0) + rnd(2);
      if (s > bs) { bs = s; best = L; }
    }
    if (best) { spot = best; best.spotAt = gt; cam.spot = best.id; cam.spotT = 0; }
  }
  let tx = spot ? spot.x + spot.mx * 60 : zone.x, ty = spot ? spot.y + spot.my * 60 : zone.y, tz = base;
  // the endgame: frame everyone still standing, if they fit
  if (!over && alive.length >= 2 && alive.length <= 4) {
    let x0 = 1e9, y0 = 1e9, x1 = -1e9, y1 = -1e9;
    for (const L of alive) { x0 = Math.min(x0, L.x); y0 = Math.min(y0, L.y); x1 = Math.max(x1, L.x); y1 = Math.max(y1, L.y); }
    const zf = Math.min(W / (x1 - x0 + 420), H / (y1 - y0 + 340));
    if (zf >= base * 0.6) { tx = (x0 + x1) / 2; ty = (y0 + y1) / 2; tz = Math.min(base * 1.15, zf); }
  }
  if (over) tz = base * 1.3;
  cam.x = lerp(cam.x, tx, ease(2.6, dt)); cam.y = lerp(cam.y, ty, ease(2.6, dt));
  cam.z = lerp(cam.z || base, tz, ease(1.6, dt));
}

// ---------------------------------------------------------------- phones

function kit(L) {
  return Object.entries(L.ups).sort((a, b) => b[1] - a[1]).map(([id, n]) => `${UP[id].icon}${n > 1 ? n : ''}`).join(' ');
}

function phoneFor(p) {
  if (mode !== 'play') return { m: 'lobby' };
  const L = byId.get(p.id), alive = aliveList().length, total = lanterns.length;
  if (!L) return { m: 'wait' };
  if (over) return { m: 'over', won: L === winner, place: L.place, total, kills: L.kills, kit: kit(L) };
  if (!L.alive) return { m: 'dead', place: L.place, total, alive, kills: L.kills, by: L.killer, watch: byId.get(cam.spot)?.name ?? '', kit: kit(L) };
  const rel = (x, y) => [Math.round(x - L.x), Math.round(y - L.y)];
  return {
    m: 'play', hp: Math.ceil(L.hp), max: Math.round(L.max), lv: L.lv, xp: +(L.xp / L.need).toFixed(2), kills: L.kills, alive, total,
    seq: L.seq, pending: L.pending, kit: kit(L), ward: L.wardUp,
    picks: L.choices.map(u => ({ id: u.id, icon: u.icon, kind: u.kind, name: u.name, desc: u.desc, color: u.color, rank: (L.ups[u.id] ?? 0) + 1, max: u.max })),
    zone: [...rel(zone.x, zone.y), Math.round(zone.r)],
    next: zone.tr < zone.r - 1 ? [...rel(zone.tx, zone.ty), Math.round(zone.tr)] : null,
    out: outside(L), closing: zone.shrinking, inT: zone.shrinking ? 0 : Math.ceil(zone.hold - zone.t),
    foes: lanterns.filter(o => o.alive && o !== L && Math.abs(o.x - L.x) < 1500 && Math.abs(o.y - L.y) < 1500).map(o => [...rel(o.x, o.y), o.color]),
    shades: bugs.filter(e => e.T.ai === 'elite' && Math.abs(e.x - L.x) < 1500 && Math.abs(e.y - L.y) < 1500).map(e => rel(e.x, e.y)),
    spot: cam.spot === L.id,
  };
}

// ---- what each phone draws: everything near its lantern (or, once snuffed, near the lantern on the big screen)
const BUG_IDS = Object.keys(BUGS);
const VIEW_R = 720;
function snapshot(L, me) {
  const cx = L ? L.x : zone.x, cy = L ? L.y : zone.y, near = (x, y, m = 0) => Math.abs(x - cx) < VIEW_R + m && Math.abs(y - cy) < VIEW_R + m;
  const K = [], ci = c => { let i = K.indexOf(c); if (i < 0) { i = K.length; K.push(c); } return i; };
  const r = Math.round;
  return {
    f: 1, me: me ? 1 : 0, c: [r(cx), r(cy)], spd: L ? r(L.spd) : 0, A: r(arenaR),
    Z: [r(zone.x), r(zone.y), r(zone.r), r(zone.tx), r(zone.ty), r(zone.tr)],
    // every lantern, near or far: far ones become arrows at the edge of the phone
    L: lanterns.filter(o => o.alive).map(o => [r(o.x), r(o.y), ci(o.color), r(o.hp / o.max * 20), o.fx >= 0 ? 1 : -1, Math.hypot(o.mx, o.my) > 0.1 ? 1 : 0, o.flash > 0 ? 1 : 0, o.name.slice(0, 16), o === L && me ? 1 : 0, o.wardUp ? 1 : 0, o.blades, r(o.bladeA * 100) / 100, o.lv]),
    B: bugs.filter(e => !e.dead && near(e.x, e.y, 40)).map(e => [e.uid, BUG_IDS.indexOf(e.id), r(e.x), r(e.y), r(e.ang * 100) / 100, e.flash > 0 || (e.T.ai === 'bomb' && e.st === 1) || (e.T.ai === 'lunge' && e.st === 1) ? 1 : 0, e.T.ai === 'elite' || e.r >= 13 ? r(e.hp / e.max * 20) : -1]),
    S: sparks.filter(s => near(s.x, s.y)).map(s => [r(s.x), r(s.y), r(s.vx), r(s.vy), ci(s.owner.color), s.bolt ? 1 : 0, r((s.size ?? 1) * 10)]),
    M: motes.filter(m => near(m.x, m.y)).slice(0, 150).map(m => [r(m.x), r(m.y), m.kind === 'heal' ? 1 : m.kind === 'chest' ? 2 : 0]),
    G: globs.filter(g => near(g.x, g.y)).map(g => [r(g.x), r(g.y)]),
    P: puddles.filter(p => near(p.x, p.y)).map(p => [r(p.x), r(p.y), r(p.r)]),
    C: comets.filter(c => near(c.x, c.y)).map(c => [r(c.x), r(c.y), r(c.t * 100) / 100, r(c.r)]),
    F: lanterns.flatMap(o => o.alive ? o.fam.filter(f => near(f.x, f.y)).map(f => [r(f.x), r(f.y)]) : []),
    X: zaps.map(z => z.pts.map(([x, y]) => [r(x), r(y)])),
    K,
  };
}

function sendFrames(dt) {
  if ((frameT -= dt) > 0) return;
  frameT = 1 / 12;
  const spot = byId.get(cam.spot) ?? aliveList()[0];
  for (const p of vn.players) {
    const L = byId.get(p.id), me = mode === 'play' && L?.alive;
    vn.toPhone(p.id, snapshot(me ? L : spot, me));
  }
}

function updatePhones(dt) {
  sendFrames(dt);
  if ((phoneT -= dt) > 0) return;
  phoneT = 0.2;
  for (const p of vn.players) vn.phoneState(p.id, phoneFor(p));
}

// ---------------------------------------------------------------- render

const font = (px, w = 800) => `${w} ${Math.round(px)}px system-ui, -apple-system, "Segoe UI", sans-serif`;

const propAt = (i, j) => propIn(PROPS, i, j);

function glowAt(ctx, x, y, R, color, a = 1) {
  ctx.globalAlpha = a;
  ctx.drawImage(glow(color), x - R, y - R, R * 2, R * 2);
}

function render(t) {
  const { ctx } = cv, W = cv.width, H = cv.height, z = cam.z, u = Math.min(W, H) / 1080;
  const lowFx = vn.fps > 0 && vn.fps < 22;
  groundPat ??= ctx.createPattern(groundTile(), 'repeat');
  ctx.setTransform(cv.dpr, 0, 0, cv.dpr, 0, 0);
  ctx.globalCompositeOperation = 'source-over'; ctx.globalAlpha = 1;
  ctx.fillStyle = '#04050c'; ctx.fillRect(0, 0, W, H);
  ctx.save();
  const sx0 = cam.shake ? rnd(-cam.shake, cam.shake) : 0, sy0 = cam.shake ? rnd(-cam.shake, cam.shake) : 0;
  ctx.translate(W / 2 + sx0, H / 2 + sy0); ctx.scale(z, z); ctx.translate(-cam.x, -cam.y);
  const vx0 = cam.x - W / 2 / z - 20, vy0 = cam.y - H / 2 / z - 20, vx1 = cam.x + W / 2 / z + 20, vy1 = cam.y + H / 2 / z + 20;
  const vis = (x, y, m = 30) => x > vx0 - m && x < vx1 + m && y > vy0 - m && y < vy1 + m;
  const lightList = [];

  // ground
  ctx.fillStyle = groundPat; ctx.fillRect(vx0, vy0, vx1 - vx0, vy1 - vy0);
  ctx.strokeStyle = 'rgba(120,130,200,0.12)'; ctx.lineWidth = 4 / z;
  ctx.beginPath(); ctx.arc(0, 0, arenaR, 0, TAU); ctx.stroke();

  // props
  const props = [];
  for (let i = Math.floor((vx0 - 60) / PROP_CELL); i <= Math.floor((vx1 + 60) / PROP_CELL); i++)
    for (let j = Math.floor((vy0 - 60) / PROP_CELL); j <= Math.floor((vy1 + 60) / PROP_CELL); j++) {
      const p = propAt(i, j);
      if (!p || Math.hypot(p.x, p.y) > arenaR * 1.25) continue;
      props.push(p);
      ctx.drawImage(p.s.c, p.x - p.s.w / 2, p.y - p.s.h / 2, p.s.w, p.s.h);
      if (p.s.light) lightList.push([p.x, p.y, 95, 0.55 + 0.1 * Math.sin(t * 2 + p.x)]);
    }

  // ember trail
  for (const p of puddles) {
    if (!vis(p.x, p.y)) continue;
    const k = p.life / p.max;
    ctx.globalAlpha = Math.min(1, k * 2) * 0.8; ctx.fillStyle = '#4a1406';
    ctx.beginPath(); ctx.ellipse(p.x, p.y, p.r, p.r * 0.55, 0, 0, TAU); ctx.fill();
  }
  ctx.globalAlpha = 1;

  // smoke under everything that glows
  for (const p of parts) {
    if (p.kind !== 'smoke' || !vis(p.x, p.y, p.size)) continue;
    const k = p.life / p.max;
    ctx.globalAlpha = k * 0.5; ctx.fillStyle = p.color;
    ctx.beginPath(); ctx.arc(p.x, p.y, p.size * (1.6 - k * 0.6), 0, TAU); ctx.fill();
  }
  ctx.globalAlpha = 1;

  // glow motes and chests
  for (const m of motes) {
    if (!vis(m.x, m.y)) continue;
    const bob = Math.sin(t * 4 + m.seed) * 2;
    if (m.kind === 'chest') {
      ctx.fillStyle = '#5a3a10'; ctx.fillRect(m.x - 11, m.y - 8 + bob, 22, 15);
      ctx.fillStyle = '#ffd23f'; ctx.fillRect(m.x - 11, m.y - 8 + bob, 22, 4); ctx.fillRect(m.x - 2, m.y - 8 + bob, 4, 15);
      lightList.push([m.x, m.y, 80, 0.8]);
    } else if (m.kind === 'heal') {
      ctx.fillStyle = '#ff7f9f';
      ctx.beginPath(); ctx.arc(m.x - 3, m.y - 2 + bob, 4, 0, TAU); ctx.arc(m.x + 3, m.y - 2 + bob, 4, 0, TAU); ctx.moveTo(m.x - 7, m.y + bob); ctx.lineTo(m.x, m.y + 8 + bob); ctx.lineTo(m.x + 7, m.y + bob); ctx.fill();
    } else {
      const r = 2.5 + Math.min(4, m.val * 0.6);
      ctx.fillStyle = '#c8ffc0';
      ctx.beginPath(); ctx.moveTo(m.x, m.y - r * 1.4 + bob); ctx.lineTo(m.x + r, m.y + bob); ctx.lineTo(m.x, m.y + r * 1.4 + bob); ctx.lineTo(m.x - r, m.y + bob); ctx.fill();
    }
  }

  // spitter globs
  for (const g of globs) {
    if (!vis(g.x, g.y)) continue;
    ctx.fillStyle = '#c6ff4a'; ctx.beginPath(); ctx.arc(g.x, g.y, 6, 0, TAU); ctx.fill();
    ctx.fillStyle = '#4a6a08'; ctx.beginPath(); ctx.arc(g.x + 1.5, g.y + 1.5, 3, 0, TAU); ctx.fill();
  }

  // bugs
  for (const e of bugs) {
    if (e.dead || !vis(e.x, e.y, e.r * 2)) continue;
    const S = SPR[e.id], f = (Math.sin(t * (e.T.ai === 'hop' ? 10 : 18) + e.seed) > 0) | 0;
    let img = e.flash > 0 ? S.white[f] : S.frames[f];
    if (e.T.ai === 'bomb' && e.st === 1 && Math.floor(t * 14) % 2) img = S.white[f]; // fuse lit: flashing
    if (e.T.ai === 'lunge' && e.st === 1 && Math.floor(t * 20) % 2) img = S.white[f];
    let sc = 1;
    if (e.T.ai === 'bomb' && e.st === 1) sc = 1 + (0.8 - e.tm) * 0.5;
    if (e.T.ai === 'ranged' && e.st > 0) sc = 1.15;
    if (e.T.ai === 'elite') { sc = 1 + Math.sin(t * 3) * 0.04; lightList.push([e.x, e.y, 120, 0.35]); }
    const sz = S.size * sc * 1.2; // drawn a little larger than their hit circle, so they read on a projector
    if (e.T.face) {
      ctx.save(); ctx.translate(e.x, e.y); ctx.rotate(e.ang);
      ctx.drawImage(img, -sz / 2, -sz / 2, sz, sz); ctx.restore();
    } else ctx.drawImage(img, e.x - sz / 2, e.y - sz / 2, sz, sz);
    if (e.T.ai === 'elite' || (e.hp < e.max && e.r >= 13)) { // health bars on the big ones
      const w = e.r * 2;
      ctx.fillStyle = 'rgba(0,0,0,0.6)'; ctx.fillRect(e.x - w / 2, e.y - e.r - 9, w, 4);
      ctx.fillStyle = e.T.color; ctx.fillRect(e.x - w / 2, e.y - e.r - 9, w * clamp(e.hp / e.max, 0, 1), 4);
    }
  }

  // lanterns
  for (const L of lanterns) {
    if (!L.alive) { // a cold, dark lantern where someone fell
      if (!vis(L.x, L.y)) continue;
      ctx.fillStyle = '#2a2638'; ctx.fillRect(L.x - 6, L.y - 4, 12, 14);
      ctx.fillStyle = '#16131f'; ctx.fillRect(L.x - 8, L.y + 8, 16, 3);
      continue;
    }
    if (!vis(L.x, L.y, 80)) continue;
    ctx.globalAlpha = L.inv > 0 && Math.floor(t * 16) % 2 ? 0.5 : 1;
    if (L.frost) {
      ctx.strokeStyle = 'rgba(191,232,255,0.25)'; ctx.lineWidth = 2;
      ctx.beginPath(); ctx.arc(L.x, L.y, 90 + 22 * L.frost, 0, TAU); ctx.stroke();
    }
    drawBearer(ctx, L, t, LR * 1.25);
    if (L.wardUp) {
      ctx.strokeStyle = 'rgba(143,240,255,0.7)'; ctx.lineWidth = 2;
      ctx.beginPath();
      for (let k = 0; k <= 6; k++) { const a = k * TAU / 6 + t * 0.5; ctx.lineTo(L.x + Math.cos(a) * (LR + 9), L.y + Math.sin(a) * (LR + 9)); }
      ctx.stroke();
    }
    ctx.globalAlpha = 1;
    for (let k = 0; k < L.blades; k++) {
      const a = L.bladeA + k * TAU / L.blades, bx = L.x + Math.cos(a) * BLADE_R, by = L.y + Math.sin(a) * BLADE_R;
      ctx.save(); ctx.translate(bx, by); ctx.rotate(a + Math.PI / 2);
      ctx.fillStyle = '#d9ccff';
      ctx.beginPath(); ctx.ellipse(-4, 0, 9, 4, 0.5, 0, TAU); ctx.ellipse(4, 0, 9, 4, -0.5, 0, TAU); ctx.fill();
      ctx.restore();
    }
    const [lx, ly] = lanternPos(L, LR * 1.25);
    lightList.push([lx, ly, 250 + Math.sin(t * 7 + L.bob) * 10 + Math.sin(t * 23) * 4, 1]);
    if (L.id === cam.spot && !over) {
      ctx.strokeStyle = 'rgba(255,255,255,0.55)'; ctx.lineWidth = 2 / z;
      ctx.setLineDash([6 / z, 6 / z]); ctx.lineDashOffset = -t * 20 / z;
      ctx.beginPath(); ctx.ellipse(L.x, L.y + LR * 0.95, LR * 1.6, LR * 0.6, 0, 0, TAU); ctx.stroke(); ctx.setLineDash([]);
    }
  }

  // ---- the darkness, with holes burned through it by every light
  const ls = lowFx ? 0.3 : 0.5, lw = Math.ceil(W * ls), lh = Math.ceil(H * ls);
  if (lightCv.width !== lw || lightCv.height !== lh) { lightCv.width = lw; lightCv.height = lh; }
  lctx.globalCompositeOperation = 'source-over'; lctx.globalAlpha = 1;
  lctx.clearRect(0, 0, lw, lh);
  lctx.fillStyle = 'rgba(3,4,14,0.72)'; lctx.fillRect(0, 0, lw, lh);
  lctx.globalCompositeOperation = 'destination-out';
  const toL = (x, y) => [((x - cam.x) * z + W / 2 + sx0) * ls, ((y - cam.y) * z + H / 2 + sy0) * ls];
  const hole = (x, y, R, a) => { const [px, py] = toL(x, y), r = R * z * ls; lctx.globalAlpha = Math.min(1, a); lctx.drawImage(solidGlow, px - r, py - r, r * 2, r * 2); };
  for (const [x, y, R, a] of lightList) hole(x, y, R, a);
  for (const s of sparks) if (vis(s.x, s.y)) hole(s.x, s.y, s.bolt ? 70 : 36, 0.6);
  for (const l of lights) hole(l.x, l.y, l.r, l.a * (l.life / l.max));
  for (const p of puddles) if (vis(p.x, p.y)) hole(p.x, p.y, p.r * 2.4, 0.5 * p.life / p.max);
  for (const c of comets) hole(c.x, c.y, c.r * 1.6 * (1 - c.t / c.max), 0.6);
  for (const L of lanterns) for (const f of L.fam) hole(f.x, f.y, 40, 0.6);
  ctx.restore();
  ctx.setTransform(cv.dpr, 0, 0, cv.dpr, 0, 0);
  ctx.drawImage(lightCv, 0, 0, W, H);
  ctx.save();
  ctx.translate(W / 2 + sx0, H / 2 + sy0); ctx.scale(z, z); ctx.translate(-cam.x, -cam.y);

  // ---- light and fire, added on top of the dark
  ctx.globalCompositeOperation = 'lighter';
  for (const L of lanterns) {
    if (!L.alive || !vis(L.x, L.y, 200)) continue;
    const [lx, ly] = lanternPos(L, LR * 1.25);
    glowAt(ctx, lx, ly, 120 + Math.sin(t * 9 + L.bob) * 6, '#ff9a3a', 0.35);
    glowAt(ctx, lx, ly, 22, '#fff0c0', 0.9);
  }
  for (const p of props) if (p.s.light) glowAt(ctx, p.x, p.y, 46, p.s.light, 0.35 + 0.1 * Math.sin(t * 2 + p.x));
  for (const p of puddles) {
    if (!vis(p.x, p.y)) continue;
    const k = p.life / p.max;
    glowAt(ctx, p.x, p.y, p.r * 1.6, '#ff6a1a', 0.55 * k);
    if (Math.random() < 0.15) parts.push(mk(p.x + rnd(-p.r, p.r) * 0.7, p.y + rnd(-4, 4), rnd(-8, 8), rnd(-40, -20), 0.5, 2, '#ffb347', { add: true, kind: 'ember' }));
  }
  for (const m of motes) if (vis(m.x, m.y)) glowAt(ctx, m.x, m.y, m.kind === 'chest' ? 40 : 14, m.kind === 'heal' ? '#ff7f9f' : m.kind === 'chest' ? '#ffd23f' : '#9dff9a', 0.6);
  for (const g of globs) if (vis(g.x, g.y)) glowAt(ctx, g.x, g.y, 16, '#c6ff4a', 0.6);
  for (const e of bugs) {
    if (e.dead || !vis(e.x, e.y)) continue;
    if (e.T.ai === 'bomb' && e.st === 1) glowAt(ctx, e.x, e.y, 50 + (0.8 - e.tm) * 60, '#ff9f43', 0.5);
    else if (e.id === 'wisp') glowAt(ctx, e.x, e.y, 22, '#5fe3ff', 0.35);
    else if (e.T.ai === 'elite') glowAt(ctx, e.x, e.y, 70, '#b06bff', 0.4);
  }
  ctx.lineCap = 'round';
  for (const s of sparks) {
    if (!vis(s.x, s.y)) continue;
    if (s.bolt) {
      glowAt(ctx, s.x, s.y, 26, s.owner.color, 0.8);
      ctx.globalAlpha = 1; ctx.fillStyle = '#ffffff';
      ctx.beginPath(); ctx.arc(s.x, s.y, 5, 0, TAU); ctx.fill();
      continue;
    }
    const w = s.size;
    glowAt(ctx, s.x, s.y, 14 * w, s.owner.color, 0.7);
    ctx.globalAlpha = 1;
    ctx.strokeStyle = s.owner.color; ctx.lineWidth = 6 * w;
    ctx.beginPath(); ctx.moveTo(s.x - s.vx * 0.03, s.y - s.vy * 0.03); ctx.lineTo(s.x, s.y); ctx.stroke();
    ctx.strokeStyle = '#fff6d8'; ctx.lineWidth = 2.5 * w;
    ctx.beginPath(); ctx.moveTo(s.x - s.vx * 0.02, s.y - s.vy * 0.02); ctx.lineTo(s.x, s.y); ctx.stroke();
  }
  for (const L of lanterns) for (const f of L.fam) {
    glowAt(ctx, f.x, f.y, 18, '#e8ff7a', 0.8);
    ctx.globalAlpha = 1; ctx.fillStyle = '#ffffe0'; ctx.fillRect(f.x - 2, f.y - 2, 4, 4);
  }
  for (const c of comets) { // a star falling in from the upper left, its landing spot marked
    const k = c.t / c.max, x = c.x - 260 * k, y = c.y - 420 * k;
    ctx.globalAlpha = 0.5 * (1 - k); ctx.strokeStyle = '#c4b0ff'; ctx.lineWidth = 2;
    ctx.beginPath(); ctx.arc(c.x, c.y, c.r * (0.4 + 0.6 * (1 - k)), 0, TAU); ctx.stroke();
    ctx.globalAlpha = 0.8; ctx.strokeStyle = '#8a7aff'; ctx.lineWidth = 8;
    ctx.beginPath(); ctx.moveTo(x - 50, y - 80); ctx.lineTo(x, y); ctx.stroke();
    glowAt(ctx, x, y, 34, '#c4b0ff', 1);
  }
  for (const zp of zaps) { // jagged lightning
    const a = zp.life / zp.max;
    for (const [col, w] of [['#6ab8ff', 7], ['#ffffff', 2.5]]) {
      ctx.globalAlpha = a; ctx.strokeStyle = col; ctx.lineWidth = w;
      ctx.beginPath(); ctx.moveTo(zp.pts[0][0], zp.pts[0][1]);
      for (let i = 1; i < zp.pts.length; i++) {
        const [x0, y0] = zp.pts[i - 1], [x1, y1] = zp.pts[i];
        for (let s = 1; s <= 4; s++) { const k = s / 4, j = s < 4 ? rnd(-10, 10) : 0; ctx.lineTo(lerp(x0, x1, k) + j, lerp(y0, y1, k) + j); }
      }
      ctx.stroke();
    }
  }
  for (const f of flies) { const a = 0.4 + 0.4 * Math.sin(f.s * 3); glowAt(ctx, f.x, f.y, 10, '#d8ff8a', a); }
  for (const p of parts) {
    if (!p.add || !vis(p.x, p.y)) continue;
    const k = p.life / p.max;
    if (p.kind === 'ember') { glowAt(ctx, p.x, p.y, p.size * 3, p.color, k); continue; }
    if (p.kind === 'soul') { glowAt(ctx, p.x, p.y, 12, p.color, k * 0.8); continue; }
    ctx.globalAlpha = k; ctx.fillStyle = p.color;
    ctx.fillRect(p.x - p.size / 2, p.y - p.size / 2, p.size, p.size);
  }
  ctx.globalCompositeOperation = 'source-over';
  for (const p of parts) { // solid bits: shards and squares
    if (p.add || p.kind === 'smoke' || !vis(p.x, p.y)) continue;
    ctx.globalAlpha = p.life / p.max;
    if (p.kind === 'shard') {
      ctx.save(); ctx.translate(p.x, p.y); ctx.rotate(p.rot);
      ctx.fillStyle = p.color; ctx.fillRect(-p.size, -p.size * 0.3, p.size * 2, p.size * 0.6); ctx.restore();
    } else { ctx.fillStyle = p.color; ctx.fillRect(p.x - p.size / 2, p.y - p.size / 2, p.size, p.size); }
  }
  ctx.globalAlpha = 1;
  for (const r of rings) {
    const k = 1 - r.life / r.max;
    ctx.globalAlpha = 1 - k; ctx.strokeStyle = r.color; ctx.lineWidth = 5 * (1 - k) + 1;
    ctx.beginPath(); ctx.arc(r.x, r.y, r.r * (0.3 + 0.7 * k), 0, TAU); ctx.stroke();
  }
  ctx.globalAlpha = 1;

  // the dark outside the circle, and the next circle
  ctx.beginPath();
  ctx.rect(vx0 - 10, vy0 - 10, vx1 - vx0 + 20, vy1 - vy0 + 20);
  ctx.arc(zone.x, zone.y, Math.max(0.5, zone.r), 0, TAU, true);
  ctx.fillStyle = 'rgba(58,6,52,0.55)'; ctx.fill('evenodd');
  ctx.globalCompositeOperation = 'lighter';
  ctx.strokeStyle = 'rgba(255,92,207,0.35)'; ctx.lineWidth = 18 / z + 6;
  ctx.beginPath(); ctx.arc(zone.x, zone.y, Math.max(0.5, zone.r), 0, TAU); ctx.stroke();
  ctx.globalCompositeOperation = 'source-over';
  ctx.strokeStyle = '#ff5ccf'; ctx.lineWidth = 4 / z + 2;
  ctx.setLineDash([24, 12]); ctx.lineDashOffset = -t * 40;
  ctx.beginPath(); ctx.arc(zone.x, zone.y, Math.max(0.5, zone.r), 0, TAU); ctx.stroke();
  if (zone.tr < zone.r - 1) {
    ctx.strokeStyle = 'rgba(255,255,255,0.45)'; ctx.lineWidth = 2 / z + 1; ctx.setLineDash([10, 14]);
    ctx.beginPath(); ctx.arc(zone.tx, zone.ty, Math.max(0.5, zone.tr), 0, TAU); ctx.stroke();
  }
  ctx.setLineDash([]);
  ctx.restore();

  // names, health and floating numbers, in screen space so they stay crisp
  const toS = (x, y) => [(x - cam.x) * z + W / 2 + sx0, (y - cam.y) * z + H / 2 + sy0];
  ctx.textAlign = 'center'; ctx.textBaseline = 'bottom';
  for (const L of lanterns) {
    if (!L.alive) continue;
    const [sx, sy] = toS(L.x, L.y);
    if (sx < -100 || sx > W + 100 || sy < -100 || sy > H + 100) continue;
    const top = sy - (LR * 1.25 + 14) * z, bw = 56 * u;
    ctx.fillStyle = 'rgba(0,0,0,0.65)'; ctx.fillRect(sx - bw / 2 - 1.5, top - 1.5, bw + 3, 7 * u + 3);
    const f = clamp(L.hp / L.max, 0, 1);
    ctx.fillStyle = f > 0.5 ? '#7dff8a' : f > 0.25 ? '#ffd23f' : '#ff4f5e';
    ctx.fillRect(sx - bw / 2, top, bw * f, 7 * u);
    ctx.font = font(17 * u);
    ctx.lineWidth = 4 * u; ctx.strokeStyle = 'rgba(0,0,0,0.85)';
    const label = `${L.name}${L.cpu ? ' 🤖' : ''}  ${L.lv}${L.pending ? ' ⬆' : ''}`;
    ctx.strokeText(label, sx, top - 3 * u); ctx.fillStyle = L.color; ctx.fillText(label, sx, top - 3 * u);
  }
  for (const n of nums) {
    const [sx, sy] = toS(n.x, n.y), k = n.life / n.max;
    ctx.globalAlpha = Math.min(1, k * 2.5);
    ctx.font = font(18 * u * n.scale * (k > 0.8 ? 1 + (k - 0.8) * 2 : 1), 900);
    ctx.lineWidth = 4 * u; ctx.strokeStyle = 'rgba(0,0,0,0.85)';
    ctx.strokeText(n.txt, sx, sy); ctx.fillStyle = n.color; ctx.fillText(n.txt, sx, sy);
  }
  ctx.globalAlpha = 1;

  drawHud(W, H, u, t);
}

function drawHud(W, H, u, t) {
  const { ctx } = cv;
  // minimap, top left
  const S = Math.round(210 * u), mx = 16 * u, my = 16 * u, sc = S / 2 / (arenaR * 1.05), cx = mx + S / 2, cy = my + S / 2;
  ctx.fillStyle = 'rgba(5,6,15,0.72)'; ctx.strokeStyle = 'rgba(255,255,255,0.18)'; ctx.lineWidth = 2;
  ctx.beginPath(); ctx.arc(cx, cy, S / 2, 0, TAU); ctx.fill(); ctx.stroke();
  ctx.fillStyle = 'rgba(70,90,160,0.25)';
  ctx.beginPath(); ctx.arc(cx + zone.x * sc, cy + zone.y * sc, Math.max(1, zone.r * sc), 0, TAU); ctx.fill();
  ctx.strokeStyle = '#ff5ccf'; ctx.lineWidth = 2; ctx.stroke();
  if (zone.tr < zone.r - 1) {
    ctx.strokeStyle = 'rgba(255,255,255,0.6)'; ctx.setLineDash([4, 4]);
    ctx.beginPath(); ctx.arc(cx + zone.tx * sc, cy + zone.ty * sc, Math.max(1, zone.tr * sc), 0, TAU); ctx.stroke(); ctx.setLineDash([]);
  }
  ctx.strokeStyle = 'rgba(255,255,255,0.5)'; ctx.lineWidth = 1;
  ctx.strokeRect(cx + (cam.x - W / 2 / cam.z) * sc, cy + (cam.y - H / 2 / cam.z) * sc, W / cam.z * sc, H / cam.z * sc);
  for (const e of bugs) if (e.T.ai === 'elite') { ctx.fillStyle = '#b06bff'; ctx.fillRect(cx + e.x * sc - 3 * u, cy + e.y * sc - 3 * u, 6 * u, 6 * u); }
  for (const L of lanterns) {
    if (!L.alive) continue;
    ctx.fillStyle = L.color;
    ctx.beginPath(); ctx.arc(cx + L.x * sc, cy + L.y * sc, (L.id === cam.spot ? 6 : 4) * u, 0, TAU); ctx.fill();
  }

  // status, top centre
  ctx.textAlign = 'center'; ctx.textBaseline = 'top';
  const alive = aliveList();
  let y = 18 * u;
  const line = (txt, px, color, w = 900) => {
    ctx.font = font(px * u, w); ctx.lineWidth = 6 * u; ctx.strokeStyle = 'rgba(0,0,0,0.75)';
    ctx.strokeText(txt, W / 2, y); ctx.fillStyle = color; ctx.fillText(txt, W / 2, y);
    y += px * u * 1.25;
  };
  if (mode === 'demo') {
    line('LANTERN ROYALE', 64, '#ffd27a');
    line('Join on your phone · last lantern burning wins', 26, '#e8e2ff', 700);
  } else {
    line(`🏮 ${alive.length} left`, 46, '#ffd27a');
    const zt = zone.shrinking ? (zone.tr > 0 ? 'The circle is closing' : 'The last circle!') : `Circle closes in ${Math.ceil(zone.hold - zone.t)}s`;
    line(zt, 24, zone.shrinking ? '#ff7ad9' : '#c9c3ee', 700);
    const sp = byId.get(cam.spot);
    if (sp && !over) {
      line(`📺 ${sp.name}  ·  Lv ${sp.lv}  ·  ${sp.kills} KO`, 24, sp.color, 800);
      const k = kit(sp);
      if (k) line(k, 20, '#ffffff', 700);
    }
  }
  if (banner) {
    const a = Math.min(1, (2.6 - banner.t) * 2);
    ctx.globalAlpha = a; y += 6 * u; line(banner.txt, 34, banner.color); ctx.globalAlpha = 1;
  }
  y += 6 * u;
  for (const f of feed) { ctx.globalAlpha = Math.min(1, (7 - f.t) / 1.5); line(f.txt, 20, f.color, 700); }
  ctx.globalAlpha = 1;
}

// ---------------------------------------------------------------- the loop

function step(dt) {
  gt += dt;
  const alive = aliveList();
  const humansAlive = mode === 'play' && alive.some(l => !l.cpu);
  // once every person is out, the CPUs finish it quickly: the circle runs at triple speed
  updateZone(mode === 'play' && !humansAlive ? dt * 3 : dt);
  if (mode === 'play' && !over && (busyT -= dt) <= 0 && !humansAlive) { busyT = 1; vn.busy(); }
  if (!over) spawner(dt, alive);
  for (const L of alive) updateLantern(L, dt, alive);
  pushApart(aliveList());
  updateSparks(dt, aliveList());
  updateBugs(dt, aliveList());
  bugs = bugs.filter(e => !e.dead);
  updateMotes(dt, aliveList());
  updateFx(dt);
  updateCam(dt, aliveList());
  if (over) {
    overT += dt;
    if (mode === 'demo' && overT > 4) newMatch([]);
  }
  for (const p of vn.players) if (!byId.get(p.id)?.alive) vn.presses(p.id); // clear stale presses
  updatePhones(dt);
}

vn.onJoin(p => { if (mode === 'play') lateJoin(p); });
vn.onLeave(p => {
  const L = byId.get(p.id);
  if (mode === 'play' && L && L.alive && !over) { L.left = true; snuff(L, null, true); }
});
vn.onInput((p, input) => {
  if (input.type !== 'custom' || mode !== 'play') return;
  const L = byId.get(p.id), d = input.data;
  if (L && d && typeof d.pick === 'string' && d.seq === L.seq) choose(L, d.pick);
});
vn.onStart(({ players }) => {
  mode = 'play';
  newMatch(players.map(p => ({ id: p.id, name: p.name, color: p.color })));
  say('Last lantern burning wins!', '#ffd27a');
  vn.tone(220, 0.3, { type: 'sine', gain: 0.12, slide: 660 });
});

newMatch([]);
vn.loop((dt, t) => { step(dt); render(t); });
vn.ready();

