// The question format, the choice of questions and the scoring, shared by the three NYE quizzes.
// No browser code in here, so check.mjs and bank.test.mjs run it in Node. The format is written up in QUESTIONS.md.

export const THIS_YEAR = 2026;
// Which Year's rounds: how far back each one goes, and the miss (in years) that scores nothing.
export const ROUNDS = [
  { years: 10, miss: 5 },
  { years: 25, miss: 10 },
  { years: 100, miss: 25 },
];
export const firstYear = r => THIS_YEAR - r.years + 1;

const LIMITS = { id: 12, q: 150, option: 40, fact: 140, unit: 24, source: 40 };
const KEYS = {
  year: ['year', 'round'],
  choice: ['options', 'answer'],
  number: ['number', 'prefix', 'unit', 'miss', 'source'],
  odds: ['odds', 'source'],
  chance: ['chance', 'source'],
};

const isText = v => typeof v === 'string' && v.trim() !== '';
const isNum = v => typeof v === 'number' && Number.isFinite(v);

// A short, stable name for a question: how the phones and the "already asked" memory refer to it.
export function idOf(text) {
  let h = 2166136261;
  for (const ch of text.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim()) h = Math.imul(h ^ ch.codePointAt(0), 16777619) >>> 0;
  return h.toString(36);
}

function parseOne(raw, bad) {
  const shapes = Object.keys(KEYS).filter(k => (k === 'choice' ? raw.options !== undefined : raw[k] !== undefined));
  if (shapes.length !== 1) return bad(`needs exactly one of year, options, number, odds, chance (has ${shapes.join(', ') || 'none'})`);
  const shape = shapes[0];
  for (const k of Object.keys(raw)) if (!['id', 'q', 'fact', 'link', ...KEYS[shape]].includes(k)) bad(`unknown key "${k}" for a ${shape} question`);
  for (const k of ['id', 'q', 'fact', 'unit', 'source']) {
    if (raw[k] === undefined && k !== 'q') continue;
    if (!isText(raw[k])) bad(`${k} must be text`);
    else if (raw[k].length > LIMITS[k]) bad(`${k} is ${raw[k].length} characters (at most ${LIMITS[k]})`);
  }
  // Phones link to it with the answer, so anyone can check.
  const links = [raw.link ?? []].flat();
  if (!links.length || links.length > 2 || !links.every(u => /^https:\/\/\S+$/.test(u))) bad('needs a link: a web page that says so (https://…), or a list of two');
  // Whose odds these are, e.g. "Kalshi". '' for a question with a real answer.
  const market = isText(raw.source) ? raw.source.split(',')[0] : '';
  // The day they are from, e.g. "December 29": the linked page shows today's.
  const day = isText(raw.source) ? raw.source.slice(market.length).replace(/^,\s*/, '') : '';
  const q = { id: raw.id ?? idOf(String(raw.q)), shape, text: raw.q, fact: raw.fact ?? '', source: raw.source ?? '', links, market, day };

  const options = list => {
    if (list.length < 2 || list.length > 6) bad(`needs 2 to 6 options (has ${list.length})`);
    for (const o of list) if (!isText(o) || o.length > LIMITS.option) bad(`option ${JSON.stringify(o)} must be text of at most ${LIMITS.option} characters`);
    if (new Set(list.map(o => String(o).toLowerCase())).size !== list.length) bad('has the same option twice');
  };
  // Odds go stale, so the screen always says whose they are and from which day.
  if ((shape === 'odds' || shape === 'chance' || market) && !day) bad('needs a source with its date (e.g. "Polymarket, December 29")');
  // Nobody knows the answer yet, so the question asks what the market thinks, never what will happen.
  if (market && !String(raw.q).includes(market)) bad(`must say whose odds these are ("According to ${market}, …")`);
  if (shape === 'odds' && !/most likely/i.test(raw.q)) bad('must ask what’s "most likely", because nobody knows yet');

  if (shape === 'year') {
    const oldest = firstYear(ROUNDS.at(-1));
    if (!Number.isInteger(raw.year) || raw.year < oldest || raw.year > THIS_YEAR) return bad(`year must be ${oldest} to ${THIS_YEAR}`);
    const fits = ROUNDS.filter(r => raw.year >= firstYear(r));
    const round = raw.round === undefined ? fits[0] : fits.find(r => r.years === raw.round);
    if (!round) return bad(`round must be ${fits.map(r => r.years).join(' or ')} for the year ${raw.year}`);
    return Object.assign(q, { kind: 'year', answer: raw.year, round: round.years, lo: firstYear(round), hi: THIS_YEAR, miss: round.miss, prefix: '', unit: '' });
  }
  if (shape === 'chance') {
    if (!isNum(raw.chance) || raw.chance < 0 || raw.chance > 100) return bad('chance must be a percentage from 0 to 100');
    return Object.assign(q, { kind: 'number', answer: Math.round(raw.chance), lo: 0, hi: 100, miss: 40, prefix: '', unit: '%' });
  }
  if (shape === 'number') {
    if (!isNum(raw.number) || raw.number < 0) return bad('number must be a number, 0 or more');
    if (raw.miss !== undefined && !(isNum(raw.miss) && raw.miss > 0)) return bad('miss must be a number above 0');
    if (raw.number === 0 && raw.miss === undefined) return bad('an answer of 0 needs miss: how far off scores nothing');
    return Object.assign(q, { kind: 'number', answer: raw.number, lo: null, hi: null, miss: raw.miss ?? raw.number / 2, prefix: raw.prefix ?? '', unit: raw.unit ?? '' });
  }
  if (shape === 'choice') {
    if (!Array.isArray(raw.options)) return bad('options must be a list');
    options(raw.options);
    if (!raw.options.includes(raw.answer)) return bad(`answer ${JSON.stringify(raw.answer)} is not one of the options`);
    return Object.assign(q, { kind: 'choice', options: raw.options, worth: raw.options.map(o => (o === raw.answer ? 1 : 0)), odds: null });
  }
  const names = Object.keys(raw.odds ?? {}), odds = Object.values(raw.odds ?? {});
  options(names);
  if (!odds.every(p => isNum(p) && p >= 0 && p <= 100) || odds.reduce((a, b) => a + b, 0) > 101) return bad('odds must be percentages that add up to 100 or less');
  const top = Math.max(...odds);
  if (odds.filter(p => p === top).length !== 1) return bad('odds need one clear favorite');
  return Object.assign(q, { kind: 'choice', options: names, worth: odds.map(p => p / top), odds });
}

/** Turn a questions.json list into questions. Throws one error listing everything that's wrong. */
export function parseBank(list) {
  if (!Array.isArray(list)) throw new Error('questions.json must be a list of questions');
  const problems = [], out = [], seen = new Map();   // seen: ids and texts → question number
  list.forEach((raw, i) => {
    const before = problems.length;
    const bad = m => { problems.push(`question ${i + 1} (${JSON.stringify(String(raw?.q ?? '').slice(0, 45))}): ${m}`); };
    const q = parseOne(raw ?? {}, bad);
    if (problems.length > before) return;
    const twin = seen.get(q.id) ?? seen.get(idOf(q.text));
    if (twin) { bad(`repeats question ${twin}`); return; }
    seen.set(q.id, i + 1).set(idOf(q.text), i + 1);
    out.push(q);
  });
  if (problems.length) throw new Error(`${problems.length} problem(s) in questions.json:\n${problems.join('\n')}`);
  return out;
}

export function shuffled(arr, rnd) {
  const a = [...arr];
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(rnd() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

/**
 * Tonight's questions. asked maps a question's id to when it was last asked, so questions nobody has seen come
 * first, then the ones seen longest ago. rounds: n from each of Which Year's rounds, in order; otherwise n of any kind.
 */
export function choosePlan(bank, n, rnd, { asked = {}, rounds = false } = {}) {
  const fresh = list => shuffled(list, rnd).sort((a, b) => (asked[a.id] ?? 0) - (asked[b.id] ?? 0));
  if (rounds) return ROUNDS.flatMap(r => fresh(bank.filter(q => q.round === r.years)).slice(0, n));
  return shuffled(fresh(bank).slice(0, n), rnd);
}

/**
 * The questions still to ask, when the clock has room for about `room` more. Which Year cuts a round short rather than
 * run out of time before the later ones.
 */
export function stillToAsk(left, round, room) {
  const later = left.filter(q => q.round !== round), rounds = new Set(later.map(q => q.round)).size;
  return rounds && room < 1 + 3 * rounds ? later : left;
}

// ---- scoring ---------------------------------------------------------------------
export const FULL = 1000, EXACT = 500, CLOSEST = 250;
const ten = x => Math.round(x / 10) * 10;

// What points are given for, in the words of the final scoreboard. Every point belongs to one of these.
export const PARTS = { pick: 'Good picks', close: 'Close guesses', exact: 'Spot on', closest: 'Closest in the room' };

/**
 * Everyone's result: Map of player id → answer in, Map of id → { pts, parts, best, off } out. A pick is worth what its
 * option is worth, a number by how close it is. times: 2 for double points.
 */
export function scoreAll(q, answers, times = 1) {
  const out = new Map();
  const nearest = q.kind === 'choice' ? null : Math.min(...[...answers.values()].map(v => Math.abs(v - q.answer)));
  for (const [id, v] of answers) {
    const off = q.kind === 'choice' ? null : Math.abs(v - q.answer);
    const best = q.kind === 'choice' ? q.worth[v] === 1 : off === nearest;
    const parts = q.kind === 'choice' ? { pick: ten(FULL * q.worth[v]) } : {
      close: ten(FULL * Math.max(0, 1 - off / q.miss)),
      exact: off === 0 ? EXACT : 0,
      closest: best && answers.size > 1 ? CLOSEST : 0,
    };
    for (const k of Object.keys(parts)) parts[k] *= times;
    out.set(id, { off, best, parts, pts: Object.values(parts).reduce((a, b) => a + b, 0) });
  }
  return out;
}

/** Is this something a phone may answer with? */
export function validAnswer(q, v) {
  if (q.kind === 'choice') return Number.isInteger(v) && v >= 0 && v < q.options.length;
  if (!isNum(v) || v < 0 || v > 1e12) return false;
  if (q.kind === 'year' && !Number.isInteger(v)) return false;
  return q.lo === null || (v >= q.lo && v <= q.hi);
}

export function format(q, v) {
  if (q.kind === 'choice') return q.options[v];
  if (q.kind === 'year') return String(v);
  const n = v.toLocaleString('en-US', { maximumFractionDigits: 3 });
  return q.unit === '%' ? `${n}%` : `${q.prefix}${n}`;
}

// ---- moments for the show between games ----------------------------------------------
/** Party points (0-100) for a score, in proportion to the best one. Taking part is worth 10. */
export const partyPoints = (score, best) => Math.max(10, Math.round((100 * score) / best));

/**
 * What's worth retelling from one question: the wildest miss, and the answer only one person knew. It's read hours later, so each
 * text is a full sentence. Returns [{ kind: 'miss' | 'feat', id, text, emoji, weight }]; weight (0-1) says how good it is.
 */
export function moments(q, answers, nameOf) {
  const all = [...answers], out = [], said = q.text.replace(/^According to [^,]+, (.)/, (_, c) => c.toUpperCase()).replaceAll('“', '‘').replaceAll('”', '’');
  const add = m => { if (m.text.length <= 140) out.push(m); };
  if (all.length < 3) return out;

  if (q.kind !== 'choice') {
    const size = v => (q.lo === null ? Math.abs(Math.log10((v + 1) / (q.answer + 1))) / 3 : Math.abs(v - q.answer) / (q.hi - q.lo));
    const [id, v] = all.reduce((a, b) => (size(b[1]) > size(a[1]) ? b : a));
    const wild = q.kind === 'year' ? Math.abs(v - q.answer) >= q.miss : size(v) >= (q.lo === null ? 0.2 : 0.5);
    const text = q.kind === 'year' ? `${nameOf(id)} put this in ${v}: “${said}” It was ${q.answer}.`
      : `Asked “${said}”, ${nameOf(id)} said ${format(q, v)}. ${q.market ? `${q.market} said` : 'It was'} ${format(q, q.answer)}.`;
    if (wild) add({ kind: 'miss', id, text, emoji: '🙈', weight: Math.min(1, size(v)) });
  }

  if (q.shape === 'odds' || q.shape === 'chance') return out;   // matching the market is luck
  const right = all.filter(([, v]) => (q.kind === 'choice' ? q.worth[v] === 1 : v === q.answer));
  if (right.length !== 1) return out;
  const [id, v] = right[0], n = nameOf(id);
  if (q.kind === 'choice') { if (all.length >= 5) add({ kind: 'feat', id, text: `Only ${n} got this one right: “${said}” (${format(q, v)})`, emoji: '🧠', weight: 0.8 - 1 / all.length }); }
  else if (q.kind === 'year') add({ kind: 'feat', id, text: `Only ${n} knew the exact year of this: “${said}” (${v})`, emoji: '🧠', weight: q.round === 100 ? 0.8 : 0.3 });
  else add({ kind: 'feat', id, text: `${n} got this number exactly right: “${said}” (${format(q, v)})`, emoji: '🎯', weight: 0.95 });
  return out;
}

// ---- the number line ---------------------------------------------------------------
function niceStep(raw) {
  const p = 10 ** Math.floor(Math.log10(raw));
  return [1, 2, 2.5, 5, 10].map(m => m * p).find(s => s >= raw * 0.999);
}

/** The line's ends and labelled ticks. Years and percentages are fixed; other numbers fit the guesses, wild ones left off. */
export function axisFor(q, guesses = []) {
  if (q.kind === 'year') {
    const span = q.hi - q.lo + 1, every = span <= 10 ? 1 : span <= 25 ? 5 : 10;
    const minor = Array.from({ length: span }, (_, i) => q.lo + i);
    return { lo: q.lo - 0.5, hi: q.hi + 0.5, minor, ticks: minor.filter(y => y % every === 0) };
  }
  const between = (lo, hi, step) => Array.from({ length: Math.round((hi - lo) / step) + 1 }, (_, i) => +(lo + i * step).toPrecision(12));
  if (q.lo !== null) return { lo: q.lo, hi: q.hi, minor: between(0, 100, 5), ticks: between(0, 100, 10) };
  const sane = [q.answer, ...guesses.filter(v => v <= q.answer + q.miss * 4)];
  let lo = Math.min(...sane), hi = Math.max(...sane);
  const pad = Math.max((hi - lo) * 0.1, q.miss * 0.3);
  lo = Math.max(0, lo - pad); hi += pad;
  if (lo < hi * 0.3) lo = 0;
  const step = niceStep((hi - lo) / 6);
  lo = Math.floor(lo / step) * step; hi = Math.ceil(hi / step) * step;
  const ticks = between(lo, hi, step);
  return { lo, hi, minor: ticks, ticks };
}

/**
 * Hang name tags under the line without overlaps. tags: [{ x, w }] in any unit; returns { left, row } for each,
 * using the first row with room. x is where the tag's string is tied, and stays within its tag.
 */
export function hangTags(tags, width, gap) {
  const rows = [];
  const out = new Array(tags.length);
  const order = tags.map((_, i) => i).sort((a, b) => tags[a].x - tags[b].x);
  for (const i of order) {
    const { x, w } = tags[i];
    const left = Math.min(Math.max(0, x - w / 2), width - w);
    let row = rows.findIndex(end => end + gap <= left);
    if (row < 0) row = rows.push(0) - 1;
    rows[row] = left + w;
    out[i] = { left, row };
  }
  return { at: out, rows: rows.length };
}
