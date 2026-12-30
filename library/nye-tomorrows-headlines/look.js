// What the big screen and the phones share: the papers' names, what people can throw, and news photos made of dots.
export const PAPERS = ['The Morning After', 'The Daily Fizz', 'The Evening Cork', 'The Weekly Nap'];
export const INK = '#120e08', IVORY = '#f8f3e7';
export const TOSS = ['😂', '🍅', '👏', '🔥', '💀', '🥂'];

/** An emoji printed as a halftone, lit from behind like something caught by a flashbulb. w × h in CSS px; dots across the picture. */
export function photo(emoji, w, h, dots = 80) {
  const n = 240, m = Math.round((n * h) / w), src = document.createElement('canvas'), out = document.createElement('canvas'), scale = 2, size = Math.min(n, m) * 0.74;
  src.width = n; src.height = m;
  const s = src.getContext('2d', { willReadFrequently: true }), x = n / 2, y = m * 0.5, light = s.createRadialGradient(x, y * 0.9, 0, x, y, Math.max(n, m) * 0.66);
  light.addColorStop(0, '#6e6e6e'); light.addColorStop(0.55, '#4a4a4a'); light.addColorStop(1, '#141414');
  s.fillStyle = light; s.fillRect(0, 0, n, m);
  const floor = s.createLinearGradient(0, m * 0.74, 0, m);
  floor.addColorStop(0, 'rgba(0, 0, 0, 0)'); floor.addColorStop(1, 'rgba(0, 0, 0, 0.7)');
  s.fillStyle = floor; s.fillRect(0, m * 0.74, n, m);
  // The emoji in grays, its lightest part white and its darkest still lighter than the night behind it.
  const cut = document.createElement('canvas'), e = ((cut.width = n), (cut.height = m), cut.getContext('2d', { willReadFrequently: true }));
  e.font = `${size}px "Noto Color Emoji", "Apple Color Emoji", "Segoe UI Emoji", sans-serif`;
  e.textAlign = 'center'; e.textBaseline = 'middle';
  e.fillText(emoji, x, y + size * 0.05);
  const px = e.getImageData(0, 0, n, m), d = px.data, gray = i => 0.3 * d[i] + 0.59 * d[i + 1] + 0.11 * d[i + 2];
  let lo = 255, hi = 1;
  for (let i = 0; i < d.length; i += 4) if (d[i + 3] > 200) { lo = Math.min(lo, gray(i)); hi = Math.max(hi, gray(i)); }
  for (let i = 0; i < d.length; i += 4) d[i] = d[i + 1] = d[i + 2] = 105 + 150 * Math.min(1, Math.max(0, (gray(i) - lo) / Math.max(40, hi - lo))) ** 0.8;
  e.putImageData(px, 0, 0);
  s.shadowColor = '#ffffff'; s.shadowBlur = size * 0.16;
  s.drawImage(cut, 0, 0);
  const { data } = s.getImageData(0, 0, n, m), W = (out.width = Math.round(w * scale)), H = (out.height = Math.round(h * scale)), c = out.getContext('2d'), step = W / dots, k = Math.SQRT1_2, reach = Math.ceil((W + H) / step);
  out.style.cssText = 'display:block;width:100%;height:100%';
  c.fillStyle = INK;
  for (let i = -reach; i < reach; i++) for (let j = -reach; j < reach; j++) {      // the grid is turned 45 degrees
    const a = W / 2 + (i - j) * step * k, b = H / 2 + (i + j) * step * k;
    if (a < -step || b < -step || a > W + step || b > H + step) continue;
    const at = (Math.min(m - 1, Math.max(0, Math.floor((b / H) * m))) * n + Math.min(n - 1, Math.max(0, Math.floor((a / W) * n)))) * 4, lum = (0.3 * data[at] + 0.59 * data[at + 1] + 0.11 * data[at + 2]) / 255;
    c.beginPath();
    c.arc(a, b, step * 0.72 * Math.sqrt(Math.min(1, 0.03 + 1.02 * (1 - lum) ** 1.15)), 0, 7);
    c.fill();
  }
  return out;
}
