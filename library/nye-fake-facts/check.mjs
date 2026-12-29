// node library/nye-fake-facts/check.mjs   checks facts.json: run it after adding a fact.
import fs from 'node:fs';
import { parseFacts } from './game.js';
const facts = parseFacts(JSON.parse(fs.readFileSync(new URL('facts.json', import.meta.url), 'utf8')));
console.log(`${facts.length} facts, all good.`);
