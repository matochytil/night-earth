/**
 * Earthquake M≥5 yearly forecast → 2100 with believable stochastic paths.
 *
 * Anchors to the modern instrumental window (post-1975), mild growth,
 * AR(1) residuals + multi-year cycle — not a smooth exponential explosion.
 *
 * Spatial layout: bootstrap historical epicenters + jitter.
 *
 * Run: node scripts/generate-forecast.mjs
 */

import { readFile, writeFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import {
  applyRenderCap,
  calibrateStochastic,
  dropIncompleteTail,
  fitLogLinear,
  mulberry32,
  randn,
  recentWindow,
  simulateYearlyPath,
  yearCounts,
} from "./lib/yearly-path.mjs";

const __dirname = dirname(fileURLToPath(import.meta.url));
const HIST_PATH = join(__dirname, "../public/data/earthquakes-m5.json");
const OUT_PATH = join(__dirname, "../public/data/forecast-m5.json");

const FORECAST_END_YEAR = 2100;
const MAX_RENDER_PER_YEAR = 4000;
/** Modern catalog window for anchoring (after major detection step-up). */
const PREFER_FROM_YEAR = 1975;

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
  const series = dropIncompleteTail(yearCounts(events));
  const y0 = series[0].year;
  const y1 = series[series.length - 1].year;
  const recent = recentWindow(series, PREFER_FROM_YEAR, 50);
  const loglin = fitLogLinear(recent);
  const cal = calibrateStochastic(recent, loglin);
  // Quakes: visible long-term rise for pedagogy, but far below old explosive fits
  cal.growthLog = Math.max(0.004, Math.min(0.008, Math.max(cal.growthLog, 0.005)));

  console.log(
    `Quake forecast: catalog ${y0}–${y1}, anchor ${recent[0].year}–${recent.at(-1).year}`,
  );
  console.log(
    `  anchor≈${cal.anchor.toFixed(0)}  σ=${cal.sigma.toFixed(3)}  ρ=${cal.rho.toFixed(2)}  growth=${(cal.growthLog * 100).toFixed(2)}%/yr`,
  );

  const rng = mulberry32(42);
  const forecastRaw = simulateYearlyPath({
    startYear: y1 + 1,
    endYear: FORECAST_END_YEAR,
    anchorCount: cal.anchor,
    cal,
    rng,
    direction: 1,
  });

  const lastMean =
    series.slice(-5).reduce((s, r) => s + r.count, 0) / Math.min(5, series.length);
  for (let i = 0; i < Math.min(8, forecastRaw.length); i++) {
    const w = 1 - (i + 1) / 9;
    forecastRaw[i].count = Math.max(
      1,
      Math.round(w * lastMean + (1 - w) * forecastRaw[i].count),
    );
  }

  const yearly = applyRenderCap(forecastRaw, MAX_RENDER_PER_YEAR);
  console.log("Forecast head:", yearly.slice(0, 4));
  console.log("Forecast mid:", yearly[Math.floor(yearly.length / 2)]);
  console.log("Forecast tail:", yearly.slice(-3));

  const placeRng = mulberry32(7);
  const forecastEvents = [];
  for (const row of yearly) {
    for (let i = 0; i < row.rendered; i++) {
      const src = events[Math.floor(placeRng() * events.length)];
      const [lon0, lat0, depth0, mag0] = src;
      const lat = clampLat(lat0 + randn(placeRng) * 1.25);
      const lon = wrapLon(lon0 + randn(placeRng) * 1.25);
      const depth = Math.max(0, depth0 + randn(placeRng) * 15);
      let mag = mag0 + randn(placeRng) * 0.15;
      mag = Math.min(9.1, Math.max(5.0, mag));
      const day = Math.floor(placeRng() * 365);
      const ms =
        Date.UTC(row.year, 0, 1) +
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
    source: "Stochastic pedagogical forecast — NOT scientific earthquake prediction",
    purpose:
      "Believable M≥5 yearly paths after the instrumental era: recent-window anchor, mild growth, AR(1) noise + multi-year cycle. Still useful to ask what is detection vs activity.",
    criticalQuestions: [
      "Proč kotvíme predikci na datech po ~1975?",
      "Proč má forecast meziroční volatilitu podobnou katalogu?",
      "Proč prostorový vzor vypadá jako Ring of Fire i v roce 2100?",
      "Co by se stalo bez AR(1) šumu — jen hladký trend?",
      "Jaký podíl obětí/populace dává i „klidná“ stacionární predikce?",
    ],
    renderCapPerYear: MAX_RENDER_PER_YEAR,
    trainedOn: {
      minYear: y0,
      maxYear: y1,
      anchorWindow: [recent[0].year, recent.at(-1).year],
      years: series.length,
      events: events.length,
      includesPreInstrumentalBias: true,
    },
    model: {
      type: "anchored-log-trend + AR(1) + multi-year cycle",
      sigmaLog: Number(cal.sigma.toFixed(4)),
      ar1Rho: Number(cal.rho.toFixed(3)),
      cycleYears: Number(cal.period.toFixed(2)),
      growthLogPerYear: Number(cal.growthLog.toFixed(5)),
      rawLogLinearGrowthPct: Number(cal.loglinGrowthPct.toFixed(3)),
    },
    yearlyForecast: yearly,
    forecastStartYear: y1 + 1,
    forecastEndYear: FORECAST_END_YEAR,
    count: forecastEvents.length,
    fields: ["lon", "lat", "depthKm", "mag", "timeMs"],
    events: forecastEvents,
    generatedAt: new Date().toISOString(),
  };

  await writeFile(OUT_PATH, JSON.stringify(payload));
  console.log(
    `\nWrote ${forecastEvents.length} synthetic events (${y1 + 1}–${FORECAST_END_YEAR}) → ${OUT_PATH}`,
  );
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
