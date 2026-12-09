# Web Kasir Ayam Goreng Bawang Putih Bu Ningsih

Aplikasi kasir untuk membuat pesanan, mencatat pembayaran, mengelola produk, dan melihat laporan. Antarmuka menggunakan React dan Vite. Pengembangan lokal memakai API Express; deployment Cloudflare memakai Pages Functions dan menyimpan data bersama di Supabase.

## Fitur

### Karyawan

- Membuat pesanan, mencari menu, memilih kategori, dan mengelola keranjang.
- Memproses pembayaran tunai atau non-tunai.
- Melihat riwayat pesanan milik akun yang sedang masuk.
- Meminta penghapusan pesanan. Pesanan hanya dihapus setelah Pemilik meninjau detail dan menyetujuinya.
- Mengubah nama, email, dan kata sandi akun.

### Pemilik

- Melihat ringkasan penjualan dan laporan keuangan.
- Mengelola produk, termasuk menambah dan menghapus produk.
- Memverifikasi pendaftaran Admin dan Karyawan.
- Meninjau permintaan hapus pesanan Karyawan, lalu menyetujui atau menolaknya.
- Mengelola akun Karyawan dan pengaturan toko.

### Admin

- Masuk ke halaman Admin dengan PIN.
- Mengelola akun dan permintaan perubahan akun.
- Pendaftaran Admin baru harus disetujui Pemilik.

## Menjalankan di komputer ini

Pastikan Node.js dan npm tersedia, lalu jalankan dari folder proyek:

```bash
npm install
npm run dev
```

Buka alamat berikut di browser:

```text
http://localhost:5173
```

Perintah `npm run dev` menjalankan Vite dan API Express kasir. API berjalan di port `3001`, sedangkan Vite menyediakan halaman web dan meneruskan permintaan API.

Untuk masuk dengan akun Supabase, buat `.env.local` dari `.env.example`, isi URL proyek dan publishable key dari pengaturan API Supabase, lalu mulai ulang server. Tanpa konfigurasi tersebut, halaman login tetap terbuka.

### Menyiapkan autentikasi Supabase

1. Jalankan SQL di `supabase/migrations/20261207150000_auth_owner_bootstrap_and_approval_matrix.sql` melalui SQL Editor Supabase.
2. Jalankan SQL di `supabase/migrations/20261207160000_store_finance_data.sql` untuk menyambungkan pengeluaran, rekening, dan QRIS ke tabel keuangan yang sudah ada.
3. Jalankan SQL di `supabase/migrations/20261208130000_admin_managed_account_invites.sql`, `supabase/migrations/20261209130000_admin_first_seed_and_owner_invite.sql`, dan `supabase/migrations/20261209140000_admin_created_accounts_active.sql` melalui SQL Editor Supabase.
4. Di Authentication > Sign In / Providers, aktifkan Email dan matikan Allow new users to sign up sebelum membuat akun awal.
5. Buat satu user Admin awal lewat Authentication → Users → Create new user. Profil tunggal yang sudah ada di project ini dinaikkan menjadi Admin oleh migrasi di langkah 3. Untuk project kosong, trigger memberi role Admin pada user pertama yang dibuat dari dashboard Supabase.
6. Masuk sebagai Admin lalu buka Manajemen akun > Tambah akun. Buat Pemilik pertama, kemudian berikan email dan sandi awal. Akun yang dibuat Admin otomatis terkonfirmasi dan aktif.
7. Isi `.env.local` dari `.env.example`, tambahkan `SUPABASE_SERVICE_ROLE_KEY` sebagai secret backend, lalu mulai ulang server. Jangan bagikan secret ini atau menambahkannya ke kode frontend.

### Deploy ke Cloudflare Pages

Project Pages memakai `npm run build` sebagai build command dan `dist` sebagai direktori output. Folder `functions/api/v1` menyediakan endpoint API produksi.

1. Jalankan SQL di `supabase/migrations/20261208120000_cloudflare_shared_api.sql`, `supabase/migrations/20261208130000_admin_managed_account_invites.sql`, `supabase/migrations/20261209130000_admin_first_seed_and_owner_invite.sql`, dan `supabase/migrations/20261209140000_admin_created_accounts_active.sql` melalui SQL Editor Supabase sebelum deployment.
2. Hubungkan repositori GitHub ke Pages, lalu isi build command `npm run build` dan output directory `dist`.
3. Tambahkan `VITE_SUPABASE_URL` dan `VITE_SUPABASE_PUBLISHABLE_KEY` sebagai environment variables untuk Production dan Preview. Isi nama serta nilai yang sama pada pengaturan Variables and Secrets Pages agar Functions dapat membacanya.
4. Tambahkan `SUPABASE_SERVICE_ROLE_KEY` sebagai encrypted secret di Pages. Functions memakai secret ini untuk membuat akun aktif, membaca dan mengelola akun Auth, serta membatalkan pendaftaran lama. Jangan masukkan secret ini ke variabel `VITE_` atau ke kode frontend. Untuk pengembangan lokal, isi juga secret ini di `.env.local` agar manajemen akun bekerja.
5. Tambahkan domain `*.pages.dev` project dan domain khusus (jika dipakai) ke daftar redirect URL Supabase Auth. Setel juga Site URL Supabase ke domain yang dipakai.
6. Pastikan tabel `app_shared_store` sudah diinisialisasi. Pengembangan lokal dan Cloudflare sekarang memakai tabel Supabase yang sama. Data lama yang hanya tersisa di localStorage browser harus diekspor dan dipindahkan sebelum inisialisasi produksi; browser dengan alamat berbeda tidak berbagi localStorage.

Jangan jalankan migrasi ini dengan `supabase db push` karena migration history project belum diselaraskan. Jalankan berkas SQL tersebut secara manual satu kali melalui SQL Editor.

Project ini memiliki SQL lama yang dijalankan manual dan belum tercatat di migration history Supabase. Hindari `supabase db push` sampai riwayat migrasi lama diselaraskan; jalankan migrasi tambahan satu per satu.

Satu akun Admin awal dibuat lewat Supabase. Setelah itu Admin membuat akun Pemilik, Admin, atau Karyawan melalui popup Manajemen akun dan menetapkan sandi awal. Akun baru langsung aktif tanpa email undangan atau persetujuan role.

Untuk menghentikan server, tekan `Ctrl+C` pada terminal.

## Menggunakan dari perangkat lain di jaringan lokal

Komputer yang menjalankan `npm run dev` bertindak sebagai server. Komputer itu harus tetap menyala, menjalankan server, dan terhubung ke jaringan yang sama dengan perangkat Karyawan.

1. Cari alamat IP lokal komputer server, misalnya `192.168.1.10`.
2. Buat sertifikat HTTPS untuk alamat IP tersebut:

   ```bash
   npm run setup-https -- 192.168.1.10
   ```

3. Mulai server LAN dengan `npm run dev:https`.
4. Buka `certs/lan-ca.crt` dan pasang sebagai sertifikat tepercaya di perangkat lain.
5. Buka aplikasi dari perangkat tersebut melalui alamat IP server:

   ```text
   https://192.168.1.10:5173
   ```

Ganti alamat contoh dengan IP komputer server yang sebenarnya. Jika IP lokal berubah, buat ulang sertifikat dengan IP yang baru. Jangan bagikan `certs/lan-ca.key` atau `certs/server.key`.

## Akun demo

| Peran | Email | Kata sandi | PIN Admin |
|---|---|---|---|
| Pemilik | `pemilik@gmail.com` | `123456` | Tidak diperlukan |
| Karyawan 1 | `karyawan_1@gmail.com` | `123456` | Tidak diperlukan |
| Karyawan 2 | `karyawan_2@gmail.com` | `123456` | Tidak diperlukan |
| Admin | `admin@demo.com` | `123456` | `123456` |

## Data dan penyimpanan

Produk, transaksi, dan data keuangan disimpan pada tabel Supabase masing-masing. Data bersama yang masih memakai format lama—misalnya permintaan penghapusan transaksi—disimpan di tabel `app_shared_store`; API Express lokal dan Pages Functions memakai RPC Supabase yang sama.

Sesi masuk, email yang diingat, OTP sementara, keranjang, dan isian formulir tetap berada di browser karena bersifat per perangkat atau sementara. Data bisnis dan akun aktif tidak bergantung pada `data/shared-store.json`.

## Akses dan penghapusan

- Akun baru dibuat Admin dari dashboard dengan email yang otomatis terkonfirmasi.
- Admin memberikan email dan sandi awal kepada pengguna secara langsung.
- Karyawan hanya dapat mengajukan penghapusan pesanan miliknya sendiri. Permintaan tidak langsung menghapus transaksi.
- Pemilik melihat rincian pesanan sebelum menyetujui penghapusan. Jika disetujui, transaksi dihapus dari data bersama dan laporan ikut diperbarui.
- Perubahan email dan kata sandi mengikuti alur permintaan persetujuan sesuai peran akun.

## Build

Untuk membuat berkas produksi:

```bash
npm run build
```

Hasil build tersedia di folder `dist`.

## Struktur proyek

```text
├── index.html                 # Satu entry HTML aplikasi
├── src/main.jsx                # Mount React
├── src/App.jsx                 # Pemilih halaman lewat hash route
├── src/pages/                  # Halaman login, Pemilik, Karyawan, dan Admin
├── auth.js                     # Verifikasi kata sandi dan PIN
├── data-sync.js                # Sinkronisasi browser dengan API
├── api-server.js               # API Express untuk pengembangan lokal
├── functions/api/v1/           # API Cloudflare Pages Functions
├── supabase/migrations/        # Skema Auth, keuangan, dan API Cloudflare
├── app.css                     # Gaya dashboard
├── src/login-tailwind.css      # Utility Tailwind untuk login (tanpa Preflight global)
└── vite.config.js              # Konfigurasi Vite dan HTTPS lokal
```

### Tombol

Gunakan komponen bersama `src/components/shared/Button.jsx` untuk tombol React. Atur nama dan tampilan lewat prop, misalnya `<Button name="simpan_button" variant="primary">Simpan</Button>`. Varian yang tersedia: `primary`, `secondary`, `danger`, dan `neutral`.

## Catatan keamanan

Aplikasi ini ditujukan untuk prototipe dan penggunaan dalam jaringan tepercaya. API lokal belum memiliki autentikasi server-side atau kontrol akses produksi. Jangan mengekspos port API ke internet atau menggunakan data sensitif sebelum menambahkan autentikasi, otorisasi server, dan database yang sesuai.
