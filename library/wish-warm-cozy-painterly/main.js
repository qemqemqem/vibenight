// Fireside Yarns: everyone sits round a campfire; each chapter they pick four words on
// their phones, and the fire tells a tale made of all of them.
import vn from '/sdk/vibenight.js';
import { createScene } from './scene.js';
import * as sfx from './sound.js';
import { Tale, Dealer, makePhrase, handWords, plain, FIRE, CATS, demoLine } from './story.js';

const CHAPTERS = 3;
const PICK_MS = 25000;            // time to choose four words
const GRACE_MS = 3000;            // once everyone has chosen, a moment to change their minds
const FINALE_MS = 9500;
const ROMAN = ['I', 'II', 'III', 'IV', 'V'];
const ABORT = Symbol('abort');

const $ = s => document.querySelector(s);
const h = (tag, cls = '', text = '') => {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  if (text !== '') e.textContent = text;
  return e;
};
const sleep = ms => new Promise(r => setTimeout(r, ms));
let alive = true;
async function wait(ms) {
  await sleep(ms);
  if (!alive) throw ABORT;
}

// ---- the painting -------------------------------------------------------------------------
const c = vn.canvas({ background: '#070a1f', scale: Math.min(1, 1.25 / Math.min(2, devicePixelRatio || 1)) });
const scene = createScene(c, vn);
scene.onLogLand = () => sfx.thump();
scene.onStar = () => sfx.star();
vn.loop((dt, t) => scene.draw(dt, t));

// ---- the tale ----------------------------------------------------------------------------------
// Every choice (who gets which words, which templates) comes from streams seeded by the play,
// so every projector showing this play tells exactly the same tale.
const tale = new Tale(vn.rng((vn.seed ^ 0x7a1e5) >>> 0));
const dealer = new Dealer(vn.rng((vn.seed ^ 0xdea15) >>> 0));
const demoRng = vn.rng((vn.seed ^ 0xd3e0) >>> 0);

const people = new Map();   // id → { id, name, color, seq, hello, gone, hand, picks, words, role, lateFor, lastLog }
let seq = 0;
const G = {
  mode: 'lobby',             // lobby | pick | tell | finale | over
  ch: 0, total: CHAPTERS, title: '', endsAt: 0, deadline: 0,
  line: '',                  // the sentence being told, for the phones
  told: [],                  // every sentence told: { parts, text, react, emoji }
  current: null,
  finale: null,
};

const present = () => [...people.values()].filter(P => !P.gone).sort((a, b) => a.seq - b.seq);
const picksOf = P => CATS.filter(k => Number.isInteger(P.picks?.[k])).length;
// Who we wait for: people whose phone has the controller open. (Bots never pick.)
const waitedFor = () => present().filter(P => P.hello && P.hand);
const readyCount = () => waitedFor().filter(P => picksOf(P) === 4).length;

function addPerson(p) {
  let P = people.get(p.id);
  if (!P) {
    P = { id: p.id, name: p.name, color: p.color, seq: seq++, hello: false, gone: false, hand: null, picks: null, words: null, role: null, lateFor: null, lastLog: 0 };
    people.set(p.id, P);
  }
  P.gone = false;
  P.name = p.name;
  P.color = p.color;
  scene.join(p);
  return P;
}

// ---- what each phone shows ---------------------------------------------------------------
function stateFor(P) {
  const s = { ch: G.ch + 1, of: G.total, title: G.title, role: P.role };
  if (G.mode === 'lobby') return { ...s, s: 'wait' };
  if (G.mode === 'pick') {
    if (!P.hand) return { ...s, s: 'late' };
    return {
      ...s, s: 'pick', hand: handWords(P.hand), mine: P.picks,
      ends: Math.max(0, Math.round(G.endsAt - performance.now())), win: PICK_MS,
      ready: readyCount(), total: waitedFor().length,
    };
  }
  if (G.mode === 'tell') {
    if (P.lateFor === G.ch || !P.words) return { ...s, s: 'late', line: G.line };
    return { ...s, s: 'listen', words: P.words, line: G.line };
  }
  return { ...s, s: 'end', tale: G.finale?.title ?? '', moral: G.finale?.moral ?? '', words: P.words };
}
const send = P => { if (P && !P.gone) vn.phoneState(P.id, stateFor(P)); };
const sendAll = () => { for (const P of present()) send(P); };

// ---- the storyteller's panel ---------------------------------------------------------------
const panel = $('#panel'), kicker = $('#kicker'), heading = $('#heading'), lines = $('#lines'), sub = $('#sub');

async function swapPanel(fn) {
  panel.classList.add('fade');
  await sleep(450);
  fn();
  panel.classList.remove('fade');
}

const short = (s, n) => (s.length > n ? `${s.slice(0, n - 1)}…` : s);

// A sentence becomes inline word units (so punctuation stays with its word); tokens get the
// picker's colour with their name underneath.
function buildLine(parts) {
  const el = h('div', 'line');
  const units = [];
  let unit = null;
  const flush = () => { if (unit) { el.append(unit.el); units.push(unit); unit = null; } };
  const open = () => { unit ??= { el: h('span', 'wd'), toks: [] }; return unit; };
  for (const p of parts) {
    if (typeof p === 'string') {
      for (const bit of p.split(/(\s+)/)) {
        if (!bit) continue;
        if (/^\s+$/.test(bit)) { flush(); el.append(' '); continue; }
        open().el.append(bit);
      }
    } else {
      const u = open();
      const fire = p.by.fire;
      const r = h('span', `tok${p.fill ? ' fill' : ''}${fire ? ' fire' : ''}`);
      r.style.setProperty('--c', p.by.color);
      r.append(p.w);
      r.append(h('span', 'who', fire ? '🔥' : short(p.by.name, 12)));
      u.el.append(r);
      u.toks.push({ el: r, tok: p });
    }
  }
  flush();
  return { el, units };
}

// Older lines shrink and fade; keep the panel clear of the fire.
function trimLines() {
  const limit = innerHeight * 0.47;
  let olds = [...lines.querySelectorAll('.line.old')];
  while (olds.length > 2) { olds.shift().remove(); }
  olds = [...lines.querySelectorAll('.line.old')];
  while (olds.length && panel.getBoundingClientRect().bottom > limit) { olds.shift().remove(); }
}

async function tellSentence(sentence, { onTold } = {}) {
  for (const old of lines.querySelectorAll('.line')) old.classList.add('old');
  const { el, units } = buildLine(sentence.parts);
  lines.append(el);
  trimLines();
  const text = plain(sentence.parts);
  const rec = { parts: sentence.parts, text, react: 0, emoji: {} };
  G.current = rec;
  G.told.push(rec);
  G.line = text;
  sendAll();
  for (const u of units) {
    await wait(100);
    u.el.classList.add('on');
    for (const { el: r, tok } of u.toks) {
      if (tok.by.fire) continue;
      const b = r.getBoundingClientRect();
      scene.credit(tok.by.id, b.left + b.width / 2, b.top + b.height / 2, tok.by.color);
      const P = people.get(tok.by.id);
      sfx.chime(P ? P.seq : 0);
    }
    const last = u.el.textContent.slice(-1);
    if (/[,;:]/.test(last)) await wait(140);
    else if (/[.!?”]/.test(last)) await wait(260);
  }
  onTold?.();
  await wait(Math.min(4800, Math.max(2100, 700 + text.length * 25)));
}

function showLobby() {
  kicker.textContent = 'Gather round';
  heading.textContent = 'Fireside Yarns';
  lines.replaceChildren();
  sub.replaceChildren(
    h('div', 'teaser', `Tonight’s tale concerns ${tale.mystery}.`),
    h('div', 'how', 'Join on your phone. Each chapter, pick four words; the fire weaves everyone’s into one story.'),
  );
}

async function lobbyDemo() {
  showLobby();
  const demo = h('div', 'demo');
  lines.append(demo);
  while (G.mode === 'lobby' && alive) {
    const { el, units } = buildLine(demoLine(demoRng));
    el.classList.add('demo-line');
    demo.replaceChildren(el);
    for (const u of units) { u.el.classList.add('on'); }
    await sleep(7500);
  }
}

function showPick() {
  kicker.textContent = `Chapter ${ROMAN[G.ch]} of ${ROMAN[G.total - 1]}`;
  heading.textContent = G.title;
  lines.replaceChildren();
  const prev = G.told.at(-1);
  if (prev) {
    const { el, units } = buildLine(prev.parts);
    el.classList.add('old', 'prev');
    units.forEach(u => u.el.classList.add('on'));
    lines.append(el);
  }
  sub.replaceChildren(h('div', 'how', 'Pick four words on your phone. The fire is listening…'), h('div', 'count'));
  updateCount();
}

function updateCount() {
  const el = sub.querySelector('.count');
  if (!el || G.mode !== 'pick') return;
  const left = Math.max(0, Math.ceil((G.endsAt - performance.now()) / 1000));
  const w = waitedFor();
  const ready = readyCount();
  const txt = `⏳ ${left}s${w.length ? ` · ${ready} of ${w.length} ready` : ''}`;
  if (el.textContent !== txt) el.textContent = txt;
  el.classList.toggle('hurry', left <= 5);
}

// ---- a chapter ------------------------------------------------------------------------------
async function pickPhase(i) {
  G.ch = i;
  const arc = tale.arcFor(i, G.total);
  G.title = tale.chapterTitle(arc);
  for (const P of present()) {
    P.hand = dealer.hand();
    P.picks = { adj: null, noun: null, verb: null, adv: null };
    P.words = null;
    P.lateFor = null;
    scene.setPicks(P.id, 0, false, true);
  }
  G.endsAt = G.deadline = performance.now() + PICK_MS;
  G.mode = 'pick';
  await swapPanel(showPick);
  scene.showPicks(true);
  sfx.chapter();
  scene.shower(3);
  sendAll();
  vn.busy();
  let busyAgain = true;
  while (performance.now() < G.endsAt) {
    await wait(120);
    const left = G.endsAt - performance.now();
    if (busyAgain && left < PICK_MS / 2) { busyAgain = false; vn.busy(); }
    updateCount();
  }
  // gather everyone's words; the fire fills any gaps from their own lists
  const phrases = [];
  let realPicks = 0;
  for (const P of [...people.values()].sort((a, b) => a.seq - b.seq)) {
    if (!P.hand || (P.gone && !picksOf(P))) continue;
    realPicks += picksOf(P);
    const ph = makePhrase({ id: P.id, name: P.name, color: P.color }, P.hand, P.picks, tale.rng);
    P.words = CATS.map(k => ({ k, w: ph[k].e.w, fill: ph[k].fill }));
    if (!P.role) P.role = `${ph.adj.e.w} ${ph.noun.e.w}`;
    phrases.push(ph);
  }
  while (phrases.length < 2) phrases.push(makePhrase(FIRE, dealer.hand(), null, tale.rng));
  scene.showPicks(false);
  return { phrases, realPicks };
}

async function tellPhase(i, phrases) {
  const ch = tale.chapter(i, G.total, phrases);
  G.mode = 'tell';
  G.line = '';
  await swapPanel(() => {
    kicker.textContent = `Chapter ${ROMAN[i]} · ${G.title}`;
    heading.textContent = '';
    lines.replaceChildren();
    sub.replaceChildren();
  });
  sendAll();
  for (const s of ch.sentences) {
    vn.busy();
    await tellSentence(s);
  }
  await wait(1800);
}

// ---- the end ----------------------------------------------------------------------------------
async function finale(quiet = false) {
  const title = tale.title();
  const moral = tale.moral ?? tale.makeMoral();
  const moralText = plain(moral.parts);
  const best = G.told.filter(s => s.react >= 2).sort((a, b) => b.react - a.react)[0];
  G.finale = { title, moral: moralText };
  G.mode = 'finale';
  await swapPanel(() => {
    kicker.textContent = quiet ? 'The fire finished the tale on its own' : 'The End';
    heading.textContent = title;
    lines.replaceChildren();
    const tellers = present().map(P => P.name);
    const credit = tellers.length ? `Told by ${listNames(tellers)} and the fire` : 'Told by the fire';
    sub.replaceChildren(h('div', 'credits', credit));
    if (best) {
      const top = Object.entries(best.emoji).sort((a, b) => b[1] - a[1])[0]?.[0] ?? '🔥';
      sub.append(h('div', 'fav', `The room’s favourite line ${top}×${best.react}: “${short(best.text, 140)}”`));
    }
  });
  sendAll();
  vn.busy();
  scene.shower(8);
  scene.glowAll();
  sfx.finale();
  await tellSentence(moral);
  vn.busy();
  await wait(Math.max(2500, FINALE_MS - 5000));
  finish(title, moralText);
}

function listNames(names) {
  const n = names.map(s => short(s, 16));
  if (n.length <= 1) return n.join('');
  if (n.length > 6) return `${n.slice(0, 5).join(', ')} and ${n.length - 5} more`;
  return `${n.slice(0, -1).join(', ')}, ${n.at(-1)}`;
}

function finish(title, moralText) {
  if (G.mode === 'over') return;
  G.mode = 'over';
  const message = moralText.length <= 120 ? moralText : short(`“${title}”, a tale told by the fire`, 120);
  const scores = [...people.values()].filter(P => P.role).sort((a, b) => a.seq - b.seq).slice(0, 16)
    .map(P => ({ name: P.name, score: short(P.role, 20), color: P.color }));
  panel.classList.add('closing');
  vn.end(scores.length ? { message, scores } : { message });
}

// Is there time on the engine's clock for k more chapters and the ending?
function estimate() {
  const n = present().length;
  const units = Math.max(2, n - Math.min(Math.floor(n / 2), Math.max(0, n - 4)));
  return PICK_MS / 1000 + (units + 2) * 7.5 + 4;
}
function timeFor(k) {
  const left = vn.timeLeft();
  return !Number.isFinite(left) || left > k * estimate() + FINALE_MS / 1000 + 3;
}

async function runGame() {
  for (let i = 0; i < G.total; i++) {
    if (i > 0 && !timeFor(G.total - i)) {
      if (!timeFor(1)) break;
      G.total = i + 1;              // this chapter becomes the last
    }
    const { phrases, realPicks } = await pickPhase(i);
    await tellPhase(i, phrases);
    if (!realPicks) return finale(true);   // nobody's choosing words: wrap the tale up
  }
  await finale();
}

// ---- engine events ------------------------------------------------------------------------
vn.onJoin(p => {
  const P = addPerson(p);
  if (G.mode === 'pick' && !P.hand) {
    // joined while words are being chosen: they get lists for this chapter right away
    P.hand = dealer.hand();
    P.picks = { adj: null, noun: null, verb: null, adv: null };
    P.words = null;
    scene.setPicks(P.id, 0, false, true);
    sendAll();
  } else if (G.mode === 'tell') {
    P.lateFor = G.ch;   // their words join the next chapter
  }
  send(P);
});

vn.onLeave(p => {
  const P = people.get(p.id);
  if (P) P.gone = true;
  scene.leave(p.id);
  if (G.mode === 'pick') checkAllReady();
});

function checkAllReady() {
  const w = waitedFor();
  if (G.mode !== 'pick' || !w.length) return;
  if (w.every(P => picksOf(P) === 4)) G.endsAt = Math.min(G.endsAt, performance.now() + GRACE_MS);
}

vn.onInput((p, input) => {
  if (input.type !== 'custom') return;
  const d = input.data;
  const P = people.get(p.id) ?? addPerson(p);
  if (!d || typeof d !== 'object') return;
  if (d.t === 'hello') {
    const first = !P.hello;
    P.hello = true;
    // a phone that just arrived mid-chapter gets a fair go at its words, within the chapter's time
    if (first && G.mode === 'pick' && P.hand && picksOf(P) < 4) {
      G.endsAt = Math.max(G.endsAt, Math.min(G.deadline, performance.now() + 15000));
      sendAll();
    } else send(P);
    if (G.mode === 'pick') updateCount();
  } else if (d.t === 'pick') {
    P.hello = true;
    if (G.mode !== 'pick' || d.ch !== G.ch + 1 || !P.hand || !CATS.includes(d.k)) return;
    if (!Number.isInteger(d.i) || d.i < 0 || d.i >= P.hand[d.k].length) return;
    const fresh = P.picks[d.k] == null;
    P.picks[d.k] = d.i;
    const n = picksOf(P);
    scene.setPicks(P.id, n, n === 4, true);
    if (fresh) sfx.tick();
    if (n === 4 && fresh) vn.vibrate(P.id, 40);
    checkAllReady();
    sendAll();
    updateCount();
  } else if (d.t === 'log') {
    const now = performance.now();
    if (now - P.lastLog < 900) return;
    P.lastLog = now;
    scene.tossLog(P.id, P.color);
  }
});

vn.onReact((emoji, name, player) => {
  scene.react(emoji, player);
  if (G.mode === 'tell' && G.current) {
    G.current.react++;
    G.current.emoji[emoji] = (G.current.emoji[emoji] ?? 0) + 1;
  }
});

let started = false;
vn.onStart(() => {
  if (started) return;
  started = true;
  sfx.start(vn);
  runGame().catch(e => { if (e !== ABORT) throw e; });
});

vn.onEnd(() => {
  alive = false;
  sfx.stop();
});

lobbyDemo().catch(() => {});
vn.ready();
