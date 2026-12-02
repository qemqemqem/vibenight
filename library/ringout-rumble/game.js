// Ringout Rumble: the simulation. Fixed 60 Hz steps in world units (a 1920×1080 arena).
// Nothing here draws or plays sound: it pushes events into G.events for main.js.

export const WORLD_W = 1920, WORLD_H = 1080;
export const DT = 1 / 60;
// Past these lines you lose a stock. The arena fills the screen, so they sit just off its edges.
export const BLAST = { left: -80, right: WORLD_W + 80, top: -220, bottom: WORLD_H + 90 };
export const MAIN = { x0: 440, x1: 1480, y0: 720, y1: 800 };
export const SOLIDS = [MAIN, { x0: 600, x1: 1320, y0: 800, y1: 872 }];
export const PLATS = [
  { x0: 560, x1: 820, y: 545 },
  { x0: 1100, x1: 1360, y: 545 },
  { x0: 830, x1: 1090, y: 372 },
];
export const HALO_Y = 250;
export const BODY_H = 80, HALF_W = 30, HURT_R = 38;
export const STOCKS = 3;
export const CHARGE_MAX = 48;

const GRAV = 2700, MAX_FALL = 1050, FAST_FALL = 1650;
const RUN = 540, RUN_ACC = 5200, FRICTION = 4200;
const AIR = 470, AIR_ACC = 2600, AIR_DRAG = 500;
const JUMP_V = 1040, AIR_JUMP_V = 960;
const LAUNCH_DECAY = 2150;
const SQUAT = 4;
const BUF = 7;

const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));
const sign = v => (v > 0 ? 1 : v < 0 ? -1 : 0);

// ---- moves ------------------------------------------------------------------------------
// Hitbox: active frames f0..f1, offset (dx forward, dy from body centre), radius, damage,
// launch angle in degrees (0 = forward, 90 = up, negative = down), base and growing knockback.
// radial: launches away from the attacker's centre; both: mirrored on both sides.
const box = (f0, f1, dx, dy, r, dmg, ang, bkb, kbg, extra = {}) => ({ f0, f1, dx, dy, r, dmg, ang, bkb, kbg, ...extra });

export const MOVES = {
  jab:   { total: 15, limb: 'fist', boxes: [box(3, 5, 52, 0, 28, 3, 40, 240, 3)] },
  side:  { total: 34, chargeAt: 5, limb: 'fist', boxes: [box(10, 14, 64, 4, 34, 12, 38, 420, 16)] },
  up:    { total: 32, chargeAt: 4, limb: 'up', boxes: [box(8, 13, 14, -50, 36, 11, 86, 400, 15, { radial: true })] },
  down:  { total: 32, chargeAt: 4, limb: 'sweep', boxes: [box(9, 13, 56, 30, 32, 10, 24, 380, 14, { both: true })] },
  nair:  { total: 26, air: true, landLag: 6, limb: 'spin', boxes: [box(4, 14, 0, 0, 54, 7, 45, 300, 9, { radial: true })] },
  fair:  { total: 30, air: true, landLag: 8, limb: 'kick', boxes: [box(7, 12, 58, 6, 32, 10, 40, 360, 12)] },
  uair:  { total: 26, air: true, landLag: 6, limb: 'up', boxes: [box(5, 10, 6, -54, 34, 8, 84, 340, 12, { radial: true })] },
  dair:  { total: 34, air: true, landLag: 12, limb: 'stomp', boxes: [box(10, 15, 4, 52, 32, 11, -80, 300, 10, { radial: true })] },
  // shot: fires on frame 3 and recovers by frame 5, so mashing Special shoots ~10 times a second.
  // A charged shot (held past PELLET_C) recovers SHOT_CHARGED_LAG frames later.
  shot:  { total: 5, chargeAt: 2, special: true, limb: 'palm', boxes: [] },
  dash:  { total: 38, special: true, limb: 'fist', boxes: [box(8, 21, 54, 0, 36, 9, 35, 380, 9)] },
  rise:  { total: 36, special: true, limb: 'spin', boxes: [box(5, 22, 0, -12, 52, 6, 80, 320, 8, { radial: true })] },
  pound: { total: 52, special: true, limb: 'stomp', boxes: [box(11, 52, 0, 48, 36, 10, -70, 300, 10, { radial: true })] },
  stomp: { total: 30, special: true, limb: 'sweep', boxes: [box(10, 14, 72, 32, 42, 6, 55, 380, 7, { both: true })] },
  wave:  { total: 18, special: true, limb: 'sweep', boxes: [box(0, 4, 76, 30, 46, 6, 55, 380, 7, { both: true })] },
};
for (const [name, m] of Object.entries(MOVES)) m.name = name;

// ---- fighters ---------------------------------------------------------------------------
export function makeFighter({ id, name, color, cpu = false, playerId = null, look = 0, stocks = STOCKS, skill = 0.6 }) {
  return {
    id, name, color, cpu, playerId, look, skill,
    x: 960, y: MAIN.y0, vx: 0, vy: 0, lvx: 0, lvy: 0, facing: 1,
    ground: null, jumps: 1, upB: true, sideB: true, dodgeOk: true, fastfall: false,
    state: 'normal', st: 0, move: null, mf: 0, charge: 0, hitIds: new Set(),
    stun: 0, hitlag: 0, invuln: 0, dropT: 0, dropWait: 0, shield: 100, land: 0, squatAtk: false,
    rollDir: 0, dodgeVx: 0, dodgeVy: 0, upHeld: false, downHeld: false, sideHeld: false, tapUp: false, tapDown: false, tapSide: 0,
    damage: 0, stocks, kos: 0, falls: 0, dealt: 0, place: 0,
    lastHitBy: null, lastHitF: -9999,
    buf: { atk: 0, spc: 0, jmp: 0, shd: 0, sht: 0 },
    // looks (drawn by draw.js)
    squash: 0, flash: 0, hurtT: 0, spin: 0, trail: [], eye: 0, ai: null,
    // items: a bomb held overhead, and frames left on a power-up
    held: null, powerT: 0,
    // head stomps: frames of the flattened look, and a cooldown so one landing is one stomp
    smashT: 0, stompCd: 0,
  };
}

export const surfaces = () => [
  { x0: MAIN.x0, x1: MAIN.x1, y: MAIN.y0, plat: false },
  ...PLATS.map(p => ({ x0: p.x0, x1: p.x1, y: p.y, plat: true })),
];
const SURF = surfaces();
const MAIN_SURF = SURF[0];

export function makeGame({ infinite = false } = {}) {
  return { fighters: [], shots: [], comets: [], items: [], events: [], frame: 0, infinite, outCount: 0, comet: 0 };
}

export function placeFighter(f, x, y = MAIN.y0) {
  f.x = x; f.y = y; f.vx = f.vy = f.lvx = f.lvy = 0;
  f.ground = SURF.find(s => Math.abs(s.y - y) < 1 && x >= s.x0 && x <= s.x1) ?? null;
  f.state = 'normal'; f.st = 0; f.move = null; f.hitlag = 0; f.stun = 0;
  f.facing = x < 960 ? 1 : -1;
  f.jumps = 1; f.upB = f.sideB = f.dodgeOk = true;
  f.trail.length = 0;
}

export const alive = f => f.state !== 'out';
export const inPlay = f => f.state !== 'out' && f.state !== 'ko';
export const actionable = f => f.state === 'normal';

// ---- input ------------------------------------------------------------------------------
// inp: { x, y, atk, spc, jmp, shd, sht, pAtk, pSpc, pJmp, pShd, pSht, pUp, pDown } (+ noTap/forceDown from CPUs)
// sht/pSht: the Shoot button, which always fires the projectile whatever the stick says
export const NO_INPUT = Object.freeze({ x: 0, y: 0, atk: false, spc: false, jmp: false, shd: false, sht: false });

export function dirOf(inp) {
  const ax = Math.abs(inp.x), ay = Math.abs(inp.y);
  if (Math.max(ax, ay) < 0.35) return 'n';
  if (ay > ax * 1.05) return inp.y < 0 ? 'u' : 'd';
  return 's';
}

function startMove(f, name, G) {
  f.state = 'attack'; f.st = 0;
  f.move = MOVES[name]; f.mf = 0; f.charge = 0; f.hitIds.clear();
  f.buf.atk = f.buf.spc = f.buf.sht = 0;
  G.events.push({ type: 'swing', f, move: name });
}

function groundAttack(f, inp, G) {
  if (f.held) { throwItem(f, inp, G); return; }
  const d = dirOf(inp);
  if (d === 's') f.facing = sign(inp.x);
  startMove(f, d === 'n' ? 'jab' : d === 's' ? 'side' : d === 'u' ? 'up' : 'down', G);
}

function airAttack(f, inp, G) {
  if (f.held) { throwItem(f, inp, G); return; }
  const d = dirOf(inp);
  if (d === 's') f.facing = sign(inp.x);
  startMove(f, d === 'n' ? 'nair' : d === 's' ? 'fair' : d === 'u' ? 'uair' : 'dair', G);
}

function special(f, inp, G) {
  const d = dirOf(inp);
  if (d === 'u') {
    if (!f.upB) return false;
    f.upB = false;
    startMove(f, 'rise', G);
    if (Math.abs(inp.x) > 0.3) f.facing = sign(inp.x);
    return true;
  }
  if (d === 's') {
    if (!f.ground && !f.sideB) return false;
    if (!f.ground) f.sideB = false;
    f.facing = sign(inp.x);
    startMove(f, 'dash', G);
    return true;
  }
  if (d === 'd') { startMove(f, f.ground ? 'stomp' : 'pound', G); return true; }
  if (Math.abs(inp.x) > 0.3) f.facing = sign(inp.x);
  startMove(f, 'shot', G);
  return true;
}

// The Shoot button: a neutral special in the stick's direction, never a dash or recovery.
function shoot(f, inp, G) {
  if (Math.abs(inp.x) > 0.3) f.facing = sign(inp.x);
  startMove(f, 'shot', G);
}

// Shield: up on the very next frame from standing, running or landing. Its first
// PERFECT_SHIELD frames are a perfect shield: a melee hit then costs no shield and staggers
// the attacker, and a reflected projectile comes back faster and harder.
const SHIELD_MIN = 8, PERFECT_SHIELD = 10;
function raiseShield(f, G) {
  f.buf.shd = 0;
  f.state = 'shield'; f.st = 0; f.vx *= 0.3;
  G.events.push({ type: 'shieldUp', f });
}
// Roll: press Shield while holding the stick left or right (or flick it sideways while
// shielding). A quick invulnerable dash of about 180 px; you end it facing back the way you came.
function shieldOrRoll(f, inp, G) {
  if (f.buf.shd > 0 && Math.abs(inp.x) > 0.6 && Math.abs(inp.x) > Math.abs(inp.y)) { f.buf.shd = 0; startRoll(f, sign(inp.x), G); return; }
  raiseShield(f, G);
}
function startRoll(f, dir, G) {
  f.state = 'roll'; f.st = 0; f.rollDir = dir; f.facing = dir;
  G.events.push({ type: 'dodge', f, roll: true });
}
const perfectShield = v => v.state === 'shield' && v.st <= PERFECT_SHIELD;

// A shield bounces projectiles back at whoever fired them; the reflector owns the shot now.
function reflectShot(G, s, v) {
  const perfect = perfectShield(v);
  s.owner = v;
  s.vx = -s.vx * (perfect ? 1.3 : 1);
  s.x = v.x + Math.sign(s.vx) * (HURT_R + s.r + 4);
  s.life = Math.max(s.life, 50);
  if (perfect && !s.pellet) s.hit = { ...s.hit, dmg: Math.round(s.hit.dmg * 1.5), bkb: s.hit.bkb * 1.2 };
  if (perfect && s.pellet) s.hit = { ...s.hit, dmg: s.hit.dmg + 1 };
  v.shield -= perfect ? 0 : s.pellet ? 1 : 4;
  if (v.shield <= 0) shieldBreak(v, G);
  G.events.push({ type: 'reflect', v, x: s.x, y: s.y, perfect, pellet: !!s.pellet });
}

function jump(f, G) {
  f.ground = null;
  f.vy = -JUMP_V;
  f.lvy = Math.min(0, f.lvy);
  f.squash = -0.6;
  f.state = 'normal'; f.st = 0;
  G.events.push({ type: 'jump', f, air: false });
}

function airJump(f, inp, G) {
  f.jumps--;
  f.vy = -AIR_JUMP_V;
  f.lvx *= 0.3; f.lvy = 0;
  f.vx = inp.x * AIR;
  f.fastfall = false;
  f.squash = -0.5;
  f.spin = 1;
  f.buf.jmp = 0;
  G.events.push({ type: 'jump', f, air: true });
}

// ---- stepping ---------------------------------------------------------------------------
function noteInput(f, inp) {
  const b = f.buf;
  for (const k of ['atk', 'spc', 'jmp', 'shd', 'sht']) if (b[k] > 0) b[k]--;
  if (inp.pSht) b.sht = BUF;
  if (inp.pAtk) b.atk = BUF;
  if (inp.pSpc) b.spc = BUF;
  if (inp.pJmp) b.jmp = BUF;
  if (inp.pShd) b.shd = BUF;
}

function wantsJump(f, inp) {
  return f.buf.jmp > 0 || f.tapUp;
}

// Stick flicks, angle-aware so a diagonal run doesn't jump: "up" means mostly up.
function stickEdges(f, inp) {
  const upNow = inp.y < -0.55 && -inp.y > Math.abs(inp.x) * 0.7;
  const downNow = inp.y > 0.6 && inp.y > Math.abs(inp.x) * 0.7;
  const sideNow = Math.abs(inp.x) > 0.6;
  // a flick that came and went between two steps still counts (pUp/pDown from vn.presses)
  f.tapUp = !inp.noTap && ((upNow && !f.upHeld) || (inp.pUp && !f.upHeld && inp.y > -0.3));
  f.tapDown = (downNow && !f.downHeld) || (inp.pDown && !f.downHeld && inp.y < 0.3) || (inp.pDown && inp.forceDown);
  f.tapSide = sideNow && !f.sideHeld ? Math.sign(inp.x) : 0;
  f.upHeld = upNow; f.downHeld = downNow; f.sideHeld = sideNow;
}

function stepFighter(f, inp, G) {
  if (f.state === 'out') return;
  if (f.flash > 0) f.flash--;
  if (f.hurtT > 0) f.hurtT--;
  f.squash *= 0.82;
  if (f.state === 'ko') {
    f.st++;
    if (f.st >= 80) respawnOrOut(f, G);
    return;
  }
  noteInput(f, inp);
  stickEdges(f, inp);
  if (f.hitlag > 0) { f.hitlag--; return; }
  f.st++;
  if (f.invuln > 0) f.invuln--;
  if (f.dropT > 0) f.dropT--;
  if (f.state !== 'shield') f.shield = Math.min(100, f.shield + 0.14);
  if (f.spin > 0) f.spin = Math.max(0, f.spin - 0.06);
  if (f.smashT > 0) f.smashT--;
  if (f.stompCd > 0) f.stompCd--;
  if (f.powerT > 0 && --f.powerT === 0) G.events.push({ type: 'powerEnd', f });

  let grav = 1;
  let control = 0;   // 0 none · 1 full · fraction for drift

  switch (f.state) {
    case 'respawn': {
      f.vx = f.vy = f.lvx = f.lvy = 0;
      const moved = Math.abs(inp.x) > 0.4 || Math.abs(inp.y) > 0.4 || inp.pAtk || inp.pSpc || inp.pJmp || inp.pShd || inp.pSht;
      if (moved || f.st > 170) {
        f.state = 'normal'; f.st = 0;
        f.invuln = Math.max(f.invuln, 70);
        f.jumps = 1; f.upB = f.sideB = f.dodgeOk = true;
        G.events.push({ type: 'drop', f });
      }
      return;
    }
    case 'hitstun':
      grav = 0.32;
      if (f.st >= f.stun) { f.state = f.ground ? 'normal' : 'normal'; f.st = 0; }
      break;
    case 'stunned':
      if (f.st >= 140) { f.state = 'normal'; f.st = 0; f.shield = 45; }
      break;
    case 'land':
      // Shield cancels landing lag, so a press right after touching down still blocks at once
      if (f.ground && f.buf.shd > 0) { shieldOrRoll(f, inp, G); break; }
      if (f.st >= f.land) { f.state = 'normal'; f.st = 0; }
      break;
    case 'helpless':
      control = 0.6;
      break;
    case 'squat':
      if (f.buf.atk > 0) { startMove(f, 'up', G); f.squatAtk = false; break; }
      if (f.buf.spc > 0) { special(f, { ...inp, y: -1 }, G); break; }
      if (f.st >= SQUAT) jump(f, G);
      break;
    case 'shield':
      // a quick tap still holds the shield for its perfect window
      if (!inp.shd && f.st > SHIELD_MIN) { f.state = 'land'; f.land = 2; f.st = 0; break; }
      f.shield -= 0.28;
      if (f.shield <= 0) { shieldBreak(f, G); break; }
      if (wantsJump(f, inp) && f.buf.jmp > 0) { f.buf.jmp = 0; f.state = 'squat'; f.st = 0; break; }
      if (f.tapSide) {
        startRoll(f, f.tapSide, G);
      } else if (f.tapDown) {
        f.state = 'spot'; f.st = 0;
        G.events.push({ type: 'dodge', f });
      }
      break;
    case 'roll': {
      const t = f.st / 22;
      f.vx = f.rollDir * (t < 0.75 ? 640 : 120);
      if (f.st >= 3 && f.st <= 16) f.invuln = Math.max(f.invuln, 1);
      if (f.st >= 22) { f.state = 'normal'; f.st = 0; f.facing = -f.rollDir; f.vx = 0; }
      break;
    }
    case 'spot':
      if (f.st >= 3 && f.st <= 16) f.invuln = Math.max(f.invuln, 1);
      if (f.st >= 20) { f.state = 'normal'; f.st = 0; }
      break;
    case 'dodge':
      grav = f.st < 18 ? 0.15 : 1;
      f.vx = f.dodgeVx * Math.max(0, 1 - f.st / 18);
      if (f.st < 18) f.vy = f.dodgeVy * Math.max(0, 1 - f.st / 18);
      if (f.st >= 3 && f.st <= 18) f.invuln = Math.max(f.invuln, 1);
      if (f.st >= 26) { f.state = 'normal'; f.st = 0; }
      break;
    case 'attack':
      grav = runMove(f, inp, G);
      control = f.move?.air ? 0.8 : 0;
      break;
    case 'normal':
      control = 1;
      if (f.ground) groundActions(f, inp, G);
      else airActions(f, inp, G);
      if (f.state !== 'normal') control = f.state === 'attack' && f.move?.air ? 0.8 : 0;
      break;
  }

  // horizontal movement
  if (f.ground) {
    const target = control === 1 && Math.abs(inp.x) > 0.22 ? inp.x * RUN : 0;
    if (target) {
      f.vx += clamp(target - f.vx, -RUN_ACC * DT, RUN_ACC * DT);
      if (f.state === 'normal') f.facing = sign(inp.x);
    } else if (f.state !== 'roll' && !(f.state === 'attack' && f.move === MOVES.dash)) {
      f.vx -= clamp(f.vx, -FRICTION * DT, FRICTION * DT);
    }
    f.lvx *= 0.82;
  } else if (control > 0) {
    if (Math.abs(inp.x) > 0.22) f.vx += clamp(inp.x * AIR - f.vx, -AIR_ACC * DT * control, AIR_ACC * DT * control);
    else f.vx -= clamp(f.vx, -AIR_DRAG * DT, AIR_DRAG * DT);
  }

  integrate(f, grav, inp, G);

  if (f.state === 'hitstun') {
    const sp = Math.hypot(f.lvx, f.lvy);
    if (sp > 850) {
      f.trail.push({ x: f.x, y: f.y - BODY_H / 2 });
      if (f.trail.length > 16) f.trail.shift();
    } else if (f.trail.length) f.trail.shift();
  } else if (f.trail.length) f.trail.shift();
}

function groundActions(f, inp, G) {
  if (f.dropWait > 0) {
    f.dropWait--;
    if (f.buf.atk > 0 || f.buf.spc > 0) f.dropWait = 0;
    else if (f.dropWait === 0 && f.ground?.plat) {
      f.ground = null; f.dropT = 14; f.y += 2; f.vy = 120;
      G.events.push({ type: 'drop', f });
      return;
    }
  }
  if (f.buf.shd > 0 || (inp.shd && f.buf.atk === 0 && f.buf.spc === 0)) { shieldOrRoll(f, inp, G); return; }
  if (wantsJump(f, inp)) { f.buf.jmp = 0; f.state = 'squat'; f.st = 0; return; }
  if (f.buf.atk > 0) { groundAttack(f, inp, G); return; }
  if (f.buf.spc > 0) { special(f, inp, G); return; }
  if (f.buf.sht > 0) { shoot(f, inp, G); return; }
  if (f.tapDown && f.ground?.plat) f.dropWait = 4;
}

function airActions(f, inp, G) {
  if (wantsJump(f, inp) && f.jumps > 0) { airJump(f, inp, G); return; }
  if (f.buf.atk > 0) { airAttack(f, inp, G); return; }
  if (f.buf.spc > 0) { if (special(f, inp, G)) return; f.buf.spc = 0; }
  if (f.buf.sht > 0) { shoot(f, inp, G); return; }
  if (f.buf.shd > 0 && f.dodgeOk) {
    f.buf.shd = 0; f.dodgeOk = false;
    const m = Math.hypot(inp.x, inp.y);
    f.dodgeVx = m > 0.3 ? (inp.x / m) * 620 : 0;
    f.dodgeVy = m > 0.3 ? (inp.y / m) * 620 : 0;
    f.state = 'dodge'; f.st = 0; f.fastfall = false;
    G.events.push({ type: 'dodge', f });
    return;
  }
  if (f.tapDown && f.vy + f.lvy > -260 && !f.fastfall) {
    f.fastfall = true;
    f.vy = Math.max(f.vy, FAST_FALL * 0.8);
  }
}

// Advances the current move one frame. Returns the gravity factor for this frame.
function runMove(f, inp, G) {
  const m = f.move;
  let grav = 1;
  // charging: hold the button to stay on chargeAt
  if (m.chargeAt !== undefined && f.mf === m.chargeAt) {
    const held = m === MOVES.shot ? inp.spc || inp.sht : inp.atk;
    if (held && f.charge < CHARGE_MAX) {
      f.charge++;
      if (f.charge === 1) G.events.push({ type: 'charge', f });
      if (!f.ground) { grav = 0.35; f.vy = Math.min(f.vy, 260); }
      return grav;
    }
  }
  f.mf++;
  const mf = f.mf;
  switch (m.name) {
    case 'side':
      if (mf === 9 && f.ground) f.vx = f.facing * (300 + f.charge * 4);
      break;
    case 'shot':
      if (!f.ground && f.charge > 6) { grav = 0.5; f.vy = Math.min(f.vy, 400); }   // only a real charge slows a fall
      if (mf === 3) fireShot(f, G);
      break;
    case 'dash':
      if (mf < 8) { grav = 0; f.vy *= 0.6; f.lvy *= 0.6; f.vx *= 0.8; }
      else if (mf <= 21) { grav = 0; f.vy = 0; f.lvx = f.lvy = 0; f.vx = f.facing * 1250; }
      else { f.vx *= 0.86; }
      break;
    case 'rise':
      if (mf < 5) { grav = 0; f.vy *= 0.5; }
      if (mf === 5) {
        f.ground = null; f.vy = -1400; f.lvx *= 0.3; f.lvy *= 0.3; f.fastfall = false;
        f.vx = clamp(inp.x, -1, 1) * 380;
        G.events.push({ type: 'rise', f });
      }
      if (mf > 5 && mf < 24) { f.vx += clamp(inp.x * 380 - f.vx, -30, 30); grav = 0.55; }
      break;
    case 'pound':
      if (mf <= 10) { grav = 0; f.vy = -90; f.vx *= 0.85; f.lvx *= 0.7; f.lvy *= 0.7; }
      else { grav = 0; f.vy = 1750; f.vx = 0; }
      break;
    case 'stomp':
      if (mf === 10) G.events.push({ type: 'quake', f });
      break;
  }
  const total = m === MOVES.shot && f.charge / CHARGE_MAX > PELLET_C ? m.total + SHOT_CHARGED_LAG : m.total;
  if (f.mf >= total) endMove(f);
  return grav;
}

function endMove(f) {
  const m = f.move;
  f.move = null; f.charge = 0; f.st = 0;
  if (!f.ground && (m === MOVES.rise)) { f.state = 'helpless'; return; }
  f.state = 'normal';
}

function shieldBreak(f, G) {
  f.state = 'stunned'; f.st = 0; f.shield = 0;
  f.ground = null; f.vy = -900;
  G.events.push({ type: 'break', f });
}

// Uncharged (or barely charged) shots are pellets: fast, 2% each, a small shove and no
// hitstun, so ten a second sting without stun-locking anyone. A held charge still makes the
// old big flinching shot.
const PELLET_C = 0.25, SHOT_CHARGED_LAG = 14, MAX_SHOTS = 8;
const PELLET_HIT = box(0, 0, 0, 0, 0, 2, 0, 0, 0);
function fireShot(f, G) {
  if (G.shots.filter(s => s.owner === f).length >= MAX_SHOTS) { G.events.push({ type: 'fizzle', f }); return; }
  const c = f.charge / CHARGE_MAX;
  const pellet = c <= PELLET_C;
  const y = f.y - BODY_H / 2 - 4 + (pellet ? ((G.frame % 3) - 1) * 6 : 0);   // a little spread so a stream reads as many shots
  G.shots.push(pellet ? {
    owner: f, x: f.x + f.facing * 46, y, vx: f.facing * 1300,
    r: 8, c: 0, life: 48, pellet: true, hit: PELLET_HIT,
  } : {
    owner: f, x: f.x + f.facing * 46, y, vx: f.facing * (1050 - 320 * c),
    r: 11 + 15 * c, c, life: 66 + Math.round(20 * c),
    hit: box(0, 0, 0, 0, 0, Math.round(4 + 9 * c), 32, 220 + 160 * c, 4 + 7 * c),
  });
  G.events.push({ type: 'shot', f, c, pellet });
}

// A pellet: chip damage and a nudge, no hitstun, no hitlag.
function pelletHit(G, s, v) {
  const a = s.owner, dir = sign(s.vx);
  if (v.state === 'shield') {
    v.shield -= 3;
    v.vx += dir * 40;
    G.events.push({ type: 'block', a, v, x: s.x, y: s.y, dmg: 1, pellet: true });
    if (v.shield <= 0) shieldBreak(v, G);
    return;
  }
  const dmg = Math.max(1, Math.round(s.hit.dmg * (a.powerT > 0 ? POWER_DMG : 1)));
  v.damage = Math.min(999, v.damage + dmg);
  v.lvx += dir * (70 + v.damage * 0.4);
  v.flash = 3; v.hurtT = Math.max(v.hurtT, 12);
  v.lastHitBy = a.id; v.lastHitF = G.frame;
  a.dealt += dmg;
  G.events.push({ type: 'hit', a, v, dmg, L: 0, x: s.x, y: s.y, dir, ang: 0, pellet: true });
}

// ---- physics ----------------------------------------------------------------------------
function integrate(f, grav, inp, G) {
  const lsp = Math.hypot(f.lvx, f.lvy);
  if (lsp > 0) {
    const ns = Math.max(0, lsp - LAUNCH_DECAY * DT);
    f.lvx *= ns / lsp; f.lvy *= ns / lsp;
  }
  if (!f.ground) {
    f.vy += GRAV * grav * DT;
    const cap = f.fastfall ? FAST_FALL : MAX_FALL;
    if (f.vy > cap) f.vy = Math.max(cap, f.vy - GRAV * 2 * DT);
  }
  const px = f.x, py = f.y;
  f.x += (f.vx + f.lvx) * DT;
  f.y += (f.vy + f.lvy) * DT;

  // stay on the surface we stand on, or walk off it
  if (f.ground) {
    const g = f.ground;
    if (f.vy + f.lvy < -1) f.ground = null;
    else if (f.x < g.x0 - 4 || f.x > g.x1 + 4) { f.ground = null; G.events.push({ type: 'walkoff', f }); }
    else { f.y = g.y; f.vy = 0; f.lvy = 0; }
  }
  if (!f.ground) collide(f, px, py, inp, G);
}

function collide(f, px, py, inp, G) {
  const down = f.vy + f.lvy;
  if (down >= 0 && f.dropT <= 0) {
    for (const p of PLATS) {
      if (py <= p.y + 1 && f.y >= p.y && f.x >= p.x0 - 6 && f.x <= p.x1 + 6) { land(f, SURF[1 + PLATS.indexOf(p)], down, G); return; }
    }
  }
  for (const s of SOLIDS) {
    const l = f.x - HALF_W, r = f.x + HALF_W, top = f.y - BODY_H, bot = f.y;
    if (r <= s.x0 || l >= s.x1 || bot <= s.y0 || top >= s.y1) continue;
    if (py <= s.y0 + 1 && down >= 0 && s === MAIN) { land(f, MAIN_SURF, down, G); return; }
    if (py - BODY_H >= s.y1 - 2) {
      f.y = s.y1 + BODY_H;
      if (f.vy < 0) f.vy = 0;
      if (f.lvy < 0) f.lvy = -f.lvy * 0.45;
      continue;
    }
    const left = px + HALF_W <= s.x0 + 2 ? true : px - HALF_W >= s.x1 - 2 ? false : f.x < (s.x0 + s.x1) / 2;
    f.x = left ? s.x0 - HALF_W : s.x1 + HALF_W;
    if (left ? f.lvx > 0 : f.lvx < 0) {
      if (Math.abs(f.lvx) > 700 && f.state === 'hitstun') G.events.push({ type: 'wallhit', f });
      f.lvx = -f.lvx * 0.45;
    }
    if (left ? f.vx > 0 : f.vx < 0) f.vx = 0;
  }
  ledgeSnap(f, inp, G);
}

// Forgiving ledge: falling or rising slowly next to the main island's lip while holding
// towards it (or helpless) pops you up onto it.
function ledgeSnap(f, inp, G) {
  if (f.ground) return;
  if (!['normal', 'helpless', 'attack', 'dodge'].includes(f.state)) return;
  if (f.state === 'attack' && f.move !== MOVES.rise && !f.move.air) return;
  if (f.vy + f.lvy < -320) return;
  if (f.y < MAIN.y0 + 2 || f.y > MAIN.y0 + 74) return;
  const leftSide = f.x < MAIN.x0 + 2 && f.x > MAIN.x0 - HALF_W - 30;
  const rightSide = f.x > MAIN.x1 - 2 && f.x < MAIN.x1 + HALF_W + 30;
  if (!leftSide && !rightSide) return;
  const toward = leftSide ? inp.x > 0.25 : inp.x < -0.25;
  if (!toward && f.state !== 'helpless') return;
  f.x = leftSide ? MAIN.x0 + 24 : MAIN.x1 - 24;
  f.facing = leftSide ? 1 : -1;
  f.y = MAIN.y0; f.ground = MAIN_SURF;
  f.vx = f.vy = f.lvx = f.lvy = 0;
  f.jumps = 1; f.upB = f.sideB = f.dodgeOk = true; f.fastfall = false;
  f.move = null; f.charge = 0;
  f.state = 'land'; f.land = 9; f.st = 0;
  f.invuln = Math.max(f.invuln, 18);
  f.squash = 0.4;
  G.events.push({ type: 'ledge', f });
}

function land(f, surf, impact, G) {
  if (f.state === 'hitstun' && impact > 1000 && f.lvy > 600) {
    // spiked into the floor: bounce
    f.y = surf.y;
    f.lvy = -f.lvy * 0.55; f.vy = 0;
    G.events.push({ type: 'bounce', f });
    return;
  }
  f.y = surf.y; f.ground = surf;
  f.vy = 0; f.lvy = 0;
  f.jumps = 1; f.upB = f.sideB = f.dodgeOk = true; f.fastfall = false;
  f.squash = Math.min(1, impact / 1400);
  if (f.state === 'attack') {
    const m = f.move;
    if (m === MOVES.pound) {
      f.move = MOVES.wave; f.mf = 0; f.hitIds.clear();
      G.events.push({ type: 'quake', f, big: true });
    } else if (m.air) {
      f.move = null; f.state = 'land'; f.land = m.landLag; f.st = 0;
    } else if (m === MOVES.rise && f.mf > 5) {
      f.move = null; f.state = 'land'; f.land = 10; f.st = 0;
    }
  } else if (f.state === 'helpless' || f.state === 'dodge') {
    f.state = 'land'; f.land = f.state === 'helpless' ? 12 : 8; f.st = 0;
  } else if (f.state === 'hitstun') {
    f.state = 'land'; f.land = 12; f.st = 0; f.lvx *= 0.4;
  }
  if (impact > 500) G.events.push({ type: 'land', f, impact });
}

// ---- hits -------------------------------------------------------------------------------
const hurtY = f => f.y - BODY_H / 2;

function canBeHit(v) {
  return v.state !== 'out' && v.state !== 'ko' && v.state !== 'respawn' && v.invuln <= 0;
}

function checkHits(G) {
  const fs = G.fighters;
  for (const a of fs) {
    if (a.state !== 'attack' || a.hitlag > 0 || !a.move.boxes.length) continue;
    const mult = a.move.chargeAt !== undefined && a.move !== MOVES.shot ? 1 + 0.5 * (a.charge / CHARGE_MAX) : 1;
    for (const b of a.move.boxes) {
      if (a.mf < b.f0 || a.mf > b.f1) continue;
      const sides = b.both ? [1, -1] : [a.facing];
      for (const v of fs) {
        if (v === a || a.hitIds.has(v.id) || !canBeHit(v)) continue;
        for (const s of sides) {
          const hx = a.x + b.dx * s, hy = hurtY(a) + b.dy;
          const dx = hx - v.x, dy = hy - hurtY(v);
          const rr = b.r + HURT_R;
          if (dx * dx + dy * dy > rr * rr) continue;
          a.hitIds.add(v.id);
          const dir = b.radial ? (sign(v.x - a.x) || a.facing) : s;
          const cx = (hx + v.x) / 2, cy = (hy + hurtY(v)) / 2;
          applyHit(G, a, v, b, dir, mult, cx, cy);
          if (a.move === MOVES.dash && v.state !== 'shield') { a.mf = Math.max(a.mf, 22); a.vx = -a.facing * 260; }
          break;
        }
      }
    }
  }
}

function applyHit(G, a, v, b, dir, mult, cx, cy, fromShot = false) {
  const dmg = Math.max(1, Math.round(b.dmg * mult * (a.powerT > 0 ? POWER_DMG : 1)));
  if (v.state === 'shield') {
    if (perfectShield(v)) {   // a perfect shield: no shield lost, no pushback, the attacker staggers
      v.hitlag = 3;
      if (!fromShot) a.hitlag = 14;
      G.events.push({ type: 'parry', a, v, x: cx, y: cy });
      return;
    }
    v.shield -= dmg * 1.7 + 4;
    v.vx = dir * (200 + dmg * 18);
    v.hitlag = 3;
    if (!fromShot) a.hitlag = 3;
    G.events.push({ type: 'block', a, v, x: cx, y: cy, dmg });
    if (v.shield <= 0) shieldBreak(v, G);
    return;
  }
  v.damage = Math.min(999, v.damage + dmg);
  let ang = b.ang;
  let L = b.bkb + b.kbg * v.damage * (0.45 + dmg / 18);
  if (a.powerT > 0) L *= POWER_KB;
  if (v.ground && ang < 0) { ang = 62; L *= 0.75; }
  if (v.ground && ang >= 0 && ang < 18 && L > 700) ang = 18;
  const rad = (ang * Math.PI) / 180;
  v.lvx = Math.cos(rad) * L * dir;
  v.lvy = -Math.sin(rad) * L;
  v.vx = 0; v.vy = 0;
  if (v.lvy < -1 || L > 650) v.ground = null;
  v.state = 'hitstun'; v.st = 0;
  v.stun = Math.round(clamp(L * 0.016, 9, 70));
  v.move = null; v.charge = 0; v.fastfall = false;
  v.upB = v.sideB = v.dodgeOk = true;
  const lag = Math.round(clamp(3 + dmg * 0.5 + (L > 1800 ? 3 : 0), 3, 16));
  v.hitlag = lag;
  if (!fromShot) a.hitlag = lag;
  v.lastHitBy = a.id; v.lastHitF = G.frame;
  v.flash = 5; v.hurtT = 34; v.spin = L > 1300 ? 1 : 0;
  a.dealt += dmg;
  G.events.push({ type: 'hit', a, v, dmg, L, x: cx, y: cy, dir, ang });
}

function stepShots(G) {
  for (const s of G.shots) {
    s.x += s.vx * DT;
    s.life--;
    if (SOLIDS.some(b => s.x > b.x0 && s.x < b.x1 && s.y > b.y0 - s.r && s.y < b.y1 + s.r)) s.life = 0;
    for (const v of G.fighters) {
      if (s.life <= 0) break;
      if (v === s.owner || !canBeHit(v)) continue;
      const dx = s.x - v.x, dy = s.y - hurtY(v), rr = s.r + HURT_R;
      if (dx * dx + dy * dy > rr * rr) continue;
      if (v.state === 'shield') { reflectShot(G, s, v); continue; }
      if (s.pellet) pelletHit(G, s, v);
      else applyHit(G, s.owner, v, s.hit, sign(s.vx), 1, s.x, s.y, true);
      s.life = 0;
    }
    if (s.life <= 0) G.events.push({ type: 'pop', x: s.x, y: s.y, color: s.owner.color, r: s.r });
  }
  G.shots = G.shots.filter(s => s.life > 0 && s.x > -200 && s.x < WORLD_W + 200);
}

// Sudden-death comets: a warning column, then a rock from the sky.
const COMET_HIT = box(0, 0, 0, 0, 0, 16, 60, 620, 14, { radial: true });
export function dropComet(G, x) {
  G.comets.push({ x, y: -120, warn: 54, vy: 0 });
}
function stepComets(G) {
  for (const c of G.comets) {
    if (c.warn > 0) { c.warn--; continue; }
    c.vy = Math.min(2400, c.vy + 5000 * DT);
    c.y += c.vy * DT;
    let boom = c.y > WORLD_H + 150;
    if (c.y > MAIN.y0 - 20 && c.x > MAIN.x0 && c.x < MAIN.x1) boom = true;
    for (const p of PLATS) if (c.y > p.y - 20 && c.y < p.y + 30 && c.x > p.x0 && c.x < p.x1) boom = true;
    for (const v of G.fighters) {
      if (!canBeHit(v)) continue;
      const dx = c.x - v.x, dy = c.y - hurtY(v);
      if (dx * dx + dy * dy < 90 * 90) boom = true;
    }
    if (boom) {
      c.dead = true;
      for (const v of G.fighters) {
        if (!canBeHit(v)) continue;
        const dx = v.x - c.x, dy = hurtY(v) - c.y;
        if (dx * dx + dy * dy < 140 * 140) applyHit(G, { id: 'comet', dealt: 0, hitlag: 0 }, v, COMET_HIT, sign(dx) || 1, 1, v.x, hurtY(v), true);
      }
      G.events.push({ type: 'comet', x: c.x, y: c.y });
    }
  }
  G.comets = G.comets.filter(c => !c.dead);
}

// ---- head stomps -------------------------------------------------------------------------
// Fall onto someone's head, Mario style: they get squashed flat (and take a little damage);
// you bounce back up with your double jump refreshed. In the air the victim is spiked down.
const STOMP_DMG = 6, STOMP_BOUNCE = 980, STOMP_STUN = 26;
const STOMPERS = ['normal', 'attack', 'helpless', 'dodge', 'land'];
function checkStomps(G) {
  for (const a of G.fighters) {
    if (a.ground || a.hitlag > 0 || !inPlay(a) || !STOMPERS.includes(a.state)) continue;
    if (a.state === 'attack' && !a.move?.air && a.move !== MOVES.pound) continue;
    if (a.vy + a.lvy < 150) continue;
    for (const v of G.fighters) {
      if (v === a || !canBeHit(v) || v.stompCd > 0) continue;
      const head = v.y - BODY_H;
      if (Math.abs(a.x - v.x) > 46 || a.y < head - 10 || a.y > head + 28) continue;
      stomp(G, a, v);
      break;
    }
  }
}

function stomp(G, a, v) {
  v.stompCd = 30;
  // bounce the stomper
  a.y = v.y - BODY_H - 2;
  a.vy = -STOMP_BOUNCE; a.lvy = 0; a.lvx *= 0.5;
  a.fastfall = false; a.jumps = 1; a.upB = a.sideB = a.dodgeOk = true;
  if (a.state !== 'attack' || a.move === MOVES.pound) { a.state = 'normal'; a.move = null; a.st = 0; a.charge = 0; }
  a.squash = -0.6; a.spin = 1;
  a.hitlag = 4;
  if (v.state === 'shield') {
    v.shield -= 18;
    v.hitlag = 4;
    G.events.push({ type: 'block', a, v, x: v.x, y: v.y - BODY_H, dmg: STOMP_DMG });
    if (v.shield <= 0) shieldBreak(v, G);
    return;
  }
  const dmg = Math.round(STOMP_DMG * (a.powerT > 0 ? POWER_DMG : 1));
  v.damage = Math.min(999, v.damage + dmg);
  v.move = null; v.charge = 0; v.fastfall = false;
  v.state = 'hitstun'; v.st = 0; v.stun = STOMP_STUN;
  v.hitlag = 4;
  v.vx = 0; v.vy = 0; v.lvx = 0;
  v.lvy = v.ground ? 0 : 500 + v.damage * 3;   // pinned on the ground, spiked in the air
  v.smashT = 34; v.squash = 1; v.flash = 4; v.hurtT = 34;
  v.lastHitBy = a.id; v.lastHitF = G.frame;
  a.dealt += dmg;
  G.events.push({ type: 'headstomp', a, v, dmg, x: v.x, y: v.y - BODY_H });
}

// ---- items -----------------------------------------------------------------------------
// Crates of goodies fall from the sky now and then (main.js decides when and where, with the
// screen-synced random). Touch one to grab it:
//   heal  — a heart: takes 40% off your damage
//   power — a star: 8 s of +25% damage and +35% knockback (you glow)
//   bomb  — held overhead; Attack throws it (aim with the stick), it bursts on whatever it hits
export const ITEM_KINDS = ['heal', 'power', 'bomb'];
export const ITEM_R = 24;
const ITEM_LIFE = 60 * 14, MAX_ITEMS = 3;
const HEAL = 40, POWER_T = 60 * 8, POWER_DMG = 1.25, POWER_KB = 1.35;
const BOMB_HIT = box(0, 0, 0, 0, 0, 14, 58, 460, 12, { radial: true });
const BOMB_R = 130;

export function dropItem(G, kind, x) {
  if (G.items.filter(it => !it.thrown).length >= MAX_ITEMS) return null;
  const it = { kind, x, y: -40, vx: 0, vy: 0, ground: null, life: ITEM_LIFE, t: 0, thrown: false, owner: null };
  G.items.push(it);
  G.events.push({ type: 'itemDrop', it });
  return it;
}

function throwItem(f, inp, G) {
  const it = f.held;
  f.held = null;
  const d = dirOf(inp);
  if (d === 's') f.facing = sign(inp.x) || f.facing;
  // stick up lobs it high, down drops it at your feet, otherwise a forward throw
  const vx = d === 'u' ? f.facing * 220 : d === 'd' ? f.facing * 60 : f.facing * 980;
  const vy = d === 'u' ? -1250 : d === 'd' ? 900 : -330;
  Object.assign(it, { x: f.x + f.facing * 30, y: f.y - BODY_H - 10, vx, vy, thrown: true, owner: f, ground: null, t: 0, dead: false });
  G.items.push(it);
  f.buf.atk = 0;
  f.state = 'land'; f.land = 10; f.st = 0;
  G.events.push({ type: 'throw', f });
}

function itemSurface(it, py) {
  if (it.vy < 0) return null;
  for (const s of SURF) if (py <= s.y + 1 && it.y >= s.y && it.x >= s.x0 && it.x <= s.x1) return s;
  return null;
}

function explode(G, it) {
  it.dead = true;
  for (const v of G.fighters) {
    if (!canBeHit(v) || v === it.owner) continue;   // your own bomb never hurts you
    const dx = v.x - it.x, dy = hurtY(v) - it.y;
    if (dx * dx + dy * dy > BOMB_R * BOMB_R) continue;
    applyHit(G, it.owner ?? { id: 'bomb', dealt: 0, hitlag: 0 }, v, BOMB_HIT, sign(dx) || 1, 1, v.x, hurtY(v), true);
  }
  G.events.push({ type: 'boom', x: it.x, y: it.y });
}

function pickUp(f, it, G) {
  it.dead = true;
  if (it.kind === 'heal') f.damage = Math.max(0, f.damage - HEAL);
  else if (it.kind === 'power') f.powerT = POWER_T;
  else f.held = it;
  G.events.push({ type: 'pickup', f, kind: it.kind, x: it.x, y: it.y });
}

function stepItems(G) {
  for (const it of G.items) {
    it.t++;
    if (it.thrown) {
      const py = it.y;
      it.vy = Math.min(MAX_FALL, it.vy + GRAV * 0.8 * DT);
      it.x += it.vx * DT; it.y += it.vy * DT;
      let boom = it.t > 150 || it.y > WORLD_H + 100;
      if (itemSurface(it, py)) boom = true;
      if (SOLIDS.some(b => it.x > b.x0 && it.x < b.x1 && it.y > b.y0 && it.y < b.y1)) boom = true;
      for (const v of G.fighters) {
        if (boom) break;
        if ((v === it.owner && it.t < 20) || !canBeHit(v)) continue;
        const dx = it.x - v.x, dy = it.y - hurtY(v);
        if (dx * dx + dy * dy < (ITEM_R + HURT_R) ** 2) boom = true;
      }
      if (boom) explode(G, it);
      continue;
    }
    if (!it.ground) {
      const py = it.y;
      it.vy = Math.min(560, it.vy + GRAV * 0.35 * DT);   // a gentle, readable fall
      it.y += it.vy * DT;
      const s = itemSurface(it, py);
      if (s) { it.ground = s; it.y = s.y; it.vy = 0; G.events.push({ type: 'itemLand', it }); }
      if (it.y > WORLD_H + 100) it.dead = true;
    } else if (--it.life <= 0) { it.dead = true; G.events.push({ type: 'itemGone', it }); continue; }
    if (it.y < 0) continue;
    for (const f of G.fighters) {
      if (!inPlay(f) || f.state === 'respawn') continue;
      if (it.kind === 'bomb' && f.held) continue;
      const dx = it.x - f.x, dy = (it.y - ITEM_R) - hurtY(f);
      if (dx * dx + dy * dy < (ITEM_R + HURT_R + 6) ** 2) { pickUp(f, it, G); break; }
    }
  }
  G.items = G.items.filter(it => !it.dead);
}

// ---- KOs --------------------------------------------------------------------------------
function checkBlast(G) {
  if (G.over) return;   // the match is decided: nobody loses a life in the slow-mo
  for (const f of G.fighters) {
    if (!inPlay(f) || f.state === 'respawn') continue;
    if (f.x > BLAST.left && f.x < BLAST.right && f.y < BLAST.bottom && f.y > BLAST.top) continue;
    ko(f, G);
  }
}

function ko(f, G) {
  const ex = clamp(f.x, 0, WORLD_W), ey = clamp(f.y - BODY_H / 2, 0, WORLD_H);
  const credit = f.lastHitBy && G.frame - f.lastHitF < 60 * 7 ? G.fighters.find(o => o.id === f.lastHitBy) : null;
  if (credit && credit !== f) credit.kos++;
  f.falls++;
  if (!G.infinite) f.stocks--;
  f.state = 'ko'; f.st = 0;
  f.vx = f.vy = f.lvx = f.lvy = 0;
  f.move = null; f.charge = 0; f.trail.length = 0;
  f.ground = null;
  f.held = null; f.powerT = 0;
  G.events.push({ type: 'ko', f, x: ex, y: ey, by: credit, last: !G.infinite && f.stocks <= 0 });
  if (!G.infinite && f.stocks <= 0) {
    f.place = G.fighters.filter(o => o.stocks > 0 && o.state !== 'out').length + 1;
  }
}

function respawnOrOut(f, G) {
  if (!G.infinite && f.stocks <= 0) {
    f.state = 'out'; f.st = 0;
    G.events.push({ type: 'out', f });
    return;
  }
  const spots = [960, 760, 1160];
  const taken = G.fighters.filter(o => o !== f && o.state === 'respawn').map(o => o.x);
  const x = spots.find(s => !taken.some(t => Math.abs(t - s) < 60)) ?? 960;
  f.x = x; f.y = HALO_Y; f.ground = null;
  f.vx = f.vy = f.lvx = f.lvy = 0;
  f.damage = 0; f.shield = 100;
  f.state = 'respawn'; f.st = 0;
  f.invuln = 150;
  f.facing = x <= 960 ? 1 : -1;
  G.events.push({ type: 'respawn', f });
}

// Fighters standing on the same surface ease apart, so a pile-up stays readable.
function separate(G) {
  const fs = G.fighters;
  for (let i = 0; i < fs.length; i++) {
    for (let j = i + 1; j < fs.length; j++) {
      const a = fs[i], b = fs[j];
      if (!a.ground || a.ground !== b.ground || a.hitlag > 0 || b.hitlag > 0) continue;
      const dx = b.x - a.x, gap = 46 - Math.abs(dx);
      if (gap <= 0) continue;
      const dir = dx > 0 ? 1 : dx < 0 ? -1 : (i % 2 ? 1 : -1);
      const push = Math.min(2.5, gap * 0.2) * dir;
      const g = a.ground;
      a.x = clamp(a.x - push, g.x0, g.x1);
      b.x = clamp(b.x + push, g.x0, g.x1);
    }
  }
}

// ---- one step of the whole game ------------------------------------------------------------
export function stepGame(G, inputFor) {
  G.frame++;
  for (const f of G.fighters) stepFighter(f, inputFor(f), G);
  separate(G);
  checkStomps(G);
  checkHits(G);
  stepShots(G);
  stepComets(G);
  stepItems(G);
  checkBlast(G);
}

export const standing = G => G.fighters.filter(f => f.state !== 'out' && (G.infinite || f.stocks > 0));
