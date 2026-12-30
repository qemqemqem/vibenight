// Crayon lettering, and the doodles in the sky.

const TAU = Math.PI * 2;
const dice = seed => { let a = seed * 7919 + 13; return () => { a = (a * 48271) % 2147483647; return a / 2147483647; }; };

/** Specks of paper that wax doesn't reach, as a tile. */
let specks = null;
function grain() {
  if (specks) return specks;
  const c = document.createElement('canvas'), g = c.getContext('2d'), rnd = dice(5);
  c.width = c.height = 256;
  for (let i = 0; i < 1500; i++) { g.fillStyle = `rgba(0, 0, 0, ${0.25 + rnd() * 0.6})`; g.beginPath(); g.ellipse(rnd() * 256, rnd() * 256, 0.5 + rnd() * 1.6, 0.4 + rnd() * 0.8, -0.9, 0, TAU); g.fill(); }
  return (specks = c);
}

/**
 * Lettering that gets colored in, back and forth, like a coloring book.
 * lines: text; size, lead, pad, w: in u; u: CSS px per u. Returns the canvas with draw(k), which colors in the first k (0..1)
 * and returns where the crayon is, in u from the canvas's top left.
 */
export function waxText(lines, { size, u, w, lead = 0.96, pad = 1.5, colors = ['#c9923a', '#e3b45c', '#f0cd84', '#ffe9b8'], under = '#d9a64c', edge = '#050507', align = 'left', step = size * 0.055, seed = 1 }) {
  const dpr = Math.min(2, devicePixelRatio || 1), s = u * dpr, high = size * lead * lines.length + size * 0.32 + pad * 2;
  const make = () => { const c = document.createElement('canvas'); c.width = Math.round(w * s); c.height = Math.round(high * s); const g = c.getContext('2d'); g.scale(s, s); g.lineJoin = g.lineCap = 'round'; return [c, g]; };
  const [canvas, out] = make(), [mask, m] = make(), [wax, g] = make(), rnd = dice(seed), path = [];
  // The words are set at their real size: a small font scaled up would come out badly spaced.
  const write = (c, how, t, x, y) => { c.save(); c.setTransform(1, 0, 0, 1, x * s, y * s); c.font = `400 ${size * s}px Shrikhand, serif`; c.wordSpacing = `${size * s * 0.09}px`; c.lineWidth *= s; c[how](t, 0, 0); const long = c.measureText(t).width / s; c.restore(); return long; };
  m.fillStyle = '#000';
  const at = lines.map((t, i) => {
    const long = write(canvas.getContext('2d'), 'fillText', t, 0, 0), x = align === 'center' ? (w - long) / 2 : pad, y = pad + size * (0.92 + i * lead);
    write(m, 'fillText', t, x, y);
    for (let k = 0; x + k * step < x + long + size * 0.25; k++) {
      const up = k % 2 === i % 2, r = () => (rnd() - 0.5) * size * 0.09;
      path.push([x + k * step + (up ? size * 0.16 : -size * 0.06) + r() * 0.4, y + (up ? -size * 0.86 : size * 0.3) + r()]);
    }
    return [t, x, y];
  });
  Object.assign(canvas.style, { width: `${w * u}px`, height: `${high * u}px` });
  let done = 0;
  canvas.draw = k => {
    const upto = k * (path.length - 1), last = Math.floor(upto), f = upto - last;
    while (done < last) { g.strokeStyle = colors[Math.floor(rnd() * colors.length)]; g.lineWidth = step * (1.15 + rnd() * 0.75); g.globalAlpha = 0.86; g.beginPath(); g.moveTo(...path[done]); g.lineTo(...path[done + 1]); g.stroke(); done++; }
    const a = path[last], b = path[Math.min(path.length - 1, last + 1)], tip = [a[0] + (b[0] - a[0]) * f, a[1] + (b[1] - a[1]) * f];
    out.clearRect(0, 0, w, high);
    out.globalCompositeOperation = 'source-over';
    out.save(); out.setTransform(1, 0, 0, 1, 0, 0); out.drawImage(wax, 0, 0); out.restore();
    if (k < 1) { out.strokeStyle = under; out.lineWidth = step * 1.4; out.globalAlpha = 0.86; out.beginPath(); out.moveTo(...a); out.lineTo(...tip); out.stroke(); }
    // a paler coat below, so that the words read from across the room
    out.globalCompositeOperation = 'destination-over'; out.globalAlpha = 0.66 * k; out.fillStyle = under;
    for (const l of at) write(out, 'fillText', ...l);
    out.globalAlpha = 1;
    out.globalCompositeOperation = 'destination-in';
    out.save(); out.setTransform(1, 0, 0, 1, 0, 0); out.drawImage(mask, 0, 0);
    out.globalCompositeOperation = 'destination-out'; out.globalAlpha = 0.5; out.fillStyle = out.createPattern(grain(), 'repeat'); out.scale(dpr, dpr); out.fillRect(0, 0, w * u, high * u);
    out.restore();
    out.globalCompositeOperation = 'destination-over'; out.strokeStyle = edge; out.lineWidth = size * 0.05;
    for (const [t, x, y] of at) { write(out, 'strokeText', t, x, y); write(out, 'strokeText', t, x + size * 0.012, y + size * 0.03); }
    out.globalCompositeOperation = 'source-over';
    return tip;
  };
  return canvas;
}

// Things people draw when they're waiting, each about 100 × 100.
const DOODLES = [
  'M50 8L61 38L93 39L67 58L77 90L50 71L23 90L33 58L7 39L39 38Z',                                                          // a star
  'M50 50Q56 42 62 50Q66 64 50 66Q30 64 32 46Q36 26 56 28Q82 32 80 56Q76 84 46 84Q14 80 14 48',                          // a spiral
  'M30 50A20 20 0 1 0 70 50A20 20 0 1 0 30 50M50 8V22M50 78V92M8 50H22M78 50H92M20 20L30 30M70 70L80 80M80 20L70 30M30 70L20 80', // the sun
  'M18 48V90H82V48M8 52L50 14L92 52M42 90V66H58V90M26 58H36V68H26ZM66 58H76V68H66Z',                                       // a house
  'M22 40L18 12L38 26Q50 22 62 26L82 12L78 40Q88 76 50 80Q12 76 22 40M38 48V52M62 48V52M46 60L50 64L54 60M2 54L22 56M4 68L23 63M98 54L78 56M96 68L77 63', // a cat
  'M50 6Q72 28 68 66H32Q28 28 50 6M42 38A8 8 0 1 0 58 38A8 8 0 1 0 42 38M32 48L16 72L32 66M68 48L84 72L68 66M42 74L50 94L58 74', // a rocket
  'M18 90V56H82V90ZM18 68Q26 78 34 68T50 68T66 68T82 68M34 56V38M50 56V38M66 56V38M34 30V26M50 30V26M66 30V26',             // a cake
  'M28 10H72Q74 46 50 48Q26 46 28 10M50 48V86M32 90H68M34 24H66M44 34V36M56 30V32',                                       // a glass
  'M50 50V12M50 50L77 23M50 50H88M50 50L77 77M50 50V88M50 50L23 77M50 50H12M50 50L23 23M50 4V3M83 17L84 16M97 50H98M17 83L16 84', // fireworks
  'M50 88Q2 52 18 26Q36 6 50 32Q64 6 82 26Q98 52 50 88',                                                                 // a heart
  'M14 54Q30 24 66 42L88 26V76L66 62Q34 82 14 54M32 48V50M44 40Q52 52 44 66',                                              // a fish
  'M12 78L6 30L30 52L50 16L70 52L94 30L88 78ZM14 88H86',                                                                 // a crown
  'M22 70Q4 68 10 50Q18 38 32 44Q38 20 60 26Q78 32 76 48Q96 48 92 64Q88 72 78 70Z',                                        // a cloud
  'M58 6L24 54H48L38 94L78 40H54Z',                                                                                     // lightning
];
/** An svg of doodles all over a w × h sky (in u), like constellations. They keep to a loose grid so that none overlap. */
export function doodles(w = 140, h = 80, cell = 13) {
  const rnd = dice(9);
  let out = '', last = [];
  for (let row = 0; row * cell < h; row++) for (let col = 0; col * cell < w; col++) {
    let k; do k = Math.floor(rnd() * DOODLES.length); while (last.includes(k));
    last = [k, ...last].slice(0, 5);
    const s = (cell * (0.42 + rnd() * 0.16)) / 100, x = (col + 0.5 + (row % 2) * 0.5 + (rnd() - 0.5) * 0.3) * cell, y = (row + 0.5 + (rnd() - 0.5) * 0.3) * cell;
    out += `<g transform="translate(${x.toFixed(2)} ${y.toFixed(2)}) rotate(${((rnd() - 0.5) * 40).toFixed(0)}) scale(${s.toFixed(4)}) translate(-50 -50)"><path d="${DOODLES[k]}"/><path d="${DOODLES[k]}" transform="translate(1.5 1) rotate(1.4 50 50)" opacity="0.6"/></g>`;
  }
  return `<svg viewBox="0 0 ${w} ${h}" preserveAspectRatio="xMidYMid slice" fill="none" stroke-width="5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${out}</svg>`;
}
