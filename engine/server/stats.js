// Per-piece play stats (ratings, skips, lingers), saved to DATA_DIR/stats.json.
import fs from 'node:fs';
import path from 'node:path';

export class Stats {
  constructor(file) {
    this.file = file;
    this.data = {};
    if (file && fs.existsSync(file)) this.data = JSON.parse(fs.readFileSync(file, 'utf8'));
    this.timer = null;
  }

  get(slug) {
    return this.data[slug] ?? null;
  }

  recordPlay(slug, { ratings, skipped, lingers, crashed }) {
    const s = this.data[slug] ??= { plays: 0, fire: 0, up: 0, down: 0, skips: 0, lingers: 0, crashes: 0 };
    s.plays += 1;
    for (const r of ratings) s[r] += 1;
    if (skipped) s.skips += 1;
    if (crashed) s.crashes += 1;
    s.lingers += lingers;
    this.save();
  }

  // Selection weight: liked pieces come up more, skipped ones less.
  weight(slug) {
    const s = this.data[slug];
    if (!s || s.plays === 0) return 1;
    const score = (2 * s.fire + s.up + 0.5 * s.lingers - 1.5 * s.down - s.skips) / s.plays;
    return Math.min(4, Math.max(0.25, 1 + score * 0.5));
  }

  save() {
    if (!this.file) return;
    clearTimeout(this.timer);
    this.timer = setTimeout(() => {
      fs.mkdirSync(path.dirname(this.file), { recursive: true });
      fs.writeFileSync(this.file, JSON.stringify(this.data, null, 2));
    }, 1000);
  }
}
