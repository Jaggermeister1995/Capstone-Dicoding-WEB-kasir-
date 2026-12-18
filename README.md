# Web Kasir Ayam Goreng Bawang Putih Bu Ningsih

Aplikasi kasir berbasis React dan Vite. Supabase menyimpan akun, katalog, pesanan, dan pengaturan pembayaran. Express melayani API saat pengembangan lokal, sedangkan Cloudflare Pages Functions melayani API setelah deploy.

## Fitur

### Karyawan

- Membuat pesanan dan memproses pembayaran tunai, QRIS, atau transfer.
- Melihat stok menu dan membuat pesanan sesuai jumlah yang tersedia. Stok bahan berkurang saat pesanan berhasil disimpan.
- Melihat riwayat pesanan milik akun yang sedang masuk.
- Mengajukan penghapusan pesanan kepada Pemilik.
- Mengubah pengaturan akunnya.

### Pemilik

- Melihat ringkasan penjualan dan laporan keuangan.
- Mengelola menu satuan beserta stok bahan, membuat menu paket dari bahan yang terdaftar, dan mengatur harga paket sendiri.
- Mengelola pengeluaran, QRIS, rekening, dan akun Karyawan.
- Melihat stok terbaru melalui Asisten AI. Katalog Supabase dikirim setiap kali Pemilik bertanya; stok paket dihitung dari bahan penyusunnya.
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

File SQL berada di `supabase/migrations/`. Migrasi inventaris dan pesanan menambahkan jenis menu, komposisi paket, pengurangan stok saat pesanan disimpan, dan penyimpanan ID menu sebagai teks. File terkait meliputi:

- `20261209150000_add_transaction_employee_identity.sql`
- `20261209160000_store_payment_settings_access.sql`
- `20261213090000_ai_activity_history.sql`
- `20261213110000_secure_sales_and_catalog.sql`
- `20261213113000_revoke_anon_transaction_sequence.sql`
- `20261216120000_inventory_and_packages.sql`
- `20261216130000_transaction_product_id_text.sql`
- `20261216140000_fix_sale_item_alias.sql`
- `20261216141000_fix_alias_scope.sql`

Sebelum menerapkan migrasi di project lain, periksa migration history dan skema database. Jangan menjalankan ulang file SQL secara manual. Migrasi yang sudah tercatat akan dilewati oleh Supabase CLI.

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

Pages Functions pada `functions/api/v1/[[path]].js` menangani API akun dan Asisten AI. Function membaca transaksi serta katalog terbaru dengan sesi Pemilik, lalu meneruskan datanya ke layanan AI. Host `ai-service` sebagai aplikasi Python FastAPI yang dapat diakses melalui HTTPS. Atur `GROQ_API_KEY` dan `SERVICE_API_KEY` sebagai secret di host tersebut. Deploy ulang Cloudflare Pages dan layanan AI setelah mengubah integrasi chatbot. Jangan menaruh `SUPABASE_SERVICE_ROLE_KEY`, `AI_SERVICE_API_KEY`, atau `GROQ_API_KEY` pada nama variabel berawalan `VITE_`.

Tambahkan domain Pages (`*.pages.dev`) dan domain khusus jika ada ke daftar redirect URL Supabase Auth, lalu sesuaikan Site URL Supabase. Pastikan migration Supabase yang dibutuhkan sudah diterapkan sebelum deploy.

## Data yang disimpan

- Akun dan role: Supabase Auth dan `public.profiles`.
- Menu dan stok bahan: `public.katalog_produk`, termasuk komposisi paket.
- Pesanan: `public.transaksi`, termasuk email Karyawan dan ID menu untuk riwayat per akun serta pengurangan stok.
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

## Identifikasi Masalah UMKM & Peran Data

### Masalah UMKM
Pencatatan transaksi harian pada **Ayam Goreng Bawang Putih Bu Ningsih** masih dilakukan secara manual sehingga menyulitkan pemilik dalam:
* Merekap pemasukan harian, performa menu, kanal penjualan, dan metode pembayaran secara cepat dan bebas dari kesalahan hitung.
* Mengetahui pola hari ramai/sepi serta memperkirakan kesiapan stok/bahan baku secara terukur, yang berisiko memicu kekurangan stok saat permintaan tinggi atau kurang efisien saat permintaan rendah.

### Peran Data
* **Pemantauan Operasional & Keuangan:** Data transaksi terstruktur (`tanggal`, `menu`, `jumlah`, `harga_satuan`, `total`, `kanal_penjualan`, `metode_pembayaran`) membantu mengubah catatan harian menjadi rekap pemasukan, rincian per kanal/metode pembayaran, serta daftar menu terlaris yang mudah dibaca.
* **Analisis Pola & Prediksi:** Data historis penjualan mendukung analisis tren harian serta pemodelan/prediksi (termasuk pendekatan Random Forest pada `ai-service`) untuk membantu membaca pola permintaan dan mendukung pengambilan keputusan kesiapan stok.

## Pertanyaan Bisnis (Business Questions)
1. **Tren Pemasukan & Hari Ramai:** Bagaimana pergerakan pemasukan harian, dan hari apa saja yang cenderung paling ramai sehingga memengaruhi kebutuhan persiapan bahan baku?
2. **Performa Menu:** Menu apa yang paling banyak terjual dan memberikan kontribusi pemasukan terbesar?
3. **Kanal Penjualan & Metode Pembayaran:** Kanal penjualan dan metode pembayaran mana yang paling sering digunakan pelanggan?
4. **Proyeksi / Prediksi Penjualan:** Bagaimana pola/prediksi penjualan ke depan berdasarkan data historis untuk membantu merencanakan kesiapan stok dan operasional?

### 1. Tahapan Data Wrangling & Validasi Data (`df_clean`)
Proses pembersihan dan validasi data transaksi UMKM Ayam Goreng Bawang Putih Bu Ningsih dijalankan pada Google Colab dengan menjaga keamanan data mentah (`df_raw`) dan dataset bersih (`df_clean`) menggunakan `.copy()`:
- Pembacaan data mentah dan penyalinan data sebelum pemrosesan.
- Penyesuaian serta standardisasi tipe data (tanggal transaksi, jumlah/porsi, harga satuan, total, serta kategori teks seperti menu, kanal penjualan, dan metode pembayaran).
- Pemeriksaan kelengkapan data (*missing values*), duplikasi `id_transaksi`, konsistensi perhitungan `total` terhadap `jumlah * harga_satuan`, serta penyaringan baris tidak valid.

**Hasil Audit Dataset (`df_clean`):**
- Total baris bersih: **83 baris**
- Missing values: **0**
- Duplikat transaksi: **0**
- Selisih perhitungan total (`selisih_total != 0`): **0**
- Baris tidak valid: **0**

### 2. Pengolahan & Analisis Data untuk Pertanyaan Bisnis
Data bersih (`df_clean`, terdiri dari **83 baris**) diolah menggunakan salinan (`df_clean.copy()`) untuk menghasilkan metrik utama (**Rp 2.245.000** total omzet, **83 transaksi**, **126 item/porsi** terjual, dan rata-rata **Rp 27.048** per transaksi), visualisasi *dashboard* Matplotlib (tren pemasukan harian, menu paling laku, pemasukan per kanal penjualan, dan pemasukan per metode pembayaran), serta analisis lanjutan guna menjawab kebutuhan pemantauan pemasukan dan operasional Bu Ningsih:
- **Menu paling laris:** **Nasi Ayam Jukut** (**51 porsi** | **Rp 1.020.000**), diikuti **Nasi Ayam** (**45 porsi**), **Ayam** (**23 porsi**), **Ayam + Jukut** (**2 porsi**), **Nasi Ayam + Jukut** (**2 porsi**), dan **Nasi + Ayam** (**1 porsi**)
- **Kanal penjualan terbesar:** **Warung** (**Rp 1.859.000**), diikuti **Grab_Food** (**Rp 386.000**)
- **Hari paling ramai:** **04-11-2026** (**Rp 869.000**), setelah **02-11-2026** (**Rp 759.000**) dan sebelum **11-11-2026** (**Rp 617.000**)
- **Metode pembayaran utama:** **Tunai** (**Rp 1.431.000** dari **53 transaksi**), diikuti **QRIS** (**Rp 428.000** dari **17 transaksi**) dan **Aplikasi Online** (**Rp 386.000** dari **13 transaksi**)
- **Rekomendasi bisnis & stok:** Prioritaskan kesiapan bahan baku untuk **Nasi Ayam Jukut** terutama menjelang hari ramai seperti **04-11-2026**, serta pertahankan pencatatan harian yang konsisten di tiap kanal dan metode pembayaran agar pemantauan omzet makin akurat.

### 3. Temuan Utama & Rekomendasi Operasional
Berdasarkan hasil olah data dan visualisasi dari **83 baris data bersih (`df_clean`)** dengan total omzet **Rp 2.245.000** dan **126 item/porsi** terjual pada *dashboard* harian dan analisis lanjutan, berikut temuan utama serta rekomendasi tindakan untuk UMKM Ayam Goreng Bawang Putih Bu Ningsih:
- **Temuan performa produk & penjualan:** **Nasi Ayam Jukut** memimpin penjualan dengan **51 porsi** (**Rp 1.020.000**), disusul **Nasi Ayam** (**45 porsi**) dan **Ayam** (**23 porsi**). Dari sisi kanal penjualan, **Warung** menyumbang omzet terbesar (**Rp 1.859.000**), sedangkan **Grab_Food** mencatatkan **Rp 386.000**. Untuk metode pembayaran, **Tunai** mendominasi dengan **Rp 1.431.000** (**53 transaksi**), diikuti **QRIS** (**Rp 428.000** | **17 transaksi**) dan **Aplikasi Online** (**Rp 386.000** | **13 transaksi**).
- **Temuan pola waktu/tren:** Pemasukan harian tercatat pada **02-11-2026** (**Rp 759.000**), naik mencapai puncak pada **04-11-2026** (**Rp 869.000**), lalu berada di **Rp 617.000** pada **11-11-2026**.
- **Rekomendasi stok & pengadaan:** Prioritaskan kesiapan bahan baku utama untuk **Nasi Ayam Jukut** (dan jaga juga ketersediaan untuk **Nasi Ayam** serta **Ayam**) terutama menjelang hari/periode dengan trafik transaksi tinggi agar ketersediaan menu tetap aman.
- **Rekomendasi operasional & pencatatan kasir:** Pertahankan disiplin pencatatan transaksi harian secara lengkap (tanggal, menu, jumlah, harga satuan, total, kanal penjualan, dan metode pembayaran) agar pemantauan pemasukan di sistem kasir berjalan konsisten.

### 4. Penyediaan Data & Hasil Analisis untuk Tim
Untuk mendukung kebutuhan tim (seperti pengembangan *web kasir*, tampilan antarmuka, maupun layanan analitik/AI), data dan hasil analisis disiapkan dengan alur serta struktur yang jelas:
- **Sumber data bersih (`df_clean`):** Terdiri dari **83 baris** transaksi tervalidasi (**126 item/porsi**, total omzet **Rp 2.245.000**) dengan **0** *missing values*, **0** duplikat transaksi, **0** selisih perhitungan `total`, dan **0** baris tidak valid; diproses menggunakan `.copy()` saat pembuatan *dashboard* dan analisis lanjutan agar data bersih utama tetap aman.
- **Artefak & rujukan analisis:** *Notebook* Google Colab (`capstone.ipynb`) hasil eksekusi lengkap dengan metrik, visualisasi *dashboard* (tren harian, menu paling laku, kanal penjualan, dan metode pembayaran), serta ringkasan temuan tersedia pada repositori.
- **Panduan penggunaan oleh anggota tim:**
  1. Gunakan `df_clean` (atau salinannya `.copy()`) sebagai acuan data transaksi yang sudah tervalidasi daripada data mentah yang belum dibersihkan.
  2. Gunakan ringkasan metrik (total omzet **Rp 2.245.000**, **83 transaksi**, **126 item/porsi**, rata-rata **Rp 27.048** per transaksi), rekap per menu/kanal/metode pembayaran/tanggal, serta poin rekomendasi sebagai rujukan konten analitik atau pemantauan pemasukan pada aplikasi.
  3. Jika memperbarui data transaksi, jalankan ulang alur *wrangling* dan validasi terlebih dahulu sebelum memakai hasilnya untuk laporan atau visualisasi.

### 5. Pemeriksaan Ketepatan Data & Hasil Analisis Sebelum Digunakan
Sebelum data dan hasil analisis digunakan untuk pelaporan maupun kebutuhan tim/aplikasi, dilakukan pengecekan ketepatan data serta verifikasi konsistensi hasil analisis:
- **Validasi integritas data (`df_clean`):** Memastikan tidak ada *missing values* (`0`), tidak ada duplikasi transaksi (`0`), tidak ada selisih perhitungan `total` terhadap `jumlah * harga_satuan` (`0`), serta tidak ada baris tidak valid (`0`), sehingga menghasilkan **83 baris** data bersih.
- **Pencegahan efek samping saat visualisasi:** Menggunakan `df_clean.copy()` pada proses *dashboard* dan analisis lanjutan agar data bersih utama tidak berubah akibat kolom bantu atau pemrosesan tampilan.
- **Verifikasi silang metrik & grafik:** Mencocokkan angka ringkasan metrik (**Rp 2.245.000** total omzet, **83 transaksi**, **126 item/porsi**, rata-rata **Rp 27.048** per transaksi) dengan rincian kategori pada grafik dan catatan *insight* (seperti **Nasi Ayam Jukut** 51 porsi / **Rp 1.020.000**, kanal **Warung** **Rp 1.859.000** dan **Grab_Food** **Rp 386.000**, puncak harian **04-11-2026** **Rp 869.000**, serta metode pembayaran **Tunai** **Rp 1.431.000** dari **53 transaksi**, **QRIS** **Rp 428.000** dari **17 transaksi**, dan **Aplikasi Online** **Rp 386.000** dari **13 transaksi**).

Sudah ditambahkan pembaruan alur Data Science pada branch `patch-1` untuk melengkapi poin Main Quest:
- Validasi dan pembersihan data menghasilkan 83 baris bersih (`df_clean`) dengan 0 missing values, 0 duplikat transaksi, 0 selisih perhitungan total, dan 0 baris tidak valid.
- Penyesuaian kode dashboard dan analisis lanjutan agar menggunakan `df_clean.copy()` (total omzet Rp 2.245.000, 83 transaksi, 126 item/porsi terjual, rata-rata Rp 27.048/transaksi).
- Ringkasan temuan dan rekomendasi (menu terlaris Nasi Ayam Jukut 51 porsi / Rp 1.020.000, kanal terbesar Warung Rp 1.859.000, hari paling ramai 04-11-2026 sebesar Rp 869.000, serta pembayaran utama Tunai Rp 1.431.000 dari 53 transaksi), panduan penggunaan hasil analisis untuk tim, serta pemeriksaan ketepatan data sebelum digunakan.
- Unggahan notebook Colab (`capstone.ipynb`) hasil eksekusi beserta pembaruan dokumentasi.

Siap untuk di-review dan dipertimbangkan untuk di-merge.

