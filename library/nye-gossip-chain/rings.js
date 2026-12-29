// Paper-chain links: loops of colored paper, each through the next.
export const TINTS = ['#ffe15a', '#ff9f87', '#94efc0', '#9cdcff', '#ffb4dc'];   // the strips that sentences are written on
export const PLAIN = ['#fff8ee', '#7a4fd6'];                                      // links that aren't anybody's

/** A color mixed toward dark plum: the inside of a paper loop. */
export function shade(hex, k = 0.38) {
  const n = parseInt(hex.slice(1), 16), dark = [37, 16, 74];
  return `rgb(${[n >> 16, (n >> 8) & 255, n & 255].map((v, i) => Math.round(v + (dark[i] - v) * k)).join(',')})`;
}

// Two loops cross twice. The left one is on top at the upper crossing and the right one at the lower, so they interlock:
// that's the upper halves drawn from right to left, then the lower halves from left to right.
/** Draw a row of links. Each is { x, y, rx, ry, color, open: 0..1, tilt }. An open one is a strip that's still to be glued. */
export function drawLinks(ctx, links) {
  const half = (l, lower) => {
    const gap = (l.open ?? 0) * 1.15;
    ctx.save();
    ctx.translate(l.x, l.y);
    ctx.rotate(l.tilt ?? 0);
    ctx.lineWidth = l.ry * 0.58;
    ctx.lineCap = 'butt';
    ctx.strokeStyle = lower ? l.color : shade(l.color);
    const arc = (a, b) => { ctx.beginPath(); ctx.ellipse(0, 0, l.rx, l.ry, 0, a, b); ctx.stroke(); };
    if (lower) arc(-0.03, Math.PI + 0.03);
    else if (gap < 0.01) arc(Math.PI, Math.PI * 2);
    else { arc(Math.PI, Math.PI * 1.5 - gap); arc(Math.PI * 1.5 + gap, Math.PI * 2); }
    ctx.restore();
  };
  for (let i = links.length - 1; i >= 0; i--) half(links[i], false);
  for (const l of links) half(l, true);
}

/** The same, as an SVG picture: a few links in these colors. */
export function linksSvg(colors, { rx = 30, ry = 18, step = 38 } = {}) {
  const w = ry * 0.58, W = step * (colors.length - 1) + 2 * rx + w, H = 2 * ry + w, y = H / 2;
  const x = i => rx + w / 2 + i * step, half = (i, lower) => `<path d="M${x(i) - rx} ${y}A${rx} ${ry} 0 0 ${lower ? 0 : 1} ${x(i) + rx} ${y}" fill="none" stroke-width="${w}" stroke="${lower ? colors[i] : shade(colors[i])}"/>`;
  return `<svg class="loops" viewBox="0 0 ${W} ${H}" aria-hidden="true">${colors.map((_, i) => half(colors.length - 1 - i, false)).join('')}${colors.map((_, i) => half(i, true)).join('')}</svg>`;
}
