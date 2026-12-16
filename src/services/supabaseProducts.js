import { supabase } from "../lib/supabaseClient.js";

const TABLE = "katalog_produk";

function fromRow(row) {
  return {
    id: String(row.id),
    name: row.nama || "",
    description: row.deskripsi || "",
    category: row.kategori || "Makanan",
    price: Number(row.harga) || 0,
    priceGoFood: row.harga_gofood == null ? null : Number(row.harga_gofood),
    priceGrabFood: row.harga_grabfood == null ? null : Number(row.harga_grabfood),
    priceShopeeFood: row.harga_shopeefood == null ? null : Number(row.harga_shopeefood),
    stock: Number(row.stok) || 0,
    unit: row.satuan || "porsi",
    type: row.jenis_menu || "satuan",
    composition: Array.isArray(row.komposisi) ? row.komposisi : [],
    frozen: Boolean(row.dibekukan),
    updated: row.diperbarui || "",
    photo: row.foto || "",
    icon: row.ikon || "🍽️",
  };
}

function toRow(product) {
  return {
    id: String(product.id),
    nama: String(product.name || ""),
    deskripsi: String(product.description || ""),
    kategori: String(product.category || "Makanan"),
    harga: Number(product.price) || 0,
    harga_gofood: product.priceGoFood == null || product.priceGoFood === "" ? null : Number(product.priceGoFood),
    harga_grabfood: product.priceGrabFood == null || product.priceGrabFood === "" ? null : Number(product.priceGrabFood),
    harga_shopeefood: product.priceShopeeFood == null || product.priceShopeeFood === "" ? null : Number(product.priceShopeeFood),
    stok: Number(product.stock) || 0,
    satuan: String(product.unit || "porsi"),
    jenis_menu: product.type === "paket" ? "paket" : "satuan",
    komposisi: product.type === "paket" && Array.isArray(product.composition) ? product.composition : [],
    dibekukan: Boolean(product.frozen),
    diperbarui: String(product.updated || ""),
    foto: String(product.photo || ""),
    ikon: String(product.icon || "🍽️"),
  };
}

export async function fetchProductsFromSupabase() {
  const { data, error } = await supabase.from(TABLE).select("*").order("nama", { ascending: true });
  if (error) throw new Error(`Gagal memuat produk dari Supabase: ${error.message}`);
  return (data || []).map(fromRow);
}

export async function replaceProductsInSupabase(products, previousProducts = []) {
  const nextProducts = Array.isArray(products) ? products : [];
  const { data: existing, error: readError } = await supabase.from(TABLE).select("*");
  if (readError) throw new Error(`Gagal memeriksa daftar produk Supabase: ${readError.message}`);

  if (nextProducts.length) {
    const existingById = new Map((existing || []).map((row) => [String(row.id), row]));
    const previousById = new Map((previousProducts || []).map((product) => [String(product.id), product]));
    const rows = nextProducts.map((product) => {
      const row = toRow(product);
      const previous = previousById.get(String(product.id));
      const latest = existingById.get(String(product.id));
      if (previous && latest && Number(product.stock) === Number(previous.stock)) {
        row.stok = Number(latest.stok) || 0;
      }
      return row;
    });
    const { error } = await supabase.from(TABLE).upsert(rows, { onConflict: "id" });
    if (error) throw new Error(`Gagal menyimpan produk ke Supabase: ${error.message}`);
  }

  const wanted = new Set(nextProducts.map((product) => String(product.id)));
  const obsoleteIds = (existing || []).map((row) => String(row.id)).filter((id) => !wanted.has(id));
  for (let start = 0; start < obsoleteIds.length; start += 200) {
    const { error } = await supabase.from(TABLE).delete().in("id", obsoleteIds.slice(start, start + 200));
    if (error) throw new Error(`Gagal menghapus produk lama dari Supabase: ${error.message}`);
  }
}
