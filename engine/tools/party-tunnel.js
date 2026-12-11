#!/usr/bin/env node
// npm run party:secure [-- --test] [-- --no-forge]
//
// Runs the party with https for every phone (needed for motion sensors, camera,
// mic), through two Cloudflare quick tunnels: one for the phone page, one for the
// pieces. No Cloudflare account needed; the links are random and exist only while
// this runs. Guards (see engine/server/access-guard.js):
//   - a fresh party code each run, carried by the projector's QR code: a phone
//     without it is turned away, so finding the link isn't enough to join;
//   - the projector, dev view, admin key and settings only work on this laptop
//     (and the admin phone on the local wifi), never through the tunnel.
// Ctrl+C closes the tunnels and the server together.
//
//   --test      use the private test copy (.data/test) instead of the party's data
//   --no-forge  don't build wishes
import { spawn } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const args = process.argv.slice(2);
const test = args.includes('--test');
const forge = !args.includes('--no-forge');
const PORT = Number(process.env.PORT ?? 7070), PIECES_PORT = Number(process.env.PIECES_PORT ?? 7071);
const CLOUDFLARED = process.env.CLOUDFLARED ?? 'cloudflared';
const children = [];

function tunnel(port) {
  return new Promise((resolve, reject) => {
    const cf = spawn(CLOUDFLARED, ['tunnel', '--no-autoupdate', '--url', `http://localhost:${port}`], { stdio: ['ignore', 'pipe', 'pipe'], windowsHide: true });
    children.push(cf);
    let out = '';
    const onData = d => {
      out += d;
      const m = out.match(/https:\/\/[a-z0-9-]+\.trycloudflare\.com/);
      if (m) resolve(m[0]);
    };
    cf.stdout.on('data', onData);
    cf.stderr.on('data', onData);
    cf.on('error', e => reject(new Error(`couldn't start cloudflared (${e.message}). Install it: winget install Cloudflare.cloudflared`)));
    cf.on('exit', code => reject(new Error(`cloudflared stopped (${code}): ${out.trim().split('\n').at(-1)}`)));
    setTimeout(() => reject(new Error('no tunnel link after 40 s: is the internet up?')), 40_000);
  });
}

function stopAll() {
  for (const c of children) { try { c.kill(); } catch { /* gone */ } }
}
process.on('SIGINT', () => { console.log('\nClosing the tunnels and the server…'); stopAll(); process.exit(0); });
process.on('exit', stopAll);

console.log('Opening two https tunnels (phones, pieces)…');
let main, pieces;
try {
  [main, pieces] = await Promise.all([tunnel(PORT), tunnel(PIECES_PORT)]);
} catch (e) {
  console.error(`✖ ${e.message}`);
  stopAll();
  process.exit(1);
}
const code = crypto.randomBytes(9).toString('base64url');   // 12 characters, fresh each run
const dataDir = test ? path.join(ROOT, '.data', 'test') : path.join(ROOT, '.data');
const env = {
  ...process.env,
  PUBLIC_URL: `${main}/`,
  PIECES_ORIGIN: pieces,
  PARTY_CODE: code,
  DATA_DIR: dataDir,
  ...(test ? { LIBRARY_DIR: path.join(dataDir, 'library') } : {}),
  ...(forge ? { FORGE: '1' } : {}),
};
const server = spawn(process.execPath, [path.join(ROOT, 'engine', 'server', 'index.js')], { cwd: ROOT, env, stdio: ['ignore', 'pipe', 'inherit'] });
children.push(server);
const key = fs.existsSync(path.join(dataDir, 'admin-key')) ? fs.readFileSync(path.join(dataDir, 'admin-key'), 'utf8').trim() : '(see .data/admin-key)';
const lan = Object.values(os.networkInterfaces()).flat().find(i => i && i.family === 'IPv4' && !i.internal)?.address ?? 'localhost';
let printed = false;
server.stdout.on('data', d => {
  const text = String(d);
  if (!printed && text.includes('vibenight is up')) {
    printed = true;
    console.log(`
  🔥 vibe hearth is up over https${test ? ' (TEST copy)' : ''}

  Projector (this laptop only):  http://localhost:${PORT}/host?key=${key}
                                 press Q for the join QR code (it carries the party code)
  Phones join by scanning the QR code. The link alone won't let anyone in.
  Admin phone (local wifi only): http://${lan}:${PORT}/?c=${code}&key=${key}

  Ctrl+C closes the tunnels and the server.
`);
  }
  // the server's own link list shows the tunnel admin link, which the guards refuse: leave it out
  process.stdout.write(text.replace(/^.*Admin:.*\r?\n/m, ''));
});
server.on('exit', c => { console.log(`server stopped (${c})`); stopAll(); process.exit(c ?? 0); });
