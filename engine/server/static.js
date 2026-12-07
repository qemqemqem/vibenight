// Minimal static file serving that stays inside its root.
import fs from 'node:fs';
import path from 'node:path';

const TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.yaml': 'text/yaml; charset=utf-8',
  '.yml': 'text/yaml; charset=utf-8',
  '.txt': 'text/plain; charset=utf-8',
  '.md': 'text/markdown; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.gif': 'image/gif',
  '.webp': 'image/webp',
  '.ico': 'image/x-icon',
  '.mp3': 'audio/mpeg',
  '.ogg': 'audio/ogg',
  '.wav': 'audio/wav',
  '.mp4': 'video/mp4',
  '.webm': 'video/webm',
  '.woff': 'font/woff',
  '.woff2': 'font/woff2',
  '.ttf': 'font/ttf',
  '.glb': 'model/gltf-binary',
  '.gltf': 'model/gltf+json',
  '.wasm': 'application/wasm',
  '.bin': 'application/octet-stream',
};

// Serve `rel` (a URL path, already stripped of any mount prefix) from `root`.
// Returns false if nothing was served so the caller can 404.
export function serveFile(req, res, root, rel, headers = {}) {
  let decoded;
  try {
    decoded = decodeURIComponent(rel.split('?')[0]);
  } catch {
    return false;
  }
  if (decoded.includes('\0')) return false;
  const parts = decoded.split('/').filter(Boolean);
  if (parts.some(p => p === '..' || (p.startsWith('.') && p !== '.well-known'))) return false;
  let real;
  let st;
  try {
    const realRoot = fs.realpathSync(root);
    // Never follow a symlink out of the root (CI refuses symlinks; this is the backstop).
    const inside = f => {
      const r = fs.realpathSync(f);
      if (r !== realRoot && !r.startsWith(realRoot + path.sep)) throw new Error('outside the root');
      return r;
    };
    real = inside(path.join(root, ...parts));
    st = fs.statSync(real);
    if (st.isDirectory()) {
      if (!decoded.endsWith('/') && decoded !== '') {
        // Relative, so a request for `//evil.example/x` can't turn into an off-site redirect.
        const [rawPath, query] = req.url.split(/\?(.*)/s);
        const last = rawPath.slice(rawPath.lastIndexOf('/') + 1);
        res.writeHead(301, { Location: `./${last}/${query ? `?${query}` : ''}` });
        res.end();
        return true;
      }
      real = inside(path.join(real, 'index.html'));
      st = fs.statSync(real);
    }
    if (!st.isFile()) return false;
  } catch {
    return false;
  }
  const type = TYPES[path.extname(real).toLowerCase()] ?? 'application/octet-stream';
  res.writeHead(200, {
    'Content-Type': type,
    'Content-Length': st.size,
    'Cache-Control': 'no-cache',
    ...headers,
  });
  if (req.method === 'HEAD') return res.end(), true;
  streamFile(real, res);
  return true;
}

// Pipe a file to the response. A read error (the file vanished mid-pull) ends
// the response instead of crashing the server with an unhandled 'error'.
export function streamFile(file, res) {
  fs.createReadStream(file).on('error', () => res.destroy()).pipe(res);
}
