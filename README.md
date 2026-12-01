# Here We Meet (HWM)

A retro-kawaii social community with personal pages, friends, posts, messaging and shared game rooms.

## Requirements

- Node.js **22.5 or newer** (the server uses built-in `node:sqlite`).
- A host that supports persistent Node processes and WebSockets.
- Persistent disk storage for SQLite data.

## Run locally

```bash
npm install
npm start
```

Open `http://localhost:3000`. The server uses `PORT` when supplied and stores its SQLite database in `hwm.db` by default.

To place the database on a persistent mounted volume, set `DATABASE_PATH`, for example:

```bash
DATABASE_PATH=/var/data/hwm.db npm start
```

## What's included

### Social platform
- Account registration/login, hashed passwords and cookie sessions.
- Custom profile avatar, bio, background and color.
- Community posts, likes and comments.
- Friend requests, blocking and reports.
- Guestbooks and private real-time messages.

### Game Plaza
- Public/private rooms, room codes, invites, player list, ready status and room chat.
- Multiplayer Jigsaw Puzzle with 12, 24, 48 and 100 pieces.
- Collaborative Coloring Room with shared strokes.
- Memory Match, Find the Difference, Crossword mini-puzzle and Quiz Room.
- Shared game-state updates, score history, gaming profiles and achievement badges.

### Phase 5 hardening
- Responsive layout improvements and accessible focus/disabled states.
- Security response headers, WebSocket same-origin validation and bounded request/message sizes.
- Health endpoint at `/health`.
- Graceful server shutdown and configurable SQLite database path.

## Hosting checklist\n\nA `render.yaml` blueprint and `Dockerfile` are included as deployment starting points. A persistent disk is required for the SQLite database; check your host’s current pricing and disk availability before deploying.

1. Choose a Node host with Node 22.5+, WebSocket support and a persistent disk.
2. Set the build/start command to `npm install` / `npm start`.
3. Set `DATABASE_PATH` to a file inside the mounted persistent disk.
4. Set `NODE_ENV=production` so session cookies use the `Secure` flag behind HTTPS.
5. Use one running server instance for now: game rooms and WebSocket presence are held in memory, while accounts/posts/scores are stored in SQLite.
6. After deployment, open `/health` and test registration, login, two-browser multiplayer, messaging and restart persistence.

## Important deployment notes

- Do **not** deploy this as a static-only site (for example, a static Pages project). It needs the Node server and WebSockets.
- Do **not** use an ephemeral filesystem for `hwm.db`; user accounts and community data would be lost when the host replaces the instance.
- Live game rooms, online presence and active room state reset when the server restarts. Persisted user accounts, posts, messages, scores and achievements remain in SQLite.
- For multiple server instances, a shared real-time service and shared database are required; this build is designed for a single instance.
- Uploaded user photos and a full moderation dashboard are not implemented in this build. Existing original assets are preserved under `public/assets/original/`.
