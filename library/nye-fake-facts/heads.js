// A plain black mask: for the title and the hole in a sentence. (The guests who wear them are in guests.js.)
const MASK = 'M50 15C40 4 18 0 3 6c-3 17 5 39 23 41 12 1 17-11 24-13 7 2 12 14 24 13 18-2 26-24 23-41C82 0 60 4 50 15Z';
const EYE = 'M15 21c6-8 21-7 26 4-8 8-21 6-26-4Z';
const EYES = `<path d="${EYE}"/><path d="${EYE}" transform="matrix(-1 0 0 1 100 0)"/>`;

/** An svg string. */
export const mask = () => `<svg class="mask-only" viewBox="0 0 100 50" aria-hidden="true"><path class="cloth" d="${MASK}"/><g class="holes">${EYES}</g></svg>`;
