export const PRODUCT_STORAGE_KEY = "webkasir_products";

const DEFAULT_PRODUCTS = [
  { id: "p1", name: "Paket A", description: "Ayam bawang putih, nasi jeruk", category: "Makanan", price: 20000, stock: 24, unit: "porsi", updated: "29 Nov 2026", icon: "🍗" },
  { id: "p2", name: "Paket B", description: "Ayam goreng dan lalapan", category: "Makanan", price: 25000, stock: 18, unit: "porsi", updated: "29 Nov 2026", icon: "🍗" },
  { id: "p3", name: "Paket C", description: "Ayam sambal dan sayur pilihan", category: "Makanan", price: 22000, stock: 12, unit: "porsi", updated: "28 Nov 2026", icon: "🍛" },
  { id: "p4", name: "Nasi Daun Jeruk", description: "Nasi wangi daun jeruk", category: "Makanan", price: 15000, stock: 35, unit: "porsi", updated: "28 Nov 2026", icon: "🍚" },
  { id: "p5", name: "Es Teh Manis", description: "Teh pilihan, manis pas", category: "Minuman", price: 8000, stock: 42, unit: "gelas", updated: "27 Nov 2026", icon: "🧋" },
  { id: "p6", name: "Jus Jeruk", description: "Jeruk segar", category: "Minuman", price: 12000, stock: 21, unit: "gelas", updated: "27 Nov 2026", icon: "🍊" },
  { id: "p7", name: "Jukut Goreng", description: "Jukut goreng renyah", category: "Makanan", price: 8000, stock: 16, unit: "porsi", updated: "29 Nov 2026", icon: "🥬" },
  { id: "p8", name: "Sambal Tambahan", description: "Sambal rumahan", category: "Tambahan", price: 3000, stock: 8, unit: "porsi", updated: "29 Nov 2026", icon: "🌶️" },
];

export function getDefaultProducts() {
  return DEFAULT_PRODUCTS.map((product) => ({ ...product }));
}

export function readProducts() {
  try {
    const saved = JSON.parse(localStorage.getItem(PRODUCT_STORAGE_KEY) || "null");
    return Array.isArray(saved) ? saved : getDefaultProducts();
  } catch {
    return getDefaultProducts();
  }
}

export function persistProducts(products) {
  localStorage.setItem(PRODUCT_STORAGE_KEY, JSON.stringify(products));
  return window.WebKasirSync?.saveProducts?.(products) || Promise.resolve();
}

export function subscribeToProducts(onChange) {
  const handleStorage = (event) => {
    if (event.key === PRODUCT_STORAGE_KEY) onChange(readProducts());
  };
  window.addEventListener("storage", handleStorage);
  return () => window.removeEventListener("storage", handleStorage);
}

export function productDateLabel(date = new Date()) {
  return date.toLocaleDateString("id-ID", { day: "numeric", month: "short", year: "numeric" }).replace(/\./g, "");
}
