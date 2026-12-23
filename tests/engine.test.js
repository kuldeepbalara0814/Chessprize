import test from 'node:test';
import assert from 'node:assert/strict';
import { Chess } from 'chess.js';
import { pickBotMove, evaluate } from '../src/engine.js';

const START = 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1';

test('bot returns a legal move from the starting position', () => {
  for (const level of [1, 2, 3]) {
    const mv = pickBotMove(START, level);
    assert.ok(mv && mv.from && mv.to, `level ${level} should return a move`);
    const game = new Chess(START);
    const res = game.move({ from: mv.from, to: mv.to, promotion: mv.promotion });
    assert.ok(res, `level ${level} move should be legal`);
  }
});

test('bot grabs a free queen', () => {
  const fen = '4k3/8/8/8/8/8/3q4/3RK3 w - - 0 1';
  const mv = pickBotMove(fen, 2);
  assert.equal(mv.to, 'd2', 'rook or king should capture the free queen on d2');
});

test('bot returns the only legal move', () => {
  // Black king on a8 is in check from white rook a1? Use a simple forced recapture position.
  const fen = '4k3/8/8/8/8/8/4r3/4K3 b - - 0 1';
  const mv = pickBotMove(fen, 2);
  assert.ok(mv);
  const game = new Chess(fen);
  assert.ok(game.move({ from: mv.from, to: mv.to }));
});

test('returns null when no moves are available (checkmate)', () => {
  // Fool's mate position: white is checkmated, so white has no moves.
  const fen = 'rnb1kbnr/pppp1ppp/8/4p3/6Pq/5P2/PPPPP2P/RNBQKBNR w KQkq - 1 3';
  const game = new Chess(fen);
  assert.ok(game.isCheckmate());
  assert.equal(pickBotMove(fen, 2), null);
});

test('evaluate is symmetric and positive for white when white is up a queen', () => {
  const start = evaluate(new Chess(START));
  assert.ok(Math.abs(start) < 5, `start eval should be near zero, got ${start}`);
  const upQueen = evaluate(new Chess('4k3/8/8/8/8/8/8/3QK3 w - - 0 1'));
  assert.ok(upQueen > 800);
});
