import { STR } from './i18n.js';
import { TIME_CONTROLS } from '../../src/timecontrols.js';

export const EMOJIS = ['👍', '😊', '😅', '🤝', '🔥', '😮', '👏', '🙏'];
export const $ = (sel) => document.querySelector(sel);
export const esc = (s) => String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

export const state = {
  lang: localStorage.getItem('cp_lang') || 'en',
  me: null,
  view: 'play',
  tcKey: 'rapid10',
  botLevel: 2,
  socket: null,
  online: null,
  bot: null,
  queue: { active: false, tcKey: null, waitMs: 0, deadline: 0, noOpp: false },
  sel: null,
  targets: [],
  pending: false,
  promo: null,
  modal: null,
  resultModal: null,
  staticMode: false,
};

export function t(key, vars) {
  let s = (STR[state.lang] && STR[state.lang][key]) || STR.en[key] || key;
  if (vars) for (const k of Object.keys(vars)) s = s.replace(`{${k}}`, vars[k]);
  return s;
}

export function liveClock(g, color) {
  if (g.isOnline) {
    const snap = state.online.snap;
    const running = g.active && snap.turn === color;
    return Math.max(0, snap.clocks[color] - (running ? performance.now() - state.online.syncAt : 0));
  }
  return Math.max(0, state.bot.clock[color]);
}

export function currentGame() {
  const o = state.online;
  if (o) {
    const snap = o.snap;
    const my = o.color;
    const opp = my === 'w' ? 'b' : 'w';
    const youName = (o.you && o.you.name) || snap.players[my === 'w' ? 'white' : 'black'];
    const oppName = (o.opponent && o.opponent.name) || snap.players[opp === 'w' ? 'white' : 'black'];
    return {
      isOnline: true, chess: o.chess, myColor: my, active: snap.status === 'active' && !o.over,
      fen: snap.fen, turn: snap.turn, moves: snap.moves, lastMove: snap.lastMove, snap,
      chat: o.chat, oppGone: o.oppGone, tcName: snap.tc ? snap.tc.name : '',
      players: {
        [my]: { name: youName, rating: o.you ? o.you.rating : '' },
        [opp]: { name: oppName, rating: o.opponent ? o.opponent.rating : '' },
      },
    };
  }
  const b = state.bot;
  if (b) {
    const my = b.color;
    const opp = my === 'w' ? 'b' : 'w';
    return {
      isOnline: false, chess: b.chess, myColor: my, active: b.active, fen: b.chess.fen(), turn: b.chess.turn(),
      moves: b.moves, lastMove: b.moves.length ? b.moves[b.moves.length - 1] : null, snap: null,
      chat: null, oppGone: null, tcName: TIME_CONTROLS[b.tcKey] ? TIME_CONTROLS[b.tcKey].name : '',
      players: {
        [my]: { name: state.me ? state.me.name : 'You', rating: state.me ? state.me.rating : '' },
        [opp]: { name: `${t('botTag')} (${t(['', 'easy', 'medium', 'hard'][b.level])})`, rating: '—' },
      },
    };
  }
  return null;
}

export function outcomeText(g) {
  if (g.isOnline) {
    const st = g.snap.status;
    if (st === 'active') return '';
    if (st === 'aborted') return t('gameAborted');
    if (st === 'draw') return `${t('gameDraw')} (${reasonText(g.snap.reason)})`;
    return st === (g.myColor === 'w' ? 'white' : 'black') ? t('gameWon') : t('gameLost');
  }
  if (state.bot && !state.bot.active) {
    if (state.bot.result === 'win') return t('gameWon');
    if (state.bot.result === 'loss') return t('gameLost');
    return t('gameDraw');
  }
  return '';
}

export function reasonText(reason) {
  const key = `reason_${reason}`;
  return (STR[state.lang] && STR[state.lang][key]) || STR.en[key] || reason || '';
}

export function statusText(g) {
  if (!g.active) return outcomeText(g);
  if (g.oppGone) {
    const left = Math.max(0, Math.ceil((g.oppGone.at + g.oppGone.ms - Date.now()) / 1000));
    return g.oppGone.both ? t('bothGone', { s: left }) : t('oppDisconnected', { s: left });
  }
  if (g.turn === g.myColor) return t('turnYou');
  return g.isOnline ? t('turnOpp') : t('botThinking');
}

export function chatHtml(m) {
  const mine = state.online && m.from === state.online.color;
  return `<div class="chat-msg ${mine ? 'mine' : ''}"><span class="chat-who">${esc(mine ? t('youTag') : m.name)}</span> ${esc(m.text)}</div>`;
}

export async function detectMode() {
  try {
    const res = await fetch('api/health', { cache: 'no-store' });
    if (!res.ok) return true;
    const data = await res.json();
    return !(data && data.ok);
  } catch (err) {
    return true;
  }
}

export function moveRows(moves) {
  let out = '';
  for (let i = 0; i < moves.length; i += 2) {
    out += `<div class="mv-row"><span class="mv-no">${i / 2 + 1}.</span><span class="mv">${esc(moves[i].san)}</span><span class="mv">${moves[i + 1] ? esc(moves[i + 1].san) : ''}</span></div>`;
  }
  return out || '<div class="muted small">—</div>';
}
