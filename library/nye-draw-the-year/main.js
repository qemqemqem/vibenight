// Draw the Year, on the big screen. Two rounds: everyone draws 2026, then 2027. After each, the drawings go up one by
// one and the room gives out stars. The favorites become a 2027 calendar, with the winner's drawing on the cover.
// phone.js is the other half (its messages are listed there), rules.js decides who gets what, ink.js holds drawings.
import vn from '/sdk/vibenight.js';
import { INK, simplify, ballotPoints, pack, unpack, paintSheet } from './ink.js';
import { STARS, MONTHS, deal, ballotOk, count, byStars, standings, bind, monthCells, gridFor } from './rules.js';
import { SAMPLES } from './samples.js';
import * as sfx from './sound.js';

// Seconds. The engine stops us after 300, so drawing time is what's left over (between SHORTEST and LONGEST).
const LONGEST = 62, SHORTEST = 28, TITLE = 2.8, COLLECT = 2.6, LANDING = 9.5, ENDING = 36, SPARE = 5;
const LAST_LOOK = 13;           // to settle on your stars, once every drawing has been up
const ONE_BY_ONE = 10;          // up to this many drawings, phones follow the big screen; with more, they get the whole list at once
const showTime = n => (n <= ONE_BY_ONE ? n * 3.7 + LAST_LOOK : Math.min(43, Math.max(32, n * 1.35)));
const LATE = 12;                // a newcomer still gets a prompt with this many seconds left
const CHOICES = 3;
const ABORT = Symbol('abort');

const PROMPTS = await fetch(new URL('./prompts.json', import.meta.url)).then(r => r.json());

document.body.insertAdjacentHTML('afterbegin', `
<div id="wall"></div>
<div id="app">
  <section id="lobby"><div class="abs big title">Draw<br>the Year</div></section>
  <section id="year" class="off"><div class="abs big num"></div><div class="abs line"></div></section>
  <section id="draw" class="off"><div class="abs big head"></div>
    <div class="abs" id="block"><div class="under"></div><div class="under"></div><div class="leaf"><b></b><span></span><small>seconds</small></div></div>
    <div class="abs in"></div></section>
  <section id="show" class="off"><div class="abs cap"><div></div></div><div class="abs big ask"></div><div class="abs big left"></div></section>
  <section id="fave" class="off"><div class="abs veil"></div><div class="abs big what"></div><div class="abs cap"></div><div class="abs by"></div></section>
  <section id="calendar" class="off"></section>
  <section id="glance" class="off"></section>
  <section id="scores" class="off"><div class="abs big title">Final scores</div><div class="abs note">Every star is one point.</div><div class="abs cols"></div></section>
</div>`);

// ---- helpers -------------------------------------------------------------------------------
const $ = s => document.querySelector(s);
const h = (tag, cls = '', ...kids) => { const e = document.createElement(tag); if (cls) e.className = cls; e.append(...kids); return e; };
const u = n => `calc(var(--u) * ${+n.toFixed(3)})`;
const px = () => Math.min(innerWidth, innerHeight * 16 / 9) / 100;      // 1u in CSS px
const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));
const plural = (n, word, words = `${word}s`) => `${n} ${n === 1 ? word : words}`;
const list = names => (names.length < 3 ? names.join(' and ') : `${names.slice(0, -1).join(', ')} and ${names.at(-1)}`);
const now = () => performance.now();
const rand = vn.rng();       // for looks; decisions use vn.random(), which is the same on every screen
const again = (el, cls) => { el.classList.remove(cls); void el.offsetWidth; el.classList.add(cls); };
const shuffle = (a, rnd) => { for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(rnd() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; } return a; };
function tag(p) { const t = h('span', 'tag', h('i', '', p.name)); t.style.setProperty('--c', p.color); return t; }
function star(color) {
  const t = document.createElement('template');
  t.innerHTML = `<svg class="star" viewBox="0 0 100 100"><path fill="${color}" d="M50 6 62 37 95 39 69 60 78 93 50 74 22 93 31 60 5 39 38 37Z"/></svg>`;
  return t.content.firstChild;
}
/** The largest font size (in u) from max down to min at which el fits its box. */
function fit(el, max, min) {
  const box = el.parentElement;
  for (let size = max; size >= min; size -= 0.2) {
    el.style.fontSize = u(size);
    if (el.scrollHeight <= box.clientHeight + 1 && el.scrollWidth <= box.clientWidth + 1) return;
  }
}
/** Give a canvas as many pixels as it covers on screen, at a width of w u. */
function sharpen(canvas, w) { canvas.width = canvas.height = Math.round(clamp(w * px() * Math.min(2, devicePixelRatio || 1), 40, 1400)); }

/** A sheet of paper with a drawing on it. It's laid out 20u wide; place() moves and scales it. */
class Sheet {
  constructor(parent, year, label, strokes) {
    this.strokes = strokes;
    this.canvas = h('canvas');
    this.stickers = h('div', 'stickers');
    this.el = h('div', `sheet y${year}`, h('div', 'strip', h('span', '', String(year)), h('span', '', label)), this.canvas, this.stickers, h('div', 'check', 'Done'));
    parent.append(this.el);
  }
  place(x, y, s, { ms = 0, tilt = 0, z = 1 } = {}) {
    Object.assign(this.el.style, { transition: ms ? `transform ${ms}ms cubic-bezier(.3, .9, .3, 1)` : 'none', zIndex: z, transform: `translate(${u(x)}, ${u(y)}) scale(${(s / 20).toFixed(4)}) rotate(${tilt}deg)` });
    this.s = s;
  }
  paint(progress = 1) { sharpen(this.canvas, this.s); paintSheet(this.canvas, this.strokes, progress); }
  /** Only big blocks of color, so that nobody can copy it. */
  blur() {
    const N = 11, full = h('canvas'), few = h('canvas'), ctx = this.canvas.getContext('2d');
    full.width = full.height = N * 12;
    few.width = few.height = N;
    paintSheet(full, this.strokes);
    few.getContext('2d').imageSmoothingQuality = 'high';
    few.getContext('2d').drawImage(full, 0, 0, N, N);
    this.canvas.width = this.canvas.height = N * 16;
    ctx.imageSmoothingEnabled = false;
    ctx.drawImage(few, 0, 0, N * 16, N * 16);
  }
  /** Name it below the sheet, at a size that suits s. */
  name(p) {
    this.el.querySelector('.name')?.remove();
    const t = tag(p), size = clamp(this.s * 0.13, 1.15, 2);
    t.classList.add('name');
    t.style.setProperty('--k', size / 1.5 * 20 / this.s);
    t.firstChild.style.maxWidth = `${Math.max(3, this.s * 1.05 / size - 1.1)}em`;
    this.el.append(t);
  }
}
/** Lay sheets out in a box as large as they'll go, the last row centered. extra: room for a line below each. */
function arrange(sheets, [x, y, w, ht], { extra = 0, ms = 0, max = 30, gap = 1.3, tilt = 1.2 } = {}) {
  if (!sheets.length) return;
  const g = gridFor(sheets.length, w, ht, { gap, tall: 1.08, extra, max }), rowH = g.size * 1.08 + extra + gap;
  const top = y + Math.max(0, (ht - (rowH * g.rows - gap)) / 2);
  sheets.forEach((s, i) => {
    const row = Math.floor(i / g.cols), inRow = row === g.rows - 1 ? sheets.length - row * g.cols : g.cols;
    const left = x + (w - (inRow * (g.size + gap) - gap)) / 2;
    s.place(left + (i % g.cols) * (g.size + gap), top + row * rowH, g.size, { ms, tilt: tilt * Math.sin(i * 2.4 + 1) });
  });
}

// ---- the players and the game ----------------------------------------------------------------
const roster = new Map();      // id → { id, name, color, seq, gone, face }
const drawings = [];           // { id, by, year, n, prompt, strokes, at, stars, fans, sheet }
const offered = new Map();     // prompt → how many people it has been offered to
let seq = 0;
const active = () => [...roster.values()].filter(p => !p.gone);
const G = { mode: 'lobby', r: 0, year: 0, works: new Map(), hall: [], ballots: new Map(), follow: false, now: null, startsAt: 0, endsAt: 0, places: null, rows: [], ended: false };
// works: player id → { choices, text, strokes, done, final, sheet } while drawing; hall: this round's drawings

let alive = true;
async function wait(s) { await new Promise(r => setTimeout(r, s * 1000)); if (!alive) throw ABORT; }
/** Wait until fn() is true, or for at most s seconds. */
async function until(fn, s) { const end = now() + s * 1000; while (now() < end && !fn()) await wait(0.05); }

// What a phone shows: all of it each time, so that a reloaded phone is right at once.
function snapshot(id) {
  const w = G.works.get(id), base = { r: G.r, year: G.year }, left = G.endsAt ? Math.max(0, G.endsAt - now()) : null;
  const hold = (big, ...lines) => ({ ...base, s: 'wait', big, lines });
  switch (G.mode) {
    case 'lobby': return { s: 'lobby' };
    case 'draw':
      if (!w) return hold('You’re in!', `Next you give out stars.${G.year === 2026 ? ' Then you draw too.' : ''}`);
      return { ...base, s: 'draw', choices: w.choices, text: w.text, done: w.done, left, in: [...G.works.values()].filter(x => x.done).length, of: G.works.size };
    case 'collect': return w?.text ? { ...base, s: 'collect' } : hold('Pens down!', 'Now look at the big screen.');
    case 'vote': {
      if (!G.hall.some(d => d.by !== id)) return hold('Only yours this time', 'So there’s nothing to give stars to.');
      const j = active().findIndex(p => p.id === id);
      return { ...base, s: 'vote', follow: G.follow, now: G.now, own: G.hall.find(d => d.by === id)?.id ?? null, off: Math.floor(Math.max(0, j) * G.hall.length / active().length), stars: G.ballots.get(id) ?? {}, left };
    }
    case 'landing': return hold('Time’s up', 'Watch the stars land.');
    case 'stars': { const d = G.hall.find(x => x.by === id); return { ...base, s: 'stars', got: d ? d.stars : null, from: d?.fans.length ?? 0 }; }
    case 'calendar': return { ...base, s: 'calendar', ...(G.places ? { place: G.places.get(id) ?? null } : {}) };
    case 'scores': {
      const row = G.rows.find(x => x.id === id);
      return row ? { ...base, s: 'scores', rank: row.rank, tied: G.rows.filter(x => x.rank === row.rank).length > 1, of: G.rows.length, y26: row.y26, y27: row.y27, total: row.total } : hold('That’s 2027 drawn', 'You joined right at the end.');
    }
    default: throw new Error(`unknown mode ${G.mode}`);
  }
}
const send = id => vn.phoneState(id, snapshot(id));
const sendAll = () => { due.clear(); for (const p of active()) send(p.id); };
// The server drops whatever a screen sends past 200 messages a second, and a full room hands in all at once. So only the
// player concerned hears at once. Whoever else a change matters to hears within half a second, once for all of it.
const due = new Set();
let flushing = 0;
function sendSoon(ids) {
  for (const id of ids) due.add(id);
  flushing ||= setTimeout(() => { flushing = 0; for (const id of due) if (roster.get(id)?.gone === false) send(id); due.clear(); }, 500);
}
/** Everyone who has handed in sees how many others have. */
const tellDone = () => sendSoon([...G.works].filter(([, w]) => w.done).map(([id]) => id));
function go(mode) { G.mode = mode; sendAll(); }
function show(id) { for (const s of document.querySelectorAll('section')) s.classList.toggle('off', s.id !== id); }

// ---- lobby: the calendar turns its own pages until people join, then their faces go up -------------
const WALL = [42, 4.2, 54.5, 47];
let sampleAt = 0, sampleCal = null;
function sampleLeaf(i) { const s = SAMPLES[i % SAMPLES.length]; return leaf({ prompt: s.prompt, strokes: s.strokes }, [i % 12], null, 0.62); }
function lobby() {
  const people = active();
  if (!people.length && !sampleCal) {
    sampleCal = binder($('#lobby'), 41.5, 11, 0.61);
    sampleCal.append(sampleLeaf(sampleAt));
  } else if (people.length && sampleCal) { sampleCal.remove(); sampleCal = null; }
  for (const p of people) {
    if (!p.sheet) { p.sheet = new Sheet($('#lobby'), 2026, '', p.face ?? []); p.sheet.el.querySelector('.strip').replaceChildren(); }
  }
  arrange(people.map(p => p.sheet), WALL, { extra: 3, max: 17, ms: 300 });
  for (const p of people) { p.sheet.name(p); p.sheet.paint(); }
}
setInterval(() => {
  if (!sampleCal || !alive) return;
  const old = sampleCal.querySelector('.leafp');
  old.style.zIndex = 2;
  sampleCal.append(sampleLeaf(++sampleAt));
  turn(old).then(() => old.remove());
}, 4200);

// ---- drawing time ----------------------------------------------------------------------------------
function drawFor(n) {
  const fixed = TITLE + COLLECT + showTime(n) + LANDING, left = vn.timeLeft() - ENDING - SPARE;
  if (G.year === 2026) return clamp((left - 2 * fixed) / 2, SHORTEST, LONGEST);
  return left - fixed < SHORTEST ? 0 : Math.min(left - fixed, LONGEST);
}
function enroll(p) {
  G.works.set(p.id, { choices: deal(PROMPTS[G.year], CHOICES, offered, vn.random), text: null, strokes: [], done: false, final: false, sheet: new Sheet($('#draw'), G.year, '', []) });
  layoutWorks(0);
}
function layoutWorks(ms) {
  const all = [...G.works];
  arrange(all.map(([, w]) => w.sheet), [40, 4, 56.5, 47.5], { extra: 3, max: 19, ms });
  for (const [id, w] of all) { w.sheet.name(roster.get(id)); w.sheet.blur(); }
}
function countDone() {
  const all = [...G.works.values()], n = all.filter(w => w.done).length;
  $('#draw .in').textContent = n ? `${n} of ${all.length} are done` : '';
}
async function drawRound(year) {
  Object.assign(G, { r: G.r + 1, year, works: new Map(), hall: [], ballots: new Map(), endsAt: 0 });
  const seconds = drawFor(active().length);
  if (!seconds) return false;
  for (const w of document.querySelectorAll('#draw .sheet')) w.remove();
  const text = year === 2026 ? 'Draw something\nfrom 2026' : 'Draw something\nfor 2027';
  $('#year .num').textContent = year;
  $('#year .line').textContent = year === 2026 ? 'First, draw something that happened.' : 'Now draw something that might happen.';
  $('#draw .head').innerText = text;
  $('#draw').classList.toggle('y2027', year === 2027);
  for (const p of active()) enroll(p);
  countDone();
  show('year');
  again($('#year .num'), 'slap');
  sfx.title();
  go('draw');
  vn.busy();
  await wait(TITLE);
  Object.assign(G, { startsAt: now(), endsAt: now() + seconds * 1000 });
  leafFace(Math.round(seconds));
  show('draw');
  sendAll();
  const everyone = () => { const here = [...G.works].filter(([id]) => !roster.get(id).gone); return here.length > 0 && here.every(([, w]) => w.done); };
  await until(() => everyone() || now() >= G.endsAt, seconds + 40);
  sfx.pensDown();
  G.endsAt = 0;
  go('collect');
  vn.busy();
  await until(() => [...G.works.values()].every(w => w.final || !w.text), COLLECT);
  await wait(0.5);
  const done = shuffle([...G.works].filter(([, w]) => w.strokes.length && w.text), vn.random);
  G.hall = done.map(([by, w], i) => ({ id: `${year}.${i}`, by, year, n: i + 1, prompt: w.text, strokes: w.strokes, at: w.at, stars: 0, fans: [] }));
  drawings.push(...G.hall);
  return G.hall.length > 0;
}

// The tear-off block: a page a second.
let leafShows = 0;
function leafFace(sec) {
  $('#block .leaf b').textContent = G.year;
  $('#block .leaf span').textContent = sec;
  leafShows = sec;
}
function tick() {
  const sec = Math.max(0, Math.ceil((G.endsAt - now()) / 1000));
  if (sec === leafShows) return;
  const top = $('#block .leaf'), torn = top.cloneNode(true);
  $('#block').append(torn);
  torn.animate([{ transform: 'none', opacity: 1 }, { transform: `translate(${u(-3 - rand() * 5)}, ${u(9)}) rotate(${-14 - rand() * 14}deg)`, opacity: 0 }], { duration: 520, easing: 'ease-in' }).onfinish = () => torn.remove();
  leafFace(sec);
  if (sec <= 10 && sec > 0) sfx.tick(sec <= 3); else sfx.tear();
}

// ---- the drawings go up, and the room gives out stars ----------------------------------------------------
async function showAndVote() {
  const n = G.hall.length, room = vn.timeLeft() - ENDING - SPARE - LANDING - (G.year === 2026 ? TITLE + COLLECT + showTime(n) + LANDING + SHORTEST : 0);
  const total = clamp(room, 14, showTime(n)), one = n <= ONE_BY_ONE;
  const each = one ? clamp((total - LAST_LOOK) / n, 1.6, 4.6) : (total - 6) / n;
  const endsAt = now() + total * 1000;
  for (const s of document.querySelectorAll('#show .sheet')) s.remove();
  const max = ballotPoints(n);
  vn.phoneState('*', { ballot: { r: G.r, items: G.hall.map(d => ({ id: d.id, n: d.n, text: d.prompt, d: pack(simplify(d.strokes, max)) })) } });
  Object.assign(G, { follow: one, now: G.hall[0].id, endsAt: one ? 0 : endsAt });
  const cap = $('#show .cap'), ask = $('#show .ask'), left = $('#show .left');
  cap.style.opacity = 1;
  ask.textContent = left.textContent = '';
  const cells = G.hall.map(() => new Sheet($('#show'), G.year, '', []));    // where each one goes
  arrange(cells, [50, 17.5, 46.5, 33.5], { gap: 1, max: 15 });
  for (const c of cells) c.el.classList.add('spot');
  show('show');
  if (!one) go('vote');
  for (const [i, d] of G.hall.entries()) {
    d.sheet = new Sheet($('#show'), G.year, String(d.n), d.strokes);
    d.sheet.place(3.5, 4, 43, { z: 9 });
    G.now = d.id;
    if (one) go('vote');
    cap.firstChild.textContent = d.prompt;
    fit(cap.firstChild, 5, 2.4);
    sfx.show(i);
    vn.busy();
    d.sheet.el.animate([{ opacity: 0, translate: `0 ${px() * 5}px` }, { opacity: 1, translate: '0 0' }], { duration: 220, easing: 'ease-out' });
    // It draws itself, then flies to its place on the right.
    const t0 = now(), took = Math.min(1500, each * 420);
    for (let k = 0; k < 1;) { k = Math.min(1, (now() - t0) / took); d.sheet.paint(k); await wait(0.03); }
    await wait(Math.max(0.1, each - (now() - t0) / 1000 - 0.25));
    d.sheet.el.style.transform = cells[i].el.style.transform;
    Object.assign(d.sheet.el.style, { transition: 'transform 420ms cubic-bezier(.4, 0, .2, 1)', zIndex: 2 });
    d.sheet.s = cells[i].s;
    sfx.pin();
    await wait(0.25);
  }
  for (const c of cells) c.el.remove();

  // All of them together, for a last look.
  cap.style.opacity = 0;
  ask.textContent = `Give your ${STARS} stars to the best of ${G.year}`;
  arrange(G.hall.map(d => d.sheet), [3.5, 8.6, 93, 42], { ms: 600 });
  Object.assign(G, { follow: false, now: null, endsAt: one ? now() + clamp((endsAt - now()) / 1000, 9, LAST_LOOK) * 1000 : Math.max(endsAt, now() + 5000) });
  go('vote');
  vn.busy();
  setTimeout(() => { for (const d of G.hall) d.sheet.paint(); }, 620);
  const spent = () => active().every(p => !G.hall.some(d => d.by !== p.id) || Object.values(G.ballots.get(p.id) ?? {}).reduce((a, b) => a + b, 0) === STARS);
  let shown = -1;
  await until(() => {
    const s = Math.max(0, Math.ceil((G.endsAt - now()) / 1000));
    if (s !== shown) { shown = s; left.textContent = s; if (s <= 5 && s > 0) sfx.tick(s <= 3); }
    return now() >= G.endsAt || spent();
  }, 60);
  await wait(spent() && now() < G.endsAt ? 1.2 : 0.3);
}

async function landing() {
  count(G.hall, G.ballots);
  G.endsAt = 0;
  go('landing');
  vn.busy();
  const all = shuffle(G.hall.flatMap(d => d.fans.flatMap(v => Array(G.ballots.get(v)[d.id]).fill({ d, color: roster.get(v).color }))), rand);
  $('#show .ask').textContent = all.length ? 'Here come the stars' : 'Nobody gave out any stars';
  $('#show .left').textContent = '';
  const step = Math.min(0.3, 2.8 / Math.max(1, all.length));
  for (const [i, { d, color }] of all.entries()) {
    const e = star(color), size = Math.min(5.2, 14 / Math.sqrt(d.stars));
    Object.assign(e.style, { width: u(size), height: u(size), left: u(0.4 + rand() * (19 - size)), top: u(21.4 - size * (0.75 + rand() * 0.5)) });
    d.sheet.stickers.append(e);
    e.animate([{ transform: `translate(0, ${px() * -6}px) scale(2.6) rotate(${rand() * 120 - 60}deg)`, opacity: 0 }, { transform: `rotate(${rand() * 40 - 20}deg)`, opacity: 1 }], { duration: 260, easing: 'cubic-bezier(.3, .8, .4, 1)', fill: 'forwards' });
    sfx.star(Math.floor(i / all.length * 12));
    await wait(step);
  }
  await wait(0.5);
  arrange(G.hall.map(d => d.sheet), [3.5, 8.6, 93, 42.5], { extra: 3, ms: 350 });
  for (const d of G.hall) d.sheet.name(roster.get(d.by));
  go('stars');
  for (const d of G.hall) if (d.stars && !roster.get(d.by).gone) vn.vibrate(d.by, 60);
  await wait(all.length ? 1.6 : 2.2);
  if (!all.length) return;

  const top = [...G.hall].sort(byStars), best = top.filter(d => d.stars === top[0].stars).slice(0, 3), F = $('#fave');
  for (const e of F.querySelectorAll('.sheet, .each')) e.remove();
  F.classList.toggle('many', best.length > 1);
  const from = d => `${plural(d.stars, 'star')} from ${plural(d.fans.length, 'person', 'people')}`;
  F.querySelector('.what').textContent = best.length > 1 ? `Tied for favorite of ${G.year}` : `The favorite of ${G.year}`;
  F.querySelector('.cap').textContent = best.length > 1 ? '' : best[0].prompt;
  F.querySelector('.by').replaceChildren(...(best.length > 1 ? [] : [tag(roster.get(best[0].by)), h('span', '', from(best[0]))]));
  best.forEach((d, i) => {
    const s = new Sheet(F, G.year, String(d.n), d.strokes);
    if (best.length === 1) s.place(4, 4.6, 42);
    else {
      const size = best.length === 2 ? 27 : 26, x = 50 + (i - (best.length - 1) / 2) * (size + 4) - size / 2;
      s.place(x, 11, size);
      const e = h('div', 'each', tag(roster.get(d.by)), h('div', '', d.prompt));
      Object.assign(e.style, { left: u(x), width: u(size) });
      F.append(e);
    }
    s.paint();
  });
  show('fave');
  sfx.favorite();
  vn.busy();
  await wait(4);
}

// ---- the calendar ----------------------------------------------------------------------------------------
function binder(parent, x, y, scale) {
  const c = h('div', 'cal', h('div', 'rings', ...Array.from({ length: 23 }, () => h('i'))));
  Object.assign(c.style, { left: u(x), top: u(y), transform: `scale(${scale})` });
  parent.append(c);
  return c;
}
/** Turn a page up and over the rings. */
const turn = el => el.animate([{ transform: 'rotateX(0deg)' }, { transform: 'rotateX(82deg)', opacity: 1, offset: 0.92 }, { transform: 'rotateX(88deg)', opacity: 0 }], { duration: 430, easing: 'ease-in', fill: 'forwards' }).finished;

function monthBlock(m) {
  const days = h('div', 'days', ...['S', 'M', 'T', 'W', 'T', 'F', 'S'].map(d => h('b', '', d)), ...monthCells(2027, m).map(d => h('span', '', d ? String(d) : '')));
  if (m === 11) days.lastChild.className = 'ring';     // the next party
  return h('div', 'month', h('h2', '', MONTHS[m]), days);
}
function leaf(d, months, artist, scale = 1) {
  const cv = h('canvas'), words = h('div', 'words', h('span', '', d.prompt)), n = months.length;
  if (artist) words.append(tag(artist));
  sharpen(cv, 36 * scale);
  paintSheet(cv, d.strokes);
  const grid = h('div', `months${n > 1 && n < 4 ? ' side' : ''}`, ...months.map(monthBlock));
  grid.style.gridTemplateColumns = `repeat(${n < 4 ? 1 : n < 5 ? 2 : 3}, 1fr)`;
  grid.style.setProperty('--f', n === 1 ? 2.3 : n === 2 ? 1.6 : n < 5 ? 1.3 : n < 7 ? 1.02 : 0.82);
  return h('div', 'leafp', cv, words, grid);
}
/** The cover, with an empty frame until there is a winner. */
function coverLeaf(book) {
  const el = h('div', 'leafp cover', h('div', 'y', '2027'));
  if (!book) { el.append(h('div', 'frame', '?'), h('div', 't', 'Who will be on the cover?')); return el; }
  const n = book.cover.length;
  el.canvases = book.cover.map((d, i) => {
    const cv = h('canvas', n > 1 ? 'quarter' : '');
    if (n > 1) Object.assign(cv.style, { left: u(3 + (i % 2) * 18.2), top: u(3.2 + (n === 2 ? 9.1 : Math.floor(i / 2) * 18.2)) });
    sharpen(cv, n > 1 ? 17.8 : 36);
    paintSheet(cv, []);
    return cv;
  });
  el.append(...el.canvases);
  const who = book.winners.map(id => roster.get(id));
  el.append(h('div', 't', ...(who.length ? [h('div', '', who.length > 1 ? 'Drawn by our winners' : 'Drawn by our winner'), ...who.slice(0, 4).map(tag)] : [h('div', '', 'Drawn by'), tag(roster.get(book.cover[0].by))])));
  if (who.length > 1) for (const t of el.querySelectorAll('.t .tag')) t.style.fontSize = u(2.6);
  if (n === 1) el.append(h('div', 'words', h('span', '', book.cover[0].prompt)));
  return el;
}

async function calendar() {
  G.rows = standings([...roster.values()].filter(p => !p.gone || drawings.some(d => d.by === p.id)), drawings);
  const book = bind(drawings, G.rows), pages = book.pages;
  go('calendar');
  vn.busy();
  const S = $('#calendar'), cal = binder(S, 5, 6, 1), blank = coverLeaf(null);
  blank.style.zIndex = 40;
  const leaves = pages.map((p, i) => { const el = leaf(p.drawing, p.months, roster.get(p.drawing.by)); el.style.zIndex = 30 - i; return el; });
  cal.append(blank, ...leaves);
  show('calendar');
  sfx.title();
  await wait(2);
  const each = clamp((vn.timeLeft() - 25) / Math.max(1, pages.length), 0.6, pages.length > 8 ? 1.15 : 1.9);
  for (const el of pages.length ? [blank, ...leaves.slice(0, -1)] : []) {
    sfx.flip();
    vn.busy();
    turn(el);
    await wait(each);
  }

  // Back to the front, now that somebody is on it.
  const front = coverLeaf(book);
  front.style.zIndex = 60;
  front.style.transform = 'rotateX(88deg)';
  sfx.roll(1);
  await wait(1);
  cal.append(front);
  front.animate([{ transform: 'rotateX(88deg)' }, { transform: 'rotateX(0deg)' }], { duration: 380, easing: 'cubic-bezier(.4, 0, .6, 1)', fill: 'forwards' });
  await wait(0.35);
  sfx.pin();
  sfx.auldLangSyne();
  shower();
  // Pages go from fewest stars to most, so someone with two is told about the better one.
  G.places = new Map([...pages.map(p => [p.drawing.by, p.months]), ...book.cover.map(d => [d.by, 'cover'])]);
  sendAll();
  const t0 = now();
  for (let k = 0; k < 1;) { k = Math.min(1, (now() - t0) / 1300); book.cover.forEach((d, i) => paintSheet(front.canvases[i], d.strokes, k)); await wait(0.03); }
  vn.busy();
  await wait(3);
  if (pages.length > 1) { glance(book); await wait(4.5); }
  return book;
}

/** The whole year on one wall. */
function glance(book) {
  const S = $('#glance');
  const cal = binder(S, 3.5, 15.5, 0.49), front = coverLeaf(book);
  book.cover.forEach((d, i) => paintSheet(front.canvases[i], d.strokes));
  cal.append(front);
  const head = h('div', 'abs big', 'Our 2027');
  Object.assign(head.style, { left: u(3.5), top: u(4), fontSize: u(7) });
  S.append(head);
  const sheets = book.pages.map(p => new Sheet(S, 2027, '', p.drawing.strokes));
  arrange(sheets, [51, 4, 45.5, 47.5], { gap: 1.2, max: 21, tilt: 0 });
  sheets.forEach((s, i) => {
    s.paint();
    const strip = s.el.querySelector('.strip');
    const months = book.pages[i].months;
    strip.replaceChildren(h('span', '', months.length > 1 ? `${MONTHS[months[0]].slice(0, 3)} to ${MONTHS[months.at(-1)].slice(0, 3)}` : MONTHS[months[0]]));
  });
  show('glance');
  sfx.show(0);
}

async function scores() {
  const rows = G.rows, two = rows.length > 10, per = two ? Math.ceil(rows.length / 2) : rows.length;
  const ht = Math.min(two ? 4.4 : 6, 39 / per), f = Math.min(two ? 2.2 : 3.2, ht * 0.62), cols = $('#scores .cols');
  const cell = n => h('span', n === null ? 'none' : '', n === null ? 'none' : String(n));
  cols.replaceChildren();
  if (!two) cols.style.left = cols.style.right = $('#scores .title').style.left = $('#scores .note').style.right = u(16);
  for (let i = 0; i < rows.length; i += per) {
    const col = h('div', '', h('div', 'row hd', h('span'), h('span'), h('span', '', '2026'), h('span', '', '2027'), h('span', '', 'Points')));
    col.style.setProperty('--f', f);
    col.style.setProperty('--h', ht);
    for (const r of rows.slice(i, i + per)) col.append(h('div', 'row', h('span', '', String(r.rank)), tag(r), cell(r.y26), cell(r.y27), h('b', '', String(r.total))));
    cols.append(col);
  }
  show('scores');
  sfx.favorite();
  go('scores');
  vn.busy();
  await wait(8.5);
}

function finish(book) {
  if (G.ended) return;
  G.ended = true;
  if (!book) return vn.end({ message: 'Nobody drew anything this time.' });
  const best = book.cover[0], top = G.rows[0].total;
  // For the show between games: the cover, and a year's best-liked drawing if it isn't on it.
  const picture = d => { const cv = h('canvas'); cv.width = cv.height = 800; paintSheet(cv, d.strokes); return cv; };
  const by = d => roster.get(d.by).name;
  if (book.winners.length) vn.highlight(`${by(best)} drew “${best.prompt}” for the cover of our 2027 calendar.`, { players: [best.by], emoji: '🖍️', image: picture(best), big: true });
  const other = [2026, 2027].map(y => drawings.filter(d => d.year === y).sort(byStars)[0]).filter(d => d && !book.cover.includes(d) && d.stars >= 3).sort(byStars)[0];
  if (other) vn.highlight(`${by(other)} drew “${other.prompt}” and got ${other.stars} stars for it.`, { players: [other.by], emoji: '🖍️', image: picture(other) });
  vn.end({
    ...(book.winners.length ? { winner: list(book.winners.map(id => roster.get(id).name)).slice(0, 40) } : {}),
    message: (book.winners.length ? `On the cover: ${best.prompt}` : 'Nobody gave out any stars.').slice(0, 120),
    scores: G.rows.map(r => ({ id: r.id, name: r.name, score: r.total, color: r.color, points: top ? Math.max(10, Math.round((100 * r.total) / top)) : 10 })),
  });
}

async function play() {
  for (const year of [2026, 2027]) {
    if (!await drawRound(year)) continue;      // nobody drew, or there is no time left for it
    await showAndVote();
    await landing();
  }
  if (!drawings.length) return finish(null);
  const book = await calendar();
  await scores();
  show($('#glance').children.length ? 'glance' : 'calendar');     // the engine's result box goes over the middle
  finish(book);
}

// ---- scraps of paper for the cover, and the clock ------------------------------------------------------------
const top = vn.canvas({ background: 'transparent' });
Object.assign(top.canvas.style, { zIndex: 5, pointerEvents: 'none' });
const scraps = [];
function shower() { for (let i = 0; i < 170; i++) scraps.push({ x: rand() * 100, y: -rand() * 40, vx: (rand() - 0.5) * 6, vy: 9 + rand() * 9, a: rand() * 6, va: (rand() - 0.5) * 9, w: 0.7 + rand() * 0.7, c: INK[1 + Math.floor(rand() * 8)] }); }
vn.loop(dt => {
  if (G.mode === 'draw' && G.endsAt) tick();
  sfx.tune(G.mode === 'draw' && G.endsAt > 0 && alive);
  const { ctx, width: W, height: H } = top, s = px();
  ctx.clearRect(0, 0, W, H);
  for (let i = scraps.length - 1; i >= 0; i--) {
    const p = scraps[i];
    p.x += (p.vx + Math.sin(p.a) * 3) * dt; p.y += p.vy * dt; p.a += p.va * dt;
    if (p.y > 60) { scraps.splice(i, 1); continue; }
    ctx.save();
    ctx.translate(W / 2 + (p.x - 50) * s, H / 2 + (p.y - 28) * s);
    ctx.rotate(p.a);
    ctx.fillStyle = p.c;
    ctx.fillRect(-p.w * s / 2, -p.w * s * 0.7, p.w * s, p.w * s * 1.4 * Math.abs(Math.cos(p.a * 1.6)));
    ctx.restore();
  }
});

// ---- people -----------------------------------------------------------------------------------------------------
let started = false;
vn.onStart(() => {
  if (started || !vn.inEngine) return;       // opened on its own there are no phones to draw on: it stays in the lobby
  started = true;
  play().catch(e => { if (e !== ABORT) throw e; });
});
vn.onEnd(() => { alive = false; sfx.stop(); });

// Newcomers draw with the time that's left, or give out stars now and draw next round. Nothing restarts for them.
vn.onJoin(p => {
  const was = roster.get(p.id);
  if (was) Object.assign(was, { name: p.name, color: p.color, gone: false });
  else roster.set(p.id, { id: p.id, name: p.name, color: p.color, seq: seq++, gone: false, face: null, sheet: null });
  if (G.mode === 'lobby') { lobby(); sfx.join(); }
  else if (G.mode === 'draw' && !G.works.has(p.id) && (!G.endsAt || G.endsAt - now() > LATE * 1000)) { enroll(roster.get(p.id)); countDone(); tellDone(); sfx.join(); }
  send(p.id);
});
vn.onLeave(p => {
  const c = roster.get(p.id);
  if (!c) return;
  if (G.mode === 'lobby') { c.sheet?.el.remove(); roster.delete(p.id); lobby(); } else c.gone = true;
});
vn.onInput((p, input) => {
  const d = input.type === 'custom' ? input.data : null, c = roster.get(p.id);
  if (!d || !c) return;
  const w = d.r === G.r && (G.mode === 'draw' || G.mode === 'collect') ? G.works.get(p.id) : null;
  switch (d.t) {
    case 'hi': return send(p.id);
    case 'face': {
      const strokes = unpack(d.d);
      if (G.mode !== 'lobby' || !strokes || !c.sheet) return;
      c.face = c.sheet.strokes = strokes;
      c.sheet.paint();
      return;
    }
    case 'pick':
      if (!w || typeof d.text !== 'string' || !d.text.trim()) return;
      w.text = d.text.trim().slice(0, 60);
      return send(p.id);
    case 'ink': case 'done': {
      const strokes = unpack(d.d);
      if (!w || !strokes || w.final) return;
      Object.assign(w, { strokes: simplify(strokes), at: now() });
      w.sheet.strokes = w.strokes;
      w.sheet.blur();
      if (d.t === 'ink') return;
      if (G.mode === 'collect') w.final = true;
      if (!w.done) sfx.handedIn();
      w.done = true;
      w.sheet.el.classList.add('done');
      countDone();
      if (G.mode === 'draw') { send(p.id); tellDone(); }
      return;
    }
    case 'more':
      if (!w || G.mode !== 'draw') return;
      w.done = false;
      w.sheet.el.classList.remove('done');
      countDone();
      tellDone();
      return send(p.id);
    case 'stars':
      if (G.mode !== 'vote' || d.r !== G.r || !ballotOk(d.v, G.hall, p.id)) return send(p.id);
      G.ballots.set(p.id, d.v);
      return sendSoon([p.id]);        // the phone shows its own stars already; this is for when it reloads
  }
});
addEventListener('resize', () => { for (const s of [...roster.values()].map(p => p.sheet)) if (s && G.mode === 'lobby') s.paint(); });

await Promise.all([document.fonts.load('20px Shrikhand'), document.fonts.load('700 20px Bricolage')]);
lobby();
vn.ready();
