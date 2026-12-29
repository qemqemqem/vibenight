// Liars' Ball on a phone: draws whatever the big screen's latest state for this player says (stage.js, snapshot()).
import vnc from '/sdk/controller.js';
import { mask } from './heads.js';

document.body.insertAdjacentHTML('afterbegin', '<div id="timer"><i></i></div><div id="view"></div>');
const view = document.getElementById('view'), bar = document.querySelector('#timer i');

let S = { s: 'lobby', of: 0 };
let drawn = '';          // which page is up, so a state that changes nothing doesn't wipe a half-typed lie
let deadline = 0;        // when the time runs out, on this phone's clock
let sent = null;         // { f, v, at }: a lie on its way, until the big screen says it has it (or won't have it)
let picked = null;       // { f, k, at }: the same for a pick
let idea = -1;           // which of the big screen's suggestions was last asked for
let touched = false;     // has typed since the page was drawn
let engaged = false;     // playing lately, so not idle while the masks come off
let planSent = '';

const h = (tag, cls = '', ...kids) => { const e = document.createElement(tag); if (cls) e.className = cls; e.append(...kids); return e; };
const fmt = n => Math.round(n ?? 0).toLocaleString('en-US');
const ordinal = n => { const v = n % 100; return n + (['th', 'st', 'nd', 'rd'][(v - 20) % 10] ?? ['th', 'st', 'nd', 'rd'][v] ?? 'th'); };
const times = n => ['', 'once', 'twice'][n] ?? `${n} times`;
const people = n => `${n} ${n === 1 ? 'person' : 'people'}`;
const names = list => (list.length > 4 ? `${list.slice(0, 3).join(', ')} and ${list.length - 3} more` : list.length > 1 ? `${list.slice(0, -1).join(', ')} and ${list.at(-1)}` : list[0]);
const swash = (text, cls = '') => h('div', `swash big pop ${cls} ${String(text).length > 13 ? 'long' : ''}`, text);
const mid = (...kids) => h('div', 'mid', ...kids);
const sentence = (f, cls = '', fill = null) => h('div', `fact ${cls}`, `${f.before} `, fill === null ? h('span', 'hole') : h('span', 'gold', fill), f.after);
const masked = () => { const d = h('div'); d.innerHTML = mask(); return d; };
const standing = () => `${fmt(S.total)} points${S.of > 1 ? `, ${ordinal(S.rank)} of ${S.of}` : ''}`;

// ---- writing ------------------------------------------------------------------------------
let draftTimer = 0;
function draft(v) {
  engaged = true;
  clearTimeout(draftTimer);
  const f = S.fact.id;
  draftTimer = setTimeout(() => vnc.send({ t: 'draft', f, v }), 200);
}
function tell(v) {
  if (!v.trim() || S.s !== 'write') return;
  clearTimeout(draftTimer);
  engaged = true;
  sent = { f: S.fact.id, v, at: performance.now() };
  vnc.send({ t: 'write', f: sent.f, v });
  vnc.vibrate(30);
  document.activeElement?.blur();
  draw();
}

function writer() {
  const box = h('textarea'), send = h('button', 'send', 'Tell this lie'), another = h('button', 'idea', 'Write one for me');
  box.maxLength = 45;
  box.placeholder = 'Something false but believable';
  box.value = S.draft;
  for (const [k, v] of Object.entries({ autocapitalize: 'none', autocomplete: 'off', spellcheck: 'true', enterkeyhint: 'send', 'aria-label': 'Your lie' })) box.setAttribute(k, v);
  const refresh = () => { send.disabled = !box.value.trim(); };
  box.addEventListener('fill', refresh);
  box.addEventListener('input', () => { touched = true; box.value = box.value.replace(/\n/g, ' '); refresh(); view.querySelector('.refused').textContent = ''; draft(box.value); });
  box.addEventListener('keydown', e => { if (e.key === 'Enter') { e.preventDefault(); tell(box.value); } });
  send.addEventListener('click', () => tell(box.value));
  another.addEventListener('click', () => {
    touched = true;
    idea++;
    box.value = S.ideas[idea % S.ideas.length];
    another.textContent = 'Another one';
    view.querySelector('.refused').textContent = '';
    refresh();
    draft(box.value);
  });
  refresh();
  return [sentence(S.fact), box, h('div', 'refused'), h('div', 'row', another, send), h('div', 'soft', 'Finish the sentence with a lie. You score for everyone who believes it.')];
}

// ---- picking --------------------------------------------------------------------------------
const myPick = () => (picked?.f === S.fact.id ? picked.k : S.pick);
function ballot() {
  const list = h('div', 'lines');
  S.lines.forEach((text, k) => {
    const b = h('button', myPick() === k ? 'on' : '', text);
    if (k === S.own) { b.disabled = true; b.append(h('small', '', 'Your own lie')); }
    b.addEventListener('click', () => {
      engaged = true;
      picked = { f: S.fact.id, k, at: performance.now() };
      vnc.send({ t: 'pick', f: picked.f, v: text });
      vnc.vibrate(20);
      for (const x of list.children) x.classList.toggle('on', x === b);
      view.querySelector('.hint').textContent = 'Got it. You can still change your mind.';
    });
    list.append(b);
  });
  return [sentence(S.fact, 'small'), h('div', 'hint', myPick() === null ? 'Which one is true?' : 'Got it. You can still change your mind.'), list];
}

function result() {
  const r = S.res, out = [];
  if (r.found) out.push(swash('You found it!', 'gold'), h('div', '', '1,000 points for the truth.'));
  else if (r.fell) out.push(swash('You were fooled'), h('div', '', r.fell.by.length ? `“${r.fell.text}” was ${names(r.fell.by)}’s lie.` : `We made up “${r.fell.text}”.`));
  else out.push(swash('The truth is out'));
  if (r.victims.length) out.push(h('div', 'gold', `Your lie fooled ${names(r.victims)}: ${fmt(r.fooled)} points${r.shared.length ? `, shared with ${names(r.shared)}, who told the same lie` : ''}.`));
  return [mid(...out, sentence(S.fact, 'small', S.fact.truth), h('div', 'soft', S.fact.detail), h('div', '', standing()))];
}

function sum() {
  const t = h('table', 'sum'), row = (cls, what, note, n) => t.append(h('tr', cls, h('td', '', what, note ? h('small', '', note) : ''), h('td', '', fmt(n))));
  const { found, nFound, fooled, nFooled } = S.sum;
  row('', 'Finding the truth', nFound ? `You got it right ${times(nFound)}` : 'Not this time', found);
  row('', 'Fooling people', nFooled ? `Your lies fooled ${people(nFooled)}` : 'Nobody believed your lies', fooled);
  row('total', 'Total', '', S.total);
  return [mid(swash(S.of > 1 ? `${ordinal(S.rank)} of ${S.of}` : 'Your points'), t)];
}

// ---- the page ----------------------------------------------------------------------------------
function page() {
  switch (S.s) {
    case 'lobby': return [mid(masked(), swash('You’re in!'), h('div', '', 'You’ll get a strange but true sentence with a piece missing. Fill it with a lie that people will believe.'))];
    case 'write':
      if (!S.fact) return [mid(masked(), swash('You’re in!'), h('div', '', 'The others are finishing their lies. You’re in for the next part: finding the truth.'))];
      if (S.mine !== null || sent?.f === S.fact.id) return [mid(h('div', '', 'You’re telling them'), sentence(S.fact, '', S.mine ?? sent.v), h('div', 'soft', 'Keep a straight face.'))];
      return writer();
    case 'judging': return [mid(masked(), swash('Masks on'), h('div', '', 'The lies are in. Find the truth.'))];
    case 'ballot': return ballot();
    case 'reveal': return [mid(masked(), swash('Masks off'), h('div', '', S.pick === null ? 'Watch the big screen.' : `You picked “${S.lines[S.pick]}”.`))];
    case 'result': return result();
    case 'winner': return [mid(masked(), swash(S.rank === 1 && S.total ? 'The best liar is you!' : 'The best liar is…'), h('div', '', S.rank === 1 && S.total ? standing() : 'Watch the big screen.'))];
    case 'board': return sum();
    default: throw new Error(`unknown screen ${S.s}`);
  }
}

function draw() {
  // While someone writes or picks, only something new may redraw the page.
  const typing = S.s === 'write' && S.fact && S.mine === null && sent?.f !== S.fact.id;
  const now = typing ? `write ${S.fact.id}` : S.s === 'ballot' ? `ballot ${S.fact.id} ${S.own}` : JSON.stringify([{ ...S, ends: 0, plan: 0, draft: 0, refused: 0, of: S.s === 'write' ? 0 : S.of }, sent?.v]);
  if (now !== drawn) {
    if (typing) { idea = -1; touched = false; }
    drawn = now;
    view.replaceChildren(...page());
    view.scrollTop = 0;
  }
  // After a reload, what was typed comes back from the big screen, a moment after the page does.
  const box = typing && view.querySelector('textarea');
  if (box && !box.value && !touched && S.draft) { box.value = S.draft; box.dispatchEvent(new Event('fill')); }
  if (typing && S.refused) {
    view.querySelector('.refused').textContent = `“${S.refused}” is too close to the truth! Keep it to yourself, and write something else.`;
  }
}

vnc.onState(s => {
  if (!s?.s) return;
  S = s;
  if (S.ends !== undefined) deadline = performance.now() + S.ends;
  if (S.s === 'write' && sent && S.refused !== null && sent.f === S.fact?.id) { S.draft = sent.v; sent = null; }   // turned down: back to the box
  if (S.s === 'winner') engaged = false;
  // Pass the first screen's list of facts on to any other screen showing this game.
  const plan = S.plan?.join();
  if (plan && plan !== planSent) { planSent = plan; vnc.send({ t: 'plan', ids: S.plan }); }
  draw();
});
vnc.onReady(() => vnc.send({ t: 'hello' }));

setInterval(() => { if (engaged) vnc.alive(); }, 3000);
// Something lost to a dropped connection is sent again until the big screen has it (it ignores repeats).
setInterval(() => {
  const now = performance.now();
  if (S.s === 'write' && S.fact && sent?.f === S.fact.id && S.mine === null && now - sent.at > 1500) { sent.at = now; vnc.send({ t: 'write', f: sent.f, v: sent.v }); }
  if (S.s === 'ballot' && picked?.f === S.fact.id && S.pick !== picked.k && now - picked.at > 1500) { picked.at = now; vnc.send({ t: 'pick', f: picked.f, v: S.lines[picked.k] }); }
}, 500);

(function tick() {
  requestAnimationFrame(tick);
  const on = S.s === 'ballot' || (S.s === 'write' && S.fact);
  bar.style.transform = `scaleX(${on ? Math.max(0, Math.min(1, (deadline - performance.now()) / S.win)) : 0})`;
})();

draw();
