const fs = require("fs");
const path = require("path");
const { PNG } = require("pngjs");
const { validateBoard } = require("./validate-board");

const MAP_PATH = path.join(__dirname, "..", "public", "assets", "strawberry-seasons", "map", "board-map.png");
const OUT_PATH = path.join(__dirname, "..", "public", "assets", "strawberry-seasons", "board.json");

const RING_CENTERS = {
  snowflake:  { cx: 385, cy: 222 },
  sun:        { cx: 778, cy: 222 },
  maple:      { cx: 225, cy: 445 },
  blossom:    { cx: 248, cy: 795 },
  strawberry: { cx: 730, cy: 725 }
};

function classifyColor([r, g, b]) {
  // White / Rest
  if (r > 235 && g > 235 && b > 235) return "rest";
  // Light blue / Chance
  if (b > r + 20 && b > 215 && g > 205) return "chance";
  // Green / Growth
  if (g > r + 10 && g > b + 20) return "growth";
  // Yellow / Work
  if (r > 230 && g > 215 && b < 190) return "work";
  // Orange / Adventure
  if (r > 230 && g >= 165 && g <= 215 && b < 170) return "adventure";
  // Pink / Friends
  if (r > 225 && b > 175 && g < 220) return "friends";
  return "rest";
}

function assignRing(cx, cy) {
  if (cx < 245 && cy < 145) return "start";
  if (cx > 895 && cy > 895) return "finish";
  let best = "snowflake", bestD = Infinity;
  for (const [name, c] of Object.entries(RING_CENTERS)) {
    const d = Math.hypot(cx - c.cx, cy - c.cy);
    if (d < bestD) { bestD = d; best = name; }
  }
  return best;
}

function nearestPair(listA, listB, biasFn) {
  let best = null, bestScore = Infinity;
  for (const a of listA) {
    for (const b of listB) {
      let d = Math.hypot(a.cx - b.cx, a.cy - b.cy);
      if (biasFn) d += biasFn(a, b);
      if (d < bestScore) { bestScore = d; best = [a, b]; }
    }
  }
  return best;
}

function detectTiles() {
  const img = PNG.sync.read(fs.readFileSync(MAP_PATH));
  const W = img.width, H = img.height, d = img.data;
  const isEdge = (i) => {
    const r = d[i], g = d[i + 1], b = d[i + 2];
    const br = (r + g + b) / 3;
    if (br < 165 && Math.max(r, g, b) - Math.min(r, g, b) < 80) return true;
    if (r < 105 && g < 130 && b < 150) return true;
    return false;
  };

  const vis = new Uint8Array(W * H);
  const q = new Int32Array(W * H);
  const blobs = [];

  for (let y = 2; y < H - 2; y++) {
    for (let x = 2; x < W - 2; x++) {
      const idx = y * W + x;
      if (vis[idx] || isEdge(idx * 4)) continue;
      let h = 0, t = 0;
      q[t++] = idx;
      vis[idx] = 1;
      let sx = 0, sy = 0, sr = 0, sg = 0, sb = 0, cnt = 0;
      let minx = x, maxx = x, miny = y, maxy = y;
      while (h < t) {
        const p = q[h++];
        const px = p % W, py = (p / W) | 0, o = p * 4;
        sx += px; sy += py; sr += d[o]; sg += d[o + 1]; sb += d[o + 2]; cnt++;
        if (px < minx) minx = px; if (px > maxx) maxx = px;
        if (py < miny) miny = py; if (py > maxy) maxy = py;
        if (px > 1 && !vis[p - 1] && !isEdge((p - 1) * 4)) { vis[p - 1] = 1; q[t++] = p - 1; }
        if (px < W - 2 && !vis[p + 1] && !isEdge((p + 1) * 4)) { vis[p + 1] = 1; q[t++] = p + 1; }
        if (py > 1 && !vis[p - W] && !isEdge((p - W) * 4)) { vis[p - W] = 1; q[t++] = p - W; }
        if (py < H - 2 && !vis[p + W] && !isEdge((p + W) * 4)) { vis[p + W] = 1; q[t++] = p + W; }
      }
      const cx = Math.round(sx / cnt), cy = Math.round(sy / cnt);
      const w = maxx - minx + 1, h2 = maxy - miny + 1;
      const rgb = [Math.round(sr / cnt), Math.round(sg / cnt), Math.round(sb / cnt)];
      // Keep tile cells (900..7500 px), filter out striped bridge slivers and sky-blue gaps
      if (cnt < 900 || cnt > 7500) continue;
      if (Math.min(w, h2) < 26 && cnt < 1200) continue;
      if (rgb[0] < 180 && rgb[1] > 195 && rgb[2] > 225 && cnt < 1200) continue;
      blobs.push({ cx, cy, cnt, rgb, ring: assignRing(cx, cy), type: classifyColor(rgb) });
    }
  }

  const groups = { start: [], snowflake: [], sun: [], maple: [], blossom: [], strawberry: [], finish: [] };
  for (const b of blobs) groups[b.ring].push(b);

  groups.start.sort((a, b) => a.cx - b.cx);
  for (const rName of ["snowflake", "sun", "maple", "blossom", "strawberry"]) {
    const c = RING_CENTERS[rName];
    groups[rName].sort((a, b) => Math.atan2(a.cy - c.cy, a.cx - c.cx) - Math.atan2(b.cy - c.cy, b.cx - c.cx));
  }

  // Assign stable IDs
  const prefixes = { start: "st", snowflake: "sf", sun: "su", maple: "mp", blossom: "bl", strawberry: "sb", finish: "fn" };
  const allTiles = [];
  for (const rName of ["start", "snowflake", "sun", "maple", "blossom", "strawberry", "finish"]) {
    groups[rName].forEach((b, i) => {
      b.id = `${prefixes[rName]}-${i + 1}`;
      if (rName === "start") b.type = i === 0 ? "start" : "rest";
      if (rName === "finish") b.type = "finish";
      b.next = [];
      allTiles.push(b);
    });
  }

  // Link linear strips & clockwise rings
  for (let i = 0; i < groups.start.length - 1; i++) groups.start[i].next.push(groups.start[i + 1].id);
  for (const rName of ["snowflake", "sun", "maple", "blossom", "strawberry"]) {
    const arr = groups[rName];
    for (let i = 0; i < arr.length; i++) {
      arr[i].next.push(arr[(i + 1) % arr.length].id);
    }
  }

  // Link START -> Snowflake entry
  const [, sfEntry] = nearestPair([groups.start[groups.start.length - 1]], groups.snowflake);
  groups.start[groups.start.length - 1].next.push(sfEntry.id);

  // Link striped bridges (put bridge target FIRST in next[] so branch 0 advances toward finish)
  const addBridge = (fromList, toList) => {
    const [a, b] = nearestPair(fromList, toList);
    if (!a.next.includes(b.id)) a.next.unshift(b.id);
  };
  addBridge(groups.snowflake, groups.sun);
  addBridge(groups.snowflake, groups.maple);
  addBridge(groups.sun, groups.strawberry);
  addBridge(groups.maple, groups.blossom);
  addBridge(groups.blossom, groups.strawberry);

  // Link Strawberry -> FINISH
  const [sbExit, fnTile] = nearestPair(groups.strawberry, groups.finish);
  if (!sbExit.next.includes(fnTile.id)) sbExit.next.unshift(fnTile.id);

  const board = {
    version: 1,
    width: W,
    height: H,
    startId: groups.start[0].id,
    finishId: groups.finish[0].id,
    tiles: allTiles.map((b) => ({
      id: b.id,
      x: +((b.cx / W) * 100).toFixed(2),
      y: +((b.cy / H) * 100).toFixed(2),
      ring: b.ring,
      type: b.type,
      next: b.next
    }))
  };

  fs.writeFileSync(OUT_PATH, JSON.stringify(board, null, 2));
  const check = validateBoard(board);
  if (!check.ok) {
    console.error("Validation errors:", check.errors);
    process.exit(1);
  }
  console.log(`Detected ${board.tiles.length} tiles -> ${OUT_PATH}`);
  for (const k of Object.keys(groups)) console.log(`  ${k}: ${groups[k].length}`);
}

detectTiles();
