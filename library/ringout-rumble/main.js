// Ringout Rumble: a party platform fighter. Warm-up (CPUs spar, joined players practise) →
// countdown → 3-stock brawl → sudden death if time runs out → podium → vn.end.
// players.join is 'anytime', so the engine has no lobby of its own: the warm-up countdown runs
// here, and people who join mid-match drop in from the respawn halo (see lateJoin).
import vn from '/sdk/vibenight.js';
import {
  WORLD_W, WORLD_H, DT, STOCKS, MAIN, NO_INPUT, BODY_H,
  makeGame, makeFighter, placeFighter, stepGame, dropComet, dropItem, ITEM_KINDS, PLATS,
} from './game.js';
import { cpuInput, lookTarget } from './ai.js';
import {
  drawBackground, drawStage, drawFighter, drawShots, drawComets, drawItems, drawParts, drawBeams, drawHud,
  drawOffscreen, bigText, fx, stepParts, parts, beams, ordinal, roundRect, rgba,
} from './draw.js';
import { sfx, setSound, fadeOut, frame as soundFrame } from './sound.js';
import { music } from './music.js';

// Shared, screen-synced randomness for anything that changes the game.
const rand = () => (vn.random ? vn.random() : Math.random());

const FIGHT_SECONDS = 140;
const SUDDEN_SECONDS = 20;
const COUNTDOWN = 3;
const WARMUP = 15;           // seconds of warm-up once someone has joined (the engine lobby used to be 20)
const PARTY_POINTS = [100, 80, 65, 55, 45, 40];   // by place, CPUs counted; the last one for everyone after
const CPU_PAD = 3;           // mid-match, CPUs only pad the field up to this many fighters
const CPU_NAMES = ['Bramble', 'Nimbus', 'Pebble', 'Gusto', 'Mochi', 'Rumpus', 'Taffy', 'Ziggy'];

const c = vn.canvas({ background: '#07081f' });
const ctx = c.ctx;

let G = makeGame({ infinite: true });
let mode = 'lobby';          // lobby · countdown · fight · suddenIntro · sudden · finale · podium · done
let modeT = 0, matchT = 0, suddenT = 0, cometT = 0, busyT = 0, itemT = 4;
let humansAtStart = 0;       // humans who fought this match (late joiners count too)
let started = false;         // vn.onStart has fired: the warm-up clock may run
let warmT = 0;               // seconds of warm-up so far (only counts while someone has joined)
let startVotes = new Set();  // player ids who tapped Start on their phone during the warm-up
const notes = [];            // "<name> joined!" pop-ups: { text, color, t }
let decided = null;          // { order, how }
let banner = null;           // { text, t, dur, grad }
let slow = 0;
let shakeMag = 0;
let whiteout = 0;
let ended = false;
let lift = 0;
let frozenClock = null;
let speed = 1;               // test hook: sim speed multiplier
let autopilot = false;       // test hook: CPUs drive the human fighters
const cam = { s: 1, ox: 0, oy: 0, ready: false };
const pending = new Map();   // fighter id → edges seen since the last sim step
const phoneSent = new Map(); // player id → { json, at }
const confetti = [];
let cpuSerial = 0;

// ---- roster ------------------------------------------------------------------------------
function humanFighter(p, i) {
  return makeFighter({ id: p.id, name: p.name || `Player ${i + 1}`, color: p.color, playerId: p.id, look: i % 6 });
}

function cpuFighter(used, skill, infinite = false) {
  const color = vn.palette.find(col => !used.has(col)) ?? vn.palette[cpuSerial % 12];
  used.add(color);
  const name = CPU_NAMES[cpuSerial % CPU_NAMES.length];
  const f = makeFighter({ id: `cpu-${cpuSerial}`, name, color, cpu: true, look: (cpuSerial + 3) % 6, skill, stocks: infinite ? 99 : STOCKS });
  cpuSerial++;
  return f;
}

const humans = () => G.fighters.filter(f => f.playerId);
const freeLook = () => { for (let i = 0; i < 6; i++) if (!G.fighters.some(f => f.look === i)) return i; return G.fighters.length % 6; };

// Lobby: everyone who joined warms up with infinite lives; a couple of CPUs spar with them.
function syncLobby() {
  if (mode !== 'lobby') return;
  const present = vn.players;
  for (const p of present) {
    if (G.fighters.some(f => f.playerId === p.id)) continue;
    const f = humanFighter(p, G.fighters.filter(o => o.playerId).length);
    f.stocks = 99; f.look = freeLook();
    G.fighters.push(f);
    f.state = 'ko'; f.st = 78;   // appears on the respawn halo next step
  }
  for (const f of [...G.fighters]) {
    if (f.playerId && !present.some(p => p.id === f.playerId)) G.fighters.splice(G.fighters.indexOf(f), 1);
  }
  const want = present.length >= 4 ? 0 : present.length >= 2 ? 1 : 2;
  let cpus = G.fighters.filter(f => f.cpu);
  while (cpus.length > want) {
    const f = cpus.pop();
    fx.sparkle(f.x, f.y - BODY_H / 2, f.color, 10);
    G.fighters.splice(G.fighters.indexOf(f), 1);
  }
  const used = new Set(G.fighters.map(f => f.color));
  for (const p of present) used.add(p.color);
  while (cpus.length < want) {
    const f = cpuFighter(used, 0.75, true);
    f.look = freeLook();
    G.fighters.push(f);
    placeFighter(f, cpus.length % 2 ? 1180 : 740);
    cpus.push(f);
  }
}

function startMatch() {
  G = makeGame();
  parts.length = 0; beams.length = 0; confetti.length = 0;
  pending.clear();
  const ps = vn.players;
  const used = new Set(ps.map(p => p.color));
  ps.forEach((p, i) => G.fighters.push(humanFighter(p, i)));
  const ncpu = ps.length === 1 ? 2 : ps.length === 0 ? 3 : 0;
  for (let k = 0; k < ncpu; k++) G.fighters.push(cpuFighter(used, ps.length ? 0.3 + 0.15 * k : 0.7));
  const n = G.fighters.length;
  G.fighters.forEach((f, i) => { f.look = i % 6; placeFighter(f, 520 + (i + 0.5) * (880 / n)); });
  humansAtStart = ps.length;
  itemT = 5;
  mode = 'countdown'; modeT = 0; matchT = 0;
  decided = null; ended = false; lift = 0; banner = null; slow = 0;
  startVotes.clear();
  vn.busy();
}

// ---- joining and leaving mid-match ------------------------------------------------------------
const note = (text, color) => notes.push({ text, color, t: 0 });
// Modes where a newcomer gets a fighter straight away. In sudden death, the finale and the
// podium they watch and play in the next match (a replay or the next time Rumble comes round).
const OPEN_MODES = ['countdown', 'fight'];

function lateJoin(p) {
  if (!OPEN_MODES.includes(mode) || decided) return;
  let f = G.fighters.find(o => o.playerId === p.id);
  if (f && !f.left) return;                     // already fighting (or knocked out fair and square)
  // A fair start: as many lives as the worst-off fighter still standing (at least 1, at most 3).
  const living = standingNow().filter(o => o !== f);
  const stocks = Math.max(1, Math.min(STOCKS, ...living.map(o => o.stocks)));
  if (f) {                                      // back after their phone dropped: reuse the card
    f.left = false; f.place = 0; f.damage = 0;
  } else {
    f = humanFighter(p, humans().length);
    f.look = freeLook();
    G.fighters.push(f);
  }
  f.stocks = mode === 'countdown' ? STOCKS : stocks;
  if (mode === 'countdown') {
    placeFighter(f, 520 + rand() * 880);
  } else {
    f.state = 'ko'; f.st = 78;                  // onto the respawn halo next step: drops in, invulnerable
  }
  humansAtStart++;
  note(`${f.name} joined!`, f.color);
  sfx.respawn();
  trimCpus(f.color);
  vn.busy();
}

// Solo players get CPU rivals. When more people join mid-match, CPUs bow out one by one so the
// field stays at about CPU_PAD fighters. A CPU wearing the newcomer's colour goes first, then
// the one that matters least to the standings.
function trimCpus(color) {
  const living = standingNow();
  let extra = living.length - CPU_PAD;
  const cpus = living.filter(f => f.cpu)
    .sort((a, b) => ((b.color === color) - (a.color === color)) || (a.stocks - b.stocks) || (b.damage - a.damage));
  while (extra-- > 0 && cpus.length) {
    const f = cpus.shift();
    fx.sparkle(f.x, f.y - BODY_H / 2, f.color, 14);
    fx.puff(f.x, f.y - BODY_H / 2, 'rgba(255,255,255,0.8)');
    G.fighters.splice(G.fighters.indexOf(f), 1);
    note(`${f.name} (CPU) makes room`, f.color);
  }
}

// ---- input --------------------------------------------------------------------------------
// pad buttons: 0 Attack · 1 Special · 2 Jump · 3 Shield · 4 Shoot
const EDGE = { a: 'pAtk', 0: 'pAtk', b: 'pSpc', 1: 'pSpc', 2: 'pJmp', 3: 'pShd', 4: 'pSht', up: 'pUp', down: 'pDown' };

function gatherEdges() {
  for (const f of G.fighters) {
    if (!f.playerId) continue;
    const pr = vn.presses(f.playerId);
    if (!pr.size) continue;
    const e = pending.get(f.id) ?? {};
    for (const k of pr) if (EDGE[k]) e[EDGE[k]] = true;
    pending.set(f.id, e);
  }
}

// Standalone (the SDK's fake host): key 5 is Shoot like on the phone page; C also shoots
// for the keyboard player, the first human fighter.
let cDown = false, cPress = false;
if (!vn.inEngine) {
  addEventListener('keydown', e => { if (e.code === 'KeyC' && !cDown) { cDown = true; cPress = true; } });
  addEventListener('keyup', e => { if (e.code === 'KeyC') cDown = false; });
}
const keyPlayer = f => !vn.inEngine && f === humans()[0];
const keyShoot = f => keyPlayer(f) && cDown;
function keyShootPress(f) {
  if (!keyPlayer(f) || !cPress) return false;
  cPress = false;
  return true;
}

function inputFor(f) {
  if (mode === 'finale') return NO_INPUT;
  if (f.cpu || autopilot) return cpuInput(f, G, rand);
  const pad = vn.pad(f.playerId);
  const e = pending.get(f.id) ?? {};
  const b = pad.buttons ?? [];
  return {
    x: pad.x, y: pad.y,
    atk: !!(b[0] || pad.a), spc: !!(b[1] || pad.b), jmp: !!b[2], shd: !!b[3], sht: !!b[4] || keyShoot(f),
    pAtk: !!e.pAtk, pSpc: !!e.pSpc, pJmp: !!e.pJmp, pShd: !!e.pShd, pSht: !!e.pSht || keyShootPress(f),
    pUp: !!e.pUp, pDown: !!e.pDown,
  };
}

// ---- simulation ------------------------------------------------------------------------------
// Items fall every 6–10 s onto a random island or platform (screen-synced random).
function maybeDropItem() {
  if (!['lobby', 'fight', 'sudden'].includes(mode)) return;
  itemT -= DT;
  if (itemT > 0) return;
  itemT = 6 + rand() * 4;
  const surf = [MAIN, ...PLATS][Math.floor(rand() * (1 + PLATS.length))];
  const x = surf.x0 + 40 + rand() * (surf.x1 - surf.x0 - 80);
  dropItem(G, ITEM_KINDS[Math.floor(rand() * ITEM_KINDS.length)], x);
}

function step() {
  maybeDropItem();
  stepGame(G, inputFor);
  pending.clear();
  handleEvents();
  if (mode === 'sudden') {
    cometT -= DT;
    if (cometT <= 0) {
      cometT = suddenT > 10 ? 0.9 : 1.5;
      dropComet(G, MAIN.x0 + 40 + rand() * (MAIN.x1 - MAIN.x0 - 80));
    }
  }
  if (mode === 'fight' || mode === 'sudden') checkMatch();
}

function shake(m) { shakeMag = Math.max(shakeMag, m); }

function handleEvents() {
  for (const e of G.events) {
    switch (e.type) {
      case 'hit': {
        if (e.pellet) { fx.ring(e.x, e.y, 6, e.a.color ?? '#fff', 120, 0.15, 3); sfx.pellet(); break; }
        const strong = e.L > 1500;
        fx.hit(e.x, e.y, e.dmg, e.a.color ?? '#ffb347', strong);
        sfx.hit(e.dmg, strong);
        if (strong) shake(6 + Math.min(10, (e.L - 1500) / 150));
        if (e.v.playerId) vn.vibrate(e.v.playerId, Math.min(140, 20 + e.dmg * 6));
        break;
      }
      case 'block': if (e.pellet) fx.ring(e.x, e.y, 8, e.v.color, 120, 0.15, 3); else { fx.block(e.x, e.y, e.v.color); sfx.block(); } break;
      case 'ko': {
        const ang = Math.atan2(WORLD_H / 2 - e.y, WORLD_W / 2 - e.x);
        fx.ko(e.x, e.y, e.f.color, ang);
        sfx.ko();
        shake(26);
        whiteout = 0.35;
        if (e.f.playerId) vn.vibrate(e.f.playerId, 320);
        if (e.by?.playerId) vn.vibrate(e.by.playerId, 60);
        break;
      }
      case 'jump':
        if (e.air) fx.ring(e.f.x, e.f.y, 18, 'rgba(255,255,255,0.7)', 160, 0.25, 4);
        else fx.dust(e.f.x, e.f.y, 4, 0.7);
        sfx.jump(e.air);
        break;
      case 'land': fx.dust(e.f.x, e.f.y, e.impact > 1100 ? 8 : 4, 0.8); sfx.land(); break;
      case 'ledge': fx.dust(e.f.x, e.f.y, 5, 0.7); sfx.land(); break;
      case 'swing': sfx.swing(['side', 'up', 'down', 'fair', 'dair', 'dash', 'rise'].includes(e.move)); break;
      case 'charge': sfx.charge(); break;
      case 'shot': if (e.pellet) sfx.pew(); else sfx.shot(e.c); break;
      case 'quake': fx.quake(e.f.x, e.f.y, e.big); sfx.quake(e.big); shake(e.big ? 7 : 4); break;
      case 'break': fx.ring(e.f.x, e.f.y - 40, 40, '#bfe9ff', 400, 0.4, 10); sfx.shieldBreak(); shake(6); break;
      case 'dodge': fx.puff(e.f.x, e.f.y - 40, 'rgba(255,255,255,0.8)'); sfx.dodge(); break;
      case 'respawn': fx.sparkle(e.f.x, e.f.y - 40, '#fff3b0', 10); sfx.respawn(); break;
      case 'rise': fx.ring(e.f.x, e.f.y, 24, e.f.color, 260, 0.3, 6); break;
      case 'pop': fx.ring(e.x, e.y, e.r, e.color, 200, 0.25, 4); break;
      case 'comet': fx.comet(e.x, e.y); sfx.comet(); shake(14); break;
      case 'bounce': fx.dust(e.f.x, e.f.y, 8, 1); shake(8); break;
      case 'wallhit': fx.dust(e.f.x, e.f.y - 40, 6, 1); break;
      case 'itemLand': fx.dust(e.it.x, e.it.y, 4, 0.6); sfx.land(); break;
      case 'itemGone': fx.puff(e.it.x, e.it.y - 20, 'rgba(255,255,255,0.8)'); break;
      case 'pickup':
        fx.sparkle(e.x, e.y - 24, e.kind === 'heal' ? '#7dffa8' : e.kind === 'power' ? '#ffd23f' : '#ffb0a0', e.kind === 'bomb' ? 5 : 12);
        if (e.kind === 'heal') fx.word(e.f.x, e.f.y - 130, 'HEAL!', '#7dffa8');
        if (e.kind === 'power') fx.word(e.f.x, e.f.y - 130, 'POWER!', '#ffd23f');
        sfx.pickup(e.kind);
        if (e.f.playerId) vn.vibrate(e.f.playerId, 30);
        break;
      case 'throw': sfx.swing(true); break;
      case 'boom': fx.comet(e.x, e.y); sfx.boom(); shake(10); break;
      case 'headstomp':
        fx.ring(e.x, e.y + 4, 20, '#fff1c4', 320, 0.3, 7);
        fx.sparkle(e.x, e.y, '#ffe66b', 8);
        fx.word(e.x, e.y - 70, 'BONK!', '#ffe66b', 46);
        sfx.stomp();
        shake(6);
        if (e.v.playerId) vn.vibrate(e.v.playerId, 90);
        if (e.a.playerId) vn.vibrate(e.a.playerId, 30);
        break;
      case 'shieldUp': fx.ring(e.f.x, e.f.y - 40, 50, 'rgba(255,255,255,0.8)', 90, 0.12, 4); break;
      case 'reflect':
        fx.ring(e.x, e.y, e.pellet ? 10 : 18, e.perfect ? '#ffffff' : e.v.color, e.perfect ? 260 : 140, 0.2, e.perfect ? 6 : 3);
        if (e.perfect) { fx.word(e.v.x, e.v.y - 140, 'REFLECT!', '#bfe9ff', 36); fx.sparkle(e.x, e.y, '#ffffff', 5); }
        sfx.reflect(e.perfect);
        break;
      case 'parry':
        fx.hit(e.x, e.y, 6, '#ffffff', true);
        fx.word(e.v.x, e.v.y - 140, 'PERFECT!', '#ffffff', 40);
        sfx.reflect(true);
        if (e.v.playerId) vn.vibrate(e.v.playerId, 50);
        break;
      case 'powerEnd': fx.puff(e.f.x, e.f.y - 40, 'rgba(255,230,120,0.8)'); break;
    }
  }
  G.events.length = 0;
}

// ---- match flow -----------------------------------------------------------------------------
const standingNow = () => G.fighters.filter(f => f.state !== 'out' && f.stocks > 0);
const byStanding = (a, b) => (b.stocks - a.stocks) || (a.damage - b.damage);

function checkMatch() {
  if (decided) return;
  const st = standingNow();
  if (st.length <= 1) return decide(st[0] ?? null, 'ko');
  if (humansAtStart > 0 && !st.some(f => !f.cpu)) return decide([...st].sort(byStanding)[0], 'cpu');
}

function decide(winner, how) {
  if (decided) return;
  if (how === 'ko' && mode === 'sudden') how = 'sudden';
  frozenClock = clockNow();
  const st = standingNow().filter(f => f !== winner).sort(byStanding);
  if (winner) winner.place = 1;
  st.forEach((f, i) => { f.place = 2 + i; });
  const order = [...G.fighters].sort((a, b) => (a.place || 99) - (b.place || 99));
  decided = { order, how, winner };
  G.over = true;
  mode = 'finale'; modeT = 0;
  slow = how === 'ko' ? 1.1 : 0;
  banner = { text: how === 'time' || how === 'timeout' ? 'TIME!' : 'GAME!', t: 0, dur: 2.2, grad: ['#fff7c2', '#ffb347', '#ff5a6a'] };
  sfx.game();
  vn.busy();
}

function toSuddenDeath() {
  const st = standingNow();
  const top = Math.max(...st.map(f => f.stocks));
  const contenders = st.filter(f => f.stocks === top);
  if (contenders.length === 1) return decide(contenders[0], 'time');
  const rest = st.filter(f => !contenders.includes(f)).sort(byStanding);
  rest.forEach((f, i) => { f.place = contenders.length + 1 + i; f.state = 'out'; f.stocks = 0; });
  G.shots.length = 0; G.comets.length = 0; G.items.length = 0;
  for (const f of G.fighters) { f.held = null; f.powerT = 0; }
  contenders.forEach((f, i) => {
    placeFighter(f, 620 + (i + 0.5) * (680 / contenders.length));
    f.stocks = 1; f.damage = 150; f.invuln = 0; f.shield = 100;
  });
  mode = 'suddenIntro'; modeT = 0; suddenT = 0; cometT = 2;
  banner = { text: 'SUDDEN DEATH', t: 0, dur: 2, grad: ['#ffd0d0', '#ff5a5a', '#9a1030'] };
  sfx.beep(false);
  vn.busy();
}

function finishGame() {
  if (ended) return;
  ended = true;
  const { order, how, winner } = decided;
  const nm = f => (f.cpu ? `${f.name} (CPU)` : f.name);
  const scores = order.map((f, i) => {
    const place = f.place || i + 1;
    return {
      ...(f.playerId && { id: f.playerId, points: PARTY_POINTS[Math.min(place, PARTY_POINTS.length) - 1] }),
      name: nm(f), score: `${ordinal(place)} · ${f.kos} KO${f.kos === 1 ? '' : 's'}`, color: f.color,
    };
  });
  const res = { scores };
  if (winner) {
    res.winner = nm(winner);
    const lives = winner.stocks;
    res.message = how === 'sudden' ? 'Won it in sudden death!'
      : how === 'time' || how === 'timeout' ? `Most lives left when time ran out`
      : how === 'cpu' ? 'The CPUs take this one. Rematch?'
      : `${winner.kos} KO${winner.kos === 1 ? '' : 's'} · ${lives} ${lives === 1 ? 'life' : 'lives'} left`;
  } else res.message = 'Double KO! Nobody made it.';
  highlights();
  vn.end(res);
}

// The best one or two moments of the match, for a later show to call back to.
function highlights() {
  const { order, how, winner: w } = decided;
  const rivals = order.length - 1, out = [];
  if (!w) {
    const [a, b] = order;
    if (a?.playerId && b?.playerId) out.push([`${a.name} and ${b.name} knocked each other into the void at the same moment, so nobody won`, [a, b], '💥']);
  } else if (w.playerId && rivals > 0) {
    if (how === 'sudden') out.push([`${w.name} won a platform brawl in sudden death, where one good hit ends it`, [w], '☄️']);
    else if (how === 'ko' && w.stocks === 1 && w.damage >= 100) out.push([`${w.name} was on their last life with ${Math.floor(w.damage)}% damage, and still won the brawl`, [w], '😤']);
    else if (how === 'ko' && w.stocks === STOCKS && rivals > 1) out.push([`${w.name} beat ${rivals} other fighters without losing a single life`, [w], '👑']);
  }
  const top = order.filter(f => f.playerId).sort((a, b) => b.kos - a.kos)[0];
  if (top?.kos >= 5) out.push([`${top.name} knocked fighters off the screen ${top.kos} times in one match${top === w ? '' : ' and still lost'}`, [top], '🥊']);
  for (const [text, who, emoji] of out.slice(0, 2)) vn.highlight(text, { players: who.map(f => f.playerId), emoji });
}

function updateMode(dt) {
  modeT += dt;
  if (banner) banner.t += dt;
  busyT -= dt;
  const keepBusy = () => { if (busyT <= 0) { vn.busy(); busyT = 2; } };
  for (const n of notes) n.t += dt;
  while (notes.length && notes[0].t > 2.6) notes.shift();
  switch (mode) {
    case 'lobby': {
      // The warm-up clock only runs once someone has joined. With nobody in, the engine's idle
      // end moves the room on after 20 s, as the old engine lobby did.
      if (!started) break;
      const n = humans().length;
      if (n) warmT += dt;
      if (n && (warmT >= WARMUP || n >= 6 || startVotes.size)) startMatch();
      break;
    }
    case 'countdown': {
      keepBusy();
      const n = Math.ceil(COUNTDOWN - modeT);
      if (n !== updateMode.lastBeep && n > 0) { updateMode.lastBeep = n; sfx.beep(false); }
      if (modeT >= COUNTDOWN) {
        mode = 'fight'; modeT = 0; updateMode.lastBeep = null;
        banner = { text: 'BRAWL!', t: 0, dur: 0.9, grad: ['#fffbe0', '#ffd23f', '#ff7a3a'] };
        sfx.beep(true);
      }
      break;
    }
    case 'fight':
      matchT += dt;
      if (matchT >= FIGHT_SECONDS) toSuddenDeath();
      else if (vn.timeLeft() < 9) decide([...standingNow()].sort(byStanding)[0] ?? null, 'timeout');
      break;
    case 'suddenIntro':
      keepBusy();
      if (modeT >= 2) { mode = 'sudden'; modeT = 0; sfx.beep(true); }
      break;
    case 'sudden':
      suddenT += dt;
      if (suddenT >= SUDDEN_SECONDS || vn.timeLeft() < 9) {
        const st = standingNow().sort((a, b) => a.damage - b.damage);
        decide(st[0] ?? null, 'sudden');
      }
      break;
    case 'finale':
      keepBusy();
      if (modeT >= 2.4) {
        mode = 'podium'; modeT = 0;
        sfx.fanfare();
        if (decided.winner?.playerId) vn.vibrate(decided.winner.playerId, 220);
      }
      break;
    case 'podium':
      keepBusy();
      if (modeT >= 3.4) { finishGame(); mode = 'done'; modeT = 0; }
      break;
    case 'done':
      lift = Math.min(1, lift + dt * 1.4);
      break;
  }
}

function clockNow() {
  const t = mode === 'countdown' ? FIGHT_SECONDS
    : mode === 'fight' ? FIGHT_SECONDS - matchT
    : mode === 'suddenIntro' ? SUDDEN_SECONDS
    : mode === 'sudden' ? SUDDEN_SECONDS - suddenT : 0;
  return { t, sudden: mode === 'sudden' || mode === 'suddenIntro' };
}

// ---- phones ---------------------------------------------------------------------------------
function phoneStatus(f) {
  if (mode === 'lobby') {
    const left = Math.max(1, Math.ceil(WARMUP - warmT));
    return { title: 'Warm-up', text: started ? `Match in ${left}s · tap START to begin now` : 'Practise! The match starts soon.', canStart: started };
  }
  if (mode === 'countdown') return { title: 'Get ready', text: `${Math.max(1, Math.ceil(COUNTDOWN - modeT))}…` };
  if (['finale', 'podium', 'done'].includes(mode) && decided) {
    const p = f.place || decided.order.indexOf(f) + 1;
    return p === 1 ? { title: 'You won!', text: `${f.kos} KO${f.kos === 1 ? '' : 's'} · champion of the void` } : { title: `${ordinal(p)} place`, text: `${f.kos} KO${f.kos === 1 ? '' : 's'} · good brawl!` };
  }
  if (f.state === 'out') return { title: `Out · ${ordinal(f.place || 0)}`, text: 'Cheer on the rest!' };
  if (f.state === 'ko') return { title: 'KO!', text: f.stocks > 0 ? 'Back in a moment…' : '' };
  if (f.state === 'respawn') return { title: 'Drop in', text: 'Move to leave the halo' };
  if (f.state === 'stunned') return { title: 'Dizzy!', text: 'Your shield broke' };
  if (mode === 'suddenIntro' || mode === 'sudden') return { title: 'Sudden death', text: 'One good hit ends it' };
  return { title: '', text: '' };
}

function updatePhones(now) {
  for (const f of G.fighters) {
    if (!f.playerId) continue;
    const s = phoneStatus(f);
    const state = {
      mode, color: f.color, damage: Math.floor(f.damage),
      stocks: G.infinite ? -1 : Math.max(0, f.stocks), maxStocks: STOCKS,
      title: s.title, text: s.text, canStart: !!s.canStart,
    };
    send(f.playerId, state, now);
  }
  // Joined, but no fighter: they came in during sudden death, the finale or the podium.
  for (const p of vn.players) {
    if (G.fighters.some(f => f.playerId === p.id)) continue;
    const text = ['finale', 'podium', 'done'].includes(mode) ? "You're in for the next match" : 'Watch this one · you play the next match';
    send(p.id, { mode, color: p.color, damage: 0, stocks: -2, maxStocks: STOCKS, title: 'Next match', text, canStart: false }, now);
  }
}

function send(id, state, now) {
  const json = JSON.stringify(state);
  const last = phoneSent.get(id);
  if (last?.json === json) return;
  if (last && now - last.at < 120 && last.mode === mode) return;
  phoneSent.set(id, { json, at: now, mode });
  vn.phoneState(id, state);
}

// ---- SDK wiring -------------------------------------------------------------------------------
vn.onJoin(p => { if (mode === 'lobby') syncLobby(); else lateJoin(p); });
// Leaving mid-match (the phone has been gone 20 s, or they tapped Leave): the fighter is taken out
// of play, keeps its greyed-out card and its place, and can come back via lateJoin.
vn.onLeave(p => {
  startVotes.delete(p.id);
  phoneSent.delete(p.id);
  if (mode === 'lobby') { syncLobby(); return; }
  const f = G.fighters.find(o => o.playerId === p.id);
  if (!f || f.state === 'out' || decided) return;
  if (f.state !== 'ko') fx.sparkle(f.x, f.y - BODY_H / 2, f.color, 12);
  note(`${f.name} left`, f.color);
  f.place = standingNow().filter(o => o !== f).length + 1;
  f.state = 'out'; f.stocks = 0; f.left = true; f.held = null;
  if (!vn.players.length) { decided = null; decide([...standingNow()].sort(byStanding)[0] ?? null, 'cpu'); return; }
  checkMatch();
});
vn.onInput((p, input) => {
  if (input.type === 'custom' && input.data?.start && mode === 'lobby' && started) startVotes.add(p.id);
});
vn.onStart(() => { started = true; warmT = 0; });
vn.onEnd(() => fadeOut());

window.__rr = {
  get G() { return G; }, get mode() { return mode; },
  set autopilot(v) { autopilot = !!v; }, get autopilot() { return autopilot; },
  set speed(v) { speed = v; }, get speed() { return speed; },
  set matchT(v) { matchT = v; }, get matchT() { return matchT; },
  get fps() { return vn.fps; },
  get warmT() { return warmT; }, set warmT(v) { warmT = v; },
};

// ---- camera ---------------------------------------------------------------------------------
function fit(x0, y0, w, h, ax, ay, aw, ah) {
  const s = Math.min(aw / w, ah / h);
  return { s, ox: ax + (aw - w * s) / 2 - x0 * s, oy: ay + (ah - h * s) / 2 - y0 * s };
}
function camTarget(W, H) {
  if (mode === 'lobby') {
    const info = vn.overlays?.info;
    if (info && info.w > 0) {
      const ax = Math.min(W * 0.5, info.x + info.w + 16);
      return fit(360, 190, 1200, 840, ax, 0, W - ax, H - 16);
    }
  }
  return fit(0, 0, WORLD_W, WORLD_H, 0, 0, W, H);
}

// ---- drawing ----------------------------------------------------------------------------------
function drawTrail(f) {
  const n = f.trail.length;
  if (n < 2) return;
  ctx.lineCap = 'round'; ctx.lineJoin = 'round';
  for (let i = 1; i < n; i++) {
    const a = i / n;
    ctx.strokeStyle = rgba(f.color, a * 0.55);
    ctx.lineWidth = 10 + a * 34;
    ctx.beginPath(); ctx.moveTo(f.trail[i - 1].x, f.trail[i - 1].y); ctx.lineTo(f.trail[i].x, f.trail[i].y); ctx.stroke();
  }
  ctx.strokeStyle = 'rgba(255,255,255,0.7)';
  ctx.lineWidth = 6;
  ctx.beginPath();
  f.trail.forEach((p, i) => (i ? ctx.lineTo(p.x, p.y) : ctx.moveTo(p.x, p.y)));
  ctx.stroke();
}

function drawBanner(W, H, u) {
  if (!banner || banner.t > banner.dur) return;
  const t = banner.t;
  const pop = t < 0.18 ? 0.4 + (t / 0.18) * 0.75 : t < 0.3 ? 1.15 - ((t - 0.18) / 0.12) * 0.15 : 1;
  const alpha = Math.min(1, (banner.dur - t) / 0.25);
  bigText(ctx, banner.text, W / 2, H * 0.42, 150 * u, { scale: pop, alpha, grad: banner.grad });
}

function drawCountdown(W, H, u) {
  const n = Math.ceil(COUNTDOWN - modeT);
  if (n <= 0) return;
  const frac = modeT % 1;
  const sc = frac < 0.15 ? 0.5 + frac / 0.15 * 0.7 : 1.2 - Math.min(0.2, (frac - 0.15));
  bigText(ctx, String(n), W / 2, H * 0.42, 200 * u, { scale: sc, alpha: 1 - Math.max(0, frac - 0.75) * 3, grad: ['#ffffff', '#c9b8ff'] });
  bigText(ctx, 'GET READY', W / 2, H * 0.58, 44 * u, { fill: '#ffe9a8' });
}

function drawLobbyTitle(W, H, u, t) {
  const info = vn.overlays?.info;
  const left = info && info.w > 0 ? Math.min(W * 0.5, info.x + info.w + 16) : 0;
  const cx = (left + W) / 2;
  const wob = Math.sin(t * 2) * 0.02;
  ctx.save();
  ctx.translate(cx, 78 * u);
  ctx.rotate(wob);
  bigText(ctx, 'RINGOUT RUMBLE', 0, 0, 78 * u, { grad: ['#fff7c2', '#ffb347', '#ff5a8a'] });
  ctx.restore();
  const n = humans().length;
  const secs = Math.max(1, Math.ceil(WARMUP - warmT));
  const sub = !n ? 'CPUs sparring · join on your phone to brawl'
    : started ? `${n} brawler${n === 1 ? '' : 's'} warming up · match in ${secs}s · tap START on your phone`
    : `${n} brawler${n === 1 ? '' : 's'} warming up · the match starts soon`;
  ctx.font = `700 ${24 * u}px system-ui, sans-serif`;
  ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
  ctx.lineWidth = 5 * u; ctx.strokeStyle = 'rgba(10,4,24,0.8)';
  ctx.strokeText(sub, cx, 140 * u);
  ctx.fillStyle = '#f2ecff';
  ctx.fillText(sub, cx, 140 * u);
}

// "<name> joined!" pop-ups, stacked under the HUD in the top centre (ours; the engine's toasts are top right).
function drawNotes(W, H, u) {
  notes.forEach((n, i) => {
    const pop = n.t < 0.15 ? 0.5 + (n.t / 0.15) * 0.6 : n.t < 0.25 ? 1.1 - (n.t - 0.15) : 1;
    const alpha = Math.min(1, (2.6 - n.t) / 0.4);
    const y = 168 * u + i * 62 * u - Math.min(n.t, 0.25) * 30 * u;
    ctx.save();
    ctx.globalAlpha = alpha;
    ctx.font = `900 ${40 * u}px system-ui, sans-serif`;
    const w = ctx.measureText(n.text).width + 48 * u;
    ctx.translate(W / 2, y);
    ctx.scale(pop, pop);
    ctx.fillStyle = 'rgba(12,8,28,0.82)';
    roundRect(ctx, -w / 2, -30 * u, w, 60 * u, 30 * u); ctx.fill();
    ctx.strokeStyle = n.color; ctx.lineWidth = 4 * u; ctx.stroke();
    ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    ctx.fillStyle = n.color;
    ctx.fillText(n.text, 0, 2 * u);
    ctx.restore();
  });
}

function drawPodium(W, H, u, t) {
  if (!decided) return;
  const appear = Math.min(1, (mode === 'podium' ? modeT : 9) / 0.6);
  const ease = 1 - Math.pow(1 - appear, 3);
  ctx.fillStyle = `rgba(8,4,22,${0.62 * ease})`;
  ctx.fillRect(0, 0, W, H);
  // spotlights
  ctx.save();
  ctx.globalCompositeOperation = 'lighter';
  for (let i = 0; i < 3; i++) {
    const x = W / 2 + (i - 1) * 260 * u + Math.sin(t * 0.8 + i * 2) * 40 * u;
    const g = ctx.createLinearGradient(0, 0, 0, H);
    g.addColorStop(0, `rgba(255,240,200,${0.16 * ease})`);
    g.addColorStop(1, 'rgba(255,240,200,0)');
    ctx.fillStyle = g;
    ctx.beginPath(); ctx.moveTo(x - 30 * u, 0); ctx.lineTo(x + 30 * u, 0); ctx.lineTo(x + 170 * u, H); ctx.lineTo(x - 170 * u, H); ctx.closePath(); ctx.fill();
  }
  ctx.restore();

  // Fit the podium (about 760×540 design units: blocks plus the fighters bouncing on top) into
  // the visible area. Once the engine's result box is up ('done'), shrink it into the band
  // below that box, so it stays on screen at any window shape (it used to sink 170 units,
  // which pushed it off the bottom of short or non-16:9 windows).
  const PW = 760, PH = 540, bottom = H - 14 * u;
  const fitIn = (top, bot) => Math.min(W * 0.94 / PW, Math.max(0, bot - top) / PH);
  const s0 = Math.min(u, fitIn(H * 0.04, bottom));
  let s1 = s0;
  const box = vn.overlays?.result;
  if (box && box.h > 0) {
    const below = fitIn(box.y + box.h + 8, bottom);
    if (below * PH >= 110) s1 = Math.min(s0, below);
  }
  const e = easeInOut(lift);
  const k = (s0 + (s1 - s0) * e) / u;   // podium scale relative to u
  const baseY = bottom;
  const order = decided.order;
  const slots = [{ i: 1, dx: -250, h: 150 }, { i: 0, dx: 0, h: 230 }, { i: 2, dx: 250, h: 100 }];
  for (const s of slots) {
    const f = order[s.i];
    if (!f) continue;
    const bw = 210 * u * k, bh = s.h * u * k;
    const bx = W / 2 + s.dx * u * k - bw / 2;
    const by = baseY - bh - (1 - ease) * 300 * u;
    const g = ctx.createLinearGradient(0, by, 0, by + bh);
    g.addColorStop(0, '#6a55b0'); g.addColorStop(1, '#2a1d50');
    ctx.fillStyle = g;
    roundRect(ctx, bx, by, bw, bh, 14 * u); ctx.fill();
    ctx.fillStyle = f.color;
    roundRect(ctx, bx, by, bw, 12 * u * k, 6 * u); ctx.fill();
    bigText(ctx, String(s.i + 1), bx + bw / 2, by + 62 * u * k, 70 * u * k, { grad: s.i === 0 ? ['#fff7c2', '#ffc93a'] : s.i === 1 ? ['#ffffff', '#b8c4d8'] : ['#ffd9b8', '#d08a4a'] });
    // the fighter on top
    const jumpY = s.i === 0 ? -Math.abs(Math.sin(t * 4.2)) * 70 : -Math.abs(Math.sin(t * 2 + s.i)) * 10;
    const display = {
      ...f, x: 0, y: 0, state: s.i === 0 && jumpY < -10 ? 'attack' : 'normal', move: null, mf: 0, charge: 0,
      hitlag: 0, invuln: 0, flash: 0, hurtT: 0, spin: 0, trail: [], ground: null, held: null, powerT: 0, smashT: 0,
      facing: s.dx < 0 ? 1 : s.dx > 0 ? -1 : 1,
      squash: s.i === 0 ? Math.max(0, 0.5 - Math.abs(Math.sin(t * 4.2)) * 4) : 0,
    };
    ctx.save();
    ctx.translate(bx + bw / 2, by + jumpY * u * k);
    ctx.scale(1.5 * u * k, 1.5 * u * k);
    drawFighter(ctx, display, t, { frame: Math.floor(t * 60), showTag: true, noShadow: true });
    ctx.restore();
  }
  // confetti
  if (mode === 'podium' || mode === 'done') {
    if (confetti.length < 160 && Math.random() < 0.7) {
      const cols = [order[0]?.color ?? '#fff', '#ffd23f', '#ffffff', '#ff6bcb'];
      confetti.push({ x: Math.random() * W, y: -20, vx: (Math.random() - 0.5) * 60, vy: 80 + Math.random() * 120, r: Math.random() * TAU, vr: (Math.random() - 0.5) * 8, c: cols[Math.floor(Math.random() * cols.length)], s: (6 + Math.random() * 8) * u });
    }
  }
  for (const p of confetti) {
    ctx.save(); ctx.translate(p.x, p.y); ctx.rotate(p.r);
    ctx.fillStyle = p.c; ctx.fillRect(-p.s / 2, -p.s / 4, p.s, p.s / 2);
    ctx.restore();
  }
}
const TAU = Math.PI * 2;
const easeInOut = x => (x < 0.5 ? 2 * x * x : 1 - Math.pow(-2 * x + 2, 2) / 2);

function render(dt, t) {
  const W = c.width, H = c.height, dpr = c.dpr;
  const u = Math.min(W / 1920, H / 1080);
  const low = vn.fps < 32;
  // camera
  const target = camTarget(W, H);
  const fightScale = fit(0, 0, WORLD_W, WORLD_H, 0, 0, W, H).s;
  if (!cam.ready) { Object.assign(cam, target); cam.ready = true; }
  const k = 1 - Math.exp(-dt * 3.2);
  cam.s += (target.s - cam.s) * k; cam.ox += (target.ox - cam.ox) * k; cam.oy += (target.oy - cam.oy) * k;
  shakeMag *= Math.exp(-dt * 7);
  const sx = (Math.random() - 0.5) * shakeMag * cam.s, sy = (Math.random() - 0.5) * shakeMag * cam.s;

  drawBackground(ctx, W, H, dpr, t, cam, low);

  ctx.setTransform(dpr * cam.s, 0, 0, dpr * cam.s, dpr * (cam.ox + sx), dpr * (cam.oy + sy));
  drawStage(ctx, cam, dpr, fightScale, t);
  drawComets(ctx, G, t);
  drawItems(ctx, G, t);
  const frame = G.frame;
  for (const f of G.fighters) drawTrail(f);
  const order = [...G.fighters].sort((a, b) => (a.state === 'attack') - (b.state === 'attack'));
  for (const f of order) {
    if (f.state === 'out' || f.state === 'ko') continue;
    const pad = f.playerId && !autopilot ? vn.pad(f.playerId) : null;
    drawFighter(ctx, f, t, {
      frame, look: lookTarget(f, G), tagDamage: mode === 'lobby',
      crouch: pad ? pad.y > 0.6 : false,
    });
  }
  drawShots(ctx, G, t);
  drawParts(ctx);
  drawBeams(ctx);

  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  drawOffscreen(ctx, W, H, cam, G, t);
  if (mode === 'lobby') drawLobbyTitle(W, H, u, t);
  else if (!['podium', 'done'].includes(mode)) {
    const clock = mode === 'finale' ? frozenClock?.t ?? 0 : clockNow().t;
    const sudden = mode === 'finale' ? !!frozenClock?.sudden : mode === 'sudden' || mode === 'suddenIntro';
    drawHud(ctx, W, H, { fighters: G.fighters, clock, sudden, infinite: false, maxStocks: STOCKS });
  }
  if (mode === 'countdown') drawCountdown(W, H, u);
  drawNotes(W, H, u);
  if (mode === 'podium' || mode === 'done') drawPodium(W, H, u, t);
  drawBanner(W, H, u);
  if (whiteout > 0) {
    ctx.fillStyle = `rgba(255,255,255,${whiteout * 0.6})`;
    ctx.fillRect(0, 0, W, H);
    whiteout = Math.max(0, whiteout - dt * 1.6);
  }
}

// ---- main loop ----------------------------------------------------------------------------------
let acc = 0;
let soundMode = '';
vn.loop((dt, t) => {
  const ph = vn.phase;
  // the warm-up stays quiet, as it was in the engine's lobby
  const want = ph === 'playing' ? (mode === 'lobby' ? 'quiet' : 'on') : ph === 'intro' || ph === 'lobby' ? 'quiet' : 'off';
  if (want !== soundMode && ph !== 'outro') {
    soundMode = want;
    if (want === 'off') setSound(false); else setSound(true, want === 'on' ? 1 : 0.45);
  }
  soundFrame();
  gatherEdges();
  updateMode(dt);
  music(mode, clockNow().t, ph);
  const simulate = ['lobby', 'fight', 'sudden', 'finale'].includes(mode);
  if (simulate) {
    let scale = speed;
    if (slow > 0) { slow -= dt; scale *= 0.28; }
    acc += dt * scale;
    let n = 0;
    while (acc >= DT && n < 12) { acc -= DT; step(); n++; }
    if (n >= 12) acc = 0;
  } else {
    pending.clear();
    acc = 0;
  }
  if (slow <= 0) stepParts(dt); else stepParts(dt * 0.35);
  for (const p of confetti) { p.x += p.vx * dt; p.y += p.vy * dt; p.r += p.vr * dt; }
  for (let i = confetti.length - 1; i >= 0; i--) if (confetti[i].y > c.height + 30) confetti.splice(i, 1);
  // humans idle on the halo too long in the lobby: nudge nothing, just keep it lively
  render(dt, t);
  updatePhones(performance.now());
});

syncLobby();
vn.ready();
