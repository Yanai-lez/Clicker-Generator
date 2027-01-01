"use strict";
// Clicker Generator v8 — original code and design.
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
  // Seed by frequency x distance from already-picked seeds, not frequency
  // alone: pure frequency spends every slot on shades of the dominant
  // color and a small distinct hue (a brown stem on purple grapes, a
  // cream slice) gets absorbed into it and disappears from the export.
  const buckets = [...freq.entries()].map(([k, n]) => ({
    rgb: k.split(",").map((v) => Number(v) * 16 + 8), n,
  })).sort((a, b) => b.n - a.n);
  const seeds = [];
  while (seeds.length < colorCount && buckets.length) {
    let best = null, bestScore = -1;
    for (const b of buckets) {
      if (seeds.some((s) => s[0] === b.rgb[0] && s[1] === b.rgb[1] && s[2] === b.rgb[2])) continue;
      const minD = seeds.length
        ? Math.min(...seeds.map((s) => (b.rgb[0] - s[0]) ** 2 + (b.rgb[1] - s[1]) ** 2 + (b.rgb[2] - s[2]) ** 2))
        : 1;
      const score = b.n * Math.sqrt(minD);
      if (score > bestScore) { bestScore = score; best = b; }
    }
    if (!best) break;
    seeds.push(best.rgb);
  }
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
  // merge shades that are visually the same color (anti-aliasing and
  // light/dark variants of one tone), so a logo keeps its clean regions
  const MERGE_DIST2 = 30 * 30;
  for (let guard = 0; guard < 64; guard++) {
    const counts = centers.map(() => 0);
    assign.forEach((a) => { if (a >= 0) counts[a]++; });
    let pair = null;
    for (let i = 0; i < centers.length && !pair; i++) {
      if (!counts[i]) continue;
      for (let j = i + 1; j < centers.length; j++) {
        if (!counts[j]) continue;
        const d = (centers[i][0] - centers[j][0]) ** 2 + (centers[i][1] - centers[j][1]) ** 2 + (centers[i][2] - centers[j][2]) ** 2;
        if (d < MERGE_DIST2) { pair = [i, j]; break; }
      }
    }
    if (!pair) break;
    const [keep, drop] = counts[pair[0]] >= counts[pair[1]] ? pair : [pair[1], pair[0]];
    assign = assign.map((a) => (a === drop ? keep : a));
    counts[keep] += counts[drop]; counts[drop] = 0;
  }
  const used = [...new Set(assign.filter((a) => a >= 0))].sort((a, b) => a - b);
  const remap = new Map(used.map((old, i) => [old, i]));
  return {
    palette: used.map((old) => rgbToHex(...centers[old])),
    cells: assign.map((a) => (a < 0 ? -1 : remap.get(a))),
  };
}
// absorb tiny color islands (photo noise) into their most common neighbour
// readable layer name from a file name; camera/app names become "Image"
// crop to the bounding box of visible, non-white pixels
function trimImage(img) {
  const w = img.naturalWidth, h = img.naturalHeight;
  const c = document.createElement("canvas");
  c.width = w; c.height = h;
  const ctx = c.getContext("2d", { willReadFrequently: true });
  ctx.drawImage(img, 0, 0);
  const data = ctx.getImageData(0, 0, w, h).data;
  let x0 = w, y0 = h, x1 = -1, y1 = -1;
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const i = (y * w + x) * 4;
    const visible = data[i + 3] > 40 && (data[i] < 245 || data[i + 1] < 245 || data[i + 2] < 245);
    if (!visible) continue;
    if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y;
  }
  if (x1 < 0) return { src: img.src, aspect: w / Math.max(1, h) };
  const pad = Math.round(Math.max(x1 - x0, y1 - y0) * 0.02) + 1;
  x0 = Math.max(0, x0 - pad); y0 = Math.max(0, y0 - pad);
  x1 = Math.min(w - 1, x1 + pad); y1 = Math.min(h - 1, y1 + pad);
  const cw = x1 - x0 + 1, ch = y1 - y0 + 1;
  const out = document.createElement("canvas");
  out.width = cw; out.height = ch;
  out.getContext("2d").drawImage(c, x0, y0, cw, ch, 0, 0, cw, ch);
  return { src: out.toDataURL("image/png"), aspect: cw / ch };
}
function cleanLayerName(fileName, fallback) {
  const base = String(fileName || "").replace(/\.[^.]+$/, "").trim();
  if (!base || /^[\d\s_-]+$/.test(base) || /^(image|img|screenshot|photo|dsc|pxl)/i.test(base)) return fallback;
  return base.slice(0, 18);
}
function removeSpecks(cells, w, h, minSize) {
  const out = cells.slice();
  const seen = new Uint8Array(w * h);
  for (let start = 0; start < w * h; start++) {
    if (seen[start] || out[start] < 0) continue;
    const color = out[start], comp = [start], border = new Map();
    seen[start] = 1;
    for (let i = 0; i < comp.length; i++) {
      const x = comp[i] % w, y = Math.floor(comp[i] / w);
      for (const [nx, ny] of [[x + 1, y], [x - 1, y], [x, y + 1], [x, y - 1]]) {
        if (nx < 0 || ny < 0 || nx >= w || ny >= h) continue;
        const j = ny * w + nx, c = out[j];
        if (c === color && !seen[j]) { seen[j] = 1; comp.push(j); }
        else if (c !== color && c >= 0) border.set(c, (border.get(c) || 0) + 1);
      }
    }
    if (comp.length >= minSize || !border.size) continue;
    let best = -1, bestN = -1;
    for (const [c, n] of border) if (n > bestN) { best = c; bestN = n; }
    for (const j of comp) out[j] = best;
  }
  return out;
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
function adjustPixel(r, g, b, brightness, contrast, hue, gamma) {
  const f = (259 * (contrast + 255)) / (255 * (259 - contrast));
  const adj = (v) => clamp(f * (v + brightness - 128) + 128, 0, 255);
  let R = adj(r), G = adj(g), B = adj(b);
  if (gamma && gamma !== 1) {
    const gm = (v) => 255 * Math.pow(clamp(v, 0, 255) / 255, gamma);
    R = gm(R); G = gm(G); B = gm(B);
  }
  if (hue) {
    const a = hue * Math.PI / 180, cos = Math.cos(a), sin = Math.sin(a);
    const m = [
      0.213 + cos * 0.787 - sin * 0.213, 0.715 - cos * 0.715 - sin * 0.715,
      0.072 - cos * 0.072 + sin * 0.928,
      0.213 - cos * 0.213 + sin * 0.143, 0.715 + cos * 0.285 + sin * 0.140,
      0.072 - cos * 0.072 - sin * 0.283,
      0.213 - cos * 0.213 - sin * 0.787, 0.715 - cos * 0.715 + sin * 0.715,
      0.072 + cos * 0.928 + sin * 0.072,
    ];
    [R, G, B] = [
      R * m[0] + G * m[1] + B * m[2],
      R * m[3] + G * m[4] + B * m[5],
      R * m[6] + G * m[7] + B * m[8],
    ].map((v) => clamp(v, 0, 255));
  }
  return [R, G, B];
}
// fill enclosed transparent holes with the surrounding majority color
function fillHoles(cells, w, h) {
  const outside = new Uint8Array(w * h);
  const queue = [];
  for (let x = 0; x < w; x++) { queue.push(x, (h - 1) * w + x); }
  for (let y = 0; y < h; y++) { queue.push(y * w, y * w + w - 1); }
  while (queue.length) {
    const i = queue.pop();
    if (outside[i] || cells[i] >= 0) continue;
    outside[i] = 1;
    const x = i % w, y = Math.floor(i / w);
    if (x > 0) queue.push(i - 1);
    if (x < w - 1) queue.push(i + 1);
    if (y > 0) queue.push(i - w);
    if (y < h - 1) queue.push(i + w);
  }
  const out = cells.slice();
  for (let i = 0; i < w * h; i++) {
    if (cells[i] >= 0 || outside[i]) continue;
    const counts = new Map();
    const x = i % w, y = Math.floor(i / w);
    for (const [dx, dy] of [[1,0],[-1,0],[0,1],[0,-1]]) {
      const nx = x + dx, ny = y + dy;
      if (nx < 0 || ny < 0 || nx >= w || ny >= h) continue;
      const v = cells[ny * w + nx];
      if (v >= 0) counts.set(v, (counts.get(v) || 0) + 1);
    }
    let best = -1, bestN = 0;
    for (const [v, n] of counts) if (n > bestN) { best = v; bestN = n; }
    if (best >= 0) out[i] = best;
  }
  return out;
}
// bridge fixing: fill empty cells sandwiched between same-color cells
function fixBridges(cells, w, h) {
  const out = cells.slice();
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const i = y * w + x;
    if (cells[i] >= 0) continue;
    const left = x > 0 ? cells[i - 1] : -1, right = x < w - 1 ? cells[i + 1] : -1;
    const up = y > 0 ? cells[i - w] : -1, down = y < h - 1 ? cells[i + w] : -1;
    if (left >= 0 && left === right) out[i] = left;
    else if (up >= 0 && up === down) out[i] = up;
  }
  return out;
}

// ---------- built-in pixel presets (original patterns) ----------
const PRESETS = {
  heart: { label: "Heart", palette: ["#e63946"], rows: [
    ".XX...XX.", "XXXX.XXXX", "XXXXXXXXX", "XXXXXXXXX",
    ".XXXXXXX.", "..XXXXX..", "...XXX...", "....X...."] },
  smiley: { label: "Smiley", palette: ["#ffd23f", "#222222"], rows: [
    "..XXXXX..", ".XXXXXXX.", "XXoXXXoXX", "XXXXXXXXX",
    "XoXXXXXoX", "XXoooooXX", ".XXXXXXX.", "..XXXXX.."] },
  star: { label: "Star", palette: ["#ffb020"], rows: [
    "....X....", "....X....", "...XXX...", "XXXXXXXXX",
    ".XXXXXXX.", "..XXXXX..", ".XX...XX.", "XX.....XX"] },
  bolt: { label: "Bolt", palette: ["#ffe600", "#2563eb"], rows: [
    "....XXXX.", "...XXXX..", "..XXXX...", ".XXXXXX..",
    "....XXX..", "...XXX...", "..XX.....", ".XX......"] },
  crown: { label: "Crown", palette: ["#ffb020", "#e63946"], rows: [
    "X...X...X", "XX..X..XX", "XXX.X.XXX", "XXXXXXXXX",
    "XoXXoXXoX", "XXXXXXXXX", ".XXXXXXX.", "........."] },
  mushroom: { label: "Mushroom", palette: ["#e63946", "#ffffff", "#f2d5a0"], rows: [
    "..XXXXX..", ".XoXXXoX.", "XXoXXXoXX", "XXXXXXXXX",
    "...bbb...", "...bbb...", "..bbbbb..", "........."] },
  rocket: { label: "Rocket", palette: ["#cbd5e1", "#e63946", "#2563eb"], rows: [
    "....X....", "...XXX...", "...XoX...", "...XXX...",
    "..XXXXX..", ".ooXXXoo.", "oo.XXX.oo", "....b...."] },
  cat: { label: "Cat", palette: ["#f59e0b", "#222222"], rows: [
    "XX.....XX", "XXX...XXX", "XXXXXXXXX", "XoXXXXXoX",
    "XXXXXXXXX", "XXXoooXXX", ".XXXXXXX.", "..X...X.."] },
  flower: { label: "Flower", palette: ["#ec4899", "#ffd23f", "#22c55e"], rows: [
    "..XX.XX..", ".XXXXXXX.", "XX.ooo.XX", "XX.ooo.XX",
    ".XXXXXXX.", "..XX.XX..", "....b....", "...bbb..."] },
  ghost: { label: "Ghost", palette: ["#e2e8f0", "#222222"], rows: [
    "..XXXXX..", ".XXXXXXX.", "XXoXXXoXX", "XXXXXXXXX",
    "XXXXXXXXX", "XXXXXXXXX", "XXXXXXXXX", "X.XX.XX.X"] },
  dice: { label: "Dice", palette: ["#f1f5f9", "#e63946"], rows: [
    "XXXXXXXXX", "XoXXXXXoX", "XXXXXXXXX", "XXXXoXXXX",
    "XXXXXXXXX", "XoXXXXXoX", "XXXXXXXXX", "........."] },
  note: { label: "Note", palette: ["#8b5cf6"], rows: [
    ".....XXXX", ".....X..X", ".....X...", ".....X...",
    ".....X...", "..XXXX...", ".XXXXXX..", "..XXXX..."] },
  snowflake: { label: "Snowflake", palette: ["#38bdf8"], rows: [
    "X...X...X", ".X..X..X.", "..X.X.X..", "...XXX...",
    "XXXXXXXXX", "...XXX...", "..X.X.X..", ".X..X..X."] },
  pumpkin: { label: "Pumpkin", palette: ["#f97316", "#222222", "#22c55e"], rows: [
    "....b....", "..XXXXX..", ".XXXXXXX.", "XXoXXXoXX",
    "XXXXXXXXX", "XooXXXooX", ".XoooooX.", "..XXXXX.."] },
  tree: { label: "Tree", palette: ["#16a34a", "#f59e0b", "#8d6e63"], rows: [
    "....o....", "...XXX...", "..XXXXX..", ".XXXXXXX.",
    "XXXXXXXXX", "..XXXXX..", "....b....", "...bbb..."] },
  egg: { label: "Egg", palette: ["#ec4899", "#ffd23f", "#38bdf8"], rows: [
    "...XXX...", "..XoXoX..", ".XXXXXXX.", "XbXbXbXbX",
    "XXXXXXXXX", ".XoXoXoX.", "..XXXXX..", "...XXX..."] },
  dreidel: { label: "Dreidel", palette: ["#2563eb", "#ffd23f"], rows: [
    "....X....", "...XXX...", ".XXXXXXX.", "XXoXXXoXX",
    "XXXXXXXXX", ".XXXXXXX.", "..XXXXX..", "....X...."] },
  soccer: { label: "Soccer", palette: ["#f8fafc", "#222222"], rows: [
    "..XXXXX..", ".XXoXoXX.", "XoXXXXXoX", "XXXoooXXX",
    "XoXXXXXoX", ".XXoXoXX.", "..XXXXX..", "........."] },
  paw: { label: "Paw", palette: ["#8d6e63"], rows: [
    ".XX...XX.", "XXX...XXX", ".XX...XX.", "XX.....XX",
    "XXX...XXX", ".XXXXXXX.", "XXXXXXXXX", ".XXXXXXX."] },
  butterfly: { label: "Butterfly", palette: ["#8b5cf6", "#ec4899"], rows: [
    "XX..X..XX", "XXX.X.XXX", "XoXXoXXoX", ".XXXXXXX.",
    ".XXXXXXX.", "XoXXoXXoX", "XXX.X.XXX", "XX..X..XX"] },
  sun: { label: "Sun", palette: ["#ffd23f", "#f97316"], rows: [
    "X...X...X", ".X.XXX.X.", "..XoXoX..", "XXoooooXX",
    "XXoooooXX", "..XoXoX..", ".X.XXX.X.", "X...X...X"] },
  moon: { label: "Moon", palette: ["#ffd23f"], rows: [
    "...XXXX..", "..XX.....", ".XX......", ".XX......",
    ".XX......", "..XX.....", "...XXXX..", "........."] },
};
const PRESET_CATEGORIES = {
  "Symbols": ["star", "bolt", "crown", "soccer", "sun", "moon", "note", "dice"],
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
  ["outline", "Outline"], ["rounded", "Rounded"], ["circle", "Circle"],
  ["square", "Square"], ["heart", "Heart"], ["star", "Star"],
  ["polygon", "Polygon"], ["shield", "Shield"], ["arch", "Arch"],
  ["hexagon", "Hexagon"], ["diamond", "Diamond"], ["oval", "Oval"],
  ["triangle", "Triangle"], ["cloud", "Cloud"], ["rectangle", "Rectangle"],
  ["octagon", "Octagon"], ["drop", "Drop"], ["flower", "Flower"],
];
const SHAPES = BODY_SHAPES.map(([s]) => s).filter((s) => s !== "rounded" && s !== "outline");
// Only the useful body shapes are offered; the rest stay supported for
// saved designs but are not shown (too many near-duplicates).
const BODY_SHAPE_CHOICES = BODY_SHAPES.filter(([s]) =>
  ["rounded", "square", "circle", "oval", "rectangle", "hexagon"].includes(s));
const ELEMENT_SHAPE_CHOICES = BODY_SHAPES.filter(([s]) =>
  ["circle", "square", "rectangle", "heart", "star", "hexagon", "triangle", "diamond"].includes(s));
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
    // a circle is a true circle: equal axes, diameter = smaller body side
    const cr = shape === "circle" ? Math.min(rx, ry) : rx;
    const pts = [];
    for (let i = 0; i < 72; i++) {
      const a = i / 72 * Math.PI * 2;
      pts.push([cr * Math.cos(a),
        (shape === "oval" ? ry * 0.78 : cr) * Math.sin(a)]);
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
  if (shape === "rectangle") return shapePoints("square", size, sizeY);
  if (shape === "octagon") {
    const pts = [];
    for (let i = 0; i < 8; i++) {
      const a = (Math.PI / 4) * i + Math.PI / 8;
      pts.push([rx * Math.cos(a), ry * Math.sin(a)]);
    }
    return pts;
  }
  if (shape === "drop") {
    const pts = [];
    for (let i = 0; i <= 56; i++) {
      const t = i / 56 * Math.PI * 2;
      const r = 0.62 + 0.38 * Math.sin(t);
      pts.push([rx * r * Math.cos(t) * 0.82, ry * (Math.sin(t) * 0.92 + 0.08)]);
    }
    return pts;
  }
  if (shape === "flower") {
    const pts = [];
    for (let i = 0; i <= 90; i++) {
      const a = i / 90 * Math.PI * 2;
      const r = 0.78 + 0.22 * Math.cos(a * 6);
      pts.push([rx * r * Math.cos(a), ry * r * Math.sin(a)]);
    }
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
    preset: "heart", src: null, aspect: 1, blocks: null,
    align: "center", lineSpacing: 1.15, letterSpacing: 0,
    weight: true, italic: false, curve: 0, outline: false,
  }, props || {});
}
function defaultState() {
  const bolt = makeElement("preset", {
    name: "Bolt", preset: "bolt", size: 17, y: 8,
  });
  const text = makeElement("text", {
    name: "Text", text: "Yanai", color: "#1e3a8a", size: 11, y: -11,
  });
  return {
    version: 5, customized: false,
    body: {
      shape: "rounded", width: 52, depth: 46, thickness: 5, artHeight: 1.6,
      color: "#22304a", mx: true, keychain: false, keychainPos: "top",
      cap: true, capColor: "#ffffff", lockSize: true, polygonSides: 6,
      relief: "flush", socketSize: 14, stemScale: 100,
      bottomText: "", bottomColor: "#2563eb", bottomLogo: null,
      rimHeight: 0, hollow: false, socketRotation: 0, switchType: "mx",
      keychainStyle: "hole", keychainSize: 7,
      texture: { type: "none", color: "#dbeafe", gap: 6, strength: 80 },
    },
    art: {
      resolution: 144, maxColors: 8, brightness: 0, contrast: 0,
      bgTolerance: 14, smooth: true, lock: false, paletteOverrides: [],
      rotation: 0, hue: 0, gamma: 1, margin: 1,
      fillHoles: false, bridge: false, cutToShape: true,
    },
    elements: [bolt, text],
    selectedId: null,
  };
}
function elementHeight(el) {
  if (el.type === "image") return el.size / Math.max(0.1, el.aspect || 1);
  if (el.type === "preset") {
    const p = PRESETS[el.preset] || PRESETS.heart;
    return el.size * p.rows.length / p.rows[0].length;
  }
  if (el.type === "blocks" && el.blocks) return el.size * el.blocks.h / el.blocks.w;
  if (el.type === "text") return el.size * 0.85 * (el.text || "").split("\n").length;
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
  if (!s || !s.body || !Array.isArray(s.elements)) throw new Error("Invalid project file");
  const d = defaultState();
  const out = {
    version: 5,
    customized: !!s.customized,
    body: Object.assign({}, d.body, s.body,
      { relief: (s.body && s.body.relief && s.body.relief !== "raised") ? s.body.relief : "flush" },
      { texture: Object.assign({}, d.body.texture, (s.body || {}).texture) }),
    art: Object.assign({}, d.art, s.art),
    elements: s.elements.map((el) => makeElement(el.type || "shape", el)),
    selectedId: s.selectedId || null,
  };
  if (!out.elements.some((e) => e.id === out.selectedId)) out.selectedId = null;
  return out;
}
// A saved/shared design with no elements must never open as a blank slab:
// fall back to the default composition. Explicitly clearing elements during
// a session still works (that state only exists in memory until next load).
function resolveInitialState(loaded) {
  if (!loaded || !Array.isArray(loaded.elements) || !loaded.elements.length) {
    return defaultState();
  }
  return loaded;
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
function clipGrid(grid, body, art) {
  const margin = art && art.margin != null ? art.margin : 1;
  const { w, h, cells } = grid;
  const cell = body.width / w, cellD = body.depth / h;
  const insetPts = (body.shape === "outline" || (art && art.cutToShape === false)) ? null
    : shapePoints(body.shape, body.width - 2 * margin, body.depth - 2 * margin,
      { sides: body.polygonSides });
  const out = cells.slice();
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    if (out[y * w + x] < 0) continue;
    const cx = -body.width / 2 + (x + 0.5) * cell;
    const cy = body.depth / 2 - (y + 0.5) * cellD;
    if (insetPts && !pointInPolygon(cx, cy, insetPts)) { out[y * w + x] = -1; continue; }
    // the switch hole stays in the body; artwork is not cut square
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
    `Body: ${b.width}×${b.depth} mm, thickness ${b.thickness} mm`,
    `Body color: ${b.color}`,
    `MX hole: ${b.mx ? "Yes" : "No"}`,
    `Keychain hole: ${b.keychain ? "Yes (" + b.keychainPos + ")" : "No"}`,
    `Cap with stem: ${b.cap ? "Yes" : "No"}`,
    `Elements: ${state.elements.filter((e) => e.visible).map((e) => e.name).join(", ") || "None"}`,
    `Artwork colors: ${grid.palette.join(", ") || "None"}`,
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

function parseObj(text) {
  const verts = [], tris = [];
  for (const line of String(text).split(/\r?\n/)) {
    const parts = line.trim().split(/\s+/);
    if (parts[0] === "v") verts.push([Number(parts[1]), Number(parts[2]), Number(parts[3])]);
    else if (parts[0] === "f") {
      const idx = parts.slice(1).map((p) => {
        let n = parseInt(p.split("/")[0], 10);
        if (n < 0) n = verts.length + n + 1;
        return verts[n - 1];
      }).filter(Boolean);
      for (let i = 1; i + 1 < idx.length; i++) tris.push([idx[0], idx[i], idx[i + 1]]);
    }
  }
  return tris;
}
function parse3mfModelXml(xml) {
  const verts = [...xml.matchAll(/<vertex[^>]*x="([\-0-9.eE+]+)"[^>]*y="([\-0-9.eE+]+)"[^>]*z="([\-0-9.eE+]+)"/g)]
    .map((m) => [Number(m[1]), Number(m[2]), Number(m[3])]);
  const tris = [];
  for (const m of xml.matchAll(/<triangle[^>]*v1="(\d+)"[^>]*v2="(\d+)"[^>]*v3="(\d+)"/g)) {
    const t = [verts[+m[1]], verts[+m[2]], verts[+m[3]]];
    if (t.every(Boolean)) tris.push(t);
  }
  return tris;
}

if (typeof module !== "undefined" && module.exports) {
  module.exports = {
    quantize, smoothCells, runsOf, presetGrid, shapePath, shapePoints,
    snapToFilaments, adjustPixel, PRESETS, SHAPES, BODY_SHAPES, FONTS,
    defaultState, makeElement, elementHeight, elementWidth,
    serializeState, deserializeState, resolveInitialState, encodeShare, decodeShare,
    clipGrid, generateScad, paramsText, trianglesToStl, pointInPolygon, parseStl, parseObj, parse3mfModelXml, fillHoles, fixBridges, PRESET_CATEGORIES,
  };
}

// ---------- browser UI ----------
if (typeof document !== "undefined") {
  const $ = (id) => document.getElementById(id);
  const SVGNS = "http://www.w3.org/2000/svg";
  let state = defaultState();
  const ui = { view3d: true, zoom: 1, grid: false, snap: true,
    section: "shape", plate: 256, exploded: false, showSwitch: false,
    cut: false, importedModel: null, category: "Symbols" };
  const imageCache = new Map(); // element id -> HTMLImageElement
  let grid = { w: 1, h: 1, cells: [-1], palette: [] };
  let bottomGrid = null;
  let history = [], historyIdx = -1;

  // ----- load: share hash > autosave > default -----
  try {
    if (location.hash.startsWith("#d=")) {
      state = resolveInitialState(decodeShare(location.hash.slice(3)));
    } else {
      const saved = localStorage.getItem("clicker-generator-v5");
      if (saved) {
        const loaded = deserializeState(saved);
        if (loaded.customized && loaded.elements.length) {
          // older autosaves kept Hebrew layer names: show them in English
          const names = { "לב": "Heart", "טקסט": "Text", "צורה": "Shape", "תמונה": "Image" };
          for (const el of loaded.elements) if (names[el.name]) el.name = names[el.name];
          state = loaded;
        } else if (loaded.customized && !loaded.elements.length) {
          // empty autosave would open as a blank slab: drop it, keep default
          try { localStorage.removeItem("clicker-generator-v5"); } catch (e) {}
        }
      }
    }
  } catch (e) { /* keep default */ }
  state = resolveInitialState(state);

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
    } else if (el.type === "blocks" && el.blocks) {
      const bg = el.blocks;
      const cw = wPx / bg.w, ch = hPx / bg.h;
      for (let y = 0; y < bg.h; y++) for (let x = 0; x < bg.w; x++) {
        const c = bg.cells[y * bg.w + x];
        if (c < 0) continue;
        ctx.fillStyle = bg.palette[c];
        ctx.fillRect(-wPx / 2 + x * cw, -hPx / 2 + y * ch, cw + 0.6, ch + 0.6);
      }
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
      ctx.strokeStyle = el.color;
      const fontCss = (FONTS[el.font] || FONTS.bold).css;
      const family = fontCss.replace(/^bold\s+/, "");
      const weight = el.weight === false ? "" : "bold ";
      const style = el.italic ? "italic " : "";
      const px = el.size / cell;
      ctx.font = `${style}${weight}${px}px ${family}`;
      ctx.textBaseline = "middle";
      ctx.direction = "rtl";
      try { ctx.letterSpacing = `${(el.letterSpacing || 0) / cell}px`; } catch (e) {}
      const lines = String(el.text || "").split("\n");
      const lineH = px * (el.lineSpacing || 1.15);
      lines.forEach((line, li) => {
        const yOff = (li - (lines.length - 1) / 2) * lineH;
        if (el.curve) {
          // draw characters along an arc
          const chars = [...line];
          const radius = px * 220 / Math.max(8, Math.abs(el.curve));
          const dir = el.curve > 0 ? 1 : -1;
          const total = chars.length;
          chars.forEach((ch, ci) => {
            const ang = (ci - (total - 1) / 2) * (px * 0.62 / radius) * -dir;
            ctx.save();
            ctx.translate(Math.sin(ang) * radius * dir,
              yOff + (1 - Math.cos(ang)) * radius * dir);
            ctx.rotate(ang * dir);
            ctx.textAlign = "center";
            if (el.outline) ctx.strokeText(ch, 0, 0); else ctx.fillText(ch, 0, 0);
            ctx.restore();
          });
        } else {
          ctx.textAlign = el.align || "center";
          const xOff = el.align === "right" ? wPx / 2 : el.align === "left" ? -wPx / 2 : 0;
          if (el.outline) ctx.strokeText(line, xOff, yOff);
          else ctx.fillText(line, xOff, yOff);
        }
      });
      try { ctx.letterSpacing = "0px"; } catch (e) {}
    }
    ctx.restore();
  }
  function drawTextureCanvas(ctx, w, h, cell) {
    const t = state.body.texture || { type: "none" };
    if (!t.type || t.type === "none") return;
    const gap = Math.max(2, (t.gap || 6) / cell);
    ctx.save();
    ctx.globalAlpha = (t.strength || 80) / 100;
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
  let bottomLogoImg = null;
  function rasterizeBottom() {
    const b = state.body;
    if (!b.bottomText && !b.bottomLogo) return null;
    const w = state.art.resolution;
    const h = clamp(Math.round(w * b.depth / b.width), 8, 120);
    const cell = b.width / w;
    const cv = document.createElement("canvas");
    cv.width = w; cv.height = h;
    let ctx = null;
    try { ctx = cv.getContext("2d", { willReadFrequently: true }); } catch (e) { return null; }
    if (!ctx) return null;
    if (b.bottomLogo) {
      if (!bottomLogoImg || bottomLogoImg.src !== b.bottomLogo) {
        bottomLogoImg = new Image();
        bottomLogoImg.onload = () => render();
        bottomLogoImg.src = b.bottomLogo;
      }
      if (bottomLogoImg.complete && bottomLogoImg.naturalWidth) {
        const s2 = Math.min(w * 0.7 / bottomLogoImg.naturalWidth,
          h * 0.7 / bottomLogoImg.naturalHeight);
        const dw = bottomLogoImg.naturalWidth * s2;
        const dh = bottomLogoImg.naturalHeight * s2;
        ctx.drawImage(bottomLogoImg, (w - dw) / 2, (h - dh) / 2, dw, dh);
      }
    } else {
      ctx.fillStyle = b.bottomColor;
      ctx.font = `bold ${Math.max(6, b.depth * 0.26 / cell)}px Arial, sans-serif`;
      ctx.textAlign = "center"; ctx.textBaseline = "middle"; ctx.direction = "rtl";
      ctx.fillText(b.bottomText, w / 2, h / 2);
    }
    let data;
    try { data = ctx.getImageData(0, 0, w, h).data; } catch (e) { return null; }
    if (b.bottomLogo) {
      const pixels = [];
      for (let i = 0; i < w * h; i++) {
        pixels.push(data[i * 4 + 3] < 128 ? null
          : [data[i * 4], data[i * 4 + 1], data[i * 4 + 2]]);
      }
      const q = quantize(pixels, 4);
      if (!q.palette.length) return null;
      return { w, h, cells: q.cells, palette: q.palette };
    }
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
    // Supersample 4x, then average each cell: drawing text/shapes directly
    // at grid size (about 14px tall for default text) melts letterforms.
    const SS = 4;
    const cv = document.createElement("canvas");
    cv.width = w * SS; cv.height = h * SS;
    let ctx = null;
    try { ctx = cv.getContext("2d", { willReadFrequently: true }); } catch (e) { ctx = null; }
    if (!ctx) return { w, h, cells: new Array(w * h).fill(-1), palette: [] };
    ctx.scale(SS, SS);
    ctx.translate(w / 2, h / 2);
    drawTextureCanvas(ctx, w, h, cell);
    ctx.rotate(-(a.rotation || 0) * Math.PI / 180);
    for (const el of state.elements) if (el.visible) drawElementCanvas(ctx, el, cell);
    let data;
    try { data = ctx.getImageData(0, 0, w * SS, h * SS).data; }
    catch (e) { return { w, h, cells: new Array(w * h).fill(-1), palette: [] }; }
    const pixels = [];
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
      let cov = 0, r = 0, g = 0, bl = 0;
      for (let sy = 0; sy < SS; sy++) for (let sx = 0; sx < SS; sx++) {
        const j = ((y * SS + sy) * w * SS + x * SS + sx) * 4;
        const al = data[j + 3] / 255;
        cov += al; r += data[j] * al; g += data[j + 1] * al; bl += data[j + 2] * al;
      }
      if (cov / (SS * SS) < 0.45) { pixels.push(null); continue; }
      pixels.push(adjustPixel(r / cov, g / cov, bl / cov,
        a.brightness, a.contrast, a.hue, a.gamma));
    }
    const q = quantize(pixels, a.maxColors);
    let palette = a.lock ? snapToFilaments(q.palette) : q.palette;
    palette = palette.map((hex, i) => a.paletteOverrides[i] || hex);
    const hasText = state.elements.some((el) => el.visible && el.type === "text");
    let cells = a.smooth && !hasText
      ? removeSpecks(smoothCells(q.cells, w, h), w, h, 6) : q.cells;
    if (a.fillHoles) cells = fillHoles(cells, w, h);
    if (a.bridge) cells = fixBridges(cells, w, h);
    const grid = clipGrid({ w, h, cells, palette }, b, a);
    grid.sharp = hasText;
    return grid;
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
    </filter>
    <linearGradient id="bodyShade" x1="0" y1="0" x2="0" y2="1">
      <stop offset="0" stop-color="#ffffff" stop-opacity="0.55"/>
      <stop offset="0.45" stop-color="#ffffff" stop-opacity="0"/>
      <stop offset="1" stop-color="#1c2333" stop-opacity="0.07"/>
    </linearGradient>`;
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
      const bodyD = shapePath(b.shape === "outline" ? "rounded" : b.shape, b.width, b.depth);
      svg.appendChild(svgEl("path", {
        d: bodyD, fill: b.color, stroke: "#c3cfe6", "stroke-width": 0.6,
        filter: "url(#softShadow)",
      }));
      svg.appendChild(svgEl("path", {
        d: bodyD, fill: "url(#bodyShade)", "pointer-events": "none",
      }));
      svg.appendChild(svgEl("path", {
        d: shapePath(b.shape === "outline" ? "rounded" : b.shape,
          Math.max(8, b.width - 3.2), Math.max(8, b.depth - 3.2)),
        fill: "none", stroke: "rgba(28,35,51,.10)", "stroke-width": 0.35,
        "pointer-events": "none",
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
      } else if (el.type === "blocks" && el.blocks) {
        const bg = el.blocks;
        const cw = wMm / bg.w, ch = hMm / bg.h;
        for (let y = 0; y < bg.h; y++) for (let x = 0; x < bg.w; x++) {
          const c = bg.cells[y * bg.w + x];
          if (c < 0) continue;
          g.appendChild(svgEl("rect", {
            x: -wMm / 2 + x * cw, y: -hMm / 2 + y * ch,
            width: cw + 0.15, height: ch + 0.15, fill: bg.palette[c],
          }));
        }
      } else if (el.type === "shape") {
        g.appendChild(svgEl("path", { d: shapePath(el.shape, el.size), fill: el.color }));
      } else if (el.type === "text") {
        const t = svgEl("text", {
          x: el.align === "right" ? wMm / 2 : el.align === "left" ? -wMm / 2 : 0,
          y: 0,
          "text-anchor": el.align === "right" ? "end" : el.align === "left" ? "start" : "middle",
          "dominant-baseline": "middle",
          fill: el.outline ? "none" : el.color,
          stroke: el.outline ? el.color : "none",
          "stroke-width": el.outline ? 0.35 : 0,
          "font-size": el.size, direction: "rtl",
          "unicode-bidi": "plaintext",
          "letter-spacing": el.letterSpacing || 0,
        });
        t.style.fontFamily = (FONTS[el.font] || FONTS.bold).css;
        t.style.fontWeight = el.weight === false ? "400" : "700";
        t.style.fontStyle = el.italic ? "italic" : "normal";
        const lines = String(el.text || "").split("\n");
        lines.forEach((line, li) => {
          const ts = svgEl("tspan", {
            x: el.align === "right" ? wMm / 2 : el.align === "left" ? -wMm / 2 : 0,
            dy: li === 0 ? `${-(lines.length - 1) * 0.5 * (el.lineSpacing || 1.15)}em`
              : `${el.lineSpacing || 1.15}em`,
          });
          ts.textContent = line;
          t.appendChild(ts);
        });
        g.appendChild(t);
      }
      artGroup.appendChild(g);
    }
    // No MX marker over the artwork in 2D: the socket is part of the
    // printed body, and the switch reference lives in the 3D view.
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
        fill: "none", stroke: "#2563eb", "stroke-width": 0.4,
        "stroke-dasharray": "2.2 1.4", rx: 1.5,
      }));
      const scaleH = svgEl("circle", {
        cx: wMm / 2 + 1.5, cy: hMm / 2 + 1.5, r: 2.1,
        fill: "#fff", stroke: "#2563eb", "stroke-width": 0.55,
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
      socketRotation: b.socketRotation, rimHeight: b.rimHeight,
      hollow: b.hollow, keychainStyle: b.keychainStyle,
      keychainSize: b.keychainSize,
      bodyOutlinePoints: b.shape === "outline" ? null
        : shapePoints(b.shape, b.width, b.depth, { sides: b.polygonSides }),
      relief: b.relief, showSwitch: ui.showSwitch,
      bottomGrid,
      bodyFromArtwork: b.shape === "outline",
      bodyShapePoints: b.shape === "outline" ? null
        : shapePoints(b.shape, b.width, b.depth, { sides: b.polygonSides }),
      capShapePoints: b.shape === "outline" ? null
        : shapePoints(b.shape, b.width, b.depth, { sides: b.polygonSides }),
    };
  }
  function draw3d() {
    const canvas = $("preview3d");
    let ok = false;
    try { ok = !!(window.Preview3D && window.MeshEngine && Preview3D.init(canvas)); }
    catch (e) { ok = false; console.error("3D init failed:", e); }
    if (!ok) {
      ui.view3d = false;
      $("editorSvg").hidden = false;
      canvas.hidden = true;
      status("The 3D view did not load on this device; showing the 2D editor instead.");
      return false;
    }
    try {
      Preview3D.setPlate(ui.plate);
      Preview3D.setCut(ui.cut);
      Preview3D.setExtraObjects(ui.importedModel ? [ui.importedModel] : []);
      Preview3D.setModel(
        MeshEngine.buildModel(modelOptions(ui.exploded ? "exploded" : "preview")),
        state.body.width, ui.exploded ? "exploded" : "preview");
    } catch (e) {
      console.error("3D preview failed:", e);
      ui.view3d = false;
      $("editorSvg").hidden = false;
      canvas.hidden = true;
      status("The 3D view failed on this device; showing the 2D editor instead.");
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
      cap.textContent = "Color " + (i + 1);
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
      mk(el.visible ? "◉" : "○", "Show/hide", () => { el.visible = !el.visible; commit(); });
      mk("↑", "Layer up", () => moveLayer(el, 1));
      mk("↓", "Layer down", () => moveLayer(el, -1));
      mk("⧉", "Duplicate", () => duplicateElement(el));
      mk("✕", "Delete", () => deleteElement(el));
      row.addEventListener("click", () => { state.selectedId = el.id; render(); });
      list.appendChild(row);
    });
    if (!state.elements.length) {
      const box = document.createElement("div");
      box.className = "layers-empty";
      box.innerHTML = "<p class='note'>No elements yet. Start with one of the options:</p>";
      const actions = document.createElement("div");
      actions.className = "row";
      const mkAction = (label, fn) => {
        const btn = document.createElement("button");
        btn.textContent = label;
        btn.addEventListener("click", fn);
        actions.appendChild(btn);
      };
      mkAction("Ready-made", () => loadPreset("heart"));
      mkAction("Upload image", () => $("imageInput").click());
      mkAction("Add text", () => addElement(makeElement("text", {
        name: "Text", text: "My name", color: "#2563eb", size: 11, y: -12,
      })));
      mkAction("Reset to default", () => resetToDefault());
      box.appendChild(actions);
      list.appendChild(box);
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
    copy.name = el.name + " (copy)";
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

  // keep text (and other elements) inside the body after shape/size
  // changes: shrink oversized text, clamp positions, warn once
  function fitElementsToBody(notify) {
    const b = state.body;
    const maxW = Math.max(14, b.width - 5), maxH = Math.max(12, b.depth - 5);
    let changed = false;
    for (const el of state.elements) {
      if (el.type === "text") {
        let guard = 0;
        while (elementWidth(el) > maxW && el.size > 6 && guard++ < 40) {
          el.size = Math.max(6, el.size * 0.94);
          changed = true;
        }
        while (elementHeight(el) > maxH && el.size > 6 && guard++ < 80) {
          el.size = Math.max(6, el.size * 0.94);
          changed = true;
        }
      }
      const hw = elementWidth(el) / 2, hh = elementHeight(el) / 2;
      const nx = clamp(el.x, -Math.max(0, b.width / 2 - Math.min(hw, b.width / 2)),
        Math.max(0, b.width / 2 - Math.min(hw, b.width / 2)));
      const ny = clamp(el.y, -Math.max(0, b.depth / 2 - Math.min(hh, b.depth / 2)),
        Math.max(0, b.depth / 2 - Math.min(hh, b.depth / 2)));
      if (nx !== el.x || ny !== el.y) { el.x = nx; el.y = ny; changed = true; }
    }
    if (changed && notify) status("Text was fitted to the body so it doesn't overflow.");
    return changed;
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
    $("smoothToggle").textContent = a.smooth ? "Smooth single pixels ✓" : "Smooth single pixels";
    $("lockToggle").classList.toggle("active", a.lock);
    $("lockToggle").textContent = a.lock ? "Locked to filament colors ✓" : "Lock to filament colors";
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
    $("mxToggle").textContent = b.mx ? "Cherry MX switch hole ✓" : "Cherry MX switch hole";
    $("holeToggle").classList.toggle("active", b.keychain);
    $("holeToggle").textContent = b.keychain ? "Keychain hole ✓" : "Keychain hole";
    $("holePos").value = b.keychainPos;
    $("holePosWrap").style.opacity = b.keychain ? "1" : ".45";
    $("capToggle").classList.toggle("active", b.cap);
    $("capToggle").textContent = b.cap ? "Cap + Cherry MX stem ✓" : "Cap + Cherry MX stem";
    $("capColor").value = b.capColor;
    document.querySelectorAll("[data-body-shape]").forEach((btn) =>
      btn.classList.toggle("active", btn.dataset.bodyShape === b.shape));
    $("view3dBtn").classList.toggle("active", ui.view3d);
    $("sizeLabel").textContent =
      `${b.width}×${b.depth} mm · base ${b.thickness} mm · ${grid.palette.length} colors · ${state.elements.filter((e) => e.visible).length} elements`;
    const dims = $("dimsNote");
    if (dims) dims.textContent =
      `Size: ${b.width}×${b.depth} mm, base ${b.thickness} mm thick` +
      (b.cap ? ", with a cap and MX stem beside the body in the print file." : ".");
    $("lockSizeToggle").classList.toggle("active", b.lockSize);
    $("lockSizeToggle").textContent = b.lockSize ? "Size ratio locked ✓" : "Lock size ratio";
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
    $("switchToggle").textContent = ui.showSwitch ? "Hide MX switch" : "Show MX switch";
    $("cutToggle").classList.toggle("active", ui.cut);
    $("cutToggle").textContent = ui.cut ? "Close cut" : "Cut open";
    for (const id of ["assembledBtn", "explodedBtn", "switchToggle", "cutToggle", "plateSelect"]) {
      $(id).disabled = !ui.view3d;
      $(id).title = ui.view3d ? "" : "Available in 3D view";
    }
    $("hueRange").value = state.art.hue; $("hueLabel").textContent = state.art.hue;
    $("gammaRange").value = state.art.gamma; $("gammaLabel").textContent = state.art.gamma;
    $("marginRange").value = state.art.margin; $("marginLabel").textContent = state.art.margin;
    $("holesToggle").classList.toggle("active", state.art.fillHoles);
    $("bridgeToggle").classList.toggle("active", state.art.bridge);
    $("cutArtToggle").classList.toggle("active", state.art.cutToShape);
    $("cutArtToggle").textContent = state.art.cutToShape ? "Cut to body shape ✓" : "Cut to body shape";
    $("textureStrength").value = b.texture.strength;
    $("textureStrengthLabel").textContent = b.texture.strength;
    $("rimRange").value = b.rimHeight; $("rimLabel").textContent = b.rimHeight;
    $("hollowToggle").classList.toggle("active", b.hollow);
    $("hollowToggle").textContent = b.hollow ? "Hollow base ✓" : "Hollow base";
    $("switchType").value = b.switchType;
    $("socketRotRange").value = b.socketRotation;
    $("socketRotLabel").textContent = b.socketRotation;
    $("keychainStyle").value = b.keychainStyle;
    $("keychainSize").value = b.keychainSize;
    $("keychainSizeLabel").textContent = b.keychainSize;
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
      $("elTextAdv").style.display = sel.type === "text" ? "" : "none";
      $("elAlign").value = sel.align || "center";
      $("elLineSpacing").value = sel.lineSpacing || 1.15;
      $("elLineLabel").textContent = sel.lineSpacing || 1.15;
      $("elLetterSpacing").value = sel.letterSpacing || 0;
      $("elLetterLabel").textContent = sel.letterSpacing || 0;
      $("elCurve").value = sel.curve || 0;
      $("elCurveLabel").textContent = sel.curve || 0;
      $("elWeightToggle").classList.toggle("active", sel.weight !== false);
      $("elItalicToggle").classList.toggle("active", !!sel.italic);
      $("elOutlineToggle").classList.toggle("active", !!sel.outline);
      if (document.activeElement !== $("elX")) $("elX").value = Math.round(sel.x);
      if (document.activeElement !== $("elY")) $("elY").value = Math.round(sel.y);
    }
  }

  function render() {
    grid = rasterize();
    bottomGrid = rasterizeBottom();
    $("stage").dataset.view = ui.view3d ? "3d" : "2d";
    $("editorSvg").hidden = ui.view3d;
    $("preview3d").hidden = !ui.view3d;
    if (ui.view3d) draw3d();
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
    status("Ready-made design loaded ✓ you can move and resize it.");
  }
  function presetThumb(name) {
    // clean drawn thumbnail from the preset pattern itself (no emoji)
    const p = PRESETS[name];
    const w = p.rows[0].length, h = p.rows.length;
    let rects = "";
    p.rows.forEach((row, ry) => {
      [...row].forEach((ch, rx) => {
        if (ch === ".") return;
        const fill = p.palette[Math.min(presetCharIndex(ch), p.palette.length - 1)];
        rects += `<rect x="${rx}" y="${ry}" width="1.04" height="1.04" rx="0.22" fill="${fill}"/>`;
      });
    });
    return `<svg class="pthumb" viewBox="0 0 ${w} ${h}" aria-hidden="true">${rects}</svg>`;
  }
  function presetButton(name, gridStyle) {
    const p = PRESETS[name];
    const btn = document.createElement("button");
    btn.dataset.preset = name;
    const label = p.label.replace(/^\S+\s/, "");
    btn.innerHTML = gridStyle
      ? `${presetThumb(name)}<span>${label}</span>`
      : `${presetThumb(name)}<span>${label}</span>`;
    btn.addEventListener("click", () => loadPreset(name));
    return btn;
  }
  function renderSeasonal() {
    const gridEl = $("seasonalGrid");
    gridEl.innerHTML = "";
    const names = PRESET_CATEGORIES[ui.category] || Object.keys(PRESETS);
    names.forEach((name) => gridEl.appendChild(presetButton(name, true)));
    const designGrid = $("designGrid");
    if (designGrid && !designGrid.children.length) {
      const designs = [
        ["Bolt + name", "bolt", "Yanai"], ["Star + name", "star", "Yanai"],
        ["Crown + name", "crown", "Yanai"], ["Soccer + name", "soccer", "Yanai"],
        ["Bolt only", "bolt", ""], ["Moon + name", "moon", "Yanai"],
      ];
      designs.forEach(([label, preset, text]) => {
        const btn = document.createElement("button");
        btn.innerHTML = `${presetThumb(preset)}<span>${label}</span>`;
        btn.addEventListener("click", () => {
          const els = [makeElement("preset", {
            name: PRESETS[preset].label, preset,
            size: text ? 17 : 26, y: text ? 8 : 0,
          })];
          if (text) els.push(makeElement("text", {
            name: "Text", text, color: "#1e3a8a", size: 11, y: -11,
          }));
          state.elements = els;
          state.selectedId = els[els.length - 1].id;
          commit();
          status("Ready-made design loaded \u2713 drag the layers to move them.");
        });
        designGrid.appendChild(btn);
      });
    }
  }
  renderSeasonal();
  const ICON_LIBRARY = [
    ["★", "star"], ["♥", "heart love"], ["⚡", "bolt lightning"],
    ["☀", "sun"], ["☾", "moon"], ["♫", "music note"],
    ["⚽", "soccer ball"], ["✈", "plane"], ["♞", "chess knight"],
    ["⚙", "gear settings"], ["✚", "plus"], ["➤", "arrow"],
    ["❄", "snow"], ["⚓", "anchor"], ["✂", "scissors"],
    ["⌂", "home house"], ["✉", "mail"], ["♛", "queen crown"],
    ["☮", "peace"], ["☯", "yin yang"], ["♻", "recycle"],
    ["✔", "check"], ["✖", "x"], ["∞", "infinity"],
  ];
  function renderIcons(filter) {
    const gridEl = $("iconGrid");
    gridEl.innerHTML = "";
    const q = (filter || "").trim().toLowerCase();
    for (const [glyph, keywords] of ICON_LIBRARY) {
      if (q && !keywords.toLowerCase().includes(q) && glyph !== q) continue;
      const btn = document.createElement("button");
      btn.textContent = glyph;
      btn.title = keywords;
      btn.addEventListener("click", () => {
        addElement(makeElement("text", {
          name: "Icon " + glyph, text: glyph, color: "#334155", size: 16, y: 4,
        }));
      });
      gridEl.appendChild(btn);
    }
    if (!gridEl.children.length) gridEl.innerHTML = "<p class='note'>No icon found.</p>";
  }
  renderIcons("");
  $("iconSearch").addEventListener("input", (e) => renderIcons(e.target.value));
  const bodyShapeRow = $("bodyShapeRow");
  for (const [shape, label] of BODY_SHAPE_CHOICES) {
    const btn = document.createElement("button");
    btn.textContent = label;
    btn.dataset.bodyShape = shape;
    btn.addEventListener("click", () => {
      state.body.shape = shape;
      fitElementsToBody(true);
      commit(); // render() rebuilds the 3D model live when in 3D
    });
    bodyShapeRow.appendChild(btn);
  }
  const elShapeSel = $("elShape");
  for (const [shape, label] of ELEMENT_SHAPE_CHOICES) {
    const opt = document.createElement("option");
    opt.value = shape; opt.textContent = label;
    elShapeSel.appendChild(opt);
  }

  // ----- icon rail / sections (desktop) -----
  const SECTIONS = [
    ["shape", '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 3.5l7.5 4.3v8.4L12 20.5l-7.5-4.3V7.8z"/></svg>', "Shape"],
    ["text", '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M5 6.5h14M12 6.5v12M9 18.5h6"/></svg>', "Text"],
    ["body", '<svg viewBox="0 0 24 24" aria-hidden="true"><rect x="4.5" y="7.5" width="15" height="10" rx="3"/></svg>', "Body"],
    ["texture", '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4.5 8.5h15M4.5 12h15M4.5 15.5h15"/></svg>', "Texture"],
    ["colors", '<svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="7.5"/><path d="M12 4.5a7.5 7.5 0 0 1 0 15z" fill="currentColor"/></svg>', "Colors"],
    ["relief", '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 17.5l4.5-6 3.5 3.5 3-4 5 6.5"/></svg>', "Relief"],
    ["clicker", '<svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="7.5"/><circle cx="12" cy="12" r="2.5"/></svg>', "Clicker"],
    ["keychain", '<svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="6" r="2.5"/><path d="M12 8.5v10.5M12 15h3"/></svg>', "Keychain"],
    ["bottom", '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 4.5v11M7.5 11.5l4.5 4.5 4.5-4.5M5 20h14"/></svg>', "Bottom"],
    ["fit", '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4.5 12h15M8.5 8v8M15.5 8v8"/></svg>', "Fit"],
    ["export", '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 4.5v11M7.5 11l4.5 4.5 4.5-4.5M5 19.5h14"/></svg>', "Download"],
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

  function resetToDefault() {
    if (state.elements.length && !window.confirm("Reset the design to the default? Your current layers will be removed (Undo can bring them back).")) return;
    state = defaultState();
    imageCache.clear();
    try { localStorage.removeItem("clicker-generator-v5"); } catch (e) {}
    pushHistory();
    render();
    status("Design reset to default: blue text only.");
  }
  const resetBtn = $("resetDefaultBtn");
  if (resetBtn) resetBtn.addEventListener("click", resetToDefault);

  // ----- add elements -----
  function addImageFile(file) {
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      const img = new Image();
      img.onload = () => {
        // crop empty margins so the artwork fills the space it is given
        const trimmed = trimImage(img);
        const el = makeElement("image", {
          name: cleanLayerName(file.name, "Image"),
          src: trimmed.src,
          aspect: trimmed.aspect,
          size: Math.min(state.body.width, state.body.depth) * 0.78, y: 2,
        });
        const trimmedImg = new Image();
        trimmedImg.onload = () => { if (typeof render === "function") render(); };
        trimmedImg.src = trimmed.src;
        imageCache.set(el.id, trimmedImg);
        // Export must look like the preview: a colorful image needs the
        // full palette and a fine grid, or distinct hues merge away.
        state.art.maxColors = Math.max(state.art.maxColors || 0, 8);
        state.art.resolution = Math.max(state.art.resolution || 0, 144);
        if (!state.customized) {
          state.elements = [el];
          state.selectedId = el.id;
          state.art.paletteOverrides = [];
          commit();
        } else addElement(el);
        status("Image added ✓ drag it to the position you want.");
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
    state.art.maxColors = Number($("svgColors").value) || 4;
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
        status("SVG added as a layer ✓");
      };
      img.onerror = () => status("Could not read the SVG file.");
      img.src = src;
    });
  });
  const modelState = { tris: null, name: "", scale: 100, rot: 0, x: 56, y: 0, cut: 100, hollow: false };
  function applyImportedModel() {
    if (!modelState.tris) return;
    let min = [1e9, 1e9, 1e9], max = [-1e9, -1e9, -1e9];
    for (const t of modelState.tris) for (const p of t) p.forEach((v, i) => {
      min[i] = Math.min(min[i], v); max[i] = Math.max(max[i], v);
    });
    const size = max.map((v, i) => v - min[i]);
    const base = 42 / Math.max(...size, 1) * modelState.scale / 100;
    const cx = (min[0] + max[0]) / 2, cy = (min[1] + max[1]) / 2;
    const cutZ = min[2] + size[2] * modelState.cut / 100;
    const rot = modelState.rot * Math.PI / 180;
    const moved = [];
    for (const t of modelState.tris) {
      if (t.every((p) => p[2] > cutZ)) continue;
      moved.push(t.map(([x, y, z]) => {
        const lx = (x - cx) * base, ly = (y - cy) * base;
        return [
          lx * Math.cos(rot) - ly * Math.sin(rot) + modelState.x,
          lx * Math.sin(rot) + ly * Math.cos(rot) + modelState.y,
          (Math.min(z, cutZ) - min[2]) * base,
        ];
      }));
    }
    ui.importedModel = {
      name: "imported",
      color: modelState.hollow ? "#cbd5e1" : "#94a3c0",
      triangles: moved,
    };
    $("modelInfo").textContent =
      `${modelState.name}: ${modelState.tris.length} triangles, ${size.map((v) => v.toFixed(1)).join("×")} mm` +
      (modelState.hollow ? " · hollow (view)" : " · solid") +
      ". Shown next to the clicker for comparison, not part of the print.";
    ui.view3d = true;
    render();
  }
  async function read3mf(buf) {
    const dv = new DataView(buf);
    const bytes = new Uint8Array(buf);
    // find End of Central Directory
    let eocd = -1;
    for (let i = buf.byteLength - 22; i >= 0; i--) {
      if (dv.getUint32(i, true) === 0x06054b50) { eocd = i; break; }
    }
    if (eocd < 0) return [];
    const count = dv.getUint16(eocd + 10, true);
    let off = dv.getUint32(eocd + 16, true);
    for (let n = 0; n < count; n++) {
      const method = dv.getUint16(off + 10, true);
      const compSize = dv.getUint32(off + 20, true);
      const nameLen = dv.getUint16(off + 28, true);
      const extraLen = dv.getUint16(off + 30, true);
      const commentLen = dv.getUint16(off + 32, true);
      const localOff = dv.getUint32(off + 42, true);
      const name = new TextDecoder().decode(bytes.slice(off + 46, off + 46 + nameLen));
      if (/3dmodel\.model$/i.test(name)) {
        const lNameLen = dv.getUint16(localOff + 26, true);
        const lExtraLen = dv.getUint16(localOff + 28, true);
        const dataStart = localOff + 30 + lNameLen + lExtraLen;
        const comp = bytes.slice(dataStart, dataStart + compSize);
        let xml;
        if (method === 0) xml = new TextDecoder().decode(comp);
        else if (typeof DecompressionStream !== "undefined") {
          const stream = new Blob([comp]).stream()
            .pipeThrough(new DecompressionStream("deflate-raw"));
          xml = await new Response(stream).text();
        } else return [];
        return parse3mfModelXml(xml);
      }
      off += 46 + nameLen + extraLen + commentLen;
    }
    return [];
  }
  $("modelInput").addEventListener("change", async (e) => {
    const file = e.target.files[0];
    e.target.value = "";
    if (!file) return;
    const buf = await file.arrayBuffer();
    let tris = [];
    if (/\.obj$/i.test(file.name)) tris = parseObj(new TextDecoder().decode(buf));
    else if (/\.3mf$/i.test(file.name)) tris = await read3mf(buf);
    else tris = parseStl(buf);
    if (!tris.length) { status("No triangles found in the model file."); return; }
    modelState.tris = tris;
    modelState.name = file.name;
    applyImportedModel();
  });
  document.querySelectorAll("[data-example-model]").forEach((btn) => {
    btn.addEventListener("click", () => {
      const kind = btn.dataset.exampleModel;
      const tris = [];
      if (kind === "cube") MeshEngine.addBox(tris, -10, -10, 0, 20, 20, 20);
      else if (kind === "heart") MeshEngine.addPrism(tris, heartPoints(34), 0, 10);
      else MeshEngine.addPrism(tris, starPoints(18, 8), 0, 10);
      modelState.tris = tris;
      modelState.name = "Example: " + kind;
      applyImportedModel();
    });
  });
  const bindModel = (id, key, labelId) => {
    $(id).addEventListener("input", (e) => {
      modelState[key] = Number(e.target.value);
      if (labelId) $(labelId).textContent = e.target.value;
      applyImportedModel();
    });
  };
  bindModel("modelScale", "scale", "modelScaleLabel");
  bindModel("modelRot", "rot", "modelRotLabel");
  bindModel("modelCut", "cut", "modelCutLabel");
  $("modelX").addEventListener("change", (e) => { modelState.x = Number(e.target.value) || 56; applyImportedModel(); });
  $("modelY").addEventListener("change", (e) => { modelState.y = Number(e.target.value) || 0; applyImportedModel(); });
  $("modelHollowToggle").addEventListener("click", (e) => {
    modelState.hollow = !modelState.hollow;
    e.target.classList.toggle("active", modelState.hollow);
    applyImportedModel();
  });

  // ----- blocks pixel editor -----
  const blocks = {
    w: 24, h: 20, cells: new Array(24 * 20).fill(-1),
    palette: [], tool: "draw", history: [], hIdx: -1,
  };
  function blocksColorIndex(hex) {
    let i = blocks.palette.indexOf(hex);
    if (i < 0) { blocks.palette.push(hex); i = blocks.palette.length - 1; }
    return i;
  }
  function drawBlocks() {
    const cv = $("blocksCanvas");
    let ctx = null;
    try { ctx = cv.getContext("2d"); } catch (e) { return; }
    if (!ctx || typeof ctx.clearRect !== "function") return;
    const cw = cv.width / blocks.w, ch = cv.height / blocks.h;
    ctx.clearRect(0, 0, cv.width, cv.height);
    for (let y = 0; y < blocks.h; y++) for (let x = 0; x < blocks.w; x++) {
      const c = blocks.cells[y * blocks.w + x];
      if (c < 0) continue;
      ctx.fillStyle = blocks.palette[c];
      ctx.fillRect(x * cw, y * ch, cw, ch);
    }
    ctx.strokeStyle = "rgba(120,130,150,.35)";
    ctx.lineWidth = 1;
    for (let x = 0; x <= blocks.w; x++) {
      ctx.beginPath(); ctx.moveTo(x * cw, 0); ctx.lineTo(x * cw, cv.height); ctx.stroke();
    }
    for (let y = 0; y <= blocks.h; y++) {
      ctx.beginPath(); ctx.moveTo(0, y * ch); ctx.lineTo(cv.width, y * ch); ctx.stroke();
    }
  }
  function blocksPush() {
    blocks.history = blocks.history.slice(0, blocks.hIdx + 1);
    blocks.history.push(JSON.stringify({ cells: blocks.cells, palette: blocks.palette }));
    if (blocks.history.length > 40) blocks.history.shift();
    blocks.hIdx = blocks.history.length - 1;
  }
  function blocksRestore(snap) {
    const d = JSON.parse(snap);
    blocks.cells = d.cells; blocks.palette = d.palette;
    drawBlocks();
  }
  blocksPush(); drawBlocks();
  document.querySelectorAll("#blocksTools button").forEach((btn) => {
    btn.addEventListener("click", () => {
      blocks.tool = btn.dataset.btool;
      document.querySelectorAll("#blocksTools button").forEach((b) =>
        b.classList.toggle("active", b === btn));
    });
  });
  $("blocksUndo").addEventListener("click", () => {
    if (blocks.hIdx > 0) { blocks.hIdx--; blocksRestore(blocks.history[blocks.hIdx]); }
  });
  $("blocksRedo").addEventListener("click", () => {
    if (blocks.hIdx < blocks.history.length - 1) {
      blocks.hIdx++; blocksRestore(blocks.history[blocks.hIdx]);
    }
  });
  $("blocksClear").addEventListener("click", () => {
    blocks.cells = new Array(blocks.w * blocks.h).fill(-1);
    blocksPush(); drawBlocks();
  });
  $("blocksImportBtn").addEventListener("click", () => {
    // import current artwork grid into the blocks editor
    const src = grid;
    blocks.palette = src.palette.slice();
    blocks.cells = new Array(blocks.w * blocks.h).fill(-1);
    for (let y = 0; y < blocks.h; y++) for (let x = 0; x < blocks.w; x++) {
      const sx = Math.floor(x * src.w / blocks.w);
      const sy = Math.floor(y * src.h / blocks.h);
      blocks.cells[y * blocks.w + x] = src.cells[sy * src.w + sx];
    }
    blocksPush(); drawBlocks();
    status("Current artwork imported as blocks ✓");
  });
  $("blocksApplyBtn").addEventListener("click", () => {
    if (!blocks.cells.some((c) => c >= 0)) { status("Draw something with blocks first."); return; }
    addElement(makeElement("blocks", {
      name: "Blocks",
      size: Math.min(state.body.width, state.body.depth) * 0.8, y: 2,
      blocks: { w: blocks.w, h: blocks.h, cells: blocks.cells.slice(), palette: blocks.palette.slice() },
    }));
    status("Blocks added to clicker ✓");
  });
  (() => {
    const cv = $("blocksCanvas");
    let drawing = null;
    const cellAt = (e) => {
      const rect = cv.getBoundingClientRect();
      return {
        x: clamp(Math.floor((e.clientX - rect.left) / rect.width * blocks.w), 0, blocks.w - 1),
        y: clamp(Math.floor((e.clientY - rect.top) / rect.height * blocks.h), 0, blocks.h - 1),
      };
    };
    const paint = (x, y, value) => { blocks.cells[y * blocks.w + x] = value; };
    const line = (a, b, value) => {
      const steps = Math.max(Math.abs(b.x - a.x), Math.abs(b.y - a.y), 1);
      for (let i = 0; i <= steps; i++) {
        paint(Math.round(a.x + (b.x - a.x) * i / steps),
          Math.round(a.y + (b.y - a.y) * i / steps), value);
      }
    };
    cv.addEventListener("pointerdown", (e) => {
      e.preventDefault();
      try { cv.setPointerCapture(e.pointerId); } catch (_) {}
      const p = cellAt(e);
      const value = blocks.tool === "erase" ? -1 : blocksColorIndex($("blocksColor").value);
      drawing = { start: p, value, snapshot: blocks.cells.slice() };
      if (blocks.tool === "draw" || blocks.tool === "erase") paint(p.x, p.y, value);
      else if (blocks.tool === "bucket") {
        const target = blocks.cells[p.y * blocks.w + p.x];
        const queue = [p];
        while (queue.length) {
          const q = queue.pop();
          if (q.x < 0 || q.y < 0 || q.x >= blocks.w || q.y >= blocks.h) continue;
          if (blocks.cells[q.y * blocks.w + q.x] !== target) continue;
          blocks.cells[q.y * blocks.w + q.x] = value;
          queue.push({ x: q.x + 1, y: q.y }, { x: q.x - 1, y: q.y },
            { x: q.x, y: q.y + 1 }, { x: q.x, y: q.y - 1 });
        }
      }
      drawBlocks();
    });
    cv.addEventListener("pointermove", (e) => {
      if (!drawing) return;
      e.preventDefault();
      const p = cellAt(e);
      if (blocks.tool === "draw" || blocks.tool === "erase") {
        line(drawing.last || drawing.start, p, drawing.value);
        drawing.last = p;
      } else if (["line", "rect", "ellipse", "select"].includes(blocks.tool)) {
        blocks.cells = drawing.snapshot.slice();
        const a = drawing.start;
        if (blocks.tool === "line") line(a, p, drawing.value);
        else if (blocks.tool === "rect" || blocks.tool === "select") {
          for (let y = Math.min(a.y, p.y); y <= Math.max(a.y, p.y); y++)
            for (let x = Math.min(a.x, p.x); x <= Math.max(a.x, p.x); x++)
              if (blocks.tool === "rect" || x === a.x || x === p.x || y === a.y || y === p.y)
                paint(x, y, drawing.value);
        } else if (blocks.tool === "ellipse") {
          const cx = (a.x + p.x) / 2, cy = (a.y + p.y) / 2;
          const rx = Math.max(0.5, Math.abs(p.x - a.x) / 2);
          const ry = Math.max(0.5, Math.abs(p.y - a.y) / 2);
          for (let y = 0; y < blocks.h; y++) for (let x = 0; x < blocks.w; x++)
            if (((x - cx) / rx) ** 2 + ((y - cy) / ry) ** 2 <= 1) paint(x, y, drawing.value);
        }
      }
      drawBlocks();
    });
    const endBlocks = () => {
      if (drawing) { blocksPush(); drawing = null; }
    };
    cv.addEventListener("pointerup", endBlocks);
    cv.addEventListener("pointercancel", endBlocks);
  })();

  const stage = $("stage");
  stage.addEventListener("dragover", (e) => e.preventDefault());
  stage.addEventListener("drop", (e) => {
    e.preventDefault();
    const file = e.dataTransfer.files && e.dataTransfer.files[0];
    if (file && file.type.startsWith("image/")) addImageFile(file);
  });
  $("addTextBtn").addEventListener("click", () => {
    addElement(makeElement("text", {
      name: "Text", text: "My name", color: "#2563eb", size: 11, y: -12,
    }));
  });
  $("addShapeBtn").addEventListener("click", () => {
    addElement(makeElement("shape", {
      name: "Shape", shape: "star", color: "#ffb020", size: 20, y: 4,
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
    sel.name = "Text: " + (e.target.value || "").slice(0, 12);
    fitElementsToBody(true);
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
    fitElementsToBody(false);
  });
  bindRange("depthRange", (v) => { state.body.depth = v; fitElementsToBody(false); });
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

  // ----- v8 controls -----
  bindRange("hueRange", (v) => { state.art.hue = v; });
  bindRange("gammaRange", (v) => { state.art.gamma = v; });
  bindRange("marginRange", (v) => { state.art.margin = v; });
  bindRange("textureStrength", (v) => { state.body.texture.strength = v; });
  bindRange("rimRange", (v) => { state.body.rimHeight = v; });
  bindRange("socketRotRange", (v) => { state.body.socketRotation = v; });
  bindRange("keychainSize", (v) => { state.body.keychainSize = v; });
  $("holesToggle").addEventListener("click", () => { state.art.fillHoles = !state.art.fillHoles; commit(); });
  $("bridgeToggle").addEventListener("click", () => { state.art.bridge = !state.art.bridge; commit(); });
  $("cutArtToggle").addEventListener("click", () => { state.art.cutToShape = !state.art.cutToShape; commit(); });
  $("hollowToggle").addEventListener("click", () => { state.body.hollow = !state.body.hollow; commit(); });
  $("mirrorArtBtn").addEventListener("click", () => {
    state.elements.forEach((el) => { el.x = -el.x; el.flipX = !el.flipX; });
    commit();
  });
  $("switchType").addEventListener("change", (e) => {
    state.body.switchType = e.target.value;
    state.body.socketSize = e.target.value === "mxplus" ? 14.6
      : e.target.value === "low" ? 13.8 : 14;
    commit();
  });
  $("keychainStyle").addEventListener("change", (e) => {
    state.body.keychainStyle = e.target.value; commit();
  });
  $("bottomLogoInput").addEventListener("change", (e) => {
    const file = e.target.files[0];
    e.target.value = "";
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => { state.body.bottomLogo = reader.result; commit(); };
    reader.readAsDataURL(file);
  });
  // filament palette quick-pick for body color
  for (const hex of FILAMENT_COLORS) {
    const btn = document.createElement("button");
    btn.title = hex;
    btn.style.cssText = `background:${hex};width:30px;height:30px;min-height:30px;padding:0;border-radius:6px`;
    btn.addEventListener("click", () => { state.body.color = hex; commit(); });
    $("bodyPalette").appendChild(btn);
  }
  // text advanced wiring
  $("elAlign").addEventListener("change", selProp((sel, e) => { sel.align = e.target.value; }, true));
  const bindElRange = (id, key) => {
    $(id).addEventListener("input", selProp((sel, e) => { sel[key] = Number(e.target.value); }));
    $(id).addEventListener("change", () => commit());
  };
  bindElRange("elLineSpacing", "lineSpacing");
  bindElRange("elLetterSpacing", "letterSpacing");
  bindElRange("elCurve", "curve");
  $("elWeightToggle").addEventListener("click", selProp((sel) => { sel.weight = sel.weight === false; }, true));
  $("elItalicToggle").addEventListener("click", selProp((sel) => { sel.italic = !sel.italic; }, true));
  $("elOutlineToggle").addEventListener("click", selProp((sel) => { sel.outline = !sel.outline; }, true));

  // theme / settings / help
  function setTheme(dark) {
    document.body.dataset.theme = dark ? "dark" : "";
    $("themeBtn").textContent = dark ? "Light" : "Dark";
    try { localStorage.setItem("clicker-theme", dark ? "dark" : "light"); } catch (e) {}
  }
  try { setTheme(localStorage.getItem("clicker-theme") === "dark"); } catch (e) {}
  $("themeBtn").addEventListener("click", () =>
    setTheme(document.body.dataset.theme !== "dark"));
  $("settingsThemeBtn").addEventListener("click", () =>
    setTheme(document.body.dataset.theme !== "dark"));
  $("settingsBtn").addEventListener("click", () => $("settingsDialog").showModal());
  $("settingsClose").addEventListener("click", () => $("settingsDialog").close());
  $("helpBtn").addEventListener("click", () => $("helpDialog").showModal());
  $("helpClose").addEventListener("click", () => $("helpDialog").close());
  $("settingsPlate").addEventListener("change", (e) => {
    ui.plate = Number(e.target.value);
    $("plateSelect").value = e.target.value;
    render();
  });

  // ----- view controls -----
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
    ui.exploded = true; ui.view3d = true; ui.showSwitch = true; render();
  });
  $("switchToggle").addEventListener("click", () => {
    ui.showSwitch = !ui.showSwitch; ui.view3d = true; render();
  });
  $("cutToggle").addEventListener("click", () => {
    ui.cut = !ui.cut; ui.view3d = true; render();
  });

  // ----- press the cap: animation + real click sound -----
  let audioCtx = null;
  function clickSound(down) {
    try {
      audioCtx = audioCtx || new (window.AudioContext || window.webkitAudioContext)();
      if (audioCtx.state === "suspended") audioCtx.resume();
      const t = audioCtx.currentTime;
      const dur = 0.045;
      const buffer = audioCtx.createBuffer(1, audioCtx.sampleRate * dur, audioCtx.sampleRate);
      const data = buffer.getChannelData(0);
      for (let i = 0; i < data.length; i++) {
        data[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / data.length, 2.2);
      }
      const src = audioCtx.createBufferSource(); src.buffer = buffer;
      const filter = audioCtx.createBiquadFilter();
      filter.type = "bandpass"; filter.frequency.value = down ? 2600 : 3400; filter.Q.value = 1.1;
      const gain = audioCtx.createGain();
      gain.gain.setValueAtTime(down ? 0.5 : 0.32, t);
      gain.gain.exponentialRampToValueAtTime(0.001, t + dur);
      src.connect(filter); filter.connect(gain); gain.connect(audioCtx.destination);
      src.start(t);
    } catch (e) { /* sound is a bonus; never break the press */ }
  }
  function pressTheCap() {
    if (!ui.view3d) { ui.view3d = true; ui.exploded = false; render(); }
    if (ui.exploded) { ui.exploded = false; render(); }
    const ok = window.Preview3D && Preview3D.pressCap && Preview3D.pressCap();
    clickSound(true);
    setTimeout(() => clickSound(false), 150);
    if (navigator.vibrate) navigator.vibrate(12);
    if (!ok) status("Turn the cap on (Clicker & switch) to press it.");
  }
  $("pressBtn").addEventListener("click", pressTheCap);
  $("preview3d").addEventListener("dblclick", pressTheCap);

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
    catch (e) { status("Download of " + label + " failed: " + (e && e.message ? e.message : e)); }
  }
  $("saveBtn").addEventListener("click", () => {
    download("clicker-project.json",
      new Blob([serializeState(state)], { type: "application/json" }));
    status("Project saved as a file ✓");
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
        status("Project loaded ✓");
      } catch (err) { status("Could not open the file: " + err.message); }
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
        status("Link copied, but without the image itself because it is too large for a link.");
      }
    } catch (e) { status("Could not create the link."); return; }
    const url = location.origin + location.pathname + "#d=" + code;
    try {
      await navigator.clipboard.writeText(url);
      if (!status) return;
      if (!$("status").textContent.includes("without the image")) {
        status("Design link copied ✓ open it on a computer for full editing.");
      }
    } catch (e) {
      location.hash = "d=" + code;
      status("The link is in the address bar; you can copy it.");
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
      ? "The 3MF downloaded, but a geometry issue was found — check it in Bambu Studio."
      : "Color 3MF downloaded ✓ each color is a separate object; the cap sits face up beside the body, so the design prints on top as in the preview. Assign a filament to each object in Bambu Studio.");
  }));
  $("scadBtn").addEventListener("click", () => safeDownload("OpenSCAD", () => {
    const scad = MeshEngine.generateScad(MeshEngine.buildModel(modelOptions("print")));
    download("clicker.scad", new Blob([scad], { type: "text/plain;charset=utf-8" }));
    status("OpenSCAD file downloaded ✓ each color is a separate module for AMS assignment.");
  }));
  $("stlBtn").addEventListener("click", () => safeDownload("STL", () => {
    const objects = MeshEngine.buildModel(modelOptions("print"));
    const tris = objects.flatMap((o) => o.triangles);
    download("clicker.stl", new Blob([trianglesToStl(tris)], { type: "model/stl" }));
    status("STL downloaded ✓ same model, but STL has no colors — download the 3MF for the colorful design.");
  }));
  $("pngBtn").addEventListener("click", () => safeDownload("PNG", () => {
    let url = null;
    if (ui.view3d && window.Preview3D && Preview3D.snapshot) url = Preview3D.snapshot();
    if (!url) {
      const svgEl = $("editorSvg");
      const xml = new XMLSerializer().serializeToString(svgEl);
      url = "data:image/svg+xml;charset=utf-8," + encodeURIComponent(xml);
    }
    const img = new Image();
    img.onload = () => {
      const c = document.createElement("canvas");
      c.width = 1200; c.height = Math.max(600, Math.round(1200 * img.height / Math.max(1, img.width)));
      const x = c.getContext("2d");
      x.fillStyle = "#eef1f5"; x.fillRect(0, 0, c.width, c.height);
      x.drawImage(img, 0, 0, c.width, c.height);
      c.toBlob((blob) => {
        if (blob) { download("clicker.png", blob); status("PNG picture downloaded \u2713"); }
      }, "image/png");
    };
    img.src = url;
  }));
  $("copyBtn").addEventListener("click", async () => {
    try {
      await navigator.clipboard.writeText(paramsText(state, grid));
      status("Settings copied ✓");
    } catch (e) { status(paramsText(state, grid)); }
  });
  $("exportTopBtn").addEventListener("click", () => {
    ui.section = "export";
    applySection();
    $("exportCard").scrollIntoView({ behavior: "smooth", block: "center" });
  });

  window.addEventListener("error", (e) => {
    if (!$("status").textContent) status("Error: " + (e.message || "unknown"));
  });

  // exposed for tests / debugging
  window.ClickerApp = {
    getState: () => state,
    getGrid: () => grid,
    addElement, deleteElement, duplicateElement, resetToDefault,
    render, commit,
  };

  pushHistory();
  render();
}
