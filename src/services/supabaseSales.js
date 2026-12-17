import { supabase } from "../lib/supabaseClient.js";
import { refreshTransactionsFromSupabase } from "./transactionStorage.js";
import { refreshProductsFromSupabase } from "./productStorage.js";

function salesChannel(transaction) {
  if (transaction.purchaseType !== "Online") return "Warung";
  const channels = {
    GoFood: "Go_Food",
    GrabFood: "Grab_Food",
    ShopeeFood: "Shopee_Food",
  };
  return channels[transaction.onlinePlatform] || transaction.onlinePlatform || "online";
}

function paymentMethod(transaction) {
  if (transaction.purchaseType === "Online") return "Aplikasi Online";
  const method = String(transaction.paymentMethod || "").trim();
  if (method.toLowerCase() === "tunai") return "Tunai";
  if (method.toLowerCase() === "qris") return "Qris";
  if (method.toLowerCase() === "transfer") return "Transfer";
  return method;
}

function missingEmployeeColumns(error) {
  return /employee_email|employee_name|schema cache|column .* does not exist/i.test(error?.message || "");
}

export async function saveSalesTransaction(transaction) {
  let transactionId = String(transaction.clientRequestId || "").trim();
  if (!transactionId) {
    const { data, error } = await supabase.rpc("next_transaksi_id");
    if (error) throw new Error(`Generator nomor transaksi Supabase belum siap: ${error.message}`);
    transactionId = String(data || "").trim();
    if (!transactionId) throw new Error("Supabase tidak mengembalikan nomor transaksi.");
    transaction.clientRequestId = transactionId;
  }
  if (!transactionId) throw new Error("ID transaksi tidak tersedia.");
  if (!Array.isArray(transaction.items) || transaction.items.length === 0) {
    throw new Error("Pesanan tidak memiliki rincian menu untuk disimpan ke Supabase.");
  }

  const { data, error } = await supabase.rpc("simpan_transaksi_dengan_stok", {
    p_transaction: {
      id_transaksi: transactionId,
      tanggal: transaction.date,
      employee_email: transaction.employeeEmail || null,
      employee_name: transaction.employee || null,
      kanal_penjualan: salesChannel(transaction),
      metode_pembayaran: paymentMethod(transaction),
      items: transaction.items.map((item) => ({
        product_id: String(item.productId || ""),
        name: String(item.name || ""),
        qty: Number(item.qty) || 0,
        price: Number(item.price) || 0,
      })),
    },
  });
  if (error) {
    if (missingEmployeeColumns(error)) throw new Error("Kolom identitas Karyawan belum ada di tabel transaksi. Jalankan migrasi transaksi inventaris di Supabase.");
    throw new Error(error.message || "Pesanan atau stok belum dapat disimpan ke Supabase.");
  }
  void refreshTransactionsFromSupabase({ force: true }).catch(() => {});
  void refreshProductsFromSupabase({ force: true, reportError: false }).catch(() => {});
  return { alreadySaved: Boolean(data?.already_saved) };
}

export async function deleteSalesTransaction(transactionId) {
  const { error } = await supabase.from("transaksi").delete().eq("id_transaksi", transactionId);
  if (error) throw new Error(`Gagal menghapus transaksi dari Supabase: ${error.message}`);
  await refreshTransactionsFromSupabase({ force: true });
}
