// Neon Trails: a grid light-trail arena for vibenight.
// Every rider leaves a solid glowing trail. Hit a trail or the wall and you're out.
// Last one glowing takes the round; first to 2 round wins (best of 3) takes the match.
// Join mid-round and you drop in at the safest open spot, after a short ghostly warm-up.
import vn from '/sdk/vibenight.js';

const c = vn.canvas({ background: '#04050b' });
const ctx = c.ctx;
const rnd = vn.rng();

// ---- tuning -------------------------------------------------------------------
const DX = [1, 0, -1, 0];              // directions: 0 right, 1 down, 2 left, 3 up
const DY = [0, 1, 0, -1];
const RIGHT = 0, DOWN = 1, LEFT = 2, UP = 3;
const COUNTDOWN = 3;                   // seconds of 3-2-1 before each round
const DEMO_COUNTDOWN = 1.2;
const DEMO_ROUND = 14;                 // demo rounds fast-forward after this long
const ROUND_END = 2.8;                 // pause on the round result
const WINS_NEEDED = 2;
const MAX_ROUNDS = 3;
const PARTY_POINTS = [100, 80, 65, 55, 45, 40, 35, 30];   // by place, bots counted
const BASE_SPEED = 8;                  // cells per second when a round starts…
const MAX_SPEED = 15;                  // …climbing to this
const ACCEL = 0.15;                    // cells per second gained each second
const FF_RATE = 3;                     // once only bots are left, play at 3×…
const FF_MAX = 5;                      // …for at most 5 s, then the longest trail takes it
const DISSOLVE_DELAY = 0.3;
const DISSOLVE = 0.9;                  // a crashed trail shatters over this long
const DROP_IN = 2;                     // a mid-round joiner warms up as a ghost this long, then rides
const MAX_PARTICLES = 1400;
const FONT = '"Avenir Next", "Segoe UI", system-ui, sans-serif';

const BOT_NAMES = ['Volt', 'Flux', 'Ion', 'Pulse', 'Quark', 'Nova', 'Zed', 'Rex'];
const BOT_COLORS = ['#00d2d3', '#ff6bcb', '#ffd23f', '#4ce08a', '#c77dff', '#ff9f43', '#a3e635', '#4dabff'];
const SOLO_BOT = { limit: 45, noise: 14, straight: 4, lapse: 0.035 };   // beatable
const DEMO_BOT = { limit: 110, noise: 9, straight: 3, lapse: 0.01 };     // tidy, for the attract demo

// ---- colours ----------------------------------------------------------------------
const NAMED = {
  '#ff5d5d': 'red', '#4dabff': 'blue', '#ffd23f': 'yellow', '#4ce08a': 'green', '#c77dff': 'purple', '#ff9f43': 'orange',
  '#00d2d3': 'cyan', '#ff6bcb': 'pink', '#a3e635': 'lime', '#f8fafc': 'white', '#fb7185': 'rose', '#38bdf8': 'sky',
};
const HEX_RE = /^#([0-9a-f]{3}|[0-9a-f]{6})$/i;

function rgbOf(hex) {
  let h = hex.slice(1);
  if (h.length === 3) h = h.split('').map(ch => ch + ch).join('');
  const n = parseInt(h, 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}

function colorName(hex) {
  const k = hex.toLowerCase();
  if (NAMED[k]) return NAMED[k];
  const [r, g, b] = rgbOf(k);
  const max = Math.max(r, g, b), min = Math.min(r, g, b);
  if (max - min < 30) return max > 180 ? 'white' : 'grey';
  let h;
  if (max === r) h = ((g - b) / (max - min) + 6) % 6;
  else if (max === g) h = (b - r) / (max - min) + 2;
  else h = (r - g) / (max - min) + 4;
  h *= 60;
  const bands = [[15, 'red'], [40, 'orange'], [65, 'yellow'], [95, 'lime'], [160, 'green'], [200, 'cyan'], [255, 'blue'], [295, 'purple'], [340, 'pink'], [360, 'red']];
  return bands.find(([lim]) => h <= lim)[1];
}

const mix = (hex, to, t) => {
  const a = rgbOf(hex), b = rgbOf(to);
  return `rgb(${a.map((v, i) => Math.round(v + (b[i] - v) * t)).join(',')})`;
};
const rgba = (hex, a) => `rgba(${rgbOf(hex).join(',')},${a})`;

const sprites = new Map();
function glowSprite(color) {
  if (sprites.has(color)) return sprites.get(color);
  const s = document.createElement('canvas');
  s.width = s.height = 64;
  const g = s.getContext('2d');
  const grad = g.createRadialGradient(32, 32, 0, 32, 32, 32);
  grad.addColorStop(0, 'rgba(255,255,255,0.95)');
  grad.addColorStop(0.14, rgba(color, 0.9));
  grad.addColorStop(0.42, rgba(color, 0.25));
  grad.addColorStop(1, rgba(color, 0));
  g.fillStyle = grad;
  g.fillRect(0, 0, 64, 64);
  sprites.set(color, s);
  return s;
}

const ordinal = n => `${n}${n % 100 >= 11 && n % 100 <= 13 ? 'th' : ['th', 'st', 'nd', 'rd'][n % 10] ?? 'th'}`;
const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));
const ease = t => 1 - (1 - t) ** 3;

// ---- state --------------------------------------------------------------------------
let mode = 'attract';          // 'attract' (lobby demo) | 'match'
let stage = 'countdown';       // 'countdown' | 'run' | 'roundEnd' | 'over'
let stageT = 0;
let riders = [];               // everyone in the current match (or demo)
const pendingJoins = new Map(); // players who arrived between rounds: they ride from the next one
let cols = 50, rows = 28;
let grid = new Int16Array(0);  // 0 free · -1 wall · k+1 = rider k's trail
let stamp = new Int32Array(0), stampId = 0, fifo = new Int32Array(0);
let round = 0;
let roundT = 0, tickAcc = 0, speed = BASE_SPEED;
let ff = false, ffT = 0;
let nStart = 0;
let banner = null;
let lastOut = [];               // who crashed in the step that ended the latest round
let headOn = null;              // { round, names, ids }: two players who took each other out at the end of a round
let shake = 0;
let lastBeep = -1;
const particles = [];
const rings = [];

function makeRider({ id, name, color, human, ai = null }) {
  return {
    id, name, color, human, ai,
    colorName: colorName(color),
    core: mix(color, '#ffffff', 0.6),
    sprite: glowSprite(color),
    wins: 0, points: 0, k: 0,
    alive: false, x: 0, y: 0, dir: RIGHT, nx: 0, ny: 0,
    trail: [], path: null, queue: [],
    place: 0, crashT: 0, removed: 0, crashLen: 0,
    arming: 0, tagT: 0,          // arming: a drop-in still warming up (a ghost: not on the grid yet)
    phoneText: '', left: false,
    prevX: 0, prevY: 0, prevA: false, prevB: false,
  };
}

function riderColor(p) {
  if (typeof p.color === 'string' && HEX_RE.test(p.color)) return p.color;
  return vn.palette[(p.index ?? 0) % vn.palette.length];
}

function humanRider(p) {
  return makeRider({ id: p.id, name: String(p.name ?? 'Rider').slice(0, 24), color: riderColor(p), human: true });
}

function demoRiders() {
  return BOT_NAMES.slice(0, 5).map((name, i) => makeRider({ id: `demo-${i}`, name, color: BOT_COLORS[i], human: false, ai: DEMO_BOT }));
}

function soloBots(human) {
  const taken = new Set([human.colorName]);
  const out = [];
  for (const color of BOT_COLORS) {
    if (out.length === 2) break;
    if (taken.has(colorName(color))) continue;
    taken.add(colorName(color));
    out.push(makeRider({ id: `bot-${out.length}`, name: `Bot ${BOT_NAMES[out.length]}`, color, human: false, ai: SOLO_BOT }));
  }
  return out;
}

// ---- layout -----------------------------------------------------------------------
function frame() {
  const W = c.width, H = c.height;
  const hud = Math.max(42, H * 0.075);
  const bottom = Math.max(14, H * 0.03);       // clear of the engine's time bar
  const side = Math.max(10, W * 0.012);
  return { W, H, hud, aw: W - side * 2, ah: H - hud - bottom };
}

function layout() {
  const f = frame();
  const cell = Math.min(f.aw / cols, f.ah / rows);
  return { ...f, cell, ox: (f.W - cell * cols) / 2, oy: f.hud + (f.ah - cell * rows) / 2 };
}

// ---- the grid -----------------------------------------------------------------------
const inside = (x, y) => x >= 0 && y >= 0 && x < cols && y < rows;
const free = (x, y) => inside(x, y) && grid[y * cols + x] === 0;
const live = r => r.alive && !r.arming;   // riding (a drop-in warming up isn't yet)

// Free cells straight ahead of (x, y) going `dir`, up to `max`.
function runway(x, y, dir, max) {
  let k = 0;
  while (k < max && free(x + DX[dir] * (k + 1), y + DY[dir] * (k + 1))) k++;
  return k;
}

// Count free cells reachable from (x0, y0), up to `limit`.
function flood(x0, y0, limit) {
  stampId++;
  let head = 0, tail = 0, count = 0;
  const s = y0 * cols + x0;
  stamp[s] = stampId;
  fifo[tail++] = s;
  while (head < tail && count < limit) {
    const i = fifo[head++];
    count++;
    const x = i % cols;
    if (x > 0) { const j = i - 1; if (grid[j] === 0 && stamp[j] !== stampId) { stamp[j] = stampId; fifo[tail++] = j; } }
    if (x < cols - 1) { const j = i + 1; if (grid[j] === 0 && stamp[j] !== stampId) { stamp[j] = stampId; fifo[tail++] = j; } }
    if (i >= cols) { const j = i - cols; if (grid[j] === 0 && stamp[j] !== stampId) { stamp[j] = stampId; fifo[tail++] = j; } }
    if (i < cols * (rows - 1)) { const j = i + cols; if (grid[j] === 0 && stamp[j] !== stampId) { stamp[j] = stampId; fifo[tail++] = j; } }
  }
  return count;
}

// During the lobby the engine's info box sits in the lower-left: wall that corner off
// so the demo riders stay out from under it.
function blockLobbyCorner() {
  const x1 = Math.ceil(cols * 0.44), y0 = Math.floor(rows * 0.45);
  for (let y = y0; y < rows; y++) for (let x = 0; x < x1; x++) grid[y * cols + x] = -1;
}

function perimeterPoint(s, x0, y0, w, h) {
  if (s < w) return { x: x0 + Math.round(s), y: y0, dir: DOWN };
  s -= w;
  if (s < h) return { x: x0 + w, y: y0 + Math.round(s), dir: LEFT };
  s -= h;
  if (s < w) return { x: x0 + w - Math.round(s), y: y0 + h, dir: UP };
  s -= w;
  return { x: x0, y: y0 + h - Math.round(s), dir: RIGHT };
}

// Riders start spread around the edges, facing inward.
function spawnPoints(n) {
  const m = 3;
  const w = cols - 1 - 2 * m, h = rows - 1 - 2 * m, P = 2 * (w + h);
  const off = rnd() * P;
  const pts = [];
  const ok = pt => {
    for (let k = 0; k <= 4; k++) if (!free(pt.x + DX[pt.dir] * k, pt.y + DY[pt.dir] * k)) return false;
    return pts.every(q => Math.abs(q.x - pt.x) + Math.abs(q.y - pt.y) > 4);
  };
  for (let i = 0; i < n; i++) {
    let s = (off + (i * P) / n) % P;
    let found = null;
    for (let tries = 0; tries < P && !found; tries++, s = (s + 1) % P) {
      const pt = perimeterPoint(s, m, m, w, h);
      if (ok(pt)) found = pt;
    }
    if (!found) {   // crowded or oddly shaped arena: any free spot will do
      for (let tries = 0; tries < 500 && !found; tries++) {
        const pt = { x: Math.floor(rnd() * cols), y: Math.floor(rnd() * rows), dir: Math.floor(rnd() * 4) };
        if (ok(pt)) found = pt;
      }
    }
    pts.push(found ?? { x: Math.floor(cols / 2), y: Math.floor(rows / 2), dir: RIGHT });
  }
  return pts;
}

// ---- rounds ---------------------------------------------------------------------------
function setupRound() {
  riders = riders.filter(r => !r.left);
  for (const p of pendingJoins.values()) if (!riders.some(r => r.id === p.id)) riders.push(humanRider(p));
  pendingJoins.clear();
  if (mode === 'match' && riders.length === 1 && riders[0].human) riders.push(...soloBots(riders[0]));
  riders.forEach((r, k) => { r.k = k; });

  const n = riders.length;
  const f = frame();
  cols = Math.round(clamp(40 + n * 3.5, 46, 70));
  rows = Math.max(18, Math.round((cols * f.ah) / f.aw));
  grid = new Int16Array(cols * rows);
  stamp = new Int32Array(cols * rows);
  fifo = new Int32Array(cols * rows);
  if (mode === 'attract') blockLobbyCorner();

  const pts = spawnPoints(n);
  const order = riders.map((_, i) => i).sort(() => rnd() - 0.5);
  riders.forEach((r, i) => {
    const pt = pts[order[i]];
    Object.assign(r, { alive: true, arming: 0, tagT: 0, x: pt.x, y: pt.y, dir: pt.dir, place: 0, crashT: 0, removed: 0, crashLen: 0 });
    r.trail = [{ x: pt.x, y: pt.y }];
    r.path = new Path2D();
    r.path.moveTo(pt.x + 0.5, pt.y + 0.5);
    r.queue.length = 0;
    grid[pt.y * cols + pt.x] = r.k + 1;
  });

  nStart = n;
  stage = 'countdown';
  stageT = 0;
  roundT = 0;
  tickAcc = 0;
  speed = BASE_SPEED;
  ff = false;
  ffT = 0;
  banner = null;
  lastBeep = -1;
  bgKey = '';
  for (const r of riders) if (mode === 'match') rings.push({ x: r.x + 0.5, y: r.y + 0.5, t: 0, max: 0.9, color: r.color, grow: 5 });
}

function startMatch(players) {
  mode = 'match';
  round = 1;
  riders = players.map(humanRider);
  pendingJoins.clear();
  setupRound();
}

// ---- dropping in mid-round ------------------------------------------------------------
// The safest open cell for a newcomer: far from every rider's head, out of their lanes,
// with a long clear run ahead and room around it. null if the arena is too packed.
function safeSpot(except = null) {
  const heads = riders.filter(r => r.alive && r !== except);   // other drop-ins too, so two don't pick one spot
  const cands = [];
  for (let y = 1; y < rows - 1; y++) {
    for (let x = 1; x < cols - 1; x++) {
      if (!free(x, y)) continue;
      let dir = RIGHT, run = -1;
      for (let d = 0; d < 4; d++) {
        const k = runway(x, y, d, 15);
        if (k > run) { run = k; dir = d; }
      }
      if (run < 5) continue;
      const side = Math.min(runway(x, y, (dir + 1) % 4, 6), runway(x, y, (dir + 3) % 4, 6));   // room to turn: off the walls
      let near = 12, lane = 0;
      for (const h of heads) {
        near = Math.min(near, Math.abs(h.x - x) + Math.abs(h.y - y));
        const ahead = (x - h.x) * DX[h.dir] + (y - h.y) * DY[h.dir];      // cells in front of that head…
        const side = Math.abs((x - h.x) * DY[h.dir] - (y - h.y) * DX[h.dir]);   // …and off its line
        if (ahead > 0 && ahead < 16 && side <= 1) lane++;
      }
      if (near < 5) continue;
      cands.push({ x, y, dir, score: near * 2 + run + side * 2 - lane * 20 + rnd() });
    }
  }
  cands.sort((a, b) => b.score - a.score);
  let best = null, bestScore = -Infinity;
  for (const c of cands.slice(0, 12)) {   // no dead ends: check the room around the best few
    const score = c.score + flood(c.x, c.y, 160) / 8;
    if (score > bestScore) { bestScore = score; best = c; }
  }
  return best;
}

function placeAt(r, pt) {
  Object.assign(r, { x: pt.x, y: pt.y, dir: pt.dir });
  r.trail = [{ x: pt.x, y: pt.y }];
  r.path = new Path2D();
  r.path.moveTo(pt.x + 0.5, pt.y + 0.5);
  r.queue.length = 0;
  rings.push({ x: pt.x + 0.5, y: pt.y + 0.5, t: 0, max: 0.9, color: r.color, grow: 5 });
}

// A player who joins during a round rides in it: a ghost at the safest spot for DROP_IN
// seconds (others pass through it), then a real rider. Returns false if there's no room.
function dropIn(p) {
  const pt = safeSpot();
  if (!pt) return false;
  const r = humanRider(p);
  r.k = riders.length;
  riders.push(r);
  Object.assign(r, { alive: true, arming: DROP_IN, place: 0, crashT: 0, removed: 0, crashLen: 0 });
  placeAt(r, pt);
  tell(r, `You're the ${r.colorName} rider · dropping in…`);
  blip(587, 0.18, 0.04, 0);
  return true;
}

function goLive(r) {
  const crowded = riders.some(o => live(o) && Math.abs(o.x - r.x) + Math.abs(o.y - r.y) <= 2);
  if (crowded || !free(r.x, r.y) || runway(r.x, r.y, r.dir, 3) < 3) {   // someone drove through or up to the spot: find another
    const pt = safeSpot(r);
    if (pt) placeAt(r, pt);
    r.arming = pt ? 1 : 0.5;
    return;
  }
  r.arming = 0;
  r.tagT = 2.5;
  grid[r.y * cols + r.x] = r.k + 1;
  nStart++;
  blip(880, 0.25, 0.05, 0);
  tell(r, stage === 'run' ? 'GO! Dodge every trail' : `You're the ${r.colorName} rider · get ready`);
}

function pushTrail(r) {
  r.trail.push({ x: r.x, y: r.y });
  const n = r.trail.length;
  if (n >= 3) r.path.lineTo(r.trail[n - 2].x + 0.5, r.trail[n - 2].y + 0.5);
}

function applyQueue(r) {
  while (r.queue.length) {
    const d = r.queue.shift();
    if (d !== r.dir && d !== (r.dir + 2) % 4) { r.dir = d; return; }   // reversing into yourself is ignored
  }
}

// One grid step for everyone at once.
function step() {
  const alive = riders.filter(live);
  for (const r of alive) {
    if (r.human) applyQueue(r);
    else r.dir = think(r);
  }
  const hit = new Set();
  const claims = new Map();
  for (const r of alive) {
    r.nx = r.x + DX[r.dir];
    r.ny = r.y + DY[r.dir];
    if (!free(r.nx, r.ny)) { hit.add(r); continue; }
    const key = r.ny * cols + r.nx;
    const other = claims.get(key);
    if (other) { hit.add(r); hit.add(other); } else claims.set(key, r);
  }
  for (const r of alive) {
    if (hit.has(r)) continue;
    r.x = r.nx;
    r.y = r.ny;
    grid[r.y * cols + r.x] = r.k + 1;
    pushTrail(r);
  }
  const place = alive.length - hit.size + 1;
  for (const r of hit) crash(r, place, nStart - alive.length);
  lastOut = [...hit];
  if (hit.size) boom(Math.min(0.2, (mode === 'attract' ? 0.05 : 0.12) * Math.sqrt(hit.size)));
}

// Take a rider off the board: its trail stays solid for a moment, then shatters.
function stopRider(r) {
  r.alive = false;
  r.arming = 0;
  r.crashT = 0;
  r.removed = 0;
  r.crashLen = r.trail.length;
  r.path = trailPath(r.trail, r.trail.length);
}

function crash(r, place, outlasted) {
  stopRider(r);
  r.place = place;
  r.points += outlasted;
  const ex = r.x + 0.5 + DX[r.dir] * 0.5, ey = r.y + 0.5 + DY[r.dir] * 0.5;
  explode(ex, ey, r.color, mode === 'attract' ? 0.6 : 1);
  if (r.human) {
    vn.vibrate(r.id, 220);
    tell(r, `Crashed! ${ordinal(place)} · round ${round}`);
  }
}

function explode(x, y, color, power = 1) {
  const n = Math.round(46 * power);
  for (let i = 0; i < n && particles.length < MAX_PARTICLES; i++) {
    const a = rnd() * Math.PI * 2, s = (2 + rnd() * 14) * power;
    particles.push({ x, y, vx: Math.cos(a) * s, vy: Math.sin(a) * s, life: 0.5 + rnd() * 0.8, max: 1.3, color: rnd() < 0.3 ? '#ffffff' : color, size: 0.12 + rnd() * 0.22, drag: 0.9 });
  }
  rings.push({ x, y, t: 0, max: 0.7, color, grow: 9 * power });
  rings.push({ x, y, t: -0.08, max: 0.6, color: '#ffffff', grow: 5 * power });
  shake = Math.max(shake, 0.35 * power);
}

function checkRoundEnd() {
  const alive = riders.filter(live);
  if (alive.length <= 1) return endRound(alive[0] ?? null);
  if (mode === 'match' && !ff && !alive.some(r => r.human) && riders.some(r => r.human && !r.left) && !riders.some(r => r.arming)) {
    ff = true;            // only bots left: race to the finish so nobody waits around
    ffT = 0;
  }
}

function endRound(winner) {
  stage = 'roundEnd';
  stageT = 0;
  ff = false;
  const waiting = new Set();
  for (const r of riders) {
    if (!r.arming) continue;    // a drop-in still warming up sits this one out, and rides the next
    r.alive = false;
    r.arming = 0;
    r.trail = [];
    waiting.add(r);
  }
  const alive = riders.filter(r => r.alive);
  for (const r of alive) {
    if (r === winner) continue;
    r.place = 2;
    r.points += nStart - alive.length;
  }
  if (winner) {
    winner.place = 1;
    winner.points += nStart - 1;
  }
  if (mode === 'attract') {
    banner = winner ? { text: `${winner.name.toUpperCase()} WINS THE DEMO`, sub: 'join on your phone to ride', color: winner.color } : null;
    return;
  }
  if (winner) {
    winner.wins++;
    banner = { text: `${winner.colorName.toUpperCase()} TAKES ROUND ${round}`, sub: `${winner.name} · ${winner.wins} of ${WINS_NEEDED} wins`, color: winner.color };
    for (let i = 0; i < 4; i++) blip([523, 659, 784, 1047][i], 0.16, 0.05, i * 0.1);
  } else {
    banner = { text: 'DRAW', sub: 'nobody survived that one', color: '#ffffff' };
    // (two riders who never steer hit the walls together within a few seconds: that's not a story)
    if (roundT >= 8 && lastOut.length === 2 && lastOut.every(r => r.human && !r.left)) headOn = { round, names: lastOut.map(r => r.name), ids: lastOut.map(r => r.id) };
    blip(330, 0.3, 0.05, 0);
  }
  for (const r of riders) {
    if (!r.human) continue;
    if (waiting.has(r)) tell(r, `Round ${round} is over · you ride in the next one`);
    else if (r === winner) tell(r, `You take round ${round}! ${r.wins} of ${WINS_NEEDED} wins`);
    else if (winner) tell(r, `Crashed! ${ordinal(r.place || 2)} · ${winner.name} took round ${round}`);
    else tell(r, `Round ${round} is a draw`);
  }
}

function nextRound() {
  if (mode === 'attract') return setupRound();
  const best = Math.max(0, ...riders.map(r => r.wins));
  const humans = riders.filter(r => r.human && !r.left);
  if (best >= WINS_NEEDED || round >= MAX_ROUNDS) return finishMatch();
  if (!humans.length && !pendingJoins.size) return finishMatch('Everyone left');
  if (vn.timeLeft() < 15) return finishMatch('Out of time');
  round++;
  setupRound();
}

function standings() {
  return riders.filter(r => !r.left).sort((a, b) => b.wins - a.wins || b.points - a.points);
}

function finishMatch(note = '') {
  if (stage === 'over') return;
  stage = 'over';
  stageT = 0;
  banner = null;
  ff = false;
  const order = standings();
  const top = order[0];
  let message = note;
  if (!message && top) {
    const others = order.slice(1);
    if (top.wins === WINS_NEEDED && others.every(r => r.wins === 0)) message = `Flawless: ${WINS_NEEDED} rounds to none`;
    else if (others[0] && others[0].wins === top.wins) message = `Tied on rounds, won on survival · ${round} rounds`;
    else message = `${top.wins} round win${top.wins === 1 ? '' : 's'} in ${round} round${round === 1 ? '' : 's'}`;
  }
  const result = {};
  if (top) result.winner = top.name.slice(0, 40);
  if (message) result.message = message.slice(0, 120);
  if (order.length) result.scores = order.slice(0, 16).map(r => {
    const place = order.findIndex(o => o.wins === r.wins && o.points === r.points);   // a dead heat shares a place
    const scored = top.wins || top.points;                                            // nobody outlasted anybody: 10 each
    return {
      ...(r.human && { id: r.id, points: scored ? PARTY_POINTS[Math.min(place, PARTY_POINTS.length - 1)] : 10 }),
      name: r.name.slice(0, 40), score: `${r.wins} round${r.wins === 1 ? '' : 's'}`, color: r.color,
    };
  });
  highlight(order);
  order.forEach((r, i) => {
    if (!r.human) return;
    tell(r, i === 0 ? 'You win the match! Brightest trail in the room' : `Final: ${ordinal(i + 1)} of ${order.length}`);
  });
  for (let i = 0; i < 5; i++) blip([392, 523, 659, 784, 1047][i], 0.2, 0.05, i * 0.12);
  for (const r of riders) if (r.alive && r !== top) stopRider(r);
  hum(0, 40);
  vn.end(result);
  if (!vn.inEngine) {
    // standalone there's no result box: show it ourselves, then go again
    banner = { text: top ? `${top.name.toUpperCase()} WINS` : 'GAME OVER', sub: message, color: top?.color ?? '#fff', standalone: true };
    setTimeout(() => startMatch(vn.players), 6000);
  }
}

// The best moment of the match, if it had one, for a later show to call back to.
function highlight(order) {
  const [a, b] = order;
  if (headOn) {
    vn.highlight(`${headOn.names.join(' and ')} were the last two riding in round ${headOn.round}, and crashed at the very same instant`, { players: headOn.ids, emoji: '💥' });
  }
  if (!b || !a.human || !a.wins) return;
  if (b.human && b.wins === a.wins && a.points > b.points) {
    vn.highlight(`${a.name} and ${b.name} won ${a.wins === 1 ? 'a round' : `${a.wins} rounds`} each, and ${a.name} took it by outlasting ${a.points - b.points} more rider${a.points - b.points === 1 ? '' : 's'}`, { players: [a.id, b.id], emoji: '⚡' });
  } else if (a.wins === WINS_NEEDED && order.length >= 5 && order.slice(1).every(r => !r.wins)) {
    vn.highlight(`${a.name} beat ${order.length - 1} other light-trail riders without losing a single round`, { players: [a.id], emoji: '⚡' });
  }
}

// ---- bots -------------------------------------------------------------------------------
function think(r) {
  const ai = r.ai;
  const options = [r.dir, (r.dir + 3) % 4, (r.dir + 1) % 4];   // straight, left, right
  if (ai.lapse && rnd() < ai.lapse && free(r.x + DX[r.dir], r.y + DY[r.dir])) return r.dir;   // a moment's inattention
  let best = r.dir, bestScore = -Infinity;
  const wiggle = rnd() < 0.05 ? options[1 + Math.floor(rnd() * 2)] : -1;
  for (const d of options) {
    const nx = r.x + DX[d], ny = r.y + DY[d];
    let score;
    if (!free(nx, ny)) score = -1e6 + rnd();
    else {
      score = flood(nx, ny, ai.limit);
      let k = 0;
      while (k < 8 && free(nx + DX[d] * (k + 1), ny + DY[d] * (k + 1))) k++;
      score += k * 1.5;
      if (d === r.dir) score += ai.straight;
      if (d === wiggle) score += 10;
      for (const o of riders) {
        if (o !== r && o.alive && Math.abs(o.x - nx) + Math.abs(o.y - ny) === 1) score -= 25;   // head-on danger
      }
      score += rnd() * ai.noise;
    }
    if (score > bestScore) { bestScore = score; best = d; }
  }
  return best;
}

// ---- update -----------------------------------------------------------------------------
let phoneT = 0;
let humT = 0;

function update(dt) {
  stageT += dt;
  if (stage === 'countdown') {
    const len = mode === 'attract' ? DEMO_COUNTDOWN : COUNTDOWN;
    if (mode === 'match') {
      const n = Math.floor(stageT);
      if (n !== lastBeep && n < COUNTDOWN) { lastBeep = n; blip(440, 0.14, 0.05, 0); }
    }
    if (stageT >= len) {
      stage = 'run';
      stageT = 0;
      if (mode === 'match') {
        blip(880, 0.35, 0.06, 0);
        for (const r of riders) if (!r.arming) tell(r, `Round ${round} — GO`);
      }
    }
  } else if (stage === 'run') {
    roundT += dt;
    speed = Math.min(MAX_SPEED, BASE_SPEED + ACCEL * roundT);
    if (mode === 'attract' && !ff && roundT > DEMO_ROUND) { ff = true; ffT = 0; }   // keep the demo lively
    if (ff) ffT += dt;
    tickAcc += dt * speed * (ff ? FF_RATE : 1);
    let guard = 0;
    while (tickAcc >= 1 && stage === 'run' && guard++ < 10) {
      tickAcc -= 1;
      step();
      checkRoundEnd();
    }
    if (stage === 'run' && ff && ffT > FF_MAX) {
      const alive = riders.filter(r => r.alive).sort((a, b) => b.trail.length - a.trail.length);
      endRound(alive[0] ?? null);
    }
  } else if (stage === 'roundEnd') {
    if (stageT >= ROUND_END) nextRound();
  }
  for (const r of riders) {
    r.tagT = Math.max(0, r.tagT - dt);
    if (r.arming > 0 && r.alive && (stage === 'countdown' || stage === 'run')) {
      r.arming -= dt;
      if (r.arming <= 0) goLive(r);
    }
  }

  // crashed trails shatter from the head back, freeing the cells
  for (const r of riders) {
    if (r.alive || !r.trail.length) continue;
    r.crashT += dt;
    const p = clamp((r.crashT - DISSOLVE_DELAY) / DISSOLVE, 0, 1);
    const target = Math.floor(r.crashLen * ease(p));
    if (target <= r.removed) continue;
    while (r.removed < target && r.trail.length) {
      const cell = r.trail.pop();
      const i = cell.y * cols + cell.x;
      if (grid[i] === r.k + 1) grid[i] = 0;
      r.removed++;
      if (particles.length < MAX_PARTICLES && (r.removed & 1)) {
        const a = rnd() * Math.PI * 2, s = 0.5 + rnd() * 2.5;
        particles.push({ x: cell.x + 0.5, y: cell.y + 0.5, vx: Math.cos(a) * s, vy: Math.sin(a) * s - 0.6, life: 0.4 + rnd() * 0.6, max: 1, color: rnd() < 0.25 ? '#ffffff' : r.color, size: 0.1 + rnd() * 0.16, drag: 0.94 });
      }
    }
    r.path = trailPath(r.trail, r.trail.length);
  }

  for (const p of particles) {
    p.x += p.vx * dt;
    p.y += p.vy * dt;
    p.vx *= p.drag;
    p.vy *= p.drag;
    p.life -= dt;
  }
  for (let i = particles.length - 1; i >= 0; i--) if (particles[i].life <= 0) particles.splice(i, 1);
  for (const g of rings) g.t += dt;
  for (let i = rings.length - 1; i >= 0; i--) if (rings[i].t >= rings[i].max) rings.splice(i, 1);
  shake = Math.max(0, shake - dt * 1.2);

  if (mode === 'match' && stage !== 'over' && vn.timeLeft() < 2) finishMatch('Out of time');

  phoneT -= dt;
  if (phoneT <= 0) {
    phoneT = 0.25;
    if (mode === 'match' && stage === 'countdown') {
      const left = Math.max(1, COUNTDOWN - Math.floor(stageT));
      for (const r of riders) tell(r, `You're the ${r.colorName} rider · Round ${round} in ${left}`);
    }
  }
  humT -= dt;
  if (humT <= 0) {
    humT = 0.2;
    const running = stage === 'run';
    const level = !running ? 0.006 : mode === 'attract' ? 0.008 : 0.018;
    hum(stage === 'over' ? 0 : level, 46 + (speed - BASE_SPEED) * 3.5 + (ff ? 12 : 0));
  }
}

function tell(r, text) {
  if (!r.human || r.left || r.phoneText === text) return;
  r.phoneText = text;
  vn.toPhone(r.id, { text: text.slice(0, 80) });
}

// ---- input --------------------------------------------------------------------------------
function queueTurn(r, d) {
  if (r.queue.length < 3) r.queue.push(d);
}

function onPad(r, inp) {
  const sx = Math.abs(inp.x) > 0.5 ? Math.sign(inp.x) : 0;
  const sy = Math.abs(inp.y) > 0.5 ? Math.sign(inp.y) : 0;
  if (sx && sx !== r.prevX) queueTurn(r, sx > 0 ? RIGHT : LEFT);
  if (sy && sy !== r.prevY) queueTurn(r, sy > 0 ? DOWN : UP);
  const base = () => (r.queue.length ? r.queue[r.queue.length - 1] : r.dir);
  if (inp.a && !r.prevA) queueTurn(r, (base() + 3) % 4);   // ↺ turn
  if (inp.b && !r.prevB) queueTurn(r, (base() + 1) % 4);   // turn ↻
  r.prevX = sx; r.prevY = sy; r.prevA = inp.a; r.prevB = inp.b;
}

// ---- sound --------------------------------------------------------------------------------
let soundOn = true;
let master = null, humNodes = null, noiseBuf = null;

function audio() {
  if (!soundOn) return null;
  try {
    const ac = vn.audio();
    if (!master) {
      master = ac.createGain();
      master.gain.value = 1;
      master.connect(ac.destination);
    }
    return ac;
  } catch { return null; }
}

function hum(level, pitch) {
  const ac = audio();
  if (!ac) return;
  if (!humNodes) {
    const o1 = ac.createOscillator(), o2 = ac.createOscillator();
    o1.type = 'sawtooth'; o2.type = 'sawtooth';
    o1.frequency.value = 46; o2.frequency.value = 46.6;
    const filt = ac.createBiquadFilter();
    filt.type = 'lowpass'; filt.frequency.value = 240; filt.Q.value = 3;
    const lfo = ac.createOscillator(), lfoGain = ac.createGain();
    lfo.frequency.value = 0.4; lfoGain.gain.value = 70;
    lfo.connect(lfoGain).connect(filt.frequency);
    const g = ac.createGain();
    g.gain.value = 0;
    o1.connect(filt); o2.connect(filt);
    filt.connect(g).connect(master);
    o1.start(); o2.start(); lfo.start();
    humNodes = { o1, o2, lfo, g };
  }
  const now = ac.currentTime;
  humNodes.g.gain.setTargetAtTime(level, now, 0.25);
  humNodes.o1.frequency.setTargetAtTime(pitch, now, 0.4);
  humNodes.o2.frequency.setTargetAtTime(pitch * 1.013, now, 0.4);
}

function boom(vol) {
  const ac = audio();
  if (!ac) return;
  if (!noiseBuf) {
    noiseBuf = ac.createBuffer(1, Math.floor(ac.sampleRate * 0.8), ac.sampleRate);
    const d = noiseBuf.getChannelData(0);
    for (let i = 0; i < d.length; i++) d[i] = (Math.random() * 2 - 1) * (1 - i / d.length) ** 2;
  }
  const t = ac.currentTime;
  const src = ac.createBufferSource();
  src.buffer = noiseBuf;
  const filt = ac.createBiquadFilter();
  filt.type = 'lowpass';
  filt.frequency.setValueAtTime(1600, t);
  filt.frequency.exponentialRampToValueAtTime(80, t + 0.6);
  const g = ac.createGain();
  g.gain.setValueAtTime(vol, t);
  g.gain.exponentialRampToValueAtTime(0.0001, t + 0.75);
  src.connect(filt).connect(g).connect(master);
  src.start(t);
  src.stop(t + 0.8);
  const o = ac.createOscillator();
  o.type = 'sine';
  o.frequency.setValueAtTime(130, t);
  o.frequency.exponentialRampToValueAtTime(36, t + 0.5);
  const og = ac.createGain();
  og.gain.setValueAtTime(vol * 1.3, t);
  og.gain.exponentialRampToValueAtTime(0.0001, t + 0.6);
  o.connect(og).connect(master);
  o.start(t);
  o.stop(t + 0.65);
}

function blip(freq, seconds, vol, when) {
  const ac = audio();
  if (!ac) return;
  const t = ac.currentTime + when;
  const o = ac.createOscillator();
  o.type = 'triangle';
  o.frequency.setValueAtTime(freq, t);
  const g = ac.createGain();
  g.gain.setValueAtTime(vol, t);
  g.gain.exponentialRampToValueAtTime(0.0001, t + seconds);
  o.connect(g).connect(master);
  o.start(t);
  o.stop(t + seconds + 0.02);
}

// ---- drawing ------------------------------------------------------------------------------
let bg = null, bgKey = '';

function drawBackground(L) {
  const key = `${L.W}x${L.H}@${c.dpr}:${cols}x${rows}:${mode}`;
  if (key !== bgKey) {
    bgKey = key;
    bg ??= document.createElement('canvas');
    bg.width = Math.round(L.W * c.dpr);
    bg.height = Math.round(L.H * c.dpr);
    const g = bg.getContext('2d');
    g.setTransform(c.dpr, 0, 0, c.dpr, 0, 0);
    g.fillStyle = '#04050b';
    g.fillRect(0, 0, L.W, L.H);
    const aw = L.cell * cols, ah = L.cell * rows;
    const glow = g.createRadialGradient(L.W / 2, L.oy + ah / 2, 0, L.W / 2, L.oy + ah / 2, Math.max(aw, ah) * 0.7);
    glow.addColorStop(0, '#0b0f24');
    glow.addColorStop(1, '#05060f');
    g.fillStyle = glow;
    g.fillRect(L.ox, L.oy, aw, ah);
    g.lineWidth = 1;
    for (let x = 0; x <= cols; x++) {
      g.strokeStyle = x % 5 === 0 ? 'rgba(120,150,255,0.11)' : 'rgba(120,150,255,0.05)';
      g.beginPath();
      g.moveTo(Math.round(L.ox + x * L.cell) + 0.5, L.oy);
      g.lineTo(Math.round(L.ox + x * L.cell) + 0.5, L.oy + ah);
      g.stroke();
    }
    for (let y = 0; y <= rows; y++) {
      g.strokeStyle = y % 5 === 0 ? 'rgba(120,150,255,0.11)' : 'rgba(120,150,255,0.05)';
      g.beginPath();
      g.moveTo(L.ox, Math.round(L.oy + y * L.cell) + 0.5);
      g.lineTo(L.ox + aw, Math.round(L.oy + y * L.cell) + 0.5);
      g.stroke();
    }
    if (mode === 'attract') {
      // the walled-off lobby corner: let it fade back into the dark
      const x1 = Math.ceil(cols * 0.44) * L.cell, y0 = Math.floor(rows * 0.45) * L.cell;
      g.fillStyle = '#04050b';
      g.fillRect(L.ox - 2, L.oy + y0 + 1, x1 + 1, ah - y0 + 4);
      g.strokeStyle = 'rgba(160,140,255,0.18)';
      g.setLineDash([4, 6]);
      g.strokeRect(L.ox + 0.5, L.oy + y0 + 0.5, x1, ah - y0);
      g.setLineDash([]);
    }
    g.strokeStyle = 'rgba(150,120,255,0.22)';
    g.lineWidth = 7;
    g.strokeRect(L.ox - 2, L.oy - 2, aw + 4, ah + 4);
    g.strokeStyle = 'rgba(200,185,255,0.85)';
    g.lineWidth = 1.5;
    g.strokeRect(L.ox - 2, L.oy - 2, aw + 4, ah + 4);
  }
  ctx.drawImage(bg, 0, 0, L.W, L.H);
}

function trailPath(trail, n) {
  const p = new Path2D();
  if (!n) return p;
  p.moveTo(trail[0].x + 0.5, trail[0].y + 0.5);
  for (let i = 1; i < n; i++) p.lineTo(trail[i].x + 0.5, trail[i].y + 0.5);
  return p;
}

// Where a rider's head is drawn: one step behind the grid, sliding smoothly to it.
function headPos(r) {
  const n = r.trail.length;
  const last = r.trail[n - 1];
  if (!r.alive || n < 2 || stage !== 'run') return { x: last.x + 0.5, y: last.y + 0.5 };
  const prev = r.trail[n - 2];
  const f = clamp(tickAcc, 0, 1);
  return { x: prev.x + 0.5 + (last.x - prev.x) * f, y: prev.y + 0.5 + (last.y - prev.y) * f };
}

function drawTrail(r) {
  const n = r.trail.length;
  if (!n) return;
  let p = r.path;
  if (r.alive) {
    p = new Path2D(r.path);
    if (n >= 2) {
      const h = headPos(r);
      p.lineTo(h.x, h.y);
    }
  }
  const fade = r.alive ? 1 : 0.55 + 0.45 * Math.sin(r.crashT * 40) ** 2;
  ctx.strokeStyle = r.color;
  ctx.globalCompositeOperation = 'lighter';    // soft bloom: one stroke per layer, so no seams
  ctx.globalAlpha = 0.07 * fade;
  ctx.lineWidth = 1.6;
  ctx.stroke(p);
  ctx.globalAlpha = 0.15 * fade;
  ctx.lineWidth = 0.9;
  ctx.stroke(p);
  ctx.globalCompositeOperation = 'source-over';
  ctx.globalAlpha = 0.95 * fade;
  ctx.lineWidth = 0.46;
  ctx.stroke(p);
  ctx.globalAlpha = fade;
  ctx.strokeStyle = r.core;
  ctx.lineWidth = 0.16;
  ctx.stroke(p);
  ctx.globalAlpha = 1;
}

function drawHead(r, t) {
  if (!r.alive || !r.trail.length) return;
  const h = headPos(r);
  const pulse = stage === 'countdown' || r.arming ? 1 + 0.35 * Math.sin(t * 9) : 1;
  const s = 3.4 * pulse;
  ctx.globalAlpha = r.arming ? 0.35 + 0.4 * Math.sin(t * 14) ** 2 : 1;   // a drop-in flickers until it's real
  ctx.drawImage(r.sprite, h.x - s / 2, h.y - s / 2, s, s);
  ctx.globalAlpha = 1;
  if ((stage === 'countdown' && mode === 'match') || r.arming) {
    // an arrow showing which way you'll go
    const ax = h.x + DX[r.dir] * 1.6, ay = h.y + DY[r.dir] * 1.6;
    ctx.save();
    ctx.translate(ax, ay);
    ctx.rotate(r.dir * Math.PI / 2);
    ctx.fillStyle = r.core;
    ctx.globalAlpha = 0.5 + 0.5 * Math.sin(t * 9) ** 2;
    ctx.beginPath();
    ctx.moveTo(0.55, 0);
    ctx.lineTo(-0.35, -0.45);
    ctx.lineTo(-0.35, 0.45);
    ctx.closePath();
    ctx.fill();
    ctx.restore();
    ctx.globalAlpha = 1;
  }
}

function drawEffects() {
  for (const g of rings) {
    if (g.t < 0) continue;
    const k = g.t / g.max;
    ctx.globalAlpha = (1 - k) * 0.8;
    ctx.strokeStyle = g.color;
    ctx.lineWidth = 0.35 * (1 - k) + 0.05;
    ctx.beginPath();
    ctx.arc(g.x, g.y, 0.4 + ease(k) * g.grow, 0, Math.PI * 2);
    ctx.stroke();
  }
  for (const p of particles) {
    ctx.globalAlpha = clamp(p.life / p.max, 0, 1);
    ctx.fillStyle = p.color;
    ctx.fillRect(p.x - p.size / 2, p.y - p.size / 2, p.size, p.size);
  }
  ctx.globalAlpha = 1;
}

function text(str, x, y, px, color, { align = 'center', weight = 800, glow = null, alpha = 1, spacing = 0 } = {}) {
  ctx.font = `${weight} ${px}px ${FONT}`;
  ctx.textAlign = align;
  ctx.textBaseline = 'middle';
  if ('letterSpacing' in ctx) ctx.letterSpacing = `${spacing}px`;
  ctx.globalAlpha = alpha;
  if (glow) {
    ctx.strokeStyle = glow;
    ctx.lineJoin = 'round';
    ctx.globalAlpha = alpha * 0.35;
    ctx.lineWidth = px * 0.22;
    ctx.strokeText(str, x, y);
    ctx.globalAlpha = alpha * 0.6;
    ctx.lineWidth = px * 0.08;
    ctx.strokeText(str, x, y);
    ctx.globalAlpha = alpha;
  }
  ctx.fillStyle = color;
  ctx.fillText(str, x, y);
  ctx.globalAlpha = 1;
  if ('letterSpacing' in ctx) ctx.letterSpacing = '0px';
}

function fitText(str, maxW) {
  if (ctx.measureText(str).width <= maxW) return str;
  while (str.length > 1 && ctx.measureText(`${str}…`).width > maxW) str = str.slice(0, -1);
  return `${str}…`;
}

function drawNameTags(L) {
  if (mode !== 'match') return;
  const early = stage === 'countdown' || (stage === 'run' && roundT < 2.5);
  const px = clamp(L.cell * 0.62, 12, 26);
  for (const r of riders) {
    if (!r.alive || !r.trail.length) continue;
    // everyone's tag at the start of a round; a drop-in's while it warms up and just after
    const alpha = r.arming ? 1
      : Math.max(early ? (stage === 'run' ? clamp((2.5 - roundT) / 0.8, 0, 1) : 1) : 0, clamp(r.tagT / 0.8, 0, 1));
    if (alpha <= 0) continue;
    const h = headPos(r);
    const hx = L.ox + h.x * L.cell, hy = L.oy + h.y * L.cell;
    ctx.font = `800 ${px}px ${FONT}`;
    const label = fitText(r.name, L.cell * 7);
    // beside the head, never over the way ahead or the trail just behind
    if (r.dir === LEFT || r.dir === RIGHT) text(label, hx, hy - L.cell * 1.5, px, r.core, { glow: r.color, alpha });
    else {
      const right = h.x < cols * 0.8;
      text(label, hx + (right ? 1 : -1) * L.cell * 1.3, hy, px, r.core, { glow: r.color, alpha, align: right ? 'left' : 'right' });
    }
  }
}

function drawHud(L, t) {
  const u = L.hud;
  const left = Math.max(14, L.W * 0.015);
  text('NEON TRAILS', left, u * 0.36, u * 0.34, '#f2ecff', { align: 'left', weight: 900, glow: '#a46bff', spacing: u * 0.04 });
  const sub = mode === 'attract' ? 'DEMO · JOIN ON YOUR PHONE TO RIDE'
    : stage === 'over' ? 'MATCH OVER'
      : `ROUND ${round} · FIRST TO ${WINS_NEEDED}${ff ? ' · FAST-FORWARD' : ''}`;
  text(sub, left, u * 0.74, u * 0.2, ff ? '#ffe36b' : '#9aa6d8', { align: 'left', weight: 700, spacing: u * 0.03, alpha: mode === 'attract' ? 0.6 + 0.4 * Math.sin(t * 3) ** 2 : 1 });

  // chips: one per rider with their round wins (the top-right stays clear for the engine's toasts)
  const list = mode === 'match' ? riders.filter(r => !r.left) : vn.players.map(p => ({ name: p.name, color: riderColor(p), core: mix(riderColor(p), '#ffffff', 0.6), wins: -1, alive: true }));
  if (!list.length) return;
  const x0 = L.W * 0.19, x1 = L.W * 0.8;
  const w = Math.min(L.W * 0.15, (x1 - x0) / list.length);
  const px = clamp(Math.min(u * 0.27, w * 0.115), 10, 30);
  const pip = px * 0.62;
  const total = w * list.length;
  let x = x0 + ((x1 - x0) - total) / 2;
  if (mode === 'attract') text('READY:', x - px * 0.6, u * 0.5, px * 0.8, '#9aa6d8', { align: 'right', weight: 700 });
  for (const r of list) {
    const cy = u * 0.5;
    const out = mode === 'match' && !r.alive && stage === 'run';
    const a = out ? 0.35 : 1;
    ctx.globalAlpha = a * 0.16;
    ctx.fillStyle = r.color;
    roundRect(x + 3, cy - px * 0.95, w - 6, px * 1.9, px * 0.5);
    ctx.fill();
    ctx.globalAlpha = a;
    ctx.fillStyle = r.color;
    ctx.beginPath();
    ctx.arc(x + 3 + px * 0.75, cy, px * 0.32, 0, Math.PI * 2);
    ctx.fill();
    const pipsW = r.wins >= 0 ? WINS_NEEDED * pip + px * 0.2 : 0;
    ctx.font = `800 ${px}px ${FONT}`;
    const name = fitText(r.name, w - 6 - px * 1.3 - pipsW - px * 0.3);
    text(name, x + 3 + px * 1.25, cy, px, r.core, { align: 'left', alpha: a });
    if (r.wins >= 0) {
      for (let i = 0; i < WINS_NEEDED; i++) {
        const pxx = x + w - 3 - px * 0.5 - (WINS_NEEDED - 1 - i) * pip;
        ctx.globalAlpha = a;
        ctx.beginPath();
        ctx.arc(pxx, cy, px * 0.22, 0, Math.PI * 2);
        if (i < r.wins) { ctx.fillStyle = r.core; ctx.fill(); }
        else { ctx.strokeStyle = r.color; ctx.lineWidth = Math.max(1, px * 0.08); ctx.stroke(); }
      }
    }
    ctx.globalAlpha = 1;
    x += w;
  }
}

function roundRect(x, y, w, h, r) {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r);
  ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r);
  ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
}

function drawCenter(L, t) {
  const cx = L.W / 2, cy = L.oy + (L.cell * rows) / 2;
  if (mode === 'match' && stage === 'countdown') {
    const n = COUNTDOWN - Math.floor(stageT);
    const k = stageT % 1;
    const px = L.H * 0.24 * (1 + 0.35 * (1 - ease(Math.min(1, k * 2.5))));
    text(`ROUND ${round}`, cx, cy - L.H * 0.17, L.H * 0.045, '#e6e0ff', { weight: 800, glow: '#8a5cff', spacing: L.H * 0.01 });
    text(String(Math.max(1, n)), cx, cy + L.H * 0.01, px, '#ffffff', { weight: 900, glow: '#ff4fd8', alpha: 1 - k * 0.5 });
  } else if (mode === 'match' && stage === 'run' && stageT < 0.7) {
    const k = stageT / 0.7;
    text('GO!', cx, cy, L.H * 0.2 * (1 + k * 0.4), '#ffffff', { weight: 900, glow: '#4dfcff', alpha: 1 - k });
  }
  if (banner && (stage === 'roundEnd' || banner.standalone)) {
    const k = ease(Math.min(1, stageT / 0.35));
    const px = Math.min(L.H * 0.075, (L.W * 0.86) / Math.max(8, banner.text.length * 0.62));
    ctx.globalAlpha = 0.55 * k;
    ctx.fillStyle = '#04050b';
    ctx.fillRect(0, cy - px * 1.25, L.W, px * 2.6);
    ctx.globalAlpha = 1;
    text(banner.text, cx, cy - px * 0.25, px * (0.9 + 0.1 * k), mix(banner.color, '#ffffff', 0.45), { weight: 900, glow: banner.color, alpha: k, spacing: px * 0.06 });
    if (banner.sub) text(banner.sub, cx, cy + px * 0.75, px * 0.36, '#c9cbe8', { weight: 700, alpha: k });
  }
}

function draw(t) {
  const L = layout();
  ctx.setTransform(c.dpr, 0, 0, c.dpr, 0, 0);
  ctx.globalCompositeOperation = 'source-over';
  drawBackground(L);

  const sx = (rnd() - 0.5) * shake * L.cell, sy = (rnd() - 0.5) * shake * L.cell;
  ctx.setTransform(c.dpr * L.cell, 0, 0, c.dpr * L.cell, c.dpr * (L.ox + sx), c.dpr * (L.oy + sy));
  ctx.lineJoin = 'round';
  ctx.lineCap = 'round';
  for (const r of riders) drawTrail(r);
  ctx.globalCompositeOperation = 'lighter';
  drawEffects();
  for (const r of riders) drawHead(r, t);
  ctx.globalCompositeOperation = 'source-over';

  ctx.setTransform(c.dpr, 0, 0, c.dpr, 0, 0);
  drawNameTags(L);
  drawHud(L, t);
  drawCenter(L, t);
}

// ---- SDK wiring -----------------------------------------------------------------------------
vn.onJoin(p => {
  if (mode === 'attract') {
    const color = riderColor(p);
    vn.toPhone(p.id, { text: `You're the ${colorName(color)} rider · the race starts soon` });
    return;
  }
  if (riders.some(r => r.id === p.id && !r.left)) return;
  // mid-round: drop straight in (a bots-only fast-forward finish slows back down for them)
  if ((stage === 'countdown' || stage === 'run') && dropIn(p)) {
    ff = false;
    return;
  }
  if (stage === 'over') return;
  pendingJoins.set(p.id, p);
  vn.toPhone(p.id, { text: `You're the ${colorName(riderColor(p))} rider · you ride from the next round` });
});

vn.onLeave(p => {
  pendingJoins.delete(p.id);
  const r = riders.find(x => x.id === p.id && x.human && !x.left);
  if (!r) return;
  r.left = true;
  if (r.alive) {
    stopRider(r);
    explode(r.x + 0.5, r.y + 0.5, r.color, 0.5);
    if (stage === 'run') checkRoundEnd();
  }
  if (stage !== 'over' && !riders.some(x => x.human && !x.left) && !pendingJoins.size) finishMatch('Everyone left');
});

vn.onInput((p, inp) => {
  if (inp.type !== 'pad' || mode !== 'match') return;
  const r = riders.find(x => x.id === p.id && x.human && !x.left);
  if (r) onPad(r, inp);
});

vn.onStart(({ players }) => startMatch(players));

vn.onEnd(() => {
  soundOn = false;
  if (!master) return;
  const ac = vn.audio();
  master.gain.setTargetAtTime(0, ac.currentTime, 0.12);
  if (humNodes) for (const o of [humNodes.o1, humNodes.o2, humNodes.lfo]) o.stop(ac.currentTime + 0.8);
  humNodes = null;
});

// the attract demo runs until play begins
riders = demoRiders();
setupRound();

vn.loop((dt, t) => {
  update(dt);
  draw(t);
});

vn.ready();
