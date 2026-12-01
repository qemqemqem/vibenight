// Shared by the projector piece and the phone controller: the instruments and
// the messages between them.
//
// phone → piece (vnc.send):
//   { k: 'inst', i }                       picked an instrument
//   { k: 'n', i, p }                       tapped grid pad p of instrument i
//   { k: 'xy', i, ph: 's'|'m'|'e', x, y }  XY surface: start / move / end, x and y in 0..1 (y up = 1)
// piece → phone (vn.toPhone):
//   { k: 'hi', i }                         your starting instrument
//   { k: 'beat', b, chord, next }          every beat: beat in bar (0..3), current and next chord names

export const BPM = 90;
export const KEY_NAME = 'D minor';

// mode 'grid': cols × rows pads, pad 0 bottom-left, rising to the right then up.
// mode 'xy': a held surface; x and y shape the sound while you hold.
export const INSTRUMENTS = [
  { id: 'bells', name: 'Bells', emoji: '🔔', mode: 'grid', cols: 3, rows: 4, plant: 'bellflowers', tip: 'FM glass bells' },
  { id: 'pads', name: 'Pads', emoji: '☁️', mode: 'xy', plant: 'vines', tip: 'hold · ↑ higher · → brighter' },
  { id: 'drums', name: 'Drums', emoji: '🥁', mode: 'grid', cols: 3, rows: 3, plant: 'mushrooms & grass', tip: 'locked to the groove',
    labels: ['Kick', 'Snare', 'Clap', 'Hat', 'Open hat', 'Shaker', 'Low tom', 'High tom', 'Rim'] },
  { id: 'pluck', name: 'Pluck', emoji: '🌼', mode: 'grid', cols: 3, rows: 4, plant: 'daisies', tip: 'filtered plucks' },
  { id: 'bass', name: 'Bass', emoji: '🍄', mode: 'grid', cols: 2, rows: 4, plant: 'mushrooms', tip: 'follows the chords' },
  { id: 'choir', name: 'Choir', emoji: '🌙', mode: 'xy', plant: 'lantern lilies', tip: 'hold · ↑ higher · ← oo … ee →' },
  { id: 'arp', name: 'Arp', emoji: '✨', mode: 'xy', plant: 'ferns', tip: 'hold · ↑ higher · → faster' },
];

export const INST = Object.fromEntries(INSTRUMENTS.map(i => [i.id, i]));
export const padCount = inst => (inst.mode === 'grid' ? inst.cols * inst.rows : 0);
