// The forge's keeper: every piece the forge builds goes to GitHub as a pull request,
// so it outlives the server. It goes through the same vibe-gate checks as any PR and
// merges itself; the live clone's next `git reset --hard` then swaps the untracked
// folder for the tracked copy (same bytes). See docs/design/forge-keep-and-alert.md.
//
// - Plain code, no Claude: git and gh in its own clone (.data/forge-git/repo), never
//   the live clone the server runs from.
// - GitHub access is the scribe's fine-grained token for this repo (Contents + Pull
//   requests), handed only to these git and gh calls as GH_TOKEN.
// - A sweep (at start, then every 10 min) opens a PR for any untracked library/wish-*
//   folder in the live clone that doesn't have one yet: a failed push, an expired
//   token or a restart can't lose a piece. It also follows the open PRs, and a PR
//   whose checks fail is reported to the host (onIssue).
// - One job at a time.
import fs from 'node:fs';
import path from 'node:path';
import { execFile } from 'node:child_process';
import { readLineage } from './lineage.js';

const SWEEP_MS = 10 * 60_000;
const PR_RE = /https:\/\/github\.com\/[\w.-]+\/[\w.-]+\/pull\/(\d+)/;

export class Keeper {
  constructor({ dataDir, token, repo = 'qemqemqem/vibenight', remote = null, liveDir, libraryDir, author, log = console.log, run = null, sweepMs = SWEEP_MS, firstSweepMs = 20_000 }) {
    this.dir = path.join(dataDir, 'forge-git');
    this.repoDir = path.join(this.dir, 'repo');
    this.file = path.join(this.dir, 'keeper.json');
    this.token = token;
    this.repo = repo;
    this.remote = remote ?? `https://github.com/${repo}.git`;
    this.liveDir = liveDir;
    this.libraryDir = libraryDir;
    this.author = author;
    this.log = log;
    this.run = run ?? ((cmd, args, opts) => this.exec(cmd, args, opts));   // tests swap in their own
    this.sweepMs = sweepMs;
    this.firstSweepMs = firstSweepMs;
    this.prs = {};          // slug → { url, number, state: 'open' | 'merged' | 'closed' | 'failing' | 'error', error, at }
    this.login = null;
    this.chain = Promise.resolve();
    this.timers = [];
    try { this.prs = JSON.parse(fs.readFileSync(this.file, 'utf8')).prs ?? {}; } catch { /* first run */ }
  }

  start({ onPr = () => {}, onIssue = () => {} } = {}) {
    this.onPr = onPr;
    this.onIssue = onIssue;
    if (this.sweepMs > 0) {
      this.timers.push(setTimeout(() => this.sweep(), this.firstSweepMs));
      this.timers.push(setInterval(() => this.sweep(), this.sweepMs));
    }
  }
  close() { for (const t of this.timers) { clearTimeout(t); clearInterval(t); } }

  status() {
    const counts = {};
    for (const p of Object.values(this.prs)) counts[p.state] = (counts[p.state] ?? 0) + 1;
    return { on: true, repo: this.repo, login: this.login, counts, prs: Object.entries(this.prs).slice(-8).map(([slug, p]) => ({ slug, ...p })) };
  }

  // A piece the forge just built. info: { title, text, ands, wishedBy, base, seconds }
  keep(slug, info = {}) {
    return this.enqueue(() => this.publish(slug, info));
  }

  // Untracked wish-* folders in the live clone without a PR get one; open PRs get followed.
  sweep() {
    return this.enqueue(async () => {
      for (const slug of await this.untracked()) {
        if (!this.prs[slug] || this.prs[slug].state === 'error') await this.publish(slug, this.infoFromFolder(slug));
      }
      await this.follow();
    });
  }

  enqueue(job) {
    this.chain = this.chain.then(job).catch(e => this.problem(`GitHub: ${e.message}`));
    return this.chain;
  }

  // ---- the work -------------------------------------------------------------------------
  async publish(slug, info) {
    try {
      await this.ensureRepo();
      const git = (...a) => this.run('git', ['-C', this.repoDir, ...a]);
      await git('fetch', '--quiet', 'origin', 'main');
      if (await git('cat-file', '-e', `origin/main:library/${slug}/vibe.yaml`).then(() => true, () => false)) {
        return this.set(slug, { ...(this.prs[slug] ?? {}), state: 'merged' });   // already on main
      }
      await git('checkout', '--quiet', '-f', '-B', `forge/${slug}`, 'origin/main');
      await git('clean', '-fdq');
      fs.cpSync(path.join(this.libraryDir, slug), path.join(this.repoDir, 'library', slug), { recursive: true });
      await git('add', `library/${slug}`);
      const title = info.title || slug;
      await git('commit', '--quiet', '-m', `Forge: ${title}${info.wishedBy ? ` (wished by ${info.wishedBy})` : ''}`, '-m', 'Built by the forge at a party and kept by its keeper (engine/server/forge-keeper.js).');
      await git('push', '--quiet', '-f', 'origin', `forge/${slug}`);
      let out;
      try {
        out = await this.run('gh', ['pr', 'create', '--repo', this.repo, '--base', 'main', '--head', `forge/${slug}`, '--title', `Forge: ${title}${info.wishedBy ? `, wished by ${info.wishedBy}` : ''}`, '--body', prBody(slug, info)]);
      } catch (e) {
        if (!/already exists/i.test(e.message)) throw e;
        out = await this.run('gh', ['pr', 'view', `forge/${slug}`, '--repo', this.repo, '--json', 'url', '-q', '.url']);
      }
      const m = String(out).match(PR_RE);
      if (!m) throw new Error(`no PR link in gh's answer: ${String(out).slice(0, 120)}`);
      this.log(`forge keeper: ${slug} → ${m[0]}`);
      this.set(slug, { url: m[0], number: Number(m[1]), state: 'open', at: Date.now() });
    } catch (e) {
      this.set(slug, { ...(this.prs[slug] ?? {}), state: 'error', error: e.message.slice(0, 200), at: Date.now() });
      this.problem(`Couldn't save ${slug} to GitHub: ${e.message.slice(0, 160)}`);
    }
  }

  // Follow open PRs: merged, closed, or failing their checks.
  async follow() {
    for (const [slug, p] of Object.entries(this.prs)) {
      if (!['open', 'failing'].includes(p.state) || !p.number) continue;
      try {
        const v = JSON.parse(await this.run('gh', ['pr', 'view', String(p.number), '--repo', this.repo, '--json', 'state,statusCheckRollup']));
        const failing = (v.statusCheckRollup ?? []).some(c => ['FAILURE', 'ERROR'].includes(c.conclusion ?? c.state));
        const state = v.state === 'MERGED' ? 'merged' : v.state === 'CLOSED' ? 'closed' : failing ? 'failing' : 'open';
        if (state !== p.state) {
          this.set(slug, { ...p, state });
          if (state === 'failing') this.problem(`PR #${p.number} (${slug}) failed its checks: ${p.url}`);
        }
      } catch (e) { this.log(`forge keeper: couldn't check PR #${p.number}: ${e.message}`); }
    }
  }

  async untracked() {
    try {
      const out = await this.run('git', ['-C', this.liveDir, 'status', '--porcelain', '--untracked-files=normal', '--', 'library']);
      return String(out).split('\n').map(l => l.match(/^\?\? library\/(wish-[a-z0-9-]+)\/$/)?.[1]).filter(Boolean)
        .filter(slug => fs.existsSync(path.join(this.libraryDir, slug, 'vibe.yaml')));
    } catch (e) {
      this.log(`forge keeper: can't list untracked pieces in ${this.liveDir}: ${e.message}`);
      return [];
    }
  }

  infoFromFolder(slug) {
    const l = readLineage(this.libraryDir, slug);
    let title = null;
    try { title = fs.readFileSync(path.join(this.libraryDir, slug, 'vibe.yaml'), 'utf8').match(/^title:\s*["']?(.*?)["']?\s*$/m)?.[1] ?? null; } catch { /* no title */ }
    return { title, text: l?.wish ?? '', ands: [], wishedBy: l?.wishedBy || null, base: l?.parent ?? null };
  }

  // A clean clone with push access, and a word to the host if PRs would fail the author check.
  async ensureRepo() {
    if (!fs.existsSync(path.join(this.repoDir, '.git'))) {
      fs.mkdirSync(this.dir, { recursive: true });
      await this.run('git', ['clone', '--quiet', '--filter=blob:none', this.remote, this.repoDir]);
      if (/^https:\/\/github\.com\//.test(this.remote)) await this.run('gh', ['auth', 'setup-git']);   // git push uses GH_TOKEN through gh
      await this.run('git', ['-C', this.repoDir, 'config', 'user.name', 'vibenight forge']);
      await this.run('git', ['-C', this.repoDir, 'config', 'user.email', 'forge@vibenight.invalid']);
    }
    if (!this.login) {
      this.login = String(await this.run('gh', ['api', 'user', '-q', '.login'])).trim();
      if (this.author && this.login !== this.author) {
        this.problem(`The GitHub token belongs to @${this.login}, but forged pieces are signed by @${this.author} (FORGE_AUTHOR): their PRs will fail the author check.`);
      }
    }
  }

  set(slug, pr) {
    this.prs[slug] = pr;
    fs.mkdirSync(this.dir, { recursive: true });
    fs.writeFileSync(this.file, JSON.stringify({ prs: this.prs }, null, 2));
    this.onPr?.(slug, pr);
  }

  problem(text) {
    this.log(`forge keeper: ${text}`);
    this.onIssue?.({ at: Date.now(), text });
  }

  exec(cmd, args, opts = {}) {
    return new Promise((resolve, reject) => {
      execFile(cmd, args, { timeout: 5 * 60_000, maxBuffer: 16 << 20, env: { ...process.env, GH_TOKEN: this.token, GIT_TERMINAL_PROMPT: '0' }, ...opts }, (err, stdout, stderr) => {
        if (err) return reject(new Error(`${cmd} ${args.slice(0, 3).join(' ')}: ${(stderr || err.message).trim().split('\n').at(-1)}`));
        resolve(stdout);
      });
    });
  }
}

function prBody(slug, info) {
  const quote = s => String(s).split('\n').map(l => `> ${l}`).join('\n');
  return [
    'The forge built this piece from a guest\'s wish at a party.',
    '',
    info.text ? quote(info.text) : '',
    ...(info.ands ?? []).map(a => quote(`…${a.text} (${a.byName})`)),
    '',
    info.wishedBy ? `- Wished by: ${info.wishedBy}` : '',
    info.base ? `- A remix of \`${info.base}\`` : '',
    info.seconds ? `- Built in ${Math.round(info.seconds / 60)} min; it passed the forge's own checks.` : '',
    `- Folder: \`library/${slug}/\``,
    '',
    'Opened by the forge\'s keeper so the piece is kept in git. It merges itself once vibe-gate passes.',
  ].filter((l, i, a) => l !== '' || a[i - 1] !== '').join('\n');
}
