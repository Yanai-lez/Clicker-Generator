"use strict";
// Clicker Generator v2 — original code.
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
};
function presetGrid(name, targetW) {
  const p = PRESETS[name] || PRESETS.heart;
  const sw = p.rows[0].length, sh = p.rows.length;
  const w = targetW, h = Math.max(4, Math.round(targetW * sh / sw));
  const cells = [];
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const ch = p.rows[Math.floor(y * sh / h)][Math.floor(x * sw / w)];
    cells.push(ch === "." ? -1 : ch === "o" ? 1 : 0);
  }
  return { w, h, cells, palette: p.palette.slice() };
}

// ---------- shape mode (from v1) ----------
const SHAPES = ["circle", "square", "hexagon", "heart", "star"];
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
  let pts;
  if (shape === "hexagon") pts = hexPoints(r);
  else if (shape === "star") pts = starPoints(r, r * 0.48);
  else if (shape === "heart") pts = heartPoints(size).map(([x, y]) => [x, -y]);
  else pts = hexPoints(r);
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
  else if (shape === "hexagon") base2d = `polygon(points = ${scadPoints(hexPoints(r))});`;
  else if (shape === "star") base2d = `polygon(points = ${scadPoints(starPoints(r, r * 0.48))});`;
  else base2d = `polygon(points = ${scadPoints(heartPoints(size))});`;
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
         font = "Liberation Sans:style=Bold");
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
    quantize, smoothCells, runsOf, presetGrid, shapePath,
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
      pixels.push(a < 128 || lightBg ? null : [r, g, b]);
    }
    const q = quantize(pixels, state.colorCount);
    state.grid = { w, h, palette: q.palette, cells: state.smooth ? smoothCells(q.cells, w, h) : q.cells };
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
    t.setAttribute("font-size", Math.max(16, Math.min(px * 0.28, (px * 1.1) / Math.max(1, state.text.length))));
    t.style.opacity = state.raised ? "1" : "0.55";
    $("holeCircle").style.display = state.keychain ? "" : "none";
    $("holeCircle").setAttribute("cy", -px * 0.39);
    $("sizeLabel").textContent = state.widthMm + ' מ"מ';
    document.querySelectorAll("[data-shape]").forEach((b) =>
      b.classList.toggle("active", b.dataset.shape === state.shape));
    document.querySelectorAll("[data-raised]").forEach((b) =>
      b.classList.toggle("active", (b.dataset.raised === "1") === state.raised));
  }

  function render() {
    const image = state.mode === "image";
    $("tabImage").classList.toggle("active", image);
    $("tabShape").classList.toggle("active", !image);
    $("imageControls").hidden = !image;
    $("shapeControls").hidden = image;
    $("previewCanvas").hidden = !image;
    $("shapeSvg").hidden = image;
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
    if (image) { renderPalette(); drawPreview(); } else drawShape();
  }

  function download(name, blob) {
    const a = document.createElement("a");
    a.href = URL.createObjectURL(blob);
    a.download = name;
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 2000);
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
      state.grid = presetGrid(b.dataset.preset, state.gridW);
      render();
    }));
  $("gridRange").addEventListener("input", (e) => {
    state.gridW = Number(e.target.value);
    if (state.sourceImage) rebuildFromImage();
    else state.grid = presetGrid("heart", state.gridW);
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
  $("rotateRange").addEventListener("input", (e) => { state.rotate = Number(e.target.value); drawPreview(); });
  $("bodyColor").addEventListener("input", (e) => { state.bodyColor = e.target.value; render(); });
  $("mxToggle").addEventListener("click", () => { state.mxSocket = !state.mxSocket; render(); });
  $("holeToggle").addEventListener("click", () => { state.keychain = !state.keychain; render(); });

  $("scadBtn").addEventListener("click", () => {
    const scad = state.mode === "image" ? generateImageScad(state) : generateShapeScad(state);
    download("clicker.scad", new Blob([scad], { type: "text/plain;charset=utf-8" }));
    $("status").textContent = "קובץ ה־OpenSCAD ירד ✓ כל צבע הוא מודול נפרד לשיוך ב־AMS.";
  });
  $("stlBtn").addEventListener("click", () => {
    if (state.mode !== "image") {
      $("status").textContent = "במצב צורה וטקסט מורידים OpenSCAD ומייצאים STL ממנו.";
      return;
    }
    download("clicker.stl", new Blob([generateImageStl(state)], { type: "model/stl" }));
    $("status").textContent = "קובץ ה־STL ירד ✓ זה אותו מודל בצבע אחד.";
  });
  $("copyBtn").addEventListener("click", async () => {
    try {
      await navigator.clipboard.writeText(paramsText(state));
      $("status").textContent = "ההגדרות הועתקו ✓";
    } catch { $("status").textContent = paramsText(state); }
  });

  render();
}
