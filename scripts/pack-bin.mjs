/**
 * Pack quake JSON → compact Float32 .bin for fast browser load.
 * Layout per event: lon, lat, depthKm, mag, daySince1900  (5 × f32)
 *
 * Run: node scripts/pack-bin.mjs
 */

import { readFile, writeFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = dirname(fileURLToPath(import.meta.url));
const DATA = join(__dirname, "../public/data");
const DAY_MS = 86_400_000;
const ORIGIN = Date.UTC(1900, 0, 1);

function packEvents(events) {
  const buf = new Float32Array(events.length * 5);
  for (let i = 0; i < events.length; i++) {
    const [lon, lat, depth, mag, timeMs] = events[i];
    const o = i * 5;
    buf[o] = lon;
    buf[o + 1] = lat;
    buf[o + 2] = depth;
    buf[o + 3] = mag;
    buf[o + 4] = (timeMs - ORIGIN) / DAY_MS;
  }
  return buf;
}

async function pack(name) {
  const json = JSON.parse(await readFile(join(DATA, `${name}.json`), "utf8"));
  const events = json.events;
  const f32 = packEvents(events);
  const out = join(DATA, `${name}.bin`);
  await writeFile(out, Buffer.from(f32.buffer));

  const meta = {
    name,
    count: events.length,
    minTimeMs: events[0][4],
    maxTimeMs: events[events.length - 1][4],
    fields: ["lon", "lat", "depthKm", "mag", "daySince1900"],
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
    `${name}: ${events.length} events → ${(f32.byteLength / 1e6).toFixed(2)} MB bin`,
  );
}

await pack("earthquakes-m5");
await pack("forecast-m5");
await pack("forecast-m5-legacy");
console.log("Done.");
