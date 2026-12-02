// Every released drawing, kept in this projector browser's localStorage, so the next play can
// start with creatures people drew before instead of the built-in doodles.
//
// A record: { strokes: [[x, y, …], …] (0..1, 3 decimals), colors: ['#rrggbb', …] (resolved, one per
// stroke), color, name (the artist), arch, features, kind, t (ms since 1970) }.
// The last MAX_SAVED are kept, oldest dropped first, and the whole list stays under MAX_CHARS.
// Storage can be missing, full or blocked (private windows, tests): every access is guarded and
// the piece carries on without it.
//
// This is per projector browser. A shared gallery across projectors would need an engine API.

const KEY = 'sketch-swarm:drawings:v1';
const MAX_SAVED = 200;
const MAX_CHARS = 2_000_000;   // ≈ 4 MB of UTF-16, under the usual 5 MB origin quota

const storage = () => { try { return globalThis.localStorage ?? null; } catch { return null; } };

const HEX = /^#[0-9a-f]{6}$/i;
function valid(r) {
  return r && typeof r === 'object' && Array.isArray(r.strokes) && r.strokes.length > 0 &&
    r.strokes.every(s => Array.isArray(s) && s.length >= 2 && s.every(Number.isFinite)) &&
    (!r.colors || Array.isArray(r.colors));
}

export function loadDrawings() {
  const st = storage();
  if (!st) return [];
  try {
    const list = JSON.parse(st.getItem(KEY) || '[]');
    return Array.isArray(list) ? list.filter(valid) : [];
  } catch { return []; }
}

export function saveDrawing({ strokes, colors, color, name, arch, features, kind }) {
  const st = storage();
  if (!st) return false;
  const r3 = v => Math.round(v * 1000) / 1000;
  const rec = {
    strokes: strokes.map(s => Array.from(s, r3)),
    colors: strokes.map((_, i) => (HEX.test(colors?.[i] ?? '') ? colors[i] : HEX.test(color) ? color : null)),
    color: HEX.test(color) ? color : null, name: String(name ?? '').slice(0, 18), arch, features, kind, t: Date.now(),
  };
  let list = [...loadDrawings(), rec];
  if (list.length > MAX_SAVED) list = list.slice(-MAX_SAVED);
  for (let tries = 0; tries < 6 && list.length; tries++) {
    const json = JSON.stringify(list);
    if (json.length <= MAX_CHARS) {
      try { st.setItem(KEY, json); return true; } catch { /* quota: drop the oldest quarter and retry */ }
    }
    list = list.slice(Math.ceil(list.length / 4));
  }
  return false;
}

// Pick up to `n` saved drawings for the starting pond: a mix of body plans, leaning to recent ones.
// `archOf(record)` gives a record's body plan; `rand` is the play's random source.
export function pickStarters(list, n, archOf, rand) {
  const groups = new Map();
  [...list].sort((a, b) => (b.t ?? 0) - (a.t ?? 0)).slice(0, 80).forEach(r => {
    const a = archOf(r);
    if (!groups.has(a)) groups.set(a, []);
    groups.get(a).push(r);
  });
  const out = [], used = new Map();
  while (out.length < n && groups.size) {
    // the body plan picked least so far (ties at random), then a recent drawing of it
    let best = null, bestN = Infinity;
    for (const a of groups.keys()) {
      const c = (used.get(a) ?? 0) + rand() * 0.5;
      if (c < bestN) { bestN = c; best = a; }
    }
    const g = groups.get(best);
    const i = Math.floor(rand() ** 2 * g.length);   // squared: favours the front (newest)
    out.push(g.splice(i, 1)[0]);
    used.set(best, (used.get(best) ?? 0) + 1);
    if (!g.length) groups.delete(best);
  }
  return out;
}
