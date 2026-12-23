import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { DEFAULT_RATING } from './rating.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const DEFAULT_DIR = process.env.CHESSPRIZE_DATA_DIR || path.join(__dirname, '..', 'data');

function emptyDb() {
  return { players: {}, games: [] };
}

export function nameKey(name) {
  return String(name).trim().toLowerCase();
}

export class Store {
  constructor(dir = DEFAULT_DIR) {
    this.dir = dir;
    this.file = path.join(dir, 'db.json');
    this.db = emptyDb();
    this.load();
  }

  load() {
    try {
      if (fs.existsSync(this.file)) {
        const parsed = JSON.parse(fs.readFileSync(this.file, 'utf8'));
        if (parsed && typeof parsed === 'object') this.db = parsed;
      }
    } catch (err) {
      console.error('store: load failed, starting fresh:', err.message);
      this.db = emptyDb();
    }
    if (!this.db.players) this.db.players = {};
    if (!this.db.games) this.db.games = [];
  }

  save() {
    fs.mkdirSync(this.dir, { recursive: true });
    const tmp = `${this.file}.tmp`;
    fs.writeFileSync(tmp, JSON.stringify(this.db, null, 2));
    fs.renameSync(tmp, this.file);
  }

  getPlayer(name) {
    if (!name) return null;
    return this.db.players[nameKey(name)] || null;
  }

  getPlayerByToken(token) {
    if (!token) return null;
    return Object.values(this.db.players).find((p) => p.token === token) || null;
  }

  login(name) {
    const key = nameKey(name);
    let p = this.db.players[key];
    if (!p) {
      p = {
        name: String(name).trim(),
        rating: DEFAULT_RATING.rating,
        rd: DEFAULT_RATING.rd,
        vol: DEFAULT_RATING.vol,
        points: 0,
        games: 0,
        wins: 0,
        draws: 0,
        losses: 0,
        token: crypto.randomUUID(),
        createdAt: Date.now(),
      };
      this.db.players[key] = p;
      this.save();
    }
    return p;
  }

  // outcome: 'win' | 'draw' | 'loss'. Free points only (no cash value).
  applyResult(player, outcome) {
    player.games = (player.games || 0) + 1;
    if (outcome === 'win') {
      player.wins = (player.wins || 0) + 1;
      player.points = (player.points || 0) + 10;
    } else if (outcome === 'draw') {
      player.draws = (player.draws || 0) + 1;
      player.points = (player.points || 0) + 5;
    } else {
      player.losses = (player.losses || 0) + 1;
      player.points = (player.points || 0) + 2;
    }
  }

  leaderboard(limit = 50) {
    return Object.values(this.db.players)
      .sort((a, b) => b.rating - a.rating || b.points - a.points || a.name.localeCompare(b.name))
      .slice(0, limit)
      .map((p) => ({
        name: p.name,
        rating: Math.round(p.rating),
        points: p.points || 0,
        games: p.games || 0,
        wins: p.wins || 0,
        draws: p.draws || 0,
        losses: p.losses || 0,
      }));
  }

  addGame(record) {
    this.db.games.push(record);
    if (this.db.games.length > 500) this.db.games = this.db.games.slice(-500);
    this.save();
  }

  publicPlayer(p) {
    return {
      name: p.name,
      rating: Math.round(p.rating),
      rd: Math.round(p.rd),
      points: p.points || 0,
      games: p.games || 0,
      wins: p.wins || 0,
      draws: p.draws || 0,
      losses: p.losses || 0,
      token: p.token,
    };
  }
}
