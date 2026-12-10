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
  const canvas = renderer.domElement;
  let drag = null;
  let removePreviewControls = () => {};

  if (!boardToken) {
    canvas.style.cursor = "grab";
    canvas.style.touchAction = "none";
    canvas.title = "Drag to rotate · Shift+drag to move";
    canvas.setAttribute("aria-label", "3D character preview. Drag to rotate, or hold Shift while dragging to move.");

    const pointerDown = (event) => {
      if (event.button !== 0 && event.button !== 2) return;
      event.preventDefault();
      drag = {
        pointerId: event.pointerId,
        x: event.clientX,
        y: event.clientY,
        move: event.button === 2 || event.shiftKey
      };
      canvas.setPointerCapture(event.pointerId);
      canvas.style.cursor = "grabbing";
    };
    const pointerMove = (event) => {
      if (!drag || drag.pointerId !== event.pointerId) return;
      const dx = event.clientX - drag.x;
      const dy = event.clientY - drag.y;
      drag.x = event.clientX;
      drag.y = event.clientY;

      if (drag.move) {
        const viewHeight = 2 * camera.position.z * Math.tan(THREE.MathUtils.degToRad(camera.fov / 2));
        const viewWidth = viewHeight * camera.aspect;
        const maxX = Math.max(0, viewWidth / 2 - 0.8);
        const maxY = Math.max(0, viewHeight / 2 - 0.8);
        holder.position.x = THREE.MathUtils.clamp(holder.position.x + dx * viewWidth / width, -maxX, maxX);
        holder.position.y = THREE.MathUtils.clamp(holder.position.y - dy * viewHeight / height, -maxY, maxY);
      } else {
        holder.rotation.y += dx * 0.01;
        holder.rotation.x = THREE.MathUtils.clamp(holder.rotation.x + dy * 0.01, -0.45, 0.45);
      }
    };
    const pointerUp = (event) => {
      if (!drag || drag.pointerId !== event.pointerId) return;
      drag = null;
      canvas.style.cursor = "grab";
    };
    const preventContextMenu = (event) => event.preventDefault();

    canvas.addEventListener("pointerdown", pointerDown);
    canvas.addEventListener("pointermove", pointerMove);
    canvas.addEventListener("pointerup", pointerUp);
    canvas.addEventListener("pointercancel", pointerUp);
    canvas.addEventListener("contextmenu", preventContextMenu);
    removePreviewControls = () => {
      canvas.removeEventListener("pointerdown", pointerDown);
      canvas.removeEventListener("pointermove", pointerMove);
      canvas.removeEventListener("pointerup", pointerUp);
      canvas.removeEventListener("pointercancel", pointerUp);
      canvas.removeEventListener("contextmenu", preventContextMenu);
    };
  }

  loadCharacterModel(characterId).then(({ scene: model, animations }) => {
    if (disposed) return;
    const clone = model.clone(true);
    holder.add(clone);
    if (boardToken && animations.length) {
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
    else if (boardToken) {
      holder.rotation.y = Math.sin(clock.elapsedTime * 1.2) * 0.28;
      holder.position.y = Math.abs(Math.sin(clock.elapsedTime * 2.1)) * 0.025;
    }
    renderer.render(scene, camera);
  };
  tick();

  return () => {
    disposed = true;
    cancelAnimationFrame(rafId);
    removePreviewControls();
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
