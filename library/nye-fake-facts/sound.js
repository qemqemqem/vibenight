// Liars' Ball: every sound is synthesized. A quiet waltz while people write, whispers and gasps for the fakes, bells for the truth.
import vn from '/sdk/vibenight.js';

let bus = null, waltzBus = null, timer = null, stopped = false;

function out() {
  const ac = vn.audio();
  if (!bus) { bus = ac.createGain(); bus.connect(vn.audioOut); }
  return ac;
}

function note(midi, at, dur, { type = 'triangle', gain = 0.08, slide = 0, attack = 0.006, cut = 0, to = null } = {}) {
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
const bell = (midi, at = 0, gain = 0.1, dur = 1.6) => [[0, 1], [12, 0.5], [19.02, 0.35], [24.3, 0.2], [30.9, 0.1]]
  .forEach(([up, k]) => note(midi + up, at, dur * (1 - up / 60), { type: 'sine', gain: gain * k, attack: 0.003 }));

export const join = () => { note(69, 0, 0.1, { gain: 0.05, slide: 3 }); note(81, 0.07, 0.14, { type: 'sine', gain: 0.03 }); };
export const sent = () => { note(64, 0, 0.08, { gain: 0.05 }); note(71, 0.06, 0.1, { gain: 0.045 }); };
export const tick = last => note(last ? 84 : 77, 0, 0.05, { type: 'sine', gain: last ? 0.07 : 0.03, attack: 0.002 });
/** A photo lands: the camera's click, then the print on the table. */
export const snap = () => { note(96, 0, 0.03, { type: 'square', gain: 0.03, cut: 5000 }); note(91, 0.05, 0.03, { type: 'square', gain: 0.025, cut: 5000 }); note(40, 0.12, 0.14, { type: 'sine', gain: 0.14, slide: -8 }); };
/** The clock strikes: time's up. */
export const strike = () => [0, 0.42, 0.84].forEach(t => bell(52, t, 0.1, 1.5));
export const lines = n => { for (let i = 0; i < n; i++) note(62 + [0, 2, 3, 5, 7, 8, 11, 12][i % 8], i * 0.09, 0.12, { gain: 0.05 }); };
/** A slip steps forward: who fell for it? */
export const hush = () => note(45, 0, 0.55, { type: 'sawtooth', gain: 0.035, slide: 5, cut: 700, attack: 0.2 });
/** A mask falls: a slide-whistle drop, lower for each person fooled. */
export const fall = victims => { note(79, 0, 0.32, { gain: 0.07, slide: -14 }); note(43, 0.28, 0.3, { type: 'square', gain: 0.05, cut: 600, slide: -5 }); if (victims > 2) note(39, 0.45, 0.4, { type: 'square', gain: 0.05, cut: 500, slide: -4 }); };
export const roll = seconds => { for (let t = 0, i = 0; t < seconds; t += 0.055, i++) note(45 + (i % 2), t, 0.06, { type: 'sawtooth', gain: 0.012 + 0.03 * (t / seconds), cut: 900 }); };
export const truth = () => { note(36, 0, 0.4, { type: 'sine', gain: 0.22, slide: -8 }); [69, 73, 76, 81, 85].forEach((m, i) => bell(m, i * 0.07, 0.08, 1.9)); };
export const board = () => [57, 64, 69, 73].forEach((m, i) => bell(m, i * 0.1, 0.06, 1.2));

// A minor waltz, a bar at a time: bass, two chord plucks and a tune on top.
const BARS = [[45, [57, 60, 64], [76, 0, 72]], [45, [57, 60, 64], [69, 72, 76]], [40, [56, 59, 64], [74, 0, 71]], [40, [56, 59, 62], [68, 71, 74]],
  [41, [57, 60, 65], [72, 0, 69]], [38, [57, 62, 65], [74, 77, 74]], [40, [56, 59, 64], [71, 74, 68]], [45, [57, 60, 64], [69, 0, 0]]];
export function waltz(on) {
  clearInterval(timer);
  timer = null;
  if (waltzBus) { const g = waltzBus; g.gain.setTargetAtTime(0, vn.audio().currentTime, 0.25); setTimeout(() => g.disconnect(), 1500); waltzBus = null; }
  if (!on || stopped) return;
  const ac = out(), beat = 0.36;
  waltzBus = ac.createGain();
  waltzBus.gain.value = 0.75;
  waltzBus.connect(bus);
  let bar = 0, next = ac.currentTime + 0.1;
  const more = () => {
    if (next < ac.currentTime) next = ac.currentTime + 0.05;   // the page was muted or asleep
    while (next < ac.currentTime + 1.2) {
      const [bass, chord, tune] = BARS[bar++ % BARS.length], to = waltzBus;
      note(bass, next, 0.5, { gain: 0.07, to });
      for (const b of [1, 2]) for (const m of chord) note(m, next + b * beat, 0.16, { gain: 0.018, to });
      tune.forEach((m, b) => { if (m) note(m, next + b * beat, 0.42, { type: 'sine', gain: 0.035, to }); });
      next += 3 * beat;
    }
  };
  more();
  timer = setInterval(more, 400);
}

/** The winner's turn on the floor: four bars, in the major. */
export function winner() {
  const beat = 0.24, tune = [[69, 1], [73, 1], [76, 1], [81, 2], [76, 1], [78, 1], [81, 1], [83, 1], [81, 4]];
  let at = 0;
  for (const [m, len] of tune) { note(m, at * beat, len * beat + 0.1, { type: 'sawtooth', gain: 0.045, cut: 2400, attack: 0.02 }); bell(m + 12, at * beat, 0.03, 0.8); at += len; }
  [[0, 45, [57, 61, 64]], [3, 45, [57, 61, 64]], [6, 50, [57, 62, 66]], [9, 45, [57, 61, 64, 69]]].forEach(([b, bass, c]) => { note(bass, b * beat, 0.6, { gain: 0.08 }); for (const m of c) note(m, (b + 1) * beat, 0.4, { gain: 0.03 }); });
}

export function stop() {
  waltz(false);
  stopped = true;
  if (bus) bus.gain.setTargetAtTime(0, vn.audio().currentTime, 0.15);
}
