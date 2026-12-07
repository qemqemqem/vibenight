// Per-piece play stats (ratings, skips, lingers, every emoji it has ever got),
// saved to DATA_DIR/stats.json.
//
// One entry per slug: { plays, fire, up, down, skips, lingers, crashes, emoji }.
//   fire / up / down: ratings (😍 Love / 👍 Like / 👎 Meh), one per phone per play,
//          the latest wins; they set the piece's rotation weight
//   emoji: { '🔥': 212, '😍': 31, … }: every reaction the piece has ever had (raw
//          taps, capped by the hub's per-phone rate limit). A file from before these
//          were counted gets its 😍 / 👍 / 👎 seeded from the stored ratings on load.
import fs from 'node:fs';
import path from 'node:path';

const RATING_EMOJI = { fire: '😍', up: '👍', down: '👎' };

export class Stats {
  constructor(file) {
    this.file = file;
    this.data = {};
    if (file && fs.existsSync(file)) this.data = JSON.parse(fs.readFileSync(file, 'utf8'));
    for (const s of Object.values(this.data)) s.emoji ??= seedEmoji(s);
    this.timer = null;
  }

  get(slug) {
    return this.data[slug] ?? null;
  }

  entry(slug) {
    return this.data[slug] ??= { plays: 0, fire: 0, up: 0, down: 0, skips: 0, lingers: 0, crashes: 0, emoji: {} };
  }

  recordPlay(slug, { ratings, skipped, lingers, crashed }) {
    const s = this.entry(slug);
    s.plays += 1;
    for (const r of ratings) s[r] += 1;
    if (skipped) s.skips += 1;
    if (crashed) s.crashes += 1;
    s.lingers += lingers;
    this.save();
  }

  // One emoji reaction to a piece.
  react(slug, emoji) {
    const e = this.entry(slug).emoji;
    e[emoji] = (e[emoji] ?? 0) + 1;
    this.save();
  }

  // Selection weight: liked pieces come up more, skipped ones less.
  weight(slug) {
    const s = this.data[slug];
    if (!s || s.plays === 0) return 1;
    const score = (2 * s.fire + s.up + 0.5 * s.lingers - 1.5 * s.down - s.skips) / s.plays;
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
