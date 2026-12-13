"""
Plot yearly event counts for each hazard.

Produces four sets under scripts/out/:
  trends/              — Model 1 (observed + hindcast + forecast)
  trends-legacy/       — Model 2 blend (observed + forecast)
  trends-components/   — Model 2: MLP vs log-lineár (zvlášť od blend grafů)
  trends-observed/     — jen katalog, bez predikce

Run:  python scripts/plot-hazard-trends.py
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
OUT_ROOT = ROOT / "scripts" / "out"

YEAR_MIN, YEAR_MAX = 1900, 2100

BASE_SERIES = [
    {
        "id": "earthquakes",
        "title": "Zemětřesení M≥5 (USGS)",
        "observed": "earthquakes-m5.json",
        "hindcast": None,
        "color": "#f56b1f",
        "forecast_believable": "forecast-m5.json",
        "forecast_legacy": "forecast-m5-legacy.json",
    },
    {
        "id": "tsunami",
        "title": "Tsunami (NOAA NCEI)",
        "observed": "tsunami.json",
        "hindcast": None,
        "color": "#40d9f2",
        "forecast_believable": "tsunami-forecast.json",
        "forecast_legacy": "tsunami-forecast-legacy.json",
    },
    {
        "id": "tornado",
        "title": "Tornáda EF≥2 (SPC)",
        "observed": "tornado.json",
        "hindcast": "tornado-hindcast.json",
        "color": "#d973ff",
        "forecast_believable": "tornado-forecast.json",
        "forecast_legacy": "tornado-forecast-legacy.json",
    },
    {
        "id": "cyclone",
        "title": "Tropické cyklóny (IBTrACS)",
        "observed": "cyclone.json",
        "hindcast": None,
        "color": "#ff598c",
        "forecast_believable": "cyclone-forecast.json",
        "forecast_legacy": "cyclone-forecast-legacy.json",
    },
    {
        "id": "flood",
        "title": "Povodně (DFO)",
        "observed": "flood.json",
        "hindcast": "flood-hindcast.json",
        "color": "#408cff",
        "forecast_believable": "flood-forecast.json",
        "forecast_legacy": "flood-forecast-legacy.json",
    },
]

VARIANTS = {
    "believable": {
        "outdir": "trends",
        "label": "Forecast →2100 · Model 1 (AR·cyklus)",
        "forecast_key": "forecast_believable",
        "heading": "Model 1 (AR·cyklus)",
    },
    "legacy": {
        "outdir": "trends-legacy",
        "label": "Forecast →2100 · Model 2 blend",
        "forecast_key": "forecast_legacy",
        "heading": "Model 2 blend (0.55 MLP + 0.45 logLin)",
    },
}


def year_counts_from_events(raw: dict) -> dict[int, int]:
    events = raw.get("events") or []
    c: Counter[int] = Counter()
    for e in events:
        time_ms = e[4] if isinstance(e, list) else e.get("timeMs")
        if time_ms is None:
            continue
        y = (UTC_EPOCH + timedelta(milliseconds=float(time_ms))).year
        if YEAR_MIN <= y <= YEAR_MAX:
            c[y] += 1
    return dict(c)


def year_counts_from_model(raw: dict) -> dict[int, int] | None:
    rows = raw.get("yearlyForecast")
    if not rows:
        return None
    out: dict[int, int] = {}
    for r in rows:
        y = int(r["year"])
        if YEAR_MIN <= y <= YEAR_MAX:
            out[y] = int(r.get("count", r.get("rendered", 0)) or 0)
    return out


def component_series_from_legacy(raw: dict) -> tuple[dict[int, int], dict[int, int]]:
    """MLP and log-linear curves from Model 2 JSON (historicalFit + yearlyForecast)."""
    mlp: dict[int, int] = {}
    loglin: dict[int, int] = {}
    for rows in (raw.get("historicalFit") or [], raw.get("yearlyForecast") or []):
        for r in rows:
            if "mlp" not in r and "logLinear" not in r:
                continue
            y = int(r["year"])
            if not (YEAR_MIN <= y <= YEAR_MAX):
                continue
            if r.get("mlp") is not None:
                mlp[y] = int(r["mlp"])
            if r.get("logLinear") is not None:
                loglin[y] = int(r["logLinear"])
    return mlp, loglin


def load_json(name: str | None) -> dict | None:
    if not name:
        return None
    path = DATA / name
    if not path.exists():
        print(f"  skip missing {name}")
        return None
    return json.loads(path.read_text(encoding="utf-8"))


def series_or_empty(name: str | None, *, prefer_model: bool = False) -> dict[int, int]:
    raw = load_json(name)
    if raw is None:
        return {}
    if prefer_model:
        model = year_counts_from_model(raw)
        if model:
            return model
    return year_counts_from_events(raw)


def drop_incomplete_tail_counts(counts: dict[int, int]) -> dict[int, int]:
    if len(counts) < 4:
        return counts
    years = sorted(counts)
    body = [counts[y] for y in years[:-1]]
    med = sorted(body)[len(body) // 2] or 1
    end = len(years)
    while end > 3 and counts[years[end - 1]] < med * 0.25:
        end -= 1
    return {y: counts[y] for y in years[:end]}


def style_axes(ax, title: str) -> None:
    ax.set_xlabel("Rok", color="#9eb0d0")
    ax.set_ylabel("Počet jevů / rok", color="#9eb0d0")
    ax.set_title(title, color="#e8eefc", pad=10)
    ax.tick_params(colors="#8fa3c4")
    for spine in ax.spines.values():
        spine.set_color("#2a3a58")
    ax.grid(True, color="#24324a", lw=0.6, alpha=0.8)
    leg = ax.legend(
        facecolor="#152038",
        edgecolor="#2a3a58",
        labelcolor="#dce6f8",
        fontsize=8,
    )
    leg.get_frame().set_alpha(0.92)


def new_fig():
    fig, ax = plt.subplots(figsize=(11, 4.2), dpi=140)
    fig.patch.set_facecolor("#0d1426")
    ax.set_facecolor("#121a2e")
    return fig, ax


def save_fig(fig, out_dir: Path, name: str) -> Path:
    fig.tight_layout()
    out = out_dir / f"{name}.png"
    fig.savefig(out, facecolor=fig.get_facecolor())
    plt.close(fig)
    print(f"  ✓ {out_dir.name}/{out.name}")
    return out


def plot_forecast_variant(spec: dict, variant: dict, out_dir: Path) -> Path:
    obs = drop_incomplete_tail_counts(
        series_or_empty(spec["observed"], prefer_model=False)
    )
    fcst_name = spec[variant["forecast_key"]]
    fcst_raw = load_json(fcst_name)
    fcst = year_counts_from_model(fcst_raw) if fcst_raw else None
    if not fcst:
        fcst = series_or_empty(fcst_name, prefer_model=True)
    hind_name = (
        spec["hindcast"] if variant["forecast_key"] == "forecast_believable" else None
    )
    hind = series_or_empty(hind_name, prefer_model=True)

    obs_years = sorted(obs)
    fcst_years = sorted(fcst)
    hind_years = sorted(hind)

    fig, ax = new_fig()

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
            label=variant["label"],
        )
        ax.fill_between(
            fcst_years,
            [fcst[y] for y in fcst_years],
            color="#ff8a7a",
            alpha=0.10,
        )

    if obs_years:
        ax.axvline(obs_years[0], color=(1, 1, 1, 0.25), lw=0.8, ls=":")
        ax.axvline(obs_years[-1], color=(1, 1, 1, 0.25), lw=0.8, ls=":")

    ax.set_xlim(YEAR_MIN, YEAR_MAX)
    style_axes(ax, f"{spec['title']}  ·  {variant['heading']}")
    return save_fig(fig, out_dir, spec["id"])


def plot_components(spec: dict, out_dir: Path) -> Path | None:
    """Separate chart: observed + MLP + log-linear (not the blend)."""
    obs = drop_incomplete_tail_counts(
        series_or_empty(spec["observed"], prefer_model=False)
    )
    fcst_raw = load_json(spec["forecast_legacy"])
    if not fcst_raw:
        return None
    mlp_c, loglin_c = component_series_from_legacy(fcst_raw)
    if not mlp_c and not loglin_c:
        print(f"  skip components (no mlp/logLinear): {spec['id']}")
        return None

    obs_years = sorted(obs)
    mlp_years = sorted(mlp_c)
    loglin_years = sorted(loglin_c)

    fig, ax = new_fig()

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
            alpha=0.12,
        )
        ax.axvline(obs_years[-1], color=(1, 1, 1, 0.25), lw=0.8, ls=":")

    if mlp_years:
        ax.plot(
            mlp_years,
            [mlp_c[y] for y in mlp_years],
            color="#7ee0a8",
            lw=1.8,
            ls="-.",
            label="MLP samotná",
        )
    if loglin_years:
        ax.plot(
            loglin_years,
            [loglin_c[y] for y in loglin_years],
            color="#c9a0ff",
            lw=1.8,
            ls=":",
            label="Log-lineární regrese",
        )

    ax.set_xlim(YEAR_MIN, YEAR_MAX)
    style_axes(ax, f"{spec['title']}  ·  Model 2 komponenty (MLP vs logLin)")
    return save_fig(fig, out_dir, spec["id"])


def plot_observed_only(spec: dict, out_dir: Path) -> Path:
    """Catalog only — no hindcast, no forecast."""
    obs = drop_incomplete_tail_counts(
        series_or_empty(spec["observed"], prefer_model=False)
    )
    obs_years = sorted(obs)

    fig, ax = new_fig()

    if obs_years:
        ax.plot(
            obs_years,
            [obs[y] for y in obs_years],
            color=spec["color"],
            lw=2.2,
            label="Observed (katalog)",
        )
        ax.fill_between(
            obs_years,
            [obs[y] for y in obs_years],
            color=spec["color"],
            alpha=0.18,
        )
        ax.set_xlim(YEAR_MIN, obs_years[-1] + 2)
    else:
        ax.set_xlim(YEAR_MIN, YEAR_MAX)

    style_axes(ax, f"{spec['title']}  ·  jen katalog (bez predikce)")
    return save_fig(fig, out_dir, spec["id"])


def write_index(out_dir: Path, paths: list[Path], heading: str, blurb: str) -> None:
    cards = "\n".join(
        f'<figure><img src="{p.name}" alt="{p.stem}"/><figcaption>{p.stem}</figcaption></figure>'
        for p in paths
    )
    html = f"""<!DOCTYPE html>
<html lang="cs">
<head>
  <meta charset="utf-8" />
  <title>{heading}</title>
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
  <h1>{heading}</h1>
  <p>{blurb}
     Generováno {datetime.now(timezone.utc).strftime("%Y-%m-%d %H:%M UTC")}.</p>
  <main>
    {cards}
  </main>
</body>
</html>
"""
    (out_dir / "index.html").write_text(html, encoding="utf-8")
    print(f"  ✓ {out_dir.name}/index.html")


def main() -> None:
    for _vid, variant in VARIANTS.items():
        out_dir = OUT_ROOT / variant["outdir"]
        out_dir.mkdir(parents=True, exist_ok=True)
        print(f"Writing charts → {out_dir}")
        paths: list[Path] = []
        for spec in BASE_SERIES:
            paths.append(plot_forecast_variant(spec, variant, out_dir))
        write_index(
            out_dir,
            paths,
            variant["heading"],
            "Plná čára = katalog. Přerušovaná = pedagogická predikce.",
        )

    # Separate: MLP vs log-linear
    comp_dir = OUT_ROOT / "trends-components"
    comp_dir.mkdir(parents=True, exist_ok=True)
    print(f"Writing charts → {comp_dir}")
    comp_paths: list[Path] = []
    for spec in BASE_SERIES:
        p = plot_components(spec, comp_dir)
        if p:
            comp_paths.append(p)
    write_index(
        comp_dir,
        comp_paths,
        "Model 2 komponenty (MLP vs log-lineár)",
        "Zvlášť od blend grafů: zelená = MLP, fialová = log-lineární regrese, plná = katalog.",
    )

    # Separate: observed catalog only
    obs_dir = OUT_ROOT / "trends-observed"
    obs_dir.mkdir(parents=True, exist_ok=True)
    print(f"Writing charts → {obs_dir}")
    obs_paths: list[Path] = []
    for spec in BASE_SERIES:
        obs_paths.append(plot_observed_only(spec, obs_dir))
    write_index(
        obs_dir,
        obs_paths,
        "Jen katalog (bez predikce)",
        "Čistá pozorovaná data — detection bias / start katalogu je tu nejlépe vidět.",
    )

    print("Done.")


if __name__ == "__main__":
    main()
