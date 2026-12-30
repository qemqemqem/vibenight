import { test } from 'node:test';
import assert from 'node:assert/strict';

// The SDK's heartbeat is a setInterval: unref it so the test process can exit.
const realSetInterval = globalThis.setInterval;
globalThis.setInterval = (f, ms) => { const t = realSetInterval(f, ms); t.unref?.(); return t; };

// Load the SDK's press logic in a tiny fake browser (a fresh module each time;
// not keyed on Math.random, which the SDK itself seeds).
let loads = 0;
async function loadSdk(win = {}) {
  const listeners = {};
  globalThis.window = { parent: null, location: { search: '' }, addEventListener: (t, f) => { (listeners[t] ??= []).push(f); }, postMessage() {}, ...win };
  window.parent = { postMessage() {} };   // "in the engine"
  globalThis.location = { search: '?play=1&seed=7' };
  globalThis.document = { title: 't' };
  globalThis.innerWidth = 100; globalThis.innerHeight = 100;
  const mod = await import(`../sdk/vibenight.js?load=${++loads}`);
  const send = data => listeners.message.forEach(f => f({ source: window.parent, data: { vn: 1, ...data } }));
  return { vn: mod.default, send };
}

test('vn.presses: a diagonal run is not an up press; a real up flick is', async () => {
  const { vn, send } = await loadSdk();
  send({ t: 'init', phase: 'playing', players: [{ id: 'p', name: 'A', color: '#fff', index: 0 }], info: {} });
  const pad = (x, y, a = false) => send({ t: 'in', p: 'p', d: { type: 'pad', x, y, a, b: false, buttons: [a] } });
  pad(0.9, -0.55);                       // running right, stick a bit up
  assert.deepEqual([...vn.presses('p')].sort(), ['right']);
  pad(0.1, -0.95);                       // flick up
  assert.deepEqual([...vn.presses('p')], ['up']);
  pad(1, -1, true);                      // d-pad diagonal + button
  assert.deepEqual([...vn.presses('p')].sort(), ['0', 'a', 'right']);
  assert.equal(vn.presses('p').size, 0, 'reading clears it');
});

test('vn.random is the same sequence for the same play seed', async () => {
  const a = (await loadSdk()).vn, b = (await loadSdk()).vn;
  assert.deepEqual([a.random(), a.random(), a.random()], [b.random(), b.random(), b.random()]);
});

test('mute: a piece calling resume() while muted stays silent; unmute resumes', async () => {
  class FakeAC {
    state = 'running';
    addEventListener() {}
    suspend() { this.state = 'suspended'; return Promise.resolve(); }
    resume() { this.state = 'running'; return Promise.resolve(); }
  }
  globalThis.AudioContext = FakeAC;
  try {
    const { send } = await loadSdk({ AudioContext: FakeAC });
    document.querySelectorAll = () => [];
    const ac = new window.AudioContext();
    send({ t: 'init', phase: 'playing', players: [], info: {}, muted: true });
    assert.equal(ac.state, 'suspended');
    await ac.resume();                     // e.g. Strudel's "start on first click" loop
    assert.equal(ac.state, 'suspended', 'resume() is a no-op while muted');
    send({ t: 'mute', on: false });
    assert.equal(ac.state, 'running');
  } finally { delete globalThis.AudioContext; }
});

test('vn.hearing: off by default, follows the projector, fires onBeat on beats', async () => {
  const { vn, send } = await loadSdk();
  assert.equal(vn.hearing.on, false);
  assert.equal(vn.hearing.level, 0);
  const heard = [], beats = [];
  vn.onHear(h => heard.push(h));
  vn.onBeat(h => beats.push(h));
  send({ t: 'hear', h: { source: 'system', level: 0.5, bass: 0.8, mid: 0.3, treble: 0.1, beat: false, bpm: 0, spectrum: [0.2] } });
  send({ t: 'hear', h: { source: 'system', level: 0.7, bass: 1, mid: 0.3, treble: 0.1, beat: true, bpm: 120, spectrum: [0.4] } });
  assert.equal(vn.hearing.on, true);
  assert.equal(vn.hearing.bpm, 120);
  assert.equal(heard.length, 2);
  assert.equal(beats.length, 1);
  send({ t: 'hear', h: null });
  assert.equal(vn.hearing.on, false);
  assert.equal(heard.length, 3, 'one last update says it stopped');
  send({ t: 'hear', h: null });
  assert.equal(heard.length, 3, 'silence while off');
});

test('vn.points and vn.highlight tell the engine, with ids it knows, and at most six highlights a play', async () => {
  const { vn, send } = await loadSdk();
  const posted = [];
  window.parent.postMessage = m => posted.push(m);
  send({ t: 'init', phase: 'playing', players: [{ id: 'p', name: 'Ada', color: '#fff', index: 0 }], info: {} });
  const warned = [];
  const warn = console.warn;
  console.warn = (...a) => warned.push(a.join(' '));
  send({ t: 'leave', player: { id: 'p' } });
  vn.points('p', 40);          // they left, and still earned it
  vn.points('nobody', 40);
  vn.highlight('Ada won it on the last turn', { players: ['p', 'nobody'], emoji: '💥', big: true });
  for (let i = 0; i < 6; i++) vn.highlight(`more ${i}`);
  console.warn = warn;
  assert.deepEqual(posted.filter(m => m.t === 'points').map(m => [m.p, m.n]), [['p', 40]]);
  const hs = posted.filter(m => m.t === 'highlight').map(m => m.h);
  assert.equal(hs.length, 6);
  assert.deepEqual(hs[0], { text: 'Ada won it on the last turn', players: ['p'], emoji: '💥', image: null, big: true });
  assert.equal(warned.length, 3, 'two unknown ids and one highlight too many');
});

test('vn.source gives the engine a fact with its links, and refuses one without', async () => {
  const { vn, send } = await loadSdk();
  const posted = [];
  window.parent.postMessage = m => posted.push(m);
  send({ t: 'init', phase: 'playing', players: [], info: {} });
  vn.source('Bananas are berries.', 'https://a.example/b');
  vn.source(['Who won?', 'Ada', '', 'She said “yes!”'], ['https://a.example/1', 'https://a.example/2']);
  assert.deepEqual(posted.filter(m => m.t === 'source').map(m => m.s), [
    { text: 'Bananas are berries.', urls: ['https://a.example/b'] },
    { text: 'Who won? Ada. She said “yes!”', urls: ['https://a.example/1', 'https://a.example/2'] },
  ]);
  assert.throws(() => vn.source('Trust me.'), /needs an https link/);
  assert.throws(() => vn.source('Trust me.', 'http://a.example'), /needs an https link/);
});
