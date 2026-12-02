import test from 'node:test';
import assert from 'node:assert/strict';
import os from 'node:os';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createPieceLog, githubUrl, prNumbers } from '../server/piecelog.js';

const LIB = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../library');

test('githubUrl reads ssh and https remotes', () => {
  assert.equal(githubUrl('git@github.com:qemqemqem/vibenight.git\n'), 'https://github.com/qemqemqem/vibenight');
  assert.equal(githubUrl('https://github.com/a/b'), 'https://github.com/a/b');
  assert.equal(githubUrl('https://example.com/a/b.git'), null);
});

test('prNumbers finds #123 references in a commit subject', () => {
  assert.deepEqual(prNumbers('Add flock (#12) and fix #7'), [12, 7]);
  assert.deepEqual(prNumbers('no refs'), []);
});

test('pieceLog refuses odd slugs without running git', async () => {
  const log = createPieceLog(LIB);
  for (const bad of ['../engine', '-n1', 'a b', '', '$(id)']) assert.equal((await log(bad)).error, 'bad slug');
});

test('pieceLog lists recent commits touching a piece in this checkout', async t => {
  const slug = fs.readdirSync(LIB).find(d => fs.existsSync(path.join(LIB, d, 'vibe.yaml')));
  const r = await createPieceLog(LIB)(slug);
  if (r.error) return t.skip(r.error);   // e.g. a tarball without .git
  assert.ok(r.commits.length >= 1 && r.commits.length <= 8);
  assert.match(r.commits[0].date, /^\d{4}-\d\d-\d\d$/);
  assert.ok(r.commits[0].subject);
});

test('pieceLog says so when there is no git history', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'vn-nogit-'));
  const r = await createPieceLog(dir)('some-piece');
  assert.ok(r.error);
  fs.rmSync(dir, { recursive: true, force: true });
});
