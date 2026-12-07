import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parseManifest, canEdit } from '../server/manifest.js';

const base = 'title: Ants\nauthor: octocat\ndescription: Ants walk around.\n';

test('minimal manifest gets timer defaults and no players', () => {
  const { manifest, errors } = parseManifest(base);
  assert.deepEqual(errors, []);
  assert.equal(manifest.ends, 'timer');
  assert.equal(manifest.seconds, 30);
  assert.equal(manifest.controller, 'none');
  assert.equal(manifest.players, null);
  assert.equal(manifest.entry, 'index.html');
});

test('required fields are reported', () => {
  const { manifest, errors } = parseManifest('title: x\n');
  assert.equal(manifest, null);
  assert.ok(errors.some(e => e.startsWith('description is required')));
  assert.ok(errors.some(e => e.startsWith('author is required')));
});

test('unknown keys are rejected so typos surface', () => {
  const { errors } = parseManifest(base + 'duration: 40\n');
  assert.ok(errors.some(e => e.includes('unknown key "duration"')));
});

test('self-ending game with lobby', () => {
  const { manifest, errors } = parseManifest(base + 'ends: self\nseconds: 240\ncontroller: joystick\nbuttons: [Gas, Brake]\nplayers:\n  min: 1\n  max: 6\n');
  assert.deepEqual(errors, []);
  assert.equal(manifest.ends, 'self');
  assert.deepEqual(manifest.players, { min: 1, max: 6, join: 'lobby', lobby_seconds: 20 });
  assert.deepEqual(manifest.buttons, ['Gas', 'Brake']);
});

test('seconds limits depend on ends', () => {
  assert.ok(parseManifest(base + 'seconds: 400\n').errors.length);
  assert.deepEqual(parseManifest(base + 'ends: self\nseconds: 400\n').errors, []);
  assert.ok(parseManifest(base + 'seconds: 5\n').errors.length);
});

test('controller without players block means drop-in for everyone', () => {
  const { manifest } = parseManifest(base + 'controller: touchpad\n');
  assert.equal(manifest.players.join, 'anytime');
  assert.equal(manifest.players.min, 0);
});

test('buttons controller needs labels', () => {
  assert.ok(parseManifest(base + 'controller: buttons\n').errors.some(e => e.includes('buttons')));
});

test('entry must stay inside the folder', () => {
  assert.ok(parseManifest(base + 'entry: ../x.html\n').errors.length);
  assert.ok(parseManifest(base + 'entry: /x.html\n').errors.length);
  assert.deepEqual(parseManifest(base + 'entry: src/main.html\n').errors, []);
});

test('bad YAML is a clear error', () => {
  const { errors } = parseManifest('title: [unclosed\n');
  assert.match(errors[0], /not valid YAML/);
});

test('YAML slips a first-timer makes say how to fix them', () => {
  // `author: @me` isn't YAML at all (@ can't start a plain value)
  const at = parseManifest('title: T\nauthor: @octocat\ndescription: D\n').errors[0];
  assert.match(at, /not valid YAML/);
  assert.match(at, /`author: @octocat`/);
  assert.match(at, /without the @/);
  // a quoted "@me" parses, but isn't a login
  assert.match(parseManifest('title: T\nauthor: "@octocat"\ndescription: D\n').errors[0], /without the @; got "@octocat"/);
  // a second ": " in a value needs quotes
  const colon = parseManifest('title: T\nauthor: octocat\ndescription: Snakes: they eat light\n').errors[0];
  assert.match(colon, /`description: Snakes: they eat light`/);
  assert.match(colon, /needs quotes/);
  // a display name instead of a login
  assert.match(parseManifest('title: T\nauthor: Octo Cat\ndescription: D\n').errors[0], /github\.com\/<login>/);
});

test('canEdit: author, editors, wildcard', () => {
  const m = parseManifest(base + 'editors: [friend]\n').manifest;
  assert.ok(canEdit(m, 'octocat'));
  assert.ok(canEdit(m, 'OctoCat'));
  assert.ok(canEdit(m, 'friend'));
  assert.ok(!canEdit(m, 'stranger'));
  const open = parseManifest(base + 'editors: ["*"]\n').manifest;
  assert.ok(canEdit(open, 'stranger'));
});

test('intro defaults to a 15 s overlay; card and none are options', () => {
  assert.deepEqual(parseManifest(base).manifest.intro, { style: 'overlay', seconds: 15, hint: '' });
  assert.deepEqual(parseManifest(base + 'intro:\n  style: card\n').manifest.intro, { style: 'card', seconds: 5, hint: '' });
  assert.deepEqual(parseManifest(base + 'intro: none\n').manifest.intro.style, 'none');
  assert.equal(parseManifest(base + 'intro:\n  hint: Draw on your phone\n  seconds: 25\n').manifest.intro.hint, 'Draw on your phone');
  assert.ok(parseManifest(base + 'intro:\n  style: card\n  seconds: 20\n').errors.length);
  assert.ok(parseManifest(base + 'intro:\n  style: popup\n').errors.length);
});

test('controller can be a built-in or the piece\'s own page', () => {
  assert.equal(parseManifest(base + 'controller: controller.html\n').manifest.controller, 'controller.html');
  assert.ok(parseManifest(base + 'controller: ../evil.html\n').errors.length);
  assert.ok(parseManifest(base + 'controller: custom\n').errors.length);
});

test('reactions block: hint and floats', () => {
  const m = parseManifest(base + 'reactions:\n  hint: Each emoji launches a firework\n  floats: false\n').manifest;
  assert.deepEqual(m.reactions, { hint: 'Each emoji launches a firework', floats: false });
  assert.deepEqual(parseManifest(base).manifest.reactions, { hint: '', floats: true });
  assert.ok(parseManifest(base + 'reactions: yes\n').errors.length);
});

test('kind: declared or inferred, and the convention is enforced', () => {
  assert.equal(parseManifest(base).manifest.kind, 'vibe');
  assert.equal(parseManifest(base + 'controller: touchpad\n').manifest.kind, 'toy');
  assert.equal(parseManifest(base + 'ends: self\ncontroller: joystick\nplayers:\n  min: 1\n').manifest.kind, 'game');
  assert.equal(parseManifest(base + 'kind: toy\n').manifest.kind, 'toy', 'a watch-only toy is allowed (e.g. reaction-driven)');
  assert.ok(parseManifest(base + 'kind: vibe\ncontroller: dpad\n').errors.some(e => e.includes('no phone controls')));
  assert.ok(parseManifest(base + 'kind: game\n').errors.some(e => e.includes('needs players')));
  assert.ok(parseManifest(base + 'kind: party\n').errors.length);
});

test('editors: anyone opens a piece to everyone', () => {
  const m = parseManifest(base + 'editors: anyone\n').manifest;
  assert.deepEqual(m.editors, ['*']);
  assert.ok(canEdit(m, 'whoever'));
});

test('enabled defaults to true and must be a boolean', () => {
  assert.equal(parseManifest(base).manifest.enabled, true);
  assert.equal(parseManifest(base + 'enabled: false\n').manifest.enabled, false);
  assert.ok(parseManifest(base + 'enabled: maybe\n').errors.length);
});
