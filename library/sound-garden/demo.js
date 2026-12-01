// ?demo: seven pretend players jamming, one per instrument. Used to take the
// thumbnail and to load-test the audio graph; never active in the engine.
const NAMES = ['Ada', 'Bo', 'Cy', 'Dee', 'Eli', 'Fay', 'Gus'];
const INSTS = ['bells', 'pads', 'drums', 'pluck', 'bass', 'choir', 'arp'];

export function startDemo({ band, garden, vn }) {
  const ids = INSTS.map((inst, i) => {
    const p = { id: `demo-${i}`, name: NAMES[i], color: vn.palette[i], index: i + 1 };
    band.addPlayer(p, inst);
    garden.addPlayer(p, inst);
    return p.id;
  });
  const id = inst => ids[INSTS.indexOf(inst)];
  let last = -1;
  let walk = 4;
  setInterval(() => {
    const s = band.step;
    if (s === last) return;
    last = s;
    const t = s % 16;
    // drums: a laid-back groove
    if (t === 0 || t === 10) band.tap(id('drums'), 'drums', 0);
    if (t === 4 || t === 12) band.tap(id('drums'), 'drums', t === 12 && s % 32 > 16 ? 2 : 1);
    if (t % 2 === 0) band.tap(id('drums'), 'drums', t === 14 ? 4 : 3);
    // bass on the beat, mostly roots
    if (t % 8 === 0 || t === 14) band.tap(id('bass'), 'bass', t === 14 ? 2 : (s % 64 < 32 ? 0 : 1));
    // bells wander
    if (s % 3 === 0 && Math.random() < 0.8) {
      walk = Math.max(0, Math.min(11, walk + [-2, -1, 1, 2][Math.floor(Math.random() * 4)]));
      band.tap(id('bells'), 'bells', walk);
    }
    // plucks syncopate
    if ([2, 7, 11, 14].includes(t)) band.tap(id('pluck'), 'pluck', Math.floor(Math.random() * 12));
    // held surfaces
    const ph = s / 16;
    band.xy(id('pads'), 'pads', s === 0 ? 's' : 'm', 0.5 + 0.4 * Math.sin(ph * 0.7), 0.4 + 0.3 * Math.sin(ph * 0.3));
    if (s % 48 < 32) band.xy(id('choir'), 'choir', 'm', 0.3 + 0.3 * Math.sin(ph), 0.5 + 0.3 * Math.sin(ph * 0.5));
    else band.xy(id('choir'), 'choir', 'e', 0, 0);
    band.xy(id('arp'), 'arp', 'm', 0.8, 0.45 + 0.2 * Math.sin(ph * 0.4));
  }, 20);
}
