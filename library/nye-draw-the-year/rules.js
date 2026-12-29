// The rules, without any screens: who may draw what, who may give which stars, and what goes in the calendar.
// Tested by rules.test.mjs (node --test).

export const STARS = 3;          // each person gives out this many a round, to one drawing or several
export const PAGES = 12;
export const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];

/** n prompts that have been offered to the fewest people so far. offered: Map of prompt → times. */
export function deal(prompts, n, offered, rnd) {
  const hand = prompts.map(p => ({ p, k: (offered.get(p) ?? 0) + rnd() * 0.99 })).sort((a, b) => a.k - b.k).slice(0, n).map(x => x.p);
  for (const p of hand) offered.set(p, (offered.get(p) ?? 0) + 1);
  return hand;
}

/** Is this ballot, { drawing id: stars }, allowed for this person? */
export function ballotOk(ballot, drawings, voter) {
  if (!ballot || typeof ballot !== 'object') return false;
  let total = 0;
  for (const [id, n] of Object.entries(ballot)) {
    const d = drawings.find(x => x.id === id);
    if (!d || d.by === voter || !Number.isInteger(n) || n < 1) return false;
    total += n;
  }
  return total <= STARS;
}

/** Count the ballots (Map of voter → ballot) into each drawing's stars, and its fans: the people who gave them. */
export function count(drawings, ballots) {
  for (const d of drawings) {
    d.fans = [...ballots].filter(([, b]) => b[d.id]).map(([voter]) => voter);
    d.stars = d.fans.reduce((n, v) => n + ballots.get(v)[d.id], 0);
  }
}

/** Best first: most stars, then stars from more people, then handed in earlier. */
export const byStars = (a, b) => b.stars - a.stars || b.fans.length - a.fans.length || a.at - b.at;

/** One row per player, best first: their stars each year, which add up to their total. Equal totals share a rank. */
export function standings(players, drawings) {
  const rows = players.map(p => {
    const got = year => drawings.find(d => d.by === p.id && d.year === year)?.stars ?? null;   // null: no drawing that year
    const y26 = got(2026), y27 = got(2027);
    return { id: p.id, name: p.name, color: p.color, y26, y27, total: (y26 ?? 0) + (y27 ?? 0) };
  }).sort((a, b) => b.total - a.total);
  for (const r of rows) r.rank = 1 + rows.filter(o => o.total > r.total).length;
  return rows;
}

/**
 * The calendar. The winner's best drawing is the cover (up to four of them if there's a tie). Then come up to twelve
 * pages: first everyone's best drawing, then the best of the rest, so that as many people as possible are in it.
 * January has the fewest stars and December the most. Fewer than twelve pages share the months out between them.
 */
export function bind(drawings, rows) {
  const ranked = [...drawings].sort(byStars);
  const top = rows.filter(r => r.rank === 1 && r.total > 0);
  const best = id => ranked.find(d => d.by === id);
  const cover = (top.length ? top.map(r => best(r.id)) : ranked.slice(0, 1)).slice(0, 4);
  const taken = new Set(cover), pages = [], seen = new Set(cover.map(d => d.by));
  const take = d => { taken.add(d); seen.add(d.by); pages.push(d); };
  for (const d of ranked) if (pages.length < PAGES && !taken.has(d) && !seen.has(d.by)) take(d);
  for (const d of ranked) if (pages.length < PAGES && !taken.has(d)) take(d);
  pages.sort((a, b) => byStars(b, a));
  let month = 0;
  return {
    winners: top.map(r => r.id),
    cover,
    pages: pages.map((drawing, i) => {
      const n = Math.floor(12 / pages.length) + (i >= pages.length - 12 % pages.length ? 1 : 0);
      return { drawing, months: Array.from({ length: n }, () => month++) };
    }),
  };
}

/** The days of a month as cells of a Sunday-first grid; null is an empty cell. */
export function monthCells(year, m) {
  const first = new Date(year, m, 1).getDay(), days = new Date(year, m + 1, 0).getDate();
  return [...Array(first).fill(null), ...Array.from({ length: days }, (_, i) => i + 1)];
}
/** "March" or "March to June". */
export const monthNames = months => (months.length === 1 ? MONTHS[months[0]] : `${MONTHS[months[0]]} to ${MONTHS[months.at(-1)]}`);

/** The number of columns that makes n cells as big as they can be in a w × h box; a cell is s wide and s × tall + extra high. */
export function gridFor(n, w, h, { gap = 1, tall = 1, extra = 0, max = Infinity } = {}) {
  let best = { size: 0 };
  for (let cols = 1; cols <= n; cols++) {
    const rows = Math.ceil(n / cols);
    const size = Math.min(max, (w - gap * (cols - 1)) / cols, ((h - gap * (rows - 1)) / rows - extra) / tall);
    if (size > best.size) best = { cols, rows, size };
  }
  return best;
}
