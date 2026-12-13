// The Gilded Ladder: a candlelit soirée where the court climbs a ladder of rank.
// Guests are announced one by one. Greet each as their rank deserves, compared with YOUR rank:
//   a guest at or above you → curtsy · beneath you → flutter your fan · masked scandal → snub.
// Right (and first) climbs; a faux pas tumbles you two rungs. The Queen arrives last, and her
// highest courtier is crowned Royal Favourite.
import vn from '/sdk/vibenight.js';
import * as sfx from './sound.js';
import * as A from './art.js';

const { LAY, VW, VH, SERIF, TIERS } = A;
const TITLE = 'The Gilded Ladder';
const TITLES = ['Nobody', 'Chevalier', 'Baron·ne', 'Comte·sse', 'Marquis·e', 'Duc·hesse', 'Prince·sse', 'Royal Favourite'];
const SHORT = [...TITLES.slice(0, 7), 'Favourite'];
const TOP = TIERS - 1;
const N_GUESTS = 16;                 // then Her Majesty
const ACTIONS = ['curtsy', 'fan', 'snub'];
const APPROVE = new Set(['👏', '❤️', '😍', '🎉', '👍']);
const SCANDALOUS = new Set(['😱', '💀', '👎', '🤯']);

const GUESTS = [
  { name: 'Jacques the Gardener', tier: 0, sex: 'm', look: 'gardener', color: '#a8c48a' },
  { name: 'Lisette the Milkmaid', tier: 0, sex: 'f', look: 'milkmaid', color: '#f3c7a8' },
  { name: 'Chevalier Croissant', tier: 1, sex: 'm', look: 'medal', color: '#d9b26a' },
  { name: 'Dame Dragée', tier: 1, sex: 'f', look: 'medal', color: '#c9b6ea', plume: '#f4a9bd' },
  { name: 'Baron de Brioche', tier: 2, sex: 'm', look: 'monocle', color: '#e0a86a' },
  { name: 'Baronne de Bonbon', tier: 2, sex: 'f', look: 'monocle', color: '#f4a9bd', plume: '#9fd3c1' },
  { name: 'Comte de Vol-au-Vent', tier: 3, sex: 'm', look: 'plume', color: '#9fc4e6', plume: '#ffffff' },
  { name: 'Comtesse de Macaron', tier: 3, sex: 'f', look: 'plume-medal', color: '#a8dcc8', plume: '#f4a9bd' },
  { name: 'Marquis de Mille-Feuille', tier: 4, sex: 'm', look: 'tricorn', color: '#e9d7a8', plume: '#ffffff' },
  { name: 'Marquise Madeleine', tier: 4, sex: 'f', look: 'plume', color: '#f6c48f', plume: '#ffffff' },
  { name: 'Duc de Crème Brûlée', tier: 5, sex: 'm', look: 'ermine', color: '#b33a52' },
  { name: "Duchesse d'Éclair", tier: 5, sex: 'f', look: 'ermine', color: '#7d5ab8', plume: '#f4a9bd' },
  { name: 'Prince Profiterole', tier: 6, sex: 'm', look: 'crown', color: '#3a63b8' },
  { name: 'Princesse Praline', tier: 6, sex: 'f', look: 'tiara', color: '#f08db0', plume: '#fff4c8' },
].map(g => ({ ...g, kind: 'noble' }));
const POODLE = { name: 'Bijou, the Royal Poodle', tier: TOP, kind: 'royal', look: 'poodle', sex: 'f', color: '#ffffff' };
const SCANDALS = [
  { name: 'The Masked Stranger', sex: 'm', color: '#3a2030', plume: '#d62845' },
  { name: 'Madame Rumeur', sex: 'f', color: '#7a1f3d', plume: '#d62845' },
  { name: 'Comte de Cancan', sex: 'm', color: '#4a1a40', plume: '#d62845' },
  { name: 'Baronne Bavarde', sex: 'f', color: '#5e2a5e', plume: '#d62845' },
].map(g => ({ ...g, kind: 'scandal', tier: -1 }));
const QUEEN = { name: 'Her Majesty the Queen', tier: TOP + 1, kind: 'queen', sex: 'f', color: '#3b5bb5', plume: '#ffffff' };

// Regulars of the court: rivals when the room is small, and the lobby's demonstration.
const NPCS = [
  { id: 'npc-0', name: 'Pompadoodle', gown: '#c9b2e6', attire: 'gown', skill: 0.84, speed: [1100, 2300], demoTier: 5 },
  { id: 'npc-1', name: 'Fanfreluche', gown: '#8fcfb8', attire: 'coat', skill: 0.78, speed: [1200, 2500], demoTier: 3 },
  { id: 'npc-2', name: 'Frou-Frou', gown: '#f6bd9a', attire: 'gown', skill: 0.7, speed: [1000, 2200], demoTier: 2 },
  { id: 'npc-3', name: 'Abbé Bonbon', gown: '#f2d98a', attire: 'coat', skill: 0.8, speed: [1200, 2400], demoTier: 6, extra: true },
  { id: 'npc-4', name: 'Meringue', gown: '#a9c8ee', attire: 'gown', skill: 0.8, speed: [1200, 2400], demoTier: 1, extra: true },
];
const byName = n => [...GUESTS, ...SCANDALS, POODLE].find(g => g.name === n);
const DEMO = ["Duchesse d'Éclair", 'Jacques the Gardener', 'The Masked Stranger', 'Marquise Madeleine', 'Bijou, the Royal Poodle', 'Baron de Brioche', 'Prince Profiterole', 'Comte de Vol-au-Vent'].map(byName);

const vis = A.mulberry((Date.now() & 0xffffff) + 7);   // looks only; decisions use vn.random()
const R = () => vn.random();
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const ease = u => (u < 0.5 ? 2 * u * u : 1 - Math.pow(-2 * u + 2, 2) / 2);

// ---- state ------------------------------------------------------------------------------
let alive = true;
const court = new Map();   // id → courtier
let seq = 0;
const G = {
  mode: 'lobby',           // lobby | opening | game | crowning | over
  stage: 'idle',           // idle | doors | window | verdict
  stageAt: 0, nextAt: 0,
  gi: -1, guest: null, finale: false, demoI: 0,
  doorsMs: 800, win: 3000, openAt: 0, openServer: 0, verdictMs: 2000,
  acts: new Map(), res: new Map(), npcPlan: new Map(),
  double: false, pendingDouble: false, pendingScandal: false,
  lastTier: -9, lastKind: '', poodleUsed: false, recent: [],
  winner: null, ended: false,
};
const meters = { applause: 0, scandal: 0, shownA: 0, shownS: 0 };
const fx = { parts: [], banner: null, blush: 0, flare: 0, giggle: 0, circular: [] };

const humans = () => [...court.values()].filter(c => !c.npc && !c.gone);
const present = () => [...court.values()].filter(c => !c.gone && !c.leaving);
const need = () => 6 + humans().length;

function addCourtier(base) {
  const c = {
    tier: 0, grace: 0, good: 0, faux: 0, firsts: 0, seq: seq++, gone: false, leaving: false,
    x: LAY.slotX0 - 60, y: LAY.rail(0), tx: null, ty: null, move: null, anim: null, stamp: null, wob: 0, alpha: 0, crowned: false,
    ...base,
  };
  court.set(c.id, c);
  return c;
}
for (const n of NPCS) {
  const c = addCourtier({ ...n, npc: true, color: n.gown, tier: n.demoTier });
  c.alpha = 1;
}

// ---- guests -------------------------------------------------------------------------------
function guestTitle(g) {
  if (g.kind === 'scandal') return 'Scandalous!';
  if (g.kind === 'queen') return 'Above all';
  if (g.kind === 'royal') return 'Royal Favourite (a poodle)';
  return TITLES[g.tier];
}
function correctFor(tier, g) {
  if (g.kind === 'scandal') return 'snub';
  return g.tier >= tier ? 'curtsy' : 'fan';
}

function pickGuest(i) {
  const pool = (list, avoid) => {
    const ok = list.filter(g => !avoid.includes(g.name));
    return ok.length ? ok : list;
  };
  if (i === 0) return pool(GUESTS.filter(g => g.tier >= 5), [])[Math.floor(R() * 4)];
  if (G.pendingScandal) { G.pendingScandal = false; return pool(SCANDALS, G.recent)[Math.floor(R() * 2)]; }
  if (i >= 2 && G.lastKind !== 'scandal' && R() < 0.17) return pool(SCANDALS, G.recent)[Math.floor(R() * 2)];
  if (i >= 4 && !G.poodleUsed && R() < 0.1) { G.poodleUsed = true; return POODLE; }
  // a noble ranked near the courtiers, so the court splits between curtsies and fans
  const tiers = (humans().length ? humans() : present()).map(c => c.tier);
  const pivot = tiers[Math.floor(R() * tiers.length)] ?? 0;
  const offs = [-2, -1, -1, 0, 0, 1, 1, 2];
  let t = clamp(pivot + offs[Math.floor(R() * offs.length)], 0, TOP - 1);
  if (t === G.lastTier) t = t === 0 ? 1 : t === TOP - 1 ? t - 1 : t + (R() < 0.5 ? -1 : 1);
  const options = pool(GUESTS.filter(g => g.tier === t), G.recent);
  return options[Math.floor(R() * options.length)];
}

// ---- phones -------------------------------------------------------------------------------
function ranked() {
  return present().sort((a, b) => (b.tier - a.tier) || (b.grace - a.grace) || (a.seq - b.seq));
}
function snapshot(id) {
  const c = court.get(id);
  const now = performance.now();
  const s = { s: G.mode === 'game' ? G.stage : G.mode, gi: G.gi + 1, gn: N_GUESTS, finale: G.finale, tier: c?.tier ?? 0, title: TITLES[c?.tier ?? 0], attire: c?.attire ?? 'gown' };
  if (G.mode === 'lobby') s.s = 'lobby';
  if (G.guest && (G.stage === 'window' || G.stage === 'verdict') && G.mode !== 'lobby') {
    s.guest = { name: G.guest.name, title: guestTitle(G.guest), kind: G.guest.kind };
  }
  if (G.mode === 'game' && G.stage === 'window') {
    s.ends = Math.max(0, Math.round(G.win - (now - G.openAt)));
    s.win = G.win;
  }
  s.mine = G.mode === 'lobby' ? null : G.acts.get(id)?.a ?? null;
  if (G.stage === 'verdict' && G.mode !== 'lobby') s.res = G.res.get(id) ?? null;
  s.double = G.double;
  if (c && G.mode !== 'lobby') {
    const list = ranked();
    s.rank = list.indexOf(c) + 1;
    s.of = list.length;
    s.grace = c.grace;
    s.good = c.good;
    s.faux = c.faux;
  }
  if (G.mode === 'over' || G.mode === 'crowning') s.winner = G.winner?.name ?? null;
  return s;
}
const send = id => { const c = court.get(id); if (c && !c.npc && !c.gone) vn.phoneState(id, snapshot(id)); };
const sendAll = () => { for (const c of humans()) send(c.id); };

// ---- the turn: doors → window → verdict ---------------------------------------------------
function startTurn(now) {
  let g;
  if (G.mode === 'lobby') {
    g = DEMO[G.demoI++ % DEMO.length];
    G.doorsMs = 700;
    G.win = 2300;
    G.verdictMs = 1700;
  } else {
    if (G.mode === 'opening') G.mode = 'game';
    if (G.mode !== 'game') return;
    if (!humans().length) { finishEmpty(); return; }
    G.gi++;
    const left = vn.timeLeft();
    G.finale = G.gi >= N_GUESTS || (G.gi >= 3 && Number.isFinite(left) && left < 14);
    g = G.finale ? QUEEN : pickGuest(G.gi);
    G.doorsMs = G.finale ? 1700 : 800;
    G.win = G.finale ? 3300 : Math.round(3400 - 1200 * clamp(G.gi / (N_GUESTS - 1), 0, 1));
    G.verdictMs = G.finale ? 2400 : 2000;
    G.double = G.pendingDouble && !G.finale;
    if (G.double) G.pendingDouble = false;
    G.lastKind = g.kind;
    if (g.kind === 'noble') G.lastTier = g.tier;
    G.recent = [...G.recent.slice(-5), g.name];
  }
  G.guest = g;
  G.stage = 'doors';
  G.stageAt = now;
  G.acts = new Map();
  G.res = new Map();
  G.npcPlan = new Map();
  if (G.mode === 'game') {
    if (G.finale) { sfx.herald('queen'); banner('Her Majesty the Queen!', 'Curtsy, everyone: the final guest', '#2a4a9a'); }
    else sfx.knocks();
    sendAll();
  }
}

function openWindow(now) {
  G.stage = 'window';
  G.stageAt = now;
  G.openAt = now;
  G.openServer = vn.serverNow();
  const g = G.guest;
  const demo = G.mode === 'lobby';
  for (const c of present()) {
    if (!c.npc) continue;
    if (!demo && !G.inGame?.has(c.id)) continue;
    const pick = demo ? vis : R;
    if (!demo && pick() < 0.05) continue;          // lost in conversation
    const want = correctFor(c.tier, g);
    let a = want;
    if (pick() > (demo ? (c.id === 'npc-2' ? 0.7 : 1) : c.skill)) {
      const wrong = g.kind === 'scandal' ? ['curtsy', 'fan'] : [want === 'curtsy' ? 'fan' : 'curtsy', want === 'curtsy' ? 'fan' : 'curtsy', 'snub'];
      a = wrong[Math.floor(pick() * wrong.length)];
    }
    const [lo, hi] = c.speed;
    G.npcPlan.set(c.id, { at: lo + pick() * (hi - lo), a });
  }
  if (!demo) {
    sfx.herald(g.kind);
    if (g.kind === 'scandal') circular(`Oh là là… ${g.name} slips in behind a mask.`);
    sendAll();
  }
}

function act(id, a, at = null) {
  const c = court.get(id);
  if (!c || c.gone || !ACTIONS.includes(a)) return;
  const now = performance.now();
  c.anim = { a, t0: now };
  sfx.gesture(a);
  if (a === 'snub') puffText(c, 'hmph!');
  if (a === 'fan') for (let i = 0; i < 3; i++) fx.parts.push({ k: 'gold', x: c.x - 8 + vis() * 6, y: c.y - 50, vx: -10 - vis() * 20, vy: -10 - vis() * 20, life: 0.6, max: 0.6, s: 3 });
  // in the lobby, people practise: their courtier shows off, nothing is judged
  if (G.mode === 'lobby' && !c.npc) {
    c.stamp = { text: a === 'curtsy' ? 'Curtsy!' : a === 'fan' ? 'Flutter!' : 'Hmph!', tone: 'plain', t0: now };
    return;
  }
  if (G.stage !== 'window' || G.acts.has(id)) return;
  const t = Math.max(0, (at ?? vn.serverNow()) - G.openServer);
  G.acts.set(id, { a, t: c.npc ? t : Math.min(t, now - G.openAt + 50) });
  if (!c.npc) { vn.vibrate(id, 20); send(id); }
}

function closeWindow(now) {
  G.stage = 'verdict';
  G.stageAt = now;
  const g = G.guest;
  const demo = G.mode === 'lobby';
  const scale = G.double ? 2 : 1;
  const list = present().filter(c => demo || !c.npc || G.inGame?.has(c.id));
  const right = [];
  let anyFaux = false;
  for (const c of list) {
    const got = G.acts.get(c.id);
    const want = correctFor(c.tier, g);
    if (!got) {
      if (!demo && !c.npc) G.res.set(c.id, { ok: null, label: 'Unnoticed', why: `You let ${g.name} pass without a greeting.`, delta: 0, tier: c.tier, title: TITLES[c.tier] });
      continue;
    }
    if (got.a === want) right.push([c, got]);
    else {
      anyFaux = true;
      const [label, why] = fauxPas(got.a, want, g, c.tier);
      if (demo) { c.stamp = { text: 'Faux pas!', tone: 'bad', t0: now }; c.wob = now; powder(c); continue; }
      const from = c.tier;
      c.tier = Math.max(0, c.tier - 2);
      c.grace = Math.max(0, c.grace - 40);
      c.faux++;
      c.wob = now;
      c.stamp = { text: label, tone: 'bad', t0: now, delta: c.tier - from };
      powder(c);
      if (!c.npc) G.res.set(c.id, { ok: false, label, why, delta: c.tier - from, tier: c.tier, title: TITLES[c.tier] });
      if (!c.npc || vis() < 0.5) circular(`${c.name} ${fauxLine(got.a, want, g)}`);
    }
  }
  right.sort((a, b) => a[1].t - b[1].t);
  right.forEach(([c, got], i) => {
    const first = i === 0 && list.length > 1;
    if (demo) { c.stamp = { text: got.a === 'curtsy' ? 'Curtsy ✓' : got.a === 'fan' ? 'Fan ✓' : 'Snub ✓', tone: 'good', t0: now }; return; }
    const from = c.tier;
    c.tier = Math.min(TOP, c.tier + scale * (first ? 2 : 1));
    const quick = Math.round(100 * clamp(1 - got.t / G.win, 0, 1));
    c.grace += scale * (50 + quick + (first ? 50 : 0));
    c.good++;
    if (first) c.firsts++;
    const label = first ? 'Precedence!' : got.a === 'curtsy' ? 'Gracious!' : got.a === 'fan' ? 'Poised!' : 'Cutting!';
    c.stamp = { text: label, tone: first ? 'first' : 'good', t0: now, delta: c.tier - from };
    if (c.tier > from) sparkleUp(c);
    if (!c.npc) G.res.set(c.id, { ok: true, first, label, why: goodLine(got.a, g, c, from, first), delta: c.tier - from, tier: c.tier, title: TITLES[c.tier] });
    if (first && (!c.npc || vis() < 0.4)) circular(`${c.name} greets ${g.name} first. Exquisite.`);
    if (c.tier === TOP && from < TOP) circular(`${c.name} is now the Royal Favourite!`);
  });
  if (!demo) {
    if (right.length) sfx.gracious(right.length > 0);
    if (anyFaux) setTimeout(() => sfx.fauxPas(), right.length ? 220 : 0);
    if (G.double) circular('The court applauded: favour was doubled.');
    sendAll();
  }
}

function fauxPas(did, want, g, mine) {
  if (g.kind === 'queen' || g.kind === 'royal') return ['Lèse-majesté!', did === 'snub' ? 'You snubbed royalty! Everyone curtsies to royals.' : 'You fanned at royalty! Everyone curtsies to royals.'];
  if (g.kind === 'scandal') return ['Tainted!', did === 'curtsy' ? 'You curtsied to a scandal! Masked guests get snubbed.' : 'You flirted with a scandal! Masked guests get snubbed.'];
  if (did === 'snub') return ['Outrage!', `You snubbed a respectable ${TITLES[g.tier]}!`];
  if (want === 'curtsy') return ['Insolent!', `You fanned at a ${TITLES[g.tier]}, ${g.tier === mine ? 'your equal' : 'your better'}!`];
  return ['Grovelling!', `You curtsied to a ${TITLES[g.tier]}, beneath your ${TITLES[mine]}!`];
}
function fauxLine(did, want, g) {
  if (g.kind === 'queen' || g.kind === 'royal') return did === 'snub' ? `snubbed ${g.kind === 'queen' ? 'the Queen' : 'Bijou'}. Lèse-majesté!` : `fanned at ${g.kind === 'queen' ? 'the Queen' : 'Bijou'}. Lèse-majesté!`;
  if (g.kind === 'scandal') return did === 'curtsy' ? `curtsied to ${g.name}. Tainted!` : `fluttered at ${g.name}. Tainted!`;
  if (did === 'snub') return `snubbed ${g.name}. Outrage!`;
  if (want === 'curtsy') return `fanned at ${g.name}. Insolent!`;
  return `curtsied to ${g.name}. How grovelling!`;
}
function goodLine(a, g, c, from, first) {
  const lead = first ? 'First, and perfect. ' : '';
  if (a === 'snub') return `${lead}You cut ${g.name} dead. Delicious.`;
  if (a === 'fan') return `${lead}A cool flutter for a mere ${TITLES[g.tier]}.`;
  if (g.kind === 'queen') return `${lead}A curtsy fit for Her Majesty.`;
  if (g.kind === 'royal') return `${lead}Even Bijou outranks you. Wise.`;
  if (g.tier === from) return `${lead}A curtsy between equals.`;
  return `${lead}A graceful curtsy to your better.`;
}

function finishEmpty() {
  if (G.ended) return;
  G.ended = true;
  G.mode = 'over';
  vn.end({ message: 'Every guest has retired for the evening. The candles gutter out.' });
}

function startCrowning(now) {
  G.mode = 'crowning';
  G.stage = 'idle';
  G.guest = QUEEN;
  const list = ranked().filter(c => !c.npc || G.inGame?.has(c.id));
  const top = list[0];
  G.winner = top ?? null;
  if (top) {
    top.crowned = true;
    top.special = { x: LAY.throne.x + 108, y: LAY.rail(TOP) };
    top.stamp = { text: 'Royal Favourite!', tone: 'first', t0: now };
    banner(`${top.name}`, `is crowned Royal Favourite!`, '#b8862c');
    circular(`The Queen beckons ${top.name} to her side.`);
  }
  for (let i = 0; i < 80; i++) petal(LAY.inner.x + vis() * LAY.inner.w, LAY.inner.y - vis() * 200);
  sfx.crown();
  vn.busy();
  sendAll();
  setTimeout(() => finish(), 3800);
}

function finish() {
  if (G.ended) return;
  G.ended = true;
  G.mode = 'over';
  const list = ranked().filter(c => !c.npc || G.inGame?.has(c.id));
  const top = list[0];
  const scores = list.slice(0, 16).map(c => ({ name: c.npc ? `${c.name} ✦` : c.name, score: `${SHORT[c.tier]} · ${c.grace}`, color: c.npc ? '#d8c8a8' : c.color }));
  sendAll();
  if (!top) { vn.end({ message: 'The court is empty. The Queen dines alone.' }); return; }
  const tied = list.filter(c => c.tier === top.tier && c.grace === top.grace);
  const winner = tied.map(c => c.name).join(' & ').slice(0, 40);
  let message;
  if (top.npc) message = `An old hand of the court keeps the Queen's ear. Rematch?`;
  else if (tied.length > 1) message = `Tied for the Queen's favour as ${TITLES[top.tier]}. Scandalous!`;
  else message = `${TITLES[top.tier]} with ${top.grace} grace · ${top.good} perfect greeting${top.good === 1 ? '' : 's'}, ${top.faux} faux pas`;
  vn.end({ winner, message: message.slice(0, 120), scores });
}

// ---- engine hooks ----------------------------------------------------------------------------
vn.onJoin(p => {
  let c = court.get(p.id);
  if (c) Object.assign(c, { name: p.name, color: p.color, gone: false, leaving: false });
  else {
    c = addCourtier({ id: p.id, name: p.name, color: p.color, gown: p.color, npc: false, attire: p.index % 2 ? 'coat' : 'gown' });
    c.x = LAY.slotX0 - 40;
    if (G.mode === 'game' || G.mode === 'opening') circular(`${p.name} arrives at the soirée, a mere Nobody.`);
  }
  sfx.sparkle();
  send(p.id);
});
vn.onLeave(p => {
  const c = court.get(p.id);
  if (!c) return;
  c.gone = true;
});

const padPrev = new Map();
vn.onInput((p, input) => {
  if (input.type === 'custom') {
    const d = input.data ?? {};
    if (d.t === 'hello') send(p.id);
    else if (d.t === 'act') act(p.id, d.a, input.at);
    else if (d.t === 'attire') {
      const c = court.get(p.id);
      if (c && (d.v === 'gown' || d.v === 'coat')) { c.attire = d.v; send(p.id); }
    }
  } else if (input.type === 'pad') {
    const b = input.buttons ?? [];
    const cur = [!!(b[0] || input.a), !!(b[1] || input.b), !!b[2]];
    const prev = padPrev.get(p.id) ?? [false, false, false];
    padPrev.set(p.id, cur);
    for (let i = 0; i < 3; i++) if (cur[i] && !prev[i]) { act(p.id, ACTIONS[i], input.at); break; }
  }
});

vn.onReact(emoji => {
  if (APPROVE.has(emoji)) {
    meters.applause++;
    for (let i = 0; i < 10; i++) gold(LAY.inner.x + vis() * LAY.inner.w, LAY.rail(0) + 10);
    if (emoji === '❤️' || emoji === '😍') for (let i = 0; i < 8; i++) petal(LAY.inner.x + vis() * LAY.inner.w, LAY.inner.y);
    sfx.sparkle();
  } else if (SCANDALOUS.has(emoji)) {
    meters.scandal++;
    fx.blush = Math.min(1, fx.blush + 0.35);
    sfx.gesture('fan');
  } else if (emoji === '🔥') {
    fx.flare = 1;
  } else if (emoji === '😂') {
    fx.giggle = 1;
  } else {
    gold(LAY.inner.x + vis() * LAY.inner.w, LAY.rail(0));
  }
  const n = need();
  if (meters.applause >= n) {
    meters.applause = 0;
    G.pendingDouble = true;
    banner('The court applauds!', 'The next guest grants double favour', '#b8862c');
    sfx.applause(1.6, 0.05);
    circular('Applause ripples through the salon.');
  }
  if (meters.scandal >= n) {
    meters.scandal = 0;
    G.pendingScandal = true;
    banner('Scandal is in the air…', 'A masked guest will come. Snub them!', '#7a1f3d');
    sfx.scandalSting();
    circular('Whispers spread behind the fans…');
  }
});

vn.onStart(() => {
  if (G.mode !== 'lobby') return;
  G.mode = 'opening';
  G.stage = 'idle';
  G.guest = null;
  G.acts = new Map();
  G.npcPlan = new Map();
  const h = humans().length;
  const keep = clamp(4 - h, 0, 3);
  G.inGame = new Set();
  for (const n of NPCS) {
    const c = court.get(n.id);
    if (!n.extra && NPCS.indexOf(n) < keep) { c.tier = 0; c.grace = 0; G.inGame.add(c.id); }
    else c.leaving = true;
  }
  for (const c of humans()) { c.tier = 0; c.grace = 0; c.stamp = null; }
  const now = performance.now();
  G.nextAt = now + 2800;
  sfx.start();
  sfx.applause(1.2, 0.04);
  banner('The soirée begins!', 'Everyone arrives a Nobody. Climb!', '#b8862c');
  circular('The doors open. The candles are lit.');
  sendAll();
});

vn.onEnd(() => {
  alive = false;
  sfx.stop();
});

// ---- effects ----------------------------------------------------------------------------------
function banner(text, sub, color) { fx.banner = { text, sub, color, t0: performance.now() }; }
function circular(line) {
  fx.circular.push({ line, t0: performance.now() });
  if (fx.circular.length > 5) fx.circular.shift();
}
function puffText(c, text) { fx.parts.push({ k: 'text', text, x: c.x + 10, y: c.y - 62, vx: 14, vy: -22, life: 1, max: 1 }); }
function powder(c) {
  for (let i = 0; i < 12; i++) fx.parts.push({ k: 'powder', x: c.x + (vis() - 0.5) * 12, y: c.y - 58 + (vis() - 0.5) * 10, vx: (vis() - 0.5) * 60, vy: -20 - vis() * 30, r: 3 + vis() * 5, life: 1.1, max: 1.1 });
}
function sparkleUp(c) { for (let i = 0; i < 14; i++) gold(c.x + (vis() - 0.5) * 30, c.y - vis() * 60); }
function gold(x, y) { fx.parts.push({ k: 'gold', x, y, vx: (vis() - 0.5) * 50, vy: -40 - vis() * 90, life: 1.2 + vis() * 0.8, max: 2, s: 2 + vis() * 3 }); }
function petal(x, y) {
  const colors = ['#f7b6c8', '#fbd3de', '#f39ab4', '#fff0f4', '#f6c8a8'];
  fx.parts.push({ k: 'petal', x, y, vx: (vis() - 0.5) * 40, vy: 30 + vis() * 50, rot: vis() * 6, vr: (vis() - 0.5) * 4, life: 6, max: 6, s: 4 + vis() * 4, c: colors[Math.floor(vis() * colors.length)] });
}

// ---- update ------------------------------------------------------------------------------------
function update(now, dt) {
  switch (G.stage) {
    case 'idle':
      if ((G.mode === 'lobby' || G.mode === 'opening' || G.mode === 'game') && now >= G.nextAt) startTurn(now);
      break;
    case 'doors':
      if (now - G.stageAt >= G.doorsMs) openWindow(now);
      break;
    case 'window': {
      const el = now - G.openAt;
      for (const [id, plan] of G.npcPlan) if (el >= plan.at && !G.acts.has(id)) act(id, plan.a, G.openServer + plan.at);
      const who = present().filter(c => G.mode === 'lobby' ? c.npc : (!c.npc || G.inGame?.has(c.id)));
      const everyone = who.length && who.every(c => G.acts.has(c.id) || (c.npc && !G.npcPlan.has(c.id)));
      if (el >= G.win || (everyone && el > 700 && G.mode !== 'lobby')) closeWindow(now);
      break;
    }
    case 'verdict':
      if (now - G.stageAt >= G.verdictMs) {
        if (G.mode === 'game' && G.finale) { startCrowning(now); break; }
        G.stage = 'idle';
        G.nextAt = now + (G.mode === 'lobby' ? 600 : 350);
        if (G.mode === 'game') sendAll();
      }
      break;
  }
  // meters ease toward their counts
  meters.shownA += (meters.applause / need() - meters.shownA) * Math.min(1, dt * 5);
  meters.shownS += (meters.scandal / need() - meters.shownS) * Math.min(1, dt * 5);
  fx.blush = Math.max(0, fx.blush - dt * 0.5);
  fx.flare = Math.max(0, fx.flare - dt * 0.6);
  fx.giggle = Math.max(0, fx.giggle - dt * 0.8);
  // courtiers who left fade away
  for (const c of court.values()) {
    const target = c.gone || c.leaving ? 0 : 1;
    c.alpha += (target - c.alpha) * Math.min(1, dt * 3);
  }
}

// ---- drawing ----------------------------------------------------------------------------------
const cv = vn.canvas({ background: '#1a0c05' });
const staticCv = document.createElement('canvas');
let lay = { W: 0, H: 0, dpr: 0, S: 1, ox: 0, oy: 0 };
function relayout() {
  const W = cv.width, H = cv.height, dpr = cv.dpr;
  if (W === lay.W && H === lay.H && dpr === lay.dpr) return;
  const S = Math.min(W / VW, H / VH);
  lay = { W, H, dpr, S, ox: (W - VW * S) / 2, oy: (H - VH * S) / 2 };
  A.buildStatic(staticCv, W, H, dpr, S, lay.ox, lay.oy, TITLES, TITLE);
}
// Where the engine's info box starts (virtual y), if it sits under the herald's column.
function infoTop() {
  const r = vn.overlays?.info;
  if (!r || !r.w || !r.h) return Infinity;
  const vx = (r.x - lay.ox) / lay.S, vy = (r.y - lay.oy) / lay.S, vw = r.w / lay.S;
  return vx < 740 && vx + vw > 100 ? vy : Infinity;
}

const birds = Array.from({ length: 5 }, (_, i) => ({ x: LAY.inner.x + vis() * LAY.inner.w, y: 300 + i * 85 + vis() * 40, v: 40 + vis() * 40, ph: vis() * 6, c: ['#8fb8e8', '#f4a9bd', '#a8dcc8', '#f6d08a', '#c9b6ea'][i], dir: i % 2 ? -1 : 1 }));
const flies = Array.from({ length: 4 }, (_, i) => ({ x: LAY.inner.x + 100 + i * 220, y: 900, ph: vis() * 6, c: ['#f7a8c4', '#fff1a8', '#b9d8ff', '#e0c3ff'][i] }));

function drawSkyLife(ctx, dt, t) {
  const I = LAY.inner;
  ctx.save();
  ctx.beginPath();
  ctx.rect(I.x, I.y, I.w, I.h);
  ctx.clip();
  for (const b of birds) {
    b.x += b.v * b.dir * dt;
    b.ph += dt * 9;
    if (b.dir > 0 && b.x > I.x + I.w + 30) b.x = I.x - 30;
    if (b.dir < 0 && b.x < I.x - 30) b.x = I.x + I.w + 30;
    A.drawBird(ctx, b.x, b.y + Math.sin(t * 1.3 + b.ph) * 10, 1.3, b.ph, b.c, b.dir);
  }
  for (const f of flies) {
    f.ph += dt * 14;
    const fx_ = f.x + Math.sin(t * 0.5 + f.ph * 0.02) * 70;
    const fy = f.y + Math.sin(t * 1.7 + f.ph * 0.05) * 22;
    A.drawButterfly(ctx, fx_, fy, 1.5, f.ph, f.c);
  }
  ctx.restore();
}

function guestVisible() {
  return G.guest && (G.stage === 'window' || G.stage === 'verdict' || G.mode === 'crowning' || G.mode === 'over');
}

function drawBand(ctx, now, t) {
  const g = G.guest;
  if (!g || !(G.stage === 'window' || G.stage === 'verdict')) return;
  const appear = clamp((now - G.openAt) / 300, 0, 1);
  const x0 = LAY.railX0, x1 = LAY.railX1;
  if (g.kind === 'scandal') {
    const I = LAY.inner;
    ctx.fillStyle = `rgba(190,30,80,${0.1 * appear})`;
    ctx.fillRect(I.x, I.y, I.w, I.h);
    ctx.font = `italic 600 26px ${SERIF}`;
    ctx.textAlign = 'center';
    for (let i = 0; i < 6; i++) {
      const px = 1000 + ((i * 173 + t * 30) % 700), py = 200 + i * 120 + Math.sin(t * 2 + i) * 12;
      ctx.fillStyle = `rgba(140,20,60,${0.45 * appear})`;
      ctx.fillText(i % 2 ? 'psst…' : 'oh là là…', px, py);
    }
    return;
  }
  const frac = G.stage === 'window' ? clamp(1 - (now - G.openAt) / G.win, 0, 1) : 0;
  if (g.kind === 'queen') {
    const { x, y } = LAY.throne;
    const rg = ctx.createRadialGradient(x, y - 70, 10, x, y - 70, 220);
    rg.addColorStop(0, `rgba(255,240,180,${0.7 * appear})`);
    rg.addColorStop(1, 'rgba(255,240,180,0)');
    ctx.fillStyle = rg;
    ctx.fillRect(x - 220, y - 290, 440, 440);
    return;
  }
  const y = LAY.rail(g.tier);
  const top = y - 84, h = 88;
  const gg = ctx.createLinearGradient(0, top, 0, y + 4);
  gg.addColorStop(0, 'rgba(255,215,110,0)');
  gg.addColorStop(1, `rgba(255,205,90,${0.42 * appear})`);
  ctx.fillStyle = gg;
  ctx.fillRect(x0, top, x1 - x0, h);
  const cx = (x0 + x1) / 2, half = (x1 - x0) / 2 * frac;
  if (half > 0) {
    const gl = ctx.createLinearGradient(0, top, 0, y + 4);
    gl.addColorStop(0, 'rgba(255,240,170,0)');
    gl.addColorStop(1, `rgba(255,236,150,${0.55 * appear})`);
    ctx.fillStyle = gl;
    ctx.fillRect(cx - half, top, half * 2, h);
    ctx.fillStyle = `rgba(255,252,225,${appear})`;
    ctx.fillRect(cx - half, y - 4, half * 2, 4);
  }
  // a glowing frame around the matching plaque
  ctx.strokeStyle = `rgba(255,250,210,${0.9 * appear * (0.7 + 0.3 * Math.sin(t * 8))})`;
  ctx.lineWidth = 4;
  ctx.strokeRect(LAY.plaque.x - 5, y - LAY.plaque.h - 9, LAY.plaque.w + 10, LAY.plaque.h + 10);
  if (G.mode === 'lobby' || G.gi < 3) {
    ctx.font = `italic 700 19px ${SERIF}`;
    ctx.textAlign = 'right';
    ctx.textBaseline = 'middle';
    const tx = x1 - 12;
    if (g.tier < TOP) {
      pill(ctx, tx, top - 12, '▲ above the guest: flutter your fan', '#2f6a5a', '#effff8', 'right');
    }
    pill(ctx, tx, y + 26, '▼ at or below the guest: curtsy', '#9c3858', '#fff0f4', 'right');
  }
}

function pill(ctx, x, y, text, bg, fg, align = 'center', h = 26) {
  const w = ctx.measureText(text).width + 18;
  const left = align === 'right' ? x - w : align === 'left' ? x : x - w / 2;
  ctx.fillStyle = bg;
  ctx.beginPath();
  ctx.roundRect(left, y - h / 2, w, h, h / 2);
  ctx.fill();
  ctx.fillStyle = fg;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(text, left + w / 2, y + 1);
}

function drawGuestOnLadder(ctx, now, t) {
  const g = G.guest;
  if (!g || g.kind === 'scandal') return;
  const showing = G.stage === 'window' || G.stage === 'verdict' || G.mode === 'crowning' || G.mode === 'over';
  if (g.kind === 'queen') {
    if (!(G.finale || G.mode === 'crowning' || G.mode === 'over')) return;
    const since = G.mode === 'game' && G.stage === 'doors' ? (now - G.stageAt) / G.doorsMs : 1;
    const a = clamp(since * 1.4, 0, 1);
    ctx.save();
    ctx.globalAlpha = a;
    drawQueenFigure(ctx, t);
    ctx.restore();
    return;
  }
  if (!showing) return;
  const a = clamp((now - G.openAt) / 350, 0, 1);
  const x = LAY.guestX - (1 - ease(a)) * 50;
  const y = LAY.rail(g.tier);
  ctx.save();
  ctx.globalAlpha = a;
  const glow = ctx.createRadialGradient(x, y - 40, 4, x, y - 40, 60);
  glow.addColorStop(0, 'rgba(255,245,200,.85)');
  glow.addColorStop(1, 'rgba(255,245,200,0)');
  ctx.fillStyle = glow;
  ctx.fillRect(x - 60, y - 100, 120, 120);
  if (g.look === 'poodle') drawMiniPoodle(ctx, x, y, t);
  else A.drawCourtier(ctx, x, y, { gown: g.color, attire: g.sex === 'm' ? 'coat' : 'gown', k: 1.3, t, plume: g.plume ?? '#ffffff', crowned: g.tier >= 6, idleFan: g.sex === 'f' });
  ctx.restore();
}

function drawMiniPoodle(ctx, x, y, t) {
  const hop = Math.abs(Math.sin(t * 5)) * 4;
  ctx.save();
  ctx.translate(x, y - hop);
  ctx.fillStyle = '#fffdfa';
  for (const [px, py, r] of [[-12, -10, 9], [0, -14, 10], [10, -12, 8], [-16, -2, 4], [14, -2, 4], [-6, -2, 4], [6, -2, 4], [16, -30, 9], [22, -40, 8], [6, -26, 5]]) {
    ctx.beginPath();
    ctx.arc(px, py, r, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = 'rgba(160,150,170,.4)';
    ctx.lineWidth = 0.8;
    ctx.stroke();
  }
  ctx.fillStyle = '#1a1414';
  ctx.beginPath();
  ctx.arc(28, -36, 1.8, 0, Math.PI * 2);
  ctx.arc(30, -40, 1.4, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = '#f07aa0';
  ctx.beginPath();
  ctx.ellipse(18, -50, 5, 3, 0.4, 0, Math.PI * 2);
  ctx.fill();
  A.crownShape(ctx, 22, -48, 12);
  ctx.restore();
}

function drawQueenFigure(ctx, t) {
  const { x, y } = LAY.throne;
  const pulse = 1 + Math.sin(t * 3) * 0.02;
  const g = ctx.createRadialGradient(x, y - 70, 10, x, y - 70, 150);
  g.addColorStop(0, 'rgba(255,248,215,.85)');
  g.addColorStop(1, 'rgba(255,248,215,0)');
  ctx.fillStyle = g;
  ctx.fillRect(x - 150, y - 220, 300, 300);
  const queenAct = G.mode === 'crowning' ? { act: 'fan', p: ((t * 0.6) % 1) } : {};
  A.drawCourtier(ctx, x, y, { gown: '#3b5bb5', attire: 'gown', k: 1.65 * pulse, t, queen: true, crowned: true, idleFan: true, plume: '#ffffff', ...queenAct });
}

// Places each courtier on their rung: sorted by grace, nearest the guest first.
function slotTargets() {
  const byTier = new Map();
  for (const c of court.values()) {
    if (c.alpha < 0.02 && (c.gone || c.leaving)) continue;
    if (c.gone || c.leaving) { c.tx ??= c.x; c.ty ??= c.y; continue; }
    if (c.special) { c.tx = c.special.x; c.ty = c.special.y; continue; }
    if (!byTier.has(c.tier)) byTier.set(c.tier, []);
    byTier.get(c.tier).push(c);
  }
  for (const [tier, list] of byTier) {
    list.sort((a, b) => (b.grace - a.grace) || (a.seq - b.seq));
    const n = list.length;
    let xs;
    let step;
    if (tier === TOP) {
      // either side of the throne, nearest it first
      const tx = LAY.throne.x, half = LAY.throne.half + 30 + (G.winner ? 60 : 0);
      step = 100;
      const spots = s => {
        const r = [], l = [];
        for (let x = tx + half; x <= LAY.slotX1; x += s) r.push(x);
        for (let x = tx - half; x >= LAY.slotX0; x -= s) l.push(x);
        const out = [];
        for (let i = 0; i < Math.max(r.length, l.length); i++) { if (r[i] != null) out.push(r[i]); if (l[i] != null) out.push(l[i]); }
        return out;
      };
      while (spots(step).length < n && step > 26) step -= 4;
      xs = spots(step).slice(0, n);
      while (xs.length < n) xs.push(LAY.slotX1 - xs.length * 4);
    } else {
      const total = LAY.slotX1 - LAY.slotX0;
      step = Math.min(112, total / n);
      const slack = total - step * n;
      const start = LAY.slotX0 + slack / 2 + step / 2 + (tier % 2 ? Math.min(slack / 2, step / 2) : 0);   // stagger rungs so heads miss the names above
      xs = list.map((_, i) => start + i * step);
    }
    list.forEach((c, i) => {
      c.tx = xs[i];
      c.ty = LAY.rail(tier);
      c.step = step;
    });
  }
}

function drawCourt(ctx, now, t) {
  slotTargets();
  const list = [...court.values()].filter(c => c.alpha > 0.02);
  for (const c of list) {
    if (c.tx == null) continue;
    if (!c.move || Math.abs(c.move.tx - c.tx) > 1 || Math.abs(c.move.ty - c.ty) > 1) {
      if (Math.abs(c.x - c.tx) > 1 || Math.abs(c.y - c.ty) > 1) c.move = { fx: c.x, fy: c.y, tx: c.tx, ty: c.ty, t0: now, dur: Math.abs(c.ty - c.y) > 20 ? 900 : 450 };
    }
    if (c.move) {
      const u = clamp((now - c.move.t0) / c.move.dur, 0, 1);
      const e = ease(u);
      c.x = c.move.fx + (c.move.tx - c.move.fx) * e;
      const climb = c.move.ty < c.move.fy - 20;
      const hop = climb ? Math.sin(Math.PI * u) * 34 : Math.abs(c.move.ty - c.move.fy) > 20 ? Math.sin(Math.PI * u) * 12 : 0;
      c.y = c.move.fy + (c.move.ty - c.move.fy) * e - hop;
      if (climb && u < 1 && vis() < 0.3) fx.parts.push({ k: 'gold', x: c.x + (vis() - 0.5) * 10, y: c.y - 20, vx: 0, vy: 10, life: 0.5, max: 0.5, s: 2 });
      if (u >= 1) c.move = null;
    }
  }
  list.sort((a, b) => a.y - b.y);
  for (const c of list) {
    const anim = c.anim;
    let act = null, p = 1;
    if (anim) {
      p = (now - anim.t0) / 900;
      if (p >= 1) c.anim = null;
      else act = anim.a;
    }
    const wobble = c.wob && now - c.wob < 1100 ? 1 - (now - c.wob) / 1100 : 0;
    const giggle = fx.giggle > 0 ? Math.abs(Math.sin(t * 18 + c.seq)) * 3 * fx.giggle : 0;
    const sway = Math.sin(t * 1.6 + c.seq * 1.3) * 0.8;
    A.drawCourtier(ctx, c.x + sway, c.y - giggle, {
      gown: c.gown ?? c.color, attire: c.attire, k: 1.16, t, act, p, wobble, crowned: c.crowned, alpha: c.alpha,
      idleFan: c.npc && c.attire === 'gown' && !act,
    });
  }
  // names under the rail
  for (const c of list) {
    if (c.special) continue;
    ctx.save();
    ctx.globalAlpha = c.alpha;
    const maxW = Math.min(170, Math.max(46, (c.step ?? 84) - 6));
    ctx.font = c.npc ? `italic 600 15px ${SERIF}` : `700 16px ${SERIF}`;
    let name = c.npc ? `${c.name} ✦` : c.name;
    while (ctx.measureText(name).width > maxW - 12 && name.length > 2) name = name.slice(0, -2) + '…';
    const bg = c.npc ? 'rgba(255,250,238,.88)' : c.color;
    const fg = c.npc ? '#6a4a2a' : A.lum(c.color) > 0.6 ? '#2a1810' : '#ffffff';
    pill(ctx, c.x, c.y + 10, name, bg, fg, 'center', 23);
    ctx.restore();
  }
  // a crown for the winner, beside the throne
  for (const c of list) {
    if (!c.special) continue;
    ctx.font = `italic 700 18px ${SERIF}`;
    pill(ctx, c.x, c.y + 9, c.name, c.color ?? '#b8862c', A.lum(c.color ?? '#b8862c') > 0.6 ? '#2a1810' : '#ffffff');
  }
  // verdict stamps
  for (const c of list) {
    const s = c.stamp;
    if (!s) continue;
    const age = (now - s.t0) / 1000;
    const life = s.text === 'Royal Favourite!' ? 6 : 2.1;
    if (age > life) { c.stamp = null; continue; }
    const pop = age < 0.18 ? 0.6 + (age / 0.18) * 0.55 : age < 0.3 ? 1.15 - (age - 0.18) / 0.12 * 0.15 : 1;
    const fade = age > life - 0.4 ? (life - age) / 0.4 : 1;
    ctx.save();
    ctx.globalAlpha = fade * c.alpha;
    ctx.translate(c.x, c.y - 92 - Math.min(age, 0.4) * 10);
    ctx.scale(pop, pop);
    const tone = { good: ['#2f7a5a', '#f2fff8'], first: ['#b8862c', '#fffbe8'], bad: ['#a31d3f', '#fff0f3'], plain: ['rgba(255,250,240,.92)', '#5a3a1a'] }[s.tone];
    ctx.font = `italic 800 ${s.tone === 'first' ? 19 : 17}px ${SERIF}`;
    const txt = s.delta ? `${s.text} ${s.delta > 0 ? '▲' : '▼'}${Math.abs(s.delta)}` : s.text;
    pill(ctx, 0, 0, txt, tone[0], tone[1]);
    ctx.restore();
  }
}

function drawLeft(ctx, now, t) {
  const O = LAY.oval;
  // the cartouche's subtitle
  let sub = 'A soirée at the château';
  if (G.mode === 'opening') sub = 'The doors open…';
  else if (G.mode === 'game') sub = G.finale ? 'The final guest' : `Guest ${G.gi + 1} of ${N_GUESTS}${G.double ? ' · double favour' : ''}`;
  else if (G.mode === 'crowning' || G.mode === 'over') sub = 'The Queen has chosen';
  ctx.font = `600 15px ${SERIF}`;
  if ('letterSpacing' in ctx) ctx.letterSpacing = '3px';
  ctx.fillStyle = G.double && G.mode === 'game' ? '#ffe9a0' : '#e2c27a';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(sub.toUpperCase(), LAY.cartouche.x, LAY.cartouche.y + 24, LAY.cartouche.w - 60);
  if ('letterSpacing' in ctx) ctx.letterSpacing = '0px';

  A.drawFlames(ctx, t, fx.flare, fx.blush > 0.3 ? '#ff6a8a' : null);

  // the portrait
  ctx.save();
  ctx.translate(O.x, O.y);
  ctx.beginPath();
  ctx.ellipse(0, 0, O.rx, O.ry, 0, 0, Math.PI * 2);
  ctx.clip();
  const g = G.guest;
  const opening = G.stage === 'doors' || G.mode === 'opening';
  if (g && !opening) A.drawPortrait(ctx, g, t, O.rx, O.ry);
  else A.drawPortrait(ctx, {}, t, O.rx, O.ry);
  let open = 1;
  if (G.stage === 'doors' || (G.stage === 'idle' && G.mode !== 'crowning' && G.mode !== 'over')) open = 0;
  else if (G.stage === 'window') open = clamp((now - G.openAt) / 380, 0, 1);
  if (G.mode === 'crowning' || G.mode === 'over') open = 1;
  A.drawDoors(ctx, ease(open), O.rx, O.ry);
  ctx.restore();
  // the countdown runs round the frame
  if (G.stage === 'window') {
    const frac = clamp(1 - (now - G.openAt) / G.win, 0, 1);
    ctx.beginPath();
    ctx.ellipse(O.x, O.y, O.rx + 11, O.ry + 11, 0, -Math.PI / 2, -Math.PI / 2 + frac * Math.PI * 2);
    ctx.strokeStyle = frac < 0.3 ? '#ff7a9a' : '#fff6cf';
    ctx.lineWidth = 6;
    ctx.lineCap = 'round';
    ctx.stroke();
  }

  // name and rank ribbon
  let name = 'Awaiting the guests…', rank = 'Mind your manners';
  if (G.mode === 'opening') { name = 'The soirée begins'; rank = 'Everyone starts a Nobody'; }
  if (g && (G.stage === 'doors')) { name = 'Announcing…'; rank = G.finale ? 'The final guest' : '· · ·'; }
  else if (g && (G.stage === 'window' || G.stage === 'verdict' || G.mode === 'crowning' || G.mode === 'over')) { name = g.name; rank = guestTitle(g); }
  else if (G.mode === 'lobby' && G.stage === 'idle') { name = 'Awaiting the guests…'; rank = 'Mind your manners'; }
  ctx.font = `italic 600 40px ${SERIF}`;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillStyle = 'rgba(0,0,0,.6)';
  ctx.fillText(name, O.x + 2, 532 + 2, 560);
  ctx.fillStyle = '#fff1d2';
  ctx.fillText(name, O.x, 532, 560);
  const ribbonColor = g?.kind === 'scandal' && G.stage !== 'doors' ? '#6e1230' : g?.kind === 'queen' && G.stage !== 'doors' ? '#2a4a9a' : '#a8405f';
  ribbon(ctx, O.x, 576, rank, ribbonColor);

  // the court's mood: applause and scandal
  medallion(ctx, LAY.candles[0], 452, meters.shownA, '#f2c94c', '👏', 'Applause', G.pendingDouble);
  medallion(ctx, LAY.candles[1], 452, meters.shownS, '#e0466e', '😱', 'Scandal', G.pendingScandal);

  // how to behave
  const top = infoTop();
  if (top > 712) legend(ctx, t);
  drawCircular(ctx, now, top);
}

function ribbon(ctx, x, y, text, color) {
  ctx.font = `italic 600 22px ${SERIF}`;
  const w = Math.min(520, ctx.measureText(text).width + 70);
  const h = 34;
  for (const s of [-1, 1]) {
    ctx.beginPath();
    ctx.moveTo(x + s * (w / 2 - 10), y - h / 2 + 8);
    ctx.lineTo(x + s * (w / 2 + 22), y - h / 2 + 8);
    ctx.lineTo(x + s * (w / 2 + 10), y + 4);
    ctx.lineTo(x + s * (w / 2 + 22), y + h / 2 + 8);
    ctx.lineTo(x + s * (w / 2 - 10), y + h / 2 + 8);
    ctx.closePath();
    ctx.fillStyle = A.mix(color, '#000000', 0.35);
    ctx.fill();
  }
  const g = ctx.createLinearGradient(0, y - h / 2, 0, y + h / 2);
  g.addColorStop(0, A.mix(color, '#ffffff', 0.25));
  g.addColorStop(0.5, color);
  g.addColorStop(1, A.mix(color, '#000000', 0.2));
  ctx.fillStyle = g;
  ctx.fillRect(x - w / 2, y - h / 2, w, h);
  ctx.strokeStyle = '#e2bb5e';
  ctx.lineWidth = 2;
  ctx.strokeRect(x - w / 2 + 3, y - h / 2 + 3, w - 6, h - 6);
  ctx.fillStyle = '#fff6e6';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(text, x, y + 1, w - 30);
}

function medallion(ctx, x, y, level, color, icon, label, ready) {
  const r = 27;
  ctx.save();
  ctx.beginPath();
  ctx.arc(x, y, r, 0, Math.PI * 2);
  ctx.fillStyle = '#2a1408';
  ctx.fill();
  ctx.clip();
  const lv = clamp(ready ? 1 : level, 0, 1);
  ctx.fillStyle = A.rgba(color, 0.85);
  ctx.fillRect(x - r, y + r - lv * 2 * r, 2 * r, lv * 2 * r);
  ctx.restore();
  ctx.beginPath();
  ctx.arc(x, y, r, 0, Math.PI * 2);
  ctx.strokeStyle = A.gilt(ctx, x - r, y - r, x + r, y + r);
  ctx.lineWidth = 5;
  ctx.stroke();
  ctx.font = `24px ${SERIF}`;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillStyle = '#fff';
  ctx.fillText(icon, x, y + 1);
  ctx.font = `600 13px ${SERIF}`;
  if ('letterSpacing' in ctx) ctx.letterSpacing = '2px';
  ctx.fillStyle = ready ? '#fff2b0' : '#d8b870';
  ctx.fillText(ready ? 'READY!' : label.toUpperCase(), x, y + r + 15);
  if ('letterSpacing' in ctx) ctx.letterSpacing = '0px';
}

function legend(ctx, t) {
  ctx.fillStyle = 'rgba(20,8,2,.55)';
  ctx.beginPath();
  ctx.roundRect(120, 614, 590, 96, 14);
  ctx.fill();
  ctx.strokeStyle = 'rgba(214,174,86,.6)';
  ctx.lineWidth = 1.5;
  ctx.stroke();
  const items = [['curtsy', 'CURTSY', 'guest at or above you'], ['fan', 'FAN', 'guest beneath you'], ['snub', 'SNUB', 'a masked scandal']];
  items.forEach(([k, a, b], i) => {
    const x = 220 + i * 195;
    A.drawIcon(ctx, k, x, 640, 40, t);
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.font = `800 16px ${SERIF}`;
    if ('letterSpacing' in ctx) ctx.letterSpacing = '2px';
    ctx.fillStyle = '#f3d27a';
    ctx.fillText(a, x, 676);
    if ('letterSpacing' in ctx) ctx.letterSpacing = '0px';
    ctx.font = `italic 15px ${SERIF}`;
    ctx.fillStyle = '#f6e8d0';
    ctx.fillText(b, x, 696);
  });
}

function drawCircular(ctx, now, limit) {
  if (limit < 770) return;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.font = `italic 600 18px ${SERIF}`;
  ctx.fillStyle = '#d8b870';
  ctx.fillText('— Court Circular —', 415, 742);
  let y = 776;
  const lines = fx.circular.slice(-5);
  const rows = lines.map(l => wrap(ctx, l.line, 580).length);
  // newest lines always show: drop the oldest until they fit above the engine's info box
  while (lines.length && 776 + rows.reduce((a, b) => a + b * 24 + 6, 0) > Math.min(limit - 8, 975)) { lines.shift(); rows.shift(); }
  lines.forEach((l, i) => {
    const age = (now - l.t0) / 1000;
    const a = clamp(age * 3, 0, 1) * (0.45 + 0.55 * (i + 1) / lines.length);
    ctx.globalAlpha = a;
    ctx.font = `italic 19px ${SERIF}`;
    ctx.fillStyle = '#fbefd8';
    for (const row of wrap(ctx, l.line, 580)) {
      ctx.fillText(row, 415, y);
      y += 24;
    }
    y += 6;
  });
  ctx.globalAlpha = 1;
}
function wrap(ctx, text, w) {
  const words = text.split(' ');
  const rows = [];
  let cur = '';
  for (const wd of words) {
    const tryRow = cur ? `${cur} ${wd}` : wd;
    if (ctx.measureText(tryRow).width > w && cur) { rows.push(cur); cur = wd; } else cur = tryRow;
  }
  if (cur) rows.push(cur);
  return rows.slice(0, 2);
}

function drawParticles(ctx, dt) {
  const I = LAY.inner;
  for (let i = fx.parts.length - 1; i >= 0; i--) {
    const p = fx.parts[i];
    p.life -= dt;
    if (p.life <= 0) { fx.parts.splice(i, 1); continue; }
    p.x += p.vx * dt;
    p.y += p.vy * dt;
    const a = clamp(p.life / p.max, 0, 1);
    if (p.k === 'gold') {
      p.vy += 30 * dt;
      ctx.fillStyle = `rgba(255,${200 + Math.floor(a * 50)},120,${a})`;
      const s = p.s;
      ctx.beginPath();
      ctx.moveTo(p.x, p.y - s * 2);
      ctx.lineTo(p.x + s * 0.5, p.y - s * 0.5);
      ctx.lineTo(p.x + s * 2, p.y);
      ctx.lineTo(p.x + s * 0.5, p.y + s * 0.5);
      ctx.lineTo(p.x, p.y + s * 2);
      ctx.lineTo(p.x - s * 0.5, p.y + s * 0.5);
      ctx.lineTo(p.x - s * 2, p.y);
      ctx.lineTo(p.x - s * 0.5, p.y - s * 0.5);
      ctx.fill();
    } else if (p.k === 'petal') {
      p.rot += p.vr * dt;
      p.vx += Math.sin(p.y * 0.02) * 6 * dt;
      if (p.y > I.y + I.h + 20) { fx.parts.splice(i, 1); continue; }
      ctx.save();
      ctx.translate(p.x, p.y);
      ctx.rotate(p.rot);
      ctx.globalAlpha = Math.min(1, a * 3);
      ctx.fillStyle = p.c;
      ctx.beginPath();
      ctx.ellipse(0, 0, p.s, p.s * 0.55 * Math.abs(Math.cos(p.rot * 1.3)) + 0.5, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    } else if (p.k === 'powder') {
      p.r += dt * 10;
      p.vy += 10 * dt;
      ctx.fillStyle = `rgba(255,255,255,${a * 0.75})`;
      ctx.beginPath();
      ctx.arc(p.x, p.y, p.r, 0, Math.PI * 2);
      ctx.fill();
    } else if (p.k === 'text') {
      ctx.globalAlpha = a;
      ctx.font = `italic 700 16px ${SERIF}`;
      ctx.fillStyle = '#6e1230';
      ctx.textAlign = 'center';
      ctx.fillText(p.text, p.x, p.y);
      ctx.globalAlpha = 1;
    }
  }
}

function drawBanner(ctx, now) {
  const b = fx.banner;
  if (!b) return;
  const age = (now - b.t0) / 1000, life = 2.6;
  if (age > life) { fx.banner = null; return; }
  const inn = clamp(age / 0.25, 0, 1), out = clamp((life - age) / 0.35, 0, 1);
  const s = 0.7 + 0.3 * ease(inn);
  ctx.save();
  ctx.globalAlpha = Math.min(inn, out);
  ctx.translate(LAY.throne.x, 470);
  ctx.scale(s, s);
  ctx.font = `italic 700 54px ${SERIF}`;
  const w = Math.min(900, Math.max(ctx.measureText(b.text).width, 380) + 120);
  const h = 118;
  ctx.fillStyle = 'rgba(25,10,4,.35)';
  ctx.beginPath();
  ctx.roundRect(-w / 2 + 6, -h / 2 + 8, w, h, 18);
  ctx.fill();
  const g = ctx.createLinearGradient(0, -h / 2, 0, h / 2);
  g.addColorStop(0, A.mix(b.color, '#ffffff', 0.25));
  g.addColorStop(1, A.mix(b.color, '#000000', 0.25));
  ctx.fillStyle = g;
  ctx.beginPath();
  ctx.roundRect(-w / 2, -h / 2, w, h, 18);
  ctx.fill();
  ctx.strokeStyle = A.gilt(ctx, -w / 2, -h / 2, w / 2, h / 2);
  ctx.lineWidth = 5;
  ctx.stroke();
  ctx.fillStyle = '#fff8e6';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(b.text, 0, -14, w - 40);
  ctx.font = `italic 600 24px ${SERIF}`;
  ctx.fillStyle = '#ffe9b8';
  ctx.fillText(b.sub, 0, 32, w - 40);
  ctx.restore();
}

vn.loop((dt) => {
  relayout();
  const ctx = cv.ctx;
  const now = performance.now();
  const t = now / 1000;
  update(now, dt);
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.drawImage(staticCv, 0, 0);
  ctx.setTransform(lay.dpr * lay.S, 0, 0, lay.dpr * lay.S, lay.dpr * lay.ox, lay.dpr * lay.oy);
  drawSkyLife(ctx, dt, t);
  drawBand(ctx, now, t);
  drawGuestOnLadder(ctx, now, t);
  drawCourt(ctx, now, t);
  drawLeft(ctx, now, t);
  drawParticles(ctx, dt);
  drawBanner(ctx, now);
  ctx.setTransform(lay.dpr, 0, 0, lay.dpr, 0, 0);
  if (fx.blush > 0.01) {
    const g = ctx.createRadialGradient(lay.W / 2, lay.H / 2, Math.min(lay.W, lay.H) * 0.3, lay.W / 2, lay.H / 2, Math.max(lay.W, lay.H) * 0.75);
    g.addColorStop(0, 'rgba(200,30,80,0)');
    g.addColorStop(1, `rgba(200,30,80,${0.35 * fx.blush})`);
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, lay.W, lay.H);
  }
  A.drawCurtains(ctx, lay.W, lay.H, t);
});

circular('Candles are lit in the Grand Salon.');
G.nextAt = performance.now() + 900;
relayout();
vn.ready();
