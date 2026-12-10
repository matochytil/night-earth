import "./style.css";
import * as THREE from "three";
import { OrbitControls } from "three/addons/controls/OrbitControls.js";
import {
  createQuakeLayerFromBin,
  loadQuakeBin,
  loadQuakeMeta,
  type QuakeLayer,
} from "./earthquakes";
import {
  createHazardLayerFromBin,
  loadHazardBin,
  loadHazardMeta,
  type HazardKind,
  type HazardLayer,
} from "./hazards";
import { formatPeople, worldPopulation } from "./population";
import { createTimeline } from "./timeline";

const app = document.querySelector<HTMLDivElement>("#app");
if (!app) {
  throw new Error("Missing #app root");
}

app.innerHTML = `
  <div class="loading" id="loading">
    <div class="loading__label">Loading night earth</div>
  </div>
  <div class="hud">
    <div class="hud__brand">Night Earth · Complex Systems</div>
    <div class="hud__title">
      <h1>Hazard Memory</h1>
    </div>
    <div class="hud__stats" id="pop-stats">
      <div class="hud__pred-badge" id="pred-badge" hidden>PREDIKCE</div>
      <div class="hud__stat">
        <span class="hud__stat-label">Světová populace</span>
        <span class="hud__stat-value" id="stat-alive">—</span>
      </div>
      <div class="hud__stat">
        <span class="hud__stat-label">Odhad obětí (aktivní vrstvy)</span>
        <span class="hud__stat-value hud__stat-value--deaths" id="stat-deaths">—</span>
      </div>
      <div class="hud__stat">
        <span class="hud__stat-label">Podíl obětí z populace</span>
        <span class="hud__stat-value" id="stat-share">—</span>
      </div>
    </div>
    <div class="hud__layers" id="layer-toggles">
      <div class="hud__legend-title">Vrstvy</div>
      <label class="layer-toggle">
        <input type="checkbox" data-layer="quakes" checked />
        <i class="swatch swatch--m7"></i> Zemětřesení M≥5
      </label>
      <label class="layer-toggle">
        <input type="checkbox" data-layer="tsunami" checked />
        <i class="swatch swatch--tsunami"></i> Tsunami (vlny)
      </label>
      <label class="layer-toggle">
        <input type="checkbox" data-layer="tornado" checked />
        <i class="swatch swatch--tornado"></i> Tornáda EF≥2
      </label>
      <label class="layer-toggle">
        <input type="checkbox" data-layer="hurricane" checked />
        <i class="swatch swatch--hurricane"></i> Hurikány / tajfuny
      </label>
    </div>
    <div class="hud__legend">
      <div class="hud__legend-title">Magnituda (zemětřesení)</div>
      <div class="hud__swatches">
        <span><i class="swatch swatch--m5"></i> M 5</span>
        <span><i class="swatch swatch--m6"></i> M 6</span>
        <span><i class="swatch swatch--m7"></i> M 7</span>
        <span><i class="swatch swatch--m8"></i> M 7.5+</span>
      </div>
      <div class="hud__legend-note">Velikost ∝ délka ruptury · 10^(0.5·M)</div>
    </div>
    <div class="hud__hint">Drag · Scroll · Timeline · Vrstvy</div>
    <div class="hud__timeline" id="timeline-root"></div>
  </div>
`;

const loadingEl = document.querySelector<HTMLDivElement>("#loading");
const loadingLabel = loadingEl?.querySelector(".loading__label");
const timelineRoot = document.querySelector<HTMLDivElement>("#timeline-root");
const statAlive = document.querySelector<HTMLSpanElement>("#stat-alive");
const statDeaths = document.querySelector<HTMLSpanElement>("#stat-deaths");
const statShare = document.querySelector<HTMLSpanElement>("#stat-share");
const predBadge = document.querySelector<HTMLDivElement>("#pred-badge");
const layerToggles = document.querySelector<HTMLDivElement>("#layer-toggles");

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
controls.autoRotateSpeed = 0.28;

scene.add(new THREE.AmbientLight(0x2a3348, 0.45));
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
    if (tint > 0.85) color.setRGB(0.75, 0.85, 1);
    else if (tint > 0.7) color.setRGB(1, 0.92, 0.8);
    else color.setRGB(0.9, 0.93, 1);
    const b = 0.45 + Math.random() * 0.55;
    colors[i * 3] = color.r * b;
    colors[i * 3 + 1] = color.g * b;
    colors[i * 3 + 2] = color.b * b;
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute("position", new THREE.BufferAttribute(positions, 3));
  geometry.setAttribute("color", new THREE.BufferAttribute(colors, 3));
  return new THREE.Points(
    geometry,
    new THREE.PointsMaterial({
      size: 0.045,
      sizeAttenuation: true,
      vertexColors: true,
      transparent: true,
      opacity: 0.9,
      depthWrite: false,
    }),
  );
}

function createSoftBackGlow(): THREE.Sprite {
  const size = 256;
  const canvas = document.createElement("canvas");
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext("2d")!;
  const g = ctx.createRadialGradient(
    size / 2,
    size / 2,
    size * 0.15,
    size / 2,
    size / 2,
    size * 0.5,
  );
  g.addColorStop(0, "rgba(70, 95, 150, 0.18)");
  g.addColorStop(0.55, "rgba(40, 58, 100, 0.06)");
  g.addColorStop(1, "rgba(20, 30, 60, 0)");
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, size, size);
  const sprite = new THREE.Sprite(
    new THREE.SpriteMaterial({
      map: new THREE.CanvasTexture(canvas),
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      opacity: 0.65,
    }),
  );
  sprite.scale.set(4.2, 4.2, 1);
  sprite.renderOrder = -1;
  return sprite;
}

const stars = createStarfield();
scene.add(stars);
earthGroup.add(createSoftBackGlow());

let timeline: ReturnType<typeof createTimeline> | null = null;
let observedLayer: QuakeLayer | null = null;
let forecastLayer: QuakeLayer | null = null;
let quakesEnabled = true;
type HazardBundle = { observed?: HazardLayer; forecast?: HazardLayer };
const hazardLayers: Partial<Record<HazardKind, HazardBundle>> = {};
let nowMs = Date.now();

function yieldToBrowser(): Promise<void> {
  return new Promise((r) => setTimeout(r, 0));
}

function setStatus(text: string) {
  if (loadingLabel) loadingLabel.textContent = text;
}

function eachHazardLayer(cb: (layer: HazardLayer) => void) {
  for (const bundle of Object.values(hazardLayers)) {
    if (!bundle) continue;
    if (bundle.observed) cb(bundle.observed);
    if (bundle.forecast) cb(bundle.forecast);
  }
}

function setQuakeVisible(on: boolean) {
  quakesEnabled = on;
  if (observedLayer) observedLayer.points.visible = on;
  if (forecastLayer) forecastLayer.points.visible = on;
}

function setHazardVisible(kind: HazardKind, on: boolean) {
  const bundle = hazardLayers[kind];
  bundle?.observed?.setEnabled(on);
  bundle?.forecast?.setEnabled(on);
}

function refreshQuakes(timeMs: number) {
  observedLayer?.setTimeCursor(timeMs);
  forecastLayer?.setTimeCursor(timeMs);
  eachHazardLayer((layer) => layer.setTimeCursor(timeMs));

  const obsN = quakesEnabled
    ? (observedLayer?.getVisibleCount(timeMs) ?? 0)
    : 0;
  const fcstN = quakesEnabled
    ? (forecastLayer?.getVisibleCount(timeMs) ?? 0)
    : 0;
  let hazardN = 0;
  eachHazardLayer((layer) => {
    hazardN += layer.getVisibleCount(timeMs);
  });
  const inFuture = timeMs > nowMs;
  const windowN = inFuture ? fcstN + hazardN : obsN + hazardN;
  timeline?.setCountLabel(`${windowN.toLocaleString("cs-CZ")} jevů v okně`);

  let deaths = 0;
  if (quakesEnabled) {
    deaths +=
      (observedLayer?.getCumulativeDeaths(timeMs) ?? 0) +
      (forecastLayer?.getCumulativeDeaths(timeMs) ?? 0);
  }
  eachHazardLayer((layer) => {
    deaths += layer.getCumulativeDeaths(timeMs);
  });

  const pop = worldPopulation(timeMs);
  if (statAlive) statAlive.textContent = formatPeople(pop);
  if (statDeaths) statDeaths.textContent = formatPeople(deaths);
  if (statShare) {
    statShare.textContent = `${((deaths / pop) * 100).toFixed(3)} %`;
  }
  if (predBadge) predBadge.hidden = !inFuture;
}

layerToggles?.addEventListener("change", (ev) => {
  const input = ev.target as HTMLInputElement | null;
  if (!input || input.type !== "checkbox") return;
  const key = input.dataset.layer;
  const on = input.checked;
  if (key === "quakes") setQuakeVisible(on);
  else if (key === "tsunami" || key === "tornado" || key === "hurricane") {
    setHazardVisible(key, on);
  }
  if (timeline) refreshQuakes(timeline.getTime());
});

async function bootstrap() {
  setStatus("Loading earth texture…");
  const nightMap = await new Promise<THREE.Texture>((resolve, reject) => {
    new THREE.TextureLoader().load(
      "/textures/earth-night.jpg",
      resolve,
      undefined,
      reject,
    );
  });
  nightMap.colorSpace = THREE.SRGBColorSpace;
  nightMap.anisotropy = renderer.capabilities.getMaxAnisotropy();

  const earth = new THREE.Mesh(
    new THREE.SphereGeometry(1, 96, 96),
    new THREE.MeshStandardMaterial({
      map: nightMap,
      emissiveMap: nightMap,
      emissive: new THREE.Color(0xffffff),
      emissiveIntensity: 1.35,
      roughness: 0.92,
      metalness: 0.05,
    }),
  );
  earth.rotation.y = Math.PI;
  earthGroup.add(earth);

  // Show globe immediately — data loads after
  loadingEl?.classList.add("is-hidden");
  await yieldToBrowser();

  setStatus("Loading USGS catalog (binary)…");
  const [obsMeta, obsBin] = await Promise.all([
    loadQuakeMeta("/data/earthquakes-m5.meta.json"),
    loadQuakeBin("/data/earthquakes-m5.bin"),
  ]);
  await yieldToBrowser();
  observedLayer = createQuakeLayerFromBin(obsBin, "observed");
  observedLayer.points.rotation.y = Math.PI;
  earthGroup.add(observedLayer.points);
  nowMs = observedLayer.maxTime;

  let maxTime = observedLayer.maxTime;
  const minTime = observedLayer.minTime;

  // Start near "now" so tsunami / tornado / hurricane layers are actually visible
  // (they are sparse or absent in early 1900s).
  const initialTime = Math.min(nowMs, maxTime);

  timeline = createTimeline({
    minTime,
    maxTime,
    initialTime,
    playthroughSeconds: 420,
    startPlaying: false,
  });
  timeline.onChange(refreshQuakes);
  refreshQuakes(timeline.getTime());
  timelineRoot?.appendChild(timeline.element);
  await yieldToBrowser();

  try {
    setStatus("Loading forecast layer (binary)…");
    const [fcstMeta, fcstBin] = await Promise.all([
      loadQuakeMeta("/data/forecast-m5.meta.json"),
      loadQuakeBin("/data/forecast-m5.bin"),
    ]);
    await yieldToBrowser();
    forecastLayer = createQuakeLayerFromBin(fcstBin, "forecast");
    if (fcstMeta.yearlyForecast) {
      forecastLayer.applyDeathScales(fcstMeta.yearlyForecast);
    }
    forecastLayer.points.rotation.y = Math.PI;
    earthGroup.add(forecastLayer.points);
    maxTime = Math.max(maxTime, forecastLayer.maxTime);
    void fcstMeta;
    void obsMeta;
  } catch (err) {
    console.warn("Forecast skipped:", err);
    forecastLayer = null;
  }

  const hazardKinds: HazardKind[] = ["tsunami", "tornado", "hurricane"];
  for (const kind of hazardKinds) {
    const bundle: HazardBundle = {};
    try {
      setStatus(`Loading ${kind}…`);
      const bin = await loadHazardBin(`/data/${kind}.bin`);
      await yieldToBrowser();
      const layer = createHazardLayerFromBin(bin, kind);
      layer.root.rotation.y = Math.PI;
      earthGroup.add(layer.root);
      bundle.observed = layer;
      maxTime = Math.max(maxTime, layer.maxTime);
    } catch (err) {
      console.warn(`${kind} layer skipped:`, err);
    }

    try {
      setStatus(`Loading ${kind} forecast…`);
      const [meta, bin] = await Promise.all([
        loadHazardMeta(`/data/${kind}-forecast.meta.json`),
        loadHazardBin(`/data/${kind}-forecast.bin`),
      ]);
      await yieldToBrowser();
      const layer = createHazardLayerFromBin(bin, kind, { forecast: true });
      if (meta.yearlyForecast) layer.applyDeathScales(meta.yearlyForecast);
      layer.root.rotation.y = Math.PI;
      earthGroup.add(layer.root);
      bundle.forecast = layer;
      maxTime = Math.max(maxTime, layer.maxTime);
    } catch (err) {
      console.warn(`${kind} forecast skipped:`, err);
    }

    if (bundle.observed || bundle.forecast) hazardLayers[kind] = bundle;
  }

  // Recreate timeline with full range; keep scrub near the present
  if (timeline) {
    timeline.element.remove();
    timeline = createTimeline({
      minTime,
      maxTime,
      initialTime: Math.min(nowMs, maxTime),
      playthroughSeconds: 420,
      startPlaying: false,
    });
    timeline.onChange(refreshQuakes);
    refreshQuakes(timeline.getTime());
    timelineRoot?.appendChild(timeline.element);
  }
  setStatus("Ready.");
}

bootstrap().catch((err) => {
  console.error(err);
  setStatus("Failed to load — open console (F12)");
  loadingEl?.classList.remove("is-hidden");
});

window.addEventListener("resize", () => {
  camera.aspect = window.innerWidth / window.innerHeight;
  camera.updateProjectionMatrix();
  renderer.setSize(window.innerWidth, window.innerHeight);
  const pr = Math.min(window.devicePixelRatio, 2);
  for (const layer of [observedLayer, forecastLayer]) {
    if (!layer) continue;
    (layer.points.material as THREE.ShaderMaterial).uniforms.uPixelRatio.value =
      pr;
  }
  eachHazardLayer((layer) => {
    (layer.points.material as THREE.ShaderMaterial).uniforms.uPixelRatio.value =
      pr;
  });
});

const timer = new THREE.Timer();
timer.connect(document);

function animate() {
  requestAnimationFrame(animate);
  timer.update();
  const delta = timer.getDelta();
  earthGroup.rotation.y += delta * 0.018;
  stars.rotation.y -= delta * 0.004;
  timeline?.update(delta);
  controls.autoRotate = timeline?.isPlaying() ?? true;
  controls.update();
  renderer.render(scene, camera);
}

animate();
