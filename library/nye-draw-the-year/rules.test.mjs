// node --test library/nye-draw-the-year/rules.test.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { pack, unpack, simplify, countPoints, ballotPoints, thin, FILL } from './ink.js';
import { deal, ballotOk, count, standings, bind, monthCells, gridFor } from './rules.js';

const people = n => Array.from({ length: n }, (_, i) => ({ id: `p${i}`, name: `P${i}`, color: '#fff' }));
/** Everyone draws both years; the drawing's stars come from f(player, year). */
const gallery = (n, f) => people(n).flatMap((p, i) => [2026, 2027].map(year => ({ id: `${year}.${i}`, by: p.id, year, at: i, stars: f(i, year), fans: Array(Math.min(3, f(i, year))).fill('x') })));

test('a drawing survives the wire', () => {
  const d = [[0, 1, 0, 1000, 512, 63, 64, 65], [11, FILL, 1, 2]];
  assert.deepEqual(unpack(pack(d)), d);
  assert.deepEqual(unpack(''), []);
  for (const bad of [null, 5, 'abc', '00123', '0z0000', 'z00000', '000000.']) assert.equal(unpack(bad), null, String(bad));
});

test('a full ballot fits in a phone state', () => {
  const messy = Array.from({ length: 300 }, (_, s) => [s % 11, s % 3, ...Array.from({ length: 80 }, (_, i) => Math.round(500 + 400 * Math.sin(i * (s + 1) * 1.7)))]);
  for (const n of [1, 12, 32]) {
    const one = pack(simplify(messy, ballotPoints(n)));
    assert.ok(countPoints(unpack(one)) > 200);
    assert.ok(n * (one.length + 120) < 200 * 1024, `${n} drawings are ${n * one.length} bytes`);
  }
});

test('thinning keeps the ends and the corners', () => {
  assert.deepEqual(thin([0, 0, 0, 0, 100, 1, 200, 0, 200, 100, 200, 200], 3), [0, 0, 0, 0, 200, 0, 200, 200]);
});

test('prompts go round everyone before any comes up again', () => {
  const offered = new Map(), all = ['a', 'b', 'c', 'd', 'e', 'f'];
  assert.deepEqual([...deal(all, 3, offered, Math.random), ...deal(all, 3, offered, Math.random)].sort(), all);
});

test('ballots: three stars, none for yourself', () => {
  const ds = [{ id: 'a', by: 'p0' }, { id: 'b', by: 'p1' }, { id: 'c', by: 'p2' }];
  assert.ok(ballotOk({}, ds, 'p0'));
  assert.ok(ballotOk({ b: 3 }, ds, 'p0'));
  assert.ok(ballotOk({ b: 1, c: 2 }, ds, 'p0'));
  for (const bad of [{ a: 1 }, { b: 4 }, { b: 2, c: 2 }, { z: 1 }, { b: 0 }, { b: 0.5 }, null]) assert.ok(!ballotOk(bad, ds, 'p0'), JSON.stringify(bad));
  count(ds, new Map([['p0', { b: 1, c: 2 }], ['p1', { c: 1 }]]));
  assert.deepEqual(ds.map(d => [d.stars, d.fans.length]), [[0, 0], [1, 1], [3, 2]]);
});

test('standings add up, and ties share a rank', () => {
  const rows = standings(people(3), gallery(3, (i, y) => (i === 2 ? 0 : y === 2026 ? 1 + i : 2 - i)));
  for (const r of rows) assert.equal(r.total, r.y26 + r.y27);
  assert.deepEqual(rows.map(r => r.rank), [1, 1, 3]);
  assert.equal(standings(people(1), [])[0].y26, null);
});

test('the calendar covers the year once, for any number of drawings', () => {
  for (let n = 1; n <= 32; n++) {
    const ds = gallery(n, (i, y) => (i * 7 + y) % 9), rows = standings(people(n), ds), c = bind(ds, rows);
    assert.deepEqual(c.pages.flatMap(p => p.months), Array.from({ length: 12 }, (_, i) => i), `${n} players`);
    assert.equal(new Set([...c.cover, ...c.pages.map(p => p.drawing)]).size, c.cover.length + c.pages.length, 'no drawing twice');
    assert.equal(c.pages.length, Math.min(12, ds.length - c.cover.length));
    const stars = c.pages.map(p => p.drawing.stars);
    assert.deepEqual(stars, [...stars].sort((a, b) => a - b), 'December is the best');
    if (n <= 12) assert.equal(new Set([...c.cover, ...c.pages.map(p => p.drawing)].map(d => d.by)).size, n, 'everyone is in it');
  }
});

test('the cover is the winner’s best drawing; with no stars there is no winner', () => {
  const ds = gallery(4, (i, y) => (i === 1 ? (y === 2026 ? 5 : 1) : 2)), c = bind(ds, standings(people(4), ds));
  assert.deepEqual([c.winners, c.cover.map(d => d.id)], [['p1'], ['2026.1']]);
  const none = gallery(3, () => 0), e = bind(none, standings(people(3), none));
  assert.deepEqual([e.winners, e.cover.length, e.pages.length], [[], 1, 5]);
  const lone = bind(none.slice(0, 1), standings(people(3), none.slice(0, 1)));
  assert.equal(lone.pages.length, 0);
});

test('a detailed drawing keeps nearly all the points it may have', () => {
  const wiggles = Array.from({ length: 40 }, (_, k) => [k % 11, k % 3, ...Array.from({ length: 60 }, (_, j) => [500 + Math.round(300 * Math.sin(j / 9 + k) + 25 * Math.sin(j * 1.7)), 500 + Math.round(300 * Math.cos(j / 7 + k) + 25 * Math.cos(j * 2.3))]).flat()]);
  for (const n of [16, 24, 32]) {
    const kept = countPoints(simplify(wiggles, ballotPoints(n)));
    assert.ok(kept <= ballotPoints(n) && kept > ballotPoints(n) * 0.85, `${n}: ${kept} of ${ballotPoints(n)}`);
  }
});

test('2027 starts on a Friday', () => {
  assert.equal(monthCells(2027, 0).indexOf(1), 5);
  assert.equal(monthCells(2027, 1).filter(Boolean).length, 28);
});

test('grids fit their box', () => {
  for (let n = 1; n <= 32; n++) {
    const g = gridFor(n, 93, 41, { gap: 1, tall: 1.08, extra: 2 });
    assert.ok(g.cols * g.rows >= n && g.cols * g.size + g.cols - 1 <= 93.01 && g.rows * (g.size * 1.08 + 2) + g.rows - 1 <= 41.01, `${n}`);
  }
});

test('prompts fit on the phone, and none is there twice', () => {
  const all = JSON.parse(fs.readFileSync(new URL('./prompts.json', import.meta.url), 'utf8'));
  for (const y of ['2026', '2027']) {
    assert.ok(all[y].length >= 40);
    assert.equal(new Set(all[y]).size, all[y].length);
    for (const p of all[y]) assert.ok(p.length <= 60, p);
  }
});
