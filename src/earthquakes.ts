import * as THREE from "three";
import { expectedDeathsFromMagnitude } from "./population";

export interface QuakeMeta {
  name: string;
  count: number;
  minTimeMs: number;
  maxTimeMs: number;
  fields: string[];
  model?: Record<string, unknown>;
  yearlyForecast?: Array<{
    year: number;
    count: number;
    rendered?: number;
    deathScale?: number;
  }>;
  criticalQuestions?: string[];
  forecastStartYear?: number;
  forecastEndYear?: number;
}

export interface QuakeLayer {
  points: THREE.Points;
  setTimeCursor: (timeMs: number) => void;
  /** How long an event stays visible after its start (presentation vs estimated real). */
  setVisibleWindowMs: (windowMs: number) => void;
  getVisibleCount: (timeMs: number) => number;
  /** Cumulative expected deaths for all events with time ≤ timeMs */
  getCumulativeDeaths: (timeMs: number) => number;
  /** Inflate deaths when rendered events are a sample of a larger model count */
  applyDeathScales: (
    yearly: Array<{ year: number; deathScale?: number }>,
  ) => void;
  minTime: number;
  maxTime: number;
  count: number;
  windowMs: number;
  kind: "observed" | "forecast";
  dispose: () => void;
}

const DEG = Math.PI / 180;
/** Presentation: keep quakes on screen long enough to read the globe. */
export const QUAKE_WINDOW_PRESENTATION_MS = 0.75 * 365.25 * 24 * 60 * 60 * 1000;
/**
 * Estimated real-ish visibility: strong shaking / immediate aftermath
 * (rupture itself is minutes; pedagogic window ~1 day).
 */
export const QUAKE_WINDOW_ESTIMATED_MS = 1 * 24 * 60 * 60 * 1000;
const SURFACE_RADIUS = 1.008;
const DAY_MS = 86_400_000;
const TIME_ORIGIN_MS = Date.UTC(1900, 0, 1);

function toDay(timeMs: number): number {
  return (timeMs - TIME_ORIGIN_MS) / DAY_MS;
}

function dayToMs(day: number): number {
  return TIME_ORIGIN_MS + day * DAY_MS;
}

export function latLonToVector3(
  lat: number,
  lon: number,
  radius: number,
  target = new THREE.Vector3(),
): THREE.Vector3 {
  const phi = (90 - lat) * DEG;
  const theta = (lon + 180) * DEG;
  const x = -radius * Math.sin(phi) * Math.cos(theta);
  const z = radius * Math.sin(phi) * Math.sin(theta);
  const y = radius * Math.cos(phi);
  return target.set(x, y, z);
}

export async function loadQuakeMeta(url: string): Promise<QuakeMeta> {
  const res = await fetch(url);
  if (!res.ok) throw new Error(`Failed to load ${url} (${res.status})`);
  return res.json() as Promise<QuakeMeta>;
}

/** Fast path: ArrayBuffer of Float32 lon,lat,depth,mag,day */
export async function loadQuakeBin(url: string): Promise<Float32Array> {
  const res = await fetch(url);
  if (!res.ok) throw new Error(`Failed to load ${url} (${res.status})`);
  const buf = await res.arrayBuffer();
  return new Float32Array(buf);
}

function createDiscTexture(): THREE.CanvasTexture {
  const size = 64;
  const canvas = document.createElement("canvas");
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext("2d")!;
  const cx = size / 2;
  const cy = size / 2;
  const r = size * 0.4;

  ctx.clearRect(0, 0, size, size);
  ctx.beginPath();
  ctx.arc(cx, cy, r, 0, Math.PI * 2);
  ctx.fillStyle = "#fff";
  ctx.fill();

  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  return texture;
}

/**
 * Build a GPU layer from packed bin (5 float32 per event).
 * Observed and forecast stay as SEPARATE layers / files.
 */
export function createQuakeLayerFromBin(
  packed: Float32Array,
  kind: "observed" | "forecast",
): QuakeLayer {
  // death scales filled later for forecast subsampling
  if (packed.length % 5 !== 0) {
    throw new Error(`Bad bin length ${packed.length} for ${kind}`);
  }

  const count = packed.length / 5;
  const positions = new Float32Array(count * 3);
  const mags = new Float32Array(count);
  const times = new Float32Array(count); // days since 1900
  const timeMsArr = new Float64Array(count);
  const deathPrefix = new Float64Array(count);
  const deathScale = new Float64Array(count);
  deathScale.fill(1);
  const tmp = new THREE.Vector3();

  let minTime = Infinity;
  let maxTime = -Infinity;

  for (let i = 0; i < count; i++) {
    const o = i * 5;
    const lon = packed[o];
    const lat = packed[o + 1];
    const mag = packed[o + 3];
    const day = packed[o + 4];
    const timeMs = dayToMs(day);

    latLonToVector3(lat, lon, SURFACE_RADIUS, tmp);
    positions[i * 3] = tmp.x;
    positions[i * 3 + 1] = tmp.y;
    positions[i * 3 + 2] = tmp.z;
    mags[i] = mag;
    times[i] = day;
    timeMsArr[i] = timeMs;
    if (timeMs < minTime) minTime = timeMs;
    if (timeMs > maxTime) maxTime = timeMs;
  }

  const rebuildDeathPrefix = () => {
    let deathSum = 0;
    for (let i = 0; i < count; i++) {
      deathSum += expectedDeathsFromMagnitude(mags[i]) * deathScale[i];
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
    "aMag",
    new THREE.BufferAttribute(mags, 1).setUsage(THREE.StaticDrawUsage),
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
    blending: THREE.NormalBlending,
    uniforms: {
      uMap: { value: createDiscTexture() },
      uTimeCursor: { value: toDay(minTime) },
      uWindowDays: { value: QUAKE_WINDOW_PRESENTATION_MS / DAY_MS },
      uPixelRatio: { value: Math.min(window.devicePixelRatio, 2) },
      uM5Pixels: { value: 2.8 },
    },
    vertexShader: /* glsl */ `
      attribute float aMag;
      attribute float aTime;

      uniform float uTimeCursor;
      uniform float uWindowDays;
      uniform float uPixelRatio;
      uniform float uM5Pixels;

      varying float vAlpha;
      varying vec3 vColor;

      vec3 magnitudeColor(float mag) {
        vec3 m5 = vec3(0.2, 0.86, 0.38);
        vec3 m6 = vec3(0.95, 0.82, 0.18);
        vec3 m7 = vec3(0.96, 0.42, 0.12);
        vec3 m75 = vec3(0.45, 0.02, 0.04);

        if (mag < 6.0) return mix(m5, m6, clamp((mag - 5.0), 0.0, 1.0));
        if (mag < 7.0) return mix(m6, m7, clamp((mag - 6.0), 0.0, 1.0));
        if (mag < 7.5) return mix(m7, m75, clamp((mag - 7.0) / 0.5, 0.0, 1.0));
        return m75;
      }

      void main() {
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
        float appear = smoothstep(0.0, 0.04, life);
        float fade = 1.0 - smoothstep(0.45, 1.0, life);
        float flash = exp(-life * 20.0);
        float limb = smoothstep(0.08, 0.28, facing);

        vColor = magnitudeColor(aMag);
        float magAlpha = mix(0.7, 0.95, smoothstep(5.0, 7.0, aMag));
        vAlpha = appear * fade * limb * mix(magAlpha, 1.0, flash * 0.35);

        float magScale = pow(10.0, 0.5 * (aMag - 5.0));
        float dist = max(-mvPosition.z, 1.0);
        float size = uM5Pixels * uPixelRatio * magScale * (3.5 / dist);
        gl_PointSize = clamp(size, 1.0, 120.0);
        gl_PointSize *= mix(1.0, 1.12, flash);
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
        if (alpha < 0.05) discard;
        gl_FragColor = vec4(vColor, alpha);
      }
    `,
  });

  const points = new THREE.Points(geometry, material);
  points.frustumCulled = false;
  points.renderOrder = kind === "forecast" ? 3 : 2;

  let windowMs = QUAKE_WINDOW_PRESENTATION_MS;

  return {
    points,
    setTimeCursor(timeMs: number) {
      material.uniforms.uTimeCursor.value = toDay(timeMs);
    },
    setVisibleWindowMs(ms: number) {
      windowMs = Math.max(DAY_MS * 0.01, ms);
      material.uniforms.uWindowDays.value = windowMs / DAY_MS;
    },
    getVisibleCount(timeMs: number) {
      const end = upperBound(timeMsArr, timeMs);
      const windowStart = timeMs - windowMs;
      const start = upperBound(timeMsArr, windowStart);
      return end - start;
    },
    getCumulativeDeaths(timeMs: number) {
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
    get windowMs() {
      return windowMs;
    },
    kind,
    dispose() {
      geometry.dispose();
      material.dispose();
      (material.uniforms.uMap.value as THREE.Texture).dispose();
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
