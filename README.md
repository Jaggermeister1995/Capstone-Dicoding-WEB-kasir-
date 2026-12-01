# Web Kasir – Ayam Goreng Bawang Putih Bu Ningsih

Aplikasi kasir berbasis web untuk membantu pencatatan pesanan, riwayat transaksi, dan pengelolaan akun pengguna. Dibuat dengan HTML, CSS, dan JavaScript murni tanpa framework dan tanpa server.

## Fitur

### Karyawan
- Membuat pesanan: cari menu, filter kategori (Makanan, Minuman, Tambahan), dan keranjang pesanan
- Pembayaran dan riwayat pesanan berdasarkan tanggal
- Pengaturan akun: ganti nama, email, dan kata sandi

### Pemilik
- Ringkasan penjualan
- Riwayat pesanan
- Pengelolaan produk
- Laporan keuangan
- Pengelolaan karyawan
- Pengaturan akun

### Admin
- Halaman admin dilindungi PIN 6 digit
- Verifikasi akun pemilik dan karyawan yang baru mendaftar
- Persetujuan permintaan perubahan email dan kata sandi
- Penanganan permintaan lupa kata sandi
- Membekukan, mengedit, dan mengelola daftar akun

### Keamanan
- Kata sandi dan PIN admin disimpan dalam bentuk hash (PBKDF2-SHA256 melalui Web Crypto API)
- Akun baru harus disetujui terlebih dahulu sebelum bisa masuk
- Akun yang dibekukan atau dihapus otomatis kehilangan akses

## Akun Demo

Gunakan akun berikut untuk mencoba aplikasi:

| Peran    | Email              | Kata sandi                     |
|----------|--------------------|--------------------------------|
| Pemilik  | `pemilik@demo.com` | `123456`                       |
| Karyawan | `karyawan@demo.com`| `123456`                       |
| Admin    | `admin@demo.com`   | `123456` (PIN admin: `123456`) |

## Cara Menjalankan

1. Clone repositori ini:
   ```bash
   git clone https://github.com/USERNAME/NAMA-REPO.git
   ```
2. Buka folder proyek, lalu jalankan dengan server lokal (misalnya ekstensi **Live Server** di VS Code, atau `npx serve`).
3. Buka `index.html` melalui `localhost` di browser.

> Aplikasi perlu dibuka lewat **HTTPS atau localhost** karena memakai Web Crypto API untuk verifikasi kata sandi.

## Struktur Proyek

```
├── index.html        # Halaman login dan daftar
├── karyawan.html     # Dashboard karyawan
├── pemilik.html      # Dashboard pemilik
├── admin.html        # Manajemen akun (admin)
├── auth.js           # Akun demo, hash kata sandi/PIN, riwayat akun
├── script.js         # Logika login, daftar, lupa kata sandi
├── app.js            # Logika bersama (sidebar, sesi, navigasi)
├── karyawan.js       # Logika halaman karyawan
├── pemilik.js        # Logika halaman pemilik
├── admin.js          # Logika halaman admin
├── settings.js       # Pengaturan akun (nama, email, kata sandi)
├── style.css         # Gaya halaman login
└── app.css           # Gaya dashboard
```

## Catatan Penting

- Semua data (akun, pesanan, riwayat) disimpan di **`localStorage` browser**, bukan di server atau database.
- Akibatnya, data **tidak dibagikan antar pengguna atau antar perangkat**. Akun yang didaftarkan di satu browser tidak akan muncul di browser lain.
- Karena itu, gunakan **akun demo** di atas saat mencoba aplikasi dari perangkat berbeda.
- Proyek ini ditujukan untuk demo dan pembelajaran. Untuk penggunaan nyata, diperlukan backend dan database agar data dapat dibagikan dengan aman.

## Teknologi

- HTML5
- CSS3
- JavaScript (Vanilla)
- Web Crypto API
- localStorage

## Verifikasi Perubahan Akun

Akun **pemilik** dan **karyawan** yang baru mendaftar harus disetujui **admin** sebelum bisa masuk (khusus karyawan, pemilik juga dapat menyetujuinya). 
Setelah aktif, setiap perubahan data akun, yaitu **email** dan **kata sandi**, tidak langsung berlaku. Perubahan tersebut diajukan sebagai permintaan 
dan baru diterapkan setelah **disetujui admin**. Pengecualiannya adalah **nama**, yang bisa diganti langsung oleh pengguna setelah memasukkan kata sandi saat ini. 
Untuk akun **admin**, perubahan akun dan pemulihan kata sandi tidak diputuskan oleh admin lain, melainkan harus diverifikasi oleh **pemilik**.
