const test = require("node:test");
const assert = require("node:assert/strict");
const path = require("node:path");
const fs = require("node:fs");
const os = require("node:os");
const { spawn } = require("node:child_process");
const { PNG } = require("pngjs");

const root = path.resolve(__dirname, "..");

function checkPng256(filePath) {
  const buf = fs.readFileSync(filePath);
  const png = PNG.sync.read(buf);
  assert.equal(png.width, 256, `${filePath} width`);
  assert.equal(png.height, 256, `${filePath} height`);
  // Corners must be transparent
  for (const [x, y] of [[0, 0], [255, 0], [0, 255], [255, 255]]) {
    const a = png.data[(y * 256 + x) * 4 + 3];
    assert.equal(a, 0, `${filePath} corner (${x},${y}) alpha=${a}`);
  }
  let opaque = 0;
  for (let i = 0; i < 256 * 256; i++) if (png.data[i * 4 + 3] > 200) opaque++;
  assert(opaque > 2000, `${filePath} has too few opaque pixels (${opaque})`);
}

test("all chess pieces and site stickers are 256x256 transparent PNGs", () => {
  const pieces = ["wP", "wR", "wN", "wB", "wQ", "wK", "bP", "bR", "bN", "bB", "bQ", "bK"];
  for (const p of pieces) {
    const fp = path.join(root, "public", "assets", "chess", "pieces", `${p}.png`);
    assert(fs.existsSync(fp), `Missing piece ${p}.png`);
    checkPng256(fp);
  }

  const manifest = JSON.parse(fs.readFileSync(path.join(root, "public", "assets", "web", "manifest.json"), "utf8"));
  assert(manifest.stickers.includes("stickers/pompompurin.png"));
  assert(manifest.stickers.includes("stickers/chococat.png"));
  assert(manifest.stickers.includes("stickers/melody.png"));
  assert(manifest.stickers.includes("stickers/kuromi.png"));
  for (const s of manifest.stickers) {
    const fname = path.basename(s);
    const p1 = path.join(root, "public", "assets", "stickers", fname);
    const p2 = path.join(root, "public", "assets", "web", "stickers", fname);
    assert(fs.existsSync(p1), `Missing public/assets/stickers/${fname}`);
    assert(fs.existsSync(p2), `Missing public/assets/web/stickers/${fname}`);
    checkPng256(p1);
    checkPng256(p2);
  }
});

test("two accounts can attach stickers in journal/diary and profile", async (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "hwm-st-"));
  const dbPath = path.join(dir, "hwm.db");
  const port = 3224;
  const child = spawn(process.execPath, [path.join(root, "server.js")], {
    env: { ...process.env, PORT: String(port), IP: "127.0.0.1", DATABASE_PATH: dbPath },
    stdio: ["ignore", "pipe", "pipe"],
  });
  let out = "";
  child.stdout.on("data", (d) => (out += d.toString()));
  t.after(() => {
    child.kill();
    setTimeout(() => fs.rmSync(dir, { recursive: true, force: true }), 300).unref();
  });
  for (let i = 0; i < 150 && !out.includes(`127.0.0.1:${port}`); i++) await new Promise((r) => setTimeout(r, 100));

  const reg = async (name) => {
    const r = await fetch(`http://127.0.0.1:${port}/api/register`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ name, pass: "secret12" }),
    });
    return r.headers.get("set-cookie").split(";")[0];
  };
  const cA = await reg("alice_st");
  const cB = await reg("bob_st");

  const dRes = await fetch(`http://127.0.0.1:${port}/api/diary`, {
    method: "POST",
    headers: { "Content-Type": "application/json", Cookie: cA },
    body: JSON.stringify({ text: "Dear diary, found Pompompurin!", sticker: "stickers/pompompurin.png" }),
  });
  assert.equal(dRes.status, 200);
  const aDiary = await (await fetch(`http://127.0.0.1:${port}/api/diary`, { headers: { Cookie: cA } })).json();
  const bDiary = await (await fetch(`http://127.0.0.1:${port}/api/diary`, { headers: { Cookie: cB } })).json();
  assert.equal(aDiary.length, 1);
  assert.equal(aDiary[0].sticker, "stickers/pompompurin.png");
  assert.equal(bDiary.length, 0);

  const pRes = await fetch(`http://127.0.0.1:${port}/api/me`, {
    method: "PUT",
    headers: { "Content-Type": "application/json", Cookie: cB },
    body: JSON.stringify({ avatar: "stickers/chococat.png" }),
  });
  assert.equal(pRes.status, 200);
  const bMe = await (await fetch(`http://127.0.0.1:${port}/api/me`, { headers: { Cookie: cB } })).json();
  assert.equal(bMe.me.avatar, "stickers/chococat.png");
});
