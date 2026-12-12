"""Machine Learning forecasting: prediksi omzet & kebutuhan ayam harian."""
from __future__ import annotations

import logging
from datetime import date, timedelta

import pandas as pd
from sklearn.ensemble import RandomForestRegressor
from sklearn.linear_model import Ridge

from .schemas import Transaction

logger = logging.getLogger(__name__)

TARGETS = ["total_porsi", "omzet_estimasi", "kebutuhan_ayam"]
LAG_WARMUP = 7  # lag7 butuh 7 hari riwayat; baris awal dibuang saat latih/uji
WMA_WEIGHTS = [0.5, 0.3, 0.2]  # bobot rata-rata tertimbang: hari TERBARU dulu


def make_ridge(alpha: float = 1.0) -> Ridge:
    return Ridge(alpha=alpha)


def make_random_forest() -> RandomForestRegressor:
    return RandomForestRegressor(n_estimators=50, max_depth=5, random_state=42)


MODEL_FACTORIES = {"ridge": make_ridge, "random_forest": make_random_forest}


def aggregate_daily(txs: list[Transaction], menu_dict: dict[str, dict]) -> pd.DataFrame:
    """Agregasi transaksi per tanggal dengan feature engineering."""
    if not txs:
        return pd.DataFrame()
    rows = []
    for t in txs:
        if not t.date:
            continue
        takaran = menu_dict.get(t.product, {}).get("takaran_ayam", 1.0)
        harga_normal = menu_dict.get(t.product, {}).get("harga_normal", 0)
        omzet = t.amount or (t.qty * harga_normal)
        rows.append({
            "tanggal": t.date,
            "order_id": t.order_id or t.transaction_id,
            "total_porsi": t.qty,
            "omzet_estimasi": omzet,
            "kebutuhan_ayam": t.qty * takaran,
        })
    if not rows:
        return pd.DataFrame()
    df = pd.DataFrame(rows)
    agg = df.groupby("tanggal").agg(
        jumlah_transaksi=("order_id", "nunique"),
        total_porsi=("total_porsi", "sum"),
        omzet_estimasi=("omzet_estimasi", "sum"),
        kebutuhan_ayam=("kebutuhan_ayam", "sum"),
    ).reset_index()
    agg["day_of_week"] = pd.to_datetime(agg["tanggal"]).dt.dayofweek
    agg["is_weekend"] = agg["day_of_week"].isin([5, 6]).astype(int)
    return agg.sort_values("tanggal")


def build_features(df: pd.DataFrame) -> pd.DataFrame:
    """Lag features & rolling mean.

    `roll3` memakai 3 hari SEBELUM hari yang diprediksi (`shift(1)` dulu, baru rolling). Tanpa
    `shift(1)` rata-ratanya ikut memuat nilai hari itu sendiri (kebocoran target) sehingga model
    tampak lebih akurat dari kenyataan.
    """
    df = df.copy()
    for col in TARGETS:
        df[f"{col}_lag1"] = df[col].shift(1)
        df[f"{col}_lag7"] = df[col].shift(7)
        df[f"{col}_roll3"] = df[col].shift(1).rolling(3, min_periods=1).mean()
    return df.fillna(0)


def feature_columns(df_feat: pd.DataFrame) -> list[str]:
    return ["day_of_week", "is_weekend"] + [c for c in df_feat.columns if "_lag" in c or "_roll" in c]


# Model produksi: Random Forest. Dasar pemilihan (validasi berurutan, 20-30 seed, panjang data 24-200 hari;
# lihat README "Perbandingan model prediksi"): Random Forest menang atau seri hampir di semua panjang data,
# sedangkan Ridge(alpha=1) paling buruk pada data pendek (kalah dari baseline rata-rata tertimbang).
# Aturan lama (Ridge bila < 30 baris, Random Forest bila >= 30) justru terbalik dari hasil itu.
DEFAULT_MODEL = "random_forest"


def train_model(df: pd.DataFrame, target: str, model_name: str | None = None) -> Ridge | RandomForestRegressor | None:
    """Train regression model."""
    if len(df) < LAG_WARMUP:
        return None
    df_feat = build_features(df)
    cols = feature_columns(df_feat)
    X = df_feat[cols].iloc[LAG_WARMUP:]  # buang 7 hari pertama (lag7 belum terisi)
    y = df_feat[target].iloc[LAG_WARMUP:]
    if len(X) < 3:
        return None
    model = MODEL_FACTORIES[model_name or DEFAULT_MODEL]()
    model.fit(X, y)
    return model


def fallback_weighted_avg(df: pd.DataFrame, target: str, is_weekend: bool) -> float:
    """Fallback: rata-rata tertimbang berdasarkan weekday/weekend (hari terbaru berbobot terbesar)."""
    subset = df[df["is_weekend"] == (1 if is_weekend else 0)]
    if subset.empty:
        subset = df
    if len(subset) == 0:
        return 0.0
    n = min(len(subset), len(WMA_WEIGHTS))
    vals = subset[target].tail(n).values[::-1]  # terbaru dulu
    weights = WMA_WEIGHTS[:n]
    return float(sum(v * w for v, w in zip(vals, weights)) / sum(weights))


def _row_features(history: pd.DataFrame, pred_date) -> tuple[pd.DataFrame, int, int]:
    """Fitur untuk `pred_date` dari `history` (lag1 = hari terakhir yang diketahui)."""
    dow = pred_date.weekday()
    is_we = int(dow in (5, 6))
    new_row = {"tanggal": pred_date, "day_of_week": dow, "is_weekend": is_we, **{t: 0.0 for t in TARGETS}}
    work = pd.concat([history, pd.DataFrame([new_row])], ignore_index=True)
    feat = build_features(work)
    return feat.iloc[[-1]][feature_columns(feat)], dow, is_we


def predict_days(txs: list[Transaction], menu_dict: dict[str, dict], days: int = 7) -> dict:
    """Prediksi omzet & stok ayam untuk `days` hari ke depan."""
    agg = aggregate_daily(txs, menu_dict)
    if agg.empty or len(agg) == 0:
        return {"error": "Tidak ada data historis dengan tanggal valid."}

    last_date = agg["tanggal"].max()
    unique_days = len(agg)

    models = {t: train_model(agg, t) for t in TARGETS} if unique_days >= LAG_WARMUP else {}
    use_regression = bool(models) and all(m is not None for m in models.values())

    predictions = []
    if use_regression:
        history = agg[["tanggal", "day_of_week", "is_weekend", *TARGETS]].reset_index(drop=True)
        for i in range(1, days + 1):
            pred_date = last_date + timedelta(days=i)
            X, dow, is_we = _row_features(history, pred_date)
            # prediksi tidak boleh negatif; hasilnya dipakai sebagai riwayat hari berikutnya (rekursif)
            vals = {t: max(0.0, float(models[t].predict(X)[0])) for t in TARGETS}
            history = pd.concat(
                [history, pd.DataFrame([{"tanggal": pred_date, "day_of_week": dow, "is_weekend": is_we, **vals}])],
                ignore_index=True,
            )
            predictions.append({
                "tanggal": pred_date.isoformat(),
                "day_of_week": dow,
                "is_weekend": bool(is_we),
                "prediksi_omzet": int(vals["omzet_estimasi"]),
                "prediksi_porsi": int(vals["total_porsi"]),
                "prediksi_kebutuhan_ayam": round(vals["kebutuhan_ayam"], 1),
            })
    else:
        # Fallback weighted avg (data < 10 hari, atau model gagal dilatih)
        for i in range(1, days + 1):
            pred_date = last_date + timedelta(days=i)
            dow = pred_date.weekday()
            is_we = dow in [5, 6]
            predictions.append({
                "tanggal": pred_date.isoformat(),
                "day_of_week": dow,
                "is_weekend": is_we,
                "prediksi_omzet": int(fallback_weighted_avg(agg, "omzet_estimasi", is_we)),
                "prediksi_porsi": int(fallback_weighted_avg(agg, "total_porsi", is_we)),
                "prediksi_kebutuhan_ayam": round(fallback_weighted_avg(agg, "kebutuhan_ayam", is_we), 1),
            })

    # MAE pada data latih (in-sample). Akurasi pada data uji ada di README / `python -m app.model_evaluation`.
    mae_omzet, mae_porsi = None, None
    if use_regression:
        df_feat = build_features(agg)
        X_train = df_feat[feature_columns(df_feat)].iloc[LAG_WARMUP:]
        mae_omzet = int(abs(df_feat["omzet_estimasi"].iloc[LAG_WARMUP:] - models["omzet_estimasi"].predict(X_train)).mean())
        mae_porsi = int(abs(df_feat["total_porsi"].iloc[LAG_WARMUP:] - models["total_porsi"].predict(X_train)).mean())

    return {
        "data_historis_hari": unique_days,
        "tanggal_terakhir": last_date.isoformat(),
        "metode": "regression" if use_regression else "weighted_avg",
        "mae_omzet": mae_omzet,
        "mae_porsi": mae_porsi,
        "mae_tipe": "in-sample" if use_regression else None,
        "prediksi": predictions,
    }
