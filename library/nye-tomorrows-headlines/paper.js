// A front page: the nameplate in gold leaf, the headline with somebody's ending set large, a news photo and small print.
import { photo } from './look.js';

export function h(tag, cls = '', ...kids) {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  e.append(...kids);
  return e;
}
export const u = n => `calc(var(--u) * ${+n.toFixed(3)})`;
/** A name with its gem. */
export function who(c, cls = '') {
  const e = h('span', `who ${cls}`, c.name);
  e.style.setProperty('--c', c.color);
  return e;
}

/** The headline in three pieces. Quote marks and commas that touch the hole go with the ending. */
export function pieces(x, ending) {
  const open = x.before.match(/[“"‘]$/)?.[0] ?? '', close = x.after.match(/^[”"’.,;:!?]+/)?.[0] ?? '';
  return [x.before.slice(0, x.before.length - open.length).trim(), open + ending + close, x.after.slice(close.length).trim()];
}

// Robert Burns, 1788.
const SONG = 'Should auld acquaintance be forgot, and never brought to mind? Should auld acquaintance be forgot, and auld lang syne? For auld lang syne, my jo, for auld lang syne, we’ll tak’ a cup o’ kindness yet, for auld lang syne. And surely ye’ll be your pint-stoup, and surely I’ll be mine, and we’ll tak’ a cup o’ kindness yet, for auld lang syne. We twa hae run about the braes, and pou’d the gowans fine; but we’ve wander’d mony a weary fit, sin’ auld lang syne. We twa hae paidl’d in the burn, frae morning sun till dine; but seas between us braid hae roar’d, sin’ auld lang syne. And there’s a hand, my trusty fiere, and gie’s a hand o’ thine, and we’ll tak’ a right gude-willie waught, for auld lang syne. ';
export const smallPrint = (cls = '', times = 3) => h('div', `print ${cls}`, SONG.repeat(times));

/** x: a headline from headlines.json. ending: null leaves a blank line. */
export function paper(x, ending, { name, date }) {
  const el = h('div', 'paper', h('div', 'mast', h('span', '', name)), h('div', 'dateline', h('span', '', x.section), h('span', '', date)), h('div', 'story', h('div', 'copy')),
    h('div', 'fold', smallPrint(), h('div', 'pic'), smallPrint('second')), h('div', 'foot', h('div', 'by'), h('div', 'tally')), h('div', 'shade'));
  el.x = x;
  setEnding(el, ending);
  return el;
}
export function setEnding(el, ending) {
  const [before, words, after] = pieces(el.x, ending ?? '');
  el.querySelector('.copy').replaceChildren(h('div', 'setup', before), ending === null ? h('div', 'blank') : h('div', 'ending', words), ...(after ? [h('div', 'setup', after)] : []));
}
/** Sets the ending as large as the page allows (max, in u), then prints the photo into what's left. Call it once the paper is on the page.
 *  The ending is the joke, so it must be clearly bigger than its setup: when it's long, the photo goes, then the setup shrinks. */
export function setType(el, max) {
  const story = el.querySelector('.story'), copy = el.querySelector('.copy'), ending = copy.querySelector('.ending'), pic = el.querySelector('.pic'), px = parseFloat(getComputedStyle(el).fontSize) / 1.5;
  const fits = size => { copy.style.setProperty('--big', u(size)); return copy.offsetHeight <= story.clientHeight + 1 && copy.scrollWidth <= copy.clientWidth + 1; };
  const largest = () => { if (fits(max)) return max; let lo = 1.6, hi = max; while (hi - lo > 0.06) { const mid = (lo + hi) / 2; if (fits(mid)) lo = mid; else hi = mid; } return fits(lo) ? lo : 0; };
  el.classList.remove('full'); copy.style.removeProperty('--setup');
  if (ending) {
    const setup = parseFloat(getComputedStyle(copy.firstChild).fontSize) / px, good = k => largest() >= setup * k * 1.42;
    if (!good(1)) {
      el.classList.add('full');
      for (const k of [1, 0.9, 0.82, 0.74]) { copy.style.setProperty('--setup', u(setup * k)); if (good(k)) break; }
      if (!largest()) ending.style.overflowWrap = 'anywhere';
    }
  }
  pic.style.flexBasis = ''; pic.style.flexBasis = `${Math.min(pic.offsetWidth, pic.offsetHeight * 1.9)}px`;      // never a letterbox
  const { clientWidth: w, clientHeight: t } = pic;
  if (w > 8 && t > 8) pic.replaceChildren(photo(el.x.photo, w, t, Math.round(w / (px * 0.24))));
}
