// Phone controller SDK. A controller page fills the phone screen below the
// engine's thin top bar. Use a built-in one (vibe.yaml `controller: joystick`)
// or write your own page and point `controller:` at it.
//
//   import vnc from '/sdk/controller.js';
//   vnc.send({ dir: 'left' });             // → piece: onInput(p, { type: 'custom', data })
//   vnc.pad({ x, y, a, b, buttons });      // → piece: onInput(p, { type: 'pad', ... }) and vn.pad(id)
//   vnc.touch('move', x, y, aspect);       // → piece: onInput(p, { type: 'touch', phase, x, y, aspect })  (x, y in 0..1)
//   vnc.onMessage(d => ...);               // ← piece called vn.toPhone(p.id, d)
//   vnc.onReady(({ player, piece }) => …)  // piece = { title, buttons, slug }; player may still be null here…
//   vnc.onPlayer(player => …)             // …so use this for { id, name, color, colorName, index }
//   vnc.vibrate(30);
//
// Widgets for building controllers (joystick, buttons, d-pad, touch surface): /sdk/padkit.js

const inPhone = window.parent !== window;
const handlers = { ready: [], message: [], phase: [], player: [], state: [] };
let phoneState = undefined;
let player = null;
let piece = null;
let phase = null;
let isReady = false;

window.addEventListener('message', ev => {
  if (ev.source !== window.parent) return;
  const m = ev.data;
  if (!m || m.vnc !== 1) return;
  if (m.t === 'init') {
    player = m.player;
    piece = m.piece;
    phase = m.phase;
    if (!isReady) {
      isReady = true;
      for (const fn of handlers.ready) fn({ player, piece });
    }
    if (player) for (const fn of handlers.player) fn(player);
  } else if (m.t === 'player') {
    player = m.player;
    for (const fn of handlers.player) fn(player);
  } else if (m.t === 'phase') {
    phase = m.phase;
    for (const fn of handlers.phase) fn(phase);
  } else if (m.t === 'msg') {
    for (const fn of handlers.message) fn(m.d);
  } else if (m.t === 'state') {
    phoneState = m.d;
    for (const fn of handlers.state) fn(phoneState);
  }
});

function post(msg) {
  if (inPhone) window.parent.postMessage({ vnc: 1, ...msg }, '*');
}

// Touching or typing on the controller counts as playing, even if the page only
// sends on "submit" (drawing, typing): it keeps the pace honest and the game alive.
let lastAlive = 0;
const touched = () => {
  const t = performance.now();
  if (t - lastAlive < 1000) return;
  lastAlive = t;
  post({ t: 'alive', touch: true });
};
for (const ev of ['pointerdown', 'pointermove', 'keydown']) window.addEventListener(ev, touched, { passive: true, capture: true });

export const MAX_SEND_BYTES = 200 * 1024;

let lastPadSend = 0;
let padTimer = null;
let pendingPad = null;
let lastPadSent = null;
let keepalive = null;   // resends held input every second, so the engine knows you're still playing

const vnc = {
  inPhone,
  get player() { return player; },
  get piece() { return piece; },
  get phase() { return phase; },

  /** Send anything JSON-able (up to 200 KB) to the piece. */
  send(data) {
    const size = JSON.stringify(data ?? null).length;
    if (size > MAX_SEND_BYTES) {
      const msg = `vnc.send: ${Math.round(size / 1024)} KB is over the ${MAX_SEND_BYTES / 1024} KB limit; send less (e.g. simplified points, not a dataURL)`;
      console.error(msg);
      post({ t: 'toast', text: '⚠️ Too big to send to the screen' });
      throw new Error(msg);
    }
    post({ t: 'input', d: { type: 'custom', data } });
    if (!inPhone) console.log('[controller] send', data);
  },

  /** Send pad state; throttled to ~30 messages/second, last state always wins. */
  pad({ x = 0, y = 0, a = false, b = false, buttons = [] } = {}) {
    pendingPad = { type: 'pad', x: +(+x).toFixed(3), y: +(+y).toFixed(3), a: !!a, b: !!b, buttons: buttons.map(Boolean) };
    const flush = () => {
      padTimer = null;
      lastPadSend = performance.now();
      lastPadSent = pendingPad;
      post({ t: 'input', d: pendingPad });
      if (!inPhone) console.log('[controller] pad', pendingPad);
      const held = pendingPad.x || pendingPad.y || pendingPad.a || pendingPad.b || pendingPad.buttons.some(Boolean);
      clearInterval(keepalive);
      keepalive = held ? setInterval(() => post({ t: 'input', d: pendingPad }), 1000) : null;
    };
    const since = performance.now() - lastPadSend;
    const btns = p => `${p.a}${p.b}${p.buttons.join()}`;
    const buttonChanged = !lastPadSent || btns(pendingPad) !== btns(lastPadSent);
    if (buttonChanged || since > 33) { clearTimeout(padTimer); flush(); }
    else padTimer ??= setTimeout(flush, 33 - since);
  },

  /**
   * Send a touch event; x and y are 0..1 across your touch area.
   * aspect = area width / height, so the piece can undo the stretch (a portrait pad is about 0.5).
   */
  touch(phase, x, y, aspect = null) {
    // x/y may run past 0..1 when a finger slides off the pad; the piece gets both clamped and raw values
    post({ t: 'input', d: { type: 'touch', phase, x: +(+x).toFixed(4), y: +(+y).toFixed(4), aspect: aspect && +(+aspect).toFixed(3), t: Math.round(performance.timeOrigin + performance.now()) } });
  },

  /**
   * Tell the engine this player is still playing without sending the piece anything.
   * Self-ending games end after 20 s with no player input; call this if your
   * controller can sit legitimately idle that long. (vnc.pad repeats held input itself.)
   */
  alive() { post({ t: 'alive', touch: false }); },

  onReady(fn) { handlers.ready.push(fn); if (isReady) fn({ player, piece }); },
  /** The player's info ({ id, name, color, colorName, index }); fires when it arrives or changes. onReady's player can be null if the join wasn't confirmed yet. */
  onPlayer(fn) { handlers.player.push(fn); if (player) fn(player); },
  onMessage(fn) { handlers.message.push(fn); },
  /** The state the piece set with vn.phoneState for this player (or '*'); fires on load and on every change. */
  onState(fn) { handlers.state.push(fn); if (phoneState !== undefined) fn(phoneState); },
  get state() { return phoneState; },
  onPhase(fn) { handlers.phase.push(fn); },
  vibrate(ms = 30) { post({ t: 'vibrate', ms }); },
};

post({ t: 'hello' });

// Opened directly (not on the phone page): pretend, so the page can be built in a browser.
if (!inPhone) {
  queueMicrotask(() => {
    player = { id: 'preview', name: 'Preview', color: '#4dabff', index: 0 };
    piece = { title: document.title, buttons: [], slug: '' };
    isReady = true;
    for (const fn of handlers.ready) fn({ player, piece });
  });
}

export default vnc;
