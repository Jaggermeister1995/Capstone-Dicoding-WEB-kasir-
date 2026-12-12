"""Test Supabase repository, forecasting & reconciliation."""
from __future__ import annotations

from datetime import date, timedelta

import httpx
import pytest
import respx

from app.sources import SupabaseRepository, normalize_menu_name, normalize_channel, DEFAULT_MENU
from app.forecasting import predict_days, aggregate_daily
from app.reconciliation import calculate_reconciliation, _fallback_summary
from app.schemas import Transaction
from app.insight_service import collect_transactions


# --- Supabase Repository Tests ---

@respx.mock
@pytest.mark.asyncio
async def test_supabase_loads_and_normalizes():
    """SupabaseRepository fetch menu + transaksi dengan normalisasi."""
    base_url = "https://test.supabase.co"
    respx.get(f"{base_url}/rest/v1/katalog_produk").mock(return_value=httpx.Response(200, json=[
        {"nama": "Nasi Ayam Jukut", "harga": 16000},
        {"nama": "Ayam Jukut", "harga": 11000},
    ]))
    respx.get(f"{base_url}/rest/v1/transaksi").mock(return_value=httpx.Response(200, json=[
        {"id": 1, "id_transaksi": "T001", "tanggal": "2026-12-01", "menu": "Nasi Ayam  + Jukut",
         "jumlah": 2, "total": 0, "kanal_penjualan": "Warung", "metode_pembayaran": "tunai"},
        {"id": 2, "id_transaksi": "T002", "tanggal": "2026-12-02", "menu": "Ayam + Jukut",
         "jumlah": 1, "total": 11000, "kanal_penjualan": "GrabFood", "metode_pembayaran": "grab"},
    ]))

    repo = SupabaseRepository(base_url, "fake_key")
    txs = await repo.load_async()

    assert len(txs) == 2
    # Normalisasi menu: "Nasi Ayam  + Jukut" -> "Nasi Ayam Jukut"
    assert txs[0].product == "Nasi Ayam Jukut"
    assert txs[0].amount == 32000  # 2 * 16000
    assert txs[0].channel == "kios"

    assert txs[1].product == "Ayam Jukut"
    assert txs[1].amount == 11000
    assert txs[1].channel == "online"


@respx.mock
@pytest.mark.asyncio
async def test_supabase_fallback_menu_on_empty():
    """Menu kosong di Supabase -> fallback ke DEFAULT_MENU."""
    base_url = "https://test.supabase.co"
    respx.get(f"{base_url}/rest/v1/katalog_produk").mock(return_value=httpx.Response(200, json=[]))
    respx.get(f"{base_url}/rest/v1/transaksi").mock(return_value=httpx.Response(200, json=[
        {"id": 1, "id_transaksi": "T001", "tanggal": "2026-12-01", "menu": "Nasi Ayam",
         "jumlah": 1, "total": 0, "kanal_penjualan": "kios", "metode_pembayaran": "qris"},
    ]))

    repo = SupabaseRepository(base_url, "fake_key")
    txs = await repo.load_async()

    assert len(txs) == 1
    assert txs[0].amount == 15000  # DEFAULT_MENU["Nasi Ayam"] harga_normal


@pytest.mark.asyncio
async def test_explicit_empty_transactions_do_not_fall_back_to_excel(settings, repo):
    assert await collect_transactions(repo, []) == []


def test_normalize_menu_name():
    assert normalize_menu_name("Nasi Ayam  +  Jukut") == "Nasi Ayam Jukut"
    assert normalize_menu_name("Ayam + Jukut") == "Ayam Jukut"
    assert normalize_menu_name("Nasi  Ayam") == "Nasi Ayam"


def test_normalize_channel():
    assert normalize_channel("Warung") == "kios"
    assert normalize_channel("kios") == "kios"
    assert normalize_channel("Grab_Food") == "online"
    assert normalize_channel("GrabFood") == "online"
    assert normalize_channel("ShopeeFood") == "online"
    assert normalize_channel("random") == "unknown"


# --- Forecasting Tests ---

def test_forecasting_with_sufficient_data():
    """Forecasting dengan >= 7 hari data."""
    today = date(2026, 12, 1)
    txs = []
    for i in range(10):
        d = today + timedelta(days=i)
        txs.append(Transaction(
            transaction_id=f"T{i}",
            date=d,
            product="Nasi Ayam",
            qty=10 + i % 3,
            amount=150000 + i * 5000,
        ))

    result = predict_days(txs, DEFAULT_MENU, days=3)

    assert result["data_historis_hari"] == 10
    assert result["metode"] == "regression"
    assert len(result["prediksi"]) == 3
    assert result["prediksi"][0]["tanggal"] == "2026-12-11"
    assert result["prediksi"][0]["prediksi_omzet"] > 0
    assert result["mae_omzet"] is not None


def test_forecasting_fallback_with_few_data():
    """Forecasting dengan < 7 hari data -> weighted avg fallback."""
    today = date(2026, 12, 1)
    txs = [
        Transaction(transaction_id="T1", date=today, product="Nasi Ayam", qty=5, amount=75000),
        Transaction(transaction_id="T2", date=today + timedelta(days=1), product="Ayam", qty=3, amount=30000),
        Transaction(transaction_id="T3", date=today + timedelta(days=2), product="Nasi Ayam", qty=4, amount=60000),
    ]

    result = predict_days(txs, DEFAULT_MENU, days=2)

    assert result["data_historis_hari"] == 3
    assert result["metode"] == "weighted_avg"
    assert len(result["prediksi"]) == 2
    assert result["prediksi"][0]["prediksi_omzet"] > 0
    assert result["mae_omzet"] is None  # no regression model


def test_forecasting_no_valid_dates():
    """Forecasting tanpa tanggal valid."""
    txs = [
        Transaction(transaction_id="T1", date=None, product="Nasi Ayam", qty=5, amount=75000),
    ]
    result = predict_days(txs, DEFAULT_MENU, days=3)
    assert "error" in result


# --- Reconciliation Tests ---

def test_reconciliation_match():
    """Stok cocok dengan sistem."""
    target = date(2026, 12, 1)
    txs = [
        Transaction(transaction_id="T1", date=target, product="Nasi Ayam", qty=10, amount=150000),
        Transaction(transaction_id="T2", date=target, product="Ayam", qty=5, amount=50000),
    ]
    calc = calculate_reconciliation(txs, target, stok_awal=15, stok_sisa=0, menu_dict=DEFAULT_MENU)

    assert calc["ayam_terpakai_aktual"] == 15
    assert calc["ayam_terjual_sistem"] == 15.0  # 10*1.0 + 5*1.0
    assert calc["selisih_ayam"] == 0
    assert calc["persentase_selisih"] == 0


def test_ai_analytics_counts_multi_item_order_once():
    from app import analytics
    from app.config import Settings

    txs = [
        Transaction(transaction_id="line-1", order_id="order-1", date=date(2026, 12, 1), product="Nasi Ayam", qty=2, amount=30000),
        Transaction(transaction_id="line-2", order_id="order-1", date=date(2026, 12, 1), product="Es Teh", qty=1, amount=5000),
    ]

    facts = analytics.build_facts(txs, "all", Settings())
    assert facts["ringkasan"]["transaksi"] == 1
    assert facts["ringkasan"]["porsi"] == 3
    assert facts["produk"][0]["transaksi"] == 1
    assert facts["per_hari"][0]["transaksi"] == 1


def test_reconciliation_counts_detail_rows_as_one_order():
    target = date(2026, 12, 1)
    txs = [
        Transaction(transaction_id="line-1", order_id="order-1", date=target, product="Nasi Ayam", qty=2, amount=30000),
        Transaction(transaction_id="line-2", order_id="order-1", date=target, product="Es Teh", qty=1, amount=5000),
    ]
    calc = calculate_reconciliation(txs, target, stok_awal=3, stok_sisa=0, menu_dict=DEFAULT_MENU)
    assert calc["jumlah_transaksi"] == 1


def test_reconciliation_with_discrepancy():
    """Stok tidak cocok -> selisih > 5%."""
    target = date(2026, 12, 1)
    txs = [
        Transaction(transaction_id="T1", date=target, product="Nasi Ayam", qty=10, amount=150000),
    ]
    calc = calculate_reconciliation(txs, target, stok_awal=15, stok_sisa=3, menu_dict=DEFAULT_MENU)

    assert calc["ayam_terpakai_aktual"] == 12
    assert calc["ayam_terjual_sistem"] == 10.0
    assert calc["selisih_ayam"] == 2
    assert calc["persentase_selisih"] == 20.0


def test_reconciliation_with_zero_transactions():
    """Transaksi Rp0 banyak."""
    target = date(2026, 12, 1)
    txs = [
        Transaction(transaction_id="T1", date=target, product="Nasi Ayam", qty=5, amount=0),
        Transaction(transaction_id="T2", date=target, product="Ayam", qty=3, amount=30000),
    ]
    calc = calculate_reconciliation(txs, target, stok_awal=10, stok_sisa=2, menu_dict=DEFAULT_MENU)

    assert calc["transaksi_tanpa_nominal"] == 1
    assert calc["jumlah_transaksi"] == 2


def test_reconciliation_fallback_summary_no_ethical_violation():
    """Fallback summary tidak menyalahkan karyawan."""
    calc = {
        "tanggal": "2026-12-01",
        "ayam_terpakai_aktual": 15,
        "ayam_terjual_sistem": 10.0,
        "selisih_ayam": 5,
        "persentase_selisih": 50.0,
        "transaksi_tanpa_nominal": 2,
    }
    summary = _fallback_summary(calc)

    # Pastikan tidak ada kata-kata terlarang
    forbidden = ["curang", "curi", "mencuri", "kecurangan", "korupsi"]
    assert not any(word in summary.lower() for word in forbidden)
    assert "Cek transaksi" in summary or "cek" in summary.lower()
