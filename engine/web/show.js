// The show between two games, on the projector: the party's standings, and sometimes a
// highlight from earlier. The server decides when and what (director.js startShow,
// scoreboard.js planShow) and sends it as state.show = { id, startedAt, endsAt, beats };
// each beat is a page that stays up for `seconds`.
//
// Quiet on purpose: still pages, one fade between them, no sound. Which page is up comes
// from the server's clock, so every screen is in step and one that reloads joins in where
// the others are. It covers the piece that just ended, and stays until the next is ready.
const FADE_MS = 600;          // as in show.css

// now(): the server's clock
export function initShow({ el, now }) {
  let show = null;
  let pages = [];
  let timer = 0;
  let closing = 0;
  document.fonts.load('600 40px "Bodoni Moda"');   // before they're needed
  document.fonts.load('500 40px Jost');

  function play(next) {
    if (show?.id === next.id && !closing) return;
    clearTimeout(closing);
    closing = 0;
    show = next;
    pages = next.beats.map(b => (b.type === 'podium' ? standings(b) : highlight(b, now())));
    el.replaceChildren(...pages);
    el.classList.remove('hidden');
    pages.forEach(fitNames);
    el.offsetWidth;           // it fades in from here
    el.classList.add('on');
    clearInterval(timer);
    timer = setInterval(turn, 100);
    turn();
  }

  function turn() {
    const up = beatAt(show, now());
    pages.forEach((p, i) => p.classList.toggle('on', i === up));
  }

  function hide() {
    if (!show || closing) return;
    clearInterval(timer);
    el.classList.remove('on');
    closing = setTimeout(() => {
      closing = 0;
      show = null;
      el.classList.add('hidden');
      el.replaceChildren();
    }, FADE_MS);
  }

  return { play, hide, get on() { return !!show; } };
}

function h(tag, cls, ...kids) {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  e.append(...kids);
  return e;
}

// ---- the standings -------------------------------------------------------------------
function standings({ rows, more = 0 }) {
  const leaders = rows.filter(r => r.rank === 1).length;
  const news = rows.some(r => r.gained !== r.points);        // the first time, what they gained is all they have
  const list = h('div', 'rows', ...rows.map(r => h('div', r.rank === 1 ? 'row first' : 'row',
    h('span', 'rank', String(r.rank)), h('span', 'name', r.name),
    h('span', 'gained', news && r.gained > 0 ? `+${r.gained}` : ''), h('span', 'points', r.points.toLocaleString('en-US')))));
  const page = h('div', `page standings${rows.length <= 4 ? ' few' : ''}${leaders <= 2 && leaders < rows.length ? ' led' : ''}`, h('h2', '', 'Party points'), list);
  if (more) page.append(h('p', 'more', `and ${more} more`));
  return page;
}
// A long name gets a little smaller before it loses its end.
function fitNames(page) {
  for (const n of page.querySelectorAll('.name')) {
    for (let size = 1; size > 0.5 && n.scrollWidth > n.clientWidth; size -= 0.05) n.style.fontSize = `${size - 0.05}em`;
  }
}

// ---- a highlight ---------------------------------------------------------------------
function highlight(b, at) {
  const line = h('p', b.text.length > 100 ? 'line longest' : b.text.length > 55 ? 'line long' : 'line', b.text);
  const page = h('div', `page highlight${b.image ? ' pictured' : ''}`, h('h2', '', 'Remember this?'));
  if (b.image) {
    const img = h('img');
    img.alt = '';
    img.onerror = () => { img.remove(); page.classList.remove('pictured'); };
    img.src = b.image;
    page.append(img);
  } else if (b.emoji) page.append(h('div', 'emoji', b.emoji));
  page.append(line);
  const who = unnamed(b);
  if (who.length) page.append(h('p', 'whose', listed(who)));
  page.append(h('p', 'when', `${ago(b, at)}, in ${b.title}`));
  return page;
}

// ---- what the pages say ----------------------------------------------------------------
/** Which beat is up at `at`. The last one stays until the show is hidden. */
export function beatAt({ startedAt, beats }, at) {
  let left = (at - startedAt) / 1000;
  for (let i = 0; i < beats.length - 1; i++) if ((left -= beats[i].seconds) < 0) return i;
  return beats.length - 1;
}
/** Who a highlight is about, if its line doesn't name any of them. */
export function unnamed({ text, players }) {
  const has = name => new RegExp(`(?<![\\p{L}\\p{N}])${name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}(?![\\p{L}\\p{N}])`, 'iu').test(text);
  const names = players.map(p => p.name);
  return names.some(has) ? [] : names;
}
export const listed = names => (names.length < 2 ? names.join('') : `${names.slice(0, -1).join(', ')} and ${names.at(-1)}`);
export function ago(b, at) {
  const mins = Math.round((at - b.at) / 60000);
  if (!b.tonight) return new Date(b.at).toLocaleDateString('en-US', { day: 'numeric', month: 'long' });
  return mins < 2 ? 'Just now' : mins < 60 ? `${mins} minutes ago` : mins < 90 ? 'An hour ago' : `${Math.round(mins / 60)} hours ago`;
}
