// The forge's health: a broken forge stops, says so honestly, and starts again
// when the host taps Retry. A stand-in for Claude Code (FAKE_CLAUDE_MODE) crashes,
// stalls or succeeds on cue; the smoke test is swapped for a checker.
import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { Forge } from '../server/forge.js';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const bin = fs.mkdtempSync(path.join(os.tmpdir(), 'vn-fake-claude-'));
const fake = path.join(bin, 'claude');
fs.writeFileSync(fake, `#!/usr/bin/env node
const mode = process.env.FAKE_CLAUDE_MODE;
const say = ev => process.stdout.write(JSON.stringify(ev) + '\\n');
say({ type: 'system', subtype: 'init' });
if (mode === 'crash') { process.stderr.write('boom: the API said no\\n'); process.exit(1); }
if (mode === 'stall') setTimeout(() => {}, 1e9);
else if (mode === 'chatty') setInterval(() => say({ type: 'assistant', message: { content: [] } }), 20);
else { say({ type: 'result', subtype: 'success', result: 'done', total_cost_usd: 1.25 }); process.exit(0); }
`, { mode: 0o755 });
process.env.FORGE_CLAUDE = fake;
after(() => fs.rmSync(bin, { recursive: true, force: true }));

let mode = 'ok';
let problems = [];
function forge(opts = {}) {
  const dataDir = opts.dataDir ?? fs.mkdtempSync(path.join(os.tmpdir(), 'vn-forge-'));
  const libraryDir = path.join(dataDir, 'lib');
  fs.mkdirSync(libraryDir, { recursive: true });
  const told = [];
  const kept = [];
  const director = {
    phones: new Map([['ph1', { name: 'Ada' }], ['ph2', { name: 'Bo' }]]), play: null, pieces: new Map(),
    toast() {}, tellPhone: (id, m) => told.push([id, m]),
  };
  const f = new Forge({
    director, root, libraryDir, dataDir, author: 'tester', builder: 'claude', parallel: 1, log: () => {},
    keeper: { start() {}, close() {}, status: () => ({ on: true, counts: {} }), keep: (slug, info) => kept.push([slug, info]) },
    checker: w => { w.title = `Piece for ${w.byName}`; return problems; },
    budgetUsd: null, canary: false, ...opts,
  });
  clearInterval(f.timer);   // the tests drive maybeBuild themselves
  after(() => f.close());
  return { f, told, kept, dataDir };
}
const settle = async f => { while (f.building.size) await Promise.allSettled([...f.building]); };
const run = async (f, m) => { process.env.FAKE_CLAUDE_MODE = mode = m; f.maybeBuild(); await settle(f); };

test('a forge failure keeps the wish, says so honestly, and two in a row stop the forge until Retry', async () => {
  problems = [];
  const { f, told, kept } = forge();
  f.wish('ph1', { text: 'jellyfish that dance when we laugh' });
  const w = f.wishes[0];

  await run(f, 'crash');
  assert.equal(w.status, 'open', 'the wish goes back in line');
  assert.equal(w.attempts, 1);
  assert.match(w.lastError, /exited with 1: boom/);
  assert.equal(f.health.consecutive, 1);
  assert.equal(f.health.paused, null, 'one failure is not enough to stop');
  const toast = told.find(([id, m]) => id === 'ph1' && m.t === 'toast');
  assert.match(toast[1].text, /not your wish's fault/);

  await run(f, 'crash');
  assert.equal(f.health.paused?.by, 'breaker');
  assert.equal(w.status, 'open');
  assert.equal(w.attempts, 2);
  assert.equal(f.publicView().paused, true);
  assert.match(f.publicView().pause.reason, /resting until the host fixes it/);
  assert.doesNotMatch(f.publicView().pause.reason, /boom/, "guests aren't shown the error");
  assert.match(f.adminView().paused.reason, /2 builds in a row failed/);

  await run(f, 'ok');
  assert.equal(w.status, 'open', 'a stopped forge starts nothing');

  f.resume();
  await settle(f);
  assert.equal(w.status, 'ready');
  assert.equal(f.health.consecutive, 0);
  assert.ok(f.health.lastSuccessAt);
  assert.equal(kept.length, 1, 'the keeper is handed the new piece');
  assert.equal(kept[0][0], w.slug);
  assert.equal(kept[0][1].wishedBy, 'Ada');
  assert.ok(fs.existsSync(path.join(f.libraryDir, w.slug, 'lineage.json')));
});

test('a builder that goes quiet is stopped by the stall watchdog, and its cost counts as unknown', async () => {
  problems = [];
  const { f } = forge({ stallMs: 250 });
  f.wish('ph1', { text: 'a sleepy cat made of clouds' });
  const t0 = Date.now();
  await run(f, 'stall');
  assert.ok(Date.now() - t0 < 5000, 'it did not wait for the 25-minute cap');
  const w = f.wishes[0];
  assert.equal(w.status, 'open');
  assert.match(w.lastError, /stalled/);
  const b = f.health.builds.at(-1);
  assert.equal(b.ok, false);
  assert.equal(b.kind, 'forge');
  assert.equal(b.usd, null);
  assert.equal(f.spent24h(), 3);
});

test('a builder that keeps talking but never finishes hits the time cap', async () => {
  problems = [];
  const { f } = forge({ timeoutMs: 300, stallMs: 10_000 });
  f.wish('ph1', { text: 'an endless conga line' });
  await run(f, 'chatty');
  assert.match(f.wishes[0].lastError, /took too long/);
});

test("a piece that fails its checks is the wish's bad luck, not a broken forge", async () => {
  problems = ['the screen stayed blank'];
  const { f, told } = forge();
  f.health.consecutive = 1;
  f.wish('ph1', { text: 'invisible ink party' });
  await run(f, 'ok');
  const w = f.wishes[0];
  assert.equal(w.status, 'failed');
  assert.equal(w.errorKind, 'wish');
  assert.match(w.error, /blank/);
  assert.equal(f.health.consecutive, 0, 'the builder ran fine, so the forge is healthy');
  assert.equal(f.health.paused, null);
  assert.equal(f.health.builds.at(-1).usd, 2.5, 'the build and its fix pass both count');
  assert.match(told.find(([, m]) => m.t === 'toast')[1].text, /different way/);
  assert.equal(f.publicView().done[0].errorKind, 'wish');
});

test('the budget stops new builds once 24 h of builds cost that much', async () => {
  problems = [];
  const { f } = forge({ budgetUsd: 2 });
  f.wish('ph1', { text: 'first wish of the night' });
  f.wish('ph2', { text: 'second wish of the night' });
  f.wish('ph1', { text: 'third wish of the night' });
  await run(f, 'ok');
  await run(f, 'ok');
  assert.equal(f.health.paused, null, '$1.25 of $2: still building');
  f.maybeBuild();
  assert.equal(f.health.paused?.by, 'budget', '$2.50 of $2: stop');
  assert.equal(f.wishes.filter(w => w.status === 'ready').length, 2);
  assert.equal(f.wishes.filter(w => w.status === 'open').length, 1);
  assert.equal(f.adminView().spent24h, 2.5);
  assert.match(f.publicView().pause.reason, /all it can for tonight/);
  assert.match(f.adminView().paused.reason, /\$2\.50 of \$2 /);
});

test('after an update, a test build runs before any wish; a failed one stops the forge', async () => {
  problems = [];
  const { f, dataDir } = forge({ canary: true });
  assert.ok(f.canaryWish, 'a fresh forge owes a test build');
  f.wish('ph1', { text: 'a wish that waits for the test' });
  assert.equal(f.publicView().checking, true);

  await run(f, 'crash');
  assert.equal(f.health.paused?.by, 'canary');
  assert.equal(f.wishes[0].status, 'open', "guests' wishes did not start");
  assert.equal(f.health.consecutive, 0, 'the test build does not count toward the breaker');

  process.env.FAKE_CLAUDE_MODE = 'ok';
  f.resume();
  await settle(f);
  assert.equal(f.canaryWish, null);
  assert.equal(f.health.canary.key, f.canaryKey);
  assert.equal(f.health.paused, null);
  assert.ok(!fs.existsSync(path.join(f.libraryDir, 'wish-canary')), 'the test piece never reaches the library');
  f.maybeBuild();
  await settle(f);
  assert.equal(f.wishes[0].status, 'ready');
  assert.equal(f.publicView().typicalMinutes, 1, 'test builds are left out of the typical time');
  f.close();

  // same code, same settings: no new test build
  const again = forge({ canary: true, dataDir });
  assert.equal(again.f.canaryWish, null);
});

test("Retry puts the wishes the forge gave up on back in line; the wish's own failures stay put", () => {
  problems = [];
  const { f } = forge();
  f.wish('ph1', { text: 'the forge broke on this one' });
  f.wish('ph2', { text: 'this one just did not work' });
  const [a, b] = f.wishes;
  Object.assign(a, { status: 'failed', errorKind: 'forge', attempts: 3, doneAt: Date.now() });
  Object.assign(b, { status: 'failed', errorKind: 'wish', doneAt: Date.now() });
  f.pause('breaker', 'testing');
  process.env.FAKE_CLAUDE_MODE = 'ok';
  f.builder = 'off-test';   // look at the queue without starting a build
  f.resume();
  assert.equal(a.status, 'open');
  assert.equal(a.attempts, 0);
  assert.equal(b.status, 'failed');
});

test('health survives a restart', async () => {
  problems = [];
  const { f, dataDir } = forge();
  f.wish('ph1', { text: 'remember me' });
  await run(f, 'crash');
  await run(f, 'crash');
  f.close();
  const { f: g } = forge({ dataDir });
  assert.equal(g.health.paused?.by, 'breaker');
  assert.equal(g.health.builds.length, 2);
  assert.equal(g.wishes[0].attempts, 2);
});
