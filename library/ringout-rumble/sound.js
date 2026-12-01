// Ringout Rumble sound: short synthesized thumps, whooshes and booms, all through vn.audioOut.
import vn from '/sdk/vibenight.js';

let ac = null, out = null, noise = null;
let enabled = false;
let level = 1;
let budget = 0;          // sounds allowed this frame, so a six-way brawl stays a texture, not a wall

function init() {
  if (out) return true;
  try {
    ac = vn.audio();
    out = ac.createGain();
    out.gain.value = 0.5;
    out.connect(vn.audioOut);
    const len = ac.sampleRate;
    noise = ac.createBuffer(1, len, ac.sampleRate);
    const d = noise.getChannelData(0);
    for (let i = 0; i < len; i++) d[i] = Math.random() * 2 - 1;
    return true;
  } catch { return false; }
}

export function setSound(on, vol = 1) {
  enabled = on;
  level = vol;
  if (!on || !init()) return;
  out.gain.setTargetAtTime(0.5 * vol, ac.currentTime, 0.1);
}

export function fadeOut() {
  enabled = false;
  if (out) out.gain.setTargetAtTime(0, ac.currentTime, 0.25);
}

export function frame() { budget = 6; }

function ok() {
  if (!enabled || budget <= 0 || !init()) return false;
  budget--;
  return true;
}

function burst({ dur = 0.1, freq = 1000, q = 1, gain = 0.2, type = 'bandpass', when = 0, sweep = null }) {
  const t = ac.currentTime + when;
  const src = ac.createBufferSource();
  src.buffer = noise;
  const f = ac.createBiquadFilter();
  f.type = type; f.frequency.setValueAtTime(freq, t); f.Q.value = q;
  if (sweep) f.frequency.exponentialRampToValueAtTime(sweep, t + dur);
  const g = ac.createGain();
  g.gain.setValueAtTime(gain, t);
  g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
  src.connect(f).connect(g).connect(out);
  src.start(t, Math.random() * 0.5);
  src.stop(t + dur + 0.05);
}

function osc({ type = 'sine', f0 = 200, f1 = null, dur = 0.1, gain = 0.2, when = 0, attack = 0.004 }) {
  const t = ac.currentTime + when;
  const o = ac.createOscillator();
  o.type = type;
  o.frequency.setValueAtTime(f0, t);
  if (f1) o.frequency.exponentialRampToValueAtTime(f1, t + dur);
  const g = ac.createGain();
  g.gain.setValueAtTime(0.0001, t);
  g.gain.exponentialRampToValueAtTime(gain, t + attack);
  g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
  o.connect(g).connect(out);
  o.start(t);
  o.stop(t + dur + 0.05);
}

export const sfx = {
  hit(dmg, strong) {
    if (!ok()) return;
    const k = Math.min(1.4, Math.max(0.3, dmg / 12));
    burst({ dur: 0.05 + 0.05 * k, freq: 2200 - 700 * k, q: 0.9, gain: 0.22 * k });
    osc({ f0: 190 - 40 * k, f1: 50, dur: 0.09 + 0.08 * k, gain: 0.4 * k });
    if (strong) {
      burst({ dur: 0.25, freq: 600, q: 0.6, gain: 0.25, type: 'lowpass', sweep: 120 });
      osc({ type: 'triangle', f0: 1600, f1: 600, dur: 0.14, gain: 0.05, when: 0.01 });
    }
  },
  block() {
    if (!ok()) return;
    osc({ type: 'triangle', f0: 1500, f1: 1100, dur: 0.09, gain: 0.07 });
    burst({ dur: 0.05, freq: 4000, q: 2, gain: 0.06, type: 'highpass' });
  },
  ko() {
    if (!enabled || !init()) return;
    osc({ f0: 120, f1: 32, dur: 1.0, gain: 0.6, attack: 0.005 });
    burst({ dur: 1.1, freq: 1200, q: 0.5, gain: 0.45, type: 'lowpass', sweep: 80 });
    osc({ type: 'triangle', f0: 420, f1: 1900, dur: 0.35, gain: 0.06, when: 0.02 });
  },
  swing(big) {
    if (!ok()) return;
    burst({ dur: big ? 0.14 : 0.08, freq: big ? 700 : 1100, q: 0.8, gain: big ? 0.07 : 0.04, sweep: big ? 1800 : 2200 });
  },
  jump(air) {
    if (!ok()) return;
    osc({ f0: air ? 420 : 300, f1: air ? 720 : 520, dur: 0.08, gain: 0.035 });
  },
  land() {
    if (!ok()) return;
    burst({ dur: 0.07, freq: 380, q: 0.7, gain: 0.08, type: 'lowpass' });
  },
  shot(c) {
    if (!ok()) return;
    osc({ type: 'square', f0: 1100 - 500 * c, f1: 260, dur: 0.14 + 0.1 * c, gain: 0.04 + 0.03 * c });
  },
  // rapid-fire pellets: short and quiet, since there can be ten a second
  pew() {
    if (!ok()) return;
    osc({ type: 'square', f0: 1500 + Math.random() * 200, f1: 700, dur: 0.05, gain: 0.018 });
  },
  pellet() {
    if (!ok()) return;
    burst({ dur: 0.04, freq: 2600, q: 1.2, gain: 0.05 });
  },
  charge() {
    if (!ok()) return;
    osc({ type: 'triangle', f0: 220, f1: 660, dur: 0.5, gain: 0.03 });
  },
  quake(big) {
    if (!ok()) return;
    osc({ f0: 95, f1: 38, dur: big ? 0.35 : 0.22, gain: big ? 0.4 : 0.25 });
    burst({ dur: 0.25, freq: 320, q: 0.6, gain: 0.22, type: 'lowpass' });
  },
  dodge() {
    if (!ok()) return;
    burst({ dur: 0.12, freq: 2500, q: 1.2, gain: 0.03, sweep: 900 });
  },
  shieldBreak() {
    if (!ok()) return;
    osc({ type: 'square', f0: 900, f1: 180, dur: 0.4, gain: 0.07 });
    burst({ dur: 0.3, freq: 3000, q: 1, gain: 0.12, type: 'highpass' });
  },
  respawn() {
    if (!ok()) return;
    [660, 880, 1320].forEach((f, i) => osc({ type: 'sine', f0: f, dur: 0.25, gain: 0.04, when: i * 0.07 }));
  },
  beep(go) {
    if (!enabled || !init()) return;
    if (go) [523, 659, 784, 1047].forEach((f, i) => osc({ type: 'square', f0: f, dur: 0.45, gain: 0.035, when: i * 0.015 }));
    else osc({ type: 'square', f0: 440, dur: 0.16, gain: 0.05 });
  },
  comet() {
    if (!ok()) return;
    osc({ f0: 80, f1: 30, dur: 0.6, gain: 0.45 });
    burst({ dur: 0.6, freq: 900, q: 0.5, gain: 0.3, type: 'lowpass', sweep: 100 });
  },
  // a projectile bounced off a shield; perfect = a bright two-note ting
  reflect(perfect) {
    if (!ok()) return;
    osc({ type: 'triangle', f0: perfect ? 1760 : 1200, f1: perfect ? 2400 : 1500, dur: perfect ? 0.16 : 0.06, gain: perfect ? 0.07 : 0.03 });
    if (perfect) osc({ type: 'triangle', f0: 2637, dur: 0.2, gain: 0.05, when: 0.06 });
  },
  // head stomp: a squishy thump and a springy boing
  stomp() {
    if (!ok()) return;
    osc({ f0: 160, f1: 60, dur: 0.12, gain: 0.35 });
    burst({ dur: 0.08, freq: 500, q: 0.8, gain: 0.15, type: 'lowpass' });
    osc({ type: 'square', f0: 220, f1: 880, dur: 0.18, gain: 0.04, when: 0.04 });
  },
  pickup(kind) {
    if (!ok()) return;
    const notes = kind === 'heal' ? [660, 880, 1175] : kind === 'power' ? [523, 784, 1047, 1568] : [440, 660];
    notes.forEach((f, i) => osc({ type: 'triangle', f0: f, dur: 0.14, gain: 0.06, when: i * 0.06 }));
  },
  boom() {
    if (!ok()) return;
    osc({ f0: 110, f1: 35, dur: 0.5, gain: 0.45 });
    burst({ dur: 0.45, freq: 1400, q: 0.5, gain: 0.3, type: 'lowpass', sweep: 120 });
  },
  fanfare() {
    if (!enabled || !init()) return;
    const notes = [523, 659, 784, 1047, 784, 1047];
    notes.forEach((f, i) => osc({ type: 'triangle', f0: f, dur: i === notes.length - 1 ? 0.8 : 0.18, gain: 0.07, when: i * 0.13 }));
  },
  game() {
    if (!enabled || !init()) return;
    osc({ type: 'sawtooth', f0: 330, f1: 110, dur: 0.6, gain: 0.05 });
    osc({ f0: 90, f1: 40, dur: 0.8, gain: 0.4 });
  },
};

export const soundLevel = () => level;
