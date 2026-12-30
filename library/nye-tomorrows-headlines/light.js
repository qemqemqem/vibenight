// The light show for this game: the night city from nye-gala, and flashbulbs.
import { gala } from '/library/nye-gala/gala.js';
import { bulb } from './sound.js';

export const g = await gala({ scene: 'rooftop' });
const still = matchMedia('(prefers-reduced-motion: reduce)').matches;
const wide = () => innerWidth / g.uPx(), tall = () => innerHeight / g.uPx();
const settle = () => g.set({ horizon: tall() - 4.5 });
settle(); addEventListener('resize', settle);

/** Quiet enough to read over, or the city at full brightness. */
export const quiet = (seconds = 1) => g.to({ dim: 0.55, searchlights: 0.3 }, seconds);
export const bright = (seconds = 0.8) => g.to({ dim: 0.12, searchlights: 1 }, seconds);
/** The ball, over a point in u, or up and away. */
export const ballOut = (seconds = 1.2) => g.ball.to({ y: -14 }, seconds);

// Flicker can hurt people, and three flashes a second is the limit. Every flash on this screen goes through here, so there are never more than two.
const GAP = 520;
let last = -Infinity, turn = 0;
/** A flashbulb goes off at the edge of the room, and the papers catch the light. at: a place in u instead. */
export function pop(power = 1, at = null) {
  if (still || performance.now() - last < GAP) return;
  last = performance.now();
  const left = turn++ % 2 === 0, x = Math.random() * 5;
  at ??= { x: left ? x : wide() - x, y: tall() * (0.3 + Math.random() * 0.6) };
  g.glow(at, 2.6 * power, 'white', 7, 0.45);
  g.sparks(at, { count: 26 * power, speed: 11, c: 'white' });
  g.flash(0.3 * power);
  for (const e of document.querySelectorAll('.shade')) e.animate([{ opacity: 0 }, { opacity: 1 }], { duration: 650, easing: 'ease-in' });
  bulb(power);
}
/** Several, one after another. */
export function pops(n, power = 1) { for (let i = 0; i < n; i++) setTimeout(pop, i * (GAP + 15), power); }
