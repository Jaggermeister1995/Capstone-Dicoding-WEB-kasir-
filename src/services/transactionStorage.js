import { supabase } from "../lib/supabaseClient.js";
import { clearServiceError, reportServiceError } from "./serviceErrors.js";

let transactionsCache = [];
let refreshPromise = null;
let queuedForceRefresh = null;
let refreshedAt = 0;
let pollTimer = null;
let realtimeChannel = null;
const subscribers = new Set();

const channels = {
  go_food: "GoFood",
  gofood: "GoFood",
  grab_food: "GrabFood",
  grabfood: "GrabFood",
  shopee_food: "ShopeeFood",
  shopeefood: "ShopeeFood",
};

function normalizeRowPayment(value) {
  const method = String(value || "").trim();
  const normalized = method.toLowerCase();
  if (["qris", "qris payment"].includes(normalized)) return "QRIS";
  if (["tunai", "cash"].includes(normalized)) return "Tunai";
  if (["transfer", "transfer bank", "bank transfer"].includes(normalized)) return "Transfer";
  if (["aplikasi online", "online", "grab", "gofood", "grabfood", "shopeefood"].includes(normalized)) return "Aplikasi Online";
  return method || "Tidak diketahui";
}

function normalizeTransactionDate(value) {
  const date = String(value || "").trim();
  return /^\d{4}-\d{2}-\d{2}/.test(date) ? date.slice(0, 10) : date;
}

function transactionTime(value) {
  if (!value) return "";
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? "" : date.toLocaleTimeString("id-ID", { hour: "2-digit", minute: "2-digit", hour12: false });
}

function missingEmployeeColumns(error) {
  return /employee_email|employee_name|schema cache|column .* does not exist/i.test(error?.message || "");
}

function groupRows(rows) {
  const grouped = new Map();
  for (const row of rows) {
    const id = String(row.id_transaksi || row.id || "");
    if (!id) continue;
    const rawChannel = String(row.kanal_penjualan || "Warung").trim();
    const normalizedChannel = rawChannel.toLowerCase();
    const onlinePlatform = channels[normalizedChannel] || rawChannel;
    const purchaseType = ["warung", "kios", "langsung", "reguler"].includes(normalizedChannel) ? "Reguler" : "Online";
    const existing = grouped.get(id) || {
      id,
      clientRequestId: id,
      date: normalizeTransactionDate(row.tanggal),
      time: transactionTime(row.created_at),
      items: [],
      total: 0,
      employee: row.employee_name || "Karyawan",
      employeeEmail: row.employee_email || "",
      purchaseType,
      onlinePlatform: purchaseType === "Online" ? onlinePlatform : "",
      paymentMethod: normalizeRowPayment(row.metode_pembayaran),
      cashReceived: 0,
      change: 0,
      receipt: true,
    };
    const quantity = Number(row.jumlah) || 0;
    const unitPrice = Number(row.harga_satuan) || 0;
    existing.items.push({ name: row.menu || "Menu", qty: quantity, price: unitPrice });
    existing.total += Number(row.total) || quantity * unitPrice;
    if (row.created_at && (!existing.createdAt || row.created_at > existing.createdAt)) existing.createdAt = row.created_at;
    grouped.set(id, existing);
  }
  return [...grouped.values()].sort((a, b) => `${b.date || ""} ${b.time || ""}`.localeCompare(`${a.date || ""} ${a.time || ""}`));
}

function notifySubscribers() {
  if (typeof window !== "undefined") window.dispatchEvent(new Event("webkasir-transactions-change"));
  for (const subscriber of subscribers) subscriber(transactionsCache);
}

export function readTransactions() {
  return transactionsCache;
}

export async function refreshTransactionsFromSupabase({ force = false } = {}) {
  if (!force && Date.now() - refreshedAt < 3000) return transactionsCache;
  if (refreshPromise) {
    if (!force) return refreshPromise;
    if (!queuedForceRefresh) {
      queuedForceRefresh = refreshPromise.catch(() => {}).then(() => {
        queuedForceRefresh = null;
        return refreshTransactionsFromSupabase({ force: true });
      });
    }
    return queuedForceRefresh;
  }
  refreshPromise = (async () => {
    const rows = [];
    const pageSize = 1000;
    let includeEmployeeFields = true;
    for (let start = 0; ; start += pageSize) {
      let query = supabase
        .from("transaksi")
        .select(includeEmployeeFields
          ? "id_transaksi,tanggal,menu,jumlah,harga_satuan,total,kanal_penjualan,metode_pembayaran,created_at,employee_email,employee_name"
          : "id_transaksi,tanggal,menu,jumlah,harga_satuan,total,kanal_penjualan,metode_pembayaran,created_at")
        .order("created_at", { ascending: false })
        .range(start, start + pageSize - 1);
      let { data, error } = await query;
      if (error && includeEmployeeFields && missingEmployeeColumns(error)) {
        includeEmployeeFields = false;
        ({ data, error } = await supabase
          .from("transaksi")
          .select("id_transaksi,tanggal,menu,jumlah,harga_satuan,total,kanal_penjualan,metode_pembayaran,created_at")
          .order("created_at", { ascending: false })
          .range(start, start + pageSize - 1));
      }
      if (error) throw new Error(`Gagal memuat transaksi dari Supabase: ${error.message}`);
      rows.push(...(data || []));
      if (!data || data.length < pageSize) break;
    }
    transactionsCache = groupRows(rows);
    refreshedAt = Date.now();
    clearServiceError("transactions");
    notifySubscribers();
    return transactionsCache;
  })().finally(() => { refreshPromise = null; });
  return refreshPromise;
}

export function subscribeToTransactions(onChange) {
  subscribers.add(onChange);
  onChange(transactionsCache);
  const refresh = () => refreshTransactionsFromSupabase({ force: true }).catch(() => {
    reportServiceError("transactions", "Riwayat transaksi belum dapat dimuat. Periksa koneksi internet dan Supabase, lalu coba lagi.", refresh);
  });
  refresh();
  if (!pollTimer) {
    pollTimer = window.setInterval(() => {
      if (document.visibilityState !== "hidden") refresh();
    }, 10000);
  }
  if (!realtimeChannel) {
    realtimeChannel = supabase
      .channel("webkasir-transaksi-changes")
      .on("postgres_changes", { event: "*", schema: "public", table: "transaksi" }, refresh)
      .subscribe();
  }
  window.addEventListener("focus", refresh);
  document.addEventListener("visibilitychange", refresh);
  return () => {
    subscribers.delete(onChange);
    window.removeEventListener("focus", refresh);
    document.removeEventListener("visibilitychange", refresh);
    if (!subscribers.size && pollTimer) {
      window.clearInterval(pollTimer);
      pollTimer = null;
    }
    if (!subscribers.size && realtimeChannel) {
      const channel = realtimeChannel;
      realtimeChannel = null;
      void supabase.removeChannel(channel);
    }
  };
}
