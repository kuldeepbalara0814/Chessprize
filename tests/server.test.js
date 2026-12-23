import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { io as ioClient } from 'socket.io-client';
import { createServer } from '../src/server.js';
import { Store } from '../src/store.js';

function waitFor(socket, event, predicate = () => true, timeout = 4000) {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => {
      socket.off(event, onEvent);
      reject(new Error(`timeout waiting for ${event}`));
    }, timeout);
    function onEvent(data) {
      if (!predicate(data)) return;
      clearTimeout(timer);
      socket.off(event, onEvent);
      resolve(data);
    }
    socket.on(event, onEvent);
  });
}

async function login(base, name) {
  const res = await fetch(`${base}/api/login`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ name }),
  });
  assert.equal(res.status, 200);
  return res.json();
}

test('two players: login, matchmaking, moves, resign, rating update, leaderboard', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'cp-test-'));
  const store = new Store(dir);
  const server = createServer({ store });
  await new Promise((resolve) => server.httpServer.listen(0, resolve));
  const { port } = server.httpServer.address();
  const base = `http://127.0.0.1:${port}`;
  const sockets = [];
  try {
    const alice = await login(base, 'Alice');
    const bob = await login(base, 'Bob');
    assert.equal(alice.rating, 1200);
    assert.ok(alice.token);

    const sA = ioClient(base, { auth: { token: alice.token }, transports: ['websocket'] });
    const sB = ioClient(base, { auth: { token: bob.token }, transports: ['websocket'] });
    sockets.push(sA, sB);
    await Promise.all([waitFor(sA, 'connect'), waitFor(sB, 'connect')]);

    const pA = waitFor(sA, 'game_start');
    const pB = waitFor(sB, 'game_start');
    sA.emit('find_game', { tcKey: 'blitz5' });
    sB.emit('find_game', { tcKey: 'blitz5' });
    const [gA, gB] = await Promise.all([pA, pB]);
    assert.equal(gA.gameId, gB.gameId);
    assert.notEqual(gA.color, gB.color);
    const white = gA.color === 'w' ? sA : sB;
    const black = gA.color === 'w' ? sB : sA;

    const moveP = waitFor(sA, 'move');
    white.emit('make_move', { from: 'e2', to: 'e4' });
    const mv = await moveP;
    assert.equal(mv.turn, 'b');
    assert.ok(mv.moves[0].san);

    const badP = waitFor(white, 'move_error');
    white.emit('make_move', { from: 'd2', to: 'd4' });
    const bad = await badP;
    assert.equal(bad.error, 'not_your_turn');

    const overP = waitFor(sA, 'game_over');
    const overP2 = waitFor(sB, 'game_over');
    black.emit('resign');
    const [overA, overB] = await Promise.all([overP, overP2]);
    assert.equal(overA.status, 'white');
    assert.equal(overA.reason, 'resign');
    assert.ok(overA.ratings && overA.ratings.white.after > 1200);
    assert.ok(overB.ratings.black.after < 1200);
    assert.equal(overA.ratings.white.delta + overA.ratings.black.delta, 0);

    const lb = await (await fetch(`${base}/api/leaderboard`)).json();
    assert.equal(lb.players.length, 2);
    assert.equal(lb.players[0].rating, overA.ratings.white.after);

    const winnerName = gA.color === 'w' ? 'Alice' : 'Bob';
    const loserName = winnerName === 'Alice' ? 'Bob' : 'Alice';
    const prof = await (await fetch(`${base}/api/profile/${winnerName}`)).json();
    assert.equal(prof.games, 1);
    assert.equal(prof.wins, 1);
    assert.equal(prof.points, 10);
    assert.equal(prof.token, undefined);
    const profLoser = await (await fetch(`${base}/api/profile/${loserName}`)).json();
    assert.equal(profLoser.losses, 1);
    assert.equal(profLoser.points, 2);
  } finally {
    for (const s of sockets) s.disconnect();
    await new Promise((resolve) => server.close(resolve));
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('login rejects bad names and chat/emoji is relayed', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'cp-test-'));
  const store = new Store(dir);
  const server = createServer({ store });
  await new Promise((resolve) => server.httpServer.listen(0, resolve));
  const { port } = server.httpServer.address();
  const base = `http://127.0.0.1:${port}`;
  const sockets = [];
  try {
    const bad = await fetch(`${base}/api/login`, {
      method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ name: 'x' }),
    });
    assert.equal(bad.status, 400);

    const p1 = await login(base, 'Ravi');
    const p2 = await login(base, 'Mina');
    const s1 = ioClient(base, { auth: { token: p1.token }, transports: ['websocket'] });
    const s2 = ioClient(base, { auth: { token: p2.token }, transports: ['websocket'] });
    sockets.push(s1, s2);
    await Promise.all([waitFor(s1, 'connect'), waitFor(s2, 'connect')]);
    const start2 = waitFor(s2, 'game_start');
    s1.emit('find_game', { tcKey: 'bullet1' });
    s2.emit('find_game', { tcKey: 'bullet1' });
    await start2;
    const chatP = waitFor(s2, 'chat');
    s1.emit('chat', { text: '👍' });
    const msg = await chatP;
    assert.equal(msg.text, '👍');
  } finally {
    for (const s of sockets) s.disconnect();
    await new Promise((resolve) => server.close(resolve));
    fs.rmSync(dir, { recursive: true, force: true });
  }
});
