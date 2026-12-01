// Sound Garden: every phone is an instrument, the projector is the band and the garden.
import vn from '/sdk/vibenight.js';
import { BPM, INST } from './shared.js';
import { createEngine } from './audio.js';
import { createBand } from './band.js';
import { createGarden } from './garden.js';

const params = new URLSearchParams(location.search);
const c = vn.canvas({ background: '#04061a' });
const ac = vn.audio();
const engine = createEngine(ac, { bpm: BPM });

// Song time runs on the performance clock; audio is scheduled by mapping it onto
// the AudioContext clock (smoothed, because currentTime moves in render quanta).
let offset = null;
function syncClock() {
  if (ac.state !== 'running') { offset = null; return; }
  const m = ac.currentTime - performance.now() / 1000;
  if (offset == null || Math.abs(m - offset) > 0.05) offset = m;
  else offset += (m - offset) * 0.05;
}
const clock = {
  now: () => performance.now() / 1000,
  toAudio: t => (offset == null ? null : Math.max(ac.currentTime, t + offset)),
};

const garden = createGarden(c);
garden.seedGarden(26);

const band = createBand({
  engine, clock,
  onVisual: ev => garden.event(ev),
  onChord: ch => garden.event({ kind: 'chord', ...ch }),
  onBeat: b => {
    garden.event({ kind: 'beat', ...b });
    if (vn.players.length) vn.toPhone('*', { k: 'beat', b: b.beat, chord: b.chord, next: b.next });
  },
});

// ---- players --------------------------------------------------------------------
const STARTERS = ['bells', 'pads', 'drums', 'pluck', 'bass', 'choir', 'arp'];
vn.onJoin(p => {
  const inst = STARTERS[(p.index ?? 0) % STARTERS.length];
  band.addPlayer(p, inst);
  garden.addPlayer(p, inst);
  vn.toPhone(p.id, { k: 'hi', i: inst });
});
vn.onLeave(p => {
  band.removePlayer(p.id);
  garden.removePlayer(p.id);
});

let ended = false;
vn.onInput((p, input) => {
  if (ended) return;
  if (input.type === 'custom') {
    const d = input.data;
    if (!d || typeof d !== 'object' || typeof d.i !== 'string' || !INST[d.i]) return;
    if (d.k === 'inst') { band.setInstrument(p.id, d.i); garden.setInstrument(p.id, d.i); }
    else if (d.k === 'n') band.tap(p.id, d.i, Math.floor(Number(d.p)));
    else if (d.k === 'xy' && (d.ph === 's' || d.ph === 'm' || d.ph === 'e')) band.xy(p.id, d.i, d.ph, Number(d.x), Number(d.y));
  } else if (input.type === 'touch') {
    // Opened standalone, the mouse is a touchpad: play the player's instrument with it.
    const pl = band.players.get(p.id);
    const inst = INST[pl?.inst ?? 'bells'];
    if (inst.mode === 'grid') {
      if (input.phase !== 'start') return;
      const col = Math.min(inst.cols - 1, Math.floor(input.x * inst.cols));
      const row = Math.min(inst.rows - 1, Math.floor((1 - input.y) * inst.rows));
      band.tap(p.id, inst.id, row * inst.cols + col);
    } else {
      band.xy(p.id, inst.id, { start: 's', move: 'm', end: 'e' }[input.phase] ?? 'm', input.x, 1 - input.y);
    }
  } else if (input.type === 'pad' && !vn.inEngine) {
    // standalone: Z / Space cycles the keyboard player's instrument
    if (input.a && !lastA) {
      const pl = band.players.get(p.id);
      const id = STARTERS[(STARTERS.indexOf(pl?.inst) + 1) % STARTERS.length];
      band.setInstrument(p.id, id);
      garden.setInstrument(p.id, id);
    }
    lastA = input.a;
  }
});
let lastA = false;

vn.onEnd(() => {
  // Let the music ring out and fade; the picture stays (the engine crossfades to the next piece).
  ended = true;
  band.stop();
  engine.fadeOut(ac.currentTime);
});

// ---- go -----------------------------------------------------------------------------
engine.master.gain.setValueAtTime(0, ac.currentTime);
engine.master.gain.linearRampToValueAtTime(0.72, ac.currentTime + 1.5);
syncClock();
band.start();
setInterval(() => { syncClock(); band.tick(); }, 25);

let firstFrame = 0;
vn.loop(dt => {
  syncClock();
  band.tick();
  const now = clock.now();
  firstFrame ||= now;
  const left = vn.timeLeft();
  if (Number.isFinite(left)) {
    const elapsed = now - firstFrame;
    garden.progress = elapsed / Math.max(1, elapsed + left);
  }
  garden.update(now, dt);
  garden.draw(now, dt);
});

if (params.has('demo')) import('./demo.js').then(m => m.startDemo({ band, garden, vn }));
window.__sg = { engine, band, garden, ac, clock };

vn.ready();
