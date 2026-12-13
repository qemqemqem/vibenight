#!/usr/bin/env node
// Prints sample tales and checks the storyteller's grammar over thousands of them.
//   node library/wish-warm-cozy-painterly/check-story.mjs [tales to print] [players]
import { BANK, Tale, Dealer, makePhrase, plain, FIRE, article, demoLine } from './story.js';

const mulberry = seed => () => {
  seed = (seed + 0x6D2B79F5) >>> 0;
  let t = seed;
  t = Math.imul(t ^ (t >>> 15), t | 1);
  t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
};
const NAMES = ['Ada', 'Bo', 'Cy', 'Dee', 'Eli', 'Fay', 'Gus', 'Hal', 'Ivy', 'Jo', 'Kit', 'Lu'];

function tell(seed, n, chapters = 3) {
  const rng = mulberry(seed);
  const tale = new Tale(rng);
  const dealer = new Dealer(rng);
  const players = NAMES.slice(0, n).map((name, i) => ({ id: `p${i}`, name, color: '#fff' }));
  const out = { title: '', chapters: [] };
  for (let c = 0; c < chapters; c++) {
    const phrases = players.map(p => {
      const hand = dealer.hand();
      const picks = { adj: Math.floor(rng() * 4), noun: Math.floor(rng() * 4), verb: Math.floor(rng() * 4), adv: rng() < 0.9 ? Math.floor(rng() * 4) : null };
      return makePhrase(p, hand, picks, rng);
    });
    while (phrases.length < 2) phrases.push(makePhrase(FIRE, dealer.hand(), null, rng));
    const ch = tale.chapter(c, chapters, phrases);
    ch.title = tale.chapterTitle(ch.arc);
    out.chapters.push(ch);
  }
  out.title = tale.title();
  out.moral = tale.moral ?? tale.makeMoral();
  return out;
}

const problems = [];
function lint(text, where) {
  const bad = [
    [/\b(a|an) (a|an|the)\b/i, 'double article'],
    [/\s{2,}/, 'double space'],
    [/\s[,.;:?!]/, 'space before punctuation'],
    [/undefined|null|\[object/, 'missing word'],
    [/\ban [bcdfgjklmnpqrstvwxz]/i, '"an" before a consonant'],
    [/\ba [aeio]/i, '"a" before a vowel'],
    [/(^|[.!?] )[a-z]/, 'lowercase sentence start'],
    [/,,|\.\.|,\./, 'doubled punctuation'],
  ];
  for (const [re, what] of bad) if (re.test(text)) problems.push(`${what}: ${where}: ${text}`);
}

// the word bank itself
for (const n of BANK.noun) { if (!n.pl) problems.push(`no plural: ${n.w}`); }
for (const v of BANK.verb) for (const k of ['s', 'past', 'pp', 'ing']) if (!v[k]) problems.push(`verb ${v.w} has no ${k}`);
for (const k of ['adj', 'noun', 'verb', 'adv']) {
  const seen = new Set();
  for (const e of BANK[k]) { if (seen.has(e.w)) problems.push(`duplicate ${k}: ${e.w}`); seen.add(e.w); }
}
console.log(`bank: ${BANK.adj.length} adjectives, ${BANK.noun.length} nouns, ${BANK.verb.length} verbs, ${BANK.adv.length} adverbs`);

// lint thousands of tales, every circle size
let repeats = 0;
for (let seed = 1; seed <= 3000; seed++) {
  const n = 1 + (seed % 12);
  const t = tell(seed, n, seed % 7 === 0 ? 2 : 3);
  lint(t.title, `title ${seed}`);
  for (const ch of t.chapters) {
    const starts = new Set();
    for (const s of ch.sentences) {
      const text = plain(s.parts);
      lint(text, `seed ${seed} (${n}p)`);
      const start = text.split(' ').slice(0, 3).join(' ').replace(/ an? .*/, '');
      if (starts.has(start) && !/^(A|An|The)$/.test(start)) repeats++;
      starts.add(start);
    }
  }
  lint(plain(t.moral.parts), `moral ${seed}`);
}
for (let seed = 1; seed < 300; seed++) lint(plain(demoLine(mulberry(seed))), 'demo');
console.log(`a sentence opening repeated within a chapter in ${repeats} of 3000 tales' chapters`);
for (const w of ['honest', 'unicorn', 'hour', 'egg', 'existential', 'unusually tall', 'heroic']) console.log(`  ${article(w)} ${w}`);

const show = Number(process.argv[2] ?? 3);
const size = Number(process.argv[3] ?? 0);
for (let i = 0; i < show; i++) {
  const n = size || [1, 3, 5, 8][i % 4];
  const t = tell(1000 + i * 17, n);
  console.log(`\n===== ${t.title} (${n} player${n > 1 ? 's' : ''}) =====`);
  for (const ch of t.chapters) {
    console.log(`\n  -- ${ch.title} --`);
    for (const s of ch.sentences) console.log(`  ${plain(s.parts)}`);
  }
  console.log(`\n  ~ ${plain(t.moral.parts)}`);
}
console.log(`\ndemo lines:`);
for (let i = 0; i < 5; i++) console.log(`  ${plain(demoLine(mulberry(77 + i)))}`);

const unique = [...new Set(problems)];
console.log(unique.length ? `\n${unique.length} problems:\n${unique.slice(0, 40).join('\n')}` : '\nno grammar problems found');
process.exit(unique.length ? 1 : 0);
