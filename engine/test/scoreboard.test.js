import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { Director } from '../server/director.js';
import { Scoreboard, placePoints, cleanHighlight, emcee, MAX_PER_PLAY, PLAYED_POINTS } from '../server/scoreboard.js';
import { validateManifest } from '../server/manifest.js';

const HOUR = 3600_000;
const JPEG = 'data:image/jpeg;base64,' + Buffer.from([0xff, 0xd8, 0xff, 0xe0, 1, 2, 3]).toString('base64');

function piece(slug, extra = {}) {
  const { manifest, errors } = validateManifest({ title: slug, author: 'octocat', description: 'd', ...extra });
  assert.deepEqual(errors, []);
  return { slug, manifest, version: 'v1', errors: [] };
}
const GAME = { ends: 'self', controller: 'joystick', players: { min: 0, max: 8, join: 'anytime' } };

function setup({ pieces = [piece('a', GAME), piece('b', GAME), piece('c', GAME)], config = {}, phones = ['ada1', 'bo22', 'cy33'], dir = null, rng = () => 0 } = {}) {
  let t = 1_800_000_000_000;
  const clock = { now: () => t, advance: s => { t += s * 1000; } };
  const board = new Scoreboard(dir, { now: clock.now, rng });
  const d = new Director({ now: clock.now, rng, board, config: { transitionSeconds: 1, resultSeconds: 4, idleRate: 1, busyRate: 1, newcomerSeconds: 0, idleEndSeconds: 0, showEvery: 1, ...config } });
  const sent = [];
  const toasts = [];
  d.on(ev => { if (ev.type === 'toPhone') sent.push(ev); if (ev.type === 'toast') toasts.push(ev.text); });
  d.setPieces(pieces, { initial: true });
  d.setHostsReady(1);
  for (const id of phones) d.phoneConnected(id, { name: id.replace(/\d+/, '') });
  const run = s => { clock.advance(s); d.tick(); };
  // start the next piece and get everyone playing
  const begin = () => {
    if (d.phase === 'idle' || d.phase === 'show') { if (d.phase === 'show') run(60); else d.tick(); }
    assert.equal(d.phase, 'intro');
    d.pieceReady(d.play.playId);
    d.tick();
    assert.equal(d.phase, 'playing');
    for (const id of phones) d.join(id);
    return d.play.playId;
  };
  return { d, board, clock, run, begin, sent, toasts };
}
const row = (id, score, extra = {}) => ({ id, name: id.replace(/\d+/, ''), score, ...extra });
const totals = board => Object.fromEntries(board.standings().map(r => [r.id, r.points]));

// ---- points ---------------------------------------------------------------------
test('placePoints: by place, equal scores share one, nothing scored is only a thank-you', () => {
  assert.deepEqual([...placePoints([row('a', 9), row('b', 7), row('c', 7), row('d', 1), row('e', 0)])],
    [['a', 100], ['b', 80], ['c', 80], ['d', 55], ['e', PLAYED_POINTS]]);
  assert.deepEqual([...placePoints([row('a', 0), row('b', 0)]).values()], [PLAYED_POINTS, PLAYED_POINTS]);
  assert.deepEqual([...placePoints([row('a', '0:41.3'), row('b', '0:44.0')]).values()], [100, 80], 'text scores go by order');
  assert.deepEqual([...placePoints([row('a', ''), row('b', '')]).values()], [100, 80], 'no scores at all: by order, not a tie');
  assert.equal(placePoints(Array.from({ length: 30 }, (_, i) => row(`p${i}`, 99 - i))).get('p29'), 20);
});

test('vn.end with player ids on the scores earns points by place', () => {
  const { d, board, run, begin } = setup();
  const id = begin();
  d.pieceEnded(id, { winner: 'ada', scores: [row('ada1', 9), row('bo22', 5), { name: 'CPU', score: 4 }, row('cy33', 1)] });
  assert.deepEqual(d.publicState().play.result.scores.map(s => s.points), [100, 80, undefined, 65], 'the result box can show them; a CPU row takes no place');
  assert.equal(JSON.stringify(d.publicState().play.result).includes('ada1'), false, 'ids stay on the server');
  assert.deepEqual(totals(board), {}, 'they count once the play is over');
  run(4);
  assert.deepEqual(totals(board), { ada1: 100, bo22: 80, cy33: 65 });
});

test('scores without ids earn nothing, and unknown ids are ignored', () => {
  const { d, board, run, begin } = setup();
  d.pieceEnded(begin(), { winner: 'ada', scores: [{ name: 'ada', score: 9 }, row('nobody', 5), { id: { x: 1 }, name: 'x', score: 2 }] });
  run(4);
  assert.deepEqual(totals(board), {});
});

test('a game can say what each score is worth, and give points as it goes; both cap at the most a play can give', () => {
  const { d, board, run, begin } = setup();
  const id = begin();
  d.piecePoints(id, 'ada1', 30);
  d.piecePoints(id, 'ada1', 12.6);
  d.piecePoints(id, 'cy33', 500);
  for (const bad of [-5, 0, NaN, Infinity, '7', null]) d.piecePoints(id, 'bo22', bad);
  d.piecePoints(id, 'stranger', 50);
  d.piecePoints(id - 1, 'bo22', 50);
  d.pieceEnded(id, { scores: [row('ada1', 9, { points: 40 }), row('bo22', 5), row('cy33', 1, { points: 20 })] });
  run(4);
  assert.deepEqual(totals(board), { cy33: MAX_PER_PLAY, ada1: 83 }, 'no place points on top once the game gives its own');
});

test('points given in the last second of a timer piece count; someone who left keeps theirs', () => {
  const { d, board, run, begin } = setup({ pieces: [piece('t', { ...GAME, ends: 'timer', seconds: 30 }), piece('u', GAME)] });
  let id = begin();
  if (d.play.slug !== 't') { d.admin('play', 't'); run(1); id = begin(); }
  d.leave('bo22');
  run(31);
  assert.equal(d.phase, 'outro');
  d.piecePoints(id, 'ada1', 50);
  d.piecePoints(id, 'bo22', 20);
  run(1);
  assert.deepEqual(totals(board), { ada1: 50, bo22: 20 });
  d.piecePoints(id, 'ada1', 50);
  assert.equal(board.standingOf('ada1').points, 50, 'too late once it has moved on');
});

test('points add up over games, by phone, under the latest name; a phone hears its own standing', () => {
  const { d, board, run, begin, sent } = setup();
  d.pieceEnded(begin(), { scores: [row('ada1', 9), row('bo22', 5)] });
  run(4);
  d.setProfile('bo22', { name: 'Bobby' });
  assert.equal(board.standings()[1].name, 'Bobby');
  const id = begin();
  d.pieceEnded(id, { scores: [row('bo22', 9), row('ada1', 5)] });
  sent.length = 0;
  run(4);
  assert.deepEqual(totals(board), { ada1: 180, bo22: 180 });
  assert.deepEqual(board.standings().map(r => r.rank), [1, 1]);
  const mine = sent.find(m => m.phoneId === 'ada1' && m.msg.t === 'points').msg;
  assert.deepEqual(mine, { t: 'points', points: 180, rank: 1, of: 2, look: 0, gained: 80, playId: id });
});

test('a new night starts fresh after hours with no points, and the host can start over', () => {
  const { d, board, run, begin, clock, sent } = setup();
  d.pieceEnded(begin(), { scores: [row('ada1', 9)] });
  run(4);
  clock.advance(7 * 3600);
  assert.deepEqual(totals(board), { ada1: 100 });
  clock.advance(2 * 3600);
  assert.deepEqual(totals(board), {});
  d.pieceEnded(begin(), { scores: [row('ada1', 9)] });
  run(4);
  sent.length = 0;
  d.admin('resetPoints');
  assert.deepEqual(totals(board), {});
  assert.equal(sent.find(m => m.phoneId === 'ada1').msg.points, 0, 'phones drop their old score');
});

// ---- highlights --------------------------------------------------------------------
test('cleanHighlight keeps only what is safe to show', () => {
  const known = new Map([['ada1', 'ada']]);
  assert.equal(cleanHighlight({ text: '   ' }, known), null);
  assert.equal(cleanHighlight('hi', known), null);
  const h = cleanHighlight({ text: `  ada\n wins ${'x'.repeat(300)}`, emoji: '💥', big: 'yes', players: ['ada1', 'ada1', 'zed', 7], image: JPEG }, known);
  assert.equal(h.text.length, 140);
  assert.ok(h.text.startsWith('ada wins'));
  assert.equal(h.big, false);
  assert.deepEqual(h.players, [{ id: 'ada1', name: 'ada' }]);
  assert.equal(h.image.type, 'jpg');
  const img = s => cleanHighlight({ text: 'x', image: s }, known).image;
  assert.equal(img('https://example.com/x.jpg'), null);
  assert.equal(img('data:image/svg+xml;base64,PHN2Zz4='), null);
  assert.equal(img('data:image/jpeg;base64,' + Buffer.from('<script>').toString('base64')), null, 'not really a jpeg');
  assert.equal(img('data:image/jpeg;base64,' + Buffer.concat([Buffer.from([0xff, 0xd8]), Buffer.alloc(500_000)]).toString('base64')), null, 'too big');
});

test('a play registers a few highlights; a later show calls back to one, never to the game just played', () => {
  const { d, board, run, begin } = setup();
  const first = begin();
  for (let i = 0; i < 9; i++) d.pieceHighlight(first, { text: `moment ${i}`, players: ['bo22'] });
  assert.equal(board.highlights.length, 6, 'at most six per play');
  const title = d.play.manifest.title;
  d.pieceEnded(first, { scores: [row('ada1', 9), row('bo22', 5)] });
  run(4);
  assert.equal(d.phase, 'show');
  assert.deepEqual(d.publicState().show.beats.map(b => b.type), ['podium'], 'its own moments are too fresh to call back to');
  d.pieceEnded(begin(), { scores: [row('ada1', 9), row('bo22', 5)] });
  run(4);
  const [memory, podium] = d.publicState().show.beats;
  assert.equal(memory.type, 'memory');
  assert.equal(memory.title, title);
  assert.equal(memory.tonight, true);
  assert.deepEqual(memory.players, [{ name: 'bo', look: 1 }]);
  assert.equal(podium.type, 'podium');
});

test('the same moment is not called back twice in a night, but can return another night', () => {
  let t = 1_800_000_000_000;
  const b = new Scoreboard(null, { now: () => t, rng: () => 0 });
  b.addHighlight({ text: 'one', emoji: '', big: false, players: [], slug: 'a', title: 'A', image: null });
  assert.equal(b.planShow()[0].text, 'one');
  assert.equal(b.planShow(), null);
  t += 30 * HOUR;
  const [again] = b.planShow();
  assert.equal(again.text, 'one');
  assert.equal(again.tonight, false);
});

test('points, highlights and their pictures survive a restart', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'vn-board-'));
  const { d, board, run, begin } = setup({ dir });
  const id = begin();
  d.pieceHighlight(id, { text: 'look at this', image: JPEG });
  d.pieceEnded(id, { scores: [row('ada1', 9)] });
  run(4);
  board.flush();
  const again = new Scoreboard(dir, { now: board.now });
  assert.deepEqual(again.standings(), board.standings());
  assert.equal(again.highlights[0].text, 'look at this');
  assert.equal(fs.existsSync(path.join(dir, 'highlights', again.highlights[0].image)), true);
  fs.rmSync(dir, { recursive: true, force: true });
});

// ---- the show ------------------------------------------------------------------------
test('the show runs between games, then the next piece starts', () => {
  const { d, run, begin } = setup();
  d.pieceEnded(begin(), { scores: [row('ada1', 9), row('bo22', 5)] });
  run(4);
  const s = d.publicState();
  assert.equal(s.phase, 'show');
  assert.equal(s.play, null);
  assert.deepEqual(s.show.beats[0].rows.map(r => [r.name, r.points, r.rank, r.gained]), [['ada', 100, 1, 100], ['bo', 80, 2, 80]]);
  assert.equal(JSON.stringify(s.show).includes('ada1'), false, 'no phone ids on the screen');
  assert.ok(s.show.endsAt > s.serverNow);
  run((s.show.endsAt - s.serverNow) / 1000 - 0.1);
  assert.equal(d.phase, 'show');
  run(0.2);
  assert.equal(d.phase, 'intro');
  assert.equal(d.publicState().show, null);
});

test('it waits for showEvery games that gave points, and 0 turns it off', () => {
  const play = (s, end) => { s.d.pieceEnded(s.begin(), end); s.run(4); return s.d.phase; };
  const pts = { scores: [row('ada1', 9), row('bo22', 5)] };
  const two = setup({ config: { showEvery: 2 } });
  assert.deepEqual([play(two, pts), play(two, { winner: 'x' }), play(two, pts), play(two, pts), play(two, pts)], ['intro', 'intro', 'show', 'intro', 'show']);
  const off = setup({ config: { showEvery: 0 } });
  assert.deepEqual([play(off, pts), play(off, pts), play(off, pts)], ['intro', 'intro', 'intro']);
});

test('no show for one player alone, with no screen, while pinned, or while looping one piece', () => {
  const pts = { scores: [row('ada1', 9), row('bo22', 5)] };
  const solo = setup();
  solo.d.pieceEnded(solo.begin(), { scores: [row('ada1', 9)] });
  solo.run(4);
  assert.equal(solo.d.phase, 'intro');
  const pinned = setup();
  pinned.begin();
  pinned.d.admin('pin', pinned.d.play.slug);
  pinned.d.pieceEnded(pinned.d.play.playId, pts);
  pinned.run(4);
  assert.equal(pinned.d.phase, 'intro');
  const dark = setup();
  dark.d.pieceEnded(dark.begin(), pts);
  dark.d.setHostsReady(0);
  dark.run(4);
  assert.equal(dark.d.phase, 'intro');
  const only = setup({ config: { only: 'a' } });
  only.d.pieceEnded(only.begin(), pts);
  only.run(4);
  assert.equal(only.d.phase, 'intro');
  const dev = setup({ config: { only: 'a', showWhileLooping: true } });
  dev.d.pieceEnded(dev.begin(), pts);
  dev.run(4);
  assert.equal(dev.d.phase, 'show', 'npm run dev --show');
});

test("the host's Next, Play and Pin cut the show short; pausing holds it", () => {
  const pts = { scores: [row('ada1', 9), row('bo22', 5)] };
  const show = () => { const s = setup(); s.d.pieceEnded(s.begin(), pts); s.run(4); assert.equal(s.d.phase, 'show'); return s; };
  const a = show(); a.d.admin('next'); assert.equal(a.d.phase, 'intro');
  const b = show(); b.d.admin('play', 'c'); assert.equal(b.d.play.slug, 'c');
  const c = show(); c.d.admin('pin', 'c'); assert.equal(c.d.play.slug, 'c');
  const p = show();
  const left = p.d.show.endsAt - p.clock.now();
  p.d.setPaused(true); p.run(100); assert.equal(p.d.phase, 'show');
  p.d.setPaused(false); assert.equal(p.d.show.endsAt - p.clock.now(), left);
});

test('phones can do nothing harmful while the show is on', () => {
  const s = setup();
  s.d.pieceEnded(s.begin(), { scores: [row('ada1', 9), row('bo22', 5)] });
  s.run(4);
  for (const f of [() => s.d.vote('ada1', 'skip'), () => s.d.vote('ada1', 'linger'), () => s.d.unvote('ada1', 'skip'), () => s.d.join('ada1'), () => s.d.leave('ada1'),
    () => s.d.startNow('ada1'), () => s.d.react('ada1', '🔥'), () => s.d.roster(), () => s.d.admin('hide', 'zzz'), () => s.d.boot('ada1'), () => s.d.rejoin('ada1')]) f();
  assert.equal(s.d.phase, 'show');
});

test('the host asks for the standings: after this piece, whatever showEvery says; again takes it back', () => {
  const { d, run, begin, toasts } = setup({ config: { showEvery: 0 } });
  const id = begin();
  d.admin('standings');
  assert.equal(d.publicState().showNext, false, 'nothing to show yet');
  assert.match(toasts.at(-1), /points/);
  d.piecePoints(id, 'ada1', 30);
  d.admin('standings');
  assert.equal(d.publicState().showNext, true, 'this game has given some');
  d.admin('standings');
  assert.equal(d.publicState().showNext, false);
  d.admin('standings');
  d.admin('next');
  run(1);
  assert.equal(d.phase, 'show', 'even for one player');
  assert.equal(d.publicState().showNext, false);
});

test('emcee says something true', () => {
  const r = (name, points, rank, moved = 0, gained = 0) => ({ name, points, rank, moved, gained });
  const say = (rows, o = {}) => emcee(rows, { rng: () => 0, games: 4, ...o });
  assert.match(say([r('Ada', 50, 1)]), /Ada/);
  assert.equal(say([r('Ada', 90, 1, null), r('Bo', 50, 2, null)], { first: true }), 'Ada leads after 4 games');
  assert.equal(say([r('Ada', 90, 1), r('Bo', 90, 1)]), 'Ada and Bo are tied at the top');
  assert.equal(say([r('Ada', 90, 1, 1), r('Bo', 50, 2, -1)]), 'Ada takes the lead!');
  assert.equal(say([r('Ada', 300, 1), r('Bo', 299, 2)]), 'Only 1 point between Ada and Bo');
  assert.equal(say([r('Ada', 300, 1), r('Bo', 250, 2), r('Cy', 240, 3, 3)]), 'Cy climbs 3 places');
});
