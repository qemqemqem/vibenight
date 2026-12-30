// Projector page: the current piece in an iframe, with light overlays on top.
//
// Transitions: the next piece loads in a hidden iframe above the old one and
// fades in once it calls vn.ready(); the old one is removed after the fade.
// Its info (title, author, how to play) lingers in the lower-left for
// intro.seconds, then shrinks to a small tag. intro.style: card shows a
// full-screen title card instead; intro.style: none shows only the tag.
import { connect, esc } from './net.js';
import { settingsFormHtml, bindSettingsForm, defaultsPatch, showCommit, confirmTap } from './settings-ui.js';
import { accessListUrl, accessCountUrl } from './access.js';
import { emojiLine } from './emoji.js';
import { byline } from './byline.js';
import { initForgeStrip } from './forge-host.js';
import { initHearing } from './hearing.js';
import { initShow } from './show.js';

const forgeStrip = initForgeStrip({ send: msg => net.send(msg), isAdmin: () => admin });

const params = new URLSearchParams(location.search);
let key = params.get('key') ?? '';
const autostart = params.has('autostart');
const qrParam = params.has('qr');   // ?qr=1 forces the QR code on for this screen
let debugOn = params.has('debug');  // ?debug=1 opens the debug overlay
let settings = null;
let settingsSchema = null;
let parties = [];           // every party the host can pick (Settings); the one that's on is state.party
let pieces = [];

const $ = sel => document.querySelector(sel);
const stage = $('#stage');
const info = $('#info');
const card = $('#card');

let state = null;
let serverOffset = 0;           // serverNow - Date.now()
let joinUrl = '';
let piecesOrigin = '';
let primary = false;  // the lead projector reports results and errors (every screen shows the piece)
let commit = null;    // the commit the server runs: { hash, at, subject }, shown at the top of ⚙️ Settings
let admin = false;    // opened with the admin key: host controls. Without it the screen only watches.
let repoUrl = null;   // the GitHub repo, for "Contribute on GitHub!" and 🔑 edit-access requests (null: neither)
let muted = localStorage.getItem('vn-muted') === '1';   // this screen's 🔇 (any screen, kept across reloads)
let started = false;
let skipVote = { playId: 0, on: false };   // this screen's own skip vote (see toggleSkip)
let roster = null;    // the player list, sent only to admin projectors while it's open
let rosterOffset = 0; // its server clock - Date.now() (state's serverNow stands still while paused)

// The live piece:
// { el, playId, slug, players: Set, hello, ready, lastHb, mountedAt, revealedAt, phaseSent, reported }
let frame = null;

const net = connect({
  hello: () => ({ t: 'hello', role: 'host', key }),
  onMessage,
  onStatus: up => { if (!up) toast('Reconnecting to server…'); },
});

// New engine code: reload when the server says so, or when it comes back with a new build.
let build = null;
function checkBuild(b) {
  if (!b) return;
  if (build && b !== build) location.reload();
  build = b;
}

function onMessage(m) {
  switch (m.t) {
    case 'reload': location.reload(); break;
    case 'welcome':
      checkBuild(m.build);
      admin = !!m.admin;
      document.body.classList.toggle('watcher', !admin);
      $('#open-unlock').classList.toggle('hidden', admin || !m.canUnlock);
      if (admin) closeUnlock();
      joinUrl = m.joinUrl;
      piecesOrigin = m.piecesOrigin || `${location.protocol}//${location.hostname}:${m.piecesPort}`;
      $('#qr img').src = `/qr.svg?u=${encodeURIComponent(joinUrl)}`;
      $('#qr .url').textContent = joinUrl.replace(/^https?:\/\//, '').replace(/\/$/, '');
      if (started) net.send({ t: 'hostReady', visible: isVisible() });
      if (m.settings) { settings = m.settings; settingsSchema = m.settingsSchema; }
      commit = m.commit ?? null;
      repoUrl = m.repoUrl ?? null;
      syncAccess();
      syncContribute();
      syncQrRepo();
      resumeHearing();
      pieces = m.pieces ?? [];
      parties = m.parties ?? [];
      skipVote = { playId: 0, on: false };   // a new connection starts without a vote (the old one's went with it)
      voteSeen = null;                       // the votes already in are old news: no pops for them
      setState(m.state);
      forgeStrip.onState(m.state);
      forgeStrip.update(m.forge);
      forgeStrip.updateAdmin(m.forgeAdmin);
      if (rosterOpen()) { if (admin) net.send({ t: 'roster', on: true }); else closeRoster(); }
      break;
    case 'roster':
      roster = m;
      rosterOffset = m.serverNow - Date.now();
      if (rosterOpen()) renderRoster();
      break;
    case 'library':
      pieces = m.pieces;
      parties = m.parties ?? [];
      if (!$('#hostlib').classList.contains('hidden')) renderHostLib();
      break;
    case 'settings':
      settings = m.settings;
      if (!$('#master').classList.contains('hidden')) renderMaster();
      break;
    case 'commit': commit = m.commit; showCommit($('#master-commit'), commit); break;
    case 'primary': primary = m.primary; break;
    case 'state': setState(m.state); forgeStrip.onState(m.state); break;
    case 'forge': forgeStrip.update(m.forge); break;
    case 'forgeAdmin': forgeStrip.updateAdmin(m.admin); break;
    case 'toast': toast(m.text); break;
    case 'unlocked': {
      // the password checked out: keep the key in the URL (a reload stays unlocked) and say hello again
      key = m.key;
      params.set('key', key);
      history.replaceState(null, '', `${location.pathname}?${params}`);
      net.reconnect();
      break;
    }
    case 'in':
      if (frame && frame.playId === m.playId) postToPiece({ t: 'in', p: m.p, d: m.d });
      break;
    case 'muse':
      if (frame && frame.playId === m.playId) postToPiece({ t: 'muse', id: m.id, code: m.code, error: m.error });
      break;
    case 'react':
      if (state?.play?.reactions?.floats !== false) floatReaction(m.e, m.name);
      postToPiece({ t: 'react', e: m.e, name: m.name, p: m.p });
      break;
  }
}

// ---- state → screen ---------------------------------------------------------
function setState(s) {
  state = s;
  serverOffset = s.serverNow - Date.now();
  syncControls();
  renderDebug();
  $('#paused').classList.toggle('hidden', !s.paused);
  const p = s.play;

  if (!p) {
    if (s.phase === 'show') return renderShow();
    for (const el of stage.querySelectorAll('iframe')) el.remove();
    frame = null;
    show.hide();
    renderIdle();
    return;
  }
  if (!frame || frame.playId !== p.playId) mount(p);
  syncPlayers(p);
  if (frame.phaseSent !== s.phase) {
    frame.phaseSent = s.phase;
    postToPiece({ t: 'phase', phase: s.phase, info: pieceInfo(p) });
  } else {
    postToPiece({ t: 'clock', info: pieceInfo(p) });
  }
  // Reveal once the piece is ready (or the server gave up waiting).
  if (!frame.revealedAt && (p.ready || s.phase !== 'intro')) reveal();
  // the show's last picture stays up until there's something to see
  if (frame.revealedAt || p.intro.style === 'card') show.hide();
  render();
  noteVotes(s);
}

function pieceInfo(p) {
  return {
    seconds: p.seconds, progress: p.progress, total: p.total, rate: p.rate, at: state.serverNow,
    endsAt: p.endsAt, serverOffset, title: p.title,
  };
}

function mount(p) {
  // Anything still fading out from an earlier switch goes now.
  for (const el of stage.querySelectorAll('iframe.leaving')) el.remove();
  if (frame) frame.el.classList.add('leaving');
  const el = document.createElement('iframe');
  el.className = 'entering';
  el.allow = 'autoplay; fullscreen; gamepad; accelerometer; gyroscope';
  el.sandbox = 'allow-scripts allow-same-origin allow-pointer-lock';
  el.src = `${piecesOrigin}/library/${p.slug}/${p.entry}?play=${p.playId}&seed=${p.seed}&v=${p.version}`;
  stage.appendChild(el);
  lastRects = '';
  frame = {
    el, playId: p.playId, slug: p.slug, players: new Set(), hello: false, ready: false,
    lastHb: 0, mountedAt: Date.now(), revealedAt: 0, phaseSent: null, reported: false,
  };
  lastInfoKey = '';
}

function reveal() {
  frame.revealedAt = Date.now();
  frame.el.classList.remove('entering');
  const leaving = [...stage.querySelectorAll('iframe.leaving')];
  setTimeout(() => leaving.forEach(el => el.remove()), 1100);
}

// ---- the show between games (show.js): it covers the piece that just ended -----
const show = initShow({
  el: $('#show'),
  now: () => (state?.paused ? state.serverNow : Date.now() + serverOffset),
  loudness: () => (started && !muted ? volume : 0),
});
function renderShow() {
  const old = [...stage.querySelectorAll('iframe')];
  setTimeout(() => old.forEach(el => el.remove()), 700);   // once the show has faded in over it
  frame = null;
  clearOverlays();
  hideCard();
  show.play(state.show);
}

function syncPlayers(p) {
  const now = new Set(p.players.map(pl => pl.id));
  for (const pl of p.players) {
    if (!frame.players.has(pl.id)) {
      frame.players.add(pl.id);
      postToPiece({ t: 'join', player: pl });
    }
  }
  for (const id of [...frame.players]) {
    if (!now.has(id)) {
      frame.players.delete(id);
      postToPiece({ t: 'leave', player: { id } });
    }
  }
}

function postToPiece(msg) {
  if (!frame?.hello) return;
  frame.el.contentWindow?.postMessage({ vn: 1, ...msg }, piecesOrigin);
}

// ---- messages from the piece ------------------------------------------------
window.addEventListener('message', ev => {
  if (!frame || ev.source !== frame.el.contentWindow || ev.origin !== piecesOrigin) return;
  const m = ev.data;
  if (!m || m.vn !== 1 || m.playId !== frame.playId) return;
  frame.lastHb = Date.now();
  switch (m.t) {
    case 'hello': {
      frame.hello = true;
      const p = state.play;
      frame.el.contentWindow.postMessage({ vn: 1, t: 'init', phase: state.phase, players: p.players, info: pieceInfo(p), muted, volume }, piecesOrigin);
      frame.phaseSent = state.phase;
      break;
    }
    case 'hb': break;
    case 'ready':
      frame.ready = true;
      net.send({ t: 'piece', ev: 'ready', playId: frame.playId });
      break;
    case 'end':
      frame.ended = { result: m.result, at: Date.now() };
      net.send({ t: 'piece', ev: 'end', playId: frame.playId, result: m.result });
      break;
    case 'error':
      net.send({ t: 'piece', ev: 'error', playId: frame.playId, message: m.message, fatal: !!m.fatal });
      break;
    case 'points':
      net.send({ t: 'piece', ev: 'points', playId: frame.playId, p: m.p, n: m.n });
      break;
    case 'highlight':
      if (primary) net.send({ t: 'piece', ev: 'highlight', playId: frame.playId, h: m.h });
      break;
    case 'source':
      if (primary) net.send({ t: 'piece', ev: 'source', playId: frame.playId, s: m.s });
      break;
    case 'toPhone':
      net.send({ t: 'piece', ev: 'toPhone', playId: frame.playId, p: m.p, d: m.d });
      break;
    case 'vibrate':
      net.send({ t: 'piece', ev: 'vibrate', playId: frame.playId, p: m.p, ms: m.ms });
      break;
    case 'busy':
      net.send({ t: 'piece', ev: 'busy', playId: frame.playId });
      break;
    case 'phoneState':
      net.send({ t: 'piece', ev: 'phoneState', playId: frame.playId, p: m.p, d: m.d });
      break;
    case 'muse':
      if (primary) net.send({ t: 'piece', ev: 'muse', playId: frame.playId, id: m.id, request: String(m.request ?? ''), current: String(m.current ?? '').slice(0, 4000), by: String(m.by ?? '').slice(0, 20), kind: m.kind });
      break;
  }
});

// Watchdog: a piece that never loads, or freezes, gets skipped.
const READY_TIMEOUT = 45_000;   // heavy runtimes (Pyodide, engine exports) take a while
const HB_TIMEOUT = 8_000;
setInterval(() => {
  // Our piece is ready but the server doesn't know (the report was lost in a reconnect): say it again.
  if (frame?.ready && state?.play?.playId === frame.playId && !state.play.ready) net.send({ t: 'piece', ev: 'ready', playId: frame.playId });
  // Likewise vn.end(): if the server is still playing this piece a second after it ended, say it again.
  if (frame?.ended && primary && state?.play?.playId === frame.playId && ['lobby', 'playing'].includes(state.phase)) {
    if (Date.now() - frame.ended.at >= 1000) net.send({ t: 'piece', ev: 'end', playId: frame.playId, result: frame.ended.result });
  }
  if (!frame || !primary || document.visibilityState !== 'visible' || state?.paused) return;
  const t = Date.now();
  if (!frame.hello && t - frame.mountedAt > READY_TIMEOUT) fatal('never loaded the vibenight SDK (import /sdk/vibenight.js)');
  else if (frame.hello && !frame.ready && t - frame.mountedAt > READY_TIMEOUT) fatal('never called vn.ready()');
  else if (frame.hello && t - frame.lastHb > HB_TIMEOUT) fatal(`stopped responding for ${HB_TIMEOUT / 1000}s (frozen main thread?)`);
}, 1000);
const isVisible = () => document.visibilityState === 'visible';
document.addEventListener('visibilitychange', () => {
  if (frame) frame.lastHb = Date.now();
  if (started) net.send({ t: 'visible', on: isVisible() });   // a screen someone can see should lead
});

function fatal(message) {
  if (frame.reported) return;
  frame.reported = true;
  net.send({ t: 'piece', ev: 'error', playId: frame.playId, message, fatal: true });
}

// ---- rendering ----------------------------------------------------------------
function howToPlay(p) {
  const hint = p.intro?.hint;
  if (!p.maxPlayers) return hint ?? '';
  const join = p.joinMode === 'anytime'
    ? '📱 Play along on your phone'
    : `🎮 Join on your phone · ${p.minPlayers > 1 ? `${p.minPlayers}–` : 'up to '}${p.maxPlayers} players`;
  return hint ? `${join} — ${hint}` : join;
}

function kicker(p) {
  if (p.why === 'fresh') return ['🆕 Fresh off the press', 'new'];
  if (p.why === 'requested') return [`Requested by ${p.byName}`, ''];
  if (p.why === 'again') return ['🔁 One more time', ''];
  return ['', ''];
}

const partyLabel = () => (state?.party ? `${state.party.emoji} ${state.party.title}` : '');

let lastInfoKey = '';
let lastCardKey = '';
function render() {
  const s = state;
  const p = s.play;

  // full-screen card: only for intro.style card, while it lasts
  const showCard = s.phase === 'intro' && p.intro.style === 'card';
  if (showCard) {
    const [k, cls] = kicker(p);
    setCard(`card${p.playId}|${partyLabel()}`, `<div>
      <div class="party">${esc(partyLabel())}</div>
      <div class="kicker ${cls}">${esc(k || 'Up next')}</div>
      <div class="big">${esc(p.title)}</div>
      <div class="by">by <b>${esc(byline(p))}</b></div>
      <div class="emoji"></div>
      <div class="desc">${esc(p.description)}</div>
      <div class="how">${esc(howToPlay(p))}</div></div>`);
  } else {
    hideCard();
  }
  renderEmoji();

  // info panel
  const infoKey = `${partyLabel()}|${p.playId}|${s.phase}|${p.players.map(x => x.id + x.name).join(',')}`;
  if (infoKey !== lastInfoKey) {
    lastInfoKey = infoKey;
    const [k, cls] = kicker(p);
    info.querySelector('.party').textContent = partyLabel();
    const kick = info.querySelector('.kicker');
    kick.textContent = k;
    kick.className = `kicker ${cls}`;
    info.querySelector('.title').textContent = p.title;
    info.querySelector('.by').innerHTML = `by <b>${esc(byline(p))}</b>`;
    info.querySelector('.desc').textContent = p.description;
    info.querySelector('.how').textContent = howToPlay(p);
    info.classList.toggle('in-lobby', s.phase === 'lobby');
    if (s.phase === 'lobby') {
      const need = p.minPlayers > 1 ? ` · need ${p.minPlayers}` : '';
      info.querySelector('.lobby-text').innerHTML = p.players.length
        ? `<b>${p.players.length}/${p.maxPlayers}</b> joined${need} · tap <b>Join</b> on your phone`
        : `Starting soon — tap <b>Join</b> on your phone${need}`;
      info.querySelector('.chips').innerHTML = p.players
        .map(pl => `<span class="chip" style="background:${esc(pl.color)}">${esc(pl.name)}</span>`).join('');
    }
  }
  info.classList.toggle('hidden', showCard || !frame?.revealedAt);

  // result / notice
  const r = p.result;
  const notice = s.phase === 'outro' && (r || (p.reason && p.reason !== 'Skipped'));
  const res = $('#result');
  if (notice) {
    let body = '';
    if (r?.winner) body += `<div class="big">🏆 ${esc(r.winner)}</div>`;
    if (r?.message) body += `<div class="msg">${esc(r.message)}</div>`;
    if (r?.scores) {
      const earned = r.scores.some(x => x.points);   // party points, by the scores that got them
      body += `<div class="scores${earned ? ' earned' : ''}">${r.scores.map((x, i) => `<span style="color:${esc(x.color ?? '#fff')};--i:${i}">${esc(x.name)}</span><b style="--i:${i}">${esc(x.score)}</b>${earned ? `<i>${x.points ? `<u style="--i:${i};--tilt:${[-2, 1.5, -1, 2.5][i % 4]}deg">+${x.points}</u>` : ''}</i>` : ''}`).join('')}</div>`;
    }
    if (!body) body = `<div class="big">${esc(p.reason)}</div>`;
    const votes = emojiLine(p.verdicts);   // the phones' votes on this play, e.g. "🔥 3 · 👍 2 · 👎 1"
    const tally = votes ? `<div class="tally">${esc(votes)}</div>` : '';
    const html = `<div class="kicker">${esc(p.title)}</div>${body}${tally}`;
    if (res.dataset.key !== `${p.playId}`) { res.dataset.key = `${p.playId}`; res.innerHTML = html; }
    res.classList.remove('hidden');
  } else {
    res.classList.add('hidden');
    res.dataset.key = '';
  }

  // votes: who's voting, pinned at the bottom centre
  const v = p.votes;
  const rows = [];
  if (s.phase !== 'outro') {
    if (v.skip) rows.push(voteRow(`⏭ Skip ${v.skip}/${v.need}`, v.skippers, v.speedup > 1 ? '⏩ faster' : ''));
    const linger = p.ends === 'self' ? `🔁 Again ${v.linger}/${v.need}` : v.lingered ? `⏳ +${v.lingered}s` : '⏳ Linger';
    if (v.linger) rows.push(voteRow(linger, v.lingerers, ''));
  }
  setVotes(rows.join(''));
  $('.timebar').classList.toggle('off', s.phase !== 'playing');
  $('#qr').classList.toggle('hidden', !qrShown());
}

// The piece's all-time emoji counts, on the intro box and the title card. They
// tick up live: a phone's first tap of an emoji in a play counts, and the state
// that follows brings the new count.
function renderEmoji() {
  const line = emojiLine(state?.play?.emoji);
  for (const el of document.querySelectorAll('#info .emoji, #card .emoji')) if (el.textContent !== line) el.textContent = line;
}

function setCard(cardKey, html) {
  card.classList.remove('hidden', 'fading');
  if (cardKey !== lastCardKey) { lastCardKey = cardKey; card.innerHTML = html; }
}
function hideCard() {
  if (card.classList.contains('hidden') || card.classList.contains('fading')) return;
  card.classList.add('fading');
  setTimeout(() => { if (card.classList.contains('fading')) { card.classList.add('hidden'); lastCardKey = ''; } }, 800);
}

// no piece on screen: nothing to say about one
function clearOverlays() {
  info.classList.add('hidden');
  $('#result').classList.add('hidden');
  setVotes('');
  $('.timebar').classList.add('off');
  $('#qr').classList.toggle('hidden', !qrShown());
}

function renderIdle() {
  clearOverlays();
  const why = {
    empty: 'Nothing to play yet: merge a piece into <b>library/</b> and it shows up here.',
    party: `Nothing in ${esc(partyLabel())} can play right now. Tag pieces for it, or pick Everything in ⚙️ Settings.`,
    filtered: 'Nothing matches the current settings. Turn on more of Vibes / Toys / Games in ⚙️ Settings.',
    players: 'Waiting for players: scan the QR code and join on your phone.',
  }[state?.idleReason] ?? 'Starting…';
  setCard(`idle-${state?.idleReason}|${partyLabel()}`, `<div><div class="logo">vibe<span>hearth</span></div><div class="party">${esc(partyLabel())}</div><div class="desc">${why}</div></div>`);
  $('#qr').classList.toggle('hidden', !(qrShown() || state?.idleReason === 'players'));
}

// Tell the piece where our overlays sit (vn.overlays), when that changes.
let lastRects = '';
setInterval(() => {
  if (!frame?.hello) return;
  const rect = sel => {
    const el = document.querySelector(sel);
    if (!el || el.classList.contains('hidden') || getComputedStyle(el).display === 'none') return null;
    const r = el.getBoundingClientRect();
    return r.width && r.height ? { x: Math.round(r.left), y: Math.round(r.top), w: Math.round(r.width), h: Math.round(r.height) } : null;
  };
  const toasts = document.querySelector('#toasts').children.length ? rect('#toasts') : null;
  const rects = { debug: rect('#debug'), info: rect('#info'), votes: $('#votes').textContent ? rect('#votes') : null, pace: rect('#pace'), result: rect('#result'), toasts, qr: rect('#qr') };
  const key = JSON.stringify(rects);
  if (key !== lastRects) { lastRects = key; postToPiece({ t: 'overlays', rects }); }
}, 500);

// Per-frame: lobby countdown, time bar, collapsing the info panel.
function animate() {
  requestAnimationFrame(animate);
  placeVotes();
  const s = state;
  if (!s?.play) return;
  const p = s.play;
  const now = s.paused ? s.serverNow : Date.now() + serverOffset;
  if (s.phase === 'lobby') info.querySelector('.count').textContent = Math.max(0, Math.ceil((p.phaseEndsAt - now) / 1000));
  if (s.phase === 'playing') {
    const progress = p.progress + (p.rate * (now - s.serverNow)) / 1000;
    $('.timebar .fill').style.width = `${(Math.min(1, progress / p.total) * 100).toFixed(2)}%`;
    renderPace(p, now);
  } else {
    pace.className = 'hidden';
  }
  // After a lobby, players already know what this is: shrink as soon as play starts.
  const lingering = frame?.revealedAt && p.intro.style === 'overlay' && Date.now() - frame.revealedAt < p.intro.seconds * 1000
    && !(p.joinMode === 'lobby' && s.phase !== 'intro');
  info.classList.toggle('tag', !lingering && s.phase !== 'lobby');
}
requestAnimationFrame(animate);

// Pace indicator by the time bar: the clock runs fast in a quiet room and slow
// in a busy one, and faster with skip votes; self-ending games warn before they
// end for lack of input.
const pace = $('#pace');
function renderPace(p, now) {
  let text = '', cls = '';
  const idleLeft = p.idleEndsAt ? Math.ceil((p.idleEndsAt - now) / 1000) : Infinity;
  const speedup = p.votes?.speedup ?? 1;
  const room = p.rate / speedup;
  const why = p.rate ? [room >= 1.15 ? 'quiet room' : room <= 0.85 ? 'busy room' : '', speedup > 1 ? 'skip votes' : ''].filter(Boolean) : [];   // rate 0 = paused
  if (idleLeft <= 8) { text = `💤 no one's playing · ending in ${Math.max(0, idleLeft)}s`; cls = 'warn'; }
  else if (p.holding) { text = '🕯 staying while you play'; cls = 'slow'; }
  else if (why.length) {
    cls = speedup > 1 ? 'skip' : room >= 1.15 ? 'fast' : 'slow';
    text = `${cls === 'slow' ? '⏳' : '⏩'} ${p.rate.toFixed(1)}× · ${why.join(' + ')}`;
  }
  // a muted screen says so here, in the engine's corner, so nobody wonders where the sound went
  if (muted) text = text ? `🔇 · ${text}` : '🔇 muted';
  if (pace.textContent !== text) pace.textContent = text;
  pace.className = text ? cls : 'hidden';
}

// ---- who's voting: the pill, a pop for each new vote, and who skipped it -----------
// The server lists each kind's voters in vote order as { key, name, color }: color
// is their player colour if they're playing this piece, and a projector's vote is
// named 📺. The key is a per-play number (never the phone id) that tells us which
// votes are new.
const VOTE_NAMES = 3;          // names in the pill (and the skip verdict) before "+N"
const POP_MS = 3000;           // how long a pop stays up
const POP_MAX = 3;             // pops on screen at once: a newer one pushes the oldest out
const POP_AGAIN_MS = 10_000;   // the same person voting again this soon (a toggle) doesn't pop again
const VERDICT_MS = 5000;       // "Skipped by …" outlasts the switch to the next piece
let voteSeen = null;           // { playId, keys } the votes standing at the last state; null = don't pop what's there
const lastCast = new Map();    // `${kind}:${key}` → when that vote was last cast, this play
let verdictFor = 0;            // the play whose "Skipped by …" has been shown

const voterHtml = v => `<b class="vname"${v.color ? ` style="color:${esc(v.color)}"` : ''}>${esc(v.name)}</b>`;

function voteRow(label, voters = [], tag) {
  const names = voters.slice(0, VOTE_NAMES).map(voterHtml).join('<i>·</i>');
  const more = voters.length > VOTE_NAMES ? `<span class="more">+${voters.length - VOTE_NAMES}</span>` : '';
  return `<div class="vrow"><span class="lbl">${label}</span><span class="who">${names}${more}</span>${tag ? `<span class="tag">${tag}</span>` : ''}</div>`;
}

function setVotes(html) {
  const el = $('#votes');
  if (el.dataset.html === html) return;
  el.dataset.html = html;
  el.innerHTML = html;
}

// Pop each vote that's new since the last state; when a skip vote passes, say who skipped it.
function noteVotes(s) {
  const p = s.play;
  const now = Date.now();
  if (voteSeen && voteSeen.playId !== p.playId) lastCast.clear();
  const before = voteSeen?.playId === p.playId ? voteSeen.keys : voteSeen ? new Set() : null;
  const keys = new Set();
  for (const [kind, list] of [['skip', p.votes.skippers], ['linger', p.votes.lingerers]]) {
    for (const v of list ?? []) {
      const k = `${kind}:${v.key}`;
      keys.add(k);
      if (!before || before.has(k) || s.phase === 'outro') continue;   // a take-back just drops from the pill
      const last = lastCast.get(k);
      lastCast.set(k, now);
      if (last && now - last < POP_AGAIN_MS) continue;
      const verb = kind === 'skip' ? 'wants to skip ⏭' : p.ends === 'self' ? 'wants it again 🔁' : 'wants more time ⏳';
      showPop(`${voterHtml(v)} ${verb}`);
    }
  }
  voteSeen = { playId: p.playId, keys };

  if (s.phase === 'outro' && p.skippedBy?.length && verdictFor !== p.playId) {
    verdictFor = p.playId;
    for (const el of $('#votepops').children) dismissPop(el);
    const by = p.skippedBy;
    const names = by.slice(0, VOTE_NAMES).map(voterHtml).join(', ') + (by.length > VOTE_NAMES ? ` +${by.length - VOTE_NAMES} more` : '');
    // a pinned piece starts over instead of moving on
    showPop(`⏭ ${s.pinned === p.slug ? 'Restarted' : 'Skipped'} by ${names}`, 'verdict', VERDICT_MS);
  }
}

// The vote box sits at the bottom centre. While the info box is full-size (intro,
// lobby) and wide enough to reach it, it slides right just enough to clear it
// (but not into the QR code's corner), and back as the info box shrinks to a tag.
function placeVotes() {
  const box = $('#votebox');
  let shift = 0;
  if (box.offsetWidth && !info.classList.contains('hidden')) {
    const gap = innerWidth * 0.012;
    const left = (innerWidth - box.offsetWidth) / 2;
    const room = innerWidth * 0.88 - (left + box.offsetWidth);
    shift = Math.max(0, Math.min(info.getBoundingClientRect().right + gap - left, room));
  }
  const v = `${Math.round(shift)}px`;
  if (box.style.getPropertyValue('--shift') !== v) box.style.setProperty('--shift', v);
}

function showPop(html, cls = '', ms = POP_MS) {
  const box = $('#votepops');
  const el = document.createElement('div');
  if (cls) el.className = cls;
  el.innerHTML = html;
  box.appendChild(el);
  const live = [...box.children].filter(x => !x.classList.contains('out'));
  while (live.length > POP_MAX) dismissPop(live.shift());
  setTimeout(() => dismissPop(el), ms);
}

function dismissPop(el) {
  if (el.classList.contains('out')) return;
  el.classList.add('out');
  setTimeout(() => el.remove(), 600);
}

// ---- toasts & reactions ---------------------------------------------------------
function toast(text) {
  const el = document.createElement('div');
  el.className = 'toast';
  el.textContent = text;
  $('#toasts').appendChild(el);
  setTimeout(() => { el.style.opacity = '0'; }, 4500);
  setTimeout(() => el.remove(), 5200);
}

function floatReaction(e, name) {
  const el = document.createElement('div');
  el.className = 'reaction';
  el.style.left = `${5 + Math.random() * 85}vw`;
  el.style.setProperty('--rot', `${(Math.random() - 0.5) * 60}deg`);
  el.innerHTML = `${esc(e)}<small>${esc(name)}</small>`;
  $('#reactions').appendChild(el);
  setTimeout(() => el.remove(), 3300);
}

// ---- QR code and the settings panel --------------------------------------------
// With the key, QR flips the room's setting (every screen). A watch-only screen
// can't change settings, so there it flips the QR code on this screen only.
let qrLocal = null;
function qrShown() { return qrLocal ?? (qrParam || !!state?.showQr); }
function toggleQr() {
  if (admin) return net.send({ t: 'settings', patch: { showQr: !state?.showQr } });
  qrLocal = !qrShown();
  syncControls();
}
function syncControls() {
  const pinned = !!state?.pinned;
  document.body.classList.toggle('pinned', pinned);
  $('#unpin').classList.toggle('hidden', !pinned);
  // Pin and Skip stay in place and grey out when they don't apply, so the buttons never shift
  $('#pin').disabled = pinned || !state?.play;
  const p = state?.play;
  const skip = $('#skip');
  skip.disabled = !canSkip();
  skip.classList.toggle('on', canSkip() && skipVote.playId === p.playId && skipVote.on);
  skip.textContent = canSkip() && p.votes.skip ? `⏭ Skip ${p.votes.skip}/${p.votes.need}` : '⏭ Skip';
  $('#hostlib-rotation').classList.toggle('hidden', !pinned);
  $('#toggle-qr').classList.toggle('on', qrShown());
  $('#ask-standings').classList.toggle('on', !!state?.showNext);
  $('#qr').classList.toggle('hidden', !(qrShown() || state?.idleReason === 'players'));
  $('#open-players .n').textContent = state?.phones ? state.phones : '';
}
function renderMaster() {
  showCommit($('#master-commit'), commit);
  if (settings) $('#master-form').innerHTML = settingsFormHtml(settingsSchema, settings, { parties, pieces });
}
setInterval(() => { if (!$('#master').classList.contains('hidden')) showCommit($('#master-commit'), commit); }, 15_000);
function toggleMaster() {
  if ($('#master').classList.contains('hidden')) {
    renderMaster();
    $('#master').classList.remove('hidden');
    document.body.classList.add('master');
  } else closeMaster();
}
function closeMaster() {
  $('#master').classList.add('hidden');
  document.body.classList.remove('master');
}
// ---- debug overlay: what's playing and the recent commits to it -----------------
let debugKey = null;   // slug@version whose log is shown (or being fetched): refetched when the piece updates
function renderDebug() {
  const box = $('#debug');
  $('#toggle-debug').classList.toggle('on', debugOn);
  box.classList.toggle('hidden', !debugOn);
  if (!debugOn) { debugKey = null; return; }
  const p = state?.play;
  box.querySelector('.dbg-title').textContent = p ? p.title : 'Nothing playing';
  box.querySelector('.dbg-meta').textContent = p
    ? `${p.slug} · @${p.author} · ${state.phase}${state.pinned ? ' · 📌 pinned' : ''}${p.rate && p.rate !== 1 ? ` · ${p.rate}×` : ''}`   // debug: the real GitHub account
    : '';
  if (!p) { box.querySelector('.dbg-log').innerHTML = ''; debugKey = null; return; }
  const k = `${p.slug}@${p.version}`;
  if (k === debugKey) return;
  debugKey = k;
  loadPieceLog(p.slug, k);
}
async function loadPieceLog(slug, k) {
  const log = $('#debug .dbg-log');
  log.innerHTML = '<li class="note">loading…</li>';
  let r;
  try { r = await (await fetch(`/api/piece-log?slug=${encodeURIComponent(slug)}`)).json(); }
  catch { r = { error: 'could not reach the server' }; }
  if (k !== debugKey) return;   // moved on meanwhile
  if (r.error) { log.innerHTML = `<li class="note">${esc(r.error)}</li>`; return; }
  if (!r.commits.length) { log.innerHTML = '<li class="note">no commits touch this piece yet</li>'; return; }
  // link #123 to its PR (split before escaping, so entities like &#39; aren't mistaken for refs)
  const subject = c => c.subject.split(/(#\d+\b)/).map((part, i) => (i % 2 && r.repo
    ? `<a href="${esc(r.repo)}/pull/${part.slice(1)}" target="_blank" rel="noopener">${part}</a>` : esc(part))).join('');
  log.innerHTML = r.commits.map(c => `<li><span class="when">${esc(c.date)}</span>${subject(c)} <small class="dbg-meta">· ${esc(c.author)} · ${esc(c.hash)}</small></li>`).join('');
}
function toggleDebug() { debugOn = !debugOn; renderDebug(); }
$('#toggle-debug').addEventListener('click', toggleDebug);

// ---- player list: who's on a phone, when they last did something, and Boot -------
// Playing in the current piece first (in their colour), then the other phones
// (dimmed), then booted ones. The server sends it only while it's open here.
function rosterOpen() { return !$('#players').classList.contains('hidden'); }
function openRoster() {
  if (!admin) return;
  $('#players').classList.remove('hidden');
  document.body.classList.add('roster');
  renderRoster();
  net.send({ t: 'roster', on: true });
}
function closeRoster() {
  $('#players').classList.add('hidden');
  document.body.classList.remove('roster');
  net.send({ t: 'roster', on: false });
}
function toggleRoster() { rosterOpen() ? closeRoster() : openRoster(); }

// Compact ages: now, 12s, 5m, 2h, 3d.
function ago(ms) {
  const s = Math.max(0, Math.floor((Date.now() + rosterOffset - ms) / 1000));
  if (s < 5) return 'now';
  if (s < 60) return `${s}s`;
  if (s < 3600) return `${Math.floor(s / 60)}m`;
  if (s < 172800) return `${Math.floor(s / 3600)}h`;
  return `${Math.floor(s / 86400)}d`;
}

let rosterHtml = '';
function renderRoster() {
  const r = roster;
  const list = $('#players-list');
  if (!r) { list.innerHTML = '<li class="none">Loading…</li>'; return; }
  const playing = r.phones.filter(x => x.player).sort((a, b) => a.player.index - b.player.index);
  // a steady order (players by slot, the rest by name), so rows don't jump about under the mouse
  const byName = (a, b) => a.name.localeCompare(b.name, undefined, { sensitivity: 'base' }) || a.id.localeCompare(b.id);
  const others = r.phones.filter(x => !x.player && !x.booted).sort(byName);
  const booted = r.phones.filter(x => x.booted).sort(byName);
  const bits = [`${r.connected} phone${r.connected === 1 ? '' : 's'}`];
  if (r.maxPlayers) bits.push(`${playing.length}/${r.maxPlayers} playing`);
  if (r.votes) bits.push(`skip ${r.votes.skip}/${r.votes.need}`);
  $('#players-sub').textContent = bits.join(' · ');

  const row = x => {
    const cls = x.booted ? 'booted' : x.player ? 'playing' : 'watching';
    const meta = [];
    if (x.player) meta.push(`🎮 ${esc(x.player.colorName)}`);
    if (!x.online) meta.push(`<span class="off" data-gone="${x.goneAt}">📴 offline</span>`);
    if (x.skip) meta.push('<span class="skip">⏭ skip</span>');
    if (x.linger) meta.push(`<span class="linger">${r.ends === 'self' ? '🔁 again' : '⏳ linger'}</span>`);
    if (x.verdict) meta.push(esc(x.verdict));   // the emoji their vote is
    if (x.request) meta.push(`<span class="req">🙋 next: ${esc(x.request)}</span>`);
    if (x.booted) meta.push('👢 booted · back when they tap Rejoin');
    const tags = [x.github ? `@${esc(x.github)}` : '', x.admin ? '🔑 admin' : ''].filter(Boolean).join(' · ');
    return `<li class="prow ${cls}" ${x.player ? `style="--c:${esc(x.player.color)}"` : ''}>
      <span class="dot"></span>
      <div class="who"><div class="name">${esc(x.name)}${tags ? `<small>${tags}</small>` : ''}</div>
        ${meta.length ? `<div class="meta">${meta.join('')}</div>` : ''}</div>
      <span class="age" data-at="${x.lastActive}" title="Last active"></span>
      ${x.booted ? '<span class="gone">—</span>' : `<button data-boot="${esc(x.id)}" title="Take ${esc(x.name)} out of the game and the vote count; they can tap Rejoin">Boot</button>`}
    </li>`;
  };
  const group = (label, xs) => (xs.length ? `<li class="grp">${label} · ${xs.length}</li>${xs.map(row).join('')}` : '');
  const html = (r.maxPlayers ? group('Playing', playing) + group('Not playing', others) : group('Phones', others))
    + group('Booted', booted)
    || '<li class="none">No phones connected. Scan the QR code to join.</li>';
  // rebuild only on a real change, so a Boot click isn't lost to a redraw; ages tick in place
  if (html !== rosterHtml) { rosterHtml = html; list.innerHTML = html; }
  tickRoster();
}
function tickRoster() {
  for (const el of document.querySelectorAll('#players-list .age')) {
    const t = ago(Number(el.dataset.at));
    if (el.textContent !== t) { el.textContent = t; el.classList.toggle('now', t === 'now'); }
  }
  for (const el of document.querySelectorAll('#players-list [data-gone]')) el.textContent = `📴 offline ${ago(Number(el.dataset.gone))}`;
}
setInterval(() => { if (rosterOpen()) tickRoster(); }, 1000);
$('#players-list').addEventListener('click', e => {
  const b = e.target.closest('[data-boot]');
  if (!b) return;
  b.disabled = true;
  net.send({ t: 'boot', p: b.dataset.boot });
});
$('#open-players').addEventListener('click', toggleRoster);
$('#players-close').addEventListener('click', closeRoster);

// ---- library: pick what plays (pinned until you pick another or go back to rotation)
const KIND_ICON = { vibe: '👀 Vibe', toy: '🧸 Toy', game: '🎮 Game' };
// a piece's family in the library: what it grew from and what grew from it (who wished it is its byline)
function fam(p) {
  const bits = [p.lineage?.parentTitle ? `🌱 from ${esc(p.lineage.parentTitle)}` : p.lineage ? '🌱 a wish' : '', p.remixes ? `🌿 ${p.remixes} remix${p.remixes === 1 ? '' : 'es'}` : ''].filter(Boolean);
  return bits.length ? `<small class="fam">${bits.join(' · ')}</small>` : '';
}
// With a party on, the library opens on its pieces; Everything is one click away.
let libAll = false;
const inParty = p => !state?.party || p.parties.includes(state.party.slug);
$('#hostlib-scope').addEventListener('click', e => {
  const b = e.target.closest('[data-scope]');
  if (!b) return;
  libAll = b.dataset.scope === 'all';
  renderHostLib();
});
function renderHostLib() {
  $('#hostlib-scope').classList.toggle('hidden', !state?.party);
  $('#hostlib-scope [data-scope=party]').textContent = partyLabel();
  for (const b of document.querySelectorAll('#hostlib-scope button')) b.classList.toggle('on', (b.dataset.scope === 'all') === libAll);
  const list = pieces.filter(p => p.valid && (libAll || inParty(p))).sort((a, b) => a.title.localeCompare(b.title));
  $('#hostlib-grid').innerHTML = list.map(p => {
    const art = p.thumb
      ? `style="background-image:url('${esc(piecesOrigin)}/library/${esc(p.slug)}/${esc(p.thumb)}?v=${esc(p.version)}')">`
      : `style="background:linear-gradient(135deg,#3b1f6e,#0f4c5c)">${esc(p.title.split(/\s+/).slice(0, 2).map(w => w[0]).join('').toUpperCase())}`;
    const now = state?.play?.slug === p.slug ? ' now' : '';
    const extra = [KIND_ICON[p.kind] ?? '', p.players ? (p.players.join === 'anytime' ? 'drop-in' : `${Math.max(1, p.players.min)}–${p.players.max} players`) : '', p.enabled === false ? '🚧 WIP' : '']
      .filter(Boolean).join(' · ');
    return `<button class="lcard${now}" data-pin="${esc(p.slug)}"><div class="art" ${art}</div>
      <div class="meta"><b>${esc(p.title)}</b><small>${esc(byline({ author: p.author, wishedBy: p.lineage?.wishedBy }))} · ${esc(extra)}</small>${fam(p)}</div></button>`;
  }).join('') || (state?.party && !libAll ? `<p>Nothing in ${esc(partyLabel())} yet.</p>` : '<p>The library is empty.</p>');
}
function openHostLib() {
  libAll = false;
  renderHostLib();
  $('#hostlib').classList.remove('hidden');
  document.body.classList.add('libopen');
}
function closeHostLib() {
  $('#hostlib').classList.add('hidden');
  document.body.classList.remove('libopen');
}
$('#open-library').addEventListener('click', () => ($('#hostlib').classList.contains('hidden') ? openHostLib() : closeHostLib()));
$('#hostlib-close').addEventListener('click', closeHostLib);
$('#hostlib-grid').addEventListener('click', e => {
  const b = e.target.closest('[data-pin]');
  if (!b) return;
  net.send({ t: 'admin', a: 'pin', slug: b.dataset.pin });
  closeHostLib();
});
const unpin = () => { net.send({ t: 'admin', a: 'unpin' }); closeHostLib(); };
$('#unpin').addEventListener('click', unpin);
// Pin what's playing now: the same pin as a library pick, so the director holds
// its clock (and replays it if it ends) instead of moving on.
const pinCurrent = () => { if (state?.play) net.send({ t: 'admin', a: 'pin', slug: state.play.slug }); };
$('#pin').addEventListener('click', pinCurrent);
// Skip: this screen's own vote, like a phone's. Each vote speeds the piece up and
// enough of them skip it; pressing again takes it back. Greyed out while pinned (unpin instead).
function canSkip() { return !!state?.play && !state.pinned && ['intro', 'lobby', 'playing'].includes(state.phase); }
function toggleSkip() {
  if (!canSkip()) return;
  const p = state.play;
  skipVote = { playId: p.playId, on: !(skipVote.playId === p.playId && skipVote.on) };
  net.send({ t: 'skip', on: skipVote.on });
  syncControls();
}
$('#skip').addEventListener('click', toggleSkip);
$('#hostlib-rotation').addEventListener('click', unpin);

// 🏆 the podium after this piece; again takes it back
const askStandings = () => net.send({ t: 'admin', a: 'standings' });
$('#ask-standings').addEventListener('click', askStandings);
confirmTap($('#points-reset'), () => net.send({ t: 'admin', a: 'resetPoints' }));

$('#open-master').addEventListener('click', toggleMaster);
$('#master-close').addEventListener('click', closeMaster);
$('#toggle-qr').addEventListener('click', toggleQr);

// ---- drag the QR code anywhere (this screen only; double-click puts it back) ----
// Kept as fractions of the window, so it stays put across reloads and resizes.
const QR_POS = 'vn-qr-pos';
function placeQr() {
  const el = $('#qr');
  let pos = null;
  try { pos = JSON.parse(localStorage.getItem(QR_POS) ?? 'null'); } catch { /* ignore */ }
  if (!pos) { el.style.left = el.style.top = el.style.right = el.style.bottom = ''; return; }
  const w = el.offsetWidth, h = el.offsetHeight;
  const x = Math.max(0, Math.min(innerWidth - w, pos.x * innerWidth));
  const y = Math.max(0, Math.min(innerHeight - h, pos.y * innerHeight));
  Object.assign(el.style, { left: `${x}px`, top: `${y}px`, right: 'auto', bottom: 'auto' });
}
$('#qr').addEventListener('pointerdown', e => {
  if (e.button !== 0) return;
  const el = $('#qr');
  const r = el.getBoundingClientRect();
  const dx = e.clientX - r.left, dy = e.clientY - r.top;
  el.setPointerCapture(e.pointerId);
  el.classList.add('dragging');
  const move = ev => {
    localStorage.setItem(QR_POS, JSON.stringify({ x: (ev.clientX - dx) / innerWidth, y: (ev.clientY - dy) / innerHeight }));
    placeQr();
  };
  const up = () => {
    el.classList.remove('dragging');
    el.removeEventListener('pointermove', move);
    el.removeEventListener('pointerup', up);
    el.removeEventListener('pointercancel', up);
  };
  el.addEventListener('pointermove', move);
  el.addEventListener('pointerup', up);
  el.addEventListener('pointercancel', up);
  e.preventDefault();
});
$('#qr').addEventListener('dblclick', () => { localStorage.removeItem(QR_POS); placeQr(); });
addEventListener('resize', placeQr);
new ResizeObserver(placeQr).observe($('#qr'));   // it has no size while hidden: place it once it shows
$('#toggle-mute').addEventListener('click', toggleMute);

// ---- 🎧 listen: pieces react to this laptop's sound or a mic (this screen only; see hearing.js) ----
const hearing = initHearing({ post: msg => postToPiece(msg), toast, button: $('#toggle-hear'), panel: $('#hear') });
// after a reload, pick the last source back up (once, on an admin screen that has started)
let hearingResumed = false;
function resumeHearing() {
  if (!admin || !started || hearingResumed) return;
  hearingResumed = true;
  hearing.resume();
}
$('#master-reset').addEventListener('click', () => net.send({ t: 'settings', patch: defaultsPatch(settingsSchema) }));
bindSettingsForm($('#master-form'), patch => net.send({ t: 'settings', patch }));

// ---- "Contribute on GitHub!" under the controls, on every screen (watchers too) ----
// Anyone can add a piece by pull request from a fork. Hidden when the server has no GitHub repo.
function syncContribute() {
  const c = $('#contribute');
  c.classList.toggle('hidden', !repoUrl);
  if (repoUrl) Object.assign(c.querySelector('a'), { href: repoUrl, textContent: repoUrl });
}

// ---- "Add your own games" + the repo under the QR code (inside #qr, so it moves with it) ----
function syncQrRepo() {
  const box = $('#qr .add-own');
  box.classList.toggle('hidden', !repoUrl);
  if (!repoUrl) return;
  const short = repoUrl.replace(/^https?:\/\//, '').replace(/\.git$/, '').replace(/\/+$/, '');
  // a line break may come after any slash, so it wraps as "github.com/owner/" + "repo"
  box.querySelector('.repo').replaceChildren(...short.split('/').flatMap((s, i, a) =>
    i < a.length - 1 ? [s + '/', document.createElement('wbr')] : [s]));
}

// ---- 🔑 edit-access requests: guests ask with a GitHub issue form (the phone links to it) --
// The button opens the open requests on GitHub; admin projectors only. Its badge
// counts them from GitHub's public search API, at most every 5 minutes.
const ACCESS_EVERY = 5 * 60_000;
let accessCountedAt = 0;
function syncAccess() {
  $('#open-access').classList.toggle('hidden', !repoUrl);
  if (admin && repoUrl && Date.now() - accessCountedAt >= ACCESS_EVERY) countAccess();
}
setInterval(syncAccess, 60_000);
async function countAccess() {
  accessCountedAt = Date.now();
  const b = $('#open-access');
  try {
    const r = await fetch(accessCountUrl(repoUrl));
    if (!r.ok) throw new Error(`GitHub answered ${r.status}`);
    const n = (await r.json()).total_count;
    b.querySelector('.n').textContent = n;
    b.querySelector('.n').classList.toggle('some', n > 0);
    b.title = `Edit-access requests on GitHub: ${n} open (A)`;
  } catch (e) {
    console.warn('🔑 could not count the edit-access requests:', e.message);
    b.title = `Edit-access requests on GitHub (A). Couldn't count them: ${e.message}`;
  }
}
function openAccess() {
  if (admin && repoUrl) window.open(accessListUrl(repoUrl), '_blank', 'noopener');
}
$('#open-access').addEventListener('click', openAccess);

// ---- mute: this screen only --------------------------------------------------
// Pieces play their sound inside their frame, so the SDK there does the muting:
// every frame on screen hears about it now, and a new piece gets it in 'init'.
function toggleMute() {
  muted = !muted;
  localStorage.setItem('vn-muted', muted ? '1' : '0');
  for (const f of document.querySelectorAll('#stage iframe')) f.contentWindow?.postMessage({ vn: 1, t: 'mute', on: muted }, piecesOrigin);
  syncMute();
}
function syncMute() {
  const b = $('#toggle-mute');
  b.textContent = muted ? '🔇' : '🔊';
  b.title = muted ? 'This screen is muted: press to unmute (M)' : 'Mute this screen (M)';
  b.classList.toggle('on', muted);
  document.body.classList.toggle('muted', muted);
}
syncMute();

// ---- volume: this screen only, like mute -------------------------------------
// The slider scales every piece's sound (the SDK puts a gain in front of the
// speakers in each frame). Kept across reloads; - and = nudge it by 10%.
let volume = Math.max(0, Math.min(1, Number(localStorage.getItem('vn-volume') ?? 1)));
if (!Number.isFinite(volume)) volume = 1;
function setVolume(v) {
  volume = Math.round(Math.max(0, Math.min(1, v)) * 100) / 100;
  localStorage.setItem('vn-volume', String(volume));
  for (const f of document.querySelectorAll('#stage iframe')) f.contentWindow?.postMessage({ vn: 1, t: 'volume', v: volume }, piecesOrigin);
  syncVolume();
}
function syncVolume() {
  const el = $('#volume');
  el.value = String(Math.round(volume * 100));
  el.title = `Sound on this screen: ${Math.round(volume * 100)}% (- / =)`;
}
$('#volume').addEventListener('input', e => setVolume(Number(e.target.value) / 100));
syncVolume();

// ---- 🔓 unlock: a watch-only screen asks for the password --------------------
function openUnlock() {
  $('#unlock').classList.remove('hidden');
  $('#unlock input').value = '';
  $('#unlock input').focus();
}
function closeUnlock() { $('#unlock').classList.add('hidden'); }
$('#open-unlock').addEventListener('click', () => ($('#unlock').classList.contains('hidden') ? openUnlock() : closeUnlock()));
$('#unlock-close').addEventListener('click', closeUnlock);
$('#unlock').addEventListener('submit', e => {
  e.preventDefault();
  net.send({ t: 'unlock', password: $('#unlock input').value });
  $('#unlock input').value = '';
});
$('#unlock input').addEventListener('keydown', e => { if (e.key === 'Escape') closeUnlock(); });

// ---- start gate & keys ------------------------------------------------------
function start() {
  if (started) return;
  started = true;
  $('#gate').remove();
  try { new AudioContext().resume(); } catch { /* audio unlock is best-effort */ }
  net.send({ t: 'hostReady', visible: isVisible() });
  resumeHearing();
}
$('#go').addEventListener('click', start);
if (autostart) start();

window.addEventListener('keydown', e => {
  if (!started || e.target.closest?.('#master input, #unlock, #volume')) return;
  if (!admin && !['d', 'q', 'm', 'r', '-', '=', 'Escape'].includes(e.key)) return;   // a watcher: no host controls
  if (e.key === 'ArrowRight' || e.key === 'n') net.send({ t: 'admin', a: 'next' });
  else if (e.key === 'k') (state?.pinned ? unpin() : pinCurrent());
  else if (e.key === 'x') toggleSkip();
  else if (e.key === 'd') toggleDebug();
  else if (e.key === 'p') net.send({ t: 'admin', a: 'pause' });
  else if (e.key === 'h' && state?.play) net.send({ t: 'admin', a: 'hide', slug: state.play.slug });
  else if (e.key === 'q') toggleQr();
  else if (e.key === 'm') toggleMute();
  else if (e.key === '-') setVolume(volume - 0.1);
  else if (e.key === '=' || e.key === '+') setVolume(volume + 0.1);
  else if (e.key === 't') window.open('/lineage', 'vibenight-lineage');   // the forge's story and family tree
  else if (e.key === 'e') window.open('/lineage?story=1', 'vibenight-lineage');   // the ending ritual: the night's story, big
  else if (e.key === 's') toggleMaster();
  else if (e.key === 'l') ($('#hostlib').classList.contains('hidden') ? openHostLib() : closeHostLib());
  else if (e.key === 'u') toggleRoster();
  else if (e.key === 'w') askStandings();
  else if (e.key === 'a') openAccess();
  else if (e.key === 'v') hearing.toggle();
  else if (e.key === 'Escape') { closeMaster(); closeHostLib(); hearing.close(); if (rosterOpen()) closeRoster(); }
  else if (e.key === 'r' && frame) {
    const src = frame.el.src;
    frame.el.src = 'about:blank';
    frame.el.src = src;
    frame.hello = false;
    frame.mountedAt = Date.now();
  }
});
let cursorTimer;
window.addEventListener('mousemove', () => {
  document.body.classList.add('cursor');
  clearTimeout(cursorTimer);
  cursorTimer = setTimeout(() => document.body.classList.remove('cursor'), 2000);
});
