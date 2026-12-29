// Loop Racers: top-down arcade racing for 1–8, phones as controllers.
//
// The world is a fixed 1920×1080 field, scaled to fit the screen. Each race is
// on one of the tracks in tracks.js, picked with vn.random() so every
// projector shows the same one. Every car finds its nearest track sample each
// frame, which gives on/off-track, progress and checkpoint sectors.
//
// On top of the driving: boost pads, drift boosts (Brake while steering hard,
// let go to fire), slipstream, pickup crates (turbo, oil slick, shield,
// magnet, ghost) weighted towards the back of the pack, and a gentle
// rubber band so nobody is out of it.
import vn from '/sdk/vibenight.js';
import { TRACKS, buildTrack, W, H, TW, HALF, KERB, WALL, BARRIER, NSEC } from './tracks.js';

// Game decisions use vn.random(): the same sequence on every projector.
const rand = () => (vn.random ? vn.random() : Math.random());

// ---- track -------------------------------------------------------------------
// ?track=<id> forces a track (for testing); otherwise the shared dice pick one.
const forced = new URLSearchParams(location.search).get('track');
const TD = TRACKS.find(t => t.id === forced) ?? TRACKS[Math.floor(rand() * TRACKS.length) % TRACKS.length];
const T = buildTrack(TD);
const LAPS = TD.laps;
const PANEL = TD.panel;
const [MID_X, MID_Y] = TD.mid;

// ---- tuning ------------------------------------------------------------------
const CAR_L = 46, CAR_W = 24, CAR_R = 17;           // car size, bump radius
const MAXV = 560, ACCEL = 640, BRAKE = 1300, REV_ACCEL = 420, MAXREV = 190;   // ACCEL keeps 0→top speed as before
const GRASS = 0.3, GRAVEL = 0.14;                   // top speed off the tarmac, as a share of MAXV
const BOOST_GRASS = 0.75, BOOST_GRAVEL = 0.7;       // … while boosting
const GRIP_ON = 7.5, GRIP_OFF = 3.0, GRIP_DRIFT = 2.3;   // how fast sideways slide dies away
const STEER = 2.6, STEER_DRIFT = 1.55;              // rad/s at full lock; × this while drifting
const STEER_FOLLOW = 10;                            // how fast the wheels follow the stick (1/s)
// Barriers: the car is a capsule (two discs along its length) and moves in short
// slices, so it can't skip through a barrier even at boost speed in a slow frame.
const WALL_R = 13, WALL_OFF = 10;                   // disc radius, and its offset from the car's centre
const MOVE_SLICE = 8;                               // px per collision step
const WALL_BOUNCE = 0.25, WALL_SCRAPE = 0.25, WALL_ALIGN = 4;  // bounce share, speed lost scraping (1/s), nose swing along it (rad/s)
const BOOST_V = 1.4, BOOST_A = 2.4;                 // boost: top speed and thrust multipliers
const PAD_BOOST = 0.8, TURBO = 1.4;                 // seconds of boost
const DRIFT_LEVELS = [0.5, 1.2, 2.1];               // seconds of drifting for blue / orange / pink sparks
const DRIFT_BOOST = [0, 0.45, 0.8, 1.15];
const SPARK = ['#e8ecf5', '#5ad1ff', '#ffa53a', '#ff4fd8'];
const SLIP_RANGE = 210, SLIP_FULL = 0.5;            // slipstream reach (px) and time to catch the tow
const BOX_RESPAWN = 2.5, ROLL = 1.0;                // pickup crates
const FINISH_GRACE = 12;                            // seconds the rest get after the winner
const COUNTDOWN = 3, PODIUM = 3.5;
const PARTY_POINTS = [100, 80, 65, 55, 45, 40, 35, 30];   // by place

const ITEMS = {
  turbo: { name: 'Turbo', color: '#ff8a3a' },
  oil: { name: 'Oil Slick', color: '#8a7cff' },
  shield: { name: 'Shield', color: '#5ad1ff' },
  magnet: { name: 'Magnet', color: '#ff4f6a' },
  ghost: { name: 'Ghost', color: '#d9d4ff' },
};
const ITEM_KINDS = Object.keys(ITEMS);

// ---- helpers -------------------------------------------------------------------
const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));
const wrapAngle = a => Math.atan2(Math.sin(a), Math.cos(a));
const ordinal = n => n + (n % 100 >= 11 && n % 100 <= 13 ? 'th' : ['th', 'st', 'nd', 'rd'][n % 10] ?? 'th');
const fmtTime = s => `${Math.floor(s / 60)}:${(s % 60).toFixed(1).padStart(4, '0')}`;
const dist = (a, b) => Math.hypot(a.x - b.x, a.y - b.y);
const FONT = 'system-ui, -apple-system, Segoe UI, sans-serif';
function shade(hex, f) {
  const m = /^#?([0-9a-f]{6})$/i.exec(hex);
  if (!m) return hex;
  const n = parseInt(m[1], 16);
  const ch = s => clamp(Math.round(f < 0 ? s * (1 + f) : s + (255 - s) * f), 0, 255);
  return `rgb(${ch(n >> 16)}, ${ch((n >> 8) & 255)}, ${ch(n & 255)})`;
}
function roundRect(g, x, y, w, h, r) {
  g.beginPath();
  g.roundRect(x, y, w, h, r);
}

// Track record per track, kept on this projector across races.
const recordKey = `loop-racers:record:${TD.id}`;
function loadRecord() {
  try { return JSON.parse(localStorage.getItem(recordKey)) ?? null; } catch { return null; }
}
function saveRecord(r) {
  try { localStorage.setItem(recordKey, JSON.stringify(r)); } catch { /* storage is optional */ }
}
let record = loadRecord();   // { time, name } of the best lap ever on this track
const oldRecord = record;    // … as it stood before this race

// ---- game state ------------------------------------------------------------------
const cars = new Map();          // player id → car (humans)
const demos = [];                // attract-mode cars, only while nobody has joined
const finishers = [];            // { id, name, color, time } in finishing order (kept if they leave)
let mode = 'lobby';              // lobby → countdown → race → podium → done
let modeT = 0;                   // seconds in this mode
let raceT = 0;                   // race clock (from GO)
let started = false;             // vn.onStart has fired (sound is allowed)
let finishDeadline = null;
let finalLapCalled = false;
let fastest = null;              // { time, name, id } fastest lap this race
let photo = null;                // the picture of a photo finish
let shake = 0;
let busyT = 0;
const banners = [];              // { text, sub, color, size, t, dur }
const skids = [];                // [x1, y1, x2, y2] segments
const particles = [];
const confetti = [];
const slicks = [];               // oil: { x, y, r, life, owner, safe, hits, rot }
const boxes = TD.boxes.flatMap(f => [-0.6, -0.2, 0.2, 0.6].map(l => ({ ...T.at(f, l), t: 0, spin: Math.random() * 6 })));
const pads = TD.pads.map(([f, l]) => T.at(f, l));

function makeCar(p, demo = false) {
  return {
    id: p.id, name: String(p.name ?? 'Player').slice(0, 14), color: p.color, index: p.index ?? 0, demo,
    x: 0, y: 0, a: 0, vx: 0, vy: 0, steer: 0, rev: 0,
    si: 0, off: 0, onTrack: true, surface: 'track',
    lap: 0, cp: NSEC - 1, prog: 0, finished: false, finishTime: 0, lapStart: 0,
    missed: false, wrongT: 0, flashT: 0, flash: '', flashColor: '#ffe066',
    rearL: null, rearR: null, slot: 0, bumpT: 0, padT: 0, swing: null,
    boostT: 0, boostKind: '', drift: 0, charge: 0, slipT: 0, draft: 0, rubber: 0,
    item: null, rollT: 0, useAt: 0, shieldT: 0, ghostT: 0, magnetT: 0, magnetTo: null, spinT: 0, spinDir: 1, hitT: 0,
    snd: null, phoneKey: '', skill: 1, lateT: 0,
    lastLapPos: 0,               // place when it started the final lap
  };
}

function gridPose(slot) {
  const row = Math.floor(slot / 2), col = slot % 2;
  const back = 55 + row * 90 + col * 45;
  const i = Math.round((T.L - back) / T.ds) % T.M;
  const side = (col === 0 ? -1 : 1) * TW * 0.24;
  return { x: T.X[i] - T.TY[i] * side, y: T.Y[i] + T.TX[i] * side, a: Math.atan2(T.TY[i], T.TX[i]) };
}

function placeOnGrid(car, slot) {
  const g = gridPose(slot);
  Object.assign(car, {
    x: g.x, y: g.y, a: g.a, vx: 0, vy: 0, steer: 0, slot,
    onTrack: true, surface: 'track', lap: 0, prog: 0, finished: false, rearL: null, rearR: null,
    boostT: 0, drift: 0, charge: 0, slipT: 0, draft: 0, item: null, rollT: 0,
    shieldT: 0, ghostT: 0, magnetT: 0, spinT: 0, hitT: 0, missed: false, wrongT: 0, swing: null,
  });
  [car.si, car.off] = T.nearest(car.x, car.y);
  car.cp = T.sectorOf(car.si);
}

function regrid() {
  const list = [...cars.values()].sort((a, b) => a.index - b.index);
  list.forEach((car, i) => placeOnGrid(car, i));
}

function spawnDemos() {
  demos.length = 0;
  const colors = ['#8b95a7', '#b9a37a', '#7fa3a0', '#a58bb0'];
  for (let i = 0; i < 4; i++) {
    const car = makeCar({ id: `demo${i}`, name: '', color: colors[i], index: i }, true);
    const at = Math.floor(T.M * (0.1 + i * 0.23));
    Object.assign(car, { x: T.X[at], y: T.Y[at], a: Math.atan2(T.TY[at], T.TX[at]), si: at });
    car.skill = 0.8 + i * 0.06;
    demos.push(car);
  }
}
spawnDemos();

// ---- following the track ------------------------------------------------------------
// Search near the car's last sample, and only jump elsewhere when it's clearly
// somewhere else (cut across the grass). On the figure 8 the window keeps a car
// on its own branch through the crossing.
function locate(car) {
  let best = car.si, bd = Infinity;
  for (let k = -40; k <= 40; k++) {
    const i = (car.si + k + T.M) % T.M;
    const dx = car.x - T.X[i], dy = car.y - T.Y[i];
    const d = dx * dx + dy * dy;
    if (d < bd) { bd = d; best = i; }
  }
  let d = Math.sqrt(bd);
  if (d > HALF * 1.6) [best, d] = T.nearest(car.x, car.y);
  car.si = best;
  car.off = d;
  car.onTrack = d <= HALF + KERB;
  car.surface = car.onTrack ? 'track' : T.inCut?.(car.x, car.y) ? 'gravel' : 'grass';
}

const inCutSpan = s => {
  const [a, b] = T.cutSpan;
  return (s - a + NSEC) % NSEC <= (b - a + NSEC) % NSEC;
};

// Checkpoints: a car only advances by entering the very next sector, so taking
// the wrong way through the figure 8's crossing earns nothing until it goes back.
// The one exception is the marked gravel cut, which may skip the sectors of the
// bend it bypasses. A few sector boundaries are shown as numbered gates
// (T.gates, the finish line last); passing one flashes it in the car's colour.
const GATE_AT = new Map(T.gates.map(g => [g.sec, g]));
const gateFlashes = [];          // { g, color, t }

// The next gate this car has to pass (the finish line counts as one).
function nextGate(car) {
  let best = T.gates[T.gates.length - 1], bd = Infinity;
  for (const g of T.gates) {
    const d = (g.sec - car.cp - 1 + NSEC) % NSEC;   // 0 = the very next sector
    if (d < bd) { bd = d; best = g; }
  }
  return best;
}

function passGate(car, g) {
  gateFlashes.push({ g, color: car.color, t: 0 });
  if (gateFlashes.length > 16) gateFlashes.shift();
  if (g.finish) return;              // crossLine has its own fanfare
  vn.vibrate(car.id, 15);
  sfx(() => vn.tone(1046, 0.07, { type: 'triangle', gain: 0.035, slide: 1320 }));
}

function trackProgress(car, dt) {
  locate(car);
  const sec = T.sectorOf(car.si);
  const ahead = (sec - car.cp + NSEC) % NSEC;
  const racing = mode === 'race' && !car.finished;
  const viaCut = T.cutSpan && ahead >= 2 && ahead <= NSEC / 2 && inCutSpan(car.cp) && inCutSpan(sec);
  if (racing && (ahead === 1 || viaCut)) {
    car.cp = sec;
    if (GATE_AT.has(sec)) passGate(car, GATE_AT.get(sec));
    if (sec === 0) crossLine(car);
  }
  car.missed = racing && !viaCut && ahead >= 2 && ahead <= NSEC / 2;
  let frac = car.si * NSEC / T.M - car.cp;
  if (frac < -NSEC / 2) frac += NSEC;
  if (frac >= NSEC / 2) frac -= NSEC;
  car.prog = car.lap * NSEC + car.cp + clamp(frac, 0, 0.999);
  const vt = car.vx * T.TX[car.si] + car.vy * T.TY[car.si];
  car.wrongT = vt < -40 && car.onTrack && car.spinT <= 0 ? car.wrongT + dt : 0;
}

// ---- input ---------------------------------------------------------------------
function padInput(car) {
  const pad = vn.pad(car.id);
  const pressed = vn.presses(car.id);   // reading clears it
  // The phone controller shapes its stick and tilt itself (deadzone + curve), so
  // only a sliver here for other pads.
  const dz = 0.03;
  const x = Math.abs(pad.x) < dz ? 0 : (pad.x - Math.sign(pad.x) * dz) / (1 - dz);
  return { steer: x, gas: pad.a || pad.y < -0.6, brake: pad.b, item: pressed.has('2') };
}

// Line follower: attract-mode cars, finished cars coasting home, and test bots.
function aiInput(car, skill = 1) {
  const speed = Math.hypot(car.vx, car.vy);
  const look = 18 + Math.floor(speed / 16);
  const i = (car.si + look) % T.M;
  let tx = T.X[i], ty = T.Y[i];
  const cut = cutTarget(car);
  if (cut) [tx, ty] = cut;
  const err = wrapAngle(Math.atan2(ty - car.y, tx - car.x) - car.a);
  const bend = cut ? 0 : Math.abs(T.K[(car.si + look * 2) % T.M]) * 160;
  const cap = MAXV * skill * clamp(1.05 - bend, 0.45, 1) * (car.boostT > 0 ? BOOST_V : 1);
  return {
    steer: clamp(err * 2.6, -1, 1),
    gas: (speed < cap && Math.abs(err) < 0.7) || speed < 150,   // slow: gas anyway, or it can't turn round
    brake: speed > cap + 80, noDrift: true, item: false,
  };
}

// The gravel cut, for the line follower: worth it only with boost in hand,
// so it commits at the entrance when boosting and then sees it through.
function cutTarget(car) {
  if (!TD.cut || !inCutSpan(T.sectorOf(car.si))) return (car.cutting = false, null);
  const [sx, sy] = TD.cut[0], [ex, ey] = TD.cut[TD.cut.length - 1];
  const dx = ex - sx, dy = ey - sy, len = Math.hypot(dx, dy);
  const f = ((car.x - sx) * dx + (car.y - sy) * dy) / (len * len);
  if (f > 0.97) return (car.cutting = false, null);
  if (!car.cutting) {
    const facing = (Math.cos(car.a) * dx + Math.sin(car.a) * dy) / len > 0.4;
    const atEntrance = f > -0.4 && f < 0.3 && Math.hypot(car.x - sx, car.y - sy) < 200;
    car.cutting = facing && atEntrance && car.boostT >= 0.2;
  }
  return car.cutting ? [ex - dx / len * 40, ey - dy / len * 40] : null;
}

// A line follower holding a turbo saves it for the gravel cut.
function turboForCut(car) {
  if (!TD.cut || car.item !== 'turbo' || car.rollT > 0) return false;
  const [sx, sy] = TD.cut[0];
  const d = Math.hypot(car.x - sx, car.y - sy);
  return d < 260 && d > 120 && inCutSpan(T.sectorOf(car.si)) && !car.cutting;
}

const IDLE = { steer: 0, gas: false, brake: false, item: false, noDrift: true };
function inputFor(car) {
  if (car.demo) return aiInput(car, car.skill);
  if (car.finished || mode === 'podium' || mode === 'done') {
    vn.presses(car.id);
    return { ...aiInput(car), gas: false, brake: false };
  }
  return padInput(car);
}

// ---- driving ---------------------------------------------------------------------
function driftLevel(car) {
  let l = 0;
  while (l < 3 && car.charge >= DRIFT_LEVELS[l]) l++;
  return l;
}

function boost(car, seconds, kind) {
  if (car.boostT < seconds) car.boostT = seconds;
  car.boostKind = kind;
  if (car.demo) return;
  vn.vibrate(car.id, 30);
  sfx(() => whoosh(kind === 'turbo' ? 0.09 : 0.05, kind === 'turbo' ? 0.7 : 0.45));
}

function endDrift(car, release) {
  const level = driftLevel(car);
  car.drift = 0;
  car.charge = 0;
  if (release && level > 0) {
    boost(car, DRIFT_BOOST[level], 'drift');
    if (!car.demo) sfx(() => vn.tone(500 + level * 220, 0.12, { type: 'triangle', gain: 0.05, slide: 900 + level * 300 }));
  }
}

function speedMult(car) {
  let m = 1 + car.rubber;
  if (car.draft > 0) m += 0.1;
  if (car.magnetT > 0) m += 0.15;
  if (car.ghostT > 0) m += 0.05;
  if (car.boostT > 0) m *= BOOST_V;
  return m;
}

function drive(car, inp, dt) {
  if (car.spinT > 0) {
    // spun out: no control, twirling and sliding to a stop
    car.a = wrapAngle(car.a + car.spinDir * 11 * Math.min(1, car.spinT + 0.25) * dt);
    const damp = Math.exp(-1.7 * dt);
    car.vx *= damp; car.vy *= damp;
    car.steer *= 0.9;
    move(car, dt);
    effects(car, 160, IDLE, dt);
    return;
  }
  const fx = Math.cos(car.a), fy = Math.sin(car.a);
  let vf = car.vx * fx + car.vy * fy;            // forward speed
  let vs = -car.vx * fy + car.vy * fx;           // sideways slide
  const boosting = car.boostT > 0;
  const surf = car.surface === 'track' ? 1
    : car.surface === 'gravel' ? (boosting ? BOOST_GRAVEL : GRAVEL)
      : (boosting ? BOOST_GRASS : GRASS);
  const vmax = MAXV * surf * speedMult(car);
  const acc = ACCEL * (boosting ? BOOST_A : 1) * (car.draft > 0 ? 1.15 : 1);
  if (inp.gas || boosting) vf += acc * dt;

  // Drift: Brake while steering hard at speed. Hold it to charge sparks, let go to boost.
  if (car.drift) {
    if (!inp.brake) endDrift(car, true);
    else if (vf < 150) endDrift(car, false);
  } else if (inp.brake && !inp.noDrift && Math.abs(inp.steer) > 0.45 && vf > 250 && car.onTrack) {
    car.drift = Math.sign(inp.steer);
    car.charge = 0;
  }
  let steerIn = inp.steer, steerRate = STEER, grip = car.onTrack ? GRIP_ON : GRIP_OFF;
  if (car.drift) {
    steerIn = clamp(car.drift * 0.55 + inp.steer * 0.6, -1, 1);
    steerRate = STEER * STEER_DRIFT;
    grip = GRIP_DRIFT;
    vf -= (inp.gas ? 110 : 480) * dt;            // drifting bleeds speed, less with Gas held
    car.charge += dt * (0.6 + 0.8 * Math.max(0, inp.steer * car.drift)) * (car.onTrack ? 1 : 0.3);
  } else if (inp.brake) {
    if (vf > 30) vf = Math.max(0, vf - BRAKE * dt);
    else vf = Math.max(-MAXREV, vf - REV_ACCEL * dt);
  }
  vf -= vf * (acc / vmax) * dt;                  // drag: settles at this frame's top speed
  if (!inp.gas && !inp.brake && !boosting) vf -= Math.sign(vf) * Math.min(Math.abs(vf), 70 * dt);
  vs *= Math.exp(-grip * dt);
  // Rebuild velocity on the old heading, then turn: the next frame sees part of it as slide.
  car.vx = fx * vf - fy * vs;
  car.vy = fy * vf + fx * vs;
  car.steer += (steerIn - car.steer) * Math.min(1, dt * STEER_FOLLOW);
  const sp = Math.abs(vf);
  const k = Math.min(1, sp / 150) * (1 - 0.3 * Math.min(1, sp / MAXV));
  car.a = wrapAngle(car.a + car.steer * steerRate * k * Math.sign(vf) * dt);
  move(car, dt);
  car.rev += ((inp.gas ? 1 : 0) - car.rev) * Math.min(1, dt * 6);
  effects(car, vs, inp, dt);
}

// Push the car's two discs back out of any barrier they poke into. Returns the
// barrier normal (pointing back onto the track) of the deepest contact, or null.
function pushOut(car) {
  let hit = null;
  for (let it = 0; it < 4; it++) {
    const fx = Math.cos(car.a), fy = Math.sin(car.a);
    let pen = 0, n = null;
    for (const s of [-WALL_OFF, WALL_OFF]) {
      const w = T.wall(car.x + fx * s, car.y + fy * s);
      if (WALL_R - w.depth > pen) { pen = WALL_R - w.depth; n = w; }
    }
    if (!n) break;
    if (!Number.isFinite(pen)) {           // nowhere near any road (can't happen while driving): back to it
      const [i] = T.nearest(car.x, car.y);
      car.x = T.X[i]; car.y = T.Y[i];
      continue;
    }
    car.x += n.nx * pen;
    car.y += n.ny * pen;
    hit = n;
  }
  return hit;
}

// The car hit a barrier with normal n: take out the push into it (a little
// bounce on a real knock) and scrub some speed along it, more for a harder
// knock. Then, for a few frames, the nose swings along the barrier so the car
// slides on instead of grinding into it. Returns the impact speed.
// dt is the frame's: a car touches at most about once a frame while scraping along.
function wallHit(car, n, dt) {
  const into = -(car.vx * n.nx + car.vy * n.ny);
  if (into <= 0) return 0;
  const tx = -n.ny, ty = n.nx;
  let vt = car.vx * tx + car.vy * ty;
  vt *= Math.max(0.55, 1 - into / 1200) * Math.exp(-WALL_SCRAPE * dt);
  const out = into > 120 ? into * WALL_BOUNCE : 0;
  car.vx = tx * vt + n.nx * out;
  car.vy = ty * vt + n.ny * out;
  if (car.spinT <= 0 && Math.abs(vt) > 40) {
    const fwd = Math.cos(car.a) * car.vx + Math.sin(car.a) * car.vy >= 0 ? 1 : -1;
    const along = Math.atan2(ty * Math.sign(vt), tx * Math.sign(vt)) + (fwd > 0 ? 0 : Math.PI);
    const rate = WALL_ALIGN + into / 60;
    if (!car.swing || car.swing.rate <= rate) car.swing = { nx: n.nx, ny: n.ny, fwd, along, rate, t: 0.3 };
  }
  return into;
}

// The swing after a knock: turn the nose (the tail, reversing) along the barrier
// while it still points into it. Stops at once if the player steers away.
function swingAlong(car, dt) {
  const w = car.swing;
  if (!w) return;
  w.t -= dt;
  const into = (Math.cos(car.a) * w.nx + Math.sin(car.a) * w.ny) * w.fwd < 0;
  const err = wrapAngle(w.along - car.a);
  if (w.t <= 0 || !into || car.spinT > 0 || Math.abs(err) < 1e-3) { car.swing = null; return; }
  car.a = wrapAngle(car.a + Math.sign(err) * Math.min(Math.abs(err), w.rate * dt));
}

// Sparks, and for a real knock a thud and a buzz.
function wallFx(car, n, into) {
  const cx = car.x - n.nx * CAR_W * 0.5, cy = car.y - n.ny * CAR_W * 0.5;
  if (into > 60 && Math.random() < 0.8) {
    for (let k = 0; k < (into > 250 ? 8 : 2); k++) {
      const a = Math.atan2(car.vy, car.vx) + (Math.random() - 0.5) * 1.2;
      const v = 80 + Math.random() * (60 + into * 0.4);
      particles.push({ x: cx, y: cy, vx: Math.cos(a) * v + n.nx * 60, vy: Math.sin(a) * v + n.ny * 60, life: 0.3, max: 0.3,
        r: 2.6, color: Math.random() < 0.5 ? '#fff3b0' : '#ffd23f', spark: true });
    }
  }
  if (into > 260 && car.drift) endDrift(car, false);
  if (into > 220 && car.bumpT <= 0) {
    car.bumpT = 0.3;
    if (car.demo) return;
    shake = Math.max(shake, into > 420 ? 0.45 : 0.2);
    vn.vibrate(car.id, into > 420 ? 60 : 30);
    sfx(() => vn.tone(into > 420 ? 75 : 95, 0.12, { type: 'triangle', gain: into > 420 ? 0.09 : 0.06, slide: 45 }));
  }
}

function move(car, dt) {
  swingAlong(car, dt);
  // in slices of at most MOVE_SLICE px, so even a boosted car in a slow frame can't skip a barrier
  const n = Math.max(1, Math.ceil(Math.hypot(car.vx, car.vy) * dt / MOVE_SLICE));
  const h = dt / n;
  let hardest = 0, at = null;
  for (let k = 0; k < n; k++) {
    car.x += car.vx * h;
    car.y += car.vy * h;
    const hit = pushOut(car);
    if (!hit) continue;
    const into = wallHit(car, hit, dt);
    if (!at || into > hardest) { hardest = into; at = hit; }
  }
  if (at) wallFx(car, at, hardest);
  // the edge of the world is a soft wall (the barriers keep everyone well inside it)
  const r = CAR_R;
  if (car.x < r) { car.x = r; car.vx = Math.abs(car.vx) * 0.3; }
  if (car.x > W - r) { car.x = W - r; car.vx = -Math.abs(car.vx) * 0.3; }
  if (car.y < r) { car.y = r; car.vy = Math.abs(car.vy) * 0.3; }
  if (car.y > H - r) { car.y = H - r; car.vy = -Math.abs(car.vy) * 0.3; }
}

let skidLevel = 0;   // summed over cars each frame, drives the skid sound
function effects(car, vs, inp, dt) {
  const speed = Math.hypot(car.vx, car.vy);
  const fx = Math.cos(car.a), fy = Math.sin(car.a);
  const rx = car.x - fx * CAR_L * 0.32, ry = car.y - fy * CAR_L * 0.32;
  const L = [rx + fy * CAR_W * 0.45, ry - fx * CAR_W * 0.45];
  const R = [rx - fy * CAR_W * 0.45, ry + fx * CAR_W * 0.45];
  const skidding = car.onTrack && speed > 60 && (Math.abs(vs) > 110 || car.drift || car.spinT > 0 || (inp.brake && speed > 260));
  if (skidding && car.rearL) {
    skids.push([car.rearL[0], car.rearL[1], L[0], L[1]], [car.rearR[0], car.rearR[1], R[0], R[1]]);
    if (skids.length > 2400) skids.splice(0, skids.length - 2400);
  }
  car.rearL = skidding ? L : null;
  car.rearR = skidding ? R : null;
  if (skidding && !car.demo) skidLevel += Math.min(1, speed / 500);
  const lowFx = vn.fps < 30;
  // drift sparks from the rear wheels, coloured by charge
  if (car.drift && Math.random() < dt * (lowFx ? 20 : 45)) {
    const lvl = driftLevel(car);
    const w = Math.random() < 0.5 ? L : R;
    const sa = car.a + Math.PI + (Math.random() - 0.5) * 1.4;
    const v = 120 + Math.random() * 160;
    particles.push({ x: w[0], y: w[1], vx: Math.cos(sa) * v, vy: Math.sin(sa) * v, life: 0.28, max: 0.28,
      r: lvl ? 3.2 : 2.2, color: SPARK[lvl], spark: true });
  }
  // boost flame embers
  if (car.boostT > 0 && Math.random() < dt * (lowFx ? 15 : 35)) {
    const sa = car.a + Math.PI + (Math.random() - 0.5) * 0.6;
    particles.push({ x: car.x - fx * CAR_L * 0.6, y: car.y - fy * CAR_L * 0.6, vx: Math.cos(sa) * 140 + car.vx * 0.3, vy: Math.sin(sa) * 140 + car.vy * 0.3,
      life: 0.3, max: 0.3, r: 4, color: Math.random() < 0.5 ? '#ffd23f' : '#ff7a3a', spark: true });
  }
  if (car.demo && !car.boostT) return;
  if (!car.onTrack && speed > 90 && Math.random() < dt * 40) {
    const gravel = car.surface === 'gravel';
    particles.push({ x: rx, y: ry, vx: -car.vx * 0.2 + (Math.random() - 0.5) * 80, vy: -car.vy * 0.2 + (Math.random() - 0.5) * 80,
      life: 0.6, max: 0.6, r: 4 + Math.random() * 4,
      color: gravel ? (Math.random() < 0.5 ? '#c9a46a' : '#8f6d3f') : (Math.random() < 0.5 ? '#6b4f2a' : '#4e7a34') });
  } else if (skidding && Math.random() < dt * 25) {
    particles.push({ x: rx, y: ry, vx: (Math.random() - 0.5) * 30, vy: (Math.random() - 0.5) * 30,
      life: 0.7, max: 0.7, r: 6 + Math.random() * 6, color: '#cfd3da' });
  }
}

function burst(x, y, n, colors, speed = 220, life = 0.5) {
  for (let i = 0; i < n; i++) {
    const a = Math.random() * Math.PI * 2, v = speed * (0.3 + Math.random() * 0.7);
    particles.push({ x, y, vx: Math.cos(a) * v, vy: Math.sin(a) * v, life, max: life, r: 2.5 + Math.random() * 2.5,
      color: colors[i % colors.length], spark: true });
  }
}

function bump(list) {
  for (let i = 0; i < list.length; i++) {
    for (let j = i + 1; j < list.length; j++) {
      const a = list[i], b = list[j];
      const dx = b.x - a.x, dy = b.y - a.y;
      const d2 = dx * dx + dy * dy;
      if (d2 >= (2 * CAR_R) ** 2 || d2 === 0) continue;
      // a shield makes you heavy: you shove, they bounce
      const ia = a.shieldT > 0 ? 1 / 3 : 1, ib = b.shieldT > 0 ? 1 / 3 : 1;
      const d = Math.sqrt(d2), nx = dx / d, ny = dy / d;
      const push = (2 * CAR_R - d) / (ia + ib);
      a.x -= nx * push * ia; a.y -= ny * push * ia;
      b.x += nx * push * ib; b.y += ny * push * ib;
      const rel = (b.vx - a.vx) * nx + (b.vy - a.vy) * ny;
      if (rel < 0) {
        const jimp = -(1 + 0.5) * rel / (ia + ib);
        a.vx -= jimp * nx * ia; a.vy -= jimp * ny * ia;
        b.vx += jimp * nx * ib; b.vy += jimp * ny * ib;
        if (-rel > 140 && a.bumpT <= 0 && b.bumpT <= 0) {
          a.bumpT = b.bumpT = 0.25;
          const hard = -rel > 300 || a.shieldT > 0 || b.shieldT > 0;
          if (a.drift) endDrift(a, false);
          if (b.drift) endDrift(b, false);
          burst((a.x + b.x) / 2, (a.y + b.y) / 2, hard ? 14 : 6, ['#fff3b0', '#ffd23f', '#ffffff'], hard ? 320 : 200, 0.35);
          if (!a.demo || !b.demo) {
            shake = Math.max(shake, hard ? 0.55 : 0.25);
            sfx(() => vn.tone(hard ? 90 : 110, hard ? 0.14 : 0.09, { type: 'triangle', gain: hard ? 0.1 : 0.07, slide: 50 }));
          }
          if (!a.demo) vn.vibrate(a.id, hard ? 70 : 30);
          if (!b.demo) vn.vibrate(b.id, hard ? 70 : 30);
        }
      }
    }
  }
}

// Slipstream: sit in another car's wake for half a second to catch a tow.
function slipstream(list, dt) {
  for (const car of list) {
    let inWake = false;
    const sp = Math.hypot(car.vx, car.vy);
    if (sp > 300 && car.spinT <= 0) {
      const fx = Math.cos(car.a), fy = Math.sin(car.a);
      for (const o of list) {
        if (o === car || o.ghostT > 0) continue;
        const dx = o.x - car.x, dy = o.y - car.y, d = Math.hypot(dx, dy);
        if (d < 36 || d > SLIP_RANGE) continue;
        if ((dx * fx + dy * fy) / d < 0.94) continue;
        if (Math.hypot(o.vx, o.vy) < 280) continue;
        inWake = true;
        break;
      }
    }
    car.slipT = inWake ? Math.min(1, car.slipT + dt) : Math.max(0, car.slipT - dt * 2);
    if (car.slipT >= SLIP_FULL) car.draft = 0.6;   // the tow lasts a moment after you pull out
    else car.draft = Math.max(0, car.draft - dt);
  }
}

// ---- pads, crates and items -------------------------------------------------------------
function padHits(car) {
  if (car.padT > 0) return;
  for (const p of pads) {
    if (Math.hypot(car.x - p.x, car.y - p.y) < 34) {
      car.padT = 0.5;
      boost(car, PAD_BOOST, 'pad');
      return;
    }
  }
}

function pickups(list) {
  for (const car of list) {
    if (car.spinT > 0) continue;
    for (const b of boxes) {
      if (b.t > 0 || Math.hypot(car.x - b.x, car.y - b.y) > CAR_R + 16) continue;
      b.t = BOX_RESPAWN;
      burst(b.x, b.y, 12, ['#ff4fd8', '#5ad1ff', '#ffd23f', '#ffffff'], 240, 0.45);
      if (car.item || car.rollT > 0) continue;
      car.item = rollItem(car);
      car.rollT = ROLL;
      car.useAt = 1 + Math.random() * 2.5;
      if (!car.demo) {
        vn.vibrate(car.id, 20);
        sfx(() => { vn.tone(880, 0.06, { type: 'triangle', gain: 0.05 }); vn.tone(1320, 0.08, { type: 'triangle', gain: 0.05, when: 0.06 }); });
      }
    }
  }
}

// Catch-up: the further back you are, the better the odds of a turbo or a
// magnet; the leader mostly gets oil to defend with.
function rollItem(car) {
  let r, ahead;
  if (car.demo) {
    r = Math.random(); ahead = true;
  } else {
    const order = standings().filter(c => !c.finished);
    const i = Math.max(0, order.indexOf(car));
    r = order.length > 1 ? i / (order.length - 1) : 0.5;
    ahead = i > 0;
  }
  const w = {
    turbo: 1 + 3 * r,
    oil: 3 - 2.4 * r,
    shield: 1.6,
    magnet: ahead ? 0.4 + 3 * r : 0,
    ghost: 0.8 + 1.2 * r,
  };
  let x = (car.demo ? Math.random() : rand()) * ITEM_KINDS.reduce((s, k) => s + w[k], 0);
  for (const k of ITEM_KINDS) if ((x -= w[k]) < 0) return k;
  return 'turbo';
}

function useItem(car) {
  if (!car.item || car.rollT > 0 || car.spinT > 0) return;
  const kind = car.item;
  car.item = null;
  const human = !car.demo;
  car.flash = ITEMS[kind].name.toUpperCase() + '!';
  car.flashColor = ITEMS[kind].color;
  car.flashT = 0.9;
  if (kind === 'turbo') {
    boost(car, TURBO, 'turbo');
  } else if (kind === 'oil') {
    const fx = Math.cos(car.a), fy = Math.sin(car.a);
    let x = car.x - fx * 38, y = car.y - fy * 38;
    const w = T.wall(x, y);
    if (Number.isFinite(w.depth) && w.depth < 26) { x += w.nx * (26 - w.depth); y += w.ny * (26 - w.depth); }   // on the road, not on a barrier
    slicks.push({ x, y, r: 30, life: 14, owner: car.id, safe: 0.8, hits: 0, rot: Math.random() * 6 });
    if (slicks.length > 12) slicks.shift();
    if (human) sfx(() => vn.tone(220, 0.25, { type: 'sine', gain: 0.08, slide: 70 }));
  } else if (kind === 'shield') {
    car.shieldT = 6;
    if (human) sfx(() => vn.tone(600, 0.3, { type: 'sine', gain: 0.06, slide: 1300 }));
  } else if (kind === 'magnet') {
    car.magnetT = 3.5;
    if (human) sfx(() => vn.tone(110, 0.45, { type: 'sawtooth', gain: 0.035, slide: 220 }));
  } else if (kind === 'ghost') {
    car.ghostT = 4.5;
    if (car.drift) endDrift(car, false);
    if (human) sfx(() => vn.tone(900, 0.6, { type: 'sine', gain: 0.05, slide: 380 }));
  }
}

function spinOut(car) {
  car.spinT = 0.95;
  car.spinDir = car.steer >= 0 ? 1 : -1;
  car.hitT = 1.8;
  car.boostT = 0;
  car.drift = 0;
  car.charge = 0;
  car.flash = 'SPUN OUT';
  car.flashColor = '#ff7b7b';
  car.flashT = 1.2;
  burst(car.x, car.y, 10, ['#3b3550', '#8a7cff', '#ffffff'], 160, 0.5);
  if (car.demo) return;
  shake = Math.max(shake, 0.6);
  vn.vibrate(car.id, 160);
  sfx(() => vn.tone(320, 0.5, { type: 'square', gain: 0.05, slide: 80 }));
}

function oilHits(list) {
  for (let s = slicks.length - 1; s >= 0; s--) {
    const o = slicks[s];
    for (const car of list) {
      if (car.ghostT > 0 || car.spinT > 0 || car.hitT > 0) continue;
      if (o.owner === car.id && o.safe > 0) continue;
      if (Math.hypot(car.x - o.x, car.y - o.y) > o.r + 8) continue;
      o.hits++;
      if (car.shieldT > 0) {
        car.shieldT = 0;
        car.hitT = 0.8;
        burst(car.x, car.y, 16, ['#5ad1ff', '#ffffff'], 260, 0.4);
        if (!car.demo) sfx(() => vn.tone(1300, 0.2, { type: 'sine', gain: 0.06, slide: 300 }));
      } else {
        spinOut(car);
      }
    }
    if (o.hits >= 2) slicks.splice(s, 1);
  }
}

// The nearest car up the road (within half a lap), for the magnet.
function carAhead(car, list) {
  let best = null, bestD = T.M / 2;
  for (const o of list) {
    if (o === car || o.finished || o.ghostT > 0) continue;
    const d = (o.si - car.si + T.M) % T.M;
    if (d > 0 && d < bestD) { bestD = d; best = o; }
  }
  return best;
}

// The pull runs along the road (the barriers would stop a straight-line pull
// across the infield), turning towards the target once it's close.
function magnetPull(car, list, dt) {
  car.magnetTo = null;
  if (car.magnetT <= 0) return;
  const o = carAhead(car, list);
  if (!o) return;
  const d = dist(car, o);
  if (d > 560 || ((o.si - car.si + T.M) % T.M) * T.ds > 700) return;
  car.magnetTo = o;
  if (d > 50) {
    const k = clamp(1 - d / 300, 0, 1);
    const px = T.TX[car.si] * (1 - k) + (o.x - car.x) / d * k, py = T.TY[car.si] * (1 - k) + (o.y - car.y) / d * k;
    const pl = Math.hypot(px, py) || 1;
    const pull = 420 * dt;
    car.vx += px / pl * pull;
    car.vy += py / pl * pull;
  }
}

// Rubber band: up to +7% top speed for the cars behind the leader.
function rubberBand(list) {
  if (list.length < 2) { for (const c of list) c.rubber = 0; return; }
  const lead = Math.max(...list.map(c => c.prog));
  for (const c of list) c.rubber = clamp((lead - c.prog) * 0.012, 0, 0.07);
}

// ---- laps and the finish ----------------------------------------------------------
function banner(text, sub = '', color = '#fff', { size = 72, dur = 1.8 } = {}) {
  banners.push({ text, sub, color, size, dur, t: 0 });
  if (banners.length > 3) banners.splice(0, banners.length - 3);
}

function crossLine(car) {
  car.lap++;
  if (car.lap >= 2) lapDone(car, raceT - car.lapStart);
  car.lapStart = raceT;
  if (car.lap > LAPS) return finish(car);
  if (car.lap === 1) return;
  const final = car.lap === LAPS;
  if (final) car.lastLapPos = [...cars.values()].filter(o => o.lap >= LAPS).length;
  car.flash = final ? 'FINAL LAP' : `LAP ${car.lap}`;
  car.flashColor = final ? '#ff9f43' : '#ffe066';
  car.flashT = 1.6;
  vn.vibrate(car.id, final ? 80 : 40);
  if (final && !finalLapCalled) {
    finalLapCalled = true;
    banner('FINAL LAP', `${car.name} leads`, '#ff9f43', { size: 84, dur: 2 });
    sfx(() => [660, 880, 1100].forEach((f, i) => vn.tone(f, 0.14, { type: 'square', gain: 0.05, when: i * 0.12 })));
  } else {
    sfx(() => vn.tone(660, 0.09, { type: 'triangle', gain: 0.07 }));
  }
}

function lapDone(car, t) {
  const beatRecord = record && t < record.time;
  if (!record || beatRecord) { record = { time: t, name: car.name }; saveRecord(record); }
  if (beatRecord) {
    banner('TRACK RECORD!', `${car.name} · ${fmtTime(t)}`, '#4ce08a', { size: 70, dur: 2.2 });
    confettiBurst(car.x, car.y, 60, [car.color, '#4ce08a', '#ffffff']);
    sfx(() => [784, 988, 1175, 1568].forEach((f, i) => vn.tone(f, 0.12, { type: 'triangle', gain: 0.06, when: i * 0.08 })));
  } else if (fastest && t < fastest.time) {
    banner('FASTEST LAP', `${car.name} · ${fmtTime(t)}`, '#9fd3ff', { size: 56, dur: 1.6 });
  }
  if (!fastest || t < fastest.time) fastest = { time: t, name: car.name, id: car.id };
}

function finish(car) {
  car.finished = true;
  car.finishTime = raceT;
  car.drift = 0;
  finishers.push({ id: car.id, name: car.name, color: car.color, time: raceT });
  const place = finishers.length;
  car.flash = place === 1 ? 'WINNER!' : `${ordinal(place)}!`;
  car.flashColor = '#ffe066';
  car.flashT = 3;
  vn.vibrate(car.id, place === 1 ? 200 : 120);
  confettiBurst(car.x, car.y, place === 1 ? 140 : 50, [car.color, '#ffffff', '#ffd23f']);
  if (place === 1) {
    finishDeadline = raceT + FINISH_GRACE;
    banner(`${car.name} wins!`, fmtTime(raceT), car.color, { size: 70, dur: 3 });
    for (let k = 0; k < 6; k++) confettiBurst(160 + k * 320, -20, 30, [car.color, '#ffffff', '#ffd23f', '#ff4fd8'], true);
    sfx(() => [523, 659, 784, 1047].forEach((f, i) => vn.tone(f, 0.14, { type: 'triangle', gain: 0.08, when: i * 0.11 })));
  } else {
    if (place === 2 && raceT - finishers[0].time < 0.3) photo = finishPhoto(car);
    sfx(() => vn.tone(784, 0.12, { type: 'triangle', gain: 0.06 }));
  }
}

// The cars on the line, cut out of the last frame drawn.
function finishPhoto(car) {
  const w = 480, h = 270, k = c.dpr * view.s;
  const el = document.createElement('canvas');
  el.width = 800; el.height = 450;
  const x = clamp(car.x - w / 2, 0, W - w), y = clamp(car.y - h / 2, 0, H - h);
  el.getContext('2d').drawImage(c.canvas, c.dpr * view.ox + x * k, c.dpr * view.oy + y * k, w * k, h * k, 0, 0, 800, 450);
  return el;
}

// The best one or two moments of the race, for a later show to call back to.
function highlights() {
  const [a, b] = finishers;
  if (!a) return;
  const out = [];
  if (photo) {
    const gap = b.time - a.time;
    out.push([`${a.name} beat ${b.name} by ${gap < 0.01 ? 'less than a hundredth of a second' : `${gap.toFixed(2)} seconds`} on ${TD.name}`, [a.id, b.id], '📸', photo]);
  }
  const pos = cars.get(a.id)?.lastLapPos ?? 0;
  if (pos >= 3) out.push([`${a.name} started the last lap of ${TD.name} in ${ordinal(pos)} place and still won the race`, [a.id], '🚀']);
  if (oldRecord && fastest && fastest.time < oldRecord.time) {
    out.push([`${fastest.name} set a new lap record on ${TD.name}: ${fastest.time.toFixed(2)} seconds, beating ${oldRecord.name === fastest.name ? 'their own' : `${oldRecord.name}'s`} ${oldRecord.time.toFixed(2)}`, [fastest.id], '⏱️']);
  }
  for (const [text, players, emoji, image] of out.slice(0, 2)) vn.highlight(text, { players, emoji, image });
}

function confettiBurst(x, y, n, colors, rain = false) {
  const cap = vn.fps < 30 ? 250 : 600;
  for (let i = 0; i < n && confetti.length < cap; i++) {
    const a = rain ? Math.PI / 2 + (Math.random() - 0.5) * 1.2 : Math.random() * Math.PI * 2;
    const v = rain ? 60 + Math.random() * 120 : 150 + Math.random() * 380;
    confetti.push({
      x, y, vx: Math.cos(a) * v, vy: Math.sin(a) * v - (rain ? 0 : 160),
      rot: Math.random() * 6, vr: (Math.random() - 0.5) * 12, flip: Math.random() * 6,
      w: 7 + Math.random() * 6, h: 4 + Math.random() * 3, color: colors[i % colors.length],
      life: 2.5 + Math.random() * 1.5,
    });
  }
}

function standings() {
  const list = [...cars.values()];
  if (mode === 'lobby') return list.sort((a, b) => a.slot - b.slot);
  return list.sort((a, b) => {
    if (a.finished && b.finished) return a.finishTime - b.finishTime;
    if (a.finished !== b.finished) return a.finished ? -1 : 1;
    return b.prog - a.prog;
  });
}

// Position counts racers who already finished and then left.
function positions() {
  const order = standings();
  const gone = finishers.filter(f => !cars.has(f.id));
  const pos = new Map();
  const running = order.filter(c => !c.finished);
  for (const car of order) {
    if (car.finished) pos.set(car.id, finishers.findIndex(f => f.id === car.id) + 1);
    else pos.set(car.id, finishers.length + 1 + running.indexOf(car));
  }
  return { order, pos, gone };
}

// The race is over: a short podium (if there's time), then the result.
function endRace(note = null) {
  if (mode !== 'race') return;
  quietEngines();
  if (note || cars.size === 0 || vn.timeLeft() < PODIUM + 1.5) return finalize(note);
  mode = 'podium';
  modeT = 0;
  busyT = 0;
  const top = finishers[0];
  if (top) confettiBurst(PANEL.x + PANEL.w / 2, PANEL.y + 120, 90, [top.color, '#ffd23f', '#ffffff', '#ff4fd8']);
}

function finalize(note = null) {
  if (mode === 'done') return;
  mode = 'done';
  modeT = 0;
  const left = standings().filter(c => !c.finished);
  // Party points go by place here, not by the engine: times shown to a tenth can tie when the race didn't.
  // 10 for a car that never crossed the start line.
  const points = i => PARTY_POINTS[Math.min(i, PARTY_POINTS.length - 1)];
  const scores = [
    ...finishers.map((f, i) => ({ id: f.id, name: f.name, score: fmtTime(f.time), color: f.color, points: points(i) })),
    ...left.map((c, i) => ({
      ...(!finishers.some(f => f.id === c.id) && { id: c.id, points: c.lap ? points(finishers.length + i) : 10 }),   // finished, left and came back: paid already
      name: c.name, score: `DNF · lap ${clamp(c.lap, 1, LAPS)}`, color: c.color,
    })),
  ];
  const winner = finishers[0]?.name ?? left[0]?.name;
  let message = note;
  if (!message && finishers.length >= 2 && finishers[1].time - finishers[0].time < 0.3) message = 'Photo finish!';
  if (!message && finishers[0]) message = `${TD.name} · ${LAPS} laps in ${fmtTime(finishers[0].time)}`;
  if (message && fastest && finishers[0]) message += ` · best lap ${fastest.name} ${fmtTime(fastest.time)}`;
  const result = {};
  if (winner) result.winner = winner;
  if (message) result.message = message.slice(0, 120);
  if (scores.length) result.scores = scores;
  tellPhones();
  highlights();
  vn.end(result);
}

function checkEnd() {
  if (mode !== 'race') return;
  const list = [...cars.values()];
  if (list.length === 0) return endRace('Everyone left the track');
  if (list.every(c => c.finished)) return endRace();
  if (finishDeadline !== null && raceT >= finishDeadline) return endRace();
  if (vn.timeLeft() < 1.5) return endRace('Out of time');
}

// ---- sound ---------------------------------------------------------------------
// Everything goes through one bus into vn.audioOut, and only after vn.onStart.
let bus = null, noiseBuf = null, skidGain = null;
let soundOn = true;
const audible = () => started && soundOn;
function sfx(fn) {
  if (!audible()) return;
  try { fn(); } catch { /* audio is a nice-to-have */ }
}
function getBus() {
  if (bus) return bus;
  const ac = vn.audio();
  bus = ac.createGain();
  bus.gain.value = 1;
  bus.connect(vn.audioOut);
  noiseBuf = ac.createBuffer(1, ac.sampleRate, ac.sampleRate);
  const d = noiseBuf.getChannelData(0);
  for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
  // one shared tyre-squeal loop, louder the more cars are sliding
  const src = ac.createBufferSource();
  src.buffer = noiseBuf;
  src.loop = true;
  const bp = ac.createBiquadFilter();
  bp.type = 'bandpass';
  bp.frequency.value = 1500;
  bp.Q.value = 4;
  skidGain = ac.createGain();
  skidGain.gain.value = 0;
  src.connect(bp).connect(skidGain).connect(bus);
  src.start();
  return bus;
}
function whoosh(gain, dur) {
  const ac = vn.audio();
  const out = getBus();
  const t = ac.currentTime;
  const src = ac.createBufferSource();
  src.buffer = noiseBuf;
  const bp = ac.createBiquadFilter();
  bp.type = 'bandpass';
  bp.Q.value = 1.5;
  bp.frequency.setValueAtTime(400, t);
  bp.frequency.exponentialRampToValueAtTime(2600, t + dur);
  const g = ac.createGain();
  g.gain.setValueAtTime(0.0001, t);
  g.gain.exponentialRampToValueAtTime(gain, t + 0.06);
  g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
  src.connect(bp).connect(g).connect(out);
  src.start(t);
  src.stop(t + dur + 0.05);
}
function engineSound(car) {
  if (!audible()) return;
  const ac = vn.audio();
  const out = getBus();
  if (!car.snd) {
    const osc = ac.createOscillator();
    osc.type = 'sawtooth';
    osc.frequency.value = 45 + car.index * 3;
    const filt = ac.createBiquadFilter();
    filt.type = 'lowpass';
    filt.frequency.value = 300;
    const g = ac.createGain();
    g.gain.value = 0;
    osc.connect(filt).connect(g).connect(out);
    osc.start();
    car.snd = { osc, filt, g };
  }
  const now = ac.currentTime;
  const sp = Math.hypot(car.vx, car.vy);
  const boostRev = car.boostT > 0 ? 40 : 0;
  const vol = mode === 'done' || mode === 'podium' || car.finished ? 0.004 : 0.01 + car.rev * 0.012;
  car.snd.osc.frequency.setTargetAtTime(42 + car.index * 3 + sp * 0.14 + car.rev * 25 + boostRev, now, 0.06);
  car.snd.filt.frequency.setTargetAtTime(220 + sp * 0.7 + car.rev * 250 + boostRev * 8, now, 0.06);
  car.snd.g.gain.setTargetAtTime(vol / Math.sqrt(Math.max(1, cars.size)), now, 0.12);
}
function stopEngine(car) {
  if (!car.snd) return;
  const ac = vn.audio();
  car.snd.g.gain.setTargetAtTime(0, ac.currentTime, 0.05);
  car.snd.osc.stop(ac.currentTime + 0.3);
  car.snd = null;
}
function quietEngines() {
  for (const car of cars.values()) if (car.snd) car.snd.g.gain.setTargetAtTime(0.002, vn.audio().currentTime, 0.4);
}

// ---- SDK wiring ----------------------------------------------------------------
vn.onJoin(p => {
  if (cars.has(p.id)) return;
  if (mode === 'podium' || mode === 'done') {   // too late for this race
    vn.phoneState(p.id, { mode: 'done', msg: 'Race over · catch the next one!' });
    return;
  }
  const car = makeCar(p);
  cars.set(p.id, car);
  demos.length = 0;
  if (mode === 'lobby') return regrid();
  if (mode === 'countdown') {                  // still on the grid: take the first free box
    const used = new Set([...cars.values()].filter(o => o !== car).map(o => o.slot));
    let slot = 0;
    while (used.has(slot)) slot++;
    return placeOnGrid(car, slot);
  }
  // Mid-race: start from the back of the grid as a ghost for a few seconds, so
  // nobody passing the line gets rammed, and chase the pack (the rubber band helps).
  placeOnGrid(car, cars.size - 1);
  car.ghostT = 3;
  car.lateT = 4;
  car.flash = 'JUMPED IN!';
  car.flashColor = car.color;
  car.flashT = 2;
  sfx(() => vn.tone(988, 0.12, { type: 'triangle', gain: 0.05 }));
});

vn.onLeave(p => {
  const car = cars.get(p.id);
  if (!car) return;
  stopEngine(car);
  cars.delete(p.id);
  if (mode === 'lobby') {
    regrid();
    if (cars.size === 0) spawnDemos();
  } else {
    checkEnd();
  }
});

vn.onStart(() => {
  started = true;
  demos.length = 0;
  slicks.length = 0;
  for (const b of boxes) b.t = 0;
  regrid();
  mode = 'countdown';
  modeT = 0;
  busyT = 0;
});

vn.onEnd(() => {
  soundOn = false;
  if (bus) bus.gain.setTargetAtTime(0, vn.audio().currentTime, 0.2);
  for (const car of cars.values()) if (car.snd) { car.snd.osc.stop(vn.audio().currentTime + 0.8); car.snd = null; }
});

// ---- update ----------------------------------------------------------------------
let lastBeep = -1;
let phoneT = 0;

function tick(car, dt) {
  car.flashT -= dt; car.bumpT -= dt; car.padT -= dt; car.hitT -= dt;
  car.rollT = Math.max(0, car.rollT - dt);
  car.boostT = Math.max(0, car.boostT - dt);
  car.shieldT = Math.max(0, car.shieldT - dt);
  car.ghostT = Math.max(0, car.ghostT - dt);
  car.magnetT = Math.max(0, car.magnetT - dt);
  car.spinT = Math.max(0, car.spinT - dt);
  car.lateT = Math.max(0, car.lateT - dt);
  if (!car.demo && car.item && car.rollT === 0 && car.readyBuzz !== car.item) {
    car.readyBuzz = car.item;
    vn.vibrate(car.id, 25);
    sfx(() => vn.tone(1175, 0.1, { type: 'triangle', gain: 0.05 }));
  }
}

function stepCars(list, dt, demo) {
  const racers = list.filter(c => !c.finished);
  if (!demo && mode === 'race') rubberBand(racers);
  for (const car of list) {
    const inp = inputFor(car);
    if (demo && car.item && car.rollT === 0 && (turboForCut(car) || (car.useAt -= dt) <= 0 && !(TD.cut && car.item === 'turbo'))) inp.item = true;
    if (inp.item && mode !== 'podium' && mode !== 'done') useItem(car);
    drive(car, inp, dt);
    if (demo) locate(car); else trackProgress(car, dt);
    if (!car.finished) { padHits(car); magnetPull(car, racers, dt); }
    if (!demo) engineSound(car);
  }
  slipstream(racers, dt);
  pickups(racers);
  oilHits(racers);
  bump(racers.filter(c => c.ghostT <= 0));
  for (const car of racers) {        // a shove can't put anyone into a barrier
    const hit = pushOut(car);
    if (hit) wallHit(car, hit, 0);
  }
}

function update(dt) {
  modeT += dt;
  shake *= Math.exp(-7 * dt);
  skidLevel = 0;
  for (const car of demos) tick(car, dt);
  for (const car of cars.values()) tick(car, dt);

  if (mode === 'lobby') {
    stepCars(demos, dt, true);
  } else if (mode === 'countdown') {
    const n = Math.floor(modeT);
    if (n !== lastBeep && n < COUNTDOWN) {
      lastBeep = n;
      vn.busy();
      sfx(() => vn.tone(440, 0.15, { type: 'square', gain: 0.06 }));
    }
    for (const car of cars.values()) {
      const inp = padInput(car);
      car.rev += ((inp.gas ? 1 : 0) - car.rev) * Math.min(1, dt * 6);   // rev on the grid
      car.steer += (inp.steer - car.steer) * Math.min(1, dt * 12);
      engineSound(car);
    }
    if (modeT >= COUNTDOWN) {
      mode = 'race';
      modeT = 0;
      raceT = 0;
      lastBeep = -1;
      sfx(() => vn.tone(880, 0.4, { type: 'square', gain: 0.07 }));
    }
  } else {
    if (mode === 'race') raceT += dt;
    stepCars([...cars.values()], dt, false);
    checkEnd();
    if (mode === 'podium') {
      busyT -= dt;
      if (busyT <= 0) { busyT = 1; vn.busy(); }
      if (Math.random() < dt * 6) confettiBurst(PANEL.x + Math.random() * PANEL.w, PANEL.y - 40, 6, ['#ffd23f', '#ffffff', finishers[0]?.color ?? '#ff4fd8'], true);
      if (modeT >= PODIUM) finalize();
    }
  }

  for (const b of boxes) { b.t = Math.max(0, b.t - dt); b.spin += dt * 1.6; }
  for (let s = slicks.length - 1; s >= 0; s--) {
    const o = slicks[s];
    o.life -= dt; o.safe -= dt;
    if (o.life <= 0) slicks.splice(s, 1);
  }
  for (const p of particles) {
    p.x += p.vx * dt; p.y += p.vy * dt;
    const drag = p.spark ? 0.9 : 0.94;
    p.vx *= drag; p.vy *= drag;
    p.life -= dt;
  }
  for (let i = particles.length - 1; i >= 0; i--) if (particles[i].life <= 0) particles.splice(i, 1);
  if (particles.length > 500) particles.splice(0, particles.length - 500);
  for (const q of confetti) {
    q.vy += 260 * dt;
    q.vx *= Math.exp(-1.6 * dt); q.vy *= Math.exp(-1.6 * dt);
    q.x += (q.vx + Math.sin(q.flip * 1.3) * 30) * dt; q.y += q.vy * dt;
    q.rot += q.vr * dt; q.flip += dt * 7;
    q.life -= dt;
  }
  for (let i = confetti.length - 1; i >= 0; i--) if (confetti[i].life <= 0 || confetti[i].y > H + 40) confetti.splice(i, 1);
  for (const f of gateFlashes) f.t += dt;
  while (gateFlashes.length && gateFlashes[0].t > 0.6) gateFlashes.shift();
  for (const b of banners) b.t += dt;
  while (banners.length && banners[0].t > banners[0].dur) banners.shift();

  if (skidGain) skidGain.gain.setTargetAtTime(audible() ? Math.min(0.05, skidLevel * 0.018) : 0, vn.audio().currentTime, 0.05);

  phoneT -= dt;
  if (phoneT <= 0) {
    phoneT = 0.25;
    tellPhones();
  }
}

// What each phone shows: position, lap, the held item and one status line.
function tellPhones() {
  const { order, pos, gone } = positions();
  const of = order.length + gone.length;
  for (const car of order) {
    const place = pos.get(car.id);
    const s = {
      mode, track: TD.name, laps: LAPS, lap: clamp(car.lap, 1, LAPS), pos: place, of,
      item: mode === 'race' && !car.finished ? car.item : null, rolling: mode === 'race' && car.rollT > 0, msg: '', tone: '',
    };
    if (mode === 'race' && !car.finished) {
      const g = nextGate(car);
      s.next = g.finish ? (car.lap === LAPS ? 'finish' : car.lap === 0 ? 'start' : 'line') : g.n;
    }
    if (mode === 'lobby') s.msg = `Slot ${car.slot + 1} · ${TD.tip}`;
    else if (mode === 'countdown') s.msg = `Get ready… ${Math.max(1, COUNTDOWN - Math.floor(modeT))} · hold Gas on GO!`;
    else if (car.finished) { s.msg = `Finished ${ordinal(place)} · ${fmtTime(car.finishTime)}`; s.tone = 'good'; }
    else if (mode !== 'race') s.msg = `Race over · you were ${ordinal(place)}`;
    else if (car.lateT > 0) { s.msg = "You're in! Starting from the back of the grid"; s.tone = 'hot'; }
    else if (car.spinT > 0) { s.msg = 'Spun out!'; s.tone = 'bad'; }
    else if (car.missed) { s.msg = nextGate(car).finish ? 'Missed a checkpoint! Turn back' : `Missed gate ${nextGate(car).n}! Turn back`; s.tone = 'bad'; }
    else if (car.wrongT > 0.8) { s.msg = 'Wrong way!'; s.tone = 'bad'; }
    else if (car.drift && driftLevel(car) > 0) { s.msg = `Drift ${'⚡'.repeat(driftLevel(car))} · let go of Brake to boost`; s.tone = 'hot'; }
    else if (car.boostT > 0) { s.msg = 'BOOST!'; s.tone = 'hot'; }
    else if (car.lap === LAPS) { s.msg = 'FINAL LAP'; s.tone = 'hot'; }
    else s.msg = `Lap ${s.lap}/${LAPS}`;
    const key = JSON.stringify(s);
    if (key !== car.phoneKey) {
      car.phoneKey = key;
      vn.phoneState(car.id, s);
    }
  }
}

// ---- drawing -----------------------------------------------------------------------
const c = vn.canvas({ background: '#24502a' });
const ctx = c.ctx;
let view = { s: 1, ox: 0, oy: 0 };
let bg = null, bgKey = '';

const trackPath = new Path2D();
for (let i = 0; i < T.M; i++) i === 0 ? trackPath.moveTo(T.X[i], T.Y[i]) : trackPath.lineTo(T.X[i], T.Y[i]);
trackPath.closePath();

// Kerbs only on the bends: contiguous runs of samples with a tight radius.
const kerbPaths = (() => {
  const out = [];
  const tight = i => Math.abs(T.K[i]) > 1 / 380;
  let start = -1;
  for (let i = 0; i < T.M; i++) if (!tight(i)) { start = i; break; }
  if (start < 0) return [trackPath];
  let run = null;
  for (let k = 1; k <= T.M; k++) {
    const i = (start + k) % T.M;
    if (tight(i)) {
      if (!run) { run = new Path2D(); run.moveTo(T.X[(i - 2 + T.M) % T.M], T.Y[(i - 2 + T.M) % T.M]); }
      run.lineTo(T.X[i], T.Y[i]);
    } else if (run) {
      run.lineTo(T.X[i], T.Y[i]);
      out.push(run);
      run = null;
    }
  }
  if (run) out.push(run);
  return out;
})();

// Checkpoint gates: a line across the road and a numbered post just beyond the
// barrier on each side, where there's room (not off screen, not on other road).
const POST_R = 21;
const gatePosts = T.gates.map(g => {
  const off = WALL + BARRIER + POST_R + 3;
  return [-1, 1].map(side => ({ x: g.x - g.ty * off * side, y: g.y + g.tx * off * side }))
    .filter(p => p.x > POST_R + 4 && p.x < W - POST_R - 4 && p.y > POST_R + 4 && p.y < H - POST_R - 4
      && T.wall(p.x, p.y).depth <= -(BARRIER + POST_R));
});

// Trees, scattered where they won't touch the track, the gravel, the gate posts or the infield panel.
const trees = (() => {
  const rnd = vn.rng(11 + TRACKS.indexOf(TD));
  const out = [];
  const zone = [PANEL.x - 30, MID_Y - 90, PANEL.x + PANEL.w + 30, PANEL.y + 400];
  for (let tries = 0; tries < 1200 && out.length < 46; tries++) {
    const x = 30 + rnd() * (W - 60), y = 30 + rnd() * (H - 60), r = 16 + rnd() * 18;
    if (T.nearest(x, y)[1] < HALF + KERB + r + 18) continue;
    if (x > zone[0] && x < zone[2] && y > zone[1] && y < zone[3]) continue;
    if (TD.cut && TD.cut.some(([cx, cy], k) => k && Math.hypot(x - (cx + TD.cut[k - 1][0]) / 2, y - (cy + TD.cut[k - 1][1]) / 2) < 260)) continue;
    if (out.some(t => Math.hypot(t.x - x, t.y - y) < t.r + r + 6)) continue;
    if (gatePosts.flat().some(p => Math.hypot(p.x - x, p.y - y) < POST_R + r + 10)) continue;
    out.push({ x, y, r, hue: 100 + rnd() * 40, l: 22 + rnd() * 8 });
  }
  return out;
})();

function fitView() {
  const s = Math.min(c.width / W, c.height / H);
  view = { s, ox: (c.width - W * s) / 2, oy: (c.height - H * s) / 2 };
}

function worldTransform(g, dpr, sx = 0, sy = 0) {
  g.setTransform(dpr * view.s, 0, 0, dpr * view.s, dpr * (view.ox + sx), dpr * (view.oy + sy));
}

function drawBackground() {
  const key = `${c.canvas.width}x${c.canvas.height}`;
  if (bg && bgKey === key) return;
  bgKey = key;
  bg = document.createElement('canvas');
  bg.width = c.canvas.width;
  bg.height = c.canvas.height;
  const g = bg.getContext('2d');
  // grass with mowing stripes (covers the letterbox too)
  g.fillStyle = '#2c5e31';
  g.fillRect(0, 0, bg.width, bg.height);
  worldTransform(g, c.dpr);
  g.fillStyle = 'rgba(255,255,255,0.035)';
  for (let x = -H; x < W + H; x += 120) {
    g.beginPath();
    g.moveTo(x, -200); g.lineTo(x + 60, -200); g.lineTo(x + 60 + H + 400, H + 200); g.lineTo(x + H + 400, H + 200);
    g.fill();
  }
  // Barriers. Each surface (the track band, the gravel cut) is stroked wider by
  // BARRIER first; the surfaces painted over them afterwards leave exactly the
  // outline of the drivable region showing, which is what T.wall() collides with.
  const cutPath = TD.cut ? new Path2D() : null;
  TD.cut?.forEach(([x, y], k) => k ? cutPath.lineTo(x, y) : cutPath.moveTo(x, y));
  const surfaces = [[trackPath, WALL], ...(cutPath ? [[cutPath, HALF]] : [])];
  const strokeAll = (style, extra, dash = []) => {
    g.strokeStyle = style;
    g.setLineDash(dash);
    for (const [path, lim] of surfaces) { g.lineWidth = 2 * (lim + extra); g.stroke(path); }
  };
  g.lineJoin = 'round';
  g.lineCap = 'round';
  g.save();
  g.translate(4, 6);
  strokeAll('rgba(0,0,0,0.32)', BARRIER);           // the wall's shadow on the grass
  g.restore();
  strokeAll('#1c1f26', BARRIER);                     // outer edge
  strokeAll('#dfe2e8', BARRIER - 2.5);               // the wall
  g.lineCap = 'butt';                                // (round caps would fill the gaps of a stroke this fat)
  strokeAll('#2f6fe0', BARRIER - 2.5, [30, 30]);     // painted blocks, so it reads as a barrier
  g.lineCap = 'round';
  strokeAll('#1c1f26', 2);                           // inner edge
  g.setLineDash([]);
  // the gravel trap of the shortcut, under the track so the tarmac covers its ends
  if (TD.cut) {
    g.strokeStyle = '#b8925c';
    g.lineWidth = TW;
    g.stroke(cutPath);
    const rnd = vn.rng(5);
    g.fillStyle = 'rgba(90,64,34,0.35)';
    for (let k = 0; k < 500; k++) {
      const s = Math.floor(rnd() * (TD.cut.length - 1));
      const [ax, ay] = TD.cut[s], [bx, by] = TD.cut[s + 1];
      const f = rnd(), off = (rnd() - 0.5) * (TW - 16);
      const len = Math.hypot(bx - ax, by - ay);
      g.fillRect(ax + (bx - ax) * f - (by - ay) / len * off, ay + (by - ay) * f + (bx - ax) / len * off, 3, 3);
    }
    // lightning marks: boost through here
    g.fillStyle = 'rgba(255,230,120,0.75)';
    const mid = TD.cut[Math.floor(TD.cut.length / 2)];
    for (const dx of [-90, 0, 90]) bolt(g, mid[0] + dx, mid[1], 22);
  }
  // run-off up to the barriers, kerbs on the bends, edge lines, tarmac
  g.strokeStyle = '#4a4e58';
  g.lineWidth = 2 * WALL;
  g.stroke(trackPath);
  g.lineCap = 'butt';
  for (const p of kerbPaths) {
    g.setLineDash([]);
    g.strokeStyle = '#d8323c';
    g.lineWidth = 2 * WALL;
    g.stroke(p);
    g.setLineDash([18, 18]);
    g.strokeStyle = '#f2f2f2';
    g.stroke(p);
  }
  g.setLineDash([]);
  g.lineCap = 'round';
  g.strokeStyle = '#e9e9ee';
  g.lineWidth = TW + 8;
  g.stroke(trackPath);
  g.strokeStyle = '#3a3d45';
  g.lineWidth = TW;
  g.stroke(trackPath);
  g.strokeStyle = 'rgba(255,255,255,0.03)';
  g.lineWidth = TW * 0.45;
  g.stroke(trackPath);
  // the figure 8's flat crossing: yellow hatching, so nobody's surprised
  if (TD.cross) {
    g.save();
    g.beginPath();
    g.arc(TD.cross[0], TD.cross[1], HALF + 6, 0, Math.PI * 2);
    g.clip();
    g.strokeStyle = 'rgba(255,210,63,0.33)';
    g.lineWidth = 9;
    for (let k = -120; k <= 120; k += 26) {
      g.beginPath();
      g.moveTo(TD.cross[0] + k - 100, TD.cross[1] - 100); g.lineTo(TD.cross[0] + k + 100, TD.cross[1] + 100);
      g.stroke();
    }
    g.restore();
  }
  // direction chevrons (not on bends, the crossing or near pads)
  g.strokeStyle = 'rgba(255,255,255,0.10)';
  g.lineWidth = 6;
  g.lineCap = 'round';
  const step = Math.round(330 / T.ds);
  for (let i = Math.round(160 / T.ds); i < T.M - step / 2; i += step) {
    if (Math.abs(T.K[i]) > 1 / 300) continue;
    if (TD.cross && Math.hypot(T.X[i] - TD.cross[0], T.Y[i] - TD.cross[1]) < 140) continue;
    if (pads.some(p => Math.hypot(T.X[i] - p.x, T.Y[i] - p.y) < 90)) continue;
    g.save();
    g.translate(T.X[i], T.Y[i]);
    g.rotate(Math.atan2(T.TY[i], T.TX[i]));
    for (const off of [-14, 10]) {
      g.beginPath();
      g.moveTo(off - 12, -22); g.lineTo(off + 6, 0); g.lineTo(off - 12, 22);
      g.stroke();
    }
    g.restore();
  }
  // start/finish: a chequered band across the track at sample 0
  g.save();
  g.translate(T.X[0], T.Y[0]);
  g.rotate(Math.atan2(T.TY[0], T.TX[0]));
  const sq = TW / 10;
  for (let row = 0; row < 2; row++) {
    for (let k = 0; k < 10; k++) {
      g.fillStyle = (row + k) % 2 ? '#111' : '#f4f4f4';
      g.fillRect(-sq + row * sq, -HALF + k * sq, sq, sq);
    }
  }
  g.restore();
  // grid boxes
  g.strokeStyle = 'rgba(255,255,255,0.55)';
  g.lineWidth = 3;
  g.lineCap = 'butt';
  for (let s = 0; s < 8; s++) {
    const p = gridPose(s);
    g.save();
    g.translate(p.x, p.y);
    g.rotate(p.a);
    g.beginPath();
    g.moveTo(CAR_L / 2 + 6, -CAR_W / 2 - 5); g.lineTo(CAR_L / 2 + 6, CAR_W / 2 + 5);
    g.moveTo(CAR_L / 2 + 6, -CAR_W / 2 - 5); g.lineTo(CAR_L / 2 - 6, -CAR_W / 2 - 5);
    g.moveTo(CAR_L / 2 + 6, CAR_W / 2 + 5); g.lineTo(CAR_L / 2 - 6, CAR_W / 2 + 5);
    g.stroke();
    g.restore();
  }
  // trees
  for (const t of trees) {
    g.fillStyle = 'rgba(0,0,0,0.25)';
    g.beginPath(); g.arc(t.x + 6, t.y + 8, t.r, 0, Math.PI * 2); g.fill();
    g.fillStyle = `hsl(${t.hue} 45% ${t.l}%)`;
    g.beginPath(); g.arc(t.x, t.y, t.r, 0, Math.PI * 2); g.fill();
    g.fillStyle = `hsl(${t.hue} 45% ${t.l + 8}%)`;
    g.beginPath(); g.arc(t.x - t.r * 0.3, t.y - t.r * 0.3, t.r * 0.55, 0, Math.PI * 2); g.fill();
  }
  // gates: a dashed line across the road (the finish line has its chequers) and the posts
  g.lineCap = 'round';
  T.gates.forEach((gate, k) => {
    if (!gate.finish) {
      g.strokeStyle = 'rgba(255,255,255,0.42)';
      g.lineWidth = 5;
      g.setLineDash([14, 12]);
      g.beginPath();
      g.moveTo(gate.x + gate.ty * (WALL - 3), gate.y - gate.tx * (WALL - 3));
      g.lineTo(gate.x - gate.ty * (WALL - 3), gate.y + gate.tx * (WALL - 3));
      g.stroke();
      g.setLineDash([]);
    }
    for (const p of gatePosts[k]) drawPost(g, p, gate, null);
  });
}

// A gate's post: a dark disc with the gate's number (a chequered flag for the
// finish), ringed in a player's colour when it's their next gate.
function drawPost(g, p, gate, ring, pulse = 0) {
  g.save();
  g.translate(p.x, p.y);
  g.fillStyle = 'rgba(0,0,0,0.35)';
  g.beginPath(); g.arc(3, 4, POST_R, 0, Math.PI * 2); g.fill();
  g.fillStyle = '#14161c';
  g.beginPath(); g.arc(0, 0, POST_R, 0, Math.PI * 2); g.fill();
  if (gate.finish) {
    g.save();
    g.beginPath(); g.arc(0, 0, POST_R - 4, 0, Math.PI * 2); g.clip();
    const q = (POST_R - 4) / 2;
    for (let i = -2; i < 2; i++) for (let j = -2; j < 2; j++) {
      g.fillStyle = (i + j) & 1 ? '#111' : '#f4f4f4';
      g.fillRect(i * q, j * q, q, q);
    }
    g.restore();
  } else {
    g.fillStyle = '#fff';
    g.font = `900 27px ${FONT}`;
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    g.fillText(String(gate.n), 0, 1.5);
  }
  g.strokeStyle = ring ?? 'rgba(255,255,255,0.85)';
  g.lineWidth = ring ? 5 + 2 * pulse : 3;
  g.beginPath(); g.arc(0, 0, POST_R + (ring ? 1 + 2 * pulse : 0), 0, Math.PI * 2); g.stroke();
  g.restore();
}

// Each racer's next gate lights up in their colour: the line across the road is
// split between everyone heading for it, and the posts get a ring. Passing a gate
// flashes it in the passer's colour.
function drawGates(t) {
  const lit = new Map();
  if (mode === 'race') {
    for (const car of [...cars.values()].sort((a, b) => a.index - b.index)) {
      if (car.finished) continue;
      const g = nextGate(car);
      if (!lit.has(g)) lit.set(g, []);
      lit.get(g).push(car.color);
    }
  }
  const pulse = 0.5 + 0.5 * Math.sin(t * 7);
  const across = (gate, along, width, styleFor, n = 1) => {
    // n equal pieces from one barrier to the other, `along` px down the road
    const cx = gate.x + gate.tx * along, cy = gate.y + gate.ty * along;
    for (let k = 0; k < n; k++) {
      const a = -WALL + 4 + (2 * WALL - 8) * k / n, b = -WALL + 4 + (2 * WALL - 8) * (k + 1) / n;
      ctx.strokeStyle = styleFor(k);
      ctx.lineWidth = width;
      ctx.beginPath();
      ctx.moveTo(cx - gate.ty * a, cy + gate.tx * a);
      ctx.lineTo(cx - gate.ty * b, cy + gate.tx * b);
      ctx.stroke();
    }
  };
  ctx.lineCap = 'butt';
  for (const [gate, colors] of lit) {
    const along = gate.finish ? -26 : 0;     // the finish lights up just before its chequers
    ctx.globalAlpha = 0.28 + 0.12 * pulse;
    across(gate, along, 36, () => colors.length === 1 ? colors[0] : '#ffffff');
    ctx.globalAlpha = 0.8 + 0.2 * pulse;
    across(gate, along, 15, k => colors[k], colors.length);
    ctx.globalAlpha = 1;
    const k = T.gates.indexOf(gate);
    for (const p of gatePosts[k]) drawPost(ctx, p, gate, colors.length === 1 ? colors[0] : '#ffffff', pulse);
  }
  for (const f of gateFlashes) {
    const a = 1 - f.t / 0.6;
    ctx.globalAlpha = Math.max(0, a);
    across(f.g, f.g.finish ? -26 : 0, 12 + 40 * (1 - a), () => f.color);
  }
  ctx.globalAlpha = 1;
  ctx.lineCap = 'round';
}

function bolt(g, x, y, s) {
  g.beginPath();
  g.moveTo(x + s * 0.15, y - s);
  g.lineTo(x - s * 0.45, y + s * 0.12);
  g.lineTo(x - s * 0.02, y + s * 0.12);
  g.lineTo(x - s * 0.18, y + s);
  g.lineTo(x + s * 0.45, y - s * 0.15);
  g.lineTo(x + s * 0.02, y - s * 0.15);
  g.closePath();
  g.fill();
}

// Item icons, drawn (not emoji) so they look the same on every projector.
function drawIcon(kind, x, y, r) {
  const g = ctx;
  g.save();
  g.translate(x, y);
  g.lineJoin = 'round';
  g.lineCap = 'round';
  if (kind === 'turbo') {
    g.fillStyle = '#ffd23f';
    g.beginPath(); g.moveTo(-r * 0.75, -r * 0.6); g.lineTo(0, 0); g.lineTo(-r * 0.75, r * 0.6); g.lineTo(-r * 0.35, 0); g.closePath(); g.fill();
    g.fillStyle = '#ff7a3a';
    g.beginPath(); g.moveTo(-r * 0.05, -r * 0.6); g.lineTo(r * 0.75, 0); g.lineTo(-r * 0.05, r * 0.6); g.lineTo(r * 0.3, 0); g.closePath(); g.fill();
  } else if (kind === 'oil') {
    g.fillStyle = '#1b1a22';
    g.strokeStyle = '#b9b0ff';
    g.lineWidth = Math.max(1.5, r * 0.1);
    g.beginPath(); g.moveTo(0, -r * 0.8); g.bezierCurveTo(r * 0.7, -r * 0.05, r * 0.6, r * 0.75, 0, r * 0.75);
    g.bezierCurveTo(-r * 0.6, r * 0.75, -r * 0.7, -r * 0.05, 0, -r * 0.8); g.fill(); g.stroke();
    g.fillStyle = '#8a7cff';
    g.beginPath(); g.ellipse(-r * 0.18, r * 0.25, r * 0.13, r * 0.22, 0.4, 0, Math.PI * 2); g.fill();
  } else if (kind === 'shield') {
    g.fillStyle = 'rgba(90,209,255,0.35)';
    g.strokeStyle = '#5ad1ff';
    g.lineWidth = r * 0.18;
    g.beginPath(); g.moveTo(0, -r * 0.75); g.lineTo(r * 0.62, -r * 0.45); g.lineTo(r * 0.5, r * 0.3); g.lineTo(0, r * 0.8);
    g.lineTo(-r * 0.5, r * 0.3); g.lineTo(-r * 0.62, -r * 0.45); g.closePath(); g.fill(); g.stroke();
  } else if (kind === 'magnet') {
    g.strokeStyle = '#ff4f6a';
    g.lineWidth = r * 0.36;
    g.lineCap = 'butt';
    g.beginPath(); g.arc(0, -r * 0.05, r * 0.42, Math.PI, 0, true); g.stroke();
    g.beginPath(); g.moveTo(-r * 0.42, -r * 0.05); g.lineTo(-r * 0.42, -r * 0.45); g.moveTo(r * 0.42, -r * 0.05); g.lineTo(r * 0.42, -r * 0.45); g.stroke();
    g.strokeStyle = '#e8ecf5';
    g.beginPath(); g.moveTo(-r * 0.42, -r * 0.45); g.lineTo(-r * 0.42, -r * 0.72); g.moveTo(r * 0.42, -r * 0.45); g.lineTo(r * 0.42, -r * 0.72); g.stroke();
  } else if (kind === 'ghost') {
    g.fillStyle = '#e9e6ff';
    g.beginPath(); g.arc(0, -r * 0.15, r * 0.55, Math.PI, 0);
    g.lineTo(r * 0.55, r * 0.7);
    for (let k = 0; k < 3; k++) g.quadraticCurveTo(r * (0.37 - k * 0.37), r * 0.4, r * (0.18 - k * 0.37), r * 0.7);
    g.closePath(); g.fill();
    g.fillStyle = '#2a2540';
    g.beginPath(); g.arc(-r * 0.2, -r * 0.18, r * 0.1, 0, Math.PI * 2); g.arc(r * 0.2, -r * 0.18, r * 0.1, 0, Math.PI * 2); g.fill();
  }
  g.restore();
}

function drawPads(t) {
  for (const p of pads) {
    ctx.save();
    ctx.translate(p.x, p.y);
    ctx.rotate(p.a);
    ctx.fillStyle = 'rgba(20,16,8,0.75)';
    roundRect(ctx, -32, -24, 64, 48, 10);
    ctx.fill();
    ctx.strokeStyle = 'rgba(255,210,63,0.9)';
    ctx.lineWidth = 2.5;
    ctx.stroke();
    for (let k = 0; k < 3; k++) {
      const glow = 0.35 + 0.65 * Math.max(0, Math.sin(t * 9 - k * 1.3));
      ctx.strokeStyle = `rgba(255,${150 + 60 * glow | 0},40,${0.35 + 0.65 * glow})`;
      ctx.lineWidth = 6;
      ctx.lineCap = 'round';
      ctx.lineJoin = 'round';
      ctx.beginPath();
      ctx.moveTo(-18 + k * 13, -13); ctx.lineTo(-7 + k * 13, 0); ctx.lineTo(-18 + k * 13, 13);
      ctx.stroke();
    }
    ctx.restore();
  }
}

function drawBoxes(t) {
  for (const b of boxes) {
    const grow = b.t > 0 ? Math.max(0, 1 - b.t / 0.35) * (b.t < 0.35 ? 1 : 0) : 1;
    if (grow <= 0) continue;
    const s = 15 * grow * (1 + 0.06 * Math.sin(t * 5 + b.spin));
    ctx.save();
    ctx.translate(b.x, b.y);
    ctx.fillStyle = 'rgba(0,0,0,0.3)';
    ctx.beginPath(); ctx.arc(4, 6, s, 0, Math.PI * 2); ctx.fill();
    ctx.rotate(b.spin);
    const hue = (t * 90 + b.spin * 40) % 360;
    ctx.fillStyle = `hsla(${hue}, 90%, 60%, 0.85)`;
    roundRect(ctx, -s, -s, s * 2, s * 2, s * 0.4);
    ctx.fill();
    ctx.strokeStyle = 'rgba(255,255,255,0.9)';
    ctx.lineWidth = 2.5;
    ctx.stroke();
    ctx.rotate(-b.spin * 2);
    ctx.fillStyle = '#fff';
    ctx.beginPath();
    for (let k = 0; k < 8; k++) {
      const rr = k % 2 ? s * 0.22 : s * 0.7;
      const a = k * Math.PI / 4;
      ctx.lineTo(Math.cos(a) * rr, Math.sin(a) * rr);
    }
    ctx.closePath();
    ctx.fill();
    ctx.restore();
  }
}

function drawSlicks() {
  for (const o of slicks) {
    const a = Math.min(1, o.life / 1.5);
    ctx.save();
    ctx.translate(o.x, o.y);
    ctx.rotate(o.rot);
    ctx.globalAlpha = a;
    ctx.fillStyle = '#141219';
    ctx.beginPath();
    for (let k = 0; k <= 10; k++) {
      const ang = k / 10 * Math.PI * 2;
      const rr = o.r * (0.82 + 0.22 * Math.sin(ang * 3 + o.rot));
      ctx.lineTo(Math.cos(ang) * rr, Math.sin(ang) * rr * 0.8);
    }
    ctx.fill();
    ctx.fillStyle = 'rgba(138,124,255,0.45)';
    ctx.beginPath(); ctx.ellipse(-o.r * 0.2, -o.r * 0.15, o.r * 0.35, o.r * 0.12, 0.5, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = 'rgba(255,79,216,0.3)';
    ctx.beginPath(); ctx.ellipse(o.r * 0.25, o.r * 0.12, o.r * 0.25, o.r * 0.08, -0.3, 0, Math.PI * 2); ctx.fill();
    ctx.restore();
  }
  ctx.globalAlpha = 1;
}

function drawCar(car, alpha, t) {
  ctx.save();
  ctx.translate(car.x, car.y);
  ctx.rotate(car.a);
  if (car.ghostT > 0) alpha *= 0.35 + 0.15 * Math.sin(t * 20);
  ctx.globalAlpha = alpha;
  // boost flame
  if (car.boostT > 0) {
    const big = car.boostKind === 'turbo' ? 1.4 : car.boostKind === 'drift' ? 1.15 : 1;
    const len = (18 + Math.random() * 14) * big;
    ctx.fillStyle = car.boostKind === 'drift' ? '#5ad1ff' : '#ff7a3a';
    ctx.beginPath(); ctx.moveTo(-CAR_L / 2, -7); ctx.lineTo(-CAR_L / 2 - len, 0); ctx.lineTo(-CAR_L / 2, 7); ctx.fill();
    ctx.fillStyle = '#fff3b0';
    ctx.beginPath(); ctx.moveTo(-CAR_L / 2, -4); ctx.lineTo(-CAR_L / 2 - len * 0.55, 0); ctx.lineTo(-CAR_L / 2, 4); ctx.fill();
  }
  ctx.fillStyle = 'rgba(0,0,0,0.35)';
  roundRect(ctx, -CAR_L / 2 + 3, -CAR_W / 2 + 4, CAR_L, CAR_W, 7);
  ctx.fill();
  ctx.fillStyle = '#15161a';
  ctx.fillRect(-CAR_L / 2 + 4, -CAR_W / 2 - 3, 11, 6);
  ctx.fillRect(-CAR_L / 2 + 4, CAR_W / 2 - 3, 11, 6);
  for (const side of [-1, 1]) {
    ctx.save();
    ctx.translate(CAR_L / 2 - 10, side * (CAR_W / 2));
    ctx.rotate(car.steer * 0.45);
    ctx.fillRect(-5.5, -3, 11, 6);
    ctx.restore();
  }
  ctx.fillStyle = car.color;
  roundRect(ctx, -CAR_L / 2, -CAR_W / 2 + 2, CAR_L, CAR_W - 4, 7);
  ctx.fill();
  ctx.fillStyle = shade(car.color, -0.4);
  ctx.fillRect(-CAR_L / 2 - 2, -CAR_W / 2 + 1, 5, CAR_W - 2);
  ctx.fillStyle = 'rgba(255,255,255,0.8)';
  ctx.fillRect(9, -2, 13, 4);
  ctx.fillRect(-19, -2, 12, 4);
  ctx.fillStyle = 'rgba(12,16,26,0.88)';
  roundRect(ctx, -5, -6, 13, 12, 4);
  ctx.fill();
  ctx.restore();
  // shield bubble
  if (car.shieldT > 0) {
    const fade = car.shieldT < 1 ? (Math.sin(t * 30) > 0 ? 1 : 0.3) : 1;
    ctx.globalAlpha = alpha * fade;
    ctx.strokeStyle = '#5ad1ff';
    ctx.lineWidth = 3;
    ctx.fillStyle = 'rgba(90,209,255,0.16)';
    ctx.beginPath(); ctx.arc(car.x, car.y, 32 + Math.sin(t * 6) * 2, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
    ctx.globalAlpha = 1;
  }
  // slipstream lines
  if (car.draft > 0 && !car.finished) {
    ctx.strokeStyle = 'rgba(255,255,255,0.45)';
    ctx.lineWidth = 2;
    const fx = Math.cos(car.a), fy = Math.sin(car.a);
    for (const side of [-1, 1]) {
      const o = side * (CAR_W * 0.8);
      const ph = (t * 3 % 1) * 20;
      ctx.beginPath();
      ctx.moveTo(car.x - fy * o + fx * (20 - ph), car.y + fx * o + fy * (20 - ph));
      ctx.lineTo(car.x - fy * o - fx * (30 + ph), car.y + fx * o - fy * (30 + ph));
      ctx.stroke();
    }
  }
  ctx.globalAlpha = 1;
}

function drawMagnets(list, t) {
  for (const car of list) {
    const o = car.magnetTo;
    if (!o || car.magnetT <= 0) continue;
    const d = dist(car, o);
    const nx = (o.x - car.x) / d, ny = (o.y - car.y) / d;
    ctx.strokeStyle = 'rgba(255,79,106,0.85)';
    ctx.lineWidth = 3;
    ctx.beginPath();
    const n = Math.max(3, Math.floor(d / 22));
    for (let k = 0; k <= n; k++) {
      const f = k / n;
      const wig = k === 0 || k === n ? 0 : (Math.sin(t * 40 + k * 2.1) * 8);
      ctx.lineTo(car.x + nx * d * f - ny * wig, car.y + ny * d * f + nx * wig);
    }
    ctx.stroke();
  }
}

function label(text, x, y, color, size, item, rolling, t) {
  ctx.font = `800 ${size}px ${FONT}`;
  const w = ctx.measureText(text).width;
  const h = size + 8;
  const badge = item ? h + 4 : 0;
  ctx.fillStyle = 'rgba(8,10,16,0.66)';
  roundRect(ctx, x - w / 2 - 14, y - h / 2, w + 24 + badge, h, h / 2);
  ctx.fill();
  ctx.fillStyle = color;
  ctx.beginPath();
  ctx.arc(x - w / 2 - 3, y, 4.5, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = '#fff';
  ctx.textAlign = 'left';
  ctx.textBaseline = 'middle';
  ctx.fillText(text, x - w / 2 + 6, y + 1);
  if (item) {
    const bx = x + w / 2 + 10 + h / 2, r = h / 2 - 1;
    ctx.fillStyle = rolling ? `hsl(${t * 600 % 360} 70% 45%)` : '#3a3f52';
    ctx.beginPath(); ctx.arc(bx, y, r, 0, Math.PI * 2); ctx.fill();
    if (!rolling) { ctx.strokeStyle = ITEMS[item].color; ctx.lineWidth = 2; ctx.stroke(); }
    drawIcon(rolling ? ITEM_KINDS[Math.floor(t * 12) % ITEM_KINDS.length] : item, bx, y, r * 0.95);
  }
}

function bigText(text, x, y, size, color = '#fff', align = 'center') {
  ctx.font = `900 ${size}px ${FONT}`;
  ctx.textAlign = align;
  ctx.textBaseline = 'middle';
  ctx.lineJoin = 'round';
  ctx.lineWidth = size * 0.14;
  ctx.strokeStyle = 'rgba(0,0,0,0.6)';
  ctx.strokeText(text, x, y);
  ctx.fillStyle = color;
  ctx.fillText(text, x, y);
}

function smallText(text, x, y, size, color = 'rgba(255,255,255,0.85)', weight = 700, align = 'center', maxW = Infinity) {
  ctx.font = `${weight} ${size}px ${FONT}`;
  const w = ctx.measureText(text).width;
  if (w > maxW) ctx.font = `${weight} ${Math.floor(size * maxW / w)}px ${FONT}`;
  ctx.textAlign = align;
  ctx.textBaseline = 'middle';
  ctx.fillStyle = color;
  ctx.fillText(text, x, y);
}

// Where the panel may go: in the lobby it starts higher (TD.lobbyY) and stops
// above the engine's info box when that box sits under it.
function panelBox() {
  const top = mode === 'lobby' ? (TD.lobbyY ?? PANEL.y) : PANEL.y;
  let bottom = top + 420;
  const r = vn.overlays?.info;
  if (r && mode === 'lobby') {
    const x0 = (r.x - view.ox) / view.s, x1 = (r.x + r.w - view.ox) / view.s, y0 = (r.y - view.oy) / view.s;
    if (x1 > PANEL.x && x0 < PANEL.x + PANEL.w && y0 > top) bottom = Math.min(bottom, y0 - 14);
  }
  return { top, bottom };
}

const ATTRACT_H = 330;
function drawAttract() {
  const { top, bottom } = panelBox();
  const s = clamp((bottom - top) / ATTRACT_H, 0.62, 1);
  const cx = PANEL.x + PANEL.w / 2;
  ctx.save();
  ctx.translate(cx, top);
  ctx.scale(s, s);
  bigText('LOOP RACERS', 0, 40, Math.min(76, PANEL.w * 0.17), '#fff');
  bigText(TD.name.toUpperCase(), 0, 104, 34, '#ffd23f');
  smallText(`${LAPS} laps · up to 8 drivers`, 0, 148, 25);
  // pickups legend
  ITEM_KINDS.forEach((k, i) => {
    const x = (i - 2) * 82;
    ctx.fillStyle = 'rgba(8,10,16,0.55)';
    ctx.beginPath(); ctx.arc(x, 204, 24, 0, Math.PI * 2); ctx.fill();
    drawIcon(k, x, 204, 22);
    smallText(ITEMS[k].name.replace(' Slick', ''), x, 243, 17, 'rgba(255,255,255,0.85)');
  });
  smallText(TD.tip, 0, 282, 21, 'rgba(255,255,255,0.85)', 600, 'center', PANEL.w + 120);
  if (record) smallText(`Track record ${fmtTime(record.time)} · ${record.name}`, 0, 314, 20, '#9fd3ff', 700);
  ctx.restore();
}

function drawPanel() {
  const { order, pos, gone } = positions();
  if (mode === 'lobby' && !order.length) return drawAttract();
  if (mode === 'podium' || mode === 'done') return drawPodium();
  if (mode === 'countdown') return;   // the countdown and the track's tip have the infield
  const rows = [];
  if (mode === 'lobby') {
    for (const car of order) rows.push({ left: `${car.slot + 1}`, name: car.name, color: car.color, right: 'ready' });
  } else {
    const all = [
      ...order.map(car => ({ car, p: pos.get(car.id) })),
      ...gone.map(f => ({ f, p: finishers.indexOf(f) + 1 })),
    ].sort((a, b) => a.p - b.p);
    for (const { car, f, p } of all) {
      if (f) rows.push({ left: `${p}`, name: f.name, color: f.color, right: fmtTime(f.time), done: true });
      else rows.push({
        left: `${p}`, name: car.name, color: car.color, item: car.item, rolling: car.rollT > 0,
        right: car.finished ? fmtTime(car.finishTime) : mode === 'countdown' ? 'ready' : `lap ${clamp(car.lap, 1, LAPS)}/${LAPS}`,
        done: car.finished,
      });
    }
  }
  const header = mode === 'lobby'
    ? `${TD.name} · ${LAPS} laps`
    : mode === 'race'
      ? `Lap ${clamp(Math.max(1, ...order.map(c => c.finished ? LAPS : c.lap)), 1, LAPS)}/${LAPS} · ${fmtTime(raceT)}`
      : `${TD.name} · ${LAPS} laps`;
  const { top, bottom } = panelBox();
  const headH = 52;
  const rowH = clamp(Math.floor((bottom - top - headH - 12) / Math.max(1, rows.length)), 27, rows.length > 6 ? 36 : 40);
  const h = headH + rows.length * rowH + 12;
  ctx.fillStyle = 'rgba(8,10,16,0.62)';
  roundRect(ctx, PANEL.x, top, PANEL.w, h, 18);
  ctx.fill();
  ctx.font = `800 23px ${FONT}`;
  ctx.textBaseline = 'middle';
  ctx.textAlign = 'left';
  ctx.fillStyle = '#9fd3ff';
  ctx.fillText(header.toUpperCase(), PANEL.x + 22, top + 29);
  const t = performance.now() / 1000;
  rows.forEach((r, i) => {
    const y = top + headH + i * rowH + rowH / 2;
    ctx.font = `900 23px ${FONT}`;
    ctx.fillStyle = 'rgba(255,255,255,0.6)';
    ctx.textAlign = 'right';
    ctx.fillText(r.left, PANEL.x + 44, y);
    ctx.fillStyle = r.color;
    roundRect(ctx, PANEL.x + 56, y - 9, 26, 18, 5);
    ctx.fill();
    ctx.textAlign = 'left';
    ctx.fillStyle = '#fff';
    ctx.font = `800 23px ${FONT}`;
    ctx.fillText(r.name, PANEL.x + 92, y);
    ctx.textAlign = 'right';
    ctx.font = `700 20px ${FONT}`;
    ctx.fillStyle = r.done || r.right.includes(':') ? '#ffe066' : 'rgba(255,255,255,0.75)';
    ctx.fillText(r.right, PANEL.x + PANEL.w - 20, y);
    if (r.item) drawIcon(r.rolling ? ITEM_KINDS[Math.floor(t * 12) % ITEM_KINDS.length] : r.item, PANEL.x + PANEL.w - 122, y, 16);
  });
}

function drawPodium() {
  const cx = PANEL.x + PANEL.w / 2, base = PANEL.y + 330;
  const top = [...finishers.slice(0, 3)];
  bigText('PODIUM', cx, PANEL.y + 30, 44, '#ffd23f');
  const spots = [
    { i: 1, dx: -130, h: 120, c: '#cfd6e4' },
    { i: 0, dx: 0, h: 170, c: '#ffd23f' },
    { i: 2, dx: 130, h: 85, c: '#d08a4a' },
  ];
  for (const s of spots) {
    const f = top[s.i];
    const x = cx + s.dx;
    ctx.fillStyle = s.c;
    roundRect(ctx, x - 58, base - s.h, 116, s.h, 8);
    ctx.fill();
    ctx.fillStyle = 'rgba(0,0,0,0.18)';
    ctx.fillRect(x - 58, base - 12, 116, 12);
    bigText(String(s.i + 1), x, base - s.h / 2 + 4, 46, '#fff');
    if (!f) continue;
    const bounce = Math.abs(Math.sin(modeT * 4 + s.i)) * (s.i === 0 ? 8 : 4);
    drawCar({ x, y: base - s.h - 26 - bounce, a: -Math.PI / 2, color: f.color, steer: 0, boostT: 0, shieldT: 0, ghostT: 0, draft: 0 }, 1, modeT);
    smallText(f.name, x, base - s.h - 68 - bounce, 22, '#fff', 800);
    smallText(fmtTime(f.time), x, base + 22, 19, '#ffe066', 700);
  }
  if (!top.length) bigText('Race over', cx, base - 80, 48, '#fff');
}

function drawBanners() {
  const b = banners[0];
  if (!b || mode === 'countdown') return;
  const pop = Math.min(1, b.t / 0.18);
  const out = clamp((b.dur - b.t) / 0.3, 0, 1);
  ctx.globalAlpha = out;
  const s = b.size * (1.35 - 0.35 * pop);
  bigText(b.text, MID_X, MID_Y, s, b.color);
  if (b.sub) bigText(b.sub, MID_X, MID_Y + b.size * 0.75, Math.round(b.size * 0.42), '#fff');
  ctx.globalAlpha = 1;
}

function drawConfetti() {
  for (const q of confetti) {
    ctx.save();
    ctx.translate(q.x, q.y);
    ctx.rotate(q.rot);
    ctx.scale(1, Math.cos(q.flip));
    ctx.globalAlpha = Math.min(1, q.life / 0.6);
    ctx.fillStyle = q.color;
    ctx.fillRect(-q.w / 2, -q.h / 2, q.w, q.h);
    ctx.restore();
  }
  ctx.globalAlpha = 1;
}

function draw(t) {
  fitView();
  drawBackground();
  const sx = shake > 0.02 ? (Math.random() - 0.5) * shake * 16 : 0;
  const sy = shake > 0.02 ? (Math.random() - 0.5) * shake * 16 : 0;
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.drawImage(bg, sx * c.dpr * view.s, sy * c.dpr * view.s);
  worldTransform(ctx, c.dpr, sx * view.s, sy * view.s);

  // skid marks
  if (skids.length) {
    ctx.strokeStyle = 'rgba(15,15,18,0.22)';
    ctx.lineWidth = 4;
    ctx.lineCap = 'round';
    ctx.beginPath();
    for (const s of skids) { ctx.moveTo(s[0], s[1]); ctx.lineTo(s[2], s[3]); }
    ctx.stroke();
  }
  drawGates(t);
  drawSlicks();
  drawPads(t);
  drawBoxes(t);
  for (const p of particles) {
    const f = Math.max(0, p.life / p.max);
    ctx.globalAlpha = p.spark ? f : f * 0.7;
    ctx.fillStyle = p.color;
    ctx.beginPath();
    ctx.arc(p.x, p.y, p.spark ? p.r * (0.5 + f * 0.5) : p.r * (1.6 - f * 0.6), 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.globalAlpha = 1;

  for (const car of demos) drawCar(car, 0.75, t);
  const list = [...cars.values()];
  for (const car of list) if (car.finished) drawCar(car, 0.55, t);
  for (const car of list) if (!car.finished) drawCar(car, 1, t);
  drawMagnets(demos, t);
  drawMagnets(list, t);
  for (const car of demos) if (car.flashT > 0 && car.flash) bigText(car.flash, car.x, car.y - 40, 18, car.flashColor);

  drawPanel();

  for (const car of list) {
    label(car.name, car.x, car.y - 38, car.color, 19, car.item, car.rollT > 0, t);
    let warn = null;
    if (car.flashT > 0) warn = [car.flash, car.flashColor];
    else if (mode === 'race' && car.missed) warn = [nextGate(car).finish ? 'TURN BACK' : `MISSED GATE ${nextGate(car).n}`, '#ff7b7b'];
    else if (mode === 'race' && !car.finished && car.wrongT > 0.8) warn = ['WRONG WAY', '#ff7b7b'];
    if (warn) bigText(warn[0], car.x, car.y - 70, 24, warn[1]);
    else if (car.drift && driftLevel(car) > 0) {
      // drift charge: one bolt per level, in the spark colour
      const n = driftLevel(car);
      ctx.fillStyle = SPARK[n];
      ctx.strokeStyle = 'rgba(0,0,0,0.6)';
      ctx.lineWidth = 3;
      for (let k = 0; k < n; k++) {
        const bx = car.x + (k - (n - 1) / 2) * 22;
        bolt(ctx, bx, car.y - 68, 12);
        ctx.stroke();
      }
    }
  }

  // countdown and banners, over the infield
  if (mode === 'countdown') {
    const n = COUNTDOWN - Math.floor(modeT);
    const f = modeT % 1;
    bigText(String(n), MID_X, MID_Y, 150 * (1.25 - f * 0.25), ['#ff5d5d', '#ffd23f', '#4ce08a'][clamp(COUNTDOWN - n, 0, 2)]);
    const tw = (ctx.font = `900 28px ${FONT}`, ctx.measureText(TD.tip).width);
    bigText(TD.tip, MID_X, MID_Y + 105, Math.min(28, Math.floor(28 * (PANEL.w + 160) / tw)), '#fff');
  } else if (mode === 'race' && modeT < 1) {
    ctx.globalAlpha = 1 - modeT;
    bigText('GO!', MID_X, MID_Y, 160, '#4ce08a');
    ctx.globalAlpha = 1;
  }
  if (mode === 'race' && modeT >= 1) {
    if (banners.length) drawBanners();
    else if (finishDeadline !== null) bigText(`Finish closes in ${Math.max(0, Math.ceil(finishDeadline - raceT))}`, MID_X, MID_Y, 34, '#ffe066');
  } else if (mode !== 'countdown') {
    drawBanners();
  }
  drawConfetti();
}

vn.loop((dt, t) => {
  update(dt);
  draw(t);
});

// A peek for local test scripts (Playwright); the game never reads it.
// ai(id) is what the built-in line follower would do in that car's seat;
// sim drives a detached car with the real physics (barrier and tuning tests).
window.__loopRacers = {
  cars, demos, finishers, T, track: TD.id, slicks, boxes,
  sim: { makeCar, drive, locate, aiInput, nextGate, tuning: { MAXV, ACCEL, STEER, STEER_DRIFT, BOOST_V, WALL_R, WALL_OFF } },
  get mode() { return mode; }, get raceT() { return raceT; }, get record() { return record; },
  pad: id => vn.pad(id),
  ai(id) {
    const car = cars.get(id);
    if (!car) return null;
    const a = aiInput(car, 0.95);
    return { x: a.steer, a: a.gas, b: a.brake, item: !!car.item && car.rollT === 0 && (!TD.cut || car.item !== 'turbo' || turboForCut(car)) };
  },
};

vn.ready();
