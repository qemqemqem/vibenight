// The world: a suburban lawn floating in space, fought over by two teams.
// The Intergalactic Sexy Patrol glitters it pink with bubble blasters; the Homeowners mow it
// into perfect stripes with leaf blowers that (for legal reasons) fire HOA citations.
// Three hits trap you: Homeowners float off in a bubble, Patrol members get red-taped and cited.
// A teammate's touch frees you, or you wiggle out. Whoever owns more lawn at the end wins.
//
// Pure simulation: no drawing, no sound. It reports what happened in G.events / G.feed.

export const W = 1920, H = 1080;
export const CELL = 30, COLS = W / CELL, ROWS = H / CELL;   // 64 × 36
export const OFF = 255;                                       // a cell that isn't lawn
export const LAWN = { cx: 960, cy: 574, rx: 852, ry: 400 };   // a squircle (|x|⁴ + |y|⁴ = 1)
export const PATROL = 0, HOME = 1;
export const TAU = Math.PI * 2;

export const TEAMS = [
  { name: 'The Intergalactic Sexy Patrol', short: 'SEXY PATROL', color: '#ff4fd2', deep: '#a3168f', light: '#ffc6f1',
    meter: 'FABULOUSNESS', verb: 'bubbled', a: 'BUBBLE BLASTER', b: 'DISCO DASH' },
  { name: 'The Homeowners', short: 'HOMEOWNERS', color: '#6be24f', deep: '#25801f', light: '#dbffc9',
    meter: 'PROPERTY VALUES', verb: 'cited', a: 'CITATION', b: 'LEAF BLOWER' },
];

export const BASES = [{ x: 122, y: 574 }, { x: 1798, y: 574 }];
export const OBST = [
  { x: 960, y: 574, r: 62, kind: 'birdbath' },
  { x: 604, y: 372, r: 40, kind: 'poodle' },
  { x: 1316, y: 776, r: 40, kind: 'poodle' },
  { x: 604, y: 776, r: 38, kind: 'flamingos' },
  { x: 1316, y: 372, r: 38, kind: 'flamingos' },
  { x: BASES[0].x, y: BASES[0].y, r: 84, kind: 'ship' },
  { x: BASES[1].x, y: BASES[1].y, r: 84, kind: 'house' },
];

export const SPEED = 270;
export const DASH_SPEED = 900, DASH_TIME = 0.26, DASH_CD = 1.7;
export const BLOW_TIME = 0.8, BLOW_CD = 3, BLOW_RANGE = 300, BLOW_ARC = 0.55;
export const TRAP_TIME = 3.6, FIZZ_MAX = 3, INV_TIME = 1.3;
const FEET_PAINT = 30, SPLASH = [46, 38];   // glitter gets everywhere

const QUIPS_HOME = ['MY LAWN!', "I'm calling the HOA!", 'Is this… fun?', 'Whee?!', 'Not the azaleas!', 'I pay taxes!',
  'Honey, get the hose!', 'This is NOT to code!', 'I feel… weightless', 'My begonias!'];
const QUIPS_PATROL = ['Worth it.', 'Still fabulous.', 'Ugh, paperwork!', 'I object, darling!', "Can't fine THIS!",
  'Bureaucracy?! In SPACE?!', 'Tell my hair I love it', 'Red tape? Chic.'];
export const VIOLATIONS = ['EXCESSIVE SPARKLE', 'UNPERMITTED SPACESHIP', 'HAIR EXCEEDS 9 FT', 'SPANDEX AFTER 9PM',
  'UNAPPROVED AURA', 'LOITERING IN ORBIT', 'TOO MUCH SASS', 'NON-BEIGE OUTFIT', 'ILLEGAL GROOVE', 'GLITTER ON SIDEWALK',
  'UNLICENSED SMOLDER', 'CAPE TOO LONG'];

export const lawnF = (x, y, pad = 0) => {
  const dx = Math.abs(x - LAWN.cx) / (LAWN.rx - pad), dy = Math.abs(y - LAWN.cy) / (LAWN.ry - pad);
  return dx * dx * dx * dx + dy * dy * dy * dy;
};
export const inLawn = (x, y, pad = 0) => lawnF(x, y, pad) <= 1;
export const angDiff = (a, b) => { let d = a - b; while (d > Math.PI) d -= TAU; while (d < -Math.PI) d += TAU; return d; };
export const points = f => Math.floor(f.cells / 6) + f.traps * 5 + f.rescues * 3;

function keepIn(o, pad) {
  const f = lawnF(o.x, o.y, pad);
  if (f <= 1) return false;
  const s = f ** -0.25;
  o.x = LAWN.cx + (o.x - LAWN.cx) * s;
  o.y = LAWN.cy + (o.y - LAWN.cy) * s;
  return true;
}

// Outward normal of the lawn's edge near (x, y).
function lawnNormal(x, y) {
  const dx = (x - LAWN.cx) / LAWN.rx, dy = (y - LAWN.cy) / LAWN.ry;
  const nx = dx * dx * dx / LAWN.rx, ny = dy * dy * dy / LAWN.ry;
  const l = Math.hypot(nx, ny) || 1;
  return [nx / l, ny / l];
}

export function makeGame(rng) {
  const cells = new Uint8Array(COLS * ROWS);
  const lawnIdx = [];
  for (let r = 0; r < ROWS; r++) for (let c = 0; c < COLS; c++) {
    const x = (c + 0.5) * CELL, y = (r + 0.5) * CELL, i = r * COLS + c;
    const under = OBST.some(o => Math.hypot(x - o.x, y - o.y) < o.r - 8);
    if (inLawn(x, y, 4) && !under) { cells[i] = 0; lawnIdx.push(i); } else cells[i] = OFF;
  }
  return {
    rng, cells, lawnIdx, lawn: lawnIdx.length, counts: [lawnIdx.length, 0, 0],
    fighters: [], shots: [], drops: [], floaties: [], events: [], dirty: [], feed: [],
    clock: 0, disco: false, demo: false, allDirty: true,
  };
}

export function paint(G, x, y, r, team, who) {
  const c0 = Math.max(0, Math.floor((x - r) / CELL)), c1 = Math.min(COLS - 1, Math.floor((x + r) / CELL));
  const r0 = Math.max(0, Math.floor((y - r) / CELL)), r1 = Math.min(ROWS - 1, Math.floor((y + r) / CELL));
  const v = team + 1, rr = r * r;
  let n = 0;
  for (let row = r0; row <= r1; row++) {
    const cy = (row + 0.5) * CELL - y;
    for (let col = c0; col <= c1; col++) {
      const cx = (col + 0.5) * CELL - x;
      if (cx * cx + cy * cy > rr) continue;
      const i = row * COLS + col, o = G.cells[i];
      if (o === OFF || o === v) continue;
      G.counts[o]--; G.counts[v]++;
      G.cells[i] = v;
      G.dirty.push(i);
      n++;
    }
  }
  if (who) who.cells += n;
  return n;
}

// Both teams start with a patch of home turf in front of their base.
export function homeTurf(G) {
  paint(G, 300, LAWN.cy, 190, PATROL, null);
  paint(G, W - 300, LAWN.cy, 190, HOME, null);
}

// For the attract mode: a lawn already mid-battle, so the first frame looks like a party.
export function demoSplats(G) {
  homeTurf(G);
  for (let k = 0; k < 26; k++) {
    const i = G.lawnIdx[Math.floor(G.rng() * G.lawnIdx.length)];
    const x = (i % COLS + 0.5) * CELL, y = (Math.floor(i / COLS) + 0.5) * CELL;
    const team = x + (G.rng() - 0.5) * 900 < W / 2 ? PATROL : HOME;
    paint(G, x, y, 50 + G.rng() * 60, team, null);
  }
}

const SPAWN_ROWS = [0, -130, 130, -255, 255];
export function spawnPoint(team, i) {
  const k = i % 5, col = Math.floor(i / 5) % 2;
  const x = 272 + col * 100 + (k > 2 ? 40 : 0);
  return { x: team === PATROL ? x : W - x, y: LAWN.cy + SPAWN_ROWS[k] + col * 65 };
}

export function makeFighter({ id, team, name, color, playerId = null, look = 0 }) {
  const face = team === PATROL ? 0 : Math.PI;
  return {
    id, team, name, color, playerId, bot: !playerId, look,
    x: 0, y: 0, vx: 0, vy: 0, face, aim: face, r: 24,
    fizz: 0, fizzT: 0, trapped: 0, trapLen: TRAP_TIME, inv: 0, wiggleT: 0,
    cdA: 0, cdB: 0, dashT: 0, dashDir: 0, dashHit: new Set(), blowT: 0, blowHit: new Set(),
    cells: 0, traps: 0, rescues: 0,
    input: { x: 0, y: 0, a: false, b: false },
    ai: { t: 0, mode: 'paint', tx: null, ty: null, target: null, strafe: 1, fire: true, useB: false, wobble: 0 },
    auto: false, idle: 0,
    walk: 0, moving: 0, flash: 0, quip: '', quipT: 0, violation: '', spawnT: 0.7, hurtT: 0, boingT: 0,
  };
}

export function place(f, team, i) {
  const p = spawnPoint(team, i);
  f.x = p.x; f.y = p.y; f.vx = 0; f.vy = 0;
  f.face = f.aim = team === PATROL ? 0 : Math.PI;
  f.spawnT = 0.7; f.inv = 1;
}

export function resetStats(f) {
  f.fizz = 0; f.trapped = 0; f.inv = 0; f.cdA = 0; f.cdB = 0; f.dashT = 0; f.blowT = 0;
  f.cells = 0; f.traps = 0; f.rescues = 0; f.quipT = 0;
  f.ai.t = 0; f.ai.tx = null; f.ai.target = null;
}

// ---- one simulation step -------------------------------------------------------------------
export function step(G, dt, live) {
  G.clock += dt;
  const pm = G.disco ? 1.3 : 1;
  for (const f of G.fighters) updateFighter(G, f, dt, live, pm);
  separate(G);
  rescues(G);
  updateShots(G, dt, pm);
  updateDrops(G, dt, pm);
  updateFloaties(G, dt);
  if (G.demo) demoDecay(G, dt);
}

function updateFighter(G, f, dt, live, pm) {
  f.flash = Math.max(0, f.flash - dt);
  f.inv = Math.max(0, f.inv - dt);
  f.spawnT = Math.max(0, f.spawnT - dt);
  f.hurtT = Math.max(0, f.hurtT - dt);
  f.wiggleT = Math.max(0, f.wiggleT - dt);
  f.boingT = Math.max(0, f.boingT - dt);
  f.quipT -= dt; f.cdA -= dt; f.cdB -= dt;
  if (f.fizz > 0 && (f.fizzT -= dt) <= 0) { f.fizz--; f.fizzT = 1.1; }

  if (f.trapped > 0) {
    f.trapped -= dt * (f.bot ? 1.3 : 1);
    const damp = Math.pow(0.3, dt);
    f.vx *= damp; f.vy *= damp;
    f.vx += Math.sin(G.clock * 1.7 + f.x * 0.01) * 40 * dt;
    f.vy += Math.cos(G.clock * 1.3 + f.y * 0.01) * 40 * dt;
    f.x += f.vx * dt; f.y += f.vy * dt;
    collide(f, true);
    f.moving = 0;
    if (f.trapped <= 0) release(G, f, null);
    return;
  }
  if (!live) { f.vx = 0; f.vy = 0; f.moving = 0; f.dashT = 0; f.blowT = 0; return; }

  const ai = f.bot || f.auto;
  const inp = ai ? botThink(G, f, dt) : f.input;
  let ix = inp.x || 0, iy = inp.y || 0;
  const m = Math.hypot(ix, iy);
  if (m > 1) { ix /= m; iy /= m; }
  if (m > 0.3) { f.face = Math.atan2(iy, ix); if (!ai) f.aim = f.face; }

  if (f.dashT > 0) {
    f.dashT -= dt;
    f.vx = Math.cos(f.dashDir) * DASH_SPEED; f.vy = Math.sin(f.dashDir) * DASH_SPEED;
    paint(G, f.x, f.y, 46 * pm, f.team, f);
    dashHits(G, f);
  } else {
    const sp = SPEED * (G.disco ? 1.12 : 1) * (inp.a ? 0.86 : 1) * (f.blowT > 0 ? 0.55 : 1) * (m > 0.12 ? 1 : 0);
    const k = Math.min(1, dt * 12);
    f.vx += (ix * sp - f.vx) * k; f.vy += (iy * sp - f.vy) * k;
  }
  f.x += f.vx * dt; f.y += f.vy * dt;
  collide(f, false);
  const spd = Math.hypot(f.vx, f.vy);
  f.moving = Math.min(1, spd / SPEED);
  f.walk += spd * dt * 0.05;
  if (spd > 30) paint(G, f.x, f.y, FEET_PAINT * pm, f.team, f);
  if (inp.a && f.cdA <= 0) fire(G, f);
  if (inp.b && f.cdB <= 0) special(G, f, ix, iy, m);
  if (f.blowT > 0) { f.blowT -= dt; blow(G, f, dt, pm); }
}

function collide(f, bouncy) {
  if (keepIn(f, f.r + 4) && bouncy) {
    const [nx, ny] = lawnNormal(f.x, f.y);
    const vn = f.vx * nx + f.vy * ny;
    if (vn > 0) { f.vx -= 1.8 * vn * nx; f.vy -= 1.8 * vn * ny; }
  }
  for (const o of OBST) {
    const dx = f.x - o.x, dy = f.y - o.y, d = Math.hypot(dx, dy), min = o.r + f.r * 0.7;
    if (d < min && d > 0.01) {
      f.x = o.x + dx / d * min; f.y = o.y + dy / d * min;
      const vn = f.vx * dx / d + f.vy * dy / d;
      if (vn < 0) { const k = bouncy ? 1.8 : 1; f.vx -= k * vn * dx / d; f.vy -= k * vn * dy / d; }
    }
  }
}

function separate(G) {
  const F = G.fighters;
  for (let i = 0; i < F.length; i++) for (let j = i + 1; j < F.length; j++) {
    const a = F[i], b = F[j];
    const dx = b.x - a.x, dy = b.y - a.y, d = Math.hypot(dx, dy) || 0.01, min = a.r + b.r;
    if (d >= min) continue;
    const push = (min - d) / 2, nx = dx / d, ny = dy / d;
    a.x -= nx * push; a.y -= ny * push; b.x += nx * push; b.y += ny * push;
    // Bump an enemy's bubble (or red-taped body) and it goes boing across the lawn.
    for (const [t, o, s] of [[a, b, -1], [b, a, 1]]) {
      if (t.trapped > 0 && o.team !== t.team && t.boingT <= 0) {
        t.vx += nx * s * 340 + o.vx * 0.6; t.vy += ny * s * 340 + o.vy * 0.6;
        t.boingT = 0.25;
        G.events.push({ type: 'boing', f: t });
      }
    }
  }
}

function rescues(G) {
  for (const f of G.fighters) {
    if (f.trapped <= 0) continue;
    for (const g of G.fighters) {
      if (g === f || g.team !== f.team || g.trapped > 0) continue;
      if (Math.hypot(g.x - f.x, g.y - f.y) < f.r + g.r + 18) { release(G, f, g); break; }
    }
  }
}

function assist(G, f, ang) {
  let best = 0, bestScore = Infinity;
  for (const g of G.fighters) {
    if (g.team === f.team || g.trapped > 0) continue;
    const dx = g.x - f.x, dy = g.y - f.y, d = Math.hypot(dx, dy);
    if (d > 620) continue;
    const diff = angDiff(Math.atan2(dy, dx), ang);
    if (Math.abs(diff) > 0.42) continue;
    const s = d / 620 + Math.abs(diff);
    if (s < bestScore) { bestScore = s; best = diff; }
  }
  return ang + best * 0.7;
}

function fire(G, f) {
  const bubble = f.team === PATROL;
  let ang = f.bot || f.auto ? f.aim : assist(G, f, f.aim);
  ang += (G.rng() - 0.5) * (bubble ? 0.1 : 0.08);
  const sp = bubble ? 720 : 720, c = Math.cos(ang), s = Math.sin(ang);
  G.shots.push({
    kind: bubble ? 'bubble' : 'cite', team: f.team, owner: f,
    x: f.x + c * 30, y: f.y + s * 22, vx: c * sp + f.vx * 0.3, vy: s * sp + f.vy * 0.3,
    life: bubble ? 0.74 : 0.6, age: 0, r: bubble ? 13 : 12, seed: G.rng(), dead: false,
  });
  f.cdA = (bubble ? 0.15 : 0.2) * (f.bot || f.auto ? 1.35 : 1);
  f.flash = 0.08;
  G.events.push({ type: 'fire', kind: bubble ? 'bubble' : 'cite', f });
}

function special(G, f, ix, iy, m) {
  if (f.team === PATROL) {
    f.dashDir = (f.bot || f.auto) && f.ai.mode === 'fight' ? f.aim : m > 0.3 ? Math.atan2(iy, ix) : f.face;
    f.dashT = DASH_TIME; f.cdB = DASH_CD; f.dashHit.clear();
    G.events.push({ type: 'dash', f });
  } else {
    f.blowT = BLOW_TIME; f.cdB = BLOW_CD; f.blowHit.clear();
    G.events.push({ type: 'blow', f });
  }
}

function dashHits(G, f) {
  const c = Math.cos(f.dashDir), s = Math.sin(f.dashDir);
  for (const g of G.fighters) {
    if (g.team === f.team || f.dashHit.has(g)) continue;
    if (Math.hypot(g.x - f.x, g.y - f.y) > f.r + g.r + 8) continue;
    f.dashHit.add(g);
    g.vx += c * 560; g.vy += s * 560;
    if (g.trapped <= 0 && g.inv <= 0) hit(G, g, f, c, s);
    else G.events.push({ type: 'boing', f: g });
  }
}

function blow(G, f, dt, pm) {
  const a = f.aim;
  for (const g of G.fighters) {
    if (g.team === f.team) continue;
    const dx = g.x - f.x, dy = g.y - f.y, d = Math.hypot(dx, dy);
    if (d > BLOW_RANGE || d < 1 || Math.abs(angDiff(Math.atan2(dy, dx), a)) > BLOW_ARC) continue;
    const push = 2600 * (1 - d / BLOW_RANGE) * dt * (g.trapped > 0 ? 1.6 : 1);
    g.vx += dx / d * push; g.vy += dy / d * push;
    if (g.trapped <= 0 && g.inv <= 0 && g.dashT <= 0 && !f.blowHit.has(g)) { f.blowHit.add(g); hit(G, g, f, dx, dy); }
  }
  for (const s of G.shots) {
    if (s.team === f.team || s.dead) continue;
    const dx = s.x - f.x, dy = s.y - f.y, d = Math.hypot(dx, dy);
    if (d < BLOW_RANGE && Math.abs(angDiff(Math.atan2(dy, dx), a)) < BLOW_ARC) {
      s.dead = 'blown';
      G.events.push({ type: 'puff', x: s.x, y: s.y, kind: s.kind });
    }
  }
  for (let k = 0; k < 2; k++) {
    const r = 40 + G.rng() * BLOW_RANGE * 0.8, an = a + (G.rng() - 0.5) * BLOW_ARC * 1.6;
    const x = f.x + Math.cos(an) * r, y = f.y + Math.sin(an) * r;
    if (inLawn(x, y)) paint(G, x, y, 30 * pm, f.team, f);
  }
}

function hit(G, f, by, kx, ky) {
  f.fizz++; f.fizzT = 1.5; f.hurtT = 0.22;
  const k = Math.hypot(kx, ky) || 1;
  f.vx += kx / k * 170; f.vy += ky / k * 170;
  G.events.push({ type: 'hit', f, by });
  if (f.fizz >= FIZZ_MAX) trap(G, f, by);
}

function trap(G, f, by) {
  f.trapped = TRAP_TIME; f.trapLen = TRAP_TIME; f.fizz = 0; f.dashT = 0; f.blowT = 0;
  if (by) by.traps++;
  const quips = f.team === HOME ? QUIPS_HOME : QUIPS_PATROL;
  f.quip = quips[Math.floor(G.rng() * quips.length)]; f.quipT = 2.4;
  if (f.team === PATROL) f.violation = VIOLATIONS[Math.floor(G.rng() * VIOLATIONS.length)];
  G.events.push({ type: 'trap', f, by });
  G.feed.push({ kind: f.team === HOME ? 'bubble' : 'cite', by, f, text: f.violation, t: G.clock });
}

export function release(G, f, by) {
  f.trapped = 0; f.inv = INV_TIME; f.fizz = 0;
  if (by) { by.rescues++; G.feed.push({ kind: 'rescue', by, f, t: G.clock }); }
  G.events.push({ type: 'free', f, by });
}

// A trapped player wiggling the stick shakes loose sooner.
export function wiggle(f, amount) {
  if (f.trapped <= 0) return;
  f.trapped = Math.max(0.01, f.trapped - amount);
  f.wiggleT = 0.18;
}

function updateShots(G, dt, pm) {
  for (const s of G.shots) {
    if (s.dead) continue;
    s.age += dt; s.life -= dt;
    if (s.kind === 'bubble') { const d = Math.pow(0.8, dt); s.vx *= d; s.vy *= d; }
    s.x += s.vx * dt; s.y += s.vy * dt;
    if (!inLawn(s.x, s.y, 2)) { s.dead = 'edge'; continue; }
    for (const o of OBST) if (Math.hypot(s.x - o.x, s.y - o.y) < o.r + s.r * 0.4) s.dead = 'splash';
    if (s.dead) continue;
    for (const f of G.fighters) {
      if (f.team === s.team || f.dashT > 0) continue;
      if (Math.hypot(f.x - s.x, f.y - s.y) > f.r + s.r) continue;
      if (f.trapped > 0) {             // volleyball the bubble
        f.vx += s.vx * 0.45; f.vy += s.vy * 0.45;
        s.dead = 'splash';
        G.events.push({ type: 'boing', f });
      } else if (f.inv <= 0) {
        hit(G, f, s.owner, s.vx, s.vy);
        s.dead = 'hit';
      } else s.dead = 'splash';
      break;
    }
    if (!s.dead && s.life <= 0) s.dead = 'splash';
  }
  for (const s of G.shots) {
    if (!s.dead) continue;
    if (s.dead !== 'blown') {
      if (inLawn(s.x, s.y)) paint(G, s.x, s.y, SPLASH[s.team] * pm, s.team, s.owner);
      G.events.push({ type: 'pop', kind: s.kind, x: s.x, y: s.y, team: s.team, hit: s.dead === 'hit', owner: s.owner });
    }
  }
  G.shots = G.shots.filter(s => !s.dead);
}

// ---- audience care packages ----------------------------------------------------------------
export function addDrop(G, emoji, team, name) {
  let best = null, bestScore = Infinity;
  for (let k = 0; k < 10; k++) {
    const i = G.lawnIdx[Math.floor(G.rng() * G.lawnIdx.length)];
    const owner = G.cells[i];
    const s = (owner === team + 1 ? 1 : owner === 0 ? 0.3 : 0) + G.rng() * 0.6;
    if (s < bestScore) { bestScore = s; best = i; }
  }
  const x = (best % COLS + 0.5) * CELL, y = (Math.floor(best / COLS) + 0.5) * CELL;
  G.drops.push({ x, y, h: 1150, vh: 0, emoji, team, name, t: 0, spin: G.rng() * TAU });
}

const LOVE = new Set(['❤️', '😍', '👏', '👍']);
function updateDrops(G, dt, pm) {
  for (const d of G.drops) {
    d.t += dt; d.vh += 2300 * dt; d.h -= d.vh * dt;
    if (d.h > 0) continue;
    d.done = true;
    paint(G, d.x, d.y, 105 * pm, d.team, null);
    for (const f of G.fighters) {
      const dx = f.x - d.x, dy = f.y - d.y, dist = Math.hypot(dx, dy) || 1;
      if (dist < 170) { const k = 650 * (1 - dist / 170); f.vx += dx / dist * k; f.vy += dy / dist * k; }
      if (f.team !== d.team && f.trapped <= 0 && f.inv <= 0 && dist < 120) hit(G, f, null, dx, dy);
      if (LOVE.has(d.emoji) && f.team === d.team && f.trapped > 0 && dist < 260) release(G, f, null);
    }
    G.events.push({ type: 'drop', d });
  }
  G.drops = G.drops.filter(d => !d.done);
}

// ---- the lawn flamingo stampede ------------------------------------------------------------
export function stampede(G) {
  for (let i = 0; i < 8; i++) {
    const fromLeft = i % 2 === 0;
    G.floaties.push({
      x: fromLeft ? 330 : W - 330, y: 280 + G.rng() * 600,
      vx: (fromLeft ? 1 : -1) * (230 + G.rng() * 140), vy: (G.rng() - 0.5) * 320,
      r: 36, life: 9 + G.rng() * 2.5, t: 0, spin: G.rng() * TAU, hue: G.rng(),
    });
  }
}

function updateFloaties(G, dt) {
  for (const q of G.floaties) {
    q.t += dt; q.life -= dt;
    q.x += q.vx * dt; q.y += q.vy * dt;
    if (keepIn(q, q.r)) {
      const [nx, ny] = lawnNormal(q.x, q.y), vn = q.vx * nx + q.vy * ny;
      if (vn > 0) { q.vx -= 2 * vn * nx; q.vy -= 2 * vn * ny; G.events.push({ type: 'squeak', x: q.x, y: q.y }); }
    }
    for (const o of OBST) {
      const dx = q.x - o.x, dy = q.y - o.y, d = Math.hypot(dx, dy), min = o.r + q.r * 0.8;
      if (d < min && d > 0.01) {
        q.x = o.x + dx / d * min; q.y = o.y + dy / d * min;
        const vn = q.vx * dx / d + q.vy * dy / d;
        if (vn < 0) { q.vx -= 2 * vn * dx / d; q.vy -= 2 * vn * dy / d; }
      }
    }
    for (const f of G.fighters) {
      const dx = f.x - q.x, dy = f.y - q.y, d = Math.hypot(dx, dy) || 1;
      if (d < q.r + f.r && f.boingT <= 0) {
        f.vx += dx / d * 480; f.vy += dy / d * 480; f.boingT = 0.3;
        G.events.push({ type: 'bonk', f, x: q.x, y: q.y });
      }
    }
    for (const s of G.shots) if (!s.dead && Math.hypot(s.x - q.x, s.y - q.y) < q.r) s.dead = 'splash';
    if (q.life <= 0) G.events.push({ type: 'floatyPop', x: q.x, y: q.y });
  }
  G.floaties = G.floaties.filter(q => q.life > 0);
}

// In the attract mode, old paint slowly fades back to scruffy lawn so the demo never fills up.
function demoDecay(G, dt) {
  const n = Math.floor(G.lawn * 0.04 * dt + G.rng());
  for (let k = 0; k < n; k++) {
    const i = G.lawnIdx[Math.floor(G.rng() * G.lawnIdx.length)];
    const o = G.cells[i];
    if (o === 0) continue;
    G.counts[o]--; G.counts[0]++; G.cells[i] = 0; G.dirty.push(i);
  }
}

// ---- bots ----------------------------------------------------------------------------------
function nearest(G, f, pred, maxD) {
  let best = null, bd = maxD;
  for (const g of G.fighters) {
    if (g === f || !pred(g)) continue;
    const d = Math.hypot(g.x - f.x, g.y - f.y);
    if (d < bd) { bd = d; best = g; }
  }
  return best;
}

function plan(G, f) {
  const ai = f.ai;
  ai.t = 0.3 + G.rng() * 0.45;
  ai.wobble = (G.rng() - 0.5) * 0.3;
  ai.strafe = G.rng() < 0.5 ? -1 : 1;
  ai.useB = G.rng() < 0.45;
  const mate = nearest(G, f, g => g.team === f.team && g.trapped > 0, 440);
  if (mate && G.rng() < 0.8) { ai.mode = 'rescue'; ai.target = mate; return; }
  const foe = nearest(G, f, g => g.team !== f.team && g.trapped <= 0, 470);
  if (foe && G.rng() < 0.72) { ai.mode = 'fight'; ai.target = foe; return; }
  ai.mode = 'paint'; ai.target = null;
  ai.fire = G.rng() < 0.75;
  if (ai.tx === null || Math.hypot(ai.tx - f.x, ai.ty - f.y) < 70 || G.rng() < 0.3) {
    let best = null, bs = Infinity;
    for (let k = 0; k < 10; k++) {
      const i = G.lawnIdx[Math.floor(G.rng() * G.lawnIdx.length)];
      const x = (i % COLS + 0.5) * CELL, y = (Math.floor(i / COLS) + 0.5) * CELL;
      const o = G.cells[i];
      const s = Math.hypot(x - f.x, y - f.y) / 700 + (o === f.team + 1 ? 2.5 : o === 0 ? 0 : -0.3) + G.rng() * 0.4;
      if (s < bs) { bs = s; best = [x, y]; }
    }
    [ai.tx, ai.ty] = best;
  }
}

function botThink(G, f, dt) {
  const ai = f.ai;
  const out = ai.out ?? (ai.out = { x: 0, y: 0, a: false, b: false });
  ai.t -= dt;
  if (ai.t <= 0 || (ai.target && !G.fighters.includes(ai.target))) plan(G, f);
  let tx = ai.tx ?? f.x, ty = ai.ty ?? f.y;
  out.a = false; out.b = false;
  const tg = ai.target;
  if (ai.mode === 'rescue' && tg && tg.trapped > 0) {
    tx = tg.x; ty = tg.y;
    f.aim = Math.atan2(ty - f.y, tx - f.x);
  } else if (ai.mode === 'fight' && tg && tg.trapped <= 0) {
    const dx = tg.x - f.x, dy = tg.y - f.y, d = Math.hypot(dx, dy) || 1;
    const want = 210, along = d > want + 70 ? 1 : d < want - 80 ? -0.8 : 0;
    tx = f.x + dx / d * along * 100 - dy / d * ai.strafe * 70;
    ty = f.y + dy / d * along * 100 + dx / d * ai.strafe * 70;
    const lead = d / 700;
    f.aim = Math.atan2(tg.y + tg.vy * lead - f.y, tg.x + tg.vx * lead - f.x) + ai.wobble;
    out.a = d < 520;
    out.b = ai.useB && f.cdB <= 0 && d < (f.team === PATROL ? 210 : 250);
    if (out.b && f.team === PATROL) { f.face = Math.atan2(dy, dx); }
  } else {
    if (ai.mode !== 'paint') plan(G, f);
    out.a = ai.fire;
    out.b = ai.useB && f.cdB <= 0 && G.rng() < (f.team === HOME ? 0.006 : 0.02);
  }
  let dx = tx - f.x, dy = ty - f.y;
  const d = Math.hypot(dx, dy);
  let mx = d > 6 ? dx / d : 0, my = d > 6 ? dy / d : 0;
  for (const o of OBST) {
    const ox = o.x - f.x, oy = o.y - f.y, od = Math.hypot(ox, oy);
    if (od > o.r + 90 || ox * mx + oy * my <= 0) continue;
    const k = 1.4 * (1 - Math.max(0, od - o.r) / 90);
    let px = -oy / od, py = ox / od;
    if (px * mx + py * my < 0) { px = -px; py = -py; }
    mx += px * k; my += py * k;
  }
  const l = Math.hypot(mx, my);
  if (l > 0.01) { mx /= l; my /= l; }
  if (ai.mode === 'paint') {
    if (d < 40) ai.t = 0;
    f.aim = Math.atan2(my, mx) + Math.sin(G.clock * 2.6 + f.x * 0.003) * 0.5;
  }
  out.x = mx * (ai.mode === 'fight' && d < 10 ? 0 : 1);
  out.y = my * (ai.mode === 'fight' && d < 10 ? 0 : 1);
  return out;
}
