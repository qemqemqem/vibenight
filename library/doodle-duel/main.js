// Doodle Duel: everyone draws a secret prompt on their phone, then the doodles
// face off two at a time and the room votes for the funnier one.
//
// Phases (G.phase): lobby → draw → pencils → (vote → reveal)×duels → scores → … → final
// The phone (controller.html) shows whatever phoneState(id) says, re-sent on every change.
import vn from '/sdk/vibenight.js';
import { PAPER, drawDoodle, houseDoodle, sanitize, simplify, countPoints, THUMB_POINTS } from './doodles.js';
import { PROMPTS, HOUSE_LINES } from './prompts.js';

const c = vn.canvas({ background: '#f2e8d5' });
const ctx = c.ctx;
const rand = vn.rng();
const now = () => performance.now() / 1000;
const TAU = Math.PI * 2;
const clamp = (v, lo = 0, hi = 1) => Math.max(lo, Math.min(hi, v));
const ease = k => 1 - Math.pow(1 - clamp(k), 3);
const pick = a => a[Math.floor(rand() * a.length)];
function shuffle(a) {
  for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(rand() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; }
  return a;
}
const ord = n => `${n}${(n % 100 >= 11 && n % 100 <= 13) ? 'th' : ['th', 'st', 'nd', 'rd'][n % 10] ?? 'th'}`;

// Riso-print palette: warm paper, fluorescent pink, blue, yellow, soft black.
const R = { paper: '#f2e8d5', ink: '#1d1b22', pink: '#ff48b0', blue: '#0078bf', yellow: '#ffe800', green: '#00a95c', dim: '#6d6470' };
const SIDES = [{ label: 'A', color: R.pink }, { label: 'B', color: R.blue }];

const DRAW_SECONDS = 45;
const VOTE_SECONDS = 12;
const SCORES_SECONDS = 6;
const BANNER_SECONDS = 2.6;
const LATE_DRAW_MIN = 10;   // a mid-round joiner still gets a prompt if this much drawing time is left

// ---- players ---------------------------------------------------------------
const roster = new Map();   // id → { id, name, color, score, shown, present, inkAt, doneAt, joinedAt, ... }
function person(p) {
  let r = roster.get(p.id);
  if (!r) {
    r = { id: p.id, name: p.name, color: p.color, score: 0, shown: 0, from: 0, present: true, inkAt: -9, doneAt: 0, joinedAt: now(), y: null };
    roster.set(p.id, r);
  } else {
    Object.assign(r, { name: p.name, color: p.color, present: true });
  }
  return r;
}
const present = () => [...roster.values()].filter(r => r.present);
const ranking = () => [...roster.values()].sort((a, b) => b.score - a.score || a.name.localeCompare(b.name));
const rankOf = id => 1 + [...roster.values()].filter(o => o.score > (roster.get(id)?.score ?? 0)).length;

// ---- game state ------------------------------------------------------------
const G = {
  phase: 'lobby', t0: now(), until: 0,
  round: 0, rounds: 3, lastRound: false,
  deck: shuffle(PROMPTS.slice()),
  pairs: [], assign: new Map(), drawings: new Map(),
  matchups: [], mi: -1, history: [],
  ended: false, fewSince: 0, lastTick: 0,
};
let houseN = 0;

function setPhase(phase, seconds = 0) {
  G.phase = phase;
  G.t0 = now();
  G.until = seconds ? G.t0 + seconds : 0;
}

function nextPrompt() {
  if (!G.deck.length) G.deck = shuffle(PROMPTS.slice());
  return G.deck.pop();
}

function startRound() {
  const ps = shuffle(present());
  if (ps.length < (vn.inEngine ? 2 : 1)) return finish();
  for (const r of roster.values()) r.shown = r.score;
  G.round++;
  G.assign.clear();
  G.drawings.clear();
  G.pairs = [];
  // Two players can't judge their own duel, so each faces a house doodle instead.
  if (ps.length === 2) G.pairs = [{ ids: [ps[0].id] }, { ids: [ps[1].id] }];
  else for (let i = 0; i < ps.length; i += 2) G.pairs.push({ ids: ps.slice(i, i + 2).map(p => p.id) });
  for (const pair of G.pairs) {
    pair.prompt = nextPrompt();
    for (const id of pair.ids) G.assign.set(id, pair);
  }
  setPhase('draw', DRAW_SECONDS);
  G.lastTick = 0;
  sfx.start();
  for (const r of present()) { sendState(r.id); vn.vibrate(r.id, 80); }
}

const allIn = () => [...G.assign.keys()].every(id => G.drawings.has(id) || !roster.get(id)?.present);
const waitingFor = () => [...G.assign.keys()].filter(id => !G.drawings.has(id) && roster.get(id)?.present).length;

function submit(r, d) {
  const open = (G.phase === 'draw' || G.phase === 'pencils') && d.round === G.round && G.assign.has(r.id) && !G.drawings.has(r.id);
  if (!open) return sendState(r.id);
  G.drawings.set(r.id, sanitize(d.strokes));
  r.doneAt = now();
  sfx.ding();
  if (G.phase === 'draw' && allIn()) {
    setPhase('pencils', 3);
    sfx.allDone();
  }
  for (const o of present()) if (G.drawings.has(o.id) || o.id === r.id) sendState(o.id);
}

// Joining mid-game never restarts anything. A newcomer draws in this round if there's
// time (their own prompt, against a house doodle), votes on the duel that's up, and
// otherwise warms up on their phone until the next duel or round picks them up.
function lateArtist(r) {
  if (G.phase !== 'draw' || G.assign.has(r.id) || G.until - now() < LATE_DRAW_MIN) return;
  const pair = { ids: [r.id], prompt: nextPrompt() };
  G.pairs.push(pair);
  G.assign.set(r.id, pair);
  vn.vibrate(r.id, 80);
}
function lateVoter(r) {
  const m = G.matchups[G.mi];
  if (G.phase === 'vote' && m && !m.sides.some(s => s.id === r.id)) m.voters.add(r.id);
}

function side(r, strokes) {
  return { id: r.id, name: r.name, color: r.color, strokes, thumb: simplify(strokes, THUMB_POINTS), key: `p${r.id}.${G.round}`, blank: countPoints(strokes) === 0 };
}
function houseSide() {
  const strokes = houseDoodle(rand);
  return { id: null, name: 'The House', color: R.ink, strokes, thumb: simplify(strokes, THUMB_POINTS), key: `h${++houseN}`, house: true, line: pick(HOUSE_LINES) };
}

function startVoting() {
  G.matchups = [];
  let k = 0;
  for (const pair of G.pairs) {
    const sides = [];
    for (const id of pair.ids) {
      const r = roster.get(id);
      if (G.drawings.has(id)) sides.push(side(r, G.drawings.get(id)));
      else if (r?.present) sides.push(side(r, []));
    }
    if (!sides.length) continue;
    while (sides.length < 2) sides.push(houseSide());
    if (rand() < 0.5) sides.reverse();
    G.matchups.push({ id: `${G.round}.${++k}`, prompt: pair.prompt, sides, voters: new Set(), votes: new Map(), counts: [0, 0], points: [0, 0], winner: -1, fired: new Set() });
  }
  shuffle(G.matchups);
  G.mi = -1;
  nextMatchup();
}

function nextMatchup() {
  G.mi++;
  const m = G.matchups[G.mi];
  if (!m) return showScores();
  const artists = new Set(m.sides.map(s => s.id).filter(Boolean));
  m.voters = new Set(present().filter(r => !artists.has(r.id)).map(r => r.id));
  setPhase('vote', m.voters.size ? VOTE_SECONDS : 4);
  m.t0 = G.t0;
  sfx.whoosh();
  for (const r of present()) { sendState(r.id); if (m.voters.has(r.id)) vn.vibrate(r.id, 40); }
}

function castVote(r, d) {
  const m = G.matchups[G.mi];
  if (G.phase !== 'vote' || !m || d.m !== m.id || !m.voters.has(r.id) || (d.pick !== 0 && d.pick !== 1)) return;
  const first = !m.votes.has(r.id);
  m.votes.set(r.id, d.pick);
  if (first) sfx.tick(true);
  sendState(r.id);
  const all = [...m.voters].every(id => m.votes.has(id) || !roster.get(id)?.present);
  if (all) G.until = Math.min(G.until, Math.max(now() + 0.9, m.t0 + 2.6));
}

// Reveal timeline (seconds after the reveal starts)
const tokenAt = i => 0.45 + i * 0.3;
const namesAt = m => tokenAt(m.order.length) + 0.35;
const winAt = m => namesAt(m) + 0.6;

function reveal() {
  const m = G.matchups[G.mi];
  m.counts = [0, 0];
  m.order = [];
  for (const [vid, p] of m.votes) {
    m.counts[p]++;
    const v = roster.get(vid);
    m.order.push({ pick: p, color: v?.color ?? R.dim, initial: [...(v?.name ?? '?').trim()].slice(0, 2).join('') || '?' });
  }
  shuffle(m.order);
  m.landed = [0, 0];
  const [a, b] = m.counts;
  m.winner = a === b ? (a ? 2 : -1) : (a > b ? 0 : 1);
  m.points = [a * 100, b * 100];
  m.sweep = -1;
  if (m.winner === 0 && b === 0 && a >= 2) { m.points[0] += 100; m.sweep = 0; }
  if (m.winner === 1 && a === 0 && b >= 2) { m.points[1] += 100; m.sweep = 1; }
  m.sides.forEach((s, i) => { const r = s.id && roster.get(s.id); if (r) r.score += m.points[i]; });
  G.history.push(m);
  setPhase('reveal', winAt(m) + 2.8);
  for (const r of present()) sendState(r.id);
}

function moreRounds() {
  const n = present().length;
  if (G.round >= G.rounds || n < 2) return false;
  const need = DRAW_SECONDS + 3 + Math.ceil(n / 2) * (VOTE_SECONDS * 0.7 + 5) + SCORES_SECONDS + 4;
  return vn.timeLeft() > need;
}

function showScores() {
  G.lastRound = !moreRounds();
  for (const r of roster.values()) r.from = r.shown;
  setPhase('scores', SCORES_SECONDS);
  sfx.drumroll();
  for (const r of present()) sendState(r.id);
}

function finish() {
  if (G.ended) return;
  G.ended = true;
  for (const r of roster.values()) r.shown = r.score;
  setPhase('final');
  const ranked = ranking();
  const top = ranked[0];
  const winners = top && top.score > 0 ? ranked.filter(r => r.score === top.score) : [];
  let best = null;
  for (const m of G.history) {
    m.sides.forEach((s, i) => { if (s.id && (!best || m.counts[i] > best.votes)) best = { votes: m.counts[i], prompt: m.prompt, name: s.name, m, i }; });
  }
  const message = winners.length === 0 ? 'Nobody scored. The House wins this one.'
    : best && best.votes > 0 ? `Crowd favourite: “${best.prompt}” by ${best.name}` : 'What a gallery!';
  highlights(best);
  vn.end({
    winner: winners.length ? winners.map(r => r.name).join(' & ').slice(0, 40) : undefined,
    message: message.slice(0, 120),
    // party points in proportion to the votes: by place, one vote could cost half of them
    scores: ranked.map(r => ({ id: r.id, name: r.name, score: r.score, color: r.color, points: Math.max(10, Math.round(100 * r.score / Math.max(1, top.score))) })),
  });
  sfx.fanfare();
  burst(W / 2, H * 0.4, 120);
  for (const r of present()) sendState(r.id);
}

// The room's favourite doodle, and the closest duel, for a later show to call back to.
function highlights(best) {
  const votes = best ? best.m.counts[1 - best.i] : 0;   // the other side's
  const s = best?.m.sides[best.i];
  if (s && best.votes >= 2 && best.votes > votes && !s.blank) {
    vn.highlight(votes ? `${s.name}'s doodle of “${best.prompt}” won the room over, ${best.votes} votes to ${votes}`
      : `Every single vote went to ${s.name}'s doodle of “${best.prompt}”, all ${best.votes} of them`, { players: [s.id], emoji: '🎨', image: prints([s]) });
  }
  const close = G.history.filter(m => m !== best?.m && m.sides.every(o => o.id && !o.blank) && m.counts[0] + m.counts[1] >= 4 && Math.abs(m.counts[0] - m.counts[1]) <= 1)
    .sort((a, b) => b.counts[0] + b.counts[1] - a.counts[0] - a.counts[1])[0];
  if (close) {
    const [a, b] = close.counts[1] > close.counts[0] ? [1, 0] : [0, 1];
    const [x, y] = [close.sides[a], close.sides[b]];
    vn.highlight(close.winner === 2 ? `${x.name} and ${y.name} both drew “${close.prompt}”, and the room split ${close.counts[a]} to ${close.counts[b]}`
      : `${x.name}'s “${close.prompt}” beat ${y.name}'s by a single vote, ${close.counts[a]} to ${close.counts[b]}`, { players: [x.id, y.id], emoji: '⚔️', image: prints([x, y]) });
  }
}

// Doodles side by side on their paper, as a picture.
function prints(sides) {
  const px = 600, cv = document.createElement('canvas');
  cv.width = px * sides.length; cv.height = px;
  const g = cv.getContext('2d');
  sides.forEach((s, i) => {
    g.save();
    g.beginPath(); g.rect(i * px, 0, px, px); g.clip();
    g.fillStyle = PAPER; g.fillRect(i * px, 0, px, px);
    drawDoodle(g, s.strokes, i * px, 0, px);
    g.restore();
    if (i) { g.fillStyle = R.ink; g.fillRect(i * px - 3, 0, 6, px); }
  });
  return cv;
}

// ---- phone state ------------------------------------------------------------
function phoneState(id) {
  const r = roster.get(id);
  if (!r) return { s: 'lobby' };
  const ph = G.phase;
  if (ph === 'lobby') return { s: 'lobby' };
  if (ph === 'final') {
    const rank = rankOf(id);
    return { s: 'msg', emoji: rank === 1 && r.score > 0 ? '🏆' : '🎨', big: rank === 1 && r.score > 0 ? 'You won!' : `${ord(rank)} place`, text: `${r.score} points. Thanks for doodling!` };
  }
  if (ph === 'draw' || ph === 'pencils') {
    const pair = G.assign.get(id);
    if (!pair) return { s: 'lobby', text: "You're in! Warm up here: you'll vote in a moment and draw next round" };
    if (G.drawings.has(id)) {
      const n = waitingFor();
      return { s: 'wait', round: G.round, big: 'Nice doodle!', text: n ? `Waiting for ${n} more artist${n > 1 ? 's' : ''}…` : 'Everyone is done!' };
    }
    if (ph === 'pencils') return { s: 'collect', round: G.round };
    return { s: 'draw', round: G.round, rounds: G.rounds, prompt: pair.prompt, left: Math.max(0, G.until - now()) };
  }
  if (ph === 'vote' || ph === 'reveal') {
    const m = G.matchups[G.mi];
    const mine = m.sides.findIndex(s => s.id === id);
    if (ph === 'vote') {
      if (mine >= 0) return { s: 'msg', emoji: '😇', big: "That's yours!", text: `Your take on “${m.prompt}” is on the big screen. No voting for yourself!` };
      if (m.voters.has(id)) return { s: 'vote', m: m.id, prompt: m.prompt, a: m.sides[0].thumb, b: m.sides[1].thumb, left: Math.max(0, G.until - now()), pick: m.votes.get(id) ?? null };
      return { s: 'msg', emoji: '👀', big: 'Eyes on the screen', text: 'The next duel is coming up' };
    }
    if (mine >= 0) {
      const n = m.counts[mine];
      const won = m.winner === mine;
      return { s: 'msg', emoji: won ? '🎉' : m.winner === 2 ? '🤝' : '🫠', big: won ? 'You won the duel!' : m.winner === 2 ? "It's a tie!" : n ? 'So close!' : 'Ouch!', text: `${n} vote${n === 1 ? '' : 's'} · +${m.points[mine]} points${m.sweep === mine ? ' (clean sweep!)' : ''}` };
    }
    if (!m.voters.has(id)) return { s: 'msg', emoji: '👋', big: "You're in!", text: 'Vote on the next duel' };
    const v = m.votes.get(id);
    return { s: 'msg', emoji: '🗳️', big: `A: ${m.sides[0].name} · B: ${m.sides[1].name}`, text: v == null ? "You didn't vote on this one" : `You picked ${'AB'[v]}, by ${m.sides[v].name}` };
  }
  if (ph === 'scores') {
    const rank = rankOf(id);
    return { s: 'msg', emoji: rank === 1 ? '👑' : '✏️', big: `${ord(rank)} place`, text: `${r.score} points${G.lastRound ? '' : ' · next round coming up'}` };
  }
  return { s: 'msg', big: '…', text: '' };
}
function sendState(id) { vn.toPhone(id, phoneState(id)); }

// ---- SDK wiring --------------------------------------------------------------
vn.onJoin(p => {
  const r = person(p);
  r.joinedAt = now();
  if (G.phase === 'lobby') sfx.pop(roster.size);
  else { lateArtist(r); lateVoter(r); }
  sendState(p.id);
});
vn.onLeave(p => {
  const r = roster.get(p.id);
  if (r) r.present = false;
  if (G.phase === 'lobby') roster.delete(p.id);
});
vn.onStart(({ players }) => {
  for (const p of players) person(p);
  if (!vn.inEngine) return;          // standalone: stay in attract mode (use `npm run dev` to play)
  G.rounds = present().length <= 6 ? 3 : 2;
  startRound();
});
vn.onInput((p, input) => {
  if (input.type !== 'custom' || !input.data || typeof input.data !== 'object') return;
  const d = input.data;
  const r = roster.get(p.id) ?? person(p);
  if (d.t === 'hi') sendState(p.id);
  else if (d.t === 'ink') r.inkAt = now();
  else if (d.t === 'done') submit(r, d);
  else if (d.t === 'vote') castVote(r, d);
});
vn.onEnd(() => sfx.fadeOut());

// ---- the clock ---------------------------------------------------------------
function update(dt) {
  const t = now();
  if (G.phase !== 'lobby' && G.phase !== 'final' && vn.inEngine) {
    if (present().length < 2) { G.fewSince ||= t; if (t - G.fewSince > 2) return finish(); }
    else G.fewSince = 0;
  }
  switch (G.phase) {
    case 'draw': {
      const left = Math.ceil(G.until - t);
      if (left <= 5 && left > 0 && left !== G.lastTick) { G.lastTick = left; sfx.tick(left <= 3); }
      if (allIn()) { setPhase('pencils', 3); sfx.allDone(); for (const r of present()) sendState(r.id); }
      else if (t >= G.until) {
        setPhase('pencils', 3.5);
        sfx.buzzer();
        for (const r of present()) sendState(r.id);
      }
      break;
    }
    case 'pencils':
      if ((allIn() && t - G.t0 > 1.4) || t >= G.until) startVoting();
      break;
    case 'vote':
      if (t >= G.until) reveal();
      break;
    case 'reveal': {
      const m = G.matchups[G.mi];
      const rt = t - G.t0;
      m.order.forEach((o, i) => {
        if (rt >= tokenAt(i) + 0.45 && !m.fired.has(i)) { m.fired.add(i); m.landed[o.pick]++; sfx.pop(i); }
      });
      if (rt >= namesAt(m) && !m.fired.has('names')) { m.fired.add('names'); sfx.whoosh(0.5); }
      if (rt >= winAt(m) && !m.fired.has('win')) {
        m.fired.add('win');
        if (m.winner === 0 || m.winner === 1) { sfx.tada(); const L = cardLayout(); burst(L[m.winner].x, L[m.winner].y, 60); }
        else if (m.winner === 2) sfx.tie();
        else sfx.sad();
        m.sides.forEach((s, i) => { if (m.points[i] > 0) { const L = cardLayout()[i]; floater(`+${m.points[i]}`, L.x, L.y - L.size * 0.12, SIDES[i].color); } });
      }
      if (t >= G.until) nextMatchup();
      break;
    }
    case 'scores':
      if (t >= G.until) { if (G.lastRound) finish(); else startRound(); }
      break;
  }
  musicTick();
  stepParticles(dt);
}

// ---- drawing helpers -----------------------------------------------------------
let W = 0, H = 0, S = 1;
const FONT = '"Arial Black", "Arial Rounded MT Bold", "Trebuchet MS", "DejaVu Sans", system-ui, sans-serif';
const font = (px, w = 900) => `${w} ${Math.round(px)}px ${FONT}`;

let bg = null, bgKey = '';
function background() {
  const key = `${W}x${H}@${c.dpr}`;
  if (key !== bgKey) {
    bgKey = key;
    bg = document.createElement('canvas');
    bg.width = Math.round(W * c.dpr); bg.height = Math.round(H * c.dpr);
    const b = bg.getContext('2d');
    b.scale(c.dpr, c.dpr);
    b.fillStyle = R.paper; b.fillRect(0, 0, W, H);
    b.globalCompositeOperation = 'multiply';
    const blob = (x, y, r, col) => { b.fillStyle = col; b.beginPath(); b.arc(x, y, r, 0, TAU); b.fill(); };
    blob(W * 0.97, H * 0.02, H * 0.34, 'rgba(255,72,176,0.16)');
    blob(W * 0.02, H * 1.02, H * 0.42, 'rgba(0,120,191,0.12)');
    blob(W * 0.62, H * 1.08, H * 0.22, 'rgba(255,232,0,0.35)');
    b.globalCompositeOperation = 'source-over';
    const step = 34 * S;
    b.fillStyle = 'rgba(29,27,34,0.10)';
    for (let y = step / 2; y < H; y += step) for (let x = step / 2; x < W; x += step) b.fillRect(x - 1.2 * S, y - 1.2 * S, 2.4 * S, 2.4 * S);
    const r2 = vn.rng(7);
    b.fillStyle = 'rgba(29,27,34,0.05)';
    for (let i = 0; i < 900; i++) b.fillRect(r2() * W, r2() * H, 1.5, 1.5);
  }
  ctx.drawImage(bg, 0, 0, W, H);
}

/** Text printed twice, pink over blue, slightly out of register. */
function riso(text, x, y, px, { align = 'center', a = R.pink, b = R.blue, jitter = 0, t = 0, weight = 900 } = {}) {
  ctx.save();
  ctx.font = font(px, weight);
  ctx.textBaseline = 'middle';
  ctx.globalCompositeOperation = 'multiply';
  const off = px * 0.045;
  const draw = (col, dx, dy) => {
    ctx.fillStyle = col;
    if (!jitter) { ctx.textAlign = align; ctx.fillText(text, x + dx, y + dy); return; }
    ctx.textAlign = 'left';
    const widths = [...text].map(ch => ctx.measureText(ch).width);
    const total = widths.reduce((s, w) => s + w, 0);
    let cx = align === 'center' ? x - total / 2 : align === 'right' ? x - total : x;
    [...text].forEach((ch, i) => {
      const rot = Math.sin(i * 2.3 + t * 2.2) * jitter;
      const bob = Math.sin(i * 1.7 + t * 3) * px * 0.03 * (jitter > 0 ? 1 : 0);
      ctx.save();
      ctx.translate(cx + widths[i] / 2 + dx, y + dy + bob);
      ctx.rotate(rot);
      ctx.fillText(ch, -widths[i] / 2, 0);
      ctx.restore();
      cx += widths[i];
    });
  };
  draw(b, off, off * 0.8);
  draw(a, 0, 0);
  ctx.restore();
}

function text(str, x, y, px, { color = R.ink, align = 'center', weight = 900, base = 'middle', maxW = 0 } = {}) {
  ctx.font = font(px, weight);
  ctx.fillStyle = color;
  ctx.textAlign = align;
  ctx.textBaseline = base;
  if (maxW && ctx.measureText(str).width > maxW) {
    while (str.length > 1 && ctx.measureText(`${str}…`).width > maxW) str = str.slice(0, -1);
    str += '…';
  }
  ctx.fillText(str, x, y);
}

function wrap(str, maxW, px, weight = 900) {
  ctx.font = font(px, weight);
  const words = str.split(/\s+/);
  const lines = [];
  let line = '';
  for (const w of words) {
    const tryLine = line ? `${line} ${w}` : w;
    if (ctx.measureText(tryLine).width > maxW && line) { lines.push(line); line = w; }
    else line = tryLine;
  }
  if (line) lines.push(line);
  return lines;
}

function panel(x, y, w, h, { fill = PAPER, shadow = R.ink, radius = 14, lw = 4, off = 8 } = {}) {
  ctx.beginPath(); ctx.roundRect(x + off * S, y + off * S, w, h, radius * S); ctx.fillStyle = shadow; ctx.fill();
  ctx.beginPath(); ctx.roundRect(x, y, w, h, radius * S); ctx.fillStyle = fill; ctx.fill();
  ctx.lineWidth = lw * S; ctx.strokeStyle = R.ink; ctx.stroke();
}

function starburst(x, y, r, points, rot, fill) {
  ctx.beginPath();
  for (let i = 0; i < points * 2; i++) {
    const a = rot + (i / (points * 2)) * TAU, rr = i % 2 ? r * 0.72 : r;
    ctx.lineTo(x + Math.cos(a) * rr, y + Math.sin(a) * rr);
  }
  ctx.closePath();
  ctx.fillStyle = fill; ctx.fill();
  ctx.lineWidth = 4 * S; ctx.strokeStyle = R.ink; ctx.stroke();
}

function stamp(str, x, y, px, rot, color, k = 1) {
  if (k <= 0) return;
  const s = 1 + (1 - ease(k)) * 1.5;
  ctx.save();
  ctx.translate(x, y); ctx.rotate(rot); ctx.scale(s, s);
  ctx.globalAlpha = clamp(k * 2);
  ctx.font = font(px);
  const w = ctx.measureText(str).width + px * 0.8, h = px * 1.4;
  ctx.lineWidth = px * 0.1; ctx.strokeStyle = color;
  ctx.beginPath(); ctx.roundRect(-w / 2, -h / 2, w, h, px * 0.25);
  ctx.fillStyle = 'rgba(255,253,246,0.92)'; ctx.fill(); ctx.stroke();
  ctx.fillStyle = color; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
  ctx.fillText(str, 0, px * 0.05);
  ctx.restore();
}

// Rendered doodles are cached per drawing at the card's base size.
const cache = new Map();
function doodleImage(key, strokes, size) {
  const px = Math.max(8, Math.round(size * c.dpr));
  let e = cache.get(key);
  if (!e || e.px !== px) {
    const cv = e?.canvas ?? document.createElement('canvas');
    cv.width = cv.height = px;
    const g = cv.getContext('2d');
    g.clearRect(0, 0, px, px);
    drawDoodle(g, strokes, 0, 0, px);
    e = { canvas: cv, px };
    cache.set(key, e);
  }
  return e.canvas;
}

function card({ x, y, size, rot = 0, scale = 1, strokes, key, progress = 1, shadow = R.blue, label = null, labelColor = R.pink, dim = 0, blank = false }) {
  ctx.save();
  ctx.translate(x, y); ctx.rotate(rot); ctx.scale(scale, scale);
  const h = size / 2, off = size * 0.035;
  ctx.fillStyle = shadow; ctx.fillRect(-h + off, -h + off, size, size);
  ctx.fillStyle = PAPER; ctx.fillRect(-h, -h, size, size);
  ctx.save();
  ctx.beginPath(); ctx.rect(-h, -h, size, size); ctx.clip();
  if (progress >= 1 && key) ctx.drawImage(doodleImage(key, strokes, size), -h, -h, size, size);
  else drawDoodle(ctx, strokes, -h, -h, size, progress);
  ctx.restore();
  if (blank) text('(left blank)', 0, 0, size * 0.07, { color: '#b9b0a4', weight: 700 });
  ctx.lineWidth = Math.max(2, 4 * S); ctx.strokeStyle = R.ink; ctx.strokeRect(-h, -h, size, size);
  if (dim > 0) { ctx.fillStyle = `rgba(242,232,213,${dim})`; ctx.fillRect(-h, -h, size, size); }
  ctx.save();
  ctx.translate(0, -h); ctx.rotate(-0.06);
  ctx.fillStyle = 'rgba(255,232,0,0.6)'; ctx.fillRect(-size * 0.14, -size * 0.035, size * 0.28, size * 0.07);
  ctx.restore();
  if (label) {
    const r = size * 0.075;
    ctx.beginPath(); ctx.arc(-h + r * 0.4, -h + r * 0.4, r, 0, TAU);
    ctx.fillStyle = labelColor; ctx.fill(); ctx.lineWidth = 4 * S; ctx.strokeStyle = R.ink; ctx.stroke();
    text(label, -h + r * 0.4, -h + r * 0.45, r * 1.2, { color: '#fff' });
  }
  ctx.restore();
}

function pencil(x, y, len, rot) {
  ctx.save();
  ctx.translate(x, y); ctx.rotate(rot);
  const w = len * 0.22;
  ctx.lineWidth = 3 * S; ctx.strokeStyle = R.ink; ctx.lineJoin = 'round';
  ctx.fillStyle = R.yellow; ctx.fillRect(-len / 2, -w / 2, len * 0.75, w); ctx.strokeRect(-len / 2, -w / 2, len * 0.75, w);
  ctx.fillStyle = R.pink; ctx.fillRect(-len / 2 - len * 0.12, -w / 2, len * 0.12, w); ctx.strokeRect(-len / 2 - len * 0.12, -w / 2, len * 0.12, w);
  ctx.beginPath(); ctx.moveTo(len * 0.25, -w / 2); ctx.lineTo(len / 2, 0); ctx.lineTo(len * 0.25, w / 2); ctx.closePath();
  ctx.fillStyle = '#f3c99a'; ctx.fill(); ctx.stroke();
  ctx.beginPath(); ctx.moveTo(len * 0.42, -w * 0.16); ctx.lineTo(len / 2, 0); ctx.lineTo(len * 0.42, w * 0.16); ctx.fillStyle = R.ink; ctx.fill();
  ctx.restore();
}

function check(x, y, r, k) {
  if (k <= 0) return;
  const s = 1 + (1 - ease(k)) * 0.8;
  ctx.save();
  ctx.translate(x, y); ctx.scale(s, s); ctx.rotate(-0.15);
  ctx.beginPath(); ctx.arc(0, 0, r, 0, TAU); ctx.fillStyle = R.green; ctx.fill();
  ctx.lineWidth = 3 * S; ctx.strokeStyle = R.ink; ctx.stroke();
  ctx.beginPath(); ctx.moveTo(-r * 0.45, 0); ctx.lineTo(-r * 0.1, r * 0.35); ctx.lineTo(r * 0.5, -r * 0.35);
  ctx.lineWidth = r * 0.28; ctx.strokeStyle = '#fff'; ctx.lineCap = 'round'; ctx.lineJoin = 'round'; ctx.stroke();
  ctx.restore();
}

function crown(x, y, w) {
  ctx.beginPath();
  ctx.moveTo(x - w / 2, y);
  ctx.lineTo(x - w / 2, y - w * 0.45); ctx.lineTo(x - w / 4, y - w * 0.2); ctx.lineTo(x, y - w * 0.55);
  ctx.lineTo(x + w / 4, y - w * 0.2); ctx.lineTo(x + w / 2, y - w * 0.45); ctx.lineTo(x + w / 2, y);
  ctx.closePath();
  ctx.fillStyle = R.yellow; ctx.fill(); ctx.lineWidth = 3 * S; ctx.strokeStyle = R.ink; ctx.lineJoin = 'round'; ctx.stroke();
}

function logo() {
  riso('DOODLE DUEL', 36 * S, 56 * S, 44 * S, { align: 'left' });
  if (G.round) {
    const label = `ROUND ${G.round}/${G.rounds}`;
    ctx.font = font(20 * S);
    const w = ctx.measureText(label).width + 28 * S;
    ctx.beginPath(); ctx.roundRect(38 * S, 88 * S, w, 34 * S, 17 * S); ctx.fillStyle = R.ink; ctx.fill();
    text(label, 38 * S + w / 2, 106 * S, 20 * S, { color: R.paper });
  }
}

function ring(x, y, rad, frac, label, color) {
  ctx.beginPath(); ctx.arc(x + 8 * S, y + 8 * S, rad, 0, TAU); ctx.fillStyle = R.ink; ctx.fill();
  ctx.beginPath(); ctx.arc(x, y, rad, 0, TAU); ctx.fillStyle = PAPER; ctx.fill();
  if (frac > 0) {
    ctx.beginPath(); ctx.moveTo(x, y); ctx.arc(x, y, rad, -Math.PI / 2, -Math.PI / 2 + TAU * frac); ctx.closePath();
    ctx.fillStyle = color; ctx.fill();
  }
  ctx.beginPath(); ctx.arc(x, y, rad * 0.7, 0, TAU); ctx.fillStyle = PAPER; ctx.fill();
  ctx.lineWidth = 3 * S; ctx.strokeStyle = R.ink; ctx.stroke();
  ctx.beginPath(); ctx.arc(x, y, rad, 0, TAU); ctx.lineWidth = 4 * S; ctx.stroke();
  text(label, x, y + rad * 0.05, rad * 0.62);
}

// ---- particles -----------------------------------------------------------------
const bits = [];
const floaters = [];
function burst(x, y, n) {
  const cols = [R.pink, R.blue, R.yellow, R.green, '#ff9f43'];
  for (let i = 0; i < n && bits.length < 260; i++) {
    const a = rand() * TAU, v = (300 + rand() * 700) * S;
    bits.push({ x, y, vx: Math.cos(a) * v, vy: Math.sin(a) * v - 400 * S, rot: rand() * TAU, vr: (rand() - 0.5) * 12, size: (8 + rand() * 12) * S, color: pick(cols), life: 2.5 + rand() });
  }
}
function floater(str, x, y, color) { floaters.push({ str, x, y, color, t0: now() }); }
function stepParticles(dt) {
  for (const b of bits) { b.vy += 1400 * S * dt; b.vx *= 1 - dt * 0.8; b.x += b.vx * dt; b.y += b.vy * dt; b.rot += b.vr * dt; b.life -= dt; }
  for (let i = bits.length - 1; i >= 0; i--) if (bits[i].life <= 0 || bits[i].y > H + 50) bits.splice(i, 1);
  for (let i = floaters.length - 1; i >= 0; i--) if (now() - floaters[i].t0 > 2.2) floaters.splice(i, 1);
}
function drawParticles() {
  for (const b of bits) {
    ctx.save(); ctx.translate(b.x, b.y); ctx.rotate(b.rot);
    ctx.fillStyle = b.color; ctx.fillRect(-b.size / 2, -b.size / 4, b.size, b.size / 2);
    ctx.restore();
  }
  for (const f of floaters) {
    const k = (now() - f.t0) / 2.2;
    ctx.save();
    ctx.globalAlpha = clamp((1 - k) * 2);
    const s = 1 + Math.sin(Math.min(1, k * 4) * Math.PI) * 0.25;
    ctx.translate(f.x, f.y - ease(k) * 90 * S); ctx.scale(s, s);
    ctx.font = font(64 * S); ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    ctx.lineWidth = 10 * S; ctx.strokeStyle = R.ink; ctx.lineJoin = 'round'; ctx.strokeText(f.str, 0, 0);
    ctx.fillStyle = f.color === R.ink ? R.yellow : f.color; ctx.fillText(f.str, 0, 0);
    ctx.restore();
  }
}

// ---- scenes ----------------------------------------------------------------------
// Lobby: the title, house doodles drawing themselves, and everyone who joined.
// (the left card sits above the engine's lobby box, so it has no caption)
const slots = [
  { x: 0.14, y: 0.36, s: 0.22, rot: -0.07, off: 0, caption: false },
  { x: 0.50, y: 0.56, s: 0.31, rot: 0.03, off: 2.4, caption: true },
  { x: 0.85, y: 0.45, s: 0.27, rot: -0.03, off: 4.8, caption: true },
];
const SLOT_CYCLE = 7.5;
function renderLobby(t) {
  riso('DOODLE DUEL', W / 2, H * 0.15, 150 * S, { jitter: 0.06, t });
  text('Draw it · Duel it · Vote it', W / 2, H * 0.265, 38 * S, { weight: 800 });
  for (const sl of slots) {
    const lt = t + sl.off;
    const n = Math.floor(lt / SLOT_CYCLE), ph = lt - n * SLOT_CYCLE;
    if (sl.n !== n) {
      if (sl.key) cache.delete(sl.key);
      sl.n = n;
      sl.strokes = houseDoodle(rand);
      sl.key = `lobby${++houseN}`;
      sl.prompt = pick(PROMPTS);
    }
    const size = sl.s * H;
    const flip = ph > SLOT_CYCLE - 0.5 ? 1 - (ph - (SLOT_CYCLE - 0.5)) / 0.5 : ph < 0.35 ? ph / 0.35 : 1;
    const x = sl.x * W, y = sl.y * H + Math.sin(t * 0.9 + sl.off) * 6 * S;
    ctx.save();
    ctx.translate(x, y); ctx.scale(1, Math.max(0.02, ease(flip))); ctx.translate(-x, -y);
    card({ x, y, size, rot: sl.rot, strokes: sl.strokes, key: sl.key, progress: clamp((ph - 0.3) / 2.6), shadow: [R.pink, R.blue, R.yellow][slots.indexOf(sl)] });
    ctx.restore();
    if (flip > 0.6 && sl.caption) {
      const lines = wrap(`“${sl.prompt}”`, size * 1.25, 22 * S, 800);
      lines.slice(0, 2).forEach((ln, i) => text(ln, x, y + size / 2 + 34 * S + i * 27 * S, 22 * S, { weight: 800 }));
      text('— The House', x, y + size / 2 + 34 * S + Math.min(2, lines.length) * 27 * S, 18 * S, { color: R.dim, weight: 700 });
    }
  }
  // joined players, right of the engine's info box
  const ps = [...roster.values()].filter(r => r.present);
  const x0 = W * 0.44, x1 = W * 0.97;
  if (!ps.length) {
    const bob = Math.sin(t * 2.5) * 6 * S;
    text('Grab your phone and join to draw!', (x0 + x1) / 2, H * 0.86 + bob, 34 * S, { color: R.blue });
    return;
  }
  const tw = 210 * S, th = 62 * S, gap = 16 * S;
  const perRow = Math.max(1, Math.floor((x1 - x0 + gap) / (tw + gap)));
  text(`${ps.length} artist${ps.length > 1 ? 's' : ''} ready`, x1, H * 0.86 - Math.ceil(ps.length / perRow) * (th + gap) - 8 * S, 26 * S, { align: 'right', color: R.dim, weight: 800 });
  ps.forEach((r, i) => {
    const row = Math.floor(i / perRow), col = i % perRow;
    const x = x1 - tw / 2 - col * (tw + gap), y = H * 0.86 - row * (th + gap);
    const k = ease((now() - r.joinedAt) / 0.4);
    ctx.save();
    ctx.translate(x, y); ctx.rotate(Math.sin(i * 2.1) * 0.04); ctx.scale(k, k);
    panel(-tw / 2, -th / 2, tw, th, { fill: r.color, radius: 30, off: 5 });
    text(r.name, 0, 2 * S, 28 * S, { maxW: tw - 30 * S });
    ctx.restore();
  });
}

// Draw: big countdown and everyone's progress.
function renderDraw(t) {
  logo();
  const rt = t - G.t0;
  const pencils = G.phase === 'pencils';
  riso(pencils ? 'PENCILS DOWN!' : 'DRAW!', W / 2, H * 0.14, (pencils ? 120 : 160) * S, { jitter: pencils ? 0.05 : 0.09, t });
  text(pencils ? 'Collecting the masterpieces…' : 'Your secret prompt is on your phone', W / 2, H * 0.255, 36 * S, { weight: 800 });
  const left = pencils ? 0 : Math.max(0, G.until - t);
  const hurry = left <= 10 && !pencils;
  const pulse = hurry ? 1 + Math.max(0, Math.sin(t * Math.PI * 2)) * 0.05 : 1;
  ctx.save();
  ctx.translate(W / 2, H * 0.44); ctx.scale(pulse, pulse);
  if (pencils) {
    pencil(-60 * S, 0, 170 * S, -0.6 + Math.sin(rt * 9) * 0.05);
    pencil(60 * S, 0, 170 * S, -2.5 - Math.sin(rt * 9) * 0.05);
  } else ring(0, 0, 0.12 * H, left / DRAW_SECONDS, String(Math.ceil(left)), hurry ? '#e5383b' : R.pink);
  ctx.restore();

  const list = [...G.assign.keys()].map(id => roster.get(id)).filter(Boolean);
  const n = list.length, per = n > 8 ? 5 : 4;
  const bw = 300 * S, bh = 100 * S, gap = 24 * S;
  list.forEach((r, i) => {
    const row = Math.floor(i / per), col = i % per, inRow = Math.min(per, n - row * per);
    const x = W / 2 + (col - (inRow - 1) / 2) * (bw + gap), y = H * 0.67 + row * (bh + gap);
    const done = G.drawings.has(r.id);
    const active = !done && t - r.inkAt < 1.6;
    ctx.save();
    ctx.translate(x, y); ctx.rotate(Math.sin(i * 1.7) * 0.025);
    panel(-bw / 2, -bh / 2, bw, bh, { shadow: r.color, radius: 12, off: 7 });
    ctx.fillStyle = r.color; ctx.fillRect(-bw / 2 + 2 * S, -bh / 2 + 2 * S, 18 * S, bh - 4 * S);
    text(r.name, -bw / 2 + 36 * S, -12 * S, 34 * S, { align: 'left', maxW: bw - 130 * S });
    text(!r.present ? 'left the game' : done ? 'done!' : active ? 'drawing…' : 'thinking…', -bw / 2 + 36 * S, 26 * S, 22 * S, { align: 'left', color: done ? R.green : R.dim, weight: 800 });
    if (done) check(bw / 2 - 48 * S, 0, 30 * S, (t - r.doneAt) / 0.35);
    else pencil(bw / 2 - 50 * S, active ? Math.sin(t * 22 + i) * 6 * S : 0, 70 * S, -0.8 + (active ? Math.sin(t * 15 + i) * 0.25 : 0));
    if (!r.present) { ctx.fillStyle = 'rgba(242,232,213,0.6)'; ctx.fillRect(-bw / 2, -bh / 2, bw, bh); }
    ctx.restore();
  });

  if (G.phase === 'draw' && rt < BANNER_SECONDS) {
    const k = rt < 0.4 ? ease(rt / 0.4) : rt > BANNER_SECONDS - 0.4 ? 1 - ease((rt - BANNER_SECONDS + 0.4) / 0.4) : 1;
    ctx.save();
    ctx.globalAlpha = k;
    ctx.fillStyle = 'rgba(242,232,213,0.75)'; ctx.fillRect(0, 0, W, H);
    ctx.translate(W / 2 + (1 - k) * -W * 0.6, H * 0.45); ctx.rotate(-0.04);
    panel(-W * 0.3, -H * 0.15, W * 0.6, H * 0.3, { fill: R.yellow, radius: 20, off: 12 });
    riso(`ROUND ${G.round}`, 0, -H * 0.04, 130 * S, { jitter: 0.05, t });
    text(G.round === G.rounds ? 'Final round! Check your phone' : 'Everyone gets a secret prompt', 0, H * 0.085, 34 * S, { weight: 800 });
    ctx.restore();
  }
}

function cardLayout() {
  const size = Math.min(H * 0.47, W * 0.32);
  return [{ x: W * 0.29, y: H * 0.555, size, rot: -0.03 }, { x: W * 0.71, y: H * 0.555, size, rot: 0.025 }];
}

// Vote + reveal: two doodles, the prompt, then votes stick on and the artists appear.
function renderVote(t) {
  logo();
  const m = G.matchups[G.mi];
  if (!m) return;
  const rt = t - G.t0, mt = t - m.t0;
  const voting = G.phase === 'vote';
  const L = cardLayout();
  text(`DUEL ${G.mi + 1} OF ${G.matchups.length} · WHICH IS FUNNIER?`, W / 2, H * 0.055, 24 * S, { color: R.pink });

  const won = !voting && rt >= winAt(m);
  const wk = won ? (rt - winAt(m)) : 0;
  m.sides.forEach((sd, i) => {
    const l = L[i];
    const slide = ease((mt - 0.15 - i * 0.12) / 0.45);
    const x = l.x + (1 - slide) * (i ? 1 : -1) * W * 0.4;
    const isWin = won && (m.winner === i || m.winner === 2);
    const isLose = won && (m.winner === 1 - i);
    if (isWin && m.winner !== 2) starburst(x, l.y, l.size * 0.78, 14, t * 0.4, R.yellow);
    const scale = isWin ? 1 + Math.sin(Math.min(1, wk * 3) * Math.PI) * 0.06 + 0.03 * ease(wk * 3) : isLose ? 0.94 : 1;
    card({ x, y: l.y, size: l.size, rot: l.rot, scale, strokes: sd.strokes, key: sd.key, progress: clamp((mt - 0.5 - i * 0.3) / 1.5), shadow: SIDES[i].color, label: SIDES[i].label, labelColor: SIDES[i].color, dim: isLose ? 0.4 : 0, blank: sd.blank && mt > 1.5 });

    if (!voting) {
      // vote stickers along the bottom of the card
      const tr = l.size * 0.055;
      let slot = 0;
      m.order.forEach((o, j) => {
        if (o.pick !== i) return;
        const k = (rt - tokenAt(j)) / 0.45;
        const my = slot++;
        if (k <= 0) return;
        const perRow = 6;
        const tx = x - l.size / 2 + l.size * 0.12 + (my % perRow) * tr * 2.5;
        const ty = l.y + l.size / 2 - l.size * 0.1 - Math.floor(my / perRow) * tr * 2;
        const kk = ease(k);
        const sx = W / 2, sy = H * 1.05;
        const fx = sx + (tx - sx) * kk, fy = sy + (ty - sy) * kk - Math.sin(kk * Math.PI) * H * 0.25;
        const s = k >= 1 ? 1 + Math.max(0, 0.3 - (k - 1) * 0.6) : 1;
        ctx.save();
        ctx.translate(fx, fy); ctx.rotate(((j * 37) % 7 - 3) * 0.05); ctx.scale(s, s);
        ctx.beginPath(); ctx.roundRect(-tr * 1.05, -tr * 0.8, tr * 2.1, tr * 1.6, tr * 0.35);
        ctx.fillStyle = o.color; ctx.fill(); ctx.lineWidth = 3 * S; ctx.strokeStyle = R.ink; ctx.stroke();
        text(o.initial, 0, tr * 0.06, tr * 0.85);
        ctx.restore();
      });
      // vote count badge
      const cnt = m.landed[i];
      const bx = x + l.size / 2 - l.size * 0.02, by = l.y - l.size / 2 + l.size * 0.02;
      ctx.beginPath(); ctx.arc(bx, by, l.size * 0.09, 0, TAU);
      ctx.fillStyle = PAPER; ctx.fill(); ctx.lineWidth = 4 * S; ctx.strokeStyle = SIDES[i].color; ctx.stroke();
      text(String(cnt), bx, by + 3 * S, l.size * 0.1, { color: SIDES[i].color });
      // artist name plate
      const nk = ease((rt - namesAt(m)) / 0.4);
      if (nk > 0) {
        const label = sd.house ? 'by THE HOUSE' : `by ${sd.name}`;
        ctx.font = font(36 * S);
        const pw = Math.min(l.size * 1.1, ctx.measureText(label).width + 44 * S), ph = 58 * S;
        ctx.save();
        ctx.globalAlpha = nk;
        ctx.translate(x, l.y + l.size / 2 + 48 * S + (1 - nk) * 30 * S); ctx.rotate(i ? 0.02 : -0.02);
        panel(-pw / 2, -ph / 2, pw, ph, { fill: sd.house ? PAPER : sd.color, radius: 29, off: 5 });
        text(label, 0, 2 * S, 32 * S, { maxW: pw - 26 * S });
        if (sd.house) text(sd.line, 0, ph / 2 + 22 * S, 20 * S, { color: R.dim, weight: 700 });
        ctx.restore();
      }
    }
  });

  // prompt banner, on top of the cards
  let px = 58 * S, lines = wrap(`“${m.prompt}”`, W * 0.6, px);
  if (lines.length > 1) { px = 44 * S; lines = wrap(`“${m.prompt}”`, W * 0.6, px); }
  while (lines.length > 2 && px > 28 * S) { px *= 0.9; lines = wrap(`“${m.prompt}”`, W * 0.6, px); }
  ctx.font = font(px);
  const bw = Math.max(...lines.map(l => ctx.measureText(l).width)) + 70 * S, bh = lines.length * px * 1.15 + 34 * S;
  const pk = ease(mt / 0.4);
  ctx.save();
  ctx.translate(W / 2, H * 0.085 + bh / 2 + 6 * S); ctx.rotate(-0.012); ctx.scale(pk, pk);
  panel(-bw / 2, -bh / 2, bw, bh, { fill: R.yellow, radius: 18, off: 9 });
  lines.forEach((ln, i) => text(ln, 0, (i - (lines.length - 1) / 2) * px * 1.15 + 2 * S, px));
  ctx.restore();

  // centre: VS, then timer / result stamps
  const vk = ease((mt - 0.3) / 0.35) * (won && m.winner !== 0 && m.winner !== 1 ? 1 - ease(wk / 0.2) : 1);
  ctx.save();
  ctx.translate(W / 2, H * 0.47); ctx.scale(vk, vk);
  starburst(0, 0, 78 * S, 10, -t * 0.3, voting ? PAPER : R.paper);
  riso('VS', 0, 4 * S, 60 * S);
  ctx.restore();
  if (voting) {
    const left = Math.max(0, G.until - t);
    if (m.voters.size) {
      ring(W / 2, H * 0.66, 0.05 * H, left / VOTE_SECONDS, String(Math.ceil(left)), R.blue);
      const ids = [...m.voters];
      const voted = ids.filter(id => m.votes.has(id)).length;
      text(`${voted} of ${ids.length} voted`, W / 2, H * 0.745, 26 * S, { weight: 800 });
      const dr = 11 * S, span = Math.min(W * 0.2, ids.length * dr * 2.8);
      ids.forEach((id, j) => {
        const v = roster.get(id);
        const dx = W / 2 + (ids.length > 1 ? (j / (ids.length - 1) - 0.5) * span : 0);
        ctx.beginPath(); ctx.arc(dx, H * 0.79, dr, 0, TAU);
        ctx.lineWidth = 3 * S; ctx.strokeStyle = R.ink;
        if (m.votes.has(id)) { ctx.fillStyle = v?.color ?? R.dim; ctx.fill(); }
        ctx.stroke();
      });
      text('Vote on your phone!', W / 2, H * 0.83, 24 * S, { color: R.dim, weight: 800 });
    } else {
      text('No judges left!', W / 2, H * 0.68, 34 * S, { color: R.dim });
    }
  } else if (won) {
    const k = wk / 0.35;
    if (m.winner === 2) stamp('TIE!', W / 2, H * 0.47, 56 * S, -0.12, R.pink, k);
    else if (m.winner === -1) stamp(m.voters.size ? 'NO VOTES' : 'NO JUDGES', W / 2, H * 0.47, 32 * S, -0.12, R.dim, k);
    else if (m.sweep >= 0) {
      const l = L[m.sweep];
      stamp('CLEAN SWEEP!', l.x, l.y + l.size * 0.22, l.size * 0.085, -0.16, SIDES[m.sweep].color, (wk - 0.5) / 0.35);
    }
  }
}

// Scores: bars grow from the old score to the new one.
function renderScores(t) {
  logo();
  const rt = t - G.t0;
  riso(G.lastRound ? 'FINAL STANDINGS' : 'STANDINGS', W / 2, H * 0.11, 110 * S, { jitter: 0.04, t });
  text(G.lastRound ? 'Every vote counted' : `after round ${G.round} of ${G.rounds}`, W / 2, H * 0.2, 32 * S, { weight: 800, color: R.dim });
  const k = ease((rt - 0.5) / 1.6);
  const list = [...roster.values()].map(r => ({ r, v: r.from + (r.score - r.from) * k }));
  list.sort((a, b) => b.v - a.v || a.r.name.localeCompare(b.r.name));
  const max = Math.max(100, ...list.map(e => e.r.score));
  const rowH = Math.min(78 * S, (H * 0.62) / Math.max(1, list.length));
  const x0 = W * 0.17, barX = W * 0.4, barMax = W * 0.42;
  list.forEach((e, i) => {
    const r = e.r;
    const ty = H * 0.27 + i * rowH + rowH / 2;
    r.y = r.y == null ? ty : r.y + (ty - r.y) * 0.15;
    const y = r.y, h = rowH * 0.72;
    const rank = 1 + list.filter(o => Math.round(o.v) > Math.round(e.v)).length;
    ctx.globalAlpha = r.present ? 1 : 0.45;
    ctx.beginPath(); ctx.arc(x0, y, h * 0.45, 0, TAU); ctx.fillStyle = rank === 1 ? R.yellow : PAPER; ctx.fill();
    ctx.lineWidth = 3 * S; ctx.strokeStyle = R.ink; ctx.stroke();
    text(String(rank), x0, y + 2 * S, h * 0.5);
    if (rank === 1 && e.v > 0) crown(x0, y - h * 0.5, h * 0.7);
    text(r.name, x0 + h * 0.75, y + 2 * S, Math.min(40 * S, h * 0.62), { align: 'left', maxW: barX - x0 - h * 0.75 - 24 * S });
    const bwid = Math.max(10 * S, (e.v / max) * barMax);
    panel(barX, y - h / 2, bwid, h, { fill: r.color, radius: 10, off: 5, lw: 3 });
    text(String(Math.round(e.v)), barX + bwid + 20 * S, y + 2 * S, Math.min(40 * S, h * 0.62), { align: 'left' });
    ctx.globalAlpha = 1;
  });
}

// Final: the winning doodles of the night around the engine's result box.
function renderFinal(t) {
  logo();
  const gallery = [];
  for (const m of G.history) {
    const i = m.winner === 0 || m.winner === 1 ? m.winner : m.sides.findIndex(s => !s.house && !s.blank);
    const sd = m.sides[i];
    if (sd && !sd.blank) gallery.push({ sd, i, prompt: m.prompt });
  }
  const spots = [[0.12, 0.3], [0.88, 0.3], [0.88, 0.72], [0.12, 0.66], [0.5, 0.12], [0.5, 0.9]];
  gallery.slice(0, spots.length).forEach((g, j) => {
    const [sx, sy] = spots[j];
    const size = H * 0.22;
    card({ x: sx * W, y: sy * H + Math.sin(t * 1.3 + j) * 8 * S, size, rot: Math.sin(j * 2.4) * 0.08 + Math.sin(t + j) * 0.02, strokes: g.sd.strokes, key: g.sd.key, shadow: SIDES[g.i].color });
  });
  if (rand() < 0.15) burst(rand() * W, -20, 3);
}

// ---- sound -----------------------------------------------------------------------
let ac = null, bus = null, noiseBuf = null;
function audioOk() {
  if (ac) return true;
  try {
    ac = vn.audio();
    bus = ac.createGain();
    bus.gain.value = 0.9;
    bus.connect(ac.destination);
    noiseBuf = ac.createBuffer(1, ac.sampleRate, ac.sampleRate);
    const d = noiseBuf.getChannelData(0);
    for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
    return true;
  } catch { ac = null; return false; }
}
function tone(freq, dur, { type = 'triangle', gain = 0.1, slide = null, at = null, when = 0 } = {}) {
  if (!audioOk()) return;
  const t = (at ?? ac.currentTime) + when;
  const o = ac.createOscillator(), g = ac.createGain();
  o.type = type;
  o.frequency.setValueAtTime(freq, t);
  if (slide) o.frequency.exponentialRampToValueAtTime(slide, t + dur);
  g.gain.setValueAtTime(0.0001, t);
  g.gain.exponentialRampToValueAtTime(gain, t + 0.008);
  g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
  o.connect(g).connect(bus);
  o.start(t); o.stop(t + dur + 0.05);
}
function noise(dur, { gain = 0.1, freq = 2000, q = 1, sweep = null, when = 0, at = null, type = 'bandpass' } = {}) {
  if (!audioOk()) return;
  const t = (at ?? ac.currentTime) + when;
  const src = ac.createBufferSource(); src.buffer = noiseBuf;
  const f = ac.createBiquadFilter(); f.type = type; f.Q.value = q;
  f.frequency.setValueAtTime(freq, t);
  if (sweep) f.frequency.exponentialRampToValueAtTime(sweep, t + dur);
  const g = ac.createGain();
  g.gain.setValueAtTime(0.0001, t);
  g.gain.exponentialRampToValueAtTime(gain, t + Math.min(0.05, dur / 3));
  g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
  src.connect(f).connect(g).connect(bus);
  src.start(t, Math.random() * 0.5); src.stop(t + dur + 0.05);
}
const midi = n => 440 * Math.pow(2, (n - 69) / 12);
const sfx = {
  pop(i = 0) { const f = 520 * Math.pow(1.06, Math.min(i, 14)); tone(f, 0.1, { type: 'sine', gain: 0.2, slide: f * 1.7 }); },
  ding() { tone(1320, 0.3, { gain: 0.12 }); tone(1760, 0.35, { gain: 0.08, when: 0.06 }); },
  tick(hi) { tone(hi ? 1500 : 1000, 0.05, { type: 'square', gain: 0.05 }); },
  whoosh(g = 1) { noise(0.45, { gain: 0.12 * g, freq: 500, sweep: 3500, q: 0.7 }); },
  scribble() { for (let i = 0; i < 6; i++) noise(0.06, { gain: 0.07, freq: 2500 + Math.random() * 2500, q: 4, when: i * 0.07 }); },
  start() { [60, 64, 67, 72].forEach((n, i) => tone(midi(n + 12), 0.2, { gain: 0.11, when: i * 0.08 })); sfx.scribble(); },
  allDone() { tone(midi(84), 0.15, { gain: 0.1 }); tone(midi(88), 0.3, { gain: 0.1, when: 0.12 }); },
  buzzer() { tone(196, 0.32, { type: 'sawtooth', gain: 0.07 }); tone(147, 0.5, { type: 'sawtooth', gain: 0.07, when: 0.2 }); },
  tada() { [67, 71, 74].forEach((n, i) => tone(midi(n + 12), 0.12, { type: 'square', gain: 0.05, when: i * 0.07 })); [67, 71, 74, 79].forEach(n => tone(midi(n + 12), 0.8, { gain: 0.07, when: 0.24 })); },
  tie() { tone(midi(72), 0.18, { gain: 0.1 }); tone(midi(72), 0.3, { gain: 0.1, when: 0.22 }); },
  sad() { tone(330, 0.35, { gain: 0.1, slide: 220 }); tone(262, 0.5, { gain: 0.1, slide: 165, when: 0.3 }); },
  drumroll() { for (let i = 0; i < 16; i++) noise(0.05, { gain: 0.04 + i * 0.004, freq: 900, q: 1, when: i * 0.07 }); tone(midi(79), 0.4, { gain: 0.08, when: 1.15 }); },
  fanfare() {
    const seq = [[67, 0], [72, 0.14], [76, 0.28], [79, 0.42], [76, 0.62], [79, 0.76]];
    for (const [n, w] of seq) tone(midi(n + 12), 0.18, { type: 'square', gain: 0.05, when: w });
    for (const n of [72, 76, 79, 84]) tone(midi(n + 12), 1.4, { gain: 0.06, when: 0.95 });
  },
  fadeOut() { if (ac && bus) { bus.gain.setTargetAtTime(0.0001, ac.currentTime, 0.25); } music.mode = 'off'; },
};

// Light background music for the lobby and drawing: C – Am – F – G, marimba-ish.
const music = { mode: null, next: 0, step: 0 };
const CHORDS = [[48, 60, 64, 67], [45, 57, 60, 64], [41, 57, 60, 65], [43, 55, 59, 62]];
const ARP = [1, 2, 3, 2, 1, 3, 2, 3];
function musicTick() {
  if (music.mode === 'off' || !audioOk()) return;
  const want = G.phase === 'lobby' ? 'lobby' : (G.phase === 'draw' && G.until - now() > 10 && now() - G.t0 > 1) ? 'draw' : null;
  if (want !== music.mode) { music.mode = want; music.next = ac.currentTime + 0.05; music.step = 0; }
  if (!music.mode) return;
  const fast = music.mode === 'draw';
  const e = 60 / (fast ? 120 : 96) / 2;
  if (music.next < ac.currentTime) music.next = ac.currentTime + 0.02;
  while (music.next < ac.currentTime + 0.3) {
    const i = music.step, at = music.next;
    const ch = CHORDS[Math.floor(i / 8) % 4], s = i % 8;
    if (s === 0 || s === 4 || (fast && s === 6)) tone(midi(ch[0]), e * 1.8, { type: 'triangle', gain: 0.07, at });
    if (fast || s % 2 === 0 || s === 5) {
      const n = ch[ARP[s]] + 12;
      tone(midi(n), e * 1.6, { type: 'sine', gain: 0.045, at });
      tone(midi(n + 12), e * 0.6, { type: 'sine', gain: 0.012, at });
    }
    if (fast && s % 2 === 1) noise(0.04, { gain: 0.02, freq: 7000, q: 0.8, at, type: 'highpass' });
    music.step++;
    music.next += e;
  }
}

// ---- main loop -----------------------------------------------------------------
vn.loop((dt, t) => {
  W = c.width; H = c.height; S = Math.min(W / 1920, H / 1080);
  update(dt);
  ctx.setTransform(c.dpr, 0, 0, c.dpr, 0, 0);
  background();
  const tt = now();
  if (G.phase === 'lobby') renderLobby(tt);
  else if (G.phase === 'draw' || G.phase === 'pencils') renderDraw(tt);
  else if (G.phase === 'vote' || G.phase === 'reveal') renderVote(tt);
  else if (G.phase === 'scores') renderScores(tt);
  else renderFinal(tt);
  drawParticles();
});

vn.ready();
