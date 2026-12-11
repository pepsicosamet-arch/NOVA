/* NOVA 3D — Samet Şahin
   Yapay zekânın ürettiği model tarifini (parçalar: kutu, küre, silindir…) three.js ile çizer,
   fareyle / parmakla döndürülür, GLB · OBJ · STL olarak dışa aktarılır.
   Masaüstü ve Android aynı dosyayı kullanır. */
import * as THREE from "three";
import { OrbitControls } from "./vendor/three/OrbitControls.js";
import { GLTFExporter } from "./vendor/three/GLTFExporter.js";
import { OBJExporter } from "./vendor/three/OBJExporter.js";
import { STLExporter } from "./vendor/three/STLExporter.js";

const DEG = Math.PI / 180;
const num = (v, d) => (typeof v === "number" && isFinite(v) ? v : d);

function geometry(p) {
  const d = (p.dims || []).map(x => Math.max(0.001, Math.abs(num(x, 0.5))));
  switch (p.shape) {
    case "sphere": return new THREE.SphereGeometry(d[0] ?? 0.5, 40, 24);
    case "ellipsoid": { const g = new THREE.SphereGeometry(1, 40, 24); g.scale(d[0] ?? 0.5, d[1] ?? d[0] ?? 0.5, d[2] ?? d[0] ?? 0.5); return g; }
    case "cylinder": return new THREE.CylinderGeometry(d[0] ?? 0.5, d[1] ?? d[0] ?? 0.5, d[2] ?? 1, 40);
    case "cone": return new THREE.ConeGeometry(d[0] ?? 0.5, d[1] ?? 1, 40);
    case "torus": return new THREE.TorusGeometry(d[0] ?? 0.5, d[1] ?? 0.15, 20, 56);
    case "capsule": return new THREE.CapsuleGeometry(d[0] ?? 0.3, d[1] ?? 1, 10, 20);
    case "prism": return new THREE.CylinderGeometry(d[0] ?? 0.5, d[0] ?? 0.5, d[1] ?? 1, Math.max(3, Math.min(12, Math.round(d[2] ?? 6))));
    default: return new THREE.BoxGeometry(d[0] ?? 1, d[1] ?? d[0] ?? 1, d[2] ?? d[0] ?? 1);
  }
}

export function buildModel(spec) {
  const group = new THREE.Group();
  group.name = (spec && spec.name) || "NOVA modeli";
  const mats = {};
  (spec.parts || []).forEach((p, i) => {
    const key = [p.color, p.metal, p.rough, p.glow].join("|");
    if (!mats[key]) {
      const c = new THREE.Color(p.color || "#9aa4b8");
      mats[key] = new THREE.MeshStandardMaterial({
        color: c, metalness: num(p.metal, 0.1), roughness: num(p.rough, 0.6),
        emissive: p.glow ? c : new THREE.Color(0), emissiveIntensity: p.glow ? 1.2 : 0,
      });
    }
    const mesh = new THREE.Mesh(geometry(p), mats[key]);
    mesh.name = `${p.shape}_${i + 1}`;
    const pos = p.pos || [0, 0, 0], rot = p.rot || [0, 0, 0];
    mesh.position.set(num(pos[0], 0), num(pos[1], 0), num(pos[2], 0));
    mesh.rotation.set(num(rot[0], 0) * DEG, num(rot[1], 0) * DEG, num(rot[2], 0) * DEG);
    mesh.castShadow = true; mesh.receiveShadow = true;
    group.add(mesh);
  });
  // Zemine oturt ve ortala
  const box = new THREE.Box3().setFromObject(group);
  if (!box.isEmpty()) {
    const c = box.getCenter(new THREE.Vector3());
    group.position.set(-c.x, -box.min.y, -c.z);
  }
  const wrap = new THREE.Group(); wrap.name = group.name; wrap.add(group);
  return wrap;
}

export function createViewer(container, { background = null, accent = "#46a0ff" } = {}) {
  const renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true, preserveDrawingBuffer: true });
  renderer.setPixelRatio(Math.min(2, window.devicePixelRatio || 1));
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFSoftShadowMap;
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  container.appendChild(renderer.domElement);

  const scene = new THREE.Scene();
  if (background) scene.background = new THREE.Color(background);
  const camera = new THREE.PerspectiveCamera(40, 1, 0.01, 2000);
  camera.position.set(4, 3, 5);

  scene.add(new THREE.HemisphereLight(0xdfe8ff, 0x1a1f2e, 1.1));
  const sun = new THREE.DirectionalLight(0xffffff, 2.2);
  sun.position.set(5, 9, 6); sun.castShadow = true;
  sun.shadow.mapSize.set(2048, 2048);
  scene.add(sun, sun.target);
  const rim = new THREE.DirectionalLight(new THREE.Color(accent), 0.9); rim.position.set(-6, 4, -6); scene.add(rim);

  const ground = new THREE.Mesh(new THREE.CircleGeometry(1, 64), new THREE.ShadowMaterial({ opacity: 0.35 }));
  ground.rotation.x = -Math.PI / 2; ground.receiveShadow = true; scene.add(ground);
  const grid = new THREE.GridHelper(1, 20, new THREE.Color(accent), 0x2a3346);
  grid.material.transparent = true; grid.material.opacity = 0.35; scene.add(grid);

  const controls = new OrbitControls(camera, renderer.domElement);
  controls.enableDamping = true; controls.autoRotate = true; controls.autoRotateSpeed = 1.2;

  let model = null, raf = 0, alive = true;
  function fit() {
    if (!model) return;
    const box = new THREE.Box3().setFromObject(model);
    const size = box.getSize(new THREE.Vector3()), center = box.getCenter(new THREE.Vector3());
    const r = Math.max(size.x, size.y, size.z) || 1;
    const s = r * 3;
    ground.scale.setScalar(s); grid.scale.setScalar(s);
    const dist = r / Math.tan(camera.fov * DEG / 2) * 0.62;
    camera.position.copy(center).add(new THREE.Vector3(0.75, 0.55, 1).normalize().multiplyScalar(dist));
    camera.near = r / 100; camera.far = r * 100; camera.updateProjectionMatrix();
    controls.target.copy(center); controls.update();
    sun.position.set(center.x + r * 2, r * 4, center.z + r * 2.4); sun.target.position.copy(center);
    const sc = sun.shadow.camera; sc.left = sc.bottom = -r * 2; sc.right = sc.top = r * 2; sc.near = 0.01; sc.far = r * 12; sc.updateProjectionMatrix();
  }
  function resize() {
    const w = container.clientWidth || 1, h = container.clientHeight || 1;
    renderer.setSize(w, h, false); renderer.domElement.style.width = "100%"; renderer.domElement.style.height = "100%";
    camera.aspect = w / h; camera.updateProjectionMatrix();
  }
  function loop() { if (!alive) return; raf = requestAnimationFrame(loop); controls.update(); renderer.render(scene, camera); }
  const ro = new ResizeObserver(resize); ro.observe(container); resize(); loop();

  function dispose(obj) {
    obj.traverse(o => { if (o.geometry) o.geometry.dispose(); if (o.material) o.material.dispose(); });
  }
  return {
    show(spec) {
      if (model) { scene.remove(model); dispose(model); }
      model = buildModel(spec); scene.add(model); fit();
      return model;
    },
    clear() { if (model) { scene.remove(model); dispose(model); model = null; } },
    setAutoRotate(on) { controls.autoRotate = !!on; return controls.autoRotate; },
    get autoRotate() { return controls.autoRotate; },
    reset: fit,
    resize,
    snapshot() { renderer.render(scene, camera); return renderer.domElement.toDataURL("image/png"); },
    /* Dışa aktar: { name, ext, mime, b64 } */
    async export(fmt = "glb") {
      if (!model) throw new Error("Önce bir model oluştur.");
      const name = model.name || "model";
      const toB64 = buf => { const u = new Uint8Array(buf); let s = ""; for (let i = 0; i < u.length; i += 0x8000) s += String.fromCharCode.apply(null, u.subarray(i, i + 0x8000)); return btoa(s); };
      if (fmt === "obj") {
        const txt = new OBJExporter().parse(model);
        return { name, ext: "obj", mime: "text/plain", b64: toB64(new TextEncoder().encode(txt)) };
      }
      if (fmt === "stl") {
        const dv = new STLExporter().parse(model, { binary: true });
        return { name, ext: "stl", mime: "model/stl", b64: toB64(dv.buffer) };
      }
      const glb = await new Promise((res, rej) => new GLTFExporter().parse(model, res, rej, { binary: true }));
      return { name, ext: "glb", mime: "model/gltf-binary", b64: toB64(glb) };
    },
    destroy() { alive = false; cancelAnimationFrame(raf); ro.disconnect(); controls.dispose(); renderer.dispose(); renderer.domElement.remove(); },
  };
}

window.Nova3D = { createViewer, buildModel };
window.dispatchEvent(new Event("nova3d-ready"));
