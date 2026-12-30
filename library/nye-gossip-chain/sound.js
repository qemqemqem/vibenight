// Synthesized sounds: a fine gold chain, glasses, a pen on paper, and a small jazz trio while everyone works.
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
/** Fine metal or glass, tapped: a few high notes that don't quite agree. long: seconds it rings. */
const ting = (midi, at = 0, gain = 0.05, long = 0.35) => { note(midi, at, long, { type: 'sine', gain, attack: 0.002 }); note(midi + 17.6, at, long * 0.6, { type: 'sine', gain: gain * 0.5, attack: 0.002 }); note(midi + 29.2, at, long * 0.3, { type: 'sine', gain: gain * 0.25, attack: 0.002 }); };
/** Links running over each other. */
const run = (n, at, long, gain = 0.018) => { for (let i = 0; i < n; i++) ting(88 + (i * 5) % 9, at + long * i / n, gain, 0.09); };

export const join = () => { ting(79, 0, 0.05); ting(86, 0.09, 0.05, 0.6); };
export const linked = i => ting([72, 75, 79, 82, 84, 87, 91][i % 7], 0, 0.055, 0.7);
export const tick = last => note(last ? 87 : 80, 0, 0.05, { type: 'sine', gain: last ? 0.08 : 0.04, attack: 0.002 });
export const timeUp = () => { ting(79); ting(74, 0.14); ting(67, 0.28, 0.06, 0.9); };
export const pass = () => { run(16, 0, 1); [67, 72, 75, 79].forEach((m, i) => ting(m, 0.2 + i * 0.2, 0.03, 0.6)); };
/** A sentence is said: a soft mumble, one note a word. */
export const say = (words, from) => { for (let i = 0; i < Math.min(words, 14); i++) note(57 + [0, 3, 5, 2, 7, 3, 0][i % 7], from + i * 0.075, 0.07, { type: 'sine', gain: 0.055, slide: 2 }); };
export const scribble = (seconds, from) => { for (let t = 0, i = 0; t < seconds; t += 0.13, i++) paper(from + t, 0.11, { gain: 0.03, from: i % 2 ? 2600 : 3600, to: i % 2 ? 3700 : 2500, attack: 0.03 }); };
export const heart = () => { note(76, 0, 0.12, { type: 'sine', gain: 0.05, slide: 5 }); };
export const chainOpen = () => { [60, 67, 72, 79].forEach((m, i) => ting(m, i * 0.09, 0.045, 0.8)); };
/** The chain runs out to the next card for so many seconds, and shuts. */
export const closed = seconds => { run(9, 0, seconds); ting(84, seconds, 0.06, 0.5); };
export const question = () => { [67, 70, 66].forEach((m, i) => ting(m, i * 0.16, 0.06, 0.6)); };
export const intact = () => { [60, 64, 67, 72, 76, 79].forEach((m, i) => { note(m, i * 0.07, 0.9, { gain: 0.07 }); note(m + 12, i * 0.07, 0.5, { type: 'sine', gain: 0.04 }); }); clink(0.5); };
export const lost = () => { paper(0, 0.06, { gain: 0.12, from: 5200, to: 1800, attack: 0.002 }); ting(81, 0, 0.09, 0.3); run(12, 0.1, 0.5, 0.022); [86, 82, 77, 80].forEach((m, i) => ting(m, 0.62 + i * 0.13, 0.04 - i * 0.008, 0.2)); note(43, 0.1, 1.1, { type: 'sine', gain: 0.1, slide: -5, attack: 0.02 }); };
export const points = () => { [55, 60, 64, 67, 72].forEach((m, i) => { note(m, i * 0.08, 1.2, { gain: 0.07 }); note(m + 12, i * 0.08, 0.8, { type: 'sine', gain: 0.035 }); }); run(26, 0.2, 2.6, 0.012); };
const clink = at => { ting(91, at, 0.06, 1.3); ting(93.4, at + 0.03, 0.045, 1.1); };
/** Glasses, and the fizz. */
export const toast = () => { clink(0); clink(0.32); paper(0.1, 2.4, { gain: 0.02, from: 6500, to: 9000, attack: 0.5 }); [60, 64, 67, 71, 74].forEach((m, i) => note(m, 0.05 + i * 0.04, 1.8, { gain: 0.05 })); };

// The trio: a walking bass, brushes and a vibraphone, four bars in C minor. Scheduled a little ahead from tune(), called every frame.
const BASS = [36, 39, 43, 45, 46, 43, 39, 37, 38, 41, 44, 42, 43, 47, 41, 37], CHORDS = [[63, 67, 69, 74], [63, 67, 70, 74], [65, 68, 72, 74], [65, 68, 71, 75]];
const LEAD = { 0: 79, 3: 75, 4: 74, 7: 72, 10: 70, 11: 72, 18: 77, 19: 80, 21: 79, 24: 77, 27: 74, 28: 71 };      // by eighth notes
const BEAT = 0.54;
let step = -1, nextAt = 0;
export function tune(on) {
  if (!on || stopped) { step = -1; return; }
  const ac = out();
  if (step < 0 || nextAt < ac.currentTime - 0.5) { step = 0; nextAt = ac.currentTime + 0.1; }
  while (nextAt < ac.currentTime + 0.25) {
    const at = nextAt - ac.currentTime, i = step % 32, beat = i >> 1, off = i % 2;
    if (!off) { note(BASS[beat], at, 0.42, { gain: 0.06, attack: 0.008 }); note(BASS[beat] + 12, at, 0.12, { type: 'sine', gain: 0.03 }); }
    if (beat % 2 ? true : !off) paper(at, 0.09, { gain: beat % 2 && !off ? 0.016 : 0.009, from: 7000, to: 8200, attack: 0.012 });
    if (i % 8 === 3 || i % 16 === 14) for (const m of CHORDS[i >> 3]) { note(m, at, 0.8, { type: 'sine', gain: 0.013, attack: 0.004 }); }
    if (step % 128 >= 32 && step % 128 < 96 && LEAD[i]) { note(LEAD[i], at, 0.9, { type: 'sine', gain: 0.035, attack: 0.004 }); note(LEAD[i] + 24, at, 0.2, { type: 'sine', gain: 0.007, attack: 0.002 }); }
    nextAt += BEAT * (off ? 1 / 3 : 2 / 3);       // it swings
    step++;
  }
}

export function stop() {
  stopped = true;
  if (bus) bus.gain.setTargetAtTime(0, vn.audio().currentTime, 0.2);
}
