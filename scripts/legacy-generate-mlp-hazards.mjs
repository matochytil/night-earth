/**
 * MODEL 2 pro hazardy (cyklóny, povodně) — stejný blend jako u zemětřesení:
 *   N = 0.55 * exp(MLP) + 0.45 * exp(a + b*t)
 *
 * Podrobnější komentáře: scripts/legacy-generate-mlp-quakes.mjs
 * Run: node scripts/legacy-generate-mlp-hazards.mjs
 */

import { readFile, writeFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = dirname(fileURLToPath(import.meta.url));
const DATA = join(__dirname, "../public/data");
const FORECAST_END_YEAR = 2100;
const HIDDEN = 12;
const EPOCHS = 4500;
const LR = 0.01;

/** Generate extreme MLP paths for catalogs that were not on GitHub yet. */
const CONFIG = {
  cyclone: {
    seed: 303,
    maxRenderPerYear: 200,
    questions: [
      "IBTrACS před ~1970 je silně podhodnocený — proč MLP stejně „vidí“ růst?",
      "Je nárůst tropických cyklón klima, nebo satelitní detekce?",
      "Proč je křivka hladká bez meziročního šumu jako v katalogu?",
      "Co by se stalo, kdybychom trénovali jen na satelitní éře (od ~1980)?",
    ],
  },
  flood: {
    seed: 404,
    maxRenderPerYear: 400,
    questions: [
      "DFO katalog začíná ~1985 — jaký bias to vnáší do extrapolace do 2100?",
      "Proč MLP + log-lineár exploduje, když zohledníme detection climb?",
      "Proč model nemá meziroční volatilitu jako pozorované povodně?",
      "Je růst počtu hlášených povodní totéž co růst rizika?",
    ],
  },
};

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
  const years = [...map.keys()].sort((a, b) => a - b);
  // Fill gaps with 0 so detection-bias climb is visible
  const out = [];
  for (let y = years[0]; y <= years[years.length - 1]; y++) {
    out.push({ year: y, count: map.get(y) || 0 });
  }
  return out;
}

function yearFeature(year) {
  return (year - 1900) / 50;
}

function relu(x) {
  return x > 0 ? x : 0;
}

function createMlp(rng, hidden, logBias) {
  const W1 = Array.from({ length: hidden }, () => randn(rng) * 0.35);
  const b1 = Array.from({ length: hidden }, () => randn(rng) * 0.05);
  const W2 = Array.from({ length: hidden }, () => randn(rng) * 0.35);
  let b2 = logBias;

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
        console.log(`    epoch ${epoch} mse=${(loss / xs.length).toFixed(4)}`);
      }
    }
  }

  return { predict: (x) => forward(x).y, train };
}

function fitLogLinear(series) {
  const n = series.length;
  let sx = 0;
  let sy = 0;
  let sxx = 0;
  let sxy = 0;
  for (const r of series) {
    const x = r.year;
    const y = Math.log(Math.max(0.5, r.count));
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

async function forecastHazard(name) {
  const cfg = CONFIG[name];
  const hist = JSON.parse(await readFile(join(DATA, `${name}.json`), "utf8"));
  const events = hist.events;
  if (!events?.length) {
    console.warn(`  skip ${name}: no events`);
    return;
  }

  let series = yearCounts(events);
  // Flood catalog starts mid-1980s — pad sparse early years so MLP learns a
  // detection-bias climb (the pedagogical „extreme“ failure mode).
  if (name === "flood" && series[0].year > 1900) {
    const pad = [];
    for (let y = 1900; y < series[0].year; y++) {
      pad.push({ year: y, count: y < 1950 ? 1 : 3 });
    }
    series = [...pad, ...series];
  }
  const y0 = series[0].year;
  const y1 = series[series.length - 1].year;
  const meanCount =
    series.reduce((s, r) => s + r.count, 0) / Math.max(1, series.length);

  console.log(`\n=== ${name} (${events.length} events, ${y0}–${y1}) ===`);
  const rng = mulberry32(cfg.seed);
  const mlp = createMlp(rng, HIDDEN, Math.log(Math.max(1, meanCount)));
  const xs = series.map((r) => yearFeature(r.year));
  const ys = series.map((r) => Math.log(Math.max(0.5, r.count)));
  mlp.train(xs, ys);

  const loglin = fitLogLinear(series);
  console.log(
    `  log-linear growth ≈ ${loglin.growthPctPerYear.toFixed(2)} % / year`,
  );

  const forecastStart = y1 + 1;
  const yearly = [];
  for (let year = forecastStart; year <= FORECAST_END_YEAR; year++) {
    const mlpCount = Math.exp(mlp.predict(yearFeature(year)));
    const linCount = loglin.predict(year);
    const count = Math.max(
      1,
      Math.round(0.55 * mlpCount + 0.45 * linCount),
    );
    const rendered = Math.min(count, cfg.maxRenderPerYear);
    yearly.push({
      year,
      count,
      rendered,
      deathScale: count / rendered,
      mlp: Math.round(mlpCount),
      logLinear: Math.round(linCount),
    });
  }

  console.log("  head:", yearly.slice(0, 3));
  console.log("  tail:", yearly.slice(-2));

  const placeRng = mulberry32(cfg.seed + 99);
  const forecastEvents = [];
  for (const row of yearly) {
    for (let i = 0; i < row.rendered; i++) {
      const src = events[Math.floor(placeRng() * events.length)];
      const [lon0, lat0, inten0, deaths0] = src;
      const lat = clampLat(lat0 + randn(placeRng) * 1.5);
      const lon = wrapLon(lon0 + randn(placeRng) * 1.5);
      const intensity = Math.max(
        1,
        inten0 + randn(placeRng) * 0.25,
      );
      const deaths = Math.max(0, deaths0 * (0.7 + placeRng() * 0.6));
      const day = Math.floor(placeRng() * 365);
      const ms =
        Date.UTC(row.year, 0, 1) +
        day * 86400000 +
        Math.floor(placeRng() * 86400000);
      forecastEvents.push([
        Math.round(lon * 1000) / 1000,
        Math.round(lat * 1000) / 1000,
        Math.round(intensity * 100) / 100,
        Math.round(deaths * 10) / 10,
        ms,
      ]);
    }
  }
  forecastEvents.sort((a, b) => a[4] - b[4]);

  const payload = {
    name: `${name}-forecast-legacy`,
    source: `LEGACY extreme ${name} forecast — NOT scientific prediction`,
    purpose:
      "Pedagogický „špatný“ model: MLP + log-lineár na celém katalogu včetně detection bias → často explozivní hladký růst. Prostor = bootstrap historických bodů + jitter.",
    criticalQuestions: cfg.questions,
    renderCapPerYear: cfg.maxRenderPerYear,
    trainedOn: {
      minYear: y0,
      maxYear: y1,
      years: series.length,
      events: events.length,
      includesDetectionBias: true,
    },
    model: {
      type: "ReLU-MLP + log-linear blend",
      blend: "0.55 * MLP + 0.45 * log-linear",
      logLinearGrowthPctPerYear: Number(loglin.growthPctPerYear.toFixed(3)),
      variant: "legacy-extreme",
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
    fields: ["lon", "lat", "intensity", "deaths", "timeMs"],
    events: forecastEvents,
    generatedAt: new Date().toISOString(),
  };

  const out = join(DATA, `${name}-forecast-legacy.json`);
  await writeFile(out, JSON.stringify(payload));
  console.log(
    `  wrote ${forecastEvents.length} events → ${name}-forecast-legacy.json`,
  );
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
