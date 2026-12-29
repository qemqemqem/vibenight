// node library/nye-tomorrows-headlines/check.mjs   checks headlines.json: run it after adding a headline.
import fs from 'node:fs';
import { parseHeadlines } from './game.js';
const list = parseHeadlines(JSON.parse(fs.readFileSync(new URL('headlines.json', import.meta.url), 'utf8')));
console.log(`${list.length} headlines, all good.`);
