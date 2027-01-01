import { test } from 'node:test';
import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import { Director } from '../server/director.js';
import { Hub } from '../server/hub.js';
import { validateManifest } from '../server/manifest.js';
import { Stats } from '../server/stats.js';

function piece(slug, extra = {}) {
  const { manifest, errors } = validateManifest({ title: slug, author: 'octocat', description: 'd', ...extra });
  assert.deepEqual(errors, []);
  return { slug, manifest, version: 'v1', errors: [] };
}

function setup(pieces, config = {}) {
  let t = 1_000_000;
  const clock = { now: () => t, advance: s => { t += s * 1000; } };
  const d = new Director({ now: clock.now, rng: () => 0, config: { transitionSeconds: 4, noticeSeconds: 4, resultSeconds: 4, idleRate: 1, busyRate: 1, newcomerSeconds: 0, idleEndSeconds: 0, minSeconds: 1, maxSeconds: 600, ...config } });
  d.setPieces(pieces, { initial: true });
  d.setHostsReady(1);
  // pieces in these tests load instantly: report ready whenever one is loading
  const step = s => {
    if (d.phase === 'intro' && config.autoReady !== false) d.pieceReady(d.play.playId);
    clock.advance(s);
    d.tick();
  };
  return { d, step, clock };
}

test('a timer piece runs intro → playing → outro → next', () => {
  const { d, step } = setup([piece('a', { seconds: 30 }), piece('b', { seconds: 30 })]);
  d.tick();
  assert.equal(d.phase, 'intro');
  const first = d.play.slug;
  step(5);
  assert.equal(d.phase, 'playing');
  step(29.9);
  assert.equal(d.phase, 'playing');
  step(0.2);
  assert.equal(d.phase, 'outro');
  step(4);
  assert.equal(d.phase, 'intro');
  assert.notEqual(d.play.slug, first, 'does not repeat the piece it just played');
});

test('nothing plays until a host is ready', () => {
  const d = new Director({ config: {} });
  d.setPieces([piece('a')], { initial: true });
  d.tick();
  assert.equal(d.phase, 'idle');
  d.setHostsReady(1);
  d.tick();
  assert.equal(d.phase, 'intro');
});

test('lobby: nobody joins → countdown runs out → moves on', () => {
  const { d, step } = setup([piece('race', { ends: 'self', players: { min: 1, max: 4 }, controller: 'joystick' })], { only: 'race' });
  d.phoneConnected('p1');
  d.tick();
  step(5);
  assert.equal(d.phase, 'lobby');
  step(20);
  assert.equal(d.phase, 'outro');
  assert.equal(d.play.reason, 'Nobody joined');
});

test('lobby: players join, countdown ends, game starts; vn.end finishes it', () => {
  const { d, step } = setup([piece('race', { ends: 'self', players: { min: 1, max: 4 }, controller: 'joystick' })], { only: 'race' });
  d.phoneConnected('p1', { name: 'Ada' });
  d.tick();
  step(5);
  assert.equal(d.join('p1'), null);
  assert.equal(d.play.players.get('p1').name, 'Ada');
  step(20);
  assert.equal(d.phase, 'playing');
  d.pieceEnded(d.play.playId, { winner: 'Ada' });
  assert.equal(d.phase, 'outro');
  assert.deepEqual(d.play.result, { winner: 'Ada' });
});

test('lobby games stay open after the lobby: late joiners drop in mid-game, up to max', () => {
  const { d, step } = setup([piece('race', { ends: 'self', players: { min: 1, max: 3 }, controller: 'joystick' })], { only: 'race' });
  d.phoneConnected('p1', { name: 'Ada' });
  d.phoneConnected('p2', { name: 'Bo' });
  d.tick(); step(5);
  d.join('p1');
  step(20);
  assert.equal(d.phase, 'playing');
  assert.equal(d.join('p2'), null, 'a late joiner gets in');
  const bo = d.play.players.get('p2');
  assert.deepEqual([bo.name, bo.index, bo.colorName], ['Bo', 1, 'blue']);
  assert.equal(d.join('p3'), null);
  assert.equal(d.join('p4'), 'Game is full');
  d.leave('p2');
  assert.equal(d.join('p4'), null, 'a freed slot can be taken mid-game');
  assert.equal(d.play.players.get('p4').index, 1, 'and reuses the free colour');
  assert.equal(d.phase, 'playing');
  d.pieceEnded(d.play.playId, null);
  assert.equal(d.phase, 'outro');
  assert.equal(d.join('p5'), 'This round is over');
});

test('a mid-game join never restarts anything: same play, phase, clock and players', () => {
  for (const extra of [
    { ends: 'self', seconds: 100, players: { min: 1, max: 3, join: 'lobby' }, controller: 'joystick' },
    { seconds: 60, controller: 'touchpad' },   // drop-in (join: anytime)
  ]) {
    const { d, step } = setup([piece('g', extra)], { only: 'g' });
    d.tick(); step(5);
    d.join('a');
    if (d.phase === 'lobby') d.startNow('a');
    assert.equal(d.phase, 'playing');
    step(10);
    const before = { playId: d.play.playId, startedAt: d.play.startedAt, progress: d.play.progress, total: d.play.total, a: { ...d.play.players.get('a') } };
    assert.equal(d.join('b'), null);
    d.startNow('b');
    d.tick();
    assert.equal(d.phase, 'playing');
    assert.deepEqual(
      { playId: d.play.playId, startedAt: d.play.startedAt, progress: d.play.progress, total: d.play.total, a: { ...d.play.players.get('a') } },
      before,
    );
    assert.equal(d.play.players.size, 2);
  }
});

test('lobby fills up → starts immediately; start-now works with enough players', () => {
  const { d, step } = setup([piece('duel', { ends: 'self', players: { min: 2, max: 2 }, controller: 'dpad' })], { only: 'duel' });
  d.tick(); step(5);
  d.join('a');
  d.startNow('a');
  assert.equal(d.phase, 'lobby', 'start-now ignored below min players');
  d.join('b');
  assert.equal(d.phase, 'playing');
});

test('skip votes speed up the lobby countdown, and taking one back slows it again', () => {
  const g = { ends: 'self', players: { min: 1, max: 4, lobby_seconds: 40 }, controller: 'joystick' };
  const { d, step, clock } = setup([piece('race', g)], { only: 'race', skipBoost: 2 });
  for (const id of ['a', 'b', 'c', 'd', 'e']) d.phoneConnected(id);   // three votes skip it
  const shown = () => { const { rate, phaseEndsAt } = d.publicState().play; return Math.round(rate * (phaseEndsAt - clock.now()) / 100) / 10; };
  d.tick(); step(5);
  assert.equal(d.phase, 'lobby');
  d.join('a');
  step(10);
  assert.equal(shown(), 30);
  d.vote('b', 'skip');
  assert.equal(shown(), 30, 'the number carries on from where it was');
  step(6);                       // at 1 + 2 × 1/3
  assert.equal(shown(), 20);
  d.unvote('b', 'skip');
  step(10);
  assert.equal(shown(), 10);
  d.vote('c', 'skip');
  d.setPaused(true);
  clock.advance(60);
  d.vote('b', 'skip');           // 1 + 2 × 2/3, once it's running again
  d.setPaused(false);
  assert.equal(shown(), 10);
  step(4.2);
  assert.equal(d.phase, 'lobby');
  step(0.2);
  assert.equal(d.phase, 'playing');
});

test('a skip vote from the intro counts in the lobby, and a phone leaving can speed it up', () => {
  const g = { ends: 'self', players: { min: 1, max: 4, lobby_seconds: 40 }, controller: 'joystick' };
  const { d, step, clock } = setup([piece('race', g)], { only: 'race', skipBoost: 2 });
  for (const id of ['a', 'b', 'c', 'd', 'e']) d.phoneConnected(id);
  d.tick();
  d.vote('a', 'skip');
  step(5);
  assert.equal(d.phase, 'lobby');
  assert.ok(Math.abs(d.play.phaseEndsAt - clock.now() - 24_000) < 1);
  d.phoneDisconnected('e');      // four phones: two votes skip it, so one is worth 2×
  step(0);
  assert.ok(Math.abs(d.play.phaseEndsAt - clock.now() - 20_000) < 1);
});

test('anytime pieces accept joins while playing', () => {
  const { d, step } = setup([piece('life', { controller: 'touchpad', seconds: 60 })]);
  d.tick(); step(5);
  assert.equal(d.phase, 'playing');
  assert.equal(d.join('x'), null);
  assert.ok(d.isPlayer('x'));
});

test('skip needs half of connected phones', () => {
  const { d, step } = setup([piece('a'), piece('b')]);
  for (const id of ['p1', 'p2', 'p3', 'p4']) d.phoneConnected(id);
  d.tick(); step(5);
  d.vote('p1', 'skip');
  assert.equal(d.phase, 'playing');
  d.vote('p1', 'skip');
  assert.equal(d.phase, 'playing', 'same phone twice counts once');
  d.vote('p2', 'skip');
  assert.equal(d.phase, 'outro');
  assert.equal(d.play.reason, 'Skipped');
});

const sixPhones = d => { for (const id of ['p1', 'p2', 'p3', 'p4', 'p5', 'p6']) d.phoneConnected(id); };

test('one skip vote speeds the clock up, so the piece ends sooner', () => {
  const { d, step } = setup([piece('a', { seconds: 30 }), piece('b')], { skipBoost: 2 });
  sixPhones(d);
  d.tick(); step(0.1);
  assert.equal(d.phase, 'playing');
  assert.equal(d.votesNeeded(), 3, 'half of six phones');
  d.vote('p1', 'skip');
  assert.equal(d.play.rate, 1.67, '1 + 2 × 1/3');
  const { skip, linger, need, speedup } = d.publicState().play.votes;
  assert.deepEqual({ skip, linger, need, speedup }, { skip: 1, linger: 0, need: 3, speedup: 1.67 });
  step(3);
  assert.ok(Math.abs(d.play.progress - 5) < 0.05, '3 s at 1.67× uses 5 s of the clock');
  step(14.9);
  assert.equal(d.phase, 'playing');
  step(0.2);
  assert.equal(d.phase, 'outro', 'a 30 s piece is over in 18 s');
  assert.equal(d.play.reason, null, 'it ran out, it was not skipped');
});

test('skip votes stack until enough of them skip; taking them back restores the speed', () => {
  const { d, step } = setup([piece('a', { seconds: 60 }), piece('b')], { skipBoost: 2 });
  sixPhones(d);
  d.tick(); step(0.1);
  d.vote('p1', 'skip');
  d.vote('p2', 'skip');
  assert.equal(d.play.rate, 2.33);
  d.unvote('p2', 'skip');
  assert.equal(d.play.rate, 1.67);
  d.unvote('p1', 'skip');
  d.unvote('p1', 'skip');
  assert.equal(d.play.rate, 1, 'back to the room pace');
  assert.equal(d.publicState().play.votes.speedup, 1);
  d.vote('p1', 'skip'); d.vote('p2', 'skip');
  assert.equal(d.phase, 'playing');
  d.vote('p3', 'skip');
  assert.equal(d.phase, 'outro');
  assert.equal(d.play.reason, 'Skipped');
});

test('the skip speed-up multiplies the room pace; skipBoost 0 means votes only skip', () => {
  const { d, step } = setup([piece('a', { seconds: 60 }), piece('b')], { idleRate: 1.75, skipBoost: 2 });
  sixPhones(d);
  d.tick(); step(0.1);
  assert.equal(d.play.rate, 1.75);
  d.vote('p1', 'skip');
  assert.equal(d.play.rate, 2.92, 'quiet room 1.75 × 1.67');
  d.updateSettings({ skipBoost: 0 });
  step(0.1);
  assert.equal(d.play.rate, 1.75);
});

test("skip votes shorten a self-ending game's time cap", () => {
  const { d, step } = setup([piece('quiz', { ends: 'self', seconds: 120 })], { only: 'quiz', skipBoost: 2 });
  for (const id of ['p1', 'p2', 'p3', 'p4']) d.phoneConnected(id);
  d.tick(); step(0.1);
  assert.equal(d.play.rate, 1, 'unpaced by the room');
  d.vote('p1', 'skip');
  assert.equal(d.play.rate, 2, 'one vote of two: 1 + 2 × 1/2');
  step(59.8);
  assert.equal(d.phase, 'playing');
  step(0.2);
  assert.equal(d.phase, 'outro', 'the 120 s cap ran out in 60 s');
});

function fakeSocket() {
  const ws = new EventEmitter();
  ws.readyState = 1;
  ws.send = () => {};
  ws.ping = () => {};
  ws.close = () => { ws.readyState = 3; };
  ws.terminate = () => ws.emit('close');
  return ws;
}

test("the projector's Skip moves on at once, however many phones are in the room", () => {
  const { d, step } = setup([piece('a', { seconds: 60 }), piece('b')]);
  sixPhones(d);
  d.tick(); step(0.1);
  const hub = new Hub({ director: d, config: { adminKey: 'k' }, publicInfo: () => ({}) });
  const say = (ws, m) => ws.emit('message', JSON.stringify(m));
  const connect = hello => { const ws = fakeSocket(); hub.onConnection(ws); say(ws, hello); return ws; };
  try {
    const phone = connect({ t: 'hello', role: 'phone', id: 'phone-1' });
    say(phone, { t: 'skip' });
    assert.equal(d.play.skip.size, 1, 'a phone page without `on` votes');
    assert.equal(d.phase, 'playing', "and one phone's vote is not enough");
    say(phone, { t: 'skip', on: false });
    assert.equal(d.play.skip.size, 0, "a phone's second tap takes it back");

    const { slug } = d.play;
    say(connect({ t: 'hello', role: 'host', key: 'nope' }), { t: 'admin', a: 'next' });
    assert.equal(d.phase, 'playing', 'a page without the admin key cannot skip');
    say(connect({ t: 'hello', role: 'host', key: 'k' }), { t: 'admin', a: 'next' });
    assert.equal(d.phase, 'outro', 'the projector needs nobody else');
    step(4); step(0.1);
    assert.notEqual(d.play.slug, slug);
  } finally {
    hub.close();
  }
});

// ---- who's voting, for the screen -----------------------------------------------
// Phone ids are what a phone logs in with, so the screen gets names and keys, never ids.
const NAMED = { 'phone-ada-x7q2': 'Ada', 'phone-bo-k3m9': 'Bo', 'phone-cy-p4w1': 'Cy', 'phone-dee-z8r5': 'Dee', 'phone-eve-j2n6': 'Eve', 'phone-fay-v5t3': 'Fay' };
const [ADA, BO, CY, DEE] = Object.keys(NAMED);
const namedPhones = d => { for (const [id, name] of Object.entries(NAMED)) d.phoneConnected(id, { name }); };
const noIds = (value, what) => {
  const json = JSON.stringify(value);
  for (const id of Object.keys(NAMED)) assert.ok(!json.includes(id), `${what} must not carry the phone id ${id}`);
};
const toy = { controller: 'joystick', players: { min: 0, max: 4, join: 'anytime' }, seconds: 120 };

test('votes name the voters in vote order, in their player colour when playing, never by phone id', () => {
  const { d, step } = setup([piece('a', toy), piece('b')], { only: 'a' });
  namedPhones(d);
  d.tick(); step(0.1);
  d.join(ADA);
  const adaColor = d.play.players.get(ADA).color;
  d.vote(BO, 'skip');
  d.vote(ADA, 'skip');
  d.vote(CY, 'linger');
  const v = d.publicState().play.votes;
  assert.deepEqual(v.skippers.map(({ name, color }) => ({ name, color })), [{ name: 'Bo', color: null }, { name: 'Ada', color: adaColor }],
    'vote order; a phone that is not playing has no colour');
  assert.deepEqual(v.lingerers.map(x => x.name), ['Cy']);
  assert.equal(v.lingered, 15, 'the time the linger vote added');
  for (const x of [...v.skippers, ...v.lingerers]) assert.deepEqual(Object.keys(x).sort(), ['color', 'key', 'name']);
  assert.equal(new Set(v.skippers.map(x => x.key)).size, 2, 'each voter has their own key');
  noIds(d.publicState().play.votes, 'votes');

  // a rename shows straight away, under the same key
  const adaKey = v.skippers[1].key;
  d.setProfile(ADA, { name: 'Ada L' });
  assert.deepEqual(d.publicState().play.votes.skippers[1], { key: adaKey, name: 'Ada L', color: adaColor });
});

test('a taken-back vote drops out; the key stays put while a vote stands, and for that voter all play', () => {
  const { d, step } = setup([piece('a', { seconds: 60 }), piece('b')]);
  namedPhones(d);
  d.tick(); step(0.1);
  d.vote(ADA, 'skip');
  const key = who => d.publicState().play.votes.skippers.find(x => x.name === who)?.key;
  const ada = key('Ada');
  d.vote(BO, 'skip');
  d.vote(ADA, 'skip');   // a repeat changes nothing
  assert.equal(key('Ada'), ada, 'stable while the vote stands');
  assert.deepEqual(d.publicState().play.votes.skippers.map(x => x.name), ['Ada', 'Bo']);
  d.unvote(ADA, 'skip');
  assert.deepEqual(d.publicState().play.votes.skippers.map(x => x.name), ['Bo'], 'a take-back drops the voter');
  d.vote(ADA, 'skip');
  assert.deepEqual(d.publicState().play.votes.skippers.map(x => x.name), ['Bo', 'Ada'], 'voting again goes to the back');
  assert.equal(key('Ada'), ada, 'the same voter keeps their key for the play, so the screen need not pop again');
  d.vote(ADA, 'linger');
  assert.equal(d.publicState().play.votes.lingerers[0].key, ada, 'one key per voter, whatever they vote');
  d.boot(BO);
  assert.deepEqual(d.publicState().play.votes.skippers.map(x => x.name), ['Ada'], 'a booted phone drops out too');
  noIds(d.publicState().play, 'the play state');

  // a new play starts with nobody voting
  d.admin('next'); step(4); step(0.1);
  const next = d.publicState().play.votes;
  assert.deepEqual([next.skippers, next.lingerers, next.lingered], [[], [], 0]);
});

test('a skip that passes says who voted it off; the host skipping does not', () => {
  const { d, step } = setup([piece('a', toy), piece('b', toy)]);
  for (const id of [ADA, BO, CY, DEE]) d.phoneConnected(id, { name: NAMED[id] });
  d.tick(); step(0.1);
  d.join(BO);
  assert.equal(d.publicState().play.skippedBy, null);
  d.vote(ADA, 'skip');
  d.vote(BO, 'skip');
  assert.equal(d.phase, 'outro');
  const s = d.publicState().play;
  assert.deepEqual(s.skippedBy.map(x => x.name), ['Ada', 'Bo']);
  assert.equal(s.skippedBy[1].color, d.play.players.get(BO).color);
  noIds(s.skippedBy, 'skippedBy');

  step(4); step(0.1);
  assert.equal(d.publicState().play.skippedBy, null, 'the next play starts clean');
  d.admin('next');
  assert.equal(d.play.reason, 'Skipped');
  assert.equal(d.publicState().play.skippedBy, null, "the host's → is not a vote");
});

test('a pinned piece: skip votes do not speed it up, and enough of them restart it, naming who', () => {
  const { d, step } = setup([piece('a', { seconds: 30 }), piece('b', { seconds: 30 })], { skipBoost: 2 });
  for (const id of [ADA, BO, CY, DEE]) d.phoneConnected(id, { name: NAMED[id] });
  d.tick(); step(0.1);
  const { slug, playId } = d.play;
  d.admin('pin', slug);
  d.vote(ADA, 'skip');
  const v = d.publicState().play.votes;
  assert.equal(v.speedup, 1, 'the clock is held, so votes cannot make it faster');
  assert.deepEqual(v.skippers.map(x => x.name), ['Ada']);
  d.vote(BO, 'skip');
  assert.equal(d.phase, 'outro');
  assert.deepEqual(d.publicState().play.skippedBy.map(x => x.name), ['Ada', 'Bo']);
  step(4); step(0.1);
  assert.equal(d.play.slug, slug, 'pinned: it restarts');
  assert.notEqual(d.play.playId, playId);
});

test('a projector opened without the admin key watches: it plays, but has no host controls', () => {
  const { d, step } = setup([piece('a', { seconds: 60 }), piece('b')]);
  d.setHostsReady(0);
  sixPhones(d);
  const hub = new Hub({ director: d, config: { adminKey: 'k' }, publicInfo: () => ({}) });
  const say = (ws, m) => ws.emit('message', JSON.stringify(m));
  const sent = ws => ws.sent.map(s => JSON.parse(s));
  const connect = hello => { const ws = fakeSocket(); ws.sent = []; ws.send = s => ws.sent.push(s); hub.onConnection(ws); say(ws, hello); return ws; };
  try {
    const watcher = connect({ t: 'hello', role: 'host' });
    const welcome = sent(watcher).find(m => m.t === 'welcome');
    assert.equal(welcome?.role, 'host', 'no key: still a projector');
    assert.equal(welcome.admin, false);
    assert.equal(welcome.settings, undefined, 'no settings for a watcher');
    assert.equal(watcher.readyState, 1, 'not closed');

    say(watcher, { t: 'hostReady' });
    d.tick(); step(0.1);
    assert.ok(d.play, 'a started watcher is enough for the rotation to play');
    const slug = d.play.slug;
    say(watcher, { t: 'admin', a: 'next' });
    say(watcher, { t: 'admin', a: 'pause' });
    say(watcher, { t: 'admin', a: 'hide', slug });
    say(watcher, { t: 'settings', patch: { skipBoost: 0 } });
    assert.notEqual(d.phase, 'outro', 'next ignored');
    assert.equal(d.paused, false, 'pause ignored');
    assert.equal(d.hidden.has(slug), false, 'hide ignored');
    assert.notEqual(d.settings().skipBoost, 0, 'settings ignored');

    const keyed = connect({ t: 'hello', role: 'host', key: 'k' });
    assert.equal(sent(keyed).find(m => m.t === 'welcome').admin, true);
    say(keyed, { t: 'admin', a: 'pause' });
    assert.equal(d.paused, true, 'the keyed projector keeps its controls');
  } finally {
    hub.close();
  }
});

test('a keyed projector leads over watchers; a watcher leads when it is the only screen', () => {
  const { d } = setup([piece('a'), piece('b')]);
  const hub = new Hub({ director: d, config: { adminKey: 'k' }, publicInfo: () => ({}) });
  const say = (ws, m) => ws.emit('message', JSON.stringify(m));
  const connect = hello => { const ws = fakeSocket(); hub.onConnection(ws); say(ws, hello); say(ws, { t: 'hostReady' }); return ws; };
  const lead = () => hub.primaryHost()?.ws;
  try {
    const w1 = connect({ t: 'hello', role: 'host' });
    assert.equal(lead(), w1, 'the only screen leads, key or not');
    const k1 = connect({ t: 'hello', role: 'host', key: 'k' });
    assert.equal(lead(), k1, 'a keyed projector takes the lead from a watcher');
    connect({ t: 'hello', role: 'host' });
    assert.equal(lead(), k1, 'a later watcher does not take it');
    const k2 = connect({ t: 'hello', role: 'host', key: 'k' });
    assert.equal(lead(), k1, 'the first keyed projector keeps it');
    k1.emit('close');
    assert.equal(lead(), k2, 'the next keyed projector takes over');
    k2.emit('close');
    assert.equal(lead(), w1, 'with no keyed screens left, the oldest watcher leads');
    assert.equal(d.hostsReady, 2, 'watchers count as started screens');
  } finally {
    hub.close();
  }
});

test('a screen someone can see leads over a hidden tab, and the lead moves when that changes', () => {
  const { d } = setup([piece('a'), piece('b')]);
  const hub = new Hub({ director: d, config: { adminKey: 'k' }, publicInfo: () => ({}) });
  const say = (ws, m) => ws.emit('message', JSON.stringify(m));
  const connect = (hello, visible) => { const ws = fakeSocket(); hub.onConnection(ws); say(ws, hello); say(ws, { t: 'hostReady', visible }); return ws; };
  const lead = () => hub.primaryHost()?.ws;
  try {
    const hiddenKeyed = connect({ t: 'hello', role: 'host', key: 'k' }, false);
    assert.equal(lead(), hiddenKeyed, 'a hidden screen still leads when it is the only one');
    const tv = connect({ t: 'hello', role: 'host' }, true);
    assert.equal(lead(), tv, 'a visible watcher leads over a hidden keyed tab');
    const keyedTv = connect({ t: 'hello', role: 'host', key: 'k' });
    assert.equal(lead(), keyedTv, 'a visible keyed projector (old pages send no flag: visible) leads over a visible watcher');
    say(keyedTv, { t: 'visible', on: false });
    assert.equal(lead(), tv, 'when the lead is hidden, the visible screen takes over');
    say(hiddenKeyed, { t: 'visible', on: true });
    assert.equal(lead(), hiddenKeyed, 'and a keyed screen coming back into view outranks it');
    say(keyedTv, { t: 'visible', on: true });
    assert.equal(lead(), hiddenKeyed, 'an equal rank does not take the lead away');
  } finally {
    hub.close();
  }
});

test("any started screen's vn.ready() reveals the piece, even when the lead's report is lost", () => {
  const { d } = setup([piece('a'), piece('b')]);
  const hub = new Hub({ director: d, config: { adminKey: 'k' }, publicInfo: () => ({}) });
  const say = (ws, m) => ws.emit('message', JSON.stringify(m));
  const connect = hello => { const ws = fakeSocket(); hub.onConnection(ws); say(ws, hello); say(ws, { t: 'hostReady' }); return ws; };
  try {
    const lead = connect({ t: 'hello', role: 'host', key: 'k' });
    const other = connect({ t: 'hello', role: 'host' });
    assert.equal(hub.primaryHost()?.ws, lead);
    d.tick();
    const playId = d.play.playId;
    const unstarted = fakeSocket(); hub.onConnection(unstarted); say(unstarted, { t: 'hello', role: 'host' });
    say(unstarted, { t: 'piece', ev: 'ready', playId });
    say(other, { t: 'piece', ev: 'ready', playId: playId + 1 });
    assert.equal(d.play.ready, false, "a screen that hasn't started, or a stale playId, changes nothing");
    say(other, { t: 'piece', ev: 'ready', playId });
    assert.equal(d.play.ready, true, "the lead's ready never arrived, but another screen's counts");
    say(other, { t: 'piece', ev: 'end', playId, result: { winner: 'x' } });
    assert.equal(d.play.result, null, 'everything else still comes only from the lead');
  } finally {
    hub.close();
  }
});

test('linger extends a timer piece, capped at double', () => {
  const { d, step } = setup([piece('a', { seconds: 20 }), piece('b')], { lingerStepSeconds: 15 });
  d.tick(); step(5);
  d.vote('p1', 'linger');
  assert.equal(d.play.total, 35);
  d.vote('p2', 'linger');
  assert.equal(d.play.total, 40, 'capped at +seconds');
});

test('a second tap takes a linger vote back, and the seconds it added go with it', () => {
  const { d, step } = setup([piece('a', { seconds: 20 }), piece('b')], { lingerStepSeconds: 15 });
  d.tick(); step(5);
  d.vote('p1', 'linger');
  d.vote('p2', 'linger');
  assert.equal(d.play.total, 40);
  d.unvote('p2', 'linger');
  assert.equal(d.play.total, 35, 'p2 only added 5 s: the cap held it');
  assert.equal(d.publicState().play.votes.lingerers.length, 1);
  d.unvote('p2', 'linger');
  assert.equal(d.play.total, 35, 'taking it back twice does nothing');
  d.unvote('p1', 'linger');
  assert.equal(d.play.total, 20);
  assert.equal(d.publicState().play.votes.lingered, 0);
  d.vote('p1', 'linger');
  assert.equal(d.play.total, 35, 'voting again extends it again');
  step(30);
  assert.equal(d.phase, 'playing');
  d.unvote('p1', 'linger');
  assert.equal(d.play.total, 30, "never below the time already played: it ends now, it doesn't rewind");
  step(0.1);
  assert.equal(d.phase, 'outro');
});

test('an "again" vote taken back no longer replays the piece', () => {
  const { d, step } = setup([piece('g', { ends: 'self' }), piece('h')]);
  d.phoneConnected('p1');
  d.tick();
  const slug = d.play.slug;
  step(5);
  d.vote('p1', 'linger');
  d.unvote('p1', 'linger');
  d.pieceEnded(d.play.playId, null);
  step(4);
  assert.notEqual(d.play.slug, slug);
});

test('a rating sent after its play has finished changes that phone\'s vote on it', () => {
  const { d, step } = setup([piece('a', { seconds: 20 }), piece('b', { seconds: 20 })]);
  d.stats = new Stats(null);
  d.tick(); step(5);
  const first = d.play;
  d.react('p1', '🔥');
  step(20); step(4);
  assert.equal(d.phase, 'intro');
  assert.notEqual(d.play.playId, first.playId);
  const st = d.stats.get(first.slug);
  assert.deepEqual([st.score, st.voters], [1, 1], 'its votes went to the stats as it finished');
  d.rate('p1', first.playId, '👎');
  assert.deepEqual([st.score, st.voters], [-1.5, 1], 'the 🔥 vote became a 👎');
  assert.equal(st.emoji['👎'], 1);
  d.rate('p1', first.playId, '👎');
  assert.deepEqual([st.score, st.voters, st.emoji['👎']], [-1.5, 1, 1], 'the same rating again changes nothing');
  d.rate('p2', first.playId, '😍');
  assert.deepEqual([st.score, st.voters], [0.5, 2], 'a phone with no vote yet adds one');
  d.rate('p2', first.playId, '💀');
  assert.deepEqual([st.score, st.voters], [0.5, 2], 'an emoji that is no vote is no rating');
  d.rate('p3', 12345, '😍');
  assert.deepEqual([st.score, st.voters], [0.5, 2], 'an unknown play is ignored');
  assert.equal(d.play.verdicts.size, 0, 'the play now on is untouched');
  d.rate('p3', d.play.playId, '👍');
  assert.equal(d.play.verdicts.get('p3'), '👍', 'a rating of the play still on is an ordinary vote');
});

test('phones send linger { on: false } to take it back, and rate { playId, e } after a play', () => {
  const { d, step, hub, ada, say, floats } = reactRoom();
  try {
    say(ada, { t: 'linger' });
    assert.equal(d.play.linger.size, 1);
    say(ada, { t: 'linger', on: false });
    assert.equal(d.play.linger.size, 0);
    const first = d.play.playId;
    step(31); step(5);
    assert.notEqual(d.play?.playId, first);
    say(ada, { t: 'rate', playId: first, e: '😍' });
    assert.deepEqual([d.stats.get('show').score, d.stats.get('show').voters], [2, 1]);
    assert.deepEqual(floats(), [], "a late rating doesn't float over whatever is on now");
  } finally {
    hub.close();
  }
});

test('"again" votes on a self-ending piece replay it', () => {
  const { d, step } = setup([piece('g', { ends: 'self' }), piece('h')]);
  d.phoneConnected('p1');
  d.tick();
  const slug = d.play.slug;
  step(5);
  d.vote('p1', 'linger');
  d.pieceEnded(d.play.playId, null);
  step(4);
  assert.equal(d.play.slug, slug);
  assert.equal(d.play.why, 'again');
});

test('queue beats fresh beats shuffle; new pieces are announced', () => {
  const { d, step } = setup([piece('a'), piece('b'), piece('c')]);
  const toasts = [];
  d.on(ev => { if (ev.type === 'toast') toasts.push(ev.text); });
  d.phoneConnected('p1', { name: 'Ada' });
  d.tick();
  d.setPieces([piece('a'), piece('b'), piece('c'), piece('new')]);
  assert.match(toasts[0], /New: new/);
  d.enqueue('p1', 'c');
  d.admin('next');
  step(4);
  assert.equal(d.play.slug, 'c');
  assert.equal(d.play.why, 'requested');
  assert.equal(d.play.byName, 'Ada');
  d.admin('next'); step(4);
  assert.equal(d.play.slug, 'new');
  assert.equal(d.play.why, 'fresh');
});

test('a piece grown from a wish is by whoever wished it, not the account the forge builds under', () => {
  const { d, step } = setup([piece('wished'), piece('plain')], { only: 'wished' });
  d.lineageOf = slug => (slug === 'wished' || slug === 'later' ? { wishedBy: 'Ada with Bo' } : null);
  const toasts = [];
  d.on(ev => { if (ev.type === 'toast') toasts.push(ev.text); });
  d.tick(); step(5);
  assert.equal(d.publicState().play.author, 'octocat', 'the GitHub author stays as it is');
  assert.equal(d.publicState().play.wishedBy, 'Ada with Bo');
  d.setPieces([piece('wished'), piece('plain'), piece('later'), piece('other')]);
  assert.deepEqual(toasts, ['🆕 New: later by Ada with Bo', '🆕 New: other by @octocat']);
});

test('a piece that needs more players than phones is not picked', () => {
  const { d } = setup([piece('quad', { players: { min: 4, max: 4 }, controller: 'dpad' }), piece('solo')]);
  d.phoneConnected('p1');
  d.tick();
  assert.equal(d.play.slug, 'solo');
});

test('fatal piece errors skip it and tell the author', () => {
  const { d, step } = setup([piece('a'), piece('b')]);
  const msgs = [];
  d.on(ev => { if (ev.type === 'toPhone') msgs.push(ev); });
  d.phoneConnected('author-phone', { name: 'Octo', github: 'octocat' });
  d.tick(); step(5);
  d.pieceError(d.play.playId, { message: 'boom', fatal: true });
  assert.equal(d.phase, 'outro');
  assert.equal(d.play.reason, 'Crashed');
  assert.equal(msgs[0].phoneId, 'author-phone');
  assert.match(msgs[0].msg.text, /crashed: boom/);
});

test('pieces that crash twice are benched until updated', () => {
  const { d, step } = setup([piece('bad'), piece('good')], { recentWindow: 0 });
  d.phoneConnected('p1');
  for (let i = 0; i < 2; i++) {
    d.enqueue('p1', 'bad');
    d.admin('next'); step(4);
    assert.equal(d.play.slug, 'bad');
    step(5);
    d.pieceError(d.play.playId, { message: 'x', fatal: true });
  }
  assert.ok(!d.eligible().some(p => p.slug === 'bad'));
  d.setPieces([{ ...piece('bad'), version: 'v2' }, piece('good')]);
  assert.ok(d.eligible().some(p => p.slug === 'bad'));
});

test('pause freezes the clock', () => {
  const { d, step, clock } = setup([piece('a', { seconds: 30 }), piece('b')]);
  d.tick(); step(5);
  step(10);
  d.setPaused(true);
  clock.advance(100); d.tick();
  assert.equal(d.phase, 'playing');
  d.setPaused(false);
  step(10);
  assert.ok(Math.abs(d.play.progress - 20) < 0.01, `progress ${d.play.progress}`);
  step(10.1);
  assert.equal(d.phase, 'outro');
});

test('stale messages from an old play are ignored', () => {
  const { d, step } = setup([piece('a', { ends: 'self' }), piece('b', { ends: 'self' })]);
  d.tick(); step(5);
  const old = d.play.playId;
  d.admin('next'); step(4); step(5);
  d.pieceEnded(old, null);
  assert.equal(d.phase, 'playing');
});

test('intro waits for vn.ready() so the clock starts when the piece is visible', () => {
  const { d, step, clock } = setup([piece('a', { seconds: 30 }), piece('b')], { autoReady: false });
  d.tick();
  clock.advance(3); d.tick();
  assert.equal(d.phase, 'intro');
  d.pieceReady(d.play.playId);
  d.tick();
  assert.equal(d.phase, 'playing');
  assert.equal(d.play.total, 30);
});

test('a piece that never reports ready starts after the timeout anyway', () => {
  const { d, clock } = setup([piece('a'), piece('b')], { autoReady: false, readyTimeoutSeconds: 25 });
  d.tick();
  clock.advance(25); d.tick();
  assert.equal(d.phase, 'playing');
});

test('intro.style card holds the intro for its seconds', () => {
  const { d, clock } = setup([piece('a', { intro: { style: 'card', seconds: 6 } })], { autoReady: false });
  d.tick();
  d.pieceReady(d.play.playId);
  clock.advance(5); d.tick();
  assert.equal(d.phase, 'intro');
  clock.advance(1); d.tick();
  assert.equal(d.phase, 'playing');
});

test('outro is a quick transition unless there is a result or a notice', () => {
  const { d, step } = setup([piece('a', { ends: 'self' }), piece('b', { ends: 'self' })], { transitionSeconds: 1, resultSeconds: 6, noticeSeconds: 2.5 });
  d.tick(); step(0.1);
  d.pieceEnded(d.play.playId, null);
  const t0 = d.now();
  assert.equal(d.play.phaseEndsAt - t0, 1000);
  step(1); step(0.1);
  d.pieceEnded(d.play.playId, { winner: 'Ada' });
  assert.equal(d.play.phaseEndsAt - d.now(), 6000);
});

test('pacing: an idle room runs the clock fast, a busy one slow', () => {
  const { d, step, clock } = setup([piece('a', { seconds: 30 }), piece('b')], { idleRate: 1.75, busyRate: 0.5 });
  for (const id of ['p1', 'p2', 'p3', 'p4']) d.phoneConnected(id);
  d.tick(); step(0.1);
  assert.equal(d.paceRate(), 1.75);
  // one phone reacting a lot → 1x
  for (let i = 0; i < 4; i++) d.noteActivity('p1');
  assert.equal(d.paceRate(), 1);
  // three engaged phones → slowest
  for (const id of ['p2', 'p3']) for (let i = 0; i < 4; i++) d.noteActivity(id);
  assert.equal(d.paceRate(), 0.5);
  // activity ages out
  clock.advance(9); 
  assert.equal(d.paceRate(), 1.75);
});

test('a newcomer mid-piece adds newcomerSeconds, once per phone', () => {
  const { d, step } = setup([piece('a', { seconds: 30 }), piece('b')], { newcomerSeconds: 30 });
  d.tick(); step(0.1); step(0.1);
  assert.equal(d.phase, 'playing');
  const before = d.play.total;
  d.phoneConnected('p1');
  assert.equal(d.play.total, before + 30, 'a new phone arriving');
  d.phoneDisconnected('p1'); d.phoneConnected('p1');
  assert.equal(d.play.total, before + 30, 'a reconnect adds nothing');
  d.phoneConnected('p2');
  assert.equal(d.play.total, before + 60);
});

test('a player joining a game mid-play adds newcomerSeconds', () => {
  const g = { ends: 'self', players: { min: 0, max: 4, join: 'anytime' }, controller: 'joystick' };
  const { d, step } = setup([piece('race', g)], { only: 'race', newcomerSeconds: 30 });
  d.phoneConnected('p1');
  d.tick(); step(0.1); step(0.1);
  assert.equal(d.phase, 'playing');
  const before = d.play.total;
  assert.equal(d.join('p1'), null);
  assert.equal(d.play.total, before + 30);
  d.leave('p1'); d.join('p1');
  assert.equal(d.play.total, before + 30, 'rejoining adds nothing');
});

test('pacing: an untouched 30 s visual is over in about 17 s', () => {
  const { d, step } = setup([piece('a', { seconds: 30 }), piece('b')], { idleRate: 1.75 });
  d.tick(); step(0.1); step(0.1);
  for (let i = 0; i < 168; i++) step(0.1);
  assert.equal(d.phase, 'playing');
  for (let i = 0; i < 4; i++) step(0.1);
  assert.equal(d.phase, 'outro');
});

test('idle end: a game nobody touches ends; input keeps it going', () => {
  const g = { ends: 'self', players: { min: 1, max: 4 }, controller: 'joystick' };
  const { d, step } = setup([piece('race', g)], { only: 'race', idleEndSeconds: 20, lobbySeconds: 5 });
  d.phoneConnected('p1');
  d.tick(); step(0.1);
  d.join('p1');
  step(5);
  assert.equal(d.phase, 'playing');
  step(15); d.noteActivity('p1', { input: true });
  step(15);
  assert.equal(d.phase, 'playing', 'input 15 s ago keeps it alive');
  step(5.1);
  assert.equal(d.phase, 'outro');
  assert.equal(d.play.reason, "Nobody's playing");
});

test('idle end never applies to watch-only pieces', () => {
  const { d, step } = setup([piece('show', { ends: 'self', seconds: 120 })], { only: 'show', idleEndSeconds: 20 });
  d.tick(); step(0.1);
  step(60);
  assert.equal(d.phase, 'playing');
});

test('room-wide run limits clamp timer pieces; games get a cap', () => {
  const { d, step } = setup([piece('short', { seconds: 10 }), piece('long', { seconds: 200 }), piece('game', { ends: 'self', seconds: 600 })],
    { minSeconds: 30, maxSeconds: 60, maxGameSeconds: 300 });
  assert.equal(d.effectiveSeconds(d.pieces.get('short').manifest), 30);
  assert.equal(d.effectiveSeconds(d.pieces.get('long').manifest), 60);
  assert.equal(d.effectiveSeconds(d.pieces.get('game').manifest), 300);
  d.admin('play', 'long'); step(0.1); step(0.1);
  assert.equal(d.play.total, 60);
});

test('settings update live, are validated, and announce themselves', () => {
  const { d } = setup([piece('a')]);
  let announced = 0;
  d.on(ev => { if (ev.type === 'settings') announced++; });
  assert.deepEqual(d.updateSettings({ skipFraction: 0.25, maxSeconds: 45 }), []);
  assert.equal(d.cfg.skipFraction, 0.25);
  assert.equal(d.settings().maxSeconds, 45);
  assert.equal(announced, 1);
  const errs = d.updateSettings({ skipFraction: 7, bogus: 1, freshFirst: 'yes' });
  assert.equal(errs.length, 3);
  assert.equal(d.cfg.skipFraction, 0.25, 'bad values are not applied');
});

test('linger cap follows lingerMax', () => {
  const { d, step } = setup([piece('a', { seconds: 40 }), piece('b')], { lingerStepSeconds: 15, lingerMax: 0.5 });
  d.tick(); step(0.1);
  d.vote('p1', 'linger'); d.vote('p2', 'linger');
  assert.equal(d.play.total, 60, '40 s run can grow by at most 20 s');
});

test('recently built pieces come up more often in the shuffle', () => {
  let t = 10_000_000;
  const now = () => t;
  const mk = (slug, ageMin) => ({ ...piece(slug), updatedAt: t - ageMin * 60000 });
  let r = 0;
  const seq = [0.1, 0.5, 0.9, 0.3, 0.7];
  const d = new Director({ now, rng: () => seq[r++ % seq.length], config: { recentWindow: 0, recencyBoost: 9, recencyMinutes: 30, idleEndSeconds: 0 } });
  d.setPieces([mk('old', 600), mk('new', 1)], { initial: true });
  const counts = { old: 0, new: 0 };
  for (let i = 0; i < 50; i++) counts[d.chooseNext().slug]++;
  assert.ok(counts.new > counts.old * 3, JSON.stringify(counts));
});

test('freshFirst can be switched off', () => {
  const { d } = setup([piece('a'), piece('b')], { freshFirst: false });
  d.setPieces([piece('a'), piece('b'), piece('c')]);
  assert.notEqual(d.chooseNext().why, 'fresh');
});

test('up next lists requests, then fresh pieces, then the shuffle pick, and play follows it', () => {
  const { d, step } = setup([piece('a'), piece('b'), piece('c'), piece('d')], { recentWindow: 1 });
  d.phoneConnected('p1', { name: 'Ada' });
  d.tick();
  d.setPieces([piece('a'), piece('b'), piece('c'), piece('d'), piece('new')]);
  const other = ['a', 'b', 'c', 'd'].find(s => s !== d.play.slug);
  d.enqueue('p1', other);
  const up = d.upcoming();
  assert.deepEqual(up.map(u => u.why), ['requested', 'fresh', 'shuffle']);
  assert.equal(up[0].slug, other);
  assert.equal(up[0].byName, 'Ada');
  assert.equal(up[1].slug, 'new');
  const shuffle = up[2].slug;
  assert.ok(![other, 'new'].includes(shuffle), 'shuffle pick is not already listed');
  for (const want of [other, 'new', shuffle]) {
    d.admin('next'); step(4);
    assert.equal(d.play.slug, want);
  }
});

test('a player whose phone is gone for 20 s leaves; a quick reconnect keeps them', () => {
  const { d, step } = setup([piece('life', { controller: 'touchpad', seconds: 120 })], { only: 'life' });
  d.phoneConnected('p1', { name: 'Ada' });
  d.phoneConnected('p2', { name: 'Bo' });
  d.tick(); step(0.1);
  d.join('p1'); d.join('p2');
  d.phoneDisconnected('p1');
  d.phoneDisconnected('p2');
  step(10);
  d.phoneConnected('p2');            // Bo's phone comes back
  step(10.1);
  assert.ok(!d.isPlayer('p1'), 'Ada dropped');
  assert.ok(d.isPlayer('p2'), 'Bo kept');
});

test('steady input keeps the clients\' idle countdown fresh (no false warning)', () => {
  const g = { ends: 'self', players: { min: 1, max: 4 }, controller: 'joystick' };
  const { d, step } = setup([piece('race', g)], { only: 'race', idleEndSeconds: 20, lobbySeconds: 5 });
  d.phoneConnected('p1');
  d.tick(); step(0.1); d.join('p1'); step(5);
  assert.equal(d.phase, 'playing');
  let seen = d.publicState().play.idleEndsAt;
  d.on(ev => { if (ev.type === 'state') seen = d.publicState().play.idleEndsAt; });
  for (let i = 0; i < 300; i++) {          // 30 s of input every 100 ms
    d.noteActivity('p1', { input: true });
    step(0.1);
    const left = (seen - d.now()) / 1000;
    assert.ok(left > 8, `clients would show the warning with ${left.toFixed(1)} s left at ${i / 10} s`);
  }
});

test('dev hold: the clock never runs out', () => {
  const { d, step } = setup([piece('a', { seconds: 30 })], { only: 'a', hold: true });
  d.tick(); step(0.1);
  for (let i = 0; i < 100; i++) step(10);
  assert.equal(d.phase, 'playing');
});

test('self-ending games run their cap in real time, unpaced', () => {
  const { d, step } = setup([piece('quiz', { ends: 'self', players: { min: 1, max: 4 }, controller: 'buttons', buttons: ['A', 'B'] })],
    { only: 'quiz', idleRate: 1.75, idleEndSeconds: 0, lobbySeconds: 5 });
  d.phoneConnected('p1'); d.tick(); step(0.1); d.join('p1'); step(5);
  assert.equal(d.phase, 'playing');
  assert.equal(d.paceRate(), 1);
});

test('vn.busy() holds off the idle end', () => {
  const g = { ends: 'self', players: { min: 1, max: 4 }, controller: 'joystick' };
  const { d, step } = setup([piece('race', g)], { only: 'race', idleEndSeconds: 20, lobbySeconds: 5 });
  d.phoneConnected('p1'); d.tick(); step(0.1); d.join('p1'); step(5);
  step(15); d.pieceBusy(d.play.playId); step(15);
  assert.equal(d.phase, 'playing');
});

test('Vibes / Toys / Games filter: only checked kinds play, but requests still do', () => {
  const { d, step } = setup([piece('show'), piece('paint', { controller: 'touchpad' }), piece('race', { ends: 'self', players: { min: 1, max: 4 }, controller: 'joystick' })]);
  d.phoneConnected('p1', { name: 'Ada' });
  d.updateSettings({ playVibes: false, playToys: false });
  assert.deepEqual(d.eligible().map(p => p.slug), ['race']);
  assert.deepEqual(d.publicState().kinds, { vibe: false, toy: false, game: true });
  d.enqueue('p1', 'show');
  d.tick();
  assert.equal(d.play.slug, 'show', 'an explicit request plays even when its kind is off');
  d.admin('next'); step(4);
  assert.equal(d.play.slug, 'race');
});

// ---- Vibes only while no phone is in use ------------------------------------------
const quietRoom = () => [
  piece('show'), piece('stars'), piece('paint', { controller: 'touchpad', players: { min: 0, max: 8, join: 'anytime' } }),
  piece('race', { ends: 'self', players: { min: 1, max: 4 }, controller: 'joystick' }),
];
const kindsUp = d => [...new Set(d.eligible().map(p => p.manifest.kind))].sort();

test('with no phones only vibes play; everything does once one connects, and vibes again when it goes', () => {
  const { d, step } = setup(quietRoom());
  const nextUp = () => { d.admin('next'); step(4); step(0.1); return d.play.manifest.kind; };
  d.tick(); step(0.1);
  assert.equal(d.play.manifest.kind, 'vibe');
  for (let i = 0; i < 8; i++) assert.equal(nextUp(), 'vibe');
  const { playId } = d.play;
  d.phoneConnected('p1', { name: 'Ada' });
  d.tick();
  assert.equal(d.play.playId, playId, 'the vibe on screen is not cut off');
  assert.deepEqual(kindsUp(d), ['game', 'toy', 'vibe']);
  assert.ok(Array.from({ length: 6 }, nextUp).some(k => k !== 'vibe'));
  d.phoneDisconnected('p1');
  d.tick();
  assert.deepEqual(kindsUp(d), ['vibe']);
  assert.ok(d.upcoming().every(u => u.kind === 'vibe'), 'up next is picked again');
  for (let i = 0; i < 8; i++) assert.equal(nextUp(), 'vibe');
});

test('a phone left open stops counting after phoneIdleMinutes; using it brings the games back', () => {
  const { d, clock } = setup(quietRoom(), { phoneIdleMinutes: 5 });
  d.phoneConnected('p1', { name: 'Ada' });
  clock.advance(299);
  assert.deepEqual(kindsUp(d), ['game', 'toy', 'vibe']);
  clock.advance(2);
  assert.deepEqual(kindsUp(d), ['vibe']);
  d.phoneDisconnected('p1');
  d.phoneConnected('p1', { name: 'Ada', here: false });
  assert.deepEqual(kindsUp(d), ['vibe'], 'a reconnect by itself is nobody');
  d.phoneConnected('p1', { name: 'Ada', here: true });
  assert.deepEqual(kindsUp(d), ['game', 'toy', 'vibe'], 'opening the page is');
  clock.advance(301);
  d.phoneActive('p1');
  assert.deepEqual(kindsUp(d), ['game', 'toy', 'vibe']);
  d.boot('p1');
  assert.deepEqual(kindsUp(d), ['vibe'], 'a booted phone does not count');
});

test('an empty room: the host still plays anything, and a new game waits for someone', () => {
  const { d, step } = setup(quietRoom());
  d.tick(); step(0.1);
  d.admin('play', 'paint'); step(4); step(0.1);
  assert.equal(d.play.slug, 'paint');
  d.setPieces([...quietRoom(), piece('fresh', { controller: 'touchpad' })]);
  assert.equal(d.chooseNext().why, 'shuffle');
  d.phoneConnected('p1', { name: 'Ada' });
  assert.deepEqual(d.chooseNext(), { slug: 'fresh', why: 'fresh' });
});

test('an empty room with no vibes to play: the other kinds carry on', () => {
  const { d } = setup(quietRoom(), { playVibes: false });
  assert.deepEqual(kindsUp(d), ['toy'], 'the host turned vibes off');
  const none = setup(quietRoom().filter(p => p.manifest.kind !== 'vibe'));
  assert.deepEqual(kindsUp(none.d), ['toy']);
});

test('idle reason says why nothing plays', () => {
  const d = new Director({ config: {} });
  d.setHostsReady(1);
  d.tick();
  assert.equal(d.publicState().idleReason, 'empty');
  d.setPieces([{ slug: 'race', version: 'v', errors: [], manifest: validateManifest({ title: 'r', author: 'a', description: 'd', ends: 'self', controller: 'joystick', players: { min: 1, max: 4 } }).manifest }]);
  d.tick();
  assert.equal(d.publicState().idleReason, 'players');
  d.updateSettings({ playGames: false });
  assert.equal(d.publicState().idleReason, 'filtered');
});

test('enabled: false keeps a piece out of rotation and the queue, but the host can still play it', () => {
  const { d, step } = setup([piece('done'), piece('wip', { enabled: false })]);
  d.phoneConnected('p1');
  assert.deepEqual(d.eligible().map(p => p.slug), ['done']);
  assert.equal(d.enqueue('p1', 'wip'), false);
  d.tick();
  assert.equal(d.play.slug, 'done');
  d.admin('play', 'wip'); step(4);
  assert.equal(d.play.slug, 'wip');
});

test('pinning a piece from the projector library holds it, loops it, and unpinning resumes rotation', () => {
  const { d, step } = setup([piece('a', { seconds: 30 }), piece('b', { seconds: 30 }), piece('g', { ends: 'self' })]);
  d.tick(); step(0.1);
  d.admin('pin', 'g'); step(4); step(0.1);
  assert.equal(d.play.slug, 'g');
  assert.equal(d.publicState().pinned, 'g');
  step(400);
  assert.equal(d.phase, 'playing', 'no time limit while pinned');
  d.pieceEnded(d.play.playId, { winner: 'x' }); step(4); step(0.1);
  assert.equal(d.play.slug, 'g', 'a pinned game starts again when it ends');
  d.admin('unpin');
  d.pieceEnded(d.play.playId, null); step(4);
  assert.notEqual(d.play.slug, 'g');
});

test('pinning the piece that is playing now holds it in place (no restart) and unpinning lets it move on', () => {
  const { d, step } = setup([piece('a', { seconds: 30 }), piece('b', { seconds: 30 })]);
  d.tick(); step(4); step(0.1);
  const { slug, playId } = d.play;
  assert.equal(d.phase, 'playing');
  d.admin('pin', slug);
  assert.equal(d.play.playId, playId, 'pinning the current piece does not restart it');
  assert.equal(d.publicState().pinned, slug);
  step(400);
  assert.equal(d.phase, 'playing', 'the clock is held while pinned');
  assert.equal(d.play.playId, playId);
  d.admin('unpin');
  step(120); step(4); step(0.1);
  assert.notEqual(d.play.playId, playId, 'rotation resumes after unpinning');
});

test("Library mode: an admin phone's ⚡ Now is the new pick, and stays on", () => {
  const { d, step } = setup([piece('a', { seconds: 30 }), piece('b', { seconds: 30 }), piece('c', { seconds: 30 })]);
  d.tick(); step(0.1);
  d.admin('pin', d.play.slug);
  d.admin('play', 'c'); step(4); step(0.1);
  assert.equal(d.play.slug, 'c');
  assert.equal(d.publicState().pinned, 'c');
  step(400);
  assert.equal(d.phase, 'playing');
  assert.equal(d.queue.length, 0, 'nothing is left waiting for the rotation');
});

test('Library mode: a piece pinned in overtime stays on when the room goes quiet', () => {
  const { d, step } = setup([piece('a', { seconds: 30, controller: 'joystick', players: { min: 0, max: 4, join: 'anytime' } }), piece('b')], { holdWhileActive: true, settleSeconds: 10, holdMaxSeconds: 300 });
  d.phoneConnected('phone-1', { name: 'Ada' });
  d.tick(); step(0.1);
  const { slug, playId } = d.play;
  for (let i = 0; i < 35; i++) { d.noteActivity('phone-1'); step(1); }
  assert.ok(d.publicState().play.holding, 'its time is up, and it stays while the room is in it');
  d.admin('pin', slug);
  step(60); step(60);
  assert.equal(d.phase, 'playing');
  assert.equal(d.play.playId, playId, 'it does not start over');
});

// ---- the projector's player list and Boot --------------------------------------
test('boot: the phone leaves the play, its votes and request go, and it stops counting as a phone', () => {
  const g = { controller: 'joystick', players: { min: 0, max: 4, join: 'anytime' }, seconds: 120 };
  const { d, step } = setup([piece('race', g), piece('b')], { only: 'race' });
  sixPhones(d);
  d.tick(); step(0.1);
  d.join('p1'); d.join('p2');
  d.vote('p1', 'skip');
  d.vote('p1', 'linger');
  d.enqueue('p1', 'b');
  assert.equal(d.votesNeeded(), 3);
  const told = [];
  d.on(ev => { if (ev.type === 'toPhone') told.push(ev); });

  assert.equal(d.boot('p1'), true);
  assert.ok(!d.isPlayer('p1'), 'out of the game: the slot is free');
  assert.ok(d.isPlayer('p2'), 'nobody else is touched');
  assert.equal(d.play.skip.size, 0, 'skip vote dropped');
  assert.equal(d.play.linger.size, 0, 'linger vote dropped');
  assert.deepEqual(d.queue, [], 'play-next request dropped');
  assert.equal(d.connectedPhones(), 5, 'no longer counts as a phone in the room');
  assert.equal(d.publicState().phones, 5);
  assert.deepEqual(told, [{ type: 'toPhone', phoneId: 'p1', msg: { t: 'booted' } }], 'the phone is told');
  assert.equal(d.boot('p1'), false, 'booting twice does nothing');

  // until they tap Rejoin, the phone counts for nothing
  d.vote('p1', 'skip');
  assert.equal(d.play.skip.size, 0, 'cannot vote');
  assert.ok(d.join('p1'), 'cannot join');
  assert.equal(d.enqueue('p1', 'b'), false, 'cannot queue');
  // a reconnect (lock screen, reload) doesn't undo it
  d.phoneDisconnected('p1'); d.phoneConnected('p1');
  assert.ok(d.isBooted('p1'));
  assert.equal(d.connectedPhones(), 5);
});

test('rejoin after a boot drops a player straight back into the same game, mid-round', () => {
  const g = { controller: 'joystick', players: { min: 1, max: 4 }, ends: 'self', seconds: 300 };
  const { d, step } = setup([piece('race', g)], { only: 'race', lobbySeconds: 5 });
  d.phoneConnected('p1', { name: 'Ada' });
  d.phoneConnected('p2', { name: 'Bo' });
  d.phoneConnected('p3', { name: 'Cy' });
  d.tick(); step(0.1);
  d.join('p1'); d.join('p2');
  step(5);
  assert.equal(d.phase, 'playing');
  step(30);
  d.boot('p1');
  const { playId, progress } = d.play;
  assert.equal(d.rejoin('p1'), null);
  assert.ok(!d.isBooted('p1'));
  assert.ok(d.isPlayer('p1'), 'back in the game');
  assert.equal(d.play.playId, playId, 'same play: nothing restarted');
  assert.equal(d.phase, 'playing');
  assert.equal(d.play.progress, progress, 'the clock carries on');
  assert.equal(d.connectedPhones(), 3, 'counts again');

  // a phone that wasn't playing just comes back to the remote
  d.boot('p3');
  assert.equal(d.rejoin('p3'), null);
  assert.ok(!d.isPlayer('p3'));
  assert.equal(d.connectedPhones(), 3);
  assert.equal(d.rejoin('p3'), null, 'rejoin when not booted is harmless');
});

test('a player booted in one game rejoins as a phone once that game is over', () => {
  const g = { controller: 'joystick', players: { min: 0, max: 4, join: 'anytime' }, seconds: 30 };
  const { d, step } = setup([piece('a', g), piece('b', g)]);
  d.phoneConnected('p1');
  d.tick(); step(0.1);
  d.join('p1');
  d.boot('p1');
  d.admin('next'); step(4); step(0.1);
  d.rejoin('p1');
  assert.ok(!d.isPlayer('p1'), 'not pushed into the next piece: they join it themselves');
  assert.equal(d.join('p1'), null, 'and can');
});

test('booting a ghost phone lowers the votes needed, so the votes already in can skip', () => {
  const { d, step } = setup([piece('a', { seconds: 60 }), piece('b')], { skipBoost: 2 });
  for (const id of ['p1', 'p2', 'ghost']) d.phoneConnected(id);
  d.tick(); step(0.1);
  d.vote('p1', 'skip');
  assert.equal(d.votesNeeded(), 2);
  assert.equal(d.play.rate, 2, 'one vote of two');
  d.boot('ghost');
  assert.equal(d.phase, 'outro', 'one vote of one: skipped');
  assert.equal(d.play.reason, 'Skipped');
  assert.deepEqual(d.publicState().play.skippedBy.map(v => v.name), ['Guest'], 'the vote that was in skipped it');
});

test('booting someone else re-times the clock to the new votes needed', () => {
  const { d, step } = setup([piece('a', { seconds: 60 }), piece('b')], { skipBoost: 2 });
  sixPhones(d);
  d.tick(); step(0.1);
  d.vote('p1', 'skip');
  assert.equal(d.play.rate, 1.67, 'one vote of three');
  d.boot('p6'); d.boot('p5');
  assert.equal(d.votesNeeded(), 2);
  assert.equal(d.play.rate, 2, 'one vote of two');
  assert.equal(d.phase, 'playing');
});

test('roster: connected phones and offline players, with votes, requests and boots', () => {
  const g = { controller: 'joystick', players: { min: 0, max: 4, join: 'anytime' }, seconds: 120 };
  const { d, step, clock } = setup([piece('race', g), piece('b')], { only: 'race' });
  d.phoneConnected('p1', { name: 'Ada', github: '@ada' });
  d.phoneConnected('p2', { name: 'Bo' });
  d.phoneConnected('p3', { name: 'Cy' });
  d.phoneConnected('p4', { name: 'Dee' });
  const t0 = clock.now();
  d.tick(); step(0.1);
  d.join('p1'); d.join('p2');
  d.vote('p1', 'skip'); d.vote('p3', 'linger'); d.react('p3', '😍');
  d.enqueue('p3', 'b');
  step(5);
  d.phoneActive('p3');
  d.phoneDisconnected('p2');          // still holds a slot for 20 s
  d.phoneDisconnected('p4');          // not playing: off the list
  d.phoneConnected('p5', { name: 'Eli' });
  d.boot('p5');
  const r = d.roster(new Set(['p1']));
  const by = Object.fromEntries(r.phones.map(x => [x.id, x]));
  assert.deepEqual(Object.keys(by).sort(), ['p1', 'p2', 'p3', 'p5']);
  assert.deepEqual(by.p1, {
    id: 'p1', name: 'Ada', github: 'ada', online: true, goneAt: 0, lastActive: t0, booted: false, admin: true,
    player: { index: 0, color: by.p1.player.color, colorName: 'red' }, skip: true, linger: false, verdict: null, request: null,
  });
  assert.equal(by.p2.online, false);
  assert.equal(by.p2.goneAt, clock.now());
  assert.equal(by.p2.player.colorName, 'blue');
  assert.equal(by.p3.player, null);
  assert.equal(by.p3.linger, true);
  assert.equal(by.p3.verdict, '😍');
  assert.equal(by.p3.request, 'b', 'their pending Play next (by title)');
  assert.equal(by.p3.lastActive, clock.now());
  assert.equal(by.p5.booted, true);
  assert.equal(r.connected, 2, 'p1 and p3: p2 and p4 are gone, p5 is booted');
  assert.deepEqual(r.votes, { skip: 1, linger: 1, need: 1 });
  assert.equal(r.maxPlayers, 4);
  assert.ok(!('roster' in d.publicState()) && !JSON.stringify(d.publicState()).includes('"lastActive"'), 'the list is not public');
});

test('the player list and Boot are for the keyed projector only; a booted phone is ignored until it rejoins', () => {
  const g = { controller: 'joystick', players: { min: 0, max: 4, join: 'anytime' }, seconds: 120 };
  const { d, step, clock } = setup([piece('race', g)], { only: 'race' });
  d.setHostsReady(0);
  const hub = new Hub({ director: d, config: { adminKey: 'k' }, publicInfo: () => ({}) });
  const say = (ws, m) => ws.emit('message', JSON.stringify(m));
  const got = (ws, t) => ws.sent.map(s => JSON.parse(s)).filter(m => m.t === t);
  const connect = hello => { const ws = fakeSocket(); ws.sent = []; ws.send = s => ws.sent.push(s); hub.onConnection(ws); say(ws, hello); return ws; };
  const flush = () => new Promise(r => setImmediate(r));
  return (async () => {
    try {
      const keyed = connect({ t: 'hello', role: 'host', key: 'k' });
      const watcher = connect({ t: 'hello', role: 'host' });
      say(keyed, { t: 'hostReady' });
      d.tick(); step(0.1);
      const ada = connect({ t: 'hello', role: 'phone', id: 'phone-ada', name: 'Ada' });
      const bo = connect({ t: 'hello', role: 'phone', id: 'phone-bo', name: 'Bo', key: 'k' });
      say(ada, { t: 'join' });
      say(bo, { t: 'join' });

      // the list: only to an admin projector that asked for it
      say(watcher, { t: 'roster', on: true });
      say(keyed, { t: 'roster', on: true });
      say(ada, { t: 'roster', on: true });
      await flush();
      assert.equal(got(watcher, 'roster').length, 0, 'never to a watcher');
      assert.equal(got(ada, 'roster').length, 0, 'never to a phone');
      const list = got(keyed, 'roster').at(-1);
      assert.equal(list.serverNow, clock.now(), 'with the server clock, for the ages');
      assert.deepEqual(list.phones.map(x => [x.name, !!x.player, x.admin]), [['Ada', true, false], ['Bo', true, true]]);

      // last active: what a person does counts; reconnects and a controller's own keepalive pings don't
      const before = d.phones.get('phone-ada').lastActive;
      clock.advance(10);
      say(ada, { t: 'alive', touch: false });
      ada.emit('close');
      const ada2 = connect({ t: 'hello', role: 'phone', id: 'phone-ada', name: 'Ada' });
      assert.equal(d.phones.get('phone-ada').lastActive, before);
      say(ada2, { t: 'react', e: '🔥' });
      assert.equal(d.phones.get('phone-ada').lastActive, clock.now());

      // a watcher can't boot; the keyed projector can
      say(watcher, { t: 'boot', p: 'phone-ada' });
      assert.ok(d.isPlayer('phone-ada'), 'a watcher cannot boot');
      say(ada2, { t: 'boot', p: 'phone-bo' });
      assert.ok(d.isPlayer('phone-bo'), 'a phone cannot boot');
      say(keyed, { t: 'boot', p: 'phone-ada' });
      assert.ok(!d.isPlayer('phone-ada'));
      assert.equal(got(ada2, 'booted').length, 1, 'the phone is told');
      await flush();
      assert.equal(got(keyed, 'roster').at(-1).phones.find(x => x.name === 'Ada').booted, true);

      // booted: input doesn't drop it back in, votes don't count, a reconnect stays booted
      say(ada2, { t: 'in', d: { type: 'pad', x: 1, y: 0 } });
      say(ada2, { t: 'skip', on: true });
      say(ada2, { t: 'join' });
      assert.ok(!d.isPlayer('phone-ada'), 'input from a booted phone does not join it');
      assert.equal(d.play.skip.size, 0);
      ada2.emit('close');
      const ada3 = connect({ t: 'hello', role: 'phone', id: 'phone-ada', name: 'Ada' });
      assert.equal(got(ada3, 'welcome')[0].booted, true, 'still booted after a reconnect');

      // Rejoin: straight back into the running game
      const playId = d.play.playId;
      say(ada3, { t: 'rejoin' });
      assert.ok(d.isPlayer('phone-ada'));
      assert.equal(d.play.playId, playId);
      const ada4 = connect({ t: 'hello', role: 'phone', id: 'phone-ada', name: 'Ada' });
      assert.equal(got(ada4, 'welcome')[0].booted, false);
    } finally {
      hub.close();
    }
  })();
});

// A hub with a keyed projector and one phone, for the reaction tests.
function reactRoom() {
  const { d, step } = setup([piece('show', { seconds: 30 })], { only: 'show' });
  d.stats = new Stats(null);
  d.setHostsReady(0);
  const hub = new Hub({ director: d, config: { adminKey: 'k' }, publicInfo: () => ({}) });
  const say = (ws, m) => ws.emit('message', JSON.stringify(m));
  const connect = hello => { const ws = fakeSocket(); ws.sent = []; ws.send = x => ws.sent.push(JSON.parse(x)); hub.onConnection(ws); say(ws, hello); return ws; };
  const host = connect({ t: 'hello', role: 'host', key: 'k' });
  say(host, { t: 'hostReady' });
  d.tick(); step(0.1);
  const ada = connect({ t: 'hello', role: 'phone', id: 'phone-ada', name: 'Ada' });
  const floats = () => host.sent.filter(m => m.t === 'react').map(m => m.e);
  return { d, step, hub, host, ada, say, connect, floats };
}

test('every emoji floats and reaches the piece, and is also the phone\'s vote: the last one with a value', () => {
  const { d, step, hub, ada, say, floats } = reactRoom();
  try {
    assert.equal(d.phase, 'playing');
    say(ada, { t: 'react', e: '😍' });
    assert.deepEqual(floats(), ['😍'], 'floats on the projector (which hands it to the piece)');
    assert.deepEqual([...d.play.verdicts], [['phone-ada', '😍']], 'and is their vote');
    say(ada, { t: 'react', e: '🔥' });
    assert.equal(d.play.verdicts.get('phone-ada'), '🔥', '🔥 is a vote too: the latest wins');
    say(ada, { t: 'react', e: '💀' });
    assert.equal(d.play.verdicts.get('phone-ada'), '🔥', '💀 is a reaction only: the vote stays');
    say(ada, { t: 'react', e: '👎' });
    assert.deepEqual(floats(), ['😍', '🔥', '💀', '👎']);
    assert.equal(d.play.verdicts.get('phone-ada'), '👎');
    assert.deepEqual(d.publicState().play.verdicts, { '👎': 1 }, 'one vote per phone');
    assert.deepEqual(d.publicState().play.emoji, { '😍': 1, '🔥': 1, '💀': 1, '👎': 1 }, 'each emoji counts towards the piece');
    say(ada, { t: 'react', e: '🙃' });
    say(ada, { t: 'rate', v: 'up' });
    assert.equal(floats().length, 4, 'only the known emoji');
    say(ada, { t: 'react', e: '👍' });
    step(31); step(5);   // the play ends: its votes go to the stats, one per phone
    const st = d.stats.get('show');
    assert.deepEqual([st.plays, st.score, st.voters], [1, 1, 1], 'the 👍 they ended on, worth +1');
  } finally {
    hub.close();
  }
});

test('an emoji counts once per phone per play, however often it is sent', () => {
  const { d, step, hub, ada, say, connect, floats } = reactRoom();
  const bo = connect({ t: 'hello', role: 'phone', id: 'phone-bo', name: 'Bo' });
  const realNow = Date.now;
  let t = realNow();
  Date.now = () => t;
  try {
    for (let i = 0; i < 3; i++) { say(ada, { t: 'react', e: '🔥' }); t += 400; }
    say(bo, { t: 'react', e: '🔥' });
    assert.equal(floats().length, 4, 'every tap floats');
    assert.deepEqual(d.publicState().play.emoji, { '🔥': 2 }, 'but counts once per phone');
    step(31); step(5);
    d.tick(); step(0.1);   // the next play of the same piece counts afresh
    assert.equal(d.phase, 'playing');
    say(ada, { t: 'react', e: '🔥' });
    assert.equal(d.stats.get('show').emoji['🔥'], 3);
  } finally {
    Date.now = realNow;
    hub.close();
  }
});

test('reactions are rate-limited per phone (4 a second); a vote over the limit still counts', () => {
  const { d, hub, ada, say, floats } = reactRoom();
  const realNow = Date.now;
  let t = realNow();
  Date.now = () => t;
  try {
    for (let i = 0; i < 6; i++) say(ada, { t: 'react', e: '🔥' });
    assert.equal(floats().length, 4, 'four a second float');
    say(ada, { t: 'react', e: '👍' });
    assert.equal(floats().length, 4, 'a fifth does not float…');
    assert.equal(d.play.verdicts.get('phone-ada'), '👍', '…but it is still their vote');
    assert.equal(d.stats.get('show').emoji['👍'], 1, '…and it counts');
    t += 1001;
    say(ada, { t: 'react', e: '👍' });
    assert.deepEqual(floats().slice(4), ['👍'], 'a second later it floats again');
  } finally {
    Date.now = realNow;
    hub.close();
  }
});
