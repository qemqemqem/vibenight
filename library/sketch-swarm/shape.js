// Shape analysis for Sketch Swarm: read a doodle's strokes and guess what kind of body it has.
//
// Pure functions, no DOM, so `node` can test them (see archetypes.test.mjs). Heuristics only:
// no vision model. Strokes are flat [x, y, x, y, …] arrays (y down) already centred and scaled
// so the drawing's longer side is 1 (what swarm.js's normalise() gives).
//
// analyse(strokes) → { arch, features, parts, headSide }
//   arch:     'walker' | 'swimmer' | 'slitherer' | 'floater' | 'flyer' | 'amphibian'
//   features: { legs, tentacles, tail, fins, wings, eyes, head, foot, elong, aspect, radial, openMain }
//   parts[i]: what stroke i is: { role, px, py, side, span }, role one of
//             body | leg | tentacle | tail | fin | wing | eye | head | foot | other,
//             (px, py) the joint it swings about, side ±1 (wings, legs: which way it swings),
//             span its length from the joint (for waves along tentacles)
//   headSide: +1 head on the right, -1 on the left, 0 unknown (it faces wherever it goes)

export const ARCH = {
  walker:    { icon: '🐾', label: 'walker',    says: 'legs, so it walks the sea bed' },
  swimmer:   { icon: '🐟', label: 'swimmer',   says: 'a tail or fins, so it swims' },
  slitherer: { icon: '🐍', label: 'slitherer', says: 'long and thin, so it slithers' },
  floater:   { icon: '🪼', label: 'floater',   says: 'round or dangly, so it drifts and pulses' },
  flyer:     { icon: '🪽', label: 'flyer',     says: 'wings, so it flies above the water' },
  amphibian: { icon: '🐸', label: 'amphibian', says: 'legs and fins: it walks and swims' },
};

function info(s) {
  let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity, len = 0, sx = 0, sy = 0;
  const n = s.length / 2;
  for (let i = 0; i < n; i++) {
    const x = s[2 * i], y = s[2 * i + 1];
    if (x < minX) minX = x; if (x > maxX) maxX = x;
    if (y < minY) minY = y; if (y > maxY) maxY = y;
    sx += x; sy += y;
    if (i) len += Math.hypot(x - s[2 * i - 2], y - s[2 * i - 1]);
  }
  const w = maxX - minX, h = maxY - minY;
  const ax = s[0], ay = s[1], bx = s[2 * n - 2], by = s[2 * n - 1];
  const chord = Math.hypot(bx - ax, by - ay);
  return {
    minX, minY, maxX, maxY, w, h, ext: Math.max(w, h), cx: sx / n, cy: sy / n, len, n,
    ax, ay, bx, by, chord,
    closed: n >= 4 && chord < Math.max(0.05, 0.2 * len),
    wiggle: chord > 1e-3 ? len / chord : 99,
  };
}

// Length-weighted principal axis of all the ink: angle of the long axis and how elongated it is.
export function axisOf(strokes) {
  let sw = 0, mx = 0, my = 0;
  const seg = [];
  for (const s of strokes) {
    for (let i = 2; i + 1 < s.length; i += 2) {
      const l = Math.hypot(s[i] - s[i - 2], s[i + 1] - s[i - 1]);
      if (l <= 0) continue;
      const x = (s[i] + s[i - 2]) / 2, y = (s[i + 1] + s[i - 1]) / 2;
      seg.push(x, y, l);
      sw += l; mx += x * l; my += y * l;
    }
  }
  if (!sw) return { angle: 0, elong: 1 };
  mx /= sw; my /= sw;
  let cxx = 0, cyy = 0, cxy = 0;
  for (let i = 0; i < seg.length; i += 3) {
    const dx = seg[i] - mx, dy = seg[i + 1] - my, l = seg[i + 2];
    cxx += dx * dx * l; cyy += dy * dy * l; cxy += dx * dy * l;
  }
  cxx /= sw; cyy /= sw; cxy /= sw;
  const tr = (cxx + cyy) / 2, d = Math.sqrt(((cxx - cyy) / 2) ** 2 + cxy ** 2);
  return { angle: 0.5 * Math.atan2(2 * cxy, cxx - cyy), elong: Math.sqrt((tr + d) / Math.max(1e-6, tr - d)) };
}

export function rotateStrokes(strokes, a) {
  const c = Math.cos(a), s = Math.sin(a);
  return strokes.map(st => {
    const o = new Float32Array(st.length);
    for (let i = 0; i < st.length; i += 2) { o[i] = st[i] * c - st[i + 1] * s; o[i + 1] = st[i] * s + st[i + 1] * c; }
    return o;
  });
}

// distance from (x, y) to the nearest point of stroke s
function nearest(s, x, y) {
  let best = Infinity;
  for (let i = 0; i < s.length; i += 2) best = Math.min(best, Math.hypot(s[i] - x, s[i + 1] - y));
  return best;
}
// the point of s nearest (x, y)
function nearestPt(s, x, y) {
  let best = Infinity, bx = s[0], by = s[1];
  for (let i = 0; i < s.length; i += 2) {
    const d = Math.hypot(s[i] - x, s[i + 1] - y);
    if (d < best) { best = d; bx = s[i]; by = s[i + 1]; }
  }
  return [bx, by];
}

export function analyse(strokes) {
  const I = strokes.map(info);
  const n = I.length;
  let allMinY = Infinity, allMaxY = -Infinity, allMinX = Infinity, allMaxX = -Infinity;
  for (const s of I) { allMinX = Math.min(allMinX, s.minX); allMaxX = Math.max(allMaxX, s.maxX); allMinY = Math.min(allMinY, s.minY); allMaxY = Math.max(allMaxY, s.maxY); }
  const aspect = (allMaxX - allMinX) / Math.max(0.02, allMaxY - allMinY);

  // the body: the stroke covering the most area (dots don't count)
  let body = 0, bestA = -1;
  I.forEach((s, i) => { const a = s.ext < 0.07 ? -1 + s.len * 0.01 : s.w * s.h * (s.closed ? 2 : 1) + 0.02 * s.len; if (a > bestA) { bestA = a; body = i; } });
  const B = I[body];
  const bodyS = strokes[body];
  const roles = new Array(n).fill('other');
  roles[body] = 'body';
  const inside = (s, m = 0.02) => s.cx > B.minX - m && s.cx < B.maxX + m && s.cy > B.minY - m && s.cy < B.maxY + m;
  const isDot = s => s.ext < 0.07;
  // a small loop with a dot inside it is a head (eyes in a face)
  // does an end of stroke i touch another (non-dot) stroke's end?
  const joined = (i, x, y) => I.some((o, j) => j !== i && o.ext >= 0.07 &&
    (Math.hypot(o.ax - x, o.ay - y) < 0.05 || Math.hypot(o.bx - x, o.by - y) < 0.05));
  const hasEyeIn = (i) => I.some((o, j) => j !== i && j !== body && o.ext < 0.1 && o.cx > I[i].minX && o.cx < I[i].maxX && o.cy > I[i].minY && o.cy < I[i].maxY);

  for (let i = 0; i < n; i++) {
    if (i === body) continue;
    const s = I[i];
    if (isDot(s)) { roles[i] = 'eye'; continue; }
    if (s.closed && s.ext < 0.32 && hasEyeIn(i) && !inside(s, -0.02)) { roles[i] = 'head'; continue; }
    // hanging down from the lower half of the body: a leg (straight-ish) or a tentacle (wavy)
    const topY = s.closed ? s.minY : Math.min(s.ay, s.by);
    const topX = s.closed ? s.cx : (s.ay < s.by ? s.ax : s.bx);
    const drop = s.maxY - topY;
    if (!s.closed && s.maxY > B.maxY + 0.04 && topY >= B.minY + 0.35 * B.h && drop >= 0.07 &&
        drop >= 0.6 * Math.abs(s.bx - s.ax) && topX > B.minX - 0.15 && topX < B.maxX + 0.15) {
      // …unless its lower end joins another stroke: then it's the side of a skirt or a ghost
      const [lx, ly] = s.ay > s.by ? [s.ax, s.ay] : [s.bx, s.by];
      if (!joined(i, lx, ly)) { roles[i] = s.wiggle > 1.1 ? 'tentacle' : 'leg'; continue; }
    }
    // a flat stroke along the very bottom: a foot (snail, slug)
    if (!s.closed && s.w >= 0.5 && s.h < 0.12 && s.cy >= allMaxY - 0.12 && s.cy > B.cy && !(joined(i, s.ax, s.ay) && joined(i, s.bx, s.by))) { roles[i] = 'foot'; continue; }
    // off one end of the body, about level with it: a tail (or a head, if it has eyes in it)
    // (attached to it, and level with its middle, so arms and eye stalks don't count)
    const level = s.cy > B.minY + 0.2 * B.h && s.cy < B.maxY - 0.2 * B.h;
    const attached = Math.min(nearest(bodyS, s.ax, s.ay), nearest(bodyS, s.bx, s.by)) < 0.1;
    if (level && attached && s.h >= 0.1 && (s.cx > B.maxX - 0.03 || s.cx < B.minX + 0.03)) {
      roles[i] = hasEyeIn(i) ? 'head' : 'tail';
      continue;
    }
    // a bump on the top or bottom edge with both ends on the body: a fin
    if (s.ext <= 0.32 && (s.cy < B.minY + 0.06 || s.cy > B.maxY - 0.06)) {
      const ea = nearest(bodyS, s.ax, s.ay), eb = nearest(bodyS, s.bx, s.by);
      if (ea < 0.07 && eb < 0.07) { roles[i] = 'fin'; continue; }
    }
    // wide and above the middle, reaching up or out past the body: a wing
    if (s.cy < B.cy && s.w >= 0.22 && (s.minY < B.minY - 0.12 || s.minX < B.minX - 0.08 || s.maxX > B.maxX + 0.08)) { roles[i] = 'wing'; continue; }
    // small marks on the body: eyes, a mouth (the face)
    if (s.ext < 0.18 && inside(s)) { roles[i] = 'eye'; continue; }
  }

  const count = r => roles.filter(x => x === r).length;
  const ax = axisOf(strokes);
  // radial: ink all the way round the middle, at a similar distance, in a roundish drawing
  let rx = 0, ry = 0, rn = 0;
  for (const s of strokes) for (let i = 0; i < s.length; i += 2) { rx += s[i]; ry += s[i + 1]; rn++; }
  rx /= rn; ry /= rn;
  const bins = new Uint8Array(12);
  let rs = 0, rs2 = 0;
  for (const s of strokes) for (let i = 0; i < s.length; i += 2) {
    const dx = s[i] - rx, dy = s[i + 1] - ry, r = Math.hypot(dx, dy);
    if (r < 0.08) continue;
    bins[Math.floor(((Math.atan2(dy, dx) + Math.PI) / (2 * Math.PI)) * 12) % 12] = 1;
    rs += r; rs2 += r * r;
  }
  const coverage = bins.reduce((a, b) => a + b, 0) / 12;
  const mean = rs / Math.max(1, rn), cv = mean ? Math.sqrt(Math.max(0, rs2 / Math.max(1, rn) - mean * mean)) / mean : 1;
  const radial = coverage * Math.max(0, 1 - Math.abs(Math.log(Math.max(0.05, aspect))) * 1.6) * (cv < 0.5 ? 1 : 0.6);

  const tailI = roles.indexOf('tail');
  const features = {
    legs: count('leg'), tentacles: count('tentacle'), tail: tailI >= 0, fins: count('fin'), wings: count('wing'),
    eyes: count('eye'), head: roles.includes('head'), foot: roles.includes('foot'),
    elong: +ax.elong.toFixed(2), aspect: +aspect.toFixed(2), radial: +radial.toFixed(2),
    openMain: !B.closed && B.w >= 0.6,
  };

  // which end is the head: where the eyes and face are, else away from the tail
  let fx = 0, fn = 0;
  roles.forEach((r, i) => { if (r === 'eye' || r === 'head') { fx += I[i].cx; fn++; } });
  let headSide = 0;
  if (fn && Math.abs(fx / fn - B.cx) > 0.12 * Math.max(0.2, B.w)) headSide = Math.sign(fx / fn - B.cx);
  else if (tailI >= 0) headSide = -Math.sign(I[tailI].cx - B.cx) || 0;

  // joints for the body kinematics
  const legs = [];
  const parts = roles.map((role, i) => {
    const s = I[i], st = strokes[i];
    let px = s.cx, py = s.cy, side = 1, span = Math.max(0.05, s.ext);
    if (role === 'leg' || role === 'tentacle') {
      if (s.ay < s.by) { px = s.ax; py = s.ay; } else { px = s.bx; py = s.by; }
      span = Math.max(0.05, s.maxY - py);
      legs.push(i);
    } else if (role === 'tail' || role === 'wing' || role === 'fin' || role === 'head') {
      [px, py] = nearestPt(st, B.cx, B.cy);
      side = Math.sign(s.cx - B.cx) || 1;
    }
    return { role, px, py, side, span };
  });
  // legs alternate: sorted left to right, every other one swings the other way
  legs.sort((a, b) => parts[a].px - parts[b].px).forEach((i, k) => { parts[i].side = k % 2 ? -1 : 1; });

  return { arch: classify(features), features, parts, headSide };
}

export function classify(f) {
  if (f.wings >= 2 || (f.wings >= 1 && f.legs < 2)) return 'flyer';
  if (f.legs >= 2 && (f.tail || f.fins >= 1)) return 'amphibian';
  if (f.legs >= 2 || f.foot) return 'walker';
  if (f.tentacles >= 2) return 'floater';
  if ((f.elong >= 3 || (f.elong >= 2.1 && f.openMain)) && !f.tail && !f.fins) return 'slitherer';
  if (f.tail || f.fins) return 'swimmer';
  if (f.radial >= 0.55) return 'floater';
  return f.aspect >= 1.15 ? 'swimmer' : 'floater';
}

// Two creatures' features, added up (for merging).
export function mixFeatures(a, b) {
  return {
    legs: a.legs + b.legs, tentacles: a.tentacles + b.tentacles, tail: a.tail || b.tail, fins: a.fins + b.fins,
    wings: a.wings + b.wings, eyes: a.eyes + b.eyes, head: a.head || b.head, foot: a.foot || b.foot,
    elong: Math.max(a.elong, b.elong), aspect: (a.aspect + b.aspect) / 2, radial: Math.min(a.radial, b.radial),
    openMain: a.openMain && b.openMain,
  };
}
