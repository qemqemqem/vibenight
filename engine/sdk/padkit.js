// Widgets for phone controllers. The built-in pads (/sdk/pads/*.html) are made
// from these; your own controller.html can mix them with anything else.
//
//   import vnc from '/sdk/controller.js';
//   import { padState, joystick, buttons, statusLine, keyboard, playerColor } from '/sdk/padkit.js';
//   playerColor();                          // sets the CSS var --me to your player colour
//   statusLine(document.body);              // shows { text } messages from the piece
//   joystick(leftDiv);                      // updates padState.x / y
//   buttons(rightDiv, ['Jump', 'Fire']);    // updates padState.a / b / buttons[i]
//   keyboard();                             // arrows/WASD + Z/X on desktop
//
// Every widget writes into the shared padState and sends it with vnc.pad().
// Include /sdk/padkit.css for the default look.
import vnc from './controller.js';

/** sourceLink(url): a "Source: Wikipedia" line to put under a fact. Give a list if it has several. */
export { sourceLink } from './source-link.js';

export const padState = { x: 0, y: 0, a: false, b: false, buttons: [] };
const sendPad = () => vnc.pad(padState);

const el = (tag, cls = '', text = '') => {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  if (text) e.textContent = text;
  return e;
};

/** Set --me to the player's colour once known. */
export function playerColor() {
  vnc.onPlayer(player => document.documentElement.style.setProperty('--me', player.color));
}

/** A line of text the piece can update with vn.toPhone(id, { text }). */
export function statusLine(parent) {
  const line = el('div', 'pk-status');
  parent.append(line);
  vnc.onMessage(d => { if (d && typeof d.text === 'string') line.textContent = d.text.slice(0, 80); });
  return line;
}

/** Floating analog stick: touch anywhere in `parent`. Writes padState.x / y in -1..1. */
export function joystick(parent, { radius = 70 } = {}) {
  const zone = el('div', 'pk-stick');
  const base = el('div', 'pk-stick-base');
  const knob = el('div', 'pk-stick-knob');
  zone.append(base, knob);
  parent.append(zone);
  let id = null, cx = 0, cy = 0;
  const place = (bx, by, kx, ky) => {
    base.style.left = `${bx}px`; base.style.top = `${by}px`;
    knob.style.left = `${kx}px`; knob.style.top = `${ky}px`;
  };
  const rest = () => {
    const r = zone.getBoundingClientRect();
    cx = r.width / 2; cy = r.height / 2;
    place(cx, cy, cx, cy);
  };
  requestAnimationFrame(rest);
  window.addEventListener('resize', () => { if (id === null) rest(); });
  zone.addEventListener('pointerdown', e => {
    if (id !== null) return;
    id = e.pointerId;
    zone.setPointerCapture(id);
    const r = zone.getBoundingClientRect();
    cx = e.clientX - r.left; cy = e.clientY - r.top;
    place(cx, cy, cx, cy);
  });
  zone.addEventListener('pointermove', e => {
    if (e.pointerId !== id) return;
    const r = zone.getBoundingClientRect();
    let dx = e.clientX - r.left - cx, dy = e.clientY - r.top - cy;
    const len = Math.hypot(dx, dy);
    if (len > radius) { dx *= radius / len; dy *= radius / len; }
    place(cx, cy, cx + dx, cy + dy);
    padState.x = dx / radius; padState.y = dy / radius;
    sendPad();
  });
  const up = e => {
    if (e.pointerId !== id) return;
    id = null;
    padState.x = 0; padState.y = 0;
    sendPad();
    rest();
  };
  zone.addEventListener('pointerup', up);
  zone.addEventListener('pointercancel', up);
  return zone;
}

/** Big round buttons. Button 0 also sets padState.a, button 1 padState.b. */
export function buttons(parent, labels = ['A', 'B'], { layout = 'stack' } = {}) {
  const zone = el('div', layout === 'grid' ? 'pk-grid' : 'pk-buttons');
  labels.forEach((label, i) => {
    const b = el('button', `pk-btn pk-btn-${i}`, label);
    hold(b, v => {
      padState.buttons[i] = v;
      if (i === 0) padState.a = v;
      if (i === 1) padState.b = v;
    });
    zone.append(b);
  });
  parent.append(zone);
  return zone;
}

/** Four-way d-pad. Writes padState.x / y as -1, 0 or 1. */
export function dpad(parent) {
  const g = el('div', 'pk-dpad');
  const dirs = { '▲': [0, -1], '▼': [0, 1], '◀': [-1, 0], '▶': [1, 0] };
  for (const c of ['', '▲', '', '◀', '', '▶', '', '▼', '']) {
    if (!c) { g.append(el('div')); continue; }
    const b = el('button', 'pk-btn', c);
    const [dx, dy] = dirs[c];
    hold(b, v => {
      if (dx) padState.x = v ? dx : (padState.x === dx ? 0 : padState.x);
      if (dy) padState.y = v ? dy : (padState.y === dy ? 0 : padState.y);
    });
    g.append(b);
  }
  parent.append(g);
  return g;
}

/**
 * A surface that sends touch start / move / end with x, y in 0..1 and the surface's
 * aspect (width / height). Moves are sent at most ~30 times a second; a finger held
 * still repeats its last 'move' once a second. A cancelled touch sends 'end'.
 */
export function touchSurface(parent, { hint = 'Touch & drag here' } = {}) {
  const zone = el('div', 'pk-touch');
  zone.append(el('div', 'pk-touch-hint', hint));
  parent.append(zone);
  let last = 0;
  let hold = null;
  let lastEv = null;
  const send = (phase, e) => {
    lastEv = { clientX: e.clientX, clientY: e.clientY };
    clearInterval(hold);
    hold = phase === 'end' ? null : setInterval(() => send('move', lastEv), 1000);
    const r = zone.getBoundingClientRect();
    vnc.touch(phase, (e.clientX - r.left) / r.width, (e.clientY - r.top) / r.height, r.width / r.height);
    const dot = el('div', 'pk-dot');
    dot.style.left = `${e.clientX - r.left}px`; dot.style.top = `${e.clientY - r.top}px`;
    zone.append(dot);
    setTimeout(() => dot.remove(), 700);
  };
  zone.addEventListener('pointerdown', e => { zone.setPointerCapture(e.pointerId); send('start', e); });
  zone.addEventListener('pointermove', e => {
    if (!zone.hasPointerCapture(e.pointerId)) return;
    const t = performance.now();
    if (t - last < 33) return;
    last = t;
    send('move', e);
  });
  zone.addEventListener('pointerup', e => send('end', e));
  zone.addEventListener('pointercancel', e => send('end', e));
  return zone;
}

/** Desktop testing: arrows/WASD move; 1–6 = buttons 0–5; Z/Space also button 0, X/Shift also button 1. */
export function keyboard() {
  const keys = new Set();
  const sync = () => {
    padState.x = (keys.has('ArrowRight') || keys.has('KeyD') ? 1 : 0) - (keys.has('ArrowLeft') || keys.has('KeyA') ? 1 : 0);
    padState.y = (keys.has('ArrowDown') || keys.has('KeyS') ? 1 : 0) - (keys.has('ArrowUp') || keys.has('KeyW') ? 1 : 0);
    padState.a = keys.has('KeyZ') || keys.has('Space') || keys.has('KeyJ');
    padState.b = keys.has('KeyX') || keys.has('ShiftLeft') || keys.has('KeyK');
    // same mapping as a standalone piece: 1–6 = buttons 0–5 (Z/Space also 0, X/Shift also 1)
    padState.buttons = ['Digit1', 'Digit2', 'Digit3', 'Digit4', 'Digit5', 'Digit6'].map(k => keys.has(k));
    if (padState.a) padState.buttons[0] = true;
    if (padState.b) padState.buttons[1] = true;
    padState.a = padState.buttons[0];
    padState.b = padState.buttons[1];
    sendPad();
  };
  window.addEventListener('keydown', e => { if (!keys.has(e.code)) { keys.add(e.code); sync(); } });
  window.addEventListener('keyup', e => { keys.delete(e.code); sync(); });
}

/** Press-and-hold behaviour for a button element. */
export function hold(btn, set) {
  const on = e => { e.preventDefault(); btn.setPointerCapture?.(e.pointerId); btn.classList.add('down'); set(true); vnc.vibrate(12); sendPad(); };
  const off = () => { if (!btn.classList.contains('down')) return; btn.classList.remove('down'); set(false); sendPad(); };
  btn.addEventListener('pointerdown', on);
  btn.addEventListener('pointerup', off);
  btn.addEventListener('pointercancel', off);
  btn.addEventListener('contextmenu', e => e.preventDefault());
}

/** The built-in pads: mountPad('joystick' | 'dpad' | 'buttons' | 'touchpad'). */
export function mountPad(kind) {
  playerColor();
  statusLine(document.body);
  const body = el('div', 'pk-body');
  document.body.append(body);
  vnc.onReady(({ piece }) => {
    const labels = piece?.buttons ?? ['A', 'B'];       // [] = buttons: none in vibe.yaml
    if (!labels.length) body.classList.add('pk-solo');
    // up to 4 buttons beside a stick or d-pad (all 6 on the buttons pad)
    const side = labels.slice(0, 4);
    if (side.length > 2) body.classList.add('pk-many');
    if (kind === 'joystick') { joystick(body); if (side.length) buttons(body, side); }
    else if (kind === 'dpad') { dpad(body); if (side.length) buttons(body, side); }
    else if (kind === 'buttons') buttons(body, labels, { layout: 'grid' });
    else if (kind === 'touchpad') touchSurface(body);
    if (kind !== 'touchpad') keyboard();
  });
}
