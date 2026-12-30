// WebSocket hub: phones and projector hosts talk to the director through here.
//
// phone → server : hello, profile, skip, linger, queue, join, leave, start, in, react, rate, admin, rejoin
//                  (react 😍 / 👍 / 👎 is also the phone's rating of the piece; skip and linger { on: false }
//                  take the vote back; rate { playId, e } is the sheet after a play, which may have finished)
//                  (a phone the host booted is ignored until it sends rejoin)
// host  → server : hello, hostReady, piece (ready | hb | end | error | toPhone | vibrate | points | highlight | source), skip, admin, settings,
//                  roster { on } (the player list: pushed while it's open), boot { p }
//                  (skip { on }: a projector's own skip vote, one per connection; on: false takes it back)
//                  A projector opened without the admin key only watches: hello, hostReady and piece,
//                  plus unlock { password }, which answers unlocked { key } or a toast.
// server → all   : welcome, state, library, toast, commit (the commit the server runs, when it changes)
// server → host  : in (player input), react, roster (admin hosts that asked for it)
// server → phone : msg (from the piece), vibrate, toast, joinError, booted, points (its party points and place)
// forge (opt-in)  : phone wish / wishVote, admin forge { a, id }; server → all forge { forge } (see forge.js)
import { WebSocketServer } from 'ws';
import { SETTINGS } from './settings.js';
import { netOf, sameCode } from './access-guard.js';
import { REACTIONS } from '../web/emoji.js';

// The emoji a phone can send, and what each is worth as a vote, live in engine/web/emoji.js.
export { REACTIONS };
const REACTS_PER_SECOND = 4;

export class Hub {
  constructor({ director, forge = null, muse = null, config, publicInfo }) {
    this.director = director;
    this.muse = muse;
    this.forge = forge;
    forge?.on(() => {
      this.broadcast({ t: 'forge', forge: forge.publicView() });
      this.toAdmins({ t: 'forgeAdmin', admin: forge.adminView() });   // why it stopped, what it cost: the host's eyes only
    });
    this.config = config;
    this.publicInfo = publicInfo;   // () => { joinUrl, piecesOrigin, piecesPort, repoUrl }
    this.wss = new WebSocketServer({ noServer: true, maxPayload: 1024 * 1024 });
    this.clients = new Set();
    this.statePending = false;
    this.primary = null;   // the lead projector: the first one started (its piece talks to phones)
    this.hostSeq = 0;      // numbers projector connections, so each casts its own skip vote
    // The player list, for admin projectors that have it open: ages tick on the
    // projector, and this keeps each phone's last activity fresh.
    this.rosterTimer = setInterval(() => this.sendRosters(), 1000);

    // Keepalive: proxies (Cloudflare) drop idle sockets; dead ones get cleaned up.
    this.pinger = setInterval(() => {
      for (const c of this.clients) {
        if (c.alive === false) { c.ws.terminate(); continue; }
        c.alive = false;
        try { c.ws.ping(); } catch { /* closing */ }
      }
    }, 25_000);

    director.on(ev => {
      if (ev.type === 'state') this.scheduleState();
      else if (ev.type === 'library') this.broadcast({ t: 'library', pieces: director.librarySummary(), parties: director.partyList() });
      else if (ev.type === 'toast') this.broadcast({ t: 'toast', text: ev.text });
      else if (ev.type === 'settings') this.toAdmins({ t: 'settings', settings: director.settings() });
      else if (ev.type === 'toPhone') this.sendPhone(ev.phoneId, ev.msg);
      else if (ev.type === 'source') this.toPhones({ t: 'source', source: ev.source });
      else if (ev.type === 'pieceError') console.log(`[piece ${ev.slug}] ${ev.fatal ? 'FATAL ' : ''}${ev.message}`);
    });
  }

  handleUpgrade(req, socket, head) {
    const origin = req.headers.origin;
    if (origin !== undefined) {
      let ok = false;
      try { ok = new URL(origin).host === req.headers.host; } catch { ok = false; }
      if (!ok) {
        socket.write('HTTP/1.1 403 Forbidden\r\n\r\n');
        socket.destroy();
        return;
      }
    }
    const net = netOf(req, this.config);
    this.wss.handleUpgrade(req, socket, head, ws => this.onConnection(ws, net));
  }

  onConnection(ws, net = { tunneled: false, loopback: true }) {
    const c = { ws, net, role: null, phoneId: null, admin: false, hostReady: false, since: Date.now(), msgs: 0, windowStart: Date.now(), alive: true };
    this.clients.add(c);
    ws.on('pong', () => { c.alive = true; });
    ws.on('message', raw => {
      // crude flood control: 200 messages / second per socket
      const t = Date.now();
      if (t - c.windowStart > 1000) { c.windowStart = t; c.msgs = 0; }
      if (++c.msgs > 200) return;
      let m;
      try { m = JSON.parse(raw); } catch { return; }
      if (!m || typeof m.t !== 'string') return;
      try {
        this.onMessage(c, m);
      } catch (e) {
        console.error('hub error', e);
      }
    });
    ws.on('close', () => {
      this.clients.delete(c);
      if (c.role === 'phone') this.director.phoneDisconnected(c.phoneId);
      if (c.role === 'host') { this.director.unvote(c.voterId, 'skip'); this.updateHosts(); }
    });
  }

  onMessage(c, m) {
    const d = this.director;
    if (m.t === 'hello') return this.hello(c, m);
    if (!c.role) return;

    if (c.role === 'host') {
      if (m.t === 'hostReady') { c.hostReady = true; c.visible = m.visible !== false; this.updateHosts(); return; }
      if (m.t === 'visible') { c.visible = m.on !== false; this.updateHosts(); return; }
      if (m.t === 'piece' && c === this.primaryHost()) return this.fromPiece(m);
      // vn.ready() from any started screen reveals the piece: if the lead's one report is
      // lost (a reconnect, a lead that changed or froze), the piece would sit hidden for
      // the whole readyTimeoutSeconds.
      if (m.t === 'piece' && m.ev === 'ready' && c.hostReady) return this.fromPiece(m);
      if (m.t === 'unlock') {
        const pw = this.config.unlockPassword;
        if (pw && sameCode(String(m.password ?? '').trim(), pw)) this.send(c, { t: 'unlocked', key: this.config.adminKey });
        else this.send(c, { t: 'toast', text: '🔒 Wrong password' });
        return;
      }
      if (!c.admin) return;
      if (m.t === 'admin') return d.admin(m.a, m.slug);
      if (m.t === 'settings') return d.updateSettings(m.patch);
      if (m.t === 'skip') return m.on === false ? d.unvote(c.voterId, 'skip') : d.vote(c.voterId, 'skip');
      if (m.t === 'roster') { c.rosterOn = m.on !== false; c.lastRoster = ''; return this.sendRosters(); }
      if (m.t === 'boot' && typeof m.p === 'string') return d.boot(m.p);
      if (m.t === 'forge' && this.forge) return this.forge.admin(m.a, String(m.id));
      return;
    }

    // phones
    const id = c.phoneId;
    // A booted phone counts for nothing until its owner taps Rejoin.
    if (d.isBooted(id) && m.t !== 'rejoin') return;
    // anything a person does here counts as activity; a controller's own vnc.alive() pings don't
    if (m.t !== 'alive' || m.touch !== false) d.phoneActive(id);
    // warmth: everyone who gathered around what's playing counts once (forge only)
    if (this.forge && d.play && ['react', 'join', 'linger', 'in'].includes(m.t)) {
      this.forge.warmth.touch(d.play.slug, id, d.phones.get(id)?.name, m.t, m.e);
    }
    switch (m.t) {
      case 'profile': d.setProfile(id, m); break;
      case 'skip': if (m.on === false) d.unvote(id, 'skip'); else d.vote(id, 'skip'); break;
      // a second tap on Linger (or Again) takes the vote back, like Skip
      case 'linger': if (m.on === false) d.unvote(id, 'linger'); else { d.vote(id, 'linger'); d.noteActivity(id); } break;
      // the rating sheet after a play this phone was in: a vote on that play, which may have finished
      case 'rate': if (REACTIONS.includes(m.e)) d.rate(id, Number(m.playId), m.e); break;
      case 'queue': d.enqueue(id, String(m.slug), { host: c.admin }); break;
      case 'join': {
        const err = d.join(id);
        if (err) this.send(c, { t: 'joinError', text: err });
        else { d.noteActivity(id); this.pushPhoneStates(id); }
        break;
      }
      case 'leave': d.leave(id); break;
      case 'rejoin': {
        const err = d.rejoin(id);
        if (err) this.send(c, { t: 'joinError', text: err });
        else if (d.isPlayer(id)) this.pushPhoneStates(id);
        break;
      }
      // touches on a controller count for the pace; explicit vnc.alive() pings only keep a game from idling out
      case 'alive': d.noteActivity(id, { input: true, pace: m.touch !== false }); break;
      case 'start': d.startNow(id); break;
      case 'in':
        // input from a phone that isn't a player yet joins it: joining stays open mid-game
        if (d.isPlayer(id) || (d.play && d.phase === 'playing' && !d.join(id))) {
          d.noteActivity(id, { input: true });
          this.toHosts({ t: 'in', playId: d.play.playId, p: id, d: m.d, at: Date.now() });
        }
        break;
      case 'react': {
        if (!REACTIONS.includes(m.e)) break;
        // the vote and the tally count even over the rate limit: both are once per phone
        d.react(id, m.e);
        const now = Date.now();
        c.reacts = (c.reacts ?? []).filter(t => now - t < 1000);
        if (c.reacts.length >= REACTS_PER_SECOND) break;
        c.reacts.push(now);
        d.noteActivity(id);
        const ph = d.phones.get(id);
        this.toHosts({ t: 'react', e: m.e, name: ph?.name ?? '', p: d.isPlayer(id) ? id : null });
        break;
      }
      case 'admin':
        if (c.admin) d.admin(m.a, m.slug);
        break;
      case 'wish': {
        if (!this.forge) break;
        const err = this.forge.wish(id, { text: m.text, remix: !!m.remix, base: typeof m.base === 'string' ? m.base : null });
        this.send(c, { t: 'toast', text: err ?? (m.remix || m.base ? '🕯 Your remix wish is by the fire.' : '🕯 Your wish is by the fire. It will be made in its own time.') });
        if (!err) d.noteActivity(id);
        break;
      }
      case 'wishVote': if (this.forge) this.forge.vote(id, String(m.id)); break;
      case 'wishAdd': {
        if (!this.forge) break;
        const err = this.forge.wishAdd(id, String(m.id), m.text);
        this.send(c, { t: 'toast', text: err ?? '✨ Added! You share the credit if it comes true.' });
        break;
      }
      case 'forge': if (c.admin && this.forge) this.forge.admin(m.a, String(m.id)); break;
      case 'settings':
        if (c.admin) {
          const errors = d.updateSettings(m.patch);
          if (errors.length) this.send(c, { t: 'toast', text: `⚠️ ${errors.join('; ')}` });
        }
        break;
    }
  }

  hello(c, m) {
    if (c.role) return;
    const key = this.config.adminKey;
    if (m.role === 'host') {
      // The projector never runs through a tunnel: it shows the party code.
      if (c.net.tunneled) { c.ws.close(); return; }
      // Anyone may open the projector page and watch; the admin key adds the host controls.
      c.role = 'host';
      c.admin = !!key && sameCode(m.key, key);
      c.voterId = `host:${++this.hostSeq}`;   // can't clash with phone ids (no colons there)
    } else {
      const id = typeof m.id === 'string' && /^[A-Za-z0-9_-]{4,40}$/.test(m.id) ? m.id : null;
      if (!id) { c.ws.close(); return; }
      // a party code keeps strangers who find the link out: the projector's QR code carries it
      const code = this.config.partyCode;
      if (code && !c.net.loopback && !sameCode(m.code, code)) {
        this.send(c, { t: 'needCode' });
        c.ws.close();
        return;
      }
      c.role = 'phone';
      c.phoneId = id;
      // host controls only on this machine or the local wifi, never through a tunnel
      c.admin = !!key && !c.net.tunneled && sameCode(m.key, key);
      this.director.phoneConnected(id, { name: m.name, github: m.github });
    }
    this.send(c, {
      t: 'welcome',
      role: c.role,
      admin: c.admin,
      ...(c.role === 'host' && !c.admin && this.config.unlockPassword ? { canUnlock: true } : {}),
      ...this.publicInfo(),
      state: this.director.publicState(),
      pieces: this.director.librarySummary(),
      parties: this.director.partyList(),
      ...(c.admin ? { settings: this.director.settings(), settingsSchema: SETTINGS } : {}),
      ...(this.forge ? { forge: this.forge.publicView() } : {}),
      ...(this.forge && c.admin ? { forgeAdmin: this.forge.adminView() } : {}),
      ...(c.role === 'phone' ? { phoneStates: this.phoneStatesFor(c.phoneId), booted: this.director.isBooted(c.phoneId), points: this.director.board.standingOf(c.phoneId), sources: this.director.sources } : {}),
    });
    if (c.role === 'host') this.updateHosts();
  }

  fromPiece(m) {
    const d = this.director;
    const playId = m.playId;
    if (d.play?.playId !== playId) return;
    switch (m.ev) {
      case 'ready': d.pieceReady(playId); break;
      case 'muse': {
        // a piece asks Claude for a song (see muse.js); the answer goes to every projector
        const reply = r => this.toHosts({ t: 'muse', playId, id: m.id, ...r });
        if (!this.muse) { reply({ error: 'no muse on this server' }); break; }
        this.muse.compose({ request: m.request, current: m.current, by: m.by, kind: m.kind }).then(reply);
        break;
      }
      case 'busy': d.pieceBusy(playId); break;
      case 'end': d.pieceEnded(playId, m.result); break;
      case 'points': d.piecePoints(playId, m.p, m.n); break;
      case 'highlight': d.pieceHighlight(playId, m.h); break;
      case 'source': d.pieceSource(playId, m.s); break;
      case 'error': d.pieceError(playId, { message: m.message, fatal: !!m.fatal }); break;
      case 'toPhone':
        if (d.isPlayer(m.p)) this.sendPhone(m.p, { t: 'msg', d: m.d });
        else if (m.p === '*') for (const pl of d.play.players.keys()) this.sendPhone(pl, { t: 'msg', d: m.d });
        break;
      case 'vibrate': {
        const ms = Math.min(1000, Number(m.ms) || 50);
        if (m.p === '*') for (const pl of d.play.players.keys()) this.sendPhone(pl, { t: 'vibrate', ms });
        else if (d.isPlayer(m.p)) this.sendPhone(m.p, { t: 'vibrate', ms });
        break;
      }
      case 'phoneState': {
        const ps = (d.play.phoneStates ??= { all: undefined, by: new Map() });
        if (m.p === '*') {
          ps.all = m.d;
          for (const pl of d.play.players.keys()) this.sendPhone(pl, { t: 'pstate', scope: 'all', playId, d: m.d });
        } else if (d.isPlayer(m.p)) {
          ps.by.set(m.p, m.d);
          this.sendPhone(m.p, { t: 'pstate', scope: 'me', playId, d: m.d });
        }
        break;
      }
    }
  }

  pushPhoneStates(phoneId) {
    const p = this.director.play;
    for (const [scope, v] of Object.entries(this.phoneStatesFor(phoneId))) this.sendPhone(phoneId, { t: 'pstate', scope, playId: p.playId, d: v.d });
  }

  // A reconnecting phone gets the current play's phone state straight away.
  phoneStatesFor(phoneId) {
    const p = this.director.play;
    const ps = p?.phoneStates;
    if (!ps || !p.players.has(phoneId)) return {};
    const out = {};
    if (ps.all !== undefined) out.all = { playId: p.playId, d: ps.all };
    if (ps.by.has(phoneId)) out.me = { playId: p.playId, d: ps.by.get(phoneId) };
    return out;
  }

  // Every projector shows the piece; the lead is the one whose piece talks to phones
  // and reports results and errors, and whose watchdog skips a piece that hangs.
  // A screen someone can see leads over a hidden tab (a hidden or frozen tab's piece
  // may not run, and its watchdog is off); then a keyed projector over a keyless
  // watcher; then the oldest. The lead keeps the lead while nobody outranks it.
  primaryHost() {
    const rank = c => (c.visible !== false ? 2 : 0) + (c.admin ? 1 : 0);
    let best = null;
    for (const c of this.clients) {
      if (c.role !== 'host' || !c.hostReady) continue;
      if (!best || rank(c) > rank(best)) best = c;
    }
    const p = this.primary;
    const live = p && this.clients.has(p) && p.hostReady;
    this.primary = live && best && rank(p) >= rank(best) ? p : best;
    return this.primary;
  }

  updateHosts() {
    const primary = this.primaryHost();
    let n = 0;
    for (const c of this.clients) if (c.role === 'host' && c.hostReady) n++;
    this.director.setHostsReady(n);
    for (const c of this.clients) {
      if (c.role === 'host') this.send(c, { t: 'primary', primary: c === primary });
    }
  }

  scheduleState() {
    if (this.statePending) return;
    this.statePending = true;
    queueMicrotask(() => {
      this.statePending = false;
      this.broadcast({ t: 'state', state: this.director.publicState() });
      this.sendRosters();
    });
  }

  // The player list goes only to admin projectors that have it open: never to
  // watchers or phones. Sent when it changes (checked each second and on every state change).
  // It carries the server's clock: state's serverNow stands still while paused.
  sendRosters() {
    let body = null;
    for (const c of this.clients) {
      if (c.role !== 'host' || !c.admin || !c.rosterOn || c.ws.readyState !== 1) continue;
      body ??= this.director.roster(this.adminPhones());
      const key = JSON.stringify(body);
      if (key === c.lastRoster) continue;
      c.lastRoster = key;
      c.ws.send(JSON.stringify({ t: 'roster', serverNow: this.director.now(), ...body }));
    }
  }
  adminPhones() {
    const ids = new Set();
    for (const c of this.clients) if (c.role === 'phone' && c.admin) ids.add(c.phoneId);
    return ids;
  }

  send(c, msg) {
    if (c.ws.readyState === 1) c.ws.send(JSON.stringify(msg));
  }
  broadcast(msg) {
    const s = JSON.stringify(msg);
    for (const c of this.clients) if (c.role && c.ws.readyState === 1) c.ws.send(s);
  }
  // Player input and reactions go to every projector, so every screen plays the same game.
  toHosts(msg) {
    const s = JSON.stringify(msg);
    for (const c of this.clients) if (c.role === 'host' && c.ws.readyState === 1) c.ws.send(s);
  }
  toPhones(msg) {
    const s = JSON.stringify(msg);
    for (const c of this.clients) if (c.role === 'phone' && c.ws.readyState === 1) c.ws.send(s);
  }
  toAdmins(msg) {
    const s = JSON.stringify(msg);
    for (const c of this.clients) if (c.admin && c.ws.readyState === 1) c.ws.send(s);
  }
  sendPhone(phoneId, msg) {
    const s = JSON.stringify(msg);
    for (const c of this.clients) if (c.role === 'phone' && c.phoneId === phoneId && c.ws.readyState === 1) c.ws.send(s);
  }

  close() {
    clearInterval(this.pinger);
    clearInterval(this.rosterTimer);
    for (const c of this.clients) c.ws.terminate();
    this.wss.close();
  }
}
