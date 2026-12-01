// Ringout Rumble music: an original, procedurally composed chiptune-electro arena loop.
// Everything is synthesized live with the Web Audio API (no audio files) and routed through
// vn.audioOut, well under the SFX. One hook drives it from main.js's loop:
//   music(mode, secondsLeft, vn.phase)
// It starts when the brawl starts, layers up in the last 30 s, goes harder (and up a step)
// in sudden death, cuts out on GAME!, plays a short victory sting on the podium, and stops on
// vn.onEnd / page unload so nothing leaks into the next piece.
import vn from '/sdk/vibenight.js';

const LEVEL = 0.15;          // music bus gain (SFX bus runs at 0.5)
const LOOKAHEAD = 0.14;      // seconds of notes scheduled ahead
const TICK_MS = 25;

// Own seeded stream (the play's seed), so the arrangement varies per play but never draws from
// the game's shared vn.random() sequence.
const rnd = vn.rng ? vn.rng() : Math.random;
const pick = a => a[Math.floor(rnd() * a.length)];

let ac = null, bus = null, lp = null, duck = null, noise = null;
let timer = null, playing = false, killed = false;
let nextT = 0, step = 0;
let intensity = 0;           // 0 normal · 1 last 30 s · 2 sudden death
let lastMode = '', stung = false;
let song = null;

// ---- composition ------------------------------------------------------------------------------
const PROGS = [
  [[33, 'm'], [29, 'M'], [36, 'M'], [31, 'M']],   // Am F C G
  [[33, 'm'], [33, 'm'], [29, 'M'], [31, 'M']],   // Am Am F G
  [[33, 'm'], [31, 'M'], [29, 'M'], [31, 'M']],   // Am G F G
  [[33, 'm'], [36, 'M'], [31, 'M'], [29, 'M']],   // Am C G F
];
const RHYTHMS = [   // 16-step lead rhythms (1 = note, 2 = held into the next step)
  [1, 0, 0, 1, 0, 0, 1, 0, 1, 0, 1, 0, 1, 2, 0, 0],
  [1, 0, 1, 1, 0, 1, 0, 1, 1, 0, 0, 1, 0, 1, 0, 0],
  [1, 2, 0, 1, 0, 0, 1, 0, 0, 1, 0, 1, 1, 0, 1, 0],
  [1, 0, 0, 1, 2, 0, 1, 0, 1, 0, 0, 1, 2, 0, 1, 0],
];
const BASSLINES = [  // per-step octave choice for the pumping bass (-1 rest, 0 root, 1 octave up)
  [0, -1, 0, 1, 0, -1, 0, 1, 0, -1, 0, 1, 0, 1, 0, 1],
  [0, 0, 1, 0, 0, 0, 1, 0, 0, 0, 1, 0, 0, 1, 0, 1],
  [0, -1, 1, 0, -1, 0, 1, -1, 0, -1, 1, 0, 1, 0, 1, 1],
];

function compose() {
  const motif = () => {
    const r = pick(RHYTHMS);
    let idx = Math.floor(rnd() * 4);
    return r.map(v => {
      if (v !== 1) return v === 2 ? -2 : -1;
      idx = Math.max(0, Math.min(5, idx + pick([-2, -1, -1, 1, 1, 2, 0])));
      return idx;
    });
  };
  const a = motif(), b = motif();
  const a2 = a.map((v, i) => (i >= 12 && v >= 0 ? Math.min(5, v + 1) : v));
  return {
    bpm: 136 + Math.floor(rnd() * 12),
    prog: pick(PROGS),
    bass: pick(BASSLINES),
    lead: [a, a2, a, b],         // 4-bar phrase, one bar per chord
    leadWave: pick(['square', 'square', 'sawtooth']),
  };
}

const hz = m => 440 * Math.pow(2, (m - 69) / 12);
function chordTones(root, q) {
  const third = q === 'm' ? 3 : 4;
  const base = root + 36;
  return [base, base + third, base + 7, base + 12, base + 12 + third, base + 19];
}

// ---- audio graph ------------------------------------------------------------------------------
function init() {
  if (bus) return true;
  try {
    ac = vn.audio();
    bus = ac.createGain();
    bus.gain.value = 0;
    lp = ac.createBiquadFilter();
    lp.type = 'lowpass'; lp.frequency.value = 16000; lp.Q.value = 0.7;
    duck = ac.createGain();           // sidechain-style pump for the melodic layers
    duck.connect(lp);
    lp.connect(bus).connect(vn.audioOut);
    noise = ac.createBuffer(1, ac.sampleRate, ac.sampleRate);
    const d = noise.getChannelData(0);
    for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
    return true;
  } catch { return false; }
}

function env(g, t, peak, dur, attack = 0.003) {
  g.gain.setValueAtTime(0.0001, t);
  g.gain.exponentialRampToValueAtTime(peak, t + attack);
  g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
}

function tone(t, f, dur, { type = 'square', gain = 0.1, cut = 4000, dest = duck, detune = 0, attack = 0.003 } = {}) {
  const o = ac.createOscillator();
  o.type = type; o.frequency.setValueAtTime(f, t); o.detune.value = detune;
  const fl = ac.createBiquadFilter();
  fl.type = 'lowpass'; fl.frequency.setValueAtTime(cut, t); fl.frequency.exponentialRampToValueAtTime(Math.max(200, cut * 0.35), t + dur);
  const g = ac.createGain();
  env(g, t, gain, dur, attack);
  o.connect(fl).connect(g).connect(dest);
  o.start(t); o.stop(t + dur + 0.05);
}

function hiss(t, dur, { freq = 8000, type = 'highpass', gain = 0.1, q = 0.8 } = {}) {
  const s = ac.createBufferSource();
  s.buffer = noise;
  const f = ac.createBiquadFilter();
  f.type = type; f.frequency.value = freq; f.Q.value = q;
  const g = ac.createGain();
  env(g, t, gain, dur, 0.001);
  s.connect(f).connect(g).connect(lp);
  s.start(t, Math.random() * 0.5); s.stop(t + dur + 0.05);
}

function kick(t, gain = 0.9) {
  const o = ac.createOscillator();
  o.frequency.setValueAtTime(160, t);
  o.frequency.exponentialRampToValueAtTime(42, t + 0.11);
  const g = ac.createGain();
  env(g, t, gain, 0.26, 0.002);
  o.connect(g).connect(lp);
  o.start(t); o.stop(t + 0.3);
  // pump the melodic layers under the kick
  duck.gain.cancelScheduledValues(t);
  duck.gain.setValueAtTime(0.45, t);
  duck.gain.linearRampToValueAtTime(1, t + 0.16);
}

function snare(t, gain = 0.35) {
  hiss(t, 0.13, { freq: 1900, type: 'bandpass', gain, q: 0.7 });
  tone(t, 200, 0.07, { type: 'triangle', gain: gain * 0.6, cut: 3000, dest: lp });
}

// ---- sequencer --------------------------------------------------------------------------------
function scheduleStep(t, s) {
  const S = song;
  const sixteenth = 60 / S.bpm / 4;
  const pos = s % 16, bar = Math.floor(s / 16) % 4, phrase = Math.floor(s / 64);
  const shift = intensity >= 2 ? 2 : 0;
  const [root, q] = S.prog[bar];
  const lastBar = bar === 3;

  // drums
  if (pos % 4 === 0) kick(t);
  if (intensity >= 2 && pos === 14 && lastBar) kick(t, 0.6);
  if (pos === 4 || pos === 12) snare(t);
  if (lastBar && pos >= 12 && (intensity >= 1 || phrase % 2 === 1)) snare(t, 0.12 + 0.05 * (pos - 12));
  if (pos % 4 === 2) hiss(t, 0.09, { gain: 0.07 });
  else if (intensity >= 1) hiss(t, 0.03, { gain: 0.035 });
  if (s % 64 === 0 && s > 0) hiss(t, 0.9, { freq: 5000, gain: 0.09 });   // crash at each phrase

  // bass
  const b = S.bass[pos];
  if (b >= 0) {
    tone(t, hz(root + shift + 12 * b), sixteenth * 0.9, {
      type: 'sawtooth', gain: 0.2, cut: intensity ? 1500 : 800, dest: duck,
    });
  }

  // lead: rests for the first phrase so the room hears the groove land, then comes in
  if (phrase >= 1 || intensity >= 1) {
    const n = S.lead[bar][pos];
    if (n >= 0) {
      let len = 1;
      while (pos + len < 16 && S.lead[bar][pos + len] === -2) len++;
      const tones = chordTones(root + shift, q);
      const oct = intensity >= 2 ? 12 : 0;
      const f = hz(tones[n] + oct);
      const dur = sixteenth * (len + 0.6);
      tone(t, f, dur, { type: S.leadWave, gain: 0.05, cut: 3500 });
      tone(t, f, dur, { type: 'square', gain: 0.025, cut: 2500, detune: 9 });
    }
  }

  // arpeggio layer when the clock is short
  if (intensity >= 1) {
    const tones = chordTones(root + shift, q);
    const order = [0, 1, 2, 3, 4, 3, 2, 1];
    tone(t, hz(tones[order[pos % 8]] + 12), sixteenth * 0.7, { type: 'triangle', gain: intensity >= 2 ? 0.05 : 0.035, cut: 6000 });
  }
}

function tick() {
  if (!playing || !ac) return;
  const sixteenth = 60 / song.bpm / 4;
  if (nextT < ac.currentTime - 0.2) nextT = ac.currentTime + 0.05;   // tab was hidden: don't burst
  while (nextT < ac.currentTime + LOOKAHEAD) {
    scheduleStep(nextT, step);
    nextT += sixteenth;
    step++;
  }
}

function start() {
  if (killed || !init()) return;
  song = compose();
  step = 0; intensity = 0;
  nextT = ac.currentTime + 0.06;
  bus.gain.cancelScheduledValues(ac.currentTime);
  bus.gain.setTargetAtTime(LEVEL, ac.currentTime, 0.05);
  lp.frequency.cancelScheduledValues(ac.currentTime);
  lp.frequency.setValueAtTime(16000, ac.currentTime);
  playing = true;
  clearInterval(timer);
  timer = setInterval(tick, TICK_MS);
  tick();
}

function stop(fade = 0.6) {
  playing = false;
  clearInterval(timer); timer = null;
  if (!bus) return;
  const t = ac.currentTime;
  bus.gain.cancelScheduledValues(t);
  bus.gain.setValueAtTime(bus.gain.value, t);
  bus.gain.linearRampToValueAtTime(0, t + fade);
  lp.frequency.cancelScheduledValues(t);
  lp.frequency.setValueAtTime(lp.frequency.value, t);
  lp.frequency.exponentialRampToValueAtTime(250, t + fade);
}

// Short victory sting: a hit on the downbeat, then a C-major chord landing with the fanfare.
function sting() {
  if (killed || !init()) return;
  const t = ac.currentTime + 0.02;
  bus.gain.cancelScheduledValues(t);
  bus.gain.setValueAtTime(LEVEL, t);
  lp.frequency.cancelScheduledValues(t);
  lp.frequency.setValueAtTime(16000, t);
  duck.gain.cancelScheduledValues(t);
  duck.gain.setValueAtTime(1, t);
  kick(t, 0.7);
  hiss(t, 0.7, { freq: 5000, gain: 0.07 });
  const land = t + 0.65;
  kick(land, 0.8);
  hiss(land, 1.2, { freq: 4500, gain: 0.08 });
  tone(land, hz(36), 1.3, { type: 'sawtooth', gain: 0.2, cut: 900 });
  for (const m of [60, 64, 67, 72]) {
    tone(land, hz(m), 1.4, { type: 'sawtooth', gain: 0.03, cut: 3000, detune: -6, attack: 0.01 });
    tone(land, hz(m), 1.4, { type: 'square', gain: 0.02, cut: 2500, detune: 6, attack: 0.01 });
  }
  bus.gain.setValueAtTime(LEVEL, land + 1.2);
  bus.gain.linearRampToValueAtTime(0, land + 1.6);
}

// ---- the hook -----------------------------------------------------------------------------------
export function music(mode, secondsLeft, phase) {
  if (killed) return;
  if (phase !== 'playing') {
    if (playing) stop(0.4);
    lastMode = mode;
    return;
  }
  const entered = mode !== lastMode;
  lastMode = mode;
  switch (mode) {
    case 'fight':
      if (!playing) start();
      // the match clock, or the engine's safety cap if that runs out first
      intensity = Math.min(secondsLeft, vn.timeLeft ? vn.timeLeft() : Infinity) <= 30 ? 1 : 0;
      break;
    case 'suddenIntro':
    case 'sudden':
      if (!playing) start();
      intensity = 2;
      break;
    case 'finale':
      if (entered && playing) stop(0.8);
      break;
    case 'podium':
      if (entered && !stung) { stung = true; sting(); }
      break;
    case 'countdown':
      if (entered) { stung = false; if (playing) stop(0.3); }
      break;
    default:
      if (playing) stop(0.4);
  }
}

function shutdown() {
  killed = true;
  stop(0.5);
}
vn.onEnd(shutdown);
window.addEventListener('pagehide', () => {
  shutdown();
  try { bus?.disconnect(); } catch { /* already gone */ }
});
