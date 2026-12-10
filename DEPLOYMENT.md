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
- Keep `DATABASE_PATH` pointed at the same persistent file across deployments. If `DATABASE_PATH` is unset, startup may detect an existing `data/hwm.db` or `hwm.db` under the application directory.
- Existing session cookies created before `SESSION_SECRET` was configured remain compatible; startup converts matching legacy session rows when they are next used.
- For multiple server instances, a shared real-time service and shared database are required; this build is designed for a single instance.
- Profile photo uploads (`UPLOADS_DIR`, defaulting to `<dirname(DATABASE_PATH)>/uploads`) also require persistent storage so uploaded avatars survive restarts. Existing original assets are preserved under `public/assets/original/`.

## Alwaysdata setup

1. Upload or clone the `hwm/` folder into your Alwaysdata account (for example, `~/hwm`).
2. In the Alwaysdata admin panel under **Environment > Node.js** (or site settings), select **Node.js 22** or **24** (required for `node:sqlite`).
3. Via SSH in `~/hwm`, install production dependencies with `npm ci --omit=dev`.
4. Under **Web > Sites**, add or edit a site of type **Node.js**, set the working directory to `~/hwm`, command to `node server.js`, and environment variables:
   - `NODE_ENV=production`
   - `DATABASE_PATH=/home/<account>/hwm/data/hwm.db` (created automatically on startup)
5. Enable **Force HTTPS** on the site so `Secure` session cookies work properly. `server.js` automatically binds to `IP`/`HOST` and `PORT` from the environment and sends 30s WebSocket pings behind the reverse proxy.
