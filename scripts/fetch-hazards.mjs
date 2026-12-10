/**
 * Fetch hazard catalogs for the globe:
 *  - Tsunami  → NOAA NCEI Global Historical Tsunami Database
 *  - Tornado  → NOAA SPC actual tornadoes
 *  - Cyclone  → IBTrACS (replaces EONET hurricanes — no duplication)
 *  - Flood    → NASA EONET floods
 *
 * Compact event: [lon, lat, intensity, deaths, timeMs]
 *
 * Run: node scripts/fetch-hazards.mjs
 * Optional: node scripts/fetch-hazards.mjs cyclone flood
 */

import { mkdir, writeFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { Readable } from "node:stream";
import readline from "node:readline";
import { spawnSync } from "node:child_process";
import { existsSync } from "node:fs";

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

// ─── Tropical cyclones (IBTrACS) ───────────────────────────────────────────

const IBTRACS_URL =
  "https://www.ncei.noaa.gov/data/international-best-track-archive-for-climate-stewardship-ibtracs/v04r01/access/csv/ibtracs.ALL.list.v04r01.csv";
const IBTRACS_MIN_YEAR = 1900;
/** Keep tropical-storm strength and above (≈34 kt). */
const IBTRACS_MIN_WIND_KT = 34;

/** Pedagogical fatality prior from peak wind (not EM-DAT). */
function expectedCycloneDeaths(windKt) {
  if (windKt < 34) return 2;
  if (windKt < 64) return 20; // TS
  if (windKt < 83) return 60; // Cat 1
  if (windKt < 96) return 120;
  if (windKt < 113) return 350;
  if (windKt < 137) return 900;
  return 3500; // Cat 5-ish teaching prior (still << Bhola-scale outliers)
}

function windToIntensity(windKt) {
  return Math.min(9, 1.5 + windKt / 28);
}

/**
 * Stream IBTrACS ALL CSV (~330MB) without writing it to disk.
 * One globe point per storm = location at peak wind.
 */
async function fetchCyclones() {
  console.log("  Streaming IBTrACS ALL (large CSV, may take a few minutes)…");
  const res = await fetch(IBTRACS_URL, { headers: { "User-Agent": UA } });
  if (!res.ok || !res.body) {
    throw new Error(`IBTrACS ${res.status}`);
  }

  const input = Readable.fromWeb(res.body);
  const rl = readline.createInterface({ input, crlfDelay: Infinity });

  let header = null;
  let idx = null;
  let lineNo = 0;
  /** @type {Map<string, {lon:number,lat:number,wind:number,timeMs:number}>} */
  const storms = new Map();

  for await (const line of rl) {
    lineNo++;
    if (lineNo === 1) {
      header = parseCsvLine(line).map((h) => h.trim());
      const col = (...names) => {
        for (const n of names) {
          const i = header.indexOf(n);
          if (i >= 0) return i;
        }
        return -1;
      };
      idx = {
        sid: col("SID"),
        season: col("SEASON"),
        iso: col("ISO_TIME"),
        lat: col("LAT"),
        lon: col("LON"),
        wmo: col("WMO_WIND"),
        usa: col("USA_WIND"),
      };
      if (idx.sid < 0 || idx.lat < 0 || idx.lon < 0 || idx.iso < 0) {
        throw new Error(`IBTrACS missing columns: ${header.slice(0, 20)}`);
      }
      continue;
    }
    if (lineNo === 2) continue; // units row

    const cols = parseCsvLine(line);
    const season = Number(cols[idx.season]);
    if (!Number.isFinite(season) || season < IBTRACS_MIN_YEAR) continue;

    const lat = Number(cols[idx.lat]);
    const lon = Number(cols[idx.lon]);
    if (!Number.isFinite(lat) || !Number.isFinite(lon)) continue;
    if (Math.abs(lat) > 90 || Math.abs(lon) > 180) continue;

    const wmo = Number(cols[idx.wmo]);
    const usa = Number(cols[idx.usa]);
    const wind = Math.max(
      Number.isFinite(wmo) ? wmo : 0,
      Number.isFinite(usa) ? usa : 0,
    );
    if (wind < IBTRACS_MIN_WIND_KT) continue;

    const timeMs = Date.parse(cols[idx.iso]);
    if (!Number.isFinite(timeMs)) continue;

    const sid = cols[idx.sid];
    const prev = storms.get(sid);
    if (!prev || wind > prev.wind) {
      storms.set(sid, { lon, lat, wind, timeMs });
    }

    if (lineNo % 500_000 === 0) {
      console.log(`  … ${lineNo.toLocaleString()} rows, ${storms.size} storms`);
    }
  }

  console.log(`  IBTrACS rows scanned: ${lineNo.toLocaleString()}`);

  const events = [];
  for (const s of storms.values()) {
    events.push([
      round3(s.lon),
      round3(s.lat),
      round3(windToIntensity(s.wind)),
      expectedCycloneDeaths(s.wind),
      s.timeMs,
    ]);
  }
  events.sort((a, b) => a[4] - b[4]);

  return {
    name: "cyclone",
    source: {
      name: "NOAA NCEI IBTrACS v04r01",
      url: IBTRACS_URL,
      note: "Replaces EONET hurricane/typhoon layer to avoid duplication.",
      filter: `SEASON≥${IBTRACS_MIN_YEAR}, peak wind≥${IBTRACS_MIN_WIND_KT} kt; one point per SID at max wind`,
    },
    events,
  };
}

// ─── Floods (DFO) ──────────────────────────────────────────────────────────

/**
 * DFO Global Flood Records (1985–2023+) via Zenodo — replaces thin EONET floods.
 * Downloads GeoPackage, then Python converts extents → centroids + fatalities.
 */
async function fetchFloods() {
  const gpkgUrl =
    "https://zenodo.org/records/19288171/files/Global_Flood_Records.gpkg?download=1";
  const gpkgPath = join(DATA, "_dfo_floods.gpkg");
  console.log("  Downloading DFO Global Flood Records (Zenodo)…");
  const res = await fetch(gpkgUrl, { headers: { "User-Agent": UA } });
  if (!res.ok) throw new Error(`DFO gpkg ${res.status}`);
  const buf = Buffer.from(await res.arrayBuffer());
  await writeFile(gpkgPath, buf);
  console.log(`  saved ${(buf.length / 1e6).toFixed(1)} MB → _dfo_floods.gpkg`);

  const py = join(__dirname, "convert-dfo-floods.py");
  const run = spawnSync("python", [py], {
    cwd: join(__dirname, ".."),
    encoding: "utf8",
  });
  if (run.stdout) process.stdout.write(run.stdout);
  if (run.stderr) process.stderr.write(run.stderr);
  if (run.status !== 0) {
    throw new Error("convert-dfo-floods.py failed");
  }

  const outPath = join(DATA, "flood.json");
  if (!existsSync(outPath)) throw new Error("flood.json was not written");
  // Already written by Python — return a stub so main skips double-write
  return null;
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
  const only = new Set(process.argv.slice(2).map((s) => s.toLowerCase()));
  const want = (name) => only.size === 0 || only.has(name);

  if (want("tsunami")) {
    console.log("Fetching tsunamis (NOAA NCEI)…");
    await writeDataset(await fetchTsunamis());
  }
  if (want("tornado")) {
    console.log("Fetching tornadoes (SPC)…");
    await writeDataset(await fetchTornadoes());
  }
  if (want("cyclone")) {
    console.log("Fetching tropical cyclones (IBTrACS)…");
    await writeDataset(await fetchCyclones());
  }
  if (want("flood")) {
    console.log("Fetching floods (DFO / Zenodo)…");
    const flood = await fetchFloods();
    if (flood) await writeDataset(flood);
  }

  console.log("Done.");
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
