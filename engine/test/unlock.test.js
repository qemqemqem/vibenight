// A watch-only projector can unlock the host controls with the 🔓 password.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import WebSocket from 'ws';
import { createVibeServer, loadUnlockPassword } from '../server/server.js';

async function withServer(extra, fn) {
  const tmp = p => fs.mkdtempSync(path.join(os.tmpdir(), p));
  const server = createVibeServer({
    port: 0, piecesPort: 0, bind: '127.0.0.1', libraryDir: tmp('vn-lib-'), dataDir: tmp('vn-data-'),
    adminKey: 'the-key', statsFile: null, scanMs: 600_000, repoUrl: '', log: () => {}, ...extra,
  });
  const urls = await server.start();
  try { await fn(urls.port); } finally { await server.stop(); }
}

// a projector connection: send() and next(type) for the next message of that type
async function host(port, key = '') {
  const ws = new WebSocket(`ws://127.0.0.1:${port}/ws`);
  const queue = [];
  const waiting = [];
  ws.on('message', d => {
    const m = JSON.parse(d);
    const i = waiting.findIndex(w => w.t === m.t);
    if (i >= 0) waiting.splice(i, 1)[0].resolve(m); else queue.push(m);
  });
  await new Promise(r => ws.on('open', r));
  const conn = {
    send: m => ws.send(JSON.stringify(m)),
    next: t => {
      const i = queue.findIndex(m => m.t === t);
      if (i >= 0) return Promise.resolve(queue.splice(i, 1)[0]);
      return new Promise(resolve => waiting.push({ t, resolve }));
    },
    close: () => ws.close(),
  };
  conn.send({ t: 'hello', role: 'host', key });
  return conn;
}

test('with a password set, a watch-only projector is offered 🔓 and the right password gives the key', async () => {
  await withServer({ unlockPassword: 'open-sesame' }, async port => {
    const h = await host(port);
    const w = await h.next('welcome');
    assert.equal(w.admin, false);
    assert.equal(w.canUnlock, true);

    h.send({ t: 'unlock', password: 'nope' });
    assert.match((await h.next('toast')).text, /Wrong password/);

    h.send({ t: 'unlock', password: 'open-sesame' });
    assert.equal((await h.next('unlocked')).key, 'the-key');
    h.close();

    // the page then says hello again with that key, and gets the host controls
    const again = await host(port, 'the-key');
    const w2 = await again.next('welcome');
    assert.equal(w2.admin, true);
    assert.equal(w2.canUnlock, undefined);
    again.close();
  });
});

test('without a password there is no 🔓, and unlock never gives the key', async () => {
  await withServer({ unlockPassword: null }, async port => {
    const h = await host(port);
    assert.equal((await h.next('welcome')).canUnlock, undefined);
    h.send({ t: 'unlock', password: '' });
    assert.match((await h.next('toast')).text, /Wrong password/);
    h.close();
  });
});

test('loadUnlockPassword: the .data file, trimmed; nothing when it is missing', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'vn-data-'));
  const saved = process.env.UNLOCK_PASSWORD;
  delete process.env.UNLOCK_PASSWORD;
  try {
    assert.equal(loadUnlockPassword(dir), null);
    fs.writeFileSync(path.join(dir, 'unlock-password'), 'open-sesame\n');
    assert.equal(loadUnlockPassword(dir), 'open-sesame');
  } finally {
    if (saved !== undefined) process.env.UNLOCK_PASSWORD = saved;
  }
});
