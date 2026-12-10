# Night Earth — Seismic Memory

Noční globus (NASA Black Marble) + USGS M≥5 od 1900 a **pedagogická predikce do 2050** pro výuku komplexních systémů.

## Spuštění

```bash
npm install
npm run dev
```

## Data

```bash
npm run fetch:quakes   # USGS M≥5 1900→teď
npm run forecast       # MLP+trend forecast (záměrně i na starých datech)
```

Predikce **není** vědecká předpověď zemětřesení. Model se učí na celém katalogu včetně detection bias, prostor = bootstrap historických epicenter.

## Ovládání

- tažení / scroll / timeline scrubber
- po „teď“ fialový nádech = syntetická budoucnost

## Kredit

- Night lights: NASA Earth Observatory / Black Marble 2016
- Earthquakes: USGS ANSS Comprehensive Catalog
