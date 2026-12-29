#!/usr/bin/env node
// vibenight server.
//
//   npm start                      serve ./library, rotate through everything
//   npm run dev -- <slug>          loop one piece; open the printed /dev URL
//     --show                       … with the podium and a highlight after each play that gave points
//   npm start -- --sync 15         party mode: keep a separate clone of the repo
//                                  and `git pull` it every 15 s, so merged pieces
//                                  show up on their own. Engine code never changes
//                                  under a running server; only library/ does.
//
// Environment: PORT, PIECES_PORT, PUBLIC_URL, PIECES_ORIGIN, ADMIN_KEY, UNLOCK_PASSWORD,
//              LIBRARY_DIR, DATA_DIR, SYNC_REPO, REPO_URL,
//              DEEPGRAM_API_KEY, SCRIBE_GITHUB_TOKEN (the /transcription page)
import path from 'node:path';
import fs from 'node:fs';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { createVibeServer } from './server.js';
import { bot } from '../ci/bots.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');

function parseArgs(argv) {
  const a = { only: null, sync: 0, dev: false, bots: 0 };
  for (let i = 0; i < argv.length; i++) {
    const x = argv[i];
    if (x === '--dev') a.dev = true;
    else if (x === '--bots') a.bots = Number(argv[++i] ?? 4) || 4;
    else if (x === '--no-hold') a.noHold = true;
    else if (x === '--show') a.show = true;
    else if (x === '--sync') a.sync = Number(argv[++i] ?? 15) || 15;
    else if (x === '--forge') a.forge = true;
    else if (!x.startsWith('-')) a.only = x;
    else throw new Error(`unknown option ${x}`);
  }
  return a;
}

const args = parseArgs(process.argv.slice(2));
// Keys like DEEPGRAM_API_KEY can live in a .env file at the repo root (gitignored), one KEY=value per line.
// Variables already set in the environment win over the file.
try { if (typeof process.loadEnvFile === 'function') process.loadEnvFile(path.join(ROOT, '.env')); } catch { /* no .env: fine */ }
const env = process.env;
const dataDir = path.resolve(env.DATA_DIR ?? path.join(ROOT, '.data'));
let libraryDir = path.resolve(env.LIBRARY_DIR ?? path.join(ROOT, 'library'));

if (args.sync) {
  const repoDir = path.join(dataDir, 'library-repo');
  const remote = env.SYNC_REPO ?? execFileSync('git', ['-C', ROOT, 'remote', 'get-url', 'origin'], { encoding: 'utf8' }).trim();
  if (!fs.existsSync(path.join(repoDir, '.git'))) {
    console.log(`sync: cloning ${remote} into ${repoDir}`);
    fs.mkdirSync(dataDir, { recursive: true });
    // partial clone: full history (for 'recently built' times) without old file contents
    execFileSync('git', ['clone', '--quiet', '--filter=blob:none', remote, repoDir], { stdio: 'inherit' });
  }
  libraryDir = path.join(repoDir, 'library');
  const pull = () => {
    try {
      execFileSync('git', ['-C', repoDir, 'pull', '--quiet', '--ff-only'], { stdio: 'pipe', timeout: 30_000 });
    } catch (e) {
      console.log('sync: git pull failed:', String(e.stderr ?? e.message).trim());
    }
  };
  pull();
  setInterval(pull, args.sync * 1000);
}

const server = createVibeServer({
  bind: env.BIND ?? '0.0.0.0',   // 127.0.0.1 behind a reverse proxy
  port: Number(env.PORT ?? 7070),
  piecesPort: Number(env.PIECES_PORT ?? 7071),
  publicUrl: env.PUBLIC_URL ?? null,
  partyCode: env.PARTY_CODE || null,   // phones must carry it (the projector's QR code does); see access-guard.js
  piecesOrigin: env.PIECES_ORIGIN ?? null,
  repoUrl: env.REPO_URL,   // GitHub repo for the edit-access and contribute links; default: this checkout's origin
  libraryDir,
  dataDir,
  // dev: loop one piece and hold its clock (→ on the projector or "Next now" restarts it)
  // --forge (or FORGE=1): guests' wishes are built into new pieces by a local builder (see forge.js)
  forge: args.forge || env.FORGE === '1' ? { author: env.FORGE_AUTHOR ?? forgeAuthor() } : null,
  // the scribe (/transcription): Deepgram for live transcription; a GitHub token
  // (this repo only) lets its agent open PRs. Both are taken out of process.env
  // below, so forge builders and pieces' tools never inherit them.
  scribe: { deepgramKey: env.DEEPGRAM_API_KEY || null, githubToken: env.SCRIBE_GITHUB_TOKEN || null },
  director: args.only ? { only: args.only, lobbySeconds: 10, hold: !args.noHold, ...(args.show ? { showWhileLooping: true, showEvery: 1, memoryChance: 1 } : {}) } : {},
});

function forgeAuthor() {
  try { return execFileSync('git', ['config', 'github.user'], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim() || 'vibenight-forge'; }
  catch { return 'vibenight-forge'; }
}

delete process.env.DEEPGRAM_API_KEY;
delete process.env.SCRIBE_GITHUB_TOKEN;

const urls = await server.start();
const pieces = server.director.librarySummary();
console.log(`
  vibenight is up — ${pieces.filter(p => p.valid).length} pieces in ${libraryDir}
  ${args.only ? `  looping only: ${args.only}${args.noHold ? '' : ' (clock held: it plays until it ends itself; → restarts)'}\n` : ''}
  Projector:  ${urls.host}
  Dev view:   ${urls.dev}            (projector + virtual phones side by side)
  Phones:     ${urls.phone}           (the QR code on the projector points here)
  Admin:      ${urls.admin}       (a phone with host controls)
  Transcribe: ${urls.transcription}   (host only: speak, and an agent opens PRs)
  Pieces:     ${urls.pieces}                  (open a piece standalone)
`);
for (const p of pieces.filter(p => !p.valid)) console.log(`  ⚠ ${p.slug}: ${p.errors.join('; ')}`);
if (args.bots) {
  const d = server.director;
  for (let i = 0; i < args.bots; i++) bot(urls.port, i, { getManifest: () => d.play?.manifest ?? null, padForCustom: true });
  console.log(`  🤖 ${args.bots} bot phones joined (mixed: wiggle, mash, hold, idle; pad-style input even for custom controllers)`);
}
console.log(`  pid ${process.pid}`);
if (args.only && !pieces.some(p => p.slug === args.only && p.valid)) {
  console.log(`  ⚠ no valid piece named "${args.only}" in ${libraryDir}`);
}

const shutdown = async () => { await server.stop(); process.exit(0); };
process.on('SIGINT', shutdown);
process.on('SIGTERM', shutdown);
