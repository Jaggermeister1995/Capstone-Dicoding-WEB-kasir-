"""Mesin analitik deterministik. SEMUA angka dihitung di sini (pandas), bukan oleh LLM.

LLM hanya menerima hasilnya (`facts`) lalu menulis penjelasan. Dengan begitu angka laporan
selalu bisa dicocokkan dengan data, dan sistem tetap bisa menjawab walau LLM sedang mati.
"""
from __future__ import annotations

import hashlib
import json
import re
from typing import Any

import pandas as pd

from .config import Settings
from .formatting import money, pct, pcts, tanggal
from .schemas import Period, Transaction

KANAL = ("kios", "online", "unknown")
_ALIAS_METODE = {"": "unknown", "belum tercatat": "unknown", "-": "unknown", "cash": "tunai"}


class NoDataError(ValueError):
    pass


def normalize_method(m: str | None) -> str:
    v = (m or "").strip().lower()
    return _ALIAS_METODE.get(v, v)


# ------------------------------------------------------------------ frame
def to_frame(txs: list[Transaction], channel_map: dict[str, str]) -> pd.DataFrame:
    if not txs:
        raise NoDataError("Belum ada data transaksi untuk dianalisis.")
    rows = []
    for t in txs:
        method = normalize_method(t.payment_method)
        channel = (t.channel or channel_map.get(method, "unknown")).lower()
        rows.append(dict(
            id=t.transaction_id, order_id=t.order_id or t.transaction_id, date=t.date, session=t.session,
            product=t.product.strip() or "Menu Tidak Tercatat",
            qty=int(t.qty), amount=int(t.amount or 0), method=method,
            channel=channel if channel in KANAL else "unknown", note=t.note or "",
        ))
    df = pd.DataFrame(rows)
    df["has_amount"] = df["amount"] > 0

    # --- kunci & urutan hari: pakai tanggal jika SEMUA baris punya tanggal, kalau tidak pakai nomor halaman
    df.attrs["dates_valid"] = bool(df["date"].notna().all())
    if df.attrs["dates_valid"]:
        df["day_key"] = df["date"].map(lambda d: d.isoformat())
        df["day_label"] = df["date"].map(tanggal)
        df["day_order"] = df["date"].map(lambda d: d.toordinal())
    else:
        sess = df["session"].fillna("Sesi 1")
        df["day_key"], df["day_label"] = sess, sess
        df["day_order"] = sess.map(lambda s: int((re.findall(r"\d+", s) or [0])[0]))

    # --- estimasi nominal untuk transaksi tanpa nominal: porsi x harga tipikal (median) menu itu
    priced = df[df.has_amount]
    unit = priced["amount"] / priced["qty"]
    ref = unit.groupby(priced["product"]).median()
    overall = float(unit.median()) if len(unit) else 0.0
    df["ref_unit"] = df["product"].map(ref).fillna(overall)
    df["est_amount"] = df["amount"].where(df.has_amount, (df["qty"] * df["ref_unit"]).round())

    # --- tandai baris yang perlu dicek manual (catatan 'cek'/'perlu' atau harga janggal vs median menu)
    n_priced = priced.groupby("product").size()
    ratio = (df["amount"] / df["qty"]) / df["ref_unit"].where(df["ref_unit"] > 0)
    outlier = df.has_amount & df["product"].map(n_priced).fillna(0).ge(5) & ((ratio < 0.6) | (ratio > 1.6))
    df["needs_review"] = df["note"].str.contains(r"cek|perlu", case=False, regex=True) | outlier
    return df


# ------------------------------------------------------------------ periode
def resolve_period(df: pd.DataFrame, period: Period) -> tuple[pd.DataFrame, str, list[str]]:
    days = df.drop_duplicates("day_key").sort_values("day_order")[["day_key", "day_label"]].values.tolist()
    caveats: list[str] = []
    if not df.attrs["dates_valid"]:
        caveats.append(
            "Tanggal pada catatan belum valid, jadi urutan hari memakai nomor halaman. "
            "Isi tanggal asli (data/page_dates.json atau field `date` dari aplikasi utama) agar "
            "'hari ini' dan 'minggu ini' akurat."
        )

    def one(idx: int, prefix: str):
        key, label = days[idx]
        return df[df.day_key == key], f"{prefix}: {label}"

    if period == "latest_day":
        sel, label = one(-1, "Hari terakhir")
    elif period == "previous_day":
        if len(days) >= 2:
            sel, label = one(-2, "Hari sebelumnya")
        else:
            sel, label = one(-1, "Hari terakhir")
            caveats.append("Belum ada hari sebelumnya; yang ditampilkan adalah hari terakhir.")
    elif period == "last_7_days" and df.attrs["dates_valid"]:
        cutoff = df["day_order"].max() - 6
        sel = df[df.day_order >= cutoff]
        label = f"7 hari terakhir ({sel.day_label.iloc[0]} s.d. {tanggal(df['date'].max())})"
    else:
        sel = df
        label = f"Seluruh catatan ({len(days)} hari)"
        if period == "last_7_days":
            caveats.append("'7 hari terakhir' belum bisa dihitung tanpa tanggal valid; seluruh catatan dipakai.")
    return sel, label, caveats


# ------------------------------------------------------------------ agregasi
def _agg(g: pd.DataFrame) -> dict[str, Any]:
    order_has_amount = g.groupby("order_id").has_amount.any()
    trx = int(g.order_id.nunique())
    return {
        "transaksi": trx,
        "porsi": int(g.qty.sum()),
        "pendapatan_tercatat": money(g.amount.sum()),
        "pendapatan_estimasi_total": money(g.est_amount.sum()),
        "transaksi_dengan_nominal_pct": pct(int(order_has_amount.sum()), trx),
    }


def _top_product(g: pd.DataFrame) -> str | None:
    return None if g.empty else g.groupby("product").qty.sum().sort_values(ascending=False).index[0]


def _products(sel: pd.DataFrame) -> list[dict]:
    total = int(sel.qty.sum())
    out = []
    for name, g in sel.groupby("product"):
        priced = g[g.has_amount]
        u = priced["amount"] / priced["qty"]
        row = {"produk": name, **_agg(g), "porsi_pct": pct(int(g.qty.sum()), total)}
        row["harga_per_porsi_tipikal"] = money(u.median()) if len(u) else None
        if len(u):
            row["harga_min"], row["harga_maks"] = money(u.min()), money(u.max())
        out.append(row)
    out.sort(key=lambda r: (-r["porsi"], r["produk"]))
    for i, r in enumerate(out, 1):
        r["peringkat"] = i
    return out


def _channels(sel: pd.DataFrame) -> list[dict]:
    tp, tt = int(sel.qty.sum()), int(sel.order_id.nunique())
    out = []
    for ch in KANAL:
        g = sel[sel.channel == ch]
        out.append({"kanal": ch, **_agg(g), "porsi_pct": pct(int(g.qty.sum()), tp),
                    "transaksi_pct": pct(g.order_id.nunique(), tt), "produk_teratas": _top_product(g)})
    return out


def _payments(sel: pd.DataFrame) -> list[dict]:
    tt = int(sel.order_id.nunique())
    out = [{"metode": m, **_agg(g), "transaksi_pct": pct(g.order_id.nunique(), tt)} for m, g in sel.groupby("method")]
    return sorted(out, key=lambda r: -r["transaksi"])


def _day_stats(df: pd.DataFrame) -> list[dict]:
    rows = []
    for (_, label), g in df.sort_values("day_order").groupby(["day_order", "day_label"], sort=False):
        rows.append({"hari": label, **_agg(g)})
    return rows


def _change(new: float, old: float) -> float | None:
    return round(100.0 * (new - old) / old, 1) if old else None


def _quality(sel: pd.DataFrame, df_all: pd.DataFrame) -> dict:
    tt = int(sel.order_id.nunique())
    no_amt, no_pay = sel[~sel.has_amount], sel[sel.method == "unknown"]
    no_amount_orders = int(no_amt.order_id.nunique())
    no_payment_orders = int(no_pay.order_id.nunique())
    review_orders = sel.loc[sel.needs_review, "order_id"].nunique()
    spread = []
    priced = df_all[df_all.has_amount]
    for name, g in priced.groupby("product"):
        u = g["amount"] / g["qty"]
        if len(u) >= 3 and u.min() > 0 and u.max() / u.min() >= 1.5:
            spread.append({"produk": name, "harga_min": money(u.min()),
                           "harga_tipikal": money(u.median()), "harga_maks": money(u.max())})
    return {
        "transaksi_tanpa_nominal": {"jumlah": no_amount_orders, "pct": pct(no_amount_orders, tt), "porsi": int(no_amt.qty.sum())},
        "transaksi_tanpa_metode_bayar": {"jumlah": no_payment_orders, "pct": pct(no_payment_orders, tt)},
        "transaksi_perlu_dicek": {"jumlah": int(review_orders), "id": sel[sel.needs_review].order_id.drop_duplicates().head(10).tolist()},
        "harga_tidak_konsisten": spread,
        "menu_tidak_tercatat": int((sel["product"] == "Menu Tidak Tercatat").sum()),
        "tanggal_valid": bool(df_all.attrs["dates_valid"]),
    }


def _alerts(f: dict) -> list[dict]:
    """Peringatan berbasis aturan: ditulis Python, bukan LLM, jadi konsisten dan bisa diaudit."""
    out, q, t = [], f["kualitas_data"], f["ringkasan"]
    na = q["transaksi_tanpa_nominal"]
    if na["pct"] >= 15:
        out.append({"kode": "NOMINAL_KOSONG", "tingkat": "tinggi", "teks":
            f"{pcts(na['pct'])} transaksi ({na['jumlah']} dari {t['transaksi']}) tidak punya nominal (umumnya QRIS/Grab). "
            f"Pendapatan tercatat {t['pendapatan_tercatat']['teks']} lebih rendah dari estimasi "
            f"{t['pendapatan_estimasi_total']['teks']}."})
    npay = q["transaksi_tanpa_metode_bayar"]
    if npay["jumlah"] and npay["pct"] >= 5:
        out.append({"kode": "METODE_KOSONG", "tingkat": "sedang", "teks":
            f"{npay['jumlah']} transaksi ({pcts(npay['pct'])}) belum ada metode pembayarannya, "
            "sehingga perbandingan kios vs online kurang akurat."})
    for s in q["harga_tidak_konsisten"][:2]:
        out.append({"kode": "HARGA_BERVARIASI", "tingkat": "sedang", "teks":
            f"Harga {s['produk']} tercatat bervariasi {s['harga_min']['teks']}–{s['harga_maks']['teks']} "
            f"(tipikal {s['harga_tipikal']['teks']}). Catat varian/ukuran menu terpisah agar analisis harga akurat."})
    if q["transaksi_perlu_dicek"]["jumlah"]:
        out.append({"kode": "PERLU_DICEK", "tingkat": "sedang", "teks":
            f"{q['transaksi_perlu_dicek']['jumlah']} transaksi ditandai perlu dicek ulang dengan buku asli "
            "(tulisan sulit terbaca atau harga janggal)."})
    prods = f["produk"]
    if prods and prods[0]["porsi_pct"] >= 60:
        out.append({"kode": "MENU_DOMINAN", "tingkat": "rendah", "teks":
            f"{prods[0]['produk']} menyumbang {pcts(prods[0]['porsi_pct'])} porsi terjual; penjualan sangat bergantung pada satu menu."})
    if not q["tanggal_valid"]:
        out.append({"kode": "TANGGAL_TIDAK_VALID", "tingkat": "sedang", "teks":
            "Tanggal catatan belum valid, jadi tren harian dan perbandingan mingguan memakai nomor halaman."})
    return out


def _gaps(f: dict, df_all: pd.DataFrame) -> list[str]:
    gaps = ["Biaya bahan/HPP tidak ada di data, jadi laba dan margin tidak bisa dihitung.",
            "Tidak ada jam transaksi, jadi jam ramai tidak bisa dianalisis."]
    if not f["kualitas_data"]["tanggal_valid"]:
        gaps.append("Tanggal valid belum ada, jadi 'hari ini', 'minggu ini', dan tren belum akurat.")
    if (df_all.channel == "online").any():
        gaps.append("Pendapatan online (Grab) belum dipotong komisi platform, dan nominalnya sering tidak ditulis.")
    return gaps


# ------------------------------------------------------------------ fakta
def build_facts(txs: list[Transaction], period: Period, settings: Settings) -> dict:
    df = to_frame(txs, settings.channel_map)
    sel, label, caveats = resolve_period(df, period)
    tt, tp = int(sel.order_id.nunique()), int(sel.qty.sum())

    days_all = _day_stats(df)
    days_sel = _day_stats(sel)
    banding = None
    if len(days_all) >= 2:  # bandingkan hari terakhir pada periode dengan hari tepat sebelumnya
        last_label = days_sel[-1]["hari"]
        idx = next(i for i, d in enumerate(days_all) if d["hari"] == last_label)
        if idx > 0:
            a, b = days_all[idx], days_all[idx - 1]
            banding = {
                "hari": a["hari"], "hari_pembanding": b["hari"],
                "porsi": a["porsi"], "porsi_pembanding": b["porsi"],
                "perubahan_porsi_pct": _change(a["porsi"], b["porsi"]),
                "pendapatan_estimasi": a["pendapatan_estimasi_total"], "pendapatan_estimasi_pembanding": b["pendapatan_estimasi_total"],
                "perubahan_pendapatan_estimasi_pct": _change(a["pendapatan_estimasi_total"]["rp"], b["pendapatan_estimasi_total"]["rp"]),
            }

    ringkasan = {
        **_agg(sel),
        "rata_porsi_per_transaksi": round(tp / tt, 2) if tt else 0,
        "transaksi_borongan_3_porsi_ke_atas_pct": pct(int(sel.groupby("order_id").qty.sum().ge(3).sum()), tt),
        "jumlah_hari": len(days_sel),
    }
    facts = {
        "meta": {
            "usaha": settings.business_name, "periode": label, "jumlah_hari_dalam_periode": len(days_sel),
            "jumlah_hari_seluruh_catatan": len(days_all), "catatan_periode": caveats,
            "cara_baca": "'tercatat' = nominal yang tertulis di buku. 'estimasi' = tercatat + perkiraan "
                         "(porsi x harga tipikal menu) untuk transaksi tanpa nominal.",
        },
        "ringkasan": ringkasan,
        "produk": _products(sel),
        "kanal": _channels(sel),
        "metode_bayar": _payments(sel),
        "per_hari": days_sel,
        "perbandingan_hari_sebelumnya": banding,
        "kualitas_data": _quality(sel, df),
    }
    facts["peringatan"] = _alerts(facts)
    facts["keterbatasan_data"] = _gaps(facts, df)
    return facts


def facts_hash(facts: dict, version: str) -> str:
    return hashlib.sha256((version + json.dumps(facts, sort_keys=True, default=str)).encode()).hexdigest()[:16]


SECTIONS_BY_INTENT = {
    "top_products": ["produk"], "product_detail": ["produk"],
    "channel_comparison": ["kanal", "metode_bayar"], "payment_breakdown": ["metode_bayar", "kanal"],
    "overview": ["produk", "kanal", "per_hari", "perbandingan_hari_sebelumnya"],
    "trend": ["per_hari", "perbandingan_hari_sebelumnya", "produk"],
    "data_quality": ["kualitas_data", "peringatan"],
    "recommendation": ["produk", "kanal", "metode_bayar", "kualitas_data", "peringatan", "perbandingan_hari_sebelumnya"],
    "profit_or_cost": [], "other": ["produk", "kanal"],
}


def facts_for_intent(facts: dict, intent: str) -> dict:
    """Kirim ke LLM hanya bagian yang relevan: prompt lebih kecil, jawaban lebih fokus."""
    keep = ["meta", "ringkasan", "keterbatasan_data"] + SECTIONS_BY_INTENT.get(intent, [])
    return {k: facts[k] for k in keep if k in facts}
