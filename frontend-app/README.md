# Web Kasir Ayam Goreng Bawang Putih Bu Ningsih

Aplikasi kasir untuk membuat pesanan, mencatat pembayaran, mengelola produk, dan melihat laporan. Antarmuka menggunakan React dan Vite. API lokal menyimpan data bersama di file JSON agar beberapa perangkat dalam satu jaringan dapat melihat perubahan yang sama.

## Fitur

### Karyawan

- Membuat pesanan, mencari menu, memilih kategori, dan mengelola keranjang.
- Memproses pembayaran tunai atau non-tunai.
- Melihat riwayat pesanan milik akun yang sedang masuk.
- Meminta penghapusan pesanan. Pesanan hanya dihapus setelah Pemilik meninjau detail dan menyetujuinya.
- Mengubah nama, email, dan kata sandi akun.

### Pemilik

- Melihat ringkasan penjualan dan laporan keuangan.
- Memakai Asisten AI: ringkasan otomatis, tanya jawab bisnis, prediksi omzet dan stok, serta audit stok ayam (perlu backend AI, lihat bagian Asisten AI).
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

Perintah `npm run dev` menjalankan Vite dan API kasir. API berjalan di port `3001`, sedangkan Vite menyediakan halaman web dan meneruskan permintaan API.

Untuk menghentikan server, tekan `Ctrl+C` pada terminal.

## Menggunakan dari perangkat lain di jaringan lokal

Komputer yang menjalankan `npm run dev` bertindak sebagai server. Komputer itu harus tetap menyala, menjalankan server, dan terhubung ke jaringan yang sama dengan perangkat Karyawan.

1. Cari alamat IP lokal komputer server, misalnya `192.168.1.10`.
2. Buat sertifikat HTTPS untuk alamat IP tersebut:

   ```bash
   npm run setup-https -- 192.168.1.10
   ```

3. Mulai ulang server dengan `npm run dev`.
4. Buka `certs/lan-ca.crt` dan pasang sebagai sertifikat tepercaya di perangkat lain.
5. Buka aplikasi dari perangkat tersebut melalui alamat IP server:

   ```text
   https://192.168.1.10:5173
   ```

Ganti alamat contoh dengan IP komputer server yang sebenarnya. Jika IP lokal berubah, buat ulang sertifikat dengan IP yang baru. Jangan bagikan `certs/lan-ca.key` atau `certs/server.key`.

## Asisten AI

Tab **Asisten AI** di halaman Pemilik memanggil backend AI (Groq) yang dijalankan terpisah di port `8000`. Vite meneruskan permintaan `/ai-api/*` ke `http://127.0.0.1:8000/*`, jadi halaman tetap berfungsi lewat HTTPS dan dari perangkat lain di jaringan lokal.

Jika backend AI belum berjalan, tab ini menampilkan pesan bahwa server AI tidak terjangkau. Bagian lain aplikasi tidak terpengaruh. Kunci API Groq dimasukkan lewat tombol `?` di tab tersebut.

## Akun demo

| Peran | Email | Kata sandi | PIN Admin |
|---|---|---|---|
| Pemilik | `pemilik@gmail.com` | `123456` | Tidak diperlukan |
| Karyawan 1 | `karyawan_1@gmail.com` | `123456` | Tidak diperlukan |
| Karyawan 2 | `karyawan_2@gmail.com` | `123456` | Tidak diperlukan |
| Admin | `admin@demo.com` | `123456` | `123456` |

## Data dan penyimpanan

Data bersama disimpan API di `data/shared-store.json`. File ini dibuat saat aplikasi berjalan dan tidak dilacak Git. File tersebut bukan database seperti MySQL atau PostgreSQL. Jika komputer server mati, perangkat lain tidak dapat menyinkronkan perubahan.

Sesi masuk tetap tersimpan di browser masing-masing perangkat. Data bersama seperti akun, produk, transaksi, dan permintaan akan disimpan oleh API lalu disinkronkan ke perangkat yang terhubung.

Simpan salinan cadangan `data/shared-store.json` secara berkala. Untuk memindahkan data ke komputer server lain, hentikan server lalu salin file tersebut ke folder `data` pada proyek di komputer baru.

## Persetujuan dan penghapusan

- Pendaftaran Karyawan menunggu persetujuan Pemilik atau Admin.
- Pendaftaran Admin menunggu persetujuan Pemilik.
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
├── index.html                 # Halaman masuk dan pendaftaran
├── karyawan.html              # Halaman Karyawan
├── pemilik.html               # Halaman Pemilik
├── admin.html                 # Halaman Admin
├── src/                        # Entry React dan template halaman
├── auth.js                     # Verifikasi kata sandi dan PIN
├── script.js                   # Masuk, daftar, dan pemulihan akun
├── karyawan.js                 # Pesanan dan riwayat Karyawan
├── pemilik.js                  # Produk, laporan, dan persetujuan Pemilik
├── ai-assistant.js             # Tab Asisten AI di halaman Pemilik
├── admin.js                    # Pengelolaan akun Admin
├── data-sync.js                # Sinkronisasi browser dengan API
├── api-server.js               # API dan penyimpanan data bersama
├── data/shared-store.json      # Data bersama saat aplikasi berjalan
├── app.css                     # Gaya halaman aplikasi
└── vite.config.js              # Konfigurasi Vite dan HTTPS lokal
```

## Catatan keamanan

Aplikasi ini ditujukan untuk prototipe dan penggunaan dalam jaringan tepercaya. API lokal belum memiliki autentikasi server-side atau kontrol akses produksi. Jangan mengekspos port API ke internet atau menggunakan data sensitif sebelum menambahkan autentikasi, otorisasi server, dan database yang sesuai.
