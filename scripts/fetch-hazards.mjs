/**
 * Fetch hazard catalogs for the globe:
 *  - Tsunami  → NOAA NCEI Global Historical Tsunami Database (EONET has none)
 *  - Tornado  → NOAA SPC actual tornadoes (EONET ≈ empty)
 *  - Hurricane→ NASA EONET severeStorms filtered by title (hurricane / typhoon)
 *
 * Compact event: [lon, lat, intensity, deaths, timeMs]
 * intensity is a visual proxy (water height m / EF / storm class).
 *
 * Run: node scripts/fetch-hazards.mjs
 */

import { mkdir, writeFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = dirname(fileURLToPath(import.meta.url));
const DATA = join(__dirname, "../public/data");
const UA = "night-earth/1.0 (https://github.com/matochytil/night-earth)";

const SPC_CANDIDATES = [
  "https://www.spc.noaa.gov/wcm/data/1950-2025_actual_tornadoes.csv",
  "https://www.spc.noaa.gov/wcm/data/1950-2024_actual_tornadoes.csv",
  "https://www.spc.noaa.gov/wcm/data/1950-2023_actual_tornadoes.csv",
];

/** NCEI order-of-magnitude → midpoint estimate */
function orderToCount(order) {
  if (!Number.isFinite(order) || order <= 0) return 0;
  // 1→~1–50, 2→~50–100, 3→~100–1000, 4→~1000–10000 ...
  return Math.pow(10, order - 1) * 5;
}

function utcMs(y, m = 1, d = 1, hh = 0, mm = 0, ss = 0) {
  return Date.UTC(y, (m || 1) - 1, d || 1, hh || 0, mm || 0, Math.floor(ss || 0));
}

function round3(n) {
  return Math.round(n * 1000) / 1000;
}

async function fetchJson(url) {
  const res = await fetch(url, { headers: { "User-Agent": UA } });
  if (!res.ok) throw new Error(`${url} → ${res.status}`);
  return res.json();
}

async function fetchText(url) {
  const res = await fetch(url, { headers: { "User-Agent": UA } });
  if (!res.ok) throw new Error(`${url} → ${res.status}`);
  return res.text();
}

// ─── Tsunami (NOAA NCEI) ───────────────────────────────────────────────────

async function fetchTsunamis() {
  const base =
    "https://www.ngdc.noaa.gov/hazel/hazard-service/api/v1/tsunamis/events";
  const itemsPerPage = 200;
  const first = await fetchJson(
    `${base}?minYear=1900&maxYear=2100&itemsPerPage=${itemsPerPage}&page=1`,
  );
  const totalPages = first.totalPages ?? 1;
  const all = [...(first.items ?? [])];
  console.log(`  Tsunami page 1/${totalPages} (${all.length})`);

  for (let page = 2; page <= totalPages; page++) {
    const data = await fetchJson(
      `${base}?minYear=1900&maxYear=2100&itemsPerPage=${itemsPerPage}&page=${page}`,
    );
    all.push(...(data.items ?? []));
    if (page % 20 === 0 || page === totalPages) {
      console.log(`  Tsunami page ${page}/${totalPages} (total ${all.length})`);
    }
  }

  const events = [];
  for (const it of all) {
    // 3 = probable, 4 = definite
    if ((it.eventValidity ?? 0) < 3) continue;
    const lon = it.longitude;
    const lat = it.latitude;
    if (!Number.isFinite(lon) || !Number.isFinite(lat)) continue;
    if (!Number.isFinite(it.year)) continue;

    const timeMs = utcMs(
      it.year,
      it.month,
      it.day,
      it.hour,
      it.minute,
      it.second,
    );
    const height = Number.isFinite(it.maxWaterHeight) ? it.maxWaterHeight : 0.5;
    const deaths =
      it.deathsTotal ??
      it.deaths ??
      orderToCount(it.deathsAmountOrderTotal ?? it.deathsAmountOrder) ??
      0;
    // intensity ≈ log-scaled water height for point size
    const intensity = Math.min(9, Math.log10(1 + Math.max(height, 0.05)) * 4 + 1);

    events.push([
      round3(lon),
      round3(lat),
      round3(intensity),
      Math.max(0, Number(deaths) || 0),
      timeMs,
    ]);
  }

  events.sort((a, b) => a[4] - b[4]);
  return {
    name: "tsunami",
    source: {
      name: "NOAA NCEI Global Historical Tsunami Database",
      api: "https://www.ngdc.noaa.gov/hazel/hazard-service/api/v1/tsunamis/events",
      note: "EONET has no tsunami category — NCEI is the authoritative catalog.",
      filter: "eventValidity ≥ 3 (probable/definite), year ≥ 1900",
    },
    events,
  };
}

// ─── Tornadoes (SPC) ───────────────────────────────────────────────────────

function parseCsvLine(line) {
  const out = [];
  let cur = "";
  let inQ = false;
  for (let i = 0; i < line.length; i++) {
    const c = line[i];
    if (c === '"') {
      inQ = !inQ;
      continue;
    }
    if (c === "," && !inQ) {
      out.push(cur);
      cur = "";
      continue;
    }
    cur += c;
  }
  out.push(cur);
  return out;
}

async function fetchTornadoes() {
  let text = null;
  let used = null;
  for (const url of SPC_CANDIDATES) {
    try {
      text = await fetchText(url);
      used = url;
      break;
    } catch (err) {
      console.warn(`  SPC miss ${url}: ${err.message}`);
    }
  }
  if (!text) throw new Error("No SPC tornado CSV available");

  const lines = text.split(/\r?\n/).filter(Boolean);
  const header = parseCsvLine(lines[0]).map((h) => h.trim().toLowerCase());
  const idx = Object.fromEntries(header.map((h, i) => [h, i]));

  const col = (...names) => {
    for (const n of names) if (n in idx) return idx[n];
    return -1;
  };

  const iYr = col("yr", "year");
  const iMo = col("mo", "month");
  const iDy = col("dy", "day");
  const iHr = col("hr", "hour", "time");
  const iMag = col("mag", "ef");
  const iFat = col("fat", "fatalities", "deaths");
  const iSlat = col("slat", "lat", "start_lat");
  const iSlon = col("slon", "lon", "start_lon");

  if (iYr < 0 || iMag < 0 || iSlat < 0 || iSlon < 0) {
    throw new Error(`SPC CSV missing columns: ${header.join(",")}`);
  }

  /** Keep EF/F ≥ 2 so the globe stays readable (full catalog is ~70k). */
  const MIN_EF = 2;
  const events = [];

  for (let li = 1; li < lines.length; li++) {
    const cols = parseCsvLine(lines[li]);
    const yr = Number(cols[iYr]);
    const mag = Number(cols[iMag]);
    const lat = Number(cols[iSlat]);
    const lon = Number(cols[iSlon]);
    if (!Number.isFinite(yr) || !Number.isFinite(mag) || mag < MIN_EF) continue;
    if (!Number.isFinite(lat) || !Number.isFinite(lon)) continue;
    if (Math.abs(lat) > 90 || Math.abs(lon) > 180) continue;

    const mo = iMo >= 0 ? Number(cols[iMo]) || 1 : 1;
    const dy = iDy >= 0 ? Number(cols[iDy]) || 1 : 1;
    let hh = 12;
    if (iHr >= 0) {
      const raw = cols[iHr];
      // SPC often uses HHMM integer
      const n = Number(raw);
      if (Number.isFinite(n)) hh = n >= 100 ? Math.floor(n / 100) : n;
    }
    const fat = iFat >= 0 ? Number(cols[iFat]) : 0;
    const deaths = Number.isFinite(fat) && fat > 0 ? fat : expectedTornadoDeaths(mag);
    const timeMs = utcMs(yr, mo, dy, hh);

    events.push([
      round3(lon),
      round3(lat),
      round3(mag),
      deaths,
      timeMs,
    ]);
  }

  events.sort((a, b) => a[4] - b[4]);
  return {
    name: "tornado",
    source: {
      name: "NOAA SPC Severe Weather Database — actual tornadoes",
      url: used,
      note: "EONET severeStorms contains almost no tornadoes.",
      filter: `EF/F ≥ ${MIN_EF}`,
    },
    events,
  };
}

/** Pedagogical prior when SPC fat=0 (most tornadoes). */
function expectedTornadoDeaths(ef) {
  // EF2≈0.3, EF3≈3, EF4≈30, EF5≈300 — rough US averages
  return 0.3 * Math.pow(10, Math.max(0, ef - 2));
}

// ─── Hurricanes (EONET) ────────────────────────────────────────────────────

function classifyStormTitle(title) {
  const t = title || "";
  if (/tornado/i.test(t)) return null; // handled by SPC
  if (/hurricane/i.test(t)) return { kind: "hurricane", intensity: 4.5 };
  if (/super\s*typhoon/i.test(t)) return { kind: "hurricane", intensity: 5.2 };
  if (/typhoon/i.test(t)) return { kind: "hurricane", intensity: 4.5 };
  return null; // tropical cyclones / storms deferred
}

function geomToLonLat(geometry) {
  if (!geometry) return null;
  // EONET: geometry is array of {date, type, coordinates}
  const list = Array.isArray(geometry) ? geometry : [geometry];
  for (const g of list) {
    if (!g) continue;
    if (g.type === "Point" && Array.isArray(g.coordinates)) {
      const [lon, lat] = g.coordinates;
      if (Number.isFinite(lon) && Number.isFinite(lat)) return [lon, lat];
    }
    if (g.type === "Polygon" && Array.isArray(g.coordinates?.[0])) {
      const ring = g.coordinates[0];
      let sx = 0;
      let sy = 0;
      let n = 0;
      for (const pt of ring) {
        if (Array.isArray(pt) && Number.isFinite(pt[0]) && Number.isFinite(pt[1])) {
          sx += pt[0];
          sy += pt[1];
          n++;
        }
      }
      if (n) return [sx / n, sy / n];
    }
  }
  return null;
}

function firstEventTimeMs(ev) {
  const geos = ev.geometry;
  if (Array.isArray(geos) && geos[0]?.date) {
    const t = Date.parse(geos[0].date);
    if (Number.isFinite(t)) return t;
  }
  if (ev.closed) {
    const t = Date.parse(ev.closed);
    if (Number.isFinite(t)) return t;
  }
  return null;
}

async function fetchHurricanes() {
  // Pull all severe storms (open+closed); higher limit reaches late-1990s archive
  const limit = 5000;
  const url = `https://eonet.gsfc.nasa.gov/api/v3/events?category=severeStorms&status=all&limit=${limit}`;
  const data = await fetchJson(url);
  const list = data.events ?? [];
  console.log(`  EONET severeStorms: ${list.length}`);

  const events = [];
  const seen = new Set();

  for (const ev of list) {
    const cls = classifyStormTitle(ev.title);
    if (!cls) continue;
    const ll = geomToLonLat(ev.geometry);
    if (!ll) continue;
    const timeMs = firstEventTimeMs(ev);
    if (!Number.isFinite(timeMs)) continue;

    // Dedupe by title+year (EONET sometimes re-lists)
    const key = `${ev.title}|${new Date(timeMs).getUTCFullYear()}`;
    if (seen.has(key)) continue;
    seen.add(key);

    const deaths = expectedHurricaneDeaths(cls.intensity);
    events.push([
      round3(ll[0]),
      round3(ll[1]),
      round3(cls.intensity),
      deaths,
      timeMs,
    ]);
  }

  events.sort((a, b) => a[4] - b[4]);
  return {
    name: "hurricane",
    source: {
      name: "NASA EONET v3 — severeStorms (Hurricane / Typhoon titles)",
      api: "https://eonet.gsfc.nasa.gov/api/v3/events?category=severeStorms&status=all",
      note: "Satellite-era catalog; tropical cyclones deferred to next pass.",
      filter: "title matches Hurricane / Typhoon / Super Typhoon",
    },
    events,
  };
}

function expectedHurricaneDeaths(intensity) {
  // Rough global mean fatalities per named major storm (teaching prior)
  return 40 * Math.pow(10, (intensity - 4) * 0.8);
}

// ─── Main ──────────────────────────────────────────────────────────────────

async function writeDataset(ds) {
  const path = join(DATA, `${ds.name}.json`);
  const payload = {
    name: ds.name,
    generatedAt: new Date().toISOString(),
    count: ds.events.length,
    source: ds.source,
    fields: ["lon", "lat", "intensity", "deaths", "timeMs"],
    events: ds.events,
  };
  await writeFile(path, JSON.stringify(payload));
  const minT = ds.events[0]?.[4];
  const maxT = ds.events[ds.events.length - 1]?.[4];
  console.log(
    `✓ ${ds.name}: ${ds.events.length} events` +
      (minT
        ? ` (${new Date(minT).getUTCFullYear()}→${new Date(maxT).getUTCFullYear()})`
        : ""),
  );
}

async function main() {
  await mkdir(DATA, { recursive: true });

  console.log("Fetching tsunamis (NOAA NCEI)…");
  const tsunami = await fetchTsunamis();
  await writeDataset(tsunami);

  console.log("Fetching tornadoes (SPC)…");
  const tornado = await fetchTornadoes();
  await writeDataset(tornado);

  console.log("Fetching hurricanes (EONET)…");
  const hurricane = await fetchHurricanes();
  await writeDataset(hurricane);

  console.log("Done.");
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
