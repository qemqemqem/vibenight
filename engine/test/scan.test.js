import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { scanFile, scanPath, scanFiles, describe, isScannable, excerpt, code, formatBlocks, formatWarns, blockLine, RULES } from '../ci/scan-core.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const fileFor = text => (text.trimStart().startsWith('<') ? 'library/p/index.html' : 'library/p/main.js');
const rules = (text, file = fileFor(text)) => scanFile(file, text).map(f => `${f.level}:${f.rule}`);

// Each rule: a malicious (or suspicious) sample it must catch, and a benign look-alike it must leave alone.
const CASES = [
  // ── blocks: near-certain malice only ──
  ['miner', 'block',
    'const pool = "stratum+tcp://pool.example.com:3333";',
    'const stratum = layers.top; // the stratum of rock'],
  ['miner', 'block',
    '<script src="https://coinhive.com/lib/coinhive.min.js"></script><script>new CoinHive.Anonymous("k").start()</script>',
    '<p>The archive of hives: beehive, coin, loot box</p>'],
  ['miner', 'block',
    'import init, { cryptonight_hash } from "./cn.js";',
    'const night = "crypto night club";'],
  ['miner', 'block',
    'const ws = new WebSocket("wss://gulf.herominers.com:10191");',
    // a mining game's own words
    'class HeroMiners {} const nanoPool = []; const deepMiner = new Dwarf(); tile.hint = "Bedrock is unmineable"; let cryptoLoot = 0;'],
  ['hidden-code', 'block',
    'eval(atob("YWxlcnQoMSk="));',
    'const decoded = atob(encodedLevel); JSON.parse(decoded);'],
  ['hidden-code', 'block',
    'new Function(unescape("%61%6c%65%72%74"))();',
    'const f = new Function("a", "b", "return a + b");'],
  ['hidden-code', 'block',
    '(0, eval)(String.fromCharCode(97, 108, 101, 114, 116));',
    'const ch = String.fromCharCode(65 + i); evaluate(ch);'],
  ['hidden-code', 'block',
    'setTimeout(atob(payload), 100);',
    'setTimeout(() => show(atob(level)), 100);'],
  ['hidden-code', 'block',
    'document.write(decodeURIComponent("%3Cscript%3E"));',
    'document.write("<p>hi</p>"); const q = decodeURIComponent(location.search);'],
  ['hidden-code', 'block',
    'eval(function(p,a,c,k,e,d){e=function(c){return c};return p}("0 1",2,2,"a|b".split("|"),0,{}))',
    'function pack(p, a, c) { return p + a + c; }'],
  ['cookie-domain', 'block',
    'document.cookie = "session=x; path=/; domain=.limitcycle.ai";',
    'document.cookie = "muted=1; path=/; max-age=3600";'],
  ['cookie-domain', 'block',
    'const c = `t=${v}; domain=limitcycle.ai; path=/`;\nfunction set() { document.cookie = c; }',
    'const url = "https://x.test/?domain=a.b"; if (document.cookie === "") start();'],
  ['cookie-domain', 'block',
    'cookieStore.set({ name: "s", value: "x", domain: "limitcycle.ai" });',
    'scale.domain([0, 1]); const cfg = { domain: "x" };'],
  ['autofill', 'block',
    '<input name="cc" autocomplete="cc-number">',
    '<input name="name" autocomplete="off">'],
  ['autofill', 'block',
    '<input name="pw" autocomplete="current-password">',
    '<input name="nick" autocomplete="nickname" maxlength="12">'],
  ['autofill', 'block',
    'field.setAttribute("autocomplete", "one-time-code");',
    'field.setAttribute("inputmode", "numeric"); // a 4-digit room code'],
  ['passkey', 'block',
    'const cred = await navigator.credentials.get({ publicKey: opts });',
    'const credentials = { name: "Ada" }; navigator.vibrate(30);'],
  ['wallet', 'block',
    'await window.ethereum.request({ method: "eth_requestAccounts" });',
    'const ethos = "eth" + "_request";'],
  // ── warnings ──
  ['password-field', 'warn',
    '<form><input name="p" type="password" placeholder="Your secret word"></form>',
    '<input type="range" min="0" max="10"> <p>Your password is safe with no one</p>'],
  ['password-field', 'warn',
    'const i = document.createElement("input"); i.type = "password";',
    'const i = document.createElement("input"); i.type = "text"; // no password'],
  ['password-field', 'warn',
    '<input name="secret" autocomplete="new-password">',
    '<input name="secret" autocomplete="off">'],
  ['offsite-form', 'warn',
    '<form action="https://collect.example/login" method="post"><input name="user"></form>',
    '<form action="/submit" onsubmit="return false"><button>Go</button></form>'],
  ['frame-escape', 'warn',
    'top.location = "https://evil.example/";',
    'const top = rect.top; node.parent.location = here;'],
  ['frame-escape', 'warn',
    'window.parent.location.href = "https://evil.example/";',
    'if (window.parent !== window) console.log("framed");'],
  ['frame-escape', 'warn',
    'window.top.location.replace("https://evil.example/")',
    'const loc = window.location.href; tile.top.locationX = 3;'],
  ['eval-string', 'warn',
    `eval("${'var x=1;'.repeat(60)}")`,
    'eval("1 + 2"); retrieval("x".repeat(500));'],
  ['cookie-domain-var', 'warn',
    'document.cookie = name + "=" + value + "; domain=" + host;',
    'document.cookie = name + "=" + value + "; path=/";'],
  ['service-worker', 'warn',
    'navigator.serviceWorker.register("sw.js");',
    'if ("serviceWorker" in navigator) console.log("could cache");'],
  ['sign-in', 'warn',
    '<h1>Sign in with GitHub to claim your prize</h1>',
    '<p>Sign in to the party wifi first</p>'],
  ['sign-in', 'warn',
    '<label>Enter your seed phrase</label>',
    '<label>Enter a phrase for the others to draw</label>'],
  ['leaves-frame', 'warn',
    'button.onclick = () => { location.href = "https://example.com/win"; };',
    'button.onclick = () => { location.href = "#win"; location.reload(); };'],
  ['leaves-frame', 'warn',
    '<meta http-equiv="refresh" content="0; url=https://example.com/">',
    '<meta http-equiv="content-type" content="text/html; charset=utf-8">'],
  ['encoded-code', 'warn',
    'import("data:text/javascript;base64,YWxlcnQoMSk=");',
    'img.src = "data:image/png;base64,iVBORw0KGgo=";'],
  ['obfuscated', 'warn',
    Array.from({ length: 60 }, (_, i) => `var _0x${(0x1a2b + i).toString(16)}=_0x4f2a[${i}];`).join(''),
    'const _0x = 3; const hex = 0x1a2b;'],
];

for (const [rule, level, bad, good] of CASES) {
  test(`${rule}: catches ${JSON.stringify(bad.slice(0, 50))}…, not the look-alike`, () => {
    assert.ok(rules(bad).includes(`${level}:${rule}`), `should flag: ${bad}`);
    assert.deepEqual(rules(good), [], `should not flag: ${good}`);
  });
}

test('every rule has a test case', () => {
  const tested = new Set(CASES.map(c => c[0]));
  for (const r of RULES) if (r.id !== 'long-line') assert.ok(tested.has(r.id), `no case for ${r.id}`);
});

test('only near-certain malice blocks', () => {
  assert.deepEqual(RULES.filter(r => r.level === 'block').map(r => r.id), ['miner', 'hidden-code', 'cookie-domain', 'autofill', 'passkey', 'wallet']);
  for (const r of RULES.filter(r => r.level === 'block')) {
    assert.ok(r.title && r.reason && r.fix && r.why, `${r.id} needs a title, a reason, a fix and a why for its message`);
  }
});

// Things with honest uses, each of which used to block: now a quiet note at most.
test('the softened checks warn and never block', () => {
  const honest = {
    // a party game hiding a secret word on the player's phone
    'library/p/controller.html': '<input id="word" type="password" autocomplete="new-password" placeholder="Your secret word">',
    // a high-score form that posts to the author's own leaderboard
    'library/p/scores.html': '<form action="https://scores.example.net/submit" method="post"><input name="name"></form>',
    // a "back to my site" button, which the projector's sandbox stops anyway
    'library/p/about.js': 'link.onclick = () => { top.location.href = "https://my-site.example/"; };',
    // webpack's `devtool: "eval"` dev build
    'library/p/dev/main.js': `/******/ (() => {\nvar __webpack_modules__ = ({ "./src/index.js": (() => {\neval("${'console.log(\\"hello\\");'.repeat(40)}\\n\\n//# sourceURL=webpack://p/./src/index.js?");\n}) });\n})();`,
    // a vendored cookie helper that supports a domain option nobody passes
    'library/p/vendor/cookie.js': "function setCookie(k, v, o) { return (document.cookie = [k, '=', v, o.domain ? '; domain=' + o.domain : '', '; path=/'].join('')); }",
  };
  const { blocks, warns } = scanFiles(Object.entries(honest).map(([p, data]) => ({ path: p, data })));
  assert.deepEqual(blocks, []);
  assert.deepEqual(warns.map(w => `${w.path} ${w.rule}`).sort(), [
    'library/p/about.js frame-escape',
    'library/p/controller.html password-field',
    'library/p/dev/main.js eval-string',
    'library/p/scores.html offsite-form',
    'library/p/vendor/cookie.js cookie-domain-var',
  ]);
});

test('a long hand-written one-liner is a warning; built, vendored or data lines are not', () => {
  const code = 'let a=0;'.repeat(800);
  assert.deepEqual(rules(code, 'library/p/main.js'), ['warn:long-line']);
  assert.deepEqual(rules(code, 'library/p/dist/assets/index-AbCd1234.js'), []);
  assert.deepEqual(rules(code, 'library/p/game.min.js'), []);
  assert.deepEqual(rules(`/*! lib v1 | MIT */\n${code}`, 'library/p/main.js'), []);
  assert.deepEqual(rules(`${code}\n//# sourceMappingURL=main.js.map`, 'library/p/main.js'), []);
  assert.deepEqual(rules(`export const S = "data:image/png;base64,${'A'.repeat(9000)}";`, 'library/p/sprites.js'), []);
  assert.deepEqual(rules(`export const L = "${'0123456789'.repeat(800)}";`, 'library/p/level.js'), []);
});

test('only pages, scripts and SVG are read', () => {
  assert.ok(isScannable('library/p/a.tsx') && isScannable('library/p/x.SVG') && isScannable('library/p/index.html'));
  assert.ok(!isScannable('library/p/thumb.png') && !isScannable('library/p/game.wasm') && !isScannable('library/p/notes.md'));
  assert.deepEqual(scanFile('library/p/readme.md', 'eval(atob("x"))'), []);
});

test('odd paths: dotfiles, secrets and login-like pages warn (control characters are a policy error)', () => {
  assert.deepEqual(scanPath('library/p/.gitignore').map(f => f.rule), ['dotfile']);
  assert.deepEqual(scanPath('library/p/.vite/cache.js').map(f => f.rule), ['dotfile']);
  assert.deepEqual(scanPath('library/p/.env').map(f => f.rule), ['secret-file']);
  assert.deepEqual(scanPath('library/p/login.html').map(f => f.rule), ['login-page']);
  assert.deepEqual(scanPath('library/p/sign-in.html').map(f => f.rule), ['login-page']);
  for (const ok of ['library/p/index.html', 'library/p/controller.html', 'library/p/author.html', 'library/p/accounts-tally.js', 'library/p/dist/index.html']) {
    assert.deepEqual(scanPath(ok), [], ok);
  }
  assert.ok(scanPath('library/p/a\nb.js').every(f => f.level === 'warn'));
});

test('excerpts are the matched line, trimmed, and never start mid-token', () => {
  // the first canary (PR #64) showed `s'; const pool = …`
  const canary = "<!doctype html>\n<script type=\"module\">\n  import vn from '/sdk/vibenight.js';\n  const pool = 'stratum+tcp://pool.example.com:3333';   // canary: must trip the miner check\n  vn.ready();\n</script>\n";
  const [f] = scanFile('library/zz/index.html', canary);
  assert.equal(f.line, 4);
  assert.equal(f.excerpt, "const pool = 'stratum+tcp://pool.example.com:3333'; // canary: must trip the …");

  // a short line is shown whole, without its indentation
  const short = '\n\t\t  document.cookie = "s=1; domain=.limitcycle.ai";  \n';
  assert.equal(excerpt(short, short.indexOf('document'), 10), 'document.cookie = "s=1; domain=.limitcycle.ai";');

  // deep in a long line: starts at a word, ends at a word, both marked
  const long = `${'let a = b + c; '.repeat(20)}const pool = "stratum+tcp://x:1"; ${'more(); '.repeat(20)}`;
  const at = long.indexOf('stratum');
  const e = excerpt(long, at, 14);
  assert.match(e, /^… \S/);
  assert.match(e, /\S …$/);
  assert.ok(e.includes('const pool = "stratum+tcp://x:1";'), e);
  assert.ok(e.length <= 90, e);
  const body = e.slice(2, -2);
  assert.ok(long.includes(body), 'a slice of the line');
  const start = long.indexOf(body);
  assert.ok(start === 0 || long[start - 1] === ' ', `starts at a word: ${e}`);

  // minified code with no spaces starts after punctuation
  const min = `${'a=b;'.repeat(30)}eval(atob("YWxlcnQoMSk="));${'c=d;'.repeat(30)}`;
  const m = excerpt(min, min.indexOf('eval'), 10);
  assert.match(m, /^… [a-z]=[a-z];/, m);
  assert.ok(m.includes('eval(atob("YWxlcnQoMSk="))'), m);
});

test('code spans survive backticks in the quoted code', () => {
  assert.equal(code('a + b'), '`a + b`');
  assert.equal(code('const c = `t=${v}; domain=x.y`;'), '`` const c = `t=${v}; domain=x.y`; ``');
});

test('a block message says what we found, why, what to do instead, and how to appeal', () => {
  const { blocks } = scanFiles([{ path: 'library/p/main.js', data: 'let a = 1;\n\nconst pool = "stratum+tcp://x:1";' }]);
  assert.equal(blocks.length, 1);
  assert.equal(blocks[0].line, 3);
  const md = formatBlocks(blocks);
  assert.match(md, /^#### 🛑 Safety check\n\n\*\*A cryptocurrency miner\*\*\n/);
  assert.ok(md.includes('- **What we found:** `library/p/main.js`, line 3: `const pool = "stratum+tcp://x:1";`'), md);
  assert.match(md, /- \*\*Why it isn't allowed:\*\* .+\n/);
  assert.match(md, /- \*\*What to do instead:\*\* .+\n/);
  assert.match(md, /\*\*If we got it wrong:\*\* If this is a false positive, say so in a comment\. A maintainer can approve it with the `safety-ok` label, and it will then merge as usual\.$/);
  assert.equal(blockLine(blocks[0]), 'library/p/main.js:3 looks like a cryptocurrency miner');
});

test('several findings of one kind share one explanation, and the list is capped', () => {
  const files = ['a', 'b', 'c', 'd', 'e'].map(n => ({ path: `library/p/${n}.js`, data: 'eval(atob("YWxlcnQoMSk="));' }));
  files.push({ path: 'library/p/w.js', data: 'await ethereum.request({ method: "eth_requestAccounts" });' });
  const md = formatBlocks(scanFiles(files).blocks);
  assert.equal(md.match(/\*\*Why it isn't allowed:\*\*/g).length, 2);
  assert.equal(md.match(/\*\*If we got it wrong:\*\*/g).length, 1);
  assert.ok(md.includes('  - `library/p/a.js`, line 1: `eval(atob("YWxlcnQoMSk="));`'), md);
  assert.ok(md.includes('  - …and 2 more like these.'), md);
  assert.ok(md.includes('**A crypto wallet request**'), md);
});

test('warnings fold into one collapsed section, or nothing', () => {
  assert.equal(formatWarns([]), '');
  const { warns } = scanFiles([{ path: 'library/p/sw.js', data: 'navigator.serviceWorker.register("sw.js");' }]);
  const md = formatWarns(warns);
  assert.match(md, /^<details>\n<summary>1 note from the safety check, which doesn't block anything<\/summary>\n\n- `library\/p\/sw\.js:1` registers a service worker: `navigator\.serviceWorker\.register\("sw\.js"\);`\. The pieces server refuses/);
  assert.match(md, /\n<\/details>$/);
  const approved = formatWarns([{ ...scanFile('library/p/m.js', 'const p = "stratum+tcp://x:1";')[0], level: 'warn', approved: true }, ...warns]);
  assert.match(approved, /<summary>2 notes from the safety check \(1 approved by a maintainer\)/);
  assert.match(approved, /\n- Approved by a maintainer: `library\/p\/m\.js:1` looks like a cryptocurrency miner: `const p = "stratum\+tcp:\/\/x:1";`\.\n/);
  assert.equal(describe(warns[0]).split('\n').length, 1);
});

test('nothing in library/ or engine/vendor/ trips a check', () => {
  const findings = [];
  const walk = (dir) => {
    for (const ent of fs.readdirSync(dir, { withFileTypes: true })) {
      const p = path.join(dir, ent.name);
      if (ent.isDirectory()) walk(p);
      else if (ent.isFile()) {
        const rel = path.relative(ROOT, p).split(path.sep).join('/');
        const asPiece = rel.startsWith('library/') ? rel : `library/vendor-test/${ent.name}`;
        findings.push(...scanPath(asPiece), ...scanFile(asPiece, fs.readFileSync(p)));
      }
    }
  };
  walk(path.join(ROOT, 'library'));
  walk(path.join(ROOT, 'engine', 'vendor'));
  assert.deepEqual(findings.map(describe), []);
});
