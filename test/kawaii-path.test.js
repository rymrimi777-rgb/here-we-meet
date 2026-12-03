const test = require("node:test");
const assert = require("node:assert/strict");
const { spawn } = require("node:child_process");
const path = require("node:path");
const fs = require("node:fs");
const os = require("node:os");
const WebSocket = require("ws");

const root = path.resolve(__dirname, "..");

function startServer(port) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), `hwm-kp-${port}-`));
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
      for (let i = 0; i < 50; i++) {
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

test("Kawaii Path supports 2-4 players, read-only spectators, room chat, reconnect, scoring & rematch", async () => {
  const srv = startServer(3155);
  await srv.ready();
  try {
    const cookies = {};
    for (const name of ["alice", "bob", "carol", "dave", "eve"]) {
      cookies[name] = await reg(srv.port, name);
    }
    const sockets = {};
    for (const name of ["alice", "bob", "carol", "dave", "eve"]) {
      sockets[name] = await connectWs(srv.port, cookies[name]);
    }

    // Create Kawaii Path room and join 4 players + 1 spectator
    sockets.alice.send(JSON.stringify({ t: "create", name: "Path Party", game: "path", pub: true }));
    const created = await sockets.alice.nextMsg((m) => m.t === "joined");
    const roomId = created.room.id;

    for (const name of ["bob", "carol", "dave", "eve"]) {
      sockets[name].send(JSON.stringify({ t: "join", id: roomId }));
      await sockets[name].nextMsg((m) => m.t === "joined");
    }

    // Cannot start with 1 player? Host already has 5 here -> Start Kawaii Path
    sockets.alice.send(JSON.stringify({ t: "start", turnSec: 25 }));
    const startMsgs = await Promise.all(Object.values(sockets).map((w) => w.nextMsg((m) => m.t === "start")));
    let state = startMsgs[0].state;

    // Verify 4 racers, zones, and required special tiles exist
    assert.equal(state.players.length, 4);
    assert.deepEqual(state.players.map((p) => p.name), ["alice", "bob", "carol", "dave"]);
    assert.equal(state.tiles.length, 32);
    const zones = new Set(state.tiles.map((t) => t.zone));
    for (const z of ["park", "cafe", "strawberry", "bus"]) assert(zones.has(z));
    const kinds = new Set(state.tiles.map((t) => t.kind));
    for (const k of ["plus", "minus", "extra", "skip", "rainbow", "disco", "finish"]) assert(kinds.has(k));

    // Spectator eve cannot roll
    sockets.eve.send(JSON.stringify({ t: "game-action", action: "roll" }));
    const specErr = await sockets.eve.nextMsg((m) => m.t === "err");
    assert.match(specErr.text, /Spectators are read-only/);

    // Out-of-turn player bob cannot roll
    sockets.bob.send(JSON.stringify({ t: "game-action", action: "roll" }));
    const turnErr = await sockets.bob.nextMsg((m) => m.t === "err");
    assert.match(turnErr.text, /Not your turn/);

    // Room chat works mid-race
    sockets.alice.send(JSON.stringify({ t: "chat", text: "Good luck everyone!" }));
    const bobChat = await sockets.bob.nextMsg((m) => m.t === "chat");
    const eveChat = await sockets.eve.nextMsg((m) => m.t === "chat");
    assert.equal(bobChat.text, "Good luck everyone!");
    assert.equal(eveChat.text, "Good luck everyone!");

    // Play a couple turns, then test reconnect mid-race
    for (let step = 0; step < 3 && !state.finished; step++) {
      const curName = state.players[state.turnIdx].name;
      sockets[curName].send(JSON.stringify({ t: "game-action", action: "roll" }));
      const upds = await Promise.all(Object.values(sockets).map((w) => w.nextMsg((m) => m.t === "game-update")));
      state = upds[0].state;
    }

    // Reconnect bob and verify state is restored
    sockets.bob.close();
    sockets.bob = await connectWs(srv.port, cookies.bob);
    sockets.bob.send(JSON.stringify({ t: "join", id: roomId }));
    const bobRejoin = await sockets.bob.nextMsg((m) => m.t === "joined");
    assert(bobRejoin.state && bobRejoin.state.tiles.length === 32);
    assert(bobRejoin.chat.some((c) => c.text === "Good luck everyone!"));

    // Roll until first finisher reaches Dreamy Town (tile 31)
    let guard = 0;
    while (!state.finished && guard < 150) {
      guard++;
      const curName = state.players[state.turnIdx].name;
      sockets[curName].send(JSON.stringify({ t: "game-action", action: "roll" }));
      const upds = await Promise.all(Object.values(sockets).map((w) => w.nextMsg((m) => m.t === "game-update")));
      state = upds[0].state;
    }

    assert.equal(state.finished, true, "Race should finish within 150 rolls");
    assert(state.firstFinisher, "First finisher recorded");
    assert(state.winner && state.winnerId, "Winner determined");
    const finisher = state.players.find((p) => p.id === state.firstFinisher);
    assert.equal(finisher.pos, 31);
    const maxScore = Math.max(...state.players.map((p) => p.score));
    const winnerObj = state.players.find((p) => p.id === state.winnerId);
    assert.equal(winnerObj.score, maxScore);

    // Check scores and path-win achievement persisted
    const gpRes = await fetch(`http://127.0.0.1:${srv.port}/api/gaming-profile/${encodeURIComponent(state.winner)}`, {
      headers: { Cookie: cookies[state.winner] },
    });
    assert.equal(gpRes.status, 200);
    const gp = await gpRes.json();
    assert(gp.scores.some((s) => s.game === "path"));
    assert(gp.achievements.some((a) => a.key === "path-win"));

    // Rematch resets board cleanly and rotates starting player
    const prevFirst = state.players[0].name;
    for (const name of ["alice", "bob", "carol", "dave"]) {
      sockets[name].send(JSON.stringify({ t: "game-action", action: "rematch" }));
    }
    const remMsgs = [];
    for (let i = 0; i < 4; i++) {
      remMsgs.push(await sockets.alice.nextMsg((m) => m.t === "game-update"));
    }
    const remState = remMsgs.at(-1).state;
    assert.equal(remState.finished, false);
    assert.equal(remState.players[0].pos, 0);
    assert.equal(remState.players[0].score, 0);
    assert.notEqual(remState.players[0].name, prevFirst);

    Object.values(sockets).forEach((w) => w.close());
  } finally {
    srv.stop();
  }
});
