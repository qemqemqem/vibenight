// Draw the Year, on the big screen. Two rounds: everyone draws 2026, then 2027. After each, the drawings go up one by
// one and the room gives out stars. The favorites become a 2027 calendar, with the winner's drawing on the cover.
// phone.js is the other half (its messages are listed there), rules.js decides who gets what, ink.js holds drawings.
import vn from '/sdk/vibenight.js';
import { gala, DEFAULTS, SCENES } from '/library/nye-gala/gala.js';
import { simplify, ballotPoints, pack, unpack, paintSheet } from './ink.js';
import { STARS, MONTHS, deal, ballotOk, count, byStars, standings, bind, monthCells, gridFor } from './rules.js';
import { SAMPLES } from './samples.js';
import { crayon, peek, peekStick, pencil } from './crayon.js';
import { waxText, doodles } from './wax.js';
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

const g = window.g = await gala({ scene: 'sky' });       // the night sky behind it all, and the lights

document.body.insertAdjacentHTML('afterbegin', `
<div id="wall">${doodles()}</div>
<div id="app">
  <section id="lobby"><div class="abs title"></div></section>
  <section id="year" class="off"><div class="abs num"></div><div class="abs line"></div></section>
  <section id="draw" class="off"><div class="abs head"></div>
    <div class="abs" id="block"><div class="under"></div><div class="under"></div><div class="leaf"><b></b><span></span><small>seconds</small></div></div>
    <div class="abs in"></div></section>
  <section id="show" class="off"><div class="abs cap"><div></div></div><div class="abs ask"></div><div class="abs big left"></div></section>
  <section id="fave" class="off"><div class="abs what"></div><div class="abs cap"></div><div class="abs by"></div><div class="abs star-of-it"></div></section>
  <section id="calendar" class="off"></section>
  <section id="glance" class="off"></section>
  <section id="scores" class="off"><div class="abs title"></div><div class="abs lanes"></div><div class="abs front"></div></section>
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
const svg = (cls, html, color) => { const e = h('div', cls); e.innerHTML = html; if (color) e.style.setProperty('--c', color); e.style.setProperty('--d', `${(-rand() * 4).toFixed(2)}s`); return e; };
/** The night sky, with these changes to it. The ball only hangs in the lobby and over the scores. */
function lights(values, s = 0.8) { g.to({ ...DEFAULTS, ...SCENES.sky, ...values }, s); if (g.ball.at.r) g.ball.to({ y: -14, light: 0 }, 0.8); }
/** Crayon lettering in place of what's in el. It's all there at once; colorIn() does it again, slowly. */
function wax(el, text, size, w, o = {}) {
  const c = waxText(text.split('\n'), { size, w, u: px(), ...o });
  Object.assign(c.style, { width: u(w), height: 'auto' });
  c.draw(1);
  el.replaceChildren(c);
  return c;
}
/** Color the lettering in over s seconds, with a big crayon doing the work. tall: the crayon's height in u. */
async function colorIn(canvas, s, tall, color = '#e3b45c') {
  const tool = svg('tool-at', pencil(), color), host = canvas.parentElement, wide = tall * 200 / 350, t0 = now();
  Object.assign(tool.style, { width: u(wide), height: u(tall) });
  host.append(tool);
  for (let k = 0; k < 1 && host.contains(tool);) {
    k = Math.min(1, (now() - t0) / (s * 1000));
    const [x, y] = canvas.draw(k * (2 - k) * 0.35 + k * 0.65);
    tool.style.transform = `translate(${u(x - wide / 2)}, ${u(y - tall * 0.971)}) rotate(24deg)`;
    if (rand() < 0.4) { const at = g.at(canvas, 0, 0); g.sparks({ x: at.x + x, y: at.y + y }, { count: 5, speed: 6 }); }
    await new Promise(requestAnimationFrame);
  }
  tool.animate([{ opacity: 1 }, { opacity: 0, translate: `${px() * 14}px ${px() * -16}px` }], { duration: 320, easing: 'ease-in', fill: 'forwards' }).onfinish = () => tool.remove();
}
/** First prize, with how many stars it took. */
const rosette = n => `<svg viewBox="0 0 100 150" aria-hidden="true"><path d="M30 78L16 142L34 130L46 146L54 90ZM70 78L84 142L66 130L54 146L46 90Z" fill="#17130d" stroke="#e3b45c" stroke-width="3" stroke-linejoin="round"/>
  <path d="${Array.from({ length: 32 }, (_, i) => { const a = i * Math.PI / 16, r = i % 2 ? 40 : 47; return `${i ? 'L' : 'M'}${(50 + r * Math.cos(a)).toFixed(1)} ${(50 + r * Math.sin(a)).toFixed(1)}`; }).join('')}Z" fill="#e3b45c" stroke="#17130d" stroke-width="3" stroke-linejoin="round"/>
  <circle cx="50" cy="50" r="30" fill="#fffaf0" stroke="#17130d" stroke-width="2.5"/><text x="50" y="${n > 9 ? 61 : 63}" text-anchor="middle" font-family="Shrikhand" font-size="${n > 9 ? 31 : 38}" fill="#17130d">${n}</text></svg>`;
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
  paint(progress = 1) { sharpen(this.canvas, this.s); return paintSheet(this.canvas, this.strokes, progress); }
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
  /** The crayon who drew it, looking over the top. Leave room for it: see HEAD. */
  artist(p, mood) {
    if (!this.who) {
      this.who = svg('artist', '', p.color);
      this.who.append(h('div', 'up'));
      const hands = h('div', 'hands', h('i'), h('i'));
      hands.style.setProperty('--c', p.color);
      this.el.append(this.who, hands);
    }
    if (this.mood === mood) return;
    this.mood = mood;
    this.who.firstChild.innerHTML = peek(mood);
    this.el.dataset.mood = mood;
  }
  /** How many stars it got, on a sticker that's as big on a small sheet as on a large one. */
  score(n) {
    const e = h('div', 'count', h('b', '', String(n)));
    e.style.fontSize = u(clamp(this.s * 0.22, 2.1, 3) * 20 / this.s);
    this.el.append(e);
  }
  /** Name it below the sheet, at a size that suits s. */
  name(p) {
    this.el.querySelector('.name')?.remove();
    // a long name gets smaller print before it gets cut
    const t = tag(p), size = clamp(Math.min(this.s * 0.19, (this.s + 1.2) / (0.6 * p.name.length + 1.85)), 1.35, 2);
    t.classList.add('name');
    t.style.setProperty('--k', size / 1.5 * 20 / this.s);
    t.firstChild.style.maxWidth = `${Math.max(3, (this.s + 1.4) / size - 1.85)}em`;
    this.el.append(t);
  }
}
/** Lay sheets out in a box as large as they'll go, the last row centered. extra: room for a line below each. */
const HEAD = 0.52;       // how far a crayon behind a sheet shows above it, as a share of the sheet's width
function arrange(sheets, [x, y, w, ht], { extra = 0, ms = 0, max = 30, gap = 1.3, tilt = 1.2, head = 0 } = {}) {
  if (!sheets.length) return;
  const g = gridFor(sheets.length, w, ht, { gap, tall: 1.08 + head, extra, max }), rowH = g.size * (1.08 + head) + extra + gap;
  const top = y + Math.max(0, (ht - (rowH * g.rows - gap)) / 2) + g.size * head;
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
      if (!w) return hold('You’re in!', G.year === 2026 ? 'You’ll vote first, then draw.' : 'You vote next.');
      return { ...base, s: 'draw', choices: w.choices, text: w.text, done: w.done, left, in: [...G.works.values()].filter(x => x.done).length, of: G.works.size };
    case 'collect': return w?.text ? { ...base, s: 'collect' } : hold('Pens down!');
    case 'vote': {
      if (!G.hall.some(d => d.by !== id)) return hold('Only you drew this time');
      const j = active().findIndex(p => p.id === id);
      return { ...base, s: 'vote', follow: G.follow, now: G.now, own: G.hall.find(d => d.by === id)?.id ?? null, off: Math.floor(Math.max(0, j) * G.hall.length / active().length), stars: G.ballots.get(id) ?? {}, left };
    }
    case 'landing': return hold('Time’s up');
    case 'stars': { const d = G.hall.find(x => x.by === id); return { ...base, s: 'stars', got: d ? d.stars : null, from: d?.fans.length ?? 0 }; }
    case 'calendar': return { ...base, s: 'calendar', ...(G.places ? { place: G.places.get(id) ?? null } : {}) };
    case 'scores': {
      const row = G.rows.find(x => x.id === id);
      return row ? { ...base, s: 'scores', rank: row.rank, tied: G.rows.filter(x => x.rank === row.rank).length > 1, of: G.rows.length, y26: row.y26, y27: row.y27, total: row.total } : hold('Thanks for playing!');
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
    sampleCal = binder($('#lobby'), 42, 4.6, 0.6);
    sampleCal.append(sampleLeaf(sampleAt));
    $('#lobby').append(h('div', 'abs parade', ...['smug', 'joy', 'work', 'smile', 'wow', 'joy'].map((mood, i) => svg('', crayon({ mood }), vn.palette[[2, 1, 7, 3, 4, 0][i]]))));
  } else if (people.length && sampleCal) { sampleCal.remove(); sampleCal = null; $('.parade').remove(); }
  for (const p of people) {
    if (!p.sheet) { p.sheet = new Sheet($('#lobby'), 2026, '', p.face ?? []); p.sheet.el.querySelector('.strip').replaceChildren(); }
  }
  arrange(people.map(p => p.sheet), WALL, { extra: 2.6, max: 16, ms: 300, head: HEAD });
  for (const p of people) { p.sheet.name(p); p.sheet.artist(p, p.face ? 'joy' : 'smile'); p.sheet.paint(); }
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
  arrange(all.map(([, w]) => w.sheet), [39, 2, 58.5, 51], { extra: 2.4, max: 18, ms, head: HEAD, gap: all.length > 12 ? 0.9 : 1.3 });
  for (const [id, w] of all) { w.sheet.name(roster.get(id)); w.sheet.blur(); feel(id, w); }
}
/** Thinking, drawing, done, or running out of time. */
function feel(id, w) {
  const late = G.endsAt > 0 && G.endsAt - now() < 10_000;
  w.sheet.artist(roster.get(id), w.done ? 'joy' : late ? 'worry' : w.strokes.length ? 'work' : 'smile');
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
  $('#year .line').textContent = year === 2026 ? 'What happened?' : 'What might happen?';
  wax($('#draw .head'), text, 3.7, 37);
  $('#draw').classList.toggle('y2027', year === 2027);
  for (const p of active()) enroll(p);
  countDone();
  show('year');
  colorIn(wax($('#year .num'), String(year), 25, 84, { align: 'center', seed: year, step: 1.5 }), 1.9, 27);
  sfx.title();
  lights({ dim: 0.1 });
  g.show(TITLE, 1.6, { top: 6, bottom: 20 });
  go('draw');
  vn.busy();
  await wait(TITLE);
  Object.assign(G, { startsAt: now(), endsAt: now() + seconds * 1000 });
  leafFace(Math.round(seconds));
  lights({ dim: 0.45 });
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
  if (sec === 10) for (const [id, w] of G.works) feel(id, w);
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
  ask.replaceChildren();
  left.textContent = '';
  const cells = G.hall.map(() => new Sheet($('#show'), G.year, '', []));    // where each one goes
  arrange(cells, [50, 17.5, 46.5, 33.5], { gap: 1, max: 15 });
  for (const c of cells) c.el.classList.add('spot');
  const tool = svg('tool-at', pencil());         // draws each one again, in the colors it was drawn in, so it gives nobody away
  Object.assign(tool.style, { width: u(13.7), height: u(24), zIndex: 10 });
  $('#show').append(tool);
  lights({ dim: 0.6 });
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
    tool.style.opacity = 1;
    for (let k = 0; k < 1;) {
      k = Math.min(1, (now() - t0) / took);
      const at = d.sheet.paint(k);
      if (at) { tool.style.setProperty('--c', at.color); tool.style.transform = `translate(${u(3.5 + at.x * 0.043 - 6.85)}, ${u(7.44 + at.y * 0.043 - 23.3)}) rotate(24deg)`; }
      await wait(0.03);
    }
    tool.style.opacity = 0;
    await wait(Math.max(0.1, each - (now() - t0) / 1000 - 0.25));
    d.sheet.el.style.transform = cells[i].el.style.transform;
    Object.assign(d.sheet.el.style, { transition: 'transform 420ms cubic-bezier(.4, 0, .2, 1)', zIndex: 2 });
    d.sheet.s = cells[i].s;
    sfx.pin();
    await wait(0.25);
  }
  for (const c of cells) c.el.remove();
  tool.remove();

  // All of them together, for a last look.
  cap.style.opacity = 0;
  wax(ask, `Give your ${STARS} stars to the best of ${G.year}`, 3.7, 82);
  arrange(G.hall.map(d => d.sheet), [3.5, 9, 93, 42], { ms: 600 });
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
  wax($('#show .ask'), all.length ? 'Here come the stars' : 'Nobody gave out any stars', 3.7, 82);
  $('#show .left').textContent = '';
  const step = Math.min(0.3, 2.8 / Math.max(1, all.length));
  for (const [i, { d, color }] of all.entries()) {
    const e = star(color), size = Math.min(5.2, 14 / Math.sqrt(d.stars));
    Object.assign(e.style, { width: u(size), height: u(size), left: u(0.4 + rand() * (19 - size)), top: u(21.4 - size * (0.75 + rand() * 0.5)) });
    d.sheet.stickers.append(e);
    e.animate([{ transform: `translate(0, ${px() * -6}px) scale(2.6) rotate(${rand() * 120 - 60}deg)`, opacity: 0 }, { transform: `rotate(${rand() * 40 - 20}deg)`, opacity: 1 }], { duration: 260, easing: 'cubic-bezier(.3, .8, .4, 1)', fill: 'forwards' });
    d.sheet.el.animate([{ rotate: '0deg' }, { rotate: `${rand() < 0.5 ? -2.5 : 2.5}deg` }, { rotate: '0deg' }], { duration: 200 });
    { const r = e.getBoundingClientRect(), k = px(); g.sparks({ x: (r.left + r.width / 2) / k, y: (r.top + r.height / 2) / k }, { count: 26, speed: 9 }); }
    sfx.star(Math.floor(i / all.length * 12));
    await wait(step);
  }
  await wait(0.5);
  // Who drew it? Up they come from behind their drawings.
  const most = Math.max(...G.hall.map(d => d.stars));
  arrange(G.hall.map(d => d.sheet), [3.5, 7.5, 93, 45.5], { extra: 2.6, ms: 350, head: HEAD });
  for (const d of G.hall) { d.sheet.name(roster.get(d.by)); d.sheet.score(d.stars); d.sheet.artist(roster.get(d.by), !d.stars ? 'sad' : d.stars === most ? 'joy' : 'smile'); }
  sfx.pin();
  go('stars');
  for (const d of G.hall) if (d.stars && !roster.get(d.by).gone) vn.vibrate(d.by, 60);
  await wait(all.length ? 1.6 : 2.2);
  if (!all.length) return;

  const top = [...G.hall].sort(byStars), best = top.filter(d => d.stars === top[0].stars).slice(0, 3), F = $('#fave');
  for (const e of F.querySelectorAll('.sheet, .each, .star-of-it > *')) e.remove();
  F.classList.toggle('many', best.length > 1);
  const from = d => `${plural(d.stars, 'star')} from ${plural(d.fans.length, 'person', 'people')}`;
  if (best.length > 1) wax(F.querySelector('.what'), `Tied for favorite of ${G.year}`, 5, 100, { align: 'center' });
  else wax(F.querySelector('.what'), `The favorite\nof ${G.year}`, 6, 47);
  F.querySelector('.cap').textContent = best.length > 1 ? '' : best[0].prompt;
  F.querySelector('.by').replaceChildren(...(best.length > 1 ? [] : [tag(roster.get(best[0].by)), h('span', '', from(best[0]))]));
  if (best.length === 1) F.querySelector('.by .tag').style.fontSize = u(clamp(27 / (0.56 * roster.get(best[0].by).name.length + 1.85), 1.8, 4));
  best.forEach((d, i) => {
    const s = new Sheet(F, G.year, String(d.n), d.strokes);
    if (best.length === 1) {
      s.place(4.5, 4.8, 41, { tilt: -1.6 });
      s.el.classList.add('framed');
      s.el.append(svg('rosette', rosette(d.stars)));
      F.querySelector('.star-of-it').append(svg('', crayon({ mood: 'joy', crown: true }), roster.get(d.by).color));
    }
    else {
      const size = best.length === 2 ? 24 : 23, x = 50 + (i - (best.length - 1) / 2) * (size + 6) - size / 2;
      s.place(x, 18, size);
      s.artist(roster.get(d.by), 'joy');
      const e = h('div', 'each', tag(roster.get(d.by)), h('div', '', d.prompt));
      Object.assign(e.style, { left: u(x), width: u(size) });
      F.append(e);
    }
    s.paint();
  });
  show('fave');
  lights({ searchlights: 0.9 }, 0.3);
  g.flash(0.9);
  g.show(4, 1.1, { left: 52, right: 96, top: 5, bottom: 12, colors: ['gold'] });
  g.glitter({ x: best.length > 1 ? 50 : 25, y: 58 }, { count: 260, spread: 22, up: 26 });      // from below, so that it doesn't cover the drawing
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
  const cast = who.length ? who.slice(0, 4) : [roster.get(book.cover[0].by)];
  el.append(h('div', 't', who.length > 1 ? 'Drawn by our winners' : who.length ? 'Drawn by our winner' : 'Drawn by'),
    h('div', 'cast', ...cast.map(p => { const e = h('div', '', svg('', crayon({ mood: 'joy', crown: who.length > 0 }), p.color), tag(p)); e.style.setProperty('--room', u(Math.min(30, 46 / cast.length - 1.5))); e.lastChild.style.fontSize = u(clamp(Math.min(30, 46 / cast.length - 1.5) / (0.56 * p.name.length + 1.9), 1.5, 3)); return e; })));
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
  lights({ dim: 0.35 });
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
  lights({ searchlights: 0.7 }, 0.3);
  g.flash(1);
  g.show(8, 1.5, { top: 3, bottom: 16 });
  for (const x of [2, 98]) g.confetti({ x, y: 55 }, { count: 130, spread: 14, up: 46, colors: ['gold', [0.05, 0.05, 0.06]] });      // no white: it glares on the paper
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
  const head = h('div', 'abs');
  Object.assign(head.style, { left: u(2.5), top: u(1.6) });
  S.append(head);
  wax(head, 'Our 2027', 7.6, 46);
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

/** Everybody stands in the crayon box, and climbs out of it a star at a time. Whoever is still climbing at the end has won. */
async function scores() {
  const rows = [...G.rows].sort((a, b) => roster.get(a.id).seq - roster.get(b.id).seq), n = rows.length, best = Math.max(1, G.rows[0].total);
  const few = n <= 10, col = few ? Math.min(12, 84 / n) : 86 / n, wide = Math.min(col * (few ? 0.64 : 0.84), 7.4), left = 53 - (col * n) / 2, rim = few ? 44.6 : 38.5;
  const face = wide * 212 / 120, low = face * 0.92, high = rim - 16.5 - low, W = $('#scores .lanes'), front = $('#scores .front');
  wax($('#scores .title'), 'Final scores', 5.2, 40);
  $('#scores').style.setProperty('--rim', u(rim));
  const num = (v, cls) => h('span', cls, v === null ? '–' : String(v));
  const lanes = rows.map((r, i) => {
    const stick = svg('stick', `<div class="top">${peekStick('smile')}</div><div class="rest"></div>`, r.color), lane = h('div', 'lane', stick, h('b', '', '0'));
    Object.assign(lane.style, { left: u(left + i * col + (col - wide) / 2), width: u(wide) });
    lane.style.setProperty('--wide', u(wide));
    lane.style.setProperty('--num', u(clamp(col * 0.8, 2, 4)));
    const name = h('div', 'nm', tag(r));
    const cell = h('div', 'cell', name, num(r.y26, 'y26'), num(r.y27, 'y27'));
    Object.assign(cell.style, { left: u(left + i * col), width: u(col) });
    cell.style.setProperty('--nf', u(few ? clamp((col - 0.6) / (0.56 * Math.max(...r.name.split(/\s+/).map(w => w.length)) + 1.85), 1.2, 2.1) : clamp(Math.min(col * 0.52, 9.2 / (0.62 * r.name.length + 2)), 1.2, 1.8)));
    return { r, lane, stick, cell };
  });
  W.replaceChildren(...lanes.map(l => l.lane));
  front.className = `abs front${few ? '' : ' many'}`;
  Object.assign(front.style, { left: u(left - 9), width: u(col * n + 11) });
  for (const l of lanes) l.cell.style.left = u(parseFloat(l.cell.style.left.match(/[\d.-]+(?=\))/)[0]) - (left - 9));
  front.replaceChildren(h('div', 'keys', h('span', 'y26', '2026'), h('span', 'y27', '2027')), ...lanes.map(l => l.cell));
  const climb = (l, v) => { const y = low + (v / best) * high; l.stick.style.transform = `translateY(${u(-y)})`; l.lane.lastChild.style.transform = `translateY(${u(-y)})`; };
  for (const l of lanes) climb(l, 0);
  lights({ city: 1, dim: 0.15 });
  g.ball.set({ x: innerWidth / px() - 11, y: -8, r: 5.2, light: 1 });
  g.ball.to({ y: 9 }, 1.6);
  show('scores');
  go('scores');
  vn.busy();
  await wait(0.8);
  const t0 = now(), T = 3400;
  for (let k = 0; k < 1;) {
    k = Math.min(1, (now() - t0) / T);
    const at = best * (1 - (1 - k) ** 1.6);
    for (const l of lanes) {
      if (l.done) continue;
      const v = Math.min(l.r.total, at);
      climb(l, v);
      if (l.lane.lastChild.textContent !== String(Math.floor(v))) l.lane.lastChild.textContent = String(Math.floor(v));
      if (v < l.r.total && k < 1) continue;
      l.done = true;
      l.lane.lastChild.textContent = String(l.r.total);
      const first = l.r.total === best && l.r.total > 0;
      l.stick.firstChild.innerHTML = peekStick(first ? 'joy' : l.r.total ? 'smile' : 'sad', first);
      l.lane.classList.add('out');
      if (first) {
        l.lane.classList.add('first');
        const at = g.at(l.stick, 0.5, 0);
        g.flash(0.8);
        g.glitter({ x: at.x, y: at.y - 2 }, { count: 360, spread: 20, up: 18 });
        g.show(5, 1.5, { top: 5, bottom: 18 });
      }
      if (l.r.total) sfx.star(Math.floor((l.r.total / best) * 11));
    }
    await wait(0.016);
  }
  sfx.favorite();
  await wait(8.5 - 4.2);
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
  lights({ city: 1, dim: 0.3 });
  show($('#glance').children.length ? 'glance' : 'calendar');     // the engine's result box goes over the middle
  finish(book);
}

// ---- the clock ------------------------------------------------------------------------------------------------
vn.loop(() => {
  if (G.mode === 'draw' && G.endsAt) tick();
  sfx.tune(G.mode === 'draw' && G.endsAt > 0 && alive);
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
      c.sheet.artist(c, strokes.length ? 'joy' : 'smile');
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
      if (d.t === 'ink') return feel(p.id, w);
      if (G.mode === 'collect') w.final = true;
      if (!w.done) sfx.handedIn();
      w.done = true;
      w.sheet.el.classList.add('done');
      feel(p.id, w);
      countDone();
      if (G.mode === 'draw') { send(p.id); tellDone(); }
      return;
    }
    case 'more':
      if (!w || G.mode !== 'draw') return;
      w.done = false;
      w.sheet.el.classList.remove('done');
      feel(p.id, w);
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

await Promise.all([document.fonts.load('20px Shrikhand'), document.fonts.load('600 20px Jost')]);
g.ball.set({ x: 33, y: 7.6, r: 4.8 });
lobby();
colorIn(wax($('#lobby .title'), 'Draw\nthe Year', 7.8, 42, { step: 0.62 }), 1.5, 20);
vn.ready();
// A slow machine: hold the crayons still and spend the time on the drawings.
setInterval(() => document.body.classList.toggle('calm', vn.fps < (document.body.classList.contains('calm') ? 50 : 28)), 3000);
