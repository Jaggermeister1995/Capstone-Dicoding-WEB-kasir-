# AI Business Insight Assistant — Ayam Bawang Putih Bu Ningsih

Modul AI untuk aplikasi penjualan UMKM: **ringkasan otomatis** saat laporan dibuka dan **tanya-jawab** bahasa sehari-hari.
Backend Python (FastAPI) + Groq. Kontrak antarmuka berupa JSON/REST, jadi mudah digabung ke aplikasi utama.

Untuk integrasi aktif pada Web Kasir React, ikuti [INTEGRASI_REACT.md](INTEGRASI_REACT.md). Jalur itu membaca transaksi dan katalog dari sesi Supabase Web Kasir, lalu menyimpan hasil AI ke riwayat Supabase. Seeder di insert_sample_data.py hanya untuk lingkungan contoh yang terpisah dan dinonaktif secara bawaan.

## Masalah yang diselesaikan

**Pengguna:** Bu Ningsih, pemilik UMKM ayam goreng bawang putih. Penjualan dicatat tangan di buku rekap, jadi pemilik sulit menjawab pertanyaan harian yang menentukan untung-rugi:

1. **"Hari ini jualan apa saja dan bagaimana kondisinya?"** Angka tersebar di halaman buku; 40% transaksi (QRIS/Grab/kosong) bahkan tidak punya nominal, sehingga pendapatan tercatat (Rp1.283.000) jauh di bawah estimasi (≈ Rp2.117.000). Pemilik butuh ringkasan yang membedakan keduanya, menu terlaris, dan kios vs online.
2. **"Besok perlu menyiapkan berapa ayam?"** Ayam disiapkan berdasarkan perasaan: kebanyakan membuang bahan, kekurangan berarti pelanggan kecewa.
3. **"Apakah stok ayam saya cocok dengan penjualan?"** Selisih antara ayam yang terpakai dan yang tercatat terjual sulit diperiksa tanpa hitungan.

**Apa yang dilakukan model di modul ini:**

| Masalah | Model / komponen | Keluaran |
|---|---|---|
| 1. Memahami penjualan | LLM (Groq) menulis penjelasan dari angka yang dihitung pandas; pemeriksa angka menolak angka yang tidak ada di data | Ringkasan, insight produk, analisis kios vs online, rekomendasi, tanya-jawab (`/v1/insights`, `/v1/ask`) |
| 2. Menyiapkan stok | **Model regresi (Random Forest)** pada fitur kalender dan riwayat penjualan harian | Prediksi porsi, omzet, dan kebutuhan ayam N hari ke depan (`/v1/predict`) |
| 3. Mengecek stok | Hitungan deterministik + penjelasan LLM bernada netral | Selisih ayam terpakai vs terjual dan catatan audit (`/v1/reconcile`) |

LLM tidak pernah menghitung; angka selalu berasal dari kode Python (lihat Prinsip desain di bawah).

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

Tes: `pytest` (54 tes; angka dicocokkan dengan workbook asli, lapisan Groq diuji dengan server Groq palsu).

## Kontrak API (untuk aplikasi utama)

| Endpoint | Fungsi |
|---|---|
| `POST /v1/insights` | Ringkasan, insight produk, analisis kios vs online, rekomendasi |
| `POST /v1/ask` | Tanya-jawab bahasa sehari-hari |
| `GET /v1/facts?period=` | Angka mentah tanpa AI (untuk grafik/audit) |
| `GET /v1/model` | Urutan model Groq yang sedang dipakai (`?refresh=true` baca ulang) |
| `GET /v1/predict?days=` | Prediksi porsi, omzet, dan kebutuhan ayam 1-30 hari ke depan (butuh transaksi bertanggal valid) |
| `POST /v1/reconcile` | Rekonsiliasi stok ayam harian: `{"date","stok_ayam_awal","stok_ayam_sisa"}` |
| `GET /v1/config/groq-status` · `POST /v1/config/groq-key` | Cek status / simpan kunci Groq |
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

## Sumber data, library, dan API

Semua yang dipakai modul ini, beserta sumbernya.

**Data**

| Data | Sumber | Status |
|---|---|---|
| `data/Rekap_Penjualan_Manual.xlsx` | Buku rekap penjualan manual Bu Ningsih (UMKM mitra capstone), diekstrak dari PDF | Data **asli** (primer), 85 transaksi; tanggal belum valid sehingga belum bisa jadi deret harian |
| Tabel `transaksi` dan `menu` di Supabase | Dibuat `insert_sample_data.py` dari `ref/ringkasan_dashboard_bu_ningsih.json` (file ringkasan dashboard; tidak disertakan di folder ini) | Data **dummy**: transaksi disebar ke 7 hari memakai pola tetap, bukan catatan harian asli |
| Data sintetis evaluasi model | `synthetic_daily()` di `app/model_evaluation.py` (pola mingguan + noise acak, seed tetap) | Data **dummy**, hanya untuk membandingkan model |
| Harga dan takaran ayam per menu | `DEFAULT_MENU` di `app/sources.py` / tabel `menu` Supabase | Nilai tim; harus dikonfirmasi ke Bu Ningsih (lihat Asumsi no. 5) |

**API dan model generatif**

| Item | Sumber | Fungsi |
|---|---|---|
| Groq API (`https://api.groq.com/openai/v1`) | https://console.groq.com | Menjalankan LLM yang di-host Groq untuk ringkasan, tanya-jawab, dan catatan audit |
| Model Groq: `openai/gpt-oss-120b`, `qwen/qwen3.6-27b`, `openai/gpt-oss-20b` | Katalog model Groq (`GET /models`), dipilih otomatis | Urutan preferensi di `GROQ_MODEL_PREFERENCE`; model nonaktif dilewati |
| Supabase REST (`/rest/v1/...`) | https://supabase.com | Database transaksi dan menu (opsional, Excel dipakai bila kosong) |

**Library Python** (batas minimum di `requirements.txt`; diuji dengan fastapi 0.165, uvicorn 0.55, httpx 0.29, pydantic 2.14, pandas 3.0, numpy 2.5, openpyxl 3.1, python-dotenv 1.2, scikit-learn 1.9, pytest 9.2, pytest-asyncio 1.5, respx 0.23)

| Library | Sumber | Fungsi |
|---|---|---|
| FastAPI, Uvicorn | https://fastapi.tiangolo.com · https://www.uvicorn.org | REST API dan dokumentasi interaktif `/docs` |
| httpx | https://www.python-httpx.org | Klien HTTP ke Groq dan Supabase |
| pydantic | https://docs.pydantic.dev | Validasi skema request/response |
| pandas, NumPy | https://pandas.pydata.org · https://numpy.org | Agregasi penjualan dan fitur deret waktu |
| openpyxl | https://openpyxl.readthedocs.io | Membaca file Excel rekap |
| python-dotenv | https://github.com/theskumar/python-dotenv | Memuat konfigurasi `.env` |
| scikit-learn | https://scikit-learn.org | Ridge, Random Forest, `TimeSeriesSplit` |
| pytest, pytest-asyncio, respx | https://pytest.org · https://github.com/pytest-dev/pytest-asyncio · https://lundberg.github.io/respx | Pengujian (termasuk server Groq palsu) |

`ui/index.html` memakai HTML/CSS/JavaScript polos tanpa library atau font eksternal.

## Perbandingan model prediksi

Prediksi porsi dan omzet harian dibandingkan pada **5 kandidat** dengan data, fitur, pembagian waktu, dan metrik yang sama.

- **Kandidat:** dua baseline (rata-rata tertimbang weekday/weekend; naif "hari sama minggu lalu"), Ridge alpha=1, Ridge alpha=10, dan Random Forest (50 pohon, kedalaman 5).
- **Fitur:** hari dalam minggu, akhir pekan, lag 1 hari, lag 7 hari, rata-rata 3 hari **sebelumnya** (tanpa nilai hari yang diprediksi).
- **Validasi:** `TimeSeriesSplit` (latih di masa lalu, uji di hari sesudahnya; tanpa mengacak data).
- **Metrik:** MAE (utama), RMSE, MAPE pada seluruh hari uji.

### Hasil, 120 hari data sintetis (seed 42, 5 lipatan x 14 hari uji)

Data: **sintetis** (120 hari, seed 42), dibangkitkan oleh `synthetic_daily`. Bukan akurasi pada warung asli.

| Model | MAE porsi | RMSE porsi | MAPE porsi | MAE omzet (Rp) | RMSE omzet (Rp) | MAPE omzet |
|---|---:|---:|---:|---:|---:|---:|
| Rata-rata tertimbang (baseline) | 4,41 | 5,81 | 14,5% | 72.457 | 94.745 | 15,0% |
| Naif: hari sama minggu lalu (baseline) | 4,71 | 6,10 | 15,0% | 78.860 | 103.517 | 15,9% |
| Ridge (alpha=1) | **4,12** | 5,06 | 13,1% | 65.092 | 83.247 | 13,3% |
| Ridge (alpha=10) | 4,17 | 5,11 | 13,3% | **64.910** | 83.721 | 13,2% |
| Random Forest (50 pohon, depth 5) | 4,18 | 5,04 | 13,3% | 67.609 | 82.620 | 13,8% |

Satu data saja bisa menyesatkan (di seed ini Ridge tampak terbaik), jadi perbandingan diulang pada 20 data sintetis berbeda untuk tiap panjang riwayat. Sel = rata-rata MAE porsi (jumlah data di mana model itu terbaik); cetak tebal = MAE rata-rata terkecil.

| Model | 35 hari | 45 hari | 70 hari | 120 hari | 200 hari |
|---|---:|---:|---:|---:|---:|
| Rata-rata tertimbang (baseline) | 4,36 (9) | 4,62 (4) | 4,58 (3) | 4,87 (1) | 5,07 (1) |
| Naif: hari sama minggu lalu (baseline) | 4,76 (4) | 4,80 (3) | 5,02 (1) | 5,28 (1) | 5,34 (1) |
| Ridge (alpha=1) | 6,12 (0) | 4,74 (1) | 4,24 (7) | 4,28 (6) | 4,26 (5) |
| Ridge (alpha=10) | 5,15 (0) | 4,52 (1) | 4,28 (3) | 4,28 (4) | **4,25 (7)** |
| Random Forest (50 pohon, depth 5) | **4,27 (7)** | **4,23 (11)** | **4,23 (6)** | **4,16 (8)** | 4,35 (6) |

Hasil omzet berpola sama. Reproduksi: `python -m app.model_evaluation` (tabel pertama) dan `python -m app.model_evaluation --sweep 20 --days 120 --splits 3 --test-size 7` (satu kolom tabel kedua; ganti `--days`).

### Model terpilih: Random Forest

Alasan:

1. **Paling konsisten.** Menang atau hampir seri pada 4 dari 5 panjang riwayat, dan hampir tak pernah jauh di bawah yang terbaik. Pada 120 hari MAE-nya ≈ 15% lebih kecil dari baseline rata-rata tertimbang (4,16 vs 4,87 porsi).
2. **Aman pada data pendek**, kondisi yang paling mungkin untuk warung ini. Ridge alpha=1 paling buruk pada 35 hari (6,12), bahkan kalah dari baseline (4,36); Random Forest tetap 4,27. Aturan lama di kode (Ridge bila data < 30 baris, Random Forest sesudahnya) justru terbalik dari hasil ini, jadi diganti Random Forest untuk semua panjang data.
3. **Tidak memerlukan penskalaan fitur**, sehingga pipeline tetap sederhana.

Batasan yang jujur:

- **Semua angka di atas dari data sintetis**, bukan dari penjualan asli. Tabel ini menunjukkan model mana yang cocok untuk pola "ramai di akhir pekan + noise", bukan seberapa akurat prediksi untuk Bu Ningsih. Pada 200 hari selisih Ridge(10) dan Random Forest hanya ≈ 0,10 porsi (2%), masih di dalam noise.
- Data asli baru 85 transaksi tanpa tanggal valid. Saat sudah ada ≥ 35 hari bertanggal, jalankan `python -m app.model_evaluation --transactions transaksi.json` (daftar transaksi berformat sama dengan `/v1/insights`) lalu perbarui tabel ini; pilih ulang model bila hasil nyata berbeda (`DEFAULT_MODEL` di `app/forecasting.py`).
- Dengan kurang dari 10 hari bertanggal, `/v1/predict` memakai rata-rata tertimbang (`"metode": "weighted_avg"`).
- `mae_omzet` / `mae_porsi` di respons `/v1/predict` dihitung pada data latih (`"mae_tipe": "in-sample"`), jadi lebih optimistis daripada tabel di atas.

## Asumsi yang perlu dikonfirmasi tim

1. **Kios vs online diturunkan dari metode bayar**: Tunai & QRIS = kios, Grab = online (`DEFAULT_CHANNEL_MAP` di `app/config.py`). File sumber tidak punya kolom kanal. Sebaiknya aplikasi utama menyimpan `channel` eksplisit.
2. **Tanggal di file sumber tidak valid** (`9/6/26`, `11/1/20`, `2/1/26`, `4/1/26`: tidak berurutan, ada tahun 2020). Maka "hari" = nomor halaman. Isi tanggal asli di `data/page_dates.json`, atau kirim `date` dari aplikasi utama.
3. **Nominal 0 = tidak dicatat.** 40% transaksi (QRIS/Grab/kosong) tidak punya nominal, sehingga pendapatan tercatat (Rp1.283.000) jauh di bawah **estimasi** (≈ Rp2.117.000 = tercatat + porsi × harga tipikal menu). UI selalu membedakan keduanya.
4. **Belum ada** biaya/HPP (laba tidak bisa dihitung), jam transaksi (jam ramai tidak bisa dianalisis), dan komisi Grab. Modul menjawab terus terang bila ditanya, bukan mengarang.
5. **Harga menu belum konsisten.** `DEFAULT_MENU` di `app/sources.py` (Nasi Ayam Rp15.000, Nasi Ayam Jukut Rp16.000, Ayam Rp10.000, Ayam Jukut Rp11.000) berbeda dengan menu yang di-seed `insert_sample_data.py` (Rp17.000, Rp20.000, Rp13.000, Rp13.000). Estimasi omzet dan prediksi memakai salah satunya, tergantung sumber data. Konfirmasi harga asli ke Bu Ningsih.

## Pengembangan lanjutan (saran)
Kolom baru di aplikasi utama: `channel`, `varian menu`, `jam`, `HPP per menu`, `tanggal ISO`. Lalu: memori percakapan di Q&A, cache Redis bila lebih dari satu worker (cache sekarang di memori proses), rate limit per pengguna, ringkasan via WhatsApp.

## Struktur
`app/analytics.py` hitung fakta · `app/guardrails.py` verifikasi angka · `app/llm/` klien & model manager Groq · `app/fallback.py` jalur tanpa AI · `app/forecasting.py` prediksi · `app/model_evaluation.py` perbandingan model · `app/reconciliation.py` audit stok · `app/insight_service.py`, `app/qa_service.py` orkestrasi · `app/main.py` API · `ui/index.html` UI uji · `tests/`.
