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

const handlers = { start: [], join: [], leave: [], input: [], end: [], message: [], react: [] };
const players = new Map();
const pads = new Map();
let phase = 'loading';
let started = false;
let info = { seconds: 0, progress: 0, total: 0, rate: 1, at: 0, serverOffset: 0, title: document.title };
let readySent = false;

const emptyPad = () => ({ type: 'pad', x: 0, y: 0, a: false, b: false, buttons: [] });
const presses = new Map();   // player id → Set of newly pressed 'up'|'down'|'left'|'right'|'a'|'b'|'0'..'5'
let overlays = { info: null, votes: null, pace: null, result: null, toasts: null };
const overlayHandlers = [];

function notePresses(id, prev, next) {
  const set = presses.get(id) ?? new Set();
  const edge = (was, now, name) => { if (now && !was) set.add(name); };
  edge(prev.y < -0.5, next.y < -0.5, 'up');
  edge(prev.y > 0.5, next.y > 0.5, 'down');
  edge(prev.x < -0.5, next.x < -0.5, 'left');
  edge(prev.x > 0.5, next.x > 0.5, 'right');
  edge(prev.a, next.a, 'a');
  edge(prev.b, next.b, 'b');
  next.buttons.forEach((v, i) => edge(prev.buttons[i], v, String(i)));
  presses.set(id, set);
}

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
    case 'overlays':
      overlays = m.rects;
      for (const fn of overlayHandlers) { try { fn(overlays); } catch (e) { reportError(e, false); } }
      break;
    case 'join': addPlayer(m.player); break;
    case 'leave': removePlayer(m.player.id); break;
    case 'in': {
      const p = players.get(m.p);
      if (!p) return;
      handleInput(p, m.d);
      break;
    }
    case 'react': fire('react', m.e, m.name); break;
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

function handleInput(p, d) {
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
    input = { type: 'touch', phase: d.phase, x: clamp(+d.x || 0, 0, 1), y: clamp(+d.y || 0, 0, 1), aspect };
  } else {
    input = { type: 'custom', data: d.data };
  }
  fire('input', p, input);
}

const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));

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
  const REACTS = ['🔥', '😂', '🤯', '❤️', '👏', '😱', '🎉', '💀'];
  window.addEventListener('keydown', e => {
    if (e.altKey && /^Digit[1-8]$/.test(e.code)) { e.preventDefault(); fire('react', REACTS[+e.code.slice(5) - 1], 'Keyboard'); return; }
    if (e.code === 'Enter' && phase === 'lobby') { begin(); return; }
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
  queueMicrotask(() => {
    addPlayer(me);
    // ?lobby=1: stay in the lobby (attract mode) until Enter, like the engine's join countdown
    if (params.has('lobby')) { phase = 'lobby'; console.log('[vibenight] lobby: press Enter to start'); }
    else begin();
  });
  console.log('[vibenight] standalone mode: keyboard = player 1 (arrows/WASD, Z/X), mouse = touchpad, Alt+1…8 = reactions');
}

// ---- handshake + heartbeat (proves the page isn't frozen) -----------------
post({ t: 'hello' });
setInterval(() => post({ t: 'hb' }), 1000);

// ---- audio ----------------------------------------------------------------
let audioCtx = null;
function audio() {
  audioCtx ??= new (window.AudioContext || window.webkitAudioContext)();
  if (audioCtx.state === 'suspended') audioCtx.resume();
  return audioCtx;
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

  /** End the piece (for `ends: self`). result: { winner?, message?, scores?: [{name, score, color}] } */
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
  /** Current clock speed: 1.75 in an idle room, 1 with one engaged phone, down to 0.5 when busy. */
  get pace() { return info.rate || 1; },

  /** Called when play begins (after the intro / lobby). Late registration still fires. */
  onStart(fn) { handlers.start.push(fn); if (started) queueMicrotask(() => fn({ players: vn.players, seconds: info.seconds })); },
  onJoin(fn) { handlers.join.push(fn); for (const p of players.values()) fn(p); },
  onLeave(fn) { handlers.leave.push(fn); },
  onInput(fn) { handlers.input.push(fn); },
  /** Called ~1 s before the piece is removed. Fade out, stop sounds. */
  onEnd(fn) { handlers.end.push(fn); },
  /** Emoji reactions from the audience: fn(emoji, name). */
  onReact(fn) { handlers.react.push(fn); },

  /** Send data to a player's phone ('*' = every player). Standard controllers show d.text. */
  toPhone(playerId, d) { post({ t: 'toPhone', p: playerId, d }); },
  /** Buzz a player's phone (Android). */
  vibrate(playerId, ms = 50) { post({ t: 'vibrate', p: playerId, ms }); },

  /**
   * A full-window canvas that tracks resizes and device pixel ratio.
   * Draw in CSS pixels: use c.width / c.height (getters) for the size.
   * Pass { context: 'webgl2' } (or 'webgl') for a GL canvas; then you handle the scale.
   */
  canvas({ context = '2d', background = '#000' } = {}) {
    const el = document.createElement('canvas');
    Object.assign(el.style, { position: 'fixed', inset: '0', width: '100vw', height: '100vh', display: 'block', background });
    document.documentElement.style.background = background;
    document.body.style.margin = '0';
    document.body.style.overflow = 'hidden';
    document.body.appendChild(el);
    const ctx = el.getContext(context);
    const out = { canvas: el, ctx, width: 0, height: 0, dpr: 1 };
    const fit = () => {
      out.dpr = Math.min(2, window.devicePixelRatio || 1);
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
      const dt = Math.min(0.1, (now - last) / 1000);
      last = now;
      total += dt;
      try { fn(dt, total); } catch (e) { reportError(e, true); stopped = true; return; }
      requestAnimationFrame(step);
    };
    requestAnimationFrame(step);
    return () => { stopped = true; };
  },

  /** Shared AudioContext (already resumed). */
  audio,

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
    osc.connect(g).connect(ac.destination);
    osc.start(t);
    osc.stop(t + seconds + 0.02);
  },

  /** Seeded random numbers: const r = vn.rng(42); r() → [0, 1). */
  rng(seed = Date.now()) {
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
