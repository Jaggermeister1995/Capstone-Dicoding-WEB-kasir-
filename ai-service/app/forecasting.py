"""Machine Learning forecasting: prediksi omzet & kebutuhan ayam harian."""
from __future__ import annotations

import logging
from datetime import date, timedelta

import pandas as pd
from sklearn.ensemble import RandomForestRegressor
from sklearn.linear_model import Ridge

from .schemas import Transaction

logger = logging.getLogger(__name__)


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
            "jumlah_transaksi": 1,
            "total_porsi": t.qty,
            "omzet_estimasi": omzet,
            "kebutuhan_ayam": t.qty * takaran,
        })
    if not rows:
        return pd.DataFrame()
    df = pd.DataFrame(rows)
    agg = df.groupby("tanggal").sum(numeric_only=True).reset_index()
    agg["day_of_week"] = pd.to_datetime(agg["tanggal"]).dt.dayofweek
    agg["is_weekend"] = agg["day_of_week"].isin([5, 6]).astype(int)
    return agg.sort_values("tanggal")


def build_features(df: pd.DataFrame) -> pd.DataFrame:
    """Lag features & rolling mean."""
    df = df.copy()
    for col in ["total_porsi", "omzet_estimasi", "kebutuhan_ayam"]:
        df[f"{col}_lag1"] = df[col].shift(1)
        df[f"{col}_lag7"] = df[col].shift(7)
        df[f"{col}_roll3"] = df[col].rolling(3, min_periods=1).mean()
    return df.fillna(0)


def train_model(df: pd.DataFrame, target: str) -> Ridge | RandomForestRegressor | None:
    """Train regression model."""
    if len(df) < 7:
        return None
    df_feat = build_features(df)
    feature_cols = ["day_of_week", "is_weekend"] + [c for c in df_feat.columns if "_lag" in c or "_roll" in c]
    X = df_feat[feature_cols].iloc[7:]  # skip first 7 days (lag7)
    y = df_feat[target].iloc[7:]
    if len(X) < 3:
        return None
    model = Ridge(alpha=1.0) if len(X) < 30 else RandomForestRegressor(n_estimators=50, max_depth=5, random_state=42)
    model.fit(X, y)
    return model


def fallback_weighted_avg(df: pd.DataFrame, target: str, is_weekend: bool) -> float:
    """Fallback: weighted moving average berdasarkan weekday/weekend."""
    subset = df[df["is_weekend"] == (1 if is_weekend else 0)]
    if subset.empty:
        subset = df
    if len(subset) == 0:
        return 0.0
    weights = [0.5, 0.3, 0.2][:len(subset)]
    vals = subset[target].tail(len(weights)).values
    return float(sum(v * w for v, w in zip(vals, weights)) / sum(weights))


def predict_days(txs: list[Transaction], menu_dict: dict[str, dict], days: int = 7) -> dict:
    """Prediksi omzet & stok ayam untuk `days` hari ke depan."""
    agg = aggregate_daily(txs, menu_dict)
    if agg.empty or len(agg) == 0:
        return {"error": "Tidak ada data historis dengan tanggal valid."}

    last_date = agg["tanggal"].max()
    unique_days = len(agg)

    predictions = []
    if unique_days >= 7:
        # Train models
        model_omzet = train_model(agg, "omzet_estimasi")
        model_porsi = train_model(agg, "total_porsi")
        model_ayam = train_model(agg, "kebutuhan_ayam")

        # Predict
        df_feat = build_features(agg)
        feature_cols = ["day_of_week", "is_weekend"] + [c for c in df_feat.columns if "_lag" in c or "_roll" in c]

        for i in range(1, days + 1):
            pred_date = last_date + timedelta(days=i)
            dow = pred_date.weekday()
            is_we = int(dow in [5, 6])
            # Simple: use last known lags
            last_row = df_feat.iloc[-1]
            feat = [dow, is_we] + [last_row[c] for c in feature_cols[2:]]
            predictions.append({
                "tanggal": pred_date.isoformat(),
                "day_of_week": dow,
                "is_weekend": bool(is_we),
                "prediksi_omzet": int(model_omzet.predict([feat])[0]) if model_omzet else 0,
                "prediksi_porsi": int(model_porsi.predict([feat])[0]) if model_porsi else 0,
                "prediksi_kebutuhan_ayam": round(model_ayam.predict([feat])[0], 1) if model_ayam else 0,
            })
    else:
        # Fallback weighted avg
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

    # Simple MAE on training set
    mae_omzet, mae_porsi = None, None
    if unique_days >= 7 and model_omzet:
        df_feat = build_features(agg)
        feature_cols = ["day_of_week", "is_weekend"] + [c for c in df_feat.columns if "_lag" in c or "_roll" in c]
        X_train = df_feat[feature_cols].iloc[7:]
        y_omzet = df_feat["omzet_estimasi"].iloc[7:]
        y_porsi = df_feat["total_porsi"].iloc[7:]
        pred_omzet = model_omzet.predict(X_train)
        pred_porsi = model_porsi.predict(X_train)
        mae_omzet = int(abs(y_omzet - pred_omzet).mean())
        mae_porsi = int(abs(y_porsi - pred_porsi).mean())

    return {
        "data_historis_hari": unique_days,
        "tanggal_terakhir": last_date.isoformat(),
        "metode": "regression" if unique_days >= 7 else "weighted_avg",
        "mae_omzet": mae_omzet,
        "mae_porsi": mae_porsi,
        "prediksi": predictions,
    }
