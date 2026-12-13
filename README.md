# Web Kasir Ayam Goreng Bawang Putih Bu Ningsih

Aplikasi kasir berbasis React dan Vite. Supabase menyimpan akun, katalog, pesanan, dan pengaturan pembayaran. Express melayani API saat pengembangan lokal, sedangkan Cloudflare Pages Functions melayani API setelah deploy.

## Fitur

### Karyawan

- Membuat pesanan dan memproses pembayaran tunai, QRIS, atau transfer.
- Melihat riwayat pesanan milik akun yang sedang masuk.
- Mengajukan penghapusan pesanan kepada Pemilik.
- Mengubah pengaturan akunnya.

### Pemilik

- Melihat ringkasan penjualan dan laporan keuangan.
- Mengelola katalog, pengeluaran, QRIS, rekening, dan akun Karyawan.
- Meninjau permintaan penghapusan pesanan.
- Menggunakan Asisten AI dalam satu obrolan untuk bertanya tentang usaha, melihat ringkasan, memprediksi penjualan, dan mengaudit stok ayam. Prediksi ditampilkan sebagai kalimat dengan ringkasan total dan rincian per hari.
- Melihat riwayat obrolan Asisten AI yang tersimpan di Supabase.
- Mendapat notifikasi yang menyebut nama produk saat produk ditambahkan atau dihapus.

### Admin

- Membuat akun melalui popup Manajemen Akun dengan sandi awal.
- Mengelola status akun dan membuka halaman Admin dengan PIN.
- Membuat akun Pemilik pertama. Akun yang dibuat Admin langsung terkonfirmasi dan aktif.

## Menjalankan secara lokal

Gunakan Node.js `^20.19.0` atau `>=22.12.0`, beserta npm. Dari folder proyek, pasang dependensi:

```bash
npm install
```

Buat `.env.local` dari `.env.example`, lalu isi konfigurasi Supabase:

```dotenv
VITE_SUPABASE_URL=https://PROJECT_REF.supabase.co
VITE_SUPABASE_PUBLISHABLE_KEY=sb_publishable_...
SUPABASE_SERVICE_ROLE_KEY=...
```

`SUPABASE_SERVICE_ROLE_KEY` dipakai oleh API server dan jangan pernah dibagikan atau ditulis ke kode frontend. File `.env.local` diabaikan Git.

Jalankan aplikasi:

```bash
npm run dev
```

Buka `http://localhost:5173`. Perintah ini menjalankan Vite dan API Express lokal pada port `3001`. Tekan `Ctrl+C` di terminal untuk menghentikannya.

## Supabase dan akun

Aplikasi memakai tabel Supabase yang sudah ada untuk katalog (`katalog_produk`), pesanan (`transaksi`), pengaturan toko (`pengaturan_toko`), dan pengeluaran (`pengeluaran`). Profil dan role akun berada di `public.profiles`, sementara kredensial dikelola Supabase Auth.

Buat akun Admin pertama dari Authentication > Users di Supabase Dashboard. Pastikan email akun itu dikonfirmasi. Setelah masuk sebagai Admin, buka Manajemen Akun untuk membuat akun Pemilik pertama, lalu buat akun Admin atau Karyawan lain. Admin menentukan sandi awal dan akun baru langsung aktif. Aplikasi tidak memakai tombol daftar publik atau email undangan.

File SQL berada di `supabase/migrations/`. Migrasi penting untuk alur akun, API bersama, transaksi Karyawan, dan akses QRIS antara lain:

- `20261207160000_store_finance_data.sql`
- `20261208120000_cloudflare_shared_api.sql`
- `20261209130000_admin_first_seed_and_owner_invite.sql`
- `20261209140000_admin_created_accounts_active.sql`
- `20261209150000_add_transaction_employee_identity.sql`
- `20261209160000_store_payment_settings_access.sql`

Project Supabase yang dipakai saat ini memiliki migrasi lama yang diterapkan manual dan belum seluruhnya tercatat dalam migration history. Jangan jalankan `supabase db push` atau menjalankan semua file SQL secara berulang. Untuk project yang sudah ada, periksa skema dan migration history lalu terapkan hanya migrasi yang belum dijalankan. Migrasi `20261209150000` dan `20261209160000` sudah diterapkan pada project yang terhubung.

## Menggunakan dari perangkat lain di jaringan lokal

Komputer yang menjalankan aplikasi harus tetap menyala dan berada di jaringan yang sama dengan perangkat Karyawan. Untuk mengaksesnya melalui HTTPS:

1. Cari alamat IP lokal komputer server.
2. Buat sertifikat untuk alamat tersebut, misalnya:

   ```bash
   npm run setup-https -- 192.168.1.10
   ```

3. Jalankan `npm run dev:https`.
4. Pasang `certs/lan-ca.crt` sebagai sertifikat tepercaya pada perangkat lain.
5. Buka `https://192.168.1.10:5173` dengan IP server yang sebenarnya.

Jika IP berubah, buat sertifikat baru. Jangan bagikan `certs/lan-ca.key` atau `certs/server.key`.

## Deploy ke Cloudflare Pages

Aplikasi sudah terhubung ke Cloudflare Pages melalui GitHub dan tersedia di [capstone-dicoding-web-kasir.pages.dev](https://capstone-dicoding-web-kasir.pages.dev). Push ke branch `main` akan memicu deployment produksi baru.

Jika menyiapkan ulang project Pages, gunakan pengaturan build berikut:

| Pengaturan | Nilai |
|---|---|
| Build command | `npm run build` |
| Build output directory | `dist` |

Tambahkan variabel berikut di pengaturan Pages untuk Production dan Preview:

- `VITE_SUPABASE_URL`
- `VITE_SUPABASE_PUBLISHABLE_KEY`
- `SUPABASE_SERVICE_ROLE_KEY` sebagai secret terenkripsi
- `AI_SERVICE_URL` berisi alamat HTTPS FastAPI yang di-host terpisah
- `AI_SERVICE_API_KEY` sebagai secret terenkripsi; nilainya harus sama dengan `SERVICE_API_KEY` di host FastAPI

Pages Functions pada `functions/api/v1/[[path]].js` menangani API akun dan Asisten AI. Untuk Asisten AI, host `ai-service` sebagai layanan Python FastAPI yang dapat diakses melalui HTTPS. Atur `GROQ_API_KEY` dan `SERVICE_API_KEY` sebagai secret di host tersebut. Jangan menaruh `SUPABASE_SERVICE_ROLE_KEY`, `AI_SERVICE_API_KEY`, atau `GROQ_API_KEY` pada nama variabel berawalan `VITE_`.

Tambahkan domain Pages (`*.pages.dev`) dan domain khusus jika ada ke daftar redirect URL Supabase Auth, lalu sesuaikan Site URL Supabase. Pastikan migration Supabase yang dibutuhkan sudah diterapkan sebelum deploy.

## Data yang disimpan

- Akun dan role: Supabase Auth dan `public.profiles`.
- Produk: `public.katalog_produk`.
- Pesanan: `public.transaksi`, termasuk email Karyawan agar riwayat bisa difilter per akun.
- Pengaturan QRIS dan rekening: `public.pengaturan_toko`.
- Pengeluaran: `public.pengeluaran`.
- Data bersama lama, seperti permintaan hapus pesanan: `public.app_shared_store`.
- Sesi login, keranjang, dan isian sementara: browser.

## Build

```bash
npm run build
```

Vite menaruh hasil build di folder `dist`.

## Struktur proyek

```text
src/pages/                  Halaman login, Pemilik, Karyawan, dan Admin
src/services/               Integrasi Supabase dan penyimpanan data
api-server.js               API Express untuk pengembangan lokal
functions/api/v1/           API Cloudflare Pages Functions
supabase/migrations/        Perubahan skema dan policy database
public/data-sync.js         Sinkronisasi data bersama di browser
public/auth.js              Verifikasi PIN Admin dan utilitas akun lama
vite.config.js              Konfigurasi Vite dan HTTPS lokal
```
