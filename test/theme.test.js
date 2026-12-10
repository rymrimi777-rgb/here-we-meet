const test = require("node:test");
const assert = require("node:assert/strict");
const { spawn } = require("node:child_process");
const path = require("node:path");
const fs = require("node:fs");
const os = require("node:os");
const { DatabaseSync } = require("node:sqlite");
const HWMTheme = require("../public/theme.js");

const root = path.resolve(__dirname, "..");

function startServer(port, dbPath) {
  const child = spawn(process.execPath, [path.join(root, "server.js")], {
    env: { ...process.env, PORT: String(port), IP: "127.0.0.1", DATABASE_PATH: dbPath },
    stdio: ["ignore", "pipe", "pipe"],
  });
  let out = "", err = "";
  child.stdout.on("data", (d) => (out += d.toString()));
  child.stderr.on("data", (d) => (err += d.toString()));
  return {
    port,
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
    },
  };
}

test("theme presets and custom colors meet WCAG AA and night mode is deep navy", () => {
  assert(HWMTheme.PRESETS.length >= 8 && HWMTheme.PRESETS.length <= 10);
  const html = fs.readFileSync(path.join(root, "public/index.html"), "utf8");
  assert(!html.includes("prefers-color-scheme:dark"), "Purple dark mode media query must be removed");
  assert(!html.includes("#2a2349") && !html.includes("#2b2960"), "Old dark purple hexes must be removed");

  for (const mode of ["day", "night"]) {
    for (const c of [...HWMTheme.PRESETS.map((p) => p.color), "#ff00aa", "#ffdd00", "#101010"]) {
      const built = HWMTheme.build(c, mode);
      assert(built.textContrast >= 4.5, `${mode} ${c} text contrast`);
      assert(built.accentContrast >= 4.5, `${mode} ${c} accent contrast`);
      assert(built.linkContrast >= 4.5, `${mode} ${c} link contrast`);
      if (mode === "night") {
        assert.equal(built.vars["--bg"], "#0f1d2e");
        assert.equal(built.vars["--surface"], "#15263b");
      }
    }
  }
});

test("DB migration preserves legacy users and two users get independent pre-paint & profile themes", async (t) => {
  const dbPath = path.join(os.tmpdir(), `hwm-theme-${Date.now()}.db`);
  // Seed a legacy DB without theme_* columns
  const legacyDb = new DatabaseSync(dbPath);
  legacyDb.exec("CREATE TABLE users(id INTEGER PRIMARY KEY,name TEXT UNIQUE COLLATE NOCASE,salt TEXT,hash TEXT,avatar TEXT DEFAULT 'stickers/melody.png',bio TEXT DEFAULT '',bg TEXT DEFAULT '',color TEXT DEFAULT '#f4679f',seen INTEGER DEFAULT 0);");
  legacyDb.prepare("INSERT INTO users(name,salt,hash,bio) VALUES(?,?,?,?)").run("legacy_user", "aa", "bb", "old bio");
  legacyDb.close();

  const srv = startServer(3222, dbPath);
  t.after(() => {
    srv.stop();
    setTimeout(() => {
      for (const ext of ["", "-wal", "-shm"]) fs.rmSync(dbPath + ext, { force: true });
    }, 300).unref();
  });
  await srv.ready();

  // Verify legacy row preserved
  const checkDb = new DatabaseSync(dbPath);
  const legacyRow = checkDb.prepare("SELECT name, bio, theme_color, theme_mode FROM users WHERE name=?").get("legacy_user");
  checkDb.close();
  assert.equal(legacyRow.bio, "old bio");
  assert.equal(legacyRow.theme_color, "#2d76a8");
  assert.equal(legacyRow.theme_mode, "day");

  const reg = async (name) => {
    const r = await fetch(`http://127.0.0.1:${srv.port}/api/register`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ name, pass: "secret12" }),
    });
    assert.equal(r.status, 200);
    return r.headers.get("set-cookie").split(";")[0];
  };

  const cA = await reg("alice_t");
  const cB = await reg("bob_t");

  // Save Alice = Sakura Pink Night; Bob = Mint Tea Day
  const putA = await fetch(`http://127.0.0.1:${srv.port}/api/me`, {
    method: "PUT",
    headers: { "Content-Type": "application/json", Cookie: cA },
    body: JSON.stringify({ bio: "A", theme_color: "#c9467e", theme_mode: "night", theme_preset: "sakura-pink" }),
  });
  assert.equal(putA.status, 200);

  const putB = await fetch(`http://127.0.0.1:${srv.port}/api/me`, {
    method: "PUT",
    headers: { "Content-Type": "application/json", Cookie: cB },
    body: JSON.stringify({ bio: "B", theme_color: "#1f7a68", theme_mode: "day", theme_preset: "mint-tea" }),
  });
  assert.equal(putB.status, 200);

  // Before-first-paint HTML injection per user
  const htmlA = await (await fetch(`http://127.0.0.1:${srv.port}/`, { headers: { Cookie: cA } })).text();
  const htmlB = await (await fetch(`http://127.0.0.1:${srv.port}/`, { headers: { Cookie: cB } })).text();
  assert(htmlA.includes('"color":"#c9467e","mode":"night"'));
  assert(htmlB.includes('"color":"#1f7a68","mode":"day"'));

  // Alice visits Bob's profile -> receives Bob's theme colours while Alice's own /api/me keeps Alice's theme
  const bobProfForAlice = await (await fetch(`http://127.0.0.1:${srv.port}/api/user/bob_t`, { headers: { Cookie: cA } })).json();
  const aliceMe = await (await fetch(`http://127.0.0.1:${srv.port}/api/me`, { headers: { Cookie: cA } })).json();
  assert.equal(bobProfForAlice.theme_color, "#1f7a68");
  assert.equal(bobProfForAlice.theme_mode, "day");
  assert.equal(aliceMe.me.theme_color, "#c9467e");
  assert.equal(aliceMe.me.theme_mode, "night");
});
