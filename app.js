"use strict";
// Clicker Generator v4 — original code.
// Image -> small color palette -> pixel grid -> multicolor OpenSCAD / STL,
// plus a shape+text mode. All geometry in millimeters.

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
function shade(hex, f) {
  const [r, g, b] = hexToRgb(hex);
  return rgbToHex(r * f, g * f, b * f);
}

// ---------- palette quantization (deterministic k-means) ----------
// pixels: array of [r,g,b] or null (transparent / removed background)
function quantize(pixels, colorCount) {
  const solid = pixels.filter(Boolean);
  if (!solid.length) return { palette: [], cells: pixels.map(() => -1) };
  // seed centers from the most common coarse colors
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
  // drop empty centers, remap
  const used = [...new Set(assign.filter((a) => a >= 0))].sort((a, b) => a - b);
  const remap = new Map(used.map((old, i) => [old, i]));
  return {
    palette: used.map((old) => rgbToHex(...centers[old])),
    cells: assign.map((a) => (a < 0 ? -1 : remap.get(a))),
  };
}

// majority filter: a lone pixel surrounded by another color flips to it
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

// merge horizontal runs of the same color: [{color,x,y,len}]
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

// ---------- built-in pixel presets (original patterns) ----------
const PRESETS = {
  heart: { palette: ["#e63946"], rows: [
    ".XX...XX.", "XXXX.XXXX", "XXXXXXXXX", "XXXXXXXXX",
    ".XXXXXXX.", "..XXXXX..", "...XXX...", "....X...."] },
  smiley: { palette: ["#ffd23f", "#222222"], rows: [
    "..XXXXX..", ".XXXXXXX.", "XXoXXXoXX", "XXXXXXXXX",
    "XoXXXXXoX", "XXoooooXX", ".XXXXXXX.", "..XXXXX.."] },
  star: { palette: ["#ffb020"], rows: [
    "....X....", "....X....", "...XXX...", "XXXXXXXXX",
    ".XXXXXXX.", "..XXXXX..", ".XX...XX.", "XX.....XX"] },
  bolt: { palette: ["#ffe600", "#2563eb"], rows: [
    "....XXXX.", "...XXXX..", "..XXXX...", ".XXXXXX..",
    "....XXX..", "...XXX...", "..XX.....", ".XX......"] },
  crown: { palette: ["#ffb020", "#e63946"], rows: [
    "X...X...X", "XX..X..XX", "XXX.X.XXX", "XXXXXXXXX",
    "XoXXoXXoX", "XXXXXXXXX", ".XXXXXXX.", "........."] },
  mushroom: { palette: ["#e63946", "#ffffff", "#f2d5a0"], rows: [
    "..XXXXX..", ".XoXXXoX.", "XXoXXXoXX", "XXXXXXXXX",
    "...bbb...", "...bbb...", "..bbbbb..", "........."] },
  rocket: { palette: ["#e5e7eb", "#e63946", "#2563eb"], rows: [
    "....X....", "...XXX...", "...XoX...", "...XXX...",
    "..XXXXX..", ".ooXXXoo.", "oo.XXX.oo", "....b...."] },
  cat: { palette: ["#f59e0b", "#222222"], rows: [
    "XX.....XX", "XXX...XXX", "XXXXXXXXX", "XoXXXXXoX",
    "XXXXXXXXX", "XXXoooXXX", ".XXXXXXX.", "..X...X.."] },
  flower: { palette: ["#ec4899", "#ffd23f", "#22c55e"], rows: [
    "..XX.XX..", ".XXXXXXX.", "XX.ooo.XX", "XX.ooo.XX",
    ".XXXXXXX.", "..XX.XX..", "....b....", "...bbb..."] },
  ghost: { palette: ["#f8fafc", "#222222"], rows: [
    "..XXXXX..", ".XXXXXXX.", "XXoXXXoXX", "XXXXXXXXX",
    "XXXXXXXXX", "XXXXXXXXX", "XXXXXXXXX", "X.XX.XX.X"] },
  dice: { palette: ["#f8fafc", "#e63946"], rows: [
    "XXXXXXXXX", "XoXXXXXoX", "XXXXXXXXX", "XXXXoXXXX",
    "XXXXXXXXX", "XoXXXXXoX", "XXXXXXXXX", "........."] },
  note: { palette: ["#8b5cf6"], rows: [
    ".....XXXX", ".....X..X", ".....X...", ".....X...",
    ".....X...", "..XXXX...", ".XXXXXX..", "..XXXX..."] },
};
// preset rows use X=palette[0], o=palette[1], b=palette[2]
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

// ---------- shape mode (from v1) ----------
const SHAPES = ["circle", "square", "hexagon", "heart", "star", "diamond", "oval", "triangle", "cloud"];
const FONTS = {
  bold: { css: "bold Arial, sans-serif", scad: "Liberation Sans:style=Bold" },
  rounded: { css: "bold 'Arial Rounded MT Bold', Arial, sans-serif", scad: "Liberation Sans:style=Bold" },
  serif: { css: "bold Georgia, serif", scad: "Liberation Serif:style=Bold" },
  mono: { css: "bold 'Courier New', monospace", scad: "Liberation Mono:style=Bold" },
  hand: { css: "'Comic Sans MS', cursive", scad: "Liberation Sans:style=Italic" },
};
function shapePoints(shape, size) {
  const r = size / 2;
  if (shape === "circle") {
    const pts = [];
    for (let i = 0; i < 56; i++) { const a = i / 56 * Math.PI * 2; pts.push([r * Math.cos(a), r * Math.sin(a)]); }
    return pts;
  }
  if (shape === "oval") {
    const pts = [];
    for (let i = 0; i < 56; i++) { const a = i / 56 * Math.PI * 2; pts.push([r * Math.cos(a), r * 0.72 * Math.sin(a)]); }
    return pts;
  }
  if (shape === "diamond") return [[0, r], [r * 0.72, 0], [0, -r], [-r * 0.72, 0]];
  if (shape === "triangle") return [[0, r], [r * 0.9, -r * 0.75], [-r * 0.9, -r * 0.75]];
  if (shape === "cloud") {
    const pts = [];
    const bumps = [[-0.55, -0.1, 0.34], [-0.2, 0.18, 0.42], [0.25, 0.22, 0.46], [0.58, -0.08, 0.32]];
    for (let i = 0; i <= 72; i++) {
      const a = i / 72 * Math.PI * 2;
      let rr = 0.3;
      for (const [bx, by, br] of bumps) {
        const d = Math.hypot(Math.cos(a) - bx, Math.sin(a) - by);
        rr = Math.max(rr, br + 0.55 - d * 0.55);
      }
      pts.push([Math.cos(a) * rr * size * 0.62, Math.sin(a) * rr * size * 0.55]);
    }
    return pts;
  }
  if (shape === "square") {
    const c = size * 0.18, pts = [];
    for (const [cx, cy, start] of [[r - c, r - c, 0], [-r + c, r - c, 90], [-r + c, -r + c, 180], [r - c, -r + c, 270]]) {
      for (let i = 0; i <= 5; i++) {
        const a = (start + i / 5 * 90) * Math.PI / 180;
        pts.push([cx + c * Math.cos(a), cy + c * Math.sin(a)]);
      }
    }
    return pts;
  }
  if (shape === "hexagon") return hexPoints(r);
  if (shape === "star") return starPoints(r, r * 0.48);
  return heartPoints(size);
}
function starPoints(outer, inner, n = 5) {
  const pts = [];
  for (let i = 0; i < n * 2; i++) {
    const r = i % 2 === 0 ? outer : inner;
    const a = (Math.PI / n) * i - Math.PI / 2;
    pts.push([r * Math.cos(a), r * Math.sin(a)]);
  }
  return pts;
}
function heartPoints(size, steps = 48) {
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
function shapePath(shape, size) {
  const r = size / 2;
  if (shape === "circle") return `M ${-r} 0 A ${r} ${r} 0 1 0 ${r} 0 A ${r} ${r} 0 1 0 ${-r} 0 Z`;
  if (shape === "square") {
    const c = size * 0.18;
    return [`M ${-r + c} ${-r}`, `H ${r - c}`, `Q ${r} ${-r} ${r} ${-r + c}`,
      `V ${r - c}`, `Q ${r} ${r} ${r - c} ${r}`, `H ${-r + c}`,
      `Q ${-r} ${r} ${-r} ${r - c}`, `V ${-r + c}`, `Q ${-r} ${-r} ${-r + c} ${-r}`, "Z"].join(" ");
  }
  let pts = shapePoints(shape, size).map(([x, y]) => [x, -y]);
  return pts.map(([x, y], i) => `${i === 0 ? "M" : "L"} ${x.toFixed(2)} ${y.toFixed(2)}`).join(" ") + " Z";
}
function scadPoints(pts) {
  return "[" + pts.map(([x, y]) => `[${x.toFixed(2)}, ${y.toFixed(2)}]`).join(", ") + "]";
}
function escapeScadText(s) { return String(s).replace(/\\/g, "\\\\").replace(/"/g, '\\"'); }

// ---------- OpenSCAD export: image mode ----------
function generateImageScad(o) {
  // o: {grid:{w,h,cells,palette}, widthMm, thickness, pixelHeight, mxSocket, keychain, bodyColor}
  const { w, h, cells, palette } = o.grid;
  const width = clamp(o.widthMm || 48, 28, 90);
  const cell = width / w;
  const depth = cell * h;
  const thick = clamp(o.thickness || 5, 3, 9);
  const ph = clamp(o.pixelHeight || 2, 0.8, 4);
  const runs = runsOf(cells, w, h);
  const byColor = palette.map((_, ci) => runs.filter((r) => r.color === ci));
  const f = (v) => Number(v.toFixed(3));
  let s = `// Clicker generated by Clicker-Generator (image mode)
// ${w}x${h} pixels, ${palette.length} colors, ${width} mm wide.
// Each color is its own module: assign one AMS filament per module in
// Bambu Studio by splitting the exported STL/3MF into objects, or render
// one module at a time. PLA, 0.2 mm layers, no supports.

$fn = 64;
width = ${f(width)}; depth = ${f(depth)}; cell = ${f(cell)};
body_thickness = ${f(thick)}; pixel_height = ${f(ph)};

module body() {
  difference() {
    linear_extrude(height = body_thickness)
      offset(r = 3) square([width - 6, depth - 6], center = true);
`;
  if (o.mxSocket) s += `    // Cherry MX plate-mount socket, 14 x 14 mm
    translate([0, 0, -1]) cube([14, 14, body_thickness + 2], center = true);
`;
  if (o.keychain) s += `    // keychain hole
    translate([0, depth / 2 - 4, -1]) cylinder(h = body_thickness + 2, r = 2.2);
`;
  s += `  }
}
`;
  byColor.forEach((list, ci) => {
    s += `\nmodule color_${ci + 1}() { // ${palette[ci]}\n`;
    for (const r of list) {
      const x = -width / 2 + r.x * cell;
      const y = depth / 2 - (r.y + 1) * cell;
      s += `  translate([${f(x)}, ${f(y)}, body_thickness]) cube([${f(r.len * cell)}, ${f(cell)}, pixel_height]);\n`;
    }
    s += `}\n`;
  });
  s += `\ncolor("${o.bodyColor || "#1f2937"}") body();\n`;
  palette.forEach((hex, ci) => { s += `color("${hex}") color_${ci + 1}();\n`; });
  return s;
}

// ---------- OpenSCAD export: shape+text mode ----------
function generateShapeScad(o) {
  const shape = SHAPES.includes(o.shape) ? o.shape : "circle";
  const size = clamp(o.widthMm || 48, 28, 90);
  const text = escapeScadText((o.text || "").slice(0, 20));
  const thick = clamp(o.thickness || 5, 3, 9);
  const r = size / 2;
  let base2d;
  if (shape === "circle") base2d = `circle(r = ${r});`;
  else if (shape === "square") base2d = `offset(r = ${(size * 0.18).toFixed(2)}) square(${size} - 2 * ${(size * 0.18).toFixed(2)}, center = true);`;
  else base2d = `polygon(points = ${scadPoints(shapePoints(shape, size))});`;
  const fontSize = Math.max(4, Math.min(size * 0.28, (size * 1.1) / Math.max(1, text.length)));
  return `// Clicker generated by Clicker-Generator (shape mode)
// Shape: ${shape}, size: ${size} mm, text: "${text}"
$fn = 96;
thickness = ${thick};
text_height = 1.2;
module base_2d() { ${base2d} }
module clicker_text() {
  linear_extrude(height = text_height)
    text("${text}", size = ${fontSize.toFixed(2)}, halign = "center", valign = "center",
         font = "${(FONTS[o.font] || FONTS.bold).scad}");
}
difference() {
  union() {
    color("${o.baseColor || "#2563eb"}") linear_extrude(height = thickness) base_2d();
${o.raised && text ? `    color("${o.textColor || "#ffffff"}") translate([0, 0, thickness]) clicker_text();` : ""}
  }
${!o.raised && text ? `  translate([0, 0, thickness - text_height + 0.01]) clicker_text();` : ""}
${o.mxSocket ? `  translate([0, 0, -1]) cube([14, 14, thickness + 2], center = true); // MX socket` : ""}
${o.keychain ? `  translate([0, ${(r * 0.78).toFixed(2)}, -1]) cylinder(h = thickness + 2, r = 2.2);` : ""}
}
`;
}

// ---------- binary STL export (single color geometry) ----------
function boxTriangles(x, y, z, dx, dy, dz, out) {
  const v = [
    [x, y, z], [x + dx, y, z], [x + dx, y + dy, z], [x, y + dy, z],
    [x, y, z + dz], [x + dx, y, z + dz], [x + dx, y + dy, z + dz], [x, y + dy, z + dz],
  ];
  const faces = [
    [0, 2, 1], [0, 3, 2], [4, 5, 6], [4, 6, 7],
    [0, 1, 5], [0, 5, 4], [1, 2, 6], [1, 6, 5],
    [2, 3, 7], [2, 7, 6], [3, 0, 4], [3, 4, 7],
  ];
  for (const f of faces) out.push([v[f[0]], v[f[1]], v[f[2]]]);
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
function generateImageStl(o) {
  const { w, h, cells } = o.grid;
  const width = clamp(o.widthMm || 48, 28, 90);
  const cell = width / w, depth = cell * h;
  const thick = clamp(o.thickness || 5, 3, 9);
  const ph = clamp(o.pixelHeight || 2, 0.8, 4);
  const tris = [];
  if (o.mxSocket) {
    // body as 4 boxes around the 14x14 socket hole
    const hx = 7, hy = 7, W = width / 2, D = depth / 2;
    boxTriangles(-W, hy, 0, width, D - hy, thick, tris);
    boxTriangles(-W, -D, 0, width, D - hy, thick, tris);
    boxTriangles(-W, -hy, 0, W - hx, 2 * hy, thick, tris);
    boxTriangles(hx, -hy, 0, W - hx, 2 * hy, thick, tris);
  } else {
    boxTriangles(-width / 2, -depth / 2, 0, width, depth, thick, tris);
  }
  for (const r of runsOf(cells, w, h)) {
    boxTriangles(-width / 2 + r.x * cell, depth / 2 - (r.y + 1) * cell, thick, r.len * cell, cell, ph, tris);
  }
  return trianglesToStl(tris);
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

function paramsText(o) {
  const lines = [
    `מצב: ${o.mode === "image" ? "תמונה" : "צורה וטקסט"}`,
    `רוחב: ${o.widthMm} מ"מ`,
    `עובי גוף: ${o.thickness} מ"מ`,
    `חור למתג MX: ${o.mxSocket ? "כן" : "לא"}`,
    `חור למחזיק מפתחות: ${o.keychain ? "כן" : "לא"}`,
  ];
  if (o.mode === "image") {
    lines.push(`פיקסלים: ${o.grid.w}×${o.grid.h}`);
    lines.push(`צבעים: ${o.grid.palette.join(", ")}`);
  } else {
    lines.push(`צורה: ${o.shape}`, `טקסט: ${o.text || "(בלי)"}`);
  }
  return lines.join("\n");
}

if (typeof module !== "undefined" && module.exports) {
  module.exports = {
    quantize, smoothCells, runsOf, presetGrid, shapePath, shapePoints,
    snapToFilaments, adjustPixel, PRESETS, SHAPES, FONTS,
    generateImageScad, generateShapeScad, generateImageStl, paramsText,
  };
}

// ---------- browser UI ----------
if (typeof document !== "undefined") {
  const $ = (id) => document.getElementById(id);
  const state = {
    mode: "image",
    grid: presetGrid("heart", 24),
    sourceImage: null, gridW: 24, colorCount: 4,
    removeBg: true, smooth: false,
    shape: "circle", text: "ינאי", baseColor: "#2563eb", textColor: "#ffffff", raised: true,
    widthMm: 48, thickness: 5, pixelHeight: 2,
    mxSocket: true, keychain: false, bodyColor: "#1f2937", rotate: 0,
    view3d: true, cap: true, capColor: "#ffb020",
    brightness: 0, contrast: 0, lockPalette: false, font: "bold",
    currentPreset: "heart",
  };

  function rebuildFromImage() {
    const img = state.sourceImage;
    if (!img) return;
    const w = state.gridW;
    const h = clamp(Math.round(w * img.naturalHeight / img.naturalWidth), 4, 60);
    const cv = document.createElement("canvas");
    cv.width = w; cv.height = h;
    const ctx = cv.getContext("2d", { willReadFrequently: true });
    ctx.drawImage(img, 0, 0, w, h);
    const data = ctx.getImageData(0, 0, w, h).data;
    const pixels = [];
    for (let i = 0; i < w * h; i++) {
      const r = data[i * 4], g = data[i * 4 + 1], b = data[i * 4 + 2], a = data[i * 4 + 3];
      const lightBg = state.removeBg && r > 235 && g > 235 && b > 235;
      pixels.push(a < 128 || lightBg ? null
        : adjustPixel(r, g, b, state.brightness, state.contrast));
    }
    const q = quantize(pixels, state.colorCount);
    state.grid = { w, h,
      palette: state.lockPalette ? snapToFilaments(q.palette) : q.palette,
      cells: state.smooth ? smoothCells(q.cells, w, h) : q.cells };
  }

  function applyAdjustToPreset() {
    const base = (PRESETS[state.currentPreset] || PRESETS.heart).palette;
    state.grid.palette = base.map((hex) => {
      const [r, g, b] = hexToRgb(hex);
      return rgbToHex(...adjustPixel(r, g, b, state.brightness, state.contrast));
    });
    if (state.lockPalette) state.grid.palette = snapToFilaments(state.grid.palette);
  }

  function renderPalette() {
    const box = $("palette");
    box.innerHTML = "";
    state.grid.palette.forEach((hex, i) => {
      const wrap = document.createElement("label");
      wrap.className = "swatch";
      const input = document.createElement("input");
      input.type = "color"; input.value = hex;
      input.addEventListener("input", () => { state.grid.palette[i] = input.value; drawPreview(); });
      const cap = document.createElement("div");
      cap.textContent = "צבע " + (i + 1);
      wrap.append(input, cap);
      box.append(wrap);
    });
  }

  function drawPreview() {
    const cv = $("previewCanvas");
    const ctx = cv.getContext("2d");
    ctx.clearRect(0, 0, cv.width, cv.height);
    const { w, h, cells, palette } = state.grid;
    const cellPx = Math.min(560 / w, 400 / h);
    const bw = w * cellPx, bh = h * cellPx;
    const ox = (cv.width - bw) / 2, oy = 30;
    const lift = 26 + state.pixelHeight * 8;
    const skew = Math.tan(state.rotate * Math.PI / 180) * 0.35;
    // body
    ctx.fillStyle = shade(state.bodyColor, 0.7);
    ctx.beginPath();
    ctx.moveTo(ox + skew * lift, oy + bh);
    ctx.lineTo(ox + bw + skew * lift, oy + bh);
    ctx.lineTo(ox + bw, oy + bh + lift);
    ctx.lineTo(ox, oy + bh + lift);
    ctx.closePath(); ctx.fill();
    ctx.fillStyle = state.bodyColor;
    ctx.fillRect(ox, oy + bh - 6, bw, 8);
    // pixels, bottom rows first so upper rows overlap correctly
    for (let y = h - 1; y >= 0; y--) for (let x = 0; x < w; x++) {
      const c = cells[y * w + x];
      if (c < 0) continue;
      const px = ox + x * cellPx + skew * (bh - y * cellPx) * 0.15;
      const py = oy + y * cellPx;
      ctx.fillStyle = shade(palette[c], 0.65);
      ctx.fillRect(px, py + cellPx - 4, cellPx, 6);
      ctx.fillStyle = palette[c];
      ctx.fillRect(px, py, cellPx - 0.5, cellPx - 0.5);
    }
    if (state.mxSocket) {
      ctx.strokeStyle = "rgba(255,255,255,.55)";
      ctx.setLineDash([5, 4]);
      const s = bw * 14 / state.widthMm;
      ctx.strokeRect(cv.width / 2 - s / 2, oy + bh / 2 - s / 2, s, s);
      ctx.setLineDash([]);
    }
    $("sizeLabel").textContent =
      state.widthMm + ' מ"מ × ' + Math.round(state.widthMm * h / w) + ' מ"מ · ' +
      palette.length + " צבעים";
  }

  function drawShape() {
    const px = 200;
    $("shapePath").setAttribute("d", shapePath(state.shape, px));
    $("shapePath").setAttribute("fill", state.baseColor);
    const t = $("previewText");
    t.textContent = state.text;
    t.setAttribute("fill", state.textColor);
    t.style.font = (FONTS[state.font] || FONTS.bold).css;
    t.setAttribute("font-size", Math.max(16, Math.min(px * 0.28, (px * 1.1) / Math.max(1, state.text.length))));
    t.style.opacity = state.raised ? "1" : "0.55";
    const grp = $("shapeGroup");
    if (grp) grp.setAttribute("transform", "rotate(" + state.rotate + ")");
    t.setAttribute("direction", "rtl");
    $("holeCircle").style.display = state.keychain ? "" : "none";
    $("holeCircle").setAttribute("cy", -px * 0.39);
    $("sizeLabel").textContent = state.widthMm + ' מ"מ';
    document.querySelectorAll("[data-shape]").forEach((b) =>
      b.classList.toggle("active", b.dataset.shape === state.shape));
    document.querySelectorAll("[data-raised]").forEach((b) =>
      b.classList.toggle("active", (b.dataset.raised === "1") === state.raised));
  }

  function modelOptions(layout) {
    return Object.assign({}, state, {
      capLayout: layout,
      shapePoints: shapePoints(state.shape, state.widthMm),
    });
  }
  function draw3d() {
    const canvas = $("preview3d");
    let ok = false;
    try { ok = !!(window.Preview3D && window.MeshEngine && Preview3D.init(canvas)); }
    catch (e) { ok = false; }
    if (!ok) {
      state.view3d = false;
      canvas.hidden = true;
      $("previewCanvas").hidden = state.mode !== "image";
      $("shapeSvg").hidden = state.mode === "image";
      $("view3dBtn").classList.remove("active");
      $("view2dBtn").classList.add("active");
      return false;
    }
    canvas.hidden = false;
    $("previewCanvas").hidden = true;
    $("shapeSvg").hidden = true;
    try {
      Preview3D.setModel(MeshEngine.buildModel(modelOptions("preview")), state.widthMm);
    } catch (e) {
      state.view3d = false;
      canvas.hidden = true;
      $("previewCanvas").hidden = state.mode !== "image";
      $("shapeSvg").hidden = state.mode === "image";
      $("view3dBtn").classList.remove("active");
      $("view2dBtn").classList.add("active");
      $("status").textContent = "התצוגה התלת־ממדית נכשלה, מוצגת דו־ממד.";
      return false;
    }
    return true;
  }

  function render() {
    const image = state.mode === "image";
    $("tabImage").classList.toggle("active", image);
    $("tabShape").classList.toggle("active", !image);
    $("imageControls").hidden = !image;
    $("shapeControls").hidden = image;
    $("view3dBtn").classList.toggle("active", state.view3d);
    $("view2dBtn").classList.toggle("active", !state.view3d);
    $("previewCanvas").hidden = !image || state.view3d;
    $("shapeSvg").hidden = image || state.view3d;
    $("preview3d").hidden = !state.view3d;
    $("capToggle").classList.toggle("active", state.cap);
    $("capToggle").textContent = state.cap ? "מכסה + גזע Cherry MX ✓" : "מכסה + גזע Cherry MX";
    $("lockToggle").classList.toggle("active", state.lockPalette);
    $("lockToggle").textContent = state.lockPalette ? "נעול לצבעי פילמנט ✓" : "נעל לצבעי פילמנט";
    $("brightLabel").textContent = state.brightness;
    $("contrastLabel").textContent = state.contrast;
    $("mxToggle").classList.toggle("active", state.mxSocket);
    $("mxToggle").textContent = state.mxSocket ? "חור למתג Cherry MX ✓" : "חור למתג Cherry MX";
    $("holeToggle").classList.toggle("active", state.keychain);
    $("holeToggle").textContent = state.keychain ? "חור למחזיק מפתחות ✓" : "חור למחזיק מפתחות";
    $("bgToggle").classList.toggle("active", state.removeBg);
    $("bgToggle").textContent = state.removeBg ? "הסר רקע בהיר ✓" : "הסר רקע בהיר";
    $("smoothToggle").classList.toggle("active", state.smooth);
    $("gridLabel").textContent = state.gridW;
    $("colorCountLabel").textContent = state.colorCount;
    $("widthLabel").textContent = state.widthMm;
    $("thickLabel").textContent = state.thickness;
    $("pixelHeightLabel").textContent = state.pixelHeight;
    if (image) renderPalette();
    if (state.view3d) {
      if (image) drawPreview(); else drawShape();
      draw3d();
    } else if (image) drawPreview(); else drawShape();
  }

  function download(name, blob) {
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = name;
    a.style.display = "none";
    document.body.appendChild(a);
    a.click();
    setTimeout(() => { a.remove(); URL.revokeObjectURL(url); }, 4000);
  }
  function safeDownload(label, fn) {
    try { fn(); }
    catch (e) {
      $("status").textContent = "ההורדה של " + label + " נכשלה: " + (e && e.message ? e.message : e);
    }
  }

  $("tabImage").addEventListener("click", () => { state.mode = "image"; render(); });
  $("tabShape").addEventListener("click", () => { state.mode = "shape"; render(); });
  $("imageInput").addEventListener("change", (e) => {
    const file = e.target.files[0];
    if (!file) return;
    const img = new Image();
    img.onload = () => {
      state.sourceImage = img;
      rebuildFromImage(); render();
      $("status").textContent = "התמונה נטענה ✓ אפשר לשחק עם הרזולוציה והצבעים.";
    };
    img.src = URL.createObjectURL(file);
  });
  document.querySelectorAll("[data-preset]").forEach((b) =>
    b.addEventListener("click", () => {
      state.sourceImage = null;
      state.currentPreset = b.dataset.preset;
      state.grid = presetGrid(b.dataset.preset, state.gridW);
      applyAdjustToPreset();
      render();
    }));
  $("gridRange").addEventListener("input", (e) => {
    state.gridW = Number(e.target.value);
    if (state.sourceImage) rebuildFromImage();
    else { state.grid = presetGrid(state.currentPreset, state.gridW); applyAdjustToPreset(); }
    render();
  });
  $("colorCountRange").addEventListener("input", (e) => {
    state.colorCount = Number(e.target.value);
    if (state.sourceImage) rebuildFromImage();
    render();
  });
  $("bgToggle").addEventListener("click", () => {
    state.removeBg = !state.removeBg;
    if (state.sourceImage) rebuildFromImage();
    render();
  });
  $("smoothToggle").addEventListener("click", () => {
    state.smooth = !state.smooth;
    if (state.sourceImage) rebuildFromImage();
    else if (state.smooth) state.grid.cells = smoothCells(state.grid.cells, state.grid.w, state.grid.h);
    render();
  });
  document.querySelectorAll("[data-shape]").forEach((b) =>
    b.addEventListener("click", () => { state.shape = b.dataset.shape; render(); }));
  document.querySelectorAll("[data-raised]").forEach((b) =>
    b.addEventListener("click", () => { state.raised = b.dataset.raised === "1"; render(); }));
  $("textInput").addEventListener("input", (e) => { state.text = e.target.value; render(); });
  $("baseColor").addEventListener("input", (e) => { state.baseColor = e.target.value; render(); });
  $("textColor").addEventListener("input", (e) => { state.textColor = e.target.value; render(); });
  $("sizeRange").addEventListener("input", (e) => { state.widthMm = Number(e.target.value); render(); });
  $("thickRange").addEventListener("input", (e) => { state.thickness = Number(e.target.value); render(); });
  $("pixelHeightRange").addEventListener("input", (e) => { state.pixelHeight = Number(e.target.value); render(); });
  $("bodyColor").addEventListener("input", (e) => { state.bodyColor = e.target.value; render(); });
  $("mxToggle").addEventListener("click", () => { state.mxSocket = !state.mxSocket; render(); });
  $("holeToggle").addEventListener("click", () => { state.keychain = !state.keychain; render(); });

  $("view3dBtn").addEventListener("click", () => { state.view3d = true; render(); });
  $("view2dBtn").addEventListener("click", () => { state.view3d = false; render(); });
  $("resetViewBtn").addEventListener("click", () => {
    state.rotate = 0;
    state.view3d = true;
    render();
    if (window.Preview3D && state.view3d) Preview3D.resetView();
  });
  $("capToggle").addEventListener("click", () => { state.cap = !state.cap; render(); });
  $("capColor").addEventListener("input", (e) => { state.capColor = e.target.value; render(); });
  $("brightRange").addEventListener("input", (e) => {
    state.brightness = Number(e.target.value);
    if (state.sourceImage) rebuildFromImage(); else applyAdjustToPreset();
    render();
  });
  $("contrastRange").addEventListener("input", (e) => {
    state.contrast = Number(e.target.value);
    if (state.sourceImage) rebuildFromImage(); else applyAdjustToPreset();
    render();
  });
  $("lockToggle").addEventListener("click", () => {
    state.lockPalette = !state.lockPalette;
    if (state.sourceImage) rebuildFromImage();
    else if (state.lockPalette) state.grid.palette = snapToFilaments(state.grid.palette);
    render();
  });
  $("fontSelect").addEventListener("change", (e) => { state.font = e.target.value; render(); });
  $("mfBtn").addEventListener("click", () => safeDownload("3MF", () => {
    const objects = MeshEngine.buildModel(modelOptions("print"));
    const check = MeshEngine.validateMesh(objects);
    const bad = check.filter((r) => r.nan || r.degenerate);
    download("clicker.3mf", new Blob([MeshEngine.generate3mf(objects, "Clicker")],
      { type: "model/3mf" }));
    $("status").textContent = bad.length
      ? "קובץ ה־3MF ירד, אבל נמצאה בעיית גאומטריה — בדוק ב־Bambu Studio."
      : "קובץ ה־3MF הצבעוני ירד ✓ פתח ב־Bambu Studio ושייך פילמנט לכל אובייקט.";
  }));

  $("scadBtn").addEventListener("click", () => safeDownload("OpenSCAD", () => {
    let scad = state.mode === "image" ? generateImageScad(state) : generateShapeScad(state);
    if (state.cap) scad += MeshEngine.capScad(state);
    download("clicker.scad", new Blob([scad], { type: "text/plain;charset=utf-8" }));
    $("status").textContent = "קובץ ה־OpenSCAD ירד ✓ כל צבע הוא מודול נפרד לשיוך ב־AMS.";
  }));
  $("stlBtn").addEventListener("click", () => safeDownload("STL", () => {
    const objects = MeshEngine.buildModel(modelOptions("print"));
    const tris = objects.flatMap((o) => o.triangles);
    download("clicker.stl", new Blob([trianglesToStl(tris)], { type: "model/stl" }));
    $("status").textContent = state.mode === "image"
      ? "קובץ ה־STL ירד ✓ אותו מודל בצבע אחד, כולל מכסה."
      : "קובץ ה־STL ירד ✓ צורה ומכסה בצבע אחד, בלי הטקסט (הטקסט ב־OpenSCAD).";
  }));
  $("copyBtn").addEventListener("click", async () => {
    try {
      await navigator.clipboard.writeText(paramsText(state));
      $("status").textContent = "ההגדרות הועתקו ✓";
    } catch { $("status").textContent = paramsText(state); }
  });

  for (const id of ["previewCanvas", "shapeSvg"]) {
    const el = $(id);
    let dragging = null;
    el.style.touchAction = "none";
    el.addEventListener("pointerdown", (e) => {
      e.preventDefault();
      dragging = e.clientX;
      try { el.setPointerCapture(e.pointerId); } catch (_) {}
    });
    el.addEventListener("pointermove", (e) => {
      if (dragging === null) return;
      e.preventDefault();
      state.rotate = clamp(state.rotate + (e.clientX - dragging) * 0.4, -45, 45);
      dragging = e.clientX;
      if (state.mode === "image") drawPreview(); else drawShape();
    });
    const endDrag = () => { dragging = null; };
    el.addEventListener("pointerup", endDrag);
    el.addEventListener("pointercancel", endDrag);
  }

  window.addEventListener("error", (e) => {
    const st = $("status");
    if (st && !st.textContent) st.textContent = "שגיאה: " + (e.message || "לא ידועה");
  });

  render();
}
