// What the show between games says and when (web/show.js), and the characters the phones
// draw (web/character.js), on a canvas that refuses what a real one silently ignores.
import test from 'node:test';
import assert from 'node:assert/strict';
import { ago, beatAt, listed, unnamed } from '../web/show.js';

test('each beat is up for its seconds, and the last one until the show is hidden', () => {
  const show = { startedAt: 1000, beats: [{ seconds: 9 }, { seconds: 13 }] };
  assert.deepEqual([500, 1000, 9_900, 10_000, 22_900, 60_000].map(at => beatAt(show, at)), [0, 0, 0, 1, 1, 1]);
  assert.equal(beatAt({ startedAt: 0, beats: [{ seconds: 13 }] }, 99_000), 0);
});

test('a highlight says who it is about when its line names nobody', () => {
  const players = ['Al', 'Alma', 'C++ (Bo)'].map(name => ({ name }));
  assert.deepEqual(unnamed({ text: 'Almanac bananas, and a C', players }), ['Al', 'Alma', 'C++ (Bo)']);
  for (const text of ['al’s banana', 'Nobody beat C++ (Bo)']) assert.deepEqual(unnamed({ text, players }), []);
  assert.equal(listed(['Al']), 'Al');
  assert.equal(listed(['Al', 'Alma']), 'Al and Alma');
  assert.equal(listed(['Al', 'Alma', 'Bo']), 'Al, Alma and Bo');
});

test('how long ago a highlight was', () => {
  const at = Date.UTC(2026, 11, 31, 12), mins = m => ago({ at: at - m * 60_000, tonight: true }, at);
  assert.deepEqual([1, 20, 70, 180].map(mins), ['Just now', '20 minutes ago', 'An hour ago', '3 hours ago']);
  assert.equal(ago({ at: Date.UTC(2026, 11, 24, 12), tonight: false }, at), 'December 24');
});

function fakeCanvas() {
  let depth = 0, calls = 0;
  const check = (name, args) => {
    calls++;
    for (const a of args) if (typeof a === 'number') assert.ok(Number.isFinite(a), `${name}(${args.join(', ')})`);
  };
  return new Proxy({ get depth() { return depth; }, get calls() { return calls; } }, {
    get(o, name) {
      if (name in o) return o[name];
      return (...args) => {
        check(name, args);
        if (name === 'save') depth++;
        if (name === 'restore') assert.ok(--depth >= 0, 'restored more than was saved');
        if (name === 'arc' || name === 'ellipse') assert.ok(args[2] >= 0, `${name} with a radius of ${args[2]}`);
      };
    },
    set(o, name, v) {
      check(name, [v]);
      if (name === 'fillStyle' || name === 'strokeStyle') assert.match(v, /^(#[0-9a-f]{6}|#fff|rgba\([\d., e-]+\))$/i, `${name} = ${v}`);
      return true;
    },
  });
}

test('every character draws, standing and celebrating', async () => {
  globalThis.Path2D = class { constructor(d) { assert.doesNotMatch(d, /NaN|undefined|Infinity/, d); } };
  globalThis.OffscreenCanvas = class { getContext() { return fakeCanvas(); } };
  const { drawCharacter, idle } = await import('../web/character.js');
  const { boil } = await import('../web/ink.js');
  for (const look of [null, ...Array(72).keys()]) for (const t of [0, 0.4, 3.1]) {
    const ctx = fakeCanvas();
    boil(t);
    drawCharacter(ctx, look, { ...idle(t, look), mouth: t ? 'joy' : 'smile', happy: t > 3, feet: [[-3, -8 * t], [3, -8 * t]] });
    assert.equal(ctx.depth, 0);
    assert.ok(ctx.calls > 10);
  }
});
