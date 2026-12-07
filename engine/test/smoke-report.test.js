import { test } from 'node:test';
import assert from 'node:assert/strict';
import { report } from '../ci/smoke.js';

test('a passing smoke report has no fix list', () => {
  const md = report([{ slug: 'ants', ok: true, problems: [], warnings: [] }]);
  assert.match(md, /✅ Smoke test: OK/);
  assert.doesNotMatch(md, /How to fix/);
});

test('a failing smoke report says how to fix each kind of failure', () => {
  const md = report([{ slug: 'ants', ok: false, problems: ['never called vn.ready()', 'the screen looks blank (pixel spread 0.40)'], warnings: [] }]);
  assert.match(md, /❌ Smoke test: failed/);
  assert.match(md, /How to fix it/);
  assert.match(md, /Call `vn\.ready\(\)`/);
  assert.match(md, /one flat colour/);
  assert.match(md, /`npm run check -- ants`/);
  assert.doesNotMatch(md, /threw an error/);
});
