// What's behind each quiz, in shades of its own ground, so that words stay easy to read in front of it. The picture is
// 1000 × 562 and stands on the bottom edge of the window.
// bottle: a hundred years of things in a shop window. cracker: the rooftops of the city. midnight: a fortune teller's sky.

const circle = (x, y, r, more = '') => `<circle cx="${x}" cy="${y}" r="${r}" ${more}/>`;
const rect = (x, y, w, h, r = 0, more = '') => `<rect x="${x}" y="${y}" width="${w}" height="${h}" rx="${r}" ${more}/>`;
const lines = d => `<path d="${d}" fill="none" stroke="var(--ground)" stroke-width="4" stroke-linecap="round" stroke-linejoin="round"/>`;
const at = (x, art, k = 1) => `<g transform="translate(${x} 524) scale(${k})">${art}</g>`;      // feet on the shelf, x at the middle

function window100(rand) {
  const things = [
    // gramophone, telephone, radio, television, robot, cassette player, computer, phone
    `<path d="M-46 0V-26H26V0Z"/><path d="M-6 -26V-52Q-6 -66 -22 -70L-16 -80Q8 -76 8 -52V-26Z"/><path d="M-20 -70Q-34 -92 -70 -96Q-64 -138 -20 -142Q24 -140 34 -108Q30 -86 -6 -74Z"/>${lines('M-22 -74Q-30 -104 -24 -138M-24 -74Q-46 -96 -62 -100M-18 -76Q-2 -100 28 -106')}`,
    `<path d="M-40 0Q-38 -34 -20 -46H20Q38 -34 40 0Z"/><path d="M-54 -46Q-56 -72 0 -72Q56 -72 54 -46L30 -44Q28 -56 0 -56Q-28 -56 -30 -44Z"/>${circle(0, -23, 15, 'fill="var(--ground)"')}${circle(0, -23, 6)}`,
    `<path d="M-52 0V-54Q-52 -92 0 -92Q52 -92 52 -54V0Z"/>${lines('M-32 -22V-56Q-32 -74 0 -74Q32 -74 32 -56V-22M-16 -22V-70M0 -22V-74M16 -22V-70')}${circle(-22, -10, 5, 'fill="var(--ground)"')}${circle(22, -10, 5, 'fill="var(--ground)"')}`,
    `${rect(-60, -96, 120, 80, 12)}<path d="M-40 -18L-50 0H-40L-28 -18ZM40 -18L50 0H40L28 -18Z"/><path d="M-3 -96L-32 -134M3 -96L30 -138" stroke="var(--deep)" stroke-width="5" stroke-linecap="round"/>${rect(-50, -86, 76, 60, 12, 'fill="var(--ground)"')}${circle(42, -72, 6, 'fill="var(--ground)"')}${circle(42, -52, 6, 'fill="var(--ground)"')}`,
    `${rect(-26, -58, 52, 44, 5)}${rect(-20, -92, 40, 30, 5)}${rect(-40, -54, 11, 32, 4)}${rect(29, -54, 11, 32, 4)}${rect(-20, -14, 14, 14, 2)}${rect(6, -14, 14, 14, 2)}<path d="M0 -92V-106" stroke="var(--deep)" stroke-width="5"/>${circle(0, -108, 5)}${circle(-9, -78, 5, 'fill="var(--ground)"')}${circle(9, -78, 5, 'fill="var(--ground)"')}${lines('M-12 -44H12M-12 -34H12')}`,
    `${rect(-66, -58, 132, 58, 8)}<path d="M-40 -58V-76H40V-58" fill="none" stroke="var(--deep)" stroke-width="7"/>${circle(-40, -26, 17, 'fill="var(--ground)"')}${circle(40, -26, 17, 'fill="var(--ground)"')}${circle(-40, -26, 7)}${circle(40, -26, 7)}${rect(-15, -40, 30, 18, 3, 'fill="var(--ground)"')}`,
    `${rect(-46, -92, 92, 68, 7)}${rect(-54, -20, 108, 20, 4)}<path d="M-18 -26H18V-18H-18Z"/>${rect(-37, -83, 74, 50, 4, 'fill="var(--ground)"')}${lines('M-44 -10H14M28 -10H44')}`,
    `${rect(-23, -92, 46, 92, 9)}${rect(-17, -80, 34, 62, 3, 'fill="var(--ground)"')}${circle(0, -9, 4, 'fill="var(--ground)"')}`,
  ];
  return `<path d="M0 524H1000V562H0Z"/><path d="M0 524H1000" stroke="var(--ground)" stroke-width="3"/>${things.map((t, i) => at(72 + i * 122.5, t, 0.86 + rand() * 0.1)).join('')}`;
}

function rooftops(rand) {
  const row = (base, low, high, wide, fill, windows) => {
    let x = -10, out = '';
    while (x < 1010) {
      const w = wide * (0.7 + rand() * 0.7), t = low + rand() * (high - low), y = base - t, kind = rand();
      out += rect(x, y, w + 1, t + 60);
      if (kind < 0.24) out += `<path d="M${x} ${y}L${x + w / 2} ${y - w * 0.42}L${x + w} ${y}Z"/>`;
      else if (kind < 0.4) out += `<path d="M${x + w * 0.28} ${y}V${y - 26}H${x + w * 0.28 + 26}V${y}ZM${x + w * 0.28 - 4} ${y - 26}L${x + w * 0.28 + 13} ${y - 40}L${x + w * 0.28 + 30} ${y - 26}Z"/>`;
      else if (kind < 0.52) out += `<path d="M${x + w / 2 - 2} ${y}V${y - 46}H${x + w / 2 + 2}V${y}Z"/>`;
      if (windows) for (let wx = x + 9; wx < x + w - 12; wx += 17) for (let wy = y + 13; wy < base + 30; wy += 23) if (rand() < 0.3) out += rect(wx, wy, 7, 11, 1, `fill="var(--gold)" fill-opacity="${(0.35 + rand() * 0.45).toFixed(2)}"`);
      x += w;
    }
    return `<g fill="${fill}">${out}</g>`;
  };
  const beam = (x, turn, cls) => `<path class="beam ${cls}" d="M${x} 540L${x - 62 + turn} 0H${x + 62 + turn}Z" fill="#fffaf0" fill-opacity="0.06"/>`;
  return `${beam(210, -60, 'a')}${beam(790, 60, 'b')}${row(520, 70, 170, 74, 'color-mix(in srgb, var(--ground) 45%, var(--deep))', false)}${row(540, 30, 104, 88, 'color-mix(in srgb, var(--deep) 82%, black)', true)}`;
}

function sky(rand) {
  const star = (x, y, r, o) => `<path d="M${x} ${y - r}Q${x + r * 0.16} ${y - r * 0.16} ${x + r} ${y}Q${x + r * 0.16} ${y + r * 0.16} ${x} ${y + r}Q${x - r * 0.16} ${y + r * 0.16} ${x - r} ${y}Q${x - r * 0.16} ${y - r * 0.16} ${x} ${y - r}Z" fill="#fffaf0" fill-opacity="${o}"/>`;
  const dust = Array.from({ length: 70 }, () => circle((rand() * 1000).toFixed(0), (rand() * 520).toFixed(0), (0.8 + rand() * 1.5).toFixed(1), `fill="#fffaf0" fill-opacity="${(0.12 + rand() * 0.3).toFixed(2)}"`)).join('');
  // two made-up constellations: a champagne glass and a question mark
  const figure = (pts, joins, x, y, k) => `<g transform="translate(${x} ${y}) scale(${k})"><path d="${joins.map(([a, b]) => `M${pts[a]}L${pts[b]}`).join('')}" stroke="#fffaf0" stroke-opacity="0.2" stroke-width="2" fill="none"/>${pts.map(([a, b]) => star(a, b, 7, 0.5)).join('')}</g>`;
  const glass = figure([[0, 0], [50, 0], [44, 44], [25, 62], [6, 44], [25, 104], [6, 112], [46, 112]], [[0, 1], [1, 2], [2, 3], [3, 4], [4, 0], [3, 5], [5, 6], [5, 7]], 905, 330, 1.1);
  const what = figure([[0, 18], [18, 0], [44, 6], [50, 30], [28, 52], [28, 74], [28, 100]], [[0, 1], [1, 2], [2, 3], [3, 4], [4, 5]], 28, 372, 1);
  // her wheel, half sunk below the edge
  const wheel = `<g class="wheel"><g fill="none" stroke="var(--deep)">${[150, 196, 214].map((r, i) => circle(500, 590, r, `stroke-width="${[4, 4, 10][i]}"`)).join('')}${Array.from({ length: 24 }, (_, i) => `<path d="M500 ${590 - 196}V${590 - 150}" stroke-width="4" transform="rotate(${i * 15} 500 590)"/>`).join('')}</g>${Array.from({ length: 12 }, (_, i) => `<g transform="rotate(${i * 30 + 7.5} 500 590)">${i % 3 ? circle(500, 590 - 173, 7, 'fill="var(--deep)"') : `<path d="M506 ${590 - 187}A15 15 0 1 0 506 ${590 - 159}A12 12 0 1 1 506 ${590 - 187}Z" fill="var(--deep)"/>`}</g>`).join('')}</g>`;
  return `${dust}${wheel}${glass}${what}`;
}

export const scene = (theme, rand) => `<svg viewBox="0 0 1000 562" preserveAspectRatio="xMidYMax slice" fill="var(--deep)" aria-hidden="true">${{ bottle: window100, cracker: rooftops, midnight: sky }[theme](rand)}</svg>`;
