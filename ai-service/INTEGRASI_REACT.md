# Integrasi Asisten AI ke Web Kasir

## Alur yang digunakan

Dashboard Pemilik mengirim permintaan ke API Web Kasir. API memeriksa sesi Supabase dan role Pemilik, membaca transaksi serta katalog melalui sesi tersebut, lalu meneruskan datanya ke FastAPI. Jawaban dan input yang relevan disimpan pada tabel ai_activity di Supabase. Kunci Groq hanya berada pada server AI.

Permintaan dan jawaban tidak menyimpan email karyawan atau catatan internal transaksi. Layanan AI mengirim fakta penjualan yang sudah dihitung ke Groq, bukan baris transaksi mentah.

## Menjalankan secara lokal

1. Buat kunci acak panjang, lalu isi AI_SERVICE_API_KEY di .env.local dan SERVICE_API_KEY di ai-service/.env dengan nilai yang sama. Pada checkout ini keduanya sudah dibuat dan dicocokkan; file .env tidak masuk Git.
2. Isi GROQ_API_KEY di ai-service/.env jika ingin jawaban dari Groq. Tanpa kunci itu, fitur ringkasan dan tanya jawab tetap berjalan memakai aturan analisis lokal.
3. Dari folder ai-service, buat virtual environment, aktifkan, pasang requirements.txt, lalu jalankan:
   - python -m venv .venv
   - Windows PowerShell: & .venv/Scripts/Activate.ps1
   - python -m pip install -r requirements.txt
   - uvicorn app.main:app --port 8000
4. Di terminal proyek utama, jalankan npm run dev.
5. Masuk memakai akun Pemilik dan buka menu Asisten AI.

SUPABASE_URL dan SUPABASE_KEY di ai-service/.env tidak diperlukan untuk jalur integrasi aplikasi. Data dibaca oleh api-server.js menggunakan sesi Supabase aktif, sehingga policy database tetap berlaku. Alamat AI_SERVICE_URL bawaan lokal adalah http://127.0.0.1:8000.

Jangan memakai SUPABASE_SERVICE_ROLE_KEY sebagai AI_SERVICE_API_KEY. Keduanya memiliki fungsi berbeda. Rahasia AI_SERVICE_API_KEY tidak boleh diberi awalan VITE_ atau ditaruh di kode browser.

## Penyimpanan riwayat

Setiap permintaan ringkasan, tanya jawab, fakta, prediksi, dan audit stok disimpan pada public.ai_activity. Riwayat hanya dapat dibaca atau ditambah oleh Pemilik aktif pemilik baris tersebut. Berkas migration untuk tabel dan policy RLS ada di supabase/migrations/20261213090000_ai_activity_history.sql.

## Batas data stok

Katalog Web Kasir belum menyimpan takaran ayam per menu. Prediksi kebutuhan ayam dan audit stok sementara memakai asumsi 1 kg per porsi seperti modul asal. Angka ini harus dianggap perkiraan sampai takaran resep disimpan pada katalog.

## Deployment Cloudflare Pages

Pages Function `functions/api/v1/[[path]].js` menyediakan endpoint `/api/v1/ai/*`. Function memeriksa sesi Supabase, membatasi fitur ini untuk Pemilik aktif, membaca pesanan dan katalog menggunakan token Pemilik, lalu menyimpan hasilnya ke `ai_activity`.

FastAPI tetap perlu di-host sebagai layanan terpisah yang memiliki alamat HTTPS. Atur environment berikut di Cloudflare Pages untuk Production dan Preview:

- `VITE_SUPABASE_URL` dan `VITE_SUPABASE_PUBLISHABLE_KEY` untuk aplikasi browser.
- `SUPABASE_SERVICE_ROLE_KEY` sebagai secret terenkripsi untuk endpoint manajemen akun. Jangan beri awalan `VITE_`.
- `AI_SERVICE_URL` sebagai alamat HTTPS layanan FastAPI.
- `AI_SERVICE_API_KEY` sebagai secret terenkripsi. Nilainya harus sama dengan `SERVICE_API_KEY` pada host FastAPI.

Atur `GROQ_API_KEY` dan `SERVICE_API_KEY` sebagai secret di host FastAPI. Jangan masukkan kunci Groq atau service role Supabase ke bundle frontend. Browser hanya memanggil Pages Function; Pages Function meneruskan permintaan ke FastAPI memakai `X-API-Key`.

Pada deployment, `SUPABASE_URL` dan `SUPABASE_KEY` di konfigurasi FastAPI tidak digunakan untuk membaca data aplikasi. Pages Function mengambil data lewat sesi Supabase Pemilik. Pastikan host FastAPI menerima koneksi HTTPS dari Cloudflare dan endpoint `/health` merespons sebelum mengaktifkan fitur ini.

Tambahkan domain Pages (`*.pages.dev`) dan domain khusus yang dipakai ke daftar redirect URL Supabase Auth. Sesuaikan juga Site URL Supabase.
