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
from .sources import SalesRepository

log = logging.getLogger("ai_insight.qa")


class QAService:
    def __init__(self, settings: Settings, repo: SalesRepository, llm: LLMClient):
        self.s, self.repo, self.llm = settings, repo, llm

    async def _route(self, question: str) -> RouterOutput:
        routed = rule_route(question)  # cepat, gratis, deterministik
        if routed:
            return routed
        try:
            out, _ = await self.llm.complete_json(router_messages(question), RouterOutput.model_validate, max_tokens=300)
            return out
        except LLMUnavailable:
            return RouterOutput(intent="other")

    async def ask(self, req: AskRequest) -> AskResponse:
        routed = await self._route(req.question)
        period = req.period or routed.period or "all"
        txs = await collect_transactions(self.repo, req.transactions)
        facts = analytics.build_facts(txs, period, self.s)
        info = PeriodInfo(key=period, label=facts["meta"]["periode"])
        base = dict(intent=routed.intent, period=info, facts=facts if req.include_facts else None)

        if routed.intent == "profit_or_cost":  # jawabannya pasti sama: data biaya tidak ada -> tak perlu LLM
            ans, fu = rules_answer(routed.intent, facts, req.question)
            return AskResponse(source="rules", answer=ans, follow_ups=fu, **base)

        scoped = analytics.facts_for_intent(facts, routed.intent)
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
