// Intergalactic Sexy Patrol vs. The Homeowners.
// Warm-up (an AI battle you can join) → 3-2-1 → 90 s paint war → TIME! → vn.end.
// Teams are picked for you: each newcomer lands on the side with fewer people, taking a bot's
// place there. Bots keep each side at three or more, so one player still gets a full battle.
import vn from '/sdk/vibenight.js';
import * as S from './sim.js';
import { initRender, render, fx, addShake, setFps, sprites, resetTerritory } from './draw.js';
import { startSound, fadeOut, frame as soundFrame, sfx, setDisco } from './sound.js';

const FIGHT = 90, COUNT = 3, STEP = 1 / 60, MIN_SIDE = 3;
const BOT_NAMES = [
  ['Captain Sparkle', 'Lt. Va-Voom', 'Starla Nova', 'Rex Nebula', 'Zsa Zsa Quasar', 'Glitterbeard', 'Comet Kowalski', 'Dame Disco'],
  ['Gary', 'Linda (HOA)', 'Doug', 'Sharon', 'Mr. Petunia', 'Dale', 'Brenda', 'Rick from #12'],
];

const BOT_COLORS = [['#ff8ae6', '#8ff7ff', '#fff27a', '#c77dff'], ['#ffd27a', '#9ad0ff', '#ffb3a7', '#e8e8e8', '#c8f7a0']];

const c = vn.canvas({ background: '#1d0840' });
initRender(c);

let G = S.makeGame(vn.random);
let mode = 'demo';            // demo · count · fight · final · over
let modeT = 0, left = FIGHT, acc = 0;
let ended = false, stampeded = false, winner = -1;
let banner = null, discoT = 0, flash = 0, flashColor = '#fff';
let lastWhole = FIGHT;
const humans = new Map();     // player id → fighter
const botSerial = [0, 0];
const phoneSent = new Map();  // player id → { json, at }
const wig = new Map();        // player id → last stick sector (for wiggling free)

// ---- teams -------------------------------------------------------------------------------
const humansOn = team => [...humans.values()].filter(f => f.team === team).length;
const onTeam = team => G.fighters.filter(f => f.team === team);

function makeBot(team) {
  const n = botSerial[team]++;
  const color = BOT_COLORS[team][n % BOT_COLORS[team].length];
  const f = S.makeFighter({ id: `bot-${team}-${n}`, team, name: BOT_NAMES[team][n % 8], color, look: n + team * 3 });
  f.ai.skill = 0.6;
  return f;
}

function removeFighter(f, poof = true) {
  const i = G.fighters.indexOf(f);
  if (i < 0) return;
  G.fighters.splice(i, 1);
  if (poof) G.events.push({ type: 'poof', f });
}

function rebalance() {
  const want = Math.max(MIN_SIDE, humansOn(0), humansOn(1));
  for (const team of [0, 1]) {
    let n = onTeam(team).length;
    const bots = onTeam(team).filter(f => f.bot);
    while (n > want && bots.length) { removeFighter(bots.pop()); n--; }
    while (n < want) {
      const f = makeBot(team);
      S.place(f, team, onTeam(team).length);
      G.fighters.push(f);
      n++;
    }
  }
}

function pickTeam() {
  const h0 = humansOn(0), h1 = humansOn(1);
  if (h0 !== h1) return h0 < h1 ? 0 : 1;
  const c0 = G.counts[1], c1 = G.counts[2];
  if (mode === 'fight' && c0 !== c1) return c0 < c1 ? 0 : 1;   // a tie in people: help the side that's behind
  return vn.random() < 0.5 ? 0 : 1;
}

function join(p) {
  if (humans.has(p.id) || mode === 'final' || mode === 'over') return;
  const team = pickTeam();
  const f = S.makeFighter({ id: p.id, team, name: p.name || 'Guest', color: p.color, playerId: p.id, look: (p.index ?? humans.size) + 1 });
  const bot = onTeam(team).find(o => o.bot);
  if (bot) removeFighter(bot);
  S.place(f, team, onTeam(team).length);
  G.fighters.push(f);
  humans.set(p.id, f);
  rebalance();
  G.events.push({ type: 'join', f });
  G.feed.push({ kind: 'join', f, t: G.clock });
  sendPhone(f, true);
}

function leave(p) {
  const f = humans.get(p.id);
  if (!f) return;
  humans.delete(p.id);
  phoneSent.delete(p.id);
  removeFighter(f);
  if (mode !== 'final' && mode !== 'over') rebalance();
}

// ---- the match -------------------------------------------------------------------------------
function freshLawn(demo) {
  const fighters = G.fighters;
  G = S.makeGame(vn.random);
  G.fighters = fighters;
  if (demo) S.demoSplats(G); else S.homeTurf(G);
  resetTerritory(G);
}

function startMatch() {
  if (mode !== 'demo') return;
  freshLawn(false);
  const idx = [0, 0];
  // humans first, so they get the front spots
  const order = [...G.fighters].sort((a, b) => (a.bot ? 1 : 0) - (b.bot ? 1 : 0));
  for (const f of order) { S.resetStats(f); S.place(f, f.team, idx[f.team]++); }
  mode = 'count'; modeT = 0; left = FIGHT; lastWhole = FIGHT;
  startSound();
  vn.busy();
  for (const f of humans.values()) sendPhone(f, true);
}

function setBanner(text, opts = {}) { banner = { text, t: 0, dur: 1.6, ...opts }; }

function finish() {
  if (ended) return;
  ended = true;
  const c0 = G.counts[1], c1 = G.counts[2];
  const p0 = Math.round(100 * c0 / G.lawn), p1 = Math.round(100 * c1 / G.lawn);
  winner = c0 > c1 ? 0 : c1 > c0 ? 1 : -1;
  const message = winner === 0 ? `Fabulousness ${p0}% vs. Property Values ${p1}%. The lawn has never looked sexier.`
    : winner === 1 ? `Property Values ${p1}% vs. Fabulousness ${p0}%. The HOA thanks you for your compliance.`
      : `${p0}% each. The HOA has scheduled a follow-up meeting.`;
  const scores = [...humans.values()]
    .sort((a, b) => S.points(b) - S.points(a))
    .slice(0, 16)
    .map(f => ({ name: `${f.team === S.PATROL ? '💋' : '🏡'} ${f.name}`, score: S.points(f), color: f.color }));
  vn.end({ winner: winner === 0 ? 'The Intergalactic Sexy Patrol' : winner === 1 ? 'The Homeowners' : 'Nobody: a tie!', message, scores });
  mode = 'over'; modeT = 0;
  sfx.fanfare(winner);
  for (const f of humans.values()) sendPhone(f, true);
}

// ---- input -----------------------------------------------------------------------------------
function readInputs() {
  for (const f of humans.values()) {
    const pad = vn.pad(f.playerId);
    const a = !!(pad.a || pad.buttons?.[0]), b = !!(pad.b || pad.buttons?.[1]);
    f.input.x = pad.x || 0; f.input.y = pad.y || 0; f.input.a = a; f.input.b = b;
    // trapped? every new stick direction and every button tap shakes you loose a little
    const m = Math.hypot(f.input.x, f.input.y);
    // Put the phone down and your fighter carries on by itself; touch the stick to take back over.
    f.idle = m > 0.2 ? 0 : f.idle + STEP;
    f.auto = f.idle > 4 && mode !== 'count';
    const sector = m > 0.55 ? Math.round(Math.atan2(f.input.y, f.input.x) / (Math.PI / 2)) & 3 : -1;
    const prev = wig.get(f.playerId) ?? -1;
    const presses = vn.presses(f.playerId);
    if (f.trapped > 0) {
      if (sector >= 0 && sector !== prev) S.wiggle(f, 0.15);
      if (presses.has('a') || presses.has('b')) S.wiggle(f, 0.1);
    }
    wig.set(f.playerId, sector);
  }
}

// ---- events → effects, sound and phones ------------------------------------------------------
function handleEvents() {
  for (const ev of G.events) {
    fx(ev);
    const f = ev.f;
    switch (ev.type) {
      case 'fire': if (f.team === S.PATROL) sfx.bubble(!f.bot); else sfx.cite(!f.bot); break;
      case 'pop': sfx.pop(ev.kind); break;
      case 'hit': sfx.hit(f.team); if (f.playerId) vn.vibrate(f.playerId, 25); break;
      case 'trap':
        sfx.trap(f.team);
        if (f.playerId) { vn.vibrate(f.playerId, 160); sendPhone(f, true); }
        break;
      case 'free':
        sfx.free(!!ev.by);
        if (f.playerId) { vn.vibrate(f.playerId, 60); sendPhone(f, true); }
        break;
      case 'dash': sfx.dash(); break;
      case 'blow': sfx.blow(); break;
      case 'boing': sfx.boing(); break;
      case 'bonk': case 'squeak': sfx.squeak(); break;
      case 'drop': sfx.drop(); break;
      case 'floatyPop': sfx.floatyPop(); break;
      case 'join': sfx.join(f.team); break;
    }
  }
  G.events.length = 0;
}

function phoneFor(f) {
  const t = S.TEAMS[f.team];
  const p0 = Math.round(100 * G.counts[1] / G.lawn), p1 = Math.round(100 * G.counts[2] / G.lawn);
  let status, result = null;
  if (mode === 'demo') status = f.auto ? 'Warm-up on autopilot. Touch the stick to drive!' : 'Warm-up! Try it out. The match starts soon.';
  else if (mode === 'count') status = 'Get ready…';
  else if (mode === 'fight') {
    status = f.trapped > 0
      ? (f.team === S.PATROL ? 'CITED! Wiggle the stick to break free!' : 'BUBBLED! Wiggle the stick to pop out!')
      : f.auto ? 'Autopilot! Touch the stick to take over'
        : `${S.points(f)} pts · ${f.traps} ${t.verb} · ${f.rescues} rescued`;
  } else {
    result = winner === -1 ? 'tie' : winner === f.team ? 'win' : 'lose';
    status = result === 'win' ? (f.team === S.PATROL ? 'YOU WON! Fabulousness prevails 💋' : 'YOU WON! Property values are UP 🏡')
      : result === 'lose' ? (f.team === S.PATROL ? 'Lost… but you looked amazing doing it' : 'Lost… the HOA will hear about this')
        : "A tie! Everyone's lawn is equally weird";
  }
  return { team: f.team, a: t.a, b: t.b, status, trapped: f.trapped > 0, pct: [p0, p1], points: S.points(f), result };
}

function sendPhone(f, force = false) {
  const s = phoneFor(f);
  const json = JSON.stringify(s);
  const prev = phoneSent.get(f.playerId);
  const now = performance.now();
  if (!force && prev && (prev.json === json || now - prev.at < 400)) return;
  phoneSent.set(f.playerId, { json, at: now });
  vn.phoneState(f.playerId, s);
}

// ---- the loop ------------------------------------------------------------------------------
function tick(dt) {
  modeT += dt;
  readInputs();
  G.demo = mode === 'demo';
  S.step(G, dt, mode === 'demo' || mode === 'fight');
  if (mode === 'count') {
    const n = Math.ceil(COUNT - modeT);
    if (modeT >= COUNT) {
      mode = 'fight'; modeT = 0;
      setBanner('GLITTER IT! MOW IT!', { size: 92, dur: 1.4, color: '#fff27a', italic: true, glow: sprites.pink });
      sfx.count(0);
    } else if (!banner || banner.text !== String(n)) {
      setBanner(String(n), { size: 170, dur: 0.95 });
      sfx.count(n);
    }
    if (Math.floor(modeT * 2) !== Math.floor((modeT - dt) * 2)) vn.busy();
  } else if (mode === 'fight') {
    left -= dt;
    const whole = Math.ceil(left);
    if (whole !== lastWhole) {
      lastWhole = whole;
      if (whole === 60 || whole === 30) { setBanner(`${whole} SECONDS LEFT!`, { size: 70, dur: 1.8, y: 300, color: '#ffffff' }); sfx.banner(); }
      if (whole <= 10 && whole > 0) sfx.tick();
    }
    if (!stampeded && left <= FIGHT - 35) {
      stampeded = true;
      S.stampede(G);
      setBanner('LAWN FLAMINGO STAMPEDE!', { size: 68, dur: 2, y: 300, color: '#ff8ad0', sub: 'they are inflatable and they are FURIOUS', glow: sprites.pink });
      sfx.banner();
    }
    if (!G.disco && left <= 20) {
      G.disco = true; discoT = 0; setDisco(true);
      setBanner('DISCO MOON RISING!', { size: 76, dur: 2.2, y: 300, color: '#8ff7ff', sub: 'faster feet · bigger splats', glow: sprites.cyan });
      sfx.banner();
    }
    if (left <= 0) {
      mode = 'final'; modeT = 0;
      setBanner('TIME!', { size: 150, dur: 2.4, color: '#fff27a', glow: sprites.gold });
      sfx.whistle();
      flash = 0.5; flashColor = '#ffffff';
      addShake(8);
      vn.busy();
    }
  } else if (mode === 'final') {
    if (modeT > 2.4) finish();
  }
  handleEvents();
}

let phoneT = 0;
vn.loop((dt, t) => {
  setFps(vn.fps);
  soundFrame();
  acc += dt;
  let n = 0;
  while (acc >= STEP && n < 5) { tick(STEP); acc -= STEP; n++; }
  if (n === 5) acc = 0;
  if (banner) { banner.t += dt; if (banner.t > banner.dur) banner = null; }
  if (G.disco) discoT += dt;
  flash = Math.max(0, flash - dt * 1.5);
  phoneT += dt;
  if (phoneT > 0.25) { phoneT = 0; for (const f of humans.values()) sendPhone(f); }
  if (mode === 'over') celebrate(dt);
  render(G, { mode, left, banner, disco: G.disco, discoT, flash, flashColor }, t, dt);
});

let cel = 0;
function celebrate(dt) {
  cel += dt;
  if (cel < 0.35) return;
  cel = 0;
  const x = 300 + Math.random() * 1320, y = 260 + Math.random() * 600;
  const team = winner === -1 ? (Math.random() < 0.5 ? 0 : 1) : winner;
  fx({ type: 'confetti', x, y, team });
}

// ---- engine hooks (registered after everything they use exists) -----------------------------
S.demoSplats(G);
resetTerritory(G);
rebalance();
vn.onJoin(join);
vn.onLeave(leave);
vn.onStart(() => startMatch());
vn.onEnd(() => fadeOut());
let lastDrop = -9;
vn.onReact((emoji, name, player) => {
  // the engine floats every emoji; at most one care package falls per second so the lawn stays playable
  if (mode === 'final' || mode === 'over' || G.drops.length > 6 || G.clock - lastDrop < 1) return;
  lastDrop = G.clock;
  const mine = player && humans.get(player.id);
  const team = mine ? mine.team : G.counts[1] === G.counts[2] ? (vn.random() < 0.5 ? 0 : 1) : G.counts[1] < G.counts[2] ? 0 : 1;
  S.addDrop(G, emoji, team, name);
});
vn.ready();
