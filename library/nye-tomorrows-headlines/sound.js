// Tomorrow's Headlines: every sound is synthesized. A brisk newsreel vamp and typewriters while people write, thumps and flashbulbs when the papers go up.
import vn from '/sdk/vibenight.js';

let bus = null, vampBus = null, timer = null, stopped = false, hiss = null;

function out() {
  const ac = vn.audio();
  if (!bus) { bus = ac.createGain(); bus.connect(vn.audioOut); }
  return ac;
}
/** at: seconds from now, or with `to` (a scheduled tune) the audio clock's own time. */
function note(midi, at, dur, { type = 'triangle', gain = 0.08, slide = 0, attack = 0.005, cut = 0, to = null } = {}) {
  if (stopped) return;
  const ac = out(), t = (to ? 0 : ac.currentTime) + at, f = 440 * 2 ** ((midi - 69) / 12);
  const osc = ac.createOscillator(), g = ac.createGain();
  osc.type = type;
  osc.frequency.setValueAtTime(f, t);
  if (slide) osc.frequency.exponentialRampToValueAtTime(f * 2 ** (slide / 12), t + dur);
  g.gain.setValueAtTime(0.0001, t);
  g.gain.exponentialRampToValueAtTime(gain, t + attack);
  g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
  let node = osc.connect(g);
  if (cut) { const lp = ac.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = cut; node = node.connect(lp); }
  node.connect(to ?? bus);
  osc.start(t);
  osc.stop(t + dur + 0.05);
}
function noise(at, dur, { gain = 0.1, freq = 1200, q = 0.8, type = 'bandpass', to = null, sweep = 0 } = {}) {
  if (stopped) return;
  const ac = out(), t = (to ? 0 : ac.currentTime) + at;
  if (!hiss) { hiss = ac.createBuffer(1, ac.sampleRate, ac.sampleRate); const d = hiss.getChannelData(0); for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1; }
  const src = ac.createBufferSource(), f = ac.createBiquadFilter(), g = ac.createGain();
  src.buffer = hiss;
  src.loop = true;
  f.type = type; f.frequency.setValueAtTime(freq, t); f.Q.value = q;
  if (sweep) f.frequency.exponentialRampToValueAtTime(freq * sweep, t + dur);
  g.gain.setValueAtTime(gain, t);
  g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
  src.connect(f).connect(g).connect(to ?? bus);
  src.start(t, Math.random() * 0.5);
  src.stop(t + dur + 0.02);
}
const ding = (midi, at = 0, gain = 0.09, dur = 1.2) => [[0, 1], [12, 0.4], [27.9, 0.22]].forEach(([up, k]) => note(midi + up, at, dur * (1 - up / 60), { type: 'sine', gain: gain * k, attack: 0.002 }));
const key = (at, to = null, gain = 0.05) => { noise(at, 0.03, { gain, freq: 2600 + Math.random() * 1400, q: 1.4, to }); noise(at + 0.004, 0.05, { gain: gain * 0.6, freq: 420, q: 1, to }); };

export const join = () => { key(0); note(74, 0.02, 0.1, { gain: 0.04 }); };
/** A line reaches the desk: two keys and the carriage bell. */
export const filed = () => { key(0); key(0.07); ding(88, 0.12, 0.05, 0.7); };
export const tick = last => { key(0, null, last ? 0.12 : 0.07); note(last ? 81 : 76, 0, 0.06, { type: 'sine', gain: last ? 0.07 : 0.03, attack: 0.002 }); };
export const deadline = () => { ding(84, 0, 0.12, 1.4); ding(84, 0.16, 0.12, 1.6); noise(0.34, 0.5, { gain: 0.07, freq: 900, sweep: 3, q: 2 }); };
/** A flashbulb: the pop, and the whine as it charges again. */
export const bulb = (power = 1) => { noise(0, 0.05, { gain: 0.1 * Math.min(1.5, power), freq: 3400, q: 0.5 }); noise(0.01, 0.16, { gain: 0.05 * Math.min(1.5, power), freq: 700, q: 0.6 }); note(100, 0.12, 0.7, { type: 'sine', gain: 0.006, slide: 14, attack: 0.2 }); };
/** A paper goes up. */
export const slam = k => { noise(0, 0.16, { gain: 0.3, freq: 300, type: 'lowpass' }); note(41, 0, 0.22, { type: 'sine', gain: 0.24, slide: -9 }); note(62 + [0, 4, 7, 12][k % 4], 0.03, 0.3, { type: 'sawtooth', gain: 0.035, cut: 1900 }); };
export const open = () => [62, 66, 69, 74].forEach((m, i) => note(m, i * 0.08, 0.16, { type: 'sawtooth', gain: 0.04, cut: 2200 }));
export const voted = () => note(79, 0, 0.07, { type: 'sine', gain: 0.04 });
/** A vote lands: the more there are, the higher the note. */
export const sold = height => { noise(0, 0.05, { gain: 0.1, freq: 700, q: 0.6 }); note(60 + Math.min(26, height * 2), 0, 0.12, { type: 'square', gain: 0.035, cut: 2600 }); };
export const best = () => { ding(86, 0, 0.1); ding(91, 0.09, 0.1, 1.5); [62, 66, 69].forEach(m => note(m, 0, 0.5, { type: 'sawtooth', gain: 0.035, cut: 1800 })); };
export const soldOut = () => {
  noise(0, 0.22, { gain: 0.4, freq: 260, type: 'lowpass' }); note(38, 0, 0.35, { type: 'sine', gain: 0.28, slide: -8 });
  [[74, 0.12], [74, 0.24], [74, 0.3], [78, 0.36], [81, 0.5], [86, 0.68]].forEach(([m, t]) => { note(m, t, 0.24, { type: 'sawtooth', gain: 0.06, cut: 3000 }); note(m - 12, t, 0.24, { type: 'sawtooth', gain: 0.04, cut: 2000 }); });
  for (let i = 0; i < 7; i++) ding(86 + [0, 5, 7, 12][i % 4], 0.7 + i * 0.07, 0.05, 0.8);
};
export const flop = () => { note(55, 0, 0.35, { type: 'triangle', gain: 0.07, slide: -14 }); noise(0.3, 0.12, { gain: 0.14, freq: 260, type: 'lowpass' }); };
export const toss = () => { noise(0, 0.07, { gain: 0.09, freq: 520, q: 0.7 }); note(50 + Math.random() * 6, 0, 0.09, { type: 'sine', gain: 0.07, slide: -6 }); };
/** The paper spins up to the camera, then lands. */
export const spin = s => { for (let t = 0; t < s; t += 0.13) noise(t, 0.11, { gain: 0.03 + 0.1 * (t / s), freq: 500 + 900 * (t / s), q: 1.2 }); };
export const board = () => { for (let i = 0; i < 10; i++) key(i * 0.055); ding(84, 0.6, 0.08); };

// The vamp: a quick two-step with a walking bass, brushed snare and typewriters over it.
const BARS = [[38, 45, [62, 66, 69]], [38, 45, [62, 66, 69]], [43, 38, [62, 67, 71]], [45, 40, [61, 64, 67]]];
const TUNE = [[74, 0, 78, 81, 0, 78, 0, 0], [81, 0, 78, 74, 0, 0, 0, 0], [79, 0, 83, 86, 0, 83, 0, 0], [85, 0, 81, 79, 76, 0, 73, 0]];
export function vamp(on) {
  clearInterval(timer);
  timer = null;
  if (vampBus) { const g = vampBus; g.gain.setTargetAtTime(0, vn.audio().currentTime, 0.15); setTimeout(() => g.disconnect(), 1200); vampBus = null; }
  if (!on || stopped) return;
  const ac = out(), e = 0.17;            // an eighth note
  vampBus = ac.createGain();
  vampBus.gain.value = 0.7;
  vampBus.connect(bus);
  let bar = 0, next = ac.currentTime + 0.1;
  const more = () => {
    if (next < ac.currentTime) next = ac.currentTime + 0.05;   // the page was muted or asleep
    while (next < ac.currentTime + 1.2) {
      const [a, b, chord] = BARS[bar % 4], to = vampBus;
      note(a, next, 0.26, { gain: 0.1, to });
      note(b, next + 4 * e, 0.26, { gain: 0.09, to });
      for (const s of [2, 6]) { noise(next + s * e, 0.07, { gain: 0.035, freq: 3800, q: 0.5, to }); for (const m of chord) note(m, next + s * e, 0.09, { type: 'square', gain: 0.011, cut: 1800, to }); }
      if (bar % 8 > 3) TUNE[bar % 4].forEach((m, i) => { if (m) note(m, next + i * e, 0.13, { type: 'square', gain: 0.018, cut: 2400, to }); });
      for (let i = 0; i < 8; i++) if (Math.random() < 0.45) key(next + (i + (Math.random() < 0.3 ? 0.5 : 0)) * e, to, 0.03);
      bar++;
      next += 8 * e;
    }
  };
  more();
  timer = setInterval(more, 400);
}

/** The front page of the year: a newsreel fanfare. */
export function fanfare() {
  const t = 0.13, tune = [[69, 1], [69, 1], [69, 1], [74, 3], [69, 1], [74, 1], [78, 1], [81, 3], [78, 1], [83, 2], [81, 1], [86, 6]];
  let at = 0;
  for (const [m, len] of tune) {
    for (const [d, g] of [[0, 0.06], [-5, 0.03], [-12, 0.04]]) note(m + d, at * t, len * t + 0.08, { type: 'sawtooth', gain: g, cut: 2600, attack: 0.012 });
    at += len;
  }
  [[0, 38], [3, 38], [6, 43], [9, 38], [12, 45], [15, 45], [18, 38]].forEach(([b, m]) => { note(m, b * t, 0.32, { type: 'sine', gain: 0.16 }); noise(b * t, 0.08, { gain: 0.06, freq: 3200, q: 0.5 }); });
  noise(16 * t, 1.4, { gain: 0.09, freq: 6500, q: 0.4 });
}

export function stop() {
  vamp(false);
  stopped = true;
  if (bus) bus.gain.setTargetAtTime(0, vn.audio().currentTime, 0.25);
}
