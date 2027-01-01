// Gossip Chain on a phone: write a sentence, draw what you're handed, say what you see, then give out hearts.
// The big screen (main.js) says which page to show with vn.phoneState; this page sends:
//   { t: 'hi' }                          just (re)loaded: send me my state again, its countdown is out of date
//   { t: 'work', k, v, done, final }     what I've got for step k: a sentence, or a drawing (ink.js packs it).
//                                        done: I'm happy with it. final: time's up, this is it
//   { t: 'heart', key, on }              I love this sentence or drawing, or not after all
//   { t: 'verdict', id, yes }            did the story survive?
import vnc from '/sdk/controller.js';
import { INK, COLOR_NAMES, ERASER, PENS, FILL, MAX_POINTS, pack, unpack, thin, simplify, countPoints, paint, paintSheet } from './ink.js';
import { drawChain, along } from './chain.js';

const $ = s => document.querySelector(s);
const h = (tag, cls = '', ...kids) => { const e = document.createElement(tag); if (cls) e.className = cls; e.append(...kids); return e; };
const ordinal = n => n + (n % 100 > 10 && n % 100 < 14 ? 'th' : ['th', 'st', 'nd', 'rd'][n % 10] ?? 'th');
const dpr = Math.min(3, devicePixelRatio || 1);
const HEART = '<svg class="h" viewBox="0 0 32 32" aria-hidden="true"><path d="M16 28C6 21 3 15 3 10.5a6.8 6.8 0 0 1 13-2.7A6.8 6.8 0 0 1 29 10.5c0 4.5-3 10.5-13 17.5Z"/></svg>';
const heart = () => { const t = document.createElement('template'); t.innerHTML = HEART; return t.content.firstChild; };
const note = text => h('div', 'note', text);
const picture = (d, size) => { const c = h('canvas'); c.width = c.height = Math.round(size * dpr); paintSheet(c, unpack(d) ?? []); return c; };

/** My gem on a gold chain, which hangs from the top of the page. long: the chain's length in px. */
const GEM = '<svg class="gem" viewBox="0 0 40 60" aria-hidden="true"><circle cx="20" cy="6.5" r="4.4" fill="none" stroke="#e9bf6b" stroke-width="2.2"/><path d="M20 10L35 31L20 58L5 31Z" fill="var(--c)"/><path d="M20 10L5 31L13 31L20 20Z" fill="#fff" fill-opacity=".62"/><path d="M20 10L35 31L27 31L20 20Z" fill="#fff" fill-opacity=".3"/><path d="M5 31L20 58L20 44L13 31Z" fill="#000" fill-opacity=".18"/><path d="M35 31L20 58L20 44L27 31Z" fill="#000" fill-opacity=".46"/><path d="M20 20L27 31L13 31Z" fill="#fff" fill-opacity=".24"/></svg>';
function pendant(long) {
  const c = h('canvas'), k = along(f => ({ x: 12 * dpr, y: f * long * dpr }), 9 * dpr), el = h('div', 'pendant', c);
  c.width = 24 * dpr;
  c.height = long * dpr;
  c.style.height = `${long}px`;
  drawChain(c.getContext('2d'), k.links, { half: k.half });
  el.insertAdjacentHTML('beforeend', GEM);
  return el;
}
vnc.onPlayer(p => { if (p?.color) document.documentElement.style.setProperty('--c', p.color); });

let S = { s: 'hello' };       // the big screen's latest word to me
let count = null;             // { k, in, of }: how many people are done with this step
let SHOW = null;              // { id, chains: [[link]], page, ask }: what's on the big screen
let deadline = 0;             // when the time runs out, on this phone's clock

function view(id) { for (const v of document.querySelectorAll('section')) v.hidden = v.id !== id; }

// ---- my work --------------------------------------------------------------------------------
// What I'm making is kept in this tab until the next step, so a reload doesn't lose it.
const playId = new URLSearchParams(location.search).get('play') ?? 'local';
let step = 0, kind = '', dirty = false;
let strokes = [], live = null, finger = null, color = 0, pen = 1;
const box = $('#slip textarea');
const key = () => `gossip-chain:${playId}:${step}:${kind}`;
const work = () => (kind === 'draw' ? pack(strokes) : box.value);
const save = () => { try { sessionStorage.setItem(key(), work()); } catch { /* private mode: a reload starts this step again */ } };
function openStep() {
  if (S.k === step && S.s === kind) return;
  step = S.k;
  kind = S.s;
  live = finger = null;
  let kept = null;
  try { kept = sessionStorage.getItem(key()); } catch { /* as above */ }
  if (kind === 'draw') strokes = unpack(kept) ?? []; else box.value = kept ?? S.text ?? '';
  dirty = !!kept;
}
const send = extra => { dirty = false; vnc.send({ t: 'work', k: step, v: work(), done: !!S.done, ...extra }); };
function changed() { dirty = true; save(); }
setInterval(() => { if (dirty && !live && ['write', 'draw', 'tell'].includes(S.s)) send(); }, 1200);

function finish() {
  lift();
  const empty = kind === 'draw' ? !strokes.length : !box.value.trim();
  if (empty) {
    const tip = $(kind === 'draw' ? '#board .tip' : '#v-write .tip');
    tip.textContent = kind === 'draw' ? 'Draw something first' : 'Write something first';
    tip.hidden = false;
    return;
  }
  box.blur();
  S = { ...S, done: true };
  send();
  vnc.vibrate(30);
  draw();
}
for (const b of document.querySelectorAll('.done')) b.addEventListener('click', finish);
$('#more').addEventListener('click', () => { S = { ...S, done: false }; send(); draw(); });

// ---- writing ----------------------------------------------------------------------------------
const size = () => box.classList.toggle('long', box.value.length > 52);
box.addEventListener('input', () => { box.value = box.value.replace(/\n/g, ' '); size(); $('#v-write .tip').hidden = true; changed(); });
box.addEventListener('keydown', e => { if (e.key === 'Enter') { e.preventDefault(); finish(); } });
// With the keyboard up there's half a screen left: the drawing shrinks so that it stays in view while you type.
box.addEventListener('focus', () => { $('#v-write').classList.add('typing'); setTimeout(() => scrollTo(0, 0), 60); });
box.addEventListener('blur', () => $('#v-write').classList.remove('typing'));
let ideaAt = 0;
function showIdeas() {
  $('#ideas > div').replaceChildren(...[0, 1].map(i => S.ideas[(ideaAt + i) % S.ideas.length]).map(text => {
    const b = h('button', 'idea quiet', text);
    b.addEventListener('click', () => { box.value = text; size(); $('#v-write .tip').hidden = true; changed(); });
    return b;
  }));
}
$('#others').addEventListener('click', () => { ideaAt += 2; showIdeas(); });
function writePage() {
  const seeing = kind === 'tell';
  $('#v-write h1').textContent = seeing ? 'What do you see?' : 'Write a sentence';
  $('#v-write').classList.toggle('seeing', seeing);
  $('#v-write .tip').hidden = true;
  $('#sheet').hidden = !seeing;
  $('#ideas').hidden = seeing;
  size();
  box.placeholder = seeing ? '' : 'About 2026 or 2027';
  if (seeing) { const c = $('#sheet canvas'); c.width = c.height = Math.round(Math.min(innerWidth, 520) * dpr); paintSheet(c, unpack(S.hand.d) ?? []); } else showIdeas();
  view('v-write');
}

// ---- drawing ------------------------------------------------------------------------------------
const pad = $('#pad'), base = document.createElement('canvas');   // base: the finished strokes, so a long drawing stays quick
function repaint() { paintSheet(base, strokes); refresh(); }
let queued = false;
function refresh() {
  if (queued) return;
  queued = true;
  requestAnimationFrame(() => {
    queued = false;
    if (!base.width || !pad.width) return;
    pad.getContext('2d').drawImage(base, 0, 0);
    if (live) paint(pad.getContext('2d'), [live], pad.width);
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
  $('#board .tip').hidden = true;
  live = [color, pen];
  addPoint(e);
  refresh();
});
pad.addEventListener('pointermove', e => {
  if (e.pointerId !== finger || !live) return;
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
  $('#undo').disabled = !strokes.length;
  changed();
}
pad.addEventListener('pointerup', lift);
pad.addEventListener('pointercancel', lift);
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
  b.innerHTML = i === FILL ? '<svg viewBox="0 0 32 32"><path d="M6 12C9 2 24 3 27 12s-3 17-12 16S3 21 6 12Z" fill="currentColor"/></svg>'
    : `<svg viewBox="0 0 32 32"><path d="M5 22C10 6 15 8 16 16s6 10 11-6" fill="none" stroke="currentColor" stroke-linecap="round" stroke-width="${[2, 5, 10][i]}"/></svg>`;
  b.addEventListener('click', () => {
    pen = i;
    for (const o of $('#pens').children) o.classList.toggle('on', o === b);
    $('#board .tip').hidden = i !== FILL;
    $('#board .tip').textContent = 'Fills the shape you draw';
  });
  $('#pens').append(b);
});
// Hold Undo to keep going.
let undoing = 0;
const undo = () => { if (!live && strokes.length) { strokes.pop(); repaint(); $('#undo').disabled = !strokes.length; changed(); } };
$('#undo').addEventListener('pointerdown', () => { undo(); clearInterval(undoing); let n = 0; undoing = setInterval(() => { if (++n > 4) undo(); }, 90); });
for (const ev of ['pointerup', 'pointercancel', 'pointerleave']) $('#undo').addEventListener(ev, () => clearInterval(undoing));
$('#undo').addEventListener('keydown', e => { if (e.key === 'Enter' || e.key === ' ') undo(); });
function drawPage() {
  $('#prompt').replaceChildren(note(S.hand.text));
  $('#undo').disabled = !strokes.length;
  $('#board .tip').hidden = true;
  view('v-draw');
  fit();
  repaint();
}

// ---- the playback: hearts, and whether the story survived ---------------------------------------
const loved = new Map();           // link key → true or false, as last tapped here
let said = null, saidOf = 0;       // my answer about chain saidOf
const isLoved = k => loved.get(k) ?? !!S.gave?.includes(k);
function love(k) {
  loved.set(k, !isLoved(k));
  vnc.send({ t: 'heart', key: k, on: isLoved(k) });
  vnc.vibrate(25);
  for (const b of document.querySelectorAll('[data-key]')) if (b.dataset.key === k) paintLove(b);
}
function paintLove(b) {
  const on = isLoved(b.dataset.key);
  b.classList.toggle('on', on);
  if (b.classList.contains('love')) b.lastChild.textContent = on ? 'Loved' : 'Love it';
}
function loveButton(l, cls, ...kids) {
  const b = h('button', cls, ...kids);
  b.dataset.key = l.key;
  b.setAttribute('aria-label', `Give a heart to what ${l.name} ${l.kind === 'draw' ? 'drew' : 'wrote'}`);
  b.addEventListener('click', () => love(l.key));
  paintLove(b);
  return b;
}
const byline = l => { const t = h('span', 'who', h('i', '', l.name)); t.style.setProperty('--c', l.color); return h('div', 'by', t); };
/** A small card, with its heart underneath, clear of the words. */
function mini(l, size) {
  const face = h('div', 'face', l.kind === 'draw' ? picture(l.d, size) : note(l.text));
  if (l.text?.length > 50) face.classList.add('long');
  return l.id === S.me ? h('div', 'mini', face, h('div', 'under', 'Yours')) : loveButton(l, 'mini', face, h('div', 'under', heart()));
}
let built = '';
function showPage() {
  if (!SHOW) return message('Watch the big screen', []);
  view('v-show');
  const stage = $('#stage'), want = `${SHOW.id} ${SHOW.page ? 'page' : SHOW.chains[0].length} ${SHOW.ask}`;
  if (saidOf !== SHOW.id) { saidOf = SHOW.id; said = null; }
  if (built !== want) {
    built = want;
    stage.className = SHOW.page ? 'all' : '';
    $('#poll').hidden = !SHOW.ask;
    $('#past').hidden = SHOW.page;
    if (SHOW.page) stage.replaceChildren(h('p', '', 'Tap the ones you love.'), ...SHOW.chains.map(c => h('div', 'group', ...c.map(l => mini(l, 130)))));
    else {
      const c = SHOW.chains[0], l = c.at(-1);
      const face = l => (l.kind === 'draw' ? h('div', 'art', picture(l.d, Math.min(innerWidth, 420))) : note(l.text));
      stage.replaceChildren(...(SHOW.ask ? [h('div', 'mid', h('p', '', 'How it started'), face(c[0]), h('p', '', 'How it ended'), face(l))] : [h('div', 'mid', byline(l), face(l)), l.id === S.me ? h('div', 'yours', 'This one’s yours') : loveButton(l, 'love', heart(), h('span'))]));
      if (!SHOW.ask && l.id !== S.me) paintLove(stage.lastChild);
      $('#past').replaceChildren(...(SHOW.ask ? c : c.slice(0, -1)).map(l => mini(l, 74)));
      $('#past').scrollLeft = 1e5;
    }
  }
  for (const b of document.querySelectorAll('#poll button')) b.classList.toggle('on', (said ?? S.said) === !!b.dataset.yes);
  $('#own').hidden = !S.chain || SHOW.ask;
  $('#own').textContent = 'Your chain';
}
for (const b of document.querySelectorAll('#poll button')) b.addEventListener('click', () => { said = !!b.dataset.yes; vnc.send({ t: 'verdict', id: SHOW.id, yes: said }); vnc.vibrate(25); showPage(); });
/** A whole chain, to scroll through. */
function told(chain) {
  return h('div', 'told', ...chain.links.map(l => h('div', '', byline(l), l.kind === 'draw' ? picture(l.d, Math.min(innerWidth, 420)) : note(l.text))));
}
$('#own').addEventListener('click', () => {
  $('#sheetover h1').textContent = S.chain.mine ? 'The chain you started' : 'A chain you were in';
  $('#sheetover > div').replaceChildren(told(S.chain));
  $('#sheetover > div').scrollTop = 0;
  $('#sheetover').hidden = false;
});
$('#sheetover button').addEventListener('click', () => { $('#sheetover').hidden = true; });

// ---- pages ----------------------------------------------------------------------------------------
function message(big, lines, { made = false, more = false, chain = null } = {}) {
  $('#me').replaceChildren(pendant(Math.round(innerHeight * (made || chain ? 0.09 : 0.2))));
  $('#v-msg h1').textContent = big;
  $('#lines').replaceChildren(...lines.filter(Boolean).map(l => (Array.isArray(l) ? h('p', `sum${l[2] ? ' total' : ''}`, h('span', '', l[0]), h('b', '', String(l[1]))) : h('p', '', l))));
  $('#more').hidden = !more;
  $('#what').replaceChildren(...(!made ? [] : kind === 'draw' ? (strokes.length ? [picture(pack(strokes), 260)] : []) : box.value.trim() ? [note(box.value)] : []));
  $('#chain').replaceChildren(...(chain ? [told(chain)] : []));
  if (chain) $('#chain .told').prepend(h('h2', '', chain.mine ? 'The chain you started' : 'A chain you were in'));
  view('v-msg');
}
const stepped = () => (S.of ? `Step ${S.k} of ${S.of}` : '');
const counted = () => (S.of && count?.k === S.k ? `${count.in} of ${count.of} done` : '');
let page = '';
function draw() {
  const once = (name, fn) => { if (page !== name) { page = name; fn(); } };
  if (S.s !== 'show') { built = ''; $('#sheetover').hidden = true; }
  switch (S.s) {
    case 'hello': return;
    case 'write': case 'tell': case 'draw':
      openStep();
      for (const el of document.querySelectorAll('.at')) el.textContent = stepped();      // not only on a new page: the first one opens before the game starts
      if (S.done) return once(`done ${stepped()} ${counted()}`, () => message('Done!', [stepped(), counted()], { made: true, more: true }));
      return once(`${S.s} ${S.k}`, S.s === 'draw' ? drawPage : writePage);
    case 'collect':
      return once(`collect ${S.k}`, () => {
        if (S.k === step) { lift(); send({ final: true }); }
        box.blur();
        message('Time’s up!', [], { made: S.k === step });
      });
    case 'wait': return once(`wait ${S.big}`, () => message(S.big, S.lines));
    case 'show': page = 'show'; return showPage();
    case 'scores': return once('scores', () => message(S.rank === 1 && S.total ? (S.tied ? 'You tied for first!' : 'You win!') : `${ordinal(S.rank)} of ${S.of}`, [
      ['Hearts for your drawings', S.drawings], ['Hearts for your sentences', S.sentences], ['Stories that survived', S.intact], ['Total', S.total, true]], { chain: S.chain }));
    default: throw new Error(`unknown page ${S.s}`);
  }
}

vnc.onState(s => {
  if (s?.count) { count = s.count; if (S.done) draw(); return; }
  if (s?.show) { SHOW = s.show; if (S.s === 'show') draw(); return; }
  if (!s?.s) return;
  S = s;
  if (S.left != null) deadline = performance.now() + S.left;
  draw();
});
vnc.onReady(() => vnc.send({ t: 'hi' }));

setInterval(() => {
  const s = Math.max(0, Math.ceil((deadline - performance.now()) / 1000));
  for (const el of document.querySelectorAll('.clock')) {
    const text = S.left != null ? String(s) : '';
    if (el.textContent !== text) el.textContent = text;
    el.classList.toggle('hurry', S.left != null && s <= 10);
  }
}, 200);
// Drawing, reading and watching are all playing, even without a touch: don't let the engine think the room is idle.
setInterval(() => { if (document.visibilityState === 'visible' && !['hello', 'wait'].includes(S.s) && S.of !== 0) vnc.alive(); }, 4000);
