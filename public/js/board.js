import { Chess } from 'chess.js';

const GLYPHS = {
  w: { k: '♔', q: '♕', r: '♖', b: '♗', n: '♘', p: '♙' },
  b: { k: '♚', q: '♛', r: '♜', b: '♝', n: '♞', p: '♟' },
};
const FILES = ['a', 'b', 'c', 'd', 'e', 'f', 'g', 'h'];
const RANKS = [8, 7, 6, 5, 4, 3, 2, 1];

export function renderBoard(el, opts) {
  if (!el) return;
  const { fen, orientation = 'w', selected = null, targets = [], lastMove = null, checkSquare = null, onSquare } = opts;
  const chess = new Chess(fen);
  const files = orientation === 'b' ? [...FILES].reverse() : FILES;
  const ranks = orientation === 'b' ? [...RANKS].reverse() : RANKS;
  el.innerHTML = '';
  for (const r of ranks) {
    for (const f of files) {
      const sq = `${f}${r}`;
      const fi = f.charCodeAt(0) - 97;
      const dark = (fi + r) % 2 === 1;
      const d = document.createElement('div');
      d.className = `sq ${dark ? 'dark' : 'light'}`;
      d.dataset.square = sq;
      if (sq === selected) d.classList.add('sel');
      if (targets.includes(sq)) d.classList.add('target');
      if (lastMove && (sq === lastMove.from || sq === lastMove.to)) d.classList.add('last');
      if (sq === checkSquare) d.classList.add('check');
      const piece = chess.get(sq);
      if (piece) {
        const span = document.createElement('span');
        span.className = `piece ${piece.color}`;
        span.textContent = GLYPHS[piece.color][piece.type];
        d.appendChild(span);
      }
      if (f === files[0]) {
        const rk = document.createElement('span');
        rk.className = 'coord rank';
        rk.textContent = String(r);
        d.appendChild(rk);
      }
      if (r === ranks[ranks.length - 1]) {
        const fl = document.createElement('span');
        fl.className = 'coord file';
        fl.textContent = f;
        d.appendChild(fl);
      }
      d.addEventListener('click', () => onSquare && onSquare(sq));
      el.appendChild(d);
    }
  }
}

export function findKingSquare(fen, color) {
  const chess = new Chess(fen);
  for (const row of chess.board()) {
    for (const sq of row) {
      if (sq && sq.type === 'k' && sq.color === color) return sq.square;
    }
  }
  return null;
}
