"""Tanya-jawab bahasa sehari-hari: router (kata kunci -> LLM bila perlu) -> fakta terfokus -> jawaban -> verifikasi."""
from __future__ import annotations

import logging

from . import analytics, guardrails
from .config import Settings
from .fallback import rule_route, rules_answer
from .insight_service import collect_transactions
from .llm.client import LLMClient, LLMUnavailable
from .llm.prompts import answer_messages, router_messages
from .schemas import AnswerOutput, AskRequest, AskResponse, PeriodInfo, RouterOutput
from .formatting import rp
from .sources import SalesRepository

log = logging.getLogger("ai_insight.qa")


def _stock_amount(item: dict) -> float:
    try:
        return max(0.0, float(item.get("stock", 0) or 0))
    except (TypeError, ValueError):
        return 0.0


def _amount_text(value: object) -> str:
    try:
        return f"{float(value or 0):g}"
    except (TypeError, ValueError):
        return "0"


def _catalog_answer(question: str, catalog: list[dict]) -> tuple[str, list[str]]:
    active = [item for item in catalog if not item.get("frozen")]
    if not active:
        return "Belum ada menu aktif di katalog Supabase.", ["Menu apa saja yang sedang dibekukan?"]

    query = question.casefold()
    matches = [item for item in active if str(item.get("name", "")).casefold() in query]
    matched = max(matches, key=lambda row: len(str(row.get("name", "")))) if matches else None
    asks_composition = any(word in query for word in ("isi", "komposisi", "bahan", "terdiri"))
    if matched and matched.get("menu_type") == "paket" and asks_composition:
        components = matched.get("composition") or []
        if not components:
            return f"Komposisi {matched.get('name', 'paket')} belum tercatat di katalog.", ["Mau tahu stok atau harga paket ini?"]
        detail = ", ".join(
            f"{_amount_text(component.get('quantity'))} {component.get('unit') or 'unit'} {component.get('name', 'bahan')}"
            for component in components
        )
        return f"{matched.get('name', 'Paket')} berisi {detail}.", ["Mau tahu stok paket ini saat ini?"]

    if any(word in query for word in ("stok", "persediaan", "masih ada", "tersisa", "sisa")):
        if matched:
            stock = _stock_amount(matched)
            detail = f"{matched.get('name', 'Menu')} memiliki stok {stock:g} {matched.get('unit') or 'unit'}."
            if matched.get("menu_type") == "paket" and matched.get("composition"):
                components = ", ".join(
                    f"{component.get('name', 'bahan')} {_amount_text(component.get('stock'))} {component.get('unit') or 'unit'}"
                    for component in matched["composition"]
                )
                detail += f" Stok bahan paket: {components}."
            return detail, ["Mau melihat stok menu aktif lainnya?"]

        # Pertanyaan stok satuan tanpa nama menu harus tetap masuk ke daftar stok.
        available = [item for item in active if _stock_amount(item) > 0]
        if any(word in query for word in ("habis", "kosong")):
            available = [item for item in active if _stock_amount(item) <= 0]
        if not available:
            message = "Tidak ada menu aktif dengan stok tersisa." if "habis" not in query else "Tidak ada menu aktif yang stoknya habis."
            return message, ["Mau melihat seluruh daftar menu aktif?"]
        detail = ", ".join(f"{item.get('name', 'Menu')} ({_stock_amount(item):g} {item.get('unit') or 'unit'})" for item in available)
        return f"Menu aktif yang masih ada stok: {detail}.", ["Mau tahu stok salah satu menu secara lebih rinci?"]

    if matched:
        item = matched
        name = str(item.get("name", "Menu"))
        price = rp(item.get("price", 0))
        stock = f" Stok tersedia {item.get('stock', 0)} {item.get('unit') or 'unit'}."
        description = str(item.get("description", "")).strip()
        detail = f" {description}" if description else ""
        if item.get("menu_type") == "paket" and item.get("composition"):
            components = ", ".join(
                f"{_amount_text(component.get('quantity'))} {component.get('unit') or 'unit'} {component.get('name', 'bahan')}"
                for component in item["composition"]
            )
            detail += f" Isinya {components}."
        return f"{name} tersedia sebagai menu {item.get('menu_type', 'satuan')}, dengan harga {price}.{stock}{detail}", ["Mau melihat daftar menu aktif lainnya?"]

    newest = sorted(active, key=lambda item: str(item.get("created_at") or ""), reverse=True)
    if any(word in query for word in ("baru", "terbaru", "ditambahkan")):
        recent = newest[:5]
        names = ", ".join(str(item.get("name", "Menu")) for item in recent)
        return f"Menu terbaru di katalog saat ini: {names}.", ["Mau tahu harga atau stok salah satu menu tersebut?"]

    listed = active[:20]
    names = ", ".join(f"{item.get('name', 'Menu')} ({rp(item.get('price', 0))})" for item in listed)
    suffix = f" dan {len(active) - len(listed)} menu lainnya" if len(active) > len(listed) else ""
    return f"Menu aktif saat ini: {names}{suffix}.", ["Mau tahu stok menu tertentu?"]


class QAService:
    def __init__(self, settings: Settings, repo: SalesRepository, llm: LLMClient):
        self.s, self.repo, self.llm = settings, repo, llm

    async def _route(self, question: str, catalog: list[dict]) -> RouterOutput:
        routed = rule_route(question)  # cepat, gratis, deterministik
        if routed:
            return routed
        try:
            catalog_names = [str(item.get("name", "")) for item in catalog if item.get("name") and not item.get("frozen")]
            out, _ = await self.llm.complete_json(router_messages(question, catalog_names), RouterOutput.model_validate, max_tokens=300)
            return out
        except LLMUnavailable:
            return RouterOutput(intent="other")

    async def ask(self, req: AskRequest) -> AskResponse:
        routed = await self._route(req.question, req.catalog)
        period = req.period or routed.period or "all"
        txs = await collect_transactions(self.repo, req.transactions)
        facts = analytics.build_facts(txs, period, self.s)
        info = PeriodInfo(key=period, label=facts["meta"]["periode"])
        base = dict(intent=routed.intent, period=info, facts=facts if req.include_facts else None)

        if routed.intent == "current_catalog":
            ans, fu = _catalog_answer(req.question, req.catalog)
            return AskResponse(source="rules", answer=ans, follow_ups=fu, **base)

        if routed.intent == "profit_or_cost":  # jawabannya pasti sama: data biaya tidak ada -> tak perlu LLM
            ans, fu = rules_answer(routed.intent, facts, req.question)
            return AskResponse(source="rules", answer=ans, follow_ups=fu, **base)

        scoped = analytics.facts_for_intent(facts, routed.intent)
        scoped["katalog_saat_ini"] = [
            {key: item.get(key) for key in ("name", "description", "category", "price", "stock", "unit", "menu_type", "composition")}
            for item in req.catalog
        ]
        try:
            out, model = await self.llm.complete_json(
                answer_messages(req.question, routed.intent, scoped, self.s),
                validator=AnswerOutput.model_validate,
                check=lambda o: guardrails.check_output(o.model_dump(), facts),
                max_tokens=1200,
            )
            return AskResponse(source="llm", model=model, answer=out.answer, follow_ups=out.follow_ups, **base)
        except LLMUnavailable as e:
            log.warning("Q&A memakai fallback aturan: %s", e)
            ans, fu = rules_answer(routed.intent, facts, req.question, routed.product)
            return AskResponse(source="rules", answer=ans, follow_ups=fu,
                               notices=[f"{e.user_message}; jawaban disusun otomatis dari data."], **base)
