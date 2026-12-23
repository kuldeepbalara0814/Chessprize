import { Chess } from 'chess.js';
import { io as ioClient } from 'socket.io-client';
import { TIME_CONTROLS, formatClock } from '../../src/timecontrols.js';
import { pickBotMove } from '../../src/engine.js';
import { STR } from './i18n.js';
import { RULES } from './rules.js';
import { renderBoard, findKingSquare } from './board.js';
import { state, t, $, esc, liveClock, currentGame, chatHtml, statusText, reasonText, detectMode } from './core.js';
import { setupHtml, gameHtml } from './views.js';

// ---------- socket wiring ----------
function connectSocket() {
  if (state.socket) { state.socket.removeAllListeners(); state.socket.disconnect(); }
  const s = ioClient({ auth: { token: state.me ? state.me.token : null } });
  state.socket = s;
  s.on('connect', () => {
    const gid = sessionStorage.getItem('cp_game');
    if (gid) s.emit('rejoin', { gameId: gid, token: state.me ? state.me.token : null });
  });
  s.on('queue_joined', ({ tcKey, waitMs }) => {
    state.queue = { active: true, tcKey, waitMs, deadline: Date.now() + waitMs, noOpp: false };
    renderPlay();
  });
  s.on('queue_left', () => { state.queue.active = false; renderPlay(); });
  s.on('no_opponent', ({ tcKey }) => { state.queue = { active: false, tcKey, waitMs: 0, deadline: 0, noOpp: true }; renderPlay(); });
  s.on('game_start', (payload) => { state.queue = { active: false, tcKey: null, waitMs: 0, deadline: 0, noOpp: false }; setOnline(payload); });
  s.on('game_state', (payload) => setOnline(payload));
  s.on('move', (snap) => { if (!state.online || snap.gameId !== state.online.gameId) return; applyOnlineSnap(snap); });
  s.on('move_error', ({ error }) => { state.pending = false; state.sel = null; state.targets = []; toast(error === 'not_your_turn' ? t('notYourTurn') : t('illegalMove')); renderPlay(); });
  s.on('draw_offer', (p) => { if (!state.online) return; state.online.drawOffer = p.drawOffer || null; renderPlay(); });
  s.on('chat', (msg) => {
    if (!state.online) return;
    state.online.chat.push(msg);
    const log = document.getElementById('chatLog');
    if (log) { log.insertAdjacentHTML('beforeend', chatHtml(msg)); log.scrollTop = log.scrollHeight; }
  });
  s.on('game_over', (payload) => {
    if (!state.online || payload.gameId !== state.online.gameId) return;
    applyOnlineSnap(payload);
    state.online.ratings = payload.ratings || null;
    let info = null;
    const key = state.online.color === 'w' ? 'white' : 'black';
    if (payload.ratings && payload.ratings[key]) {
      const r = payload.ratings[key];
      info = { before: r.before, after: r.after, delta: r.delta, points: r.points };
      if (state.me) {
        state.me.rating = r.after;
        state.me.points = r.points;
        localStorage.setItem('cp_me', JSON.stringify(state.me));
        updateMeBadge();
      }
    }
    sessionStorage.removeItem('cp_game');
    state.resultModal = { result: onlineResult(payload.status), reason: payload.reason, ratings: info, unrated: false };
    state.modal = 'result';
    renderModal();
  });
  s.on('opponent_disconnected', (p) => { if (state.online) { state.online.oppGone = { at: Date.now(), ms: p.ms, both: !!p.both, color: p.color }; renderPlay(); } });
  s.on('opponent_reconnected', () => { if (state.online) { state.online.oppGone = null; renderPlay(); } });
  s.on('rejoin_failed', () => { sessionStorage.removeItem('cp_game'); state.online = null; renderPlay(); });
  s.on('auth_error', () => { openLogin(); });
}

function onlineResult(status) {
  if (status === 'aborted') return 'abort';
  if (status === 'draw') return 'draw';
  if (!state.online) return 'loss';
  return status === (state.online.color === 'w' ? 'white' : 'black') ? 'win' : 'loss';
}

function setOnline(payload) {
  state.bot = null;
  state.online = {
    gameId: payload.gameId,
    color: payload.color,
    snap: payload,
    chess: new Chess(payload.fen),
    syncAt: performance.now(),
    over: payload.status !== 'active',
    ratings: payload.ratings || null,
    you: payload.you || (state.me ? { ...state.me } : null),
    opponent: payload.opponent || null,
    chat: payload.chat || [],
    drawOffer: payload.drawOffer || null,
    oppGone: null,
  };
  sessionStorage.setItem('cp_game', payload.gameId);
  state.sel = null; state.targets = []; state.pending = false;
  state.modal = null;
  renderModal(); renderPlay();
}

function applyOnlineSnap(snap) {
  const o = state.online;
  if (!o) return;
  o.snap = snap;
  o.chess = new Chess(snap.fen);
  o.syncAt = performance.now();
  o.drawOffer = snap.drawOffer || null;
  if (snap.status !== 'active') o.over = true;
  state.sel = null; state.targets = []; state.pending = false;
  renderPlay();
}

// ---------- bot game (client-side, unrated) ----------
function startBot() {
  if (!requireLogin()) return;
  const tc = TIME_CONTROLS[state.tcKey];
  const my = Math.random() < 0.5 ? 'w' : 'b';
  state.online = null;
  state.queue = { active: false, tcKey: null, waitMs: 0, deadline: 0, noOpp: false };
  state.bot = {
    chess: new Chess(), color: my, level: state.botLevel, tcKey: state.tcKey, incMs: tc.incMs,
    clock: { w: tc.baseMs, b: tc.baseMs }, moves: [], active: true, lastTick: Date.now(), result: null, reason: null,
  };
  state.sel = null; state.targets = []; state.modal = null; state.resultModal = null;
  renderModal(); renderPlay();
  if (my === 'b') setTimeout(botMove, 450);
}

function checkBotEnd() {
  const b = state.bot;
  if (!b || !b.active) return;
  const c = b.chess;
  if (c.isCheckmate()) endBot(c.turn() === b.color ? 'loss' : 'win', 'checkmate');
  else if (c.isStalemate()) endBot('draw', 'stalemate');
  else if (c.isInsufficientMaterial()) endBot('draw', 'insufficient');
  else if (c.isThreefoldRepetition()) endBot('draw', 'threefold');
  else if (c.isDraw()) endBot('draw', 'fifty');
}

function endBot(result, reason) {
  const b = state.bot;
  if (!b || !b.active) return;
  b.active = false; b.result = result; b.reason = reason;
  state.resultModal = { result, reason, ratings: null, unrated: true };
  state.modal = 'result';
  renderPlay(); renderModal();
}

function botMove() {
  const b = state.bot;
  if (!b || !b.active) return;
  const mv = pickBotMove(b.chess.fen(), b.level);
  if (!mv) { checkBotEnd(); return; }
  const res = b.chess.move(mv);
  b.moves.push({ san: res.san, from: res.from, to: res.to, color: res.color });
  b.clock[res.color] += b.incMs;
  b.lastTick = Date.now();
  checkBotEnd();
  renderPlay();
}

// ---------- rendering ----------
function renderPlay() {
  const box = $('#view-play');
  if (!box) return;
  const g = currentGame();
  box.innerHTML = g ? gameHtml(g) : setupHtml();
  if (g) {
    let checkSquare = null;
    if (g.active && g.chess.inCheck()) checkSquare = findKingSquare(g.fen, g.turn);
    renderBoard(document.getElementById('board'), {
      fen: g.fen, orientation: g.myColor, selected: state.sel, targets: state.targets,
      lastMove: g.lastMove, checkSquare, onSquare: handleSquare,
    });
    const log = document.getElementById('chatLog');
    if (log) log.scrollTop = log.scrollHeight;
    updateClocksDom(g);
  }
  bindPlay();
}

function bindPlay() {
  document.querySelectorAll('[data-tc]').forEach((b) => { b.onclick = () => { state.tcKey = b.dataset.tc; renderPlay(); }; });
  document.querySelectorAll('[data-botlvl]').forEach((b) => { b.onclick = () => { state.botLevel = Number(b.dataset.botlvl); renderPlay(); }; });
  const on = (id, fn) => { const el = document.getElementById(id); if (el) el.onclick = fn; };
  on('findBtn', startFind);
  on('setupLogin', openLogin);
  on('cancelQueue', () => { if (state.socket) state.socket.emit('leave_queue'); state.queue.active = false; renderPlay(); });
  on('botFallback', startBot);
  on('searchAgain', () => { state.queue.noOpp = false; startFind(); });
  on('startBot', startBot);
  on('resignBtn', doResign);
  on('offerDraw', () => { if (state.online && !state.online.over) state.socket.emit('offer_draw'); });
  on('acceptDraw', () => state.socket.emit('draw_response', { accept: true }));
  on('declineDraw', () => state.socket.emit('draw_response', { accept: false }));
  on('leaveGame', leaveGame);
  const form = document.getElementById('chatForm');
  if (form) form.onsubmit = (e) => {
    e.preventDefault();
    const inp = document.getElementById('chatInput');
    const text = (inp.value || '').trim();
    if (!text) return;
    state.socket.emit('chat', { text });
    inp.value = '';
  };
  document.querySelectorAll('[data-emoji]').forEach((b) => { b.onclick = () => { if (state.socket) state.socket.emit('chat', { text: b.dataset.emoji }); }; });
}

function startFind() {
  if (state.staticMode) { toast(t('onlineNeedsServer')); return; }
  if (!requireLogin()) return;
  if (!state.socket || !state.socket.connected) connectSocket();
  state.queue.noOpp = false;
  state.pending = false;
  state.socket.emit('find_game', { tcKey: state.tcKey });
}

function doResign() {
  if (state.online && !state.online.over) { state.socket.emit('resign'); return; }
  if (state.bot && state.bot.active) endBot('loss', 'resign');
}

function leaveGame() {
  if (state.online && !state.online.over) {
    if (!window.confirm(`${t('resign')}?`)) return;
    state.socket.emit('resign');
  }
  resetGame();
}

function resetGame() {
  state.online = null; state.bot = null;
  state.queue = { active: false, tcKey: null, waitMs: 0, deadline: 0, noOpp: false };
  state.sel = null; state.targets = []; state.pending = false;
  state.resultModal = null; state.modal = null;
  sessionStorage.removeItem('cp_game');
  renderModal(); renderPlay();
}

// ---------- board interaction ----------
function handleSquare(sq) {
  const g = currentGame();
  if (!g || !g.active || g.turn !== g.myColor || state.pending || state.promo) return;
  const chess = g.chess;
  if (state.sel && state.targets.includes(sq)) {
    const moving = chess.get(state.sel);
    const promoRank = moving && moving.color === 'w' ? '8' : '1';
    if (moving && moving.type === 'p' && sq[1] === promoRank) {
      state.promo = { from: state.sel, to: sq };
      state.modal = 'promo';
      renderModal();
      return;
    }
    doMove(state.sel, sq, 'q');
    return;
  }
  const piece = chess.get(sq);
  if (piece && piece.color === g.myColor) {
    state.sel = sq;
    state.targets = chess.moves({ square: sq, verbose: true }).map((m) => m.to);
    renderPlay();
  } else if (state.sel) {
    state.sel = null; state.targets = [];
    renderPlay();
  }
}

function doMove(from, to, promotion) {
  if (state.online && !state.online.over) {
    state.pending = true;
    state.sel = null; state.targets = [];
    state.socket.emit('make_move', { from, to, promotion });
    renderPlay();
    return;
  }
  const b = state.bot;
  if (!b || !b.active) return;
  try {
    const res = b.chess.move({ from, to, promotion: promotion || 'q' });
    if (!res) return;
    b.moves.push({ san: res.san, from: res.from, to: res.to, color: res.color });
    b.clock[res.color] += b.incMs;
    b.lastTick = Date.now();
  } catch (err) { return; }
  state.sel = null; state.targets = [];
  checkBotEnd();
  renderPlay();
  if (state.bot && state.bot.active) setTimeout(botMove, 350 + Math.random() * 300);
}

// ---------- modals ----------
function renderModal() {
  const root = $('#modalRoot');
  if (!root) return;
  if (state.modal === 'login') {
    root.innerHTML = `<div class="overlay"><div class="modal">
      <h2>${t('loginTitle')}</h2>
      <p class="muted">${t('loginDesc')}</p>
      <form id="loginForm">
        <input id="loginName" class="input" maxlength="16" placeholder="${t('namePlaceholder')}" autocomplete="off" value="${esc(state.me ? state.me.name : '')}" />
        <div class="form-err" id="loginErr"></div>
        <div class="row"><button class="btn primary" type="submit">${t('loginBtn')}</button><button class="btn ghost" type="button" id="loginCancel">${t('close')}</button></div>
      </form>
    </div></div>`;
    const form = document.getElementById('loginForm');
    form.onsubmit = async (e) => {
      e.preventDefault();
      const name = (document.getElementById('loginName').value || '').trim();
      if (state.staticMode) {
        if (!/^[A-Za-z0-9][A-Za-z0-9 _-]{2,15}$/.test(name)) { document.getElementById('loginErr').textContent = t('loginErr'); return; }
        state.me = { name, rating: 1200, points: 0, token: 'local-demo' };
        localStorage.setItem('cp_me', JSON.stringify(state.me));
        state.modal = null;
        renderModal(); applyStatic();
        return;
      }
      try {
        const res = await fetch('/api/login', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ name }) });
        const data = await res.json();
        if (!res.ok) { document.getElementById('loginErr').textContent = t('loginErr'); return; }
        state.me = data;
        localStorage.setItem('cp_me', JSON.stringify(data));
        state.modal = null;
        connectSocket();
        renderModal(); applyStatic();
      } catch (err) { document.getElementById('loginErr').textContent = t('loginErr'); }
    };
    document.getElementById('loginCancel').onclick = () => { state.modal = null; renderModal(); };
    return;
  }
  if (state.modal === 'promo') {
    const opts = [['q', 'queen'], ['r', 'rook'], ['b', 'bishop'], ['n', 'knight']];
    root.innerHTML = `<div class="overlay"><div class="modal small">
      <h2>${t('promoTitle')}</h2>
      <div class="promo-grid">${opts.map(([p, k]) => `<button class="btn" data-promo="${p}">${t(k)}</button>`).join('')}</div>
    </div></div>`;
    root.querySelectorAll('[data-promo]').forEach((b) => {
      b.onclick = () => {
        const pr = state.promo;
        state.promo = null; state.modal = null;
        renderModal();
        if (pr) doMove(pr.from, pr.to, b.dataset.promo);
      };
    });
    return;
  }
  if (state.modal === 'result' && state.resultModal) {
    const info = state.resultModal;
    const head = info.result === 'win' ? t('gameWon') : info.result === 'loss' ? t('gameLost') : info.result === 'abort' ? t('gameAborted') : t('gameDraw');
    const cls = info.result === 'win' ? 'win' : info.result === 'loss' ? 'loss' : 'draw';
    const ratingLine = info.ratings
      ? `<div class="result-line">${t('ratingChange')}: <b>${info.ratings.before} → ${info.ratings.after}</b> (${info.ratings.delta >= 0 ? '+' : ''}${info.ratings.delta})</div>`
      : '';
    const pointsLine = info.ratings && info.ratings.points != null ? `<div class="result-line">${t('pointsNow')}: <b>${info.ratings.points}</b></div>` : '';
    root.innerHTML = `<div class="overlay"><div class="modal result ${cls}">
      <h2>${head}</h2>
      ${info.reason ? `<p class="muted">${esc(reasonText(info.reason))}</p>` : ''}
      ${ratingLine}${pointsLine}
      ${info.unrated ? `<p class="muted small">${t('unratedNote')}</p>` : ''}
      <div class="row"><button class="btn primary" id="modalAgain">${t('playAgain')}</button><button class="btn ghost" id="modalClose">${t('close')}</button></div>
    </div></div>`;
    document.getElementById('modalAgain').onclick = resetGame;
    document.getElementById('modalClose').onclick = resetGame;
    return;
  }
  root.innerHTML = '';
}

function openLogin() { state.modal = 'login'; renderModal(); }

function requireLogin() {
  if (state.me && state.me.token) return true;
  openLogin();
  return false;
}

// ---------- views ----------
function setView(view) { state.view = view; applyStatic(); }

function applyStatic() {
  document.documentElement.lang = state.lang === 'hi' ? 'hi' : 'en';
  const set = (id, text) => { const el = document.getElementById(id); if (el) el.textContent = text; };
  set('navPlay', t('navPlay')); set('navBoard', t('navLeaderboard')); set('navRules', t('navRules'));
  set('langBtn', t('langBtn'));
  updateMeBadge();
  document.querySelectorAll('.nav-btn').forEach((b) => b.classList.toggle('on', b.dataset.nav === state.view));
  document.getElementById('view-play').classList.toggle('hidden', state.view !== 'play');
  document.getElementById('view-leaderboard').classList.toggle('hidden', state.view !== 'leaderboard');
  document.getElementById('view-rules').classList.toggle('hidden', state.view !== 'rules');
  if (state.view === 'play') renderPlay();
  else if (state.view === 'leaderboard') renderLeaderboard();
  else renderRules();
  renderModal();
}

function updateMeBadge() {
  const el = document.getElementById('meBtn');
  if (el) el.textContent = state.me ? `${state.me.name} · ${state.me.rating}` : t('meBtn');
}

async function renderLeaderboard() {
  const box = document.getElementById('view-leaderboard');
  if (state.staticMode) {
    const note = `<div class="panel muted small">${t('staticNote')}</div>`;
    if (!state.me) { box.innerHTML = `<h1 class="page-title">${t('leaderboardTitle')}</h1>${note}<div class="panel muted">${t('noPlayersYet')}</div>`; return; }
    const p = state.me;
    box.innerHTML = `<h1 class="page-title">${t('leaderboardTitle')}</h1>${note}
      <div class="table-wrap"><table class="lb-table"><thead><tr><th>${t('rankCol')}</th><th>${t('playerCol')}</th><th>${t('ratingCol')}</th><th>${t('pointsCol')}</th><th>${t('gamesCol')}</th><th>${t('winsShort')}/${t('drawsShort')}/${t('lossesShort')}</th></tr></thead>
      <tbody><tr><td>1</td><td><b>${esc(p.name)}</b></td><td>${p.rating}</td><td>${p.points || 0}</td><td>0</td><td>0/0/0</td></tr></tbody></table></div>`;
    return;
  }
  box.innerHTML = `<h1 class="page-title">${t('leaderboardTitle')}</h1><div class="panel">${t('loading')}</div>`;
  try {
    const res = await fetch('/api/leaderboard');
    const data = await res.json();
    const rows = data.players || [];
    if (!rows.length) { box.innerHTML = `<h1 class="page-title">${t('leaderboardTitle')}</h1><div class="panel muted">${t('noPlayersYet')}</div>`; return; }
    const body = rows.map((p, i) => `<tr><td>${i + 1}</td><td><b>${esc(p.name)}</b></td><td>${p.rating}</td><td>${p.points}</td><td>${p.games}</td><td>${p.wins}/${p.draws}/${p.losses}</td></tr>`).join('');
    box.innerHTML = `<h1 class="page-title">${t('leaderboardTitle')}</h1>
      <div class="table-wrap"><table class="lb-table">
        <thead><tr><th>${t('rankCol')}</th><th>${t('playerCol')}</th><th>${t('ratingCol')}</th><th>${t('pointsCol')}</th><th>${t('gamesCol')}</th><th>${t('winsShort')}/${t('drawsShort')}/${t('lossesShort')}</th></tr></thead>
        <tbody>${body}</tbody>
      </table></div>`;
  } catch (err) {
    box.innerHTML = `<h1 class="page-title">${t('leaderboardTitle')}</h1><div class="panel muted">${t('loginErr')}</div>`;
  }
}

function renderRules() {
  const box = document.getElementById('view-rules');
  const sections = RULES[state.lang] || RULES.en;
  box.innerHTML = `<div class="rules-head"><h1 class="page-title">${t('rulesTitle')}</h1>
    <div class="lang-switch"><button class="btn small ${state.lang === 'en' ? 'primary' : 'ghost'}" data-ruleslang="en">English</button><button class="btn small ${state.lang === 'hi' ? 'primary' : 'ghost'}" data-ruleslang="hi">Hinglish</button></div></div>
    ${sections.map((s) => `<section class="panel rule-sec"><h2>${esc(s.h)}</h2>${s.p.map((p) => `<p>${esc(p)}</p>`).join('')}</section>`).join('')}`;
  box.querySelectorAll('[data-ruleslang]').forEach((b) => {
    b.onclick = () => { state.lang = b.dataset.ruleslang; localStorage.setItem('cp_lang', state.lang); applyStatic(); };
  });
}

// ---------- ticking ----------
function updateClocksDom(g) {
  const topColor = g.myColor === 'w' ? 'b' : 'w';
  const top = document.getElementById('clockTop');
  const bot = document.getElementById('clockBottom');
  if (top) top.textContent = formatClock(liveClock(g, topColor));
  if (bot) bot.textContent = formatClock(liveClock(g, g.myColor));
}

function tick() {
  if (state.view !== 'play') return;
  if (state.queue.active) {
    const el = document.getElementById('queueLeft');
    if (el) el.textContent = `${Math.max(0, Math.ceil((state.queue.deadline - Date.now()) / 1000))}s`;
  }
  const g = currentGame();
  if (!g) return;
  if (state.bot && state.bot.active) {
    const b = state.bot;
    const now = Date.now();
    const dt = Math.max(0, now - b.lastTick);
    b.lastTick = now;
    const turn = b.chess.turn();
    b.clock[turn] = Math.max(0, b.clock[turn] - dt);
    if (b.clock[turn] <= 0) { endBot(turn === b.color ? 'loss' : 'win', 'timeout'); return; }
  }
  updateClocksDom(g);
  if (g.oppGone) {
    const st = document.querySelector('.status-line');
    if (st) st.textContent = statusText(g);
  }
}

// ---------- toast ----------
let toastTimer = null;
function toast(msg) {
  const el = document.getElementById('toast');
  if (!el) return;
  el.textContent = msg;
  el.classList.remove('hidden');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => el.classList.add('hidden'), 1800);
}

// ---------- init ----------
function init() {
  try { state.me = JSON.parse(localStorage.getItem('cp_me') || 'null'); } catch (err) { state.me = null; }
  if (state.me && !state.me.token) state.me = null;
  document.querySelectorAll('[data-nav]').forEach((b) => { b.onclick = () => setView(b.dataset.nav); });
  const brand = document.getElementById('brandBtn');
  if (brand) brand.onclick = () => setView('play');
  const langBtn = document.getElementById('langBtn');
  if (langBtn) langBtn.onclick = () => { state.lang = state.lang === 'en' ? 'hi' : 'en'; localStorage.setItem('cp_lang', state.lang); applyStatic(); };
  const meBtn = document.getElementById('meBtn');
  if (meBtn) meBtn.onclick = openLogin;
  applyStatic();
  detectMode().then((isStatic) => {
    state.staticMode = isStatic;
    if (state.me && !isStatic) connectSocket();
    applyStatic();
  });
  setInterval(tick, 200);
}

init();

export { state, t, STR };
