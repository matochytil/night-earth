"""
Build readable briefing PDF for Complex Systems presentation prep.

Reads docs/predikce.md (for completeness) and embeds trend charts.
Out: docs/predikce.pdf

Run:  python scripts/build-predikce-pdf.py
"""

from __future__ import annotations

from pathlib import Path

from fpdf import FPDF

ROOT = Path(__file__).resolve().parents[1]
DOCS = ROOT / "docs"
OUT_PDF = DOCS / "predikce.pdf"
TRENDS = ROOT / "scripts" / "out" / "trends"
TRENDS_LEGACY = ROOT / "scripts" / "out" / "trends-legacy"
TRENDS_COMPONENTS = ROOT / "scripts" / "out" / "trends-components"
TRENDS_OBSERVED = ROOT / "scripts" / "out" / "trends-observed"

FONT_CANDIDATES = [
    Path(r"C:\Windows\Fonts\arial.ttf"),
    Path(r"C:\Windows\Fonts\calibri.ttf"),
    Path(r"C:\Windows\Fonts\segoeui.ttf"),
]
FONT_BOLD_CANDIDATES = [
    Path(r"C:\Windows\Fonts\arialbd.ttf"),
    Path(r"C:\Windows\Fonts\calibrib.ttf"),
    Path(r"C:\Windows\Fonts\segoeuib.ttf"),
]

HAZARD_IDS = ["earthquakes", "tsunami", "tornado", "cyclone", "flood"]


def pick_font() -> tuple[Path, Path | None]:
    regular = next((p for p in FONT_CANDIDATES if p.exists()), None)
    if not regular:
        raise SystemExit("No TTF font found (need Arial/Calibri/Segoe for Czech).")
    bold = next((p for p in FONT_BOLD_CANDIDATES if p.exists()), None)
    return regular, bold


class BriefPDF(FPDF):
    def __init__(self) -> None:
        super().__init__(format="A4", unit="mm")
        self.set_auto_page_break(auto=True, margin=16)
        regular, bold = pick_font()
        self.add_font("Body", "", str(regular))
        if bold:
            self.add_font("Body", "B", str(bold))
        else:
            self.add_font("Body", "B", str(regular))

    def header(self) -> None:
        if self.page_no() == 1:
            return
        self.set_font("Body", "", 8)
        self.set_text_color(90, 100, 120)
        self.cell(0, 6, "Night Earth · příprava na otázky", align="R")
        self.ln(4)

    def footer(self) -> None:
        self.set_y(-12)
        self.set_font("Body", "", 8)
        self.set_text_color(120, 130, 150)
        self.cell(0, 8, f"{self.page_no()}", align="C")

    def _mc(self, h: float, text: str, **kwargs) -> None:
        self.set_x(self.l_margin)
        self.multi_cell(self.epw, h, text, new_x="LMARGIN", new_y="NEXT", **kwargs)

    def h1(self, text: str) -> None:
        self.set_font("Body", "B", 18)
        self.set_text_color(20, 28, 48)
        self._mc(9, text)
        self.ln(2)

    def h2(self, text: str) -> None:
        self.ln(3)
        self.set_font("Body", "B", 13)
        self.set_text_color(30, 45, 80)
        self._mc(7, text)
        self.ln(1)

    def h3(self, text: str) -> None:
        self.ln(2)
        self.set_font("Body", "B", 11)
        self.set_text_color(40, 55, 95)
        self._mc(6, text)
        self.ln(0.5)

    def body(self, text: str) -> None:
        self.set_font("Body", "", 10)
        self.set_text_color(25, 30, 40)
        self._mc(5.2, text)
        self.ln(1)

    def bullet(self, text: str) -> None:
        self.set_font("Body", "", 10)
        self.set_text_color(25, 30, 40)
        self._mc(5.2, f"-  {text}")

    def qa(self, q: str, a: str) -> None:
        self.set_font("Body", "B", 10)
        self.set_text_color(25, 30, 40)
        self._mc(5.2, f"Q: {q}")
        self.set_font("Body", "", 10)
        self.set_text_color(45, 55, 70)
        self._mc(5.2, f"A: {a}")
        self.ln(1.5)

    def formula(self, text: str) -> None:
        self.set_font("Body", "", 10)
        self.set_text_color(20, 40, 90)
        self.set_fill_color(235, 240, 250)
        self._mc(6, f"  {text}", fill=True)
        self.ln(1.5)

    def chart(self, path: Path, caption: str) -> None:
        if not path.exists():
            self.body(f"[chybi graf: {path.name}]")
            return
        self.ln(1)
        if self.get_y() > 200:
            self.add_page()
        self.set_x(self.l_margin)
        self.image(str(path), w=self.epw)
        self.set_font("Body", "", 8)
        self.set_text_color(90, 100, 120)
        self._mc(4.5, caption)
        self.ln(2)


def build() -> None:
    pdf = BriefPDF()
    pdf.set_margins(16, 16, 16)
    pdf.add_page()

    pdf.h1("Night Earth — příprava na otázky")
    pdf.body(
        "Complex Systems briefing. Oba predikční modely jsou pedagogické, "
        "ne vědecká předpověď hazardu. Prostor = bootstrap historických souřadnic + jitter. "
        "Na UI: Model 1 / Model 2 a Okno: prezentace / odhad (výchozí Model 2). "
        "Plný text: docs/predikce.md."
    )

    pdf.h2("1. Zdroje dat")
    pdf.bullet("Zemětřesení M≥5 — USGS ComCat (před ~1970 silný undercount)")
    pdf.bullet("Tsunami — NOAA NCEI (kvalita roste s měřením)")
    pdf.bullet("Tornáda EF≥2 — SPC USA od ~1950 (F→EF, hlášení)")
    pdf.bullet("Tropické cyklóny — IBTrACS (před satelity neúplné)")
    pdf.bullet("Povodně — DFO od ~1985 (dřívějšek = hindcast)")

    pdf.h3("Proč SPC USA, ne světový katalog tornád?")
    pdf.bullet(
        "Není jeden oficiální globální standard (na rozdíl od IBTrACS u cyklón)."
    )
    pdf.bullet(
        "SPC = otevřený, stabilní CSV od 1950 s F/EF — reprodukovatelný pipeline."
    )
    pdf.bullet(
        "USA má většinu dobře zdokumentovaných tornád; „světová“ mapa by stejně "
        "byla USA-heavy + díry jinde = falešná úplnost."
    )
    pdf.bullet(
        "Tornado Archive (BAMS) skládá svět z více zdrojů, ale není jednoduchý open feed "
        "a pořád je neúplný. USA bias bereme jako pedagogický bod: katalog != planeta."
    )
    pdf.body(
        "Sbírala se data celou dobu stejně? Ne. Růst v katalogu často = lepší detekce. "
        "Model 1 kotví na moderním okně; Model 2 (MLP) trénuje na celém biasu."
    )

    pdf.h2("1b. Délka jevu (Okno: prezentace / odhad)")
    pdf.body(
        "Katalogy typicky ukládají čas začátku, ne spolehlivý end pro všechny hazardy. "
        "Prezentace = dlouhé okno kvůli čitelnosti (~0.75 roku quakes, ~2.5 roku hazardy). "
        "Odhad = řádové doby: quake ~1 den, tsunami ~2 dny, tornado ~2 h, cyclone ~10 dní, "
        "flood ~14 dní. Po otázce „proč je země pořád plná katastrof?“ přepni na Odhad."
    )

    pdf.h2("2. Model 1 — AR·cyklus (uvěřitelnější)")
    pdf.body(
        "1) Roční počty z katalogu. 2) Kotva A = průměr moderního okna. "
        "3) Log-lineár a+b*t na okně; do simulace jde tlumený drift g. "
        "4) Z residuí odhad sigma, rho, cyklus C, perioda P. "
        "5) Pro t = t0..2100: mu + AR(1) šum -> N_t. "
        "6) Prostor = bootstrap + jitter; render cap -> deathScale."
    )
    pdf.formula("N_lin = exp(a + b*t)")
    pdf.formula("mu_t = log(A*F_t) + g*(t-t0) + C*sin(2*pi*t/P + phi)")
    pdf.formula(
        "eps_t = rho*eps_{t-1} + sigma*sqrt(1-rho^2)*Z_t ,   Z~N(0,1)   (tanh soft-clip)"
    )
    pdf.formula("N_t = round(exp(mu_t + eps_t))   (+ pasmo kolem trendu / strop)")
    pdf.body(
        "Hindcast (tornáda, povodně): stejný generátor dozadu, F_t < 1, g = 0. "
        "Skripty: generate-forecast.mjs, generate-hazard-forecast.mjs, lib/yearly-path.mjs."
    )

    pdf.h2("3. Model 2 — MLP + log-lineár (extrémní)")
    pdf.body(
        "Jádro výpočtu (ukáž na projektoru, váhy se trénují): "
        "scripts/model2-predikce-jadro.py"
    )
    pdf.body(
        "Plný pipeline: scripts/legacy-generate-mlp-quakes.mjs (+ hazards). "
        "Výstup na kouli: public/data/*-forecast-legacy.*"
    )
    pdf.body(
        "Průchod: 1) yearCounts na CELÉM katalogu. "
        "2) feature_roku x=(t-1900)/50 bez stropu. "
        "3) MLP: x -> skrytá ReLU -> log N (trénink). "
        "4) Log-lineární OLS baseline. "
        "5) Do 2100: blend BEZ šumu 0.55*MLP + 0.45*logLin. "
        "6) Bootstrap historických epicenter + jitter. "
        "7) deathScale = count/rendered při render cap."
    )
    pdf.formula("x(t) = (t - 1900) / 50")
    pdf.formula("N(t) = round( 0.55*exp(MLP(x)) + 0.45*exp(a+b*t) )")
    pdf.body(
        "Proč exploduje: naučí se detection climb (málo záznamů dřív → víc dnes) "
        "a vytáhne ho do budoucnosti. Hladká čára = žádné AR(1)."
    )

    pdf.h2("4. Vizuální velikost")
    pdf.formula("quake magScale = 10^(0.5*(M-5))   ->  PointSize ~ magScale / distance")
    pdf.body(
        "Pedagogicky ~ delka ruptury (ne energie ~10^(1.5 M)). Clamp max pixelu. "
        "Ostatni hazardy: scale = 1.35^clamp(I-2, 0, 5). Tsunami = expandujici prstence."
    )

    pdf.h2("5. Mrtvi a populace")
    pdf.formula("E[deaths | M] = 0.2 * 10^(1.5*(M-5))")
    pdf.body(
        "Orientace: M5~0.2, M6~6, M7~200, M8~6000, M9~2e5. Neni PAGER - ignoruje "
        "expozici a budovy. Hazard vrstvy berou deaths z katalogu * deathScale. "
        "Populace = linearni interpolace UN kotiev 1900-2100. Podil = obeti / populace."
    )

    pdf.add_page()
    pdf.h2("6. Q&A — otázky, na které můžou přijít (a tvoje reakce)")

    pdf.h3("Data — odkud, jak vypadají, bias")
    pdf.qa(
        "Odkud máte data a jak vypadají?",
        "Veřejné katalogy: USGS ComCat (quakes M≥5: lon, lat, hloubka, M, čas), "
        "NOAA NCEI (tsunami), SPC USA (tornáda EF≥2), IBTrACS (cyklóny), DFO (povodně). "
        "Night Earth je agregátor + vizualizace + pedagogické predikce, ne nový seismický katalog.",
    )
    pdf.qa(
        "Sbírala se data celou dobu stejně?",
        "Ne. Rostou přístroje, satelity, standardy hlášení. Růst křivky ≠ automaticky růst aktivity v přírodě.",
    )
    pdf.qa(
        "Proč je na začátku tak málo měření — dělo se méně věcí, nebo bylo horší pozorování?",
        "Hlavně horší / neúplné pozorování (detection bias). Před ~1970 málo seismických stanic; "
        "před satelity neúplné cyklóny; tornáda a povodně mají pozdější start katalogu. "
        "Část nárůstu může být reálná (expozice, klima u některých hazardů), ale u quakes M≥5 "
        "je historický undercount klasická lekce — proto Model 1 kotví na moderním okně.",
    )
    pdf.qa(
        "Proč před 1950 / 1970 / 1985 skoro nic?",
        "Začátek katalogu nebo špatná detekce. U tornád a povodní doplňujeme syntetický hindcast, "
        "aby vrstva na timeline „nepopnula“ z nuly.",
    )
    pdf.qa(
        "Proč SPC USA a ne světový katalog tornád?",
        "Není jeden oficiální globální standard (na rozdíl od IBTrACS). SPC = otevřený, konzistentní EF od 1950. "
        "Tornado Archive skládá svět, ale je neúplný. USA bias bereme jako pedagogický bod: katalog ≠ planeta.",
    )

    pdf.h3("Mapa — velikost, délka, hustota")
    pdf.qa(
        "Jak se určuje velikost katastrofy na mapě?",
        "Quakes: magScale = 10^(0.5*(M-5)) → velikost bodu ~ délka ruptury (pedagogicky), ne energie. "
        "Ostatní hazardy: scale = 1.35^clamp(I-2,0,5) z intensity. Clamp max pixelů, ať M8 nezakryje Zemi. "
        "Není to mapa ztrát ani jouly.",
    )
    pdf.qa(
        "Proč se katastrofy ukazují tak dlouho? (→ přepni Okno: odhad)",
        "Režim Prezentace drží body měsíce–roky kvůli čitelnosti historie. "
        "Přepni na Okno: odhad → řádové doby jevu (quake ~1 den, tsunami ~2 dny, tornado ~2 h, "
        "cyklon ~10 dní, flood ~14 dní). Najednou je mapa skoro prázdná. "
        "Katalogy většinou nemají spolehlivý end-time — jde o odhad, ne přesnou stopku.",
    )
    pdf.qa(
        "Proč je země pořád plná teček i když „nic zrovna neběží“?",
        "Stejná odpověď: dlouhé prezentační okno. Ukázat přepínač Odhad je nejsilnější demo.",
    )
    pdf.qa(
        "Proč mapa v roce 2100 vypadá prostorově jako dnes?",
        "Bootstrap historických epicenter/drah + jitter. Model nepohybuje deskami ani klimatem — "
        "jen počet v čase; prostor bere z historie.",
    )

    pdf.h3("Oběti a populace")
    pdf.qa(
        "Jak se počítá odhad mrtvých?",
        "Zemětřesení: E[deaths|M] = 0.2 * 10^(1.5*(M-5)) — jen z magnitudy (M5~0.2, M6~6, M7~200, M8~6000, M9~2e5). "
        "Úmyslně hrubé, ne USGS PAGER: ignoruje expozici a budovy. "
        "Ostatní hazardy: deaths z katalogu (nebo jitter kolem něj) × deathScale. "
        "Kumulativně = součet jevů do kurzoru na timeline.",
    )
    pdf.qa(
        "Jak vzniká podíl z populace?",
        "Populace = lineární interpolace UN/historických kotiev 1900→2100. "
        "Podíl = kumulativní oběti / světová populace v daném roce.",
    )
    pdf.qa(
        "Proč i při milionech jevů (Model 2) nevypadá % jako konec světa?",
        "Roste i populace; hodně M5 má skoro 0 obětí; render cap + deathScale; "
        "model neřeší budoucí města v riziku ani zranitelnost staveb.",
    )

    pdf.h3("Modely — co predikuje, jak, proč")
    pdf.qa(
        "Jakým modelem to bylo predikováno?",
        "Dva pedagogické: Model 1 = kotva moderního okna + tlumený trend + AR(1) + cyklus (zubatá řada). "
        "Model 2 = malá ReLU-MLP + log-lineární regrese, blend 0.55/0.45 na celém katalogu včetně biasu. "
        "Přepínač vpravo nahoře (výchozí Model 2). Prostor vždy bootstrap historie.",
    )
    pdf.qa(
        "Je to AI / neuronová síť?",
        "Model 2 ano — malá MLP (ukázka: scripts/model2-predikce-jadro.py, sklearn). "
        "Model 1 ne — stochastický časový generátor. Ani jeden není fyzikální předpověď hazardu.",
    )
    pdf.qa(
        "Co přesně Model 2 počítá?",
        "1) Log-lineár: log(počet)≈a+b*rok → počet=exp(...). "
        "2) MLP: feature_roku=(rok-1900)/50 → skrytá ReLU → log(počet). "
        "3) predikce = 0.55*počet_MLP + 0.45*počet_logLin (průměr v prostoru počtu, ne logu).",
    )
    pdf.qa(
        "Proč Model 2 roste tak šíleně?",
        "Naučil se detection climb (málo záznamů dřív → víc dnes) a extrapoluje ho do 2100 + hladký blend bez šumu. "
        "Přesně proto ho ukazujeme — lekce o naivní extrapolaci.",
    )
    pdf.qa(
        "Proč Model 1 pořád trochu roste, když seismika je „stacionární“?",
        "Pedagogický mírný tlumený drift + šum; kotva je moderní éra. "
        "Není to tvrzení „Země se bude třást víc“.",
    )
    pdf.qa(
        "Co je AR(1)?",
        "Autoregrese 1. řádu: letošní odchylka částečně závisí na loňské + nový šum → zubatá řada podobná katalogu.",
    )
    pdf.qa(
        "Co je feature_roku / yearFeature?",
        "x = (rok − 1900) / 50. Jen přeškálování vstupu do MLP (1900→0, 1950→1, 2000→2, 2100→4). "
        "Bez stropu, takže po konci katalogu dál roste a síť může dál „růst“.",
    )
    pdf.qa(
        "Co by se stalo při tréninku Modelu 2 jen po 1980?",
        "Často by „zklidněl“ — méně detection climb v trénovacích datech. Dobrá kontrolní otázka od publika.",
    )
    pdf.qa(
        "Co znamená PREDIKCE · AR / MLP na HUD?",
        "Jsi v budoucnosti na timeline; aktivní je Model 1 (AR) nebo Model 2 (MLP) forecast.",
    )
    pdf.qa(
        "Proč nevidíme všechny modelové eventy (render cap)?",
        "Model může spočítat tisíce–desetitisíce jevů/rok, ale do GPU/browseru jde max ~tisíce bodů. "
        "deathScale = count/rendered, aby sample nepodhodnocoval oběti. Grafy berou plný count.",
    )

    pdf.h3("Meta / Complex Systems / rizika")
    pdf.qa(
        "Co je tu komplexní systém?",
        "Detekční síť + společnost (hlášení) + hazard + expozice. Katalog ≠ příroda. "
        "Predikce bez modelu procesu = nebezpečná extrapolace.",
    )
    pdf.qa(
        "Co bych měl použít pro rozhodnutí o riziku?",
        "Ani jeden z těchto forecastů. Oficiální zdroje (PAGER, stavební normy, klimatické scénáře). "
        "Tahle app ukazuje, jak data a naivní fit klamou.",
    )

    pdf.h2("7. Cheat-sheet")
    pdf.formula("N_lin = exp(a+b t)     |     eps_t = rho*eps_{t-1} + sigma*sqrt(1-rho^2)*Z")
    pdf.formula("Model 1: N = round(exp(mu+eps))     |     Model 2 x=(t-1900)/50")
    pdf.formula("blend: 0.55*exp(MLP)+0.45*exp(a+bt)     |     size ~ 10^(0.5(M-5))")
    pdf.formula("deaths = 0.2 * 10^(1.5(M-5))     |     deathScale = N_model / rendered")

    # Charts
    pdf.add_page()
    pdf.h2("8. Grafy — jen katalog (bez predikce)")
    pdf.body("Čistá data na ukázku detection bias. scripts/out/trends-observed/")
    for hid in HAZARD_IDS:
        pdf.chart(TRENDS_OBSERVED / f"{hid}.png", f"Katalog · {hid}")

    pdf.add_page()
    pdf.h2("9. Grafy — Model 1 (AR·cyklus)")
    pdf.body("Observed + (hindcast) + forecast. scripts/out/trends/")
    for hid in HAZARD_IDS:
        pdf.chart(TRENDS / f"{hid}.png", f"Model 1 · {hid}")

    pdf.add_page()
    pdf.h2("10. Grafy — Model 2 blend")
    pdf.body("Observed + blend forecast. scripts/out/trends-legacy/")
    for hid in HAZARD_IDS:
        pdf.chart(TRENDS_LEGACY / f"{hid}.png", f"Model 2 blend · {hid}")

    pdf.add_page()
    pdf.h2("11. Grafy — Model 2 komponenty (MLP vs logLin)")
    pdf.body(
        "Zvlášť od blend grafů: MLP a log-lineární regrese v jednom grafu. "
        "scripts/out/trends-components/"
    )
    for hid in HAZARD_IDS:
        pdf.chart(TRENDS_COMPONENTS / f"{hid}.png", f"Komponenty · {hid}")

    OUT_PDF.parent.mkdir(parents=True, exist_ok=True)
    pdf.output(str(OUT_PDF))
    print(f"Wrote {OUT_PDF}")


if __name__ == "__main__":
    build()
