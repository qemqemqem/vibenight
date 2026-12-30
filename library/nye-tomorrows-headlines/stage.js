// Tomorrow's Headlines, the big screen. phone.js is the other half; game.js has the rules, headlines.json the headlines.
// A round: everybody finishes a headline, two to four people the same one. Then each headline goes up as rival front pages
// side by side, everyone else votes, and the votes land under them as the voters' gems.
// Rounds go on until the clock runs short. The best endings then run for the front page of the year.
import vn from '/sdk/vibenight.js';
import { parseHeadlines, clean, same, shuffled, planRound, deal, makePage, canVote, canPick, count, finalists, pageSeconds, voteSeconds, countSeconds, writeSeconds } from './game.js';
import { INK, IVORY, PAPERS, TOSS, photo } from './look.js';
import { h, u, who, pieces, paper, setEnding, setType } from './paper.js';
import { g, quiet, bright, ballOut, pop, pops } from './light.js';
import * as sfx from './sound.js';

const FRONT_S = 6, BOARD_S = 9.5, FINAL_S = 21;
const END_S = FRONT_S + BOARD_S + 2;       // always kept back for the front page and the points
const ABORT = Symbol('abort');

document.body.insertAdjacentHTML('afterbegin', `
<div id="app">
  <section id="lobby"><div class="abs title display gilt">Tomorrow’s Headlines</div><div class="abs stand"></div><div class="abs gems"></div></section>
  <section id="write" class="off"><div class="abs clock"><svg viewBox="0 0 34 34"><defs><linearGradient id="ringGold" x2="1" y2="1"><stop stop-color="#fff0c4"/><stop offset="0.5" stop-color="#d49c43"/><stop offset="1" stop-color="#f7dc9a"/></linearGradient></defs><circle cx="17" cy="17" r="16"/><circle class="left" cx="17" cy="17" r="16" pathLength="1" stroke-dasharray="1 2"/></svg><div class="secs display title gilt"></div></div><div class="abs names"></div></section>
  <section id="page" class="off"><div class="abs ask display"></div><div class="abs title display gilt">Which was the funniest tonight?</div><div class="abs stand"></div></section>
  <section id="front" class="off"></section>
  <section id="board" class="off"><div class="abs title display gilt">Final scores</div><div class="abs key"></div><div class="abs floor"></div><div class="cols"></div></section>
  <div class="abs" id="status"></div>
  <div class="abs" id="thrown"></div>
</div>`);

const $ = s => document.querySelector(s);
const sleep = ms => new Promise(r => setTimeout(r, ms));
const fmt = n => Math.round(n).toLocaleString('en-US');
const plural = (n, word) => `${fmt(n)} ${word}${n === 1 ? '' : 's'}`;
const rand = vn.rng();            // for looks only
// Each decision has its own dice, so two screens showing this game deal and shuffle alike even if a message reached one of them late.
const dice = n => vn.rng(vn.seed + n * 7919);
/** December 2027 goes by as the game does; the front page of the year is the 31st. */
const DAY = 86400000, NYE = Date.UTC(2027, 11, 31);
const date = back => new Date(NYE - back * DAY).toLocaleDateString('en-US', { month: 'long', day: 'numeric', year: 'numeric', timeZone: 'UTC' });

const [headlines] = await Promise.all([
  fetch('./headlines.json').then(r => r.json()).then(parseHeadlines),
  ...['20px Nameplate', '500 20px Print', '800 20px Print'].map(f => document.fonts.load(f)),
]);
const byId = new Map(headlines.map(x => [x.id, x]));

// This browser remembers which headlines it has used, so a second game tonight has new ones while there are any. The first
// screen's list goes out to the phones, and they pass it to any other screen showing this game (see 'plan' below).
const MEMORY = 'tomorrows-headlines.used';
const used = (() => { try { return JSON.parse(localStorage.getItem(MEMORY)) ?? {}; } catch { return {}; } })();
const remember = x => { used[x.id] = Date.now(); try { localStorage.setItem(MEMORY, JSON.stringify(used)); } catch { /* storage is off: repeats are possible */ } };
let plan = shuffled(headlines, dice(0)).sort((a, b) => (used[a.id] ?? 0) - (used[b.id] ?? 0));

// ---- players ------------------------------------------------------------------------------
const roster = new Map();   // id → { id, name, color, seq, gone, votes, soldOut, front, nVotes, nSoldOut, nFront }
let seq = 0;
const total = c => c.votes + c.soldOut + c.front;
const active = () => [...roster.values()].filter(c => !c.gone);
const ranking = () => active().sort((a, b) => total(b) - total(a) || a.seq - b.seq);
const rankOf = c => 1 + active().filter(o => total(o) > total(c)).length;
const nameOf = id => (id === null ? 'the computer' : roster.get(id)?.name ?? 'someone');

// ---- the game's state, and what each phone shows of it ----------------------------------------
// pages: this round's headlines, [{ id, x: headline, back: days before the 31st, writers, final }]. page: the one on the screen, with
// versions once it's up. texts and drafts: page id → Map(player → words). late: who joined too late for the deadline and has
// until their page goes up.
const G = { mode: 'lobby', round: 0, pages: [], turn: -1, page: null, texts: new Map(), drafts: new Map(), late: new Set(), votes: new Map(), result: null, win: 1, endsAt: 0, ended: false };
let alive = true;
async function wait(ms) { await sleep(ms); if (!alive) throw ABORT; }

const story = pg => ({ p: pg.id, section: pg.x.section, before: pg.x.before, after: pg.x.after });
/** The headlines this player still has to write for. */
function jobs(id) {
  const open = G.mode === 'write' ? G.pages : G.late.has(id) ? G.pages.slice(G.turn + 1) : [];
  return open.filter(pg => pg.writers.includes(id)).map(pg => {
    // our lines, each writer starting on a different one, without those that somebody else on the page has already sent in
    const first = pg.writers.indexOf(id), taken = [...G.texts.get(pg.id) ?? []].filter(([p]) => p !== id).map(([, t]) => t), free = pg.x.house.filter(a => !taken.some(t => same(a, t))), house = free.length ? free : pg.x.house;
    return { ...story(pg), mine: G.texts.get(pg.id)?.get(id) ?? null, draft: G.drafts.get(pg.id)?.get(id) ?? '', ideas: house.map((_, i) => house[(i + first) % house.length]) };
  });
}
// The whole picture each time, so a phone that reloads is right at once.
function snapshot(id) {
  const c = roster.get(id), s = { s: G.mode, of: active().length };
  if (G.mode === 'lobby') s.plan = plan.map(x => x.id);
  if (c) Object.assign(s, { total: total(c), rank: rankOf(c) });
  if (G.mode === 'write' || G.mode === 'vote') Object.assign(s, { ends: Math.max(0, Math.round(G.endsAt - performance.now())), win: G.win });
  s.jobs = jobs(id);
  const pg = G.page;
  if (pg && ['show', 'vote', 'count', 'result'].includes(G.mode)) {
    s.page = { ...(pg.final ? { p: pg.id } : story(pg)), final: !!pg.final, on: pg.versions.some(v => v.by === id) };
    if (G.mode !== 'show') s.pick = G.votes.get(id) ?? null;
    if (G.mode === 'vote' && canVote(pg.versions, id, pg.final)) s.lines = pg.versions.map(v => ({ text: v.text, own: v.by === id, ...(pg.final ? { before: v.x.before, after: v.x.after } : {}) }));
    if (G.mode === 'result') s.res = pg.versions.filter(v => v.by === id).map(v => { const r = G.result[pg.versions.indexOf(v)]; return { text: v.text, votes: r.voters.length, points: r.points + r.bonus, sweep: r.sweep, best: r.best, borrowed: v.borrowed }; })[0] ?? null;
    if (G.mode === 'result' && s.pick !== null) s.liked = { text: pg.versions[s.pick].text, by: nameOf(pg.versions[s.pick].by), house: pg.versions[s.pick].by === null };
  }
  if (G.mode === 'front') s.front = { ...G.front, mine: G.front.by === id };
  if (G.mode === 'board' && c) s.sum = { votes: c.votes, nVotes: c.nVotes, soldOut: c.soldOut, nSoldOut: c.nSoldOut, front: c.front, nFront: c.nFront };
  return s;
}
// The server silently drops whatever a screen sends beyond 200 messages a second, and each state or buzz for one phone is a
// message. So everything waits in one line that lets 125 a second through, with whoever just did something at the front.
// Nothing one player does changes what the others' phones show, so only a new screen goes to everybody.
const urgent = new Set(), outbox = new Set(), buzzes = new Map();
const send = id => { if (roster.has(id)) urgent.add(id); };
const sendAll = () => { for (const c of active()) outbox.add(c.id); };
const buzz = (id, ms) => { if (id !== null) buzzes.set(id, ms); };
setInterval(() => {
  let room = 5;
  for (const line of [urgent, outbox]) for (const id of line) {
    if (!room) return;
    urgent.delete(id); outbox.delete(id);
    if (roster.has(id)) { vn.phoneState(id, snapshot(id)); room--; }
  }
  for (const [id, ms] of buzzes) { if (!room--) return; buzzes.delete(id); vn.vibrate(id, ms); }
}, 40);

// ---- the line at the top, and the clock ----------------------------------------------------------------
function status(text, secs = null) {
  const el = $('#status');
  el.replaceChildren(text, ...(secs === null ? [] : [h('b', '', String(secs))]));
  el.classList.toggle('late', secs !== null && secs <= 5);
}
let lastSec = -1;
function startClock(seconds) {
  G.win = seconds * 1000;
  G.endsAt = performance.now() + G.win;
  lastSec = -1;
}
vn.loop(() => {
  if (G.mode !== 'write' && G.mode !== 'vote') return;
  const left = Math.max(0, G.endsAt - performance.now()), sec = Math.ceil(left / 1000);
  if (G.mode === 'write') $('#write .left').style.strokeDashoffset = 1 - left / G.win;
  if (sec === lastSec) return;
  lastSec = sec;
  if (G.mode === 'write') { $('#write .secs').textContent = String(sec); $('#write').classList.toggle('late', sec <= 5); } else drawVoted();
  if (sec > 0 && sec <= 5) sfx.tick(sec <= 3);
});

// ---- small things ----------------------------------------------------------------------------------------
function show(id) { for (const s of document.querySelectorAll('#app > section')) s.classList.toggle('off', s.id !== id); }
/** A paper flies up from the street and stops with a slap, under a flashbulb. */
function land(el, tilt, power = 1) {
  el.animate([{ transform: `translateY(${70 * g.uPx()}px) rotate(${tilt * 4}deg) scale(1.15)` }, { transform: `translateY(${-0.7 * g.uPx()}px) rotate(${-tilt * 0.3}deg)`, offset: 0.78 }, { transform: 'none' }], { duration: 440, easing: 'cubic-bezier(.2, .75, .35, 1)' });
  setTimeout(() => { sfx.slam(tilt > 0 ? 1 : 0); pop(power); }, 270);
}

/** Something thrown at the papers lands low on the edge of one, so the words stay readable. */
let inAir = 0;
function toss(emoji, name) {
  if (!alive || inAir > 14 || G.mode === 'board') return;
  let x = 6 + rand() * 88, y = 47 + rand() * 4;
  const papers = [...document.querySelectorAll('#page:not(.off) .slot:not(.waiting) .paper')];
  if (papers.length) {
    const r = papers[(rand() * papers.length) | 0].getBoundingClientRect(), a = $('#app').getBoundingClientRect(), s = a.width / 100, side = rand();
    x = ((side < 0.4 ? r.left : side < 0.8 ? r.right : r.left + rand() * r.width) - a.left) / s;
    y = ((side < 0.8 ? r.top + (0.68 + rand() * 0.3) * r.height : r.bottom) - a.top) / s;
  }
  const el = h('div', '', h('i', 'coin', h('span', '', emoji)), h('small', '', name ?? ''));
  el.style.top = u(y);
  el.style.setProperty('--r', `${((rand() - 0.5) * 24).toFixed(0)}deg`);
  $('#thrown').append(el);
  const half = el.offsetWidth / g.uPx() / 2 + 0.5;
  el.style.left = u(Math.min(100 - half, Math.max(half, x)));
  inAir++;
  setTimeout(() => { el.remove(); inAir--; }, 2800);
  sfx.toss();
}

// ---- screens ------------------------------------------------------------------------------------------
/** While people join: a gem for each. The engine's own list, at the left, has the names. */
function drawGems(newest = null) {
  $('#lobby .gems').replaceChildren(...active().map(c => { const e = who(c, 'gem'); e.textContent = ''; if (c.id === newest) requestAnimationFrame(() => g.sparks(g.at(e), { count: 26, speed: 9 })); return e; }));
}
/** The mirror ball hangs over the engine's box, which grows with everyone who joins. */
function hangBall({ info }) {
  if (G.mode !== 'lobby') return;
  const at = g.at($('#app'), 0.215, 0.27), room = info ? info.y / g.uPx() : 99;
  g.ball.to({ x: at.x, y: Math.min(at.y, room * 0.48), r: Math.min(8, Math.max(2.4, room * 0.36)) }, 0.6);
}
vn.onOverlays(hangBall);
/** And one front page after another, each with a blank that gets two different endings. */
async function attract() {
  quiet(0.01); g.set({ dim: 0.3 });
  g.ball.set({ x: g.at($('#app'), 0.215).x, y: -12 });
  hangBall(vn.overlays);
  const samples = shuffled(headlines.filter(x => x.house.every(a => a.length < 34) && x.before.length > 24), dice(1)).slice(0, 12), stand = $('#lobby .stand');
  const up = async (ms, fn) => { await sleep(ms); if (G.mode === 'lobby' && alive) fn(); return G.mode === 'lobby' && alive; };
  for (let i = 0; G.mode === 'lobby' && alive; i++) {
    const x = samples[i % samples.length], el = paper(x, null, { name: PAPERS[i % PAPERS.length], date: date(0) }), old = [...stand.children];
    stand.append(el);
    setType(el, 7.4);
    land(el, i % 2 ? 1.2 : -1.2, 0.7);
    setTimeout(() => old.forEach(o => o.remove()), 450);
    for (const words of x.house.slice(0, 2)) if (!await up(i ? 1700 : 900, () => { setEnding(el, words); setType(el, 7.4); el.querySelector('.ending').animate([{ transform: 'scale(1.12)', opacity: 0 }, { transform: 'none', opacity: 1 }], { duration: 160 }); sfx.slam(2); pop(0.6); })) return;
    if (!await up(2600, () => {})) return;
  }
}

/** Waits until done() has been true for a moment, or the clock runs out. People think without touching their phones: that isn't an idle room. */
async function untilDone(done) {
  let at = 0, busyAt = 0;
  for (;;) {
    await wait(50);
    const now = performance.now();
    if (now - busyAt > 5000) { busyAt = now; vn.busy(); }
    if (done()) { at ||= now; if (now - at > 800) return; } else at = 0;
    if (now >= G.endsAt) return;
  }
}

// ---- writing --------------------------------------------------------------------------------------------
const writersLeft = () => G.pages.flatMap(pg => pg.writers.filter(id => !roster.get(id).gone && !G.texts.get(pg.id)?.has(id)));
/** Everybody's name. When their line is in, their gem lights up. */
let namesOf = '';
function drawNames() {
  const people = active().filter(c => G.pages.some(pg => pg.writers.includes(c.id))), box = $('#write .names'), n = people.length, waiting = new Set(writersLeft()), key = people.map(c => c.id + c.name).join();
  if (key !== namesOf) {
    namesOf = key;
    const cols = n <= 8 ? 1 : n <= 18 ? 2 : 3, rows = Math.ceil(n / cols), row = Math.min(6.2, 46 / rows), size = Math.min([3.3, 2.7, 2][cols - 1], row * 0.62);
    Object.assign(box.style, { gridTemplateColumns: `repeat(${cols}, ${cols === 1 ? 'auto' : 'minmax(0, 1fr)'})`, gridTemplateRows: `repeat(${rows}, auto)`, gridAutoFlow: 'column' });
    box.style.setProperty('--gap', u(row - size * 1.45));
    box.replaceChildren(...people.map(c => { const e = who({ name: '', color: c.color }), name = h('span', '', c.name); e.dataset.id = c.id; e.append(name); return e; }));
    $('#write').classList.toggle('crowd', cols > 2);
    // one size for everybody: the largest at which the longest name fits
    for (let f = size; ; f -= 0.1) { box.style.setProperty('--name', u(f)); if (f < 1.55 || [...box.children].every(e => e.lastChild.scrollWidth <= e.lastChild.clientWidth + 1)) break; }
  }
  for (const e of box.children) {
    const done = !waiting.has(e.dataset.id);
    if (done && !e.classList.contains('done')) { const at = g.at(e, 0, 0.5); g.sparks({ x: at.x + 1.4, y: at.y }, { count: 22, speed: 8 }); }
    e.classList.toggle('done', done);
  }
}

async function writing(round) {
  G.round++;
  const ids = active().map(c => c.id).sort(), writers = deal(ids, round.sizes, round.each, dice(G.round * 100));
  G.pages = writers.map((w, i) => ({ id: `${G.round}.${i}`, x: plan[(next + i) % plan.length], writers: w }));
  next += G.pages.length;
  G.texts = new Map(G.pages.map(pg => [pg.id, new Map()]));
  G.drafts = new Map(G.pages.map(pg => [pg.id, new Map()]));
  G.late.clear();
  Object.assign(G, { mode: 'write', turn: -1, page: null });
  startClock(writeSeconds(round.each));
  namesOf = '';
  status('');
  quiet(); ballOut();
  show('write');
  drawNames();
  sendAll();
  sfx.vamp(true);
  await untilDone(() => !writersLeft().length);
  // Time's up: the phones' last drafts are still on their way, and what's typed counts.
  await wait(350);
  for (const pg of G.pages) for (const [id, text] of G.drafts.get(pg.id)) if (clean(text) && !G.texts.get(pg.id).has(id)) G.texts.get(pg.id).set(id, clean(text));
  sfx.vamp(false);
  sfx.deadline();
}

function file(id, pageId, text) {
  const pg = G.pages.find(x => x.id === pageId), line = clean(text);
  if (!line || !pg?.writers.includes(id) || !(G.mode === 'write' || (G.late.has(id) && G.pages.indexOf(pg) > G.turn))) return;
  if (!G.texts.get(pageId).has(id)) sfx.filed();
  G.texts.get(pageId).set(id, line);
  if (G.mode === 'write') drawNames();
  for (const w of pg.writers) send(w);      // up to three others, whose list of lines to borrow just got shorter
}

/** A late joiner gets the emptiest headline that can still take them: any before the deadline, after it one at least two stories away. */
function squeezeIn(id) {
  if (G.pages.some(pg => pg.writers.includes(id))) return;
  const writing = G.mode === 'write';
  if (writing ? G.endsAt - performance.now() < 8000 : !['show', 'vote', 'count', 'result'].includes(G.mode) || G.page?.final) return;
  const open = G.pages.filter((pg, i) => (writing || i > G.turn + 1) && pg.writers.length < 4 && active().length - pg.writers.length >= 2);
  if (!open.length) return;
  open.sort((a, b) => a.writers.length - b.writers.length)[0].writers.push(id);
  if (!writing) G.late.add(id);
}

// ---- a headline goes up ----------------------------------------------------------------------------------------------
const voters = () => active().filter(c => canVote(G.page.versions, c.id, G.page.final));
function drawVoted() {
  const all = voters(), n = all.filter(c => G.votes.has(c.id)).length;
  status(all.length === 1 ? `${all[0].name} decides` : `Vote on your phone: ${n} of ${all.length}`, lastSec);
}


const SEAL = (() => { let d = ''; for (let i = 0; i <= 72; i++) { const a = (i / 72) * Math.PI * 2, r = i % 2 ? 46.5 : 50; d += `${i ? 'L' : 'M'}${(50 + r * Math.cos(a)).toFixed(2)} ${(50 + r * Math.sin(a)).toFixed(2)}`; } return `<svg viewBox="0 0 100 100"><defs><linearGradient id="sealGold" x2="1" y2="1"><stop stop-color="#b9822f"/><stop offset="0.25" stop-color="#ffeec0"/><stop offset="0.5" stop-color="#d49c43"/><stop offset="0.72" stop-color="#fff3cf"/><stop offset="1" stop-color="#b9822f"/></linearGradient></defs><path d="${d}Z" fill="url(#sealGold)"/><circle cx="50" cy="50" r="42" fill="none" stroke="#7d5113" stroke-width="0.9"/><circle cx="50" cy="50" r="40.2" fill="none" stroke="#7d5113" stroke-width="0.4"/></svg>`; })();
const sold = [];        // every line that has had its vote: { by, text, x, votes, share, back }

/** The voters' gems under the papers, all in place but not yet seen. With their names if there's room, or without. */
function layTrays(slots, result) {
  const trays = slots.map(s => s.querySelector('.tray')), stand = $('#page .stand'), full = () => trays.some(t => t.scrollHeight > t.clientHeight + 1 || t.scrollWidth > t.clientWidth + 1);
  stand.classList.remove('bare');
  trays.forEach((t, i) => t.replaceChildren(...result[i].voters.map(id => { const e = who(roster.get(id)); e.dataset.id = id; return e; })));
  for (let f = 2; full(); f -= 0.1) { if (f < 1.5) { stand.classList.add('bare'); trays.forEach(t => { t.style.fontSize = ''; for (const e of t.children) e.textContent = ''; }); return; } trays.forEach(t => { t.style.fontSize = u(f); }); }
}
/** A gem comes up from the room to the paper it's for. */
function castVote(e) {
  const p = g.uPx(), at = g.at(e, 0, 0.5);
  e.style.visibility = 'visible';
  e.animate([{ transform: `translate(${(innerWidth / p / 2 - at.x) * p * 0.6}px, ${(innerHeight / p + 3 - at.y) * p}px) scale(2.2)` }, { transform: 'none' }], { duration: 300, easing: 'cubic-bezier(.1, .7, .3, 1)' });
  setTimeout(() => g.sparks({ x: at.x + 0.7, y: at.y }, { count: 14, speed: 7 }), 240);
}

async function putUp(pg, k) {
  const { versions } = pg, n = versions.length, box = $('#page'), max = n > 3 ? 5.4 : n > 2 ? 7 : 9;
  Object.assign(G, { mode: 'show', page: pg, votes: new Map(), result: null });
  vn.busy();
  box.className = pg.final ? 'final' : '';
  status('');
  quiet(0.6);
  const stand = box.querySelector('.stand'), ask = box.querySelector('.ask');
  stand.className = `abs stand n${n}`;
  stand.style.setProperty('--w', u([0, 46.5, 46.5, 30.4, 22.3][n]));
  stand.style.setProperty('--top', pg.final ? 10.4 : 5.8);
  stand.style.setProperty('--tall', pg.final ? 38 : 42);
  const slots = versions.map((v, i) => h('div', 'slot waiting', paper(v.x ?? pg.x, v.text, { name: PAPERS[i], date: date(pg.back) }), h('div', 'tray')));
  for (const s of slots) s.querySelector('.by').append('By ', h('span', 'blot'));
  stand.replaceChildren(...slots);
  ask.className = 'abs ask display';
  ask.replaceChildren(...(pg.final ? [] : [h('div', '', pg.x.before, h('span', 'hole'), pg.x.after)]));
  show('page');
  for (const s of slots) setType(s.firstChild, max);
  sfx.open();
  sendAll();
  await wait((pg.final ? 1200 : 1800) * k);
  ask.classList.add('gone');
  for (const [i, s] of slots.entries()) {
    s.classList.remove('waiting');
    land(s.firstChild, i % 2 ? 1.3 : -1.3);
    await wait((pg.final ? 1100 : 2200) * k);
  }

  // the vote
  G.mode = 'vote';
  startClock(Math.round(Math.max(5, (pg.final ? 10 : voteSeconds(n)) * k)));
  sendAll();
  if (voters().length) await untilDone(() => voters().every(c => G.votes.has(c.id)));
  G.mode = 'count';
  status('');
  sendAll();
  vn.busy();

  // the count: the voters' gems land one by one, under the paper each picked
  const result = count(versions, G.votes), order = shuffled([...G.votes], dice(G.round * 100 + 50 + G.turn)), each = Math.min(420, 2600 / Math.max(1, order.length)) * k, high = versions.map(() => 0);
  layTrays(slots, result);
  await wait(500);
  for (const [id, i] of order) {
    castVote(slots[i].querySelector(`.tray [data-id="${CSS.escape(id)}"]`));
    high[i]++;
    slots[i].querySelector('.tally').textContent = plural(high[i], 'vote');
    sfx.sold(high[i]);
    pop(0.5);
    await wait(each);
  }
  await wait(450 * k);

  // who wrote what, and who won
  G.result = result;
  versions.forEach((v, i) => {
    const r = result[i], c = roster.get(v.by), foot = slots[i].querySelector('.foot'), by = foot.querySelector('.by'), extra = pg.final ? 0 : r.bonus, paid = v.by !== null && r.points;
    by.replaceChildren('By ', c ? who(c) : nameOf(v.by), v.borrowed ? ' (hint)' : '');
    foot.querySelector('.tally').textContent = plural(r.voters.length, 'vote') + (paid ? `, ${fmt(r.points + extra)} points` : '');
    for (let size = 2.1; size > 1.5 && (foot.scrollWidth > foot.clientWidth + 1 || foot.scrollHeight > foot.clientHeight + 2); size -= 0.1) foot.style.fontSize = u(size);
    if (order.length) slots[i].classList.add(r.best ? 'best' : 'lost');
    if (!c) return;
    if (pg.final) { c.front += r.points; c.nFront += r.voters.length; } else {
      c.votes += r.points; c.nVotes += r.voters.length; c.soldOut += extra; c.nSoldOut += r.sweep ? 1 : 0;
    }
    if (r.best) buzz(v.by, r.sweep ? 120 : 50);
  });
  if (!pg.final) versions.forEach((v, i) => { if (v.by !== null && !v.borrowed) sold.push({ by: v.by, name: nameOf(v.by), color: roster.get(v.by)?.color, text: v.text, x: pg.x, votes: result[i].voters.length, share: result[i].voters.length / Math.max(1, order.length), back: pg.back }); });
  if (!order.length) status('No votes');
  const swept = pg.final ? -1 : result.findIndex(r => r.sweep), s = slots[swept];
  if (order.length) {
    bright(0.5);
    pops(s ? 4 : 3, 1.1);
    slots.forEach((o, i) => { if (result[i].best) { const at = g.at(o.firstChild); g.glow(at, 1.5, 'pale', at.w * 0.6, 2.4); for (const fx of [0, 1]) g.glitter(g.at(o.firstChild, fx, 0.06), { count: s ? 200 : 80, spread: 15, up: s ? 15 : 10 }); } });
  }
  if (s) {
    slots.forEach((o, i) => { if (o !== s) { o.style.setProperty('--side', i < swept ? -1 : 1); o.classList.add('fallen'); } });
    sfx.flop();
    await wait(420 * k);
    const seal = h('div', 'seal display');
    seal.innerHTML = `${SEAL}<div>Clean<br>sweep!</div>`;
    seal.style.setProperty('--seal', n > 3 ? 8.6 : n > 2 ? 9.6 : 11.6);
    s.append(seal);
    setTimeout(() => g.sparks(g.at(seal), { count: 90, speed: 20 }), 300);
    sfx.soldOut();
  } else if (order.length) sfx.best();
  G.mode = 'result';
  sendAll();
  await wait((pg.final ? 2600 : countSeconds(n) * 1000 - 3600) * k);
}

// ---- the end --------------------------------------------------------------------------------------------------------
/** The best line of the night, on the front page it deserves, with the runners-up under it. */
async function frontPage(w, also) {
  Object.assign(G, { mode: 'front', page: null, front: { by: w.by, name: w.name, text: w.text, before: w.x.before, after: w.x.after } });
  const sheet = paper(w.x, w.text, { name: PAPERS[0], date: date(0) });
  sheet.classList.add('sheet');
  sheet.querySelector('.story').after(h('div', 'by', 'By ', who(w)));
  if (also.length) {
    const more = h('div', 'also');
    more.style.setProperty('--n', also.length);
    for (const a of also) { const [before, words, after] = pieces(a.x, a.text); more.append(h('div', '', `${before} `, h('b', '', words), ` ${after}`, who(a))); }
    sheet.querySelector('.fold').after(more);
  }
  $('#front').replaceChildren(sheet);
  status('');
  show('front');
  setType(sheet, 10.5);
  sheet.classList.add('spin');
  bright(0.4);
  sfx.spin(1);
  vn.busy();
  await wait(1040);
  pop(2.4, { ...g.at(sheet, 0.5, 0.98) });
  for (const fx of [0, 1]) g.glitter(g.at(sheet, fx * 1.06 - 0.03, 0.3), { count: 280, spread: 24, up: 18 });
  const wide = innerWidth / g.uPx();
  for (let i = 0; i < 9; i++) setTimeout(() => { if (alive) g.rocket({ x: i % 2 ? wide - 3 - rand() * 9 : 3 + rand() * 9, y: 6 + rand() * 22 }, { kind: i % 3 === 2 ? 'willow' : 'shell', c: ['gold', 'white', 'pale'][i % 3], power: 1 + rand() * 0.5 }); }, i * 480);
  sfx.fanfare();
  sendAll();                               // the phones find out when the room does
  buzz(w.by, 200);
  await wait((FRONT_S - 1.04) * 1000);
}

/** Everybody's papers in a pile: first the votes, then what a clean sweep was worth, then the final. */
const PARTS = [['votes', 'Votes'], ['soldOut', 'Clean sweep'], ['front', 'Final']];
async function scores() {
  const list = active().sort((a, b) => a.seq - b.seq), n = list.length, few = n <= 10, best = Math.max(1, ...list.map(total)), col = Math.min(14, 94 / n), wide = Math.min(col * 0.72, 6.4), box = $('#board');
  // The tallest pile leaves room for its gem, its points and the mirror ball.
  const upright = col < 4.6, base = few ? 48 : upright ? 39.6 : 41, each = Math.min(4, ((base - (upright ? 25 : 22.6)) * 100) / best), left = 50 - (col * n) / 2;
  box.className = `${few ? 'few' : 'many'} ${upright ? 'upright' : ''}`;
  box.style.setProperty('--sum', u(few ? 3 : upright ? 1.8 : Math.min(2.4, col * 0.42)));
  box.style.setProperty('--gem', u(Math.min(2.2, col * 0.5)));
  box.querySelector('.floor').style.top = u(base + 0.15);
  box.querySelector('.key').replaceChildren(...PARTS.filter(([k]) => list.some(c => c[k])).map(([k, label]) => h('span', k, h('i', `sheaf ${k}`), label)));
  const lanes = list.map((c, i) => {
    const pile = h('div', 'pile'), sum = h('b', '', '0'), name = h('div', 'name', h('span', '', c.name)), gem = who(c, 'gem'), el = h('div', 'lane', sum, gem, pile, name);
    gem.textContent = '';
    Object.assign(el.style, { left: u(left + (i + 0.5) * col - wide / 2), width: u(wide), bottom: u(56.25 - base) });
    name.style.width = u(few ? col - 0.5 : col - 0.1);
    return { c, el, pile, sum, name, gem, points: 0 };
  });
  box.querySelector('.cols').replaceChildren(...lanes.map(l => l.el));
  // one size for every name, on up to two lines, the largest at which they all fit
  const fits = ({ name }) => { const r = name.getBoundingClientRect(), s = name.firstChild.getBoundingClientRect(); return s.width <= r.width + 1 && s.height <= (few ? 5.4 * g.uPx() : r.height + 1) && (!few || name.scrollWidth <= name.clientWidth + 1); };
  for (let f = few ? 2.2 : 2; ; f -= 0.1) { box.style.setProperty('--name', u(f)); if (f < 1.55 || lanes.every(fits)) break; }
  if (!lanes.every(fits)) box.classList.add('tight');
  await wait(1100);
  for (const [k] of PARTS) {
    if (!lanes.some(l => l.c[k])) continue;
    box.querySelector(`.key .${k}`).classList.add('on');
    sfx.board();
    for (const l of lanes) {
      const part = l.c[k], tall = (each * part) / 100, sheets = Math.ceil(tall / 0.75);
      l.from = l.points;
      l.points += part;
      for (let i = 0; i < sheets; i++) {
        const p = h('i', `sheaf ${k}`);
        p.style.setProperty('--t', u(tall / sheets));
        p.style.setProperty('--in', (rand() * 0.5).toFixed(2));
        p.style.setProperty('--wait', `${Math.round((i / sheets) * 420)}ms`);
        l.pile.append(p);
      }
    }
    for (let i = 1; i <= 10; i++) {   // the totals count up with the piles
      await wait(60);
      for (const l of lanes) if (l.c[k]) l.sum.textContent = fmt(i === 10 ? l.points : Math.round((l.from + (l.c[k] * i) / 10) / 10) * 10);
    }
    await wait(750);
  }
  const won = lanes.filter(l => total(l.c) === best);
  for (const l of won) l.el.classList.add('first');
  sfx.best();
  if (!won.length) return;
  // The ball comes down over whoever won.
  const at = g.at(won[0].sum, 0.5, 0), r = 3.2;
  g.ball.set({ x: at.x, y: -12, r });
  g.to({ rays: 1.4, spots: 1.3 }, 1);
  await g.ball.to({ y: at.y - r - 1.2 }, 0.9);
  pop(0.8);
  for (const l of won) g.glitter(g.at(l.gem), { count: 200, spread: 22, up: 14 });
  g.show(3, 1.3, { top: 6, bottom: 20 });
}

async function finale() {
  const runners = finalists(sold);
  let winner = runners[0] ?? null;
  // With time in hand, the room picks the front page. (Two people can't: each could only vote for the other.)
  if (runners.length > 1 && active().length > 2 && vn.timeLeft() - END_S >= FINAL_S) {
    const versions = runners.map(r => ({ by: r.by, text: r.text, x: r.x, borrowed: false }));
    const pg = { id: 'final', final: true, back: 0, writers: [], versions };
    G.turn = 99;
    await putUp(pg, 1);
    const n = G.result.map(r => r.voters.length);
    winner = runners[n.indexOf(Math.max(...n))];    // a tie goes to the bigger seller of the night
  }
  if (winner) await frontPage(winner, [...sold].filter(s => s.votes && s.x !== winner.x).sort((a, b) => b.share - a.share || b.votes - a.votes).filter((s, i, all) => all.findIndex(o => o.x === s.x) === i).slice(0, 3));
  if (active().length) {
    G.mode = 'board';
    quiet(0.8);
    status('');
    show('board');
    sendAll();
    vn.busy();
    const at = performance.now();
    await scores();
    await wait(Math.max(0, BOARD_S * 1000 - (performance.now() - at)));
  }
  finish(winner);
}

const told = s => `${s.x.before}${s.text}${s.x.after}`;
/** A small print of a front page, for the show between games to look back on. */
function clipping(s) {
  const c = document.createElement('canvas'), d = c.getContext('2d'), W = (c.width = 800), H = (c.height = 450), foil = d.createLinearGradient(180, 0, 620, 60);
  d.fillStyle = IVORY; d.fillRect(0, 0, W, H);
  ['#7d5113', '#cf9a3d', '#8a5a18', '#e2b65c', '#93611b', '#bf8a35'].forEach((x, i) => foil.addColorStop(i / 5, x));
  d.textAlign = 'center';
  d.fillStyle = foil; d.font = '66px Nameplate'; d.fillText(PAPERS[0], W / 2, 66);
  d.fillStyle = INK; d.fillRect(24, 84, W - 48, 4); d.fillRect(24, 91, W - 48, 1);
  const lines = (text, font) => { d.font = font; const all = ['']; for (const w of text.split(' ')) { const t = all.at(-1) ? `${all.at(-1)} ${w}` : w; if (all.at(-1) && d.measureText(t).width > W - 72) all.push(w); else all[all.length - 1] = t; } return all; };
  const [before, words, after] = pieces(s.x, s.text), small = '500 33px Print', first = lines(before, small), last = after ? lines(after, small) : [], room = 318 - 37 * (first.length + last.length);
  let size = 92, big;
  do { size -= 2; big = lines(words, `800 ${size}px Print`); } while (size > 26 && (big.length * size > room || big.some(l => d.measureText(l).width > W - 60)));
  let y = 98 + (318 - 37 * (first.length + last.length) - big.length * size) / 2;
  const put = (all, font, step) => { d.font = font; for (const l of all) { y += step; d.fillText(l, W / 2, y - step * 0.2); } };
  put(first, small, 37); put(big, `800 ${size}px Print`, size); put(last, small, 37);
  d.fillRect(24, 416, W - 48, 1); d.font = '800 24px Print'; d.fillText(`By ${s.name}`, W / 2, 440, W - 60);
  return c;
}
/** One or two moments worth bringing up again later tonight: the front page, and the biggest clean sweep if it's another line. */
function remembered(front) {
  const short = (...all) => all.find(t => t.length <= 140) ?? all.at(-1).slice(0, 140);
  if (front?.votes > 1) vn.highlight(short(`${front.name} wrote the headline of the night: “${told(front)}”`, `${front.name} wrote the headline of the night with “${front.text}”`),
    { players: [front.by], emoji: front.x.photo, image: clipping(front), big: front.share === 1 && front.votes > 4 });
  const sweep = sold.filter(s => s.share === 1 && s.votes > 3 && s !== front).sort((a, b) => b.votes - a.votes)[0];
  if (sweep) vn.highlight(short(`All ${sweep.votes} voters picked ${sweep.name}’s headline: “${told(sweep)}”`, `All ${sweep.votes} voters picked ${sweep.name}: “${told(sweep)}”`, `All ${sweep.votes} voters picked ${sweep.name}’s ending to a headline: “${sweep.text}”`),
    { players: [sweep.by], emoji: sweep.x.photo, image: clipping(sweep) });
}

function finish(front) {
  if (G.ended) return;
  G.ended = true;
  remembered(front);
  // Everyone's row goes in, since the evening's points add up from them; someone who left keeps what they earned.
  const ranked = [...roster.values()].filter(c => !c.gone || total(c)).sort((a, b) => total(b) - total(a) || a.seq - b.seq), best = ranked.length ? total(ranked[0]) : 0;
  const scores = ranked.map(c => ({ id: c.id, name: c.name, score: total(c), color: c.color, points: best ? Math.round((100 * total(c)) / best) : 0 }));
  if (!best) { vn.end({ message: 'Nobody got a vote.', scores }); return; }
  const full = front ? `“${told(front)}”` : '';
  vn.end({
    winner: ranked.filter(c => total(c) === best).map(c => c.name).join(' & ').slice(0, 40),
    message: full && full.length <= 120 ? full : `${fmt(best)} points`,
    scores,
  });
}

let next = 0;               // how far into the plan the game is
async function play() {
  let silent = 0;
  while (silent < 2) {
    const n = active().length, round = n && planRound(n, vn.timeLeft() - END_S, G.round === 0);
    if (!round) break;
    await writing(round);
    for (const pg of G.pages) if (G.texts.get(pg.id).size) remember(pg.x);
    const span = Math.min(12, G.pages.length * 2);
    G.pages.forEach((pg, i) => { pg.back = Math.max(1, Math.round((G.round === 1 ? 30 : 15) - (i + 1) * span / G.pages.length)); });
    let shown = 0;
    for (G.turn = 0; G.turn < G.pages.length && silent < 2; G.turn++) {
      const pg = G.pages[G.turn], texts = new Map(G.texts.get(pg.id));
      for (const id of pg.writers) if (G.late.has(id) && !texts.has(id) && clean(G.drafts.get(pg.id).get(id))) texts.set(id, G.drafts.get(pg.id).get(id));
      pg.versions = makePage(pg.x, pg.writers, texts, dice(G.round * 100 + 1 + G.turn));
      if (!pg.versions) continue;           // nobody finished this one
      shown++;
      // Share what's left of the clock over the stories still to come, so nobody's line goes unseen.
      const need = G.pages.slice(G.turn).reduce((t, x) => t + pageSeconds(Math.max(2, x.writers.length)), 0);
      await putUp(pg, Math.max(0.45, Math.min(1, (vn.timeLeft() - END_S) / need)));
      silent = G.votes.size ? 0 : silent + 1;     // nobody voting twice in a row: the room has wandered off
    }
    if (!shown) silent++;
  }
  await finale();
}

// ---- the engine's events ----------------------------------------------------------------------------------------------
let started = false;
vn.onStart(() => {
  if (started) return;
  started = true;
  play().catch(e => { if (e !== ABORT) throw e; });
});
vn.onEnd(() => { alive = false; sfx.stop(); });

// A late joiner votes at once. They write now if there's time to, or for a story still to come, or in the next round.
vn.onJoin(p => {
  const c = roster.get(p.id);
  if (c) Object.assign(c, { name: p.name, color: p.color, gone: false });
  else roster.set(p.id, { id: p.id, name: p.name, color: p.color, seq: seq++, gone: false, votes: 0, soldOut: 0, front: 0, nVotes: 0, nSoldOut: 0, nFront: 0 });
  if (G.mode === 'lobby') { drawGems(p.id); pop(0.6); } else squeezeIn(p.id);
  sfx.join();
  if (G.mode === 'write') drawNames();
  if (G.mode === 'vote') drawVoted();
  send(p.id);
});
vn.onLeave(p => {
  const c = roster.get(p.id);
  if (!c) return;
  if (G.mode === 'lobby') { roster.delete(p.id); drawGems(); } else c.gone = true;
  if (G.mode === 'write') drawNames();
  if (G.mode === 'vote') drawVoted();
});

function pick(id, pageId, k, text) {
  if (G.mode !== 'vote' || G.page.id !== pageId || !roster.has(id)) return;
  const { versions, final } = G.page, i = versions[k]?.text === text ? k : versions.findIndex(v => v.text === text);
  if (!canPick(versions, id, i, final)) return;
  if (!G.votes.has(id)) { sfx.voted(); pop(0.5); }
  G.votes.set(id, i);
  drawVoted();
  send(id);
}

vn.onInput((p, input) => {
  if (input.type === 'custom') {
    const d = input.data ?? {};
    if (d.t === 'draft') { if (G.pages.some(pg => pg.id === d.p && pg.writers.includes(p.id))) G.drafts.get(d.p)?.set(p.id, String(d.v ?? '').slice(0, 80)); }
    else if (d.t === 'file') file(p.id, d.p, d.v);
    else if (d.t === 'pick') pick(p.id, d.p, d.k, d.v);
    else if (d.t === 'toss') { if (TOSS.includes(d.e)) toss(d.e, p.name); }
    else if (d.t === 'hello') send(p.id);   // the phone (re)loaded: its stored state's countdown is out of date
    else if (d.t === 'plan' && G.mode === 'lobby' && Array.isArray(d.ids) && d.ids.length === headlines.length && d.ids.every(id => byId.has(id))) plan = d.ids.map(id => byId.get(id));
    return;
  }
  // A keyboard (the page opened on its own) or one of the dev server's bots: Z files a house line, 1–6 vote.
  if (input.type !== 'pad') return;
  for (const b of vn.presses(p.id)) {
    const job = b === 'a' && jobs(p.id).find(j => j.mine === null);
    if (job) file(p.id, job.p, job.ideas[0]);
    else if (G.mode === 'vote' && /^\d$/.test(b)) pick(p.id, G.page.id, +b, G.page.versions[+b]?.text);
  }
});
vn.onReact((emoji, name) => toss(emoji, name));

attract();
vn.ready();
