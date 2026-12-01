#!/usr/bin/env node
// CI: decide whether a PR follows the rules. Runs from the BASE branch checkout
// (pull_request_target), reads the PR only through the GitHub API, and never
// executes anything from it.
//
// env: GITHUB_REPOSITORY, PR_NUMBER, GH_TOKEN
// out: policy.json (machine-readable) and policy.md (report)
import fs from 'node:fs';
import { evaluatePolicy, parseMaintainers } from './policy-core.js';

const repo = process.env.GITHUB_REPOSITORY;
const prNumber = process.env.PR_NUMBER;
const token = process.env.GH_TOKEN;
if (!repo || !prNumber || !token) throw new Error('need GITHUB_REPOSITORY, PR_NUMBER and GH_TOKEN');

async function api(path, { raw = false, allow404 = false } = {}) {
  const res = await fetch(`https://api.github.com/repos/${repo}${path}`, {
    headers: {
      Authorization: `Bearer ${token}`,
      Accept: raw ? 'application/vnd.github.raw' : 'application/vnd.github+json',
      'X-GitHub-Api-Version': '2022-11-28',
    },
  });
  if (allow404 && res.status === 404) return null;
  if (!res.ok) throw new Error(`GitHub API ${path}: ${res.status} ${await res.text()}`);
  return raw ? res.text() : res.json();
}

const pr = await api(`/pulls/${prNumber}`);
const author = pr.user.login;
const baseSha = pr.base.sha;
const headSha = pr.head.sha;

const files = [];
for (let page = 1; page <= 30; page++) {
  const batch = await api(`/pulls/${prNumber}/files?per_page=100&page=${page}`);
  files.push(...batch);
  if (batch.length < 100) break;
}

const slugs = new Set();
for (const f of files) {
  for (const p of [f.filename, f.previous_filename]) {
    const m = /^library\/([^/]+)\//.exec(p ?? '');
    if (m) slugs.add(m[1]);
  }
}

const manifestAt = (slug, ref) =>
  api(`/contents/library/${encodeURIComponent(slug)}/vibe.yaml?ref=${ref}`, { raw: true, allow404: true });

// Walk the head tree down to each piece folder (avoids truncated whole-repo trees).
async function pieceTree(slug) {
  const root = await api(`/git/trees/${headSha}`);
  const lib = root.tree.find(e => e.path === 'library' && e.type === 'tree');
  if (!lib) return [];
  const libTree = await api(`/git/trees/${lib.sha}`);
  const dir = libTree.tree.find(e => e.path === slug);
  if (!dir) return [];
  if (dir.type !== 'tree') return [{ ...dir, path: `library/${slug}/` }];
  const t = await api(`/git/trees/${dir.sha}?recursive=1`);
  if (t.truncated) throw new Error(`library/${slug} has too many files to list`);
  return t.tree.map(e => ({ ...e, path: `library/${slug}/${e.path}` }));
}

const base = {};
const head = {};
const tree = [];
for (const slug of slugs) {
  base[slug] = await manifestAt(slug, baseSha);
  head[slug] = await manifestAt(slug, headSha);
  tree.push(...await pieceTree(slug));
}

const maintainers = parseMaintainers(fs.existsSync('.github/MAINTAINERS') ? fs.readFileSync('.github/MAINTAINERS', 'utf8') : '');
const result = evaluatePolicy({ author, maintainers, files, base, head, tree });

fs.writeFileSync('policy.json', JSON.stringify({ ...result, author, headSha, baseSha, draft: pr.draft }, null, 2));

const lines = [];
lines.push(result.ok ? '### ✅ Policy: OK' : '### ❌ Policy: changes needed');
lines.push('');
lines.push(`Author: @${author}${result.maintainer ? ' (maintainer)' : ''} · pieces: ${[...slugs].map(s => `\`${s}\``).join(', ') || 'none'}${result.engine ? ' · touches the engine' : ''}`);
for (const e of result.errors) lines.push(`- ${e}`);
for (const n of result.notes) lines.push(`- _note:_ ${n}`);
if (result.engine && result.ok) lines.push('- Engine changes are never auto-merged; a maintainer merges them by hand.');
fs.writeFileSync('policy.md', lines.join('\n') + '\n');
console.log(lines.join('\n'));
