// The NYE quizzes' big screen. Each quiz's index.html calls runQuiz() with its own words and questions.json;
// phone.js is the other half. The ball counts each question down, then lands on the answer.
import vn from '/sdk/vibenight.js';
import { parseBank, choosePlan, shuffled, scoreAll, moments, partyPoints, validAnswer, axisFor, hangTags, format, firstYear, idOf, PARTS, ROUNDS, THIS_YEAR } from './bank.js';
import { makeBall } from './ball.js';
import { loadPhotos, makePrint } from './photos.js';
import { lantern, GLOW } from './lantern.js';
import { scene } from './scene.js';
import * as sfx from './sound.js';

const POLE = { x: 73, top: 5, bottom: 47 };
const LINE = { x: 3.5, y: 29.5, w: 64.5, h: 14.5 };   // as in stage.css
const BALL_R = 2.5;
const BOARD_ROWS = 12, ROW_U = 3.15;
const REVEAL_S = 11.5, FINAL_S = 17;    // rough lengths, to know when the engine's clock is running out
const ABORT = Symbol('abort');

const PAGE = `
<div id="ground"></div><div id="scene"></div>${GLOW}
<div id="app">
  <section id="lobby"><div class="abs big title"></div><div class="abs how"></div><div class="abs who strand"></div></section>
  <section id="round" class="off"><div class="abs label"></div><div class="abs big name"></div><div class="abs note"></div></section>
  <section id="game" class="off">
    <div class="abs" id="head"><span class="big"></span><span class="where"></span><span class="double"></span></div>
    <div class="abs" id="text"><div></div></div>
    <div class="abs off" id="rows"></div>
    <div class="abs off" id="line"></div>
    <div class="abs off" id="hint"></div>
    <div class="abs strand off" id="wait"></div>
    <div class="abs big" id="flag"></div>
    <div class="abs" id="fact"></div>
    <div class="abs" id="board"><div class="bh"></div><div class="rowsbox"></div></div>
  </section>
  <section id="final" class="off"><div class="abs big num"></div><div class="abs big name"></div><div class="abs pts"></div><div class="abs stars"></div></section>
  <section id="scores" class="off"><div class="abs big title">Final scores</div><div class="abs key"></div><div class="abs floor"></div><div class="abs sky"></div></section>
</div>`;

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

function tag(c, value = '') {
  const t = h('span', 'tag');
  t.style.setProperty('--c', c.color);
  t.append(h('span', 'n', c.name));
  if (value !== '') t.append(h('span', 'v', value));
  return t;
}

/** Somebody's lantern (lantern.js), and a change of face for it. */
function light(c, how = {}, cls = '') {
  const el = h('div', `light ${cls}`);
  el.style.setProperty('--c', c.color);
  el.style.setProperty('--d', `${(-rand() * 4).toFixed(2)}s`);
  dress(el, how);
  return el;
}
function dress(el, how) {
  const want = JSON.stringify(how);
  if (!el || el.dataset.how === want) return;
  el.dataset.how = want;
  el.innerHTML = lantern(how);
}
/** A name on a tag, with their lantern at its left end. */
function faced(c, how, value = '') {
  const t = tag(c, value);
  t.classList.add('faced');
  t.prepend(light(c, how));
  return t;
}
/** Strings of lanterns across a box of w × ht u: one string, or two when there are many. */
class Strand {
  /** The string runs on past the box: out of the picture on the left, and `on` u to the right. */
  constructor(box, w, ht, tallest, on = 60) { Object.assign(this, { box, w, ht, tallest, on, els: new Map(), key: '' }); }
  draw(list, how) {
    const n = list.length, rows = n > 13 ? 2 : 1, per = Math.ceil(n / rows) || 1, step = this.w / per, names = n <= 13, text = Math.min(this.ht < 10 ? 1.6 : 1.9, step * 0.27);
    const sag = Math.min(1.5, this.ht * 0.1), tall = Math.min(this.tallest, step * 1.22, this.ht / rows - sag - (names ? text * 1.42 + 0.3 : 0.4)), key = list.map(c => `${c.id}${c.name}${c.color}`).join();
    const place = i => { const row = Math.floor(i / per), many = Math.min(per, n - row * per), f = (i % per + 0.5) / many; return { x: f * this.w, y: row * (this.ht / rows) + 4 * f * (1 - f) * sag }; };
    if (key !== this.key) {
      this.key = key;
      this.box.classList.toggle('crowd', n > 13);
      for (const [id, el] of this.els) if (!list.some(c => c.id === id)) { el.remove(); this.els.delete(id); }
      this.box.querySelector('svg.cord')?.remove();
      const cord = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
      cord.setAttribute('class', 'cord');
      cord.setAttribute('viewBox', `0 0 ${this.w} ${this.ht}`);
      if (n) cord.innerHTML = Array.from({ length: rows }, (_, k) => `<path d="M-60 ${k * this.ht / rows - 3}L0 ${k * this.ht / rows}Q${this.w / 2} ${k * this.ht / rows + sag * 2} ${this.w} ${k * this.ht / rows}L${this.w + this.on} ${k * this.ht / rows - this.on / 20}"/>`).join('');
      this.box.prepend(cord);
      list.forEach((c, i) => {
        let el = this.els.get(c.id);
        if (!el) { el = h('div', 'hung'); el.append(light(c, how(c)), h('span', 'nm')); this.els.set(c.id, el); this.box.append(el); }
        const { x, y } = place(i), nm = el.lastChild;
        el.style.cssText = `--tall: ${u(tall)}; left: ${u(x)}; top: ${u(y)}`;
        nm.textContent = names ? c.name : '';
        nm.style.maxWidth = u(step - 0.4);
        nm.style.setProperty('--c', c.color);
        // A long name gets smaller, and then a second line.
        const wide = () => nm.scrollWidth > nm.clientWidth || nm.scrollHeight > nm.clientHeight + 1;
        nm.classList.remove('two');
        for (let size = text; (nm.style.fontSize = u(size), wide()) && size > text * 0.5; size -= 0.1) if (size < text * 0.75 && c.name.includes(' ')) nm.classList.add('two');
      });
    }
    for (const c of list) dress(this.els.get(c.id).firstChild, how(c));
  }
  clear() { this.key = ''; this.els.clear(); this.box.replaceChildren(); }
}

/** Places for a crowd of lanterns, w wide, in a few rows under the number line: each as near under its own number as there's room. */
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

/** title, how: the lobby's words. count: questions a game. rounds: ask count in each of Which Year's rounds. seconds: to answer each one. */
export async function runQuiz({ title, how, count, seconds, rounds = false }) {
  document.body.insertAdjacentHTML('afterbegin', PAGE);
  $('#scene').innerHTML = scene(document.documentElement.dataset.theme, rand);
  $('#lobby .title').textContent = title;
  $('#lobby .how').textContent = how;
  $('#head .big').textContent = title;
  const [bank] = await Promise.all([
    fetch('./questions.json').then(r => r.json()).then(parseBank),
    document.fonts.load('20px Shrikhand'), document.fonts.load('700 20px Bricolage'),
  ]);
  const ball = makeBall();
  const fitTitle = () => { const t = $('#lobby .title'); for (let size = 9.4; size > 5 && (t.style.fontSize = u(size), t.offsetHeight > 19.2 * px() || t.scrollWidth > t.clientWidth); size -= 0.2); };
  fitTitle();
  // The engine's box at the lower left grows with every few names. In a fuller room the title moves over to the right.
  const makeRoom = r => {
    const lobby = $('#lobby'), was = lobby.classList.contains('full');
    lobby.classList.remove('full');
    const full = !!r?.info && r.info.y < $('#lobby .how').getBoundingClientRect().bottom + px();
    lobby.classList.toggle('full', full);
    if (full === was) return;
    fitTitle();
    ball.to(full ? { x: 92, y: 9.6, r: 5.2 } : { x: 80, y: 14, r: 7 }, 500);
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
    if (G.mode === 'reveal') Object.assign(s, { lead: !q.market ? 'The answer is' : q.kind === 'choice' ? `${q.market}’s favorite is` : `${q.market} says`, answer: answerText(q), fact: q.fact, res: G.results.get(id) ?? null });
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
    drawWait();
    sendSoon(id);
    return true;
  }

  // Everybody hangs under the question while they think, and looks straight ahead once their answer is in.
  const waiting = new Strand($('#wait'), 60, 14, 11, 9);   // the other end is tied to the ball's pole
  const drawWait = () => {
    const late = G.mode === 'question' && G.endsAt - performance.now() < 5200;
    waiting.draw(active(), c => (G.answers.has(c.id) ? { mood: 'set' } : { mood: late ? 'hurry' : 'think' }));
  };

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
          r.face = light(c, { mood: 'hang' });
          r.el.append(r.face, r.n, r.gain, r.s);
          r.el.style.transform = `translateY(${u(Math.min(i, BOARD_ROWS) * ROW_U)})`;
          box.append(r.el);
          this.rows.set(c.id, r);
        }
        r.n.textContent = c.name;
        r.el.style.setProperty('--c', c.color);
        r.el.classList.toggle('gone', c.gone);
        r.el.classList.toggle('in', G.mode === 'question' && G.answers.has(c.id));
        r.face.style.setProperty('--c', c.color);
        dress(r.face, G.mode === 'reveal' ? faceFor(c.id) : G.mode === 'question' ? { mood: G.answers.has(c.id) ? 'set' : 'think' } : { mood: 'hang' });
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
        const cut = () => r.n.scrollWidth > r.n.clientWidth || r.n.scrollHeight > r.n.clientHeight + 1;
        if (!cut()) continue;
        r.n.classList.toggle('two', r.n.textContent.includes(' '));
        for (let size = r.n.textContent.includes(' ') ? 1.3 : 1.7; size > 0.8 && (r.n.style.fontSize = u(size), cut()); size -= 0.1);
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

  /** How somebody takes the answer: lit up if it brought them anything. */
  const faceFor = id => { const r = G.results.get(id); return !r ? { mood: 'meh' } : r.pts > 0 ? { mood: r.best ? 'glad' : 'hang', lit: true } : { mood: 'out' }; };

  /** Fly a tag to where it now sits from where its player was hanging, or from their row in the standings. */
  function flyFromBoard(el, id, delay) {
    const to = el.getBoundingClientRect(), row = (waiting.els.get(id) ?? board.rows.get(id)?.el)?.getBoundingClientRect();
    if (!row) return;
    el.animate([{ transform: `translate(${row.left - to.left}px, ${row.top - to.top}px)`, opacity: 0 }, { opacity: 1, offset: 0.25 }, { transform: 'none' }],
      { duration: 650, delay, easing: 'cubic-bezier(.3,.7,.3,1)', fill: 'backwards' });
  }

  // ---- the ball, confetti and the draw loop ----------------------------------------------------
  const top = vn.canvas({ background: 'transparent' });
  Object.assign(top.canvas.style, { zIndex: 5, pointerEvents: 'none' });
  const PAPER = ['#f6c945', '#fffaf0', '#ff5d7a', '#38c6b0', '#ff9242', '#6fa8ff'];
  const confetti = [];
  function burst(x, y, n, power = 1) {
    for (let i = 0; i < n; i++) {
      const a = rand() * Math.PI * 2, v = (6 + rand() * 26) * power;
      confetti.push({ x, y, vx: Math.cos(a) * v, vy: Math.sin(a) * v - 14 * power, rot: rand() * 6, vr: (rand() - 0.5) * 12, w: 0.4 + rand() * 0.5, h: 0.8 + rand() * 0.9, c: PAPER[(rand() * PAPER.length) | 0], life: 2 + rand() * 1.5 });
    }
  }
  function shower(n) {
    for (let i = 0; i < n; i++) confetti.push({ x: rand() * 100, y: -rand() * 45, vx: (rand() - 0.5) * 5, vy: 4 + rand() * 7, rot: rand() * 6, vr: (rand() - 0.5) * 9, w: 0.5 + rand() * 0.5, h: 0.9 + rand() * 0.9, c: PAPER[(rand() * PAPER.length) | 0], life: 7 + rand() * 4 });
  }

  let lastSecond = 0;
  vn.loop((dt, t) => {
    const { ctx, width: W, height: H } = top;
    ctx.clearRect(0, 0, W, H);
    if (G.mode === 'question') {
      const left = Math.max(0, (G.endsAt - performance.now()) / 1000), sec = Math.ceil(left);
      ball.y = POLE.top + 3.4 + (POLE.bottom - POLE.top - 6.4) * (1 - left / seconds);
      ball.text = String(sec);
      ball.glow = left < 5 ? 0.6 + 0.4 * Math.sin(t * 9) : 0.35;
      if (sec !== lastSecond && sec > 0 && sec <= 5) sfx.tick(sec <= 3);
      if (sec !== lastSecond && sec === 5) drawWait();
      lastSecond = sec;
    }
    const s = px();
    ctx.save();
    ctx.translate((W - 100 * s) / 2, (H - 56.25 * s) / 2);
    ctx.scale(s, s);
    ball.step(dt);
    ball.draw(ctx, t);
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
      ctx.globalAlpha = Math.min(1, p.life);
      ctx.fillStyle = p.c;
      ctx.fillRect(-p.w / 2, -p.h / 2, p.w, p.h * Math.abs(Math.cos(p.rot * 1.7)));
      ctx.restore();
    }
    ctx.restore();
    board.tick(dt);
  });

  // ---- screens -------------------------------------------------------------------------------------
  function show(id) {
    for (const s of document.querySelectorAll('#app > section')) s.classList.toggle('off', s.id !== id);
    $('#scene').classList.toggle('dim', id === 'game' || id === 'scores');
  }

  const lobby = new Strand($('#lobby .who'), 52, 19, 13);
  // More than one string's worth of people hang without their names: the engine's box has everybody's.
  const drawLobby = () => lobby.draw(active(), () => ({ mood: 'hang' }));

  async function roundCard(q) {
    G.mode = 'round';
    const r = ROUNDS.find(x => x.years === q.round);
    $('#round .label').textContent = `Round ${ROUNDS.indexOf(r) + 1} of ${ROUNDS.length}`;
    $('#round .name').textContent = `The last ${r.years} years`;
    $('#round .note').textContent = `${firstYear(r)} to ${THIS_YEAR}`;
    ball.set({ text: '', glow: 0.5 });
    ball.pole = null;
    show('round');
    again($('#round .name'), 'slap');
    ball.to({ x: 84, y: 20, r: 8 }, 600);
    sfx.round();
    sendAll();
    await wait(3000);
  }

  function drawAxis(q, guesses) {
    const line = $('#line'), axis = axisFor(q, guesses);
    axis.at = v => Math.max(0, Math.min(1, (v - axis.lo) / (axis.hi - axis.lo))) * LINE.w;
    line.replaceChildren(h('div', 'bar'));
    for (const v of axis.minor) { const t = h('div', 't'); t.style.left = u(axis.at(v)); line.append(t); }
    for (const v of axis.ticks) { const l = h('div', 'l', format(q, v)); l.style.left = u(axis.at(v)); line.append(l); }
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
        const el = h('div', 'opt');
        el.append(h('div', 'fill'), h('span', 'big ltr', 'ABCDEF'[i]), h('span', 'name', o), h('span', 'picks'), h('span', 'big pct'));
        return el;
      }));
    } else {
      if (q.lo !== null) drawAxis(q);
      $('#hint').textContent = G.qi === 1 ? 'Answer on your phone.' : '';
    }

    $('#wait').classList.remove('off');
    $('#wait').classList.toggle('low', choice);
    waiting.ht = choice ? 8.4 : 14;
    waiting.clear();
    drawWait();
    show('game');
    ball.pole = POLE;
    ball.to({ x: POLE.x, y: POLE.top + 3.4, r: 3.1 }, 450);
    sfx.ask();
    await wait(450);
    ball.set({ x: POLE.x, r: 3.1 });

    G.mode = 'question';
    G.openAt = performance.now();
    G.endsAt = G.openAt + seconds * 1000;
    board.gains();
    board.sync();
    drawWait();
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
    ball.text = '';
    ball.glow = 0.4;
    board.sync();
    sendAll();
    vn.busy();
    const ids = [...G.answers.keys()].filter(id => roster.has(id));
    setTimeout(() => $('#wait').classList.add('off'), 60);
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
    burst(spot.x, spot.y, good ? 70 : 18);
    ball.glow = 1;
    spot.landed();
    for (const c of active()) vn.vibrate(c.id, G.results.get(c.id)?.pts ? 70 : 20);
    board.gains();
    sendAll();
    const fact = $('#fact');
    fact.replaceChildren(q.fact, q.source ? h('span', 'src', `${q.fact ? ' ' : ''}Source: ${q.source}.`) : '');
    fact.classList.add('on');
    await wait(1100);
    board.sync();
    if (!G.print?.ready) { await wait(q.fact ? 4200 : 3400); return; }
    // A look at who picked what, then the photo lands on top of it, and the ball hangs from its corner.
    await wait(q.odds ? 2800 : 1400);
    ball.to({ x: 65.5, y: 7.5, r: 3.4 }, 450);
    $('#game').append(G.print.el);
    sfx.snap();
    await wait(4300);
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
    // A few people hang there themselves. More than fit in two rows are name tags with their lantern on.
    let tags, k = 1, hung, pitch = 7.1, down = 0.9;
    const hang = make => { line.querySelectorAll('.tag, .hung').forEach(e => e.remove()); tags = ids.map(id => { const c = roster.get(id), el = make(c, format(q, G.answers.get(id))); line.append(el); return { id, el, x: axis.at(G.answers.get(id)) }; }); };
    const pack = () => { const s = px(); hung = hangTags(tags.map(t => ({ x: t.x, w: t.el.offsetWidth / s })), LINE.w, 0.5); };
    line.style.setProperty('--k', 1);
    hang((c, v) => { const el = h('div', 'hung'); el.append(light(c, { mood: 'think' }), tag(c, v)); return el; });
    pack();
    if (hung.rows > 2) {
      pitch = 2.75; down = 1.6;
      hang((c, v) => faced(c, { mood: 'think' }, v));
      // As big as they can be with every row under the line.
      for (k = 1.4;; k -= 0.08) {
        line.style.setProperty('--k', k);
        pack();
        if (hung.rows * pitch * k <= LINE.h - 1 || k < 0.5) break;
      }
    }
    // In a crowd those names would be too small to read: only lanterns then, and names for the closest once the answer is out.
    const crowd = hung.rows > 2 && tags.length > 9 && k < 0.85;
    if (crowd) {
      const tall = tags.length > 18 ? 3.5 : 4.3, wide = tall * 0.8;
      k = 1; pitch = tall * 0.94; down = 1.1;
      line.style.setProperty('--k', 1.2);
      hang(c => { const el = h('div', 'hung bare'); el.style.setProperty('--tall', u(tall)); el.append(light(c, { mood: 'think' })); return el; });
      hung = { at: nestle(tags.map(t => t.x), wide, LINE.w, Math.floor((LINE.h - 0.6) / pitch)) };
    }
    tags.forEach((t, i) => {
      const { left, row } = hung.at[i], y = down * k + row * pitch * k;
      Object.assign(t.el.style, { left: u(left), top: u(y), zIndex: 2 });
      t.string = h('div', 'string');
      t.string.style.setProperty('--c', roster.get(t.id).color);
      // from where they guessed to the hook they hang on, which a crowd may have pushed aside
      const across = crowd ? left + t.el.offsetWidth / px() / 2 - t.x : 0, slope = `rotate(${-Math.atan2(across, y + 0.4)}rad)`;
      Object.assign(t.string.style, { left: u(t.x), height: u(Math.hypot(across, y + 0.4)), transform: slope });
      line.append(t.string);
      const delay = i * Math.min(60, 700 / tags.length);
      t.string.animate([{ transform: `${slope} scaleY(0)` }, { transform: slope }], { duration: 200, delay: delay + 550, fill: 'backwards' });
      flyFromBoard(t.el, t.id, delay);
    });

    // The ball looks along the line, then drops on the answer.
    const y = LINE.y - 6.4, at = axis.at(q.answer) + LINE.x;
    await ball.to({ x: LINE.x + LINE.w * 0.92, y, r: BALL_R }, 900);
    if (!alive) throw ABORT;
    ball.pole = null;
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
        Object.assign(flag.style, { left: right ? u(at + 3.6) : 'auto', right: right ? 'auto' : u(100 - at + 3.6) });
        again(flag, 'on');
        for (const l of line.querySelectorAll('.l')) l.style.opacity = 0.35;
        line.classList.add('landed');
        for (const t of tags) {
          dress(t.el.querySelector('.light'), faceFor(t.id));
          if (G.results.get(t.id)?.best) { t.el.classList.add('best'); t.string.classList.add('best'); }
        }
        const best = tags.filter(t => G.results.get(t.id)?.best);
        if (!crowd || best.length > 3) return;
        const names = best.map(t => { const e = faced(roster.get(t.id), { mood: 'glad', lit: true }, format(q, G.answers.get(t.id))); e.classList.add('best'); line.append(e); return e; }), s = px();
        const spots = hangTags(names.map((e, i) => ({ x: best[i].x, w: e.offsetWidth / s })), LINE.w, 0.5);
        const under = Math.min(LINE.h - spots.rows * 3, Math.max(...best.map(t => (t.el.offsetTop + t.el.offsetHeight) / s)) + 0.4);
        names.forEach((e, i) => Object.assign(e.style, { left: u(spots.at[i].left), top: u(under + spots.at[i].row * 3), zIndex: 4 }));
      },
    };
  }

  async function revealChoice(q, ids) {
    const rows = $('#rows'), opts = [...rows.children], right = q.worth.indexOf(1);
    const picks = opts.map(o => o.querySelector('.picks')), tall = opts[0].getBoundingClientRect().height / px();
    const fill = make => { for (const e of picks) e.replaceChildren(); return ids.map(id => { const el = make(roster.get(id)); picks[G.answers.get(id)].append(el); return el; }); };
    const fits = () => picks.every(e => !e.lastChild || e.lastChild.getBoundingClientRect().bottom - e.firstChild.getBoundingClientRect().top < (tall - 0.5) * px());
    let els = fill(c => faced(c, { mood: 'think' })), k = 1.25;
    for (; k > 0.8 && (rows.style.setProperty('--k', k), !fits()); k -= 0.08);
    if (k <= 0.8) {      // a crowd: only their lanterns
      els = fill(c => light(c, { mood: 'think' }, 'bare'));
      for (let size = tall - 0.6; size > 1.6 && (rows.style.setProperty('--tall', u(size)), !fits()); size -= 0.15);
    }
    els.forEach((el, i) => flyFromBoard(el, ids[i], i * Math.min(60, 700 / ids.length)));
    const s = px(), app = $('#app').getBoundingClientRect();
    const spots = opts.map(o => { const b = o.querySelector('.ltr').getBoundingClientRect(); return { x: (b.left + b.width / 2 - app.left) / s, y: (b.top + b.height / 2 - app.top) / s }; });
    const r = Math.min(BALL_R, opts[0].getBoundingClientRect().height / s / 2);
    await ball.to({ ...spots[0], r }, 900);
    if (!alive) throw ABORT;
    ball.pole = null;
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
        opts[right].classList.add('right');
        opts.forEach((o, i) => { for (const el of o.querySelectorAll('.light')) dress(el, i === right ? { mood: 'glad', lit: true } : q.worth[i] > 0 ? { mood: 'hang', lit: true } : { mood: 'out' }); });
        rows.classList.add('landed');
      },
    };
  }

  // Who got how many points, and for what: everybody's lantern goes up on a ribbon, a color for each kind of point.
  const RIBBON = { pick: '#f6c945', close: '#38c6b0', exact: '#ff5d7a', closest: '#8fb4ff' };
  function setSky() {
    const list = active().sort((a, b) => a.seq - b.seq), n = list.length, few = n <= 9, parts = partsOf(list), best = Math.max(1, ...list.map(c => c.score));
    const col = Math.min(12, (few ? 92 : 87) / n), mid = few ? 50 : 53, base = few ? 48.6 : 44.2, tall = Math.min(9, col * 1.2), num = few ? 2.6 : Math.min(2, col / (fmt(best).length * 0.56)), room = base - 13.4 - tall * 1.12 - num * 1.2, box = $('#scores .sky');
    box.classList.toggle('many', !few);
    box.style.setProperty('--tall', u(tall));
    box.style.setProperty('--num', u(num));
    $('#scores .floor').style.top = u(base);
    $('#scores .key').replaceChildren(...parts.map(k => { const e = h('span', k, PARTS[k]), i = h('i'); i.style.background = RIBBON[k]; e.prepend(i); return e; }));
    const lanes = list.map((c, i) => {
      const x = mid - (col * n) / 2 + (i + 0.5) * col, ribbon = h('div', 'ribbon'), rider = h('div', 'rider'), sum = h('b', '', '0'), name = h('div', 'name', c.name), face = light(c, { mood: 'hang' });
      Object.assign(ribbon.style, { left: u(x), top: u(base), width: u(Math.min(2.6, col * 0.34)) });
      Object.assign(rider.style, { left: u(x), top: u(base) });
      Object.assign(name.style, { left: u(x), top: u(base + 0.9), width: u(few ? col - 0.4 : 10.4), fontSize: u(few ? 2.1 : Math.min(1.75, col * 0.5)) });
      rider.append(face, sum);
      return { c, ribbon, rider, sum, name, face, up: 0, points: 0 };
    });
    box.replaceChildren(...lanes.flatMap(l => [l.ribbon, l.name, l.rider]));
    return { lanes, parts, best, room, few, col };
  }
  async function riseUp({ lanes, parts, best, room, few, col }) {
    for (const { name } of lanes) for (let f = few ? 2.1 : Math.min(1.75, col * 0.5); f > 0.95 && (name.scrollWidth > name.clientWidth || name.scrollHeight > name.clientHeight + 1); f -= 0.08) name.style.fontSize = u(f);
    await wait(600);
    for (const k of parts) {
      $(`#scores .key .${k}`).classList.add('on');
      for (const l of lanes) {
        const n = l.c.parts[k] ?? 0;
        if (!n) continue;
        const piece = h('i'), from = l.points, tall = (room * n) / best;
        piece.style.background = RIBBON[k];
        l.ribbon.append(piece);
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
      const won = l.c.score === best;
      dress(l.face, won ? { mood: 'glad', lit: true, crown: true } : l.c.score ? { mood: 'hang', lit: true } : { mood: 'out' });
      l.rider.classList.toggle('first', won);
      l.name.classList.toggle('first', won);
    }
  }

  // The last ball drop of the game picks out the winner, then the scoreboard; the engine's result box follows.
  async function finale() {
    G.mode = 'final';
    sendAll();
    vn.busy();
    const ranked = ranking().filter(c => !c.gone && c.score > 0);
    if (!ranked.length) return finish(ranked);
    show('final');
    const num = $('#final .num');
    ball.set({ text: '', glow: 0.5 });
    await ball.to({ x: 50, y: 5, r: 4 }, 500);
    if (!alive) throw ABORT;
    ball.pole = { x: 50, top: 2, bottom: 48 };
    ball.to({ y: 43.8 }, 3 * 800, 'lin');
    for (const n of ['3', '2', '1']) {
      num.textContent = n;
      again(num, 'slap');
      sfx.count();
      await wait(800);
    }
    num.textContent = '';
    ball.pole = null;
    ball.glow = 1;
    ball.to({ y: 70 }, 450);        // it has done its job: the lanterns light up
    const tied = ranked.filter(c => c.score === ranked[0].score), next = ranked.slice(tied.length, tied.length + 2);
    const n = Math.min(tied.length, 8), stars = $('#final .stars'), tall = Math.min(25, (62 / n) * 1.2);
    const star = (c, x, y, size, how, note) => {
      const el = h('div', 'hung');
      el.style.cssText = `--tall: ${u(size)}; left: ${u(x)}; top: ${u(y)}`;
      el.append(h('div', 'cord'), light(c, how), ...(note ? [tag(c, note)] : []));
      el.style.setProperty('--k', c.name.length > 12 ? 1.2 : 1.5);
      return el;
    };
    stars.replaceChildren(...tied.slice(0, n).map((c, i) => star(c, 50 + (i - (n - 1) / 2) * Math.min(26, 64 / n), 5.2, tall, { mood: 'glad', lit: true, crown: true })),
      ...next.map((c, i) => star(c, i ? 100 - (n > 2 ? 9 : 15) : n > 2 ? 9 : 15, 9 + i * 2.5, n > 2 ? 11 : 15, { mood: 'hang', lit: true }, fmt(c.score))));
    const name = $('#final .name');
    name.textContent = tied.map(c => c.name).join(' & ');
    for (let size = 8.6; size > 4 && (name.style.fontSize = u(size), name.scrollWidth > name.clientWidth); size -= 0.4);
    again(name, 'slap');
    $('#final .pts').textContent = `${fmt(ranked[0].score)} points`;
    burst(50, 20, 140, 1.6);
    shower(150);
    sfx.auldLangSyne();
    await wait(3400);
    G.mode = 'scores';
    for (const p of confetti) p.life = Math.min(p.life, 0.7);   // nothing falls across the numbers
    const sky = setSky();
    show('scores');
    ball.set({ x: 91, y: -5, r: 3 });
    ball.to({ y: 6.4 }, 600);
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
    const tied = ranked.filter(c => c.score === ranked[0].score);
    vn.end({
      winner: tied.map(c => c.name).join(' & ').slice(0, 40),
      message: tied.length > 1 ? `Tied on ${fmt(ranked[0].score)} points` : `${fmt(ranked[0].score)} points from ${plural(G.qi, 'question')}`,
      scores: ranking().filter(c => !c.gone).map(c => ({ id: c.id, name: c.name, score: c.score, color: c.color, points: partyPoints(c.score, ranked[0].score) })),
    });
  }

  // Is there time on the engine's clock for another question after this one?
  const timeForMore = k => vn.timeLeft() > k * (seconds + REVEAL_S) + FINAL_S;

  async function play() {
    G.n = plan.length;
    let round = null, silent = 0;
    for (let i = 0; i < plan.length; i++) {
      if (i > 0 && !timeForMore(1)) break;
      const q = plan[i];
      G.qi = i + 1;
      G.q = q;
      G.double = i === plan.length - 1 || !timeForMore(2);
      if (rounds && q.round !== round) { round = q.round; await roundCard(q); }
      await ask(q);
      silent = G.answers.size ? 0 : silent + 1;
      if (silent === 2) break;   // the room has wandered off
      await reveal(q);
      if (G.double) break;
    }
    await finale();
  }

  // On a machine that can't keep up, the lanterns hang still.
  setInterval(() => document.body.classList.toggle('calm', vn.fps > 0 && vn.fps < 24), 2000);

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
    board.sync();
    if (G.mode === 'question') drawWait();
    sendSoon(p.id);
  });
  vn.onLeave(p => {
    const c = roster.get(p.id);
    if (!c) return;
    if (G.mode === 'lobby') { roster.delete(p.id); board.drop(p.id); } else c.gone = true;
    drawLobby();
    board.sync();
    if (G.mode === 'question') drawWait();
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
