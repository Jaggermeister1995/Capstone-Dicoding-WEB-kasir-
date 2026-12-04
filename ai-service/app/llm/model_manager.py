"""Pemilihan model Groq otomatis: pengguna tidak perlu tahu nama model apa pun.

Mengapa perlu: Groq rutin mempensiunkan model (median pemberitahuan ~28 hari). Mis. llama-3.3-70b-versatile
dan llama-3.1-8b-instant dijadwalkan mati 16 Agustus 2026. Nama model yang ditulis permanen di kode = bom waktu.

Strategi berlapis:
  1. Ambil daftar model AKTIF dari GET /models (di-cache memori + disk, segar tiap N jam).
  2. Urutkan: model pilihan tim (GROQ_MODEL_PREFERENCE) yang aktif dulu, sisanya lewat heuristik ukuran.
  3. Saat runtime, model yang ditolak (404/decommissioned) ditandai 'buruk' & dilewati; daftar di-refresh.
"""
from __future__ import annotations

import json
import re
import time
from pathlib import Path

import httpx

from ..config import Settings

# bukan model chat teks (suara, moderasi, agentic, embedding, dll.)
_EXCLUDE = re.compile(r"whisper|guard|safeguard|tts|orpheus|playai|embed|compound|transcri|speech", re.I)
_MIN_CONTEXT = 8192


def rank_models(models: list[dict], preference: tuple[str, ...], pin: str = "") -> list[str]:
    """Fungsi murni (mudah dites): daftar objek model Groq -> id model terurut dari yang terbaik."""
    usable = {}
    for m in models:
        mid = m.get("id", "")
        if not mid or _EXCLUDE.search(mid) or m.get("active") is False:
            continue
        if (m.get("context_window") or _MIN_CONTEXT) < _MIN_CONTEXT:
            continue
        usable[mid] = m

    ordered: list[str] = []
    if pin and pin in usable:
        ordered.append(pin)
    ordered += [p for p in preference if p in usable and p not in ordered]

    def score(mid: str) -> tuple[bool, float]:
        size = re.search(r"(\d+(?:\.\d+)?)b", mid.lower())
        # model 'preview' (belum stabil, tidak untuk produksi) selalu di belakang model stabil
        return ("preview" in mid.lower(), -(float(size.group(1)) if size else 8.0))

    ordered += sorted((m for m in usable if m not in ordered), key=score)
    return ordered


class ModelManager:
    def __init__(self, settings: Settings, http: httpx.AsyncClient):
        self.s, self.http = settings, http
        self._models: list[dict] = []
        self._fetched_at = 0.0
        self._bad: dict[str, float] = {}  # model_id -> waktu sampai dianggap buruk
        self._disk = Path(settings.cache_dir) / "groq_models.json"
        self._load_disk()

    # ---- cache disk: restart server tidak perlu menunggu daftar model
    def _load_disk(self) -> None:
        try:
            d = json.loads(self._disk.read_text())
            self._models, self._fetched_at = d["models"], d["fetched_at"]
        except Exception:
            pass

    def _save_disk(self) -> None:
        try:
            self._disk.parent.mkdir(parents=True, exist_ok=True)
            self._disk.write_text(json.dumps({"fetched_at": self._fetched_at, "models": self._models}))
        except Exception:
            pass

    def _stale(self) -> bool:
        return time.time() - self._fetched_at > self.s.model_refresh_hours * 3600

    async def refresh(self, force: bool = False) -> bool:
        if not force and self._models and not self._stale():
            return True
        try:
            r = await self.http.get(
                f"{self.s.groq_base_url}/models",
                headers={"Authorization": f"Bearer {self.s.groq_api_key}"},
                timeout=self.s.llm_timeout,
            )
            r.raise_for_status()
            self._models = r.json().get("data", [])
            self._fetched_at = time.time()
            self._save_disk()
            return True
        except Exception:
            return bool(self._models)  # pakai daftar lama bila gagal refresh

    def mark_bad(self, model_id: str, hours: float = 6.0) -> None:
        self._bad[model_id] = time.time() + hours * 3600
        self._fetched_at = 0.0  # paksa refresh daftar pada pemanggilan berikutnya

    def cool_down(self, model_id: str, seconds: float = 60.0) -> None:
        """Model kena rate limit: istirahatkan sebentar, coba model lain."""
        self._bad[model_id] = max(self._bad.get(model_id, 0), time.time() + seconds)

    async def candidates(self, limit: int = 4) -> list[str]:
        await self.refresh()
        ranked = rank_models(self._models, self.s.model_preference, self.s.model_pin)
        now = time.time()
        good = [m for m in ranked if self._bad.get(m, 0) <= now]
        if not good and self.s.model_pin:  # daftar model tidak tersedia: coba model pilihan apa adanya
            good = [self.s.model_pin]
        if not good and not self._models:
            good = list(self.s.model_preference)
        return good[:limit]
