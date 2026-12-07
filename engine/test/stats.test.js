import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { Stats } from '../server/stats.js';

const dirs = [];
const tmpFile = () => { const d = fs.mkdtempSync(path.join(os.tmpdir(), 'vibenight-stats-')); dirs.push(d); return path.join(d, 'stats.json'); };
after(() => { for (const d of dirs) fs.rmSync(d, { recursive: true, force: true }); });

test('every emoji a piece gets is counted, per piece', () => {
  const s = new Stats(null);
  for (const e of ['🔥', '🔥', '😂', '😍']) s.react('a', e);
  s.react('b', '👎');
  assert.deepEqual(s.get('a').emoji, { '🔥': 2, '😂': 1, '😍': 1 });
  assert.deepEqual(s.get('b').emoji, { '👎': 1 });
  assert.equal(s.get('a').plays, 0, 'a reaction is not a play');
  assert.equal(s.weight('a'), 1, 'nor does it touch the rotation weight');
});

test('emoji counts survive a restart, alongside the ratings', () => {
  const file = tmpFile();
  const s = new Stats(file);
  s.react('a', '🔥');
  s.react('a', '🔥');
  s.recordPlay('a', { ratings: ['fire', 'up'], skipped: false, lingers: 1, crashed: false });
  s.flush();
  const again = new Stats(file);
  assert.deepEqual(again.get('a').emoji, { '🔥': 2 });
  assert.equal(again.get('a').fire, 1);
  assert.equal(again.get('a').up, 1);
  assert.equal(again.get('a').plays, 1);
  again.react('a', '🔥');
  again.flush();
  assert.equal(new Stats(file).get('a').emoji['🔥'], 3);
  assert.ok(!fs.existsSync(`${file}.tmp`), 'written through a temp file, then renamed');
});

test('an old stats file loads, and its ratings seed 😍 👍 👎 once', () => {
  const file = tmpFile();
  const old = { a: { plays: 5, fire: 3, up: 2, down: 1, skips: 1, lingers: 0, crashes: 0 }, b: { plays: 1, fire: 0, up: 0, down: 0, skips: 1, lingers: 0, crashes: 0 } };
  fs.writeFileSync(file, JSON.stringify(old));
  const s = new Stats(file);
  assert.deepEqual(s.get('a').emoji, { '😍': 3, '👍': 2, '👎': 1 });
  assert.deepEqual(s.get('b').emoji, {}, 'no ratings, nothing to seed');
  assert.equal(s.weight('a'), 1.55, 'the weight is the ratings and skips, as before: 1 + 0.5 × (2×3 + 2 − 1.5 − 1) / 5');
  // from here on the counts are the file's own: new ratings don't seed again
  s.react('a', '😍');
  s.recordPlay('a', { ratings: ['fire'], skipped: false, lingers: 0, crashed: false });
  s.flush();
  const again = new Stats(file);
  assert.deepEqual(again.get('a').emoji, { '😍': 4, '👍': 2, '👎': 1 });
  assert.equal(again.get('a').fire, 4);
});

test('a new piece starts with an empty tally, so a restart never seeds it from ratings', () => {
  const file = tmpFile();
  const s = new Stats(file);
  s.recordPlay('a', { ratings: ['up'], skipped: false, lingers: 0, crashed: false });
  s.flush();
  assert.deepEqual(new Stats(file).get('a').emoji, {}, 'its 👍 rating came with a 👍 reaction, which was counted live');
});

test('saving: at most once a second, even while reactions keep coming; flush writes what is pending', () => {
  const file = tmpFile();
  const s = new Stats(file);
  s.react('a', '🔥');
  const first = s.timer;
  s.react('a', '🔥');
  assert.equal(s.timer, first, 'a pending save is not pushed back');
  assert.ok(!fs.existsSync(file));
  s.flush();
  assert.equal(JSON.parse(fs.readFileSync(file, 'utf8')).a.emoji['🔥'], 2);
  assert.equal(s.timer, null);
  fs.rmSync(file);
  s.flush();
  assert.ok(!fs.existsSync(file), 'nothing pending, nothing written');
});
