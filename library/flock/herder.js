// The Rival: an AI herder that competes with the room for the flock.
//
// It drives a cursor of its own (colour slot RIVAL) through the same pull-and-dye
// code as a player's finger, so it steals birds exactly the way players do. It
// alternates between hunting (heading for the densest knot of player-coloured
// birds, or of wild birds when nobody is herding) and dragging (wandering off,
// away from the players, with its birds streaming behind). Players win birds back
// by out-dyeing it, by flicking a burst near it, or by crowding it: fingers close
// to it weaken its pull and, held there, fluster it into dropping its birds.
// Decisions use vn.random() (passed in), so they repeat with the play's seed.
import { RIVAL } from './sim.js';

export const RIVAL_NAME = 'Rival';
// Its birds shimmer between two colours, so they read apart from any one player's colour.
export const RIVAL_A = [1.0, 0.72, 0.16];   // amber
export const RIVAL_B = [0.98, 0.22, 0.62];   // magenta

const BX = 8, BY = 5;                        // scan bins across the screen

export class Herder {
  constructor(flock, random) {
    this.flock = flock;
    this.random = random;
    this.x = 0; this.y = 0; this.vx = 0; this.vy = 0;
    this.mode = 'hunt';
    this.timer = 7;
    this.tx = 0; this.ty = 0;
    this.victim = -1;            // the player slot whose birds it is going after (-1: wild birds)
    this.scan = 0;
    this.pressure = 0;           // builds while players crowd it; at 1 it drops its birds
    this.crowd = 0;
    this.count = 0;
    this.stunAt = -99;
    this.t = 0;
    this.bins = new Float32Array(BX * BY * 3);   // count, sum x, sum y
    this.wild = new Float32Array(BX * BY * 3);
    this.placed = false;
    flock.slotAlive[RIVAL] = 1;
    flock.leaky = RIVAL;
  }

  place(W, H) {
    // start at the upper right, on screen, so it is visible from the first frame
    this.x = W * 0.82; this.y = H * 0.24;
    this.tx = this.x; this.ty = this.y;
    this.placed = true;
  }

  /** Pick the densest knot of player birds (or of wild birds) to go after. */
  retarget() {
    const f = this.flock, { n, x, y, owner, tint, W, H } = f;
    const bins = this.bins, wild = this.wild;
    bins.fill(0); wild.fill(0);
    const sx = BX / W, sy = BY / H;
    for (let i = 0; i < n; i++) {
      let bx = (x[i] * sx) | 0, by = (y[i] * sy) | 0;
      if (bx < 0 || by < 0 || bx >= BX || by >= BY) continue;
      const b = (by * BX + bx) * 3, o = owner[i];
      const arr = o >= 0 && o !== RIVAL && tint[i] > 0.5 ? bins : o < 0 ? wild : null;
      if (!arr) continue;
      arr[b]++; arr[b + 1] += x[i]; arr[b + 2] += y[i];
    }
    const diag = Math.hypot(W, H);
    const best = arr => {
      let bi = -1, bs = 0;
      for (let b = 0; b < BX * BY; b++) {
        const c = arr[b * 3];
        if (!c) continue;
        const d = Math.hypot(arr[b * 3 + 1] / c - this.x, arr[b * 3 + 2] / c - this.y);
        const s = c / (1 + 1.5 * d / diag);         // dense, and not too far away
        if (s > bs) { bs = s; bi = b; }
      }
      return bi;
    };
    let bi = best(bins), arr = bins;
    if (bi < 0 || bins[bi * 3] < 12) { bi = best(wild); arr = wild; }
    if (bi < 0) { this.victim = -1; return; }
    const c = arr[bi * 3];
    this.tx = arr[bi * 3 + 1] / c; this.ty = arr[bi * 3 + 2] / c;
    if (arr === wild) { this.victim = -1; return; }
    // whose birds are these?
    const tally = new Map();
    const bx0 = bi % BX, by0 = (bi / BX) | 0;
    for (let i = 0; i < n; i++) {
      const o = owner[i];
      if (o < 0 || o === RIVAL || tint[i] <= 0.5) continue;
      if (((x[i] * sx) | 0) !== bx0 || ((y[i] * sy) | 0) !== by0) continue;
      tally.set(o, (tally.get(o) || 0) + 1);
    }
    let top = -1, tc = 0;
    for (const [o, k] of tally) if (k > tc) { tc = k; top = o; }
    this.victim = top;
  }

  /** Somewhere to drag its birds to: far from the players' fingers and from where it took them. */
  dragTarget(cursors) {
    const f = this.flock, W = f.W, H = f.H;
    let bx = W / 2, by = H / 2, bs = -1;
    for (let k = 0; k < 6; k++) {
      const px = W * (0.12 + 0.76 * this.random()), py = H * (0.15 + 0.62 * this.random());
      let s = Math.hypot(px - this.x, py - this.y) * 0.5;
      for (const c of cursors) if (c.down) s = Math.min(s, Math.hypot(px - c.x, py - c.y));
      if (s > bs) { bs = s; bx = px; by = py; }
    }
    this.tx = bx; this.ty = by;
  }

  /** A player's burst at (x0, y0): close enough and it's scared off and drops its birds. */
  scare(x0, y0) {
    const S = this.flock.S;
    const d = Math.hypot(this.x - x0, this.y - y0);
    if (d > 320 * S || this.mode === 'stunned') return 0;
    const k = (520 * S) / (d + 40 * S);
    this.vx += (this.x - x0) * k; this.vy += (this.y - y0) * k;
    return this.stun();
  }

  stun() {
    this.mode = 'stunned';
    this.timer = 2.6;
    this.pressure = 0;
    this.stunAt = this.t;
    return this.flock.release(this.x, this.y, 260 * this.flock.S, RIVAL);
  }

  /**
   * One frame. cursors: [{ x, y, down }] for the players. Returns the number of
   * birds it dropped if the players crowded it into a rout this frame (else 0).
   */
  update(dt, cursors) {
    const f = this.flock, S = f.S, W = f.W, H = f.H;
    if (!this.placed) this.place(W, H);
    this.t += dt;
    this.count = f.counts[RIVAL];
    let dropped = 0;

    // crowding: fingers near it slow it, push it, weaken it, and build pressure
    const RC = 210 * S;
    let crowd = 0, pushX = 0, pushY = 0;
    for (const c of cursors) {
      if (!c.down) continue;
      const dx = this.x - c.x, dy = this.y - c.y, d = Math.hypot(dx, dy);
      if (d >= RC) continue;
      crowd++;
      const g = (1 - d / RC) * 260 * S / (d + 1);
      pushX += dx * g; pushY += dy * g;
    }
    this.crowd = crowd;
    if (this.mode !== 'stunned') {
      if (crowd) this.pressure += dt * crowd * 0.4;           // 1 finger: 2.5 s · 2 fingers: 1.25 s
      else this.pressure = Math.max(0, this.pressure - dt * 0.35);
      if (this.pressure >= 1) dropped = this.stun();
    }

    const cap = Math.max(60, f.alive * 0.18);
    this.timer -= dt;
    this.scan -= dt;
    let speed;
    if (this.mode === 'stunned') {
      speed = 0;
      if (this.timer <= 0) { this.mode = 'hunt'; this.timer = 5 + this.random() * 4; this.scan = 0; }
    } else if (this.mode === 'hunt') {
      if (this.scan <= 0) { this.scan = 0.5; this.retarget(); }
      speed = 165 * S;
      if (this.timer <= 0 || this.count >= cap) {
        this.mode = 'drag'; this.timer = 5 + this.random() * 3; this.dragTarget(cursors);
      }
    } else {   // drag
      speed = 100 * S;
      if (this.timer <= 0 || Math.hypot(this.tx - this.x, this.ty - this.y) < 40 * S) {
        this.mode = 'hunt'; this.timer = 6 + this.random() * 4; this.scan = 0;
      }
    }

    // steer: ease toward the target, slowing as it arrives, with a gentle weave
    if (speed > 0) {
      const dx = this.tx - this.x, dy = this.ty - this.y, d = Math.hypot(dx, dy) + 1e-3;
      const sp = speed * Math.min(1, d / (120 * S)) / (1 + crowd * 0.8);
      const weave = Math.sin(this.t * 1.3) * 0.35;
      const ux = dx / d, uy = dy / d;
      const wx = (ux - uy * weave) * sp, wy = (uy + ux * weave) * sp;
      const k = Math.min(1, dt * 2.2);
      this.vx += (wx - this.vx) * k; this.vy += (wy - this.vy) * k;
    } else {
      const k = Math.exp(-dt * 2.5);
      this.vx *= k; this.vy *= k;
    }
    this.vx += pushX * dt; this.vy += pushY * dt;
    this.x += this.vx * dt; this.y += this.vy * dt;
    this.x = Math.min(W * 0.95, Math.max(W * 0.05, this.x));
    this.y = Math.min(H * 0.93, Math.max(H * 0.07, this.y));

    // its cursor: weaker than a player's, weaker still when crowded, and it stops
    // dyeing new birds once it holds its share
    const on = this.mode !== 'stunned';
    f.setCursor(RIVAL, this.x, this.y, on);
    f.cPull[RIVAL] = 0.8 / (1 + 0.9 * crowd);
    f.cDye[RIVAL] = this.count >= cap ? 0 : 0.55 / (1 + crowd);
    return dropped;
  }
}
