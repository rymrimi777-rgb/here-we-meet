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
  const promise = new Promise((resolve, reject) => {
    loader.load(url, (gltf) => {
      const root = gltf.scene || gltf.scenes[0];
      const bounds = new THREE.Box3().setFromObject(root);
      const size = new THREE.Vector3();
      bounds.getSize(size);
      root.scale.setScalar(1.6 / (Math.max(size.x, size.y, size.z) || 1));
      const scaledBounds = new THREE.Box3().setFromObject(root);
      const center = new THREE.Vector3();
      scaledBounds.getCenter(center);
      root.position.set(-center.x, -scaledBounds.min.y, -center.z);
      root.traverse((object) => {
        if (object.isMesh) {
          object.castShadow = true;
          object.receiveShadow = true;
        }
      });
      resolve({ scene: root, animations: gltf.animations || [] });
    }, undefined, (error) => {
      modelCache.delete(id);
      reject(error);
    });
  });
  modelCache.set(id, promise);
  return promise;
}

export function disposeObject3D(root) {
  if (!root) return;
  root.traverse((object) => {
    if (object.geometry) object.geometry.dispose();
    if (!object.material) return;
    const materials = Array.isArray(object.material) ? object.material : [object.material];
    for (const material of materials) {
      if (material.map) material.map.dispose();
      if (material.normalMap) material.normalMap.dispose();
      if (material.roughnessMap) material.roughnessMap.dispose();
      material.dispose();
    }
  });
}

function mountCharacter(container, characterId, boardToken) {
  if (!container) return () => {};
  let disposed = false;
  let rafId = 0;
  const width = Math.max(container.clientWidth || (boardToken ? 34 : 160), 34);
  const height = Math.max(container.clientHeight || (boardToken ? 34 : 160), 34);
  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(boardToken ? 32 : 36, width / height, 0.1, 50);
  camera.position.set(0, boardToken ? 1.15 : 1.1, boardToken ? 3.1 : 3.4);
  camera.lookAt(0, 0.75, 0);

  const renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
  renderer.setSize(width, height);
  container.replaceChildren(renderer.domElement);
  const ambient = new THREE.AmbientLight(0xffffff, boardToken ? 1.45 : 1.35);
  const directional = new THREE.DirectionalLight(0xfff4f8, 1.15);
  directional.position.set(2, 4, 3);
  scene.add(ambient, directional);

  const holder = new THREE.Group();
  scene.add(holder);
  let mixer = null;
  const clock = new THREE.Clock();

  loadCharacterModel(characterId).then(({ scene: model, animations }) => {
    if (disposed) return;
    const clone = model.clone(true);
    holder.add(clone);
    if (animations.length) {
      mixer = new THREE.AnimationMixer(clone);
      mixer.clipAction(animations[0]).play();
    }
  }).catch(() => {
    if (!disposed) container.innerHTML = boardToken
      ? "<span class='note'>?</span>"
      : "<span class='note'>3D preview unavailable</span>";
  });

  const tick = () => {
    if (disposed) return;
    rafId = requestAnimationFrame(tick);
    const dt = clock.getDelta();
    if (mixer) mixer.update(dt);
    else {
      holder.rotation.y = Math.sin(clock.elapsedTime * (boardToken ? 1.2 : 0.9)) * (boardToken ? 0.28 : 0.45);
      holder.position.y = Math.abs(Math.sin(clock.elapsedTime * 2.1)) * (boardToken ? 0.025 : 0.06);
    }
    renderer.render(scene, camera);
  };
  tick();

  return () => {
    disposed = true;
    cancelAnimationFrame(rafId);
    renderer.dispose();
    if (renderer.domElement.parentNode === container) renderer.domElement.remove();
  };
}

export function mountCharacterPreview(container, characterId) {
  return mountCharacter(container, characterId, false);
}

export function mountBoardCharacter(container, characterId) {
  return mountCharacter(container, characterId, true);
}

window.HWM3DCharacters = {
  CHARACTER_MODELS,
  loadCharacterModel,
  mountCharacterPreview,
  mountBoardCharacter,
  disposeObject3D
};
