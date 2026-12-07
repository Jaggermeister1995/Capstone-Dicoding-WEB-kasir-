import { supabase } from "../lib/supabaseClient.js";
import { refreshTransactionsFromSupabase } from "./transactionStorage.js";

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

  const { data: existing, error: lookupError } = await supabase
    .from("transaksi")
    .select("id_transaksi")
    .eq("id_transaksi", transactionId)
    .limit(1);
  if (lookupError) throw new Error(`Tidak dapat memeriksa transaksi di Supabase: ${lookupError.message}`);
  if (existing?.length) {
    await refreshTransactionsFromSupabase({ force: true });
    return { alreadySaved: true };
  }

  const rows = transaction.items.map((item) => {
    const quantity = Number(item.qty) || 0;
    const unitPrice = Number(item.price) || 0;
    return {
      id_transaksi: transactionId,
      tanggal: transaction.date,
      menu: item.name,
      jumlah: quantity,
      harga_satuan: unitPrice,
      total: quantity * unitPrice,
      kanal_penjualan: salesChannel(transaction),
      metode_pembayaran: paymentMethod(transaction),
      employee_email: transaction.employeeEmail || null,
      employee_name: transaction.employee || null,
    };
  });

  let { error } = await supabase.from("transaksi").insert(rows);
  if (error && missingEmployeeColumns(error)) {
    const rowsWithoutEmployee = rows.map(({ employee_email, employee_name, ...row }) => row);
    ({ error } = await supabase.from("transaksi").insert(rowsWithoutEmployee));
  }
  if (!error) {
    await refreshTransactionsFromSupabase({ force: true });
    return { alreadySaved: false };
  }
  if (error.code === "42501" || /row.level security|permission denied/i.test(error.message || "")) {
    throw new Error("Policy Supabase belum mengizinkan penyimpanan transaksi dari aplikasi. Minta pengelola database menyiapkan akses insert yang aman.");
  }
  if (error.code === "23505") {
    throw new Error("Tabel transaksi menolak beberapa menu dengan id_transaksi yang sama. Skema perlu mengizinkan beberapa baris detail per pesanan.");
  }
  throw new Error(`Gagal menyimpan transaksi ke Supabase: ${error.message}`);
}

export async function deleteSalesTransaction(transactionId) {
  const { error } = await supabase.from("transaksi").delete().eq("id_transaksi", transactionId);
  if (error) throw new Error(`Gagal menghapus transaksi dari Supabase: ${error.message}`);
  await refreshTransactionsFromSupabase({ force: true });
}
