// A rumble that builds as it falls, a tick for each of the last ten seconds, and the explosion.
import vn from 'vibenight';

export function makeSound() {
  const ac = vn.audio(), out = ac.createGain();
  out.connect(vn.audioOut);
  const noise = ac.createBuffer(1, ac.sampleRate * 3, ac.sampleRate), d = noise.getChannelData(0);
  for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
  const play = (loop) => { const n = ac.createBufferSource(); n.buffer = noise; n.loop = loop; n.start(); return n; };
  const low = ac.createBiquadFilter(), rumble = ac.createGain();
  low.type = 'lowpass'; low.frequency.value = 60; rumble.gain.value = 0;
  play(true).connect(low).connect(rumble).connect(out);
  let second = null, boomed = false;
  return {
    // T: seconds to midnight
    update(T) {
      const k = T > 0 || T < -200 ? 0 : ((T + 200) / 200) ** 2;
      rumble.gain.setTargetAtTime(k * 0.5, ac.currentTime, 0.2);
      low.frequency.setTargetAtTime(50 + 420 * k, ac.currentTime, 0.2);
      const s = Math.ceil(-T);
      if (s !== second) { if (second !== null && s >= 1 && s <= 10) { vn.tone(s > 3 ? 660 : 880, 0.16, { type: 'triangle', gain: 0.22 }); } second = s; }
      if (T >= 0 && T < 1 && !boomed) this.boom();
      if (T < -1) boomed = false;
    },
    boom() {
      boomed = true;
      const t = ac.currentTime, f = ac.createBiquadFilter(), g = ac.createGain(), n = play(false);
      f.type = 'lowpass'; f.frequency.setValueAtTime(5000, t); f.frequency.exponentialRampToValueAtTime(60, t + 2.6);
      g.gain.setValueAtTime(0.9, t); g.gain.exponentialRampToValueAtTime(0.001, t + 3);
      n.connect(f).connect(g).connect(out);
      const o = ac.createOscillator(), og = ac.createGain();
      o.frequency.setValueAtTime(110, t); o.frequency.exponentialRampToValueAtTime(28, t + 1.4);
      og.gain.setValueAtTime(0.9, t); og.gain.exponentialRampToValueAtTime(0.001, t + 2.2);
      o.connect(og).connect(out); o.start(t); o.stop(t + 2.3);
    },
    stop() { out.gain.setTargetAtTime(0, ac.currentTime, 0.3); },
  };
}
