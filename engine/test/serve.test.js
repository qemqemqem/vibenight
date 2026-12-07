// The servers' defences against a hostile piece: nothing outside the library,
// no symlink escapes, no off-site redirects, no crash on odd folders, no
// service workers, and no regex that a hostile page can make crawl.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import http from 'node:http';
import { serveFile } from '../server/static.js';
import { withImportMap } from '../server/pieces.js';
import { createVibeServer } from '../server/server.js';
import { cssColor } from '../server/director.js';
import { parseManifest } from '../server/manifest.js';
import { scanLibrary } from '../server/library.js';

const outside = fs.mkdtempSync(path.join(os.tmpdir(), 'vn-outside-'));
fs.writeFileSync(path.join(outside, 'secret.txt'), 'SECRET');
fs.writeFileSync(path.join(outside, 'index.html'), 'SECRET');

// A library with the things CI refuses, as if they slipped through anyway.
const lib = fs.mkdtempSync(path.join(os.tmpdir(), 'vn-lib-'));
const put = (rel, text) => { fs.mkdirSync(path.dirname(path.join(lib, rel)), { recursive: true }); fs.writeFileSync(path.join(lib, rel), text); };
put('good/vibe.yaml', 'title: Good\nauthor: ada\ndescription: fine\n');
put('good/index.html', '<!doctype html><html><head><title>g</title></head><body></body></html>');
put('good/app.js', 'export const a = 1;');
put('good/sub/index.html/x.txt', 'a folder named like a page');
fs.mkdirSync(path.join(lib, 'good/link'));
fs.symlinkSync(path.join(outside, 'index.html'), path.join(lib, 'good/link/index.html'));
fs.symlinkSync(path.join(outside, 'secret.txt'), path.join(lib, 'good/secret.txt'));
fs.symlinkSync(outside, path.join(lib, 'good/out'));
put('bad/index.html', 'x');
fs.symlinkSync(path.join(outside, 'secret.txt'), path.join(lib, 'bad/vibe.yaml'));

let server, urls;
before(async () => {
  server = createVibeServer({
    port: 0, piecesPort: 0, bind: '127.0.0.1', libraryDir: lib, dataDir: fs.mkdtempSync(path.join(os.tmpdir(), 'vn-data-')),
    adminKey: 'k', statsFile: null, scanMs: 600_000, repoUrl: '', log: () => {},
  });
  urls = await server.start();
});
after(() => server.stop());

// A raw request, so the path goes out exactly as written (fetch would normalise it).
function get(port, target, headers = {}) {
  return new Promise((resolve, reject) => {
    const req = http.request({ host: '127.0.0.1', port, path: target, headers }, res => {
      let body = '';
      res.on('data', d => { body += d; });
      res.on('end', () => resolve({ status: res.statusCode, headers: res.headers, body }));
    });
    req.on('error', reject);
    req.end();
  });
}
const piece = (target, headers) => get(urls.piecesPort, target, headers);

test('pieces are served, with the import map', async () => {
  const r = await piece('/library/good/');
  assert.equal(r.status, 200);
  assert.match(r.body, /<script type="importmap">/);
  assert.equal((await piece('/library/good/app.js')).status, 200);
});

test('nothing outside the library: .., encoded .., encoded slashes, NUL', async () => {
  for (const t of [
    '/library/../package.json', '/library/%2e%2e/package.json', '/library/good/%2e%2e/%2e%2e/package.json',
    '/library/..%2fpackage.json', '/library/good/..%2f..%2fpackage.json', '/library/good/%2e%2e%2f%2e%2e%2fpackage.json',
    '/library/%252e%252e/package.json', '/library/good/app.js%00.html', '/sdk/..%2f..%2fpackage.json', '/vendor/%2e%2e/server/server.js',
  ]) {
    const r = await piece(t);
    assert.equal(r.status, 404, t);
    assert.doesNotMatch(r.body, /"name": "vibenight"|createVibeServer/, t);
  }
});

test('symlinks out of the library are never followed', async () => {
  for (const t of ['/library/good/secret.txt', '/library/good/link/', '/library/good/out/secret.txt', '/library/good/out/', '/library/good/link/index.html']) {
    const r = await piece(t);
    assert.equal(r.status, 404, t);
    assert.doesNotMatch(r.body, /SECRET/, t);
  }
});

test('a folder named index.html is a 404, not a crash', async () => {
  assert.equal((await piece('/library/good/sub/')).status, 404);
  assert.equal((await piece('/library/good/')).status, 200, 'still up');
});

test('the slash redirect stays on this site', async () => {
  const plain = await piece('/library/good?x=1');
  assert.equal(plain.status, 301);
  assert.equal(plain.headers.location, './good/?x=1');
  const sneaky = await piece('//evil.example/library/good');
  assert.equal(sneaky.status, 301);
  assert.equal(new URL(sneaky.headers.location, `http://127.0.0.1:${urls.piecesPort}//evil.example/library/good`).host, `127.0.0.1:${urls.piecesPort}`);
});

test('service worker scripts are refused; ordinary scripts are not', async () => {
  const sw = await piece('/library/good/app.js', { 'Service-Worker': 'script' });
  assert.equal(sw.status, 403);
  const ok = await piece('/library/good/app.js');
  assert.equal(ok.status, 200);
  assert.match(ok.headers['permissions-policy'], /publickey-credentials-get=\(\)/);
});

test('the library scan refuses a symlinked or huge vibe.yaml', () => {
  const bad = scanLibrary(lib).find(p => p.slug === 'bad');
  assert.ok(bad.errors.some(e => e.includes('plain file')));
  assert.equal(bad.manifest, null);
  assert.match(parseManifest(`title: x\nnotes: "${'y'.repeat(70_000)}"\n`).errors[0], /over 64 KB/);
});

test('a YAML alias bomb is refused quickly', () => {
  let yaml = 'a: &a [x, x, x, x, x, x, x, x, x]\n';
  for (let i = 0; i < 12; i++) yaml += `b${i}: &b${i} [${Array(9).fill(i ? `*b${i - 1}` : '*a').join(', ')}]\n`;
  const t = Date.now();
  const r = parseManifest(yaml + 'title: *b11\n');
  assert.ok(Date.now() - t < 500);
  assert.match(r.errors[0], /not valid YAML/);
});

test('import maps go in in linear time, even on a hostile page', () => {
  for (const html of ['<head'.repeat(400_000), '<html'.repeat(400_000), '<script type="importmap">'.repeat(80_000)]) {
    const t = Date.now();
    withImportMap(html);
    assert.ok(Date.now() - t < 500, `${html.slice(0, 20)}… took ${Date.now() - t} ms`);
  }
});

test('score colours are plain colours only', () => {
  for (const ok of ['#f55', '#ff5d5dcc', 'red', 'rgb(1, 2, 3)', 'hsla(200, 50%, 50%, 0.5)']) assert.equal(cssColor(ok), ok);
  for (const bad of ['red;background:url(//x.example)', 'url(x)', 'expression(alert(1))', 'red"><b>', 42, '']) assert.equal(cssColor(bad), undefined, String(bad));
});

test('serveFile on its own: dotfiles and the root stay put', () => {
  const res = { writeHead() {}, end() {} };
  assert.equal(serveFile({ url: '/.git/config', method: 'GET' }, res, lib, '.git/config'), false);
  assert.equal(serveFile({ url: '/good/.env', method: 'GET' }, res, lib, 'good/.env'), false);
});
