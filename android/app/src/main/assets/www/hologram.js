/* NOVA Hologram — Samet Şahin
   Hologram görünümlü sahne: NOVA çekirdeği, 3D model ya da saat.
   İki mod:
   - "single": tek görünüm, fareyle / parmakla döndürülür
   - "pyramid": 4 yönlü piramit hologramı. Ekranın ortasına, dar ucu aşağıda duran şeffaf bir piramit
     konduğunda görüntü havada süzülüyormuş gibi görünür (Pepper's ghost).
   Masaüstü ve Android aynı dosyayı kullanır. */
import * as THREE from "three";
import { OrbitControls } from "./vendor/three/OrbitControls.js";
import { buildModel } from "./nova3d.js";

const STATE_COLORS = { idle: "#36d6ff", listening: "#36ffb4", thinking: "#b47cff", speaking: "#36d6ff", sleeping: "#2a6a8a" };

function holoMaterial(color, strength = 1) {
  return new THREE.ShaderMaterial({
    uniforms: { uColor: { value: new THREE.Color(color) }, uTime: { value: 0 }, uStrength: { value: strength } },
    vertexShader: `
      varying vec3 vN; varying vec3 vV; varying vec3 vW;
      void main() {
        vec4 mv = modelViewMatrix * vec4(position, 1.0);
        vN = normalize(normalMatrix * normal); vV = -mv.xyz; vW = (modelMatrix * vec4(position, 1.0)).xyz;
        gl_Position = projectionMatrix * mv;
      }`,
    fragmentShader: `
      uniform vec3 uColor; uniform float uTime; uniform float uStrength;
      varying vec3 vN; varying vec3 vV; varying vec3 vW;
      void main() {
        float fres = pow(1.0 - abs(dot(normalize(vN), normalize(vV))), 2.2);
        float scan = 0.65 + 0.35 * sin(vW.y * 60.0 - uTime * 4.0);
        float flick = 0.92 + 0.08 * sin(uTime * 23.0) * sin(uTime * 7.0);
        float a = (0.12 + fres * 0.95) * scan * flick * uStrength;
        gl_FragColor = vec4(uColor * (0.35 + fres * 1.6), clamp(a, 0.0, 1.0));
      }`,
    transparent: true, depthWrite: false, side: THREE.DoubleSide, blending: THREE.AdditiveBlending,
  });
}

function holoize(obj, color, mats) {
  obj.traverse(o => {
    if (!o.isMesh) return;
    const m = holoMaterial(color); mats.push(m);
    o.material = m; o.castShadow = o.receiveShadow = false;
    const edges = new THREE.LineSegments(new THREE.EdgesGeometry(o.geometry, 28),
      new THREE.LineBasicMaterial({ color, transparent: true, opacity: 0.55, blending: THREE.AdditiveBlending, depthWrite: false }));
    o.add(edges);
  });
  return obj;
}

function textTexture(lines, color) {
  const c = document.createElement("canvas"); c.width = 1024; c.height = 512;
  const ctx = c.getContext("2d");
  ctx.clearRect(0, 0, c.width, c.height);
  ctx.textAlign = "center"; ctx.textBaseline = "middle"; ctx.shadowColor = color; ctx.shadowBlur = 24;
  ctx.fillStyle = color;
  const [a, b, d] = lines;
  ctx.font = '700 230px "Inter","Segoe UI",Roboto,sans-serif'; ctx.fillText(a || "", 512, 190);
  ctx.font = '500 64px "Inter","Segoe UI",Roboto,sans-serif'; ctx.fillText(b || "", 512, 360);
  ctx.font = '500 52px "Inter","Segoe UI",Roboto,sans-serif'; ctx.globalAlpha = .8; ctx.fillText(d || "", 512, 440);
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

export function createHologram(container, opts = {}) {
  const renderer = new THREE.WebGLRenderer({ antialias: true, alpha: false, preserveDrawingBuffer: true });
  renderer.setPixelRatio(Math.min(2, window.devicePixelRatio || 1));
  renderer.setClearColor(0x000000, 1);
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  container.appendChild(renderer.domElement);

  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(38, 1, 0.01, 200);
  const controls = new OrbitControls(camera, renderer.domElement);
  controls.enableDamping = true; controls.enablePan = false;

  let color = opts.color || STATE_COLORS.idle, state = "idle";
  let mode = opts.mode || "single", content = "core", mirror = false, sameView = false, spin = true;
  const mats = [];
  let root = new THREE.Group(); scene.add(root);
  let radius = 1, height = 1.4;

  // zemin halkası ve ışık sütunu (projektör hissi)
  const base = new THREE.Group(); scene.add(base);
  function buildBase(r) {
    base.clear();
    for (let i = 0; i < 3; i++) {
      const ring = new THREE.Mesh(new THREE.RingGeometry(r * (0.9 + i * 0.18), r * (0.92 + i * 0.18), 96),
        new THREE.MeshBasicMaterial({ color, transparent: true, opacity: 0.5 - i * 0.13, side: THREE.DoubleSide, blending: THREE.AdditiveBlending, depthWrite: false }));
      ring.rotation.x = -Math.PI / 2; ring.position.y = 0.002; base.add(ring);
    }
    const beam = new THREE.Mesh(new THREE.CylinderGeometry(r * 0.95, r * 1.1, r * 2.6, 48, 1, true), holoMaterial(color, 0.06));
    mats.push(beam.material); beam.position.y = r * 1.3; beam.name = "beam"; base.add(beam);
  }

  // ---------- içerikler ----------
  function makeCore() {
    const g = new THREE.Group();
    const ico = new THREE.Mesh(new THREE.IcosahedronGeometry(0.55, 1), holoMaterial(color)); mats.push(ico.material);
    ico.add(new THREE.LineSegments(new THREE.WireframeGeometry(ico.geometry), new THREE.LineBasicMaterial({ color, transparent: true, opacity: 0.45, blending: THREE.AdditiveBlending, depthWrite: false })));
    const inner = new THREE.Mesh(new THREE.SphereGeometry(0.22, 32, 16), new THREE.MeshBasicMaterial({ color, transparent: true, opacity: 0.9, blending: THREE.AdditiveBlending }));
    g.add(ico, inner);
    const rings = [];
    [[0.85, 0.012, 1.2, 0], [1.0, 0.008, 0.5, 1.1], [1.15, 0.006, 1.7, 2.2]].forEach(([r, t, tilt, ph]) => {
      const ring = new THREE.Mesh(new THREE.TorusGeometry(r, t, 8, 128), new THREE.MeshBasicMaterial({ color, transparent: true, opacity: 0.75, blending: THREE.AdditiveBlending, depthWrite: false }));
      ring.rotation.set(tilt, ph, 0); ring.userData.speed = 0.3 + ph * 0.2; g.add(ring); rings.push(ring);
    });
    const N = 400, pos = new Float32Array(N * 3);
    for (let i = 0; i < N; i++) { const r = 0.7 + Math.random() * 0.7, a = Math.random() * Math.PI * 2, y = (Math.random() - 0.5) * 1.2; pos[i * 3] = Math.cos(a) * r; pos[i * 3 + 1] = y; pos[i * 3 + 2] = Math.sin(a) * r; }
    const pg = new THREE.BufferGeometry(); pg.setAttribute("position", new THREE.BufferAttribute(pos, 3));
    const pts = new THREE.Points(pg, new THREE.PointsMaterial({ color, size: 0.018, transparent: true, opacity: 0.8, blending: THREE.AdditiveBlending, depthWrite: false }));
    g.add(pts);
    g.position.y = 1.25;
    g.userData = { ico, inner, rings, pts };
    return g;
  }
  function makeModel(spec) {
    const m = buildModel(spec); holoize(m, color, mats);
    const box = new THREE.Box3().setFromObject(m), size = box.getSize(new THREE.Vector3());
    const s = 2.2 / Math.max(size.x, size.y, size.z, 0.001);
    m.scale.setScalar(s); m.position.y = 0.05;
    return m;
  }
  let infoLines = ["", "", ""];
  function makeClock() {
    const g = new THREE.Group();
    const mat = new THREE.MeshBasicMaterial({ map: textTexture(infoLines, color), transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide });
    const plane = new THREE.Mesh(new THREE.PlaneGeometry(2.4, 1.2), mat); plane.position.y = 1.0;
    g.add(plane); g.userData = { plane };
    return g;
  }

  let spec = null;
  function rebuild() {
    scene.remove(root);
    root.traverse(o => { if (o.geometry) o.geometry.dispose(); if (o.material && o.material.map) o.material.map.dispose(); });
    mats.length = 0;
    root = content === "model" && spec ? makeModel(spec) : content === "clock" ? makeClock() : makeCore();
    scene.add(root);
    const box = new THREE.Box3().setFromObject(root), size = box.getSize(new THREE.Vector3());
    radius = Math.max(size.x, size.z, 1.4) / 2;
    buildBase(radius);
    const h = height = Math.max(size.y, 1.4);
    controls.target.set(0, h / 2, 0);
    const span = Math.max(radius * 2, h) * 1.25;
    camera.position.set(0, h * 0.75, span / (2 * Math.tan(camera.fov * Math.PI / 360)) + radius);
    controls.update();
  }

  // ---------- piramit için 4 görünüm ----------
  const rts = [0, 1, 2, 3].map(() => new THREE.WebGLRenderTarget(512, 512, { samples: 4 }));
  const comp = new THREE.Scene(), ortho = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 10);
  const quads = rts.map(rt => { const q = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), new THREE.MeshBasicMaterial({ map: rt.texture })); comp.add(q); return q; });
  const pcam = new THREE.PerspectiveCamera(32, 1, 0.01, 200);
  function layout(w, h) {
    ortho.left = -w / 2; ortho.right = w / 2; ortho.top = h / 2; ortho.bottom = -h / 2; ortho.position.z = 5; ortho.updateProjectionMatrix();
    const s = Math.min(w, h) / 3;
    // Görüntülerin "üstü" dışa bakar (dar ucu ekranda duran piramit için)
    const spots = [[0, -s, Math.PI], [s, 0, Math.PI / 2], [0, s, 0], [-s, 0, -Math.PI / 2]];
    quads.forEach((q, i) => { q.scale.set(s * (mirror ? -1 : 1), s, 1); q.position.set(spots[i][0], spots[i][1], 0); q.rotation.z = spots[i][2]; });
    const px = Math.min(1024, Math.round(s * renderer.getPixelRatio()));
    rts.forEach(rt => rt.setSize(px, px));
  }

  let W = 1, H = 1;
  function resize() {
    W = container.clientWidth || 1; H = container.clientHeight || 1;
    renderer.setSize(W, H, false); renderer.domElement.style.width = "100%"; renderer.domElement.style.height = "100%";
    camera.aspect = W / H; camera.updateProjectionMatrix();
    layout(W, H);
  }

  const clock = new THREE.Clock();
  let raf = 0, alive = true, angle = 0;
  function animate() {
    if (!alive) return;
    raf = requestAnimationFrame(animate);
    const dt = Math.min(clock.getDelta(), 0.05), t = clock.elapsedTime;
    mats.forEach(m => { if (m.uniforms) m.uniforms.uTime.value = t; });
    const fast = state === "thinking" ? 2.6 : state === "speaking" ? 1.6 : 1;
    if (spin) angle += dt * 0.35 * fast;
    if (root.userData.ico) {
      const u = root.userData;
      u.ico.rotation.y += dt * 0.5 * fast; u.ico.rotation.x += dt * 0.2 * fast;
      u.rings.forEach(r => { r.rotation.z += dt * r.userData.speed * fast; });
      u.pts.rotation.y -= dt * 0.15 * fast;
      const pulse = state === "speaking" ? 1 + 0.12 * Math.abs(Math.sin(t * 9)) : state === "listening" ? 1 + 0.05 * Math.sin(t * 4) : 1 + 0.02 * Math.sin(t * 2);
      u.inner.scale.setScalar(pulse); u.ico.scale.setScalar(0.96 + (pulse - 1) * 0.6 + 0.04);
    } else root.rotation.y = angle;
    if (root.userData.plane) root.rotation.y = 0;

    if (mode === "single") {
      const beam = base.getObjectByName("beam"); if (beam) beam.visible = true;
      controls.update();
      renderer.setRenderTarget(null); renderer.render(scene, camera);
      return;
    }
    // piramit: 4 açıdan çiz, ortada birleştir
    const h = controls.target.y, dist = Math.max(radius * 2, height) * 0.95 / (2 * Math.tan(pcam.fov * Math.PI / 360)) + radius;
    const beam = base.getObjectByName("beam"); if (beam) beam.visible = false;
    for (let i = 0; i < 4; i++) {
      const a = (sameView || root.userData.plane ? 0 : i * Math.PI / 2) + (root.userData.ico ? angle : 0);
      pcam.position.set(Math.sin(a) * dist, h + 0.2, Math.cos(a) * dist); pcam.lookAt(0, h, 0);
      pcam.aspect = 1; pcam.updateProjectionMatrix();
      renderer.setRenderTarget(rts[i]); renderer.render(scene, pcam);
    }
    renderer.setRenderTarget(null); renderer.render(comp, ortho);
  }

  function setColor(c) {
    color = c;
    mats.forEach(m => { if (m.uniforms) m.uniforms.uColor.value.set(c); });
    scene.traverse(o => { if (o.material && !o.material.uniforms && o.material.color && o !== root.userData.plane) o.material.color.set(c); });
    if (root.userData.plane) { root.userData.plane.material.map.dispose(); root.userData.plane.material.map = textTexture(infoLines, c); }
  }

  const ro = new ResizeObserver(resize); ro.observe(container);
  rebuild(); resize(); animate();

  return {
    setMode(m) { mode = m === "pyramid" ? "pyramid" : "single"; controls.enabled = mode === "single"; layout(W, H); return mode; },
    get mode() { return mode; },
    setContent(c, s) { if (c === "model") { if (!s) return false; spec = s; } content = c; rebuild(); return true; },
    get content() { return content; },
    setInfo(lines) { infoLines = lines; if (root.userData.plane) { root.userData.plane.material.map.dispose(); root.userData.plane.material.map = textTexture(lines, color); } },
    setState(s) { state = s || "idle"; if (!opts.fixedColor) setColor(STATE_COLORS[state] || STATE_COLORS.idle); },
    setColor(c) { opts.fixedColor = true; setColor(c); },
    setMirror(on) { mirror = !!on; layout(W, H); return mirror; },
    get mirror() { return mirror; },
    setSameView(on) { sameView = !!on; return sameView; },
    setSpin(on) { spin = !!on; return spin; },
    resize,
    snapshot() { return renderer.domElement.toDataURL("image/png"); },
    destroy() { alive = false; cancelAnimationFrame(raf); ro.disconnect(); controls.dispose(); rts.forEach(r => r.dispose()); renderer.dispose(); renderer.domElement.remove(); },
  };
}

window.NovaHolo = { createHologram, STATE_COLORS };
window.dispatchEvent(new Event("novaholo-ready"));
