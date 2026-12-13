// Sound for the garden: a breeze, a soft pad that brightens with spring,
// birdsong, a rising chime for every bloom, and a big swell when spring arrives.
// Everything goes through vn.audioOut.

export function makeSound(vn) {
  let ac = null, out = null, wet = null, noise = null;
  let windGain, windFilter, padGain, padFilter;
  let lastChime = 0, step = 0, lastStepAt = 0, nextChirp = 0;
  // F major pentatonic, two and a half octaves up from F4
  const SCALE = [0, 2, 4, 7, 9];
  const F4 = 349.23;
  const note = i => F4 * 2 ** ((Math.floor(i / 5) * 12 + SCALE[((i % 5) + 5) % 5]) / 12);

  function start() {
    if (ac) return;
    try {
      ac = vn.audio();
      out = ac.createGain();
      out.gain.value = 0;
      out.connect(vn.audioOut);
      out.gain.setTargetAtTime(0.85, ac.currentTime, 0.8);
      // keep nudging the context awake (autoplay rules, a muted projector coming back)
      setInterval(() => { if (ac.state === 'suspended') ac.resume(); }, 1000);

      // a soft echo for the bells
      wet = ac.createGain(); wet.gain.value = 0.28;
      const delay = ac.createDelay(1); delay.delayTime.value = 0.27;
      const fb = ac.createGain(); fb.gain.value = 0.33;
      const damp = ac.createBiquadFilter(); damp.type = 'lowpass'; damp.frequency.value = 2600;
      wet.connect(delay); delay.connect(damp).connect(fb).connect(delay); damp.connect(out);

      const len = ac.sampleRate * 2;
      noise = ac.createBuffer(1, len, ac.sampleRate);
      const d = noise.getChannelData(0);
      for (let i = 0; i < len; i++) d[i] = Math.random() * 2 - 1;

      // breeze
      const src = ac.createBufferSource(); src.buffer = noise; src.loop = true;
      windFilter = ac.createBiquadFilter(); windFilter.type = 'bandpass'; windFilter.frequency.value = 500; windFilter.Q.value = 0.7;
      windGain = ac.createGain(); windGain.gain.value = 0;
      src.connect(windFilter).connect(windGain).connect(out);
      src.start();

      // pad: F, C, A, E, gently detuned
      padFilter = ac.createBiquadFilter(); padFilter.type = 'lowpass'; padFilter.frequency.value = 500; padFilter.Q.value = 0.5;
      padGain = ac.createGain(); padGain.gain.value = 0;
      padFilter.connect(padGain).connect(out);
      for (const [f, det] of [[174.61, -4], [261.63, 3], [440, -2], [659.25, 5]]) {
        const o = ac.createOscillator(); o.type = 'triangle'; o.frequency.value = f; o.detune.value = det;
        const g = ac.createGain(); g.gain.value = f > 600 ? 0.25 : 0.5;
        o.connect(g).connect(padFilter); o.start();
      }
      padGain.gain.setTargetAtTime(0.05, ac.currentTime + 0.5, 2);
    } catch (e) {
      console.warn('garden sound unavailable', e);
      ac = null;
    }
  }

  const now = () => ac.currentTime;

  function bell(freq, t, gain = 0.1, dur = 1.6) {
    const g = ac.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(gain, t + 0.006);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    g.connect(out); g.connect(wet);
    for (const [mul, amp, type] of [[1, 1, 'sine'], [2.004, 0.28, 'sine'], [3.01, 0.08, 'triangle']]) {
      const o = ac.createOscillator(); o.type = type; o.frequency.value = freq * mul;
      const a = ac.createGain(); a.gain.value = amp;
      o.connect(a).connect(g);
      o.start(t); o.stop(t + dur + 0.05);
    }
  }

  function puff(t, gain = 0.05, from = 900, to = 4200, dur = 0.22) {
    const s = ac.createBufferSource(); s.buffer = noise;
    const f = ac.createBiquadFilter(); f.type = 'bandpass'; f.Q.value = 1.2;
    f.frequency.setValueAtTime(from, t); f.frequency.exponentialRampToValueAtTime(to, t + dur);
    const g = ac.createGain();
    g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(gain, t + 0.03); g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    s.connect(f).connect(g).connect(out);
    s.start(t, Math.random(), dur + 0.05);
  }

  function chirp(t, gain = 0.035) {
    const base = 2600 + Math.random() * 1400;
    const n = 2 + (Math.random() * 3 | 0);
    for (let i = 0; i < n; i++) {
      const t0 = t + i * (0.09 + Math.random() * 0.05);
      const o = ac.createOscillator(); o.type = 'sine';
      o.frequency.setValueAtTime(base, t0);
      o.frequency.exponentialRampToValueAtTime(base * (1.35 + Math.random() * 0.2), t0 + 0.035);
      o.frequency.exponentialRampToValueAtTime(base * 0.9, t0 + 0.07);
      const g = ac.createGain();
      g.gain.setValueAtTime(0.0001, t0); g.gain.exponentialRampToValueAtTime(gain, t0 + 0.01); g.gain.exponentialRampToValueAtTime(0.0001, t0 + 0.08);
      o.connect(g).connect(out); g.connect(wet);
      o.start(t0); o.stop(t0 + 0.1);
    }
  }

  function synth(type, f0, f1, dur, gain, { t = now(), lp = 3000, vib = 0 } = {}) {
    const o = ac.createOscillator(); o.type = type;
    o.frequency.setValueAtTime(f0, t); o.frequency.exponentialRampToValueAtTime(f1, t + dur);
    if (vib) {
      const l = ac.createOscillator(); l.frequency.value = vib;
      const lg = ac.createGain(); lg.gain.value = f0 * 0.06;
      l.connect(lg).connect(o.frequency); l.start(t); l.stop(t + dur + 0.05);
    }
    const f = ac.createBiquadFilter(); f.type = 'lowpass'; f.frequency.value = lp;
    const g = ac.createGain();
    g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(gain, t + 0.015); g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    o.connect(f).connect(g).connect(out);
    o.start(t); o.stop(t + dur + 0.05);
  }

  return {
    start,
    get on() { return !!ac; },

    /** Every frame: how windy it is (0..~2) and how springy (0..1). */
    update(wind, season, dt) {
      if (!ac) return;
      const t = now();
      windGain.gain.setTargetAtTime(0.018 + Math.min(1.5, Math.abs(wind)) * 0.035, t, 0.25);
      windFilter.frequency.setTargetAtTime(380 + Math.abs(wind) * 500, t, 0.3);
      padFilter.frequency.setTargetAtTime(420 + season * 1700, t, 0.8);
      padGain.gain.setTargetAtTime(0.03 + season * 0.035, t, 1.2);
      // birdsong: rare at dawn, busy in spring
      if (t > nextChirp) {
        if (nextChirp) chirp(t + 0.02, 0.02 + season * 0.025);
        nextChirp = t + (2.5 + Math.random() * 5) / (0.4 + season * 3);
      }
    },

    /** A bloom: each one a step up the scale, so a flurry plays a rising run. */
    chime(big = false) {
      if (!ac) return;
      const t = now();
      if (t - lastChime < 0.055) return;
      if (t - lastStepAt > 2.8) step = 2 + (Math.random() * 3 | 0);
      lastChime = t; lastStepAt = t;
      const i = step++;
      if (step > 14) step = 7;
      bell(note(i), t, big ? 0.11 : 0.085);
      if (big) bell(note(i + 2), t + 0.07, 0.05);
      puff(t, 0.035);
    },

    /** A re-bloom of a flower that's already open: a softer sparkle. */
    sparkle() {
      if (!ac) return;
      const t = now();
      if (t - lastChime < 0.055) return;
      lastChime = t;
      bell(note(10 + (Math.random() * 5 | 0)), t, 0.05, 1.1);
    },

    /** Spring arrives: a warm chord swell, a run up the scale and a burst of birdsong. */
    spring() {
      if (!ac) return;
      const t = now();
      const sw = ac.createGain();
      sw.gain.setValueAtTime(0.0001, t);
      sw.gain.exponentialRampToValueAtTime(0.06, t + 0.5);
      sw.gain.exponentialRampToValueAtTime(0.0001, t + 4.5);
      const lp = ac.createBiquadFilter(); lp.type = 'lowpass'; lp.Q.value = 2;
      lp.frequency.setValueAtTime(300, t); lp.frequency.exponentialRampToValueAtTime(3200, t + 1.2); lp.frequency.exponentialRampToValueAtTime(900, t + 4.5);
      lp.connect(sw).connect(out); sw.connect(wet);
      for (const f of [87.31, 174.61, 261.63, 349.23, 440, 523.25, 783.99]) {
        for (const det of [-7, 7]) {
          const o = ac.createOscillator(); o.type = 'sawtooth'; o.frequency.value = f; o.detune.value = det;
          const g = ac.createGain(); g.gain.value = f < 100 ? 0.5 : 0.22;
          o.connect(g).connect(lp); o.start(t); o.stop(t + 4.6);
        }
      }
      for (let i = 0; i < 12; i++) bell(note(i + 2), t + 0.05 + i * 0.065, 0.06, 1.4);
      puff(t, 0.09, 300, 5000, 0.9);
      for (let i = 0; i < 7; i++) chirp(t + 0.6 + Math.random() * 2.5, 0.035);
      lastChime = t + 0.8;
      step = 7;
    },

    giggle() {
      if (!ac) return;
      const t = now();
      for (let i = 0; i < 5; i++) synth('triangle', 1250 - i * 40, 950 - i * 40, 0.07, 0.04, { t: t + i * 0.085, vib: 30 });
    },
    eek() { if (ac) synth('sine', 1500, 1900, 0.35, 0.04, { vib: 22 }); },
    boing() { if (ac) synth('sine', 180, 720, 0.4, 0.07, { vib: 9 }); },
    hmph() {
      if (!ac) return;
      synth('sawtooth', 240, 150, 0.28, 0.05, { lp: 700 });
      synth('sawtooth', 180, 120, 0.22, 0.04, { t: now() + 0.16, lp: 600 });
    },
    brr() {
      if (!ac) return;
      const t = now();
      puff(t, 0.06, 5000, 1200, 0.8);
      for (let i = 0; i < 4; i++) bell(2600 - i * 260, t + i * 0.09, 0.03, 0.6);
    },

    fadeOut() { if (ac) out.gain.setTargetAtTime(0, now(), 0.6); },
  };
}
