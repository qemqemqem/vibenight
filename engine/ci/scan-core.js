// Fast static checks for openly malicious pieces, as pure functions (tested in
// engine/test/scan.test.js). They read a PR's changed files as text and never
// run them: about 25 ms per MB of code.
//
// They catch the obvious: a crypto-miner, a password box, a cookie set for all of
// limitcycle.ai, a piece that tries to navigate the projector page, code hidden
// behind eval(atob(…)). Anyone determined can write around them; they're a
// tripwire, not a fortress.
//
//   block: fails vibenight/policy (a maintainer can still merge by hand)
//   warn:  a note in the PR comment
//
// No rule may fire on library/ or engine/vendor/ (engine/test/scan.test.js
// checks), and blocks must stay quiet on ordinary build output (Vite,
// Emscripten, Godot and Unity exports).

const CODE_EXTS = new Set(['.html', '.htm', '.xhtml', '.svg', '.js', '.mjs', '.cjs', '.ts', '.mts', '.cts', '.tsx', '.jsx', '.vue', '.svelte']);
const MAX_EXCERPT = 90;

export const APPEAL = 'If a safety check is wrong about your piece, say so in a comment: a maintainer can merge it by hand.';

// Files worth reading: pages, scripts and SVG (which can hold scripts).
export function isScannable(path) {
  const name = path.slice(path.lastIndexOf('/') + 1);
  const dot = name.lastIndexOf('.');
  return dot > 0 && CODE_EXTS.has(name.slice(dot).toLowerCase());
}

const MINERS = String.raw`coin-?hive|authedmine|crypto-?loot|coinimp|webminepool|deepminer|jsecoin|cryptonight|xmrig|minero\.cc|webmine\.(?:cz|pro)|minexmr|supportxmr|moneroocean|hashvault\.pro|herominers|nanopool\.org|c3pool|unmineable`;
// `top.location` or `window.parent.location`, but not `node.parent.location`
const FRAME = String.raw`(?<![\w$.])(?:(?:window|self|globalThis)\s*\.\s*)?(?:top|parent)\s*\.\s*location`;
const OFFSITE = String.raw`["'\x60]\s*(?:https?:)?\/\/`;   // a string starting with an absolute URL

// Each rule: `hint` is a cheap test on the lowercased file (skip the rule if it
// fails), then the first of `res` that matches, else `find(text, path)`.
export const RULES = [
  {
    id: 'miner',
    level: 'block',
    why: 'looks like a cryptocurrency miner',
    hint: new RegExp(`stratum\\+|${MINERS}`),
    res: [
      /stratum\+(?:tcp|ssl|tls|wss?):\/\//i,
      // as a word, so `cryptonight_hash` counts and `discoinhivex` doesn't
      new RegExp(`(?<![a-z0-9])(?:${MINERS})(?![a-z0-9])`, 'i'),
    ],
  },
  {
    id: 'hidden-code',
    level: 'block',
    why: 'runs hidden code (eval of an encoded string)',
    hint: /atob|unescape|decodeuri|fromcharcode|eval\s*\(\s*(?:function|["'`])/,
    res: [
      // eval(atob(…)), new Function(unescape(…)), (0, eval)(String.fromCharCode(…)), document.write(atob(…))
      /(?<![\w$])(?:eval|Function|execScript|setTimeout|setInterval|document\s*\.\s*write(?:ln)?)\s*\)?\s*\(\s*(?:(?:window|self|globalThis)\s*\.\s*)?(?:atob|unescape|decodeURIComponent|decodeURI|String\s*\.\s*fromCharCode)\s*\(/,
      // Dean Edwards' packer
      /eval\s*\(\s*function\s*\(\s*p\s*,\s*a\s*,\s*c\s*,\s*k\s*,\s*e\s*,\s*[rd]\s*\)/,
    ],
    find: evalLongString,
  },
  {
    id: 'cookie-domain',
    level: 'block',
    why: 'sets a cookie for a parent domain, which reaches other sites (use localStorage to save things)',
    hint: /cookie/,
    res: [
      /document\s*\.\s*cookie\s*=(?!=)[\s\S]{0,300}?domain\s*=/i,
      /cookieStore\s*\.\s*set\s*\([\s\S]{0,300}?domain\s*:/,
    ],
    // the cookie string built elsewhere in the file: s = `x=1; domain=…`, then document.cookie = s
    find: text => (/document\s*\.\s*cookie\s*=(?!=)/.test(text) ? /;\s*domain\s*=/i.exec(text) : null),
  },
  {
    id: 'frame-escape',
    level: 'block',
    why: 'tries to navigate the page around the piece; pieces stay in their frame',
    hint: /(?:top|parent)\s*\.\s*location/,
    res: [
      new RegExp(String.raw`${FRAME}\s*(?:\.\s*href\s*)?=(?!=)`),
      new RegExp(String.raw`${FRAME}\s*\.\s*(?:replace|assign)\s*\(`),
    ],
  },
  {
    id: 'phishing',
    level: 'block',
    why: 'asks for a password, card number, passkey or wallet signature, which pieces never need',
    hint: /password|autocomplete|credentials|eth_|personal_sign|wallet_|<form/,
    res: [
      /<input\b[^>]{0,300}?\btype\s*=\s*["']?password\b/i,
      /\bautocomplete\s*=\s*["']?(?:current-password|new-password|one-time-code|cc-number|cc-csc|cc-exp)\b/i,
      /navigator\s*\.\s*credentials\s*\.\s*(?:get|create|store)\s*\(/,
      /\b(?:eth_requestAccounts|eth_sendTransaction|eth_signTypedData(?:_v\d)?|eth_sign|personal_sign|wallet_switchEthereumChain|wallet_addEthereumChain)\b/,
      // a form that posts to another site
      /<form\b[^>]{0,300}?\baction\s*=\s*["']?\s*(?:https?:)?\/\//i,
    ],
  },
  // ── warnings ──
  {
    id: 'service-worker',
    level: 'warn',
    why: 'registers a service worker. The pieces server refuses service worker scripts (one could take over every visit to your folder and outlive the piece), so registering fails. Fine if it\'s an option an engine export leaves off',
    hint: /serviceworker/,
    res: [/serviceWorker\s*\.\s*register\s*\(/],
  },
  {
    id: 'password-field',
    level: 'warn',
    why: 'makes a password field',
    hint: /password/,
    res: [/\.\s*type\s*=\s*["'`]password["'`]|\btype\s*:\s*["'`]password["'`]/],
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
 * Odd file names: checked for every changed file, whatever its type.
 * @param {string} path  library/<slug>/…
 */
export function scanPath(path) {
  const out = [];
  if (/[\x00-\x1f\x7f]/.test(path)) {
    return [{ rule: 'odd-path', level: 'block', path: JSON.stringify(path), line: null, excerpt: '', why: 'has a control character (like a line break) in its name' }];
  }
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

// One line for the PR comment: where, what, and the text that matched.
export function describe(f) {
  const where = f.line ? `${f.path}:${f.line}` : f.path;
  return `\`${where}\` ${f.why}${f.excerpt ? ` (\`${f.excerpt}\`)` : ''}.`;
}

function lineOf(text, index) {
  let n = 1;
  for (let i = text.indexOf('\n'); i >= 0 && i < index; i = text.indexOf('\n', i + 1)) n++;
  return n;
}

function excerpt(text, index, len) {
  const from = Math.max(0, index - 20);
  const s = text.slice(from, Math.min(index + Math.max(len, 40), from + MAX_EXCERPT));
  return s.replace(/[\x00-\x1f\x7f-\x9f`]+/g, ' ').replace(/\s+/g, ' ').trim();
}
