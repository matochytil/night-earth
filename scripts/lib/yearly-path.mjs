/**
 * Shared stochastic yearly-count paths for forecasts / hindcasts.
 * Trend is anchored to recent catalog mean; residuals use AR(1) + multi-year cycle
 * so paths look like noisy natural series, not a smooth exponential.
 */

export function mulberry32(seed) {
  let t = seed >>> 0;
  return () => {
    t += 0x6d2b79f5;
    let r = Math.imul(t ^ (t >>> 15), 1 | t);
    r ^= r + Math.imul(r ^ (r >>> 7), 61 | r);
    return ((r ^ (r >>> 14)) >>> 0) / 4294967296;
  };
}

export function randn(rng) {
  const u = Math.max(rng(), 1e-9);
  const v = Math.max(rng(), 1e-9);
  return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * v);
}

export function yearCounts(events, timeIndex = 4) {
  const map = new Map();
  for (const e of events) {
    const y = new Date(e[timeIndex]).getUTCFullYear();
    map.set(y, (map.get(y) || 0) + 1);
  }
  const years = [...map.keys()].sort((a, b) => a - b);
  const out = [];
  for (let y = years[0]; y <= years[years.length - 1]; y++) {
    out.push({ year: y, count: map.get(y) || 0 });
  }
  return out;
}

export function dropIncompleteTail(series) {
  if (series.length < 4) return series;
  const body = series.slice(0, -1);
  const sorted = [...body.map((r) => r.count)].sort((a, b) => a - b);
  const med = sorted[Math.floor(sorted.length / 2)] || 1;
  let end = series.length;
  while (end > 3 && series[end - 1].count < med * 0.25) end--;
  return series.slice(0, end);
}

/** Prefer a modern window for anchoring (detection-stable era). */
export function recentWindow(series, preferFromYear, maxYears = 45) {
  const filtered = preferFromYear
    ? series.filter((r) => r.year >= preferFromYear)
    : series;
  const use = filtered.length >= 12 ? filtered : series;
  return use.slice(-Math.min(maxYears, use.length));
}

export function mean(arr) {
  if (!arr.length) return 0;
  return arr.reduce((s, x) => s + x, 0) / arr.length;
}

export function stdev(arr) {
  if (arr.length < 2) return 0;
  const m = mean(arr);
  return Math.sqrt(mean(arr.map((x) => (x - m) ** 2)));
}

export function ar1Rho(residuals) {
  if (residuals.length < 3) return 0.35;
  let num = 0;
  let den = 0;
  for (let i = 1; i < residuals.length; i++) {
    num += residuals[i] * residuals[i - 1];
    den += residuals[i - 1] * residuals[i - 1];
  }
  if (den < 1e-12) return 0.35;
  return Math.max(-0.2, Math.min(0.85, num / den));
}

export function fitLogLinear(series) {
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
  const b = (n * sxy - sx * sy) / (n * sxx - sx * sx || 1);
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

/**
 * Estimate noise / cycle params from recent log-counts around a slow trend.
 */
export function percentile(arr, p) {
  if (!arr.length) return 0;
  const s = [...arr].sort((a, b) => a - b);
  const i = (s.length - 1) * p;
  const lo = Math.floor(i);
  const hi = Math.ceil(i);
  if (lo === hi) return s[lo];
  return s[lo] * (hi - i) + s[hi] * (i - lo);
}

export function calibrateStochastic(recent, loglin) {
  const counts = recent.map((r) => r.count);
  const logMean = Math.log(Math.max(0.5, mean(counts)));
  const vsMean = recent.map((r) => Math.log(Math.max(0.5, r.count)) - logMean);
  // Cap σ so rare-event catalogs (tsunami) don't explode; floor so IBTrACS isn't flat
  const sigma = Math.min(0.30, Math.max(0.11, stdev(vsMean)));
  // Cap ρ — high persistence + growth → runaway sawtooth
  const rho = Math.min(0.55, Math.max(0.22, ar1Rho(vsMean)));
  // Multi-year cycle (~ENSO / quasi-biennial band), visible but not dominant
  const cycleAmp = Math.min(0.14, Math.max(0.05, sigma * 0.45));
  const period = 5.5 + (sigma > 0.22 ? 2.0 : 0.5); // ~5.5–7.5 yr
  // Long-term drift: keep most of the catalog slope (presentation, not attribution)
  // Positive fits → clear rise to 2100; negative (tornado) → mild decline OK
  let growthLog = loglin.b * 0.62;
  if (growthLog > 0) {
    growthLog = Math.min(0.011, Math.max(0.0035, growthLog)); // ~0.35–1.1 %/yr
  } else {
    growthLog = Math.max(-0.005, Math.min(-0.0005, growthLog));
  }
  const p95 = percentile(counts, 0.95);
  const m = mean(counts);
  // Absolute ceiling still exists, but high enough that ~75y of growth can show
  const countCeil = Math.max(p95 * 3.2, m * Math.exp(growthLog * 85) * 1.35);
  const countFloor = Math.max(1, m * 0.28);
  return {
    sigma,
    rho,
    cycleAmp,
    period,
    growthLog,
    countCeil,
    countFloor,
    anchor: m,
    loglinGrowthPct: loglin.growthPctPerYear,
  };
}

/**
 * Simulate yearly counts with AR(1) residuals + multi-year sinusoid.
 * direction: +1 forecast forward, -1 hindcast backward in time.
 */
export function simulateYearlyPath({
  startYear,
  endYear,
  anchorCount,
  cal,
  rng,
  direction = 1,
  /** Extra multiplicative fade per year when walking into the past (detection). */
  pastFadePerYear = 1,
}) {
  const yearly = [];
  const phase = rng() * Math.PI * 2;
  let eps = randn(rng) * cal.sigma * 0.5;
  const lo = Math.min(startYear, endYear);
  const hi = Math.max(startYear, endYear);
  const origin = direction > 0 ? lo : hi;

  const absCeil = cal.countCeil ?? Infinity;
  const absFloor = cal.countFloor ?? 1;
  // Soft-clip bound for AR state (~±2σ) — noise around rising trend, not runaway spikes
  const epsCap = cal.sigma * 2.0;

  for (let year = lo; year <= hi; year++) {
    const step = direction > 0 ? year - origin : origin - year;
    const fade =
      direction < 0 ? Math.pow(pastFadePerYear, step) : 1;
    const cycle = cal.cycleAmp * Math.sin((2 * Math.PI * year) / cal.period + phase);
    // Long-term drift in log-space (the rising / falling baseline)
    const drift = cal.growthLog * (direction > 0 ? year - origin : origin - year);
    const innov =
      cal.sigma * Math.sqrt(Math.max(1e-6, 1 - cal.rho * cal.rho)) * randn(rng);
    eps = cal.rho * eps + innov;
    eps = Math.tanh(eps / epsCap) * epsCap;
    const logMu =
      Math.log(Math.max(0.8, anchorCount * fade)) + drift + cycle;
    const trendLevel = Math.exp(logMu);
    let count = Math.round(Math.exp(logMu + eps));
    // Band relative to local trend (per-hazard overrides via cal.bandLo / bandHi)
    const bandLoMul = cal.bandLo ?? 0.55;
    const bandHiMul = cal.bandHi ?? 1.55;
    const bandLo = trendLevel * bandLoMul;
    const bandHi = trendLevel * bandHiMul;
    const loBound = direction < 0 ? 1 : Math.max(absFloor, bandLo);
    const hiBound = Math.min(absCeil, bandHi);
    count = Math.max(1, Math.round(Math.min(hiBound, Math.max(loBound, count))));
    yearly.push({
      year,
      count,
      trend: Math.round(trendLevel),
      residual: Number(eps.toFixed(3)),
    });
  }
  return yearly;
}

export function applyRenderCap(yearly, maxRenderPerYear) {
  return yearly.map((row) => {
    const rendered = Math.min(row.count, maxRenderPerYear);
    return {
      ...row,
      rendered,
      deathScale: row.count / Math.max(1, rendered),
    };
  });
}
