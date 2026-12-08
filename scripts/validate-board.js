const fs = require("fs");
const path = require("path");

function validateBoard(board) {
  const errors = [];
  if (!board || !Array.isArray(board.tiles) || !board.tiles.length) {
    return { ok: false, errors: ["Board has no tiles"] };
  }
  const byId = new Map();
  for (const t of board.tiles) {
    if (!t.id) errors.push("Tile missing id");
    if (byId.has(t.id)) errors.push(`Duplicate tile id: ${t.id}`);
    byId.set(t.id, t);
    if (typeof t.x !== "number" || t.x < 0 || t.x > 100 || typeof t.y !== "number" || t.y < 0 || t.y > 100) {
      errors.push(`Tile ${t.id} has invalid percent coords (${t.x}, ${t.y})`);
    }
    if (!Array.isArray(t.next)) errors.push(`Tile ${t.id} missing next[]`);
  }
  if (!byId.has(board.startId)) errors.push(`Missing startId: ${board.startId}`);
  if (!byId.has(board.finishId)) errors.push(`Missing finishId: ${board.finishId}`);

  // 1. No broken links + no dead ends (every non-finish tile has >= 1 outgoing link)
  for (const t of board.tiles) {
    for (const nid of t.next || []) {
      if (!byId.has(nid)) errors.push(`Broken link: ${t.id} -> ${nid}`);
    }
    if (t.id !== board.finishId && (!t.next || t.next.length === 0)) {
      errors.push(`Dead end at non-finish tile: ${t.id}`);
    }
  }

  // 2. Everything reachable from START
  const fromStart = new Set();
  if (byId.has(board.startId)) {
    const q = [board.startId];
    fromStart.add(board.startId);
    while (q.length) {
      const cur = byId.get(q.shift());
      for (const nid of cur.next || []) {
        if (byId.has(nid) && !fromStart.has(nid)) {
          fromStart.add(nid);
          q.push(nid);
        }
      }
    }
    for (const t of board.tiles) {
      if (!fromStart.has(t.id)) errors.push(`Unreachable from START: ${t.id}`);
    }
  }

  // 3. FINISH reachable from every tile (reverse BFS from finishId)
  if (byId.has(board.finishId)) {
    const rev = new Map(board.tiles.map((t) => [t.id, []]));
    for (const t of board.tiles) {
      for (const nid of t.next || []) {
        if (rev.has(nid)) rev.get(nid).push(t.id);
      }
    }
    const canFinish = new Set([board.finishId]);
    const q = [board.finishId];
    while (q.length) {
      const id = q.shift();
      for (const prevId of rev.get(id) || []) {
        if (!canFinish.has(prevId)) {
          canFinish.add(prevId);
          q.push(prevId);
        }
      }
    }
    for (const t of board.tiles) {
      if (!canFinish.has(t.id)) errors.push(`Cannot reach FINISH from tile: ${t.id}`);
    }
  }

  return { ok: errors.length === 0, errors };
}

if (require.main === module) {
  const target = process.argv[2] || path.join(__dirname, "..", "public", "assets", "strawberry-seasons", "board.json");
  const board = JSON.parse(fs.readFileSync(target, "utf8"));
  const res = validateBoard(board);
  if (!res.ok) {
    console.error("Board validation failed:\n" + res.errors.join("\n"));
    process.exit(1);
  }
  console.log(`Board valid: ${board.tiles.length} tiles, start=${board.startId}, finish=${board.finishId}`);
}

module.exports = { validateBoard };
