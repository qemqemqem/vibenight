import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { Director } from '../server/director.js';
import { validateManifest } from '../server/manifest.js';
import { parseParty, scanParties } from '../server/parties.js';
import { validateSettings } from '../server/settings.js';
import { settingsFormHtml } from '../web/settings-ui.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const NYE = { slug: 'nye', title: 'NYE', emoji: '🎆', pieces: ['extra'], errors: [] };

function piece(slug, extra = {}) {
  const { manifest, errors } = validateManifest({ title: slug, author: 'octocat', description: 'd', ...extra });
  assert.deepEqual(errors, []);
  return { slug, manifest, version: 'v1', errors: [] };
}

function setup(pieces, config = {}, parties = [NYE]) {
  let t = 1_000_000;
  const told = [];
  const d = new Director({ now: () => t, rng: () => 0, config: { transitionSeconds: 1, idleRate: 1, busyRate: 1, newcomerSeconds: 0, minSeconds: 1, party: 'nye', ...config } });
  d.on(ev => { if (ev.type === 'toast') told.push(ev.text); if (ev.type === 'toPhone') told.push(`${ev.phoneId}: ${ev.msg.text}`); });
  d.setParties(parties);
  d.setPieces(pieces, { initial: true });
  d.setHostsReady(1);
  // play the current piece out and return the slug that comes next
  const next = () => {
    d.admin('next');
    t += 1500;
    d.tick();
    return d.play?.slug ?? null;
  };
  return { d, told, next };
}
const tagged = (slug, extra) => piece(slug, { tags: ['nye'], ...extra });

test('a party is its tagged pieces plus the ones its file lists', () => {
  const { d } = setup([tagged('one'), piece('two', { tags: ['NYE', 'game'] }), piece('extra'), piece('other', { tags: ['nyet'] })]);
  assert.deepEqual(d.eligible().map(p => p.slug).sort(), ['extra', 'one', 'two']);
  assert.deepEqual(d.publicState().party, { slug: 'nye', title: 'NYE', emoji: '🎆' });
  const lib = Object.fromEntries(d.librarySummary().map(p => [p.slug, p.parties]));
  assert.deepEqual(lib, { one: ['nye'], two: ['nye'], extra: ['nye'], other: [] });
});

test('no party on: everything plays, and nothing is labelled', () => {
  const { d } = setup([tagged('one'), piece('other')], { party: '' });
  assert.equal(d.eligible().length, 2);
  assert.equal(d.publicState().party, null);
});

test('the shuffle stays in the party, and up next agrees', () => {
  const { d, next } = setup([tagged('a'), tagged('b'), tagged('c'), piece('x'), piece('y')]);
  d.tick();
  for (let i = 0; i < 20; i++) {
    assert.ok(d.upcoming().every(u => ['a', 'b', 'c'].includes(u.slug)));
    assert.ok(['a', 'b', 'c'].includes(next()));
  }
});

test('turning a party on lets the current piece finish, then stays in the party', () => {
  const { d, next } = setup([piece('x'), piece('y'), tagged('a')], { party: '' });
  d.admin('play', 'x');
  d.tick();
  assert.equal(d.play.slug, 'x');
  assert.deepEqual(d.updateSettings({ party: 'nye' }), []);
  assert.equal(d.play.slug, 'x', 'what is on keeps playing');
  assert.notEqual(d.phase, 'outro');
  assert.equal(next(), 'a');
  d.updateSettings({ party: '' });
  assert.equal(d.eligible().length, 3);
});

test('guests are locked in: a request from outside the party is refused, and says so', () => {
  const { d, told } = setup([tagged('a'), piece('x')]);
  d.phoneConnected('p1', { name: 'Ada' });
  assert.equal(d.enqueue('p1', 'x'), false);
  assert.equal(d.queue.length, 0);
  assert.match(told.at(-1), /^p1: .*NYE/);
  assert.equal(d.enqueue('p1', 'a'), true);
});

test('guest requests from before the party are dropped, and their phones told', () => {
  const { d, told } = setup([tagged('a'), piece('x')], { party: '' });
  d.phoneConnected('p1', { name: 'Ada' });
  d.phoneConnected('p2', { name: 'Bo' });
  d.enqueue('p1', 'x');
  d.enqueue('p2', 'a');
  d.updateSettings({ party: 'nye' });
  assert.deepEqual(d.queue.map(q => q.slug), ['a']);
  assert.equal(told.filter(t => t.startsWith('p1:')).length, 1);
  assert.equal(told.filter(t => t.startsWith('p2:')).length, 0);
});

test('"again" on a piece from outside the party does not hold the party off', () => {
  const { d } = setup([tagged('a'), piece('x')]);
  d.queue.unshift({ slug: 'x', by: 'again', byName: null });
  assert.equal(d.chooseNext().slug, 'a');
});

test('the host can still play, queue and pin anything', () => {
  const { d, next } = setup([tagged('a'), tagged('b'), piece('x'), piece('y'), piece('z')]);
  d.phoneConnected('host', { name: 'Host' });
  d.tick();
  assert.equal(d.enqueue('host', 'x', { host: true }), true);
  assert.equal(d.upcoming()[0].slug, 'x');
  assert.equal(next(), 'x');
  d.admin('play', 'y');
  assert.equal(d.upcoming()[0].slug, 'y');
  assert.equal(next(), 'y');
  d.admin('pin', 'z');
  assert.equal(next(), 'z');
  d.admin('unpin');
  assert.ok(['a', 'b'].includes(next()), 'and then the party goes on');
});

test('about two thirds of the party plays before anything repeats', () => {
  const nine = 'abcdefghi'.split('').map(s => tagged(`p${s}`));
  const { d, next } = setup([...nine, piece('x')]);
  d.tick();
  const plays = [d.play.slug];
  for (let i = 0; i < 40; i++) plays.push(next());
  for (let i = 6; i < plays.length; i++) assert.ok(!plays.slice(i - 6, i).includes(plays[i]), `${plays[i]} came back within 6 plays`);
});

test("host picks from outside the party don't use up its no-repeat window", () => {
  const { d, next } = setup([...'abcdef'.split('').map(s => tagged(`p${s}`)), piece('x')]);
  d.tick();
  const first = d.play.slug;
  for (let i = 0; i < 4; i++) { d.admin('pin', 'x'); next(); }
  d.admin('unpin');
  assert.notEqual(next(), first);
});

test('a party of one just loops', () => {
  const { d, next } = setup([tagged('solo'), piece('x')]);
  d.tick();
  assert.equal(d.play.slug, 'solo');
  assert.equal(next(), 'solo');
});

test('a new piece jumps in only if it is in the party; if not, the toast says how to join', () => {
  const { d, told } = setup([tagged('a'), tagged('b')]);
  d.tick();
  d.setPieces([tagged('a'), tagged('b'), piece('stray')]);
  assert.match(told.at(-1), /New: stray.*nye/);
  assert.notEqual(d.chooseNext().slug, 'stray');
  d.setPieces([tagged('a'), tagged('b'), piece('stray'), tagged('fresh-one')]);
  assert.doesNotMatch(told.at(-1), /tag/);
  assert.deepEqual(d.chooseNext(), { slug: 'fresh-one', why: 'fresh' });
  d.updateSettings({ party: '' });
  assert.equal(d.chooseNext().slug, 'stray', 'it was only waiting');
});

test('nothing in the party can play: the screen says so, it does not play something else', () => {
  const { d } = setup([piece('x'), tagged('wip', { enabled: false })]);
  d.tick();
  assert.equal(d.phase, 'idle');
  assert.equal(d.publicState().idleReason, 'party');
  d.setPieces([piece('x'), tagged('duel', { ends: 'self', controller: 'joystick', players: { min: 2, max: 4 } })]);
  d.tick();
  assert.equal(d.publicState().idleReason, 'players', 'its games are waiting for phones');
});

test('dev mode (one piece) ignores a saved party', () => {
  const { d } = setup([piece('x'), tagged('a')], { only: 'x' });
  d.tick();
  assert.equal(d.play.slug, 'x');
  assert.equal(d.publicState().party, null);
});

test("a party whose file is missing or broken keeps guests in its tagged pieces, and Settings says what's wrong", () => {
  const { d } = setup([tagged('a'), piece('x')], {}, []);
  assert.deepEqual(d.eligible().map(p => p.slug), ['a']);
  assert.deepEqual(d.partyList().map(p => p.slug), ['nye']);
  assert.match(d.partyList()[0].errors[0], /missing/);
  d.setParties([NYE]);
  assert.deepEqual(d.partyList()[0].errors, ['no piece called "extra"']);
});

test('the party setting: a known party or empty', () => {
  assert.deepEqual(validateSettings({ party: 'nye-2027' }).clean, { party: 'nye-2027' });
  assert.deepEqual(validateSettings({ party: '' }).clean, { party: '' });
  for (const bad of [3, null, '../x', 'Has Space']) assert.equal(validateSettings({ party: bad }).errors.length, 1);
  const { d } = setup([tagged('a')]);
  assert.match(d.updateSettings({ party: 'nope' })[0], /no party/);
  assert.equal(d.settings().party, 'nye');
});

test('party files: title, emoji and pieces, with plain errors', () => {
  assert.deepEqual(parseParty('nye', 'title: NYE\nemoji: 🎆\npieces: [a-b, c2]'), { slug: 'nye', title: 'NYE', emoji: '🎆', pieces: ['a-b', 'c2'], errors: [] });
  assert.deepEqual(parseParty('nye', 'title: NYE'), { slug: 'nye', title: 'NYE', emoji: '🎉', pieces: [], errors: [] });
  assert.match(parseParty('nye', 'emoji: 🎆').errors[0], /title/);
  assert.match(parseParty('nye', 'title: NYE\ngames: [a]').errors[0], /unknown key "games"/);
  assert.match(parseParty('nye', 'title: NYE\npieces: a').errors[0], /list/);
  const broken = parseParty('nye', 'title: [');
  assert.equal(broken.title, 'nye');
  assert.equal(broken.errors.length, 1);
  assert.match(parseParty('x'.repeat(35), 'title: X').errors[0], /30/);
});

test('scanning: every .yaml in parties/, and none is fine', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'vn-parties-'));
  assert.deepEqual(scanParties(path.join(dir, 'nope')), []);
  fs.writeFileSync(path.join(dir, 'b.yaml'), 'title: B');
  fs.writeFileSync(path.join(dir, 'nye.yaml'), 'title: NYE');
  fs.writeFileSync(path.join(dir, 'README.md'), 'hi');
  assert.deepEqual(scanParties(dir).map(p => p.slug), ['nye']);   // a slug is at least two characters
});

test("the repo's own parties are valid, and every piece they list exists", () => {
  const parties = scanParties(path.join(ROOT, 'parties'));
  assert.ok(parties.some(p => p.slug === 'nye-2027'));
  for (const p of parties) {
    assert.deepEqual(p.errors, [], p.slug);
    for (const s of p.pieces) assert.ok(fs.existsSync(path.join(ROOT, 'library', s, 'vibe.yaml')), `${p.slug}: ${s}`);
  }
});

test('the settings form offers Everything and each party, with counts and problems', () => {
  const schema = { party: { type: 'party', default: '', group: 'What plays', label: 'Party', help: 'h' } };
  const pieces = [{ valid: true, parties: ['nye'] }, { valid: true, parties: [] }, { valid: true, hidden: true, parties: ['nye'] }, { valid: true, enabled: false, parties: ['nye'] }];
  const html = settingsFormHtml(schema, { party: 'nye' }, { parties: [{ slug: 'nye', title: '<NYE>', emoji: '🎆', errors: ['no piece called "zz"'] }], pieces });
  assert.match(html, /value=""[^>]*>[\s\S]*Everything[\s\S]*2 pieces/);
  assert.match(html, /value="nye" checked>[\s\S]*🎆 &lt;NYE&gt;[\s\S]*1 piece\b/);
  assert.match(html, /no piece called/);
  assert.doesNotMatch(settingsFormHtml(schema, { party: '' }, { parties: [], pieces }), /radio/, 'no parties, no switch');
});
