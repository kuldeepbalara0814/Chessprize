import { Chess } from 'chess.js';

// Server-authoritative game: rules via chess.js, clocks and status managed here.
export class Game {
  constructor({ id, tc, white, black, rated = true, now = Date.now() }) {
    this.id = id;
    this.tc = tc;
    this.white = white; // { name, token }
    this.black = black;
    this.rated = rated;
    this.chess = new Chess();
    this.clock = { w: tc.baseMs, b: tc.baseMs };
    this.turn = 'w';
    this.moves = [];
    this.status = 'active'; // active | white | black | draw | aborted
    this.reason = null;
    this.drawOffer = null;
    this.disconnected = { w: false, b: false };
    this.lastAt = now;
    this.startedAt = now;
    this.endedAt = null;
    this.finalized = false;
  }

  _elapse(now) {
    if (this.status === 'active') {
      const dt = Math.max(0, now - this.lastAt);
      this.clock[this.turn] = Math.max(0, this.clock[this.turn] - dt);
    }
    this.lastAt = now;
  }

  _finish(outcome, reason, now) {
    if (this.status !== 'active') return;
    this._elapse(now);
    this.status = outcome; // 'white' | 'black' | 'draw' | 'aborted'
    this.reason = reason;
    this.endedAt = now;
  }

  checkTimeout(now = Date.now()) {
    if (this.status !== 'active') return null;
    this._elapse(now);
    if (this.clock[this.turn] <= 0) {
      this._finish(this.turn === 'w' ? 'black' : 'white', 'timeout', now);
      return this.snapshot(now);
    }
    return null;
  }

  move(color, mv, now = Date.now()) {
    if (this.status !== 'active') return { ok: false, error: 'game_over' };
    if (color !== this.turn) return { ok: false, error: 'not_your_turn' };
    this._elapse(now);
    if (this.clock[color] <= 0) {
      this._finish(color === 'w' ? 'black' : 'white', 'timeout', now);
      return { ok: false, error: 'timeout', finished: true, snapshot: this.snapshot(now) };
    }
    let result;
    try {
      result = this.chess.move({ from: mv.from, to: mv.to, promotion: mv.promotion || 'q' });
    } catch (err) {
      return { ok: false, error: 'illegal_move' };
    }
    this.clock[color] += this.tc.incMs;
    this.moves.push({ san: result.san, from: result.from, to: result.to, color });
    this.drawOffer = null;
    this.turn = this.chess.turn();
    if (this.chess.isCheckmate()) {
      this._finish(color === 'w' ? 'white' : 'black', 'checkmate', now);
    } else if (this.chess.isStalemate()) {
      this._finish('draw', 'stalemate', now);
    } else if (this.chess.isInsufficientMaterial()) {
      this._finish('draw', 'insufficient', now);
    } else if (this.chess.isThreefoldRepetition()) {
      this._finish('draw', 'threefold', now);
    } else if (this.chess.isDraw()) {
      this._finish('draw', 'fifty', now);
    }
    return { ok: true, result, finished: this.status !== 'active', snapshot: this.snapshot(now) };
  }

  resign(color, now = Date.now()) {
    if (this.status !== 'active') return false;
    this._finish(color === 'w' ? 'black' : 'white', 'resign', now);
    return true;
  }

  abandon(color, now = Date.now()) {
    if (this.status !== 'active') return false;
    this._finish(color === 'w' ? 'black' : 'white', 'abandon', now);
    return true;
  }

  abort(now = Date.now()) {
    if (this.status !== 'active') return false;
    this._elapse(now);
    this.status = 'aborted';
    this.reason = 'abort';
    this.endedAt = now;
    return true;
  }

  offerDraw(color) {
    if (this.status !== 'active' || this.drawOffer) return false;
    this.drawOffer = color;
    return true;
  }

  respondDraw(color, accept, now = Date.now()) {
    if (this.status !== 'active' || !this.drawOffer || this.drawOffer === color) {
      return { ok: false, finished: false };
    }
    if (accept) {
      this._finish('draw', 'agreement', now);
      return { ok: true, finished: true };
    }
    this.drawOffer = null;
    return { ok: true, finished: false };
  }

  snapshot(now = Date.now()) {
    this._elapse(now);
    return {
      gameId: this.id,
      fen: this.chess.fen(),
      turn: this.turn,
      clocks: { w: this.clock.w, b: this.clock.b },
      moves: this.moves,
      status: this.status,
      reason: this.reason,
      drawOffer: this.drawOffer,
      rated: this.rated,
      tc: { key: this.tc.key, name: this.tc.name, category: this.tc.category, baseMs: this.tc.baseMs, incMs: this.tc.incMs },
      players: { white: this.white.name, black: this.black.name },
      lastMove: this.moves.length ? this.moves[this.moves.length - 1] : null,
      serverNow: now,
    };
  }
}
