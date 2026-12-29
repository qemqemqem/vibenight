// The rules of Gossip Chain, with no screen in sight: how many steps there's time for, who gets which chain next,
// which chains the big screen plays back, and the points. rules.test.js covers this file.
//
// A chain is { id, links }. A link is { key, by, kind: 'write' | 'draw' | 'tell', text | strokes, hearts: Set }.

export const TEXT_MAX = 90;

// Seconds
export const WRITE = 30, DRAW = 50, TELL = 25;   // one step each: the first sentence, a drawing, saying what a drawing shows
export const GAP = 2;                            // after each step: the last hand-ins, and passing it on
export const ENDING = 15;                        // before the first chain, the points, and some to spare
export const PAGE = 9;                           // a page of chains that aren't played back step by step
export const SHOW_MAX = 215;                     // the longest the playback goes on, however much time there is
const OPEN = 1, SENTENCE = 3, DRAWING = 4.4, VERDICT = 6.6;

const drawingsIn = steps => Math.floor(steps / 2);
export const chainTime = steps => OPEN + (steps - drawingsIn(steps)) * SENTENCE + drawingsIn(steps) * DRAWING + VERDICT;
export const workTime = (steps, speed = 1) => (steps ? (WRITE + drawingsIn(steps) * (DRAW + TELL)) * speed + steps * GAP : 0);

/**
 * How long the chains get, for a game of `time` seconds with n people. Always odd, so a chain starts and ends with a
 * sentence. It's the most steps that leave room to play back three chains. A chain of nine only suits a room of nine or
 * more, where nobody meets a chain twice.
 */
export function makePlan(time, n) {
  const show = steps => Math.min(3, Math.max(1, n)) * chainTime(steps) * 0.85;
  for (const steps of n >= 9 ? [9, 7, 5] : [7, 5]) {
    for (const speed of steps === 5 ? [1, 0.9, 0.8] : [1]) if (workTime(steps, speed) + show(steps) + ENDING <= time) return { steps, speed };
  }
  const speed = (time - ENDING - chainTime(3) - 3 * GAP) / workTime(3);
  return { steps: 3, speed: Math.max(0.3, Math.min(1, speed)) };
}
/** Partway through: how many steps are still worth playing, when `left` were planned. Drops two at a time. */
export function stepsLeft(time, left, speed) {
  const need = k => { const d = Math.ceil(k / 2); return d * DRAW * speed + (k - d) * TELL * speed + k * GAP; };
  let k = left;
  while (k > 0 && need(k) + ENDING + chainTime(3) > time) k -= 2;
  return Math.max(0, k);
}

/**
 * Drawing and telling take turns. But if hardly any chain is ready for the next turn (nobody drew anything, say), the
 * same kind of step comes round again. null when there's nothing to pass on.
 */
export function nextKind(chains, last, people) {
  if (!chains.length) return null;
  const pics = chains.filter(c => c.links.at(-1).kind === 'draw').length, ready = { tell: pics, draw: chains.length - pics };
  const turn = last === 'draw' ? 'tell' : 'draw', other = last === 'draw' ? 'draw' : 'tell';
  return ready[turn] * 2 >= Math.min(people, chains.length) || ready[turn] >= ready[other] ? turn : other;
}

/** The cheapest way to give each row a column of its own (Hungarian method). cost[row][col]; needs rows <= cols. */
export function match(cost) {
  const n = cost.length, m = cost[0]?.length ?? 0, U = Array(n + 1).fill(0), V = Array(m + 1).fill(0), P = Array(m + 1).fill(0), way = Array(m + 1).fill(0);
  for (let i = 1; i <= n; i++) {
    P[0] = i;
    let j0 = 0;
    const min = Array(m + 1).fill(Infinity), used = Array(m + 1).fill(false);
    do {
      used[j0] = true;
      const i0 = P[j0];
      let d = Infinity, j1 = 0;
      for (let j = 1; j <= m; j++) {
        if (used[j]) continue;
        const cur = cost[i0 - 1][j - 1] - U[i0] - V[j];
        if (cur < min[j]) { min[j] = cur; way[j] = j0; }
        if (min[j] < d) { d = min[j]; j1 = j; }
      }
      for (let j = 0; j <= m; j++) if (used[j]) { U[P[j]] += d; V[j] -= d; } else min[j] -= d;
      j0 = j1;
    } while (P[j0]);
    do { const j1 = way[j0]; P[j0] = P[j1]; j0 = j1; } while (j0);
  }
  const out = Array(n).fill(-1);
  for (let j = 1; j <= m; j++) if (P[j]) out[P[j] - 1] = j - 1;
  return out;
}

/** How bad it is to give this chain to this person: 0 if it's new to them, worse the sooner they last had it. */
export function strain(chain, id) {
  const back = [...chain.links].reverse().findIndex(l => l.by === id) + 1;
  return back === 0 ? 0 : back === 1 ? 10_000 : 100 + 900 / back;
}

/**
 * Deal the chains out for a step. people: ids. met(id, from): how often id has already had something from that person.
 * Returns a Map id → chain. Everyone gets one as long as any chain needs this kind of step:
 *   too few chains → some go to two people, and split in two from here;
 *   too many → the longest ones sit this step out.
 */
export function deal(chains, people, kind, rnd, met = () => 0) {
  const ready = shuffled(chains.filter(c => (c.links.at(-1).kind === 'draw') === (kind === 'tell')), rnd);
  if (!ready.length || !people.length) return new Map();
  ready.sort((a, b) => a.links.length - b.links.length);
  const slots = Array.from({ length: people.length }, (_, i) => ready[i % ready.length]);
  const jitter = slots.map(() => rnd());
  const got = match(people.map((id, i) => slots.map((c, j) => strain(c, id) + 3 * met(id, c.links.at(-1).by) + ((jitter[j] * 7 + i * 0.37) % 1))));
  return new Map(people.map((id, i) => [id, slots[got[i]]]));
}
/** A chain for someone who walks in during a step: the one that's newest to them and has the fewest people on it. */
export function dealOne(chains, id, busy, rnd) {
  return shuffled(chains, rnd).sort((a, b) => strain(a, id) + 50 * busy(a) - strain(b, id) - 50 * busy(b))[0] ?? null;
}
export function shuffled(list, rnd) {
  const a = [...list];
  for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(rnd() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; }
  return a;
}

/**
 * What the big screen plays back in `time` seconds: [{ full: chain } | { page: [chains] }], and how fast.
 * Chains are chosen so that as many people as possible see something of theirs. If they don't all fit step by step,
 * some go up whole, three to a page (two when they're long).
 */
export function planShow(chains, time) {
  const left = chains.filter(c => c.links.length > 1), seen = new Set(), keys = new Set(), order = [];
  let cover = 0;
  while (left.length) {
    const worth = c => { const by = new Set(c.links.map(l => l.by)); return [...by].filter(id => !seen.has(id)).length * 10 + c.links.length - 3 * c.links.filter(l => keys.has(l.key)).length; };
    left.sort((a, b) => worth(b) - worth(a));
    const c = left.shift(), before = seen.size;
    for (const l of c.links) { seen.add(l.by); keys.add(l.key); }
    order.push(c);
    if (seen.size > before) cover = order.length;
  }
  if (!order.length) return { shows: [], speed: 1 };
  const longest = Math.max(...order.map(c => c.links.length)), perPage = longest > 5 ? 2 : 3;
  const cost = (full, speed) => order.slice(0, full).reduce((s, c) => s + chainTime(c.links.length), 0) * speed;
  const pages = full => Math.ceil(Math.max(0, cover - full) / perPage);
  let best = null;
  for (const speed of [1, 0.92, 0.85]) {
    for (let full = order.length; full >= 0; full--) {
      if (cost(full, speed) + pages(full) * PAGE > time) continue;
      if (!best || full > best.full) best = { full, speed };
      break;
    }
    if (best && best.full >= Math.min(3, order.length)) break;
  }
  best ??= { full: 1, speed: 0.85 };
  let spare = time - cost(best.full, best.speed), n = pages(best.full);
  while (n < 3 && (n + 1) * PAGE <= spare && best.full + n * perPage < order.length) n++;
  const rest = order.slice(best.full, best.full + n * perPage);
  const shows = order.slice(0, best.full).map(full => ({ full }));
  const paged = Array.from({ length: Math.ceil(rest.length / perPage) }, (_, i) => ({ page: rest.slice(i * perPage, (i + 1) * perPage) }));
  // With time to spare and every chain up, take it slower.
  if (best.full === order.length) while (best.speed < 1.3 && cost(best.full, best.speed + 0.05) <= time) best.speed += 0.05;
  // The show ends on a chain that's told step by step.
  shows.splice(Math.max(0, shows.length - 1), 0, ...paged);
  return { shows, speed: best.speed };
}

export const HEART = 100, INTACT = 100;
/** Everyone's points: [{ id, drawings, sentences, intact, total, rank }], best first. links: each link once. */
export function tally(ids, links, intactChains) {
  const rows = ids.map(id => {
    const mine = links.filter(l => l.by === id), hearts = kind => mine.filter(l => (l.kind === 'draw') === kind).reduce((n, l) => n + l.hearts.size, 0) * HEART;
    const intact = intactChains.filter(c => c.links.some(l => l.by === id)).length * INTACT, drawings = hearts(true), sentences = hearts(false);
    return { id, drawings, sentences, intact, total: drawings + sentences + intact };
  }).sort((a, b) => b.total - a.total);
  for (const r of rows) r.rank = 1 + rows.filter(o => o.total > r.total).length;
  return rows;
}

/** Cut to n letters at the end of a word. */
export function shorten(text, n) {
  if (text.length <= n) return text;
  const cut = text.slice(0, n - 1), at = cut.lastIndexOf(' ');
  return `${(at > n / 2 ? cut.slice(0, at) : cut).replace(/[\s,.;:!?]+$/, '')}…`;
}
/** Two texts that share n letters: neither is cut more than it has to be. */
export function share(a, b, n) {
  const half = Math.floor(n / 2), forA = Math.max(half, n - b.length);
  const A = shorten(a, forA);
  return [A, shorten(b, n - A.length)];
}

const NUMBERS = ['No', 'One', 'Two', 'Three', 'Four'];
/**
 * The moments worth bringing up again later tonight: at most a chain and a drawing, and only ones the room loved.
 * people: how many were there to give hearts. Each is { text, players, link: the drawing to show }.
 */
export function moments(chains, survived, people) {
  const others = Math.max(1, people - 1), out = [], sum = c => c.links.reduce((n, l) => n + l.hearts.size, 0) / c.links.length;
  const pics = c => c.links.filter(l => l.kind === 'draw'), best = links => [...links].sort((a, b) => b.hearts.size - a.hearts.size)[0];
  const chain = chains.filter(c => c.links.length >= 3 && c.links.at(-1).kind === 'tell' && sum(c) >= others * 0.25).sort((a, b) => sum(b) - sum(a))[0];
  if (chain) {
    const [a, z] = [chain.links[0], chain.links.at(-1)], n = pics(chain).length, later = `${NUMBERS[n] ?? n} ${n === 1 ? 'drawing' : 'drawings'} later`;
    if (survived.includes(chain)) {
      const rest = `${a.name} wrote “”. ${later} it was still the same story.`;
      out.push({ text: rest.replace('“”', () => `“${shorten(a.text, 140 - rest.length)}”`), players: [a.by, z.by], link: best(pics(chain)) });
    } else {
      const rest = `${a.name} wrote “”. ${later} it had become “”.`, [first, last] = share(a.text.replace(/\.$/, ''), z.text.replace(/\.$/, ''), 140 - rest.length);
      out.push({ text: `${a.name} wrote “${first}”. ${later} it had become “${last}”.`, players: [a.by, z.by], link: best(pics(chain)) });
    }
  }
  const shown = chains.filter(c => c !== chain), pic = best(shown.flatMap(pics).filter(l => !chain?.links.includes(l)));
  if (pic && pic.hearts.size >= Math.max(2, others * 0.4)) {
    const c = shown.find(c => c.links.includes(pic)), was = c.links[c.links.indexOf(pic) - 1], rest = `${pic.name} was asked to draw “”, and drew this.`;
    out.push({ text: rest.replace('“”', () => `“${shorten(was.text.replace(/\.$/, ''), 140 - rest.length)}”`), players: [pic.by], link: pic });
  }
  return out.map(m => ({ ...m, players: [...new Set(m.players)] }));
}
/** What a game's points are worth in the party's: 100 for the best, the others in proportion. */
export const partyPoints = rows => { const best = Math.max(0, ...rows.map(r => r.total)); return rows.map(r => (best ? Math.round(100 * r.total / best) : 0)); };

export const clean = text => (typeof text === 'string' ? text.replace(/\s+/g, ' ').trim().slice(0, TEXT_MAX).trim() : '');
