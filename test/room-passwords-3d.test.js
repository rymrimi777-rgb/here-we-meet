const test = require("node:test");
const assert = require("node:assert/strict");
const { spawn } = require("node:child_process");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const WebSocket = require("ws");

const root = path.resolve(__dirname, "..");

function startServer(port) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), `hwm-pw3d-${port}-`));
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
    const ws = new WebSocket(`ws://127.0.0.1:${port}/ws`, { headers: { Cookie: cookie } });
    const q = [];
    const waiters = [];
    ws.on("message", (raw) => {
      const m = JSON.parse(raw);
      const idx = waiters.findIndex((w) => w.pred(m));
      if (idx >= 0) {
        const w = waiters.splice(idx, 1)[0];
        w.resolve(m);
      } else {
        q.push(m);
      }
    });
    ws.nextMsg = (pred = () => true, ms = 4000) => {
      const idx = q.findIndex(pred);
      if (idx >= 0) return Promise.resolve(q.splice(idx, 1)[0]);
      return new Promise((res, rej) => {
        const t = setTimeout(() => rej(new Error("WS timeout")), ms);
        waiters.push({
          pred,
          resolve: (m) => { clearTimeout(t); res(m); },
        });
      });
    };
    ws.on("open", () => resolve(ws));
    ws.on("error", reject);
  });
}

test("All four 3D GLB character models exist in public/assets/characters/", () => {
  const dir = path.join(__dirname, "..", "public", "assets", "characters");
  for (const file of [
    "hello_kitty.glb",
    "keroppi_3d_model.glb",
    "my_melody_from_sanrio_japan.glb",
    "sanrio_tuxedo_sam_3d_model.glb"
  ]) {
    const full = path.join(dir, file);
    assert.ok(fs.existsSync(full), `Missing GLB: ${file}`);
    assert.ok(fs.statSync(full).size > 1000, `Empty GLB: ${file}`);
  }
});

test("Private room password protection, unique character selection, and /vendor/three serving", async (t) => {
  const srv = startServer(3245);
  t.after(() => srv.stop());
  await srv.ready();

  // Verify Three.js and GLB static routes return 200
  const threeRes = await fetch(`http://127.0.0.1:${srv.port}/vendor/three/build/three.module.js`);
  assert.equal(threeRes.status, 200);
  const glbRes = await fetch(`http://127.0.0.1:${srv.port}/assets/characters/hello_kitty.glb`);
  assert.equal(glbRes.status, 200);

  const cA = await reg(srv.port, "host_pw");
  const cB = await reg(srv.port, "guest_pw");
  const wsA = await connectWs(srv.port, cA);
  const wsB = await connectWs(srv.port, cB);

  // Create private room with password
  wsA.send(JSON.stringify({
    t: "create",
    name: "Secret Garden",
    game: "strawberry-seasons",
    pub: false,
    password: "berry-secret"
  }));
  const jA = await wsA.nextMsg((m) => m.t === "joined");
  assert.equal(jA.room.hasPassword, true);
  assert.equal(jA.room.passHash, undefined);
  const rid = jA.room.id;

  // Join without password -> NEED_PASSWORD
  wsB.send(JSON.stringify({ t: "join", id: rid }));
  const errNeed = await wsB.nextMsg((m) => m.t === "err");
  assert.equal(errNeed.code, "NEED_PASSWORD");

  // Join with wrong password -> BAD_PASSWORD
  wsB.send(JSON.stringify({ t: "join", id: rid, password: "wrong" }));
  const errBad = await wsB.nextMsg((m) => m.t === "err");
  assert.equal(errBad.code, "BAD_PASSWORD");

  // Join with correct password -> joined
  wsB.send(JSON.stringify({ t: "join", id: rid, password: "berry-secret" }));
  const jB = await wsB.nextMsg((m) => m.t === "joined");
  assert.equal(jB.room.id, rid);

  // Host picks hello-kitty; guest picking hello-kitty is rejected
  wsA.send(JSON.stringify({ t: "character", character: "hello-kitty" }));
  await wsA.nextMsg((m) => m.t === "room");
  wsB.send(JSON.stringify({ t: "character", character: "hello-kitty" }));
  const charErr = await wsB.nextMsg((m) => m.t === "err");
  assert.match(charErr.text, /already taken/);

  wsA.close();
  wsB.close();
});
