#!/usr/bin/env node
/**
 * Transparent 256x256 sticker & chess piece generator.
 * - Edge flood-fill background removal (flat white or flat green backgrounds)
 * - Anti-halo edge color decontamination
 * - Tight alpha trim + centered square 256x256 PNG export
 * - Updates public/assets/web/manifest.json stickers list
 */
const fs = require("fs");
const path = require("path");
const jpeg = require("jpeg-js");
const { PNG } = require("pngjs");

const root = path.resolve(__dirname, "..");
const srcDir = path.join(root, "assets-source");
const origStickersDir = path.join(root, "public", "assets", "original", "stikers");
const outStickersDir = path.join(root, "public", "assets", "stickers");
const outWebStickersDir = path.join(root, "public", "assets", "web", "stickers");
const outChessPiecesDir = path.join(root, "public", "assets", "chess", "pieces");
const manifestPath = path.join(root, "public", "assets", "web", "manifest.json");

for (const d of [outStickersDir, outWebStickersDir, outChessPiecesDir]) {
  fs.mkdirSync(d, { recursive: true });
}

function decodeImage(filePath) {
  const buf = fs.readFileSync(filePath);
  const ext = path.extname(filePath).toLowerCase();
  if (ext === ".png") {
    const p = PNG.sync.read(buf);
    return { width: p.width, height: p.height, data: Uint8Array.from(p.data) };
  }
  const j = jpeg.decode(buf, { useTArray: true, formatAsRGBA: true });
  return { width: j.width, height: j.height, data: Uint8Array.from(j.data) };
}

function cropImage(img, rect) {
  if (!rect) return img;
  const x0 = Math.max(0, rect.x);
  const y0 = Math.max(0, rect.y);
  const x1 = Math.min(img.width, rect.x + rect.w);
  const y1 = Math.min(img.height, rect.y + rect.h);
  const w = Math.max(1, x1 - x0);
  const h = Math.max(1, y1 - y0);
  const out = new Uint8Array(w * h * 4);
  for (let y = 0; y < h; y++) {
    const srcOff = ((y0 + y) * img.width + x0) * 4;
    const dstOff = y * w * 4;
    out.set(img.data.subarray(srcOff, srcOff + w * 4), dstOff);
  }
  return { width: w, height: h, data: out };
}

function detectBgSample(img) {
  const pts = [
    [0, 0],
    [img.width - 1, 0],
    [0, img.height - 1],
    [img.width - 1, img.height - 1],
  ];
  let r = 0, g = 0, b = 0, n = 0;
  for (const [x, y] of pts) {
    const i = (y * img.width + x) * 4;
    if (img.data[i + 3] > 200) {
      r += img.data[i];
      g += img.data[i + 1];
      b += img.data[i + 2];
      n++;
    }
  }
  if (!n) return { r: 255, g: 255, b: 255, kind: "transparent" };
  r = Math.round(r / n);
  g = Math.round(g / n);
  b = Math.round(b / n);
  const isGreen = g > 140 && g - r > 35 && g - b > 35;
  return { r, g, b, kind: isGreen ? "green" : "white" };
}

function colorDist(r1, g1, b1, r2, g2, b2) {
  const dr = r1 - r2, dg = g1 - g2, db = b1 - b2;
  return Math.sqrt(dr * dr + dg * dg + db * db);
}

function removeBackground(img, tol = 34) {
  const bg = detectBgSample(img);
  if (bg.kind === "transparent") return img;

  // Pad by 2px of background color so edge flood-fill reaches all edges cleanly
  const pw = img.width + 4;
  const ph = img.height + 4;
  const buf = new Uint8Array(pw * ph * 4);
  for (let i = 0; i < pw * ph; i++) {
    buf[i * 4] = bg.r;
    buf[i * 4 + 1] = bg.g;
    buf[i * 4 + 2] = bg.b;
    buf[i * 4 + 3] = 255;
  }
  for (let y = 0; y < img.height; y++) {
    const srcOff = y * img.width * 4;
    const dstOff = ((y + 2) * pw + 2) * 4;
    buf.set(img.data.subarray(srcOff, srcOff + img.width * 4), dstOff);
  }

  const isMatch = (idx) => {
    const off = idx * 4;
    if (buf[off + 3] < 20) return true;
    const r = buf[off], g = buf[off + 1], b = buf[off + 2];
    if (bg.kind === "green") {
      return g > 120 && g - r > 28 && g - b > 28 && colorDist(r, g, b, bg.r, bg.g, bg.b) <= tol * 2.2;
    }
    return colorDist(r, g, b, bg.r, bg.g, bg.b) <= tol;
  };

  // BFS flood fill from outer border
  const bgMask = new Uint8Array(pw * ph);
  const queue = new Int32Array(pw * ph);
  let head = 0, tail = 0;
  const push = (idx) => {
    if (!bgMask[idx] && isMatch(idx)) {
      bgMask[idx] = 1;
      queue[tail++] = idx;
    }
  };
  for (let x = 0; x < pw; x++) {
    push(x);
    push((ph - 1) * pw + x);
  }
  for (let y = 0; y < ph; y++) {
    push(y * pw);
    push(y * pw + (pw - 1));
  }
  while (head < tail) {
    const p = queue[head++];
    const x = p % pw, y = (p - x) / pw;
    if (x > 0) push(p - 1);
    if (x + 1 < pw) push(p + 1);
    if (y > 0) push(p - pw);
    if (y + 1 < ph) push(p + pw);
  }

  for (let i = 0; i < pw * ph; i++) {
    if (bgMask[i]) buf[i * 4 + 3] = 0;
  }

  // Anti-halo pass: soften & unblend 1px bright fringe touching transparent pixels
  const haloTol = tol + 24;
  const out = Uint8Array.from(buf);
  for (let y = 1; y < ph - 1; y++) {
    for (let x = 1; x < pw - 1; x++) {
      const i = y * pw + x;
      if (bgMask[i]) continue;
      const touchesBg = bgMask[i - 1] || bgMask[i + 1] || bgMask[i - pw] || bgMask[i + pw];
      if (!touchesBg) continue;
      const off = i * 4;
      const r = buf[off], g = buf[off + 1], b = buf[off + 2];
      const d = colorDist(r, g, b, bg.r, bg.g, bg.b);
      const chroma = Math.max(r, g, b) - Math.min(r, g, b);
      if (bg.kind === "white" && d <= haloTol && chroma < 30) {
        const aNorm = Math.max(0, Math.min(1, (d - tol * 0.85) / (haloTol - tol * 0.85)));
        if (aNorm <= 0.12) {
          out[off + 3] = 0;
        } else {
          out[off] = Math.max(0, Math.min(255, Math.round((r - (1 - aNorm) * bg.r) / aNorm)));
          out[off + 1] = Math.max(0, Math.min(255, Math.round((g - (1 - aNorm) * bg.g) / aNorm)));
          out[off + 2] = Math.max(0, Math.min(255, Math.round((b - (1 - aNorm) * bg.b) / aNorm)));
          out[off + 3] = Math.round(aNorm * 255);
        }
      } else if (bg.kind === "green" && g > r + 15 && g > b + 15) {
        out[off + 1] = Math.min(g, Math.round((r + b) / 2));
      }
    }
  }

  // Strip the 2px padding
  const stripped = cropImage({ width: pw, height: ph, data: out }, { x: 2, y: 2, w: img.width, h: img.height });

  // Despeckle: remove tiny disconnected noise islands (< 40 pixels)
  const sw = stripped.width, sh = stripped.height;
  const seen = new Uint8Array(sw * sh);
  const compQueue = new Int32Array(sw * sh);
  for (let i = 0; i < sw * sh; i++) {
    if (seen[i] || stripped.data[i * 4 + 3] <= 12) continue;
    let ch = 0, ct = 0;
    seen[i] = 1;
    compQueue[ct++] = i;
    while (ch < ct) {
      const p = compQueue[ch++];
      const px = p % sw, py = (p - px) / sw;
      for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1], [1, 1], [-1, -1], [1, -1], [-1, 1]]) {
        const nx = px + dx, ny = py + dy;
        if (nx >= 0 && nx < sw && ny >= 0 && ny < sh) {
          const ni = ny * sw + nx;
          if (!seen[ni] && stripped.data[ni * 4 + 3] > 12) {
            seen[ni] = 1;
            compQueue[ct++] = ni;
          }
        }
      }
    }
    if (ct < 30) {
      for (let k = 0; k < ct; k++) stripped.data[compQueue[k] * 4 + 3] = 0;
    }
  }
  return stripped;
}

function trimAndCenterSquare(img, size = 256, padRatio = 0.06) {
  let minX = img.width, minY = img.height, maxX = -1, maxY = -1;
  for (let y = 0; y < img.height; y++) {
    for (let x = 0; x < img.width; x++) {
      if (img.data[(y * img.width + x) * 4 + 3] > 12) {
        if (x < minX) minX = x;
        if (x > maxX) maxX = x;
        if (y < minY) minY = y;
        if (y > maxY) maxY = y;
      }
    }
  }
  if (maxX < minX || maxY < minY) throw new Error("Empty image after background removal");
  const trimmed = cropImage(img, { x: minX, y: minY, w: maxX - minX + 1, h: maxY - minY + 1 });

  const maxDim = Math.round(size * (1 - 2 * padRatio));
  const scale = Math.min(maxDim / trimmed.width, maxDim / trimmed.height);
  const dstW = Math.max(1, Math.round(trimmed.width * scale));
  const dstH = Math.max(1, Math.round(trimmed.height * scale));
  const offX = Math.floor((size - dstW) / 2);
  const offY = Math.floor((size - dstH) / 2);

  const out = Buffer.alloc(size * size * 4);
  for (let dy = 0; dy < dstH; dy++) {
    const sy = ((dy + 0.5) / dstH) * trimmed.height - 0.5;
    const y0 = Math.max(0, Math.floor(sy));
    const y1 = Math.min(trimmed.height - 1, y0 + 1);
    const fy = Math.max(0, sy - y0);
    for (let dx = 0; dx < dstW; dx++) {
      const sx = ((dx + 0.5) / dstW) * trimmed.width - 0.5;
      const x0 = Math.max(0, Math.floor(sx));
      const x1 = Math.min(trimmed.width - 1, x0 + 1);
      const fx = Math.max(0, sx - x0);

      const i00 = (y0 * trimmed.width + x0) * 4;
      const i10 = (y0 * trimmed.width + x1) * 4;
      const i01 = (y1 * trimmed.width + x0) * 4;
      const i11 = (y1 * trimmed.width + x1) * 4;

      const w00 = (1 - fx) * (1 - fy), w10 = fx * (1 - fy), w01 = (1 - fx) * fy, w11 = fx * fy;
      const a = trimmed.data[i00 + 3] * w00 + trimmed.data[i10 + 3] * w10 + trimmed.data[i01 + 3] * w01 + trimmed.data[i11 + 3] * w11;
      if (a < 1) continue;
      const pr = trimmed.data[i00] * trimmed.data[i00 + 3] * w00 + trimmed.data[i10] * trimmed.data[i10 + 3] * w10 + trimmed.data[i01] * trimmed.data[i01 + 3] * w01 + trimmed.data[i11] * trimmed.data[i11 + 3] * w11;
      const pg = trimmed.data[i00 + 1] * trimmed.data[i00 + 3] * w00 + trimmed.data[i10 + 1] * trimmed.data[i10 + 3] * w10 + trimmed.data[i01 + 1] * trimmed.data[i01 + 3] * w01 + trimmed.data[i11 + 1] * trimmed.data[i11 + 3] * w11;
      const pb = trimmed.data[i00 + 2] * trimmed.data[i00 + 3] * w00 + trimmed.data[i10 + 2] * trimmed.data[i10 + 3] * w10 + trimmed.data[i01 + 2] * trimmed.data[i01 + 3] * w01 + trimmed.data[i11 + 2] * trimmed.data[i11 + 3] * w11;

      const outIdx = ((offY + dy) * size + (offX + dx)) * 4;
      out[outIdx] = Math.round(pr / a);
      out[outIdx + 1] = Math.round(pg / a);
      out[outIdx + 2] = Math.round(pb / a);
      out[outIdx + 3] = Math.round(a);
    }
  }

  const png = new PNG({ width: size, height: size });
  png.data = out;
  return PNG.sync.write(png);
}

function checkWhiteHalo(pngBuf) {
  const png = PNG.sync.read(pngBuf);
  const { width: w, height: h, data } = png;
  let fringeCount = 0;
  for (let y = 1; y < h - 1; y++) {
    for (let x = 1; x < w - 1; x++) {
      const i = (y * w + x) * 4;
      if (data[i + 3] < 200) continue;
      const nearEmpty = data[i - 4 + 3] === 0 || data[i + 4 + 3] === 0 || data[i - w * 4 + 3] === 0 || data[i + w * 4 + 3] === 0;
      if (!nearEmpty) continue;
      const r = data[i], g = data[i + 1], b = data[i + 2];
      if (r > 235 && g > 235 && b > 235) fringeCount++;
    }
  }
  return fringeCount;
}

function processToTargets(img, rect, targets, tol = 34) {
  const cropped = cropImage(img, rect);
  const clean = removeBackground(cropped, tol);
  const pngBuf = trimAndCenterSquare(clean, 256, 0.06);
  const halo = checkWhiteHalo(pngBuf);
  for (const t of targets) fs.writeFileSync(t, pngBuf);
  return { halo, bytes: pngBuf.length };
}

function run() {
  const summary = [];

  // 1. Source character stickers (Pompompurin, Chococat)
  for (const name of ["pompompurin", "chococat"]) {
    const src = path.join(srcDir, `${name}.jpeg`);
    if (!fs.existsSync(src)) continue;
    const img = decodeImage(src);
    const res = processToTargets(img, null, [
      path.join(outStickersDir, `${name}.png`),
      path.join(outWebStickersDir, `${name}.png`),
    ]);
    summary.push({ name: `sticker:${name}`, ...res });
  }

  // 2. Existing JPG/PNG stickers in public/assets/original/stikers/
  const origMap = [
    ["06deb194dd45cc1c2975ad4c57163d94.jpg", "melody.png"],
    ["0e9e65379403e0378ce98f87ed9b3113.jpg", "tuxedosam.png"],
    ["1962d188303715568485b5f12e6ad96e.jpg", "keroppi.png"],
    ["21be84fe815cc7acaceb26d487222c8a.jpg", "kitty-strawberry.png"],
    ["a93d2ce016c8953c646ef21cbccde0ab.jpg", "keroppi-party.png"],
    ["cce8864fb57d9f9eb5664600aca42ae3.jpg", "kitty-car.png"],
    ["telecharger.png", "keroppi-small.png"],
  ];
  for (const [srcFile, outName] of origMap) {
    const src = path.join(origStickersDir, srcFile);
    if (!fs.existsSync(src)) continue;
    const img = decodeImage(src);
    const res = processToTargets(img, null, [
      path.join(outStickersDir, outName),
      path.join(outWebStickersDir, outName),
    ]);
    summary.push({ name: `orig:${outName}`, ...res });
  }

  // 3. Pink chess sprite sheet -> chess pieces + reusable site stickers
  const sheetPath = path.join(srcDir, "chess-sprite-sheet-pink.jpeg");
  if (fs.existsSync(sheetPath)) {
    const sheet = decodeImage(sheetPath);
    const crops = [
      // Chess pieces (and sticker aliases)
      { piece: "bK.png", sticker: "badtz-maru.png", rect: { x: 472, y: 76, w: 88, h: 130 }, tol: 32 },
      { piece: "wK.png", sticker: "hello-kitty-crown.png", rect: { x: 472, y: 204, w: 86, h: 108 }, tol: 30 },
      { piece: "bQ.png", sticker: "chococat-crown.png", rect: { x: 464, y: 314, w: 94, h: 82 }, tol: 32 },
      { piece: "wQ.png", sticker: "cinnamoroll.png", rect: { x: 462, y: 396, w: 120, h: 94 }, tol: 24 },
      { piece: "bP.png", sticker: "kuromi.png", rect: { x: 462, y: 494, w: 74, h: 65 }, tol: 32 },
      { piece: "wP.png", sticker: "my-melody-head.png", rect: { x: 432, y: 572, w: 58, h: 62 }, tol: 30 },
      { piece: "wR.png", sticker: "pompompurin-mini.png", rect: { x: 28, y: 642, w: 69, h: 68 }, tol: 32 },
      { piece: "bR.png", sticker: "tuxedosam-mini.png", rect: { x: 37, y: 710, w: 61, h: 60 }, tol: 32 },
      { piece: "wN.png", sticker: "pochacco.png", rect: { x: 282, y: 634, w: 66, h: 80 }, tol: 30 },
      { piece: "bN.png", sticker: "keroppi-mini.png", rect: { x: 168, y: 648, w: 58, h: 68 }, tol: 32 },
      { piece: "wB.png", sticker: "little-twin-stars.png", rect: { x: 520, y: 556, w: 78, h: 84 }, tol: 28 },
      { piece: "bB.png", sticker: "pink-sheep.png", rect: { x: 460, y: 635, w: 62, h: 80 }, tol: 26 },
      { piece: null, sticker: "little-twin-stars-kiki.png", rect: { x: 607, y: 551, w: 78, h: 95 }, tol: 28 },
    ];
    for (const c of crops) {
      const targets = [];
      if (c.piece) targets.push(path.join(outChessPiecesDir, c.piece));
      if (c.sticker) {
        targets.push(path.join(outStickersDir, c.sticker));
        targets.push(path.join(outWebStickersDir, c.sticker));
      }
      const res = processToTargets(sheet, c.rect, targets, c.tol);
      summary.push({ name: `sheet:${c.piece || c.sticker}`, ...res });
    }
  }

  // 4. Update manifest.json stickers list with all exported PNGs
  if (fs.existsSync(manifestPath)) {
    const manifest = JSON.parse(fs.readFileSync(manifestPath, "utf8"));
    const preferredOrder = [
      "melody.png",
      "tuxedosam.png",
      "keroppi.png",
      "kitty-strawberry.png",
      "keroppi-party.png",
      "kitty-car.png",
      "keroppi-small.png",
      "pompompurin.png",
      "chococat.png",
      "kuromi.png",
      "cinnamoroll.png",
      "hello-kitty-crown.png",
      "badtz-maru.png",
      "chococat-crown.png",
      "pochacco.png",
      "little-twin-stars.png",
      "little-twin-stars-kiki.png",
      "pink-sheep.png",
      "my-melody-head.png",
    ];
    const allFiles = fs.readdirSync(outWebStickersDir).filter((f) => f.endsWith(".png"));
    const ordered = [
      ...preferredOrder.filter((f) => allFiles.includes(f)),
      ...allFiles.filter((f) => !preferredOrder.includes(f)).sort(),
    ];
    manifest.stickers = ordered.map((f) => `stickers/${f}`);
    fs.writeFileSync(manifestPath, JSON.stringify(manifest, null, 1) + "\n");
  }

  console.log("Generated transparent 256x256 PNGs:");
  for (const s of summary) {
    console.log(` - ${s.name.padEnd(32)} ${String(s.bytes).padStart(6)} bytes  haloPx=${s.halo}`);
  }
}

run();
