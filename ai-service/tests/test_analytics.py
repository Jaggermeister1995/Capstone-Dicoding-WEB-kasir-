"""Angka dari mesin analitik harus identik dengan angka di workbook asli (tab Ringkasan Penjualan)."""
import pytest

from app import analytics
from app.config import Settings
from app.guardrails import find_unsupported_numbers
from app.llm.model_manager import rank_models
from app.sources import read_excel_transactions

S = Settings()


@pytest.fixture(scope="module")
def txs():
    return read_excel_transactions(S.data_path)


def test_totals_match_workbook(txs):
    f = analytics.build_facts(txs, "all", S)
    r = f["ringkasan"]
    assert (r["transaksi"], r["porsi"], r["pendapatan_tercatat"]["rp"]) == (85, 123, 1_283_000)
    assert [h["transaksi"] for h in f["per_hari"]] == [17, 19, 30, 19]  # per halaman, sama dengan tab Ringkasan


def test_product_and_payment_match_workbook(txs):
    f = analytics.build_facts(txs, "all", S)
    prod = {p["produk"]: (p["transaksi"], p["porsi"], p["pendapatan_tercatat"]["rp"]) for p in f["produk"]}
    assert prod["Nasi Ayam"] == (53, 79, 918_000)
    assert prod["Nasi Ayam Jukut"] == (19, 28, 291_000)
    pay = {p["metode"]: (p["transaksi"], p["porsi"]) for p in f["metode_bayar"]}
    assert pay == {"tunai": (50, 76), "grab": (13, 18), "qris": (13, 17), "unknown": (9, 12)}


def test_channel_derivation_and_totals_consistent(txs):
    f = analytics.build_facts(txs, "all", S)
    k = {c["kanal"]: c for c in f["kanal"]}
    assert (k["kios"]["porsi"], k["online"]["porsi"], k["unknown"]["porsi"]) == (93, 18, 12)
    assert sum(c["porsi"] for c in f["kanal"]) == 123


def test_estimate_is_at_least_recorded(txs):
    r = analytics.build_facts(txs, "all", S)["ringkasan"]
    assert r["pendapatan_estimasi_total"]["rp"] > r["pendapatan_tercatat"]["rp"]


def test_periods_without_valid_dates_use_page_order(txs):
    f = analytics.build_facts(txs, "latest_day", S)
    assert f["meta"]["periode"].endswith("Halaman 4") and f["ringkasan"]["porsi"] == 24
    assert analytics.build_facts(txs, "previous_day", S)["ringkasan"]["porsi"] == 39
    w = analytics.build_facts(txs, "last_7_days", S)
    assert w["ringkasan"]["transaksi"] == 85 and w["meta"]["catatan_periode"]


def test_valid_dates_enable_week_window(txs):
    import datetime as dt
    # halaman 1..4 -> 4, 7, 10, 13 Juni 2026; jendela 7 hari dari 13 Juni = 7..13 Juni = halaman 2, 3, 4
    dated = [t.model_copy(update={"date": dt.date(2026, 6, 1) + dt.timedelta(days=int(t.session[-1]) * 3)}) for t in txs]
    f = analytics.build_facts(dated, "last_7_days", S)
    assert f["ringkasan"]["transaksi"] == 19 + 30 + 19 and f["ringkasan"]["jumlah_hari"] == 3
    assert f["kualitas_data"]["tanggal_valid"] is True and f["meta"]["catatan_periode"] == []
    assert analytics.build_facts(dated, "latest_day", S)["meta"]["periode"] == "Hari terakhir: 13 Juni 2026"


def test_empty_data_raises():
    with pytest.raises(analytics.NoDataError):
        analytics.build_facts([], "all", S)


def test_guardrail_catches_invented_numbers():
    ok = {1283000.0, 64.2, 79.0, 4.0}
    assert find_unsupported_numbers("Pendapatan Rp1.283.000 atau sekitar Rp1,3 juta; 64,2% dan 79 porsi", ok) == []
    assert find_unsupported_numbers("Rp9.999.000 dan 70% serta 500 porsi", ok) == ["Rp9.999.000", "70%", "500 porsi"]


def test_model_ranking_skips_inactive_and_non_chat():
    ms = [{"id": "llama-3.3-70b-versatile", "active": False}, {"id": "whisper-large-v3"},
          {"id": "openai/gpt-oss-20b"}, {"id": "openai/gpt-oss-120b"}, {"id": "x/new-400b-preview"}, {"id": "y/model-70b"}]
    assert rank_models(ms, ("openai/gpt-oss-120b", "qwen/qwen3.6-27b")) == [
        "openai/gpt-oss-120b", "y/model-70b", "openai/gpt-oss-20b", "x/new-400b-preview"]
