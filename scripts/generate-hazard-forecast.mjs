/**
 * Stochastic hazard forecasts / hindcasts → believable yearly paths.
 *
 * - Anchor to recent catalog mean (detection-stable window when set)
 * - Mild dampened growth (not explosive MLP extrapolations)
 * - AR(1) residuals + multi-year cycle for year-to-year variability
 * - Optional hindcast with detection fade into the past
 *
 * Run: node scripts/generate-hazard-forecast.mjs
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
const DATA = join(__dirname, "../public/data");
const FORECAST_END_YEAR = 2100;

const CONFIG = {
  tsunami: {
    seed: 101,
    maxRenderPerYear: 80,
    preferFromYear: 1980,
    minGrowthLog: 0.0055,
    questions: [
      "Proč model přidává meziroční šum, když trend je slabý?",
      "Je nárůst po 1980 lepší detekce, nebo více tsunami?",
      "Proč prostorový vzor zůstává u subdukčních zón?",
    ],
  },
  tornado: {
    seed: 202,
    maxRenderPerYear: 450,
    preferFromYear: 1950,
    hindcastToYear: 1900,
    pastFadePerYear: 0.985,
    // SPC EF≥2 swings hard year-to-year — match catalog amplitude (peaks ~300+)
    sigmaScale: 1.85,
    cycleScale: 1.6,
    sigmaCap: 0.50,
    bandLo: 0.38,
    bandHi: 2.2,
    questions: [
      "Proč SPC začíná 1950 — co hindcast do 1900 znamená?",
      "Proč jsou roční počty tornád tak volatilní?",
      "Je klesající trend reálný, nebo změna hlášení / EF škály?",
    ],
  },
  cyclone: {
    seed: 303,
    maxRenderPerYear: 220,
    preferFromYear: 1980,
    // Satellite-era fit is almost flat — keep a clear pedagogical rise
    minGrowthLog: 0.0045,
    questions: [
      "Proč kotvíme trend na satelitní éře (od ~1980)?",
      "Jaký vliv má meziroční AR(1) šum na „uvěřitelnost“?",
      "Je mírný růst klima, nebo zbytek detection bias?",
    ],
  },
  flood: {
    seed: 404,
    maxRenderPerYear: 420,
    preferFromYear: 1985,
    minGrowthLog: 0.006,
    hindcastToYear: 1900,
    pastFadePerYear: 0.975,
    questions: [
      "Proč hindcast do 1900 klesá (detection fade)?",
      "Proč forecast drží podobnou volatilitu jako DFO katalog?",
      "Jak se liší počet eventů od skutečných obětí?",
    ],
  },
};

function clampLat(lat) {
  return Math.min(89.5, Math.max(-89.5, lat));
}

function wrapLon(lon) {
  let x = lon;
  while (x > 180) x -= 360;
  while (x < -180) x += 360;
  return x;
}

function placeEvents(events, yearly, placeRng) {
  const out = [];
  for (const row of yearly) {
    for (let i = 0; i < row.rendered; i++) {
      const src = events[Math.floor(placeRng() * events.length)];
      const [lon0, lat0, inten0, deaths0] = src;
      const lat = clampLat(lat0 + randn(placeRng) * 1.5);
      const lon = wrapLon(lon0 + randn(placeRng) * 1.5);
      const intensity = Math.max(1, inten0 + randn(placeRng) * 0.25);
      const deaths = Math.max(0, deaths0 * (0.7 + placeRng() * 0.6));
      const day = Math.floor(placeRng() * 365);
      const ms =
        Date.UTC(row.year, 0, 1) +
        day * 86400000 +
        Math.floor(placeRng() * 86400000);
      out.push([
        Math.round(lon * 1000) / 1000,
        Math.round(lat * 1000) / 1000,
        Math.round(intensity * 100) / 100,
        Math.round(deaths * 10) / 10,
        ms,
      ]);
    }
  }
  out.sort((a, b) => a[4] - b[4]);
  return out;
}

async function writePayload(name, suffix, payload) {
  const file = `${name}-${suffix}.json`;
  await writeFile(join(DATA, file), JSON.stringify(payload));
  console.log(`  wrote ${payload.count} events → ${file}`);
}

async function forecastHazard(name) {
  const cfg = CONFIG[name];
  const hist = JSON.parse(await readFile(join(DATA, `${name}.json`), "utf8"));
  const events = hist.events;
  if (!events?.length) {
    console.warn(`  skip ${name}: no events`);
    return;
  }

  const series = dropIncompleteTail(yearCounts(events));
  const y0 = series[0].year;
  const y1 = series[series.length - 1].year;
  const recent = recentWindow(series, cfg.preferFromYear, 45);
  const loglin = fitLogLinear(recent);
  const cal = calibrateStochastic(recent, loglin);
  if (cfg.minGrowthLog != null) {
    cal.growthLog = Math.max(cfg.minGrowthLog, cal.growthLog);
    // Recompute absolute ceiling so the stronger drift can actually show
    cal.countCeil = Math.max(
      cal.countCeil,
      cal.anchor * Math.exp(cal.growthLog * 85) * 1.4,
    );
  }
  if (cfg.maxGrowthLog != null) {
    cal.growthLog = Math.min(cfg.maxGrowthLog, cal.growthLog);
  }
  if (cfg.sigmaScale != null) {
    const cap = cfg.sigmaCap ?? 0.45;
    cal.sigma = Math.min(cap, cal.sigma * cfg.sigmaScale);
  }
  if (cfg.cycleScale != null) {
    cal.cycleAmp = Math.min(0.28, cal.cycleAmp * cfg.cycleScale);
  }
  if (cfg.bandLo != null) cal.bandLo = cfg.bandLo;
  if (cfg.bandHi != null) cal.bandHi = cfg.bandHi;
  // Room for tornado-like spikes above recent mean
  if (cfg.sigmaScale != null) {
    const histMax = Math.max(...series.map((r) => r.count));
    cal.countCeil = Math.max(cal.countCeil, cal.anchor * 2.9, histMax * 0.95);
    cal.countFloor = Math.max(1, cal.anchor * 0.15);
    // Slightly less AR persistence → sharper year-to-year jumps like SPC
    cal.rho = Math.min(cal.rho, 0.22);
  }
  const rng = mulberry32(cfg.seed);

  console.log(`\n=== ${name} (catalog ${y0}–${y1}, anchor window ${recent[0].year}–${recent.at(-1).year}) ===`);
  console.log(
    `  anchor≈${cal.anchor.toFixed(1)}  σ_log=${cal.sigma.toFixed(3)}  ρ=${cal.rho.toFixed(2)}  growth≈${(cal.growthLog * 100).toFixed(2)}%/yr  cycle=${cal.period.toFixed(1)}y`,
  );

  // ── Forward forecast ────────────────────────────────────────────────────
  const forecastRaw = simulateYearlyPath({
    startYear: y1 + 1,
    endYear: FORECAST_END_YEAR,
    anchorCount: cal.anchor,
    cal,
    rng,
    direction: 1,
  });
  // Soft-start: blend first years toward last observed counts
  const lastObs = series.slice(-5).map((r) => r.count);
  const lastMean = lastObs.reduce((s, x) => s + x, 0) / lastObs.length;
  for (let i = 0; i < Math.min(6, forecastRaw.length); i++) {
    const w = 1 - (i + 1) / 7;
    forecastRaw[i].count = Math.max(
      1,
      Math.round(w * lastMean + (1 - w) * forecastRaw[i].count),
    );
  }
  const yearly = applyRenderCap(forecastRaw, cfg.maxRenderPerYear);
  console.log("  forecast head:", yearly.slice(0, 3));
  console.log("  forecast mid:", yearly[Math.floor(yearly.length / 2)]);
  console.log("  forecast tail:", yearly.slice(-2));

  const forecastEvents = placeEvents(events, yearly, mulberry32(cfg.seed + 99));
  await writePayload(name, "forecast", {
    name: `${name}-forecast`,
    source: `Stochastic ${name} forecast — pedagogical, not operational`,
    purpose:
      "Believable yearly paths: recent-era anchor + mild growth + AR(1) noise + multi-year cycle. Spatial bootstrap of catalog events.",
    criticalQuestions: cfg.questions,
    renderCapPerYear: cfg.maxRenderPerYear,
    trainedOn: {
      minYear: y0,
      maxYear: y1,
      anchorWindow: [recent[0].year, recent.at(-1).year],
      events: events.length,
    },
    model: {
      type: "anchored-log-trend + AR(1) + multi-year cycle",
      sigmaLog: Number(cal.sigma.toFixed(4)),
      ar1Rho: Number(cal.rho.toFixed(3)),
      cycleYears: Number(cal.period.toFixed(2)),
      cycleAmpLog: Number(cal.cycleAmp.toFixed(4)),
      growthLogPerYear: Number(cal.growthLog.toFixed(5)),
      rawLogLinearGrowthPct: Number(cal.loglinGrowthPct.toFixed(3)),
    },
    yearlyForecast: yearly,
    forecastStartYear: y1 + 1,
    forecastEndYear: FORECAST_END_YEAR,
    count: forecastEvents.length,
    fields: ["lon", "lat", "intensity", "deaths", "timeMs"],
    events: forecastEvents,
    generatedAt: new Date().toISOString(),
  });

  // ── Hindcast ────────────────────────────────────────────────────────────
  if (cfg.hindcastToYear != null && cfg.hindcastToYear < y0) {
    const hindRaw = simulateYearlyPath({
      startYear: cfg.hindcastToYear,
      endYear: y0 - 1,
      anchorCount: cal.anchor,
      // No forward growth into the past — only detection fade + noise/cycle
      cal: { ...cal, growthLog: 0 },
      rng: mulberry32(cfg.seed + 11),
      direction: -1,
      pastFadePerYear: cfg.pastFadePerYear ?? 0.98,
    });
    // Soft-end near catalog start (match early observed mean)
    const earlyMean =
      series.slice(0, 5).reduce((s, r) => s + r.count, 0) /
      Math.min(5, series.length);
    for (let i = 0; i < Math.min(5, hindRaw.length); i++) {
      const idx = hindRaw.length - 1 - i;
      const w = 1 - (i + 1) / 6;
      hindRaw[idx].count = Math.max(
        1,
        Math.round(w * earlyMean + (1 - w) * hindRaw[idx].count),
      );
    }

    const hindYearly = applyRenderCap(hindRaw, cfg.maxRenderPerYear);
    console.log("  hindcast head:", hindYearly.slice(0, 3));
    console.log("  hindcast near catalog:", hindYearly.slice(-3));

    const hindEvents = placeEvents(events, hindYearly, mulberry32(cfg.seed + 77));
    await writePayload(name, "hindcast", {
      name: `${name}-hindcast`,
      source: `Stochastic ${name} hindcast — not a historical reconstruction`,
      purpose:
        "Fill pre-catalog years with faded + noisy paths so the layer does not pop in. Detection fade + AR(1)/cycle.",
      criticalQuestions: cfg.questions,
      renderCapPerYear: cfg.maxRenderPerYear,
      trainedOn: {
        minYear: y0,
        maxYear: y1,
        anchorWindow: [recent[0].year, recent.at(-1).year],
        events: events.length,
      },
      model: {
        type: "anchored-log-trend + AR(1) + cycle + past detection fade",
        pastFadePerYear: cfg.pastFadePerYear ?? 0.98,
        sigmaLog: Number(cal.sigma.toFixed(4)),
        ar1Rho: Number(cal.rho.toFixed(3)),
      },
      yearlyForecast: hindYearly,
      forecastStartYear: cfg.hindcastToYear,
      forecastEndYear: y0 - 1,
      count: hindEvents.length,
      fields: ["lon", "lat", "intensity", "deaths", "timeMs"],
      events: hindEvents,
      generatedAt: new Date().toISOString(),
    });
  }
}

async function main() {
  for (const name of Object.keys(CONFIG)) {
    await forecastHazard(name);
  }
  console.log("\nDone.");
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
