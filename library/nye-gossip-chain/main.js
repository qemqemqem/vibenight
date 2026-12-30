// Gossip Chain, on the big screen. Everyone writes a sentence; then all the chains pass along together, drawn, said,
// drawn again, each person seeing only the step before theirs. Then the big screen plays them back.
// phone.js is the other half (its messages are listed there), rules.js decides who gets what, ink.js holds drawings.
import vn from '/sdk/vibenight.js';
import { INK, simplify, pack, unpack, paintSheet } from './ink.js';
import * as R from './rules.js';
import { TINTS, PLAIN, drawLinks, linksSvg } from './rings.js';
import { blab } from './blab.js';
import { EXAMPLE } from './samples.js';
import * as sfx from './sound.js';

const LATE = { write: 9, draw: 14, tell: 9 };   // someone who walks in with this many seconds left still gets a turn
const SCORES = 8.5;                               // how long the points stay up before the engine's result box
const PHONE_POINTS = 520, OWN_POINTS = 1000;      // how much of a drawing goes back to phones: in the show, and in your own chain
const ABORT = Symbol('abort');

const STARTERS = await fetch(new URL('./starters.json', import.meta.url)).then(r => r.json());

document.body.insertAdjacentHTML('afterbegin', `
<div id="wall"></div>
<canvas id="garland"></canvas>
<div id="cast"></div>
<div id="app">
  <section id="lobby"><div class="abs big title">Gossip <br>Chain</div><div class="abs" id="demo"><div class="world"></div></div></section>
  <section id="work" class="off"><div class="abs big head"></div><div class="abs big clock"></div><div class="abs steps"></div><div class="abs side"><div class="sub"></div><div class="in"></div></div></section>
  <section id="show" class="off"><div class="abs big which"></div><div class="world"></div>
    <div class="abs off" id="verdict"></div></section>
  <section id="page" class="off"><div class="abs big head">Meanwhile, in other chains</div><div class="abs rows"></div></section>
  <section id="scores" class="off"><div class="abs big title">The points</div><div class="abs note">Every heart is ${R.HEART} points. So is every story that survived with you in its chain.</div><div class="abs key"></div><div class="abs floor"></div><div class="abs lanes"></div></section>
</div>`);

// ---- helpers -------------------------------------------------------------------------------
const $ = s => document.querySelector(s);
const h = (tag, cls = '', ...kids) => { const e = document.createElement(tag); if (cls) e.className = cls; e.append(...kids); return e; };
const html = text => { const t = document.createElement('template'); t.innerHTML = text; return t.content.firstChild; };
const u = n => `calc(var(--u) * ${+n.toFixed(3)})`;
const px = () => Math.min(innerWidth, innerHeight * 16 / 9) / 100;      // 1u in CSS px
const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));
const plural = (n, word, words = `${word}s`) => `${n} ${n === 1 ? word : words}`;
const list = names => (names.length < 3 ? names.join(' and ') : `${names.slice(0, -1).join(', ')} and ${names.at(-1)}`);
const now = () => performance.now();
const rand = vn.rng();       // for looks; decisions use vn.random(), which is the same on every screen
const again = (el, cls) => { el.classList.remove(cls); void el.offsetWidth; el.classList.add(cls); };
const HEART = '<svg viewBox="0 0 32 32" aria-hidden="true"><path d="M16 29C5 21 2 15 2 10a7.4 7.4 0 0 1 14-3.4A7.4 7.4 0 0 1 30 10c0 5-3 11-14 19Z"/></svg>';
const tag = p => { const t = h('span', 'tag', h('i', '', p.name)); t.style.setProperty('--c', p.color); return t; };
/** A long name gets smaller to fit w u, and if that isn't enough it loses its end. */
function slim(t, w) {
  const room = w * px();
  t.firstChild.style.maxWidth = 'none';
  for (let k = 1; k >= 0.66 && t.offsetWidth > room; k -= 0.06) t.style.fontSize = `${k.toFixed(2)}em`;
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
const show = id => { for (const s of document.querySelectorAll('#app > section')) s.classList.toggle('off', s.id !== id); $('#garland').classList.toggle('off', !['lobby', 'work', 'scores'].includes(id)); $('#cast').classList.toggle('off', id !== 'lobby' && id !== 'work'); };
const still = matchMedia('(prefers-reduced-motion: reduce)');
const calm = () => still.matches || document.body.classList.contains('calm');
/** A blabbermouth (blab.js) in somebody's color, and a change of face for one. */
function mouth(color, mood, cls = '') {
  const el = h('div', `face ${cls}`);
  el.style.setProperty('--c', color);
  el.style.setProperty('--d', `${(-rand() * 4).toFixed(2)}s`);
  dress(el, mood);
  return el;
}
function dress(el, mood, crown = false) {
  const want = mood + (crown ? ' crown' : '');
  if (el.dataset.mood === want) return;
  el.dataset.mood = want;
  el.innerHTML = blab({ mood, crown });
}
/** Scraps of colored paper, thrown from a spot (in u) on the stage. */
function scraps(x, y, n = 28) {
  if (calm()) return;
  for (let i = 0; i < n; i++) {
    const s = h('i', 'scrap'), a = rand() * Math.PI * 2, far = 8 + rand() * 20;
    Object.assign(s.style, { left: u(x), top: u(y), background: TINTS[i % TINTS.length] });
    $('#app').append(s);
    s.animate([{ transform: 'none', opacity: 1 }, { transform: `translate(${u(Math.cos(a) * far)}, ${u(Math.sin(a) * far * 0.5 - 5)}) rotate(${rand() * 500 - 250}deg)`, opacity: 1, offset: 0.45, easing: 'ease-in' }, { transform: `translate(${u(Math.cos(a) * far * 1.25)}, ${u(24 + rand() * 12)}) rotate(${rand() * 900 - 450}deg)`, opacity: 0 }], { duration: 1500 + rand() * 700, easing: 'cubic-bezier(.1, .8, .4, 1)' }).onfinish = () => s.remove();
  }
}

// ---- a chain on the wall -------------------------------------------------------------------
const WIDE = 34, STEP = 43;
class Track {
  constructor(el) { this.el = el; this.items = []; }
  clear() { this.items = []; this.el.replaceChildren(); this.cam(33, 8.5, 1, 0); }
  add(link, { live = true, replay = 2.4 } = {}) {
    const i = this.items.length, el = h('div', `link${live ? ' new' : ''}`), it = { link, el, at: now(), replay };
    el.style.left = u(i * STEP);
    if (link.kind === 'draw') {
      it.canvas = h('canvas');
      it.canvas.width = it.canvas.height = Math.round(clamp(WIDE * px() * Math.min(2, devicePixelRatio || 1), 60, 1100));
      paintSheet(it.canvas, link.strokes, live ? 0 : 1);
      el.append(h('div', 'sheet', it.canvas));
    } else {
      const text = words(link.text, live), strip = h('div', 'strip', text);
      strip.style.setProperty('--tint', TINTS[(i / 2 | 0) % TINTS.length]);
      el.append(strip);
      it.text = text;
    }
    if (i) { const j = h('div', 'join'); j.innerHTML = linksSvg([TINTS[(i * 2) % 5], PLAIN[0], TINTS[(i * 2 + 1) % 5]], { rx: 27, ry: 17, step: 36 }); el.append(j); }
    if (link.name) {
      it.face = mouth(link.color, link.kind === 'draw' ? 'work' : 'talk');
      el.append(h('div', 'cap', it.face, h('span', '', tag(link), link.kind === 'draw' ? 'drew this' : i ? 'saw this' : 'started it'), heartsOf(link)));
      if (it.text) { const tail = html('<svg class="tail" viewBox="0 0 40 60" aria-hidden="true"><path d="M8 0H36Q30 34 4 58Q14 30 8 0Z"/></svg>'); tail.style.fill = TINTS[(i / 2 | 0) % TINTS.length]; el.append(tail); }
    }
    el.style.setProperty('--tilt', `${[-0.9, 0.8, 0.6, -0.7][i % 4]}deg`);
    this.el.append(el);
    if (it.text) fit(it.text, 5, 2, WIDE - 6.8, 25);
    if (it.face) slim(el.querySelector('.tag'), 17.4);
    this.items.push(it);
    return it;
  }
  cam(x, y, s, ms) { Object.assign(this.el.style, { transition: ms ? `transform ${ms}ms cubic-bezier(.35, .8, .3, 1)` : 'none', transform: `translate(${u(x)}, ${u(y)}) scale(${s})` }); }
  /** Link i on the right with the one before it on the left, or the first one alone. */
  focus(i, ms = 650) { this.cam(i ? 71.5 - WIDE / 2 - i * STEP : 33, 8.5, 1, ms); }
  /** The whole chain in a band along the bottom. */
  overview(ms = 800) {
    const w = (this.items.length - 1) * STEP + WIDE, s = Math.min(0.46, 92 / w);
    this.cam((100 - w * s) / 2, 44.2 - (WIDE + 8.5) * s / 2, s, ms);
  }
  paint() {
    for (const it of this.items) {
      if (!it.canvas || it.done) continue;
      const k = (now() - it.at - 450) / (it.replay * 1000);
      it.done = k >= 1;
      paintSheet(it.canvas, it.link.strokes, clamp(k, 0, 1));
    }
    this.items.forEach((it, i) => { if (it.face) dress(it.face, this.mood(i)); });
  }
  /** Whoever made the newest link is busy with it. The one before is all ear, and then sees what became of theirs. */
  mood(i) {
    const it = this.items[i], last = this.items.at(-1), over = last.canvas ? last.done : now() - last.at > 450 + last.link.text.split(' ').length * 75;
    if (it === last) return it.canvas ? (over ? 'joy' : 'work') : over ? 'smile' : 'talk';
    if (i < this.items.length - 2) return 'smile';
    return !over ? 'listen' : last.canvas ? 'joy' : 'gasp';
  }
}
/** The heart count of a link, kept up to date while it's on screen. */
function heartsOf(link) {
  const el = h('span', 'hearts', html(HEART), h('em'));
  el.lastChild.style.fontStyle = 'normal';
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
  f.style.left = `${15 + rand() * 60}%`;
  f.style.setProperty('--r', `${rand() * 50 - 25}deg`);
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
      if (!t) return hold('You’re in!', 'You get the next turn, in a few seconds.');
      return { s: G.kind, k: G.step, of: G.steps, left, done: t.done, ideas: t.ideas, text: typeof t.draft === 'string' && G.kind !== 'draw' ? t.draft : '',
        ...(t.hand ? { hand: t.hand.kind === 'draw' ? { d: t.hand.wire ??= pack(t.hand.strokes) } : { text: t.hand.text } } : {}) };
    case 'collect': return t ? { s: 'collect', k: G.step, kind: G.kind } : hold('Time’s up!', 'You get the next turn.');
    case 'show': return { s: 'show', me: id, gave: allLinks().filter(l => l.hearts.has(id)).map(l => l.key), said: G.verdict?.votes.get(id) ?? null, chain: ownChain(id) };
    case 'scores': {
      const r = G.rows.find(r => r.id === id);
      if (!r) return hold('That’s all!', 'Thanks for passing it on.');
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

// ---- the paper garland: everyone is a link in it ------------------------------------------------
const cast = $('#cast'), garland = $('#garland'), gc = garland.getContext('2d');
const rowsFor = n => (n <= 10 ? 1 : n <= 20 ? 2 : 3);
// By how many rows there are: the names' size, the room for a row, how tall a blabbermouth is, and how far the chain sags (all in u).
const HANG = { lobby: [[1.75, 0, 6.6, 1.6], [1.45, 8.6, 4.7, 1.3], [1.2, 6.4, 3.5, 1.3]], work: [[2.1, 0, 12, 1.8], [1.75, 11.6, 7.2, 1.3], [1.4, 8.2, 5, 1.3]] };
function drawGarland(t) {
  const dpr = Math.min(2, devicePixelRatio || 1), W = Math.round(innerWidth * dpr), H = Math.round(innerHeight * dpr);
  if (garland.width !== W || garland.height !== H) { garland.width = W; garland.height = H; }
  gc.setTransform(1, 0, 0, 1, 0, 0);
  gc.clearRect(0, 0, W, H);
  if (garland.classList.contains('off')) return;
  const U = px(), top = (innerHeight - 56.25 * U) / 2;
  if (G.mode === 'scores') { gc.setTransform(dpr * U, 0, 0, dpr * U, (innerWidth - 100 * U) / 2 * dpr, top * dpr); return drawStrings(t); }
  const people = here(), rows = rowsFor(people.length), per = Math.ceil(people.length / rows) || 0, wide = innerWidth / U;   // wide: the window, in u
  gc.setTransform(dpr * U, 0, 0, dpr * U, 0, top * dpr);
  const [size, room, tall, sag] = HANG[G.mode === 'lobby' ? 'lobby' : 'work'][rows - 1], n = Math.max(rows === 1 ? 19 : 21, per * 2 + 3), gap = (wide + 5) / (n - 1), rx = gap * 0.67, ry = Math.min(rx * 0.62, [2.4, 1.75, 1.35][rows - 1]);
  for (let r = 0; r < rows; r++) {
    const mine = people.slice(r * per, (r + 1) * per), at = new Map(mine.map((p, j) => [Math.round(1 + (j + 0.5) * (n - 2) / mine.length - 0.5), p])), slot = Math.floor((n - 2) / Math.max(1, mine.length)) * gap;   // nobody on the end links, half out of the picture
    const links = Array.from({ length: n }, (_, i) => {
      const f = i / (n - 1), p = at.get(i), sway = p || calm() ? 0 : Math.sin(t * 0.9 + i * 0.5 + r) * 0.16, pop = p ? clamp((now() - p.at) / 350, 0, 1) : 1, task = p && G.mode !== 'lobby' ? G.tasks.get(p.id) : null;
      if (p) { const want = task && !task.done ? 1 : 0; p.open = (p.open ?? 0) + (want - (p.open ?? 0)) * 0.14; }
      const grow = p ? 0.6 + 0.4 * pop + 0.35 * Math.sin(pop * Math.PI) : 1;
      return { x: -2.5 + i * gap, y: ry + 0.7 + r * room + 4 * f * (1 - f) * sag + sway, rx: rx * grow, ry: ry * grow, color: p ? p.color : PLAIN[i % 2], open: p ? p.open : 0, tilt: (0.5 - f) * -0.12 + sway * 0.12, p };
    });
    drawLinks(gc, links);
    for (const l of links) if (l.p) hang(l.p, l.x * U, (l.y + ry * 0.9) * U + top, Math.min(tall, slot * 0.9) * U, size * U, slot * U);
  }
}
/** Peg somebody to their link: x, y is where the peg goes, in px. They only move when the row changes. */
function hang(p, x, y, tall, text, slot) {
  if (!p.el) {
    p.el = h('div', 'blabber', mouth(p.color, 'talk'), h('i', 'peg'), h('span', 'nm', p.name));
    cast.append(p.el);
  }
  const want = [x, y, tall, text, slot].map(Math.round).join(' ');
  if (p.hung !== want) {
    p.hung = want;
    p.spot = { x, y: y + tall * 0.45 };
    const at = clamp(x, tall * 0.52, innerWidth - tall * 0.66);
    p.el.style.cssText = `--tall: ${tall.toFixed(1)}px; --text: ${text.toFixed(1)}px; --slot: ${(slot * 0.97).toFixed(1)}px; transform: translate(${at.toFixed(1)}px, ${y.toFixed(1)}px)`;
    // long names get smaller before they get cut
    const nm = p.el.lastChild;
    nm.style.fontSize = '';
    const k = Math.min(1, (slot * 0.97) / (nm.scrollWidth || 1));
    if (k < 1) nm.style.fontSize = `${Math.max(0.66, k * 0.98) * text}px`;
    // and the ones at the ends stay in the picture
    const half = nm.offsetWidth / 2 + text * 0.4, mid = at + tall * 0.12;
    nm.style.marginLeft = `${(clamp(mid, half, innerWidth - half) - mid).toFixed(1)}px`;
  }
  if (p.el.lastChild.textContent !== p.name) { p.el.lastChild.textContent = p.name; p.hung = null; }
  p.el.firstChild.style.setProperty('--c', p.color);
  dress(p.el.firstChild, moodOf(p));
}
function moodOf(p) {
  if (G.mode === 'lobby') return p.early?.done ? 'zip' : now() - p.at < 1800 ? 'talk' : 'smile';
  const t = G.tasks.get(p.id);
  if (!t) return 'listen';
  if (t.done) return now() - (p.psst ?? 0) < 1100 ? 'talk' : 'zip';     // a last whisper, and then not a word
  return G.endsAt - now() < 10000 ? 'panic' : 'work';
}
/** A new step: everybody slips a folded note to the next one along. */
function passNotes() {
  const all = here().filter(p => p.spot);
  if (all.length < 2 || calm()) return;
  all.forEach((p, i) => {
    const a = p.spot, b = all[(i + 1) % all.length].spot, n = html('<svg class="passing" viewBox="0 0 40 30" aria-hidden="true"><path d="M2 3L37 1L39 27L3 29Z" fill="#fffdf7"/><path d="M2 3L20 18L37 1M3 29L15 14M39 27L26 13" fill="none" stroke="#a88aee" stroke-width="2.4"/></svg>');
    cast.append(n);
    const lift = Math.min(innerHeight * 0.14, Math.hypot(b.x - a.x, b.y - a.y) * 0.4), at = (k, y, s, turn) => `translate(${(a.x + (b.x - a.x) * k).toFixed(1)}px, ${y.toFixed(1)}px) translate(-50%, -50%) scale(${s}) rotate(${turn}deg)`;
    n.animate([{ transform: at(0, a.y, 0.4, -20) }, { transform: at(0.5, (a.y + b.y) / 2 - lift, 1.15, 170), offset: 0.5, easing: 'ease-in' }, { transform: at(1, b.y, 0.4, 340) }], { duration: 760, delay: i * 14, easing: 'ease-out', fill: 'both' }).onfinish = () => n.remove();
  });
}

// ---- the lobby ----------------------------------------------------------------------------------
const demo = new Track($('#demo .world'));
function drawLobby() {
  // The engine's box at the lower left grows with every few names, so in a fuller room the title moves over, onto one line.
  const n = here().length, rows = rowsFor(n), full = n > 6;
  $('#lobby').classList.toggle('full', full);
  $('#lobby .title').style.top = u(full ? [15, 20.4, 22.4][rows - 1] : 14.4);
  $('#demo').style.top = u(full ? [22.4, 28, 30][rows - 1] : 16.6);
}
async function runDemo() {
  const S = 0.64, cam = (i, ms) => demo.cam(i ? 57 - WIDE * S - i * STEP * S : 18, 2, S, ms);
  for (;;) {
    demo.clear();
    for (const [i, l] of EXAMPLE.entries()) {
      cam(i, i ? 650 : 0);
      demo.add(l, { live: i > 0 });
      await wait(l.kind === 'draw' ? 4.2 : i ? 3 : 1.6);
      if (G.mode !== 'lobby') return;
    }
    await wait(1.5);
  }
}

// ---- writing, drawing, saying what you see -------------------------------------------------------
const HEADS = {
  write: ['Write a sentence', 'Something from 2026, or something that happens in 2027. It doesn’t have to be true.'],
  draw: ['Draw what you were handed', 'It’s somebody’s sentence. Nobody else can see it.'],
  tell: ['Say what you see', 'One sentence about the drawing on your phone.'],
};
function drawWork() {
  const [head, sub] = HEADS[G.kind];
  $('#work .head').textContent = head;
  $('#work .sub').textContent = G.step < 4 ? sub : `The stories have been passed on ${G.step - 1} times so far.`;
  const steps = $('#work .steps');
  steps.replaceChildren();
  for (let k = 1; k <= G.steps; k++) {
    if (k > 1) steps.append(html(linksSvg([PLAIN[0], PLAIN[1]])));
    const b = h('b', `${k % 2 ? '' : 'pic'}${k < G.step ? ' past' : k === G.step ? ' now' : ''}`);
    b.style.setProperty('--tint', TINTS[((k - 1) / 2 | 0) % TINTS.length]);
    steps.append(b);
  }
  drawCount();
  show('work');
  again($('#work'), 'swap');
}
function drawCount() {
  const rows = rowsFor(here().length);
  $('#work').classList.toggle('crowd', rows > 1);
  $('#work').style.setProperty('--top', [21.5, 27, 28.6][rows - 1]);
  const w = working(), done = w.filter(p => G.tasks.get(p.id).done).length;
  $('#work .in').textContent = done === w.length ? 'Everyone’s done' : `${done} of ${w.length} done`;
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
  if (G.step > 1) sfx.pass();
  drawWork();
  if (G.step > 1) passNotes();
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
const rushed = () => time() < SCORES + 3.5;
const beat = s => until(rushed, s);
let showId = 0;
async function playChain(chain, k, of, speed) {
  Object.assign(G, { mode: 'show', at: 0, verdict: null, now: { id: ++showId, chains: [chain], page: false } });
  $('#verdict').classList.add('off');
  $('#show .which').style.opacity = 1;
  $('#show .which').textContent = of > 1 ? `Chain ${k} of ${of}` : 'The chain';
  track.clear();
  show('show');
  sfx.chainOpen();
  for (const [i, l] of chain.links.entries()) {
    const pace = l.up ? speed * 0.5 : speed;     // a chain that split in two starts with links everyone has seen
    G.at = i;
    l.up = true;
    track.focus(i, i ? 650 : 0);
    track.add(l, { replay: 2.3 * pace });
    if (l.kind === 'draw') sfx.scribble(2.2 * pace); else sfx.say(l.text.split(' ').length);
    tell('*');
    if (!i) tellAll();                           // phones that were drawing turn into the show's
    await beat((l.kind === 'draw' ? 4.4 : i ? 3 : 4) * pace);
    if (rushed()) return;
  }
  await verdict(chain, speed);
  G.shown.add(chain);
  tellAll();                                     // whoever started it can now look at it on their phone
}
/** The first sentence beside the last, and everyone says whether it's still the same story. */
async function verdict(chain, speed) {
  G.verdict = { open: true, votes: new Map() };
  const side = (l, cls, title) => {
    const face = mouth(l.color, 'listen', cls === 'b' ? 'flip' : ''), box = h('div', `abs side ${cls}`, face, h('div', 'how', title));
    box.face = face;
    if (l.kind === 'draw') { const c = h('canvas'); c.width = c.height = Math.round(17 * px()); paintSheet(c, l.strokes); box.append(h('div', 'sheet', c)); } else {
      const t = words(l.text), strip = h('div', 'strip', t);
      strip.style.setProperty('--tint', TINTS[(chain.links.indexOf(l) / 2 | 0) % TINTS.length]);
      box.append(strip);
      box.text = t;
    }
    return box;
  };
  const a = side(chain.links[0], 'a', 'How it started'), b = side(chain.links.at(-1), 'b', 'How it ended');
  const half = cls => h('div', `half ${cls}`, h('span', '', h('b'), h('em')), h('div', 'heads'));
  $('#verdict').replaceChildren(h('div', 'abs big ask', 'Did the story survive?'), a, b, h('div', 'abs poll', half('yes'), half('no')));
  $('#show .which').style.opacity = 0;
  track.overview();
  $('#verdict').classList.remove('off');
  for (const s of [a, b]) if (s.text) fit(s.text, 4.6, 1.8, 38, 14);
  sfx.question();
  drawPoll();
  tell('*');
  const from = now();
  await until(() => rushed() || (now() - from > 3400 * speed && G.verdict.votes.size >= here().length), 5 * speed);
  G.verdict.open = false;
  tell('*');
  const all = [...G.verdict.votes.values()], yes = all.filter(Boolean).length, ok = yes * 2 > all.length;
  if (all.length) {
    if (ok) { G.survived.push(chain); sfx.intact(); } else sfx.lost();
    $('#verdict .ask').remove();
    $('#verdict').append(h('div', `abs big stamp${ok ? ' yes' : ''}`, ok ? 'It survived!' : LOST[G.lost++ % LOST.length]));
    dress(a.face, ok ? 'joy' : 'gasp');
    dress(b.face, ok ? 'joy' : 'sad');
    if (ok) scraps(50, 6);
  }
  await beat(2 * speed);
}
const LOST = R.shuffled(['Lost on the way', 'Not a word of it', 'Never happened', 'A different story'], vn.random);
G.lost = 0;
/** The votes so far: a count, and that many paper mouths. They're blank, because nobody has to say who said what. */
function drawPoll() {
  const all = [...G.verdict.votes.values()], yes = all.filter(Boolean).length;
  for (const [cls, n, one, more, mood] of [['yes', yes, 'says yes', 'say yes', 'smile'], ['no', all.length - yes, 'says no', 'say no', 'gasp']]) {
    const half = $(`#verdict .${cls}`), heads = half.querySelector('.heads');
    half.querySelector('b').textContent = n;
    half.querySelector('em').textContent = n === 1 ? one : more;
    while (heads.children.length > n) heads.lastChild.remove();
    while (heads.children.length < n) heads.append(mouth('#fffdf7', mood, 'head'));
    heads.style.setProperty('--w', u(Math.min(3.7, 27 / Math.max(1, n))));
  }
}
/** A few chains at once, whole. */
async function playPage(chains) {
  Object.assign(G, { mode: 'show', verdict: null, now: { id: ++showId, chains, page: true } });
  const rows = $('#page .rows'), room = 44 / chains.length - 3.4;
  rows.replaceChildren();
  show('page');
  sfx.chainOpen();
  for (const c of chains) {
    const pics = c.links.filter(l => l.kind === 'draw').length, say = c.links.length - pics, g = 2.6, ratio = c.links.length > 5 ? 1.25 : 1.6;
    const ht = Math.min(room, (94 - (c.links.length - 1) * (g - 0.5)) / (pics + say * ratio)), row = h('div', 'row');
    row.style.setProperty('--h', u(ht));
    row.style.setProperty('--g', u(g));
    c.links.forEach((l, i) => {
      if (i) row.append(html(linksSvg([PLAIN[1], PLAIN[0], PLAIN[1]], { rx: 27, ry: 17, step: 34 })));
      const w = l.kind === 'draw' ? ht : ht * ratio, cell = h('div', 'cell');
      cell.style.width = u(w);
      cell.style.setProperty('--i', i);
      if (l.kind === 'draw') { const cv = h('canvas'); cv.width = cv.height = Math.round(ht * px() * Math.min(2, devicePixelRatio || 1)); paintSheet(cv, l.strokes); cell.append(h('div', 'sheet', cv)); } else {
        const t = words(l.text), strip = h('div', 'strip', t);
        strip.style.setProperty('--tint', TINTS[(i / 2 | 0) % TINTS.length]);
        cell.append(strip);
        cell.fit = () => fit(t, 3, 1.1, w - 2.2, ht - 1);
      }
      const face = mouth(l.color, l.kind === 'draw' ? 'joy' : 'smile');
      face.firstChild.classList.add('still');
      cell.append(h('div', 'by', face, tag(l), heartsOf(l)));
      cell.slim = () => slim(cell.querySelector('.tag'), w - 2.9);
      row.append(cell);
      l.up = true;
    });
    rows.append(row);
    for (const cell of row.children) { cell.fit?.(); cell.slim?.(); }
  }
  tell('*');
  tellAll();
  await beat(R.PAGE - 0.4);
  for (const c of chains) G.shown.add(c);
}
async function playShow() {
  const { shows, speed } = R.planShow(G.chains, Math.min(R.SHOW_MAX, time() - R.ENDING));
  G.shows = shows;
  G.tasks.clear();
  for (const [i, s] of shows.entries()) {
    const need = s.page ? R.PAGE : R.chainTime(s.full.links.length) * speed;
    if (time() - SCORES - 4 < need * 0.7) continue;     // the clock ran faster than planned
    if (s.page) await playPage(s.page); else await playChain(s.full, i + 1 - shows.slice(0, i).filter(x => x.page).length, shows.filter(x => x.full).length, speed);
  }
}

// ---- the points --------------------------------------------------------------------------------------
// Everybody floats up on a paper chain of their own, a loop for every heart and every story that survived (or for a few, in
// a big room). LANES is what drawStrings draws.
const PARTS = [['drawings', 'Hearts for drawings', TINTS[1]], ['sentences', 'Hearts for sentences', TINTS[0]], ['intact', 'Stories that survived', TINTS[2]]];
let LANES = [];
function setLanes() {
  const rows = [...roster.keys()].map(id => G.rows.find(r => r.id === id)).filter(Boolean), n = rows.length, few = n <= 9, col = Math.min(13, 94 / n), base = few ? 48.4 : 44.4;
  const tall = Math.min(8.4, col * (few ? 0.8 : 1.1)), num = few ? 2.9 : Math.min(2, col * 0.42), best = Math.max(1, ...rows.map(r => r.total)), room = base - 13.6 - tall * 1.22 - num * 1.2;
  const unit = R.HEART * Math.ceil(best / R.HEART / 20), pitch = Math.min(3.2, room / (best / unit)), box = $('#scores');
  box.classList.toggle('many', !few);
  box.querySelector('.floor').style.top = u(base);
  box.querySelector('.key').replaceChildren(...PARTS.map(([k, label, color]) => { const s = h('span', k, html(linksSvg([color, color])), label); return s; }));
  LANES = rows.map((r, i) => {
    const p = roster.get(r.id), x = 50 - (col * n) / 2 + (i + 0.5) * col, sum = h('b', '', '0'), face = mouth(p.color, 'smile'), rider = h('div', 'rider', face, sum), name = h('div', 'name', h('span', '', p.name));
    Object.assign(name.style, { left: u(x), top: u(base + 0.9), width: u(few ? col - 0.4 : 8), fontSize: u(few ? 2.2 : Math.min(1.8, col * 0.5)) });
    rider.style.setProperty('--tall', u(tall));
    rider.style.setProperty('--num', u(num));
    return { r, x, base, pitch, unit, tall, thick: Math.min(pitch * 0.42, col * 0.24, 1.25), rider, face, sum, name, up: 0, from: 0, to: 0, at: 0, phase: rand() * 6, loops: [] };
  });
  box.querySelector('.lanes').replaceChildren(...LANES.flatMap(l => [l.name, l.rider]));
  for (const { name } of LANES) for (let f = few ? 2.2 : Math.min(1.8, col * 0.5); f > 0.95 && (Math.max(name.scrollWidth, name.firstChild.offsetWidth) > name.clientWidth + 1 || Math.max(name.scrollHeight, name.firstChild.offsetHeight) > name.clientHeight + 1); f -= 0.08) name.style.fontSize = u(f);
  return LANES;
}
async function grow(lanes, s) {
  for (const [k, , color] of PARTS) {
    if (!lanes.some(l => l.r[k])) continue;
    $(`#scores .key .${k}`).classList.add('on');
    for (const l of lanes) {
      if (!l.r[k]) continue;
      l.from = l.up;
      l.to = l.up + l.r[k] / l.unit;
      while (l.loops.length < Math.round(l.to)) l.loops.push(color);
      l.at = now();
      l.long = s * 760;
      dress(l.face, 'talk');
    }
    await wait(s);
    for (const l of lanes) dress(l.face, 'smile');
  }
  const best = Math.max(...lanes.map(l => l.r.total));
  for (const l of lanes) {
    const won = best > 0 && l.r.total === best;
    dress(l.face, won ? 'joy' : l.r.total ? 'smile' : 'zip', won);
    l.rider.classList.toggle('first', won);
    l.name.classList.toggle('first', won);
    if (won) scraps(l.x, l.base - l.up * l.pitch - l.tall / 2, 22);
  }
}
function drawStrings(t) {
  for (const l of LANES) {
    const k = l.at ? clamp((now() - l.at) / l.long, 0, 1) : 0, ease = 1 - (1 - k) ** 3;
    if (l.at) l.up = l.from + (l.to - l.from) * ease;
    const lean = calm() ? 0 : Math.sin(t * 0.8 + l.phase) * Math.min(0.5, l.up * 0.06), n = Math.ceil(l.up - 0.02), at = i => l.x + lean * (i / Math.max(1, l.up)) ** 2;
    const points = Math.round(l.up * l.unit / 10) * 10;
    if (l.shown !== points) { l.shown = points; l.sum.textContent = points; }
    gc.save();
    // a row of links, standing on its end
    gc.transform(0, -1, 1, 0, 0, l.base);
    drawLinks(gc, Array.from({ length: n }, (_, i) => ({ x: Math.min(i + 0.5, l.up) * l.pitch, y: at(i + 0.5), rx: l.pitch * 0.66, ry: l.thick, color: l.loops[i] ?? PLAIN[0] })));
    gc.restore();
    l.rider.style.transform = `translate(${u(at(l.up))}, ${u(l.base - l.up * l.pitch)})`;
  }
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
  finish({ ...(winner ? { winner } : {}), message: winner ? `${plural(hearts, 'heart')} given. ${G.survived.length ? `${plural(G.survived.length, 'story', 'stories')} survived.` : 'No story survived.'}` : 'Nobody gave a heart. The stories were too shocking.',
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
    me.psst = now();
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
  if (!G.chains.some(c => c.links.length > 1)) return finish({ message: 'Nobody passed anything on. The secrets are safe.' });
  await playScores();
}
const quiet = e => { if (e !== ABORT) throw e; };
vn.onStart(() => { game().catch(quiet); });
vn.onEnd(() => { alive = false; sfx.stop(); });
// Drawing, reading and looking at chains are all playing: don't let the engine think the room is idle.
setInterval(() => { if (alive && G.mode !== 'lobby' && here().length) vn.busy(); }, 4000);

let ticked = 0;
// On a machine that can't keep up, the mouths hold still.
setInterval(() => document.body.classList.toggle('calm', vn.fps > 0 && vn.fps < 24), 2000);
vn.loop((dt, t) => {
  drawGarland(t);
  if (G.mode === 'lobby') demo.paint();
  if (G.mode === 'show') track.paint();
  sfx.tune(alive && G.mode === 'work');
  if (G.mode === 'work' || G.mode === 'collect') {
    const s = Math.max(0, Math.ceil((G.endsAt - now()) / 1000)), el = $('#work .clock');
    if (el.textContent !== String(s)) { el.textContent = s; el.classList.toggle('hurry', s <= 10); if (s <= 5 && s !== ticked && G.mode === 'work') sfx.tick(s === 1); ticked = s; }
  }
});

await Promise.all(['8px Bagel', '8px Brush', '750 8px Gabarito'].map(f => document.fonts.load(f)));
drawLobby();
runDemo().catch(quiet);
vn.ready();
