// Warmth: how many different people a piece brought together. Anyone who
// played it, reacted to it, lingered on it or asked for it counts once, so a
// piece is warm because a lot of the room gathered around it, not because a few
// people tapped hard. There are no negative numbers: a piece nobody gathered
// around yet is a resting ember, waiting to be rekindled by a remix.
import fs from 'node:fs';
import path from 'node:path';

const LAUGHS = new Set(['😂', '🤯', '🎉', '😍', '❤️', '👏']);

export class Warmth {
  constructor(dataDir) {
    this.file = dataDir ? path.join(dataDir, 'warmth.json') : null;
    this.data = {};   // slug → { people: { id: name }, laughs, lingers, plays: Set-like count, firstAt, lastAt }
    this.timer = null;
    try { if (this.file && fs.existsSync(this.file)) this.data = JSON.parse(fs.readFileSync(this.file, 'utf8')); } catch { this.data = {}; }
  }

  // Someone did something with a piece while it played.
  touch(slug, phoneId, name, kind, emoji) {
    if (!slug || !phoneId) return;
    const e = this.data[slug] ??= { people: {}, laughs: 0, lingers: 0, firstAt: Date.now(), lastAt: 0 };
    e.people[phoneId] = (name || e.people[phoneId] || 'a guest').slice(0, 20);
    if (kind === 'react' && LAUGHS.has(emoji)) e.laughs++;
    if (kind === 'linger') e.lingers++;
    e.lastAt = Date.now();
    this.save();
  }

  get(slug) {
    const e = this.data[slug];
    if (!e) return { people: 0, names: [], laughs: 0, lingers: 0 };
    const names = Object.values(e.people);
    return { people: names.length, names: [...new Set(names)], laughs: e.laughs, lingers: e.lingers };
  }

  // Everyone a set of pieces brought together, counted once (a family's reach).
  reach(slugs) {
    const ids = new Set();
    for (const s of slugs) for (const id of Object.keys(this.data[s]?.people ?? {})) ids.add(id);
    return ids.size;
  }

  save() {
    if (!this.file || this.timer) return;
    this.timer = setTimeout(() => {
      this.timer = null;
      fs.mkdirSync(path.dirname(this.file), { recursive: true });
      fs.writeFileSync(this.file, JSON.stringify(this.data));
    }, 1000);
  }
}
