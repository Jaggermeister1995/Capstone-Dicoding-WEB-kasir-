"""Konfigurasi dari environment variable (.env). Satu tempat, tanpa nilai tersembunyi."""
from __future__ import annotations

import os
from dataclasses import dataclass, field
from functools import lru_cache
from pathlib import Path

try:  # python-dotenv opsional di production (env sudah di-set oleh platform)
    from dotenv import load_dotenv

    load_dotenv()
except ImportError:  # pragma: no cover
    pass

ROOT = Path(__file__).resolve().parent.parent

# Pemetaan metode bayar -> kanal. ASUMSI: file sumber tidak punya kolom kios/online,
# jadi kanal diturunkan dari metode bayar. Ganti di sini (atau kirim field `channel`
# dari aplikasi utama) bila asumsi ini tidak sesuai.
DEFAULT_CHANNEL_MAP = {
    "tunai": "kios",
    "qris": "kios",
    "grab": "online",
    "grabfood": "online",
    "gofood": "online",
    "shopeefood": "online",
    "unknown": "unknown",
}


def _path(value: str | None, default: str) -> Path:
    p = Path(value or default)
    return p if p.is_absolute() else ROOT / p


@dataclass(frozen=True)
class Settings:
    groq_api_key: str = ""
    groq_base_url: str = "https://api.groq.com/openai/v1"
    service_api_key: str = ""
    model_pin: str = ""
    model_preference: tuple[str, ...] = (
        "openai/gpt-oss-120b",
        "qwen/qwen3.6-27b",
        "openai/gpt-oss-20b",
    )
    model_refresh_hours: float = 6.0
    llm_timeout: float = 30.0
    business_name: str = "Ayam Bawang Putih Bu Ningsih"
    owner_address: str = "Bu"
    data_path: Path = ROOT / "data" / "Rekap_Penjualan_Manual.xlsx"
    page_dates_path: Path = ROOT / "data" / "page_dates.json"
    cache_dir: Path = ROOT / ".cache"
    cors_origins: tuple[str, ...] = ("*",)
    channel_map: dict[str, str] = field(default_factory=lambda: dict(DEFAULT_CHANNEL_MAP))
    insight_cache_ttl: int = 3600  # detik
    # Supabase
    supabase_url: str = ""
    supabase_key: str = ""
    data_source: str = "excel"  # excel | supabase

    @property
    def llm_enabled(self) -> bool:
        return bool(self.groq_api_key)


@lru_cache(maxsize=1)
def get_settings() -> Settings:
    env = os.environ.get
    pref = tuple(x.strip() for x in env("GROQ_MODEL_PREFERENCE", "").split(",") if x.strip())
    supabase_url = env("SUPABASE_URL", "").strip()
    kwargs = dict(
        groq_api_key=env("GROQ_API_KEY", "").strip(),
        groq_base_url=env("GROQ_BASE_URL", "https://api.groq.com/openai/v1").rstrip("/"),
        service_api_key=env("SERVICE_API_KEY", "").strip(),
        model_pin=env("GROQ_MODEL", "").strip(),
        model_refresh_hours=float(env("MODEL_REFRESH_HOURS", "6")),
        llm_timeout=float(env("LLM_TIMEOUT_SECONDS", "30")),
        business_name=env("BUSINESS_NAME", "Ayam Bawang Putih Bu Ningsih"),
        owner_address=env("OWNER_ADDRESS", "Bu"),
        data_path=_path(env("DATA_PATH"), "data/Rekap_Penjualan_Manual.xlsx"),
        page_dates_path=_path(env("PAGE_DATES_PATH"), "data/page_dates.json"),
        cache_dir=_path(env("CACHE_DIR"), ".cache"),
        cors_origins=tuple(x.strip() for x in env("CORS_ORIGINS", "*").split(",") if x.strip()),
        supabase_url=supabase_url,
        supabase_key=env("SUPABASE_KEY", "").strip(),
        data_source=env("DATA_SOURCE", "supabase" if supabase_url else "excel"),
    )
    if pref:
        kwargs["model_preference"] = pref
    return Settings(**kwargs)
