// Sound: a four-on-the-floor club loop and the effects, all synthesised.
// Everything runs through one bus into vn.audioOut, and only between
// vn.onStart (enable) and vn.onEnd (disable).
import vn from '/sdk/vibenight.js';

const BPM = 122;
const STEP = 60 / BPM / 4;            // a sixteenth note
const midi = n => 440 * 2 ** ((n - 69) / 12);
// Am · F · C · G, a bar each
const ROOTS = [33, 29, 36, 31];
const CHORDS = [[57, 60, 64], [53, 57, 60], [60, 64, 67], [55, 59, 62]];

let ac = null, out = null, musicGain = null, musicFilter = null, sfxBus = null, noise = null;
let on = false;
let step = 0, nextAt = 0, anchorStep = 0, anchorAt = 0;
let slay = false;
let lastResume = 0;

function ensure() {
  if (ac) return true;
  try {
    ac = vn.audio();
    out = ac.createGain();
    out.gain.value = 1;
    out.connect(vn.audioOut);
    musicFilter = ac.createBiquadFilter();
    musicFilter.type = 'lowpass';
    musicFilter.frequency.value = 16000;
    musicGain = ac.createGain();
    musicGain.gain.value = 0;
    musicGain.connect(musicFilter).connect(out);
    sfxBus = ac.createGain();
    sfxBus.gain.value = 0.9;
    sfxBus.connect(out);
    noise = ac.createBuffer(1, ac.sampleRate, ac.sampleRate);
    const d = noise.getChannelData(0);
    for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
    return true;
  } catch {
    ac = null;
    return false;
  }
}

export function enable() {
  on = true;
  if (!ensure()) return;
  const now = ac.currentTime;
  musicGain.gain.cancelScheduledValues(now);
  musicGain.gain.setValueAtTime(musicGain.gain.value, now);
  musicGain.gain.linearRampToValueAtTime(0.16, now + 1.5);
  nextAt = now + 0.08;
  anchorStep = step; anchorAt = nextAt;
}

export function disable() {
  on = false;
  if (!ac) return;
  const now = ac.currentTime;
  out.gain.cancelScheduledValues(now);
  out.gain.setValueAtTime(out.gain.value, now);
  out.gain.linearRampToValueAtTime(0, now + 1.2);
}

export const running = () => on && ac && ac.state === 'running';

// Beats since the loop started, for lights that pulse with the music (null when silent).
export function beat() {
  if (!running()) return null;
  return (anchorStep + (ac.currentTime - anchorAt) / STEP) / 4;
}

export function setSlay(v) { slay = v; }

// Duck the music under a big moment (a lowpass sweep down and back up).
export function duck(seconds = 1.2) {
  if (!running()) return;
  const now = ac.currentTime;
  musicFilter.frequency.cancelScheduledValues(now);
  musicFilter.frequency.setValueAtTime(16000, now);
  musicFilter.frequency.exponentialRampToValueAtTime(350, now + 0.15);
  musicFilter.frequency.setValueAtTime(350, now + seconds);
  musicFilter.frequency.exponentialRampToValueAtTime(16000, now + seconds + 0.6);
}

// Called every frame: keeps the context awake and the loop scheduled.
export function tick() {
  if (!on || !ac) return;
  const wall = performance.now();
  if (ac.state === 'suspended' && wall - lastResume > 1000) {
    lastResume = wall;
    ac.resume().catch(() => {});
  }
  if (ac.state !== 'running') return;
  const now = ac.currentTime;
  if (nextAt < now - 0.25) {             // woke up after a pause: pick the beat up again
    nextAt = now + 0.05;
    anchorStep = step; anchorAt = nextAt;
  }
  while (nextAt < now + 0.15) {
    playStep(step, nextAt);
    nextAt += STEP;
    step++;
  }
}

// ---- building blocks ------------------------------------------------------------
function env(g, t, peak, attack, decay) {
  g.gain.setValueAtTime(0.0001, t);
  g.gain.exponentialRampToValueAtTime(peak, t + attack);
  g.gain.exponentialRampToValueAtTime(0.0001, t + attack + decay);
}
function osc(type, freq, t, dur, peak, dest, { slide = null, attack = 0.005, filter = null, q = 1 } = {}) {
  const o = ac.createOscillator();
  o.type = type;
  o.frequency.setValueAtTime(freq, t);
  if (slide) o.frequency.exponentialRampToValueAtTime(slide, t + dur);
  const g = ac.createGain();
  env(g, t, peak, attack, dur);
  let node = o;
  if (filter) {
    const f = ac.createBiquadFilter();
    f.type = 'lowpass';
    f.frequency.value = filter;
    f.Q.value = q;
    node = node.connect(f);
  }
  node.connect(g).connect(dest);
  o.start(t);
  o.stop(t + attack + dur + 0.05);
  return o;
}
function hiss(t, dur, peak, dest, { type = 'highpass', freq = 7000, to = null, q = 0.8 } = {}) {
  const s = ac.createBufferSource();
  s.buffer = noise;
  const f = ac.createBiquadFilter();
  f.type = type;
  f.frequency.setValueAtTime(freq, t);
  if (to) f.frequency.exponentialRampToValueAtTime(to, t + dur);
  f.Q.value = q;
  const g = ac.createGain();
  env(g, t, peak, 0.004, dur);
  s.connect(f).connect(g).connect(dest);
  s.start(t, Math.random() * 0.5);
  s.stop(t + dur + 0.05);
}

function playStep(s, t) {
  const bar = Math.floor(s / 16) % 4, st = s % 16;
  const m = musicGain;
  if (st % 4 === 0) osc('sine', 150, t, 0.22, 0.9, m, { slide: 42 });                          // kick
  if (st === 4 || st === 12) for (const k of [0, 0.011, 0.023]) hiss(t + k, 0.1, 0.22, m, { type: 'bandpass', freq: 1300 });  // clap
  if (st % 4 === 2) hiss(t, 0.05, 0.16, m);                                                        // offbeat hat
  else if (slay && st % 2 === 1) hiss(t, 0.025, 0.07, m);
  if (st % 2 === 0) {                                                                              // disco octave bass
    const n = ROOTS[bar] + (st % 4 === 2 ? 12 : 0);
    osc('sawtooth', midi(n), t, 0.12, 0.28, m, { filter: slay ? 1600 : 700, q: 4 });
  }
  if (st === 6 || st === 14 || (st === 3 && bar % 2 === 1)) {                                     // chord stabs
    for (const n of CHORDS[bar]) osc('square', midi(n), t, 0.1, 0.045, m, { filter: 2200 });
  }
  if (slay) {                                                                                      // sparkly arpeggio
    const ch = CHORDS[bar];
    const n = ch[st % 3] + 12 + (Math.floor(st / 3) % 2) * 12;
    osc('triangle', midi(n), t, 0.09, 0.08, m);
  }
}

// ---- effects ---------------------------------------------------------------------
function fx(fn) {
  if (!on || !ensure() || ac.state !== 'running') return;
  try { fn(ac.currentTime + 0.01, sfxBus); } catch { /* sound is a nice-to-have */ }
}
const PENTA = [0, 2, 4, 7, 9];

export const sfx = {
  sequin: n => fx((t, b) => {
    const k = Math.min(n, 14);
    const f = midi(84 + PENTA[k % 5] + 12 * Math.floor(k / 5) * 0.5);
    osc('triangle', f, t, 0.07, 0.06, b);
    osc('sine', f * 2, t, 0.05, 0.025, b);
  }),
  cocktail: () => fx((t, b) => {
    osc('sine', 330, t, 0.08, 0.25, b, { slide: 200 });
    osc('sine', 300, t + 0.12, 0.08, 0.25, b, { slide: 180 });
    osc('sawtooth', 220, t + 0.2, 0.45, 0.07, b, { slide: 1400, filter: 3000 });
    for (const [i, n] of [72, 76, 79, 84].entries()) osc('square', midi(n), t + 0.25 + i * 0.06, 0.18, 0.05, b, { filter: 3000 });
  }),
  slay: k => fx((t, b) => {
    osc('square', 700, t, 0.22, 0.09, b, { slide: 110, filter: 2500 });
    const base = 76 + Math.min(k, 4) * 2;
    for (const [i, n] of [0, 4, 7, 12].entries()) osc('triangle', midi(base + n), t + 0.12 + i * 0.05, 0.1, 0.08, b);
  }),
  snatch: () => fx((t, b) => {
    hiss(t, 0.3, 0.35, b, { type: 'bandpass', freq: 3200, to: 260, q: 3 });                     // record scratch
    const notes = [[311, 0.26], [294, 0.26], [277, 0.26], [262, 0.9]];                          // wah wah wah waaah
    let at = t + 0.35;
    for (const [f, d] of notes) {
      const o = osc('sawtooth', f, at, d, 0.11, b, { filter: 1100, attack: 0.03 });
      if (d > 0.5) {
        const lfo = ac.createOscillator(), lg = ac.createGain();
        lfo.frequency.value = 6; lg.gain.value = 9;
        lfo.connect(lg).connect(o.frequency);
        lfo.start(at); lfo.stop(at + d + 0.1);
      }
      at += d;
    }
  }),
  strut: () => fx((t, b) => {
    hiss(t, 0.22, 0.14, b, { type: 'bandpass', freq: 600, to: 4000, q: 1.2 });
    hiss(t, 0.02, 0.25, b, { freq: 3000 });
  }),
  lurch: () => fx((t, b) => { osc('sawtooth', 120, t, 0.45, 0.13, b, { slide: 78, filter: 700, q: 6, attack: 0.04 }); }),
  tick: () => fx((t, b) => osc('square', 1400, t, 0.025, 0.04, b)),
  groan: () => fx((t, b) => {
    const f = 95 + Math.random() * 30;
    const o = osc('sawtooth', f, t, 0.7, 0.07, b, { slide: f * 0.7, filter: 520, q: 7, attack: 0.12 });
    const lfo = ac.createOscillator(), lg = ac.createGain();
    lfo.frequency.value = 5; lg.gain.value = 6;
    lfo.connect(lg).connect(o.frequency);
    lfo.start(t); lfo.stop(t + 0.9);
  }),
  fanfare: () => fx((t, b) => {
    for (const [i, n] of [72, 76, 79].entries()) osc('square', midi(n), t + i * 0.08, 0.12, 0.06, b, { filter: 3500 });
    for (const n of [72, 76, 79, 84]) osc('sawtooth', midi(n), t + 0.26, 0.6, 0.04, b, { filter: 3000, attack: 0.02 });
  }),
  count: last => fx((t, b) => osc('square', last ? 1046 : 523, t, last ? 0.3 : 0.1, 0.07, b, { filter: 4000 })),
  werk: () => fx((t, b) => {
    for (const n of [69, 72, 76, 81]) osc('sawtooth', midi(n), t, 0.35, 0.05, b, { filter: 4000, attack: 0.01 });
    hiss(t, 0.3, 0.2, b, { freq: 5000 });
  }),
  pop: () => fx((t, b) => {
    hiss(t, 0.05, 0.4, b, { type: 'bandpass', freq: 1800 });
    osc('sine', 900, t, 0.12, 0.2, b, { slide: 200 });
    hiss(t + 0.05, 0.7, 0.05, b, { freq: 6000 });
  }),
  respawn: () => fx((t, b) => {
    for (const [i, n] of [79, 84, 88, 91].entries()) osc('triangle', midi(n), t + i * 0.05, 0.12, 0.06, b);
  }),
  release: () => fx((t, b) => osc('sawtooth', 90, t, 0.3, 0.08, b, { slide: 70, filter: 500, q: 5, attack: 0.03 })),
  win: () => fx((t, b) => {
    const seq = [72, 76, 79, 84, 79, 84, 88];
    seq.forEach((n, i) => osc('square', midi(n), t + i * 0.09, 0.14, 0.06, b, { filter: 3500 }));
    for (const n of [72, 79, 84, 88]) osc('sawtooth', midi(n), t + 0.66, 0.9, 0.035, b, { filter: 3000, attack: 0.02 });
  }),
  react: () => fx((t, b) => osc('triangle', midi(88 + PENTA[Math.floor(Math.random() * 5)]), t, 0.08, 0.035, b)),
};
