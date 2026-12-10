/** Pedagogical copy for forecast-model toggle + critical-thinking panel. */

export type ForecastModelId = "believable" | "legacy";

export type ModelDoc = {
  id: ForecastModelId;
  shortLabel: string;
  title: string;
  blurb: string;
  how: string[];
  sources: { hazard: string; catalog: string; note: string }[];
  questions: string[];
};

export const FORECAST_MODELS: Record<ForecastModelId, ModelDoc> = {
  believable: {
    id: "believable",
    shortLabel: "Uvěřitelný",
    title: "Uvěřitelný model (kotva + AR(1) + cyklus)",
    blurb:
      "Pedagogická predikce, která se snaží vypadat jako pokračování katalogu: mírný dlouhodobý trend, meziroční šum a víceleté cykly. Stále to není vědecká předpověď hazardu.",
    how: [
      "Kotva na „stabilní“ okno katalogu (např. satelitní éra / moderní detekce), ne na celý 1900→dnes bias.",
      "Log-trend je silně tlumený (řádově ≤ ~1 %/rok), aby neexplodoval.",
      "Residua: AR(1) + sinusový víceletý cyklus (~5–8 let) → rok od roku se to „třese“ jako historie.",
      "Prostor: bootstrap historických souřadnic + jitter (žádná fyzika ruptury / trasy bouře).",
      "Tornáda a povodně mají i hindcast do 1900 (detection fade), aby vrstva nečíhala až od začátku katalogu.",
    ],
    sources: [
      {
        hazard: "Zemětřesení M≥5",
        catalog: "USGS ComCat",
        note: "Instrumentální éra; před ~1970 silný undercount.",
      },
      {
        hazard: "Tsunami",
        catalog: "NOAA NCEI",
        note: "Historický katalog; kvalita a úplnost rostou s měřením.",
      },
      {
        hazard: "Tornáda EF≥2",
        catalog: "SPC (USA)",
        note: "Od ~1950; změna škálování (F→EF) a hlášení.",
      },
      {
        hazard: "Tropické cyklóny",
        catalog: "IBTrACS",
        note: "Před satelity (~1970/80) výrazně neúplné.",
      },
      {
        hazard: "Povodně",
        catalog: "DFO Flood Archive",
        note: "Hlavně od ~1985; dřívější roky = hindcast, ne měření.",
      },
    ],
    questions: [
      "Kde přesně bereme data — a co katalog vůbec nevidí?",
      "Sbírala se data celou dobu stejně? Co je detekce vs. aktivita?",
      "Proč kotvíme trend na moderním okně, ne na celém 1900–2025?",
      "Je AR(1)+cyklus „fyzika“, nebo jen vizuálně uvěřitelný generátor?",
      "Proč prostorový vzor v roce 2100 vypadá jako dnešní mapa?",
      "Jaký podíl obětí/populace dává i „klidná“ predikce — a co model ignoruje (expozice, zranitelnost)?",
      "Co by se stalo, kdybychom odstranili šum a nechali jen hladký trend?",
    ],
  },
  legacy: {
    id: "legacy",
    shortLabel: "Extrémní (MLP)",
    title: "Extrémní model (ReLU-MLP + log-lineár na celém biasu)",
    blurb:
      "Původní „naivní“ predikce z GitHubu / stejná metodika: neuronová síť + log-lineární extrapolace trénovaná na celých ročních počtech včetně detection bias. Často hladká a nereálně rostoucí — záměrně k diskusi.",
    how: [
      "Vstup: rok jako rostoucí feature (year−1900)/50 — bez stropu.",
      "Malá ReLU MLP predikuje log(počet); blend 55 % MLP + 45 % log-lineár.",
      "Trénink na celém katalogu (včetně éry, kdy se jevy téměř neměřily) → model „vidí“ růst detekce jako růst přírody.",
      "Žádný meziroční šum: křivka je hladká (u povodní se navíc padují prázdné roky 1900→start katalogu, aby bias climb byl ještě silnější).",
      "Prostor opět jen bootstrap + jitter. Zemětřesení z GitHubu rostou k desítkám tisíc M≥5/rok.",
    ],
    sources: [
      {
        hazard: "Zemětřesení / tsunami / tornáda",
        catalog: "Stejné katalogy jako u uvěřitelného modelu",
        note: "Soubory *-legacy z commitu na GitHubu (MLP).",
      },
      {
        hazard: "Cyklóny / povodně",
        catalog: "IBTrACS / DFO",
        note: "Stejná MLP metodika znovu spočítaná (na GitHubu dřív hurikán z EONET).",
      },
    ],
    questions: [
      "Proč model předpovídá růst počtu jevů — aktivita, nebo historie měření?",
      "Co by se stalo, kdybychom trénovali jen na datech po 1980?",
      "Proč je predikce hladká, když katalog je „zubatý“?",
      "Je MLP tady fyzikální model, nebo curve-fitting s nebezpečnou extrapolací?",
      "Proč i při explodujícím počtu jevů nemusí „oběti/populace“ vypadat apokalypticky (render cap, deathScale)?",
      "Jak poznáš, že jsi namontoval detection bias do budoucnosti?",
      "Který model bys použil v rozhodnutí o riziku — a proč ani jeden nestačí?",
    ],
  },
};
