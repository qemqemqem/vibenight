// The fight: fighters, moves, specials that end in a slow-motion hair flip, projectiles,
// CPU fighters, the room's hype meters, and the winner-stays queue that runs the bouts.
import vn from '/sdk/vibenight.js';
import { POSES, blendPose, clonePose, skeleton, initHair, stepHair, hairTips, ROSTER, makePalette, FLOOR, Sprite, K } from './fighters.js';
import { ARENA_W } from './stage.js';
import { sfx, slowmo } from './audio.js';
import { shout } from './font.js';

const rnd = () => vn.random();
const WALL = 26;
const GRAV = 0.36;
const HP = 100;
export const SPECIAL_COST = 50;

// hitbox: [fwd0, fwd1, up0, up1] from the fighter's feet
const MOVES = {
  jab: { p0: 'jab0', p1: 'jab', start: 4, active: 3, rec: 8, dmg: 4, stun: 14, push: 1.6, box: [10, 36, 52, 72], next: 'jab2' },
  jab2: { p0: 'jab0', p1: 'jab2', start: 4, active: 3, rec: 9, dmg: 4, stun: 15, push: 1.8, box: [10, 36, 52, 72], next: 'hook' },
  hook: { p0: 'hook0', p1: 'hook', start: 6, active: 4, rec: 15, dmg: 8, stun: 20, push: 4.4, box: [8, 36, 48, 74], heavy: true },
  upper: { p0: 'upper0', p1: 'upper', start: 5, active: 5, rec: 20, dmg: 9, launch: [1.6, 7.2], box: [4, 30, 44, 100], heavy: true },
  kick: { p0: 'kick0', p1: 'kick', start: 7, active: 4, rec: 14, dmg: 8, stun: 18, push: 3.6, box: [14, 52, 34, 66] },
  sweep: { p0: 'sweep0', p1: 'sweep', start: 7, active: 4, rec: 19, dmg: 7, launch: [1.0, 3.2], box: [10, 56, 0, 14] },
  akick: { p0: 'akick', p1: 'akick', start: 3, active: 40, rec: 0, dmg: 7, stun: 17, push: 2.6, box: [6, 40, 2, 42], air: true },
};
for (const m of Object.values(MOVES)) m.box = m.box.map(v => v * K);
const BODY = 86 * K, CROUCH = 58 * K, HALF = 12 * K, PUSH = 24 * K;
const WORDS = ['POW!', 'WHAM!', 'SLAY!', 'BAM!', 'ZING!', 'FIERCE!', 'SMACK!', 'WERK!'];
const POSE_WORDS = ['STRIKE A POSE!', 'WORK IT!', 'SERVE!', 'MWAH!', 'ICONIC!'];

export const G = {
  mode: 'warmup', phase: 'intro', pt: 0, bout: 0, clock: 40, boutLen: 40,
  fighters: [], queue: [], players: new Map(), joinSeq: 0,
  hype: [0, 0], slow: null, shake: 0, flash: 0, letterbox: 0,
  msgs: [], callouts: [[], []], parts: [], projs: [],
  final: false, ended: false, result: null, startedAt: 0, realT: 0, target: 150,
  finish: null, deck: [], bw: 480, events: [],
};

// ---- players and the queue ---------------------------------------------------------------------
function nextChar() {
  if (!G.deck.length) {
    G.deck = ROSTER.map((_, i) => i);
    for (let i = G.deck.length - 1; i > 0; i--) { const j = Math.floor(rnd() * (i + 1)); [G.deck[i], G.deck[j]] = [G.deck[j], G.deck[i]]; }
  }
  return G.deck.shift();
}

export function playerJoined(p) {
  let rec = G.players.get(p.id);
  if (!rec) {
    rec = { id: p.id, name: p.name || 'Player', color: p.color || '#ff4fa8', ch: nextChar(), wins: 0, losses: 0, bouts: 0, streak: 0, best: 0, dealt: 0, order: G.joinSeq++, present: true };
    G.players.set(p.id, rec);
  } else { rec.present = true; rec.name = p.name || rec.name; rec.color = p.color || rec.color; }
  if (G.fighters.some(f => f.pid === p.id) || G.queue.includes(p.id)) return;
  if (G.mode === 'done') return;
  // a CPU is fighting and nobody is waiting: jump straight in, mid-bout
  const ai = G.phase !== 'finish' && !G.queue.length ? G.fighters.find(f => !f.pid && f.state !== 'ko') : null;
  if (ai) { takeOver(ai, rec); return; }
  G.queue.push(p.id);
  G.events.push({ text: `${short(rec.name)} JOINS THE LINE`, color: rec.color });
}

export function playerLeft(p) {
  const rec = G.players.get(p.id);
  if (rec) rec.present = false;
  G.queue = G.queue.filter(id => id !== p.id);
  const f = G.fighters.find(f2 => f2.pid === p.id);
  if (f) { f.pid = null; f.ai = newAI(0.55); f.tag = 'CPU'; }
}

function takeOver(f, rec) {
  f.pid = rec.id; f.ai = null; f.tag = '';
  setChar(f, rec.ch, rec.color);
  f.name = rec.name;
  rec.bouts++;
  poof(f.x, FLOOR - f.y - 40, rec.color, 26);
  addMsg('HERE COMES A NEW CHALLENGER!', short(rec.name), 2.4, 'challenger');
  sfx.challenger();
}

// names drawn in the pixel font (upper case, no emoji); results keep the name as typed
const short = s => shout(s, 14);
const plain = s => [...String(s ?? '').trim()].slice(0, 20).join('');

// ---- fighters ---------------------------------------------------------------------------------
function newAI(skill) { return { t: 10, hx: 0, hy: 0, queue: [], skill, guard: 0 }; }

export function setChar(f, idx, color) {
  f.chIdx = idx;
  f.ch = ROSTER[idx];
  f.color = color;
  f.pal = makePalette(f.ch, color);
  initHair(f);
}

function makeFighter(side, rec) {
  const f = {
    side, pid: rec?.id ?? null, name: rec?.name ?? '', tag: rec ? '' : 'CPU',
    x: ARENA_W / 2 + (side ? 80 : -80), y: 0, vx: 0, vy: 0, face: side ? -1 : 1,
    hp: HP, hpLag: HP, state: 'intro', st: 0, move: null, mt: 0, hits: 0, hitCD: 0,
    stun: 0, hitstop: 0, flash: 0, inv: 0, blocking: false, crouching: false, combo: 0, comboShow: 0,
    pose: clonePose(POSES.idle), tg: clonePose(POSES.idle), walkPh: 0, hairT: 0, blink: 0,
    buf: { p: 0, k: 0, s: 0 }, inp: { x: 0, y: 0, p: false, k: false, s: false },
    ai: rec ? null : newAI(0.7), sp: null, airAtk: false, sprite: new Sprite(), ghosts: [], sk: null, hair: [],
  };
  f.sk = skeleton(f);
  if (rec) { setChar(f, rec.ch, rec.color); f.name = rec.name; }
  else {
    const other = G.fighters[1 - side];
    let idx;
    do idx = Math.floor(rnd() * ROSTER.length); while (other && other.chIdx === idx && ROSTER.length > 1);
    setChar(f, idx, ['#ff5d5d', '#4dabff', '#ffd23f', '#4ce08a', '#c77dff', '#ff9f43'][Math.floor(rnd() * 6)]);
    f.name = f.ch.name;
  }
  return f;
}

function resetForBout(f, side, drop) {
  f.side = side;
  f.x = ARENA_W / 2 + (side ? 80 : -80);
  f.y = drop ? 150 : 0; f.vx = 0; f.vy = 0; f.face = side ? -1 : 1;
  f.hp = HP; f.hpLag = HP; f.state = 'intro'; f.st = 0; f.stun = 0; f.hitstop = 0; f.inv = 0; f.sp = null; f.move = null;
  f.combo = 0; f.buf = { p: 0, k: 0, s: 0 };
  f.sk = skeleton(f);
  if (drop) initHair(f);
}

// ---- messages, callouts, particles ----------------------------------------------------------------
export function addMsg(text, sub, dur = 1.6, kind = 'big') {
  G.msgs.push({ text, sub, t: 0, dur, kind });
  if (G.msgs.length > 4) G.msgs.shift();
}
function say(kind, text, side, color) {
  if (!text) return;
  if (side == null) { G.events.push({ text, color }); return; }
  G.callouts[side].push({ text, t: 0, color, kind });
  if (G.callouts[side].length > 3) G.callouts[side].shift();
}
export function part(o) { if (G.parts.length < 500) G.parts.push({ vx: 0, vy: 0, g: 0, t: 0, life: 30, size: 1, ...o }); }
function poof(x, y, col, n = 18) {
  for (let i = 0; i < n; i++) {
    const a = Math.random() * Math.PI * 2, s = 0.6 + Math.random() * 2.2;
    part({ kind: i % 3 ? 'glitter' : 'dot', x, y: y + (Math.random() - 0.5) * 50, vx: Math.cos(a) * s, vy: Math.sin(a) * s - 0.6, life: 30 + Math.random() * 30, col: i % 2 ? col : '#ffffff' });
  }
}
function spark(x, y, col, n = 10, big = false) {
  part({ kind: 'ring', x, y, life: big ? 16 : 11, col, size: big ? 1.6 : 1 });
  for (let i = 0; i < n; i++) {
    const a = Math.random() * Math.PI * 2, s = (big ? 2.5 : 1.6) + Math.random() * 2.5;
    part({ kind: 'spark', x, y, vx: Math.cos(a) * s, vy: Math.sin(a) * s, life: 10 + Math.random() * 10, col: i % 3 ? col : '#ffffff' });
  }
}
function fxTrail(f, kind, x, y) {
  const r = Math.random;
  if (kind === 'flame') part({ kind: 'dot', x: x + (r() - 0.5) * 10, y: y + (r() - 0.5) * 30, vy: -0.8 - r(), life: 18 + r() * 12, col: ['#ffe86a', '#ff8a1e', '#e8281e'][Math.floor(r() * 3)], size: 2 });
  else if (kind === 'rose') part({ kind: 'petal', x: x + (r() - 0.5) * 16, y: y + (r() - 0.5) * 40, vx: (r() - 0.5) * 1.2, vy: 0.3 + r() * 0.6, life: 40 + r() * 20, col: r() < 0.7 ? '#e8204a' : '#ff7a9a' });
  else if (kind === 'star') part({ kind: 'glitter', x: x + (r() - 0.5) * 16, y: y + (r() - 0.5) * 40, vy: 0.2, life: 26, col: '#ffe070' });
  else if (kind === 'chrome') part({ kind: 'streak', x: x + (r() - 0.5) * 10, y: y + (r() - 0.5) * 50, vx: -f.face * 2.5, life: 12, col: r() < 0.5 ? '#ffffff' : '#7af0ff' });
  else part({ kind: 'glitter', x: x + (r() - 0.5) * 14, y: y + (r() - 0.5) * 40, vy: -0.2, life: 24, col: kind === 'diamond' ? '#9ff8ff' : kind === 'kiss' ? '#ff7ad8' : '#ffd23f' });
}

// ---- hype: the room's reactions ----------------------------------------------------------------
export function addHype(side, n, why) {
  const before = G.hype[side];
  G.hype[side] = Math.min(100, Math.max(0, before + n));
  const f = G.fighters[side];
  if (G.phase === 'finish' || !f) return;
  if (before < SPECIAL_COST && G.hype[side] >= SPECIAL_COST) { say('ready', 'SPECIAL READY!', side, side ? '#ff7ad8' : '#ffb03a'); sfx.super(); }
  if (before < 100 && G.hype[side] >= 100) { say('super', side ? 'ADORED! SUPER READY' : 'ON FIRE! SUPER READY', side, '#ffffff'); sfx.super(); }
}

// ---- input ------------------------------------------------------------------------------------
function humanInput(f) {
  const pad = vn.pad(f.pid) ?? { x: 0, y: 0 };
  const pr = vn.presses(f.pid);
  const b = pad.buttons ?? [];
  return {
    x: pad.x ?? 0, y: pad.y ?? 0,
    p: pr.has('0') || pr.has('a'), k: pr.has('1') || pr.has('b'), s: pr.has('2'),
    held: !!(pad.a || pad.b || b[2]),
  };
}

function aiInput(f, o) {
  const ai = f.ai;
  const inp = { x: ai.hx, y: ai.hy, p: false, k: false, s: false };
  for (const q of ai.queue) q.at--;
  while (ai.queue.length && ai.queue[0].at <= 0) inp[ai.queue.shift().b] = true;
  if (--ai.t > 0) return inp;
  const sk = ai.skill;
  ai.t = Math.round(16 - sk * 7 + rnd() * 10);
  ai.hy = 0;
  if (G.phase !== 'fight' || !['idle', 'walk', 'crouch', 'block'].includes(f.state)) { ai.hx = 0; return inp; }
  const dx = o.x - f.x, dist = Math.abs(dx), to = Math.sign(dx) || f.face;
  const hype = G.hype[f.side];
  const threat = (o.state === 'attack' || o.state === 'special') && dist < 95;
  const shot = G.projs.find(p => p.owner !== f && Math.sign(f.x - p.x) === Math.sign(p.vx) && Math.abs(f.x - p.x) < 110);
  const r = rnd();
  ai.hx = 0;
  if ((threat || shot) && r < 0.25 + sk * 0.35) {
    if (shot && rnd() < 0.4) { ai.hy = -1; ai.hx = to; }
    else { ai.hx = -to; ai.t = 14; }
    return inp;
  }
  const type = f.ch.special.type;
  if (hype >= SPECIAL_COST && r < 0.22 + sk * 0.2 && (type === 'shot' ? dist > 70 : dist < (type === 'rush' ? 130 : 60))) { ai.queue.push({ at: 1, b: 's' }); return inp; }
  if (hype < SPECIAL_COST && dist > 160 && r < 0.12) { ai.queue.push({ at: 1, b: 's' }); return inp; }
  if (dist > 62) {
    ai.hx = to;
    if (r < 0.08) { ai.hy = -1; ai.t = 6; }
    return inp;
  }
  if (o.y > 20 && r < 0.4) { ai.hy = 1; ai.queue.push({ at: 1, b: 'p' }); ai.t = 10; return inp; }
  if (dist > 36) {
    if (r < 0.38) ai.queue.push({ at: 1, b: 'k' });
    else if (r < 0.5) { ai.hy = 1; ai.queue.push({ at: 2, b: 'k' }); ai.t = 8; }
    else if (r < 0.7) ai.hx = to;
    else if (r < 0.85) ai.hx = -to;
    else ai.queue.push({ at: 1, b: 'p' });
    return inp;
  }
  if (r < 0.6) { ai.queue.push({ at: 1, b: 'p' }, { at: 9, b: 'p' }); if (rnd() < 0.5) ai.queue.push({ at: 18, b: 'p' }); ai.t = 22; }
  else if (r < 0.75) ai.queue.push({ at: 1, b: 'k' });
  else ai.hx = -to;
  return inp;
}

// ---- the fighter state machine -----------------------------------------------------------------
const FREE = ['idle', 'walk', 'crouch', 'land'];
function setState(f, s) { f.state = s; f.st = 0; }

function startMove(f, name, btn) {
  f.move = MOVES[name]; f.mt = 0; f.hits = 0; f.btn = btn;
  setState(f, 'attack');
  sfx.whiff(f.move.heavy);
}

function startSpecial(f) {
  const hype = G.hype[f.side];
  if (hype < SPECIAL_COST) {   // no hype yet: strike a pose (and earn some)
    setState(f, 'pose');
    f.hf = { t: 0, dip: 6, len: 12 };
    say('pose', POSE_WORDS[Math.floor(rnd() * POSE_WORDS.length)], f.side, '#ffd0f0');
    sfx.pose();
    return;
  }
  const big = hype >= 100;
  G.hype[f.side] = big ? 0 : hype - SPECIAL_COST;
  f.sp = { type: f.ch.special.type, big, hits: 0 };
  f.hits = 0; f.hitCD = 0;
  setState(f, 'special');
  say('special', (big ? 'SUPER ' : '') + f.ch.special.name + '!', f.side, big ? '#ffffff' : f.side ? '#ff9ad8' : '#ffc04a');
  sfx.special(f.sp.type);
  G.flash = Math.max(G.flash, big ? 0.5 : 0.25);
}

export function startFlip(f, big) {
  setState(f, 'flip');
  f.flipBig = big;
  f.hf = { t: 0, dip: 8, len: big ? 16 : 12 };
  G.slow = { f, t: 0, real: big ? 2.3 : 1.6, scale: big ? 0.24 : 0.3 };
  slowmo(true);
  sfx.flip(big);
}

function update(f, o) {
  if (f.flash > 0) f.flash--;
  if (f.hitstop > 0) { f.hitstop--; return; }
  f.st++;
  if (f.inv > 0) f.inv--;
  if (f.blink > 0) f.blink--; else if (Math.random() < 0.01) f.blink = 6;
  const inp = f.inp;
  const dir = Math.sign(o.x - f.x) || f.face;
  for (const k of ['p', 'k', 's']) { if (inp[k]) f.buf[k] = 8; else if (f.buf[k] > 0) f.buf[k]--; }
  const chord = f.buf.p > 4 && f.buf.k > 4;
  const want = chord || f.buf.s > 0 ? 's' : f.buf.p > 0 ? 'p' : f.buf.k > 0 ? 'k' : null;
  const consume = () => { f.buf.p = f.buf.k = f.buf.s = 0; };
  const fighting = G.phase === 'fight';
  f.blocking = false; f.crouching = false;
  if (f.y > 0 && ['idle', 'walk', 'crouch', 'land', 'flip', 'pose', 'hit', 'block', 'win', 'won', 'lose', 'down', 'getup'].includes(f.state)) {
    f.vy -= GRAV; f.y += f.vy; f.x += f.vx;
    if (f.y <= 0) { f.y = 0; f.vy = 0; }
  }

  switch (f.state) {
    case 'intro': {
      if (f.y > 0) { f.vy -= GRAV; f.y += f.vy; if (f.y <= 0) { f.y = 0; f.vy = 0; spark(f.x, FLOOR - 2, '#ffffff', 6); sfx.land(); } }
      target(f, f.y > 0 ? 'jump' : f.st % 120 < 60 ? 'strut' : 'vogue', 0.12);
      if (fighting) setState(f, 'idle');
      break;
    }
    case 'idle': case 'walk': case 'crouch': case 'land': {
      if (f.state === 'land' && f.st < 4) { target(f, 'crouch', 0.4); break; }
      if (!fighting) { f.vx = 0; target(f, 'idle', 0.15); break; }
      f.face = dir;
      f.crouching = inp.y > 0.5;
      f.blocking = inp.x * dir < -0.35;
      if (want) {
        consume();
        if (want === 's') startSpecial(f);
        else if (want === 'p') startMove(f, f.crouching ? 'upper' : 'jab', 'p');
        else startMove(f, f.crouching ? 'sweep' : 'kick', 'k');
        break;
      }
      if (inp.y < -0.55) {
        setState(f, 'jump');
        f.vy = 7.2; f.vx = Math.abs(inp.x) > 0.3 ? Math.sign(inp.x) * 2.1 : 0; f.airAtk = false;
        sfx.jump();
        break;
      }
      if (f.crouching) { if (f.state !== 'crouch') setState(f, 'crouch'); f.vx = 0; target(f, 'crouch', 0.35); break; }
      if (Math.abs(inp.x) > 0.3) {
        if (f.state !== 'walk') { f.state = 'walk'; }
        const fwd = Math.sign(inp.x) === dir;
        f.vx = Math.sign(inp.x) * (fwd ? 1.75 : 1.3);
        f.walkPh += 0.2 * (fwd ? 1 : -1);
        walkPose(f, fwd);
      } else {
        f.state = 'idle'; f.vx *= 0.5;
        target(f, f.blocking ? 'block' : 'idle', 0.2);
        f.tg.hip += Math.sin(f.st * 0.1) * 0.8;
      }
      if (f.blocking && f.state === 'walk') { f.tg.hands[0] = [9, 12, 'd']; f.tg.hands[1] = [8, 15, 'd']; }
      f.x += f.vx;
      break;
    }
    case 'jump': {
      f.vy -= GRAV; f.y += f.vy; f.x += f.vx;
      if ((want === 'p' || want === 'k') && !f.airAtk) { consume(); f.airAtk = true; f.move = MOVES.akick; f.mt = 0; f.hits = 0; f.state = 'attack'; sfx.whiff(false); }
      target(f, 'jump', 0.25);
      if (f.y <= 0) land(f);
      break;
    }
    case 'attack': {
      const m = f.move;
      f.mt++;
      if (m.air) { f.vy -= GRAV; f.y += f.vy; f.x += f.vx; if (f.y <= 0) { land(f); break; } }
      else { f.vx *= 0.7; f.x += f.vx; }
      const act = f.mt >= m.start && f.mt < m.start + m.active;
      target(f, f.mt < m.start ? m.p0 : m.p1, f.mt < m.start ? 0.45 : act ? 0.7 : 0.16);
      if (act && !f.hits) tryHit(f, o, m.box, m);
      // P+K pressed together (a frame or two apart): cancel the startup into the special
      if (f.mt < m.start && !m.air && (f.buf.s > 0 || (f.btn === 'p' && f.buf.k > 0) || (f.btn === 'k' && f.buf.p > 0))) { consume(); startSpecial(f); break; }
      if (m.next && want === 'p' && f.mt >= m.start + 1 && f.mt < m.start + m.active + m.rec) { consume(); startMove(f, m.next, 'p'); break; }
      if (!m.air && f.mt >= m.start + m.active + m.rec) { setState(f, 'idle'); }
      break;
    }
    case 'special': special(f, o); break;
    case 'flip': {
      const big = f.flipBig;
      if (f.st < 8) target(f, 'dip', 0.3);
      else if (f.st < 15) target(f, 'whip', 0.45);
      else target(f, 'strut', 0.2);
      if (f.st >= 8 && f.st % 2 === 0) for (const n of hairTips(f)) part({ kind: 'glitter', x: n.x, y: n.y, vx: (Math.random() - 0.5) * 0.8, vy: -0.3 - Math.random() * 0.5, life: 40, col: Math.random() < 0.5 ? '#ffffff' : f.side ? '#ff9ad8' : '#ffd060' });
      if (f.st === 12) { say('flip', '* HAIR FLIP *', f.side, '#ffffff'); G.flash = Math.max(G.flash, 0.35); }
      if (f.st >= (big ? 40 : 30)) setState(f, 'idle');
      break;
    }
    case 'pose': {
      target(f, f.st < 18 ? 'vogue' : 'kiss', 0.25);
      if (f.st === 20) {
        addHype(f.side, 10, 'pose');
        const h = f.sk.arms[0].h;
        part({ kind: 'heart', x: h[0], y: h[1], vx: f.face * 1.2, vy: -0.6, life: 50, col: '#ff4fa8' });
        for (let i = 0; i < 6; i++) part({ kind: 'glitter', x: f.sk.head[0], y: f.sk.head[1], vx: (Math.random() - 0.5) * 2, vy: -Math.random() * 1.5, life: 30, col: '#ffffff' });
      }
      if (f.st >= 34) setState(f, 'idle');
      break;
    }
    case 'hit': {
      f.vx *= 0.86; f.x += f.vx;
      target(f, 'hit', 0.5);
      if (--f.stun <= 0) { setState(f, 'idle'); f.combo = 0; }
      break;
    }
    case 'block': {
      f.blocking = true;
      f.vx *= 0.85; f.x += f.vx;
      target(f, 'block', 0.5);
      if (--f.stun <= 0) setState(f, 'idle');
      break;
    }
    case 'air': case 'ko': {
      if (f.y > 0 || f.vy > 0) {
        f.vy -= GRAV; f.y += f.vy; f.x += f.vx;
        target(f, 'air', 0.3);
        if (f.y <= 0) {
          f.y = 0; f.vy = 0; f.vx *= 0.4;
          sfx.thud(); G.shake = Math.max(G.shake, 3);
          for (let i = 0; i < 8; i++) part({ kind: 'dot', x: f.x + (Math.random() - 0.5) * 30, y: FLOOR - 1, vx: (Math.random() - 0.5) * 2, vy: -Math.random() * 1.5, life: 20, col: '#b090d0' });
          if (f.state === 'air') { setState(f, 'down'); }
        }
      } else { f.vx *= 0.8; f.x += f.vx; target(f, 'down', 0.3); }
      break;
    }
    case 'down': {
      f.vx *= 0.8; f.x += f.vx;
      target(f, 'down', 0.3);
      if (f.st >= 34) { setState(f, 'getup'); f.inv = 20; }
      break;
    }
    case 'getup': {
      target(f, 'crouch', 0.2);
      if (f.st >= 16) { setState(f, 'idle'); f.combo = 0; }
      break;
    }
    case 'win': {
      // victory: a hair flip, then a strut on loop
      if (f.st === 6) startFlip(f, true);
      else target(f, 'strut', 0.15);
      break;
    }
    case 'won': {
      const c = f.st % 200;
      if (c === 100) { f.hf = { t: 0, dip: 6, len: 12 }; sfx.pose(); }
      target(f, c < 100 ? 'strut' : c < 160 ? 'whip' : 'vogue', 0.12);
      break;
    }
    case 'lose': target(f, 'sulk', 0.1); break;
  }
}

function land(f) {
  f.y = 0; f.vy = 0; f.vx = 0;
  setState(f, 'land');
  sfx.land();
}

function walkPose(f, fwd) {
  target(f, 'idle', 0.3);
  const ph = f.walkPh;
  const t = f.tg;
  t.feet[0][0] = 9 + Math.sin(ph) * 9; t.feet[0][1] = Math.max(0, Math.cos(ph)) * 5;
  t.feet[1][0] = -8 - Math.sin(ph) * 9; t.feet[1][1] = Math.max(0, -Math.cos(ph)) * 5;
  t.hip = 39 + Math.abs(Math.sin(ph)) * 1.5;
  t.lean = fwd ? 0.12 : -0.04;
}

function target(f, name, k) {
  const src = POSES[name];
  const t = f.tg;
  t.hip = src.hip; t.hx = src.hx; t.lean = src.lean; t.head = src.head; t.spin = src.spin;
  for (let i = 0; i < 2; i++) {
    t.hands[i][0] = src.hands[i][0]; t.hands[i][1] = src.hands[i][1]; t.hands[i][2] = src.hands[i][2];
    t.feet[i][0] = src.feet[i][0]; t.feet[i][1] = src.feet[i][1];
  }
  f.poseK = k;
}

// ---- specials ----------------------------------------------------------------------------------
function special(f, o) {
  const sp = f.sp, big = sp.big, st = f.st;
  const fx = f.ch.special.fx;
  if (f.st % 2 === 0) fxTrail(f, fx, f.x, FLOOR - f.y - 52);
  if (sp.type === 'rush') {
    const dur = big ? 30 : 20;
    if (st < 10) { target(f, 'rush0', 0.3); f.vx = 0; }
    else if (st < 10 + dur && sp.hits < (big ? 6 : 3)) {
      f.vx = f.face * (big ? 5.6 : 5.0);
      f.x += f.vx;
      f.walkPh += 0.5;
      target(f, 'rush', 0.5);
      f.tg.feet[0][0] = 14 + Math.sin(f.walkPh) * 12; f.tg.feet[1][0] = -14 - Math.sin(f.walkPh) * 12;
      if (st % 3 === 0) ghost(f);
      if (f.hitCD > 0) f.hitCD--;
      else {
        const last = sp.hits === (big ? 5 : 2);
        if (tryHit(f, o, [-4, 30, 16, 84].map(v => v * K), { dmg: last ? (big ? 12 : 8) : 5, stun: 26, push: 1.2, launch: last ? [3.2, 5.5] : null, special: true, heavy: last })) { sp.hits++; f.hitCD = 5; }
      }
    } else {
      f.vx *= 0.7; f.x += f.vx;
      target(f, 'idle', 0.2);
      if (st >= 10 + dur + 6 || (sp.hits >= (big ? 6 : 3) && f.st > 10)) { sp.endT ??= st; if (st - sp.endT >= 4) startFlip(f, big); }
    }
  } else if (sp.type === 'shot') {
    if (st < 12) {
      target(f, 'shot0', 0.3);
      if (st % 2 === 0) part({ kind: 'glitter', x: f.x - f.face * 6 + (Math.random() - 0.5) * 16, y: FLOOR - f.y - 70 + (Math.random() - 0.5) * 16, vx: f.face * 0.5, life: 14, col: '#ffffff' });
    } else {
      if (st === 12) {
        const h = f.sk.arms[0].h;
        G.projs.push({ owner: f, x: h[0] + f.face * 6, h: FLOOR - h[1], vx: f.face * (big ? 4.2 : 4.6), fx, big, hits: 0, max: big ? 3 : 1, cd: 0, t: 0, dead: false });
        sfx.pew();
      }
      target(f, 'shot', 0.5);
      if (st >= 12 + 16) startFlip(f, big);
    }
  } else {   // rise
    if (st < 6) { target(f, 'rise0', 0.4); f.vx = 0; }
    else {
      if (st === 6) { f.vy = big ? 9.6 : 8.3; f.vx = f.face * 1.3; sfx.whiff(true); }
      f.vy -= GRAV; f.y += f.vy; f.x += f.vx;
      target(f, 'rise', 0.5);
      f.pose.spin = f.y > 0 ? (st - 6) * 0.42 : 0;
      if (st % 2 === 0) ghost(f);
      if (f.hitCD > 0) f.hitCD--;
      else if (f.vy > -2 && sp.hits < (big ? 4 : 2)) {
        const last = sp.hits === (big ? 3 : 1);
        if (tryHit(f, o, [-10, 32, 20, 104].map(v => v * K), { dmg: big ? 7 : 8, stun: 30, push: 0.5, launch: last ? [2.0, 6.5] : [0.4, 4.2], special: true, heavy: last })) { sp.hits++; f.hitCD = 6; }
      }
      if (f.y <= 0 && st > 8) { f.y = 0; f.vy = 0; f.vx = 0; f.pose.spin = 0; sfx.land(); startFlip(f, big); }
    }
  }
}

function ghost(f) {
  f.ghosts.push({ x: f.sprite.drawX, y: f.sprite.drawY, t: 0, src: null });
  if (f.ghosts.length > 4) f.ghosts.shift();
}

// ---- hits -------------------------------------------------------------------------------------
function tryHit(a, d, box, m) {
  if (d.inv > 0 || ['down', 'getup', 'ko', 'win', 'won', 'intro'].includes(d.state)) return false;
  const x0 = a.x + a.face * box[0], x1 = a.x + a.face * box[1];
  const hx0 = Math.min(x0, x1), hx1 = Math.max(x0, x1);
  const hy0 = a.y + box[2], hy1 = a.y + box[3];
  const crouch = d.state === 'crouch' || (d.state === 'block' && d.crouching) || d.state === 'down';
  const dy0 = d.y, dy1 = d.y + (crouch ? CROUCH : d.state === 'air' ? CROUCH : BODY);
  if (hx1 < d.x - HALF || hx0 > d.x + HALF || hy1 < dy0 || hy0 > dy1) return false;
  const cx = Math.max(hx0, Math.min(hx1, d.x - a.face * 8));
  const cy = FLOOR - (Math.max(hy0, dy0) + Math.min(hy1, dy1)) / 2;
  hurt(a, d, m, cx, cy);
  if (a.move === m) a.hits = 1;
  return true;
}

function hurt(a, d, m, cx, cy) {
  const dir = Math.sign(d.x - a.x) || a.face;
  const canBlock = d.y <= 0 && ['idle', 'walk', 'crouch', 'block', 'land'].includes(d.state);
  if (d.blocking && canBlock) {
    setState(d, 'block');
    d.crouching = d.inp.y > 0.5;
    d.stun = Math.round((m.stun ?? 16) * 0.6) + 4;
    d.vx = dir * (m.push ?? 2) * 0.8;
    if (m.special) d.hp = Math.max(1, d.hp - Math.ceil(m.dmg * 0.2));
    a.hitstop = d.hitstop = 4;
    sfx.block();
    spark(cx, cy, '#7af0ff', 6);
    addHype(d.side, 2, 'block');
    return;
  }
  let dmg = m.dmg * (G.hype[a.side] >= 100 ? 1.2 : 1) * (d.state === 'pose' ? 1.4 : 1);
  if (d.state === 'pose') say('rude', 'RUDE!', a.side, '#ff4a4a');
  dmg = Math.round(dmg);
  d.hp = Math.max(0, d.hp - dmg);
  d.flash = 4;
  d.combo++;
  if (d.combo >= 2) { a.comboShow = d.combo; say('combo', `${d.combo} HIT COMBO!`, a.side, '#ffe04f'); }
  const heavy = m.heavy || dmg >= 8;
  a.hitstop = d.hitstop = heavy ? 9 : 6;
  G.shake = Math.max(G.shake, heavy ? 5 : 2.5);
  spark(cx, cy, a.side ? '#ff7ad8' : '#ffb03a', heavy ? 14 : 8, heavy);
  sfx.hit(dmg);
  const rec = G.players.get(a.pid);
  if (rec && G.mode === 'tourney') rec.dealt += dmg;
  if (heavy && Math.random() < 0.6) part({ kind: 'word', x: cx, y: cy - 18, vy: -0.4, life: 40, text: WORDS[Math.floor(Math.random() * WORDS.length)], col: ['#ffe04f', '#ff7ad8', '#7af0ff'][Math.floor(Math.random() * 3)] });
  addHype(a.side, 4, 'hit');
  addHype(d.side, 3, 'hurt');
  if (d.state === 'special' || d.state === 'flip') { if (G.slow?.f === d) endSlow(); d.sp = null; }
  if (d.hp <= 0) { ko(a, d, dir); return; }
  if (m.launch || d.y > 0) {
    setState(d, 'air');
    const L = m.launch ?? [1.5, 4];
    d.vx = dir * L[0]; d.vy = L[1];
  } else {
    setState(d, 'hit');
    d.stun = m.stun ?? 16;
    d.vx = dir * (m.push ?? 2);
  }
  // pinned against the wall: the attacker bounces back instead
  if ((d.x <= WALL + 2 && dir < 0) || (d.x >= ARENA_W - WALL - 2 && dir > 0)) a.vx = -dir * (m.push ?? 2) * 0.7;
}

function ko(a, d, dir) {
  setState(d, 'ko');
  d.vx = dir * 3.2; d.vy = 7;
  a.hitstop = d.hitstop = 14;
  G.shake = 8;
  G.flash = 1;
  sfx.ko();
  endSlow();
  G.slow = { f: null, t: 0, real: 1.5, scale: 0.25, ko: true };
  slowmo(true);
  finishBout(a, d, a.hp >= HP ? 'perfect' : 'ko');
}

function endSlow() { G.slow = null; slowmo(false); }

// ---- projectiles ------------------------------------------------------------------------------
function stepProjectiles() {
  for (const p of G.projs) {
    p.t++;
    p.x += p.vx;
    if (p.t % 2 === 0) fxTrail(p.owner, p.fx, p.x - Math.sign(p.vx) * 6, FLOOR - p.h + 20);
    if (p.x < -40 || p.x > ARENA_W + 40 || p.t > 240) p.dead = true;
    if (p.cd > 0) { p.cd--; continue; }
    const d = G.fighters.find(f => f !== p.owner);
    if (!d) continue;
    const r = p.big ? 14 : 9;
    if (Math.abs(d.x - p.x) < r + HALF && p.h > d.y - r && p.h < d.y + BODY + r && !['down', 'getup', 'ko', 'win', 'won', 'intro'].includes(d.state) && d.inv <= 0) {
      p.hits++;
      const last = p.hits >= p.max;
      hurt(p.owner, d, { dmg: p.big ? 8 : 13, stun: 22, push: last ? 3.5 : 0.6, launch: last && p.big ? [2.5, 6] : null, special: true, heavy: true }, p.x, FLOOR - p.h);
      p.cd = 7;
      if (last) { p.dead = true; spark(p.x, FLOOR - p.h, '#ffffff', 16, true); }
    }
  }
  // two projectiles meeting cancel out in a shower of glitter
  for (const a of G.projs) for (const b of G.projs) {
    if (a !== b && !a.dead && !b.dead && a.owner !== b.owner && Math.abs(a.x - b.x) < 14) { a.dead = b.dead = true; poof((a.x + b.x) / 2, FLOOR - a.h, '#ffffff', 20); }
  }
  G.projs = G.projs.filter(p => !p.dead);
}

// ---- one fixed step of game time ------------------------------------------------------------------
export function step() {
  const [a, b] = G.fighters;
  if (!a || !b) return;
  for (const [f, o] of [[a, b], [b, a]]) {
    if (f.ai) f.ai.skill = o.pid ? 0.4 : 0.75;
    f.inp = f.ai ? aiInput(f, o) : humanInput(f);
  }
  update(a, b); update(b, a);
  // pushboxes: grounded fighters don't overlap
  const dx = b.x - a.x;
  if (Math.abs(dx) < PUSH && Math.abs(a.y - b.y) < 60 && !['down', 'ko'].includes(a.state) && !['down', 'ko'].includes(b.state)) {
    const push = (PUSH - Math.abs(dx)) / 2 * (Math.sign(dx) || 1);
    a.x -= push; b.x += push;
  }
  const maxSep = G.bw - 60;
  for (const [f, o] of [[a, b], [b, a]]) {
    f.x = Math.max(WALL, Math.min(ARENA_W - WALL, f.x));
    if (Math.abs(f.x - o.x) > maxSep) f.x = o.x + Math.sign(f.x - o.x) * maxSep;
  }
  stepProjectiles();
  for (const f of [a, b]) {
    blendPose(f.pose, f.tg, f.poseK ?? 0.2);
    if (f.state === 'special' && f.sp?.type === 'rise' && f.y > 0) f.pose.spin = f.tg.spin = (f.st - 6) * 0.42;
    f.sk = skeleton(f);
    let flip = -1;
    if (f.hf) {
      const h = f.hf;
      h.t++;
      flip = h.t < h.dip ? 0 : (h.t - h.dip) / h.len;
      if (flip > 1.6 || f.state === 'hit' || f.state === 'air' || f.state === 'ko') { f.hf = null; flip = -1; }
    }
    stepHair(f, f.sk, flip >= 0 ? 0.8 : 0, flip);
    f.hpLag += (f.hp - f.hpLag) * (f.hitstop > 0 ? 0 : 0.04);
    for (const g of f.ghosts) g.t++;
    f.ghosts = f.ghosts.filter(g => g.t < 12);
  }
  for (const p of G.parts) {
    p.t++;
    p.x += p.vx; p.y += p.vy; p.vy += p.g;
    if (p.kind === 'petal') { p.vx += Math.sin(p.t * 0.2) * 0.05; }
  }
  G.parts = G.parts.filter(p => p.t < p.life);
  if (G.phase === 'fight') {
    G.clock -= 1 / 60;
    if (G.clock <= 0) { G.clock = 0; timeUp(); }
  }
}

// ---- bouts ------------------------------------------------------------------------------------
function fillSlot(side, keep) {
  if (keep) return keep;
  while (G.queue.length) {
    const id = G.queue.shift();
    const rec = G.players.get(id);
    if (rec?.present) { rec.bouts++; return makeFighter(side, rec); }
  }
  return makeFighter(side, null);
}

export function startBout(fresh = false) {
  const prev = G.fighters;
  const keep = G.keep ?? [null, null];
  G.keep = null;
  if (fresh) {
    G.fighters = [];
    G.fighters[0] = fillSlot(0, null);
    G.fighters[1] = fillSlot(1, null);
  } else {
    const next = [keep[0] ? keep[0] : null, keep[1] ? keep[1] : null];
    for (const s of [0, 1]) if (!next[s]) next[s] = fillSlot(s, null);
    G.fighters = next;
  }
  for (const f of prev) if (!G.fighters.includes(f)) poof(f.x, FLOOR - 48, f.color, 22);
  G.fighters.forEach((f, s) => resetForBout(f, s, !prev.includes(f)));
  G.hype = G.hype.map(h => Math.min(h, SPECIAL_COST - 1));
  G.projs = [];
  G.phase = 'intro'; G.pt = 0;
  G.finish = null;
  if (G.mode === 'tourney') {
    G.bout++;
    const present = [...G.players.values()].filter(r => r.present);
    const everyone = present.every(r => r.bouts > 0);
    const elapsed = G.realT - G.startedAt;
    const left = vn.inEngine ? vn.timeLeft() : Infinity;
    G.final = left < 75 || (elapsed > G.target && everyone) || elapsed > G.target + 100;
    const humans = present.length;
    G.boutLen = humans >= 5 ? 30 : humans >= 3 ? 35 : 40;
    addMsg(G.final ? 'FINAL BOUT' : `BOUT ${G.bout}`, `${label(G.fighters[0])}  VS  ${label(G.fighters[1])}`, 1.9, 'bout');
  } else {
    G.boutLen = 40;
    addMsg(vn.inEngine ? 'WARM-UP' : 'DEMO', `${label(G.fighters[0])}  VS  ${label(G.fighters[1])}`, 1.9, 'bout');
  }
  G.clock = G.boutLen;
}

const label = f => (f.pid ? short(f.name) : 'CPU');

function finishBout(w, l, kind) {
  if (G.phase === 'finish') return;
  G.phase = 'finish'; G.pt = 0;
  G.finish = { w, l, kind, quote: w.ch.quotes[Math.floor(rnd() * w.ch.quotes.length)], streak: 0 };
  addMsg(kind === 'perfect' ? 'PERFECT K.O.!' : kind === 'time' ? 'TIME!' : 'K.O.!', null, 1.5, 'ko');
  if (G.mode === 'tourney') {
    const rw = G.players.get(w.pid), rl = G.players.get(l.pid);
    if (rw) { rw.wins++; rw.streak++; rw.best = Math.max(rw.best, rw.streak); G.finish.streak = rw.streak; }
    if (rl) { rl.losses++; rl.streak = 0; }
  }
}

function timeUp() {
  const [a, b] = G.fighters;
  let w = a.hp > b.hp ? a : b.hp > a.hp ? b : null;
  if (!w) w = G.hype[0] !== G.hype[1] ? (G.hype[0] > G.hype[1] ? a : b) : rnd() < 0.5 ? a : b;
  const l = w === a ? b : a;
  finishBout(w, l, 'time');
}

// After the finish: the loser goes to the back of the line, the winner stays (up to 3 in a row).
function rotate() {
  const { w, l } = G.finish;
  const rw = G.players.get(w.pid), rl = G.players.get(l.pid);
  if (rl?.present) G.queue.push(rl.id);
  let keepW = true;
  const waitingHumans = G.queue.filter(id => G.players.get(id)?.present).length;
  if (rw && rw.streak >= 3 && waitingHumans >= 2) {
    keepW = false; rw.streak = 0;
    G.queue.push(rw.id);
    G.events.push({ text: `${short(rw.name)} RETIRES UNDEFEATED!`, color: rw.color });
  }
  if (!w.pid) keepW = waitingHumans < 2;
  if (rw && !rw.present) keepW = false;
  G.keep = [null, null];
  if (keepW) G.keep[w.side] = w;
}

export function beginTourney() {
  G.mode = 'tourney';
  G.startedAt = G.realT;
  G.bout = 0;
  for (const r of G.players.values()) { r.wins = r.losses = r.bouts = r.streak = r.best = r.dealt = 0; }
  // everyone who's here lines up in join order
  G.queue = [...G.players.values()].filter(r => r.present).sort((a, b) => a.order - b.order).map(r => r.id);
  G.hype = [0, 0];
  endSlow();
  startBout(true);
}

export function results() {
  const recs = [...G.players.values()].filter(r => r.bouts > 0);
  recs.sort((a, b) => b.wins - a.wins || a.losses - b.losses || b.dealt - a.dealt);
  const top = recs[0];
  G.topId = top?.id ?? null;
  const ch = top ? ROSTER[top.ch] : null;
  const res = {
    message: top ? `${plain(top.name)} as ${titleCase(ch.name)} rules the rooftop with ${top.wins} win${top.wins === 1 ? '' : 's'}!` : 'What a show. The rooftop is still glowing.',
    scores: recs.slice(0, 16).map(r => ({ name: plain(r.name), score: `${r.wins}W ${r.losses}L`, color: r.color })),
  };
  if (top) res.winner = plain(top.name);
  return res;
}
const titleCase = s => s.toLowerCase().replace(/\b\w/g, c => c.toUpperCase());

/** Advance the bout flow in real time. Returns 'end' when the tournament is over. */
export function tick(realDt) {
  G.realT += realDt;
  G.pt += realDt;
  for (const m of G.msgs) m.t += realDt;
  G.msgs = G.msgs.filter(m => m.t < m.dur);
  for (const side of G.callouts) { for (const c of side) c.t += realDt; }
  G.callouts = G.callouts.map(s => s.filter(c => c.t < 1.6));
  if (G.slow) {
    G.slow.t += realDt;
    if (G.slow.t >= G.slow.real) endSlow();
  }
  G.letterbox += ((G.slow && !G.slow.ko ? 1 : 0) - G.letterbox) * Math.min(1, realDt * 6);
  G.shake *= Math.pow(0.02, realDt);
  G.flash = Math.max(0, G.flash - realDt * 2.5);
  if (G.phase === 'intro') {
    if (G.pt > 1.5 && !G.fightSaid) { G.fightSaid = true; addMsg('FIGHT!', null, 0.9, 'fight'); sfx.fight(); }
    if (G.pt > 2.0) { G.phase = 'fight'; G.pt = 0; G.fightSaid = false; }
  } else if (G.phase === 'fight') {
    const c = Math.ceil(G.clock);
    if (c <= 5 && c !== G.lastTick && c > 0) { G.lastTick = c; sfx.tick(false); }
  } else if (G.phase === 'finish') {
    const F = G.finish;
    if (G.pt > (F.kind === 'time' ? 1.0 : 1.7) && !F.cheered) {
      F.cheered = true;
      setState(F.w, 'win');
      if (F.kind === 'time') setState(F.l, 'lose');
      const nm = F.w.pid ? short(F.w.name) : F.w.ch.name;
      addMsg(`${nm} WINS!`, F.streak >= 2 ? `${F.streak} WIN STREAK!` : null, 3.2, 'win');
      sfx.fanfare();
    }
    if (G.mode === 'done') {
      // the champion keeps posing (and re-flipping) under the result box
    } else if (G.pt > 5.6) {
      if (G.mode === 'tourney' && G.final) {
        G.mode = 'done';
        G.result = results();
        setState(F.w, 'won');
        if (F.l.state !== 'ko') setState(F.l, 'lose');
        return 'end';
      }
      rotate();
      startBout();
    }
  }
  return null;
}

export function fighterOf(pid) { return G.fighters.find(f => f.pid === pid) ?? null; }
export function queuePos(pid) { const i = G.queue.indexOf(pid); return i < 0 ? 0 : i + 1; }
export function initDemo() { G.mode = 'warmup'; startBout(true); }
