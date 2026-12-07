// Fast static checks for openly malicious pieces, as pure functions (tested in
// engine/test/scan.test.js). They read a PR's changed files as text and never
// run them: about 25 ms per MB of code.
//
// They should stay out of honest people's way. Only near-certain malice blocks:
// a crypto-miner, code hidden behind eval(atob(…)), a cookie set for a whole
// domain, a field asking for a saved password or card, a passkey or wallet
// prompt. Anything with a plausible honest use is a quiet warning. Anyone
// determined can write around them; they're a tripwire, not a fortress.
//
//   block: fails vibenight/policy. The PR comment says what was found, why it
//          isn't allowed, what to do instead, and how to appeal. A maintainer's
//          `safety-ok` label turns blocks into warnings (engine/ci/policy-core.js).
//   warn:  one line in a collapsed section at the end of the PR comment; never
//          fails anything.
//
// No rule may fire on library/ or engine/vendor/ (engine/test/scan.test.js
// checks), and blocks must stay quiet on ordinary build output (Vite, webpack,
// Emscripten, Godot and Unity exports).

const CODE_EXTS = new Set(['.html', '.htm', '.xhtml', '.svg', '.js', '.mjs', '.cjs', '.ts', '.mts', '.cts', '.tsx', '.jsx', '.vue', '.svelte']);
const EXCERPT = 80;   // characters of code quoted per finding

export const SAFETY_LABEL = 'safety-ok';
export const APPEAL = `If this is a false positive, say so in a comment. A maintainer can approve it with the \`${SAFETY_LABEL}\` label, and it will then merge as usual.`;

// Files worth reading: pages, scripts and SVG (which can hold scripts).
export function isScannable(path) {
  const name = path.slice(path.lastIndexOf('/') + 1);
  const dot = name.lastIndexOf('.');
  return dot > 0 && CODE_EXTS.has(name.slice(dot).toLowerCase());
}

// Names only miners use, matched as words.
const MINER_NAMES = String.raw`coinhive|authedmine|coinimp|webminepool|jsecoin|cryptonight|xmrig|minexmr|supportxmr|moneroocean`;
// Miners whose names are also ordinary words count only as web addresses: a mining
// game's heroMiners, nanoPool or "unmineable" rock is fine, herominers.com isn't.
const MINER_SITES = String.raw`coin-hive\.com|crypto-?loot\.(?:pro|com|org)|minero\.cc|webmine\.(?:cz|pro)|hashvault\.pro|herominers\.com|nanopool\.org|c3pool\.(?:com|org)|unmineable\.com`;
// `top.location` or `window.parent.location`, but not `node.parent.location`
const FRAME = String.raw`(?<![\w$.])(?:(?:window|self|globalThis)\s*\.\s*)?(?:top|parent)\s*\.\s*location`;
const OFFSITE = String.raw`["'\x60]\s*(?:https?:)?\/\/`;   // a string starting with an absolute URL
const COOKIE_SET = /document\s*\.\s*cookie\s*=(?!=)/;
const HOST = String.raw`\.?[a-z0-9-]+(?:\.[a-z0-9-]+)+`;   // a written-out host name: .example.com
// autocomplete="…", autoComplete={'…'}, setAttribute('autocomplete', '…'), { autocomplete: '…' }
const AUTOCOMPLETE = String.raw`\bautocomplete\s*["'\x60]?\s*[,:=]\s*\{?\s*["'\x60]?\s*`;

// Each rule: `hint` is a cheap test on the lowercased file (skip the rule if it
// fails), then the first of `res` that matches, else `find(text, path)`.
// `why` finishes "<file:line> …" in one-line messages. Blocks also have a
// `title`, the `reason` they aren't allowed and a `fix`, for the PR comment.
export const RULES = [
  {
    id: 'miner',
    level: 'block',
    why: 'looks like a cryptocurrency miner',
    title: 'A cryptocurrency miner',
    reason: 'Pieces run on guests\' phones and the party\'s screen, and a miner would spend their battery and power for someone else.',
    fix: 'Remove the miner script and the pool address. If mining is just your game\'s theme, leave real miner names and pool addresses out of the code.',
    hint: new RegExp(String.raw`stratum\+|${MINER_NAMES}|${MINER_SITES}`),
    res: [
      /stratum\+(?:tcp|ssl|tls|wss?):\/\//i,
      // as a word, so `cryptonight_hash` counts and `discoinhivex` doesn't
      new RegExp(String.raw`(?<![a-z0-9])(?:${MINER_NAMES})(?![a-z0-9])|(?<![a-z0-9-])(?:${MINER_SITES})(?![a-z0-9])`, 'i'),
    ],
  },
  {
    id: 'hidden-code',
    level: 'block',
    why: 'runs code hidden in an encoded string',
    title: 'Code hidden in an encoded string',
    reason: 'Code that\'s decoded and run on the spot can\'t be read in the PR, so nobody can tell what it does.',
    fix: 'Ship the readable source instead: put the code itself in a .js file and import it. Minified build output is fine.',
    hint: /atob|unescape|decodeuri|fromcharcode|eval\s*\(\s*function/,
    res: [
      // eval(atob(…)), new Function(unescape(…)), (0, eval)(String.fromCharCode(…)), document.write(atob(…))
      /(?<![\w$])(?:eval|Function|execScript|setTimeout|setInterval|document\s*\.\s*write(?:ln)?)\s*\)?\s*\(\s*(?:(?:window|self|globalThis)\s*\.\s*)?(?:atob|unescape|decodeURIComponent|decodeURI|String\s*\.\s*fromCharCode)\s*\(/,
      // Dean Edwards' packer
      /eval\s*\(\s*function\s*\(\s*p\s*,\s*a\s*,\s*c\s*,\s*k\s*,\s*e\s*,\s*[rd]\s*\)/,
    ],
  },
  {
    id: 'cookie-domain',
    level: 'block',
    why: 'sets a cookie for a whole domain',
    title: 'A cookie set for a whole domain',
    reason: 'A cookie with `domain=` goes to every site on that domain (all of limitcycle.ai, say), not just to your piece.',
    fix: 'To save scores or settings, use `localStorage`. If you really need a cookie, leave out `domain=` so it stays with your piece.',
    hint: /cookie/,
    res: [
      new RegExp(String.raw`document\s*\.\s*cookie\s*=(?!=)[^\n]{0,300}?;\s*domain\s*=\s*${HOST}`, 'i'),
      new RegExp(String.raw`cookieStore\s*\.\s*set\s*\(\s*\{[^}]{0,300}?\bdomain\s*:\s*["'\x60]${HOST}`, 'i'),
    ],
    // the cookie string built elsewhere in the file: s = `x=1; domain=example.com`, then document.cookie = s
    find: text => (COOKIE_SET.test(text) ? new RegExp(String.raw`;\s*domain\s*=\s*${HOST}`, 'i').exec(text) : null),
  },
  {
    id: 'autofill',
    level: 'block',
    why: 'asks the browser for a saved password, a one-time code or card details',
    title: 'A field that asks for a saved password, a one-time code or card details',
    reason: 'Pieces never need passwords, sign-in codes or payment details, and a field that asks the browser to fill them in is how phishing works.',
    fix: 'Remove that `autocomplete` value. For a secret word typed on a phone, `<input type="password" autocomplete="off">` is fine.',
    hint: /autocomplete/,
    res: [new RegExp(String.raw`${AUTOCOMPLETE}(?:current-password|one-time-code|cc-[a-z])`, 'i')],
  },
  {
    id: 'passkey',
    level: 'block',
    why: 'asks for a passkey or a saved sign-in',
    title: 'A request for a passkey or a saved sign-in',
    reason: 'Pieces never sign anyone in, and a passkey prompt on a party screen is how phishing works. (The pieces server turns these prompts off anyway.)',
    fix: 'Remove the `navigator.credentials` call. The engine already tells you who each player is (`vn.onJoin`), and `localStorage` remembers things between visits.',
    hint: /credentials/,
    res: [/navigator\s*\.\s*credentials\s*\.\s*(?:get|create|store)\s*\(/],
  },
  {
    id: 'wallet',
    level: 'block',
    why: 'asks a crypto wallet to connect, sign or pay',
    title: 'A crypto wallet request',
    reason: 'Pieces never need a wallet, and a "connect your wallet" prompt at a party is a classic scam.',
    fix: 'Remove the wallet calls. For points and prizes, keep score in the game and show it with `vn.end({ scores })`.',
    hint: /eth_|personal_sign|wallet_/,
    res: [/\b(?:eth_requestAccounts|eth_sendTransaction|eth_signTypedData(?:_v\d)?|eth_sign|personal_sign|wallet_switchEthereumChain|wallet_addEthereumChain)\b/],
  },
  // ── warnings ──
  {
    id: 'password-field',
    level: 'warn',
    why: 'makes a password-style field. Fine for hiding a secret word on a phone; pieces must never ask for real passwords',
    hint: /password/,
    res: [
      /<input\b[^>]{0,300}?\btype\s*=\s*\{?\s*["'`]?password\b/i,
      /\.\s*type\s*=\s*["'`]password["'`]|\btype\s*:\s*["'`]password["'`]/,
      // autocomplete="new-password" mostly keeps password managers out of a field
      new RegExp(String.raw`${AUTOCOMPLETE}new-password`, 'i'),
    ],
  },
  {
    id: 'offsite-form',
    level: 'warn',
    why: 'has a form that sends what\'s typed in it to another site',
    hint: /<form/,
    res: [/<form\b[^>]{0,300}?\baction\s*=\s*["']?\s*(?:https?:)?\/\//i],
  },
  {
    id: 'frame-escape',
    level: 'warn',
    why: 'tries to navigate the page around the piece. The projector\'s sandbox stops that, so it won\'t do anything',
    hint: /(?:top|parent)\s*\.\s*location/,
    res: [
      new RegExp(String.raw`${FRAME}\s*(?:\.\s*href\s*)?=(?!=)`),
      new RegExp(String.raw`${FRAME}\s*\.\s*(?:replace|assign)\s*\(`),
    ],
  },
  {
    id: 'eval-string',
    level: 'warn',
    why: 'runs a long string as code with `eval`. Normal in a webpack dev build; otherwise nobody can read it',
    hint: /eval\s*\(\s*["'`]/,
    find: evalLongString,
  },
  {
    id: 'cookie-domain-var',
    level: 'warn',
    why: 'sets a cookie with a `domain=` from a variable. Fine for your own host; a parent domain would reach other sites (`localStorage` is the easy way to save things)',
    hint: /cookie/,
    find: text => (COOKIE_SET.test(text) ? /;\s*domain\s*=\s*(?:["'`]|\$\{)/i.exec(text) : null),
  },
  {
    id: 'service-worker',
    level: 'warn',
    why: 'registers a service worker. The pieces server refuses service worker scripts (one could take over every visit to your folder and outlive the piece), so registering fails. Fine if it\'s an option an engine export leaves off',
    hint: /serviceworker/,
    res: [/serviceWorker\s*\.\s*register\s*\(/],
  },
  {
    id: 'sign-in',
    level: 'warn',
    why: 'talks about signing in or secret phrases, which pieces shouldn\'t ask for',
    hint: /(?:sign|log)\s*-?\s*in\s+(?:with|to|using)|phrase|enter\s+your/,
    res: [
      /\b(?:sign|log)\s*-?\s*in\s+(?:with|to|using)\s+(?:your\s+)?(?:github|google|apple|microsoft|facebook|discord|twitter|steam|paypal|coinbase|metamask)\b/i,
      /\b(?:seed|recovery|secret|mnemonic)\s+phrase\b/i,
      /\benter\s+your\s+(?:password|passcode|pin|card|email)\b/i,
    ],
  },
  {
    id: 'leaves-frame',
    level: 'warn',
    why: 'sends the piece\'s frame to another site',
    hint: new RegExp(String.raw`location\s*(?:\.\s*href\s*)?=\s*${OFFSITE}|location\s*\.\s*(?:replace|assign)\s*\(\s*${OFFSITE}|http-equiv`),
    res: [
      new RegExp(String.raw`(?<![\w$.])(?:(?:window|self|document|globalThis)\s*\.\s*)?location\s*(?:\.\s*href\s*)?=(?!=)\s*${OFFSITE}`),
      new RegExp(String.raw`(?<![\w$.])(?:(?:window|self|document|globalThis)\s*\.\s*)?location\s*\.\s*(?:replace|assign)\s*\(\s*${OFFSITE}`),
      /<meta\b[^>]{0,200}?http-equiv\s*=\s*["']?refresh[^>]{0,200}?url\s*=\s*['"]?\s*(?:https?:)?\/\//i,
    ],
  },
  {
    id: 'encoded-code',
    level: 'warn',
    why: 'loads code from an encoded blob, which nobody can read',
    hint: /base64/,
    res: [/data:(?:text|application)\/(?:x-)?javascript[^,'"`]{0,40};base64,/i],
  },
  {
    id: 'obfuscated',
    level: 'warn',
    why: 'looks run through an obfuscator, so nobody can read it',
    hint: /_0x/,
    find: text => {
      const re = /\b_0x[0-9a-f]{4,6}\b/g;
      let n = 0, first = null, m;
      while (n < 50 && (m = re.exec(text))) { n++; first ??= m; }
      return n >= 50 ? first : null;
    },
  },
  {
    id: 'long-line',
    level: 'warn',
    why: 'has a very long line of code in a file that doesn\'t look built or vendored, so nobody can read it (if it is build output, put it under dist/ or name it *.min.js)',
    find: longLine,
  },
];
const RULE = Object.fromEntries(RULES.map(r => [r.id, r]));

// eval("…400+ characters…"): a big string run as code.
function evalLongString(text) {
  const re = /eval\s*\(\s*(['"`])/g;
  let m;
  while ((m = re.exec(text))) {
    if (m.index > 0 && /[\w$.]/.test(text[m.index - 1])) continue;
    const q = m[1];
    let i = re.lastIndex;
    const stop = Math.min(text.length, i + 400);
    while (i < stop && text[i] !== q) i += text[i] === '\\' ? 2 : 1;
    if (i >= stop && stop - re.lastIndex >= 400) return m;
  }
  return null;
}

// Build output, vendored libraries and engine exports may be long one-liners.
const BUILT_DIR = /(?:^|\/)(?:dist|build|out|vendor|vendors|lib|libs|third[_-]?party|assets|static|public|pkg|export|exports|web|html5|Build|TemplateData|node_modules)\//i;
const BUILT_NAME = /(?:\.min|\.bundle|\.chunk|\.prod|\.production)\.[cm]?js$|[.-][A-Za-z0-9_-]{8,}\.[cm]?js$/;
const BUILT_TEXT = /^\s*(?:\/\*!|\/\*\*?\s*@license|\/\/\s*@license)|\/\/[#@] sourceMappingURL=|\bcreateUnityInstance\b|\bvar Module\b|\bGodot\b|\bEmscripten\b|__vite|webpackChunk|__webpack_require__|\bparcelRequire\b|\bdartProgram\b/;

function longLine(text, path) {
  if (text.length < 5000 || BUILT_DIR.test(path) || BUILT_NAME.test(path)) return null;
  if (BUILT_TEXT.test(text.slice(0, 2000)) || /\/\/[#@] sourceMappingURL=/.test(text.slice(-500))) return null;
  for (let start = 0; start < text.length;) {
    let end = text.indexOf('\n', start);
    if (end < 0) end = text.length;
    if (end - start >= 5000) {
      const line = text.slice(start, end);
      // data: URIs and big string literals (sprites, levels, sounds) are fine
      const blob = /[A-Za-z0-9+/=_-]{1000,}/.exec(line);
      if (!line.includes('data:') && !(blob && blob[0].length * 2 > line.length) && !BUILT_TEXT.test(line)) {
        return { index: start, 0: line.slice(0, 40) };
      }
    }
    start = end + 1;
  }
  return null;
}

/**
 * Odd file names, which only ever warn: checked for every changed file, whatever
 * its type. (Control characters in a name are a policy error: policy-core.js.)
 * @param {string} path  library/<slug>/…
 */
export function scanPath(path) {
  const out = [];
  const parts = path.split('/');
  const name = parts[parts.length - 1];
  const finding = (rule, why) => out.push({ rule, level: 'warn', path, line: null, excerpt: '', why });
  if (/^\.env(?:\..*)?$|^id_(?:rsa|ed25519|ecdsa)$|\.(?:pem|p12|pfx)$/i.test(name)) {
    finding('secret-file', 'looks like a secrets file. Everything in this repo is public: if it holds a real key, revoke it');
  } else if (parts.slice(2).some(p => p.startsWith('.'))) {
    finding('dotfile', 'starts with a dot, and the server never serves those');
  }
  if (/^(?:log-?in|sign-?in|o?auth|verify|account|wallet|password|passwd|credentials?)\b[^/]*\.x?html?$/i.test(name)) {
    finding('login-page', 'is named like a login page');
  }
  return out;
}

/**
 * Scan one file's contents (pages, scripts, SVG; anything else is skipped).
 * @param {string} path   repo path, for messages
 * @param {string|Buffer} data
 * @returns {{rule:string, level:'block'|'warn', path:string, line:number|null, excerpt:string, why:string}[]}
 */
export function scanFile(path, data) {
  if (!isScannable(path)) return [];
  const text = typeof data === 'string' ? data : data.toString('utf8');
  const lower = text.toLowerCase();
  const out = [];
  for (const rule of RULES) {
    if (rule.hint && !rule.hint.test(lower)) continue;
    let m = null;
    for (const re of rule.res ?? []) if ((m = re.exec(text))) break;
    if (!m && rule.find) m = rule.find(text, path);
    if (!m) continue;
    out.push({ rule: rule.id, level: rule.level, path, line: lineOf(text, m.index), excerpt: excerpt(text, m.index, m[0].length), why: rule.why });
  }
  return out;
}

/**
 * Scan a PR's changed files.
 * @param {{path:string, data?:string|Buffer}[]} files  every changed path; data for the ones that were read
 */
export function scanFiles(files) {
  const findings = [];
  for (const f of files) {
    findings.push(...scanPath(f.path));
    if (f.data != null) findings.push(...scanFile(f.path, f.data));
  }
  return {
    blocks: findings.filter(f => f.level === 'block'),
    warns: findings.filter(f => f.level === 'warn'),
  };
}

// ── messages ──

// Inline code for Markdown that survives backticks in the code itself.
export function code(s) {
  const fence = '`'.repeat(Math.max(0, ...(s.match(/`+/g) ?? []).map(r => r.length)) + 1);
  return fence.length > 1 ? `${fence} ${s} ${fence}` : `${fence}${s}${fence}`;
}

const where = f => (f.line ? `${f.path}:${f.line}` : f.path);

// One line for a warning (or an approved block): where, what, the code, then any advice
// (the rest of `why` after its first sentence). Markdown, or plain text for a terminal.
export function describe(f, { plain = false } = {}) {
  const q = plain ? s => s : code;
  const cut = f.why.indexOf('. ');
  const what = cut < 0 ? f.why : f.why.slice(0, cut);
  const more = cut < 0 ? '' : ` ${f.why.slice(cut + 2)}.`;
  return `${q(where(f))} ${what}${f.excerpt ? `: ${q(f.excerpt)}` : ''}.${more}`;
}

// One plain-text line for a block, for the commit status and the terminal.
export function blockLine(f) {
  return `${where(f)} ${f.why}`;
}

/**
 * The PR comment's "🛑 Safety check" section: for each kind of finding, what we
 * found, why it isn't allowed and what to do instead, then how to appeal.
 */
export function formatBlocks(blocks, { cap = 3 } = {}) {
  const out = ['#### 🛑 Safety check', ''];
  const found = f => `${code(f.path)}${f.line ? `, line ${f.line}` : ''}${f.excerpt ? `: ${code(f.excerpt)}` : ''}`;
  for (const [id, fs] of groupBy(blocks, f => f.rule)) {
    const rule = RULE[id];
    out.push(`**${rule.title}**`);
    if (fs.length === 1) out.push(`- **What we found:** ${found(fs[0])}`);
    else {
      out.push('- **What we found:**');
      for (const f of fs.slice(0, cap)) out.push(`  - ${found(f)}`);
      if (fs.length > cap) out.push(`  - …and ${fs.length - cap} more like these.`);
    }
    out.push(`- **Why it isn't allowed:** ${rule.reason}`, `- **What to do instead:** ${rule.fix}`, '');
  }
  out.push(`**If we got it wrong:** ${APPEAL}`);
  return out.join('\n');
}

// The same for a terminal (npm run check).
export function formatBlocksText(blocks, indent = '   ') {
  const out = [];
  for (const [id, fs] of groupBy(blocks, f => f.rule)) {
    const rule = RULE[id];
    out.push(`${indent}🛑 ${rule.title}`);
    for (const f of fs) out.push(`${indent}   found: ${where(f)}${f.excerpt ? `  ${f.excerpt}` : ''}`);
    out.push(`${indent}   why it isn't allowed: ${rule.reason}`, `${indent}   instead: ${rule.fix}`);
  }
  if (out.length) out.push(`${indent}   ${APPEAL}`);
  return out.join('\n');
}

/**
 * Warnings for the end of the PR comment: one collapsed section, or '' if none.
 * Approved blocks (from the safety-ok label) come first, marked as such.
 */
export function formatWarns(warns, { cap = 10 } = {}) {
  if (!warns.length) return '';
  const approved = warns.filter(f => f.approved).length;
  const summary = `${warns.length} ${warns.length === 1 ? 'note' : 'notes'} from the safety check` +
    (approved ? ` (${approved} approved by a maintainer)` : '') + `, which ${warns.length === 1 ? 'doesn\'t' : 'don\'t'} block anything`;
  const items = warns.slice(0, cap).map(f => `- ${f.approved ? 'Approved by a maintainer: ' : ''}${describe(f)}`);
  if (warns.length > cap) items.push(`- …and ${warns.length - cap} more like these.`);
  return ['<details>', `<summary>${summary}</summary>`, '', ...items, '', '</details>'].join('\n');
}

function groupBy(xs, key) {
  const m = new Map();
  for (const x of xs) {
    const k = key(x);
    if (!m.has(k)) m.set(k, []);
    m.get(k).push(x);
  }
  return m;
}

function lineOf(text, index) {
  let n = 1;
  for (let i = text.indexOf('\n'); i >= 0 && i < index; i = text.indexOf('\n', i + 1)) n++;
  return n;
}

// The matched line, trimmed. A long line is cut to about EXCERPT characters around
// the match, starting at a word (never mid-token) and marked with "…".
export function excerpt(text, index, len) {
  let from = text.lastIndexOf('\n', index - 1) + 1;
  let to = text.indexOf('\n', index);
  if (to < 0) to = text.length;
  while (from < index && /\s/.test(text[from])) from++;
  while (to > index + 1 && /\s/.test(text[to - 1])) to--;
  let pre = '', post = '';
  if (to - from > EXCERPT && index - from > 24) {
    // start about 24 characters before the match: after a space, else after punctuation, else at the match
    const near = index - 24;
    let s = near;
    while (s < index && !/\s/.test(text[s - 1])) s++;
    if (s === index) for (s = near; s < index && !/[;,(){}[\]<>=+]/.test(text[s - 1]); s++);
    while (s < index && /\s/.test(text[s])) s++;
    from = s;
    pre = '… ';
  }
  if (to - from > EXCERPT) {
    // end at a space after the match if there's one in reach, else cut
    const cut = from + EXCERPT;
    const keep = Math.min(index + Math.max(len, 1), cut);
    let e = cut;
    while (e > keep && !/\s/.test(text[e])) e--;
    to = e > keep ? e : cut;
    post = ' …';
  }
  const s = text.slice(from, to).replace(/[\x00-\x1f\x7f-\x9f]+/g, ' ').replace(/\s+/g, ' ').trim();
  return pre + s + post;
}
