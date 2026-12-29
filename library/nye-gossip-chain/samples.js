// The example chain that plays on the big screen while people join, drawn in code by a slightly shaky hand.
import { FILL } from './ink.js';

const [K, RED, ORANGE, YELLOW, GREEN, SKY, BLUE, PURPLE, PINK, TAN, BROWN, WHITE] = [...Array(12).keys()];
const FINE = 0, MID = 1, FAT = 2;

function hand(seed, draw) {
  let a = seed * 7919 + 1;
  const rnd = () => { a = (a * 48271) % 2147483647; return a / 2147483647; };
  const out = [], q = v => Math.max(0, Math.min(1000, Math.round(v)));
  const shake = amp => { const p = rnd() * 6, r = rnd() * 6; return t => amp * (Math.sin(t * 2.1 + p) + 0.6 * Math.sin(t * 5.3 + r)); };
  const put = (c, pen, pts) => { out.push([c, pen, ...pts.flatMap(([x, y]) => [q(x), q(y)])]); };
  const along = (pts, amp) => {
    const res = [], fx = shake(amp), fy = shake(amp);
    pts.slice(1).forEach(([x1, y1], i) => {
      const [x0, y0] = pts[i], n = Math.max(1, Math.round(Math.hypot(x1 - x0, y1 - y0) / 45));
      for (let j = 0; j < n; j++) res.push([x0 + (x1 - x0) * j / n + fx(i + j / n), y0 + (y1 - y0) * j / n + fy(i + j / n)]);
    });
    return [...res, pts.at(-1)];
  };
  const ring = (x, y, rx, ry, from = 0, to = 1.03) => {
    const n = Math.max(8, Math.round((rx + ry) / 9)), f = shake(0.03);
    return Array.from({ length: n + 1 }, (_, i) => { const t = (from + (to - from) * i / n) * Math.PI * 2, k = 1 + f(t); return [x + Math.cos(t) * rx * k, y + Math.sin(t) * ry * k]; });
  };
  draw({
    line: (c, pen, ...pts) => put(c, pen, along(pts, 3)),
    area: (c, ...pts) => put(c, FILL, along(pts, 4)),
    oval: (c, pen, x, y, rx, ry = rx, from, to) => put(c, pen, ring(x, y, rx, ry, from, to)),
    blob: (c, x, y, rx, ry = rx) => put(c, FILL, ring(x, y, rx, ry)),
    dot: (c, pen, x, y) => put(c, pen, [[x, y]]),
  });
  return out;
}

const goose = hand(3, h => {
  // a goose with a sash, waving at a microphone
  h.line(ORANGE, MID, [400, 800], [395, 930], [340, 940]);
  h.line(ORANGE, MID, [500, 800], [505, 930], [450, 942]);
  h.blob(WHITE, 460, 660, 215, 155);
  h.oval(K, MID, 460, 660, 215, 155);
  h.line(K, MID, [250, 640], [175, 560], [215, 690]);
  h.area(WHITE, [545, 560], [560, 330], [655, 330], [650, 640]);
  h.line(K, MID, [545, 555], [560, 420], [555, 300]);
  h.line(K, MID, [648, 620], [660, 420], [668, 330]);
  h.blob(WHITE, 610, 255, 82, 72);
  h.oval(K, MID, 610, 255, 82, 72);
  h.area(ORANGE, [685, 235], [800, 268], [690, 296]);
  h.line(K, FINE, [690, 266], [780, 268]);
  h.dot(K, FAT, 632, 238);
  h.area(PURPLE, [330, 545], [400, 520], [590, 770], [520, 800]);
  h.line(YELLOW, MID, [430, 610], [455, 640], [480, 680], [500, 712]);
  // top hat
  h.area(K, [520, 190], [700, 180], [702, 200], [522, 212]);
  h.area(K, [555, 190], [548, 70], [668, 62], [672, 185]);
  h.line(RED, FAT, [562, 160], [664, 154]);
  // microphone
  h.line(K, MID, [850, 940], [850, 380]);
  h.line(K, MID, [790, 942], [912, 940]);
  h.blob(K, 850, 340, 36, 46);
  for (const [x, y, c] of [[90, 150, RED], [200, 90, BLUE], [310, 190, GREEN], [120, 330, YELLOW], [400, 90, PINK], [900, 120, ORANGE], [790, 90, SKY]]) h.line(c, MID, [x, y], [x + 34, y + 26]);
});

const duck = hand(8, h => {
  // the goose, passed on: now a duck in a hat sings beside a wedding cake
  h.blob(YELLOW, 300, 690, 175, 130);
  h.oval(K, MID, 300, 690, 175, 130);
  h.blob(YELLOW, 370, 470, 105, 100);
  h.oval(K, MID, 370, 470, 105, 100);
  h.area(ORANGE, [462, 430], [570, 400], [480, 470]);
  h.area(ORANGE, [470, 480], [560, 530], [455, 510]);
  h.dot(K, FAT, 395, 440);
  h.area(K, [275, 380], [455, 365], [458, 388], [278, 402]);
  h.area(K, [312, 380], [306, 270], [418, 262], [424, 372]);
  h.oval(K, MID, 270, 690, 85, 55, 0, 0.55);
  h.line(ORANGE, MID, [260, 815], [255, 925], [210, 930]);
  h.line(ORANGE, MID, [345, 810], [348, 925], [300, 932]);
  // notes
  for (const [x, y] of [[600, 300], [700, 200], [560, 160]]) { h.blob(K, x, y, 22, 17); h.line(K, MID, [x + 20, y], [x + 22, y - 90], [x + 62, y - 70]); }
  // cake
  h.area(WHITE, [600, 930], [600, 780], [950, 780], [950, 930]);
  h.line(PINK, MID, [600, 930], [600, 780], [950, 780], [950, 930], [600, 930]);
  h.area(WHITE, [655, 780], [655, 660], [895, 660], [895, 780]);
  h.line(PINK, MID, [655, 780], [655, 660], [895, 660], [895, 780]);
  h.line(PINK, MID, [705, 660], [705, 565], [845, 565], [845, 660]);
  for (const x of [640, 700, 760, 820, 880]) h.oval(PINK, MID, x, 795, 28, 24, 0, 0.5);
  h.oval(K, FINE, 748, 500, 18, 20);
  h.line(K, MID, [748, 522], [748, 562]);
  h.oval(K, FINE, 800, 500, 18, 20);
  h.area(WHITE, [800, 520], [778, 562], [826, 562]);
  h.line(K, FINE, [800, 520], [778, 562], [826, 562], [800, 520]);
});

export const EXAMPLE = [
  { kind: 'write', text: 'In 2027 a goose is elected mayor' },
  { kind: 'draw', strokes: goose },
  { kind: 'tell', text: 'A magician duck does karaoke' },
  { kind: 'draw', strokes: duck },
  { kind: 'tell', text: 'My wedding singer was a bird' },
];
