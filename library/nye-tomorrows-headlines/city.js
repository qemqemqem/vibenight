// The street behind the newsstand: a print of a city in December 2027, in two inks. 1 unit is 1% of the stage's width.
const FAR = '#0f8f8a', NEAR = '#0b7573', LIT = '#fff06a', W = 200, H = 40;

/** One row of buildings: { x, w, h } along the whole width. */
function row(rand, low, high, wide) {
  const out = [];
  for (let x = -2; x < W;) { const w = wide * (0.7 + rand() * 0.8), h = low + rand() * (high - low); out.push({ x, w, h }); x += w; }
  return out;
}
const box = ({ x, w, h }) => `M${x.toFixed(2)} ${H}V${(H - h).toFixed(2)}H${(x + w + 0.05).toFixed(2)}V${H}Z`;

function roof({ x, w, h }, kind) {
  const y = H - h, c = x + w / 2, f = n => n.toFixed(2);
  if (kind === 0) return `<path d="M${f(c - 1.5)} ${f(y)}V${f(y - 1.6)}M${f(c + 1.5)} ${f(y)}V${f(y - 1.6)}" stroke="${NEAR}" stroke-width="0.35"/><path d="M${f(c - 1.9)} ${f(y - 1.4)}V${f(y - 4)}L${f(c)} ${f(y - 5.6)}L${f(c + 1.9)} ${f(y - 4)}V${f(y - 1.4)}Z" fill="${NEAR}"/>`;      // a water tower
  if (kind === 1) return `<path d="M${f(c)} ${f(y)}V${f(y - 5)}M${f(c - 1)} ${f(y - 3.4)}H${f(c + 1)}M${f(c - 0.7)} ${f(y - 4.3)}H${f(c + 0.7)}" stroke="${NEAR}" stroke-width="0.32" fill="none"/>`;       // an aerial
  if (kind === 2) return `<path d="M${f(x + w * 0.2)} ${f(y)}V${f(y - 1.7)}H${f(x + w * 0.55)}V${f(y)}Z" fill="${NEAR}"/>`;      // the way out onto the roof
  return `<path d="M${f(x)} ${f(y)}L${f(c)} ${f(y - 2.6)}L${f(x + w)} ${f(y)}Z" fill="${NEAR}"/>`;
}
function windows(rand, { x, w, h }) {
  let lit = '', dark = '';
  const n = Math.max(1, Math.floor((w - 1.2) / 1.9)), gap = (w - n * 1.0) / (n + 1);
  for (let y = H - h + 1.7; y < H - 2.4; y += 2.9) for (let i = 0; i < n; i++) {
    const d = `M${(x + gap + i * (1 + gap)).toFixed(2)} ${y.toFixed(2)}h1v1.5h-1Z`;
    if (rand() < 0.16) lit += d; else dark += d;
  }
  return `<path d="${dark}" fill="#0f8f8a" fill-opacity="0.55"/><path d="${lit}" fill="${LIT}"/>`;
}

export function city(rand) {
  const far = row(rand, 11, 27, 8.5), near = row(rand, 6, 17, 11);
  // haze: a screen of dots that thins out on the way up
  const haze = Array.from({ length: 13 }, (_, i) => `<path d="M${i % 2 ? 0.9 : 0} ${(38 - i * 1.8 - 6).toFixed(2)}H${W}" stroke="${FAR}" stroke-width="${(1.5 - i * 0.1).toFixed(2)}" stroke-linecap="round" stroke-dasharray="0 1.8"/>`).join('');
  return `<svg class="city" viewBox="0 0 ${W} ${H}" aria-hidden="true">${haze}<path d="${far.map(box).join('')}" fill="${FAR}"/>
    ${near.map((b, i) => roof(b, i % 5)).join('')}<path d="${near.map(box).join('')}" fill="${NEAR}"/>${near.map(b => windows(rand, b)).join('')}</svg>`;
}
