// Liars' Ball: every sound is synthesized. A walking bass while people write, cards on the table, bells for the truth.
import vn from '/sdk/vibenight.js';

let bus = null, tune = null, timer = null, stopped = false;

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

// Air, for cards, brushes and fingers: a moment of noise through a filter.
let hiss = null;
function air(at, dur, from, to = from, { gain = 0.05, type = 'bandpass', q = 1.2, bus: into = null } = {}) {
  if (stopped) return;
  const ac = out(), t = (into ? 0 : ac.currentTime) + at;
  if (!hiss) { hiss = ac.createBuffer(1, ac.sampleRate, ac.sampleRate); const d = hiss.getChannelData(0), rnd = vn.rng(5); for (let i = 0; i < d.length; i++) d[i] = rnd() * 2 - 1; }
  const src = ac.createBufferSource(), f = ac.createBiquadFilter(), g = ac.createGain();
  src.buffer = hiss; src.loop = true;
  f.type = type; f.Q.value = q;
  f.frequency.setValueAtTime(from, t); f.frequency.exponentialRampToValueAtTime(to, t + dur);
  g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(gain, t + Math.min(0.012, dur / 4)); g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
  src.connect(f).connect(g).connect(into ?? bus);
  src.start(t, (at * 7.3) % 0.7); src.stop(t + dur + 0.02);
}

export const join = () => { bell(76, 0, 0.03, 0.7); };
/** Two chips touch. */
export const sent = () => { note(98, 0, 0.05, { type: 'sine', gain: 0.045, attack: 0.002 }); note(103, 0.045, 0.08, { type: 'sine', gain: 0.035, attack: 0.002 }); };
export const tick = last => note(last ? 84 : 77, 0, 0.05, { type: 'sine', gain: last ? 0.07 : 0.03, attack: 0.002 });
/** A photo lands: the camera's click, then the print on the table. */
export const snap = () => { note(96, 0, 0.03, { type: 'square', gain: 0.03, cut: 5000 }); note(91, 0.05, 0.03, { type: 'square', gain: 0.025, cut: 5000 }); note(40, 0.12, 0.14, { type: 'sine', gain: 0.14, slide: -8 }); };
/** Time's up: one low bell. */
export const strike = () => bell(52, 0, 0.13, 2);
/** Cards slide across the table. */
export const deal = n => { for (let i = 0; i < n; i++) { air(i * 0.09, 0.13, 5200, 1500, { gain: 0.09 }); note(50, i * 0.09 + 0.1, 0.05, { type: 'sine', gain: 0.06 }); } };
export const turn = () => { air(0, 0.16, 1400, 4200, { gain: 0.07 }); air(0.17, 0.05, 2600, 1800, { gain: 0.12 }); };
/** Who believed this one? */
export const hush = () => { note(45, 0, 0.7, { type: 'sine', gain: 0.07, slide: 1, attack: 0.25 }); note(52, 0, 0.7, { gain: 0.025, slide: 1, attack: 0.25 }); };
/** Someone was fooled: two muted notes going down, lower for a crowd. */
export const fooled = victims => { const m = victims > 2 ? 48 : 53; note(m + 3, 0.05, 0.22, { type: 'sawtooth', gain: 0.03, cut: 900, attack: 0.02 }); note(m, 0.25, 0.5, { type: 'sawtooth', gain: 0.03, cut: 700, attack: 0.02 }); note(m - 12, 0.25, 0.5, { type: 'sine', gain: 0.09 }); };
/** The lasers' power goes, and a heart beats. */
export const dark = () => { note(57, 0, 0.45, { type: 'sawtooth', gain: 0.035, slide: -24, cut: 1200 }); for (const t of [0.42, 0.6]) note(33, t, 0.16, { type: 'sine', gain: 0.2, slide: -4 }); };
export const roll = seconds => { for (let t = 0; t < seconds; t += 0.055) air(t, 0.05, 1900, 1700, { gain: 0.02 + 0.09 * (t / seconds), q: 0.7 }); };
export const truth = () => { note(36, 0, 0.4, { type: 'sine', gain: 0.22, slide: -8 }); [57, 64].forEach(m => note(m, 0, 2.2, { gain: 0.03, attack: 0.08 })); [69, 73, 76, 81, 85].forEach((m, i) => bell(m, i * 0.07, 0.08, 1.9)); };
export const board = () => [57, 64, 69, 73].forEach((m, i) => bell(m, i * 0.1, 0.06, 1.2));

// Music to plan a robbery to: a walking bass, fingers snapping on two and four, a brush on the cymbal and a vibraphone.
const WALK = [[[45, 48, 52, 51], [60, 64, 67]], [[50, 53, 57, 53], [60, 65, 69]], [[45, 52, 48, 47], [60, 64, 67]], [[40, 44, 47, 50], [62, 65, 68]],
  [[41, 45, 48, 52], [60, 64, 69]], [[50, 57, 53, 50], [57, 60, 65]], [[47, 50, 53, 47], [57, 62, 65]], [[52, 50, 47, 44], [56, 62, 65]]];
export function groove(on) {
  clearInterval(timer);
  timer = null;
  if (tune) { const g = tune; g.gain.setTargetAtTime(0, vn.audio().currentTime, 0.25); setTimeout(() => g.disconnect(), 1500); tune = null; }
  if (!on || stopped) return;
  const ac = out(), beat = 0.52, late = beat * 0.66;   // swung
  tune = ac.createGain();
  tune.gain.value = 0.8;
  tune.connect(bus);
  let bar = 0, next = ac.currentTime + 0.1;
  const more = () => {
    if (next < ac.currentTime) next = ac.currentTime + 0.05;   // the page was muted or asleep
    while (next < ac.currentTime + 1.2) {
      const [bass, chord] = WALK[bar % WALK.length], to = tune;
      bass.forEach((m, b) => { note(m, next + b * beat, 0.44, { gain: 0.13, cut: 900, to }); note(m - 12, next + b * beat, 0.3, { type: 'sine', gain: 0.06, to }); });
      for (const b of [1, 3]) { air(next + b * beat, 0.07, 2300, 1900, { gain: 0.11, q: 2.5, bus: to }); air(next + b * beat + 0.012, 0.05, 1500, 1300, { gain: 0.06, q: 2, bus: to }); }
      for (let b = 0; b < 4; b++) { air(next + b * beat, 0.09, 8200, 7600, { gain: 0.016, q: 0.6, bus: to }); if (b % 2) air(next + b * beat + late, 0.05, 8600, 8200, { gain: 0.012, q: 0.6, bus: to }); }
      const hit = next + [late, 2 * beat + late][bar % 2];
      for (const m of chord) note(m + 12, hit, 0.9, { type: 'sine', gain: 0.022, attack: 0.004, to });
      if (bar % 4 === 3) [76, 75, 71].forEach((m, i) => note(m, next + 2 * beat + i * beat * 0.5, 0.7, { type: 'sine', gain: 0.03, attack: 0.004, to }));
      bar++;
      next += 4 * beat;
    }
  };
  more();
  timer = setInterval(more, 400);
}

/** The jewel catches the light: brass, bells, and a last walk down the bass. */
export function winner() {
  const beat = 0.3;
  [[0, [57, 61, 64, 69]], [1.5, [59, 62, 66, 71]], [3, [57, 61, 66, 69, 73]]].forEach(([b, chord], i) => { for (const m of chord) note(m, b * beat, i === 2 ? 2.4 : 0.32, { type: 'sawtooth', gain: 0.022, cut: 2200, attack: 0.02 }); });
  [33, 40, 42, 45].forEach((m, i) => note(m, [0, 1.5, 2.25, 3][i] * beat, i === 3 ? 1.6 : 0.3, { gain: 0.16, cut: 1000 }));
  [81, 85, 88, 93, 97].forEach((m, i) => bell(m, 3 * beat + i * 0.08, 0.05, 2.2));
}

export function stop() {
  groove(false);
  stopped = true;
  if (bus) bus.gain.setTargetAtTime(0, vn.audio().currentTime, 0.15);
}
