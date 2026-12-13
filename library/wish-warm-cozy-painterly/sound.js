// Fireside sound: a crackling fire, a little wind in the pines, and soft chimes when
// someone's word is told. Everything goes through vn.audioOut.
let vn = null, ac = null, out = null, noise = null;
let on = false, crackleTimer = null, resumeTimer = null;
const rnd = (a, b) => a + Math.random() * (b - a);
// a warm pentatonic, so any two players' chimes sound nice together
const SCALE = [0, 2, 4, 7, 9, 12, 14, 16, 19, 21, 24];

export function start(sdk) {
  if (on) return;
  vn = sdk;
  try {
    ac = vn.audio();
    out = ac.createGain();
    out.gain.value = 0;
    out.connect(vn.audioOut);
    out.gain.linearRampToValueAtTime(0.85, ac.currentTime + 2.5);
    const len = ac.sampleRate * 2;
    noise = ac.createBuffer(1, len, ac.sampleRate);
    const d = noise.getChannelData(0);
    for (let i = 0; i < len; i++) d[i] = Math.random() * 2 - 1;
    // the fire's low roar
    const bed = ac.createBufferSource(); bed.buffer = noise; bed.loop = true;
    const lp = ac.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = 420;
    const bg = ac.createGain(); bg.gain.value = 0.11;
    bed.connect(lp).connect(bg).connect(out); bed.start();
    // wind through the pines, slowly swelling
    const wind = ac.createBufferSource(); wind.buffer = noise; wind.loop = true; wind.playbackRate.value = 0.5;
    const bp = ac.createBiquadFilter(); bp.type = 'bandpass'; bp.frequency.value = 520; bp.Q.value = 0.7;
    const wg = ac.createGain(); wg.gain.value = 0.025;
    const lfo = ac.createOscillator(); lfo.frequency.value = 0.07;
    const lg = ac.createGain(); lg.gain.value = 0.02;
    lfo.connect(lg).connect(wg.gain); lfo.start();
    const lfo2 = ac.createOscillator(); lfo2.frequency.value = 0.045;
    const lg2 = ac.createGain(); lg2.gain.value = 260;
    lfo2.connect(lg2).connect(bp.frequency); lfo2.start();
    wind.connect(bp).connect(wg).connect(out); wind.start();
    on = true;
    const loop = () => {
      if (!on) return;
      crackle(Math.random() < 0.12);
      if (Math.random() < 0.3) setTimeout(() => crackle(false), rnd(15, 60));
      crackleTimer = setTimeout(loop, rnd(40, 260));
    };
    loop();
    // a suspended context (autoplay rules, a mute that's been lifted) gets nudged every second
    resumeTimer = setInterval(() => { if (ac && ac.state === 'suspended') ac.resume(); }, 1000);
  } catch (e) {
    console.warn('sound unavailable', e);
    on = false;
  }
}

export function stop() {
  if (!ac || !out) return;
  on = false;
  clearTimeout(crackleTimer);
  out.gain.cancelScheduledValues(ac.currentTime);
  out.gain.setValueAtTime(out.gain.value, ac.currentTime);
  out.gain.linearRampToValueAtTime(0, ac.currentTime + 2);
}

function crackle(big) {
  if (!on) return;
  const now = ac.currentTime;
  const s = ac.createBufferSource(); s.buffer = noise;
  const bp = ac.createBiquadFilter(); bp.type = 'bandpass';
  bp.frequency.value = big ? rnd(600, 1400) : rnd(1800, 5200); bp.Q.value = big ? 1.2 : 2.5;
  const g = ac.createGain();
  const dur = big ? rnd(0.04, 0.09) : rnd(0.006, 0.03);
  g.gain.setValueAtTime(big ? rnd(0.25, 0.45) : rnd(0.05, 0.22), now);
  g.gain.exponentialRampToValueAtTime(0.001, now + dur);
  s.connect(bp).connect(g).connect(out);
  s.start(now, Math.random() * 1.8, dur + 0.02);
}

function bell(freq, when = 0, gain = 0.06, len = 1.6) {
  if (!on) return;
  const t = ac.currentTime + when;
  for (const [mult, g0] of [[1, 1], [2.01, 0.35], [3.98, 0.12]]) {
    const o = ac.createOscillator(); o.type = 'sine'; o.frequency.value = freq * mult;
    const g = ac.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(gain * g0, t + 0.01);
    g.gain.exponentialRampToValueAtTime(0.0001, t + len / mult);
    o.connect(g).connect(out);
    o.start(t); o.stop(t + len + 0.1);
  }
}
const note = n => 220 * 2 ** (n / 12);

/** A soft chime when someone's word is told; each seat has its own note. */
export function chime(seat = 0) { bell(note(12 + SCALE[seat % SCALE.length]), 0, 0.05); }
/** A tiny tick when a phone picks a word. */
export function tick() { bell(note(31 + SCALE[(Math.random() * 5) | 0]), 0, 0.018, 0.4); }
/** A music-box flourish for a new chapter. */
export function chapter() { [0, 4, 7, 12, 16].forEach((n, i) => bell(note(12 + n), i * 0.16, 0.05, 2.2)); }
/** A shimmer for a shooting star. */
export function star() {
  if (!on) return;
  const t = ac.currentTime;
  const o = ac.createOscillator(); o.type = 'sine';
  o.frequency.setValueAtTime(rnd(1900, 2600), t);
  o.frequency.exponentialRampToValueAtTime(rnd(700, 1000), t + 0.9);
  const g = ac.createGain();
  g.gain.setValueAtTime(0.0001, t);
  g.gain.exponentialRampToValueAtTime(0.012, t + 0.08);
  g.gain.exponentialRampToValueAtTime(0.0001, t + 0.9);
  o.connect(g).connect(out); o.start(t); o.stop(t + 1);
}
/** A log landing in the fire. */
export function thump() {
  if (!on) return;
  vn.tone(rnd(70, 95), 0.25, { type: 'sine', gain: 0.18, slide: 45 });
  for (let i = 0; i < 5; i++) setTimeout(() => crackle(i === 0), i * rnd(30, 90));
}
/** The end: a warm, slow chord. */
export function finale() {
  if (!on) return;
  const t = ac.currentTime;
  for (const n of [0, 7, 12, 16, 19]) {
    for (const det of [-4, 4]) {
      const o = ac.createOscillator(); o.type = 'triangle'; o.frequency.value = note(n); o.detune.value = det;
      const g = ac.createGain();
      g.gain.setValueAtTime(0.0001, t);
      g.gain.linearRampToValueAtTime(0.022, t + 1.6);
      g.gain.linearRampToValueAtTime(0.0001, t + 7);
      o.connect(g).connect(out); o.start(t); o.stop(t + 7.2);
    }
  }
  [12, 16, 19, 24].forEach((n, i) => bell(note(12 + n), 0.4 + i * 0.35, 0.05, 2.6));
}
