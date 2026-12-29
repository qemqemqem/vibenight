// The show between two games, on the projector: the podium (show-podium.js), and
// sometimes a highlight from earlier (show-memory.js). The server decides when and what
// (director.js startShow, scoreboard.js planShow) and sends it as
// state.show = { id, startedAt, endsAt, beats }; each beat lasts `seconds`.
//
// Every frame is drawn from the server's clock alone, so every screen is in step and one
// that reloads joins in where the others are. It covers the piece that just ended, and
// stays up, dancing, until the next one is ready.
import { INK, boil, clamp, easeBoth, sketch, oval } from './ink.js';
import { podium } from './show-podium.js';
import { memory } from './show-memory.js';
import { showSounds } from './show-sound.js';

const TITLES = ['Remember this?', 'Let’s go back to this', 'Never forget'];
const WIPE = 0.55;            // seconds to open over what was there, and to close again
const MAX_PIXELS = 2560;      // across: sharp enough for a 4K screen, and a quarter of the work

// now(): the server's clock; loudness(): 0..1, this screen's volume (0 when muted)
export function initShow({ el, now, loudness }) {
  const canvas = el.querySelector('canvas');
  const ctx = canvas.getContext('2d');
  const sound = showSounds(loudness);
  const calm = matchMedia('(prefers-reduced-motion: reduce)').matches;   // no shaking, no flash, still outlines
  let show = null;
  let scenes = [];
  let heard = new Set();
  let leaving = 0;            // since when it has been closing
  let raf = 0;
  let size = 1;               // of the canvas: smaller where the screen can't keep up
  let pace = 1 / 60;          // seconds a frame takes, smoothed
  let last = 0;
  document.fonts.load('900 40px "Titan One"', 'aşÿ');   // both files, before they're needed

  function play(next) {
    if (show?.id === next.id && !leaving) return;
    show = next;
    leaving = 0;
    size = Math.min(1, size * 1.25);   // it may only have been a bad moment
    heard = new Set();
    let from = 0;
    scenes = next.beats.map(b => {
      const scene = b.type === 'podium' ? podium(b) : memory(b, { now: now(), title: TITLES[next.id % TITLES.length] });
      const at = from;
      from += b.seconds;
      return { ...scene, from: at };
    });
    el.classList.remove('hidden');
    cancelAnimationFrame(raf);
    raf = requestAnimationFrame(frame);
  }

  function hide() {
    if (show && !leaving) leaving = performance.now();
  }

  function frame() {
    const closing = leaving ? (performance.now() - leaving) / 1000 / WIPE : 0;
    if (closing >= 1) {
      show = null;
      leaving = 0;
      el.classList.add('hidden');
      return;
    }
    raf = requestAnimationFrame(frame);
    const t = Math.max(0, (now() - show.startedAt) / 1000);
    const i = Math.max(0, scenes.findLastIndex(s => t >= s.from));
    cue(scenes[i], t - scenes[i].from);

    keepUp();
    const k = Math.min(devicePixelRatio, MAX_PIXELS / innerWidth) * size;
    const [w, h] = [Math.round(innerWidth * k), Math.round(innerHeight * k)];
    if (canvas.width !== w || canvas.height !== h) Object.assign(canvas, { width: w, height: h });
    // the scenes are drawn as 1920 × 1080, in the middle; `view` is all that shows
    const fit = Math.min(w / 1920, h / 1080);
    const [x, y] = [(w - 1920 * fit) / 2, (h - 1080 * fit) / 2];
    const view = { x0: -x / fit, y0: -y / fit, x1: 1920 + x / fit, y1: 1080 + y / fit, calm };
    const home = () => ctx.setTransform(fit, 0, 0, fit, x, y);
    boil(calm ? 0 : t);
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.clearRect(0, 0, w, h);
    home();

    const local = t - scenes[i].from;
    const opening = clamp(local / WIPE);
    if (opening < 1 && i) scenes[i - 1].draw(ctx, t - scenes[i - 1].from, view);
    ctx.save();
    const edge = opening < 1 ? hole(view, opening) : null;
    if (edge) { ctx.save(); edge.enter(); ctx.clip(edge.path); home(); }
    scenes[i].draw(ctx, local, view);
    if (edge) { ctx.restore(); edge.rim(); }
    ctx.restore();
    if (leaving) {
      const out = hole(view, closing);
      ctx.save();
      out.enter();
      ctx.globalCompositeOperation = 'destination-out';
      ctx.fill(out.path);
      ctx.restore();
      out.rim();
    }
  }

  // under about 30 frames a second it draws fewer pixels, down to half as many across
  function keepUp() {
    const at = performance.now();
    if (at - last < 500) pace += ((at - last) / 1000 - pace) * 0.06;
    last = at;
    if (pace > 1 / 30 && size > 0.5) { size = Math.max(0.5, size * 0.8); pace = 1 / 60; }
  }

  // a wobbly hole in the middle, 0 → the whole window
  function hole(view, k) {
    const r = (Math.hypot(view.x1 - view.x0, view.y1 - view.y0) / 2) * 1.06 * easeBoth(k);
    const path = sketch(oval(100, 100, 14), 2.2);
    const enter = () => { ctx.translate(960, 540); ctx.scale(Math.max(r, 0.1) / 100, Math.max(r, 0.1) / 100); };
    return { path, enter, rim() { ctx.save(); enter(); ctx.lineWidth = Math.min(6, 2600 / Math.max(r, 1)); ctx.strokeStyle = INK; ctx.stroke(path); ctx.restore(); } };
  }

  // sounds, as the clock passes them; one that was missed by more than a moment stays silent
  function cue(scene, t) {
    scene.cues.forEach((c, i) => {
      const key = `${scene.from}/${i}`;
      if (t < c[0] || heard.has(key)) return;
      heard.add(key);
      if (t - c[0] < 0.3) sound(...c.slice(1));
    });
  }

  return { play, hide, get on() { return !!show; } };
}
