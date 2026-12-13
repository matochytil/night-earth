# Night Earth — příprava na otázky (Complex Systems)

Materiál pro tebe: jak fungují predikce, vizualizace, odhady obětí, vzorce a Q&A.
Na UI: **Model 1 / Model 2** a **Okno: prezentace / odhad** (výchozí Model 2). Grafy: `scripts/out/trends/` + `trends-legacy/`. PDF: `docs/predikce.pdf`.

**Důležité:** oba predikční modely jsou **pedagogické**, ne vědecká předpověď hazardu. Prostor je vždy bootstrap historických souřadnic + jitter.

---

## 1. Zdroje dat (katalog)

| Hazard | Katalog | Co je v datech | Bias / omezení |
|--------|---------|----------------|----------------|
| Zemětřesení M≥5 | USGS ComCat | lon, lat, hloubka, magnituda, čas | Před ~1970 silný undercount (málo stanic) |
| Tsunami | NOAA NCEI | lokace, intenzita, oběti (katalog), čas | Lepší měření = víc záznamů v čase |
| Tornáda EF≥2 | SPC (USA) | USA-centrické; od ~1950 | F→EF škála, lepší hlášení |
| Tropické cyklóny | IBTrACS | globální bouře | Před satelity (~1970/80) neúplné |
| Povodně | DFO Flood Archive | hlavně od ~1985 | Dřívější roky = hindcast, ne měření |

### Proč SPC (USA), ne „světový“ katalog tornád?

1. **Neexistuje jeden oficiální globální standard** jako IBTrACS u cyklón. Záznamy jsou po státech (USA SPC/NCEI, Evropa ESWD, …) s různou kvalitou, škálami a pokrytím.
2. **SPC je veřejný, stabilní, dobře dokumentovaný** CSV od 1950 s F/EF škálou — ideální pro reprodukovatelný pipeline.
3. **USA má většinu dobře zdokumentovaných tornád** (~¾ světových záznamů v literatuře). Globální mapa by stejně vypadala „USA-heavy“ + díry jinde = falešný dojem úplnosti.
4. **Tornado Archive** (BAMS 2024+) skládá svět z více zdrojů, ale není jednoduchý open feed pro náš fetch; pořád neúplný a nejednotný.
5. **Pedagogicky je USA bias feature**, ne bug: „katalog ≠ planeta“.

**Otázka:** *Sbírala se data celou dobu stejně?*  
**Odpověď:** Ne. Roste hustota přístrojů, satelitů, standardů hlášení. Růst křivky často = lepší detekce. Model 1 kotví na moderním okně; Model 2 úmyslně trénuje na celém biasu.

**Otázka:** *Proč je na začátku tak málo měření — dělo se méně věcí, nebo horší pozorování?*  
**Odpověď:** Hlavně horší / neúplné pozorování (detection bias). Část nárůstu může být reálná u některých hazardů, ale u quakes M≥5 je historický undercount klasická lekce.

---

## 1b. Délka jevu na zeměkouli (přepínač Okno)

Katalogy typicky ukládají **čas začátku** (u tornád někdy délku trasy v mílíích), ne spolehlivý „end timestamp“ pro všechny hazardy. Proto:

| Režim | Co dělá | Typická délka viditelnosti |
|-------|---------|----------------------------|
| **Prezentace** | Dlouhé okno, ať jde historie číst | quakes ~0,75 roku; hazardy ~2,5 roku |
| **Odhad** | Charakteristická (řádová) doba jevu | quake ~1 den; tsunami ~2 dny; tornado ~2 h; cyclone ~10 dní; flood ~14 dní |

**Odhad ≠ přesná stopka každé události** — je to pedagogický řád velikosti. Po otázce „proč je země pořád plná katastrof?“ přepni na **Okno: odhad** — najednou je mapa skoro prázdná.

---

## 2. Model 1 — AR·cyklus

Skripty: `generate-forecast.mjs`, `generate-hazard-forecast.mjs`, `lib/yearly-path.mjs`.

**Krok za krokem**

1. Spočti roční počty \(N_{\mathrm{obs}}(t)\) z katalogu; ořízni neúplný poslední rok.
2. Vezmi **kotvicí okno** (moderní detekce, např. od 1975/1980/1985) → průměr \(A\).
3. Fit log-lineáru na okně: \(\log N \approx a + b t\). Drift do simulace je **tlumený** \(g\) (ne surový \(b\)).
4. Odhadni z okenních residuí \(\sigma\), \(\rho\) (AR1), amplitudu cyklu \(C\), periodu \(P\sim 5{,}5\)–\(7{,}5\) let.
5. Pro každý budoucí rok \(t = t_0,\ldots,2100\) spočti log-střední hodnotu + šum a zaokrouhli na počet jevů.
6. Umísti eventy: náhodný historický bod + jitter. Pokud \(N >\) render cap → sample + `deathScale`.

**Vzorce**

\[
\hat N_{\mathrm{lin}}(t)=e^{a+bt}
\qquad
\mu_t=\log(A\cdot F_t)+g(t-t_0)+C\sin\Bigl(\frac{2\pi t}{P}+\phi\Bigr)
\]

\[
\varepsilon_t=\rho\varepsilon_{t-1}+\sigma\sqrt{1-\rho^2}\,Z_t,\quad Z_t\sim\mathcal N(0,1)
\qquad
N_t=\mathrm{round}\bigl(e^{\mu_t+\varepsilon_t}\bigr)
\]

(\(\varepsilon\) soft-clip \(\tanh\); \(N_t\) v pásmu kolem trendu + strop. Hindcast: \(F_t<1\), \(g=0\), směr dozadu.)

---

## 3. Model 2 — MLP + log-lineár

### Kde je kód

| Soubor | Role |
|--------|------|
| **`scripts/model2-predikce-jadro.py`** | Jádro: sklearn LinearRegression + MLPRegressor + blend (váhy se trénují) |
| `scripts/legacy-generate-mlp-quakes.mjs` | Plný skript Modelu 2 (zemětřesení M≥5) |
| `scripts/legacy-generate-mlp-hazards.mjs` | Stejná metoda pro cyklóny/povodně |
| `public/data/*-forecast-legacy.*` | Výstup Modelu 2 na zeměkouli |

Spuštění jádra: `python scripts/model2-predikce-jadro.py`  
Plný pipeline: `node scripts/legacy-generate-mlp-quakes.mjs` → `forecast-m5-legacy.json`.

### `feature_roku` / `yearFeature`

\[
x(t)=\frac{t-1900}{50}
\]

Jen přeškálování roku pro MLP: 1900→0, 1950→1, 2000→2, 2100→4. **Bez stropu** — po konci katalogu \(x\) dál roste, síť může dál „růst“.

### Průchod

1. **`yearCounts`** — roční \(N_{\mathrm{obs}}(t)\) na **celé** historii (1900→teď), včetně detection bias.
2. **MLP** — \(x \to\) skrytá ReLU \(\to \log N\). V jádře: `sklearn.neural_network.MLPRegressor`; v legacy JS: ruční backprop.
3. **Log-lineár** — OLS \(\log N \approx a + b t\) (`LinearRegression` / `fitLogLinear`).
4. **Blend bez šumu:** \(N = \mathrm{round}(0{,}55\,e^{\mathrm{MLP}(x)} + 0{,}45\,e^{a+bt})\).
5. **Bootstrap + jitter** — historické epicentrum → Ring of Fire i v 2100.
6. **`MAX_RENDER_PER_YEAR` / `deathScale`** — do GPU max ~tisíce bodů; `deathScale = count / rendered`, aby sample nepodhodnocoval oběti. Grafy berou plný `count`.

Proč „exploduje“: naučí se detection climb a vytáhne ho do budoucnosti. Hladká čára = žádné AR(1).

---

## 4. Vizuální velikost bodů

### Zemětřesení

\[
\mathrm{magScale} = 10^{0{,}5\,(M-5)}
\qquad
\mathrm{gl\_PointSize} \propto \mathrm{magScale}\,/\,\mathrm{distance}
\]

Pedagogicky ~ **délka ruptury**, ne energie \(E\sim 10^{1{,}5 M}\). Clamp max pixelů.

### Ostatní hazardy

\[
\mathrm{scale} = 1{,}35^{\mathrm{clamp}(I-2,\,0,\,5)}
\]

Tsunami mají expandující prstence (vizuální metafora vlny).

---

## 5. Počet mrtvých a podíl z populace

### Zemětřesení

\[
\mathbb{E}[\mathrm{deaths}\mid M] = 0{,}2 \cdot 10^{1{,}5\,(M-5)}
\]

Orientačně: M5≈0,2 · M6≈6 · M7≈200 · M8≈6000 · M9≈200000.  
Ne PAGER — ignoruje expozici a budovy.

### Hazard vrstvy

`deaths` z katalogu (nebo jitter) × `deathScale`.

### Populace

Lineární interpolace UN/historických kotiev 1900→2100.  
Podíl = kumulativní oběti / světová populace v daném roce.

---

## 6. Q&A — otázky, na které můžou přijít (a tvoje reakce)

### A. Data a bias

**Q: Odkud máte data a jak vypadají?**  
A: USGS, NOAA NCEI, SPC, IBTrACS, DFO — veřejné katalogy (souřadnice, čas, magnituda/intenzita, u některých oběti). Night Earth = agregátor + vizualizace + pedagogické predikce.

**Q: Sbírala se data celou dobu stejně?**  
A: Ne — viz §1. Detection bias je hlavní lekce projektu.

**Q: Proč je na začátku tak málo měření — méně katastrof, nebo horší pozorování?**  
A: Hlavně horší / neúplné pozorování. Před ~1970 málo stanic; před satelity neúplné cyklóny; pozdější start tornád/povodní. Část nárůstu může být reálná u některých hazardů, ale undercount je klasika — proto Model 1 kotví na moderním okně.

**Q: Proč USA dominují u tornád?**  
A: Není jeden oficiální globální standard. SPC je otevřený a konzistentní. USA bias = pedagogický bod: katalog ≠ planeta.

**Q: Proč před 1950 / 1970 / 1985 skoro nic?**  
A: Začátek katalogu nebo špatná detekce. U tornád/povodní doplňujeme **hindcast**.

### B. Mapa — velikost a délka

**Q: Jak se určuje velikost katastrofy na mapě?**  
A: Quakes \(10^{0{,}5(M-5)}\) (~délka ruptury); ostatní z intensity. Čitelnost, ne energie ani ztráty.

**Q: Proč se katastrofy ukazují tak dlouho?** *(→ přepni Okno: odhad)*  
A: Prezentace drží body měsíce–roky kvůli čitelnosti. **Okno: odhad** = řádové doby (tornádo ~hodiny, quake ~den, cyklón/povodně dny–týdny). Katalogy většinou nemají spolehlivý end-time.

**Q: Proč je země pořád plná teček?**  
A: Stejné — dlouhé prezentační okno. Nejsilnější demo = přepnout na Odhad.

**Q: Proč mapa 2100 vypadá jako dnes?**  
A: Bootstrap historických lokací. Model nepohybuje deskami ani klimatem.

### C. Oběti

**Q: Jak se počítá odhad mrtvých?**  
A: Quakes: \(0{,}2\cdot 10^{1{,}5(M-5)}\) jen z M. Ostatní: katalog × deathScale. Ne pojistný / PAGER model.

**Q: Jak vzniká podíl z populace?**  
A: Kumulativní oběti / interpolovaná světová populace v daném roce.

**Q: Proč i při milionech jevů nevypadá % apokalypticky?**  
A: Roste populace; hodně M5≈0 obětí; render cap; model neřeší budoucí města v riziku.

### D. Modely

**Q: Jakým modelem to bylo predikováno?**  
A: Model 1 = kotva + tlumený trend + AR(1) + cyklus. Model 2 = ReLU-MLP + log-lineár, blend 0.55/0.45. Přepínač vpravo nahoře.

**Q: Je to AI / neuronová síť?**  
A: Model 2 ano (malá MLP, ukázka `model2-predikce-jadro.py`). Model 1 ne. Ani jeden není fyzikální předpověď.

**Q: Co je feature_roku?**  
A: \(x=(t-1900)/50\) — přeškálovaný rok do MLP, bez stropu.

**Q: Proč Model 2 roste šíleně?**  
A: Detection climb extrapolovaný do 2100 + hladký blend. Proto ho ukazujeme.

**Q: Co je AR(1)?**  
A: Letošní odchylka částečně závisí na loňské + nový šum → zubatá řada.

**Q: Co by se stalo při tréninku jen po 1980?**  
A: Model 2 by často „zklidněl“ — méně detection climb.

**Q: Co použít pro rozhodnutí o riziku?**  
A: Ani jeden forecast. Oficiální zdroje (PAGER, normy, klimatické scénáře). App ukazuje, jak data a naivní fit klamou.

### E. Complex Systems

**Q: Co je tu komplexní systém?**  
A: Detekční síť + společnost (hlášení) + hazard + expozice. Katalog ≠ příroda. Predikce bez procesu = nebezpečná extrapolace.

---

## 7. Rychlá cheat-sheet vzorců

| Účel | Vzorec |
|------|--------|
| Log-lineár | \(\hat N = e^{a+bt}\) |
| AR(1) | \(\varepsilon_t=\rho\varepsilon_{t-1}+\sigma\sqrt{1-\rho^2}Z_t\) |
| Model 1 count | \(N=\mathrm{round}(e^{\mu+\varepsilon})\) |
| MLP feature | \(x=(t-1900)/50\) |
| Model 2 blend | \(0{,}55\,e^{\mathrm{MLP}}+0{,}45\,e^{a+bt}\) |
| Velikost quake | \(\propto 10^{0{,}5(M-5)}\) |
| Oběti quake | \(0{,}2\cdot 10^{1{,}5(M-5)}\) |
| deathScale | \(N_{\mathrm{model}}/\mathrm{rendered}\) |

---

## 8. Grafy

| Složka | Co ukazuje |
|--------|------------|
| `scripts/out/trends-observed/` | Jen katalog, bez predikce |
| `scripts/out/trends/` | Model 1 (AR·cyklus) |
| `scripts/out/trends-legacy/` | Model 2 blend |
| `scripts/out/trends-components/` | Model 2: MLP vs log-lineár (zvlášť) |

Přegenerování: `python scripts/plot-hazard-trends.py`  
PDF: `python scripts/build-predikce-pdf.py`
