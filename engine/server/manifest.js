// The piece contract: parse and validate library/<slug>/vibe.yaml.
// Shared by the server, the CI policy check, and the local `npm run check`.
import YAML from 'yaml';

// Built-in phone controllers (pages in engine/sdk/pads/). A piece can instead
// name its own page: `controller: controller.html`.
export const CONTROLLERS = ['none', 'joystick', 'dpad', 'touchpad', 'buttons'];
export const INTRO_STYLES = ['overlay', 'card', 'none'];
// What a piece is, for the projector's Vibes / Toys / Games filter.
//   vibe: no interactivity, just watch (emoji reactions are fine)
//   toy:  interactive, drop in and play, no winning
//   game: needs players, usually ends with a winner
export const KINDS = ['vibe', 'toy', 'game'];
const HTML_PATH_RE = /^[A-Za-z0-9_\-./]+\.html$/;
export const SLUG_RE = /^[a-z0-9][a-z0-9-]{1,40}$/;
export const LOGIN_RE = /^[A-Za-z0-9](?:[A-Za-z0-9-]{0,38})$/;

const KEYS = [
  'title', 'author', 'description', 'kind', 'enabled',
  'ends', 'seconds',
  'players', 'controller', 'buttons', 'intro', 'reactions',
  'editors', 'entry', 'tags', 'notes',
];
const INTRO_KEYS = ['style', 'seconds', 'hint'];
const PLAYER_KEYS = ['min', 'max', 'join', 'lobby_seconds'];

const LIMITS = {
  timer: { min: 10, max: 300, default: 30 },
  self: { min: 20, max: 600, default: 300 },
};

// vibe.yaml is a few lines; the server re-reads every one each scan, so a huge one is refused.
export const MAX_MANIFEST_BYTES = 64 * 1024;

export function parseManifest(text) {
  if (text.length > MAX_MANIFEST_BYTES) {
    return { manifest: null, errors: [`vibe.yaml is over ${MAX_MANIFEST_BYTES / 1024} KB; it only needs a few lines`] };
  }
  let raw;
  try {
    raw = YAML.parse(text);   // the yaml package refuses alias bombs (maxAliasCount)
  } catch (e) {
    return { manifest: null, errors: [yamlError(text, e)] };
  }
  return validateManifest(raw);
}

// YAML's own messages are terse: quote the line it points at, and say how to fix the usual slips.
function yamlError(text, e) {
  const n = e.linePos?.[0]?.line;
  const line = n ? (text.split('\n')[n - 1] ?? '').trim() : '';
  let msg = `vibe.yaml is not valid YAML: ${e.message.split('\n')[0].replace(/:$/, '')}${line ? `: \`${line}\`` : ''}`;
  if (e.code === 'BAD_SCALAR_START' && /:\s*\[?\s*@/.test(line)) msg += '. Write GitHub logins without the @ (`author: octocat`, `editors: [a-friend]`)';
  else if ((line.match(/: /g) ?? []).length > 1) msg += '. Text with ": " in it needs quotes (`description: "Snakes: they eat light"`)';
  return msg;
}

export function validateManifest(raw) {
  const errors = [];
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    return { manifest: null, errors: ['vibe.yaml must be a YAML mapping (key: value lines)'] };
  }
  for (const k of Object.keys(raw)) {
    if (!KEYS.includes(k)) errors.push(`unknown key "${k}" (allowed: ${KEYS.join(', ')})`);
  }

  const m = {};
  m.title = text(raw.title, 'title', 60, errors, true);
  m.description = text(raw.description, 'description', 280, errors, true);
  m.author = login(raw.author, 'author', errors);

  // enabled: false takes a piece out of rotation while you work on it
  m.enabled = raw.enabled ?? true;
  if (typeof m.enabled !== 'boolean') {
    errors.push('enabled must be true or false');
    m.enabled = true;
  }

  m.ends = raw.ends ?? 'timer';
  if (!['timer', 'self'].includes(m.ends)) {
    errors.push(`ends must be "timer" (engine moves on after \`seconds\`) or "self" (piece calls vn.end()), got ${JSON.stringify(raw.ends)}`);
    m.ends = 'timer';
  }
  const lim = LIMITS[m.ends];
  m.seconds = raw.seconds ?? lim.default;
  if (typeof m.seconds !== 'number' || !Number.isFinite(m.seconds) || m.seconds < lim.min || m.seconds > lim.max) {
    errors.push(`seconds must be a number from ${lim.min} to ${lim.max} when ends is "${m.ends}", got ${JSON.stringify(raw.seconds)}`);
    m.seconds = lim.default;
  }

  m.controller = raw.controller ?? 'none';
  if (!CONTROLLERS.includes(m.controller) && !isHtmlPath(m.controller)) {
    errors.push(`controller must be one of ${CONTROLLERS.join(', ')} or your own page like "controller.html", got ${JSON.stringify(raw.controller)}`);
    m.controller = 'none';
  }

  m.intro = intro(raw.intro, errors);

  // reactions: { hint: what the emoji do here, floats: false to hide the engine's floating emoji }
  m.reactions = { hint: '', floats: true };
  if (raw.reactions !== undefined) {
    const r = raw.reactions;
    if (!r || typeof r !== 'object' || Array.isArray(r) || Object.keys(r).some(k => !['hint', 'floats'].includes(k))) {
      errors.push('reactions must be a mapping with hint (text) and/or floats (true/false)');
    } else {
      if (r.hint !== undefined) {
        if (typeof r.hint !== 'string' || r.hint.length > 80) errors.push('reactions.hint must be text of at most 80 characters');
        else m.reactions.hint = r.hint.trim();
      }
      if (r.floats !== undefined) {
        if (typeof r.floats !== 'boolean') errors.push('reactions.floats must be true or false');
        else m.reactions.floats = r.floats;
      }
    }
  }

  m.buttons = null;   // null: the built-in pads show A and B
  if (raw.buttons === 'none') {
    m.buttons = [];   // no buttons: the d-pad or stick gets the whole screen
  } else if (raw.buttons !== undefined) {
    if (!Array.isArray(raw.buttons) || raw.buttons.length < 1 || raw.buttons.length > 6 ||
        raw.buttons.some(b => typeof b !== 'string' || !b.trim() || b.length > 16)) {
      errors.push('buttons must be a list of 1–6 short labels (each ≤ 16 characters), or "none"');
    } else {
      m.buttons = raw.buttons.map(b => b.trim());
    }
  }
  if (m.controller === 'buttons' && !m.buttons?.length) {
    errors.push('controller "buttons" needs a `buttons:` list of labels');
  }

  m.players = null;
  if (raw.players !== undefined && raw.players !== null) {
    m.players = players(raw.players, errors);
  } else if (m.controller !== 'none') {
    // A controller with no players block: anyone can drop in at any time.
    m.players = { min: 0, max: 32, join: 'anytime', lobby_seconds: 20 };
  }

  m.editors = [];
  if (raw.editors === 'anyone' || raw.editors === '*') {
    m.editors = ['*'];   // free for anyone to edit
  } else if (raw.editors !== undefined) {
    if (!Array.isArray(raw.editors) || raw.editors.some(e => e !== '*' && !(typeof e === 'string' && LOGIN_RE.test(e)))) {
      errors.push('editors must be a list of GitHub logins, or "anyone" to let anyone edit');
    } else {
      m.editors = raw.editors;
    }
  }

  m.entry = raw.entry ?? 'index.html';
  if (!isHtmlPath(m.entry)) {
    errors.push('entry must be a relative path to an .html file inside the piece folder');
    m.entry = 'index.html';
  }

  m.tags = [];
  if (raw.tags !== undefined) {
    if (!Array.isArray(raw.tags) || raw.tags.some(t => typeof t !== 'string' || t.length > 30)) {
      errors.push('tags must be a list of short strings');
    } else {
      m.tags = raw.tags;
    }
  }
  if (raw.notes !== undefined && typeof raw.notes !== 'string') errors.push('notes must be a string');
  m.notes = typeof raw.notes === 'string' ? raw.notes : '';

  // kind: declared, or inferred from how the piece plays
  if (raw.kind !== undefined && !KINDS.includes(raw.kind)) {
    errors.push(`kind must be one of ${KINDS.join(', ')} (vibe = just watch, toy = drop-in play, game = players, a winner)`);
  }
  const inferred = m.controller === 'none' && !m.players ? 'vibe'
    : (m.ends === 'self' || m.players?.join === 'lobby') ? 'game' : 'toy';
  m.kind = KINDS.includes(raw.kind) ? raw.kind : inferred;
  if (m.kind === 'vibe' && (m.controller !== 'none' || m.players)) errors.push('kind "vibe" means no phone controls: remove controller/players, or call it a toy');
  if (m.kind === 'game' && !m.players) errors.push('kind "game" needs players (a players block or a controller)');

  return { manifest: errors.length ? null : m, errors };
}

function isHtmlPath(v) {
  return typeof v === 'string' && HTML_PATH_RE.test(v) && !v.includes('..') && !v.startsWith('/');
}

// How the piece is introduced on the big screen.
//   overlay: info box over the running piece for `seconds` (default 15)
//   card:    full-screen title card for `seconds` (default 5) before the piece shows
//   none:    just a small title tag
function intro(raw, errors) {
  const out = { style: 'overlay', seconds: 15, hint: '' };
  if (raw === undefined || raw === null) return out;
  if (typeof raw === 'string') raw = { style: raw };
  if (typeof raw !== 'object' || Array.isArray(raw)) {
    errors.push('intro must be a mapping with style / seconds / hint');
    return out;
  }
  for (const k of Object.keys(raw)) {
    if (!INTRO_KEYS.includes(k)) errors.push(`unknown key "intro.${k}" (allowed: ${INTRO_KEYS.join(', ')})`);
  }
  if (raw.style !== undefined) {
    if (!INTRO_STYLES.includes(raw.style)) errors.push(`intro.style must be one of ${INTRO_STYLES.join(', ')}`);
    else out.style = raw.style;
  }
  const range = out.style === 'card' ? [2, 10, 5] : [3, 30, 15];
  out.seconds = range[2];
  if (raw.seconds !== undefined) {
    if (typeof raw.seconds !== 'number' || raw.seconds < range[0] || raw.seconds > range[1]) {
      errors.push(`intro.seconds must be from ${range[0]} to ${range[1]} for style "${out.style}"`);
    } else {
      out.seconds = raw.seconds;
    }
  }
  if (raw.hint !== undefined) {
    if (typeof raw.hint !== 'string' || raw.hint.length > 120) errors.push('intro.hint must be text of at most 120 characters');
    else out.hint = raw.hint.trim();
  }
  return out;
}

function text(v, key, max, errors, required) {
  if (v === undefined || v === null || v === '') {
    if (required) errors.push(`${key} is required`);
    return '';
  }
  if (typeof v !== 'string') {
    errors.push(`${key} must be text`);
    return '';
  }
  const t = v.trim();
  if (t.length > max) errors.push(`${key} must be at most ${max} characters (got ${t.length})`);
  return t;
}

function login(v, key, errors) {
  if (typeof v !== 'string' || !LOGIN_RE.test(v)) {
    const hint = typeof v === 'string' && v.startsWith('@') ? ', without the @' : ', the name in your github.com/<login> URL';
    errors.push(`${key} is required and must be a GitHub login (e.g. "octocat")${hint}; got ${JSON.stringify(v)}`);
    return '';
  }
  return v;
}

function players(raw, errors) {
  const p = { min: 1, max: 8, join: 'lobby', lobby_seconds: 20 };
  if (typeof raw !== 'object' || Array.isArray(raw)) {
    errors.push('players must be a mapping with min / max / join / lobby_seconds');
    return p;
  }
  for (const k of Object.keys(raw)) {
    if (!PLAYER_KEYS.includes(k)) errors.push(`unknown key "players.${k}" (allowed: ${PLAYER_KEYS.join(', ')})`);
  }
  const int = (k, lo, hi) => {
    if (raw[k] === undefined) return p[k];
    if (!Number.isInteger(raw[k]) || raw[k] < lo || raw[k] > hi) {
      errors.push(`players.${k} must be a whole number from ${lo} to ${hi}`);
      return p[k];
    }
    return raw[k];
  };
  p.min = int('min', 0, 64);
  p.max = int('max', 1, 64);
  if (p.min > p.max) errors.push('players.min cannot be more than players.max');
  if (raw.join !== undefined) {
    if (!['lobby', 'anytime'].includes(raw.join)) errors.push('players.join must be "lobby" or "anytime"');
    else p.join = raw.join;
  }
  p.lobby_seconds = int('lobby_seconds', 5, 60);
  return p;
}

// Who may change a piece: its author, listed editors, or anyone if editors has "*".
export function canEdit(manifest, login) {
  if (!manifest) return false;
  const who = String(login).toLowerCase();
  if (manifest.author.toLowerCase() === who) return true;
  return manifest.editors.some(e => e === '*' || e.toLowerCase() === who);
}
