// Built-in doodle creatures, drawn in code, so the pond is alive with nobody playing.
// Each doodle is { name, kind, strokes, colors? } (kind = personality; the body plan comes from the shape), with strokes as flat [x, y, x, y, …] arrays
// in a 0..1 box: the same shape a phone sends. colors[i] inks stroke i (null = the doodle's colour).

const TAU = Math.PI * 2;

export function makeDoodles(rand) {
  // a hand-drawn wobble, different for every stroke
  const wobbly = pts => {
    const ph = rand() * TAU, amp = 0.004 + rand() * 0.004;
    const out = [];
    for (let i = 0; i < pts.length; i += 2) {
      out.push(pts[i] + amp * Math.sin(i * 0.21 + ph) + (rand() - 0.5) * 0.003,
               pts[i + 1] + amp * Math.cos(i * 0.17 + ph * 1.3) + (rand() - 0.5) * 0.003);
    }
    return out;
  };
  const ellipse = (cx, cy, rx, ry, a0 = 0, a1 = TAU, n = 36) => {
    const pts = [];
    for (let i = 0; i <= n; i++) {
      const a = a0 + (a1 - a0) * (i / n);
      pts.push(cx + Math.cos(a) * rx, cy + Math.sin(a) * ry);
    }
    return wobbly(pts);
  };
  const dot = (x, y, r = 0.022) => ellipse(x, y, r, r, 0, TAU, 10);
  // polyline through the given points, resampled so the wobble shows
  const line = (...xy) => {
    const pts = [];
    for (let i = 0; i + 3 < xy.length; i += 2) {
      const n = Math.max(2, Math.round(Math.hypot(xy[i + 2] - xy[i], xy[i + 3] - xy[i + 1]) / 0.03));
      for (let j = 0; j < n; j++) pts.push(xy[i] + (xy[i + 2] - xy[i]) * j / n, xy[i + 1] + (xy[i + 3] - xy[i + 1]) * j / n);
    }
    pts.push(xy[xy.length - 2], xy[xy.length - 1]);
    return wobbly(pts);
  };
  const wavy = (x0, y0, x1, y1, amp, waves, n = 30) => {
    const pts = [];
    const len = Math.hypot(x1 - x0, y1 - y0) || 1;
    const nx = -(y1 - y0) / len, ny = (x1 - x0) / len;
    for (let i = 0; i <= n; i++) {
      const f = i / n, s = Math.sin(f * waves * TAU) * amp;
      pts.push(x0 + (x1 - x0) * f + nx * s, y0 + (y1 - y0) * f + ny * s);
    }
    return wobbly(pts);
  };
  const star = (cx, cy, R, r, points = 5) => {
    const pts = [];
    for (let i = 0; i <= points * 2; i++) {
      const a = -Math.PI / 2 + (i / (points * 2)) * TAU, d = i % 2 ? r : R;
      pts.push(cx + Math.cos(a) * d, cy + Math.sin(a) * d);
    }
    return line(...pts);
  };
  const spiral = (cx, cy, R, turns, n = 60) => {
    const pts = [];
    for (let i = 0; i <= n; i++) {
      const f = i / n, a = f * turns * TAU;
      pts.push(cx + Math.cos(a) * R * f, cy + Math.sin(a) * R * f);
    }
    return wobbly(pts);
  };

  return [
    { name: 'Bloop', kind: 'swimmer', colors: [null, '#ffb347', '#ffffff', null, '#ffb347', null], strokes: [
      ellipse(0.42, 0.5, 0.3, 0.18),
      line(0.71, 0.5, 0.93, 0.33, 0.87, 0.5, 0.93, 0.67, 0.71, 0.5),
      dot(0.25, 0.45),
      ellipse(0.2, 0.55, 0.05, 0.03, 0.15 * Math.PI, 0.85 * Math.PI, 8),
      line(0.38, 0.33, 0.47, 0.2, 0.56, 0.34),
      ellipse(0.34, 0.5, 0.04, 0.1, -0.4 * Math.PI, 0.4 * Math.PI, 10),
    ] },
    { name: 'Jellybean', kind: 'drifter', colors: [null, '#ffffff', null, '#d77dff', null, '#d77dff', '#ffffff', '#ffffff'], strokes: [
      ellipse(0.5, 0.42, 0.3, 0.25, Math.PI, TAU),
      wavy(0.2, 0.42, 0.8, 0.42, 0.02, 4),
      wavy(0.29, 0.45, 0.27, 0.9, 0.03, 2),
      wavy(0.43, 0.45, 0.43, 0.95, 0.03, 2.5),
      wavy(0.57, 0.45, 0.58, 0.93, 0.03, 2),
      wavy(0.71, 0.45, 0.74, 0.88, 0.03, 2.5),
      dot(0.42, 0.32), dot(0.58, 0.32),
    ] },
    { name: 'Noodle', kind: 'swimmer', colors: [null, null, '#ffffff', '#ffe14d'], strokes: [
      wavy(0.06, 0.55, 0.78, 0.52, 0.09, 1.5, 40),
      ellipse(0.85, 0.5, 0.075, 0.075, 0, TAU, 16),
      dot(0.87, 0.47, 0.015),
      line(0.86, 0.43, 0.9, 0.33, 0.95, 0.31),
    ] },
    { name: 'Twinkle', kind: 'darter', colors: [null, '#ffffff', '#ffffff', '#ff4d6d'], strokes: [
      star(0.5, 0.52, 0.44, 0.19),
      dot(0.44, 0.48, 0.018), dot(0.56, 0.48, 0.018),
      ellipse(0.5, 0.56, 0.05, 0.035, 0.1 * Math.PI, 0.9 * Math.PI, 8),
    ] },
    { name: 'Pinchy', kind: 'hopper', strokes: [
      ellipse(0.5, 0.58, 0.25, 0.14),
      line(0.3, 0.64, 0.17, 0.74, 0.13, 0.84),
      line(0.34, 0.69, 0.25, 0.8, 0.23, 0.9),
      line(0.7, 0.64, 0.83, 0.74, 0.87, 0.84),
      line(0.66, 0.69, 0.75, 0.8, 0.77, 0.9),
      line(0.32, 0.5, 0.2, 0.4),
      line(0.68, 0.5, 0.8, 0.4),
      ellipse(0.16, 0.33, 0.075, 0.07, 0.35 * Math.PI, 2.1 * Math.PI, 18),
      ellipse(0.84, 0.33, 0.075, 0.07, 1.4 * Math.PI, 3.15 * Math.PI, 18),
      line(0.44, 0.45, 0.42, 0.32), dot(0.42, 0.3),
      line(0.56, 0.45, 0.58, 0.32), dot(0.58, 0.3),
    ] },
    { name: 'Boo', kind: 'drifter', strokes: [
      line(0.25, 0.82, 0.25, 0.45),
      ellipse(0.5, 0.45, 0.25, 0.3, Math.PI, TAU),
      line(0.75, 0.45, 0.75, 0.82),
      wavy(0.75, 0.82, 0.25, 0.82, 0.035, 3),
      ellipse(0.42, 0.44, 0.03, 0.05, 0, TAU, 10),
      ellipse(0.58, 0.44, 0.03, 0.05, 0, TAU, 10),
      ellipse(0.5, 0.6, 0.04, 0.03, 0, TAU, 10),
    ] },
    { name: 'Shelly', kind: 'hopper', strokes: [
      spiral(0.58, 0.5, 0.25, 2.4),
      line(0.08, 0.7, 0.14, 0.77, 0.88, 0.77, 0.8, 0.7),
      line(0.1, 0.71, 0.04, 0.55), dot(0.04, 0.53, 0.015),
      line(0.13, 0.72, 0.17, 0.56), dot(0.17, 0.54, 0.015),
    ] },
    { name: 'Flutter', kind: 'swimmer', colors: [null, '#ffe14d', '#ffe14d', '#ffffff', '#ffb347'], strokes: [
      ellipse(0.5, 0.62, 0.17, 0.09),
      line(0.43, 0.56, 0.3, 0.3, 0.06, 0.36, 0.3, 0.45, 0.38, 0.55),
      line(0.57, 0.56, 0.7, 0.3, 0.94, 0.36, 0.7, 0.45, 0.62, 0.55),
      dot(0.6, 0.6, 0.015),
      line(0.67, 0.6, 0.75, 0.63, 0.67, 0.66),
    ] },
    { name: 'Newt', kind: 'hopper', colors: [null, '#5dff8a', null, null, '#ffffff'], strokes: [
      ellipse(0.48, 0.5, 0.24, 0.1),
      line(0.25, 0.5, 0.06, 0.38, 0.09, 0.5, 0.06, 0.62, 0.25, 0.52),
      line(0.4, 0.59, 0.36, 0.72, 0.31, 0.76),
      line(0.6, 0.59, 0.64, 0.72, 0.69, 0.76),
      dot(0.64, 0.46, 0.016),
    ] },
  ];
}
