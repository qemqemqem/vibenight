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
import { fileURLToPath } from 'node:url';
import QRCode from 'qrcode';
import { Director } from './director.js';
import { Hub } from './hub.js';
import { Stats } from './stats.js';
import { scanLibrary } from './library.js';
import { serveFile } from './static.js';
import { validateSettings, SETTINGS } from './settings.js';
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

export function createVibeServer(opts = {}) {
  const config = {
    port: 7070,
    piecesPort: 7071,
    bind: '0.0.0.0',
    libraryDir: path.resolve(ENGINE, '..', 'library'),
    dataDir: path.resolve(ENGINE, '..', '.data'),
    adminKey: null,
    publicUrl: null,
    piecesOrigin: null,
    scanMs: 2000,
    director: {},
    log: console.log,
    ...opts,
  };
  config.adminKey ??= loadAdminKey(config.dataDir);

  const stats = new Stats(config.statsFile === null ? null : path.join(config.dataDir, 'stats.json'));
  // Saved live settings, then command-line/dev overrides on top.
  const settingsFile = config.statsFile === null ? null : path.join(config.dataDir, 'settings.json');
  const saved = settingsFile && fs.existsSync(settingsFile) ? JSON.parse(fs.readFileSync(settingsFile, 'utf8')) : {};
  const director = new Director({ stats, config: { ...validateSettings(saved).clean, ...config.director } });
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
    joinUrl: config.publicUrl ?? `http://${lanAddress()}:${mainServer.address()?.port ?? config.port}/`,
    piecesOrigin: config.piecesOrigin,
    piecesPort: piecesServer.address()?.port ?? config.piecesPort,
  });
  const hub = new Hub({ director, config, publicInfo });

  const web = path.join(ENGINE, 'web');
  const mainServer = http.createServer(async (req, res) => {
    const url = new URL(req.url, 'http://x');
    const p = url.pathname;
    const sec = { 'X-Content-Type-Options': 'nosniff', 'Referrer-Policy': 'no-referrer' };
    if (p === '/api/state') return json(res, director.publicState());
    if (p === '/api/library') return json(res, director.librarySummary());
    if (p === '/api/settings') return json(res, { settings: director.settings(), schema: SETTINGS });
    if (p === '/api/play') {
      // Debug view of the current play, used by the smoke test.
      const pl = director.play;
      return json(res, pl && { playId: pl.playId, slug: pl.slug, phase: director.phase, ready: pl.ready, errors: pl.errors, reason: pl.reason, result: pl.result, players: pl.players.size });
    }
    if (p === '/qr.svg') {
      const text = (url.searchParams.get('u') ?? '').slice(0, 400);
      const svg = await QRCode.toString(text || publicInfo().joinUrl, { type: 'svg', margin: 1, color: { dark: '#000000', light: '#ffffff' } });
      res.writeHead(200, { 'Content-Type': 'image/svg+xml', 'Cache-Control': 'no-cache' });
      return res.end(svg);
    }
    const alias = { '/': '/index.html', '/host': '/host.html', '/dev': '/dev.html' };
    if (serveFile(req, res, web, alias[p] ?? p, sec)) return;
    res.writeHead(404, { 'Content-Type': 'text/plain' });
    res.end('not found');
  });
  mainServer.on('upgrade', (req, socket, head) => {
    if (new URL(req.url, 'http://x').pathname === '/ws') hub.handleUpgrade(req, socket, head);
    else socket.destroy();
  });

  const piecesServer = http.createServer(async (req, res) => {
    const url = new URL(req.url, 'http://x');
    const p = url.pathname;
    const headers = { 'Access-Control-Allow-Origin': '*', 'Cross-Origin-Resource-Policy': 'cross-origin' };
    // Piece pages get the import map; .ts/.tsx/.jsx are compiled; extensionless imports resolve.
    if (p.startsWith('/library/')) {
      const rel = p.slice('/library/'.length) + (p.endsWith('/') ? 'index.html' : '');
      const file = resolvePieceFile(config.libraryDir, rel);
      if (file && (file.endsWith('.html') || needsCompile(file))) {
        try {
          const html = file.endsWith('.html');
          const body = html ? withImportMap(fs.readFileSync(file, 'utf8')) : await compile(file);
          res.writeHead(200, { ...headers, 'Content-Type': html ? 'text/html; charset=utf-8' : 'text/javascript; charset=utf-8', 'Cache-Control': 'no-cache' });
          return res.end(req.method === 'HEAD' ? undefined : body);
        } catch (e) {
          res.writeHead(500, { 'Content-Type': 'text/plain' });
          return res.end(String(e.message));
        }
      }
      if (file && !path.extname(p)) {
        // an extensionless import that resolved to a .js/.mjs file
        res.writeHead(200, { ...headers, 'Content-Type': 'text/javascript; charset=utf-8', 'Cache-Control': 'no-cache' });
        return fs.createReadStream(file).pipe(res);
      }
    }
    const mounts = [
      ['/library/', config.libraryDir],
      ['/sdk/', path.join(ENGINE, 'sdk')],
      ['/vendor/', path.join(ENGINE, 'vendor')],
    ];
    for (const [prefix, root] of mounts) {
      if (p.startsWith(prefix) && serveFile(req, res, root, p.slice(prefix.length), headers)) return;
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

  function rescan(initial = false) {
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
    return urls();
  }

  function urls() {
    const port = mainServer.address().port;
    const local = `http://localhost:${port}`;
    return {
      phone: publicInfo().joinUrl,
      host: `${local}/host?key=${config.adminKey}`,
      dev: `${local}/dev?key=${config.adminKey}`,
      admin: `${publicInfo().joinUrl}?key=${config.adminKey}`,
      pieces: `http://localhost:${piecesServer.address().port}/`,
      port,
      piecesPort: piecesServer.address().port,
    };
  }

  async function stop() {
    clearInterval(scanTimer);
    clearInterval(tickTimer);
    hub.close();
    await Promise.all([mainServer, piecesServer].map(s => new Promise(r => s.close(() => r()))));
    mainServer.closeAllConnections?.();
    piecesServer.closeAllConnections?.();
  }

  return { start, stop, director, hub, config, urls, rescan };
}

function listen(server, port, host) {
  return new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(port, host, () => { server.off('error', reject); resolve(); });
  });
}

function json(res, obj) {
  res.writeHead(200, { 'Content-Type': 'application/json', 'Cache-Control': 'no-cache' });
  res.end(JSON.stringify(obj));
}

function esc(s) {
  return String(s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
}
