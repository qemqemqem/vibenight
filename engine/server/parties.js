// Parties: named sets of pieces. With one on (⚙️ Settings → What plays), the
// shuffle, requests and the phones' library stay inside it (director.js).
//
// parties/<slug>.yaml, next to library/:
//   title: NYE 2027        # required
//   emoji: 🎆              # default 🎉
//   pieces: [loop-racers]  # pieces in the party besides the tagged ones
//
// A piece also joins by itself, with the party's slug in its vibe.yaml `tags`, so
// a new piece needs no change here. The server rescans these with the library.
import fs from 'node:fs';
import path from 'node:path';
import YAML from 'yaml';
import { SLUG_RE } from './manifest.js';

const KEYS = ['title', 'emoji', 'pieces'];
const MAX_TAG = 30;   // vibe.yaml's limit: a longer slug couldn't be a tag

// A broken file still makes a party, named by its slug: its tagged pieces play on,
// and Settings shows the errors.
export function parseParty(slug, text) {
  const party = { slug, title: slug, emoji: '🎉', pieces: [], errors: [] };
  const wrong = msg => party.errors.push(`parties/${slug}.yaml: ${msg}`);
  if (slug.length > MAX_TAG) wrong(`the file name must be at most ${MAX_TAG} characters, to work as a tag`);
  let raw;
  try {
    raw = YAML.parse(text);
  } catch (e) {
    wrong(`not valid YAML: ${e.message.split('\n')[0]}`);
    return party;
  }
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    wrong('must be "key: value" lines');
    return party;
  }
  for (const k of Object.keys(raw)) if (!KEYS.includes(k)) wrong(`unknown key "${k}" (allowed: ${KEYS.join(', ')})`);
  if (typeof raw.title === 'string' && raw.title.trim() && raw.title.length <= 40) party.title = raw.title.trim();
  else wrong('needs a title of at most 40 characters');
  if (raw.emoji !== undefined) {
    if (typeof raw.emoji === 'string' && raw.emoji.trim() && raw.emoji.length <= 16) party.emoji = raw.emoji.trim();
    else wrong('emoji must be one emoji');
  }
  if (raw.pieces != null) {
    if (Array.isArray(raw.pieces) && raw.pieces.every(s => typeof s === 'string')) party.pieces = raw.pieces;
    else wrong('pieces must be a list of library folder names');
  }
  return party;
}

export function scanParties(dir) {
  if (!fs.existsSync(dir)) return [];
  return fs.readdirSync(dir, { withFileTypes: true })
    .filter(ent => ent.isFile() && ent.name.endsWith('.yaml') && SLUG_RE.test(ent.name.slice(0, -5)))
    .map(ent => parseParty(ent.name.slice(0, -5), fs.readFileSync(path.join(dir, ent.name), 'utf8')))
    .sort((a, b) => a.title.localeCompare(b.title));
}
