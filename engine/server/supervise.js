#!/usr/bin/env node
// npm run party: run the latest main, always.
//
// Keeps a live clone of the repo in DATA_DIR/live, pulls origin/main every N
// seconds, and runs the server from that clone:
//   - library changes: the server picks them up on its own (it rescans);
//   - projector / phone page / SDK changes: the server tells every browser to reload;
//   - server code or dependency changes: the server restarts (npm ci first if
//     package-lock.json changed); browsers reconnect and reload.
// Your working checkout is never touched, so you can keep developing in it.
//
//   node engine/server/supervise.js [--pull 15] [server args…]
// Environment: DATA_DIR, SYNC_REPO (defaults to this checkout's origin), plus
// anything the server takes (PORT, PIECES_PORT, PUBLIC_URL, PIECES_ORIGIN, BIND, ADMIN_KEY).
import fs from 'node:fs';
import path from 'node:path';
import { spawn, execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const args = process.argv.slice(2);
let pullSeconds = 15;
const passthrough = [];
for (let i = 0; i < args.length; i++) {
  if (args[i] === '--pull') pullSeconds = Number(args[++i] ?? 15) || 15;
  else passthrough.push(args[i]);
}
const DATA_DIR = path.resolve(process.env.DATA_DIR ?? path.join(ROOT, '.data'));
const LIVE = path.join(DATA_DIR, 'live');
const REPO = process.env.SYNC_REPO ?? git(ROOT, 'remote', 'get-url', 'origin');
const log = (...a) => console.log(`[party ${new Date().toTimeString().slice(0, 8)}]`, ...a);

function git(dir, ...a) {
  return execFileSync('git', ['-C', dir, ...a], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'], timeout: 60_000 }).trim();
}
function npmCi() {
  log('installing dependencies (npm ci)…');
  execFileSync('npm', ['ci', '--omit=dev', '--no-audit', '--no-fund'], { cwd: LIVE, stdio: 'inherit', timeout: 300_000 });
}

// ---- the live clone ----------------------------------------------------------
fs.mkdirSync(DATA_DIR, { recursive: true });
if (!fs.existsSync(path.join(LIVE, '.git'))) {
  log(`cloning ${REPO} into ${LIVE}`);
  execFileSync('git', ['clone', '--quiet', REPO, LIVE], { stdio: 'inherit' });
  npmCi();
} else {
  pull({ initial: true });
  if (!fs.existsSync(path.join(LIVE, 'node_modules'))) npmCi();
}

// ---- the server --------------------------------------------------------------
let child = null;
let stopping = false;
let restarting = false;
function start() {
  child = spawn(process.execPath, [path.join(LIVE, 'engine/server/index.js'), ...passthrough], {
    cwd: LIVE,
    stdio: 'inherit',
    env: { ...process.env, DATA_DIR, LIBRARY_DIR: path.join(LIVE, 'library') },
  });
  child.on('exit', code => {
    child = null;
    if (stopping || restarting) return;
    log(`server exited (${code}); restarting in 2 s`);
    setTimeout(start, 2000);
  });
}
function restart() {
  if (!child) return start();
  restarting = true;
  child.once('exit', () => { restarting = false; start(); });
  child.kill('SIGTERM');
}

// ---- pulling main --------------------------------------------------------------
const SERVER_CODE = /^(engine\/server\/|package\.json$|package-lock\.json$)/;
function pull({ initial = false } = {}) {
  try {
    git(LIVE, 'fetch', '--quiet', 'origin', 'main');
    const head = git(LIVE, 'rev-parse', 'HEAD');
    const next = git(LIVE, 'rev-parse', 'origin/main');
    if (head === next) return;
    const changed = git(LIVE, 'diff', '--name-only', head, next).split('\n').filter(Boolean);
    git(LIVE, 'reset', '--hard', '--quiet', next);   // the live clone is ours alone
    if (initial) { log(`updated to ${next.slice(0, 7)}`); return; }
    const server = changed.filter(f => SERVER_CODE.test(f));
    log(`updated to ${next.slice(0, 7)} (${changed.length} files${server.length ? ', server code changed' : ''})`);
    if (changed.includes('package-lock.json')) npmCi();
    if (server.length) restart();
    // web, SDK and library changes need no restart: the server notices them itself
  } catch (e) {
    log('pull failed:', String(e.stderr ?? e.message).trim().split('\n')[0]);
  }
}

start();
setInterval(pull, pullSeconds * 1000);
log(`running main from ${LIVE}; pulling every ${pullSeconds} s`);

const shutdown = () => {
  stopping = true;
  if (child) child.kill('SIGTERM');
  setTimeout(() => process.exit(0), 1500);
};
process.on('SIGINT', shutdown);
process.on('SIGTERM', shutdown);
