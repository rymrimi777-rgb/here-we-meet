import * as THREE from "/vendor/three/build/three.module.js";

function makeFaceTexture(num) {
  const c = document.createElement("canvas");
  c.width = 256;
  c.height = 256;
  const ctx = c.getContext("2d");

  ctx.fillStyle = "#fff8fb";
  ctx.fillRect(0, 0, 256, 256);

  ctx.strokeStyle = "#f2b8cf";
  ctx.lineWidth = 14;
  ctx.strokeRect(10, 10, 236, 236);

  const pips = {
    1: [[128, 128]],
    2: [[74, 74], [182, 182]],
    3: [[74, 74], [128, 128], [182, 182]],
    4: [[74, 74], [182, 74], [74, 182], [182, 182]],
    5: [[74, 74], [182, 74], [128, 128], [74, 182], [182, 182]],
    6: [[74, 68], [182, 68], [74, 128], [182, 128], [74, 188], [182, 188]]
  };

  ctx.fillStyle = num === 1 ? "#e04f84" : "#3a5f8a";
  for (const [x, y] of pips[num] || pips[1]) {
    ctx.beginPath();
    ctx.arc(x, y, num === 1 ? 26 : 19, 0, Math.PI * 2);
    ctx.fill();
  }

  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

// BoxGeometry face order: +X(right=3), -X(left=4), +Y(top=1), -Y(bottom=6), +Z(front=2), -Z(back=5)
const TARGET_ROTATIONS = {
  1: [0, 0, 0],
  2: [-Math.PI / 2, 0, 0],
  3: [0, 0, Math.PI / 2],
  4: [0, 0, -Math.PI / 2],
  5: [Math.PI / 2, 0, 0],
  6: [Math.PI, 0, 0]
};

export function mount3DDice(container) {
  if (!container) return { rollTo: () => Promise.resolve(), dispose: () => {} };
  let disposed = false;
  let rafId = 0;

  const w = container.clientWidth || 110;
  const h = container.clientHeight || 110;

  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(36, w / h, 0.1, 30);
  camera.position.set(0, 2.2, 2.7);
  camera.lookAt(0, 0, 0);

  const renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
  renderer.setSize(w, h);
  renderer.shadowMap.enabled = true;
  container.innerHTML = "";
  container.appendChild(renderer.domElement);

  const amb = new THREE.AmbientLight(0xffffff, 1.25);
  const dir = new THREE.DirectionalLight(0xfff5f9, 1.1);
  dir.position.set(2, 5, 3);
  dir.castShadow = true;
  scene.add(amb, dir);

  const faceOrder = [3, 4, 1, 6, 2, 5];
  const materials = faceOrder.map((n) => new THREE.MeshStandardMaterial({
    map: makeFaceTexture(n),
    roughness: 0.35,
    metalness: 0.05
  }));
  const geo = new THREE.BoxGeometry(1.15, 1.15, 1.15);
  const cube = new THREE.Mesh(geo, materials);
  cube.castShadow = true;
  scene.add(cube);

  const shadowPlane = new THREE.Mesh(
    new THREE.PlaneGeometry(4, 4),
    new THREE.ShadowMaterial({ opacity: 0.16 })
  );
  shadowPlane.rotation.x = -Math.PI / 2;
  shadowPlane.position.y = -0.82;
  shadowPlane.receiveShadow = true;
  scene.add(shadowPlane);

  let anim = null;

  const tick = () => {
    if (disposed) return;
    rafId = requestAnimationFrame(tick);
    if (anim) {
      const elapsed = performance.now() - anim.t0;
      const p = Math.min(1, elapsed / anim.dur);
      const ease = 1 - Math.pow(1 - p, 3);
      cube.rotation.x = anim.sx + (anim.tx - anim.sx) * ease;
      cube.rotation.y = anim.sy + (anim.ty - anim.sy) * ease;
      cube.rotation.z = anim.sz + (anim.tz - anim.sz) * ease;
      cube.position.y = Math.sin(p * Math.PI) * 0.55;
      if (p >= 1) {
        const done = anim.resolve;
        anim = null;
        cube.position.y = 0;
        done();
      }
    }
    renderer.render(scene, camera);
  };
  tick();

  return {
    rollTo(value) {
      const v = Math.max(1, Math.min(6, Number(value) || 1));
      const [rx, ry, rz] = TARGET_ROTATIONS[v];
      return new Promise((resolve) => {
        anim = {
          t0: performance.now(),
          dur: 650,
          sx: cube.rotation.x,
          sy: cube.rotation.y,
          sz: cube.rotation.z,
          tx: rx + Math.PI * 2 * (1 + Math.floor(Math.random() * 2)),
          ty: ry + Math.PI * 2 * (1 + Math.floor(Math.random() * 2)),
          sz_unused: 0,
          tz: rz,
          resolve
        };
      });
    },
    dispose() {
      disposed = true;
      cancelAnimationFrame(rafId);
      geo.dispose();
      materials.forEach((m) => {
        if (m.map) m.map.dispose();
        m.dispose();
      });
      shadowPlane.geometry.dispose();
      shadowPlane.material.dispose();
      renderer.dispose();
    }
  };
}

window.HWM3DDice = { mount3DDice };
