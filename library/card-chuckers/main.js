// Card Chuckers: a trading card game where the only move is throwing the cards.
// Everyone flicks cards from their phone at monsters marching across a giant playmat,
// then at the Grand Collector, a boss sealed in a Gem Mint 10 grading slab.
import vn from '/sdk/vibenight.js';
import { makeCard, drawCard, drawBack } from './cards.js';

const c = vn.canvas();
const ctx = c.ctx;

// ---------- tuning ----------
const BOSS_AT = 32;          // seconds of waves before the boss shows up
const TIME_LIMIT = 175;      // the boss wins after this (seconds of play)
const BINDER_MAX = 100;
const Z0 = -0.12;            // where thrown cards appear (just in front of the screen)

// ---------- state ----------
const humans = new Map();    // id → { p, dmg, knocks, thrown, touch: [], lastState: '' , last: '' }
let G;                       // the current game
let started = false;
let ended = false;
let t = 0;
const lying = [];            // cards that landed on the playmat
const popups = [];
const sparks = [];

function newGame() {
  G = {
    phase: 'waves',          // waves | warn | boss | won | lost
    time: 0,
    binder: BINDER_MAX,
    cards: [],
    monsters: [],
    boss: null,
    spawnIn: 1.2,
    aiIn: 0.8,
    feed: [],
    knocks: 0,
    shake: 0,
    endIn: 0,
    warnT: 0,
    last: null,              // the card that knocked the boss over
    skittles: null,          // the card that knocked over the most monsters in one throw
  };
  lying.length = 0;
  for (const h of humans.values()) { h.dmg = 0; h.knocks = 0; h.thrown = 0; h.last = ''; }
  // something on the mat at once, so the first frames look busy
  for (let i = 0; i < 4; i++) spawnMonster(0.66 + i * 0.1);
  G.lastHuman = -99;
}

// ---------- projection: a big playmat stretching away from the screen ----------
const horizon = () => c.height * 0.3;
function proj(x, z, h = 0) {
  const d = 1 + Math.max(z, -0.35) * 2.1;
  const s = 1 / d;
  const hz = horizon();
  return {
    x: c.width / 2 + x * c.width * 0.5 * s,
    y: hz + (c.height - hz) * s - h * c.height * 0.55 * s,
    s: s * Math.min(c.width / 1920, c.height / 1080) * 1.0,
  };
}

// ---------- monsters ----------
const KINDS = {
  slime:  { name: 'Foil Slime',          hp: 4,  r: 0.09, speed: 0.065, size: 1.0 },
  goblin: { name: 'Booster Goblin',      hp: 6,  r: 0.09, speed: 0.07,  size: 1.1 },
  mimic:  { name: 'Booster Pack Mimic',  hp: 9,  r: 0.1,  speed: 0.055, size: 1.25 },
  ghoul:  { name: 'Binder Ghoul',        hp: 5,  r: 0.09, speed: 0.08,  size: 1.1 },
  golem:  { name: 'Sleeve Golem',        hp: 16, r: 0.13, speed: 0.035, size: 1.7 },
  imp:    { name: 'Price-Sticker Imp',   hp: 2,  r: 0.07, speed: 0.1,   size: 0.75 },
};
const KIND_LIST = ['slime', 'slime', 'goblin', 'goblin', 'mimic', 'ghoul', 'ghoul', 'imp', 'imp', 'golem'];

function spawnMonster(z = 1.02, x = null, kind = null) {
  kind ??= KIND_LIST[Math.floor(vn.random() * KIND_LIST.length)];
  const k = KINDS[kind];
  const n = Math.max(1, humans.size);
  const hp = Math.round(k.hp * (1 + (n - 1) * 0.12));
  G.monsters.push({
    kind, name: k.name, hp, max: hp, r: k.r, size: k.size,
    speed: k.speed * (0.8 + vn.random() * 0.4),
    x: x ?? (vn.random() * 1.6 - 0.8), z,
    hue: Math.floor(vn.random() * 360),
    wob: vn.random() * 6, flash: 0, fall: 0, fallDir: vn.random() < 0.5 ? -1 : 1, dead: false, push: 0,
  });
}

function spawnBoss() {
  const n = Math.max(1, humans.size);
  const hp = 60 + 70 * n;
  G.boss = { x: 0, z: 0.86, hp, max: hp, flash: 0, fall: 0, dead: false, summonIn: 3, rise: 0, roar: 0 };
  feed('THE GRAND COLLECTOR has entered the mat!', '#ffd24a');
  sound('roar');
}

// ---------- cards ----------
const faceCache = new Map();
function face(seed) {
  let cv = faceCache.get(seed);
  if (cv) return cv;
  cv = document.createElement('canvas');
  cv.width = 150; cv.height = 210;
  drawCard(cv.getContext('2d'), makeCard(seed), 150, 210, (seed % 100) / 50);
  faceCache.set(seed, cv);
  if (faceCache.size > 220) {
    const keep = new Set([...G.cards.map(k => k.seed), ...lying.map(k => k.seed)]);
    for (const k of faceCache.keys()) { if (!keep.has(k)) faceCache.delete(k); if (faceCache.size < 160) break; }
  }
  return cv;
}
let backCv = null;
function back() {
  if (!backCv) { backCv = document.createElement('canvas'); backCv.width = 150; backCv.height = 210; drawBack(backCv.getContext('2d'), 150, 210, '#e0335a'); }
  return backCv;
}

function throwCard(owner, seed, x0, ax, p) {
  p = Math.max(0, Math.min(1, p));
  ax = Math.max(-1.6, Math.min(1.6, ax));
  const card = makeCard(seed);
  const vz = 0.45 + 1.1 * p;
  G.cards.push({
    seed, card, owner, color: owner ? owner.p.color : '#bbb',
    x: x0, z: Z0, h: 0.22, vx: ax * vz * 0.8, vz, vh: 0.15 + 0.25 * p, p,
    spin: vn.random() * 6, spinV: (8 + p * 14) * (vn.random() < 0.5 ? -1 : 1),
    flip: 0, flipV: 3 + vn.random() * 5, age: 0, hits: new Set(), knocks: 0,
  });
  if (owner) { owner.thrown++; G.lastHuman = G.time; }
  sound('throw', p);
}

function damageOf(k) { return Math.max(1, Math.round((1 + 3 * k.p) * k.card.rarity.mult)); }

const JOKES = [
  k => `${k.card.stats[0][0]} ${k.card.stats[0][1]} (irrelevant)`,
  k => `${k.card.price} card!`,
  k => `${k.card.rarity.name}!`,
  k => `the ${k.card.type.toLowerCase()} card!`,
];

function hitMonster(k, m) {
  const dmg = damageOf(k);
  m.hp -= dmg;
  m.flash = 0.15;
  m.push = 0.035 * (0.5 + k.p);
  const at = proj(m.x, m.z, 0.25);
  popup(at.x, at.y - 60 * at.s, `-${dmg}`, k.color, 1 + at.s * 0.3);
  if (vn.random() < 0.18) popup(at.x, at.y - 100 * at.s, JOKES[Math.floor(vn.random() * JOKES.length)](k), '#fff', 0.7);
  burst(at.x, at.y - 30 * at.s, k.color, 6);
  if (k.owner) { k.owner.dmg += dmg; vn.vibrate(k.owner.p.id, 25); }
  if (m.hp <= 0 && !m.dead) {
    m.dead = true;
    G.knocks++;
    if (k.owner) {
      k.owner.knocks++;
      k.knocks++;
      if (k.knocks > (G.skittles?.knocks ?? 3)) G.skittles = k;
      k.owner.last = `Your ${k.card.name} knocked over a ${m.name}!`;
    }
    feed(`${k.owner ? k.owner.p.name : 'CPU'}'s ${k.card.name} knocked over a ${m.name}`, k.color);
    sound('knock');
    burst(at.x, at.y - 30 * at.s, '#fff', 14);
  } else sound('hit');
}

function hitBoss(k) {
  const b = G.boss;
  const dmg = damageOf(k);
  const before = b.hp / b.max;
  b.hp -= dmg;
  b.flash = 0.12;
  const at = proj(b.x + (k.x - b.x) * 0.5, b.z, 0.5);
  popup(at.x, at.y, `-${dmg}`, k.color, 1.3);
  if (vn.random() < 0.15) popup(at.x, at.y - 40, JOKES[Math.floor(vn.random() * JOKES.length)](k), '#fff', 0.8);
  burst(at.x, at.y, k.color, 8);
  if (k.owner) { k.owner.dmg += dmg; vn.vibrate(k.owner.p.id, 35); k.owner.last = `Your ${k.card.name} hit the boss for ${dmg}!`; }
  const after = b.hp / b.max;
  for (const q of [0.75, 0.5, 0.25]) if (before > q && after <= q) { feed('The grading slab CRACKS!', '#ffd24a'); G.shake = 0.5; sound('crack'); }
  if (b.hp <= 0 && !b.dead) {
    b.dead = true;
    G.phase = 'won';
    G.last = k;
    G.endIn = 2.2;
    G.shake = 1;
    feed(`${k.owner ? k.owner.p.name : 'CPU'} landed the final card: ${k.card.name}!`, k.color);
    if (k.owner) k.owner.last = `YOUR ${k.card.name.toUpperCase()} FINISHED THE BOSS!`;
    for (let i = 0; i < 5; i++) burst(at.x + (vn.random() - 0.5) * 200, at.y + (vn.random() - 0.5) * 200, ['#ffd24a', '#fff', '#ff5fa2'][i % 3], 20);
    sound('win');
  } else sound('bosshit');
}

function feed(text, color = '#fff') {
  G.feed.unshift({ text, color, age: 0 });
  if (G.feed.length > 5) G.feed.length = 5;
}
function popup(x, y, text, color, scale = 1) { popups.push({ x, y, text, color, scale, age: 0 }); if (popups.length > 60) popups.shift(); }
function burst(x, y, color, n) {
  for (let i = 0; i < n; i++) {
    const a = Math.random() * Math.PI * 2, v = 80 + Math.random() * 260;
    sparks.push({ x, y, vx: Math.cos(a) * v, vy: Math.sin(a) * v - 100, color, age: 0, life: 0.4 + Math.random() * 0.5 });
  }
  if (sparks.length > 400) sparks.splice(0, sparks.length - 400);
}

// ---------- sound ----------
let lastSound = 0;
function sound(kind, p = 0.5) {
  if (!started || ended && kind !== 'win' && kind !== 'lose') return;
  const now = performance.now();
  if (kind !== 'win' && kind !== 'roar' && kind !== 'lose' && now - lastSound < 45) return;
  lastSound = now;
  if (kind === 'throw') vn.tone(700 + p * 600, 0.07, { type: 'triangle', gain: 0.035, slide: 1800 + p * 800 });
  else if (kind === 'hit') vn.tone(220, 0.08, { type: 'square', gain: 0.05, slide: 110 });
  else if (kind === 'knock') { vn.tone(420, 0.25, { type: 'sawtooth', gain: 0.06, slide: 70 }); }
  else if (kind === 'bosshit') vn.tone(110, 0.1, { type: 'square', gain: 0.06, slide: 60 });
  else if (kind === 'crack') { vn.tone(1400, 0.15, { type: 'sawtooth', gain: 0.05, slide: 300 }); vn.tone(90, 0.4, { type: 'square', gain: 0.06, slide: 40 }); }
  else if (kind === 'roar') { vn.tone(140, 0.9, { type: 'sawtooth', gain: 0.08, slide: 45 }); vn.tone(70, 1.1, { type: 'square', gain: 0.05, slide: 35 }); }
  else if (kind === 'chomp') vn.tone(160, 0.18, { type: 'square', gain: 0.06, slide: 50 });
  else if (kind === 'win') [523, 659, 784, 1047].forEach((f, i) => setTimeout(() => vn.tone(f, 0.25, { type: 'square', gain: 0.06 }), i * 140));
  else if (kind === 'lose') [392, 330, 262, 196].forEach((f, i) => setTimeout(() => vn.tone(f, 0.3, { type: 'triangle', gain: 0.07 }), i * 200));
}

// ---------- players ----------
vn.onJoin(p => {
  if (!humans.has(p.id)) humans.set(p.id, { p, dmg: 0, knocks: 0, thrown: 0, touch: [], lastState: '', last: '' });
  else humans.get(p.id).p = p;
  if (G && started) feed(`${p.name} grabbed a deck`, p.color);
});
vn.onLeave(p => humans.delete(p.id));

const lane = h => {
  const i = h.p.index ?? 0;
  return (((i * 0.618) % 1) * 1.4) - 0.7;
};

vn.onInput((p, input) => {
  const h = humans.get(p.id);
  if (!h || !G || G.phase === 'won' || G.phase === 'lost') return;
  if (input.type === 'custom') {
    const d = input.data;
    if (d && d.k === 'throw') {
      const x0 = (Math.max(0, Math.min(1, +d.x || 0.5)) * 2 - 1) * 0.8;
      throwCard(h, (+d.seed >>> 0) || Math.floor(vn.random() * 2 ** 31), x0, +d.ax || 0, +d.p || 0);
    }
  } else if (input.type === 'touch') {
    // the standalone mouse, or a touchpad-style controller: flick = drag and let go
    if (input.phase === 'start') h.touch = [];
    h.touch.push({ x: input.rawX ?? input.x, y: input.rawY ?? input.y, t: input.t || Date.now() });
    if (h.touch.length > 30) h.touch.shift();
    if (input.phase === 'end') {
      const last = h.touch[h.touch.length - 1];
      const first = h.touch.find(s => last.t - s.t < 140) || h.touch[0];
      const dt = Math.max(0.016, (last.t - first.t) / 1000);
      const vx = (last.x - first.x) * (input.aspect || 1) / dt, vy = (last.y - first.y) / dt;
      if (vy < -0.4) throwCard(h, Math.floor(vn.random() * 2 ** 31), (h.touch[0].x * 2 - 1) * 0.8, vx / -vy, (Math.hypot(vx, vy) - 0.6) / 3.2);
      h.touch = [];
    }
  }
});

// pad input (bots, keyboard): A/B/up throws, the stick aims
function pollPads() {
  for (const h of humans.values()) {
    const pr = vn.presses(h.p.id);
    if (!G || G.phase === 'won' || G.phase === 'lost') continue;
    if (pr.has('a') || pr.has('b') || pr.has('0') || pr.has('1') || pr.has('up')) {
      const pad = vn.pad(h.p.id) || { x: 0 };
      throwCard(h, Math.floor(vn.random() * 2 ** 31), lane(h), (pad.x || 0) * 0.9, 0.55 + vn.random() * 0.45);
    }
  }
}

// attract mode: nobody has joined, so ghost collectors do the chucking
function aiThrow() {
  const targets = G.monsters.filter(m => !m.dead && m.z > 0.1);
  let tx, tz;
  if (G.boss && !G.boss.dead && (vn.random() < 0.6 || !targets.length)) { tx = G.boss.x + (vn.random() - 0.5) * 0.3; tz = G.boss.z; }
  else if (targets.length) { const m = targets.reduce((a, b) => (a.z < b.z ? a : b)); tx = m.x; tz = m.z; }
  else return;
  const x0 = vn.random() * 1.4 - 0.7;
  // range: z at landing ≈ Z0 + vz * airtime; aim a bit long
  const p = Math.min(1, Math.max(0.2, (tz + 0.25) / 1.15 + (vn.random() - 0.3) * 0.2));
  throwCard(null, Math.floor(vn.random() * 2 ** 31), x0, (tx - x0) / (0.8 * (tz - Z0)) + (vn.random() - 0.5) * 0.25, p);
}

// ---------- simulation ----------
function step(dt) {
  if (!G) return;
  t += dt;
  const live = G.phase !== 'won' && G.phase !== 'lost';
  if (live) G.time += dt;
  G.shake = Math.max(0, G.shake - dt * 1.5);
  pollPads();

  // the ghost collectors throw when nobody's here, and fill in when the humans go quiet
  const quiet = G.time - G.lastHuman > 4;
  if (live && (humans.size === 0 || quiet)) {
    G.aiIn -= dt;
    if (G.aiIn <= 0) { aiThrow(); G.aiIn = humans.size ? 0.6 + vn.random() * 0.5 : 0.35 + vn.random() * 0.35; }
  }

  // phases
  if (G.phase === 'waves' && G.time > BOSS_AT) { G.phase = 'warn'; G.warnT = 2.5; sound('roar'); }
  if (G.phase === 'warn') { G.warnT -= dt; if (G.warnT <= 0) { G.phase = 'boss'; spawnBoss(); } }

  // spawning
  if (live) {
    G.spawnIn -= dt;
    const n = Math.max(1, humans.size);
    const alive = G.monsters.filter(m => !m.dead).length;
    if (G.spawnIn <= 0 && alive < 7 + n * 2) {
      if (G.phase === 'waves') {
        const pack = vn.random() < 0.25 ? 3 : 1;
        for (let i = 0; i < pack; i++) spawnMonster(1.0 + i * 0.05);
        G.spawnIn = (2.6 - Math.min(1.0, G.time / 60)) / (0.75 + 0.25 * n);
      } else if (G.boss && !G.boss.dead && G.boss.rise >= 1) {
        // the boss summons minions from its pile of unopened packs
        spawnMonster(G.boss.z - 0.04, G.boss.x + (vn.random() - 0.5) * 0.5, vn.random() < 0.5 ? 'imp' : null);
        G.spawnIn = 3.6 / (0.75 + 0.25 * n);
      } else G.spawnIn = 0.5;
    }
  }

  // monsters
  for (const m of G.monsters) {
    m.flash = Math.max(0, m.flash - dt);
    if (m.dead) { m.fall += dt * 2.2; continue; }
    if (m.push > 0) { const d = Math.min(m.push, dt * 0.4); m.z += d; m.push -= d; }
    if (live) m.z -= m.speed * dt;
    m.wob += dt;
    m.x += Math.sin(m.wob * 0.9) * 0.02 * dt;
    if (m.z < 0.0 && live) {
      m.dead = true; m.chomped = true;
      G.binder -= 4;
      G.shake = 0.4;
      feed(`A ${m.name} trampled your binder!`, '#ff6b6b');
      const at = proj(m.x, 0.05, 0.2);
      popup(at.x, at.y - 120, 'CHOMP! -4 binder', '#ff6b6b', 1.1);
      sound('chomp');
      if (G.binder <= 0) lose();
    }
  }
  G.monsters = G.monsters.filter(m => m.fall < 2.2 && !(m.chomped && m.fall > 0.6));

  // boss
  const b = G.boss;
  if (b) {
    b.rise = Math.min(1, b.rise + dt * 0.6);
    b.flash = Math.max(0, b.flash - dt);
    if (b.dead) b.fall = Math.min(1.5, b.fall + dt * 0.8);
    else b.x = Math.sin(G.time * 0.35) * 0.35;
  }

  // flying cards
  for (const k of G.cards) {
    const pz = k.z;
    k.age += dt;
    k.x += k.vx * dt;
    k.z += k.vz * dt;
    k.vh -= 0.7 * dt;
    k.h += k.vh * dt;
    k.spin += k.spinV * dt;
    k.flip += k.flipV * dt;
    {
      for (const m of G.monsters) {
        if (m.dead || k.hits.has(m)) continue;
        if (pz <= m.z + 0.03 && k.z >= m.z - 0.03 && Math.abs(k.x - m.x) < m.r * 1.1 && k.h < 0.4 * m.size + 0.05) {
          k.hits.add(m);
          hitMonster(k, m);
          if (!k.card.rarity.holo) { k.vz *= -0.15; k.vx *= 0.3; k.vh = Math.min(k.vh, 0.1); k.spent = true; }
          break;
        }
      }
      if (b && !b.dead && b.rise >= 1 && !k.spent && !k.hits.has(b) && pz <= b.z && k.z >= b.z - 0.04 && Math.abs(k.x - b.x) < 0.3) {
        k.hits.add(b);
        hitBoss(k);
        k.vz *= -0.1; k.vx *= 0.3; k.vh = Math.min(k.vh, 0); k.spent = true;
      }
    }
    if (k.h <= 0 || k.z > 1.5 || Math.abs(k.x) > 3) {
      k.done = true;
      if (k.h <= 0 && k.z < 1.3) {
        lying.push({ seed: k.seed, x: k.x, z: k.z, rot: k.spin, up: Math.cos(k.flip) >= 0, color: k.color });
        if (lying.length > 110) lying.shift();
      }
    }
  }
  G.cards = G.cards.filter(k => !k.done);

  // fx
  for (const p of popups) p.age += dt;
  while (popups.length && popups[0].age > 1.4) popups.shift();
  for (const s of sparks) { s.age += dt; s.x += s.vx * dt; s.y += s.vy * dt; s.vy += 500 * dt; }
  for (let i = sparks.length - 1; i >= 0; i--) if (sparks[i].age > sparks[i].life) sparks.splice(i, 1);
  for (const f of G.feed) f.age += dt;

  // the end
  if (live && G.time > TIME_LIMIT) lose(true);
  if (G.phase === 'won' || G.phase === 'lost') {
    G.endIn -= dt;
    if (G.endIn <= 0 && !G.reported) { G.reported = true; finish(); }
  }

  sendPhoneStates();
}

function lose(timeout = false) {
  if (G.phase === 'won' || G.phase === 'lost') return;
  G.phase = 'lost';
  G.timeout = timeout;
  G.endIn = 2;
  feed(timeout ? 'The Grand Collector bought out the whole shop.' : 'Your binder has been trampled flat.', '#ff6b6b');
  sound('lose');
}

function scores() {
  const ranked = [...humans.values()].sort((a, b) => b.dmg - a.dmg);
  // Party points: it's co-op, so beating the boss pays everyone who threw a card, and damage adds to it.
  const base = G.phase === 'won' ? 50 : 20;
  const points = h => (h.thrown ? base + Math.round(50 * h.dmg / Math.max(1, ranked[0].dmg)) : 10);
  return ranked.slice(0, 16)
    .map(h => ({ id: h.p.id, name: h.p.name, score: `${h.dmg} dmg · ${h.knocks} KO`, color: h.p.color, points: points(h) }));
}

// Moments a later show may call back to, with the card itself as the picture.
function highlights() {
  const photo = k => {
    const cv = document.createElement('canvas');
    cv.width = 540; cv.height = 740;
    const g = cv.getContext('2d');
    g.fillStyle = '#120a2a';
    g.fillRect(0, 0, 540, 740);
    g.translate(20, 20);
    drawCard(g, k.card, 500, 700, 0.6);
    return cv;
  };
  const k = G.last, s = G.skittles, b = G.boss;
  if (k?.owner) {
    const close = G.binder <= 20 ? `, with ${G.binder}% of the binder left` : '';
    vn.highlight(`${k.owner.p.name} knocked over the Grand Collector by throwing a “${k.card.name}” card at it${close}`, { players: [k.owner.p.id], emoji: '🃏', image: photo(k) });
  } else if (b && !b.dead && b.hp <= b.max * 0.1) {
    const names = [...humans.values()].map(h => h.p.name);
    const who = names.length > 2 ? `${names[0]}, ${names[1]} and ${names.length - 2} more` : names.join(' and ');
    vn.highlight(`The Grand Collector beat ${who} with ${Math.ceil(100 * b.hp / b.max)}% of its health left`, { players: [...humans.keys()], emoji: '😱' });
  }
  if (s) vn.highlight(`${s.owner.p.name} threw one “${s.card.name}” card and knocked over ${s.knocks} monsters with it`, { players: [s.owner.p.id], emoji: '🎳', image: photo(s) });
}

function finish() {
  if (humans.size === 0 || !started) {
    // attract mode: nobody to crown, just deal a new game
    setTimeout(() => { if (!ended) newGame(); }, 1500);
    return;
  }
  ended = true;
  const best = [...humans.values()].sort((a, b) => b.dmg - a.dmg)[0];
  const thrown = [...humans.values()].reduce((s, h) => s + h.thrown, 0);
  highlights();
  if (G.phase === 'won') {
    vn.end({ winner: 'Everyone!', message: `The Grand Collector is knocked over. MVP: ${best.p.name}. ${thrown} cards thrown, 0 stats used.`.slice(0, 120), scores: scores() });
  } else {
    vn.end({ winner: 'The Grand Collector', message: (G.timeout ? 'Out of time. The cards were worth $0.03 anyway.' : 'Your binder got trampled. The cards were worth $0.03 anyway.'), scores: scores() });
  }
}

vn.onStart(() => { started = true; newGame(); });
vn.onEnd(() => { ended = true; });

let stateTimer = 0;
function sendPhoneStates() {
  stateTimer -= 1;
  if (stateTimer > 0) return;
  stateTimer = 20;
  const boss = G.boss ? Math.max(0, G.boss.hp / G.boss.max) : null;
  const status = G.phase === 'won' ? 'won' : G.phase === 'lost' ? 'lost' : G.phase === 'boss' || G.phase === 'warn' ? 'boss' : 'waves';
  for (const h of humans.values()) {
    const s = { dmg: h.dmg, knocks: h.knocks, thrown: h.thrown, boss: boss == null ? null : Math.round(boss * 100), status, binder: Math.max(0, G.binder), last: h.last };
    const key = JSON.stringify(s);
    if (key !== h.lastState) { h.lastState = key; vn.phoneState(h.p.id, s); }
  }
}

// ---------- drawing ----------
function drawBackground() {
  const W = c.width, H = c.height, hz = horizon();
  const sky = ctx.createLinearGradient(0, 0, 0, hz);
  sky.addColorStop(0, '#120a2a');
  sky.addColorStop(1, '#3a1f5e');
  ctx.fillStyle = sky;
  ctx.fillRect(0, 0, W, hz + 2);
  // shop shelves of card boxes along the horizon
  for (let i = 0; i < 26; i++) {
    const bw = W / 26;
    const bh = hz * (0.18 + ((i * 7919) % 13) / 60);
    ctx.fillStyle = `hsl(${(i * 47) % 360} 45% ${22 + (i % 3) * 5}%)`;
    ctx.fillRect(i * bw + 2, hz - bh, bw - 4, bh);
    ctx.fillStyle = 'rgba(255,255,255,0.08)';
    ctx.fillRect(i * bw + 6, hz - bh + 6, bw - 12, 6);
  }
  // twinkles
  for (let i = 0; i < 40; i++) {
    const x = (i * 337.7) % W, y = ((i * 191.3) % (hz * 0.55));
    ctx.fillStyle = `rgba(255,255,220,${0.25 + 0.25 * Math.sin(t * 2 + i)})`;
    ctx.fillRect(x, y, 2, 2);
  }
  // the playmat
  const near = proj(0, -0.4), far = proj(0, 1.15);
  const nl = proj(-1.15, -0.4).x, nr = proj(1.15, -0.4).x, fl = proj(-1.15, 1.15).x, fr = proj(1.15, 1.15).x;
  ctx.fillStyle = '#1c3b2e';
  ctx.fillRect(0, hz, W, H - hz);
  const mat = ctx.createLinearGradient(0, far.y, 0, H);
  mat.addColorStop(0, '#24624a');
  mat.addColorStop(1, '#2f8a62');
  ctx.beginPath();
  ctx.moveTo(fl, far.y); ctx.lineTo(fr, far.y); ctx.lineTo(nr, near.y); ctx.lineTo(nl, near.y); ctx.closePath();
  ctx.fillStyle = mat;
  ctx.fill();
  ctx.strokeStyle = 'rgba(255,255,255,0.18)';
  ctx.lineWidth = 2;
  // zone lines
  for (let z = 0; z <= 1.0001; z += 0.25) {
    const a = proj(-1.0, z), bb = proj(1.0, z);
    ctx.beginPath(); ctx.moveTo(a.x, a.y); ctx.lineTo(bb.x, bb.y); ctx.stroke();
  }
  for (const x of [-1, -0.33, 0.33, 1]) {
    const a = proj(x, 0), bb = proj(x, 1);
    ctx.beginPath(); ctx.moveTo(a.x, a.y); ctx.lineTo(bb.x, bb.y); ctx.stroke();
  }
  // zone labels, printed on the mat
  ctx.fillStyle = 'rgba(255,255,255,0.13)';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  const labels = [['GRAVEYARD', -0.66, 0.62], ['MONSTER ZONE', 0, 0.62], ['MANA POOL', 0.66, 0.62], ['DO NOT', -0.66, 0.37], ['USE', 0, 0.37], ['ZONES', 0.66, 0.37]];
  for (const [txt, x, z] of labels) {
    const p = proj(x, z);
    ctx.font = `900 ${Math.round(44 * p.s)}px system-ui, sans-serif`;
    ctx.save(); ctx.translate(p.x, p.y); ctx.scale(1, 0.55); ctx.fillText(txt, 0, 0); ctx.restore();
  }
  // the binder line (what the monsters are after)
  const l0 = proj(-1, 0.0), l1 = proj(1, 0.0);
  ctx.strokeStyle = `rgba(255,90,90,${0.35 + 0.2 * Math.sin(t * 4)})`;
  ctx.setLineDash([18, 12]);
  ctx.lineWidth = 4;
  ctx.beginPath(); ctx.moveTo(l0.x, l0.y); ctx.lineTo(l1.x, l1.y); ctx.stroke();
  ctx.setLineDash([]);
}

function drawLying() {
  for (const k of lying) {
    const p = proj(k.x, k.z);
    const w = 95 * p.s, h = w * 1.4;
    ctx.save();
    ctx.translate(p.x, p.y);
    ctx.scale(1, 0.45);
    ctx.rotate(k.rot);
    ctx.globalAlpha = 0.9;
    ctx.drawImage(k.up ? face(k.seed) : back(), -w / 2, -h / 2, w, h);
    ctx.restore();
  }
}

function shadow(x, y, w) {
  ctx.fillStyle = 'rgba(0,0,0,0.28)';
  ctx.beginPath(); ctx.ellipse(x, y, w, w * 0.28, 0, 0, Math.PI * 2); ctx.fill();
}

function eyes(x, y, r, gap, angry = false) {
  for (const d of [-1, 1]) {
    ctx.fillStyle = '#fff';
    ctx.beginPath(); ctx.arc(x + d * gap, y, r, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = '#111';
    ctx.beginPath(); ctx.arc(x + d * gap + r * 0.2, y + r * 0.15, r * 0.5, 0, Math.PI * 2); ctx.fill();
    if (angry) {
      ctx.strokeStyle = '#111'; ctx.lineWidth = r * 0.4;
      ctx.beginPath(); ctx.moveTo(x + d * gap - d * r * 1.1, y - r * 1.4); ctx.lineTo(x + d * gap + d * r * 0.9, y - r * 0.7); ctx.stroke();
    }
  }
}

function drawMonster(m) {
  const p = proj(m.x, m.z);
  const S = 165 * p.s * m.size;
  if (S < 2) return;
  const bob = m.dead ? 0 : Math.abs(Math.sin(m.wob * 7)) * S * 0.08;
  const alpha = m.fall > 1.4 ? Math.max(0, 1 - (m.fall - 1.4) / 0.8) : 1;
  shadow(p.x, p.y, S * 0.45);
  ctx.save();
  ctx.globalAlpha = alpha;
  ctx.translate(p.x, p.y - bob);
  ctx.rotate(Math.min(1, m.fall) * m.fallDir * Math.PI / 2 * (m.chomped ? 0 : 1));
  if (m.chomped) ctx.scale(1 + m.fall, 1 - Math.min(0.9, m.fall));
  const white = m.flash > 0;
  const col = (h, s, l) => white ? '#fff' : `hsl(${h} ${s}% ${l}%)`;
  const k = m.kind;
  if (k === 'slime') {
    ctx.fillStyle = col(m.hue, 70, 55);
    ctx.beginPath(); ctx.ellipse(0, -S * 0.35, S * 0.45, S * 0.38, 0, Math.PI, 0); ctx.lineTo(S * 0.45, 0); ctx.lineTo(-S * 0.45, 0); ctx.fill();
    const g = ctx.createLinearGradient(-S * 0.4, -S * 0.7, S * 0.4, 0);
    g.addColorStop(0, 'rgba(255,255,255,0.0)'); g.addColorStop(0.5, 'rgba(255,255,255,0.45)'); g.addColorStop(1, 'rgba(255,255,255,0)');
    ctx.fillStyle = g; ctx.fill();
    eyes(0, -S * 0.42, S * 0.08, S * 0.14);
  } else if (k === 'goblin') {
    ctx.fillStyle = col(100, 45, 40);
    ctx.beginPath(); ctx.ellipse(0, -S * 0.3, S * 0.28, S * 0.3, 0, 0, Math.PI * 2); ctx.fill();
    ctx.beginPath(); ctx.ellipse(0, -S * 0.75, S * 0.24, S * 0.2, 0, 0, Math.PI * 2); ctx.fill();
    for (const d of [-1, 1]) { ctx.beginPath(); ctx.moveTo(d * S * 0.18, -S * 0.8); ctx.lineTo(d * S * 0.5, -S * 0.95); ctx.lineTo(d * S * 0.2, -S * 0.68); ctx.fill(); }
    eyes(0, -S * 0.78, S * 0.06, S * 0.1, true);
    // clutching a card of its own
    ctx.fillStyle = white ? '#fff' : '#f4e7c5'; ctx.fillRect(S * 0.2, -S * 0.55, S * 0.22, S * 0.3);
    ctx.strokeStyle = '#333'; ctx.lineWidth = Math.max(1, S * 0.02); ctx.strokeRect(S * 0.2, -S * 0.55, S * 0.22, S * 0.3);
  } else if (k === 'mimic') {
    const g = ctx.createLinearGradient(-S * 0.35, -S, S * 0.35, 0);
    g.addColorStop(0, white ? '#fff' : `hsl(${m.hue} 80% 65%)`); g.addColorStop(0.5, white ? '#fff' : `hsl(${m.hue + 80} 80% 75%)`); g.addColorStop(1, white ? '#fff' : `hsl(${m.hue + 160} 80% 55%)`);
    ctx.fillStyle = g;
    ctx.fillRect(-S * 0.32, -S * 1.05, S * 0.64, S * 1.0);
    ctx.fillStyle = 'rgba(0,0,0,0.25)';
    for (let i = 0; i < 8; i++) { ctx.fillRect(-S * 0.32 + i * S * 0.08, -S * 1.08, S * 0.04, S * 0.05); }
    ctx.fillStyle = '#300';
    const open = 0.08 + 0.06 * Math.sin(m.wob * 8);
    ctx.fillRect(-S * 0.28, -S * 0.45, S * 0.56, S * open * 2);
    ctx.fillStyle = '#fff';
    for (let i = 0; i < 6; i++) { const x = -S * 0.26 + i * S * 0.1; ctx.beginPath(); ctx.moveTo(x, -S * 0.45); ctx.lineTo(x + S * 0.05, -S * 0.45 + S * 0.08); ctx.lineTo(x + S * 0.1, -S * 0.45); ctx.fill(); }
    ctx.fillStyle = '#111'; ctx.font = `900 ${Math.max(6, S * 0.12)}px system-ui`; ctx.textAlign = 'center'; ctx.fillText('BOOSTER', 0, -S * 0.68);
    eyes(0, -S * 0.86, S * 0.06, S * 0.12, true);
  } else if (k === 'ghoul') {
    const fl = Math.sin(m.wob * 3) * S * 0.08;
    ctx.translate(0, -S * 0.25 + fl);
    ctx.fillStyle = white ? '#fff' : 'rgba(190,210,255,0.85)';
    ctx.beginPath(); ctx.moveTo(-S * 0.3, 0); ctx.lineTo(-S * 0.3, -S * 0.7); ctx.quadraticCurveTo(0, -S * 1.05, S * 0.3, -S * 0.7); ctx.lineTo(S * 0.3, 0);
    for (let i = 0; i < 4; i++) ctx.lineTo(S * 0.3 - (i + 0.5) * S * 0.15, (i % 2 ? 0 : S * 0.1));
    ctx.closePath(); ctx.fill();
    // binder rings
    ctx.strokeStyle = '#555'; ctx.lineWidth = Math.max(1, S * 0.03);
    for (let i = 0; i < 3; i++) { ctx.beginPath(); ctx.arc(-S * 0.3, -S * 0.2 - i * S * 0.18, S * 0.05, 0, Math.PI * 2); ctx.stroke(); }
    ctx.fillStyle = '#223';
    ctx.beginPath(); ctx.ellipse(-S * 0.1, -S * 0.6, S * 0.06, S * 0.09, 0, 0, Math.PI * 2); ctx.ellipse(S * 0.1, -S * 0.6, S * 0.06, S * 0.09, 0, 0, Math.PI * 2); ctx.fill();
    ctx.beginPath(); ctx.ellipse(0, -S * 0.38, S * 0.07, S * 0.05, 0, 0, Math.PI * 2); ctx.fill();
  } else if (k === 'golem') {
    for (let i = 0; i < 5; i++) {
      const w = S * (0.6 - Math.abs(i - 2) * 0.06);
      ctx.fillStyle = white ? '#fff' : `hsla(${m.hue + i * 20} 30% ${55 + i * 4}% / 0.9)`;
      ctx.fillRect(-w / 2 + Math.sin(i + m.wob) * S * 0.02, -S * (0.2 + i * 0.19), w, S * 0.18);
      ctx.strokeStyle = 'rgba(255,255,255,0.5)'; ctx.lineWidth = Math.max(1, S * 0.015);
      ctx.strokeRect(-w / 2, -S * (0.2 + i * 0.19), w, S * 0.18);
    }
    ctx.fillStyle = col(m.hue, 30, 50);
    ctx.fillRect(-S * 0.42, -S * 0.75, S * 0.12, S * 0.4); ctx.fillRect(S * 0.3, -S * 0.75, S * 0.12, S * 0.4);
    ctx.fillRect(-S * 0.25, -S * 0.2, S * 0.15, S * 0.2); ctx.fillRect(S * 0.1, -S * 0.2, S * 0.15, S * 0.2);
    eyes(0, -S * 0.86, S * 0.06, S * 0.12, true);
  } else if (k === 'imp') {
    ctx.fillStyle = col(0, 75, 50);
    ctx.beginPath(); ctx.arc(0, -S * 0.4, S * 0.32, 0, Math.PI * 2); ctx.fill();
    for (const d of [-1, 1]) { ctx.beginPath(); ctx.moveTo(d * S * 0.15, -S * 0.65); ctx.lineTo(d * S * 0.3, -S * 0.95); ctx.lineTo(d * S * 0.3, -S * 0.6); ctx.fill(); }
    ctx.fillRect(-S * 0.18, -S * 0.12, S * 0.08, S * 0.12); ctx.fillRect(S * 0.1, -S * 0.12, S * 0.08, S * 0.12);
    eyes(0, -S * 0.48, S * 0.07, S * 0.12, true);
    ctx.fillStyle = white ? '#fff' : '#ffeb3b';
    ctx.fillRect(-S * 0.25, -S * 0.32, S * 0.5, S * 0.16);
    ctx.fillStyle = '#c00'; ctx.font = `900 ${Math.max(6, S * 0.13)}px system-ui`; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    ctx.fillText('$4.99', 0, -S * 0.235);
  }
  ctx.restore();
  // a tiny health bar once hurt
  if (!m.dead && m.hp < m.max) {
    const w = S * 0.6;
    ctx.fillStyle = 'rgba(0,0,0,0.5)'; ctx.fillRect(p.x - w / 2, p.y - S * 1.2 - bob, w, Math.max(3, S * 0.05));
    ctx.fillStyle = '#ff5a5a'; ctx.fillRect(p.x - w / 2, p.y - S * 1.2 - bob, w * m.hp / m.max, Math.max(3, S * 0.05));
  }
}

function drawBoss() {
  const b = G.boss;
  if (!b) return;
  const p = proj(b.x, b.z);
  const S = 900 * p.s;
  const rise = 1 - Math.pow(1 - b.rise, 3);
  ctx.save();
  ctx.beginPath(); ctx.rect(0, 0, c.width, p.y + 4); ctx.clip();     // rises up out of the mat
  ctx.translate(p.x, p.y + (1 - rise) * S * 1.1);
  shadow(0, 0, S * 0.5);
  ctx.rotate(Math.min(1, b.fall) * Math.PI / 2 * 0.9);
  ctx.globalAlpha = b.fall > 1 ? Math.max(0, 1 - (b.fall - 1) * 2) : 1;
  const white = b.flash > 0;
  const breathe = Math.sin(t * 2) * S * 0.015;
  // body
  ctx.fillStyle = white ? '#fff' : '#6b2fa0';
  ctx.beginPath(); ctx.ellipse(0, -S * 0.45 + breathe, S * 0.36, S * 0.45, 0, 0, Math.PI * 2); ctx.fill();
  ctx.fillStyle = white ? '#fff' : '#8e4fc8';
  ctx.beginPath(); ctx.ellipse(0, -S * 0.35, S * 0.22, S * 0.28, 0, 0, Math.PI * 2); ctx.fill();
  // horns
  ctx.fillStyle = white ? '#fff' : '#f2d6a0';
  for (const d of [-1, 1]) { ctx.beginPath(); ctx.moveTo(d * S * 0.15, -S * 0.82); ctx.quadraticCurveTo(d * S * 0.45, -S * 1.05, d * S * 0.38, -S * 1.2); ctx.quadraticCurveTo(d * S * 0.3, -S * 0.95, d * S * 0.26, -S * 0.78); ctx.fill(); }
  // arms holding a magnifying glass
  ctx.strokeStyle = white ? '#fff' : '#6b2fa0'; ctx.lineWidth = S * 0.07; ctx.lineCap = 'round';
  ctx.beginPath(); ctx.moveTo(S * 0.3, -S * 0.5); ctx.lineTo(S * 0.5, -S * 0.62 + Math.sin(t * 1.5) * S * 0.04); ctx.stroke();
  ctx.beginPath(); ctx.moveTo(-S * 0.3, -S * 0.5); ctx.lineTo(-S * 0.48, -S * 0.3); ctx.stroke();
  ctx.strokeStyle = '#c9a227'; ctx.lineWidth = S * 0.02;
  ctx.beginPath(); ctx.arc(S * 0.56, -S * 0.72 + Math.sin(t * 1.5) * S * 0.04, S * 0.09, 0, Math.PI * 2); ctx.stroke();
  ctx.fillStyle = 'rgba(200,240,255,0.35)'; ctx.fill();
  // face: monocle, judgemental eyes, fangs
  eyes(0, -S * 0.62, S * 0.06, S * 0.11, true);
  ctx.strokeStyle = '#c9a227'; ctx.lineWidth = S * 0.012;
  ctx.beginPath(); ctx.arc(S * 0.11, -S * 0.62, S * 0.085, 0, Math.PI * 2); ctx.stroke();
  ctx.beginPath(); ctx.moveTo(S * 0.19, -S * 0.6); ctx.quadraticCurveTo(S * 0.24, -S * 0.45, S * 0.2, -S * 0.35); ctx.stroke();
  ctx.fillStyle = '#2a0a3a';
  ctx.beginPath(); ctx.ellipse(0, -S * 0.42, S * 0.15, S * 0.06 + Math.abs(Math.sin(t * 3)) * S * 0.03, 0, 0, Math.PI * 2); ctx.fill();
  ctx.fillStyle = '#fff';
  for (const d of [-1, 1]) { ctx.beginPath(); ctx.moveTo(d * S * 0.1, -S * 0.46); ctx.lineTo(d * S * 0.07, -S * 0.38); ctx.lineTo(d * S * 0.04, -S * 0.46); ctx.fill(); }
  // crown
  ctx.fillStyle = '#ffd24a';
  ctx.beginPath(); ctx.moveTo(-S * 0.14, -S * 0.86); for (let i = 0; i <= 4; i++) { ctx.lineTo(-S * 0.14 + i * S * 0.07, -S * (i % 2 ? 0.92 : 1.0)); } ctx.lineTo(S * 0.14, -S * 0.86); ctx.fill();
  // the grading slab it lives in
  if (!b.dead || b.fall < 0.3) {
    const frac = Math.max(0, b.hp / b.max);
    ctx.fillStyle = 'rgba(200,230,255,0.12)';
    ctx.fillRect(-S * 0.62, -S * 1.32, S * 1.24, S * 1.34);
    ctx.strokeStyle = 'rgba(220,240,255,0.7)'; ctx.lineWidth = S * 0.012;
    ctx.strokeRect(-S * 0.62, -S * 1.32, S * 1.24, S * 1.34);
    ctx.fillStyle = '#d33'; ctx.fillRect(-S * 0.62, -S * 1.32, S * 1.24, S * 0.1);
    ctx.fillStyle = '#fff'; ctx.font = `900 ${S * 0.055}px system-ui`; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    ctx.fillText(`GEM MINT ${Math.max(1, Math.ceil(frac * 10))}`, 0, -S * 1.27);
    // cracks
    ctx.strokeStyle = 'rgba(255,255,255,0.85)'; ctx.lineWidth = S * 0.006;
    const cracks = frac <= 0.25 ? 3 : frac <= 0.5 ? 2 : frac <= 0.75 ? 1 : 0;
    const CR = [[[-0.62, -0.9], [-0.4, -0.8], [-0.45, -0.6], [-0.25, -0.5]], [[0.62, -1.1], [0.42, -1.0], [0.5, -0.75], [0.3, -0.62], [0.36, -0.4]], [[-0.2, -1.22], [-0.05, -1.05], [0.15, -1.1], [0.05, -0.9], [0.62, -0.2]]];
    for (let i = 0; i < cracks; i++) { ctx.beginPath(); CR[i].forEach(([x, y], j) => (j ? ctx.lineTo(x * S, y * S) : ctx.moveTo(x * S, y * S))); ctx.stroke(); }
  }
  ctx.restore();
}

function drawCardsInFlight() {
  for (const k of [...G.cards].sort((a, b) => b.z - a.z)) {
    const p = proj(k.x, k.z, k.h);
    const g = proj(k.x, k.z, 0);
    const w = 110 * p.s, h = w * 1.4;
    shadow(g.x, g.y, w * 0.35);
    // a short trail in the thrower's colour
    ctx.strokeStyle = k.color; ctx.globalAlpha = 0.4; ctx.lineWidth = Math.max(2, w * 0.08);
    const pb = proj(k.x - k.vx * 0.06, k.z - k.vz * 0.06, k.h - k.vh * 0.06);
    ctx.beginPath(); ctx.moveTo(pb.x, pb.y); ctx.lineTo(p.x, p.y); ctx.stroke();
    ctx.globalAlpha = 1;
    const fc = Math.cos(k.flip);
    ctx.save();
    ctx.translate(p.x, p.y);
    ctx.rotate(k.spin);
    ctx.scale(Math.max(0.08, Math.abs(fc)), 1);
    ctx.drawImage(fc >= 0 ? face(k.seed) : back(), -w / 2, -h / 2, w, h);
    ctx.restore();
    if (k.owner && k.age < 0.5) {
      ctx.fillStyle = k.color; ctx.font = `800 ${Math.round(20 * Math.max(0.7, p.s))}px system-ui`; ctx.textAlign = 'center'; ctx.textBaseline = 'bottom';
      ctx.fillText(k.owner.p.name, p.x, p.y - h / 2 - 4);
    }
  }
}

function outlined(text, x, y, fill, stroke = 'rgba(0,0,0,0.8)', lw = 5) {
  ctx.lineJoin = 'round';
  ctx.strokeStyle = stroke; ctx.lineWidth = lw; ctx.strokeText(text, x, y);
  ctx.fillStyle = fill; ctx.fillText(text, x, y);
}

function drawHud() {
  const W = c.width, k = Math.min(W / 1920, c.height / 1080);
  // top-centre: the boss bar, or the countdown to it
  ctx.textAlign = 'center'; ctx.textBaseline = 'top';
  if (G.boss) {
    const bw = Math.min(W * 0.42, 820), bx = W / 2 - bw / 2, by = 22 * k;
    ctx.font = `900 ${Math.round(28 * k)}px system-ui, sans-serif`;
    outlined('THE GRAND COLLECTOR  ·  Lv ∞  ·  Gem Mint Boss', W / 2, by, '#ffd24a');
    const y2 = by + 38 * k;
    ctx.fillStyle = 'rgba(0,0,0,0.6)'; ctx.fillRect(bx - 4, y2 - 4, bw + 8, 30 * k + 8);
    const frac = Math.max(0, G.boss.hp / G.boss.max) * G.boss.rise;
    const g = ctx.createLinearGradient(bx, 0, bx + bw, 0);
    g.addColorStop(0, '#ff3c6e'); g.addColorStop(1, '#ffb13c');
    ctx.fillStyle = g; ctx.fillRect(bx, y2, bw * frac, 30 * k);
    ctx.font = `800 ${Math.round(20 * k)}px system-ui`;
    outlined(`${Math.max(0, Math.ceil(G.boss.hp))} HP`, W / 2, y2 + 4 * k, '#fff', 'rgba(0,0,0,0.6)', 4);
  } else {
    ctx.font = `900 ${Math.round(30 * k)}px system-ui, sans-serif`;
    if (G.phase === 'warn') {
      const pulse = 1 + 0.08 * Math.sin(t * 14);
      ctx.save(); ctx.translate(W / 2, 30 * k); ctx.scale(pulse, pulse);
      ctx.font = `900 ${Math.round(52 * k)}px system-ui, sans-serif`;
      outlined('⚠ A WILD BOSS APPEARS ⚠', 0, 0, '#ffd24a', '#400', 8);
      ctx.restore();
    } else {
      const left = Math.max(0, Math.ceil(BOSS_AT - G.time));
      outlined(`WAVE OF MONSTERS · boss in ${left}s`, W / 2, 24 * k, '#fff');
      ctx.font = `700 ${Math.round(20 * k)}px system-ui, sans-serif`;
      outlined(humans.size ? 'Flick cards from your phone! Stats are decorative.' : 'Join on your phone and flick cards at the monsters', W / 2, 64 * k, '#cfe', 'rgba(0,0,0,0.7)', 4);
    }
  }

  // top-left: the binder, the players, the feed
  let y = 20 * k;
  const x = 22 * k;
  ctx.textAlign = 'left';
  ctx.font = `900 ${Math.round(24 * k)}px system-ui, sans-serif`;
  outlined('📒 Your Binder', x, y, '#fff');
  y += 32 * k;
  const bw = 260 * k;
  ctx.fillStyle = 'rgba(0,0,0,0.55)'; ctx.fillRect(x - 3, y - 3, bw + 6, 20 * k + 6);
  const bf = Math.max(0, G.binder) / BINDER_MAX;
  ctx.fillStyle = bf > 0.5 ? '#5be37a' : bf > 0.25 ? '#ffc93c' : '#ff4d4d';
  ctx.fillRect(x, y, bw * bf, 20 * k);
  y += 32 * k;
  const list = [...humans.values()].sort((a, b) => b.dmg - a.dmg);
  ctx.font = `800 ${Math.round(20 * k)}px system-ui, sans-serif`;
  for (const h of list.slice(0, 8)) {
    ctx.fillStyle = h.p.color;
    ctx.beginPath(); ctx.arc(x + 8 * k, y + 11 * k, 8 * k, 0, Math.PI * 2); ctx.fill();
    outlined(`${h.p.name}  ${h.dmg} dmg · ${h.knocks} KO`, x + 24 * k, y, '#fff', 'rgba(0,0,0,0.7)', 4);
    y += 27 * k;
  }
  if (list.length > 8) { outlined(`+${list.length - 8} more chuckers`, x + 24 * k, y, '#ccc', 'rgba(0,0,0,0.7)', 4); y += 27 * k; }
  if (!list.length || G.time - G.lastHuman > 4) { outlined(list.length ? 'Ghost collectors fill in while you rest' : 'Demo: the ghost collectors are throwing', x, y, '#bbb', 'rgba(0,0,0,0.7)', 4); y += 27 * k; }
  y += 8 * k;
  ctx.font = `600 ${Math.round(17 * k)}px system-ui, sans-serif`;
  for (const f of G.feed) {
    if (f.age > 7) continue;
    ctx.globalAlpha = Math.min(1, (7 - f.age) / 1.5);
    outlined(f.text.length > 60 ? f.text.slice(0, 58) + '…' : f.text, x, y, f.color, 'rgba(0,0,0,0.75)', 4);
    y += 23 * k;
  }
  ctx.globalAlpha = 1;

  // timeout clock at the top-right of the boss bar, small
  if (G.phase === 'boss') {
    const left = Math.max(0, Math.ceil(TIME_LIMIT - G.time));
    if (left < 40) {
      ctx.textAlign = 'center'; ctx.font = `900 ${Math.round(24 * k)}px system-ui`;
      outlined(`The Collector buys out the shop in ${left}s!`, W / 2, 110 * k, left < 10 ? '#ff6b6b' : '#fff');
    }
  }
}

function drawFx() {
  for (const s of sparks) {
    ctx.globalAlpha = Math.max(0, 1 - s.age / s.life);
    ctx.fillStyle = s.color;
    ctx.fillRect(s.x - 3, s.y - 3, 6, 6);
  }
  ctx.globalAlpha = 1;
  ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
  const k = Math.min(c.width / 1920, c.height / 1080);
  for (const p of popups) {
    ctx.globalAlpha = Math.max(0, 1 - p.age / 1.4);
    ctx.font = `900 ${Math.round(30 * k * p.scale)}px system-ui, sans-serif`;
    outlined(p.text, p.x, p.y - p.age * 70, p.color, 'rgba(0,0,0,0.85)', 5);
  }
  ctx.globalAlpha = 1;
}

function draw() {
  ctx.setTransform(c.dpr, 0, 0, c.dpr, 0, 0);
  ctx.imageSmoothingEnabled = true;
  if (G.shake > 0) ctx.translate((Math.random() - 0.5) * 18 * G.shake, (Math.random() - 0.5) * 18 * G.shake);
  drawBackground();
  drawLying();
  // painter's order: far things first
  const things = G.monsters.map(m => ({ z: m.z, f: () => drawMonster(m) }));
  if (G.boss) things.push({ z: G.boss.z + 0.01, f: drawBoss });
  things.sort((a, b) => b.z - a.z);
  for (const th of things) th.f();
  drawCardsInFlight();
  drawFx();
  ctx.setTransform(c.dpr, 0, 0, c.dpr, 0, 0);
  drawHud();
}

newGame();
vn.loop(dt => { step(dt); draw(); });
vn.ready();
