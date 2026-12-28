"use strict";
// Clicker Generator v6 — original code and design.
// Layered element editor (image/logo, presets, text, shapes, icons)
// rasterized to a small color palette, then exported as multicolor
// 3MF / STL / OpenSCAD using mesh.js. All geometry in millimeters.

// ---------- small helpers ----------
function clamp(v, lo, hi) { return Math.min(hi, Math.max(lo, v)); }
function hexToRgb(hex) {
  const n = parseInt(String(hex).replace("#", ""), 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}
function rgbToHex(r, g, b) {
  const p = (v) => clamp(Math.round(v), 0, 255).toString(16).padStart(2, "0");
  return "#" + p(r) + p(g) + p(b);
}
let uidCounter = 1;
function uid() { return "el" + (uidCounter++) + "_" + Math.random().toString(36).slice(2, 7); }

// ---------- palette quantization (deterministic k-means) ----------
function quantize(pixels, colorCount) {
  const solid = pixels.filter(Boolean);
  if (!solid.length) return { palette: [], cells: pixels.map(() => -1) };
  const freq = new Map();
  for (const [r, g, b] of solid) {
    const k = (r >> 4) + "," + (g >> 4) + "," + (b >> 4);
    freq.set(k, (freq.get(k) || 0) + 1);
  }
  const seeds = [...freq.entries()].sort((a, b) => b[1] - a[1])
    .slice(0, colorCount)
    .map(([k]) => k.split(",").map((v) => Number(v) * 16 + 8));
  while (seeds.length < colorCount) seeds.push(solid[seeds.length % solid.length].slice());
  let centers = seeds;
  let assign = new Array(pixels.length).fill(-1);
  for (let iter = 0; iter < 12; iter++) {
    const sums = centers.map(() => [0, 0, 0, 0]);
    pixels.forEach((px, i) => {
      if (!px) { assign[i] = -1; return; }
      let best = 0, bestD = Infinity;
      centers.forEach((c, ci) => {
        const d = (px[0] - c[0]) ** 2 + (px[1] - c[1]) ** 2 + (px[2] - c[2]) ** 2;
        if (d < bestD) { bestD = d; best = ci; }
      });
      assign[i] = best;
      const s = sums[best]; s[0] += px[0]; s[1] += px[1]; s[2] += px[2]; s[3]++;
    });
    centers = centers.map((c, ci) => {
      const s = sums[ci];
      return s[3] ? [s[0] / s[3], s[1] / s[3], s[2] / s[3]] : c;
    });
  }
  const used = [...new Set(assign.filter((a) => a >= 0))].sort((a, b) => a - b);
  const remap = new Map(used.map((old, i) => [old, i]));
  return {
    palette: used.map((old) => rgbToHex(...centers[old])),
    cells: assign.map((a) => (a < 0 ? -1 : remap.get(a))),
  };
}
function smoothCells(cells, w, h) {
  const out = cells.slice();
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const i = y * w + x, me = cells[i];
    if (me < 0) continue;
    const counts = new Map();
    for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
      const nx = x + dx, ny = y + dy;
      if (nx < 0 || ny < 0 || nx >= w || ny >= h) continue;
      const v = cells[ny * w + nx];
      if (v >= 0) counts.set(v, (counts.get(v) || 0) + 1);
    }
    for (const [v, n] of counts) if (v !== me && n >= 3) out[i] = v;
  }
  return out;
}
function runsOf(cells, w, h) {
  const runs = [];
  for (let y = 0; y < h; y++) {
    let x = 0;
    while (x < w) {
      const c = cells[y * w + x];
      if (c < 0) { x++; continue; }
      let len = 1;
      while (x + len < w && cells[y * w + x + len] === c) len++;
      runs.push({ color: c, x, y, len });
      x += len;
    }
  }
  return runs;
}
const FILAMENT_COLORS = ["#ffffff", "#000000", "#e63946", "#f97316", "#ffd23f",
  "#22c55e", "#2563eb", "#8b5cf6", "#ec4899", "#8d6e63", "#9ca3af", "#06b6d4"];
function snapToFilaments(palette) {
  return palette.map((hex) => {
    const [r, g, b] = hexToRgb(hex);
    let best = FILAMENT_COLORS[0], bestD = Infinity;
    for (const f of FILAMENT_COLORS) {
      const [fr, fg, fb] = hexToRgb(f);
      const d = (r - fr) ** 2 + (g - fg) ** 2 + (b - fb) ** 2;
      if (d < bestD) { bestD = d; best = f; }
    }
    return best;
  });
}
function adjustPixel(r, g, b, brightness, contrast) {
  const f = (259 * (contrast + 255)) / (255 * (259 - contrast));
  const adj = (v) => clamp(f * (v + brightness - 128) + 128, 0, 255);
  return [adj(r), adj(g), adj(b)];
}

// ---------- built-in pixel presets (original patterns) ----------
const PRESETS = {
  heart: { label: "❤️ לב", palette: ["#e63946"], rows: [
    ".XX...XX.", "XXXX.XXXX", "XXXXXXXXX", "XXXXXXXXX",
    ".XXXXXXX.", "..XXXXX..", "...XXX...", "....X...."] },
  smiley: { label: "😀 סמיילי", palette: ["#ffd23f", "#222222"], rows: [
    "..XXXXX..", ".XXXXXXX.", "XXoXXXoXX", "XXXXXXXXX",
    "XoXXXXXoX", "XXoooooXX", ".XXXXXXX.", "..XXXXX.."] },
  star: { label: "⭐ כוכב", palette: ["#ffb020"], rows: [
    "....X....", "....X....", "...XXX...", "XXXXXXXXX",
    ".XXXXXXX.", "..XXXXX..", ".XX...XX.", "XX.....XX"] },
  bolt: { label: "⚡ ברק", palette: ["#ffe600", "#2563eb"], rows: [
    "....XXXX.", "...XXXX..", "..XXXX...", ".XXXXXX..",
    "....XXX..", "...XXX...", "..XX.....", ".XX......"] },
  crown: { label: "👑 כתר", palette: ["#ffb020", "#e63946"], rows: [
    "X...X...X", "XX..X..XX", "XXX.X.XXX", "XXXXXXXXX",
    "XoXXoXXoX", "XXXXXXXXX", ".XXXXXXX.", "........."] },
  mushroom: { label: "🍄 פטרייה", palette: ["#e63946", "#ffffff", "#f2d5a0"], rows: [
    "..XXXXX..", ".XoXXXoX.", "XXoXXXoXX", "XXXXXXXXX",
    "...bbb...", "...bbb...", "..bbbbb..", "........."] },
  rocket: { label: "🚀 רקטה", palette: ["#cbd5e1", "#e63946", "#2563eb"], rows: [
    "....X....", "...XXX...", "...XoX...", "...XXX...",
    "..XXXXX..", ".ooXXXoo.", "oo.XXX.oo", "....b...."] },
  cat: { label: "🐱 חתול", palette: ["#f59e0b", "#222222"], rows: [
    "XX.....XX", "XXX...XXX", "XXXXXXXXX", "XoXXXXXoX",
    "XXXXXXXXX", "XXXoooXXX", ".XXXXXXX.", "..X...X.."] },
  flower: { label: "🌸 פרח", palette: ["#ec4899", "#ffd23f", "#22c55e"], rows: [
    "..XX.XX..", ".XXXXXXX.", "XX.ooo.XX", "XX.ooo.XX",
    ".XXXXXXX.", "..XX.XX..", "....b....", "...bbb..."] },
  ghost: { label: "👻 רוח", palette: ["#e2e8f0", "#222222"], rows: [
    "..XXXXX..", ".XXXXXXX.", "XXoXXXoXX", "XXXXXXXXX",
    "XXXXXXXXX", "XXXXXXXXX", "XXXXXXXXX", "X.XX.XX.X"] },
  dice: { label: "🎲 קובייה", palette: ["#f1f5f9", "#e63946"], rows: [
    "XXXXXXXXX", "XoXXXXXoX", "XXXXXXXXX", "XXXXoXXXX",
    "XXXXXXXXX", "XoXXXXXoX", "XXXXXXXXX", "........."] },
  note: { label: "🎵 תו", palette: ["#8b5cf6"], rows: [
    ".....XXXX", ".....X..X", ".....X...", ".....X...",
    ".....X...", "..XXXX...", ".XXXXXX..", "..XXXX..."] },
  snowflake: { label: "❄️ פתית שלג", palette: ["#38bdf8"], rows: [
    "X...X...X", ".X..X..X.", "..X.X.X..", "...XXX...",
    "XXXXXXXXX", "...XXX...", "..X.X.X..", ".X..X..X."] },
  pumpkin: { label: "🎃 דלעת", palette: ["#f97316", "#222222", "#22c55e"], rows: [
    "....b....", "..XXXXX..", ".XXXXXXX.", "XXoXXXoXX",
    "XXXXXXXXX", "XooXXXooX", ".XoooooX.", "..XXXXX.."] },
  tree: { label: "🎄 עץ", palette: ["#16a34a", "#f59e0b", "#8d6e63"], rows: [
    "....o....", "...XXX...", "..XXXXX..", ".XXXXXXX.",
    "XXXXXXXXX", "..XXXXX..", "....b....", "...bbb..."] },
  egg: { label: "🥚 ביצה", palette: ["#ec4899", "#ffd23f", "#38bdf8"], rows: [
    "...XXX...", "..XoXoX..", ".XXXXXXX.", "XbXbXbXbX",
    "XXXXXXXXX", ".XoXoXoX.", "..XXXXX..", "...XXX..."] },
  dreidel: { label: "🕎 סביבון", palette: ["#2563eb", "#ffd23f"], rows: [
    "....X....", "...XXX...", ".XXXXXXX.", "XXoXXXoXX",
    "XXXXXXXXX", ".XXXXXXX.", "..XXXXX..", "....X...."] },
  soccer: { label: "⚽ כדורגל", palette: ["#f8fafc", "#222222"], rows: [
    "..XXXXX..", ".XXoXoXX.", "XoXXXXXoX", "XXXoooXXX",
    "XoXXXXXoX", ".XXoXoXX.", "..XXXXX..", "........."] },
  paw: { label: "🐾 כף רגל", palette: ["#8d6e63"], rows: [
    ".XX...XX.", "XXX...XXX", ".XX...XX.", "XX.....XX",
    "XXX...XXX", ".XXXXXXX.", "XXXXXXXXX", ".XXXXXXX."] },
  butterfly: { label: "🦋 פרפר", palette: ["#8b5cf6", "#ec4899"], rows: [
    "XX..X..XX", "XXX.X.XXX", "XoXXoXXoX", ".XXXXXXX.",
    ".XXXXXXX.", "XoXXoXXoX", "XXX.X.XXX", "XX..X..XX"] },
  sun: { label: "☀️ שמש", palette: ["#ffd23f", "#f97316"], rows: [
    "X...X...X", ".X.XXX.X.", "..XoXoX..", "XXoooooXX",
    "XXoooooXX", "..XoXoX..", ".X.XXX.X.", "X...X...X"] },
  moon: { label: "🌙 ירח", palette: ["#ffd23f"], rows: [
    "...XXXX..", "..XX.....", ".XX......", ".XX......",
    ".XX......", "..XX.....", "...XXXX..", "........."] },
};
const PRESET_CATEGORIES = {
  "הכול": null,
  "חגים": ["snowflake", "pumpkin", "tree", "egg", "dreidel", "crown"],
  "חמוד": ["heart", "smiley", "cat", "flower", "ghost", "mushroom", "paw", "butterfly"],
  "סמלים": ["star", "bolt", "note", "dice", "rocket", "soccer", "sun", "moon"],
};
function presetCharIndex(ch) { return ch === "o" ? 1 : ch === "b" ? 2 : 0; }
function presetGrid(name, targetW) {
  const p = PRESETS[name] || PRESETS.heart;
  const sw = p.rows[0].length, sh = p.rows.length;
  const w = targetW, h = Math.max(4, Math.round(targetW * sh / sw));
  const cells = [];
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const ch = p.rows[Math.floor(y * sh / h)][Math.floor(x * sw / w)];
    cells.push(ch === "." ? -1 : Math.min(presetCharIndex(ch), p.palette.length - 1));
  }
  return { w, h, cells, palette: p.palette.slice() };
}

// ---------- shapes & fonts ----------
const BODY_SHAPES = [
  ["outline", "✂️ מתאר"], ["rounded", "▢ מעוגל"], ["circle", "⭕ עיגול"],
  ["square", "⬜ ריבוע"], ["heart", "❤️ לב"], ["star", "⭐ כוכב"],
  ["polygon", "⬟ מצולע"], ["shield", "🛡️ מגן"], ["arch", "🌈 קשת"],
  ["hexagon", "⬡ משושה"], ["diamond", "💎 יהלום"], ["oval", "🥚 אליפסה"],
  ["triangle", "🔺 משולש"], ["cloud", "☁️ ענן"],
];
const SHAPES = BODY_SHAPES.map(([s]) => s).filter((s) => s !== "rounded" && s !== "outline");
const FONTS = {
  bold: { css: "bold Arial, sans-serif", scad: "Liberation Sans:style=Bold" },
  rounded: { css: "bold 'Arial Rounded MT Bold', Arial, sans-serif", scad: "Liberation Sans:style=Bold" },
  serif: { css: "bold Georgia, serif", scad: "Liberation Serif:style=Bold" },
  mono: { css: "bold 'Courier New', monospace", scad: "Liberation Mono:style=Bold" },
  hand: { css: "'Comic Sans MS', cursive", scad: "Liberation Sans:style=Italic" },
};
function starPoints(outer, inner, n = 5) {
  const pts = [];
  for (let i = 0; i < n * 2; i++) {
    const r = i % 2 === 0 ? outer : inner;
    const a = (Math.PI / n) * i - Math.PI / 2;
    pts.push([r * Math.cos(a), r * Math.sin(a)]);
  }
  return pts;
}
function heartPoints(size, steps = 56) {
  const pts = [];
  for (let i = 0; i < steps; i++) {
    const t = (i / steps) * Math.PI * 2;
    const x = 16 * Math.pow(Math.sin(t), 3);
    const y = 13 * Math.cos(t) - 5 * Math.cos(2 * t) - 2 * Math.cos(3 * t) - Math.cos(4 * t);
    pts.push([(x / 34) * size, (y / 34) * size]);
  }
  return pts;
}
function hexPoints(r) {
  const pts = [];
  for (let i = 0; i < 6; i++) {
    const a = (Math.PI / 3) * i + Math.PI / 6;
    pts.push([r * Math.cos(a), r * Math.sin(a)]);
  }
  return pts;
}
// polygon points for a shape, width = size, height = sizeY (default size), y up
function shapePoints(shape, size, sizeY, opts) {
  const sy = sizeY || size;
  const rx = size / 2, ry = sy / 2;
  const scaleY = (pts) => pts.map(([x, y]) => [x, y * sy / size]);
  if (shape === "circle" || shape === "oval") {
    const pts = [];
    for (let i = 0; i < 64; i++) {
      const a = i / 64 * Math.PI * 2;
      pts.push([rx * Math.cos(a), ry * (shape === "oval" ? 0.78 : 1) * Math.sin(a)]);
    }
    return pts;
  }
  if (shape === "diamond") return [[0, ry], [rx * 0.72, 0], [0, -ry], [-rx * 0.72, 0]];
  if (shape === "triangle") return [[0, ry], [rx * 0.92, -ry * 0.78], [-rx * 0.92, -ry * 0.78]];
  if (shape === "cloud") {
    const pts = [];
    const bumps = [[-0.55, -0.1, 0.34], [-0.2, 0.18, 0.42], [0.25, 0.22, 0.46], [0.58, -0.08, 0.32]];
    for (let i = 0; i <= 80; i++) {
      const a = i / 80 * Math.PI * 2;
      let rr = 0.3;
      for (const [bx, by, br] of bumps) {
        const d = Math.hypot(Math.cos(a) - bx, Math.sin(a) - by);
        rr = Math.max(rr, br + 0.55 - d * 0.55);
      }
      pts.push([Math.cos(a) * rr * size * 0.62, Math.sin(a) * rr * sy * 0.55]);
    }
    return pts;
  }
  if (shape === "square" || shape === "rounded") {
    const c = Math.min(size, sy) * (shape === "rounded" ? 0.22 : 0.1);
    const pts = [];
    for (const [cx, cy, start] of [[rx - c, ry - c, 0], [-rx + c, ry - c, 90],
      [-rx + c, -ry + c, 180], [rx - c, -ry + c, 270]]) {
      for (let i = 0; i <= 6; i++) {
        const a = (start + i / 6 * 90) * Math.PI / 180;
        pts.push([cx + c * Math.cos(a), cy + c * Math.sin(a)]);
      }
    }
    return pts;
  }
  if (shape === "polygon") {
    const n = clamp((opts && opts.sides) || 6, 5, 10);
    const pts = [];
    for (let i = 0; i < n; i++) {
      const a = (Math.PI * 2 / n) * i - Math.PI / 2;
      pts.push([rx * Math.cos(a), ry * Math.sin(a)]);
    }
    return pts;
  }
  if (shape === "shield") {
    const pts = [[-rx, ry * 0.85], [rx, ry * 0.85], [rx, ry * 0.1]];
    for (let i = 1; i <= 10; i++) {
      const t = i / 10;
      pts.push([rx * (1 - t * t) * Math.cos(t * Math.PI / 2) + 0 * t,
        ry * 0.1 - ry * 1.05 * t * t]);
    }
    pts.push([0, -ry]);
    for (let i = 10; i >= 1; i--) {
      const t = i / 10;
      pts.push([-rx * (1 - t * t) * Math.cos(t * Math.PI / 2),
        ry * 0.1 - ry * 1.05 * t * t]);
    }
    pts.push([-rx, ry * 0.1]);
    return pts;
  }
  if (shape === "arch") {
    const pts = [[-rx, -ry], [rx, -ry], [rx, 0]];
    for (let i = 1; i <= 24; i++) {
      const a = (i / 24) * Math.PI;
      pts.push([rx * Math.cos(a), ry * Math.sin(a)]);
    }
    pts.push([-rx, 0]);
    return pts;
  }
  if (shape === "hexagon") return scaleY(hexPoints(rx));
  if (shape === "star") return scaleY(starPoints(rx, rx * 0.48));
  return scaleY(heartPoints(size));
}
// SVG path (y down) for shape centered at origin
function shapePath(shape, size, sizeY) {
  const pts = shapePoints(shape, size, sizeY).map(([x, y]) => [x, -y]);
  return pts.map(([x, y], i) =>
    `${i === 0 ? "M" : "L"} ${x.toFixed(2)} ${y.toFixed(2)}`).join(" ") + " Z";
}
function pointInPolygon(x, y, pts) {
  let inside = false;
  for (let i = 0, j = pts.length - 1; i < pts.length; j = i++) {
    const [xi, yi] = pts[i], [xj, yj] = pts[j];
    if ((yi > y) !== (yj > y) && x < (xj - xi) * (y - yi) / (yj - yi) + xi) inside = !inside;
  }
  return inside;
}

// ---------- state ----------
function makeElement(type, props) {
  return Object.assign({
    id: uid(), type, name: type, x: 0, y: 0, size: 30, rotation: 0,
    flipX: false, flipY: false, visible: true,
    color: "#e63946", text: "", font: "bold", shape: "heart",
    preset: "heart", src: null, aspect: 1,
  }, props || {});
}
function defaultState() {
  const heart = makeElement("shape", {
    name: "לב", shape: "heart", color: "#e63946", size: 27, y: 8,
  });
  const text = makeElement("text", {
    name: "טקסט", text: "ינאי", color: "#2563eb", size: 11, y: -14,
  });
  return {
    version: 5, customized: false,
    body: {
      shape: "rounded", width: 52, depth: 46, thickness: 5, artHeight: 1.6,
      color: "#ffffff", mx: true, keychain: false, keychainPos: "top",
      cap: true, capColor: "#ffb020", lockSize: true, polygonSides: 6,
      relief: "raised", socketSize: 14, stemScale: 100,
      bottomText: "", bottomColor: "#2563eb",
      texture: { type: "none", color: "#dbeafe", gap: 6 },
    },
    art: {
      resolution: 56, maxColors: 6, brightness: 0, contrast: 0,
      bgTolerance: 14, smooth: true, lock: false, paletteOverrides: [],
      rotation: 0,
    },
    elements: [heart, text],
    selectedId: heart.id,
  };
}
function elementHeight(el) {
  if (el.type === "image") return el.size / Math.max(0.1, el.aspect || 1);
  if (el.type === "preset") {
    const p = PRESETS[el.preset] || PRESETS.heart;
    return el.size * p.rows.length / p.rows[0].length;
  }
  if (el.type === "text") return el.size * 0.85;
  return el.size * 0.92;
}
function elementWidth(el) {
  if (el.type === "text") return Math.max(el.size, el.size * 0.62 * (el.text || "").length);
  return el.size;
}
function serializeState(state) {
  return JSON.stringify(state);
}
function deserializeState(json) {
  const s = typeof json === "string" ? JSON.parse(json) : json;
  if (!s || !s.body || !Array.isArray(s.elements)) throw new Error("קובץ פרויקט לא תקין");
  const d = defaultState();
  const out = {
    version: 5,
    customized: !!s.customized,
    body: Object.assign({}, d.body, s.body,
      { texture: Object.assign({}, d.body.texture, (s.body || {}).texture) }),
    art: Object.assign({}, d.art, s.art),
    elements: s.elements.map((el) => makeElement(el.type || "shape", el)),
    selectedId: s.selectedId || null,
  };
  if (!out.elements.some((e) => e.id === out.selectedId)) {
    out.selectedId = out.elements.length ? out.elements[out.elements.length - 1].id : null;
  }
  return out;
}
function encodeShare(state) {
  const json = serializeState(state);
  const b64 = typeof Buffer !== "undefined"
    ? Buffer.from(json, "utf8").toString("base64")
    : btoa(unescape(encodeURIComponent(json)));
  return b64.replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}
function decodeShare(code) {
  const b64 = code.replace(/-/g, "+").replace(/_/g, "/");
  const json = typeof Buffer !== "undefined"
    ? Buffer.from(b64, "base64").toString("utf8")
    : decodeURIComponent(escape(atob(b64)));
  return deserializeState(json);
}
// clip artwork cells to the body outline (inset) and the MX socket
function clipGrid(grid, body) {
  const { w, h, cells } = grid;
  const cell = body.width / w, cellD = body.depth / h;
  const insetPts = body.shape === "outline" ? null
    : shapePoints(body.shape, body.width - 2, body.depth - 2,
      { sides: body.polygonSides });
  const out = cells.slice();
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    if (out[y * w + x] < 0) continue;
    const cx = -body.width / 2 + (x + 0.5) * cell;
    const cy = body.depth / 2 - (y + 0.5) * cellD;
    if (insetPts && !pointInPolygon(cx, cy, insetPts)) { out[y * w + x] = -1; continue; }
    const half = (body.socketSize || 14) / 2 + 0.6;
    if (body.mx && Math.abs(cx) < half && Math.abs(cy) < half) out[y * w + x] = -1;
  }
  return { w, h, cells: out, palette: grid.palette };
}

// ---------- OpenSCAD export ----------
function escapeScadText(s) { return String(s).replace(/\\/g, "\\\\").replace(/"/g, '\\"'); }
function generateScad(state, grid) {
  const b = state.body;
  const f = (v) => Number(v.toFixed(3));
  const cell = b.width / grid.w, cellD = b.depth / grid.h;
  const runs = runsOf(grid.cells, grid.w, grid.h);
  let body2d;
  if (b.shape === "outline") {
    const r = Math.min(b.width, b.depth) * 0.22;
    body2d = `offset(r = ${f(r)}) square([${f(b.width - 2 * r)}, ${f(b.depth - 2 * r)}], center = true); // outline body approximated in SCAD; use 3MF for exact silhouette`;
  } else if (b.shape === "rounded") {
    const r = Math.min(b.width, b.depth) * 0.22;
    body2d = `offset(r = ${f(r)}) square([${f(b.width - 2 * r)}, ${f(b.depth - 2 * r)}], center = true);`;
  } else {
    const pts = shapePoints(b.shape, b.width, b.depth, { sides: b.polygonSides });
    body2d = `polygon(points = [${pts.map(([x, y]) => `[${f(x)}, ${f(y)}]`).join(", ")}]);`;
  }
  let s = `// Clicker generated by Clicker-Generator v5
// ${b.width} x ${b.depth} mm body, ${grid.palette.length} artwork colors.
// Each color is its own module for AMS filament assignment. PLA, 0.2 mm
// layers, no supports.
$fn = 72;
body_thickness = ${f(b.thickness)};
art_height = ${f(b.artHeight)};

module body() {
  difference() {
    linear_extrude(height = body_thickness) ${body2d}
`;
  if (b.mx) s += `    translate([0, 0, -1]) cube([${f(b.socketSize || 14)}, ${f(b.socketSize || 14)}, body_thickness + 2], center = true); // MX socket\n`;
  if (b.keychain) {
    const ring = { top: [0, b.depth / 2 + 2.5], bottom: [0, -b.depth / 2 - 2.5],
      right: [b.width / 2 + 2.5, 0], left: [-b.width / 2 - 2.5, 0] }[b.keychainPos] || [0, b.depth / 2 + 2.5];
    s += `    translate([${f(ring[0])}, ${f(ring[1])}, -1]) cylinder(h = body_thickness + 2, r = 2.4); // keychain hole\n`;
  }
  s += `  }\n}\n`;
  if (b.keychain) {
    const ring = { top: [0, b.depth / 2 + 2.5], bottom: [0, -b.depth / 2 - 2.5],
      right: [b.width / 2 + 2.5, 0], left: [-b.width / 2 - 2.5, 0] }[b.keychainPos] || [0, b.depth / 2 + 2.5];
    s += `module keychain_ring() {
  linear_extrude(height = body_thickness)
    difference() {
      translate([${f(ring[0])}, ${f(ring[1])}]) circle(r = 5.5);
      translate([${f(ring[0])}, ${f(ring[1])}]) circle(r = 2.4);
    }
}
`;
  }
  grid.palette.forEach((hex, ci) => {
    s += `\nmodule color_${ci + 1}() { // ${hex}\n`;
    for (const r of runs.filter((r) => r.color === ci)) {
      const x = -b.width / 2 + r.x * cell;
      const y = b.depth / 2 - (r.y + 1) * cellD;
      s += `  translate([${f(x)}, ${f(y)}, body_thickness]) cube([${f(r.len * cell)}, ${f(cellD)}, art_height]);\n`;
    }
    s += `}\n`;
  });
  s += `\ncolor("${b.color}") { body();${b.keychain ? " keychain_ring();" : ""} }\n`;
  grid.palette.forEach((hex, ci) => { s += `color("${hex}") color_${ci + 1}();\n`; });
  return s;
}
function paramsText(state, grid) {
  const b = state.body;
  return [
    `גוף: ${b.width}×${b.depth} מ"מ, עובי ${b.thickness} מ"מ`,
    `צבע גוף: ${b.color}`,
    `חור למתג MX: ${b.mx ? "כן" : "לא"}`,
    `חור למחזיק מפתחות: ${b.keychain ? "כן (" + b.keychainPos + ")" : "לא"}`,
    `מכסה עם גזע: ${b.cap ? "כן" : "לא"}`,
    `אלמנטים: ${state.elements.filter((e) => e.visible).map((e) => e.name).join(", ") || "אין"}`,
    `צבעי ציור: ${grid.palette.join(", ") || "אין"}`,
  ].join("\n");
}
function trianglesToStl(tris) {
  const buf = new ArrayBuffer(84 + tris.length * 50);
  const dv = new DataView(buf);
  dv.setUint32(80, tris.length, true);
  let off = 84;
  for (const [a, b, c] of tris) {
    const ux = b[0] - a[0], uy = b[1] - a[1], uz = b[2] - a[2];
    const vx = c[0] - a[0], vy = c[1] - a[1], vz = c[2] - a[2];
    let nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx;
    const len = Math.hypot(nx, ny, nz) || 1; nx /= len; ny /= len; nz /= len;
    for (const val of [nx, ny, nz, ...a, ...b, ...c]) { dv.setFloat32(off, val, true); off += 4; }
    dv.setUint16(off, 0, true); off += 2;
  }
  return buf;
}

function parseStl(buffer) {
  const dv = new DataView(buffer);
  const tris = [];
  if (buffer.byteLength >= 84) {
    const count = dv.getUint32(80, true);
    if (84 + count * 50 === buffer.byteLength && count > 0) {
      let off = 84;
      for (let i = 0; i < count; i++) {
        off += 12;
        const tri = [];
        for (let v = 0; v < 3; v++) {
          tri.push([dv.getFloat32(off, true), dv.getFloat32(off + 4, true),
            dv.getFloat32(off + 8, true)]);
          off += 12;
        }
        off += 2;
        tris.push(tri);
      }
      return tris;
    }
  }
  const text = new TextDecoder().decode(buffer);
  const verts = [...text.matchAll(/vertex\s+([\-0-9.eE+]+)\s+([\-0-9.eE+]+)\s+([\-0-9.eE+]+)/g)]
    .map((m) => [Number(m[1]), Number(m[2]), Number(m[3])]);
  for (let i = 0; i + 2 < verts.length; i += 3) tris.push([verts[i], verts[i + 1], verts[i + 2]]);
  return tris;
}

if (typeof module !== "undefined" && module.exports) {
  module.exports = {
    quantize, smoothCells, runsOf, presetGrid, shapePath, shapePoints,
    snapToFilaments, adjustPixel, PRESETS, SHAPES, BODY_SHAPES, FONTS,
    defaultState, makeElement, elementHeight, elementWidth,
    serializeState, deserializeState, encodeShare, decodeShare,
    clipGrid, generateScad, paramsText, trianglesToStl, pointInPolygon, parseStl, PRESET_CATEGORIES,
  };
}

// ---------- browser UI ----------
if (typeof document !== "undefined") {
  const $ = (id) => document.getElementById(id);
  const SVGNS = "http://www.w3.org/2000/svg";
  let state = defaultState();
  const ui = { view3d: false, zoom: 1, grid: false, snap: true,
    section: "shape", plate: 256, exploded: false, showSwitch: false,
    cut: false, importedModel: null, category: "הכול" };
  const imageCache = new Map(); // element id -> HTMLImageElement
  let grid = { w: 1, h: 1, cells: [-1], palette: [] };
  let bottomGrid = null;
  let history = [], historyIdx = -1, iconCycle = 0;
  const ICONS = ["★", "♥", "⚡", "☀", "☾", "✿", "♫", "⚽", "✈", "♞"];

  // ----- load: share hash > autosave > default -----
  try {
    if (location.hash.startsWith("#d=")) {
      state = decodeShare(location.hash.slice(3));
    } else {
      const saved = localStorage.getItem("clicker-generator-v5");
      if (saved) state = deserializeState(saved);
    }
  } catch (e) { /* keep default */ }

  function selected() {
    return state.elements.find((e) => e.id === state.selectedId) || null;
  }
  function status(msg) { $("status").textContent = msg; }

  // ----- history / autosave -----
  function pushHistory() {
    const snap = serializeState(state);
    if (history[historyIdx] === snap) return;
    history = history.slice(0, historyIdx + 1);
    history.push(snap);
    if (history.length > 60) history.shift();
    historyIdx = history.length - 1;
    syncHistoryButtons();
  }
  function syncHistoryButtons() {
    $("undoBtn").disabled = historyIdx <= 0;
    $("redoBtn").disabled = historyIdx >= history.length - 1;
  }
  function commit() {
    state.customized = true;
    pushHistory();
    try { localStorage.setItem("clicker-generator-v5", serializeState(state)); }
    catch (e) { /* quota: image too big, skip autosave */ }
    render();
  }
  function restore(snap) {
    state = deserializeState(snap);
    imageCache.clear();
    render();
  }
  $("undoBtn").addEventListener("click", () => {
    if (historyIdx > 0) { historyIdx--; restore(history[historyIdx]); syncHistoryButtons(); }
  });
  $("redoBtn").addEventListener("click", () => {
    if (historyIdx < history.length - 1) { historyIdx++; restore(history[historyIdx]); syncHistoryButtons(); }
  });

  // ----- rasterize elements to a color grid -----
  function imageFor(el) {
    if (!el.src) return null;
    let img = imageCache.get(el.id);
    if (!img) {
      img = new Image();
      img.onload = () => render();
      img.src = el.src;
      imageCache.set(el.id, img);
    }
    return img.complete && img.naturalWidth ? img : null;
  }
  function drawElementCanvas(ctx, el, cell) {
    const wPx = elementWidth(el) / cell, hPx = elementHeight(el) / cell;
    ctx.save();
    ctx.translate(el.x / cell, -el.y / cell);
    ctx.rotate(-el.rotation * Math.PI / 180);
    ctx.scale(el.flipX ? -1 : 1, el.flipY ? -1 : 1);
    if (el.type === "image") {
      const img = imageFor(el);
      if (img) {
        // remove near-white background of the uploaded image/logo
        const tol = state.art.bgTolerance;
        if (tol > 0) {
          const off = document.createElement("canvas");
          off.width = Math.max(2, Math.round(wPx * 2));
          off.height = Math.max(2, Math.round(hPx * 2));
          const octx = off.getContext("2d", { willReadFrequently: true });
          if (octx) {
            octx.drawImage(img, 0, 0, off.width, off.height);
            try {
              const d = octx.getImageData(0, 0, off.width, off.height);
              const thr = 255 - tol;
              for (let i = 0; i < d.data.length; i += 4) {
                const r = d.data[i], g = d.data[i + 1], b = d.data[i + 2];
                if (r > thr && g > thr && b > thr) d.data[i + 3] = 0;
              }
              octx.putImageData(d, 0, 0);
              ctx.drawImage(off, -wPx / 2, -hPx / 2, wPx, hPx);
            } catch (e) { ctx.drawImage(img, -wPx / 2, -hPx / 2, wPx, hPx); }
          } else ctx.drawImage(img, -wPx / 2, -hPx / 2, wPx, hPx);
        } else ctx.drawImage(img, -wPx / 2, -hPx / 2, wPx, hPx);
      }
    } else if (el.type === "preset") {
      const p = PRESETS[el.preset] || PRESETS.heart;
      const cw = wPx / p.rows[0].length, ch = hPx / p.rows.length;
      p.rows.forEach((row, ry) => {
        [...row].forEach((ch2, rx) => {
          if (ch2 === ".") return;
          ctx.fillStyle = p.palette[Math.min(presetCharIndex(ch2), p.palette.length - 1)];
          ctx.fillRect(-wPx / 2 + rx * cw, -hPx / 2 + ry * ch, cw + 0.6, ch + 0.6);
        });
      });
    } else if (el.type === "shape") {
      const pts = shapePoints(el.shape, el.size);
      ctx.beginPath();
      pts.forEach(([x, y], i) => {
        const px = x / cell, py = -y / cell;
        if (i === 0) ctx.moveTo(px, py); else ctx.lineTo(px, py);
      });
      ctx.closePath();
      ctx.fillStyle = el.color;
      ctx.fill();
    } else if (el.type === "text") {
      ctx.fillStyle = el.color;
      const fontCss = (FONTS[el.font] || FONTS.bold).css;
      const weight = fontCss.startsWith("bold") ? "bold " : "";
      const family = fontCss.replace(/^bold\s+/, "");
      ctx.font = `${weight}${el.size / cell}px ${family}`;
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      ctx.direction = "rtl";
      ctx.fillText(el.text || "", 0, 0);
    }
    ctx.restore();
  }
  function drawTextureCanvas(ctx, w, h, cell) {
    const t = state.body.texture || { type: "none" };
    if (!t.type || t.type === "none") return;
    const gap = Math.max(2, (t.gap || 6) / cell);
    ctx.save();
    ctx.fillStyle = t.color || "#dbeafe";
    ctx.strokeStyle = t.color || "#dbeafe";
    if (t.type === "dots") {
      for (let y = -h / 2 + gap / 2; y < h / 2; y += gap)
        for (let x = -w / 2 + gap / 2; x < w / 2; x += gap) {
          ctx.beginPath(); ctx.arc(x, y, gap * 0.2, 0, Math.PI * 2); ctx.fill();
        }
    } else if (t.type === "lines" || t.type === "grid") {
      for (let x = -w / 2; x < w / 2; x += gap) ctx.fillRect(x, -h / 2, gap * 0.35, h);
      if (t.type === "grid")
        for (let y = -h / 2; y < h / 2; y += gap) ctx.fillRect(-w / 2, y, w, gap * 0.35);
    } else if (t.type === "checker") {
      let row = 0;
      for (let y = -h / 2; y < h / 2; y += gap, row++)
        for (let x = -w / 2 + (row % 2) * gap; x < w / 2; x += gap * 2)
          ctx.fillRect(x, y, gap, gap);
    } else if (t.type === "waves") {
      ctx.lineWidth = Math.max(1, gap * 0.3);
      for (let y = -h / 2 + gap / 2; y < h / 2; y += gap) {
        ctx.beginPath();
        for (let x = -w / 2; x <= w / 2; x += 2) {
          const yy = y + Math.sin(x / gap * Math.PI) * gap * 0.28;
          if (x === -w / 2) ctx.moveTo(x, yy); else ctx.lineTo(x, yy);
        }
        ctx.stroke();
      }
    }
    ctx.restore();
  }
  function rasterizeBottom() {
    const b = state.body;
    if (!b.bottomText) return null;
    const w = state.art.resolution;
    const h = clamp(Math.round(w * b.depth / b.width), 8, 120);
    const cell = b.width / w;
    const cv = document.createElement("canvas");
    cv.width = w; cv.height = h;
    let ctx = null;
    try { ctx = cv.getContext("2d", { willReadFrequently: true }); } catch (e) { return null; }
    if (!ctx) return null;
    ctx.fillStyle = b.bottomColor;
    ctx.font = `bold ${Math.max(6, b.depth * 0.26 / cell)}px Arial, sans-serif`;
    ctx.textAlign = "center"; ctx.textBaseline = "middle"; ctx.direction = "rtl";
    ctx.fillText(b.bottomText, w / 2, h / 2);
    let data;
    try { data = ctx.getImageData(0, 0, w, h).data; } catch (e) { return null; }
    const cells = [];
    for (let i = 0; i < w * h; i++) cells.push(data[i * 4 + 3] < 128 ? -1 : 0);
    if (!cells.some((c) => c >= 0)) return null;
    return { w, h, cells, palette: [b.bottomColor] };
  }
  function rasterize() {
    const b = state.body, a = state.art;
    const w = a.resolution;
    const h = clamp(Math.round(w * b.depth / b.width), 8, 120);
    const cell = b.width / w;
    const cv = document.createElement("canvas");
    cv.width = w; cv.height = h;
    let ctx = null;
    try { ctx = cv.getContext("2d", { willReadFrequently: true }); } catch (e) { ctx = null; }
    if (!ctx) return { w, h, cells: new Array(w * h).fill(-1), palette: [] };
    ctx.translate(w / 2, h / 2);
    drawTextureCanvas(ctx, w, h, cell);
    ctx.rotate(-(a.rotation || 0) * Math.PI / 180);
    for (const el of state.elements) if (el.visible) drawElementCanvas(ctx, el, cell);
    let data;
    try { data = ctx.getImageData(0, 0, w, h).data; }
    catch (e) { return { w, h, cells: new Array(w * h).fill(-1), palette: [] }; }
    const pixels = [];
    for (let i = 0; i < w * h; i++) {
      const r = data[i * 4], g = data[i * 4 + 1], bl = data[i * 4 + 2], al = data[i * 4 + 3];
      pixels.push(al < 128 ? null : adjustPixel(r, g, bl, a.brightness, a.contrast));
    }
    const q = quantize(pixels, a.maxColors);
    let palette = a.lock ? snapToFilaments(q.palette) : q.palette;
    palette = palette.map((hex, i) => a.paletteOverrides[i] || hex);
    let cells = a.smooth ? smoothCells(q.cells, w, h) : q.cells;
    return clipGrid({ w, h, cells, palette }, b);
  }

  // ----- editor SVG -----
  function svgEl(tag, attrs) {
    const el = document.createElementNS(SVGNS, tag);
    for (const [k, v] of Object.entries(attrs || {})) el.setAttribute(k, v);
    return el;
  }
  function renderEditor() {
    const svg = $("editorSvg");
    const b = state.body;
    const vw = (b.width + 22) / ui.zoom;
    const vh = (b.depth + 22) / ui.zoom;
    svg.setAttribute("viewBox", `${-vw / 2} ${-vh / 2} ${vw} ${vh}`);
    svg.innerHTML = "";
    const defs = svgEl("defs");
    defs.innerHTML = `<filter id="softShadow" x="-30%" y="-30%" width="160%" height="160%">
      <feDropShadow dx="0" dy="1.6" stdDeviation="1.8" flood-color="#1c2333" flood-opacity="0.22"/>
    </filter>`;
    svg.appendChild(defs);
    if (ui.grid) {
      const g = svgEl("g", { stroke: "#d7e0f0", "stroke-width": 0.18 });
      for (let x = -Math.floor(b.width / 2 / 5) * 5; x <= b.width / 2; x += 5) {
        g.appendChild(svgEl("line", { x1: x, y1: -b.depth / 2, x2: x, y2: b.depth / 2 }));
      }
      for (let y = -Math.floor(b.depth / 2 / 5) * 5; y <= b.depth / 2; y += 5) {
        g.appendChild(svgEl("line", { x1: -b.width / 2, y1: y, x2: b.width / 2, y2: y }));
      }
      svg.appendChild(g);
    }
    // keychain ring under body edge
    if (b.keychain) {
      const ring = { top: [0, -(b.depth / 2 + 2.5)], bottom: [0, b.depth / 2 + 2.5],
        right: [b.width / 2 + 2.5, 0], left: [-(b.width / 2 + 2.5), 0] }[b.keychainPos];
      svg.appendChild(svgEl("circle", {
        cx: ring[0], cy: ring[1], r: 5.5, fill: b.color,
        stroke: "#c3cfe6", "stroke-width": 0.5, filter: "url(#softShadow)",
      }));
      svg.appendChild(svgEl("circle", {
        cx: ring[0], cy: ring[1], r: 2.4, fill: "#eef2fa",
        stroke: "#c3cfe6", "stroke-width": 0.4,
      }));
    }
    // body
    if (b.shape === "outline" && grid.palette.length) {
      const cell = b.width / grid.w, cellD = b.depth / grid.h;
      const gBody = svgEl("g", { filter: "url(#softShadow)" });
      const seen = new Set();
      for (let y = 0; y < grid.h; y++) for (let x = 0; x < grid.w; x++) {
        if (grid.cells[y * grid.w + x] < 0) continue;
        for (let dy = -2; dy <= 2; dy++) for (let dx = -2; dx <= 2; dx++) {
          const nx = x + dx, ny = y + dy, key = nx + "," + ny;
          if (nx < 0 || ny < 0 || nx >= grid.w || ny >= grid.h || seen.has(key)) continue;
          seen.add(key);
          gBody.appendChild(svgEl("rect", {
            x: -b.width / 2 + nx * cell, y: -b.depth / 2 + ny * cellD,
            width: cell + 0.2, height: cellD + 0.2, fill: b.color,
          }));
        }
      }
      svg.appendChild(gBody);
    } else {
      svg.appendChild(svgEl("path", {
        d: shapePath(b.shape === "outline" ? "rounded" : b.shape, b.width, b.depth),
        fill: b.color, stroke: "#c3cfe6", "stroke-width": 0.6,
        filter: "url(#softShadow)",
      }));
    }
    const artGroup = svgEl("g", {
      transform: `rotate(${-(state.art.rotation || 0)})`,
    });
    svg.appendChild(artGroup);
    // elements
    for (const el of state.elements) {
      if (!el.visible) continue;
      const g = svgEl("g", {
        transform: `translate(${el.x} ${-el.y}) rotate(${-el.rotation}) scale(${el.flipX ? -1 : 1} ${el.flipY ? -1 : 1})`,
        "data-el-id": el.id, class: "draggable",
      });
      const wMm = elementWidth(el), hMm = elementHeight(el);
      if (el.type === "image" && el.src) {
        g.appendChild(svgEl("image", {
          href: el.src, x: -wMm / 2, y: -hMm / 2, width: wMm, height: hMm,
          preserveAspectRatio: "xMidYMid meet",
        }));
      } else if (el.type === "preset") {
        const p = PRESETS[el.preset] || PRESETS.heart;
        const cw = wMm / p.rows[0].length, ch = hMm / p.rows.length;
        p.rows.forEach((row, ry) => {
          [...row].forEach((ch2, rx) => {
            if (ch2 === ".") return;
            g.appendChild(svgEl("rect", {
              x: -wMm / 2 + rx * cw, y: -hMm / 2 + ry * ch,
              width: cw + 0.15, height: ch + 0.15, rx: Math.min(cw, ch) * 0.25,
              fill: p.palette[Math.min(presetCharIndex(ch2), p.palette.length - 1)],
            }));
          });
        });
      } else if (el.type === "shape") {
        g.appendChild(svgEl("path", { d: shapePath(el.shape, el.size), fill: el.color }));
      } else if (el.type === "text") {
        const t = svgEl("text", {
          x: 0, y: 0, "text-anchor": "middle", "dominant-baseline": "middle",
          fill: el.color, "font-size": el.size, direction: "rtl",
          "unicode-bidi": "plaintext",
        });
        t.style.fontFamily = (FONTS[el.font] || FONTS.bold).css;
        t.textContent = el.text;
        g.appendChild(t);
      }
      artGroup.appendChild(g);
    }
    // MX socket marker
    if (b.mx) {
      svg.appendChild(svgEl("rect", {
        x: -7, y: -7, width: 14, height: 14, rx: 1.5,
        fill: "rgba(28,35,51,.10)", stroke: "#94a3c0",
        "stroke-width": 0.45, "stroke-dasharray": "1.6 1.2",
        "pointer-events": "none",
      }));
    }
    // selection box + handles
    const sel = selected();
    if (sel && sel.visible && !ui.view3d) {
      const wMm = elementWidth(sel), hMm = elementHeight(sel);
      const g = svgEl("g", {
        transform: `translate(${sel.x} ${-sel.y}) rotate(${-sel.rotation})`,
        "pointer-events": "none",
      });
      g.appendChild(svgEl("rect", {
        x: -wMm / 2 - 1.5, y: -hMm / 2 - 1.5, width: wMm + 3, height: hMm + 3,
        fill: "none", stroke: "#ff8a00", "stroke-width": 0.55,
        "stroke-dasharray": "2.2 1.4", rx: 1.5,
      }));
      const scaleH = svgEl("circle", {
        cx: wMm / 2 + 1.5, cy: hMm / 2 + 1.5, r: 2.1,
        fill: "#fff", stroke: "#ff8a00", "stroke-width": 0.7,
        "data-handle": "scale", "pointer-events": "all", class: "draggable",
      });
      const rotH = svgEl("circle", {
        cx: 0, cy: -hMm / 2 - 6, r: 2.1,
        fill: "#fff", stroke: "#2563eb", "stroke-width": 0.7,
        "data-handle": "rotate", "pointer-events": "all", class: "draggable",
      });
      g.appendChild(svgEl("line", {
        x1: 0, y1: -hMm / 2 - 1.5, x2: 0, y2: -hMm / 2 - 6,
        stroke: "#2563eb", "stroke-width": 0.4,
      }));
      g.append(scaleH, rotH);
      artGroup.appendChild(g);
    }
  }

  // ----- 3D -----
  function modelOptions(layout) {
    const b = state.body;
    return {
      mode: "image", grid,
      widthMm: b.width, depthMm: b.depth, thickness: b.thickness,
      pixelHeight: b.artHeight, mxSocket: b.mx, keychain: b.keychain,
      keychainPos: b.keychainPos, bodyColor: b.color,
      cap: b.cap, capColor: b.capColor, capLayout: layout,
      socketSize: b.socketSize, stemScale: (b.stemScale || 100) / 100,
      relief: b.relief, showSwitch: ui.showSwitch || ui.exploded,
      bottomGrid,
      bodyFromArtwork: b.shape === "outline",
      bodyShapePoints: (b.shape === "rounded" || b.shape === "outline") ? null
        : shapePoints(b.shape, b.width, b.depth, { sides: b.polygonSides }),
    };
  }
  function draw3d() {
    const canvas = $("preview3d");
    let ok = false;
    try { ok = !!(window.Preview3D && window.MeshEngine && Preview3D.init(canvas)); }
    catch (e) { ok = false; }
    if (!ok) {
      ui.view3d = false;
      status("התצוגה התלת־ממדית לא נטענה, מוצגת עריכה דו־ממדית.");
      return false;
    }
    try {
      Preview3D.setPlate(ui.plate);
      Preview3D.setCut(ui.cut);
      Preview3D.setExtraObjects(ui.importedModel ? [ui.importedModel] : []);
      Preview3D.setModel(
        MeshEngine.buildModel(modelOptions(ui.exploded ? "exploded" : "preview")),
        state.body.width);
    } catch (e) {
      ui.view3d = false;
      status("התצוגה התלת־ממדית נכשלה, מוצגת עריכה דו־ממדית.");
      return false;
    }
    return true;
  }

  // ----- palette + layers -----
  function renderPalette() {
    const box = $("palette");
    box.innerHTML = "";
    grid.palette.forEach((hex, i) => {
      const wrap = document.createElement("label");
      wrap.className = "swatch";
      const input = document.createElement("input");
      input.type = "color"; input.value = hex;
      input.addEventListener("input", () => {
        state.art.paletteOverrides[i] = input.value;
        render();
      });
      input.addEventListener("change", () => commit());
      const cap = document.createElement("div");
      cap.textContent = "צבע " + (i + 1);
      wrap.append(input, cap);
      box.append(wrap);
    });
  }
  function renderLayers() {
    const list = $("layersList");
    list.innerHTML = "";
    [...state.elements].reverse().forEach((el) => {
      const row = document.createElement("div");
      row.className = "layer" + (el.id === state.selectedId ? " selected" : "");
      const name = document.createElement("span");
      name.className = "lname";
      name.textContent = el.name;
      row.appendChild(name);
      const mk = (label, title, fn) => {
        const btn = document.createElement("button");
        btn.textContent = label; btn.title = title;
        btn.addEventListener("click", (e) => { e.stopPropagation(); fn(); });
        row.appendChild(btn);
      };
      mk(el.visible ? "👁️" : "🚫", "הצג/הסתר", () => { el.visible = !el.visible; commit(); });
      mk("⬆️", "שכבה למעלה", () => moveLayer(el, 1));
      mk("⬇️", "שכבה למטה", () => moveLayer(el, -1));
      mk("📄", "שכפל", () => duplicateElement(el));
      mk("🗑️", "מחק", () => deleteElement(el));
      row.addEventListener("click", () => { state.selectedId = el.id; render(); });
      list.appendChild(row);
    });
    if (!state.elements.length) {
      list.innerHTML = "<p class='note'>אין אלמנטים. הוסיפו תמונה, טקסט או צורה.</p>";
    }
  }
  function moveLayer(el, dir) {
    const i = state.elements.indexOf(el);
    const j = i + dir;
    if (j < 0 || j >= state.elements.length) return;
    [state.elements[i], state.elements[j]] = [state.elements[j], state.elements[i]];
    commit();
  }
  function duplicateElement(el) {
    const copy = makeElement(el.type, JSON.parse(JSON.stringify(el)));
    copy.id = uid();
    copy.name = el.name + " (עותק)";
    copy.x += 3; copy.y -= 3;
    state.elements.push(copy);
    state.selectedId = copy.id;
    commit();
  }
  function deleteElement(el) {
    state.elements = state.elements.filter((e) => e.id !== el.id);
    if (state.selectedId === el.id) {
      state.selectedId = state.elements.length
        ? state.elements[state.elements.length - 1].id : null;
    }
    commit();
  }
  function addElement(el) {
    state.elements.push(el);
    state.selectedId = el.id;
    commit();
    return el;
  }

  // ----- sync controls -----
  function syncControls() {
    const b = state.body, a = state.art;
    $("gridRange").value = a.resolution;
    $("gridLabel").textContent = a.resolution;
    $("colorCountRange").value = a.maxColors;
    $("colorCountLabel").textContent = a.maxColors;
    $("brightRange").value = a.brightness;
    $("brightLabel").textContent = a.brightness;
    $("contrastRange").value = a.contrast;
    $("contrastLabel").textContent = a.contrast;
    $("bgTolRange").value = a.bgTolerance;
    $("bgTolLabel").textContent = a.bgTolerance;
    $("smoothToggle").classList.toggle("active", a.smooth);
    $("smoothToggle").textContent = a.smooth ? "החלק פיקסלים בודדים ✓" : "החלק פיקסלים בודדים";
    $("lockToggle").classList.toggle("active", a.lock);
    $("lockToggle").textContent = a.lock ? "נעול לצבעי פילמנט ✓" : "נעל לצבעי פילמנט";
    $("sizeRange").value = b.width;
    $("widthLabel").textContent = b.width;
    $("depthRange").value = b.depth;
    $("depthLabel").textContent = b.depth;
    $("thickRange").value = b.thickness;
    $("thickLabel").textContent = b.thickness;
    $("pixelHeightRange").value = b.artHeight;
    $("pixelHeightLabel").textContent = b.artHeight;
    $("bodyColor").value = b.color;
    $("mxToggle").classList.toggle("active", b.mx);
    $("mxToggle").textContent = b.mx ? "חור למתג Cherry MX ✓" : "חור למתג Cherry MX";
    $("holeToggle").classList.toggle("active", b.keychain);
    $("holeToggle").textContent = b.keychain ? "חור למחזיק מפתחות ✓" : "חור למחזיק מפתחות";
    $("holePos").value = b.keychainPos;
    $("holePosWrap").style.opacity = b.keychain ? "1" : ".45";
    $("capToggle").classList.toggle("active", b.cap);
    $("capToggle").textContent = b.cap ? "מכסה + גזע Cherry MX ✓" : "מכסה + גזע Cherry MX";
    $("capColor").value = b.capColor;
    document.querySelectorAll("[data-body-shape]").forEach((btn) =>
      btn.classList.toggle("active", btn.dataset.bodyShape === b.shape));
    $("view2dBtn").classList.toggle("active", !ui.view3d);
    $("view3dBtn").classList.toggle("active", ui.view3d);
    $("gridToggle").classList.toggle("active", ui.grid);
    $("snapToggle").classList.toggle("active", ui.snap);
    $("zoomLabel").textContent = Math.round(ui.zoom * 100) + "%";
    $("sizeLabel").textContent =
      `${b.width}×${b.depth} מ"מ · ${grid.palette.length} צבעים · ${state.elements.filter((e) => e.visible).length} אלמנטים`;
    $("lockSizeToggle").classList.toggle("active", b.lockSize);
    $("lockSizeToggle").textContent = b.lockSize ? "🔒 יחס גודל נעול ✓" : "🔒 נעל יחס גודל";
    $("artRotRange").value = state.art.rotation || 0;
    $("artRotLabel").textContent = state.art.rotation || 0;
    $("polygonSidesWrap").hidden = b.shape !== "polygon";
    $("polygonSides").value = b.polygonSides || 6;
    $("polygonSidesLabel").textContent = b.polygonSides || 6;
    document.querySelectorAll("[data-texture]").forEach((btn) =>
      btn.classList.toggle("active", btn.dataset.texture === b.texture.type));
    $("textureColor").value = b.texture.color;
    $("textureGap").value = b.texture.gap;
    $("textureGapLabel").textContent = b.texture.gap;
    document.querySelectorAll("[data-relief]").forEach((btn) =>
      btn.classList.toggle("active", btn.dataset.relief === b.relief));
    if (document.activeElement !== $("bottomText")) $("bottomText").value = b.bottomText || "";
    $("bottomColor").value = b.bottomColor;
    $("socketRange").value = b.socketSize;
    $("socketLabel").textContent = b.socketSize;
    $("stemRange").value = b.stemScale;
    $("stemLabel").textContent = b.stemScale;
    $("assembledBtn").classList.toggle("active", !ui.exploded);
    $("explodedBtn").classList.toggle("active", ui.exploded);
    $("switchToggle").classList.toggle("active", ui.showSwitch);
    $("cutToggle").classList.toggle("active", ui.cut);
    applySection();
    // selected element props
    const sel = selected();
    $("noSelectionNote").hidden = !!sel;
    $("elementProps").hidden = !sel;
    if (sel) {
      $("elTextWrap").style.display = sel.type === "text" ? "" : "none";
      $("elFontWrap").style.display = sel.type === "text" ? "" : "none";
      $("elShapeWrap").style.display = sel.type === "shape" ? "" : "none";
      $("elColorWrap").style.display =
        (sel.type === "text" || sel.type === "shape") ? "" : "none";
      if (document.activeElement !== $("elText")) $("elText").value = sel.text || "";
      $("elFont").value = sel.font;
      $("elShape").value = sel.shape;
      $("elColor").value = sel.color;
      $("elSize").value = sel.size;
      $("elSizeLabel").textContent = Math.round(sel.size);
      $("elRot").value = sel.rotation;
      $("elRotLabel").textContent = Math.round(sel.rotation);
      if (document.activeElement !== $("elX")) $("elX").value = Math.round(sel.x);
      if (document.activeElement !== $("elY")) $("elY").value = Math.round(sel.y);
    }
  }

  function render() {
    grid = rasterize();
    bottomGrid = rasterizeBottom();
    $("editorSvg").hidden = ui.view3d;
    $("preview3d").hidden = !ui.view3d;
    if (ui.view3d) {
      if (!draw3d()) {
        $("editorSvg").hidden = false;
        $("preview3d").hidden = true;
        renderEditor();
      }
    } else renderEditor();
    renderPalette();
    renderLayers();
    syncControls();
  }

  // ----- build dynamic buttons -----
  function loadPreset(name) {
    const p = PRESETS[name];
    const el = makeElement("preset", {
      name: p.label.replace(/^\S+\s/, ""), preset: name,
      size: Math.min(state.body.width, state.body.depth) * 0.72, y: 2,
    });
    state.elements = [el];
    state.selectedId = el.id;
    state.art.paletteOverrides = [];
    commit();
    status("העיצוב המוכן נטען ✓ אפשר להזיז אותו ולשנות גודל.");
  }
  function presetButton(name, gridStyle) {
    const p = PRESETS[name];
    const btn = document.createElement("button");
    btn.dataset.preset = name;
    if (gridStyle) {
      const [emoji, ...rest] = p.label.split(" ");
      btn.innerHTML = `<span class="pemoji">${emoji}</span><span>${rest.join(" ")}</span>`;
    } else btn.textContent = p.label;
    btn.addEventListener("click", () => loadPreset(name));
    return btn;
  }
  const presetRow = $("presetRow");
  Object.keys(PRESETS).slice(0, 12).forEach((name) =>
    presetRow.appendChild(presetButton(name, false)));
  function renderSeasonal() {
    const gridEl = $("seasonalGrid");
    gridEl.innerHTML = "";
    const names = PRESET_CATEGORIES[ui.category] || Object.keys(PRESETS);
    names.forEach((name) => gridEl.appendChild(presetButton(name, true)));
    document.querySelectorAll("#categoryRow button").forEach((b) =>
      b.classList.toggle("active", b.dataset.category === ui.category));
  }
  for (const cat of Object.keys(PRESET_CATEGORIES)) {
    const btn = document.createElement("button");
    btn.textContent = cat;
    btn.dataset.category = cat;
    btn.addEventListener("click", () => { ui.category = cat; renderSeasonal(); });
    $("categoryRow").appendChild(btn);
  }
  Object.keys(PRESETS).forEach((name) =>
    $("blocksGrid").appendChild(presetButton(name, true)));
  renderSeasonal();
  for (const glyph of ICONS.concat(["✿", "♜", "⚙", "✚", "➤"])) {
    const btn = document.createElement("button");
    btn.textContent = glyph;
    btn.addEventListener("click", () => {
      addElement(makeElement("text", {
        name: "אייקון " + glyph, text: glyph, color: "#8b5cf6", size: 16, y: 4,
      }));
    });
    $("iconGrid").appendChild(btn);
  }
  const bodyShapeRow = $("bodyShapeRow");
  for (const [shape, label] of BODY_SHAPES) {
    const btn = document.createElement("button");
    btn.textContent = label;
    btn.dataset.bodyShape = shape;
    btn.addEventListener("click", () => { state.body.shape = shape; commit(); });
    bodyShapeRow.appendChild(btn);
  }
  const elShapeSel = $("elShape");
  for (const [shape, label] of BODY_SHAPES.filter(([s]) => s !== "rounded")) {
    const opt = document.createElement("option");
    opt.value = shape; opt.textContent = label;
    elShapeSel.appendChild(opt);
  }

  // ----- icon rail / sections (desktop) -----
  const SECTIONS = [
    ["shape", "⬟", "צורה"], ["text", "🔤", "טקסט"], ["body", "🧱", "גוף"],
    ["texture", "🧶", "מרקם"], ["colors", "🎨", "צבעים"],
    ["relief", "🏔️", "תבליט"], ["clicker", "🔘", "קליקר"],
    ["keychain", "🔑", "מחזיק"], ["bottom", "⬇️", "תחתית"],
    ["fit", "📐", "התאמה"], ["export", "⬇️", "הורדה"],
  ];
  for (const [id, icon, label] of SECTIONS) {
    const btn = document.createElement("button");
    btn.dataset.sectionBtn = id;
    btn.innerHTML = `<span class="ric">${icon}</span><span>${label}</span>`;
    btn.addEventListener("click", () => { ui.section = id; applySection(); });
    $("rail").appendChild(btn);
  }
  function applySection() {
    const desktop = window.innerWidth > 820;
    document.querySelectorAll("[data-section]").forEach((card) => {
      card.hidden = desktop && card.dataset.section !== ui.section;
    });
    document.querySelectorAll("[data-section-btn]").forEach((btn) =>
      btn.classList.toggle("active", btn.dataset.sectionBtn === ui.section));
  }
  window.addEventListener("resize", applySection);

  // import tabs
  document.querySelectorAll("#importTabs button").forEach((btn) => {
    btn.addEventListener("click", () => {
      document.querySelectorAll("#importTabs button").forEach((b) =>
        b.classList.toggle("active", b === btn));
      document.querySelectorAll("[data-import-panel]").forEach((panel) => {
        panel.hidden = panel.dataset.importPanel !== btn.dataset.import;
      });
    });
  });
  $("importTextBtn").addEventListener("click", () => {
    const txt = $("importText").value.trim() || "הטקסט שלי";
    addElement(makeElement("text", {
      name: "טקסט: " + txt.slice(0, 12), text: txt,
      color: "#2563eb", size: 11, y: -10,
    }));
  });

  // ----- add elements -----
  function addImageFile(file) {
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      const img = new Image();
      img.onload = () => {
        const el = makeElement("image", {
          name: file.name.replace(/\.[^.]+$/, "").slice(0, 18) || "תמונה",
          src: reader.result,
          aspect: img.naturalWidth / Math.max(1, img.naturalHeight),
          size: Math.min(state.body.width, state.body.depth) * 0.78, y: 2,
        });
        imageCache.set(el.id, img);
        if (!state.customized) {
          state.elements = [el];
          state.selectedId = el.id;
          state.art.paletteOverrides = [];
          commit();
        } else addElement(el);
        status("התמונה נוספה ✓ גררו אותה למיקום הרצוי.");
      };
      img.src = reader.result;
    };
    reader.readAsDataURL(file);
  }
  $("imageInput").addEventListener("change", (e) => {
    addImageFile(e.target.files[0]);
    e.target.value = "";
  });
  $("imageInputPhone").addEventListener("change", (e) => {
    addImageFile(e.target.files[0]);
    e.target.value = "";
  });
  $("svgInput").addEventListener("change", (e) => {
    const file = e.target.files[0];
    e.target.value = "";
    if (!file) return;
    file.text().then((txt) => {
      const src = "data:image/svg+xml;charset=utf-8," + encodeURIComponent(txt);
      const img = new Image();
      img.onload = () => {
        const el = makeElement("image", {
          name: file.name.replace(/\.svg$/i, "").slice(0, 18) || "SVG",
          src, aspect: (img.naturalWidth || 100) / Math.max(1, img.naturalHeight || 100),
          size: Math.min(state.body.width, state.body.depth) * 0.75, y: 2,
        });
        imageCache.set(el.id, img);
        addElement(el);
        status("ה־SVG נוסף כשכבה ✓");
      };
      img.onerror = () => status("לא הצלחתי לקרוא את קובץ ה־SVG.");
      img.src = src;
    });
  });
  $("modelInput").addEventListener("change", (e) => {
    const file = e.target.files[0];
    e.target.value = "";
    if (!file) return;
    file.arrayBuffer().then((buf) => {
      const tris = parseStl(buf);
      if (!tris.length) { status("לא נמצאו משולשים בקובץ ה־STL."); return; }
      let min = [1e9, 1e9, 1e9], max = [-1e9, -1e9, -1e9];
      for (const t of tris) for (const p of t) p.forEach((v, i) => {
        min[i] = Math.min(min[i], v); max[i] = Math.max(max[i], v);
      });
      const size = max.map((v, i) => v - min[i]);
      const scale = 42 / Math.max(...size, 1);
      const cx = (min[0] + max[0]) / 2, cy = (min[1] + max[1]) / 2;
      const moved = tris.map((t) => t.map(([x, y, z]) => [
        (x - cx) * scale + state.body.width / 2 + 30,
        (y - cy) * scale,
        (z - min[2]) * scale,
      ]));
      ui.importedModel = { name: "imported", color: "#94a3c0", triangles: moved };
      ui.view3d = true;
      $("modelInfo").textContent =
        `נטען ${file.name}: ${tris.length} משולשים, ${size.map((v) => v.toFixed(1)).join("×")} מ"מ. מוצג ליד הקליקר להשוואה, לא חלק מההדפסה.`;
      render();
    });
  });
  const stage = $("stage");
  stage.addEventListener("dragover", (e) => e.preventDefault());
  stage.addEventListener("drop", (e) => {
    e.preventDefault();
    const file = e.dataTransfer.files && e.dataTransfer.files[0];
    if (file && file.type.startsWith("image/")) addImageFile(file);
  });
  $("addTextBtn").addEventListener("click", () => {
    addElement(makeElement("text", {
      name: "טקסט", text: "השם שלי", color: "#2563eb", size: 11, y: -12,
    }));
  });
  $("addShapeBtn").addEventListener("click", () => {
    addElement(makeElement("shape", {
      name: "צורה", shape: "star", color: "#ffb020", size: 20, y: 4,
    }));
  });
  $("addIconBtn").addEventListener("click", () => {
    const glyph = ICONS[iconCycle++ % ICONS.length];
    addElement(makeElement("text", {
      name: "אייקון " + glyph, text: glyph, color: "#8b5cf6", size: 16, y: 4,
    }));
  });

  // ----- element property controls -----
  const selProp = (fn, commitAfter) => (e) => {
    const sel = selected();
    if (!sel) return;
    fn(sel, e);
    if (commitAfter) commit(); else render();
  };
  $("elText").addEventListener("input", selProp((sel, e) => {
    sel.text = e.target.value;
    sel.name = "טקסט: " + (e.target.value || "").slice(0, 12);
  }));
  $("elText").addEventListener("change", () => commit());
  $("elFont").addEventListener("change", selProp((sel, e) => { sel.font = e.target.value; }, true));
  $("elShape").addEventListener("change", selProp((sel, e) => { sel.shape = e.target.value; }, true));
  $("elColor").addEventListener("input", selProp((sel, e) => { sel.color = e.target.value; }));
  $("elColor").addEventListener("change", () => commit());
  $("elSize").addEventListener("input", selProp((sel, e) => { sel.size = Number(e.target.value); }));
  $("elSize").addEventListener("change", () => commit());
  $("elRot").addEventListener("input", selProp((sel, e) => { sel.rotation = Number(e.target.value); }));
  $("elRot").addEventListener("change", () => commit());
  $("elX").addEventListener("change", selProp((sel, e) => { sel.x = Number(e.target.value) || 0; }, true));
  $("elY").addEventListener("change", selProp((sel, e) => { sel.y = Number(e.target.value) || 0; }, true));
  $("elCenterBtn").addEventListener("click", selProp((sel) => { sel.x = 0; sel.y = 0; }, true));
  $("elFlipXBtn").addEventListener("click", selProp((sel) => { sel.flipX = !sel.flipX; }, true));
  $("elFlipYBtn").addEventListener("click", selProp((sel) => { sel.flipY = !sel.flipY; }, true));
  $("elDupBtn").addEventListener("click", () => { const s = selected(); if (s) duplicateElement(s); });
  $("elDelBtn").addEventListener("click", () => { const s = selected(); if (s) deleteElement(s); });

  // ----- art / body controls -----
  const bindRange = (id, fn) => {
    $(id).addEventListener("input", (e) => { fn(Number(e.target.value)); render(); });
    $(id).addEventListener("change", () => commit());
  };
  bindRange("gridRange", (v) => { state.art.resolution = v; });
  bindRange("colorCountRange", (v) => {
    state.art.maxColors = v; state.art.paletteOverrides = [];
  });
  bindRange("brightRange", (v) => { state.art.brightness = v; });
  bindRange("contrastRange", (v) => { state.art.contrast = v; });
  bindRange("bgTolRange", (v) => { state.art.bgTolerance = v; });
  bindRange("sizeRange", (v) => {
    if (state.body.lockSize && state.body.width) {
      state.body.depth = clamp(Math.round(state.body.depth * v / state.body.width), 24, 90);
    }
    state.body.width = v;
  });
  bindRange("depthRange", (v) => { state.body.depth = v; });
  bindRange("thickRange", (v) => { state.body.thickness = v; });
  bindRange("pixelHeightRange", (v) => { state.body.artHeight = v; });
  bindRange("artRotRange", (v) => { state.art.rotation = v; });
  bindRange("polygonSides", (v) => { state.body.polygonSides = v; });
  bindRange("textureGap", (v) => { state.body.texture.gap = v; });
  bindRange("socketRange", (v) => { state.body.socketSize = v; });
  bindRange("stemRange", (v) => { state.body.stemScale = v; });
  $("lockSizeToggle").addEventListener("click", () => {
    state.body.lockSize = !state.body.lockSize; commit();
  });
  document.querySelectorAll("[data-texture]").forEach((btn) =>
    btn.addEventListener("click", () => {
      state.body.texture.type = btn.dataset.texture; commit();
    }));
  $("textureColor").addEventListener("input", (e) => {
    state.body.texture.color = e.target.value; render();
  });
  $("textureColor").addEventListener("change", () => commit());
  document.querySelectorAll("[data-relief]").forEach((btn) =>
    btn.addEventListener("click", () => {
      state.body.relief = btn.dataset.relief; commit();
    }));
  $("bottomText").addEventListener("input", (e) => {
    state.body.bottomText = e.target.value; render();
  });
  $("bottomText").addEventListener("change", () => commit());
  $("bottomColor").addEventListener("input", (e) => {
    state.body.bottomColor = e.target.value; render();
  });
  $("bottomColor").addEventListener("change", () => commit());
  $("smoothToggle").addEventListener("click", () => { state.art.smooth = !state.art.smooth; commit(); });
  $("lockToggle").addEventListener("click", () => { state.art.lock = !state.art.lock; commit(); });
  $("mxToggle").addEventListener("click", () => { state.body.mx = !state.body.mx; commit(); });
  $("holeToggle").addEventListener("click", () => { state.body.keychain = !state.body.keychain; commit(); });
  $("holePos").addEventListener("change", (e) => { state.body.keychainPos = e.target.value; commit(); });
  $("capToggle").addEventListener("click", () => { state.body.cap = !state.body.cap; commit(); });
  $("bodyColor").addEventListener("input", (e) => { state.body.color = e.target.value; render(); });
  $("bodyColor").addEventListener("change", () => commit());
  $("capColor").addEventListener("input", (e) => { state.body.capColor = e.target.value; render(); });
  $("capColor").addEventListener("change", () => commit());

  // ----- view controls -----
  $("view2dBtn").addEventListener("click", () => { ui.view3d = false; render(); });
  $("view3dBtn").addEventListener("click", () => { ui.view3d = true; render(); });
  $("resetViewBtn").addEventListener("click", () => {
    ui.zoom = 1;
    render();
    if (ui.view3d && window.Preview3D) Preview3D.resetView();
  });
  $("plateSelect").addEventListener("change", (e) => {
    ui.plate = Number(e.target.value);
    if (!ui.view3d) ui.view3d = true;
    render();
  });
  $("assembledBtn").addEventListener("click", () => {
    ui.exploded = false; ui.view3d = true; render();
  });
  $("explodedBtn").addEventListener("click", () => {
    ui.exploded = true; ui.view3d = true; render();
  });
  $("switchToggle").addEventListener("click", () => {
    ui.showSwitch = !ui.showSwitch; ui.view3d = true; render();
  });
  $("cutToggle").addEventListener("click", () => {
    ui.cut = !ui.cut; ui.view3d = true; render();
  });
  $("gridToggle").addEventListener("click", () => { ui.grid = !ui.grid; render(); });
  $("snapToggle").addEventListener("click", () => { ui.snap = !ui.snap; render(); });
  $("zoomInBtn").addEventListener("click", () => { ui.zoom = clamp(ui.zoom * 1.25, 0.5, 4); render(); });
  $("zoomOutBtn").addEventListener("click", () => { ui.zoom = clamp(ui.zoom / 1.25, 0.5, 4); render(); });

  // ----- drag elements in the editor -----
  const svg = $("editorSvg");
  let drag = null;
  function svgPoint(e) {
    const rect = svg.getBoundingClientRect();
    const vb = svg.viewBox.baseVal;
    const scale = Math.min(rect.width / vb.width, rect.height / vb.height) || 1;
    const ox = rect.left + (rect.width - vb.width * scale) / 2;
    const oy = rect.top + (rect.height - vb.height * scale) / 2;
    return {
      x: vb.x + (e.clientX - ox) / scale,
      y: vb.y + (e.clientY - oy) / scale,
    };
  }
  function artPoint(p) {
    const rot = (state.art.rotation || 0) * Math.PI / 180;
    if (!rot) return p;
    const cos = Math.cos(rot), sin = Math.sin(rot);
    return { x: p.x * cos - p.y * sin, y: p.x * sin + p.y * cos };
  }
  svg.addEventListener("pointerdown", (e) => {
    const handle = e.target.dataset && e.target.dataset.handle;
    const group = e.target.closest ? e.target.closest("[data-el-id]") : null;
    const p = artPoint(svgPoint(e));
    if (handle && selected()) {
      const sel = selected();
      drag = {
        kind: handle, id: sel.id,
        startDist: Math.hypot(p.x - sel.x, p.y + sel.y),
        startSize: sel.size,
        startAngle: Math.atan2(-(p.y + sel.y), p.x - sel.x) * 180 / Math.PI,
        startRot: sel.rotation, moved: false,
      };
    } else if (group) {
      const el = state.elements.find((x) => x.id === group.dataset.elId);
      if (!el) return;
      state.selectedId = el.id;
      drag = { kind: "move", id: el.id, dx: p.x - el.x, dy: p.y + el.y, moved: false };
      render();
    } else {
      state.selectedId = null;
      render();
      return;
    }
    e.preventDefault();
    try { svg.setPointerCapture(e.pointerId); } catch (_) {}
  });
  svg.addEventListener("pointermove", (e) => {
    if (!drag) return;
    const el = state.elements.find((x) => x.id === drag.id);
    if (!el) return;
    e.preventDefault();
    const p = artPoint(svgPoint(e));
    if (drag.kind === "move") {
      let nx = p.x - drag.dx;
      let ny = -(p.y - drag.dy);
      if (ui.snap) { nx = Math.round(nx); ny = Math.round(ny); }
      if (nx !== el.x || ny !== el.y) drag.moved = true;
      el.x = clamp(nx, -state.body.width, state.body.width);
      el.y = clamp(ny, -state.body.depth, state.body.depth);
    } else if (drag.kind === "scale") {
      const d = Math.hypot(p.x - el.x, p.y + el.y);
      if (drag.startDist > 0.5) {
        el.size = clamp(drag.startSize * d / drag.startDist, 5, 90);
        drag.moved = true;
      }
    } else if (drag.kind === "rotate") {
      const ang = Math.atan2(-(p.y + el.y), p.x - el.x) * 180 / Math.PI;
      let rot = drag.startRot + (ang - drag.startAngle);
      if (ui.snap) rot = Math.round(rot / 5) * 5;
      el.rotation = clamp(((rot + 540) % 360) - 180, -180, 180);
      drag.moved = true;
    }
    render();
  });
  const endDrag = () => {
    if (drag && drag.moved) commit();
    drag = null;
  };
  svg.addEventListener("pointerup", endDrag);
  svg.addEventListener("pointercancel", endDrag);
  svg.addEventListener("wheel", (e) => {
    e.preventDefault();
    const sel = selected();
    if (sel && !ui.view3d) {
      sel.size = clamp(sel.size * (e.deltaY > 0 ? 0.94 : 1.06), 5, 90);
      render();
      clearTimeout(svg._wheelCommit);
      svg._wheelCommit = setTimeout(() => commit(), 450);
    } else {
      ui.zoom = clamp(ui.zoom * (e.deltaY > 0 ? 0.9 : 1.1), 0.5, 4);
      render();
    }
  }, { passive: false });

  document.addEventListener("keydown", (e) => {
    const tag = (e.target.tagName || "").toLowerCase();
    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "z") {
      e.preventDefault(); $("undoBtn").click(); return;
    }
    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "y") {
      e.preventDefault(); $("redoBtn").click(); return;
    }
    if (tag === "input" || tag === "select" || tag === "textarea") return;
    const sel = selected();
    if (!sel) return;
    const step = e.shiftKey ? 5 : 1;
    if (e.key === "Delete" || e.key === "Backspace") { deleteElement(sel); }
    else if (e.key === "ArrowLeft") { sel.x -= step; commit(); }
    else if (e.key === "ArrowRight") { sel.x += step; commit(); }
    else if (e.key === "ArrowUp") { sel.y += step; commit(); }
    else if (e.key === "ArrowDown") { sel.y -= step; commit(); }
    else return;
    e.preventDefault();
  });

  // ----- save / load / share -----
  function download(name, blob) {
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url; a.download = name; a.style.display = "none";
    document.body.appendChild(a);
    a.click();
    setTimeout(() => { a.remove(); URL.revokeObjectURL(url); }, 4000);
  }
  function safeDownload(label, fn) {
    try { fn(); }
    catch (e) { status("ההורדה של " + label + " נכשלה: " + (e && e.message ? e.message : e)); }
  }
  $("saveBtn").addEventListener("click", () => {
    download("clicker-project.json",
      new Blob([serializeState(state)], { type: "application/json" }));
    status("הפרויקט נשמר כקובץ ✓");
  });
  $("loadBtn").addEventListener("click", () => $("loadInput").click());
  $("loadInput").addEventListener("change", (e) => {
    const file = e.target.files[0];
    e.target.value = "";
    if (!file) return;
    file.text().then((txt) => {
      try {
        state = deserializeState(txt);
        imageCache.clear();
        commit();
        status("הפרויקט נטען ✓");
      } catch (err) { status("לא הצלחתי לפתוח את הקובץ: " + err.message); }
    });
  });
  async function shareLink() {
    let code;
    try {
      code = encodeShare(state);
      if (code.length > 60000) {
        const slim = JSON.parse(serializeState(state));
        slim.elements.forEach((el) => { if (el.src) el.src = null; });
        code = encodeShare(deserializeState(slim));
        status("הקישור הועתק, אבל בלי התמונה עצמה כי היא גדולה מדי לקישור.");
      }
    } catch (e) { status("יצירת הקישור נכשלה."); return; }
    const url = location.origin + location.pathname + "#d=" + code;
    try {
      await navigator.clipboard.writeText(url);
      if (!status) return;
      if (!$("status").textContent.includes("בלי התמונה")) {
        status("הקישור לעיצוב הועתק ✓ פתחו אותו במחשב לעריכה מלאה.");
      }
    } catch (e) {
      location.hash = "d=" + code;
      status("הקישור נמצא בשורת הכתובת, אפשר להעתיק אותו.");
    }
  }
  $("shareBtn").addEventListener("click", shareLink);
  $("sharePhoneBtn").addEventListener("click", shareLink);

  // ----- export -----
  $("mfBtn").addEventListener("click", () => safeDownload("3MF", () => {
    const objects = MeshEngine.buildModel(modelOptions("print"));
    const check = MeshEngine.validateMesh(objects);
    const bad = check.filter((r) => r.nan || r.degenerate);
    download("clicker.3mf", new Blob([MeshEngine.generate3mf(objects, "Clicker")],
      { type: "model/3mf" }));
    status(bad.length
      ? "קובץ ה־3MF ירד, אבל נמצאה בעיית גאומטריה — בדקו ב־Bambu Studio."
      : "קובץ ה־3MF הצבעוני ירד ✓ פתחו ב־Bambu Studio ושייכו פילמנט לכל אובייקט.");
  }));
  $("scadBtn").addEventListener("click", () => safeDownload("OpenSCAD", () => {
    let scad = generateScad(state, grid);
    if (state.body.cap) {
      scad += MeshEngine.capScad({
        widthMm: state.body.width, capColor: state.body.capColor,
      });
    }
    download("clicker.scad", new Blob([scad], { type: "text/plain;charset=utf-8" }));
    status("קובץ ה־OpenSCAD ירד ✓ כל צבע הוא מודול נפרד לשיוך ב־AMS.");
  }));
  $("stlBtn").addEventListener("click", () => safeDownload("STL", () => {
    const objects = MeshEngine.buildModel(modelOptions("print"));
    const tris = objects.flatMap((o) => o.triangles);
    download("clicker.stl", new Blob([trianglesToStl(tris)], { type: "model/stl" }));
    status("קובץ ה־STL ירד ✓ אותו מודל בצבע אחד, כולל מכסה וטקסט.");
  }));
  $("copyBtn").addEventListener("click", async () => {
    try {
      await navigator.clipboard.writeText(paramsText(state, grid));
      status("ההגדרות הועתקו ✓");
    } catch (e) { status(paramsText(state, grid)); }
  });
  $("exportTopBtn").addEventListener("click", () => {
    ui.section = "export";
    applySection();
    $("exportCard").scrollIntoView({ behavior: "smooth", block: "center" });
  });

  window.addEventListener("error", (e) => {
    if (!$("status").textContent) status("שגיאה: " + (e.message || "לא ידועה"));
  });

  // exposed for tests / debugging
  window.ClickerApp = {
    getState: () => state,
    getGrid: () => grid,
    addElement, deleteElement, duplicateElement,
    render, commit,
  };

  pushHistory();
  render();
}
