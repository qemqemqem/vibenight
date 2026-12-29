// The show between games is drawn from its beat and the clock alone (web/show-*.js), so
// it can be drawn here too: on a canvas that refuses what a real one silently ignores.
import test from 'node:test';
import assert from 'node:assert/strict';

const measure = text => ({ width: [...text].length * 20 });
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
        if (name === 'measureText') return measure(args[0]);
      };
    },
    set(o, name, v) {
      check(name, [v]);
      if (name === 'fillStyle' || name === 'strokeStyle') assert.match(v, /^(#[0-9a-f]{6}|#fff|rgba\([\d., e-]+\))$/i, `${name} = ${v}`);
      return true;
    },
  });
}
globalThis.Path2D = class { constructor(d) { assert.doesNotMatch(d, /NaN|undefined|Infinity/, d); } };
globalThis.OffscreenCanvas = class { getContext() { return fakeCanvas(); } };
globalThis.Image = class { naturalWidth = 800; naturalHeight = 450; };

const { podium } = await import('../web/show-podium.js');
const { memory } = await import('../web/show-memory.js');
const { boil } = await import('../web/ink.js');
const view = { x0: -200, y0: 0, x1: 2120, y1: 1080, calm: false };

function drawAll(scene, seconds) {
  for (let t = 0; t < seconds; t += 0.07) {
    const ctx = fakeCanvas();
    boil(t);
    scene.draw(ctx, t, view);
    assert.equal(ctx.depth, 0, `at ${t.toFixed(2)} s it saved more than it restored`);
    assert.ok(ctx.calls > 10, `nothing drawn at ${t.toFixed(2)} s`);
  }
  for (const [at, name] of scene.cues) assert.ok(at >= 0 && at < 9 && typeof name === 'string', `cue ${name} at ${at}`);
}
// ranks as on the scoreboard: equal points share one
const table = (points, more = {}) => points.map((p, i) => ({ name: `P${i}`, look: i * 5, points: p, rank: points.indexOf(p) + 1, gained: 10 * i, moved: null, ...more[i] }));

test('the podium draws for any number of people, ties and all', () => {
  for (const points of [[50], [50, 50], [90, 50], [90, 50, 50], [70, 70, 70], [9, 8, 7, 6], [5, 5, 5, 5, 5, 5, 5, 5], [99999, 70, 60, 50, 40, 30, 20, 10]]) {
    drawAll(podium({ line: 'Still P0 on top', rows: table(points), more: points.length === 8 ? 24 : 0 }), 11);
  }
});

test('climbs, falls and a crown that changes heads', () => {
  const rows = [90, 80, 70, 60, 50, 40, 30, 20];
  drawAll(podium({ line: 'P0 takes the lead!', rows: table(rows, { 0: { moved: 1 }, 1: { moved: -1 } }) }), 11);
  drawAll(podium({ line: 'P0 takes the lead!', rows: table(rows, { 0: { moved: 4 }, 2: { moved: 11 }, 3: { moved: -3 }, 5: { moved: 2 }, 7: { moved: -2 } }), more: 3 }), 11);
});

test('a highlight draws with a picture or without, whoever is left of the people in it', () => {
  const beat = { at: 1000, tonight: true, title: 'Doodle Duel', text: 'Al and Alma both drew a banana', emoji: '🍌', image: null, players: [{ name: 'Al', look: 3 }, { name: 'Alma', look: 9 }] };
  const four = ['Al', 'Alma', 'Bo', 'Cy'].map((name, look) => ({ name, look }));
  for (const more of [{}, { image: '/highlights/x.jpg' }, { players: [{ name: 'Al', look: null }] }, { players: four, emoji: '' }, { tonight: false, text: 'word '.repeat(28).trim(), image: '/highlights/x.jpg' }]) {
    drawAll(memory({ ...beat, ...more }, { now: 3600_000, title: 'Remember this?' }), 6);
  }
});
