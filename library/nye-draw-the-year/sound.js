// Synthesized sounds: paper, pins and a quiet lounge tune while everyone draws.
import vn from '/sdk/vibenight.js';

let bus = null, stopped = false, hiss = null;
function out() {
  const ac = vn.audio();
  if (!bus) {
    bus = ac.createGain();
    bus.connect(vn.audioOut);
    hiss = ac.createBuffer(1, ac.sampleRate, ac.sampleRate);
    const d = hiss.getChannelData(0);
    for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
  }
  return ac;
}
function shape(g, t, gain, attack, dur) {
  g.gain.setValueAtTime(0.0001, t);
  g.gain.exponentialRampToValueAtTime(gain, t + attack);
  g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
}
function note(midi, at, dur, { type = 'triangle', gain = 0.08, slide = 0, attack = 0.006 } = {}) {
  if (stopped) return;
  const ac = out(), t = ac.currentTime + at, f = 440 * 2 ** ((midi - 69) / 12), osc = ac.createOscillator(), g = ac.createGain();
  osc.type = type;
  osc.frequency.setValueAtTime(f, t);
  if (slide) osc.frequency.exponentialRampToValueAtTime(f * 2 ** (slide / 12), t + dur);
  shape(g, t, gain, attack, dur);
  osc.connect(g).connect(bus);
  osc.start(t);
  osc.stop(t + dur + 0.05);
}
function paper(at, dur, { gain = 0.1, from = 1500, to = 5000, attack = 0.01 } = {}) {
  if (stopped) return;
  const ac = out(), t = ac.currentTime + at, src = ac.createBufferSource(), f = ac.createBiquadFilter(), g = ac.createGain();
  src.buffer = hiss;
  src.loop = true;
  f.type = 'bandpass';
  f.Q.value = 0.8;
  f.frequency.setValueAtTime(from, t);
  f.frequency.exponentialRampToValueAtTime(to, t + dur);
  shape(g, t, gain, attack, dur);
  src.connect(f).connect(g).connect(bus);
  src.start(t, Math.random() * 0.5);
  src.stop(t + dur + 0.05);
}
const bell = (midi, at = 0, gain = 0.08, dur = 1.4) => [[0, 1], [12, 0.5], [19, 0.3], [24.3, 0.15]].forEach(([up, k]) => note(midi + up, at, dur * (1 - up / 60), { type: 'sine', gain: gain * k, attack: 0.003 }));

export const join = () => { note(72, 0, 0.1, { gain: 0.05, slide: 5 }); note(79, 0.07, 0.12, { type: 'sine', gain: 0.04 }); };
export const tear = () => paper(0, 0.16, { gain: 0.035, from: 1800, to: 5200 });
export const tick = last => { note(last ? 88 : 81, 0, 0.05, { type: 'sine', gain: last ? 0.08 : 0.04, attack: 0.002 }); tear(); };
export const flip = () => paper(0, 0.34, { gain: 0.1, from: 900, to: 4200, attack: 0.12 });
export const pin = () => { note(43, 0, 0.09, { type: 'sine', gain: 0.16, slide: -7 }); paper(0, 0.05, { gain: 0.04, from: 3000, to: 2000 }); };
export const handedIn = () => { note(76, 0, 0.09, { gain: 0.05 }); note(83, 0.08, 0.16, { gain: 0.05 }); };
export const show = i => { flip(); note([64, 67, 71, 74][i % 4], 0.05, 0.25, { gain: 0.045 }); };
export const title = () => [55, 62, 67, 71, 74].forEach((m, i) => bell(m, i * 0.09, 0.07));
export const pensDown = () => { note(67, 0, 0.18, { gain: 0.09 }); note(60, 0.16, 0.4, { gain: 0.09 }); };
export const star = i => bell(72 + [0, 2, 4, 7, 9, 12][i % 6] + (i > 11 ? 5 : 0), 0, 0.05, 0.6);
export const favorite = () => [60, 64, 67, 72, 76].forEach((m, i) => bell(m, i * 0.07, 0.08, 1.8));
export function roll(seconds) { for (let t = 0, i = 0; t < seconds; t += 0.055, i++) paper(t, 0.05, { gain: 0.012 + 0.05 * (t / seconds), from: 900 + (i % 2) * 300, to: 800 }); }

/** The first line of Auld Lang Syne (traditional), for the cover. */
export function auldLangSyne() {
  const beat = 0.36;
  let at = 0;
  for (const [m, len] of [[67, 1], [72, 1.5], [72, 0.5], [72, 1], [76, 1], [74, 1.5], [72, 0.5], [74, 1], [76, 1], [72, 1.5], [72, 0.5], [76, 1], [79, 1], [81, 3]]) {
    note(m, at * beat, len * beat + 0.1, { gain: 0.09, attack: 0.02 });
    bell(m + 12, at * beat, 0.025, 0.8);
    at += len;
  }
  for (const [b, chord] of [[1, [48, 60, 64]], [5, [43, 59, 62]], [9, [48, 60, 64]], [13, [53, 60, 65]]]) for (const m of chord) note(m, b * beat, 4 * beat, { gain: 0.045, attack: 0.05 });
}

// A bossa nova for drawing to: four bars, round and round. Scheduled a little ahead from tune(), called every frame.
const CHORDS = [[50, 57, 60, 65], [43, 59, 62, 65], [48, 59, 64, 67], [45, 61, 64, 67]];
const LEAD = [[0, 77], [3, 76], [6, 72], [8, 74], [16, 71], [19, 74], [22, 77], [32, 76], [35, 79], [38, 71], [40, 72], [48, 73], [51, 76], [54, 79], [58, 81]];
let step = -1, nextAt = 0;
export function tune(on) {
  if (!on || stopped) { step = -1; return; }
  const ac = out();
  if (step < 0 || nextAt < ac.currentTime - 0.5) { step = 0; nextAt = ac.currentTime + 0.1; }
  while (nextAt < ac.currentTime + 0.25) {
    const at = nextAt - ac.currentTime, i = step % 64, [root, ...top] = CHORDS[i >> 4], k = i % 16;
    if (k % 8 === 0) note(root - 12, at, 0.4, { gain: 0.09 });
    if (k % 8 === 6) note(root - 5, at, 0.18, { gain: 0.07 });
    if ([0, 3, 6, 10, 13].includes(k)) for (const m of top) note(m, at, 0.16, { gain: 0.018, attack: 0.01 });
    if (step % 128 > 63) for (const [w, m] of LEAD) if (w === i) note(m, at, 0.35, { type: 'sine', gain: 0.03, attack: 0.02 });
    paper(at, 0.04, { gain: k % 4 === 2 ? 0.012 : 0.006, from: 7000, to: 7500, attack: 0.004 });
    nextAt += 0.125;
    step++;
  }
}

export function stop() {
  stopped = true;
  if (bus) bus.gain.setTargetAtTime(0, vn.audio().currentTime, 0.2);
}
