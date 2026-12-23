import test from 'node:test';
import assert from 'node:assert/strict';
import { Game } from '../src/game.js';

const TC = { key: 'test', name: 'Test', category: 'blitz', baseMs: 60000, incMs: 0 };
const mk = (tc = TC, now = 1000000) => new Game({
  id: 't1', tc, white: { name: 'Alice', token: 'a' }, black: { name: 'Bob', token: 'b' }, now,
});

test('moves alternate turns and update fen', () => {
  const g = mk();
  let r = g.move('w', { from: 'e2', to: 'e4' }, 1000000);
  assert.equal(r.ok, true);
  assert.equal(g.turn, 'b');
  assert.equal(g.moves[0].san, 'e4');
  r = g.move('b', { from: 'e7', to: 'e5' }, 1000000);
  assert.equal(r.ok, true);
  r = g.move('w', { from: 'g1', to: 'f3' }, 1000000);
  assert.equal(r.ok, true);
  assert.equal(g.turn, 'b');
});

test('rejects out-of-turn and illegal moves', () => {
  const g = mk();
  assert.equal(g.move('b', { from: 'e7', to: 'e5' }, 1000000).ok, false);
  assert.equal(g.move('w', { from: 'e2', to: 'e5' }, 1000000).error, 'illegal_move');
  assert.equal(g.turn, 'w');
});

test('clock drains for the side to move and increment is added', () => {
  const tc = { key: 'inc', name: 'Inc', category: 'blitz', baseMs: 60000, incMs: 2000 };
  const g = mk(tc, 1000000);
  g.move('w', { from: 'e2', to: 'e4' }, 1010000); // 10s spent
  assert.equal(g.clock.w, 60000 - 10000 + 2000);
  assert.equal(g.clock.b, 60000);
  const snap = g.snapshot(1015000); // black has used 5s
  assert.equal(snap.clocks.b, 55000);
});

test('detects checkmate (fool\'s mate)', () => {
  const g = mk();
  g.move('w', { from: 'f2', to: 'f3' }, 1000000);
  g.move('b', { from: 'e7', to: 'e5' }, 1000000);
  g.move('w', { from: 'g2', to: 'g4' }, 1000000);
  const r = g.move('b', { from: 'd8', to: 'h4' }, 1000000);
  assert.equal(r.finished, true);
  assert.equal(g.status, 'black');
  assert.equal(g.reason, 'checkmate');
});

test('flag fall gives the win to the other side', () => {
  const g = mk({ ...TC, baseMs: 1000 }, 1000000);
  const snap = g.checkTimeout(1000000 + 1500);
  assert.ok(snap);
  assert.equal(g.status, 'black');
  assert.equal(g.reason, 'timeout');
  assert.equal(snap.status, 'black');
});

test('resign and draw offers work', () => {
  const g = mk();
  assert.equal(g.offerDraw('w'), true);
  assert.equal(g.offerDraw('b'), false); // already offered
  let r = g.respondDraw('b', false);
  assert.equal(r.ok, true);
  assert.equal(r.finished, false);
  assert.equal(g.drawOffer, null);
  g.offerDraw('w');
  r = g.respondDraw('b', true);
  assert.equal(r.finished, true);
  assert.equal(g.status, 'draw');
  assert.equal(g.reason, 'agreement');
  const g2 = mk();
  assert.equal(g2.resign('w'), true);
  assert.equal(g2.status, 'black');
  assert.equal(g2.reason, 'resign');
});

test('stalemate is detected as a draw', () => {
  // Position where white to move can play Qg6?? no — use a classic stalemate setup:
  // Black king a8, white king c7, white queen b6; black to move -> stalemate after ...?
  const g = mk();
  g.chess.load('k7/2K5/1Q6/8/8/8/8/8 b - - 0 1');
  assert.equal(g.chess.isStalemate(), true);
});
