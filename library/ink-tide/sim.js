// The tide world: a grid of rock and water, one ink drop per cell at most, and a
// distance field per team that leads every drop to its team's cursor the short
// way round the rocks.
//
// Each tick every drop looks for the neighbour cell closest to its cursor and
// flows there, or slightly to either side, and keeps going, up to a few cells a
// tick while the way is clear. That direction is the drop's heading, and a drop
// only ever bites along it: ahead or 45° to either side. A drop that runs into
// an enemy drop bites it and stops for the tick; a drop bitten down to nothing
// turns into the biter's colour and joins the biter's flow. So a tide sent at its
// cursor carves through enemy ink in its way.
//
// Where the bite lands matters. Face to face it does normal damage. A drop
// bitten from the side of its heading takes half as much again, from behind four
// times as much, and for a moment it neither heals nor takes help from friends.
// It can't bite back either, since it is facing the other way. So a small tide
// that catches a big one from behind or the side, or one that sits still with
// every drop facing inward, can swallow it.
//
// Two tides that meet head-on grind each other down, and there the deeper one
// wins: a drop blocked by a friend tops that friend up and pushes it on, and a
// drop with a long line of friends pushing behind it bites harder. A wider tide
// also wraps round the narrower one's sides.

export const W = 400;
export const H = 212;
export const N = W * H;
export const MAX_TEAMS = 12;
export const INF = 0x3fffffff;

// Neighbours clockwise from east: E, SE, S, SW, W, NW, N, NE.
export const OFF = new Int32Array([1, W + 1, W, W - 1, -1, -W - 1, -W, -W + 1]);
// Candidate turns tried after the best direction: ahead, ±45°, ±90°.
const TURN = [0, 1, -1, 2, -2];

export const RULES = {
  maxHp: 200,
  bite: 11,        // damage per bite face to face (doubled while surging)
  side: 1.5,       // ×bite for a drop bitten from the side of its heading
  rear: 4,         // ×bite for a drop bitten from behind
  exposed: 8,      // ticks a drop bitten from the side or behind gets no regen or feed
  feed: 2,         // a drop blocked by a friend tops it up by this
  moves: 6,        // cells a drop may flow per tick, if the way is clear
  push: 0.06,      // each friend lined up behind a drop adds this × its bite...
  pushMax: 10,     // ...counting at most this many deep
  regen: 1,        // every drop heals this much per tick
  convertHp: 160,  // a freshly converted drop starts with this
};

export class World {
  constructor(wall, seed) {
    this.wall = wall;                         // Uint8Array(N), 1 = rock (the border is always rock)
    let open = 0;
    for (let c = 0; c < N; c++) if (!wall[c]) open++;
    this.open = open;
    this.cellP = new Int32Array(N).fill(-1);  // cell → drop index
    this.pos = new Int32Array(open);          // drop → cell
    this.team = new Uint8Array(open);
    this.hp = new Int16Array(open);
    this.flash = new Int32Array(open).fill(-1000);   // tick of the drop's last conversion
    this.head = new Uint8Array(open);                 // the direction (0–7) the drop last moved or tried to
    this.hitAt = new Int32Array(open).fill(-1000);   // tick it was last bitten from the side or behind
    this.press = new Uint8Array(open);                // how many friends are lined up pushing behind the drop (last tick)
    this.pressNext = new Uint8Array(open);            // ...being counted this tick
    this.order = new Int32Array(open);
    this.count = 0;
    this.teamCount = new Int32Array(MAX_TEAMS);
    this.gained = new Int32Array(MAX_TEAMS);   // conversions won since last read
    this.lost = new Int32Array(MAX_TEAMS);
    this.bite = new Int16Array(MAX_TEAMS).fill(RULES.bite);
    this.fields = Array.from({ length: MAX_TEAMS }, () => new Int32Array(N).fill(INF));
    this.sumX = new Float64Array(MAX_TEAMS);
    this.sumY = new Float64Array(MAX_TEAMS);
    this.buckets = Array.from({ length: 4 }, () => new Int32Array(N));
    this.queue = new Int32Array(N);
    this.tick = 0;
    this.moves = 0;                           // drops that moved last tick (drives the slosh sound)
    this.seed = (seed | 0) || 0x2545f491;
    this.nearestOpen = this.computeNearestOpen();
  }

  // For each cell, the nearest open cell (itself if open): where a cursor over rock leads.
  computeNearestOpen() {
    const near = new Int32Array(N).fill(-1);
    const q = this.queue;
    let head = 0, tail = 0;
    for (let c = 0; c < N; c++) if (!this.wall[c]) { near[c] = c; q[tail++] = c; }
    while (head < tail) {
      const c = q[head++];
      const x = c % W;
      for (let k = 0; k < 8; k += 2) {
        const nb = c + OFF[k];
        if (nb < 0 || nb >= N) continue;
        const nx = nb % W;
        if (Math.abs(nx - x) > 1) continue;
        if (near[nb] < 0) { near[nb] = near[c]; q[tail++] = nb; }
      }
    }
    return near;
  }

  cellAt(x, y) {
    const cx = Math.max(0, Math.min(W - 1, Math.floor(x)));
    const cy = Math.max(0, Math.min(H - 1, Math.floor(y)));
    return this.nearestOpen[cy * W + cx];
  }

  /** Distance field for team t from cell src: Dial's algorithm, 8-connected, cost 2 straight / 3 diagonal. */
  computeField(t, src) {
    const D = this.fields[t];
    const wall = this.wall;
    const B = this.buckets;
    const L = [0, 0, 0, 0];
    D.fill(INF);
    D[src] = 0;
    B[0][0] = src; L[0] = 1;
    let pending = 1, cur = 0;
    const o0 = OFF[0], o1 = OFF[1], o2 = OFF[2], o3 = OFF[3], o4 = OFF[4], o5 = OFF[5], o6 = OFF[6], o7 = OFF[7];
    while (pending > 0) {
      const bi = cur & 3;
      const b = B[bi];
      const b2 = B[(cur + 2) & 3], b3 = B[(cur + 3) & 3];
      const i2 = (cur + 2) & 3, i3 = (cur + 3) & 3;
      const d2 = cur + 2, d3 = cur + 3;
      for (let k = 0; k < L[bi]; k++) {
        const c = b[k];
        pending--;
        if (D[c] !== cur) continue;
        let nb;
        nb = c + o0; if (!wall[nb] && d2 < D[nb]) { D[nb] = d2; b2[L[i2]++] = nb; pending++; }
        nb = c + o2; if (!wall[nb] && d2 < D[nb]) { D[nb] = d2; b2[L[i2]++] = nb; pending++; }
        nb = c + o4; if (!wall[nb] && d2 < D[nb]) { D[nb] = d2; b2[L[i2]++] = nb; pending++; }
        nb = c + o6; if (!wall[nb] && d2 < D[nb]) { D[nb] = d2; b2[L[i2]++] = nb; pending++; }
        nb = c + o1; if (!wall[nb] && d3 < D[nb]) { D[nb] = d3; b3[L[i3]++] = nb; pending++; }
        nb = c + o3; if (!wall[nb] && d3 < D[nb]) { D[nb] = d3; b3[L[i3]++] = nb; pending++; }
        nb = c + o5; if (!wall[nb] && d3 < D[nb]) { D[nb] = d3; b3[L[i3]++] = nb; pending++; }
        nb = c + o7; if (!wall[nb] && d3 < D[nb]) { D[nb] = d3; b3[L[i3]++] = nb; pending++; }
      }
      L[bi] = 0;
      cur++;
    }
  }

  /** Pour k new drops of team t into empty cells around `center`, nearest first. */
  spawn(t, center, k) {
    let placed = 0;
    this.pourAround(center, k, cell => {
      const i = this.count++;
      this.pos[i] = cell;
      this.cellP[cell] = i;
      this.team[i] = t;
      this.hp[i] = RULES.maxHp;
      this.order[i] = i;
      placed++;
    });
    this.teamCount[t] += placed;
    return placed;
  }

  /** Move existing drops (indexes) into team t, poured around `center`. */
  relocate(indexes, t, center) {
    for (const i of indexes) {
      this.cellP[this.pos[i]] = -1;
      this.teamCount[this.team[i]]--;
    }
    let n = 0;
    this.pourAround(center, indexes.length, cell => {
      const i = indexes[n++];
      this.pos[i] = cell;
      this.cellP[cell] = i;
      this.team[i] = t;
      this.hp[i] = RULES.maxHp;
      this.flash[i] = this.tick;
      this.hitAt[i] = -1000;
    });
    this.teamCount[t] += n;
  }

  // BFS outward from center through open cells, handing each empty one to fn until k are used.
  pourAround(center, k, fn) {
    if (k <= 0) return;
    const seen = new Uint8Array(N);
    const q = this.queue;
    let head = 0, tail = 0, used = 0;
    q[tail++] = center; seen[center] = 1;
    while (head < tail && used < k) {
      const c = q[head++];
      if (this.cellP[c] < 0) { fn(c); used++; }
      for (let d = 0; d < 8; d += 2) {
        const nb = c + OFF[d];
        if (!seen[nb] && !this.wall[nb]) { seen[nb] = 1; q[tail++] = nb; }
      }
    }
  }

  /** k random drop indexes of team t. */
  pick(t, k) {
    const all = [];
    for (let i = 0; i < this.count; i++) if (this.team[i] === t) all.push(i);
    let s = this.seed;
    for (let i = 0; i < Math.min(k, all.length); i++) {
      s ^= s << 13; s ^= s >>> 17; s ^= s << 5;
      const j = i + ((s >>> 0) % (all.length - i));
      const tmp = all[i]; all[i] = all[j]; all[j] = tmp;
    }
    this.seed = s;
    return all.slice(0, Math.min(k, all.length));
  }

  /** The open cell farthest from every drop and from the given extra cells (BFS). */
  freestCell(extra = [], rand = Math.random) {
    const dist = new Int32Array(N).fill(-1);
    const q = this.queue;
    let head = 0, tail = 0;
    for (let i = 0; i < this.count; i++) { const c = this.pos[i]; if (dist[c] < 0) { dist[c] = 0; q[tail++] = c; } }
    for (const c of extra) if (dist[c] < 0) { dist[c] = 0; q[tail++] = c; }
    if (!tail) return -1;
    let best = q[0], bestD = -1;
    while (head < tail) {
      const c = q[head++];
      const d = dist[c];
      // ties: keep a random one, so a symmetric arena doesn't always pick the same corner
      if (d > bestD || (d === bestD && rand() < 0.02)) { bestD = d; best = c; }
      for (let k = 0; k < 8; k += 2) {
        const nb = c + OFF[k];
        if (dist[nb] < 0 && !this.wall[nb]) { dist[nb] = d + 1; q[tail++] = nb; }
      }
    }
    return best;
  }

  centroids() {
    this.sumX.fill(0); this.sumY.fill(0);
    for (let i = 0; i < this.count; i++) {
      const c = this.pos[i], t = this.team[i];
      this.sumX[t] += c % W;
      this.sumY[t] += (c / W) | 0;
    }
  }

  step() {
    const { pos, team, hp, head, hitAt, cellP, fields, bite, order, flash, teamCount, gained, lost } = this;
    const n = this.count;
    const maxHp = RULES.maxHp, regen = RULES.regen, feed = RULES.feed, convertHp = RULES.convertHp;
    const sideX = RULES.side, rearX = RULES.rear, exposed = RULES.exposed;
    const moveCap = RULES.moves, push = RULES.push, pushMax = RULES.pushMax;
    const press = this.press, pressNext = this.pressNext;
    pressNext.fill(0, 0, n);
    const tick = ++this.tick;
    let s = this.seed;
    // a fresh random order each tick, so no direction or team gets to move first
    for (let i = n - 1; i > 0; i--) {
      s ^= s << 13; s ^= s >>> 17; s ^= s << 5;
      const j = (s >>> 0) % (i + 1);
      const tmp = order[i]; order[i] = order[j]; order[j] = tmp;
    }
    let moves = 0;
    for (let k = 0; k < n; k++) {
      const i = order[k];
      let c = pos[i];
      const t = team[i];
      if (tick - hitAt[i] > exposed) {        // a drop bitten from an open side doesn't heal for a moment
        const h = hp[i] + regen;
        hp[i] = h > maxHp ? maxHp : h;
      }
      const D = fields[t];
      // flow up to moveCap cells toward the cursor; stop at the first bite or when boxed in
      for (let m = 0; m < moveCap; m++) {
        const d0 = D[c];
        if (d0 === 0) break;
        s ^= s << 13; s ^= s >>> 17; s ^= s << 5;
        const r0 = s & 7;
        let best = -1, bd = d0;
        for (let q = 0; q < 8; q++) {
          const dir = (r0 + q) & 7;
          const dn = D[c + OFF[dir]];
          if (dn < bd) { bd = dn; best = dir; }
        }
        if (best < 0) break;
        head[i] = best;                       // facing where it wants to go, even when it's stuck
        const sign = (s & 8) ? 1 : -1;
        let moved = false, done = false;
        for (let r = 0; r < 5; r++) {
          const dir = (best + sign * TURN[r] + 8) & 7;
          const nb = c + OFF[dir];
          const dn = D[nb];
          if (dn >= INF) continue;            // rock
          if (r > 0 && dn > d0) continue;     // never flow away from the cursor
          const o = cellP[nb];
          if (o < 0) {
            cellP[c] = -1; cellP[nb] = i; pos[i] = nb; c = nb;
            head[i] = dir;
            moves++;
            moved = true;
            break;
          }
          const ot = team[o];
          if (ot !== t) {
            if (r > 2) continue;              // bite only ahead or at ±45°
            head[i] = dir;
            // how the bitten drop faces the biter: 4 = face to face, 2/6 = side on, 0/1/7 = turned away
            const rel = (head[o] - dir) & 7;
            // friends lined up behind the biter drive it in harder
            let dmg = bite[t] * (1 + push * press[i]);
            if (rel < 2 || rel === 7) { dmg *= rearX; hitAt[o] = tick; }
            else if (rel === 2 || rel === 6) { dmg *= sideX; hitAt[o] = tick; }
            const oh = hp[o] - dmg;
            if (oh <= 0) {
              team[o] = t; hp[o] = convertHp; flash[o] = tick;
              head[o] = dir; hitAt[o] = -1000;   // it joins the biter's flow, and its push
              press[o] = pressNext[o] = press[i];
              teamCount[ot]--; teamCount[t]++;
              gained[t]++; lost[ot]++;
            } else hp[o] = oh | 0;
            done = true;
            break;
          }
          if (r === 0) {
            // blocked by a friend straight ahead: top it up (unless it's exposed) and push it on
            if (tick - hitAt[o] > exposed) { const fh = hp[o] + feed; hp[o] = fh > maxHp ? maxHp : fh; }
            const p = press[i] + 1;
            if (p > pressNext[o]) pressNext[o] = p > pushMax ? pushMax : p;
          }
        }
        if (done || !moved) break;
      }
    }
    this.press = pressNext;
    this.pressNext = press;
    this.seed = s;
    this.moves = moves;
  }

  /**
   * Pack the drops into an RGBA texture: R = team + 1, G = health, A = 255, and B = a conversion
   * flash, or else a faint per-drop shade, so you can see drops moving inside the liquid.
   */
  fillTexture(u32) {
    u32.fill(0);
    const { pos, team, hp, flash, tick } = this;
    const hpScale = 255 / RULES.maxHp;
    for (let i = 0; i < this.count; i++) {
      const age = tick - flash[i];
      const f = age < 10 ? 255 - age * 25 : (Math.imul(i, 0x9e3779b1) >>> 27) * 1.3 | 0;
      u32[pos[i]] = (team[i] + 1) | (((hp[i] * hpScale) | 0) << 8) | (f << 16) | (255 << 24);
    }
  }
}
