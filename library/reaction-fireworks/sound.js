// Synthesised fireworks sound: whooshes, booms, crackles, and a flourish per
// firework type. Everything goes through one compressor, and a voice cap keeps
// a finale from turning into mush (or clipping).

const pick = a => a[(Math.random() * a.length) | 0];

// A buffer of sparse, decaying clicks: the crackle of glitter stars.
function crackleBuffer(ac, seconds) {
  const sr = ac.sampleRate;
  const n = Math.floor(sr * seconds);
  const buf = ac.createBuffer(1, n, sr);
  const d = buf.getChannelData(0);
  let i = Math.floor(sr * 0.01);
  while (i < n) {
    const f = i / n;
    const len = Math.floor(sr * (0.0015 + Math.random() * 0.005));
    const amp = (0.3 + Math.random() * 0.7) * (1 - f * 0.7);
    for (let j = 0; j < len && i + j < n; j++) d[i + j] += (Math.random() * 2 - 1) * amp * (1 - j / len);
    i += Math.floor(sr * (0.004 + Math.random() * 0.028 * (1 + f * 3)));   // sparser as it dies out
  }
  return buf;
}

export function createSound(vn) {
  const ac = vn.audio();
  const out = ac.createGain();
  out.gain.value = 0.55;
  const comp = ac.createDynamicsCompressor();
  comp.threshold.value = -20;
  comp.knee.value = 10;
  comp.ratio.value = 6;
  comp.attack.value = 0.002;
  comp.release.value = 0.3;
  out.connect(comp).connect(ac.destination);

  const sr = ac.sampleRate;
  const noise = ac.createBuffer(1, Math.floor(sr * 2), sr);
  const nd = noise.getChannelData(0);
  for (let i = 0; i < nd.length; i++) nd[i] = Math.random() * 2 - 1;
  const crackles = [0, 1, 2].map(() => crackleBuffer(ac, 1.6));

  // Voice cap: each sound event claims a slot until it ends. Low-priority
  // sounds (whooshes, whirrs) give way first.
  const CAP = 12;
  let ends = [];
  let on = true;
  function claim(dur, prio) {
    if (!on) return false;
    if (ac.state !== 'running') { ac.resume().catch(() => {}); return false; }
    const now = ac.currentTime;
    ends = ends.filter(e => e > now);
    if (ends.length >= CAP - prio * 3) return false;
    ends.push(now + dur);
    return true;
  }

  function dest(pan) {
    const p = ac.createStereoPanner();
    p.pan.value = Math.max(-1, Math.min(1, pan));
    p.connect(out);
    return p;
  }
  function noiseSrc(t, dur) {
    const s = ac.createBufferSource();
    s.buffer = noise;
    s.loop = true;
    s.start(t, Math.random() * 1.5);
    s.stop(t + dur + 0.05);
    return s;
  }
  function filter(type, freq, q = 1) {
    const f = ac.createBiquadFilter();
    f.type = type;
    f.frequency.value = freq;
    f.Q.value = q;
    return f;
  }
  function env(g, t, peak, attack, dur) {
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(peak, t + attack);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    return g;
  }
  function osc(type, f0, f1, t, dur, peak, to, attack = 0.01) {
    const o = ac.createOscillator();
    o.type = type;
    o.frequency.setValueAtTime(f0, t);
    if (f1 !== f0) o.frequency.exponentialRampToValueAtTime(f1, t + dur);
    const g = env(ac.createGain(), t, peak, attack, dur);
    o.connect(g).connect(to);
    o.start(t);
    o.stop(t + dur + 0.05);
    return o;
  }
  function lfo(rate, depth, param, t, dur) {
    const o = ac.createOscillator();
    o.frequency.value = rate;
    const g = ac.createGain();
    g.gain.value = depth;
    o.connect(g).connect(param);
    o.start(t);
    o.stop(t + dur + 0.05);
  }

  return {
    // rocket lifting off: band-passed noise sweeping up
    whoosh(pan, dur) {
      if (!claim(dur, 2)) return;
      const t = ac.currentTime, to = dest(pan);
      const bp = filter('bandpass', 350, 1.4);
      bp.frequency.setValueAtTime(350, t);
      bp.frequency.exponentialRampToValueAtTime(2600, t + dur);
      const g = ac.createGain();
      g.gain.setValueAtTime(0.0001, t);
      g.gain.exponentialRampToValueAtTime(0.2, t + 0.1);
      g.gain.exponentialRampToValueAtTime(0.06, t + dur * 0.75);
      g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
      noiseSrc(t, dur).connect(bp).connect(g).connect(to);
    },

    // the shell bursting: a crack, a low thump and a falling rumble
    boom(pan, size = 1, { delay = 0.05, low = 1 } = {}) {
      const dur = 1.1 + 0.6 * Math.min(1.5, size);
      if (!claim(dur, 0)) return;
      const t = ac.currentTime + delay, to = dest(pan);
      const lp = filter('lowpass', 2200 * low, 0.7);
      lp.frequency.setValueAtTime(2200 * low, t);
      lp.frequency.exponentialRampToValueAtTime(110 * low, t + dur * 0.8);
      noiseSrc(t, dur).connect(lp).connect(env(ac.createGain(), t, 0.5 * Math.min(1.4, size), 0.006, dur)).connect(to);
      osc('sine', 120 * low, 36 * low, t, 0.55, 0.45 * Math.min(1.3, size), to, 0.004);
      noiseSrc(t, 0.07).connect(filter('highpass', 1800)).connect(env(ac.createGain(), t, 0.2, 0.002, 0.07)).connect(to);
    },

    // glitter stars popping
    crackle(pan, { gain = 0.14, delay = 0.15, rate = 1 } = {}) {
      if (!claim(1.6 / rate, 1)) return;
      const t = ac.currentTime + delay, to = dest(pan);
      const s = ac.createBufferSource();
      s.buffer = pick(crackles);
      s.playbackRate.value = rate;
      const g = ac.createGain();
      g.gain.value = gain;
      s.connect(filter('highpass', 1500)).connect(g).connect(to);
      s.start(t);
    },

    // a short sharp pop (party popper, wheel finishing)
    pop(pan, gain = 0.3, delay = 0) {
      if (!claim(0.1, 1)) return;
      const t = ac.currentTime + delay, to = dest(pan);
      noiseSrc(t, 0.06).connect(filter('highpass', 900)).connect(env(ac.createGain(), t, gain, 0.002, 0.06)).connect(to);
      osc('sine', 600, 180, t, 0.07, gain * 0.5, to, 0.002);
    },

    // ❤️ a soft rising chime
    chime(pan, notes = [784, 988, 1175]) {
      if (!claim(1.8, 1)) return;
      const t = ac.currentTime + 0.12, to = dest(pan);
      notes.forEach((f, i) => osc('sine', f, f, t + i * 0.1, 1.3, 0.045, to, 0.01));
    },

    // 💀 an eerie, wobbling, falling moan
    moan(pan) {
      if (!claim(2, 1)) return;
      const t = ac.currentTime + 0.1, to = dest(pan);
      const o = osc('triangle', 300, 70, t, 1.8, 0.06, to, 0.25);
      lfo(5.5, 14, o.frequency, t, 1.8);
      osc('sine', 150, 40, t, 1.6, 0.05, to, 0.2);
    },

    // 🎉 a bright party arpeggio
    arp(pan) {
      if (!claim(0.6, 1)) return;
      const t = ac.currentTime + 0.06, to = dest(pan);
      [1047, 1319, 1568, 2093].forEach((f, i) => osc('triangle', f, f, t + i * 0.065, 0.22, 0.075, to, 0.005));
    },

    // 🔥 the roar of a flame fountain
    roar(pan, dur) {
      if (!claim(dur, 1)) return;
      const t = ac.currentTime, to = dest(pan);
      const lp = filter('lowpass', 700, 0.6);
      lfo(11, 260, lp.frequency, t, dur);
      const g = ac.createGain();
      g.gain.setValueAtTime(0.0001, t);
      g.gain.exponentialRampToValueAtTime(0.16, t + 0.25);
      g.gain.setValueAtTime(0.16, t + dur - 0.5);
      g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
      noiseSrc(t, dur).connect(lp).connect(g).connect(to);
    },

    // 😂 spinning wheels: a warbling whistle
    whirr(pan, dur) {
      if (!claim(dur, 2)) return;
      const t = ac.currentTime + 0.05, to = dest(pan);
      const o = osc('triangle', 900, 1300, t, dur, 0.045, to, 0.1);
      lfo(16, 160, o.frequency, t, dur);
    },

    // 😂 ha-ha-ha-ha
    giggle(pan) {
      if (!claim(0.8, 1)) return;
      const t = ac.currentTime + 0.1, to = dest(pan);
      const lp = filter('lowpass', 2200, 0.8);
      lp.connect(to);
      [740, 659, 587, 523, 466].forEach((f, i) => osc('square', f, f * 0.85, t + i * 0.12, 0.08, 0.065, lp, 0.005));
    },

    // 🤯 the indrawn breath before a big one: noise swelling up to the burst
    swell(pan, flight) {
      const len = Math.min(0.45, flight);
      if (!claim(flight, 1)) return;
      const t = ac.currentTime + flight - len, to = dest(pan);
      const bp = filter('bandpass', 200, 1.2);
      bp.frequency.setValueAtTime(200, t);
      bp.frequency.exponentialRampToValueAtTime(3500, t + len);
      const g = ac.createGain();
      g.gain.setValueAtTime(0.0001, t);
      g.gain.exponentialRampToValueAtTime(0.22, t + len);
      g.gain.linearRampToValueAtTime(0, t + len + 0.02);
      noiseSrc(t, len + 0.03).connect(bp).connect(g).connect(to);
    },

    // 👏 a hand clap: three quick bursts and a short tail
    clap(pan) {
      if (!claim(0.25, 1)) return;
      const t = ac.currentTime + 0.03, to = dest(pan);
      const g = ac.createGain();
      g.gain.setValueAtTime(0.0001, t);
      for (const [o, p] of [[0, 0.8], [0.011, 0.65], [0.022, 0.75]]) {
        g.gain.setValueAtTime(p, t + o);
        g.gain.exponentialRampToValueAtTime(0.02, t + o + 0.009);
      }
      g.gain.setValueAtTime(0.6, t + 0.033);
      g.gain.exponentialRampToValueAtTime(0.0001, t + 0.2);
      noiseSrc(t, 0.22).connect(filter('bandpass', 1300, 0.9)).connect(g).connect(to);
    },

    // 😱 a screamer: a whistle that shrieks up as the rocket climbs
    scream(pan, dur) {
      if (!claim(dur, 1)) return;
      const t = ac.currentTime, to = dest(pan);
      const o = ac.createOscillator();
      o.type = 'sine';
      o.frequency.setValueAtTime(1200, t);
      o.frequency.exponentialRampToValueAtTime(3200, t + dur * 0.7);
      o.frequency.exponentialRampToValueAtTime(2200, t + dur);
      lfo(28, 70, o.frequency, t, dur);
      const g = ac.createGain();
      g.gain.setValueAtTime(0.0001, t);
      g.gain.exponentialRampToValueAtTime(0.035, t + 0.08);
      g.gain.setValueAtTime(0.035, t + dur * 0.85);
      g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
      o.connect(g).connect(to);
      o.start(t);
      o.stop(t + dur + 0.05);
    },

    // the engine is moving on
    fadeOut() {
      on = false;
      const t = ac.currentTime;
      out.gain.cancelScheduledValues(t);
      out.gain.setValueAtTime(out.gain.value, t);
      out.gain.linearRampToValueAtTime(0, t + 0.8);
    },
  };
}
