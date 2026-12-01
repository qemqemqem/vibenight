import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { REACTIONS } from '../server/hub.js';

test('the phone offers exactly the reactions the hub accepts', () => {
  const html = fs.readFileSync(new URL('../web/index.html', import.meta.url), 'utf8');
  const buttons = [...html.matchAll(/data-react="([^"]+)"/g)].map(m => m[1]);
  assert.deepEqual([...buttons].sort(), [...REACTIONS].sort());
});
