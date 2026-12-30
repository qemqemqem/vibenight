// Everybody in the quizzes is a paper lantern, hung on a string. It lights up when they're right. Drawn here for the big
// screen and the phones alike, as an svg string: the paper takes its color from the CSS variable --c, and lanterns.css
// moves the parts. The picture is 120 × 150, and it hangs from the middle of its top edge.

const INK = '#1d120a', GOLD = '#f6c945', RED = '#e2374f';
const PAPER = 'M60 22C94 22 112 42 112 67C112 92 94 112 60 112C26 112 8 92 8 67C8 42 26 22 60 22Z';
const line = (d, w = 5) => `<path d="${d}" fill="none" stroke="${INK}" stroke-width="${w}" stroke-linecap="round" stroke-linejoin="round"/>`;
const eye = (x, px, py, r = 9.5) => `<g class="eye"><circle cx="${x}" cy="60" r="${r}" fill="#fff" stroke="${INK}" stroke-width="3.500"/><circle cx="${x + px}" cy="${60 + py}" r="${r * 0.48}" fill="${INK}"/></g>`;
const eyes = (px, py, r) => eye(41, px, py, r) + eye(79, px, py, r);
const shut = line('M30 63Q41 49 52 63', 5.5) + line('M68 63Q79 49 90 63', 5.5);
const beam = `<path d="M34 77Q60 86 86 77Q84 102 60 102Q36 102 34 77Z" fill="#7a1424" stroke="${INK}" stroke-width="4.500" stroke-linejoin="round"/><path d="M39 81.500Q60 88 81 81.500L79 87Q60 93 41 87Z" fill="#fff"/><path d="M47 97Q60 88 73 97Q67 101 60 101Q53 101 47 97Z" fill="#ff8f8a"/>`;
const FACES = {
  hang: eyes(2, 1) + line('M45 82Q60 92 75 82'),
  think: line('M32 45Q41 39 50 45') + line('M70 43Q79 37 88 44') + eyes(-3, -4) + line('M48 86Q55 80 61 86T73 85'),
  set: eyes(0, 3) + line('M46 85H74'),
  glad: shut + beam,
  meh: eyes(0, 3) + line('M48 87Q60 82 72 87'),
  out: line('M33 54L49 66M49 54L33 66') + line('M71 54L87 66M87 54L71 66') + line('M46 92Q60 80 74 92'),
  hurry: line('M30 44Q41 35 50 42') + line('M70 42Q79 35 90 44') + eyes(0, 0, 11.5) + `<ellipse cx="60" cy="88" rx="8" ry="9" fill="#7a1424" stroke="${INK}" stroke-width="4.500"/>`,
};
const CROWN = `<path d="M34 24L26 -10L46 4L60 -18L74 4L94 -10L86 24Q60 14 34 24Z" fill="${GOLD}" stroke="${INK}" stroke-width="5" stroke-linejoin="round"/><path d="M54 8l6-8 6 8-6 8Z" fill="${RED}"/>`;

/** mood: a key of FACES. lit: the candle is burning. crown: for the winner. */
export function lantern({ mood = 'hang', lit = false, crown = false } = {}) {
  return `<svg class="lantern ${mood}${lit ? ' lit' : ''}" viewBox="0 0 120 150" aria-hidden="true"><g class="all">
    ${lit ? '<circle class="glow" cx="60" cy="67" r="98" fill="url(#lantern-glow)"/>' : ''}
    <g class="tassel">${line('M60 118V130', 4)}<path d="M52 128H68L71 150H49Z" fill="${RED}" stroke="${INK}" stroke-width="4" stroke-linejoin="round"/><path d="M57 136V149M63 136V149" stroke="${INK}" stroke-width="2.500"/></g>
    <path d="${PAPER}" fill="var(--c)"/>${lit ? `<ellipse cx="60" cy="70" rx="40" ry="37" fill="#fff6c9" fill-opacity="0.55"/>` : `<path d="${PAPER}" fill="${INK}" fill-opacity="0.1"/><path d="M112 67C112 92 94 112 60 112C36 112 20 102 12 86Q40 100 66 96Q98 92 112 62Z" fill="${INK}" fill-opacity="0.16"/>`}
    <path d="M60 22C38 30 30 48 30 67C30 86 38 104 60 112M60 22C82 30 90 48 90 67C90 86 82 104 60 112" fill="none" stroke="${INK}" stroke-opacity="0.2" stroke-width="3"/><path d="${PAPER}" fill="none" stroke="${INK}" stroke-width="5"/>
    <path d="M36 14H84L88 27Q60 34 32 27Z" fill="${INK}"/><path d="M40 19H80" stroke="${GOLD}" stroke-width="3.500" stroke-linecap="round"/><path d="M36 107Q60 114 84 107L80 120H40Z" fill="${INK}"/>
    <path d="M52 14Q52 2 60 2Q68 2 68 14" fill="none" stroke="${INK}" stroke-width="4.500"/>
    ${FACES[mood]}${crown ? CROWN : ''}</g></svg>`;
}
/** The light a lit lantern gives. Put this once in any page that shows some. */
export const GLOW = '<svg width="0" height="0" style="position:absolute" aria-hidden="true"><radialGradient id="lantern-glow"><stop offset="0.35" stop-color="#ffd970" stop-opacity="0.75"/><stop offset="1" stop-color="#ffc63a" stop-opacity="0"/></radialGradient></svg>';
