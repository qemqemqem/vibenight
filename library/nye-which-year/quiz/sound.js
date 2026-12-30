// The quizzes' synthesized sounds: bells for the ball, small clicks for the room, Auld Lang Syne for the winner.
import vn from '/sdk/vibenight.js';

let bus = null;
let stopped = false;

function out() {
  const ac = vn.audio();
  if (!bus) { bus = ac.createGain(); bus.connect(vn.audioOut); }
  return ac;
}

function note(midi, at, dur, { type = 'triangle', gain = 0.08, slide = 0, attack = 0.006, cut = 0 } = {}) {
  if (stopped) return;
  const ac = out(), t = ac.currentTime + at, f = 440 * 2 ** ((midi - 69) / 12);
  const osc = ac.createOscillator(), g = ac.createGain();
  osc.type = type;
  osc.frequency.setValueAtTime(f, t);
  if (slide) osc.frequency.exponentialRampToValueAtTime(f * 2 ** (slide / 12), t + dur);
  g.gain.setValueAtTime(0.0001, t);
  g.gain.exponentialRampToValueAtTime(gain, t + attack);
  g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
  let node = osc.connect(g);
  if (cut) { const f = ac.createBiquadFilter(); f.type = 'lowpass'; f.frequency.value = cut; node = node.connect(f); }
  node.connect(bus);
  osc.start(t);
  osc.stop(t + dur + 0.05);
}
// a bell is a few sine partials that aren't quite in tune with each other
const bell = (midi, at = 0, gain = 0.1, dur = 1.6) => [[0, 1], [12, 0.5], [19.02, 0.35], [24.3, 0.2], [30.9, 0.1]]
  .forEach(([up, k]) => note(midi + up, at, dur * (1 - up / 60), { type: 'sine', gain: gain * k, attack: 0.003 }));

export const join = () => { note(72, 0, 0.1, { gain: 0.05, slide: 5 }); note(84, 0.07, 0.12, { type: 'sine', gain: 0.03 }); };
export const locked = () => note(76, 0, 0.09, { gain: 0.05, slide: 7 });
export const tick = last => note(last ? 88 : 81, 0, 0.05, { type: 'sine', gain: last ? 0.07 : 0.025, attack: 0.002 });
export const ask = () => { note(67, 0, 0.16, { gain: 0.05 }); note(74, 0.09, 0.22, { gain: 0.05 }); };
export const round = () => [60, 67, 72, 76].forEach((m, i) => bell(m, i * 0.13, 0.07, 1.1));
export const hop = i => note(60 + i * 2, 0, 0.07, { gain: 0.05 });
/** A snare roll while the ball looks for the answer. */
export function roll(seconds) {
  for (let t = 0, i = 0; t < seconds; t += 0.055, i++) note(45 + (i % 2), t, 0.06, { type: 'sawtooth', gain: 0.012 + 0.03 * (t / seconds), cut: 900 });
}
export const land = good => {
  note(36, 0, 0.35, { type: 'sine', gain: 0.22, slide: -10 });
  (good ? [72, 76, 79, 84] : [67, 70]).forEach((m, i) => bell(m, i * 0.05, 0.09, 1.8));
};
/** A photo lands: the camera's click, then the print on the table. */
export const snap = () => { note(96, 0, 0.03, { type: 'square', gain: 0.03, cut: 5000 }); note(91, 0.05, 0.03, { type: 'square', gain: 0.025, cut: 5000 }); note(40, 0.12, 0.14, { type: 'sine', gain: 0.14, slide: -8 }); };
export const count = () => { bell(60, 0, 0.12, 0.9); note(48, 0, 0.2, { type: 'sine', gain: 0.12 }); };

/** The first line and a half of Auld Lang Syne (traditional). */
export function auldLangSyne() {
  const beat = 0.36;
  const tune = [[67, 1], [72, 1.5], [72, 0.5], [72, 1], [76, 1], [74, 1.5], [72, 0.5], [74, 1], [76, 1], [72, 1.5], [72, 0.5], [76, 1], [79, 1], [81, 3]];
  const chords = [[1, [48, 60, 64]], [5, [43, 59, 62]], [9, [48, 60, 64]], [13, [53, 60, 65]]];
  let at = 0;
  for (const [m, len] of tune) {
    note(m, at * beat, len * beat + 0.08, { type: 'sawtooth', gain: 0.045, cut: 2200, attack: 0.02 });
    bell(m + 12, at * beat, 0.03, 0.8);
    at += len;
  }
  for (const [b, notes] of chords) for (const m of notes) note(m, b * beat, 4 * beat, { gain: 0.035, attack: 0.05 });
}

export function stop() {
  stopped = true;
  if (bus) bus.gain.setTargetAtTime(0, vn.audio().currentTime, 0.15);
}
