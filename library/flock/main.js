// Flock: a murmuration of glowing birds that the room herds with their phones.
//
// Four species share the sky: starlings murmurate, finches swarm in a tight
// fluttering ball, swifts dart about in loose packs, and a few big kites soar in
// slow circles, the small birds parting round them (see sim.js).
//
// Each phone's touchpad drives a cursor on the big screen. Birds near a finger
// are pulled in, swirl round it and take on that player's colour; birds you've
// coloured home in on your finger from anywhere. A double-tap or a flick is a
// predator burst that scatters birds and knocks other players' colour off them.
// Reactions send up a plume of new birds from the bottom. With nobody playing,
// the flock murmurates round a wandering roost while an invisible hawk dives
// through it, eddies spin knots out of it and it now and then splits in two.
// A visible AI rival (herder.js) roams to the densest knot of coloured birds and
// steals them; flick near it or crowd it to win them back. The bird count adapts
// to the frame rate, and each projector remembers the count it last managed.
import vn from '/sdk/vibenight.js';
import { Flock, CAP, RIVAL, STARLING, FINCH, SWIFT, KITE } from './sim.js';
import { Renderer, FLOATS, KITE_CAP } from './render.js';
import { Herder, RIVAL_NAME, RIVAL_A, RIVAL_B } from './herder.js';

const START = 7000;          // birds to aim for at first; grows while frames stay fast
const START_SOFT = 1200;     // … when WebGL is software-rendered (CI, no GPU driver)
const TARGET_MAX = 22000;
const MIN_BIRDS = 600;
const MEMORY = 'flock.birds';   // localStorage: the count this projector last held smoothly
const HELP = 'Touch & drag to call the birds · double-tap or flick to scatter';
const WARN = 'The Rival is stealing your birds! Flick at it, or crowd it with friends';

// ---- canvases: WebGL for the birds, 2D on top for cursors and text ---------
const BG = '#03040a';
document.documentElement.style.background = BG;
document.body.style.cssText = `margin:0;overflow:hidden;background:${BG}`;
const glCanvas = document.createElement('canvas');
const uiCanvas = document.createElement('canvas');
for (const el of [glCanvas, uiCanvas]) {
  Object.assign(el.style, { position: 'fixed', inset: '0', width: '100vw', height: '100vh', display: 'block' });
  document.body.appendChild(el);
}
uiCanvas.style.pointerEvents = 'none';
const ctx = uiCanvas.getContext('2d');
const renderer = new Renderer(glCanvas, CAP);
const rand = vn.rng();
const flock = new Flock(rand);
const herder = new Herder(flock, () => vn.random());
const data = new Float32Array(CAP * FLOATS);
const kdata = new Float32Array(KITE_CAP * FLOATS);   // kites go in their own crisp pass
let drawn = 0, kites = 0;

let W = 0, H = 0, S = 1, uiScale = 1;
function remembered() {
  if (renderer.software) return START_SOFT;
  try {
    const v = Number(localStorage.getItem(MEMORY));
    return Number.isFinite(v) && v > 0 ? Math.min(TARGET_MAX, Math.max(MIN_BIRDS, Math.round(v * 0.9))) : START;
  } catch { return START; }
}
const perf = {
  scale: renderer.software ? 0.6 : Math.min(1.5, window.devicePixelRatio || 1),  // render resolution, in device px per CSS px
  maxScale: 1, target: remembered(), frames: 0, acc: 0, minMs: Infinity, good: 0, warm: 2,
  ceil: TARGET_MAX, ceilUntil: 0, fps: 0, cpu: 0, sim: 0, last: performance.now(), shedAt: 0, savedAt: 0,
};
perf.maxScale = renderer.software ? 1 : perf.scale;

function fitGL() {
  renderer.resize(Math.max(1, Math.round(W * perf.scale)), Math.max(1, Math.round(H * perf.scale)));
}
function fit() {
  W = innerWidth; H = innerHeight;
  S = Math.sqrt((W * H) / (1920 * 1080));
  flock.resize(W, H);
  fitGL();
  uiScale = Math.min(2, window.devicePixelRatio || 1);
  uiCanvas.width = Math.round(W * uiScale);
  uiCanvas.height = Math.round(H * uiScale);
}
fit();
addEventListener('resize', fit);

const now = () => performance.now() / 1000;
const clamp01 = v => Math.min(1, Math.max(0, v));

// ---- players -----------------------------------------------------------------
const players = new Map();             // id → cursor + herding state
const slotUsed = new Uint8Array(RIVAL + 1);
const slotRGB = new Float32Array((RIVAL + 1) * 3);
const rings = [];                      // expanding rings: joins and bursts
let ending = false;

function rgbOf(color) {
  ctx.fillStyle = '#000';
  ctx.fillStyle = color;               // the canvas normalises any CSS colour to #rrggbb
  const h = ctx.fillStyle;
  if (!/^#[0-9a-f]{6}$/i.test(h)) throw new Error(`flock: cannot parse colour ${color}`);
  return [1, 3, 5].map(i => parseInt(h.slice(i, i + 2), 16) / 255);
}
const css = (rgb, a) => `rgba(${rgb[0] * 255 | 0},${rgb[1] * 255 | 0},${rgb[2] * 255 | 0},${a})`;

function takeSlot() {
  // prefer a slot whose old colour has fully washed out of the flock
  for (let s = 0; s < RIVAL; s++) if (!slotUsed[s] && flock.held[s] === 0) return s;
  for (let s = 0; s < RIVAL; s++) if (!slotUsed[s]) return s;
  throw new Error('flock: out of colour slots');
}

vn.onJoin(p => {
  const slot = takeSlot();
  slotUsed[slot] = 1;
  flock.slotAlive[slot] = 1;
  const rgb = rgbOf(p.color);
  slotRGB.set(rgb, slot * 3);
  const a = (p.index ?? players.size) * 2.39996;     // golden angle: parking spots spread out
  const x = W * (0.5 + 0.32 * Math.cos(a)), y = H * (0.5 + 0.3 * Math.sin(a));
  const t = now();
  players.set(p.id, {
    id: p.id, fullName: p.name, name: p.name.length > 14 ? `${p.name.slice(0, 13)}…` : p.name,
    rgb, slot, x, y, tx: x, ty: y, glow: 0,
    down: false, lastSeen: -99, lastTouch: -99, lastStart: -99, sx: 0, sy: 0, hist: [],
    lastBurst: -99, count: 0, rank: 0, phoneText: HELP, phoneAt: t, milestone: 0, joinedAt: t, warnedAt: -99,
  });
  rings.push({ x, y, rgb, t0: t, dur: 1.0, r0: 8 * S, r1: 80 * S, w: 2 });
  vn.toPhone(p.id, { text: HELP });
});

vn.onLeave(p => {
  const pl = players.get(p.id);
  if (!pl) return;
  slotUsed[pl.slot] = 0;
  flock.slotAlive[pl.slot] = 0;        // their birds slowly lose the colour
  flock.setCursor(pl.slot, 0, 0, false);
  players.delete(p.id);
});

vn.onInput((p, input) => {
  if (input.type !== 'touch') return;
  const pl = players.get(p.id);
  if (!pl) return;
  const t = now();
  // The pad maps to the whole screen (with a little overscan, since pad edges are
  // hard to reach). Gestures are measured in pad heights, unstretched via aspect.
  const asp = input.aspect ?? 0.5;
  const ux = input.x * asp, uy = input.y;
  pl.tx = W * clamp01((input.x - 0.5) * 1.1 + 0.5);
  pl.ty = H * clamp01((input.y - 0.5) * 1.1 + 0.5);
  pl.lastSeen = t;
  if (input.phase === 'start') {
    if (t - pl.lastTouch > 1.5) { pl.x = pl.tx; pl.y = pl.ty; }   // reappear where the finger lands
    if (t - pl.lastStart < 0.42 && Math.hypot(ux - pl.sx, uy - pl.sy) < 0.15) burst(pl, t);  // double-tap
    pl.lastStart = t; pl.sx = ux; pl.sy = uy;
    pl.hist.length = 0;
    pl.down = true;
  } else if (input.phase === 'end') {
    // A flick: fast travel just before the finger lifts. Take the peak speed over
    // the last quarter second (a flick often runs off the pad, where x/y pin at
    // the edge), each span at least 30 ms so bunched-up packets can't fake a spike.
    const hs = pl.hist;
    hs.push({ t, x: ux, y: uy });
    let peak = 0;
    for (let a = 0; a < hs.length; a++) {
      if (t - hs[a].t > 0.25) continue;
      for (let b = a + 1; b < hs.length; b++) {
        const span = hs[b].t - hs[a].t;
        if (span < 0.03) continue;
        peak = Math.max(peak, Math.hypot(hs[b].x - hs[a].x, hs[b].y - hs[a].y) / span);
        break;
      }
    }
    if (peak > 1.3) burst(pl, t);   // pad heights per second
    pl.down = false;
    return;
  } else {
    pl.down = true;
  }
  pl.hist.push({ t, x: ux, y: uy });
  if (pl.hist.length > 8) pl.hist.shift();
  pl.lastTouch = t;
});

function burst(pl, t) {
  if (t - pl.lastBurst < 0.7) return;
  pl.lastBurst = t;
  flock.burst(pl.tx, pl.ty, pl.slot);
  rings.push({ x: pl.tx, y: pl.ty, rgb: pl.rgb, t0: t, dur: 0.8, r0: 20 * S, r1: 300 * S, w: 3 });
  whoosh();
  vn.vibrate(pl.id, 35);
  const was = herder.mode;
  herder.scare(pl.tx, pl.ty);
  if (was !== 'stunned' && herder.mode === 'stunned') rivalRouted(t, pl);
}

// The rival was scared off (by a burst) or flustered (by crowding): it drops its birds.
function rivalRouted(t, pl) {
  rings.push({ x: herder.x, y: herder.y, rgb: RIVAL_A, t0: t, dur: 1.1, r0: 30 * S, r1: 260 * S, w: 4 });
  if (!ending) {
    vn.tone(330, 0.3, { type: 'triangle', gain: 0.05, slide: 165 });
    vn.tone(247, 0.35, { type: 'sine', gain: 0.04, when: 0.08, slide: 123 });
  }
  const who = pl ? [pl] : [...players.values()].filter(q => q.down && Math.hypot(q.x - herder.x, q.y - herder.y) < 260 * S);
  for (const q of who) {
    q.phoneText = 'You chased off the Rival! Grab the birds it dropped';
    q.phoneAt = t;
    vn.toPhone(q.id, { text: q.phoneText });
  }
}

const plumes = [];   // reaction plumes still trickling out: { x, slot, left, rate }
vn.onReact((emoji, name) => {
  let pl = null;
  for (const q of players.values()) if (q.fullName === name) pl = q;
  const big = Math.min(5, Math.max(1, flock.alive / 3000));   // a plume that shows in a big flock
  plumes.push({ x: pl ? pl.x : W * (0.15 + 0.7 * rand()), slot: pl ? pl.slot : -1, left: Math.round(70 * big), rate: 100 * big });
  if (!ending) {
    vn.tone(784, 0.35, { type: 'sine', gain: 0.045, slide: 1175 });
    vn.tone(1175, 0.4, { type: 'sine', gain: 0.03, when: 0.09 });
  }
});

vn.onEnd(() => { ending = true; });   // the engine crossfades; just stop making sounds

// ---- sound -------------------------------------------------------------------
let noise = null;
function whoosh() {
  if (ending) return;
  const ac = vn.audio();
  if (!noise) {
    noise = ac.createBuffer(1, (ac.sampleRate * 0.7) | 0, ac.sampleRate);
    const d = noise.getChannelData(0);
    for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
  }
  const t = ac.currentTime;
  const src = ac.createBufferSource();
  src.buffer = noise;
  const bp = ac.createBiquadFilter();
  bp.type = 'bandpass';
  bp.Q.value = 0.9;
  bp.frequency.setValueAtTime(2400, t);
  bp.frequency.exponentialRampToValueAtTime(260, t + 0.55);
  const g = ac.createGain();
  g.gain.setValueAtTime(0.0001, t);
  g.gain.exponentialRampToValueAtTime(0.22, t + 0.04);
  g.gain.exponentialRampToValueAtTime(0.0001, t + 0.6);
  src.connect(bp).connect(g).connect(vn.audioOut);
  src.start(t);
  src.stop(t + 0.65);
}

// ---- adaptive load: bird count and render resolution follow the frame rate ----
function setScale(s) { perf.scale = s; fitGL(); }

function adapt(nowMs) {
  const ms = nowMs - perf.last;
  perf.last = nowMs;
  if (perf.warm > 0) { perf.warm -= ms / 1000; return; }
  if (ms > 250) return;                          // a hiccup (tab hidden, GC): don't count it
  // A sharp drop (vn.fps is the SDK's smoothed frame rate): shed birds now, not in a second.
  const t0 = nowMs / 1000;
  if (vn.fps < 34 && t0 - perf.shedAt > 0.6 && perf.target > MIN_BIRDS) {
    perf.shedAt = t0;
    perf.target = Math.max(MIN_BIRDS, Math.round(perf.target * Math.max(0.55, vn.fps / 50)));
    perf.ceil = perf.target; perf.ceilUntil = t0 + 30;
  }
  perf.frames++; perf.acc += ms;
  if (ms < perf.minMs) perf.minMs = ms;
  if (perf.acc < 1000) return;
  const fps = perf.fps = (perf.frames * 1000) / perf.acc;
  const goal = Math.min(60, Math.max(50, 1000 / perf.minMs));   // the display's rate, 50–60
  perf.frames = 0; perf.acc = 0; perf.minMs = Infinity;
  const t = nowMs / 1000;
  // Our own JS time per frame says whether we're CPU-bound (too many birds) or
  // GPU/fill-bound (too many pixels: software GL in CI, old iGPUs, 4K).
  const cpuBound = perf.cpu > 0.5 * (1000 / fps);
  if (fps < 0.8 * goal) {
    perf.good = 0;
    perf.ceil = Math.max(MIN_BIRDS, Math.round(perf.target * 0.92));
    perf.ceilUntil = t + 30;
    if (perf.scale > 1) setScale(Math.max(1, perf.scale - 0.25));
    else if (!cpuBound && perf.scale > 0.45) setScale(Math.max(0.45, perf.scale - 0.15));
    else perf.target = Math.max(MIN_BIRDS, Math.round(perf.target * Math.max(0.6, Math.min(0.85, fps / goal))));
  } else if (fps >= 0.93 * goal) {
    if (++perf.good < 2) return;
    const settled = t >= perf.ceilUntil;
    const ceil = settled ? TARGET_MAX : perf.ceil;
    if (perf.scale < 1 && settled) setScale(Math.min(1, perf.scale + 0.15));
    else if (perf.target < ceil) perf.target = Math.min(ceil, Math.round(perf.target * 1.15 + 100));
    else if (perf.scale < perf.maxScale && settled) setScale(Math.min(perf.maxScale, perf.scale + 0.25));
    // a smooth stretch: remember this count for the next time Flock plays here
    if (t - perf.savedAt > 5 && flock.alive > 0.9 * perf.target) {
      perf.savedAt = t;
      try { localStorage.setItem(MEMORY, String(perf.target)); } catch { /* storage blocked: start fresh next time */ }
    }
  } else {
    perf.good = 0;
  }
}

function balance() {
  const want = perf.target, alive = flock.alive;
  if (alive < want) {
    const k = Math.min(want - alive, Math.max(4, (want * 0.015) | 0), CAP - flock.n);
    for (let i = 0; i < k; i++) flock.spawn(want);
  } else if (alive > want * 1.05) {
    // far too many (the frame rate collapsed): thin hard and fade them fast
    flock.thin(Math.max(2, Math.ceil((alive - want) * (alive > want * 1.4 ? 0.3 : 0.05))), want);
  }
  // a crowd of fading birds is load we can't afford: let them go quickly
  flock.fadeRate = flock.n - flock.alive > Math.max(300, flock.alive * 0.25) ? 6 : 1.4;
}

// ---- per-frame colours --------------------------------------------------------
// Wild colours per species: each washes between two tints as the bird banks.
// Starlings keep the original cyan-to-lavender; the others are paler, so a
// player's saturated colour still pops on any of them. glow: brightness.
const WILD = [];
WILD[STARLING] = { a: [0.42, 0.74, 0.98], b: [0.80, 0.58, 0.98], glow: 0.55 };
WILD[FINCH] = { a: [1.0, 0.97, 0.76], b: [0.93, 1.0, 0.84], glow: 0.62 };
WILD[SWIFT] = { a: [0.66, 1.0, 0.86], b: [0.78, 0.92, 1.0], glow: 0.7 };
WILD[KITE] = { a: [0.86, 0.9, 1.0], b: [1.0, 0.9, 0.82], glow: 0.62 };
const wildRGB = new Float32Array(WILD.length * 6);
let sizeBoost = 1, dim = 1;
function fill(t) {
  const { n, x, y, vx, vy, owner, tint, panic, life, seed, kind } = flock;
  // The wild flock is pale and iridescent: its tint follows each bird's heading,
  // so colour washes across the flock as it banks. The tints drift slowly.
  const h = t * 0.05;
  for (let k = 0; k < WILD.length; k++) {
    const w = WILD[k], j = k * 6;
    wildRGB[j] = w.a[0] + (k === STARLING ? 0.08 * Math.sin(h) : 0);
    wildRGB[j + 1] = w.a[1] + (k === STARLING ? 0.07 * Math.sin(h * 1.3 + 1) : 0);
    wildRGB[j + 2] = w.a[2];
    wildRGB[j + 3] = w.b[0] + (k === STARLING ? 0.08 * Math.sin(h * 0.8 + 2) : 0);
    wildRGB[j + 4] = w.b[1]; wildRGB[j + 5] = w.b[2];
  }
  const glow = WILD.map(w => w.glow * dim);
  glow[KITE] = WILD[KITE].glow;   // drawn crisp on top, not into the trails: no dimming
  let nb = 0, nk = 0;   // birds written to the flock pass / the kite pass
  const phase = t * 0.21, pc = Math.cos(phase), ps = Math.sin(phase);
  for (let i = 0; i < n; i++) {
    const vxi = vx[i], vyi = vy[i], sp = Math.sqrt(vxi * vxi + vyi * vyi) + 1e-6, ki = kind[i], wc = ki * 6;
    const s = 0.5 + 0.38 * ((vxi * pc + vyi * ps) / sp) + 0.12 * (seed[i] - 0.5);
    let r = wildRGB[wc] + (wildRGB[wc + 3] - wildRGB[wc]) * s;
    let g = wildRGB[wc + 1] + (wildRGB[wc + 4] - wildRGB[wc + 1]) * s;
    let b = wildRGB[wc + 2] + (wildRGB[wc + 5] - wildRGB[wc + 2]) * s;
    let k = glow[ki];
    const o = owner[i];
    if (o === RIVAL) {
      // the rival's birds shimmer from amber toward magenta, each on its own beat
      const m = tint[i], w = 0.35 + 0.35 * Math.sin(t * 2.2 + seed[i] * 12.6);
      const cr = RIVAL_A[0] + (RIVAL_B[0] - RIVAL_A[0]) * w;
      const cg = RIVAL_A[1] + (RIVAL_B[1] - RIVAL_A[1]) * w;
      const cb = RIVAL_A[2] + (RIVAL_B[2] - RIVAL_A[2]) * w;
      r += (cr - r) * m; g += (cg - g) * m; b += (cb - b) * m;
      k += (0.55 - k * 0.4) * m;
    } else if (o >= 0) {
      // herded birds glow at full strength even when the wild flock is dimmed for the crowd
      const m = tint[i], c = o * 3;
      r += (slotRGB[c] - r) * m; g += (slotRGB[c + 1] - g) * m; b += (slotRGB[c + 2] - b) * m;
      k += (0.62 - k * 0.4) * m;
    }
    const p = panic[i];
    if (p > 0.01) { r += (1 - r) * p * 0.4; g += (1 - g) * p * 0.4; b += (1 - b) * p * 0.4; k *= 1 + p * 1.4; }
    let out = data, j;
    if (ki === KITE && nk < KITE_CAP) { out = kdata; j = nk++ * FLOATS; } else j = nb++ * FLOATS;
    out[j] = x[i]; out[j + 1] = y[i]; out[j + 2] = vx[i]; out[j + 3] = vy[i];
    out[j + 4] = r; out[j + 5] = g; out[j + 6] = b; out[j + 7] = k * life[i];
    out[j + 8] = ki; out[j + 9] = seed[i];
  }
  drawn = nb; kites = nk;
}

// ---- tally + phone feedback ------------------------------------------------------
let ranked = [];
let milestoneStep = 100;   // a chime per this many birds herded (more birds, bigger steps)
function tally(t) {
  milestoneStep = flock.alive > 12000 ? 500 : flock.alive > 6000 ? 250 : 100;
  ranked = [...players.values()];
  for (const pl of ranked) pl.count = flock.counts[pl.slot];
  ranked.sort((a, b) => b.count - a.count);
  ranked.forEach((pl, i) => { pl.rank = i + 1; });
  for (const pl of ranked) {
    const m = Math.floor(pl.count / milestoneStep);
    if (m > pl.milestone && !ending) vn.tone(520 + 35 * Math.min(m, 20), 0.14, { type: 'triangle', gain: 0.045 });
    pl.milestone = m;
    if (t - pl.phoneAt < 2) continue;
    if (herder.victim === pl.slot && herder.mode === 'hunt' && t - pl.warnedAt > 12 &&
        Math.hypot(herder.x - herder.tx, herder.y - herder.ty) < 200 * S) {
      pl.warnedAt = t; pl.phoneAt = t; pl.phoneText = WARN;
      vn.toPhone(pl.id, { text: WARN });
      continue;
    }
    const text = pl.count
      ? `You're herding ${pl.count} birds${ranked.length > 1 ? ` · #${pl.rank} of ${ranked.length}` : ''}`
      : HELP;
    if (text !== pl.phoneText) { vn.toPhone(pl.id, { text }); pl.phoneText = text; pl.phoneAt = t; }
  }
}

// ---- overlay: rings, cursors, names, tally ----------------------------------------
function drawUI(t, dt) {
  ctx.setTransform(uiScale, 0, 0, uiScale, 0, 0);
  ctx.clearRect(0, 0, W, H);
  ctx.lineCap = 'round';

  for (let i = rings.length - 1; i >= 0; i--) {
    const r = rings[i], p = (t - r.t0) / r.dur;
    if (p >= 1) { rings.splice(i, 1); continue; }
    const e = 1 - (1 - p) ** 3;
    ctx.beginPath();
    ctx.arc(r.x, r.y, r.r0 + (r.r1 - r.r0) * e, 0, Math.PI * 2);
    ctx.strokeStyle = css(r.rgb, 0.75 * (1 - p));
    ctx.lineWidth = r.w * S * (1 - p * 0.6) + 0.5;
    ctx.stroke();
  }

  drawRival(t);

  const fs = Math.max(12, 16 * S);
  const RA = 230 * S;
  for (const pl of players.values()) {
    pl.glow += ((pl.down ? 1 : 0) - pl.glow) * (1 - Math.exp(-dt * 10));
    if (!pl.down && t - pl.lastTouch > 12 && t - pl.joinedAt > 8) continue;   // long idle: hide
    const { x, y, rgb, glow } = pl;
    const gr = (22 + 34 * glow) * S;
    const grad = ctx.createRadialGradient(x, y, 0, x, y, gr);
    grad.addColorStop(0, css(rgb, 0.18 + 0.32 * glow));
    grad.addColorStop(1, css(rgb, 0));
    ctx.fillStyle = grad;
    ctx.fillRect(x - gr, y - gr, gr * 2, gr * 2);
    if (glow > 0.03) {                               // the reach of your call
      ctx.setLineDash([3 * S, 11 * S]);
      ctx.lineDashOffset = -t * 24 * S * ((pl.slot & 1) ? 1 : -1);
      ctx.beginPath();
      ctx.arc(x, y, RA * (0.9 + 0.1 * glow), 0, Math.PI * 2);
      ctx.strokeStyle = css(rgb, 0.22 * glow);
      ctx.lineWidth = 1.5 * S;
      ctx.stroke();
      ctx.setLineDash([]);
    }
    ctx.beginPath();
    ctx.arc(x, y, (7 + 3 * glow) * S, 0, Math.PI * 2);
    ctx.strokeStyle = css(rgb, 0.55 + 0.45 * glow);
    ctx.lineWidth = 2.5 * S;
    ctx.stroke();
    ctx.beginPath();
    ctx.arc(x, y, (2.2 + 1.6 * glow) * S, 0, Math.PI * 2);
    ctx.fillStyle = `rgba(255,255,255,${0.45 + 0.55 * glow})`;
    ctx.fill();
    ctx.font = `700 ${fs}px system-ui, sans-serif`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'alphabetic';
    ctx.lineJoin = 'round';
    ctx.lineWidth = 4 * S;
    ctx.strokeStyle = 'rgba(2,3,10,0.7)';
    const half = ctx.measureText(pl.name).width / 2 + 6;            // keep the name on screen
    const lx = Math.min(W - half, Math.max(half, x));
    const ly = y - 18 * S < fs + 4 ? y + 18 * S + fs : y - 18 * S;
    ctx.strokeText(pl.name, lx, ly);
    ctx.fillStyle = css(rgb, 0.6 + 0.4 * glow);
    ctx.fillText(pl.name, lx, ly);
  }

  // tally, top-left
  const rows = ranked.filter(pl => pl.count > 0).slice(0, 8);
  if (herder.count > 0 && players.size > 0) {
    const rv = { name: RIVAL_NAME, count: herder.count, rgb: rivalRGB(t, 0) };
    const at = rows.findIndex(r => r.count < rv.count);
    rows.splice(at < 0 ? rows.length : at, 0, rv);
  }
  const x0 = Math.max(18, 30 * S), y0 = Math.max(16, 26 * S);
  ctx.textBaseline = 'middle';
  if (rows.length) {
    const lh = fs * 1.5, wPanel = fs * 12.5;
    ctx.fillStyle = 'rgba(3,5,14,0.45)';
    ctx.beginPath();
    ctx.roundRect(x0 - fs * 0.75, y0 - fs * 0.5, wPanel, lh * (rows.length + 0.8) + fs * 0.4, fs * 0.6);
    ctx.fill();
    ctx.font = `700 ${fs * 0.68}px system-ui, sans-serif`;
    ctx.textAlign = 'left';
    ctx.fillStyle = 'rgba(214,224,255,0.55)';
    ctx.fillText('H E R D I N G', x0, y0 + fs * 0.35);
    ctx.font = `600 ${fs}px system-ui, sans-serif`;
    rows.forEach((pl, k) => {
      const y = y0 + lh * (k + 1);
      ctx.beginPath();
      ctx.arc(x0 + fs * 0.35, y, fs * 0.33, 0, Math.PI * 2);
      ctx.fillStyle = css(pl.rgb, 1);
      ctx.fill();
      ctx.textAlign = 'left';
      ctx.fillStyle = 'rgba(236,240,255,0.9)';
      ctx.fillText(pl.name, x0 + fs * 1.1, y);
      ctx.textAlign = 'right';
      ctx.fillStyle = css(pl.rgb, 1);
      ctx.fillText(String(pl.count), x0 + wPanel - fs * 1.5, y);
    });
  } else if (players.size === 0) {
    ctx.font = `500 ${fs * 0.9}px system-ui, sans-serif`;
    ctx.textAlign = 'left';
    ctx.fillStyle = 'rgba(214,224,255,0.4)';
    ctx.fillText('Join on your phone to herd the flock, before the Rival takes it', x0, y0 + fs * 0.35);
  }
}

function rivalRGB(t, ph) {
  const w = 0.5 + 0.5 * Math.sin(t * 2.2 + ph);
  return RIVAL_A.map((a, i) => a + (RIVAL_B[i] - a) * w);
}

// The rival: a shepherd's star with a dark heart, its reach, a pressure arc while
// players crowd it, and its name and haul.
function drawRival(t) {
  const { x, y, mode, pressure, count } = herder;
  const stunned = mode === 'stunned';
  const sinceStun = herder.t - herder.stunAt;
  const rgb = rivalRGB(t, 0), rgb2 = rivalRGB(t, Math.PI);
  const fs = Math.max(12, 16 * S);
  const gr = 70 * S;
  const grad = ctx.createRadialGradient(x, y, 0, x, y, gr);
  grad.addColorStop(0, css(rgb, stunned ? 0.12 : 0.3));
  grad.addColorStop(1, css(rgb, 0));
  ctx.fillStyle = grad;
  ctx.fillRect(x - gr, y - gr, gr * 2, gr * 2);
  if (!stunned) {                                  // its reach
    ctx.setLineDash([2 * S, 9 * S]);
    ctx.lineDashOffset = t * 30 * S;
    ctx.beginPath();
    ctx.arc(x, y, 230 * S * 0.9, 0, Math.PI * 2);
    ctx.strokeStyle = css(rgb2, 0.2);
    ctx.lineWidth = 1.5 * S;
    ctx.stroke();
    ctx.setLineDash([]);
  }
  if (pressure > 0.02 && !stunned) {               // crowd it until this closes
    ctx.beginPath();
    ctx.arc(x, y, 34 * S, -Math.PI / 2, -Math.PI / 2 + Math.PI * 2 * Math.min(1, pressure));
    ctx.strokeStyle = 'rgba(255,255,255,0.85)';
    ctx.lineWidth = 3.5 * S;
    ctx.stroke();
  }
  // the star: four points, slowly turning (spinning wildly when routed)
  const spin = stunned ? t * 9 : t * 0.8;
  const wob = stunned ? 0.75 + 0.15 * Math.sin(sinceStun * 30) : 1;
  const R1 = 22 * S * wob, R2 = 8 * S * wob;
  ctx.beginPath();
  for (let k = 0; k < 8; k++) {
    const a = spin + (k * Math.PI) / 4, r = k & 1 ? R2 : R1;
    const px = x + Math.cos(a) * r, py = y + Math.sin(a) * r;
    if (k) ctx.lineTo(px, py); else ctx.moveTo(px, py);
  }
  ctx.closePath();
  ctx.fillStyle = 'rgba(8,6,18,0.85)';
  ctx.fill();
  ctx.lineJoin = 'round';
  ctx.lineWidth = 3 * S;
  ctx.strokeStyle = css(rgb, stunned ? 0.5 : 1);
  ctx.stroke();
  ctx.beginPath();
  ctx.arc(x, y, 3.2 * S, 0, Math.PI * 2);
  ctx.fillStyle = css(rgb2, 1);
  ctx.fill();
  // label
  const label = stunned ? `${RIVAL_NAME} (routed!)` : count > 0 ? `${RIVAL_NAME} · ${count}` : RIVAL_NAME;
  ctx.font = `800 ${fs}px system-ui, sans-serif`;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'alphabetic';
  const half = ctx.measureText(label).width / 2 + 6;
  const lx = Math.min(W - half, Math.max(half, x));
  const ly = y - 32 * S < fs + 4 ? y + 34 * S + fs : y - 32 * S;
  ctx.lineWidth = 4 * S;
  ctx.strokeStyle = 'rgba(2,3,10,0.75)';
  ctx.strokeText(label, lx, ly);
  ctx.fillStyle = css(rgb, 0.95);
  ctx.fillText(label, lx, ly);
}

// ---- main loop -----------------------------------------------------------------
flock.seedRing(Math.round(perf.target * 0.8));
for (let i = 0; i < 30; i++) flock.step(1 / 60);    // let the rings loosen into flocks

vn.loop((dt, t) => {
  const frameStart = performance.now();
  adapt(frameStart);
  const tt = now();
  let active = 0;
  const k = 1 - Math.exp(-dt * 16);
  for (const pl of players.values()) {
    if (pl.down && tt - pl.lastSeen > 2.6) pl.down = false;   // a finger that stopped reporting
    pl.x += (pl.tx - pl.x) * k;
    pl.y += (pl.ty - pl.y) * k;
    flock.setCursor(pl.slot, pl.x, pl.y, pl.down);
    if (pl.down) active++;
  }
  for (let i = plumes.length - 1; i >= 0; i--) {
    const pm = plumes[i];
    const k = Math.min(pm.left, Math.ceil(pm.rate * dt), CAP - flock.n);
    flock.rise(pm.x, k, pm.slot);
    pm.left -= k;
    if (pm.left <= 0 || flock.n >= CAP) plumes.splice(i, 1);
  }
  balance();
  const wasMode = herder.mode;
  herder.update(dt, [...players.values()]);
  if (wasMode !== 'stunned' && herder.mode === 'stunned') rivalRouted(tt, null);   // crowded out
  const simStart = performance.now();
  flock.step(dt, { roost: active ? 0.45 : 1, calm: active > 0 });
  perf.sim += (performance.now() - simStart - perf.sim) * 0.1;
  tally(tt);
  fill(t);

  // a big flock is drawn finer and dimmer, so it reads as a murmuration, not a white-out
  const crowd = 3000 / Math.max(1, flock.alive);
  sizeBoost += (Math.min(1.8, Math.max(0.78, Math.pow(crowd, 0.3))) - sizeBoost) * Math.min(1, dt);
  dim += (Math.min(1, Math.max(0.5, Math.pow(crowd, 0.4))) - dim) * Math.min(1, dt);
  const sky = t * 0.012;
  renderer.draw({
    n: drawn, data, kn: kites, kdata, cssW: W, cssH: H,
    fade: Math.pow(0.76 - 0.12 * (1 - dim) / 0.5, dt * 60),   // shorter trails in a dense flock
    size: 2.0 * S * sizeBoost,
    big: S,
    stretch: (0.0065 / S) * (0.45 + 0.55 * (dim - 0.5) / 0.5),
    exposure: 1.45,
    top: [0.008, 0.010, 0.034],
    bottom: [0.065 + 0.025 * Math.sin(sky), 0.038 + 0.015 * Math.sin(sky + 2), 0.095 + 0.015 * Math.sin(sky + 4)],
    time: t,
  });
  drawUI(tt, dt);
  perf.cpu += (performance.now() - frameStart - perf.cpu) * 0.1;
});

window.flockDebug = { perf, flock, players, herder };   // for poking at it from devtools
vn.ready();
