// Everybody in this game is a blabbermouth: a speech bubble cut out of paper in their own color, all mouth and one big ear.
// Drawn here for the big screen and the phones alike, as an svg string: the paper takes its color from the CSS variable
// --c, and blabs.css moves the parts. The bubble fills a 130 × 124 box, its tail at the bottom left.

const INK = '#25104a', LIPS = '#f0325a', DEEP = '#6b0f35', TONGUE = '#ff8fa8';
const BUBBLE = 'M26 10H86Q107 10 107 31V70Q107 91 86 91H56Q48 108 27 116Q36 103 34 91H26Q5 91 5 70V31Q5 10 26 10Z';
const EAR = 'M101 30C116 10 134 28 126 47C122 57 114 56 113 66C111 76 101 73 101 66Z';
const line = (d, w = 6) => `<path d="${d}" fill="none" stroke="${INK}" stroke-width="${w}" stroke-linecap="round" stroke-linejoin="round"/>`;
const eye = (x, px, py, r) => `<g class="eye"><circle cx="${x}" cy="35" r="${r}" fill="#fff"/><circle cx="${x + px}" cy="${35 + py}" r="${r * 0.46}" fill="${INK}"/></g>`;
const eyes = (px, py, r = 13) => eye(39, px, py, r) + eye(72, px, py, r);
// Lips are a ring of red paper around whatever is inside.
const lips = d => `<path d="${d}" fill="${DEEP}" stroke="${LIPS}" stroke-width="8" stroke-linejoin="round"/>`;
const TEETH = '<path d="M33 60H79L76 68Q56 71 36 68Z" fill="#fff"/>';
const wide = lips('M28 58Q56 52 84 58Q84 86 56 86Q28 86 28 58Z') + TEETH + `<path d="M40 78Q56 66 72 78Q66 83 56 83Q46 83 40 78Z" fill="${TONGUE}"/>`;
const shut = `<path d="M26 62Q42 54 56 60Q70 54 86 62Q76 80 56 80Q36 80 26 62Z" fill="${LIPS}"/>${line('M30 64Q56 70 82 64', 4.5)}`;
const FACES = {
  smile: eyes(2, 2) + `<path d="M24 58Q56 66 88 58Q84 84 56 84Q28 84 24 58Z" fill="${LIPS}"/>${line('M31 63Q56 78 81 63', 4.5)}`,
  talk: eyes(3, 0) + `<g class="a">${wide}</g><g class="b">${shut}</g>`,
  work: eyes(-3, 6) + `<path d="M36 64Q56 58 78 64Q74 78 56 78Q40 78 36 64Z" fill="${LIPS}"/>${line('M41 67Q56 71 73 67', 4)}<path class="tongue" d="M58 70Q60 90 71 89Q81 86 75 69Z" fill="${TONGUE}" stroke="${LIPS}" stroke-width="3"/>`,
  zip: line('M27 36Q39 24 51 36') + line('M60 36Q72 24 84 36') + `<rect x="24" y="62" width="64" height="13" rx="6.5" fill="#c9cede"/><path d="M31 62V75M39 62V75M47 62V75M55 62V75M63 62V75M71 62V75" stroke="${INK}" stroke-width="3.4"/><path d="M79 60h13v9l-4 14h-6l-3-14Z" fill="#ffc93c" stroke="${INK}" stroke-width="3" stroke-linejoin="round"/>`,
  panic: eyes(0, 0, 15.5) + `<path d="M26 68Q34 54 42 66T58 66T74 66T88 68Q84 84 56 84Q30 84 26 68Z" fill="${DEEP}" stroke="${LIPS}" stroke-width="7" stroke-linejoin="round"/><path class="sweat" d="M97 8Q108 25 97 29Q86 25 97 8Z" fill="#dff4ff" stroke="${INK}" stroke-width="3"/>`,
  gasp: line('M27 17Q39 9 50 15', 5) + line('M62 15Q73 9 84 17', 5) + eyes(0, 1, 14.5) + lips('M36 70Q36 53 56 53Q76 53 76 70Q76 87 56 87Q36 87 36 70Z') + `<path d="M44 78Q56 70 68 78Q64 83 56 83Q48 83 44 78Z" fill="${TONGUE}"/>`,
  joy: line('M26 38Q39 20 52 38') + line('M59 38Q72 20 85 38') + wide,
  sad: eyes(0, 5) + `<path d="M25 24Q39 14 53 28L53 20Q39 8 25 20ZM86 24Q72 14 58 28L58 20Q72 8 86 20Z" fill="var(--c)"/>${line('M27 27L50 20', 5)}${line('M84 27L61 20', 5)}<path d="M28 80Q34 58 56 58Q78 58 84 80Q72 70 56 72Q40 70 28 80Z" fill="${LIPS}"/>`,
  listen: eyes(7, 0) + shut,
};
const CROWN = `<g class="hat"><path d="M30 16L22 -18L42 -4L56 -26L70 -4L90 -18L82 16Q56 8 30 16Z" fill="#ffd23f" stroke="#fffdf7" stroke-width="6" stroke-linejoin="round" paint-order="stroke"/><path d="M42 5l5-6 5 6-5 6ZM60 4l5-6 5 6-5 6Z" fill="${LIPS}"/></g>`;

/** mood: a key of FACES. crown: true for a winner. */
export function blab({ mood = 'smile', crown = false } = {}) {
  return `<svg class="blab ${mood}" viewBox="0 0 130 124" aria-hidden="true"><g class="all">
    <g transform="translate(3 6)" fill="${INK}" fill-opacity="0.28" stroke="${INK}" stroke-opacity="0"><path d="${BUBBLE}"/><path d="${EAR}"/></g>
    <g fill="#fffdf7" stroke="#fffdf7" stroke-width="9" stroke-linejoin="round"><path d="${EAR}" class="ear"/><path d="${BUBBLE}"/></g>
    <g class="ear"><path d="${EAR}" fill="var(--c)"/><path d="M107 35C115 23 123 32 119 43C116 51 109 50 108 60Z" fill="${INK}" fill-opacity="0.32"/></g>
    <path d="${BUBBLE}" fill="var(--c)"/><path d="M107 58V70Q107 91 86 91H56Q48 108 27 116Q36 103 34 91H26Q9 91 6 76Q14 84 30 84H82Q104 84 107 58Z" fill="${INK}" fill-opacity="0.13"/>
    ${FACES[mood]}${crown ? CROWN : ''}</g></svg>`;
}
