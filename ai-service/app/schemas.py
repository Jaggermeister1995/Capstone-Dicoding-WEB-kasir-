"""Kontrak data (JSON) antara aplikasi utama <-> modul AI. Ubah di sini = ubah kontrak API."""
from __future__ import annotations

import datetime as dt
from typing import Any, Literal

from pydantic import BaseModel, Field, field_validator

Period = Literal["latest_day", "previous_day", "last_7_days", "all"]
Intent = Literal[
    "top_products", "product_detail", "channel_comparison", "payment_breakdown",
    "overview", "trend", "data_quality", "recommendation", "profit_or_cost", "other",
]


# ---------- Input dari aplikasi utama ----------
class Transaction(BaseModel):
    """Satu baris penjualan. `amount` kosong/0 berarti nominal TIDAK dicatat (bukan gratis)."""

    transaction_id: str
    date: dt.date | None = None         # tanggal asli (ISO). Boleh kosong bila belum valid
    session: str | None = None          # mis. "Halaman 4" - dipakai bila date kosong
    product: str
    qty: int = Field(ge=1)
    amount: int | None = Field(default=None, ge=0)
    payment_method: str = "unknown"     # tunai | qris | grab | unknown | ...
    channel: str | None = None          # kios | online | unknown; kosong -> diturunkan dari payment_method
    note: str | None = None             # catatan internal; TIDAK dikirim ke LLM


class InsightRequest(BaseModel):
    period: Period = "latest_day"
    transactions: list[Transaction] | None = None   # kosong -> pakai sumber data bawaan (Excel uji)
    include_facts: bool = False
    force_refresh: bool = False


class AskRequest(BaseModel):
    question: str = Field(min_length=2, max_length=500)
    period: Period | None = None                     # kosong -> ditentukan dari pertanyaan
    transactions: list[Transaction] | None = None
    include_facts: bool = False


# ---------- Output yang diminta dari LLM (divalidasi ketat) ----------
def _cut(n: int):
    def inner(v: Any) -> Any:
        return v[:n] if isinstance(v, list) else v
    return inner


class Section(BaseModel):
    headline: str = Field(min_length=3, max_length=220)
    points: list[str] = Field(default_factory=list)

    _cut_points = field_validator("points", mode="before")(_cut(4))


class Recommendation(BaseModel):
    title: str = Field(min_length=3, max_length=120)
    detail: str = Field(min_length=3, max_length=400)
    priority: Literal["tinggi", "sedang", "rendah"] = "sedang"


class InsightContent(BaseModel):
    summary: str = Field(min_length=10, max_length=700)
    product_insight: Section
    channel_analysis: Section
    recommendations: list[Recommendation] = Field(min_length=1)

    _cut_recs = field_validator("recommendations", mode="before")(_cut(4))


class RouterOutput(BaseModel):
    intent: Intent
    period: Period | None = None
    product: str | None = None


class AnswerOutput(BaseModel):
    answer: str = Field(min_length=3, max_length=1200)
    follow_ups: list[str] = Field(default_factory=list)

    _cut_fu = field_validator("follow_ups", mode="before")(_cut(3))


# ---------- Respons API ----------
class PeriodInfo(BaseModel):
    key: Period
    label: str


class InsightResponse(BaseModel):
    status: Literal["ok"] = "ok"
    source: Literal["llm", "rules"]          # llm = ditulis AI; rules = ringkasan otomatis tanpa AI
    model: str | None = None
    period: PeriodInfo
    generated_at: dt.datetime
    cached: bool = False
    insight: InsightContent
    data_warnings: list[str] = Field(default_factory=list)
    notices: list[str] = Field(default_factory=list)
    facts: dict | None = None


class AskResponse(BaseModel):
    status: Literal["ok"] = "ok"
    source: Literal["llm", "rules"]
    model: str | None = None
    intent: Intent
    period: PeriodInfo
    answer: str
    follow_ups: list[str] = Field(default_factory=list)
    notices: list[str] = Field(default_factory=list)
    facts: dict | None = None
