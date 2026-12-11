# Here We Meet (HWM)

Retro-kawaii social community site and real-time multiplayer Game Plaza built with **Node 22+**, **Express**, built-in **`node:sqlite`**, and **WebSockets (`ws`)**, with a static mobile-first front-end in `public/`.

## Requirements

- **Node.js >= 22.5** (required for built-in `node:sqlite`)
- npm

## Run Locally

```bash
npm install
npm start
```

Open `http://localhost:3000`.

### Scripts

- `npm start` — start `server.js` (serves API, WebSocket `/ws`, `/uploads`, and `public/`)
- `npm test` — run the full `node --test` integration & unit suite (`test/*.test.js`)
- `npm run stickers` — process raw artwork from `assets-source/` and `public/assets/original/stikers/` into 256×256 transparent PNGs in `public/assets/stickers/`, `public/assets/web/stickers/`, and `public/assets/chess/pieces/`, and update `public/assets/web/manifest.json`

## Features

### Social Platform & Customization
- **Personal Profiles & Guestbook (`#my-space`, `#user/<name>`):** Each user's profile page adopts their saved theme colours and mode, bio, avatar, best game scores, and guestbook.
- **Calm Blue & Per-User Themes (`public/theme.js`):** Default pastel Calm Blue CSS-variable palette (`--bg`, `--surface`, `--text`, `--accent`, `--accent-soft`, `--border`) with WCAG AA contrast checks, optional **Deep Navy** night mode, 9 preset palettes + custom accent colour picker, and pre-paint `window.__HWM_THEME__` injection (no flash).
- **Real-Time Friends Panel & Online Presence:** Desktop sidebar and mobile slide-over drawer (`Friends`, `Req`, `Block` tabs, search filter, live WebSocket online indicator, quick Message / Profile / Room Invite buttons).
- **Profile Photo Upload (`/api/me/avatar`):** Client-side 256×256 square cropper with zoom/pan preview; server validates PNG/JPG/WEBP magic bytes (max 2 MB), saves with a random filename under `UPLOADS_DIR`, deletes old uploaded photos when replaced, and shows avatars across posts, comments, friends, rooms, chat, and board tokens.
- **Journal / Diary (`#diary`) & Gallery (`#gallery`):** Save daily entries with transparent PNG sticker attachments.
- **Community & Direct Messages (`#community`, `#messages`):** Posts, likes, comments, real-time 1:1 DMs, and reporting/blocking.

### Game Plaza (8 Real-Time Multiplayer Games)
- **Chess Room (`chess`):** Server-authoritative 2-player chess (`chess.js`) supporting legal move validation, castling, en passant, promotion, check/checkmate/stalemate/repetition/insufficient material, resign, draw offer/accept/decline, colour-swap rematch, optional clocks (`Off`, `5m`, `10m`), read-only spectators, reconnect state restore, tap-to-move + drag UI, switchable **Pink** / **Classic** board skins, and **Kawaii Stickers** / **Classic** piece sets configured in `public/chess-pieces.config.js`.
- **Strawberry Seasons (`strawberry-seasons`):** 2–4 player village board game built from the supplied artwork pack (`public/assets/strawberry-seasons/`): 119-tile village map across 5 rings and striped bridges (`board.json`), global Season Clock (Spring, Summer, Autumn, Winter), boosted season rings, 4 season event decks + Strawberry deck with 3D card flip, Milestones (Graduate, Traveler, Homeowner, Friend Circle), Winter scoring, room chat, read-only spectators, and rematch.
- **More Rooms:** Jigsaw Puzzle (`jigsaw`), Coloring Room (`coloring`), Memory Match (`memory`), Find the Difference (`difference`), Quiz Room (`quiz`), and Crossword Puzzle (`crossword`).

### Scoreboard & Achievements
- Earned badges persist in SQLite (`achievements` table) and appear on `#achievements` and `#gaming-profile/<name>`:
  - `first-room` — Room host
  - `first-win` — First victory
  - `puzzle-fan` — Puzzle fan (3+ finished games)
  - `social-player` — Social player
  - `chess-win` — Chess champion (Chess Room win)
  - `strawberry-seasons-win` — Village champion (Strawberry Seasons win)

## Security & WebSocket Hardening

- **Passwords & Sessions:** Passwords hashed with per-user salt via `crypto.scryptSync`; session tokens stored as HMAC-SHA256 hashes in SQLite (`HttpOnly; SameSite=Lax; Path=/`, adding `Secure` when `NODE_ENV=production`).
- **Parameterized Queries & Input Escaping:** All SQLite statements use prepared `?` placeholders; rendered user content is escaped client-side.
- **Rate Limiting:** Auth endpoints (`POST /api/register`, `POST /api/login`) enforce per-IP rate limits (`429 Retry-After`).
- **WebSocket Reliability & Origin Checks:** Validates `Origin` against `Host` / `X-Forwarded-Host` (normalized port stripping) and optional `ALLOWED_ORIGINS`; bounds payload size (`64 KB`); maintains a 15-second reconnect grace window and automatically rejoins rooms and restores room chat and active game state.

## Hosting & Database Migrations

### Environment Variables
| Variable | Default | Purpose |
| --- | --- | --- |
| `PORT` | `3000` | HTTP/WebSocket listen port |
| `IP` / `HOST` | unset (all interfaces) | Bind IP/host address (set as required by your host, e.g. Alwaysdata) |
| `DATABASE_PATH` | `./hwm.db` | Persistent path for the SQLite database file |
| `UPLOADS_DIR` | `<dirname(DATABASE_PATH)>/uploads` | Persistent directory for user-uploaded avatar photos |
| `SESSION_SECRET` | unset (SHA-256 fallback) | Recommended random secret used for HMAC-hashing session tokens |
| `ALLOWED_ORIGINS` | unset (same-host allowed) | Comma-separated list of allowed WebSocket origins behind reverse proxies or custom domains |
| `NODE_ENV` | unset | Set to `production` behind HTTPS so session cookies include `Secure` |
| `KO_FI_URL` | `https://ko-fi.com/rimirym` | Public Ko-fi support page |
| `KO_FI_VERIFICATION_TOKEN` | unset | Secret from Ko-fi webhook settings; required to activate supporter memberships |
| `DEVELOPER_NAMES` | `rimirym` | Comma-separated account names that receive the Developer badge |

### Migrations
All database schema updates run **non-destructively on startup** in `server.js`:
- Legacy `users` rows are preserved while safely adding missing `theme_color`, `theme_mode`, and `theme_preset` columns (`ALTER TABLE users ADD COLUMN ...`).
- New tables (such as `diary`) use `CREATE TABLE IF NOT EXISTS`.
- Ensure the directory containing `DATABASE_PATH` and `UPLOADS_DIR` sits on persistent writable storage before deploying.

### Ko-fi Support and Membership Badges
- Configure `KO_FI_URL` and `KO_FI_VERIFICATION_TOKEN` in the host environment.
- In Ko-fi webhook settings, send events to `https://your-domain/api/kofi/webhook`.
- Ask supporters to include `HWM:TheirAccountName` in the payment message so Ko-fi events can activate the matching account badge.
