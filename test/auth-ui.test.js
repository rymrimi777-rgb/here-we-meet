const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");

test("account gate exposes an editable password field and show/hide control", () => {
  const root = path.resolve(__dirname, "..");
  const app = fs.readFileSync(path.join(root, "public/app.js"), "utf8");

  assert.match(app, /id="auth-form"/);
  assert.match(app, /id="gp"[^>]*type="password"/);
  assert.match(app, /autocomplete="new-password"/);
  assert.match(app, /id="gp-toggle"/);
  assert.match(app, /gp\.disabled=false/);
  assert.match(app, /gp\.readOnly=false/);
  assert.match(app, /minlength="8"/);
  assert.match(app, /Password needs 8\+ characters/);
});

test("support and badges are wired into profile, menu, and Ko-fi status", () => {
  const root = path.resolve(__dirname, "..");
  const app = fs.readFileSync(path.join(root, "public/app.js"), "utf8");
  const html = fs.readFileSync(path.join(root, "public/index.html"), "utf8");
  const server = fs.readFileSync(path.join(root, "server.js"), "utf8");

  assert.match(app, /async function support\(\)/);
  assert.match(app, /copy-kofi/);
  assert.match(app, /badge-supporter/);
  assert.match(app, /badge-developer/);
  assert.match(html, /support:\["Support"/);
  assert.match(server, /KO_FI_VERIFICATION_TOKEN/);
  assert.match(server, /Ko-fi verification is not configured/);
  assert.match(server, /memberships/);
});

test("developer badge is visible in My Corner and profile", () => {
  const root = path.resolve(__dirname, "..");
  const app = fs.readFileSync(path.join(root, "public/app.js"), "utf8");
  const server = fs.readFileSync(path.join(root, "server.js"), "utf8");

  assert.match(app, /<b>\$\{esc\(me\.name\)\}<\/b>\$\{me\.developer\?/);
  assert.match(app, /badge-developer.*Developer/);
  assert.match(server, /developerNames/);
  assert.match(server, /developer:developerNames\.has/);
});

test("Game Plaza includes a centered how-to-play guide for every catalog game", () => {
  const root = path.resolve(__dirname, "..");
  const app = fs.readFileSync(path.join(root, "public/app.js"), "utf8");
  const ss = fs.readFileSync(path.join(root, "public/strawberry-seasons.js"), "utf8");

  assert.match(app, /id="game-guide"/);
  assert.match(app, /How to play \$\{esc/);
  assert.match(app, /GAME_GUIDES/);
  for (const game of ["chess", "strawberry-seasons", "jigsaw", "coloring", "memory", "difference", "crossword", "quiz"]) {
    assert.match(app, new RegExp(game.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")));
  }
  assert.match(ss, /How to play Strawberry Seasons/);
  assert.match(ss, /highest final score wins/);
});
