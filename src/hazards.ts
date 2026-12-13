import * as THREE from "three";
import { latLonToVector3 } from "./earthquakes";

export type HazardKind = "tsunami" | "tornado" | "cyclone" | "flood";

export interface HazardMeta {
  name: string;
  count: number;
  minTimeMs: number | null;
  maxTimeMs: number | null;
  source?: Record<string, unknown> | null;
  yearlyForecast?: Array<{
    year: number;
    count: number;
    rendered?: number;
    deathScale?: number;
  }>;
}

export interface HazardLayer {
  kind: HazardKind;
  /** Root object to add to the scene (points ± wave rings). */
  root: THREE.Object3D;
  points: THREE.Points;
  setTimeCursor: (timeMs: number) => void;
  setVisibleWindowMs: (windowMs: number) => void;
  setEnabled: (on: boolean) => void;
  isEnabled: () => boolean;
  getVisibleCount: (timeMs: number) => number;
  getCumulativeDeaths: (timeMs: number) => number;
  applyDeathScales: (
    yearly: Array<{ year: number; deathScale?: number }>,
  ) => void;
  minTime: number;
  maxTime: number;
  count: number;
  dispose: () => void;
}

/** Presentation: long trails so sparse catalogs stay readable. */
export const HAZARD_WINDOW_PRESENTATION_MS =
  2.5 * 365.25 * 24 * 60 * 60 * 1000;

/**
 * Estimated characteristic durations (order-of-magnitude pedagogy).
 * Not per-event catalog durations — most catalogs only store a start time.
 */
export const HAZARD_WINDOW_ESTIMATED_MS: Record<HazardKind, number> = {
  tsunami: 2 * 24 * 60 * 60 * 1000, // ocean-crossing waves ~hours–~2 days
  tornado: 2 * 60 * 60 * 1000, // typically minutes–~2 h path life
  cyclone: 10 * 24 * 60 * 60 * 1000, // storm system ~days–~2 weeks
  flood: 14 * 24 * 60 * 60 * 1000, // inundation often days–weeks
};

const SURFACE_RADIUS = 1.01;
const WAVE_RADIUS = 1.012;
const DAY_MS = 86_400_000;
const TIME_ORIGIN_MS = Date.UTC(1900, 0, 1);
const WAVE_SEGMENTS = 48;
const WAVE_RINGS_PER_EVENT = 3;

function toDay(timeMs: number): number {
  return (timeMs - TIME_ORIGIN_MS) / DAY_MS;
}

function dayToMs(day: number): number {
  return TIME_ORIGIN_MS + day * DAY_MS;
}

const PALETTE: Record<
  HazardKind,
  { rgb: [number, number, number]; basePixels: number }
> = {
  tsunami: { rgb: [0.2, 0.88, 0.98], basePixels: 5.5 },
  tornado: { rgb: [0.85, 0.45, 1.0], basePixels: 5.5 },
  cyclone: { rgb: [1.0, 0.35, 0.55], basePixels: 9.0 },
  flood: { rgb: [0.25, 0.55, 1.0], basePixels: 7.0 },
};

export async function loadHazardMeta(url: string): Promise<HazardMeta> {
  const res = await fetch(url);
  if (!res.ok) throw new Error(`Failed to load ${url} (${res.status})`);
  return res.json() as Promise<HazardMeta>;
}

export async function loadHazardBin(url: string): Promise<Float32Array> {
  const res = await fetch(url);
  if (!res.ok) throw new Error(`Failed to load ${url} (${res.status})`);
  return new Float32Array(await res.arrayBuffer());
}

function createDiscTexture(): THREE.CanvasTexture {
  const size = 64;
  const canvas = document.createElement("canvas");
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext("2d")!;
  const g = ctx.createRadialGradient(32, 32, 2, 32, 32, 28);
  g.addColorStop(0, "rgba(255,255,255,1)");
  g.addColorStop(0.45, "rgba(255,255,255,0.85)");
  g.addColorStop(1, "rgba(255,255,255,0)");
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, size, size);
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  return texture;
}

/**
 * Build a unit ring in a local tangent frame around a sphere point,
 * then expand by angular radius in the vertex shader via aRing + aPhase.
 */
function createTsunamiWaveRings(
  packed: Float32Array,
  count: number,
): {
  lines: THREE.LineSegments;
  setTimeCursor: (timeMs: number) => void;
  setVisibleWindowMs: (windowMs: number) => void;
  setEnabled: (on: boolean) => void;
  dispose: () => void;
} {
  const vertsPerRing = WAVE_SEGMENTS;
  const rings = count * WAVE_RINGS_PER_EVENT;
  /** Seed ring direction (unit); shader expands angular radius from aCenter. */
  const positions = new Float32Array(rings * vertsPerRing * 3);
  const centers = new Float32Array(rings * vertsPerRing * 3);
  const times = new Float32Array(rings * vertsPerRing);
  const ringIndex = new Float32Array(rings * vertsPerRing);
  const intensity = new Float32Array(rings * vertsPerRing);

  const indices: number[] = [];
  const center = new THREE.Vector3();
  const east = new THREE.Vector3();
  const north = new THREE.Vector3();
  const seed = new THREE.Vector3();

  let v = 0;
  for (let i = 0; i < count; i++) {
    const o = i * 5;
    const lon = packed[o];
    const lat = packed[o + 1];
    const inten = packed[o + 2];
    const day = packed[o + 4];
    latLonToVector3(lat, lon, WAVE_RADIUS, center);
    const up = center.clone().normalize();
    east.set(-center.z, 0, center.x);
    if (east.lengthSq() < 1e-10) east.set(1, 0, 0);
    east.normalize();
    north.crossVectors(up, east).normalize();
    east.crossVectors(north, up).normalize();

    for (let r = 0; r < WAVE_RINGS_PER_EVENT; r++) {
      const base = v;
      for (let s = 0; s < vertsPerRing; s++) {
        const ang = (s / vertsPerRing) * Math.PI * 2;
        seed
          .copy(up)
          .addScaledVector(east, Math.cos(ang))
          .addScaledVector(north, Math.sin(ang))
          .normalize();
        positions[v * 3] = seed.x;
        positions[v * 3 + 1] = seed.y;
        positions[v * 3 + 2] = seed.z;
        centers[v * 3] = up.x;
        centers[v * 3 + 1] = up.y;
        centers[v * 3 + 2] = up.z;
        times[v] = day;
        ringIndex[v] = r;
        intensity[v] = inten;
        v++;
      }
      for (let s = 0; s < vertsPerRing; s++) {
        indices.push(base + s, base + ((s + 1) % vertsPerRing));
      }
    }
  }

  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute(
    "position",
    new THREE.BufferAttribute(positions, 3).setUsage(THREE.StaticDrawUsage),
  );
  geometry.setAttribute(
    "aCenter",
    new THREE.BufferAttribute(centers, 3).setUsage(THREE.StaticDrawUsage),
  );
  geometry.setAttribute(
    "aTime",
    new THREE.BufferAttribute(times, 1).setUsage(THREE.StaticDrawUsage),
  );
  geometry.setAttribute(
    "aRing",
    new THREE.BufferAttribute(ringIndex, 1).setUsage(THREE.StaticDrawUsage),
  );
  geometry.setAttribute(
    "aIntensity",
    new THREE.BufferAttribute(intensity, 1).setUsage(THREE.StaticDrawUsage),
  );
  geometry.setIndex(indices);
  geometry.computeBoundingSphere();

  const material = new THREE.ShaderMaterial({
    transparent: true,
    depthTest: false,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    uniforms: {
      uTimeCursor: { value: 0 },
      uWindowDays: { value: HAZARD_WINDOW_PRESENTATION_MS / DAY_MS },
      uColor: { value: new THREE.Vector3(0.35, 0.92, 1.0) },
      uEnabled: { value: 1 },
    },
    vertexShader: /* glsl */ `
      attribute vec3 aCenter;
      attribute float aTime;
      attribute float aRing;
      attribute float aIntensity;

      uniform float uTimeCursor;
      uniform float uWindowDays;
      uniform float uEnabled;

      varying float vAlpha;

      void main() {
        if (uEnabled < 0.5) {
          gl_Position = vec4(2.0, 2.0, 2.0, 1.0);
          vAlpha = 0.0;
          return;
        }

        float age = uTimeCursor - aTime;
        if (age < 0.0 || age > uWindowDays) {
          gl_Position = vec4(2.0, 2.0, 2.0, 1.0);
          vAlpha = 0.0;
          return;
        }

        float life = age / uWindowDays;
        // Slow repeating fronts (~1.1 cycle / window), staggered rings
        float phase = life * 1.1 - aRing * 0.28;
        float pulse = fract(max(phase, 0.0));
        float appear = smoothstep(0.0, 0.04, life);
        float fade = 1.0 - smoothstep(0.65, 1.0, life);
        // Keep rings bright through most of the expansion
        float ringFade = 1.0 - smoothstep(0.82, 1.0, pulse);
        vAlpha = appear * fade * ringFade * 1.0;

        // Start already as a visible ring, then grow toward coast
        float baseAng = 0.022 + 0.012 * clamp(aIntensity / 5.0, 0.0, 1.5);
        float ang = baseAng + pulse * (0.08 + 0.04 * clamp(aIntensity / 4.0, 0.0, 2.0));

        vec3 c = normalize(aCenter);
        vec3 seed = normalize(position);
        vec3 tangent = normalize(seed - c * dot(seed, c));
        if (length(tangent) < 1e-4) {
          tangent = normalize(cross(c, vec3(0.0, 1.0, 0.0)));
        }
        vec3 dir = normalize(c * cos(ang) + tangent * sin(ang)) * ${WAVE_RADIUS.toFixed(3)};

        vec4 mvPosition = modelViewMatrix * vec4(dir, 1.0);
        vec3 viewNormal = normalize(normalMatrix * normalize(dir));
        float facing = dot(viewNormal, normalize(-mvPosition.xyz));
        if (facing < 0.02) {
          gl_Position = vec4(2.0, 2.0, 2.0, 1.0);
          vAlpha = 0.0;
          return;
        }
        vAlpha *= smoothstep(0.02, 0.2, facing);
        gl_Position = projectionMatrix * mvPosition;
      }
    `,
    fragmentShader: /* glsl */ `
      uniform vec3 uColor;
      varying float vAlpha;

      void main() {
        if (vAlpha < 0.02) discard;
        gl_FragColor = vec4(uColor, vAlpha);
      }
    `,
  });

  const lines = new THREE.LineSegments(geometry, material);
  lines.frustumCulled = false;
  lines.renderOrder = 7;

  return {
    lines,
    setTimeCursor(timeMs: number) {
      material.uniforms.uTimeCursor.value = toDay(timeMs);
    },
    setVisibleWindowMs(windowMs: number) {
      material.uniforms.uWindowDays.value =
        Math.max(DAY_MS * 0.01, windowMs) / DAY_MS;
    },
    setEnabled(on: boolean) {
      material.uniforms.uEnabled.value = on ? 1 : 0;
      lines.visible = on;
    },
    dispose() {
      geometry.dispose();
      material.dispose();
    },
  };
}

/**
 * Packed bin: lon, lat, intensity, deaths, daySince1900
 */
export function createHazardLayerFromBin(
  packed: Float32Array,
  kind: HazardKind,
  options: { forecast?: boolean } = {},
): HazardLayer {
  if (packed.length % 5 !== 0) {
    throw new Error(`Bad hazard bin length ${packed.length} for ${kind}`);
  }

  const count = packed.length / 5;
  const positions = new Float32Array(count * 3);
  const intensity = new Float32Array(count);
  const times = new Float32Array(count);
  const timeMsArr = new Float64Array(count);
  const deathPrefix = new Float64Array(count);
  const deathScale = new Float64Array(count);
  deathScale.fill(1);
  const tmp = new THREE.Vector3();
  const palette = PALETTE[kind];
  const isForecast = options.forecast === true;

  let minTime = Infinity;
  let maxTime = -Infinity;

  for (let i = 0; i < count; i++) {
    const o = i * 5;
    const lon = packed[o];
    const lat = packed[o + 1];
    const inten = packed[o + 2];
    const day = packed[o + 4];
    const timeMs = dayToMs(day);

    latLonToVector3(lat, lon, SURFACE_RADIUS, tmp);
    positions[i * 3] = tmp.x;
    positions[i * 3 + 1] = tmp.y;
    positions[i * 3 + 2] = tmp.z;
    intensity[i] = inten;
    times[i] = day;
    timeMsArr[i] = timeMs;
    if (timeMs < minTime) minTime = timeMs;
    if (timeMs > maxTime) maxTime = timeMs;
  }

  const rebuildDeathPrefix = () => {
    let deathSum = 0;
    for (let i = 0; i < count; i++) {
      const deaths = Math.max(0, packed[i * 5 + 3]) * deathScale[i];
      deathSum += deaths;
      deathPrefix[i] = deathSum;
    }
  };
  rebuildDeathPrefix();

  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute(
    "position",
    new THREE.BufferAttribute(positions, 3).setUsage(THREE.StaticDrawUsage),
  );
  geometry.setAttribute(
    "aIntensity",
    new THREE.BufferAttribute(intensity, 1).setUsage(THREE.StaticDrawUsage),
  );
  geometry.setAttribute(
    "aTime",
    new THREE.BufferAttribute(times, 1).setUsage(THREE.StaticDrawUsage),
  );
  geometry.computeBoundingSphere();

  const material = new THREE.ShaderMaterial({
    transparent: true,
    depthTest: false,
    depthWrite: false,
    blending:
      kind === "tsunami" ? THREE.AdditiveBlending : THREE.NormalBlending,
    uniforms: {
      uMap: { value: createDiscTexture() },
      uTimeCursor: { value: toDay(minTime) },
      uWindowDays: { value: HAZARD_WINDOW_PRESENTATION_MS / DAY_MS },
      uPixelRatio: { value: Math.min(window.devicePixelRatio, 2) },
      uBasePixels: { value: palette.basePixels },
      uColor: { value: new THREE.Vector3(...palette.rgb) },
      uEnabled: { value: 1 },
      uForecast: { value: isForecast ? 1 : 0 },
    },
    vertexShader: /* glsl */ `
      attribute float aIntensity;
      attribute float aTime;

      uniform float uTimeCursor;
      uniform float uWindowDays;
      uniform float uPixelRatio;
      uniform float uBasePixels;
      uniform vec3 uColor;
      uniform float uEnabled;
      uniform float uForecast;

      varying float vAlpha;
      varying vec3 vColor;

      void main() {
        if (uEnabled < 0.5) {
          gl_Position = vec4(2.0, 2.0, 2.0, 1.0);
          gl_PointSize = 0.0;
          vAlpha = 0.0;
          vColor = vec3(0.0);
          return;
        }

        float age = uTimeCursor - aTime;
        if (age < 0.0 || age > uWindowDays) {
          gl_Position = vec4(2.0, 2.0, 2.0, 1.0);
          gl_PointSize = 0.0;
          vAlpha = 0.0;
          vColor = vec3(0.0);
          return;
        }

        vec4 mvPosition = modelViewMatrix * vec4(position, 1.0);
        vec3 viewNormal = normalize(normalMatrix * normalize(position));
        float facing = dot(viewNormal, normalize(-mvPosition.xyz));
        if (facing < 0.08) {
          gl_Position = vec4(2.0, 2.0, 2.0, 1.0);
          gl_PointSize = 0.0;
          vAlpha = 0.0;
          vColor = vec3(0.0);
          return;
        }

        float life = age / uWindowDays;
        float appear = smoothstep(0.0, 0.05, life);
        float fade = 1.0 - smoothstep(0.4, 1.0, life);
        float flash = exp(-life * 14.0);
        float limb = smoothstep(0.08, 0.3, facing);

        vColor = mix(uColor, vec3(1.0), flash * 0.25 + uForecast * 0.15);
        vAlpha = appear * fade * limb * mix(0.75, 1.0, flash);
        if (uForecast > 0.5) vAlpha *= 0.7;

        float scale = pow(1.35, clamp(aIntensity - 2.0, 0.0, 5.0));
        float dist = max(-mvPosition.z, 1.0);
        float size = uBasePixels * uPixelRatio * scale * (3.5 / dist);
        gl_PointSize = clamp(size, 1.5, 90.0);
        gl_Position = projectionMatrix * mvPosition;
      }
    `,
    fragmentShader: /* glsl */ `
      uniform sampler2D uMap;
      varying float vAlpha;
      varying vec3 vColor;

      void main() {
        float mask = texture2D(uMap, gl_PointCoord).a;
        float alpha = mask * vAlpha;
        if (alpha < 0.04) discard;
        gl_FragColor = vec4(vColor, alpha);
      }
    `,
  });

  const points = new THREE.Points(geometry, material);
  points.frustumCulled = false;
  points.renderOrder =
    kind === "tsunami" ? 4 : kind === "flood" ? 5 : kind === "tornado" ? 6 : 7;

  const root = new THREE.Group();
  root.add(points);

  let waves: ReturnType<typeof createTsunamiWaveRings> | null = null;
  // Expanding coastal wave rings for both history and forecast.
  if (kind === "tsunami") {
    waves = createTsunamiWaveRings(packed, count);
    root.add(waves.lines);
  }

  let enabled = true;
  let windowMs = HAZARD_WINDOW_PRESENTATION_MS;

  return {
    kind,
    root,
    points,
    setTimeCursor(timeMs: number) {
      material.uniforms.uTimeCursor.value = toDay(timeMs);
      waves?.setTimeCursor(timeMs);
    },
    setVisibleWindowMs(ms: number) {
      windowMs = Math.max(DAY_MS * 0.01, ms);
      material.uniforms.uWindowDays.value = windowMs / DAY_MS;
      waves?.setVisibleWindowMs(windowMs);
    },
    setEnabled(on: boolean) {
      enabled = on;
      material.uniforms.uEnabled.value = on ? 1 : 0;
      points.visible = on;
      waves?.setEnabled(on);
      root.visible = on;
    },
    isEnabled: () => enabled,
    getVisibleCount(timeMs: number) {
      if (!enabled) return 0;
      const end = upperBound(timeMsArr, timeMs);
      const start = upperBound(timeMsArr, timeMs - windowMs);
      return end - start;
    },
    getCumulativeDeaths(timeMs: number) {
      if (!enabled) return 0;
      const end = upperBound(timeMsArr, timeMs);
      if (end <= 0) return 0;
      return deathPrefix[end - 1];
    },
    applyDeathScales(yearly) {
      const byYear = new Map<number, number>();
      for (const y of yearly) {
        if (y.deathScale && y.deathScale > 0) byYear.set(y.year, y.deathScale);
      }
      if (byYear.size === 0) return;
      for (let i = 0; i < count; i++) {
        const year = new Date(timeMsArr[i]).getUTCFullYear();
        deathScale[i] = byYear.get(year) ?? 1;
      }
      rebuildDeathPrefix();
    },
    minTime,
    maxTime,
    count,
    dispose() {
      geometry.dispose();
      material.dispose();
      (material.uniforms.uMap.value as THREE.Texture).dispose();
      waves?.dispose();
    },
  };
}

function upperBound(arr: Float64Array, timeMs: number): number {
  let lo = 0;
  let hi = arr.length;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if (arr[mid] <= timeMs) lo = mid + 1;
    else hi = mid;
  }
  return lo;
}
