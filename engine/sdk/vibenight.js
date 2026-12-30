// vibenight SDK: import this from your piece.
//
//   import vn from '/sdk/vibenight.js';
//
//   const { ctx } = vn.canvas();                 // full-screen 2D canvas
//   vn.onJoin(p => spawn(p));                    // p = { id, name, color, index }
//   vn.onLeave(p => despawn(p));
//   vn.onInput((p, input) => { ... });           // input events, see below
//   vn.loop(dt => { const pad = vn.pad(p.id); ... draw(ctx); });
//   vn.ready();                                  // call once you're loaded
//   vn.end({ winner: 'Alice' });                 // only if `ends: self`
//
// Input from standard controllers (vibe.yaml `controller:`):
//   joystick / dpad / buttons → { type: 'pad', x, y, a, b, buttons: [bools] }
//                                 x, y in -1..1 (y is down-positive, like the screen)
//   touchpad                  → { type: 'touch', phase: 'start'|'move'|'end', x, y, aspect }  (x, y in 0..1;
//                                 aspect = pad width / height, about 0.5 on a portrait phone)
//   custom                    → { type: 'custom', data }   (whatever your controller.html sends)
//
// Opened directly in a browser (not inside the engine) the SDK fakes a host:
// the keyboard is player 1 (arrows/WASD, Z/Space = A, X/Shift = B) and the
// mouse acts as a touchpad, so you can build without phones.

const inEngine = window.parent !== window;
const params = new URLSearchParams(location.search);
const playId = Number(params.get('play') ?? 0);

// ---- mute: a projector's 🔇 button (that screen only) -----------------------
// The sound plays in this frame, out of the projector's reach, so when it says
// "mute" the SDK suspends every AudioContext the page makes (yours, Tone's,
// Howler's) and mutes its audio/video elements. This runs before your code does,
// so it sees the contexts you create. While muted, resume() does nothing: pieces
// that keep calling it (to start sound on the first click) would otherwise let
// a burst of queued notes out each time, before the suspend below catches up.
let muted = false;
const audioContexts = new Set();
const mutedMedia = new Set();
const origResume = typeof AudioContext === 'function' ? AudioContext.prototype.resume : null;
if (origResume) {
  AudioContext.prototype.resume = function (...args) {
    if (muted) return Promise.resolve();
    return origResume.apply(this, args);
  };
}
function trackContext(ac) {
  if (audioContexts.has(ac)) return;
  audioContexts.add(ac);
  ac.addEventListener('statechange', () => { if (muted && ac.state === 'running') ac.suspend(); });
  if (muted) ac.suspend();
}
for (const name of ['AudioContext', 'webkitAudioContext']) {
  const Orig = window[name];
  if (typeof Orig !== 'function') continue;
  window[name] = new Proxy(Orig, {
    construct(target, args, newTarget) {
      const ac = Reflect.construct(target, args, newTarget);
      trackContext(ac);
      return ac;
    },
  });
}
if (typeof HTMLMediaElement === 'function') {
  const mediaPlay = HTMLMediaElement.prototype.play;
  HTMLMediaElement.prototype.play = function (...args) {
    if (muted && !this.muted) { this.muted = true; mutedMedia.add(this); }
    return mediaPlay.apply(this, args);
  };
}
// ---- volume: a projector's sound slider (that screen only) ------------------
// Every AudioContext's `destination` is really a gain node in front of the
// speakers, so all of a page's sound (yours, Tone's, Howler's) passes through
// it; audio/video elements get their volume scaled. Pieces don't see the
// difference: an element's volume still reads back what the piece set.
let volume = 1;
const volumeGains = new WeakMap();   // context → its master gain
const realDest = (() => {
  const P = typeof AudioContext === 'function' ? AudioContext.prototype : null;
  let d = P;
  while (d && !Object.getOwnPropertyDescriptor(d, 'destination')) d = Object.getPrototypeOf(d);
  const get = d && Object.getOwnPropertyDescriptor(d, 'destination').get;
  if (!P || !get) return null;
  Object.defineProperty(P, 'destination', {
    configurable: true,
    get() {
      const dest = get.call(this);
      let g = volumeGains.get(this);
      if (!g) {
        try {
          g = this.createGain();
          g.gain.value = volume;
          g.connect(dest);
          // libraries read these off the destination
          for (const k of ['maxChannelCount']) Object.defineProperty(g, k, { get: () => dest[k] });
          volumeGains.set(this, g);
          trackContext(this);
        } catch { return dest; }
      }
      return g;
    },
  });
  return get;
})();
const mediaVolume = typeof HTMLMediaElement === 'function' ? Object.getOwnPropertyDescriptor(HTMLMediaElement.prototype, 'volume') : null;
const wantedVolume = new WeakMap();   // element → the volume the piece asked for
if (mediaVolume) {
  Object.defineProperty(HTMLMediaElement.prototype, 'volume', {
    configurable: true,
    get() { return wantedVolume.get(this) ?? mediaVolume.get.call(this); },
    set(v) {
      wantedVolume.set(this, v);
      mediaVolume.set.call(this, Math.max(0, Math.min(1, v * volume)));
    },
  });
}
function applyMediaVolume(m) {
  if (!mediaVolume) return;
  const want = wantedVolume.get(m) ?? mediaVolume.get.call(m);
  wantedVolume.set(m, want);
  mediaVolume.set.call(m, Math.max(0, Math.min(1, want * volume)));
}
function setVolume(v) {
  v = Math.max(0, Math.min(1, Number(v)));
  if (!Number.isFinite(v) || v === volume) return;
  volume = v;
  for (const ac of audioContexts) {
    const g = volumeGains.get(ac);
    if (g && ac.state !== 'closed') g.gain.setTargetAtTime(v, ac.currentTime, 0.03);
  }
  for (const m of document.querySelectorAll('audio, video')) applyMediaVolume(m);
}
if (typeof HTMLMediaElement === 'function') {
  const mediaPlay2 = HTMLMediaElement.prototype.play;
  HTMLMediaElement.prototype.play = function (...args) {
    if (volume !== 1) applyMediaVolume(this);
    return mediaPlay2.apply(this, args);
  };
}

function setMuted(on) {
  if (on === muted) return;
  muted = on;
  for (const ac of audioContexts) {
    if (ac.state === 'closed') audioContexts.delete(ac);
    else if (on) ac.suspend();
    else origResume.call(ac);
  }
  if (on) {
    for (const m of document.querySelectorAll('audio, video')) {
      if (!m.muted) { m.muted = true; mutedMedia.add(m); }
    }
  } else {
    for (const m of mutedMedia) m.muted = false;
    mutedMedia.clear();
  }
}

// Every screen projecting this play gets the same seed, so their random choices
// match: Math.random is seeded per play, and vn.random() is a separate stream
// for game decisions that animation code can't disturb.
function mulberry32(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6D2B79F5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
const playSeed = params.has('seed') ? Number(params.get('seed')) : Math.floor(Math.random() * 2 ** 31);
if (params.has('seed')) Math.random = mulberry32(playSeed ^ 0x9e3779b9);
const decisions = mulberry32(playSeed);

const handlers = { start: [], join: [], leave: [], input: [], end: [], message: [], react: [], hear: [], beat: [] };
// What the projector hears (its 🎧 listen: the laptop's sound or a mic), ~30 times a second.
const SILENT = Object.freeze({ on: false, source: null, level: 0, bass: 0, mid: 0, treble: 0, beat: false, bpm: 0, spectrum: Object.freeze([]) });
let hearing = SILENT;
const players = new Map();
const pads = new Map();
let phase = 'loading';
let started = false;
let info = { seconds: 0, progress: 0, total: 0, rate: 1, at: 0, serverOffset: 0, title: document.title };
let readySent = false;

const emptyPad = () => ({ type: 'pad', x: 0, y: 0, a: false, b: false, buttons: [] });
const presses = new Map();   // player id → Set of newly pressed 'up'|'down'|'left'|'right'|'a'|'b'|'0'..'5'
let overlays = { info: null, votes: null, pace: null, result: null, toasts: null, qr: null };
const overlayHandlers = [];

function notePresses(id, prev, next) {
  const set = presses.get(id) ?? new Set();
  const edge = (was, now, name) => { if (now && !was) set.add(name); };
  // Directions from the stick's dominant axis (past half-tilt), so running diagonally
  // right isn't also an 'up' press; a d-pad diagonal (both axes full) counts as both.
  const dirs = ({ x, y }) => {
    const ax = Math.abs(x), ay = Math.abs(y), out = new Set();
    if (Math.max(ax, ay) < 0.5) return out;
    if (ay >= ax * 0.9 || ay > 0.9) out.add(y < 0 ? 'up' : 'down');
    if (ax >= ay * 0.9 || ax > 0.9) out.add(x < 0 ? 'left' : 'right');
    return out;
  };
  const was = dirs(prev), now = dirs(next);
  for (const d of ['up', 'down', 'left', 'right']) edge(was.has(d), now.has(d), d);
  edge(prev.a, next.a, 'a');
  edge(prev.b, next.b, 'b');
  next.buttons.forEach((v, i) => edge(prev.buttons[i], v, String(i)));
  presses.set(id, set);
}

// vn.muse: replies from the server's muse, by request id
const museWaiting = new Map();
let museSeq = 0;

function post(msg) {
  if (inEngine) window.parent.postMessage({ vn: 1, playId, ...msg }, '*');
}

function fire(kind, ...args) {
  for (const fn of handlers[kind]) {
    try { fn(...args); } catch (e) { reportError(e, false); }
  }
}

function reportError(e, fatal) {
  const message = e?.stack ? String(e.stack).split('\n').slice(0, 3).join(' | ') : String(e?.message ?? e);
  post({ t: 'error', message, fatal });
  console.error('[vibenight]', e);
}

window.addEventListener('error', ev => reportError(ev.error ?? ev.message, false));
window.addEventListener('unhandledrejection', ev => reportError(ev.reason, false));

// ---- messages from the host page ------------------------------------------
window.addEventListener('message', ev => {
  if (!inEngine || ev.source !== window.parent) return;
  const m = ev.data;
  if (!m || m.vn !== 1) return;
  switch (m.t) {
    case 'init':
      info = { ...info, ...m.info };
      setMuted(!!m.muted);
      if (m.volume != null) setVolume(m.volume);
      for (const p of m.players ?? []) addPlayer(p);
      if (m.phase === 'playing') begin();
      else phase = m.phase;
      break;
    case 'phase':
      info = { ...info, ...m.info };
      if (m.phase === 'playing') begin();
      else if (m.phase === 'outro' && phase !== 'outro') { phase = 'outro'; fire('end'); }
      else phase = m.phase;
      break;
    case 'clock': info = { ...info, ...m.info }; break;
    case 'mute': setMuted(!!m.on); break;
    case 'volume': setVolume(m.v); break;
    case 'overlays':
      overlays = m.rects;
      for (const fn of overlayHandlers) { try { fn(overlays); } catch (e) { reportError(e, false); } }
      break;
    case 'join': addPlayer(m.player); break;
    case 'leave': removePlayer(m.player.id); break;
    case 'in': {
      const p = players.get(m.p);
      if (!p) return;
      handleInput(p, m.d, m.at);
      break;
    }
    case 'react': fire('react', m.e, m.name, players.get(m.p) ?? null); break;
    case 'hear': {
      const was = hearing.on;
      hearing = m.h ? { ...SILENT, ...m.h, on: true } : SILENT;
      if (hearing.on || was) fire('hear', hearing);
      if (hearing.beat) fire('beat', hearing);
      break;
    }
    case 'muse': { const r = museWaiting.get(m.id); if (r) { museWaiting.delete(m.id); r(m.code ? { code: m.code } : { error: m.error ?? 'no answer' }); } break; }
  }
});

function begin() {
  if (started) return;
  started = true;
  phase = 'playing';
  fire('start', { players: [...players.values()], seconds: info.seconds });
}

function addPlayer(p) {
  if (players.has(p.id)) return;
  players.set(p.id, p);
  everyone.set(p.id, p);
  pads.set(p.id, emptyPad());
  fire('join', p);
}

function removePlayer(id) {
  const p = players.get(id);
  if (!p) return;
  players.delete(id);
  pads.delete(id);
  fire('leave', p);
}

function handleInput(p, d, at = Date.now() + info.serverOffset) {
  if (!d || typeof d !== 'object') return;
  let input;
  if (d.type === 'pad') {
    input = {
      type: 'pad',
      x: clamp(+d.x || 0, -1, 1), y: clamp(+d.y || 0, -1, 1),
      a: !!d.a, b: !!d.b,
      buttons: Array.isArray(d.buttons) ? d.buttons.map(Boolean) : [],
    };
    notePresses(p.id, pads.get(p.id) ?? emptyPad(), input);
    pads.set(p.id, input);
  } else if (d.type === 'touch') {
    const aspect = +d.aspect > 0 ? clamp(+d.aspect, 0.1, 10) : null;
    const rawX = clamp(+d.x || 0, -2, 3), rawY = clamp(+d.y || 0, -2, 3);
    input = { type: 'touch', phase: d.phase, x: clamp(rawX, 0, 1), y: clamp(rawY, 0, 1), rawX, rawY, aspect, t: +d.t || Date.now() };
  } else {
    input = { type: 'custom', data: d.data };
  }
  input.at = at;   // when the server received it (server clock; same clock as info.at)
  fire('input', p, input);
}

const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));

const MAX_BYTES = 200 * 1024;
function checkSize(d, what) {
  const n = JSON.stringify(d ?? null).length;
  if (n > MAX_BYTES) throw new Error(`${what}: ${Math.round(n / 1024)} KB is over the ${MAX_BYTES / 1024} KB limit`);
  return d;
}

// ---- standalone mode: fake a host -----------------------------------------
if (!inEngine) {
  const me = { id: 'keyboard', name: 'Keyboard', color: '#4dabff', index: 0 };
  const keys = new Set();
  const sync = () => {
    const x = (keys.has('ArrowRight') || keys.has('KeyD') ? 1 : 0) - (keys.has('ArrowLeft') || keys.has('KeyA') ? 1 : 0);
    const y = (keys.has('ArrowDown') || keys.has('KeyS') ? 1 : 0) - (keys.has('ArrowUp') || keys.has('KeyW') ? 1 : 0);
    const a = keys.has('KeyZ') || keys.has('Space') || keys.has('KeyJ');
    const b = keys.has('KeyX') || keys.has('ShiftLeft') || keys.has('KeyK');
    const buttons = ['Digit1', 'Digit2', 'Digit3', 'Digit4', 'Digit5', 'Digit6'].map(k => keys.has(k));
    if (a) buttons[0] = true;
    if (b) buttons[1] = true;
    handleInput(me, { type: 'pad', x, y, a, b, buttons });
  };
  // Alt+1…8: the first eight emoji reactions; Alt+9, 0 and -: 😍 👍 👎
  const REACT_KEYS = { Digit1: '🔥', Digit2: '😂', Digit3: '🤯', Digit4: '❤️', Digit5: '👏', Digit6: '😱', Digit7: '🎉', Digit8: '💀', Digit9: '😍', Digit0: '👍', Minus: '👎' };
  window.addEventListener('keydown', e => {
    if (e.altKey && REACT_KEYS[e.code]) { e.preventDefault(); fire('react', REACT_KEYS[e.code], 'Keyboard'); return; }
    if (e.code === 'Enter' && phase === 'lobby') { begin(); return; }
    if (e.key === '+' || e.code === 'NumpadAdd') { addFake(); return; }   // a late joiner, to test vn.onJoin mid-game
    if (!keys.has(e.code)) { keys.add(e.code); sync(); }
  });
  window.addEventListener('keyup', e => { keys.delete(e.code); sync(); });
  let down = false;
  const touch = (phase, e) => handleInput(me, { type: 'touch', phase, x: e.clientX / innerWidth, y: e.clientY / innerHeight, aspect: innerWidth / innerHeight });
  window.addEventListener('pointerdown', e => { down = true; touch('start', e); });
  window.addEventListener('pointermove', e => { if (down) touch('move', e); });
  window.addEventListener('pointerup', e => { down = false; touch('end', e); });
  const wake = () => { if (audioCtx?.state === 'suspended') audioCtx.resume(); };
  window.addEventListener('pointerdown', wake, true);
  window.addEventListener('keydown', wake, true);
  const fake = i => ({ id: `fake-${i}`, name: `Player ${i + 1}`, color: vn.palette[i % 12], colorName: `p${i + 1}`, index: i });
  const addFake = () => {
    const used = new Set([...players.values()].map(p => p.index));
    let i = 1;
    while (used.has(i)) i++;
    addPlayer(fake(i));
  };
  queueMicrotask(() => {
    const n = params.has('players') ? Number(params.get('players')) : 1;   // ?players=0 previews the empty room
    if (n >= 1) addPlayer(me);
    for (let i = 1; i < n; i++) addPlayer(fake(i));
    // ?lobby=1: stay in the lobby (attract mode) until Enter, like the engine's join countdown
    if (params.has('lobby')) { phase = 'lobby'; console.log('[vibenight] lobby: press Enter to start'); }
    else begin();
  });
  console.log('[vibenight] standalone mode: keyboard = player 1 (arrows/WASD, Z/X), mouse = touchpad, Alt+1…9/0/- = reactions, + = a late joiner');
}

// ---- handshake + heartbeat (proves the page isn't frozen) -----------------
post({ t: 'hello' });
setInterval(() => post({ t: 'hb' }), 1000);

// ---- audio ----------------------------------------------------------------
let audioCtx = null;
let fps = 60;
let audioOut = null;
function audio() {
  audioCtx ??= new (window.AudioContext || window.webkitAudioContext)();
  if (audioCtx.state === 'suspended' && !muted) audioCtx.resume();
  return audioCtx;
}
// Master bus: master gain → limiter → speakers. Connect your sounds to vn.audioOut
// instead of ctx.destination so a room full of players can't blow the speakers.
function masterBus() {
  if (audioOut) return audioOut;
  const ac = audio();
  const limiter = ac.createDynamicsCompressor();
  limiter.threshold.value = -3;
  limiter.knee.value = 0;
  limiter.ratio.value = 20;
  limiter.attack.value = 0.003;
  limiter.release.value = 0.15;
  limiter.connect(ac.destination);
  audioOut = ac.createGain();
  audioOut.gain.value = 0.9;
  audioOut.connect(limiter);
  return audioOut;
}

// Standalone: show what the engine's result box would, with a restart hint.
function standaloneResult(result) {
  console.log('[vibenight] vn.end', result);
  if (phase === 'outro') return;
  phase = 'outro';
  fire('end');
  const r = result ?? {};
  const box = document.createElement('div');
  box.style.cssText = 'position:fixed;left:50%;top:50%;transform:translate(-50%,-50%);padding:24px 40px;border-radius:18px;background:rgba(8,8,16,.8);color:#fff;font:600 20px system-ui;text-align:center;z-index:99999';
  const esc = s => String(s ?? '').replace(/[&<>]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;' }[c]));
  box.innerHTML = `${r.winner ? `<div style="font-size:48px;font-weight:900">🏆 ${esc(r.winner)}</div>` : ''}${r.message ? `<div>${esc(r.message)}</div>` : ''}`
    + `${(r.scores ?? []).map(s => `<div><span style="color:${esc(s.color ?? '#fff')}">${esc(s.name)}</span> ${esc(s.score)}</div>`).join('')}`
    + '<div style="opacity:.6;font-size:14px;margin-top:12px">vn.end() · standalone: press R to restart</div>';
  document.body.appendChild(box);
  window.addEventListener('keydown', e => { if (e.code === 'KeyR') location.reload(); });
}

// ---- party points and highlights ---------------------------------------------
const everyone = new Map();       // id → player, for all who have been in this play (they may have left)
const HIGHLIGHTS_PER_PLAY = 6;    // the server keeps this many
let highlights = 0;

function known(id, what) {
  if (everyone.has(id)) return true;
  console.warn(`[vibenight] ${what}: no player with the id`, id, '(pass p.id)');
  return false;
}

// A highlight's picture: a canvas, image or video, scaled down to a JPEG.
const SNAPSHOT_PX = 800;
function snapshot(src) {
  const w = src.videoWidth || src.naturalWidth || src.width, h = src.videoHeight || src.naturalHeight || src.height;
  if (!w || !h) throw new Error('vn.highlight: image must be a canvas, image or video that has loaded');
  const k = Math.min(1, SNAPSHOT_PX / Math.max(w, h));
  const el = document.createElement('canvas');
  el.width = Math.round(w * k);
  el.height = Math.round(h * k);
  el.getContext('2d').drawImage(src, 0, 0, el.width, el.height);
  return el.toDataURL('image/jpeg', 0.82);
}

// Standalone: note in the corner what the engine would have kept.
function standaloneNote(text, image = null) {
  let box = document.getElementById('vn-notes');
  if (!box) {
    box = document.createElement('div');
    box.id = 'vn-notes';
    box.style.cssText = 'position:fixed;right:16px;top:16px;width:260px;display:grid;gap:8px;z-index:99999;pointer-events:none';
    document.body.appendChild(box);
  }
  const el = document.createElement('div');
  el.style.cssText = 'padding:10px 14px;border-radius:12px;background:rgba(8,8,16,.85);color:#fff;font:600 15px system-ui';
  el.textContent = text;
  if (image) {
    const img = new Image();
    img.src = image;
    img.style.cssText = 'display:block;width:100%;margin-top:8px;border-radius:6px';
    el.append(img);
  }
  box.append(el);
  setTimeout(() => el.remove(), 6000);
}

// ---- public API -----------------------------------------------------------
const vn = {
  /** True when running inside the engine (false when opened directly). */
  inEngine,

  /** Tell the engine you're loaded. Call once, after setup. */
  ready() {
    if (readySent) return;
    readySent = true;
    post({ t: 'ready' });
  },

  /**
   * "The game is busy, not idle": holds off the idle end (20 s without player input) for
   * another round of it. Call it during reveals, scoreboards or cutscenes when nobody is
   * expected to press anything.
   */
  busy() { post({ t: 'busy' }); },

  /**
   * Give a player party points: a total that carries over between games, shown on a podium
   * every few games. A play is worth up to 100 to a player: 100 = won it or got everything.
   * Usually vn.end() with ids on the scores is all you need; use this for a piece that
   * doesn't end itself (in vn.onEnd, say) or to give points along the way.
   */
  points(playerId, n) {
    if (!known(playerId, 'vn.points')) return;
    post({ t: 'points', p: playerId, n });
    if (!inEngine) standaloneNote(`🏆 ${everyone.get(playerId).name} +${Math.round(n)} party points`);
  },

  /**
   * Register a moment worth remembering: a later show between games may call back to it.
   *   vn.highlight('Ada took out three riders in one turn', { players: [p.id], emoji: '💥', image: c.canvas })
   * text: one line that makes sense an hour later, with names (≤ 140 characters).
   * players: ids of who it's about · emoji: shown when there's no picture · image: a canvas,
   * image or video, copied now (a WebGL canvas only right after you render, in the same frame) ·
   * big: true for a once-a-night moment. Up to 6 per play: pick the good ones.
   */
  highlight(text, { players: who = [], emoji = '', image = null, big = false } = {}) {
    if (++highlights > HIGHLIGHTS_PER_PLAY) { console.warn(`[vibenight] vn.highlight: only ${HIGHLIGHTS_PER_PLAY} per play are kept`); return; }
    const ids = who.filter(id => known(id, 'vn.highlight'));
    const shot = image && snapshot(image);
    post({ t: 'highlight', h: { text: String(text), players: ids, emoji, image: shot, big } });
    if (!inEngine) standaloneNote(`📸 ${emoji} ${text}`, shot);
  },

  /**
   * Say where a fact comes from, as you give it, so anyone can look it up on their phone:
   *   vn.source('The Great Emu War ended in 1932.', 'https://en.wikipedia.org/wiki/Emu_War')
   * text: the fact, as it should read in the phones' list of the night's facts (≤ 300 characters). For a quiz,
   * give its parts as a list, and each gets a full stop if it needs one: [question, answer, detail].
   * url: an https page that says so, or a list of up to 3.
   */
  source(text, url) {
    text = [text].flat().filter(Boolean).map(s => (/[.!?…][”’"')]*$/.test(s) ? s : `${s}.`)).join(' ');
    const urls = [url].flat();
    if (!urls.length || !urls.every(u => /^https:\/\//.test(u))) throw new Error(`vn.source: needs an https link for "${text}"`);
    post({ t: 'source', s: { text, urls } });
    if (!inEngine) standaloneNote(`Source: ${urls.join(', ')}`);
  },

  /**
   * End the piece (for `ends: self`). result: { winner?, message?, scores?: [{ id, name, score, color, points? }] },
   * best first. Rows with a player's id earn party points: by place, or what `points` says (0–100).
   */
  end(result = null) {
    post({ t: 'end', result });
    if (!inEngine) standaloneResult(result);
  },

  /** 'loading' | 'intro' | 'lobby' | 'playing' | 'outro' */
  get phase() { return phase; },
  /** Players currently in the game. */
  get players() { return [...players.values()]; },
  /** Latest pad state for a player: { x, y, a, b, buttons }. */
  pad(id) { return pads.get(id) ?? emptyPad(); },
  /**
   * What a player newly pressed since you last asked: a Set of 'up', 'down', 'left', 'right',
   * 'a', 'b' and button indexes '0'…'5'. Reading clears it. Handy for grid games and menus.
   */
  presses(id) {
    const s = presses.get(id) ?? new Set();
    presses.set(id, new Set());
    return s;
  },
  /**
   * Where the engine is drawing over you right now, in CSS pixels ({ x, y, w, h } or null):
   * info (the intro box / title tag, lower-left), votes (bottom centre), pace (bottom right),
   * result (centre, after vn.end) and toasts (top right). Keep important things clear of them.
   */
  get overlays() { return overlays; },
  onOverlays(fn) { overlayHandlers.push(fn); },
  /**
   * Real seconds left before the engine moves on, at the current pace (Infinity standalone).
   * The clock runs faster in a quiet room and slower in a busy one, so this can change.
   */
  timeLeft() {
    if (!info.total) return Infinity;
    const elapsed = info.rate * ((Date.now() + info.serverOffset - info.at) / 1000);
    const left = info.total - info.progress - elapsed;
    return Math.max(0, info.rate > 0 ? left / info.rate : left);
  },
  /**
   * How far through its run the piece is, 0..1. Steadier than timeLeft() for an
   * on-screen countdown: it never runs backwards when the pace slows.
   */
  progress() {
    if (!info.total) return 0;
    const elapsed = info.rate * ((Date.now() + info.serverOffset - info.at) / 1000);
    return Math.min(1, Math.max(0, (info.progress + elapsed) / info.total));
  },
  /**
   * The server's clock in ms: the same on every projector (to within a few ms), and the
   * clock input.at uses. Time answers with it (input.at - questionShownAt) so screens agree.
   */
  serverNow() { return Date.now() + (info.serverOffset || 0); },
  /** Current clock speed: 1.75 in an idle room, 1 with one engaged phone, down to 0.5 when busy. */
  get pace() { return info.rate || 1; },

  /** Called when play begins (after the intro / lobby). Late registration still fires. */
  onStart(fn) { handlers.start.push(fn); if (started) queueMicrotask(() => fn({ players: vn.players, seconds: info.seconds })); },
  onJoin(fn) { handlers.join.push(fn); for (const p of players.values()) fn(p); },
  onLeave(fn) { handlers.leave.push(fn); },
  onInput(fn) { handlers.input.push(fn); },
  /** Called ~1 s before the piece is removed. Fade out, stop sounds. */
  onEnd(fn) { handlers.end.push(fn); },
  /**
   * Emoji reactions from the audience: fn(emoji, name, player), player is null unless the sender has joined.
   * emoji is one of 🔥 😂 🤯 ❤️ 👏 😱 🎉 💀 😍 👍 👎 (each is also the
   * phone's vote on the piece). More may come: give any emoji you don't know a default.
   */
  onReact(fn) { handlers.react.push(fn); },

  /**
   * What the projector hears, when its host has 🎧 listening on (the laptop's sound, e.g. Spotify, or a mic):
   * { on, source: 'system' | 'input' | null, level, bass, mid, treble (0..1, auto-levelled), beat (true on
   * the update that caught a beat), bpm (a tempo guess, 0 = none yet), spectrum (32 bars 0..1, 40 Hz → 12 kHz) }.
   * When nobody is listening it's all zeros with on: false, so always look good without it.
   */
  get hearing() { return hearing; },
  /** fn(hearing) about 30 times a second while the projector listens (once more with on: false when it stops). */
  onHear(fn) { handlers.hear.push(fn); },
  /** fn(hearing) on each beat the projector hears in the music. */
  onBeat(fn) { handlers.beat.push(fn); },

  /** Send a one-off message to a player's phone ('*' = every joined player). Built-in pads show d.text. Max 200 KB. */
  // Ask the party's muse (Claude) to write or rewrite a Strudel song: resolves { code } or { error }.
  // Only on servers started with --forge; elsewhere it resolves { error } at once or after 70 s.
  muse({ request, current = '', by = '' } = {}) {
    const id = ++museSeq;
    return new Promise(resolve => {
      museWaiting.set(id, resolve);
      if (!inEngine) { museWaiting.delete(id); return resolve({ error: 'not on the projector' }); }
      post({ t: 'muse', id, request, current, by, kind: 'strudel' });
      setTimeout(() => { if (museWaiting.delete(id)) resolve({ error: 'no answer' }); }, 70_000);
    });
  },
  toPhone(playerId, d) { post({ t: 'toPhone', p: playerId, d: checkSize(d, 'vn.toPhone') }); },
  /**
   * Set what a player's controller should show now ('*' = everyone's shared state).
   * Latest wins; the server keeps it and hands it to the controller whenever it
   * (re)loads, so a reloaded phone is never stale. Read it with vnc.onState. Max 200 KB.
   */
  phoneState(playerId, state) { post({ t: 'phoneState', p: playerId, d: checkSize(state, 'vn.phoneState') }); },
  /** Buzz a player's phone (Android); '*' = every player. */
  vibrate(playerId, ms = 50) { post({ t: 'vibrate', p: playerId, ms }); },

  /**
   * A full-window canvas that tracks resizes and device pixel ratio.
   * Draw in CSS pixels: use c.width / c.height (getters) for the size.
   * Pass { context: 'webgl2' } (or 'webgl') for a GL canvas; then you handle the scale.
   */
  canvas({ context = '2d', background = '#000', attrs = undefined, scale = 1 } = {}) {
    const el = document.createElement('canvas');
    Object.assign(el.style, { position: 'fixed', inset: '0', width: '100vw', height: '100vh', display: 'block', background });
    document.documentElement.style.background = background;
    document.body.style.margin = '0';
    document.body.style.overflow = 'hidden';
    document.body.appendChild(el);
    const ctx = el.getContext(context, attrs);
    const out = { canvas: el, ctx, width: 0, height: 0, dpr: 1 };
    const fit = () => {
      out.dpr = Math.min(2, window.devicePixelRatio || 1) * scale;   // scale < 1 renders at lower resolution
      out.width = innerWidth;
      out.height = innerHeight;
      el.width = Math.round(innerWidth * out.dpr);
      el.height = Math.round(innerHeight * out.dpr);
      if (context === '2d') ctx.setTransform(out.dpr, 0, 0, out.dpr, 0, 0);
    };
    fit();
    window.addEventListener('resize', fit);
    return out;
  },

  /** requestAnimationFrame loop. fn(dt, t): dt in seconds (capped at 0.1), t total seconds. */
  loop(fn) {
    let last = performance.now();
    let total = 0;
    let stopped = false;
    const step = now => {
      if (stopped) return;
      const raw = (now - last) / 1000;
      const dt = Math.min(0.1, raw);
      last = now;
      total += dt;
      if (raw > 0) fps += (1 / raw - fps) * 0.05;
      try { fn(dt, total); } catch (e) { reportError(e, true); stopped = true; return; }
      requestAnimationFrame(step);
    };
    requestAnimationFrame(step);
    return () => { stopped = true; };
  },

  /** Smoothed frames per second of vn.loop: drop effects or resolution when it's low (CI has no GPU). */
  get fps() { return fps; },

  /** Shared AudioContext (already resumed). */
  audio,
  /** The master bus (gain → limiter → speakers): connect your sounds here, not to ctx.destination. */
  get audioOut() { return masterBus(); },

  /** Play a quick synth blip: vn.tone(440, 0.1, { type: 'square', gain: 0.2, slide: 880 }). */
  tone(freq = 440, seconds = 0.12, { type = 'square', gain = 0.15, slide = null, when = 0 } = {}) {
    const ac = audio();
    const t = ac.currentTime + when;
    const osc = ac.createOscillator();
    const g = ac.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(freq, t);
    if (slide) osc.frequency.exponentialRampToValueAtTime(slide, t + seconds);
    g.gain.setValueAtTime(gain, t);
    g.gain.exponentialRampToValueAtTime(0.0001, t + seconds);
    osc.connect(g).connect(masterBus());
    osc.start(t);
    osc.stop(t + seconds + 0.02);
  },

  /**
   * Random number in [0, 1) for game decisions (question order, maps, who goes first).
   * Identical on every screen projecting this play, so they stay in step.
   */
  random() { return decisions(); },
  /** The play's shared seed (same on every screen). */
  seed: playSeed,

  /** Your own seeded stream: const r = vn.rng(42); r() → [0, 1). Without a seed, the play's seed. */
  rng(seed = playSeed) {
    let a = seed >>> 0;
    return () => {
      a = (a + 0x6D2B79F5) >>> 0;
      let t = a;
      t = Math.imul(t ^ (t >>> 15), t | 1);
      t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  },

  /** Player colours, in join order. */
  palette: ['#ff5d5d', '#4dabff', '#ffd23f', '#4ce08a', '#c77dff', '#ff9f43', '#00d2d3', '#ff6bcb', '#a3e635', '#f8fafc', '#fb7185', '#38bdf8'],
};

export default vn;
