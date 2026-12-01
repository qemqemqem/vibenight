#!/usr/bin/env node
// npm run new -- <slug>     create library/<slug>/ from the starter template
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { SLUG_RE } from '../server/manifest.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const slug = process.argv[2];
if (!slug || !SLUG_RE.test(slug)) {
  console.error('usage: npm run new -- <slug>   (lowercase letters, digits, dashes; e.g. "neon-snake")');
  process.exit(2);
}
const dest = path.join(ROOT, 'library', slug);
if (fs.existsSync(dest)) {
  console.error(`library/${slug} already exists`);
  process.exit(1);
}

function githubLogin() {
  const tries = [
    ['git', ['config', 'github.user']],
    ['gh', ['api', 'user', '-q', '.login']],
  ];
  for (const [cmd, args] of tries) {
    try {
      const out = execFileSync(cmd, args, { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim();
      if (out) return out;
    } catch { /* try the next one */ }
  }
  return null;
}

const login = githubLogin();
fs.mkdirSync(dest, { recursive: true });
for (const f of fs.readdirSync(path.join(ROOT, 'engine', 'template'))) {
  let text = fs.readFileSync(path.join(ROOT, 'engine', 'template', f), 'utf8');
  if (f === 'vibe.yaml') {
    const title = slug.split('-').map(w => w[0].toUpperCase() + w.slice(1)).join(' ');
    text = text.replace('title: My Piece', `title: ${title}`);
    if (login) text = text.replace('your-github-login', login);
  }
  fs.writeFileSync(path.join(dest, f), text);
}

console.log(`Created library/${slug}/`);
if (!login) console.log('  ⚠ Set `author:` in vibe.yaml to your GitHub login (could not detect it).');
console.log(`
Next:
  npm run dev -- ${slug}      # loop it with virtual phones (open the printed Dev view URL)
  npm run check -- ${slug}    # the same checks CI runs
  git checkout -b ${slug} && git add library/${slug} && git commit -m "Add ${slug}" && git push -u origin ${slug}
  gh pr create --fill         # merges on its own when the checks pass
`);
