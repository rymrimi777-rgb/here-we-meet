# Here We Meet (HWM)

A retro-kawaii social community with personal pages, friends, posts, messaging and shared game rooms.

## Requirements

- Node.js **22.5 or newer** (the server uses built-in `node:sqlite`).
- A host that supports persistent Node processes and WebSockets.
- Persistent disk storage for SQLite data.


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


