// Harmony: a slow progression in D minor, two bars per chord. Each chord has
// a five-note "safe" scale, so any pad anyone taps fits whatever is sounding.
// Pitch classes: C=0 … B=11.

export const STEPS_PER_BEAT = 4;          // 16th-note grid
export const STEPS_PER_BAR = 16;
export const BARS_PER_CHORD = 2;
export const STEPS_PER_CHORD = STEPS_PER_BAR * BARS_PER_CHORD;

export const CHORDS = [
  { name: 'Dm9', root: 2, tones: [2, 5, 9, 0, 4], scale: [2, 4, 5, 9, 0] },
  { name: 'B♭maj9', root: 10, tones: [10, 2, 5, 9, 0], scale: [10, 0, 2, 5, 9] },
  { name: 'Fmaj9', root: 5, tones: [5, 9, 0, 4, 7], scale: [5, 7, 9, 0, 2] },
  { name: 'Cadd9', root: 0, tones: [0, 4, 7, 2, 9], scale: [0, 2, 4, 7, 9] },
  { name: 'Dm9', root: 2, tones: [2, 5, 9, 0, 4], scale: [2, 4, 5, 9, 0] },
  { name: 'Gm9', root: 7, tones: [7, 10, 2, 5, 9], scale: [7, 9, 10, 2, 5] },
  { name: 'B♭6/9', root: 10, tones: [10, 2, 5, 7, 0], scale: [10, 0, 2, 5, 7] },
  { name: 'A7sus4', root: 9, tones: [9, 2, 4, 7], scale: [9, 0, 2, 4, 7] },
];

export const chordAt = step => CHORDS[Math.floor(step / STEPS_PER_CHORD) % CHORDS.length];
export const nextChordAt = step => CHORDS[(Math.floor(step / STEPS_PER_CHORD) + 1) % CHORDS.length];

export const mtof = m => 440 * 2 ** ((m - 69) / 12);

/** Every MIDI note from lo to hi (inclusive) whose pitch class is in pcs. */
export function notesIn(pcs, lo, hi) {
  const out = [];
  for (let m = lo; m <= hi; m++) if (pcs.includes(((m % 12) + 12) % 12)) out.push(m);
  return out;
}

/** Grid pad i for a melodic instrument: the i-th safe-scale note from `base` up. */
export function scaleNote(chord, base, i) {
  const list = notesIn(chord.scale, base, base + 48);
  return list[Math.max(0, Math.min(list.length - 1, i))];
}

/** Bass pad i: safe-scale notes starting on the chord root, so pad 0 is always the root. */
export function bassNote(chord, i) {
  const root = 36 + chord.root;                           // C2..B2
  const r = root > 43 ? root - 12 : root;                 // keep it low: G#1..G2
  return notesIn(chord.scale, r, r + 36)[i] ?? r;
}

/** A close, lush voicing of the chord's colour tones around `center` (MIDI). */
export function voicing(chord, center, count = 4) {
  const tones = chord.tones.slice(1, 1 + count);          // leave the root to the bass
  while (tones.length < count) tones.push(chord.tones[tones.length % chord.tones.length]);
  return tones.map(pc => center - 6 + ((pc - (center - 6)) % 12 + 12) % 12).sort((a, b) => a - b);
}

/** Chord tones (all of them) between lo and hi, for choir and arp. */
export const chordNotes = (chord, lo, hi) => notesIn(chord.tones, lo, hi);
