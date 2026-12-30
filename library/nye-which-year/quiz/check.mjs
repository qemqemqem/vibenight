// Checks the NYE quizzes' question lists: node library/nye-which-year/quiz/check.mjs
import fs from 'node:fs';
import { parseBank, ROUNDS } from './bank.js';
import { checkPhotos } from './check-photos.mjs';

let ok = true;
for (const slug of ['nye-which-year', 'nye-2026-facts', 'nye-2027-odds']) {
  const file = new URL(`../../${slug}/questions.json`, import.meta.url);
  try {
    const bank = parseBank(JSON.parse(fs.readFileSync(file, 'utf8')));
    const count = {};
    for (const q of bank) { const k = q.round ? `last ${q.round} years` : q.shape; count[k] = (count[k] ?? 0) + 1; }
    if (slug === 'nye-which-year') for (const r of ROUNDS) if ((count[`last ${r.years} years`] ?? 0) < 3) throw new Error(`the last-${r.years}-years round needs at least 3 questions`);
    console.log(`${slug}: ${bank.length} questions (${Object.entries(count).map(([k, n]) => `${n} ${k}`).join(', ')}), ${checkPhotos(new URL('.', file), new Set(bank.map(q => q.id)))} with a photo`);
  } catch (e) {
    ok = false;
    console.error(`${slug}: ${e.message}`);
  }
}
process.exit(ok ? 0 : 1);
