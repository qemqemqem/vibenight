// The band: turns phone input into quantised, in-key notes, keeps the chord
// progression and the ambient bed going, and tells the garden what bloomed.
//
// Time here is "song time" in seconds on the performance clock (clock.now()).
// clock.toAudio(t) converts to AudioContext time, or returns null when audio
// isn't running (then the band still drives the visuals, silently).
import { BPM, INST, padCount } from './shared.js';
import {
  STEPS_PER_BEAT, STEPS_PER_BAR, STEPS_PER_CHORD, chordAt, nextChordAt,
  scaleNote, bassNote, voicing, chordNotes,
} from './music.js';

const SIXTEENTH = 60 / BPM / STEPS_PER_BEAT;
const LOOKAHEAD = 0.2;          // seconds of music scheduled ahead
const HOLD_TIMEOUT = 2.6;       // a held surface with no word from the phone for this long is let go
const DRUMS = ['kick', 'snare', 'clap', 'hat', 'open', 'shaker', 'lowtom', 'hightom', 'rim'];
const RANGES = {                // MIDI range per instrument, for pitch → plant height
  bells: [64, 100], pluck: [55, 88], bass: [32, 60], pads: [50, 76], choir: [55, 84], arp: [48, 88],
};

export function createBand({ engine, clock, rng = Math.random, onVisual = () => {}, onBeat = () => {}, onChord = () => {} }) {
  const players = new Map();      // id → { id, color, pan, inst, held, lastNote: Map(pad → step) }
  let t0 = 0;
  let nextStep = 0;
  let running = false;
  let lastPlayerNote = -Infinity;
  let bed = null;
  let walk = 5;                   // ambient melody's position in the bells scale
  let stopped = false;

  const stepTime = n => t0 + n * SIXTEENTH;
  const audioAt = t => (stopped ? null : clock.toAudio(t));
  const quiet = () => clock.now() - lastPlayerNote > 7;
  const pitch01 = (inst, m) => { const [lo, hi] = RANGES[inst]; return Math.max(0, Math.min(1, (m - lo) / (hi - lo))); };

  /** The first grid step at or after time `after`, on a grid of `div` steps. */
  function gridStep(after, div = 1) {
    let n = Math.ceil((after - t0) / SIXTEENTH / div) * div;
    if (n < 0) n = 0;
    return n;
  }

  function start(at = clock.now() + 0.15) {
    t0 = at;
    nextStep = 0;
    running = true;
  }

  // ---- scheduling ------------------------------------------------------------
  function tick() {
    if (!running) return;
    const now = clock.now();
    // fell far behind (tab hidden, long stall): skip ahead instead of a burst of notes
    if (stepTime(nextStep) < now - 0.5) nextStep = gridStep(now);
    while (stepTime(nextStep) < now + LOOKAHEAD) {
      scheduleStep(nextStep, stepTime(nextStep));
      nextStep++;
    }
    for (const pl of players.values()) {
      if (pl.held && now - pl.held.lastMove > HOLD_TIMEOUT) letGo(pl, now);
    }
    // audio came up mid-chord (e.g. after the first click when opened standalone): start the bed now
    if (!bed && !stopped) {
      const n = gridStep(now + 0.05);
      const at = audioAt(stepTime(n));
      if (at != null) bed = engine.padVoice(voicing(chordAt(n), 60, 4), at, { dest: engine.strips.bed, bright: 0.32, level: 0.85, attack: 2.4 });
    }
  }

  function scheduleStep(n, t) {
    const at = audioAt(t);
    const chord = chordAt(n);
    if (n % STEPS_PER_CHORD === 0) changeChord(n, t, at, chord);
    if (n % STEPS_PER_BEAT === 0) {
      onBeat({ at: t, beat: (n / STEPS_PER_BEAT) % 4, bar: Math.floor(n / STEPS_PER_BAR), chord: chord.name, next: nextChordAt(n).name });
    }
    // arpeggiators
    for (const pl of players.values()) {
      const h = pl.held;
      if (!h || h.inst !== 'arp' || n < h.startStep) continue;
      const div = h.x < 0.34 ? 4 : h.x < 0.67 ? 2 : 1;          // quarters, eighths or sixteenths
      if ((n - h.startStep) % div) continue;
      const base = Math.round(48 + h.y * 26);
      const tones = chordNotes(chord, base, base + 19);
      if (!tones.length) continue;
      const k = h.arpIdx++;
      const cycle = tones.length * 2 - 2 || 1;                     // up and down
      const pos = k % cycle;
      const m = tones[pos < tones.length ? pos : cycle - pos];
      if (at != null) engine.lead(m, at, { pan: pl.pan, bright: 0.25 + h.x * 0.75, len: SIXTEENTH * div * 0.7, vel: k % 4 === 0 ? 1 : 0.8 });
      onVisual({ kind: 'note', inst: 'arp', pid: pl.id, color: pl.color, pitch: pitch01('arp', m), at: t });
    }
    ambient(n, t, at, chord);
  }

  function changeChord(n, t, at, chord) {
    onChord({ at: t, chord: chord.name, next: nextChordAt(n).name, index: Math.floor(n / STEPS_PER_CHORD) });
    if (at != null) {
      const old = bed;
      bed = engine.padVoice(voicing(chord, 60, 4), at, { dest: engine.strips.bed, bright: 0.32, level: 0.85, attack: n === 0 ? 2.4 : 1.4, pan: 0 });
      old?.release(at + 0.2, 0.9);
      engine.drone(bassNote(chord, 0), at, STEPS_PER_CHORD * SIXTEENTH);
    }
    // held pads and choir follow the chord
    for (const pl of players.values()) {
      const h = pl.held;
      if (h?.voice && h.startStep <= n) retune(pl, n, at);
    }
  }

  // Gentle generative music, so the garden is lovely with nobody playing.
  function ambient(n, t, at, chord) {
    const density = quiet() ? 1 : 0.3;
    const bar = Math.floor(n / STEPS_PER_BAR);
    const inBar = n % STEPS_PER_BAR;
    const phraseOn = (bar * 7 + 3) % 5 !== 0 && (bar * 7 + 3) % 5 !== 3;     // rests between phrases
    // melody on eighths, a gentle random walk through the scale
    if (n % 2 === 0 && phraseOn && rng() < 0.36 * density) {
      walk = Math.max(0, Math.min(11, walk + [-2, -1, -1, 1, 1, 2, 0][Math.floor(rng() * 7)]));
      const useBells = bar % 4 < 2;
      const m = useBells ? scaleNote(chord, 64, walk) : scaleNote(chord, 60, walk);
      const pan = (rng() - 0.5) * 1.2;
      if (at != null) (useBells ? engine.bell : engine.pluck)(m, at, { vel: 0.5 + rng() * 0.25, pan });
      onVisual({ kind: 'note', inst: useBells ? 'bells' : 'pluck', pid: null, pitch: pitch01(useBells ? 'bells' : 'pluck', m), at: t, x: 0.5 + pan * 0.6 });
    }
    // a low pluck on the downbeat
    if (inBar === 0 && rng() < 0.6 * density) {
      const m = scaleNote(chord, 50, Math.floor(rng() * 3));
      if (at != null) engine.pluck(m, at, { vel: 0.55, pan: (rng() - 0.5) * 0.5 });
      onVisual({ kind: 'note', inst: 'pluck', pid: null, pitch: pitch01('pluck', m), at: t });
    }
    // now and then a choir swell on a chord change
    if (n % STEPS_PER_CHORD === 0 && n > 0 && rng() < 0.4 * density) {
      const tones = chordNotes(chord, 62, 78);
      const m = tones[Math.floor(rng() * tones.length)];
      const h = chordNotes(chord, m - 9, m - 3).pop() ?? m - 12;
      if (at != null) {
        const v = engine.choirVoice(m, h, at, { vowel: 0.1 + rng() * 0.3, level: 0.5, attack: 0.7, pan: (rng() - 0.5) * 0.8 });
        v.release(at + SIXTEENTH * 20, 0.9);
      }
      onVisual({ kind: 'note', inst: 'choir', pid: null, pitch: pitch01('choir', m), at: t });
    }
    // a soft shaker shimmer when the room is quiet
    if (density === 1 && n % 2 === 1 && bar % 8 >= 4 && rng() < 0.5) {
      if (at != null) engine.drum('shaker', at, { vel: 0.25 + rng() * 0.15, pan: 0.3 });
    }
  }

  // ---- players --------------------------------------------------------------------
  function addPlayer(p, inst) {
    if (players.has(p.id)) return players.get(p.id);
    const pl = { id: p.id, color: p.color, inst, pan: ((p.index * 0.618) % 1) * 1.2 - 0.6, held: null, lastNote: new Map() };
    players.set(p.id, pl);
    return pl;
  }

  function removePlayer(id) {
    const pl = players.get(id);
    if (!pl) return;
    letGo(pl, clock.now());
    players.delete(id);
  }

  function setInstrument(id, inst) {
    const pl = players.get(id);
    if (!pl || !INST[inst]) return;
    if (pl.held && pl.held.inst !== inst) letGo(pl, clock.now());
    pl.inst = inst;
  }

  /** A grid pad tap: quantised to the next sixteenth (eighth for bass). */
  function tap(id, inst, pad) {
    const pl = players.get(id);
    const def = INST[inst];
    if (!pl || !def || def.mode !== 'grid' || !(pad >= 0 && pad < padCount(def))) return;
    pl.inst = inst;
    const now = clock.now();
    lastPlayerNote = now;
    let n = gridStep(now + 0.03, inst === 'bass' ? 2 : 1);
    // no machine-gunning: the same pad once per step, at most three notes per step
    const key = `${inst}:${pad}`;
    if (pl.lastNote.get(key) === n) return;
    let count = 0;
    for (const v of pl.lastNote.values()) if (v === n) count++;
    if (count >= 3) return;
    pl.lastNote.set(key, n);
    if (pl.lastNote.size > 40) pl.lastNote.clear();

    const t = stepTime(n);
    const at = audioAt(t);
    const chord = chordAt(n);
    let m = null;
    if (inst === 'drums') {
      if (at != null) engine.drum(DRUMS[pad], at, { pan: pl.pan * 0.3 });
      onVisual({ kind: 'drum', inst, drum: DRUMS[pad], pid: id, color: pl.color, at: t });
      return;
    }
    if (inst === 'bells') { m = scaleNote(chord, 64, pad); if (at != null) engine.bell(m, at, { pan: pl.pan }); }
    else if (inst === 'pluck') { m = scaleNote(chord, 55, pad); if (at != null) engine.pluck(m, at, { pan: pl.pan }); }
    else if (inst === 'bass') { m = bassNote(chord, pad); if (at != null) engine.bass(m, at, { owner: id }); }
    onVisual({ kind: 'note', inst, pid: id, color: pl.color, pitch: pitch01(inst, m), at: t });
  }

  /** An XY surface: s(tart) / m(ove) / e(nd); x, y in 0..1 with y = 1 at the top. */
  function xy(id, inst, ph, x, y) {
    const pl = players.get(id);
    const def = INST[inst];
    if (!pl || !def || def.mode !== 'xy') return;
    const now = clock.now();
    x = clamp01(x); y = clamp01(y);
    if (ph === 'e') { if (pl.held?.inst === inst) letGo(pl, now); return; }
    lastPlayerNote = now;
    if (pl.held && pl.held.inst !== inst) letGo(pl, now);
    pl.inst = inst;
    let h = pl.held;
    if (!h) {
      const n = gridStep(now + 0.03, 2);
      h = pl.held = { inst, x, y, startStep: n, lastMove: now, arpIdx: 0, voice: null, notesKey: '' };
      if (inst !== 'arp') startVoice(pl, n);
      onVisual({ kind: 'hold', ph: 's', inst, pid: id, color: pl.color, x, y, at: stepTime(n) });
      return;
    }
    h.lastMove = now;
    h.x = x; h.y = y;
    if (h.voice) {
      const n = Math.max(h.startStep, gridStep(now + 0.03, 2));
      const at = audioAt(stepTime(n));
      if (at != null) {
        if (inst === 'pads') h.voice.setBright(x, audioAt(now + 0.02) ?? at);
        else h.voice.setVowel(x, audioAt(now + 0.02) ?? at);
      }
      retune(pl, n, at);
    }
    onVisual({ kind: 'hold', ph: 'm', inst, pid: id, color: pl.color, x, y, at: Math.max(now, stepTime(h.startStep)) });
  }

  function heldNotes(h, chord) {
    if (h.inst === 'pads') return voicing(chord, Math.round(50 + h.y * 24), 4);
    const tones = chordNotes(chord, 57, 84);
    const m = tones[Math.min(tones.length - 1, Math.floor(h.y * tones.length))];
    const below = chordNotes(chord, m - 9, m - 3);
    return [m, below.length ? below[below.length - 1] : m - 12];
  }

  function startVoice(pl, n) {
    const h = pl.held;
    const t = stepTime(n);
    const at = audioAt(t);
    const notes = heldNotes(h, chordAt(n));
    h.notesKey = notes.join(',');
    if (at == null) return;
    h.voice = h.inst === 'pads'
      ? engine.padVoice(notes, at, { pan: pl.pan, bright: h.x })
      : engine.choirVoice(notes[0], notes[1], at, { pan: pl.pan, vowel: h.x });
    // if a chord change was already scheduled after this start, catch up with it
    const nextChange = Math.ceil((n + 1) / STEPS_PER_CHORD) * STEPS_PER_CHORD;
    if (nextChange < nextStep) retune(pl, nextChange, audioAt(stepTime(nextChange)));
  }

  function retune(pl, n, at) {
    const h = pl.held;
    if (!h?.voice) return;
    const notes = heldNotes(h, chordAt(n));
    const key = notes.join(',');
    if (key === h.notesKey) return;
    h.notesKey = key;
    if (at != null) h.voice.setNotes(notes, at, h.inst === 'pads' ? 0.09 : 0.05);
  }

  function letGo(pl, now) {
    const h = pl.held;
    if (!h) return;
    pl.held = null;
    if (h.voice) h.voice.release(clock.toAudio(Math.max(now, stepTime(h.startStep) + 0.05)) ?? engine.ac.currentTime);
    // never before its start, which was quantised into the future
    onVisual({ kind: 'hold', ph: 'e', inst: h.inst, pid: pl.id, color: pl.color, at: Math.max(now, stepTime(h.startStep)) });
  }

  /** The piece is ending: no new notes, let held voices go (the engine fades the rest). */
  function stop() {
    const now = clock.now();
    for (const pl of players.values()) letGo(pl, now);
    const at = clock.toAudio(now);
    if (bed && at != null) bed.release(at, 0.8);
    stopped = true;
    running = false;
  }

  return {
    start, tick, stop, addPlayer, removePlayer, setInstrument, tap, xy,
    get players() { return players; },
    get step() { return Math.max(0, Math.floor((clock.now() - t0) / SIXTEENTH)); },
    get quiet() { return quiet(); },
  };
}

const clamp01 = v => Math.max(0, Math.min(1, Number(v) || 0));
