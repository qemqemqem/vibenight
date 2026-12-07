import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { REACTIONS, RATINGS } from '../server/hub.js';
import { emojiLine, shortCount } from '../web/emoji.js';

test('the phone offers exactly the reactions the hub accepts', () => {
  const html = fs.readFileSync(new URL('../web/index.html', import.meta.url), 'utf8');
  const buttons = [...html.matchAll(/data-react="([^"]+)"/g)].map(m => m[1]);
  assert.deepEqual([...buttons].sort(), [...REACTIONS].sort());
});

test('the rating buttons are reactions: 😍 Love, 👍 Like, 👎 Meh', () => {
  const html = fs.readFileSync(new URL('../web/index.html', import.meta.url), 'utf8');
  const rates = [...html.matchAll(/data-react="([^"]+)" data-rate="([^"]+)"/g)].map(m => [m[1], m[2]]);
  assert.deepEqual(Object.fromEntries(rates), RATINGS);
});

test('standalone, the SDK sends every reaction from the keyboard', () => {
  const sdk = fs.readFileSync(new URL('../sdk/vibenight.js', import.meta.url), 'utf8');
  const keys = sdk.match(/const REACT_KEYS = (\{[^}]+\})/)[1];
  const sent = [...keys.matchAll(/'([^']+)'/g)].map(m => m[1]);
  assert.deepEqual([...sent].sort(), [...REACTIONS].sort());
});

test('emoji counts: most-sent first, at most six, short numbers, nothing for none', () => {
  assert.equal(emojiLine({ '😂': 40, '🔥': 212, '😍': 31 }), '🔥 212 · 😂 40 · 😍 31');
  assert.equal(emojiLine({ a: 1, b: 2, c: 3, d: 4, e: 5, f: 6, g: 7 }), 'g 7 · f 6 · e 5 · d 4 · c 3 · b 2');
  assert.equal(emojiLine({ '🔥': 1200, '💀': 0 }, 3), '🔥 1.2k');
  assert.equal(emojiLine({}), '');
  assert.equal(emojiLine(undefined), '');
  assert.deepEqual([0, 999, 1000, 1250, 9999, 12_345, 999_999, 1_234_567, 25_000_000].map(shortCount),
    ['0', '999', '1k', '1.2k', '9.9k', '12k', '999k', '1.2M', '25M']);
});
