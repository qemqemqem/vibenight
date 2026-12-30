// The guests at the ball, drawn here for the big screen and the phones alike. guest() is an svg string: a head, a ruff and
// some shoulders in a player's color (the CSS variable --c), a mask over it or not, and a nose that a liar should
// worry about. guests.css moves the parts. The picture is 140 × 150, and the shoulders are cut off by its lower edge.

const INK = '#2c0c12', IVORY = '#fff3d9', GOLD = '#ffc52e', RED = '#d23a1c', LIP = '#7a1424';
const line = (d, w = 5, more = '') => `<path d="${d}" fill="none" stroke="${INK}" stroke-width="${w}" stroke-linecap="round" stroke-linejoin="round" ${more}/>`;
const shape = (d, fill, w = 5, more = '') => `<path d="${d}" fill="${fill}" stroke="${INK}" stroke-width="${w}" stroke-linejoin="round" stroke-linecap="round" ${more}/>`;
const eye = (x, px, py, r = 8.5) => `<g class="eye"><circle cx="${x}" cy="62" r="${r}" fill="#fff" stroke="${INK}" stroke-width="3.6"/><circle cx="${x + px}" cy="${62 + py}" r="${r * 0.46}" fill="${INK}"/></g>`;
const eyes = (px = 0, py = 0, r = 8.5) => eye(54, px, py, r) + eye(86, px, py, r);
const happy = line('M45 65Q54 52 63 65', 5.5) + line('M77 65Q86 52 95 65', 5.5);
const grin = `<path d="M46 82Q70 90 94 82Q92 108 70 108Q48 108 46 82Z" fill="${LIP}" stroke="${INK}" stroke-width="5" stroke-linejoin="round"/><path d="M51 86.500Q70 92 89 86.500L87 92.500Q70 98 53 92.500Z" fill="#fff"/><path d="M58 103Q70 94 82 103Q76 107 70 107Q64 107 58 103Z" fill="#f0736a"/>`;
const NOSE = shape('M66 68Q62 80 70 81Q79 81 75 68', 'var(--c)', 4.5);
const FACES = {
  // telling a lie and looking anywhere but at you
  sly: line('M44 50L62 53', 5) + line('M78 52Q87 44 96 49', 5) + eyes(4, 1) + NOSE + line('M54 93Q72 101 88 88', 5.5),
  think: line('M45 48Q54 42 62 48', 5) + line('M78 46Q87 40 95 47', 5) + eyes(2.5, -4) + NOSE + line('M58 95Q64 89 70 95T82 95', 5.5),
  laugh: happy + NOSE + grin,
  shock: line('M44 44Q53 36 62 43', 5) + line('M78 43Q87 36 96 44', 5) + eyes(0, 0, 11) + NOSE + `<ellipse class="gape" cx="70" cy="98" rx="9.500" ry="11.500" fill="${LIP}" stroke="${INK}" stroke-width="5"/>`,
  // watching their own nose, which the points screen draws
  nosy: line('M46 47Q55 41 63 47', 5) + line('M78 47Q87 41 96 47', 5) + eyes(4.5, 3) + line('M56 98Q66 103 78 97', 5.5),
  sad: line('M43 52L61 45', 5) + line('M97 52L79 45', 5) + eyes(0, 4) + NOSE + line('M55 100Q70 87 85 100', 5.5),
  hush: line('M45 49Q54 44 62 50', 5) + line('M78 50Q87 44 95 49', 5) + eyes(-3, 0) + NOSE + `<ellipse cx="70" cy="95" rx="6" ry="5" fill="${LIP}" stroke="${INK}" stroke-width="4"/>` + shape('M64 122V92Q64 86 70 86Q76 86 76 92V108Q90 104 94 112Q98 128 86 134H68Q62 130 64 122Z', IVORY, 4.5) + line('M77 116H90', 3.5),
};
// Seven ways to dress up, so that a row of guests isn't a row of twins.
const HATS = [
  shape('M44 31L41 -4Q70 -12 99 -4L96 31Z', INK, 5) + `<path d="M43 17Q70 25 97 17L96 28Q70 36 44 28Z" fill="${RED}"/>` + shape('M26 33Q70 20 114 33Q112 42 70 38Q28 42 26 33Z', INK, 5),
  shape('M30 48Q22 12 56 16Q62 -4 84 10Q116 8 110 48Q92 26 70 30Q48 26 30 48Z', '#fff8ec') + line('M48 26Q42 32 47 38M92 24Q99 31 94 38M70 14Q64 20 69 25', 4),
  shape('M33 44Q34 18 70 17Q106 18 107 44Q88 30 70 30Q52 30 33 44Z', INK) + shape('M96 24Q104 -14 128 -10Q136 10 104 28Z', GOLD, 4.5) + line('M101 22Q112 6 123 -3', 3.5) + `<circle cx="98" cy="26" r="6.500" fill="${RED}" stroke="${INK}" stroke-width="4"/>`,
  shape('M52 20Q56 -8 84 -2Q100 12 86 24Z', '#5b2410') + shape('M31 50Q28 16 70 17Q112 16 109 50Q98 30 70 31Q42 30 31 50Z', '#5b2410') + shape('M60 18L46 6V30ZM60 18L74 6V30Z', '#33c1b1', 4),
  shape('M35 40Q28 24 38 20Q36 6 52 10Q60 -4 72 6Q88 -4 94 10Q108 8 104 22Q114 28 105 40Q88 27 70 28Q52 27 35 40Z', '#e8792b') + line('M52 18Q50 24 55 26M84 16Q90 20 87 25', 4),
  shape('M37 46Q14 46 6 18Q8 4 22 8Q42 8 56 26Z', '#33c1b1') + shape('M103 46Q126 46 134 18Q132 4 118 8Q98 8 84 26Z', RED) + shape('M35 45Q46 2 70 -8Q94 2 105 45Q88 28 70 29Q52 28 35 45Z', '#33c1b1') + shape('M70 -8Q94 2 105 45Q88 28 70 29Z', RED) + [[8, 16], [132, 16], [70, -10]].map(([x, y]) => `<circle cx="${x}" cy="${y}" r="7" fill="${GOLD}" stroke="${INK}" stroke-width="4"/>`).join(''),
  shape('M36 42Q20 44 18 28Q30 30 34 22Q44 6 70 9Q96 6 106 22Q110 30 122 28Q120 44 104 42Q88 27 70 28Q52 27 36 42Z', INK) + `<g fill="#ff8fb1" stroke="${INK}" stroke-width="4"><path d="M88 22q-10-12 2-14q6-8 11 2q11 2 4 11q-2 10-17 1Z"/></g><circle cx="96" cy="15" r="3.500" fill="${GOLD}"/>`,
];
const CROWN = shape('M38 32L31 -8L52 9L70 -16L88 9L109 -8L102 32Q70 21 38 32Z', GOLD) + `<path d="M64 14l6-8 6 8-6 8Z" fill="${RED}"/>`;
const MASK = 'M50 15C40 4 18 0 3 6c-3 17 5 39 23 41 12 1 17-11 24-13 7 2 12 14 24 13 18-2 26-24 23-41C82 0 60 4 50 15Z';
const HOLE = 'M15 21c6-8 21-7 26 4-8 8-21 6-26-4Z';
/** The mask on its stick, with somebody's eyes moving behind it. */
const veil = cloth => `<g class="mask"><path d="M118 66L128 146" stroke="${INK}" stroke-width="10" stroke-linecap="round"/><path d="M118 66L128 146" stroke="${GOLD}" stroke-width="4.500" stroke-linecap="round"/>
  <g transform="translate(18 40) scale(1.04)"><path d="${MASK}" fill="${cloth}" stroke="${INK}" stroke-width="4.500" stroke-linejoin="round"/><g fill="${IVORY}"><path d="${HOLE}"/><path d="${HOLE}" transform="matrix(-1 0 0 1 100 0)"/></g><g class="look" fill="${INK}"><circle cx="28" cy="23" r="5"/><circle cx="72" cy="23" r="5"/></g><path d="M50 21l4 5-4 5-4-5Z" fill="${GOLD}"/></g>
  <path d="M114 128q-8-8 2-13q14-5 20 3q4 12-5 18q-12 3-17-8Z" fill="${IVORY}" stroke="${INK}" stroke-width="4.500"/><path d="M118 122q8-3 14-1M119 129q8-3 13-1" stroke="${INK}" stroke-width="3" fill="none" stroke-linecap="round"/></g>`;
const ruff = Array.from({ length: 9 }, (_, i) => { const a = Math.PI * (0.06 + 0.11 * i); return `<circle cx="${(70 + Math.cos(a) * 40).toFixed(1)}" cy="${(103 + Math.sin(a) * 15).toFixed(1)}" r="11"/>`; }).join('');
const body = (coat, shade) => shape('M12 156Q14 124 44 116H96Q126 124 128 156Z', coat) + shade + `<g fill="${IVORY}" stroke="${INK}" stroke-width="4.500">${ruff}</g><ellipse cx="70" cy="106" rx="38" ry="13" fill="${IVORY}"/>`;

/** mood: a key of FACES. masked: true to hide behind a mask. look: which outfit (any whole number).
 *  secret: true for somebody whose name isn't out yet: a dark cloak that is the same for everybody. */
export function guest({ mood = 'sly', masked = false, look = 0, crown = false, secret = false } = {}) {
  if (secret) return `<svg class="guest secret" viewBox="0 0 140 150" aria-hidden="true"><g class="all">
    ${shape('M6 156Q8 118 40 104L30 60Q40 26 70 26Q100 26 110 60L100 104Q132 118 134 156Z', '#4a1620')}${shape('M6 156Q8 122 38 108Q52 122 70 122Q88 122 102 108Q132 122 134 156Z', INK)}${line('M58 122L52 150M82 122L88 150', 4, `style="stroke:#6d2433"`)}<circle cx="70" cy="122" r="6.500" fill="${GOLD}" stroke="${INK}" stroke-width="4"/>
    ${shape('M42 46Q70 34 98 46Q104 74 92 88Q90 112 70 114Q50 112 48 88Q36 74 42 46Z', IVORY)}<g fill="${INK}"><path d="M48 66Q58 54 66 67Q56 74 48 66Z"/><path d="M92 66Q82 54 74 67Q84 74 92 66Z"/></g><g class="look" fill="${IVORY}"><circle cx="58" cy="65" r="2.600"/><circle cx="83" cy="65" r="2.600"/></g>${line('M67 72L60 90Q70 96 80 90L73 72', 4)}${line('M56 102Q70 98 84 102', 4)}<path d="M52 88l6 4M88 88l-6 4" stroke="${RED}" stroke-width="4" stroke-linecap="round"/>
    ${shape('M6 40Q26 40 34 22Q48 2 70 4Q92 2 106 22Q114 40 134 40Q118 60 96 50Q70 40 44 50Q22 60 6 40Z', INK)}${line('M18 44Q36 46 46 40Q70 30 94 40Q104 46 122 44', 4, `style="stroke:${GOLD}"`)}</g></svg>`;
  return `<svg class="guest ${mood}${masked ? ' masked' : ''}" viewBox="0 0 140 150" aria-hidden="true"><g class="all">
    ${body('var(--c)', `<path d="M58 118L70 156L82 118Z" fill="${IVORY}" stroke="${INK}" stroke-width="4"/><path d="M12 156Q14 124 44 116L58 118L66 156Z" fill="${INK}" fill-opacity="0.22"/>`)}
    <g class="head"><path d="M36 60Q34 24 70 24Q106 24 104 60Q104 108 70 110Q36 108 36 60Z" fill="var(--c)" stroke="${INK}" stroke-width="5"/><path d="M36 60Q36 106 70 110Q104 108 104 62Q98 92 70 94Q46 92 36 60Z" fill="${INK}" fill-opacity="0.12"/>
    <g class="face">${FACES[mood]}</g>${crown ? CROWN : HATS[((look % HATS.length) + HATS.length) % HATS.length]}</g>
    ${masked ? veil(INK) : ''}</g></svg>`;
}
/** Which outfit somebody wears: their color decides, so that their phone and the big screen agree and the first seven all differ. */
const COLORS = ['#ff5d5d', '#4dabff', '#ffd23f', '#4ce08a', '#c77dff', '#ff9f43', '#00d2d3', '#ff6bcb', '#a3e635', '#f8fafc', '#fb7185', '#38bdf8'];   // vn.palette
export const lookOf = color => Math.max(0, COLORS.indexOf(String(color).toLowerCase())) % HATS.length;
/** The truth is nobody's: it's a sun. */
export const sun = () => `<svg class="guest sun" viewBox="0 0 140 150" aria-hidden="true"><g class="all"><g class="rays">${Array.from({ length: 12 }, (_, i) => shape('M60 22L70 -6L80 22Z', i % 2 ? '#ff9d2e' : '#ffe07a', 4, `transform="rotate(${i * 30} 70 72)"`)).join('')}</g><circle cx="70" cy="72" r="46" fill="${GOLD}" stroke="${INK}" stroke-width="5"/><circle cx="44" cy="84" r="8" fill="#ff8f4a"/><circle cx="96" cy="84" r="8" fill="#ff8f4a"/>${happy}${grin}</g></svg>`;
