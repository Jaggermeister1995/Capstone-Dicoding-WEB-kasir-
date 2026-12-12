"""AI audit rekonsiliasi bahan baku ayam dengan batasan etika."""
from __future__ import annotations

import logging
from datetime import date

from .schemas import Transaction
from .llm.client import LLMClient

logger = logging.getLogger(__name__)


def calculate_reconciliation(
    txs: list[Transaction],
    target_date: date,
    stok_awal: int,
    stok_sisa: int,
    menu_dict: dict[str, dict],
) -> dict:
    """Hitung rekonsiliasi stok ayam deterministik."""
    # Filter transaksi tanggal target
    txs_day = [t for t in txs if t.date == target_date]

    ayam_terpakai_aktual = stok_awal - stok_sisa

    # Hitung ayam terjual sistem
    ayam_terjual_sistem = 0.0
    for t in txs_day:
        takaran = menu_dict.get(t.product, {}).get("takaran_ayam", 1.0)
        ayam_terjual_sistem += t.qty * takaran

    ayam_terjual_sistem = round(ayam_terjual_sistem, 1)
    selisih = ayam_terpakai_aktual - ayam_terjual_sistem
    pct_selisih = round(100 * selisih / ayam_terjual_sistem, 1) if ayam_terjual_sistem > 0 else None

    # Hitung transaksi Rp0
    trx_rp0 = len({t.order_id or t.transaction_id for t in txs_day if not t.amount or t.amount == 0})
    order_count = len({t.order_id or t.transaction_id for t in txs_day})

    return {
        "tanggal": target_date.isoformat(),
        "stok_ayam_awal": stok_awal,
        "stok_ayam_sisa": stok_sisa,
        "ayam_terpakai_aktual": ayam_terpakai_aktual,
        "ayam_terjual_sistem": ayam_terjual_sistem,
        "selisih_ayam": selisih,
        "persentase_selisih": pct_selisih,
        "jumlah_transaksi": order_count,
        "transaksi_tanpa_nominal": trx_rp0,
    }


AUDIT_SYSTEM_PROMPT = """Kamu adalah asisten audit stok bahan baku UMKM yang objektif dan etis.

TUGAS: Buat ringkasan audit stok ayam berdasarkan fakta perhitungan deterministik.

BATASAN ETIKA:
- DILARANG menuduh karyawan berbuat curang, mencuri, atau menyalahgunakan bahan.
- Gunakan bahasa netral yang menyarankan pengecekan ulang pencatatan stok atau transaksi yang belum terinput.
- Fokus pada proses dan sistem, bukan pada individu.

FORMAT OUTPUT:
- 2-3 kalimat ringkasan objektif
- Jika ada selisih signifikan (>5%), sarankan cek pencatatan transaksi yang mungkin belum terinput atau stok yang belum dicatat
- Jika transaksi Rp0 banyak, sebutkan bahwa nominal belum dicatat lengkap

CONTOH BAIK:
"Stok ayam terpakai 15 kg, sistem mencatat 13 kg terjual. Selisih 2 kg (15%) mungkin karena transaksi yang belum diinput atau ayam rusak/terbuang yang belum dicatat. Cek kembali buku catatan manual hari ini."

CONTOH BURUK (JANGAN TIRU):
"Ada selisih 2 kg yang mencurigakan. Kemungkinan ada kecurangan karyawan atau pencurian bahan baku."
"""


async def generate_audit_summary(calc: dict, llm: LLMClient, settings) -> str:
    """Generate ringkasan audit dengan LLM + guardrail etika."""
    if not settings.llm_enabled:
        return _fallback_summary(calc)

    facts = f"""Tanggal: {calc['tanggal']}
Stok ayam awal: {calc['stok_ayam_awal']} kg
Stok ayam sisa: {calc['stok_ayam_sisa']} kg
Ayam terpakai aktual: {calc['ayam_terpakai_aktual']} kg
Ayam terjual sistem: {calc['ayam_terjual_sistem']} kg
Selisih: {calc['selisih_ayam']} kg ({calc.get('persentase_selisih', 0)}%)
Jumlah transaksi: {calc['jumlah_transaksi']}
Transaksi tanpa nominal: {calc['transaksi_tanpa_nominal']}
"""

    try:
        messages = [
            {"role": "system", "content": AUDIT_SYSTEM_PROMPT},
            {"role": "user", "content": f"Buat ringkasan audit stok berdasarkan data:\n\n{facts}"}
        ]
        resp = await llm.complete(messages, max_tokens=300, temperature=0.3)
        summary = resp.get("content", "").strip()

        # Guardrail etika: cek kata-kata terlarang
        forbidden = ["curang", "curi", "mencuri", "kecurangan", "dicurangi", "menyalahgunakan", "korupsi"]
        if any(word in summary.lower() for word in forbidden):
            logger.warning("LLM generated unethical language, using fallback")
            return _fallback_summary(calc)

        return summary or _fallback_summary(calc)
    except Exception as e:
        logger.error(f"LLM audit failed: {e}")
        return _fallback_summary(calc)


def _fallback_summary(calc: dict) -> str:
    """Rule-based summary fallback."""
    selisih = calc["selisih_ayam"]
    pct = calc.get("persentase_selisih", 0) or 0

    if abs(selisih) <= 0.5:
        return f"Stok ayam tanggal {calc['tanggal']} cocok: terpakai {calc['ayam_terpakai_aktual']} kg, sistem {calc['ayam_terjual_sistem']} kg. Pencatatan akurat."

    if pct > 5:
        saran = "Cek transaksi yang mungkin belum diinput atau stok ayam rusak/terbuang yang belum dicatat."
        if calc["transaksi_tanpa_nominal"] > 0:
            saran += f" Ada {calc['transaksi_tanpa_nominal']} transaksi tanpa nominal yang perlu dilengkapi."
        return f"Stok ayam terpakai {calc['ayam_terpakai_aktual']} kg, sistem {calc['ayam_terjual_sistem']} kg. Selisih {selisih} kg ({pct}%). {saran}"

    return f"Stok ayam terpakai {calc['ayam_terpakai_aktual']} kg, sistem {calc['ayam_terjual_sistem']} kg. Selisih kecil {selisih} kg, masih dalam batas wajar."
