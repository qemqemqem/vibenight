// Wires the director, hub and two HTTP servers together.
//
//   main origin   (PORT, default 7070)        phone page, /host, /dev, /ws, /api, /qr.svg
//   pieces origin (PIECES_PORT, default 7071) /library/<slug>/…, /sdk/…, /vendor/…
//
// Pieces live on their own origin so a piece can't touch the engine's page,
// storage or socket, while still getting a normal origin (localStorage works).
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import crypto from 'node:crypto';
import fs from 'node:fs';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import QRCode from 'qrcode';
import { Director } from './director.js';
import { Hub } from './hub.js';
import { Forge } from './forge.js';
import { Keeper } from './forge-keeper.js';
import { Muse } from './muse.js';
import { Scribe } from './scribe.js';
import { ScribeAgent } from './scribe-agent.js';
import { sameCode } from './access-guard.js';
import { lineageGraph, readLineage } from './lineage.js';
import { netOf } from './access-guard.js';
import { Stats } from './stats.js';
import { Scoreboard } from './scoreboard.js';
import { scanLibrary } from './library.js';
import { scanParties } from './parties.js';
import { serveFile, streamFile } from './static.js';
import { validateSettings, SETTINGS } from './settings.js';
import { createPieceLog, githubUrl } from './piecelog.js';
import { resolvePieceFile, needsCompile, compile, withImportMap } from './pieces.js';

const ENGINE = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

export function lanAddress() {
  const skip = /^(lo|docker|br-|virbr|veth|tun|tap|wg|zt|tailscale)/;
  for (const [name, addrs] of Object.entries(os.networkInterfaces())) {
    if (skip.test(name)) continue;
    for (const a of addrs ?? []) if (a.family === 'IPv4' && !a.internal) return a.address;
  }
  return 'localhost';
}

export function loadAdminKey(dataDir) {
  if (process.env.ADMIN_KEY) return process.env.ADMIN_KEY;
  const f = path.join(dataDir, 'admin-key');
  if (fs.existsSync(f)) return fs.readFileSync(f, 'utf8').trim();
  const key = crypto.randomBytes(6).toString('hex');
  fs.mkdirSync(dataDir, { recursive: true });
  fs.writeFileSync(f, key + '\n');
  return key;
}

// The projector's 🔓 password: a screen opened without the admin key can unlock the
// host controls with it. UNLOCK_PASSWORD, else .data/unlock-password; none: no 🔓 button.
// It lives on the server, not in git, because the repo is public.
export function loadUnlockPassword(dataDir) {
  if (process.env.UNLOCK_PASSWORD) return process.env.UNLOCK_PASSWORD;
  const f = path.join(dataDir, 'unlock-password');
  return fs.existsSync(f) ? fs.readFileSync(f, 'utf8').trim() || null : null;
}

// The GitHub repo behind this server, for the phone's "ask for edit access" link and
// the projector's 🔑 and "Contribute on GitHub!". `configured` is REPO_URL: it wins,
// and empty turns them off. Otherwise it's the checkout's origin (ssh or https form).
// null (not on GitHub) hides them.
export function repoUrlOf(configured, dir) {
  if (configured != null) return githubUrl(configured);
  try {
    return githubUrl(execFileSync('git', ['-C', dir, 'remote', 'get-url', 'origin'],
      { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'], timeout: 5000 }));
  } catch { return null; }   // not a git checkout, or no origin
}

export function createVibeServer(opts = {}) {
  const config = {
    port: 7070,
    piecesPort: 7071,
    bind: '0.0.0.0',
    libraryDir: path.resolve(ENGINE, '..', 'library'),
    dataDir: path.resolve(ENGINE, '..', '.data'),
    adminKey: null,
    unlockPassword: undefined,   // undefined: UNLOCK_PASSWORD or .data/unlock-password; null: no 🔓
    publicUrl: null,
    piecesOrigin: null,
    repoUrl: undefined,   // REPO_URL; undefined: this checkout's origin
    scanMs: 2000,
    director: {},
    log: console.log,
    ...opts,
  };
  config.adminKey ??= loadAdminKey(config.dataDir);
  if (config.unlockPassword === undefined) config.unlockPassword = loadUnlockPassword(config.dataDir);
  const repoUrl = repoUrlOf(config.repoUrl, path.join(ENGINE, '..'));
  if (config.repoUrl && !repoUrl) config.log(`REPO_URL isn't a GitHub repo (${config.repoUrl}): no edit-access or "Contribute on GitHub!" link, no 🔑 button`);

  const stats = new Stats(config.statsFile === null ? null : path.join(config.dataDir, 'stats.json'));
  // Saved live settings, then command-line/dev overrides on top.
  const settingsFile = config.statsFile === null ? null : path.join(config.dataDir, 'settings.json');
  const saved = settingsFile && fs.existsSync(settingsFile) ? JSON.parse(fs.readFileSync(settingsFile, 'utf8')) : {};
  const board = new Scoreboard(config.dataDir);
  const director = new Director({ stats, board, config: { ...validateSettings(saved).clean, ...config.director } });
  // each piece's place in the family tree (library/<slug>/lineage.json), shown in the library
  director.lineageOf = slug => readLineage(config.libraryDir, slug);
  let saveTimer = null;
  director.on(ev => {
    if (ev.type !== 'settings' || !settingsFile) return;
    clearTimeout(saveTimer);
    saveTimer = setTimeout(() => {
      fs.mkdirSync(config.dataDir, { recursive: true });
      fs.writeFileSync(settingsFile, JSON.stringify(director.settings(), null, 2) + '\n');
    }, 500);
  });

  const publicInfo = () => ({
    joinUrl: (config.publicUrl ?? `http://${lanAddress()}:${mainServer.address()?.port ?? config.port}/`) + (config.partyCode ? `?c=${encodeURIComponent(config.partyCode)}` : ''),
    piecesOrigin: config.piecesOrigin,
    piecesPort: piecesServer.address()?.port ?? config.piecesPort,
    repoUrl,
  });
  // Browser code (projector, phone page, SDK, vendored libs): when it changes on
  // disk, every connected browser is told to reload.
  const webRoots = ['web', 'sdk', 'vendor'].map(d => path.join(ENGINE, d));
  const buildOf = () => {
    const h = crypto.createHash('sha1');
    const walk = d => {
      for (const ent of fs.readdirSync(d, { withFileTypes: true }).sort((a, b) => a.name.localeCompare(b.name))) {
        const p = path.join(d, ent.name);
        if (ent.isDirectory()) walk(p);
        else { const st = fs.statSync(p); h.update(`${p}:${st.size}:${st.mtimeMs}\n`); }
      }
    };
    for (const r of webRoots) if (fs.existsSync(r)) walk(r);
    return h.digest('hex').slice(0, 10);
  };
  let build = buildOf();
  const publicBuild = () => build;
  // The commit this server runs (in party mode, the live clone of main), shown at
  // the top of ⚙️ Settings so the host can see at a glance how fresh it is.
  // Library and browser changes don't restart the server, so it's re-read every 10 s.
  const commitOf = () => {
    try {
      const out = execFileSync('git', ['-C', path.join(ENGINE, '..'), 'log', '-1', '--format=%h%n%ct%n%s'],
        { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'], timeout: 5000 });
      const [hash, ct, ...subject] = out.trim().split('\n');
      return { hash, at: Number(ct) * 1000, subject: subject.join(' ') };
    } catch { return null; }   // not a git checkout: Settings leaves the line out
  };
  let commit = commitOf();
  // The wish forge (opt-in: config.forge): guests wish, the room votes, a local builder makes the piece.
  // With the scribe's GitHub token, its keeper turns every forged piece into a PR (FORGE_KEEP=0: don't).
  const keeper = config.forge && config.dataDir && config.scribe?.githubToken && process.env.FORGE_KEEP !== '0'
    ? new Keeper({ dataDir: config.dataDir, token: config.scribe.githubToken, liveDir: path.join(ENGINE, '..'), libraryDir: config.libraryDir, author: config.forge.author, log: config.log })
    : null;
  const forge = config.forge ? new Forge({ director, root: path.join(ENGINE, '..'), libraryDir: config.libraryDir, dataDir: config.dataDir, keeper, ...config.forge }) : null;
  // the muse (on with the forge, or config.muse): pieces ask Claude to write and rewrite songs
  const muse = config.forge || config.muse ? new Muse({ ...(config.muse ?? {}) }) : null;
  // the scribe (/transcription, host only): live voice transcription; each finished
  // transcript goes to an agent that opens PRs (needs config.scribe.githubToken)
  const scribeAgent = config.scribe?.githubToken ? new ScribeAgent({ dataDir: config.dataDir, token: config.scribe.githubToken, log: config.log, ...(config.scribe.agent ?? {}) }) : null;
  const scribe = new Scribe({ adminKey: config.adminKey, deepgramKey: config.scribe?.deepgramKey ?? null, dataDir: config.dataDir, agent: scribeAgent, log: config.log, ...(config.scribe?.connect ? { connect: config.scribe.connect } : {}) });
  const hub = new Hub({ director, forge, muse, config, publicInfo: () => ({ ...publicInfo(), build: publicBuild(), commit }) });
  const watchers = [];
  let reloadTimer = null;
  for (const r of webRoots) {
    if (!fs.existsSync(r)) continue;
    try {
      watchers.push(fs.watch(r, { recursive: true }, () => {
        clearTimeout(reloadTimer);
        reloadTimer = setTimeout(() => {
          const next = buildOf();
          if (next === build) return;
          build = next;
          config.log(`browser code changed (${build}): telling browsers to reload`);
          hub.broadcast({ t: 'reload', build });
        }, 800);
      }));
    } catch { /* no recursive watch here: browsers still reload after a server restart */ }
  }

  const web = path.join(ENGINE, 'web');
  const pieceLog = createPieceLog(config.libraryDir);
  const mainServer = http.createServer(async (req, res) => {
    const url = new URL(req.url, 'http://x');
    const p = url.pathname;
    const sec = { 'X-Content-Type-Options': 'nosniff', 'Referrer-Policy': 'no-referrer' };
    // through a tunnel, guests get the phone page and the story page, nothing for the host
    if (netOf(req, config).tunneled && (['/host', '/host.html', '/dev', '/dev.html'].includes(p) || p.startsWith('/api/settings') || p === '/api/play' || p === '/api/piece-log')) {
      res.writeHead(403, { 'Content-Type': 'text/plain', ...sec });
      return res.end('This page is only available on the host computer.');
    }
    if (p === '/api/scribe') {
      if (netOf(req, config).tunneled || !sameCode(url.searchParams.get('key'), config.adminKey)) return json(res, { error: 'needs the admin key' }, 403);
      return json(res, scribe.status());
    }
    // a wish spoken into the jar (/transcription): host only, like the scribe
    if (p === '/api/jar-wish') {
      if (req.method !== 'POST' || netOf(req, config).tunneled || !sameCode(url.searchParams.get('key'), config.adminKey)) return json(res, { error: 'needs the admin key' }, 403);
      if (!forge) return json(res, { error: 'the forge is off: start the server with --forge' }, 409);
      let body = '';
      for await (const c of req) { body += c; if (body.length > 64 * 1024) return json(res, { error: 'too long' }, 413); }   // a wish of any sensible length fits
      let m = {};
      try { m = JSON.parse(body); } catch { /* empty */ }
      const r = forge.jarWish(m.text, { next: !!m.next });
      return json(res, r, r.error ? 400 : 200);
    }
    // the forge's health: anyone sees whether it's working; the admin key adds why it stopped and what it cost
    if (p === '/api/forge/health') {
      if (!forge) return json(res, { on: false });
      const v = forge.publicView();
      const pub = { on: true, paused: v.paused, pause: v.pause, checking: v.checking, typicalMinutes: v.typicalMinutes, lastSuccessAt: v.lastSuccessAt, building: v.builds.length, waiting: v.open.length };
      const admin = !netOf(req, config).tunneled && sameCode(url.searchParams.get('key'), config.adminKey);
      return json(res, admin ? { ...pub, admin: forge.adminView() } : pub);
    }
    if (p === '/api/state') return json(res, director.publicState());
    if (p === '/api/library') return json(res, director.librarySummary());
    if (p === '/api/lineage') return json(res, { ...lineageGraph(config.libraryDir, director.librarySummary(), forge?.warmth), piecesOrigin: publicInfo().piecesOrigin, piecesPort: publicInfo().piecesPort, playing: director.play?.slug ?? null, growing: forge ? (forge.publicView().builds ?? []).map(b => ({ text: b.text, byName: b.byName, base: b.remix ? forge.wishes.find(w => w.id === b.id)?.baseSlug ?? null : null, stage: b.stage })) : [] });
    if (p === '/api/settings') return json(res, { settings: director.settings(), schema: SETTINGS });
    if (p === '/api/play') {
      // Debug view of the current play, used by the smoke test.
      const pl = director.play;
      return json(res, pl && { playId: pl.playId, slug: pl.slug, phase: director.phase, ready: pl.ready, errors: pl.errors, reason: pl.reason, result: pl.result, players: pl.players.size,
        points: [...pl.points].map(([id, n]) => ({ name: pl.known.get(id), points: n })), highlights: pl.highlights });
    }
    // pictures of highlights, for the projector's between-games show
    if (p.startsWith('/highlights/')) {
      if (serveFile(req, res, board.imageDir, p.slice('/highlights/'.length), sec)) return;
      res.writeHead(404, sec);
      return res.end();
    }
    if (p === '/api/piece-log') {
      // Recent commits touching library/<slug>/, for the projector's debug overlay (read-only).
      const slug = url.searchParams.get('slug') ?? '';
      if (!director.pieces.has(slug)) return json(res, { slug, error: 'no such piece' }, 404);
      return json(res, await pieceLog(slug));
    }
    if (p === '/qr.svg') {
      const text = (url.searchParams.get('u') ?? '').slice(0, 400);
      // the default QR code carries the party code: only for the projector, never through a tunnel
      if (!text && netOf(req, config).tunneled) { res.writeHead(403); return res.end(); }
      const svg = await QRCode.toString(text || publicInfo().joinUrl, { type: 'svg', margin: 1, color: { dark: '#000000', light: '#ffffff' } });
      res.writeHead(200, { 'Content-Type': 'image/svg+xml', 'Cache-Control': 'no-cache' });
      return res.end(svg);
    }
    const alias = { '/': '/index.html', '/host': '/host.html', '/dev': '/dev.html', '/lineage': '/lineage.html', '/transcription': '/transcription.html' };
    if (serveFile(req, res, web, alias[p] ?? p, sec)) return;
    res.writeHead(404, { 'Content-Type': 'text/plain' });
    res.end('not found');
  });
  mainServer.on('upgrade', (req, socket, head) => {
    const p = new URL(req.url, 'http://x').pathname;
    if (p === '/ws') hub.handleUpgrade(req, socket, head);
    else if (p === '/ws/transcribe' && !netOf(req, config).tunneled) scribe.handleUpgrade(req, socket, head);
    else socket.destroy();
  });

  // All pieces share this origin, so nothing one piece does here may outlive it or
  // reach the others. Browsers mark service worker script fetches with
  // `Service-Worker: script`; refusing them means no piece can install a worker
  // that intercepts its folder after it's fixed or removed.
  const piecesHeaders = {
    'Access-Control-Allow-Origin': '*',
    'Cross-Origin-Resource-Policy': 'cross-origin',
    // No passkeys, sign-in or payment prompts from piece pages, even opened directly:
    // a page on a limitcycle.ai subdomain could otherwise ask for a limitcycle.ai passkey.
    'Permissions-Policy': 'publickey-credentials-get=(), publickey-credentials-create=(), identity-credentials-get=(), otp-credentials=(), payment=()',
  };
  const piecesServer = http.createServer(async (req, res) => {
    const url = new URL(req.url, 'http://x');
    const p = url.pathname;
    if (req.headers['service-worker']) {
      res.writeHead(403, { 'Content-Type': 'text/plain' });
      return res.end('service workers are not allowed on the pieces origin');
    }
    // Piece pages get the import map; .ts/.tsx/.jsx are compiled; extensionless imports resolve.
    if (p.startsWith('/library/')) {
      const rel = p.slice('/library/'.length) + (p.endsWith('/') ? 'index.html' : '');
      const file = resolvePieceFile(config.libraryDir, rel);
      if (file && (file.endsWith('.html') || needsCompile(file))) {
        try {
          const html = file.endsWith('.html');
          const body = html ? withImportMap(fs.readFileSync(file, 'utf8')) : await compile(file);
          res.writeHead(200, { ...piecesHeaders, 'Content-Type': html ? 'text/html; charset=utf-8' : 'text/javascript; charset=utf-8', 'Cache-Control': 'no-cache' });
          return res.end(req.method === 'HEAD' ? undefined : body);
        } catch (e) {
          res.writeHead(500, { 'Content-Type': 'text/plain' });
          return res.end(String(e.message));
        }
      }
      if (file && !path.extname(p)) {
        // an extensionless import that resolved to a .js/.mjs file
        res.writeHead(200, { ...piecesHeaders, 'Content-Type': 'text/javascript; charset=utf-8', 'Cache-Control': 'no-cache' });
        return streamFile(file, res);
      }
    }
    const mounts = [
      ['/library/', config.libraryDir],
      ['/sdk/', path.join(ENGINE, 'sdk')],
      ['/vendor/', path.join(ENGINE, 'vendor')],
    ];
    for (const [prefix, root] of mounts) {
      if (p.startsWith(prefix) && serveFile(req, res, root, p.slice(prefix.length), piecesHeaders)) return;
    }
    if (p === '/' || p === '/library/' || p === '/library') {
      res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
      const rows = director.librarySummary()
        .map(x => `<li><a href="/library/${x.slug}/">${esc(x.title)}</a> by @${esc(x.author)}${x.valid ? '' : ' — <b>invalid:</b> ' + esc(x.errors.join('; '))}</li>`)
        .join('');
      return res.end(`<!doctype html><meta charset="utf-8"><title>vibenight pieces</title><body style="font-family:sans-serif;background:#111;color:#eee"><h1>Pieces (standalone)</h1><p>Opened directly, the SDK fakes a host: keyboard is player 1, the mouse is a touchpad.</p><ul>${rows}</ul>`);
    }
    res.writeHead(404, { 'Content-Type': 'text/plain' });
    res.end('not found');
  });

  let scanTimer = null;
  let tickTimer = null;
  let commitTimer = null;

  function rescan(initial = false) {
    director.setParties(scanParties(path.join(config.libraryDir, '..', 'parties')));
    director.setPieces(scanLibrary(config.libraryDir), { initial });
  }

  async function start() {
    rescan(true);
    await listen(mainServer, config.port, config.bind);
    await listen(piecesServer, config.piecesPort, config.bind);
    scanTimer = setInterval(() => {
      try { rescan(); } catch (e) { config.log('library scan failed:', e.message); }
    }, config.scanMs);
    tickTimer = setInterval(() => director.tick(), 200);
    commitTimer = setInterval(() => {
      const next = commitOf();
      if (next?.hash === commit?.hash) return;
      commit = next;
      hub.broadcast({ t: 'commit', commit });
    }, 10_000);
    return urls();
  }

  function urls() {
    const port = mainServer.address().port;
    const local = `http://localhost:${port}`;
    return {
      phone: publicInfo().joinUrl,
      host: `${local}/host?key=${config.adminKey}`,
      transcription: `${local}/transcription?key=${config.adminKey}`,
      dev: `${local}/dev?key=${config.adminKey}`,
      admin: `${publicInfo().joinUrl}${config.partyCode ? '&' : '?'}key=${config.adminKey}`,
      pieces: `http://localhost:${piecesServer.address().port}/`,
      port,
      piecesPort: piecesServer.address().port,
    };
  }

  async function stop() {
    for (const w of watchers) w.close();
    clearInterval(scanTimer);
    clearInterval(tickTimer);
    clearInterval(commitTimer);
    hub.close();
    forge?.close();
    stats.flush();
    board.flush();
    await Promise.all([mainServer, piecesServer].map(s => new Promise(r => s.close(() => r()))));
    mainServer.closeAllConnections?.();
    piecesServer.closeAllConnections?.();
  }

  return { start, stop, director, hub, forge, config, urls, rescan };
}

function listen(server, port, host) {
  return new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(port, host, () => { server.off('error', reject); resolve(); });
  });
}

function json(res, obj, status = 200) {
  res.writeHead(status, { 'Content-Type': 'application/json', 'Cache-Control': 'no-cache' });
  res.end(JSON.stringify(obj));
}

function esc(s) {
  return String(s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
}
