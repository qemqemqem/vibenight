// What the big screen and the phones share: the four rival papers, and news photos made of dots.
export const PAPERS = [
  { name: 'The Morning After', bg: '#fff06a' },
  { name: 'The Daily Fizz', bg: '#ff9fc6' },
  { name: 'The Evening Cork', bg: '#ffffff' },
  { name: 'The Weekly Nap', bg: '#ffab3d' },
];
export const INK = '#14131f';
export const PLATE = '#ff9fc6';       // the second ink in the photos
export const TOSS = ['😂', '🍅', '👏', '🔥', '💀', '🥂'];

/** An emoji printed as a coarse halftone, the way a newspaper prints a photo. size in CSS px; dots across the picture.
 *  plate: a second ink under the dots, printed a little out of line. */
export function photo(emoji, size, dots = 40, { ink = INK, plate = '' } = {}) {
  const n = 160, src = document.createElement('canvas'), out = document.createElement('canvas'), scale = 2;
  src.width = src.height = n;
  const s = src.getContext('2d', { willReadFrequently: true });
  s.font = `${n * 0.78}px "Noto Color Emoji", "Apple Color Emoji", "Segoe UI Emoji", sans-serif`;
  s.textAlign = 'center';
  s.textBaseline = 'middle';
  s.fillText(emoji, n / 2, n * 0.54);
  const { data } = s.getImageData(0, 0, n, n);
  out.width = out.height = Math.round(size * scale);
  out.style.width = out.style.height = '100%';
  const c = out.getContext('2d'), W = out.width, step = W / dots, k = Math.SQRT1_2;
  if (plate) {
    s.globalCompositeOperation = 'source-in';
    s.fillStyle = plate;
    s.fillRect(0, 0, n, n);
    c.drawImage(src, W * 0.022, W * 0.016, W, W);
  }
  c.fillStyle = ink;
  // A grid turned 45 degrees, with a light screen of small dots where there is no picture.
  for (let i = -dots; i < dots * 2; i++) for (let j = -dots; j < dots * 2; j++) {
    const x = W / 2 + (i - j) * step * k, y = W / 2 + (i + j - dots) * step * k;
    if (x < -step || y < -step || x > W + step || y > W + step) continue;
    const px = Math.floor((x / W) * n), py = Math.floor((y / W) * n);
    let dark = 0.07;
    if (px >= 0 && py >= 0 && px < n && py < n) {
      const at = (py * n + px) * 4, a = data[at + 3] / 255, lum = (0.3 * data[at] + 0.59 * data[at + 1] + 0.11 * data[at + 2]) / 255;
      dark += a * (0.2 + 0.85 * (1 - lum) ** 0.8);
    }
    c.beginPath();
    c.arc(x, y, step * 0.62 * Math.sqrt(Math.min(1, dark)), 0, 7);
    c.fill();
  }
  return out;
}
