const test = require("node:test");
const assert = require("node:assert/strict");
const { spawn } = require("node:child_process");
const path = require("node:path");
const fs = require("node:fs");
const os = require("node:os");
const WebSocket = require("ws");
const cfg = require("../public/chess-pieces.config.js");

const root = path.resolve(__dirname, "..");

function startServer(port) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), `hwm-ch-${port}-`));
  const dbPath = path.join(dir, "hwm.db");
  const child = spawn(process.execPath, [path.join(root, "server.js")], {
    env: { ...process.env, PORT: String(port), IP: "127.0.0.1", DATABASE_PATH: dbPath },
    stdio: ["ignore", "pipe", "pipe"],
  });
  let out = "", err = "";
  child.stdout.on("data", (d) => (out += d.toString()));
  child.stderr.on("data", (d) => (err += d.toString()));
  return {
    port,
    async ready() {
      for (let i = 0; i < 150; i++) {
        if (out.includes(`127.0.0.1:${port}`)) return;
        await new Promise((r) => setTimeout(r, 100));
      }
      throw new Error("Server failed to start: " + out + err);
    },
    stop() {
      child.kill();
      setTimeout(() => fs.rmSync(dir, { recursive: true, force: true }), 300).unref();
    },
  };
}

async function reg(port, name) {
  const r = await fetch(`http://127.0.0.1:${port}/api/register`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ name, pass: "secret12" }),
  });
  assert.equal(r.status, 200);
  return r.headers.get("set-cookie").split(";")[0];
}

function connectWs(port, cookie) {
  return new Promise((resolve, reject) => {
    const ws = new WebSocket(`ws://127.0.0.1:${port}/ws`, {
      headers: { Cookie: cookie, Origin: `http://127.0.0.1:${port}` },
    });
    const queue = [], waiters = [];
    ws.on("message", (raw) => {
      const m = JSON.parse(raw);
      const i = waiters.findIndex((w) => w.pred(m));
      if (i >= 0) {
        const [w] = waiters.splice(i, 1);
        clearTimeout(w.t);
        w.resolve(m);
        return;
      }
      queue.push(m);
    });
    ws.nextMsg = (pred, ms = 3000) => {
      const i = queue.findIndex(pred);
      if (i >= 0) return Promise.resolve(queue.splice(i, 1)[0]);
      return new Promise((res, rej) => {
        const t = setTimeout(() => rej(new Error("WS timeout")), ms);
        waiters.push({ pred, resolve: res, t });
      });
    };
    ws.once("open", () => resolve(ws));
    ws.once("error", reject);
  });
}

test("chess piece config exposes kawaii stickers, classic pieces, and both board skins", () => {
  const codes = ["wP", "wR", "wN", "wB", "wQ", "wK", "bP", "bR", "bN", "bB", "bQ", "bK"];
  for (const c of codes) {
    assert(cfg.PIECE_SETS.kawaii.pieces[c].src.endsWith(`${c}.png`));
    assert(cfg.PIECE_SETS.classic.pieces[c].glyph);
  }
  assert(cfg.BOARD_SKINS.pink && cfg.BOARD_SKINS.classic);
});

test("real-time 2-player chess with spectator, checkmate, reconnect, draw, and colour-swap rematch", async (t) => {
  const srv = startServer(3225);
  t.after(() => srv.stop());
  await srv.ready();

  const cA = await reg(srv.port, "alice_ch");
  const cB = await reg(srv.port, "bob_ch");
  const cS = await reg(srv.port, "spec_ch");

  const wsA = await connectWs(srv.port, cA);
  const wsB = await connectWs(srv.port, cB);
  const wsS = await connectWs(srv.port, cS);

  wsA.send(JSON.stringify({ t: "create", name: "ChessClub", game: "chess", pub: true }));
  const jA = await wsA.nextMsg((m) => m.t === "joined");
  const rid = jA.room.id;

  // Cannot start with 1 player
  wsA.send(JSON.stringify({ t: "start", clock: 300 }));
  assert.match((await wsA.nextMsg((m) => m.t === "err")).text, /2 players/i);

  wsB.send(JSON.stringify({ t: "join", id: rid }));
  await wsB.nextMsg((m) => m.t === "joined");
  wsS.send(JSON.stringify({ t: "join", id: rid }));
  await wsS.nextMsg((m) => m.t === "joined");

  wsA.send(JSON.stringify({ t: "start", clock: 300 }));
  const stA = await wsA.nextMsg((m) => m.t === "start");
  const stB = await wsB.nextMsg((m) => m.t === "start");
  const stS = await wsS.nextMsg((m) => m.t === "start");
  assert.equal(stA.state.turn, "w");
  assert.equal(stB.state.clockSec, 300);
  assert.equal(stS.state.whiteName, "alice_ch");

  // Spectator is read-only
  wsS.send(JSON.stringify({ t: "game-action", action: "move", from: "e2", to: "e4" }));
  assert.match((await wsS.nextMsg((m) => m.t === "err")).text, /spectators/i);

  // Illegal move rejected
  wsA.send(JSON.stringify({ t: "game-action", action: "move", from: "e2", to: "e5" }));
  assert.match((await wsA.nextMsg((m) => m.t === "err")).text, /illegal/i);

  // Fool's mate: 1. f3 e5 2. g4 Qh4#
  const play = async (ws, from, to) => {
    ws.send(JSON.stringify({ t: "game-action", action: "move", from, to }));
    const [uA, uB] = await Promise.all([
      wsA.nextMsg((m) => m.t === "game-update" && m.state.lastMove?.to === to),
      wsB.nextMsg((m) => m.t === "game-update" && m.state.lastMove?.to === to),
    ]);
    return { uA, uB };
  };
  await play(wsA, "f2", "f3");
  await play(wsB, "e7", "e5");
  await play(wsA, "g2", "g4");
  const { uB: mate } = await play(wsB, "d8", "h4");

  assert.equal(mate.state.finished, true);
  assert.equal(mate.state.winner, "b");
  assert.equal(mate.state.reason, "checkmate");
  assert.equal(mate.state.inCheck, true);

  // Verify chess-win achievement recorded for Bob
  const gp = await (await fetch(`http://127.0.0.1:${srv.port}/api/gaming-profile/bob_ch`, { headers: { Cookie: cB } })).json();
  assert(gp.achievements.some((a) => a.key === "chess-win"));

  // Reconnect restores finished game state
  wsB.close();
  await new Promise((r) => setTimeout(r, 80));
  const wsB2 = await connectWs(srv.port, cB);
  wsB2.send(JSON.stringify({ t: "join", id: rid }));
  const rejoinedB = await wsB2.nextMsg((m) => m.t === "joined");
  assert.equal(rejoinedB.state.reason, "checkmate");

  // Rematch swaps White & Black
  wsA.send(JSON.stringify({ t: "game-action", action: "rematch" }));
  await wsB2.nextMsg((m) => m.t === "game-update");
  wsB2.send(JSON.stringify({ t: "game-action", action: "rematch" }));
  const swapA = await wsA.nextMsg((m) => m.t === "game-update" && !m.state.finished);
  assert.equal(swapA.state.whiteName, "bob_ch");
  assert.equal(swapA.state.blackName, "alice_ch");

  // Offer & accept draw
  wsB2.send(JSON.stringify({ t: "game-action", action: "offer-draw" }));
  await wsA.nextMsg((m) => m.t === "game-update" && m.state.drawOffer === "w");
  wsA.send(JSON.stringify({ t: "game-action", action: "accept-draw" }));
  const drawn = await wsB2.nextMsg((m) => m.t === "game-update" && m.state.finished);
  assert.equal(drawn.state.winner, "draw");
  assert.equal(drawn.state.reason, "agreement");

  wsA.close();
  wsB2.close();
  wsS.close();
});
