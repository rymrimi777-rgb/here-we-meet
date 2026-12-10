const test = require("node:test");
const assert = require("node:assert/strict");
const { spawn } = require("node:child_process");
const path = require("node:path");
const fs = require("node:fs");
const os = require("node:os");
const WebSocket = require("ws");

const root = path.resolve(__dirname, "..");

function startServer(port) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), `hwm-fa-${port}-`));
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
    dir,
    uploadsDir: path.join(dir, "uploads"),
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

test("friends panel presence/tabs/block and avatar upload signature validation + cleanup + propagation", async (t) => {
  const srv = startServer(3223);
  t.after(() => srv.stop());
  await srv.ready();

  const cA = await reg(srv.port, "alice_av");
  const cB = await reg(srv.port, "bob_av");

  // Fake PNG signature must be rejected
  const badUp = await fetch(`http://127.0.0.1:${srv.port}/api/me/avatar`, {
    method: "POST",
    headers: { "Content-Type": "image/png", Cookie: cA },
    body: Buffer.from("<svg onload=alert(1)></svg>"),
  });
  assert.equal(badUp.status, 400);

  // Oversized (> 2 MB) rejected
  const bigPng = Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), Buffer.alloc(2 * 1024 * 1024 + 50)]);
  const bigUp = await fetch(`http://127.0.0.1:${srv.port}/api/me/avatar`, {
    method: "POST",
    headers: { "Content-Type": "image/png", Cookie: cA },
    body: bigPng,
  });
  assert.equal(bigUp.status, 413);

  // Valid PNG signature accepted + saved in persistent uploadsDir
  const validPng = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00, 0x00, 0x00, 0x0d, 0x49, 0x48, 0x44, 0x52]);
  const up1 = await fetch(`http://127.0.0.1:${srv.port}/api/me/avatar`, {
    method: "POST",
    headers: { "Content-Type": "image/png", Cookie: cA },
    body: validPng,
  });
  assert.equal(up1.status, 200);
  const { avatar: av1 } = await up1.json();
  assert.match(av1, /^\/uploads\/[a-f0-9]{32}\.png$/);
  const file1 = path.join(srv.uploadsDir, path.basename(av1));
  assert(fs.existsSync(file1));

  // Served over HTTP
  const gotImg = await fetch(`http://127.0.0.1:${srv.port}${av1}`);
  assert.equal(gotImg.status, 200);

  // Valid WEBP replaces PNG and deletes old PNG file
  const validWebp = Buffer.from("RIFF\x24\x00\x00\x00WEBPxxxxxxxx");
  const up2 = await fetch(`http://127.0.0.1:${srv.port}/api/me/avatar`, {
    method: "POST",
    headers: { "Content-Type": "image/webp", Cookie: cA },
    body: validWebp,
  });
  assert.equal(up2.status, 200);
  const { avatar: av2 } = await up2.json();
  assert.match(av2, /^\/uploads\/[a-f0-9]{32}\.webp$/);
  assert(!fs.existsSync(file1), "Old upload must be deleted when replaced");

  // Friend request -> accept -> live presence -> invite -> block -> unblock
  await fetch(`http://127.0.0.1:${srv.port}/api/friends/bob_av`, { method: "POST", headers: { Cookie: cA } });
  const bobBefore = await (await fetch(`http://127.0.0.1:${srv.port}/api/friends`, { headers: { Cookie: cB } })).json();
  assert.equal(bobBefore.requests.length, 1);
  assert.equal(bobBefore.requests[0].avatar, av2);

  await fetch(`http://127.0.0.1:${srv.port}/api/friends/alice_av`, { method: "POST", headers: { Cookie: cB } });

  const wsA = await connectWs(srv.port, cA);
  const wsB = await connectWs(srv.port, cB);
  const presOnline = await wsA.nextMsg((m) => m.t === "presence" && m.online === true);
  assert.equal(presOnline.online, true);

  // Photo appears in posts, comments, room players, and room chat
  await fetch(`http://127.0.0.1:${srv.port}/api/posts`, {
    method: "POST",
    headers: { "Content-Type": "application/json", Cookie: cA },
    body: JSON.stringify({ text: "hello photo" }),
  });
  const posts1 = await (await fetch(`http://127.0.0.1:${srv.port}/api/posts`, { headers: { Cookie: cB } })).json();
  await fetch(`http://127.0.0.1:${srv.port}/api/posts/${posts1[0].id}/comment`, {
    method: "POST",
    headers: { "Content-Type": "application/json", Cookie: cA },
    body: JSON.stringify({ text: "my comment" }),
  });
  const posts2 = await (await fetch(`http://127.0.0.1:${srv.port}/api/posts`, { headers: { Cookie: cB } })).json();
  assert.equal(posts2[0].avatar, av2);
  assert.equal(posts2[0].comments[0].avatar, av2);

  wsA.send(JSON.stringify({ t: "create", name: "PhotoRoom", game: "jigsaw", pub: true }));
  const jA = await wsA.nextMsg((m) => m.t === "joined");
  assert.equal(jA.room.players[0].avatar, av2);
  wsB.send(JSON.stringify({ t: "join", id: jA.room.id }));
  await wsB.nextMsg((m) => m.t === "joined");
  wsA.send(JSON.stringify({ t: "chat", text: "see my pic" }));
  const chatB = await wsB.nextMsg((m) => m.t === "chat");
  assert.equal(chatB.avatar, av2);

  // Switch back to built-in sticker deletes uploaded file
  const file2 = path.join(srv.uploadsDir, path.basename(av2));
  assert(fs.existsSync(file2));
  await fetch(`http://127.0.0.1:${srv.port}/api/me`, {
    method: "PUT",
    headers: { "Content-Type": "application/json", Cookie: cA },
    body: JSON.stringify({ avatar: "stickers/melody.png" }),
  });
  assert(!fs.existsSync(file2), "Old upload must be deleted when reverting to built-in sticker");

  // Disconnect updates presence before block
  wsB.close();
  const presOff = await wsA.nextMsg((m) => m.t === "presence" && m.online === false);
  assert.equal(presOff.online, false);

  // Block & unblock
  await fetch(`http://127.0.0.1:${srv.port}/api/block/bob_av`, { method: "POST", headers: { Cookie: cA } });
  const aBlocked = await (await fetch(`http://127.0.0.1:${srv.port}/api/friends`, { headers: { Cookie: cA } })).json();
  assert.equal(aBlocked.friends.length, 0);
  assert.equal(aBlocked.blocked.length, 1);
  await fetch(`http://127.0.0.1:${srv.port}/api/unblock/bob_av`, { method: "POST", headers: { Cookie: cA } });
  const aUnblocked = await (await fetch(`http://127.0.0.1:${srv.port}/api/friends`, { headers: { Cookie: cA } })).json();
  assert.equal(aUnblocked.blocked.length, 0);

  wsA.close();
});
