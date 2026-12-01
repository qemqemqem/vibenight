// The merge policy for pull requests, as a pure function (tested in engine/test).
//
// Rules:
//  1. Files outside library/ are engine files: only maintainers (.github/MAINTAINERS) may touch them.
//  2. Each library/<slug>/ folder needs a valid vibe.yaml.
//  3. A new piece's author must be the PR author.
//  4. An existing piece may be changed only by its author, its editors, or anyone if editors has "*".
//     Only the author may change `author` or `editors`.
//  5. Size limits; no symlinks or submodules.
//
// Maintainers may do anything, but their engine PRs are not auto-merged.
import { parseManifest, canEdit, SLUG_RE } from '../server/manifest.js';

export const LIMITS = {
  fileBytes: 25 * 1024 * 1024,     // a wasm build or game-engine export fits
  pieceBytes: 60 * 1024 * 1024,
  pieceFiles: 2000,
};

export function slugOf(path) {
  const m = /^library\/([^/]+)\/.+/.exec(path);
  return m ? m[1] : null;
}

export function parseMaintainers(text) {
  return text.split('\n').map(l => l.replace(/#.*/, '').trim().replace(/^@/, '').toLowerCase()).filter(Boolean);
}

/**
 * @param {object} a
 * @param {string} a.author          PR author login
 * @param {string[]} a.maintainers   lowercased logins
 * @param {{filename:string,status:string,previous_filename?:string}[]} a.files  changed files
 * @param {Record<string,string|null>} a.base  vibe.yaml text per slug on the base branch (null = absent)
 * @param {Record<string,string|null>} a.head  vibe.yaml text per slug on the PR head (null = absent)
 * @param {{path:string,mode:string,type:string,size?:number}[]} a.tree  PR head tree (recursive)
 */
export function evaluatePolicy({ author, maintainers, files, base, head, tree }) {
  const errors = [];
  const notes = [];
  const who = author.toLowerCase();
  const maintainer = maintainers.includes(who);
  const slugs = new Set();
  const engineFiles = [];

  for (const f of files) {
    for (const p of [f.filename, f.previous_filename].filter(Boolean)) {
      const slug = slugOf(p);
      if (slug) slugs.add(slug);
      else engineFiles.push(p);
    }
  }
  const engine = engineFiles.length > 0;
  if (engine && !maintainer) {
    errors.push(`This PR changes engine files, which only maintainers can change: ${engineFiles.slice(0, 5).join(', ')}${engineFiles.length > 5 ? ', …' : ''}. Keep your changes inside library/<your-piece>/.`);
  }

  for (const slug of slugs) {
    const where = `library/${slug}/`;
    if (!SLUG_RE.test(slug)) {
      errors.push(`${where}: folder names must be 2–41 lowercase letters, digits or dashes.`);
      continue;
    }
    const before = base[slug] != null ? parseManifest(base[slug]).manifest : null;
    const entries = tree.filter(e => e.path.startsWith(where));
    const deleted = entries.length === 0;

    if (base[slug] != null && !before) notes.push(`${where}: the base branch's vibe.yaml was invalid, so ownership is checked against the new one.`);

    // ownership
    if (before) {
      if (!maintainer && !canEdit(before, who)) {
        errors.push(`${where} belongs to @${before.author}. Only they${before.editors.length ? ' and its editors' : ''} can change it. To remix it, copy it to a new folder with yourself as author.`);
      }
    }

    if (deleted) {
      if (!before && !maintainer) errors.push(`${where}: nothing left in the folder.`);
      continue;
    }

    // manifest
    if (head[slug] == null) {
      errors.push(`${where}: missing vibe.yaml.`);
      continue;
    }
    const parsed = parseManifest(head[slug]);
    for (const e of parsed.errors) errors.push(`${where}vibe.yaml: ${e}`);
    const after = parsed.manifest;
    if (after) {
      if (!before && !maintainer && after.author.toLowerCase() !== who) {
        errors.push(`${where}: a new piece's author must be you (@${author}), not @${after.author}.`);
      }
      if (before && !maintainer && before.author.toLowerCase() !== who) {
        if (after.author.toLowerCase() !== before.author.toLowerCase()) errors.push(`${where}: only @${before.author} can change the author.`);
        if (JSON.stringify(after.editors) !== JSON.stringify(before.editors)) errors.push(`${where}: only @${before.author} can change editors.`);
      }
      if (!entries.some(e => e.path === where + after.entry)) errors.push(`${where}: entry file ${after.entry} not found.`);
      if (after.controller.endsWith('.html') && !entries.some(e => e.path === where + after.controller)) {
        errors.push(`${where}: controller page ${after.controller} not found.`);
      }
    }

    // files
    let total = 0;
    let count = 0;
    for (const e of entries) {
      if (e.type === 'commit' || e.mode === '160000') errors.push(`${e.path}: submodules aren't allowed.`);
      else if (e.mode === '120000') errors.push(`${e.path}: symlinks aren't allowed.`);
      if (e.type !== 'blob') continue;
      count++;
      total += e.size ?? 0;
      if ((e.size ?? 0) > LIMITS.fileBytes) errors.push(`${e.path}: ${mb(e.size)} is over the ${mb(LIMITS.fileBytes)} per-file limit.`);
    }
    if (total > LIMITS.pieceBytes) errors.push(`${where}: ${mb(total)} total is over the ${mb(LIMITS.pieceBytes)} per-piece limit.`);
    if (count > LIMITS.pieceFiles) errors.push(`${where}: ${count} files is over the ${LIMITS.pieceFiles}-file limit.`);
  }

  if (slugs.size === 0 && !engine) errors.push('This PR changes no files.');

  return {
    ok: errors.length === 0,
    errors,
    notes,
    slugs: [...slugs].filter(s => SLUG_RE.test(s) && tree.some(e => e.path.startsWith(`library/${s}/`))),
    engine,
    maintainer,
    autoMerge: errors.length === 0 && !engine,
  };
}

const mb = n => `${(n / 1024 / 1024).toFixed(1)} MB`;
