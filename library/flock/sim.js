// Flock simulation: boids in screen space (CSS px) in typed arrays, with a
// counting-sort spatial hash rebuilt every frame. The flock owns its wandering
// roost point, the invisible hawk, and the drifting eddies / roost splits that
// keep it lively; players' cursors (and the rival herder, see herder.js) and
// bursts come in from main.js through setCursor() / burst() / rise().

export const CAP = 6400;     // hard ceiling on birds (adaptive target stays below this)
export const SLOTS = 64;     // colour owners (players), reused once their birds fade
export const RIVAL = SLOTS - 1;   // the AI herder's colour slot: never handed to a player
const MAXN = 40;             // neighbours considered per bird (bounds the work in dense knots)
const TAU = Math.PI * 2;

export class Flock {
  constructor(rand) {
    this.rand = rand;
    this.n = 0;
    const f = () => new Float32Array(CAP);
    this.x = f(); this.y = f(); this.vx = f(); this.vy = f();
    this.ax = f(); this.ay = f();
    this.tint = f();          // how much of its owner's colour a bird carries, 0..1
    this.panic = f();         // 0..1: speeds birds up and lights them; spreads neighbour to neighbour
    this.panicNext = f();
    this.life = f();          // fade in / out, 0..1
    this.seed = f();          // per-bird constant in 0..1 (colour jitter, wobble phase)
    this.owner = new Int16Array(CAP).fill(-1);
    this.dying = new Uint8Array(CAP);
    this.sorted = new Int32Array(CAP);
    this.cellOf = new Int32Array(CAP);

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

    this.W = 0; this.H = 0; this.S = 1;
    this.t = 0;
    this.frame = 0;
    this.alive = 0;           // birds not fading out
    this.roost = { x: 0, y: 0 };
    this.hawk = { x: -300, y: -300, vx: 120, vy: 40, mode: 'cruise', timer: 7, target: 0 };
    this.startle = 2;
    // eddies: short-lived whirlpools that spin a knot out of the flock
    this.eddy = { x: 0, y: 0, vx: 0, vy: 0, age: 0, dur: 0, spin: 1, wait: 5 };
    // roost splits: the murmuration parts into two sub-flocks for a while, then rejoins
    this.split = { s: 0, ox: 0, oy: 0, age: 0, dur: 0, wait: 12 };
  }

  resize(W, H) {
    if (this.W) {
      const sx = W / this.W, sy = H / this.H;
      for (let i = 0; i < this.n; i++) { this.x[i] *= sx; this.y[i] *= sy; }
      this.hawk.x *= sx; this.hawk.y *= sy;
    }
    this.W = W; this.H = H;
    const S = this.S = Math.sqrt((W * H) / (1920 * 1080));
    this.R = 44 * S;                 // perception radius = grid cell size
    this.RS = 15 * S;                // separation radius
    this.maxSpeed = 250 * S;
    this.minSpeed = 125 * S;
    this.cols = Math.ceil(W / this.R) + 3;    // one padding cell each side, plus a spare
    this.rows = Math.ceil(H / this.R) + 3;
    this.cellStart = new Int32Array(this.cols * this.rows + 1);
    this.cellFill = new Int32Array(this.cols * this.rows);
  }

  add(x, y, vx, vy, owner = -1, tint = 0, panic = 0) {
    if (this.n >= CAP) return -1;
    const i = this.n++;
    this.x[i] = x; this.y[i] = y; this.vx[i] = vx; this.vy[i] = vy;
    this.owner[i] = owner; this.tint[i] = owner >= 0 ? tint : 0;
    this.panic[i] = panic; this.panicNext[i] = panic;
    this.life[i] = 0; this.dying[i] = 0; this.seed[i] = this.rand();
    return i;
  }

  /** Scatter `count` birds in a loose swirling ring: a good-looking first frame. */
  seedRing(count) {
    const { W, H, rand } = this;
    for (let k = 0; k < count; k++) {
      const a = rand() * TAU;
      const r = 0.18 + rand() * 0.16;
      const x = W * 0.5 + Math.cos(a) * r * H * 1.2;
      const y = H * 0.5 + Math.sin(a) * r * H * 0.75;
      const sp = this.maxSpeed * (0.6 + rand() * 0.3);
      const i = this.add(x, y, -Math.sin(a) * sp, Math.cos(a) * sp);
      if (i >= 0) this.life[i] = 1;
    }
  }

  /** Add a bird next to a random living one, so a growing flock stays natural. */
  cloneNear() {
    const { rand } = this;
    if (this.n === 0) {
      const sp = this.maxSpeed * 0.7, a = rand() * TAU;
      return this.add(rand() * this.W, rand() * this.H, Math.cos(a) * sp, Math.sin(a) * sp);
    }
    const j = (rand() * this.n) | 0;
    const jit = this.R * 0.6;
    const c = Math.cos((rand() - 0.5) * 0.6), s = Math.sin((rand() - 0.5) * 0.6);
    return this.add(this.x[j] + (rand() - 0.5) * jit, this.y[j] + (rand() - 0.5) * jit,
      this.vx[j] * c - this.vy[j] * s, this.vx[j] * s + this.vy[j] * c);
  }

  /** Fade out up to `k` birds, preferring uncoloured ones. */
  thin(k) {
    const { rand } = this;
    for (let m = 0; m < k && this.alive > 0; m++) {
      let pick = -1;
      for (let tries = 0; tries < 6; tries++) {
        const i = (rand() * this.n) | 0;
        if (this.dying[i]) continue;
        pick = i;
        if (this.owner[i] < 0) break;
      }
      if (pick < 0) return;
      this.dying[pick] = 1;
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

  /** Eddies and roost splits: timers and placement (seeded, so repeatable). */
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

  /** Birds rising from the bottom edge (reactions); main.js trickles these out as a plume. */
  rise(xc, count, slot) {
    const { rand, S, H } = this;
    for (let k = 0; k < count; k++) {
      const a = -Math.PI / 2 + (rand() - 0.5) * 1.2;
      const sp = this.maxSpeed * (1.0 + rand() * 0.8);
      this.add(xc + (rand() - 0.5) * 340 * S, H + 6 + rand() * 30 * S,
        Math.cos(a) * sp, Math.sin(a) * sp, slot, 1, 0.6 + 0.4 * rand());
    }
  }

  buildGrid() {
    const { n, x, y, cellOf, cellStart, cellFill, sorted, cols, rows } = this;
    const inv = 1 / this.R;
    cellStart.fill(0);
    for (let i = 0; i < n; i++) {
      let gx = (x[i] * inv + 1) | 0, gy = (y[i] * inv + 1) | 0;
      if (gx < 0) gx = 0; else if (gx >= cols) gx = cols - 1;
      if (gy < 0) gy = 0; else if (gy >= rows) gy = rows - 1;
      const c = gy * cols + gx;
      cellOf[i] = c;
      cellStart[c + 1]++;
    }
    const cells = cols * rows;
    for (let c = 1; c <= cells; c++) cellStart[c] += cellStart[c - 1];
    cellFill.set(cellStart.subarray(0, cells));
    for (let i = 0; i < n; i++) sorted[cellFill[cellOf[i]]++] = i;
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
   * Advance one frame. opts.roost: 0..1 strength of the pull that keeps the flock
   * together; opts.calm: players are busy, so the hawk hunts less often.
   */
  step(dt, { roost = 1, calm = false } = {}) {
    dt = Math.min(dt, 1 / 20);
    this.t += dt;
    this.frame++;
    this.buildGrid();
    this.moveHawk(dt, calm);
    this.moveSwirls(dt);

    const { n, x, y, vx, vy, ax, ay, panic, panicNext, owner, tint, seed, sorted, cellStart, cols, rows, rand, S } = this;
    const R = this.R, R2 = R * R, RS2 = this.RS * this.RS, inv = 1 / R;
    const t = this.t;

    // weights (accelerations in px/s²)
    const wA = 3.0, wC = 9.0, wS = 5200 * S * S, wander = 45 * S;
    const W = this.W, H = this.H, minWH = Math.min(W, H);
    const margin = 0.11 * minWH, edgeK = 1100 * S;

    // the roost: a slow Lissajous wander that the whole murmuration swings around
    const rx = this.roost.x = W * (0.5 + 0.22 * Math.sin(t * 0.071 + 1.3) + 0.07 * Math.sin(t * 0.19));
    const ry = this.roost.y = H * (0.47 + 0.15 * Math.sin(t * 0.113) + 0.05 * Math.cos(t * 0.23));
    const r0 = 0.12 * minWH, roostK = 0.42 * roost;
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
    const cx = this.cx, cy = this.cy, cOn = this.cOn, cPull = this.cPull, cDye = this.cDye, leaky = this.leaky;

    const pDecay = Math.exp(-2.4 * dt);
    const rot = this.frame;

    // spontaneous startles: little ripples running through the flock
    this.startle -= dt;
    if (this.startle <= 0 && n > 0) {
      this.startle = 0.8 + rand() * 2.2;
      const j = (rand() * n) | 0;
      panic[j] = Math.max(panic[j], 0.7);
    }

    for (let i = 0; i < n; i++) {
      const xi = x[i], yi = y[i], vxi = vx[i], vyi = vy[i];
      let cnt = 0, svx = 0, svy = 0, sdx = 0, sdy = 0, sepx = 0, sepy = 0, pmax = 0;
      let gx = (xi * inv + 1) | 0, gy = (yi * inv + 1) | 0;
      if (gx < 1) gx = 1; else if (gx > cols - 2) gx = cols - 2;
      if (gy < 1) gy = 1; else if (gy > rows - 2) gy = rows - 2;
      // visit the 3×3 block starting at a rotating cell, so the neighbour cap has no directional bias
      const start = (i + rot) % 9;
      for (let m = 0; m < 9 && cnt < MAXN; m++) {
        const q = (start + m) % 9;
        const c = (gy + ((q / 3) | 0) - 1) * cols + gx + (q % 3) - 1;
        for (let k = cellStart[c], e = cellStart[c + 1]; k < e; k++) {
          const j = sorted[k];
          if (j === i) continue;
          const dx = x[j] - xi, dy = y[j] - yi, d2 = dx * dx + dy * dy;
          if (d2 >= R2) continue;
          cnt++;
          svx += vx[j]; svy += vy[j]; sdx += dx; sdy += dy;
          if (panic[j] > pmax) pmax = panic[j];
          if (d2 < RS2) { const w = 1 / (d2 + 1); sepx -= dx * w; sepy -= dy * w; }
          if (cnt >= MAXN) break;
        }
      }

      let fx = 0, fy = 0;
      // panic: decays, and jumps from the most startled neighbour (a travelling wave)
      let p = panic[i] * pDecay;
      const spread = pmax * 0.87 - 0.02;
      if (spread > p) p = spread;

      if (cnt) {
        const ic = 1 / cnt, a = wA * (1 + p);
        fx += (svx * ic - vxi) * a + sdx * ic * wC + sepx * wS;
        fy += (svy * ic - vyi) * a + sdy * ic * wC + sepy * wS;
      }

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
      panicNext[i] = p;

      // eddy: a whirlpool that winds the birds near it into a spinning knot
      if (eOn > 0) {
        const dx = ex - xi, dy = ey - yi, d2 = dx * dx + dy * dy;
        if (d2 < ER2) {
          const d = Math.sqrt(d2) + 1e-3, f = 1 - d / ER, ux = dx / d, uy = dy / d;
          fx += (-uy * eSpin + ux * eIn) * f;
          fy += (ux * eSpin + uy * eIn) * f;
        }
      }

      // roost (during a split, half the birds aim for each side of it)
      const side = seed[i] < 0.5 ? 1 : -1;
      const rdx = rx + spX * side - xi, rdy = ry + spY * side - yi, rd = Math.sqrt(rdx * rdx + rdy * rdy) + 1e-3;
      if (rd > r0) { const k = roostK * (rd - r0) / rd; fx += rdx * k; fy += rdy * k; }

      // soft walls: turn away near the edges
      if (xi < margin) { const e = Math.min(3, (margin - xi) / margin); fx += edgeK * e * e; }
      else if (xi > W - margin) { const e = Math.min(3, (xi - W + margin) / margin); fx -= edgeK * e * e; }
      if (yi < margin) { const e = Math.min(3, (margin - yi) / margin); fy += edgeK * e * e; }
      else if (yi > H - margin) { const e = Math.min(3, (yi - H + margin) / margin); fy -= edgeK * e * e; }

      // players' fingers: pull birds into a swirling ring round the finger (not a
      // collapsed knot), and dye them
      for (let a = 0; a < active.length; a++) {
        const s = active[a];
        const dx = cx[s] - xi, dy = cy[s] - yi, d2 = dx * dx + dy * dy;
        if (d2 >= RA2) continue;
        const d = Math.sqrt(d2) + 1e-3, f = 1 - d / RA, ux = dx / d, uy = dy / d;
        const cp = cPull[s];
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
      // your own birds home in on your finger from anywhere
      const o = owner[i];
      if (o >= 0 && cOn[o] && tint[i] > 0.5) {
        const dx = cx[o] - xi, dy = cy[o] - yi, d2 = dx * dx + dy * dy;
        if (d2 >= RA2) {
          const d = Math.sqrt(d2), hk = home * tint[i] * cPull[o];
          fx += (dx / d) * hk; fy += (dy / d) * hk;
          // a leaky owner's strays slowly forget it (keeps the rival from hoarding forever)
          if (o === leaky && d2 > RA2 * 2.5) {
            tint[i] -= 0.06 * dt;
            if (tint[i] <= 0) { owner[i] = -1; tint[i] = 0; }
          }
        }
      }

      // a gentle per-bird wobble keeps it alive
      const w = seed[i] * 40 + t * (0.6 + seed[i] * 0.5);
      fx += Math.cos(w * 1.7) * wander;
      fy += Math.sin(w * 1.3) * wander;

      ax[i] = fx; ay[i] = fy;
    }

    // integrate, clamp speed, fade, count; backwards so swap-removal is safe
    const { life, dying, counts, held, slotAlive } = this;
    counts.fill(0); held.fill(0);
    let alive = 0;
    const minS = this.minSpeed, maxS0 = this.maxSpeed;
    const xLo = -0.15 * W, xHi = 1.15 * W, yLo = -0.15 * H, yHi = 1.15 * H;
    for (let i = n - 1; i >= 0; i--) {
      const p = panic[i] = panicNext[i];
      let vxi = vx[i] + ax[i] * dt, vyi = vy[i] + ay[i] * dt;
      const sp = Math.sqrt(vxi * vxi + vyi * vyi);
      const maxS = maxS0 * (1 + 0.8 * p);
      if (sp > maxS) { const k = maxS / sp; vxi *= k; vyi *= k; }
      else if (sp < minS) {
        if (sp < 1e-3) { const a = rand() * TAU; vxi = Math.cos(a) * minS; vyi = Math.sin(a) * minS; }
        else { const k = minS / sp; vxi *= k; vyi *= k; }
      }
      vx[i] = vxi; vy[i] = vyi;
      let xi = x[i] + vxi * dt, yi = y[i] + vyi * dt;
      if (xi < xLo) xi = xLo; else if (xi > xHi) xi = xHi;
      if (yi < yLo) yi = yLo; else if (yi > yHi) yi = yHi;
      x[i] = xi; y[i] = yi;

      if (dying[i]) {
        life[i] -= dt * 1.4;
        if (life[i] <= 0) { this.removeAt(i); continue; }
      } else {
        if (life[i] < 1) life[i] = Math.min(1, life[i] + dt * 2);
        alive++;
      }

      const o = owner[i];
      if (o >= 0) {
        if (!slotAlive[o]) {          // its player left: the colour washes out
          tint[i] -= 0.12 * dt;
          if (tint[i] <= 0) { owner[i] = -1; tint[i] = 0; continue; }
        }
        held[o]++;
        if (tint[i] > 0.5) counts[o]++;
      }
    }
    this.alive = alive;
  }

  removeAt(i) {
    const l = --this.n;
    if (i === l) return;
    this.x[i] = this.x[l]; this.y[i] = this.y[l];
    this.vx[i] = this.vx[l]; this.vy[i] = this.vy[l];
    this.tint[i] = this.tint[l]; this.panic[i] = this.panic[l];
    this.life[i] = this.life[l]; this.seed[i] = this.seed[l];
    this.owner[i] = this.owner[l]; this.dying[i] = this.dying[l];
  }
}
