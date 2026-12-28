"use strict";
// Clicker Generator v5 — original 3D preview: renders the same mm triangle meshes that get
// exported, using Three.js from CDN. Drag = rotate, wheel/pinch = zoom,
// two-finger drag / right-drag = pan. Falls back gracefully if the CDN
// is unreachable (the 2D preview stays available).
(function () {
  let renderer = null, scene = null, camera = null, group = null;
  let theta = 0.6, phi = 0.9, dist = 150, fitDist = 150, target = null;
  let ready = false, failed = false, lastRadius = 0;

  function init(canvas) {
    if (ready || failed) return ready;
    if (typeof THREE === "undefined") { failed = true; return false; }
    try {
      renderer = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: true });
      renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
      scene = new THREE.Scene();
      camera = new THREE.PerspectiveCamera(42, 1.25, 1, 2000);
      target = new THREE.Vector3(0, 0, 4);
      scene.add(new THREE.HemisphereLight(0xffffff, 0xdfe8f5, 1.35));
      scene.add(new THREE.AmbientLight(0xffffff, 0.45));
      const key = new THREE.DirectionalLight(0xffffff, 0.9);
      key.position.set(60, -40, 120);
      scene.add(key);
      const fill = new THREE.DirectionalLight(0xbfd4ff, 0.35);
      fill.position.set(-70, 60, 40);
      scene.add(fill);
      group = new THREE.Group();
      scene.add(group);
      bindControls(canvas);
      ready = true;
      return true;
    } catch (e) { failed = true; return false; }
  }

  function bindControls(canvas) {
    const pointers = new Map();
    let lastPinch = 0, lastMid = null;
    canvas.style.touchAction = "none";
    canvas.addEventListener("pointerdown", (e) => {
      e.preventDefault();
      try { canvas.setPointerCapture(e.pointerId); } catch (_) {}
      pointers.set(e.pointerId, { x: e.clientX, y: e.clientY, btn: e.button });
    });
    const move = (e) => {
      if (!pointers.has(e.pointerId)) return;
      e.preventDefault();
      const prev = pointers.get(e.pointerId);
      const dx = e.clientX - prev.x, dy = e.clientY - prev.y;
      pointers.set(e.pointerId, { x: e.clientX, y: e.clientY, btn: prev.btn });
      if (pointers.size === 1) {
        if (prev.btn === 2) { pan(dx, dy); }
        else {
          theta -= dx * 0.01;
          phi = Math.min(2.9, Math.max(0.15, phi - dy * 0.01));
        }
      } else if (pointers.size === 2) {
        const pts = [...pointers.values()];
        const d = Math.hypot(pts[0].x - pts[1].x, pts[0].y - pts[1].y);
        const mid = { x: (pts[0].x + pts[1].x) / 2, y: (pts[0].y + pts[1].y) / 2 };
        if (lastPinch > 0) dist = clampDist(dist * lastPinch / Math.max(d, 1));
        if (lastMid) pan(mid.x - lastMid.x, mid.y - lastMid.y);
        lastPinch = d; lastMid = mid;
      }
      draw();
    };
    canvas.addEventListener("pointermove", move);
    const up = (e) => {
      pointers.delete(e.pointerId);
      if (pointers.size < 2) { lastPinch = 0; lastMid = null; }
    };
    canvas.addEventListener("pointerup", up);
    canvas.addEventListener("pointercancel", up);
    canvas.addEventListener("contextmenu", (e) => e.preventDefault());
    canvas.addEventListener("wheel", (e) => {
      e.preventDefault();
      dist = clampDist(dist * (e.deltaY > 0 ? 1.1 : 0.9));
      draw();
    }, { passive: false });
  }
  function clampDist(d) { return Math.min(600, Math.max(40, d)); }
  function pan(dx, dy) {
    const s = dist / 500;
    const right = new THREE.Vector3(Math.cos(theta), Math.sin(theta), 0);
    target.addScaledVector(right, -dx * s);
    target.z += dy * s;
  }

  function setModel(objects, fitMm) {
    if (!ready) return;
    while (group.children.length) {
      const m = group.children.pop();
      m.geometry.dispose(); m.material.dispose();
    }
    for (const obj of objects) {
      const pos = [];
      for (const t of obj.triangles) for (const p of t) pos.push(p[0], p[1], p[2]);
      const geo = new THREE.BufferGeometry();
      geo.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
      geo.computeVertexNormals();
      const mat = new THREE.MeshStandardMaterial({
        color: new THREE.Color(obj.color), emissive: new THREE.Color(obj.color), emissiveIntensity: 0.12, roughness: 0.55, metalness: 0.05,
        flatShading: true,
      });
      group.add(new THREE.Mesh(geo, mat));
    }
    // Frame the actual model bounds so it fills the view at any size.
    const box = new THREE.Box3().setFromObject(group);
    if (!box.isEmpty()) {
      const center = box.getCenter(new THREE.Vector3());
      const size = box.getSize(new THREE.Vector3());
      target.copy(center);
      const radius = Math.max(size.x, size.y, size.z) / 2 || (fitMm || 48) / 2;
      const vFov = camera.fov * Math.PI / 180;
      const hFov = 2 * Math.atan(Math.tan(vFov / 2) * Math.max(camera.aspect || 1, 0.6));
      fitDist = clampDist(radius / Math.sin(Math.min(vFov, hFov) / 2) * 1.08);
      if (!lastRadius || Math.abs(radius - lastRadius) / lastRadius > 0.05) dist = fitDist;
      lastRadius = radius;
    } else if (fitMm) { fitDist = clampDist(fitMm * 2.2); dist = fitDist; }
    draw();
  }

  function draw() {
    if (!ready) return;
    const canvas = renderer.domElement;
    const w = canvas.clientWidth || 640, h = canvas.clientHeight || 440;
    if (Math.abs(canvas.width - Math.round(w * renderer.getPixelRatio())) > 1 ||
        Math.abs(canvas.height - Math.round(h * renderer.getPixelRatio())) > 1) {
      renderer.setSize(w, h, false);
      camera.aspect = w / h;
      camera.updateProjectionMatrix();
    }
    camera.position.set(
      target.x + dist * Math.sin(phi) * Math.cos(theta),
      target.y - dist * Math.sin(phi) * Math.sin(theta) - dist * 0.0,
      target.z + dist * Math.cos(phi));
    // keep the model upright: camera looks from front-above
    camera.up.set(0, 0, 1);
    camera.lookAt(target);
    renderer.render(scene, camera);
  }

  function resetView() { theta = 0.6; phi = 0.9; dist = fitDist; draw(); }

  window.Preview3D = { init, setModel, draw, resetView, isReady: () => ready, hasFailed: () => failed };
})();
