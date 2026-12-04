import json
from dataclasses import replace

import httpx
import pytest

from app.config import Settings
from app.main import create_app
from app.sources import ExcelRepository


@pytest.fixture
def settings(tmp_path):
    return Settings(groq_api_key="test-key", cache_dir=tmp_path / "cache", model_refresh_hours=6)


@pytest.fixture
def repo(settings):
    return ExcelRepository(settings.data_path, settings.page_dates_path)


MODELS = {"data": [
    {"id": "llama-3.3-70b-versatile", "active": False, "context_window": 131072},
    {"id": "whisper-large-v3", "active": True},
    {"id": "openai/gpt-oss-120b", "active": True, "context_window": 131072},
    {"id": "qwen/qwen3.6-27b", "active": True, "context_window": 131072},
    {"id": "openai/gpt-oss-20b", "active": True, "context_window": 131072},
]}

GOOD = {
    "summary": "Selama 4 hari tercatat 85 transaksi dengan 123 porsi terjual. Pendapatan tercatat Rp1.283.000.",
    "product_insight": {"headline": "Nasi Ayam paling laris, 79 porsi (64,2%).", "points": ["Nasi Ayam Jukut 28 porsi"]},
    "channel_analysis": {"headline": "Kios 93 porsi dan online 18 porsi.", "points": []},
    "recommendations": [{"title": "Catat nominal QRIS", "detail": "40% transaksi tanpa nominal.", "priority": "tinggi"}],
}


def chat_ok(payload: dict) -> httpx.Response:
    return httpx.Response(200, json={"choices": [{"message": {"content": json.dumps(payload)}}]})


class FakeGroq:
    """Server Groq palsu. `chat_handler(body, n)` menentukan jawaban; semua panggilan dicatat."""

    def __init__(self, chat_handler, models=MODELS):
        self.chat_handler, self.models, self.chat_calls, self.model_calls = chat_handler, models, [], 0

    def __call__(self, request: httpx.Request) -> httpx.Response:
        if request.url.path.endswith("/models"):
            self.model_calls += 1
            return httpx.Response(200, json=self.models)
        body = json.loads(request.content)
        self.chat_calls.append(body)
        return self.chat_handler(body, len(self.chat_calls))

    @property
    def transport(self):
        return httpx.MockTransport(self)


def make_client(settings, repo, fake: FakeGroq):
    app = create_app(settings, transport=fake.transport, repo=repo)
    return httpx.AsyncClient(transport=httpx.ASGITransport(app=app), base_url="http://t")
