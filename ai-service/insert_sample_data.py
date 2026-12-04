"""Insert data contoh dari ringkasan_dashboard_bu_ningsih.json ke Supabase."""
import json
import httpx
from datetime import date, timedelta

SUPABASE_URL = "https://ziksaczqcpmlsgjkhexe.supabase.co"
SUPABASE_KEY = "sb_publishable_Mdbbw8vBaKASXxQ3sz_nCw_7bZoa4cd"

# Baca JSON
with open("../ref/ringkasan_dashboard_bu_ningsih.json") as f:
    data = json.load(f)

# Generate transaksi dari produk_terlaris
# Spread 126 porsi dari 83 transaksi selama 7 hari terakhir
base_date = date(2026, 12, 4) - timedelta(days=7)
transactions = []
trx_id = 1

for prod in data["produk_terlaris"]:
    menu = prod["nama_menu"]
    total_terjual = prod["total_terjual"]
    total_omzet = prod["total_omzet"]
    harga_satuan = round(total_omzet / total_terjual)

    # Spread porsi ke beberapa transaksi
    remaining = total_terjual
    while remaining > 0:
        qty = min(remaining, 3)  # 1-3 porsi per transaksi
        day_offset = trx_id % 7
        tanggal = base_date + timedelta(days=day_offset)

        # Random kanal: 84% warung, 16% online
        kanal = "kios" if trx_id % 6 != 0 else "online"
        metode = "tunai" if kanal == "kios" else "grab"

        transactions.append({
            "id_transaksi": f"TRX-{tanggal.isoformat()}-{trx_id:03d}",
            "tanggal": tanggal.isoformat(),
            "menu": menu,
            "jumlah": qty,
            "harga_satuan": harga_satuan,
            "total": qty * harga_satuan,
            "kanal_penjualan": kanal,
            "metode_pembayaran": metode,
        })

        remaining -= qty
        trx_id += 1

print(f"Generated {len(transactions)} transactions")

# Insert ke Supabase
client = httpx.Client()
headers = {
    "apikey": SUPABASE_KEY,
    "Authorization": f"Bearer {SUPABASE_KEY}",
    "Content-Type": "application/json",
    "Prefer": "return=minimal"
}

# Batch insert (500 per batch)
batch_size = 500
for i in range(0, len(transactions), batch_size):
    batch = transactions[i:i+batch_size]
    resp = client.post(
        f"{SUPABASE_URL}/rest/v1/transaksi",
        headers=headers,
        json=batch,
        timeout=30.0
    )
    if resp.status_code not in (200, 201):
        print(f"Error batch {i}: {resp.status_code} {resp.text}")
    else:
        print(f"Inserted batch {i//batch_size + 1}: {len(batch)} rows")

# Insert menu reference
menu_data = [
    {"nama_menu": "Nasi Ayam Jukut", "harga_normal": 20000, "takaran_ayam": 1.0},
    {"nama_menu": "Nasi Ayam", "harga_normal": 17000, "takaran_ayam": 1.0},
    {"nama_menu": "Ayam Jukut", "harga_normal": 13000, "takaran_ayam": 1.0},
    {"nama_menu": "Ayam", "harga_normal": 13000, "takaran_ayam": 1.0},
    {"nama_menu": "Nasi", "harga_normal": 5000, "takaran_ayam": 0.0},
]

resp = client.post(
    f"{SUPABASE_URL}/rest/v1/menu",
    headers=headers,
    json=menu_data,
    timeout=10.0
)
if resp.status_code not in (200, 201, 409):
    print(f"Menu insert error: {resp.status_code} {resp.text}")
else:
    print(f"Menu inserted: {len(menu_data)} items")

print("Done!")
