// Small synthesized sounds for Trivia Sprint. Everything goes through one
// master gain so the piece can fade out cleanly when the engine moves on.
import vn from '/sdk/vibenight.js';

let master = null;
let noise = null;
let muted = false;

function ctx() {
  const ac = vn.audio();
  if (!master) {
    master = ac.createGain();
    master.gain.value = 0.9;
    master.connect(ac.destination);
  }
  return ac;
}

function note(freq, at, dur, { type = 'triangle', gain = 0.05, slide = null, attack = 0.008, filter = null } = {}) {
  if (muted) return;
  const ac = ctx();
  const t = ac.currentTime + at;
  const osc = ac.createOscillator();
  const g = ac.createGain();
  osc.type = type;
  osc.frequency.setValueAtTime(freq, t);
  if (slide) osc.frequency.exponentialRampToValueAtTime(slide, t + dur);
  g.gain.setValueAtTime(0.0001, t);
  g.gain.exponentialRampToValueAtTime(gain, t + attack);
  g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
  let node = osc.connect(g);
  if (filter) {
    const f = ac.createBiquadFilter();
    f.type = 'lowpass';
    f.frequency.value = filter;
    node = node.connect(f);
  }
  node.connect(master);
  osc.start(t);
  osc.stop(t + dur + 0.05);
}

function hiss(at, dur, { from = 500, to = 3000, gain = 0.05 } = {}) {
  if (muted) return;
  const ac = ctx();
  if (!noise) {
    noise = ac.createBuffer(1, ac.sampleRate, ac.sampleRate);
    const d = noise.getChannelData(0);
    for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
  }
  const t = ac.currentTime + at;
  const src = ac.createBufferSource();
  src.buffer = noise;
  const bp = ac.createBiquadFilter();
  bp.type = 'bandpass';
  bp.Q.value = 1.2;
  bp.frequency.setValueAtTime(from, t);
  bp.frequency.exponentialRampToValueAtTime(to, t + dur);
  const g = ac.createGain();
  g.gain.setValueAtTime(0.0001, t);
  g.gain.exponentialRampToValueAtTime(gain, t + dur * 0.3);
  g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
  src.connect(bp).connect(g).connect(master);
  src.start(t);
  src.stop(t + dur + 0.05);
}

const midi = n => 440 * 2 ** ((n - 69) / 12);

/** One clock tick; brighter in the last seconds. */
export function tick(urgent = false) {
  note(urgent ? 1760 : 1320, 0, 0.04, { type: 'sine', gain: urgent ? 0.05 : 0.025, attack: 0.002 });
  if (urgent) note(880, 0.0, 0.08, { type: 'triangle', gain: 0.02 });
}

/** Someone locked in an answer. */
export function lock() {
  note(660, 0, 0.09, { type: 'triangle', gain: 0.035, slide: 990 });
}

/** A player joined in the lobby. */
export function pop() {
  note(520, 0, 0.08, { type: 'sine', gain: 0.05, slide: 820 });
  note(1040, 0.06, 0.08, { type: 'sine', gain: 0.025 });
}

/** The category flash sweeping in. */
export function whoosh() {
  hiss(0, 0.45, { from: 400, to: 3200, gain: 0.04 });
  note(196, 0.05, 0.3, { type: 'sawtooth', gain: 0.02, filter: 900, slide: 392 });
}

/** Rising tension before the answer shows. */
export function suspense() {
  note(220, 0, 0.9, { type: 'triangle', gain: 0.03, slide: 440, attack: 0.3 });
  for (let i = 0; i < 6; i++) note(330 + i * 40, i * 0.14, 0.05, { type: 'sine', gain: 0.02 });
}

/** Somebody got it right. */
export function correct() {
  [72, 76, 79, 84].forEach((n, i) => note(midi(n), i * 0.07, 0.35, { type: 'triangle', gain: 0.055 }));
  note(midi(60), 0, 0.5, { type: 'sine', gain: 0.04 });
}

/** Nobody got it right. */
export function wrong() {
  note(midi(58), 0, 0.28, { type: 'sawtooth', gain: 0.03, filter: 1200 });
  note(midi(53), 0.24, 0.55, { type: 'sawtooth', gain: 0.03, filter: 900, slide: midi(51) });
}

/** "3, 2, 1" before the first question. */
export function count(go = false) {
  note(go ? 1047 : 523, 0, go ? 0.3 : 0.12, { type: 'triangle', gain: 0.045 });
}

/** The podium. */
export function fanfare() {
  const seq = [[67, 0, 0.14], [72, 0.15, 0.14], [76, 0.3, 0.14], [79, 0.45, 0.3], [76, 0.78, 0.12], [79, 0.92, 0.7]];
  for (const [n, at, d] of seq) {
    note(midi(n), at, d + 0.05, { type: 'sawtooth', gain: 0.03, filter: 2400 });
    note(midi(n - 12), at, d + 0.05, { type: 'triangle', gain: 0.03 });
  }
  [60, 64, 67, 72].forEach(n => note(midi(n), 0.92, 1.1, { type: 'triangle', gain: 0.02, attack: 0.05 }));
  hiss(0.9, 0.8, { from: 3000, to: 8000, gain: 0.015 });
}

/** Fade everything out (the engine is moving on). */
export function stopAll() {
  muted = true;
  if (!master) return;
  const ac = ctx();
  master.gain.setTargetAtTime(0, ac.currentTime, 0.12);
}
