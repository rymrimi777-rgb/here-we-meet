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
