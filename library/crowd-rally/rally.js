// Crowd Rally: the room splits into two teams. Each team's paddle moves at the
// average of its players' sticks, so a team has to pull together to get anywhere.
// More players bring more balls. With nobody playing, two autopilots play a demo.
import vn from '/sdk/vibenight.js';

const c = vn.canvas({ background: '#05061a' });
const ctx = c.ctx;
const rand = vn.rng();
const TAU = Math.PI * 2;
const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));

// ---- tuning (court units: the court is 160 × 90) --------------------------
const CW = 160, CH = 90;
const PADDLE_INSET = 7;          // paddle centre's distance from its end line
const PADDLE_W = 2.4;
const PADDLE_LEN = 17;
const PADDLE_PER_PLAYER = 1.3;   // bigger teams are harder to steer, so they get a longer paddle…
const PADDLE_MAX_BONUS = 8;      // …up to 9 players' worth
const BOOST_SCALE = 1.6;         // paddle length while boosted
const BOOST_TIME = 2.5;          // seconds
const BOOST_COOLDOWN = 9;        // seconds between boosts, per team
const PADDLE_SPEED = 105;        // units/s with every active stick pushed all the way
const AI_SPEED = 0.8;            // the autopilot's share of a full stick
const BALL_R = 1.5;
const SERVE_SPEED = 56;
const SPEEDUP = 1.075;           // per paddle hit, so every rally gets faster
const MAX_SPEED = 180;
const SURGE = 1.35;              // 🔥 and 🤯 reactions speed every ball up for a moment
const SURGE_TIME = 2.5;
const ACTIVE_WINDOW = 4;         // seconds without input before a player stops steering
const PRESENT_WINDOW = 30;       // …and before they stop counting towards balls, paddle size and team balance
const PLAYERS_PER_EXTRA_BALL = 6;
const MAX_BALLS = 5;
const DEADZONE = 0.08;

const FONT = 'system-ui, "Segoe UI", Roboto, Helvetica, Arial, sans-serif';
const SIDES = ['L', 'R'];

const teams = {
  L: { key: 'L', name: 'LEFT', arrow: '⬅', color: '#ff4f8b', rgb: '255,79,139', hue: 336, x: PADDLE_INSET, dir: 1 },
  R: { key: 'R', name: 'RIGHT', arrow: '➡', color: '#2fe0ff', rgb: '47,224,255', hue: 190, x: CW - PADDLE_INSET, dir: -1 },
};
for (const t of Object.values(teams)) {
  Object.assign(t, {
    face: t.x + t.dir * PADDLE_W / 2,   // the front face balls bounce off
    y: CH / 2, vy: 0, u: 0, len: PADDLE_LEN,
    boostT: 0, cooldown: 0, booster: '', boosterT: 0,
    flash: 0, ai: true, aiErr: 0, score: 0, behind: 0, pop: 0, cheer: 0.2, goalFlash: 0,
  });
}
const other = k => (k === 'L' ? 'R' : 'L');

// ---- players & teams -------------------------------------------------------
const members = new Map();   // player id → { p, team, y, a, last, seq, text }
let joinSeq = 0;
let T = 0;                   // game clock in seconds
let mode = 'demo';           // 'demo' (two autopilots) | 'live' (people are playing)
let ending = false;
let muted = false;
const teamOf = k => [...members.values()].filter(m => m.team === k);
const isActive = m => T - m.last < ACTIVE_WINDOW;
// A phone that disconnects stays a player until the piece ends, so count only people who were here lately.
const isPresent = m => T - Math.max(m.last, m.joined) < PRESENT_WINDOW;
const presentIn = k => teamOf(k).filter(isPresent);

vn.onJoin(p => {
  const nL = presentIn('L').length, nR = presentIn('R').length;
  const team = nL < nR ? 'L' : nR < nL ? 'R' : (rand() < 0.5 ? 'L' : 'R');
  const m = { p, team, y: 0, a: false, last: -1e9, joined: T, seq: joinSeq++, text: '' };
  members.set(p.id, m);
  if (mode === 'demo') kickOff();
  fitBallCount();
  tell(m);
  teams[team].cheer = Math.min(1, teams[team].cheer + 0.4);
});

vn.onLeave(p => {
  members.delete(p.id);
  rebalance();
  if (!members.size && mode === 'live') toDemo();
  fitBallCount();
});

vn.onInput((p, input) => {
  const m = members.get(p.id);
  if (!m || input.type !== 'pad') return;
  const y = input.y;
  m.y = Math.abs(y) < DEADZONE ? 0 : (y - Math.sign(y) * DEADZONE) / (1 - DEADZONE);
  if (input.a && !m.a) boost(teams[m.team], p.name);
  m.a = input.a;
  m.last = T;
});

vn.onStart(() => {
  // The intro is the warm-up; the match proper starts now.
  if (mode === 'live') kickOff();
});

vn.onEnd(() => {
  ending = true;
  muted = true;
  const { L, R } = teams;
  const sub = L.score === R.score ? `It's a draw, ${L.score}–${R.score}` : `TEAM ${(L.score > R.score ? L : R).name} wins ${Math.max(L.score, R.score)}–${Math.min(L.score, R.score)}`;
  showBanner('FULL TIME', sub, '#ffffff', 4);
  if (mode === 'live') partyPoints();
});

// Everyone on a team gets the same party points: 100 for a win, 80 for a draw, and for a
// loss in proportion to the score (at least 40). 10 for a phone that never touched its stick.
// Then the best moments of the match, for a later show to call back to.
function partyPoints() {
  const [win, lose] = teams.L.score >= teams.R.score ? [teams.L, teams.R] : [teams.R, teams.L];
  const drawn = win.score === lose.score;
  for (const m of members.values()) {
    const n = drawn ? 80 : m.team === win.key ? 100 : Math.max(40, Math.round(100 * lose.score / win.score));
    vn.points(m.p.id, m.last < 0 || !win.score ? 10 : n);
  }
  const names = list => {
    const a = list.map(m => m.p.name);
    return a.length > 3 ? `${a[0]}, ${a[1]} and ${a.length - 2} others` : a.length === 3 ? `${a[0]}, ${a[1]} and ${a[2]}` : a.join(' and ');
  };
  const ids = list => list.map(m => m.p.id);
  const champs = teamOf(win.key), all = [...members.values()];
  if (champs.length && !drawn && win.behind >= Math.max(3, win.score / 4)) {
    vn.highlight(`${names(champs)} ${champs.length > 1 ? 'were' : 'was'} ${win.behind} goals down at Crowd Rally and came back to win ${win.score}–${lose.score}`, { players: ids(champs), emoji: '🚀' });
  } else if (champs.length && win.score - lose.score === 1 && win.score >= 4) {
    vn.highlight(`${names(champs)} won Crowd Rally by a single goal, ${win.score}–${lose.score}`, { players: ids(champs), emoji: '🏓' });
  }
  if (all.length > 1 && bestRally >= 20) {
    vn.highlight(`${names(all)} kept one ball in play for ${bestRally} hits in a row at Crowd Rally`, { players: ids(all), emoji: '🔥' });
  }
}

vn.onReact(emoji => {
  confettiRain(REACT_COLORS[emoji] ?? vn.palette, 24);
  if (emoji !== '👎') for (const k of SIDES) teams[k].cheer = Math.min(1, teams[k].cheer + 0.25);   // a Meh gets no cheer
  if (emoji === '🔥' || emoji === '🤯') surgeT = SURGE_TIME;
});

// Keep the teams within one player of each other when people leave.
function rebalance() {
  for (;;) {
    const L = presentIn('L'), R = presentIn('R');
    if (Math.abs(L.length - R.length) < 2) return;
    const big = L.length > R.length ? L : R;
    const m = big.reduce((a, b) => (b.seq > a.seq ? b : a));
    m.team = other(m.team);
    tell(m, 'Teams rebalanced! ');
  }
}

function phoneText(m) {
  const t = teams[m.team];
  return `You're on TEAM ${t.name} ${t.arrow} · LEFT ${teams.L.score}–${teams.R.score} RIGHT · Boost ${t.cooldown > 0 ? 'charging' : 'ready'}`;
}

function tell(m, prefix = '') {
  const text = prefix + phoneText(m);
  if (text === m.text) return;
  m.text = text;
  vn.toPhone(m.p.id, { text });
}
const tellTeam = k => { for (const m of teamOf(k)) tell(m); };
const tellAll = () => { for (const m of members.values()) tell(m); };

function boost(t, who) {
  if (t.cooldown > 0 || ending) return;
  t.boostT = BOOST_TIME;
  t.cooldown = BOOST_COOLDOWN;
  t.booster = who;
  t.boosterT = 2.2;
  sfx.boost(t);
  tellTeam(t.key);
}

function resetMatch() {
  for (const t of Object.values(teams)) { t.score = 0; t.behind = 0; t.pop = 0; t.boostT = 0; t.cooldown = 0; }
  bestRally = 0;
  balls.forEach((b, i) => serve(b, i % 2 ? 1 : -1, 1.6 + i * 0.35));
}

function kickOff() {
  mode = 'live';
  resetMatch();
  showBanner('KICK-OFF!', 'Every stick on your team counts', '#ffffff');
  sfx.whistle();
  tellAll();
}

function toDemo() {
  mode = 'demo';
  resetMatch();
}

// ---- balls -----------------------------------------------------------------
const balls = [];
let bestRally = 0;
let surgeT = 0;

function serve(b, dir, wait = 1.1) {
  b.x = CW / 2;
  b.y = CH / 2 + (rand() - 0.5) * 30;
  b.vx = 0; b.vy = 0;
  b.speed = SERVE_SPEED;
  b.hits = 0;
  b.wait = wait;
  b.waitTotal = wait;
  b.dir = dir;
  b.trail = [];
}

function launch(b) {
  const ang = (rand() - 0.5) * 0.9;
  b.vx = Math.cos(ang) * b.speed * b.dir;
  b.vy = Math.sin(ang) * b.speed;
  const target = teams[b.dir > 0 ? 'R' : 'L'];
  target.aiErr = aiError(target, b.speed);
}

function fitBallCount() {
  const present = [...members.values()].filter(isPresent).length;
  const want = Math.min(MAX_BALLS, 1 + Math.floor(present / PLAYERS_PER_EXTRA_BALL));
  const live = balls.filter(b => !b.retire);
  for (const b of balls) if (b.retire && live.length < want) { b.retire = false; live.push(b); }
  let added = 0;
  while (live.length < want) {
    const b = { retire: false, dead: false };
    serve(b, balls.length % 2 ? 1 : -1, 1.4);
    balls.push(b);
    live.push(b);
    added++;
  }
  if (added && mode === 'live' && balls.length > 1) showBanner(`${balls.length} BALLS!`, 'The crowd keeps growing', '#ffd23f');
  // Too many: extras leave the next time they go out (or now, if they're waiting to serve).
  for (let i = live.length - 1; i >= want; i--) {
    live[i].retire = true;
    if (live[i].wait > 0) live[i].dead = true;
  }
  for (let i = balls.length - 1; i >= 0; i--) if (balls[i].dead) balls.splice(i, 1);
}

function moveBall(b, dt) {
  if (b.wait > 0) {
    b.wait -= dt;
    if (b.wait <= 0) launch(b);
    return;
  }
  const n = Math.max(1, Math.ceil(b.speed * dt));   // ≤ 1 unit per substep, so nothing tunnels
  const h = dt / n;
  for (let i = 0; i < n; i++) {
    const px = b.x;
    b.x += b.vx * h;
    b.y += b.vy * h;
    if (b.y < BALL_R) { b.y = 2 * BALL_R - b.y; b.vy = Math.abs(b.vy); sfx.wall(); }
    else if (b.y > CH - BALL_R) { b.y = 2 * (CH - BALL_R) - b.y; b.vy = -Math.abs(b.vy); sfx.wall(); }
    for (const k of SIDES) hitPaddle(b, teams[k], px);
    if (b.x < -3) return goal(b, 'R');
    if (b.x > CW + 3) return goal(b, 'L');
  }
  b.trail.push(b.x, b.y);
  if (b.trail.length > 28) b.trail.splice(0, 2);
}

function hitPaddle(b, t, px) {
  if (Math.sign(b.vx) !== -t.dir) return;           // moving away from this paddle
  const edge = b.x - t.dir * BALL_R;                // the ball's leading edge
  const was = px - t.dir * BALL_R;
  if (!((was - t.face) * t.dir >= 0 && (edge - t.face) * t.dir < 0)) return;   // didn't cross the face
  const off = (b.y - t.y) / (t.len / 2 + BALL_R);
  if (Math.abs(off) > 1) return;
  b.x = t.face + t.dir * BALL_R;
  b.hits++;
  b.speed = Math.min(MAX_SPEED, b.speed * SPEEDUP);
  // where it hits the paddle sets the angle; a moving paddle adds a little spin
  let vx = Math.cos(off) * t.dir;
  let vy = Math.sin(off) + (t.vy / PADDLE_SPEED) * 0.3;
  const len = Math.hypot(vx, vy);
  vx /= len; vy /= len;
  if (Math.abs(vx) < 0.5) { vx = 0.5 * t.dir; vy = Math.sign(vy || 1) * Math.sqrt(0.75); }
  b.vx = vx * b.speed;
  b.vy = vy * b.speed;
  t.flash = 1;
  const o = teams[other(t.key)];
  o.aiErr = aiError(o, b.speed);
  bestRally = Math.max(bestRally, b.hits);
  t.cheer = Math.min(1, t.cheer + 0.1);
  sparkBurst(b.x, b.y, t.color, 8 + Math.min(16, b.hits));
  sfx.hit(b);
}

function goal(b, scorer) {
  const s = teams[scorer], loser = teams[other(scorer)];
  s.score++;
  loser.behind = Math.max(loser.behind, s.score - loser.score);
  s.pop = 1;
  s.cheer = 1;
  loser.goalFlash = 1;
  shake = 0.45;
  bestRally = Math.max(bestRally, b.hits);
  confettiBurst(loser, s);
  floaters.push({ x: loser.key === 'L' ? 26 : CW - 26, y: clamp(b.y, 12, CH - 12), text: `+1 ${s.name}`, color: s.color, t: 0 });
  if (b.hits >= 8) showBanner(`${b.hits}-HIT RALLY!`, `Point to TEAM ${s.name} ${s.arrow}`, s.color);
  sfx.goal();
  if (b.retire) b.dead = true;
  else serve(b, -loser.dir);   // serve towards the side that conceded
  tellAll();
}

// ---- autopilot -------------------------------------------------------------
// Reflect y back into the court, as the walls would.
function fold(y) {
  const lo = BALL_R, span = CH - 2 * BALL_R;
  let v = (y - lo) % (2 * span);
  if (v < 0) v += 2 * span;
  return lo + (v > span ? 2 * span - v : v);
}

// The faster the ball, the sloppier the autopilot, so demo rallies end.
function aiError(t, speed) {
  return (rand() - 0.5) * t.len * (0.55 + 1.5 * (speed / MAX_SPEED));
}

function autopilot(t) {
  let best = null, when = Infinity;
  for (const b of balls) {
    if (b.dead || b.wait > 0 || Math.sign(b.vx) !== -t.dir) continue;
    const time = (t.face - b.x) / b.vx;
    if (time >= 0 && time < when) { when = time; best = b; }
  }
  let target = CH / 2;
  if (best) {
    const hit = fold(best.y + best.vy * when);
    target = hit + t.aiErr;
    if (when > 1.5) target = CH / 2 + (target - CH / 2) * 0.4;   // lazy until it's close
    if (when < 0.45 && t.cooldown === 0 && Math.abs(hit - t.y) > t.len * 0.45 && rand() < 0.04) boost(t, 'Autopilot');
  }
  const d = target - t.y;
  return Math.abs(d) < 1 ? 0 : clamp(d / 8, -1, 1) * AI_SPEED;
}

// ---- simulation ------------------------------------------------------------
function steer(t, dt) {
  const active = teamOf(t.key).filter(isActive);
  t.ai = active.length === 0;
  const u = t.ai ? autopilot(t) : active.reduce((s, m) => s + m.y, 0) / active.length;
  t.u += (u - t.u) * Math.min(1, dt * 18);
  t.vy = t.u * PADDLE_SPEED;
  const charging = t.cooldown > 0;
  t.boostT = Math.max(0, t.boostT - dt);
  t.cooldown = Math.max(0, t.cooldown - dt);
  t.boosterT = Math.max(0, t.boosterT - dt);
  if (charging && t.cooldown === 0) tellTeam(t.key);
  const size = presentIn(t.key).length;
  const len = (PADDLE_LEN + PADDLE_PER_PLAYER * clamp(size - 1, 0, PADDLE_MAX_BONUS)) * (t.boostT > 0 ? BOOST_SCALE : 1);
  t.len += (len - t.len) * Math.min(1, dt * 12);
  t.y = clamp(t.y + t.vy * dt, t.len / 2, CH - t.len / 2);
  t.flash = Math.max(0, t.flash - dt * 3);
  t.pop = Math.max(0, t.pop - dt * 2.5);
  t.goalFlash = Math.max(0, t.goalFlash - dt * 1.6);
  const calm = mode === 'live' ? 0.22 : 0.14;
  t.cheer += (calm - t.cheer) * Math.min(1, dt * 0.7);
}

let nextCount = 1;
function update(dt) {
  T += dt;
  if (T > nextCount) { nextCount = T + 1; fitBallCount(); }
  surgeT = Math.max(0, surgeT - dt);
  shake = Math.max(0, shake - dt);
  for (const k of SIDES) steer(teams[k], dt);
  if (!ending) {
    const bdt = dt * (surgeT > 0 ? SURGE : 1);
    for (const b of balls) if (!b.dead) moveBall(b, bdt);
    for (let i = balls.length - 1; i >= 0; i--) if (balls[i].dead) balls.splice(i, 1);
  }
  updateSparks(dt);
  updateConfetti(dt);
  if (banner) banner.t += dt;
  for (const f of floaters) f.t += dt;
  while (floaters.length && floaters[0].t > 1.4) floaters.shift();
}

// ---- effects ---------------------------------------------------------------
let shake = 0;
let banner = null;
const floaters = [];   // "+1" pops at the goal mouth
function showBanner(text, sub, color, life = 1.7) { banner = { text, sub, color, t: 0, life }; }

const sparks = [];   // court units
function sparkBurst(x, y, color, n) {
  for (let i = 0; i < n; i++) {
    const a = rand() * TAU, s = 15 + rand() * 45;
    sparks.push({ x, y, vx: Math.cos(a) * s, vy: Math.sin(a) * s, life: 0.25 + rand() * 0.3, color });
  }
  if (sparks.length > 400) sparks.splice(0, sparks.length - 400);
}
function updateSparks(dt) {
  for (const s of sparks) { s.x += s.vx * dt; s.y += s.vy * dt; s.vx *= 0.9; s.vy *= 0.9; s.life -= dt; }
  for (let i = sparks.length - 1; i >= 0; i--) if (sparks[i].life <= 0) sparks.splice(i, 1);
}

const REACT_COLORS = {
  '🔥': ['#ff6a00', '#ffd23f', '#ff3b3b'], '😂': ['#ffd23f', '#fff3a0', '#ffffff'],
  '🤯': ['#c77dff', '#ff6bcb', '#ffd23f'], '❤️': ['#ff4f8b', '#ff9fb8', '#ffffff'],
  '👏': ['#ffd23f', '#ffffff', '#ffb347'], '😱': ['#38bdf8', '#e0f2fe', '#a5b4fc'],
  '💀': ['#f8fafc', '#94a3b8', '#cbd5e1'], '😍': ['#ff4f8b', '#ffd23f', '#ff9fb8'],
  '👍': ['#4ce08a', '#ffd23f', '#ffffff'], '👎': ['#64748b', '#94a3b8', '#475569'],
};
const confetti = [];   // screen pixels
function addConfetti(x, y, vx, vy, color) {
  confetti.push({ x, y, vx, vy, color, rot: rand() * TAU, vr: (rand() - 0.5) * 14, w: 6 + rand() * 6, h: 3 + rand() * 4, life: 2.4 + rand() * 1.4, seed: rand() * 10 });
}
function confettiBurst(loser, scorer) {
  const L = layout();
  const ex = loser.key === 'L' ? L.court.x : L.court.x + L.court.w;
  const colors = [scorer.color, '#ffffff', '#ffd23f'];
  for (let i = 0; i < 90; i++) {
    const y = L.court.y + rand() * L.court.h;
    const sp = (250 + rand() * 650) * L.k;
    addConfetti(ex, y, loser.dir * sp * (0.4 + rand() * 0.6), -sp * (0.3 + rand() * 0.8), colors[i % 3]);
  }
  trimConfetti();
}
function confettiRain(colors, n) {
  const L = layout();
  const x0 = L.court.x + rand() * L.court.w;
  for (let i = 0; i < n; i++) {
    addConfetti(x0 + (rand() - 0.5) * 220 * L.k, L.court.y - rand() * 40 * L.k, (rand() - 0.5) * 300 * L.k, -rand() * 300 * L.k, colors[i % colors.length]);
  }
  trimConfetti();
}
function trimConfetti() { if (confetti.length > 700) confetti.splice(0, confetti.length - 700); }
function updateConfetti(dt) {
  const g = 700 * (L ? L.k : 1);
  for (const p of confetti) {
    p.vy += g * dt;
    p.vx *= 1 - 1.2 * dt;
    p.vy *= 1 - 1.2 * dt;
    p.x += (p.vx + Math.sin(T * 4 + p.seed) * 30) * dt;
    p.y += p.vy * dt;
    p.rot += p.vr * dt;
    p.life -= dt;
  }
  for (let i = confetti.length - 1; i >= 0; i--) if (confetti[i].life <= 0) confetti.splice(i, 1);
}

// ---- sound -----------------------------------------------------------------
let noise = null;
const level = () => (muted ? 0 : mode === 'demo' ? 0.45 : 1);
const sfx = {
  hit(b) {
    const g = level();
    if (g) vn.tone(300 * Math.pow(2, Math.min(b.hits, 20) / 12), 0.07, { type: 'square', gain: 0.05 * g });
  },
  wall() {
    const g = level();
    if (g) vn.tone(150, 0.05, { type: 'triangle', gain: 0.06 * g });
  },
  boost(t) {
    const g = level();
    if (g) vn.tone(t.key === 'L' ? 260 : 330, 0.3, { type: 'sawtooth', gain: 0.04 * g, slide: 1000 });
  },
  whistle() {
    const g = level();
    if (!g) return;
    vn.tone(1900, 0.12, { type: 'sine', gain: 0.06 * g });
    vn.tone(1900, 0.3, { type: 'sine', gain: 0.06 * g, when: 0.16 });
  },
  goal() {
    const g = level();
    if (!g) return;
    [523, 659, 784, 1047].forEach((f, i) => vn.tone(f, 0.16, { type: 'square', gain: 0.045 * g, when: i * 0.08 }));
    roar(g);
  },
};

// A burst of filtered noise: the crowd going up.
function roar(g) {
  const ac = vn.audio();
  if (!noise) {
    noise = ac.createBuffer(1, ac.sampleRate * 2, ac.sampleRate);
    const d = noise.getChannelData(0);
    for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
  }
  const src = ac.createBufferSource();
  src.buffer = noise;
  const bp = ac.createBiquadFilter();
  bp.type = 'bandpass';
  bp.frequency.value = 850;
  bp.Q.value = 0.6;
  const gain = ac.createGain();
  const t0 = ac.currentTime;
  gain.gain.setValueAtTime(0.0001, t0);
  gain.gain.exponentialRampToValueAtTime(0.08 * g, t0 + 0.15);
  gain.gain.exponentialRampToValueAtTime(0.0001, t0 + 1.5);
  src.connect(bp).connect(gain).connect(ac.destination);
  src.start(t0);
  src.stop(t0 + 1.6);
}

// ---- layout & the static arena ---------------------------------------------
let L = null;
const bg = document.createElement('canvas');

function layout() {
  const W = c.width, H = c.height;
  if (L && L.W === W && L.H === H && L.dpr === c.dpr) return L;
  const k = Math.min(H / 1080, W / 1920);
  const side = Math.max(W * 0.14, 120);
  const top = H * 0.19, bottom = H * 0.86;
  const availW = W - 2 * side - W * 0.02, availH = bottom - top;
  const s = Math.min(availW / CW, availH / CH);
  const w = CW * s, h = CH * s;
  L = { W, H, dpr: c.dpr, k, side, s, court: { x: (W - w) / 2, y: top + (availH - h) / 2, w, h } };
  L.fans = buildFans(L);
  renderArena(L);
  nameCache.clear();
  return L;
}

function buildFans(L) {
  const { x, y, w, h } = L.court;
  const fans = [];
  const r = Math.max(2.5, 6.5 * L.k);
  const rows = [
    { y: y - 0.072 * L.H, back: true }, { y: y - 0.044 * L.H, back: false },
    { y: y + h + 0.06 * L.H, back: false }, { y: y + h + 0.088 * L.H, back: true },
  ];
  for (const row of rows) {
    const n = Math.floor(w / (r * 3.3));
    for (let i = 0; i < n; i++) {
      const fx = x + (i + 0.5 + (row.back ? 0.5 : 0)) * (w / n) + (rand() - 0.5) * r;
      if (row.back && i === n - 1) continue;
      const side = fx < L.W / 2 ? 'L' : 'R';
      const hue = teams[side].hue + (rand() - 0.5) * 30;
      const light = (row.back ? 26 : 38) + rand() * 22;
      fans.push({ x: fx, y: row.y, r: r * (row.back ? 0.85 : 1), side, phase: rand() * TAU, color: `hsl(${hue.toFixed(0)},70%,${light.toFixed(0)}%)` });
    }
  }
  return fans;
}

function renderArena(L) {
  const { W, H, dpr, k, s } = L;
  const { x, y, w, h } = L.court;
  bg.width = Math.round(W * dpr);
  bg.height = Math.round(H * dpr);
  const g = bg.getContext('2d');
  g.setTransform(dpr, 0, 0, dpr, 0, 0);

  let gr = g.createLinearGradient(0, 0, 0, H);
  gr.addColorStop(0, '#0c0d2e');
  gr.addColorStop(0.55, '#080921');
  gr.addColorStop(1, '#04050f');
  g.fillStyle = gr;
  g.fillRect(0, 0, W, H);

  // floodlight pools from the roof
  for (const fx of [0.1, 0.5, 0.9]) {
    const cx = W * fx, cy = -H * 0.3;
    gr = g.createRadialGradient(cx, cy, 0, cx, cy, H * 1.15);
    gr.addColorStop(0, 'rgba(150,165,255,0.15)');
    gr.addColorStop(1, 'rgba(150,165,255,0)');
    g.fillStyle = gr;
    g.fillRect(0, 0, W, H);
  }

  // stands behind the fans
  g.fillStyle = 'rgba(255,255,255,0.03)';
  g.beginPath(); g.roundRect(x - 24 * k, y - 0.098 * H, w + 48 * k, 0.07 * H, 12 * k); g.fill();
  g.beginPath(); g.roundRect(x - 24 * k, y + h + 0.03 * H, w + 48 * k, 0.07 * H, 12 * k); g.fill();

  // apron glow around the court
  g.save();
  g.shadowColor = 'rgba(120,110,255,0.55)';
  g.shadowBlur = 40 * k;
  g.fillStyle = '#0d0e2c';
  g.fillRect(x - 6 * k, y - 6 * k, w + 12 * k, h + 12 * k);
  g.restore();

  // the floor: tinted towards each team's end, with board stripes and a sheen
  gr = g.createLinearGradient(x, 0, x + w, 0);
  gr.addColorStop(0, '#300d30');
  gr.addColorStop(0.5, '#13153d');
  gr.addColorStop(1, '#06283a');
  g.fillStyle = gr;
  g.fillRect(x, y, w, h);
  const boards = 20;
  g.fillStyle = 'rgba(255,255,255,0.022)';
  for (let i = 0; i < boards; i += 2) g.fillRect(x + (i * w) / boards, y, w / boards, h);
  gr = g.createLinearGradient(x, y, x + w * 0.7, y + h);
  gr.addColorStop(0, 'rgba(255,255,255,0.07)');
  gr.addColorStop(0.45, 'rgba(255,255,255,0)');
  g.fillStyle = gr;
  g.fillRect(x, y, w, h);
  // hex mesh in the middle third
  g.strokeStyle = 'rgba(255,255,255,0.035)';
  g.lineWidth = 1;
  const hr = 3.2 * s;
  for (let row = 0, hy = y + hr; hy < y + h; row++, hy += hr * 1.5) {
    for (let hx = x + w * 0.34 + (row % 2) * hr * 0.866; hx < x + w * 0.66; hx += hr * 1.732) {
      g.beginPath();
      for (let i = 0; i < 6; i++) {
        const a = Math.PI / 6 + (i * Math.PI) / 3;
        g.lineTo(hx + Math.cos(a) * hr, hy + Math.sin(a) * hr);
      }
      g.closePath();
      g.stroke();
    }
  }

  // crest in the centre circle
  g.save();
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  g.fillStyle = 'rgba(255,255,255,0.07)';
  g.font = `900 ${5.2 * s}px ${FONT}`;
  g.fillText('CROWD', x + w / 2, y + h / 2 - 2.6 * s);
  g.fillText('RALLY', x + w / 2, y + h / 2 + 2.9 * s);
  g.restore();

  // neon lines
  const neon = (path, color, width) => {
    for (const [mul, a] of [[5, 0.09], [2.5, 0.2], [1, 1]]) {
      g.globalAlpha = a;
      g.strokeStyle = color;
      g.lineWidth = width * mul;
      g.beginPath();
      path();
      g.stroke();
    }
    g.globalAlpha = 1;
  };
  const lw = Math.max(1.2, 2.2 * k);
  const line = '#d9d5ff';
  neon(() => { g.moveTo(x, y); g.lineTo(x + w, y); g.moveTo(x, y + h); g.lineTo(x + w, y + h); }, line, lw);
  g.setLineDash([9 * k, 9 * k]);
  neon(() => { g.moveTo(x + w / 2, y); g.lineTo(x + w / 2, y + h); }, line, lw * 0.8);
  g.setLineDash([]);
  neon(() => g.arc(x + w / 2, y + h / 2, 12 * s, 0, TAU), line, lw * 0.8);
  for (const t of Object.values(teams)) {
    const ex = t.key === 'L' ? x : x + w;
    const a0 = t.key === 'L' ? -Math.PI / 2 : Math.PI / 2;
    g.fillStyle = `rgba(${t.rgb},0.08)`;
    g.beginPath(); g.arc(ex, y + h / 2, 20 * s, a0, a0 + Math.PI); g.fill();
    neon(() => g.arc(ex, y + h / 2, 20 * s, a0, a0 + Math.PI), t.color, lw * 0.8);
    neon(() => { g.moveTo(ex, y); g.lineTo(ex, y + h); }, t.color, lw * 1.5);
    // corner posts
    for (const cy of [y, y + h]) {
      g.fillStyle = t.color;
      g.beginPath(); g.arc(ex, cy, 4 * k, 0, TAU); g.fill();
    }
  }
}

// ---- drawing ---------------------------------------------------------------
const nameCache = new Map();
function fitName(name, maxW) {
  const key = `${ctx.font}|${maxW | 0}|${name}`;
  let out = nameCache.get(key);
  if (out !== undefined) return out;
  out = name;
  if (ctx.measureText(out).width > maxW) {
    while (out.length > 1 && ctx.measureText(`${out}…`).width > maxW) out = out.slice(0, -1);
    out += '…';
  }
  if (nameCache.size > 500) nameCache.clear();
  nameCache.set(key, out);
  return out;
}

function heatRGB(b) {
  const h = clamp((b.speed - SERVE_SPEED) / (MAX_SPEED - SERVE_SPEED), 0, 1);
  const stops = [[232, 240, 255], [255, 226, 90], [255, 140, 40], [255, 60, 170]];
  const f = h * (stops.length - 1), i = Math.min(stops.length - 2, Math.floor(f)), u = f - i;
  return stops[i].map((v, j) => Math.round(v + (stops[i + 1][j] - v) * u)).join(',');
}

function drawFans(L) {
  for (const f of L.fans) {
    const ex = teams[f.side].cheer;
    const bob = Math.abs(Math.sin(T * (5 + ex * 6) + f.phase)) * ex * f.r * 1.8;
    const y = f.y - bob;
    ctx.fillStyle = f.color;
    ctx.beginPath();
    ctx.arc(f.x, y - f.r * 1.25, f.r, 0, TAU);
    ctx.fill();
    ctx.beginPath();
    ctx.roundRect(f.x - f.r * 1.15, y - f.r * 0.15, f.r * 2.3, f.r * 1.8, f.r * 0.7);
    ctx.fill();
    if (ex > 0.55) {   // arms up
      ctx.strokeStyle = f.color;
      ctx.lineWidth = f.r * 0.45;
      ctx.beginPath();
      ctx.moveTo(f.x - f.r * 0.9, y + f.r * 0.1); ctx.lineTo(f.x - f.r * 1.5, y - f.r * 2.2);
      ctx.moveTo(f.x + f.r * 0.9, y + f.r * 0.1); ctx.lineTo(f.x + f.r * 1.5, y - f.r * 2.2);
      ctx.stroke();
    }
  }
}

// LED ad boards along the long sides, scrolling.
function drawBoards(L) {
  const { x, y, w, h } = L.court;
  const bh = 0.02 * L.H;
  const text = mode === 'demo'
    ? 'CROWD RALLY ✦ DEMO MATCH ✦ JOIN ON YOUR PHONE TO TAKE A PADDLE ✦ EVERY STICK COUNTS ✦ '
    : `CROWD RALLY ✦ BEST RALLY ${bestRally} ✦ PULL TOGETHER ✦ LEFT ${teams.L.score} – ${teams.R.score} RIGHT ✦ EVERY STICK COUNTS ✦ `;
  ctx.font = `800 ${bh * 0.72}px ${FONT}`;
  ctx.textBaseline = 'middle';
  ctx.textAlign = 'left';
  const tw = ctx.measureText(text).width;
  [[y - bh - 0.009 * L.H, 1], [y + h + 0.009 * L.H, -1]].forEach(([by, dir]) => {
    ctx.save();
    ctx.beginPath();
    ctx.rect(x, by, w, bh);
    ctx.clip();
    ctx.fillStyle = '#0a0a1c';
    ctx.fillRect(x, by, w, bh);
    ctx.fillStyle = surgeT > 0 ? '#ff8a3d' : '#ffcf5a';
    let off = ((T * 70 * L.k * dir) % tw + tw) % tw;
    for (let tx = x - off; tx < x + w; tx += tw) ctx.fillText(text, tx, by + bh / 2);
    ctx.restore();
  });
}

function drawCourt() {
  // goal flashes at the end that just conceded, in the scorer's colour
  for (const t of Object.values(teams)) {
    if (t.goalFlash <= 0) continue;
    const s = teams[other(t.key)];
    const ex = t.key === 'L' ? 0 : CW;
    const gr = ctx.createLinearGradient(ex, 0, ex + t.dir * 40, 0);
    gr.addColorStop(0, `rgba(${s.rgb},${0.55 * t.goalFlash})`);
    gr.addColorStop(1, `rgba(${s.rgb},0)`);
    ctx.fillStyle = gr;
    ctx.fillRect(Math.min(ex, ex + t.dir * 40), 0, 40, CH);
  }
  for (const t of Object.values(teams)) drawPaddle(t);
  for (const b of balls) drawBall(b);
  ctx.globalCompositeOperation = 'lighter';
  for (const s of sparks) {
    ctx.globalAlpha = Math.min(1, s.life * 3);
    ctx.fillStyle = s.color;
    ctx.fillRect(s.x - 0.3, s.y - 0.3, 0.6, 0.6);
  }
  ctx.globalAlpha = 1;
  ctx.globalCompositeOperation = 'source-over';
}

function drawPaddle(t) {
  const top = t.y - t.len / 2;
  const back = t.x - t.dir * (PADDLE_W / 2 + 0.9);   // the rail behind the paddle
  ctx.strokeStyle = `rgba(${t.rgb},0.2)`;
  ctx.lineWidth = 0.25;
  ctx.beginPath(); ctx.moveTo(back, 1); ctx.lineTo(back, CH - 1); ctx.stroke();

  // glow
  const boosted = t.boostT > 0;
  const glow = 0.3 + t.flash * 0.5 + (boosted ? 0.35 : 0);
  ctx.globalCompositeOperation = 'lighter';
  ctx.fillStyle = `rgba(${t.rgb},${glow * 0.3})`;
  ctx.beginPath(); ctx.roundRect(t.x - PADDLE_W / 2 - 1.8, top - 1.8, PADDLE_W + 3.6, t.len + 3.6, 2.8); ctx.fill();
  ctx.fillStyle = `rgba(${t.rgb},${glow * 0.45})`;
  ctx.beginPath(); ctx.roundRect(t.x - PADDLE_W / 2 - 0.8, top - 0.8, PADDLE_W + 1.6, t.len + 1.6, 1.9); ctx.fill();
  ctx.globalCompositeOperation = 'source-over';

  // body + bright core
  ctx.fillStyle = t.color;
  ctx.beginPath(); ctx.roundRect(t.x - PADDLE_W / 2, top, PADDLE_W, t.len, 1.2); ctx.fill();
  ctx.fillStyle = `rgba(255,255,255,${0.5 + t.flash * 0.5})`;
  ctx.beginPath(); ctx.roundRect(t.x - 0.35, top + 0.9, 0.7, t.len - 1.8, 0.35); ctx.fill();
  if (boosted) {
    ctx.strokeStyle = `rgba(255,255,255,${0.5 + 0.5 * Math.sin(T * 30)})`;
    ctx.lineWidth = 0.35;
    ctx.beginPath(); ctx.roundRect(t.x - PADDLE_W / 2 - 1.1, top - 1.1, PADDLE_W + 2.2, t.len + 2.2, 2); ctx.stroke();
  }

  // every team member's stick, as a tick on the paddle's back edge
  for (const m of teamOf(t.key)) {
    const ty = t.y + m.y * (t.len / 2 - 0.4);
    ctx.globalAlpha = isActive(m) ? 1 : 0.28;
    ctx.strokeStyle = m.p.color;
    ctx.lineWidth = 0.55;
    ctx.beginPath(); ctx.moveTo(back + t.dir * 0.3, ty); ctx.lineTo(back - t.dir * 2.6, ty); ctx.stroke();
    ctx.fillStyle = m.p.color;
    ctx.beginPath(); ctx.arc(back - t.dir * 2.6, ty, 0.45, 0, TAU); ctx.fill();
  }
  ctx.globalAlpha = 1;

  // the team's net push: a chevron on the paddle's front
  if (Math.abs(t.u) > 0.1) {
    const d = Math.sign(t.u), fx = t.x + t.dir * (PADDLE_W / 2 + 1.4), fy = t.y + d * Math.min(t.len / 2 - 1, Math.abs(t.u) * t.len / 2);
    ctx.fillStyle = 'rgba(255,255,255,0.85)';
    ctx.beginPath();
    ctx.moveTo(fx - 0.9, fy - d * 0.6); ctx.lineTo(fx, fy + d * 0.7); ctx.lineTo(fx + 0.9, fy - d * 0.6);
    ctx.closePath(); ctx.fill();
  }
}

function drawBall(b) {
  const col = heatRGB(b);
  if (b.wait > 0) {
    // waiting to serve: a ring that closes, then go
    const f = 1 - b.wait / b.waitTotal;
    ctx.strokeStyle = `rgba(${col},0.8)`;
    ctx.lineWidth = 0.4;
    ctx.beginPath(); ctx.arc(b.x, b.y, BALL_R * 2.6, -Math.PI / 2, -Math.PI / 2 + f * TAU); ctx.stroke();
    ctx.globalAlpha = 0.5 + 0.5 * Math.abs(Math.sin(T * 8));
  }
  ctx.globalCompositeOperation = 'lighter';
  const tr = b.trail;
  for (let i = 0; i < tr.length; i += 2) {
    const a = (i + 2) / tr.length;
    ctx.fillStyle = `rgba(${col},${a * 0.3})`;
    ctx.beginPath(); ctx.arc(tr[i], tr[i + 1], BALL_R * (0.35 + a * 0.6), 0, TAU); ctx.fill();
  }
  const gr = ctx.createRadialGradient(b.x, b.y, 0, b.x, b.y, BALL_R * 4.5);
  gr.addColorStop(0, `rgba(${col},0.6)`);
  gr.addColorStop(1, `rgba(${col},0)`);
  ctx.fillStyle = gr;
  ctx.beginPath(); ctx.arc(b.x, b.y, BALL_R * 4.5, 0, TAU); ctx.fill();
  ctx.globalCompositeOperation = 'source-over';
  ctx.fillStyle = `rgb(${col})`;
  ctx.beginPath(); ctx.arc(b.x, b.y, BALL_R, 0, TAU); ctx.fill();
  ctx.fillStyle = '#ffffff';
  ctx.beginPath(); ctx.arc(b.x - BALL_R * 0.25, b.y - BALL_R * 0.25, BALL_R * 0.5, 0, TAU); ctx.fill();
  ctx.globalAlpha = 1;
}

function drawBoosterTags(L) {
  for (const t of Object.values(teams)) {
    if (t.boosterT <= 0) continue;
    const sx = L.court.x + (t.x + t.dir * 5) * L.s;
    const sy = L.court.y + (t.y - t.len / 2 - 3) * L.s;
    ctx.globalAlpha = Math.min(1, t.boosterT * 2);
    ctx.font = `800 ${20 * L.k}px ${FONT}`;
    ctx.textAlign = t.key === 'L' ? 'left' : 'right';
    ctx.textBaseline = 'middle';
    ctx.fillStyle = '#ffffff';
    ctx.fillText(`⚡ BOOST · ${t.booster}`, sx, Math.max(L.court.y + 14 * L.k, sy));
    ctx.globalAlpha = 1;
  }
}

function drawFloaters(L) {
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.lineJoin = 'round';
  for (const f of floaters) {
    const sx = L.court.x + f.x * L.s, sy = L.court.y + (f.y - f.t * 9) * L.s;
    const pop = 1 + 0.5 * Math.max(0, 1 - f.t * 5);
    ctx.globalAlpha = Math.min(1, (1.4 - f.t) * 2.5);
    ctx.font = `900 ${46 * L.k * pop}px ${FONT}`;
    ctx.lineWidth = 7 * L.k;
    ctx.strokeStyle = 'rgba(5,6,26,0.85)';
    ctx.strokeText(f.text, sx, sy);
    ctx.fillStyle = f.color;
    ctx.fillText(f.text, sx, sy);
  }
  ctx.globalAlpha = 1;
}

function drawBanner(L) {
  if (!banner || banner.t > banner.life) return;
  const { t, life } = banner;
  const a = Math.min(1, t * 8, (life - t) * 3);
  const sc = 1 + 0.25 * Math.max(0, 1 - t * 6);
  const cx = L.court.x + L.court.w / 2, cy = L.court.y + L.court.h * 0.5;
  ctx.save();
  ctx.globalAlpha = a;
  ctx.translate(cx, cy);
  ctx.scale(sc, sc);
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.font = `900 ${78 * L.k}px ${FONT}`;
  ctx.lineWidth = 10 * L.k;
  ctx.strokeStyle = 'rgba(5,6,26,0.85)';
  ctx.lineJoin = 'round';
  ctx.strokeText(banner.text, 0, 0);
  ctx.fillStyle = banner.color;
  ctx.fillText(banner.text, 0, 0);
  if (banner.sub) {
    ctx.font = `700 ${30 * L.k}px ${FONT}`;
    ctx.lineWidth = 6 * L.k;
    ctx.strokeText(banner.sub, 0, 62 * L.k);
    ctx.fillStyle = '#ffffff';
    ctx.fillText(banner.sub, 0, 62 * L.k);
  }
  ctx.restore();
}

function drawScoreboard(L) {
  const { W, k } = L;
  const cx = W / 2, w = 500 * k, h = 100 * k, y = 10 * k;
  // plate with a two-team rim
  ctx.fillStyle = 'rgba(8,9,32,0.9)';
  ctx.beginPath(); ctx.roundRect(cx - w / 2, y, w, h, 20 * k); ctx.fill();
  const rim = ctx.createLinearGradient(cx - w / 2, 0, cx + w / 2, 0);
  rim.addColorStop(0, teams.L.color);
  rim.addColorStop(0.5, 'rgba(255,255,255,0.25)');
  rim.addColorStop(1, teams.R.color);
  ctx.strokeStyle = rim;
  ctx.lineWidth = 2.5 * k;
  ctx.stroke();

  ctx.textAlign = 'center';
  ctx.textBaseline = 'alphabetic';
  for (const t of Object.values(teams)) {
    const tx = cx - t.dir * w * 0.31;
    ctx.font = `800 ${15 * k}px ${FONT}`;
    ctx.fillStyle = t.color;
    ctx.fillText(t.key === 'L' ? '⬅ LEFT' : 'RIGHT ➡', tx, y + 25 * k);
    ctx.save();
    ctx.translate(tx, y + 84 * k);
    const sc = 1 + t.pop * 0.4;
    ctx.scale(sc, sc);
    ctx.font = `900 ${60 * k}px ${FONT}`;
    ctx.fillStyle = t.pop > 0 ? '#ffffff' : t.color;
    ctx.fillText(String(t.score), 0, 0);
    ctx.restore();
  }

  // centre: the clock, or what's going on
  const left = vn.timeLeft();
  let clock, sub;
  if (vn.phase === 'playing' && Number.isFinite(left)) {
    const sec = Math.ceil(left);
    clock = `${Math.floor(sec / 60)}:${String(sec % 60).padStart(2, '0')}`;
    sub = mode === 'demo' ? 'DEMO' : surgeT > 0 ? '🔥 HEAT' : balls.length > 1 ? `${balls.length} BALLS` : 'LIVE';
  } else {
    // before play starts, or standalone (no clock)
    clock = mode === 'demo' ? 'DEMO' : vn.phase === 'playing' ? 'LIVE' : 'WARM-UP';
    sub = mode === 'demo' ? 'join to play' : surgeT > 0 ? '🔥 HEAT' : `${balls.length} BALL${balls.length > 1 ? 'S' : ''}`;
  }
  const urgent = vn.phase === 'playing' && left <= 10 && Number.isFinite(left);
  ctx.font = `900 ${clock.length > 5 ? 26 * k : 36 * k}px ${FONT}`;
  ctx.fillStyle = urgent && Math.sin(T * 10) > 0 ? '#ff5d5d' : '#ffffff';
  ctx.fillText(clock, cx, y + 58 * k);
  ctx.font = `800 ${14 * k}px ${FONT}`;
  ctx.fillStyle = surgeT > 0 ? '#ff8a3d' : 'rgba(255,255,255,0.6)';
  ctx.fillText(sub, cx, y + 84 * k);
}

function drawPanels(L) {
  const { W, H, k } = L;
  for (const t of Object.values(teams)) {
    const left = t.key === 'L';
    const pad = W * 0.018;
    const x = left ? pad : W - pad;
    const width = L.court.x - pad - 18 * k;
    const sgn = left ? 1 : -1;
    ctx.textAlign = left ? 'left' : 'right';
    ctx.textBaseline = 'alphabetic';

    let y = 0.06 * H;
    ctx.font = `900 ${Math.min(34 * k, width / 6.2)}px ${FONT}`;
    ctx.fillStyle = t.color;
    ctx.fillText(left ? 'TEAM LEFT ⬅' : 'TEAM RIGHT ➡', x, y);

    const ms = teamOf(t.key);
    y += 28 * k;
    ctx.font = `700 ${17 * k}px ${FONT}`;
    ctx.fillStyle = 'rgba(255,255,255,0.65)';
    const status = mode === 'demo' ? 'Autopilot · join to play' : t.ai ? (ms.length ? 'Autopilot until you move' : 'Autopilot · join to play') : `${ms.length} player${ms.length === 1 ? '' : 's'}`;
    ctx.fillText(status, x, y);

    // boost meter
    y += 18 * k;
    const bw = Math.min(width, 200 * k), bh = 8 * k;
    const bx = left ? x : x - bw;
    ctx.fillStyle = 'rgba(255,255,255,0.1)';
    ctx.beginPath(); ctx.roundRect(bx, y, bw, bh, bh / 2); ctx.fill();
    const f = t.boostT > 0 ? t.boostT / BOOST_TIME : 1 - t.cooldown / BOOST_COOLDOWN;
    ctx.fillStyle = t.boostT > 0 ? '#ffffff' : t.cooldown > 0 ? `rgba(${t.rgb},0.55)` : t.color;
    ctx.beginPath(); ctx.roundRect(left ? bx : bx + bw * (1 - f), y, bw * f, bh, bh / 2); ctx.fill();
    y += bh + 20 * k;
    ctx.font = `800 ${13 * k}px ${FONT}`;
    ctx.fillStyle = t.cooldown > 0 && t.boostT <= 0 ? 'rgba(255,255,255,0.45)' : '#ffffff';
    ctx.fillText(t.boostT > 0 ? 'BOOSTED!' : t.cooldown > 0 ? 'BOOST CHARGING' : 'BOOST READY · press A', x, y);

    // the roster, each with a mini stick meter
    const y0 = y + 22 * k, yMax = H * (left ? 0.7 : 0.68);
    if (!ms.length) continue;
    const rowH = Math.min(36 * k, (yMax - y0) / ms.length);
    const fs = rowH * 0.6;
    ctx.font = `700 ${fs}px ${FONT}`;
    ctx.textBaseline = 'middle';
    ms.sort((a, b) => a.seq - b.seq).forEach((m, i) => {
      const ry = y0 + i * rowH + rowH / 2;
      const on = isActive(m);
      ctx.globalAlpha = on ? 1 : 0.4;
      // meter: a little track with the stick's dot
      const mh = rowH * 0.78, mx = x + sgn * 4 * k;
      ctx.fillStyle = 'rgba(255,255,255,0.12)';
      ctx.beginPath(); ctx.roundRect(mx - 2.5 * k, ry - mh / 2, 5 * k, mh, 2.5 * k); ctx.fill();
      ctx.fillStyle = m.p.color;
      ctx.beginPath(); ctx.arc(mx, ry + m.y * (mh / 2 - 3 * k), Math.max(2.5, rowH * 0.16), 0, TAU); ctx.fill();
      // name
      const tag = t.boosterT > 0 && t.booster === m.p.name ? '⚡ ' : '';
      const nx = x + sgn * 16 * k;
      ctx.fillStyle = m.p.color;
      ctx.fillText(tag + fitName(m.p.name, width - 20 * k - (tag ? fs * 1.3 : 0)), nx, ry);
    });
    ctx.globalAlpha = 1;
  }
}

function drawConfetti(L) {
  const d = L.dpr;
  for (const p of confetti) {
    const cs = Math.cos(p.rot), sn = Math.sin(p.rot);
    ctx.setTransform(d * cs, d * sn, -d * sn, d * cs, d * p.x, d * p.y);
    ctx.globalAlpha = Math.min(1, p.life * 1.5);
    ctx.fillStyle = p.color;
    const hh = p.h * L.k * Math.abs(Math.cos(T * 7 + p.seed));
    ctx.fillRect(-p.w * L.k / 2, -hh / 2, p.w * L.k, hh);
  }
  ctx.setTransform(d, 0, 0, d, 0, 0);
  ctx.globalAlpha = 1;
}

function draw() {
  const L = layout();
  ctx.setTransform(L.dpr, 0, 0, L.dpr, 0, 0);
  ctx.globalAlpha = 1;
  ctx.globalCompositeOperation = 'source-over';
  ctx.fillStyle = '#05061a';
  ctx.fillRect(0, 0, L.W, L.H);
  const sh = shake * 16 * L.k;
  ctx.save();
  ctx.translate((rand() - 0.5) * sh, (rand() - 0.5) * sh);
  ctx.drawImage(bg, 0, 0, L.W, L.H);
  drawFans(L);
  drawBoards(L);
  ctx.save();
  ctx.translate(L.court.x, L.court.y);
  ctx.scale(L.s, L.s);
  drawCourt();
  ctx.restore();
  ctx.restore();
  drawBoosterTags(L);
  drawFloaters(L);
  drawBanner(L);
  drawScoreboard(L);
  drawPanels(L);
  drawConfetti(L);
}

// ---- go --------------------------------------------------------------------
fitBallCount();
layout();
vn.loop(dt => {
  update(dt);
  draw();
});
vn.ready();
