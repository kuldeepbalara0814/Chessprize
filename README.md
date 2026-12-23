# ChessPrize

Free online chess — play 2-player matches on your phone/laptop, fall back to a bot when nobody is online, get a Glicko-2 rating, climb the leaderboard, and read the rules in **English or Hinglish**. Own theme and own rules — not a copy of any other site's look.

## What is in this test build (MVP)

- 2-player live online chess (Socket.IO rooms, matchmaking by time control)
- Time controls: Bullet 1+0, Blitz 3+2, Blitz 5+0, Rapid 10+0, Rapid 15+10 (server-authoritative clocks)
- Bot fallback / practice: Easy, Medium, Hard — bot games are **unrated**
- Bot is offered if no opponent is found within 15 seconds
- Glicko-2 rating (start 1200, RD 350), free points (win +10, draw +5, loss +2)
- Leaderboard, black/white, draw offers, resign, promotion picker
- Text chat + quick emoji, profanity filter, rate limit
- Disconnect handling: clock keeps running, reconnect window, abandonment loss, both-gone abort
- Rules & Guide page with English / Hinglish toggle (no Devanagari)
- Custom indigo/amber theme reviewed on mobile, PWA-ready layout

## Run locally

```bash
npm install
npm run build     # bundles public/js/app.js -> public/dist/app.js
npm start         # http://localhost:3000
```

Data (players, ratings, game history) is stored in `data/db.json` on the server.

## Tests

```bash
npm test
```

Covers Glicko-2 math, bot engine, game clocks/checkmate/draws, and a full 2-socket online match (login, matchmaking, moves, resign, rating update, leaderboard, chat).

## Deploy (free test link on Render)

1. Push this repo to GitHub (`kuldeepbalara0814/Chessprize`).
2. On render.com → New → Web Service → connect the repo.
3. Build command: `npm install && npm run build` — Start command: `npm start`.
4. `render.yaml` is included, so Render can read these automatically.
5. Test URL will look like `https://chessprize.onrender.com`. Later connect `chessprize.in`.

Note: Render's free filesystem is ephemeral — `data/db.json` resets on redeploy/sleep. That's fine for testing; move to Postgres before real users.

### GitHub Pages (static demo only)

GitHub Pages serves static files only — it cannot run the Node/Socket.IO server, so online 2-player matches need a server host. The `gh-pages` branch carries a static demo build (Bot practice + rules work fully; Online card shows a notice). URL: `https://kuldeepbalara0814.github.io/Chessprize/`

## Push from Termux / GitHub

Repo: `https://github.com/kuldeepbalara0814/Chessprize.git`

**SSH (if your Termux SSH key is added to GitHub):**
```bash
git remote add origin git@github.com:kuldeepbalara0814/Chessprize.git
git push -u origin main
```

**HTTPS with a Personal Access Token (PAT):**
```bash
git remote add origin https://<TOKEN>@github.com/kuldeepbalara0814/Chessprize.git
git push -u origin main
```

Or `gh auth login` once, then `git push -u origin main`.

## Folder map

```
src/server.js        Express + Socket.IO server (matchmaking, rooms, clocks, ratings)
src/game.js          Server-authoritative game state (chess.js rules + clocks)
src/rating.js        Glicko-2 rating updates
src/store.js         JSON file store (players, games, leaderboard)
src/engine.js        Bot engine (alpha-beta + material eval), shared with the browser
src/timecontrols.js  Time control presets + clock formatting
public/js/app.js     Frontend app (views, socket wiring, bot game)
public/js/board.js   Board rendering
public/js/i18n.js    UI strings: English + Hinglish
public/js/rules.js   Rules content: English + Hinglish
public/css/style.css Own theme (indigo/lavender board, amber accent)
tests/               node:test unit + integration tests
```

## Hinglish

- Login: apna naam daalo (koi password nahi — test build).
- **Play Online**: time control chuno → opponent dhoondo. 15 second me na mile to "Bot se khelo (unrated)" ya "Phir search karo".
- **Play a Bot**: Easy/Medium/Hard — practice, rating nahi badalti.
- Board par piece click karke chal do; pawn last rank par pahunche to Queen/Rook/Bishop/Knight chuno.
- Side panel me moves, chat + emoji, draw offer, resign.
- Rules tab me English / Hinglish switch.
- Rating change = Glicko-2; draw par table me ½–½ par rating alag badalti hai.

## Legal note

This build has **no cash entry fees, no cash prizes and no withdrawals**. Points are free, cannot be bought and cannot be converted to money (India: PROG Act 2025 bans paid-entry "online money games"). Subscriptions and sponsored/free-entry prizes will be added later only after legal review.

## Roadmap (next)

- Phase 2: subscriptions (Gold/Platinum/Diamond via Razorpay), full Game Review with Stockfish labels
- Phase 3: Arena + Swiss tournaments, anti-cheat v1
- Phase 4: voice chat (WebRTC), clubs/friends, Android app (TWA) on Play Store
- Phase 5: variants (Chess960, King of the Hill, Atomic, Three-check), ads, scaling
