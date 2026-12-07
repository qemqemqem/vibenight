// Scan LIBRARY_DIR for pieces: each folder with a vibe.yaml.
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { parseManifest, SLUG_RE, MAX_MANIFEST_BYTES } from './manifest.js';

const MAX_FILES = 3000;

const lstat = p => { try { return fs.lstatSync(p); } catch { return null; } };

const builtCache = new Map(); // `${root}@${version}` → ms

// When a piece was last built: its last git commit, or its newest file.
function builtAt(root, version) {
  const key = `${root}@${version}`;
  if (builtCache.has(key)) return builtCache.get(key);
  let t = 0;
  try {
    const out = execFileSync('git', ['-C', root, 'log', '-1', '--format=%ct', '--', '.'], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'], timeout: 5000 }).trim();
    if (out) t = Number(out) * 1000;
  } catch { /* not a git checkout */ }
  if (!t) t = newestMtime(root);
  builtCache.set(key, t);
  return t;
}

function newestMtime(root) {
  let t = 0;
  const walk = d => {
    for (const ent of fs.readdirSync(d, { withFileTypes: true })) {
      const p = path.join(d, ent.name);
      if (ent.isDirectory()) walk(p);
      else if (ent.isFile()) t = Math.max(t, fs.statSync(p).mtimeMs);
    }
  };
  walk(root);
  return t;
}

export function scanLibrary(dir) {
  if (!fs.existsSync(dir)) return [];
  const out = [];
  for (const ent of fs.readdirSync(dir, { withFileTypes: true })) {
    if (!ent.isDirectory() || ent.name.startsWith('.') || ent.name.startsWith('_')) continue;
    const slug = ent.name;
    const root = path.join(dir, slug);
    const errors = [];
    let manifest = null;
    if (!SLUG_RE.test(slug)) errors.push(`folder name "${slug}" must be lowercase letters, digits and dashes`);
    const yamlPath = path.join(root, 'vibe.yaml');
    const yamlStat = lstat(yamlPath);
    if (!yamlStat) {
      errors.push('missing vibe.yaml');
    } else if (!yamlStat.isFile()) {
      errors.push('vibe.yaml must be a plain file (not a symlink or folder)');
    } else if (yamlStat.size > MAX_MANIFEST_BYTES) {
      errors.push(`vibe.yaml is over ${MAX_MANIFEST_BYTES / 1024} KB`);
    } else {
      const parsed = parseManifest(fs.readFileSync(yamlPath, 'utf8'));
      errors.push(...parsed.errors);
      if (!errors.length) {
        manifest = parsed.manifest;
        if (!fs.existsSync(path.join(root, manifest.entry))) errors.push(`entry file ${manifest.entry} not found`);
        if (manifest.controller.endsWith('.html') && !fs.existsSync(path.join(root, manifest.controller))) {
          errors.push(`controller page ${manifest.controller} not found`);
        }
      }
    }
    const thumb = ['thumbnail.jpg', 'thumbnail.jpeg', 'thumbnail.png', 'thumbnail.webp'].find(f => fs.existsSync(path.join(root, f))) ?? null;
    const version = versionOf(root);
    out.push({ slug, manifest: errors.length ? null : manifest, errors, version, thumb, updatedAt: builtAt(root, version) });
  }
  return out;
}

// A cheap content fingerprint: file paths, sizes and mtimes.
export function versionOf(root) {
  const h = crypto.createHash('sha1');
  let n = 0;
  const walk = (d, rel) => {
    for (const ent of fs.readdirSync(d, { withFileTypes: true }).sort((a, b) => a.name.localeCompare(b.name))) {
      if (n++ > MAX_FILES) return;
      const p = path.join(d, ent.name);
      const r = rel ? `${rel}/${ent.name}` : ent.name;
      if (ent.isDirectory()) walk(p, r);
      else if (ent.isFile()) {
        const st = fs.statSync(p);
        h.update(`${r}:${st.size}:${st.mtimeMs}\n`);
      }
    }
  };
  walk(root, '');
  return h.digest('hex').slice(0, 12);
}
