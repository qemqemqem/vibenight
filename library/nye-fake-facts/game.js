// Liars' Ball: the rules, with no page and no engine in them, so `node --test` can check them (game.test.mjs).

export const HOLE = '___';
export const FOUND = 1000;        // points for picking the truth
export const FOOLED = 500;        // points for each person who picks your fake
export const PER_FACT = 6;        // writers a sentence gets before the next sentence is opened
export const MIN_LINES = 5;       // a ballot shorter than this is filled up with the fact's own fakes
export const LIMITS = { fact: 130, answer: 45, detail: 125 };

/** facts.json → [{ id, before, after, truth, fakes, close, detail, source }]. Throws one error that lists every problem. */
export function parseFacts(raw) {
  const problems = [], seen = new Set();
  const facts = raw.map((f, i) => {
    const bad = what => problems.push(`${i + 1}. ${f.id ?? '(no id)'}: ${what}`);
    const text = (k, max) => { if (typeof f[k] !== 'string' || !f[k].trim()) bad(`needs "${k}"`); else if (f[k].length > max) bad(`"${k}" is ${f[k].length} characters, over ${max}`); };
    for (const k of Object.keys(f)) if (!['id', 'fact', 'truth', 'fakes', 'close', 'detail', 'source'].includes(k)) bad(`"${k}" isn't a known key`);
    text('id', 20); text('fact', LIMITS.fact); text('truth', LIMITS.answer); text('detail', LIMITS.detail);
    if (!/^https:\/\//.test(f.source ?? '')) bad('needs "source", the page that says it is true');
    if (seen.has(f.id)) bad('this id is used twice');
    seen.add(f.id);
    const parts = String(f.fact).split(HOLE);
    if (parts.length !== 2) bad(`"fact" needs exactly one ${HOLE}`);
    if (!Array.isArray(f.fakes) || f.fakes.length < PER_FACT) bad(`needs at least ${PER_FACT} "fakes"`);
    if (!Array.isArray(f.close) || !f.close.length) bad('needs "close": words that would give the truth away');
    const out = { id: f.id, before: parts[0]?.trimEnd() ?? '', after: parts[1] ?? '', truth: f.truth, fakes: f.fakes ?? [], close: f.close ?? [], detail: f.detail, source: f.source };
    out.fakes.forEach((x, k) => {
      if (x.length > LIMITS.answer) bad(`fake "${x}" is over ${LIMITS.answer} characters`);
      if (tooClose(out, x)) bad(`fake "${x}" is too close to the truth`);
      if (out.fakes.slice(0, k).some(y => same(x, y))) bad(`fake "${x}" is there twice`);
    });
    return out;
  });
  if (problems.length) throw new Error(`facts.json:\n${problems.join('\n')}`);
  return facts;
}

/** What someone typed, as it goes on the ballot: one line, without the full stop or dots around it. */
export const clean = text => String(text ?? '').replace(/\s+/g, ' ').replace(/^[\s.…_"“”-]+|[\s.…,;:_"“”-]+$/g, '').slice(0, LIMITS.answer).trim();

/** The words that matter, for telling answers apart: "The  Giant Pigeons!" → "giant pigeon". */
export function key(text) {
  const words = String(text).normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/['’]s\b/g, '').replace(/[^\p{L}\p{N}&]+/gu, ' ').trim().split(' ');
  const main = words.filter(w => !/^(a|an|the|some|his|her|their|its|my|your|one)$/.test(w));
  return (main.length ? main : words).map(w => (w.length > 3 && /[^s]s$/.test(w) ? w.slice(0, -1) : w)).join(' ');
}

function edits(a, b) {
  let row = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i++) {
    const next = [i];
    for (let j = 1; j <= b.length; j++) next[j] = Math.min(row[j] + 1, next[j - 1] + 1, row[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
    row = next;
  }
  return row[b.length];
}

/** The same answer, give or take a typo in every eight letters? */
export function same(a, b) {
  const x = key(a), y = key(b);
  return x === y || edits(x, y) <= Math.floor(Math.min(x.length, y.length) / 8);
}

/** The truth, or so near it that people would argue about which one is real. */
export function tooClose(fact, text) {
  if (same(text, fact.truth)) return true;
  const typed = ` ${key(text)}`;
  // Short words must match whole ("air" isn't in "airplane"); longer ones also as a beginning ("bicycl" + "es").
  return fact.close.some(w => { const k = key(w); return typed.includes(k.length > 4 ? ` ${k}` : ` ${k} `) || typed.endsWith(` ${k}`); });
}

export function shuffled(list, rnd) {
  const a = [...list];
  for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(rnd() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; }
  return a;
}

/** How many sentences this many people write for at once. */
export const factsFor = players => Math.max(1, Math.ceil(players / PER_FACT));

/**
 * Seconds for the next vote, sharing what's left of the clock over the ballots to come. If they don't all fit, the
 * last ones are dropped and the rest share the clock. 0 when not even one fits.
 */
export function voteTime(secondsLeft, ballots, { reveal, shortest, longest }) {
  const fit = Math.min(ballots, Math.floor(secondsLeft / (reveal + shortest)));
  return fit < 1 ? 0 : Math.min(longest, Math.round(secondsLeft / fit - reveal));
}

/** Share the writers out over the sentences, as evenly as they go: Map id → sentence number. */
export const deal = (ids, facts, rnd) => new Map(shuffled(ids, rnd).map((id, i) => [id, i % facts]));

/**
 * The lines to choose from: everyone's fakes (the same idea twice is one line with two authors), the fact's own
 * fakes if that's a short list, and the truth. written: [{ id, text }] in the order they came in.
 */
export function makeBallot(fact, written, rnd) {
  const lines = [];
  for (const { id, text } of written) {
    const twin = lines.find(l => same(l.text, text));
    if (twin) twin.by.push(id); else lines.push({ text, by: [id], truth: false });
  }
  for (const text of shuffled(fact.fakes, rnd)) {
    if (lines.length >= MIN_LINES - 1) break;
    if (!lines.some(l => same(l.text, text))) lines.push({ text, by: [], truth: false });
  }
  lines.push({ text: fact.truth, by: [], truth: true });
  return shuffled(lines, rnd);
}

/** votes: Map id → line. Returns Map id → { found, fooled, victims: [ids], pick } for everyone who wrote or voted. */
export function scoreBallot(lines, votes) {
  const out = new Map();
  const of = id => { if (!out.has(id)) out.set(id, { found: 0, fooled: 0, victims: [], pick: null }); return out.get(id); };
  for (const l of lines) for (const id of l.by) of(id);
  for (const [id, k] of votes) {
    const line = lines[k], r = of(id);
    r.pick = k;
    if (line.truth) r.found = FOUND;
    // Two people with the same idea share what it earns.
    for (const author of line.by) { const a = of(author); a.victims.push(id); a.fooled = Math.round(a.victims.length * FOOLED / line.by.length); }
  }
  return out;
}

export const canPick = (lines, id, k) => Number.isInteger(k) && k >= 0 && k < lines.length && !lines[k].by.includes(id);

/** Party points (0-100) for a score, in proportion to the best one. Taking part is worth 10. */
export const partyPoints = (score, best) => Math.max(10, Math.round((100 * score) / best));

/** The sentence with these words in its hole, to go inside quotes. If it's over max characters, it loses words at the front. */
export function told(fact, words, max) {
  const s = `${fact.before} ${words}${fact.after}`.replaceAll('“', '‘').replaceAll('”', '’');
  return s.length <= max ? s : `…${s.slice(s.indexOf(' ', s.length - max) + 1)}`;
}

/** The order to unmask in: the fakes nobody picked (together), then the others from fewest victims to most, then the truth. */
export function unmaskOrder(lines, votes) {
  const n = lines.map((_, k) => [...votes.values()].filter(v => v === k).length);
  const fakes = [...lines.keys()].filter(k => !lines[k].truth);
  return { unpicked: fakes.filter(k => !n[k]), picked: fakes.filter(k => n[k]).sort((a, b) => n[a] - n[b] || a - b), truth: lines.findIndex(l => l.truth), votes: n };
}
