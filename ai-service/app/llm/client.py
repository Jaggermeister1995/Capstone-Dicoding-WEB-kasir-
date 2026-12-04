"""Klien Groq (OpenAI-compatible) dengan pergantian model otomatis, retry, dan validasi JSON."""
from __future__ import annotations

import json
import logging
import re
from typing import Callable, TypeVar

import httpx
from pydantic import BaseModel, ValidationError

from ..config import Settings
from .model_manager import ModelManager

log = logging.getLogger("ai_insight.llm")
T = TypeVar("T", bound=BaseModel)

_THINK = re.compile(r"<think>.*?</think>", re.S | re.I)
_GONE_CODES = {"model_not_found", "model_decommissioned", "model_terminated", "model_not_active"}


class LLMUnavailable(Exception):
    """LLM tidak bisa dipakai (tanpa kunci, semua model gagal, atau output tidak valid)."""

    def __init__(self, reason: str, user_message: str = "AI sedang tidak tersedia"):
        super().__init__(reason)
        self.user_message = user_message


class LLMAuthError(LLMUnavailable):
    pass


def extract_json(text: str) -> dict:
    text = _THINK.sub("", text or "").strip()
    a, b = text.find("{"), text.rfind("}")
    if a < 0 or b <= a:
        raise ValueError("tidak ada objek JSON pada jawaban")
    return json.loads(text[a : b + 1])


def _error_info(resp: httpx.Response) -> tuple[str, str]:
    try:
        err = resp.json().get("error", {})
        return str(err.get("code") or ""), str(err.get("message") or "")
    except Exception:
        return "", resp.text[:200]


def _model_gone(status: int, code: str, msg: str) -> bool:
    m = msg.lower()
    return (status == 404 or code in _GONE_CODES or "decommission" in m
            or ("model" in m and ("does not exist" in m or "not found" in m)))


def _variants(model: str) -> list[dict]:
    """Parameter dari yang terlengkap ke yang paling polos; turun satu tingkat bila Groq menjawab 400."""
    base = {"model": model, "temperature": 0.2}
    json_mode = {**base, "response_format": {"type": "json_object"}}
    full = {**json_mode, "reasoning_effort": "low"} if model.startswith("openai/gpt-oss") else json_mode
    out: list[dict] = []
    for v in (full, json_mode, base):
        if v not in out:
            out.append(v)
    return out


class LLMClient:
    def __init__(self, settings: Settings, http: httpx.AsyncClient, models: ModelManager):
        self.s, self.http, self.models = settings, http, models

    async def _chat(self, messages: list[dict], max_tokens: int) -> tuple[str, str]:
        if not self.s.llm_enabled:
            raise LLMUnavailable("GROQ_API_KEY kosong", "AI belum diaktifkan")
        headers = {"Authorization": f"Bearer {self.s.groq_api_key}"}
        last = "tidak ada model aktif"
        for model in await self.models.candidates():
            for variant in _variants(model):
                payload = {**variant, "messages": messages, "max_completion_tokens": max_tokens}
                resp = None
                for attempt in range(2):  # satu retry untuk gangguan sesaat
                    try:
                        resp = await self.http.post(f"{self.s.groq_base_url}/chat/completions",
                                                    json=payload, headers=headers, timeout=self.s.llm_timeout)
                    except httpx.HTTPError as e:
                        last, resp = f"{model}: {type(e).__name__}", None
                        continue
                    if resp.status_code < 500:
                        break
                    last = f"{model}: HTTP {resp.status_code}"
                if resp is None or resp.status_code >= 500:
                    break  # pindah ke model berikutnya
                if resp.status_code == 200:
                    msg = resp.json()["choices"][0]["message"].get("content") or ""
                    return msg, model
                code, text = _error_info(resp)
                last = f"{model}: HTTP {resp.status_code} {code} {text[:120]}"
                if resp.status_code in (401, 403):
                    raise LLMAuthError(last, "Kunci API Groq ditolak")
                if _model_gone(resp.status_code, code, text):
                    log.warning("Model %s tidak tersedia, ganti otomatis: %s", model, last)
                    self.models.mark_bad(model)
                    break
                if resp.status_code == 429:
                    wait = float(resp.headers.get("retry-after", "60") or 60)
                    self.models.cool_down(model, min(max(wait, 5), 600))
                    break
                if resp.status_code == 400:
                    continue  # parameter opsional mungkin tidak didukung model ini: coba varian lebih polos
                break
        raise LLMUnavailable(last)

    async def complete_json(
        self,
        messages: list[dict],
        validator: Callable[[dict], T],
        check: Callable[[T], list[str]] | None = None,
        max_tokens: int = 2000,
    ) -> tuple[T, str]:
        """Panggil LLM -> parse JSON -> validasi skema -> (opsional) periksa angka. Satu kali perbaikan otomatis."""
        feedback = ""
        for attempt in range(2):
            msgs = messages + ([{"role": "user", "content": feedback}] if feedback else [])
            text, model = await self._chat(msgs, max_tokens)
            try:
                obj = validator(extract_json(text))
            except (ValueError, ValidationError) as e:
                log.warning("Output %s tidak valid: %s", model, str(e)[:200])
                feedback = ("Jawaban sebelumnya tidak sesuai format JSON yang diminta "
                            f"({str(e)[:160]}). Ulangi: keluarkan HANYA objek JSON yang valid.")
                continue
            bad = check(obj) if check else []
            if bad:
                log.warning("Angka tidak ada di data (%s): %s", model, bad)
                feedback = ("Angka berikut TIDAK ada di FAKTA: " + "; ".join(bad) +
                            ". Tulis ulang hanya dengan angka dari FAKTA (salin dari field 'teks'), keluarkan JSON saja.")
                continue
            return obj, model
        raise LLMUnavailable("output LLM tidak lolos validasi", "AI belum menghasilkan jawaban yang bisa diverifikasi")
