import { useEffect, useState } from "react";
import DashboardLayout from "../../layouts/DashboardLayout.jsx";
import HalamanKaryawanPemilik from "./HalamanKaryawanPemilik.jsx";
import HalamanProduk from "./HalamanProduk.jsx";
import HalamanRingkasan from "./HalamanRingkasan.jsx";
import HalamanRiwayatKeuangan from "./HalamanRiwayatKeuangan.jsx";
import AccountSettings from "../AccountSettings.jsx";
import { loadAuthRuntime, loadSyncRuntime } from "../../services/runtimeScripts.js";
import { refreshTransactionsFromSupabase } from "../../services/transactionStorage.js";
import { initializeProductsInSupabase } from "../../services/supabaseProducts.js";
import { clearServiceError, reportServiceError } from "../../services/serviceErrors.js";

const titles = {
  summary: "Ringkasan Penjualan",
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

        await initializeProductsInSupabase();
        localStorage.removeItem("webkasir_products");
        try {
          await window.WebKasirSync.clearLegacyProducts();
        } catch {
          reportServiceError("legacy-products", "Produk utama tetap ada di Supabase, tetapi salinan lama belum terhapus dari server kasir.", () => window.WebKasirSync.clearLegacyProducts().then(() => clearServiceError("legacy-products")));
          if (active) setToast("Produk sudah di Supabase, tetapi salinan lama di server kasir belum terhapus.");
        }
        await refreshTransactionsFromSupabase({ force: true });
        window.WebKasirSync.poll((nextState) => {
          if (!active) return;
        });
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
      <div hidden={activePage !== "products"}><HalamanProduk /></div>
      <div hidden={activePage !== "finance"}><HalamanRiwayatKeuangan /></div>
      <div hidden={activePage !== "employees"}><HalamanKaryawanPemilik onToast={setToast} /></div>
      <div hidden={activePage !== "settings"}><AccountSettings onToast={setToast} /></div>
      <Toast message={toast} />
    </DashboardLayout>
  );
}
