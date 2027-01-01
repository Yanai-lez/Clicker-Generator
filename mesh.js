"use strict";
// Clicker Generator v12 — original geometry engine (millimeters).
// Body: switch deck with a 14x14 blind pocket and a surrounding wall.
// Cap: skirt-less block with a switch cavity and a cross-socket boss that
// ends flush with the rim, so it prints face up without supports.
// Artwork: smoothed contours extruded per color.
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

function signedArea(pts) {
  let a = 0;
  for (let i = 0; i < pts.length; i++) {
    const [x1, y1] = pts[i], [x2, y2] = pts[(i + 1) % pts.length];
    a += x1 * y2 - x2 * y1;
  }
  return a / 2;
}
function pointInPolygon(x, y, pts) {
  let inside = false;
  for (let i = 0, j = pts.length - 1; i < pts.length; j = i++) {
    const [xi, yi] = pts[i], [xj, yj] = pts[j];
    if ((yi > y) !== (yj > y) && x < (xj - xi) * (y - yi) / (yj - yi) + xi) inside = !inside;
  }
  return inside;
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

function roundedRectPoints(w, d, r, seg = 18) {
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

// ---------- star-shaped outlines (all body shapes are seen from center) ----------
function rayRadius(pts, a) {
  const dx = Math.cos(a), dy = Math.sin(a);
  let best = 0;
  for (let i = 0; i < pts.length; i++) {
    const p = pts[i], q = pts[(i + 1) % pts.length];
    const ex = q[0] - p[0], ey = q[1] - p[1];
    const den = dx * ey - dy * ex;
    if (Math.abs(den) < 1e-12) continue;
    const t = (p[0] * ey - p[1] * ex) / den, u = (p[0] * dy - p[1] * dx) / den;
    if (t > best && u >= -1e-9 && u <= 1 + 1e-9) best = t;
  }
  return best;
}
function angleSet(polys, extra = 240) {
  const list = [];
  for (const p of polys) for (const [x, y] of p) list.push((Math.atan2(y, x) + Math.PI * 2) % (Math.PI * 2));
  for (let i = 0; i < extra; i++) list.push(i / extra * Math.PI * 2);
  list.sort((a, b) => a - b);
  return list.filter((a, i) => i === 0 || a - list[i - 1] > 2e-3).filter((a) => a < Math.PI * 2 - 2e-3);
}
const polar = (r, a) => [r * Math.cos(a), r * Math.sin(a)];
// outline that always contains `core` (e.g. the switch cavity plus wall)
function unionStar(pts, core) {
  return angleSet([pts, core], 144).map((a) => polar(Math.max(rayRadius(pts, a), rayRadius(core, a)), a));
}
function scalePts(pts, sx, sy) { return pts.map(([x, y]) => [x * sx, y * sy]); }
function extents(pts) {
  const xs = pts.map((p) => p[0]), ys = pts.map((p) => p[1]);
  return { minX: Math.min(...xs), maxX: Math.max(...xs), minY: Math.min(...ys), maxY: Math.max(...ys) };
}
// pad every side of the outline by `pad` mm (radial scaling per axis)
function padOutline(pts, pad) {
  const e = extents(pts), w = e.maxX - e.minX, d = e.maxY - e.minY;
  return scalePts(pts, (w + 2 * pad) / w, (d + 2 * pad) / d);
}
function squarePts(s, rot = 0) {
  const c = Math.cos(rot), n = Math.sin(rot), h = s / 2;
  return [[-h, -h], [h, -h], [h, h], [-h, h]].map(([x, y]) => [x * c - y * n, x * n + y * c]);
}
function circlePts(r, seg = 40) {
  return Array.from({ length: seg }, (_, i) => polar(r, i / seg * Math.PI * 2));
}
// solid prism over a star-shaped outline (fan from the center)
function addStarPrism(out, pts, z0, z1) {
  const ring = angleSet([pts], 0).map((a) => polar(rayRadius(pts, a), a));
  for (let i = 0; i < ring.length; i++) {
    const a = ring[i], b = ring[(i + 1) % ring.length];
    tri(out, [0, 0, z1], [a[0], a[1], z1], [b[0], b[1], z1]);
    tri(out, [0, 0, z0], [b[0], b[1], z0], [a[0], a[1], z0]);
    quad(out, [a[0], a[1], z0], [b[0], b[1], z0], [b[0], b[1], z1], [a[0], a[1], z1]);
  }
}
// watertight ring between two star-shaped outlines
function addStarRing(out, outer, inner, z0, z1) {
  const angles = angleSet([outer, inner]);
  const O = angles.map((a) => polar(rayRadius(outer, a), a));
  const I = angles.map((a) => polar(rayRadius(inner, a), a));
  const p = (v, z) => [v[0], v[1], z];
  for (let i = 0; i < angles.length; i++) {
    const j = (i + 1) % angles.length;
    quad(out, p(O[i], z1), p(O[j], z1), p(I[j], z1), p(I[i], z1));
    quad(out, p(O[j], z0), p(O[i], z0), p(I[i], z0), p(I[j], z0));
    quad(out, p(O[i], z0), p(O[j], z0), p(O[j], z1), p(O[i], z1));
    quad(out, p(I[j], z0), p(I[i], z0), p(I[i], z1), p(I[j], z1));
  }
}

// ---------- color regions -> smooth contours ----------
function isLeftTurn(a, b) { return a[0] * b[1] - a[1] * b[0]; }
// remove diagonal-only contacts, which would pinch a solid to a line
function fixDiagonals(cellsIn, w, h) {
  const c = cellsIn.slice();
  const at = (x, y) => y * w + x;
  for (let pass = 0; pass < 6; pass++) {
    let changed = false;
    for (let y = 0; y < h - 1; y++) for (let x = 0; x < w - 1; x++) {
      const a = c[at(x, y)], b = c[at(x + 1, y)], d = c[at(x, y + 1)], e = c[at(x + 1, y + 1)];
      if (a === e && a !== b && a !== d) { c[at(x + 1, y)] = a; changed = true; }
      else if (b === d && b !== a && b !== e) { c[at(x, y)] = b; changed = true; }
    }
    if (!changed) break;
  }
  return c;
}
// returns [{color, outer:[[x,y]], holes:[[[x,y]]]}] in cell units, y down.
// Boundaries are smoothed once on the shared vertex graph, so neighbouring
// colors keep exactly the same edge (no gaps, no overlaps).
function traceRegions(cellsIn, w, h, maxIters) {
  // smoothing can move a boundary across a neighbouring cell on tight
  // staircases, so each attempt is checked cell by cell and falls back to
  // less smoothing (0 = exact pixel edges, always correct)
  const cells = fixDiagonals(cellsIn, w, h);
  for (const iters of (maxIters === 0 ? [0] : [2, 1, 0])) {
    const regions = traceRegionsOnce(cells, w, h, iters);
    if (regionsMatchCells(regions, cells, w, h)) return regions;
  }
  return traceRegionsOnce(cells, w, h, 0);
}
function pointInRing(px, py, pts) {
  let inside = false;
  for (let i = 0, j = pts.length - 1; i < pts.length; j = i++) {
    const [xi, yi] = pts[i], [xj, yj] = pts[j];
    if ((yi > py) !== (yj > py) && px < (xj - xi) * (py - yi) / (yj - yi) + xi) inside = !inside;
  }
  return inside;
}
function regionsMatchCells(regions, cells, w, h) {
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const px = x + 0.5, py = y + 0.5, want = cells[y * w + x];
    const hits = [];
    for (const r of regions) {
      let inside = pointInRing(px, py, r.outer);
      for (const hl of r.holes) if (pointInRing(px, py, hl)) inside = !inside;
      if (inside) hits.push(r.color);
    }
    if (want < 0 ? hits.length !== 0 : hits.length !== 1 || hits[0] !== want) return false;
  }
  return true;
}
function traceRegionsOnce(cells, w, h, iters) {
  const W = w + 1;
  const label = (x, y) => (x < 0 || y < 0 || x >= w || y >= h ? -1 : cells[y * w + x]);
  const adj = new Map();
  const link = (a, b) => {
    if (!adj.has(a)) adj.set(a, new Set());
    if (!adj.has(b)) adj.set(b, new Set());
    adj.get(a).add(b); adj.get(b).add(a);
  };
  const edges = new Map(); // color -> Map(start -> end), color on one side
  const add = (color, a, b) => {
    if (color < 0) return;
    if (!edges.has(color)) edges.set(color, new Map());
    const m = edges.get(color);
    if (!m.has(a)) m.set(a, []);
    m.get(a).push(b);
  };
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const c = label(x, y);
    if (c < 0) continue;
    const tl = y * W + x, tr = tl + 1, bl = tl + W, br = bl + 1;
    if (label(x, y - 1) !== c) { add(c, tl, tr); link(tl, tr); }
    if (label(x + 1, y) !== c) { add(c, tr, br); link(tr, br); }
    if (label(x, y + 1) !== c) { add(c, br, bl); link(br, bl); }
    if (label(x - 1, y) !== c) { add(c, bl, tl); link(bl, tl); }
  }
  let pos = new Map();
  for (const v of adj.keys()) pos.set(v, [v % W, Math.floor(v / W)]);
  for (let it = 0; it < iters; it++) {
    const next = new Map(pos);
    for (const [v, n] of adj) {
      if (n.size !== 2) continue;
      const [a, b] = [...n].map((k) => pos.get(k)), p = pos.get(v);
      next.set(v, [p[0] / 2 + (a[0] + b[0]) / 4, p[1] / 2 + (a[1] + b[1]) / 4]);
    }
    pos = next;
  }
  const offLine = (p, a, b) => {
    const len = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1;
    return Math.abs(isLeftTurn([b[0] - a[0], b[1] - a[1]], [p[0] - a[0], p[1] - a[1]])) / len;
  };
  // drop near-collinear points from the shared graph
  const removed = new Set();
  const span = new Map();
  for (const [v, n] of adj) {
    if (n.size !== 2) continue;
    const [a, b] = [...n];
    if (adj.get(a).has(b)) continue;
    const weight = (span.get(v + ":" + a) || 1) + (span.get(v + ":" + b) || 1);
    if (weight > 14 || offLine(pos.get(v), pos.get(a), pos.get(b)) > 0.07) continue;
    n.clear(); removed.add(v);
    adj.get(a).delete(v); adj.get(b).delete(v);
    adj.get(a).add(b); adj.get(b).add(a);
    span.set(a + ":" + b, weight); span.set(b + ":" + a, weight);
  }
  // ear cutting drops exactly-collinear points (T junctions): nudge them
  for (const [v, n] of adj) {
    if (removed.has(v)) continue;
    const list = [...n], p = pos.get(v);
    for (let i = 0; i < list.length; i++) for (let j = i + 1; j < list.length; j++) {
      const a = pos.get(list[i]), b = pos.get(list[j]);
      if (offLine(p, a, b) < 0.004) {
        const len = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1;
        pos.set(v, [p[0] - (b[1] - a[1]) / len * 0.012, p[1] + (b[0] - a[0]) / len * 0.012]);
      }
    }
  }
  const regions = [];
  for (const [color, m] of edges) {
    const loops = [];
    for (const start of m.keys()) {
      while (m.get(start).length) {
        const ids = [start];
        let cur = m.get(start).pop();
        while (cur !== start) { ids.push(cur); cur = m.get(cur).pop(); }
        const pts = ids.filter((v) => !removed.has(v)).map((v) => pos.get(v));
        if (pts.length >= 3) loops.push(pts);
      }
    }
    const outers = loops.filter((l) => signedArea(l) > 0)
      .map((outer) => ({ color, outer, holes: [], area: signedArea(outer) }))
      .sort((a, b) => a.area - b.area);
    for (const hole of loops.filter((l) => signedArea(l) < 0)) {
      const mx = (hole[0][0] + hole[1][0]) / 2, my = (hole[0][1] + hole[1][1]) / 2;
      const nx = hole[1][1] - hole[0][1], ny = hole[0][0] - hole[1][0];
      const nl = Math.hypot(nx, ny) || 1;
      // probe just on the solid side of the hole edge
      const probe = [[mx + nx / nl * 0.05, my + ny / nl * 0.05], [mx - nx / nl * 0.05, my - ny / nl * 0.05]];
      const owner = outers.find((o) => -signedArea(hole) < o.area &&
        (pointInPolygon(probe[0][0], probe[0][1], o.outer) && pointInPolygon(probe[1][0], probe[1][1], o.outer)));
      if (owner) owner.holes.push(hole);
    }
    regions.push(...outers);
  }
  return regions;
}
function triangulator() {
  const T = typeof THREE !== "undefined" ? THREE : null;
  return T && T.ShapeUtils ? (outer, holes) => {
    const v = (p) => new T.Vector2(p[0], p[1]);
    return T.ShapeUtils.triangulateShape(outer.map(v), holes.map((h) => h.map(v)));
  } : null;
}
// replace zero-area triangles by flipping the shared long edge
function flipSlivers(pts, trisIn) {
  const area = ([a, b, c]) => Math.abs((pts[b][0] - pts[a][0]) * (pts[c][1] - pts[a][1]) -
    (pts[b][1] - pts[a][1]) * (pts[c][0] - pts[a][0]));
  const len = (a, b) => Math.hypot(pts[a][0] - pts[b][0], pts[a][1] - pts[b][1]);
  // ear cutting keeps one winding for all faces; a sliver's own sign is
  // meaningless, so take the direction from the total signed area
  const signed = ([a, b, c]) => (pts[b][0] - pts[a][0]) * (pts[c][1] - pts[a][1]) -
    (pts[b][1] - pts[a][1]) * (pts[c][0] - pts[a][0]);
  const cw = trisIn.reduce((sum, t) => sum + signed(t), 0) < 0;
  const tris = trisIn.map(([a, b, c]) => (cw ? [a, c, b] : [a, b, c]));
  const owner = new Map();
  const put = (i) => { const t = tris[i]; for (let k = 0; k < 3; k++) owner.set(t[k] + ":" + t[(k + 1) % 3], i); };
  tris.forEach((_, i) => put(i));
  let guard = tris.length * 4;
  const queue = tris.map((_, i) => i);
  while (queue.length && guard-- > 0) {
    const i = queue.pop(), t = tris[i];
    if (area(t) > 1e-7) continue;
    let k = 0;
    for (let j = 1; j < 3; j++) if (len(t[j], t[(j + 1) % 3]) > len(t[k], t[(k + 1) % 3])) k = j;
    const a = t[k], c = t[(k + 1) % 3], b = t[(k + 2) % 3];
    const n = owner.get(c + ":" + a);
    if (n === undefined) continue;
    const d = tris[n].find((v) => v !== a && v !== c);
    for (const x of [i, n]) for (let j = 0; j < 3; j++) owner.delete(tris[x][j] + ":" + tris[x][(j + 1) % 3]);
    tris[i] = [a, d, b]; tris[n] = [b, d, c];
    put(i); put(n);
    queue.push(i, n);
  }
  return tris;
}
function addPolySolid(out, outer, holes, z0, z1, tris) {
  const all = outer.concat(...holes);
  // every triangle is counter-clockwise seen from above, so top faces
  // point up and bottom faces point down, whatever ear clipping returned
  for (const [a, b, c] of flipSlivers(all, tris)) {
    const p = all[a], q = all[b], r = all[c];
    const area = (q[0] - p[0]) * (r[1] - p[1]) - (q[1] - p[1]) * (r[0] - p[0]);
    const [x, y, w] = area >= 0 ? [p, q, r] : [p, r, q];
    tri(out, [x[0], x[1], z1], [y[0], y[1], z1], [w[0], w[1], z1]);
    tri(out, [x[0], x[1], z0], [w[0], w[1], z0], [y[0], y[1], z0]);
  }
  for (const loop of [outer, ...holes]) {
    for (let i = 0; i < loop.length; i++) {
      const a = loop[i], b = loop[(i + 1) % loop.length];
      quad(out, [a[0], a[1], z0], [b[0], b[1], z0], [b[0], b[1], z1], [a[0], a[1], z1]);
    }
  }
}
// one mesh per palette color of a grid laid over width x depth
function colorMeshes(grid, width, depth, zFor, offsetX, mirror) {
  const { w, h, cells, palette } = grid;
  const cw = width / w, ch = depth / h;
  const tri2d = triangulator();
  const meshes = palette.map(() => []);
  if (!tri2d) { // without three.js (tests): rectangle prisms
    palette.forEach((_, ci) => {
      const [z0, z1] = zFor(ci);
      for (const r of mergeRects(cells, w, h, ci)) {
        const x = mirror ? width / 2 - (r.x + r.rw) * cw : -width / 2 + r.x * cw;
        addBox(meshes[ci], x + offsetX, depth / 2 - (r.y + r.rh) * ch, z0, r.rw * cw, r.rh * ch, z1 - z0);
      }
    });
    return meshes;
  }
  const map = ([x, y]) => [(mirror ? width / 2 - x * cw : -width / 2 + x * cw) + offsetX, depth / 2 - y * ch];
  const orient = (loop, sign) => (Math.sign(signedArea(loop)) === sign ? loop : loop.slice().reverse());
  for (const region of traceRegions(cells, w, h)) {
    const outer = orient(region.outer.map(map), 1);
    const holes = region.holes.map((l) => orient(l.map(map), -1));
    const [z0, z1] = zFor(region.color);
    addPolySolid(meshes[region.color], outer, holes, z0, z1, tri2d(outer, holes));
  }
  return meshes;
}
// body outline that follows the artwork silhouette (shape "outline")
function artworkOutline(grid, width, depth) {
  const { w, h, cells } = grid;
  const pts = [];
  const cw = width / w, ch = depth / h;
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    if (cells[y * w + x] < 0) continue;
    pts.push([-width / 2 + (x + 0.5) * cw, depth / 2 - (y + 0.5) * ch]);
  }
  const N = 144, r = new Array(N).fill(12);
  for (const [x, y] of pts) {
    const d = Math.hypot(x, y) + 2.4;
    const a = (Math.atan2(y, x) + Math.PI * 2) % (Math.PI * 2);
    const spread = Math.min(N / 2, Math.ceil(Math.atan2(2.4, Math.hypot(x, y)) / (Math.PI * 2) * N));
    const k = Math.round(a / (Math.PI * 2) * N);
    for (let i = -spread; i <= spread; i++) {
      const j = (k + i + N) % N;
      r[j] = Math.max(r[j], d * Math.cos(i / N * Math.PI * 2));
    }
  }
  const soft = r.map((v, i) => Math.max(v, (r[(i + N - 2) % N] + r[(i + N - 1) % N] + v + r[(i + 1) % N] + r[(i + 2) % N]) / 5));
  return soft.map((v, i) => polar(v, i / N * Math.PI * 2));
}

// ---------- Cherry MX dimensions ----------
const MX = {
  socket: 14, plateTop: 9.7, floor: 1.2,
  cavity: 17, cavityDepth: 4.6, capTop: 1.8, clearance: 0.4, wall: 1.8,
  restAbovePlate: 6.6,                    // cap rim sits at housing top
  bossR: 2.8, crossLen: 4.15, crossArm: 1.5,
};
MX.capHeight = MX.cavityDepth + MX.capTop;
function crossPoints(len, arm) {
  const a = len / 2, t = arm / 2;
  return [[t, t], [t, a], [-t, a], [-t, t], [-a, t], [-a, -t],
    [-t, -t], [-t, -a], [t, -a], [t, -t], [a, -t], [a, t]];
}
// cap centered at origin with rim at z0 (switch cavity faces down)
function addMxCap(out, pts, z0, fit, topZ) {
  const mid = z0 + MX.cavityDepth;
  addStarRing(out, pts, squarePts(MX.cavity), z0, mid);
  addStarRing(out, circlePts(MX.bossR), crossPoints(MX.crossLen * fit, MX.crossArm * fit), z0, mid);
  addStarPrism(out, pts, mid, topZ != null ? topZ : z0 + MX.capHeight);
}
// recognizable Cherry MX switch for the preview; plate = top of the deck
function switchObjects(plate) {
  const lower = [], upper = [], stem = [], pins = [];
  addBox(lower, -6.95, -6.95, plate - 5, 13.9, 13.9, 5);
  addBox(lower, -7.8, -7.8, plate, 15.6, 15.6, 1);
  addBox(upper, -7.2, -7.2, plate + 1, 14.4, 14.4, 2.6);
  addBox(upper, -5.6, -5.6, plate + 3.6, 11.2, 11.2, 3);
  addBox(stem, -2.05, -0.6, plate + 6.6, 4.1, 1.2, 3.6);
  addBox(stem, -0.65, -2.05, plate + 6.6, 1.3, 4.1, 3.6);
  addBox(pins, -4.1, 2.2, plate - 8.3, 1, 1, 3.3);
  addBox(pins, 2.2, 4.4, plate - 8.3, 1, 1, 3.3);
  return [
    { name: "mx_housing", color: "#2b2f36", triangles: lower, group: "switch" },
    { name: "mx_top", color: "#59616f", triangles: upper, group: "switch" },
    { name: "mx_stem", color: "#c8323a", triangles: stem, group: "switch" },
    { name: "mx_pins", color: "#c9a227", triangles: pins, group: "switch" },
  ];
}

// ---------- build the full model ----------
// Returns [{name, color, group, triangles}] in mm. capLayout: "print"
// (cap beside body, both on the bed), "preview" (assembled) or "exploded".
function layoutInfo(o) {
  const width = mClamp(o.widthMm || 48, 28, 90);
  const depth = mClamp(o.depthMm || width, 24, 90);
  const thick = mClamp(o.thickness || 5, 3, 9);
  const grid = o.grid && o.grid.palette && o.grid.palette.length ? o.grid : null;
  let pts = o.bodyShapePoints;
  if (o.bodyFromArtwork) pts = grid ? artworkOutline(grid, width, depth) : null;
  if (!pts) pts = roundedRectPoints(width, depth, Math.min(width, depth) * 0.22);
  const housing = !!(o.cap && o.mxSocket);
  const socket = mClamp(o.socketSize || MX.socket, 13.4, 15);
  const rot = (o.socketRotation || 0) * Math.PI / 180;
  let capPts = o.cap ? unionStar(pts, squarePts(MX.cavity + 3)) : pts;
  let outer = pts, inner = null;
  if (housing) {
    inner = padOutline(capPts, MX.clearance);
    outer = padOutline(capPts, MX.clearance + MX.wall);
  }
  const wallTop = housing ? MX.plateTop + thick + 5 + mClamp(o.rimHeight || 0, 0, 3) : thick;
  return { width, depth, thick, grid, pts, capPts, outer, inner, housing, socket, rot, wallTop,
    size: extents(outer) };
}
function buildModel(o) {
  const L = layoutInfo(o);
  const { width, depth, thick, grid, outer, inner, capPts, housing, socket, rot, wallTop } = L;
  const ph = mClamp(o.pixelHeight || 2, 0.8, 4);
  const layout = o.capLayout || "print";
  const objects = [];
  const bodyColor = o.bodyColor || o.baseColor || "#2563eb";
  const body = [];
  const hole = squarePts(socket, rot);
  if (housing) {
    addStarPrism(body, outer, 0, MX.floor);
    if (o.hollow) {
      addStarRing(body, outer, inner, MX.floor, MX.plateTop);
      addStarRing(body, squarePts(socket + 3, rot), hole, MX.floor, MX.plateTop);
    } else addStarRing(body, outer, hole, MX.floor, MX.plateTop);
    addStarRing(body, outer, inner, MX.plateTop, wallTop);
  } else {
    if (o.mxSocket) addStarRing(body, outer, hole, 0, thick);
    else addStarPrism(body, outer, 0, thick);
    if (o.rimHeight > 0 && !o.cap) {
      addStarRing(body, outer, padOutline(outer, -2), thick, thick + mClamp(o.rimHeight, 0, 3));
    }
  }
  if (o.keychain) {
    const e = L.size;
    const ring = {
      top: [0, e.maxY + 2.5], bottom: [0, e.minY - 2.5],
      right: [e.maxX + 2.5, 0], left: [e.minX - 2.5, 0],
    }[o.keychainPos || "top"];
    const big = o.keychainStyle === "ring" ? (o.keychainSize || 7) : 5.5;
    addRing(body, ring[0], ring[1], big, o.keychainStyle === "ring" ? big - 2.2 : 2.4, 0, Math.min(thick, 6));
  }
  objects.push({ name: "body", color: bodyColor, triangles: body, group: "body" });

  // where the cap sits
  const beside = L.size.maxX - extents(capPts).minX + 8;
  let capX = 0, capZ = 0, capH = 0, plate = housing ? MX.plateTop : thick;
  if (o.cap) {
    capH = o.mxSocket ? MX.capHeight : 3;
    if (layout === "print") capX = beside;
    else if (!o.mxSocket) capZ = thick + (layout === "exploded" ? 16 : 0);
    else if (layout === "exploded") { plate = wallTop + 17; capZ = plate + 22; }
    else capZ = plate + MX.restAbovePlate;
  }
  let artBase = o.cap ? capZ + capH : thick;
  if (layout === "exploded") artBase += o.cap ? 10 : 18;
  // Flush inlay (default): the design must NOT protrude above the cap.
  // The cap top is lowered by the inlay depth and the artwork plus a
  // cap-colored background fill that depth, so design and cap face end
  // in exactly the same plane, like multicolor top layers.
  const flush = !!grid && o.relief !== "raised" && o.relief !== "engraved" && o.relief !== "stepped";
  const inlay = 0.8;
  if (o.cap) {
    const tris = [];
    const capTop = capZ + capH - (flush && layout !== "exploded" ? inlay : 0);
    if (o.mxSocket) addMxCap(tris, capPts, capZ, o.stemScale || 1, capTop);
    else addStarPrism(tris, capPts, capZ, capTop);
    const placed = capX ? tris.map((t) => t.map(([x, y, z]) => [x + capX, y, z])) : tris;
    objects.push({ name: "cap", color: o.capColor || bodyColor, triangles: placed, group: "cap" });
  }
  if (grid) {
    const lift = layout === "print" ? 0 : 0.02;
    const n = grid.palette.length;
    const zFor = (ci) => {
      if (flush) return [artBase - inlay, artBase];
      if (o.relief === "engraved") return [artBase - Math.min(ph, 1.6) + lift, artBase + lift];
      const height = o.relief === "stepped" ? ph * (0.55 + 0.45 * (ci + 1) / n) : ph;
      return [artBase, artBase + height];
    };
    colorMeshes(grid, width, depth, zFor, capX, false).forEach((tris, ci) => {
      if (tris.length) objects.push({ name: "color_" + (ci + 1), color: grid.palette[ci], triangles: tris, group: o.cap ? "cap" : "body" });
    });
    if (flush) {
      // background fill in the cap/body color: complement of the artwork
      // inside the clipped outline, plus the ring out to the cap edge,
      // all in the same plane as the design.
      const surfaceColor = o.cap ? (o.capColor || bodyColor) : bodyColor;
      const inset = padOutline(L.pts, -0.9);
      const bgCells = grid.cells.map((c, i) => {
        if (c >= 0) return -1;
        const x = i % grid.w, y = Math.floor(i / grid.w);
        const cx = -width / 2 + (x + 0.5) * width / grid.w;
        const cy = depth / 2 - (y + 0.5) * depth / grid.h;
        return pointInPolygon(cx, cy, inset) ? 0 : -1;
      });
      const bgTris = colorMeshes({ w: grid.w, h: grid.h, cells: bgCells, palette: [surfaceColor] },
        width, depth, () => [artBase - inlay, artBase], capX, false)[0];
      const ringTris = [];
      addStarRing(ringTris, o.cap ? capPts : L.pts, inset, artBase - inlay, artBase);
      const ringPlaced = capX ? ringTris.map((t) => t.map(([x, y, z]) => [x + capX, y, z])) : ringTris;
      objects.push({ name: o.cap ? "cap_top" : "body_top", color: surfaceColor,
        triangles: bgTris.concat(ringPlaced), group: o.cap ? "cap" : "body" });
    }
  }
  if (o.showSwitch && o.mxSocket && layout !== "print") objects.push(...switchObjects(plate));
  if (o.bottomGrid && o.bottomGrid.palette && o.bottomGrid.palette.length) {
    // inlaid into the first 0.6 mm of the floor, mirrored to read from below
    const bg = o.bottomGrid, z0 = layout === "print" ? 0 : -0.02;
    colorMeshes(bg, width, depth, () => [z0, z0 + 0.6], 0, true).forEach((tris, ci) => {
      if (tris.length) objects.push({ name: "bottom_" + (ci + 1), color: bg.palette[ci], triangles: tris, group: "body" });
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
// shared vertex list for one mesh
function indexMesh(triangles) {
  const vmap = new Map(), verts = [], faces = [];
  for (const t of triangles) {
    faces.push(t.map((p) => {
      const k = p.map((v) => v.toFixed(4)).join(",");
      if (!vmap.has(k)) { vmap.set(k, verts.length); verts.push(p); }
      return vmap.get(k);
    }));
  }
  return { verts, faces };
}
// Two objects (body, cap), each an assembly with one part per color, so
// the parts never fall apart on the plate. Equal colors share a filament.
function generate3mf(objects, title = "Clicker") {
  const enc = new TextEncoder();
  const f3 = (v) => Number(v.toFixed(4));
  const parts = objects.filter((o) => o.group !== "switch" && o.triangles.length);
  const colors = [...new Set(parts.map((o) => o.color.toUpperCase()))];
  let resources = `  <basematerials id="1">\n`;
  colors.forEach((c, i) => { resources += `    <base name="filament_${i + 1}" displaycolor="${c}FF"/>\n`; });
  resources += `  </basematerials>\n`;
  parts.forEach((o, i) => {
    const { verts, faces } = indexMesh(o.triangles);
    resources += `  <object id="${i + 2}" name="${xmlEscape(o.name)}" pid="1" pindex="${colors.indexOf(o.color.toUpperCase())}" type="model">\n    <mesh>\n      <vertices>\n`;
    for (const [x, y, z] of verts) resources += `        <vertex x="${f3(x)}" y="${f3(y)}" z="${f3(z)}"/>\n`;
    resources += `      </vertices>\n      <triangles>\n`;
    // Explicit color on every triangle too: some viewers ignore the
    // object-level pid/pindex and paint body/cap default blue.
    const pindex = colors.indexOf(o.color.toUpperCase());
    for (const [a, b, c] of faces) resources += `        <triangle v1="${a}" v2="${b}" v3="${c}" pid="1" p1="${pindex}"/>\n`;
    resources += `      </triangles>\n    </mesh>\n  </object>\n`;
  });
  const groups = [...new Set(parts.map((o) => o.group || "body"))];
  let build = "", config = `<?xml version="1.0" encoding="UTF-8"?>\n<config>\n`;
  const extruder = (o) => colors.indexOf(o.color.toUpperCase()) + 1;
  groups.forEach((g, gi) => {
    const id = parts.length + 2 + gi;
    const members = parts.map((o, i) => [o, i + 2]).filter(([o]) => (o.group || "body") === g);
    resources += `  <object id="${id}" name="${g}" type="model">\n    <components>\n` +
      members.map(([, pid]) => `      <component objectid="${pid}"/>\n`).join("") +
      `    </components>\n  </object>\n`;
    build += `    <item objectid="${id}"/>\n`;
    config += `  <object id="${id}">\n    <metadata key="name" value="${g}"/>\n    <metadata key="extruder" value="${extruder(members[0][0])}"/>\n` +
      members.map(([o, pid]) => `    <part id="${pid}" subtype="normal_part">\n      <metadata key="name" value="${xmlEscape(o.name)}"/>\n      <metadata key="extruder" value="${extruder(o)}"/>\n    </part>\n`).join("") +
      `  </object>\n`;
  });
  config += `</config>\n`;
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

// OpenSCAD: exactly the exported geometry, one module per part
function generateScad(objects) {
  const n = (v) => Number(v.toFixed(3));
  let s = "// Clicker Generator: one module per color part, millimeters.\n";
  const names = [];
  for (const o of objects.filter((x) => x.group !== "switch" && x.triangles.length)) {
    const { verts, faces } = indexMesh(o.triangles);
    s += `\nmodule ${o.name}() { // ${o.color}\n  color("${o.color}") polyhedron(convexity = 10,\n    points = [${verts.map((v) => `[${v.map(n).join(",")}]`).join(",")}],\n    faces = [${faces.map(([a, b, c]) => `[${a},${c},${b}]`).join(",")}]);\n}\n`;
    names.push(o.name);
  }
  return s + "\n" + names.map((x) => x + "();").join("\n") + "\n";
}

const MeshEngine = {
  MX, addBox, addRing, addStarRing, addStarPrism, unionStar, pointInPolygon,
  switchObjects, mergeRects, traceRegions, artworkOutline, roundedRectPoints,
  layoutInfo, buildModel, validateMesh, crc32, zipStored, generate3mf, generateScad,
};
if (typeof module !== "undefined" && module.exports) module.exports = MeshEngine;
if (typeof window !== "undefined") window.MeshEngine = MeshEngine;
