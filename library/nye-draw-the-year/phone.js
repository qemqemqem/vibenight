// Draw the Year on a phone: pick a prompt, draw it, then give out three stars.
// The big screen (main.js) says which page to show with vn.phoneState; this page sends:
//   { t: 'hi' }                    just (re)loaded: send me my state again, its countdown is out of date
//   { t: 'face', d }               the lobby's warm-up drawing
//   { t: 'pick', r, text }         what I'm drawing in round r
//   { t: 'ink' | 'done', r, d }    my drawing so far, or finished (ink.js packs it)
//   { t: 'more', r }               not finished after all
//   { t: 'stars', r, v }           all my stars: { drawing id: how many }
import vnc from '/sdk/controller.js';
import { INK, COLOR_NAMES, ERASER, PENS, FILL, MAX_POINTS, pack, unpack, thin, simplify, countPoints, paint, paintSheet } from './ink.js';
import { STARS, monthNames } from './rules.js';
import { crayon, peek } from './crayon.js';
import { doodles } from './wax.js';

const $ = s => document.querySelector(s);
const h = (tag, cls = '', ...kids) => { const e = document.createElement(tag); if (cls) e.className = cls; e.append(...kids); return e; };
const plural = (n, word, words = `${word}s`) => `${n} ${n === 1 ? word : words}`;
const ordinal = n => n + (n % 100 > 10 && n % 100 < 14 ? 'th' : ['th', 'st', 'nd', 'rd'][n % 10] ?? 'th');
const dpr = Math.min(3, devicePixelRatio || 1);
const star = color => {
  const t = document.createElement('template');
  t.innerHTML = `<svg class="star" viewBox="0 0 100 100" aria-hidden="true"><path fill="${color}" d="M50 6 62 37 95 39 69 60 78 93 50 74 22 93 31 60 5 39 38 37Z"/></svg>`;
  return t.content.firstChild;
};

let S = { s: 'lobby' };       // the big screen's latest word
let ballot = null;            // { r, items: [{ id, n, text, d }] }: this round's drawings
let deadline = 0;             // when the time runs out, on this phone's clock
let me = '#ffc93c';

function show(id) { for (const v of document.querySelectorAll('section')) v.hidden = v.id !== id; if (id !== 'v-vote') closeZoom(); }

// ---- the drawing -----------------------------------------------------------------------
// Strokes are kept in this tab until the next round, so a reload doesn't lose them.
const playId = new URLSearchParams(location.search).get('play') ?? 'local';
let round = 0;                // whose strokes these are; 0 is the lobby's warm-up
let strokes = [], live = null, finger = null, dirty = false;
let color = 0, pen = 1;
let picked = null;            // our choice, until the big screen confirms it
const key = () => `draw-the-year:${playId}:${round}`;
const save = () => { try { sessionStorage.setItem(key(), pack(strokes)); } catch { /* private mode: a reload starts the drawing again */ } };
function openRound(r) {
  if (r === round) return;
  round = r;
  live = finger = picked = null;
  let kept = null;
  try { kept = sessionStorage.getItem(key()); } catch { /* as above */ }
  strokes = unpack(kept) ?? [];
  dirty = strokes.length > 0;
}

const pad = $('#pad'), base = document.createElement('canvas');   // base: the finished strokes, so a long drawing stays quick
function repaint() { paintSheet(base, strokes); refresh(); }
let queued = false;
function refresh() {
  if (queued) return;
  queued = true;
  requestAnimationFrame(() => {
    queued = false;
    const ctx = pad.getContext('2d');
    ctx.drawImage(base, 0, 0);
    if (live) paint(ctx, [live], pad.width);
  });
}
function fit() {
  const b = $('#board').getBoundingClientRect(), side = Math.floor(Math.min(b.width, b.height));
  if (side < 40) return;
  pad.style.width = pad.style.height = `${side}px`;
  if (pad.width === Math.round(side * dpr)) return;
  pad.width = pad.height = base.width = base.height = Math.round(side * dpr);
  repaint();
}
new ResizeObserver(fit).observe($('#board'));

function addPoint(e) {
  const r = pad.getBoundingClientRect(), to = (v, lo, size) => Math.max(0, Math.min(1000, Math.round((v - lo) / size * 1000)));
  const x = to(e.clientX, r.left, r.width), y = to(e.clientY, r.top, r.height);
  if (live.length > 2 && Math.hypot(x - live.at(-2), y - live.at(-1)) < 3) return;
  live.push(x, y);
}
// A stroke may start a little way off the paper: that's how people fill a sky right to its edges.
const MARGIN = 28;
let startedOff = false;
$('#v-draw').addEventListener('pointerdown', e => {
  if (finger !== null || e.target.closest('button')) return;
  const r = pad.getBoundingClientRect(), off = Math.max(r.left - e.clientX, e.clientX - r.right, r.top - e.clientY, e.clientY - r.bottom);
  if (off > MARGIN) return;
  startedOff = off > 0;
  e.preventDefault();
  finger = e.pointerId;
  pad.setPointerCapture(finger);
  $('#tip').hidden = true;
  live = [color, pen];
  addPoint(e);
  refresh();
});
pad.addEventListener('pointermove', e => {
  if (e.pointerId !== finger) return;
  const all = e.getCoalescedEvents?.() ?? [];
  for (const p of all.length ? all : [e]) addPoint(p);
  refresh();
});
function lift(e) {
  if (e && e.pointerId !== finger) return;
  finger = null;
  if (!live) return;
  const tap = live.length <= 4;
  if (!(tap && startedOff)) strokes.push(thin(live, 1.5));      // a tap beside the paper isn't a dot
  live = null;
  if (countPoints(strokes) > MAX_POINTS) strokes = simplify(strokes);
  repaint();
  changed();
}
pad.addEventListener('pointerup', lift);
pad.addEventListener('pointercancel', lift);
function changed() { dirty = true; save(); $('#undo').disabled = !strokes.length; }

INK.forEach((c, i) => {
  const b = h('button', `ink${i === ERASER ? ' eraser' : ''}${i === color ? ' on' : ''}`, i === ERASER ? 'Erase' : '');
  b.style.setProperty('--c', c);
  b.setAttribute('aria-label', COLOR_NAMES[i]);
  b.addEventListener('click', () => { color = i; for (const o of $('#inks').children) o.classList.toggle('on', o === b); });
  $('#inks').append(b);
});
['thin pen', 'medium pen', 'fat pen', 'fill'].forEach((name, i) => {
  const b = h('button', i === pen ? 'on' : '');
  b.setAttribute('aria-label', name);
  b.innerHTML = i === FILL ? '<svg viewBox="0 0 32 32"><path d="M6 12C9 2 24 3 27 12s-3 17-12 16S3 21 6 12Z" fill="#2b1108"/></svg>'
    : `<svg viewBox="0 0 32 32"><path d="M5 22C10 6 15 8 16 16s6 10 11-6" fill="none" stroke="#2b1108" stroke-linecap="round" stroke-width="${[2, 5, 10][i]}"/></svg>`;
  b.addEventListener('click', () => {
    pen = i;
    for (const o of $('#pens').children) o.classList.toggle('on', o === b);
    $('#tip').hidden = i !== FILL;
    $('#tip').textContent = 'Draw an outline and it fills itself in.';
  });
  $('#pens').append(b);
});
// Hold Undo to keep going.
let undoing = 0;
const undo = () => { if (!live && strokes.length) { strokes.pop(); repaint(); changed(); } };
$('#undo').addEventListener('pointerdown', () => { undo(); clearInterval(undoing); let n = 0; undoing = setInterval(() => { if (++n > 4) undo(); }, 90); });
for (const ev of ['pointerup', 'pointercancel', 'pointerleave']) $('#undo').addEventListener(ev, () => clearInterval(undoing));
$('#undo').addEventListener('keydown', e => { if (e.key === 'Enter' || e.key === ' ') undo(); });

const send = (t, extra = {}) => vnc.send({ t, r: round, ...extra });
$('#done').addEventListener('click', () => {
  if (!strokes.length) { $('#tip').textContent = 'Draw something first. Anything.'; $('#tip').hidden = false; return; }
  handIn();
  S = { ...S, done: true };
  draw();
});
function handIn() {
  lift();
  if (!strokes.length) return;
  dirty = false;
  send('done', { d: pack(strokes) });
  vnc.vibrate(30);
}
$('#more').addEventListener('click', () => { S = { ...S, done: false }; send('more'); draw(); });
setInterval(() => {
  if (!dirty || live) return;
  dirty = false;
  if (S.s === 'lobby') vnc.send({ t: 'face', d: pack(strokes) });
  else if (S.s === 'draw') send('ink', { d: pack(strokes) });
}, 1500);

function pick(text) {
  picked = text;
  send('pick', { text });
  vnc.vibrate(20);
  changing = false;
  draw();
}
let changing = false;
$('#prompt').addEventListener('click', () => { if (S.s === 'draw') { changing = true; draw(); } });
// Not a form: the phone page's sandbox doesn't let a piece submit one.
function ownIdea() {
  const text = $('#own input').value.trim();
  $('#own input').blur();
  if (text) pick(text);
}
$('#own button').addEventListener('click', ownIdea);
$('#own input').addEventListener('keydown', e => { if (e.key === 'Enter') ownIdea(); });

// ---- stars -----------------------------------------------------------------------------------
let given = {}, givenIn = 0;       // { drawing id: stars }, and the round they're for
let feedOf = '';                   // what the feed shows now, so that a tick of the clock doesn't rebuild it
const starsLeft = () => STARS - Object.values(given).reduce((a, b) => a + b, 0);
function give(id) {
  if (!starsLeft()) {
    $('#left').classList.remove('no'); void $('#left').offsetWidth; $('#left').classList.add('no');
    $('#left em').textContent = 'Tap a star on a drawing to take it back.';
    vnc.vibrate(60);
    return;
  }
  given[id] = (given[id] ?? 0) + 1;
  sendStars();
}
function takeBack(id) { delete given[id]; sendStars(); }
function sendStars() { vnc.send({ t: 'stars', r: givenIn, v: given }); vnc.vibrate(25); stars(); }
/** Redraw the stars everywhere they show. */
function stars() {
  const left = starsLeft();
  $('#left').replaceChildren(...Array.from({ length: STARS }, (_, i) => { const e = star(me); if (i >= left) e.classList.add('used'); return e; }),
    h('em', '', left ? `${plural(left, 'star')} to give` : 'All given'));
  for (const c of document.querySelectorAll('.card[data-id]')) {
    const n = given[c.dataset.id] ?? 0, mine = c.querySelector('.mine');
    if (mine.children.length !== n) mine.replaceChildren(...Array.from({ length: n }, () => star(me)));
    mine.setAttribute('aria-label', `Take back ${plural(n, 'star')}`);
    c.querySelector('.give').classList.toggle('out', !left);
    c.querySelector('.give').textContent = n ? 'Another star' : 'Give a star';
  }
}
function card(item, solo, wide = solo) {
  const art = h('div', 'art'), cv = h('canvas'), mine = h('button', 'mine'), go = h('button', 'give', 'Give a star');
  cv.width = cv.height = Math.round((wide ? 360 : 180) * dpr);
  paintSheet(cv, unpack(item.d));
  art.append(cv, h('span', 'n', String(item.n)), mine);
  mine.addEventListener('click', e => { e.stopPropagation(); takeBack(item.id); });
  go.addEventListener('click', () => give(item.id));
  if (!solo) art.addEventListener('click', () => zoom(item.id));
  const c = h('div', `card${solo ? ' solo' : ''}`, art, h('div', 'cap', item.text), go);
  c.dataset.id = item.id;
  return c;
}
/** Everyone's list starts at a different drawing, so that none of them is always at the bottom. */
function mineToSee() {
  const all = ballot.items.filter(i => i.id !== S.own), k = all.length ? S.off % all.length : 0;
  return [...all.slice(k), ...all.slice(0, k)];
}
function voteOn() {
  if (ballot?.r !== S.r) return;            // the drawings are still on their way
  if (givenIn !== S.r) { givenIn = S.r; given = { ...S.stars }; }
  const want = `${S.r} ${S.follow ? S.now : 'all'}`;
  if (want !== feedOf) {
    feedOf = want;
    closeZoom();
    const feed = $('#feed'), list = mineToSee();
    feed.className = S.follow ? 'one' : list.length < 3 ? 'few' : '';
    if (!S.follow) feed.replaceChildren(...list.map(i => card(i, false, list.length < 3)));
    else if (S.now === S.own) feed.replaceChildren(h('h1', '', 'This one’s yours.'), h('p', '', 'Watch their faces.'));
    else feed.replaceChildren(...ballot.items.filter(i => i.id === S.now).map(i => card(i, true)));
    feed.scrollTop = 0;
  }
  stars();
  show('v-vote');
}
function zoom(id) {
  const list = mineToSee(), at = list.findIndex(i => i.id === id), box = $('#zoom');
  const go = by => zoom(list[(at + by + list.length) % list.length].id);
  const btn = (text, fn) => { const b = h('button', '', text); b.addEventListener('click', fn); return b; };
  const c = card(list[at], true);
  let x0 = null;
  c.addEventListener('pointerdown', e => { x0 = e.clientX; });
  c.addEventListener('pointerup', e => { if (x0 !== null && Math.abs(e.clientX - x0) > 50) go(e.clientX < x0 ? 1 : -1); x0 = null; });
  c.style.touchAction = 'none';
  box.replaceChildren(c, h('nav', '', btn('Back', () => go(-1)), btn('Close', closeZoom), btn('Next', () => go(1))));
  box.hidden = false;
  stars();
}
function closeZoom() { $('#zoom').hidden = true; $('#zoom').replaceChildren(); }

// ---- pages -------------------------------------------------------------------------------------
// mood: how your crayon takes it. It looks over the top of your drawing, or stands below the words.
function message(big, lines, { art = false, more = false, mood = 'smile', crown = false } = {}) {
  $('#v-msg h1').textContent = big;
  $('#lines').replaceChildren(...lines.filter(Boolean).map(l => (Array.isArray(l) ? h('p', 'sum', h('span', '', l[0]), h('b', '', String(l[1]))) : h('p', '', l))));
  $('#more').hidden = !more;
  const mini = $('#mini');
  mini.hidden = !art || !strokes.length;
  if (!mini.hidden) { mini.width = mini.height = 600; paintSheet(mini, strokes); }
  $('#over').hidden = mini.hidden;
  $('#over i').innerHTML = mini.hidden ? '' : peek(mood);
  $('#stand').innerHTML = mini.hidden ? crayon({ mood, crown }) : '';
  show('v-msg');
}
function pickPage() {
  $('#v-pick h1').textContent = S.year === 2026 ? 'Draw something from 2026' : 'Draw something for 2027';
  $('#choices').replaceChildren(...S.choices.map(c => { const b = h('button', 'choice', c); b.addEventListener('click', () => pick(c)); return b; }));
  show('v-pick');
}
function padPage(text, playing) {
  $('#prompt span').textContent = text;
  $('#prompt small').hidden = $('#done').hidden = !playing;
  $('#undo').disabled = !strokes.length;
  show('v-draw');
  fit();
}

let page = '';
function draw() {
  document.documentElement.dataset.year = S.year ?? 2026;
  const once = (name, fn) => { if (page !== name) { page = name; fn(); } };
  switch (S.s) {
    case 'lobby': return once('lobby', () => { openRound(0); padPage('Warm up: draw your own face', false); });
    case 'draw': {
      if (S.r !== round) { openRound(S.r); $('#own input').value = ''; }
      const text = picked ?? S.text;
      if (S.done) { page = 'done'; return message('Handed in!', [text, `${S.in} of ${S.of} are done.`], { art: true, more: true, mood: 'joy' }); }
      if (!text || changing) return once(`pick ${S.r}`, pickPage);
      return once(`pad ${S.r} ${text}`, () => { padPage(text, true); repaint(); });
    }
    case 'collect':
      return once(`collect ${S.r}`, () => { if (S.r === round) handIn(); message('Pens down!', ['Now look at the big screen.'], { art: S.r === round, mood: 'wow' }); });
    case 'vote': page = 'vote'; return voteOn();
    case 'wait': return once(`wait ${S.big}`, () => message(S.big, S.lines, { mood: S.big.startsWith('Time') ? 'wow' : 'smile' }));
    case 'stars': return once(`stars ${S.r}`, () => message(S.got === null ? 'You didn’t draw this time' : S.got ? plural(S.got, 'star') : 'No stars',
      [S.got === null ? null : S.got ? `from ${plural(S.from, 'person', 'people')}, for your ${S.year} drawing` : 'It was ahead of its time.'], { art: S.got !== null && S.r === round, mood: S.got ? 'joy' : S.got === null ? 'smile' : 'sad' }));
    case 'calendar': return once(`calendar ${JSON.stringify(S.place)}`, () => {
      if (S.place === undefined) return message('The 2027 calendar', ['Look for your drawing on the big screen.'], { mood: 'wow' });
      if (S.place === 'cover') return message('You’re the cover!', ['Yours is the first thing everyone sees in 2027.'], { mood: 'joy', crown: true });
      message(S.place ? `You’re ${monthNames(S.place)}` : 'Not this year', [S.place ? 'Your drawing is in the 2027 calendar.' : 'The calendar is full. There’s always 2028.'], { mood: S.place ? 'joy' : 'smug' });
    });
    case 'scores': return once('scores', () => message(S.rank === 1 && S.total ? (S.tied ? 'You tied for first!' : 'You win!') : `${ordinal(S.rank)} of ${S.of}`, [
      ['Stars for your 2026 drawing', S.y26 ?? 'no drawing'], ['Stars for your 2027 drawing', S.y27 ?? 'no drawing'], ['Your points', S.total], 'Every star is one point.'], { mood: S.rank === 1 && S.total ? 'joy' : S.total ? 'smile' : 'smug', crown: S.rank === 1 && S.total > 0 }));
    default: throw new Error(`unknown page ${S.s}`);
  }
}

vnc.onState(s => {
  if (s?.ballot) { ballot = s.ballot; if (S.s === 'vote') draw(); return; }
  if (!s?.s) return;
  S = s;
  if (S.left != null) deadline = performance.now() + S.left;
  draw();
});
vnc.onPlayer(p => { me = p.color; document.documentElement.style.setProperty('--c', p.color); });
vnc.onReady(() => vnc.send({ t: 'hi' }));

setInterval(() => {
  const s = Math.max(0, Math.ceil((deadline - performance.now()) / 1000));
  for (const [el, on] of [[$('#clock'), S.s === 'draw' && S.left != null], [$('#vclock'), S.s === 'vote' && S.left != null]]) {
    const text = on ? String(s) : '';
    if (el.textContent !== text) el.textContent = text;
    el.classList.toggle('hurry', on && s <= 10);
  }
}, 200);
// Drawing, watching and choosing are all playing, even without a touch: don't let the engine think the room is idle.
setInterval(() => { if (document.visibilityState === 'visible' && !['lobby', 'wait'].includes(S.s) && !(S.s === 'draw' && !(picked ?? S.text))) vnc.alive(); }, 4000);

$('#wall').innerHTML = doodles(66, 130);
$('#v-pick h1').after(h('div', 'looks'));
$('.looks').innerHTML = peek('smile');
draw();
