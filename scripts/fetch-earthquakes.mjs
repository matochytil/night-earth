/**
 * Downloads USGS Mag ≥ 5 earthquakes from 1900 → now in decade chunks
 * and writes a compact JSON dataset for the globe.
 *
 * Run: node scripts/fetch-earthquakes.mjs
 */

import { mkdir, writeFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = dirname(fileURLToPath(import.meta.url));
const OUT = join(__dirname, "../public/data/earthquakes-m5.json");
const BASE = "https://earthquake.usgs.gov/fdsnws/event/1/query";
const MIN_MAG = 5;
const START_YEAR = 1900;
const UA = "night-earth/1.0 (https://github.com/matochytil/night-earth)";

function decadeWindows(startYear) {
  const now = new Date();
  const endYear = now.getUTCFullYear() + 1;
  const windows = [];
  for (let y = startYear; y < endYear; y += 10) {
    const end = Math.min(y + 10, endYear);
    windows.push({
      start: `${y}-01-01`,
      end: `${end}-01-01`,
    });
  }
  return windows;
}

async function fetchWindow({ start, end }) {
  const url = new URL(BASE);
  url.searchParams.set("format", "geojson");
  url.searchParams.set("starttime", start);
  url.searchParams.set("endtime", end);
  url.searchParams.set("minmagnitude", String(MIN_MAG));
  url.searchParams.set("orderby", "time-asc");
  url.searchParams.set("limit", "20000");

  const res = await fetch(url, { headers: { "User-Agent": UA } });
  if (!res.ok) {
    throw new Error(`USGS ${res.status} for ${start}–${end}`);
  }
  const data = await res.json();
  return data.features ?? [];
}

function compactFeature(f) {
  const [lon, lat, depth] = f.geometry.coordinates;
  const mag = f.properties.mag;
  const time = f.properties.time;
  if (
    !Number.isFinite(lon) ||
    !Number.isFinite(lat) ||
    !Number.isFinite(mag) ||
    !Number.isFinite(time)
  ) {
    return null;
  }
  // [lon, lat, depthKm, mag, timeMs]
  return [
    Math.round(lon * 1000) / 1000,
    Math.round(lat * 1000) / 1000,
    Math.round((depth ?? 0) * 10) / 10,
    Math.round(mag * 100) / 100,
    time,
  ];
}

async function main() {
  const windows = decadeWindows(START_YEAR);
  const events = [];

  for (const win of windows) {
    process.stdout.write(`Fetching ${win.start} → ${win.end} ... `);
    const features = await fetchWindow(win);
    let kept = 0;
    for (const f of features) {
      const row = compactFeature(f);
      if (row) {
        events.push(row);
        kept += 1;
      }
    }
    console.log(`${kept} events`);
    // Be polite to USGS
    await new Promise((r) => setTimeout(r, 250));
  }

  events.sort((a, b) => a[4] - b[4]);

  const payload = {
    source: "USGS ANSS Comprehensive Catalog",
    api: "https://earthquake.usgs.gov/fdsnws/event/1/query",
    minMagnitude: MIN_MAG,
    startYear: START_YEAR,
    generatedAt: new Date().toISOString(),
    count: events.length,
    // [lon, lat, depthKm, mag, timeMs]
    fields: ["lon", "lat", "depthKm", "mag", "timeMs"],
    events,
  };

  await mkdir(dirname(OUT), { recursive: true });
  await writeFile(OUT, JSON.stringify(payload));
  console.log(`\nWrote ${events.length} events → ${OUT}`);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
