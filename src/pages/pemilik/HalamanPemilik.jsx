import { lazy, Suspense, useEffect, useState } from "react";
import DashboardLayout from "../../layouts/DashboardLayout.jsx";
import HalamanKaryawanPemilik from "./HalamanKaryawanPemilik.jsx";
import HalamanProduk from "./HalamanProduk.jsx";
import HalamanRingkasan from "./HalamanRingkasan.jsx";
import HalamanRiwayatKeuangan from "./HalamanRiwayatKeuangan.jsx";
import AccountSettings from "../AccountSettings.jsx";
import { loadAuthRuntime, loadSyncRuntime } from "../../services/runtimeScripts.js";
import { refreshTransactionsFromSupabase } from "../../services/transactionStorage.js";
import { refreshProductsFromSupabase } from "../../services/productStorage.js";
import { clearServiceError, reportErrorNotification, reportServiceError } from "../../services/serviceErrors.js";

const HalamanAsistenAI = lazy(() => import("./HalamanAsistenAI.jsx"));

const titles = {
  summary: "Ringkasan Penjualan",
  ai: "Asisten AI",
  products: "Produk",
  finance: "Riwayat Keuangan",
  employees: "Karyawan",
  settings: "Pengaturan Akun",
};

function Toast({ message }) {
  return <div id="toast" className={`toast${message ? " show" : ""}`} role="status" aria-live="polite">{message}</div>;
}

export default function HalamanPemilik() {
  const [activePage, setActivePage] = useState("summary");
  const [toast, setToast] = useState("");
  function showToast(message) {
    reportErrorNotification(message);
    setToast(message);
  }

  useEffect(() => {
    if (!toast) return undefined;
    const timer = window.setTimeout(() => setToast(""), 2600);
    return () => window.clearTimeout(timer);
  }, [toast]);

  useEffect(() => {
    let active = true;
    const startSync = async () => {
      try {
        await loadSyncRuntime();
        await loadAuthRuntime();
        if (!active) return;

        await refreshProductsFromSupabase({ force: true });
        localStorage.removeItem("webkasir_products");
        try {
          await window.WebKasirSync.clearLegacyProducts();
        } catch {
          reportServiceError("legacy-products", "Produk utama tetap ada di Supabase, tetapi salinan lama belum terhapus dari server kasir.", () => window.WebKasirSync.clearLegacyProducts().then(() => clearServiceError("legacy-products")));
          if (active) setToast("Produk sudah di Supabase, tetapi salinan lama di server kasir belum terhapus.");
        }
        await refreshTransactionsFromSupabase({ force: true });
        window.WebKasirSync.poll(() => {});
      } catch (error) {
        reportServiceError("sync", "Data awal belum dapat dimuat dari server kasir atau Supabase. Periksa koneksi, lalu coba lagi.", () => window.location.reload());
        if (active) setToast("Data belum dapat dimuat. Periksa koneksi server kasir dan Supabase.");
      }
    };
    startSync();
    return () => { active = false; };
  }, []);

  return (
    <DashboardLayout role="owner" activePage={activePage} onNavigate={setActivePage} title={titles[activePage]}>
      <div hidden={activePage !== "summary"}><HalamanRingkasan /></div>
      <div hidden={activePage !== "ai"}>
        {activePage === "ai" && <Suspense fallback={<div className="dashboard-guard" role="status">Memuat Asisten AI…</div>}><HalamanAsistenAI /></Suspense>}
      </div>
      <div hidden={activePage !== "products"}><HalamanProduk /></div>
      <div hidden={activePage !== "finance"}><HalamanRiwayatKeuangan /></div>
      <div hidden={activePage !== "employees"}><HalamanKaryawanPemilik onToast={showToast} /></div>
      <div hidden={activePage !== "settings"}><AccountSettings onToast={showToast} /></div>
      <Toast message={toast} />
    </DashboardLayout>
  );
}
