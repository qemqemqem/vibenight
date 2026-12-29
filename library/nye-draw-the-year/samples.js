// A few drawings of the game's own, for the big screen while nobody has joined. Drawn in code, by a slightly shaky hand.
import { FILL } from './ink.js';

const [K, RED, ORANGE, YELLOW, GREEN, SKY, BLUE, PURPLE, PINK, TAN, BROWN, WHITE] = [...Array(12).keys()];
const FINE = 0, MID = 1, FAT = 2;

function hand(seed) {
  let a = seed * 7919 + 1;
  const rnd = () => { a = (a * 48271) % 2147483647; return a / 2147483647; };
  const out = [];
  const q = v => Math.max(0, Math.min(1000, Math.round(v)));
  const shake = amp => { const p = rnd() * 6, r = rnd() * 6; return t => amp * (Math.sin(t * 2.1 + p) + 0.6 * Math.sin(t * 5.3 + r)); };
  const put = (c, pen, pts) => { out.push([c, pen, ...pts.flatMap(([x, y]) => [q(x), q(y)])]); return H; };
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
  const H = {
    out, rnd,
    line: (c, pen, ...pts) => put(c, pen, along(pts, 3)),
    area: (c, ...pts) => put(c, FILL, along(pts, 4)),
    oval: (c, pen, x, y, rx, ry = rx, from, to) => put(c, pen, ring(x, y, rx, ry, from, to)),
    blob: (c, x, y, rx, ry = rx) => put(c, FILL, ring(x, y, rx, ry)),
    dot: (c, pen, x, y) => put(c, pen, [[x, y]]),
  };
  return H;
}

const DRAW = {
  'A cow scratching its back with a brush'(h) {
    h.area(GREEN, [0, 800], [300, 770], [650, 800], [1000, 770], [1000, 1000], [0, 1000]);
    for (const x of [300, 380, 610, 690]) h.line(K, MID, [x, 640], [x + 4, 850]);
    h.blob(WHITE, 490, 540, 260, 150).oval(K, MID, 490, 540, 260, 150);
    h.blob(K, 420, 500, 60, 45).blob(K, 600, 590, 70, 40).blob(K, 540, 430, 36, 24);
    h.blob(WHITE, 210, 420, 95, 85).oval(K, MID, 210, 420, 95, 85).blob(PINK, 165, 465, 62, 40).oval(K, FINE, 165, 465, 62, 40);
    h.dot(K, MID, 145, 465).dot(K, MID, 185, 465).dot(K, MID, 190, 395).dot(K, MID, 240, 390);
    h.line(K, MID, [160, 345], [130, 290]).line(K, MID, [255, 345], [290, 295]);
    h.line(BROWN, FAT, [740, 180], [610, 380]).line(YELLOW, FAT, [560, 370], [670, 420]);
    for (let i = 0; i < 5; i++) h.line(ORANGE, FINE, [555 + i * 26, 385 + i * 10], [540 + i * 26, 420 + i * 10]);
    h.line(K, FINE, [440, 320], [420, 280]).line(K, FINE, [490, 310], [490, 262]).line(K, MID, [748, 520], [830, 470], [850, 560]);
  },
  'The broken toilet on the way to the Moon'(h) {
    h.area(K, [0, 0], [1000, 0], [1000, 1000], [0, 1000]);
    for (let i = 0; i < 26; i++) h.dot(WHITE, FINE, h.rnd() * 1000, h.rnd() * 1000);
    h.blob(YELLOW, 800, 210, 140).blob(ORANGE, 760, 170, 26).blob(ORANGE, 850, 250, 34).blob(ORANGE, 790, 285, 18);
    h.area(WHITE, [250, 330], [430, 300], [455, 560], [275, 590]).area(WHITE, [280, 560], [640, 500], [620, 640], [500, 720], [510, 830], [360, 850], [350, 720]);
    h.oval(SKY, MID, 500, 540, 130, 36).line(RED, MID, [270, 380], [225, 370]);
    for (const [x, y] of [[560, 420], [640, 350], [480, 400], [700, 460]]) h.blob(SKY, x, y, 16, 24);
    h.line(WHITE, MID, [640, 660], [730, 700], [700, 780], [800, 800], [790, 890], [900, 900]).line(RED, FAT, [330, 420], [400, 480]).line(RED, FAT, [400, 410], [330, 490]);
  },
  'An alien at passport control'(h) {
    h.area(TAN, [0, 640], [1000, 620], [1000, 1000], [0, 1000]).line(K, MID, [0, 640], [1000, 620]);
    h.blob(GREEN, 330, 330, 150, 175).oval(K, MID, 330, 330, 150, 175).blob(K, 275, 320, 40, 60).blob(K, 390, 320, 40, 60).dot(WHITE, MID, 285, 300).dot(WHITE, MID, 400, 300);
    h.line(K, MID, [290, 430], [330, 440], [370, 425]).line(GREEN, MID, [260, 180], [225, 90]).line(GREEN, MID, [390, 175], [430, 90]).blob(RED, 225, 80, 24).blob(RED, 432, 80, 24);
    h.area(GREEN, [270, 490], [390, 490], [420, 640], [240, 640]).line(GREEN, FAT, [400, 540], [560, 590]);
    h.area(BLUE, [560, 540], [720, 520], [735, 720], [575, 735]).oval(YELLOW, MID, 648, 610, 38).line(YELLOW, MID, [600, 690], [700, 680]);
    h.line(RED, MID, [760, 180], [860, 180], [860, 270], [810, 300], [810, 350]).dot(RED, FAT, 810, 420);
  },
  'A penguin walking the wrong way'(h) {
    h.area(SKY, [0, 0], [1000, 0], [1000, 560], [0, 560]).area(WHITE, [560, 560], [760, 170], [990, 560]).line(BLUE, MID, [560, 560], [760, 170], [990, 560]).line(BLUE, FINE, [690, 310], [750, 350], [810, 300]);
    h.blob(K, 400, 590, 120, 190).blob(WHITE, 425, 620, 75, 140).blob(K, 410, 390, 85, 80).dot(WHITE, FAT, 440, 375).dot(K, MID, 448, 375);
    h.area(ORANGE, [480, 385], [560, 405], [482, 425]).line(ORANGE, FAT, [360, 790], [420, 795]).line(ORANGE, FAT, [450, 780], [510, 775]).line(K, FAT, [300, 540], [250, 660]);
    for (const [x, s] of [[70, 0.5], [130, 0.45], [185, 0.5]]) h.blob(K, x, 600, 55 * s, 95 * s).blob(WHITE, x - 8, 610, 30 * s, 65 * s).dot(ORANGE, FINE, x - 28, 565);
    for (let i = 0; i < 5; i++) h.line(SKY, MID, [330 - i * 52, 850 + (i % 2) * 24], [310 - i * 52, 856 + (i % 2) * 24]);
  },
  'Eating 66 hot dogs in 10 minutes'(h) {
    h.area(BROWN, [0, 760], [1000, 740], [1000, 1000], [0, 1000]);
    for (let r = 0; r < 5; r++) for (let i = 0; i < 6 - r; i++) {
      const x = 480 + i * 92 + r * 46, y = 715 - r * 72;
      h.blob(TAN, x, y, 50, 34).line(RED, FAT, [x - 34, y - 8], [x + 34, y - 8]).line(YELLOW, FINE, [x - 32, y - 14], [x - 12, y - 2], [x + 6, y - 14], [x + 30, y - 4]);
    }
    h.blob(TAN, 220, 400, 160, 170).oval(K, MID, 220, 400, 160, 170).blob(RED, 250, 470, 80, 60).line(TAN, FAT, [250, 440], [330, 470]);
    h.dot(K, FAT, 170, 330).dot(K, FAT, 270, 325).line(K, MID, [130, 280], [190, 295]).line(K, MID, [250, 290], [310, 270]);
    h.area(BLUE, [90, 590], [350, 590], [400, 770], [50, 770]).line(SKY, FAT, [80, 260], [70, 320]).line(SKY, FAT, [370, 250], [385, 310]);
  },
  'A car marrying a rocket'(h) {
    h.area(PINK, [0, 780], [1000, 780], [1000, 1000], [0, 1000]);
    h.area(RED, [90, 640], [130, 540], [220, 530], [270, 440], [410, 440], [460, 540], [520, 560], [520, 700], [90, 700]).area(SKY, [240, 530], [285, 460], [395, 460], [425, 530]);
    h.blob(K, 190, 710, 55).blob(K, 420, 710, 55).dot(WHITE, FAT, 190, 710).dot(WHITE, FAT, 420, 710);
    h.area(WHITE, [255, 440], [340, 330], [425, 440]).line(K, FINE, [255, 440], [340, 330], [425, 440]).dot(PINK, FAT, 340, 325);
    h.area(SKY, [650, 740], [640, 420], [730, 200], [820, 420], [810, 740]).line(K, MID, [650, 740], [640, 420], [730, 200], [820, 420], [810, 740], [650, 740]);
    h.area(ORANGE, [645, 610], [570, 760], [650, 740]).area(ORANGE, [815, 610], [890, 760], [810, 740]).blob(WHITE, 730, 420, 46).oval(K, MID, 730, 420, 46).area(K, [690, 560], [730, 580], [690, 605]).area(K, [770, 560], [730, 580], [770, 605]);
    for (const [x, y] of [[560, 300], [500, 200], [610, 150]]) h.area(RED, [x, y + 40], [x - 34, y], [x - 16, y - 24], [x, y - 6], [x + 16, y - 24], [x + 34, y]);
  },
  'The Year of the Goat'(h) {
    h.blob(YELLOW, 500, 480, 400).blob(WHITE, 500, 540, 170, 200).oval(K, MID, 500, 540, 170, 200);
    h.oval(BROWN, FAT, 370, 330, 110, 130, 0.45, 1.05).oval(BROWN, FAT, 630, 330, 110, 130, -0.55, 0.05);
    h.dot(K, FAT, 430, 500).dot(K, FAT, 570, 500).line(K, MID, [470, 640], [500, 660], [530, 640]).line(PINK, FAT, [485, 625], [515, 625]);
    h.area(WHITE, [440, 720], [560, 720], [510, 880]).line(K, MID, [440, 725], [510, 880], [560, 725]).area(PINK, [335, 470], [240, 440], [320, 540]).area(PINK, [665, 470], [760, 440], [680, 540]);
    h.area(RED, [420, 350], [500, 180], [580, 350]).dot(BLUE, FAT, 500, 175);
  },
  'Fish moving into a sunken ocean liner'(h) {
    h.area(BLUE, [0, 0], [1000, 0], [1000, 1000], [0, 1000]).area(TAN, [0, 860], [500, 830], [1000, 870], [1000, 1000], [0, 1000]);
    h.area(K, [110, 560], [880, 640], [800, 850], [210, 840]).area(WHITE, [230, 470], [720, 520], [715, 620], [225, 575]).area(RED, [330, 320], [420, 330], [410, 490], [320, 480]).area(RED, [540, 340], [630, 350], [620, 510], [530, 500]);
    for (let i = 0; i < 6; i++) h.dot(YELLOW, FAT, 270 + i * 80, 525 + i * 8);
    for (const [x, y, c] of [[160, 250, ORANGE], [780, 230, YELLOW], [840, 430, PINK]]) h.blob(c, x, y, 62, 38).area(c, [x + 50, y], [x + 105, y - 38], [x + 105, y + 38]).dot(K, FINE, x - 32, y - 8);
    h.area(BROWN, [250, 215], [330, 215], [330, 280], [250, 280]).line(SKY, MID, [480, 200], [480, 210]).line(SKY, MID, [500, 130], [500, 140]);
  },
};

export const SAMPLES = Object.entries(DRAW).map(([prompt, draw], i) => { const h = hand(i + 3); draw(h); return { prompt, strokes: h.out }; });
