import express from 'express';
import http from 'node:http';
import path from 'node:path';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { Server } from 'socket.io';
import { Store } from './store.js';
import { Game } from './game.js';
import { TIME_CONTROLS, abandonmentMs } from './timecontrols.js';
import { updateRatings } from './rating.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const PUBLIC_DIR = path.join(__dirname, '..', 'public');
const NAME_RE = /^[A-Za-z0-9][A-Za-z0-9 _-]{2,15}$/;
const QUEUE_WAIT_MS = 15000;
const BOTH_GONE_MS = 15000;
const EMOJI_SET = new Set(['👍', '😊', '😅', '🤝', '🔥', '😮', '👏', '🙏']);
const BAD_WORDS = [/\bfuck\b/i, /\bbitch\b/i, /\bchutiya\b/i, /\bmadarchod\b/i, /\bbsdk\b/i, /\bgaand\b/i, /\bbhenchod\b/i];

function cleanName(raw) {
  if (typeof raw !== 'string') return null;
  const name = raw.trim().replace(/\s+/g, ' ');
  return NAME_RE.test(name) ? name : null;
}

export function createServer({ store = new Store(), publicDir = PUBLIC_DIR } = {}) {
  const app = express();
  app.disable('x-powered-by');
  app.use(express.json({ limit: '16kb' }));

  app.get('/api/health', (_req, res) => res.json({ ok: true, name: 'chessprize' }));

  app.post('/api/login', (req, res) => {
    const name = cleanName(req.body && req.body.name);
    if (!name) return res.status(400).json({ error: 'bad_name' });
    const player = store.login(name);
    return res.json(store.publicPlayer(player));
  });

  app.get('/api/leaderboard', (_req, res) => res.json({ players: store.leaderboard(50) }));

  app.get('/api/profile/:name', (req, res) => {
    const p = store.getPlayer(req.params.name);
    if (!p) return res.status(404).json({ error: 'not_found' });
    const pub = store.publicPlayer(p);
    delete pub.token;
    return res.json(pub);
  });

  app.use(express.static(publicDir));

  const httpServer = http.createServer(app);
  const io = new Server(httpServer, { cors: { origin: true, credentials: true } });

  const games = new Map();
  const socketInfo = new Map(); // socket.id -> { token, gameId, color }
  const queue = [];
  const disconnectTimers = new Map(); // `${gameId}:${color|both}` -> timer
  const lastChat = new Map();
  let gameSeq = 0;

  const roomOf = (game) => `game:${game.id}`;

  function playerOf(socket) {
    const token = socket.handshake.auth && socket.handshake.auth.token;
    return store.getPlayerByToken(token);
  }

  function clearTimersFor(gameId) {
    for (const key of [...disconnectTimers.keys()]) {
      if (key === gameId || key.startsWith(`${gameId}:`)) {
        clearTimeout(disconnectTimers.get(key));
        disconnectTimers.delete(key);
      }
    }
  }

  function removeFromQueue(socketId) {
    const i = queue.findIndex((q) => q.socketId === socketId);
    if (i >= 0) {
      clearTimeout(queue[i].timer);
      queue.splice(i, 1);
    }
  }

  function ratingInfo(name) {
    const p = store.getPlayer(name);
    return p ? { name: p.name, rating: Math.round(p.rating), rd: Math.round(p.rd) } : { name, rating: 0, rd: 0 };
  }

  function finalize(game) {
    if (game.finalized) return;
    game.finalized = true;
    clearTimersFor(game.id);
    const snap = game.snapshot();
    let ratings = null;
    if (game.rated && snap.status !== 'aborted') {
      const pw = store.getPlayer(game.white.name);
      const pb = store.getPlayer(game.black.name);
      if (pw && pb) {
        const beforeW = Math.round(pw.rating);
        const beforeB = Math.round(pb.rating);
        const scoreW = snap.status === 'white' ? 1 : snap.status === 'draw' ? 0.5 : 0;
        const [nw, nb] = updateRatings(pw, pb, scoreW);
        pw.rating = nw.rating; pw.rd = nw.rd; pw.vol = nw.vol;
        pb.rating = nb.rating; pb.rd = nb.rd; pb.vol = nb.vol;
        store.applyResult(pw, scoreW === 1 ? 'win' : scoreW === 0.5 ? 'draw' : 'loss');
        store.applyResult(pb, snap.status === 'black' ? 'win' : scoreW === 0.5 ? 'draw' : 'loss');
        store.save();
        ratings = {
          white: { before: beforeW, after: Math.round(pw.rating), delta: Math.round(pw.rating - beforeW), rd: Math.round(pw.rd), points: pw.points },
          black: { before: beforeB, after: Math.round(pb.rating), delta: Math.round(pb.rating - beforeB), rd: Math.round(pb.rd), points: pb.points },
        };
      }
    }
    store.addGame({
      id: game.id,
      tc: game.tc.key,
      white: game.white.name,
      black: game.black.name,
      status: snap.status,
      reason: snap.reason,
      rated: game.rated,
      moves: snap.moves.map((m) => m.san).join(' '),
      startedAt: game.startedAt,
      endedAt: game.endedAt || Date.now(),
    });
    io.to(roomOf(game)).emit('game_over', { ...snap, ratings });
    if (games.size > 300) {
      for (const [id, g] of games) {
        if (g.finalized) {
          clearTimersFor(id);
          games.delete(id);
          if (games.size <= 200) break;
        }
      }
    }
  }

  function startGame(sockA, sockB, tcKey) {
    const pA = playerOf(sockA);
    const pB = playerOf(sockB);
    if (!pA || !pB) return false;
    const aWhite = Math.random() < 0.5;
    const whiteSock = aWhite ? sockA : sockB;
    const blackSock = aWhite ? sockB : sockA;
    const whiteP = aWhite ? pA : pB;
    const blackP = aWhite ? pB : pA;
    const tc = TIME_CONTROLS[tcKey];
    gameSeq += 1;
    const id = `g${gameSeq}_${crypto.randomBytes(3).toString('hex')}`;
    const game = new Game({
      id,
      tc,
      white: { name: whiteP.name, token: whiteP.token },
      black: { name: blackP.name, token: blackP.token },
      rated: true,
    });
    games.set(id, game);
    socketInfo.set(whiteSock.id, { token: whiteP.token, gameId: id, color: 'w' });
    socketInfo.set(blackSock.id, { token: blackP.token, gameId: id, color: 'b' });
    whiteSock.join(roomOf(game));
    blackSock.join(roomOf(game));
    const snap = game.snapshot();
    whiteSock.emit('game_start', { ...snap, color: 'w', you: store.publicPlayer(whiteP), opponent: ratingInfo(blackP.name) });
    blackSock.emit('game_start', { ...snap, color: 'b', you: store.publicPlayer(blackP), opponent: ratingInfo(whiteP.name) });
    return true;
  }

  io.on('connection', (socket) => {
    const player = playerOf(socket);
    socket.emit('hello', { ok: true, name: player ? player.name : null });

    socket.on('find_game', (payload = {}) => {
      const me = playerOf(socket);
      if (!me) return socket.emit('auth_error');
      const tcKey = payload.tcKey;
      if (!TIME_CONTROLS[tcKey]) return socket.emit('error_msg', { code: 'bad_tc' });
      if (socketInfo.get(socket.id) && socketInfo.get(socket.id).gameId) {
        return socket.emit('error_msg', { code: 'already_in_game' });
      }
      removeFromQueue(socket.id);
      const oppIndex = queue.findIndex((q) => q.tcKey === tcKey && q.socketId !== socket.id);
      if (oppIndex >= 0) {
        const entry = queue[oppIndex];
        const oppSock = io.sockets.sockets.get(entry.socketId);
        clearTimeout(entry.timer);
        queue.splice(oppIndex, 1);
        if (oppSock && startGame(socket, oppSock, tcKey)) return;
      }
      const entry = { socketId: socket.id, tcKey, joinedAt: Date.now(), timer: null };
      entry.timer = setTimeout(() => {
        const idx = queue.indexOf(entry);
        if (idx >= 0) {
          queue.splice(idx, 1);
          socket.emit('no_opponent', { tcKey });
        }
      }, QUEUE_WAIT_MS);
      queue.push(entry);
      socket.emit('queue_joined', { tcKey, waitMs: QUEUE_WAIT_MS });
    });

    socket.on('leave_queue', () => {
      removeFromQueue(socket.id);
      socket.emit('queue_left');
    });

    socket.on('make_move', (payload = {}) => {
      const info = socketInfo.get(socket.id);
      if (!info || !info.gameId) return;
      const game = games.get(info.gameId);
      if (!game) return;
      const res = game.move(info.color, payload);
      if (!res.ok) {
        socket.emit('move_error', { error: res.error });
        if (res.finished) {
          io.to(roomOf(game)).emit('move', game.snapshot());
          finalize(game);
        }
        return;
      }
      io.to(roomOf(game)).emit('move', res.snapshot);
      if (res.finished) finalize(game);
    });

    socket.on('resign', () => {
      const info = socketInfo.get(socket.id);
      if (!info || !info.gameId) return;
      const game = games.get(info.gameId);
      if (!game || game.status !== 'active') return;
      game.resign(info.color);
      io.to(roomOf(game)).emit('move', game.snapshot());
      finalize(game);
    });

    socket.on('offer_draw', () => {
      const info = socketInfo.get(socket.id);
      if (!info || !info.gameId) return;
      const game = games.get(info.gameId);
      if (!game || game.status !== 'active') return;
      if (game.offerDraw(info.color)) io.to(roomOf(game)).emit('draw_offer', { by: info.color, drawOffer: info.color });
    });

    socket.on('draw_response', (payload = {}) => {
      const info = socketInfo.get(socket.id);
      if (!info || !info.gameId) return;
      const game = games.get(info.gameId);
      if (!game || game.status !== 'active') return;
      const res = game.respondDraw(info.color, Boolean(payload.accept));
      if (!res.ok) return;
      io.to(roomOf(game)).emit('draw_offer', { by: null, drawOffer: null, declined: !payload.accept });
      io.to(roomOf(game)).emit('move', game.snapshot());
      if (res.finished) finalize(game);
    });

    socket.on('chat', (payload = {}) => {
      const info = socketInfo.get(socket.id);
      if (!info || !info.gameId) return;
      const game = games.get(info.gameId);
      if (!game) return;
      const now = Date.now();
      if (now - (lastChat.get(socket.id) || 0) < 1000) return;
      lastChat.set(socket.id, now);
      let text = String(payload.text || '').trim().slice(0, 120);
      if (!text) return;
      if (!EMOJI_SET.has(text) && BAD_WORDS.some((re) => re.test(text))) text = '***';
      io.to(roomOf(game)).emit('chat', {
        from: info.color,
        name: info.color === 'w' ? game.white.name : game.black.name,
        text,
      });
    });

    socket.on('rejoin', (payload = {}) => {
      const me = store.getPlayerByToken(payload.token) || playerOf(socket);
      const game = games.get(payload.gameId);
      if (!me || !game || game.finalized) return socket.emit('rejoin_failed');
      const color = game.white.token === me.token ? 'w' : game.black.token === me.token ? 'b' : null;
      if (!color) return socket.emit('rejoin_failed');
      game.disconnected[color] = false;
      clearTimersFor(game.id);
      socketInfo.set(socket.id, { token: me.token, gameId: game.id, color });
      socket.join(roomOf(game));
      const oppName = color === 'w' ? game.black.name : game.white.name;
      socket.emit('game_state', {
        ...game.snapshot(),
        color,
        you: store.publicPlayer(me),
        opponent: ratingInfo(oppName),
      });
      socket.to(roomOf(game)).emit('opponent_reconnected', { color });
    });

    socket.on('disconnect', () => {
      removeFromQueue(socket.id);
      const info = socketInfo.get(socket.id);
      socketInfo.delete(socket.id);
      if (!info || !info.gameId) return;
      const game = games.get(info.gameId);
      if (!game || game.status !== 'active') return;
      game.disconnected[info.color] = true;
      const room = roomOf(game);
      if (game.disconnected.w && game.disconnected.b) {
        io.to(room).emit('opponent_disconnected', { color: info.color, both: true, ms: BOTH_GONE_MS });
        const timer = setTimeout(() => {
          if (game.status === 'active' && game.disconnected.w && game.disconnected.b) {
            game.abort();
            io.to(room).emit('move', game.snapshot());
            finalize(game);
          }
        }, BOTH_GONE_MS);
        disconnectTimers.set(`${game.id}:both`, timer);
        return;
      }
      const ms = abandonmentMs(game.tc);
      io.to(room).emit('opponent_disconnected', { color: info.color, ms });
      const key = `${game.id}:${info.color}`;
      const timer = setTimeout(() => {
        if (game.status === 'active' && game.disconnected[info.color]) {
          game.abandon(info.color);
          io.to(room).emit('move', game.snapshot());
          finalize(game);
        }
      }, ms);
      disconnectTimers.set(key, timer);
    });
  });

  const tick = setInterval(() => {
    const now = Date.now();
    for (const game of games.values()) {
      if (game.status !== 'active') continue;
      const snap = game.checkTimeout(now);
      if (snap) {
        io.to(roomOf(game)).emit('move', snap);
        finalize(game);
      }
    }
  }, 500);

  function close(cb) {
    clearInterval(tick);
    for (const t of disconnectTimers.values()) clearTimeout(t);
    disconnectTimers.clear();
    for (const q of queue) clearTimeout(q.timer);
    queue.length = 0;
    io.close(() => httpServer.close(cb));
  }

  return { app, httpServer, io, store, games, close };
}

const isMain = process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (isMain) {
  const port = Number(process.env.PORT) || 3000;
  const { httpServer } = createServer();
  httpServer.listen(port, () => {
    console.log(`ChessPrize server running on http://localhost:${port}`);
  });
}
