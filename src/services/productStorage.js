import { fetchProductsFromSupabase, replaceProductsInSupabase } from "./supabaseProducts.js";
import { clearServiceError, reportServiceError } from "./serviceErrors.js";

let productsCache = [];
let refreshPromise = null;
let pollTimer = null;
let refreshedAt = 0;
const subscribers = new Set();

export function readProducts() {
  return productsCache;
}

function publish(products) {
  productsCache = products;
  for (const subscriber of subscribers) subscriber(productsCache);
}

export async function refreshProductsFromSupabase({ force = false, reportError: shouldReportError = true } = {}) {
  if (!force && Date.now() - refreshedAt < 3000) return productsCache;
  if (refreshPromise) return refreshPromise;
  refreshPromise = fetchProductsFromSupabase().then((products) => {
    publish(products);
    refreshedAt = Date.now();
    clearServiceError("products");
    return productsCache;
  }).catch((error) => {
    if (shouldReportError) {
      reportServiceError("products", "Daftar produk belum dapat dimuat. Periksa koneksi internet dan Supabase, lalu coba lagi.", () => refreshProductsFromSupabase({ force: true }));
    }
    throw error;
  }).finally(() => { refreshPromise = null; });
  return refreshPromise;
}

export async function persistProducts(products) {
  let savedProducts;
  try {
    savedProducts = await replaceProductsInSupabase(products, productsCache);
    clearServiceError("products");
  } catch (error) {
    reportServiceError("products", "Perubahan produk belum tersimpan. Periksa koneksi internet dan Supabase, lalu simpan lagi.", () => persistProducts(products));
    throw error;
  }
  publish(savedProducts);
  refreshedAt = Date.now();
}

export function subscribeToProducts(onChange) {
  subscribers.add(onChange);
  onChange(productsCache);
  const refresh = () => refreshProductsFromSupabase({ force: true }).catch(() => {});
  refresh();
  if (!pollTimer) {
    pollTimer = window.setInterval(() => {
      if (document.visibilityState !== "hidden") refresh();
    }, 10000);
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
  };
}

export function productDateLabel(date = new Date()) {
  return date.toLocaleDateString("id-ID", { day: "numeric", month: "short", year: "numeric" }).replace(/\./g, "");
}
