// Synthesized sounds: paper, a tiptoeing pizzicato tune while everyone works, and little fanfares.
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
/** A plucked string: a bright start that dies away at once. */
const pluck = (midi, at = 0, gain = 0.09) => { note(midi, at, 0.22, { gain, attack: 0.003 }); note(midi + 12, at, 0.09, { type: 'square', gain: gain * 0.16, attack: 0.002 }); };

export const join = () => { pluck(67); pluck(74, 0.08); };
export const linked = i => { paper(0, 0.07, { gain: 0.05, from: 2500, to: 4000 }); pluck([60, 63, 67, 70, 72, 75, 79][i % 7], 0.02, 0.07); };
export const tick = last => note(last ? 87 : 80, 0, 0.05, { type: 'sine', gain: last ? 0.08 : 0.04, attack: 0.002 });
export const timeUp = () => { pluck(72); pluck(67, 0.12); pluck(60, 0.24, 0.12); };
export const pass = () => { paper(0, 0.42, { gain: 0.11, from: 700, to: 4600, attack: 0.16 }); [55, 60, 63, 67].forEach((m, i) => pluck(m, 0.08 + i * 0.07, 0.07)); };
/** A sentence is said: a soft mumble, one note a word. */
export const say = words => { for (let i = 0; i < Math.min(words, 14); i++) note(57 + [0, 3, 5, 2, 7, 3, 0][i % 7], 0.1 + i * 0.075, 0.07, { type: 'sine', gain: 0.07, slide: 2 }); };
export const scribble = seconds => { for (let t = 0, i = 0; t < seconds; t += 0.13, i++) paper(t, 0.11, { gain: 0.03, from: i % 2 ? 2600 : 3600, to: i % 2 ? 3700 : 2500, attack: 0.03 }); };
export const heart = () => { note(76, 0, 0.12, { type: 'sine', gain: 0.05, slide: 5 }); };
export const chainOpen = () => { paper(0, 0.3, { gain: 0.08, from: 900, to: 3600, attack: 0.1 }); [60, 67, 72].forEach((m, i) => pluck(m, i * 0.09)); };
export const question = () => { [67, 70, 66].forEach((m, i) => pluck(m, i * 0.16, 0.1)); };
export const intact = () => [60, 64, 67, 72, 76, 79].forEach((m, i) => { note(m, i * 0.07, 0.9, { gain: 0.07 }); note(m + 12, i * 0.07, 0.5, { type: 'sine', gain: 0.04 }); });
export const lost = () => [[63, 0], [62, 0.2], [61, 0.4], [60, 0.6]].forEach(([m, at], i) => note(m - 5, at, i === 3 ? 0.8 : 0.2, { type: 'sawtooth', gain: 0.035, slide: i === 3 ? -2 : 0, attack: 0.02 }));
export const points = () => { [55, 60, 64, 67, 72].forEach((m, i) => { note(m, i * 0.08, 1.2, { gain: 0.07 }); note(m + 12, i * 0.08, 0.8, { type: 'sine', gain: 0.035 }); }); };

// The tiptoe tune: sixteen beats in C minor, plucked. Scheduled a little ahead from tune(), called every frame.
const BASS = [36, 43, 39, 43, 41, 48, 44, 48, 43, 50, 47, 50, 36, 43, 47, 43];
const LEAD = [[0, 72], [1, 75], [2, 79], [6, 78], [8, 77], [9, 80], [10, 84], [14, 83], [16, 79], [17, 83], [18, 86], [21, 84], [22, 83], [24, 84], [28, 79], [30, 72]];
let step = -1, nextAt = 0;
export function tune(on) {
  if (!on || stopped) { step = -1; return; }
  const ac = out();
  if (step < 0 || nextAt < ac.currentTime - 0.5) { step = 0; nextAt = ac.currentTime + 0.1; }
  while (nextAt < ac.currentTime + 0.25) {
    const at = nextAt - ac.currentTime, i = step % 32;
    if (i % 2 === 0) pluck(BASS[i / 2], at, 0.07); else { pluck(BASS[(i - 1) / 2] + 24, at, 0.018); pluck(BASS[(i - 1) / 2] + 27, at, 0.014); }
    if (step % 128 >= 32 && step % 128 < 96) for (const [w, m] of LEAD) if (w === i) pluck(m, at, 0.032);
    if (i % 4 === 2) paper(at, 0.05, { gain: 0.012, from: 6500, to: 7500, attack: 0.004 });
    nextAt += 0.27;
    step++;
  }
}

export function stop() {
  stopped = true;
  if (bus) bus.gain.setTargetAtTime(0, vn.audio().currentTime, 0.2);
}
