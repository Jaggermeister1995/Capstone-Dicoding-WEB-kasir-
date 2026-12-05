"""Tes perbandingan model & perbaikan forecasting (kebocoran fitur, bobot rata-rata, fallback)."""
from datetime import date, timedelta

import numpy as np
import pandas as pd
import pytest

from app import model_evaluation as me
from app.forecasting import (
    DEFAULT_MODEL,
    build_features,
    fallback_weighted_avg,
    predict_days,
    train_model,
)
from app.schemas import Transaction
from app.sources import DEFAULT_MENU


def _txs(n_days: int, start: date = date(2026, 12, 1)) -> list[Transaction]:
    return [
        Transaction(transaction_id=f"T{i}", date=start + timedelta(days=i), product="Nasi Ayam",
                    qty=10 + i % 4, amount=150000 + (i % 4) * 15000)
        for i in range(n_days)
    ]


# --- fitur: tidak boleh memuat nilai hari yang diprediksi ---

def test_features_do_not_leak_current_day_target():
    base = pd.DataFrame({"total_porsi": range(10, 20), "omzet_estimasi": range(10), "kebutuhan_ayam": range(10)})
    changed = base.copy()
    changed.loc[9, "total_porsi"] = 9999  # ubah target hari terakhir
    a, b = build_features(base).iloc[9], build_features(changed).iloc[9]
    for col in ["total_porsi_lag1", "total_porsi_lag7", "total_porsi_roll3"]:
        assert a[col] == b[col], f"{col} bocor: berubah saat target hari itu diubah"


def test_weighted_avg_gives_newest_day_the_largest_weight():
    df = pd.DataFrame({"total_porsi": [10, 10, 100], "is_weekend": [0, 0, 0]})  # terlama -> terbaru
    assert fallback_weighted_avg(df, "total_porsi", False) == pytest.approx(100 * 0.5 + 10 * 0.3 + 10 * 0.2)


# --- predict_days ---

def test_predict_with_7_to_9_days_falls_back_instead_of_predicting_zero():
    result = predict_days(_txs(8), DEFAULT_MENU, days=3)
    assert result["metode"] == "weighted_avg"
    assert all(p["prediksi_porsi"] > 0 and p["prediksi_omzet"] > 0 for p in result["prediksi"])


def test_predict_regression_is_recursive_and_non_negative():
    result = predict_days(_txs(20), DEFAULT_MENU, days=10)
    assert result["metode"] == "regression"
    assert result["mae_tipe"] == "in-sample"
    assert len(result["prediksi"]) == 10
    assert all(p["prediksi_porsi"] >= 0 and p["prediksi_omzet"] >= 0 for p in result["prediksi"])
    dates = [p["tanggal"] for p in result["prediksi"]]
    assert dates == sorted(dates) and dates[0] == "2026-12-21"


def test_default_model_is_random_forest_and_trainable():
    agg = me.synthetic_daily(40)
    model = train_model(agg, "total_porsi")
    assert DEFAULT_MODEL == "random_forest"
    assert type(model).__name__ == "RandomForestRegressor"


# --- evaluasi ---

def test_synthetic_daily_is_deterministic_and_shaped_like_aggregate():
    a, b = me.synthetic_daily(60, seed=3), me.synthetic_daily(60, seed=3)
    pd.testing.assert_frame_equal(a, b)
    assert not a.equals(me.synthetic_daily(60, seed=4))
    assert {"tanggal", "total_porsi", "omzet_estimasi", "kebutuhan_ayam", "day_of_week", "is_weekend"} <= set(a.columns)
    assert (a["total_porsi"] > 0).all()


def test_compare_models_scores_every_candidate_on_same_test_days():
    res = me.compare_models(me.synthetic_daily(70), n_splits=3, test_size=7)
    expected = {me.BASELINE_WMA, me.BASELINE_NAIVE, me.RIDGE_1, me.RIDGE_10, me.RANDOM_FOREST}
    for target in ("total_porsi", "omzet_estimasi"):
        assert set(res[target]) == expected
        assert len({m["n_uji"] for m in res[target].values()}) == 1  # semua model diuji pada hari yang sama
        assert all(np.isfinite(m["mae"]) and m["mae"] > 0 for m in res[target].values())
        assert me.best_model(res[target]) in expected


def test_ml_models_beat_naive_baseline_on_seasonal_data():
    res = me.compare_models(me.synthetic_daily(120, seed=42))["total_porsi"]
    assert res[me.RANDOM_FOREST]["mae"] < res[me.BASELINE_NAIVE]["mae"]


def test_evaluate_rejects_too_short_data():
    with pytest.raises(ValueError, match="terlalu pendek"):
        me.evaluate_target(me.synthetic_daily(20), "total_porsi")


def test_markdown_table_keeps_model_names_intact():
    res = me.compare_models(me.synthetic_daily(70), n_splits=3, test_size=7)
    md = me.to_markdown(res, "catatan")
    assert "Random Forest (50 pohon, depth 5)" in md  # regresi: koma tidak boleh berubah jadi titik
    assert md.count("**") >= 4  # pemenang MAE ditebalkan
    assert md.splitlines()[0] == "catatan"
