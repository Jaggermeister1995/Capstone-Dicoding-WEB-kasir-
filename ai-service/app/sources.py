"""Adapter sumber data -> daftar `Transaction` kanonik.

Aplikasi utama cukup mengirim `transactions` (JSON) ke API, atau mengimplementasikan
`SalesRepository` sendiri. Adapter Excel di bawah hanya untuk pengujian dengan file rekap manual.
"""
from __future__ import annotations

import json
import re
from datetime import date
from pathlib import Path
from typing import Protocol

import httpx
import pandas as pd

from .schemas import Transaction


class SalesRepository(Protocol):
    def load(self) -> list[Transaction]: ...


# Fallback menu default jika tabel menu Supabase kosong
DEFAULT_MENU = {
    "Nasi Ayam": {"harga_normal": 15000, "takaran_ayam": 1.0},
    "Nasi Ayam Jukut": {"harga_normal": 16000, "takaran_ayam": 1.0},
    "Ayam": {"harga_normal": 10000, "takaran_ayam": 1.0},
    "Ayam Jukut": {"harga_normal": 11000, "takaran_ayam": 1.0},
    "Nasi": {"harga_normal": 5000, "takaran_ayam": 0.0},
}


def normalize_menu_name(raw: str) -> str:
    """Normalisasi nama menu: hapus spasi ganda, '+' jadi spasi tunggal."""
    s = re.sub(r"\s+", " ", raw.strip())
    s = re.sub(r"\s*\+\s*", " ", s)
    return s


def normalize_channel(kanal: str | None) -> str:
    """Peta kanal_penjualan ke kios|online."""
    k = re.sub(r"[_\s-]", "", (kanal or "").strip().lower())
    if k in ("warung", "kios", "langsung", "reguler"):
        return "kios"
    if k in ("gofood", "grab", "grabfood", "shopeefood", "online", "aplikasionline"):
        return "online"
    return "unknown"


def load_page_dates(path: Path | None) -> dict[int, date | None]:
    """Baca tanggal asli per halaman buku. Kunci berawalan '_' diabaikan (komentar)."""
    if not path or not Path(path).exists():
        return {}
    raw = json.loads(Path(path).read_text(encoding="utf-8"))
    out: dict[int, date | None] = {}
    for k, v in raw.items():
        if k.startswith("_") or not str(k).isdigit():
            continue
        out[int(k)] = date.fromisoformat(v) if v else None
    return out


def read_excel_transactions(path: Path, page_dates: dict[int, date | None] | None = None) -> list[Transaction]:
    """Baca sheet 'Data Transaksi' dari Rekap_Penjualan_Manual.xlsx (header di baris 4).

    Nominal 0 di sumber = nominal tidak dicatat (QRIS/Grab/kosong) -> amount=None.
    Kolom 'Teks Asli OCR' sengaja dibuang; 'Keterangan' disimpan sebagai note internal.
    """
    page_dates = page_dates or {}
    df = pd.read_excel(path, sheet_name="Data Transaksi", header=3)
    df = df.iloc[:, :10]
    df.columns = ["no", "hal", "tgl", "menu", "qty", "harga", "nominal", "metode", "ocr", "ket"]
    df = df[pd.to_numeric(df["no"], errors="coerce").notna()]  # buang baris TOTAL
    out: list[Transaction] = []
    for r in df.itertuples(index=False):
        hal = int(r.hal)
        nominal = int(r.nominal) if pd.notna(r.nominal) else 0
        out.append(
            Transaction(
                transaction_id=f"H{hal}-{int(r.no)}",
                date=page_dates.get(hal),
                session=f"Halaman {hal}",
                product=str(r.menu).strip(),
                qty=int(r.qty),
                amount=nominal or None,
                payment_method=str(r.metode).strip().lower(),
                note=None if pd.isna(r.ket) else str(r.ket),
            )
        )
    return out


class ExcelRepository:
    """Cache sederhana berdasarkan waktu modifikasi file, jadi file diedit -> data ikut berubah."""

    def __init__(self, path: Path, page_dates_path: Path | None = None):
        self.path, self.page_dates_path = Path(path), page_dates_path
        self._sig: tuple | None = None
        self._cache: list[Transaction] = []

    def _signature(self) -> tuple:
        sig = [self.path.stat().st_mtime]
        if self.page_dates_path and Path(self.page_dates_path).exists():
            sig.append(Path(self.page_dates_path).stat().st_mtime)
        return tuple(sig)

    def load(self) -> list[Transaction]:
        sig = self._signature()
        if sig != self._sig:
            self._cache = read_excel_transactions(self.path, load_page_dates(self.page_dates_path))
            self._sig = sig
        return list(self._cache)


class SupabaseRepository:
    """Load dari Supabase PostgREST dengan httpx. Normalisasi menu & kanal otomatis."""

    def __init__(self, url: str, key: str, http: httpx.AsyncClient | None = None):
        self.url = url.rstrip("/")
        self.key = key
        self.http = http or httpx.AsyncClient()
        self._menu_cache: dict[str, dict] = {}

    async def _fetch_menu(self) -> dict[str, dict]:
        """Ambil tabel menu, fallback ke DEFAULT_MENU jika kosong. Key dinormalisasi."""
        if self._menu_cache:
            return self._menu_cache
        try:
            resp = await self.http.get(
                f"{self.url}/rest/v1/katalog_produk",
                headers={"apikey": self.key, "Authorization": f"Bearer {self.key}"},
                timeout=10.0,
            )
            resp.raise_for_status()
            rows = resp.json()
            if rows:
                self._menu_cache = {
                    normalize_menu_name(r["nama"]): {
                        "harga_normal": r.get("harga", 0),
                        "takaran_ayam": r.get("takaran_ayam", 1.0)
                    }
                    for r in rows
                }
            else:
                self._menu_cache = DEFAULT_MENU.copy()
        except Exception:
            self._menu_cache = DEFAULT_MENU.copy()
        return self._menu_cache

    async def _fetch_transactions(self) -> list[dict]:
        """Ambil tabel transaksi, sort by tanggal asc."""
        rows: list[dict] = []
        page_size = 1000
        for start in range(0, 50000, page_size):
            resp = await self.http.get(
                f"{self.url}/rest/v1/transaksi",
                headers={"apikey": self.key, "Authorization": f"Bearer {self.key}"},
                params={"order": "tanggal.asc", "limit": page_size, "offset": start},
                timeout=30.0,
            )
            resp.raise_for_status()
            page = resp.json()
            rows.extend(page)
            if len(page) < page_size:
                break
        return rows

    def load(self) -> list[Transaction]:
        """Sync wrapper: harus dipanggil dari async context via await repo.load_async()."""
        raise NotImplementedError("Use await repo.load_async() for SupabaseRepository")

    async def load_async(self) -> list[Transaction]:
        menu_dict = await self._fetch_menu()
        rows = await self._fetch_transactions()
        out: list[Transaction] = []
        for index, r in enumerate(rows):
            raw_menu = r.get("menu", "")
            menu_norm = normalize_menu_name(raw_menu)
            jumlah = int(r.get("jumlah", 1))
            total = r.get("total")
            if total is None or total == 0:
                harga_normal = menu_dict.get(menu_norm, {}).get("harga_normal", 0)
                total = jumlah * harga_normal if harga_normal else None
            out.append(
                Transaction(
                    transaction_id=str(r.get("id") or f"{r.get('id_transaksi', 'pesanan')}-{index + 1}"),
                    order_id=str(r.get("id_transaksi") or r.get("id") or index + 1),
                    date=date.fromisoformat(r["tanggal"]) if r.get("tanggal") else None,
                    session=None,
                    product=menu_norm or "Menu Tidak Tercatat",
                    qty=jumlah,
                    amount=int(total) if total else None,
                    payment_method=(r.get("metode_pembayaran") or "unknown").strip().lower(),
                    channel=normalize_channel(r.get("kanal_penjualan")),
                    note=None,
                )
            )
        return out
