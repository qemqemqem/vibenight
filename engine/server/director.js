// The director decides what plays on the big screen, and when it moves on.
//
// Phases of one play:   intro → (lobby) → playing → outro → next intro
//   intro   : the piece loads (and, with intro.style: card, a title card shows);
//             ends once the piece calls vn.ready(), so the clock starts when it's visible
//   lobby   : join countdown over the running piece (players.join: lobby); it gathers
//             the starting set, and joining stays open afterwards (up to players.max)
//   playing : runs until the clock runs out (ends: timer), vn.end() (ends: self), or a skip
//
// The clock is paced by the room: it runs fast (idleRate) when no phone is doing
// anything, at 1x with one engaged phone, and slows towards busyRate as more
// phones join in. A self-ending game with players also ends once nobody has
// touched a controller for idleEndSeconds. Phones' skip votes speed the clock up on
// top of that, × (1 + skipBoost × votes / needed), and at `needed` votes the piece is
// skipped. The projector's own Skip doesn't vote: it moves on at once.
//   outro   : a quick crossfade, or a few seconds of result overlay if the piece sent one
//
// Library mode (this.pinned): the piece the host pinned or picked from the library
// stays on, with no clock, and starts over if it ends, until they pick another.
//
// A party's finale (this.finale) is pinned the same way, by itself, from its start to
// its end. Meanwhile nobody can change what's on, the host included: checkFinale().
//
// Every few games that gave party points, a show comes between two pieces (phase
// 'show', with no play): the podium, and sometimes a highlight from an earlier
// game. Points and highlights are kept by the scoreboard (scoreboard.js).
//
// Toys and games need someone to play them: while no phone in the room is in use,
// the rotation is Vibes only (someoneHere()).
//
// The director is plain state + a tick(); the hub wires it to sockets.
// Time comes from an injected clock so tests can drive it.

import { defaultSettings, validateSettings, SETTINGS } from './settings.js';
import { VALUES } from '../web/emoji.js';
import { byline } from '../web/byline.js';
import { Scoreboard, placePoints, cleanHighlight, MAX_PER_PLAY, HIGHLIGHTS_PER_PLAY } from './scoreboard.js';
import { cleanSource, withSource } from './sources.js';

export const PALETTE = [
  '#ff5d5d', '#4dabff', '#ffd23f', '#4ce08a', '#c77dff', '#ff9f43',
  '#00d2d3', '#ff6bcb', '#a3e635', '#f8fafc', '#fb7185', '#38bdf8',
];
export const PALETTE_NAMES = ['red', 'blue', 'yellow', 'green', 'purple', 'orange', 'cyan', 'pink', 'lime', 'white', 'rose', 'sky'];

// Live-tunable settings (settings.js) plus a few fixed internals.
const DEFAULTS = {
  ...defaultSettings(),
  readyTimeoutSeconds: 50,  // start anyway if vn.ready() never comes (the host watchdog reports it first, at 45 s)
  resultSeconds: 6,         // outro with a result (winner / scores)
  noticeSeconds: 2.5,       // outro with a notice ("Nobody joined", "Crashed")
  activitySeconds: 8,       // how far back interaction counts for the pace
  dropAfterSeconds: 20,     // a player whose phone is gone this long leaves the game
  podiumSeconds: 13,        // the between-games show: how long the podium stays up …
  memorySeconds: 9,         // … and a highlight
  memoryChance: 0.6,        // how often a podium comes with a highlight
  showWhileLooping: false,  // dev: the show also comes while looping one piece (npm run dev -- <slug> --show)
  only: null,               // pin rotation to one slug (dev, smoke)
  hold: false,              // dev: don't run the clock (the piece plays until it ends itself or you skip)
  recentWindow: 3,          // don't repeat any of the last N pieces in the shuffle
};

export class Director {
  constructor({ now = Date.now, rng = Math.random, stats = null, board = new Scoreboard(null, { now, rng }), config = {} } = {}) {
    this.now = now;
    this.rng = rng;
    this.cfg = { ...DEFAULTS, ...config };
    this.stats = stats;            // Stats store (or null in tests)
    this.board = board;            // the night's party points, and highlights to call back to
    this.sources = [];             // facts given, newest first, with links to check them (sources.js)
    this.show = null;              // the between-games show while it's on: { id, startedAt, endsAt, beats }
    this.showNext = false;         // the host asked for the standings after this piece
    this.pieces = new Map();       // slug → { slug, manifest, version, errors, broken }
    this.parties = new Map();      // slug → { slug, title, emoji, pieces, errors } (parties.js)
    this.hidden = new Set();
    this.fresh = new Set();        // new or updated since last played
    this.phones = new Map();       // id → { id, name, github, sockets }
    this.hostsReady = 0;
    this.awake = false;            // someoneHere(), as of the last tick
    this.phase = 'idle';
    this.play = null;
    this.playSeq = 0;
    this.queue = [];               // [{ slug, by, byName }]
    this.planned = null;           // the next shuffle pick, rolled ahead so phones can show it
    this.finale = null;            // the party's finale while it's on: { piece, from, to }
    this.pinned = null;            // host picked a piece from the projector's library: it stays, no rotation
    this.history = [];
    this.paused = false;
    this.pausedAt = 0;
    this.listeners = new Set();
  }

  // ---- events -------------------------------------------------------------
  on(fn) { this.listeners.add(fn); return () => this.listeners.delete(fn); }
  emit(ev) { for (const fn of this.listeners) fn(ev); }
  changed() { this.emit({ type: 'state' }); }
  toast(text, extra = {}) { if (!this.finale) this.emit({ type: 'toast', text, ...extra }); }
  tellPhone(phoneId, msg) { this.emit({ type: 'toPhone', phoneId, msg }); }

  // ---- live settings ------------------------------------------------------
  settings() {
    return Object.fromEntries(Object.keys(SETTINGS).map(k => [k, this.cfg[k]]));
  }

  updateSettings(patch) {
    const { clean, errors } = validateSettings(patch);
    if (clean.party && !this.parties.has(clean.party)) {
      errors.push(`no party called "${clean.party}"`);
      delete clean.party;
    }
    Object.assign(this.cfg, clean);
    if (this.cfg.minSeconds > this.cfg.maxSeconds) this.cfg.maxSeconds = this.cfg.minSeconds;
    if (Object.keys(clean).length) {
      if (['party', 'playVibes', 'playToys', 'playGames'].some(k => k in clean)) this.planned = null;
      if (clean.party) this.dropOutsideRequests();
      this.emit({ type: 'settings' });
      this.changed();
    }
    return errors;
  }

  // How long a piece runs at 1× pace, after the room-wide limits.
  effectiveSeconds(m) {
    if (m.ends === 'self') return Math.min(m.seconds, this.cfg.maxGameSeconds);
    return Math.min(this.cfg.maxSeconds, Math.max(this.cfg.minSeconds, m.seconds));
  }

  // ---- library ------------------------------------------------------------
  setPieces(list, { initial = false } = {}) {
    const seen = new Set();
    for (const p of list) {
      seen.add(p.slug);
      const old = this.pieces.get(p.slug);
      if (!old) {
        this.pieces.set(p.slug, { ...p, broken: 0 });
        if (!initial && p.manifest) {
          this.fresh.add(p.slug);
          const party = this.party();
          this.toast(`🆕 New: ${p.manifest.title} by ${this.bylineOf(p)}${this.inParty(p) ? '' : ` · tag it ${party.slug} to play it at ${party.title}`}`);
        }
      } else if (old.version !== p.version) {
        this.pieces.set(p.slug, { ...p, broken: 0 });
        if (!initial && p.manifest) {
          this.fresh.add(p.slug);
          this.toast(`✨ Updated: ${p.manifest.title} by ${this.bylineOf(p)}`);
        }
      }
    }
    for (const slug of [...this.pieces.keys()]) {
      if (!seen.has(slug)) { this.pieces.delete(slug); this.fresh.delete(slug); }
    }
    this.queue = this.queue.filter(q => this.pieces.has(q.slug));
    if (this.pinned && !this.pieces.get(this.pinned)?.manifest) this.pinned = null;
    if (this.planned && !this.pieces.get(this.planned)?.manifest) this.planned = null;
    this.emit({ type: 'library' });
    this.changed();
  }

  kindOn(kind) {
    return { vibe: this.cfg.playVibes, toy: this.cfg.playToys, game: this.cfg.playGames }[kind] !== false;
  }

  // ---- parties (parties.js) -------------------------------------------------
  setParties(list) {
    const next = new Map(list.map(p => [p.slug, p]));
    if (JSON.stringify([...next]) === JSON.stringify([...this.parties])) return;
    this.parties = next;
    this.planned = null;
    this.emit({ type: 'library' });   // the library message carries the parties too
    this.changed();
  }

  // The party that's on, or null for everything. If its file goes missing, its
  // tagged pieces are still a party: guests never fall back to the whole library.
  party() {
    const slug = this.cfg.party;
    if (!slug || this.cfg.only) return null;
    return this.parties.get(slug) ?? { slug, title: slug, emoji: '🎉', pieces: [], errors: [`parties/${slug}.yaml is missing`] };
  }

  inParty(p, party = this.party()) {
    return !party || party.pieces.includes(p.slug) || !!p.manifest?.tags.some(t => t.toLowerCase() === party.slug);
  }

  // Every party the host can pick, with what's wrong with each.
  partyList() {
    const on = this.party();
    const list = [...this.parties.values(), ...(on && !this.parties.has(on.slug) ? [on] : [])];
    return list.map(({ slug, title, emoji, pieces, finale, errors }) => ({
      slug, title, emoji,
      errors: [...errors, ...[...pieces, ...(finale ? [finale.piece] : [])].filter(s => !this.pieces.has(s)).map(s => `no piece called "${s}"`)],
    }));
  }

  // From its start to its end, the party's finale is all that plays: it cuts in on whatever
  // is on, and votes, requests and the host's controls do nothing (locked()). Switching the
  // party off in Settings ends it early.
  checkFinale(t) {
    const f = this.party()?.finale;
    const on = f && t >= f.from && t < f.to && this.pieces.get(f.piece)?.manifest ? f : null;
    if (on?.piece === this.finale?.piece) return;
    this.finale = null;            // so that the host's controls below work
    this.setPaused(false);
    this.showNext = false;
    this.admin('unpin');
    if (on) this.admin('pin', on.piece);
    else this.moveOn();
    this.finale = on;
    this.changed();
  }

  // Host actions the finale rules out: all that change what's on.
  locked(action) {
    return !!this.finale && ['next', 'play', 'pin', 'unpin', 'hide', 'pause', 'standings'].includes(action);
  }

  // A party just went on: guests' requests from outside it won't play, so tell them.
  dropOutsideRequests() {
    const party = this.party();
    this.queue = this.queue.filter(q => {
      const p = this.pieces.get(q.slug);
      if (q.by === 'admin' || q.host || this.inParty(p, party)) return true;
      this.tellPhone(q.by, { t: 'toast', text: `${party.emoji} ${party.title} is on, so ${p.manifest?.title ?? q.slug} won't play now` });
      return false;
    });
  }

  // anyKind: explicit "play next" requests ignore the Vibes/Toys/Games filter
  // anyEnabled: the host's "play now" also plays pieces marked enabled: false
  // anyParty: the host's picks also play from outside the party that's on
  eligible({ anyKind = false, anyEnabled = false, anyParty = false } = {}) {
    const phones = this.connectedPhones();
    const party = this.party();
    const out = [];
    for (const p of this.pieces.values()) {
      if (!p.manifest || this.hidden.has(p.slug) || p.broken >= 2) continue;
      if (!anyEnabled && p.manifest.enabled === false && !this.cfg.only) continue;
      if (!anyParty && !this.inParty(p, party)) continue;
      if (!anyKind && !this.kindOn(p.manifest.kind) && !this.cfg.only) continue;
      if (this.pinned && p.slug !== this.pinned) continue;
      if (this.cfg.only && p.slug !== this.cfg.only) continue;
      const min = p.manifest.players?.min ?? 0;
      if (min > phones && !this.cfg.only && !this.pinned) continue;
      out.push(p);
    }
    // Nobody's here: Vibes only. With none to play (the party has none, or the host
    // turned them off), the rest carry on rather than leave the screen empty.
    if (!anyKind && !this.cfg.only && !this.pinned && !this.someoneHere()) {
      const vibes = out.filter(p => p.manifest.kind === 'vibe');
      if (vibes.length) return vibes;
    }
    return out;
  }

  // ---- phones & hosts -----------------------------------------------------
  phoneConnected(id, profile) {
    // a phone someone has just opened counts as active (profile.here); a reconnect by itself doesn't
    const isNew = !this.phones.has(id);
    const ph = this.phones.get(id) ?? { id, name: 'Guest', github: '', sockets: 0, lastActive: this.now(), booted: null };
    ph.sockets += 1;
    ph.goneAt = 0;
    if (profile?.here) ph.lastActive = this.now();
    if (profile) this.setProfile(id, profile, ph);
    this.phones.set(id, ph);
    if (isNew) this.welcome(id);
    this.changed();
  }
  // Someone new mid-piece (a phone arriving, or joining the game): more time, once per phone per play.
  welcome(phoneId) {
    const p = this.play;
    if (!p || this.phase !== 'playing' || p.welcomed.has(phoneId)) return;
    p.welcomed.add(phoneId);
    if (this.cfg.newcomerSeconds > 0) p.total += this.cfg.newcomerSeconds;
  }
  phoneDisconnected(id) {
    const ph = this.phones.get(id);
    if (!ph) return;
    ph.sockets = Math.max(0, ph.sockets - 1);
    if (ph.sockets === 0) ph.goneAt = this.now();
    this.changed();
  }

  // Players whose phone has been offline for dropAfterSeconds leave the game.
  dropGonePlayers(t) {
    const p = this.play;
    if (!p) return;
    for (const id of [...p.players.keys()]) {
      const ph = this.phones.get(id);
      if (ph && ph.sockets === 0 && t - ph.goneAt >= this.cfg.dropAfterSeconds * 1000) this.leave(id);
    }
  }
  setProfile(id, { name, github }, ph = this.phones.get(id)) {
    if (!ph) return;
    if (typeof name === 'string' && name.trim()) ph.name = name.trim().slice(0, 20);
    if (typeof github === 'string') ph.github = github.trim().replace(/^@/, '').slice(0, 39);
    const pl = this.play?.players.get(id);
    if (pl) pl.name = ph.name;
    if (this.play?.known.has(id)) this.play.known.set(id, ph.name);
    this.board.rename(id, ph.name);
    this.changed();
  }
  // Phones in the room: connected, and not booted by the host (a booted phone
  // counts again once its owner taps Rejoin).
  connectedPhones() {
    let n = 0;
    for (const ph of this.phones.values()) if (ph.sockets > 0 && !ph.booted) n++;
    return n;
  }
  // Is anyone here to play? Someone is while a phone is connected and has been used in
  // the last phoneIdleMinutes. A closed tab or a locked phone disconnects by itself; the
  // time limit is for a page left open on a table.
  someoneHere(t = this.now()) {
    const since = t - this.cfg.phoneIdleMinutes * 60_000;
    return [...this.phones.values()].some(ph => ph.sockets > 0 && !ph.booted && ph.lastActive >= since);
  }
  // Someone did something on this phone (the hub calls this for each message it sends).
  phoneActive(id) {
    const ph = this.phones.get(id);
    if (ph) ph.lastActive = this.now();
  }
  isBooted(id) {
    return !!this.phones.get(id)?.booted;
  }
  setHostsReady(n) {
    this.hostsReady = n;
    this.changed();
  }
  votesNeeded() {
    return Math.max(1, Math.ceil(this.connectedPhones() * this.cfg.skipFraction));
  }

  // ---- the clock ----------------------------------------------------------
  tick() {
    const t = this.now();
    this.checkFinale(t);
    if (this.paused) return;
    if (this.phase !== 'idle') this.dropGonePlayers(t);
    // someone arrived, or the last one left: what's up next is picked again
    const awake = this.someoneHere(t);
    if (awake !== this.awake) { this.awake = awake; this.planned = null; this.changed(); }
    switch (this.phase) {
      case 'idle':
        if (this.hostsReady > 0) this.startNext();
        break;
      case 'intro':
        if ((this.play.ready && t >= this.play.phaseEndsAt) || t >= this.play.readyDeadline) {
          if (this.needsLobby()) this.enterLobby();
          else this.enterPlaying();
        }
        break;
      case 'lobby':
        if (this.paceLobby(t)) this.changed();   // the votes needed can change too, as phones come and go
        if (t >= this.play.phaseEndsAt) {
          const n = this.play.players.size;
          const min = this.play.manifest.players.min;
          if (n >= min && (n > 0 || min === 0)) this.enterPlaying();
          else this.enterOutro(n === 0 ? 'Nobody joined' : `Needed ${min} players`);
        }
        break;
      case 'playing': {
        const p = this.play;
        this.advanceClock(t);
        const rate = this.paceRate(t);
        if (Math.abs(rate - p.rate) > 0.04) { p.rate = rate; this.changed(); }
        // keep clients' idle countdown honest: resend once input has moved on 4 s past what they know
        else if (this.idleEnds() && p.lastInput - (p.lastInputSent ?? 0) >= 4000) this.changed();
        const timeUp = p.progress >= p.total && !this.pinned;   // Library mode has no time limit
        if (timeUp && this.holdOn(p, t)) {
          // time's up, but people are still in it: stay until the room settles
          if (!p.holdingSince) { p.holdingSince = t; this.changed(); }
        } else if (timeUp) {
          this.enterOutro(p.manifest.ends === 'self' ? 'Time limit reached' : null);
        } else if (this.idleEnds() && t - p.lastInput >= this.cfg.idleEndSeconds * 1000) {
          this.enterOutro("Nobody's playing");
        }
        break;
      }
      case 'outro':
        if (t >= this.play.phaseEndsAt) this.afterOutro();
        break;
      case 'show':
        if (t >= this.show.endsAt) this.startNext();
        break;
    }
  }

  setPaused(paused) {
    if (paused === this.paused) return;
    const t = this.now();
    if (paused) {
      if (this.phase === 'playing') this.advanceClock(t);
      this.paused = true;
      this.pausedAt = t;
    } else {
      const d = t - this.pausedAt;
      this.paused = false;
      if (this.play) {
        if (this.play.phaseEndsAt) this.play.phaseEndsAt += d;
        this.play.lastTick = t;
        this.play.lastInput += d;
      }
      if (this.show) { this.show.startedAt += d; this.show.endsAt += d; }
    }
    this.changed();
  }

  // ---- pacing -------------------------------------------------------------
  // Any phone engagement counts towards the pace: controller input, reactions,
  // linger votes, joins. Skip votes don't.
  noteActivity(phoneId, { input = false, pace = true } = {}) {
    const t = this.now();
    const ph = this.phones.get(phoneId);
    if (ph && pace) {
      ph.recent ??= [];
      ph.recent.push(t);
      if (ph.recent.length > 4) ph.recent.shift();
    }
    if (input && this.play?.players.has(phoneId)) {
      const quietFor = t - this.play.lastInput;
      this.play.lastInput = t;
      // the projector may be showing the "ending soon" warning: clear it now
      if (this.phase === 'playing' && this.idleEnds() && quietFor > (this.cfg.idleEndSeconds - 10) * 1000) this.changed();
    }
  }

  // holdWhileActive: a timer piece whose time is up stays on while anyone is still
  // playing or reacting, and moves on once nobody has for settleSeconds (or after
  // holdMaxSeconds of overtime). Skip votes still skip it, and the host's → still moves on.
  holdOn(p, t) {
    if (!this.cfg.holdWhileActive || p.manifest.ends === 'self' || p.skip.size) return false;
    if (p.holdingSince && t - p.holdingSince >= this.cfg.holdMaxSeconds * 1000) return false;
    let last = p.players.size ? p.lastInput : 0;
    for (const ph of this.phones.values()) if (ph.recent?.length) last = Math.max(last, ph.recent.at(-1));
    return t - last < this.cfg.settleSeconds * 1000;
  }

  // Engagement: each phone counts up to 1 (4+ events in the window).
  activity(t = this.now()) {
    const since = t - this.cfg.activitySeconds * 1000;
    let s = 0;
    for (const ph of this.phones.values()) {
      if (!ph.recent) continue;
      s += ph.recent.filter(x => x >= since).length / 4;
    }
    return s;
  }

  // The clock speed: the room's pace, sped up by skip votes.
  paceRate(t = this.now()) {
    return Math.round(this.roomRate(t) * this.skipSpeedup() * 100) / 100;
  }

  roomRate(t = this.now()) {
    // Self-ending games end themselves (and idle out on their own): their cap runs in real time.
    if (this.play?.manifest.ends === 'self') return 1;
    const { idleRate, busyRate } = this.cfg;
    const s = this.activity(t);
    const busyAt = Math.max(3, 0.3 * this.connectedPhones());   // "busy" grows with the room
    const r = s <= 1 ? idleRate + (1 - idleRate) * s : 1 - (1 - busyRate) * Math.min(1, (s - 1) / (busyAt - 1));
    return Math.max(busyRate, Math.min(idleRate, r));
  }

  // Each skip vote speeds the piece up: one vote of three, at skipBoost 2, is 1.67×.
  // (For a self-ending game that shortens its time cap; its own play isn't touched.)
  skipSpeedup() {
    if (this.pinned) return 1;   // a pinned piece holds its clock: enough votes restart it, but none speed it up
    const votes = this.play?.skip.size ?? 0;
    return 1 + this.cfg.skipBoost * Math.min(1, votes / this.votesNeeded());
  }

  advanceClock(t) {
    const p = this.play;
    if (this.paused) return;
    if (this.cfg.hold || this.pinned) { p.lastTick = t; return; }   // dev / picked by the host: no time limit
    p.progress += ((t - p.lastTick) / 1000) * p.rate;
    p.lastTick = t;
  }

  idleEnds() {
    const m = this.play?.manifest;
    return !!m && m.ends === 'self' && !!m.players && this.cfg.idleEndSeconds > 0;
  }

  // ---- choosing the next piece ---------------------------------------------
  chooseNext() {
    if (this.pinned && this.pieces.get(this.pinned)?.manifest) return { slug: this.pinned, why: 'picked' };
    while (this.queue.length) {
      const q = this.queue.shift();
      if (this.canPlayRequest(q)) return { slug: q.slug, why: q.by === 'again' ? 'again' : 'requested', byName: q.byName };
    }
    const pool = this.eligible();
    if (pool.length === 0) return null;
    const fresh = this.cfg.freshFirst ? pool.filter(p => this.fresh.has(p.slug)) : [];
    if (fresh.length) return { slug: fresh[0].slug, why: 'fresh' };

    // The shuffle pick is made ahead of time so phones can show it as up next.
    const planned = this.validPlan(pool);
    this.planned = null;
    if (planned) return { slug: planned, why: 'shuffle' };
    const pick = this.shufflePick(pool);
    return pick && { slug: pick, why: 'shuffle' };
  }

  // A queued request: from a guest, a vote for "again", or the host, who isn't
  // held to the party (nor, with "play now", to enabled: false).
  canPlayRequest(q) {
    const admin = q.by === 'admin';
    return this.eligible({ anyKind: true, anyEnabled: admin, anyParty: admin || !!q.host }).some(p => p.slug === q.slug);
  }

  // What the shuffle won't pick yet. A party is a small set, so about two thirds
  // of it plays before anything comes round again.
  recentSet(pool) {
    const window = Math.min(this.cfg.recentWindow, pool.length - 1);
    if (!this.party()) return new Set(this.history.slice(-window));
    const size = Math.max(window, Math.floor(pool.length * 2 / 3));
    const slugs = new Set(pool.map(p => p.slug));
    const recent = new Set();
    for (let i = this.history.length - 1; i >= 0 && recent.size < size; i--) {
      if (slugs.has(this.history[i])) recent.add(this.history[i]);
    }
    return recent;
  }

  // Weighted random pick: votes, lingers and recency raise a piece's weight.
  shufflePick(pool, exclude = new Set()) {
    const recent = this.recentSet(pool);
    let list = pool.filter(p => !recent.has(p.slug) && !exclude.has(p.slug));
    if (!list.length) list = pool.filter(p => !recent.has(p.slug));
    if (!list.length) list = pool;
    const weights = list.map(p => (this.stats?.weight(p.slug) ?? 1) * this.recency(p));
    const total = weights.reduce((a, b) => a + b, 0);
    let r = this.rng() * total;
    for (let i = 0; i < list.length; i++) {
      r -= weights[i];
      if (r <= 0) return list[i].slug;
    }
    return list[list.length - 1].slug;
  }

  validPlan(pool) {
    if (!this.planned) return null;
    if (!pool.some(p => p.slug === this.planned) || this.recentSet(pool).has(this.planned)) return null;
    return this.planned;
  }

  // What's coming up, in the order chooseNext will take it: requests, fresh
  // pieces, then the (pre-rolled) shuffle pick.
  upcoming(n = 4) {
    const out = [];
    for (const q of this.queue) {
      if (this.canPlayRequest(q)) out.push({ slug: q.slug, why: q.by === 'again' ? 'again' : 'requested', byName: q.byName });
    }
    const pool = this.eligible();
    if (!pool.length) return out.slice(0, n).map(o => this.describeUp(o));
    if (this.cfg.freshFirst) {
      for (const p of pool) if (this.fresh.has(p.slug) && !out.some(o => o.slug === p.slug)) out.push({ slug: p.slug, why: 'fresh' });
    }
    if (out.length < n) {
      if (!this.validPlan(pool)) this.planned = this.shufflePick(pool, new Set(out.map(o => o.slug)));
      if (this.planned) out.push({ slug: this.planned, why: 'shuffle' });
    }
    return out.slice(0, n).map(o => this.describeUp(o));
  }

  // Who a piece is by, for the screen and phones: its wisher if the forge grew it.
  bylineOf(p) {
    return byline({ author: p.manifest.author, wishedBy: this.lineageOf?.(p.slug)?.wishedBy });
  }

  describeUp(o) {
    const p = this.pieces.get(o.slug);
    return { ...o, title: p.manifest.title, author: p.manifest.author, kind: p.manifest.kind, thumb: p.thumb ?? null, version: p.version };
  }

  // Recently built pieces come up more often: up to (1 + recencyBoost)x, fading over recencyMinutes.
  recency(p) {
    if (!p.updatedAt || !this.cfg.recencyBoost) return 1;
    const ageMin = Math.max(0, (this.now() - p.updatedAt) / 60000);
    return 1 + this.cfg.recencyBoost * Math.exp(-ageMin / this.cfg.recencyMinutes);
  }

  startNext() {
    if (this.play) this.finishPlay();
    this.show = null;
    const pick = this.chooseNext();
    if (!pick) {
      this.phase = 'idle';
      this.play = null;
      this.changed();
      return;
    }
    const piece = this.pieces.get(pick.slug);
    this.fresh.delete(pick.slug);
    this.history.push(pick.slug);
    if (this.history.length > 50) this.history.shift();
    const t = this.now();
    this.play = {
      playId: ++this.playSeq,
      slug: piece.slug,
      manifest: piece.manifest,
      version: piece.version,
      why: pick.why,
      byName: pick.byName ?? null,
      wishedBy: this.lineageOf?.(piece.slug)?.wishedBy || null,   // a forged piece is by its wisher (byline.js)
      seed: this.cfg.seed ?? Math.floor(Math.random() * 2 ** 31),   // shared by every screen's copy (tests can fix it)
      // a title card holds the intro for its seconds; otherwise only vn.ready() gates it
      phaseEndsAt: t + (piece.manifest.intro.style === 'card' ? piece.manifest.intro.seconds * 1000 : 0),
      readyDeadline: t + this.cfg.readyTimeoutSeconds * 1000,
      startedAt: 0,
      progress: 0,           // seconds of the piece's clock used so far
      total: 0,              // seconds the clock runs to (grows with linger votes)
      rate: 1,               // current clock speed
      lastTick: 0,
      lastInput: 0,          // last controller input from a player
      extended: 0,
      players: new Map(),
      known: new Map(),      // phone id → name, for everyone who has been in this play
      points: new Map(),     // phone id → the party points it has earned in this play
      highlights: 0,         // how many moments the piece has registered
      skip: new Set(),       // phone ids, in vote order
      linger: new Set(),
      lingerAdded: new Map(),   // voter id → the seconds its linger vote added (taken back with the vote)
      welcomed: new Set(),   // phones that have added the newcomer time this play
      voteKeys: new Map(),   // voter id → an opaque number for the screen (see voters())
      voteSeq: 0,
      skippedBy: null,       // who voted it off, once the skip vote passes
      verdicts: new Map(),   // phone id → the last emoji it sent that carries a vote
      sent: new Map(),       // phone id → the emoji it has sent this play (each counts once)
      ready: false,
      errors: [],
      notifiedAuthor: false,
      result: null,
      reason: null,
    };
    this.phase = 'intro';
    this.changed();
  }

  needsLobby() {
    return this.play.manifest.players?.join === 'lobby';
  }

  enterLobby() {
    const secs = this.cfg.lobbySeconds || this.play.manifest.players.lobby_seconds;
    this.phase = 'lobby';
    this.play.phaseEndsAt = this.now() + secs * 1000;
    this.play.rate = 1;
    this.paceLobby(this.now());
    this.changed();
  }

  // Skip votes speed up the lobby's countdown as well: what's left of it is used up `rate` times as fast.
  paceLobby(t) {
    const p = this.play, rate = this.skipSpeedup();
    if (rate === p.rate) return false;
    p.phaseEndsAt = t + (p.phaseEndsAt - t) * p.rate / rate;
    p.rate = rate;
    return true;
  }

  enterPlaying() {
    const t = this.now();
    this.phase = 'playing';
    this.play.startedAt = t;
    this.play.phaseEndsAt = 0;
    this.play.progress = 0;
    this.play.total = this.effectiveSeconds(this.play.manifest);
    this.play.base = this.play.total;
    this.play.lastTick = t;
    this.play.lastInput = t;
    this.play.rate = this.paceRate(t);
    this.changed();
  }

  enterOutro(reason, result = null) {
    if (!this.play || this.phase === 'outro') return;
    this.phase = 'outro';
    this.play.reason = reason;
    this.play.result = result;
    const secs = result ? this.cfg.resultSeconds
      : reason && reason !== 'Skipped' ? this.cfg.noticeSeconds
      : this.cfg.transitionSeconds;
    this.play.phaseEndsAt = this.now() + secs * 1000;
    if (this.play.manifest.ends === 'self' && this.play.linger.size >= this.votesNeeded() && !reason) {
      this.queue.unshift({ slug: this.play.slug, by: 'again', byName: null });
    }
    this.changed();
  }

  finishPlay() {
    const p = this.play;
    if (!p || p.finished) return;
    p.finished = true;
    this.lastPlay = p;   // phones can still rate it for a while (rate())
    if (p.points.size) this.board.award([...p.points].map(([id, points]) => ({ id, name: p.known.get(id), points })));
    if (p.points.size || p.highlights) this.board.countGame();
    if (p.points.size) this.tellStandings(p);
    this.stats?.recordPlay(p.slug, {
      votes: [...p.verdicts.values()].map(e => VALUES[e]),
      skipped: p.reason === 'Skipped',
      lingers: p.linger.size,
      crashed: p.reason === 'Crashed',
    });
  }

  // ---- party points, highlights and the show between games (scoreboard.js) -------
  // vn.points(): add to what a player earns from this play, up to MAX_PER_PLAY in all.
  // They count from the moment the play is over, so a timer piece can still give them in vn.onEnd.
  piecePoints(playId, phoneId, n) {
    const p = this.play;
    if (p?.playId !== playId || !['playing', 'outro'].includes(this.phase)) return;
    if (!p.known.has(phoneId) || typeof n !== 'number' || !Number.isFinite(n) || n <= 0) return;
    p.points.set(phoneId, Math.min(MAX_PER_PLAY, (p.points.get(phoneId) ?? 0) + Math.round(n)));
  }

  pieceHighlight(playId, raw) {
    const p = this.play;
    if (p?.playId !== playId || !['playing', 'outro'].includes(this.phase) || p.highlights >= HIGHLIGHTS_PER_PLAY) return;
    const h = cleanHighlight(raw, p.known);
    if (!h) return;
    p.highlights += 1;
    this.board.addHighlight({ ...h, slug: p.slug, title: p.manifest.title });
  }

  // vn.source(): a fact the piece has just given, and where to check it.
  pieceSource(playId, raw) {
    const p = this.play;
    const s = p?.playId === playId ? cleanSource(raw) : null;
    if (!s) return;
    const source = { ...s, playId, title: p.manifest.title };
    this.sources = withSource(this.sources, source);
    this.emit({ type: 'source', source });
  }

  // vn.end(): the scoreboard rows that carry a player's id earn points: what the row
  // says, or by place if the game gave none itself. The rows go on to the result box
  // with the points and without the ids.
  scoreRows(playId, rows) {
    const { points, known } = this.play;
    const ours = rows.filter(r => known.has(r.id));
    if (ours.some(r => r.points !== undefined)) for (const r of ours) this.piecePoints(playId, r.id, r.points);
    else if (!points.size) for (const [id, n] of placePoints(ours)) this.piecePoints(playId, id, n);
    return rows.map(({ name, score, color, id }) => ({ name, score, color, points: points.get(id) }));
  }

  // Each phone on the scoreboard hears where it stands; gained is what this play gave it.
  tellStandings(p) {
    for (const { id } of this.board.standings()) {
      this.tellPhone(id, { t: 'points', ...this.board.standingOf(id), gained: p.points.get(id) ?? 0, playId: p.playId });
    }
  }

  // The outro is over: on to the show if one is due, else the next piece.
  afterOutro() {
    this.finishPlay();
    if (!this.startShow()) this.startNext();
  }

  startShow() {
    const asked = this.showNext;
    this.showNext = false;
    if (!asked) {
      if (this.pinned || (this.cfg.only && !this.cfg.showWhileLooping) || this.hostsReady === 0) return false;
      if (!this.cfg.showEvery || this.board.tonight().sinceShow < this.cfg.showEvery) return false;
    }
    const inRoom = new Set([...this.phones.values()].filter(ph => ph.sockets > 0).map(ph => ph.id));
    const beats = this.board.planShow({ before: this.lastPlay?.startedAt ? this.lastPlay.startedAt - 1 : this.now(), inRoom, memory: this.cfg.memoryChance, ...(asked ? { minPlayers: 1 } : {}) });
    if (!beats) return false;
    const t = this.now();
    for (const b of beats) b.seconds = b.type === 'podium' ? this.cfg.podiumSeconds : this.cfg.memorySeconds;
    this.phase = 'show';
    this.play = null;
    this.show = { id: ++this.playSeq, startedAt: t, endsAt: t + beats.reduce((a, b) => a + b.seconds, 0) * 1000, beats };
    this.changed();
    return true;
  }

  // The host's "Standings next": show them once this piece is over. Again takes it back.
  askStandings() {
    if (!this.showNext && !this.board.standings().length && !this.play?.points.size) {
      this.toast('🏆 No party points yet: games give them as they end');
      return;
    }
    this.showNext = !this.showNext;
    if (this.phase === 'idle') this.startShow();
    this.changed();
  }

  // ---- phone actions ------------------------------------------------------
  vote(voterId, kind) {
    const p = this.play;
    if (!p || this.finale || this.phase === 'outro' || this.phase === 'idle' || this.isBooted(voterId)) return;
    if (kind !== 'skip' && kind !== 'linger') return;
    // the screen tells voters apart by this key: a counter for this play, never the phone id
    if (!p.voteKeys.has(voterId)) p.voteKeys.set(voterId, ++p.voteSeq);
    if (kind === 'skip') {
      p.skip.add(voterId);
      if (p.skip.size >= this.votesNeeded()) this.skipByVote();
      else this.retime();
    } else {
      if (p.linger.has(voterId)) return;
      p.linger.add(voterId);
      if (p.manifest.ends === 'timer' && this.phase === 'playing') {
        const add = Math.min(this.cfg.lingerStepSeconds, p.base * this.cfg.lingerMax - p.extended);
        if (add > 0) { p.total += add; p.extended += add; p.lingerAdded.set(voterId, add); }
      }
      this.changed();
    }
  }

  // Enough skip votes: the piece goes, and the screen says who voted it off.
  skipByVote() {
    this.play.skippedBy = this.voters(this.play.skip);
    this.enterOutro('Skipped');
  }

  // Who's voting, in vote order, for the screen: each voter's current name, their
  // player colour if they're playing this piece (else null), and their per-play
  // key. Never the phone id: that's what a phone logs in with.
  voters(ids) {
    const p = this.play;
    return [...ids].map(id => ({
      key: p.voteKeys.get(id),
      name: this.phones.get(id)?.name ?? 'Guest',
      color: p.players.get(id)?.color ?? null,
    }));
  }

  // Take a vote back: a second tap on Skip or Linger.
  // A linger vote takes back the seconds it added, though never the time already
  // played: a piece past its old end ends now.
  unvote(voterId, kind) {
    const p = this.play;
    if (!p || this.phase === 'outro' || this.phase === 'idle') return;
    if (kind === 'skip') {
      if (p.skip.delete(voterId)) this.retime();
    } else if (kind === 'linger' && p.linger.delete(voterId)) {
      const added = p.lingerAdded.get(voterId) ?? 0;
      p.lingerAdded.delete(voterId);
      if (added && this.phase === 'playing') {
        this.advanceClock(this.now());
        p.total = Math.max(p.progress, p.total - added);
        p.extended -= added;
      }
      this.changed();
    }
  }

  // Skip votes changed: the clock speed follows straight away.
  retime() {
    const p = this.play;
    if (this.phase === 'lobby') this.paceLobby(this.paused ? this.pausedAt : this.now());
    if (this.phase === 'playing') {
      const t = this.now();
      this.advanceClock(t);
      p.rate = this.paceRate(t);
    }
    this.changed();
  }

  // A rating from the phone's sheet after a play it was in (😍 👍 👎): a vote on
  // the play it names. On the play still running it's an ordinary reaction. On
  // the one that just finished, whose votes are already in the stats, it changes
  // this phone's vote there. Anything older is gone.
  rate(phoneId, playId, emoji) {
    if (!VALUES[emoji]) return;
    if (this.play && this.play.playId === playId && !this.play.finished) return this.react(phoneId, emoji);
    const p = this.lastPlay;
    if (!p || p.playId !== playId) return;
    const before = p.verdicts.get(phoneId);
    if (before !== emoji) {
      p.verdicts.set(phoneId, emoji);
      this.stats?.revote(p.slug, before ? VALUES[before] : null, VALUES[emoji]);
    }
    const sent = p.sent.get(phoneId) ?? new Set();
    p.sent.set(phoneId, sent);
    if (!sent.has(emoji)) {
      sent.add(emoji);
      this.stats?.react(p.slug, emoji);
    }
  }

  // An emoji reaction. Every emoji is also a vote: a phone's vote on this play is
  // the last emoji it sent that has a value (engine/web/emoji.js), and the button
  // stays lit on its phone. Each emoji counts once per phone per play towards the
  // piece's all-time tally, so mashing it doesn't inflate the count. The hub
  // calls this for every tap, rate-limited or not; the pace is the hub's business.
  react(phoneId, emoji) {
    const p = this.play;
    if (!p || !(emoji in VALUES)) return;
    let changed = false;
    if (VALUES[emoji] !== 0 && p.verdicts.get(phoneId) !== emoji) {
      p.verdicts.set(phoneId, emoji);
      changed = true;
    }
    const sent = p.sent.get(phoneId) ?? new Set();
    p.sent.set(phoneId, sent);
    if (!sent.has(emoji)) {
      sent.add(emoji);
      this.stats?.react(p.slug, emoji);
      changed = true;
    }
    if (changed) this.changed();
  }

  // host: an admin phone, which can ask for pieces from outside the party
  enqueue(phoneId, slug, { host = false } = {}) {
    const piece = this.pieces.get(slug);
    if (!piece?.manifest || this.finale || this.hidden.has(slug) || piece.manifest.enabled === false || this.isBooted(phoneId)) return false;
    if (!host && !this.inParty(piece)) {
      const { emoji, title } = this.party();
      this.tellPhone(phoneId, { t: 'toast', text: `${piece.manifest.title} isn't part of ${emoji} ${title}` });
      return false;
    }
    const ph = this.phones.get(phoneId);
    this.queue = this.queue.filter(q => q.by !== phoneId);
    this.queue.push({ slug, by: phoneId, byName: ph?.name ?? 'someone', ...(host ? { host } : {}) });
    this.changed();
    return true;
  }

  join(phoneId) {
    const p = this.play;
    if (!p || !p.manifest.players) return 'This piece has no players';
    if (p.players.has(phoneId)) return null;
    if (this.isBooted(phoneId)) return 'The host removed you: tap Rejoin first';
    // Joining stays open for the whole play, lobby or not: a lobby only gathers
    // the starting set, and people can still drop in mid-game up to max.
    if (!['intro', 'lobby', 'playing'].includes(this.phase)) return 'This round is over';
    const { max } = p.manifest.players;
    if (p.players.size >= max) return 'Game is full';
    const used = new Set([...p.players.values()].map(pl => pl.index));
    let index = 0;
    while (used.has(index)) index++;
    const ph = this.phones.get(phoneId);
    p.players.set(phoneId, {
      id: phoneId,
      name: ph?.name ?? 'Player',
      index,
      color: PALETTE[index % PALETTE.length],
      colorName: PALETTE_NAMES[index % PALETTE.length],
    });
    p.known.set(phoneId, ph?.name ?? 'Player');
    this.welcome(phoneId);
    if (this.phase === 'lobby' && p.players.size >= max) this.enterPlaying();
    else this.changed();
    return null;
  }

  leave(phoneId) {
    if (this.play?.players.delete(phoneId)) this.changed();
  }

  startNow(phoneId) {
    const p = this.play;
    if (this.phase !== 'lobby' || !p.players.has(phoneId)) return;
    if (p.players.size >= Math.max(1, p.manifest.players.min)) this.enterPlaying();
  }

  isPlayer(phoneId) {
    return !!this.play?.players.has(phoneId);
  }

  // ---- boot (from the projector's player list) ----------------------------
  // The host takes a phone out: it leaves the current play, its skip and linger
  // votes and its "Play next" request go, and it stops counting as a phone in the
  // room (votes needed, pace, minimum players) until its owner taps Rejoin. That
  // stops a ghost phone (left open in a pocket) holding a player slot or raising
  // the skip votes needed. It isn't a ban: Rejoin puts them straight back.
  boot(phoneId) {
    const ph = this.phones.get(phoneId);
    if (!ph || ph.booted) return false;
    const p = this.play;
    ph.booted = { playId: p?.playId ?? 0, wasPlayer: !!p?.players.has(phoneId) };
    ph.recent = [];
    this.queue = this.queue.filter(q => q.by !== phoneId);
    this.tellPhone(phoneId, { t: 'booted' });
    if (p) {
      p.players.delete(phoneId);
      p.linger.delete(phoneId);
      p.skip.delete(phoneId);
      // one phone fewer lowers the votes needed: the votes already in may now be enough
      if (['intro', 'lobby', 'playing'].includes(this.phase) && p.skip.size && p.skip.size >= this.votesNeeded()) {
        this.skipByVote();
        return true;
      }
      this.retime();
      return true;
    }
    this.changed();
    return true;
  }

  // The booted phone's owner taps Rejoin: it counts again, and if it was playing
  // the game that's still on, it drops back in mid-round (nothing restarts).
  // Returns a join error, or null.
  rejoin(phoneId) {
    const ph = this.phones.get(phoneId);
    if (!ph?.booted) return null;
    const { playId, wasPlayer } = ph.booted;
    ph.booted = null;
    if (wasPlayer && this.play?.playId === playId) {
      const err = this.join(phoneId);
      if (!err) return null;   // join() announced the change
      this.changed();
      return err;
    }
    this.changed();
    return null;
  }

  // ---- events from the piece (via the primary host) -----------------------
  pieceReady(playId) {
    if (this.play?.playId !== playId) return;
    this.play.ready = true;
    this.changed();
  }

  pieceEnded(playId, result) {
    if (this.play?.playId !== playId) return;
    if (this.phase !== 'playing' && this.phase !== 'lobby') return;
    const r = sanitizeResult(result);
    if (r?.scores) r.scores = this.scoreRows(playId, r.scores).slice(0, 16);
    this.enterOutro(null, r);
  }

  pieceBusy(playId) {
    if (this.play?.playId !== playId || this.phase !== 'playing') return;
    this.play.lastInput = this.now();
  }

  pieceError(playId, { message, fatal }) {
    const p = this.play;
    if (!p || p.playId !== playId) return;
    const msg = String(message ?? 'unknown error').slice(0, 500);
    if (p.errors.length < 20) p.errors.push(msg);
    const piece = this.pieces.get(p.slug);
    this.emit({ type: 'pieceError', slug: p.slug, message: msg, fatal: !!fatal });
    if (!p.notifiedAuthor || fatal) {
      p.notifiedAuthor = true;
      for (const ph of this.phones.values()) {
        if (ph.github && ph.github.toLowerCase() === p.manifest.author.toLowerCase()) {
          this.tellPhone(ph.id, { t: 'toast', text: `⚠️ ${p.manifest.title}${fatal ? ' crashed' : ' threw an error'}: ${msg}` });
        }
      }
    }
    if (fatal && this.phase !== 'outro') {
      if (piece) piece.broken += 1;
      this.enterOutro('Crashed');
    }
  }

  // ---- admin --------------------------------------------------------------
  // The host moves things on: a running piece ends, and anything between pieces is cut short.
  moveOn() {
    if (['outro', 'idle', 'show'].includes(this.phase)) this.startNext();
    else this.enterOutro('Skipped');
  }

  admin(action, slug) {
    if (this.locked(action)) return;
    switch (action) {
      case 'next':
        this.moveOn();
        break;
      case 'standings':
        this.askStandings();
        break;
      case 'resetPoints':
        for (const { id } of this.board.standings()) this.tellPhone(id, { t: 'points', points: 0 });
        this.board.reset();
        this.toast('🏆 Party points start over from zero');
        break;
      case 'play':
        if (!this.pieces.get(slug)?.manifest) return;
        this.hidden.delete(slug);
        this.pieces.get(slug).broken = 0;
        if (this.pinned) return this.admin('pin', slug);   // Library mode: this is the new pick
        this.queue.unshift({ slug, by: 'admin', byName: 'the host' });
        this.moveOn();
        break;
      case 'hide':
        this.hidden.add(slug);
        if (this.play?.slug === slug && this.phase !== 'outro') this.enterOutro('Hidden');
        this.emit({ type: 'library' });
        this.changed();
        break;
      case 'unhide':
        this.hidden.delete(slug);
        if (this.pieces.get(slug)) this.pieces.get(slug).broken = 0;
        this.emit({ type: 'library' });
        this.changed();
        break;
      case 'pause':
        this.setPaused(!this.paused);
        break;
      // Library mode: play this and stay on it (no rotation) until unpinned.
      case 'pin':
        if (!this.pieces.get(slug)?.manifest) return;
        this.pinned = slug;
        if (this.play?.slug === slug && this.phase !== 'outro') { this.changed(); break; }
        this.moveOn();
        break;
      case 'unpin':
        this.pinned = null;
        this.planned = null;
        this.changed();
        break;
    }
  }

  // Why nothing is playing: 'empty' (no pieces), 'party' (nothing in the party that's
  // on can play), 'filtered' (the kinds filter leaves nothing), or 'players' (only
  // games that need more phones).
  idleReason() {
    const valid = [...this.pieces.values()].filter(p => p.manifest && !this.hidden.has(p.slug) && p.broken < 2);
    if (!valid.length) return 'empty';
    const party = this.party();
    const open = party ? valid.filter(p => p.manifest.enabled !== false && this.inParty(p, party)) : valid;
    if (!open.length) return 'party';
    const kinds = open.filter(p => this.kindOn(p.manifest.kind));
    if (!kinds.length) return 'filtered';
    return 'players';
  }

  // ---- what clients see ---------------------------------------------------
  publicState() {
    const p = this.play;
    const party = this.party();
    return {
      party: party && { slug: party.slug, title: party.title, emoji: party.emoji },
      phase: this.phase,
      paused: this.paused,
      serverNow: this.paused ? this.pausedAt : this.now(),
      phones: this.connectedPhones(),
      play: p && {
        playId: p.playId,
        slug: p.slug,
        title: p.manifest.title,
        author: p.manifest.author,
        wishedBy: p.wishedBy,
        description: p.manifest.description,
        controller: p.manifest.controller,
        intro: p.manifest.intro,
        reactions: p.manifest.reactions,
        kind: p.manifest.kind,
        buttons: p.manifest.buttons,
        ends: p.manifest.ends,
        seconds: this.effectiveSeconds(p.manifest),
        entry: p.manifest.entry,
        joinMode: p.manifest.players?.join ?? null,
        minPlayers: p.manifest.players?.min ?? 0,
        maxPlayers: p.manifest.players?.max ?? 0,
        version: p.version,
        seed: p.seed,
        why: p.why,
        byName: p.byName,
        phaseEndsAt: p.phaseEndsAt,
        startedAt: p.startedAt,
        ...this.clockState(p),
        players: [...p.players.values()],
        votes: {
          skip: p.skip.size,
          linger: p.linger.size,
          need: this.votesNeeded(),
          speedup: Math.round(this.skipSpeedup() * 100) / 100,
          skippers: this.voters(p.skip),
          lingerers: this.voters(p.linger),
          lingered: Math.round(p.extended),   // seconds the linger votes added (timer pieces)
        },
        holding: !!p.holdingSince,   // time's up, staying on while the room is still in it (holdWhileActive)
        skippedBy: p.skippedBy,
        verdicts: countVerdicts(p.verdicts),   // how many phones' vote is each emoji, e.g. { '🔥': 3, '👎': 1 }
        emoji: this.stats?.get(p.slug)?.emoji ?? {},   // every reaction this piece has ever had
        ready: p.ready,
        result: p.result,
        reason: p.reason,
      },
      show: this.show,
      showNext: this.showNext,
      upNext: this.pinned ? [] : this.upcoming(),
      pinned: this.pinned,
      finale: !!this.finale,
      idleReason: this.phase === 'idle' ? this.idleReason() : null,
      kinds: { vibe: this.kindOn('vibe'), toy: this.kindOn('toy'), game: this.kindOn('game') },
      showQr: !!this.cfg.showQr,
    };
  }

  // The projector's player list (admin hosts only: it never goes in publicState).
  // Every connected phone, plus players of the current play whose phone has
  // dropped out but who still hold their slot. Times are server-clock ms.
  roster(adminPhones = new Set()) {
    const p = this.play;
    const requests = new Map();
    for (const q of this.queue) if (this.phones.has(q.by)) requests.set(q.by, this.pieces.get(q.slug)?.manifest?.title ?? q.slug);
    const phones = [];
    for (const ph of this.phones.values()) {
      const pl = p?.players.get(ph.id);
      if (ph.sockets === 0 && !pl) continue;
      phones.push({
        id: ph.id,
        name: ph.name,
        github: ph.github || null,
        online: ph.sockets > 0,
        goneAt: ph.sockets > 0 ? 0 : ph.goneAt,
        lastActive: ph.lastActive ?? 0,
        booted: !!ph.booted,
        admin: adminPhones.has(ph.id),
        player: pl ? { index: pl.index, color: pl.color, colorName: pl.colorName } : null,
        skip: !!p?.skip.has(ph.id),
        linger: !!p?.linger.has(ph.id),
        verdict: p?.verdicts.get(ph.id) ?? null,
        request: requests.get(ph.id) ?? null,
      });
    }
    return {
      phones,
      connected: this.connectedPhones(),
      votes: p ? { skip: p.skip.size, linger: p.linger.size, need: this.votesNeeded() } : null,
      ends: p?.manifest.ends ?? null,
      maxPlayers: p?.manifest.players?.max ?? 0,
    };
  }

  // The clock as clients see it: progress at serverNow, advancing at rate.
  clockState(p) {
    if (this.phase !== 'playing' && this.phase !== 'outro') return { progress: 0, total: this.effectiveSeconds(p.manifest), rate: this.phase === 'lobby' ? p.rate : 1, endsAt: 0, idleEndsAt: 0 };
    const t = this.paused ? this.pausedAt : this.now();
    const live = this.phase === 'playing' && !this.paused;
    const progress = Math.min(p.total, p.progress + (live ? ((t - p.lastTick) / 1000) * p.rate : 0));
    return {
      progress,
      total: p.total,
      rate: live ? p.rate : 0,
      endsAt: live ? t + ((p.total - progress) / p.rate) * 1000 : 0,
      idleEndsAt: live && this.idleEnds() ? (p.lastInputSent = p.lastInput) + this.cfg.idleEndSeconds * 1000 : 0,
    };
  }

  librarySummary() {
    const parties = [...this.parties.values(), this.party()].filter(Boolean);
    const list = [...this.pieces.values()].map(p => ({
      slug: p.slug,
      title: p.manifest?.title ?? p.slug,
      author: p.manifest?.author ?? '',
      description: p.manifest?.description ?? '',
      controller: p.manifest?.controller ?? 'none',
      kind: p.manifest?.kind ?? null,
      parties: [...new Set(parties.filter(x => this.inParty(p, x)).map(x => x.slug))],   // the parties it's in
      enabled: p.manifest?.enabled ?? true,
      players: p.manifest?.players ?? null,
      ends: p.manifest?.ends ?? 'timer',
      seconds: p.manifest?.seconds ?? 0,
      thumb: p.thumb ?? null,
      version: p.version,
      valid: !!p.manifest,
      errors: p.errors ?? [],
      hidden: this.hidden.has(p.slug),
      broken: p.broken >= 2,
      fresh: this.fresh.has(p.slug),
      updatedAt: p.updatedAt ?? null,
      stats: this.stats?.get(p.slug) ?? null,
      lineage: this.lineageOf?.(p.slug) ?? null,   // { parent, wish, wishedBy, generation } for pieces the forge grew
    })).sort((a, b) => a.title.localeCompare(b.title));
    // the family, both ways: what it grew from, and how many remixes grew from it
    const titles = new Map(list.map(p => [p.slug, p.title]));
    for (const p of list) {
      p.remixes = list.filter(q => q.lineage?.parent === p.slug).length;
      if (p.lineage?.parent) p.lineage.parentTitle = titles.get(p.lineage.parent) ?? null;
    }
    return list;
  }
}

function countVerdicts(map) {
  const c = {};
  for (const e of map.values()) c[e] = (c[e] ?? 0) + 1;
  return c;
}

function sanitizeResult(result) {
  if (!result || typeof result !== 'object') return null;
  const out = {};
  if (typeof result.winner === 'string') out.winner = result.winner.slice(0, 40);
  if (typeof result.message === 'string') out.message = result.message.slice(0, 120);
  if (Array.isArray(result.scores)) {
    out.scores = result.scores.slice(0, 100)   // the box shows 16; everyone with an id earns points
      .filter(s => s && typeof s.name === 'string')
      .map(s => ({ id: s.id, name: s.name.slice(0, 20), score: typeof s.score === 'number' ? s.score : String(s.score ?? '').slice(0, 20), color: cssColor(s.color), points: s.points }));
  }
  return Object.keys(out).length ? out : null;
}

// A score's colour goes into a style attribute on the projector page, so only
// plain colours pass: #rgb(a), a colour name, or rgb()/hsl() with numbers.
export function cssColor(c) {
  if (typeof c !== 'string' || c.length > 40) return undefined;
  return /^(?:#[0-9a-f]{3,8}|[a-z]{3,20}|(?:rgb|hsl)a?\([\d\s.,%/+-]{1,30}\))$/i.test(c.trim()) ? c.trim() : undefined;
}
