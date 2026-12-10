/**
 * Pedagogical forecast for Complex Systems presentations.
 *
 * Intentionally trains on FULL 1900→present yearly M≥5 counts, including the
 * detection-bias era, so extrapolated future counts often look unrealistically
 * high — a prompt for students to ask why.
 *
 * Spatial layout: bootstrap historical epicenters + jitter (not physics).
 *
 * Run: node scripts/generate-forecast.mjs
 */

import { readFile, writeFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = dirname(fileURLToPath(import.meta.url));
const HIST_PATH = join(__dirname, "../public/data/earthquakes-m5.json");
const OUT_PATH = join(__dirname, "../public/data/forecast-m5.json");

const FORECAST_END_YEAR = 2100;
/** Cap rendered points/year so the browser stays usable; stats use full model count. */
const MAX_RENDER_PER_YEAR = 4000;
const HIDDEN = 16;
const EPOCHS = 6000;
const LR = 0.008;

function mulberry32(seed) {
  let t = seed >>> 0;
  return () => {
    t += 0x6d2b79f5;
    let r = Math.imul(t ^ (t >>> 15), 1 | t);
    r ^= r + Math.imul(r ^ (r >>> 7), 61 | r);
    return ((r ^ (r >>> 14)) >>> 0) / 4294967296;
  };
}

function randn(rng) {
  const u = Math.max(rng(), 1e-9);
  const v = Math.max(rng(), 1e-9);
  return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * v);
}

function yearCounts(events) {
  const map = new Map();
  for (const e of events) {
    const y = new Date(e[4]).getUTCFullYear();
    map.set(y, (map.get(y) || 0) + 1);
  }
  return [...map.keys()]
    .sort((a, b) => a - b)
    .map((y) => ({ year: y, count: map.get(y) }));
}

/** year → feature that keeps growing (no [-1,1] tanh trap) */
function yearFeature(year) {
  return (year - 1900) / 50; // 1900→0, 1950→1, 2000→2, 2050→3
}

function relu(x) {
  return x > 0 ? x : 0;
}

/**
 * Tiny ReLU MLP on unbounded year feature → log(count).
 * ReLU + growing input extrapolates upward when early history taught a climb.
 */
function createMlp(rng, hidden) {
  const W1 = Array.from({ length: hidden }, () => randn(rng) * 0.35);
  const b1 = Array.from({ length: hidden }, () => randn(rng) * 0.05);
  const W2 = Array.from({ length: hidden }, () => randn(rng) * 0.35);
  let b2 = Math.log(200);

  function forward(x) {
    const h = new Array(hidden);
    const pre = new Array(hidden);
    for (let i = 0; i < hidden; i++) {
      pre[i] = W1[i] * x + b1[i];
      h[i] = relu(pre[i]);
    }
    let y = b2;
    for (let i = 0; i < hidden; i++) y += W2[i] * h[i];
    return { y, h, pre };
  }

  function train(xs, ys) {
    for (let epoch = 0; epoch < EPOCHS; epoch++) {
      let loss = 0;
      const idx = xs.map((_, i) => i);
      for (let i = idx.length - 1; i > 0; i--) {
        const j = Math.floor(rng() * (i + 1));
        [idx[i], idx[j]] = [idx[j], idx[i]];
      }

      for (const i of idx) {
        const x = xs[i];
        const target = ys[i];
        const { y, h, pre } = forward(x);
        const err = y - target;
        loss += err * err;
        const dy = 2 * err;

        for (let j = 0; j < hidden; j++) {
          const dH = pre[j] > 0 ? W2[j] * dy : 0;
          W2[j] -= LR * dy * h[j];
          W1[j] -= LR * dH * x;
          b1[j] -= LR * dH;
        }
        b2 -= LR * dy;
      }

      if (epoch % 1500 === 0) {
        console.log(`  epoch ${epoch} mse=${(loss / xs.length).toFixed(4)}`);
      }
    }
  }

  return {
    predict: (x) => forward(x).y,
    train,
  };
}

/** Closed-form log-linear baseline (also shown in meta for discussion) */
function fitLogLinear(series) {
  const n = series.length;
  let sx = 0;
  let sy = 0;
  let sxx = 0;
  let sxy = 0;
  for (const r of series) {
    const x = r.year;
    const y = Math.log(Math.max(1, r.count));
    sx += x;
    sy += y;
    sxx += x * x;
    sxy += x * y;
  }
  const b = (n * sxy - sx * sy) / (n * sxx - sx * sx);
  const a = (sy - b * sx) / n;
  return {
    a,
    b,
    predict(year) {
      return Math.exp(a + b * year);
    },
    growthPctPerYear: (Math.exp(b) - 1) * 100,
  };
}

function clampLat(lat) {
  return Math.min(89.5, Math.max(-89.5, lat));
}

function wrapLon(lon) {
  let x = lon;
  while (x > 180) x -= 360;
  while (x < -180) x += 360;
  return x;
}

async function main() {
  const hist = JSON.parse(await readFile(HIST_PATH, "utf8"));
  const events = hist.events;
  const series = yearCounts(events);
  const y0 = series[0].year;
  const y1 = series[series.length - 1].year;

  const xs = series.map((r) => yearFeature(r.year));
  const ys = series.map((r) => Math.log(Math.max(1, r.count)));

  console.log(
    `Training ReLU MLP on ${series.length} years (${y0}–${y1}) — full biased history...`,
  );
  const rng = mulberry32(42);
  const mlp = createMlp(rng, HIDDEN);
  mlp.train(xs, ys);

  const loglin = fitLogLinear(series);
  console.log(
    `Log-linear baseline growth ≈ ${loglin.growthPctPerYear.toFixed(2)} % / year`,
  );

  // Blend: mostly MLP, but mix in log-linear so extrapolation stays "too eager"
  // (pedagogy: detection-biased climb continues into the future).
  const lastHistYear = y1;
  const forecastStart = lastHistYear + 1;
  const yearly = [];
  for (let year = forecastStart; year <= FORECAST_END_YEAR; year++) {
    const mlpCount = Math.exp(mlp.predict(yearFeature(year)));
    const linCount = loglin.predict(year);
    // 55% MLP + 45% log-linear → keeps upward pressure from early catalog growth
    const count = Math.max(
      1,
      Math.round(0.55 * mlpCount + 0.45 * linCount),
    );
    const rendered = Math.min(count, MAX_RENDER_PER_YEAR);
    yearly.push({
      year,
      count,
      rendered,
      deathScale: count / rendered,
      mlp: Math.round(mlpCount),
      logLinear: Math.round(linCount),
    });
  }

  console.log("Forecast head:", yearly.slice(0, 4));
  console.log("Forecast tail:", yearly.slice(-3));

  const forecastEvents = [];
  const placeRng = mulberry32(7);

  for (const row of yearly) {
    const { year, rendered } = row;
    for (let i = 0; i < rendered; i++) {
      const src = events[Math.floor(placeRng() * events.length)];
      const [lon0, lat0, depth0, mag0] = src;

      const lat = clampLat(lat0 + randn(placeRng) * 1.25);
      const lon = wrapLon(lon0 + randn(placeRng) * 1.25);
      const depth = Math.max(0, depth0 + randn(placeRng) * 15);
      let mag = mag0 + randn(placeRng) * 0.15;
      mag = Math.min(9.1, Math.max(5.0, mag));

      const day = Math.floor(placeRng() * 365);
      const ms =
        Date.UTC(year, 0, 1) +
        day * 86400000 +
        Math.floor(placeRng() * 86400000);

      forecastEvents.push([
        Math.round(lon * 1000) / 1000,
        Math.round(lat * 1000) / 1000,
        Math.round(depth * 10) / 10,
        Math.round(mag * 100) / 100,
        ms,
      ]);
    }
  }

  forecastEvents.sort((a, b) => a[4] - b[4]);

  const payload = {
    source: "Pedagogical forecast — NOT scientific earthquake prediction",
    purpose:
      "Complex Systems: trained on full 1900–present M≥5 counts (detection bias included) so future rates can look unrealistically high. Locations = bootstrap of historical epicenters + jitter.",
    criticalQuestions: [
      "Proč model předpovídá růst počtu jevů?",
      "Je to seismická aktivita, nebo historie měření?",
      "Proč prostorový vzor vypadá jako Ring of Fire i v roce 2100?",
      "Co by se stalo, kdybychom trénovali jen na datech po 1980?",
      "Proč i při explodujícím počtu jevů nemusí 'oběti/populace' vypadat apokalypticky?",
    ],
    renderCapPerYear: MAX_RENDER_PER_YEAR,
    trainedOn: {
      minYear: y0,
      maxYear: y1,
      years: series.length,
      events: events.length,
      includesPreInstrumentalBias: true,
    },
    model: {
      type: "ReLU-MLP + log-linear blend",
      architecture: `yearFeature → ${HIDDEN} ReLU → log(count)`,
      blend: "0.55 * MLP + 0.45 * log-linear",
      logLinearGrowthPctPerYear: Number(loglin.growthPctPerYear.toFixed(3)),
    },
    historicalFit: series.map((r) => ({
      year: r.year,
      observed: r.count,
      mlp: Math.round(Math.exp(mlp.predict(yearFeature(r.year)))),
      logLinear: Math.round(loglin.predict(r.year)),
    })),
    yearlyForecast: yearly,
    forecastStartYear: forecastStart,
    forecastEndYear: FORECAST_END_YEAR,
    count: forecastEvents.length,
    fields: ["lon", "lat", "depthKm", "mag", "timeMs"],
    events: forecastEvents,
    generatedAt: new Date().toISOString(),
  };

  await writeFile(OUT_PATH, JSON.stringify(payload));
  console.log(
    `\nWrote ${forecastEvents.length} synthetic events (${forecastStart}–${FORECAST_END_YEAR}) → ${OUT_PATH}`,
  );
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
