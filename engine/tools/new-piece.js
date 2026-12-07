#!/usr/bin/env node
// npm run new -- <slug> [--watch | --custom]
//   (default)  a drop-in game on the built-in joystick
//   --watch    a watch-only visual that reacts to emoji
//   --custom   a piece with its own phone page (controller.html)
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { SLUG_RE } from '../server/manifest.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const flags = process.argv.slice(2).filter(a => a.startsWith('--'));
const slug = process.argv.slice(2).find(a => !a.startsWith('--'));
const kind = flags.includes('--watch') ? 'watch' : flags.includes('--custom') ? 'custom' : 'joystick';
if (!slug || !SLUG_RE.test(slug)) {
  console.error('usage: npm run new -- <slug> [--watch | --custom]   (slug: lowercase letters, digits, dashes; e.g. "neon-snake")');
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
const tdir = path.join(ROOT, 'engine', 'templates', kind);
for (const f of fs.readdirSync(tdir)) {
  let text = fs.readFileSync(path.join(tdir, f), 'utf8');
  if (f === 'vibe.yaml') {
    const title = slug.split('-').map(w => w[0].toUpperCase() + w.slice(1)).join(' ');
    text = text.replace('title: My Piece', `title: ${title}`);
    if (login) text = text.replace('your-github-login', login);
  }
  fs.writeFileSync(path.join(dest, f), text);
}

console.log(`Created library/${slug}/ (${kind} starter)`);
if (!login) console.log('  ⚠ Set `author:` in vibe.yaml to your GitHub login (could not detect it).');
console.log(`
Next:
  npm run dev -- ${slug}      # loop it with virtual phones (open the printed Dev view URL)
  npm run check -- ${slug}    # the same checks CI runs
  git checkout -b ${slug} && git add library/${slug} && git commit -m "Add ${slug}" && git push -u origin ${slug}
  gh pr create --fill         # merges on its own when the checks pass
  (push refused? you're in a clone without push access: run \`gh repo fork --remote\` and push again)
`);
