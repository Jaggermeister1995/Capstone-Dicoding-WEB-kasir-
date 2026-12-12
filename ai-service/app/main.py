"""FastAPI: kontrak REST yang akan dipanggil aplikasi utama. UI uji coba disajikan di '/'."""
from __future__ import annotations

import hmac
import logging
from contextlib import asynccontextmanager
from pathlib import Path

import httpx
from fastapi import Depends, FastAPI, Header, HTTPException, Query, Request
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import FileResponse

from . import analytics
from .config import ROOT, Settings, get_settings
from . import forecasting
from . import reconciliation
from .insight_service import InsightService, collect_transactions
from .llm.client import LLMClient
from .llm.model_manager import ModelManager
from .qa_service import QAService
from .schemas import AskRequest, AskResponse, FactsRequest, InsightRequest, InsightResponse, Period, PredictionRequest, ReconciliationRequest, Transaction
from .sources import ExcelRepository, SalesRepository, SupabaseRepository, DEFAULT_MENU

logging.basicConfig(level=logging.INFO, format="%(asctime)s %(levelname)s %(name)s: %(message)s")


def create_app(settings: Settings | None = None, transport: httpx.AsyncBaseTransport | None = None,
               repo: SalesRepository | None = None) -> FastAPI:
    s = settings or get_settings()
    http = httpx.AsyncClient(transport=transport)
    models = ModelManager(s, http)
    llm = LLMClient(s, http, models)
    if repo is None:
        if s.data_source == "supabase" and s.supabase_url:
            repo = SupabaseRepository(s.supabase_url, s.supabase_key, http)
        else:
            repo = ExcelRepository(s.data_path, s.page_dates_path)

    @asynccontextmanager
    async def lifespan(_: FastAPI):
        yield
        await http.aclose()

    app = FastAPI(title="AI Business Insight Assistant", version="1.0.0", lifespan=lifespan,
                  description="Modul AI insight penjualan UMKM: ringkasan otomatis + tanya-jawab.")
    app.add_middleware(CORSMiddleware, allow_origins=list(s.cors_origins), allow_methods=["*"], allow_headers=["*"])
    app.state.settings, app.state.models = s, models
    insight, qa = InsightService(s, repo, llm), QAService(s, repo, llm)

    async def require_key(x_api_key: str | None = Header(default=None)) -> None:
        if s.service_api_key and not hmac.compare_digest(x_api_key or "", s.service_api_key):
            raise HTTPException(401, "X-API-Key tidak valid.")

    @app.exception_handler(analytics.NoDataError)
    async def _no_data(_: Request, exc: analytics.NoDataError):
        from fastapi.responses import JSONResponse
        return JSONResponse(status_code=422, content={"detail": str(exc)})

    @app.get("/", include_in_schema=False)
    async def ui():
        return FileResponse(ROOT / "ui" / "index.html")

    @app.get("/health")
    async def health():
        return {"status": "ok", "ai_enabled": s.llm_enabled, "auth_required": bool(s.service_api_key)}

    @app.get("/v1/model", dependencies=[Depends(require_key)])
    async def model_info(refresh: bool = False):
        """Model yang akan dipakai saat ini (urutan prioritas). refresh=true memaksa baca ulang daftar model Groq."""
        if not s.llm_enabled:
            return {"ai_enabled": False, "candidates": []}
        if refresh:
            await models.refresh(force=True)
        return {"ai_enabled": True, "candidates": await models.candidates()}

    @app.get("/v1/facts", dependencies=[Depends(require_key)])
    async def facts(period: Period = Query("latest_day")):
        """Angka mentah hasil hitungan Python (tanpa AI). Berguna untuk audit dan untuk grafik di aplikasi utama."""
        txs = await collect_transactions(repo, None)
        return analytics.build_facts(txs, period, s)

    @app.post("/v1/facts", dependencies=[Depends(require_key)])
    async def facts_from_app(req: FactsRequest):
        txs = await collect_transactions(repo, req.transactions)
        return analytics.build_facts(txs, req.period, s)

    @app.post("/v1/insights", response_model=InsightResponse, dependencies=[Depends(require_key)])
    async def insights(req: InsightRequest):
        return await insight.generate(req)

    @app.post("/v1/ask", response_model=AskResponse, dependencies=[Depends(require_key)])
    async def ask(req: AskRequest):
        return await qa.ask(req)

    @app.get("/v1/predict", dependencies=[Depends(require_key)])
    async def predict(days: int = Query(7, ge=1, le=30)):
        """Prediksi omzet & kebutuhan ayam untuk N hari ke depan."""
        txs = await collect_transactions(repo, None)
        menu_dict = DEFAULT_MENU.copy()
        if isinstance(repo, SupabaseRepository):
            menu_dict = await repo._fetch_menu()
        return forecasting.predict_days(txs, menu_dict, days)

    @app.post("/v1/predict", dependencies=[Depends(require_key)])
    async def predict_from_app(req: PredictionRequest):
        txs = await collect_transactions(repo, req.transactions)
        menu_dict = req.menu or DEFAULT_MENU.copy()
        result = forecasting.predict_days(txs, menu_dict, req.days)
        if result.get("error"):
            raise HTTPException(status_code=422, detail=result["error"])
        return result

    @app.post("/v1/reconcile", dependencies=[Depends(require_key)])
    async def reconcile(req: ReconciliationRequest):
        """Rekonsiliasi stok ayam harian dengan AI audit objektif."""
        target_date = req.date
        stok_awal = req.stok_ayam_awal
        stok_sisa = req.stok_ayam_sisa
        txs = await collect_transactions(repo, req.transactions)
        menu_dict = req.menu or DEFAULT_MENU.copy()

        calc = reconciliation.calculate_reconciliation(txs, target_date, stok_awal, stok_sisa, menu_dict)
        summary = await reconciliation.generate_audit_summary(calc, llm, s)

        return {**calc, "ringkasan_ai": summary}

    @app.get("/v1/config/groq-status", dependencies=[Depends(require_key)])
    async def groq_status():
        """Cek status koneksi Groq API: apakah key tersedia & valid."""
        has_key = bool(s.groq_api_key)
        if not has_key:
            return {"connected": False, "has_key": False, "message": "GROQ_API_KEY belum diset."}
        try:
            resp = await http.get(f"{s.groq_base_url.rstrip('/')}/models", headers={"Authorization": f"Bearer {s.groq_api_key}"}, timeout=5.0)
            if resp.status_code == 200:
                return {"connected": True, "has_key": True, "message": "Groq API terhubung."}
            return {"connected": False, "has_key": True, "message": f"Groq API error: HTTP {resp.status_code}"}
        except Exception as e:
            return {"connected": False, "has_key": True, "message": f"Koneksi gagal: {str(e)}"}

    @app.post("/v1/config/groq-key", dependencies=[Depends(require_key)])
    async def set_groq_key(payload: dict):
        """Update GROQ_API_KEY runtime & simpan ke .env."""
        new_key = payload.get("api_key", "").strip()
        if not new_key or not new_key.startswith("gsk_"):
            raise HTTPException(400, "API key harus dimulai dengan 'gsk_'")

        # Validasi ke Groq
        try:
            resp = await http.get(f"{s.groq_base_url.rstrip('/')}/models", headers={"Authorization": f"Bearer {new_key}"}, timeout=5.0)
            if resp.status_code != 200:
                raise HTTPException(400, f"Key tidak valid: HTTP {resp.status_code}")
        except httpx.TimeoutException:
            raise HTTPException(400, "Timeout saat validasi key")
        except Exception as e:
            raise HTTPException(400, f"Validasi gagal: {str(e)}")

        # Update runtime
        s.groq_api_key = new_key

        # Tulis ke .env
        env_path = ROOT / ".env"
        lines = []
        if env_path.exists():
            lines = env_path.read_text(encoding="utf-8").splitlines()

        found = False
        for i, line in enumerate(lines):
            if line.strip().startswith("GROQ_API_KEY="):
                lines[i] = f"GROQ_API_KEY={new_key}"
                found = True
                break
        if not found:
            lines.append(f"GROQ_API_KEY={new_key}")

        env_path.write_text("\n".join(lines) + "\n", encoding="utf-8")

        return {"success": True, "message": "GROQ_API_KEY berhasil diperbarui & disimpan."}

    return app


app = create_app()
