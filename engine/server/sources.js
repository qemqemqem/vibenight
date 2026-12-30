// Facts that pieces have given, each with the pages that back it up (vn.source()).
// Phones show the current one under "Now playing", and all of them in a list, so
// anyone curious or skeptical can look a fact up, then or later in the night.
import { namedLinks } from '../sdk/source-link.js';

export const MAX_SOURCES = 100;
const MAX_LINKS = 3;

const isWeb = u => { try { return new URL(u).protocol === 'https:'; } catch { return false; } };

/** What a piece sent, checked: { text, links: [{ url, site }] } or null. */
export function cleanSource(raw) {
  if (!raw || typeof raw !== 'object' || typeof raw.text !== 'string' || !Array.isArray(raw.urls)) return null;
  const text = raw.text.replace(/\s+/g, ' ').trim().slice(0, 300);
  const urls = raw.urls.filter(u => typeof u === 'string' && u.length <= 1000 && isWeb(u)).slice(0, MAX_LINKS);
  return text && urls.length ? { text, links: namedLinks(urls) } : null;
}

/** The list with one more at the front. A fact that's given again moves up instead of repeating. */
export const withSource = (list, s) => [s, ...list.filter(x => x.text !== s.text)].slice(0, MAX_SOURCES);
