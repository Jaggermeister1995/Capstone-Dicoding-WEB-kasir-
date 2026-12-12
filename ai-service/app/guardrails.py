"""Pemeriksa angka: setiap Rp / % / jumlah yang ditulis LLM harus ada di `facts`.

Bukan pengganti validasi manusia, tapi menangkap halusinasi angka yang paling berbahaya
sebelum sampai ke pemilik usaha. Sengaja permisif (toleransi pembulatan) agar tidak sering salah tolak.
"""
from __future__ import annotations

import re
from typing import Any, Iterable

_RP = re.compile(r"Rp\.?\s?(\d{1,3}(?:\.\d{3})+|\d+)(?:,(\d+))?\s*(juta|jt|ribu|rb)?", re.I)
_PCT = re.compile(r"(\d+(?:[.,]\d+)?)\s?%")
_CNT = re.compile(r"(?<![\d.,])(\d+)\s+(porsi|transaksi|pesanan|hari|sesi)\b", re.I)
_UNIT = {"juta": 1_000_000, "jt": 1_000_000, "ribu": 1_000, "rb": 1_000}


def collect_numbers(obj: Any) -> set[float]:
    """Kumpulkan semua angka (bukan bool) dari struktur fakta bersarang."""
    out: set[float] = set()
    if isinstance(obj, bool):
        return out
    if isinstance(obj, (int, float)):
        out.add(float(obj))
    elif isinstance(obj, dict):
        for v in obj.values():
            out |= collect_numbers(v)
    elif isinstance(obj, (list, tuple)):
        for v in obj:
            out |= collect_numbers(v)
    return out


def iter_strings(obj: Any) -> Iterable[str]:
    if isinstance(obj, str):
        yield obj
    elif isinstance(obj, dict):
        for v in obj.values():
            yield from iter_strings(v)
    elif isinstance(obj, (list, tuple)):
        for v in obj:
            yield from iter_strings(v)


def _near(x: float, allowed: set[float], tol: float = 0.0, rel: float = 0.0) -> bool:
    return any(abs(x - a) <= max(tol, rel * abs(a)) for a in allowed)


def find_unsupported_numbers(text: str, allowed: set[float]) -> list[str]:
    bad: list[str] = []
    for m in _RP.finditer(text):
        whole = float(m.group(1).replace(".", ""))
        if m.group(2):
            whole = float(f"{whole:.0f}.{m.group(2)}")
        unit = (m.group(3) or "").lower()
        val = whole * _UNIT[unit] if unit else whole
        # 'Rp1,3 juta' dibulatkan -> toleransi 6%; nominal penuh harus tepat
        if not _near(val, allowed, tol=1, rel=0.06 if unit else 0):
            bad.append(m.group(0).strip())
    for m in _PCT.finditer(text):
        if not _near(float(m.group(1).replace(",", ".")), allowed, tol=0.51):
            bad.append(m.group(0).strip())
    for m in _CNT.finditer(text):
        if not _near(float(m.group(1)), allowed, tol=0.5):
            bad.append(m.group(0).strip())
    return bad


def check_output(payload: dict, facts: dict) -> list[str]:
    allowed = collect_numbers(facts)
    bad: list[str] = []
    for s in iter_strings(payload):
        bad += find_unsupported_numbers(s, allowed)
    return sorted(set(bad))
