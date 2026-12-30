// The NYE quizzes' phone page, for all three games: a year picker, a number pad or a list of options.
// It draws whatever the big screen's latest state for this player says (stage.js, snapshot()).
import vnc from '/sdk/controller.js';
import { lantern, GLOW } from './lantern.js';

document.body.insertAdjacentHTML('afterbegin', `${GLOW}<div id="top"><span></span><b></b></div><div id="view"></div>`);
const view = document.getElementById('view');
const [where, points] = document.getElementById('top').children;

let S = { s: 'lobby', title: document.title };
let drawn = '';          // what's on the page now, so a state that changes nothing doesn't wipe a half-typed number
let deadline = 0;        // when the time runs out, on this phone's clock
let sent = null;         // { q, v, at }: our answer, until the big screen confirms it
let entry = '';          // the number being typed, or the year picked
let engaged = false;     // answering lately, so not idle while a question is revealed
let planSent = '';

const h = (tag, cls = '', ...kids) => {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  e.append(...kids);
  return e;
};
const fmt = n => Math.round(n ?? 0).toLocaleString('en-US');
const ordinal = n => { const v = n % 100; return n + (['th', 'st', 'nd', 'rd'][(v - 20) % 10] ?? ['th', 'st', 'nd', 'rd'][v] ?? 'th'); };
const shown = (q, v) => (q.kind === 'choice' ? q.options[v] : q.kind === 'year' ? String(v) : `${q.prefix}${v.toLocaleString('en-US', { maximumFractionDigits: 6 })}${q.unit === '%' ? '%' : ''}`);
const mine = () => S.mine ?? (S.s === 'question' && sent?.q === S.q.id ? sent.v : null);

function key(label, press, cls = '') {
  const b = h('button', `key ${cls}`, ...[label].flat());
  b.addEventListener('pointerdown', e => { e.preventDefault(); press(b); });
  b.addEventListener('keydown', e => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); press(b); } });
  return b;
}

function submit(v) {
  if (S.s !== 'question' || mine() !== null) return;
  sent = { q: S.q.id, v, at: performance.now() };
  engaged = true;
  vnc.send({ t: 'lock', q: sent.q, v });
  vnc.vibrate(30);
  draw();
}
const draft = v => { engaged = true; vnc.send({ t: 'draft', q: S.q.id, v }); };

// ---- answering ----------------------------------------------------------------------
function sendButton() {
  const b = h('button', 'send');
  const value = () => (entry === '' || entry === '.' ? null : Number(entry));
  b.refresh = () => { b.disabled = value() === null; b.textContent = value() === null ? 'Submit' : `Submit ${shown(S.q, value())}`; };
  b.addEventListener('click', () => { if (value() !== null) submit(value()); });
  b.refresh();
  return b;
}

function yearPicker(q) {
  const send = sendButton(), span = q.hi - q.lo + 1;
  const grid = (cls, from, to) => {
    const g = h('div', `keys ${cls}`);
    for (let y = from; y <= to; y++) {
      g.append(key(String(y), b => {
        entry = String(y);
        for (const k of g.children) k.classList.toggle('on', k === b);
        send.refresh();
        draft(y);
      }, entry === String(y) ? 'on' : ''));
    }
    return g;
  };
  if (span <= 25) return [grid(span <= 10 ? 'y10' : 'y25', q.lo, q.hi), send];
  // a hundred years: the decade first, then the year
  const decades = h('div', 'keys decades');
  let years = h('div', 'note', 'Pick a decade');
  const open = (d, b) => {
    for (const k of decades.children) k.classList.toggle('on', k === b);
    const g = grid('years', Math.max(q.lo, d), Math.min(q.hi, d + 9));
    years.replaceWith(g);
    years = g;
  };
  for (let d = Math.floor(q.lo / 10) * 10; d <= q.hi; d += 10) decades.append(key(`${d}s`, b => open(d, b)));
  if (entry) queueMicrotask(() => { const d = Math.floor(entry / 10) * 10; open(d, decades.children[(d - Math.floor(q.lo / 10) * 10) / 10]); });
  return [decades, years, send];
}

function numberPad(q) {
  const send = sendButton(), box = h('div', 'entry big');
  const refresh = () => {
    const [whole, part] = entry.split('.');
    const text = entry === '' ? '0' : Number(whole || 0).toLocaleString('en-US') + (part === undefined ? '' : `.${part}`);
    box.replaceChildren(h('span', entry === '' ? 'none' : '', `${q.prefix}${text}${q.unit === '%' ? '%' : ''}`), q.unit && q.unit !== '%' ? h('small', '', q.unit) : '');
    send.refresh();
  };
  const press = k => {
    let next = entry;
    if (k === '⌫') next = entry.slice(0, -1);
    else if (k === '.') next = entry.includes('.') ? entry : `${entry || '0'}.`;
    else next = entry === '0' ? k : entry + k;
    if (next.replace('.', '').length > 12 || (q.hi !== null && Number(next) > q.hi)) return;
    entry = next;
    refresh();
    draft(entry === '' ? null : Number(entry));
  };
  const pad = h('div', 'keys pad');
  for (const k of ['1', '2', '3', '4', '5', '6', '7', '8', '9', '.', '0', '⌫']) {
    const b = key(k, () => press(k));
    if (k === '⌫') b.setAttribute('aria-label', 'Delete');
    pad.append(b);
  }
  refresh();
  return [box, pad, send];
}

const optionList = q => [h('div', 'keys picks', ...q.options.map((o, i) => key([h('span', '', 'ABCDEF'[i]), h('span', '', o)], () => submit(i))))];

// ---- the page ---------------------------------------------------------------------------
const mid = (...kids) => h('div', 'mid', ...kids);
/** The player's own lantern, as on the big screen, hanging from the top of the page. */
function me(how) {
  const e = h('div', 'me');
  e.innerHTML = lantern(how);
  return e;
}
const big = (text, cls = '') => h('div', `big pop ${cls} ${String(text).length > 12 ? 'long' : ''}`, text);
const soft = text => h('div', 'soft', text);
const standing = () => `${fmt(S.score)} points${S.score && S.players > 1 ? `, ${ordinal(S.rank)} of ${S.players}` : ''}`;

function page() {
  const q = S.q, v = mine();
  if (S.late && S.s !== 'question') return [mid(me(), big('You’re in!'), h('div', '', 'You can answer the next question.'))];
  switch (S.s) {
    case 'lobby': return [mid(me(), big('You’re in!'))];
    case 'round': return [mid(me(), big(`The last ${S.round} years`))];
    case 'question': {
      if (v !== null) return [mid(me({ mood: 'set' }), h('div', '', 'Your answer'), big(shown(q, v)), soft(`${Math.max(S.in, S.mine === null ? 1 : 0)} of ${S.of} answered`))];
      const text = h('div', 'q', q.text), timer = h('div', 'timer', h('i'));
      return [text, timer, ...(q.kind === 'choice' ? optionList(q) : q.kind === 'year' ? yearPicker(q) : numberPad(q))];
    }
    case 'judging': return [v === null ? mid(me({ mood: 'meh' }), big('Time’s up')) : mid(me({ mood: 'think' }), h('div', '', 'Your answer'), big(shown(q, v)))];
    case 'reveal': {
      const r = S.res, out = [me(!r ? { mood: 'meh' } : !r.pts ? { mood: 'out' } : { mood: r.best ? 'glad' : 'hang', lit: true }), h('div', '', S.lead), big(S.answer)];
      if (!r) return [mid(...out, soft('You didn’t answer.'), h('div', '', standing()), S.fact ? soft(S.fact) : '')];
      const off = q.kind === 'choice' || !r.off ? '' : `, ${q.kind === 'year' ? `${r.off} year${r.off === 1 ? '' : 's'}` : shown({ ...q, kind: 'number' }, +r.off.toPrecision(6))} off`;
      if (!(q.kind === 'choice' && r.best)) out.push(h('div', '', `You said ${shown(q, v)}${off}.`));
      if (q.kind !== 'choice' && r.off === 0) out.push(h('div', 'closest', 'Spot on'));
      else if (q.kind !== 'choice' && r.best && S.players > 1) out.push(h('div', 'closest', 'Closest'));
      return [mid(...out, big(r.pts ? `+${fmt(r.pts)}` : 'No points'), h('div', '', standing()), S.fact ? soft(S.fact) : '')];
    }
    case 'final': return [mid(me({ mood: 'think' }), big('Who won?'))];
    case 'scores': return [mid(me(!S.score ? { mood: 'out' } : { mood: S.rank === 1 ? 'glad' : 'hang', lit: true, crown: S.rank === 1 }), big(!S.score ? 'No points this time' : S.rank === 1 ? 'You win!' : `${ordinal(S.rank)} place`), S.score ? h('div', '', `${fmt(S.score)} points`) : '',
      h('dl', 'parts', ...(S.parts ?? []).flatMap(([name, n]) => [h('dt', '', name), h('dd', '', fmt(n))])))];
    default: throw new Error(`unknown screen ${S.s}`);
  }
}

function draw() {
  where.textContent = S.qi && !['final', 'scores'].includes(S.s) ? `Question ${S.qi} of ${S.n}${S.double ? ', double points' : ''}` : S.title;
  points.textContent = S.score !== undefined && !['lobby', 'final', 'scores'].includes(S.s) ? fmt(S.score) : '';
  // While someone is picking or typing, only a new question may redraw the page.
  const now = S.s === 'question' && mine() === null ? `ask ${S.q.id}` : JSON.stringify([{ ...S, plan: 0, ends: 0 }, mine()]);
  if (now === drawn) return;
  if (S.s === 'question' && !drawn.includes(S.q.id)) entry = S.draft === null ? '' : String(S.draft);
  drawn = now;
  view.replaceChildren(...page());
}

vnc.onState(s => {
  if (!s?.s) return;
  S = s;
  if (S.s === 'question') deadline = performance.now() + S.ends;
  if (S.s === 'final') engaged = false;
  // Pass the first screen's list of questions on to any other screen showing this game.
  const plan = S.qi === 0 ? S.plan?.join() : '';
  if (plan && plan !== planSent) { planSent = plan; vnc.send({ t: 'plan', ids: S.plan }); }
  draw();
});
vnc.onPlayer(p => { if (p?.color) document.documentElement.style.setProperty('--c', p.color); });
vnc.onReady(() => vnc.send({ t: 'hello' }));

setInterval(() => { if (engaged) vnc.alive(); }, 3000);
// An answer lost to a dropped connection is sent again until the big screen has it (it ignores repeats).
setInterval(() => {
  if (S.s !== 'question' || S.mine !== null || sent?.q !== S.q.id || performance.now() - sent.at < 1500) return;
  sent.at = performance.now();
  vnc.send({ t: 'lock', q: sent.q, v: sent.v });
}, 500);

(function tick() {
  requestAnimationFrame(tick);
  const bar = view.querySelector('.timer i');
  if (bar) bar.style.transform = `scaleX(${Math.max(0, Math.min(1, (deadline - performance.now()) / S.win))})`;
})();

draw();
