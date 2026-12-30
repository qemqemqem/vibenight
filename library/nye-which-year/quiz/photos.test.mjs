import test from 'node:test';
import assert from 'node:assert/strict';
import { parsePhotos } from './photos.js';

const ids = new Set(['Y10-01', 'Y10-02']);
const good = { credit: 'Jane Doe, CC BY 4.0', page: 'https://example.org/photo' };

test('a good photos.json comes back as it is', () => {
  const raw = { 'Y10-01': { ...good, note: 'This is another bridge, in 1990' } };
  assert.equal(parsePhotos(raw, ids), raw);
  assert.deepEqual(parsePhotos({}, ids), {});
});

test('every problem is named at once', () => {
  assert.throws(() => parsePhotos({ nope: good, 'Y10-01': { ...good, credit: '' }, 'Y10-02': { credit: 'x'.repeat(61), page: 'http://a', note: 'x'.repeat(61), alt: '' } }, ids), e => {
    for (const s of ['nope: there’s no question', 'Y10-01: needs "credit"', 'Y10-02: "alt" isn\'t', 'Y10-02: needs "credit"', 'Y10-02: needs "page"', 'Y10-02: "note" is over 60']) assert.ok(e.message.includes(s), s);
    return true;
  });
});
