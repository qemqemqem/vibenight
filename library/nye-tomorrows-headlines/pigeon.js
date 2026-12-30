// Everybody in this game is a city pigeon in their own color. Drawn here for the big screen and the phones alike, as an svg
// string: the feathers take their color from the CSS variable --c, and birds.css moves the parts.
// The bird faces right in a 150 × 140 box, its feet on y 134.

const INK = '#14131f', BEAK = '#ffab3d', FOOT = '#ff7a9e';
const line = (d, w = 5.5, extra = '') => `<path d="${d}" fill="none" stroke="${INK}" stroke-width="${w}" stroke-linecap="round" stroke-linejoin="round" ${extra}/>`;
const shape = (d, fill = 'var(--c)', w = 5.5) => `<path d="${d}" fill="${fill}" stroke="${INK}" stroke-width="${w}" stroke-linecap="round" stroke-linejoin="round"/>`;

// ---- the head, around (106, 32) ----
const eye = (x, r, px, py, pr) => `<g class="eye"><circle cx="${x}" cy="26" r="${r}" fill="#fff" stroke="${INK}" stroke-width="5"/><circle cx="${x + px}" cy="${26 + py}" r="${pr}" fill="${INK}"/></g>`;
const eyes = (px = 2, py = 1, r = 11.5, pr = 5.4) => eye(95, r, px, py, pr) + eye(119, r, px, py, pr);
const lids = d => `<path d="${d}" fill="var(--c)" stroke="${INK}" stroke-width="4.5" stroke-linejoin="round"/>`;
const shut = '<path d="M121 35Q138 31 149 45Q135 50 121 47Z" fill="#ffab3d" stroke="#14131f" stroke-width="5" stroke-linejoin="round"/>';
const open = '<path d="M119 44L138 60Q126 64 116 54Z" fill="#ff7a9e" stroke="#14131f" stroke-width="5" stroke-linejoin="round"/><path d="M120 33Q138 26 150 38Q136 46 119 46Z" fill="#ffab3d" stroke="#14131f" stroke-width="5" stroke-linejoin="round"/>';
const drops = '<g class="drops"><path d="M74 6Q84 20 74 24Q64 20 74 6Z" fill="#bfeaff" stroke="#14131f" stroke-width="3.5"/><path d="M142 2Q151 15 142 19Q133 15 142 2Z" fill="#bfeaff" stroke="#14131f" stroke-width="3.5"/></g>';
const MOODS = {
  idle: eyes() + shut,
  look: eyes(4, -4) + shut,                                             // up at the posters
  type: eyes(3, 5) + shut,
  proud: line('M84 30Q95 14 106 30') + line('M109 30Q120 14 130 30') + open,
  panic: eyes(1, 0, 14, 3.6) + open + drops,
  wow: eyes(2, 0, 14, 5) + open,
  sad: eyes(2, 5) + lids('M83 24Q95 10 107 18L107 24Z') + lids('M108 18Q119 10 131 24L108 24Z') + shut,
  sly: eyes(-6, 0) + lids('M83 24A12 12 0 0 1 107 24Z') + lids('M107 24A12 12 0 0 1 131 24Z') + shut,
};

// ---- what a pigeon wears and carries ----
const HAT = `<g class="hat">${shape('M74 14Q106 -2 138 10Q120 20 74 14Z', '#5a3b2e')}${shape('M84 9Q82 -22 98 -20Q108 -14 118 -22Q130 -20 128 5Q106 0 84 9Z', '#8a5a42')}${line('M84 4Q106 -5 128 1', 6)}
  <g transform="rotate(-14 90 -8)"><rect x="78" y="-22" width="30" height="19" fill="#fff" stroke="${INK}" stroke-width="4"/><path d="M83 -15H103M83 -9H97" stroke="${INK}" stroke-width="3.5"/></g></g>`;
const CROWN = `<g class="hat">${shape('M82 10L76 -24L93 -10L106 -32L119 -10L136 -24L130 10Q106 2 82 10Z', '#fff06a')}<circle cx="106" cy="-2" r="4.5" fill="#ff4f93"/></g>`;
const VISOR = `<g class="hat">${line('M84 14Q106 4 129 13', 8)}${shape('M96 12Q122 4 148 20Q124 26 96 18Z', '#3fbf7f')}</g>`;
const HATS = { press: HAT, crown: CROWN, visor: VISOR };
/** The copy, in the beak. */
const COPY = `<g class="copy" transform="rotate(8 136 60)"><rect x="112" y="46" width="44" height="54" fill="#fff" stroke="${INK}" stroke-width="5"/><path d="M121 59H147M121 70H147M121 81H138" stroke="${INK}" stroke-width="4.5"/></g>`;
const TYPEWRITER = `<g class="writer"><g class="paper"><rect x="72" y="62" width="52" height="36" fill="#fff" stroke="${INK}" stroke-width="5"/><path d="M81 74H115M81 84H104" stroke="${INK}" stroke-width="4"/></g>
  <rect x="54" y="92" width="88" height="13" rx="4" fill="${INK}"/><circle cx="52" cy="98" r="6" fill="#fff" stroke="${INK}" stroke-width="4"/>${shape('M56 136L64 104H132L140 136Z', 'var(--desk, #ff9fc6)')}
  <g fill="#fff" stroke="${INK}" stroke-width="3">${[0, 1, 2, 3, 4].map(i => `<circle cx="${74 + i * 12}" cy="114" r="4.6"/>`).join('')}${[0, 1, 2, 3, 4, 5].map(i => `<circle cx="${68 + i * 12}" cy="126" r="4.6"/>`).join('')}</g></g>`;

const TAIL = shape('M40 84L6 92L2 104L10 111L44 108Z') + line('M12 101L38 97', 4);
const BODY = 'M27 90C27 70 46 60 64 60C78 60 88 57 92 50Q108 44 124 50C123 56 123 60 123 68C122 98 102 119 72 119C44 119 27 108 27 90Z';
const LEGS = `<g class="legs">${line('M62 116V131', 7)}${line('M82 116V131', 7)}${line('M49 134L62 131L75 135', 8)}${line('M69 134L82 131L95 135', 8)}
  <path d="M62 116V131M82 116V131M49 134L62 131L75 135M69 134L82 131L95 135" fill="none" stroke="${FOOT}" stroke-width="3.6" stroke-linecap="round"/></g>`;
const WING = 'M38 80C52 68 80 70 92 82C90 104 62 112 38 103C26 101 16 104 9 100C24 97 34 92 38 80Z';
const shade = d => `<path d="${d}" fill="${INK}" fill-opacity="0.14"/>`;
const dots = `<g fill="${INK}" fill-opacity="0.3">${[[104, 104, 3], [94, 110, 3.4], [83, 113, 3.6], [71, 114, 3.6], [59, 112, 3.4], [112, 95, 2.6], [102, 94, 2.4], [92, 101, 2.6], [117, 84, 2.2], [48, 110, 3]].map(([x, y, r]) => `<circle cx="${x}" cy="${y}" r="${r}"/>`).join('')}</g>`;
const ruff = `<path d="M92 50Q108 60 124 51Q122 60 123 69Q102 78 80 58Q88 56 92 50Z" fill="#ff4f93" fill-opacity="0.55"/><path d="M83 56Q102 70 123 62" fill="none" stroke="#0f9f99" stroke-width="5"/>`;
const up = 'M42 82C20 62 10 34 16 4C27 9 34 13 40 11C48 16 55 20 61 20C77 34 87 58 86 80Z', down = 'M46 72C30 84 20 106 26 132C36 126 42 124 48 126C56 118 64 116 72 116C86 104 94 90 92 74Z';

/** mood: a key of MOODS. hat: press, crown or visor. holds: 'copy' or 'writer'. */
export function pigeon({ mood = 'idle', hat = '', holds = '' } = {}) {
  return `<svg class="pigeon ${mood}" viewBox="0 0 150 140" aria-hidden="true"><g class="all">
    <g class="far"><g class="up">${shape('M66 70C62 44 72 18 90 4C98 24 104 50 100 74Z')}</g></g>${LEGS}${TAIL}
    ${shape(BODY)}${dots}${ruff}${line(BODY)}
    <g class="head"><circle cx="107" cy="31" r="25" fill="var(--c)" stroke="${INK}" stroke-width="5.5"/>${MOODS[mood]}${holds === 'copy' ? COPY : ''}${HATS[hat] ?? ''}</g>
    <g class="fold">${shape(WING)}${shade(WING)}${line('M52 78Q62 90 55 105', 7)}${line('M68 77Q78 90 71 105', 7)}</g>
    <g class="flap"><g class="up">${shape(up)}${line('M34 62Q28 42 29 24M51 62Q48 46 49 32', 4)}</g><g class="down">${shape(down)}${line('M44 90Q38 104 38 116M60 88Q56 100 56 110', 4)}</g></g>
  </g>${holds === 'writer' ? TYPEWRITER : ''}</svg>`;
}
