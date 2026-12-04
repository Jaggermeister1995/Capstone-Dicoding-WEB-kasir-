# AI Business Insight Assistant — Ayam Bawang Putih Bu Ningsih

Modul AI untuk aplikasi penjualan UMKM: **ringkasan otomatis** saat laporan dibuka dan **tanya-jawab** bahasa sehari-hari.
Backend Python (FastAPI) + Groq. Kontrak antarmuka berupa JSON/REST, jadi mudah digabung ke aplikasi utama.

## Prinsip desain

```
data penjualan ──► Python/pandas hitung SEMUA angka ──► "fakta" (JSON) ──► Groq LLM menulis penjelasan
 (Excel / JSON dari     (deterministik, bisa diaudit)                          │
  aplikasi utama)                                                               ▼
                                          pemeriksa angka: tiap Rp/%/jumlah di teks AI harus ada di fakta
                                                                                │ lolos            │ gagal / AI mati
                                                                                ▼                  ▼
                                                                         hasil "llm"       ringkasan "rules" (tanpa AI)
```

1. **LLM tidak pernah menghitung.** Angka dari pandas; LLM hanya menjelaskan. Angka palsu ditolak otomatis (`app/guardrails.py`).
2. **Tidak pernah layar kosong.** Tanpa internet/kunci/kuota, modul tetap memberi ringkasan dan jawaban berbasis aturan dengan angka yang sama.
3. **Model Groq otomatis.** Pengguna tidak perlu tahu nama model (lihat di bawah).
4. **Privasi.** Hanya angka agregat yang dikirim ke Groq. Teks OCR, catatan, dan data per-transaksi tidak dikirim.

## Menjalankan (Windows / Linux / macOS)

```bash
python -m venv .venv
.venv\Scripts\activate            # Linux/macOS: source .venv/bin/activate
pip install -r requirements.txt
copy .env.example .env            # Linux/macOS: cp .env.example .env  -> isi GROQ_API_KEY
uvicorn app.main:app --reload
```
Buka http://localhost:8000 (UI uji coba) atau http://localhost:8000/docs (dokumentasi API interaktif).
Tanpa `GROQ_API_KEY`, semuanya tetap jalan dalam mode aturan (badge "Ringkasan otomatis").

Tes: `pytest` (28 tes; angka dicocokkan dengan workbook asli, lapisan Groq diuji dengan server Groq palsu).

## Kontrak API (untuk aplikasi utama)

| Endpoint | Fungsi |
|---|---|
| `POST /v1/insights` | Ringkasan, insight produk, analisis kios vs online, rekomendasi |
| `POST /v1/ask` | Tanya-jawab bahasa sehari-hari |
| `GET /v1/facts?period=` | Angka mentah tanpa AI (untuk grafik/audit) |
| `GET /v1/model` | Urutan model Groq yang sedang dipakai (`?refresh=true` baca ulang) |
| `GET /health` | Cek hidup |

Periode: `latest_day` · `previous_day` · `last_7_days` · `all`. Jika `SERVICE_API_KEY` di-set, kirim header `X-API-Key`.

**Transaksi** (kirim di field `transactions`, atau kosongkan agar memakai file Excel uji):
```json
{ "transaction_id": "T-1001", "date": "2026-11-15", "product": "Nasi Ayam", "qty": 2,
  "amount": 34000, "payment_method": "tunai", "channel": null, "note": null }
```
`amount` kosong/0 = nominal **tidak dicatat** (bukan gratis). `channel` (`kios`/`online`) kosong → diturunkan dari `payment_method`.

**Respons `/v1/insights`** (ringkas):
```json
{ "source": "llm", "model": "openai/gpt-oss-120b", "cached": false,
  "period": {"key": "latest_day", "label": "Hari terakhir: 15 November 2026"},
  "insight": { "summary": "...", "product_insight": {"headline": "...", "points": ["..."]},
               "channel_analysis": {"headline": "...", "points": ["..."]},
               "recommendations": [{"title": "...", "detail": "...", "priority": "tinggi"}] },
  "data_warnings": ["..."], "notices": [] }
```
`source` = `llm` (ditulis AI, angka terverifikasi) atau `rules` (otomatis tanpa AI). Tampilkan `notices` ke pengguna bila ada.

Contoh integrasi: `curl -X POST localhost:8000/v1/ask -H "Content-Type: application/json" -d '{"question":"Menu apa yang paling laku?"}'`

### Dua cara menggabungkan
- **Layanan terpisah (disarankan):** jalankan modul ini sebagai service, aplikasi utama memanggil REST. Kunci Groq hanya ada di server, tidak pernah di aplikasi klien. Aktifkan `SERVICE_API_KEY` dan batasi `CORS_ORIGINS`.
- **Library Python:** jika aplikasi utama juga Python, import `InsightService`/`QAService` dan implementasikan `SalesRepository.load()` (`app/sources.py`) agar membaca database aplikasi.

## Auto-update model Groq

Groq rutin mempensiunkan model; pemberitahuan median ±28 hari. Contoh: `llama-3.3-70b-versatile` dan `llama-3.1-8b-instant` dijadwalkan mati 16 Agustus 2026, dengan `openai/gpt-oss-120b` sebagai salah satu penggantinya. Karena itu nama model tidak ditanam permanen:

1. `GET /models` Groq dibaca (cache memori + disk, segar tiap `MODEL_REFRESH_HOURS`); model nonaktif dan non-teks (suara, moderasi) dibuang.
2. Model diurutkan: pilihan tim (`GROQ_MODEL_PREFERENCE`) yang masih aktif dulu, sisanya lewat heuristik ukuran (model *preview* paling belakang).
3. Saat runtime: model ditolak/dimatikan → ditandai buruk, daftar di-refresh, lanjut ke model berikutnya. Rate limit (429) → pindah model. Parameter opsional tidak didukung (400) → diulang dengan parameter lebih polos.
4. Semua gagal → jalur aturan. Pulih otomatis begitu Groq normal.

Daftar preferensi cukup diperbarui sesekali lewat `.env`; kalau lupa, heuristik tetap memilih model aktif.

## Asumsi yang perlu dikonfirmasi tim

1. **Kios vs online diturunkan dari metode bayar**: Tunai & QRIS = kios, Grab = online (`DEFAULT_CHANNEL_MAP` di `app/config.py`). File sumber tidak punya kolom kanal. Sebaiknya aplikasi utama menyimpan `channel` eksplisit.
2. **Tanggal di file sumber tidak valid** (`9/6/26`, `11/1/20`, `2/1/26`, `4/1/26`: tidak berurutan, ada tahun 2020). Maka "hari" = nomor halaman. Isi tanggal asli di `data/page_dates.json`, atau kirim `date` dari aplikasi utama.
3. **Nominal 0 = tidak dicatat.** 40% transaksi (QRIS/Grab/kosong) tidak punya nominal, sehingga pendapatan tercatat (Rp1.283.000) jauh di bawah **estimasi** (≈ Rp2.117.000 = tercatat + porsi × harga tipikal menu). UI selalu membedakan keduanya.
4. **Belum ada** biaya/HPP (laba tidak bisa dihitung), jam transaksi (jam ramai tidak bisa dianalisis), dan komisi Grab. Modul menjawab terus terang bila ditanya, bukan mengarang.

## Pengembangan lanjutan (saran)
Kolom baru di aplikasi utama: `channel`, `varian menu`, `jam`, `HPP per menu`, `tanggal ISO`. Lalu: memori percakapan di Q&A, cache Redis bila lebih dari satu worker (cache sekarang di memori proses), rate limit per pengguna, ringkasan via WhatsApp.

## Struktur
`app/analytics.py` hitung fakta · `app/guardrails.py` verifikasi angka · `app/llm/` klien & model manager Groq · `app/fallback.py` jalur tanpa AI · `app/insight_service.py`, `app/qa_service.py` orkestrasi · `app/main.py` API · `ui/index.html` UI uji · `tests/`.
