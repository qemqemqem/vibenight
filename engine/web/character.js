// The little character that stands for a player on their phone. Drawn from one number,
// their `look` on the scoreboard, so it's the same all night. Rubber-hose arms and legs,
// so it can act: see the pose drawCharacter takes.
import { INK, boil, clamp, dot, ink, mix, oval, put, rnd, sketch, slab, stamp, star } from './ink.js';

const COLORS = [
  '#ff5d5d', '#4dabff', '#ffd23f', '#4ce08a', '#c77dff', '#ff9f43',
  '#00d2d3', '#ff6bcb', '#a3e635', '#f8fafc', '#fb7185', '#38bdf8',
];
const colorOf = look => (look === null ? '#a6a6bd' : COLORS[look % COLORS.length]);

// Bodies are drawn in a 100 × 110 box. top: where a hat sits, and how wide the head is there
const BODIES = [
  { d: 'M50 8C78 8 92 30 92 60C92 90 78 104 50 104C22 104 8 90 8 60C8 30 22 8 50 8Z', top: [9, 1], shine: 'M20 44Q24 26 38 20' },                                     // round
  { d: 'M14 8L34 23Q50 17 66 23L86 8Q93 34 92 62Q91 104 50 104Q9 104 8 62Q7 34 14 8Z', top: [20, 0.9], shine: 'M18 48Q16 34 19 22' },                                    // ears
  { d: 'M26 12H74Q92 12 92 30V86Q92 104 74 104H26Q8 104 8 86V30Q8 12 26 12Z', top: [12, 1.1], shine: 'M18 44V32Q18 23 28 22' },                                          // block
  { d: 'M50 6C76 6 88 26 88 54V103L75 93L62.5 104L50 94L37.5 104L25 93L12 103V54C12 26 24 6 50 6Z', top: [7, 1], shine: 'M22 46Q23 27 36 19' },                         // ghost
  { d: 'M50 6C60 6 66 14 72 30C82 56 97 70 92 88C88 102 70 104 50 104C30 104 12 102 8 88C3 70 18 56 28 30C34 14 40 6 50 6Z', top: [8, 0.72], shine: 'M35 36Q38 20 46 16' }, // pear
  { d: 'M50 4C72 4 81 24 84 56C87 90 84 104 50 104C16 104 13 90 16 56C19 24 28 4 50 4Z', top: [5, 0.9], shine: 'M26 44Q28 24 40 16' },                                  // tall
];
const FLOOR = 124;   // the body box's y at the soles of the feet: 0 in the pose's own space

const EYES = [
  { at: [[35, 50, 10.5], [65, 50, 10.5]], pupil: 5.5 },
  { at: [[37, 50, 0], [63, 50, 0]] },            // no whites
  { at: [[50, 48, 16.5]], pupil: 8 },
  { at: [[33, 50, 8], [66, 48, 12.5]], pupil: 6 },
];
const MOUTHS = {
  smile: ctx => ink(ctx, sketch('M36 73Q50 87 64 73', 0.8), null, 5),
  joy: ctx => {
    const open = sketch('M32 70Q50 74 68 70Q67 92 50 92Q33 92 32 70Z', 0.8);
    ink(ctx, open, '#5a1030', 4);
    ctx.save(); ctx.clip(open); ink(ctx, sketch(oval(13, 9)), null, 0); ctx.translate(50, 92); ink(ctx, sketch(oval(14, 9)), '#ff7a90', 0); ctx.restore();
    ink(ctx, open, null, 4);
  },
};

// what they wear: drawn around (0, 0) at the top of the head, `a` and `b` their colours
const HATS = [
  (ctx, a, b, t) => {   // propeller cap
    ink(ctx, sketch('M-21 4Q-20 -17 0 -18Q20 -17 21 4Q0 10 -21 4Z'), a, 4.5);
    ink(ctx, sketch('M-1 -17Q-10 -8 -8 6M1 -17Q10 -8 8 6'), null, 2.5);
    ink(ctx, sketch('M0 -18V-27'), null, 4.5);
    put(ctx, 0, -28, { sx: Math.cos(t * 9), sy: 1 }, () => ink(ctx, sketch('M0 0Q-12 -8 -24 -3Q-22 5 0 0Q12 -8 24 -3Q22 5 0 0Z'), b, 3.5));
  },
  (ctx, a, b, t) => {   // antennae
    for (const s of [-1, 1]) {
      const sway = Math.sin(t * 5 + s) * 3;
      const tip = [s * 19 + sway, -27];
      ctx.strokeStyle = INK; ctx.lineWidth = 5; ctx.lineCap = 'round';
      ctx.beginPath(); ctx.moveTo(s * 9, 6); ctx.quadraticCurveTo(s * 8, -16, ...tip); ctx.stroke();
      put(ctx, ...tip, {}, () => ink(ctx, sketch(oval(7.5), 0.35), a, 4));
    }
  },
  (ctx, a, b) => {      // party hat
    const cone = sketch('M-17 6L1 -36L18 5Q0 11 -17 6Z');
    ink(ctx, cone, a, 0);
    ctx.save(); ctx.clip(cone); ink(ctx, sketch('M-22 -4L22 -16M-22 -20L22 -32M-22 12L22 0'), null, 6, b); ctx.restore();
    ink(ctx, cone, null, 4.5);
    put(ctx, 1, -37, {}, () => ink(ctx, sketch(star(8.5, 8, 0.55), 0.5), b, 3.5));
  },
  (ctx, a) => {         // a bow, worn to one side
    put(ctx, 15, 1, { rot: 0.3 }, () => {
      ink(ctx, sketch('M0 0Q-10 -15 -21 -12Q-25 0 -21 11Q-10 13 0 0Q10 -15 21 -12Q25 0 21 11Q10 13 0 0Z'), a, 4.5);
      ink(ctx, sketch(oval(6, 7), 0.35), mix(a, INK, 0.2), 4);
    });
  },
  (ctx, a, b, t) => {   // a sprout
    put(ctx, 0, 4, { rot: Math.sin(t * 2.6) * 0.1 }, () => {
      ink(ctx, sketch('M0 0Q-2 -12 0 -20'), null, 5);
      ink(ctx, sketch('M0 -20Q-4 -36 -23 -33Q-20 -17 0 -20Z'), '#4ce08a', 4);
      ink(ctx, sketch('M0 -20Q6 -40 24 -35Q22 -18 0 -20Z'), '#7bf0a8', 4);
    });
  },
  (ctx, a, b) => {      // bobble hat
    ink(ctx, sketch('M-23 2Q-20 -22 0 -23Q20 -22 23 2Z'), a, 4.5);
    put(ctx, 0, 3, {}, () => ink(ctx, sketch(slab(52, 13, 6)), b, 4.5));
    put(ctx, 0, -27, {}, () => ink(ctx, sketch(star(10, 9, 0.8), 0.6), '#fff', 4));
  },
  (ctx, a) => ink(ctx, sketch('M-15 6Q-18 -12 -22 -18Q-10 -17 -7 -13Q-8 -26 -4 -34Q3 -26 5 -15Q12 -22 22 -24Q17 -10 15 6Q0 1 -15 6Z'), a, 4.5),   // spiky hair
  (ctx, a, b) => {      // top hat, a size too small
    put(ctx, -7, 1, { rot: -0.16 }, () => {
      ink(ctx, sketch('M-13 0L-15 -31Q0 -36 15 -31L13 0Z'), '#3b2168', 4.5);
      ink(ctx, sketch('M-13 -7L13 -7'), null, 7, a);
      ink(ctx, sketch('M-25 0Q0 7 25 0Q26 6 22 7Q0 13 -22 7Q-26 6 -25 0Z'), '#3b2168', 4.5);
    });
  },
];
const partsOf = look => {
  const n = look ?? 0;
  const color = colorOf(look);
  return {
    n, color,
    dark: mix(color, INK, 0.2), light: mix(color, '#ffffff', 0.45),
    body: BODIES[n % BODIES.length],
    eyes: EYES[(n + Math.floor(n / BODIES.length)) % EYES.length],
    hat: look === null ? null : HATS[(n * 5 + Math.floor(n / 12)) % HATS.length],
    hatColors: [COLORS[(n + 5) % COLORS.length], COLORS[(n + 2) % COLORS.length]],
    print: (n + Math.floor(n / 6) * 2) % 4,
  };
};

// Standing at (x, y) = the soles of the feet, about 124 units tall at s = 1.
//   sx, sy      squash and stretch, from the feet
//   hands       [[x, y], [x, y]] from the belly, theirs on our left first
//   feet        [[x, y], [x, y]] off where they'd stand (y up is negative)
//   lid         0 open … 1 shut;  happy: eyes shut with joy
//   mouth       smile | joy
export function drawCharacter(ctx, look, pose = {}) {
  const {
    x = 0, y = 0, s = 1, sx = 1, sy = 1, t = 0,
    hands = [[-56, 18], [56, 18]], feet = [[0, 0], [0, 0]],
    lid = 0, happy = false, mouth = 'smile',
  } = pose;
  const p = partsOf(look);
  ctx.save();
  ctx.translate(x, y);
  ctx.scale(s * sx, s * sy);

  for (const i of [0, 1]) {
    const side = i ? 1 : -1;
    const foot = [side * 17 + feet[i][0], -5 + feet[i][1]];
    hose(ctx, [side * 14, -26], foot, 22, [side, 0.2], p.color);
    put(ctx, foot[0] + side * 4, foot[1], { rot: clamp(feet[i][1] / 60, -0.6, 0) * -side }, () => ink(ctx, sketch('M-11 5Q-13 -6 0 -7Q13 -6 13 5Z', 0.8), p.light, 4));
  }
  for (const i of [0, 1]) {
    const side = i ? 1 : -1;
    const hand = [hands[i][0], hands[i][1] - 60];
    hose(ctx, [side * 27, -52], hand, 56, [side * 0.6, 1], p.color);
    put(ctx, ...hand, {}, () => ink(ctx, sketch(oval(8.5), 0.4), p.light, 4));
  }

  ctx.translate(-50, -FLOOR);
  put(ctx, -4, -4, {}, () => stamp(ctx, `body ${look}`, 108, 118, c => { c.translate(4, 4); drawBody(c, p); }));

  MOUTHS[mouth](ctx);
  drawEyes(ctx, p.eyes, lid, happy);
  const [top, wide] = p.body.top;
  if (p.hat) put(ctx, 50, top, { sx: wide }, () => p.hat(ctx, ...p.hatColors, t + p.n));
  ctx.restore();
}

function drawBody(ctx, p) {
  const body = sketch(p.body.d);
  ink(ctx, body, p.dark, 0);
  ctx.save();
  ctx.clip(body);
  put(ctx, -8, -7, {}, () => ink(ctx, body, p.color, 0));
  if (p.print === 1) for (const [x, y, r] of [[22, 88, 9], [80, 72, 7], [74, 95, 11], [26, 24, 7], [84, 34, 9]]) put(ctx, x, y, {}, () => ink(ctx, sketch(oval(r)), p.dark, 0));
  if (p.print === 2) ink(ctx, sketch('M0 100Q50 112 100 100M0 87Q14 91 26 92M100 87Q86 91 74 92M0 24Q50 14 100 24', 1), null, 6, p.dark);
  if (p.print === 3) put(ctx, 50, 104, {}, () => ink(ctx, sketch(oval(29, 32)), p.light, 0));
  ink(ctx, sketch(p.body.shine, 0.8), null, 5.5, 'rgba(255, 255, 255, 0.75)');
  ctx.restore();
  ink(ctx, body, null, 5);
}

// an arm or a leg: always `length` long, so it bows out when hand and shoulder are close
function hose(ctx, [x1, y1], [x2, y2], length, [bx, by], color) {
  const [dx, dy] = [x2 - x1, y2 - y1];
  const d = Math.hypot(dx, dy) || 1;
  const bow = Math.sqrt(Math.max(0, length ** 2 - d ** 2)) * 0.8;
  const way = Math.sign(-dy * bx + dx * by) || 1;
  const mid = [(x1 + x2) / 2 + (-dy / d) * way * bow, (y1 + y2) / 2 + (dx / d) * way * bow];
  ctx.lineCap = 'round';
  for (const [width, stroke] of [[13, INK], [5.5, color]]) {
    ctx.strokeStyle = stroke;
    ctx.lineWidth = width;
    ctx.beginPath(); ctx.moveTo(x1, y1); ctx.quadraticCurveTo(...mid, x2, y2); ctx.stroke();
  }
}

function drawEyes(ctx, { at, pupil }, lid, happy) {
  for (const [x, y, r] of at) put(ctx, x, y, {}, () => {
    const w = r || 7;
    if (happy) return ink(ctx, sketch(`M${-w} 3Q0 ${-w * 1.3 - 2} ${w} 3`, 0.6), null, 5);
    if (lid > 0.8) return ink(ctx, sketch(`M${-w} 0Q0 4 ${w} 0`, 0.6), null, 5);
    ctx.scale(1, 1 - lid * 0.8);
    if (!r) {
      dot(ctx, 0, 0, 5.5, INK, 9.5);
      return dot(ctx, 1.5, -4, 2, '#fff', 2.6);
    }
    ink(ctx, sketch(oval(r), 0.45), '#fff', 3.5);
    const q = Math.min(pupil, r * 0.6);
    dot(ctx, 0, 0, q, INK);
    dot(ctx, q * 0.35, -q * 0.4, q * 0.3, '#fff');
  });
}

// ---- ways to stand: the parts of a pose that change by themselves -------------------------
// breathing and a blink now and then, each look in its own time
export function idle(t, look) {
  const n = (look ?? 0) + 1;
  const breath = Math.sin(t * 2.6 + n * 1.7) * 0.018;
  const wait = 3 + rnd(n) * 2;
  const since = (t + rnd(n, 2) * wait) % wait;
  return { t, sx: 1 - breath, sy: 1 + breath, lid: since < 0.16 ? 1 - Math.abs(since / 0.08 - 1) : 0 };
}

// ---- on the phone ----------------------------------------------------------------------------
// A canvas in place of `el`'s contents, drawn once, or again every frame while pose(t) is given.
const BOX = { w: 150, h: 175 };
export function mountCharacter(el, look, pose = null) {
  const canvas = document.createElement('canvas');
  canvas.className = 'character';
  const k = 2;
  canvas.width = BOX.w * k;
  canvas.height = BOX.h * k;
  el.replaceChildren(canvas);
  const ctx = canvas.getContext('2d');
  const from = performance.now();
  const draw = () => {
    const t = (performance.now() - from) / 1000;
    boil(t);
    ctx.setTransform(k, 0, 0, k, 0, 0);
    ctx.clearRect(0, 0, BOX.w, BOX.h);
    drawCharacter(ctx, look, { x: BOX.w / 2, y: BOX.h - 6, ...(pose ? pose(t) : {}) });
    if (pose && canvas.isConnected && (t < 1 || canvas.offsetParent)) requestAnimationFrame(draw);   // until it's gone or hidden
  };
  draw();
}

export const ordinal = n => `${n}${['th', 'st', 'nd', 'rd'][n % 100 > 10 && n % 100 < 14 ? 0 : n % 10] ?? 'th'}`;
