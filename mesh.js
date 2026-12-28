"use strict";
// Clicker Generator v9 — original geometry engine.
// Builds closed triangle meshes in millimeters: body frame with a real
// 14x14 Cherry MX socket hole, merged color-region prisms, and a cap
// with an MX stem cross. Exports multicolor 3MF (stored-zip + XML)
// ready for Bambu Studio / AMS, plus per-object STL data.

function mClamp(v, lo, hi) { return Math.min(hi, Math.max(lo, v)); }

// ---------- triangle helpers ----------
function tri(out, a, b, c) { out.push([a, b, c]); }
function quad(out, a, b, c, d) { tri(out, a, b, c); tri(out, a, c, d); }

// axis-aligned closed box
function addBox(out, x, y, z, dx, dy, dz) {
  const v = [
    [x, y, z], [x + dx, y, z], [x + dx, y + dy, z], [x, y + dy, z],
    [x, y, z + dz], [x + dx, y, z + dz], [x + dx, y + dy, z + dz], [x, y + dy, z + dz],
  ];
  const f = [
    [0, 2, 1], [0, 3, 2], [4, 5, 6], [4, 6, 7],
    [0, 1, 5], [0, 5, 4], [1, 2, 6], [1, 6, 5],
    [2, 3, 7], [2, 7, 6], [3, 0, 4], [3, 4, 7],
  ];
  for (const [a, b, c] of f) tri(out, v[a], v[b], v[c]);
}

// extrude a 2D polygon (CCW or CW, simple) between z0 and z1, closed.
// Top/bottom are triangulated with ear clipping.
function signedArea(pts) {
  let a = 0;
  for (let i = 0; i < pts.length; i++) {
    const [x1, y1] = pts[i], [x2, y2] = pts[(i + 1) % pts.length];
    a += x1 * y2 - x2 * y1;
  }
  return a / 2;
}
function earClip(ptsIn) {
  let pts = ptsIn.map((p, i) => ({ p, i }));
  if (signedArea(ptsIn) < 0) pts = pts.slice().reverse();
  const tris = [];
  const cross = (a, b, c) =>
    (b.p[0] - a.p[0]) * (c.p[1] - a.p[1]) - (b.p[1] - a.p[1]) * (c.p[0] - a.p[0]);
  const inTri = (p, a, b, c) => {
    const d1 = (p[0] - b.p[0]) * (a.p[1] - b.p[1]) - (a.p[0] - b.p[0]) * (p[1] - b.p[1]);
    const d2 = (p[0] - c.p[0]) * (b.p[1] - c.p[1]) - (b.p[0] - c.p[0]) * (p[1] - c.p[1]);
    const d3 = (p[0] - a.p[0]) * (c.p[1] - a.p[1]) - (c.p[0] - a.p[0]) * (p[1] - a.p[1]);
    const neg = d1 < -1e-9 || d2 < -1e-9 || d3 < -1e-9;
    const pos = d1 > 1e-9 || d2 > 1e-9 || d3 > 1e-9;
    return !(neg && pos);
  };
  let guard = 0;
  while (pts.length > 3 && guard++ < 10000) {
    let clipped = false;
    for (let i = 0; i < pts.length; i++) {
      const a = pts[(i + pts.length - 1) % pts.length];
      const b = pts[i];
      const c = pts[(i + 1) % pts.length];
      if (cross(a, b, c) <= 1e-12) continue;
      let empty = true;
      for (const q of pts) {
        if (q === a || q === b || q === c) continue;
        if (inTri(q.p, a, b, c)) { empty = false; break; }
      }
      if (!empty) continue;
      tris.push([a.i, b.i, c.i]);
      pts.splice(i, 1);
      clipped = true;
      break;
    }
    if (!clipped) break;
  }
  if (pts.length === 3) tris.push([pts[0].i, pts[1].i, pts[2].i]);
  return tris;
}
function addPrism(out, ptsIn, z0, z1) {
  // drop consecutive duplicates, normalize to CCW
  let pts = ptsIn.filter((p, i) => {
    const q = ptsIn[(i + 1) % ptsIn.length];
    return Math.hypot(p[0] - q[0], p[1] - q[1]) > 1e-7;
  });
  // drop non-consecutive duplicates too (e.g. shield corners)
  pts = pts.filter((p, i) => pts.findIndex((q) =>
    Math.hypot(p[0] - q[0], p[1] - q[1]) <= 1e-7) === i);
  if (signedArea(pts) < 0) pts = pts.slice().reverse();
  const top = pts.map(([x, y]) => [x, y, z1]);
  const bot = pts.map(([x, y]) => [x, y, z0]);
  for (const [a, b, c] of earClip(pts)) {
    tri(out, top[a], top[b], top[c]);
    tri(out, bot[a], bot[c], bot[b]);
  }
  for (let i = 0; i < pts.length; i++) {
    const j = (i + 1) % pts.length;
    quad(out, bot[i], bot[j], top[j], top[i]);
  }
}

// prism with a centered rectangular through-hole (MX socket in a
// shaped body). Top/bottom triangulated by bridging the hole into the
// outer polygon and ear-clipping; returns false if the triangulated
// area does not match, so the caller can fall back to a cell body.
function pointInPolygon(x, y, pts) {
  let inside = false;
  for (let i = 0, j = pts.length - 1; i < pts.length; j = i++) {
    const [xi, yi] = pts[i], [xj, yj] = pts[j];
    if ((yi > y) !== (yj > y) && x < (xj - xi) * (y - yi) / (yj - yi) + xi) inside = !inside;
  }
  return inside;
}
function addPrismWithRectHole(out, ptsIn, hx, hy, z0, z1, holePtsIn) {
  let pts = ptsIn.filter((p, i) => {
    const q = ptsIn[(i + 1) % ptsIn.length];
    return Math.hypot(p[0] - q[0], p[1] - q[1]) > 1e-9;
  });
  if (signedArea(pts) < 0) pts = pts.slice().reverse();
  let hole = holePtsIn ? holePtsIn.map((p) => p.slice())
    : [[-hx, -hy], [hx, -hy], [hx, hy], [-hx, hy]];
  if (signedArea(hole) < 0) hole = hole.slice().reverse();
  // The hole must sit inside the outline.
  for (const [x, y] of hole) if (!pointInPolygon(x, y, pts)) return false;
  // Top/bottom faces as a radial strip: each outer vertex pairs with
  // the hole-boundary point on the same ray from the center. This
  // triangulates the ring between outline and socket exactly for
  // star-shaped outlines (all body shapes) and stays watertight:
  // strip edges pair with outer walls, socket walls, and neighbours.
  const holeOnRay = ([x, y]) => {
    let best = null, bestT = Infinity;
    for (let i = 0; i < hole.length; i++) {
      const a = hole[i], b = hole[(i + 1) % hole.length];
      const ex = b[0] - a[0], ey = b[1] - a[1];
      const den = x * ey - y * ex;
      if (Math.abs(den) < 1e-12) continue;
      const t = (a[0] * ey - a[1] * ex) / den;
      const u = (a[0] * y - a[1] * x) / den;
      if (t > 0 && u >= -1e-9 && u <= 1 + 1e-9 && t < bestT) {
        bestT = t; best = [x * t, y * t];
      }
    }
    return best;
  };
  let inner = pts.map(holeOnRay);
  if (inner.some((p) => !p)) return false;
  // drop vertices whose outer or inner point duplicates the next one
  // (degenerate strip quads, e.g. shield corners)
  const keep = pts.map((p, i) => {
    const q = pts[(i + 1) % pts.length], r = inner[(i + 1) % inner.length];
    return Math.hypot(p[0] - q[0], p[1] - q[1]) > 1e-7 &&
      Math.hypot(inner[i][0] - r[0], inner[i][1] - r[1]) > 1e-7;
  });
  if (keep.filter(Boolean).length >= 3) {
    pts = pts.filter((_, i) => keep[i]);
    inner = inner.filter((_, i) => keep[i]);
  }
  const Ot = pts.map(([x, y]) => [x, y, z1]), Ob = pts.map(([x, y]) => [x, y, z0]);
  const It = inner.map(([x, y]) => [x, y, z1]), Ib = inner.map(([x, y]) => [x, y, z0]);
  for (let i = 0; i < pts.length; i++) {
    const j = (i + 1) % pts.length;
    quad(out, Ot[i], Ot[j], It[j], It[i]);   // top ring
    quad(out, Ob[j], Ob[i], Ib[i], Ib[j]);   // bottom ring
    quad(out, Ob[i], Ob[j], Ot[j], Ot[i]);   // outer wall
    quad(out, Ib[j], Ib[i], It[i], It[j]);   // socket wall
  }
  return true;
}
// hollow ring between outer and inner polygons (rim, hollow walls)
function addPrismRing(out, outerIn, innerIn, z0, z1) {
  let outer = outerIn.slice();
  if (signedArea(outer) < 0) outer.reverse();
  let inner = innerIn.slice();
  if (signedArea(inner) > 0) inner.reverse(); // CW hole
  const trial = [];
  const ok = addPrismWithRectHole(trial, outer, 1, 1, z0, z1, inner);
  if (ok) { out.push(...trial); return true; }
  return false;
}
// fallback shaped body: raster cells inside the polygon, minus socket
function addCellBody(out, pts, widthIn, depthIn, thick, socket) {
  // rasterize over the outline's own bounding box so e.g. a circle
  // body (diameter = smaller dimension) matches the cap exactly
  const xs = pts.map((p) => p[0]), ys = pts.map((p) => p[1]);
  const width = Math.max(...xs) - Math.min(...xs);
  const depth = Math.max(...ys) - Math.min(...ys);
  const cols = 72, cell = width / cols;
  const rows = Math.max(8, Math.round(depth / cell));
  const cells = new Array(cols * rows).fill(-1);
  for (let y = 0; y < rows; y++) for (let x = 0; x < cols; x++) {
    const cx = -width / 2 + (x + 0.5) * cell;
    const cy = depth / 2 - (y + 0.5) * (depth / rows);
    if (!pointInPolygon(cx, cy, pts)) continue;
    if (socket && Math.abs(cx) < MX.socket / 2 && Math.abs(cy) < MX.socket / 2) continue;
    cells[y * cols + x] = 0;
  }
  for (const r of mergeRects(cells, cols, rows, 0)) {
    addBox(out, -width / 2 + r.x * cell, depth / 2 - (r.y + r.rh) * (depth / rows),
      0, r.rw * cell, r.rh * (depth / rows), thick);
  }
}

// rectangular frame: outer W x D, centered rectangular hole hx x hy,
// height z0..z1. One watertight solid.
function addFrame(out, W, D, hx, hy, z0, z1) {
  const ow = W / 2, od = D / 2, iw = hx / 2, id = hy / 2;
  const O = [[-ow, -od], [ow, -od], [ow, od], [-ow, od]];
  const I = [[-iw, -id], [iw, -id], [iw, id], [-iw, id]];
  const Ot = O.map(([x, y]) => [x, y, z1]), Ob = O.map(([x, y]) => [x, y, z0]);
  const It = I.map(([x, y]) => [x, y, z1]), Ib = I.map(([x, y]) => [x, y, z0]);
  for (let i = 0; i < 4; i++) {
    const j = (i + 1) % 4;
    quad(out, Ot[i], Ot[j], It[j], It[i]);        // top ring
    quad(out, Ob[j], Ob[i], Ib[i], Ib[j]);        // bottom ring
    quad(out, Ob[i], Ob[j], Ot[j], Ot[i]);        // outer wall
    quad(out, Ib[j], Ib[i], It[i], It[j]);        // inner (socket) wall
  }
}

// flat annulus tab (keychain ring), watertight
function addRing(out, cx, cy, rOut, rIn, z0, z1, seg = 28) {
  const O = [], I = [];
  for (let i = 0; i < seg; i++) {
    const a = (i / seg) * Math.PI * 2;
    O.push([cx + rOut * Math.cos(a), cy + rOut * Math.sin(a)]);
    I.push([cx + rIn * Math.cos(a), cy + rIn * Math.sin(a)]);
  }
  const Ot = O.map(([x, y]) => [x, y, z1]), Ob = O.map(([x, y]) => [x, y, z0]);
  const It = I.map(([x, y]) => [x, y, z1]), Ib = I.map(([x, y]) => [x, y, z0]);
  for (let i = 0; i < seg; i++) {
    const j = (i + 1) % seg;
    quad(out, Ot[i], Ot[j], It[j], It[i]);
    quad(out, Ob[j], Ob[i], Ib[i], Ib[j]);
    quad(out, Ob[i], Ob[j], Ot[j], Ot[i]);
    quad(out, Ib[j], Ib[i], It[i], It[j]);
  }
}

// ---------- color region merging ----------
// greedy rectangle merge of same-color cells -> fewer, bigger prisms
function mergeRects(cells, w, h, color) {
  const used = new Uint8Array(w * h);
  const rects = [];
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    if (used[y * w + x] || cells[y * w + x] !== color) continue;
    let rw = 1;
    while (x + rw < w && !used[y * w + x + rw] && cells[y * w + x + rw] === color) rw++;
    let rh = 1;
    outer: while (y + rh < h) {
      for (let i = 0; i < rw; i++) {
        if (used[(y + rh) * w + x + i] || cells[(y + rh) * w + x + i] !== color) break outer;
      }
      rh++;
    }
    for (let j = 0; j < rh; j++) for (let i = 0; i < rw; i++) used[(y + j) * w + x + i] = 1;
    rects.push({ x, y, rw, rh });
  }
  return rects;
}

// ---------- cap with Cherry MX stem cross ----------
// Stem cross fits a standard MX stem socket: cross ~4.0 mm across,
// arms ~1.2 mm thick, 3.6 mm long. Slightly undersized for FDM.
const MX = { socket: 14, stemAcross: 3.9, stemArm: 1.15, stemLength: 3.6 };
function stemCrossPoints(across = MX.stemAcross, arm = MX.stemArm) {
  const a = across / 2, t = arm / 2;
  return [
    [-t, a], [t, a], [t, t], [a, t], [a, -t], [t, -t],
    [t, -a], [-t, -a], [-t, -t], [-a, -t], [-a, t], [-t, t],
  ];
}
function roundedRectPoints(w, d, r, seg = 5) {
  const pts = [];
  const corners = [[w / 2 - r, d / 2 - r, 0], [-w / 2 + r, d / 2 - r, 90],
    [-w / 2 + r, -d / 2 + r, 180], [w / 2 - r, -d / 2 + r, 270]];
  for (const [cx, cy, start] of corners) {
    for (let i = 0; i <= seg; i++) {
      const a = (start + (i / seg) * 90) * Math.PI / 180;
      pts.push([cx + r * Math.cos(a), cy + r * Math.sin(a)]);
    }
  }
  return pts;
}
// stem cross as two overlapping closed boxes (vertical + horizontal bar)
function addStemCross(out, cx, cy, z0, height, scale = 1) {
  const a = MX.stemAcross * scale, t = MX.stemArm * scale;
  addBox(out, cx - t / 2, cy - a / 2, z0, t, a, height);
  addBox(out, cx - a / 2, cy - t / 2, z0, a, t, height);
}
// cap plate centered at (cx, cy), plate top at zTop, stem pointing down
function addCap(out, cx, cy, plateW, plateD, plateT, zTop, stemScale = 1) {
  const plate = roundedRectPoints(plateW, plateD, Math.min(4, plateW * 0.18))
    .map(([x, y]) => [x + cx, y + cy]);
  addPrism(out, plate, zTop - plateT, zTop);
  addStemCross(out, cx, cy, zTop - plateT - MX.stemLength, MX.stemLength + 0.01, stemScale);
}
// full-size top cap plate following the body outline, stem cross
// centered underneath (stemDir -1) or on top for print layout (+1).
function addShapedCap(out, pts, cx, cy, zBottom, plateT, stemScale = 1, stemDir = -1) {
  const plate = pts.map(([x, y]) => [x + cx, y + cy]);
  addPrism(out, plate, zBottom, zBottom + plateT);
  if (stemDir < 0) {
    addStemCross(out, cx, cy, zBottom - MX.stemLength, MX.stemLength + 0.01, stemScale);
  } else {
    addStemCross(out, cx, cy, zBottom + plateT - 0.01, MX.stemLength + 0.01, stemScale);
  }
}
// recognizable Cherry MX switch for preview, as separate colored
// objects: dark housing, lighter top shell, colored stem cross, pins.
function switchObjects(cx, cy, zBase, pinBottom) {
  const housing = [], top = [], stem = [], pins = [];
  addBox(housing, cx - 7, cy - 7, zBase, 14, 14, 5);            // lower housing
  addBox(top, cx - 5.6, cy - 5.6, zBase + 5, 11.2, 11.2, 2.4);  // top shell
  addBox(top, cx - 4.2, cy - 4.2, zBase + 7.4, 8.4, 8.4, 0.9);  // stem collar
  addStemCross(stem, cx, cy, zBase + 7.6, MX.stemLength + 0.6);  // stem cross
  const pb = pinBottom === undefined ? zBase - 3 : pinBottom;
  addBox(pins, cx - 4.5, cy - 0.4, pb, 0.8, 0.8, Math.max(0.1, zBase - pb));
  addBox(pins, cx + 3.7, cy - 0.4, pb, 0.8, 0.8, Math.max(0.1, zBase - pb));
  return [
    { name: "mx_housing", color: "#2b2f36", triangles: housing },
    { name: "mx_top", color: "#4b5563", triangles: top },
    { name: "mx_stem", color: "#dc2626", triangles: stem },
    { name: "mx_pins", color: "#c9a227", triangles: pins },
  ];
}
function addSwitch(out, cx, cy, zBase) {
  for (const o of switchObjects(cx, cy, zBase)) out.push(...o.triangles);
}

// ---------- build the full model ----------
// o: {mode, grid, widthMm, thickness, pixelHeight, mxSocket, keychain,
//     bodyColor, cap, capColor, shape, baseColor, shapePoints}
// Returns [{name, color, triangles}] in mm, body centered at origin,
// bottom at z=0. Cap is placed beside the body (print layout) when
// o.capLayout === "print", or floating above it when "preview".
function buildModel(o) {
  const objects = [];
  const width = mClamp(o.widthMm || 48, 28, 90);
  const thick = mClamp(o.thickness || 5, 3, 9);
  const ph = mClamp(o.pixelHeight || 2, 0.8, 4);
  let depth = mClamp(o.depthMm || width, 24, 90);

  // artwork color regions (grid), clipped by the caller to body+socket
  const grid = o.grid && o.grid.palette && o.grid.palette.length ? o.grid : null;
  if (grid && !o.depthMm) depth = mClamp(width * grid.h / grid.w, 24, 90);

  const body = [];
  const bodyPts = o.bodyShapePoints || null;
  const socket = mClamp(o.socketSize || MX.socket, 13.4, 15);
  const socketRot = (o.socketRotation || 0) * Math.PI / 180;
  const socketHolePts = [[-1, -1], [-1, 1], [1, 1], [1, -1]].map(([x, y]) => {
    const px = x * socket / 2, py = y * socket / 2;
    return [px * Math.cos(socketRot) - py * Math.sin(socketRot),
      px * Math.sin(socketRot) + py * Math.cos(socketRot)];
  });
  if (o.bodyFromArtwork && grid) {
    // body follows the artwork silhouette, dilated by ~2 cells
    const { w, h, cells } = grid;
    const cell = width / w, cellD = depth / h;
    const mask = new Array(w * h).fill(-1);
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
      if (cells[y * w + x] < 0) continue;
      for (let dy = -2; dy <= 2; dy++) for (let dx = -2; dx <= 2; dx++) {
        const nx = x + dx, ny = y + dy;
        if (nx < 0 || ny < 0 || nx >= w || ny >= h) continue;
        const cx = -width / 2 + (nx + 0.5) * cell;
        const cy = depth / 2 - (ny + 0.5) * cellD;
        if (o.mxSocket && Math.abs(cx) < socket / 2 && Math.abs(cy) < socket / 2) continue;
        mask[ny * w + nx] = 0;
      }
    }
    for (const r of mergeRects(mask, w, h, 0)) {
      addBox(body, -width / 2 + r.x * cell, depth / 2 - (r.y + r.rh) * cellD,
        0, r.rw * cell, r.rh * cellD, thick);
    }
    if (!body.length) addBox(body, -width / 2, -depth / 2, 0, width, depth, thick);
  } else if (bodyPts) {
    let ok = false;
    if (o.mxSocket) {
      const trial = [];
      ok = addPrismWithRectHole(trial, bodyPts, socket / 2, socket / 2, 0, thick, socketHolePts);
      if (ok) body.push(...trial);
    }
    if (!ok) {
      if (o.mxSocket) addCellBody(body, bodyPts, width, depth, thick, true);
      else addPrism(body, bodyPts, 0, thick);
    }
  } else if (o.mxSocket) {
    addFrame(body, width, depth, socket, socket, 0, thick);
  } else {
    addBox(body, -width / 2, -depth / 2, 0, width, depth, thick);
  }
  if ((o.hollow || o.rimHeight > 0) && o.bodyOutlinePoints && !o.bodyFromArtwork) {
    const outer = o.bodyOutlinePoints;
    const inner = outer.map(([x, y]) => [x * (width - 5) / width, y * (depth - 5) / depth]);
    if (o.hollow) {
      const topT = Math.min(2.2, thick * 0.45);
      const walls = [];
      if (addPrismRing(walls, outer, inner, 0, thick - topT)) {
        const top = [];
        let okTop = false;
        if (o.mxSocket) {
          okTop = addPrismWithRectHole(top, outer, socket / 2, socket / 2,
            thick - topT, thick, socketHolePts);
        }
        if (!okTop) { top.length = 0; addPrism(top, outer, thick - topT, thick); }
        body.length = 0;
        body.push(...walls, ...top);
      }
    }
    if (o.rimHeight > 0) {
      const rimInner = outer.map(([x, y]) => [x * (width - 4) / width, y * (depth - 4) / depth]);
      addPrismRing(body, outer, rimInner, thick, thick + mClamp(o.rimHeight, 0, 4));
    }
  }
  if (o.keychain) {
    const pos = o.keychainPos || "top";
    const ring = {
      top: [0, depth / 2 + 2.5], bottom: [0, -depth / 2 - 2.5],
      right: [width / 2 + 2.5, 0], left: [-width / 2 - 2.5, 0],
    }[pos] || [0, depth / 2 + 2.5];
    addRing(body, ring[0], ring[1],
      o.keychainStyle === "ring" ? (o.keychainSize || 7) : 5.5,
      o.keychainStyle === "ring" ? (o.keychainSize || 7) - 2.2 : 2.4, 0, thick);
  }
  objects.push({
    name: "body",
    color: o.bodyColor || o.baseColor || "#2563eb",
    triangles: body,
  });

  // Assembly layout (preview/exploded): body at the bottom, MX switch
  // in/above the socket, a full-size cap plate following the body
  // outline, and the artwork sitting exactly on the cap top at the
  // same XY positions as the 2D editor. Exploded only lifts each
  // layer vertically; scale and XY alignment never change, and all
  // artwork colors share one layer height so the design stays whole.
  // Print layout keeps artwork on the body and the cap beside it.
  const plateT = 3;
  const capPts = o.capShapePoints || o.bodyOutlinePoints ||
    roundedRectPoints(width, depth, Math.min(4, width * 0.18));
  const capBottomZ = o.capLayout === "exploded" ? thick + 26
    : o.capLayout === "preview" ? thick + 6.5 : 0;
  const capTopZ = capBottomZ + plateT;
  const artBaseZ = !o.cap ? thick
    : o.capLayout === "exploded" ? capTopZ + 12
    : o.capLayout === "preview" ? capTopZ
    : thick;
  if (grid) {
    const { w, h, cells, palette } = grid;
    const cell = width / w;
    const cellD = depth / h;
    palette.forEach((hex, ci) => {
      const tris = [];
      let z0 = artBaseZ, height = ph;
      if (o.relief === "engraved") { z0 = artBaseZ - ph; }
      if (o.relief === "stepped") height = ph * (0.55 + 0.45 * (ci + 1) / Math.max(1, palette.length));
      for (const r of mergeRects(cells, w, h, ci)) {
        addBox(tris,
          -width / 2 + r.x * cell,
          depth / 2 - (r.y + r.rh) * cellD,
          z0, r.rw * cell, r.rh * cellD, height);
      }
      if (tris.length) objects.push({ name: "color_" + (ci + 1), color: hex, triangles: tris });
    });
  }

  if (o.cap) {
    const tris = [];
    if (o.capLayout === "preview" || o.capLayout === "exploded") {
      addShapedCap(tris, capPts, 0, 0, capBottomZ, plateT, o.stemScale || 1, -1);
    } else {
      const cx = width / 2 + width / 2 + 6;
      addShapedCap(tris, capPts, cx, 0, 0, plateT, o.stemScale || 1, 1);
    }
    objects.push({ name: "cap", color: o.capColor || o.bodyColor || "#ffb020", triangles: tris });
  }

  if (o.showSwitch && o.capLayout !== "print") {
    // assembled: switch sits in the socket, stem up toward the cap.
    // exploded: switch layer between body and cap, same XY/scale.
    const zBase = o.capLayout === "exploded" ? thick + 8 : thick - 4.2; // stem meets cap underside
    objects.push(...switchObjects(0, 0, zBase, o.capLayout === "exploded" ? undefined : 0));
  }
  if (o.bottomGrid && o.bottomGrid.palette && o.bottomGrid.palette.length) {
    const bg = o.bottomGrid;
    const cell = width / bg.w, cellD = depth / bg.h;
    bg.palette.forEach((hex, ci) => {
      const tris = [];
      for (const r of mergeRects(bg.cells, bg.w, bg.h, ci)) {
        // mirrored in x so it reads correctly from below
        addBox(tris,
          width / 2 - (r.x + r.rw) * cell,
          depth / 2 - (r.y + r.rh) * cellD,
          -ph, r.rw * cell, r.rh * cellD, ph);
      }
      if (tris.length) objects.push({ name: "bottom_" + (ci + 1), color: hex, triangles: tris });
    });
  }
  return objects;
}

// ---------- mesh validation ----------
function validateMesh(objects) {
  const report = [];
  for (const obj of objects) {
    let nan = 0, degenerate = 0;
    const edgeCount = new Map();
    const key = (p) => p.map((v) => v.toFixed(3)).join(",");
    let min = [1e9, 1e9, 1e9], max = [-1e9, -1e9, -1e9];
    for (const t of obj.triangles) {
      for (const p of t) {
        if (p.some((v) => !Number.isFinite(v))) nan++;
        p.forEach((v, i) => { min[i] = Math.min(min[i], v); max[i] = Math.max(max[i], v); });
      }
      const [a, b, c] = t;
      const ux = b[0] - a[0], uy = b[1] - a[1], uz = b[2] - a[2];
      const vx = c[0] - a[0], vy = c[1] - a[1], vz = c[2] - a[2];
      const area2 = Math.hypot(uy * vz - uz * vy, uz * vx - ux * vz, ux * vy - uy * vx);
      if (area2 < 1e-9) degenerate++;
      for (const [p, q] of [[a, b], [b, c], [c, a]]) {
        const k = key(p) + "|" + key(q);
        edgeCount.set(k, (edgeCount.get(k) || 0) + 1);
      }
    }
    // directed-edge balance: every directed edge should have its reverse
    let unbalanced = 0;
    for (const [k, n] of edgeCount) {
      const [p, q] = k.split("|");
      if ((edgeCount.get(q + "|" + p) || 0) !== n) unbalanced++;
    }
    report.push({
      name: obj.name, triangles: obj.triangles.length, nan, degenerate,
      unbalancedEdges: unbalanced,
      bbox: { min, max, size: max.map((v, i) => v - min[i]) },
    });
  }
  return report;
}

// ---------- 3MF export (stored zip + XML) ----------
const CRC_TABLE = (() => {
  const t = new Int32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    t[n] = c;
  }
  return t;
})();
function crc32(bytes) {
  let c = -1;
  for (let i = 0; i < bytes.length; i++) c = (c >>> 8) ^ CRC_TABLE[(c ^ bytes[i]) & 0xff];
  return (c ^ -1) >>> 0;
}
function zipStored(files) {
  // files: [{name, data:Uint8Array}]
  const enc = new TextEncoder();
  const chunks = [], central = [];
  let offset = 0;
  for (const f of files) {
    const nameBytes = enc.encode(f.name);
    const crc = crc32(f.data);
    const head = new DataView(new ArrayBuffer(30));
    head.setUint32(0, 0x04034b50, true);
    head.setUint16(4, 20, true);
    head.setUint16(8, 0, true); // stored
    head.setUint32(14, crc, true);
    head.setUint32(18, f.data.length, true);
    head.setUint32(22, f.data.length, true);
    head.setUint16(26, nameBytes.length, true);
    chunks.push(new Uint8Array(head.buffer), nameBytes, f.data);
    const cen = new DataView(new ArrayBuffer(46));
    cen.setUint32(0, 0x02014b50, true);
    cen.setUint16(4, 20, true); cen.setUint16(6, 20, true);
    cen.setUint32(16, crc, true);
    cen.setUint32(20, f.data.length, true);
    cen.setUint32(24, f.data.length, true);
    cen.setUint16(28, nameBytes.length, true);
    cen.setUint32(42, offset, true);
    central.push(new Uint8Array(cen.buffer), nameBytes);
    offset += 30 + nameBytes.length + f.data.length;
  }
  const centralSize = central.reduce((s, c) => s + c.length, 0);
  const end = new DataView(new ArrayBuffer(22));
  end.setUint32(0, 0x06054b50, true);
  end.setUint16(8, files.length, true);
  end.setUint16(10, files.length, true);
  end.setUint32(12, centralSize, true);
  end.setUint32(16, offset, true);
  const all = [...chunks, ...central, new Uint8Array(end.buffer)];
  const total = all.reduce((s, c) => s + c.length, 0);
  const out = new Uint8Array(total);
  let pos = 0;
  for (const c of all) { out.set(c, pos); pos += c.length; }
  return out;
}
function xmlEscape(s) {
  return String(s).replace(/&/g, "&amp;").replace(/</g, "&lt;")
    .replace(/>/g, "&gt;").replace(/"/g, "&quot;");
}
function generate3mf(objects, title = "Clicker") {
  const enc = new TextEncoder();
  const f3 = (v) => Number(v.toFixed(4));
  let resources = `  <basematerials id="1">\n`;
  objects.forEach((o) => {
    resources += `    <base name="${xmlEscape(o.name)}" displaycolor="${o.color.toUpperCase()}FF"/>\n`;
  });
  resources += `  </basematerials>\n`;
  let build = "";
  objects.forEach((o, oi) => {
    const id = oi + 2;
    const vmap = new Map(), verts = [], tris = [];
    for (const t of o.triangles) {
      const idx = t.map((p) => {
        const k = p.map((v) => v.toFixed(4)).join(",");
        if (!vmap.has(k)) { vmap.set(k, verts.length); verts.push(p); }
        return vmap.get(k);
      });
      tris.push(idx);
    }
    resources += `  <object id="${id}" name="${xmlEscape(o.name)}" pid="1" pindex="${oi}" type="model">\n    <mesh>\n      <vertices>\n`;
    for (const [x, y, z] of verts) resources += `        <vertex x="${f3(x)}" y="${f3(y)}" z="${f3(z)}"/>\n`;
    resources += `      </vertices>\n      <triangles>\n`;
    for (const [a, b, c] of tris) resources += `        <triangle v1="${a}" v2="${b}" v3="${c}"/>\n`;
    resources += `      </triangles>\n    </mesh>\n  </object>\n`;
    build += `    <item objectid="${id}"/>\n`;
  });
  const model = `<?xml version="1.0" encoding="UTF-8"?>
<model unit="millimeter" xml:lang="en-US" xmlns="http://schemas.microsoft.com/3dmanufacturing/core/2015/02">
  <metadata name="Title">${xmlEscape(title)}</metadata>
  <metadata name="Designer">Clicker-Generator</metadata>
  <resources>
${resources}  </resources>
  <build>
${build}  </build>
</model>
`;
  // Bambu Studio / Orca extruder assignment, one extruder per object
  let config = `<?xml version="1.0" encoding="UTF-8"?>\n<config>\n`;
  objects.forEach((o, oi) => {
    config += `  <object id="${oi + 2}">\n    <metadata key="name" value="${xmlEscape(o.name)}"/>\n    <metadata key="extruder" value="${oi + 1}"/>\n  </object>\n`;
  });
  config += `</config>\n`;
  const contentTypes = `<?xml version="1.0" encoding="UTF-8"?>
<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">
  <Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>
  <Default Extension="model" ContentType="application/vnd.ms-package.3dmanufacturing-3dmodel+xml"/>
  <Default Extension="config" ContentType="text/xml"/>
</Types>
`;
  const rels = `<?xml version="1.0" encoding="UTF-8"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
  <Relationship Target="/3D/3dmodel.model" Id="rel0" Type="http://schemas.microsoft.com/3dmanufacturing/2013/01/3dmodel"/>
</Relationships>
`;
  return zipStored([
    { name: "[Content_Types].xml", data: enc.encode(contentTypes) },
    { name: "_rels/.rels", data: enc.encode(rels) },
    { name: "3D/3dmodel.model", data: enc.encode(model) },
    { name: "Metadata/model_settings.config", data: enc.encode(config) },
  ]);
}

// OpenSCAD for cap + stem (appended to the main scad when cap is on)
function capScad(o) {
  const width = mClamp(o.widthMm || 48, 28, 90);
  const depth = mClamp(o.depthMm || width, 24, 90);
  const capW = width.toFixed(2);
  const capD = depth.toFixed(2);
  return `
// Cap with Cherry MX stem cross (print beside the body, stem up).
module cap_plate() {
  linear_extrude(height = 3)
    offset(r = 4) square([${capW} - 8, ${capD} - 8], center = true);
}
module cap_stem() {
  linear_extrude(height = ${MX.stemLength})
    polygon(points = ${JSON.stringify(stemCrossPoints().map(([x, y]) =>
      [Number(x.toFixed(3)), Number(y.toFixed(3))]))});
}
color("${o.capColor || "#ffb020"}")
  translate([${(width / 2 + Number(capW) / 2 + 6).toFixed(2)}, 0, 0]) {
    cap_plate();
    translate([0, 0, 2.99]) cap_stem();
  }
`;
}

const MeshEngine = {
  MX, addBox, addPrism, addPrismWithRectHole, addCellBody, pointInPolygon,
  addFrame, addRing, addCap, addShapedCap, addSwitch, switchObjects, addPrismRing, mergeRects,
  stemCrossPoints, addStemCross, roundedRectPoints, buildModel, validateMesh,
  crc32, zipStored, generate3mf, capScad,
};
if (typeof module !== "undefined" && module.exports) module.exports = MeshEngine;
if (typeof window !== "undefined") window.MeshEngine = MeshEngine;
