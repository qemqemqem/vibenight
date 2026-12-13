// Per-piece play stats (votes, skips, lingers, every emoji it has ever got),
// saved to DATA_DIR/stats.json.
//
// One entry per slug: { plays, score, voters, skips, lingers, crashes, emoji }.
//   score / voters: the sum of the phones' votes over every play, and how many
//          votes that was. A phone's vote on a play is the value of the last emoji
//          it sent that has one (engine/web/emoji.js: 😍 +2, 🔥 👍 … +1, 👎 −1.5).
//          The score sets the piece's rotation weight.
//   emoji: { '🔥': 212, '😍': 31, … }: how many times each emoji was sent to the
//          piece, counting each phone once per emoji per play.
//
// Older files load too: the 😍 / 👍 / 👎 ratings of a file from before emoji were
// counted seed its tally, and fire / up / down ratings become the score
// (2 × fire + up − 1.5 × down), which keeps every piece's weight as it was.
import fs from 'node:fs';
import path from 'node:path';

const RATING_EMOJI = { fire: '😍', up: '👍', down: '👎' };

export class Stats {
  constructor(file) {
    this.file = file;
    this.data = {};
    if (file && fs.existsSync(file)) this.data = JSON.parse(fs.readFileSync(file, 'utf8'));
    for (const s of Object.values(this.data)) {
      s.emoji ??= seedEmoji(s);
      if ('fire' in s) migrateRatings(s);
    }
    this.timer = null;
  }

  get(slug) {
    return this.data[slug] ?? null;
  }

  entry(slug) {
    return this.data[slug] ??= { plays: 0, score: 0, voters: 0, skips: 0, lingers: 0, crashes: 0, emoji: {} };
  }

  // votes: each phone's vote on this play (a number, see VALUES in engine/web/emoji.js)
  recordPlay(slug, { votes, skipped, lingers, crashed }) {
    const s = this.entry(slug);
    s.plays += 1;
    for (const v of votes) { s.score += v; s.voters += 1; }
    if (skipped) s.skips += 1;
    if (crashed) s.crashes += 1;
    s.lingers += lingers;
    this.save();
  }

  // A phone's vote on a play already recorded changes (a rating sent after the
  // play ended): before is its old vote's value, or null if it had none.
  revote(slug, before, after) {
    const s = this.entry(slug);
    if (before != null) { s.score -= before; s.voters -= 1; }
    s.score += after;
    s.voters += 1;
    this.save();
  }

  // An emoji sent to a piece (the director counts each phone once per emoji per play).
  react(slug, emoji) {
    const e = this.entry(slug).emoji;
    e[emoji] = (e[emoji] ?? 0) + 1;
    this.save();
  }

  // Selection weight: liked pieces come up more, skipped ones less.
  weight(slug) {
    const s = this.data[slug];
    if (!s || s.plays === 0) return 1;
    const score = (s.score + 0.5 * s.lingers - s.skips) / s.plays;
    return Math.min(4, Math.max(0.25, 1 + score * 0.5));
  }

  // Written at most once a second, so a steady stream of reactions can't hold it off.
  save() {
    if (!this.file || this.timer) return;
    this.timer = setTimeout(() => this.flush(), 1000);
  }

  // Write any pending change now (the server calls this as it stops).
  flush() {
    if (!this.timer) return;
    clearTimeout(this.timer);
    this.timer = null;
    fs.mkdirSync(path.dirname(this.file), { recursive: true });
    const tmp = `${this.file}.tmp`;
    fs.writeFileSync(tmp, JSON.stringify(this.data, null, 2));
    fs.renameSync(tmp, this.file);
  }
}

// The ratings a piece got before emoji were counted stand in for its 😍 / 👍 / 👎.
function seedEmoji(s) {
  const out = {};
  for (const [rating, e] of Object.entries(RATING_EMOJI)) if (s[rating] > 0) out[e] = s[rating];
  return out;
}

// Ratings from before every emoji was a vote become the score.
function migrateRatings(s) {
  s.score = 2 * s.fire + s.up - 1.5 * s.down;
  s.voters = s.fire + s.up + s.down;
  delete s.fire; delete s.up; delete s.down;
}
