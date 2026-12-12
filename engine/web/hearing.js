// Hearing: the projector listens to sound on this laptop and tells the piece on
// screen what it hears: loudness, bass / mid / treble, beats and a tempo guess.
// Pieces read it with vn.hearing, vn.onHear and vn.onBeat (see AGENTS.md).
//
// Sources, picked from the 🎧 panel (V):
//   - this laptop's sound: Chrome's screen-share picker with "Also share system
//     audio" switched on (Windows: pick Entire screen). Spotify, YouTube, a
//     Strudel tab, the pieces themselves: whatever comes out of the speakers.
//   - a microphone or any audio input, e.g. a VB-Cable "CABLE Output" (route
//     Spotify into the cable and pick it here: no screen share needed).
//
// Nothing is played back, recorded or sent anywhere: the sound is analysed in
// this page and only the numbers go to the piece (about 30 times a second).
// It's off until the host turns it on, and it only runs on this screen.

const KEY = 'vn-hear';
const TICK_MS = 33;
const BANDS = { bass: [20, 250], mid: [250, 2000], treble: [2000, 10000] };
const SPECTRUM = 32;   // log-spaced bars from 40 Hz to 12 kHz

export function initHearing({ post, toast, button, panel }) {
  let ac = null;
  let stream = null;
  let source = null;     // { kind: 'system' | 'input', id, label }
  let analyser = null, freq = null, wave = null, timer = null;
  let peaks = { level: 0.05, bass: 0.05, mid: 0.05, treble: 0.05 };
  let history = [];      // recent raw bass, for the beat threshold
  let lastBeat = 0, prevBass = 0, beats = [], bpm = 0;
  let latest = null;

  // ---- the panel ---------------------------------------------------------------
  async function render() {
    let inputs = [];
    try { inputs = (await navigator.mediaDevices.enumerateDevices()).filter(d => d.kind === 'audioinput' && d.deviceId !== 'communications'); } catch { /* no device list */ }
    const on = id => (source && (source.kind === 'system' ? id === 'system' : id === source.id) ? 'on' : '');
    const named = inputs.some(d => d.label);
    panel.innerHTML = `
      <header><div><div class="label">🎧 Listen</div><div class="sub">Pieces can react to what this laptop hears. Nothing is recorded or played back.</div></div><button data-hear-close title="Close (Esc)">✕</button></header>
      <div class="meter"><i></i><b></b><span class="hear-now">${source ? `Listening: ${esc(source.label)}` : 'Not listening'}</span></div>
      <button data-hear="system" class="${on('system')}">💻 This laptop's sound <small>Spotify, YouTube, anything playing</small></button>
      <p class="tip">In Chrome's picker choose <b>Entire screen</b> (on Windows) and switch on <b>Also share system audio</b>. Then click <b>Hide</b> on the sharing bar.</p>
      ${named ? inputs.map(d => `<button data-hear="input" data-id="${esc(d.deviceId)}" class="${on(d.deviceId)}">🎙 ${esc(d.label || 'Audio input')}</button>`).join('')
        : '<button data-hear="input" data-id="">🎙 A microphone or audio input <small>Chrome asks once, then lists them all here</small></button>'}
      <p class="tip">No screen share? Install VB-Cable, set Spotify's output to <b>CABLE Input</b>, and pick <b>CABLE Output</b> here.</p>
      <button data-hear="off" class="${source ? '' : 'on'}">Off</button>`;
  }
  panel.addEventListener('click', e => {
    const b = e.target.closest('[data-hear],[data-hear-close]');
    if (!b) return;
    if (b.dataset.hearClose !== undefined) return close();
    if (b.dataset.hear === 'system') listenSystem();
    else if (b.dataset.hear === 'input') listenInput(b.dataset.id);
    else stop(true);
  });
  function open() { panel.classList.remove('hidden'); render(); }
  function close() { panel.classList.add('hidden'); }
  function toggle() { panel.classList.contains('hidden') ? open() : close(); }

  // ---- sources ---------------------------------------------------------------------
  const clean = { echoCancellation: false, noiseSuppression: false, autoGainControl: false };

  async function listenSystem() {
    let s;
    try {
      s = await navigator.mediaDevices.getDisplayMedia({
        video: { frameRate: 1, width: 320, height: 180 },
        audio: { ...clean, suppressLocalAudioPlayback: false },
        systemAudio: 'include', monitorTypeSurfaces: 'include', surfaceSwitching: 'exclude',
      });
    } catch (e) {
      if (e?.name !== 'NotAllowedError') toast(`🎧 Couldn't share this laptop's sound: ${e?.message ?? e}`);
      return;
    }
    if (!s.getAudioTracks().length) {
      s.getTracks().forEach(t => t.stop());
      toast("🎧 No sound came with that share. Pick Entire screen and switch on 'Also share system audio'.");
      return;
    }
    use(s, { kind: 'system', id: 'system', label: "this laptop's sound" });
  }

  async function listenInput(id, quiet = false) {
    let s;
    try {
      s = await navigator.mediaDevices.getUserMedia({ audio: { ...clean, ...(id ? { deviceId: { exact: id } } : {}) } });
    } catch (e) {
      if (!quiet) toast(`🎧 Couldn't open that input: ${e?.message ?? e}`);
      return false;
    }
    const track = s.getAudioTracks()[0];
    use(s, { kind: 'input', id: track?.getSettings?.().deviceId ?? id, label: track?.label || 'microphone' });
    return true;
  }

  function use(s, src) {
    stop(false);
    stream = s;
    source = src;
    ac ??= new AudioContext();
    ac.resume().catch(() => {});
    analyser = ac.createAnalyser();
    analyser.fftSize = 2048;
    analyser.smoothingTimeConstant = 0.5;
    ac.createMediaStreamSource(stream).connect(analyser);   // analysed only: never connected to the speakers
    freq = new Uint8Array(analyser.frequencyBinCount);
    wave = new Float32Array(analyser.fftSize);
    peaks = { level: 0.05, bass: 0.05, mid: 0.05, treble: 0.05 };
    history = []; beats = []; bpm = 0;
    // the share ends from Chrome's own "Stop sharing" bar, or an unplugged mic
    for (const t of stream.getTracks()) t.addEventListener('ended', () => { if (stream === s) { stop(true); toast('🎧 Stopped listening'); } });
    localStorage.setItem(KEY, JSON.stringify({ kind: src.kind, id: src.id }));
    timer = setInterval(tick, TICK_MS);
    button.classList.add('on');
    toast(`🎧 Listening to ${src.label}`);
    if (!panel.classList.contains('hidden')) render();
  }

  function stop(forget) {
    clearInterval(timer);
    timer = null;
    stream?.getTracks().forEach(t => t.stop());
    stream = null;
    const was = source;
    source = null;
    analyser = null;
    latest = null;
    button.classList.remove('on');
    button.style.removeProperty('--hear');
    if (forget) localStorage.removeItem(KEY);
    if (was) post({ t: 'hear', h: null });
    if (!panel.classList.contains('hidden')) render();
  }

  // ---- analysis --------------------------------------------------------------------------
  function tick() {
    if (!analyser) return;
    analyser.getByteFrequencyData(freq);
    analyser.getFloatTimeDomainData(wave);
    const hz = ac.sampleRate / analyser.fftSize;
    const band = ([lo, hi]) => {
      const a = Math.max(1, Math.floor(lo / hz)), b = Math.min(freq.length - 1, Math.ceil(hi / hz));
      let sum = 0;
      for (let i = a; i <= b; i++) sum += freq[i];
      return sum / ((b - a + 1) * 255);
    };
    let sq = 0;
    for (const v of wave) sq += v * v;
    const raw = { level: Math.sqrt(sq / wave.length), bass: band(BANDS.bass), mid: band(BANDS.mid), treble: band(BANDS.treble) };
    // auto-gain: each value against its own slowly fading peak, so quiet and loud music both fill 0..1
    const out = {};
    for (const k of Object.keys(raw)) {
      peaks[k] = Math.max(raw[k], peaks[k] * 0.999, 0.02);
      out[k] = round(Math.min(1, raw[k] / peaks[k]));
    }
    const silent = raw.level < 0.003;
    if (silent) for (const k of Object.keys(out)) out[k] = 0;

    // a beat: bass jumps well above its recent average, rising, at most ~4 a second
    const now = performance.now();
    history.push(raw.bass);
    if (history.length > 30) history.shift();
    const avg = history.reduce((a, b) => a + b, 0) / history.length;
    const beat = !silent && raw.bass > avg * 1.25 && raw.bass > prevBass && raw.bass > 0.08 && now - lastBeat > 260;
    prevBass = raw.bass;
    if (beat) {
      if (lastBeat && now - lastBeat < 2000) beats.push(now - lastBeat);
      if (beats.length > 16) beats.shift();
      lastBeat = now;
      if (beats.length >= 4) {
        let gap = [...beats].sort((a, b) => a - b)[beats.length >> 1];
        while (gap < 333) gap *= 2;     // fold into 60..180 bpm
        while (gap > 1000) gap /= 2;
        const guess = 60000 / gap;
        bpm = bpm ? bpm + (guess - bpm) * 0.2 : guess;
      }
    }
    if (now - lastBeat > 4000) bpm = 0;

    const spectrum = [];
    const lo = Math.log(40), hi = Math.log(12000);
    for (let i = 0; i < SPECTRUM; i++) {
      const a = Math.exp(lo + (hi - lo) * i / SPECTRUM), b = Math.exp(lo + (hi - lo) * (i + 1) / SPECTRUM);
      spectrum.push(silent ? 0 : round(band([a, b])));
    }
    latest = { source: source.kind, ...out, beat, bpm: Math.round(bpm), spectrum };
    post({ t: 'hear', h: latest });
    button.style.setProperty('--hear', String(out.level));
    const m = panel.querySelector('.meter');
    if (m) { m.style.setProperty('--hear', String(out.level)); if (beat) m.classList.remove('beat'), void m.offsetWidth, m.classList.add('beat'); }
  }

  // ---- after a reload: an input comes back by itself; a screen share needs a click ----
  async function resume() {
    let saved = null;
    try { saved = JSON.parse(localStorage.getItem(KEY) ?? 'null'); } catch { /* ignore */ }
    if (!saved) return;
    if (saved.kind === 'input') { if (!(await listenInput(saved.id, true))) toast('🎧 Press V to start listening again'); }
    else toast("🎧 Press V and pick This laptop's sound to start listening again");
  }

  button.addEventListener('click', toggle);
  return { toggle, close, resume, get on() { return !!source; } };
}

const round = v => Math.round(v * 1000) / 1000;
function esc(s) { return String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]); }
