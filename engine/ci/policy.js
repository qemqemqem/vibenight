#!/usr/bin/env node
// CI: decide whether a PR follows the rules. Runs from the BASE branch checkout
// (pull_request_target), reads the PR through the GitHub API and, for the safety
// checks, reads its changed pages and scripts as data from the fetched PR commit
// (git cat-file). It never checks the PR out here or executes anything from it.
// Its one write: on a new push it takes the `safety-ok` label off (see below).
//
// env: GITHUB_REPOSITORY, PR_NUMBER, GH_TOKEN; from the pull_request_target event:
//      EVENT_ACTION, and for a label event EVENT_LABEL and EVENT_SENDER (who added it)
// in:  the PR head fetched to refs/remotes/pr/head (the workflow does this first)
// out: policy.json (machine-readable), policy.md (the top of the PR comment) and
//      safety-notes.md (warnings, collapsed, for the end of the comment; empty if none)
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { evaluatePolicy, parseMaintainers, slugOf, LIMITS } from './policy-core.js';
import { isScannable, formatBlocks, formatWarns, blockLine, SAFETY_LABEL } from './scan-core.js';
import { SLUG_RE } from '../server/manifest.js';

const repo = process.env.GITHUB_REPOSITORY;
const prNumber = process.env.PR_NUMBER;
const token = process.env.GH_TOKEN;
if (!repo || !prNumber || !token) throw new Error('need GITHUB_REPOSITORY, PR_NUMBER and GH_TOKEN');

async function api(path, { raw = false, allow404 = false, method = 'GET' } = {}) {
  const res = await fetch(`https://api.github.com/repos/${repo}${path}`, {
    method,
    headers: {
      Authorization: `Bearer ${token}`,
      Accept: raw ? 'application/vnd.github.raw' : 'application/vnd.github+json',
      'X-GitHub-Api-Version': '2022-11-28',
    },
  });
  if (allow404 && res.status === 404) return null;
  if (!res.ok) throw new Error(`GitHub API ${method} ${path}: ${res.status} ${await res.text()}`);
  return raw ? res.text() : method === 'GET' ? res.json() : null;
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

// The changed pages and scripts, for the safety checks: plain files only, within
// the size limit (bigger ones fail the policy anyway), read in one git call.
function readChanged() {
  const blobs = new Map(tree.filter(e => e.type === 'blob' && e.mode !== '120000').map(e => [e.path, e]));
  const paths = files
    .filter(f => f.status !== 'removed' && SLUG_RE.test(slugOf(f.filename) ?? '') && isScannable(f.filename))
    .map(f => f.filename)
    .filter(p => blobs.has(p) && blobs.get(p).size <= LIMITS.fileBytes && !/[\x00-\x1f\x7f]/.test(p));
  if (!paths.length) return {};
  const fetched = execFileSync('git', ['rev-parse', 'refs/remotes/pr/head'], { encoding: 'utf8' }).trim();
  if (fetched !== headSha) throw new Error(`the fetched PR head ${fetched} isn't the PR's head ${headSha} (pushed again? the newer run checks it)`);
  const out = execFileSync('git', ['cat-file', '--batch'], {
    input: paths.map(p => `${headSha}:${p}`).join('\n') + '\n',
    maxBuffer: 1024 * 1024 * 1024,
  });
  const contents = {};
  let at = 0;
  for (const p of paths) {
    const nl = out.indexOf(10, at);
    const header = out.toString('utf8', at, nl);
    const m = /^[0-9a-f]+ blob (\d+)$/.exec(header);
    if (!m) throw new Error(`git cat-file: ${header} (${p})`);
    const size = Number(m[1]);
    contents[p] = out.subarray(nl + 1, nl + 1 + size);
    at = nl + 1 + size + 1;
  }
  return contents;
}

// The safety-ok label: a maintainer's OK for what the safety check flagged (policy-core.js).
// It covers the commits they looked at, so a new push (or a reopen, which may bring
// new commits) takes it off and they look again. A change made with GITHUB_TOKEN
// doesn't start another run. Otherwise, find who added it: it counts only from a maintainer.
let safetyLabel = null;
let labelDropped = false;
if (pr.labels.some(l => l.name === SAFETY_LABEL)) {
  const action = process.env.EVENT_ACTION;
  if (action === 'synchronize' || action === 'reopened') {
    await api(`/issues/${prNumber}/labels/${SAFETY_LABEL}`, { method: 'DELETE', allow404: true });
    labelDropped = true;
  } else if (action === 'labeled' && process.env.EVENT_LABEL === SAFETY_LABEL) {
    safetyLabel = { by: process.env.EVENT_SENDER || null };   // this run is for adding it
  } else {
    // the last time it was added
    let by = null;
    for (let page = 1; page <= 30; page++) {
      const events = await api(`/issues/${prNumber}/events?per_page=100&page=${page}`);
      for (const e of events) if (e.event === 'labeled' && e.label?.name === SAFETY_LABEL) by = e.actor?.login ?? null;
      if (events.length < 100) break;
    }
    safetyLabel = { by };
  }
}

// Anyone with push access counts as a maintainer, like the logins in .github/MAINTAINERS.
// (The safety-ok label still counts only from MAINTAINERS: see policy-core.js.)
const perm = await api(`/collaborators/${encodeURIComponent(author)}/permission`, { allow404: true });
const pushAccess = ['admin', 'maintain', 'write'].includes(perm?.role_name) || ['admin', 'write'].includes(perm?.permission);
const maintainers = parseMaintainers(fs.existsSync('.github/MAINTAINERS') ? fs.readFileSync('.github/MAINTAINERS', 'utf8') : '');
const t0 = performance.now();
const contents = readChanged();
// Folders already on main, vibe.yaml or not: this checkout is the base branch.
const baseFolders = [...slugs].filter(s => SLUG_RE.test(s) && fs.existsSync(path.join('library', s)));
const result = evaluatePolicy({ author, maintainers, files, base, head, tree, contents, totalFiles: pr.changed_files, baseFolders, safetyLabel, pushAccess });
const scanned = Object.values(contents);
console.error(`safety checks: ${scanned.length} file(s), ${(scanned.reduce((n, b) => n + b.length, 0) / 1024).toFixed(0)} KB, read and checked in ${(performance.now() - t0).toFixed(0)} ms`);

// For the commit status (the workflow trims it to fit)
const summary = result.ok ? 'Follows the rules'
  : result.blocks.length ? `Safety check: ${blockLine(result.blocks[0])}` : result.errors[0];
fs.writeFileSync('policy.json', JSON.stringify({ ...result, summary, author, headSha, baseSha, draft: pr.draft }, null, 2));

const lines = [];
lines.push(result.ok ? '### ✅ Policy: OK' : '### ❌ Policy: changes needed');
lines.push('');
lines.push(`Author: @${author}${result.maintainer ? ' (maintainer)' : ''} · pieces: ${[...slugs].map(s => `\`${s}\``).join(', ') || 'none'}${result.engine ? ' · touches the engine' : ''}`);
if (result.blocks.length) {
  lines.push('', formatBlocks(result.blocks));
  if (labelDropped) lines.push('', `_A new push took off the \`${SAFETY_LABEL}\` label, which covers only the commits a maintainer looked at._`);
  if (result.errors.length) lines.push('', '#### Also to fix', '');
  else if (result.notes.length) lines.push('');
}
for (const e of result.errors) lines.push(`- ${e}`);
for (const n of result.notes) lines.push(`- _note:_ ${n}`);
fs.writeFileSync('policy.md', lines.join('\n') + '\n');
const notes = formatWarns(result.warns);
fs.writeFileSync('safety-notes.md', notes ? notes + '\n' : '');
console.log(lines.join('\n'));
if (notes) console.log('\n' + notes);
