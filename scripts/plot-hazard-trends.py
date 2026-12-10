"""
Plot yearly event counts 1900→2100 for each hazard:
  observed (catalog) · hindcast · forecast

Run:  python scripts/plot-hazard-trends.py
Out:  scripts/out/trends/*.png  +  scripts/out/trends/index.html
"""

from __future__ import annotations

import json
from collections import Counter
from datetime import datetime, timedelta, timezone
from pathlib import Path

import matplotlib.pyplot as plt

UTC_EPOCH = datetime(1970, 1, 1, tzinfo=timezone.utc)

ROOT = Path(__file__).resolve().parents[1]
DATA = ROOT / "public" / "data"
OUT = ROOT / "scripts" / "out" / "trends"

YEAR_MIN, YEAR_MAX = 1900, 2100

SERIES = [
    {
        "id": "earthquakes",
        "title": "Zemětřesení M≥5 (USGS)",
        "observed": "earthquakes-m5.json",
        "forecast": "forecast-m5.json",
        "hindcast": None,
        "color": "#f56b1f",
    },
    {
        "id": "tsunami",
        "title": "Tsunami (NOAA NCEI)",
        "observed": "tsunami.json",
        "forecast": "tsunami-forecast.json",
        "hindcast": None,
        "color": "#40d9f2",
    },
    {
        "id": "tornado",
        "title": "Tornáda EF≥2 (SPC + hindcast)",
        "observed": "tornado.json",
        "forecast": "tornado-forecast.json",
        "hindcast": "tornado-hindcast.json",
        "color": "#d973ff",
    },
    {
        "id": "cyclone",
        "title": "Tropické cyklóny (IBTrACS)",
        "observed": "cyclone.json",
        "forecast": "cyclone-forecast.json",
        "hindcast": None,
        "color": "#ff598c",
    },
    {
        "id": "flood",
        "title": "Povodně (DFO + hindcast/forecast)",
        "observed": "flood.json",
        "forecast": "flood-forecast.json",
        "hindcast": "flood-hindcast.json",
        "color": "#408cff",
    },
]


def year_counts_from_events(raw: dict) -> dict[int, int]:
    events = raw.get("events") or []
    c: Counter[int] = Counter()
    for e in events:
        time_ms = e[4] if isinstance(e, list) else e.get("timeMs")
        if time_ms is None:
            continue
        # Windows can't utcfromtimestamp() before 1970 — use epoch + timedelta.
        y = (UTC_EPOCH + timedelta(milliseconds=float(time_ms))).year
        if YEAR_MIN <= y <= YEAR_MAX:
            c[y] += 1
    return dict(c)


def year_counts_from_model(raw: dict) -> dict[int, int] | None:
    """Prefer full model yearlyForecast.count (not render-capped event samples)."""
    rows = raw.get("yearlyForecast")
    if not rows:
        return None
    out: dict[int, int] = {}
    for r in rows:
        y = int(r["year"])
        if YEAR_MIN <= y <= YEAR_MAX:
            out[y] = int(r.get("count", r.get("rendered", 0)) or 0)
    return out


def series_or_empty(name: str | None, *, prefer_model: bool = False) -> dict[int, int]:
    if not name:
        return {}
    path = DATA / name
    if not path.exists():
        print(f"  skip missing {name}")
        return {}
    raw = json.loads(path.read_text(encoding="utf-8"))
    if prefer_model:
        model = year_counts_from_model(raw)
        if model:
            return model
    return year_counts_from_events(raw)


def drop_incomplete_tail_counts(counts: dict[int, int]) -> dict[int, int]:
    """Drop trailing near-empty years (partial catalog year)."""
    if len(counts) < 4:
        return counts
    years = sorted(counts)
    body = [counts[y] for y in years[:-1]]
    med = sorted(body)[len(body) // 2] or 1
    end = len(years)
    while end > 3 and counts[years[end - 1]] < med * 0.25:
        end -= 1
    return {y: counts[y] for y in years[:end]}


def plot_one(spec: dict) -> Path:
    obs = drop_incomplete_tail_counts(
        series_or_empty(spec["observed"], prefer_model=False)
    )
    fcst = series_or_empty(spec["forecast"], prefer_model=True)
    hind = series_or_empty(spec["hindcast"], prefer_model=True)

    obs_years = sorted(obs)
    fcst_years = sorted(fcst)
    hind_years = sorted(hind)

    fig, ax = plt.subplots(figsize=(11, 4.2), dpi=140)
    fig.patch.set_facecolor("#0d1426")
    ax.set_facecolor("#121a2e")

    if hind_years:
        ax.plot(
            hind_years,
            [hind[y] for y in hind_years],
            color="#7aa2ff",
            lw=1.6,
            alpha=0.9,
            label="Hindcast (plný model)",
        )
        ax.fill_between(
            hind_years,
            [hind[y] for y in hind_years],
            color="#7aa2ff",
            alpha=0.12,
        )

    if obs_years:
        ax.plot(
            obs_years,
            [obs[y] for y in obs_years],
            color=spec["color"],
            lw=2.0,
            label="Observed (katalog)",
        )
        ax.fill_between(
            obs_years,
            [obs[y] for y in obs_years],
            color=spec["color"],
            alpha=0.15,
        )

    if fcst_years:
        ax.plot(
            fcst_years,
            [fcst[y] for y in fcst_years],
            color="#ff8a7a",
            lw=1.8,
            ls="--",
            label="Forecast →2100 (plný model)",
        )
        ax.fill_between(
            fcst_years,
            [fcst[y] for y in fcst_years],
            color="#ff8a7a",
            alpha=0.10,
        )

    # Mark catalog edges
    if obs_years:
        ax.axvline(obs_years[0], color=(1, 1, 1, 0.25), lw=0.8, ls=":")
        ax.axvline(obs_years[-1], color=(1, 1, 1, 0.25), lw=0.8, ls=":")

    ax.set_xlim(YEAR_MIN, YEAR_MAX)
    ax.set_xlabel("Rok", color="#9eb0d0")
    ax.set_ylabel("Počet jevů / rok", color="#9eb0d0")
    ax.set_title(spec["title"], color="#e8eefc", pad=10)
    ax.tick_params(colors="#8fa3c4")
    for spine in ax.spines.values():
        spine.set_color("#2a3a58")
    ax.grid(True, color="#24324a", lw=0.6, alpha=0.8)
    leg = ax.legend(facecolor="#152038", edgecolor="#2a3a58", labelcolor="#dce6f8")
    leg.get_frame().set_alpha(0.92)

    fig.tight_layout()
    out = OUT / f"{spec['id']}.png"
    fig.savefig(out, facecolor=fig.get_facecolor())
    plt.close(fig)
    print(f"  ✓ {out.name}")
    return out


def write_index(paths: list[Path]) -> None:
    cards = "\n".join(
        f'<figure><img src="{p.name}" alt="{p.stem}"/><figcaption>{p.stem}</figcaption></figure>'
        for p in paths
    )
    html = f"""<!DOCTYPE html>
<html lang="cs">
<head>
  <meta charset="utf-8" />
  <title>Hazard trends 1900–2100</title>
  <style>
    body {{ margin: 0; padding: 2rem; background: #0d1426; color: #dce6f8;
           font-family: "Segoe UI", sans-serif; }}
    h1 {{ font-weight: 400; letter-spacing: 0.04em; }}
    p {{ color: #9eb0d0; max-width: 48rem; line-height: 1.45; }}
    main {{ display: grid; gap: 1.5rem; }}
    figure {{ margin: 0; }}
    img {{ width: 100%; height: auto; border: 1px solid #2a3a58; border-radius: 8px; }}
    figcaption {{ margin-top: 0.4rem; color: #8fa3c4; font-size: 0.85rem; }}
  </style>
</head>
<body>
  <h1>Roční počty jevů · 1900→2100</h1>
  <p>Plná čára = katalog. Přerušovaná = pedagogická predikce. Modrá = hindcast (tornáda / povodně).
     Generováno {datetime.now(timezone.utc).strftime("%Y-%m-%d %H:%M UTC")}.</p>
  <main>
    {cards}
  </main>
</body>
</html>
"""
    (OUT / "index.html").write_text(html, encoding="utf-8")
    print(f"  ✓ index.html")


def main() -> None:
    OUT.mkdir(parents=True, exist_ok=True)
    print(f"Writing charts → {OUT}")
    paths: list[Path] = []
    for spec in SERIES:
        paths.append(plot_one(spec))
    write_index(paths)
    print("Done.")


if __name__ == "__main__":
    main()
