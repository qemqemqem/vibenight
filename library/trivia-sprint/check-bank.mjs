// Checks Trivia Sprint's question bank: run `node library/trivia-sprint/check-bank.mjs` from the repo root.
// Every entry needs a known category, a question, four different answers (correct first), a link to a source and an optional short fact,
// all short enough for the projector and the phone buttons. Exits non-zero on any problem.
import { BANK, CATEGORIES } from './questions.js';

const LIMITS = { q: 140, a: 40, f: 110 };
const problems = [];
const seen = new Map();
const norm = s => s.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim();

BANK.forEach((e, i) => {
  const where = `#${i} ${JSON.stringify((e.q ?? '').slice(0, 50))}`;
  const keys = Object.keys(e).filter(k => !['c', 'q', 'a', 'f', 's'].includes(k));
  if (keys.length) problems.push(`${where}: unknown keys ${keys.join(', ')}`);
  if (!CATEGORIES[e.c]) problems.push(`${where}: unknown category ${JSON.stringify(e.c)}`);
  if (typeof e.q !== 'string' || !e.q.trim()) problems.push(`${where}: missing question`);
  else {
    if (e.q.length > LIMITS.q) problems.push(`${where}: question is ${e.q.length} chars (max ${LIMITS.q})`);
    const k = norm(e.q);
    if (seen.has(k)) problems.push(`${where}: repeats question #${seen.get(k)}`);
    seen.set(k, i);
  }
  if (!Array.isArray(e.a) || e.a.length !== 4) problems.push(`${where}: needs exactly 4 answers`);
  else {
    if (e.a.some(a => typeof a !== 'string' || !a.trim())) problems.push(`${where}: empty answer`);
    else {
      if (new Set(e.a.map(norm)).size !== 4) problems.push(`${where}: answers are not all different`);
      for (const a of e.a) if (a.length > LIMITS.a) problems.push(`${where}: answer "${a}" is ${a.length} chars (max ${LIMITS.a})`);
    }
  }
  const links = [e.s ?? []].flat();
  if (!links.length || links.length > 2 || !links.every(u => /^https:\/\/\S+$/.test(u))) problems.push(`${where}: needs s, a web page that says so (https://…), or a list of two`);
  if (e.f !== undefined) {
    if (typeof e.f !== 'string' || !e.f.trim()) problems.push(`${where}: empty fact`);
    else if (e.f.length > LIMITS.f) problems.push(`${where}: fact is ${e.f.length} chars (max ${LIMITS.f})`);
  }
});

const counts = {};
for (const e of BANK) counts[e.c] = (counts[e.c] ?? 0) + 1;
for (const k of Object.keys(CATEGORIES)) if (!counts[k]) problems.push(`category ${k} has no questions`);

const longest = (pick) => BANK.map(pick).filter(Boolean).sort((x, y) => y.length - x.length)[0] ?? '';
console.log(`${BANK.length} questions, ${BANK.filter(e => e.f).length} with facts`);
console.log(Object.entries(counts).map(([k, n]) => `${k} ${n}`).join(' · '));
console.log(`longest question (${longest(e => e.q).length}): ${longest(e => e.q)}`);
const la = BANK.flatMap(e => e.a).sort((x, y) => y.length - x.length)[0];
console.log(`longest answer (${la.length}): ${la}`);
console.log(`longest fact (${longest(e => e.f).length}): ${longest(e => e.f)}`);

if (problems.length) {
  console.error(`\n${problems.length} problem(s):\n${problems.map(p => `  ${p}`).join('\n')}`);
  process.exit(1);
}
console.log('bank OK');
