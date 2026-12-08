# Removed Files and Symbols (Old Board Game)

Replaced the old "Kawaii Path" / reference life-board game before rebuilding **Strawberry Seasons** from the supplied artwork pack.

## Files Removed
- `test/kawaii-path.test.js` - automated integration test for the old Kawaii Path board game
- `assets-source/life-board-reference.jpeg` - old life-board reference image

## Symbols and Code Removed

### `server.js`
- `ACHIEVEMENTS` entry `path-win` ("Kawaii traveler", "Win a Kawaii Path board race.")
- `GAMES.path` ("Kawaii Path")
- `pathTimers`
- `PATH_TILES`
- `PATH_COLORS`
- `advancePathTurn`
- `finishPathGame`
- `rollKawaiiPath`
- `startPathTimer`
- `r.game === "path"` start branch and `game-action` handler
- `clearRoomExtras` reference to `pathTimers`
- All emoji strings in `server.js`

### `public/app.js`
- `GAME_INFO.path`
- `KP_ZONES`
- `kpCoords`
- `path()`
- `pathClockTick`
- `room.game === "path"` settings branch in `renderPreStart()`
- `begin()` dispatch entry `path`
- Emoji strings stripped across `public/app.js` (replaced with plain text, CSS indicators, and site sticker images)

### `public/index.html`
- `.kp-wrap`, `.kp-hud`, `.kp-players`, `.kp-pcard`, `.kp-pcard.turn`, `.kp-pmeta`, `.kp-controls`, `.kp-roll-btn`, `.kp-dice`, `.kp-board-box`, `.kp-tok`, `@keyframes kpBob`, `.kp-log`
- Home `.plaza` card `<a href="#game-plaza/path">...Kawaii Path...</a>`
- Home section "Kawaii Path & Plaza highlights"
- Mentions of Kawaii Path in `Latest announcements` and `S["game-plaza"]`

### `README.md` and `test/plaza-dm-allgames.test.js`
- References to Kawaii Path and `path-win`
- Old asset path / test assertions replaced with Strawberry Seasons
