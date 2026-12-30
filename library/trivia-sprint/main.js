// Trivia Sprint: a quick-fire multiple-choice quiz for the big screen.
// Phones (controller.html) show the four answers; this page runs the show.
import vn from '/sdk/vibenight.js';
import { BANK, CATEGORIES } from './questions.js';
import * as sfx from './sound.js';

const Q_SECONDS = 18;        // answer window: the questions are hard and long, so people need time to read and think
const PLANNED = 9;           // questions per game; fewer if the engine's clock runs short
const CYCLE = 27;            // rough real seconds one question takes, for that check
const PODIUM_MS = 5500;
const LETTERS = ['A', 'B', 'C', 'D'];
const COLORS = ['#ff6b57', '#22c8b4', '#ffbe2e', '#9d7bff'];
const LIME = '#c8ff3d';
const KUDO_COLORS = ['#c8ff3d', '#ffbe2e', '#4dd8ff', '#ff8fd0', '#3ee6c8'];
const ABORT = Symbol('abort');

const $ = s => document.querySelector(s);
function h(tag, cls = '', text = '') {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  if (text !== '') e.textContent = text;
  return e;
}
const sleep = ms => new Promise(r => setTimeout(r, ms));
// Two random streams. Game decisions (which questions, answer order) use vn.random(), which is the same on every
// projector showing this play, so their copies of the piece ask the same quiz. Looks (streaks, confetti, the lobby
// demo) use `rand`, which they draw from at frame-rate-dependent moments, so it must never feed a decision.
const rand = vn.rng();
const pickOne = (arr, r = rand) => arr[Math.floor(r() * arr.length)];
function shuffle(arr, r = rand) {
  const a = [...arr];
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(r() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}
function ordinal(n) {
  const s = ['th', 'st', 'nd', 'rd'], v = n % 100;
  return n + (s[(v - 20) % 10] || s[v] || s[0]);
}
const fmt = n => Math.round(n).toLocaleString('en-US');
const U = () => Math.min(innerWidth, innerHeight * 16 / 9) / 100;   // 1u in CSS px

let alive = true;          // false once the engine moves on
async function wait(ms) {
  await sleep(ms);
  if (!alive) throw ABORT;
}

// ---- contestants ---------------------------------------------------------------
const roster = new Map();  // id → { id, name, color, score, shown, streak, best, right, gone, pos }
let joinSeq = 0;
const active = () => [...roster.values()].filter(c => !c.gone);
const ranking = () => [...roster.values()].sort((a, b) => (b.score - a.score) || (a.seq - b.seq));
const rankOf = c => 1 + active().filter(o => o.score > c.score).length;
function initial(name) {
  const first = [...(name || '?').trim()][0] ?? '?';
  return first.toUpperCase();
}
function avatar(c) {
  const a = h('span', 'av', initial(c.name));
  a.style.background = c.color;
  return a;
}

// ---- game state ----------------------------------------------------------------
const G = {
  mode: 'lobby',           // lobby | ready | category | question | judging | reveal | podium
  qi: 0, n: PLANNED, final: false,
  q: null,                 // { text, answers[4], correct, cat }
  openAt: 0, endsAt: 0,
  answers: new Map(),      // id → { choice, t }
  results: new Map(),      // id → { ok, pts, bonus, streak, t }
  asked: 0,
  stumper: null,           // the question that beat everyone but one player: { c, of, q }, for a highlight
  ended: false,
};

// What each phone shows: one full snapshot per change, sent as that player's phoneState.
// The server keeps the latest and re-delivers it whenever the controller (re)loads,
// so the phone always renders the current question, never a replayed old one.
function snapshot(id) {
  const c = roster.get(id);
  const s = { s: G.mode, qi: G.qi, n: G.n, final: G.final };
  if (G.q && G.mode !== 'lobby') s.cat = { name: G.q.cat.name, emoji: G.q.cat.emoji, color: G.q.cat.color };
  if (G.mode === 'question' || G.mode === 'judging' || G.mode === 'reveal') {
    s.text = G.q.text;
    s.answers = G.q.answers;
    s.mine = G.answers.get(id)?.choice ?? null;
  }
  if (G.mode === 'question') {
    s.ends = Math.max(0, Math.round(G.endsAt - performance.now()));
    s.win = Q_SECONDS * 1000;
    s.locked = active().filter(x => G.answers.has(x.id)).map(x => ({ n: x.name, c: x.color }));
    s.total = active().length;
  }
  if (G.mode === 'reveal') {
    s.correct = G.q.correct;
    s.res = G.results.get(id) ?? null;
    if (G.q.fact) s.fact = G.q.fact;
    s.links = G.q.links;
  }
  // joined after this question closed: they play from the next one
  if (c?.waitQ === G.qi && (G.mode === 'judging' || G.mode === 'reveal')) s.wait = true;
  if (c) {
    s.score = c.score;
    s.rank = rankOf(c);
    s.of = active().length;
    s.streak = c.streak;
    s.right = c.right;
    s.best = c.best;
    s.asked = G.asked;
  }
  return s;
}
const send = id => { if (roster.has(id)) vn.phoneState(id, snapshot(id)); };
const sendAll = () => { for (const c of active()) send(c.id); };

// Returns false when the pick doesn't count (late, a past question, already answered).
function answer(id, qi, choice) {
  const c = roster.get(id);
  if (!c || c.gone || G.mode !== 'question' || qi !== G.qi || G.answers.has(id)) return false;
  if (!Number.isInteger(choice) || choice < 0 || choice > 3) return false;
  G.answers.set(id, { choice, t: (performance.now() - G.openAt) / 1000 });
  sfx.lock();
  vn.vibrate(id, 25);
  board.lock(id);
  renderLockLine();
  sendAll();
  return true;
}

// ---- questions -----------------------------------------------------------------
// Every category once (in a random order), then extras, never the same category twice in a row.
// No per-browser "recently asked" memory: it made each projector pick a different quiz.
function chooseQuestions(n, r) {
  const byCat = {};
  for (const q of BANK) (byCat[q.c] ??= []).push(q);
  for (const k of Object.keys(byCat)) byCat[k] = shuffle(byCat[k], r);
  const cats = shuffle(Object.keys(byCat), r);
  const order = cats.slice(0, n);
  while (order.length < n) order.push(pickOne(cats.filter(k => k !== order.at(-1) && byCat[k].length > 1), r));
  return order.map(k => byCat[k].shift());
}

function prepare(raw, r = rand) {
  const order = shuffle([0, 1, 2, 3], r);
  return { text: raw.q, answers: order.map(i => raw.a[i]), correct: order.indexOf(0), cat: CATEGORIES[raw.c], fact: raw.f ?? '', links: [raw.s].flat() };
}

// The whole quiz, answer order included, is decided here at load, so every projector's copy asks the same one.
// Picked up front too so the lobby's warm-up questions never spoil the real ones.
const CHOSEN = chooseQuestions(PLANNED, vn.random);
const PLAN = CHOSEN.map(q => prepare(q, vn.random));
const WARMUPS = BANK.filter(q => !CHOSEN.includes(q));

// ---- drawing helpers -----------------------------------------------------------
function tiles(container, q) {
  container.replaceChildren();
  return q.answers.map((text, i) => {
    const t = h('div', 'ans');
    t.style.setProperty('--c', COLORS[i]);
    t.append(h('span', 'ltr', LETTERS[i]), h('span', 'txt', text), h('span', 'picks'));
    container.append(t);
    return t;
  });
}

// Shrink text (font size in u) until it fits its box.
function fit(el, box, maxU, minU, room = 0.92) {
  let size = maxU;
  el.style.fontSize = `calc(var(--u) * ${size})`;
  const limit = () => box.clientHeight * room;
  while (el.scrollHeight > limit() && size > minU) {
    size -= 0.1;
    el.style.fontSize = `calc(var(--u) * ${size.toFixed(2)})`;
  }
}

function fitTiles(list, maxU, minU) {
  for (const t of list) fit(t.querySelector('.txt'), t, maxU, minU, 0.86);
}

function setCat(color) { document.documentElement.style.setProperty('--cat', color); }

function restart(el, cls) {
  el.classList.remove(cls);
  void el.offsetWidth;
  el.classList.add(cls);
}

function stamp(text) {
  const s = $('#stamp');
  s.textContent = text;
  restart(s, 'show');
}

// ---- lobby (attract mode) ------------------------------------------------------
function renderLobbyPlayers() {
  const chips = $('#l-chips');
  const list = active();
  $('#l-count').textContent = list.length ? `${list.length} / 12` : '';
  chips.replaceChildren();
  if (!list.length) { chips.append(h('div', 'empty', 'Tap Join on your phone to take a lane…')); return; }
  for (const c of list) {
    const chip = h('span', 'chip');
    chip.append(avatar(c), document.createTextNode(c.name));
    chips.append(chip);
  }
}

async function lobbyDemo() {
  const box = $('.l-demo');
  while (G.mode === 'lobby' && alive) {
    const q = prepare(pickOne(WARMUPS));
    $('#demo-cat').textContent = `${q.cat.emoji} ${q.cat.name}`;
    $('#demo-q').textContent = q.text;
    const list = tiles($('#demo-answers'), q);
    box.classList.remove('swap');
    fit($('#demo-q'), $('#demo-q'), 2.2, 1.5, 1);
    fitTiles(list, 1.5, 1.0);
    await sleep(3800);
    if (G.mode !== 'lobby') return;
    list.forEach((t, i) => t.classList.add(i === q.correct ? 'right' : 'dim'));
    await sleep(2600);
    box.classList.add('swap');
    await sleep(400);
  }
}

// ---- standings -----------------------------------------------------------------
const ROW_U = 3.25;
const board = {
  rows: new Map(),   // id → { el, rk, sc, st, tag, mv, nm }
  sync() {
    for (const [id, r] of this.rows) if (!roster.has(id)) { r.el.remove(); this.rows.delete(id); }
    for (const c of roster.values()) {
      let r = this.rows.get(c.id);
      if (!r) {
        const el = h('div', 'row');
        r = { el, rk: h('span', 'rk'), av: avatar(c), nm: h('span', 'nm', c.name), st: h('span', 'st'), tag: h('span', 'tag'), mv: h('span', 'mv'), sc: h('span', 'sc', '0') };
        el.append(r.rk, r.av, r.nm, r.st, r.tag, r.sc, r.mv);
        el.style.transform = `translateY(calc(var(--u) * ${c.pos * ROW_U}))`;
        $('#rows').append(el);
        this.rows.set(c.id, r);
      }
      r.nm.textContent = c.name;
      r.av.style.background = c.color;
      r.av.textContent = initial(c.name);
      r.el.classList.toggle('gone', c.gone);
    }
    this.place(false);
  },
  place(showMoves) {
    const ranked = ranking();
    ranked.forEach((c, i) => {
      const r = this.rows.get(c.id);
      if (!r) return;
      if (showMoves && i !== c.pos) {
        r.mv.textContent = i < c.pos ? '▲' : '▼';
        r.mv.className = `mv ${i < c.pos ? 'up' : 'down'}`;
      }
      c.pos = i;
      r.el.style.transform = `translateY(calc(var(--u) * ${i * ROW_U}))`;
      r.rk.textContent = c.gone ? '' : rankOf(c);
      r.st.textContent = c.streak >= 2 ? `🔥${c.streak}` : '';
      r.el.classList.toggle('lead', i === 0 && c.score > 0 && active().length > 1);
    });
  },
  lock(id) {
    const r = this.rows.get(id);
    if (!r) return;
    r.tag.className = 'tag lock';
    r.tag.textContent = '🔒';
    r.el.classList.add('locked');
  },
  clearTags() {
    for (const r of this.rows.values()) {
      r.tag.className = 'tag';
      r.tag.textContent = '';
      r.mv.textContent = '';
      r.el.classList.remove('locked');
    }
  },
  results() {
    for (const [id, res] of G.results) {
      const r = this.rows.get(id);
      if (!r) continue;
      r.el.classList.remove('locked');
      if (res.ok) { r.tag.className = 'tag gain'; r.tag.textContent = `+${fmt(res.pts)}`; }
      else { r.tag.className = 'tag miss'; r.tag.textContent = res.ok === false ? '✗' : '⌛'; }
    }
  },
  tick(dt) {
    for (const c of roster.values()) {
      if (c.shown === c.score) continue;
      c.shown += (c.score - c.shown) * Math.min(1, dt * 3.2);
      if (Math.abs(c.score - c.shown) < 2) c.shown = c.score;
      const r = this.rows.get(c.id);
      if (r) r.sc.textContent = fmt(c.shown);
    }
  },
};

function renderLockLine() {
  const el = $('#lockline');
  el.replaceChildren();
  if (G.mode !== 'question' && G.mode !== 'judging') return;
  const act = active();
  const locked = act.filter(c => G.answers.has(c.id));
  el.append(h('span', '', `🔒 ${locked.length}/${act.length} locked in`));
  for (const c of locked) el.append(avatar(c));
}

function renderCount() {
  const el = $('#qcount');
  el.replaceChildren();
  if (G.final) el.append(h('span', 'fin', 'Final question'));
  else if (G.qi) {
    el.append('Question ', h('b', '', String(G.qi)), ` / ${G.n}`);
  }
}

// ---- the show ------------------------------------------------------------------
async function getReady() {
  G.mode = 'ready';
  sendAll();
  $('#lobby').classList.add('hidden');
  $('#game').classList.remove('hidden');
  $('#timer').classList.add('off');
  setCat(LIME);
  $('#qcat').textContent = `${active().length} contestant${active().length === 1 ? '' : 's'}`;
  $('#qtext').textContent = 'On your marks…';
  $('#answers').replaceChildren();
  board.sync();
  for (const n of ['3', '2', '1']) {
    stamp(n);
    sfx.count(false);
    await wait(800);
  }
  stamp('Go!');
  sfx.count(true);
  await wait(600);
}

async function categoryFlash() {
  G.mode = 'category';
  sendAll();
  const q = G.q;
  setCat(q.cat.color);
  renderCount();
  const f = $('#flash');
  f.querySelector('.f-num').textContent = G.final ? 'Final question' : `Question ${G.qi} of ${G.n}`;
  f.querySelector('.f-emoji').textContent = q.cat.emoji;
  f.querySelector('.f-name').textContent = q.cat.name;
  f.querySelector('.f-extra').textContent = G.final ? '⚡ Double points ⚡' : '';
  $('#game').classList.add('between');
  $('#kudos').replaceChildren();
  f.classList.remove('hidden');
  restart(f, 'go');
  sfx.whoosh();
  await wait(1900);
  f.classList.add('hidden');
}

async function ask() {
  const q = G.q;
  G.answers = new Map();
  G.results = new Map();
  board.clearTags();
  $('#qcat').textContent = `${q.cat.emoji} ${q.cat.name}${G.final ? ' · double points' : ''}`;
  $('#qtext').textContent = q.text;
  const card = $('#qcard');
  card.classList.remove('hush');
  $('#fact').classList.remove('show');
  const list = tiles($('#answers'), q);
  $('#game').classList.remove('between');
  restart(card, 'pop');
  restart($('#answers'), 'pop');
  fit($('#qtext'), card, 3.0, 1.8, 0.7);
  fitTiles(list, 1.9, 1.2);
  $('#timer').classList.remove('off', 'hurry');
  G.mode = 'question';
  G.openAt = performance.now();
  G.endsAt = G.openAt + Q_SECONDS * 1000;
  renderLockLine();
  sendAll();
  // People read and think in silence for a while, which the engine would count towards its 20 s idle end (and warn
  // about at 12 s). The quiz ends itself after a question nobody answers, so hold the engine's idle clock off while
  // the question is up: once now and once halfway.
  vn.busy();
  let busyAgain = true;
  let lastSec = Q_SECONDS + 1;
  let allAt = 0;
  for (;;) {
    await wait(50);
    const now = performance.now();
    const left = (G.endsAt - now) / 1000;
    if (busyAgain && left < Q_SECONDS / 2) { busyAgain = false; vn.busy(); }
    const sec = Math.ceil(left);
    if (sec < lastSec && sec > 0) { lastSec = sec; sfx.tick(sec <= 3); }
    const act = active();
    if (act.length && act.every(c => G.answers.has(c.id))) {
      allAt ||= now;
      if (now - allAt > 700) return 'all';
    }
    if (left <= 0) return 'time';
  }
}

function score(c) {
  const a = G.answers.get(c.id);
  const before = c.streak;
  if (!a || a.choice !== G.q.correct) {
    c.streak = 0;
    return { ok: a ? false : null, pts: 0, broke: before, t: a?.t ?? null };
  }
  c.streak++;
  c.best = Math.max(c.best, c.streak);
  c.right++;
  const speed = Math.max(0, 1 - a.t / Q_SECONDS);
  const bonus = Math.min(4, c.streak - 1) * 100;
  let pts = 500 + Math.round((speed * 500) / 10) * 10 + bonus;
  if (G.final) pts *= 2;
  c.score += pts;
  return { ok: true, pts, bonus: G.final ? bonus * 2 : bonus, streak: c.streak, t: a.t };
}

async function reveal(how) {
  const q = G.q;
  G.mode = 'judging';
  sendAll();
  $('#timer').classList.add('off');
  if (!active().some(c => G.answers.has(c.id))) {
    // Nobody answered: the engine is about to end the game for inactivity, so wrap up with the standings first.
    stamp("Time's up!");
    sfx.wrong();
    await wait(900);
    return false;
  }
  stamp(how === 'all' ? 'All locked in!' : "Time's up!");
  sfx.suspense();
  await wait(1100);

  const act = active().filter(c => c.waitQ !== G.qi);   // not anyone who joined after the answers closed
  const leaderBefore = act.length > 1 ? ranking().find(c => !c.gone && c.score > 0)?.id : null;
  const posBefore = new Map(ranking().map((c, i) => [c.id, i]));
  for (const c of act) G.results.set(c.id, score(c));
  G.asked++;
  G.mode = 'reveal';

  const list = [...$('#answers').children];
  list.forEach((t, i) => t.classList.add(i === q.correct ? 'right' : 'dim'));
  const byTime = act.filter(c => G.answers.has(c.id)).sort((a, b) => G.answers.get(a.id).t - G.answers.get(b.id).t);
  const perTile = [0, 0, 0, 0];
  byTime.forEach((c, k) => {
    const choice = G.answers.get(c.id).choice;
    if (++perTile[choice] > 9) return;
    const av = avatar(c);
    av.style.animationDelay = `${0.2 + k * 0.06}s`;
    list[choice].querySelector('.picks').append(av);
  });
  $('#qcard').classList.add('hush');
  $('#lockline').replaceChildren();
  const fact = $('#fact');
  fact.textContent = q.fact ? `💡 ${q.fact}` : '';
  if (q.fact) {
    fact.classList.add('show');
    fit(fact, fact, 1.45, 1.1, 1);
  }
  vn.source([q.text, q.answers[q.correct], q.fact], q.links);
  const right = byTime.filter(c => G.results.get(c.id).ok);
  if (right.length === 1 && byTime.length >= 3 && byTime.length >= (G.stumper?.of ?? 0)) G.stumper = { c: right[0], of: byTime.length, q };
  if (right.length) {
    sfx.correct();
    const r = list[q.correct].getBoundingClientRect();
    burst(r.left + r.width / 2, r.top + r.height / 2, 40 + right.length * 12);
  } else {
    sfx.wrong();
  }
  for (const c of act) vn.vibrate(c.id, G.results.get(c.id).ok ? 60 : 180);
  board.results();
  sendAll();

  await wait(350);
  const kudos = kudosFor(act, byTime, right, leaderBefore, posBefore);
  kudos.forEach((k, i) => {
    const el = h('div', 'kudo', k.t);
    el.style.setProperty('--k', k.k ?? KUDO_COLORS[i % KUDO_COLORS.length]);
    el.style.animationDelay = `${i * 0.5}s`;
    $('#kudos').append(el);
  });
  await wait(1000);
  board.place(true);
  await wait(Math.max(q.fact ? 3800 : 2600, 900 + kudos.length * 500));   // a little longer when there's a fact to read
  for (const el of $('#kudos').children) el.classList.add('bye');
  await wait(350);
  return true;
}

function kudosFor(act, answered, right, leaderBefore, posBefore) {
  const out = [];
  const multi = act.length > 1;
  const name = c => c.name.length > 16 ? `${c.name.slice(0, 15)}…` : c.name;
  if (multi && right.length === act.length) out.push({ t: '🎉 Everyone got it!', k: LIME });
  else if (multi && right.length === 1 && answered.length > 1) out.push({ t: `🧠 Only ${name(right[0])} got it!`, k: '#ffbe2e' });
  else if (!right.length) out.push({ t: multi ? '😱 Nobody got it!' : '😬 Not this time!', k: '#ff8f7d' });

  if (right.length) {
    const f = right[0];
    const t = G.results.get(f.id).t.toFixed(1);
    if (multi && right.length > 1) out.push({ t: `⚡ Fastest finger: ${name(f)} (${t}s)`, k: '#4dd8ff' });
    else if (!multi && +t < 4) out.push({ t: `⚡ ${t}s. Lightning!`, k: '#4dd8ff' });
  }

  const leader = multi ? ranking().find(c => !c.gone && c.score > 0) : null;
  if (leader && leader.id !== leaderBefore && G.asked > 1) out.push({ t: `👑 ${name(leader)} takes the lead!`, k: '#ffbe2e' });

  const streakers = right.filter(c => c.streak >= 3).sort((a, b) => b.streak - a.streak).slice(0, 2);
  for (const c of streakers) {
    const s = c.streak;
    const t = s >= 7 ? `☄️ ${name(c)}: ${s} in a row. Legendary!`
      : s >= 5 ? `🔥🔥 ${name(c)}: ${s} in a row!`
      : `🔥 ${name(c)}: ${s} in a row!`;
    out.push({ t: multi ? t : t.replace(`${name(c)}: `, ''), k: '#ff8fd0' });
  }

  const broke = act.filter(c => (G.results.get(c.id).broke ?? 0) >= 3).sort((a, b) => G.results.get(b.id).broke - G.results.get(a.id).broke)[0];
  if (broke) out.push({ t: `💔 ${multi ? `${name(broke)}'s` : 'Your'} ${G.results.get(broke.id).broke}-streak is over`, k: '#ff8f7d' });

  if (multi && act.length >= 4) {
    const ranked = ranking().filter(c => !c.gone);
    const climber = ranked.find((c, i) => (posBefore.get(c.id) ?? i) - i >= 2);
    if (climber) out.push({ t: `🚀 ${name(climber)} climbs to ${ordinal(rankOf(climber))}!`, k: '#3ee6c8' });
  }

  if (G.final && right.length) {
    const top = [...right].sort((a, b) => G.results.get(b.id).pts - G.results.get(a.id).pts)[0];
    out.push({ t: `💥 Double points: ${multi ? `${name(top)} ` : ''}+${fmt(G.results.get(top.id).pts)}`, k: LIME });
  }
  return out.slice(0, 4);
}

async function podium({ quiet = false } = {}) {
  G.mode = 'podium';
  $('#podium .p-title').textContent = quiet ? 'The room went quiet · final standings' : 'Final standings';
  sendAll();
  vn.busy();   // a scoreboard nobody presses anything on: show it before the engine's idle end can cut in
  $('#game').classList.add('hidden');
  const ranked = ranking().filter(c => !c.gone);
  const steps = $('#podium .steps');
  const rest = $('#podium .rest');
  steps.replaceChildren();
  rest.replaceChildren();
  const order = [1, 0, 2].filter(i => ranked[i]);
  for (const i of order) {
    const c = ranked[i];
    const place = rankOf(c);
    const step = h('div', `step p${i + 1}`);
    const who = h('div', 'who');
    who.append(avatar(c), h('div', 'n', c.name), h('div', 's', `${fmt(c.score)} pts`));
    const block = h('div', 'block', String(place));
    block.style.setProperty('--c', i === 0 ? LIME : i === 1 ? '#e8e4ff' : '#ffbe2e');
    step.append(who, block);
    steps.append(step);
  }
  for (const c of ranked.slice(3)) {
    const chip = h('span', 'chip');
    chip.append(avatar(c), document.createTextNode(`${ordinal(rankOf(c))} ${c.name} · ${fmt(c.score)}`));
    rest.append(chip);
  }
  $('#podium').classList.remove('hidden');
  sfx.fanfare();
  rain(quiet ? 60 : 160);
  await wait(quiet ? 2200 : PODIUM_MS);
  finish(quiet);
}

function finish(quiet = false) {
  if (G.ended) return;
  G.ended = true;
  const ranked = ranking().filter(c => !c.gone);
  const top = ranked[0];
  // party points in proportion to the winner's score, so a close quiz stays close; never less than 10 for playing
  const scores = ranked.slice(0, 16).map(c => ({ id: c.id, name: c.name, score: c.score, color: c.color, points: Math.max(10, Math.round(100 * c.score / Math.max(1, top.score))) }));
  if (!top) { vn.end({ message: 'Everyone sprinted off before the finish!' }); return; }
  const tied = ranked.filter(c => c.score === top.score);
  if (top.score <= 0) { vn.end({ message: 'The questions win this time. Rematch?', scores }); return; }
  const winner = tied.map(c => c.name).join(' & ').slice(0, 40);
  const message = quiet ? `Stopped after ${G.asked} question${G.asked === 1 ? '' : 's'}: the room went quiet`
    : tied.length > 1 ? `A dead heat at ${fmt(top.score)} points!`
    : `${top.right} of ${G.asked} right · best streak ${top.best}`;
  highlights(ranked);
  vn.end({ winner, message, scores });
}

// The best one or two moments of the quiz, for a later show to call back to.
function highlights(ranked) {
  const [a, b] = ranked;
  const out = [];
  const perfect = G.asked >= 5 && ranked.find(c => c.right === G.asked);
  if (perfect) out.push([`${perfect.name} got all ${G.asked} questions right in a brutally hard trivia quiz`, [perfect], '🧠', true]);
  if (b && G.asked >= 3 && a.score - b.score <= 150) {
    out.push([a.score === b.score ? `${a.name} and ${b.name} tied for first at trivia, on exactly ${fmt(a.score)} points each`
      : `${a.name} beat ${b.name} at trivia by just ${a.score - b.score} points, ${fmt(a.score)} to ${fmt(b.score)}`, [a, b], '🏁']);
  }
  if (G.stumper) {
    const { c, of, q } = G.stumper, ans = q.answers[q.correct];
    const full = `Out of ${of} players, only ${c.name} knew this: ${q.text} ${ans}`;
    out.push([full.length <= 140 ? full : `Out of ${of} players, only ${c.name} got a nasty ${q.cat.name} question right. The answer was “${ans}”`, [c], q.cat.emoji]);
  }
  const hot = [...ranked].sort((x, y) => y.best - x.best)[0];
  if (hot !== perfect && hot.best >= 5) out.push([`${hot.name} got ${hot.best} hard trivia questions right in a row`, [hot], '🔥']);
  for (const [text, who, emoji, big] of out.slice(0, 2)) vn.highlight(text, { players: who.map(c => c.id), emoji, big });
}

async function runGame() {
  const qs = PLAN;
  G.n = qs.length;
  await getReady();
  for (let i = 0; i < qs.length; i++) {
    if (i > 0 && !timeFor(1)) break;
    G.qi = i + 1;
    G.q = qs[i];
    G.final = i === qs.length - 1 || !timeFor(2);
    await categoryFlash();
    const how = await ask();
    if (!(await reveal(how))) return podium({ quiet: true });
    if (G.final) break;
  }
  await podium();
}

// Is there time on the engine's clock for k more questions and the podium?
function timeFor(k) {
  const left = vn.timeLeft();
  return !Number.isFinite(left) || left > k * CYCLE + PODIUM_MS / 1000 + 4;
}

let started = false;
vn.onStart(() => {
  if (started) return;
  started = true;
  runGame().catch(e => { if (e !== ABORT) throw e; });
});

vn.onEnd(() => {
  alive = false;
  sfx.stopAll();
});

// ---- background: slanted speed streaks + confetti --------------------------------
const bg = vn.canvas({ background: '#0d0a24' });
const streakColors = ['200,255,61', '255,107,87', '157,123,255', '77,216,255'];
function newStreak(anywhere) {
  return {
    x: anywhere ? rand() * 1.2 : 1.05 + rand() * 0.3, y: rand() * 1.1, len: 0.04 + rand() * 0.16, w: 1 + rand() * 2.5,
    v: 0.05 + rand() * 0.16, a: 0.05 + rand() * 0.12, c: pickOne(streakColors),
  };
}
const streaks = Array.from({ length: 28 }, () => newStreak(true));
const confetti = [];
let speed = 0.6;
const timerEl = $('#timer'), timerFill = $('#timer .fill'), timerSecs = $('#timer .secs');

function burst(x, y, n) {
  const u = U();
  for (let i = 0; i < n; i++) {
    const a = rand() * Math.PI * 2;
    const v = (8 + rand() * 30) * u;
    confetti.push({ x, y, vx: Math.cos(a) * v, vy: Math.sin(a) * v - 18 * u, rot: rand() * 6, vr: (rand() - 0.5) * 12,
      w: (0.4 + rand() * 0.5) * u, h: (0.7 + rand() * 0.7) * u, c: pickOne([...COLORS, LIME, '#ffffff']), life: 2 + rand() * 1.2 });
  }
}
function rain(n) {
  const u = U();
  for (let i = 0; i < n; i++) {
    confetti.push({ x: rand() * innerWidth, y: -rand() * innerHeight * 0.8, vx: (rand() - 0.5) * 6 * u, vy: (4 + rand() * 8) * u,
      rot: rand() * 6, vr: (rand() - 0.5) * 10, w: (0.4 + rand() * 0.5) * u, h: (0.7 + rand() * 0.7) * u,
      c: pickOne([...COLORS, LIME, '#ffffff']), life: 6 + rand() * 3 });
  }
}

vn.loop(dt => {
  const { ctx, width: W, height: H } = bg;
  const g = ctx.createLinearGradient(0, 0, W, H);
  g.addColorStop(0, '#110b30');
  g.addColorStop(1, '#260d40');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, W, H);

  // the clock speeds the streaks up
  let target = 0.6;
  if (G.mode === 'question') {
    const left = Math.max(0, (G.endsAt - performance.now()) / 1000);
    target = 1 + 3 * (1 - left / Q_SECONDS);
    timerFill.style.transform = `scaleX(${(left / Q_SECONDS).toFixed(4)})`;
    const secs = String(Math.ceil(left));
    if (timerSecs.textContent !== secs) timerSecs.textContent = secs;
    timerEl.classList.toggle('hurry', left <= 3.5);
  } else if (G.mode === 'category') target = 5;
  speed += (target - speed) * Math.min(1, dt * 3);

  ctx.lineCap = 'round';
  for (const s of streaks) {
    s.x -= s.v * speed * dt;
    if (s.x + s.len < -0.05) Object.assign(s, newStreak(false));
    const x = s.x * W, y = s.y * H, l = s.len * W;
    ctx.strokeStyle = `rgba(${s.c},${s.a})`;
    ctx.lineWidth = s.w;
    ctx.beginPath();
    ctx.moveTo(x, y);
    ctx.lineTo(x + l, y - l * 0.32);
    ctx.stroke();
  }

  const u = U();
  for (let i = confetti.length - 1; i >= 0; i--) {
    const p = confetti[i];
    p.life -= dt;
    if (p.life <= 0 || p.y > H + 50) { confetti.splice(i, 1); continue; }
    p.vy = Math.min(p.vy + 30 * u * dt, 16 * u);
    p.vx *= 1 - dt * 1.2;
    p.x += p.vx * dt;
    p.y += p.vy * dt;
    p.rot += p.vr * dt;
    ctx.save();
    ctx.translate(p.x, p.y);
    ctx.rotate(p.rot);
    ctx.globalAlpha = Math.min(1, p.life);
    ctx.fillStyle = p.c;
    ctx.fillRect(-p.w / 2, -p.h / 2, p.w, p.h * Math.abs(Math.cos(p.rot * 1.7)));
    ctx.restore();
  }

  board.tick(dt);
});

// ---- go ---------------------------------------------------------------------------
// Late joiners are welcome: they start on 0 points and answer the question that's up,
// or the next one if this one's answers have closed. Only the podium is too late.
vn.onJoin(p => {
  if (G.mode === 'podium') { vn.phoneState(p.id, { s: 'over' }); return; }
  let c = roster.get(p.id);
  if (c) Object.assign(c, { name: p.name, color: p.color, gone: false });
  else {
    c = { id: p.id, name: p.name, color: p.color, score: 0, shown: 0, streak: 0, best: 0, right: 0, gone: false, seq: joinSeq++, pos: roster.size, waitQ: 0 };
    roster.set(p.id, c);
  }
  if ((G.mode === 'judging' || G.mode === 'reveal') && !G.answers.has(p.id)) c.waitQ = G.qi;
  if (G.mode === 'lobby') renderLobbyPlayers();
  sfx.pop();
  board.sync();
  renderLockLine();
  sendAll();   // everyone's "locked in" count includes the newcomer
});

vn.onLeave(p => {
  const c = roster.get(p.id);
  if (!c) return;
  if (G.mode === 'lobby') roster.delete(p.id);
  else c.gone = true;
  renderLobbyPlayers();
  board.sync();
  renderLockLine();
});

const padPrev = new Map();
vn.onInput((p, input) => {
  if (input.type === 'custom') {
    const d = input.data ?? {};
    // A pick that doesn't count (or a resent duplicate) still gets this player's state back, so the phone corrects itself.
    if (d.t === 'pick') { if (!answer(p.id, d.q, d.c)) send(p.id); }
    // The controller (re)loaded: its re-delivered state is current, but its answer clock (`ends`) was stamped when it was sent.
    else if (d.t === 'hello') send(p.id);
  } else if (input.type === 'pad') {
    // Keyboard (standalone: keys 1–4) or a plain buttons pad: buttons 0–3 are A–D.
    const prev = padPrev.get(p.id) ?? [];
    input.buttons.slice(0, 4).forEach((down, i) => { if (down && !prev[i]) answer(p.id, G.qi, i); });
    padPrev.set(p.id, input.buttons);
  }
});

renderLobbyPlayers();
lobbyDemo();
vn.ready();
