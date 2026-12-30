import { test } from 'node:test';
import assert from 'node:assert/strict';
import { padMove } from '../web/pad-state.js';

const game = { playId: 7, phase: 'playing', controller: 'controller.html' };
const open = { open: true, padFor: 7 }, shut = { open: false, padFor: 0 };

test('a tap on Join keeps the controller open until the server answers, whoever else joins meanwhile', () => {
  assert.equal(padMove({ ...game, ...open, joined: false, joining: 7 }), 'stay');
  assert.equal(padMove({ ...game, ...open, joined: true, joining: 0 }), 'stay');
});

test('it closes when the join is refused, the player is taken out, or the play changes', () => {
  assert.equal(padMove({ ...game, ...open, joined: false, joining: 0 }), 'close');
  assert.equal(padMove({ ...game, ...open, playId: 8, joined: true, joining: 0 }), 'close');
  assert.equal(padMove({ ...game, ...open, playId: 8, joined: false, joining: 7 }), 'close');
  assert.equal(padMove({ ...open, playId: 0, joined: false, joining: 0 }), 'close');
});

test('it opens by itself for a player who is in, once per play', () => {
  assert.equal(padMove({ ...game, ...shut, joined: true, joining: 0 }), 'open');
  assert.equal(padMove({ ...game, open: false, padFor: 7, joined: true, joining: 0 }), 'stay', 'they went back to the remote');
  assert.equal(padMove({ ...game, ...shut, joined: false, joining: 0 }), 'stay');
  assert.equal(padMove({ ...game, ...shut, phase: 'outro', joined: true, joining: 0 }), 'stay');
  assert.equal(padMove({ ...game, ...shut, controller: 'none', joined: true, joining: 0 }), 'stay');
});
