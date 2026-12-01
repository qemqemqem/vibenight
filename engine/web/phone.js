// Phone page: the remote (rate / skip / linger / queue / react) and the controller.
import { connect, esc } from './net.js';

const $ = sel => document.querySelector(sel);
const params = new URLSearchParams(location.search);
const key = params.get('key') ?? '';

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
let pieces = [];
const phoneStates = {};      // { me: {playId, d}, all: {playId, d} } from vn.phoneState
let settings = null;        // admin only
let settingsSchema = null;
let serverOffset = 0;
let admin = false;
let piecesOrigin = '';
let mine = { playId: 0, rate: null, skip: false, linger: false };
let padOpen = false;          // controller view visible
let padFor = 0;               // playId the controller was built for

const net = connect({
  hello: () => ({ t: 'hello', role: 'phone', id: me.id, name: me.name || undefined, github: me.github, key }),
  onMessage,
  onStatus: up => $('#conn').classList.toggle('hidden', up),
});

function onMessage(m) {
  switch (m.t) {
    case 'welcome':
      for (const [scope, v] of Object.entries(m.phoneStates ?? {})) phoneStates[scope] = v;
      admin = m.admin;
      piecesOrigin = m.piecesOrigin || `${location.protocol}//${location.hostname}:${m.piecesPort}`;
      pieces = m.pieces;
      $('#admin').classList.toggle('hidden', !admin);
      if (m.settings) { settings = m.settings; settingsSchema = m.settingsSchema; }
      setState(m.state);
      break;
    case 'state': setState(m.state); break;
    case 'library': pieces = m.pieces; if (!$('#library').classList.contains('hidden')) renderLibrary(); break;
    case 'toast': toast(m.text); break;
    case 'joinError': toast(m.text); break;
    case 'msg': fromPiece(m.d); break;
    case 'pstate': phoneStates[m.scope] = { playId: m.playId, d: m.d }; toPad({ t: 'state', d: m.d }); break;
    case 'settings': settings = m.settings; if (!$('#settings').classList.contains('hidden')) renderSettings(); break;
    case 'vibrate': navigator.vibrate?.(m.ms); break;
  }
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
  showRemote();
});
$('#me').addEventListener('click', showSetup);

function showRemote() {
  $('#setup').classList.add('hidden');
  $('#remote').classList.remove('hidden');
  $('#me').textContent = `${me.name} ✎`;
}

if (me.name) showRemote(); else showSetup();

// ---- state -------------------------------------------------------------------
function myPlayer() {
  return state?.play?.players.find(p => p.id === me.id) ?? null;
}

function setState(s) {
  state = s;
  serverOffset = s.serverNow - Date.now();
  const p = s.play;
  if (p && p.playId !== mine.playId) mine = { playId: p.playId, rate: null, skip: false, linger: false };

  // now playing
  if (!p) {
    $('#now-label').textContent = 'vibenight';
    $('#now-title').textContent = s.phase === 'idle' ? 'Nothing playing yet' : '…';
    $('#now-sub').textContent = '';
  } else {
    const labels = { intro: 'Up next', lobby: 'Joining now', playing: 'Now playing', outro: 'Just played' };
    $('#now-label').textContent = labels[s.phase] ?? '';
    $('#now-title').textContent = p.title;
    $('#now-sub').textContent = `by @${p.author}` + (p.players.length ? ` · ${p.players.length} playing` : '');
  }

  // join button
  const canJoin = p && p.maxPlayers > 0 && s.phase !== 'outro' &&
    (p.joinMode === 'anytime' || s.phase === 'intro' || s.phase === 'lobby');
  const joined = !!myPlayer();
  const join = $('#join');
  const backToGame = joined && s.phase !== 'outro' && p.controller !== 'none';
  join.classList.toggle('hidden', !canJoin && !backToGame);
  if (backToGame) join.textContent = '🎮 Back to the game';
  else if (canJoin) join.textContent = p.joinMode === 'anytime' ? '🎮 Play along' : `🎮 Join (${p.players.length}/${p.maxPlayers})`;

  // reactions: a piece can say what they do
  const hint = p?.reactions?.hint ?? '';
  $('#react-hint').textContent = hint ? `✨ ${hint}` : '';
  $('#react-hint').classList.toggle('hidden', !hint);
  $('#reacts').classList.toggle('live', !!hint && s.phase !== 'outro');

  // votes
  const v = p?.votes;
  $('#skip-count').textContent = v?.skip ? `${v.skip}/${v.need}` : '';
  $('#linger').textContent = p?.ends === 'self' ? '🔁 Again' : '⏳ Linger';
  $('#skip').classList.toggle('on', mine.skip);
  $('#linger').classList.toggle('on', mine.linger);
  for (const b of document.querySelectorAll('[data-rate]')) b.classList.toggle('on', b.dataset.rate === mine.rate);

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
  if (padOpen && (!p || p.playId !== padFor || !joined || s.phase === 'outro')) closePad();
  else if (padOpen) renderPadPhase();
  else if (joined && p.playId !== padFor && s.phase !== 'outro' && p.controller !== 'none') openPad();
}

// ---- remote buttons --------------------------------------------------------------
for (const b of document.querySelectorAll('[data-rate]')) {
  b.addEventListener('click', () => {
    mine.rate = b.dataset.rate;
    net.send({ t: 'rate', v: mine.rate });
    setState(state);
  });
}
for (const b of document.querySelectorAll('[data-react]')) {
  b.addEventListener('click', () => net.send({ t: 'react', e: b.dataset.react }));
}
$('#skip').addEventListener('click', () => { mine.skip = true; net.send({ t: 'skip' }); setState(state); });
$('#linger').addEventListener('click', () => { mine.linger = true; net.send({ t: 'linger' }); setState(state); });
$('#join').addEventListener('click', () => {
  if (!myPlayer()) net.send({ t: 'join' });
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

// ---- live settings (admin) ------------------------------------------------------
$('#open-settings').addEventListener('click', () => { renderSettings(); $('#settings').classList.remove('hidden'); });
$('#settings-close').addEventListener('click', () => $('#settings').classList.add('hidden'));
$('#settings-reset').addEventListener('click', () => {
  const patch = Object.fromEntries(Object.entries(settingsSchema).map(([k, s]) => [k, s.default]));
  net.send({ t: 'settings', patch });
});

function renderSettings() {
  if (!settings) return;
  const groups = {};
  for (const [k, s] of Object.entries(settingsSchema)) (groups[s.group] ??= []).push([k, s]);
  $('#settings-form').innerHTML = Object.entries(groups).map(([g, items]) => `
    <div class="panel"><div class="label">${esc(g)}</div>
      ${items.map(([k, s]) => s.type === 'bool'
        ? `<label class="set"><span><b>${esc(s.label)}</b><small>${esc(s.help)}</small></span>
             <input type="checkbox" data-set="${k}" ${settings[k] ? 'checked' : ''}></label>`
        : `<label class="set"><span><b>${esc(s.label)}</b> <output>${settings[k]}</output><small>${esc(s.help)}${settings[k] !== s.default ? ` (default ${s.default})` : ''}</small></span>
             <input type="range" data-set="${k}" min="${s.min}" max="${s.max}" step="${s.step}" value="${settings[k]}"></label>`).join('')}
    </div>`).join('');
}
let settingsTimer = null;
let pendingSettings = {};
$('#settings-form').addEventListener('input', e => {
  const k = e.target.dataset.set;
  if (!k) return;
  const v = e.target.type === 'checkbox' ? e.target.checked : Number(e.target.value);
  const out = e.target.closest('label').querySelector('output');
  if (out) out.textContent = v;
  pendingSettings[k] = v;
  clearTimeout(settingsTimer);
  settingsTimer = setTimeout(() => {
    net.send({ t: 'settings', patch: pendingSettings });
    pendingSettings = {};
  }, 250);
});

// ---- library sheet -----------------------------------------------------------
$('#pick').addEventListener('click', () => { renderLibrary(); $('#library').classList.remove('hidden'); });
$('#lib-close').addEventListener('click', () => $('#library').classList.add('hidden'));

// Image-forward cards: thumbnail (or a generated gradient), title over it, small tags.
function renderLibrary() {
  const list = [...pieces].sort((a, b) => (b.valid - a.valid) || (b.fresh - a.fresh) || a.title.localeCompare(b.title));
  $('#lib-count').textContent = `${list.filter(p => p.valid && !p.hidden).length} pieces`;
  $('#lib-list').innerHTML = list.map(p => {
    const interactive = p.controller !== 'none' || !!p.players;
    const tags = [interactive ? '<span class="tag on">📱 Interactive</span>' : '<span class="tag">👀 Watch</span>'];
    if (p.players) {
      tags.push(p.players.join === 'anytime'
        ? '<span class="tag">drop-in</span>'
        : `<span class="tag">🎮 ${Math.max(1, p.players.min)}–${p.players.max} players</span>`);
    }
    tags.push(p.ends === 'self' ? '<span class="tag">🏁 to the finish</span>' : `<span class="tag">⏱ ${p.seconds}s</span>`);
    if (p.fresh) tags.push('<span class="tag new">🆕 new</span>');
    if (p.hidden) tags.push('<span class="tag bad">hidden</span>');
    if (p.broken) tags.push('<span class="tag bad">crashing</span>');
    if (!p.valid) tags.push('<span class="tag bad">⚠️ invalid</span>');
    const st = p.stats?.plays ? `<span class="stats">🔥${p.stats.fire} 👍${p.stats.up} · ${p.stats.plays}×</span>` : '';
    const art = p.thumb
      ? `<img src="${esc(piecesOrigin)}/library/${esc(p.slug)}/${esc(p.thumb)}?v=${esc(p.version)}" alt="" loading="lazy">`
      : `<div class="ph" style="background:${gradientFor(p.slug)}">${esc(initials(p.title))}</div>`;
    const acts = [];
    if (p.valid && !p.hidden) acts.push(`<button class="primary" data-q="${esc(p.slug)}">▶ Play next</button>`);
    if (admin && p.valid) acts.push(`<button data-play="${esc(p.slug)}">⚡ Now</button>`);
    if (admin) acts.push(p.hidden ? `<button data-unhide="${esc(p.slug)}">Unhide</button>` : `<button data-hide="${esc(p.slug)}">Hide</button>`);
    const desc = p.valid ? esc(p.description) : `⚠️ ${esc(p.errors.join('; '))}`;
    return `<li class="card ${p.valid ? '' : 'bad'}">
      <div class="art">${art}<div class="art-title"><b>${esc(p.title)}</b><span>@${esc(p.author)}</span></div></div>
      <div class="tags">${tags.join('')}${st}</div>
      <div class="d">${desc}</div>
      <div class="acts">${acts.join('')}</div></li>`;
  }).join('') || '<li class="empty">The library is empty — be the first to add something!</li>';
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
    if (el) el.textContent = Math.max(0, Math.ceil((p.phaseEndsAt - now) / 1000));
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
    f.sandbox = 'allow-scripts allow-same-origin';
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
