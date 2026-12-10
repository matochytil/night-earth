/**
 * Pack hazard JSON → Float32 .bin
 * Layout per event: lon, lat, intensity, deaths, daySince1900  (5 × f32)
 *
 * Run: node scripts/pack-hazards.mjs
 */

import { readFile, writeFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = dirname(fileURLToPath(import.meta.url));
const DATA = join(__dirname, "../public/data");
const DAY_MS = 86_400_000;
const ORIGIN = Date.UTC(1900, 0, 1);
const NAMES = [
  "tsunami",
  "tornado",
  "cyclone",
  "flood",
  "tsunami-forecast",
  "tornado-forecast",
  "cyclone-forecast",
  "flood-forecast",
  "flood-hindcast",
  "tornado-hindcast",
  "tsunami-forecast-legacy",
  "tornado-forecast-legacy",
  "cyclone-forecast-legacy",
  "flood-forecast-legacy",
];

async function pack(name) {
  let json;
  try {
    json = JSON.parse(await readFile(join(DATA, `${name}.json`), "utf8"));
  } catch {
    console.warn(`skip ${name}: missing json`);
    return;
  }
  const events = json.events;
  if (!events?.length) {
    console.warn(`skip ${name}: empty`);
    return;
  }
  const buf = new Float32Array(events.length * 5);
  for (let i = 0; i < events.length; i++) {
    const [lon, lat, intensity, deaths, timeMs] = events[i];
    const o = i * 5;
    buf[o] = lon;
    buf[o + 1] = lat;
    buf[o + 2] = intensity;
    buf[o + 3] = deaths;
    buf[o + 4] = (timeMs - ORIGIN) / DAY_MS;
  }
  await writeFile(join(DATA, `${name}.bin`), Buffer.from(buf.buffer));

  const meta = {
    name,
    count: events.length,
    minTimeMs: events[0]?.[4] ?? null,
    maxTimeMs: events[events.length - 1]?.[4] ?? null,
    fields: ["lon", "lat", "intensity", "deaths", "daySince1900"],
    bytesPerEvent: 20,
    source: json.source ?? null,
    model: json.model ?? null,
    yearlyForecast: json.yearlyForecast ?? null,
    criticalQuestions: json.criticalQuestions ?? null,
    forecastStartYear: json.forecastStartYear ?? null,
    forecastEndYear: json.forecastEndYear ?? null,
    renderCapPerYear: json.renderCapPerYear ?? null,
  };
  await writeFile(join(DATA, `${name}.meta.json`), JSON.stringify(meta));
  console.log(
    `${name}: ${events.length} → ${(buf.byteLength / 1e6).toFixed(2)} MB`,
  );
}

for (const name of NAMES) {
  await pack(name);
}
console.log("Done.");
