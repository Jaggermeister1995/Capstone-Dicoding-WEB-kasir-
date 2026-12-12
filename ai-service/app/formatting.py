"""Format angka/tanggal gaya Indonesia. Dipakai bersama oleh analitik, fallback, dan guardrail."""
from __future__ import annotations

from datetime import date

BULAN = ["Januari", "Februari", "Maret", "April", "Mei", "Juni", "Juli",
         "Agustus", "September", "Oktober", "November", "Desember"]


def rp(n: float | int | None) -> str:
    """17000 -> 'Rp17.000'"""
    n = int(round(n or 0))
    s = f"{abs(n):,}".replace(",", ".")
    return f"-Rp{s}" if n < 0 else f"Rp{s}"


def money(n: float | int | None) -> dict:
    """Nilai uang untuk 'fakta': angka mentah + teks siap pakai, supaya LLM tidak memformat sendiri."""
    v = int(round(n or 0))
    return {"rp": v, "teks": rp(v)}


def pct(part: float, whole: float) -> float:
    return round(100.0 * part / whole, 1) if whole else 0.0


def tanggal(d: date) -> str:
    return f"{d.day} {BULAN[d.month - 1]} {d.year}"


def pcts(v: float | None) -> str:
    """64.2 -> '64,2%'; 40.0 -> '40%'"""
    if v is None:
        return "-"
    t = f"{v:.1f}".rstrip("0").rstrip(".").replace(".", ",")
    return f"{t}%"
