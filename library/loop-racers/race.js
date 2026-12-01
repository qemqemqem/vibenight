// Loop Racers: top-down arcade racing, 3 laps, phones as joysticks.
//
// The world is a fixed 1920×1080 field, scaled to fit the screen. The track is
// a closed spline resampled at even spacing; every car finds its nearest sample
// each frame, which gives on/off-track, progress, and checkpoint sectors.
import vn from '/sdk/vibenight.js';

// ---- tuning ------------------------------------------------------------------
const W = 1920, H = 1080;
const LAPS = 3;
const TW = 150, HALF = TW / 2, KERB = 12;          // track width, kerb width
const CAR_L = 46, CAR_W = 24, CAR_R = 17;          // car size, bump radius
const MAXV = 640, ACCEL = 720, BRAKE = 1300, REV_ACCEL = 420, MAXREV = 190;
const DRAG_ON = ACCEL / MAXV, DRAG_OFF = 3.8;      // off-track top speed ≈ ACCEL / DRAG_OFF
const GRIP_ON = 7.5, GRIP_OFF = 3.0;               // how fast sideways slide dies away
const STEER = 3.1;                                 // rad/s at full lock
const NSEC = 16;                                   // checkpoint sectors per lap
const FINISH_GRACE = 15;                           // seconds the rest get after the winner
const COUNTDOWN = 3;
// Infield area kept clear of trees, for the standings panel and banners.
const PANEL_ZONE = [700, 260, 1340, 870];
const PANEL = { x: 805, y: 440, w: 420 };
const MID_X = 1015;

// Control points of the circuit (clockwise on screen). Point 0 is the start/finish line.
const POINTS = [
  [960, 150], [1420, 150], [1725, 180], [1840, 330], [1770, 500], [1550, 560],
  [1455, 700], [1620, 840], [1515, 965], [1105, 950], [750, 960], [540, 880],
  [580, 690], [405, 570], [175, 680], [85, 430], [225, 200], [540, 150],
];

// ---- track geometry ----------------------------------------------------------
function catmull(p0, p1, p2, p3, u) {
  // centripetal Catmull–Rom (no cusps or loops between uneven points)
  const d = (a, b) => Math.max(1e-3, Math.hypot(b[0] - a[0], b[1] - a[1]) ** 0.5);
  const t0 = 0, t1 = t0 + d(p0, p1), t2 = t1 + d(p1, p2), t3 = t2 + d(p2, p3);
  const t = t1 + (t2 - t1) * u;
  const lerp = (a, b, ta, tb) => [
    ((tb - t) * a[0] + (t - ta) * b[0]) / (tb - ta),
    ((tb - t) * a[1] + (t - ta) * b[1]) / (tb - ta),
  ];
  const a1 = lerp(p0, p1, t0, t1), a2 = lerp(p1, p2, t1, t2), a3 = lerp(p2, p3, t2, t3);
  const b1 = lerp(a1, a2, t0, t2), b2 = lerp(a2, a3, t1, t3);
  return lerp(b1, b2, t1, t2);
}

// Even spacing along a closed polyline.
function resample(pts, spacing) {
  const n = pts.length;
  const cum = [0];
  for (let i = 1; i <= n; i++) {
    const a = pts[i - 1], b = pts[i % n];
    cum.push(cum[i - 1] + Math.hypot(b[0] - a[0], b[1] - a[1]));
  }
  const L = cum[n];
  const M = Math.round(L / spacing);
  const out = [];
  let j = 0;
  for (let i = 0; i < M; i++) {
    const target = i * L / M;
    while (cum[j + 1] < target) j++;
    const a = pts[j], b = pts[(j + 1) % n];
    const f = (target - cum[j]) / (cum[j + 1] - cum[j] || 1);
    out.push([a[0] + (b[0] - a[0]) * f, a[1] + (b[1] - a[1]) * f]);
  }
  return { pts: out, L };
}

// Moving average around the loop: rounds off bends too tight for the track's width.
function smooth(pts, half, passes) {
  const n = pts.length;
  let cur = pts;
  for (let p = 0; p < passes; p++) {
    cur = cur.map((_, i) => {
      let sx = 0, sy = 0;
      for (let k = -half; k <= half; k++) {
        const q = cur[(i + k + n) % n];
        sx += q[0]; sy += q[1];
      }
      return [sx / (2 * half + 1), sy / (2 * half + 1)];
    });
  }
  return cur;
}

function buildTrack(pts) {
  const n = pts.length;
  const dense = [];
  for (let i = 0; i < n; i++) {
    const p0 = pts[(i - 1 + n) % n], p1 = pts[i], p2 = pts[(i + 1) % n], p3 = pts[(i + 2) % n];
    for (let s = 0; s < 80; s++) dense.push(catmull(p0, p1, p2, p3, s / 80));
  }
  const { pts: P, L } = resample(smooth(resample(dense, 6).pts, 14, 8), 6);
  const M = P.length, ds = L / M;
  const X = new Float32Array(M), Y = new Float32Array(M);
  const TX = new Float32Array(M), TY = new Float32Array(M), K = new Float32Array(M);
  P.forEach(([x, y], i) => { X[i] = x; Y[i] = y; });
  for (let i = 0; i < M; i++) {
    const p = (i - 1 + M) % M, q = (i + 1) % M;
    const dx = X[q] - X[p], dy = Y[q] - Y[p];
    const len = Math.hypot(dx, dy) || 1;
    TX[i] = dx / len; TY[i] = dy / len;
  }
  for (let i = 0; i < M; i++) {
    const p = (i - 3 + M) % M, q = (i + 3) % M;
    const turn = Math.atan2(TX[p] * TY[q] - TY[p] * TX[q], TX[p] * TX[q] + TY[p] * TY[q]);
    K[i] = turn / (6 * ds);                 // signed curvature (1 / radius)
  }
  return { X, Y, TX, TY, K, M, L, ds };
}

const T = buildTrack(POINTS);
const sectorOf = i => Math.floor(i * NSEC / T.M);

function nearestGlobal(x, y) {
  let best = 0, bd = Infinity;
  for (let i = 0; i < T.M; i++) {
    const dx = x - T.X[i], dy = y - T.Y[i];
    const d = dx * dx + dy * dy;
    if (d < bd) { bd = d; best = i; }
  }
  return [best, Math.sqrt(bd)];
}

// Follow the car along the track: search near its last sample, and only jump
// elsewhere when it's clearly somewhere else (e.g. cut across the grass).
function locate(car) {
  let best = car.si, bd = Infinity;
  for (let k = -40; k <= 40; k++) {
    const i = (car.si + k + T.M) % T.M;
    const dx = car.x - T.X[i], dy = car.y - T.Y[i];
    const d = dx * dx + dy * dy;
    if (d < bd) { bd = d; best = i; }
  }
  let dist = Math.sqrt(bd);
  if (dist > HALF * 1.6) [best, dist] = nearestGlobal(car.x, car.y);
  car.si = best;
  car.off = dist;
  car.onTrack = dist <= HALF + KERB;
}

// ---- helpers -------------------------------------------------------------------
const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));
const wrapAngle = a => Math.atan2(Math.sin(a), Math.cos(a));
const ordinal = n => n + (n % 100 >= 11 && n % 100 <= 13 ? 'th' : ['th', 'st', 'nd', 'rd'][n % 10] ?? 'th');
const fmtTime = s => `${Math.floor(s / 60)}:${(s % 60).toFixed(1).padStart(4, '0')}`;
function shade(hex, f) {
  const m = /^#?([0-9a-f]{6})$/i.exec(hex);
  if (!m) return hex;
  const n = parseInt(m[1], 16);
  const ch = s => clamp(Math.round(f < 0 ? s * (1 + f) : s + (255 - s) * f), 0, 255);
  return `rgb(${ch(n >> 16)}, ${ch((n >> 8) & 255)}, ${ch(n & 255)})`;
}
function roundRect(ctx, x, y, w, h, r) {
  ctx.beginPath();
  ctx.roundRect(x, y, w, h, r);
}

// ---- game state ------------------------------------------------------------------
const cars = new Map();          // player id → car (humans)
const demos = [];                // attract-mode cars, only while nobody has joined
const finishers = [];            // { id, name, color, time } in finishing order (kept if they leave)
let mode = 'lobby';              // lobby → countdown → race → done
let modeT = 0;                   // seconds in this mode
let raceT = 0;                   // race clock (from GO)
let finishDeadline = null;
let banner = null;               // { text, sub, until, color }
const skids = [];                // [x1, y1, x2, y2] segments
const particles = [];

function makeCar(p, demo = false) {
  return {
    id: p.id, name: String(p.name ?? 'Player').slice(0, 14), color: p.color, index: p.index ?? 0, demo,
    x: 0, y: 0, a: 0, vx: 0, vy: 0, steer: 0, rev: 0,
    si: 0, off: 0, onTrack: true,
    lap: 0, cp: NSEC - 1, prog: 0, finished: false, finishTime: 0,
    missed: false, wrongT: 0, flashT: 0, flash: '',
    rearL: null, rearR: null, phoneText: '', snd: null, slot: 0, bumpT: 0,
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
  Object.assign(car, { x: g.x, y: g.y, a: g.a, vx: 0, vy: 0, steer: 0, slot });
  [car.si, car.off] = nearestGlobal(car.x, car.y);
  car.onTrack = true;
  car.cp = sectorOf(car.si);
  car.lap = 0;
  car.prog = 0;
  car.finished = false;
  car.rearL = car.rearR = null;
}

function regrid() {
  const list = [...cars.values()].sort((a, b) => a.index - b.index);
  list.forEach((car, i) => placeOnGrid(car, i));
}

function spawnDemos() {
  demos.length = 0;
  const colors = ['#8b95a7', '#b9a37a', '#7fa3a0'];
  for (let i = 0; i < 3; i++) {
    const car = makeCar({ id: `demo${i}`, name: '', color: colors[i], index: i }, true);
    const at = Math.floor(T.M * (0.1 + i * 0.3));
    Object.assign(car, { x: T.X[at], y: T.Y[at], a: Math.atan2(T.TY[at], T.TX[at]), si: at });
    car.skill = 0.82 + i * 0.07;
    demos.push(car);
  }
}
spawnDemos();

// ---- driving ---------------------------------------------------------------------
function padInput(car) {
  const pad = vn.pad(car.id);
  const dz = 0.12;
  const x = Math.abs(pad.x) < dz ? 0 : (pad.x - Math.sign(pad.x) * dz) / (1 - dz);
  return { steer: x, gas: pad.a || pad.y < -0.6, brake: pad.b };
}

// Simple line-follower: used by attract-mode cars, and to coast finished cars home.
function aiInput(car, skill = 1) {
  const speed = Math.hypot(car.vx, car.vy);
  const look = 18 + Math.floor(speed / 16);
  const i = (car.si + look) % T.M;
  const want = Math.atan2(T.Y[i] - car.y, T.X[i] - car.x);
  const err = wrapAngle(want - car.a);
  const bend = Math.abs(T.K[(car.si + look * 2) % T.M]) * 160;
  const cap = MAXV * skill * clamp(1.05 - bend, 0.5, 1);
  return { steer: clamp(err * 2.6, -1, 1), gas: speed < cap && Math.abs(err) < 0.7, brake: speed > cap + 80 };
}

function drive(car, input, dt) {
  const fx = Math.cos(car.a), fy = Math.sin(car.a);
  let vf = car.vx * fx + car.vy * fy;            // forward speed
  let vs = -car.vx * fy + car.vy * fx;           // sideways slide
  if (input.gas) vf += ACCEL * dt;
  if (input.brake) {
    if (vf > 30) vf = Math.max(0, vf - BRAKE * dt);
    else vf = Math.max(-MAXREV, vf - REV_ACCEL * dt);
  }
  vf -= vf * (car.onTrack ? DRAG_ON : DRAG_OFF) * dt;
  if (!input.gas && !input.brake) vf -= Math.sign(vf) * Math.min(Math.abs(vf), 70 * dt);
  vs *= Math.exp(-(car.onTrack ? GRIP_ON : GRIP_OFF) * dt);
  // Rebuild velocity on the old heading, then turn: the next frame sees part of it as slide.
  car.vx = fx * vf - fy * vs;
  car.vy = fy * vf + fx * vs;
  car.steer += (input.steer - car.steer) * Math.min(1, dt * 12);
  const sp = Math.abs(vf);
  const k = Math.min(1, sp / 150) * (1 - 0.3 * Math.min(1, sp / MAXV));
  car.a = wrapAngle(car.a + car.steer * STEER * k * Math.sign(vf) * dt);
  car.x += car.vx * dt;
  car.y += car.vy * dt;
  car.rev += ((input.gas ? 1 : 0) - car.rev) * Math.min(1, dt * 6);
  // the edge of the world is a soft wall
  const r = CAR_R;
  if (car.x < r) { car.x = r; car.vx = Math.abs(car.vx) * 0.3; }
  if (car.x > W - r) { car.x = W - r; car.vx = -Math.abs(car.vx) * 0.3; }
  if (car.y < r) { car.y = r; car.vy = Math.abs(car.vy) * 0.3; }
  if (car.y > H - r) { car.y = H - r; car.vy = -Math.abs(car.vy) * 0.3; }
  effects(car, vs, input, dt);
}

function effects(car, vs, input, dt) {
  const speed = Math.hypot(car.vx, car.vy);
  const fx = Math.cos(car.a), fy = Math.sin(car.a);
  const rx = car.x - fx * CAR_L * 0.32, ry = car.y - fy * CAR_L * 0.32;
  const L = [rx + fy * CAR_W * 0.45, ry - fx * CAR_W * 0.45];
  const R = [rx - fy * CAR_W * 0.45, ry + fx * CAR_W * 0.45];
  const skidding = car.onTrack && (Math.abs(vs) > 110 || (input.brake && speed > 260));
  if (skidding && car.rearL) {
    skids.push([car.rearL[0], car.rearL[1], L[0], L[1]], [car.rearR[0], car.rearR[1], R[0], R[1]]);
    if (skids.length > 2400) skids.splice(0, skids.length - 2400);
  }
  car.rearL = skidding ? L : null;
  car.rearR = skidding ? R : null;
  if (car.demo) return;
  if (!car.onTrack && speed > 90 && Math.random() < dt * 40) {
    particles.push({ x: rx, y: ry, vx: -car.vx * 0.2 + (Math.random() - 0.5) * 80, vy: -car.vy * 0.2 + (Math.random() - 0.5) * 80,
      life: 0.6, max: 0.6, r: 4 + Math.random() * 4, color: Math.random() < 0.5 ? '#6b4f2a' : '#4e7a34' });
  } else if (skidding && Math.random() < dt * 25) {
    particles.push({ x: rx, y: ry, vx: (Math.random() - 0.5) * 30, vy: (Math.random() - 0.5) * 30,
      life: 0.7, max: 0.7, r: 6 + Math.random() * 6, color: '#cfd3da' });
  }
  if (particles.length > 400) particles.splice(0, particles.length - 400);
}

function bump(list) {
  for (let i = 0; i < list.length; i++) {
    for (let j = i + 1; j < list.length; j++) {
      const a = list[i], b = list[j];
      const dx = b.x - a.x, dy = b.y - a.y;
      const d2 = dx * dx + dy * dy;
      if (d2 >= (2 * CAR_R) ** 2 || d2 === 0) continue;
      const d = Math.sqrt(d2), nx = dx / d, ny = dy / d;
      const push = (2 * CAR_R - d) / 2;
      a.x -= nx * push; a.y -= ny * push;
      b.x += nx * push; b.y += ny * push;
      const rel = (b.vx - a.vx) * nx + (b.vy - a.vy) * ny;
      if (rel < 0) {
        const jimp = -(1 + 0.5) * rel / 2;
        a.vx -= jimp * nx; a.vy -= jimp * ny;
        b.vx += jimp * nx; b.vy += jimp * ny;
        if (-rel > 140 && a.bumpT <= 0) {
          a.bumpT = b.bumpT = 0.25;
          sfx(() => vn.tone(110, 0.09, { type: 'triangle', gain: 0.07, slide: 60 }));
          vn.vibrate(a.id, 30); vn.vibrate(b.id, 30);
        }
      }
    }
  }
}

// Checkpoints: a car only advances by entering the very next sector, so cutting
// across the grass past a sector earns nothing until it goes back.
function trackProgress(car, dt) {
  locate(car);
  const sec = sectorOf(car.si);
  const ahead = (sec - car.cp + NSEC) % NSEC;
  const racing = mode === 'race' && !car.finished;
  if (racing && ahead === 1) {
    car.cp = sec;
    if (sec === 0) crossLine(car);
  }
  car.missed = racing && ahead >= 2 && ahead <= NSEC / 2;
  let frac = car.si * NSEC / T.M - car.cp;
  if (frac < -NSEC / 2) frac += NSEC;
  if (frac >= NSEC / 2) frac -= NSEC;
  car.prog = car.lap * NSEC + car.cp + clamp(frac, 0, 0.999);
  const vt = car.vx * T.TX[car.si] + car.vy * T.TY[car.si];
  car.wrongT = vt < -40 && car.onTrack ? car.wrongT + dt : 0;
}

function crossLine(car) {
  car.lap++;
  if (car.lap > LAPS) return finish(car);
  if (car.lap === 1) return;
  car.flash = car.lap === LAPS ? 'FINAL LAP' : `LAP ${car.lap}`;
  car.flashT = 1.6;
  sfx(() => {
    vn.tone(660, 0.09, { type: 'triangle', gain: 0.07 });
    if (car.lap === LAPS) vn.tone(990, 0.12, { type: 'triangle', gain: 0.07, when: 0.1 });
  });
  vn.vibrate(car.id, 40);
}

function finish(car) {
  car.finished = true;
  car.finishTime = raceT;
  finishers.push({ id: car.id, name: car.name, color: car.color, time: raceT });
  const place = finishers.length;
  car.flash = place === 1 ? 'WINNER!' : `${ordinal(place)}!`;
  car.flashT = 3;
  vn.vibrate(car.id, 120);
  if (place === 1) {
    finishDeadline = raceT + FINISH_GRACE;
    banner = { text: `${car.name} wins!`, sub: `${fmtTime(raceT)}`, color: car.color, until: modeT + 3 };
    sfx(() => [523, 659, 784, 1047].forEach((f, i) => vn.tone(f, 0.14, { type: 'triangle', gain: 0.08, when: i * 0.11 })));
  } else {
    sfx(() => vn.tone(784, 0.12, { type: 'triangle', gain: 0.06 }));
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
  for (const car of order) {
    if (car.finished) pos.set(car.id, finishers.findIndex(f => f.id === car.id) + 1);
    else pos.set(car.id, finishers.length + 1 + order.filter(c => !c.finished).indexOf(car));
  }
  return { order, pos, gone };
}

function endRace(note = null) {
  if (mode === 'done') return;
  mode = 'done';
  modeT = 0;
  const left = standings().filter(c => !c.finished);
  const scores = [
    ...finishers.map(f => ({ name: f.name, score: fmtTime(f.time), color: f.color })),
    ...left.map(c => ({ name: c.name, score: `DNF · lap ${clamp(c.lap, 1, LAPS)}`, color: c.color })),
  ];
  const winner = finishers[0]?.name ?? left[0]?.name;
  let message = note;
  if (!message && finishers.length >= 2 && finishers[1].time - finishers[0].time < 0.3) message = 'Photo finish!';
  if (!message && finishers[0]) message = `${LAPS} laps in ${fmtTime(finishers[0].time)}`;
  const result = {};
  if (winner) result.winner = winner;
  if (message) result.message = message;
  if (scores.length) result.scores = scores;
  quietEngines();
  vn.end(result);
  if (!vn.inEngine) {
    // standalone there's no result overlay: show it ourselves, then go again
    banner = { text: winner ? `${winner} wins!` : 'Race over', sub: message ?? '', color: finishers[0]?.color ?? '#fff', until: Infinity };
    setTimeout(resetRace, 6000);
  }
}

function resetRace() {
  finishers.length = 0;
  finishDeadline = null;
  banner = null;
  skids.length = 0;
  regrid();
  mode = 'countdown';
  modeT = 0;
  lastBeep = -1;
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
let master = null;
let soundOn = true;
function sfx(fn) {
  if (!soundOn) return;
  try { fn(); } catch { /* audio is a nice-to-have */ }
}
function engineSound(car) {
  if (!soundOn) return;
  const ac = vn.audio();
  if (!master) {
    master = ac.createGain();
    master.gain.value = 1;
    master.connect(ac.destination);
  }
  if (!car.snd) {
    const osc = ac.createOscillator();
    osc.type = 'sawtooth';
    osc.frequency.value = 45 + car.index * 3;
    const filt = ac.createBiquadFilter();
    filt.type = 'lowpass';
    filt.frequency.value = 300;
    const g = ac.createGain();
    g.gain.value = 0;
    osc.connect(filt).connect(g).connect(master);
    osc.start();
    car.snd = { osc, filt, g };
  }
  const now = ac.currentTime;
  const sp = Math.hypot(car.vx, car.vy);
  const vol = mode === 'done' || car.finished ? 0.004 : 0.01 + car.rev * 0.012;
  car.snd.osc.frequency.setTargetAtTime(42 + car.index * 3 + sp * 0.14 + car.rev * 25, now, 0.06);
  car.snd.filt.frequency.setTargetAtTime(220 + sp * 0.7 + car.rev * 250, now, 0.06);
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
  const car = makeCar(p);
  cars.set(p.id, car);
  if (mode === 'lobby') regrid();
  else placeOnGrid(car, cars.size - 1);       // not expected (lobby join), but cope
  demos.length = 0;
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
  demos.length = 0;
  regrid();
  mode = 'countdown';
  modeT = 0;
});

vn.onEnd(() => {
  soundOn = false;
  if (master) master.gain.setTargetAtTime(0, vn.audio().currentTime, 0.15);
  for (const car of cars.values()) if (car.snd) { car.snd.osc.stop(vn.audio().currentTime + 0.8); car.snd = null; }
});

// ---- update ----------------------------------------------------------------------
let lastBeep = -1;
let phoneT = 0;

function update(dt) {
  modeT += dt;
  for (const car of cars.values()) { car.flashT -= dt; car.bumpT -= dt; }

  if (mode === 'lobby') {
    for (const car of demos) {
      drive(car, aiInput(car, car.skill), dt);
      locate(car);
    }
    bump(demos);
  } else if (mode === 'countdown') {
    const n = Math.floor(modeT);
    if (n !== lastBeep && n < COUNTDOWN) {
      lastBeep = n;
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
      sfx(() => vn.tone(880, 0.4, { type: 'square', gain: 0.07 }));
    }
  } else if (mode === 'race' || mode === 'done') {
    if (mode === 'race') raceT += dt;
    const list = [...cars.values()];
    for (const car of list) {
      const inp = car.finished || mode === 'done'
        ? { ...aiInput(car), gas: false, brake: false }
        : padInput(car);
      drive(car, inp, dt);
      trackProgress(car, dt);
      engineSound(car);
    }
    bump(list.filter(c => !c.finished));
    checkEnd();
  }

  for (const p of particles) {
    p.x += p.vx * dt; p.y += p.vy * dt;
    p.vx *= 0.94; p.vy *= 0.94;
    p.life -= dt;
  }
  for (let i = particles.length - 1; i >= 0; i--) if (particles[i].life <= 0) particles.splice(i, 1);

  phoneT -= dt;
  if (phoneT <= 0) {
    phoneT = 0.3;
    tellPhones();
  }
}

function tellPhones() {
  const { order, pos } = positions();
  for (const car of order) {
    let text;
    const place = ordinal(pos.get(car.id));
    if (mode === 'lobby') text = `On the grid in slot ${car.slot + 1} · race starts soon`;
    else if (mode === 'countdown') text = `Get ready… ${Math.max(1, COUNTDOWN - Math.floor(modeT))} · hold Gas on GO!`;
    else if (car.finished) text = `Finished ${place} · ${fmtTime(car.finishTime)}`;
    else if (mode === 'done') text = `Race over · you were ${place}`;
    else if (car.missed) text = `Missed a checkpoint! Turn back · ${place}`;
    else if (car.wrongT > 0.8) text = `Wrong way! · ${place}`;
    else text = `Lap ${clamp(car.lap, 1, LAPS)}/${LAPS} · ${place}`;
    if (text !== car.phoneText) {
      car.phoneText = text;
      vn.toPhone(car.id, { text });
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

// Trees, scattered where they won't touch the track or the infield panel.
const trees = (() => {
  const rnd = vn.rng(11);
  const out = [];
  for (let tries = 0; tries < 900 && out.length < 46; tries++) {
    const x = 30 + rnd() * (W - 60), y = 30 + rnd() * (H - 60), r = 16 + rnd() * 18;
    if (nearestGlobal(x, y)[1] < HALF + KERB + r + 18) continue;
    if (x > PANEL_ZONE[0] && x < PANEL_ZONE[2] && y > PANEL_ZONE[1] && y < PANEL_ZONE[3]) continue;
    if (out.some(t => Math.hypot(t.x - x, t.y - y) < t.r + r + 6)) continue;
    out.push({ x, y, r, hue: 100 + rnd() * 40, l: 22 + rnd() * 8 });
  }
  return out;
})();

function fitView() {
  const s = Math.min(c.width / W, c.height / H);
  view = { s, ox: (c.width - W * s) / 2, oy: (c.height - H * s) / 2 };
}

function worldTransform(g, dpr) {
  g.setTransform(dpr * view.s, 0, 0, dpr * view.s, dpr * view.ox, dpr * view.oy);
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
  // run-off shadow, kerbs, edge lines, tarmac
  g.lineJoin = 'round';
  g.lineCap = 'round';
  g.strokeStyle = 'rgba(0,0,0,0.25)';
  g.lineWidth = TW + KERB * 2 + 18;
  g.stroke(trackPath);
  g.lineCap = 'butt';
  for (const p of kerbPaths) {
    g.setLineDash([]);
    g.strokeStyle = '#d8323c';
    g.lineWidth = TW + KERB * 2;
    g.stroke(p);
    g.setLineDash([18, 18]);
    g.strokeStyle = '#f2f2f2';
    g.stroke(p);
  }
  g.setLineDash([]);
  g.strokeStyle = '#e9e9ee';
  g.lineWidth = TW + 8;
  g.stroke(trackPath);
  g.strokeStyle = '#3a3d45';
  g.lineWidth = TW;
  g.stroke(trackPath);
  g.strokeStyle = 'rgba(255,255,255,0.03)';
  g.lineWidth = TW * 0.45;
  g.stroke(trackPath);
  // direction chevrons
  g.strokeStyle = 'rgba(255,255,255,0.10)';
  g.lineWidth = 6;
  g.lineCap = 'round';
  const step = Math.round(330 / T.ds);
  for (let i = Math.round(160 / T.ds); i < T.M - step / 2; i += step) {
    if (Math.abs(T.K[i]) > 1 / 300) continue;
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
}

function drawCar(car, alpha = 1) {
  ctx.save();
  ctx.translate(car.x, car.y);
  ctx.rotate(car.a);
  ctx.globalAlpha = alpha;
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
}

function label(text, x, y, color, size = 17) {
  ctx.font = `800 ${size}px system-ui, -apple-system, Segoe UI, sans-serif`;
  const w = ctx.measureText(text).width;
  const h = size + 8;
  ctx.fillStyle = 'rgba(8,10,16,0.66)';
  roundRect(ctx, x - w / 2 - 14, y - h / 2, w + 24, h, h / 2);
  ctx.fill();
  ctx.fillStyle = color;
  ctx.beginPath();
  ctx.arc(x - w / 2 - 3, y, 4.5, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = '#fff';
  ctx.textAlign = 'left';
  ctx.textBaseline = 'middle';
  ctx.fillText(text, x - w / 2 + 6, y + 1);
}

function bigText(text, x, y, size, color = '#fff', align = 'center') {
  ctx.font = `900 ${size}px system-ui, -apple-system, Segoe UI, sans-serif`;
  ctx.textAlign = align;
  ctx.textBaseline = 'middle';
  ctx.lineJoin = 'round';
  ctx.lineWidth = size * 0.14;
  ctx.strokeStyle = 'rgba(0,0,0,0.6)';
  ctx.strokeText(text, x, y);
  ctx.fillStyle = color;
  ctx.fillText(text, x, y);
}

function drawPanel() {
  const { order, pos, gone } = positions();
  const rows = [];
  if (mode === 'lobby') {
    for (const car of order) rows.push({ left: `${car.slot + 1}`, name: car.name, color: car.color, right: 'ready' });
  } else {
    const all = [
      ...order.map(car => ({ car, p: pos.get(car.id) })),
      ...gone.map(f => ({ f, p: finishers.indexOf(f) + 1 })),
    ].sort((a, b) => a.p - b.p);
    for (const { car, f, p } of all) {
      if (f) rows.push({ left: `${p}`, name: f.name, color: f.color, right: fmtTime(f.time) });
      else rows.push({
        left: `${p}`, name: car.name, color: car.color,
        right: car.finished ? fmtTime(car.finishTime) : mode === 'countdown' ? 'ready' : `lap ${clamp(car.lap, 1, LAPS)}/${LAPS}`,
        done: car.finished,
      });
    }
  }
  const header = mode === 'lobby'
    ? (rows.length ? 'On the grid' : '')
    : mode === 'race' || mode === 'done'
      ? `Lap ${clamp(Math.max(1, ...order.map(c => c.finished ? LAPS : c.lap)), 1, LAPS)}/${LAPS} · ${fmtTime(raceT)}`
      : 'Get ready';
  if (!rows.length && mode === 'lobby') {
    bigText('LOOP RACERS', MID_X, 470, 92, '#fff');
    ctx.font = '700 30px system-ui, -apple-system, Segoe UI, sans-serif';
    ctx.fillStyle = 'rgba(255,255,255,0.85)';
    ctx.textAlign = 'center';
    ctx.fillText(`${LAPS} laps · up to 8 drivers · join on your phone`, MID_X, 545);
    return;
  }
  const rowH = 40, headH = 54;
  const h = headH + rows.length * rowH + 14;
  ctx.fillStyle = 'rgba(8,10,16,0.62)';
  roundRect(ctx, PANEL.x, PANEL.y, PANEL.w, h, 18);
  ctx.fill();
  ctx.font = '800 24px system-ui, -apple-system, Segoe UI, sans-serif';
  ctx.textBaseline = 'middle';
  ctx.textAlign = 'left';
  ctx.fillStyle = '#9fd3ff';
  ctx.fillText(header.toUpperCase(), PANEL.x + 22, PANEL.y + 30);
  rows.forEach((r, i) => {
    const y = PANEL.y + headH + i * rowH + rowH / 2;
    ctx.font = '900 24px system-ui, -apple-system, Segoe UI, sans-serif';
    ctx.fillStyle = 'rgba(255,255,255,0.6)';
    ctx.textAlign = 'right';
    ctx.fillText(r.left, PANEL.x + 46, y);
    ctx.fillStyle = r.color;
    roundRect(ctx, PANEL.x + 58, y - 9, 26, 18, 5);
    ctx.fill();
    ctx.textAlign = 'left';
    ctx.fillStyle = '#fff';
    ctx.font = '800 24px system-ui, -apple-system, Segoe UI, sans-serif';
    ctx.fillText(r.name, PANEL.x + 96, y);
    ctx.textAlign = 'right';
    ctx.font = '700 21px system-ui, -apple-system, Segoe UI, sans-serif';
    ctx.fillStyle = r.done || r.right.includes(':') ? '#ffe066' : 'rgba(255,255,255,0.75)';
    ctx.fillText(r.right, PANEL.x + PANEL.w - 22, y);
  });
}

function draw() {
  fitView();
  drawBackground();
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.drawImage(bg, 0, 0);
  worldTransform(ctx, c.dpr);

  // skid marks
  if (skids.length) {
    ctx.strokeStyle = 'rgba(15,15,18,0.22)';
    ctx.lineWidth = 4;
    ctx.lineCap = 'round';
    ctx.beginPath();
    for (const s of skids) { ctx.moveTo(s[0], s[1]); ctx.lineTo(s[2], s[3]); }
    ctx.stroke();
  }
  for (const p of particles) {
    ctx.globalAlpha = Math.max(0, p.life / p.max) * 0.7;
    ctx.fillStyle = p.color;
    ctx.beginPath();
    ctx.arc(p.x, p.y, p.r * (1.6 - p.life / p.max * 0.6), 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.globalAlpha = 1;

  for (const car of demos) drawCar(car, 0.75);
  const list = [...cars.values()];
  for (const car of list) if (car.finished) drawCar(car, 0.55);
  for (const car of list) if (!car.finished) drawCar(car);

  drawPanel();

  for (const car of list) {
    label(car.name, car.x, car.y - 38, car.color, 19);
    let warn = null;
    if (car.flashT > 0) warn = [car.flash, '#ffe066'];
    else if (mode === 'race' && car.missed) warn = ['MISSED CHECKPOINT', '#ff7b7b'];
    else if (mode === 'race' && !car.finished && car.wrongT > 0.8) warn = ['WRONG WAY', '#ff7b7b'];
    if (warn) bigText(warn[0], car.x, car.y - 70, 24, warn[1]);
  }

  // countdown and banners, over the infield
  if (mode === 'countdown') {
    const n = COUNTDOWN - Math.floor(modeT);
    const f = modeT % 1;
    bigText(String(n), MID_X, 335, 150 * (1.25 - f * 0.25), ['#ff5d5d', '#ffd23f', '#4ce08a'][clamp(COUNTDOWN - n, 0, 2)]);
  } else if (mode === 'race' && modeT < 1) {
    ctx.globalAlpha = 1 - modeT;
    bigText('GO!', MID_X, 335, 160, '#4ce08a');
    ctx.globalAlpha = 1;
  }
  if (banner && modeT < banner.until && mode !== 'countdown') {
    bigText(banner.text, MID_X, 325, 64, banner.color);
    if (banner.sub) bigText(banner.sub, MID_X, 385, 30, '#fff');
  } else if (mode === 'race' && finishDeadline !== null) {
    bigText(`Finish closes in ${Math.max(0, Math.ceil(finishDeadline - raceT))}`, MID_X, 350, 34, '#ffe066');
  }
}

vn.loop(dt => {
  update(dt);
  draw();
});

// Read-only peek for local test scripts (Playwright); the game never reads it.
window.__loopRacers = { cars, demos, finishers, T, get mode() { return mode; }, get raceT() { return raceT; } };

vn.ready();
