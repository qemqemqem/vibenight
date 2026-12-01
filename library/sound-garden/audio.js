// The synth engine: per-instrument voices and a master chain, all WebAudio.
//
//   voices ─► instrument strip ─┬─► dry ───────────────────────────┐
//                               ├─► reverb send ─► convolver ───────┤
//                               └─► delay send ─► ping-pong delay ──┤ (and a little into the reverb)
//   pads, choir, bed ─► pad bus ─► chorus ─► sidechain duck (on kicks) ─► dry
//   mix ─► high-pass ─► tanh saturation ─► compressor ─► limiter ─► master fade ─► speakers
//
// Every play function takes an AudioContext time, so the band can schedule
// ahead and the whole thing can be rendered in an OfflineAudioContext to test.
import { mtof } from './music.js';

export function createEngine(ac, { bpm = 90 } = {}) {
  const beat = 60 / bpm;
  const MAX_VOICES = 110;
  let live = 0;
  let dropped = 0;

  const gain = (v = 1) => { const g = ac.createGain(); g.gain.value = v; return g; };
  const osc = (type, freq, detune = 0) => {
    const o = ac.createOscillator();
    o.type = type;
    o.frequency.value = freq;
    o.detune.value = detune;
    return o;
  };
  const filter = (type, freq, q = 0.7) => {
    const f = ac.createBiquadFilter();
    f.type = type;
    f.frequency.value = freq;
    f.Q.value = q;
    return f;
  };
  const panner = pan => {
    const p = ac.createStereoPanner();
    p.pan.value = Math.max(-1, Math.min(1, pan));
    return p;
  };

  // ---- master chain ---------------------------------------------------------
  const master = gain(0.72);                       // the fade on vn.onEnd moves this
  const limiter = ac.createDynamicsCompressor();
  limiter.threshold.value = -3; limiter.knee.value = 0; limiter.ratio.value = 20;
  limiter.attack.value = 0.001; limiter.release.value = 0.12;
  const comp = ac.createDynamicsCompressor();
  comp.threshold.value = -20; comp.knee.value = 10; comp.ratio.value = 2.5;
  comp.attack.value = 0.012; comp.release.value = 0.28;
  const shaper = ac.createWaveShaper();
  shaper.curve = tanhCurve(1.6);
  shaper.oversample = '2x';
  const satIn = gain(0.55);
  const satOut = gain(0.95);
  const rumble = filter('highpass', 30, 0.6);
  const mix = gain(1);
  mix.connect(rumble).connect(satIn).connect(shaper).connect(satOut).connect(comp).connect(limiter).connect(master).connect(ac.destination);
  const analyser = ac.createAnalyser();
  analyser.fftSize = 2048;
  master.connect(analyser);

  const dry = gain(1);
  dry.connect(mix);

  // reverb: a generated stereo impulse, darkening as it decays
  const revIn = gain(1);
  const revHp = filter('highpass', 200, 0.5);
  const conv = ac.createConvolver();
  conv.buffer = makeImpulse(ac, 4.6);
  const revOut = gain(0.85);
  revIn.connect(revHp).connect(conv).connect(revOut).connect(mix);

  // ping-pong delay, dotted eighth
  const dlyIn = gain(1);
  dlyIn.channelCount = 1; dlyIn.channelCountMode = 'explicit';
  const dlyHp = filter('highpass', 320, 0.5);
  const dL = ac.createDelay(2);
  const dR = ac.createDelay(2);
  dL.delayTime.value = beat * 0.75;
  dR.delayTime.value = beat * 0.75;
  const fbTone = filter('lowpass', 3400, 0.5);
  const fb = gain(0.42);
  const merge = ac.createChannelMerger(2);
  const dlyOut = gain(0.7);
  dlyIn.connect(dlyHp).connect(dL);
  dL.connect(merge, 0, 0);
  dL.connect(dR);
  dR.connect(merge, 0, 1);
  dR.connect(fbTone).connect(fb).connect(dL);
  merge.connect(dlyOut).connect(mix);
  dlyOut.connect(gain(0.3)).connect(revIn);

  // pad bus: stereo chorus, then the sidechain duck that the kick pumps
  const padIn = gain(1);
  const chorusOut = gain(1);
  padIn.connect(gain(0.72)).connect(chorusOut);
  const chMerge = ac.createChannelMerger(2);
  const lfos = [];
  for (const side of [0, 1]) {
    const d = ac.createDelay(0.1);
    d.delayTime.value = 0.016 + side * 0.008;
    const lfo = osc('sine', 0.19 + side * 0.09);
    const depth = gain(0.0042);
    lfo.connect(depth).connect(d.delayTime);
    lfo.start();
    lfos.push(lfo);
    padIn.connect(d).connect(chMerge, 0, side);
  }
  chMerge.connect(gain(0.6)).connect(chorusOut);
  const duck = gain(1);
  chorusOut.connect(duck).connect(dry);

  // ---- instrument strips --------------------------------------------------------
  function strip(level, rev, dly, bus = dry) {
    const g = gain(level);
    g.connect(bus);
    if (rev) g.connect(gain(rev)).connect(revIn);
    if (dly) g.connect(gain(dly)).connect(dlyIn);
    return g;
  }
  const S = {
    bells: strip(0.9, 0.42, 0.3),
    pluck: strip(1.35, 0.28, 0.36),
    arp: strip(1.3, 0.26, 0.4),
    bass: strip(0.78, 0.03, 0),
    drums: strip(0.85, 0.07, 0.03),
    drumsWet: strip(0.8, 0.26, 0.07),
    pads: strip(0.85, 0.5, 0.1, padIn),
    choir: strip(0.8, 0.55, 0.16, padIn),
    bed: strip(0.42, 0.6, 0.05, padIn),
  };

  // shared white noise
  const noiseBuf = ac.createBuffer(1, Math.floor(ac.sampleRate * 1.5), ac.sampleRate);
  {
    const d = noiseBuf.getChannelData(0);
    for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
  }
  const noise = () => { const s = ac.createBufferSource(); s.buffer = noiseBuf; return s; };

  // ---- voice bookkeeping ------------------------------------------------------
  // Start every source at t0, stop at t1, and disconnect the voice's nodes when done.
  function run(nodes, sources, t0, t1) {
    live++;
    let ended = false;
    sources[0].onended = () => {
      if (ended) return;
      ended = true;
      live--;
      for (const n of nodes) { try { n.disconnect(); } catch { /* already gone */ } }
    };
    for (const s of sources) {
      if (s.buffer) s.start(t0, Math.random() * 0.9, Math.max(0.01, t1 - t0));
      else { s.start(t0); s.stop(t1); }
    }
  }
  const full = () => { if (live >= MAX_VOICES) { dropped++; return true; } return false; };
  const env = (param, t, peak, attack, tau) => {
    param.setValueAtTime(0, t);
    param.linearRampToValueAtTime(peak, t + attack);
    param.setTargetAtTime(0, t + attack, tau);
  };
  const releaseAt = (param, t, tau) => {
    param.cancelScheduledValues(t);
    param.setTargetAtTime(0, t, tau);
  };

  // ---- one-shot instruments ------------------------------------------------------
  // FM bells: a glassy 1:3.5 pair plus a 1:1 tine for the strike.
  function bell(midi, t, { vel = 1, pan = 0 } = {}) {
    if (full()) return;
    const f = mtof(midi);
    const end = t + 3.6;
    const amp = gain(0);
    const p = panner(pan);
    amp.connect(p).connect(S.bells);
    const c1 = osc('sine', f);
    const m1 = osc('sine', f * 3.5);
    const i1 = gain(0);
    m1.connect(i1).connect(c1.frequency);
    i1.gain.setValueAtTime(f * 2.2 * vel, t);
    i1.gain.setTargetAtTime(f * 0.15, t, 0.3);
    c1.connect(amp);
    const c2 = osc('sine', f, 4);
    const m2 = osc('sine', f);
    const i2 = gain(0);
    const a2 = gain(0);
    m2.connect(i2).connect(c2.frequency);
    i2.gain.setValueAtTime(f * 1.4, t);
    i2.gain.setTargetAtTime(0, t, 0.05);
    c2.connect(a2).connect(amp);
    env(a2.gain, t, 0.6, 0.002, 0.35);
    env(amp.gain, t, 0.15 * vel, 0.003, 0.8);
    run([amp, p, c1, m1, i1, c2, m2, i2, a2], [c1, m1, c2, m2], t, end);
  }

  // Filtered pluck with a woody marimba overtone.
  function pluck(midi, t, { vel = 1, pan = 0 } = {}) {
    if (full()) return;
    const f = mtof(midi);
    const end = t + 1.8;
    const amp = gain(0);
    const p = panner(pan);
    amp.connect(p).connect(S.pluck);
    const s1 = osc('sawtooth', f, -8);
    const s2 = osc('sawtooth', f, 8);
    const lp = filter('lowpass', 1000, 4);
    lp.frequency.setValueAtTime(Math.min(12000, f * 14), t);
    lp.frequency.setTargetAtTime(f * 1.5, t, 0.09);
    s1.connect(lp); s2.connect(lp);
    lp.connect(amp);
    const body = osc('sine', f);
    const bodyG = gain(0);
    body.connect(bodyG).connect(amp);
    env(bodyG.gain, t, 0.9, 0.002, 0.35);
    const tick = osc('sine', f * 3.98);
    const tickG = gain(0);
    tick.connect(tickG).connect(amp);
    env(tickG.gain, t, 0.35, 0.001, 0.035);
    env(amp.gain, t, 0.1 * vel, 0.003, 0.3);
    run([amp, p, s1, s2, lp, body, bodyG, tick, tickG], [s1, s2, body, tick], t, end);
  }

  // Arp lead: square + saw through an enveloped low-pass.
  function lead(midi, t, { vel = 1, pan = 0, bright = 0.5, len = 0.12 } = {}) {
    if (full()) return;
    const f = mtof(midi);
    const end = t + len + 0.6;
    const amp = gain(0);
    const p = panner(pan);
    amp.connect(p).connect(S.arp);
    const a = osc('square', f);
    const b = osc('sawtooth', f, 7);
    const lp = filter('lowpass', 1000, 5);
    lp.frequency.setValueAtTime(Math.min(13000, f * (3 + bright * 12)), t);
    lp.frequency.setTargetAtTime(Math.min(8000, f * 1.3 + 500 * bright), t, 0.07);
    a.connect(lp); b.connect(lp);
    lp.connect(amp);
    amp.gain.setValueAtTime(0, t);
    amp.gain.linearRampToValueAtTime(0.055 * vel, t + 0.004);
    amp.gain.setTargetAtTime(0.035 * vel, t + 0.004, 0.06);
    amp.gain.setTargetAtTime(0, t + len, 0.06);
    run([amp, p, a, b, lp], [a, b], t, end);
  }

  // Bass: sine sub + filtered saw, one note at a time per owner.
  const lastBass = new Map();
  function bass(midi, t, { vel = 1, len = beat * 0.95, owner = 'house' } = {}) {
    if (full()) return;
    const prev = lastBass.get(owner);
    if (prev && prev.end > t) releaseAt(prev.amp.gain, t, 0.012);
    const f = mtof(midi);
    const end = t + len + 0.5;
    const amp = gain(0);
    amp.connect(S.bass);
    const sub = osc('sine', f);
    const subG = gain(0.85);
    sub.connect(subG).connect(amp);
    const saw = osc('sawtooth', f, 5);
    const lp = filter('lowpass', 800, 6);
    lp.frequency.setValueAtTime(Math.min(4000, f * 9 + 300), t);
    lp.frequency.setTargetAtTime(f * 2.4, t, 0.1);
    const sawG = gain(0.32);
    saw.connect(lp).connect(sawG).connect(amp);
    amp.gain.setValueAtTime(0, t);
    amp.gain.linearRampToValueAtTime(0.3 * vel, t + 0.006);
    amp.gain.setTargetAtTime(0.2 * vel, t + 0.006, 0.18);
    amp.gain.setTargetAtTime(0, t + len, 0.07);
    run([amp, sub, subG, saw, lp, sawG], [sub, saw], t, end);
    lastBass.set(owner, { amp, end: t + len + 0.3 });
  }

  // ---- drums -------------------------------------------------------------------------
  function duckAt(t, depth = 0.38) {
    duck.gain.setTargetAtTime(depth, t, 0.004);
    duck.gain.setTargetAtTime(1, t + 0.05, 0.13);
  }

  function noiseHit(t, dest, { type = 'highpass', freq = 6000, q = 0.7, peak = 0.3, attack = 0.001, tau = 0.03, pan = 0, dur = null }) {
    const n = noise();
    const f = filter(type, freq, q);
    const a = gain(0);
    const p = panner(pan);
    n.connect(f).connect(a).connect(p).connect(dest);
    env(a.gain, t, peak, attack, tau);
    run([n, f, a, p], [n], t, t + (dur ?? attack + tau * 6));
  }

  function drum(kind, t, { vel = 1, pan = 0 } = {}) {
    if (full() && kind !== 'kick') return;
    if (kind === 'kick') {
      const o = osc('sine', 150);
      o.frequency.setValueAtTime(150, t);
      o.frequency.exponentialRampToValueAtTime(46, t + 0.13);
      const a = gain(0);
      o.connect(a).connect(S.drums);
      a.gain.setValueAtTime(0, t);
      a.gain.linearRampToValueAtTime(0.85 * vel, t + 0.002);
      a.gain.setTargetAtTime(0, t + 0.03, 0.11);
      run([o, a], [o], t, t + 0.65);
      noiseHit(t, S.drums, { freq: 1600, peak: 0.12 * vel, tau: 0.006 });
      duckAt(t);
    } else if (kind === 'snare') {
      noiseHit(t, S.drumsWet, { type: 'bandpass', freq: 2600, q: 0.6, peak: 0.5 * vel, tau: 0.065, pan });
      const o = osc('triangle', 190);
      o.frequency.setValueAtTime(190, t);
      o.frequency.exponentialRampToValueAtTime(150, t + 0.06);
      const a = gain(0);
      o.connect(a).connect(S.drumsWet);
      env(a.gain, t, 0.35 * vel, 0.001, 0.045);
      run([o, a], [o], t, t + 0.35);
    } else if (kind === 'clap') {
      const n = noise();
      const f = filter('bandpass', 1250, 1.3);
      const a = gain(0);
      const p = panner(pan - 0.15);
      n.connect(f).connect(a).connect(p).connect(S.drumsWet);
      const g = a.gain;
      g.setValueAtTime(0, t);
      for (const k of [0, 0.011, 0.022]) {
        g.setValueAtTime(1.1 * vel, t + k);
        g.setTargetAtTime(0.05, t + k + 0.0005, 0.0035);
      }
      g.setValueAtTime(1 * vel, t + 0.033);
      g.setTargetAtTime(0, t + 0.034, 0.07);
      run([n, f, a, p], [n], t, t + 0.5);
    } else if (kind === 'hat' || kind === 'open') {
      noiseHit(t, S.drums, { freq: 7600, q: 0.8, peak: 0.28 * vel, tau: kind === 'hat' ? 0.016 : 0.11, pan: pan + 0.25 });
    } else if (kind === 'shaker') {
      noiseHit(t, S.drums, { type: 'bandpass', freq: 7200, q: 1.1, peak: 0.36 * vel, attack: 0.014, tau: 0.028, pan: pan - 0.3 });
    } else if (kind === 'lowtom' || kind === 'hightom') {
      const [f0, f1] = kind === 'lowtom' ? [125, 82] : [200, 135];
      const o = osc('sine', f0);
      o.frequency.setValueAtTime(f0, t);
      o.frequency.exponentialRampToValueAtTime(f1, t + 0.2);
      const a = gain(0);
      const p = panner(kind === 'lowtom' ? pan - 0.3 : pan + 0.3);
      o.connect(a).connect(p).connect(S.drumsWet);
      env(a.gain, t, 0.55 * vel, 0.002, 0.13);
      run([o, a, p], [o], t, t + 0.9);
      noiseHit(t, S.drumsWet, { type: 'bandpass', freq: f0 * 4, q: 1, peak: 0.08 * vel, tau: 0.02 });
    } else if (kind === 'rim') {
      const o = osc('triangle', 1650);
      const a = gain(0);
      const p = panner(pan + 0.1);
      o.connect(a).connect(p).connect(S.drumsWet);
      env(a.gain, t, 0.35 * vel, 0.0008, 0.012);
      run([o, a, p], [o], t, t + 0.12);
      noiseHit(t, S.drumsWet, { type: 'bandpass', freq: 3200, q: 2, peak: 0.16 * vel, tau: 0.008, pan });
    }
  }

  // ---- held voices -----------------------------------------------------------------
  // Detuned-saw pad: notes glide when the chord changes, x opens the filter.
  const cutoff = b => 260 * 2 ** (Math.max(0, Math.min(1, b)) * 4.4);
  function padVoice(midis, t, { pan = 0, bright = 0.5, level = 1, dest = S.pads, attack = 0.5 } = {}) {
    live++;
    const amp = gain(0);
    const p = panner(pan);
    const lp = filter('lowpass', cutoff(bright), 0.9);
    const lfo = osc('sine', 0.11 + Math.random() * 0.1);
    const lfoG = gain(380);
    lfo.connect(lfoG).connect(lp.detune);
    lp.connect(amp).connect(p).connect(dest);
    const per = gain(1 / Math.sqrt(midis.length * 2));
    per.connect(lp);
    const oscs = [];
    for (const m of midis) {
      for (const d of [-11, 10]) {
        const o = osc('sawtooth', mtof(m), d + (Math.random() - 0.5) * 6);
        o.connect(per);
        o.start(t);
        oscs.push(o);
      }
    }
    lfo.start(t);
    amp.gain.setValueAtTime(0, t);
    amp.gain.setTargetAtTime(0.16 * level, t, attack / 3);
    let released = false;
    return {
      setNotes(ms, at, glide = 0.07) {
        ms.forEach((m, i) => {
          for (const k of [0, 1]) oscs[i * 2 + k]?.frequency.setTargetAtTime(mtof(m), at, glide);
        });
      },
      setBright(b, at) { lp.frequency.setTargetAtTime(cutoff(b), at, 0.09); },
      release(at, tau = 0.7) {
        if (released) return;
        released = true;
        releaseAt(amp.gain, at, tau);
        const stop = at + tau * 7;
        for (const o of oscs) o.stop(stop);
        lfo.stop(stop);
        lfo.onended = () => {
          live--;
          for (const n of [amp, p, lp, lfoG, per, lfo, ...oscs]) { try { n.disconnect(); } catch { /* gone */ } }
        };
      },
    };
  }

  // Formant choir: saws through three band-pass formants; x morphs oo → oh → ah → eh → ee.
  const VOWELS = [
    [325, 700, 2700], [450, 800, 2830], [800, 1150, 2900], [400, 1900, 2750], [290, 2200, 2950],
  ];
  const vowelAt = x => {
    const v = Math.max(0, Math.min(0.999, x)) * (VOWELS.length - 1);
    const i = Math.floor(v), k = v - i;
    return VOWELS[i].map((f, j) => f + (VOWELS[i + 1][j] - f) * k);
  };
  function choirVoice(midi, harmony, t, { pan = 0, vowel = 0.5, level = 1, dest = S.choir, attack = 0.25 } = {}) {
    live++;
    const amp = gain(0);
    const p = panner(pan);
    amp.connect(p).connect(dest);
    const src = gain(1);
    const vib = osc('sine', 4.8 + Math.random() * 0.6);
    const vibG = gain(0);
    vib.connect(vibG);
    vibG.gain.setValueAtTime(0, t);
    vibG.gain.linearRampToValueAtTime(16, t + 0.8);
    const oscs = [];
    const add = (m, d, g) => {
      const o = osc('sawtooth', mtof(m), d);
      const og = gain(g);
      vibG.connect(o.detune);
      o.connect(og).connect(src);
      o.start(t);
      oscs.push({ o, og });
    };
    add(midi, -6, 0.5); add(midi, 7, 0.5);
    add(harmony, -4, 0.32); add(harmony, 5, 0.32);
    const fs = vowelAt(vowel);
    const formants = fs.map((f, i) => {
      const bp = filter('bandpass', f, [7, 11, 13][i]);
      const g = gain([1, 0.55, 0.28][i]);
      src.connect(bp).connect(g).connect(amp);
      return { bp, g };
    });
    vib.start(t);
    amp.gain.setValueAtTime(0, t);
    amp.gain.setTargetAtTime(0.55 * level, t, attack);
    let released = false;
    return {
      setNotes([m, h], at, glide = 0.06) {
        oscs[0].o.frequency.setTargetAtTime(mtof(m), at, glide);
        oscs[1].o.frequency.setTargetAtTime(mtof(m), at, glide);
        oscs[2].o.frequency.setTargetAtTime(mtof(h), at, glide);
        oscs[3].o.frequency.setTargetAtTime(mtof(h), at, glide);
      },
      setVowel(x, at) {
        vowelAt(x).forEach((f, i) => formants[i].bp.frequency.setTargetAtTime(f, at, 0.07));
      },
      release(at, tau = 0.45) {
        if (released) return;
        released = true;
        releaseAt(amp.gain, at, tau);
        const stop = at + tau * 7;
        for (const { o } of oscs) o.stop(stop);
        vib.stop(stop);
        vib.onended = () => {
          live--;
          const nodes = [amp, p, src, vib, vibG, ...oscs.flatMap(x => [x.o, x.og]), ...formants.flatMap(x => [x.bp, x.g])];
          for (const n of nodes) { try { n.disconnect(); } catch { /* gone */ } }
        };
      },
    };
  }

  // A soft root drone under the bed.
  function drone(midi, t, len) {
    const f = mtof(midi);
    const a = gain(0);
    a.connect(S.bed);
    const o1 = osc('sine', f);
    const o2 = osc('triangle', f * 2, 3);
    const g2 = gain(0.18);
    o1.connect(a); o2.connect(g2).connect(a);
    a.gain.setValueAtTime(0, t);
    a.gain.setTargetAtTime(0.14, t, 0.6);
    a.gain.setTargetAtTime(0, t + len, 0.6);
    run([a, o1, o2, g2], [o1, o2], t, t + len + 4);
  }

  // ---- the end ---------------------------------------------------------------------
  // Dry signal fades fast, the reverb and delay tails ring on, the master follows.
  function fadeOut(t = ac.currentTime) {
    dry.gain.cancelScheduledValues(t);
    dry.gain.setTargetAtTime(0, t, 0.18);
    master.gain.cancelScheduledValues(t);
    master.gain.setTargetAtTime(0, t + 0.1, 0.32);
  }

  /** Peak and RMS of the master output right now (for tests and the debug overlay). */
  function meter() {
    const buf = new Float32Array(analyser.fftSize);
    analyser.getFloatTimeDomainData(buf);
    let peak = 0, sum = 0;
    for (const v of buf) { peak = Math.max(peak, Math.abs(v)); sum += v * v; }
    return { peak, rms: Math.sqrt(sum / buf.length), live, dropped, reduction: limiter.reduction };
  }

  return {
    ac, beat, bell, pluck, lead, bass, drum, padVoice, choirVoice, drone, fadeOut, meter,
    strips: S, master,
    get live() { return live; },
  };
}

function tanhCurve(k) {
  const n = 2048;
  const c = new Float32Array(n);
  const norm = Math.tanh(k);
  for (let i = 0; i < n; i++) {
    const x = (i / (n - 1)) * 2 - 1;
    c[i] = Math.tanh(k * x) / norm;
  }
  return c;
}

// Stereo noise with a short pre-delay, a few early reflections, and an
// exponential tail that gets darker as it decays.
function makeImpulse(ac, seconds) {
  const rate = ac.sampleRate;
  const len = Math.floor(rate * seconds);
  const buf = ac.createBuffer(2, len, rate);
  const pre = Math.floor(rate * 0.022);
  for (let ch = 0; ch < 2; ch++) {
    const d = buf.getChannelData(ch);
    let lp = 0;
    for (let i = pre; i < len; i++) {
      const t = (i - pre) / rate;
      const a = 0.62 * Math.exp(-t * 1.25) + 0.05;
      lp += a * ((Math.random() * 2 - 1) - lp);
      const env = Math.exp(-t * (6.9 / seconds) * 1.15) * Math.min(1, t / 0.012);
      d[i] = (lp / Math.sqrt(a)) * env;
    }
    for (let k = 0; k < 7; k++) {
      const at = pre + Math.floor(rate * (0.008 + Math.random() * 0.07));
      if (at < len) d[at] += (Math.random() < 0.5 ? -1 : 1) * (0.5 - k * 0.05);
    }
  }
  return buf;
}
