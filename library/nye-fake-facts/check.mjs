// node library/nye-fake-facts/check.mjs   checks facts.json: run it after adding a fact.
import fs from 'node:fs';
import { parseFacts } from './game.js';
import { checkPhotos } from '../nye-last-10-years/quiz/check-photos.mjs';
const facts = parseFacts(JSON.parse(fs.readFileSync(new URL('facts.json', import.meta.url), 'utf8')));
const photos = checkPhotos(new URL('.', import.meta.url), new Set(facts.map(f => f.id)));
console.log(`${facts.length} facts, ${photos} with a photo, all good.`);
