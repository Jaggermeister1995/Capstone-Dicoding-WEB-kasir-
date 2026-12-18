"""Jalur tanpa AI: ringkasan & jawaban berbasis aturan dari `facts`.

Dipakai saat internet putus, kunci API kosong, kuota habis, atau output LLM gagal diverifikasi.
Hasilnya lebih kaku, tetapi angkanya sama persis dan pemilik usaha tidak pernah melihat layar kosong.
"""
from __future__ import annotations

import re

from .formatting import pcts
from .schemas import InsightContent, Period, RouterOutput

_PRIO = {"tinggi": 0, "sedang": 1, "rendah": 2}

_REC_BY_CODE = {
    "NOMINAL_KOSONG": ("Catat nominal QRIS dan Grab", "Tulis nominal untuk setiap pesanan QRIS/Grab, bukan hanya jumlah porsi, supaya pendapatan sebenarnya terlihat.", "tinggi"),
    "METODE_KOSONG": ("Selalu isi cara bayar", "Isi metode bayar di setiap baris agar perbandingan kios dan online akurat.", "sedang"),
    "HARGA_BERVARIASI": ("Pisahkan varian menu dan harga", "Beri nama berbeda untuk tiap varian/ukuran (mis. dada, paha, porsi besar) agar harga per menu konsisten.", "sedang"),
    "TANGGAL_TIDAK_VALID": ("Tulis tanggal di setiap halaman", "Tanggal yang jelas membuat perbandingan hari dan minggu bisa dihitung.", "sedang"),
    "PERLU_DICEK": ("Cek ulang transaksi bertanda", "Cocokkan transaksi yang ditandai dengan buku asli sebelum dipakai untuk keputusan.", "rendah"),
    "MENU_DOMINAN": ("Jaga stok menu andalan", "Menu terlaris menyumbang sebagian besar penjualan; pastikan bahan selalu cukup dan coba promosi menu kedua.", "rendah"),
}


def rules_insight(facts: dict) -> InsightContent:
    m, r, prods, kanal = facts["meta"], facts["ringkasan"], facts["produk"], {k["kanal"]: k for k in facts["kanal"]}
    summary = (f"{m['periode']}: {r['transaksi']} transaksi dengan {r['porsi']} porsi terjual. "
               f"Pendapatan tercatat {r['pendapatan_tercatat']['teks']}; bila transaksi tanpa nominal diperkirakan, "
               f"totalnya sekitar {r['pendapatan_estimasi_total']['teks']}.")
    b = facts.get("perbandingan_hari_sebelumnya")
    if b and b["perubahan_porsi_pct"] is not None:
        arah = "naik" if b["perubahan_porsi_pct"] >= 0 else "turun"
        summary += f" Dibanding {b['hari_pembanding']}, jumlah porsi {arah} {pcts(abs(b['perubahan_porsi_pct']))}."

    top = prods[0]
    pts = [f"{p['produk']}: {p['porsi']} porsi ({pcts(p['porsi_pct'])})" for p in prods[1:3]]
    if top.get("harga_per_porsi_tipikal"):
        pts.append(f"Harga tipikal {top['produk']} {top['harga_per_porsi_tipikal']['teks']} per porsi.")
    product = {"headline": f"{top['produk']} paling laris dengan {top['porsi']} porsi ({pcts(top['porsi_pct'])} dari seluruh porsi).",
               "points": pts}

    k, o, u = kanal["kios"], kanal["online"], kanal["unknown"]
    cpts = []
    if o["produk_teratas"]:
        cpts.append(f"Menu terlaris online: {o['produk_teratas']}.")
    if k["produk_teratas"]:
        cpts.append(f"Menu terlaris kios: {k['produk_teratas']}.")
    if u["transaksi"]:
        cpts.append(f"{u['transaksi']} transaksi ({u['porsi']} porsi) belum jelas kanalnya karena cara bayar kosong.")
    channel = {"headline": f"Kios {k['porsi']} porsi ({pcts(k['porsi_pct'])}) dan online {o['porsi']} porsi ({pcts(o['porsi_pct'])}).",
               "points": cpts}

    recs = []
    for a in facts["peringatan"]:
        if a["kode"] in _REC_BY_CODE:
            t, d, p = _REC_BY_CODE[a["kode"]]
            recs.append({"title": t, "detail": d, "priority": p})
    if not recs:
        recs = [{"title": "Pertahankan pencatatan rutin", "detail": "Data sudah cukup lengkap; lanjutkan mencatat nominal dan cara bayar setiap transaksi.", "priority": "rendah"}]
    recs.sort(key=lambda x: _PRIO[x["priority"]])
    return InsightContent(summary=summary, product_insight=product, channel_analysis=channel, recommendations=recs[:4])


# ---------------------------------------------------------------- router kata kunci
_PERIOD_RULES: list[tuple[Period, str]] = [
    ("previous_day", r"kemarin"),
    ("last_7_days", r"minggu|pekan|7 hari|tujuh hari"),
    ("latest_day", r"hari ini|tadi|barusan|hari terakhir"),
    ("all", r"semua|keseluruhan|selama ini|bulan"),
]
_INTENT_RULES = [
    ("current_catalog", r"(?:menu|produk|paket).*(?:baru|terbaru|ditambahkan|tersedia|daftar|apa saja|harga|stok|paket|komposisi|isi)|(?:harga|stok|persediaan|sisa).*(?:menu|produk|\w+)|(?:stok|persediaan|sisa).*(?:habis|kosong|tersisa|ada)|(?:paket|komposisi|bahan baku).*(?:isi|bahan|terdiri|apa saja|tersedia)|(?:daftar|semua|menu apa saja|produk apa saja|paket apa saja)"),
    ("profit_or_cost", r"untung|laba|rugi|margin|modal|hpp|biaya"),
    ("channel_comparison", r"kios|online|grab|kanal|saluran|offline"),
    ("payment_breakdown", r"qris|tunai|cash|bayar|pembayaran"),
    ("recommendation", r"saran|rekomendasi|sebaiknya|strategi|tingkatkan|naikkan|perlu diperhatikan|diperhatikan|waspada|masalah|harus (saya )?(lakukan|ubah)"),
    ("data_quality", r"akurat|lengkap|salah|kosong|valid|catatan"),
    ("trend", r"tren|naik|turun|perkembangan|dibanding|banding"),
    ("top_products", r"terlaris|paling (banyak|laku|laris)|laris|best ?seller|produk|menu"),
    ("overview", r"kondisi|bagaimana|gimana|ringkas|penjualan|laporan"),
]


def rule_route(question: str) -> RouterOutput | None:
    """None = tidak ada kata kunci yang cocok -> serahkan ke LLM router."""
    q = question.lower()
    intent = next((i for i, rx in _INTENT_RULES if re.search(rx, q)), None)
    if intent is None:
        return None
    period = next((p for p, rx in _PERIOD_RULES if re.search(rx, q)), None)
    return RouterOutput(intent=intent, period=period)


# ---------------------------------------------------------------- jawaban aturan
def _find_product(facts: dict, question: str, hint: str | None):
    q = f"{question} {hint or ''}".lower()
    cands = [p for p in facts["produk"] if p["produk"].lower() in q]
    return max(cands, key=lambda p: len(p["produk"])) if cands else None


def rules_answer(intent: str, facts: dict, question: str, product_hint: str | None = None) -> tuple[str, list[str]]:
    ans, follow = _rules_answer(intent, facts, question, product_hint)
    if intent in ("overview", "trend", "top_products", "other") and facts["meta"]["catatan_periode"]:
        ans += " (Catatan: tanggal pada data belum valid, jadi 'hari' dan 'minggu' dihitung dari nomor halaman/seluruh catatan.)"
    return ans, follow


def _rules_answer(intent: str, facts: dict, question: str, product_hint: str | None = None) -> tuple[str, list[str]]:
    r, prods = facts["ringkasan"], facts["produk"]
    periode = facts["meta"]["periode"]
    kanal = {k["kanal"]: k for k in facts["kanal"]}
    follow = ["Bagaimana perbandingan kios dan online?", "Apa yang perlu diperhatikan dari laporan?"]

    if intent in ("top_products", "product_detail"):
        p = _find_product(facts, question, product_hint) if intent == "product_detail" else None
        if p:
            ans = (f"{p['produk']} ({periode}): {p['transaksi']} transaksi, {p['porsi']} porsi ({pcts(p['porsi_pct'])} dari seluruh porsi), "
                   f"pendapatan tercatat {p['pendapatan_tercatat']['teks']}.")
        else:
            top = ", ".join(f"{x['produk']} ({x['porsi']} porsi)" for x in prods[:3])
            ans = f"Produk terlaris ({periode}): {top}."
        return ans, follow
    if intent == "channel_comparison":
        k, o, u = kanal["kios"], kanal["online"], kanal["unknown"]
        ans = (f"{periode}: kios {k['transaksi']} transaksi/{k['porsi']} porsi ({pcts(k['porsi_pct'])}), "
               f"online {o['transaksi']} transaksi/{o['porsi']} porsi ({pcts(o['porsi_pct'])}).")
        if u["transaksi"]:
            ans += f" Ada {u['transaksi']} transaksi ({u['porsi']} porsi) yang kanalnya belum jelas."
        return ans, ["Apa produk terlaris di online?", "Bagaimana kondisi penjualan hari terakhir?"]
    if intent == "payment_breakdown":
        parts = ", ".join(f"{p['metode']} {p['transaksi']} transaksi ({pcts(p['transaksi_pct'])})" for p in facts["metode_bayar"])
        return f"Cara bayar ({periode}): {parts}.", ["Berapa perbandingan penjualan kios dan online?"]
    if intent in ("overview", "trend", "other"):
        ans = (f"{periode}: {r['transaksi']} transaksi, {r['porsi']} porsi. Pendapatan tercatat {r['pendapatan_tercatat']['teks']}, "
               f"estimasi total sekitar {r['pendapatan_estimasi_total']['teks']}.")
        b = facts.get("perbandingan_hari_sebelumnya")
        if b and b["perubahan_porsi_pct"] is not None:
            arah = "naik" if b["perubahan_porsi_pct"] >= 0 else "turun"
            ans += f" Dibanding {b['hari_pembanding']}, porsi {arah} {pcts(abs(b['perubahan_porsi_pct']))}."
        return ans, ["Apa produk terlaris?", "Apa yang perlu diperhatikan dari laporan?"]
    if intent == "profit_or_cost":
        return ("Laba belum bisa dihitung karena data belum memuat biaya bahan atau modal. "
                f"Yang bisa dilihat: pendapatan tercatat {r['pendapatan_tercatat']['teks']}, estimasi total sekitar "
                f"{r['pendapatan_estimasi_total']['teks']}. Catat belanja bahan per hari agar laba bisa dihitung."), \
               ["Apa produk terlaris?", "Berapa perbandingan penjualan kios dan online?"]
    # data_quality / recommendation
    warns = [a["teks"] for a in facts["peringatan"]][:3]
    ans = "Yang perlu diperhatikan: " + " ".join(f"({i}) {w}" for i, w in enumerate(warns, 1)) if warns \
        else "Data sudah cukup rapi; tidak ada peringatan penting."
    return ans, ["Apa produk terlaris?", "Bagaimana kondisi penjualan?"]
