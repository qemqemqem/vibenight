// Night of the Living Drag: a maze chase in a pixel-art cyberpunk club.
//
// Each round one player is the queen: she struts the club collecting glitter
// while everyone else, as shambling zombie clubbers, hunts her wig. Cocktails
// flip the chase for a few seconds (slay mode: the zombies get starstruck and
// flee, and she can send them back to the velvet queue). Three snatched wigs
// end her round early. Everyone gets a turn in the crown; highest total wins.
//
// The whole scene is drawn on a small buffer (270 px tall) and scaled up with
// nearest-neighbour pixels; neon bits are drawn a second time on an "emissive"
// layer that is blurred cheaply (repeated halving) and added on top as glow.
import vn from '/sdk/vibenight.js';
import {
  MW, MH, TILE, grid, FLOOR, WALL, PEN, DOOR, SEQUINS, COCKTAILS, PEN_SLOTS, QUEEN_START,
  DOOR_TILE, BUBBLY_TILE, DANCE, RUNWAY, wrapX, tileAt, DIRS, DIR4, bfs, queenWalk,
} from './maze.js';
import * as art from './art.js';
import * as snd from './sound.js';

const { sfx } = snd;
const rand = () => vn.random();
const pickOf = a => a[Math.floor(rand() * a.length) % a.length];
const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));
const nowS = () => performance.now() / 1000;
const fmt = n => Math.round(n).toLocaleString('en-US');

// ---- tuning ------------------------------------------------------------------------
const SPEED = { queen: 6.0, human: 5.5, ai: 4.6, aiRamp: 0.016, aiMax: 5.35, exit: 3.4, scared: 0.55 };
const STRUT = { mult: 1.75, time: 0.45, cool: 2.2 };   // the queen's dash
const LURCH = { mult: 1.6, time: 0.4, cool: 3.0 };     // a zombie's dash
const SLAY_TIME = 7;
const WIGS = 3;
const IDLE_AUTO = { zombie: 6, queen: 8 };   // seconds without input before a player's character goes on autopilot
const REVEAL = 4.4, SNATCH = 1.9, ROUND_END = 4.4, FINALE = 2.4;
const PTS = { sequin: 10, cocktail: 50, slay: 100, bubbly: 300, snatch: 600, clear: 1000, wig: 250 };
const AI_SHIRTS = ['#3f7fbf', '#bf5a3f', '#7a4fbf', '#3fbf8a', '#bfa23f', '#bf3f7f'];
const PRE = ['MISS', 'LADY', 'MADAME', 'DAME', 'DUCHESS', 'PRINCESS', 'BARONESS', 'MOTHER', 'AUNTIE'];
const POST = ['SEQUINS', 'DIVINE', 'LA RUE', 'VON GLITZ', 'COUTURE', 'GLAMAZON', 'THUNDERHEELS', 'STARDUST',
  'RHINESTONE', 'MASCARA', 'ST. SPARKLE', 'VOLTAGE', 'DEVINE', 'CHANDELIER', 'McFIERCE', 'DE LUXE'];
const WIG_COLORS = ['#ff4fd8', '#fff2a8', '#59d7ff', '#c08bff', '#ff5a4f', '#ffd23f', '#9bff6a'];
const SKINS = ['#f2c29b', '#c98e62', '#8d5a3b', '#f7d6bf', '#a86d45', '#e9b48a'];

// ---- view --------------------------------------------------------------------------
const view = vn.canvas({ background: '#07030d' });
const ctx = view.ctx;
const mk = () => document.createElement('canvas');
const pix = mk(), g = pix.getContext('2d');           // the scene
const emi = mk(), e = emi.getContext('2d');           // emissive copy for the glow
const half = mk(), quarter = mk(), eighth = mk();
const hc = half.getContext('2d'), qc = quarter.getContext('2d'), ec = eighth.getContext('2d');
const MAZE_W = MW * TILE, MAZE_H = MH * TILE;
const HUDW = 136;
let BW = 480, BH = 270, S = 4, MX = 148, MY = 9;
let layoutKey = '';
let bgLayer = null, mazeBase = null, edgeLayer = null, edgeSlay = null;

function layout() {
  const key = `${view.width}x${view.height}`;
  if (key === layoutKey) return;
  layoutKey = key;
  const aspect = Math.max(0.5, view.width / Math.max(1, view.height));
  BH = Math.max(270, Math.ceil((HUDW + 20 + MAZE_W) / aspect));
  BW = Math.ceil(BH * aspect);
  S = view.height / BH;
  pix.width = emi.width = BW; pix.height = emi.height = BH;
  half.width = Math.ceil(BW / 2); half.height = Math.ceil(BH / 2);
  quarter.width = Math.ceil(BW / 4); quarter.height = Math.ceil(BH / 4);
  eighth.width = Math.ceil(BW / 8); eighth.height = Math.ceil(BH / 8);
  MY = Math.floor((BH - MAZE_H) / 2);
  MX = HUDW + 12 + Math.max(0, Math.floor((BW - (HUDW + 12) - MAZE_W - 8) / 2));
  buildLayers();
}

const tx = fx => MX + fx * TILE + TILE / 2;           // tile coords → buffer px (tile centre)
const ty = fy => MY + fy * TILE + TILE / 2;

function buildLayers() {
  // club wall: dark bricks with a purple haze
  bgLayer = mk(); bgLayer.width = BW; bgLayer.height = BH;
  const b = bgLayer.getContext('2d');
  const grad = b.createLinearGradient(0, 0, 0, BH);
  grad.addColorStop(0, '#1a0b2e'); grad.addColorStop(0.6, '#0c0617'); grad.addColorStop(1, '#07030d');
  b.fillStyle = grad; b.fillRect(0, 0, BW, BH);
  b.fillStyle = 'rgba(0,0,0,0.35)';
  for (let y = 0; y < BH; y += 6) {
    b.fillRect(0, y, BW, 1);
    for (let x = ((y / 6) % 2) * 6; x < BW; x += 12) b.fillRect(x, y, 1, 6);
  }
  b.fillStyle = 'rgba(255,80,220,0.035)';
  for (let y = 0; y < BH; y += 2) b.fillRect(0, y, BW, 1);   // scanlines

  // floor + walls
  mazeBase = mk(); mazeBase.width = MAZE_W; mazeBase.height = MAZE_H;
  const m = mazeBase.getContext('2d');
  for (let y = 0; y < MH; y++) {
    for (let x = 0; x < MW; x++) {
      const t = grid[y * MW + x], px = x * TILE, py = y * TILE;
      if (t === WALL) {
        m.fillStyle = '#1b0e31'; m.fillRect(px, py, TILE, TILE);
        m.fillStyle = '#241341'; m.fillRect(px, py, TILE, 3);
        if ((x * 7 + y * 3) % 5 === 0) { m.fillStyle = '#2c1850'; m.fillRect(px + 3, py + 5, 2, 1); }
      } else if (t === PEN) {
        m.fillStyle = (x + y) % 2 ? '#2b0d3d' : '#33104a'; m.fillRect(px, py, TILE, TILE);
        m.fillStyle = '#4a1766'; m.fillRect(px + 5, py + 5, 2, 2);
      } else {
        m.fillStyle = (x + y) % 2 ? '#0f0819' : '#120a1f'; m.fillRect(px, py, TILE, TILE);
        m.fillStyle = '#1c1030'; m.fillRect(px, py, 1, 1);
      }
    }
  }
  // runway carpet
  for (let y = RUNWAY.y0; y <= RUNWAY.y1; y++) {
    m.fillStyle = '#5a1043'; m.fillRect(RUNWAY.x * TILE + 1, y * TILE, TILE - 2, TILE);
    m.fillStyle = '#7a1a5c'; m.fillRect(RUNWAY.x * TILE + 5, y * TILE, 2, TILE);
  }
  // sign over the queue
  const sign = art.textCanvas('VELVET QUEUE', 1, '#ff7ae6', null);
  m.drawImage(sign, Math.round(13.5 * TILE - sign.width / 2), TILE);

  // neon edges: pink on the outer walls, cyan on the islands
  const comp = new Int16Array(MW * MH).fill(-1);
  let n = 0;
  for (let i = 0; i < MW * MH; i++) {
    if (grid[i] !== WALL || comp[i] >= 0) continue;
    const st = [i]; comp[i] = n;
    while (st.length) {
      const j = st.pop(), x = j % MW, y = (j / MW) | 0;
      for (const [dx, dy] of DIR4) {
        const nx = x + dx, ny = y + dy;
        if (nx < 0 || ny < 0 || nx >= MW || ny >= MH) continue;
        const k = ny * MW + nx;
        if (grid[k] === WALL && comp[k] < 0) { comp[k] = n; st.push(k); }
      }
    }
    n++;
  }
  const outer = comp[0];
  const edges = (colors) => {
    const c = mk(); c.width = MAZE_W; c.height = MAZE_H;
    const q = c.getContext('2d');
    for (let y = 0; y < MH; y++) for (let x = 0; x < MW; x++) {
      const i = y * MW + x;
      if (grid[i] !== WALL) continue;
      q.fillStyle = comp[i] === outer ? colors[0] : colors[1];
      const open = (dx, dy) => { const nx = x + dx, ny = y + dy; return nx >= 0 && ny >= 0 && nx < MW && ny < MH && grid[ny * MW + nx] !== WALL; };
      const px = x * TILE, py = y * TILE;
      if (open(0, -1)) q.fillRect(px, py + 2, TILE, 1);
      if (open(0, 1)) q.fillRect(px, py + TILE - 3, TILE, 1);
      if (open(-1, 0)) q.fillRect(px + 2, py, 1, TILE);
      if (open(1, 0)) q.fillRect(px + TILE - 3, py, 1, TILE);
    }
    // trim the stubs that poke past corners
    for (let y = 0; y < MH; y++) for (let x = 0; x < MW; x++) {
      const i = y * MW + x;
      if (grid[i] !== WALL) continue;
      const wall = (dx, dy) => { const nx = x + dx, ny = y + dy; return nx < 0 || ny < 0 || nx >= MW || ny >= MH || grid[ny * MW + nx] === WALL; };
      const px = x * TILE, py = y * TILE;
      if (!wall(0, -1) && !wall(-1, 0)) q.clearRect(px, py, 2, 2);
      if (!wall(0, -1) && !wall(1, 0)) q.clearRect(px + TILE - 2, py, 2, 2);
      if (!wall(0, 1) && !wall(-1, 0)) q.clearRect(px, py + TILE - 2, 2, 2);
      if (!wall(0, 1) && !wall(1, 0)) q.clearRect(px + TILE - 2, py + TILE - 2, 2, 2);
    }
    return c;
  };
  edgeLayer = edges(['#ff3fd2', '#3ff0ff']);
  edgeSlay = edges(['#ffd23f', '#ff6ad5']);
}

// ---- people & actors -----------------------------------------------------------------
const people = new Map();      // id → { id, name, color, total, turns, present, lastInput, snatches, slays }
function person(p) {
  let ps = people.get(p.id);
  if (!ps) {
    ps = { id: p.id, name: String(p.name ?? 'Guest').slice(0, 16), color: p.color ?? '#ff4fd8', total: 0, turns: 0, present: true, lastInput: nowS(), joinedAt: nowS() };
    people.set(p.id, ps);
  }
  ps.present = true;
  if (p.name) ps.name = String(p.name).slice(0, 16);
  if (p.color) ps.color = p.color;
  return ps;
}
const presentPeople = () => [...people.values()].filter(p => p.present);

let started = false, ended = false;
let demo = true;               // the attract-mode demo, before the game starts
let phase = 'play';            // reveal | play | snatch | roundEnd | finale | party
let phaseT = 0;
let round = 0, roundT = 0, roundLen = 40, roundScore = 0;
let queen = null;
let zombies = [];
let wigs = WIGS;
let slayT = 0, slayCombo = 0;
const sequin = new Uint8Array(MW * MH);
let sequinLeft = 0;
let drinks = [];
let bubbly = null, bubblyDone = false, demoBubblyT = 0;
let persona = { title: 'LADY GLITTERBOMB', wig: '#ff4fd8', skin: '#c98e62', dress: '#59f3ff', name: 'GLITTERBOMB' };
let reveal = null;
let summary = null;
let snatchers = [];
let flyingWig = null;
let busyAt = 0;
let shake = 0;
let aiSeq = 0;
let sequinCombo = 0, sequinComboT = 0;
let groanT = 0;

function makeActor(kind, x, y) {
  return {
    kind, cx: x, cy: y, dir: [0, 0], t: 0, want: [0, 0], inputWant: null,
    dashT: 0, dashCd: 0, invuln: 0, anim: 0, moving: false, face: 'D',
    state: 'free', releaseT: 0, slainT: 0, scared: false, persona: 0, noise: 1,
    human: false, auto: true, pid: null, name: '', color: '#fff', wig: null, seed: aiSeq++, trail: [], trailT: 0,
  };
}
function makeQueen(ps) {
  const q = makeActor('queen', QUEEN_START[0], QUEEN_START[1]);
  if (ps) { q.human = true; q.auto = false; q.pid = ps.id; q.name = ps.name; q.color = ps.color; }
  q.invuln = 0;
  return q;
}
function makeZombie(ps) {
  const z = makeActor('zombie', 13, 2);
  if (ps) { z.human = true; z.auto = false; z.pid = ps.id; z.name = ps.name; z.color = ps.color; }
  else z.color = AI_SHIRTS[z.seed % AI_SHIRTS.length];
  z.persona = z.seed % 4;
  z.noise = [0.6, 0.9, 2.4, 1.3][z.persona];
  z.state = 'pen';
  return z;
}
function penZombie(z, k, release) {
  const [x, y] = PEN_SLOTS[k % PEN_SLOTS.length];
  Object.assign(z, { cx: x, cy: y, t: 0, dir: [0, 0], want: [0, 0], state: 'pen', releaseT: release, scared: false, dashT: 0 });
}
function penAll(first, gap) {
  // humans leave the queue first, so nobody waits long
  const order = [...zombies].sort((a, b) => (b.human ? 1 : 0) - (a.human ? 1 : 0));
  order.forEach((z, k) => penZombie(z, k, first + k * gap));
}
const humanZombies = () => zombies.filter(z => z.human).length;
// AI zombies fill the horde up to four; one "bouncer" stays on in all but the biggest rooms
const aiTarget = () => { const h = humanZombies(); return h >= 6 ? 0 : Math.max(1, 4 - h); };
function fillAI() {
  let ai = zombies.filter(z => !z.human);
  while (ai.length > aiTarget()) {
    const z = ai.find(a => a.state !== 'free') ?? ai[ai.length - 1];
    if (z.state === 'free') burst(tx(pos(z).x), ty(pos(z).y) - 6, 14, ['#86c95a', '#ffffff', '#ff4fd8']);
    zombies.splice(zombies.indexOf(z), 1);
    ai = zombies.filter(a => !a.human);
  }
  while (ai.length < aiTarget()) {
    const z = makeZombie(null);
    zombies.push(z);
    penZombie(z, zombies.length - 1, phase === 'play' ? 1 + ai.length * 0.8 : 0.5 + ai.length * 0.8);
    ai.push(z);
  }
}

function setupBoard() {
  sequin.fill(0);
  for (const i of SEQUINS) sequin[i] = 1;
  sequinLeft = SEQUINS.length;
  drinks = COCKTAILS.map(([x, y], k) => ({ x, y, kind: k, alive: true }));
  bubbly = null; bubblyDone = false;
  slayT = 0; slayCombo = 0;
  for (const z of zombies) z.scared = false;
}

// ---- the attract-mode demo -----------------------------------------------------------
function startDemo() {
  demo = true;
  phase = 'play'; phaseT = 0;
  persona = { title: 'LADY GLITTERBOMB', name: 'GLITTERBOMB', wig: '#ff4fd8', skin: '#c98e62', dress: '#59f3ff' };
  queen = makeQueen(null);
  queen.invuln = 1;
  zombies = [];
  for (const p of vn.players) zombies.push(makeZombie(person(p)));
  fillAI();
  penAll(0.6, 0.9);
  setupBoard();
  wigs = WIGS;
  roundT = 0;
}

// ---- rounds ---------------------------------------------------------------------------
function makePersona(ps) {
  return {
    title: `${pickOf(PRE)} ${ps.name.toUpperCase()} ${pickOf(POST)}`,
    name: ps.name,
    wig: pickOf(WIG_COLORS),
    skin: pickOf(SKINS),
    dress: ps.color,
  };
}

function startRound() {
  const present = presentPeople();
  if (!present.length) return finish();
  round++;
  demo = false;
  const fewest = Math.min(...present.map(p => p.turns));
  const cands = present.filter(p => p.turns === fewest);
  const chosen = cands[Math.floor(rand() * cands.length) % cands.length];
  chosen.turns++;
  persona = makePersona(chosen);
  queen = makeQueen(chosen);
  zombies = present.filter(p => p !== chosen).map(p => makeZombie(p));
  fillAI();
  penAll(99, 0);
  setupBoard();
  wigs = WIGS; roundT = 0; roundScore = 0; snatchers = []; flyingWig = null;
  roundLen = computeRoundLen();
  // the spotlight roulette: ticks that slow down and land on the chosen one
  const names = present.map(p => p.name);
  const times = [];
  if (names.length > 1) for (let t = 0.15, dt = 0.06; t < 2.1; dt *= 1.14) { times.push(t); t += dt; }
  else times.push(0.3);
  const n = names.length;
  const landIdx = present.indexOf(chosen);
  reveal = { names, times, start: ((landIdx - (times.length - 1)) % n + n * 64) % n, shown: -1, landed: false, chosen };
  phase = 'reveal'; phaseT = 0;
  vn.busy();
  for (const p of present) tell(p.id, p === chosen ? '👑 Spotlight on YOU…' : '🔦 Who gets the crown this round?');
}

function computeRoundLen() {
  const present = presentPeople();
  const left = vn.timeLeft();
  if (!Number.isFinite(left)) return 40;
  const remaining = present.length <= 1 ? Math.max(1, 3 - round) : present.filter(p => p.turns === 0).length + 1;
  return clamp(Math.floor((left - 6) / remaining - 12), 20, 45);
}

function moreRounds() {
  const present = presentPeople();
  if (!present.length) return false;
  if (vn.timeLeft() < 30) return false;
  if (present.length === 1) return round < 2;
  return present.some(p => p.turns === 0);
}

function beginPlay() {
  phase = 'play'; phaseT = 0;
  penAll(0.4, 0.55);
  queen.invuln = 1.2;
  queen.dir = [0, -1]; queen.want = [0, -1];     // she sashays up the runway until steered
  sfx.werk();
  announce('WERK!', null, '#ffd23f', 1.0);
  const qn = queen.name || 'the queen';
  if (queen.human) tell(queen.pid, '👑 You are the QUEEN! Grab glitter, dodge zombies. 🍸 = SLAY');
  for (const z of zombies) if (z.human) tell(z.pid, `🧟 ZOMBIE! Hunt ${qn.slice(0, 14)} & snatch her wig. Strut = lurch`);
  vn.vibrate('*', 60);
}

function endRound(reason) {
  if (phase === 'roundEnd' || phase === 'finale' || phase === 'party') return;
  let bonus = 0, head = '', sub = '';
  if (reason === 'time') { bonus = wigs * PTS.wig; head = 'SHE SURVIVED!'; sub = `+${wigs * PTS.wig} FOR ${wigs} WIG${wigs === 1 ? '' : 'S'} LEFT`; }
  else if (reason === 'clear') { bonus = PTS.clear + wigs * PTS.wig; head = 'FLAWLESS!'; sub = 'THE WHOLE FLOOR, SPARKLING'; }
  else if (reason === 'wigless') { head = 'WIGLESS!'; sub = 'THE ZOMBIES TAKE THE ROUND'; }
  else { head = 'SHE LEFT THE CLUB'; sub = 'ON TO THE NEXT QUEEN'; }
  if (bonus && queen) award(queen, bonus, pos(queen));
  summary = { reason, head, sub, title: persona.title, name: queen?.name ?? '', score: roundScore, snatchers: [...snatchers] };
  phase = 'roundEnd'; phaseT = 0;
  slayT = 0;
  snd.setSlay(false);
  for (const z of zombies) z.scared = false;
  if (reason === 'wigless') { snd.duck(1.5); } else sfx.win();
  if (reason !== 'wigless') confettiBurst(60);
  announce(head, sub, reason === 'wigless' ? '#86c95a' : '#ffd23f', 3.2);
  vn.busy();
  for (const p of presentPeople()) tell(p.id, reason === 'wigless' ? '🧟 The horde wins this round!' : `👑 ${head} Next round coming up…`);
}

function finale() {
  phase = 'finale'; phaseT = 0;
  announce("THAT'S A WRAP!", 'THE CROWN GOES TO…', '#ff4fd8', FINALE);
  sfx.win();
  confettiBurst(120);
  vn.busy();
}

function finish() {
  if (ended) return;
  ended = true;
  phase = 'party'; phaseT = 0;
  slayT = 0;
  for (const z of zombies) z.scared = false;
  const list = [...people.values()].sort((a, b) => b.total - a.total);
  if (!list.length) { vn.end({ message: 'The club emptied out before anyone took the crown.' }); return; }
  const top = list[0];
  const tied = list.filter(p => p.total === top.total);
  const winner = tied.map(p => p.name).join(' & ').slice(0, 40);
  const message = (tied.length > 1
    ? `A tie for the crown at ${fmt(top.total)} points! Share the tiara.`
    : `${top.name} takes the crown with ${fmt(top.total)} points. Long may she reign!`).slice(0, 120);
  vn.end({ winner, message, scores: list.slice(0, 16).map(p => ({ name: p.name, score: p.total, color: p.color })) });
  danceParty(top);
  for (const p of list) if (p.present) tell(p.id, tied.includes(p) ? '👑 YOU WON THE CROWN! Slay.' : `💃 That's a wrap! You scored ${fmt(p.total)}`);
  confettiBurst(160);
}

// The winner takes the crown and everyone dances on the floor.
function danceParty(top) {
  flyingWig = null; banner = null;
  if (top) {
    persona = { ...makePersona(top), title: 'QUEEN OF THE NIGHT' };
    queen = makeQueen(top);
    zombies = zombies.filter(z => z.pid !== top.id);
  }
  const spots = [];
  for (let y = DANCE.y0; y <= DANCE.y1; y++) for (let x = DANCE.x0; x <= DANCE.x1; x++) if (grid[y * MW + x] === FLOOR) spots.push([x, y]);
  spots.sort((a, b) => Math.hypot(a[0] - 13, a[1] - 12) - Math.hypot(b[0] - 13, b[1] - 12));
  const [qx, qy] = spots.shift();
  Object.assign(queen, { cx: qx, cy: qy, t: 0, dir: [0, 0], invuln: 0 });
  zombies.forEach((z, k) => {
    const [x, y] = spots[k % spots.length];
    Object.assign(z, { cx: x, cy: y, t: 0, dir: [0, 0], state: 'free', scared: false });
  });
  sparkle(tx(qx), ty(qy) - 10, 40);
}

// ---- movement ---------------------------------------------------------------------------
function canMove(a, d) {
  if (!d || (!d[0] && !d[1])) return false;
  const t = tileAt(a.cx + d[0], a.cy + d[1]);
  if (t === WALL) return false;
  if (a.kind === 'queen') return t === FLOOR;
  if (a.state === 'exiting' || a.state === 'pen') return true;
  return t === FLOOR;
}
const pos = a => ({ x: a.cx + a.dir[0] * a.t, y: a.cy + a.dir[1] * a.t });
const tileOf = a => { const p = pos(a); return Math.round(p.y) * MW + wrapX(Math.round(p.x)); };
const same = (a, b) => a && b && a[0] === b[0] && a[1] === b[1];

function moveActor(a, dist) {
  if (a.t > 0 && a.want && same(a.want, [-a.dir[0], -a.dir[1]])) {      // turn around mid-tile
    a.cx = wrapX(a.cx + a.dir[0]); a.cy += a.dir[1];
    a.dir = a.want; a.t = 1 - a.t;
  }
  let moved = 0;
  for (let guard = 0; dist > 1e-6 && guard < 6; guard++) {
    if (a.t === 0) {
      decide(a);
      if (canMove(a, a.want)) a.dir = a.want;
      if (!canMove(a, a.dir)) { a.dir = [0, 0]; break; }
    }
    const s = Math.min(dist, 1 - a.t);
    a.t += s; dist -= s; moved += s;
    if (a.t >= 1 - 1e-9) { a.cx = wrapX(a.cx + a.dir[0]); a.cy += a.dir[1]; a.t = 0; }
  }
  a.moving = moved > 0;
  a.anim += moved;
  if (a.dir[0] || a.dir[1]) a.face = a.dir[0] > 0 ? 'R' : a.dir[0] < 0 ? 'L' : a.dir[1] > 0 ? 'D' : 'U';
}

// A turn pressed just after passing a junction still takes it.
function postTurn(a) {
  if (a.t <= 0 || a.t > 0.3 || !a.want) return;
  if (same(a.want, a.dir) || same(a.want, [-a.dir[0], -a.dir[1]])) return;
  if (!canMove(a, a.want)) return;
  a.t = 0;
  a.dir = a.want;
}

function speedOf(a) {
  if (a.kind === 'queen') return SPEED.queen * (slayT > 0 ? 1.08 : 1) * (a.dashT > 0 ? STRUT.mult : 1) * (demo ? 0.92 : 1) * (a.human && a.auto ? 0.82 : 1);
  if (a.state === 'exiting') return SPEED.exit;
  const many = humanZombies();
  let s = a.human && !a.auto
    ? SPEED.human * (many > 4 ? Math.max(0.82, 1 - 0.035 * (many - 4)) : 1)
    : Math.min(SPEED.aiMax, SPEED.ai + roundT * SPEED.aiRamp) * (demo ? 0.92 : 1);
  if (a.scared) s *= SPEED.scared;
  if (a.dashT > 0) s *= LURCH.mult;
  if (a.cy === 10 && (a.cx <= 1 || a.cx >= MW - 2)) s *= 0.7;     // the side doors are a squeeze
  return s;
}

// ---- brains -------------------------------------------------------------------------------
let qField = null, qFieldKey = -1;
let zField = null, zFieldFrame = -1;
let frame = 0;
const CORNERS = [[1, 1], [25, 1], [1, 19], [25, 19]].map(([x, y]) => bfs([y * MW + x], queenWalk));
const aheadCache = new Map();

function queenField() {
  const k = queen ? tileOf(queen) : -1;
  if (k !== qFieldKey || !qField) { qFieldKey = k; qField = bfs(k >= 0 ? [k] : [], queenWalk); aheadCache.clear(); }
  return qField;
}
function aheadField(n) {
  const qf = queenField();
  const key = `${n}:${queen.dir}`;
  let f = aheadCache.get(key);
  if (f) return f;
  let x = queen.cx, y = queen.cy;
  for (let i = 0; i < n; i++) {
    const nx = wrapX(x + queen.dir[0]), ny = y + queen.dir[1];
    if (tileAt(nx, ny) !== FLOOR) break;
    x = nx; y = ny;
  }
  f = (x === queen.cx && y === queen.cy) ? qf : bfs([y * MW + x], queenWalk);
  aheadCache.set(key, f);
  return f;
}
function zombieField() {
  if (zFieldFrame === frame && zField) return zField;
  zFieldFrame = frame;
  zField = bfs(zombies.filter(z => z.state === 'free' && !z.scared).map(tileOf), queenWalk);
  return zField;
}
const scatterNow = () => !demo && roundT > 5 && roundT % 17 < 3.2;

function decide(a) {
  if (a.kind === 'zombie' && a.state === 'exiting') return exitDecide(a);
  if (a.human && !a.auto) return;
  if (a.kind === 'queen') queenDecide(a); else zombieDecide(a);
}
function exitDecide(a) {
  if (a.cy <= 3 && a.cx !== DOOR_TILE[0]) a.want = [Math.sign(DOOR_TILE[0] - a.cx), 0];
  else if (a.cy < 5) a.want = [0, 1];
  else {
    a.state = 'free';
    a.want = a.human && a.inputWant && !same(a.inputWant, [0, -1]) ? a.inputWant : (rand() < 0.5 ? [-1, 0] : [1, 0]);
  }
}
function zombieDecide(a) {
  if (!queen) return;
  const opts = DIR4.filter(d => canMove(a, d));
  if (!opts.length) return;
  const fwd = opts.filter(d => !same(d, [-a.dir[0], -a.dir[1]]));
  const choices = fwd.length ? fwd : opts;
  let field;
  if (a.scared) field = queenField();
  else if (scatterNow() && !a.human) field = CORNERS[a.persona];
  else if (a.persona === 1) field = aheadField(4);
  else if (a.persona === 3 && queenField()[tileOf(a)] > 11) field = null;   // wanders until close
  else field = queenField();
  let best = choices[0], bestS = Infinity;
  for (const d of choices) {
    const j = (a.cy + d[1]) * MW + wrapX(a.cx + d[0]);
    let s = field ? field[j] : 0;
    if (a.scared) s = -s;
    s += rand() * (field ? a.noise : 10);
    if (s < bestS) { bestS = s; best = d; }
  }
  a.want = best;
  // lurch when she's close and in line
  if (!a.scared && a.dashCd <= 0 && phase === 'play') {
    const qp = pos(queen);
    if ((Math.round(qp.y) === a.cy && Math.abs(qp.x - a.cx) < 4) || (Math.round(qp.x) === a.cx && Math.abs(qp.y - a.cy) < 4)) {
      if (rand() < 0.35) dash(a);
    }
  }
}
function queenDecide(a) {
  const zf = zombieField();
  const opts = DIR4.filter(d => canMove(a, d));
  if (!opts.length) return;
  const sleepwalking = a.human && a.auto;
  const hunting = !sleepwalking && slayT > 1.2 && zombies.some(z => z.state === 'free' && z.scared);
  let targets;
  if (hunting) targets = zombies.filter(z => z.state === 'free' && z.scared).map(tileOf);
  else {
    targets = [];
    const near = zf[tileOf(a)] < 7;
    for (const d of drinks) if (d.alive) targets.push(d.y * MW + d.x);
    if (!near || !targets.length) {
      for (let i = 0; i < sequin.length; i++) if (sequin[i]) targets.push(i);
      if (bubbly) targets.push(bubbly.y * MW + bubbly.x);
    }
    if (!targets.length) targets.push(QUEEN_START[1] * MW + QUEEN_START[0]);
  }
  const tf = bfs(targets, queenWalk);
  let best = opts[0], bestS = Infinity;
  for (const d of opts) {
    const j = (a.cy + d[1]) * MW + wrapX(a.cx + d[0]);
    const dz = zf[j];
    let s = tf[j] + (dz <= 1 ? 90 : dz <= 2 ? 34 : dz <= 3 ? 12 : dz <= 5 ? 3 : 0);
    if (same(d, [-a.dir[0], -a.dir[1]])) s += 0.7;
    s += rand() * 0.6;
    if (s < bestS) { bestS = s; best = d; }
  }
  a.want = best;
  if (zf[tileOf(a)] <= 2 && a.dashCd <= 0 && !hunting && !sleepwalking) dash(a);
}

// ---- input ------------------------------------------------------------------------------------
const lastIn = new Map();
vn.onInput(p => lastIn.set(p.id, nowS()));

function control(a) {
  if (!a.human) return;
  const pr = vn.presses(a.pid);
  const pad = vn.pad(a.pid);
  let w = null;
  for (const k of pr) if (DIRS[k]) w = DIRS[k];
  if (!w) {
    const ax = Math.abs(pad.x || 0), ay = Math.abs(pad.y || 0);
    if (Math.max(ax, ay) > 0.45) w = ax > ay ? [Math.sign(pad.x), 0] : [0, Math.sign(pad.y)];
  }
  const last = lastIn.get(a.pid) ?? 0;
  const ps = people.get(a.pid);
  a.auto = nowS() - Math.max(last, ps?.joinedAt ?? 0) > IDLE_AUTO[a.kind];
  if (w) {
    a.inputWant = w;
    if (a.kind === 'queen' || a.state === 'free') { a.want = w; postTurn(a); }
  }
  if (pr.has('a') || pr.has('b') || pr.has('0') || pr.has('1') || pr.has('2') || pr.has('3')) dash(a);
}

function dash(a) {
  if (a.dashCd > 0) return;
  if (phase !== 'play') return;
  if (a.kind === 'zombie' && a.state !== 'free') return;
  const d = a.kind === 'queen' ? STRUT : LURCH;
  a.dashT = d.time; a.dashCd = d.cool;
  if (a.kind === 'queen') { sfx.strut(); sparkle(tx(pos(a).x), ty(pos(a).y) - 8, 8); }
  else { if (a.human) sfx.lurch(); puff(tx(pos(a).x), ty(pos(a).y) + 4); }
  if (a.human && !demo) vn.vibrate(a.pid, 25);
}

// ---- events -----------------------------------------------------------------------------------
function award(a, pts, at, color = '#ffd23f') {
  if (at) popup(tx(at.x), ty(at.y) - 18, `+${pts}`, color);
  if (demo || !a?.human) return;
  const ps = people.get(a.pid);
  if (ps) ps.total += pts;
  if (a === queen) roundScore += pts;
}

function pickups(dt) {
  if (!queen) return;
  const i = tileOf(queen);
  const qp = pos(queen);
  if (sequin[i]) {
    sequin[i] = 0; sequinLeft--;
    sequinCombo = sequinComboT > 0 ? sequinCombo + 1 : 0;
    sequinComboT = 0.45;
    sfx.sequin(sequinCombo);
    award(queen, PTS.sequin, null);
    sparkle(tx(qp.x), ty(qp.y), 3);
  }
  for (const d of drinks) {
    if (!d.alive || i !== d.y * MW + d.x) continue;
    d.alive = false;
    drink(d);
  }
  if (bubbly && i === bubbly.y * MW + bubbly.x) {
    award(queen, PTS.bubbly, qp, '#fff2a8');
    sfx.pop();
    burst(tx(bubbly.x), ty(bubbly.y) - 6, 24, ['#fff2a8', '#ffd23f', '#ffffff']);
    announce('BOTTLE SERVICE!', `+${PTS.bubbly}`, '#fff2a8', 1.4);
    bubbly = null;
  }
  if (sequinLeft <= 0) {
    if (demo) setupBoard();
    else endRound('clear');
  }
}

function drink(d) {
  slayT = SLAY_TIME; slayCombo = 0;
  snd.setSlay(true);
  sfx.cocktail();
  award(queen, PTS.cocktail, { x: d.x, y: d.y }, art.DRINKS[d.kind].liquid);
  burst(tx(d.x), ty(d.y) - 4, 30, [art.DRINKS[d.kind].liquid, '#ffffff', '#ffd23f']);
  for (const z of zombies) {
    if (z.state !== 'free') continue;
    z.scared = true;
    if (z.t > 0) { z.cx = wrapX(z.cx + z.dir[0]); z.cy += z.dir[1]; z.dir = [-z.dir[0], -z.dir[1]]; z.t = 1 - z.t; }
    else z.dir = [-z.dir[0], -z.dir[1]];
    z.want = z.dir;
    if (z.human) note(z.pid, "😱 She's SLAYING! Run from her!", 80);
  }
  announce('SLAY MODE!', art.DRINKS[d.kind].name, art.DRINKS[d.kind].liquid, 1.6);
  if (queen.human) note(queen.pid, '💅 SLAY MODE! Chase the zombies down!', 60);
  shake = Math.max(shake, 3);
}

function slayZombie(z) {
  const zp = pos(z);
  slayCombo++;
  const pts = PTS.slay * 2 ** Math.min(slayCombo - 1, 3);
  award(queen, pts, zp, '#ff6ad5');
  sfx.slay(slayCombo);
  burst(tx(zp.x), ty(zp.y) - 8, 34, ['#ff4fd8', '#ffd23f', '#59f3ff', '#ffffff']);
  z.state = 'slain'; z.slainT = 2.6; z.scared = false; z.dashT = 0;
  shake = Math.max(shake, 4);
  if (z.human) note(z.pid, '✨ Slayed! Back to the velvet queue…', 160);
  if (queen.human && !demo) vn.vibrate(queen.pid, 40);
  if (slayCombo >= 2) announce(['', '', 'DOUBLE SLAY!', 'TRIPLE SLAY!', 'QUAD SLAY!'][Math.min(slayCombo, 4)] || 'SLAYYY!', null, '#ff6ad5', 1.1);
}

function snatch(z) {
  phase = 'snatch'; phaseT = 0;
  wigs--;
  const qp = pos(queen), zp = pos(z);
  flyingWig = { x0: tx(qp.x), y0: ty(qp.y) - 20, z, t: 0, color: persona.wig };
  queen.dir = [0, 0]; queen.t = 0; queen.cx = wrapX(Math.round(qp.x)); queen.cy = Math.round(qp.y);
  if (z.human) {
    award(z, PTS.snatch, zp, z.color);
    snatchers.push(z.name);
    note(z.pid, `💇 You snatched her wig! +${PTS.snatch}`, 150);
  } else snatchers.push('the bouncer');
  if (queen.human) note(queen.pid, wigs > 0 ? `😱 Wig snatched! ${wigs} left. Keep strutting!` : '😱 All your wigs are gone!', 300);
  announce(wigs > 0 ? 'SNATCHED!' : 'WIGLESS!', z.human ? `BY ${z.name.toUpperCase()}` : null, '#86c95a', SNATCH);
  sfx.snatch();
  snd.duck(1.4);
  shake = 7;
  burst(tx(qp.x), ty(qp.y) - 14, 20, [persona.wig, '#ffffff']);
  if (!demo) vn.busy();
}

function respawnQueen() {
  queen.cx = QUEEN_START[0]; queen.cy = QUEEN_START[1]; queen.t = 0; queen.dir = [0, -1]; queen.want = [0, -1];
  queen.invuln = 2.2; queen.dashT = 0;
  slayT = 0; snd.setSlay(false);
  penAll(0.5, 0.45);
  phase = 'play'; phaseT = 0;
  sfx.respawn();
  sparkle(tx(QUEEN_START[0]), ty(QUEEN_START[1]) - 8, 20);
}

function collide() {
  if (!queen || phase !== 'play') return;
  const qp = pos(queen);
  for (const z of zombies) {
    if (z.state !== 'free') continue;
    const zp = pos(z);
    let dx = Math.abs(qp.x - zp.x);
    if (dx > MW / 2) dx = MW - dx;
    if (dx + Math.abs(qp.y - zp.y) > 0.62) continue;
    if (z.scared) slayZombie(z);
    else if (queen.invuln <= 0) { snatch(z); return; }
  }
}

// ---- the simulation ----------------------------------------------------------------------------
function update(dt) {
  frame++;
  snd.tick();
  phaseT += dt;
  shake = Math.max(0, shake - dt * 20);
  sequinComboT -= dt;
  updateFx(dt);
  if (!queen) return;

  const busyPhase = phase === 'reveal' || phase === 'snatch' || phase === 'roundEnd' || phase === 'finale';
  if (busyPhase && !demo && nowS() - busyAt > 2) { busyAt = nowS(); vn.busy(); }

  // a safety net for the engine's time cap
  if (started && !ended && vn.timeLeft() < 2.5) { finish(); return; }

  if (phase === 'reveal') return updateReveal();
  if (phase === 'snatch') {
    if (flyingWig) flyingWig.t = Math.min(1, flyingWig.t + dt / 0.7);
    if (flyingWig && flyingWig.t >= 1 && !flyingWig.z.wig) { flyingWig.z.wig = flyingWig.color; }
    if (phaseT >= SNATCH) {
      if (flyingWig) flyingWig.z.wig = flyingWig.color;
      flyingWig = null;
      if (wigs <= 0) {
        if (demo) { wigs = WIGS; setupBoard(); respawnQueen(); }
        else endRound('wigless');
      } else respawnQueen();
    }
    return;
  }
  if (phase === 'roundEnd') {
    if (phaseT >= ROUND_END) { if (moreRounds()) startRound(); else finale(); }
    return;
  }
  if (phase === 'finale') { if (phaseT >= FINALE) finish(); return; }
  if (phase === 'party') { for (const a of [queen, ...zombies]) { a.anim += dt * 2; a.moving = true; } return; }

  // phase === 'play'
  roundT += dt;
  if (!demo && roundT >= roundLen) { endRound('time'); return; }
  if (slayT > 0) {
    slayT -= dt;
    if (slayT <= 0) {
      slayT = 0; snd.setSlay(false);
      for (const z of zombies) if (z.scared) { z.scared = false; if (z.human) note(z.pid, '🧟 Back on the hunt!'); }
    }
  }
  // the bubbly comes out halfway through
  if (!demo && !bubblyDone && roundT > roundLen * 0.5) { bubblyDone = true; spawnBubbly(); }
  if (demo) { demoBubblyT += dt; if (demoBubblyT > 22) { demoBubblyT = 0; spawnBubbly(); } }
  if (bubbly) { bubbly.life -= dt; if (bubbly.life <= 0) bubbly = null; }

  for (const a of [queen, ...zombies]) {
    a.dashT = Math.max(0, a.dashT - dt);
    a.dashCd = Math.max(0, a.dashCd - dt);
    a.invuln = Math.max(0, a.invuln - dt);
    control(a);
  }
  for (const z of zombies) {
    if (z.state === 'slain') {
      z.slainT -= dt;
      if (z.slainT <= 0) { penZombie(z, zombies.indexOf(z), 0.5); }
    } else if (z.state === 'pen') {
      z.releaseT -= dt;
      if (z.releaseT <= 0) { z.state = 'exiting'; if (!demo) sfx.release(); }
    }
  }
  const steps = Math.max(1, Math.ceil(dt * 120));
  const h = dt / steps;
  for (let i = 0; i < steps && phase === 'play'; i++) {
    moveActor(queen, speedOf(queen) * h);
    pickups();
    if (phase !== 'play') break;
    for (const z of zombies) if (z.state === 'free' || z.state === 'exiting') moveActor(z, speedOf(z) * h);
    collide();
  }
  // trails behind a strutting queen
  queen.trailT -= dt;
  if (queen.dashT > 0 && queen.trailT <= 0) { queen.trailT = 0.05; queen.trail.push({ ...pos(queen), face: queen.face, life: 0.35 }); }
  for (const tr of queen.trail) tr.life -= dt;
  queen.trail = queen.trail.filter(tr => tr.life > 0);
  // groans when the horde closes in
  groanT -= dt;
  if (groanT <= 0 && slayT <= 0) {
    const qp = pos(queen);
    const close = zombies.some(z => z.state === 'free' && Math.abs(pos(z).x - qp.x) + Math.abs(pos(z).y - qp.y) < 3.5);
    if (close) { sfx.groan(); groanT = 2.2 + Math.random() * 1.5; } else groanT = 0.4;
  }
  // the boa leaves a sparkle now and then
  if (queen.moving && Math.random() < dt * 10) {
    const qp = pos(queen);
    parts.push({ x: tx(qp.x) + (Math.random() * 8 - 4), y: ty(qp.y) - 6 + Math.random() * 6, vx: 0, vy: -4, life: 0.6, max: 0.6, color: Math.random() < 0.5 ? persona.wig : '#ffffff', size: 1, glow: true });
  }
}

function updateReveal() {
  const r = reveal;
  let idx = -1;
  for (let k = 0; k < r.times.length; k++) if (phaseT >= r.times[k]) idx = k;
  if (idx !== r.shown && idx >= 0) {
    r.shown = idx;
    if (idx < r.times.length - 1) sfx.tick();
  }
  if (!r.landed && phaseT >= r.times[r.times.length - 1] + 0.05) {
    r.landed = true;
    sfx.fanfare();
    sparkle(tx(QUEEN_START[0]), ty(QUEEN_START[1]) - 10, 40);
    if (queen.human) vn.vibrate(queen.pid, 120);
  }
  if (phaseT >= REVEAL) beginPlay();
}

function spawnBubbly() {
  bubbly = { x: BUBBLY_TILE[0], y: BUBBLY_TILE[1], life: 9 };
  sfx.pop();
  sparkle(tx(bubbly.x), ty(bubbly.y) - 6, 14);
}

// ---- effects: particles, popups, announcements ------------------------------------------------------
const parts = [];
const popups = [];
let banner = null;
function burst(x, y, n, colors) {
  for (let i = 0; i < n; i++) {
    const a = Math.random() * Math.PI * 2, v = 20 + Math.random() * 60;
    parts.push({ x, y, vx: Math.cos(a) * v, vy: Math.sin(a) * v - 20, life: 0.6 + Math.random() * 0.5, max: 1.1, color: colors[i % colors.length], size: Math.random() < 0.3 ? 2 : 1, glow: true, grav: 60 });
  }
}
function sparkle(x, y, n) {
  for (let i = 0; i < n; i++) {
    parts.push({ x: x + (Math.random() * 14 - 7), y: y + (Math.random() * 14 - 7), vx: Math.random() * 16 - 8, vy: -10 - Math.random() * 20, life: 0.4 + Math.random() * 0.5, max: 0.9, color: ['#ffffff', '#ffd23f', '#ff9af0', '#9af6ff'][i % 4], size: 1, glow: true, star: Math.random() < 0.3 });
  }
}
function puff(x, y) {
  for (let i = 0; i < 6; i++) parts.push({ x, y, vx: Math.random() * 30 - 15, vy: -Math.random() * 10, life: 0.4, max: 0.4, color: '#6a5a7a', size: 2 });
}
function confettiBurst(n) {
  const cols = ['#ff4fd8', '#59f3ff', '#ffd23f', '#9bff6a', '#ff5a4f', '#ffffff', '#c08bff'];
  for (let i = 0; i < n; i++) {
    parts.push({ x: MX + Math.random() * MAZE_W, y: -10 - Math.random() * 80, vx: Math.random() * 20 - 10, vy: 30 + Math.random() * 40, life: 6, max: 6, color: cols[i % cols.length], size: Math.random() < 0.5 ? 2 : 1, confetti: true, ph: Math.random() * 6 });
  }
}
function popup(x, y, text, color) {
  popups.push({ x, y, text, color, life: 1.1 });
  if (popups.length > 24) popups.shift();
}
function announce(text, sub, color, dur) {
  banner = { text, sub, color, dur, t: 0 };
}
function updateFx(dt) {
  for (const p of parts) {
    p.life -= dt;
    p.x += p.vx * dt; p.y += p.vy * dt;
    if (p.grav) p.vy += p.grav * dt;
    if (p.confetti) { p.ph += dt * 6; p.x += Math.sin(p.ph) * 12 * dt; if (p.y > BH + 4) p.life = 0; }
    else { p.vx *= 1 - dt * 2; p.vy *= 1 - dt * 1.5; }
  }
  for (let i = parts.length - 1; i >= 0; i--) if (parts[i].life <= 0) parts.splice(i, 1);
  if (parts.length > 900) parts.splice(0, parts.length - 900);
  for (const p of popups) { p.life -= dt; p.y -= dt * 14; }
  for (let i = popups.length - 1; i >= 0; i--) if (popups[i].life <= 0) popups.splice(i, 1);
  if (banner) { banner.t += dt; if (banner.t > banner.dur) banner = null; }
  reactFlash = Math.max(0, reactFlash - dt * 2);
}

// ---- rendering --------------------------------------------------------------------------------
const labels = [];       // crisp text drawn after the pixels are scaled up: { text, x, y, size, color, align, alpha }
let reactFlash = 0, reactColor = '#ff4fd8';
const FLOOR_COLS = ['#ff3fd2', '#3ff0ff', '#ffd23f', '#9bff6a', '#c08bff', '#ff7a3f'];

function render(time) {
  layout();
  const beatPos = snd.beat() ?? time * (122 / 60);
  const beatIdx = Math.floor(beatPos);
  const pulse = (1 - (beatPos % 1)) ** 3;
  labels.length = 0;

  g.setTransform(1, 0, 0, 1, 0, 0); e.setTransform(1, 0, 0, 1, 0, 0);
  g.imageSmoothingEnabled = false; e.imageSmoothingEnabled = false;
  g.globalAlpha = 1; g.globalCompositeOperation = 'source-over';
  e.globalAlpha = 1; e.globalCompositeOperation = 'source-over';
  e.clearRect(0, 0, BW, BH);
  g.drawImage(bgLayer, 0, 0);

  drawHudBack(time);
  g.drawImage(mazeBase, MX, MY);
  drawFloor(time, beatIdx, pulse);
  drawPickups(time);
  // neon edges, pulsing on the beat
  const ea = 0.75 + pulse * 0.25;
  const slayMix = slayT > 0 ? Math.min(1, slayT * 2) : 0;
  for (const [layer, a] of [[edgeLayer, 1 - slayMix], [edgeSlay, slayMix]]) {
    if (a <= 0) continue;
    g.globalAlpha = a * ea; g.drawImage(layer, MX, MY);
    e.globalAlpha = a * (0.55 + pulse * 0.45); e.drawImage(layer, MX, MY);
  }
  g.globalAlpha = 1; e.globalAlpha = 1;
  drawActors(time, beatPos);
  drawParts();
  drawLights(time, beatPos);
  drawDiscoBall(time);
  drawBanner(time);
  drawRevealCard();
  drawSummary();
  drawHud(time, pulse);

  // scale up
  const sh = shake > 0.3 ? [(Math.random() * 2 - 1) * shake * S * 0.3, (Math.random() * 2 - 1) * shake * S * 0.3] : [0, 0];
  ctx.setTransform(view.dpr, 0, 0, view.dpr, 0, 0);
  ctx.globalCompositeOperation = 'source-over'; ctx.globalAlpha = 1;
  ctx.imageSmoothingEnabled = false;
  ctx.fillStyle = '#07030d'; ctx.fillRect(0, 0, view.width, view.height);
  ctx.drawImage(pix, sh[0], sh[1], BW * S, BH * S);
  // glow: halve the emissive layer three times (a cheap blur), add it back
  for (const c of [hc, qc, ec]) { c.imageSmoothingEnabled = true; c.globalCompositeOperation = 'copy'; }
  hc.drawImage(emi, 0, 0, half.width, half.height);
  qc.drawImage(half, 0, 0, quarter.width, quarter.height);
  ec.drawImage(quarter, 0, 0, eighth.width, eighth.height);
  ctx.imageSmoothingEnabled = true;
  ctx.globalCompositeOperation = 'lighter';
  ctx.globalAlpha = 0.35; ctx.drawImage(half, sh[0], sh[1], BW * S, BH * S);
  ctx.globalAlpha = 0.7; ctx.drawImage(quarter, sh[0], sh[1], BW * S, BH * S);
  ctx.globalAlpha = 0.9; ctx.drawImage(eighth, sh[0], sh[1], BW * S, BH * S);
  ctx.globalCompositeOperation = 'source-over'; ctx.globalAlpha = 1;
  drawLabels(sh);
}

function drawLabels(sh) {
  ctx.textBaseline = 'middle';
  for (const l of labels) {
    const size = Math.max(9, l.size * S);
    ctx.font = `${l.weight ?? 800} ${size}px "Trebuchet MS", system-ui, -apple-system, Segoe UI, sans-serif`;
    let txt = l.text;
    if (l.maxW) {
      const mw = l.maxW * S;
      while (txt.length > 1 && ctx.measureText(txt).width > mw) txt = txt.slice(0, -1);
      if (txt !== l.text) txt = txt.slice(0, -1) + '…';
    }
    ctx.textAlign = l.align ?? 'left';
    ctx.globalAlpha = l.alpha ?? 1;
    const x = l.x * S + sh[0], y = l.y * S + sh[1];
    ctx.lineJoin = 'round';
    ctx.lineWidth = Math.max(2, size * 0.22);
    ctx.strokeStyle = '#12051c';
    ctx.strokeText(txt, x, y);
    ctx.fillStyle = l.color ?? '#fff';
    ctx.fillText(txt, x, y);
  }
  ctx.globalAlpha = 1;
}

function drawFloor(time, beatIdx, pulse) {
  // the dance floor lights up in patterns that change every beat
  const pattern = Math.floor(beatIdx / 8) % 3;
  for (let y = DANCE.y0; y <= DANCE.y1; y++) {
    for (let x = DANCE.x0; x <= DANCE.x1; x++) {
      if (grid[y * MW + x] === WALL) continue;
      let k;
      if (pattern === 0) k = (x + y + beatIdx) % FLOOR_COLS.length;
      else if (pattern === 1) k = (Math.abs(x - 13) + Math.abs(y - 10) - beatIdx + 60) % FLOOR_COLS.length;
      else k = ((x * 7 + y * 13 + beatIdx * 5) >> 1) % FLOOR_COLS.length;
      const lit = ((x + y + beatIdx) % 2 === 0);
      const a = (lit ? 0.32 : 0.12) + pulse * 0.12 + reactFlash * 0.3;
      const col = reactFlash > 0.4 ? reactColor : FLOOR_COLS[k];
      const px = MX + x * TILE + 1, py = MY + y * TILE + 1;
      g.globalAlpha = a; g.fillStyle = col; g.fillRect(px, py, TILE - 2, TILE - 2);
      e.globalAlpha = a * 0.5; e.fillStyle = col; e.fillRect(px, py, TILE - 2, TILE - 2);
    }
  }
  g.globalAlpha = 1; e.globalAlpha = 1;
  // speaker stacks on the dance floor posts, and the DJ booth
  for (const [x, y] of [[11, 9], [15, 9], [11, 11], [15, 11]]) {
    const px = MX + x * TILE, py = MY + y * TILE;
    g.fillStyle = '#0c0616'; g.fillRect(px + 1, py + 1, 10, 10);
    const r = 3 + (pulse > 0.6 ? 1 : 0);
    g.fillStyle = '#2a2140'; g.fillRect(px + 6 - r, py + 6 - r, r * 2, r * 2);
    g.fillStyle = '#ff3fd2'; g.fillRect(px + 5, py + 5, 2, 2);
    e.fillStyle = '#ff3fd2'; e.fillRect(px + 5, py + 5, 2, 2);
  }
  {
    const px = MX + 13 * TILE, py = MY + 10 * TILE;
    g.fillStyle = '#0c0616'; g.fillRect(px, py + 1, 12, 10);
    g.fillStyle = '#3a2d55'; g.fillRect(px + 1, py + 3, 4, 4); g.fillRect(px + 7, py + 3, 4, 4);
    const spin = Math.floor(time * 8) % 2;
    g.fillStyle = '#59f3ff'; g.fillRect(px + 2 + spin, py + 4, 1, 1); g.fillRect(px + 8 + (1 - spin), py + 4, 1, 1);
    g.fillStyle = '#ffd23f'; g.fillRect(px + 4, py + 8, 4, 1);
    e.fillStyle = '#59f3ff'; e.fillRect(px + 1, py + 3, 10, 1);
  }
  // runway bulbs chase towards the dance floor
  for (let y = RUNWAY.y0 * TILE; y < (RUNWAY.y1 + 1) * TILE; y += 4) {
    const on = (Math.floor(y / 4) + Math.floor(time * 10)) % 3 === 0;
    const col = on ? '#fff2a8' : '#6a5030';
    for (const x of [RUNWAY.x * TILE - 2, RUNWAY.x * TILE + TILE + 1]) {
      g.fillStyle = col; g.fillRect(MX + x, MY + y + 1, 1, 1);
      if (on) { e.fillStyle = '#ffd23f'; e.fillRect(MX + x, MY + y + 1, 1, 1); }
    }
  }
  // the velvet rope (unhooked while someone steps through)
  const busyDoor = zombies.some(z => z.state === 'exiting' && Math.abs(pos(z).y - DOOR_TILE[1]) < 0.9 && Math.abs(pos(z).x - DOOR_TILE[0]) < 0.9);
  const dx = MX + DOOR_TILE[0] * TILE, dy = MY + DOOR_TILE[1] * TILE;
  g.fillStyle = '#ffd23f'; g.fillRect(dx, dy + 2, 2, 9); g.fillRect(dx + 10, dy + 2, 2, 9);
  g.fillStyle = '#fff2a8'; g.fillRect(dx, dy + 1, 2, 1); g.fillRect(dx + 10, dy + 1, 2, 1);
  if (!busyDoor) {
    g.fillStyle = '#d0103c'; g.fillRect(dx + 2, dy + 4, 8, 1); g.fillRect(dx + 4, dy + 5, 4, 1);
    e.fillStyle = '#ff2a5a'; e.fillRect(dx + 2, dy + 4, 8, 2);
  } else {
    g.fillStyle = '#d0103c'; g.fillRect(dx + 1, dy + 4, 1, 4);
  }
  // the side doors
  for (const x of [0, MW - 1]) {
    const px = MX + x * TILE, py = MY + 10 * TILE;
    g.fillStyle = '#05020a'; g.fillRect(px, py, TILE, TILE);
    g.fillStyle = 'rgba(89,243,255,0.25)'; g.fillRect(px + (x ? 0 : TILE - 2), py, 2, TILE);
  }
}

function drawPickups(time) {
  // glitter: each sequin twinkles through the rainbow
  for (let i = 0; i < sequin.length; i++) {
    if (!sequin[i]) continue;
    const x = i % MW, y = (i / MW) | 0;
    const px = MX + x * TILE + 5, py = MY + y * TILE + 5;
    const h = (x * 37 + y * 61 + Math.floor(time * 6)) % FLOOR_COLS.length;
    const col = FLOOR_COLS[h];
    const tw = (x * 13 + y * 7 + Math.floor(time * 5)) % 23 === 0;
    g.fillStyle = col; g.fillRect(px, py, 2, 2);
    e.fillStyle = col; e.fillRect(px, py, 2, 2);
    if (tw) {
      g.fillStyle = '#ffffff';
      g.fillRect(px - 1, py, 4, 2); g.fillRect(px, py - 1, 2, 4);
      e.fillStyle = '#ffffff'; e.fillRect(px - 1, py - 1, 4, 4);
    }
  }
  for (const d of drinks) {
    if (!d.alive) continue;
    const bob = Math.round(Math.sin(time * 4 + d.kind) * 1.5);
    const cx = tx(d.x), cy = ty(d.y) + bob;
    const glowR = 5 + Math.sin(time * 6) * 1.5;
    e.globalAlpha = 0.7; e.fillStyle = art.DRINKS[d.kind].liquid;
    e.fillRect(cx - glowR, cy - glowR, glowR * 2, glowR * 2);
    e.globalAlpha = 1;
    art.cocktail(g, cx, cy, d.kind, time);
  }
  if (bubbly) {
    const blink = bubbly.life < 2 && Math.floor(time * 8) % 2 === 0;
    if (!blink) {
      const cx = tx(bubbly.x), cy = ty(bubbly.y) + 1;
      e.globalAlpha = 0.6; e.fillStyle = '#ffd23f'; e.fillRect(cx - 5, cy - 9, 10, 14); e.globalAlpha = 1;
      art.bubbly(g, cx, cy, time);
    }
  }
}

// Sprites get a dark 1-px outline so they read on the busy, lit floor.
const sprC = mk(), outC = mk();
sprC.width = outC.width = 44; sprC.height = outC.height = 52;
const sg = sprC.getContext('2d'), og = outC.getContext('2d');
function outlined(x, y, draw) {
  sg.setTransform(1, 0, 0, 1, 0, 0);
  sg.clearRect(0, 0, 44, 52);
  draw(sg, 22, 42);
  og.globalCompositeOperation = 'source-over';
  og.clearRect(0, 0, 44, 52);
  for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) og.drawImage(sprC, dx, dy);
  og.globalCompositeOperation = 'source-in';
  og.fillStyle = '#0b0414';
  og.fillRect(0, 0, 44, 52);
  og.globalCompositeOperation = 'source-over';
  const ox = Math.round(x) - 22, oy = Math.round(y) - 42;
  g.drawImage(outC, ox, oy);
  g.drawImage(sprC, ox, oy);
}

function walkStep(a) {
  if (!a.moving) return -1;
  return Math.floor(a.anim * 3.2) % 4;
}

function drawActors(time, beatPos) {
  const list = [];
  if (queen && !(phase === 'reveal' && !reveal?.landed)) list.push(queen);
  for (const z of zombies) if (z.state !== 'slain') list.push(z);
  const party = phase === 'party';
  list.sort((a, b) => pos(a).y - pos(b).y);
  g.save();
  g.beginPath(); g.rect(MX, 0, MAZE_W, MY + MAZE_H + 6); g.clip();
  // the strut leaves after-images
  if (queen) {
    for (const tr of queen.trail) {
      g.globalAlpha = tr.life / 0.35 * 0.45;
      art.queen(g, tx(tr.x), ty(tr.y) + 4, { face: tr.face, step: 1, dress: '#ff9af0', wig: '#ffd6f6', skin: '#ffd6f6', t: time });
    }
    g.globalAlpha = 1;
  }
  for (const a of list) {
    const p = pos(a);
    for (const wx of [p.x, p.x - MW, p.x + MW]) {
      if (wx < -1 || wx > MW) continue;
      drawActor(a, tx(wx), ty(p.y) + 4, time, beatPos, party);
    }
  }
  g.restore();
}

function drawActor(a, x, y, time, beatPos, party) {
  const danceStep = party ? Math.floor(beatPos * 2) % 4 : null;
  if (a.kind === 'queen') {
    if (a.invuln > 0 && Math.floor(time * 12) % 2 === 0 && phase === 'play') return;
    const dropped = phase === 'snatch' && a === queen;
    if (slayT > 0 && phase === 'play') {
      // a slay aura
      const r = 7 + Math.sin(time * 10) * 1.5;
      e.globalAlpha = 0.5; e.fillStyle = '#ff6ad5'; e.fillRect(x - r, y - 14 - r, r * 2, r * 2); e.globalAlpha = 1;
    }
    if (dropped) {
      // the death drop: flat on her back, legs in the air
      outlined(x, y, (c, ox, oy) => {
        c.save();
        c.translate(ox, oy - 2);
        c.rotate(-Math.PI / 2);
        art.queen(c, 0, 0, { face: 'R', step: -1, dress: persona.dress, wig: '#3a2a4a', skin: persona.skin, t: time, wave: -1 });
        c.restore();
      });
    } else {
      const face = party ? ['D', 'R', 'D', 'L'][danceStep] : (a.moving ? a.face : (phase === 'reveal' ? 'D' : a.face));
      outlined(x, y, (c, ox, oy) => art.queen(c, ox, oy, { face, step: party ? danceStep : walkStep(a), dress: persona.dress, wig: persona.wig, skin: persona.skin, t: time }));
    }
    if (a.human && !demo) labels.push({ text: a.name, x, y: y - 34, size: 6.5, color: '#ffd23f', align: 'center', maxW: 70 });
    if (a.human && a.auto && phase === 'play' && !demo) {
      const zz = Math.floor(time * 2) % 3;
      art.text(g, 'Z'.repeat(zz + 1), x + 7, y - 40 - zz * 2, { color: '#b0a8ff' });
    }
    else if (demo) labels.push({ text: 'DEMO QUEEN', x, y: y - 34, size: 5, color: '#ff9af0', align: 'center', alpha: 0.85 });
    return;
  }
  if (a.state === 'pen' && phase === 'play' && Math.floor(time * 3 + a.seed) % 2 === 0) y -= 1;
  const flash = a.scared && slayT < 2 && Math.floor(time * 8) % 2 === 0;
  const face = party ? ['D', 'L', 'D', 'R'][(danceStep + a.seed) % 4] : (a.state === 'pen' ? 'D' : a.face);
  outlined(x, y, (c, ox, oy) => art.zombie(c, ox, oy, { face, step: party ? danceStep : walkStep(a), shirt: a.color, t: time, scared: a.scared, flash, wig: a.wig, seed: a.seed }));
  if (a.dashT > 0) { g.fillStyle = 'rgba(200,190,220,0.5)'; g.fillRect(x - 6 * (a.dir[0] || 0) - 1, y - 6, 2, 2); }
  if (a.human) {
    // name tags once they're out of the queue (in the crowded queue, shirts in player colours do the job)
    if (a.state !== 'pen' || demo) labels.push({ text: a.name, x, y: y - 23, size: 5.2, color: a.scared ? '#d8c8ff' : a.color, align: 'center', maxW: 60 });
    if (a.auto && phase === 'play' && a.state === 'free') {
      const zz = Math.floor(time * 2) % 3;
      art.text(g, 'Z'.repeat(zz + 1), x + 5, y - 30 - zz * 2, { color: '#b0a8ff' });
    }
  }
}

function drawParts() {
  for (const p of parts) {
    const a = Math.min(1, p.life / Math.max(0.01, p.max) * 2);
    g.globalAlpha = a;
    g.fillStyle = p.color;
    const x = Math.round(p.x), y = Math.round(p.y);
    if (p.star) { g.fillRect(x - 1, y, 3, 1); g.fillRect(x, y - 1, 1, 3); }
    else if (p.confetti) g.fillRect(x, y, Math.sin(p.ph) > 0 ? 2 : 1, p.size);
    else g.fillRect(x, y, p.size, p.size);
    if (p.glow) { e.globalAlpha = a; e.fillStyle = p.color; e.fillRect(x - 1, y - 1, p.size + 2, p.size + 2); }
  }
  g.globalAlpha = 1; e.globalAlpha = 1;
  for (const p of popups) {
    const a = Math.min(1, p.life * 2);
    if (/^[\x20-\x7e]*$/.test(p.text)) art.text(g, p.text, p.x, p.y, { color: p.color, align: 'center', alpha: a });
    else labels.push({ text: p.text, x: p.x, y: p.y + 3, size: 6, color: p.color, align: 'center', alpha: a });
  }
  // the snatched wig flying through the air
  if (flyingWig) {
    const f = flyingWig, z = f.z, zp = pos(z);
    const x1 = tx(zp.x), y1 = ty(zp.y) - 18;
    const k = f.t;
    const x = f.x0 + (x1 - f.x0) * k, y = f.y0 + (y1 - f.y0) * k - Math.sin(k * Math.PI) * 26;
    art.wigIcon(g, Math.round(x - 3), Math.round(y - 3), f.color, false);
  }
}

function drawLights(time, beatPos) {
  // disco-ball light spots drifting over the floor
  g.globalCompositeOperation = 'lighter';
  for (let i = 0; i < 7; i++) {
    const sx = MX + MAZE_W * (0.5 + 0.45 * Math.sin(time * (0.21 + i * 0.037) + i * 2.1));
    const sy = MY + MAZE_H * (0.5 + 0.45 * Math.sin(time * (0.17 + i * 0.029) + i * 1.3));
    const col = FLOOR_COLS[i % FLOOR_COLS.length];
    g.globalAlpha = 0.16; g.fillStyle = col;
    g.fillRect(sx - 4, sy - 2, 8, 4); g.fillRect(sx - 2, sy - 4, 4, 8);
    e.globalAlpha = 0.35; e.fillStyle = col; e.fillRect(sx - 3, sy - 3, 6, 6);
  }
  // two lasers sweep from the ball
  g.save(); e.save();
  for (const c of [g, e]) { c.beginPath(); c.rect(MX, 0, MAZE_W, MY + MAZE_H); c.clip(); }
  const bx = tx(13), byy = Math.max(4, MY - 2);
  for (let i = 0; i < 2; i++) {
    const ang = Math.PI / 2 + Math.sin(time * 0.6 + i * 2.4) * 1.05;
    const len = MAZE_H * 1.3;
    const ex = bx + Math.cos(ang) * len, ey = byy + Math.sin(ang) * len;
    const col = i ? '#59f3ff' : '#ff3fd2';
    g.globalAlpha = 0.18; g.strokeStyle = col; g.lineWidth = 1;
    g.beginPath(); g.moveTo(bx, byy); g.lineTo(ex, ey); g.stroke();
    e.globalAlpha = 0.5; e.strokeStyle = col; e.lineWidth = 1.5;
    e.beginPath(); e.moveTo(bx, byy); e.lineTo(ex, ey); e.stroke();
  }
  g.restore(); e.restore();
  g.globalCompositeOperation = 'source-over'; g.globalAlpha = 1; e.globalAlpha = 1;
  // slay mode washes the club pink
  if (slayT > 0 && phase === 'play') {
    g.globalAlpha = 0.07 + (slayT < 2 ? Math.sin(time * 20) * 0.03 : 0);
    g.fillStyle = '#ff3fd2'; g.fillRect(MX, MY, MAZE_W, MAZE_H);
    g.globalAlpha = 1;
  }
}

function drawDiscoBall(time) {
  const x = tx(13), y = Math.max(5, MY - 1), r = 7;
  g.fillStyle = '#8a7aa0'; g.fillRect(x, 0, 1, y - r);
  for (let yy = -r; yy <= r; yy++) {
    const w = Math.round(Math.sqrt(r * r - yy * yy));
    for (let xx = -w; xx <= w; xx++) {
      const facet = (Math.floor((xx + time * 6) / 2) + Math.floor((yy + r) / 2)) % 4;
      const lit = facet === 0 ? '#ffffff' : facet === 1 ? '#b9c3d8' : facet === 2 ? '#6d7891' : '#9aa6bf';
      g.fillStyle = lit; g.fillRect(x + xx, y + yy, 1, 1);
    }
  }
  const tw = Math.floor(time * 7) % 5;
  e.globalAlpha = 0.8; e.fillStyle = '#ffffff'; e.fillRect(x - 3 + tw, y - 3, 2, 2); e.globalAlpha = 1;
}

function drawBanner(time) {
  if (!banner) return;
  const b = banner;
  const cx = MX + MAZE_W / 2, cy = MY + MAZE_H * 0.42;
  const pop = Math.min(1, b.t / 0.18);
  const fade = Math.min(1, (b.dur - b.t) / 0.3);
  const scale = b.text.length > 12 ? 2 : 3;
  const cv = art.textCanvas(b.text, scale, b.color);
  const s = 0.6 + 0.4 * pop + (b.t < 0.3 ? Math.sin(b.t / 0.3 * Math.PI) * 0.15 : 0);
  const w = cv.width * s, h = cv.height * s;
  // stack the headline and the subtitle so the subtitle's outline never bites into the headline
  const H = cv.height, gap = 2, total = b.sub ? H + gap + 9 : H;
  const top = Math.round(cy - total / 2);
  const bandH = Math.max(24, total + 10);
  g.globalAlpha = fade * 0.75;
  g.fillStyle = '#0b0414';
  g.fillRect(MX, Math.round(cy - bandH / 2), MAZE_W, bandH);
  g.fillStyle = b.color; g.fillRect(MX, Math.round(cy - bandH / 2), MAZE_W, 1); g.fillRect(MX, Math.round(cy + bandH / 2) - 1, MAZE_W, 1);
  g.globalAlpha = fade;
  const yTop = top + (H - h) / 2;
  g.drawImage(cv, Math.round(cx - w / 2), Math.round(yTop), Math.round(w), Math.round(h));
  e.globalAlpha = fade * 0.6;
  e.drawImage(cv, Math.round(cx - w / 2), Math.round(yTop), Math.round(w), Math.round(h));
  e.globalAlpha = 1;
  if (b.sub) {
    const subY = top + H + gap + 1;
    if (/^[\x20-\x7e]*$/.test(b.sub)) art.text(g, b.sub, cx, subY, { color: '#ffffff', align: 'center', alpha: fade });
    else labels.push({ text: b.sub, x: cx, y: subY + 3, size: 6, color: '#fff', align: 'center', alpha: fade });
  }
  g.globalAlpha = 1;
}

// ---- HUD (the left column) ---------------------------------------------------------------------
function infoTop() {
  // keep clear of the engine's info box in the lower left
  const r = vn.overlays?.info;
  if (!r) return BH;
  if (r.x / S > HUDW + 8) return BH;
  return Math.floor(r.y / S) - 3;
}

function drawHudBack(time) {
  const x = 4, w = HUDW;
  g.fillStyle = 'rgba(16,6,28,0.82)';
  g.fillRect(x, 4, w, BH - 8);
  g.fillStyle = '#ff3fd2'; g.fillRect(x, 4, w, 1); g.fillRect(x, 4, 1, BH - 8); g.fillRect(x + w - 1, 4, 1, BH - 8);
  e.globalAlpha = 0.5; e.fillStyle = '#ff3fd2'; e.fillRect(x, 4, w, 1); e.globalAlpha = 1;
}

function drawHud(time, pulse) {
  const x0 = 4, w = HUDW, cx = x0 + w / 2;
  // neon sign with a flickering letter
  const flick = Math.floor(time * 13) % 37 === 0 ? 3 : -1;
  const title2 = 'LIVING DRAG';
  const sc = w >= art.textWidth(title2, 2) + 4 ? 2 : 1;
  art.text(g, 'NIGHT OF THE', cx, 9, { color: '#ff7ae6', align: 'center' });
  const big = art.textCanvas(title2, sc, '#59f3ff');
  const bx = Math.round(cx - big.width / 2);
  g.drawImage(big, bx, 19);
  e.globalAlpha = 0.35 + pulse * 0.25; e.drawImage(big, bx, 19); e.drawImage(art.textCanvas('NIGHT OF THE', 1, '#ff7ae6'), Math.round(cx - art.textWidth('NIGHT OF THE') / 2) - 1, 8); e.globalAlpha = 1;
  if (flick >= 0) { g.fillStyle = 'rgba(16,6,28,0.85)'; g.fillRect(bx + flick * 12 * (sc / 2) + 1, 19, 10 * (sc / 2), 16); }
  g.fillStyle = '#ff3fd2'; g.fillRect(x0 + 8, 39, w - 16, 1);

  const bottom = infoTop();
  let y = 46;
  if (demo) {
    art.text(g, 'HOW TO PLAY', cx, y, { color: '#ffd23f', align: 'center' }); y += 12;
    const lines = [['ONE OF YOU IS QUEEN', '#ff9af0'], ['THE REST: ZOMBIES', '#9bff6a'], ['QUEEN: GRAB GLITTER', '#ffffff'], ['COCKTAILS = SLAY!', '#59f3ff'], ['ZOMBIES: GET HER WIG', '#9bff6a'], ['EVERYONE GETS A TURN', '#ffd23f']];
    for (const [l, c] of lines) {
      if (y + 8 > bottom) break;
      art.text(g, l, cx, y, { color: c, align: 'center' }); y += 10;
    }
    y += 4;
    const ps = vn.players;
    if (ps.length && y + 20 < bottom) {
      art.text(g, "TONIGHT'S LINEUP", cx, y, { color: '#ff7ae6', align: 'center' }); y += 11;
      for (const p of ps.slice(0, 10)) {
        if (y + 8 > bottom) break;
        g.fillStyle = p.color; g.fillRect(x0 + 10, y + 1, 5, 5);
        labels.push({ text: p.name, x: x0 + 19, y: y + 3.5, size: 6, color: '#fff', maxW: w - 26 });
        y += 9;
      }
    } else if (y + 10 < bottom) {
      const blink = Math.floor(time * 2) % 2 === 0;
      if (blink) art.text(g, 'JOIN ON YOUR PHONE!', cx, y, { color: '#ffffff', align: 'center' });
    }
    return;
  }
  y = phase === 'party' ? drawWinnerCard(x0, w, y, time) : drawQueenCard(x0, w, y, time);
  // scoreboard
  g.fillStyle = '#ff3fd2'; g.fillRect(x0 + 8, y - 2, w - 16, 1);
  art.text(g, 'SCORES', x0 + 8, y + 2, { color: '#ffd23f' });
  y += 12;
  const list = [...people.values()].filter(p => p.present || p.total > 0).sort((a, b) => b.total - a.total);
  const res = vn.overlays?.result;
  const right = res && res.y / S < bottom ? Math.min(x0 + w - 7, Math.floor(res.x / S) - 4) : x0 + w - 7;
  const rowH = 10;
  const fit = Math.max(1, Math.floor((bottom - y - 2) / rowH));
  const shown = list.length > fit ? list.slice(0, fit - 1) : list;
  for (const p of shown) {
    const isQ = phase === 'party' ? p.total === list[0].total : queen?.pid === p.id && !demo && !(phase === 'reveal' && !reveal?.landed);
    g.fillStyle = p.color; g.fillRect(x0 + 7, y + 1, 2, 6);
    if (isQ) art.crownIcon(g, x0 + 11, y + 1); else art.zombieIcon(g, x0 + 11, y + 1);
    labels.push({ text: p.name, x: x0 + 19, y: y + 4, size: 5.8, color: p.present ? '#ffffff' : '#8a7aa0', maxW: Math.max(20, right - x0 - 45) });
    art.text(g, fmt(p.total), right, y, { color: isQ ? '#ffd23f' : '#ffffff', align: 'right' });
    y += rowH;
  }
  if (shown.length < list.length) { art.text(g, `+${list.length - shown.length} MORE`, cx, y, { color: '#8a7aa0', align: 'center' }); y += 10; }
  if (phase !== 'party') drawLegend(x0, w, y + 6, bottom, time);
}

function drawWinnerCard(x0, w, y, time) {
  const cx = x0 + w / 2;
  art.text(g, "THAT'S A WRAP!", cx, y, { color: '#ff7ae6', align: 'center' });
  y += 12;
  g.fillStyle = '#1e0b33'; g.fillRect(x0 + 6, y, 22, 32);
  art.queen(g, x0 + 17, y + 30, { face: 'D', step: Math.floor(time * 4) % 4, dress: persona.dress, wig: persona.wig, skin: persona.skin, t: time });
  labels.push({ text: queen?.name || 'Nobody', x: x0 + 33, y: y + 8, size: 7.5, color: '#ffd23f', maxW: w - 38 });
  labels.push({ text: 'Queen of the Night', x: x0 + 33, y: y + 19, size: 5.2, color: '#ff9af0', maxW: w - 38, weight: 700 });
  y += 40;
  return y;
}

function drawQueenCard(x0, w, y, time) {
  const cx = x0 + w / 2;
  // round + queen card
  art.text(g, `ROUND ${round}`, x0 + 8, y, { color: '#ffd23f' });
  const hidden = phase === 'reveal' && !reveal?.landed;
  if (queen) {
    const left = Math.max(0, Math.ceil(roundLen - roundT));
    if (phase === 'play') art.text(g, `${Math.floor(left / 60)}:${String(left % 60).padStart(2, '0')}`, x0 + w - 8, y, { color: left <= 5 ? '#ff5a4f' : '#ffffff', align: 'right' });
    y += 11;
    // portrait
    g.fillStyle = '#1e0b33'; g.fillRect(x0 + 6, y, 22, 32);
    g.fillStyle = persona.wig; g.fillRect(x0 + 6, y, 22, 1);
    if (hidden) {
      art.text(g, '?', x0 + 17, y + 10, { scale: 2, color: '#ff9af0', align: 'center' });
      labels.push({ text: 'Who will it be?', x: x0 + 33, y: y + 5, size: 6.5, color: '#ffd23f', maxW: w - 38 });
    } else {
      art.queen(g, x0 + 17, y + 30, { face: 'D', step: -1, dress: persona.dress, wig: persona.wig, skin: persona.skin, t: time });
      labels.push({ text: queen.name || 'Queen', x: x0 + 33, y: y + 5, size: 7.5, color: '#ffd23f', maxW: w - 38 });
      labels.push({ text: titleCase(persona.title), x: x0 + 33, y: y + 14, size: 4.8, color: '#ff9af0', maxW: w - 38, weight: 700 });
    }
    for (let k = 0; k < WIGS; k++) art.wigIcon(g, x0 + 33 + k * 10, y + 21, persona.wig, k >= wigs);
    y += 36;
    // round timer, or the slay meter
    const frac = phase === 'play' ? clamp(1 - roundT / roundLen, 0, 1) : phase === 'reveal' ? 1 : 0;
    g.fillStyle = '#2a1840'; g.fillRect(x0 + 6, y, w - 12, 3);
    g.fillStyle = slayT > 0 ? '#ff3fd2' : '#59f3ff';
    const fw = Math.round((w - 12) * (slayT > 0 ? slayT / SLAY_TIME : frac));
    g.fillRect(x0 + 6, y, fw, 3);
    e.fillStyle = g.fillStyle; e.fillRect(x0 + 6, y, fw, 3);
    y += 6;
    if (slayT > 0 && phase === 'play') art.text(g, 'SLAY MODE!', cx, y, { color: '#ff6ad5', align: 'center' });
    else art.text(g, `GLITTER LEFT ${sequinLeft}`, cx, y, { color: '#9af6ff', align: 'center' });
    y += 12;
  }
  return y;
}

// What scores what, tucked at the bottom of the column when there is room.
function drawLegend(x0, w, top, bottom, time) {
  const rows = [
    ['GLITTER', `${PTS.sequin}`, (x, y) => { g.fillStyle = FLOOR_COLS[Math.floor(time * 4) % 6]; g.fillRect(x + 2, y + 2, 2, 2); }],
    ['COCKTAIL', `${PTS.cocktail}`, (x, y) => art.cocktail(g, x + 3, y + 5, 0, time)],
    ['SLAY A ZOMBIE', `${PTS.slay}+`, (x, y) => art.zombieIcon(g, x, y + 1)],
    ['BOTTLE SERVICE', `${PTS.bubbly}`, (x, y) => art.bubbly(g, x + 3, y + 5, time)],
    ['SNATCH A WIG', `${PTS.snatch}`, (x, y) => art.wigIcon(g, x - 1, y, persona.wig, false)],
    ['PER WIG KEPT', `${PTS.wig}`, (x, y) => art.crownIcon(g, x, y + 1)],
  ];
  const h = 12 + rows.length * 11;
  const y0 = top + 4;
  if (y0 + h > bottom) return;
  g.fillStyle = '#ff3fd2'; g.fillRect(x0 + 8, y0 - 3, w - 16, 1);
  art.text(g, 'POINTS', x0 + 8, y0 + 1, { color: '#ffd23f' });
  rows.forEach(([label, pts, icon], i) => {
    const y = y0 + 13 + i * 11;
    icon(x0 + 9, y);
    art.text(g, label, x0 + 20, y + 1, { color: '#d8c8ff' });
    art.text(g, pts, x0 + w - 7, y + 1, { color: '#ffd23f', align: 'right' });
  });
}

// ---- reveal card --------------------------------------------------------------------------------
function drawRevealCard() {
  if (phase !== 'reveal' || !reveal) return;
  const r = reveal;
  const cx = MX + MAZE_W / 2, cy = MY + MAZE_H * 0.42;
  g.globalAlpha = 0.86; g.fillStyle = '#0b0414'; g.fillRect(MX + 30, cy - 34, MAZE_W - 60, 70); g.globalAlpha = 1;
  g.fillStyle = '#ffd23f'; g.fillRect(MX + 30, cy - 34, MAZE_W - 60, 1); g.fillRect(MX + 30, cy + 35, MAZE_W - 60, 1);
  e.fillStyle = '#ffd23f'; e.fillRect(MX + 30, cy - 34, MAZE_W - 60, 1); e.fillRect(MX + 30, cy + 35, MAZE_W - 60, 1);
  art.text(g, `ROUND ${round}`, cx, cy - 28, { color: '#ff7ae6', align: 'center' });
  if (!r.landed) {
    art.text(g, "WHO'S THE QUEEN?", cx, cy - 16, { scale: 2, color: '#ffffff', align: 'center' });
    const k = Math.max(0, r.shown);
    const name = r.names[(r.start + k) % r.names.length];
    labels.push({ text: name, x: cx, y: cy + 12, size: 13, color: '#59f3ff', align: 'center', maxW: MAZE_W - 80 });
    // a spotlight sweeping the card
    const sx = cx + Math.sin(phaseT * 9) * 90;
    g.globalCompositeOperation = 'lighter'; g.globalAlpha = 0.18; g.fillStyle = '#fff2a8';
    g.beginPath(); g.moveTo(cx, cy - 60); g.lineTo(sx - 18, cy + 30); g.lineTo(sx + 18, cy + 30); g.fill();
    g.globalCompositeOperation = 'source-over'; g.globalAlpha = 1;
  } else {
    const t = phaseT - r.times[r.times.length - 1];
    art.text(g, 'THE CROWN GOES TO', cx, cy - 16, { color: '#ffd23f', align: 'center' });
    labels.push({ text: r.chosen.name, x: cx, y: cy + 1, size: 13 + Math.max(0, 0.3 - t) * 10, color: '#ffd23f', align: 'center', maxW: MAZE_W - 130 });
    for (const [qx, face] of [[MX + 50, 'R'], [MX + MAZE_W - 50, 'L']]) {
      art.queen(g, qx, cy + 26, { face: t % 1 < 0.5 ? 'D' : face, step: -1, dress: persona.dress, wig: persona.wig, skin: persona.skin, t: phaseT });
    }
    labels.push({ text: `as ${titleCase(persona.title)}`, x: cx, y: cy + 17, size: 6.5, color: '#ff9af0', align: 'center', maxW: MAZE_W - 70, weight: 700 });
    if (t > 0.7) art.text(g, 'ZOMBIES: GET HER WIG!', cx, cy + 25, { color: '#9bff6a', align: 'center' });
  }
}
const titleCase = s => s.toLowerCase().replace(/(^|[\s.])([a-z])/g, (m, a, b) => a + b.toUpperCase()).replace(/\bMcfierce\b/i, 'McFierce');

// ---- round summary card ---------------------------------------------------------------------------
function drawSummary() {
  if (phase !== 'roundEnd' || !summary || phaseT < 1.2) return;
  const cx = MX + MAZE_W / 2, cy = MY + MAZE_H * 0.7;
  const a = Math.min(1, (phaseT - 1.2) / 0.3);
  g.globalAlpha = 0.85 * a; g.fillStyle = '#0b0414'; g.fillRect(MX + 40, cy - 16, MAZE_W - 80, 36); g.globalAlpha = a;
  labels.push({ text: `${summary.name || 'The queen'} scored ${fmt(summary.score)} this round`, x: cx, y: cy - 6, size: 6.5, color: '#ffd23f', align: 'center', alpha: a, maxW: MAZE_W - 90 });
  const sn = summary.snatchers;
  const line = sn.length ? `Wigs snatched by ${[...new Set(sn)].join(', ')}` : 'Not a single wig snatched!';
  labels.push({ text: line, x: cx, y: cy + 8, size: 5.5, color: '#9bff6a', align: 'center', alpha: a, maxW: MAZE_W - 90 });
  g.globalAlpha = 1;
}

// ---- reactions ----------------------------------------------------------------------------------
const REACT_COLORS = { '🔥': '#ff7a3f', '😂': '#ffd23f', '🤯': '#c08bff', '❤️': '#ff3f6a', '👏': '#59f3ff', '😱': '#9bff6a', '🎉': '#ff4fd8', '💀': '#ffffff', '😍': '#ff6ad5', '👍': '#59f3ff', '👎': '#8a7aa0' };
vn.onReact(emoji => {
  reactColor = REACT_COLORS[emoji] ?? '#ff4fd8';
  reactFlash = 1;
  const x = MX + 20 + Math.random() * (MAZE_W - 40);
  for (let i = 0; i < 18; i++) parts.push({ x: x + Math.random() * 30 - 15, y: -4 - Math.random() * 20, vx: Math.random() * 20 - 10, vy: 30 + Math.random() * 30, life: 5, max: 5, color: i % 2 ? reactColor : '#ffffff', size: 1 + (i % 2), confetti: true, ph: Math.random() * 6 });
  sfx.react();
});

// ---- phones -------------------------------------------------------------------------------------
function tell(id, text) { vn.toPhone(id, { text: String(text).slice(0, 80) }); }
// in-game news for a phone: quiet during the lobby demo
function note(id, text, buzz = 0) {
  if (demo) return;
  tell(id, text);
  if (buzz) vn.vibrate(id, buzz);
}

// ---- SDK wiring ---------------------------------------------------------------------------------
vn.onJoin(p => {
  const ps = person(p);
  lastIn.set(p.id, nowS());
  if (ended) { tell(p.id, "💃 That's a wrap! Catch the next game."); return; }
  if (queen?.pid === p.id || zombies.some(z => z.pid === p.id)) return;
  // drop straight in as a zombie (in the lobby too, to warm up)
  const z = makeZombie(ps);
  zombies.push(z);
  penZombie(z, zombies.length - 1, demo ? 0.4 : (phase === 'play' ? 0.8 : 99));
  if (!demo && phase !== 'reveal') z.releaseT = 0.8;
  fillAI();
  if (started) {
    tell(p.id, `🧟 You're a zombie! Hunt ${(queen?.name || 'the queen').slice(0, 14)} & snatch her wig`);
    popup(tx(13), ty(4) - 14, `${ps.name.toUpperCase().slice(0, 12)} JOINS!`, ps.color);
    vn.vibrate(p.id, 60);
  } else {
    tell(p.id, '🧟 Warm up your shamble! The game starts soon.');
  }
});

vn.onLeave(p => {
  const ps = people.get(p.id);
  if (ps) ps.present = false;
  if (ended) return;
  if (queen?.pid === p.id) {
    if (!demo && (phase === 'play' || phase === 'snatch' || phase === 'reveal')) endRound('left');
    return;
  }
  const z = zombies.find(a => a.pid === p.id);
  if (z) {
    if (z.state === 'free') burst(tx(pos(z).x), ty(pos(z).y) - 6, 14, ['#86c95a', '#ffffff']);
    zombies.splice(zombies.indexOf(z), 1);
    fillAI();
  }
});

vn.onStart(({ players }) => {
  started = true;
  snd.enable();
  for (const p of players ?? vn.players) person(p);
  parts.length = 0; popups.length = 0; banner = null;
  if (!presentPeople().length) {
    ended = true;
    vn.end({ message: 'Nobody hit the dance floor tonight.' });
    return;
  }
  startRound();
});

vn.onEnd(() => {
  snd.disable();
  if (!ended) { ended = true; phase = 'party'; slayT = 0; for (const z of zombies) z.scared = false; }
});

startDemo();

let clock = 0;
vn.loop(dt => {
  dt = Math.max(0, dt);      // the first frame can arrive a hair "before" the loop started
  clock += dt;
  update(dt);
  render(clock);
});

// A peek for test scripts; the game never reads it.
window.__dragMaze = {
  get phase() { return phase; }, get demo() { return demo; }, get round() { return round; },
  get wigs() { return wigs; }, get slayT() { return slayT; }, get sequinLeft() { return sequinLeft; },
  get queen() { return queen && { ...pos(queen), human: queen.human, name: queen.name, auto: queen.auto }; },
  get zombies() { return zombies.map(z => ({ ...pos(z), state: z.state, human: z.human, name: z.name, scared: z.scared, auto: z.auto })); },
  get scores() { return [...people.values()].map(p => ({ name: p.name, total: p.total, turns: p.turns })); },
  get overlays() { return vn.overlays; },
  endRoundNow: () => { if (phase === 'play') roundT = roundLen; },
  drinkNow: () => { const d = drinks.find(x => x.alive); if (d && queen) { d.alive = false; drink(d); } },
};

vn.ready();
