import { supabase } from "../lib/supabaseClient.js";

function toExpense(row) {
  return {
    id: row.id_lama,
    date: row.tanggal,
    note: row.keterangan,
    amount: Number(row.nominal),
    createdAt: row.created_at,
  };
}

async function getStoreSettingsId() {
  const { data, error } = await supabase.from("pengaturan_toko").select("id").order("id", { ascending: true }).limit(1).single();
  if (error) throw new Error(`Pengaturan toko belum dapat dimuat: ${error.message}`);
  return data.id;
}

export async function fetchStoreFinance() {
  const [{ data: settings, error: settingsError }, { data: expenses, error: expensesError }] = await Promise.all([
    supabase.from("pengaturan_toko").select("id,qris_image,bank_account").order("id", { ascending: true }).limit(1).single(),
    supabase.from("pengeluaran").select("id_lama,tanggal,keterangan,nominal,created_at").order("tanggal", { ascending: false }),
  ]);
  if (settingsError) throw new Error(`Gagal memuat pengaturan pembayaran: ${settingsError.message}`);
  if (expensesError) throw new Error(`Gagal memuat pengeluaran: ${expensesError.message}`);
  return {
    qrisImage: settings.qris_image || "/SVG/qris-ayam-goreng.jpeg",
    bankAccount: settings.bank_account || null,
    expenses: (expenses || []).map(toExpense),
  };
}

export async function fetchStorePaymentSettings() {
  const { data, error } = await supabase.from("pengaturan_toko")
    .select("id,qris_image,bank_account")
    .order("id", { ascending: true })
    .limit(1)
    .single();
  if (error) throw new Error(`Gagal memuat pengaturan pembayaran: ${error.message}`);
  return {
    qrisImage: data.qris_image || "/SVG/qris-ayam-goreng.jpeg",
    bankAccount: data.bank_account || null,
  };
}

export async function migrateLegacyStoreFinance({ expenses, qrisImage, bankAccount }) {
  if (Array.isArray(expenses) && expenses.length) {
    const rows = expenses.filter((expense) => expense?.id && expense?.date && expense?.note && Number(expense.amount) > 0)
      .map((expense) => ({
        id_lama: String(expense.id),
        tanggal: expense.date,
        keterangan: String(expense.note).slice(0, 120),
        kategori: "Operasional",
        nominal: Math.round(Number(expense.amount)),
      }));
    if (rows.length) {
      const { error } = await supabase.from("pengeluaran").upsert(rows, { onConflict: "id_lama", ignoreDuplicates: true });
      if (error) throw new Error(`Data pengeluaran lama belum dapat dipindahkan: ${error.message}`);
    }
  }
  if ((qrisImage && qrisImage !== "/SVG/qris-ayam-goreng.jpeg") || bankAccount) {
    const { data, error } = await supabase.from("pengaturan_toko").select("id,qris_image,bank_account").order("id", { ascending: true }).limit(1).single();
    if (error) throw new Error(`Pengaturan pembayaran lama belum dapat diperiksa: ${error.message}`);
    if (!data.qris_image && !data.bank_account) {
      await saveStorePaymentSettings({ qrisImage: qrisImage || data.qris_image || "/SVG/qris-ayam-goreng.jpeg", bankAccount: bankAccount || null });
    }
  }
}

export async function saveStorePaymentSettings({ qrisImage, bankAccount }) {
  const id = await getStoreSettingsId();
  const { data, error } = await supabase.from("pengaturan_toko").update({
    qris_image: qrisImage,
    bank_account: bankAccount,
    updated_at: new Date().toISOString(),
  }).eq("id", id).select("id").maybeSingle();
  if (error) throw new Error(`Gagal menyimpan pengaturan pembayaran: ${error.message}`);
  if (!data) throw new Error("Pengaturan toko tidak berubah. Pastikan policy Supabase untuk Pemilik sudah diterapkan.");
}

export async function insertOperatingExpense(expense) {
  const { data: { user }, error: userError } = await supabase.auth.getUser();
  if (userError || !user) throw new Error("Sesi Pemilik tidak tersedia. Silakan masuk kembali.");
  const { data, error } = await supabase.from("pengeluaran").insert({
    id_lama: expense.id,
    tanggal: expense.date,
    keterangan: expense.note,
    kategori: "Operasional",
    nominal: expense.amount,
    dicatat_oleh: user.id,
  }).select("id_lama,tanggal,keterangan,nominal,created_at").single();
  if (error) throw new Error(`Gagal menyimpan pengeluaran: ${error.message}`);
  return toExpense(data);
}

export async function deleteOperatingExpenses(ids) {
  if (!ids.length) return;
  const { error } = await supabase.from("pengeluaran").delete().in("id_lama", ids);
  if (error) throw new Error(`Gagal menghapus pengeluaran: ${error.message}`);
}
