// The show's sounds, made on the spot: each cue in a scene (show-podium.js,
// show-memory.js) names one of these. loudness(): 0..1, this screen's volume.
export function showSounds(loudness) {
  let ac = null;
  function out(gain) {
    const v = loudness();
    if (!v) return null;
    ac ??= new AudioContext();
    if (ac.state === 'suspended') ac.resume();
    const g = ac.createGain();
    g.gain.value = gain * v;
    g.connect(ac.destination);
    return g;
  }
  function note(dest, freq, when, seconds, { type = 'triangle', gain = 1, slide = null } = {}) {
    const t = ac.currentTime + when;
    const o = ac.createOscillator();
    const g = ac.createGain();
    o.type = type;
    o.frequency.setValueAtTime(freq, t);
    if (slide) o.frequency.exponentialRampToValueAtTime(slide, t + seconds);
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(gain, t + 0.012);
    g.gain.exponentialRampToValueAtTime(0.0001, t + seconds);
    o.connect(g).connect(dest);
    o.start(t);
    o.stop(t + seconds + 0.05);
  }
  // noise through a band: a tap when it's short, a cheer when it's long
  function noise(dest, when, seconds, hz, gain, { attack = 0, q = 1 } = {}) {
    const t = ac.currentTime + when;
    const len = Math.round(ac.sampleRate * seconds);
    const buf = ac.createBuffer(1, len, ac.sampleRate);
    const d = buf.getChannelData(0);
    for (let i = 0; i < len; i++) d[i] = (Math.random() * 2 - 1) * Math.min(1, attack ? i / (attack * ac.sampleRate) : 1) * (1 - i / len) ** 3;
    const s = ac.createBufferSource();
    const f = ac.createBiquadFilter();
    const g = ac.createGain();
    f.type = 'bandpass';
    f.frequency.value = hz;
    f.Q.value = q;
    g.gain.value = gain;
    s.buffer = buf;
    s.connect(f).connect(g).connect(dest);
    s.start(t);
  }

  const cues = {
    slap: o => { noise(o, 0, 0.07, 1500, 0.8); noise(o, 0.075, 0.07, 1900, 0.8); },
    thud: o => { note(o, 120, 0, 0.22, { type: 'sine', slide: 45, gain: 0.8 }); noise(o, 0, 0.05, 260, 0.6); },
    land: (o, freq) => { note(o, freq * 1.6, 0, 0.35, { type: 'sine', slide: freq * 0.5 }); note(o, freq * 2, 0.03, 0.4, { gain: 0.45 }); note(o, freq * 3, 0.06, 0.3, { gain: 0.2 }); },
    count: (o, seconds) => { const n = Math.round(seconds * 16); for (let i = 0; i < n; i++) note(o, 520 * 2 ** ((i / n) * 1.2), (1 - (1 - i / n) ** 0.6) * seconds, 0.045, { type: 'square', gain: 0.22 }); },
    chatter: (o, n) => { for (let i = 0; i < n; i++) note(o, 300 + i * 70, i * 0.09, 0.12, { type: 'sine', slide: 520 + i * 90, gain: 0.35 }); },
    hop: o => note(o, 240, 0, 0.4, { type: 'sine', slide: 720, gain: 0.35 }),
    step: o => noise(o, 0, 0.05, 420, 2.5),
    roll: (o, seconds) => { const n = Math.round(seconds * 24); for (let i = 0; i < n; i++) noise(o, (i / n) * seconds, 0.06, 320, 0.8 + 2.2 * (i / n)); },
    boom: o => {
      note(o, 150, 0, 1.1, { type: 'sine', slide: 32, gain: 1.1 });
      noise(o, 0, 0.5, 900, 0.7);
      note(o, 200, 0, 0.7, { type: 'sine', slide: 1500, gain: 0.25 });          // up they go
      for (const [at, chord] of [[0.8, [392, 494, 587]], [0.96, [392, 494, 587]], [1.12, [523, 659, 784, 1047]]]) {
        for (const f of chord) note(o, f, at, at > 1 ? 1.3 : 0.14, { type: 'sawtooth', gain: 0.13 });
      }
    },
    cheer: o => { noise(o, 0, 3.2, 1100, 1.5, { attack: 0.25, q: 0.7 }); noise(o, 0.1, 2.6, 2300, 0.7, { attack: 0.4, q: 1.4 }); },
    crown: o => { [1319, 1976, 2637].forEach((f, i) => note(o, f, i * 0.05, 0.9, { type: 'sine', gain: 0.22 })); note(o, 330, 0, 0.12, { slide: 180, gain: 0.5 }); },
    shutter: o => { noise(o, 0, 0.06, 2600, 0.9); noise(o, 0.09, 0.06, 1700, 0.7); [523, 659, 988].forEach((f, i) => note(o, f, 0.3 + i * 0.09, 0.7, { type: 'sine', gain: 0.14 })); },
  };
  return (name, ...args) => { const o = out(0.5); if (o) cues[name](o, ...args); };
}
