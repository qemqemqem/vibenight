import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { withImportMap, resolvePieceFile, compile, needsCompile, IMPORT_MAP } from '../server/pieces.js';

test('import map goes into the head of a piece page', () => {
  const out = withImportMap('<!doctype html><html><head><title>x</title></head><body></body></html>');
  const at = out.indexOf('<script type="importmap">');
  assert.ok(at > out.indexOf('<head>') && at < out.indexOf('<title>'), 'right after <head>');
  assert.ok(out.includes('"three":"/vendor/three.module.min.js"'));
});

test('a piece\'s own import map is merged, and its entries win', () => {
  const html = '<head><script type="importmap">{"imports":{"three":"/mine.js","x":"/x.js"}}</script></head>';
  const out = withImportMap(html);
  const map = JSON.parse(/<script type="importmap">([\s\S]*?)<\/script>/.exec(out)[1]);
  assert.equal(map.imports.three, '/mine.js');
  assert.equal(map.imports.x, '/x.js');
  assert.equal(map.imports.phaser, IMPORT_MAP.imports.phaser);
  assert.equal((out.match(/importmap/g) ?? []).length, 1, 'still one import map');
});

test('extensionless imports resolve to .ts and nothing escapes the library', () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'vn-pieces-'));
  fs.mkdirSync(path.join(root, 'p'));
  fs.writeFileSync(path.join(root, 'p', 'util.ts'), 'export const a: number = 1;');
  assert.equal(path.basename(resolvePieceFile(root, 'p/util')), 'util.ts');
  assert.equal(resolvePieceFile(root, '../etc/passwd'), null);
  assert.equal(resolvePieceFile(root, 'p/missing'), null);
  assert.ok(needsCompile('x.tsx') && !needsCompile('x.js'));
});

test('TypeScript compiles; a syntax error becomes a module that throws a readable error', async () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'vn-pieces-'));
  const good = path.join(root, 'good.tsx'), bad = path.join(root, 'bad.ts');
  fs.writeFileSync(good, 'const n: number = 2; export const el = <b>{n}</b>;');
  fs.writeFileSync(bad, 'const = ;');
  const ok = await compile(good);
  assert.ok(ok.includes('react/jsx-runtime') && !ok.includes(': number'));
  const err = await compile(bad);
  assert.match(err, /^throw new Error\(.*TypeScript\/JSX error/);
});
