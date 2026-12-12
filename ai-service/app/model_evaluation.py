"""Perbandingan model prediksi omzet & porsi harian.

Semua kandidat dinilai dengan cara yang sama:
- data diurutkan menurut waktu, lalu diuji dengan *expanding-window* (`TimeSeriesSplit`): latih di
  masa lalu, uji di hari-hari setelahnya, tidak pernah mengintip masa depan;
- fitur yang sama (`forecasting.build_features`, tanpa kebocoran target);
- metrik yang sama: MAE, RMSE, MAPE pada seluruh hari uji.

Jalankan:  python -m app.model_evaluation            (data sintetis, lihat catatan di bawah)
           python -m app.model_evaluation --transactions transaksi.json   (data asli)

CATATAN DATA: file rekap manual Bu Ningsih belum punya tanggal valid (hanya ±4 halaman), sehingga
belum ada deret harian untuk dinilai. Selama itu, perbandingan memakai data SINTETIS yang
dibangkitkan di `synthetic_daily` (pola mingguan + noise). Hasilnya menunjukkan cara kerja tiap model,
BUKAN akurasi pada warung asli. Jalankan ulang dengan `--transactions` begitu data asli cukup.
"""
from __future__ import annotations

import argparse
import json
import math
from datetime import date, timedelta
from pathlib import Path

import numpy as np
import pandas as pd
from sklearn.model_selection import TimeSeriesSplit

from .forecasting import (
    LAG_WARMUP,
    aggregate_daily,
    build_features,
    fallback_weighted_avg,
    feature_columns,
    make_random_forest,
    make_ridge,
)
from .schemas import Transaction
from .sources import DEFAULT_MENU

BASELINE_WMA = "Rata-rata tertimbang (baseline)"
BASELINE_NAIVE = "Naif: hari sama minggu lalu (baseline)"
RIDGE_1 = "Ridge (alpha=1)"
RIDGE_10 = "Ridge (alpha=10)"
RANDOM_FOREST = "Random Forest (50 pohon, depth 5)"

REGRESSORS = {
    RIDGE_1: lambda: make_ridge(1.0),
    RIDGE_10: lambda: make_ridge(10.0),
    RANDOM_FOREST: make_random_forest,
}
TARGET_LABELS = {"total_porsi": "Porsi/hari", "omzet_estimasi": "Omzet/hari (Rp)"}


def synthetic_daily(days: int = 120, seed: int = 42, start: date = date(2026, 6, 9)) -> pd.DataFrame:
    """Deret harian SINTETIS (bukan data warung asli).

    Pola: dasar ±28 porsi, akhir pekan lebih ramai, tren naik pelan, noise acak, dan sesekali hari sepi
    (mis. hujan). Bentuk kolom sama dengan `forecasting.aggregate_daily`.
    """
    rng = np.random.default_rng(seed)
    weekday_factor = np.array([1.00, 0.95, 0.95, 1.00, 1.15, 1.45, 1.35])  # Senin..Minggu
    rows = []
    for i in range(days):
        d = start + timedelta(days=i)
        porsi = 28 * weekday_factor[d.weekday()] * (1 + 0.0007 * i) * rng.normal(1.0, 0.12)
        if rng.random() < 0.07:
            porsi *= 0.7
        porsi = max(5, round(porsi))
        harga = 15400 * rng.normal(1.0, 0.04)
        rows.append({
            "tanggal": d,
            "jumlah_transaksi": max(1, round(porsi / 1.4)),
            "total_porsi": porsi,
            "omzet_estimasi": round(porsi * harga),
            "kebutuhan_ayam": round(porsi * 0.9, 1),
            "day_of_week": d.weekday(),
            "is_weekend": int(d.weekday() in (5, 6)),
        })
    return pd.DataFrame(rows)


def _metrics(actual: np.ndarray, pred: np.ndarray) -> dict[str, float]:
    err = pred - actual
    nz = actual != 0
    return {
        "mae": float(np.abs(err).mean()),
        "rmse": float(math.sqrt((err ** 2).mean())),
        "mape": float((np.abs(err[nz]) / np.abs(actual[nz])).mean() * 100) if nz.any() else float("nan"),
    }


def evaluate_target(agg: pd.DataFrame, target: str, n_splits: int = 5, test_size: int = 14) -> dict[str, dict]:
    """Nilai semua kandidat pada satu target. Mengembalikan {nama_model: {mae, rmse, mape, n_uji}}."""
    agg = agg.sort_values("tanggal").reset_index(drop=True)
    needed = LAG_WARMUP + n_splits * test_size + 7
    if len(agg) < needed:
        raise ValueError(f"Data terlalu pendek: {len(agg)} hari, butuh minimal {needed} hari untuk evaluasi ini.")

    feat = build_features(agg)
    cols = feature_columns(feat)
    usable = np.arange(LAG_WARMUP, len(feat))

    names = [BASELINE_WMA, BASELINE_NAIVE, *REGRESSORS]
    preds: dict[str, list[float]] = {n: [] for n in names}
    actual: list[float] = []

    for train_pos, test_pos in TimeSeriesSplit(n_splits=n_splits, test_size=test_size).split(usable):
        tr, te = usable[train_pos], usable[test_pos]
        X_tr, y_tr = feat.loc[tr, cols], feat.loc[tr, target]
        X_te = feat.loc[te, cols]
        actual += feat.loc[te, target].tolist()
        for name, factory in REGRESSORS.items():
            preds[name] += factory().fit(X_tr, y_tr).predict(X_te).tolist()
        preds[BASELINE_NAIVE] += feat.loc[te, f"{target}_lag7"].tolist()
        preds[BASELINE_WMA] += [
            fallback_weighted_avg(agg.iloc[:i], target, bool(agg["is_weekend"].iloc[i])) for i in te
        ]

    y = np.array(actual)
    return {n: {**_metrics(y, np.array(p)), "n_uji": len(y)} for n, p in preds.items()}


def compare_models(agg: pd.DataFrame, n_splits: int = 5, test_size: int = 14) -> dict[str, dict[str, dict]]:
    """{target: {model: metrik}} untuk porsi dan omzet harian."""
    return {t: evaluate_target(agg, t, n_splits, test_size) for t in TARGET_LABELS}


def best_model(results: dict[str, dict], metric: str = "mae") -> str:
    return min(results, key=lambda n: results[n][metric])


def _rp(x: float) -> str:
    return f"{x:,.0f}".replace(",", ".")


def to_markdown(results: dict[str, dict[str, dict]], data_note: str) -> str:
    """Tabel Markdown siap tempel ke README."""
    porsi, omzet = results["total_porsi"], results["omzet_estimasi"]
    lines = [
        data_note,
        "",
        "| Model | MAE porsi | RMSE porsi | MAPE porsi | MAE omzet (Rp) | RMSE omzet (Rp) | MAPE omzet |",
        "|---|---:|---:|---:|---:|---:|---:|",
    ]
    best_p, best_o = best_model(porsi), best_model(omzet)
    for name in porsi:
        p, o = porsi[name], omzet[name]
        bold_p = "**" if name == best_p else ""
        bold_o = "**" if name == best_o else ""
        lines.append(
            f"| {name} | {bold_p}{p['mae']:.2f}{bold_p} | {p['rmse']:.2f} | {p['mape']:.1f}% "
            f"| {bold_o}{_rp(o['mae'])}{bold_o} | {_rp(o['rmse'])} | {o['mape']:.1f}% |"
        )
    n = next(iter(porsi.values()))["n_uji"]
    lines += ["", f"Metrik dihitung pada {n} hari uji (gabungan semua lipatan). Cetak tebal = MAE terkecil."]
    return "\n".join(lines)


def sweep(n_seeds: int = 10, days: int = 120, n_splits: int = 5, test_size: int = 14) -> str:
    """Ulangi perbandingan pada `n_seeds` data sintetis berbeda: rata-rata MAE dan jumlah kemenangan."""
    names = [BASELINE_WMA, BASELINE_NAIVE, *REGRESSORS]
    mae = {t: {n: [] for n in names} for t in TARGET_LABELS}
    wins = {t: {n: 0 for n in names} for t in TARGET_LABELS}
    for seed in range(n_seeds):
        res = compare_models(synthetic_daily(days, seed), n_splits, test_size)
        for t in TARGET_LABELS:
            wins[t][best_model(res[t])] += 1
            for n in names:
                mae[t][n].append(res[t][n]["mae"])
    lines = [
        f"Rata-rata MAE pada {n_seeds} data sintetis berbeda (seed 0..{n_seeds - 1}, {days} hari tiap data).",
        "",
        "| Model | MAE porsi (rata-rata) | Menang (porsi) | MAE omzet Rp (rata-rata) | Menang (omzet) |",
        "|---|---:|---:|---:|---:|",
    ]
    for n in names:
        lines.append(f"| {n} | {np.mean(mae['total_porsi'][n]):.2f} | {wins['total_porsi'][n]}/{n_seeds} "
                     f"| {_rp(np.mean(mae['omzet_estimasi'][n]))} | {wins['omzet_estimasi'][n]}/{n_seeds} |")
    return "\n".join(lines)


def _load_transactions(path: Path) -> list[Transaction]:
    return [Transaction(**row) for row in json.loads(path.read_text(encoding="utf-8"))]


def main(argv: list[str] | None = None) -> int:
    ap = argparse.ArgumentParser(description="Bandingkan model prediksi omzet & porsi harian.")
    ap.add_argument("--transactions", type=Path, help="JSON berisi daftar transaksi (format API /v1/insights). Tanpa ini = data sintetis.")
    ap.add_argument("--days", type=int, default=120, help="Panjang data sintetis (hari).")
    ap.add_argument("--seed", type=int, default=42, help="Seed data sintetis.")
    ap.add_argument("--sweep", type=int, metavar="N", help="Ulangi pada N seed sintetis dan tampilkan rata-rata + jumlah kemenangan.")
    ap.add_argument("--splits", type=int, default=5)
    ap.add_argument("--test-size", type=int, default=14)
    args = ap.parse_args(argv)

    if args.sweep:
        print(sweep(args.sweep, args.days, args.splits, args.test_size))
        return 0

    if args.transactions:
        agg = aggregate_daily(_load_transactions(args.transactions), DEFAULT_MENU)
        note = f"Data: transaksi asli dari `{args.transactions.name}`, {len(agg)} hari."
    else:
        agg = synthetic_daily(args.days, args.seed)
        note = (f"Data: **sintetis** ({args.days} hari, seed {args.seed}), dibangkitkan oleh `synthetic_daily` "
                "karena data asli belum punya tanggal valid. Bukan akurasi pada warung asli.")

    results = compare_models(agg, args.splits, args.test_size)
    print(to_markdown(results, note))
    print()
    for t, label in TARGET_LABELS.items():
        print(f"Model terbaik ({label}, MAE): {best_model(results[t])}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
