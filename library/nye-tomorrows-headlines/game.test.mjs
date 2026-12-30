// node --test library/nye-tomorrows-headlines/game.test.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import * as g from './game.js';

const dice = (s = 1) => () => (s = (s * 16807) % 2147483647) / 2147483647;
const ids = n => Array.from({ length: n }, (_, i) => `p${i}`);
const raw = JSON.parse(fs.readFileSync(new URL('headlines.json', import.meta.url), 'utf8'));
const TIME = 298 - 5 - 19;     // what stage.js has for rounds: the cap, less the opening and the finale

test('headlines.json is valid, and big enough for a few games', () => assert.ok(g.parseHeadlines(raw).length >= 60));

test('mistakes in the file are all listed at once', () => {
  assert.throws(() => g.parseHeadlines([{ section: 'A', photo: 'x', headline: 'No hole', house: ['a', 'b'] }, { section: 'A', photo: 'x', headline: 'A ____', house: ['a'], typo: 1 }]),
    e => /exactly one hole/.test(e.message) && /at least two/.test(e.message) && /unknown key "typo"/.test(e.message));
});

test('tidying', () => {
  assert.equal(g.clean('  a  big\ngoose. '), 'a big goose');
  assert.equal(g.clean('wait...'), 'wait...');
  assert.equal(g.poster('“run”'), '“Run”');
  assert.equal(g.poster('🦆 ducks'), '🦆 Ducks');
  assert.equal(g.poster('3 geese'), '3 geese');
  assert.ok(g.same('The Boat!', 'the boat'));
  assert.ok(!g.same('🦆', '🐐'));
});

test('from 1 to 32 people: everyone writes, every page has a voter, and the first round fits', () => {
  for (let n = 1; n <= 32; n++) {
    const p = g.planRound(n, TIME, true), pages = g.deal(ids(n), p.sizes, p.each, dice(n));
    for (const id of ids(n)) assert.equal(pages.filter(w => w.includes(id)).length, p.each, `${n}: ${id}`);
    for (const w of pages) {
      assert.equal(new Set(w).size, w.length);
      assert.ok(w.length <= 4);
      if (n > 1) assert.ok(n - w.length >= (n > 3 ? 2 : 1), `${n} people, ${w.length} on a page`);
    }
    assert.ok(p.seconds <= TIME, `${n} people need ${p.seconds} s`);
  }
});

test('small rooms get several rounds, and later rounds never overrun', () => {
  const rounds = n => { let left = TIME, k = 0; for (let p; (p = g.planRound(n, left, k === 0)); k++) { left -= p.seconds; assert.ok(left >= 0); } return k; };
  for (const n of [2, 3, 4, 6, 8, 10, 12]) assert.ok(rounds(n) >= 2, `${n} people: ${rounds(n)}`);
  assert.equal(rounds(30), 1);
});

test('a page: blanks are left out, a lone line gets a house rival, a borrowed line never faces itself', () => {
  const h = g.parseHeadlines([{ section: 'A', photo: 'x', headline: 'Man bites ____', house: ['dog', 'Dave'] }])[0];
  assert.equal(g.makePage(h, ['a', 'b'], new Map([['a', '  ']]), dice()), null);
  assert.deepEqual(g.makePage(h, ['a', 'b', 'c'], new Map([['a', 'x'], ['b', 'y']]), dice()).map(v => v.by).sort(), ['a', 'b']);
  const page = g.makePage(h, ['a'], new Map([['a', 'Dog!']]), dice());
  assert.deepEqual(page.find(v => v.by === null).text, 'Dave');
  assert.equal(page.find(v => v.by === 'a').borrowed, true);
});

test('who may vote', () => {
  const v = [{ by: 'a' }, { by: 'b' }, { by: null }];
  assert.ok(!g.canPick(v, 'a', 1));
  assert.ok(g.canPick(v, 'c', 2));
  assert.ok(!g.canPick(v, 'c', 3));
  assert.ok(g.canPick(v, 'a', 1, true));
  assert.ok(!g.canPick(v, 'a', 0, true));
});

test('points', () => {
  const v = [{ by: 'a' }, { by: 'b', borrowed: true }, { by: null }], votes = o => new Map(Object.entries(o));
  let r = g.count(v, votes({ x: 0, y: 0, z: 1, w: 2 }));
  assert.deepEqual(r.map(x => [x.points, x.bonus, x.best]), [[200, 0, true], [50, 0, false], [0, 0, false]]);
  r = g.count(v, votes({ x: 0, y: 0, z: 0 }));
  assert.deepEqual([r[0].points, r[0].bonus, r[0].sweep], [300, 300, true]);
  assert.equal(g.count(v, votes({ x: 0 }))[0].sweep, false);
  assert.deepEqual(g.count(v, votes({})).map(x => x.best), [false, false, false]);
  assert.deepEqual(g.count(v, votes({ x: 2, y: 2 })).map(x => x.points + x.bonus), [0, 0, 0]);
});

test('finalists: the best share, one line each, no house lines', () => {
  const f = g.finalists([{ by: 'a', votes: 2, share: 1 }, { by: 'a', votes: 1, share: 0.5 }, { by: null, votes: 9, share: 1 }, { by: 'b', votes: 3, share: 0.6 }, { by: 'c', votes: 0, share: 0 }]);
  assert.deepEqual(f.map(x => [x.by, x.share]), [['a', 1], ['b', 0.6]]);
});
