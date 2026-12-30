// Tomorrow's Headlines on a phone: draws whatever the big screen's latest state for this player says (stage.js, snapshot()).
import vnc from '/sdk/controller.js';
import { clean, poster } from './game.js';
import { PAPERS, TOSS } from './look.js';
import { pigeon } from './pigeon.js';
import { city } from './city.js';

document.body.insertAdjacentHTML('afterbegin', '<div id="timer"><i></i></div><div id="view"></div><div id="perch"><div id="town"></div><div id="me"></div></div><div id="tray" class="off"></div>');
const view = document.getElementById('view'), bar = document.querySelector('#timer i'), tray = document.getElementById('tray');

let S = { s: 'lobby', of: 0, jobs: [] };
let drawn = '';          // which page is up, so a state that changes nothing doesn't wipe a half-typed line
let deadline = 0;        // when the time runs out, on this phone's clock
const sent = new Map();  // page id → { v, at }: a line on its way, until the big screen says it has it
let picked = null;       // { p, k, v, at }: the same for a vote
let redo = null;         // the page id of a line that's being changed
let idea = -1, touched = false, engaged = false, planSent = '';

const h = (tag, cls = '', ...kids) => { const e = document.createElement(tag); if (cls) e.className = cls; e.append(...kids); return e; };
const fmt = n => Math.round(n ?? 0).toLocaleString('en-US');
const ordinal = n => { const v = n % 100; return n + (['th', 'st', 'nd', 'rd'][(v - 20) % 10] ?? ['th', 'st', 'nd', 'rd'][v] ?? 'th'); };
const plural = (n, word) => `${fmt(n)} ${word}${n === 1 ? '' : 's'}`;
const quote = text => (/^[“"].*[”"]$/.test(text) ? text : `“${text}”`);
const mid = (...kids) => h('div', 'mid', ...kids);
const big = text => h('div', `big ${text.length > 16 ? 'long' : ''}`, text);
const standing = () => `${fmt(S.total)} points${S.of > 1 ? `, ${ordinal(S.rank)} of ${S.of}` : ''}`;
/** The headline, its hole empty or filled. */
const headline = (j, fill = '', cls = '') => h('div', `bill ${cls}`, j.before, fill ? h('mark', '', fill) : h('span', 'hole'), j.after);
const button = (cls, text, tap) => { const b = h('button', cls, text); b.addEventListener('click', tap); return b; };

// ---- writing ------------------------------------------------------------------------------
const mine = j => sent.get(j.p)?.v ?? j.mine;
const todo = () => (S.jobs ?? []).find(j => (redo === j.p ? true : mine(j) === null));
let draftTimer = 0;
function draft(p, v) {
  engaged = true;
  clearTimeout(draftTimer);
  draftTimer = setTimeout(() => vnc.send({ t: 'draft', p, v }), 200);
}
function file(j, v) {
  if (!clean(v)) return;
  clearTimeout(draftTimer);
  engaged = true;
  redo = null;
  sent.set(j.p, { v: clean(v), at: performance.now() });
  vnc.send({ t: 'file', p: j.p, v });
  vnc.vibrate(30);
  document.activeElement?.blur();
  draw();
}

function writer(j) {
  const box = h('textarea'), send = button('send', 'File it', () => file(j, box.value)), top = h('div');
  const many = S.jobs.length > 1, preview = () => top.replaceChildren(headline(j, box.value.trim()));
  box.maxLength = 60;
  box.placeholder = 'Fill the hole';
  box.value = (redo === j.p ? mine(j) : j.draft) ?? '';
  for (const [k, v] of Object.entries({ autocapitalize: 'none', autocomplete: 'off', spellcheck: 'true', enterkeyhint: 'send', 'aria-label': 'Your part of the headline' })) box.setAttribute(k, v);
  const refresh = () => { send.disabled = !clean(box.value); preview(); };
  const borrow = button('idea', 'Borrow one', () => {
    touched = true;
    idea++;
    const { ideas } = S.jobs.find(x => x.p === j.p) ?? j;      // the latest list: others may have borrowed some
    box.value = ideas[idea % ideas.length];
    borrow.textContent = 'Another one';
    note.textContent = 'Borrowed lines earn half. Change it and it’s all yours.';
    refresh();
    draft(j.p, box.value);
  });
  const note = h('div', 'soft', S.s === 'write' ? 'No right answer. Make the room laugh.' : 'You’re just in time: this story hasn’t run yet.');
  box.addEventListener('fill', refresh);
  box.addEventListener('input', () => { touched = true; if (box.value.includes('\n')) box.value = box.value.replace(/\n/g, ' '); refresh(); draft(j.p, box.value); });
  box.addEventListener('keydown', e => { if (e.key === 'Enter') { e.preventDefault(); file(j, box.value); } });
  refresh();
  const typist = h('div', 'typist');
  typist.innerHTML = pigeon({ mood: 'type', holds: 'writer' });
  return [h('div', 'section', many ? `${j.section}, ${S.jobs.indexOf(j) + 1} of ${S.jobs.length}` : j.section), h('div', 'desk', typist, top), box, h('div', 'row', borrow, send), note];
}
function filed() {
  return [mid(big('Filed!'), ...S.jobs.map(j => {
    const b = headline(j, mine(j));
    return h('div', 'mine', b, button('idea', 'Change it', () => { redo = j.p; draw(); }));
  }), h('div', 'soft', 'It runs when everyone’s in.'))];
}

// ---- voting --------------------------------------------------------------------------------
const myPick = () => (picked?.p === S.page.p ? picked.k : S.pick);
function ballot() {
  const { final } = S.page, list = h('div', 'lines'), hint = h('div', 'hint', final ? 'Pick the front page of the year' : 'Which one would you buy?');
  S.lines.forEach((l, k) => {
    const b = h('button', myPick() === k ? 'on' : '');
    b.style.setProperty('--bg', PAPERS[l.paper].bg);
    b.append(h('small', '', l.own ? 'Yours. Nice try.' : PAPERS[l.paper].name), final ? h('span', '', l.before, h('b', '', l.text), l.after) : h('b', '', poster(l.text)));
    b.disabled = l.own;
    b.addEventListener('click', () => {
      engaged = true;
      picked = { p: S.page.p, k, v: l.text, at: performance.now() };
      vnc.send({ t: 'pick', p: picked.p, k, v: l.text });
      vnc.vibrate(20);
      for (const x of list.children) x.classList.toggle('on', x === b);
      hint.textContent = 'Sold! Tap another to switch.';
      list.classList.add('done');
      showTray();
    });
    list.append(b);
  });
  if (myPick() !== null) { list.classList.add('done'); hint.textContent = 'Sold! Tap another to switch.'; }
  return [final ? '' : headline(S.page, '', 'small'), hint, list];
}

function result() {
  const r = S.res, out = [];
  if (r) {
    out.push(big(r.sweep && !S.page.final ? 'Sold out!' : r.votes ? `${plural(r.votes, 'vote')}` : 'No sale'));
    out.push(h('div', '', r.sweep && !S.page.final ? `Every vote was for ${quote(r.text)}, so it’s double points: ${fmt(r.points)}.` : r.votes ? `${fmt(r.points)} points for ${quote(r.text)}${r.best ? ', the best seller' : ''}.` : `Nobody bought ${quote(r.text)}. Ahead of its time.`));
    if (r.borrowed && r.votes) out.push(h('div', 'soft', 'Half points, since you borrowed it.'));
  }
  if (S.liked) out.push(...(r ? [] : [big('Sold')]), h('div', '', S.liked.house ? `${quote(S.liked.text)} was ours. Thank you.` : `You bought ${S.liked.by}’s ${quote(S.liked.text)}.`));
  if (!out.length) out.push(big('The papers are in'));
  return [mid(...out, h('div', 'soft', standing()))];
}

function sum() {
  const t = h('table', 'sum'), row = (cls, what, note, n) => t.append(h('tr', cls, h('td', '', what, note ? h('small', '', note) : ''), h('td', '', fmt(n))));
  const { votes, nVotes, soldOut, nSoldOut, front, nFront } = S.sum;
  row('', 'Votes', nVotes ? `${plural(nVotes, 'person').replace('persons', 'people')} bought your lines` : 'Nobody was ready for your work', votes);
  row('', 'Sold out', nSoldOut ? `You took every vote ${nSoldOut === 1 ? 'once' : nSoldOut === 2 ? 'twice' : `${nSoldOut} times`}` : 'For taking every vote on a story', soldOut);
  row('', 'Front page', nFront ? `${plural(nFront, 'vote')} for page one` : 'Votes in the final', front);
  row('total', 'Total', '', S.total);
  return [mid(big(S.of > 1 ? `${ordinal(S.rank)} of ${S.of}` : 'Your points'), t)];
}

// ---- the page ----------------------------------------------------------------------------------
const voting = () => S.s === 'vote' && !!S.lines;
/** What to show now: a vote comes first, then a headline that still needs finishing. */
function which() {
  if (voting() && myPick() === null) return 'ballot';
  if (todo() && !['front', 'board'].includes(S.s)) return 'writer';
  if (voting()) return 'ballot';
  if (S.s === 'write' && S.jobs.length) return 'filed';
  return S.s;
}
function page(now) {
  switch (now) {
    case 'ballot': return ballot();
    case 'writer': return writer(todo());
    case 'filed': return filed();
    case 'result': return result();
    case 'board': return S.sum ? sum() : [mid(big('Thanks for reading'))];
    case 'lobby': return [mid(big('You’re hired'), h('div', '', 'You write headlines for December 2027. You’ll get one with a hole in it. Fill the hole with something funny.'))];
    case 'write': return [mid(big('You’re hired'), h('div', '', 'The others are on deadline. You vote on their work first, then you write.'))];
    case 'show': return [mid(big(S.page.on ? 'One of these is yours' : 'Read all about it'), h('div', '', S.page.on ? 'Act natural.' : S.page.final ? 'The best sellers of the night, one more time.' : 'The rival versions are going up on the stand. You vote next.'))];
    case 'vote': return [mid(big('One of these is yours'), h('div', '', 'The room is voting. Act natural.'))];
    case 'count': return [mid(big('Counting'), h('div', '', 'Watch the stand.'))];
    case 'front': return [mid(big(S.front.mine ? 'You made the front page!' : 'Front page of the year'), headline(S.front, S.front.text), h('div', '', `By ${S.front.mine ? 'you' : S.front.name}`))];
    default: throw new Error(`unknown screen ${now}`);
  }
}

// ---- you, in the flock -----------------------------------------------------------------------------
/** How your pigeon takes it, or null on a page that needs the room. */
function mood(now) {
  switch (now) {
    case 'ballot': case 'writer': return null;
    case 'filed': return { mood: 'proud', holds: 'copy' };
    case 'result': return S.res ? { mood: S.res.votes ? 'proud' : 'sad', hat: 'press' } : { mood: S.liked ? 'proud' : 'idle' };
    case 'board': return S.sum ? { mood: S.total ? (S.rank === 1 ? 'proud' : 'idle') : 'sad', hat: S.rank === 1 && S.total ? 'crown' : '' } : { mood: 'idle' };
    case 'show': return { mood: S.page.on ? 'sly' : 'look' };
    case 'vote': return { mood: 'sly' };
    case 'count': return { mood: 'wow' };
    case 'front': return S.front.mine ? { mood: 'proud', hat: 'press' } : { mood: 'look' };
    default: return { mood: 'proud', hat: 'press' };
  }
}
let posed = '';
function pose(now) {
  const m = mood(now), key = JSON.stringify(m);
  if (key === posed) return;
  posed = key;
  document.getElementById('perch').classList.toggle('off', !m);
  document.getElementById('perch').classList.toggle('low', now === 'filed');
  if (m) document.getElementById('me').innerHTML = pigeon(m);
}
{ let n = 7; document.getElementById('town').innerHTML = city(() => (n = (n * 16807) % 2147483647) / 2147483647); }
vnc.onPlayer(p => document.documentElement.style.setProperty('--c', p.color));

// Something to throw, whenever there's nothing to write or decide.
tray.append(h('p', '', 'Throw something at the stand'));
for (const e of TOSS) tray.append(button('', e, () => {
  engaged = true;
  if (performance.now() - (tray.at ?? 0) < 250) return;
  tray.at = performance.now();
  vnc.send({ t: 'toss', e });
  vnc.vibrate(15);
}));
function showTray() {
  const now = which();
  tray.classList.toggle('off', now === 'writer' || ['lobby', 'board'].includes(now) || (now === 'ballot' && myPick() === null));
}

function draw() {
  const now = which(), job = now === 'writer' ? todo() : null;
  // While someone writes or votes, only something new may redraw the page.
  const what = job ? `writer ${job.p} ${redo}` : now === 'ballot' ? `ballot ${S.page.p}` : JSON.stringify([now, { ...S, ends: 0, plan: 0, of: 0, rank: now === 'result' || now === 'board' ? [S.rank, S.of] : 0, jobs: now === 'filed' ? S.jobs.map(j => [j.p, mine(j)]) : 0 }]);
  if (what !== drawn) {
    if (job) { idea = -1; touched = false; }
    drawn = what;
    view.replaceChildren(...page(now));
    view.scrollTop = 0;
    pose(now);
  }
  showTray();
  // After a reload, what was typed comes back from the big screen, a moment after the page does.
  const box = job && view.querySelector('textarea');
  if (box && !box.value && !touched && job.draft) { box.value = job.draft; box.dispatchEvent(new Event('fill')); }
}

vnc.onState(s => {
  if (!s?.s) return;
  S = { jobs: [], ...s };
  if (S.ends !== undefined) deadline = performance.now() + S.ends;
  for (const j of S.jobs) if (sent.get(j.p)?.v === j.mine) sent.delete(j.p);      // it has arrived
  if (redo && !S.jobs.some(j => j.p === redo)) redo = null;
  if (S.s === 'front') engaged = false;
  // Pass the first screen's list of headlines on to any other screen showing this game.
  const plan = S.plan?.join();
  if (plan && plan !== planSent) { planSent = plan; vnc.send({ t: 'plan', ids: S.plan }); }
  draw();
});
vnc.onReady(() => vnc.send({ t: 'hello' }));

setInterval(() => { if (engaged) vnc.alive(); }, 3000);
// Something lost to a dropped connection is sent again until the big screen has it (it ignores repeats).
setInterval(() => {
  const now = performance.now();
  for (const j of S.jobs) { const s = sent.get(j.p); if (s && now - s.at > 1500) { s.at = now; vnc.send({ t: 'file', p: j.p, v: s.v }); } }
  if (voting() && picked?.p === S.page.p && S.pick !== picked.k && now - picked.at > 1500) { picked.at = now; vnc.send({ t: 'pick', p: picked.p, k: picked.k, v: picked.v }); }
}, 500);

(function tick() {
  requestAnimationFrame(tick);
  const on = voting() || (S.s === 'write' && S.jobs.length > 0);
  bar.style.transform = `scaleX(${on ? Math.max(0, Math.min(1, (deadline - performance.now()) / S.win)) : 0})`;
})();

draw();
