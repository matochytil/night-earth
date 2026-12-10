/**
 * Rough pedagogical helpers:
 * - world population by year (UN / historical estimates, interpolated)
 * - expected deaths from magnitude alone (VERY rough — real losses depend
 *   on exposure & buildings; USGS PAGER does NOT use M alone)
 */

/** Anchor points: year → world population */
const POP_ANCHORS: Array<[number, number]> = [
  [1900, 1_650_000_000],
  [1910, 1_750_000_000],
  [1920, 1_860_000_000],
  [1930, 2_070_000_000],
  [1940, 2_300_000_000],
  [1950, 2_500_000_000],
  [1960, 3_020_000_000],
  [1970, 3_700_000_000],
  [1980, 4_440_000_000],
  [1990, 5_280_000_000],
  [2000, 6_140_000_000],
  [2010, 6_960_000_000],
  [2020, 7_840_000_000],
  [2024, 8_120_000_000],
  [2030, 8_550_000_000],
  [2040, 9_160_000_000],
  [2050, 9_710_000_000],
  [2060, 10_200_000_000],
  [2070, 10_500_000_000],
  [2080, 10_700_000_000],
  [2090, 10_800_000_000],
  [2100, 10_900_000_000],
];

export function worldPopulation(timeMs: number): number {
  const year =
    new Date(timeMs).getUTCFullYear() +
    new Date(timeMs).getUTCMonth() / 12 +
    new Date(timeMs).getUTCDate() / 365;
  if (year <= POP_ANCHORS[0][0]) return POP_ANCHORS[0][1];
  const last = POP_ANCHORS[POP_ANCHORS.length - 1];
  if (year >= last[0]) return last[1];

  for (let i = 0; i < POP_ANCHORS.length - 1; i++) {
    const [y0, p0] = POP_ANCHORS[i];
    const [y1, p1] = POP_ANCHORS[i + 1];
    if (year >= y0 && year <= y1) {
      const t = (year - y0) / (y1 - y0);
      return p0 + (p1 - p0) * t;
    }
  }
  return last[1];
}

/**
 * Expected fatalities given only magnitude.
 * Order-of-magnitude teaching prior (includes many zero-fatality quakes):
 *   M5 ≈ 0.2,  M6 ≈ 6,  M7 ≈ 200,  M8 ≈ 6 000,  M9 ≈ 200 000
 * Formula: 0.2 * 10^(1.5*(M-5))
 *
 * NOT a PAGER forecast — for critical discussion of crude models.
 */
export function expectedDeathsFromMagnitude(mag: number): number {
  const m = Math.min(9.5, Math.max(5.0, mag));
  return 0.2 * Math.pow(10, 1.5 * (m - 5));
}

export function formatPeople(n: number): string {
  if (n >= 1_000_000_000) return `${(n / 1_000_000_000).toFixed(2)} mld`;
  if (n >= 1_000_000) return `${(n / 1_000_000).toFixed(2)} mil`;
  if (n >= 1_000) return `${(n / 1_000).toFixed(1)} tis.`;
  return Math.round(n).toLocaleString("cs-CZ");
}
