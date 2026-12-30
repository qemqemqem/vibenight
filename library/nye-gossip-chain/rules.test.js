// node --test library/nye-gossip-chain/rules.test.js
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { makePlan, workTime, chainTime, stepsLeft, nextKind, match, deal, dealOne, planShow, tally, clean, shorten, share, moments, partyPoints, ENDING, PAGE, TEXT_MAX } from './rules.js';

const random = seed => () => { seed = (seed * 48271) % 2147483647; return seed / 2147483647; };
const people = n => Array.from({ length: n }, (_, i) => `p${i}`);
let key = 0;
const link = (by, kind) => ({ key: `k${key++}`, by, kind, hearts: new Set() });

/** Play the passing-on part of a game. here(step): who's in the room for that step. */
function play(steps, here, rnd) {
  let chains = here(1).map((id, i) => ({ id: i, links: [link(id, 'write')] })), n = chains.length, kind = 'write';
  const met = new Map(), log = [];
  for (let step = 2; step <= steps; step++) {
    kind = nextKind(chains, kind, here(step).length);
    const dealt = deal(chains, here(step), kind, rnd, (id, from) => met.get(`${id} ${from}`) ?? 0), taken = new Set();
    log.push(dealt);
    const before = new Map(chains.map(c => [c, [...c.links]]));
    for (const [id, c] of dealt) {
      const from = before.get(c).at(-1).by, l = link(id, kind);
      met.set(`${id} ${from}`, (met.get(`${id} ${from}`) ?? 0) + 1);
      if (taken.has(c)) chains.push({ id: n++, links: [...before.get(c), l] }); else { taken.add(c); c.links.push(l); }
    }
  }
  return { chains, log };
}

test('steps for the default cap and for ten minutes', () => {
  for (const n of [2, 3, 4, 8, 25, 32]) assert.deepEqual(makePlan(300, n), { steps: 5, speed: 1 });
  for (const n of [3, 4, 8]) assert.deepEqual(makePlan(600, n), { steps: 7, speed: 1 });
  for (const n of [9, 25, 32]) assert.deepEqual(makePlan(600, n), { steps: 9, speed: 1 });
  assert.equal(makePlan(420, 25).steps, 7);
  for (let t = 60; t <= 900; t += 15) for (const n of [2, 5, 9, 32]) {
    const { steps, speed } = makePlan(t, n);
    assert.equal(steps % 2, 1);
    if (t >= 120) assert.ok(workTime(steps, speed) + ENDING + chainTime(3) <= t + 1, `${t} s, ${n} people: ${steps} steps at ${speed}`);
  }
});
test('a clock that runs fast drops steps two at a time', () => {
  assert.equal(stepsLeft(200, 4, 1), 4);
  assert.equal(stepsLeft(130, 4, 1), 2);
  assert.equal(stepsLeft(60, 4, 1), 0);
});
test('drawing and telling take turns, unless nobody drew', () => {
  const chains = kinds => kinds.map(k => ({ links: [link('a', k)] }));
  assert.equal(nextKind(chains(['write', 'write']), 'write', 2), 'draw');
  assert.equal(nextKind(chains(['draw', 'draw', 'write']), 'draw', 3), 'tell');
  assert.equal(nextKind(chains(['draw', 'write', 'write', 'write', 'write']), 'draw', 5), 'draw');
  assert.equal(nextKind([], 'write', 2), null);
});
test('match finds the cheapest pairing', () => {
  assert.deepEqual(match([[4, 1, 3], [2, 0, 5], [3, 2, 2]]), [1, 0, 2]);
  assert.deepEqual(match([[5, 9, 1], [1, 9, 1]]), [2, 0]);
});
test('nobody meets a chain twice while there are enough people', () => {
  for (const [n, steps] of [[5, 5], [6, 5], [7, 7], [9, 9], [12, 9], [25, 9], [32, 9]]) for (let seed = 1; seed < 12; seed++) {
    const { chains } = play(steps, () => people(n), random(seed));
    assert.equal(chains.length, n);
    for (const c of chains) { assert.equal(c.links.length, steps); assert.equal(new Set(c.links.map(l => l.by)).size, steps, `${n} people, ${steps} steps`); }
  }
});
test('with few people, a chain comes back as late as it can, and never straight back', () => {
  for (const n of [2, 3, 4]) for (let seed = 1; seed < 12; seed++) {
    const { chains } = play(5, () => people(n), random(seed));
    assert.equal(chains.length, n);
    for (const c of chains) c.links.forEach((l, i) => { for (let d = 1; d < n; d++) if (i >= d) assert.notEqual(l.by, c.links[i - d].by); });
  }
});
test('people come and go: everyone here always has something to do, and chains keep alternating', () => {
  for (let seed = 1; seed < 40; seed++) {
    const rnd = random(seed), base = 3 + Math.floor(rnd() * 25), rooms = {};
    for (let s = 1; s <= 7; s++) rooms[s] = people(base + 4).filter((_, i) => (i < base ? !(s > 1 && rnd() < 0.08) : s > 1 && rnd() < 0.5));
    if (Object.values(rooms).some(r => r.length < 2)) continue;
    const { chains, log } = play(7, s => rooms[s], rnd);
    log.forEach((d, i) => assert.equal(d.size, rooms[i + 2].length));
    // A chain only ends on a drawing if there was nobody left to say what it shows.
    assert.ok(chains.filter(c => c.links.at(-1).kind === 'draw').length <= Math.max(0, chains.length - rooms[7].length));
    for (const c of chains) c.links.forEach((l, i) => assert.equal(l.kind === 'draw', i % 2 === 1));
  }
});
test('someone who walks in gets a chain that nobody else shares yet', () => {
  const chains = people(4).map((id, i) => ({ id: i, links: [link(id, 'write')] }));
  assert.equal(dealOne(chains, 'new', c => (c.id === 2 ? 1 : 2), random(3)).id, 2);
  assert.equal(dealOne([], 'new', () => 1, random(3)), null);
});
test('the show fits its time, and shows everyone something of theirs', () => {
  for (const [n, steps, time] of [[3, 5, 95], [4, 5, 95], [12, 5, 95], [25, 5, 95], [32, 5, 95], [6, 7, 215], [25, 9, 215], [32, 9, 215]]) for (let seed = 1; seed < 15; seed++) {
    const { chains } = play(steps, () => people(n), random(seed)), { shows, speed } = planShow(chains, time);
    const took = shows.reduce((s, x) => s + (x.full ? chainTime(x.full.links.length) * speed : PAGE), 0), all = shows.flatMap(x => x.page ?? [x.full]);
    assert.ok(took <= time, `${n} people: ${took} s`);
    assert.ok(shows.filter(s => s.full).length >= Math.min(n, 2), `${n} people: ${shows.filter(s => s.full).length} full`);
    assert.ok(shows.at(-1).full);
    assert.equal(new Set(all).size, all.length);
    assert.equal(new Set(all.flatMap(c => c.links.map(l => l.by))).size, n, `${n} people, ${steps} steps`);
  }
  assert.deepEqual(planShow([], 50).shows, []);
});
test('points add up', () => {
  const a = link('a', 'write'), b = link('b', 'draw'), c = link('a', 'tell');
  a.hearts.add('b'); b.hearts.add('a').add('c'); c.hearts.add('b');
  const rows = tally(['a', 'b', 'c'], [a, b, c], [{ links: [a, b, c] }]);
  assert.deepEqual(rows.map(r => [r.id, r.drawings, r.sentences, r.intact, r.total, r.rank]), [['a', 0, 200, 100, 300, 1], ['b', 200, 0, 100, 300, 1], ['c', 0, 0, 0, 0, 3]]);
});
test('party points go by the best score', () => {
  assert.deepEqual(partyPoints([{ total: 700 }, { total: 350 }, { total: 100 }, { total: 0 }]), [100, 50, 14, 0]);
  assert.deepEqual(partyPoints([{ total: 0 }, { total: 0 }]), [0, 0]);
});
test('long sentences are cut between words, and share the room', () => {
  assert.equal(shorten('A goose is elected mayor', 40), 'A goose is elected mayor');
  assert.equal(shorten('A goose is elected mayor', 15), 'A goose is…');
  assert.deepEqual(share('Rain, but angry', 'A goose is elected mayor of a small town in France', 45).map(t => t.length <= 45), [true, true]);
  assert.equal(share('Rain, but angry', 'A goose is elected mayor', 45).join('|'), 'Rain, but angry|A goose is elected mayor');
});
test('moments: whole sentences that fit, and only what the room loved', () => {
  const l = (by, name, kind, text, hearts) => ({ key: `m${key++}`, by, name, kind, text, hearts: new Set(people(hearts)) }), long = 'word '.repeat(18).trim();
  const chain = (first, last, hearts) => ({ links: [l('a', 'Ada', 'write', first, hearts), l('b', 'Bo', 'draw', undefined, hearts), l('c', 'Cy', 'tell', 'A cat', hearts), l('d', 'Dee', 'draw', undefined, hearts + 1), l('a', 'Ada', 'tell', last, hearts)] });
  const good = chain('A goose is elected mayor', 'Rain, but angry.', 3), dull = chain('One', 'Two', 0), other = chain('Three', 'Four', 2);
  const [one, two] = moments([dull, good, other], [], 5);
  assert.equal(one.text, 'Ada wrote “A goose is elected mayor”. Two drawings later it had become “Rain, but angry”.');
  assert.deepEqual([one.players, one.link], [['a'], good.links[3]]);
  assert.equal(two.text, 'Dee was asked to draw “A cat”, and drew this.');
  assert.equal(moments([good], [good], 5)[0].text, 'Ada wrote “A goose is elected mayor”. Two drawings later it was still the same story.');
  assert.deepEqual(moments([dull], [], 5), []);
  for (const m of [...moments([chain(long, long, 4), chain(long, 'x', 3)], [], 5), ...moments([chain(long, long, 4)], [], 5)]) assert.ok(m.text.length <= 140, `${m.text.length}: ${m.text}`);
  const c = chain(long, long, 4);
  assert.ok(moments([c], [c], 5)[0].text.length <= 140);
});
test('starters are short enough to draw and to fit', () => {
  const s = JSON.parse(readFileSync(new URL('./starters.json', import.meta.url)));
  assert.ok(s.length >= 50);
  assert.equal(new Set(s).size, s.length);
  for (const t of s) { assert.equal(clean(t), t); assert.ok(t.length <= TEXT_MAX - 15, t); }
});
