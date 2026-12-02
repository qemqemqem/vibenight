// Doodle Duel phone page: draw the prompt, then vote. The big screen tells this
// page what to show with vn.toPhone(id, { s: 'lobby' | 'draw' | 'collect' | 'wait' | 'vote' | 'msg', ... }).
import vnc from '/sdk/controller.js';
import { INK, PAPER, ERASER, SIZES, drawDoodle, simplify } from './doodles.js';

const $ = s => document.querySelector(s);
const playId = new URLSearchParams(location.search).get('play') ?? 'local';
const clampInt = v => Math.max(0, Math.min(1000, Math.round(v)));
const RAW_LIMIT = 20000;   // points; simplify() shrinks it before sending

const S = { mode: 'none', round: 0, submitted: 0, endsAt: 0, lastSent: null, voteId: null, pick: null, vote: null, voteEnds: 0 };
let strokes = [];
let live = null;
let color = 0, size = 1;
let inkDirty = false;

function show(id) { for (const v of document.querySelectorAll('.view')) v.hidden = v.id !== id; }

// ---- storage: a reload mid-drawing keeps your strokes -------------------------
const key = r => `doodle-duel:${playId}:${r}`;
function save() { if (S.mode !== 'draw') return; try { sessionStorage.setItem(key(S.round), JSON.stringify(strokes)); } catch { /* private mode */ } }
function load(r) {
  try { const v = JSON.parse(sessionStorage.getItem(key(r)) ?? 'null'); return Array.isArray(v) ? v : null; } catch { return null; }
}

// ---- the drawing pad ------------------------------------------------------------
const pad = $('#pad');
const pctx = pad.getContext('2d');
function fit() {
  if ($('#v-draw').hidden) return;
  const b = $('#board').getBoundingClientRect();
  const side = Math.floor(Math.min(b.width, b.height) - 10);
  if (side < 40) return;
  const dpr = Math.min(3, devicePixelRatio || 1);
  pad.style.width = pad.style.height = `${side}px`;
  pad.width = pad.height = Math.round(side * dpr);
  redraw();
}
new ResizeObserver(fit).observe($('#board'));
function redraw() {
  pctx.setTransform(1, 0, 0, 1, 0, 0);
  pctx.fillStyle = PAPER;
  pctx.fillRect(0, 0, pad.width, pad.height);
  drawDoodle(pctx, live ? [...strokes, live] : strokes, 0, 0, pad.width);
}
function segment(x0, y0, x1, y1) {
  const k = pad.width / 1000;
  pctx.lineCap = 'round';
  pctx.strokeStyle = INK[live[0]];
  pctx.lineWidth = Math.max(1, SIZES[live[1]] * pad.width);
  pctx.beginPath();
  pctx.moveTo(x0 * k, y0 * k);
  pctx.lineTo(x1 * k, y1 * k);
  pctx.stroke();
}
const rawCount = () => strokes.reduce((n, s) => n + (s.length - 2) / 2, 0);
const canDraw = () => S.mode === 'draw' || S.mode === 'practice';

let pid = null;
function pos(e) {
  const r = pad.getBoundingClientRect();
  return [clampInt(((e.clientX - r.left) / r.width) * 1000), clampInt(((e.clientY - r.top) / r.height) * 1000)];
}
pad.addEventListener('pointerdown', e => {
  if (!canDraw() || pid !== null || rawCount() > RAW_LIMIT) return;
  e.preventDefault();
  pid = e.pointerId;
  pad.setPointerCapture(pid);
  const [x, y] = pos(e);
  live = [color, size, x, y];
  segment(x, y, x, y);
});
pad.addEventListener('pointermove', e => {
  if (e.pointerId !== pid || !live) return;
  const evs = e.getCoalescedEvents?.() ?? [e];
  for (const ev of evs.length ? evs : [e]) {
    const [x, y] = pos(ev);
    const lx = live[live.length - 2], ly = live[live.length - 1];
    if (Math.hypot(x - lx, y - ly) < 4) continue;
    live.push(x, y);
    segment(lx, ly, x, y);
  }
});
function endStroke(e) {
  if (e.pointerId !== pid) return;
  pid = null;
  if (!live) return;
  strokes.push(live);
  live = null;
  redraw();
  save();
  inkDirty = true;
}
pad.addEventListener('pointerup', endStroke);
pad.addEventListener('pointercancel', endStroke);

// palette + tools
INK.forEach((col, i) => {
  const b = document.createElement('button');
  b.className = `sw${i === ERASER ? ' eraser' : ''}${i === color ? ' on' : ''}`;
  b.style.background = col;
  b.setAttribute('aria-label', i === ERASER ? 'eraser' : `colour ${i + 1}`);
  b.addEventListener('click', () => {
    color = i;
    for (const s of document.querySelectorAll('.sw')) s.classList.toggle('on', s === b);
    if (i === ERASER && size === 0) setSize(2);
  });
  $('#swatches').append(b);
});
function setSize(n) {
  size = n;
  for (const b of document.querySelectorAll('.size')) b.classList.toggle('on', +b.dataset.size === n);
}
for (const b of document.querySelectorAll('.size')) b.addEventListener('click', () => setSize(+b.dataset.size));
setSize(1);
$('#undo').addEventListener('click', () => {
  if (!canDraw() || !strokes.length) return;
  strokes.pop();
  redraw();
  save();
  inkDirty = true;
});
let clearArmed = 0;
$('#clear').addEventListener('click', () => {
  if (!canDraw()) return;
  if (Date.now() - clearArmed < 2000) {
    strokes = [];
    live = null;
    redraw();
    save();
    inkDirty = true;
    clearArmed = 0;
    $('#clear').textContent = 'Clear';
  } else {
    clearArmed = Date.now();
    $('#clear').textContent = 'Sure?';
    setTimeout(() => { if (Date.now() - clearArmed >= 2000) $('#clear').textContent = 'Clear'; }, 2100);
  }
});
$('#done').addEventListener('click', () => {
  if (S.mode !== 'draw') return;
  if (!strokes.length && !live) {
    const d = $('#done');
    d.textContent = 'Draw first!';
    d.classList.add('nope');
    setTimeout(() => { d.textContent = 'Done!'; d.classList.remove('nope'); }, 1300);
    return;
  }
  submit();
});

function submit() {
  if (live) { strokes.push(live); live = null; }
  const data = simplify(strokes);
  S.submitted = S.round;
  S.lastSent = data;
  vnc.send({ t: 'done', round: S.round, strokes: data });
  vnc.vibrate(30);
  showWait({ big: 'Sent!', text: 'Waiting for the others…' });
}

// ---- views ------------------------------------------------------------------------
function enterPractice(text = 'Doodle anything while everyone joins') {
  $('#prompt').innerHTML = '<small>Warm-up</small>';
  $('#prompt').append(text);
  if (S.mode === 'practice') return;
  S.mode = 'practice';
  strokes = [];
  live = null;
  $('#timer').hidden = true;
  $('#done').hidden = true;
  show('v-draw');
  fit();
}

function enterDraw(d) {
  if (d.round !== S.round) {
    S.round = d.round;
    strokes = load(d.round) ?? [];
    live = null;
  }
  if (S.submitted === d.round) S.submitted = 0;   // the big screen has nothing from us: draw (and send) again
  S.mode = 'draw';
  S.endsAt = Date.now() + (Number(d.left) || 0) * 1000;
  $('#prompt').replaceChildren();
  const tag = document.createElement('small');
  tag.textContent = `Round ${d.round}/${d.rounds} · draw this`;
  $('#prompt').append(tag, String(d.prompt ?? ''));
  $('#timer').hidden = false;
  $('#done').hidden = false;
  show('v-draw');
  fit();
  tickTimer();
}

function collect(d) {
  // Time's up on the big screen: hand in whatever we have.
  if (S.submitted === d.round && S.lastSent) { vnc.send({ t: 'done', round: d.round, strokes: S.lastSent }); return; }
  if (S.round !== d.round) { S.round = d.round; strokes = load(d.round) ?? []; }
  S.mode = 'draw';
  submit();
}

function showWait(d) {
  S.mode = 'wait';
  $('#memoji').textContent = '🖍️';
  $('#mbig').textContent = d.big ?? 'Nice doodle!';
  $('#mtext').textContent = d.text ?? '';
  const mini = $('#mini');
  const art = S.lastSent ?? strokes;
  mini.hidden = !art.length;
  show('v-msg');
  if (art.length) {
    const px = Math.round(mini.getBoundingClientRect().width * Math.min(3, devicePixelRatio || 1)) || 300;
    mini.width = mini.height = px;
    const g = mini.getContext('2d');
    g.fillStyle = PAPER; g.fillRect(0, 0, px, px);
    drawDoodle(g, art, 0, 0, px);
  }
}

function showMsg(d) {
  S.mode = 'msg';
  $('#memoji').textContent = d.emoji ?? '';
  $('#mbig').textContent = d.big ?? '';
  $('#mtext').textContent = d.text ?? '';
  $('#mini').hidden = true;
  show('v-msg');
}

function showVote(d) {
  if (S.voteId !== d.m) { S.voteId = d.m; S.pick = null; }
  if (d.pick === 0 || d.pick === 1) S.pick = d.pick;
  S.mode = 'vote';
  S.vote = d;
  S.voteEnds = Date.now() + (Number(d.left) || 0) * 1000;
  $('#vprompt').replaceChildren();
  const tag = document.createElement('small');
  tag.textContent = 'Which is funnier?';
  $('#vprompt').append(tag, `“${d.prompt ?? ''}”`);
  show('v-vote');
  drawThumbs();
  markPick();
}
function drawThumbs() {
  if (!S.vote || $('#v-vote').hidden) return;
  document.querySelectorAll('.pick').forEach((b, i) => {
    const cv = b.querySelector('canvas');
    const r = b.getBoundingClientRect();
    const side = Math.max(40, Math.floor(Math.min(r.width, r.height) - 20));
    const dpr = Math.min(3, devicePixelRatio || 1);
    cv.style.width = cv.style.height = `${side}px`;
    cv.width = cv.height = Math.round(side * dpr);
    const g = cv.getContext('2d');
    g.fillStyle = PAPER; g.fillRect(0, 0, cv.width, cv.height);
    drawDoodle(g, Array.isArray(i ? S.vote.b : S.vote.a) ? (i ? S.vote.b : S.vote.a) : [], 0, 0, cv.width);
  });
}
new ResizeObserver(drawThumbs).observe($('#picks'));
function markPick() {
  document.querySelectorAll('.pick').forEach(b => b.classList.toggle('on', +b.dataset.pick === S.pick));
  $('#vnote').textContent = S.pick == null ? 'Tap the funnier doodle' : `You picked ${'AB'[S.pick]} · tap the other to change`;
}
for (const b of document.querySelectorAll('.pick')) {
  b.addEventListener('click', () => {
    if (S.mode !== 'vote') return;
    S.pick = +b.dataset.pick;
    markPick();
    vnc.send({ t: 'vote', m: S.voteId, pick: S.pick });
    vnc.vibrate(25);
  });
}

// ---- timers -----------------------------------------------------------------------
function tickTimer() {
  if (S.mode === 'draw') {
    const left = Math.max(0, Math.ceil((S.endsAt - Date.now()) / 1000));
    const t = $('#timer');
    t.textContent = `${Math.floor(left / 60)}:${String(left % 60).padStart(2, '0')}`;
    t.classList.toggle('hurry', left <= 10);
    // Backup in case the big screen's "time's up" message never arrives.
    if (Date.now() > S.endsAt + 2500 && S.submitted !== S.round) submit();
  }
}
setInterval(tickTimer, 250);

// Tell the big screen we're drawing (it shows a wiggling pencil, and it counts as input).
setInterval(() => {
  if (inkDirty && S.mode === 'draw') { inkDirty = false; vnc.send({ t: 'ink' }); }
}, 1200);

// Self-ending games end after 20 s with no input. Waiting for others to draw or
// vote is legitimate, so keep the game alive while this phone is on and open.
setInterval(() => {
  if (document.visibilityState === 'visible' && ['draw', 'wait', 'vote', 'msg'].includes(S.mode)) vnc.alive();
}, 4000);

// ---- messages from the big screen ---------------------------------------------------
vnc.onMessage(d => {
  if (!d || typeof d !== 'object') return;
  if (d.s === 'lobby') enterPractice(d.text);
  else if (d.s === 'draw') enterDraw(d);
  else if (d.s === 'collect') collect(d);
  else if (d.s === 'wait') showWait(d);
  else if (d.s === 'vote') showVote(d);
  else if (d.s === 'msg') showMsg(d);
});
vnc.onReady(({ player }) => {
  if (player?.color) document.documentElement.style.setProperty('--me', player.color);
  vnc.send({ t: 'hi' });   // ask for the current state (in case we reloaded mid-round)
});

// Before the first message (or when opened directly to build it): warm-up pad.
enterPractice();
