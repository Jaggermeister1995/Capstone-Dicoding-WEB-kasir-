# Integrasi AI Service dengan Frontend React

## Ringkasan

Backend AI service (`ai-service/`) sudah dilengkapi dengan:
1. **Koneksi Supabase** otomatis (fallback ke Excel jika kosong)
2. **Normalisasi data** menu & kanal penjualan
3. **Prediksi ML** omzet & stok ayam (endpoint `/v1/predict`)
4. **AI Audit** rekonsiliasi stok (endpoint `/v1/reconcile`)

---

## Konfigurasi Environment

File `.env` di root `ai-service/`:

```env
SUPABASE_URL=https://ziksaczqcpmlsgjkhexe.supabase.co
SUPABASE_KEY=sb_publishable_Mdbbw8vBaKASXxQ3sz_nCw_7bZoa4cd
DATA_SOURCE=supabase
GROQ_API_KEY=<isi_jika_ada>
```

---

## Skema Database Supabase

### Tabel `transaksi`
| Kolom | Tipe | Keterangan |
|-------|------|------------|
| `id` | int | Primary key (auto) |
| `id_transaksi` | text | ID unik transaksi |
| `tanggal` | date | YYYY-MM-DD |
| `menu` | text | Nama menu (auto-normalisasi backend) |
| `jumlah` | int | Qty porsi |
| `harga_satuan` | numeric | Optional |
| `total` | numeric | Total Rp; 0/null = backend estimasi otomatis |
| `kanal_penjualan` | text | "Warung"/"kios"/"GrabFood"/dst (auto-normalisasi) |
| `metode_pembayaran` | text | "tunai"/"qris"/"grab"/dst |
| `created_at` | timestamp | Auto |

**Contoh INSERT:**
```sql
INSERT INTO transaksi (id_transaksi, tanggal, menu, jumlah, total, kanal_penjualan, metode_pembayaran)
VALUES ('TRX-20261204-001', '2026-12-04', 'Nasi Ayam Jukut', 3, 48000, 'kios', 'tunai');
```

### Tabel `menu` (opsional, fallback otomatis ke default)
| Kolom | Tipe | Keterangan |
|-------|------|------------|
| `nama_menu` | text | Primary key |
| `harga_normal` | numeric | Harga per porsi |
| `takaran_ayam` | numeric | Kg ayam per porsi (default 1.0) |

**Contoh INSERT:**
```sql
INSERT INTO menu (nama_menu, harga_normal, takaran_ayam)
VALUES ('Nasi Ayam Jukut', 16000, 1.0);
```

---

## API Endpoints

Base URL: `http://localhost:8000` (development)

### 1. **GET `/v1/predict?days=7`**
Prediksi omzet & kebutuhan ayam untuk N hari ke depan (1-30 hari).

**Request:**
```javascript
const response = await fetch('http://localhost:8000/v1/predict?days=7');
const data = await response.json();
```

**Response:**
```json
{
  "data_historis_hari": 15,
  "tanggal_terakhir": "2026-12-03",
  "metode": "regression",
  "mae_omzet": 12500,
  "mae_porsi": 3,
  "prediksi": [
    {
      "tanggal": "2026-12-04",
      "day_of_week": 2,
      "is_weekend": false,
      "prediksi_omzet": 285000,
      "prediksi_porsi": 18,
      "prediksi_kebutuhan_ayam": 18.0
    },
    ...
  ]
}
```

**Komponen React:**
```javascript
// components/PrediksiStok.jsx
import { useState, useEffect } from 'react';

function PrediksiStok() {
  const [prediksi, setPrediksi] = useState(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    fetch('http://localhost:8000/v1/predict?days=7')
      .then(res => res.json())
      .then(data => {
        setPrediksi(data);
        setLoading(false);
      })
      .catch(err => {
        console.error('Prediksi gagal:', err);
        setLoading(false);
      });
  }, []);

  if (loading) return <div>Memuat prediksi...</div>;
  if (!prediksi || prediksi.error) return <div>Data prediksi belum tersedia</div>;

  return (
    <div className="prediksi-container">
      <h3>Prediksi 7 Hari Ke Depan</h3>
      <p>Data historis: {prediksi.data_historis_hari} hari</p>
      <table>
        <thead>
          <tr>
            <th>Tanggal</th>
            <th>Hari</th>
            <th>Omzet (Rp)</th>
            <th>Porsi</th>
            <th>Ayam (kg)</th>
          </tr>
        </thead>
        <tbody>
          {prediksi.prediksi.map(p => (
            <tr key={p.tanggal}>
              <td>{p.tanggal}</td>
              <td>{['Sen', 'Sel', 'Rab', 'Kam', 'Jum', 'Sab', 'Min'][p.day_of_week]}</td>
              <td>Rp {p.prediksi_omzet.toLocaleString()}</td>
              <td>{p.prediksi_porsi}</td>
              <td>{p.prediksi_kebutuhan_ayam} kg</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

export default PrediksiStok;
```

---

### 2. **POST `/v1/reconcile`**
Audit rekonsiliasi stok ayam harian dengan AI objektif.

**Request:**
```javascript
const auditStok = async (tanggal, awal, sisa) => {
  const response = await fetch('http://localhost:8000/v1/reconcile', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      date: tanggal,           // "2026-12-04"
      stok_ayam_awal: awal,    // 20
      stok_ayam_sisa: sisa     // 5
    })
  });
  return await response.json();
};
```

**Response:**
```json
{
  "tanggal": "2026-12-04",
  "stok_ayam_awal": 20,
  "stok_ayam_sisa": 5,
  "ayam_terpakai_aktual": 15,
  "ayam_terjual_sistem": 13.0,
  "selisih_ayam": 2,
  "persentase_selisih": 15.4,
  "jumlah_transaksi": 18,
  "transaksi_tanpa_nominal": 3,
  "ringkasan_ai": "Stok ayam terpakai 15 kg, sistem 13 kg terjual. Selisih 2 kg (15.4%). Cek transaksi yang mungkin belum diinput atau stok ayam rusak/terbuang yang belum dicatat. Ada 3 transaksi tanpa nominal yang perlu dilengkapi."
}
```

**Komponen React:**
```javascript
// components/AuditStok.jsx
import { useState } from 'react';

function AuditStok() {
  const [tanggal, setTanggal] = useState(new Date().toISOString().split('T')[0]);
  const [stokAwal, setStokAwal] = useState(0);
  const [stokSisa, setStokSisa] = useState(0);
  const [hasil, setHasil] = useState(null);
  const [loading, setLoading] = useState(false);

  const handleAudit = async (e) => {
    e.preventDefault();
    setLoading(true);
    try {
      const response = await fetch('http://localhost:8000/v1/reconcile', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          date: tanggal,
          stok_ayam_awal: parseInt(stokAwal),
          stok_ayam_sisa: parseInt(stokSisa)
        })
      });
      const data = await response.json();
      setHasil(data);
    } catch (err) {
      console.error('Audit gagal:', err);
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="audit-container">
      <h3>Audit Stok Ayam Harian</h3>
      <form onSubmit={handleAudit}>
        <label>
          Tanggal:
          <input type="date" value={tanggal} onChange={e => setTanggal(e.target.value)} required />
        </label>
        <label>
          Stok Awal (kg):
          <input type="number" value={stokAwal} onChange={e => setStokAwal(e.target.value)} required />
        </label>
        <label>
          Stok Sisa (kg):
          <input type="number" value={stokSisa} onChange={e => setStokSisa(e.target.value)} required />
        </label>
        <button type="submit" disabled={loading}>
          {loading ? 'Memproses...' : 'Audit Sekarang'}
        </button>
      </form>

      {hasil && (
        <div className={`hasil-audit ${hasil.persentase_selisih > 10 ? 'warning' : 'ok'}`}>
          <h4>Hasil Audit {hasil.tanggal}</h4>
          <div className="metrics">
            <div>
              <strong>Terpakai Aktual:</strong> {hasil.ayam_terpakai_aktual} kg
            </div>
            <div>
              <strong>Terjual Sistem:</strong> {hasil.ayam_terjual_sistem} kg
            </div>
            <div className="selisih">
              <strong>Selisih:</strong> {hasil.selisih_ayam} kg ({hasil.persentase_selisih}%)
            </div>
          </div>
          <div className="ringkasan-ai">
            <p>{hasil.ringkasan_ai}</p>
          </div>
          <div className="detail">
            <small>
              {hasil.jumlah_transaksi} transaksi · 
              {hasil.transaksi_tanpa_nominal > 0 && ` ${hasil.transaksi_tanpa_nominal} tanpa nominal`}
            </small>
          </div>
        </div>
      )}
    </div>
  );
}

export default AuditStok;
```

---

### 3. **Endpoint Lama (sudah ada sebelumnya)**

#### **POST `/v1/insights`**
Ringkasan AI insight penjualan.

```javascript
const getInsights = async (periode = 'latest_day') => {
  const response = await fetch('http://localhost:8000/v1/insights', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ period: periode })
  });
  return await response.json();
};
```

**Periode:** `"latest_day"` | `"previous_day"` | `"last_7_days"` | `"all"`

#### **POST `/v1/ask`**
Tanya-jawab dengan AI tentang data penjualan.

```javascript
const askAI = async (pertanyaan) => {
  const response = await fetch('http://localhost:8000/v1/ask', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ question: pertanyaan })
  });
  return await response.json();
};
```

#### **GET `/v1/facts?period=latest_day`**
Angka mentah Python tanpa AI (untuk grafik).

```javascript
const response = await fetch('http://localhost:8000/v1/facts?period=latest_day');
const facts = await response.json();
// facts.ringkasan, facts.produk, facts.kanal, facts.per_hari
```

---

## CORS & Deployment

Backend sudah dikonfigurasi `CORS_ORIGINS=*` di `.env` untuk development.

**Production:** Ubah ke domain frontend sebenarnya:
```env
CORS_ORIGINS=https://kasir-buningsih.vercel.app
```

---

## Menjalankan Backend

```bash
cd ai-service
pip install -r requirements.txt
uvicorn app.main:app --reload --port 8000
```

API docs otomatis: http://localhost:8000/docs

---

## Testing

```bash
cd ai-service
pytest  # 39 tests (28 lama + 11 baru), 100% pass
```

---

## Troubleshooting

1. **Prediksi error "Tidak ada data historis":**
   - Pastikan tabel `transaksi` ada data dengan kolom `tanggal` valid (bukan NULL).
   - Minimal 1 hari data untuk fallback, 7+ hari untuk model ML.

2. **Reconcile selisih tinggi:**
   - Cek transaksi tanggal tersebut apakah lengkap di Supabase.
   - Periksa `transaksi_tanpa_nominal` → input manual ke form kasir.

3. **Menu harga salah:**
   - Isi tabel `menu` di Supabase dengan nama menu ternormalisasi (tanpa spasi ganda/plus).
   - Backend fallback ke harga default jika tabel kosong.

4. **CORS error dari browser:**
   - Pastikan backend jalan di `http://localhost:8000`.
   - Periksa `.env` → `CORS_ORIGINS=*` untuk dev.

---

## Kontak Tim

- **Backend AI:** [nama_kamu] – integrasi Supabase, ML, audit
- **Frontend React:** Tim Full-Stack – UI kasir, dashboard

**Terakhir diupdate:** 2026-12-04
