import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Director } from '../server/director.js';
import { validateManifest } from '../server/manifest.js';
import { cleanSource, withSource, MAX_SOURCES } from '../server/sources.js';
import { siteOf, namedLinks } from '../sdk/source-link.js';

const EMU = 'https://en.wikipedia.org/wiki/Emu_War';

test('a site goes by its name', () => {
  assert.equal(siteOf(EMU), 'Wikipedia');
  assert.equal(siteOf('https://www.npr.org/2026/01/25/x'), 'npr.org');
  assert.equal(siteOf('https://notwikipedia.org/'), 'notwikipedia.org');
  assert.deepEqual(namedLinks([EMU, 'https://en.wikipedia.org/wiki/Emu']).map(l => l.site), ['Wikipedia', 'Wikipedia (2)']);
});

test('only a fact with a web page gets through', () => {
  assert.deepEqual(cleanSource({ text: ' The  Emu War. ', urls: [EMU] }), { text: 'The Emu War.', links: [{ url: EMU, site: 'Wikipedia' }] });
  for (const bad of [null, {}, { text: 'x' }, { text: '', urls: [EMU] }, { text: 'x', urls: [] }, { text: 'x', urls: ['javascript:alert(1)', 'http://a.b/', 'nope', 7] }]) assert.equal(cleanSource(bad), null);
  assert.equal(cleanSource({ text: 'x', urls: Array(9).fill(EMU) }).links.length, 3);
});

test('a fact given again moves up the list, which stays short', () => {
  let list = [];
  for (let i = 0; i < MAX_SOURCES + 20; i++) list = withSource(list, { text: `fact ${i}` });
  assert.equal(list.length, MAX_SOURCES);
  list = withSource(list, { text: 'fact 50' });
  assert.equal(list.length, MAX_SOURCES);
  assert.equal(list[0].text, 'fact 50');
  assert.equal(list.filter(s => s.text === 'fact 50').length, 1);
});

test('the piece on screen gives a fact, and an old play can’t', () => {
  const { manifest } = validateManifest({ title: 'Quiz', author: 'octocat', description: 'd' });
  const d = new Director({ now: () => 1e6 });
  const heard = [];
  d.on(ev => { if (ev.type === 'source') heard.push(ev.source); });
  d.setPieces([{ slug: 'quiz', manifest, version: 'v', errors: [] }], { initial: true });
  d.setHostsReady(1);
  d.tick();
  const { playId } = d.play;
  d.pieceSource(playId, { text: 'The Emu War.', urls: [EMU] });
  d.pieceSource(playId + 1, { text: 'Too late.', urls: [EMU] });
  d.pieceSource(playId, { text: 'No link.', urls: [] });
  assert.deepEqual(heard, [{ text: 'The Emu War.', links: [{ url: EMU, site: 'Wikipedia' }], playId, title: 'Quiz' }]);
  assert.deepEqual(d.sources, heard);
});
