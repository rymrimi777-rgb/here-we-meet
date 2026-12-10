const test = require("node:test");
const assert = require("node:assert/strict");
const { spawn } = require("node:child_process");
const path = require("node:path");
const fs = require("node:fs");
const os = require("node:os");
const WebSocket = require("ws");

const root = path.resolve(__dirname, "..");

function startServer(port, extraEnv = {}) {
  const dbPath = path.join(os.tmpdir(), `hwm-test-${port}-${Date.now()}.db`);
  const child = spawn(process.execPath, [path.join(root, "server.js")], {
    env: { ...process.env, PORT: String(port), IP: "127.0.0.1", DATABASE_PATH: dbPath, ...extraEnv },
    stdio: ["ignore", "pipe", "pipe"],
  });
  let out = "", err = "";
  child.stdout.on("data", (d) => (out += d.toString()));
  child.stderr.on("data", (d) => (err += d.toString()));
  return {
    port,
    dbPath,
    child,
    async ready() {
      for (let i = 0; i < 150; i++) {
        if (out.includes(`127.0.0.1:${port}`)) return;
        await new Promise((r) => setTimeout(r, 100));
      }
      throw new Error("Server failed to start: " + out + err);
    },
    stop() {
      child.kill();
      setTimeout(() => {
        for (const ext of ["", "-wal", "-shm"]) fs.rmSync(dbPath + ext, { force: true });
      }, 250).unref();
    },
  };
}

async function register(port, name, pass = "secret12") {
  const res = await fetch(`http://127.0.0.1:${port}/api/register`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ name, pass }),
  });
  assert.equal(res.status, 200);
  return res.headers.get("set-cookie").split(";")[0];
}

function connectWs(port, cookie, headers = {}) {
  return new Promise((resolve, reject) => {
    const ws = new WebSocket(`ws://127.0.0.1:${port}/ws`, {
      headers: { Cookie: cookie, Origin: `http://127.0.0.1:${port}`, ...headers },
    });
    const queue = [];
    const waiters = [];
    ws.on("message", (raw) => {
      const msg = JSON.parse(raw);
      if (waiters.length) {
        for (let i = 0; i < waiters.length; i++) {
          if (waiters[i].pred(msg)) {
            const [w] = waiters.splice(i, 1);
            clearTimeout(w.t);
            w.resolve(msg);
            return;
          }
        }
      }
      queue.push(msg);
    });
    ws.nextMsg = (pred = () => true, timeoutMs = 3000) => {
      const idx = queue.findIndex(pred);
      if (idx >= 0) return Promise.resolve(queue.splice(idx, 1)[0]);
      return new Promise((res, rej) => {
        const t = setTimeout(() => rej(new Error("Timed out waiting for WS message")), timeoutMs);
        waiters.push({ pred, resolve: res, t });
      });
    };
    ws.once("open", () => resolve(ws));
    ws.once("error", reject);
  });
}

test("room chat delivers between two accounts, preserves history on reconnect, validates errors, and honours proxy origins", async (t) => {
  const srv = startServer(3221, { ALLOWED_ORIGINS: "https://custom.example" });
  t.after(() => srv.stop());
  await srv.ready();

  const cookieA = await register(srv.port, "alice_chat");
  const cookieB = await register(srv.port, "bob_chat");

  // Proxy origin normalization (:443) and ALLOWED_ORIGINS
  const wsProxy = await connectWs(srv.port, cookieA, {
    Origin: "https://proxy.alwaysdata.net",
    "X-Forwarded-Host": "proxy.alwaysdata.net:443",
  });
  const wsAllowed = await connectWs(srv.port, cookieA, { Origin: "https://custom.example" });
  wsProxy.close();
  wsAllowed.close();

  // Bad origin is rejected with 1008
  await new Promise((resolve, reject) => {
    const wsBad = new WebSocket(`ws://127.0.0.1:${srv.port}/ws`, {
      headers: { Cookie: cookieA, Origin: "https://evil.example" },
    });
    wsBad.on("close", (code) => (code === 1008 ? resolve() : reject(new Error("Expected 1008, got " + code))));
  });

  const wsA = await connectWs(srv.port, cookieA);
  const wsB = await connectWs(srv.port, cookieB);

  // Orphaned chat returns explicit NO_ROOM error
  wsA.send(JSON.stringify({ t: "chat", text: "orphan" }));
  const noRoomErr = await wsA.nextMsg((m) => m.t === "err");
  assert.equal(noRoomErr.code, "NO_ROOM");

  // A creates room, B joins
  wsA.send(JSON.stringify({ t: "create", name: "ChatTest", game: "jigsaw", pub: true }));
  const joinedA = await wsA.nextMsg((m) => m.t === "joined");
  const roomId = joinedA.room.id;

  wsB.send(JSON.stringify({ t: "join", id: roomId }));
  const joinedB = await wsB.nextMsg((m) => m.t === "joined");
  assert.equal(joinedB.room.players.length, 2);

  // A sends chat -> both A and B receive it
  wsA.send(JSON.stringify({ t: "chat", text: "hello partner!" }));
  const msgA = await wsA.nextMsg((m) => m.t === "chat");
  const msgB = await wsB.nextMsg((m) => m.t === "chat");
  assert.equal(msgA.name, "alice_chat");
  assert.equal(msgA.text, "hello partner!");
  assert.equal(msgB.name, "alice_chat");
  assert.equal(msgB.text, "hello partner!");

  // Empty & oversized validation
  wsA.send(JSON.stringify({ t: "chat", text: "   " }));
  assert.match((await wsA.nextMsg((m) => m.t === "err")).text, /empty/i);
  wsA.send(JSON.stringify({ t: "chat", text: "x".repeat(201) }));
  assert.match((await wsA.nextMsg((m) => m.t === "err")).text, /max 200/i);

  // Reconnect restores room & chat history
  wsA.close();
  await new Promise((r) => setTimeout(r, 100));
  const wsA2 = await connectWs(srv.port, cookieA);
  wsA2.send(JSON.stringify({ t: "join", id: roomId }));
  const rejoinedA = await wsA2.nextMsg((m) => m.t === "joined");
  assert.equal(rejoinedA.chat.length, 1);
  assert.equal(rejoinedA.chat[0].text, "hello partner!");
  assert.equal(rejoinedA.room.host, joinedA.room.host);

  wsA2.send(JSON.stringify({ t: "chat", text: "back again" }));
  const msgB2 = await wsB.nextMsg((m) => m.t === "chat" && m.text === "back again");
  assert.equal(msgB2.name, "alice_chat");

  // 1:1 DM validation & delivery
  wsA2.send(JSON.stringify({ t: "dm", to: "bob_chat", text: "secret hi" }));
  const dmB = await wsB.nextMsg((m) => m.t === "dm");
  const dmA = await wsA2.nextMsg((m) => m.t === "dm");
  assert.equal(dmB.from, "alice_chat");
  assert.equal(dmB.text, "secret hi");
  assert.equal(dmA.mine, 1);

  wsA2.send(JSON.stringify({ t: "dm", to: "bob_chat", text: "y".repeat(501) }));
  assert.match((await wsA2.nextMsg((m) => m.t === "err")).text, /max 500/i);

  wsA2.close();
  wsB.close();
});
