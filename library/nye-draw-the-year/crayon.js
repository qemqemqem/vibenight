// Everybody in this game is a crayon in their own color. Drawn here for the big screen and the phones alike, as an
// svg string: the wax takes its color from the CSS variable --c, and moods.css moves the parts.
// The body stands in a 200 × 350 box, its tip at the top and its feet at y 342.

const INK = '#2b1108';
const line = (d, w = 7, extra = '') => `<path d="${d}" fill="none" stroke="${INK}" stroke-width="${w}" stroke-linecap="round" stroke-linejoin="round" ${extra}/>`;

// Each mood is a face around (100, 0) with the eyes on y 0, and what the arms do.
const eye = (x, r, px, py, pr = 6.5) => `<g class="eye"><ellipse cx="${x}" cy="0" rx="${r}" ry="${r * 1.12}" fill="#fffdf7" stroke="${INK}" stroke-width="5"/><circle class="pupil" cx="${x + px}" cy="${py}" r="${pr}" fill="${INK}"/></g>`;
const eyes = (px = 0, py = 0, r = 15, pr) => eye(80, r, px, py, pr) + eye(121, r, px, py, pr);
const sweat = '<g class="sweat"><path d="M150 -34Q160 -18 150 -14Q140 -18 150 -34Z" fill="#bfeaff" stroke="#2b1108" stroke-width="4"/><path d="M44 -20Q54 -4 44 0Q34 -4 44 -20Z" fill="#bfeaff" stroke="#2b1108" stroke-width="4"/></g>';
const FACES = {
  smile: { arms: 'down', face: eyes(2, 1) + line('M82 30Q100 46 119 29') },
  work: { arms: 'down', face: eyes(-4, 7) + line('M84 33Q98 27 110 33') + `<path d="M102 32Q103 45 111 43Q118 40 112 32Z" fill="#ff7a90" stroke="${INK}" stroke-width="4.5" stroke-linejoin="round"/>` },
  joy: { arms: 'up', face: line('M66 4Q80 -17 94 4') + line('M107 4Q121 -17 135 4') + `<path d="M78 21Q100 27 124 20Q124 52 101 52Q79 52 78 21Z" fill="#6b1230" stroke="${INK}" stroke-width="6" stroke-linejoin="round"/><path d="M88 45Q101 34 114 45Q109 51 101 51Q93 51 88 45Z" fill="#ff7a90"/>` },
  worry: { arms: 'hip', face: line('M64 -20L88 -27', 6) + line('M137 -20L113 -27', 6) + eyes(0, 3, 16, 5) + line('M80 36Q87 27 94 35T108 35T122 34', 6) + sweat },
  sad: { arms: 'down', face: line('M63 -17L87 -26', 6) + line('M138 -17L114 -26', 6) + eyes(1, 6, 14) + line('M84 41Q101 26 118 41') },
  wow: { arms: 'up', face: eyes(0, 0, 18, 6) + `<ellipse cx="101" cy="37" rx="11" ry="14" fill="#6b1230" stroke="${INK}" stroke-width="6"/>` },
  smug: { arms: 'hip', face: eyes(5, 4) + `<path d="M65 -3A15 17 0 0 1 95 -3ZM106 -3A15 17 0 0 1 136 -3Z" fill="var(--c)"/>` + line('M65 -3A15 17 0 0 1 95 -3ZM106 -3A15 17 0 0 1 136 -3Z', 5) + line('M84 33Q104 42 121 24') },
};
const hand = (x, y) => `<circle cx="${x}" cy="${y}" r="11" fill="var(--c)" stroke="${INK}" stroke-width="6"/>`;
const hose = d => `<path d="${d}" fill="none" stroke="${INK}" stroke-width="17" stroke-linecap="round"/><path d="${d}" fill="none" stroke="var(--c)" stroke-width="6" stroke-linecap="round"/>`;
const ARMS = {
  down: hose('M52 205Q22 222 28 262') + hand(28, 264),
  up: hose('M52 205Q6 190 20 138') + hand(20, 134),
  hip: hose('M52 205Q2 222 44 250') + hand(48, 250),
  over: hose('M30 200Q-8 150 12 92') + hand(12, 88),       // up from behind a sheet of paper
};
const CROWN = `<g class="hat"><path d="M66 26L58 -22L82 -3L100 -32L118 -3L142 -22L134 26Q100 34 66 26Z" fill="#ffc93c" stroke="${INK}" stroke-width="7" stroke-linejoin="round"/><circle cx="100" cy="10" r="6" fill="#e2352f"/><circle cx="80" cy="12" r="4.5" fill="#2a55d4"/><circle cx="120" cy="12" r="4.5" fill="#2a55d4"/></g>`;
const BODY = 'M89 15Q100 7 111 15L128 74Q147 78 147 92V312Q100 324 53 312V92Q53 78 72 74Z';
const LABEL = 'M47 104Q100 115 153 104V296Q100 309 47 296Z';

const wax = face => `
    <path d="${BODY}" fill="var(--c)"/>
    <path d="M100 20L88 70M112 26L104 76M124 72L116 88M70 80L64 96M134 82L126 100" stroke="#fff" stroke-opacity="0.35" stroke-width="5" stroke-linecap="round"/>
    <path d="M111 15L128 74Q147 78 147 92V312Q132 316 122 317V92Q116 40 104 13Z" fill="${INK}" fill-opacity="0.17"/>
    <path d="${BODY}" fill="none" stroke="${INK}" stroke-width="7" stroke-linejoin="round"/>
    <path d="${LABEL}" fill="var(--c)"/><path d="${LABEL}" fill="#fff3df" fill-opacity="0.34"/>
    <path d="M124 111Q140 109 153 104V296Q140 301 124 303Z" fill="${INK}" fill-opacity="0.13"/>
    <path d="M47 118Q100 129 153 118M47 281Q100 294 153 281" fill="none" stroke="${INK}" stroke-width="8"/>
    <path d="${LABEL}" fill="none" stroke="${INK}" stroke-width="7" stroke-linejoin="round"/>
    ${face}`;
const FOOT = 'M62 344Q62 328 80 330Q94 331 93 344Z';
const LEGS = `${hose('M82 308V336')}${hose('M118 308V336')}<path d="${FOOT}" fill="var(--c)" stroke="${INK}" stroke-width="6" stroke-linejoin="round"/><path transform="matrix(-1 0 0 1 200 0)" d="${FOOT}" fill="var(--c)" stroke="${INK}" stroke-width="6" stroke-linejoin="round"/>`;

/** mood: a key of FACES. at: how far down the body the eyes are. legs: false for one that stands behind something. */
export function crayon({ mood = 'smile', at = 156, legs = true, arms = FACES[mood].arms, crown = false, box = '-6 -40 212 392' } = {}) {
  const f = FACES[mood], arm = ARMS[arms] ?? '';
  return `<svg class="crayon ${mood}" viewBox="${box}" aria-hidden="true"><g class="all">${legs ? LEGS : ''}${arm}<g transform="matrix(-1 0 0 1 200 0)">${arm}</g>
    ${wax(`<g transform="translate(0 ${at}) translate(100 0) scale(1.16) translate(-100 0)">${f.face}</g>`)}${crown ? CROWN : ''}</g></svg>`;
}
/** Only what shows above the edge of a sheet of paper: the tip and the eyes, and the arms of one that's cheering. */
export const peek = (mood = 'work') => crayon({ mood, legs: false, arms: ['joy', 'wow'].includes(mood) && 'over', at: mood === 'joy' ? 124 : 148, box: '-10 0 220 184' });
/** The top of one that can be any length: put a .rest below it. */
export const peekStick = (mood, crown = false) => crayon({ mood, crown, legs: false, arms: false, at: 143, box: '40 0 120 212' });
/** Tip down, drawing, but with its face the right way up for us. Its tip is at (100, 340). */
export const pencil = () => `<svg class="crayon tool" viewBox="0 0 200 350" aria-hidden="true"><g transform="rotate(180 100 175)">${wax(`<g transform="rotate(180 100 175) translate(-20 166) scale(1.2)">${FACES.work.face}</g>`)}</g></svg>`;
