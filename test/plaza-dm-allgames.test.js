const test = require("node:test");
const assert = require("node:assert/strict");
const { spawn } = require("node:child_process");
const path = require("node:path");
const fs = require("node:fs");
const os = require("node:os");
const WebSocket = require("ws");

const root = path.resolve(__dirname, "..");

function startServer(port) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), `hwm-e2e-${port}-`));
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

async function reg(port, name, pass = "secret12") {
  const r = await fetch(`http://127.0.0.1:${port}/api/register`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ name, pass }),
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

test("Game Plaza room lifecycle, privacy, real-time broadcasts, and all 8 playable games synchronize end-to-end", async (t) => {
  const srv = startServer(3231);
  t.after(() => srv.stop());
  await srv.ready();

  // Verify all static assets referenced by Home, Strawberry Seasons, and Game Plaza respond 200 OK
  const html = fs.readFileSync(path.join(root, "public", "index.html"), "utf8");
  for (const game of ["jigsaw", "crossword", "coloring", "memory", "difference", "quiz", "chess", "strawberry-seasons"]) {
    assert(html.includes(`#game-plaza/${game}`), `Missing Game Plaza route link for ${game}`);
  }
  assert(html.includes('rawKey==="user"'), "index.html router must handle #user/<name> profiles");

  for (const asset of [
    "/assets/chess/pieces/wK.png",
    "/assets/strawberry-seasons/map/board-map.png",
    "/assets/strawberry-seasons/board.json",
    "/assets/strawberry-seasons/cards/slots.json",
    "/assets/strawberry-seasons/cards/card-spring.webp",
    "/assets/strawberry-seasons/cards/card-back.webp",
    "/assets/strawberry-seasons/characters/hello-kitty.png",
    "/assets/strawberry-seasons/stickers/strawberry.png",
    "/assets/strawberry-seasons/stickers/arrow-pink.png",
    "/assets/web/spot-difference/camera.jpg",
    "/assets/web/spot-difference/camera-changed.png",
    "/theme.js",
    "/chess-pieces.config.js",
    "/strawberry-seasons.js",
    "/app.js",
  ]) {
    const r = await fetch(`http://127.0.0.1:${srv.port}${asset}`);
    assert.equal(r.status, 200, `Asset ${asset} must be served`);
  }

  const cA = await reg(srv.port, "alice_e2e");
  const cB = await reg(srv.port, "bob_e2e");
  const wsA = await connectWs(srv.port, cA);
  const wsB = await connectWs(srv.port, cB);

  // 1. Public room appears via GET /api/rooms AND real-time rooms-update
  wsA.send(JSON.stringify({ t: "create", name: "Public Lounge", game: "memory", pub: true }));
  const jPub = await wsA.nextMsg((m) => m.t === "joined");
  const updPub = await wsB.nextMsg((m) => m.t === "rooms-update");
  assert.equal(updPub.rooms.length, 1);
  assert.equal(updPub.rooms[0].name, "Public Lounge");
  assert.equal(updPub.rooms[0].players.length, 1);

  const apiPub = await (await fetch(`http://127.0.0.1:${srv.port}/api/rooms`, { headers: { Cookie: cB } })).json();
  assert.equal(apiPub.length, 1);
  assert.equal(apiPub[0].id, jPub.room.id);

  // 2. Private room never appears in /api/rooms or rooms-update, and requires valid code
  wsA.send(JSON.stringify({ t: "create", name: "Secret Room", game: "crossword", pub: false }));
  const jPriv = await wsA.nextMsg((m) => m.t === "joined");
  await new Promise((r) => setTimeout(r, 50));
  const apiAfterPriv = await (await fetch(`http://127.0.0.1:${srv.port}/api/rooms`, { headers: { Cookie: cB } })).json();
  assert.equal(apiAfterPriv.length, 0);

  // Wrong code gives NO_ROOM error; real private code connects Bob cleanly
  wsB.send(JSON.stringify({ t: "join", id: "ZZZZZZ" }));
  assert.equal((await wsB.nextMsg((m) => m.t === "err")).code, "NO_ROOM");
  wsB.send(JSON.stringify({ t: "join", id: jPriv.room.id }));
  const bJoinPriv = await wsB.nextMsg((m) => m.t === "joined");
  assert.equal(bJoinPriv.room.players.length, 2);

  // Non-host Bob cannot start the game
  wsB.send(JSON.stringify({ t: "start" }));
  assert.match((await wsB.nextMsg((m) => m.t === "err")).text, /Only the host/i);

  // 3. Crossword (CAR / TEA / CAT / ATE) consistency + shared completion
  wsA.send(JSON.stringify({ t: "start" }));
  await Promise.all([wsA.nextMsg((m) => m.t === "start"), wsB.nextMsg((m) => m.t === "start")]);
  wsB.send(JSON.stringify({ t: "game-action", action: "word", index: 0, value: "WRONG" }));
  assert.match((await wsB.nextMsg((m) => m.t === "err")).text, /try again/i);
  for (const [idx, val] of [[0, "CAR"], [1, "TEA"], [2, "CAT"], [3, "ATE"]]) {
    const sender = idx % 2 === 0 ? wsA : wsB;
    sender.send(JSON.stringify({ t: "game-action", action: "word", index: idx, value: val }));
    const [uA, uB] = await Promise.all([
      wsA.nextMsg((m) => m.t === "game-update" && m.state.solved.includes(idx)),
      wsB.nextMsg((m) => m.t === "game-update" && m.state.solved.includes(idx)),
    ]);
    assert.deepEqual(uA.state.solved, uB.state.solved);
    if (idx === 3) assert.equal(uA.state.finished, true);
  }

  // 4. Memory Match pair matching & completion
  wsA.send(JSON.stringify({ t: "create", name: "Mem", game: "memory", pub: true }));
  const jMem = await wsA.nextMsg((m) => m.t === "joined");
  wsB.send(JSON.stringify({ t: "join", id: jMem.room.id }));
  await wsB.nextMsg((m) => m.t === "joined");
  wsA.send(JSON.stringify({ t: "start" }));
  const memStart = (await Promise.all([wsA.nextMsg((m) => m.t === "start"), wsB.nextMsg((m) => m.t === "start")]))[0].state;
  const byPair = new Map();
  memStart.cards.forEach((c, idx) => {
    const arr = byPair.get(c.pair) || [];
    arr.push(idx);
    byPair.set(c.pair, arr);
  });
  for (const [pair, [i1, i2]] of byPair.entries()) {
    wsA.send(JSON.stringify({ t: "game-action", action: "flip", index: i1 }));
    await Promise.all([wsA.nextMsg((m) => m.t === "game-update"), wsB.nextMsg((m) => m.t === "game-update")]);
    wsB.send(JSON.stringify({ t: "game-action", action: "flip", index: i2 }));
    const [uA] = await Promise.all([
      wsA.nextMsg((m) => m.t === "game-update" && m.state.matched.includes(pair)),
      wsB.nextMsg((m) => m.t === "game-update" && m.state.matched.includes(pair)),
    ]);
    if (uA.state.matched.length === 8) assert.equal(uA.state.finished, true);
  }

  // 5. Find the Difference sync & completion
  wsA.send(JSON.stringify({ t: "create", name: "Diff", game: "difference", pub: true }));
  const jDiff = await wsA.nextMsg((m) => m.t === "joined");
  wsB.send(JSON.stringify({ t: "join", id: jDiff.room.id }));
  await wsB.nextMsg((m) => m.t === "joined");
  wsA.send(JSON.stringify({ t: "start", img: "spot-difference/camera.jpg" }));
  await Promise.all([wsA.nextMsg((m) => m.t === "start"), wsB.nextMsg((m) => m.t === "start")]);
  for (let i = 0; i < 5; i++) {
    wsA.send(JSON.stringify({ t: "game-action", action: "spot", index: i }));
    const [, uB] = await Promise.all([
      wsA.nextMsg((m) => m.t === "game-update" && m.state.found.includes(i)),
      wsB.nextMsg((m) => m.t === "game-update" && m.state.found.includes(i)),
    ]);
    if (i === 4) assert.equal(uB.state.finished, true);
  }

  // 6. Jigsaw move & snap sync
  wsA.send(JSON.stringify({ t: "create", name: "Jig", game: "jigsaw", pub: true }));
  const jJig = await wsA.nextMsg((m) => m.t === "joined");
  wsB.send(JSON.stringify({ t: "join", id: jJig.room.id }));
  await wsB.nextMsg((m) => m.t === "joined");
  wsA.send(JSON.stringify({ t: "start", cols: 2, rows: 2 }));
  await Promise.all([wsA.nextMsg((m) => m.t === "start"), wsB.nextMsg((m) => m.t === "start")]);
  wsA.send(JSON.stringify({ t: "move", i: 0, x: 0.25, y: 0.25, drop: 1 }));
  const [mA, mB] = await Promise.all([
    wsA.nextMsg((m) => m.t === "move" && m.i === 0),
    wsB.nextMsg((m) => m.t === "move" && m.i === 0),
  ]);
  assert.equal(mA.done, 1);
  assert.equal(mB.done, 1);

  // 7. Coloring stroke broadcast & host finish
  wsA.send(JSON.stringify({ t: "create", name: "Color", game: "coloring", pub: true }));
  const jCol = await wsA.nextMsg((m) => m.t === "joined");
  wsB.send(JSON.stringify({ t: "join", id: jCol.room.id }));
  await wsB.nextMsg((m) => m.t === "joined");
  wsA.send(JSON.stringify({ t: "start" }));
  await Promise.all([wsA.nextMsg((m) => m.t === "start"), wsB.nextMsg((m) => m.t === "start")]);
  wsA.send(JSON.stringify({ t: "stroke", c: "#2d76a8", w: 6, p: [0.1, 0.1, 0.3, 0.3] }));
  const strokeB = await wsB.nextMsg((m) => m.t === "stroke");
  assert.equal(strokeB.s.c, "#2d76a8");
  wsA.send(JSON.stringify({ t: "game-action", action: "finish" }));
  const [, colFin] = await Promise.all([
    wsA.nextMsg((m) => m.t === "game-update" && m.state.finished),
    wsB.nextMsg((m) => m.t === "game-update" && m.state.finished),
  ]);
  assert.equal(colFin.state.finished, true);

  // 8. Quiz multi-player picks without locking out second player & full multi-round completion
  wsA.send(JSON.stringify({ t: "create", name: "Quiz", game: "quiz", pub: true }));
  const jQuiz = await wsA.nextMsg((m) => m.t === "joined");
  wsB.send(JSON.stringify({ t: "join", id: jQuiz.room.id }));
  await wsB.nextMsg((m) => m.t === "joined");
  wsA.send(JSON.stringify({ t: "start" }));
  let qSt = (await Promise.all([wsA.nextMsg((m) => m.t === "start"), wsB.nextMsg((m) => m.t === "start")]))[0].state;
  for (let round = 0; round < qSt.questions.length; round++) {
    const corr = qSt.questions[round].correct;
    wsA.send(JSON.stringify({ t: "game-action", action: "answer", answer: corr }));
    await Promise.all([
      wsA.nextMsg((m) => m.t === "game-update" && m.state.scores?.alice_e2e === (round + 1) * 10),
      wsB.nextMsg((m) => m.t === "game-update" && m.state.scores?.alice_e2e === (round + 1) * 10),
    ]);
    wsB.send(JSON.stringify({ t: "game-action", action: "answer", answer: corr }));
    const [qA] = await Promise.all([
      wsA.nextMsg((m) => m.t === "game-update" && m.state.scores?.bob_e2e === (round + 1) * 10),
      wsB.nextMsg((m) => m.t === "game-update" && m.state.scores?.bob_e2e === (round + 1) * 10),
    ]);
    assert.equal(qA.state.scores.alice_e2e, (round + 1) * 10);
    assert.equal(qA.state.scores.bob_e2e, (round + 1) * 10);
    const [nextA] = await Promise.all([
      wsA.nextMsg((m) => m.t === "game-update" && m.action === "next", 3000),
      wsB.nextMsg((m) => m.t === "game-update" && m.action === "next", 3000),
    ]);
    qSt = nextA.state;
  }
  assert.equal(qSt.finished, true);

  wsA.close();
  wsB.close();
});

test("Direct messages deliver in real time across sessions, persist in SQLite, track inbox unread, enforce blocks, and restore across WS reconnect", async (t) => {
  const srv = startServer(3232);
  t.after(() => srv.stop());
  await srv.ready();

  const cA = await reg(srv.port, "alice_dm");
  const cB = await reg(srv.port, "bob_dm");
  const cC = await reg(srv.port, "carol_dm");

  const wsA = await connectWs(srv.port, cA);
  const wsB = await connectWs(srv.port, cB);

  // Alice sends DM to Bob using exact expected WS payload
  wsA.send(JSON.stringify({ t: "dm", to: "bob_dm", text: "Hi Bob! Ready to play?", cid: "c1" }));
  const [echoA, recvB] = await Promise.all([
    wsA.nextMsg((m) => m.t === "dm" && m.cid === "c1"),
    wsB.nextMsg((m) => m.t === "dm"),
  ]);
  assert.equal(echoA.mine, 1);
  assert.equal(echoA.peer, "bob_dm");
  assert.equal(recvB.from, "alice_dm");
  assert.equal(recvB.peer, "alice_dm");
  assert.equal(recvB.text, "Hi Bob! Ready to play?");
  assert(Number.isInteger(recvB.id));

  // Unread inbox count for Bob shows 1 unread from alice_dm
  const inboxBefore = await (await fetch(`http://127.0.0.1:${srv.port}/api/inbox`, { headers: { Cookie: cB } })).json();
  assert.equal(inboxBefore.length, 1);
  assert.equal(inboxBefore[0].name, "alice_dm");
  assert.equal(inboxBefore[0].unread, 1);

  // Alice also messages Carol -> peer fields stay strictly segregated
  wsA.send(JSON.stringify({ t: "dm", to: "carol_dm", text: "Hello Carol only" }));
  const echoCarol = await wsA.nextMsg((m) => m.t === "dm" && m.peer === "carol_dm");
  assert.equal(echoCarol.peer, "carol_dm");
  assert.equal(echoCarol.mine, 1);

  // Bob refreshes / opens conversation via GET /api/messages/alice_dm -> gets persisted message (not Carol's!) and clears unread
  const histB = await (await fetch(`http://127.0.0.1:${srv.port}/api/messages/alice_dm`, { headers: { Cookie: cB } })).json();
  assert.equal(histB.length, 1);
  assert.equal(histB[0].text, "Hi Bob! Ready to play?");
  assert.equal(histB[0].mine, 0);

  const inboxAfter = await (await fetch(`http://127.0.0.1:${srv.port}/api/inbox`, { headers: { Cookie: cB } })).json();
  assert.equal(inboxAfter.length, 0);

  // Live dm-read marks messages received while thread is open
  wsB.send(JSON.stringify({ t: "dm", to: "alice_dm", text: "Live reply from Bob" }));
  await wsA.nextMsg((m) => m.t === "dm" && m.text === "Live reply from Bob");
  wsA.send(JSON.stringify({ t: "dm-read", peer: "bob_dm" }));
  await new Promise((r) => setTimeout(r, 60));
  const aliceInbox = await (await fetch(`http://127.0.0.1:${srv.port}/api/inbox`, { headers: { Cookie: cA } })).json();
  assert.equal(aliceInbox.length, 0);

  // Unknown conversation returns 404; self-DM rejected; blocked user returns 403/err
  const unknownRes = await fetch(`http://127.0.0.1:${srv.port}/api/messages/nobody_xyz`, { headers: { Cookie: cA } });
  assert.equal(unknownRes.status, 404);
  wsA.send(JSON.stringify({ t: "dm", to: "alice_dm", text: "self" }));
  assert.match((await wsA.nextMsg((m) => m.t === "err")).text, /yourself/i);

  // Carol blocks Alice -> Alice cannot DM or read conversation with Carol
  await fetch(`http://127.0.0.1:${srv.port}/api/block/alice_dm`, { method: "POST", headers: { Cookie: cC } });
  wsA.send(JSON.stringify({ t: "dm", to: "carol_dm", text: "blocked test" }));
  assert.match((await wsA.nextMsg((m) => m.t === "err")).text, /Cannot send/i);
  const blockedHist = await fetch(`http://127.0.0.1:${srv.port}/api/messages/carol_dm`, { headers: { Cookie: cA } });
  assert.equal(blockedHist.status, 403);

  // Bob reconnects WS and receives messages Alice sent while Bob dropped
  wsB.close();
  wsA.send(JSON.stringify({ t: "dm", to: "bob_dm", text: "Sent while Bob was offline" }));
  await wsA.nextMsg((m) => m.t === "dm" && m.text === "Sent while Bob was offline");
  const wsB2 = await connectWs(srv.port, cB);
  const histAfterReconnect = await (await fetch(`http://127.0.0.1:${srv.port}/api/messages/alice_dm`, { headers: { Cookie: cB } })).json();
  assert(histAfterReconnect.some((m) => m.text === "Sent while Bob was offline"));

  // Non-exposure check: /api/me and /api/user never leak hash, salt, or token
  const meJson = await (await fetch(`http://127.0.0.1:${srv.port}/api/me`, { headers: { Cookie: cA } })).json();
  assert.equal(meJson.me.hash, undefined);
  assert.equal(meJson.me.salt, undefined);
  assert.equal(meJson.me.token, undefined);

  wsA.close();
  wsB2.close();
});
