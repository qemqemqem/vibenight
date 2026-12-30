// node --test library/nye-fake-facts/game.test.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import { parseFacts, clean, key, same, tooClose, factsFor, deal, makeBallot, scoreBallot, canPick, unmaskOrder, told, partyPoints, PER_FACT, voteTime } from './game.js';

const raw = { id: 'x', fact: 'He met ___', truth: 'a giant talking pigeon', fakes: ['a tiger', 'his wax statue', 'a kangaroo', 'two nuns', 'an ear', 'a robot'], close: ['pigeon', 'bird', 'air'], detail: 'Yes.', source: 'https://example.com' };
const [fact] = parseFacts([raw]);
const rng = (a = 7) => () => { a = (a * 16807) % 2147483647; return a / 2147483647; };

test('parseFacts lists every problem at once', () => {
  assert.throws(() => parseFacts([{ ...raw, fact: 'No hole' }, { ...raw, fakes: ['a pigeon'] }]), e => /exactly one/.test(e.message) && /used twice/.test(e.message) && /at least 6/.test(e.message) && /too close/.test(e.message));
  assert.throws(() => parseFacts([{ ...raw, source: '' }]), /source/);
});

test('answers are tidied and compared by the words that matter', () => {
  assert.equal(clean('  …A   big\ncat. '), 'A big cat');
  assert.equal(clean('x'.repeat(80)).length, 45);
  assert.equal(key('The Giant Pigeons!'), 'giant pigeon');
  assert.ok(same('a boxing kangaroo', 'Boxing Kangaroos'));
  assert.ok(same('a boxing kangaroo', 'a boxing kangeroo'));
  assert.ok(!same('a cat', 'a rat'));
  assert.ok(!same('two nuns', 'ten nuns'));
});

test('the truth and near misses are refused, other words with the same letters are not', () => {
  for (const t of ['a giant talking pigeon', 'Pigeons', 'an angry bird', 'air']) assert.ok(tooClose(fact, t), t);
  for (const t of ['a giant talking parrot', 'an airplane', 'birthday cake']) assert.ok(!tooClose(fact, t), t);
});

test('every sentence gets at most PER_FACT writers, shared evenly', () => {
  for (let n = 1; n <= 32; n++) {
    const facts = factsFor(n), load = Array(facts).fill(0);
    for (const k of deal([...Array(n).keys()], facts, rng(n)).values()) load[k]++;
    assert.ok(Math.max(...load) <= PER_FACT && Math.max(...load) - Math.min(...load) <= 1, `${n}: ${load}`);
  }
});

test('a ballot has the truth once, merges twins and fills up when short', () => {
  const lines = makeBallot(fact, [{ id: 'a', text: 'two nuns' }, { id: 'b', text: 'Two Nuns!' }], rng());
  assert.equal(lines.length, 5);
  assert.equal(lines.filter(l => l.truth).length, 1);
  assert.deepEqual(lines.find(l => l.text === 'two nuns').by, ['a', 'b']);
  assert.equal(new Set(lines.map(l => key(l.text))).size, 5);
  assert.equal(makeBallot(fact, 'cdefgh'.split('').map((id, i) => ({ id, text: `idea number ${'one two three four five six'.split(' ')[i]}` })), rng()).length, 7);
});

test('points: 1,000 for the truth, 500 for each person fooled, twins share', () => {
  const lines = [{ text: 't', by: [], truth: true }, { text: 'f', by: ['a'], truth: false }, { text: 'g', by: ['b', 'c'], truth: false }, { text: 'house', by: [], truth: false }];
  const r = scoreBallot(lines, new Map([['a', 0], ['b', 1], ['c', 1], ['d', 2], ['e', 3]]));
  assert.deepEqual(r.get('a'), { found: 1000, fooled: 1000, victims: ['b', 'c'], pick: 0 });
  assert.equal(r.get('b').fooled, 250);
  assert.equal(r.get('c').fooled, 250);
  assert.deepEqual(r.get('e'), { found: 0, fooled: 0, victims: [], pick: 3 });
  assert.ok(!canPick(lines, 'a', 1) && canPick(lines, 'a', 0) && !canPick(lines, 'a', 4) && !canPick(lines, 'a', '0'));
  assert.deepEqual(unmaskOrder(lines, new Map([['b', 1], ['c', 1], ['d', 2]])), { unpicked: [3], picked: [2, 1], truth: 0, votes: [0, 2, 1, 0] });
});

test('a sentence is told with the lie in it, and loses words at the front when it is long', () => {
  assert.equal(told(fact, 'two nuns', 50), 'He met two nuns');
  const long = { before: 'In November, a Detroit bus driver lowered the wheelchair ramp and let on', after: '' };
  assert.equal(told(long, 'a grand piano', 60), '…driver lowered the wheelchair ramp and let on a grand piano');
  assert.equal(told({ before: 'The tune “Auld Lang Syne” means', after: '' }, 'tea', 50), 'The tune ‘Auld Lang Syne’ means tea');
  for (let n = 30; n < 90; n++) assert.ok(told(long, 'a grand piano', n).length <= n);
});

test('party points are in proportion to the best score', () => {
  assert.deepEqual([4000, 1000, 0].map(s => partyPoints(s, 4000)), [100, 25, 10]);
});

test('a short clock drops the last ballots, not all of them', () => {
  const o = { reveal: 18, shortest: 7, longest: 20 };
  assert.equal(voteTime(200, 4, o), 20);     // plenty of time: the longest vote
  assert.equal(voteTime(120, 4, o), 12);     // shared over all four
  assert.equal(voteTime(100, 4, o), 7);      // just fits
  assert.equal(voteTime(80, 4, o), 9);       // three fit, and share the clock
  assert.equal(voteTime(26, 4, o), 8);       // one fits
  assert.equal(voteTime(24, 4, o), 0);       // none do
});
