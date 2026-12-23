// Lightweight chess bot engine (material + simple center bonus, alpha-beta).
// Works in Node and in the browser bundle via esbuild.
import { Chess } from 'chess.js';

const VALUES = { p: 100, n: 320, b: 330, r: 500, q: 900, k: 20000 };
const MATE = 99999;

function centerBonus(type, square) {
  const file = square.charCodeAt(0) - 97;
  const rank = Number(square[1]) - 1;
  const dist = Math.abs(3.5 - file) + Math.abs(3.5 - rank);
  const near = Math.max(0, 6 - dist);
  if (type === 'n' || type === 'b') return near * 5;
  if (type === 'p') return near * 4;
  return 0;
}

export function evaluate(game) {
  let score = 0;
  for (const row of game.board()) {
    for (const sq of row) {
      if (!sq) continue;
      const v = VALUES[sq.type] + centerBonus(sq.type, sq.square);
      score += sq.color === 'w' ? v : -v;
    }
  }
  return score;
}

function orderMoves(moves) {
  return moves
    .map((m) => ({
      m,
      rank: (m.captured ? VALUES[m.captured] : 0) + (m.promotion ? 800 : 0),
    }))
    .sort((a, b) => b.rank - a.rank)
    .map((x) => x.m);
}

function search(game, depth, alpha, beta) {
  if (game.isCheckmate()) return game.turn() === 'w' ? -MATE - depth : MATE + depth;
  if (game.isDraw() || game.isStalemate() || game.isThreefoldRepetition() || game.isInsufficientMaterial()) return 0;
  if (depth <= 0) return evaluate(game);
  const maximizing = game.turn() === 'w';
  let best = maximizing ? -Infinity : Infinity;
  for (const m of orderMoves(game.moves({ verbose: true }))) {
    game.move({ from: m.from, to: m.to, promotion: m.promotion });
    const val = search(game, depth - 1, alpha, beta);
    game.undo();
    if (maximizing) {
      if (val > best) best = val;
      if (best > alpha) alpha = best;
    } else {
      if (val < best) best = val;
      if (best < beta) beta = best;
    }
    if (beta <= alpha) break;
  }
  return best;
}

// level: 1 = Easy, 2 = Medium, 3 = Hard. Returns {from, to, promotion} or null.
export function pickBotMove(fen, level = 2) {
  const game = new Chess(fen);
  const moves = game.moves({ verbose: true });
  if (!moves.length) return null;
  const mover = game.turn();
  const depth = level >= 3 ? 3 : level === 2 ? 2 : 1;
  const scored = moves.map((m) => {
    game.move({ from: m.from, to: m.to, promotion: m.promotion });
    const raw = depth <= 1 ? evaluate(game) : search(game, depth - 1, -Infinity, Infinity);
    game.undo();
    const relative = mover === 'w' ? raw : -raw;
    const noise = level === 1 ? Math.random() * 60 - 30 : Math.random() * 3;
    return { move: { from: m.from, to: m.to, promotion: m.promotion }, score: relative + noise };
  });
  scored.sort((a, b) => b.score - a.score);
  if (level === 1 && Math.random() < 0.35) {
    const pool = scored.slice(0, Math.max(2, Math.ceil(scored.length * 0.6)));
    return pool[Math.floor(Math.random() * pool.length)].move;
  }
  const topScore = scored[0].score;
  const top = scored.filter((s) => s.score >= topScore - 8);
  return top[Math.floor(Math.random() * top.length)].move;
}
