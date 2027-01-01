// Liars' Ball, the big screen. phone.js is the other half; game.js has the rules, facts.json the facts.
// A round: everybody writes a lie for a sentence (big rooms write for several sentences at once), then for each
// sentence everybody picks the ending they believe, and the cards are turned over. Rounds go on until the clock runs short.
// It looks like a casino after midnight: gold leaf on black, lasers while people pick, and warm light on the truth.
import vn from '/sdk/vibenight.js';
import { parseFacts, clean, tooClose, shuffled, factsFor, voteTime, deal, makeBallot, scoreBallot, canPick, unmaskOrder, told, partyPoints, FOUND } from './game.js';
import { gala } from '/library/nye-gala/gala.js';
import { crew, DEFS } from './crew.js';
import { loadPhotos, makePrint } from '/library/nye-last-10-years/quiz/photos.js';
import * as sfx from './sound.js';

const TITLE = 'Liars’ Ball';
const WRITE_S = 40, VOTE_S = 20, VOTE_MIN_S = 11;
const REVEAL_S = 18;              // the longest a reveal takes
const TURN_MS = 170;              // half of turning a card over
const WINNER_S = 5.5, BOARD_S = 9.5;
const END_S = WINNER_S + BOARD_S + 2;
const ABORT = Symbol('abort');

document.body.insertAdjacentHTML('afterbegin', `${DEFS}
<div id="app">
  <section id="lobby"><div class="abs display title gilt">${TITLE}</div><div class="abs example"></div>
    <div class="abs how"><p>Write a lie, then find the truth.</p><p class="pay">1,000 points for the truth, 500 for each person you fool</p></div><div class="abs crowd"></div></section>
  <section id="write" class="off"><div class="abs display ask">Finish the sentence with a lie</div><div class="abs note"></div><div class="abs facts"></div></section>
  <section id="ballot" class="off"><div class="abs display words"><div></div></div><div class="abs note"></div><div class="abs cards"></div></section>
  <section id="winner" class="off"><div class="abs label">The best liar at the ball</div><div class="abs stars"></div><div class="abs display name"><span class="gilt"></span></div><div class="abs pts"></div></section>
  <section id="board" class="off"><div class="abs display title">The points</div><div class="abs key"><span class="truth"><i></i>Found the truth</span><span class="fooled"><i></i>Fooled people</span></div><div class="abs cols"></div></section>
  <div class="abs off" id="clock"><b></b><i></i></div>
</div>`);

const $ = s => document.querySelector(s);
function h(tag, cls = '', text = '') {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  if (text !== '') e.textContent = text;
  return e;
}
const sleep = ms => new Promise(r => setTimeout(r, ms));
const px = () => Math.min(innerWidth, innerHeight * 16 / 9) / 100;   // 1u in CSS px
const u = n => `calc(var(--u) * ${+n.toFixed(3)})`;
const fmt = n => Math.round(n).toLocaleString('en-US');
const plural = (n, word, many = `${word}s`) => `${fmt(n)} ${n === 1 ? word : many}`;
const times = n => ['never', 'once', 'twice'][n] ?? `${n} times`;
// Each decision has its own dice, so two screens showing this game deal and shuffle alike even if a message reached one of them late.
const dice = n => vn.rng(vn.seed + n * 7919);

/** A player's name, with a gem in their color. */
function who(c, cls = '') {
  const t = h('span', `who ${cls}`);
  t.style.setProperty('--c', c.color);
  t.append(h('span', '', c.name));
  return t;
}
/** A player in black tie (crew.js). */
function person(c) {
  const el = h('div', 'person');
  el.style.setProperty('--c', c.color);
  el.innerHTML = crew(c.color);
  return el;
}
/** The sentence, with its hole empty, or filled with the truth. */
function sentence(el, fact, truth = null) {
  el.replaceChildren(`${fact.before} `, h('span', truth === null ? 'hole' : 'truth', truth ?? ''), fact.after);
}
/** The largest font size (in u), from max down to min, at which el fits inside box. */
function fit(el, box, max, min) {
  for (let size = max; ; size -= 0.1) {
    el.style.fontSize = u(size);
    if (size <= min || (el.scrollHeight <= box.clientHeight + 1 && el.scrollWidth <= box.clientWidth + 1)) return size;
  }
}

const [g, facts] = await Promise.all([
  gala({ scene: 'ballroom' }),
  fetch('./facts.json').then(r => r.json()).then(parseFacts),
  // The text is measured to fit, so its fonts come first. Without the internet the game goes on in the next best ones.
  ...['650 20px "Bodoni Moda"', '500 20px Jost'].map(f => document.fonts.load(f).catch(e => console.warn(`font ${f}: ${e.message}`))),
]);
const byId = new Map(facts.map(f => [f.id, f]));
const photos = await loadPhotos(byId);

// ---- the light -------------------------------------------------------------------------------
// There's no mirror ball to see: it's a speck above the picture, and its light falls down the gold leaf wall.
const LAMP = { x: 62, y: -7, r: 0.06, light: 1.1, cord: -20 };
g.ball.set(LAMP);
const LIGHT = {
  lobby: { spots: 0.35, rays: 0.7, lasers: 0, dim: 0.1 },
  write: { spots: 0.25, rays: 0.4, lasers: 0, dim: 0.65 },
  ballot: { spots: 0.15, rays: 0.2, lasers: 0.42, vault: 1, dim: 0.55 },
  dark: { spots: 0, rays: 0, lasers: 0, dim: 0.9 },
  truth: { spots: 0.4, rays: 0.5, lasers: 0, dim: 0.6 },
  board: { spots: 0.3, rays: 0.5, lasers: 0, dim: 0.65 },
};
const light = (name, seconds) => g.to(LIGHT[name], seconds);
light('lobby', 0.01);

// This browser remembers which facts it has used, so a second game tonight has new ones while there are any. The first
// screen's list goes out to the phones, and they pass it to any other screen showing this game (see 'plan' below).
const MEMORY = 'liars-ball.used';
const used = (() => { try { return JSON.parse(localStorage.getItem(MEMORY)) ?? {}; } catch { return {}; } })();
const remember = f => { used[f.id] = Date.now(); try { localStorage.setItem(MEMORY, JSON.stringify(used)); } catch { /* storage is off: repeats are possible */ } };
let plan = shuffled(facts, dice(0)).sort((a, b) => (used[a.id] ?? 0) - (used[b.id] ?? 0));

// ---- players ------------------------------------------------------------------------------
const roster = new Map();   // id → { id, name, color, seq, gone, found, fooled, nFound, nFooled }
let seq = 0;
const total = c => c.found + c.fooled;
const active = () => [...roster.values()].filter(c => !c.gone);
const ranking = () => active().sort((a, b) => total(b) - total(a) || a.seq - b.seq);
const rankOf = c => 1 + active().filter(o => total(o) > total(c)).length;
const nameOf = id => roster.get(id)?.name ?? 'someone';

// ---- the game's state, and what each phone shows of it ----------------------------------------
const G = { mode: 'lobby', round: 0, facts: [], turn: 0, writes: new Map(), drafts: new Map(), job: new Map(), refused: new Map(), lines: [], picks: new Map(), results: new Map(), lie: null, doubt: null, win: 1, endsAt: 0, ended: false };
let alive = true;
async function wait(ms) { await sleep(ms); if (!alive) throw ABORT; }

// The whole picture each time, so a phone that reloads is right at once.
function snapshot(id) {
  const c = roster.get(id), s = { s: G.mode, title: TITLE, of: active().length };
  if (G.mode === 'lobby') s.plan = plan.map(f => f.id);
  if (c) Object.assign(s, { total: total(c), rank: rankOf(c) });
  const left = () => ({ ends: Math.max(0, Math.round(G.endsAt - performance.now())), win: G.win });
  if (G.mode === 'write') {
    const k = G.job.get(id);
    if (k === undefined) return s;
    const f = G.facts[k], first = [...G.job].filter(([, j]) => j === k).findIndex(([p]) => p === id);
    Object.assign(s, left(), { fact: { id: f.id, before: f.before, after: f.after }, mine: G.writes.get(id) ?? null, draft: G.drafts.get(id) ?? '', refused: G.refused.get(id) ?? null });
    s.ideas = f.fakes.map((_, i) => f.fakes[(i + first) % f.fakes.length]);   // everyone starts on a different one
  }
  if (G.mode === 'ballot' || G.mode === 'reveal') {
    const f = G.facts[G.turn];
    Object.assign(s, { fact: { id: f.id, before: f.before, after: f.after }, lines: G.lines.map(l => l.text), own: G.lines.findIndex(l => l.by.includes(id)), pick: G.picks.get(id) ?? null });
    if (G.mode === 'ballot') Object.assign(s, left());
  }
  if (G.mode === 'result') {
    const f = G.facts[G.turn], r = G.results.get(id), line = r && r.pick !== null ? G.lines[r.pick] : null;
    s.fact = { id: f.id, before: f.before, after: f.after, truth: f.truth, detail: f.detail, source: f.source };
    s.res = { found: r?.found ?? 0, fooled: r?.fooled ?? 0, victims: (r?.victims ?? []).map(nameOf), shared: (G.lines.find(l => l.by.includes(id))?.by ?? []).filter(p => p !== id).map(nameOf), fell: line && !line.truth ? { text: line.text, by: line.by.map(nameOf) } : null, voted: !!line };
  }
  if (G.mode === 'board' && c) s.sum = { found: c.found, nFound: c.nFound, fooled: c.fooled, nFooled: c.nFooled };
  return s;
}
// The server drops whatever a screen sends beyond 200 messages a second, and 32 people joining at once can pass that.
// So states wait in line, 150 a second at most, and each is drawn up when its turn comes.
const outbox = new Set();
const send = id => { if (roster.has(id)) outbox.add(id); };
const sendAll = () => { for (const c of active()) send(c.id); };
setInterval(() => { for (const id of [...outbox].slice(0, 6)) { outbox.delete(id); if (roster.has(id)) vn.phoneState(id, snapshot(id)); } }, 40);

// ---- the clock: a beam of light that runs out -----------------------------------------------------------
const clock = { el: $('#clock'), b: $('#clock b'), last: 0 };
function startClock(seconds) {
  G.win = seconds * 1000;
  G.endsAt = performance.now() + G.win;
  clock.last = 0;
  clock.el.classList.remove('off', 'late');
}
function strike() {
  clock.el.classList.add('off');
  sfx.strike();
}
vn.loop(() => {
  if (G.mode !== 'write' && G.mode !== 'ballot') return;
  const left = Math.max(0, (G.endsAt - performance.now()) / 1000), sec = Math.ceil(left);
  clock.el.style.setProperty('--left', Math.min(1, left * 1000 / G.win).toFixed(4));
  if (sec === clock.last) return;
  clock.last = sec;
  clock.b.textContent = String(sec);
  clock.el.classList.toggle('late', sec <= 5);
  if (sec > 0 && sec <= 5) sfx.tick(sec <= 3);
  if (sec === 5 && G.mode === 'ballot') g.to({ lasers: 0.8 }, 1.5);
});

// ---- screens ------------------------------------------------------------------------------------------
function show(id) {
  for (const s of document.querySelectorAll('#app > section')) s.classList.toggle('off', s.id !== id);
  $('#app').dataset.on = id;
}
/** Everyone who's here, at the lower right: in one row, or two when they'd be too small. Whoever is nearer the middle stands in front. */
const crowd = new Map();
function drawCrowd() {
  const all = active(), rows = all.length > 11 ? 2 : 1, per = Math.ceil(all.length / rows), tall = rows > 1 ? 12.5 : 17, step = Math.min(tall * 0.66, (54 - tall * 0.8) / Math.max(1, per - 1));
  for (const [id, el] of crowd) if (!all.some(c => c.id === id)) { el.remove(); crowd.delete(id); }
  all.forEach((c, i) => {
    let el = crowd.get(c.id);
    if (!el) { el = person(c); el.classList.add('arrives'); crowd.set(c.id, el); $('#lobby .crowd').append(el); }
    const front = i < per, n = front ? per : all.length - per, at = (front ? i : i - per) - (n - 1) / 2;
    Object.assign(el.style, { height: u(tall), left: u(28 + at * step), bottom: u(front ? 0 : 6), zIndex: (front ? 100 : 50) - Math.round(Math.abs(at)) });
  });
}

// While people join (the engine's box lists them): how a hole gets filled. Made up, so no real fact is given away.
const EXAMPLE = ['a pumpkin', 'a slightly taller host', 'three raccoons in a coat', 'your landlord', 'a very small horse', 'last year’s host'];
async function attract() {
  drawCrowd();
  const el = $('#lobby .example'), hole = h('span', 'hole');
  el.append('At midnight, our host turns into ', hole);
  for (let i = 0; G.mode === 'lobby' && alive; i++) {
    hole.textContent = '';
    await sleep(1100);
    for (const ch of EXAMPLE[i % EXAMPLE.length]) { hole.textContent += ch; await sleep(45); }
    await sleep(1700);
  }
}

/** Waits until done() has been true for a moment, or the clock runs out. People think without touching their phones: that isn't an idle room. */
async function untilDone(done) {
  let at = 0, busyAt = 0;
  for (;;) {
    await wait(50);
    const now = performance.now();
    if (now - busyAt > 5000) { busyAt = now; vn.busy(); }
    if (done()) { at ||= now; if (now - at > 700) return; } else at = 0;
    if (now >= G.endsAt) return;
  }
}

// ---- writing --------------------------------------------------------------------------------------------
const writers = new Map();       // id → their name on the writing screen
function drawWriters() {
  let added = false;
  const cells = [...document.querySelectorAll('#write .writers')];
  for (const [id, k] of G.job) {
    const c = roster.get(id);
    let el = writers.get(id);
    if (c.gone) { el?.remove(); writers.delete(id); continue; }
    if (!el) {
      if (G.facts.length > 2) el = who(c);
      else { el = h('div', 'writer'); el.append(person(c), who(c)); }
      writers.set(id, el);
      added = true;
    }
    if (el.parentNode !== cells[k]) cells[k]?.append(el);
    el.classList.toggle('told', G.writes.has(id));   // the light comes up on them
  }
  if (added) {
    $('#write .facts').style.setProperty('--n', Math.max(...cells.map(x => x.children.length)));
    fitFacts();
  }
  const busy = [...G.job.keys()].filter(id => !roster.get(id).gone);
  $('#write .note').textContent = `${busy.filter(id => G.writes.has(id)).length} of ${plural(busy.length, 'lie')} told`;
}

/** The sentences are as big as fits with everybody's name under them, or with only their gems if the names are too many. */
function fitFacts() {
  const box = $('#write .facts');
  for (const gems of [false, true]) {
    box.classList.toggle('gems', gems);
    for (let f = [0, 5.6, 3.9][G.facts.length] ?? 3; f >= 1.9; f -= 0.1) {
      box.style.setProperty('--f', f.toFixed(2));
      if (box.scrollHeight <= box.clientHeight + 1) return;
    }
  }
}

async function writing() {
  const many = G.facts.length > 1, box = $('#write .facts');
  G.writes = new Map(); G.drafts = new Map(); G.refused = new Map();
  G.job = deal(active().map(c => c.id).sort(), G.facts.length, dice(G.round));
  box.classList.toggle('many', many);
  box.classList.toggle('big', G.facts.length < 3);
  writers.clear();
  box.replaceChildren(...G.facts.map(f => {
    const el = h('div', 'fact'), words = h('div', 'display words'), text = h('div');
    sentence(text, f);
    words.append(text);
    el.append(words, h('div', 'writers'));
    return el;
  }));
  show('write');
  light('write', 1.5);
  startClock(WRITE_S);
  G.mode = 'write';
  drawWriters();
  sendAll();
  sfx.groove(true);
  await untilDone(() => { const due = [...G.job.keys()].filter(id => !roster.get(id).gone); return due.length > 0 && due.every(id => G.writes.has(id)); });
  if (performance.now() >= G.endsAt) await wait(350);   // the last letters are still on their way
  // Out of time: what's typed but not sent still counts.
  for (const [id, text] of G.drafts) if (G.job.has(id)) write(id, G.facts[G.job.get(id)].id, text, true);
  G.mode = 'judging';
  sfx.groove(false);
  strike();
  drawWriters();
  sendAll();
  await wait(1100);
}

function write(id, factId, raw, quiet = false) {
  const k = G.facts.findIndex(f => f.id === factId), f = G.facts[k], text = clean(raw);
  if (G.mode !== 'write' || !f || !text || !roster.has(id) || G.writes.has(id)) return;
  G.job.set(id, k);   // the phone's word for which sentence it has: the first screen's, should two screens differ
  if (tooClose(f, text)) { if (!quiet) { G.refused.set(id, text); send(id); } return; }
  G.writes.set(id, text);
  G.refused.delete(id);
  if (quiet) return;
  sfx.sent();
  drawWriters();
  send(id);
}

// ---- choosing ---------------------------------------------------------------------------------------------
function drawNote() {
  const voters = active().length;
  $('#ballot .note').replaceChildren(h('span', '', 'One of these is true.'), h('span', '', voters ? `${[...G.picks.keys()].filter(id => !roster.get(id).gone).length} of ${plural(voters, 'person', 'people')} have picked` : ''));
}

async function choosing(f, k, seconds) {
  const written = [...G.job].filter(([id, j]) => j === k && G.writes.has(id)).map(([id]) => ({ id, text: G.writes.get(id) })).sort((a, b) => (a.id < b.id ? -1 : 1));
  G.lines = makeBallot(f, written, dice(G.round * 100 + k));
  G.picks = new Map();
  G.results = new Map();
  const n = G.lines.length, rows = Math.ceil(n / 2), cards = $('#ballot .cards');
  G.tall = Math.min(10.4, (32.5 - (rows - 1) * 0.9) / rows);
  cards.style.setProperty('--h', G.tall.toFixed(3));
  cards.classList.toggle('low', G.tall < 9);
  cards.replaceChildren(...G.lines.map(l => {
    const el = h('div', 'play');
    el.append(h('div', 'display text', l.text), h('div', 'line by'), h('div', 'line fell'));
    return el;
  }));
  $('#ballot').classList.remove('told', 'holding');
  const words = $('#ballot .words');
  sentence(words.firstChild, f);
  show('ballot');
  fit(words.firstChild, words, 4.6, 2.4);
  light('ballot', 1.2);
  const played = [...cards.children];
  for (const el of played) fitText(el);
  played.forEach((el, i) => el.animate([{ transform: `translate(${i % 2 ? -50 : 50}%, ${-40 * px()}px) rotate(${i % 2 ? 9 : -9}deg)`, opacity: 0 }, { transform: 'none' }], { duration: 460, delay: i * 90, easing: 'cubic-bezier(.15,.8,.25,1)', fill: 'backwards' }));
  sfx.deal(n);
  startClock(seconds);
  G.mode = 'ballot';
  drawNote();
  sendAll();
  await untilDone(() => { const all = active(); return all.length > 0 && all.every(c => G.picks.has(c.id)); });
  G.mode = 'reveal';
  strike();
  sendAll();
  await wait(900);
}

// ---- the cards are turned over ------------------------------------------------------------------------------------
/** The ending, as large as fits above so many lines of names. */
function fitText(el, lines = 0) {
  const t = el.querySelector('.text'), room = (G.tall - 1.5 - lines * (G.tall < 9 ? 2 : 2.5)) * px(), before = t.getBoundingClientRect().top;
  for (let size = Math.min(3.6, G.tall * 0.36); ; size -= 0.1) {
    t.style.fontSize = u(size);
    if (size <= 1.5 || (t.scrollHeight <= room + 1 && t.scrollWidth <= t.clientWidth + 1)) break;
  }
  if (lines) t.animate([{ transform: `translateY(${before - t.getBoundingClientRect().top}px)` }, { transform: 'none' }], { duration: 260, easing: 'ease-out' });
}

/** Turns a card over. change() is what's different about its other side. */
async function turn(el, change) {
  const far = `perspective(${130 * px()}px)`;
  sfx.turn();
  const away = el.animate([{ transform: `${far} rotateY(0)` }, { transform: `${far} rotateY(90deg)` }], { duration: TURN_MS, easing: 'ease-in', fill: 'forwards' });
  await wait(TURN_MS);
  change();
  el.animate([{ transform: `${far} rotateY(-90deg)` }, { transform: `${far} rotateY(0)` }], { duration: 380, easing: 'cubic-bezier(.2, .9, .3, 1)' });
  away.cancel();
}

const pointsEach = (n, people) => h('span', 'pts', `+${fmt(n)}${people > 1 ? ' each' : ''}`);

/** Whose lie it is, and what it earned them. */
function drawAuthor(el, line, each) {
  const by = el.querySelector('.by'), n = line.by.length;
  const put = m => by.replaceChildren(...(n ? [h('span', 'lead', 'A lie by'), ...line.by.slice(0, m).map(id => who(roster.get(id))), ...(n > m ? [h('span', '', `+${n - m} more`)] : [])] : [h('span', '', 'Our own lie')]), ...(each ? [pointsEach(each, n)] : []));
  const wide = () => by.scrollWidth > by.clientWidth + 1;
  by.style.fontSize = '';
  put(2);
  if (n > 1 && wide()) put(1);
  for (let size = parseFloat(getComputedStyle(by).fontSize) / px(); size > 1.5 && wide();) by.style.fontSize = u(size = Math.max(1.5, size - 0.1));
}

/** The people who picked this line: as many as fit, and "+N more". True if there's room for everybody. */
function drawFell(el, ids, label, ...tail) {
  const box = el.querySelector('.fell'), people = ids.map(id => roster.get(id)).filter(Boolean), n = people.length;
  const fits = (...rest) => { box.replaceChildren(h('span', 'lead', label), ...rest, ...tail); return box.scrollWidth <= box.clientWidth + 1; };
  let shown;
  for (const size of ['', u(1.55)]) {      // a little smaller, if that shows more of them
    box.style.fontSize = size;
    shown = n;
    while (shown && !fits(...people.slice(0, shown).map(c => who(c)), ...(shown < n ? [h('span', '', `+${n - shown} more`)] : []))) shown--;
    if (shown === n) break;
  }
  if (!shown) fits(h('span', '', plural(n, 'person', 'people')));
  return shown === n;
}

async function reveal(f) {
  const print = makePrint(photos, f.id);   // loads while the lies come out
  const cards = [...document.querySelectorAll('#ballot .play')], order = unmaskOrder(G.lines, G.picks);
  const pickers = k => [...G.picks].filter(([, v]) => v === k).map(([id]) => id);
  G.results = scoreBallot(G.lines, G.picks);
  vn.busy();
  const note = $('#ballot .note');
  const say = (text, max = 2.3) => { note.replaceChildren(h('span', '', text)); fit(note.firstChild, note, max, 1.6); };
  $('#ballot').classList.add('holding');

  if (order.unpicked.length) {
    say(order.picked.length || order.votes[order.truth] ? `Nobody fell for ${order.unpicked.length > 1 ? 'these' : 'this one'}` : 'Nobody picked anything');
    await Promise.all(order.unpicked.map(k => turn(cards[k], () => { cards[k].classList.add('fake'); drawAuthor(cards[k], G.lines[k], 0); fitText(cards[k], 1); })));
    await wait(1300 - TURN_MS);
  }
  const quick = order.picked.length > 3;
  for (const k of order.picked) {
    const line = G.lines[k], el = cards[k], ids = pickers(k);
    el.classList.add('up');
    say(`${plural(ids.length, 'person', 'people')} believed this one`);
    drawFell(el, ids, 'Picked by');
    fitText(el, 1);
    sfx.hush();
    await wait(quick ? 800 : 1100);
    await turn(el, () => {
      el.classList.add('fake');
      el.querySelector('.fell .lead').textContent = 'Fooled';
      drawAuthor(el, line, line.by.length ? G.results.get(line.by[0]).fooled : 0);
      fitText(el, 2);
    });
    sfx.fooled(ids.length);
    for (const id of line.by) vn.vibrate(id, 60);
    await wait((quick ? 750 : 1150) - TURN_MS);
    el.classList.remove('up');
    vn.busy();
  }
  // One card is left. The lasers go out, and then a warm light comes up on the truth.
  const el = cards[order.truth], ids = pickers(order.truth), at = g.at(el);
  el.classList.add('up', 'last');
  say('This one is true');
  light('dark', 0.3);
  sfx.dark();
  await wait(1000 - TURN_MS);
  await turn(el, () => {
    el.classList.remove('up');
    el.classList.add('true');
    let lines = 1;
    if (!ids.length) el.querySelector('.fell').replaceChildren(h('span', '', 'Nobody found it!'));
    else if (!drawFell(el, ids, 'Found by', pointsEach(FOUND, ids.length))) {
      drawFell(el, ids, 'Found by');       // the points move down a line to make room for names
      el.append(h('div', 'line'));
      el.lastChild.append(pointsEach(FOUND, ids.length));
      lines = 2;
    }
    fitText(el, lines);
  });
  sfx.truth();
  light('truth', 1.2);
  g.flash(0.45);
  for (const side of [-0.36, 0.36]) g.glow({ x: at.x + side * at.w, y: at.y }, 2.6, 'pale', 12, 2.2);
  for (let side = -0.48; side < 0.5; side += 0.08) g.glitter({ x: at.x + side * at.w, y: at.y - at.h * 0.5 }, { count: ids.length ? 16 : 6, spread: 6, up: 7, life: 1.3, size: 0.18 });
  $('#ballot').classList.add('told');
  $('#ballot').classList.remove('holding');
  const words = $('#ballot .words');
  sentence(words.firstChild, f, f.truth);
  fit(words.firstChild, words, 4.4, 2.4);
  say(f.detail);
  vn.source([`${f.before} ${f.truth}${f.after}`, f.detail], f.source);
  for (const [id, r] of G.results) {
    const c = roster.get(id);
    if (!c) continue;
    c.found += r.found; c.fooled += r.fooled;
    if (r.found) c.nFound++;
    c.nFooled += r.victims.length;
  }
  for (const id of ids) vn.vibrate(id, 40);
  // For the show between games: the lie that fooled the most people, and a truth that nobody believed.
  for (const k of order.picked) {
    const line = G.lines[k], n = order.votes[k];
    if (line.by.length && line.by.length < 3 && n >= 2 && n > (G.lie?.n ?? 0)) G.lie = { n, of: G.picks.size, by: line.by, fact: f, text: line.text };
  }
  if (!ids.length && G.picks.size >= 4 && G.picks.size > (G.doubt?.n ?? 0)) G.doubt = { n: G.picks.size, fact: f };
  remember(f);
  G.mode = 'result';
  sendAll();
  if (!print?.ready) { await wait(5600); return; }
  await wait(2700);               // long enough to see who lied
  // The photo covers the other cards, never the truth: the other column, or the rows above a card in the middle.
  const middle = order.truth === cards.length - 1 && cards.length % 2;
  print.el.classList.add(middle ? 'above' : order.truth % 2 ? 'left' : 'right');
  if (middle) print.el.style.height = u(cards.length / 2 * (G.tall + 0.9) - G.tall / 2 - 1.8);
  $('#ballot').append(print.el);
  g.flash(0.8);
  sfx.snap();
  await wait(4000);
  print.el.classList.add('leaving');
  setTimeout(() => print.el.remove(), 400);
}

// ---- the end --------------------------------------------------------------------------------------------------------
async function finale() {
  G.mode = 'winner';
  sendAll();
  vn.busy();
  const ranked = ranking().filter(c => total(c) > 0);
  if (ranked.length) {
    const tied = ranked.filter(c => total(c) === total(ranked[0]));
    const name = $('#winner .name'), words = name.firstChild;
    $('#winner .label').textContent = tied.length > 1 ? 'The best liars at the ball' : 'The best liar at the ball';
    words.textContent = tied.map(c => c.name).join(' & ');
    show('winner');
    fit(words, name, 8.5, 3);
    const n = Math.min(tied.length, 12), stars = tied.slice(0, n).map(person);
    $('#winner .stars').style.setProperty('--tall', u(Math.min(34, 110 / n)));
    $('#winner .stars').replaceChildren(...stars);
    // Somebody is standing in the dark behind the lasers…
    g.ball.to({ light: 0 }, 0.3);
    g.to({ ...LIGHT.ballot, lasers: 0.75, spots: 0, rays: 0, dim: 0.35 }, 0.4);
    sfx.roll(1.3);
    await wait(1300);
    // …and then the lasers go out and their jewel lights the room.
    const gem = g.at(stars[n >> 1].querySelector('.gem'));
    g.ball.set({ x: gem.x, y: gem.y, cord: gem.y });
    g.ball.to({ light: 1.5 }, 0.5);
    g.to({ lasers: 0, spots: 0.9, rays: 1.7, dim: 0 }, 0.2);
    g.glow({ x: gem.x, y: gem.y }, 1.6, 'pale', 17, 5);
    g.flash(1);
    for (let x = 6; x < 100; x += 8) g.glitter({ x, y: -4 - 5 * ((x / 8) % 2) }, { count: 60, spread: 9, up: -4, life: 3.6, front: false });   // behind them
    $('#winner').classList.add('lit');
    $('#winner .pts').textContent = `${fmt(total(ranked[0]))} points`;
    sfx.winner();
    await wait(WINNER_S * 1000 - 1300);
    g.ball.to({ light: 0 }, 0.4).then(() => { g.ball.set({ ...LAMP, light: 0 }); g.ball.to({ light: LAMP.light }, 1); });
  }
  if (active().length) {
    G.mode = 'board';
    light('board', 0.8);
    sendAll();
    vn.busy();
    const from = performance.now();
    await drawBoard();
    await wait(Math.max(2500, BOARD_S * 1000 - (performance.now() - from)));
  }
  finish(ranked);
}

/** Everybody's haul: a gold bar for each truth they found, then casino chips for the people they fooled. */
async function drawBoard() {
  const list = ranking(), two = list.length > 9, rows = two ? Math.ceil(list.length / 2) : list.length, best = Math.max(1, ...list.map(total));
  const rh = Math.min(two ? 5 : 7.5, 40 / rows), cols = $('#board .cols'), long = two ? 19 : 56;
  cols.classList.toggle('two', two);
  cols.style.setProperty('--rh', rh.toFixed(3));
  cols.style.setProperty('--f', Math.min(two ? 1.9 : 2.8, rh * (two ? 0.66 : 0.5)).toFixed(3));
  cols.style.setProperty('--bar', u((long * FOUND) / best));
  const lanes = list.map(c => {
    const el = h('div', 'liar'), haul = h('div', 'haul'), sum = h('b', '', '0'), truth = h('i', 'truth'), fooled = h('i', 'fooled');
    haul.append(truth, fooled, sum);
    el.append(who(c), haul);
    return { c, el, truth, fooled, sum };
  });
  const col = part => { const d = h('div'); d.append(...part.map(l => l.el)); return d; };
  cols.replaceChildren(...(two ? [col(lanes.slice(0, rows)), col(lanes.slice(rows))] : [col(lanes)]));
  show('board');
  for (const { el } of lanes) { const n = el.querySelector('.who span'); for (let k = 1; k > 0.75 && n.scrollWidth > n.clientWidth + 1; k -= 0.05) n.style.fontSize = `${k}em`; }
  sfx.board();
  await wait(700);
  for (const part of ['found', 'fooled']) {
    if (!list.some(c => c[part])) continue;
    const what = part === 'found' ? 'truth' : 'fooled';
    $(`#board .key .${what}`).classList.add('on');
    for (const l of lanes) if (l.c[part]) l[what].style.width = u((long * l.c[part]) / best);
    for (let i = 1; i <= 12; i++) {
      await wait(85);
      for (const l of lanes) if (l.c[part]) l.sum.textContent = fmt(i === 12 ? (part === 'found' ? l.c.found : total(l.c)) : Math.round(((part === 'found' ? 0 : l.c.found) + (l.c[part] * i) / 12) / 50) * 50);
    }
    await wait(300);
  }
  for (const l of lanes) if (total(l.c) === best) { l.el.classList.add('first'); g.glitter(g.at(l.sum), { count: 60, spread: 6, up: 8, life: 1.6, size: 0.2, front: false }); }
}

function finish(ranked) {
  if (G.ended) return;
  G.ended = true;
  if (G.lie) {
    const { n, of, by, fact, text } = G.lie, start = `${by.map(id => roster.get(id).name).join(' and ')} fooled ${plural(n, 'person', 'people')} with this: “`;
    vn.highlight(`${start}${told(fact, text, 139 - start.length)}”`, { players: by, emoji: '🎭', big: n >= 5 && n > of / 2 });
  }
  if (G.doubt) {
    const start = `Not one of ${G.doubt.n} people believed this, but it's true: “`;
    vn.highlight(`${start}${told(G.doubt.fact, G.doubt.fact.truth, 139 - start.length)}”`, { emoji: '🤯' });
  }
  if (!ranked.length) { vn.end({ message: 'Nobody scored this time.' }); return; }
  const tied = ranked.filter(c => total(c) === total(ranked[0])), w = ranked[0];
  vn.end({
    winner: tied.map(c => c.name).join(' & ').slice(0, 40),
    message: tied.length > 1 ? `Tied on ${fmt(total(w))} points` : `Found the truth ${times(w.nFound)}, fooled ${plural(w.nFooled, 'person', 'people')}`,
    scores: ranking().map(c => ({ id: c.id, name: c.name, score: total(c), color: c.color, points: partyPoints(total(c), total(w)) })),
  });
}

async function play() {
  let next = 0, silent = 0;
  for (;;) {
    const n = Math.min(factsFor(active().length), plan.length - next);
    if (n < 1 || (next > 0 && vn.timeLeft() < WRITE_S + n * (VOTE_MIN_S + REVEAL_S) + END_S)) break;
    G.round++;
    G.facts = plan.slice(next, next + n);
    next += n;
    await writing();
    silent = G.writes.size ? 0 : silent + 1;
    if (silent > 1) break;
    for (let k = 0; k < n; k++) {
      const seconds = voteTime(vn.timeLeft() - END_S, n - k, { reveal: REVEAL_S, shortest: VOTE_MIN_S - 4, longest: VOTE_S });
      if (!seconds) break;   // skip votes have eaten the clock
      G.turn = k;
      await choosing(G.facts[k], k, seconds);
      silent = G.picks.size ? 0 : silent + 1;
      if (silent > 1) break;                // the room has wandered off
      await reveal(G.facts[k]);
    }
    if (silent > 1) break;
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

// A late joiner writes if there's time to, picks if there's a ballot up, and otherwise is in for the next one.
// With a full room the engine's box grows up the left side, so the title makes way for it.
vn.onOverlays(r => { if (G.mode === 'lobby') $('#lobby').classList.toggle('full', !!r?.info && r.info.y < innerHeight / 2 - 5 * px()); });
vn.onJoin(p => {
  const c = roster.get(p.id);
  if (c) Object.assign(c, { name: p.name, color: p.color, gone: false });
  else roster.set(p.id, { id: p.id, name: p.name, color: p.color, seq: seq++, gone: false, found: 0, fooled: 0, nFound: 0, nFooled: 0 });
  if (G.mode === 'write' && !G.job.has(p.id) && G.endsAt - performance.now() > 8000) {
    const load = G.facts.map((_, k) => [...G.job.values()].filter(j => j === k).length);
    G.job.set(p.id, load.indexOf(Math.min(...load)));
  }
  sfx.join();
  if (G.mode === 'lobby') drawCrowd();
  if (G.mode === 'write') drawWriters();
  if (G.mode === 'ballot') drawNote();
  send(p.id);
});
vn.onLeave(p => {
  const c = roster.get(p.id);
  if (!c) return;
  if (G.mode === 'lobby') { roster.delete(p.id); drawCrowd(); } else c.gone = true;
  if (G.mode === 'write') drawWriters();
  if (G.mode === 'ballot') drawNote();
});

function pick(id, factId, text) {
  const k = G.lines.findIndex(l => l.text === text);
  if (G.mode !== 'ballot' || G.facts[G.turn].id !== factId || !canPick(G.lines, id, k) || !roster.has(id)) return;
  if (!G.picks.has(id)) sfx.sent();
  G.picks.set(id, k);
  drawNote();
  send(id);
}

vn.onInput((p, input) => {
  if (input.type === 'custom') {
    const d = input.data ?? {};
    if (d.t === 'draft') { if (G.mode === 'write' && G.job.has(p.id) && G.facts[G.job.get(p.id)].id === d.f) { G.drafts.set(p.id, String(d.v ?? '').slice(0, 60)); G.refused.delete(p.id); } }
    else if (d.t === 'write') write(p.id, d.f, d.v);
    else if (d.t === 'pick') pick(p.id, d.f, d.v);
    else if (d.t === 'hello') send(p.id);   // the phone (re)loaded: its stored state's countdown is out of date
    else if (d.t === 'plan' && G.mode === 'lobby' && Array.isArray(d.ids) && d.ids.length === facts.length && d.ids.every(id => byId.has(id))) plan = d.ids.map(id => byId.get(id));
    return;
  }
  // A keyboard (the page opened on its own) or one of the dev server's bots: Z tells one of the fact's own lies, 1–6 pick a line.
  if (input.type !== 'pad') return;
  for (const b of vn.presses(p.id)) {
    if (G.mode === 'write' && b === 'a' && G.job.has(p.id)) { const s = snapshot(p.id); write(p.id, s.fact.id, s.ideas[0]); }
    if (G.mode === 'ballot' && /^\d$/.test(b)) pick(p.id, G.facts[G.turn].id, G.lines[+b]?.text);
  }
});

attract();
vn.ready();
