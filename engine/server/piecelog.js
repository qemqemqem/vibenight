// Recent git history of one piece, for the projector's debug overlay:
// the last few commits that touched library/<slug>/. Read-only. git runs via
// execFile with fixed arguments (no shell), and the slug is checked by the
// caller against the pieces the director knows about.
import { execFile } from 'node:child_process';

const SLUG = /^[a-z0-9][a-z0-9-]*$/;
const CACHE_MS = 30_000;

function git(cwd, args) {
  return new Promise((resolve, reject) => {
    execFile('git', args, { cwd, timeout: 4000, maxBuffer: 256 * 1024, windowsHide: true }, (err, stdout) => {
      if (err) reject(err); else resolve(stdout);
    });
  });
}

// git@github.com:o/r.git or https://github.com/o/r(.git) → https://github.com/o/r
export function githubUrl(remote) {
  const m = String(remote).trim().match(/github\.com[:/]([\w.-]+)\/([\w.-]+?)(?:\.git)?\/?$/);
  return m ? `https://github.com/${m[1]}/${m[2]}` : null;
}

// "Fix the ball (#42)" → [42]
export function prNumbers(subject) {
  return [...String(subject).matchAll(/#(\d{1,6})\b/g)].map(m => Number(m[1]));
}

export function createPieceLog(libraryDir, { limit = 8 } = {}) {
  const cache = new Map();   // slug → { at, value }
  let repo;                  // github URL (or null), looked up once

  return async function pieceLog(slug) {
    if (!SLUG.test(slug)) return { slug, error: 'bad slug' };
    const hit = cache.get(slug);
    if (hit && Date.now() - hit.at < CACHE_MS) return hit.value;
    let value;
    try {
      if (repo === undefined) repo = githubUrl(await git(libraryDir, ['remote', 'get-url', 'origin']).catch(() => ''));
      const out = await git(libraryDir, ['log', `-n${limit}`, '--date=short', '--format=%h%x1f%ad%x1f%an%x1f%s', '--', `${slug}/`]);
      const commits = out.split('\n').filter(Boolean).map(line => {
        const [hash, date, author, subject] = line.split('\x1f');
        return { hash, date, author, subject, prs: prNumbers(subject) };
      });
      value = { slug, repo, commits };
    } catch (e) {
      value = { slug, error: e.code === 'ENOENT' ? 'git is not available on the server' : 'no git history here (not a git checkout?)' };
    }
    cache.set(slug, { at: Date.now(), value });
    return value;
  };
}
