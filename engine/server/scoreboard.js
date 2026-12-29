// Party points and highlights: what carries over from one game to the next.
//
//   points     : each player's total for the night. A play is worth up to MAX_PER_PLAY
//                to a player, so no single game decides the party.
//   highlights : moments games registered with vn.highlight(), kept for later nights too.
//
// The between-games show (director.js, web/show.js) is built from both by planShow():
// a podium, and sometimes a callback to an earlier highlight.
//
// Saved to DATA_DIR/scoreboard.json, with pictures in DATA_DIR/highlights/, so a
// server restart in the middle of a party loses nothing. Without a dir (tests) it
// lives in memory and pictures are dropped.
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';

export const MAX_PER_PLAY = 100;
export const PLACE_POINTS = [100, 80, 65, 55, 45, 40, 35, 30, 25, 20];   // 1st, 2nd, …; everyone after gets the last
export const PLAYED_POINTS = 10;          // on the scoreboard with nothing scored
export const HIGHLIGHTS_PER_PLAY = 6;
const MAX_HIGHLIGHTS = 300;
const MAX_IMAGE_BYTES = 400 * 1024;
const NIGHT_GAP_MS = 8 * 3600_000;        // this long with no points: the next ones start a new night
const PODIUM_ROWS = 8;

const emptyNight = () => ({ startedAt: 0, lastAt: 0, games: 0, sinceShow: 0, players: {}, lastShown: null });

export class Scoreboard {
  constructor(dir = null, { now = Date.now, rng = Math.random } = {}) {
    this.now = now;
    this.rng = rng;
    this.dir = dir;
    this.file = dir && path.join(dir, 'scoreboard.json');
    this.imageDir = dir && path.join(dir, 'highlights');
    const saved = this.file && fs.existsSync(this.file) ? JSON.parse(fs.readFileSync(this.file, 'utf8')) : {};
    this.night = saved.night ?? emptyNight();
    this.highlights = saved.highlights ?? [];
    this.timer = null;
  }

  // The night's scores, or fresh ones once nobody has scored for NIGHT_GAP_MS.
  tonight() {
    if (this.night.lastAt && this.now() - this.night.lastAt > NIGHT_GAP_MS) this.night = emptyNight();
    return this.night;
  }

  reset() {
    this.night = emptyNight();
    this.save();
  }

  // A play is over: add what each player earned. players: [{ id, name, points }].
  award(players) {
    const n = this.tonight();
    const t = this.now();
    n.startedAt ||= t;
    n.lastAt = t;
    n.games += 1;
    for (const { id, name, points } of players) {
      // look: a number that stays theirs all night; the show draws their character and colour from it
      const p = n.players[id] ??= { name, look: Object.keys(n.players).length, points: 0, games: 0 };
      p.name = name;
      p.points += points;
      p.games += 1;
    }
    this.save();
  }

  // A play that gave points or registered a highlight: the show comes after every few of these.
  countGame() {
    this.tonight().sinceShow += 1;
    this.save();
  }

  rename(id, name) {
    const p = this.tonight().players[id];
    if (!p || p.name === name) return;
    p.name = name;
    this.save();
  }

  // Everyone with points, best first; equal points share a rank.
  standings() {
    const rows = Object.entries(this.tonight().players)
      .map(([id, p]) => ({ id, name: p.name, look: p.look, points: p.points, games: p.games }))
      .sort((a, b) => b.points - a.points || a.look - b.look);
    rows.forEach((r, i) => { r.rank = i && rows[i - 1].points === r.points ? rows[i - 1].rank : i + 1; });
    return rows;
  }

  // One phone's own line: { points, rank, of, look }, or null before it has any.
  standingOf(id) {
    const rows = this.standings();
    const r = rows.find(x => x.id === id);
    return r ? { points: r.points, rank: r.rank, of: rows.length, look: r.look } : null;
  }

  // ---- highlights ------------------------------------------------------------
  // h: { slug, title } of the piece, and what cleanHighlight() returns
  addHighlight(h) {
    const id = `${this.now().toString(36)}-${crypto.randomBytes(4).toString('hex')}`;
    this.highlights.push({
      id, at: this.now(), shown: 0, shownAt: 0,
      slug: h.slug, title: h.title,
      text: h.text, emoji: h.emoji, big: h.big,
      players: h.players,
      image: this.saveImage(id, h.image),
    });
    while (this.highlights.length > MAX_HIGHLIGHTS) this.dropImage(this.highlights.shift());
    this.save();
  }

  saveImage(id, image) {
    if (!image || !this.imageDir) return null;
    const name = `${id}.${image.type}`;
    fs.mkdirSync(this.imageDir, { recursive: true });
    fs.writeFileSync(path.join(this.imageDir, name), image.bytes);
    return name;
  }

  dropImage(h) {
    if (h.image && this.imageDir) fs.rmSync(path.join(this.imageDir, h.image), { force: true });
  }

  isTonight(h) {
    return this.now() - h.at < NIGHT_GAP_MS || (this.night.startedAt > 0 && h.at >= this.night.startedAt);
  }

  // A moment to call back to: from before the last play, not shown yet tonight. Tonight's,
  // the big ones, ones with a picture, and ones about someone in the room come up more.
  pickHighlight({ before = this.now(), inRoom = new Set() } = {}) {
    const recently = h => h.shownAt && this.now() - h.shownAt < NIGHT_GAP_MS;
    const pool = this.highlights.filter(h => h.at <= before && !recently(h));
    const weight = h => (this.isTonight(h) ? 4 : 1) * (h.big ? 3 : 1) * (h.image ? 1.5 : 1)
      * (h.players.some(p => inRoom.has(p.id)) ? 2 : 1) / (1 + h.shown);
    let r = this.rng() * pool.reduce((a, h) => a + weight(h), 0);
    for (const h of pool) {
      r -= weight(h);
      if (r <= 0) return h;
    }
    return pool.at(-1) ?? null;
  }

  // ---- the show ----------------------------------------------------------------
  // The beats of the next show, or null when there's nothing to say.
  //   before     : callbacks come from before this time (the last play's start)
  //   inRoom     : ids of the phones connected now
  //   minPlayers : a podium needs this many people with points
  //   memory     : the chance a podium comes with a callback (without a podium it always does)
  planShow({ before = this.now(), inRoom = new Set(), minPlayers = 2, memory = 1 } = {}) {
    const n = this.tonight();
    const rows = this.standings();
    const beats = [];
    const podium = rows.length >= minPlayers;
    const h = !podium || this.rng() < memory ? this.pickHighlight({ before, inRoom }) : null;
    if (h) {
      h.shown += 1;
      h.shownAt = this.now();
      beats.push({
        type: 'memory', at: h.at, tonight: this.isTonight(h), title: h.title,
        text: h.text, emoji: h.emoji, image: h.image && `/highlights/${h.image}`,
        // tonight's character, if they've scored since; else the name alone
        players: h.players.map(p => ({ name: n.players[p.id]?.name ?? p.name, look: n.players[p.id]?.look ?? null })),
      });
    }
    if (podium) {
      const before = n.lastShown;
      const shown = rows.map(r => {
        const was = before?.[r.id];
        return { name: r.name, look: r.look, points: r.points, rank: r.rank, gained: r.points - (was?.points ?? 0), moved: was ? was.rank - r.rank : null };
      });
      beats.push({ type: 'podium', line: emcee(shown, { first: !before, games: n.games, rng: this.rng }), rows: shown.slice(0, PODIUM_ROWS), more: Math.max(0, rows.length - PODIUM_ROWS) });
      n.lastShown = Object.fromEntries(rows.map(r => [r.id, { points: r.points, rank: r.rank }]));
    }
    if (!beats.length) return null;
    n.sinceShow = 0;
    this.save();
    return beats;
  }

  save() {
    if (!this.file || this.timer) return;
    this.timer = setTimeout(() => this.flush(), 1000);
    this.timer.unref?.();
  }

  flush() {
    if (!this.timer) return;   // nothing new to save
    clearTimeout(this.timer);
    this.timer = null;
    fs.mkdirSync(this.dir, { recursive: true });
    const tmp = `${this.file}.tmp`;
    fs.writeFileSync(tmp, JSON.stringify({ night: this.night, highlights: this.highlights }));
    fs.renameSync(tmp, this.file);
  }
}

// Party points for a finished game from its scoreboard rows (best first), when it
// didn't say itself: by place. Equal scores share a place; nothing scored is worth
// PLAYED_POINTS, so a game nobody scored in doesn't crown everyone.
export function placePoints(rows) {
  const out = new Map();
  let place = 0;
  rows.forEach((r, i) => {
    const prev = rows[i - 1];
    if (!prev || r.score === '' || r.score !== prev.score) place = i;
    const nothing = typeof r.score === 'number' && r.score <= 0;
    if (!out.has(r.id)) out.set(r.id, nothing ? PLAYED_POINTS : PLACE_POINTS[Math.min(place, PLACE_POINTS.length - 1)]);
  });
  return out;
}

// What a piece sent as a highlight, checked: { text, emoji, big, players, image } or null.
// known: id → name for everyone who has been in this play.
export function cleanHighlight(raw, known) {
  if (!raw || typeof raw !== 'object' || typeof raw.text !== 'string') return null;
  const text = raw.text.replace(/\s+/g, ' ').trim().slice(0, 140);
  if (!text) return null;
  const ids = (Array.isArray(raw.players) ? raw.players : []).filter(id => known.has(id));
  return {
    text,
    emoji: typeof raw.emoji === 'string' ? raw.emoji.slice(0, 8) : '',
    big: raw.big === true,
    players: [...new Set(ids)].slice(0, 6).map(id => ({ id, name: known.get(id) })),
    image: cleanImage(raw.image),
  };
}

// A picture as a data URL → { type, bytes }, only if the bytes really are that kind of picture.
const MAGIC = {
  jpeg: b => b[0] === 0xff && b[1] === 0xd8,
  png: b => b.subarray(1, 4).toString('latin1') === 'PNG',
  webp: b => b.subarray(0, 4).toString('latin1') === 'RIFF' && b.subarray(8, 12).toString('latin1') === 'WEBP',
};
function cleanImage(url) {
  const m = typeof url === 'string' && /^data:image\/(jpeg|png|webp);base64,([A-Za-z0-9+/=]+)$/.exec(url);
  if (!m) return null;
  const bytes = Buffer.from(m[2], 'base64');
  if (bytes.length > MAX_IMAGE_BYTES || !MAGIC[m[1]](bytes)) return null;
  return { type: m[1] === 'jpeg' ? 'jpg' : m[1], bytes };
}

// The line over the podium: the most interesting true thing about the scores.
export function emcee(rows, { first = false, games = 0, rng = Math.random } = {}) {
  const pick = list => list[Math.floor(rng() * list.length)];
  const [a, b] = rows;
  const pts = n => `${n} point${n === 1 ? '' : 's'}`;
  if (!b) return `${a.name} has the podium all to themselves`;
  const top = rows.filter(r => r.rank === 1);
  if (top.length > 2) return `${top.length} people are tied at the top`;
  if (top.length === 2) return `${a.name} and ${b.name} are tied at the top`;
  if (first) return `${a.name} leads after ${games === 1 ? 'the first game' : `${games} games`}`;
  if (a.moved > 0) return pick([`${a.name} takes the lead!`, `There's a new leader: ${a.name}`]);
  const gap = a.points - b.points;
  if (gap <= 25) return pick([`Only ${pts(gap)} between ${a.name} and ${b.name}`, `${b.name} is ${pts(gap)} behind ${a.name}`]);
  const climber = rows.filter(r => r.moved >= 2).sort((x, y) => y.moved - x.moved)[0];
  if (climber) return `${climber.name} climbs ${climber.moved} places`;
  const newcomer = rows.find(r => r.moved === null && r.rank <= 3);
  if (newcomer) return `${newcomer.name} walks straight onto the podium`;
  if (a.points >= b.points * 1.6) return pick([`Can anyone catch ${a.name}?`, `${a.name} is ${pts(gap)} clear`]);
  const best = [...rows].sort((x, y) => y.gained - x.gained)[0];
  if (best !== a && best.gained > 0) return `${best.name} picked up the most since last time: ${best.gained}`;
  return pick([`${a.name} holds on to the lead`, `Still ${a.name} on top`]);
}
