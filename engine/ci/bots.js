// Fake phones over WebSocket, for the smoke test, `npm run dev -- <slug> --bots N`
// and engine/tools/harness.js. Each bot joins whatever is playing and behaves
// in one of a few styles, so pieces see a realistic mix.
import WebSocket from 'ws';
import { REACTIONS } from '../server/hub.js';   // every emoji a phone can send, 😍 👍 👎 included
// wiggle: smooth stick / steady d-pad turns · hold: holds a direction and A ·
// mash: quick taps · idle: joins and does nothing · react: audience, only reactions
export const BEHAVIOURS = ['wiggle', 'mash', 'hold', 'wiggle', 'idle'];
const NAMES = ['Ada', 'Bo', 'Cy', 'Dee', 'Eli', 'Fay', 'Gus', 'Hal', 'Ivy', 'Jo', 'Kit', 'Lu', 'Max', 'Nell', 'Oz', 'Pip'];

/**
 * @param {number} port      main server port
 * @param {number} i         bot index (name, colour of behaviour)
 * @param {object} opts      { behaviour, name, getManifest: () => manifest|null }
 */
export function bot(port, i, { behaviour = BEHAVIOURS[i % BEHAVIOURS.length], name, getManifest = () => null, padForCustom = false } = {}) {
  const ws = new WebSocket(`ws://127.0.0.1:${port}/ws`);
  const id = `bot-${i}-${Math.random().toString(36).slice(2, 8)}`;
  let joinedPlay = 0;
  let t = 0;
  let stopped = false;
  ws.on('open', () => ws.send(JSON.stringify({ t: 'hello', role: 'phone', id, name: name ?? `${NAMES[i % NAMES.length]} 🤖` })));
  ws.on('error', () => {});
  ws.on('message', raw => {
    const s = JSON.parse(raw).state;
    if (!s?.play || !s.play.maxPlayers || behaviour === 'react') return;   // the audience never joins
    if (joinedPlay !== s.play.playId && ['intro', 'lobby', 'playing'].includes(s.phase)) {
      joinedPlay = s.play.playId;
      ws.send(JSON.stringify({ t: 'join' }));
    }
  });
  const send = m => ws.readyState === 1 && ws.send(JSON.stringify(m));
  const timer = setInterval(() => {
    if (stopped || ws.readyState !== 1) return;
    t++;
    const reactEvery = behaviour === 'react' ? 8 : 45;
    if ((t + i * 7) % reactEvery === 0) send({ t: 'react', e: REACTIONS[(t + i) % REACTIONS.length] });
    if (behaviour === 'idle' || behaviour === 'react') return;
    const m = getManifest();
    if (!m || m.controller === 'none') return;
    if (m.controller.endsWith('.html') && !padForCustom) return;
    // custom controllers: most are built from padkit, so pad-style input is a fair guess
    const d = input(m.controller.endsWith('.html') ? 'joystick' : m.controller, behaviour, t, i);
    if (d) send({ t: 'in', d });
  }, 66);
  return {
    id,
    behaviour,
    stop() { stopped = true; clearInterval(timer); ws.close(); },
  };
}

// What a person would plausibly send on each built-in controller. Returns null
// when nothing changes this tick (real pads only send on change).
const DIRS = [[1, 0], [0, 1], [-1, 0], [0, -1]];
function input(controller, behaviour, t, i) {
  const tap = (every, len = 2) => (t + i * 3) % every < len;       // short presses, not held
  if (controller === 'touchpad') {
    const a = t / 9 + i;
    const phase = t % 30 === 0 ? 'start' : t % 30 === 29 ? 'end' : 'move';
    return { type: 'touch', phase, x: 0.5 + 0.35 * Math.cos(a), y: 0.5 + 0.35 * Math.sin(a * 1.3), aspect: 0.5 };
  }
  if (behaviour === 'hold') return { type: 'pad', x: i % 2 ? 1 : -1, y: 0, a: true, b: false, buttons: [true] };
  if (controller === 'dpad') {
    // discrete directions, changing every ~0.5-1 s; occasional button taps
    const [x, y] = DIRS[Math.floor((t + i * 5) / (behaviour === 'mash' ? 7 : 14)) % 4];
    const a = tap(20), b = tap(31);
    return { type: 'pad', x, y, a, b, buttons: [a, b] };
  }
  if (controller === 'buttons') {
    const k = Math.floor(t / 6 + i) % 4;
    const on = tap(behaviour === 'mash' ? 6 : 15);
    return { type: 'pad', x: 0, y: 0, a: on && k === 0, b: on && k === 1, buttons: [0, 1, 2, 3].map(j => on && j === k) };
  }
  // joystick: smooth analog stick; button taps rather than holds
  const a = tap(behaviour === 'mash' ? 5 : 12, 3), b = tap(29);
  return { type: 'pad', x: Math.sin(t / 7 + i), y: Math.cos(t / 11 + i), a, b, buttons: [a, b] };
}
