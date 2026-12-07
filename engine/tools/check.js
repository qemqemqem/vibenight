#!/usr/bin/env node
// npm run check -- <slug> [<slug>…]    run the CI checks locally:
//   vibe.yaml + folder rules, then the headless smoke test (screenshot in .data/shots/).
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { evaluatePolicy, parseMaintainers } from '../ci/policy-core.js';
import { isScannable, formatBlocksText, describe } from '../ci/scan-core.js';
import { smoke } from '../ci/smoke.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const slugs = process.argv.slice(2);
if (!slugs.length) {
  console.error('usage: npm run check -- <slug> [<slug>…]');
  process.exit(2);
}

function me() {
  for (const [cmd, args] of [['git', ['config', 'github.user']], ['gh', ['api', 'user', '-q', '.login']]]) {
    try {
      const out = execFileSync(cmd, args, { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim();
      if (out) return out;
    } catch { /* next */ }
  }
  return null;
}

// The piece's vibe.yaml on main, if it's already there (null for a new piece), so that
// changing a piece you're an editor of checks the way CI does. A fork's main is `upstream`.
function onMain(slug) {
  for (const ref of ['upstream/main', 'origin/main']) {
    try {
      return execFileSync('git', ['-C', ROOT, 'show', `${ref}:library/${slug}/vibe.yaml`], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] });
    } catch { /* not there */ }
  }
  return null;
}

// Local approximation of the CI policy: the whole folder, by you, against main's copy of it.
const login = me();
let ok = true;
for (const slug of slugs) {
  const dir = path.join(ROOT, 'library', slug);
  if (!fs.existsSync(dir)) { console.log(`❌ library/${slug} does not exist`); ok = false; continue; }
  const tree = [];
  const walk = (d, rel) => {
    for (const ent of fs.readdirSync(d, { withFileTypes: true })) {
      const p = path.join(d, ent.name);
      const r = `${rel}/${ent.name}`;
      if (ent.isSymbolicLink()) tree.push({ path: r, mode: '120000', type: 'blob', size: 0 });
      else if (ent.isDirectory()) walk(p, r);
      else tree.push({ path: r, mode: '100644', type: 'blob', size: fs.statSync(p).size });
    }
  };
  walk(dir, `library/${slug}`);
  const yamlPath = path.join(dir, 'vibe.yaml');
  const head = { [slug]: fs.existsSync(yamlPath) ? fs.readFileSync(yamlPath, 'utf8') : null };
  const author = login ?? (head[slug]?.match(/^author:\s*(\S+)/m)?.[1] ?? 'unknown');
  const contents = {};
  for (const t of tree) if (t.mode !== '120000' && isScannable(t.path)) contents[t.path] = fs.readFileSync(path.join(ROOT, t.path));
  const r = evaluatePolicy({
    author,
    maintainers: parseMaintainers(fs.existsSync(path.join(ROOT, '.github/MAINTAINERS')) ? fs.readFileSync(path.join(ROOT, '.github/MAINTAINERS'), 'utf8') : ''),
    files: tree.map(t => ({ filename: t.path, status: 'added' })),
    base: { [slug]: onMain(slug) },
    head,
    tree,
    contents,
  });
  if (r.ok) console.log(`✅ library/${slug}: folder, vibe.yaml and safety checks look good${login ? ` (as @${login})` : ''}`);
  else {
    ok = false;
    console.log(`❌ library/${slug}:`);
    if (r.blocks.length) console.log(formatBlocksText(r.blocks));
    for (const e of r.errors) console.log(`   - ${e}`);
  }
  for (const n of r.notes) console.log(`   ⚠ ${n}`);
  for (const w of r.warns) console.log(`   ℹ ${describe(w, { plain: true })} (A note: it doesn't block anything.)`);
}

const shots = path.join(ROOT, '.data', 'shots');
const results = await smoke(slugs, { shots });
for (const r of results) {
  if (r.screenshot) console.log(`   screenshot: ${path.relative(process.cwd(), r.screenshot)}`);
  const dir = path.join(ROOT, 'library', r.slug);
  const hasThumb = ['thumbnail.jpg', 'thumbnail.jpeg', 'thumbnail.png', 'thumbnail.webp'].some(f => fs.existsSync(path.join(dir, f)));
  if (r.ok && r.thumb && !hasThumb) {
    fs.writeFileSync(path.join(dir, 'thumbnail.jpg'), r.thumb);
    console.log(`   added library/${r.slug}/thumbnail.jpg for the phone library (replace it with a better shot if you like, then commit it)`);
  }
  for (const w of r.warnings.slice(0, 5)) console.log(`   ⚠ ${w}`);
}
ok = ok && results.every(r => r.ok);
console.log(ok ? '\nAll checks passed — open a PR and it will merge on its own.' : '\nSome checks failed.');
process.exit(ok ? 0 : 1);
