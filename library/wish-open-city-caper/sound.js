// Caper City: sound. A little funk groove, a wailing (bumbling) siren, the
// ice-cream truck's jingle, and cartoon sound effects. Everything goes through
// one bus into vn.audioOut, and only after vn.onStart.

export function createSound(vn) {
  let ac = null, bus = null, music = null, noise = null;
  let on = false;
  let step = 0, nextAt = 0, resumeT = 0;
  let siren = null;
  let chase = 0, jingle = false, heat = 0;
  const last = new Map();

  const BPM = 112, SIX = 60 / BPM / 4;
  const ROOTS = [33, 33, 29, 31];                       // A, A, F, G (MIDI) per bar
  const CHORDS = [[57, 60, 64], [57, 60, 64], [53, 57, 60], [55, 59, 62]];
  const BASS = [0, null, null, 12, null, 0, null, 7, 0, null, 12, null, 10, null, 7, null];
  const JINGLE = [76, 79, 81, 79, 76, 72, 74, 76, 74, 72, 69, 72, 74, 76, 79, null];
  const mtof = m => 440 * 2 ** ((m - 69) / 12);

  function init() {
    if (ac) return;
    ac = vn.audio();
    bus = ac.createGain();
    bus.gain.value = 0.9;
    bus.connect(vn.audioOut);
    music = ac.createGain();
    music.gain.value = 0.55;
    music.connect(bus);
    noise = ac.createBuffer(1, ac.sampleRate, ac.sampleRate);
    const d = noise.getChannelData(0);
    for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
    // the siren: one wailing voice, louder the more cops are chasing
    const osc = ac.createOscillator();
    osc.type = 'triangle';
    osc.frequency.value = 820;
    const lfo = ac.createOscillator();
    lfo.frequency.value = 0.9;
    const depth = ac.createGain();
    depth.gain.value = 260;
    lfo.connect(depth).connect(osc.frequency);
    const g = ac.createGain();
    g.gain.value = 0;
    osc.connect(g).connect(bus);
    osc.start();
    lfo.start();
    siren = { osc, g };
  }

  const ok = (key, gap) => {
    if (!on || !ac) return false;
    const t = ac.currentTime;
    if ((last.get(key) ?? -1) > t - gap) return false;
    last.set(key, t);
    return true;
  };

  function tone(type, f0, f1, dur, gain, at = 0, dest = bus, filter = null) {
    const t = ac.currentTime + at;
    const o = ac.createOscillator();
    o.type = type;
    o.frequency.setValueAtTime(f0, t);
    if (f1 && f1 !== f0) o.frequency.exponentialRampToValueAtTime(f1, t + dur);
    const g = ac.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(gain, t + 0.01);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    let src = o;
    if (filter) {
      const f = ac.createBiquadFilter();
      f.type = 'lowpass';
      f.frequency.value = filter;
      o.connect(f);
      src = f;
    }
    src.connect(g).connect(dest);
    o.start(t);
    o.stop(t + dur + 0.05);
    return o;
  }
  function hiss(type, freq, dur, gain, at = 0, dest = bus, q = 1, f1 = null) {
    const t = ac.currentTime + at;
    const s = ac.createBufferSource();
    s.buffer = noise;
    s.playbackRate.value = 0.8 + Math.random() * 0.4;
    const f = ac.createBiquadFilter();
    f.type = type;
    f.frequency.setValueAtTime(freq, t);
    if (f1) f.frequency.exponentialRampToValueAtTime(f1, t + dur);
    f.Q.value = q;
    const g = ac.createGain();
    g.gain.setValueAtTime(gain, t);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    s.connect(f).connect(g).connect(dest);
    s.start(t, Math.random() * 0.5);
    s.stop(t + dur + 0.05);
  }

  // ---- the groove --------------------------------------------------------------------
  function schedule() {
    const now = ac.currentTime;
    if (nextAt < now - 0.3) nextAt = now + 0.05;   // after a mute or a stall: don't burst
    while (nextAt < now + 0.25) {
      playStep(step, nextAt - now);
      step = (step + 1) % 64;
      nextAt += SIX;
    }
  }
  function playStep(s, at) {
    const bar = Math.floor(s / 16), i = s % 16;
    const root = ROOTS[bar];
    const b = BASS[i];
    if (b !== null) {
      const t = ac.currentTime + at;
      const o = ac.createOscillator();
      o.type = 'sawtooth';
      o.frequency.value = mtof(root + b);
      const f = ac.createBiquadFilter();
      f.type = 'lowpass';
      f.Q.value = 6;
      f.frequency.setValueAtTime(1100, t);
      f.frequency.exponentialRampToValueAtTime(220, t + 0.16);
      const g = ac.createGain();
      g.gain.setValueAtTime(0.0001, t);
      g.gain.exponentialRampToValueAtTime(0.2, t + 0.008);
      g.gain.exponentialRampToValueAtTime(0.0001, t + 0.2);
      o.connect(f).connect(g).connect(music);
      o.start(t);
      o.stop(t + 0.25);
    }
    if (i === 0 || i === 8 || (bar === 3 && i === 11)) {   // kick
      tone('sine', 140, 42, 0.16, 0.5, at, music);
    }
    if (i === 4 || i === 12) hiss('bandpass', 1700, 0.13, 0.22, at, music, 0.8);   // clap
    const hats = chase > 0 || heat > 2 ? 1 : 2;
    if (i % hats === 0) hiss('highpass', 7500, 0.03, i % 4 === 2 ? 0.07 : 0.04, at, music);
    if (i === 6 || i === 14) {   // a little chord stab on the offbeat
      for (const m of CHORDS[bar]) tone('square', mtof(m), null, 0.09, 0.018, at, music, 1800);
    }
    if (jingle && i % 2 === 0) {
      const m = JINGLE[((bar % 2) * 16 + i) / 2 % 16];
      if (m) tone('triangle', mtof(m), null, 0.2, 0.07, at, music);
    }
  }

  return {
    start() {
      init();
      on = true;
      bus.gain.cancelScheduledValues(ac.currentTime);
      bus.gain.setTargetAtTime(0.9, ac.currentTime, 0.05);
      nextAt = ac.currentTime + 0.08;
      step = 0;
    },
    stop() {
      on = false;
      if (!ac) return;
      bus.gain.setTargetAtTime(0, ac.currentTime, 0.4);
    },
    tick(dt) {
      if (!ac) return;
      // keep nudging the context awake while something has it suspended
      resumeT -= dt;
      if (resumeT <= 0) {
        resumeT = 1;
        if (ac.state === 'suspended') ac.resume().catch(() => {});
      }
      if (!on) return;
      schedule();
      siren.g.gain.setTargetAtTime(Math.min(0.045, chase * 0.016), ac.currentTime, 0.3);
    },
    set chase(n) { chase = n; },
    set jingle(v) { jingle = v; },
    set heat(v) { heat = v; },

    honk(i) {
      if (!ok('honk' + i, 0.25)) return;
      const f = 260 + (i % 7) * 34;
      tone('square', f, f * 0.98, 0.24, 0.06, 0, bus, 1600);
      tone('square', f * 1.26, f * 1.24, 0.24, 0.05, 0, bus, 1600);
    },
    boost() {
      if (!ok('boost', 0.12)) return;
      hiss('bandpass', 300, 0.45, 0.16, 0, bus, 1.4, 2600);
      tone('sawtooth', 90, 260, 0.35, 0.04, 0, bus, 900);
    },
    bonk(k = 1) {
      if (!ok('bonk', 0.07)) return;
      tone('square', 420, 180, 0.09, 0.05 * k, 0, bus, 1400);
      tone('sine', 120, 45, 0.18, 0.18 * k);
    },
    smash(kind) {
      if (!ok('smash', 0.05)) return;
      hiss('highpass', kind === 'fruit' ? 900 : 2200, 0.22, 0.14);
      if (kind === 'fruit') for (let k = 0; k < 3; k++) tone('sine', 700 - k * 120, 200, 0.08, 0.06, k * 0.04);
      else if (kind === 'hydrant') hiss('lowpass', 900, 0.8, 0.08);
      else tone('triangle', 520, 300, 0.1, 0.05);
    },
    coin() {
      if (!ok('coin', 0.06)) return;
      tone('square', 988, null, 0.06, 0.035, 0, bus, 4000);
      tone('square', 1319, null, 0.16, 0.035, 0.06, bus, 4000);
    },
    fanfare() {
      if (!ok('fanfare', 0.3)) return;
      [523, 659, 784, 1047].forEach((f, k) => tone('square', f, null, k === 3 ? 0.5 : 0.12, 0.06, k * 0.09, bus, 3000));
      [659, 784, 1047, 1319].forEach((f, k) => tone('triangle', f, null, k === 3 ? 0.5 : 0.12, 0.05, k * 0.09));
      for (let k = 0; k < 6; k++) tone('square', 1568 + k * 120, null, 0.05, 0.02, 0.45 + k * 0.05, bus, 5000);
    },
    busted() {
      if (!ok('busted', 0.5)) return;
      [196, 185, 175, 165].forEach((f, k) => {
        const o = tone('sawtooth', f, k === 3 ? f * 0.96 : null, k === 3 ? 0.8 : 0.26, 0.07, k * 0.28, bus, 1300);
        if (k === 3) {
          const l = ac.createOscillator();
          const d = ac.createGain();
          l.frequency.value = 7;
          d.gain.value = 5;
          l.connect(d).connect(o.frequency);
          l.start(ac.currentTime + 0.84);
          l.stop(ac.currentTime + 1.7);
        }
      });
    },
    jump() {
      if (!ok('jump', 0.1)) return;
      tone('sine', 220, 760, 0.28, 0.09);
    },
    land() {
      if (!ok('land', 0.08)) return;
      tone('sine', 100, 40, 0.18, 0.2);
      hiss('lowpass', 500, 0.2, 0.1);
    },
    eek() {
      if (!ok('eek', 0.18)) return;
      const f = 1300 + Math.random() * 500;
      tone('sine', f, f * 1.4, 0.09, 0.025);
    },
    splash() {
      if (!ok('splash', 0.25)) return;
      hiss('lowpass', 1200, 0.35, 0.12, 0, bus, 1, 300);
    },
    steal() {
      if (!ok('steal', 0.15)) return;
      tone('sawtooth', 300, 1400, 0.14, 0.05, 0, bus, 2500);
      tone('square', 1319, null, 0.1, 0.03, 0.12, bus, 4000);
    },
    stun() {
      if (!ok('stun', 0.15)) return;
      tone('triangle', 900, 300, 0.3, 0.05);
      tone('triangle', 950, 320, 0.3, 0.04, 0.05);
    },
    go() {
      if (!ok('go', 0.5)) return;
      [[440, 554, 659], [523, 659, 784]].forEach((ch, k) => ch.forEach(f => tone('square', f, null, k ? 0.5 : 0.18, 0.04, k * 0.2, bus, 2600)));
    },
    tick10() {
      if (!ok('tick10', 0.5)) return;
      tone('square', 880, null, 0.06, 0.04, 0, bus, 3000);
    },
    firework() {
      if (!ok('firework', 0.12)) return;
      tone('sine', 300, 1200, 0.3, 0.02);
      hiss('lowpass', 2000, 0.5, 0.08, 0.3, bus, 1, 200);
    },
    sunrise() {
      if (!ok('sunrise', 1)) return;
      [[57, 61, 64], [62, 66, 69], [64, 68, 71], [69, 73, 76]].forEach((ch, k) =>
        ch.forEach(m => tone('triangle', mtof(m), null, k === 3 ? 1.4 : 0.3, 0.05, k * 0.25)));
    },
  };
}
