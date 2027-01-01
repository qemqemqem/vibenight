// Gossip Chain, on the big screen. Everyone writes a sentence; then all the chains pass along together, drawn, said,
// drawn again, each person seeing only the step before theirs. Then the big screen plays them back.
// phone.js is the other half (its messages are listed there), rules.js decides who gets what, ink.js holds drawings,
// chain.js is the gold chain that runs through all of it, and nye-gala is the city, the mirror ball and the fireworks.
import vn from '/sdk/vibenight.js';
import { gala, uPx as px } from '/library/nye-gala/gala.js';
import { simplify, pack, unpack, paintSheet } from './ink.js';
import * as R from './rules.js';
import { drawChain, along, ready, Rope, PITCH } from './chain.js';
import { EXAMPLE } from './samples.js';
import * as sfx from './sound.js';

const LATE = { write: 9, draw: 14, tell: 9 };   // someone who walks in with this many seconds left still gets a turn
const SCORES = 8.5;                               // how long the points stay up before the engine's result box
const PHONE_POINTS = 520, OWN_POINTS = 1000;      // how much of a drawing goes back to phones: in the show, and in your own chain
const ABORT = Symbol('abort');

const [STARTERS, g] = await Promise.all([fetch(new URL('./starters.json', import.meta.url)).then(r => r.json()), gala({ scene: 'city' })]);

document.body.insertAdjacentHTML('afterbegin', `
<canvas id="gold"></canvas>
<div id="cast"></div>
<div id="app">
  <section id="lobby"><div class="abs display title gilt">Gossip <br>Chain</div><div class="abs" id="demo"><div class="world"></div></div></section>
  <section id="work" class="off"><div class="abs display head"></div><div class="abs display clock"></div><div class="abs steps"></div><div class="abs at"></div><div class="abs side"><div class="sub"></div><div class="in"></div></div></section>
  <section id="show" class="off"><div class="abs display which"></div><div class="world"></div>
    <div class="abs off" id="verdict"></div></section>
  <section id="page" class="off"><div class="abs display head">Other chains</div><div class="abs rows"></div></section>
  <section id="scores" class="off"><div class="abs display title gilt">Final scores</div><div class="abs key"></div><div class="abs lanes"></div><div class="abs rail"></div></section>
</div>`);

// ---- helpers -------------------------------------------------------------------------------
const $ = s => document.querySelector(s);
const h = (tag, cls = '', ...kids) => { const e = document.createElement(tag); if (cls) e.className = cls; e.append(...kids); return e; };
const html = text => { const t = document.createElement('template'); t.innerHTML = text; return t.content.firstChild; };
const u = n => `calc(var(--u) * ${+n.toFixed(3)})`;       // u: 1% of the stage's width; px() is 1u in CSS px
const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));
const plural = (n, word, words = `${word}s`) => `${n} ${n === 1 ? word : words}`;
const list = names => (names.length < 3 ? names.join(' and ') : `${names.slice(0, -1).join(', ')} and ${names.at(-1)}`);
const now = () => performance.now();
const rand = vn.rng();       // for looks; decisions use vn.random(), which is the same on every screen
const again = (el, cls) => { el.classList.remove(cls); void el.offsetWidth; el.classList.add(cls); };
const still = matchMedia('(prefers-reduced-motion: reduce)');
const HEART = '<svg viewBox="0 0 32 32" aria-hidden="true"><path d="M16 29C5 21 2 15 2 10a7.4 7.4 0 0 1 14-3.4A7.4 7.4 0 0 1 30 10c0 5-3 11-14 19Z"/></svg>';
const who = p => { const t = h('span', 'who', h('i', '', p.name)); t.style.setProperty('--c', p.color); return t; };
/** A long name gets smaller to fit w u, and if that isn't enough it loses its end. */
function slim(t, w, least = 0.72) {
  const room = w * px();
  for (let k = 1; k >= least && t.offsetWidth > room; k -= 0.05) t.style.fontSize = `${k.toFixed(2)}em`;
  if (t.offsetWidth > room) t.style.maxWidth = u(w);
}
/** The largest font size (in u) from max down to min at which text fits a box of w × ht u. */
function fit(el, max, min, w, ht) {
  for (let size = max; size >= min; size -= 0.2) {
    el.style.fontSize = u(size);
    if (el.scrollHeight <= ht * px() + 1 && el.scrollWidth <= w * px() + 1) return;
  }
}
const words = (text, live) => h('div', 'words', ...(live ? text.split(' ').flatMap((w, i) => { const s = h('span', 'word', w); s.style.setProperty('--i', i); return i ? [' ', s] : [s]; }) : [text]));
const print = (strokes, size, progress) => { const c = h('canvas'); c.width = c.height = Math.round(clamp(size * px() * Math.min(2, devicePixelRatio || 1), 60, 1100)); paintSheet(c, strokes, progress); return h('div', 'sheet', c); };
/** A cut gem on a ring, in somebody's color. */
const GEM = '<svg class="gem" viewBox="0 0 40 60" aria-hidden="true"><circle cx="20" cy="6.5" r="4.4" fill="none" stroke="#e9bf6b" stroke-width="2.2"/><g><path d="M20 10L35 31L20 58L5 31Z" fill="var(--c)"/><path d="M20 10L5 31L13 31L20 20Z" fill="#fff" fill-opacity=".62"/><path d="M20 10L35 31L27 31L20 20Z" fill="#fff" fill-opacity=".3"/><path d="M5 31L20 58L20 44L13 31Z" fill="#000" fill-opacity=".18"/><path d="M35 31L20 58L20 44L27 31Z" fill="#000" fill-opacity=".46"/><path d="M20 20L27 31L13 31Z" fill="#fff" fill-opacity=".24"/></g></svg>';
/** What the room looks like behind each page: quiet while people read. */
const ROOM = { lobby: { dim: 0.12, wash: 0.2, stars: 1 }, work: { dim: 0.55, wash: 0, stars: 0.6 }, show: { dim: 0.62, wash: 0, stars: 0.6 }, page: { dim: 0.68, wash: 0, stars: 0.5 }, scores: { dim: 0.45, wash: 0, stars: 0.7 } };
let page = 'lobby';
function show(id) {
  page = id;
  for (const s of document.querySelectorAll('#app > section')) s.classList.toggle('off', s.id !== id);
  $('#cast').classList.toggle('off', id !== 'lobby' && id !== 'work');
  g.to(ROOM[id], 0.9);
  hangBall();
}

// ---- the gold --------------------------------------------------------------------------------
// Every chain on the screen is on one canvas under the page, redrawn each frame: cards and gems cover the chain's ends.
const gold = $('#gold'), gc = gold.getContext('2d');
let S = { k: 1, x: 0, y: 0, wide: 100 };     // the stage on that canvas: 1u in its pixels, its top left corner, the window's width in u
function sizeGold() {
  const dpr = Math.min(1.5, devicePixelRatio || 1), w = Math.round(innerWidth * dpr), t = Math.round(innerHeight * dpr), k = px() * dpr;
  if (gold.width !== w || gold.height !== t) { gold.width = w; gold.height = t; }
  S = { k, x: (w - 100 * k) / 2, y: (t - 56.25 * k) / 2, wide: w / k };
}
/** Links whose places are in u from the stage's top left. */
function lay(links, half, t, more = {}, to = gc) {
  for (const l of links) { l.x = S.x + l.x * S.k; l.y = S.y + l.y * S.k; }
  drawChain(to, links, { half: half * S.k, t: still.matches ? 0 : t, ...more });
}
/** From the stage's u to the window's, which is what the light show uses. */
const inWindow = (x, y) => ({ x: x + (S.wide - 100) / 2, y: y + S.y / S.k });

// ---- one chain of the game, card by card -----------------------------------------------------
const WIDE = 36, STEP = 48, MID = WIDE / 2, LINK = 1.16, HOLD = 0.55, GROW = 420;      // HOLD: how far a clasp reaches past its card
class Track {
  /** at: the corner of its box on the stage, in u. from: chains fade out to the left of here. */
  constructor(el, { at = () => [0, 0], from = -100 } = {}) { Object.assign(this, { el, at, from, items: [], view: { x: 32, y: 5.6, s: 1 }, move: null }); }
  clear() { this.items = []; this.el.replaceChildren(); this.el.classList.remove('small'); }
  add(link, { live = true, replay = 2.4 } = {}) {
    const i = this.items.length, el = h('div', `link${live ? ' new' : ''}`), it = { link, el, at: now(), replay, wait: i ? 620 : 420 };
    el.style.left = u(i * STEP);
    el.style.setProperty('--wait', `${i ? 0.3 : 0.12}s`);
    if (link.kind === 'draw') {
      const sheet = print(link.strokes, WIDE, live ? 0 : 1);
      it.canvas = sheet.firstChild;
      el.append(sheet);
    } else el.append(h('div', 'note', it.text = words(link.text, live)));
    if (i) {
      this.items.at(-1).el.append(h('i', 'clasp b'));
      el.append(h('i', 'clasp a'));
      it.rope = new Rope({ x: (i - 1) * STEP + WIDE + HOLD, y: MID }, { x: i * STEP - HOLD, y: MID }, LINK, 1.05);
    }
    if (link.name) el.append(h('div', 'cap', who(link), heartsOf(link)));
    this.el.append(el);
    if (it.text) fit(it.text, 5, 2.2, WIDE - 6, 27);
    if (link.name) slim(el.querySelector('.who'), 27);
    this.items.push(it);
    return it;
  }
  cam(x, y, s, ms) { const to = { x, y, s }; if (ms) this.move = { from: { ...this.view }, to, at: now(), ms }; else { this.move = null; this.view = to; this.aim(); } }
  aim() { const v = this.view; this.el.style.transform = `translate(${u(v.x)}, ${u(v.y)}) scale(${v.s.toFixed(4)})`; }
  /** Link i on the right with the one before it on the left, or the first one alone. */
  focus(i, ms = 700) { this.cam(i ? 100 - (100 - STEP - WIDE) / 2 - WIDE - i * STEP : (100 - WIDE) / 2, 5.6, 1, ms); }
  /** The whole chain in a band along the bottom. */
  overview(ms = 800) {
    const w = (this.items.length - 1) * STEP + WIDE, s = Math.min(0.42, 92 / w);
    this.el.classList.add('small');
    this.cam((100 - w * s) / 2, 43.4 - (WIDE + 6) * s / 2, s, ms);
  }
  paint(t, dt) {
    if (this.move) {
      const m = this.move, k = Math.min(1, (now() - m.at) / m.ms), e = 1 - (1 - k) ** 3;
      for (const p in this.view) this.view[p] = m.from[p] + (m.to[p] - m.from[p]) * e;
      this.aim();
      if (k >= 1) this.move = null;
    }
    const [ox, oy] = this.at(), v = this.view;
    for (const it of this.items) {
      if (it.canvas && !it.done) {
        const k = (now() - it.at - it.wait) / (it.replay * 1000);
        it.done = k >= 1;
        paintSheet(it.canvas, it.link.strokes, clamp(k, 0, 1));
      }
      const r = it.rope;
      if (!r) continue;
      // The chain grows out of the last card, a link at a time, and the next card closes it.
      const age = now() - it.at, k = it.el.classList.contains('new') ? age / GROW : 1;
      r.shown = k >= 1 ? r.n : r.n * k;
      r.move(dt);
      if (k >= 1 && !it.shut) { it.shut = true; if (it.el.classList.contains('new')) { for (const p of r.p) p.oy -= 0.05; const p = r.b; this.onshut?.(ox + v.x + p.x * v.s, oy + v.y + p.y * v.s); } }
      const links = r.links();
      for (const l of links) {
        const landed = age - (l.i + 0.5) / r.n * GROW;
        l.flash = k < 1 || landed < 260 ? clamp(1 - landed / 260, 0, 1) * 0.9 : 0;
        l.x = ox + v.x + l.x * v.s;
        l.y = oy + v.y + l.y * v.s;
        l.alpha = clamp((l.x - this.from) / 5, 0, 1);
      }
      if (links.some(l => l.alpha > 0 && l.x > -4 && l.x < S.wide)) lay(links.filter(l => l.alpha > 0), LINK * v.s, t);
    }
  }
}
/** The heart count of a link, kept up to date while it's on screen. */
function heartsOf(link) {
  const el = h('span', 'hearts', html(HEART), h('em'));
  link.badge = el;
  drawHearts(link);
  return el;
}
function drawHearts(link) {
  if (!link.badge) return;
  link.badge.lastChild.textContent = link.hearts.size;
  link.badge.classList.toggle('some', link.hearts.size > 0);
}
function flyHeart(link) {
  const at = link.badge?.closest('.link, .cell');
  if (!at) return;
  const f = html(HEART);
  f.classList.add('fly');
  f.style.left = `${12 + rand() * 70}%`;
  f.style.setProperty('--r', `${rand() * 40 - 20}deg`);
  f.addEventListener('animationend', () => f.remove());
  at.append(f);
  again(link.badge, 'bump');
}

// ---- the players and the game ----------------------------------------------------------------
const roster = new Map();      // id → { id, name, color, gone, met: Map(id → times), early, at }
const G = { mode: 'lobby', step: 0, steps: 5, speed: 1, kind: 'write', endsAt: 0, tasks: new Map(), chains: [], shows: [], shown: new Set(), at: 0, verdict: null, survived: [], rows: [], ended: false };
// tasks: player id → { chain, hand (the link they were given), draft, done, final, ideas }
// at: which link of a chain is up; shown: chains the big screen is through with
const here = () => [...roster.values()].filter(p => !p.gone);
const working = () => here().filter(p => G.tasks.has(p.id));
let seq = 0, deck = [];
const ideas = () => { if (deck.length < 4) deck = R.shuffled(STARTERS, vn.random); return deck.splice(0, 4); };
const allLinks = () => [...new Set(G.chains.flatMap(c => c.links))];

let alive = true;
async function wait(s) { await new Promise(r => setTimeout(r, s * 1000)); if (!alive) throw ABORT; }
/** Wait until fn() is true, or for at most s seconds. */
async function until(fn, s) { const end = now() + s * 1000; while (now() < end && !fn()) await wait(0.05); }
const time = () => Math.min(600, vn.timeLeft());

// ---- what phones show -------------------------------------------------------------------------
const wired = new WeakMap();
function wire(link, points) {
  let w = wired.get(link);
  if (!w) wired.set(link, w = {});
  return w[points] ??= { key: link.key, id: link.by, name: link.name, color: link.color, kind: link.kind, ...(link.kind === 'draw' ? { d: pack(simplify(link.strokes, points)) } : { text: link.text }) };
}
/** The chain this person started, or the first one they had a hand in; not while it's still to come on the big screen. */
function ownChain(id) {
  const mine = G.chains.filter(c => c.links.length > 1 && c.links.some(l => l.by === id));
  const c = mine.filter(c => c.links[0].by === id).sort((a, b) => b.links.length - a.links.length)[0] ?? mine[0];
  if (!c || (G.mode !== 'scores' && G.shows.some(s => (s.page ?? [s.full]).includes(c)) && !G.shown.has(c))) return null;
  return { mine: c.links[0].by === id, links: c.links.map(l => wire(l, OWN_POINTS)) };
}
// All of it each time, so that a reloaded phone is right at once.
function snapshot(id) {
  const t = G.tasks.get(id), left = Math.max(0, G.endsAt - now()), p = roster.get(id);
  const hold = (big, ...lines) => ({ s: 'wait', big, lines });
  switch (G.mode) {
    case 'lobby': return { s: 'write', k: 1, of: 0, ideas: p.ideas, done: !!p.early?.done, text: p.early?.draft ?? '' };
    case 'work':
      if (!t) return hold('You’re in!', 'You’re up next.');
      return { s: G.kind, k: G.step, of: G.steps, left, done: t.done, ideas: t.ideas, text: typeof t.draft === 'string' && G.kind !== 'draw' ? t.draft : '',
        ...(t.hand ? { hand: t.hand.kind === 'draw' ? { d: t.hand.wire ??= pack(t.hand.strokes) } : { text: t.hand.text } } : {}) };
    case 'collect': return t ? { s: 'collect', k: G.step, kind: G.kind } : hold('Time’s up!', 'You’re up next.');
    case 'show': return { s: 'show', me: id, gave: allLinks().filter(l => l.hearts.has(id)).map(l => l.key), said: G.verdict?.votes.get(id) ?? null, chain: ownChain(id) };
    case 'scores': {
      const r = G.rows.find(r => r.id === id);
      if (!r) return hold('That’s all!', 'Thanks for playing!');
      return { s: 'scores', rank: r.rank, of: G.rows.length, tied: G.rows.filter(o => o.rank === r.rank).length > 1, drawings: r.drawings, sentences: r.sentences, intact: r.intact, total: r.total, chain: ownChain(id) };
    }
    default: throw new Error(`unknown mode ${G.mode}`);
  }
}
/** What every phone shares: how many are done, or what's on the big screen. */
function shared() {
  if (G.mode === 'show' && G.now) {
    return { show: { id: G.now.id, chains: G.now.chains.map(c => c.links.slice(0, G.now.page ? undefined : G.at + 1).map(l => wire(l, PHONE_POINTS))), page: G.now.page, ask: !!G.verdict?.open } };
  }
  const w = working();
  return { count: { k: G.step, in: w.filter(p => G.tasks.get(p.id).done).length, of: w.length } };
}
// The server drops what a projector sends past 200 messages in a second. So updates wait in here, once per phone, and
// go out as they are by then. Usually that's at once.
const PER_SECOND = 110, due = new Set();
let sent = [];
function flush() {
  const t = now();
  sent = sent.filter(at => t - at < 1000);
  for (const id of due) {
    if (sent.length >= PER_SECOND) return;
    due.delete(id);
    sent.push(t);
    if (id === '*') vn.phoneState('*', shared()); else if (roster.has(id)) vn.phoneState(id, snapshot(id));
  }
}
const tell = id => { due.add(id); flush(); };
const tellAll = () => { for (const p of here()) due.add(p.id); flush(); };
let counting = 0;
const tellCount = () => { counting ||= setTimeout(() => { counting = 0; if (G.mode === 'work') tell('*'); }, 500); };
setInterval(flush, 100);

// ---- the necklace: everyone hangs from it by a gem ---------------------------------------------
const cast = $('#cast'), ROW = 11;
const rowsFor = n => (n <= 10 ? 1 : n <= 2 * ROW ? 2 : 3);
// By how many rows there are, in u: a name's size, the room for a row, a gem's height, how far the chain sags, half a link.
const HANG = { lobby: [[1.9, 0, 3.7, 2.6, 1], [1.55, 8.3, 2.7, 1.5, 0.78], [1.5, 7.3, 2.3, 1.2, 0.66]], work: [[2.1, 0, 4.4, 3, 1.12], [1.7, 9.4, 3.1, 1.7, 0.84], [1.5, 8, 2.6, 1.3, 0.7]] };
const TOP = 1.1, BALL = { lobby: 3.7, work: 2.5 };
let passed = -1e9;                 // when the chains last went along to the next person: a light runs down the necklace
const curve = (row, [, room, , sag]) => f => ({ x: -2.5 + (S.wide + 5) * f, y: TOP + row * room + 4 * f * (1 - f) * sag });
const hanging = () => { const people = here(), rows = rowsFor(people.length); return { people, rows, per: Math.ceil(people.length / rows) || 0, look: HANG[page === 'lobby' ? 'lobby' : 'work'][rows - 1] }; };
/** The mirror ball hangs from the middle of the lowest row, and is out of the picture while the chains are played back. */
function hangBall() {
  sizeGold();
  const { rows, look } = hanging(), r = BALL[page] ?? 0, low = curve(rows - 1, look)(0.5).y, mid = S.wide / 2, top = S.y / S.k;
  if (page === 'scores') return void (g.ball.set({ x: mid + 38, y: -8, r: 4.2, cord: -2, light: 0.7 }), g.ball.to({ y: top + 6.6 }, 1.4));
  if (!r) return void g.ball.to({ y: -9, cord: -14 }, 0.9);
  const y = top + low + r + 1.6;
  if (g.ball.at.r === 0) g.ball.set({ x: mid, y, r, cord: top + low });
  g.ball.to({ x: mid, y, r, cord: top + low, light: page === 'lobby' ? 1 : 0.45 }, 0.9);
}
const neck = document.createElement('canvas'), nc = neck.getContext('2d');       // it hardly moves, so it's only drawn twenty times a second
let neckAt = 0;
function drawNecklace(t) {
  const run = (now() - passed) / 1100;
  if (now() - neckAt > (run < 1 ? 0 : 48) || neck.width !== gold.width || neck.height !== gold.height) {
    neckAt = now();
    neck.width = gold.width;       // which clears it
    neck.height = gold.height;
    string(t, run);
  }
  gc.drawImage(neck, 0, 0);
}
function string(t, run) {
  const { people, rows, per, look } = hanging(), [size, , tall, , half] = look, W = S.wide;
  for (let r = 0; r < rows; r++) {
    const mine = people.slice(r * per, (r + 1) * per), at = curve(r, look), row = along(at, half), last = r === rows - 1;
    // Half of them go on each side of the ball.
    const gap = last ? 9 : 0, left = Math.ceil(mine.length / 2), slot = Math.min(last && mine.length < 7 ? 13 : 99, (W - 2 - gap) / 2 / Math.max(1, last ? left : mine.length / 2));
    if (run < 1) for (const l of row.links) l.flash = clamp(1 - Math.abs(l.f - run * 1.1) * 22, 0, 1) * 0.8;
    mine.forEach((p, j) => {
      const x = !last ? W / 2 + (j - (mine.length - 1) / 2) * slot : j < left ? W / 2 - gap / 2 - (left - j - 0.5) * slot : W / 2 + gap / 2 + (j - left + 0.5) * slot;
      const l = row.links.reduce((a, b) => (Math.abs(b.x - x) < Math.abs(a.x - x) ? b : a));
      hang(p, l.x, l.y + row.half * (l.i % 2 ? 0.2 : 0.5), tall, size, slot);
    });
    for (const l of row.links) l.x -= (W - 100) / 2;
    lay(row.links, row.half, t, {}, nc);
  }
}
/** x, y: where the gem's ring goes, in u from the window's left and the stage's top. They only move when the row changes. */
function hang(p, x, y, tall, size, slot) {
  if (!p.el) {
    p.el = h('div', 'pend', html(GEM), h('span', 'nm', p.name));
    p.el.style.setProperty('--c', p.color);
    cast.append(p.el);
    p.landed = false;
    p.lit = undefined;
  }
  const want = [x, y, tall, size, slot, px(), p.name].map(v => v.toFixed?.(2) ?? v).join(' ');
  if (p.hung !== want) {
    p.hung = want;
    p.el.style.cssText = `--c: ${p.color}; --tall: ${u(tall)}; --slot: ${u(slot - 0.3)}; --text: ${u(size)}; transform: translate(${u(x)}, ${u(y + S.y / S.k)})`;
    const nm = p.el.lastChild;
    nm.textContent = p.name;
    nm.className = 'nm';
    // A long name gets a little smaller, then takes two lines, then loses its end. The ones at the sides stay in the picture.
    const least = Math.max(1.5, size * 0.8), room = (slot - 0.3) * px();
    for (let s = size; s >= least - 0.01 && nm.offsetWidth > room; s -= 0.1) nm.style.fontSize = u(s);
    if (nm.offsetWidth > room) nm.classList.add('two');
    p.half = nm.offsetWidth / px() / 2 + 0.6;
    nm.style.marginLeft = u(clamp(x, p.half, S.wide - p.half) - x);
  }
  // In a full lobby the engine's box, which lists everybody, comes up over the chains: whoever would be cut off by it leaves the picture.
  const box = page === 'lobby' && vn.overlays?.info, k = px(), top = y + S.y / S.k;
  p.el.classList.toggle('behind', !!box && (x + p.half) * k > box.x && (x - p.half) * k < box.x + box.w && (top + tall + size * 2.3) * k > box.y && top * k < box.y + box.h);
  if (!p.landed) { p.landed = true; if (page === 'lobby') g.sparks({ x, y: y + S.y / S.k + tall * 0.5 }, { count: 26, speed: 7 }); }
  const t = G.tasks.get(p.id), busy = page === 'work' && t && !t.done;
  if (p.lit === !busy) return;
  p.el.classList.toggle('busy', !!busy);
  if (!busy && p.lit === false && page === 'work') { again(p.el, 'lit'); g.sparks({ x, y: y + S.y / S.k + tall * 0.55 }, { count: 22, speed: 6 }); }
  p.lit = !busy;
}

// ---- the lobby ----------------------------------------------------------------------------------
const DEMO = [39.5, 0];
const demo = new Track($('#demo .world'), { at: () => DEMO, from: 41 });
function drawLobby() {
  // The engine's box at the lower left grows with every few names, so in a fuller room the title moves over, onto one line.
  const n = here().length, rows = rowsFor(n), full = n > 6;
  $('#lobby').classList.toggle('full', full);
  $('#lobby .title').style.top = u(full ? [15.4, 20.6, 26.2][rows - 1] : 14);
  DEMO[1] = full ? [23.6, 28.4, 33.2][rows - 1] : 16.6;
  $('#demo').style.top = u(DEMO[1]);
  hangBall();
}
async function runDemo() {
  const cam = (i, ms) => { const s = rowsFor(here().length) === 3 ? 0.5 : 0.62; demo.cam(i ? 57 - WIDE * s - i * STEP * s : 18, 1.6, s, ms); };
  for (;;) {
    demo.clear();
    for (const [i, l] of EXAMPLE.entries()) {
      cam(i, i ? 700 : 0);
      demo.add(l, { live: i > 0 });
      await wait(l.kind === 'draw' ? 4.4 : i ? 3.2 : 1.6);
      if (G.mode !== 'lobby') return;
    }
    await wait(1.5);
  }
}

// ---- writing, drawing, saying what you see -------------------------------------------------------
const HEADS = { write: 'Write a sentence', draw: 'Draw the sentence', tell: 'What do you see?' };
const LINES = '<svg viewBox="0 0 44 29" aria-hidden="true"><path d="M10 10h24M10 16h24M15 22h14"/></svg>', VIEW = '<svg viewBox="0 0 36 36" aria-hidden="true"><path d="M5 28L14 15l6 8 4-4 7 9Z"/><circle cx="25" cy="11" r="3"/></svg>';
function drawWork() {
  $('#work .head').textContent = HEADS[G.kind];
  $('#work .sub').textContent = G.kind === 'write' ? 'About 2026 or 2027' : '';
  // The steps so far and to come, as little cards on a chain.
  const gap = Math.min(8.6, 52 / G.steps);
  $('#work .steps').replaceChildren(...Array.from({ length: G.steps }, (_, i) => {
    const b = h('b', `${i % 2 ? 'pic' : ''}${i + 1 < G.step ? ' past' : i + 1 === G.step ? ' now' : ''}`, html(i % 2 ? VIEW : LINES));
    b.style.left = u((i + 0.5) * gap);
    return b;
  }));
  $('#work .at').textContent = `Step ${G.step} of ${G.steps}`;
  G.gap = gap;
  show('work');
  drawCount();
  again($('#work'), 'swap');
}
let stepsAt = 0;      // how far down the stage the steps are, in u
function drawSteps(t) {
  const links = along(f => ({ x: 6 + G.gap * (0.5 + (G.steps - 1) * f), y: stepsAt }), 0.42);
  for (const l of links.links) l.alpha = l.f * (G.steps - 1) < G.step - 1 ? 1 : 0.3;
  if (G.steps > 1) lay(links.links, links.half, t);
}
function drawCount() {
  const rows = rowsFor(here().length);
  $('#work').classList.toggle('crowd', rows > 1);
  const top = [21, 25.4, 29.4][rows - 1];
  $('#work').style.setProperty('--top', top);
  stepsAt = top + (rows > 1 ? 14.4 : 17);
  $('#work .steps').style.top = u(stepsAt);
  $('#work .at').style.top = u(stepsAt + 3.4);
  const w = working(), done = w.filter(p => G.tasks.get(p.id).done).length;
  $('#work .in').textContent = done === w.length ? 'Everyone’s done' : `${done} of ${w.length} done`;
  hangBall();
}

const inks = text => { const s = unpack(text); return s?.length ? simplify(s) : null; };
/** One step of every chain. False if there was nothing to do, or nobody did any of it. */
async function playStep() {
  G.tasks.clear();
  if (G.kind === 'write') for (const p of here()) G.tasks.set(p.id, { chain: null, hand: null, draft: p.early?.draft ?? '', done: !!(p.early?.done && R.clean(p.early.draft)), ideas: p.ideas });
  else {
    const dealt = R.deal(G.chains, here().map(p => p.id), G.kind, vn.random, (id, from) => roster.get(id).met.get(from) ?? 0);
    if (!dealt.size) return false;
    for (const [id, chain] of dealt) G.tasks.set(id, { chain, hand: chain.links.at(-1), draft: '', done: false });
  }
  const long = { write: R.WRITE, draw: R.DRAW, tell: R.TELL }[G.kind] * G.speed, from = now();
  G.mode = 'work';
  G.endsAt = from + long * 1000;
  drawWork();
  if (G.step > 1) { passed = now(); sfx.pass(); }
  tellAll();
  tell('*');
  const allDone = () => working().every(p => G.tasks.get(p.id).done);
  while (now() < G.endsAt) {
    await wait(0.1);
    if (!working().length) break;
    if (allDone() && now() - from > (G.kind === 'write' ? 4500 : 2500)) break;
    if (time() < R.ENDING + 4) break;         // the room is skipping: wrap up
  }
  // Whatever is on the phones now is handed in, finished or not.
  if (!allDone()) {
    G.mode = 'collect';
    sfx.timeUp();
    tellAll();
    await until(() => working().every(p => { const t = G.tasks.get(p.id); return t.done || t.final; }), 1.8);
  } else await wait(0.5);
  return commit();
}
function commit() {
  const before = new Map(G.chains.map(c => [c, [...c.links]])), moved = new Set();
  let made = 0;
  for (const [id, t] of G.tasks) {
    const p = roster.get(id), text = G.kind === 'draw' ? null : R.clean(t.draft) || (G.kind === 'write' && !p.gone ? t.ideas[0] : '');
    const what = G.kind === 'draw' ? { strokes: inks(t.draft) } : { text };
    if (!what.strokes && !what.text) continue;     // the chain waits, and somebody else gets it later
    const l = { key: `k${seq++}`, by: id, name: p.name, color: p.color, kind: G.kind, hearts: new Set(), ...what };
    made++;
    if (G.kind === 'write') { G.chains.push({ links: [l] }); continue; }
    p.met.set(t.hand.by, (p.met.get(t.hand.by) ?? 0) + 1);
    if (moved.has(t.chain)) G.chains.push({ links: [...before.get(t.chain), l] });   // two people had it: it splits in two
    else { moved.add(t.chain); t.chain.links.push(l); }
  }
  return made > 0;
}

// ---- the playback ----------------------------------------------------------------------------------
const track = new Track($('#show .world'));
track.onshut = (x, y) => g.sparks(inWindow(x, y), { count: 40, speed: 9 });
const rushed = () => time() < SCORES + 3.5;
const beat = s => until(rushed, s);
let showId = 0;
async function playChain(chain, k, of, speed) {
  Object.assign(G, { mode: 'show', at: 0, verdict: null, now: { id: ++showId, chains: [chain], page: false } });
  tie = null;
  $('#verdict').classList.add('off');
  $('#show .which').style.opacity = 1;
  track.clear();
  show('show');
  sfx.chainOpen();
  for (const [i, l] of chain.links.entries()) {
    const pace = l.up ? speed * 0.5 : speed;     // a chain that split in two starts with links everyone has seen
    G.at = i;
    $('#show .which').textContent = `${of > 1 ? `Chain ${k} of ${of}, step` : 'Step'} ${i + 1} of ${chain.links.length}`;
    l.up = true;
    track.focus(i, i ? 700 : 0);
    track.add(l, { replay: 2.2 * pace });
    if (l.kind === 'draw') sfx.scribble(2.1 * pace, i ? 0.6 : 0.4); else sfx.say(l.text.split(' ').length, i ? 0.4 : 0.1);
    if (i) sfx.closed(GROW / 1000);
    tell('*');
    if (!i) tellAll();                           // phones that were drawing turn into the show's
    await beat((l.kind === 'draw' ? 4.4 : i ? 3 : 4) * pace);
    if (rushed()) return;
  }
  await verdict(chain, speed);
  G.shown.add(chain);
  tellAll();                                     // whoever started it can now look at it on their phone
}
/** The first sentence beside the last with a chain between them, and everyone says whether it's still the same story. Then the chain holds or breaks. */
const TIE = { a: { x: 40.9, y: 19 }, b: { x: 59.1, y: 19 } };
let tie = null;      // { rope, at, held: when it was found to hold, lost: when it broke }
async function verdict(chain, speed) {
  G.verdict = { open: true, votes: new Map() };
  const side = (l, cls, title) => {
    const box = h('div', `abs side ${cls}`, h('div', 'how', title));
    if (l.kind === 'draw') box.append(print(l.strokes, 17)); else box.append(h('div', 'note', box.text = words(l.text)));
    box.lastChild.append(h('i', `clasp ${cls === 'a' ? 'b' : 'a'}`));
    return box;
  };
  const a = side(chain.links[0], 'a', 'How it started'), b = side(chain.links.at(-1), 'b', 'How it ended');
  const half = cls => h('div', `half ${cls}`, h('span', '', h('b'), h('em')), h('div', 'beads'));
  $('#verdict').className = 'abs';
  $('#verdict').replaceChildren(h('div', 'abs display ask', 'Did the story survive?'), a, b, h('div', 'abs poll', half('yes'), half('no')));
  $('#show .which').style.opacity = 0;
  track.overview();
  for (const s of [a, b]) if (s.text) fit(s.text, 3.8, 2, 32, 14);
  tie = { rope: new Rope(TIE.a, TIE.b, 1.42, 1.05), at: now() + 350 };
  tie.rope.shown = 0;
  sfx.question();
  drawPoll();
  tell('*');
  const from = now();
  await until(() => rushed() || (now() - from > 3400 * speed && G.verdict.votes.size >= here().length), 5 * speed);
  G.verdict.open = false;
  tell('*');
  const all = [...G.verdict.votes.values()], yes = all.filter(Boolean).length, ok = yes * 2 > all.length;
  if (all.length) {
    $('#verdict .ask').remove();
    $('#verdict').append(h('div', `abs display stamp${ok ? ' gilt' : ''}`, ok ? 'It survived!' : 'It didn’t survive'));
    $('#verdict').classList.add(ok ? 'held' : 'lost');
    const mid = inWindow(50, 19.6);
    if (ok) {
      G.survived.push(chain);
      tie.held = now();
      sfx.intact();
      g.to({ dim: 0.3 }, 0.3);
      g.flash(0.55);
      for (let i = -2; i <= 2; i++) g.glitter({ x: mid.x + i * 4, y: mid.y }, { count: 70, spread: 15, up: 13 });
      g.bubbles({ x: mid.x, y: mid.y + 34 }, { count: 90, spread: 46 });
    } else {
      tie.lost = now();
      tie.rope.snap();
      sfx.lost();
      g.sparks(mid, { count: 90, speed: 17 });
    }
  }
  await beat(2 * speed);
}
function drawTie(t, dt) {
  const { rope, at } = tie, grown = clamp((now() - at) / 480, 0, 1), k = tie.held ? clamp((now() - tie.held) / 260, 0, 1) : 0;
  rope.shown = rope.n * grown;
  if (tie.held) rope.step = (TIE.b.x - TIE.a.x) / rope.n * (1.05 - 0.049 * k);      // pulled tight
  rope.move(dt);
  const links = rope.links();
  if (grown < 1) for (const l of links) l.flash = clamp(1 - (grown - l.i / rope.n) * 4, 0, 1);
  if (k && k < 1) for (const l of links) l.flash = 1 - k;
  lay(links, rope.half, t, { glow: tie.held ? k * (0.75 + 0.25 * Math.sin(t * 5)) : 0, shine: tie.held ? 0.5 : 0.13 });
}
/** The votes so far: a count, and a bead for each. Nobody's name is on them. */
function drawPoll() {
  const all = [...G.verdict.votes.values()], yes = all.filter(Boolean).length;
  for (const [cls, n, one, more] of [['yes', yes, 'says yes', 'say yes'], ['no', all.length - yes, 'says no', 'say no']]) {
    const half = $(`#verdict .${cls}`), beads = half.querySelector('.beads');
    half.querySelector('b').textContent = n;
    half.querySelector('em').textContent = n === 1 ? one : more;
    while (beads.children.length > n) beads.lastChild.remove();
    while (beads.children.length < n) beads.append(h('i'));
    beads.style.setProperty('--w', u(Math.min(1.9, 28 / Math.max(1, n))));
  }
}
/** A few chains at once, whole. */
let joins = [];       // the chains between their cards: { a, b, y, at }
async function playPage(chains) {
  Object.assign(G, { mode: 'show', verdict: null, now: { id: ++showId, chains, page: true } });
  tie = null;
  const rows = $('#page .rows'), room = 44.6 / chains.length - 3.6;
  rows.replaceChildren();
  show('page');
  sfx.chainOpen();
  for (const c of chains) {
    const pics = c.links.filter(l => l.kind === 'draw').length, say = c.links.length - pics, gap = c.links.length > 5 ? 2.6 : c.links.length > 3 ? 4 : 7, wide = 94 - (c.links.length - 1) * gap, least = c.links.length > 5 ? 1.25 : 1.6;
    const ht = Math.min(room, wide / (pics + say * least)), ratio = clamp((wide / ht - pics) / say, least, 2.3), row = h('div', 'row');
    row.style.setProperty('--h', u(ht));
    row.style.gap = u(gap);
    c.links.forEach((l, i) => {
      const w = l.kind === 'draw' ? ht : ht * ratio, cell = h('div', 'cell');
      cell.style.width = u(w);
      cell.style.setProperty('--i', i);
      if (l.kind === 'draw') cell.append(print(l.strokes, ht)); else {
        const text = words(l.text);
        cell.append(h('div', 'note', text));
        cell.fit = () => fit(text, 3.2, 1.2, w - 1.6, ht - 0.8);
      }
      cell.append(h('div', 'by', who(l), heartsOf(l)));
      cell.slim = () => slim(cell.querySelector('.who'), w + (i < c.links.length - 1 ? gap - 1 : 0), 0.88);
      row.append(cell);
      l.up = true;
    });
    rows.append(row);
    for (const cell of row.children) { cell.fit?.(); cell.slim?.(); }
  }
  joinUp();
  tell('*');
  tellAll();
  await beat(R.PAGE - 0.4);
  for (const c of chains) G.shown.add(c);
}
function joinUp() {
  const from = joins.from ?? now(), at = r => ({ l: r.left / px() - (S.wide - 100) / 2, r: r.right / px() - (S.wide - 100) / 2, y: (r.top + r.height / 2) / px() - S.y / S.k });
  sizeGold();
  joins = [...document.querySelectorAll('#page .row')].flatMap(row => [...row.children].slice(1).map((cell, i) => {
    const p = at(row.children[i].firstChild.getBoundingClientRect()), q = at(cell.firstChild.getBoundingClientRect());
    return { a: p.r, b: q.l, y: (p.y + q.y) / 2, at: from + i * 500 + 300 };
  }));
  joins.from = from;
}
addEventListener('resize', () => { if (page === 'page') joinUp(); });
function drawJoins(t) {
  for (const j of joins) {
    const k = clamp((now() - j.at) / 260, 0, 1), { links, half } = along(f => ({ x: j.a - 0.3 + (j.b - j.a + 0.6) * f, y: j.y + 1.1 * f * (1 - f) }), 0.55);
    lay(links.slice(0, Math.ceil(links.length * k)), half, t);
  }
}
async function playShow() {
  const { shows, speed } = R.planShow(G.chains, Math.min(R.SHOW_MAX, time() - R.ENDING));
  G.shows = shows;
  G.tasks.clear();
  for (const [i, s] of shows.entries()) {
    const need = s.page ? R.PAGE : R.chainTime(s.full.links.length) * speed;
    if (time() - SCORES - 4 < need * 0.7) continue;     // the clock ran faster than planned
    joins = [];
    if (s.page) await playPage(s.page); else await playChain(s.full, i + 1 - shows.slice(0, i).filter(x => x.page).length, shows.filter(x => x.full).length, speed);
  }
}

// ---- the points --------------------------------------------------------------------------------------
// Everybody has a chain with their gem at the end of it, as long as their points: yellow gold for drawings, white gold for
// sentences, rose gold for stories that survived.
const PARTS = [['drawings', 'Hearts for drawings', 'gold'], ['sentences', 'Hearts for sentences', 'white'], ['intact', 'Stories that survived', 'rose']], RAIL = 13.6;
let LANES = [], per = 1, half = 1;       // per: u for each point. half: half a link
function setLanes() {
  const rows = [...roster.keys()].map(id => G.rows.find(r => r.id === id)).filter(Boolean), n = rows.length, few = n <= 9, col = Math.min(12, 95 / n), box = $('#scores');
  const tall = few ? 5 : clamp(col * 0.95, 2.6, 4), num = few ? 3 : clamp(col * 0.42, 1.45, 2.2), best = Math.max(1, ...rows.map(r => r.total));
  per = Math.min(5 / R.HEART, (few ? 27 : 24.6 - tall - num) / best);
  half = few ? 0.95 : clamp(col * 0.2, 0.55, 0.9);
  ready(half * S.k, PARTS.map(p => p[2]));
  box.classList.toggle('many', !few);
  box.querySelector('.rail').style.top = u(RAIL);
  box.querySelector('.key').replaceChildren(...PARTS.map(([k, label]) => h('span', k, h('i'), label)));
  LANES = rows.map((r, i) => {
    const p = roster.get(r.id), x = 50 - (col * n) / 2 + (i + 0.5) * col, sum = h('b', 'display', '0'), name = h('div', 'name', h('span', '', p.name)), rider = h('div', 'rider', html(GEM), sum, name);
    for (const [k, v] of [['--c', p.color], ['--tall', u(tall)], ['--num', u(num)], ['--col', u(few ? col - 0.6 : 8)]]) rider.style.setProperty(k, v);
    return { r, x, rider, sum, name, up: 0, from: 0, to: 0, at: 0, phase: rand() * 6 };
  });
  box.querySelector('.lanes').replaceChildren(...LANES.map(l => l.rider));
  // in a crowd, two long numbers side by side at the same height would read as one: the second goes a line lower
  if (!few) LANES.reduce((a, l) => {
    const same = a && !a.low && Math.min(a.r.total, l.r.total) >= 1000 && Math.abs(a.r.total - l.r.total) * per < num;
    l.low = same;
    l.rider.classList.toggle('low', !!same);
    return l;
  }, null);
  for (const { name } of LANES) {
    // the biggest type in which the name fits: on two lines, or on its side on one
    const fits = f => { name.style.fontSize = u(f); return few ? name.scrollWidth <= name.clientWidth + 1 && name.scrollHeight < f * px() * 2.8 : name.scrollHeight <= name.clientHeight + 1; };
    let f = few ? 2.5 : clamp(col * 0.5, 1.5, 1.8);
    while (!fits(f) && f > 1.51) f -= 0.1;
    name.style.overflowWrap = fits(f) ? '' : 'anywhere';
  }
  return LANES;
}
async function grow(lanes, s) {
  for (const [k] of PARTS) {
    if (!lanes.some(l => l.r[k])) continue;
    $(`#scores .key .${k}`).classList.add('on');
    for (const l of lanes) if (l.r[k]) Object.assign(l, { from: l.up, to: l.up + l.r[k], at: now(), long: s * 760 });
    await wait(s);
  }
  const best = Math.max(...lanes.map(l => l.r.total)), won = lanes.filter(l => best > 0 && l.r.total === best);
  if (!won.length) return;
  $('#scores').classList.add('over');
  for (const l of won) {
    l.rider.classList.add('first');
    const at = inWindow(l.x, RAIL + l.r.total * per + 2);
    for (const y of [0, -6, -12]) g.glitter({ x: at.x, y: at.y + y }, { count: 70 / won.length + 30, spread: 14, up: 11 });
    g.bubbles({ x: at.x, y: 58 }, { count: 70 / won.length + 20, spread: 16 });
  }
  sfx.toast();
  g.flash(LANES.length > 12 ? 0.4 : 0.8);
  g.to({ dim: 0.05, wash: 0.3 }, 0.5);
  g.ball.to({ light: 1.35 }, 0.6);
  for (let s = 0; s < 11; s += 0.45 + rand() * 0.4) setTimeout(rocket, s * 1000);
}
// a rocket for the winner, into one of the wider bits of sky under the chains, clear of the points people are reading
function rocket() {
  const low = x => Math.max(RAIL, ...LANES.filter(l => Math.abs(l.x - x) < 7).map(l => RAIL + l.up * per + 8));
  const sky = Array.from({ length: 22 }, (_, i) => 8 + i * 4).map(x => ({ x, y: low(x) + 7 })).sort((a, b) => a.y - b.y).slice(0, 8);
  const at = sky[Math.floor(rand() * sky.length)], crowd = LANES.length > 12, kind = !crowd && rand() < 0.3 ? 'willow' : 'shell', c = ['gold', 'pale', 'white'][Math.floor(rand() * 3)];
  g.rocket(inWindow(at.x + rand() * 3 - 1.5, Math.min(at.y, 47)), { from: inWindow(at.x, 58), kind, c, power: crowd ? 0.35 : 0.6 + rand() * 0.5 });
}
function drawLanes(t) {
  gc.save();
  gc.beginPath();
  gc.rect(0, S.y + RAIL * S.k, gold.width, gold.height);
  gc.clip();
  for (const l of LANES) {
    const k = l.at ? clamp((now() - l.at) / l.long, 0, 1) : 0, points = l.from + (l.to - l.from) * (1 - (1 - k) ** 3);
    if (l.at) l.up = points;
    const long = l.up * per + 0.5, lean = still.matches ? 0 : Math.sin(t * 0.9 + l.phase) * 0.012 * Math.min(1, long / 10), step = half * PITCH, links = [];
    const shown = Math.round(l.up / 10) * 10;
    if (l.shown !== shown) { l.shown = shown; l.sum.textContent = shown; }
    for (let i = 0, d = long - step / 2; d > -step; i++, d -= step) {
      const p = (long - d) / per;
      links.push({ x: l.x + lean * d, y: RAIL + d, a: Math.PI / 2 - lean, i, seed: l.phase, metal: PARTS[p <= l.r.drawings ? 0 : p <= l.r.drawings + l.r.sentences ? 1 : l.r.intact ? 2 : l.r.sentences ? 1 : 0][2] });
    }
    lay(links, half, t);
    l.rider.style.transform = `translate(${u(l.x + lean * long)}, ${u(RAIL + long)})`;
  }
  gc.restore();
}
async function playScores() {
  G.rows = R.tally([...roster.values()].filter(p => !p.gone || allLinks().some(l => l.by === p.id)).map(p => p.id), allLinks(), G.survived);
  G.mode = 'scores';
  const lanes = setLanes();
  show('scores');
  // For the show between games: how the best chain went, and the best drawing.
  for (const m of R.moments([...G.shown], G.survived, here().length)) {
    const image = h('canvas');
    image.width = image.height = 800;
    paintSheet(image, m.link.strokes);
    vn.highlight(m.text, { players: m.players, emoji: '🖍️', image });
  }
  tellAll();
  const from = now(), long = Math.min(SCORES, Math.max(3, time() - 2));
  await wait(0.7);
  sfx.points();
  await grow(lanes, Math.min(1.25, long * 0.15));
  await wait(Math.max(0.5, long - (now() - from) / 1000));
  const best = G.rows.filter(r => r.rank === 1 && r.total), names = best.map(r => roster.get(r.id).name), hearts = allLinks().reduce((n, l) => n + l.hearts.size, 0);
  const party = R.partyPoints(G.rows);
  const winner = names.length ? (list(names).length <= 40 ? list(names) : `${names.length} people`) : null;
  finish({ ...(winner ? { winner } : {}), message: winner ? `${plural(hearts, 'heart')} given. ${G.survived.length ? `${plural(G.survived.length, 'story', 'stories')} survived.` : 'No story survived.'}` : 'Nobody gave a heart.',
    scores: G.rows.map((r, i) => ({ id: r.id, name: roster.get(r.id).name, score: r.total, color: roster.get(r.id).color, points: party[i] })) });
}
function finish(result) { if (!G.ended) { G.ended = true; vn.end(result); } }

// ---- people coming and going -----------------------------------------------------------------
// This comes after everything it uses: whoever has already joined is announced at once.
vn.onJoin(p => {
  const old = roster.get(p.id), me = Object.assign(old ?? { met: new Map(), at: now(), ideas: ideas() }, { id: p.id, name: p.name, color: p.color, gone: false });
  roster.delete(p.id);
  roster.set(p.id, me);
  if (!old) sfx.join();
  if (G.mode === 'work' && !G.tasks.has(p.id) && (G.endsAt - now()) / 1000 > LATE[G.kind]) { turnFor(me); tellCount(); }
  tell(p.id);
  if (G.mode === 'lobby') drawLobby();
  if (G.mode === 'work') drawCount();
});
vn.onLeave(p => {
  const me = roster.get(p.id);
  if (!me) return;
  me.el?.remove();
  me.el = me.hung = null;
  if (G.mode === 'lobby') roster.delete(p.id); else me.gone = true;
  if (G.mode === 'lobby') drawLobby();
  if (G.mode === 'work') { drawCount(); tellCount(); }
});
/** Something to do for someone who walks in while the others are at work: a chain that splits in two here, or their own. */
function turnFor(p) {
  if (G.kind === 'write') return G.tasks.set(p.id, { chain: null, hand: null, draft: '', done: false, ideas: p.ideas });
  const ready = G.chains.filter(c => (c.links.at(-1).kind === 'draw') === (G.kind === 'tell'));
  const chain = R.dealOne(ready, p.id, c => working().filter(o => G.tasks.get(o.id).chain === c).length, vn.random);
  if (chain) G.tasks.set(p.id, { chain, hand: chain.links.at(-1), draft: '', done: false });
}

vn.onInput((p, input) => {
  const me = roster.get(p.id), d = input.data;
  if (input.type !== 'custom' || !me || !d) return;
  if (d.t === 'hi') tell(p.id);
  else if (d.t === 'work' && typeof d.v === 'string') {
    if (d.k === 1 && G.mode === 'lobby') { me.early = { draft: d.v, done: !!d.done }; return; }
    const t = G.tasks.get(p.id);
    if (!t || d.k !== G.step || !['work', 'collect'].includes(G.mode)) return;
    t.draft = d.v;
    if (d.final) { t.final = true; return; }
    if (G.mode !== 'work' || t.done === !!d.done) return;
    t.done = !!d.done;
    if (t.done) sfx.linked(working().filter(o => G.tasks.get(o.id).done).length);
    drawCount();
    tellCount();
  } else if (d.t === 'heart' && (G.mode === 'show')) {
    const l = allLinks().find(l => l.key === d.key);
    if (!l || l.by === p.id || !l.up) return;
    if (d.on === l.hearts.has(p.id)) return;
    if (d.on) { l.hearts.add(p.id); flyHeart(l); sfx.heart(); } else l.hearts.delete(p.id);
    drawHearts(l);
  } else if (d.t === 'verdict' && G.verdict?.open && d.id === G.now.id) {
    G.verdict.votes.set(p.id, !!d.yes);
    drawPoll();
  }
});

// ---- a whole game --------------------------------------------------------------------------------------
async function game() {
  ({ steps: G.steps, speed: G.speed } = R.makePlan(time(), here().length));
  G.kind = 'write';
  for (G.step = 1; G.step <= G.steps; G.step++) {
    if (G.step > 1) {
      G.steps = G.step - 1 + R.stepsLeft(time(), G.steps - G.step + 1, G.speed);
      G.kind = R.nextKind(G.chains, G.kind, here().length);
      if (G.step > G.steps || !G.kind || !here().length) break;
    }
    if (!await playStep()) break;
  }
  await playShow();
  if (!G.chains.some(c => c.links.length > 1)) return finish({ message: 'Nobody passed anything on.' });
  await playScores();
}
const quiet = e => { if (e !== ABORT) throw e; };
vn.onStart(() => { game().catch(quiet); });
vn.onEnd(() => { alive = false; sfx.stop(); });
// Drawing, reading and looking at chains are all playing: don't let the engine think the room is idle.
setInterval(() => { if (alive && G.mode !== 'lobby' && here().length) vn.busy(); }, 4000);

let ticked = 0, drawnAt = 0;
vn.loop((dt, t) => {
  sizeGold();
  // Hundreds of links that hardly move once they're down don't have to be drawn every time.
  if (page === 'scores' && LANES.length > 12 && now() - drawnAt < ($('#scores').classList.contains('over') ? 66 : 30)) return;
  drawnAt = now();
  gc.setTransform(1, 0, 0, 1, 0, 0);
  gc.clearRect(0, 0, gold.width, gold.height);
  if (page === 'lobby' || page === 'work') drawNecklace(t);
  if (page === 'lobby') demo.paint(t, dt);
  if (page === 'work') drawSteps(t);
  if (page === 'show') { track.paint(t, dt); if (tie) drawTie(t, dt); }
  if (page === 'page') drawJoins(t);
  if (page === 'scores') drawLanes(t);
  sfx.tune(alive && G.mode === 'work');
  if (G.mode === 'work' || G.mode === 'collect') {
    const s = Math.max(0, Math.ceil((G.endsAt - now()) / 1000)), el = $('#work .clock');
    if (el.textContent !== String(s)) { el.textContent = s; el.classList.toggle('hurry', s <= 10); if (s <= 5 && s !== ticked && G.mode === 'work') sfx.tick(s === 1); ticked = s; }
  }
});

// Without the internet it's Georgia and a plain script, but it plays.
await Promise.race([Promise.allSettled(['700 9px "Bodoni Moda"', '500 9px Jost', '400 9px Charm', '700 9px Charm'].map(f => document.fonts.load(f))), new Promise(r => setTimeout(r, 6000))]);
sizeGold();
for (const n of [LINK, LINK * 0.62, LINK * 0.43, 0.42, 1, 1.12, 1.42]) ready(n * S.k);
drawLobby();
runDemo().catch(quiet);
vn.ready();
