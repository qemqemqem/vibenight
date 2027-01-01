// Checks the NYE quizzes' question lists: node library/nye-last-10-years/quiz/check.mjs
import fs from 'node:fs';
import { parseBank } from './bank.js';
import { checkPhotos } from './check-photos.mjs';

let ok = true;
for (const slug of ['nye-last-10-years', 'nye-last-25-years', 'nye-last-100-years', 'nye-2026-facts', 'nye-2027-odds']) {
  const file = new URL(`../../${slug}/questions.json`, import.meta.url);
  try {
    const bank = parseBank(JSON.parse(fs.readFileSync(file, 'utf8')));
    const count = {};
    for (const q of bank) { const k = q.round ? `last ${q.round} years` : q.shape; count[k] = (count[k] ?? 0) + 1; }
    const years = Number(slug.match(/last-(\d+)/)?.[1]), stray = bank.find(q => years && q.round !== years);
    if (stray) throw new Error(`${stray.id} belongs in the last-${stray.round}-years game`);
    console.log(`${slug}: ${bank.length} questions (${Object.entries(count).map(([k, n]) => `${n} ${k}`).join(', ')}), ${checkPhotos(new URL('.', file), new Set(bank.map(q => q.id)))} with a photo`);
  } catch (e) {
    ok = false;
    console.error(`${slug}: ${e.message}`);
  }
}
process.exit(ok ? 0 : 1);
