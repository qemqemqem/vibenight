// Sound: bloopy bubbles, paper fwips, rubber stamps, a suburban doorbell, and a cheesy
// space-lounge disco loop with a theremin on top. Everything goes through vn.audioOut.
import vn from '/sdk/vibenight.js';

let ac = null, out = null, sfxBus = null, musicBus = null, noise = null;
let on = false, wake = null;
let budget = 0;
const lastAt = {};

const mtof = m => 440 * Math.pow(2, (m - 69) / 12);

export function startSound() {
  if (on) return;
  try {
    ac = vn.audio();
    out = ac.createGain(); out.gain.value = 0.9; out.connect(vn.audioOut);
    sfxBus = ac.createGain(); sfxBus.gain.value = 0.6; sfxBus.connect(out);
    musicBus = ac.createGain(); musicBus.gain.value = 0; musicBus.connect(out);
    musicBus.gain.setTargetAtTime(0.26, ac.currentTime, 0.8);
    noise = ac.createBuffer(1, ac.sampleRate, ac.sampleRate);
    const d = noise.getChannelData(0);
    for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
  } catch { return; }
  on = true;
  nextAt = ac.currentTime + 0.1; stepN = 0;
  // A projector's context can start suspended (no click yet): keep nudging it awake.
  wake = setInterval(() => { if (ac && ac.state === 'suspended') ac.resume().catch(() => {}); }, 1000);
}

export function fadeOut() {
  if (!on) return;
  on = false;
  out.gain.setTargetAtTime(0, ac.currentTime, 0.3);
  clearInterval(wake);
}

const ok = (kind, gap = 0.03) => {
  if (!on || budget <= 0) return false;
  const now = ac.currentTime;
  if (lastAt[kind] && now - lastAt[kind] < gap) return false;
  lastAt[kind] = now; budget--;
  return true;
};

function osc({ type = 'sine', f0 = 440, f1 = null, dur = 0.1, gain = 0.1, when = 0, attack = 0.005, bus = sfxBus, vib = 0, vibRate = 6, glide = null }) {
  const t = ac.currentTime + when;
  const o = ac.createOscillator(), gn = ac.createGain();
  o.type = type;
  o.frequency.setValueAtTime(f0, t);
  if (f1) o.frequency.exponentialRampToValueAtTime(f1, t + (glide ?? dur));
  if (vib) {
    const l = ac.createOscillator(), lg = ac.createGain();
    l.frequency.value = vibRate; lg.gain.value = vib;
    l.connect(lg).connect(o.frequency); l.start(t); l.stop(t + dur + 0.05);
  }
  gn.gain.setValueAtTime(0.0001, t);
  gn.gain.exponentialRampToValueAtTime(gain, t + attack);
  gn.gain.exponentialRampToValueAtTime(0.0001, t + dur);
  o.connect(gn).connect(bus);
  o.start(t); o.stop(t + dur + 0.05);
}

function hiss({ dur = 0.1, freq = 1000, f1 = null, q = 1, gain = 0.1, type = 'bandpass', when = 0, attack = 0.004, bus = sfxBus }) {
  const t = ac.currentTime + when;
  const s = ac.createBufferSource(); s.buffer = noise;
  const f = ac.createBiquadFilter(); f.type = type; f.Q.value = q;
  f.frequency.setValueAtTime(freq, t);
  if (f1) f.frequency.exponentialRampToValueAtTime(f1, t + dur);
  const gn = ac.createGain();
  gn.gain.setValueAtTime(0.0001, t);
  gn.gain.exponentialRampToValueAtTime(gain, t + attack);
  gn.gain.exponentialRampToValueAtTime(0.0001, t + dur);
  s.connect(f).connect(gn).connect(bus);
  s.start(t, Math.random() * 0.5); s.stop(t + dur + 0.05);
}

export const sfx = {
  bubble(human) { if (ok('fire0', human ? 0.03 : 0.09)) osc({ f0: 380 + Math.random() * 120, f1: 1100, dur: 0.08, gain: human ? 0.07 : 0.035 }); },
  cite(human) { if (ok('fire1', human ? 0.03 : 0.09)) hiss({ freq: 3200, f1: 900, dur: 0.07, q: 2, gain: human ? 0.1 : 0.05 }); },
  pop(kind) {
    if (!ok('pop' + kind, 0.05)) return;
    if (kind === 'bubble') osc({ f0: 1500 + Math.random() * 400, f1: 500, dur: 0.05, gain: 0.05 });
    else hiss({ freq: 500, type: 'lowpass', dur: 0.07, gain: 0.08 });
  },
  hit(team) {
    if (!ok('hit', 0.04)) return;
    if (team === 1) osc({ f0: 300, f1: 700, dur: 0.12, gain: 0.08, type: 'triangle' });
    else { hiss({ freq: 1800, dur: 0.05, gain: 0.1, q: 3 }); osc({ f0: 220, f1: 140, dur: 0.08, gain: 0.08, type: 'square' }); }
  },
  trap(team) {
    if (!ok('trap', 0.06)) return;
    if (team === 1) {        // a Homeowner floats off in a bubble: bwooOOop + sparkle
      osc({ f0: 160, f1: 620, dur: 0.5, gain: 0.16, vib: 30, vibRate: 13 });
      [1047, 1319, 1568, 2093].forEach((f, i) => osc({ type: 'triangle', f0: f, dur: 0.18, gain: 0.05, when: 0.08 + i * 0.05 }));
    } else {                 // a Patrol member gets cited: rubber stamp, then the doorbell
      osc({ f0: 150, f1: 45, dur: 0.18, gain: 0.38 });
      hiss({ freq: 1200, type: 'lowpass', dur: 0.09, gain: 0.25 });
      osc({ type: 'triangle', f0: 659, dur: 0.45, gain: 0.09, when: 0.14 });
      osc({ type: 'triangle', f0: 523, dur: 0.6, gain: 0.09, when: 0.42 });
    }
  },
  free(rescued) {
    if (!ok('free', 0.06)) return;
    if (rescued) [523, 659, 784, 1047].forEach((f, i) => osc({ type: 'triangle', f0: f, dur: 0.16, gain: 0.07, when: i * 0.06 }));
    else osc({ f0: 900, f1: 1800, dur: 0.12, gain: 0.07 });
  },
  dash() {
    if (!ok('dash', 0.05)) return;
    hiss({ freq: 900, f1: 6000, dur: 0.25, q: 1.5, gain: 0.12 });
    osc({ f0: 400, f1: 1600, dur: 0.2, gain: 0.05, type: 'triangle' });
  },
  blow() {
    if (!ok('blow', 0.05)) return;
    hiss({ freq: 1100, f1: 500, type: 'lowpass', dur: 0.8, gain: 0.16, attack: 0.06 });
    osc({ type: 'sawtooth', f0: 95, f1: 80, dur: 0.8, gain: 0.03, attack: 0.05 });
  },
  boing() { if (ok('boing', 0.12)) osc({ f0: 180, f1: 520, dur: 0.14, gain: 0.07, vib: 40, vibRate: 25 }); },
  squeak() { if (ok('squeak', 0.12)) osc({ type: 'square', f0: 1400, f1: 2100, dur: 0.07, gain: 0.03 }); },
  drop() {
    if (!ok('drop', 0.05)) return;
    osc({ f0: 130, f1: 35, dur: 0.45, gain: 0.4 });
    hiss({ freq: 900, type: 'lowpass', dur: 0.35, gain: 0.25 });
  },
  floatyPop() { if (ok('fpop', 0.05)) { hiss({ freq: 3000, type: 'highpass', dur: 0.06, gain: 0.15 }); osc({ f0: 700, f1: 200, dur: 0.12, gain: 0.08 }); } },
  join(team) {
    if (!ok('join', 0.1)) return;
    if (team === 0) osc({ f0: 300, f1: 1800, dur: 0.5, gain: 0.08, vib: 20, vibRate: 9 });
    else { osc({ type: 'triangle', f0: 659, dur: 0.4, gain: 0.09 }); osc({ type: 'triangle', f0: 523, dur: 0.55, gain: 0.09, when: 0.26 }); }
  },
  count(n) {
    if (!on) return;
    if (n > 0) osc({ type: 'square', f0: 660, dur: 0.14, gain: 0.07 });
    else { [523, 659, 784, 1047].forEach(f => osc({ type: 'square', f0: f, dur: 0.45, gain: 0.04 })); osc({ f0: 90, f1: 40, dur: 0.4, gain: 0.3 }); }
  },
  tick() { if (on) osc({ type: 'sine', f0: 1250, dur: 0.04, gain: 0.07 }); },
  whistle() {
    if (!on) return;
    osc({ f0: 2100, dur: 0.6, gain: 0.08, vib: 60, vibRate: 28 });
    osc({ f0: 1600, dur: 0.6, gain: 0.05, vib: 50, vibRate: 28, when: 0.05 });
  },
  fanfare(team) {
    if (!on) return;
    const chord = team === 0 ? [62, 66, 69, 74, 78, 81] : team === 1 ? [60, 64, 67, 72, 76, 79] : [60, 63, 67, 72];
    chord.forEach((m, i) => osc({ type: 'triangle', f0: mtof(m), dur: 1.2, gain: 0.06, when: i * 0.08 }));
    chord.slice(0, 3).forEach(m => osc({ type: 'sawtooth', f0: mtof(m - 12), dur: 1.4, gain: 0.025, when: 0.5 }));
    if (team === 1) { osc({ type: 'triangle', f0: 659, dur: 0.5, gain: 0.1, when: 1.1 }); osc({ type: 'triangle', f0: 523, dur: 0.8, gain: 0.1, when: 1.4 }); }
  },
  banner() { if (on) osc({ type: 'triangle', f0: 523, f1: 1046, dur: 0.3, gain: 0.07, vib: 15, vibRate: 10 }); },
};

// ---- music: a ii-V-I-VI space-lounge loop -------------------------------------------------------
const BPM = 118, S16 = 60 / BPM / 4;
const BASS = [38, 43, 36, 45];
const CHORDS = [[62, 65, 69, 72], [59, 62, 65, 69], [60, 64, 67, 71], [61, 64, 67, 70]];
const MELODY = [   // [16th step in the bar, midi, length in 16ths]
  [[0, 74, 4], [4, 77, 2], [6, 81, 2], [8, 79, 4], [12, 77, 2], [14, 76, 2]],
  [[0, 74, 6], [6, 71, 2], [8, 72, 2], [10, 74, 2], [12, 76, 4]],
  [[0, 79, 4], [4, 76, 2], [6, 72, 2], [8, 74, 4], [12, 76, 2], [14, 79, 2]],
  [[0, 81, 6], [6, 79, 2], [8, 77, 2], [10, 76, 2], [12, 73, 4]],
];
let nextAt = 0, stepN = 0, lastMel = 74;
export let disco = false;
export function setDisco(v) { disco = v; }

function schedule(step, t) {
  const when = t - ac.currentTime;
  const bar = Math.floor(step / 16) % 4, s = step % 16;
  const m = musicBus;
  if (s % 4 === 0) osc({ f0: 150, f1: 42, dur: 0.22, gain: 0.32, when, bus: m });                       // kick
  if (s % 8 === 4 && disco) hiss({ freq: 1500, dur: 0.12, gain: 0.12, q: 0.8, when, bus: m });         // clap
  if (s % 4 === 2 || (disco && s % 2 === 1)) hiss({ freq: 8000, type: 'highpass', dur: 0.04, gain: s % 4 === 2 ? 0.06 : 0.03, when, bus: m });
  if (s % 2 === 0) {                                                                                   // octave disco bass
    const root = BASS[bar] + (s % 4 === 2 ? 12 : 0);
    osc({ type: 'sawtooth', f0: mtof(root), dur: S16 * 1.6, gain: 0.07, when, bus: m });
    osc({ type: 'sine', f0: mtof(root), dur: S16 * 1.8, gain: 0.12, when, bus: m });
  }
  if (s === 0) CHORDS[bar].forEach(n => osc({ type: 'triangle', f0: mtof(n), dur: S16 * 15, gain: 0.025, attack: 0.15, when, bus: m }));
  if ((s === 6 || s === 14) && disco) CHORDS[bar].forEach(n => osc({ type: 'square', f0: mtof(n), dur: S16 * 1.2, gain: 0.012, when, bus: m }));
  for (const [at, note, len] of MELODY[bar]) {                                                          // theremin
    if (at !== s) continue;
    const n = note + (disco ? 12 : 0);
    osc({ f0: mtof(lastMel), f1: mtof(n), glide: 0.07, dur: S16 * len * 0.95, gain: 0.055, attack: 0.04, when, bus: m, vib: 7, vibRate: 5.5 });
    lastMel = n;
  }
}

export function frame() {
  budget = 7;
  if (!on) return;
  const now = ac.currentTime;
  if (nextAt < now - 0.2) nextAt = now + 0.05;
  while (nextAt < now + 0.15) { schedule(stepN, nextAt); nextAt += S16; stepN++; }
}
