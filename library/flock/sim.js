// Flock simulation: boids of four species in screen space (CSS px), in typed
// arrays, with a counting-sort spatial hash rebuilt every frame.
//
// Each species has its own size, speeds, turn rate, reach and cohesion, and
// flocks only with its own kind; every bird keeps its distance from every other,
// big kites clear a hole as they plough through, and alarm spreads across
// species. The flock owns the roosts the species wander round, the invisible
// hawk, and the eddies / roost splits that keep it lively; players' cursors (and
// the rival herder, see herder.js) and bursts come in from main.js through
// setCursor() / burst() / rise().
//
// Scaling: the hash is copied into cell order each frame so neighbour reads are
// contiguous; each bird's neighbour forces are refreshed every `stagger` frames
// (1–3, more birds → more staggered) and cached in between; every bird looks at
// a handful of its own kind (starlings really do track about seven neighbours);
// a bigger flock packs tighter. The few swifts and kites flock among themselves
// in passes of their own, with a longer reach than a tight hash cell allows, and
// the kites shove the small birds aside through the hash.

export const CAP = 26000;    // hard ceiling on birds (the adaptive target stays below this)
export const SLOTS = 64;     // colour owners (players), reused once their birds fade
export const RIVAL = SLOTS - 1;   // the AI herder's colour slot: never handed to a player
const TAU = Math.PI * 2;

export const STARLING = 0, FINCH = 1, SWIFT = 2, KITE = 3;
export const KINDS = 4;
const DENS_MIN = 0.34;
// Per species. share: of the flock (kites also capped by count) · speed: px/s at
// 1080p · turn: cap on acceleration (Infinity = none) · reach: perception radius,
// × the hash cell · space: personal space, × the base separation radius ·
// align / cohere: how hard it matches and closes on its own kind · wander /
// flutter: wobble size and rate · near: own-kind neighbours it looks at ·
// obey: how strongly a finger pulls it · max: cap on the count, at 1080p.
// Swifts and kites flock in passes of their own, with reach / space in px at 1080p.
// render.js draws each species its own shape.
export const SPECIES = [
  { name: 'starling', share: 0.71, speed: [125, 250], turn: Infinity, reach: 1.00, space: 1.0, align: 3.0, cohere: 9.0, wander: 45, flutter: 1.0, near: 12, obey: 1.0 },
  { name: 'finch',    share: 0.22, speed: [165, 330], turn: Infinity, reach: 0.75, space: 0.7, align: 4.6, cohere: 15, wander: 120, flutter: 3.2, near: 10, obey: 1.15 },
  { name: 'swift',    share: 0.035, speed: [210, 400], turn: Infinity, reach: 70, space: 10, align: 3.2, cohere: 6.0, wander: 30, flutter: 0.8, near: 8, obey: 0.85, max: 420 },
  { name: 'kite',     share: 0.01, speed: [62, 118], turn: 165, reach: 420, space: 170, align: 0.7, cohere: 0.35, wander: 14, flutter: 0.35, near: 6, obey: 0.6, max: 14 },
];
export const KITE_ROOM = 34;   // px at 1080p: small birds are shoved out of this radius round a kite
// Cross-species alarm: a swift darting through makes finches flinch, a kite
// overhead unsettles the small birds. [victim][visitor]
const FLINCH = [
  [0, 0, 0.06, 0.16],
  [0, 0, 0.24, 0.22],
  [0, 0, 0, 0.1],
  [0, 0, 0, 0],
];

export class Flock {
  constructor(rand) {
    this.rand = rand;
    this.n = 0;
    const f = () => new Float32Array(CAP);
    this.x = f(); this.y = f(); this.vx = f(); this.vy = f();
    this.fax = f(); this.fay = f();   // cached neighbour forces (alignment, cohesion, separation, wobble)
    this.psp = f();           // cached alarm spreading in from the most startled neighbour
    this.tint = f();          // how much of its owner's colour a bird carries, 0..1
    this.panic = f();         // 0..1: speeds birds up and lights them; spreads neighbour to neighbour
    this.life = f();          // fade in / out, 0..1
    this.seed = f();          // per-bird constant in 0..1 (colour jitter, wobble and wingbeat phase)
    this.dash = f();          // swifts: 0..1, a burst of speed that fades
    this.kind = new Uint8Array(CAP);
    this.owner = new Int16Array(CAP).fill(-1);
    this.dying = new Uint8Array(CAP);
    this.sorted = new Int32Array(CAP);
    this.cellOf = new Int32Array(CAP);
    // the hash in cell order: x, y, vx, vy per bird, plus kind and panic
    this.sd = new Float32Array(CAP * 4);
    this.sk = new Uint8Array(CAP);
    this.sp = new Float32Array(CAP);

    this.counts = new Int32Array(SLOTS);   // the tally: birds per slot with tint > 0.5
    this.held = new Int32Array(SLOTS);     // birds still carrying any of the slot's colour
    this.slotAlive = new Uint8Array(SLOTS);
    this.cx = new Float32Array(SLOTS);
    this.cy = new Float32Array(SLOTS);
    this.cOn = new Uint8Array(SLOTS);
    this.cPull = new Float32Array(SLOTS).fill(1);   // per-cursor strength of the pull
    this.cDye = new Float32Array(SLOTS).fill(1);    // … and of the dye
    this.leaky = -1;          // a slot whose birds lose its colour when they stray from its cursor
    this.activeSlots = [];
    this.kindCount = new Int32Array(KINDS);   // living (not fading) birds per species
    this.want = new Int32Array(KINDS);

    // species tables for the hot loops
    const K = KINDS, col = k => Float32Array.from(SPECIES, s => s[k]);
    this.kAlign = col('align'); this.kCohere = col('cohere'); this.kWander = col('wander');
    this.kFlutter = col('flutter'); this.kObey = col('obey'); this.kTurn = col('turn');
    this.kNear = Int32Array.from(SPECIES, s => s.near);
    this.kReach2 = new Float32Array(K); this.kMin = new Float32Array(K); this.kMax = new Float32Array(K);
    this.sep2 = new Float32Array(K * K);   // squared separation radius per pair
    this.flinch = Float32Array.from(FLINCH.flat());
    this.roostX = new Float32Array(K); this.roostY = new Float32Array(K);
    this.roostR = new Float32Array(K); this.roostK = new Float32Array(K);

    this.W = 0; this.H = 0; this.S = 1;
    this.dens = 1;            // 1 for a small flock, down to DENS_MIN for a huge one: shrinks spacing and reach
    this.stagger = 1;
    this.t = 0;
    this.frame = 0;
    this.alive = 0;           // birds not fading out
    this.fadeRate = 1.4;      // how fast thinned birds fade (per second); main.js raises it to shed load fast
    this.roost = { x: 0, y: 0 };
    this.hawk = { x: -300, y: -300, vx: 120, vy: 40, mode: 'cruise', timer: 7, target: 0 };
    this.startle = 2;
    // eddies: short-lived whirlpools that spin a knot out of the flock
    this.eddy = { x: 0, y: 0, vx: 0, vy: 0, age: 0, dur: 0, spin: 1, wait: 5 };
    // roost splits: the starlings part into two sub-flocks for a while, then rejoin
    this.split = { s: 0, ox: 0, oy: 0, age: 0, dur: 0, wait: 12 };
    // the swifts' hunting ground: jumps somewhere new every few seconds
    this.swiftSpot = { x: 0, y: 0, tx: 0, ty: 0, wait: 0 };
    // a pack swerve: every swift near (x, y) darts off at the same angle this frame
    this.swerve = { on: 0, x: 0, y: 0, a: 0, wait: 1 };
  }

  resize(W, H) {
    if (this.W) {
      const sx = W / this.W, sy = H / this.H;
      for (let i = 0; i < this.n; i++) { this.x[i] *= sx; this.y[i] *= sy; }
      this.hawk.x *= sx; this.hawk.y *= sy;
    }
    this.W = W; this.H = H;
    this.S = Math.sqrt((W * H) / (1920 * 1080));
    // room for the finest grid the density scaling can ask for
    const Rmin = 44 * this.S * DENS_MIN;
    const cells = (Math.ceil(W / Rmin) + 3) * (Math.ceil(H / Rmin) + 3);
    this.cellStart = new Int32Array(cells + 1);
    this.cellFill = new Int32Array(cells);
    this.swiftSpot.x = this.swiftSpot.tx = W * 0.3; this.swiftSpot.y = this.swiftSpot.ty = H * 0.35;
    this.scale();
  }

  /** Radii and speeds for the current screen size and flock density. */
  scale() {
    const S = this.S, d = this.dens;
    this.R = 44 * S * d;              // largest perception radius = grid cell size
    this.RS = 15 * S * d;             // base separation radius
    this.cols = Math.ceil(this.W / this.R) + 3;   // one padding cell each side, plus a spare
    this.rows = Math.ceil(this.H / this.R) + 3;
    // swifts and kites keep their distance in their own passes: to the hash they're ordinary-sized
    const own = k => k === SWIFT || k === KITE;
    const space = k => (own(k) ? 1 : SPECIES[k].space);
    for (let k = 0; k < KINDS; k++) {
      const sp = SPECIES[k];
      this.kReach2[k] = own(k) ? (sp.reach * S) ** 2 : (this.R * sp.reach) ** 2;
      this.kMin[k] = sp.speed[0] * S; this.kMax[k] = sp.speed[1] * S;
      for (let j = 0; j < KINDS; j++) {
        const m = Math.max(space(k), space(j));
        this.sep2[k * KINDS + j] = (this.RS * m) ** 2;
      }
    }
    this.sepSoft = (0.35 * this.RS) ** 2;   // softens the push between birds that are nearly touching
  }

  /** How many of each species a flock of `total` should have. */
  quota(total) {
    const want = this.want;
    let rest = total;
    for (let k = KINDS - 1; k > 0; k--) {
      const sp = SPECIES[k];
      let w = Math.round(total * sp.share);
      if (sp.max) w = Math.min(w, Math.round(sp.max * this.S * this.S));
      want[k] = w; rest -= w;
    }
    want[0] = Math.max(0, rest);
    return want;
  }

  add(x, y, vx, vy, owner = -1, tint = 0, panic = 0, kind = STARLING) {
    if (this.n >= CAP) return -1;
    const i = this.n++;
    this.x[i] = x; this.y[i] = y; this.vx[i] = vx; this.vy[i] = vy;
    this.owner[i] = owner; this.tint[i] = owner >= 0 ? tint : 0;
    this.panic[i] = panic; this.psp[i] = 0; this.fax[i] = 0; this.fay[i] = 0; this.dash[i] = 0;
    this.life[i] = 0; this.dying[i] = 0; this.seed[i] = this.rand();
    this.kind[i] = kind;
    this.kindCount[kind]++;
    return i;
  }

  /** Scatter `count` birds in loose swirling rings, one per species: a good-looking first frame. */
  seedRing(count) {
    const { W, H, rand } = this;
    const want = this.quota(count);
    for (let k = 0; k < KINDS; k++) {
      for (let m = 0; m < want[k]; m++) {
        const a = rand() * TAU;
        const r = k === KITE ? 0.3 + rand() * 0.15 : k === FINCH ? 0.1 + rand() * 0.08 : 0.18 + rand() * 0.16;
        const ox = k === FINCH ? -0.28 * W : k === SWIFT ? 0.22 * W : 0;
        const x = W * 0.5 + ox + Math.cos(a) * r * H * 1.2;
        const y = H * 0.5 + Math.sin(a) * r * H * 0.75;
        const sp = this.kMax[k] * (0.6 + rand() * 0.3);
        const i = this.add(x, y, -Math.sin(a) * sp, Math.cos(a) * sp, -1, 0, 0, k);
        if (i >= 0) this.life[i] = 1;
      }
    }
  }

  /** Add one bird of whichever species is furthest under its share, next to one of its kind. */
  spawn(total) {
    const { rand, want } = this;
    this.quota(total);
    let k = 0, gap = -Infinity;
    for (let q = 0; q < KINDS; q++) {
      const g = (want[q] - this.kindCount[q]) / (want[q] + 1);
      if (g > gap) { gap = g; k = q; }
    }
    let j = -1;
    for (let tries = 0; tries < 10 && this.n > 0; tries++) {
      const c = (rand() * this.n) | 0;
      if (this.kind[c] === k && !this.dying[c]) { j = c; break; }
    }
    if (j < 0) {   // none of its kind found: arrive from beyond an edge, heading in
      const a = rand() * TAU, sp = this.kMax[k] * 0.8;
      const x = this.W * (0.5 - 0.62 * Math.cos(a)), y = this.H * (0.5 - 0.62 * Math.sin(a));
      return this.add(x, y, Math.cos(a) * sp, Math.sin(a) * sp, -1, 0, 0, k);
    }
    const jit = this.R * 0.6;
    const c = Math.cos((rand() - 0.5) * 0.6), s = Math.sin((rand() - 0.5) * 0.6);
    return this.add(this.x[j] + (rand() - 0.5) * jit, this.y[j] + (rand() - 0.5) * jit,
      this.vx[j] * c - this.vy[j] * s, this.vx[j] * s + this.vy[j] * c, -1, 0, 0, k);
  }

  /** Fade out up to `k` birds from the species furthest over their share, preferring uncoloured ones. */
  thin(k, total) {
    const { rand, want } = this;
    this.quota(total);
    for (let m = 0; m < k && this.alive > 0; m++) {
      let kk = 0, over = -Infinity;
      for (let q = 0; q < KINDS; q++) {
        const g = (this.kindCount[q] - want[q]) / (want[q] + 1);
        if (g > over) { over = g; kk = q; }
      }
      let pick = -1;
      for (let tries = 0; tries < 12; tries++) {
        const i = (rand() * this.n) | 0;
        if (this.dying[i] || this.kind[i] !== kk) continue;
        pick = i;
        if (this.owner[i] < 0) break;
      }
      if (pick < 0) {   // a rare species (kites): walk from a random spot to the next one
        const n = this.n, from = (rand() * n) | 0;
        for (let m = 0; m < n && pick < 0; m++) {
          const i = (from + m) % n;
          if (!this.dying[i] && this.kind[i] === kk) pick = i;
        }
      }
      if (pick < 0) return;
      this.dying[pick] = 1;
      this.kindCount[kk]--;
      this.alive--;
    }
  }

  setCursor(slot, x, y, on) {
    this.cx[slot] = x; this.cy[slot] = y; this.cOn[slot] = on ? 1 : 0;
  }

  /** Strip `slot`'s colour from birds within `rad` of (x0, y0), with a startle. */
  release(x0, y0, rad, slot) {
    const { n, x, y, panic, owner, tint } = this;
    const R2 = rad * rad;
    let freed = 0;
    for (let i = 0; i < n; i++) {
      if (owner[i] !== slot) continue;
      const dx = x[i] - x0, dy = y[i] - y0, d2 = dx * dx + dy * dy;
      if (d2 >= R2) continue;
      owner[i] = -1; tint[i] = 0; freed++;
      panic[i] = Math.max(panic[i], 0.6);
    }
    return freed;
  }

  /** Eddies, roost splits and the swifts' wandering spot: timers and placement (seeded, so repeatable). */
  moveSwirls(dt) {
    const { rand, W, H } = this;
    const e = this.eddy;
    if (e.dur > 0) {
      e.age += dt;
      if (e.age >= e.dur) { e.dur = 0; e.wait = 5 + rand() * 8; }
      else { e.x += e.vx * dt; e.y += e.vy * dt; }
    } else if ((e.wait -= dt) <= 0 && this.n > 0) {
      const j = (rand() * this.n) | 0;   // start inside the flock, on some bird
      e.x = Math.min(W * 0.85, Math.max(W * 0.15, this.x[j]));
      e.y = Math.min(H * 0.85, Math.max(H * 0.15, this.y[j]));
      e.vx = this.vx[j] * 0.25; e.vy = this.vy[j] * 0.25;
      e.age = 0; e.dur = 3.5 + rand() * 2.5; e.spin = rand() < 0.5 ? -1 : 1;
    }
    const sp = this.split;
    if (sp.dur > 0) {
      sp.age += dt;
      // ease in over 1.5 s, hold, ease out over 2 s
      sp.s = Math.min(1, sp.age / 1.5, Math.max(0, (sp.dur - sp.age) / 2));
      if (sp.age >= sp.dur) { sp.dur = 0; sp.s = 0; sp.wait = 14 + rand() * 12; }
    } else if ((sp.wait -= dt) <= 0) {
      const a = rand() * Math.PI;
      const d = (0.16 + rand() * 0.08) * Math.min(W, H) * 1.3;
      sp.ox = Math.cos(a) * d; sp.oy = Math.sin(a) * d * 0.6;
      sp.age = 0; sp.dur = 7 + rand() * 4;
    }
    const ss = this.swiftSpot;
    if ((ss.wait -= dt) <= 0) {
      ss.wait = 4 + rand() * 4;
      ss.tx = W * (0.15 + 0.7 * rand()); ss.ty = H * (0.15 + 0.55 * rand());
    }
    const k = Math.min(1, dt * 0.9);
    ss.x += (ss.tx - ss.x) * k; ss.y += (ss.ty - ss.y) * k;
    const sw = this.swerve;
    sw.on = 0;
    if ((sw.wait -= dt) <= 0 && this.kindCount[SWIFT] > 0) {
      sw.wait = 0.5 + rand() * 1.1;
      for (let tries = 0; tries < 12; tries++) {   // centred on some swift
        const j = (rand() * this.n) | 0;
        if (this.kind[j] !== SWIFT) continue;
        sw.on = 1; sw.x = this.x[j]; sw.y = this.y[j]; sw.a = (rand() < 0.5 ? -1 : 1) * (0.6 + rand() * 0.9);
        break;
      }
    }
  }

  /** A predator burst at (x0, y0): birds flee and other players' colour is knocked off. */
  burst(x0, y0, slot) {
    const { n, x, y, vx, vy, panic, owner, tint, S } = this;
    const RB = 300 * S, RB2 = RB * RB, B = 950 * S;
    for (let i = 0; i < n; i++) {
      const dx = x[i] - x0, dy = y[i] - y0, d2 = dx * dx + dy * dy;
      if (d2 >= RB2) continue;
      const d = Math.sqrt(d2) + 1, f = 1 - d / RB;
      vx[i] += (dx / d) * B * f;
      vy[i] += (dy / d) * B * f;
      panic[i] = Math.max(panic[i], 0.55 + 0.45 * f);
      if (owner[i] >= 0 && owner[i] !== slot) {
        tint[i] -= 0.9 * f;
        if (tint[i] <= 0) { owner[i] = -1; tint[i] = 0; }
      }
    }
  }

  /** Birds rising from the bottom edge (reactions): finches and starlings; main.js trickles them out. */
  rise(xc, count, slot) {
    const { rand, S, H } = this;
    for (let k = 0; k < count; k++) {
      const a = -Math.PI / 2 + (rand() - 0.5) * 1.2;
      const kind = rand() < 0.5 ? FINCH : STARLING;
      const sp = this.kMax[kind] * (1.0 + rand() * 0.8);
      this.add(xc + (rand() - 0.5) * 340 * S, H + 6 + rand() * 30 * S,
        Math.cos(a) * sp, Math.sin(a) * sp, slot, 1, 0.6 + 0.4 * rand(), kind);
    }
  }

  buildGrid() {
    const { n, x, y, vx, vy, kind, panic, cellOf, cellStart, cellFill, sorted, sd, sk, sp, cols, rows } = this;
    const inv = 1 / this.R, cells = cols * rows;
    cellStart.fill(0, 0, cells + 1);
    for (let i = 0; i < n; i++) {
      let gx = (x[i] * inv + 1) | 0, gy = (y[i] * inv + 1) | 0;
      if (gx < 0) gx = 0; else if (gx >= cols) gx = cols - 1;
      if (gy < 0) gy = 0; else if (gy >= rows) gy = rows - 1;
      const c = gy * cols + gx;
      cellOf[i] = c;
      cellStart[c + 1]++;
    }
    for (let c = 1; c <= cells; c++) cellStart[c] += cellStart[c - 1];
    cellFill.set(cellStart.subarray(0, cells));
    for (let i = 0; i < n; i++) {
      const s = cellFill[cellOf[i]]++;
      sorted[s] = i;
      const s4 = s * 4;
      sd[s4] = x[i]; sd[s4 + 1] = y[i]; sd[s4 + 2] = vx[i]; sd[s4 + 3] = vy[i];
      sk[s] = kind[i]; sp[s] = panic[i];
    }
  }

  moveHawk(dt, calm) {
    const h = this.hawk, S = this.S, W = this.W, H = this.H;
    h.timer -= dt;
    let tx, ty, speed, steer;
    if (h.mode === 'cruise') {
      // a wide loop that spends much of its time off-screen
      tx = W * (0.5 + 0.78 * Math.sin(this.t * 0.053 + 2));
      ty = H * (0.5 + 0.85 * Math.cos(this.t * 0.041));
      speed = 230 * S; steer = 1.2;
      if (h.timer <= 0 && this.n > 0) {
        h.mode = 'dive'; h.timer = 2.6;
        h.target = (this.rand() * this.n) | 0;
      }
    } else if (h.mode === 'dive') {
      const j = Math.min(h.target, this.n - 1);
      tx = j >= 0 ? this.x[j] : W / 2; ty = j >= 0 ? this.y[j] : H / 2;
      speed = 620 * S; steer = 3.2;
      if (h.timer <= 0 || Math.hypot(tx - h.x, ty - h.y) < 30 * S) { h.mode = 'exit'; h.timer = 1.1; }
    } else {
      tx = h.x + h.vx; ty = h.y + h.vy; speed = 620 * S; steer = 0;
      if (h.timer <= 0) { h.mode = 'cruise'; h.timer = calm ? 15 + this.rand() * 8 : 6 + this.rand() * 6; }
    }
    const dx = tx - h.x, dy = ty - h.y, d = Math.hypot(dx, dy) + 1e-3;
    h.vx += ((dx / d) * speed - h.vx) * Math.min(1, steer * dt);
    h.vy += ((dy / d) * speed - h.vy) * Math.min(1, steer * dt);
    h.x += h.vx * dt; h.y += h.vy * dt;
  }

  /**
   * Neighbour forces for the birds due a refresh this frame (every `stagger`th
   * bird), cached in fax/fay/psp. Walks the hash in cell order, reading the
   * cell-ordered copy: the bird's own row of cells (outward from itself) first,
   * then the rows above and below in alternating order, until it has seen
   * enough of its own kind.
   */
  neighbours() {
    const { n, sorted, cellOf, cellStart, sd, sk, sp, cols, rows, fax, fay, psp, panic, seed, frame } = this;
    const { kReach2, kNear, kAlign, kCohere, kWander, kFlutter, sep2, sepSoft, flinch } = this;
    const stg = this.stagger, due = frame % stg;
    const S = this.S, wS = 5200 * S * S * this.dens * this.dens, t = this.t;
    for (let s0 = 0; s0 < n; s0++) {
      const i = sorted[s0];
      if (i % stg !== due) continue;
      const ki = sk[s0], kk = ki * KINDS;
      if (ki >= SWIFT) continue;   // see swifts() and kites()
      const b4 = s0 * 4, xi = sd[b4], yi = sd[b4 + 1];
      const R2 = kReach2[ki], near = kNear[ki], most = near * 3 + 6;
      let cnt = 0, seen = 0, svx = 0, svy = 0, sdx = 0, sdy = 0, sepx = 0, sepy = 0, pmax = 0;
      const c = cellOf[i];
      let gx = c % cols, gy = (c / cols) | 0;
      if (gx < 1) gx = 1; else if (gx > cols - 2) gx = cols - 2;
      if (gy < 1) gy = 1; else if (gy > rows - 2) gy = rows - 2;
      const flip = (s0 + frame) & 1 ? 1 : -1;
      for (let r = 0; r < 3 && cnt < near && seen < most; r++) {
        const row = gy + (r === 0 ? 0 : r === 1 ? flip : -flip);
        const a = cellStart[row * cols + gx - 1], b = cellStart[row * cols + gx + 2], len = b - a;
        if (len <= 0) continue;
        // own row: outward from this bird; other rows: from a rotating offset
        let lo = s0 - 1, hi = s0 + 1;
        const off = (s0 * 7 + frame) % len;
        for (let m = 0; m < len; m++) {
          let s;
          if (r === 0) {
            if (((m & 1) || lo < a) && hi < b) s = hi++;
            else if (lo >= a) s = lo--;
            else break;
          } else {
            s = a + off + m;
            if (s >= b) s -= len;
          }
          const s4 = s * 4, dx = sd[s4] - xi, dy = sd[s4 + 1] - yi, d2 = dx * dx + dy * dy;
          if (d2 >= R2) continue;
          seen++;
          const kj = sk[s];
          if (kj === ki) { cnt++; svx += sd[s4 + 2]; svy += sd[s4 + 3]; sdx += dx; sdy += dy; }
          else { const fl = flinch[kk + kj]; if (fl > pmax) pmax = fl; }
          if (sp[s] > pmax) pmax = sp[s];
          if (d2 < sep2[kk + kj]) { const w = 1 / (d2 + sepSoft); sepx -= dx * w; sepy -= dy * w; }
          if (cnt >= near || seen >= most) break;
        }
      }
      let fx = sepx * wS, fy = sepy * wS;
      if (cnt) {
        const ic = 1 / cnt, al = kAlign[ki] * (1 + panic[i]), co = kCohere[ki];
        fx += (svx * ic - sd[b4 + 2]) * al + sdx * ic * co;
        fy += (svy * ic - sd[b4 + 3]) * al + sdy * ic * co;
      }
      // a per-bird wobble keeps it alive (finches flutter, kites barely sway)
      const sdi = seed[i], w = sdi * 40 + t * kFlutter[ki] * (0.6 + sdi * 0.5), wa = kWander[ki] * S;
      fx += Math.cos(w * 1.7) * wa;
      fy += Math.sin(w * 1.3) * wa;
      fax[i] = fx; fay[i] = fy;
      psp[i] = pmax * 0.87 - 0.02;
    }
  }

  /**
   * The swifts: packs of their own. Few enough to check every swift against
   * every other (for those due a refresh), which lets a pack hold together
   * across a sky where the hash cells are only a few birds wide.
   */
  swifts() {
    const { n, kind, x, y, vx, vy, fax, fay, psp, panic, seed, frame } = this;
    const S = this.S, sp = SPECIES[SWIFT], t = this.t, stg = this.stagger, due = frame % stg;
    const list = this.swiftList || (this.swiftList = []);
    list.length = 0;
    for (let i = 0; i < n; i++) if (kind[i] === SWIFT) list.push(i);
    const R2 = this.kReach2[SWIFT], room = sp.space * S, room2 = room * room;
    for (const i of list) {
      if (i % stg !== due) continue;
      const xi = x[i], yi = y[i];
      let cnt = 0, svx = 0, svy = 0, sdx = 0, sdy = 0, sepx = 0, sepy = 0, pmax = 0;
      for (const j of list) {
        if (j === i) continue;
        const dx = x[j] - xi, dy = y[j] - yi, d2 = dx * dx + dy * dy;
        if (d2 >= R2) continue;
        cnt++; svx += vx[j]; svy += vy[j]; sdx += dx; sdy += dy;
        if (panic[j] > pmax) pmax = panic[j];
        if (d2 < room2) { const w = 1 / (d2 + 4); sepx -= dx * w; sepy -= dy * w; }
      }
      let fx = sepx * 1400 * S, fy = sepy * 1400 * S;
      if (cnt) {
        const al = sp.align * (1 + panic[i]);
        fx += (svx / cnt - vx[i]) * al + (sdx / cnt) * sp.cohere;
        fy += (svy / cnt - vy[i]) * al + (sdy / cnt) * sp.cohere;
      }
      const sdi = seed[i], w = sdi * 40 + t * sp.flutter * (0.6 + sdi * 0.5);
      fx += Math.cos(w * 1.7) * sp.wander * S; fy += Math.sin(w * 1.3) * sp.wander * S;
      fax[i] = fx; fay[i] = fy;
      psp[i] = pmax * 0.87 - 0.02;
    }
  }

  /**
   * The kites: a loose flock of their own (every kite sees every other, there
   * are few), and a shove for any small bird inside a kite's room, found
   * through the hash, so the murmuration parts round them.
   */
  kites(dt) {
    const { n, kind, x, y, vx, vy, fax, fay, psp, panic, seed, sorted, cellStart, cols, rows, sd, sk, flinch } = this;
    const S = this.S, sp = SPECIES[KITE], t = this.t;
    const list = this.kiteList || (this.kiteList = []);
    list.length = 0;
    for (let i = 0; i < n; i++) if (kind[i] === KITE) list.push(i);
    const R2 = this.kReach2[KITE], space = sp.space * S, sp2 = space * space;
    const room = KITE_ROOM * S, room2 = room * room, shove = 2600 * S;
    const inv = 1 / this.R, reachCells = Math.ceil(room * inv);
    for (const i of list) {
      const xi = x[i], yi = y[i];
      let cnt = 0, svx = 0, svy = 0, sdx = 0, sdy = 0, sepx = 0, sepy = 0;
      for (const j of list) {
        if (j === i) continue;
        const dx = x[j] - xi, dy = y[j] - yi, d2 = dx * dx + dy * dy;
        if (d2 >= R2) continue;
        cnt++; svx += vx[j]; svy += vy[j]; sdx += dx; sdy += dy;
        if (d2 < sp2) { const d = Math.sqrt(d2) + 1, f = 1 - d / space; sepx -= (dx / d) * f; sepy -= (dy / d) * f; }
      }
      let fx = sepx * 260 * S, fy = sepy * 260 * S;
      if (cnt) {
        fx += (svx / cnt - vx[i]) * sp.align + (sdx / cnt) * sp.cohere;
        fy += (svy / cnt - vy[i]) * sp.align + (sdy / cnt) * sp.cohere;
      }
      const sdi = seed[i], w = sdi * 40 + t * sp.flutter * (0.6 + sdi * 0.5);
      fx += Math.cos(w * 1.7) * sp.wander * S; fy += Math.sin(w * 1.3) * sp.wander * S;
      fax[i] = fx; fay[i] = fy; psp[i] = 0;
      // part the small birds
      let gx = (xi * inv + 1) | 0, gy = (yi * inv + 1) | 0;
      const x0 = Math.max(0, gx - reachCells), x1 = Math.min(cols - 1, gx + reachCells);
      const y0 = Math.max(0, gy - reachCells), y1 = Math.min(rows - 1, gy + reachCells);
      for (let cy = y0; cy <= y1; cy++) {
        for (let s = cellStart[cy * cols + x0], e = cellStart[cy * cols + x1 + 1]; s < e; s++) {
          const kj = sk[s];
          if (kj === KITE) continue;
          const dx = sd[s * 4] - xi, dy = sd[s * 4 + 1] - yi, d2 = dx * dx + dy * dy;
          if (d2 >= room2) continue;
          const j = sorted[s], d = Math.sqrt(d2) + 0.5, f = 1 - d / room, k = shove * f * dt / d;
          vx[j] += dx * k; vy[j] += dy * k;
          const fl = flinch[kj * KINDS + KITE] * f * 2;
          if (fl > panic[j]) panic[j] = Math.min(fl, flinch[kj * KINDS + KITE]);
        }
      }
    }
  }

  /**
   * Advance one frame. opts.roost: 0..1 strength of the pull that keeps the flock
   * together; opts.calm: players are busy, so the hawk hunts less often.
   */
  step(dt, { roost = 1, calm = false } = {}) {
    dt = Math.min(dt, 1 / 20);
    this.t += dt;
    this.frame++;
    // denser spacing for a bigger flock, so thousands more birds still read as flocks
    const dens = Math.min(1, Math.max(DENS_MIN, Math.sqrt(2000 / Math.max(1, this.alive))));
    if (Math.abs(dens - this.dens) > 0.01) { this.dens += (dens - this.dens) * 0.1; this.scale(); }
    this.stagger = this.n > 11000 ? 3 : this.n > 4500 ? 2 : 1;
    this.buildGrid();
    this.moveHawk(dt, calm);
    this.moveSwirls(dt);
    this.neighbours();
    this.swifts();
    this.kites(dt);

    const { n, x, y, vx, vy, fax, fay, psp, panic, owner, tint, seed, kind, dash, rand, S } = this;
    const { kObey, kTurn, kMin, kMax, roostX, roostY, roostR, roostK } = this;
    const t = this.t;
    const W = this.W, H = this.H, minWH = Math.min(W, H);
    const margin = 0.11 * minWH, edgeK = 1100 * S;

    // the starlings' roost: a slow Lissajous wander that the murmuration swings around
    const rx = this.roost.x = W * (0.5 + 0.22 * Math.sin(t * 0.071 + 1.3) + 0.07 * Math.sin(t * 0.19));
    const ry = this.roost.y = H * (0.47 + 0.15 * Math.sin(t * 0.113) + 0.05 * Math.cos(t * 0.23));
    const grow = Math.min(1.5, Math.max(1, Math.sqrt(this.kindCount[STARLING] / 2400)));
    roostX[STARLING] = rx; roostY[STARLING] = ry; roostR[STARLING] = 0.12 * minWH * grow; roostK[STARLING] = 0.42 * roost;
    // finches: a tight ball orbiting the starlings
    const fa = t * 0.17 + 2.4;
    roostX[FINCH] = Math.min(W * 0.84, Math.max(W * 0.16, rx + Math.cos(fa) * 0.42 * W));
    roostY[FINCH] = Math.min(H * 0.8, Math.max(H * 0.2, ry + Math.sin(fa) * 0.3 * H));
    roostR[FINCH] = Math.min(0.15, 0.07 * Math.max(1, Math.sqrt(this.kindCount[FINCH] / 1200))) * minWH;
    roostK[FINCH] = 0.85 * roost;
    // swifts: loose, racing from one hunting spot to the next
    roostX[SWIFT] = this.swiftSpot.x; roostY[SWIFT] = this.swiftSpot.y;
    roostR[SWIFT] = 0.13 * minWH; roostK[SWIFT] = 0.45 * roost;
    // kites: lazy wide circles over the whole sky
    roostX[KITE] = W * (0.5 + 0.26 * Math.cos(t * 0.045)); roostY[KITE] = H * (0.42 + 0.16 * Math.sin(t * 0.063));
    roostR[KITE] = 0.26 * minWH; roostK[KITE] = 0.14 * roost;
    const spS = this.split.s, spX = this.split.ox * spS, spY = this.split.oy * spS;

    const ed = this.eddy;
    const eOn = ed.dur > 0 ? Math.min(1, ed.age / 0.8, (ed.dur - ed.age) / 1.2) : 0;
    const ex = ed.x, ey = ed.y, ER = 190 * S, ER2 = ER * ER, eSpin = 520 * S * ed.spin * eOn, eIn = 160 * S * eOn;

    // the rival herder unsettles birds near it: they shimmer and speed up a little
    const rv = this.cOn[RIVAL], rvx = this.cx[RIVAL], rvy = this.cy[RIVAL], RN = 260 * S, RN2 = RN * RN;

    const hx = this.hawk.x, hy = this.hawk.y;
    const RH = 150 * S, RH2 = RH * RH, fear = 1600 * S;

    const RA = 230 * S, RA2 = RA * RA, ringR = 85 * S, pull = 620 * S, swirl = 420 * S, home = 100 * S;
    const dyeRate = 1.25 * dt;
    const active = this.activeSlots;
    active.length = 0;
    for (let s = 0; s < SLOTS; s++) if (this.cOn[s]) active.push(s);
    const nAct = active.length;
    const cx = this.cx, cy = this.cy, cOn = this.cOn, cPull = this.cPull, cDye = this.cDye, leaky = this.leaky;

    const pDecay = Math.exp(-2.4 * dt), dDecay = Math.exp(-2.2 * dt);
    const soar = 46 * S, dartP = 0.12 * dt;
    const sw = this.swerve, swOn = sw.on, swR2 = (150 * S) ** 2, swC = Math.cos(sw.a), swS = Math.sin(sw.a);

    // spontaneous startles: little ripples running through the flock
    this.startle -= dt;
    if (this.startle <= 0 && n > 0) {
      this.startle = 0.8 + rand() * 2.2;
      const j = (rand() * n) | 0;
      panic[j] = Math.max(panic[j], 0.7);
    }

    // forces, integration, fading and the tally in one pass; backwards so swap-removal is safe
    const { life, dying, counts, held, slotAlive, kindCount } = this;
    counts.fill(0); held.fill(0); kindCount.fill(0);
    let alive = 0;
    const xLo = -0.15 * W, xHi = 1.15 * W, yLo = -0.15 * H, yHi = 1.15 * H;
    for (let i = n - 1; i >= 0; i--) {
      const ki = kind[i];
      const xi = x[i], yi = y[i];
      let vxi = vx[i], vyi = vy[i];
      let fx = fax[i], fy = fay[i];
      let p = panic[i] * pDecay;
      if (psp[i] > p) p = psp[i];

      // hawk
      const hdx = xi - hx, hdy = yi - hy, hd2 = hdx * hdx + hdy * hdy;
      if (hd2 < RH2) {
        const hd = Math.sqrt(hd2) + 1, f = 1 - hd / RH;
        fx += (hdx / hd) * fear * f;
        fy += (hdy / hd) * fear * f;
        if (f > p) p = f;
      }
      if (rv && owner[i] !== RIVAL) {
        const dx = xi - rvx, dy = yi - rvy, d2 = dx * dx + dy * dy;
        if (d2 < RN2) { const f = 0.22 * (1 - Math.sqrt(d2) / RN); if (f > p) p = f; }
      }

      // eddy: a whirlpool that winds the birds near it into a spinning knot
      if (eOn > 0) {
        const dx = ex - xi, dy = ey - yi, d2 = dx * dx + dy * dy;
        if (d2 < ER2) {
          const d = Math.sqrt(d2) + 1e-3, f = 1 - d / ER, ux = dx / d, uy = dy / d;
          fx += (-uy * eSpin + ux * eIn) * f;
          fy += (ux * eSpin + uy * eIn) * f;
        }
      }

      // each species' roost (during a split, half the starlings aim for each side of it)
      let tx = roostX[ki], ty = roostY[ki];
      if (ki === STARLING && spS > 0) { const side = seed[i] < 0.5 ? 1 : -1; tx += spX * side; ty += spY * side; }
      const rdx = tx - xi, rdy = ty - yi, rd = Math.sqrt(rdx * rdx + rdy * rdy) + 1e-3, r0 = roostR[ki];
      if (rd > r0) { const k = roostK[ki] * (rd - r0) / rd; fx += rdx * k; fy += rdy * k; }

      // soft walls: turn away near the edges
      if (xi < margin) { const e = Math.min(3, (margin - xi) / margin); fx += edgeK * e * e; }
      else if (xi > W - margin) { const e = Math.min(3, (xi - W + margin) / margin); fx -= edgeK * e * e; }
      if (yi < margin) { const e = Math.min(3, (margin - yi) / margin); fy += edgeK * e * e; }
      else if (yi > H - margin) { const e = Math.min(3, (yi - H + margin) / margin); fy -= edgeK * e * e; }

      // players' fingers: pull birds into a swirling ring round the finger (not a
      // collapsed knot), and dye them
      if (nAct) {
        const ob = kObey[ki];
        for (let a = 0; a < nAct; a++) {
          const s = active[a];
          const dx = cx[s] - xi, dy = cy[s] - yi, d2 = dx * dx + dy * dy;
          if (d2 >= RA2) continue;
          const d = Math.sqrt(d2) + 1e-3, f = 1 - d / RA, ux = dx / d, uy = dy / d;
          const cp = cPull[s] * ob;
          const spin = ((s & 1) ? swirl : -swirl) * cp;
          const radial = (d > ringR ? pull * (0.35 + f) : -pull * 0.8 * (1 - d / ringR)) * cp;
          fx += ux * radial - uy * spin * f;
          fy += uy * radial + ux * spin * f;
          const k = dyeRate * (0.3 + f) * cDye[s];
          if (k <= 0) continue;
          const o = owner[i];
          if (o === s) tint[i] = Math.min(1, tint[i] + k);
          else if (o < 0) { owner[i] = s; tint[i] = k; }
          else {
            const left = tint[i] - k * 1.5;
            if (left <= 0) { owner[i] = s; tint[i] = Math.min(1, -left); } else tint[i] = left;
          }
        }
      }
      // your own birds home in on your finger from anywhere
      const o = owner[i];
      if (o >= 0 && cOn[o] && tint[i] > 0.5) {
        const dx = cx[o] - xi, dy = cy[o] - yi, d2 = dx * dx + dy * dy;
        if (d2 >= RA2) {
          const d = Math.sqrt(d2), hk = home * tint[i] * cPull[o] * kObey[ki];
          fx += (dx / d) * hk; fy += (dy / d) * hk;
          // a leaky owner's strays slowly forget it (keeps the rival from hoarding forever)
          if (o === leaky && d2 > RA2 * 2.5) {
            tint[i] -= 0.06 * dt;
            if (tint[i] <= 0) { owner[i] = -1; tint[i] = 0; }
          }
        }
      }

      let maxS = kMax[ki] * (1 + 0.8 * p);
      if (ki === KITE) {
        // soaring: each kite leans into its own slow circles, now and then
        const sp = Math.sqrt(vxi * vxi + vyi * vyi) + 1e-3, sd = seed[i];
        const lean = soar * (sd < 0.5 ? 1 : -1) * (0.35 + 0.65 * Math.max(0, Math.sin(t * 0.11 + sd * 31)));
        fx -= (vyi / sp) * lean; fy += (vxi / sp) * lean;
      } else if (ki === SWIFT) {
        // darting: a sudden swerve and burst of speed, then a glide; usually the
        // whole pack at once, now and then one alone
        let ds = dash[i] * dDecay;
        let c = 0, s = 0;
        if (swOn && (xi - sw.x) ** 2 + (yi - sw.y) ** 2 < swR2) { c = swC; s = swS; }
        else if (rand() < dartP) { const a = (rand() - 0.5) * 2.4; c = Math.cos(a); s = Math.sin(a); }
        if (c || s) {
          const k = (kMax[ki] * 2.1) / (Math.sqrt(vxi * vxi + vyi * vyi) + 1e-3);
          const nx = (vxi * c - vyi * s) * k, ny = (vxi * s + vyi * c) * k;
          vxi = nx; vyi = ny; ds = 1;
        }
        dash[i] = ds;
        maxS *= 1 + 1.3 * ds;
      }
      // slow turners (kites) can only steer so hard
      const cap = kTurn[ki];
      if (cap < 1e9) {
        const fm = Math.sqrt(fx * fx + fy * fy), lim = cap * S * (1 + p);
        if (fm > lim) { const k = lim / fm; fx *= k; fy *= k; }
      }

      vxi += fx * dt; vyi += fy * dt;
      const sp = Math.sqrt(vxi * vxi + vyi * vyi), minS = kMin[ki];
      if (sp > maxS) { const k = maxS / sp; vxi *= k; vyi *= k; }
      else if (sp < minS) {
        if (sp < 1e-3) { const a = rand() * TAU; vxi = Math.cos(a) * minS; vyi = Math.sin(a) * minS; }
        else { const k = minS / sp; vxi *= k; vyi *= k; }
      }
      vx[i] = vxi; vy[i] = vyi;
      let nx = xi + vxi * dt, ny = yi + vyi * dt;
      if (nx < xLo) nx = xLo; else if (nx > xHi) nx = xHi;
      if (ny < yLo) ny = yLo; else if (ny > yHi) ny = yHi;
      x[i] = nx; y[i] = ny;
      panic[i] = p;

      if (dying[i]) {
        life[i] -= dt * this.fadeRate;
        if (life[i] <= 0) { this.removeAt(i); continue; }
      } else {
        if (life[i] < 1) life[i] = Math.min(1, life[i] + dt * 2);
        alive++;
        kindCount[ki]++;
      }

      const ow = owner[i];
      if (ow >= 0) {
        if (!slotAlive[ow]) {          // its player left: the colour washes out
          tint[i] -= 0.12 * dt;
          if (tint[i] <= 0) { owner[i] = -1; tint[i] = 0; continue; }
        }
        held[ow]++;
        if (tint[i] > 0.5) counts[ow]++;
      }
    }
    this.alive = alive;
  }

  removeAt(i) {
    const l = --this.n;
    if (i === l) return;
    this.x[i] = this.x[l]; this.y[i] = this.y[l];
    this.vx[i] = this.vx[l]; this.vy[i] = this.vy[l];
    this.fax[i] = this.fax[l]; this.fay[i] = this.fay[l]; this.psp[i] = this.psp[l];
    this.tint[i] = this.tint[l]; this.panic[i] = this.panic[l];
    this.life[i] = this.life[l]; this.seed[i] = this.seed[l]; this.dash[i] = this.dash[l];
    this.kind[i] = this.kind[l];
    this.owner[i] = this.owner[l]; this.dying[i] = this.dying[l];
  }
}
