"""Unit test untuk endpoint konfigurasi Groq API."""
import pytest
import httpx
from app.main import create_app
from app.config import Settings
from tests.conftest import FakeGroq


class FakeGroqAlwaysOK:
    """Fake Groq yang selalu return 200 untuk /models."""
    def __call__(self, request: httpx.Request) -> httpx.Response:
        if request.url.path.endswith("/models"):
            return httpx.Response(200, json={"data": []})
        return httpx.Response(404)

    @property
    def transport(self):
        return httpx.MockTransport(self)


@pytest.fixture
def settings_no_key(tmp_path):
    return Settings(groq_api_key="", service_api_key="test-svc", cache_dir=tmp_path / "cache")


@pytest.fixture
def settings_with_key(tmp_path):
    return Settings(groq_api_key="test-key", service_api_key="test-svc", cache_dir=tmp_path / "cache")


@pytest.mark.asyncio
async def test_groq_status_no_key(settings_no_key):
    """Status dengan GROQ_API_KEY kosong."""
    fake = FakeGroqAlwaysOK()
    app = create_app(settings=settings_no_key, transport=fake.transport)
    async with httpx.AsyncClient(transport=httpx.ASGITransport(app=app), base_url="http://test") as c:
        r = await c.get("/v1/config/groq-status", headers={"X-API-Key": "test-svc"})
        assert r.status_code == 200
        j = r.json()
        assert j["connected"] is False
        assert j["has_key"] is False
        assert "belum diset" in j["message"].lower()


@pytest.mark.asyncio
async def test_groq_status_with_key_requires_auth(settings_with_key):
    """Status endpoint memerlukan service API key."""
    fake = FakeGroqAlwaysOK()
    app = create_app(settings=settings_with_key, transport=fake.transport)
    async with httpx.AsyncClient(transport=httpx.ASGITransport(app=app), base_url="http://test") as c:
        r = await c.get("/v1/config/groq-status")
        assert r.status_code == 401


@pytest.mark.asyncio
async def test_groq_status_with_valid_key(settings_with_key):
    """Status dengan key valid."""
    fake = FakeGroqAlwaysOK()
    app = create_app(settings=settings_with_key, transport=fake.transport)
    async with httpx.AsyncClient(transport=httpx.ASGITransport(app=app), base_url="http://test") as c:
        r = await c.get("/v1/config/groq-status", headers={"X-API-Key": "test-svc"})
        assert r.status_code == 200
        j = r.json()
        assert j["connected"] is True
        assert j["has_key"] is True


@pytest.mark.asyncio
async def test_set_groq_key_validation(settings_no_key):
    """POST key: validasi format gsk_."""
    fake = FakeGroqAlwaysOK()
    app = create_app(settings=settings_no_key, transport=fake.transport)
    async with httpx.AsyncClient(transport=httpx.ASGITransport(app=app), base_url="http://test") as c:
        # Key tidak dimulai dengan gsk_
        r = await c.post(
            "/v1/config/groq-key",
            json={"api_key": "invalid-key"},
            headers={"X-API-Key": "test-svc"}
        )
        assert r.status_code == 400
        assert "gsk_" in r.json()["detail"]

        # Key kosong
        r = await c.post(
            "/v1/config/groq-key",
            json={"api_key": ""},
            headers={"X-API-Key": "test-svc"}
        )
        assert r.status_code == 400


@pytest.mark.asyncio
async def test_set_groq_key_requires_auth(settings_no_key):
    """POST key endpoint memerlukan service API key."""
    fake = FakeGroqAlwaysOK()
    app = create_app(settings=settings_no_key, transport=fake.transport)
    async with httpx.AsyncClient(transport=httpx.ASGITransport(app=app), base_url="http://test") as c:
        r = await c.post("/v1/config/groq-key", json={"api_key": "gsk_test123"})
        assert r.status_code == 401

