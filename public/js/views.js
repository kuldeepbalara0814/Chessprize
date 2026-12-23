import { TIME_CONTROLS, formatClock } from '../../src/timecontrols.js';
import { state, t, esc, liveClock, statusText, chatHtml, moveRows } from './core.js';

export function setupHtml() {
  const tcButtons = Object.values(TIME_CONTROLS)
    .map((tc) => `<button class="tc-btn ${state.tcKey === tc.key ? 'on' : ''}" data-tc="${tc.key}">${tc.name}</button>`).join('');
  const onlineArea = state.staticMode
    ? `<div class="notice small">${t('staticNote')}</div>`
    : state.queue.active
      ? `<div class="searching"><span class="spinner"></span> <span>${t('searching')}</span> <span id="queueLeft" class="muted"></span><button class="btn ghost small" id="cancelQueue">${t('cancelSearch')}</button></div>`
      : state.queue.noOpp
        ? `<div class="notice"><div>${t('noOpponent')}</div><div class="row"><button class="btn primary" id="botFallback">${t('playBotUnrated')}</button><button class="btn ghost" id="searchAgain">${t('searchAgain')}</button></div></div>`
        : `<button class="btn primary big" id="findBtn">${t('findOpponent')}</button>`;
  const lvlButtons = [[1, 'easy'], [2, 'medium'], [3, 'hard']]
    .map(([lvl, k]) => `<button class="tc-btn ${state.botLevel === lvl ? 'on' : ''}" data-botlvl="${lvl}">${t(k)}</button>`).join('');
  const meLine = state.me
    ? `<div class="me-line"><span>${esc(state.me.name)}</span> · ${t('ratingChange')} <b>${state.me.rating}</b> · ${t('pointsCol')} <b>${state.me.points}</b></div>`
    : `<div class="notice row"><span>${t('loginTitle')}</span><button class="btn small" id="setupLogin">${t('meBtn')}</button></div>`;
  return `
    <div class="hero">
      <h1>${t('heroTitle')}</h1>
      <p class="muted">${t('heroSub')}</p>
      ${meLine}
    </div>
    <div class="mode-grid">
      <div class="card">
        <h2>${t('playOnlineTitle')}</h2>
        <p class="muted">${t('playOnlineDesc')}</p>
        <div class="label">${t('timeControl')}</div>
        <div class="tc-list">${tcButtons}</div>
        ${onlineArea}
      </div>
      <div class="card">
        <h2>${t('playBotTitle')}</h2>
        <p class="muted">${t('playBotDesc')}</p>
        <div class="label">${t('difficulty')}</div>
        <div class="tc-list">${lvlButtons}</div>
        <div class="label">${t('timeControl')}</div>
        <div class="tc-list">${tcButtons}</div>
        <button class="btn secondary big" id="startBot">${t('playBotBtn')}</button>
        <p class="muted small">${t('unratedNote')}</p>
      </div>
    </div>`;
}

export function gameHtml(g) {
  const topColor = g.myColor === 'w' ? 'b' : 'w';
  const topP = g.players[topColor];
  const meP = g.players[g.myColor];
  const isMyTurn = g.active && g.turn === g.myColor;
  const draws = g.snap && g.snap.drawOffer;
  return `
    <div class="game-layout">
      <div class="board-col">
        <div class="player-row ${g.active && g.turn === topColor ? 'turn' : ''}">
          <div class="pname">${esc(topP.name)}</div>
          <div class="prating">${topP.rating !== '' ? esc(topP.rating) : ''}</div>
          <div class="clock" id="clockTop">${formatClock(liveClock(g, topColor))}</div>
        </div>
        <div id="board" class="board"></div>
        <div class="player-row ${isMyTurn ? 'turn' : ''}">
          <div class="pname">${esc(meP.name)} <span class="tag">${t('youTag')}</span></div>
          <div class="prating">${meP.rating !== '' ? esc(meP.rating) : ''}</div>
          <div class="clock" id="clockBottom">${formatClock(liveClock(g, g.myColor))}</div>
        </div>
      </div>
      <aside class="side-col">
        <div class="panel">
          <div class="game-meta"><span class="tag">${g.isOnline ? t('ratedTag') : t('unratedTag')}</span> <span class="muted">${esc(g.tcName)}</span></div>
          <div class="status-line">${esc(statusText(g))}</div>
          <div class="row">
            ${g.isOnline ? `<button class="btn small" id="offerDraw" ${!g.active || draws === g.myColor || state.pending ? 'disabled' : ''}>${t('offerDraw')}</button>` : ''}
            <button class="btn small danger" id="resignBtn" ${!g.active ? 'disabled' : ''}>${t('resign')}</button>
          </div>
          ${g.oppGone ? `<div class="notice small">${esc(statusText(g))}</div>` : ''}
        </div>
        ${g.isOnline && draws && draws !== g.myColor && g.active ? `<div class="panel notice"><div>${t('drawOfferFromOpp')}</div><div class="row"><button class="btn small primary" id="acceptDraw">${t('acceptDraw')}</button><button class="btn small ghost" id="declineDraw">${t('declineDraw')}</button></div></div>` : ''}
        ${g.isOnline && draws === g.myColor && g.active ? `<div class="panel notice small">${t('drawOfferSent')}</div>` : ''}
        <div class="panel moves-panel">
          <h3>${t('moves')}</h3>
          <div class="moves" id="moveList">${moveRows(g.moves)}</div>
        </div>
        ${g.isOnline ? `<div class="panel chat-panel">
          <h3>${t('chat')}</h3>
          <div class="chat-log" id="chatLog">${g.chat.map(chatHtml).join('')}</div>
          <div class="emoji-row">${['👍', '😊', '😅', '🤝', '🔥', '😮', '👏', '🙏'].map((e) => `<button class="emoji-btn" data-emoji="${e}">${e}</button>`).join('')}</div>
          <form id="chatForm" class="row chat-form"><input id="chatInput" maxlength="120" placeholder="${t('chatPlaceholder')}" autocomplete="off" /><button class="btn small" type="submit">${t('send')}</button></form>
        </div>` : ''}
        <button class="btn ghost" id="leaveGame">${t('backToMenu')}</button>
      </aside>
    </div>`;
}
