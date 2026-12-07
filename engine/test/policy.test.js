import { test } from 'node:test';
import assert from 'node:assert/strict';
import { evaluatePolicy, parseMaintainers } from '../ci/policy-core.js';

const yaml = (author, extra = '') => `title: T\nauthor: ${author}\ndescription: D\n${extra}`;
const blob = (path, size = 100) => ({ path, mode: '100644', type: 'blob', size });

function run(over) {
  return evaluatePolicy({
    author: 'alice',
    maintainers: ['boss'],
    files: [{ filename: 'library/ants/index.html', status: 'added' }, { filename: 'library/ants/vibe.yaml', status: 'added' }],
    base: { ants: null },
    head: { ants: yaml('alice') },
    tree: [blob('library/ants/index.html'), blob('library/ants/vibe.yaml')],
    ...over,
  });
}

test('a new piece by its author passes and auto-merges', () => {
  const r = run({});
  assert.deepEqual(r.errors, []);
  assert.ok(r.autoMerge);
  assert.deepEqual(r.slugs, ['ants']);
});

test('a new piece must name the PR author, and the error says what to write', () => {
  const r = run({ head: { ants: yaml('bob') } });
  assert.ok(!r.ok);
  assert.match(r.errors[0], /^library\/ants\/vibe\.yaml: set `author: alice`/);
  assert.match(r.errors[0], /not @bob/);
  const placeholder = run({ head: { ants: yaml('your-github-login') } });
  assert.match(placeholder.errors[0], /set `author: alice`.*not the starter's placeholder/);
});

test('the author check ignores case', () => {
  assert.ok(run({ author: 'Alice' }).ok);
});

test('engine changes are refused for non-maintainers', () => {
  const r = run({ files: [{ filename: 'engine/server/hub.js', status: 'modified' }] });
  assert.ok(!r.ok);
  assert.match(r.errors[0], /engine files/);
  assert.match(r.errors[0], /git checkout upstream\/main -- <file>/);
});

test('a file loose in library/ is told to move into a folder', () => {
  const r = run({ files: [{ filename: 'library/ants.html', status: 'added' }], base: {}, head: {}, tree: [] });
  assert.ok(!r.ok);
  assert.match(r.errors[0], /move library\/ants\.html into library\/<your-piece>\//);
});

test('maintainers may change the engine, but it does not auto-merge', () => {
  const r = run({ author: 'Boss', files: [{ filename: 'engine/server/hub.js', status: 'modified' }], base: {}, head: {} });
  assert.ok(r.ok);
  assert.ok(r.engine);
  assert.ok(!r.autoMerge);
});

test('only the owner can edit an existing piece', () => {
  const r = run({ author: 'mallory', base: { ants: yaml('alice') }, head: { ants: yaml('alice') } });
  assert.ok(r.errors.some(e => e.includes('belongs to @alice')));
});

test('editors may edit but not change ownership', () => {
  const base = { ants: yaml('alice', 'editors: [bob]\n') };
  assert.ok(run({ author: 'bob', base, head: base }).ok);
  const r = run({ author: 'bob', base, head: { ants: yaml('bob', 'editors: [bob]\n') } });
  assert.ok(r.errors.some(e => e.includes('only @alice can change the author')));
});

test('editors: ["*"] opens a piece to everyone', () => {
  const base = { ants: yaml('alice', 'editors: ["*"]\n') };
  assert.ok(run({ author: 'anyone', base, head: base }).ok);
});

test('invalid vibe.yaml fails with the reason', () => {
  const r = run({ head: { ants: 'title: T\nauthor: alice\n' } });
  assert.ok(r.errors.some(e => e.includes('description is required')));
});

test('missing entry file fails', () => {
  const r = run({ tree: [blob('library/ants/vibe.yaml')] });
  assert.ok(r.errors.some(e => e.includes('entry file index.html not found')));
});

test('big files, symlinks and submodules fail', () => {
  const r = run({
    tree: [
      blob('library/ants/index.html'), blob('library/ants/vibe.yaml'),
      blob('library/ants/huge.bin', 26 * 1024 * 1024),
      { path: 'library/ants/link', mode: '120000', type: 'blob', size: 10 },
      { path: 'library/ants/sub', mode: '160000', type: 'commit' },
    ],
  });
  assert.ok(r.errors.some(e => e.includes('per-file limit')));
  assert.ok(r.errors.some(e => e.includes('symlinks')));
  assert.ok(r.errors.some(e => e.includes('submodules')));
});

test('bad folder names fail', () => {
  const r = run({ files: [{ filename: 'library/My_Piece/index.html', status: 'added' }], head: {}, tree: [] });
  assert.ok(r.errors.some(e => e.includes('folder names') && e.includes('try library/my-piece/')));
});

test('owner can delete their piece; others cannot', () => {
  const files = [{ filename: 'library/ants/index.html', status: 'removed' }];
  const base = { ants: yaml('alice') };
  assert.ok(run({ files, base, head: { ants: null }, tree: [] }).ok);
  assert.ok(!run({ author: 'bob', files, base, head: { ants: null }, tree: [] }).ok);
});

test('renames out of someone else\'s piece count against it', () => {
  const r = run({
    author: 'bob',
    files: [{ filename: 'library/mine/x.js', previous_filename: 'library/ants/x.js', status: 'renamed' }],
    base: { ants: yaml('alice'), mine: null },
    head: { ants: yaml('alice'), mine: yaml('bob') },
    tree: [blob('library/ants/index.html'), blob('library/ants/vibe.yaml'), blob('library/mine/x.js'), blob('library/mine/vibe.yaml'), blob('library/mine/index.html')],
  });
  assert.ok(r.errors.some(e => e.includes('belongs to @alice')));
});

test('MAINTAINERS parsing ignores comments and @', () => {
  assert.deepEqual(parseMaintainers('# who\n@QemQemQem\nfriend # deputy\n\n'), ['qemqemqem', 'friend']);
});

test('safety checks: a miner in a changed file fails, with where, what and how to appeal', () => {
  const r = run({ contents: { 'library/ants/index.html': '<script>\nconst pool = "stratum+tcp://pool.example:3333";\n</script>' } });
  assert.ok(!r.ok && !r.autoMerge);
  assert.ok(r.errors.some(e => e.startsWith('`library/ants/index.html:2` looks like a cryptocurrency miner')));
  assert.ok(r.notes.some(n => n.includes('a maintainer can merge it by hand')));
});

test('safety checks: warnings are notes and do not block', () => {
  const r = run({ contents: { 'library/ants/index.html': '<script>navigator.serviceWorker.register("sw.js")</script>' } });
  assert.ok(r.ok && r.autoMerge);
  assert.ok(r.notes.some(n => n.includes('service worker')));
  assert.ok(!r.notes.some(n => n.includes('merge it by hand')));
});

test('safety checks: removed files and engine files are not scanned', () => {
  const bad = 'eval(atob("YWxlcnQoMSk="))';
  const removed = run({
    files: [{ filename: 'library/ants/old.js', status: 'removed' }, { filename: 'library/ants/vibe.yaml', status: 'modified' }],
    base: { ants: yaml('alice') },
    contents: { 'library/ants/old.js': bad },
  });
  assert.ok(removed.ok, removed.errors.join('\n'));
  const engine = run({ author: 'boss', files: [{ filename: 'engine/x.js', status: 'added' }], base: {}, head: {}, contents: { 'engine/x.js': bad } });
  assert.ok(engine.ok, engine.errors.join('\n'));
});

test('a PR with more files than GitHub lists fails', () => {
  const r = run({ totalFiles: 3001 });
  assert.ok(r.errors.some(e => e.includes('3001 files')));
  assert.ok(run({ totalFiles: 2 }).ok);
});

test('a huge vibe.yaml fails', () => {
  const r = run({ head: { ants: yaml('alice', `notes: "${'x'.repeat(70 * 1024)}"\n`) } });
  assert.ok(r.errors.some(e => e.includes('over 64 KB')));
});

test('a piece with an invalid vibe.yaml on main still belongs to its author', () => {
  const broken = { ants: 'title: T\nauthor: alice\ndescription: D\nsecondz: 30\n' };   // unknown key
  const takeover = run({ author: 'mallory', base: broken, head: { ants: yaml('mallory') } });
  assert.ok(takeover.errors.some(e => e.includes('belongs to @alice')), takeover.errors.join('\n'));
  assert.ok(takeover.notes.some(n => n.includes('invalid') && n.includes('@alice')));
  const fix = run({ author: 'alice', base: broken, head: { ants: yaml('alice') } });
  assert.ok(fix.ok, fix.errors.join('\n'));
});

test('a vibe.yaml on main that is not even YAML is read line by line for its owner', () => {
  const broken = { ants: 'title: [oops\nauthor: alice\neditors: [bob]\n' };
  assert.ok(!run({ author: 'mallory', base: broken, head: { ants: yaml('mallory') } }).ok);
  assert.ok(run({ author: 'bob', base: broken, head: { ants: yaml('alice', 'editors: [bob]\n') } }).ok);
});

test('a folder on main with no readable owner is for maintainers only', () => {
  for (const base of [{ ants: null }, { ants: 'title: no author here\n' }, { ants: ':::' }]) {
    const takeover = run({ author: 'mallory', base, baseFolders: ['ants'], head: { ants: yaml('mallory') } });
    assert.ok(takeover.errors.some(e => e.includes('only a maintainer can change it')), JSON.stringify(base));
    assert.ok(run({ author: 'boss', base, baseFolders: ['ants'], head: { ants: yaml('mallory') } }).ok);
  }
});
