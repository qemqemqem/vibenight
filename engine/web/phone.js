// Phone page: the remote (react and vote / skip / linger / queue) and the controller.
import { connect, esc } from './net.js';
import { settingsFormHtml, bindSettingsForm, defaultsPatch, showCommit, confirmTap } from './settings-ui.js';
import { accessRequestUrl } from './access.js';
import { emojiLine, VALUES } from './emoji.js';
import { byline } from './byline.js';
import { padMove } from './pad-state.js';
import { initForge } from './forge-phone.js';
import { idle, mountCharacter, ordinal } from './character.js';
import { easeOut, pop, ramp } from './ink.js';

const $ = sel => document.querySelector(sel);
const params = new URLSearchParams(location.search);
const key = params.get('key') ?? '';
// the party code from the projector's QR code (?c=…), remembered for reloads
if (params.get('c')) localStorage.setItem('vn.c', params.get('c'));
const partyCode = params.get('c') ?? localStorage.getItem('vn.c') ?? '';

// Identity. ?id=&name= (used by the dev page) override without touching storage.
const ephemeral = params.has('id');
const store = {
  get: k => (ephemeral ? null : localStorage.getItem(k)),
  set: (k, v) => { if (!ephemeral) localStorage.setItem(k, v); },
};
const me = {
  id: params.get('id') ?? store.get('vn.id') ?? randomId(),
  name: params.get('name') ?? store.get('vn.name') ?? '',
  github: store.get('vn.gh') ?? '',
};
store.set('vn.id', me.id);

function randomId() {
  const a = new Uint8Array(9);
  crypto.getRandomValues(a);
  return 'ph' + [...a].map(b => b.toString(36).padStart(2, '0')).join('').slice(0, 14);
}

let state = null;
let libFilter = 'newest';
let libAll = false;          // a host looking past the party that's on
let pieces = [];
const phoneStates = {};      // { me: {playId, d}, all: {playId, d} } from vn.phoneState
let settings = null;        // admin only
let settingsSchema = null;
let parties = [];           // every party the host can pick (Settings); the one that's on is state.party
let commit = null;          // the commit the server runs, shown at the top of Settings
let serverOffset = 0;
let admin = false;
let piecesOrigin = '';
let repoUrl = null;           // the GitHub repo, for the edit-access link (null: no link)
let mine = { playId: 0, vote: null, skip: false, linger: false };   // vote: the emoji that is this phone's vote
let padOpen = false;          // controller view visible
let padFor = 0;               // playId the controller was built for
let joining = 0;              // playId this phone tapped Join for, until the server puts it in or says why not
// the sheet after a play this phone was in (see showRate)
const RATE_SECONDS = 15;
let inPlay = null;            // { playId, slug, title }: the play this phone is playing
let rated = null;             // the play the open sheet rates, with this phone's vote on it
let rateTimer = 0;
let points = null;            // this phone's party points: { points, rank, of, look }, and { gained, playId } of its last game
let wantNext = 0;             // after "Play next game": join the first play after this playId that has room

let forgeUi = null;
let usedAt = Date.now();      // when someone last opened, picked up or touched this phone
const net = connect({
  hello: () => ({ t: 'hello', role: 'phone', here: Date.now() - usedAt < 30_000, id: me.id, name: me.name || undefined, github: me.github, key, code: partyCode }),
  onMessage,
  onStatus: up => $('#conn').classList.toggle('hidden', up),
});

// With no phone in use the screen plays only Vibes, so say when this one is. (Touches
// inside a controller come through its own messages.)
let toldAt = 0;
function used() {
  usedAt = Date.now();
  if (usedAt - toldAt < 10_000) return;
  toldAt = usedAt;
  net.send({ t: 'here' });
}
for (const ev of ['pointerdown', 'keydown', 'wheel']) window.addEventListener(ev, used, { passive: true, capture: true });
document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') used(); });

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
      for (const [scope, v] of Object.entries(m.phoneStates ?? {})) {
        phoneStates[scope] = v;
        // after a reconnect, an open controller gets the latest state too
        if (padFrame && padFramePlay === v.playId) toPad({ t: 'state', d: v.d });
      }
      admin = m.admin;
      piecesOrigin = m.piecesOrigin || `${location.protocol}//${location.hostname}:${m.piecesPort}`;
      pieces = m.pieces;
      parties = m.parties ?? [];
      repoUrl = m.repoUrl ?? null;
      renderAccess();
      $('#admin').classList.toggle('hidden', !admin);
      if (m.settings) { settings = m.settings; settingsSchema = m.settingsSchema; }
      commit = m.commit ?? null;
      setPoints(m.points);
      sources = m.sources ?? [];
      joining = 0;   // a join sent before the connection dropped may be lost
      setState(m.state);
      renderSources();
      forgeUi.update(m.forge);
      forgeUi.updateAdmin(m.forgeAdmin);
      showBooted(!!m.booted);
      break;
    case 'booted': showBooted(true); break;
    case 'needCode': showNeedCode(); break;
    case 'state': setState(m.state); forgeUi.onState(); break;
    case 'forge': forgeUi.update(m.forge); break;
    case 'forgeAdmin': forgeUi.updateAdmin(m.admin); break;
    case 'library': pieces = m.pieces; parties = m.parties ?? []; if (!$('#library').classList.contains('hidden')) renderLibrary(); break;
    case 'toast': toast(m.text); break;
    case 'joinError': toast(m.text); joining = 0; setState(state); break;
    case 'msg': fromPiece(m.d); break;
    case 'pstate': phoneStates[m.scope] = { playId: m.playId, d: m.d }; toPad({ t: 'state', d: m.d }); break;
    case 'settings': settings = m.settings; if (!$('#settings').classList.contains('hidden')) renderSettings(); break;
    case 'commit': commit = m.commit; showCommit($('#settings-commit'), commit); break;
    case 'vibrate': navigator.vibrate?.(m.ms); break;
    case 'points': setPoints(m); break;
    case 'source': sources = [m.source, ...sources.filter(s => s.text !== m.source.text)]; renderSources(); break;
  }
}

// ---- party code ------------------------------------------------------------------
// This party asks for its code: it comes with the QR code on the big screen.
function showNeedCode() {
  net.stop();
  localStorage.removeItem('vn.c');
  document.body.innerHTML = '<section class="screen" style="text-align:center;padding-top:30vh"><div class="logo">vibe<span>hearth</span></div><p style="font-size:1.2em">🔒 Scan the QR code on the big screen to join this party.</p></section>';
}

// ---- setup -------------------------------------------------------------------
function showSetup() {
  $('#setup').classList.remove('hidden');
  $('#remote').classList.add('hidden');
  $('#name').value = me.name;
  $('#github').value = me.github;
  $('#name').focus();
}
$('#save').addEventListener('click', () => {
  const name = $('#name').value.trim();
  if (!name) return $('#name').focus();
  me.name = name;
  me.github = $('#github').value.trim().replace(/^@/, '');
  store.set('vn.name', me.name);
  store.set('vn.gh', me.github);
  net.send({ t: 'profile', name: me.name, github: me.github });
  renderAccess();
  showRemote();
});
$('#me').addEventListener('click', showSetup);

function showRemote() {
  $('#setup').classList.add('hidden');
  $('#remote').classList.remove('hidden');
  $('#me').textContent = `${me.name} ✎`;
}

if (me.name) showRemote(); else showSetup();
forgeUi = initForge({ net, me, getState: () => state, isAdmin: () => admin, toast });

// The link at the bottom: ask on GitHub for edit access, with the issue form
// prefilled from this phone's name and GitHub login.
function renderAccess() {
  const a = $('#access');
  a.classList.toggle('hidden', !repoUrl);
  if (repoUrl) a.href = accessRequestUrl(repoUrl, me);
}

// ---- state -------------------------------------------------------------------
function myPlayer() {
  return state?.play?.players.find(p => p.id === me.id) ?? null;
}

// The party that's on: a pill in the header, and the library narrows to it.
const partyLabel = () => (state?.party ? `${state.party.emoji} ${state.party.title}` : '');
let partyShown = '';
function renderParty() {
  if (partyLabel() === partyShown) return;
  partyShown = partyLabel();
  $('#party').textContent = partyShown;
  $('#party').classList.toggle('hidden', !partyShown);
  libAll = false;
  if (!$('#library').classList.contains('hidden')) renderLibrary();
}

// ---- party points: this phone's own total and place (the standings are on the big screen) ----
const place = p => (p.of > 1 ? `${ordinal(p.rank)} of ${p.of}` : 'first on the board');
function setPoints(p) {
  points = p?.points ? p : null;
  $('#points').classList.toggle('hidden', !points);
  if (!points) return;
  $('#points span').innerHTML = `<b>${points.points}</b> party points, ${place(points)}`;
  mountCharacter($('#points i'), points.look);
}

// ---- where the facts come from (vn.source) ------------------------------------------
const FEW = 3;
let sources = [];          // newest first
let sourcesOpen = false;   // the whole list, not just the last few
let sourcesPlay = -1;      // the play they were last drawn for
const sourceHtml = s => `<span>${esc(s.text)}</span><small>${s.links.length > 1 ? 'Sources' : 'Source'}: ${s.links.map(l => `<a href="${esc(l.url)}" target="_blank" rel="noopener">${esc(l.site)}</a>`).join(', ')}</small>`;
function renderSources() {
  sourcesPlay = state?.play?.playId ?? 0;
  // the fact that's up now goes with "Now playing"; the rest are in the list
  const now = sources[0]?.playId === state?.play?.playId ? sources[0] : null, rest = now ? sources.slice(1) : sources;
  $('#now-source').classList.toggle('hidden', !now);
  $('#now-source').innerHTML = now ? sourceHtml(now) : '';
  $('#sources').classList.toggle('hidden', !rest.length);
  $('#sources-list').innerHTML = rest.slice(0, sourcesOpen ? undefined : FEW).map(s => `<li class="source">${sourceHtml(s)}</li>`).join('');
  $('#sources-all').textContent = sourcesOpen ? 'Show fewer' : `Show all ${rest.length}`;
  $('#sources-all').classList.toggle('hidden', rest.length <= FEW);
}
$('#sources-all').addEventListener('click', () => { sourcesOpen = !sourcesOpen; renderSources(); });

// after a game: this phone's character jumps for joy while its points count up
function celebrate({ look, gained, points: total, rank, of }) {
  const line = n => { $('#rate-points b').textContent = `+${n}`; };
  $('#rate-points small').innerHTML = `party points<br>${total} in all, ${place({ rank, of })}`;
  const joy = gained >= 50 ? 1 : 0.55;   // a good game gets higher jumps
  mountCharacter($('#rate-points i'), look, t => {
    line(Math.round(gained * easeOut(ramp(t, 0.35, 1.25))));
    const up = Math.abs(Math.sin(t * 6.5)) * joy * (1 - ramp(t, 3, 4.5));
    const wave = 0.5 + 0.5 * Math.sin(t * 9);
    return {
      ...idle(t, look), s: 0.86, y: 169 + 160 * (1 - pop(t, 0.05, 0.45)) - 26 * up, sy: 0.95 + 0.08 * up, sx: 1.04 - 0.07 * up,
      mouth: 'joy', happy: t < 3.4 && Math.floor(t / 1.1) % 2 === 0, feet: [[-3, -8 * up], [3, -8 * up]],
      hands: t < 4.5 ? [[-46, -40 - 16 * wave], [46, -56 + 16 * wave]] : [[-56, 18], [52, -40 - 14 * wave]],
    };
  });
}

function setState(s) {
  state = s;
  serverOffset = s.serverNow - Date.now();
  const p = s.play;
  renderParty();
  document.body.classList.toggle('finale', !!s.finale);   // nothing else can play: only the reactions stay (phone.css)
  notePlayed(s);   // before mine resets: the sheet lights the vote this phone gave
  if (p && p.playId !== mine.playId) mine = { playId: p.playId, vote: null, skip: false, linger: false };
  if ((p?.playId ?? 0) !== sourcesPlay) renderSources();

  // admin: pin / unpin what's playing (the same pin as the projector's library)
  const pinBtn = $('#admin-pin');
  pinBtn.dataset.admin = s.pinned ? 'unpin' : 'pin';
  pinBtn.textContent = s.pinned ? '↩ Unpin · back to rotation' : '📌 Pin this (stop rotating)';
  pinBtn.disabled = !s.pinned && !p;
  $('#admin-standings').classList.toggle('on', s.showNext);
  $('#now .bar').classList.toggle('hidden', !!s.pinned);   // Library mode has no clock

  // now playing
  if (!p) {
    $('#now-label').textContent = s.phase === 'show' ? 'On the big screen' : 'vibe hearth';
    $('#now-title').textContent = s.phase === 'idle' ? 'Nothing playing yet' : s.phase !== 'show' ? '…' : s.show.beats.some(b => b.type === 'podium') ? 'Party points' : 'Remember this?';
    $('#now-sub').textContent = '';
  } else {
    const labels = { intro: 'Up next', lobby: 'Joining now', playing: 'Now playing', outro: 'Just played' };
    $('#now-label').textContent = labels[s.phase] ?? '';
    $('#now-title').textContent = p.title;
    $('#now-sub').textContent = `by ${byline(p)}` + (p.players.length ? ` · ${p.players.length} playing` : '');
  }

  // join button: open for the whole play (a lobby only gathers the starting set), up to max players
  joinWanted(s);
  const canJoin = p && p.maxPlayers > 0 && ['intro', 'lobby', 'playing'].includes(s.phase);
  const joined = !!myPlayer();
  const full = canJoin && !joined && p.players.length >= p.maxPlayers;
  const join = $('#join');
  const backToGame = joined && p.controller !== 'none';
  const waiting = !!wantNext && !joined;   // "Play next game", and no game with room is on yet
  join.classList.toggle('hidden', !canJoin && !backToGame && !waiting);
  join.disabled = !backToGame && !waiting && full;
  if (backToGame) join.textContent = '🎮 Back to the game';
  else if (waiting) join.textContent = "⏳ You'll join the next game · tap to cancel";
  else if (full) join.textContent = `Game full (${p.players.length}/${p.maxPlayers})`;
  else if (canJoin) {
    join.textContent = p.joinMode === 'anytime' ? '🎮 Play along'
      : s.phase === 'playing' ? `🎮 Jump in (${p.players.length}/${p.maxPlayers})`
      : `🎮 Join (${p.players.length}/${p.maxPlayers})`;
  }

  // reactions: a piece can say what they do
  const hint = p?.reactions?.hint ?? '';
  $('#react-hint').textContent = hint ? `✨ ${hint}` : '';
  $('#react-hint').classList.toggle('hidden', !hint);
  $('#reacts').classList.toggle('live', !!hint && s.phase !== 'outro');

  // votes
  const v = p?.votes;
  $('#skip-count').textContent = v?.skip ? `${v.skip}/${v.need}${v.speedup > 1 ? ' · faster' : ''}` : '';
  $('#linger').textContent = p?.ends === 'self' ? '🔁 Again' : '⏳ Linger';
  $('#skip').classList.toggle('on', mine.skip);
  $('#linger').classList.toggle('on', mine.linger);
  for (const b of document.querySelectorAll('[data-react]')) b.classList.toggle('on', b.dataset.react === mine.vote);

  // up next: requests, fresh pieces, then the shuffle pick
  const why = u => ({
    requested: `🙋 ${esc(u.byName)} asked for it`,
    fresh: '🆕 just merged',
    again: '🔁 one more time',
    shuffle: '🎲 shuffle',
  }[u.why] ?? '');
  $('#queue').innerHTML = (s.upNext ?? []).map(u => `<li>
      ${u.thumb
        ? `<img src="${esc(piecesOrigin)}/library/${esc(u.slug)}/${esc(u.thumb)}?v=${esc(u.version)}" alt="">`
        : `<div class="ph" style="background:${gradientFor(u.slug)}">${esc(initials(u.title))}</div>`}
      <div><b>${esc(u.title)}</b><small>${why(u)}</small></div></li>`).join('')
    || '<li class="none">Nothing lined up yet</li>';

  // controller
  dropStalePad();
  if (joined) joining = 0;
  const move = padMove({ open: padOpen, padFor, playId: p?.playId ?? 0, phase: s.phase, controller: p?.controller, joined, joining });
  if (move === 'close') { closePad(); padFor = 0; }   // back in later (say, after a dropped connection), it opens again
  else if (move === 'open') openPad();
  else if (padOpen) renderPadPhase();
}

// ---- remote buttons --------------------------------------------------------------
// What this phone liked, kept on the phone: pieces it last voted for with a cheer.
const likes = JSON.parse(store.get('vn.likes') ?? '{}');   // slug → true
function noteLike(slug, liked) {
  if (!slug) return;
  if (liked) likes[slug] = true; else delete likes[slug];
  store.set('vn.likes', JSON.stringify(likes));
}
// Every emoji is a reaction and a vote: the last one sent that carries a value
// (😱 and 💀 don't) is this phone's vote on the piece, and its button stays lit.
for (const b of document.querySelectorAll('[data-react]')) {
  b.addEventListener('click', () => {
    const e = b.dataset.react;
    net.send({ t: 'react', e });
    if (!VALUES[e]) return;
    mine.vote = e;
    noteLike(state?.play?.slug, VALUES[e] > 0);
    if (state) setState(state);
  });
}
// each skip vote speeds the piece up, enough of them skip it; a second tap takes yours back
$('#skip').addEventListener('click', () => { mine.skip = !mine.skip; net.send({ t: 'skip', on: mine.skip }); setState(state); });
$('#linger').addEventListener('click', () => { mine.linger = !mine.linger; net.send({ t: 'linger', on: mine.linger }); setState(state); });
$('#join').addEventListener('click', () => {
  if (wantNext && !myPlayer()) { wantNext = 0; setState(state); return; }   // cancel "Play next game"
  if (!myPlayer()) { joining = state.play.playId; net.send({ t: 'join' }); }
  if (state.play.controller !== 'none') openPad();
});
// a new play replaces a kept controller page
function dropStalePad() {
  if (padFrame && !padOpen && padFramePlay !== state?.play?.playId) closePad();
}
for (const b of document.querySelectorAll('[data-admin]')) {
  b.addEventListener('click', () => {
    const a = b.dataset.admin;
    net.send({ t: 'admin', a, slug: state?.play?.slug });
  });
}

// ---- after a play this phone was in: rate it, then play on or go back ------------
// The sheet comes up once the play is over and its controller has closed (through
// the outro a piece can still show "You won!" there). It lights the vote this phone
// already gave, and goes away by itself after RATE_SECONDS. Joining a lobby that
// never started doesn't count as having played.
function notePlayed(s) {
  const p = s.play;
  if (inPlay && p?.playId !== inPlay.playId) {
    showRate({ ...inPlay, vote: mine.playId === inPlay.playId ? mine.vote : null });
    inPlay = null;
  }
  if (p && ['playing', 'outro'].includes(s.phase) && myPlayer()) inPlay = { playId: p.playId, slug: p.slug, title: p.title };
}

function showRate(play) {
  rated = play;
  $('#rate-title').textContent = play.title;
  const won = points?.playId === play.playId && points.gained;   // what this game just gave this phone
  $('#rate-points').classList.toggle('hidden', !won);
  if (won) celebrate(points);
  renderRate();
  $('#rate').classList.remove('hidden');
  const bar = $('#rate-timer');   // restart the countdown
  bar.style.animation = 'none';
  void bar.offsetWidth;
  bar.style.animation = `rate-countdown ${RATE_SECONDS}s linear forwards`;
  clearTimeout(rateTimer);
  rateTimer = setTimeout(closeRate, RATE_SECONDS * 1000);
}

function closeRate() {
  clearTimeout(rateTimer);
  rated = null;
  $('#rate').classList.add('hidden');
}

function renderRate() {
  for (const b of document.querySelectorAll('[data-rate]')) b.classList.toggle('on', b.dataset.rate === rated?.vote);
}

// a vote on the play that just ended (the server takes it even after the play has finished)
for (const b of document.querySelectorAll('[data-rate]')) {
  b.addEventListener('click', () => {
    if (!rated) return;
    rated.vote = b.dataset.rate;
    net.send({ t: 'rate', playId: rated.playId, e: rated.vote });
    noteLike(rated.slug, VALUES[rated.vote] > 0);
    renderRate();
  });
}
$('#rate-next').addEventListener('click', () => {
  if (!rated) return;
  wantNext = rated.playId;
  closeRate();
  setState(state);   // joins now if a game with room is on; otherwise the next one
  if (wantNext) toast("🎮 You'll join the next game");
});
$('#rate-back').addEventListener('click', closeRate);

// "Play next game": join the first play after the rated one that has room. The
// controller opens on its own once the server has us in.
function joinWanted(s) {
  const p = s.play;
  if (!wantNext || !p || p.playId <= wantNext) return;
  if (myPlayer()) { wantNext = 0; return; }
  if (p.maxPlayers > 0 && ['intro', 'lobby', 'playing'].includes(s.phase) && p.players.length < p.maxPlayers) {
    wantNext = 0;
    net.send({ t: 'join' });
  }
}

// ---- booted by the host ----------------------------------------------------------
// The server ignores this phone until it rejoins; a reload or reconnect stays booted.
function showBooted(on) {
  $('#booted').classList.toggle('hidden', !on);
  if (!on) return;
  closePad();
  closeRate();
  inPlay = null;
  wantNext = 0;
  padFor = 0;   // after Rejoin puts us back in the game, the controller opens again
  mine = { playId: state?.play?.playId ?? 0, vote: mine.vote, skip: false, linger: false };   // the votes went
  if (state) setState(state);
}
$('#rejoin').addEventListener('click', () => { net.send({ t: 'rejoin' }); showBooted(false); });

// ---- live settings (admin) ------------------------------------------------------
$('#open-settings').addEventListener('click', () => { renderSettings(); $('#settings').classList.remove('hidden'); });
$('#settings-close').addEventListener('click', () => $('#settings').classList.add('hidden'));
confirmTap($('#points-reset'), () => net.send({ t: 'admin', a: 'resetPoints' }));
$('#settings-reset').addEventListener('click', () => net.send({ t: 'settings', patch: defaultsPatch(settingsSchema) }));

function renderSettings() {
  showCommit($('#settings-commit'), commit);
  if (settings) $('#settings-form').innerHTML = settingsFormHtml(settingsSchema, settings, { parties, pieces });
}
setInterval(() => { if (!$('#settings').classList.contains('hidden')) showCommit($('#settings-commit'), commit); }, 15_000);
bindSettingsForm($('#settings-form'), patch => net.send({ t: 'settings', patch }));

// ---- library sheet -----------------------------------------------------------
$('#lib-scope').addEventListener('click', e => {
  const b = e.target.closest('[data-scope]');
  if (!b) return;
  libAll = b.dataset.scope === 'all';
  renderLibrary();
});
$('#pick').addEventListener('click', () => { renderLibrary(); $('#library').classList.remove('hidden'); });
$('#lib-filter').addEventListener('click', e => {
  const b = e.target.closest('[data-filter]');
  if (!b) return;
  libFilter = b.dataset.filter;
  for (const x of document.querySelectorAll('#lib-filter button')) x.classList.toggle('on', x === b);
  renderLibrary();
});
$('#lib-close').addEventListener('click', () => $('#library').classList.add('hidden'));

// Image-forward cards: thumbnail (or a generated gradient), title over it, small tags.
function renderLibrary() {
  // newest first: by when each piece was last built
  let list = [...pieces].sort((a, b) => (b.valid - a.valid) || ((b.updatedAt ?? 0) - (a.updatedAt ?? 0)) || a.title.localeCompare(b.title));
  const party = state?.party;
  if (party && !(admin && libAll)) list = list.filter(p => p.parties.includes(party.slug));
  $('#lib-scope').classList.toggle('hidden', !party || !admin);
  $('#lib-scope [data-scope=party]').textContent = partyLabel();
  for (const b of document.querySelectorAll('#lib-scope button')) b.classList.toggle('on', (b.dataset.scope === 'all') === libAll);
  if (libFilter === 'liked') list = list.filter(p => likes[p.slug]);
  const kindsOn = state?.kinds ?? { vibe: true, toy: true, game: true };
  $('#lib-count').textContent = `${list.filter(p => p.valid && !p.hidden).length} pieces`;
  $('#lib-list').innerHTML = list.map(p => {
    const kindTag = { vibe: '<span class="tag">👀 Vibe</span>', toy: '<span class="tag on">🧸 Toy</span>', game: '<span class="tag game">🎮 Game</span>' }[p.kind] ?? '';
    const tags = [kindTag];
    if (p.enabled === false) tags.push('<span class="tag bad">🚧 work in progress</span>');
    else if (p.kind && kindsOn[p.kind] === false) tags.push('<span class="tag bad">off right now</span>');
    if (p.players) {
      tags.push(p.players.join === 'anytime'
        ? '<span class="tag">drop-in</span>'
        : `<span class="tag">🎮 ${Math.max(1, p.players.min)}–${p.players.max} players</span>`);
    }
    tags.push(p.ends === 'self' ? '<span class="tag">🏁 to the finish</span>' : `<span class="tag">⏱ ${p.seconds}s</span>`);
    if (p.fresh) tags.push('<span class="tag new">🆕 new</span>');
    if (p.updatedAt) tags.push(`<span class="tag">${esc(ago(p.updatedAt))}</span>`);
    if (p.hidden) tags.push('<span class="tag bad">hidden</span>');
    if (p.broken) tags.push('<span class="tag bad">crashing</span>');
    if (!p.valid) tags.push('<span class="tag bad">⚠️ invalid</span>');
    // its top three emoji of all time, and how often it has played
    const bits = [emojiLine(p.stats?.emoji, 3), p.stats?.plays ? `${p.stats.plays}×` : ''].filter(Boolean);
    const st = bits.length ? `<span class="stats">${esc(bits.join(' · '))}</span>` : '';
    const art = p.thumb
      ? `<img src="${esc(piecesOrigin)}/library/${esc(p.slug)}/${esc(p.thumb)}?v=${esc(p.version)}" alt="" loading="lazy">`
      : `<div class="ph" style="background:${gradientFor(p.slug)}">${esc(initials(p.title))}</div>`;
    const acts = [];
    if (p.valid && !p.hidden && p.enabled !== false) acts.push(`<button class="primary" data-q="${esc(p.slug)}">▶ Play next</button>`);
    if (admin && p.valid) acts.push(`<button data-play="${esc(p.slug)}">⚡ Now</button>`);
    if (admin) acts.push(p.hidden ? `<button data-unhide="${esc(p.slug)}">Unhide</button>` : `<button data-hide="${esc(p.slug)}">Hide</button>`);
    const desc = p.valid ? esc(p.description) : `⚠️ ${esc(p.errors.join('; '))}`;
    // its family: what it grew from, and what grew from it (who wished it is its byline)
    const fam = [
      p.lineage?.parentTitle ? `🌱 grown from <b>${esc(p.lineage.parentTitle)}</b>` : p.lineage ? '🌱 a new wish' : '',
      p.remixes ? `🌿 ${p.remixes} remix${p.remixes === 1 ? '' : 'es'}` : '',
    ].filter(Boolean).join(' · ');
    if (forgeUi?.on() && p.valid) acts.push(`<button data-remixbase="${esc(p.slug)}" data-title="${esc(p.title)}">🎛 Remix</button>`);
    return `<li class="card ${p.valid ? '' : 'bad'}">
      <div class="art">${art}<div class="art-title"><b>${esc(p.title)}</b><span>${esc(byline({ author: p.author, wishedBy: p.lineage?.wishedBy }))}</span></div></div>
      <div class="tags">${tags.join('')}${st}</div>
      <div class="d">${desc}</div>${fam ? `<div class="fam">${fam}</div>` : ''}
      <div class="acts">${acts.join('')}</div></li>`;
  }).join('') || (libFilter === 'liked'
    ? '<li class="empty">Nothing yet. Send a piece 👍, 🔥 or any cheer, and it shows up here.</li>'
    : party ? `<li class="empty">Nothing in ${esc(partyLabel())} yet.</li>`
    : '<li class="empty">The library is empty — be the first to add something!</li>');
}

function ago(ms) {
  const m = Math.round((Date.now() - ms) / 60000);
  if (m < 1) return 'just now';
  if (m < 60) return `${m} min ago`;
  const h = Math.round(m / 60);
  return h < 48 ? `${h} h ago` : `${Math.round(h / 24)} d ago`;
}

function hashOf(s) {
  let h = 2166136261;
  for (const c of s) h = Math.imul(h ^ c.charCodeAt(0), 16777619);
  return h >>> 0;
}
function gradientFor(slug) {
  const h = hashOf(slug), a = h % 360, b = (a + 60 + (h >> 9) % 120) % 360;
  return `linear-gradient(135deg, hsl(${a} 80% 45%), hsl(${b} 85% 30%))`;
}
function initials(title) {
  return title.split(/\s+/).filter(Boolean).slice(0, 2).map(w => w[0]).join('').toUpperCase();
}

$('#lib-list').addEventListener('click', e => {
  const b = e.target.closest('button');
  if (!b) return;
  if (b.dataset.q) { net.send({ t: 'queue', slug: b.dataset.q }); toast('Queued!'); $('#library').classList.add('hidden'); }
  if (b.dataset.remixbase) { $('#library').classList.add('hidden'); forgeUi.remixPiece(b.dataset.remixbase, b.dataset.title); }
  if (b.dataset.play) { net.send({ t: 'admin', a: 'play', slug: b.dataset.play }); $('#library').classList.add('hidden'); }
  if (b.dataset.hide) net.send({ t: 'admin', a: 'hide', slug: b.dataset.hide });
  if (b.dataset.unhide) net.send({ t: 'admin', a: 'unhide', slug: b.dataset.unhide });
});

// ---- time bar ----------------------------------------------------------------
function animate() {
  requestAnimationFrame(animate);
  const p = state?.play;
  if (!p) return;
  const now = state.paused ? state.serverNow : Date.now() + serverOffset;
  let frac = 0;
  if (state.phase === 'playing') frac = Math.min(1, (p.progress + (p.rate * (now - state.serverNow)) / 1000) / p.total);
  else if (state.phase === 'outro') frac = 1;
  $('#now-bar').style.width = `${(frac * 100).toFixed(1)}%`;
  if (padOpen && state.phase === 'lobby') {
    const el = document.querySelector('[data-lobby-count]');
    if (el) el.textContent = Math.max(0, Math.ceil(p.rate * (p.phaseEndsAt - now) / 1000));
  }
}
requestAnimationFrame(animate);

function toast(text) {
  const el = document.createElement('div');
  el.className = 'toast';
  el.textContent = text;
  $('#toasts').appendChild(el);
  setTimeout(() => { el.style.opacity = '0'; }, 3500);
  setTimeout(() => el.remove(), 4100);
}

// =============================================================================
// Controller: a thin engine bar on top; everything below belongs to the piece.
// Built-in pads are /sdk/pads/<name>.html; a piece can name its own page.
// =============================================================================
let padFrame = null;

function controllerUrl(p) {
  return p.controller.endsWith('.html')
    ? `${piecesOrigin}/library/${p.slug}/${p.controller}?play=${p.playId}&v=${p.version}`
    : `${piecesOrigin}/sdk/pads/${p.controller}.html?play=${p.playId}`;
}

// The controller page lives for the whole play: "← Remote" only hides it, so its
// state survives a trip back to the remote.
let padFramePlay = 0;
function openPad() {
  const p = state.play;
  if (!p || p.controller === 'none') return;
  padOpen = true;
  padFor = p.playId;
  $('#pad-title').textContent = p.title;
  $('#pad').classList.remove('hidden');
  if (!padFrame || padFramePlay !== p.playId) {
    const f = document.createElement('iframe');
    f.allow = 'autoplay; accelerometer; gyroscope; vibrate';
    f.sandbox = 'allow-scripts allow-same-origin allow-popups allow-popups-to-escape-sandbox';   // popups: a source link opens in a new tab
    f.src = controllerUrl(p);
    $('#pad-body').replaceChildren(f);
    padFrame = f;
    padFramePlay = p.playId;
    padPlayerSent = '';
  }
  renderPadPhase();
}

function closePad({ keep = false } = {}) {
  padOpen = false;
  $('#pad').classList.add('hidden');
  if (!keep) {
    $('#pad-body').replaceChildren();
    padFrame = null;
    padFramePlay = 0;
  }
}
$('#pad-back').addEventListener('click', () => { closePad({ keep: true }); padFor = state?.play?.playId ?? 0; });

let padPhaseSent = null;
function renderPadPhase() {
  const p = state.play;
  const pl = myPlayer();
  if (pl) {
    document.documentElement.style.setProperty('--me', pl.color);
    $('#pad-me').textContent = pl.name;
  }
  // Lobby status lives in the bar, so the piece keeps the whole screen.
  const status = $('#pad-lobby');
  if (state.phase === 'lobby') {
    const enough = p.players.length >= Math.max(1, p.minPlayers);
    status.innerHTML = `Starts in <b data-lobby-count>…</b>s ${enough ? '<button id="start-now">Start now</button>' : `· need ${p.minPlayers}`}`;
    status.querySelector('#start-now')?.addEventListener('click', () => net.send({ t: 'start' }));
    status.classList.remove('hidden');
  } else if (state.phase === 'intro') {
    status.textContent = 'Get ready…';
    status.classList.remove('hidden');
  } else {
    status.classList.add('hidden');
  }
  if (padFrame && padPhaseSent !== `${p.playId}:${state.phase}`) {
    padPhaseSent = `${p.playId}:${state.phase}`;
    toPad({ t: 'phase', phase: state.phase });
  }
  // the controller may have opened before the join was confirmed: send the player when it arrives
  const plKey = pl ? `${p.playId}:${pl.id}:${pl.color}:${pl.name}` : '';
  if (padFrame && plKey && plKey !== padPlayerSent) {
    padPlayerSent = plKey;
    toPad({ t: 'player', player: pl });
  }
}
let padPlayerSent = '';

function toPad(msg) {
  padFrame?.contentWindow?.postMessage({ vnc: 1, ...msg }, piecesOrigin);
}

// Messages from the piece for this play, replayed to the controller page when
// it (re)loads, so what the piece sent at join time isn't lost.
let padLog = { playId: 0, msgs: [] };
function fromPiece(d) {
  const playId = state?.play?.playId ?? 0;
  if (padLog.playId !== playId) padLog = { playId, msgs: [] };
  padLog.msgs.push(d);
  if (padLog.msgs.length > 30) padLog.msgs.shift();
  toPad({ t: 'msg', d });
}

window.addEventListener('message', ev => {
  if (!padFrame || ev.source !== padFrame.contentWindow || ev.origin !== piecesOrigin) return;
  const m = ev.data;
  if (!m || m.vnc !== 1) return;
  const p = state?.play;
  if (m.t === 'hello' && p) {
    const pl = myPlayer();
    toPad({ t: 'init', player: pl, phase: state.phase, piece: { slug: p.slug, title: p.title, buttons: p.buttons } });
    // anything sent before the page was listening was lost: the player goes again when it's known
    padPlayerSent = pl ? `${p.playId}:${pl.id}:${pl.color}:${pl.name}` : '';
    if (padLog.playId === p.playId) for (const d of padLog.msgs) toPad({ t: 'msg', d });
    // phone state: shared first, then this player's (latest wins)
    for (const k of ['all', 'me']) if (phoneStates[k]?.playId === p.playId) toPad({ t: 'state', d: phoneStates[k].d });
  } else if (m.t === 'input' && m.d && ['pad', 'touch', 'custom'].includes(m.d.type)) {
    net.send({ t: 'in', d: m.d });
  } else if (m.t === 'alive') {
    net.send({ t: 'alive', touch: !!m.touch });
  } else if (m.t === 'toast' && typeof m.text === 'string') {
    toast(m.text.slice(0, 80));
  } else if (m.t === 'vibrate') {
    navigator.vibrate?.(Math.min(1000, Number(m.ms) || 30));
  }
});
