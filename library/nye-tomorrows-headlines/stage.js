// Tomorrow's Headlines, the big screen. phone.js is the other half; game.js has the rules, headlines.json the headlines.
// A round: everybody finishes a headline, two to four people the same one. Then each story goes up on the newsstand with
// its rival versions side by side, everyone else votes, and the votes pile up under the posters as copies sold.
// Rounds go on until the clock runs short. The best sellers then run for the front page of the year.
import vn from '/sdk/vibenight.js';
import { parseHeadlines, clean, same, poster, shuffled, planRound, deal, makePage, canVote, canPick, count, finalists, pageSeconds, voteSeconds, countSeconds, writeSeconds, VOTE } from './game.js';
import { INK, PAPERS, TOSS, photo } from './look.js';
import * as sfx from './sound.js';

const TITLE = 'Tomorrow’s Headlines';
const FRONT_S = 7.5, BOARD_S = 9.5, FINAL_S = 21;
const END_S = FRONT_S + BOARD_S + 2;       // always kept back for the front page and the points
const ABORT = Symbol('abort');

document.body.insertAdjacentHTML('afterbegin', `
<div id="street"><div class="fascia"></div><div class="awning"></div><div class="pavement"></div></div>
<div id="app">
  <div class="abs" id="sign"><div class="left"></div><div class="mid"></div><div class="right"></div></div>
  <section id="lobby"><div class="abs title">Tomorrow’s<br>Headlines</div>
    <div class="abs story"><div></div></div><div class="abs stand"></div></section>
  <section id="write" class="off"><div class="abs big">Deadline</div><div class="abs secs"></div>
    <div class="abs rules">${VOTE} points for every vote. Win every vote on the stand and you’re sold out: double points.</div><div class="abs rack"></div></section>
  <section id="page" class="off"><div class="abs pic"></div><div class="abs story"><div></div></div><div class="abs stand"></div></section>
  <section id="front" class="off"></section>
  <section id="board" class="off"><div class="abs title">Circulation figures</div><div class="abs cols"></div></section>
  <div class="abs" id="thrown"></div>
</div>`);

const $ = s => document.querySelector(s);
function h(tag, cls = '', text = '') {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  if (text !== '') e.textContent = text;
  return e;
}
const sleep = ms => new Promise(r => setTimeout(r, ms));
const u = n => `calc(var(--u) * ${+n.toFixed(3)})`;
const fmt = n => Math.round(n).toLocaleString('en-US');
const plural = (n, word) => `${fmt(n)} ${word}${n === 1 ? '' : 's'}`;
const rand = vn.rng();            // for looks only
// Each decision has its own dice, so two screens showing this game deal and shuffle alike even if a message reached one of them late.
const dice = n => vn.rng(vn.seed + n * 7919);
/** The largest font size (in u), from max down to min, at which el fits inside box. */
function fit(el, box, max, min) {
  for (let size = max; ; size -= 0.1) {
    el.style.fontSize = u(size);
    if (size <= min || (el.scrollHeight <= box.clientHeight + 1 && el.scrollWidth <= box.clientWidth + 1)) return size;
  }
}
/** December 2027 goes by as the game does; the front page of the year is the 31st. */
const DAY = 86400000, NYE = Date.UTC(2027, 11, 31);
const date = back => new Date(NYE - back * DAY).toLocaleDateString('en-US', { month: 'long', day: 'numeric', year: 'numeric', timeZone: 'UTC' });

const [headlines] = await Promise.all([
  fetch('./headlines.json').then(r => r.json()).then(parseHeadlines),
  document.fonts.load('900 20px Bill'), document.fonts.load('italic 900 20px Masthead'),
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
const nameOf = id => (id === null ? 'the night editor' : roster.get(id)?.name ?? 'someone');

// ---- the game's state, and what each phone shows of it ----------------------------------------
// pages: this round's stories, [{ id, x: headline, back: days before the 31st, writers, final }]. page: the one on the stand, with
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
    if (G.mode === 'vote' && canVote(pg.versions, id, pg.final)) s.lines = pg.versions.map(v => ({ text: v.text, paper: v.paper, own: v.by === id, ...(pg.final ? { before: v.x.before, after: v.x.after } : {}) }));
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

// ---- the sign, the clock, confetti ----------------------------------------------------------------
const sign = (left, right) => { $('#sign .left').textContent = left; $('#sign .right').textContent = right; };
function status(text, secs = null) {
  const el = $('#sign .mid');
  el.replaceChildren(text, ...(secs === null ? [] : [h('b', '', String(secs))]));
  el.classList.toggle('late', secs !== null && secs <= 5);
}
let lastSec = -1;
function startClock(seconds) {
  G.win = seconds * 1000;
  G.endsAt = performance.now() + G.win;
  lastSec = -1;
}

const top = vn.canvas({ background: 'transparent' });
Object.assign(top.canvas.style, { zIndex: 5, pointerEvents: 'none' });
const PAPER = ['#fff06a', '#ff9fc6', '#ffffff', '#ffab3d', '#14131f'];
const confetti = [];                // torn strips of newsprint
function burst(x, y, n, power = 1) {
  for (let i = 0; i < n; i++) {
    const a = rand() * Math.PI * 2, v = (6 + rand() * 26) * power;
    confetti.push({ x, y, vx: Math.cos(a) * v, vy: Math.sin(a) * v - 14 * power, rot: rand() * 6, vr: (rand() - 0.5) * 12, w: 0.5 + rand() * 0.5, h: 1.2 + rand() * 1.4, c: PAPER[(rand() * PAPER.length) | 0], life: 1.8 + rand() * 1.5 });
  }
}
vn.loop(dt => {
  const { ctx, width: W, height: H } = top;
  ctx.clearRect(0, 0, W, H);
  if (G.mode === 'write' || G.mode === 'vote') {
    const sec = Math.ceil(Math.max(0, (G.endsAt - performance.now()) / 1000));
    if (sec !== lastSec) {
      lastSec = sec;
      if (G.mode === 'write') { $('#write .secs').textContent = String(sec); $('#write').classList.toggle('late', sec <= 5); } else drawVoted();
      if (sec > 0 && sec <= 5) sfx.tick(sec <= 3);
    }
  }
  if (!confetti.length) return;
  const s = Math.min(W, H * 16 / 9) / 100;
  ctx.save();
  ctx.translate((W - 100 * s) / 2, (H - 56.25 * s) / 2);
  ctx.scale(s, s);
  for (let i = confetti.length - 1; i >= 0; i--) {
    const p = confetti[i];
    p.life -= dt;
    if (p.life <= 0 || p.y > 62) { confetti.splice(i, 1); continue; }
    p.vy = Math.min(p.vy + 26 * dt, 13);
    p.vx *= 1 - dt * 1.3;
    p.x += p.vx * dt; p.y += p.vy * dt; p.rot += p.vr * dt;
    ctx.save();
    ctx.translate(p.x, p.y);
    ctx.rotate(p.rot);
    ctx.scale(1, Math.cos(p.rot * 1.7));
    ctx.globalAlpha = Math.min(1, p.life);
    ctx.fillStyle = p.c;
    ctx.fillRect(-p.w / 2, -p.h / 2, p.w, p.h);
    ctx.restore();
  }
  ctx.restore();
});

// ---- pieces of the newsstand --------------------------------------------------------------------------
function show(id) { for (const s of document.querySelectorAll('#app > section')) s.classList.toggle('off', s.id !== id); }

/** The headline, with its hole empty or filled. */
function drawStory(el, x, max, min, fill = null) {
  const words = el.firstElementChild;
  words.replaceChildren(x.before, fill === null ? h('span', 'hole') : h('mark', '', fill), x.after);
  fit(words, el, max, min);
}
/** A poster: a paper's name over its version of the story. */
function bill(paper, text, lead = null) {
  const el = h('div', 'bill'), copy = h('div', 'copy');
  el.style.setProperty('--bg', PAPERS[paper].bg);
  if (lead) copy.append(h('div', 'lead', lead));
  copy.append(h('div', 'words', poster(text)));
  const by = h('div', 'by', 'By ');
  by.append(h('span', 'blot'));
  const foot = h('div', 'foot');
  foot.append(by, h('div', 'tally'));
  el.append(h('div', 'mast', PAPERS[paper].name), copy, foot);
  return el;
}
function fitBill(el, max) {
  const copy = el.querySelector('.copy'), words = el.querySelector('.words');
  // fit() needs to see the words overflow the space that's left under the lead
  for (let size = max; size > 1.8; size -= 0.1) {
    words.style.fontSize = u(size);
    if (copy.scrollHeight <= copy.clientHeight + 1 && words.scrollWidth <= words.clientWidth + 1) return;
  }
  words.style.overflowWrap = 'anywhere';      // one endless word: break it after all
}

/** Something thrown at the stand lands on the edge of a poster, so the words stay readable. */
let inAir = 0;
function toss(emoji, name) {
  if (!alive || inAir > 14 || G.mode === 'board') return;
  let x = 6 + rand() * 88, y = 47 + rand() * 4;
  const bills = [...document.querySelectorAll('#page:not(.off) .slot:not(.waiting) .bill')];
  if (bills.length && G.mode !== 'front') {
    const r = bills[(rand() * bills.length) | 0].getBoundingClientRect(), a = $('#app').getBoundingClientRect(), s = a.width / 100, side = rand();
    x = ((side < 0.4 ? r.left : side < 0.8 ? r.right : r.left + rand() * r.width) - a.left) / s;
    y = ((side < 0.8 ? r.top + (0.25 + rand() * 0.7) * r.height : r.bottom) - a.top) / s;
  }
  const el = h('div');
  el.style.left = u(Math.min(97, Math.max(3, x)));
  el.style.top = u(y);
  el.style.setProperty('--r', `${((rand() - 0.5) * 40).toFixed(0)}deg`);
  el.append(h('span', '', emoji), h('small', '', name ?? ''));
  $('#thrown').append(el);
  inAir++;
  setTimeout(() => { el.remove(); inAir--; }, 2800);
  sfx.toss();
}

// ---- screens ------------------------------------------------------------------------------------------
// While people join: one headline after another, finished by the house.
async function attract() {
  sign('Late edition', date(0));
  status('');
  const samples = shuffled(headlines.filter(x => x.house.every(a => a.length < 34) && x.before.length > 24), dice(1)).slice(0, 12);
  for (let i = 0; G.mode === 'lobby' && alive; i++) {
    const x = samples[i % samples.length], stand = $('#lobby .stand');
    drawStory($('#lobby .story'), x, 4.4, 2.6);
    const bills = [0, 1].map(k => bill((i * 2 + k) % PAPERS.length, x.house[k]));
    stand.replaceChildren(...bills);
    bills.forEach(b => { fitBill(b, 8); b.style.visibility = 'hidden'; });
    for (const [k, b] of bills.entries()) {
      await sleep(i ? 900 : 200);
      if (G.mode !== 'lobby') return;
      b.style.visibility = '';
      b.animate([{ transform: `translateY(-130%) rotate(${k ? 3 : -3}deg)` }, { transform: 'none', offset: 0.75 }, { transform: 'translateY(-1.5%)', offset: 0.86 }, { transform: 'none' }], { duration: 360, easing: 'cubic-bezier(.3,0,.6,1)' });
    }
    await sleep(4200);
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
/** Everybody's paper on the rack: blank until their line is in. */
function drawRack() {
  const people = active().filter(c => G.pages.some(pg => pg.writers.includes(c.id))), box = $('#write .rack'), n = people.length;
  const cols = n <= 4 ? 2 : n <= 9 ? 3 : n <= 16 ? 4 : n <= 25 ? 5 : 6, rows = Math.ceil(n / cols), row = Math.min(13, (40.4 - 1.3 * (rows - 1)) / rows);
  box.style.setProperty('--cols', cols);
  box.style.setProperty('--row', u(row));
  const f = Math.min(3.2, (row - 1.8) / 2.65, (0.17 * (58.2 - 1.3 * (cols - 1))) / cols);
  box.style.setProperty('--f', u(f));
  const waiting = new Set(writersLeft());
  people.forEach((c, i) => {
    let el = box.querySelector(`[data-id="${CSS.escape(c.id)}"]`);
    if (!el) {
      el = h('div', 'mini');
      el.dataset.id = c.id;
      el.style.setProperty('--bg', PAPERS[i % PAPERS.length].bg);
      el.append(h('div', 'n', c.name), h('i'), h('i'));
      box.append(el);
    }
    el.classList.toggle('filed', !waiting.has(c.id));
  });
  for (const el of [...box.children]) if (!people.some(c => c.id === el.dataset.id)) el.remove();
  // a long name gets smaller print before it gets cut
  for (const name of box.querySelectorAll('.n')) for (let k = 1; k > 0.6; k -= 0.08) { name.style.fontSize = u(f * k); if (name.scrollWidth <= name.clientWidth) break; }
  status(`${n - waiting.size} of ${plural(n, 'writer')} in`);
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
  sign(G.round === 1 ? 'First edition' : 'Next edition', 'December 2027');
  $('#write .rack').replaceChildren();
  show('write');
  drawRack();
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
  if (G.mode === 'write') drawRack();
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

// ---- a story on the stand --------------------------------------------------------------------------------------------
const voters = () => active().filter(c => canVote(G.page.versions, c.id, G.page.final));
function drawVoted() {
  const all = voters(), n = all.filter(c => G.votes.has(c.id)).length;
  status(all.length === 1 ? `${all[0].name} decides` : `Vote on your phone: ${n} of ${all.length}`, lastSec);
}

const sold = [];        // every line that has had its vote: { by, text, x, votes, share, back }
async function onTheStand(pg, k) {
  const { versions } = pg, n = versions.length, box = $('#page');
  versions.forEach((v, i) => { v.paper = i; });
  Object.assign(G, { mode: 'show', page: pg, votes: new Map(), result: null });
  vn.busy();
  box.className = pg.final ? 'final' : '';
  sign(pg.final ? 'The final' : pg.x.section, date(pg.back));
  status('');
  const stand = box.querySelector('.stand');
  // The posters leave room underneath for the most copies this room could buy.
  const buyers = Math.max(1, active().filter(c => canVote(versions, c.id, pg.final)).length), pile = Math.min(7, 1.95 * buyers);
  stand.classList.toggle('four', n > 3);
  stand.style.setProperty('--w', u([0, 46, 46, 30.4, 22.4][n]));
  stand.style.setProperty('--tall', (31.4 + (pg.final ? 4.2 : 0) - pile).toFixed(2));
  const slots = versions.map((v, i) => {
    const s = h('div', 'slot waiting');
    s.style.setProperty('--tilt', `${[-4, 3, -3, 4][i]}deg`);
    s.append(bill(v.paper, v.text, pg.final ? `${v.x.before.trim()} …${v.x.after.length > 2 ? v.x.after : ''}` : null), h('div', 'pile'));
    return s;
  });
  stand.replaceChildren(...slots);
  show('page');
  if (pg.final) { const w = box.querySelector('.story > div'); w.textContent = 'Which one makes the front page of the year?'; fit(w, w.parentElement, 6, 3); }
  else { drawStory(box.querySelector('.story'), pg.x, 5.2, 3); box.querySelector('.pic').replaceChildren(photo(pg.x.photo, 200, 34)); }
  for (const s of slots) fitBill(s.firstChild, n > 3 ? 7 : n > 2 ? 8.4 : 10);
  sfx.open();
  sendAll();
  await wait((pg.final ? 1200 : 1800) * k);
  for (const [i, s] of slots.entries()) {
    s.classList.remove('waiting');
    s.classList.add('land');
    setTimeout(() => sfx.slam(i), 240);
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
  await wait(500);

  // the count: every vote is a copy sold, and lifts its poster
  const result = count(versions, G.votes), order = shuffled([...G.votes], dice(G.round * 100 + 50 + G.turn));
  const most = Math.max(1, ...result.map(r => r.voters.length)), thick = Math.min(1.95, 7 / most);
  const each = Math.min(420, 2600 / Math.max(1, order.length)) * k, high = versions.map(() => 0);
  for (const [id, i] of order) {
    const c = roster.get(id), paper = h('span', '', thick > 1.1 ? c.name : '');
    paper.style.setProperty('--c', c.color);
    paper.style.setProperty('--h', u(thick));
    paper.style.setProperty('--in', (0.3 + rand() * 0.7).toFixed(2));
    slots[i].querySelector('.pile').append(paper);
    high[i]++;
    slots[i].querySelector('.tally').textContent = plural(high[i], 'vote');
    sfx.sold(high[i]);
    await wait(each);
  }
  await wait(450 * k);

  // who wrote what, and who won
  G.result = result;
  versions.forEach((v, i) => {
    const r = result[i], c = roster.get(v.by), foot = slots[i].querySelector('.foot'), by = foot.querySelector('.by'), extra = pg.final ? 0 : r.bonus;
    by.textContent = `${v.borrowed ? 'Borrowed by' : 'By'} ${nameOf(v.by)}`;
    for (let size = 2.3; size > 1.4 && by.scrollWidth > by.clientWidth; size -= 0.1) by.style.fontSize = u(size);
    foot.querySelector('.tally').textContent = `${plural(r.voters.length, 'vote')}${v.by !== null && r.points ? `, ${fmt(r.points + extra)} points` : ''}`;
    if (r.best) slots[i].classList.add('best');
    if (!c) return;
    if (pg.final) { c.front += r.points; c.nFront += r.voters.length; } else {
      c.votes += r.points; c.nVotes += r.voters.length; c.soldOut += extra; c.nSoldOut += r.sweep ? 1 : 0;
    }
    if (r.best) buzz(v.by, r.sweep ? 120 : 50);
  });
  if (!pg.final) versions.forEach((v, i) => { if (v.by !== null && !v.borrowed) sold.push({ by: v.by, name: nameOf(v.by), text: v.text, x: pg.x, votes: result[i].voters.length, share: result[i].voters.length / Math.max(1, order.length), back: pg.back }); });
  if (order.length) box.classList.add('told'); else status('Nobody bought a paper');
  const swept = pg.final ? -1 : result.findIndex(r => r.sweep), s = slots[swept];
  const middle = el => { const r = el.getBoundingClientRect(), a = $('#app').getBoundingClientRect(), z = a.width / 100; return [(r.left + r.width / 2 - a.left) / z, (r.top + r.height / 2 - a.top) / z]; };
  if (s) {
    slots.forEach((o, i) => { if (o !== s) { o.style.setProperty('--side', i < swept ? -1 : 1); o.classList.add('fallen'); } });
    sfx.flop();
    await wait(420 * k);
    const stamp = h('div', 'stamp', 'Sold out!');
    stamp.style.fontSize = u(n > 3 ? 4.3 : 5.4);
    s.firstChild.after(stamp);
    stamp.style.top = `calc(${s.firstChild.offsetTop}px + var(--u) * 1.5)`;     // on the masthead, so the line stays readable
    sfx.soldOut();
    burst(...middle(s), 90, 1.4);
  } else if (order.length) { sfx.best(); slots.forEach((o, i) => { if (result[i].best) burst(...middle(o), 24); }); }
  const won = result.map((r, i) => i).filter(i => result[i].best);
  if (won.length === 1 && !pg.final) drawStory(box.querySelector('.story'), pg.x, 5.2, 2.6, versions[won[0]].text);
  G.mode = 'result';
  sendAll();
  await wait((pg.final ? 2600 : countSeconds(n) * 1000 - 3600) * k);
}

// ---- the end --------------------------------------------------------------------------------------------------------
/** The best line of the night, on the front page it deserves, with the runners-up under it. */
async function frontPage(w, also) {
  Object.assign(G, { mode: 'front', page: null, front: { by: w.by, name: w.name, text: w.text, before: w.x.before, after: w.x.after } });
  const box = $('#front'), sheet = h('div', 'sheet spin'), mast = h('div', 'mast'), main = h('div', 'main'), head = h('div', 'head'), words = h('div'), side = h('div'), pic = h('div', 'pic');
  mast.append(h('span', '', PAPERS[0].name), h('span', '', date(0)));
  words.append(w.x.before, h('mark', '', w.text), w.x.after);
  head.append(words);
  pic.append(photo(w.x.photo, 440, 46));
  side.append(pic, h('div', 'by', `By ${w.name}`));
  main.append(head, side);
  sheet.append(mast, main);
  if (also.length) {
    const more = h('div', 'also');
    more.style.setProperty('--n', also.length);
    for (const a of also) { const d = h('div', '', told(a)); d.append(h('small', '', `By ${a.name}`)); more.append(d); }
    sheet.append(more);
  }
  box.replaceChildren(sheet);
  sign('', ''); status('');
  show('front');
  sheet.classList.remove('spin');          // measured flat, then spun in
  fit(words, head, 9, 3.4);
  sheet.classList.add('spin');
  sfx.spin(1);
  vn.busy();
  await wait(1100);
  sfx.fanfare();
  burst(50, 26, 130, 1.8);
  sendAll();                               // the phones find out when the room does
  buzz(w.by, 200);
  await wait((FRONT_S - 1.1) * 1000);
}

/** Everybody's points, and which part came from what. */
function drawBoard() {
  const list = ranking(), two = list.length > 12, rows = two ? Math.ceil(list.length / 2) : list.length;
  const rh = Math.min(two ? 3.4 : 7, 34 / rows), size = Math.min(two ? 1.8 : 3.3, rh * 0.62), cols = $('#board .cols');
  cols.classList.toggle('two', two);
  cols.style.setProperty('--rh', rh.toFixed(3));
  cols.style.setProperty('--f', size.toFixed(3));
  const table = part => {
    const t = h('table'), top = h('tr');
    top.append(h('th', 'rank'), h('th', 'who'), h('th', '', 'Votes'), h('th', '', 'Sold out'), h('th', '', 'Front page'), h('th', '', 'Total'));
    top.children[1].style.width = two ? '30%' : '40%';
    t.append(top);
    for (const c of part) {
      const tr = h('tr', rankOf(c) === 1 && total(c) ? 'first' : ''), who = h('td', 'who'), chip = h('span', 'chip');
      chip.style.setProperty('--c', c.color);
      who.append(chip, c.name);
      const cell = (n, cls = '') => h('td', `${cls} ${n ? '' : 'zero'}`, fmt(n));
      tr.append(h('td', 'rank', String(rankOf(c))), who, cell(c.votes), cell(c.soldOut), cell(c.front), cell(total(c), 'total'));
      t.append(tr);
    }
    return t;
  };
  cols.replaceChildren(...(two ? [table(list.slice(0, rows)), table(list.slice(rows))] : [table(list)]));
}

async function finale() {
  const runners = finalists(sold);
  let winner = runners[0] ?? null;
  // With time in hand, the room picks the front page. (Two people can't: each could only vote for the other.)
  if (runners.length > 1 && active().length > 2 && vn.timeLeft() - END_S >= FINAL_S) {
    const versions = runners.map(r => ({ by: r.by, text: r.text, x: r.x, borrowed: false }));
    const pg = { id: 'final', final: true, back: 0, writers: [], versions };
    G.turn = 99;
    await onTheStand(pg, 1);
    const n = G.result.map(r => r.voters.length);
    winner = runners[n.indexOf(Math.max(...n))];    // a tie goes to the bigger seller of the night
  }
  if (winner) await frontPage(winner, [...sold].filter(s => s.votes && s.x !== winner.x).sort((a, b) => b.share - a.share || b.votes - a.votes).filter((s, i, all) => all.findIndex(o => o.x === s.x) === i).slice(0, 3));
  if (active().length) {
    G.mode = 'board';
    confetti.length = 0;
    drawBoard();
    sign('The final count', date(0));
    status('');
    show('board');
    sfx.board();
    sendAll();
    vn.busy();
    await wait(BOARD_S * 1000);
  }
  finish(winner);
}

const told = s => `${s.x.before}${s.text}${s.x.after}`;
/** A small print of a front page, for the show between games to look back on. */
function clipping(s) {
  const c = document.createElement('canvas'), g = c.getContext('2d'), W = (c.width = 800), H = (c.height = 450), room = 490;
  g.fillStyle = '#ffffff'; g.fillRect(0, 0, W, H);
  g.fillStyle = PAPERS[0].bg; g.fillRect(0, 0, W, 78);
  g.fillStyle = INK; g.fillRect(0, 78, W, 5);
  g.font = 'italic 900 50px Masthead'; g.fillText(PAPERS[0].name, 24, 56);
  g.drawImage(photo(s.x.photo, 230, 40), 546, 106, 230, 230);
  g.lineWidth = 5; g.strokeStyle = INK; g.strokeRect(546, 106, 230, 230);
  g.font = '800 25px Bill'; g.fillText(`By ${s.name}`, 546, 374, 230);
  // the headline, word by word, with the writer's part marked
  const from = s.x.before.length, to = from + s.text.length, words = [...told(s).matchAll(/\S+/g)].map(m => ({ t: m[0], marked: m.index + m[0].length > from && m.index < to }));
  for (let size = 66; ; size -= 2) {
    g.font = `900 ${size}px Bill`;
    const space = g.measureText(' ').width, lines = [[]];
    let x = 0;
    for (const w of words) { const n = g.measureText(w.t).width; if (x && x + n > room) { lines.push([]); x = 0; } lines.at(-1).push({ ...w, x, n }); x += n + space; }
    if (size > 24 && (lines.length * size > 320 || lines.some(l => l.at(-1).x + l.at(-1).n > room))) continue;
    lines.forEach((l, i) => { const y = 106 + size * (i + 0.82); l.forEach((w, k) => { if (w.marked) { g.fillStyle = PAPERS[0].bg; g.fillRect(22 + w.x, y - size * 0.78, w.n + 6 + (l[k + 1]?.marked ? space : 0), size * 0.96); } }); g.fillStyle = INK; for (const w of l) g.fillText(w.t, 24 + w.x, y); });
    return c;
  }
}
/** One or two moments worth bringing up again later tonight: the front page, and the biggest clean sweep if it's another line. */
function remembered(front) {
  const short = (...all) => all.find(t => t.length <= 140) ?? all.at(-1).slice(0, 140);
  if (front?.votes > 1) vn.highlight(short(`The room put ${front.name}’s headline on the front page of the year: “${told(front)}”`, `${front.name} made the front page of the year: “${told(front)}”`, `${front.name} made the front page of the year with “${front.text}”`),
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
  if (!best) { vn.end({ message: 'Nobody sold a single paper.', scores }); return; }
  const full = front ? `Front page: ${told(front)}` : '';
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
      await onTheStand(pg, Math.max(0.45, Math.min(1, (vn.timeLeft() - END_S) / need)));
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
  if (G.mode !== 'lobby') squeezeIn(p.id);
  sfx.join();
  if (G.mode === 'write') drawRack();
  if (G.mode === 'vote') drawVoted();
  send(p.id);
});
vn.onLeave(p => {
  const c = roster.get(p.id);
  if (!c) return;
  if (G.mode === 'lobby') roster.delete(p.id); else c.gone = true;
  if (G.mode === 'write') drawRack();
  if (G.mode === 'vote') drawVoted();
});

function pick(id, pageId, k, text) {
  if (G.mode !== 'vote' || G.page.id !== pageId || !roster.has(id)) return;
  const { versions, final } = G.page, i = versions[k]?.text === text ? k : versions.findIndex(v => v.text === text);
  if (!canPick(versions, id, i, final)) return;
  if (!G.votes.has(id)) sfx.voted();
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
