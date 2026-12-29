// Ink Tide: every player is a tide of glowing ink that flows after their cursor.
// Ink that crashes into another colour bites it, drop by drop, and turns it.
// Last tide standing wins, or the biggest when the clock runs out.
//
// Each phone is a touchpad mapped onto the whole pool: where your finger is, your
// cursor glides (at a capped speed, so nobody's tide can teleport), and your tide
// follows it. Double-tap to Surge.
//
// Late joiners never restart anything: they take over an AI tide if there is
// one, or pour in as a fresh tide in the emptiest water, made of drops taken
// from the biggest tides. With nobody playing, AI tides keep the pool busy.
import vn from '/sdk/vibenight.js';
import { World, W, H, MAX_TEAMS, RULES } from './sim.js';
import { makeArena, pickKind, wallHeight } from './arenas.js';
import { Renderer } from './render.js';
import { Hud } from './hud.js';
import { Sound } from './sound.js';

const TICK = 1 / 40;           // sim ticks per second; a drop flows up to RULES.moves cells a tick
const MATCH_SECONDS = 120;     // the engine's cap (vibe.yaml) is a little longer
const ATTRACT_SECONDS = 80;    // an AI-only round restarts after this long
const AI_FILL = 4;             // AI tides fill the pool up to this many when few people play
const FILL = 0.30;             // share of the water that starts as ink
const CURSOR_SPEED = 180;      // cells per second at most, for every cursor (the pool is 400 wide)
const OVERSCAN = 1.1;          // the pad's middle 1/1.1 covers the whole pool: pad edges are hard to reach
const DOUBLE_TAP = 0.42;       // seconds between taps...
const TAP_SLOP = 0.15;         // ...landing within this many pad heights of each other
const SURGE_SECONDS = 3;
const SURGE_COOLDOWN = 12;
const DOMINANCE = 0.85;        // hold this share of all ink...
const DOMINANCE_HOLD = 4;      // ...for this many seconds to win outright
const EARLY_SECONDS = 15;      // joiners in the first seconds get a full share
const LATE_SHARE = 0.55;       // later joiners start smaller than the average tide
const PARTY_POINTS = [100, 80, 65, 55, 45, 40, 35, 30, 25, 20];   // by place, AI tides counted; the last one for everyone after

const PALETTE_NAMES = ['Red', 'Blue', 'Yellow', 'Green', 'Purple', 'Orange', 'Cyan', 'Pink', 'Lime', 'White', 'Rose', 'Sky'];
// AI tides take colours from the far end of the palette, so the first players' colours stay free
const AI_COLOURS = [6, 7, 8, 5, 4, 11, 10, 3, 2, 1, 0, 9];   // cyan, pink, lime, orange first: easy to tell apart

const hexRgb = hex => [1, 3, 5].map(i => parseInt(hex.slice(i, i + 2), 16) / 255);
const colourName = hex => PALETTE_NAMES[vn.palette.indexOf(hex)] ?? 'Ink';

const renderer = new Renderer();   // the GL canvas first, so the HUD sits on top
const hud = new Hud(vn);
const sound = new Sound(vn);
const aiRand = vn.rng((vn.seed ^ 0x5bd1e995) >>> 0);

let world = null;
let arenaKind = null;
let arenaName = null;
let teams = [];                    // by slot; null when free
let outList = [];                  // tides that ran dry this round, for the scores
const byPlayer = new Map();        // player id → team
let events = [];
let banner = null;
let clock = 0;                     // seconds since play started
let acc = 0;
let started = false;
let match = null;
let slowFor = 0;
let centroidAt = -1;
let lastFps = 60;

// ---- rounds -----------------------------------------------------------------

function newRound() {
  arenaKind = pickKind(vn.random, arenaKind);
  const shapeSeed = Math.floor(vn.random() * 2 ** 31);
  const arena = makeArena(arenaKind, vn.rng(shapeSeed));
  arenaName = arena.name;
  world = new World(arena.wall, shapeSeed ^ 0x6a09e667);
  renderer.setWalls(wallHeight(arena.wall));
  teams = new Array(MAX_TEAMS).fill(null);
  outList = [];
  byPlayer.clear();

  const n = AI_FILL;
  const spawns = spreadSpawns(n);
  const per = Math.floor(world.open * FILL / n);
  for (let i = 0; i < n; i++) {
    const t = makeTeam(i, vn.palette[AI_COLOURS[i]], null, spawns[i]);
    world.spawn(i, spawns[i], per);
  }
  for (const t of teams) if (t) computeField(t);
  match = { attract: true, over: false, start: clock, domSlot: -1, domSince: 0, nextRoundAt: 0 };
  banner = { title: arenaName, sub: 'Steer your tide · catch the others from behind', t: clock, hold: 2.5 };
  for (const p of vn.players) join(p);   // anyone who joined while the last AI round wound down
}

function makeTeam(slot, color, player, cell) {
  const x = cell % W + 0.5, y = Math.floor(cell / W) + 0.5;
  const t = {
    slot, color, rgb: hexRgb(color),
    label: player ? player.name : `${colourName(color)} AI`,
    human: !!player, playerId: player?.id ?? null,
    cx: x, cy: y, tx: x, ty: y, fieldCell: -1, fieldAt: -1,
    out: false, outAt: 0,
    surgeUntil: -1, surgeReady: 0, glow: 0,
    contact: 0, lastText: '', textAt: -9,
    low: Infinity,                   // the fewest drops this player has been down to
    ai: { tx: x, ty: y, next: 0, wob: aiRand() * 10 },
  };
  teams[slot] = t;
  return t;
}

// Well-separated open cells, chosen with vn.random so every projector agrees.
function spreadSpawns(k) {
  const open = [];
  for (let c = 0; c < world.wall.length; c++) if (!world.wall[c]) open.push(c);
  const sample = () => open[Math.floor(vn.random() * open.length)];
  const xy = c => [c % W, Math.floor(c / W)];
  const out = [sample()];
  while (out.length < k) {
    let best = -1, bestD = -1;
    for (let i = 0; i < 160; i++) {
      const c = sample();
      const [x, y] = xy(c);
      let d = Infinity;
      for (const s of out) { const [sx, sy] = xy(s); d = Math.min(d, Math.hypot(x - sx, y - sy)); }
      d = Math.min(d, x * 1.4, (W - x) * 1.4, y * 1.4, (H - y) * 1.4);   // not hard against the rim
      if (d > bestD) { bestD = d; best = c; }
    }
    out.push(best);
  }
  return out;
}

const alive = () => teams.filter(t => t && !t.out);
const freeColour = () => {
  const used = new Set([...alive().map(t => t.color), ...vn.players.map(p => p.color)]);
  for (const i of AI_COLOURS) if (!used.has(vn.palette[i])) return vn.palette[i];
  return vn.palette[AI_COLOURS[0]];
};

// The player's own colour, moving any AI tide that wears it to a free one.
function claimColour(t, color) {
  for (const o of alive()) {
    if (o !== t && o.color === color) {
      o.color = freeColour();
      o.rgb = hexRgb(o.color);
      if (!o.human) o.label = `${colourName(o.color)} AI`;
    }
  }
  t.color = color;
  t.rgb = hexRgb(color);
}

// ---- players ----------------------------------------------------------------

function join(p) {
  if (byPlayer.has(p.id)) return;
  if (match.over) {
    // an AI-only round is winding down: the next pool (in a few seconds) picks this player up
    vn.toPhone(p.id, { text: match.attract ? 'A fresh pool is pouring. Get ready!' : 'This round is wrapping up. Catch the next one!' });
    return;
  }
  const live = alive();
  const fair = world.count / (live.length + 1);
  const want = Math.round(fair * (clock - match.start < EARLY_SECONDS ? 1 : LATE_SHARE));
  const ais = live.filter(t => !t.human).sort((a, b) => world.teamCount[b.slot] - world.teamCount[a.slot]);
  let t, verb;
  if (ais.length) {
    // hand over an AI tide (the one in the player's colour, else the biggest), topped up if it's small
    t = ais.find(a => a.color === p.color) ?? ais[0];
    verb = `took over the ${colourName(t.color).toLowerCase()} tide`;
    t.human = true;
    t.playerId = p.id;
    t.label = p.name;
    claimColour(t, p.color);
    const short = want - world.teamCount[t.slot];
    if (short > 0) pour(t, takeFromBiggest(short, want));
  } else {
    t = pourIn(p, want);
    verb = 'poured in';
  }
  if (!t) { vn.toPhone(p.id, { text: 'The pool is full. Watch this one!' }); return; }
  byPlayer.set(p.id, t);
  for (const o of outList) if (o.playerId === p.id) o.playerId = null;   // back in: only this tide scores
  t.tx = t.cx; t.ty = t.cy;            // the cursor waits where it is until the first touch
  t.surgeReady = clock + 3;
  if (match.attract) {
    // the AI warm-up becomes a real match without resetting anything; just make sure there's time to play
    match.attract = false;
    match.start = Math.max(match.start, clock - (MATCH_SECONDS - 90));
  }
  addEvent(`${p.name} ${verb}`, t.color);
  sound.pour();
  vn.toPhone(p.id, { text: `You're the ${colourName(t.color).toLowerCase()} tide! Drag to steer · double-tap to Surge` });
  t.lastText = '';
  t.textAt = clock + 2.5;   // let that message stay up a moment
}

// Drops taken evenly from the tides bigger than `keep`, in proportion to how much bigger.
function takeFromBiggest(n, keep) {
  const donors = alive().map(t => ({ t, extra: world.teamCount[t.slot] - keep })).filter(d => d.extra > 0);
  const extra = donors.reduce((s, d) => s + d.extra, 0);
  if (extra <= 0) return [];
  n = Math.min(n, extra);
  const take = [];
  for (const d of donors) take.push(...world.pick(d.t.slot, Math.round(n * d.extra / extra)));
  return take;
}

// Pour drops into team t in the emptiest water; returns the cell they landed around.
function pour(t, drops) {
  const cursors = alive().filter(o => o !== t).map(o => world.cellAt(o.cx, o.cy));
  const center = world.freestCell(cursors, vn.random);
  if (drops.length) world.relocate(drops, t.slot, center);
  return center;
}

// A fresh tide in the emptiest water, made of drops from the biggest tides.
function pourIn(p, want) {
  const slot = teams.findIndex(t => !t || t.out);
  if (slot < 0) return null;
  const size = Math.max(Math.min(400, world.count * 0.2), want);
  const drops = takeFromBiggest(size, size);
  if (!drops.length) return null;
  const t = makeTeam(slot, p.color, p, 0);
  claimColour(t, p.color);
  const center = pour(t, drops);
  t.cx = center % W + 0.5;
  t.cy = Math.floor(center / W) + 0.5;
  t.ai.tx = t.cx; t.ai.ty = t.cy;
  computeField(t);
  return t;
}

function leave(p) {
  const t = byPlayer.get(p.id);
  if (!t) return;
  byPlayer.delete(p.id);
  if (t.out) return;
  t.human = false;
  t.playerId = null;
  t.label = `${p.name} (AI)`;
  t.ai.next = 0;
  addEvent(`${p.name} left · an AI steers their tide`, t.color);
  if (!vn.players.length && !match.over) match.attract = true;
}

function surge(t) {
  if (t.out || clock < t.surgeReady) return;
  t.surgeUntil = clock + SURGE_SECONDS;
  t.surgeReady = clock + SURGE_COOLDOWN;
  sound.surge();
  if (t.playerId) vn.vibrate(t.playerId, 60);
}

function addEvent(text, color) {
  events.unshift({ text, color, t: clock });
  events = events.slice(0, 5);
}

// ---- steering ---------------------------------------------------------------

// Touchpad: the pad maps onto the whole pool (with a little overscan). Standalone, the
// mouse acts as the pad over the whole window, so map it onto the pool as drawn instead.
const taps = new Map();   // player id → { at, x, y } of their last touch start, for double-taps
vn.onInput((p, input) => {
  if (input.type !== 'touch') return;
  const t = byPlayer.get(p.id);
  if (!t || t.out) return;
  if (vn.inEngine) {
    t.tx = W * Math.min(1, Math.max(0, (input.x - 0.5) * OVERSCAN + 0.5));
    t.ty = H * Math.min(1, Math.max(0, (input.y - 0.5) * OVERSCAN + 0.5));
  } else {
    const r = hud.layout();
    t.tx = W * Math.min(1, Math.max(0, (input.x * innerWidth - r.x) / r.w));
    t.ty = H * Math.min(1, Math.max(0, (input.y * innerHeight - r.y) / r.h));
  }
  if (input.phase === 'start') {
    // a double-tap, measured in pad heights (x unstretched by the pad's aspect), on the phone's own clock
    const now = input.t / 1000, ux = input.x * (input.aspect ?? 0.5), uy = input.y;
    const last = taps.get(p.id);
    if (last && now - last.at < DOUBLE_TAP && Math.hypot(ux - last.x, uy - last.y) < TAP_SLOP) { surge(t); taps.delete(p.id); }
    else taps.set(p.id, { at: now, x: ux, y: uy });
  }
});

function steerHuman(t, dt) {
  // a pad (the keyboard when testing standalone) steers by velocity and A surges
  const pad = vn.pad(t.playerId);
  const mag = Math.min(1, Math.hypot(pad.x, pad.y));
  if (mag > 0.08) {
    const sp = CURSOR_SPEED * ((mag - 0.08) / 0.92) ** 1.3;
    t.cx += (pad.x / mag) * sp * dt;
    t.cy += (pad.y / mag) * sp * dt;
    t.tx = t.cx; t.ty = t.cy;
  } else {
    // glide toward the finger: quick when far, easing in, never faster than everyone else's cap
    const dx = t.tx - t.cx, dy = t.ty - t.cy, d = Math.hypot(dx, dy);
    if (d > 0.05) {
      const step = Math.min(d, Math.min(CURSOR_SPEED, 10 + d * 10) * dt);
      t.cx += dx / d * step;
      t.cy += dy / d * step;
    }
  }
  const pr = vn.presses(t.playerId);
  if (pr.has('a') || pr.has('0')) surge(t);
}

function randomDrop(slot) {
  for (let k = 0; k < 60; k++) {
    const i = Math.floor(aiRand() * world.count);
    if (world.team[i] === slot) return world.pos[i];
  }
  return -1;
}

function retarget(t) {
  const ai = t.ai;
  ai.next = clock + 1.5 + aiRand() * 2.5;
  if (centroidAt !== world.tick) { world.centroids(); centroidAt = world.tick; }
  const mine = world.teamCount[t.slot];
  const mx = world.sumX[t.slot] / Math.max(1, mine), my = world.sumY[t.slot] / Math.max(1, mine);
  const foes = alive().filter(o => o !== t && world.teamCount[o.slot] > 0);
  if (!foes.length) { ai.tx = 20 + aiRand() * (W - 40); ai.ty = 20 + aiRand() * (H - 40); return; }
  const centre = o => [world.sumX[o.slot] / world.teamCount[o.slot], world.sumY[o.slot] / world.teamCount[o.slot]];
  const avg = foes.reduce((s, o) => s + world.teamCount[o.slot], 0) / foes.length;
  if (mine < avg * 0.35 && aiRand() < 0.6) {
    // outnumbered: slip away to the water farthest from everyone
    let best = null, bestD = -1;
    for (let k = 0; k < 14; k++) {
      const x = 8 + aiRand() * (W - 16), y = 8 + aiRand() * (H - 16);
      let d = Infinity;
      for (const o of foes) { const [ox, oy] = centre(o); d = Math.min(d, Math.hypot(x - ox, y - oy)); }
      if (d > bestD) { bestD = d; best = [x, y]; }
    }
    [ai.tx, ai.ty] = best;
    return;
  }
  // pick a victim: weaker and nearer tides are likelier
  const w = foes.map(o => { const [ox, oy] = centre(o); return 1 / ((world.teamCount[o.slot] + 300) * (Math.hypot(ox - mx, oy - my) + 40)); });
  let r = aiRand() * w.reduce((a, b) => a + b, 0), foe = foes[0];
  for (let i = 0; i < foes.length; i++) { r -= w[i]; if (r <= 0) { foe = foes[i]; break; } }
  const cell = randomDrop(foe.slot);
  let [tx, ty] = cell >= 0 ? [cell % W, Math.floor(cell / W)] : centre(foe);
  // aim past it, so the tide wraps around instead of hitting head-on
  const dx = tx - mx, dy = ty - my, len = Math.hypot(dx, dy) || 1;
  const over = 8 + aiRand() * 26;
  ai.tx = Math.max(4, Math.min(W - 4, tx + (dx / len) * over));
  ai.ty = Math.max(4, Math.min(H - 4, ty + (dy / len) * over));
}

function steerAI(t, dt) {
  const ai = t.ai;
  if (clock >= ai.next) retarget(t);
  const dx = ai.tx - t.cx, dy = ai.ty - t.cy, d = Math.hypot(dx, dy);
  const sp = CURSOR_SPEED * 0.7 * Math.min(1, d / 12);
  if (d > 0.5) {
    const wob = Math.sin(clock * 1.7 + ai.wob) * 0.35;
    const ux = dx / d, uy = dy / d;
    t.cx += (ux - uy * wob) * sp * dt;
    t.cy += (uy + ux * wob) * sp * dt;
  }
  if (t.contact > 25 && clock >= t.surgeReady && aiRand() < dt * 0.6) surge(t);
}

// ---- fields -----------------------------------------------------------------

function computeField(t) {
  const cell = world.cellAt(t.cx, t.cy);
  world.computeField(t.slot, cell);
  t.fieldCell = cell;
  t.fieldAt = clock;
}

// Recompute the fields of tides whose cursor moved, stalest first, within a time budget. Each tide's
// field is redone at most 20 times a second: a field a few cells behind a racing cursor is invisible,
// and recomputing every tide every frame would eat the frame.
function updateFields(budgetMs) {
  const t0 = performance.now();
  const dirty = alive().filter(t => {
    const c = world.cellAt(t.cx, t.cy);
    if (c === t.fieldCell) return false;
    const dx = Math.abs(c % W - t.fieldCell % W), dy = Math.abs(((c / W) | 0) - ((t.fieldCell / W) | 0));
    const age = clock - t.fieldAt;
    return age >= 0.05 && (Math.max(dx, dy) >= 2 || age > 0.12);
  }).sort((a, b) => a.fieldAt - b.fieldAt);
  for (let i = 0; i < dirty.length; i++) {
    if (i > 0 && performance.now() - t0 > budgetMs) break;
    computeField(dirty[i]);
  }
}

// ---- the match --------------------------------------------------------------

function checkMatch() {
  for (const t of alive()) {
    if (t.human && !match.over) t.low = Math.min(t.low, world.teamCount[t.slot]);
    if (world.teamCount[t.slot] > 0) continue;
    t.out = true;
    t.outAt = clock;
    outList.push(t);
    addEvent(`${t.label} ran dry`, t.color);
    sound.glug();
    if (t.playerId) {
      vn.toPhone(t.playerId, { text: 'Your tide ran dry. Cheer on the rest!' });
      vn.vibrate(t.playerId, 300);
      t.lastText = 'out';
    }
  }
  const live = alive().sort((a, b) => world.teamCount[b.slot] - world.teamCount[a.slot]);
  if (match.over) {
    if (match.attract && clock >= match.nextRoundAt) newRound();
    return;
  }
  const top = live[0];
  if (!top) { finish(null, 'Every tide ran dry'); return; }
  if (live.length === 1) { finish(top, 'Last tide standing!'); return; }
  if (world.teamCount[top.slot] >= world.count * DOMINANCE) {
    if (match.domSlot !== top.slot) { match.domSlot = top.slot; match.domSince = clock; }
    else if (clock - match.domSince >= DOMINANCE_HOLD) { finish(top, `Flooded ${Math.round(DOMINANCE * 100)}% of the pool`); return; }
  } else match.domSlot = -1;
  const elapsed = clock - match.start;
  if (match.attract) {
    if (elapsed >= ATTRACT_SECONDS) finish(top, 'Biggest tide when the tide turned');
    return;
  }
  if (!live.some(t => t.human)) {
    if (vn.players.length) finish(top, 'The AI tides took this one');
    else match.attract = true;
    return;
  }
  // the match length, or just before the engine's own cap (vibe.yaml seconds), whichever comes first
  if (elapsed >= MATCH_SECONDS || vn.timeLeft() < 1.5) finish(top, 'Biggest tide at the bell');
}

function finish(winner, message) {
  match.over = true;
  if (match.attract) {
    // nobody's playing: show who won and pour a fresh pool
    banner = { title: winner ? `${winner.label} wins` : 'Dry pool', sub: 'Join on your phone to take over a tide', t: clock, hold: 3.5 };
    match.nextRoundAt = clock + 5;
    return;
  }
  const live = alive().sort((a, b) => world.teamCount[b.slot] - world.teamCount[a.slot]);
  const ranked = [...live, ...[...outList].sort((a, b) => b.outAt - a.outAt)];
  const scores = ranked.map((t, i) => ({
    ...(t.playerId && { id: t.playerId, points: PARTY_POINTS[Math.min(i, PARTY_POINTS.length - 1)] }),
    name: t.label.slice(0, 40),
    score: t.out ? 'ran dry' : world.teamCount[t.slot],
    color: t.color,
  }));
  highlight(winner, live[1]);
  vn.end({ winner: winner ? winner.label.slice(0, 40) : undefined, message, scores });
  for (const t of ranked) {
    if (!t.playerId) continue;
    const place = ranked.indexOf(t) + 1;
    vn.toPhone(t.playerId, { text: t === winner ? 'Your tide won! 🌊' : `You placed #${place} of ${ranked.length}` });
    if (t === winner) vn.vibrate(t.playerId, 400);
  }
}

// The best moment of the match, if it had one, for a later show to call back to.
function highlight(winner, second) {
  const drops = n => n.toLocaleString('en-US');
  const people = [...byPlayer.values()], seconds = Math.round(clock - match.start);
  const lead = winner && second ? world.teamCount[winner.slot] - world.teamCount[second.slot] : Infinity;
  if (winner?.human && winner.low <= world.count * 0.03) {
    vn.highlight(`${winner.label}'s ink was down to its last ${drops(winner.low)} drops out of ${drops(world.count)}, and still came back to win the pool`, { players: [winner.playerId], emoji: '🌊' });
  } else if (lead <= world.count * 0.02 && (winner.human || second.human)) {
    vn.highlight(`${winner.label}'s tide beat ${second.label}'s by just ${drops(lead)} drops of ink out of ${drops(world.count)}`, { players: [winner.playerId, second.playerId].filter(Boolean), emoji: '🫧' });
  } else if (people.length > 1 && people.every(t => t.out)) {
    const names = people.map(t => t.label);
    const who = names.length > 2 ? `${names[0]}, ${names[1]} and ${names.length - 2} more` : names.join(' and ');
    vn.highlight(`The computer's ink tides swallowed ${who} whole, with ${Math.max(0, MATCH_SECONDS - seconds)} seconds still on the clock`, { players: people.map(t => t.playerId), emoji: '🤖' });
  } else if (winner?.human && people.length > 1 && seconds <= 45) {
    vn.highlight(`${winner.label}'s ink flooded the whole pool in only ${seconds} seconds`, { players: [winner.playerId], emoji: '🌊' });
  }
}

function phoneStatus() {
  const live = alive().sort((a, b) => world.teamCount[b.slot] - world.teamCount[a.slot]);
  for (const t of live) {
    if (!t.playerId || clock < t.textAt + 1.5 || match.over) continue;
    const n = world.teamCount[t.slot];
    const s = clock < t.surgeUntil ? 'SURGING!' : clock >= t.surgeReady ? 'Double-tap to Surge' : `Surge in ${Math.ceil(t.surgeReady - clock)}s`;
    const text = `${n.toLocaleString('en-US')} drops · #${live.indexOf(t) + 1} of ${live.length} · ${s}`;
    if (text !== t.lastText) { vn.toPhone(t.playerId, { text }); t.lastText = text; }
    t.textAt = clock;
  }
}

// ---- the loop ---------------------------------------------------------------

const perf = { sim: 0, fields: 0, step: 0, draw: 0 };   // ms: whole sim part of a frame, field updates, one world.step, drawing
const ema = (k, v) => { perf[k] += (v - perf[k]) * 0.05; };

function frame(dt) {
  const f0 = performance.now();
  if (started) {
    clock += dt;
    for (const t of alive()) {
      if (t.human) steerHuman(t, dt); else steerAI(t, dt);
      t.cx = Math.max(2, Math.min(W - 2, t.cx));
      t.cy = Math.max(2, Math.min(H - 2, t.cy));
      const surging = clock < t.surgeUntil;
      world.bite[t.slot] = surging ? RULES.bite * 2 : RULES.bite;
      t.glow += ((surging ? 1 : 0) - t.glow) * Math.min(1, dt * 8);
    }
    const u0 = performance.now();
    updateFields(lastFps < 30 ? 2.5 : 4);
    ema('fields', performance.now() - u0);
    acc += dt;
    let steps = 0;
    const maxSteps = lastFps < 20 ? 1 : 2;
    while (acc >= TICK && steps < maxSteps) {
      const s0 = performance.now();
      world.step();
      ema('step', performance.now() - s0);
      acc -= TICK; steps++;
    }
    if (acc > TICK * 2) acc = 0;   // too slow to keep up: let the tide run slower rather than stall
    ema('sim', performance.now() - f0);
    let churn = 0;
    for (const t of alive()) {
      const g = world.gained[t.slot], l = world.lost[t.slot];
      t.contact = t.contact * Math.exp(-dt * 2) + g + l;
      churn += g;
      if (g > 3 && aiRand() < 0.25) sound.plink(t.slot + Math.floor(aiRand() * 3), Math.min(0.06, 0.015 + g * 0.002));
    }
    world.gained.fill(0);
    world.lost.fill(0);
    sound.update(world.moves / Math.max(1, world.count * 3), churn);   // moves counts every cell flowed
    checkMatch();
    phoneStatus();
  }

  // shed resolution when frames are slow (CI has no GPU)
  lastFps = vn.fps;
  slowFor = lastFps < 28 ? slowFor + dt : 0;
  if (slowFor > 2 && renderer.quality > 0.5) { renderer.quality -= 0.25; slowFor = 0; }

  const d0 = performance.now();
  const rect = hud.layout();
  const live = alive();
  renderer.draw(world, rect, live);
  const shown = [...live, ...outList.filter(t => t.playerId && byPlayer.get(t.playerId) === t)];
  for (const t of shown) t.count = t.out ? 0 : world.teamCount[t.slot];
  const left = Math.max(0, Math.min((match.attract ? ATTRACT_SECONDS : MATCH_SECONDS) - (clock - match.start), vn.timeLeft() - 1.5));
  const clockText = match.over ? '0:00' : `${Math.floor(left / 60)}:${String(Math.floor(left % 60)).padStart(2, '0')}`;
  hud.draw({
    rect, teams: shown, total: world.count,
    clock: { text: clockText, warn: left < 20 && !match.over },
    events, banner, time: clock,
    hint: !byPlayer.size && !match.over && clock - (banner?.t ?? -99) > 3 ? 'Join on your phone to take over a tide' : null,
  });
  ema('draw', performance.now() - d0);
}

// For test scripts: a snapshot of the game (read from the page with evaluate()).
window.inkTide = () => ({
  fps: Math.round(vn.fps), quality: renderer.quality, clock: Math.round(clock * 10) / 10,
  arena: arenaName, kind: arenaKind, drops: world.count, attract: match.attract, over: match.over, matchStart: match.start,
  ms: Object.fromEntries(Object.entries(perf).map(([k, v]) => [k, Math.round(v * 100) / 100])),
  teams: alive().map(t => ({ label: t.label, human: t.human, count: world.teamCount[t.slot] })),
  out: outList.map(t => t.label),
});
// For test scripts: a tide's cursor, target and surge state, by its label.
window.inkTideCursor = label => {
  const t = alive().find(o => o.label === label);
  return t && { cx: +t.cx.toFixed(1), cy: +t.cy.toFixed(1), tx: +t.tx.toFixed(1), ty: +t.ty.toFixed(1), surging: clock < t.surgeUntil };
};
// For test scripts: run the match clock forward (to test endings without waiting).
window.inkTideSkip = seconds => { match.start -= seconds; };

newRound();
vn.onJoin(join);
vn.onLeave(leave);
vn.onStart(() => { started = true; sound.start(); });
vn.onEnd(() => sound.stop());
vn.loop(frame);
vn.ready();
