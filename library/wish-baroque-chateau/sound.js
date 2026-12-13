// The Gilded Ladder: a little harpsichord, a herald's trumpet and the court's gasps.
// Everything goes through one gain into vn.audioOut (plus a small hall reverb).
// Nothing sounds until start() is called from vn.onStart.
import vn from '/sdk/vibenight.js';

let ac = null;
let out = null;     // our master gain → vn.audioOut
let bus = null;     // notes connect here: dry + reverb
let alive = true;
let musicOn = false;
let nextBar = 0;
let barNo = 0;
let noiseBuf = null;
const BEAT = 60 / 112;
const hz = m => 440 * Math.pow(2, (m - 69) / 12);

// ---- the minuet (after Petzold's Minuet in G, public domain) ----------------------
const NOTE = { C: 0, 'C#': 1, D: 2, 'D#': 3, E: 4, F: 5, 'F#': 6, G: 7, 'G#': 8, A: 9, 'A#': 10, B: 11 };
const toMidi = s => { const m = /^([A-G]#?)(\d)$/.exec(s); return 12 * (Number(m[2]) + 1) + NOTE[m[1]]; };
const BARS = [
  'D5:1 G4:.5 A4:.5 B4:.5 C5:.5', 'D5:1 G4:1 G4:1', 'E5:1 C5:.5 D5:.5 E5:.5 F#5:.5', 'G5:1 G4:1 G4:1',
  'C5:1 D5:.5 C5:.5 B4:.5 A4:.5', 'B4:1 C5:.5 B4:.5 A4:.5 G4:.5', 'F#4:1 G4:.5 A4:.5 B4:.5 G4:.5', 'A4:3',
  'D5:1 G4:.5 A4:.5 B4:.5 C5:.5', 'D5:1 G4:1 G4:1', 'E5:1 C5:.5 D5:.5 E5:.5 F#5:.5', 'G5:1 G4:1 G4:1',
  'C5:1 D5:.5 C5:.5 B4:.5 A4:.5', 'B4:1 C5:.5 B4:.5 A4:.5 G4:.5', 'A4:1 B4:.5 A4:.5 G4:.5 F#4:.5', 'G4:3',
  'B5:1 G5:.5 A5:.5 B5:.5 G5:.5', 'A5:1 D5:.5 E5:.5 F#5:.5 D5:.5', 'G5:1 E5:.5 F#5:.5 G5:.5 D5:.5', 'C#5:1 B4:.5 C#5:.5 A4:1',
  'A4:.5 B4:.5 C#5:.5 D5:.5 E5:.5 F#5:.5', 'G5:1 F#5:1 E5:1', 'F#5:1 A4:1 C#5:1', 'D5:3',
  'D5:1 G4:.5 F#4:.5 G4:1', 'E5:1 G4:.5 F#4:.5 G4:1', 'D5:1 C5:1 B4:1', 'A4:.5 G4:.5 F#4:.5 G4:.5 A4:1',
  'D4:.5 E4:.5 F#4:.5 G4:.5 A4:.5 B4:.5', 'C5:1 B4:1 A4:1', 'B4:.5 D5:.5 G4:1 F#4:1', 'G4:3',
].map(bar => {
  let beat = 0;
  return bar.split(' ').map(tok => {
    const [n, d] = tok.split(':');
    const ev = [beat, Number(d), toMidi(n)];
    beat += Number(d);
    return ev;
  });
});
// bass root (midi) and whether the chord is minor, per bar
const CHORDS = [
  [43, 0], [43, 0], [48, 0], [43, 0], [45, 1], [43, 0], [50, 0], [50, 0],
  [43, 0], [43, 0], [48, 0], [43, 0], [45, 1], [43, 0], [50, 0], [43, 0],
  [43, 0], [50, 0], [43, 0], [45, 0], [45, 0], [52, 1], [45, 0], [50, 0],
  [43, 0], [48, 0], [43, 0], [50, 0], [50, 0], [45, 1], [50, 0], [43, 0],
];

function impulse(sec) {
  const len = Math.floor(ac.sampleRate * sec);
  const buf = ac.createBuffer(2, len, ac.sampleRate);
  for (let c = 0; c < 2; c++) {
    const d = buf.getChannelData(c);
    for (let i = 0; i < len; i++) d[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / len, 3.2);
  }
  return buf;
}

export function start() {
  if (ac) return;
  ac = vn.audio();
  out = ac.createGain();
  out.gain.value = 0.85;
  out.connect(vn.audioOut);
  bus = ac.createGain();
  bus.connect(out);
  const verb = ac.createConvolver();
  verb.buffer = impulse(1.7);
  const wet = ac.createGain();
  wet.gain.value = 0.28;
  bus.connect(verb);
  verb.connect(wet).connect(out);
  noiseBuf = ac.createBuffer(1, ac.sampleRate, ac.sampleRate);
  const d = noiseBuf.getChannelData(0);
  for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
  // a projector's tab can suspend us; keep asking to resume (the SDK ignores this while muted)
  setInterval(() => { if (ac.state === 'suspended') ac.resume(); }, 1000);
  musicOn = true;
  nextBar = ac.currentTime + 0.25;
  setInterval(schedule, 100);
}

export function stop() {
  alive = false;
  musicOn = false;
  if (!ac) return;
  const t = ac.currentTime;
  out.gain.cancelScheduledValues(t);
  out.gain.setValueAtTime(out.gain.value, t);
  out.gain.linearRampToValueAtTime(0, t + 1.6);
}

function schedule() {
  if (!musicOn || !ac || ac.state !== 'running') return;
  // fell behind (a throttled tab): pick up from now instead of blurting the backlog
  if (nextBar < ac.currentTime - 0.2) nextBar = ac.currentTime + 0.05;
  while (nextBar < ac.currentTime + 0.6) {
    playBar(barNo, nextBar);
    nextBar += 3 * BEAT;
    barNo = (barNo + 1) % BARS.length;
  }
}

function playBar(b, t) {
  for (const [beat, dur, m] of BARS[b]) pluck(hz(m), t + beat * BEAT, Math.max(0.45, dur * BEAT * 1.7), 0.05);
  const [root, minor] = CHORDS[b];
  pluck(hz(root), t, BEAT * 2.6, 0.055, 0.55);
  const third = root + 12 + (minor ? 3 : 4), fifth = root + 19;
  for (const k of [1, 2]) {
    pluck(hz(third), t + k * BEAT, BEAT * 1.1, 0.02, 0.7);
    pluck(hz(fifth), t + k * BEAT + 0.012, BEAT * 1.1, 0.018, 0.7);
  }
}

// A quilled string: bright attack that darkens fast, with an octave "4-foot" stop.
function pluck(f, t, dur = 0.9, gain = 0.05, bright = 1) {
  if (!ac || !alive) return;
  const o1 = ac.createOscillator();
  o1.type = 'sawtooth';
  o1.frequency.value = f;
  const o2 = ac.createOscillator();
  o2.type = 'square';
  o2.frequency.value = f * 2.003;
  const g2 = ac.createGain();
  g2.gain.value = 0.28;
  const lp = ac.createBiquadFilter();
  lp.type = 'lowpass';
  lp.Q.value = 1.5;
  lp.frequency.setValueAtTime(Math.min(14000, f * 14 * bright), t);
  lp.frequency.exponentialRampToValueAtTime(Math.max(350, f * 2.2), t + 0.22);
  const g = ac.createGain();
  g.gain.setValueAtTime(0.0001, t);
  g.gain.linearRampToValueAtTime(gain, t + 0.003);
  g.gain.exponentialRampToValueAtTime(gain * 0.3, t + 0.09);
  g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
  o1.connect(lp);
  o2.connect(g2).connect(lp);
  lp.connect(g).connect(bus);
  o1.start(t);
  o2.start(t);
  o1.stop(t + dur + 0.05);
  o2.stop(t + dur + 0.05);
}

function trumpet(f, t, dur, gain = 0.05) {
  if (!ac || !alive) return;
  const o = ac.createOscillator();
  o.type = 'sawtooth';
  o.frequency.value = f;
  const lfo = ac.createOscillator();
  lfo.frequency.value = 5.5;
  const depth = ac.createGain();
  depth.gain.value = f * 0.006;
  lfo.connect(depth).connect(o.frequency);
  const lp = ac.createBiquadFilter();
  lp.type = 'lowpass';
  lp.frequency.setValueAtTime(900, t);
  lp.frequency.linearRampToValueAtTime(2600, t + 0.05);
  lp.frequency.linearRampToValueAtTime(1700, t + dur);
  const g = ac.createGain();
  g.gain.setValueAtTime(0.0001, t);
  g.gain.linearRampToValueAtTime(gain, t + 0.03);
  g.gain.setValueAtTime(gain * 0.85, t + Math.max(0.04, dur - 0.06));
  g.gain.exponentialRampToValueAtTime(0.0001, t + dur + 0.08);
  o.connect(lp).connect(g).connect(bus);
  o.start(t);
  lfo.start(t);
  o.stop(t + dur + 0.1);
  lfo.stop(t + dur + 0.1);
}

function noise(t, dur, { type = 'bandpass', from = 800, to = 800, q = 1, gain = 0.05, attack = 0.005 } = {}) {
  if (!ac || !alive) return;
  const src = ac.createBufferSource();
  src.buffer = noiseBuf;
  const f = ac.createBiquadFilter();
  f.type = type;
  f.Q.value = q;
  f.frequency.setValueAtTime(from, t);
  f.frequency.exponentialRampToValueAtTime(to, t + dur);
  const g = ac.createGain();
  g.gain.setValueAtTime(0.0001, t);
  g.gain.linearRampToValueAtTime(gain, t + attack);
  g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
  src.connect(f).connect(g).connect(bus);
  src.start(t, Math.random() * 0.5);
  src.stop(t + dur + 0.05);
}

function thud(t, gain = 0.4) {
  if (!ac || !alive) return;
  const o = ac.createOscillator();
  o.type = 'sine';
  o.frequency.setValueAtTime(150, t);
  o.frequency.exponentialRampToValueAtTime(48, t + 0.12);
  const g = ac.createGain();
  g.gain.setValueAtTime(gain, t);
  g.gain.exponentialRampToValueAtTime(0.0001, t + 0.16);
  o.connect(g).connect(bus);
  o.start(t);
  o.stop(t + 0.2);
  noise(t, 0.04, { from: 1400, to: 900, gain: gain * 0.25 });
}

const now = () => (ac ? ac.currentTime + 0.01 : 0);
let lastGesture = 0;

// ---- the court's sounds ---------------------------------------------------------------
/** The herald's staff on the parquet: three knocks before a guest. */
export function knocks() {
  if (!ac) return;
  const t = now();
  for (let k = 0; k < 3; k++) thud(t + k * 0.2, 0.32);
}

/** Announce a guest: 'noble' | 'royal' | 'scandal' | 'queen'. */
export function herald(kind) {
  if (!ac) return;
  const t = now();
  if (kind === 'scandal') {
    [76, 72, 69, 63].forEach((m, i) => pluck(hz(m), t + i * 0.11, 0.8, 0.05, 0.8));
    noise(t + 0.3, 0.7, { from: 400, to: 1800, q: 3, gain: 0.03, attack: 0.25 });   // a whispering "ooh"
  } else if (kind === 'queen') {
    const seq = [[72, 0.14], [72, 0.14], [72, 0.14], [79, 0.5], [76, 0.14], [79, 0.14], [84, 1.1]];
    let at = t;
    for (const [m, d] of seq) { trumpet(hz(m), at, d * 0.95, 0.055); trumpet(hz(m - 12), at, d * 0.95, 0.03); at += d; }
    for (let k = 0; k < 10; k++) thud(t + k * 0.09, 0.12 + k * 0.015);
  } else if (kind === 'royal') {
    [[67, 0.1], [72, 0.1], [76, 0.1], [79, 0.1], [84, 0.5]].reduce((at, [m, d]) => { trumpet(hz(m), at, d, 0.05); return at + d; }, t);
  } else {
    [[67, 0.11], [72, 0.11], [76, 0.11], [79, 0.42]].reduce((at, [m, d]) => { trumpet(hz(m), at, d, 0.045); return at + d; }, t);
  }
}

/** A courtier's gesture, as they do it (rate-limited for a crowded room). */
export function gesture(a) {
  if (!ac) return;
  const p = performance.now();
  if (p - lastGesture < 70) return;
  lastGesture = p;
  const t = now();
  if (a === 'curtsy') [79, 76, 72, 67].forEach((m, i) => pluck(hz(m), t + i * 0.035, 0.5, 0.022, 0.9));
  else if (a === 'fan') for (let i = 0; i < 3; i++) noise(t + i * 0.07, 0.06, { type: 'highpass', from: 2500, to: 3500, gain: 0.05 });
  else if (a === 'snub') {
    noise(t, 0.16, { from: 900, to: 300, q: 2, gain: 0.06 });
    pluck(hz(55), t, 0.3, 0.04, 0.6);
  }
}

export function gracious(first = false) {
  if (!ac) return;
  const t = now();
  [67, 71, 74, 79, 83].forEach((m, i) => pluck(hz(m), t + i * 0.05, 0.9, 0.04));
  if (first) for (let i = 0; i < 7; i++) pluck(hz(i % 2 ? 88 : 86), t + 0.3 + i * 0.045, 0.25, 0.025, 1.2);
}

export function fauxPas() {
  if (!ac) return;
  const t = now();
  [61, 62, 66, 67].forEach(m => pluck(hz(m), t, 1.1, 0.04, 0.7));
  noise(t + 0.05, 0.6, { from: 500, to: 2400, q: 2, gain: 0.07, attack: 0.08 });   // the court gasps
  thud(t + 0.02, 0.25);
}

export function applause(sec = 1.4, gain = 0.05) {
  if (!ac) return;
  const t = now();
  const n = Math.round(sec * 26);
  for (let i = 0; i < n; i++) {
    const at = t + Math.random() * sec;
    noise(at, 0.035, { from: 1500 + Math.random() * 1500, to: 1200, q: 1.2, gain: gain * (0.5 + Math.random() * 0.5), attack: 0.002 });
  }
}

export function sparkle() {
  if (!ac) return;
  const p = performance.now();
  if (p - lastGesture < 50) return;
  lastGesture = p;
  const scale = [79, 81, 83, 86, 88, 91, 93];
  pluck(hz(scale[Math.floor(Math.random() * scale.length)]), now(), 0.6, 0.025, 1.2);
}

export function scandalSting() {
  if (!ac) return;
  const t = now();
  [63, 66, 70].forEach(m => pluck(hz(m), t, 1.0, 0.035, 0.8));
  noise(t, 0.5, { from: 300, to: 1500, q: 4, gain: 0.04, attack: 0.2 });
}

export function crown() {
  if (!ac) return;
  const t = now();
  [55, 67, 71, 74, 79, 83, 86, 91].forEach((m, i) => pluck(hz(m), t + i * 0.06, 2.2, 0.045));
  [[79, 0.16], [84, 0.16], [88, 0.16], [91, 0.9]].reduce((at, [m, d]) => { trumpet(hz(m), at, d, 0.04); return at + d; }, t + 0.5);
  applause(3, 0.06);
}

export function doorsOpen() {
  if (!ac) return;
  noise(now(), 0.5, { from: 300, to: 120, q: 0.8, gain: 0.03, attack: 0.1 });
}
