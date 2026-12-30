// Checks a piece's photos.json and its photos folder. Used by the quizzes' check.mjs and Liars' Ball's.
import fs from 'node:fs';
import { parsePhotos } from './photos.js';

const MAX_KB = 260;

/** Returns how many photos the piece has. Throws if the list and the folder don't match, or a file is too heavy. */
export function checkPhotos(folder, ids) {
  const photos = parsePhotos(JSON.parse(fs.readFileSync(new URL('photos.json', folder), 'utf8')), ids);
  const dir = new URL('photos/', folder), listed = Object.keys(photos).map(id => `${id}.jpg`), there = fs.existsSync(dir) ? fs.readdirSync(dir) : [];
  const problems = [
    ...listed.filter(f => !there.includes(f)).map(f => `photos/${f} is missing`),
    ...there.filter(f => !listed.includes(f)).map(f => `photos/${f} isn't in photos.json`),
    ...there.filter(f => fs.statSync(new URL(f, dir)).size > MAX_KB * 1024).map(f => `photos/${f} is over ${MAX_KB} KB`),
  ];
  if (problems.length) throw new Error(problems.join('\n'));
  return listed.length;
}
