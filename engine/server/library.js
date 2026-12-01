// Scan LIBRARY_DIR for pieces: each folder with a vibe.yaml.
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { parseManifest, SLUG_RE } from './manifest.js';

const MAX_FILES = 3000;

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
    if (!fs.existsSync(yamlPath)) {
      errors.push('missing vibe.yaml');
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
    out.push({ slug, manifest: errors.length ? null : manifest, errors, version: versionOf(root), thumb });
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
