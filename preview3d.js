"use strict";
// Clicker Generator v12 — original 3D preview. Renders the same mm meshes
// that get exported, on a build plate with soft shadows and matte plastic.
// Drag = orbit that follows the finger exactly (no inertia), wheel/pinch = zoom.
(function () {
  let renderer = null, scene = null, camera = null, group = null;
  let ready = false, failed = false, lastRadius = 0, raf = 0, lastError = null;
  let plateGroup = null, plateSize = 256, cutOpen = false, extraObjects = [];
  let shadowPlane = null, keyLight = null;
  let capOffset = 0, capAnim = null, lastLayout = null;
  // current + goal camera state for smooth damping
  const cam = { theta: 1.571, phi: 0.9, dist: 190 };
  const goal = { theta: 1.571, phi: 0.9, dist: 190 };
  let fitDist = 190, target = null, goalTarget = null, homeTarget = null;
  const HOME = { theta: 1.571, phi: 0.9 };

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
      scene.add(new THREE.HemisphereLight(0xffffff, 0x8a8f99, 0.62));
      keyLight = new THREE.DirectionalLight(0xfff6ec, 0.52);
      keyLight.position.set(70, -80, 150);
      keyLight.castShadow = true;
      keyLight.shadow.mapSize.set(2048, 2048);
      Object.assign(keyLight.shadow.camera, { left: -90, right: 90, top: 90, bottom: -90, near: 40, far: 420 });
      keyLight.shadow.bias = -0.0005;
      keyLight.shadow.normalBias = 0.6;
      keyLight.shadow.radius = 5;
      renderer.shadowMap.type = THREE.PCFShadowMap;
      scene.add(keyLight);
      const fill = new THREE.DirectionalLight(0xdfe8ff, 0.16);
      fill.position.set(-110, -20, 60);
      scene.add(fill);
      const rim = new THREE.DirectionalLight(0xffffff, 0.14);
      rim.position.set(-30, 130, 90);
      scene.add(rim);
      group = new THREE.Group();
      scene.add(group);
      buildPlate();
      bindControls(canvas);
      window.addEventListener("resize", draw);
      if (window.ResizeObserver) new ResizeObserver(draw).observe(canvas);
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
          // 1:1 finger tracking: rotate now, not via damped goal,
          // so the grabbed point stays under the finger. No inertia.
          const step = 0.0055;
          goal.theta -= dx * step; cam.theta = goal.theta;
          goal.phi += dy * step; cam.phi = goal.phi; // unlimited 360+
        }
      } else if (pointers.size === 2) {
        const pts = [...pointers.values()];
        const d = Math.hypot(pts[0].x - pts[1].x, pts[0].y - pts[1].y);
        const mid = { x: (pts[0].x + pts[1].x) / 2, y: (pts[0].y + pts[1].y) / 2 };
        if (lastPinch > 0) goal.dist = clampDist(goal.dist * lastPinch / Math.max(d, 1));
        lastPinch = d; lastMid = mid;
      }
      kick();
    });
    const up = (e) => {
      pointers.delete(e.pointerId);
      if (pointers.size < 2) { lastPinch = 0; lastMid = null; }
      if (!pointers.size) {
        canvas.style.cursor = "grab";
        // no inertia: rotation stops exactly where the finger stops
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
  function clampDist(d) { return Math.min(Math.max(fitDist * 2.2, 260), Math.max(fitDist * 0.45, 70, Math.min(d, 700))); }
  // Camera basis for any theta/phi (no limits, so the view can go
  // fully over the top and underneath). up is the continuous tangent
  // toward decreasing phi, so passing a pole never flips the image.
  function camBasis(theta, phi) {
    const dir = new THREE.Vector3(
      Math.sin(phi) * Math.cos(theta),
      -Math.sin(phi) * Math.sin(theta),
      Math.cos(phi));
    const up = new THREE.Vector3(
      -Math.cos(phi) * Math.cos(theta),
      Math.cos(phi) * Math.sin(theta),
      Math.sin(phi));
    const right = new THREE.Vector3().crossVectors(dir.clone().negate(), up).normalize();
    return { dir, up, right };
  }
  function pan(dx, dy) {
    const s = goal.dist / 620;
    const { up, right } = camBasis(goal.theta, goal.phi);
    goalTarget.addScaledVector(right, -dx * s);
    goalTarget.addScaledVector(up, dy * s);
    goalTarget.x = Math.max(-45, Math.min(45, goalTarget.x));
    goalTarget.y = Math.max(-45, Math.min(45, goalTarget.y));
    goalTarget.z = Math.max(-20, Math.min(60, goalTarget.z));
  }

  // ---- build plate: textured top, darker edge, fine grid ----
  function plateTexture() {
    const c = document.createElement("canvas");
    c.width = c.height = 1024;
    const x = c.getContext("2d");
    x.fillStyle = "#a9afb8"; x.fillRect(0, 0, 1024, 1024);
    for (let i = 0; i < 30000; i++) {
      const g = 150 + Math.random() * 42;
      x.fillStyle = "rgb(" + g + "," + (g + 4) + "," + (g + 11) + ")";
      x.fillRect(Math.random() * 1024, Math.random() * 1024, 1.8, 1.8);
    }
    const step = 1024 * 10 / (plateSize || 256);
    for (let i = 0, n = 0; i <= 1024; i += step, n++) {
      x.strokeStyle = n % 5 ? "rgba(255,255,255,0.28)" : "rgba(255,255,255,0.6)";
      x.lineWidth = n % 5 ? 1 : 2;
      x.beginPath(); x.moveTo(i, 0); x.lineTo(i, 1024); x.stroke();
      x.beginPath(); x.moveTo(0, 1024 - i); x.lineTo(1024, 1024 - i); x.stroke();
    }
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
    const edge = new THREE.MeshStandardMaterial({ color: 0x5b626d, roughness: 0.55, metalness: 0.35 });
    const top = new THREE.MeshStandardMaterial({ map: plateTexture(), roughness: 0.92, metalness: 0.0 });
    const plate = new THREE.Mesh(
      new THREE.BoxGeometry(size, size, thick),
      [edge, edge, edge, edge, top, edge]);
    plate.position.z = -thick / 2;
    plate.receiveShadow = true;
    plateGroup.add(plate);
    // soft contact shadow blob under the model (in addition to shadow map)
    const sc = document.createElement("canvas"); sc.width = sc.height = 256;
    const sx = sc.getContext("2d");
    sx.filter = "blur(16px)";
    sx.fillStyle = "rgba(14,18,28,0.5)";
    sx.beginPath();
    sx.moveTo(90, 40); sx.arcTo(216, 40, 216, 216, 50); sx.arcTo(216, 216, 40, 216, 50);
    sx.arcTo(40, 216, 40, 40, 50); sx.arcTo(40, 40, 216, 40, 50); sx.fill();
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
    group.traverse((m) => {
      if (!m.material) return;
      m.material.clippingPlanes = plane;
      m.material.side = THREE.DoubleSide; // solid from every angle, incl. top/bottom
      m.material.needsUpdate = true;
    });
  }
  function setExtraObjects(objects) { extraObjects = objects || []; }

  function materialFor(obj) {
    const name = obj.name || "";
    const isMetal = name === "mx_pins";
    const col = new THREE.Color(obj.color);
    if (col.convertSRGBToLinear) col.convertSRGBToLinear();
    return new THREE.MeshStandardMaterial({
      color: col,
      roughness: isMetal ? 0.32 : name.indexOf("mx_") === 0 ? 0.42 : 0.55,
      metalness: isMetal ? 0.85 : 0.0,
      side: THREE.DoubleSide, // never a hollow shell from above/below
    });
  }
  // smooth shading on curved walls, crisp edges above 35 degrees
  function creasedGeometry(triangles) {
    const pos = [], faces = [], around = new Map();
    const key = (p) => Math.round(p[0] * 500) + "," + Math.round(p[1] * 500) + "," + Math.round(p[2] * 500);
    for (const t of triangles) {
      const [a, b, c] = t.map((p) => new THREE.Vector3(p[0], p[1], p[2]));
      const n = b.sub(a).cross(c.sub(a));
      const face = { t, n, u: n.clone().normalize() };
      faces.push(face);
      for (const p of t) {
        const k = key(p);
        if (!around.has(k)) around.set(k, []);
        around.get(k).push(face);
      }
    }
    const nor = [], sum = new THREE.Vector3();
    for (const f of faces) for (const p of f.t) {
      sum.set(0, 0, 0);
      for (const g of around.get(key(p))) if (g.u.dot(f.u) > 0.82) sum.add(g.n);
      sum.normalize();
      pos.push(p[0], p[1], p[2]);
      nor.push(sum.x, sum.y, sum.z);
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
    geo.setAttribute("normal", new THREE.Float32BufferAttribute(nor, 3));
    return geo;
  }

  function setModel(objects, fitMm, layout) {
    if (!ready) return;
    while (group.children.length) {
      const child = group.children[group.children.length - 1];
      group.remove(child);
      disposeObject(child);
    }
    group.position.set(0, 0, 0);
    for (const obj of [...objects, ...extraObjects]) {
      if (!obj.triangles.length) continue;
      const mesh = new THREE.Mesh(creasedGeometry(obj.triangles), materialFor(obj));
      mesh.userData.group = obj.group || "";
      mesh.frustumCulled = false;
      mesh.castShadow = true;
      mesh.receiveShadow = true;
      group.add(mesh);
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
      homeTarget = new THREE.Vector3(center.x, center.y, Math.max(4, box.min.z + size.z * 0.42));
      if (!lastRadius || (layout && lastLayout && layout !== lastLayout))
        goalTarget.copy(homeTarget);
      const radius = Math.max(size.x, size.y, size.z * 1.25) / 2 || (fitMm || 48) / 2;
      const vFov = camera.fov * Math.PI / 180;
      const hFov = 2 * Math.atan(Math.tan(vFov / 2) * Math.max(camera.aspect || 1, 0.6));
      // frame model plus a generous slice of plate around it
      fitDist = clampDist(radius / Math.sin(Math.min(vFov, hFov) / 2) * 1.28);
      if (!lastRadius) goal.dist = fitDist;
      goal.dist = clampDist(goal.dist);
      lastRadius = radius;
      if (shadowPlane) {
        shadowPlane.scale.set(size.x * 1.45 / 90, size.y * 1.45 / 90, 1);
        shadowPlane.position.x = center.x; shadowPlane.position.y = center.y;
      }
    } else if (fitMm) { fitDist = clampDist(fitMm * 2.6); goal.dist = fitDist; }
    applyCut();
    capAnim = null; capOffset = 0;
    if (layout) lastLayout = layout;
    applyCapOffset();
    kick();
  }
  function applyCapOffset() {
    if (!group) return;
    group.children.forEach((m) => {
      if (m.userData.group === "cap") m.position.z = capOffset;
    });
  }
  // Press the cap down like a real MX switch (about 3.4 mm travel) and
  // let it spring back. Returns false when there is no cap to press.
  function pressCap() {
    if (!ready || !group) return false;
    const hasCap = group.children.some((m) => m.userData.group === "cap");
    if (!hasCap) return false;
    capAnim = { press: true, start: performance.now(), dur: 340 };
    kick();
    return true;
  }
  function snapshot() {
    if (!ready) return null;
    render();
    try { return renderer.domElement.toDataURL("image/png"); }
    catch (e) { return null; }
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
    if (capAnim) {
      const t = Math.min(1, (performance.now() - capAnim.start) / capAnim.dur);
      if (capAnim.press) {
        // fast down, click at the bottom, spring back up
        capOffset = t < 0.35 ? -3.4 * (t / 0.35)
          : -3.4 * Math.cos((t - 0.35) / 0.65 * Math.PI / 2);
      } else {
        const e = 1 - Math.pow(1 - t, 3);
        capOffset = capAnim.from + (capAnim.to - capAnim.from) * e;
      }
      applyCapOffset();
      if (t >= 1) { capOffset = capAnim.press ? 0 : capAnim.to; capAnim = null; applyCapOffset(); }
      else moving = true;
    }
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
    const basis = camBasis(cam.theta, cam.phi);
    camera.position.copy(target).addScaledVector(basis.dir, cam.dist);
    camera.up.copy(basis.up);
    camera.lookAt(target);
    // From underneath, the build plate would hide the model: hide it
    // once the camera is below the plate plane (it is edge-on then,
    // so nothing visibly pops).
    if (plateGroup) plateGroup.visible = camera.position.z > 0;
    renderer.render(scene, camera);
  }

  function resetView() {
    // Nearest equivalent home angles, so reset does not spin back
    // through every turn the user made.
    const turn = Math.PI * 2;
    goal.theta = HOME.theta + turn * Math.round((goal.theta - HOME.theta) / turn);
    goal.phi = HOME.phi + turn * Math.round((goal.phi - HOME.phi) / turn);
    goal.dist = fitDist;
    if (homeTarget) goalTarget.copy(homeTarget);
    kick();
  }

  window.Preview3D = { init, setModel, draw, resetView, setPlate, setCut, setExtraObjects, pressCap, snapshot, isReady: () => ready, hasFailed: () => failed, lastError: () => lastError };
})();
