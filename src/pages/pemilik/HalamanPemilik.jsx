import { useEffect, useState } from "react";
import DashboardLayout from "../../layouts/DashboardLayout.jsx";
import HalamanKaryawanPemilik from "./HalamanKaryawanPemilik.jsx";
import HalamanProduk from "./HalamanProduk.jsx";
import HalamanRingkasan from "./HalamanRingkasan.jsx";
import HalamanRiwayatKeuangan from "./HalamanRiwayatKeuangan.jsx";
import AccountSettings from "../AccountSettings.jsx";
import { loadAuthRuntime, loadSyncRuntime } from "../../services/runtimeScripts.js";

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

        const state = await window.WebKasirSync.loadState();
        if (!state.productsInitialized) {
          const products = JSON.parse(localStorage.getItem("webkasir_products") || "[]");
          await window.WebKasirSync.saveProducts(Array.isArray(products) ? products : []);
        } else {
          localStorage.setItem("webkasir_products", JSON.stringify(state.products || []));
        }
        if (!state.transactionsInitialized) {
          const transactions = JSON.parse(localStorage.getItem("webkasir_transactions") || "[]");
          try { await window.WebKasirSync.migrateTransactions(Array.isArray(transactions) ? transactions : []); }
          catch (error) {
            if (error.message.includes("sudah tersimpan")) {
              const latest = await window.WebKasirSync.loadState();
              localStorage.setItem("webkasir_transactions", JSON.stringify(latest.transactions || []));
              window.dispatchEvent(new Event("webkasir-transactions-change"));
            }
          }
        } else {
          localStorage.setItem("webkasir_transactions", JSON.stringify(state.transactions || []));
          window.dispatchEvent(new Event("webkasir-transactions-change"));
        }
        window.WebKasirSync.poll((nextState) => {
          if (!active) return;
          if (nextState.productsInitialized) localStorage.setItem("webkasir_products", JSON.stringify(nextState.products || []));
          if (nextState.transactionsInitialized) {
            localStorage.setItem("webkasir_transactions", JSON.stringify(nextState.transactions || []));
            window.dispatchEvent(new Event("webkasir-transactions-change"));
          }
        });
      } catch {
        if (active) setToast("Server bersama tidak terhubung. Data ini hanya tersimpan di laptop ini.");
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
