// Live-tunable settings: the knobs we expect to turn while the party runs.
// Edit them from an admin phone (⚙️ Settings), or in DATA_DIR/settings.json
// before starting. Changes apply immediately and are saved.
//
// Run lengths apply from the next piece; pace and vote rules apply at once.
import { SLUG_RE } from './manifest.js';

export const SETTINGS = {
  // '' = everything; else a party's slug (parties.js)
  party: { default: '', type: 'party', group: 'What plays', label: 'Party', help: "Guests see and play only the party's pieces. You can still play anything from the library." },
  playVibes: { default: true, type: 'bool', group: 'What plays', label: '👀 Vibes', help: 'Just watch: visuals with no phone controls. Vibes only = background mode.' },
  playToys: { default: true, type: 'bool', group: 'What plays', label: '🧸 Toys', help: 'Drop-in, no winning: paint, herd, make music.' },
  playGames: { default: true, type: 'bool', group: 'What plays', label: '🎮 Games', help: 'Players and a winner. Games only = rapid-fire party games.' },
  phoneIdleMinutes: { default: 5, min: 1, max: 60, step: 1, group: 'What plays', label: 'A phone is idle after (min)', help: 'Only Vibes play while no phone is in use. A phone left open and untouched this long stops counting.' },

  minSeconds: { default: 30, min: 5, max: 300, step: 5, group: 'Run length', label: 'Shortest run (s)', help: 'Timer pieces run at least this long at 1× pace, whatever their vibe.yaml says.' },
  maxSeconds: { default: 60, min: 10, max: 600, step: 5, group: 'Run length', label: 'Longest run (s)', help: 'Timer pieces are capped at this.' },
  maxGameSeconds: { default: 300, min: 30, max: 900, step: 15, group: 'Run length', label: 'Game cap (s)', help: 'Self-ending games are stopped by this time.' },
  lobbySeconds: { default: 0, min: 0, max: 60, step: 1, group: 'Run length', label: 'Lobby length (s)', help: '0 = each game decides.' },

  idleRate: { default: 1.75, min: 1, max: 4, step: 0.05, group: 'Pace', label: 'Quiet-room speed (×)', help: 'Clock speed when no phone is interacting.' },
  busyRate: { default: 0.5, min: 0.1, max: 1, step: 0.05, group: 'Pace', label: 'Busy-room speed (×)', help: 'Clock speed with three or more engaged phones.' },
  idleEndSeconds: { default: 20, min: 0, max: 120, step: 5, group: 'Pace', label: 'End idle games after (s)', help: 'Self-ending games with players end after this long with no input. 0 = never.' },
  holdWhileActive: { default: false, type: 'bool', group: 'Pace', label: 'Stay while people play', help: "When a piece's time is up, keep it on while anyone is still playing or reacting; move on once the room settles." },
  settleSeconds: { default: 20, min: 5, max: 120, step: 5, group: 'Pace', label: 'Room has settled after (s)', help: 'With "Stay while people play": move on once nobody has played or reacted for this long.' },
  holdMaxSeconds: { default: 600, min: 30, max: 1800, step: 30, group: 'Pace', label: 'Longest overtime (s)', help: 'With "Stay while people play": move on after this much extra time however busy the room is.' },

  skipFraction: { default: 0.5, min: 0.05, max: 1, step: 0.05, group: 'Votes', label: 'Skip votes needed (share)', help: 'Share of connected phones that must vote skip. 0.5 = half.' },
  skipBoost: { default: 2, min: 0, max: 6, step: 0.25, group: 'Votes', label: 'Skip votes speed up (×)', help: 'Each skip vote speeds the clock: speed × (1 + this × votes / votes needed). 2 = one vote of three makes it 1.7× faster. 0 = votes only skip.' },
  lingerStepSeconds: { default: 15, min: 0, max: 120, step: 5, group: 'Votes', label: 'Linger adds (s per vote)', help: 'Each linger vote adds this much to a timer piece.' },
  newcomerSeconds: { default: 10, min: 0, max: 120, step: 5, group: 'Votes', label: 'A newcomer adds (s)', help: 'When a new phone arrives, or someone joins the game, mid-piece: this much more time (once per phone per piece). 0 = off.' },
  lingerMax: { default: 1, min: 0, max: 4, step: 0.25, group: 'Votes', label: 'Linger cap (× run length)', help: '1 = lingering can at most double a run.' },

  showEvery: { default: 2, min: 0, max: 10, step: 1, group: 'Party points', label: 'Podium after every (games)', help: 'Between games, the screen shows who is winning, and sometimes a highlight from earlier, after this many games that gave points. 0 = only when you ask for it (🏆).' },

  showQr: { default: false, type: 'bool', group: 'Projector', label: 'Show the join QR code', help: 'A QR code for the phone page in the bottom-right corner.' },

  freshFirst: { default: true, type: 'bool', group: 'Rotation', label: 'New pieces play next', help: 'A piece that was just merged or updated jumps the queue.' },
  recencyBoost: { default: 3, min: 0, max: 10, step: 0.5, group: 'Rotation', label: 'Recent-piece boost (×)', help: 'Extra shuffle weight for recently built pieces (0 = off).' },
  recencyMinutes: { default: 30, min: 1, max: 240, step: 1, group: 'Rotation', label: 'Counts as recent for (min)', help: 'The boost fades over about this long.' },
  transitionSeconds: { default: 1, min: 0, max: 10, step: 0.5, group: 'Rotation', label: 'Pause between pieces (s)', help: 'Time from one piece ending to the next one loading.' },
};

export function defaultSettings() {
  return Object.fromEntries(Object.entries(SETTINGS).map(([k, s]) => [k, s.default]));
}

// Validate a partial update. Returns { clean, errors }. Unknown keys and bad values are reported.
export function validateSettings(patch) {
  const clean = {};
  const errors = [];
  if (!patch || typeof patch !== 'object') return { clean, errors: ['settings must be an object'] };
  for (const [k, v] of Object.entries(patch)) {
    const s = SETTINGS[k];
    if (!s) { errors.push(`unknown setting "${k}"`); continue; }
    if (s.type === 'bool') {
      if (typeof v !== 'boolean') errors.push(`${k} must be true or false`);
      else clean[k] = v;
      continue;
    }
    if (s.type === 'party') {
      if (typeof v !== 'string' || (v && !SLUG_RE.test(v))) errors.push(`${k} must be a party's slug, or empty for everything`);
      else clean[k] = v;
      continue;
    }
    const n = typeof v === 'string' ? Number(v) : v;
    if (typeof n !== 'number' || !Number.isFinite(n) || n < s.min || n > s.max) {
      errors.push(`${k} must be a number from ${s.min} to ${s.max}`);
      continue;
    }
    clean[k] = n;
  }
  return { clean, errors };
}
