"""
Convert DFO Global Flood Records GeoPackage → night-earth flood.json
Source: https://doi.org/10.5281/zenodo.19288170 (1985–2023+)
"""

from __future__ import annotations

import json
import struct
import sqlite3
from datetime import datetime, timezone
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
GPKG = ROOT / "public" / "data" / "_dfo_floods.gpkg"
OUT = ROOT / "public" / "data" / "flood.json"


def gpkg_centroid(blob: bytes) -> tuple[float, float] | None:
    """Centroid from GeoPackageBinary envelope (flags envelope type 1)."""
    if not blob or len(blob) < 40 or blob[0:2] != b"GP":
        return None
    flags = blob[3]
    env_type = (flags >> 1) & 0x7
    if env_type != 1:
        # Fall back: try WKB point-ish after header — skip for now
        return None
    minx, maxx, miny, maxy = struct.unpack_from("<4d", blob, 8)
    if not all(map(lambda x: x == x, (minx, maxx, miny, maxy))):  # NaN check
        return None
    return (minx + maxx) / 2.0, (miny + maxy) / 2.0


def parse_date(s: str | None) -> int | None:
    if not s:
        return None
    s = str(s).strip()
    for fmt in ("%Y-%m-%d", "%Y/%m/%d", "%m/%d/%y", "%m/%d/%Y"):
        try:
            dt = datetime.strptime(s[:10], fmt).replace(tzinfo=timezone.utc)
            return int(dt.timestamp() * 1000)
        except ValueError:
            continue
    return None


def intensity_from(area: float | None, severity: float | None, deaths: float) -> float:
    # Visual proxy: severity + log area
    sev = float(severity) if severity is not None else 1.0
    a = max(float(area) if area is not None else 100.0, 1.0)
    import math

    return min(9.0, 1.5 + sev + math.log10(a) * 0.55 + (0.4 if deaths > 0 else 0))


def main() -> None:
    if not GPKG.exists():
        raise SystemExit(f"Missing {GPKG} — download DFO gpkg first")

    con = sqlite3.connect(GPKG)
    cur = con.cursor()
    rows = cur.execute(
        """
        SELECT geom, BeginDate, NumberOfFatalities, Area, Severity
        FROM combined_floods
        """
    ).fetchall()

    events: list[list[float]] = []
    skipped = 0
    for geom, began, fatalities, area, severity in rows:
        ll = gpkg_centroid(geom) if isinstance(geom, (bytes, memoryview)) else None
        if not ll:
            skipped += 1
            continue
        lon, lat = ll
        if abs(lat) > 90 or abs(lon) > 180:
            skipped += 1
            continue
        time_ms = parse_date(began)
        if time_ms is None:
            skipped += 1
            continue
        deaths = float(fatalities) if fatalities is not None else 0.0
        if deaths < 0:
            deaths = 0.0
        inten = intensity_from(area, severity, deaths)
        events.append(
            [
                round(lon, 3),
                round(lat, 3),
                round(inten, 2),
                round(deaths, 1),
                time_ms,
            ]
        )

    events.sort(key=lambda e: e[4])
    payload = {
        "name": "flood",
        "generatedAt": datetime.now(timezone.utc).isoformat(),
        "count": len(events),
        "source": {
            "name": "DFO Global Flood Records v0.9.0 (Dartmouth Flood Observatory)",
            "doi": "10.5281/zenodo.19288170",
            "coverage": "1985–2023+",
            "note": "Replaces EONET floods (satellite-era, incomplete). Centroid from flood extent envelope; fatalities from DFO when present.",
            "skippedNoGeom": skipped,
        },
        "fields": ["lon", "lat", "intensity", "deaths", "timeMs"],
        "events": events,
    }
    OUT.write_text(json.dumps(payload), encoding="utf-8")
    years = sorted({datetime.utcfromtimestamp(e[4] / 1000).year for e in events})
    print(
        f"✓ flood: {len(events)} events ({years[0]}→{years[-1]}), skipped={skipped} → {OUT.name}"
    )


if __name__ == "__main__":
    main()
