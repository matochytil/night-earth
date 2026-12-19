# Night Earth — Hazard Memory (Complex Systems)

Noční globus (NASA Black Marble) + historické katastrofy a **pedagogické predikce do 2100**.  
Oba predikční modely jsou výukové — **ne** vědecká předpověď hazardu.

## Prohlížet globus (bez instalace)

**Live demo (GitHub Pages):**  
https://matochytil.github.io/night-earth/

Stačí otevřít odkaz v prohlížeči.

## Stáhnout celý projekt

- **ZIP:** na GitHubu tlačítko zelené **Code → Download ZIP**  
  https://github.com/matochytil/night-earth
- **Git:** `git clone https://github.com/matochytil/night-earth.git`

## Spuštění lokálně (vývoj / úpravy)

Potřebuješ [Node.js](https://nodejs.org/) (LTS). Po stažení ZIP otevři **vnitřní** složku projektu (tu s `package.json`), ne jen nadřazený ZIP adresář.

```bash
cd night-earth-master
npm install
npm run dev
```

`npm install` je povinné — bez něj `npm run dev` skončí hláškou `'vite' is not recognized`.  
Po instalaci otevři http://localhost:5173/

Při `git clone` se složka jmenuje `night-earth` místo `night-earth-master`.

```bash
npm run build      # produkční build do dist/
npm run plot:trends  # přegenerovat grafy (Python + matplotlib)
```

## Ovládání na globu

| Ovládání | Význam |
|----------|--------|
| Drag / scroll | Otáčení a zoom |
| Timeline | Historie → predikce |
| Vrstvy | Quakes, tsunami, tornáda, cyklóny, povodně |
| **Okno: prezentace / odhad** | Délka viditelnosti jevů na mapě |
| **Model 1 / Model 2** | Uvěřitelnější AR·cyklus vs. extrémní MLP blend |
| **Noc / Plátno** | Tmavý vizuál vs. světlejší režim na projektor |

## Kde co najdeš

### Dokumentace a příprava na otázky

| Cesta | Obsah |
|-------|--------|
| [`docs/predikce.pdf`](docs/predikce.pdf) | Briefing PDF (Q&A, vzorce, grafy) |
| [`docs/predikce.md`](docs/predikce.md) | Stejný obsah jako Markdown |

### Grafy (roční počty)

| Složka | Co ukazuje |
|--------|------------|
| [`scripts/out/trends-observed/`](scripts/out/trends-observed/) | Jen katalog (bez predikce) |
| [`scripts/out/trends/`](scripts/out/trends/) | Model 1 (AR·cyklus) |
| [`scripts/out/trends-legacy/`](scripts/out/trends-legacy/) | Model 2 blend |
| [`scripts/out/trends-components/`](scripts/out/trends-components/) | Model 2: MLP vs log-lineární regrese |

### Důležité skripty

| Soubor | Role |
|--------|------|
| [`scripts/model2-predikce-jadro.py`](scripts/model2-predikce-jadro.py) | **Zjednodušené jádro Modelu 2** (sklearn MLP + log-lineár + blend) |
| [`scripts/legacy-generate-mlp-quakes.mjs`](scripts/legacy-generate-mlp-quakes.mjs) | Plný Model 2 — zemětřesení |
| [`scripts/legacy-generate-mlp-hazards.mjs`](scripts/legacy-generate-mlp-hazards.mjs) | Plný Model 2 — cyklóny / povodně |
| [`scripts/generate-forecast.mjs`](scripts/generate-forecast.mjs) | Model 1 — zemětřesení |
| [`scripts/generate-hazard-forecast.mjs`](scripts/generate-hazard-forecast.mjs) | Model 1 — hazardy |
| [`scripts/plot-hazard-trends.py`](scripts/plot-hazard-trends.py) | Generování všech sad grafů |
| [`scripts/build-predikce-pdf.py`](scripts/build-predikce-pdf.py) | Sestavení `docs/predikce.pdf` |

Spuštění jádra Modelu 2:

```bash
python scripts/model2-predikce-jadro.py
```

### Data na globu

| Cesta | Obsah |
|-------|--------|
| `public/data/*.bin` + `*.meta.json` | Katalogy a forecasty (binární pack) |
| `public/data/*-forecast*.json` | JSON forecasty (včetně Modelu 2 `*-legacy`) |
| `public/textures/` | Textura Země (Black Marble) |

Zdroje katalogů: USGS ComCat, NOAA NCEI, SPC (tornáda USA), IBTrACS, DFO.

## Modely (stručně)

- **Model 1** — kotva moderního okna + tlumený trend + AR(1) + cyklus (zubatá řada).
- **Model 2** — ReLU-MLP + log-lineární regrese, blend `0.55 / 0.45` na celém katalogu (detection bias → často explozivní růst).

Prostor událostí = bootstrap historických souřadnic + jitter (ne pohyb desek / klima).

## Kredit

- Night lights: NASA Earth Observatory / Black Marble 2016  
- Earthquakes: USGS ANSS ComCat  
- Tsunami: NOAA NCEI · Tornáda: SPC · Cyklóny: IBTrACS · Povodně: DFO  
