// The tunnel guard (npm run party:secure) must not lock out a server that always
// sits behind a reverse proxy, like the public deploy (Caddy + Cloudflare).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createVibeServer } from '../server/server.js';
import { netOf } from '../server/access-guard.js';

const proxied = { 'x-forwarded-for': '203.0.113.9', 'cf-connecting-ip': '203.0.113.9' };

async function withServer(extra, fn) {
  const tmp = p => fs.mkdtempSync(path.join(os.tmpdir(), p));
  const server = createVibeServer({
    port: 0, piecesPort: 0, bind: '127.0.0.1', libraryDir: tmp('vn-lib-'), dataDir: tmp('vn-data-'),
    adminKey: 'k', statsFile: null, scanMs: 600_000, repoUrl: '', log: () => {}, ...extra,
  });
  const urls = await server.start();
  try { await fn(`http://127.0.0.1:${urls.port}`); } finally { await server.stop(); }
}

test('behind a proxy with no party code, the projector and settings still load', async () => {
  await withServer({}, async base => {
    assert.equal((await fetch(`${base}/host`, { headers: proxied })).status, 200);
    assert.equal((await fetch(`${base}/api/settings`, { headers: proxied })).status, 200);
  });
});

test('with a party code, the projector is refused through a tunnel but works locally', async () => {
  await withServer({ partyCode: 'secret' }, async base => {
    assert.equal((await fetch(`${base}/host`, { headers: proxied })).status, 403);
    assert.equal((await fetch(`${base}/host`)).status, 200);
  });
});

test('netOf: no party code means no tunnel guard', () => {
  const req = { headers: proxied, socket: { remoteAddress: '127.0.0.1' } };
  assert.equal(netOf(req).tunneled, false);
  assert.equal(netOf(req, { partyCode: 'x' }).tunneled, true);
});
