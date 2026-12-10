const test = require("node:test");
const assert = require("node:assert/strict");
const { spawn } = require("node:child_process");
const path = require("node:path");
const fs = require("node:fs");
const os = require("node:os");
const WebSocket = require("ws");

const root = path.resolve(__dirname, "..");

test("security regressions: malformed strokes stay alive and avatar uploads cannot be stolen", async (t) => {
  const port = 3260;
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "hwm-security-"));
  const dbPath = path.join(dir, "hwm.db");
  const uploadsDir = path.join(dir, "uploads");
  const child = spawn(process.execPath, [path.join(root, "server.js")], {
    env: { ...process.env, PORT: String(port), IP: "127.0.0.1", DATABASE_PATH: dbPath, UPLOADS_DIR: uploadsDir },
    stdio: ["ignore", "pipe", "pipe"],
  });
  let out = "", err = "";
  child.stdout.on("data", d => { out += d.toString(); });
  child.stderr.on("data", d => { err += d.toString(); });
  t.after(() => child.kill());

  for (let i = 0; i < 150; i++) {
    if (out.includes(`127.0.0.1:${port}`)) break;
    await new Promise(r => setTimeout(r, 100));
  }
  assert(out.includes(`127.0.0.1:${port}`), err);

  async function register(name) {
    const r = await fetch(`http://127.0.0.1:${port}/api/register`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ name, pass: "secret12" }),
    });
    assert.equal(r.status, 200);
    return r.headers.get("set-cookie").split(";")[0];
  }

  const cookieA = await register("alice_sec");
  const cookieB = await register("bob_sec");
  const png = Buffer.from([0x89,0x50,0x4e,0x47,0x0d,0x0a,0x1a,0x0a,0,0,0,13,73,72,68,82]);
  const upload = await fetch(`http://127.0.0.1:${port}/api/me/avatar`, {
    method: "POST",
    headers: { "Content-Type": "image/png", Cookie: cookieB },
    body: png,
  });
  assert.equal(upload.status, 200);
  const { avatar } = await upload.json();

  const stolen = await fetch(`http://127.0.0.1:${port}/api/me`, {
    method: "PUT",
    headers: { "Content-Type": "application/json", Cookie: cookieA },
    body: JSON.stringify({ avatar }),
  });
  assert.equal(stolen.status, 403);
  assert(fs.existsSync(path.join(uploadsDir, path.basename(avatar))));

  const ws = await new Promise((resolve, reject) => {
    const socket = new WebSocket(`ws://127.0.0.1:${port}/ws`, {
      headers: { Cookie: cookieA, Origin: `http://127.0.0.1:${port}` },
    });
    socket.once("open", () => resolve(socket));
    socket.once("error", reject);
  });
  for (const p of ["x", 5, {}]) ws.send(JSON.stringify({ t: "stroke", p }));
  await new Promise(r => setTimeout(r, 100));
  assert.equal(ws.readyState, WebSocket.OPEN);
  ws.close();

  const page = await fetch(`http://127.0.0.1:${port}/`);
  const csp = page.headers.get("content-security-policy");
  assert.match(csp, /script-src 'self' 'nonce-/);
  assert.match(csp, /style-src 'self' 'unsafe-inline' https:\/\/fonts\.googleapis\.com/);
  assert.match(csp, /font-src 'self' data: https:\/\/fonts\.gstatic\.com/);
  assert.match(csp, /connect-src 'self' ws: wss: blob:/);
  assert.equal(page.headers.get("cross-origin-opener-policy"), "same-origin");
  const nonce = csp.match(/script-src 'self' 'nonce-([^']+)'/)[1];
  const html = await page.text();
  for (const match of html.matchAll(/<script\b([^>]*)>/gi)) {
    if (/\bsrc\s*=/.test(match[1])) continue;
    assert(match[1].includes(`nonce="${nonce}"`), "Every inline script must carry the response nonce");
  }
  assert.match(html, /<script\b[^>]*type="importmap"[^>]*>\{"imports":\{"three":"\/vendor\/three\/build\/three\.module\.js"\}\}<\/script>/);
  const favicon = await fetch(`http://127.0.0.1:${port}/favicon.svg`);
  assert.equal(favicon.status, 200);
});
