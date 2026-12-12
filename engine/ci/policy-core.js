// The merge policy for pull requests, as a pure function (tested in engine/test).
//
// Rules:
//  1. Files outside library/ are engine files: only maintainers may touch them. A maintainer is
//     anyone in .github/MAINTAINERS or anyone with push access to the repo (`pushAccess`).
//  2. Each library/<slug>/ folder needs a valid vibe.yaml.
//  3. A new piece's author must be the PR author.
//  4. An existing piece may be changed only by its author, its editors, or anyone if editors has "*".
//     Only the author may change `author` or `editors`. A folder already on main stays
//     its owner's even when its vibe.yaml is invalid or missing (see ownersOf).
//  5. Size limits; no symlinks, submodules or control characters in file names.
//  6. Safety checks on the changed files (engine/ci/scan-core.js): no miners,
//     encoded code run with eval, whole-domain cookies, or password, card,
//     passkey or wallet prompts. A maintainer's `safety-ok` label waives these
//     (and only these): see `safetyLabel` below.
//
// Maintainers may do anything, and their engine PRs auto-merge like pieces once the checks pass.
import YAML from 'yaml';
import { parseManifest, canEdit, SLUG_RE, LOGIN_RE } from '../server/manifest.js';
import { scanFiles, SAFETY_LABEL } from './scan-core.js';

export const LIMITS = {
  fileBytes: 25 * 1024 * 1024,     // a wasm build or game-engine export fits
  pieceBytes: 60 * 1024 * 1024,
  pieceFiles: 2000,
};

export function slugOf(path) {
  const m = /^library\/([^/]+)\/.+/.exec(path);
  return m ? m[1] : null;
}

// Who owns a piece on the base branch: { author, editors }, or null if nobody can be
// read. A valid vibe.yaml says. An invalid one is read leniently (just the author
// and editors lines), so a broken vibe.yaml never puts a piece up for grabs.
export function ownersOf(text) {
  if (text == null) return null;
  const strict = parseManifest(text).manifest;
  if (strict) return { author: strict.author, editors: strict.editors };
  let raw = null;
  try { raw = YAML.parse(text); } catch { /* not YAML at all: try the lines below */ }
  if (!raw || typeof raw !== 'object') {
    raw = {
      author: /^author:\s*["']?([^\s"'#]+)/m.exec(text)?.[1],
      editors: /^editors:\s*\[([^\]\n]*)\]/m.exec(text)?.[1].split(',').map(e => e.trim().replace(/^["']|["']$/g, '')).filter(Boolean),
    };
  }
  const author = typeof raw.author === 'string' && LOGIN_RE.test(raw.author) ? raw.author : null;
  if (!author) return null;
  const editors = raw.editors === 'anyone' || raw.editors === '*' ? ['*']
    : Array.isArray(raw.editors) ? raw.editors.filter(e => e === '*' || (typeof e === 'string' && LOGIN_RE.test(e))) : [];
  return { author, editors };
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
 * @param {string[]} [a.baseFolders]  slugs whose folder exists on the base branch, vibe.yaml or not
 * @param {Record<string,string|null>} a.head  vibe.yaml text per slug on the PR head (null = absent)
 * @param {{path:string,mode:string,type:string,size?:number}[]} a.tree  PR head tree (recursive)
 * @param {Record<string,string|Buffer>} [a.contents]  changed pages and scripts at the PR head, for the safety checks
 * @param {number} [a.totalFiles]  how many files the PR changes (GitHub lists at most 3000)
 * @param {boolean} [a.pushAccess]  the author can push to the repo (write, maintain or admin): a maintainer
 * @param {{by:string|null}|null} [a.safetyLabel]  the PR has the safety-ok label, added by `by`
 * @returns {{ok:boolean, errors:string[], notes:string[], blocks:object[], warns:object[], approvedBy:string|null,
 *            slugs:string[], engine:boolean, maintainer:boolean, autoMerge:boolean}}
 *   errors: rule breaks, as sentences; blocks: safety findings that fail the PR; warns: ones that don't
 */
export function evaluatePolicy({ author, maintainers, files, base, head, tree, contents = {}, totalFiles, baseFolders = [], safetyLabel = null, pushAccess = false }) {
  const errors = [];
  const notes = [];
  if (totalFiles != null && totalFiles > files.length) {
    // files GitHub didn't list can't be checked, so they could be anything
    errors.push(`This PR changes ${totalFiles} files, but only ${files.length} could be listed to check. Split it into smaller PRs.`);
  }
  const who = author.toLowerCase();
  const maintainer = maintainers.includes(who) || pushAccess;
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
    const loose = engineFiles.find(p => /^library\/[^/]+$/.test(p));
    errors.push(`This PR changes engine files (anything outside library/<your-piece>/), which only maintainers (anyone with push access) can change: ${engineFiles.slice(0, 5).join(', ')}${engineFiles.length > 5 ? ', …' : ''}. ` +
      (loose ? `Each piece lives in its own folder: move ${loose} into library/<your-piece>/. ` : '') +
      'Take the other changes out of your branch and push again: `git rm --cached <file>` for a file you added, ' +
      '`git checkout upstream/main -- <file>` for one you changed or deleted (`origin/main` if you cloned this repo rather than a fork). ' +
      'Or ask for edit access (the link on the phone) and push again: with push access, engine changes are welcome. ' +
      'Ideas for the engine are welcome as an issue too.');
  }

  for (const slug of slugs) {
    const where = `library/${slug}/`;
    if (!SLUG_RE.test(slug)) {
      const fix = slug.toLowerCase().replace(/[^a-z0-9-]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 41);
      errors.push(`${where}: folder names must be 2–41 lowercase letters, digits or dashes${SLUG_RE.test(fix) ? `: try library/${fix}/` : ''}.`);
      continue;
    }
    const existed = base[slug] != null || baseFolders.includes(slug);
    const before = ownersOf(base[slug]);
    const entries = tree.filter(e => e.path.startsWith(where));
    const deleted = entries.length === 0;

    if (before && !parseManifest(base[slug]).manifest) notes.push(`${where}: main's vibe.yaml is invalid, so its owner is read from its author and editors lines (@${before.author}).`);

    // ownership
    if (existed && !maintainer) {
      if (!before) {
        errors.push(`${where} is already on main, but its vibe.yaml doesn't say who owns it, so only a maintainer can change it. Put your piece in a new folder, or ask a maintainer in a comment.`);
      } else if (!canEdit(before, who)) {
        errors.push(`${where} belongs to @${before.author}. Only they${before.editors.length ? ' and its editors' : ''} can change it. To remix it, copy it to a new folder with yourself as author, or ask @${before.author} to add you under \`editors:\` in its vibe.yaml.`);
      }
    }

    if (deleted) {
      if (!existed && !maintainer) errors.push(`${where}: nothing left in the folder.`);
      continue;
    }

    // manifest
    if (head[slug] == null) {
      errors.push(`${where}: missing vibe.yaml. Every piece needs one: \`npm run new -- ${slug}\` makes a starter, and AGENTS.md lists the fields.`);
      continue;
    }
    const parsed = parseManifest(head[slug]);
    for (const e of parsed.errors) errors.push(`${where}vibe.yaml: ${e}`);
    const after = parsed.manifest;
    if (after) {
      if (!existed && !maintainer && after.author.toLowerCase() !== who) {
        const was = after.author === 'your-github-login' ? "the starter's placeholder" : `@${after.author}`;
        errors.push(`${where}vibe.yaml: set \`author: ${author}\`. A new piece's author must be you, the GitHub account opening this PR (@${author}), not ${was}. ` +
          'Change that line, commit and push again. Making it with a friend? Put yourself as author and them under `editors:`.');
      }
      if (before && !maintainer && before.author.toLowerCase() !== who) {
        if (after.author.toLowerCase() !== before.author.toLowerCase()) errors.push(`${where}: only @${before.author} can change the author.`);
        if (JSON.stringify(after.editors) !== JSON.stringify(before.editors)) errors.push(`${where}: only @${before.author} can change editors.`);
      }
      if (!entries.some(e => e.path === where + after.entry)) errors.push(`${where}: entry file ${after.entry} not found. Add it, or point \`entry:\` in vibe.yaml at your page.`);
      if (after.controller.endsWith('.html') && !entries.some(e => e.path === where + after.controller)) {
        errors.push(`${where}: controller page ${after.controller} not found. Add it, or fix \`controller:\` in vibe.yaml.`);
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

  // safety checks on what the PR adds or changes inside pieces
  const changed = files.filter(f => f.status !== 'removed' && SLUG_RE.test(slugOf(f.filename) ?? ''));
  for (const f of changed) {
    if (/[\x00-\x1f\x7f]/.test(f.filename)) errors.push(`${JSON.stringify(f.filename)}: file names can't contain control characters (like a line break), which can hide what a file is. Rename it.`);
  }
  const scan = scanFiles(changed.map(f => ({ path: f.filename, data: contents[f.filename] })));

  // The safety-ok label is a maintainer saying the safety check got it wrong. Only
  // people with triage or write access can label a PR, and the label counts only if
  // whoever added it is in .github/MAINTAINERS, since collaborators with push access
  // can label too. It turns safety blocks into warnings and nothing else: the rules
  // above (engine files, authorship, limits, symlinks) still apply. policy.js takes
  // the label off when new commits arrive, so it covers only what was looked at.
  const approvedBy = safetyLabel && maintainers.includes(safetyLabel.by?.toLowerCase()) ? safetyLabel.by : null;
  if (safetyLabel && !approvedBy) {
    notes.push(`The \`${SAFETY_LABEL}\` label was added by ${safetyLabel.by ?? 'someone'}, who isn't in .github/MAINTAINERS, so it doesn't approve anything.`);
  }
  if (approvedBy && scan.blocks.length) {
    notes.push(`The safety check's findings were approved by ${approvedBy}, a maintainer, with the \`${SAFETY_LABEL}\` label. They're listed at the end.`);
  }
  const blocks = approvedBy ? [] : scan.blocks;
  const warns = approvedBy ? [...scan.blocks.map(f => ({ ...f, level: 'warn', approved: true })), ...scan.warns] : scan.warns;

  const ok = errors.length === 0 && blocks.length === 0;
  return {
    ok,
    errors,
    notes,
    blocks,
    warns,
    approvedBy,
    slugs: [...slugs].filter(s => SLUG_RE.test(s) && tree.some(e => e.path.startsWith(`library/${s}/`))),
    engine,
    maintainer,
    autoMerge: ok,
  };
}

const mb = n => `${(n / 1024 / 1024).toFixed(1)} MB`;
