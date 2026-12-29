// The little character that stands for a player on the podium and on their phone.
// Drawn from one number, their `look` on the scoreboard, so it's the same all night.
const COLORS = [
  '#ff5d5d', '#4dabff', '#ffd23f', '#4ce08a', '#c77dff', '#ff9f43',
  '#00d2d3', '#ff6bcb', '#a3e635', '#f8fafc', '#fb7185', '#38bdf8',
];
const BODIES = [
  'M50 8C78 8 92 30 92 60C92 90 78 104 50 104C22 104 8 90 8 60C8 30 22 8 50 8Z',                                        // round
  'M14 8L34 23Q50 17 66 23L86 8Q93 34 92 62Q91 104 50 104Q9 104 8 62Q7 34 14 8Z',                                       // ears
  'M26 12H74Q92 12 92 30V86Q92 104 74 104H26Q8 104 8 86V30Q8 12 26 12Z',                                                // block
  'M50 6C76 6 88 26 88 54V103L75 93L62.5 104L50 94L37.5 104L25 93L12 103V54C12 26 24 6 50 6Z',                        // ghost
  'M50 6C60 6 66 14 72 30C82 56 97 70 92 88C88 102 70 104 50 104C30 104 12 102 8 88C3 70 18 56 28 30C34 14 40 6 50 6Z', // pear
  'M50 4C72 4 81 24 84 56C87 90 84 104 50 104C16 104 13 90 16 56C19 24 28 4 50 4Z',                                     // tall
];
const INK = '#1a0d2e';
const EYES = [
  `<circle cx="35" cy="50" r="10" fill="#fff"/><circle cx="65" cy="50" r="10" fill="#fff"/><circle cx="37" cy="51" r="5" fill="${INK}"/><circle cx="63" cy="51" r="5" fill="${INK}"/>`,
  `<ellipse cx="37" cy="50" rx="5" ry="9" fill="${INK}"/><ellipse cx="63" cy="50" rx="5" ry="9" fill="${INK}"/>`,
  `<circle cx="50" cy="48" r="16" fill="#fff"/><circle cx="50" cy="50" r="8" fill="${INK}"/><circle cx="53" cy="46" r="2.5" fill="#fff"/>`,
  `<circle cx="33" cy="50" r="7" fill="#fff"/><circle cx="66" cy="48" r="12" fill="#fff"/><circle cx="34" cy="51" r="4" fill="${INK}"/><circle cx="65" cy="50" r="6" fill="${INK}"/>`,
];
const MOUTHS = {
  joy: `<path d="M33 70H67Q66 90 50 90Q34 90 33 70Z" fill="${INK}"/><path d="M41 84Q50 77 59 84Q55 90 50 90Q45 90 41 84Z" fill="#ff7a90"/>`,
  smile: `<path d="M36 73Q50 87 64 73" fill="none" stroke="${INK}" stroke-width="5" stroke-linecap="round"/>`,
  flat: `<path d="M39 78Q50 74 61 78" fill="none" stroke="${INK}" stroke-width="5" stroke-linecap="round"/>`,
};

export const colorOf = look => (look === null ? '#a6a6bd' : COLORS[look % COLORS.length]);

export function character(look, mood = 'smile') {
  const n = look ?? 0;
  return `<svg class="character" viewBox="0 0 100 110" aria-hidden="true">
    <path d="${BODIES[n % BODIES.length]}" fill="${colorOf(look)}"/>
    <g class="eyes">${EYES[(n + Math.floor(n / BODIES.length)) % EYES.length]}</g>${MOUTHS[mood]}</svg>`;
}

export const ordinal = n => `${n}${['th', 'st', 'nd', 'rd'][n % 100 > 10 && n % 100 < 14 ? 0 : n % 10] ?? 'th'}`;
