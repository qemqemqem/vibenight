// Liars' Ball, the big screen. phone.js is the other half; game.js has the rules, facts.json the facts.
// A round: everybody writes a lie for a sentence (big rooms write for several sentences at once), then for each
// sentence everybody picks the line they believe, and the masks come off. Rounds go on until the clock runs short.
import vn from '/sdk/vibenight.js';
import { parseFacts, clean, tooClose, shuffled, factsFor, deal, makeBallot, scoreBallot, canPick, unmaskOrder, told, partyPoints, FOUND } from './game.js';
import { head, mask } from './heads.js';
import { loadPhotos, makePrint } from '/library/nye-which-year/quiz/photos.js';
import * as sfx from './sound.js';

const TITLE = 'Liars’ Ball';
const WRITE_S = 40, VOTE_S = 20, VOTE_MIN_S = 11;
const REVEAL_S = 18;              // the longest a reveal takes
const WINNER_S = 5.5, BOARD_S = 9.5;
const END_S = WINNER_S + BOARD_S + 2;
const ABORT = Symbol('abort');

const CLOCK = `<svg viewBox="0 0 100 100"><circle class="dial" cx="50" cy="50" r="48"/>
  ${Array.from({ length: 11 }, (_, i) => `<path class="tick" d="M50 6V12" transform="rotate(${(i + 1) * 30} 50 50)"/>`).join('')}
  <path class="twelve" d="M50 3L56 11L50 19L44 11Z"/><path class="hand" d="M50 50V13"/><circle class="hub" cx="50" cy="50" r="25"/></svg><b></b>`;
document.body.insertAdjacentHTML('afterbegin', `
<div id="ground"></div>
<div id="app">
  <section id="lobby"><div class="abs swash title">${TITLE}</div><div class="abs big-mask">${mask()}</div>
    <div class="abs example"></div>
    <div class="abs how"><p>Finish a strange but true sentence with a lie of your own. Then find the one real answer among everybody’s lies.</p><p>1,000 points for the truth, 500 for each person you fool.</p></div></section>
  <section id="write" class="off"><div class="abs head-line"><div class="swash">Finish the sentence with a lie</div><div class="in"></div></div><div class="abs facts"></div></section>
  <section id="ballot" class="off"><div class="abs words"><div></div></div><div class="abs note"></div><div class="abs slips"></div></section>
  <section id="winner" class="off"><div class="abs label">The best liar at the ball</div><div class="abs swash name"></div><div class="abs big-mask">${mask()}</div><div class="abs pts"></div></section>
  <section id="board" class="off"><div class="abs swash title">Where the points came from</div><div class="abs cols"></div></section>
  <div class="abs off" id="clock">${CLOCK}</div>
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
const again = (el, cls) => { el.classList.remove(cls); void el.offsetWidth; el.classList.add(cls); };
const rand = vn.rng();            // for looks only
// Each decision has its own dice, so two screens showing this game deal and shuffle alike even if a message reached one of them late.
const dice = n => vn.rng(vn.seed + n * 7919);

function tag(c, cls = '') {
  const t = h('span', `tag ${cls}`);
  t.style.setProperty('--c', c.color);
  t.append(h('span', '', c.name));
  return t;
}
/** The sentence, with its hole empty, or filled with the truth. */
function sentence(el, fact, truth = null) {
  const hole = h('span', truth === null ? 'hole' : 'hole true', truth ?? '');
  if (truth === null) hole.innerHTML = mask();
  el.replaceChildren(`${fact.before} `, hole, fact.after);
}
/** The largest font size (in u), from max down to min, at which el fits inside box. */
function fit(el, box, max, min) {
  for (let size = max; ; size -= 0.1) {
    el.style.fontSize = u(size);
    if (size <= min || (el.scrollHeight <= box.clientHeight + 1 && el.scrollWidth <= box.clientWidth + 1)) return size;
  }
}

const [facts] = await Promise.all([
  fetch('./facts.json').then(r => r.json()).then(parseFacts),
  document.fonts.load('800 20px Swash'), document.fonts.load('700 20px Sansita'),
]);
const byId = new Map(facts.map(f => [f.id, f]));
const photos = await loadPhotos(byId);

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
    s.fact = { id: f.id, before: f.before, after: f.after, truth: f.truth, detail: f.detail };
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

// ---- the clock, confetti and the draw loop --------------------------------------------------------
const clock = { el: $('#clock'), hand: $('#clock .hand'), b: $('#clock b'), last: 0 };
function startClock(seconds) {
  G.win = seconds * 1000;
  G.endsAt = performance.now() + G.win;
  clock.last = 0;
  clock.el.classList.remove('off', 'late', 'strike');
}
function strike() {
  clock.b.textContent = '';
  clock.hand.setAttribute('transform', '');
  clock.el.classList.remove('late');
  again(clock.el, 'strike');
  sfx.strike();
}

const top = vn.canvas({ background: 'transparent' });
Object.assign(top.canvas.style, { zIndex: 5, pointerEvents: 'none' });
const PAPER = ['#ffc52e', '#fff3d9', '#2c0c12', '#33c1b1', '#ff8fb1', '#ffc52e'];
const confetti = [];                // harlequin diamonds
function burst(x, y, n, power = 1) {
  for (let i = 0; i < n; i++) {
    const a = rand() * Math.PI * 2, v = (6 + rand() * 26) * power;
    confetti.push({ x, y, vx: Math.cos(a) * v, vy: Math.sin(a) * v - 14 * power, rot: rand() * 6, vr: (rand() - 0.5) * 10, w: 0.5 + rand() * 0.5, h: 0.9 + rand() * 0.8, c: PAPER[(rand() * PAPER.length) | 0], life: 1.8 + rand() * 1.5 });
  }
}
vn.loop(dt => {
  const { ctx, width: W, height: H } = top;
  ctx.clearRect(0, 0, W, H);
  if (G.mode === 'write' || G.mode === 'ballot') {
    const left = Math.max(0, (G.endsAt - performance.now()) / 1000), sec = Math.ceil(left);
    clock.hand.setAttribute('transform', `rotate(${-left * 6} 50 50)`);   // like a real second hand, it reaches twelve
    if (sec !== clock.last) {
      clock.b.textContent = String(sec);
      clock.el.classList.toggle('late', sec <= 5);
      if (sec > 0 && sec <= 5) sfx.tick(sec <= 3);
    }
    clock.last = sec;
  }
  if (!confetti.length) return;
  const s = px();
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
    ctx.scale(p.w, p.h);
    ctx.globalAlpha = Math.min(1, p.life);
    ctx.fillStyle = p.c;
    ctx.beginPath(); ctx.moveTo(0, -1); ctx.lineTo(0.8, 0); ctx.lineTo(0, 1); ctx.lineTo(-0.8, 0); ctx.fill();
    ctx.restore();
  }
  ctx.restore();
});

// ---- screens ------------------------------------------------------------------------------------------
function show(id) { for (const s of document.querySelectorAll('#app > section')) s.classList.toggle('off', s.id !== id); }

// While people join (the engine's box lists them): how a hole gets filled. Made up, so no real fact is given away.
const EXAMPLE = ['a pumpkin', 'a slightly taller host', 'three raccoons in a coat', 'your landlord', 'a very small horse', 'last year’s host'];
async function attract() {
  const el = $('#lobby .example'), hole = h('span', 'hole');
  el.append('At midnight, our host turns into ', hole);
  for (let i = 0; G.mode === 'lobby' && alive; i++) {
    hole.innerHTML = mask();
    await sleep(1100);
    hole.textContent = '';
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
function drawWriters() {
  const cells = [...document.querySelectorAll('#write .writers')];
  cells.forEach((el, k) => el.replaceChildren(...[...G.job].filter(([id, j]) => j === k && !roster.get(id).gone).map(([id]) => tag(roster.get(id), G.writes.has(id) ? '' : 'waiting'))));
  const writers = [...G.job.keys()].filter(id => !roster.get(id).gone);
  $('#write .in').textContent = `${G.facts.length > 1 ? 'Your phone has one of these. ' : ''}${writers.filter(id => G.writes.has(id)).length} of ${plural(writers.length, 'lie')} told`;
}

async function writing() {
  const many = G.facts.length > 1, box = $('#write .facts');
  G.writes = new Map(); G.drafts = new Map(); G.refused = new Map();
  G.job = deal(active().map(c => c.id).sort(), G.facts.length, dice(G.round));
  box.classList.toggle('many', many);
  box.replaceChildren(...G.facts.map(f => {
    const el = h('div', 'fact'), words = h('div', 'words'), text = h('div');
    sentence(text, f);
    words.append(text);
    el.append(words, h('div', 'writers'));
    return el;
  }));
  show('write');
  startClock(WRITE_S);
  G.mode = 'write';
  drawWriters();
  for (let f = [0, 6.4, 4.4][G.facts.length] ?? 3.3; f >= 1.9; f -= 0.1) {   // as big as fits, names and all
    box.style.setProperty('--f', f.toFixed(2));
    if (box.scrollHeight <= box.clientHeight + 1) break;
  }
  sendAll();
  sfx.waltz(true);
  await untilDone(() => { const due = [...G.job.keys()].filter(id => !roster.get(id).gone); return due.length > 0 && due.every(id => G.writes.has(id)); });
  if (performance.now() >= G.endsAt) await wait(350);   // the last letters are still on their way
  // Out of time: what's typed but not sent still counts.
  for (const [id, text] of G.drafts) if (G.job.has(id)) write(id, G.facts[G.job.get(id)].id, text, true);
  G.mode = 'judging';
  sfx.waltz(false);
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
  const n = G.lines.length, hgt = Math.min(6.2, (32.8 - (n - 1) * 0.5) / n);
  const slips = $('#ballot .slips');
  slips.style.setProperty('--h', hgt.toFixed(3));
  slips.style.setProperty('--k', Math.max(1, Math.min(1.3, hgt / 4.4)).toFixed(3));
  slips.replaceChildren(...G.lines.map(l => {
    const el = h('div', 'slip');
    el.innerHTML = head(l.truth ? 'sun' : l.by.length ? 'grin' : 'shrug');
    el.append(h('div', 'text', l.text), h('div', 'fell'), h('div', 'by'));
    return el;
  }));
  $('#ballot').classList.remove('told', 'holding');
  const words = $('#ballot .words');
  sentence(words.firstChild, f);
  show('ballot');
  fit(words.firstChild, words, 4.6, 2.4);
  for (const t of slips.querySelectorAll('.text')) {
    let size = hgt * 0.68;
    for (; size > 1.6 && t.scrollWidth > 46 * px() + 1; size -= 0.1) t.style.fontSize = u(size);
  }
  [...slips.children].forEach((el, i) => el.animate([{ transform: 'translateX(-110%)' }, { transform: 'none' }], { duration: 380, delay: i * 90, easing: 'cubic-bezier(.2,.8,.3,1)', fill: 'backwards' }));
  sfx.lines(n);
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

// ---- the masks come off -----------------------------------------------------------------------------------------
function unmask(el, line) {
  const face = el.querySelector('.head'), cloth = face.querySelector('.mask').cloneNode(true);
  // The mask itself falls; the head underneath shows its owner's colour.
  const falling = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  falling.setAttribute('viewBox', '0 0 100 100');
  falling.append(cloth);
  const b = face.getBoundingClientRect(), a = $('#app').getBoundingClientRect();
  Object.assign(falling.style, { position: 'absolute', overflow: 'visible', zIndex: 4, left: `${b.left - a.left}px`, top: `${b.top - a.top}px`, width: `${b.width}px`, height: `${b.height}px` });
  $('#app').append(falling);
  falling.animate([{ transform: 'none' }, { transform: 'translate(-20%, -45%) rotate(-25deg)', offset: 0.3, easing: 'ease-in' }, { transform: 'translate(-60%, 260%) rotate(-150deg)', opacity: 0 }], { duration: 750, easing: 'ease-out', fill: 'forwards' }).finished.then(() => falling.remove());
  if (line.by.length) face.style.setProperty('--c', roster.get(line.by[0])?.color);
  face.classList.add('off');
}

/** Whose line it is, at the right-hand end. It takes its place at once but only shows when the mask is off. */
function drawAuthor(el, line, each) {
  const by = el.querySelector('.by'), n = line.by.length;
  const pts = each ? [h('span', 'pts', `+${fmt(each)}${n > 1 ? ' each' : ''}`)] : [];
  by.classList.add('masked');
  by.replaceChildren(...(n ? ['a lie by', ...line.by.slice(0, 2).map(id => tag(roster.get(id))), ...(n > 2 ? [`+${n - 2}`] : [])] : ['our own lie']), ...pts);
}
function showAuthor(el) {
  const by = el.querySelector('.by');
  by.classList.remove('masked');
  by.animate([{ transform: 'scale(1.4)', opacity: 0 }, { transform: 'none' }], { duration: 260 });
}

/** The people who picked this line, in the room between its words and its author: as many as fit, and "+N". If there isn't room for one name, the words get smaller. */
function drawFell(el, ids, label) {
  const box = el.querySelector('.fell'), words = el.querySelector('.text'), tags = ids.map(id => roster.get(id)).filter(Boolean).map(c => tag(c));
  if (!tags.length) return;
  const lead = h('span', 'lead', label), full = parseFloat(getComputedStyle(words).fontSize) / px(), n = tags.length;
  const fits = (...rest) => { box.replaceChildren(lead, ...rest); return box.scrollWidth <= box.clientWidth + 1; };
  for (const size of [1, 0.92, 0.84, 0.76, 0.68]) {
    words.style.fontSize = u(full * size);
    let shown = n;
    while (shown && !fits(...tags.slice(0, shown), ...(shown < n ? [h('span', '', `+${n - shown}`)] : []))) shown--;
    if (shown || fits(h('span', '', plural(n, 'person', 'people'))) || size === 0.68 && fits(h('span', '', String(n)))) break;
  }
  [...box.children].slice(1).forEach((t, i, all) => t.animate([{ transform: 'scale(0)' }, { transform: 'scale(1.15)' }, { transform: 'none' }], { duration: 260, delay: i * Math.min(70, 500 / all.length), fill: 'backwards' }));
}

async function reveal(f) {
  const print = makePrint(photos, f.id);   // loads while the lies come out
  const slips = [...document.querySelectorAll('#ballot .slip')], order = unmaskOrder(G.lines, G.picks);
  const pickers = k => [...G.picks].filter(([, v]) => v === k).map(([id]) => id);
  G.results = scoreBallot(G.lines, G.picks);
  vn.busy();
  clock.el.classList.add('off');
  const note = $('#ballot .note');
  const say = text => { note.replaceChildren(h('span', '', text)); fit(note, note, 2.1, 1.5); };
  $('#ballot').classList.add('holding');

  if (order.unpicked.length) {
    say(order.picked.length || order.votes[order.truth] ? `Nobody fell for ${order.unpicked.length > 1 ? 'these' : 'this one'}` : 'Nobody picked anything');
    for (const k of order.unpicked) { unmask(slips[k], G.lines[k]); slips[k].classList.add('fake'); drawAuthor(slips[k], G.lines[k], 0); showAuthor(slips[k]); }
    sfx.fall(0);
    await wait(1300);
  }
  const quick = order.picked.length > 3;
  for (const k of order.picked) {
    const line = G.lines[k], el = slips[k], ids = pickers(k);
    el.classList.add('up');
    say(`${plural(ids.length, 'person', 'people')} believed this one`);
    drawAuthor(el, line, line.by.length ? G.results.get(line.by[0]).fooled : 0);
    drawFell(el, ids, 'picked by');
    sfx.hush();
    await wait(quick ? 800 : 1100);
    unmask(el, line);
    showAuthor(el);
    el.querySelector('.lead').textContent = 'fooled';
    el.classList.add('fake');
    sfx.fall(ids.length);
    for (const id of line.by) vn.vibrate(id, 60);
    await wait(quick ? 750 : 1150);
    el.classList.remove('up');
    vn.busy();
  }
  // Only the truth still has its mask on.
  const el = slips[order.truth], ids = pickers(order.truth);
  el.classList.add('up');
  say('Which leaves the truth');
  sfx.roll(1);
  await wait(1000);
  unmask(el, G.lines[order.truth]);
  el.classList.remove('up');
  el.classList.add('true');
  el.querySelector('.by').replaceChildren(ids.length ? h('span', 'pts', `+${fmt(FOUND)}${ids.length > 1 ? ' each' : ''}`) : 'Nobody found it!');
  drawFell(el, ids, 'found by');
  sfx.truth();
  const s = px(), at = el.querySelector('.head').getBoundingClientRect(), a = $('#app').getBoundingClientRect();
  burst((at.left + at.width / 2 - a.left) / s, (at.top + at.height / 2 - a.top) / s, ids.length ? 46 : 14);
  $('#ballot').classList.add('told');
  $('#ballot').classList.remove('holding');
  const words = $('#ballot .words');
  sentence(words.firstChild, f, f.truth);
  fit(words.firstChild, words, 4.6, 2.4);
  say(f.detail);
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
  $('#ballot').append(print.el);
  sfx.snap();
  await wait(4000);
  print.el.classList.add('leaving');
  setTimeout(() => print.el.remove(), 400);
}

// ---- the end --------------------------------------------------------------------------------------------------------
async function finale() {
  G.mode = 'winner';
  clock.el.classList.add('off');
  sendAll();
  vn.busy();
  const ranked = ranking().filter(c => total(c) > 0);
  if (ranked.length) {
    const tied = ranked.filter(c => total(c) === total(ranked[0]));
    const name = $('#winner .name');
    $('#winner .label').textContent = tied.length > 1 ? 'The best liars at the ball' : 'The best liar at the ball';
    name.textContent = tied.map(c => c.name).join(' & ');
    show('winner');
    for (let size = 13; size > 4 && (name.style.fontSize = u(size), name.scrollWidth > name.clientWidth); size -= 0.4);
    const m = $('#winner .big-mask');
    sfx.roll(1.3);
    m.animate([{ transform: 'rotate(-3deg)' }, { transform: 'rotate(3deg)' }], { duration: 160, iterations: 8, direction: 'alternate' });
    await wait(1300);
    m.animate([{ transform: 'none' }, { transform: 'translate(8%, -30%) rotate(14deg)', offset: 0.3, easing: 'ease-in' }, { transform: 'translate(60%, 420%) rotate(120deg)' }], { duration: 900, easing: 'ease-out', fill: 'forwards' });
    name.classList.add('on');
    $('#winner .pts').textContent = `${fmt(total(ranked[0]))} points`;
    $('#winner .pts').classList.add('on');
    burst(50, 30, 120, 1.7);
    sfx.winner();
    await wait(WINNER_S * 1000 - 1300);
  }
  if (active().length) {
    G.mode = 'board';
    drawBoard();
    show('board');
    sfx.board();
    sendAll();
    vn.busy();
    await wait(BOARD_S * 1000);
  }
  finish(ranked);
}

/** Everybody's points, and which part came from what. */
function drawBoard() {
  const list = ranking(), two = list.length > 12, rows = two ? Math.ceil(list.length / 2) : list.length;
  const rh = Math.min(two ? 3.6 : 7, 37.6 / rows), size = Math.min(two ? 2 : 3.6, rh * 0.6), cols = $('#board .cols');
  cols.classList.toggle('two', two);
  cols.style.setProperty('--rh', rh.toFixed(3));
  cols.style.setProperty('--f', size.toFixed(3));
  const table = part => {
    const t = h('table'), top = h('tr');
    top.append(h('th', 'rank'), h('th', 'who'), h('th', '', 'Found the truth'), h('th', '', 'Fooled people'), h('th', '', 'Total'));
    t.append(top);
    for (const c of part) {
      const tr = h('tr'), who = h('td', 'who');
      who.append(tag(c));
      tr.append(h('td', 'rank', String(rankOf(c))), who, h('td', '', fmt(c.found)), h('td', '', fmt(c.fooled)), h('td', 'total', fmt(total(c))));
      t.append(tr);
    }
    return t;
  };
  cols.replaceChildren(...(two ? [table(list.slice(0, rows)), table(list.slice(rows))] : [table(list)]));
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
      // Share what's left of the clock over the sentences still to come, so nobody's lie goes unseen.
      const spare = (vn.timeLeft() - END_S) / (n - k) - REVEAL_S;
      if (spare < VOTE_MIN_S - 4) break;   // skip votes have eaten the clock
      G.turn = k;
      await choosing(G.facts[k], k, Math.round(Math.max(VOTE_MIN_S - 4, Math.min(VOTE_S, spare))));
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
vn.onJoin(p => {
  const c = roster.get(p.id);
  if (c) Object.assign(c, { name: p.name, color: p.color, gone: false });
  else roster.set(p.id, { id: p.id, name: p.name, color: p.color, seq: seq++, gone: false, found: 0, fooled: 0, nFound: 0, nFooled: 0 });
  if (G.mode === 'write' && !G.job.has(p.id) && G.endsAt - performance.now() > 8000) {
    const load = G.facts.map((_, k) => [...G.job.values()].filter(j => j === k).length);
    G.job.set(p.id, load.indexOf(Math.min(...load)));
  }
  sfx.join();
  if (G.mode === 'write') drawWriters();
  if (G.mode === 'ballot') drawNote();
  send(p.id);
});
vn.onLeave(p => {
  const c = roster.get(p.id);
  if (!c) return;
  if (G.mode === 'lobby') roster.delete(p.id); else c.gone = true;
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
