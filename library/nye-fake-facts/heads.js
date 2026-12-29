// The guests at the ball: a round head behind a mask, drawn the same way on the big screen and the phones.
const MASK = 'M50 15C40 4 18 0 3 6c-3 17 5 39 23 41 12 1 17-11 24-13 7 2 12 14 24 13 18-2 26-24 23-41C82 0 60 4 50 15Z';
const EYE = 'M15 21c6-8 21-7 26 4-8 8-21 6-26-4Z';
const EYES = `<path d="${EYE}"/><path d="${EYE}" transform="matrix(-1 0 0 1 100 0)"/>`;

/** An svg string. mood: 'grin' (a liar), 'shrug' (one of our own fakes) or 'sun' (the truth). */
export const head = (mood = 'grin') => `<svg class="head" viewBox="0 0 100 100" aria-hidden="true">
  <g class="rays">${mood === 'sun' ? Array.from({ length: 12 }, (_, i) => `<path d="M44 12L50-6L56 12Z" transform="rotate(${i * 30} 50 50)"/>`).join('') : ''}</g>
  <circle class="skin" cx="50" cy="50" r="41"/>
  <g class="face"><circle cx="35" cy="43" r="6"/><circle cx="65" cy="43" r="6"/>
    <path d="${mood === 'shrug' ? 'M34 69H66' : 'M28 58Q50 86 72 58'}" fill="none" stroke-width="7" stroke-linecap="round"/></g>
  <g class="mask" transform="translate(-6 14) scale(1.12)"><path class="cloth" d="${MASK}"/><g class="holes">${EYES}</g></g>
</svg>`;

/** Just the mask, for the title, the hole in a sentence and the winner. */
export const mask = () => `<svg class="mask-only" viewBox="0 0 100 50" aria-hidden="true"><path class="cloth" d="${MASK}"/><g class="holes">${EYES}</g></svg>`;
