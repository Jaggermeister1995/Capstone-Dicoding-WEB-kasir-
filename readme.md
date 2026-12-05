# Panduan Menjalankan Aplikasi Web Kasir & Asisten AI
**Proyek Capstone Tim A26-CS190 — Ayam Goreng Bawang Putih Bu Ningsih**

Dokumen ini berisi langkah-langkah untuk menjalankan aplikasi secara lokal setelah mengunduh file `.zip` atau melakukan `git clone` dari repositori GitHub (branch `feat/ai-service`).

---

## 📋 Prasyarat Sistem

Pastikan perangkat sudah terinstal:
1. **Python** versi `3.10` atau lebih baru ([python.org](https://www.python.org/))
2. **Node.js** versi `18` atau lebih baru ([nodejs.org](https://nodejs.org/))
3. **Groq API Key** (dapat dibuat gratis di [console.groq.com](https://console.groq.com))

---

## 📁 Struktur Proyek

Setelah file `.zip` diekstrak, terdapat dua folder utama di dalam direktori proyek:
- `ai-service/` — Backend layanan AI berbasis **Python FastAPI** (berjalan di port `8000`)
- `frontend-app/` — Antarmuka aplikasi kasir berbasis **React + Vite** (berjalan di port `5173` dan API kasir port `3001`)

> **Penting:** Kedua layanan ini harus dijalankan secara bersamaan menggunakan **dua jendela/tab terminal terpisah**.

---

## 🚀 Langkah 1: Menjalankan Backend AI (`ai-service`)

Buka **Terminal / PowerShell Pertama**, masuk ke folder `ai-service`, lalu jalankan perintah berikut:

```powershell
# 1. Masuk ke direktori backend AI
cd ai-service

# 2. Salin template konfigurasi environment
copy .env.example .env

# 3. Install seluruh dependensi Python
pip install -r requirements.txt
```

### Konfigurasi File `.env`
Buka file `ai-service/.env` menggunakan text editor (Notepad/VS Code), lalu lengkapi variabel berikut:

```env
SUPABASE_URL=https://ziksaczqcpmlsgjkhexe.supabase.co
SUPABASE_KEY=<masukkan_supabase_anon_atau_service_key_tim>
GROQ_API_KEY=<masukkan_groq_api_key_anda_yang_dimulai_dengan_gsk_>
```
*(Catatan: Jika `GROQ_API_KEY` belum diisi di file `.env`, Anda tetap dapat mengisinya langsung melalui antarmuka web nanti.)*

### Nyalakan Server FastAPI
```powershell
uvicorn app.main:app --reload
```
Pastikan terminal menampilkan pesan:
```text
INFO:     Uvicorn running on http://127.0.0.1:8000 (Press CTRL+C to quit)
INFO:     Application startup complete.
```
*Biarkan terminal ini tetap terbuka.*

---

## 💻 Langkah 2: Menjalankan Frontend Web Kasir (`frontend-app`)

Buka **Terminal / PowerShell Kedua** (jangan tutup terminal pertama), lalu jalankan perintah berikut:

```powershell
# 1. Masuk ke direktori frontend
cd frontend-app

# 2. Install dependensi Node.js
npm install

# 3. Jalankan server pengembangan (Vite + API Kasir)
npm run dev
```

Pastikan terminal menampilkan informasi port yang aktif:
```text
API Web Kasir berjalan di http://0.0.0.0:3001
VITE ready -> Local: http://localhost:5173/
```
*Biarkan terminal kedua ini juga tetap terbuka.*

---

## 🌐 Langkah 3: Membuka Aplikasi & Aktivasi AI

1. Buka browser (Chrome / Edge / Brave) dan akses:
   ```text
   http://localhost:5173/
   ```
   > **Khusus Pengguna Browser Brave:** Klik ikon singa oranye (**Brave Shields**) di sebelah kanan address bar dan matikan Shields untuk `localhost` agar browser tidak memblokir komunikasi antar-port (`5173` ke `8000`).

2. Masuk (**Login**) menggunakan akun **Pemilik**.
3. Pada sidebar menu di sebelah kiri, klik **Asisten AI**.
4. Periksa indikator status di bagian atas halaman:
   - Jika bertuliskan **Groq AI Terhubung** (hijau), seluruh fitur AI sudah siap digunakan.
   - Jika bertuliskan **Groq API Belum Terhubung** (merah), klik tombol **`?`** di samping status, masukkan **Groq API Key** (`gsk_...`), lalu klik **Simpan & Verifikasi Koneksi**.

---

## ✨ Fitur Utama di Halaman Asisten AI

1. **Ringkasan Otomatis (`/v1/insights`):** Menganalisis performa penjualan berdasarkan periode (*Hari terakhir*, *Sebelumnya*, *7 hari*, atau *Semua*).
2. **Tanya Jawab Bisnis (`/v1/ask`):** Chatbot interaktif untuk menanyakan data transaksi, menu terlaris, dan perbandingan kanal penjualan.
3. **Prediksi Omzet & Stok (`/v1/predict`):** Memproyeksikan jumlah porsi, kebutuhan bahan ayam, dan estimasi omzet hingga 30 hari ke depan.
4. **Audit Stok Ayam (`/v1/reconcile`):** Mencocokkan stok ayam fisik (awal & sisa) dengan data penjualan tercatat di kasir untuk mendeteksi selisih stok.

---

## 🛠️ Pemecahan Masalah (Troubleshooting)

| Kendala | Penyebab | Solusi |
| :--- | :--- | :--- |
| `ModuleNotFoundError: No module named 'app'` | Perintah `uvicorn` dijalankan dari folder induk, bukan di dalam folder `ai-service`. | Jalankan `cd ai-service` terlebih dahulu sebelum menjalankan `uvicorn app.main:app --reload`. |
| `Koneksi gagal: Failed to fetch` | Server backend port `8000` belum menyala atau terblokir ekstensi browser (Brave Shields / AdBlock). | Pastikan terminal `uvicorn` aktif dan matikan Shields/AdBlock untuk `localhost`. |
| Halaman web putih kosong | Server dijalankan menggunakan `python -m http.server`, bukan Vite. | Hentikan server Python, lalu jalankan `npm install` dan `npm run dev` di dalam folder `frontend-app`. |
| Status Groq tetap belum terhubung setelah edit `.env` | Server `uvicorn` masih menggunakan cache environment lama. | Tekan `Ctrl + C` di terminal backend, lalu jalankan ulang `uvicorn app.main:app --reload`. |
