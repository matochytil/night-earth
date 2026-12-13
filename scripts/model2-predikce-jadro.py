"""
Model 2 — jádro výpočtu predikce (MLP + log-lineární regrese + vážený průměr)

Co se počítá:
  1) log-lineární regrese:  log(počet) ≈ a + b * rok
     → počet_lin = exp(a + b * rok)
  2) MLP:                  feature_roku(rok) → skrytá vrstva → log(počet)
     → počet_mlp = exp(výstup_MLP)
  3) vážený průměr v prostoru počtu (ne logu):
       predikce = 0.55 * počet_mlp + 0.45 * počet_lin

feature_roku(rok) = (rok - 1900) / 50
  → číselný vstup pro síť: 1900→0, 1950→1, 2000→2, 2100→4.
  Rok se tím jen přeškáluje; nemá strop, takže po konci katalogu dál roste.

Ukázková data níže jsou fiktivní (málo záznamů dřív → víc později).
Váhy MLP a (a,b) regrese se počítají tréninkem — nejsou hardcodované.

Spuštění:  python scripts/model2-predikce-jadro.py
"""

from __future__ import annotations

import numpy as np
from sklearn.linear_model import LinearRegression
from sklearn.neural_network import MLPRegressor

# ---------------------------------------------------------------------------
# Vstup: roční počty (ukázka detection climb)
# ---------------------------------------------------------------------------

roky = np.array(
    [1900, 1920, 1940, 1960, 1980, 2000, 2010, 2020],
    dtype=float,
)
pocty = np.array(
    [20, 40, 80, 200, 800, 1500, 1700, 1800],
    dtype=float,
)

log_pocty = np.log(np.maximum(pocty, 1.0))


def feature_roku(rok: float | np.ndarray) -> float | np.ndarray:
    """Přeškálovaný rok jako vstup do MLP: (rok - 1900) / 50."""
    return (rok - 1900.0) / 50.0


# ---------------------------------------------------------------------------
# 1) Log-lineární regrese  (sklearn LinearRegression na log počtu)
#    ekvivalent OLS: log(počet) = a + b * rok
# ---------------------------------------------------------------------------

regrese = LinearRegression()
regrese.fit(roky.reshape(-1, 1), log_pocty)
# regrese.intercept_ = a ,  regrese.coef_[0] = b


def predikce_log_linear(rok: float) -> float:
    log_hat = regrese.predict(np.array([[rok]]))[0]
    return float(np.exp(log_hat))


# ---------------------------------------------------------------------------
# 2) MLP  (sklearn MLPRegressor)
#    vstup: feature_roku(rok)   cíl: log(počet)
#    architektura: 1 → 8 ReLU → 1  (malá síť jako v projektu)
# ---------------------------------------------------------------------------

X = feature_roku(roky).reshape(-1, 1)

mlp = MLPRegressor(
    hidden_layer_sizes=(8,),
    activation="relu",
    solver="lbfgs",  # malá data — uzavřený solver místo SGD
    max_iter=2000,
    random_state=0,
)
mlp.fit(X, log_pocty)


def predikce_mlp(rok: float) -> float:
    x = np.array([[feature_roku(rok)]])
    log_hat = mlp.predict(x)[0]
    return float(np.exp(log_hat))


# ---------------------------------------------------------------------------
# 3) Vážený průměr (blend Modelu 2)
# ---------------------------------------------------------------------------

VAHA_MLP = 0.55
VAHA_LOGLINEAR = 0.45


def predikce_model2(rok: float) -> dict:
    pocet_mlp = predikce_mlp(rok)
    pocet_lin = predikce_log_linear(rok)
    pocet = VAHA_MLP * pocet_mlp + VAHA_LOGLINEAR * pocet_lin
    return {
        "rok": rok,
        "pocet_mlp": pocet_mlp,
        "pocet_log_linear": pocet_lin,
        "pocet_predikce": max(1, int(round(pocet))),
    }


# ---------------------------------------------------------------------------
# Výpis
# ---------------------------------------------------------------------------

print("Naučená log-lineární regrese:")
print(f"  log(počet) = {regrese.intercept_:.4f} + {regrese.coef_[0]:.6f} * rok")
print(f"  růst ≈ {(np.exp(regrese.coef_[0]) - 1) * 100:.2f} % / rok")
print()
print("Predikce (MLP / log-lin / blend 0.55/0.45):")
for rok in (2027, 2050, 2100):
    r = predikce_model2(rok)
    print(
        f"  {r['rok']}:  "
        f"MLP={r['pocet_mlp']:.0f}  "
        f"logLin={r['pocet_log_linear']:.0f}  "
        f"→ {r['pocet_predikce']}"
    )
