// Tomorrow's Headlines: the rules, with no drawing in them. stage.js runs the show; game.test.mjs tests this file.

export const VOTE = 100;          // points for a vote on your line
export const BORROWED = 50;       // points for a vote on a house line you sent in as yours
export const MAX_LINE = 60;       // characters in an answer
export const HOLE = '____';

/** headlines.json → [{ id, section, photo, before, after, house }]. Throws one error listing everything that's wrong. */
export function parseHeadlines(list) {
  const bad = [], seen = new Set(), out = [];
  if (!Array.isArray(list)) throw new Error('headlines.json: should be a list of headlines');
  list.forEach((e, i) => {
    const at = `#${i + 1} (${String(e?.headline ?? 'no headline').slice(0, 50)})`, say = m => bad.push(`${at}: ${m}`);
    for (const k of Object.keys(e ?? {})) if (!['section', 'photo', 'headline', 'house'].includes(k)) say(`unknown key "${k}"`);
    for (const k of ['section', 'photo', 'headline']) if (typeof e?.[k] !== 'string' || !e[k].trim()) say(`needs "${k}"`);
    const parts = String(e?.headline ?? '').split(HOLE);
    if (parts.length !== 2) say(`needs exactly one hole, written ${HOLE} (four underscores)`);
    if (String(e?.headline ?? '').length > 90) say('is over 90 characters, too long to read across a room');
    if (!Array.isArray(e?.house) || e.house.length < 2) say('needs at least two "house" answers');
    for (const a of e?.house ?? []) if (typeof a !== 'string' || !a.trim() || a.length > MAX_LINE) say(`house answer ${JSON.stringify(a)} should be 1 to ${MAX_LINE} characters`);
    const id = key(e?.headline ?? '');
    if (seen.has(id)) say('is in the list twice');
    seen.add(id);
    out.push({ id, section: e?.section, photo: e?.photo, before: parts[0], after: parts[1] ?? '', house: e?.house });
  });
  if (bad.length) throw new Error(`headlines.json has ${bad.length} problem${bad.length > 1 ? 's' : ''}:\n${bad.join('\n')}`);
  return out;
}

/** What someone typed, tidied for print: one line, no stray spaces, no full stop at the end. */
export const clean = text => String(text ?? '').replace(/\s+/g, ' ').trim().slice(0, MAX_LINE).trim().replace(/([^.])\.$/, '$1');
export const key = text => String(text).toLowerCase().normalize('NFKD').replace(/[^\p{L}\p{N}]+/gu, ' ').trim();
/** Same answer, give or take capitals and punctuation. (Answers made only of emoji are compared as they are.) */
export const same = (a, b) => (key(a) || a) === (key(b) || b);
/** A line that stands on its own, as it does on the phones, starts with a capital. */
export const poster = text => text.replace(/^([^\p{L}\p{N}]*)(\p{L})/u, (_, lead, c) => lead + c.toUpperCase());

export function shuffled(list, random) {
  const a = [...list];
  for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(random() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; }
  return a;
}

// ---- what fits in the time -------------------------------------------------------------------
export const writeSeconds = lines => (lines > 1 ? 58 : 42);
/** A page on the big screen: the headline, each line in turn, the vote, the count. */
export const showSeconds = v => 1.8 + 2.2 * v, voteSeconds = v => 7 + 0.6 * v, countSeconds = v => 6.4 + 0.5 * v;
export const pageSeconds = v => showSeconds(v) + voteSeconds(v) + countSeconds(v);

/** How many people's lines go on each page, or null when nobody would be left to vote. `each` = lines per person. */
export function pageSizes(n, per, each) {
  if (n < 1) return null;
  if (n <= 2) return Array(n * each).fill(1);                      // one or two people: each against a house line
  if (n === 3) return each > 1 ? [2, 2, 2] : [2, 1];               // three: pairs, and the third one votes
  if (each > 1) return null;
  const pages = Math.max(Math.floor(n / per), Math.ceil(n / 4)), base = Math.floor(n / pages), extra = n % pages;
  const sizes = Array.from({ length: pages }, (_, i) => base + (i < extra ? 1 : 0));
  return sizes.every(s => n - s >= 2) ? sizes : null;
}

/**
 * The next round for n people with `seconds` to spend: { per, each, sizes, seconds }, or null if there's no time for one.
 * Head-to-heads are the most fun, so pages stay as small as the clock allows; half the time or less leaves room for another round.
 * The first round always happens: everyone gets a line on the big screen, however big the room.
 */
export function planRound(n, seconds, first) {
  const plans = [];
  for (const each of n <= 3 ? [2, 1] : [1]) for (const per of [2, 3, 4]) {
    const sizes = pageSizes(n, per, each);
    if (sizes) plans.push({ per, each, sizes, seconds: 3 + writeSeconds(each) + sizes.reduce((t, s) => t + pageSeconds(Math.max(2, s)), 0) });
  }
  return plans.find(p => p.seconds <= seconds / 2) ?? plans.find(p => p.seconds <= seconds) ?? (first ? plans.at(-1) : null) ?? null;
}

/** Who writes for which page: [[id, …], …], one list per page. Everyone gets `each` pages, never the same one twice. */
export function deal(ids, sizes, each, random) {
  const order = shuffled(ids, random);
  if (ids.length === 3 && each === 2) return [[order[0], order[1]], [order[1], order[2]], [order[2], order[0]]];
  if (ids.length <= 2) return sizes.map((_, i) => [order[i % order.length]]);
  let at = 0;
  return sizes.map(s => order.slice(at, at += s));
}

/**
 * The versions of one headline that go up together, shuffled: [{ text, by, borrowed }], by = null for a house line.
 * People who wrote nothing are left out. A line with no rival gets one from the house; a page nobody wrote for is null.
 */
export function makePage(headline, writers, texts, random) {
  const mine = writers.map(id => ({ by: id, text: clean(texts.get(id)) })).filter(v => v.text)
    .map(v => ({ ...v, borrowed: headline.house.some(h => same(h, v.text)) }));
  if (!mine.length) return null;
  if (mine.length === 1) mine.push({ by: null, text: shuffled(headline.house.filter(h => !same(h, mine[0].text)), random)[0], borrowed: false });
  return shuffled(mine, random);
}

/** Nobody votes on a page they're on, unless it's the front-page vote: then, for anyone's line but their own. */
export const canVote = (versions, id, final = false) => (final ? versions.some(v => v.by !== id) : !versions.some(v => v.by === id));
export const canPick = (versions, id, k, final = false) => !!versions[k] && canVote(versions, id, final) && versions[k].by !== id;

/** votes: Map(voter → k). → [{ voters, points, bonus, best, sweep }] per version. Every vote on a page (two or more) sells out: double points. */
export function count(versions, votes) {
  const voters = versions.map((_, k) => [...votes].filter(([, v]) => v === k).map(([id]) => id));
  const all = votes.size, most = Math.max(...voters.map(v => v.length));
  return versions.map((v, k) => {
    const n = voters[k].length, sweep = n >= 2 && n === all, points = v.by === null ? 0 : n * (v.borrowed ? BORROWED : VOTE);
    return { voters: voters[k], points, bonus: sweep ? points : 0, best: n > 0 && n === most, sweep };
  });
}

/** The lines that run for the front page: the best share of their page's votes, one per person. sold: [{ by, votes, share, … }]. */
export function finalists(sold, max = 3) {
  const best = new Map();
  for (const s of [...sold].filter(s => s.by !== null && s.votes > 0).sort((a, b) => b.share - a.share || b.votes - a.votes)) if (!best.has(s.by)) best.set(s.by, s);
  return [...best.values()].slice(0, max);
}
