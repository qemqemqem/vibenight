// Sound: synthesised arcade hits, a glittery hair-flip whoosh with a crowd "oooh", and a
// synthwave loop. Everything goes through vn.audioOut. The music bus has a low-pass that
// closes during slow motion, so every hair flip sounds like the room is holding its breath.
import vn from '/sdk/vibenight.js';

let ac = null, out = null, sfxBus = null, musBus = null, musFilter = null, noise = null;
let on = false;
let budget = 0;

function init() {
  if (out) return true;
  try {
    ac = vn.audio();
    out = ac.createGain();
    out.gain.value = 0;
    out.connect(vn.audioOut);
    sfxBus = ac.createGain(); sfxBus.gain.value = 0.55; sfxBus.connect(out);
    musFilter = ac.createBiquadFilter(); musFilter.type = 'lowpass'; musFilter.frequency.value = 16000; musFilter.Q.value = 0.8;
    musBus = ac.createGain(); musBus.gain.value = 0.3;
    musBus.connect(musFilter).connect(out);
    const len = ac.sampleRate;
    noise = ac.createBuffer(1, len, ac.sampleRate);
    const d = noise.getChannelData(0);
    for (let i = 0; i < len; i++) d[i] = Math.random() * 2 - 1;
    // keep waking the context: browsers start it suspended until they allow sound
    setInterval(() => { if (ac.state === 'suspended') ac.resume().catch(() => {}); }, 1000);
    return true;
  } catch { return false; }
}

export function soundOn(v) {
  if (v === on) return;
  on = v;
  if (!init()) return;
  const t = ac.currentTime;
  out.gain.cancelScheduledValues(t);
  out.gain.setTargetAtTime(v ? 1 : 0, t, v ? 0.3 : 0.4);
  if (v) nextStep = Math.max(nextStep, t + 0.1);
}

export function slowmo(v) {
  if (!out) return;
  const t = ac.currentTime;
  musFilter.frequency.cancelScheduledValues(t);
  musFilter.frequency.setTargetAtTime(v ? 420 : 16000, t, v ? 0.08 : 0.25);
}

export function frame() { budget = 6; }
const ok = () => on && budget-- > 0 && init();

function burst({ dur = 0.1, freq = 1000, q = 1, gain = 0.2, type = 'bandpass', when = 0, sweep = null, bus = sfxBus }) {
  const t = ac.currentTime + when;
  const src = ac.createBufferSource();
  src.buffer = noise;
  const f = ac.createBiquadFilter();
  f.type = type; f.frequency.setValueAtTime(freq, t); f.Q.value = q;
  if (sweep) f.frequency.exponentialRampToValueAtTime(sweep, t + dur);
  const g = ac.createGain();
  g.gain.setValueAtTime(gain, t);
  g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
  src.connect(f).connect(g).connect(bus);
  src.start(t, Math.random() * 0.5);
  src.stop(t + dur + 0.05);
}
function osc({ type = 'sine', f0 = 200, f1 = null, dur = 0.1, gain = 0.2, when = 0, attack = 0.004, bus = sfxBus, detune = 0 }) {
  const t = ac.currentTime + when;
  const o = ac.createOscillator();
  o.type = type;
  o.detune.value = detune;
  o.frequency.setValueAtTime(f0, t);
  if (f1) o.frequency.exponentialRampToValueAtTime(f1, t + dur);
  const g = ac.createGain();
  g.gain.setValueAtTime(0.0001, t);
  g.gain.exponentialRampToValueAtTime(gain, t + attack);
  g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
  o.connect(g).connect(bus);
  o.start(t);
  o.stop(t + dur + 0.05);
}

export const sfx = {
  whiff(heavy) { if (!ok()) return; burst({ dur: heavy ? 0.13 : 0.08, freq: heavy ? 700 : 1200, q: 0.8, gain: heavy ? 0.06 : 0.035, sweep: heavy ? 1900 : 2400 }); },
  hit(power) {
    if (!ok()) return;
    const k = Math.min(1.5, Math.max(0.4, power / 9));
    burst({ dur: 0.05 + 0.05 * k, freq: 2400 - 700 * k, q: 0.9, gain: 0.25 * k });
    osc({ f0: 210 - 50 * k, f1: 48, dur: 0.1 + 0.08 * k, gain: 0.45 * k });
    if (k > 1) burst({ dur: 0.22, freq: 500, q: 0.6, gain: 0.22, type: 'lowpass', sweep: 120 });
  },
  block() { if (!ok()) return; osc({ type: 'triangle', f0: 1400, f1: 1000, dur: 0.08, gain: 0.08 }); burst({ dur: 0.05, freq: 4200, q: 2, gain: 0.06, type: 'highpass' }); },
  jump() { if (!ok()) return; osc({ type: 'square', f0: 260, f1: 520, dur: 0.09, gain: 0.03 }); },
  land() { if (!ok()) return; burst({ dur: 0.07, freq: 360, q: 0.7, gain: 0.07, type: 'lowpass' }); },
  thud() { if (!ok()) return; osc({ f0: 120, f1: 40, dur: 0.3, gain: 0.45 }); burst({ dur: 0.25, freq: 300, q: 0.6, gain: 0.22, type: 'lowpass' }); },
  special(kind) {
    if (!ok()) return;
    osc({ type: 'sawtooth', f0: 180, f1: 900, dur: 0.35, gain: 0.07 });
    osc({ type: 'square', f0: 360, f1: 1800, dur: 0.3, gain: 0.04, when: 0.03 });
    if (kind === 'shot') osc({ type: 'square', f0: 1200, f1: 300, dur: 0.25, gain: 0.05, when: 0.18 });
  },
  pew() { if (!ok()) return; osc({ type: 'square', f0: 1400, f1: 500, dur: 0.12, gain: 0.04 }); },
  // the hair flip: a slow whoosh, a glitter chime, and the crowd going "oooh"
  flip(big) {
    if (!on || !init()) return;
    burst({ dur: big ? 1.4 : 1.0, freq: 500, q: 1.4, gain: 0.12, sweep: 3200 });
    const scale = [1568, 1760, 2093, 2349, 2637, 3136, 3520];
    const n = big ? 9 : 6;
    for (let i = 0; i < n; i++) osc({ type: 'triangle', f0: scale[(i * 3) % scale.length], dur: 0.5, gain: 0.05, when: 0.18 + i * 0.07 });
    // "oooh": detuned saws through a vowel-ish band-pass, sliding up
    const t = ac.currentTime + 0.1;
    const f = ac.createBiquadFilter(); f.type = 'bandpass'; f.frequency.value = 650; f.Q.value = 3;
    const g = ac.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(big ? 0.22 : 0.15, t + 0.25);
    g.gain.exponentialRampToValueAtTime(0.0001, t + (big ? 1.7 : 1.2));
    f.connect(g).connect(sfxBus);
    for (let i = 0; i < 6; i++) {
      const o = ac.createOscillator();
      o.type = 'sawtooth';
      const base = [196, 247, 294, 220, 262, 330][i];
      o.frequency.setValueAtTime(base * 0.94, t);
      o.frequency.linearRampToValueAtTime(base * 1.06, t + 0.8);
      o.detune.value = (i - 3) * 9;
      o.connect(f);
      o.start(t); o.stop(t + 1.8);
    }
  },
  pose() { if (!ok()) return; [1047, 1319, 1568].forEach((f0, i) => osc({ type: 'triangle', f0, dur: 0.2, gain: 0.05, when: i * 0.05 })); },
  ko() {
    if (!on || !init()) return;
    osc({ f0: 130, f1: 30, dur: 1.2, gain: 0.6 });
    burst({ dur: 1.2, freq: 1400, q: 0.5, gain: 0.45, type: 'lowpass', sweep: 70 });
    [523, 415, 330, 262].forEach((f0, i) => osc({ type: 'square', f0, dur: 0.3, gain: 0.05, when: 0.3 + i * 0.14 }));
  },
  fight() {
    if (!on || !init()) return;
    [440, 554, 659, 880].forEach((f0, i) => osc({ type: 'sawtooth', f0, dur: 0.6, gain: 0.05, detune: i * 4 }));
    burst({ dur: 0.4, freq: 3000, q: 0.7, gain: 0.12, sweep: 600 });
  },
  tick(hi) { if (!on || !init()) return; osc({ type: 'square', f0: hi ? 880 : 660, dur: 0.12, gain: 0.04 }); },
  fanfare() {
    if (!on || !init()) return;
    const notes = [523, 659, 784, 1047, 784, 1047, 1319];
    notes.forEach((f0, i) => osc({ type: 'square', f0, dur: i === notes.length - 1 ? 0.9 : 0.16, gain: 0.05, when: i * 0.12 }));
  },
  challenger() { if (!on || !init()) return; for (let i = 0; i < 4; i++) osc({ type: 'square', f0: 988, f1: 494, dur: 0.12, gain: 0.05, when: i * 0.16 }); },
  react(kind) {
    if (!ok()) return;
    if (kind === 'fire') burst({ dur: 0.12, freq: 2200, q: 1.5, gain: 0.05, sweep: 900 });
    else osc({ type: 'sine', f0: 880, f1: 1320, dur: 0.12, gain: 0.05 });
  },
  super() { if (!ok()) return; [262, 330, 392, 523, 659, 784].forEach((f0, i) => osc({ type: 'square', f0, dur: 0.12, gain: 0.04, when: i * 0.04 })); },
};

// ---- music: 116 bpm, Am · F · C · G, kick/snare/hats, bass, arp, pad --------------------------
const BPM = 116, STEP = 60 / BPM / 4;
const CHORDS = [[57, 60, 64], [53, 57, 60], [48, 52, 55], [55, 59, 62]];   // midi: Am F C G
const midi = n => 440 * Math.pow(2, (n - 69) / 12);
let nextStep = 0, step = 0;
let intensity = 1;

export function musicIntensity(v) { intensity = v; }

export function music() {
  if (!on || !out || ac.state !== 'running') return;
  const now = ac.currentTime;
  if (nextStep < now - 0.2) nextStep = now + 0.05;
  while (nextStep < now + 0.18) {
    schedule(step, nextStep);
    nextStep += STEP;
    step = (step + 1) % 64;
  }
}

function schedule(s, t) {
  const bar = Math.floor(s / 16), i = s % 16;
  const chord = CHORDS[bar];
  const w = t - ac.currentTime;
  const mb = musBus;
  // drums
  if (i % 4 === 0) osc({ f0: 150, f1: 42, dur: 0.22, gain: 0.55, when: w, bus: mb });
  if (i === 4 || i === 12) { burst({ dur: 0.16, freq: 1800, q: 0.7, gain: 0.3, when: w, bus: mb }); osc({ type: 'triangle', f0: 220, f1: 140, dur: 0.1, gain: 0.12, when: w, bus: mb }); }
  if (i % 2 === 1 || intensity > 1) burst({ dur: 0.035, freq: 8000, q: 1, gain: i % 4 === 2 ? 0.08 : 0.04, type: 'highpass', when: w, bus: mb });
  // bass: 8ths, root and octave
  if (i % 2 === 0) {
    const n = chord[0] - 24 + (i % 4 === 2 ? 12 : 0);
    const o = ac.createOscillator(), f = ac.createBiquadFilter(), g = ac.createGain();
    o.type = 'sawtooth'; o.frequency.value = midi(n);
    f.type = 'lowpass'; f.frequency.setValueAtTime(900, t); f.frequency.exponentialRampToValueAtTime(220, t + STEP * 1.8);
    g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(0.22, t + 0.01); g.gain.exponentialRampToValueAtTime(0.0001, t + STEP * 1.9);
    o.connect(f).connect(g).connect(mb); o.start(t); o.stop(t + STEP * 2);
  }
  // arp: 16ths through the chord
  const arp = [0, 1, 2, 1, 0, 2, 1, 2];
  const n = chord[arp[i % 8]] + 12 + (i >= 8 ? 12 : 0);
  osc({ type: 'square', f0: midi(n), dur: STEP * 0.9, gain: 0.025, when: w, bus: mb });
  // pad on each new chord
  if (i === 0) {
    for (const [k, m] of chord.entries()) {
      for (const d of [-7, 7]) {
        const o = ac.createOscillator(), g = ac.createGain(), f = ac.createBiquadFilter();
        o.type = 'sawtooth'; o.frequency.value = midi(m); o.detune.value = d;
        f.type = 'lowpass'; f.frequency.value = 1300;
        g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(0.022 - k * 0.003, t + 0.4); g.gain.exponentialRampToValueAtTime(0.0001, t + STEP * 16);
        o.connect(f).connect(g).connect(mb); o.start(t); o.stop(t + STEP * 16 + 0.05);
      }
    }
  }
}

/** 0..1 through the current beat, for bobbing heads. */
export function beatPhase() {
  if (!ac || !on) return (performance.now() / 1000 * BPM / 60) % 1;
  return ((ac.currentTime - nextStep) / (STEP * 4) + 4) % 1;
}
