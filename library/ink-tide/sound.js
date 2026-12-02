// Sound: a low liquid hum whose filter opens as the tides churn, a wash of
// filtered noise for the slosh, droplet plinks for conversions and a glug when
// a tide runs dry. Everything goes through vn.audioOut.
const PENTA = [0, 2, 4, 7, 9, 12, 14, 16];

export class Sound {
  constructor(vn) {
    this.vn = vn;
    this.on = false;
    this.lastPlink = 0;
  }

  start() {
    if (this.on) return;
    this.on = true;
    const ac = this.vn.audio();
    this.ac = ac;
    const now = ac.currentTime;
    this.master = ac.createGain();
    this.master.gain.setValueAtTime(0, now);
    this.master.gain.linearRampToValueAtTime(1, now + 2.5);
    this.master.connect(this.vn.audioOut);

    // hum: three soft oscillators under a slowly wobbling low-pass
    this.humFilter = ac.createBiquadFilter();
    this.humFilter.type = 'lowpass';
    this.humFilter.frequency.value = 220;
    this.humFilter.Q.value = 4;
    this.humGain = ac.createGain();
    this.humGain.gain.value = 0.07;
    this.humFilter.connect(this.humGain).connect(this.master);
    for (const [f, type, g] of [[55, 'sine', 0.9], [82.6, 'triangle', 0.35], [110.4, 'sine', 0.25]]) {
      const o = ac.createOscillator();
      o.type = type;
      o.frequency.value = f;
      const og = ac.createGain();
      og.gain.value = g;
      o.connect(og).connect(this.humFilter);
      o.start();
    }
    const lfo = ac.createOscillator();
    lfo.frequency.value = 0.13;
    const lfoGain = ac.createGain();
    lfoGain.gain.value = 70;
    lfo.connect(lfoGain).connect(this.humFilter.frequency);
    lfo.start();

    // slosh: looping noise through a band-pass, louder the more ink is moving
    const len = ac.sampleRate * 2;
    const buf = ac.createBuffer(1, len, ac.sampleRate);
    const data = buf.getChannelData(0);
    let last = 0;
    for (let i = 0; i < len; i++) { last = last * 0.97 + (Math.random() * 2 - 1) * 0.03; data[i] = last * 6; }
    const noise = ac.createBufferSource();
    noise.buffer = buf;
    noise.loop = true;
    this.sloshFilter = ac.createBiquadFilter();
    this.sloshFilter.type = 'bandpass';
    this.sloshFilter.frequency.value = 420;
    this.sloshFilter.Q.value = 0.8;
    this.sloshGain = ac.createGain();
    this.sloshGain.gain.value = 0;
    noise.connect(this.sloshFilter).connect(this.sloshGain).connect(this.master);
    noise.start();
  }

  /** motion 0..1 (share of drops moving), churn = conversions this frame. */
  update(motion, churn) {
    if (!this.on) return;
    const t = this.ac.currentTime;
    this.sloshGain.gain.setTargetAtTime(0.02 + 0.12 * Math.min(1, motion * 2), t, 0.3);
    this.sloshFilter.frequency.setTargetAtTime(300 + 500 * Math.min(1, motion * 2), t, 0.4);
    this.humGain.gain.setTargetAtTime(0.06 + Math.min(0.05, churn * 0.0004), t, 0.5);
    this.humFilter.frequency.setTargetAtTime(200 + Math.min(500, churn * 4), t, 0.4);
  }

  /** A droplet: a sine that leaps up in pitch and dies fast. step picks the note. */
  plink(step, gain = 0.05) {
    if (!this.on) return;
    const t = this.ac.currentTime;
    if (t - this.lastPlink < 0.07) return;
    this.lastPlink = t;
    const f = 520 * 2 ** (PENTA[step % PENTA.length] / 12);
    const o = this.ac.createOscillator();
    const g = this.ac.createGain();
    o.type = 'sine';
    o.frequency.setValueAtTime(f, t);
    o.frequency.exponentialRampToValueAtTime(f * 2.2, t + 0.05);
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(gain, t + 0.008);
    g.gain.exponentialRampToValueAtTime(0.0001, t + 0.14);
    o.connect(g).connect(this.master);
    o.start(t);
    o.stop(t + 0.16);
  }

  /** A tide ran dry: a falling glug. */
  glug() {
    if (!this.on) return;
    const t = this.ac.currentTime;
    for (let i = 0; i < 3; i++) {
      const o = this.ac.createOscillator();
      const g = this.ac.createGain();
      o.type = 'triangle';
      const t0 = t + i * 0.13;
      o.frequency.setValueAtTime(260 - i * 50, t0);
      o.frequency.exponentialRampToValueAtTime(70, t0 + 0.22);
      g.gain.setValueAtTime(0.0001, t0);
      g.gain.exponentialRampToValueAtTime(0.12, t0 + 0.02);
      g.gain.exponentialRampToValueAtTime(0.0001, t0 + 0.25);
      o.connect(g).connect(this.master);
      o.start(t0);
      o.stop(t0 + 0.3);
    }
  }

  /** A surge: a rising rush. */
  surge() {
    if (!this.on) return;
    this.vn.tone(140, 0.35, { type: 'sawtooth', gain: 0.03, slide: 520 });
    this.vn.tone(210, 0.3, { type: 'sine', gain: 0.05, slide: 840 });
  }

  /** A new tide pours in. */
  pour() {
    if (!this.on) return;
    for (let i = 0; i < 4; i++) setTimeout(() => this.plink(i * 2, 0.06), i * 80);
  }

  stop() {
    if (!this.on) return;
    const t = this.ac.currentTime;
    this.master.gain.cancelScheduledValues(t);
    this.master.gain.setValueAtTime(this.master.gain.value, t);
    this.master.gain.linearRampToValueAtTime(0, t + 1.2);
  }
}
