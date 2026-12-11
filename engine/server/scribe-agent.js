// The scribe's agent: each finished transcript goes to a headless Claude Code
// (Opus) that picks out the changes the host asked for and spins off subagents,
// each of which opens a pull request. Library PRs that pass CI merge themselves
// (vibe-gate); engine PRs wait for a maintainer.
//
// - Runs in its own clone (.data/scribe/repo), never the live clone the server
//   runs from. Each subagent works in a git worktree under .data/scribe/work.
// - GitHub access is a fine-grained token for this one repo (SCRIBE_GITHUB_TOKEN),
//   handed only to this child process as GH_TOKEN.
// - One run at a time; transcripts that arrive meanwhile queue up.
// - The agent has full tools (Bash included) as the unprivileged service user.
//   Only the admin key can start it (see scribe.js), and the host is trusted.
import fs from 'node:fs';
import path from 'node:path';
import { spawn, execFile } from 'node:child_process';

const RUN_TIMEOUT_MS = 60 * 60_000;
const KEEP_RUNS = 30;
const PR_RE = /https:\/\/github\.com\/[\w.-]+\/[\w.-]+\/pull\/\d+/g;

export class ScribeAgent {
  constructor({ dataDir, token, repo = 'qemqemqem/vibenight', model = 'claude-opus-5-5', claude = 'claude', log = console.log, runner = null }) {
    this.dir = path.join(dataDir, 'scribe');
    this.repoDir = path.join(this.dir, 'repo');
    this.token = token;
    this.repo = repo;
    this.model = model;
    this.claude = claude;
    this.log = log;
    this.runner = runner ?? (run => this.runClaude(run));   // tests swap in their own
    this.runsFile = path.join(this.dir, 'runs.json');
    this.runs = [];
    try { this.runs = JSON.parse(fs.readFileSync(this.runsFile, 'utf8')); } catch { /* first run */ }
    // a run that was going when the server stopped won't finish now
    for (const r of this.runs) if (r.status === 'running' || r.status === 'queued') { r.status = 'failed'; r.error = 'the server restarted'; }
    this.chain = Promise.resolve();
  }

  enqueue({ session, transcript }) {
    const run = { id: session, status: 'queued', queuedAt: Date.now(), transcript, activity: '', prs: [], summary: '' };
    this.runs.push(run);
    this.runs = this.runs.slice(-KEEP_RUNS);
    this.save();
    this.chain = this.chain.then(() => this.execute(run));
    return run;
  }

  async execute(run) {
    run.status = 'running';
    run.startedAt = Date.now();
    this.save();
    try {
      await this.runner(run);
      run.status = 'done';
    } catch (e) {
      run.status = 'failed';
      run.error = e.message;
      this.log(`scribe agent: run ${run.id} failed: ${e.message}`);
    }
    run.endedAt = Date.now();
    this.save();
  }

  // What happened in this event, for the page: tool calls become an activity line,
  // and any PR link anywhere in the stream is collected.
  onEvent(run, ev) {
    for (const url of JSON.stringify(ev).match(PR_RE) ?? []) if (!run.prs.includes(url)) run.prs.push(url);
    if (ev.type === 'result') run.summary = String(ev.result ?? '').slice(0, 4000);
    if (ev.type !== 'assistant') return;
    for (const c of ev.message?.content ?? []) {
      if (c.type !== 'tool_use') continue;
      const i = c.input ?? {};
      const what = c.name === 'Bash' ? i.description || i.command
        : c.name === 'Agent' || c.name === 'Task' ? `subagent: ${i.description ?? ''}`
        : `${c.name} ${path.basename(String(i.file_path ?? i.path ?? i.pattern ?? ''))}`;
      run.activity = String(what ?? c.name).replace(/\s+/g, ' ').slice(0, 140);
    }
  }

  status() {
    return {
      enabled: !!this.token,
      runs: this.runs.slice(-10).reverse().map(({ transcript, ...r }) => ({ ...r, transcript: transcript.slice(0, 600) })),
    };
  }

  save() {
    fs.mkdirSync(this.dir, { recursive: true });
    fs.writeFileSync(this.runsFile, JSON.stringify(this.runs, null, 1));
  }

  git(...args) { return this.exec('git', args, { cwd: this.repoDir }); }

  exec(cmd, args, opts = {}) {
    return new Promise((resolve, reject) => {
      execFile(cmd, args, { timeout: 10 * 60_000, maxBuffer: 16 << 20, env: { ...process.env, GH_TOKEN: this.token }, ...opts }, (err, stdout, stderr) => {
        if (err) reject(new Error(`${cmd} ${args[0]}: ${(stderr || err.message).trim().split('\n').at(-1)}`));
        else resolve(stdout.trim());
      });
    });
  }

  // A clean checkout of the latest main, with node_modules and git push access.
  async prepare() {
    if (!this.token) throw new Error('no SCRIBE_GITHUB_TOKEN on the server');
    fs.mkdirSync(this.dir, { recursive: true });
    if (!fs.existsSync(path.join(this.repoDir, '.git'))) {
      await this.exec('git', ['clone', `https://github.com/${this.repo}.git`, this.repoDir], { cwd: this.dir });
      await this.exec('gh', ['auth', 'setup-git']);   // git push uses GH_TOKEN through gh
      await this.git('config', 'user.name', 'vibenight scribe');
      await this.git('config', 'user.email', 'scribe@vibenight.invalid');
    }
    await this.git('fetch', '--prune', 'origin');
    await this.git('checkout', '-f', '-B', 'main', 'origin/main');
    await this.git('clean', '-fdx', '-e', 'node_modules');
    await this.git('worktree', 'prune');
    const lock = fs.readFileSync(path.join(this.repoDir, 'package-lock.json'), 'utf8');
    const stamp = path.join(this.dir, 'npm-installed');
    if (!fs.existsSync(stamp) || fs.readFileSync(stamp, 'utf8') !== lock) {
      await this.exec('npm', ['ci', '--no-audit', '--no-fund'], { cwd: this.repoDir });
      fs.writeFileSync(stamp, lock);
    }
    this.login ??= await this.exec('gh', ['api', 'user', '-q', '.login']);
  }

  async runClaude(run) {
    run.activity = 'getting the latest main';
    await this.prepare();
    const recent = this.runs.filter(r => r !== run && r.status === 'done').slice(-5)
      .map(r => `- ${r.id}: ${r.prs.join(' ') || 'no PRs'}\n  ${r.summary.replace(/\s+/g, ' ').slice(0, 300)}`).join('\n');
    const prompt = agentPrompt({ run, login: this.login, repo: this.repo, repoDir: this.repoDir, workDir: path.join(this.dir, 'work'), recent });
    const logFile = path.join(this.dir, 'logs', `${run.id}.jsonl`);
    fs.mkdirSync(path.dirname(logFile), { recursive: true });
    const args = ['-p', '--model', this.model, '--output-format', 'stream-json', '--verbose',
      '--permission-mode', 'bypassPermissions', '--strict-mcp-config', '--max-turns', '400'];
    await new Promise((resolve, reject) => {
      const child = spawn(this.claude, args, { cwd: this.repoDir, stdio: ['pipe', 'pipe', 'pipe'], env: { ...process.env, GH_TOKEN: this.token } });
      child.stdin.on('error', () => {});
      child.stdin.end(prompt);
      const killer = setTimeout(() => { child.kill(); reject(new Error('the agent took over an hour')); }, RUN_TIMEOUT_MS);
      let buf = '', errText = '';
      child.stdout.on('data', chunk => {
        fs.appendFileSync(logFile, chunk);
        buf += chunk;
        let i;
        while ((i = buf.indexOf('\n')) >= 0) {
          const line = buf.slice(0, i).trim(); buf = buf.slice(i + 1);
          if (!line) continue;
          try { this.onEvent(run, JSON.parse(line)); } catch { /* not JSON */ }
        }
      });
      child.stderr.on('data', c => { errText = (errText + c).slice(-2000); });
      child.on('error', e => { clearTimeout(killer); reject(new Error(`couldn't start Claude Code: ${e.message}`)); });
      child.on('close', code => {
        clearTimeout(killer);
        if (code === 0) resolve();
        else reject(new Error(`Claude Code exited with ${code}: ${errText.trim().split('\n').at(-1) ?? ''}`));
      });
    });
  }
}

export function agentPrompt({ run, login, repo, repoDir, workDir, recent }) {
  return `You are the vibenight scribe. The host of a vibenight party spoke out loud, and this is the speech-to-text transcript of what they said (session ${run.id}). Speech recognition makes mistakes, and some of it may be chatter that isn't meant for you.

<transcript>
${run.transcript}
</transcript>

Your job: find the concrete changes to vibenight that the host asked for, and get each one made as a pull request on ${repo}.

You are in a clean checkout of main (the current directory). Read AGENTS.md first: it explains pieces (library/<slug>/), the SDK, vibe.yaml and CI.

1. Work out the list of requested changes. Merge requests that are really one change. If nothing in the transcript asks for a change, say so and stop: don't invent work.
2. For each change, start a subagent with the Agent tool. Run at most 2 subagents at a time: this is a small server (2 GB of memory) that is also running the party. Give each subagent everything it needs, as it sees nothing else:
   - the exact transcript lines that asked for the change, and what you understood them to mean;
   - to make its own worktree: \`git worktree add ${workDir}/<branch-name> -b scribe/<short-topic> origin/main\` (run from ${repoDir}), and to work only there;
   - to read AGENTS.md;
   - for a piece: change only library/<slug>/, with \`author: ${login}\` in a new piece's vibe.yaml, and run \`npm run check -- <slug>\` until it passes;
   - for engine code (anything outside library/): run \`npm test\` until it passes; the PR will wait for a maintainer to merge it, so say what to check in its description;
   - to commit only its own files (\`git add <paths>\`, never \`git add -A\`), \`git push -u origin <branch>\`, and open the PR with \`gh pr create --repo ${repo} --base main --title "..." --body "..."\`. The body quotes the transcript lines it came from and ends with "Made by the vibenight scribe from a spoken request.";
   - to reply with the PR URL, or with why it couldn't finish.
3. Never push to main, never merge a PR, and don't touch files outside the worktrees and this checkout.
4. Finish with a short summary: one line per change, with its PR URL or what went wrong.

Recent scribe runs, so you don't redo work already in a PR:
${recent || '(none)'}
`;
}
