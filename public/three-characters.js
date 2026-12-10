import * as THREE from "/vendor/three/build/three.module.js";
import { GLTFLoader } from "/vendor/three/examples/jsm/loaders/GLTFLoader.js";

export const CHARACTER_MODELS = {
  "hello-kitty": "/assets/characters/hello_kitty.glb",
  "keroppi": "/assets/characters/keroppi_3d_model.glb",
  "my-melody": "/assets/characters/my_melody_from_sanrio_japan.glb",
  "tuxedo-sam": "/assets/characters/sanrio_tuxedo_sam_3d_model.glb"
};

const loader = new GLTFLoader();
const modelCache = new Map();

export function loadCharacterModel(id) {
  const url = CHARACTER_MODELS[id];
  if (!url) return Promise.reject(new Error("Unknown character: " + id));
  if (modelCache.has(id)) return modelCache.get(id);
  const p = new Promise((resolve, reject) => {
    loader.load(
      url,
      (gltf) => {
        const root = gltf.scene || gltf.scenes[0];
        const box = new THREE.Box3().setFromObject(root);
        const size = new THREE.Vector3();
        box.getSize(size);
        const maxDim = Math.max(size.x, size.y, size.z) || 1;
        const scale = 1.6 / maxDim;
        root.scale.setScalar(scale);
        const box2 = new THREE.Box3().setFromObject(root);
        const center = new THREE.Vector3();
        box2.getCenter(center);
        root.position.set(-center.x, -box2.min.y, -center.z);
        root.traverse((obj) => {
          if (obj.isMesh) {
            obj.castShadow = true;
            obj.receiveShadow = true;
          }
        });
        resolve({ scene: root, animations: gltf.animations || [] });
      },
      undefined,
      (err) => {
        modelCache.delete(id);
        reject(err);
      }
    );
  });
  modelCache.set(id, p);
  return p;
}

export function disposeObject3D(root) {
  if (!root) return;
  root.traverse((obj) => {
    if (obj.geometry) obj.geometry.dispose();
    if (obj.material) {
      const mats = Array.isArray(obj.material) ? obj.material : [obj.material];
      for (const m of mats) {
        if (m.map) m.map.dispose();
        if (m.normalMap) m.normalMap.dispose();
        if (m.roughnessMap) m.roughnessMap.dispose();
        m.dispose();
      }
    }
  });
}

export function mountCharacterPreview(container, characterId) {
  if (!container) return () => {};
  let disposed = false;
  let rafId = 0;
  const w = container.clientWidth || 160;
  const h = container.clientHeight || 160;

  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(36, w / h, 0.1, 50);
  camera.position.set(0, 1.1, 3.4);
  camera.lookAt(0, 0.75, 0);

  const renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
  renderer.setSize(w, h);
  container.innerHTML = "";
  container.appendChild(renderer.domElement);

  const amb = new THREE.AmbientLight(0xffffff, 1.35);
  const dir = new THREE.DirectionalLight(0xfff4f8, 1.15);
  dir.position.set(2, 4, 3);
  scene.add(amb, dir);

  const holder = new THREE.Group();
  scene.add(holder);

  let mixer = null;
  const clock = new THREE.Clock();

  loadCharacterModel(characterId)
    .then(({ scene: model, animations }) => {
      if (disposed) return;
      const clone = model.clone(true);
      holder.add(clone);
      if (animations && animations.length > 0) {
        mixer = new THREE.AnimationMixer(clone);
        mixer.clipAction(animations[0]).play();
      }

      export function mountBoardCharacter(container, characterId) {
        if (!container) return () => {};
        let disposed = false;
        let rafId = 0;
        const w = Math.max(container.clientWidth || 34, 34);
        const h = Math.max(container.clientHeight || 34, 34);
        const scene = new THREE.Scene();
        const camera = new THREE.PerspectiveCamera(32, w / h, 0.1, 30);
        camera.position.set(0, 1.15, 3.1);
        camera.lookAt(0, 0.72, 0);
        const renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true });
        renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
        renderer.setSize(w, h);
        container.innerHTML = "";
        container.appendChild(renderer.domElement);
        scene.add(
          new THREE.AmbientLight(0xffffff, 1.45),
          (() => { const light = new THREE.DirectionalLight(0xfff3f8, 1.1); light.position.set(2, 4, 3); return light; })()
        );
        const holder = new THREE.Group();
        scene.add(holder);
        let mixer = null;
        const clock = new THREE.Clock();
        loadCharacterModel(characterId).then(({ scene: model, animations }) => {
          if (disposed) return;
          const clone = model.clone(true);
          holder.add(clone);
          if (animations?.length) {
            mixer = new THREE.AnimationMixer(clone);
            mixer.clipAction(animations[0]).play();
          }
        }).catch(() => {
          if (!disposed) container.innerHTML = "<span class='note'>?</span>";
        });
        const tick = () => {
          if (disposed) return;
          rafId = requestAnimationFrame(tick);
          const dt = clock.getDelta();
          if (mixer) mixer.update(dt);
          else {
            holder.rotation.y = Math.sin(clock.elapsedTime * 1.2) * 0.28;
            holder.position.y = Math.abs(Math.sin(clock.elapsedTime * 2)) * 0.025;
          }
          renderer.render(scene, camera);
        };
        tick();
        return () => {
          disposed = true;
          cancelAnimationFrame(rafId);
          renderer.dispose();
          if (renderer.domElement.parentNode === container) container.removeChild(renderer.domElement);
        };
      }
    })
    .catch(() => {
      if (!disposed) {
        container.innerHTML = "<span class='note'>3D preview unavailable</span>";
      }
    });

  const tick = () => {
    if (disposed) return;
    rafId = requestAnimationFrame(tick);
    const dt = clock.getDelta();
    if (mixer) {
      mixer.update(dt);
    } else {
      const t = clock.elapsedTime;
      holder.rotation.y = Math.sin(t * 0.9) * 0.45;
      holder.position.y = Math.abs(Math.sin(t * 2.1)) * 0.06;
    }
    renderer.render(scene, camera);
  };
  tick();

  return () => {
    disposed = true;
    cancelAnimationFrame(rafId);
    disposeObject3D(holder);
    renderer.dispose();
    if (renderer.domElement.parentNode === container) {
      container.removeChild(renderer.domElement);
    }
  };
}

window.HWM3DCharacters = {
  CHARACTER_MODELS,
  loadCharacterModel,
  mountCharacterPreview,
  mountBoardCharacter,
  disposeObject3D
};
