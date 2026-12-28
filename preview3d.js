"use strict";
// Clicker Generator v11 — original 3D preview. Renders the same mm meshes
// that get exported, on a build plate with soft shadows and matte plastic.
// Drag = orbit (with inertia), wheel/pinch = zoom, right/two-finger = pan.
(function () {
  let renderer = null, scene = null, camera = null, group = null;
  let ready = false, failed = false, lastRadius = 0, raf = 0, lastError = null;
  let plateGroup = null, plateSize = 256, cutOpen = false, extraObjects = [];
  let shadowPlane = null, keyLight = null;
  // current + goal camera state for smooth damping
  const cam = { theta: 0.72, phi: 0.98, dist: 190 };
  const goal = { theta: 0.72, phi: 0.98, dist: 190 };
  let fitDist = 190, target = null, goalTarget = null;
  const HOME = { theta: 0.72, phi: 0.98 };

  function init(canvas) {
    if (ready || failed) return ready;
    if (typeof THREE === "undefined") { failed = true; return false; }
    try {
      renderer = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: true });
      renderer.localClippingEnabled = true;
      renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
      renderer.shadowMap.enabled = true;
      renderer.shadowMap.type = THREE.PCFSoftShadowMap;
      if (THREE.sRGBEncoding !== undefined) renderer.outputEncoding = THREE.sRGBEncoding;
      // No filmic tone mapping: it washed the design colors out
      // (red heart turned pink). Plain sRGB output + linear-converted
      // material colors keep 3D colors faithful to the 2D design.
      if (THREE.NoToneMapping !== undefined) renderer.toneMapping = THREE.NoToneMapping;
      scene = new THREE.Scene();
      camera = new THREE.PerspectiveCamera(38, 1.25, 1, 3000);
      target = new THREE.Vector3(0, 0, 6);
      goalTarget = target.clone();
      scene.add(new THREE.HemisphereLight(0xffffff, 0xc9d2e0, 0.85));
      keyLight = new THREE.DirectionalLight(0xffffff, 1.15);
      keyLight.position.set(90, -70, 170);
      keyLight.castShadow = true;
      keyLight.shadow.mapSize.set(2048, 2048);
      keyLight.shadow.camera.left = -130; keyLight.shadow.camera.right = 130;
      keyLight.shadow.camera.top = 130; keyLight.shadow.camera.bottom = -130;
      keyLight.shadow.camera.near = 20; keyLight.shadow.camera.far = 520;
      keyLight.shadow.bias = -0.0004;
      keyLight.shadow.radius = 4;
      scene.add(keyLight);
      const fill = new THREE.DirectionalLight(0xdbe7ff, 0.38);
      fill.position.set(-110, 80, 70);
      scene.add(fill);
      const rim = new THREE.DirectionalLight(0xffffff, 0.3);
      rim.position.set(-30, 130, 120);
      scene.add(rim);
      group = new THREE.Group();
      scene.add(group);
      buildPlate();
      bindControls(canvas);
      window.addEventListener("resize", draw);
      ready = true;
      return true;
    } catch (e) { failed = true; lastError = e; console.error("Preview3D init failed:", e); return false; }
  }


  // A mesh material can be an ARRAY (the plate uses one material per
  // face). Disposing it as a single material threw
  // "m.material.map.dispose is not a function" on every 3D entry,
  // because draw3d() calls setPlate() right after init() built a plate.
  function disposeObject(root) {
    root.traverse((m) => {
      if (m.geometry) m.geometry.dispose();
      const mats = Array.isArray(m.material) ? m.material : (m.material ? [m.material] : []);
      for (const mat of mats) { if (mat.map) mat.map.dispose(); mat.dispose(); }
    });
  }
  function bindControls(canvas) {
    const pointers = new Map();
    let lastPinch = 0, lastMid = null, velT = 0, velP = 0;
    canvas.style.touchAction = "none";
    canvas.addEventListener("pointerdown", (e) => {
      e.preventDefault();
      try { canvas.setPointerCapture(e.pointerId); } catch (_) {}
      pointers.set(e.pointerId, { x: e.clientX, y: e.clientY, btn: e.button });
      velT = velP = 0;
      canvas.style.cursor = "grabbing";
    });
    canvas.addEventListener("pointermove", (e) => {
      if (!pointers.has(e.pointerId)) return;
      e.preventDefault();
      const prev = pointers.get(e.pointerId);
      const dx = e.clientX - prev.x, dy = e.clientY - prev.y;
      pointers.set(e.pointerId, { x: e.clientX, y: e.clientY, btn: prev.btn });
      if (pointers.size === 1) {
        if (prev.btn === 2) pan(dx, dy);
        else {
          goal.theta -= dx * 0.008;
          goal.phi = Math.min(2.75, Math.max(0.18, goal.phi - dy * 0.008));
          velT = -dx * 0.008; velP = -dy * 0.008;
        }
      } else if (pointers.size === 2) {
        const pts = [...pointers.values()];
        const d = Math.hypot(pts[0].x - pts[1].x, pts[0].y - pts[1].y);
        const mid = { x: (pts[0].x + pts[1].x) / 2, y: (pts[0].y + pts[1].y) / 2 };
        if (lastPinch > 0) goal.dist = clampDist(goal.dist * lastPinch / Math.max(d, 1));
        if (lastMid) pan(mid.x - lastMid.x, mid.y - lastMid.y);
        lastPinch = d; lastMid = mid;
      }
      kick();
    });
    const up = (e) => {
      pointers.delete(e.pointerId);
      if (pointers.size < 2) { lastPinch = 0; lastMid = null; }
      if (!pointers.size) {
        canvas.style.cursor = "grab";
        // inertia: fling a little past release, damped in the loop
        goal.theta += velT * 7;
        goal.phi = Math.min(2.75, Math.max(0.18, goal.phi + velP * 7));
        velT = velP = 0;
        kick();
      }
    };
    canvas.addEventListener("pointerup", up);
    canvas.addEventListener("pointercancel", up);
    canvas.addEventListener("contextmenu", (e) => e.preventDefault());
    canvas.addEventListener("wheel", (e) => {
      e.preventDefault();
      goal.dist = clampDist(goal.dist * (e.deltaY > 0 ? 1.09 : 0.92));
      kick();
    }, { passive: false });
  }
  function clampDist(d) { return Math.min(700, Math.max(45, d)); }
  function pan(dx, dy) {
    const s = goal.dist / 620;
    const right = new THREE.Vector3(Math.cos(goal.theta), Math.sin(goal.theta), 0);
    goalTarget.addScaledVector(right, -dx * s);
    goalTarget.z = Math.max(-10, Math.min(90, goalTarget.z + dy * s));
  }

  // ---- build plate: textured top, darker edge, fine grid ----
  function plateTexture() {
    const c = document.createElement("canvas");
    c.width = c.height = 512;
    const x = c.getContext("2d");
    x.fillStyle = "#454b54"; x.fillRect(0, 0, 512, 512);
    // fine speckle like a textured PEI sheet
    for (let i = 0; i < 9000; i++) {
      const g = 58 + Math.random() * 34;
      x.fillStyle = "rgb(" + g + "," + (g + 4) + "," + (g + 10) + ")";
      x.fillRect(Math.random() * 512, Math.random() * 512, 1.6, 1.6);
    }
    x.strokeStyle = "rgba(190,198,210,0.34)"; x.lineWidth = 1;
    for (let i = 0; i <= 512; i += 512 / 25.6) { // 10mm cells on a 256 plate
      x.beginPath(); x.moveTo(i, 0); x.lineTo(i, 512); x.stroke();
      x.beginPath(); x.moveTo(0, i); x.lineTo(512, i); x.stroke();
    }
    x.strokeStyle = "rgba(215,222,232,0.75)"; x.lineWidth = 3;
    x.strokeRect(1, 1, 510, 510);
    const tex = new THREE.CanvasTexture(c);
    tex.anisotropy = 8;
    if (THREE.sRGBEncoding !== undefined) tex.encoding = THREE.sRGBEncoding;
    return tex;
  }
  function buildPlate() {
    if (!scene) return;
    if (plateGroup) {
      disposeObject(plateGroup);
      scene.remove(plateGroup);
    }
    plateGroup = new THREE.Group();
    const size = plateSize || 256, thick = 4;
    const edge = new THREE.MeshStandardMaterial({ color: 0x2e333b, roughness: 0.6, metalness: 0.3 });
    const top = new THREE.MeshStandardMaterial({ map: plateTexture(), roughness: 0.78, metalness: 0.12 });
    const plate = new THREE.Mesh(
      new THREE.BoxGeometry(size, size, thick),
      [edge, edge, edge, edge, top, edge]);
    plate.position.z = -thick / 2;
    plate.receiveShadow = true;
    plateGroup.add(plate);
    // soft contact shadow blob under the model (in addition to shadow map)
    const sc = document.createElement("canvas"); sc.width = sc.height = 256;
    const sx = sc.getContext("2d");
    const grad = sx.createRadialGradient(128, 128, 10, 128, 128, 126);
    grad.addColorStop(0, "rgba(10,14,22,0.55)");
    grad.addColorStop(0.65, "rgba(10,14,22,0.28)");
    grad.addColorStop(1, "rgba(20,26,38,0)");
    sx.fillStyle = grad; sx.fillRect(0, 0, 256, 256);
    shadowPlane = new THREE.Mesh(
      new THREE.PlaneGeometry(90, 90),
      new THREE.MeshBasicMaterial({ map: new THREE.CanvasTexture(sc), transparent: true, depthWrite: false }));
    shadowPlane.position.z = 0.06;
    plateGroup.add(shadowPlane);
    scene.add(plateGroup);
  }
  function setPlate(sizeMm) {
    plateSize = sizeMm || 256;
    if (ready) { buildPlate(); draw(); }
  }
  function setCut(open) {
    cutOpen = !!open;
    if (ready) { applyCut(); draw(); }
  }
  function applyCut() {
    if (!group) return;
    const plane = cutOpen ? [new THREE.Plane(new THREE.Vector3(-1, 0, 0), 0)] : null;
    group.traverse((m) => { if (m.material) m.material.clippingPlanes = plane; });
  }
  function setExtraObjects(objects) { extraObjects = objects || []; }

  function materialFor(obj) {
    const name = obj.name || "";
    const isMetal = name === "mx_pins";
    const isDark = name.indexOf("mx_") === 0;
    const col = new THREE.Color(obj.color);
    if (col.convertSRGBToLinear) col.convertSRGBToLinear();
    return new THREE.MeshStandardMaterial({
      color: col,
      roughness: isMetal ? 0.3 : isDark ? 0.45 : 0.36,
      metalness: isMetal ? 0.85 : 0.0,
      flatShading: true,
    });
  }

  function setModel(objects, fitMm) {
    if (!ready) return;
    while (group.children.length) {
      disposeObject(group.children.pop());
    }
    for (const obj of [...objects, ...extraObjects]) {
      const pos = [];
      for (const t of obj.triangles) for (const p of t) pos.push(p[0], p[1], p[2]);
      if (!pos.length) continue;
      const geo = new THREE.BufferGeometry();
      geo.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
      geo.computeVertexNormals();
      const mesh = new THREE.Mesh(geo, materialFor(obj));
      mesh.castShadow = true;
      mesh.receiveShadow = true;
      group.add(mesh);
      // subtle edge highlight on the big shells only, not artwork pixels
      if (obj.name === "body" || obj.name === "cap") {
        try {
          const edges = new THREE.LineSegments(
            new THREE.EdgesGeometry(geo, 38),
            new THREE.LineBasicMaterial({ color: 0x2b3442, transparent: true, opacity: 0.16 }));
          group.add(edges);
        } catch (_) {}
      }
    }
    // Sit the model ON the plate: lowest point exactly at z=0
    // (exploded keeps its base on the plate too).
    let box = new THREE.Box3().setFromObject(group);
    if (!box.isEmpty() && Math.abs(box.min.z) > 0.001) {
      group.position.z -= box.min.z;
      box = new THREE.Box3().setFromObject(group);
    }
    if (!box.isEmpty()) {
      const center = box.getCenter(new THREE.Vector3());
      const size = box.getSize(new THREE.Vector3());
      goalTarget.set(center.x, center.y, Math.max(4, box.min.z + size.z * 0.42));
      const radius = Math.max(size.x, size.y, size.z * 1.25) / 2 || (fitMm || 48) / 2;
      const vFov = camera.fov * Math.PI / 180;
      const hFov = 2 * Math.atan(Math.tan(vFov / 2) * Math.max(camera.aspect || 1, 0.6));
      // frame model plus a generous slice of plate around it
      fitDist = clampDist(radius / Math.sin(Math.min(vFov, hFov) / 2) * 1.28);
      if (!lastRadius || Math.abs(radius - lastRadius) / lastRadius > 0.05) goal.dist = fitDist;
      lastRadius = radius;
      if (shadowPlane) {
        const s = Math.max(size.x, size.y) * 1.65;
        shadowPlane.scale.set(s / 90, s / 90, 1);
        shadowPlane.position.x = center.x; shadowPlane.position.y = center.y;
      }
    } else if (fitMm) { fitDist = clampDist(fitMm * 2.6); goal.dist = fitDist; }
    applyCut();
    kick();
  }

  function kick() { if (!raf) raf = requestAnimationFrame(loop); }
  function loop() {
    raf = 0;
    const k = 0.22;
    let moving = false;
    for (const key of ["theta", "phi", "dist"]) {
      const d = goal[key] - cam[key];
      if (Math.abs(d) > 0.0004) { cam[key] += d * k; moving = true; } else cam[key] = goal[key];
    }
    if (target.distanceTo(goalTarget) > 0.02) { target.lerp(goalTarget, k); moving = true; }
    else target.copy(goalTarget);
    render();
    if (moving) kick();
  }
  function draw() { kick(); }
  function render() {
    if (!ready) return;
    const canvas = renderer.domElement;
    const w = canvas.clientWidth || 640, h = canvas.clientHeight || 440;
    const pr = renderer.getPixelRatio();
    if (Math.abs(canvas.width - Math.round(w * pr)) > 1 ||
        Math.abs(canvas.height - Math.round(h * pr)) > 1) {
      renderer.setSize(w, h, false);
      camera.aspect = w / h;
      camera.updateProjectionMatrix();
    }
    camera.position.set(
      target.x + cam.dist * Math.sin(cam.phi) * Math.cos(cam.theta),
      target.y - cam.dist * Math.sin(cam.phi) * Math.sin(cam.theta),
      target.z + cam.dist * Math.cos(cam.phi));
    camera.up.set(0, 0, 1);
    camera.lookAt(target);
    renderer.render(scene, camera);
  }

  function resetView() {
    goal.theta = HOME.theta; goal.phi = HOME.phi; goal.dist = fitDist;
    kick();
  }

  window.Preview3D = { init, setModel, draw, resetView, setPlate, setCut, setExtraObjects, isReady: () => ready, hasFailed: () => failed, lastError: () => lastError };
})();
