// The keeper: each forged piece becomes a PR, so it outlives the server. Real git
// against a local bare "GitHub"; gh is a stub that records what it was asked.
import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { Keeper } from '../server/forge-keeper.js';

process.env.GIT_CONFIG_GLOBAL = '/dev/null';   // no hooks or signing from whoever runs the tests
process.env.GIT_CONFIG_NOSYSTEM = '1';
const git = (cwd, ...a) => execFileSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@t', '-c', 'init.defaultBranch=main', ...a], { cwd, encoding: 'utf8' });

function piece(dir, slug, title, lineage = null) {
  fs.mkdirSync(path.join(dir, slug), { recursive: true });
  fs.writeFileSync(path.join(dir, slug, 'vibe.yaml'), `title: ${title}\nauthor: tester\ndescription: A test.\n`);
  fs.writeFileSync(path.join(dir, slug, 'index.html'), '<!doctype html><p>hi</p>');
  if (lineage) fs.writeFileSync(path.join(dir, slug, 'lineage.json'), JSON.stringify(lineage));
}

// origin (a bare repo standing in for GitHub), the server's live clone, and a keeper with a stub gh
function world({ login = 'tester' } = {}) {
  const top = fs.mkdtempSync(path.join(os.tmpdir(), 'vn-keeper-'));
  after(() => fs.rmSync(top, { recursive: true, force: true }));
  const seed = path.join(top, 'seed');
  fs.mkdirSync(path.join(seed, 'library'), { recursive: true });
  git(seed, 'init', '-q');
  piece(path.join(seed, 'library'), 'old-piece', 'Old piece');
  git(seed, 'add', '.');
  git(seed, 'commit', '-qm', 'seed');
  const origin = path.join(top, 'origin.git');
  git(top, 'clone', '-q', '--bare', seed, origin);
  const live = path.join(top, 'live');
  git(top, 'clone', '-q', origin, live);
  const libraryDir = path.join(live, 'library');

  const gh = { calls: [], prs: new Map(), next: 41, create: null };
  const issues = [];
  const prs = {};
  let k;
  k = new Keeper({
    dataDir: path.join(top, 'data'), token: 'test-token', remote: origin, liveDir: live, libraryDir, author: 'tester',
    log: () => {}, sweepMs: 0,
    run: (cmd, args, opts) => (cmd === 'gh' ? stubGh(gh, args, login) : k.exec(cmd, args, opts)),
  });
  k.start({ onPr: (slug, pr) => { prs[slug] = pr; }, onIssue: i => issues.push(i.text) });
  after(() => k.close());
  return { k, gh, issues, prs, origin, live, libraryDir, seed };
}

async function stubGh(gh, args, login) {
  gh.calls.push(args);
  if (args[0] === 'api' && args[1] === 'user') return `${login}\n`;
  if (args[0] === 'pr' && args[1] === 'create') {
    if (gh.create) return gh.create(args);
    const n = gh.next++;
    gh.prs.set(n, { state: 'OPEN', statusCheckRollup: [] });
    return `https://github.com/qemqemqem/vibenight/pull/${n}\n`;
  }
  if (args[0] === 'pr' && args[1] === 'view' && args.includes('state,statusCheckRollup')) return JSON.stringify(gh.prs.get(Number(args[2])));
  if (args[0] === 'pr' && args[1] === 'view') return 'https://github.com/qemqemqem/vibenight/pull/7\n';
  throw new Error(`unexpected gh ${args.join(' ')}`);
}
const arg = (args, flag) => args[args.indexOf(flag) + 1];

test('a built piece is pushed to its own branch and opened as a PR', async () => {
  const { k, gh, prs, origin, libraryDir, issues } = world();
  piece(libraryDir, 'wish-jelly', 'Jelly Disco');
  await k.keep('wish-jelly', { title: 'Jelly Disco', text: 'jellyfish that dance', wishedBy: 'Ada & Bo', ands: [{ byName: 'Bo', text: 'and they glow' }], seconds: 700 });

  assert.deepEqual(issues, []);
  assert.equal(git(origin, 'show', 'forge/wish-jelly:library/wish-jelly/vibe.yaml').split('\n')[0], 'title: Jelly Disco');
  assert.equal(git(origin, 'log', '-1', '--format=%s', 'forge/wish-jelly'), 'Forge: Jelly Disco (wished by Ada & Bo)\n');
  const files = git(origin, 'diff', '--name-only', 'main', 'forge/wish-jelly').trim().split('\n');
  assert.deepEqual(files, ['library/wish-jelly/index.html', 'library/wish-jelly/vibe.yaml'], 'only the piece, nothing else');

  const create = gh.calls.find(a => a[1] === 'create');
  assert.equal(arg(create, '--head'), 'forge/wish-jelly');
  assert.equal(arg(create, '--base'), 'main');
  assert.equal(arg(create, '--title'), 'Forge: Jelly Disco, wished by Ada & Bo');
  assert.match(arg(create, '--body'), /> jellyfish that dance\n> …and they glow \(Bo\)/);
  assert.deepEqual({ ...prs['wish-jelly'], at: 0 }, { url: 'https://github.com/qemqemqem/vibenight/pull/41', number: 41, state: 'open', at: 0 });
  assert.equal(k.status().counts.open, 1);
});

test('the sweep keeps any untracked wish folder, skipping pieces already on main and ones it has kept', async () => {
  const { k, gh, origin, libraryDir, seed } = world();
  piece(libraryDir, 'wish-swept', 'Swept Up', { wish: 'a lost piece', wishedBy: 'Cy', parent: 'old-piece' });
  piece(libraryDir, 'wish-merged', 'Merged Already');
  piece(libraryDir, 'not-a-wish', 'Hand-made');
  // wish-merged reached main by another road
  piece(path.join(seed, 'library'), 'wish-merged', 'Merged Already');
  git(seed, 'add', '.');
  git(seed, 'commit', '-qm', 'merged elsewhere');
  git(seed, 'push', '-q', origin, 'HEAD:main');

  await k.sweep();
  const created = gh.calls.filter(a => a[1] === 'create').map(a => arg(a, '--head'));
  assert.deepEqual(created, ['forge/wish-swept']);
  const body = arg(gh.calls.find(a => a[1] === 'create'), '--body');
  assert.match(body, /> a lost piece/);
  assert.match(body, /Wished by: Cy/);
  assert.match(body, /A remix of `old-piece`/);
  assert.equal(k.prs['wish-merged'].state, 'merged');

  await k.sweep();
  assert.equal(gh.calls.filter(a => a[1] === 'create').length, 1, 'no second PR for the same piece');
});

test('open PRs are followed: merged, or failing their checks (which the host hears about)', async () => {
  const { k, gh, libraryDir, issues } = world();
  piece(libraryDir, 'wish-a', 'A');
  piece(libraryDir, 'wish-b', 'B');
  await k.keep('wish-a', { title: 'A' });
  await k.keep('wish-b', { title: 'B' });
  gh.prs.set(41, { state: 'MERGED', statusCheckRollup: [] });
  gh.prs.set(42, { state: 'OPEN', statusCheckRollup: [{ context: 'vibenight/smoke', state: 'FAILURE' }] });
  await k.sweep();
  assert.equal(k.prs['wish-a'].state, 'merged');
  assert.equal(k.prs['wish-b'].state, 'failing');
  assert.equal(issues.length, 1);
  assert.match(issues[0], /PR #42 \(wish-b\) failed its checks/);
});

test('an existing PR for the branch is reused, not duplicated', async () => {
  const { k, gh, libraryDir } = world();
  piece(libraryDir, 'wish-again', 'Again');
  gh.create = () => { throw new Error('gh pr create: a pull request for branch "forge/wish-again" already exists'); };
  await k.keep('wish-again', { title: 'Again' });
  assert.equal(k.prs['wish-again'].number, 7);
  assert.equal(k.prs['wish-again'].state, 'open');
});

test('a failure is reported, remembered, and retried by the next sweep', async () => {
  const { k, gh, libraryDir, issues, live } = world();
  piece(libraryDir, 'wish-retry', 'Retry Me');
  gh.create = () => { throw new Error('gh pr create: HTTP 401: Bad credentials'); };
  await k.keep('wish-retry', { title: 'Retry Me' });
  assert.equal(k.prs['wish-retry'].state, 'error');
  assert.match(issues.at(-1), /Couldn't save wish-retry to GitHub: .*Bad credentials/);

  gh.create = null;
  assert.match(git(live, 'status', '--porcelain', '--', 'library'), /\?\? library\/wish-retry\//);
  await k.sweep();
  assert.equal(k.prs['wish-retry'].state, 'open');
});

test("a token that isn't the forge's author is flagged: its PRs would fail the author check", async () => {
  const { k, libraryDir, issues } = world({ login: 'someone-else' });
  piece(libraryDir, 'wish-who', 'Who');
  await k.keep('wish-who', { title: 'Who' });
  assert.match(issues[0], /belongs to @someone-else, but forged pieces are signed by @tester/);
});

test('what the keeper knows survives a restart', async () => {
  const { k, libraryDir } = world();
  piece(libraryDir, 'wish-kept', 'Kept');
  await k.keep('wish-kept', { title: 'Kept' });
  const again = new Keeper({ dataDir: path.dirname(k.dir), token: 'x', liveDir: '.', libraryDir, sweepMs: 0, log: () => {} });
  assert.equal(again.prs['wish-kept'].number, 41);
});
