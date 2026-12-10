import "./style.css";
import * as THREE from "three";
import { OrbitControls } from "three/addons/controls/OrbitControls.js";

const app = document.querySelector<HTMLDivElement>("#app");
if (!app) {
  throw new Error("Missing #app root");
}

app.innerHTML = `
  <div class="loading" id="loading">
    <div class="loading__label">Loading night earth</div>
  </div>
  <div class="hud">
    <div class="hud__brand">Night Earth</div>
    <div class="hud__title">
      <h1>Black Marble</h1>
      <p>Noční globus · NASA Earth Observatory</p>
    </div>
    <div class="hud__hint">Drag · Scroll · Auto-rotate</div>
  </div>
`;

const loadingEl = document.querySelector<HTMLDivElement>("#loading");

const renderer = new THREE.WebGLRenderer({
  antialias: true,
  powerPreference: "high-performance",
});
renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
renderer.setSize(window.innerWidth, window.innerHeight);
renderer.outputColorSpace = THREE.SRGBColorSpace;
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 1.1;
app.appendChild(renderer.domElement);

const scene = new THREE.Scene();
// Soft deep-space navy so the globe silhouette reads clearly
scene.background = new THREE.Color(0x0d1426);
scene.fog = new THREE.FogExp2(0x0d1426, 0.005);

const camera = new THREE.PerspectiveCamera(
  42,
  window.innerWidth / window.innerHeight,
  0.1,
  200,
);
camera.position.set(0, 0.55, 4.2);

const controls = new OrbitControls(camera, renderer.domElement);
controls.enableDamping = true;
controls.dampingFactor = 0.05;
controls.enablePan = false;
controls.minDistance = 2.2;
controls.maxDistance = 8;
controls.autoRotate = true;
controls.autoRotateSpeed = 0.35;
controls.target.set(0, 0, 0);

const ambient = new THREE.AmbientLight(0x2a3348, 0.45);
scene.add(ambient);

const keyLight = new THREE.DirectionalLight(0x9aafd8, 0.7);
keyLight.position.set(4, 1.5, 2.5);
scene.add(keyLight);

const fillLight = new THREE.DirectionalLight(0x3a4560, 0.35);
fillLight.position.set(-3, 0, -2);
scene.add(fillLight);

const earthGroup = new THREE.Group();
scene.add(earthGroup);

function createStarfield(count = 4500): THREE.Points {
  const positions = new Float32Array(count * 3);
  const colors = new Float32Array(count * 3);
  const color = new THREE.Color();

  for (let i = 0; i < count; i++) {
    const radius = 40 + Math.random() * 60;
    const theta = Math.random() * Math.PI * 2;
    const phi = Math.acos(2 * Math.random() - 1);

    positions[i * 3] = radius * Math.sin(phi) * Math.cos(theta);
    positions[i * 3 + 1] = radius * Math.sin(phi) * Math.sin(theta);
    positions[i * 3 + 2] = radius * Math.cos(phi);

    const tint = Math.random();
    if (tint > 0.85) {
      color.setRGB(0.75, 0.85, 1);
    } else if (tint > 0.7) {
      color.setRGB(1, 0.92, 0.8);
    } else {
      color.setRGB(0.9, 0.93, 1);
    }

    const brightness = 0.45 + Math.random() * 0.55;
    colors[i * 3] = color.r * brightness;
    colors[i * 3 + 1] = color.g * brightness;
    colors[i * 3 + 2] = color.b * brightness;
  }

  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute("position", new THREE.BufferAttribute(positions, 3));
  geometry.setAttribute("color", new THREE.BufferAttribute(colors, 3));

  const material = new THREE.PointsMaterial({
    size: 0.045,
    sizeAttenuation: true,
    vertexColors: true,
    transparent: true,
    opacity: 0.9,
    depthWrite: false,
  });

  return new THREE.Points(geometry, material);
}

function createSoftBackGlow(): THREE.Sprite {
  const size = 256;
  const canvas = document.createElement("canvas");
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext("2d")!;
  const gradient = ctx.createRadialGradient(
    size / 2,
    size / 2,
    size * 0.15,
    size / 2,
    size / 2,
    size * 0.5,
  );
  gradient.addColorStop(0, "rgba(70, 95, 150, 0.18)");
  gradient.addColorStop(0.55, "rgba(40, 58, 100, 0.06)");
  gradient.addColorStop(1, "rgba(20, 30, 60, 0)");
  ctx.fillStyle = gradient;
  ctx.fillRect(0, 0, size, size);

  const texture = new THREE.CanvasTexture(canvas);
  const material = new THREE.SpriteMaterial({
    map: texture,
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    opacity: 0.65,
  });
  const sprite = new THREE.Sprite(material);
  sprite.scale.set(4.2, 4.2, 1);
  sprite.renderOrder = -1;
  return sprite;
}

const stars = createStarfield();
scene.add(stars);

const backGlow = createSoftBackGlow();
earthGroup.add(backGlow);

const textureLoader = new THREE.TextureLoader();

textureLoader.load(
  "/textures/earth-night.jpg",
  (nightMap) => {
    nightMap.colorSpace = THREE.SRGBColorSpace;
    nightMap.anisotropy = renderer.capabilities.getMaxAnisotropy();

    const earthGeometry = new THREE.SphereGeometry(1, 96, 96);
    const earthMaterial = new THREE.MeshStandardMaterial({
      map: nightMap,
      emissiveMap: nightMap,
      emissive: new THREE.Color(0xffffff),
      emissiveIntensity: 1.35,
      roughness: 0.92,
      metalness: 0.05,
    });

    const earth = new THREE.Mesh(earthGeometry, earthMaterial);
    // Align texture so continents sit in a natural orientation
    earth.rotation.y = Math.PI;
    earthGroup.add(earth);

    loadingEl?.classList.add("is-hidden");
  },
  undefined,
  () => {
    if (loadingEl) {
      loadingEl.querySelector(".loading__label")!.textContent =
        "Texture failed to load";
    }
  },
);

window.addEventListener("resize", () => {
  camera.aspect = window.innerWidth / window.innerHeight;
  camera.updateProjectionMatrix();
  renderer.setSize(window.innerWidth, window.innerHeight);
});

const timer = new THREE.Timer();
timer.connect(document);

function animate() {
  requestAnimationFrame(animate);
  timer.update();
  const delta = timer.getDelta();

  earthGroup.rotation.y += delta * 0.02;
  stars.rotation.y -= delta * 0.004;

  controls.update();
  renderer.render(scene, camera);
}

animate();
