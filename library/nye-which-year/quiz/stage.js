// The NYE quizzes' big screen. Each quiz's index.html calls runQuiz() with its own words and questions.json;
// phone.js is the other half. The ball counts each question down, then lands on the answer.
import vn from '/sdk/vibenight.js';
import { parseBank, choosePlan, stillToAsk, shuffled, scoreAll, moments, partyPoints, validAnswer, axisFor, hangTags, format, firstYear, idOf, PARTS, ROUNDS, THIS_YEAR } from './bank.js';
import { makeBall } from './ball.js';
import { loadPhotos, makePrint } from './photos.js';
import { gala } from '/library/nye-gala/gala.js';
import * as sfx from './sound.js';

const POLE = { x: 72.6, top: 7.4, bottom: 46 };         // the ball's way down while a question is up
const LINE = { x: 4, y: 29.5, w: 63, h: 15.8 };         // as in stage.css
const BALL_R = 2.6;
const LOBBY_BALL = { x: 79, y: 18.5, r: 10 };
/** Each game's light (gala.js). lobby: if its scene needs a change there. quiet: behind a question. loud: as the ball lands on the answer, with fireworks at bursts, in the gap between the question and the board. */
const LIGHTS = {
  city: { quiet: { dim: 0.62, wash: 0.12 }, loud: { dim: 0.1, wash: 0.5 }, bursts: [{ x: 70, y: 11, power: 0.9, after: 0 }] },
  rooftop: { quiet: { dim: 0.62, wash: 0.12, searchlights: 0.3 }, loud: { dim: 0.05, wash: 0.5, searchlights: 1 }, bursts: [{ x: 70, y: 8, power: 0.8, after: 0 }, { x: 73, y: 24, power: 0.6, after: 260, c: 'pale' }, { x: 68, y: 16, power: 0.7, after: 480, c: 'white' }] },
  club: { lobby: { lasers: 0.5 }, quiet: { dim: 0.62, wash: 0.12, lasers: 0 }, loud: { dim: 0.05, wash: 0.5, lasers: 1.1 }, bursts: [] },
};
const BOARD_ROWS = 12, ROW_U = 3;
const REVEAL_S = 11.5, FINAL_S = 17;    // rough lengths, to know when the engine's clock is running out
const ABORT = Symbol('abort');

const PAGE = `
<div id="app">
  <section id="lobby"><div class="abs display title gilt"></div><div class="abs how"></div><div class="abs guests"></div></section>
  <section id="round" class="off"><div class="abs label"></div><div class="abs display title gilt name"></div><div class="abs note"></div></section>
  <section id="game" class="off">
    <div class="abs" id="head"><span class="display gilt"></span><span class="where"></span><span class="double"></span></div>
    <div class="abs display" id="text"><div></div></div>
    <div class="abs off" id="rows"></div>
    <div class="abs off" id="line"></div>
    <div class="abs off" id="hint"></div>
    <div class="abs" id="pole"></div>
    <div class="abs" id="fact"></div>
    <div class="abs glass" id="board"><div class="bh"></div><div class="rowsbox"></div></div>
  </section>
  <section id="final" class="off"><div class="abs display num"></div><div class="abs display title gilt name"></div><div class="abs pts"></div><div class="abs next"></div></section>
  <section id="scores" class="off"><div class="abs display title gilt">Final scores</div><div class="abs key"></div><div class="abs floor"></div><div class="abs sky"></div></section>
</div>
<div id="over"><div class="abs display" id="flag"></div></div>
<div id="count" class="display"></div>`;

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
const plural = (n, word) => `${n} ${word}${n === 1 ? '' : 's'}`;
const again = (el, cls) => { el.classList.remove(cls); void el.offsetWidth; el.classList.add(cls); };
// For looks only. Decisions use vn.random(), which is the same on every screen showing this play.
const rand = vn.rng();

/** A player: their gem and name, and perhaps a value after it. */
function who(c, value = '') {
  const e = h('span', 'who');
  e.style.setProperty('--c', c.color);
  e.append(h('span', 'n', c.name));
  if (value !== '') e.append(h('span', 'v', value));
  return e;
}
/** Only the gem. */
function gem(c) {
  const e = h('span', 'who bare');
  e.style.setProperty('--c', c.color);
  return e;
}

/** Places for a crowd of gems, w wide, in a few rows under the number line: each as near under its own number as there's room. */
function nestle(xs, w, width, rows) {
  const taken = Array.from({ length: rows }, () => []), out = new Array(xs.length), gap = 0.15;
  for (const i of xs.map((_, i) => i).sort((a, b) => xs[a] - xs[b])) {
    const want = Math.min(width - w, Math.max(0, xs[i] - w / 2));
    let best = null;
    taken.forEach((row, r) => {
      const free = [want, ...row.flatMap(l => [l - w - gap, l + w + gap])].filter(l => l >= 0 && l <= width - w && row.every(o => Math.abs(o - l) >= w + gap - 0.001));
      for (const l of free) { const cost = Math.abs(l - want) + r * w * 0.6; if (!best || cost < best.cost) best = { left: l, row: r, cost }; }
    });
    best ??= { left: want, row: rows - 1 };
    taken[best.row].push(best.left);
    out[i] = best;
  }
  return out;
}

/**
 * Rows for players on threads under the number line. Each gem hangs right under its guess (x), with the words after it, or
 * before it where they'd run off the end. A thread runs behind somebody else's words only if it saves room.
 * tags: [{ x, w }], half: half a gem's width.
 */
function thread(tags, width, half, gap) {
  const all = tags.map(({ x, w }, i) => { const flip = x - half + w > width; return { i, x, flip, from: flip ? x + half - w : x - half, to: flip ? x + half : x - half + w }; });
  const through = (t, x) => x > t.from - 0.2 && x < t.to + 0.2 && Math.abs(x - t.x) > half * 0.6;
  const placed = [];
  for (const t of [...all.filter(t => !t.flip).sort((a, b) => b.x - a.x), ...all.filter(t => t.flip).sort((a, b) => a.x - b.x)]) {
    let best = null;
    for (let row = 0; row <= placed.length; row++) {
      if (placed.some(o => o.row === row && t.from < o.to + gap && o.from < t.to + gap)) continue;
      const cost = row + 0.8 * placed.filter(o => (o.row < row && through(o, t.x)) || (o.row > row && through(t, o.x))).length;
      if (!best || cost < best.cost) best = { row, cost };
    }
    placed.push(Object.assign(t, best));
  }
  return { at: all.map(t => ({ left: t.from, row: t.row, flip: t.flip })), rows: Math.max(0, ...placed.map(t => t.row + 1)) };
}

/** Does its text need more room than it has? (Type hangs a little below its own line: that's no overflow.) */
const spills = el => el.scrollWidth > el.clientWidth || el.scrollHeight > el.clientHeight + 0.35 * parseFloat(getComputedStyle(el).fontSize);

/** Largest font size (in u) from max down to min at which el fits its parent. */
function fit(el, max, min) {
  const box = el.parentElement;
  let size = max;
  for (; size > min; size -= 0.1) {
    el.style.fontSize = u(size);
    if (el.scrollHeight <= box.clientHeight + 1 && el.scrollWidth <= box.clientWidth + 1) break;
  }
  return size;
}

/** A CSS background for a browser without WebGPU, where gala.js draws nothing: a few stars over a glow. */
function plainSky() {
  const r = vn.rng(2027), stars = Array.from({ length: 110 }, () => { const s = 0.05 + 0.09 * r() ** 2; return `radial-gradient(circle at ${(100 * r()).toFixed(1)}% ${(100 * r() ** 1.3).toFixed(1)}%, rgba(255, 240, 205, ${(0.3 + 0.6 * r()).toFixed(2)}) ${s.toFixed(3)}vw, transparent ${(s + 0.06).toFixed(3)}vw)`; });
  return `${stars.join()}, radial-gradient(75% 48% at 50% 106%, rgba(176, 122, 42, 0.5), transparent), var(--black)`;
}

/** title, how: the lobby's words. scene: a key of LIGHTS. count: questions a game. rounds: ask count in each of Which Year's rounds. seconds: to answer each one. */
export async function runQuiz({ title, how, scene, count, seconds, rounds = false }) {
  document.body.insertAdjacentHTML('afterbegin', PAGE);
  $('#lobby .title').textContent = title;
  $('#lobby .how').textContent = how;
  $('#head .display').textContent = title;
  document.body.style.setProperty('--sky', plainSky());
  // The type comes from Google Fonts. If that's slow or away, the page's other fonts have to do.
  const font = f => Promise.race([document.fonts.load(f), sleep(5000)]).catch(e => console.warn(`${f}: ${e.message}`));
  const [bank, g] = await Promise.all([fetch('./questions.json').then(r => r.json()).then(parseBank), gala({ scene }), font('700 20px "Bodoni Moda"'), font('500 20px Jost')]);
  window.g = g;     // g.fps and g.gpuTime() in the console say how the light show is doing
  const { quiet, loud } = LIGHTS[scene];
  g.set(LIGHTS[scene].lobby ?? {});
  const ball = makeBall();
  const fitTitle = () => { const t = $('#lobby .title'); for (let size = 9.6; size > 5 && (t.style.fontSize = u(size), t.offsetHeight > 22.6 * px() || t.scrollWidth > t.clientWidth); size -= 0.2); };
  fitTitle();
  // The engine's box at the lower left grows with every few names. In a fuller room the title moves over to the right.
  const makeRoom = r => {
    const lobby = $('#lobby'), was = lobby.classList.contains('full');
    lobby.classList.remove('full');
    const full = !!r?.info && r.info.y < $('#lobby .how').getBoundingClientRect().bottom + px();
    lobby.classList.toggle('full', full);
    if (full === was) return;
    fitTitle();
    ball.to(full ? { x: 91.5, y: 10, r: 5.6 } : LOBBY_BALL, 500);
  };
  vn.onOverlays(r => { if (vn.phase !== 'playing' && vn.phase !== 'outro') makeRoom(r); });
  const byId = new Map(bank.map(q => [q.id, q]));
  const photos = await loadPhotos(byId);

  // ---- tonight's questions ----------------------------------------------------------
  // This browser remembers what it has asked, so a second game tonight has new questions while there are any.
  // Screens that remember different things would pick differently, so the first screen's plan goes to the phones
  // with their first state, and they pass it on to every screen (see 'plan' in onInput).
  const MEMORY = `nye-quiz.asked.${location.pathname}`;
  const asked = (() => { try { return JSON.parse(localStorage.getItem(MEMORY)) ?? {}; } catch { return {}; } })();
  const remember = q => { asked[q.id] = Date.now(); try { localStorage.setItem(MEMORY, JSON.stringify(asked)); } catch { /* storage is off: repeats are possible */ } };
  // An option order that depends only on the play and the question, so every screen agrees on it.
  const dealt = q => {
    if (q.kind !== 'choice') return q;
    const order = shuffled(q.options.map((_, i) => i), vn.rng(parseInt(idOf(q.text), 36) ^ vn.seed));
    return { ...q, options: order.map(i => q.options[i]), worth: order.map(i => q.worth[i]), odds: q.odds && order.map(i => q.odds[i]) };
  };
  let plan = choosePlan(bank, count, vn.random, { asked, rounds }).map(dealt);

  // ---- players ------------------------------------------------------------------------
  const roster = new Map();   // id → { id, name, color, score, shown, parts, gone, seq, late }
  let seq = 0;
  const active = () => [...roster.values()].filter(c => !c.gone);
  const ranking = () => [...roster.values()].sort((a, b) => (a.gone - b.gone) || (b.score - a.score) || (a.seq - b.seq));
  const rankOf = c => 1 + active().filter(o => o.score > c.score).length;

  // ---- the game -------------------------------------------------------------------------
  const G = { mode: 'lobby', qi: 0, n: plan.length, q: null, double: false, openAt: 0, endsAt: 0, answers: new Map(), drafts: new Map(), results: new Map(), moments: {}, ended: false };
  let alive = true;
  async function wait(ms) { await sleep(ms); if (!alive) throw ABORT; }

  // What a phone shows: the whole picture each time, so a reloaded phone is right at once.
  function snapshot(id) {
    const c = roster.get(id), q = G.q;
    const s = { s: G.mode, title, qi: G.qi, n: G.n, plan: plan.map(x => x.id) };
    if (G.mode === 'round') s.round = q.round;
    if (['question', 'judging', 'reveal'].includes(G.mode)) {
      s.double = G.double;
      s.q = { id: q.id, kind: q.kind, text: q.text, lo: q.lo, hi: q.hi, unit: q.unit, prefix: q.prefix, options: q.options };
      s.mine = G.answers.get(id) ?? null;
      s.late = c?.late === G.qi && !G.answers.has(id);
    }
    if (G.mode === 'question') Object.assign(s, { ends: Math.max(0, Math.round(G.endsAt - performance.now())), win: seconds * 1000, in: G.answers.size, of: active().length, draft: G.drafts.get(id) ?? null });
    if (G.mode === 'reveal') Object.assign(s, { lead: !q.market ? 'The answer is' : q.kind === 'choice' ? `${q.market}’s favorite ${on(q.day)} was` : `${up(on(q.day))}, ${q.market} said`, answer: answerText(q), fact: q.fact, links: q.links, res: G.results.get(id) ?? null });
    if (G.mode === 'scores' && c) s.parts = partsOf([c]).map(k => [PARTS[k], c.parts[k]]);
    if (c) Object.assign(s, { score: c.score, rank: rankOf(c), players: active().length });
    return s;
  }
  const partsOf = list => Object.keys(PARTS).filter(k => list.some(c => c.parts[k]));
  const send = id => { if (roster.has(id)) vn.phoneState(id, snapshot(id)); };
  const sendAll = () => { clearTimeout(soon); soon = 0; for (const c of active()) send(c.id); };
  // Joins and answers come in bursts, and the server drops whatever a screen sends past 200 messages a second. So the
  // player concerned hears at once, and everyone else gets the new count at most twice a second.
  let soon = 0;
  const sendSoon = id => { send(id); soon ||= setTimeout(sendAll, 500); };
  const percent = p => (p < 1 ? '<1%' : `${Math.round(p)}%`);
  /** "on December 29", "in early December" */
  const on = day => `${/^[A-Z]\w+ \d/.test(day) ? 'on' : 'in'} ${day}`, up = s => s[0].toUpperCase() + s.slice(1);
  const answerText = q => (q.kind === 'choice' ? q.options[q.worth.indexOf(1)] : format(q, q.answer) + (q.unit && q.unit !== '%' ? ` ${q.unit}` : ''));

  function answer(id, qid, v, lock) {
    const c = roster.get(id);
    if (!c || c.gone || G.mode !== 'question' || qid !== G.q.id || G.answers.has(id)) return false;
    if (!lock && v === null) { G.drafts.delete(id); return true; }   // typed something, then deleted it
    if (!validAnswer(G.q, v)) return false;
    if (!lock) { G.drafts.set(id, v); return true; }
    G.answers.set(id, v);
    sfx.locked();
    vn.vibrate(id, 25);
    board.sync();
    sendSoon(id);
    return true;
  }

  // ---- standings ----------------------------------------------------------------------------
  const board = {
    rows: new Map(),
    sync() {
      const box = $('#board .rowsbox');
      const order = ranking();
      order.forEach((c, i) => {
        let r = this.rows.get(c.id);
        if (!r) {
          r = { el: h('div', 'row'), n: h('span', 'n'), gain: h('span', 'gain'), s: h('span', 's', '0') };
          r.el.append(gem(c), r.n, r.gain, r.s);
          r.el.style.transform = `translateY(${u(Math.min(i, BOARD_ROWS) * ROW_U)})`;
          box.append(r.el);
          this.rows.set(c.id, r);
        }
        r.n.textContent = c.name;
        r.el.firstChild.style.setProperty('--c', c.color);
        r.el.classList.toggle('gone', c.gone);
        r.el.classList.toggle('out', G.mode === 'question' && !G.answers.has(c.id));
      });
      const act = active().length;
      $('#board .bh').textContent = G.mode === 'question' ? `${G.answers.size} of ${act} answered` : act > BOARD_ROWS ? `Top ${BOARD_ROWS} of ${act}` : 'Standings';
      this.fitNames();
      this.place();
    },
    // A long name takes a second line rather than losing its end.
    fitNames() {
      for (const [id, r] of this.rows) {
        const key = `${r.n.textContent}|${r.gain.textContent.length}|${fmt(roster.get(id)?.score ?? 0).length}`;
        if (key === r.key) continue;
        r.key = key;
        r.n.classList.remove('two');
        r.n.style.fontSize = '';
        r.s.style.minWidth = `${fmt(roster.get(id)?.score ?? 0).length * 0.6}em`;
        // (scrollWidth is in whole pixels, and half a pixel too many already cuts a name off)
        const text = document.createRange();
        text.selectNodeContents(r.n);
        const cut = () => spills(r.n) || text.getBoundingClientRect().width > r.n.getBoundingClientRect().width - 0.5;
        if (!cut()) continue;
        r.n.classList.toggle('two', r.n.textContent.includes(' '));
        for (let size = r.n.textContent.includes(' ') ? 1.32 : 1.7; size > 0.8 && (r.n.style.fontSize = u(size), cut()); size -= 0.05);
      }
    },
    place() {
      ranking().forEach((c, i) => {
        const r = this.rows.get(c.id);
        if (!r) return;
        r.el.style.transform = `translateY(${u(Math.min(i, BOARD_ROWS) * ROW_U)})`;
        r.el.classList.toggle('over', i >= BOARD_ROWS);
      });
    },
    gains() {
      for (const [id, r] of this.rows) { const res = G.results.get(id); r.gain.textContent = res?.pts ? `+${fmt(res.pts)}` : ''; }
      this.fitNames();
    },
    tick(dt) {
      for (const c of roster.values()) {
        if (c.shown === c.score) continue;
        c.shown = Math.abs(c.score - c.shown) < 3 ? c.score : c.shown + (c.score - c.shown) * Math.min(1, dt * 4);
        const r = this.rows.get(c.id);
        if (r) r.s.textContent = fmt(c.shown);
      }
    },
    drop(id) { this.rows.get(id)?.el.remove(); this.rows.delete(id); },
  };

  /** Fly a player to where they now are from their row in the standings. */
  function flyFromBoard(el, id, delay) {
    const to = el.getBoundingClientRect(), row = board.rows.get(id)?.el.getBoundingClientRect();
    if (!row) return;
    el.animate([{ transform: `translate(${row.left - to.left}px, ${row.top - to.top}px)`, opacity: 0 }, { opacity: 1, offset: 0.25 }, { transform: 'none' }],
      { duration: 650, delay, easing: 'cubic-bezier(.3,.7,.3,1)', fill: 'backwards' });
  }

  // ---- the ball and its light --------------------------------------------------------------------
  // It moves on this clock, and gala.js lights it. Without WebGPU it's drawn here, in 2D.
  const top = vn.canvas({ background: 'transparent' });
  Object.assign(top.canvas.style, { zIndex: 5, pointerEvents: 'none' });
  const dial = $('#count');
  /** From the 16:9 stage to the window: gala.js counts u from the window's corner. */
  const out = ({ x, y }) => ({ x: x + (innerWidth / px() - 100) / 2, y: y + (innerHeight / px() - 56.25) / 2 });

  let lastSecond = 0;
  vn.loop((dt, t) => {
    let text = '';
    if (G.mode === 'question') {
      const left = Math.max(0, (G.endsAt - performance.now()) / 1000), sec = Math.ceil(left);
      ball.y = POLE.top + (POLE.bottom - POLE.top) * (1 - left / seconds);
      text = String(sec);
      ball.glow = left < 5 ? 0.6 + 0.4 * Math.sin(t * 9) : 0.35;
      if (sec !== lastSecond && sec > 0 && sec <= 5) sfx.tick(sec <= 3);
      lastSecond = sec;
    }
    ball.step(dt);
    const s = px(), { ctx, width: W, height: H } = top, at = out(ball);
    top.canvas.hidden = g.ok;
    // Its cord would run through the question while the ball looks for the answer.
    if (g.ok) g.ball.set({ ...at, r: ball.r, light: 0.2 + 0.4 * ball.glow, cord: G.mode === 'judging' || (G.mode === 'reveal' && !G.print?.el.isConnected) ? at.y : -2 });
    else {
      ctx.clearRect(0, 0, W, H);
      ctx.save();
      ctx.scale(s, s);
      ctx.translate(at.x - ball.x, at.y - ball.y);
      ball.draw(ctx, t);
      ctx.restore();
    }
    if (dial.textContent !== text) dial.textContent = text;
    if (text) dial.style.transform = `translate(${at.x * s}px, ${at.y * s}px) translate(-50%, -50%)`;
    board.tick(dt);
  });

  // ---- screens -------------------------------------------------------------------------------------
  function show(id) {
    for (const s of document.querySelectorAll('#app > section')) s.classList.toggle('off', s.id !== id);
  }

  // Everybody who's in, by name. If they don't all fit, only their gems: the engine's box has the names.
  const guests = new Map();
  function drawLobby() {
    const box = $('#lobby .guests'), list = active(), fits = () => (box.firstChild?.offsetTop ?? 0) >= 0;     // the rows stand on the bottom edge
    for (const [id, el] of guests) if (!list.some(c => c.id === id)) { el.remove(); guests.delete(id); }
    for (const c of list) {
      let el = guests.get(c.id);
      if (!el) { guests.set(c.id, el = who(c)); box.append(el); }
      el.style.setProperty('--c', c.color);
      el.querySelector('.n').textContent = c.name;
    }
    box.classList.remove('gems');
    for (let size = 2.3; size >= 1.6 && (box.style.fontSize = u(size), !fits()); size -= 0.1);
    box.classList.toggle('gems', !fits());
  }
  let lastRocket = 0;
  function welcome() {
    if (G.mode !== 'lobby' || performance.now() - lastRocket < 700) return;
    lastRocket = performance.now();
    g.rocket(out({ x: 56 + rand() * 40, y: 5 + rand() * 16 }), { power: 0.45 + rand() * 0.3, c: rand() < 0.5 ? 'gold' : 'pale' });
  }

  async function roundCard(q) {
    G.mode = 'round';
    const r = ROUNDS.find(x => x.years === q.round);
    $('#round .label').textContent = `Round ${ROUNDS.indexOf(r) + 1} of ${ROUNDS.length}`;
    $('#round .name').textContent = `The last ${r.years} years`;
    $('#round .note').textContent = `${firstYear(r)} to ${THIS_YEAR}`;
    ball.glow = 0.7;
    g.to({ dim: 0.1 }, 0.8);
    $('#flag').classList.remove('on');
    show('round');
    again($('#round .name'), 'rise');
    ball.to({ x: 81, y: 19, r: 9.5 }, 700).then(() => g.glitter(out(ball), { count: 160, spread: 18 }));
    sfx.round();
    sendAll();
    await wait(3000);
  }

  function drawAxis(q, guesses) {
    const line = $('#line'), axis = axisFor(q, guesses);
    axis.at = v => Math.max(0, Math.min(1, (v - axis.lo) / (axis.hi - axis.lo))) * LINE.w;
    line.replaceChildren(h('div', 'bar'));
    for (const v of axis.minor) { const t = h('div', 't'); t.style.left = u(axis.at(v)); line.append(t); }
    for (const v of axis.ticks) { const l = h('div', 'l', format(q, v)); l.style.left = u(axis.at(v)); l.classList.toggle('end', axis.at(v) === LINE.w); line.append(l); }
    line.classList.remove('off', 'landed');
    return axis;
  }

  async function ask(q) {
    G.q = q;
    G.answers = new Map(); G.drafts = new Map(); G.results = new Map();
    const choice = q.kind === 'choice';
    $('#head .where').textContent = `Question ${G.qi} of ${G.n}${q.kind === 'year' ? `, ${q.lo} to ${q.hi}` : ''}`;
    $('#head .double').textContent = G.double ? 'Double points' : '';
    $('#flag').classList.remove('on');
    $('#fact').classList.remove('on');
    clearPrint();
    G.print = makePrint(photos, q.id, answerText(q) + (q.odds ? `, ${percent(Math.max(...q.odds))}` : ''));   // loads while people think
    const text = $('#text');
    text.classList.toggle('small', choice);
    text.firstChild.style.transition = 'none';
    text.firstChild.textContent = q.text;
    fit(text.firstChild, choice ? 3.6 : 5.4, 2);

    $('#rows').classList.toggle('off', !choice);
    $('#line').classList.add('off');
    $('#hint').classList.toggle('off', choice);
    if (choice) {
      const rows = $('#rows');
      rows.className = `abs${q.odds ? ' odds' : ''}`;
      rows.replaceChildren(...q.options.map((o, i) => {
        const el = h('div', 'card opt');
        el.append(h('div', 'fill'), h('span', 'display ltr', 'ABCDEF'[i]), h('span', 'name', o), h('span', 'picks'), h('span', 'display pct'));
        return el;
      }));
    } else {
      if (q.lo !== null) drawAxis(q);
      $('#hint').textContent = G.qi === 1 ? 'Answer on your phone.' : '';
    }

    show('game');
    $('#pole').classList.remove('off');
    g.to(quiet, 0.8);
    ball.to({ x: POLE.x, y: POLE.top, r: 3.7 }, 450);
    sfx.ask();
    await wait(450);
    ball.set({ x: POLE.x, r: 3.7 });

    G.mode = 'question';
    G.openAt = performance.now();
    G.endsAt = G.openAt + seconds * 1000;
    board.gains();
    board.sync();
    sendAll();
    // People read and think without touching their phones: that isn't an idle room.
    vn.busy();
    let nudged = false, allAt = 0;
    for (;;) {
      await wait(50);
      const now = performance.now();
      if (!nudged && now - G.openAt > seconds * 500) { nudged = true; vn.busy(); }
      const act = active();
      if (act.length && act.every(c => G.answers.has(c.id))) { allAt ||= now; if (now - allAt > 500) break; } else allAt = 0;
      if (now >= G.endsAt) break;
    }
    // Out of time: an answer picked or typed but not sent still counts.
    for (const [id, v] of G.drafts) if (!G.answers.has(id) && roster.has(id) && !roster.get(id).gone) G.answers.set(id, v);
  }

  async function reveal(q) {
    G.mode = 'judging';
    ball.glow = 0.5;
    board.sync();
    sendAll();
    vn.busy();
    const ids = [...G.answers.keys()].filter(id => roster.has(id));
    $('#pole').classList.add('off');
    const spot = q.kind === 'choice' ? await revealChoice(q, ids) : await revealLine(q, ids);

    G.results = scoreAll(q, G.answers, G.double ? 2 : 1);
    for (const [id, r] of G.results) {
      const c = roster.get(id);
      if (!c) continue;
      c.score += r.pts;
      for (const [k, n] of Object.entries(r.parts)) c.parts[k] = (c.parts[k] ?? 0) + n;
    }
    for (const m of moments(q, new Map(ids.map(id => [id, G.answers.get(id)])), id => roster.get(id).name)) {
      if (m.weight > (G.moments[m.kind]?.weight ?? 0)) G.moments[m.kind] = m;
    }
    G.mode = 'reveal';
    remember(q);
    const good = [...G.results.values()].some(r => r.pts > 0);
    sfx.land(good);
    ball.glow = 1.1;
    spot.landed();
    celebrate(out(spot), good);
    for (const c of active()) vn.vibrate(c.id, G.results.get(c.id)?.pts ? 70 : 20);
    board.gains();
    sendAll();
    vn.source([q.text, answerText(q) + (q.day ? ` (${q.day})` : ''), q.fact], q.links);
    const fact = $('#fact');
    fact.replaceChildren(q.fact, q.source ? h('span', 'src', `${q.fact ? ' ' : ''}Source: ${q.source}.`) : '');
    fact.classList.add('on');
    await wait(1100);
    board.sync();
    g.to(quiet, 1.6);
    if (!G.print?.ready) { await wait(q.fact ? 4200 : 3400); return; }
    // A look at who picked what, then the photo lands on top of it, and the ball hangs from its corner.
    await wait(q.odds ? 2800 : 1400);
    ball.to({ x: 67, y: 8, r: 3.6 }, 450);
    $('#flag').classList.remove('on');
    $('#game').append(G.print.el);
    g.flash(0.8);
    sfx.snap();
    await wait(4300);
  }

  /** The ball has landed: at is in gala.js's u. */
  function celebrate(at, good) {
    g.flash(good ? 0.7 : 0.35);
    g.sparks(at, { count: good ? 90 : 30, speed: 18 });
    if (!good) return;
    g.set(loud);
    g.glitter(at, { count: 260, spread: 17, up: 17 });
    for (const { x, y, after, ...how } of LIGHTS[scene].bursts) setTimeout(() => g.firework(out({ x, y }), how), after);
  }

  function clearPrint() {
    const el = G.print?.el;
    G.print = null;
    if (!el?.isConnected) return;
    el.classList.add('leaving');
    setTimeout(() => el.remove(), 400);
  }

  async function revealLine(q, ids) {
    const text = $('#text'), inner = text.firstChild;
    const from = inner.style.fontSize;
    text.classList.add('small');
    const size = Math.min(parseFloat(from.split('*')[1]), fit(inner, 3.4, 2));
    inner.style.fontSize = from;
    void inner.offsetWidth;
    inner.style.transition = 'font-size 0.5s';
    inner.style.fontSize = u(size);
    $('#hint').classList.add('off');

    const line = $('#line'), axis = drawAxis(q, ids.map(id => G.answers.get(id)));
    // A gem hangs at each guess, with the name beside it, as big as they can be with every row under the line.
    let tags, k, hung, pitch, down = 1.2;
    const hang = make => { line.querySelectorAll('.who').forEach(e => e.remove()); tags = ids.map(id => { const el = make(roster.get(id), format(q, G.answers.get(id))); line.append(el); return { id, el, x: axis.at(G.answers.get(id)) }; }); };
    const fits = smallest => {
      for (k = 1.2; k >= smallest; k -= 0.05) {
        line.style.setProperty('--k', k);
        const s = px(), em = tags.length ? parseFloat(getComputedStyle(tags[0].el).fontSize) / s : 1;
        pitch = em * 1.45;
        hung = thread(tags.map(t => ({ x: t.x, w: t.el.offsetWidth / s })), LINE.w, em * 0.44, 0.6);
        if (down + hung.rows * pitch <= LINE.h) return true;
      }
      return false;
    };
    hang(who);
    let named = fits(0.95);
    if (!named) { hang(c => who(c)); named = fits(0.8); }      // the line says what they guessed: the names alone are shorter
    // In a crowd the names would be too small to read: only gems then, and names for the closest once the answer is out.
    const crowd = !named;
    if (crowd) {
      const size = tags.length > 18 ? 2.4 : 2.9;
      pitch = size; down = 1;
      line.style.setProperty('--k', 1.15);
      line.style.setProperty('--gem', u(size));
      hang(gem);
      hung = { at: nestle(tags.map(t => t.x), size, LINE.w, Math.floor((LINE.h - down) / pitch)) };
    }
    tags.forEach((t, i) => {
      const { left, row, flip } = hung.at[i], y = down + row * pitch;
      t.el.classList.toggle('flip', !!flip);
      Object.assign(t.el.style, { left: u(left), top: u(y), height: u(pitch), zIndex: 2 });
      t.string = h('div', 'string');
      // from where they guessed to the middle of their gem, which a crowd may have pushed aside
      const across = crowd ? left + pitch / 2 - t.x : 0, drop = y + pitch / 2, slope = `rotate(${-Math.atan2(across, drop)}rad)`;
      Object.assign(t.string.style, { left: u(t.x), height: u(Math.hypot(across, drop)), transform: slope });
      line.append(t.string);
      const delay = i * Math.min(60, 700 / tags.length);
      t.string.animate([{ transform: `${slope} scaleY(0)` }, { transform: slope }], { duration: 200, delay: delay + 550, fill: 'backwards' });
      flyFromBoard(t.el, t.id, delay);
    });

    // The ball looks along the line, then drops on the answer.
    const y = LINE.y - 6.4, at = axis.at(q.answer) + LINE.x;
    await ball.to({ x: LINE.x + LINE.w * 0.92, y, r: BALL_R }, 900);
    if (!alive) throw ABORT;
    sfx.roll(1.9);
    await ball.to({ x: LINE.x + LINE.w * 0.08 }, 1000);
    if (!alive) throw ABORT;
    await ball.to({ x: at }, 900);
    if (!alive) throw ABORT;
    await ball.to({ y: LINE.y - BALL_R }, 380, 'fall');
    if (!alive) throw ABORT;
    return {
      x: at, y: LINE.y - 2,
      landed() {
        const flag = $('#flag');
        flag.replaceChildren(format(q, q.answer), q.unit && q.unit !== '%' ? h('span', 'unit', q.unit) : '');
        const right = at < 40;
        Object.assign(flag.style, { left: right ? u(at + 3.9) : 'auto', right: right ? 'auto' : u(100 - at + 3.9) });
        again(flag, 'on');
        const f = flag.getBoundingClientRect();
        for (const l of line.querySelectorAll('.l')) { const r = l.getBoundingClientRect(); l.classList.toggle('under', r.right > f.left && r.left < f.right); }
        line.classList.add('landed');
        for (const t of tags) { const r = G.results.get(t.id); t.el.classList.add(r?.best ? 'best' : r?.pts ? 'near' : 'far'); }
        const best = tags.filter(t => G.results.get(t.id)?.best);
        if (!crowd || best.length > 3) return;
        const names = best.map(t => { const e = who(roster.get(t.id), format(q, G.answers.get(t.id))); e.classList.add('best', 'called'); line.append(e); return e; }), s = px();
        const spots = hangTags(names.map((e, i) => ({ x: best[i].x, w: e.offsetWidth / s })), LINE.w, 0.5);
        const under = Math.min(LINE.h - spots.rows * 3.5, Math.max(...best.map(t => (t.el.offsetTop + t.el.offsetHeight) / s)) + 0.4);
        names.forEach((e, i) => Object.assign(e.style, { left: u(spots.at[i].left), top: u(under + spots.at[i].row * 3.5), zIndex: 4 }));
      },
    };
  }

  async function revealChoice(q, ids) {
    const rows = $('#rows'), opts = [...rows.children], right = q.worth.indexOf(1);
    const picks = opts.map(o => o.querySelector('.picks')), tall = opts[0].getBoundingClientRect().height / px();
    const fill = make => { for (const e of picks) e.replaceChildren(); return ids.map(id => { const el = make(roster.get(id)); picks[G.answers.get(id)].append(el); return el; }); };
    const fits = () => picks.every(e => !e.lastChild || e.lastChild.getBoundingClientRect().bottom - e.firstChild.getBoundingClientRect().top < (tall - 0.5) * px());
    let els = fill(c => who(c)), k = 1.2;
    for (; k > 0.86 && (rows.style.setProperty('--k', k), !fits()); k -= 0.08);
    if (k <= 0.86) {      // a crowd: only their gems
      els = fill(gem);
      for (let size = 2.8; size > 1.3 && (rows.style.setProperty('--gem', u(size)), !fits()); size -= 0.1);
    }
    els.forEach((el, i) => flyFromBoard(el, ids[i], i * Math.min(60, 700 / ids.length)));
    const s = px(), app = $('#app').getBoundingClientRect();
    const spots = opts.map(o => { const b = o.querySelector('.ltr').getBoundingClientRect(); return { x: (b.left + b.width / 2 - app.left) / s, y: (b.top + b.height / 2 - app.top) / s }; });
    const r = Math.min(BALL_R, opts[0].getBoundingClientRect().height / s / 2);
    await ball.to({ ...spots[0], r }, 900);
    if (!alive) throw ABORT;
    if (q.odds) opts.forEach((o, i) => { o.querySelector('.fill').style.width = `${q.odds[i]}%`; });
    sfx.roll(1.6);
    // up and down the letters, then onto the right one
    const path = [...spots.keys(), ...[...spots.keys()].reverse().slice(1)];
    while (path.length && path.at(-1) !== right) path.pop();
    if (path.length < 4) path.push(...spots.keys(), right);
    for (const i of path) {
      await ball.to(spots[i], 1500 / path.length);
      if (!alive) throw ABORT;
      sfx.hop(i);
    }
    return {
      ...spots[right],
      landed() {
        if (q.odds) opts.forEach((o, i) => { o.querySelector('.pct').textContent = percent(q.odds[i]); });
        opts.forEach((o, i) => o.classList.add(i === right ? 'right' : 'wrong'));
        rows.classList.add('landed');
      },
    };
  }

  // Who got how many points, and for what: a column of light goes up under everybody's gem, in a tone for each kind of point.
  const TONE = { pick: '#a8682a', close: '#e3b45c', exact: '#fff3cf', closest: '#b4c3dc' };
  function setSky() {
    const list = active().sort((a, b) => a.seq - b.seq), n = list.length, few = n <= 9, parts = partsOf(list), best = Math.max(1, ...list.map(c => c.score));
    const col = Math.min(12, (few ? 92 : 87) / n), mid = few ? 50 : 53, base = few ? 48.4 : 44.2, size = Math.min(3.6, col * 0.72), num = few ? 2.8 : Math.min(2, col / (fmt(best).length * 0.62)), room = base - 15 - size - num * 1.4, box = $('#scores .sky');
    box.classList.toggle('many', !few);
    box.style.setProperty('--gem', u(size));
    box.style.setProperty('--num', u(num));
    $('#scores .floor').style.top = u(base);
    $('#scores .key').replaceChildren(...parts.map(k => { const e = h('span', k, PARTS[k]), i = h('i'); i.style.background = TONE[k]; e.prepend(i); return e; }));
    const lanes = list.map((c, i) => {
      const x = mid - (col * n) / 2 + (i + 0.5) * col, column = h('div', 'column'), rider = h('div', 'rider'), sum = h('b', '', '0'), name = h('div', 'name', c.name);
      Object.assign(column.style, { left: u(x), top: u(base), width: u(Math.min(4.6, col * 0.62)) });
      Object.assign(rider.style, { left: u(x), top: u(base) });
      Object.assign(name.style, { left: u(x), top: u(base + 0.9), width: u(few ? col - 0.4 : 13.4), fontSize: u(few ? 2.2 : Math.min(1.8, col * 0.52)) });
      rider.append(gem(c), sum);
      return { c, x, column, rider, sum, name, up: 0, points: 0 };
    });
    box.replaceChildren(...lanes.flatMap(l => [l.column, l.name, l.rider]));
    return { lanes, parts, best, base, room, few, col };
  }
  async function riseUp({ lanes, parts, best, base, room, few, col }) {
    for (const { name } of lanes) for (let f = few ? 2.2 : Math.min(1.8, col * 0.52); f > 0.95 && spills(name); f -= 0.08) name.style.fontSize = u(f);
    await wait(600);
    for (const k of parts) {
      $(`#scores .key .${k}`).classList.add('on');
      for (const l of lanes) {
        const n = l.c.parts[k] ?? 0;
        if (!n) continue;
        const piece = h('i'), from = l.points, tall = (room * n) / best;
        piece.style.setProperty('--tone', TONE[k]);
        l.column.append(piece);
        void piece.offsetHeight;
        piece.style.height = u(tall);
        l.up += tall;
        l.points += n;
        l.rider.style.transform = `translateY(${u(-l.up)})`;
        for (let i = 1; i <= 8; i++) setTimeout(() => { l.sum.textContent = fmt(i === 8 ? from + n : Math.round((from + (n * i) / 8) / 10) * 10); }, i * 90);
      }
      sfx.locked();
      await wait(1050);
    }
    for (const l of lanes) {
      if (l.c.score !== best) continue;
      l.rider.classList.add('first');
      l.name.classList.add('first');
      const at = out({ x: l.x, y: base - l.up - 2 });
      g.firework(at, { kind: 'willow', power: 1.3 });
      g.glitter(at, { count: 200, spread: 12 });
    }
    g.flash(0.5);
  }

  // The last ball drop of the game picks out the winner, then the scoreboard; the engine's result box follows.
  async function finale() {
    G.mode = 'final';
    sendAll();
    vn.busy();
    const ranked = ranking().filter(c => !c.gone && c.score > 0);
    if (!ranked.length) return finish(ranked);
    $('#flag').classList.remove('on');
    show('final');
    const num = $('#final .num');
    ball.glow = 0.6;
    g.to({ ...loud, dim: 0.3, wash: 0.2 }, 0.5);
    await ball.to({ x: 50, y: -14, r: 9.5 }, 500);
    if (!alive) throw ABORT;
    ball.to({ y: 14.5 }, 3 * 800, 'lin');
    for (const n of ['3', '2', '1']) {
      num.textContent = n;
      again(num, 'rise');
      g.flash(0.25);
      sfx.count();
      await wait(800);
    }
    num.textContent = '';
    ball.glow = 1.2;
    const tied = ranked.filter(c => c.score === ranked[0].score), next = ranked.slice(tied.length, tied.length + 2);
    const name = $('#final .name');
    name.textContent = tied.map(c => c.name).join(' & ');
    for (let size = 10; size > 2.4 && (name.style.fontSize = u(size), name.scrollWidth > name.clientWidth || name.offsetHeight > 15.5 * px()); size -= 0.4);
    again(name, 'rise');
    $('#final .pts').textContent = `${fmt(ranked[0].score)} points`;
    $('#final .next').replaceChildren(...next.map(c => who(c, fmt(c.score))));
    g.set({ ...loud, dim: 0 });
    g.flash(1.3);
    for (const x of [16, 84]) g.firework(out({ x, y: 15 }), { kind: 'willow', power: 1.5 });
    g.glitter(out({ x: 50, y: 15 }), { count: 700, spread: 34, up: 20 });
    for (const x of [6, 94]) g.confetti(out({ x, y: 50 }), { count: 200, spread: 22, up: 34 });
    g.show(2.6, 3.4, { left: 6, right: 94, top: 6, bottom: 24 });
    sfx.auldLangSyne();
    await wait(3400);
    G.mode = 'scores';
    const sky = setSky();
    show('scores');
    ball.glow = 0.6;
    g.to({ ...quiet, dim: 0.5 }, 0.8);
    ball.to({ x: 91, y: 8, r: 4 }, 900);
    sendAll();
    vn.busy();
    const from = performance.now();
    await riseUp(sky);
    await wait(Math.max(2500, 8000 - (performance.now() - from)));
    finish(ranked);
  }

  function finish(ranked) {
    if (G.ended) return;
    G.ended = true;
    for (const m of Object.values(G.moments)) vn.highlight(m.text, { players: [m.id], emoji: m.emoji, big: m.weight >= 0.9 });
    if (!ranked.length) { vn.end({ message: 'Nobody scored this time.' }); return; }
    const tied = ranked.filter(c => c.score === ranked[0].score), names = tied.map(c => c.name).join(' & ');
    vn.end({
      winner: names.length <= 40 ? names : `${tied.length} winners`,     // the engine cuts it at 40
      message: tied.length > 1 ? `Tied on ${fmt(ranked[0].score)} points` : `${fmt(ranked[0].score)} points from ${plural(G.qi, 'question')}`,
      scores: ranking().filter(c => !c.gone).map(c => ({ id: c.id, name: c.name, score: c.score, color: c.color, points: partyPoints(c.score, ranked[0].score) })),
    });
  }

  // How many more questions the engine's clock has time for, if every one of them takes as long as it can.
  const roomFor = () => (vn.timeLeft() - FINAL_S) / (seconds + REVEAL_S);

  async function play() {
    let round = null, silent = 0, left = plan;
    while (left.length) {
      const room = roomFor();
      if (G.qi && room < 1) break;
      if (rounds) left = stillToAsk(left, round, room);
      const q = left[0];
      left = left.slice(1);
      G.qi++;
      G.q = q;
      G.double = !left.length || room < 2;
      G.n = G.double ? G.qi : G.qi + left.length;
      if (rounds && q.round !== round) { round = q.round; await roundCard(q); }
      await ask(q);
      silent = G.answers.size ? 0 : silent + 1;
      if (silent === 2) break;   // the room has wandered off
      await reveal(q);
      if (G.double) break;
    }
    await finale();
  }

  let started = false;
  vn.onStart(() => {
    if (started) return;
    started = true;
    play().catch(e => { if (e !== ABORT) throw e; });
  });
  vn.onEnd(() => { alive = false; clearTimeout(soon); sfx.stop(); });

  // Late joiners answer the question that's up, or the next one if this one has closed. Nothing restarts for them.
  vn.onJoin(p => {
    let c = roster.get(p.id);
    if (c) Object.assign(c, { name: p.name, color: p.color, gone: false });
    else roster.set(p.id, c = { id: p.id, name: p.name, color: p.color, score: 0, shown: 0, parts: {}, gone: false, seq: seq++, late: 0 });
    if ((G.mode === 'judging' || G.mode === 'reveal') && !G.answers.has(p.id)) c.late = G.qi;
    sfx.join();
    drawLobby();
    welcome();
    board.sync();
    sendSoon(p.id);
  });
  vn.onLeave(p => {
    const c = roster.get(p.id);
    if (!c) return;
    if (G.mode === 'lobby') { roster.delete(p.id); board.drop(p.id); } else c.gone = true;
    drawLobby();
    board.sync();
  });

  vn.onInput((p, input) => {
    if (input.type === 'custom') {
      const d = input.data ?? {};
      if (d.t === 'lock' || d.t === 'draft') { if (!answer(p.id, d.q, d.v, d.t === 'lock')) send(p.id); }
      else if (d.t === 'hello') send(p.id);   // the phone (re)loaded: its stored state's countdown is out of date
      else if (d.t === 'plan' && G.qi === 0 && Array.isArray(d.ids) && d.ids.length && d.ids.every(id => byId.has(id))) {
        if (d.ids.join() !== plan.map(q => q.id).join()) plan = d.ids.map(id => dealt(byId.get(id)));
      }
      return;
    }
    // A keyboard (opened on its own) or a bot: 1–6 pick an option; for a number, left and right move it and Z sends it.
    if (input.type !== 'pad' || G.mode !== 'question') return;
    const q = G.q;
    for (const k of vn.presses(p.id)) {
      if (q.kind === 'choice') { if (/^\d$/.test(k)) answer(p.id, q.id, +k, true); continue; }
      const step = q.lo !== null ? 1 : Math.max(1, Math.round(q.answer / 20));
      const v = G.drafts.get(p.id) ?? (q.lo !== null ? Math.round(q.lo + rand() * (q.hi - q.lo)) : Math.round(q.answer * (0.4 + rand() * 1.2)));
      if (k === 'left') answer(p.id, q.id, v - step, false);
      else if (k === 'right') answer(p.id, q.id, v + step, false);
      else if (k === 'a') answer(p.id, q.id, v, true);
    }
  });

  drawLobby();
  vn.ready();
}
