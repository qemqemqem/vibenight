import test from 'node:test';
import assert from 'node:assert/strict';
import os from 'node:os';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { accessRequestUrl, accessListUrl, accessCountUrl } from '../web/access.js';
import { repoUrlOf } from '../server/server.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const REPO = 'https://github.com/qemqemqem/vibenight';

test('the phone link opens the issue form, prefilled from the profile', () => {
  const u = new URL(accessRequestUrl(REPO, { name: 'Ada Lovelace', github: 'ada' }));
  assert.equal(u.origin + u.pathname, `${REPO}/issues/new`);
  assert.equal(u.searchParams.get('template'), 'access-request.yml');
  assert.equal(u.searchParams.get('title'), 'Edit access: ada');
  assert.equal(u.searchParams.get('github'), 'ada');
  assert.equal(u.searchParams.get('name'), 'Ada Lovelace');
  assert.doesNotMatch(u.search, /\+/, 'spaces are %20, never +');
});

test('the phone link leaves out what the profile lacks', () => {
  const nameOnly = new URL(accessRequestUrl(REPO, { name: 'Sam & Co', github: '' }));
  assert.equal(nameOnly.searchParams.get('title'), 'Edit access: Sam & Co');
  assert.equal(nameOnly.searchParams.get('name'), 'Sam & Co');
  assert.equal(nameOnly.searchParams.has('github'), false);
  const nobody = new URL(accessRequestUrl(REPO, {}));
  assert.deepEqual([...nobody.searchParams.keys()], ['template'], 'the form keeps its own default title');
});

test('the projector opens the open access requests; the badge counts them', () => {
  assert.equal(accessListUrl(REPO), `${REPO}/issues?q=is%3Aissue+is%3Aopen+label%3Aaccess-request`);
  const c = new URL(accessCountUrl(REPO));
  assert.equal(c.origin + c.pathname, 'https://api.github.com/search/issues');
  assert.equal(c.searchParams.get('q'), 'repo:qemqemqem/vibenight is:issue is:open label:access-request');
});

test('repoUrlOf: REPO_URL wins, in either git form; empty turns the links off', () => {
  assert.equal(repoUrlOf('git@github.com:someone/party.git', ROOT), 'https://github.com/someone/party');
  assert.equal(repoUrlOf('https://github.com/someone/party/', ROOT), 'https://github.com/someone/party');
  assert.equal(repoUrlOf('', ROOT), null);
  assert.equal(repoUrlOf('https://example.com/a/b', ROOT), null, 'only GitHub repos have issue forms');
});

test('repoUrlOf: otherwise the checkout\'s origin, or null when there is none', t => {
  const derived = repoUrlOf(undefined, ROOT);
  if (derived === null) return t.skip('this checkout has no GitHub origin');
  assert.match(derived, /^https:\/\/github\.com\/[\w.-]+\/[\w.-]+$/);
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'vn-norepo-'));
  try { assert.equal(repoUrlOf(undefined, dir), null); }
  finally { fs.rmSync(dir, { recursive: true, force: true }); }
});
