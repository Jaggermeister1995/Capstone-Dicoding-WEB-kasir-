"""Orkestrasi insight otomatis: data -> fakta (Python) -> narasi (LLM) -> verifikasi angka -> fallback aturan."""
from __future__ import annotations

import logging
import time
from datetime import datetime, timezone

from . import analytics, guardrails
from .config import Settings
from .fallback import rules_insight
from .llm.client import LLMClient, LLMUnavailable
from .llm.prompts import INSIGHT_VERSION, insight_messages
from .schemas import InsightContent, InsightRequest, InsightResponse, PeriodInfo, Transaction
from .sources import SalesRepository

log = logging.getLogger("ai_insight.insight")


async def collect_transactions(repo: SalesRepository, override: list[Transaction] | None) -> list[Transaction]:
    if override is not None:
        return override
    # Try async load first (SupabaseRepository)
    if hasattr(repo, 'load_async'):
        return await repo.load_async()
    # Fallback to sync load (ExcelRepository)
    return repo.load()


def data_warnings(facts: dict) -> list[str]:
    extra = [c for c in facts["meta"]["catatan_periode"] if not c.startswith("Tanggal pada catatan")]
    return [a["teks"] for a in facts["peringatan"]] + extra


class InsightService:
    def __init__(self, settings: Settings, repo: SalesRepository, llm: LLMClient):
        self.s, self.repo, self.llm = settings, repo, llm
        self._cache: dict[str, tuple[float, InsightResponse]] = {}

    async def generate(self, req: InsightRequest) -> InsightResponse:
        txs = await collect_transactions(self.repo, req.transactions)
        facts = analytics.build_facts(txs, req.period, self.s)
        key = analytics.facts_hash(facts, INSIGHT_VERSION)

        hit = self._cache.get(key)
        if hit and hit[0] > time.time() and not req.force_refresh:
            return self._finish(hit[1].model_copy(update={"cached": True}), facts, req)

        notices: list[str] = []
        source, model = "llm", None
        try:
            content, model = await self.llm.complete_json(
                insight_messages(facts, self.s),
                validator=InsightContent.model_validate,
                check=lambda o: guardrails.check_output(o.model_dump(), facts),
                max_tokens=2500,
            )
        except LLMUnavailable as e:
            log.warning("Insight memakai fallback aturan: %s", e)
            content, source = rules_insight(facts), "rules"
            notices.append(f"{e.user_message}; ditampilkan ringkasan otomatis berbasis aturan (angka tetap dari data).")

        resp = InsightResponse(
            source=source, model=model, generated_at=datetime.now(timezone.utc),
            period=PeriodInfo(key=req.period, label=facts["meta"]["periode"]),
            insight=content, data_warnings=data_warnings(facts), notices=notices,
        )
        # hasil AI di-cache lama (buka laporan berkali-kali tidak memanggil LLM lagi); hasil aturan hanya sebentar
        self._cache[key] = (time.time() + (self.s.insight_cache_ttl if source == "llm" else 60), resp)
        return self._finish(resp, facts, req)

    @staticmethod
    def _finish(resp: InsightResponse, facts: dict, req: InsightRequest) -> InsightResponse:
        return resp.model_copy(update={"facts": facts if req.include_facts else None})
