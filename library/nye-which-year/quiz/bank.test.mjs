// node --test library/nye-which-year/quiz/bank.test.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import { parseBank as parse, choosePlan, stillToAsk, scoreAll, moments, partyPoints, validAnswer, axisFor, hangTags, format, idOf } from './bank.js';

const link = 'https://en.wikipedia.org/wiki/Quiz';
const parseBank = list => parse(list.map(q => ({ link, ...q })));   // every question needs a link
const one = raw => parseBank([{ q: 'Q?', ...raw }])[0];
const odds = { q: 'According to Polymarket, what’s most likely?', source: 'Polymarket, December 29' };
const alone = (q, v) => scoreAll(q, new Map([['a', v]])).get('a').pts;   // nobody to be closer than

test('a question about odds names the market, and never asks what will happen', () => {
  assert.equal(one({ odds: { a: 20, b: 40 }, ...odds }).market, 'Polymarket');
  assert.equal(one({ year: 2020 }).market, '');
  assert.throws(() => one({ ...odds, q: 'Who will win?', odds: { a: 20, b: 40 } }), /According to Polymarket.*most likely/s);
  assert.throws(() => one({ ...odds, q: 'According to Polymarket, who will win?', odds: { a: 20, b: 40 } }), /most likely/);
  assert.throws(() => one({ ...odds, q: 'What’s the chance of rain?', chance: 20 }), /whose odds/);
  assert.throws(() => one({ ...odds, q: 'According to Kalshi, what’s the chance of rain?', chance: 20 }), /Polymarket/);
});

test('a year goes to the shortest round it fits, or the one it asks for', () => {
  assert.equal(one({ year: 2026 }).round, 10);
  assert.equal(one({ year: 2017 }).round, 10);
  assert.equal(one({ year: 2016 }).round, 25);
  assert.equal(one({ year: 2001 }).round, 100);
  assert.equal(one({ year: 2019, round: 100 }).lo, 1927);
  assert.throws(() => one({ year: 1926 }), /1927 to 2026/);
  assert.throws(() => one({ year: 1990, round: 10 }), /round must be 100/);
});

test('bad questions are refused, all at once', () => {
  assert.throws(() => parseBank([{ q: 'a' }, { q: 'b', options: ['x', 'y'], answer: 'z' }]), /2 problem/);
  assert.throws(() => one({ number: 5, options: ['a', 'b'], answer: 'a' }), /exactly one/);
  assert.throws(() => one({ number: 0 }), /needs miss/);
  assert.throws(() => one({ chance: 12 }), /source/);
  assert.throws(() => one({ ...odds, source: 'Polymarket', chance: 12 }), /its date/);
  assert.throws(() => one({ odds: { a: 40, b: 40 }, ...odds }), /favorite/);
  assert.throws(() => one({ odds: { a: 80, b: 40 }, ...odds }), /add up/);
  assert.throws(() => one({ number: 5, tolerance: 2 }), /unknown key/);
  assert.throws(() => parseBank([{ q: 'Same?', year: 2020 }, { q: 'same', year: 2021 }]), /repeats question 1/);
  assert.throws(() => parseBank([{ id: 'A', q: 'One', year: 2020 }, { id: 'A', q: 'Two', year: 2021 }]), /repeats question 1/);
});

test('points: closeness, a bonus for exact and for closest', () => {
  const y = one({ year: 2020 });
  assert.deepEqual([2020, 2021, 2025, 2026].map(v => alone(y, v)), [1500, 800, 0, 0]);
  const r = scoreAll(y, new Map([['a', 2021], ['b', 2023], ['c', 2019]]));
  assert.deepEqual([...r.values()].map(x => x.pts), [1050, 400, 1050]);
  assert.deepEqual(scoreAll(y, new Map([['a', 2020], ['b', 2023]]), 2).get('a'), { off: 0, best: true, parts: { close: 2000, exact: 1000, closest: 500 }, pts: 3500 });
  const n = one({ number: 48 });
  assert.equal(alone(n, 36), 500);
  assert.equal(alone(n, 5000), 0);
});

test('points: a pick is worth its option', () => {
  const c = one({ options: ['x', 'y'], answer: 'y' });
  assert.deepEqual([0, 1].map(v => alone(c, v)), [0, 1000]);
  const m = one({ odds: { a: 20, b: 40, c: 10 }, ...odds });
  assert.deepEqual([0, 1, 2].map(v => alone(m, v)), [500, 1000, 250]);
  assert.equal(m.source, 'Polymarket, December 29');
  assert.equal(m.day, 'December 29');
});

test('answers a phone may send', () => {
  const y = one({ year: 2020 }), p = one({ chance: 30, ...odds }), n = one({ number: 48 }), c = one({ options: ['x', 'y'], answer: 'y' });
  assert.ok(validAnswer(y, 2017) && !validAnswer(y, 2016) && !validAnswer(y, 2018.5) && !validAnswer(y, '2018'));
  assert.ok(validAnswer(p, 0) && validAnswer(p, 100) && !validAnswer(p, 101));
  assert.ok(validAnswer(n, 1e6) && !validAnswer(n, -1) && !validAnswer(n, NaN));
  assert.ok(validAnswer(c, 1) && !validAnswer(c, 2) && !validAnswer(c, null));
});

test('the plan prefers questions nobody has seen, then the oldest', () => {
  const bank = parseBank(Array.from({ length: 12 }, (_, i) => ({ q: `Q${i}`, number: i + 1 })));
  const asked = Object.fromEntries(bank.slice(0, 8).map((q, i) => [q.id, 100 + i]));
  const ids = choosePlan(bank, 6, Math.random, { asked }).map(q => q.text).sort();
  assert.deepEqual(ids, ['Q0', 'Q1', 'Q10', 'Q11', 'Q8', 'Q9']);
  const years = parseBank([2020, 2021, 2022, 2010, 2011, 2012, 1950, 1960, 1970].map(y => ({ q: `Y${y}`, year: y })));
  assert.deepEqual(choosePlan(years, 2, Math.random, { rounds: true }).map(q => q.round), [10, 10, 25, 25, 100, 100]);
});

test('Which Year gets to its last round however slow the room is', () => {
  const play = (clock, each) => {
    const asked = [];
    let left = [10, 25, 100].flatMap(round => Array(5).fill({ round }));
    for (let room = clock; left.length && room >= 1; room -= each) {
      left = stillToAsk(left, asked.at(-1), room);
      asked.push(left[0].round);
      left = left.slice(1);
    }
    return [10, 25, 100].map(r => asked.filter(x => x === r).length);
  };
  assert.deepEqual(play(16, 1), [5, 5, 5]);          // time for everything
  assert.deepEqual(play(10.2, 1), [4, 3, 3]);        // a five-minute clock, and everyone takes as long as they can
  assert.deepEqual(play(10.2, 0.75), [5, 4, 4]);     // the same clock, and quicker answers
});

test('the number line holds the answer and leaves wild guesses off', () => {
  for (const [number, guesses] of [[48, [32, 64, 9999]], [104, []], [1.2, [1, 3]], [0.05, [0.04]], [2.4e6, [1e6, 9e9]], [2026, [2025, 1990]]]) {
    const a = axisFor(one({ number }), guesses);
    assert.ok(a.lo < number && a.hi > number, `${number} in ${a.lo}..${a.hi}`);
    assert.ok(a.hi < number * 4, `${number}: ${a.hi} is not stretched`);
    assert.ok(a.ticks.length >= 3 && a.ticks.length <= 12, `${number}: ${a.ticks}`);
  }
  assert.deepEqual(axisFor(one({ year: 2020 })).ticks.length, 10);
  assert.deepEqual(axisFor(one({ year: 2010 })).ticks, [2005, 2010, 2015, 2020, 2025]);
});

test('name tags never overlap and stay on the line', () => {
  const tags = Array.from({ length: 30 }, (_, i) => ({ x: (i * 37) % 66, w: 7 }));
  const { at, rows } = hangTags(tags, 66, 0.4);
  for (let i = 0; i < tags.length; i++) {
    assert.ok(at[i].left >= 0 && at[i].left + 7 <= 66.0001);
    for (let j = 0; j < i; j++) if (at[i].row === at[j].row) assert.ok(Math.abs(at[i].left - at[j].left) >= 7.399);
  }
  // no more rows than the most tags that share one spot
  const deepest = Math.max(...at.map(a => at.filter(b => b.left <= a.left && b.left + 7.4 > a.left).length));
  assert.equal(rows, deepest);
});

test('formatting', () => {
  assert.equal(format(one({ year: 1969 }), 1969), '1969');
  assert.equal(format(one({ number: 95000, prefix: '$' }), 95000), '$95,000');
  assert.equal(format(one({ chance: 12, ...odds }), 12), '12%');
  assert.equal(idOf('Same?'), idOf('same'));
});

test('party points are in proportion to the best score', () => {
  assert.deepEqual([5000, 2500, 40, 0].map(s => partyPoints(s, 5000)), [100, 50, 10, 10]);
});

test('moments: the wildest miss and the only right answer', () => {
  const name = id => id.toUpperCase(), told = (raw, answers) => moments(one(raw), new Map(Object.entries(answers)), name);
  const bridge = { q: 'The bridge opened.', year: 1937 };
  assert.deepEqual(told(bridge, { ada: 1937, bo: 2011, cy: 1940 }).map(m => [m.kind, m.id, m.text]), [
    ['miss', 'bo', 'BO put this in 2011: “The bridge opened.” It was 1937.'],
    ['feat', 'ada', 'Only ADA knew the exact year of this: “The bridge opened.” (1937)'],
  ]);
  assert.deepEqual(told(bridge, { ada: 1937, bo: 1937, cy: 1940 }), []);        // two knew it, and nobody was far off
  assert.deepEqual(told(bridge, { ada: 1937, bo: 2011 }), []);                  // too few people to call it a feat or a flop
  assert.deepEqual(told({ q: 'How many?', number: 50 }, { ada: 5000, bo: 60, cy: 45 }).map(m => m.text), ['Asked “How many?”, ADA said 5,000. It was 50.']);
  assert.deepEqual(told({ ...odds, q: 'According to Polymarket, what’s the chance?', chance: 8 }, { ada: 95, bo: 8, cy: 20 }).map(m => m.text), ['Asked “What’s the chance?”, ADA said 95%. Polymarket said 8%.']);
  assert.equal(told({ q: '“Barbie” opened.', year: 1960 }, { ada: 1960, bo: 1963, cy: 1970 })[0].text, 'Only ADA knew the exact year of this: “‘Barbie’ opened.” (1960)');
  const pick = { q: 'Which?', options: ['Pug', 'Poodle'], answer: 'Pug' };
  assert.deepEqual(told(pick, { a: 0, b: 1, c: 1, d: 1, e: 1 }).map(m => m.text), ['Only A got this one right: “Which?” (Pug)']);
  assert.deepEqual(told({ ...bridge, q: 'A very long sentence about a bridge '.repeat(4) }, { ada: 1937, bo: 2011, cy: 1940 }), []);   // over 140 characters
});

test('a question needs a link to a page that says so, or two', () => {
  const q = { q: 'The bridge opened.', year: 1937 };
  assert.deepEqual(one(q).links, [link]);
  assert.deepEqual(one({ ...q, link: [link, 'https://a.example/'] }).links, [link, 'https://a.example/']);
  for (const bad of [undefined, '', 'Wikipedia', 'http://a.example/', [], [link, link, link]]) assert.throws(() => one({ ...q, link: bad }), /needs a link/);
});
