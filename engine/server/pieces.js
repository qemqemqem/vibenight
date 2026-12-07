// What the pieces origin adds on top of plain static files, so people can
// vibecode in whatever they like:
//
//  1. TypeScript / JSX with no build step: .ts .tsx .jsx .mts are compiled to
//     JavaScript on the fly with esbuild (a pure syntax transform: nothing from
//     the piece runs on the server). Extensionless imports find .ts/.tsx/.js.
//  2. Bare imports: piece pages get an import map, so `import * as THREE from
//     'three'`, `'phaser'`, `'react'`, `'vibenight'`… just work. Vendored
//     libraries work offline; the rest come from esm.sh / jsDelivr.
import fs from 'node:fs';
import path from 'node:path';
import { transform } from 'esbuild';

// Bare specifier → URL. Pieces can add or override entries with their own import map.
export const IMPORT_MAP = {
  imports: {
    // the SDK
    'vibenight': '/sdk/vibenight.js',
    'vibenight/controller': '/sdk/controller.js',
    'vibenight/padkit': '/sdk/padkit.js',
    // vendored: work offline
    'three': '/vendor/three.module.min.js',
    'p5': '/vendor/p5.esm.min.js',
    'phaser': '/vendor/phaser.esm.min.js',
    'pixi.js': '/vendor/pixi.min.mjs',
    'tone': '/vendor/tone.esm.min.js',
    'matter-js': '/vendor/matter.esm.min.js',
    // from CDNs: need internet
    'three/addons/': 'https://cdn.jsdelivr.net/npm/three@0.181.0/examples/jsm/',
    'react': 'https://esm.sh/react@19.2.0',
    'react/jsx-runtime': 'https://esm.sh/react@19.2.0/jsx-runtime',
    'react-dom': 'https://esm.sh/react-dom@19.2.0?deps=react@19.2.0',
    'react-dom/client': 'https://esm.sh/react-dom@19.2.0/client?deps=react@19.2.0',
    'preact': 'https://esm.sh/preact@10.27.2',
    'preact/hooks': 'https://esm.sh/preact@10.27.2/hooks',
    'preact/jsx-runtime': 'https://esm.sh/preact@10.27.2/jsx-runtime',
    'htm': 'https://esm.sh/htm@3.1.1',
    'gsap': 'https://esm.sh/gsap@3.13.0',
    'howler': 'https://esm.sh/howler@2.2.4',
    'd3': 'https://esm.sh/d3@7.9.0',
    'cannon-es': 'https://esm.sh/cannon-es@0.20.0',
    'simplex-noise': 'https://esm.sh/simplex-noise@4.0.3',
    'canvas-confetti': 'https://esm.sh/canvas-confetti@1.9.3',
    'kaplay': 'https://esm.sh/kaplay@3001.0.19',
    'lodash-es': 'https://esm.sh/lodash-es@4.17.21',
    'chroma-js': 'https://esm.sh/chroma-js@3.1.2',
  },
};

const LOADERS = { '.ts': 'ts', '.mts': 'ts', '.tsx': 'tsx', '.jsx': 'jsx' };
const RESOLVE_EXTS = ['.ts', '.tsx', '.js', '.jsx', '.mjs', '/index.ts', '/index.tsx', '/index.js'];
const MAX_COMPILE_BYTES = 5 * 1024 * 1024;
const COMPILE_TIMEOUT_MS = 10_000;
const CACHE_BYTES = 64 * 1024 * 1024;   // compiled output kept in memory, all files together
const cache = new Map(); // file → { key, code }
let cachedBytes = 0;

// Map a URL path under the library to a file, resolving extensionless imports.
// Returns null when nothing matches (the caller falls back to plain static serving).
export function resolvePieceFile(root, rel) {
  let decoded;
  try { decoded = decodeURIComponent(rel.split('?')[0]); } catch { return null; }
  const parts = decoded.split('/').filter(Boolean);
  if (!parts.length || parts.some(p => p === '..' || p.startsWith('.'))) return null;
  const base = path.join(root, ...parts);
  const realRoot = fs.realpathSync(root);
  const inside = f => { try { const r = fs.realpathSync(f); return (r === realRoot || r.startsWith(realRoot + path.sep)) && fs.statSync(r).isFile() ? r : null; } catch { return null; } };
  if (inside(base)) return inside(base);
  if (path.extname(base)) return null;
  for (const ext of RESOLVE_EXTS) {
    const hit = inside(base + ext);
    if (hit) return hit;
  }
  return null;
}

export function needsCompile(file) {
  return Object.hasOwn(LOADERS, path.extname(file).toLowerCase());
}

// Compile a .ts/.tsx/.jsx file to an ES module. Compile errors become a module
// that throws a readable error, which the SDK then reports like any other.
export async function compile(file) {
  const st = fs.statSync(file);
  const key = `${st.size}:${st.mtimeMs}`;
  const hit = cache.get(file);
  if (hit?.key === key) return hit.code;
  let code;
  if (st.size > MAX_COMPILE_BYTES) {
    code = `throw new Error(${JSON.stringify(`${path.basename(file)} is too big to compile on the fly (${Math.round(st.size / 1024)} KB); commit built JavaScript instead`)});`;
  } else {
    let timer;
    try {
      const out = await Promise.race([
        transform(fs.readFileSync(file, 'utf8'), {
          loader: LOADERS[path.extname(file).toLowerCase()],
          format: 'esm',
          target: 'es2022',
          jsx: 'automatic',
          jsxImportSource: 'react',   // `/** @jsxImportSource preact */` in a file switches it
          sourcemap: 'inline',
          sourcefile: path.basename(file),
        }),
        new Promise((_, reject) => { timer = setTimeout(() => reject(new Error(`took over ${COMPILE_TIMEOUT_MS / 1000} s to compile; commit built JavaScript instead`)), COMPILE_TIMEOUT_MS); }),
      ]);
      code = out.code;
    } catch (e) {
      const msg = (e.errors ?? []).map(x => `${x.location ? `${path.basename(file)}:${x.location.line}:${x.location.column} ` : ''}${x.text}`).join('\n') || e.message;
      code = `throw new Error(${JSON.stringify(`TypeScript/JSX error:\n${msg}`)});`;
    } finally {
      clearTimeout(timer);
    }
  }
  // Cached even when it failed or timed out, so a hostile file costs one compile per change.
  const old = cache.get(file);
  if (old) { cachedBytes -= old.code.length; cache.delete(file); }
  cache.set(file, { key, code });
  cachedBytes += code.length;
  while (cache.size > 500 || cachedBytes > CACHE_BYTES) {
    const [oldest, entry] = cache.entries().next().value;
    if (oldest === file) break;
    cache.delete(oldest);
    cachedBytes -= entry.code.length;
  }
  return code;
}

// Add our import map to a piece's HTML page, merging with one it already has
// (the piece's entries win).
//
// This runs on the server's only thread for every page request, so it finds tags
// in linear time: a regex like /<head[^>]*>/ goes quadratic on a page full of
// unclosed `<head` and would freeze the whole party.
export function withImportMap(html) {
  const ours = IMPORT_MAP.imports;
  const map = findImportMap(html);
  if (map) {
    try {
      const theirs = JSON.parse(map.body);
      const merged = { ...theirs, imports: { ...ours, ...(theirs.imports ?? {}) } };
      return `${html.slice(0, map.start)}<script type="importmap">${JSON.stringify(merged)}</script>${html.slice(map.end)}`;
    } catch {
      return html;   // their map doesn't parse: leave the page alone
    }
  }
  const tag = `<script type="importmap">${JSON.stringify(IMPORT_MAP)}</script>`;
  const head = endOfTag(html, 'head');
  const at = head >= 0 ? head : endOfTag(html, 'html');
  if (at >= 0) return `${html.slice(0, at)}\n${tag}${html.slice(at)}`;
  return `${tag}\n${html}`;
}

// The first `<script type="importmap" …>…</script>`: where it starts and ends, and its JSON.
function findImportMap(html) {
  const open = /<script\s+type=["']importmap["']/i.exec(html);
  if (!open) return null;
  const tagEnd = html.indexOf('>', open.index + open[0].length);
  if (tagEnd < 0) return null;
  const close = /<\/script>/gi;
  close.lastIndex = tagEnd + 1;
  const c = close.exec(html);
  if (!c) return null;
  return { start: open.index, end: c.index + c[0].length, body: html.slice(tagEnd + 1, c.index) };
}

// Just past the first `<name …>` tag, or -1. If that tag never closes, no later one can.
function endOfTag(html, name) {
  const m = new RegExp(`<${name}(?=[\\s>/])`, 'i').exec(html);
  if (!m) return -1;
  const end = html.indexOf('>', m.index);
  return end < 0 ? -1 : end + 1;
}
