// The flock: one pigeon for every player, on the big screen from the lobby to the points. They fly from screen to screen,
// so whoever you were at the typewriter is who buys a paper on the stand. Positions are in stage units (100 × 56.25), at the feet.
import { pigeon } from './pigeon.js';

const STRAY = '#9fb0b8', TALL = 140 / 150, FEET = 134 / 140;
const u = n => `calc(var(--u) * ${+n.toFixed(3)})`;

export class Bird {
  /** layer: the element the flock lives in. It starts out of sight, on either side. */
  constructor(layer, name = '', color = STRAY, side = 1) {
    this.layer = layer;
    Object.assign(this, { x: side > 0 ? 107 : -7, y: 18, size: 5, z: 1, shown: '', flip: false, air: null });
    this.el = document.createElement('div');
    this.el.className = 'bird';
    this.turn = document.createElement('div');
    this.tag = document.createElement('span');
    this.el.append(this.turn, this.tag);
    this.el.style.setProperty('--d', `${(-(name.length * 0.7 + color.charCodeAt(2) * 0.13 + color.charCodeAt(4) * 0.31) % 4).toFixed(2)}s`);
    this.dress(name, color);
    this.look({});
    this.put();
    layer.append(this.el);
  }
  dress(name, color) { this.tag.textContent = name; this.el.style.setProperty('--c', color); }
  /** What it's wearing, holding and feeling: see pigeon.js. flip: facing left. */
  look({ mood = 'idle', hat = '', holds = '', flip = this.flip, desk = '' }) {
    const key = [mood, hat, holds].join();
    this.flip = flip;
    if (!this.air) this.face(flip);
    if (desk) this.el.style.setProperty('--desk', desk);
    if (key === this.shown) return this;
    this.shown = key;
    this.turn.innerHTML = pigeon({ mood, hat, holds });
    return this;
  }
  face(left) { this.turn.style.transform = left ? 'scaleX(-1)' : ''; }
  put() {
    const h = this.size * TALL;
    Object.assign(this.el.style, { left: u(this.x - this.size / 2), top: u(this.y - h * FEET), width: u(this.size), height: u(h), zIndex: this.z });
  }
  /** Fly there. It's already in the right place for layout; the flight is only how it looks. */
  to(x, y, size = this.size, { delay = 0, z = 1, ms = 0 } = {}) {
    const far = Math.hypot(x - this.x, y - this.y);
    if (far < 0.2 && Math.abs(size - this.size) < 0.1) { this.z = z; this.el.style.zIndex = z; return this; }
    const a = this.layer.getBoundingClientRect(), r = this.el.getBoundingClientRect(), px = a.width / 100;
    this.air?.cancel();
    Object.assign(this, { x, y, size, z });
    this.el.classList.remove('perched');
    this.put();
    const dx = r.left - a.left - (x - size / 2) * px, dy = r.top - a.top - (y - size * TALL * FEET) * px, k = r.width / (size * px), lift = Math.min(9, 1.5 + far * 0.16) * px;
    const at = (p, up) => `translate(${(dx * (1 - p)).toFixed(1)}px, ${(dy * (1 - p) - up * lift).toFixed(1)}px) scale(${(k + (1 - k) * p).toFixed(3)})`;
    const time = ms || Math.min(950, 330 + far * 9), left = dx > 0;
    const trip = this.air = this.el.animate([{ transform: at(0, 0) }, { transform: at(0.22, 0.75), offset: 0.25 }, { transform: at(0.55, 1), offset: 0.55 }, { transform: at(0.86, 0.6), offset: 0.82 }, { transform: 'none' }], { duration: time, delay, fill: 'backwards', easing: 'linear' });
    clearTimeout(this.off);
    this.off = setTimeout(() => { if (this.air !== trip) return; this.face(left); this.el.classList.add('fly'); }, delay);
    trip.onfinish = () => { this.air = null; this.el.classList.remove('fly'); this.face(this.flip); };
    return this;
  }
  /** Up in the air for a moment: something just landed next to it. */
  startle(delay = 0) {
    if (this.air) return;
    setTimeout(() => {
      if (this.air) return;
      this.el.classList.add('fly');
      this.turn.animate([{ translate: '0 0' }, { translate: `0 ${u(-2.6)}`, offset: 0.4 }, { translate: '0 0' }], { duration: 380, easing: 'ease-out' }).onfinish = () => { if (!this.air) this.el.classList.remove('fly'); };
    }, delay);
  }
  /** Standing on something that just went up a little. */
  rise(by, ms = 180) { this.y -= by; this.el.style.setProperty('--rise', `${ms}ms`); this.el.classList.add('perched'); this.put(); }
  /** Its name, for a few seconds. */
  introduce() { this.el.classList.add('named'); clearTimeout(this.named); this.named = setTimeout(() => this.el.classList.remove('named'), 2800); }
  leave() { this.to(this.x < 50 ? -9 : 109, 12, this.size, { ms: 900 }); setTimeout(() => this.el.remove(), 950); }
}
