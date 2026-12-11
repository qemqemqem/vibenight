// Lantern Royale: a PvP survivors-like battle royale.
// Every lantern fires sparks on its own at the nearest target: a shadow bug, or a rival lantern.
// Bugs drop glow (XP); level-ups are picked as cards on the phone. A circle closes in stages and
// burns anyone left outside it. Last lantern burning wins.
// The big screen follows one lantern at a time and pans between players.
import vn from '/sdk/vibenight.js';

const cv = vn.canvas();
const TAU = Math.PI * 2;
const rnd = (a = 1, b) => (b === undefined ? Math.random() * a : a + Math.random() * (b - a));
const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
const lerp = (a, b, k) => a + (b - a) * k;
const ease = (k, dt) => 1 - Math.exp(-k * dt);

const PVP = 0.5;          // sparks, blades and pulses hurt rival lanterns at half strength
const VIEW = 1000;        // world units across the screen at normal zoom
const CPU_FILL = 4;       // CPU lanterns fill the field up to this many
const CPU_NAMES = ['Wick', 'Ember', 'Cinder', 'Gloam', 'Flicker', 'Tallow'];
const BOLT_CD = 1.4, BOLT_SPEED = 520; // the ember bolt: seeks the nearest rival lantern, passes through bugs
const DASH_CD = 2.8, DASH_T = 0.18, DASH_MUL = 3.4;
const SPARK_SPEED = 440, BLADE_R = 50, LR = 15;
const AUTO_PICK = 12;     // seconds before a human's level-up picks itself
const MAX_BUGS = 320, MAX_MOTES = 420, MAX_PARTS = 700;

const BUGS = {
  gnat: { r: 8, hp: 10, spd: 60, dmg: 3, xp: 1, color: '#a970ff' },
  wisp: { r: 9, hp: 16, spd: 84, dmg: 5, xp: 2, color: '#5fe3ff' },
  beetle: { r: 13, hp: 36, spd: 42, dmg: 8, xp: 3, color: '#6fcf5f' },
  brute: { r: 18, hp: 120, spd: 34, dmg: 12, xp: 7, color: '#ff7a59' },
};

const UPGRADES = [
  { id: 'rate', name: 'Quick Wick', desc: 'Sparks fire 18% faster', max: 6, color: '#ffd27a', apply: L => { L.interval *= 0.82; } },
  { id: 'dmg', name: 'Hot Embers', desc: '+30% damage', max: 99, color: '#ff8a5c', apply: L => { L.dmg *= 1.3; } },
  { id: 'multi', name: 'Split Flame', desc: '+1 spark per volley', max: 4, color: '#ffb347', apply: L => { L.multi++; } },
  { id: 'pierce', name: 'Needle Light', desc: 'Sparks pierce +1 target', max: 3, color: '#f4f1a0', apply: L => { L.pierce++; } },
  { id: 'blades', name: 'Moth Blades', desc: '+1 orbiting blade', max: 5, color: '#c9b8ff', apply: L => { L.blades++; } },
  { id: 'pulse', name: 'Lantern Pulse', desc: 'A shockwave that grows each rank', max: 5, color: '#7fe9d0', apply: L => { L.pulse++; } },
  { id: 'speed', name: 'Light Feet', desc: '+10% move speed', max: 4, color: '#8fd3ff', apply: L => { L.spd *= 1.1; } },
  { id: 'magnet', name: 'Glow Lure', desc: '+50% pickup range', max: 4, color: '#9dff9a', apply: L => { L.magnet *= 1.5; } },
  { id: 'health', name: 'Thick Cloak', desc: '+30 max health, heal 40', max: 99, color: '#ff7f9f', apply: L => { L.max += 30; L.hp = Math.min(L.max, L.hp + 40); } },
  { id: 'range', name: 'Long Light', desc: '+18% spark range', max: 4, color: '#ffe9a8', apply: L => { L.range *= 1.18; } },
  { id: 'regen', name: 'Slow Burn', desc: 'Heal 1.5 health a second', max: 4, color: '#ff9fd0', apply: L => { L.regen += 1.5; } },
  { id: 'dash', name: 'Quick Step', desc: 'Dash recharges 25% faster', max: 3, color: '#a0e4ff', apply: L => { L.dashMul *= 0.75; } },
];
const UP = Object.fromEntries(UPGRADES.map(u => [u.id, u]));

// The circle: [hold s, shrink s, new radius as a fraction of the current one, damage per second outside]
const STAGES = [[22, 18, 0.6, 3], [14, 16, 0.55, 6], [12, 14, 0.5, 10], [10, 12, 0.45, 16], [8, 12, 0, 30]];

let mode = 'demo';        // demo: a CPU match behind the intro and lobby · play: the real match
let started = false;      // vn.onStart has fired
let over = false, overT = 0, winner = null;
let gt = 0;               // match time
let arenaR = 1200;
let lanterns = [];
const byId = new Map();
let bugs = [], sparks = [], motes = [], rings = [], feed = [];
const parts = [];
let zone, spawnAcc = 0, pickSeq = 0, phoneT = 0, busyT = 0, banner = null;
const cam = { x: 0, y: 0, z: 1, spot: null, spotT: 99 };
const snd = {};

// ---------------------------------------------------------------- match setup

function newMatch(humans) {
  lanterns = []; byId.clear();
  bugs = []; sparks = []; motes = []; rings = []; feed = []; parts.length = 0;
  gt = 0; spawnAcc = 0; over = false; overT = 0; winner = null; banner = null;
  const cpus = Math.max(0, CPU_FILL - humans.length);
  const n = humans.length + cpus;
  arenaR = 650 + 240 * Math.sqrt(n);
  zone = { x: 0, y: 0, r: arenaR, fx: 0, fy: 0, fr: arenaR, tx: 0, ty: 0, tr: arenaR, stage: -1, t: 0, hold: 0, shrink: 1, shrinking: false, dps: 3, nextDps: 3 };
  nextStage();
  const taken = new Set(humans.map(h => h.color));
  const free = vn.palette.filter(c => !taken.has(c));
  const slots = [...humans.map(h => ({ ...h, cpu: false }))];
  for (let i = 0; i < cpus; i++) slots.push({ id: `cpu-${i}`, name: CPU_NAMES[i % CPU_NAMES.length], color: free[i % free.length] ?? '#ccc', cpu: true });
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
    id, name, color, cpu, x: 0, y: 0, mx: 0, my: 0, fx: 1, fy: 0,
    hp: 120, max: 120, spd: 150, dmg: 10, interval: 0.55, multi: 1, pierce: 0, blades: 0, pulse: 0, magnet: 75, range: 320, regen: 0, dashMul: 1,
    fireT: rnd(0.5), boltT: 1 + rnd(), pulseT: 2, bladeA: rnd(TAU), inv: 1.5, dashT: 0, dashCd: 0, dashX: 0, dashY: 0,
    lv: 1, xp: 0, need: 5, ups: {}, choices: [], pending: 0, pickT: 0, seq: 0,
    alive: true, left: false, kills: 0, place: 0, diedAt: 0, killer: null, lastHit: null, lastHitT: -99,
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

// ---------------------------------------------------------------- bugs and glow

function pickType() {
  const r = Math.random(), t = gt;
  if (t > 70 && r < 0.12) return 'brute';
  if (t > 25 && r < 0.32) return 'beetle';
  if (t > 12 && r < 0.58) return 'wisp';
  return 'gnat';
}

function spawnBug(type, x, y) {
  const T = BUGS[type], hp = T.hp * (1 + gt / 80);
  bugs.push({ T, x, y, r: T.r, hp, kx: 0, ky: 0, flash: 0, cd: 0, seed: rnd(TAU), dead: false });
}

function spawner(dt, alive) {
  spawnAcc += (0.8 + alive.length * 0.8 + gt * 0.035) * dt;
  while (spawnAcc >= 1) {
    spawnAcc--;
    // fewer bugs as the circle shrinks, so the endgame is about the lanterns, not the swarm
    const cap = Math.min(MAX_BUGS, 30 + 18 * alive.length, 10 + Math.PI * zone.r * zone.r / 12000);
    if (bugs.length >= cap || !alive.length) break;
    const L = alive[(Math.random() * alive.length) | 0];
    for (let k = 0; k < 4; k++) {
      const a = rnd(TAU), d = rnd(420, 640), x = L.x + Math.cos(a) * d, y = L.y + Math.sin(a) * d;
      if (Math.hypot(x - zone.x, y - zone.y) > zone.r - 20) continue;
      spawnBug(pickType(), x, y);
      break;
    }
  }
}

function dropMote(x, y, val, heal = false) {
  if (motes.length >= MAX_MOTES && !heal) { motes[(Math.random() * motes.length) | 0].val += val; return; }
  motes.push({ x, y, val, heal, to: null, vx: rnd(-60, 60), vy: rnd(-60, 60) });
}

function killBug(e, by) {
  e.dead = true;
  burst(e.x, e.y, 5, e.T.color, 110, 0.35, 3);
  dropMote(e.x, e.y, e.T.xp);
  if (by && onScreen(e.x, e.y) && gt - (snd.kill ?? 0) > 0.06) { snd.kill = gt; vn.tone(500 + rnd(300), 0.05, { type: 'triangle', gain: 0.05 }); }
}

function hitBug(e, amt, by, kx = 0, ky = 0) {
  if (e.dead) return;
  e.hp -= amt; e.flash = 0.1;
  e.kx += kx; e.ky += ky;
  if (e.hp <= 0) killBug(e, by);
}

function updateBugs(dt, alive) {
  const n = bugs.length;
  bugs.sort((a, b) => a.x - b.x); // sorted by x, so the push-apart pass can stop early
  for (let i = 0; i < n; i++) {
    const a = bugs[i];
    for (let j = i + 1; j < n; j++) {
      const b = bugs[j], dx = b.x - a.x;
      if (dx > 32) break;
      const dy = b.y - a.y, rr = a.r + b.r, d2 = dx * dx + dy * dy;
      if (d2 >= rr * rr || d2 < 0.01) continue;
      const d = Math.sqrt(d2), p = (rr - d) / d * 0.25;
      a.x -= dx * p; a.y -= dy * p; b.x += dx * p; b.y += dy * p;
    }
  }
  for (const e of bugs) {
    if (e.dead) continue;
    if (Math.hypot(e.x - zone.x, e.y - zone.y) > zone.r + 30) { // the dark eats its own
      e.dead = true; burst(e.x, e.y, 3, '#ff7ad9', 60, 0.5, 3); continue;
    }
    let tgt = null, bd = 600;
    for (const L of alive) { const d = Math.hypot(L.x - e.x, L.y - e.y); if (d < bd) { bd = d; tgt = L; } }
    if (!tgt && bd >= 600) {
      let far = true;
      for (const L of alive) if (Math.abs(L.x - e.x) < 1300 && Math.abs(L.y - e.y) < 1300) { far = false; break; }
      if (far) { e.dead = true; continue; }
    }
    let ux = Math.cos(e.seed + gt * 0.3), uy = Math.sin(e.seed + gt * 0.3), spd = e.T.spd * 0.4;
    if (tgt) {
      const dx = tgt.x - e.x, dy = tgt.y - e.y, d = Math.hypot(dx, dy) || 1;
      ux = dx / d; uy = dy / d; spd = e.T.spd;
      if (e.T === BUGS.wisp) { const w = Math.sin(gt * 4 + e.seed) * 0.9; const ox = ux; ux -= uy * w; uy += ox * w; }
      if (d < e.r + LR && tgt.inv <= 0 && !over) {
        hurt(tgt, e.T.dmg, null); tgt.inv = 0.7;
        e.kx -= ux * 260; e.ky -= uy * 260;
      }
    }
    e.x += (ux * spd + e.kx) * dt; e.y += (uy * spd + e.ky) * dt;
    e.kx *= 0.86; e.ky *= 0.86; e.flash -= dt; e.cd -= dt;
  }
}

function updateMotes(dt, alive) {
  for (let i = motes.length - 1; i >= 0; i--) {
    const m = motes[i];
    m.x += m.vx * dt; m.y += m.vy * dt; m.vx *= 0.9; m.vy *= 0.9;
    if (m.to && !m.to.alive) m.to = null;
    if (!m.to) {
      for (const L of alive) {
        const dx = L.x - m.x, dy = L.y - m.y;
        if (dx * dx + dy * dy < L.magnet * L.magnet) { m.to = L; break; }
      }
      if (!m.to) continue;
    }
    const L = m.to, dx = L.x - m.x, dy = L.y - m.y, d = Math.hypot(dx, dy) || 1, v = Math.max(L.spd * 1.8, 340) * dt;
    if (d > 14 && d > v) { m.x += dx / d * v; m.y += dy / d * v; continue; }
    motes[i] = motes[motes.length - 1]; motes.pop();
    if (m.heal) { L.hp = Math.min(L.max, L.hp + m.val); burst(L.x, L.y, 8, '#ff7f9f', 110, 0.4, 3); }
    else gainXp(L, m.val);
  }
}

// ---------------------------------------------------------------- levels

function gainXp(L, v) {
  L.xp += v;
  while (L.xp >= L.need) {
    L.xp -= L.need; L.lv++; L.need = Math.round(L.need * 1.18 + 3); L.pending++;
    addRing(L.x, L.y, 70, 0.45, '#ffe9a8');
    if (!L.choices.length) rollChoices(L);
    if (!L.cpu) vn.vibrate(L.id, 30);
    if (onScreen(L.x, L.y)) [69, 76, 81].forEach((m, i) => setTimeout(() => vn.tone(440 * 2 ** ((m - 69) / 12), 0.12, { type: 'sine', gain: 0.07 }), i * 60));
  }
}

function rollChoices(L) {
  const pool = UPGRADES.filter(u => (L.ups[u.id] ?? 0) < u.max);
  L.choices = [];
  while (L.choices.length < 3 && pool.length) L.choices.push(pool.splice((Math.random() * pool.length) | 0, 1)[0]);
  L.seq = ++pickSeq; L.pickT = 0;
}

function choose(L, id) {
  if (!L.alive || !L.choices.some(u => u.id === id)) return;
  const u = UP[id];
  u.apply(L); L.ups[id] = (L.ups[id] ?? 0) + 1;
  L.pending--; L.choices = [];
  if (L.pending > 0) rollChoices(L);
  addRing(L.x, L.y, 110, 0.45, u.color);
  burst(L.x, L.y, 16, u.color, 200, 0.5, 3);
  if (onScreen(L.x, L.y)) vn.tone(330, 0.18, { type: 'sine', gain: 0.1, slide: 990 });
}

// ---------------------------------------------------------------- lanterns

function hurt(L, amt, src) {
  if (!L.alive || over) return;
  if (src) { L.lastHit = src; L.lastHitT = gt; L.action = 1; src.action = 1; }
  L.hp -= amt; L.flash = 0.12;
  if (L.hp <= 0) snuff(L, src ?? (gt - L.lastHitT < 5 ? L.lastHit : null));
}

function snuff(L, killer, left = false) {
  L.alive = false; L.hp = 0; L.diedAt = gt;
  L.place = aliveList().length + 1;
  L.killer = killer && killer !== L ? killer.name : null;
  L.choices = []; L.pending = 0;
  if (killer && killer !== L) { killer.kills++; killer.hp = Math.min(killer.max, killer.hp + 25); }
  const worth = 4 + L.lv * 4, n = Math.min(14, 4 + L.lv);
  for (let i = 0; i < n; i++) dropMote(L.x + rnd(-30, 30), L.y + rnd(-30, 30), Math.max(1, Math.round(worth / n)));
  dropMote(L.x, L.y, 30, true);
  burst(L.x, L.y, 40, [L.color, '#ffd27a', '#fff'], 300, 1.1, 5);
  for (let k = 0; k < 3; k++) addRing(L.x, L.y, 60 + k * 50, 0.4 + k * 0.15, k === 1 ? '#fff' : L.color);
  addFeed(killer && killer !== L ? `${killer.name} snuffed ${L.name}` : left ? `${L.name} left` : outside(L) ? `${L.name} was lost to the dark` : `${L.name} was eaten by the swarm`, L.color);
  if (!L.cpu && !left) vn.vibrate(L.id, 400);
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
  vn.end({
    winner: winner ? winner.name.slice(0, 40) : 'Nobody',
    message: winner ? `The last lantern burning${winner.cpu ? ' (a CPU!)' : ''} · ${winner.kills} snuffed` : 'The dark won',
    scores: ranked.slice(0, 16).map(l => ({ name: l.name + (l.cpu ? ' (CPU)' : ''), score: `#${l.place} · ${l.kills} KO`, color: l.color })),
  });
  [64, 69, 73, 76, 81].forEach((m, i) => setTimeout(() => vn.tone(440 * 2 ** ((m - 69) / 12), 0.4, { type: 'sine', gain: 0.1 }), 200 + i * 110));
}

function dash(L) {
  if (L.dashCd > 0 || !L.alive) return;
  let dx = L.mx, dy = L.my, d = Math.hypot(dx, dy);
  if (d < 0.2) { dx = L.fx; dy = L.fy; d = 1; }
  L.dashX = dx / d; L.dashY = dy / d; L.dashT = DASH_T; L.dashCd = DASH_CD * L.dashMul;
  L.inv = Math.max(L.inv, 0.28);
  burst(L.x, L.y, 10, L.color, 120, 0.4, 3);
  if (onScreen(L.x, L.y)) vn.tone(300, 0.08, { type: 'triangle', gain: 0.06, slide: 700 });
}

function readHuman(L) {
  const pad = vn.pad(L.id);
  let x = pad.x || 0, y = pad.y || 0;
  const m = Math.hypot(x, y);
  if (m < 0.15) { x = 0; y = 0; } else if (m > 1) { x /= m; y /= m; }
  L.mx = x; L.my = y;
  const pr = vn.presses(L.id);
  if (pr.has('a') || pr.has('0')) dash(L);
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
    for (const m of motes) { const d = Math.abs(m.x - L.x) + Math.abs(m.y - L.y); if (d < td) { td = d; tgt = m; } }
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
  // crowded by bugs: get out
  let crowd = 0, ax = 0, ay = 0;
  for (const e of bugs) { const dx = e.x - L.x, dy = e.y - L.y; if (dx * dx + dy * dy < 70 * 70) { crowd++; ax += dx; ay += dy; } }
  if (crowd) { gx -= ax / crowd * 0.02 * crowd; gy -= ay / crowd * 0.02 * crowd; }
  const g = Math.hypot(gx, gy);
  L.mx = g > 0.1 ? gx / Math.max(1, g) : 0; L.my = g > 0.1 ? gy / Math.max(1, g) : 0;
  if (L.dashCd <= 0 && ((L.flash > 0 && rnd() < 0.35) || crowd > 4 || (outside(L) && rnd() < 0.5))) dash(L);
}

function fire(L, alive) {
  let best = null, bd = L.range * L.range;
  for (const e of bugs) {
    if (e.dead) continue;
    const dx = e.x - L.x, dy = e.y - L.y, d = dx * dx + dy * dy;
    if (d < bd) { bd = d; best = e; }
  }
  for (const o of alive) {
    if (o === L || !o.alive) continue;
    const dx = o.x - L.x, dy = o.y - L.y, d = (dx * dx + dy * dy) * 0.6; // rivals are the juicier target
    if (d < bd) { bd = d; best = o; }
  }
  if (!best) return false;
  const base = Math.atan2(best.y - L.y, best.x - L.x), life = L.range / SPARK_SPEED + 0.15;
  for (let k = 0; k < L.multi; k++) {
    const a = base + (k - (L.multi - 1) / 2) * 0.16;
    sparks.push({ x: L.x, y: L.y, vx: Math.cos(a) * SPARK_SPEED, vy: Math.sin(a) * SPARK_SPEED, life, owner: L, dmg: L.dmg, pierce: L.pierce, hit: [], dead: false });
  }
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
  const a = Math.atan2(tgt.y - L.y, tgt.x - L.x);
  sparks.push({ x: L.x, y: L.y, vx: Math.cos(a) * BOLT_SPEED, vy: Math.sin(a) * BOLT_SPEED, life: bd / BOLT_SPEED + 0.5, owner: L, tgt, dmg: L.dmg * 0.8, pierce: 0, hit: [], dead: false, bolt: true });
  if (onScreen(L.x, L.y)) vn.tone(260, 0.12, { type: 'square', gain: 0.03, slide: 520 });
  return true;
}

function pulse(L, alive) {
  const R = 60 + L.pulse * 16, amt = L.dmg * (0.7 + 0.3 * L.pulse);
  for (const e of bugs) {
    const dx = e.x - L.x, dy = e.y - L.y, d = Math.hypot(dx, dy) || 1;
    if (d < R + e.r) hitBug(e, amt, L, dx / d * 1800 / e.r, dy / d * 1800 / e.r);
  }
  for (const o of alive) {
    if (o === L || o.inv > 0) continue;
    if (Math.hypot(o.x - L.x, o.y - L.y) < R + LR) hurt(o, amt * PVP, L);
  }
  addRing(L.x, L.y, R, 0.35, '#7fe9d0');
}

function updateLantern(L, dt, alive) {
  if (!L.alive) return;
  if (L.cpu) think(L, dt, alive); else readHuman(L);
  L.inv -= dt; L.flash -= dt; L.dashCd -= dt; L.action = Math.max(0, L.action - dt * 0.35);
  if (L.regen) L.hp = Math.min(L.max, L.hp + L.regen * dt);
  if (L.mx || L.my) { const m = Math.hypot(L.mx, L.my); L.fx = L.mx / m; L.fy = L.my / m; }
  let vx = L.mx * L.spd, vy = L.my * L.spd;
  if (L.dashT > 0) {
    L.dashT -= dt; vx = L.dashX * L.spd * DASH_MUL; vy = L.dashY * L.spd * DASH_MUL;
    if (Math.random() < 0.7) burst(L.x, L.y, 1, L.color, 20, 0.35, 4);
  }
  L.x += vx * dt; L.y += vy * dt;
  const d0 = Math.hypot(L.x, L.y), lim = arenaR * 1.2;
  if (d0 > lim) { L.x *= lim / d0; L.y *= lim / d0; }
  if (outside(L)) hurt(L, zone.dps * dt, null);
  if (!L.alive) return;
  if ((L.fireT -= dt) <= 0) L.fireT = fire(L, alive) ? L.interval : 0.1;
  if ((L.boltT -= dt) <= 0) L.boltT = bolt(L, alive) ? BOLT_CD * Math.sqrt(L.interval / 0.55) : 0.15;
  if (L.pulse && (L.pulseT -= dt) <= 0) { L.pulseT = 2.6; pulse(L, alive); }
  if (L.blades) {
    L.bladeA += dt * 3.4;
    for (let k = 0; k < L.blades; k++) {
      const a = L.bladeA + k * TAU / L.blades, bx = L.x + Math.cos(a) * BLADE_R, by = L.y + Math.sin(a) * BLADE_R;
      for (const e of bugs) {
        if (e.cd > 0 || e.dead) continue;
        const dx = e.x - bx, dy = e.y - by, rr = e.r + 10;
        if (dx * dx + dy * dy > rr * rr) continue;
        e.cd = 0.35; hitBug(e, L.dmg * 0.8, L);
      }
      for (const o of alive) {
        if (o === L || o.inv > 0 || (o.hitBy.get(L.id) ?? 0) > gt) continue;
        if (Math.hypot(o.x - bx, o.y - by) > LR + 10) continue;
        o.hitBy.set(L.id, gt + 0.4); hurt(o, L.dmg * 0.8 * PVP, L);
      }
    }
  }
  if (L.choices.length && (L.pickT += dt) > (L.cpu ? 0.8 : AUTO_PICK)) choose(L, L.choices[(Math.random() * L.choices.length) | 0].id);
}

function updateSparks(dt, alive) {
  for (const s of sparks) {
    s.x += s.vx * dt; s.y += s.vy * dt;
    if ((s.life -= dt) <= 0) { s.dead = true; continue; }
    if (s.bolt && s.tgt.alive) { // gentle homing: dodgeable with a dash
      const a = Math.atan2(s.tgt.y - s.y, s.tgt.x - s.x), c = Math.atan2(s.vy, s.vx);
      let da = a - c; da = Math.atan2(Math.sin(da), Math.cos(da));
      const n = c + clamp(da, -2.4 * dt, 2.4 * dt);
      s.vx = Math.cos(n) * BOLT_SPEED; s.vy = Math.sin(n) * BOLT_SPEED;
    }
    if (!s.bolt) for (const e of bugs) {
      if (e.dead || s.hit.includes(e)) continue;
      const dx = e.x - s.x, dy = e.y - s.y, rr = e.r + 5;
      if (dx * dx + dy * dy > rr * rr) continue;
      hitBug(e, s.dmg, s.owner, s.vx * 0.9 / e.r, s.vy * 0.9 / e.r);
      if (s.pierce-- <= 0) { s.dead = true; break; }
      s.hit.push(e);
    }
    if (s.dead) continue;
    for (const o of alive) {
      if (o === s.owner || !o.alive || s.hit.includes(o)) continue;
      const dx = o.x - s.x, dy = o.y - s.y, rr = LR + 5;
      if (dx * dx + dy * dy > rr * rr) continue;
      if (o.inv <= 0) { hurt(o, s.dmg * PVP, s.owner); burst(s.x, s.y, 4, o.color, 90, 0.3, 3); }
      if (s.pierce-- <= 0) { s.dead = true; break; }
      s.hit.push(o);
    }
  }
  sparks = sparks.filter(s => !s.dead);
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

function burst(x, y, n, color, speed, life, size) {
  for (let i = 0; i < n && parts.length < MAX_PARTS; i++) {
    const a = rnd(TAU), s = rnd(0.3, 1) * speed;
    parts.push({ x, y, vx: Math.cos(a) * s, vy: Math.sin(a) * s, life, max: life, size, color: Array.isArray(color) ? color[i % color.length] : color });
  }
}
function addRing(x, y, r, life, color) { if (rings.length < 40) rings.push({ x, y, r, life, max: life, color }); }
function addFeed(txt, color) { feed.push({ txt, color, t: 0 }); if (feed.length > 5) feed.shift(); }
function say(txt, color) { banner = { txt, color, t: 0 }; }

function updateFx(dt) {
  for (let i = parts.length - 1; i >= 0; i--) {
    const p = parts[i];
    p.x += p.vx * dt; p.y += p.vy * dt; p.vx *= 0.93; p.vy *= 0.93;
    if ((p.life -= dt) <= 0) { parts[i] = parts[parts.length - 1]; parts.pop(); }
  }
  for (let i = rings.length - 1; i >= 0; i--) if ((rings[i].life -= dt) <= 0) rings.splice(i, 1);
  for (const f of feed) f.t += dt;
  feed = feed.filter(f => f.t < 7);
  if (banner && (banner.t += dt) > 2.6) banner = null;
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

function phoneFor(p) {
  if (mode !== 'play') return { m: 'lobby' };
  const L = byId.get(p.id), alive = aliveList().length, total = lanterns.length;
  if (!L) return { m: 'wait' };
  if (over) return { m: 'over', won: L === winner, place: L.place, total, kills: L.kills };
  if (!L.alive) return { m: 'dead', place: L.place, total, alive, kills: L.kills, by: L.killer, watch: byId.get(cam.spot)?.name ?? '' };
  const rel = (x, y) => [Math.round(x - L.x), Math.round(y - L.y)];
  return {
    m: 'play', hp: Math.ceil(L.hp), max: Math.round(L.max), lv: L.lv, xp: +(L.xp / L.need).toFixed(2), kills: L.kills, alive, total,
    dash: L.dashCd <= 0 ? 1 : +clamp(1 - L.dashCd / (DASH_CD * L.dashMul), 0, 1).toFixed(2),
    seq: L.seq, pending: L.pending,
    picks: L.choices.map(u => ({ id: u.id, name: u.name, desc: u.desc, color: u.color, rank: (L.ups[u.id] ?? 0) + 1 })),
    zone: [...rel(zone.x, zone.y), Math.round(zone.r)],
    next: zone.tr < zone.r - 1 ? [...rel(zone.tx, zone.ty), Math.round(zone.tr)] : null,
    out: outside(L), closing: zone.shrinking, inT: zone.shrinking ? 0 : Math.ceil(zone.hold - zone.t),
    foes: lanterns.filter(o => o.alive && o !== L && Math.abs(o.x - L.x) < 1500 && Math.abs(o.y - L.y) < 1500).map(o => [...rel(o.x, o.y), o.color]),
    spot: cam.spot === L.id,
  };
}

function updatePhones(dt) {
  if ((phoneT -= dt) > 0) return;
  phoneT = 0.2;
  for (const p of vn.players) vn.phoneState(p.id, phoneFor(p));
}

// ---------------------------------------------------------------- render

const font = (px, w = 800) => `${w} ${Math.round(px)}px system-ui, -apple-system, "Segoe UI", sans-serif`;
const hash = (i, j) => { const s = Math.sin(i * 127.1 + j * 311.7) * 43758.5453; return s - Math.floor(s); };

function render(t) {
  const { ctx } = cv, W = cv.width, H = cv.height, z = cam.z, u = Math.min(W, H) / 1080;
  const lowFx = vn.fps > 0 && vn.fps < 24;
  ctx.setTransform(cv.dpr, 0, 0, cv.dpr, 0, 0);
  ctx.globalCompositeOperation = 'source-over';
  ctx.fillStyle = '#05060f'; ctx.fillRect(0, 0, W, H);
  ctx.save();
  ctx.translate(W / 2, H / 2); ctx.scale(z, z); ctx.translate(-cam.x, -cam.y);
  const vx0 = cam.x - W / 2 / z, vy0 = cam.y - H / 2 / z, vx1 = cam.x + W / 2 / z, vy1 = cam.y + H / 2 / z;

  // ground: faint stones and grass on a dark field
  const G = 90;
  for (let i = Math.floor(vx0 / G); i <= Math.ceil(vx1 / G); i++) for (let j = Math.floor(vy0 / G); j <= Math.ceil(vy1 / G); j++) {
    const h = hash(i, j), x = i * G + hash(j, i) * G, y = j * G + h * G;
    if (Math.hypot(x, y) > arenaR * 1.25) continue;
    ctx.fillStyle = h < 0.3 ? '#151a33' : h < 0.6 ? '#10142a' : '#0d2420';
    ctx.beginPath(); ctx.arc(x, y, 2 + h * 5, 0, TAU); ctx.fill();
  }
  ctx.strokeStyle = 'rgba(120,130,200,0.12)'; ctx.lineWidth = 4 / z;
  ctx.beginPath(); ctx.arc(0, 0, arenaR, 0, TAU); ctx.stroke();

  // glow motes
  for (const m of motes) {
    if (m.x < vx0 - 10 || m.x > vx1 + 10 || m.y < vy0 - 10 || m.y > vy1 + 10) continue;
    ctx.fillStyle = m.heal ? '#ff7f9f' : '#9dff9a';
    const r = m.heal ? 7 : 2.5 + Math.min(4, m.val * 0.6);
    ctx.beginPath(); ctx.arc(m.x, m.y, r, 0, TAU); ctx.fill();
  }

  // lantern light, added on top of the dark
  if (!lowFx) {
    ctx.globalCompositeOperation = 'lighter';
    for (const L of lanterns) {
      if (!L.alive || L.x < vx0 - 260 || L.x > vx1 + 260 || L.y < vy0 - 260 || L.y > vy1 + 260) continue;
      const R = 210 + Math.sin(t * 7 + L.bob) * 8;
      const g = ctx.createRadialGradient(L.x, L.y, 0, L.x, L.y, R);
      g.addColorStop(0, 'rgba(255,200,110,0.42)'); g.addColorStop(0.35, 'rgba(255,170,80,0.16)'); g.addColorStop(1, 'rgba(255,150,60,0)');
      ctx.fillStyle = g; ctx.beginPath(); ctx.arc(L.x, L.y, R, 0, TAU); ctx.fill();
    }
    ctx.globalCompositeOperation = 'source-over';
  }

  // bugs
  for (const e of bugs) {
    if (e.dead || e.x < vx0 - 20 || e.x > vx1 + 20 || e.y < vy0 - 20 || e.y > vy1 + 20) continue;
    const wob = Math.sin(t * 9 + e.seed) * 0.15;
    ctx.fillStyle = e.flash > 0 ? '#fff' : e.T.color;
    ctx.beginPath(); ctx.ellipse(e.x, e.y, e.r * (1 + wob), e.r * (1 - wob), e.seed, 0, TAU); ctx.fill();
    ctx.fillStyle = '#05060f';
    ctx.beginPath(); ctx.arc(e.x, e.y, e.r * 0.62, 0, TAU); ctx.fill();
    ctx.fillStyle = e.T.color;
    ctx.fillRect(e.x - e.r * 0.4, e.y - e.r * 0.2, e.r * 0.25, e.r * 0.25);
    ctx.fillRect(e.x + e.r * 0.15, e.y - e.r * 0.2, e.r * 0.25, e.r * 0.25);
  }

  // sparks
  ctx.lineCap = 'round';
  for (const s of sparks) {
    if (s.x < vx0 - 20 || s.x > vx1 + 20 || s.y < vy0 - 20 || s.y > vy1 + 20) continue;
    if (s.bolt) {
      ctx.strokeStyle = s.owner.color; ctx.lineWidth = 9; ctx.globalAlpha = 0.5;
      ctx.beginPath(); ctx.moveTo(s.x - s.vx * 0.07, s.y - s.vy * 0.07); ctx.lineTo(s.x, s.y); ctx.stroke();
      ctx.globalAlpha = 1; ctx.fillStyle = '#fff'; ctx.strokeStyle = s.owner.color; ctx.lineWidth = 3;
      ctx.beginPath(); ctx.arc(s.x, s.y, 6, 0, TAU); ctx.fill(); ctx.stroke();
      continue;
    }
    ctx.strokeStyle = s.owner.color; ctx.lineWidth = 6;
    ctx.beginPath(); ctx.moveTo(s.x - s.vx * 0.03, s.y - s.vy * 0.03); ctx.lineTo(s.x, s.y); ctx.stroke();
    ctx.strokeStyle = '#fff6d8'; ctx.lineWidth = 2.5;
    ctx.beginPath(); ctx.moveTo(s.x - s.vx * 0.02, s.y - s.vy * 0.02); ctx.lineTo(s.x, s.y); ctx.stroke();
  }

  // lanterns
  for (const L of lanterns) {
    if (!L.alive) { // a cold, dark lantern where someone fell
      ctx.fillStyle = 'rgba(80,80,100,0.5)';
      ctx.beginPath(); ctx.arc(L.x, L.y, LR * 0.8, 0, TAU); ctx.fill();
      continue;
    }
    if (L.x < vx0 - 80 || L.x > vx1 + 80 || L.y < vy0 - 80 || L.y > vy1 + 80) continue;
    if (L.inv > 0 && Math.floor(t * 16) % 2 && L.dashT <= 0) ctx.globalAlpha = 0.45;
    for (let k = 0; k < L.blades; k++) {
      const a = L.bladeA + k * TAU / L.blades, bx = L.x + Math.cos(a) * BLADE_R, by = L.y + Math.sin(a) * BLADE_R;
      ctx.fillStyle = '#d9ccff';
      ctx.beginPath(); ctx.ellipse(bx, by, 10, 4, a + Math.PI / 2, 0, TAU); ctx.fill();
    }
    ctx.fillStyle = L.flash > 0 ? '#fff' : L.color;
    ctx.strokeStyle = '#fff'; ctx.lineWidth = 2.5;
    ctx.beginPath(); ctx.arc(L.x, L.y, LR, 0, TAU); ctx.fill(); ctx.stroke();
    const fl = 1 + Math.sin(t * 20 + L.bob) * 0.15;
    ctx.fillStyle = '#ffd27a';
    ctx.beginPath(); ctx.ellipse(L.x, L.y - 2, 6 * fl, 8.5 * fl, 0, 0, TAU); ctx.fill();
    ctx.fillStyle = '#fff6d8';
    ctx.beginPath(); ctx.arc(L.x, L.y, 2.5, 0, TAU); ctx.fill();
    ctx.globalAlpha = 1;
    if (L.id === cam.spot && !over) {
      ctx.strokeStyle = 'rgba(255,255,255,0.5)'; ctx.lineWidth = 2 / z;
      ctx.setLineDash([6 / z, 6 / z]); ctx.lineDashOffset = -t * 20 / z;
      ctx.beginPath(); ctx.arc(L.x, L.y, LR + 12, 0, TAU); ctx.stroke(); ctx.setLineDash([]);
    }
  }

  // particles and rings
  for (const p of parts) {
    ctx.globalAlpha = p.life / p.max; ctx.fillStyle = p.color;
    ctx.fillRect(p.x - p.size / 2, p.y - p.size / 2, p.size, p.size);
  }
  ctx.globalAlpha = 1;
  for (const r of rings) {
    const k = 1 - r.life / r.max;
    ctx.globalAlpha = 1 - k; ctx.strokeStyle = r.color; ctx.lineWidth = 4 * (1 - k) + 1;
    ctx.beginPath(); ctx.arc(r.x, r.y, r.r * (0.3 + 0.7 * k), 0, TAU); ctx.stroke();
  }
  ctx.globalAlpha = 1;

  // the dark outside the circle, and the next circle
  ctx.beginPath();
  ctx.rect(vx0 - 10, vy0 - 10, vx1 - vx0 + 20, vy1 - vy0 + 20);
  ctx.arc(zone.x, zone.y, Math.max(0.5, zone.r), 0, TAU, true);
  ctx.fillStyle = 'rgba(58,6,52,0.62)'; ctx.fill('evenodd');
  ctx.strokeStyle = '#ff5ccf'; ctx.lineWidth = 6 / z + 2;
  ctx.setLineDash([24, 12]); ctx.lineDashOffset = -t * 40;
  ctx.beginPath(); ctx.arc(zone.x, zone.y, Math.max(0.5, zone.r), 0, TAU); ctx.stroke();
  if (zone.tr < zone.r - 1) {
    ctx.strokeStyle = 'rgba(255,255,255,0.45)'; ctx.lineWidth = 2 / z + 1; ctx.setLineDash([10, 14]);
    ctx.beginPath(); ctx.arc(zone.tx, zone.ty, Math.max(0.5, zone.tr), 0, TAU); ctx.stroke();
  }
  ctx.setLineDash([]);
  ctx.restore();

  // names and health, in screen space so they stay crisp
  ctx.textAlign = 'center'; ctx.textBaseline = 'bottom';
  for (const L of lanterns) {
    if (!L.alive) continue;
    const sx = (L.x - cam.x) * z + W / 2, sy = (L.y - cam.y) * z + H / 2;
    if (sx < -100 || sx > W + 100 || sy < -100 || sy > H + 100) continue;
    const top = sy - (LR + 10) * z, bw = 54 * u;
    ctx.fillStyle = 'rgba(0,0,0,0.6)'; ctx.fillRect(sx - bw / 2 - 1, top - 1, bw + 2, 7 * u + 2);
    const f = clamp(L.hp / L.max, 0, 1);
    ctx.fillStyle = f > 0.5 ? '#7dff8a' : f > 0.25 ? '#ffd23f' : '#ff4f5e';
    ctx.fillRect(sx - bw / 2, top, bw * f, 7 * u);
    ctx.font = font(17 * u);
    ctx.lineWidth = 4 * u; ctx.strokeStyle = 'rgba(0,0,0,0.8)';
    const label = `${L.name}${L.cpu ? ' 🤖' : ''}  ${L.lv}${L.pending ? ' ⬆' : ''}`;
    ctx.strokeText(label, sx, top - 3 * u); ctx.fillStyle = L.color; ctx.fillText(label, sx, top - 3 * u);
  }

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
    if (sp && !over) line(`📺 ${sp.name}  ·  Lv ${sp.lv}  ·  ${sp.kills} KO`, 24, sp.color, 800);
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

function step(dt, t) {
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
  started = true; mode = 'play';
  newMatch(players.map(p => ({ id: p.id, name: p.name, color: p.color })));
  say('Last lantern burning wins!', '#ffd27a');
  vn.tone(220, 0.3, { type: 'sine', gain: 0.12, slide: 660 });
});

newMatch([]);
vn.loop((dt, t) => { step(dt, t); render(t); });
vn.ready();
