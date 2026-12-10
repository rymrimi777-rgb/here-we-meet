const test = require("node:test");
const assert = require("node:assert/strict");
const { spawn } = require("node:child_process");
const path = require("node:path");
const fs = require("node:fs");
const os = require("node:os");
const WebSocket = require("ws");

const { validateBoard } = require("../scripts/validate-board");
const SS = require("../games/strawberry-seasons");

const root = path.resolve(__dirname, "..");

function startServer(port) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), `hwm-ss-${port}-`));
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
    ws.nextMsg = (pred = () => true, ms = 3500) => {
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

test("Strawberry Seasons board.json passes graph validation with all rings and forks", () => {
  const res = validateBoard(SS.BOARD);
  assert.equal(res.ok, true, res.errors.join("; "));
  const rings = new Set(SS.BOARD.tiles.map((t) => t.ring));
  for (const r of ["start", "snowflake", "sun", "maple", "blossom", "strawberry", "finish"]) {
    assert(rings.has(r), `Missing ring ${r}`);
  }
  const forks = SS.BOARD.tiles.filter((t) => t.next.length > 1);
  assert(forks.length >= 5, "Expected bridge forks on the village map");
});

test("Strawberry Seasons rules engine runs full 4-season game to Winter scoring", () => {
  const st = SS.createGame([
    { id: 1, name: "P1", avatar: "", character: "hello-kitty" },
    { id: 2, name: "P2", avatar: "", character: "keroppi" }
  ], { roundsPerSeason: 2, turnSec: 30 });

  assert.equal(st.season, "spring");
  assert.equal(st.players[0].strawberries, 5);
  assert.equal(st.players[0].happiness, 0);

  let steps = 0;
  while (!st.finished && steps < 200) {
    steps++;
    SS.rollDice(st, false);
    if (st.pendingFork) {
      SS.chooseFork(st, st.pendingFork.options[0].id);
    }
  }
  assert.equal(st.finished, true);
  assert(st.finalStandings && st.finalStandings.length === 2);
  assert(st.winner);
});

test("Strawberry Seasons multiplayer room supports roll, fork choice, spectator read-only, and reconnect", async (t) => {
  const srv = startServer(3240);
  t.after(() => srv.stop());
  await srv.ready();

  const cA = await reg(srv.port, "alice_ss");
  const cB = await reg(srv.port, "bob_ss");
  const cS = await reg(srv.port, "spec_ss");

  const wsA = await connectWs(srv.port, cA);
  const wsB = await connectWs(srv.port, cB);
  const wsS = await connectWs(srv.port, cS);

  wsA.send(JSON.stringify({ t: "create", name: "Berry Village", game: "strawberry-seasons", pub: true }));
  const jA = await wsA.nextMsg((m) => m.t === "joined");
  const rid = jA.room.id;
  assert(fs.existsSync(path.join(root, "public", "assets", "strawberry-seasons", "map", "world-play.svg")));
  wsA.send(JSON.stringify({ t: "character", character: "hello-kitty" }));
  await wsA.nextMsg((m) => m.t === "room");

  wsB.send(JSON.stringify({ t: "join", id: rid }));
  await wsB.nextMsg((m) => m.t === "joined");
  wsB.send(JSON.stringify({ t: "character", character: "hello-kitty" }));
  assert.match((await wsB.nextMsg((m) => m.t === "err")).text, /already taken/);
  wsB.send(JSON.stringify({ t: "character", character: "keroppi" }));
  await wsB.nextMsg((m) => m.t === "room");

  wsA.send(JSON.stringify({ t: "start", turnSec: 30 }));
  const [stA] = await Promise.all([
    wsA.nextMsg((m) => m.t === "start"),
    wsB.nextMsg((m) => m.t === "start")
  ]);
  assert.equal(stA.state.season, "spring");
  assert.equal(stA.state.players.length, 2);

  wsS.send(JSON.stringify({ t: "join", id: rid }));
  await wsS.nextMsg((m) => m.t === "joined");

  // Spectator rejected
  wsS.send(JSON.stringify({ t: "game-action", action: "roll" }));
  assert.match((await wsS.nextMsg((m) => m.t === "err")).text, /Spectators are read-only/);

  // Active player rolls
  wsA.send(JSON.stringify({ t: "game-action", action: "roll" }));
  const [uA] = await Promise.all([
    wsA.nextMsg((m) => m.t === "game-update"),
    wsB.nextMsg((m) => m.t === "game-update"),
    wsS.nextMsg((m) => m.t === "game-update")
  ]);
  assert(uA.state.lastRoll);

  // Reconnect restores state
  wsB.close();
  const wsB2 = await connectWs(srv.port, cB);
  wsB2.send(JSON.stringify({ t: "join", id: rid }));
  const rejB = await wsB2.nextMsg((m) => m.t === "joined");
  assert.equal(rejB.state.season, "spring");

  wsA.close();
  wsB2.close();
  wsS.close();
});
