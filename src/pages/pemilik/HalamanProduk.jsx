import { useEffect, useMemo, useState } from "react";
import ProductEditPopup from "./ProductEditPopup.jsx";
import DeleteButton from "../../components/shared/ButtonDelete.jsx";
import AddButton from "../../components/shared/ButtonAdd.jsx";
import Button from "../../components/shared/Button.jsx";
import { Tabel_Produk } from "../../components/shared/Tabel.jsx";
import { persistProducts, productDateLabel, readProducts, subscribeToProducts } from "../../services/productStorage.js";
import { reportAppError } from "../../services/serviceErrors.js";

const CATEGORIES = ["Semua", "Makanan", "Minuman", "Tambahan"];
const rupiah = (amount) => `Rp${Math.round(Number(amount) || 0).toLocaleString("id-ID")}`;

function notify(message) {
  if (window.showToast) return window.showToast(message);
  const toast = document.getElementById("toast");
  if (toast) {
    toast.textContent = message;
    toast.classList.add("show");
    window.setTimeout(() => toast.classList.remove("show"), 2400);
  }
}

export default function ProductPage() {
  const [products, setProducts] = useState(readProducts);
  const [search, setSearch] = useState("");
  const [category, setCategory] = useState("Semua");
  const [selectedIds, setSelectedIds] = useState(() => new Set());
  const [editor, setEditor] = useState({ open: false, product: null, type: "satuan" });
  const [productTypePickerOpen, setProductTypePickerOpen] = useState(false);
  const hasUnitProducts = products.some((product) => product.type === "satuan");

  useEffect(() => {
    return subscribeToProducts((nextProducts) => {
      setProducts(nextProducts);
      setSelectedIds(new Set());
    });
  }, []);

  useEffect(() => {
    if (!productTypePickerOpen) return undefined;
    document.body.classList.add("owner-modal-open");
    const closeOnEscape = (event) => {
      if (event.key === "Escape") setProductTypePickerOpen(false);
    };
    document.addEventListener("keydown", closeOnEscape);
    return () => {
      document.body.classList.remove("owner-modal-open");
      document.removeEventListener("keydown", closeOnEscape);
    };
  }, [productTypePickerOpen]);

  function chooseProductType(type) {
    if (type === "paket" && !hasUnitProducts) return;
    setSelectedIds(new Set());
    setProductTypePickerOpen(false);
    setEditor({ open: true, product: null, type });
  }

  const visibleProducts = useMemo(() => {
    const query = search.trim().toLocaleLowerCase("id-ID");
    return products.filter((product) => (
      (category === "Semua" || product.category === category)
      && String(product.name || "").toLocaleLowerCase("id-ID").includes(query)
    ));
  }, [products, search, category]);

  const selectedProducts = products.filter((product) => selectedIds.has(String(product.id)));
  const allSelectedProductsFrozen = selectedProducts.length > 0 && selectedProducts.every((product) => product.frozen);

  function toggleProduct(id) {
    const key = String(id);
    setSelectedIds((current) => {
      const next = new Set(current);
      if (next.has(key)) next.delete(key);
      else next.add(key);
      return next;
    });
  }

  function toggleAllVisible(checked) {
    setSelectedIds((current) => {
      const next = new Set(current);
      visibleProducts.forEach((product) => checked ? next.add(String(product.id)) : next.delete(String(product.id)));
      return next;
    });
  }

  async function saveProduct(draft) {
    const existingIndex = products.findIndex((product) => String(product.id) === String(draft.id));
    const existing = existingIndex >= 0 ? products[existingIndex] : null;
    if (existing?.type === "satuan" && draft.type === "paket") {
      const dependentPackages = products.filter((product) => product.type === "paket"
        && (product.composition || []).some((component) => String(component.product_id) === String(existing.id)));
      if (dependentPackages.length) {
        notify(`Menu ini masih dipakai oleh paket ${dependentPackages.map((product) => product.name).join(", ")}. Ubah paket itu terlebih dahulu.`);
        return;
      }
    }
    const toPrice = (value) => value === "" || value === null || value === undefined ? null : Number(value);
    const savedProduct = {
      ...(existing || {}),
      id: existing?.id || `p-${Date.now()}`,
      name: draft.name.trim(),
      description: draft.description.trim(),
      category: draft.category,
      price: Number(draft.price),
      priceGoFood: toPrice(draft.priceGoFood),
      priceGrabFood: toPrice(draft.priceGrabFood),
      priceShopeeFood: toPrice(draft.priceShopeeFood),
      stock: draft.type === "paket" ? 0 : Math.max(0, Number(draft.stock) || 0),
      unit: draft.unit?.trim() || existing?.unit || (draft.category === "Minuman" ? "gelas" : "porsi"),
      type: draft.type === "paket" ? "paket" : "satuan",
      composition: draft.type === "paket" ? draft.composition : [],
      frozen: Boolean(existing?.frozen),
      updated: productDateLabel(),
      photo: draft.photo || existing?.photo || "",
    };
    const nextProducts = existingIndex >= 0
      ? products.map((product, index) => index === existingIndex ? savedProduct : product)
      : [savedProduct, ...products];
    try {
      await persistProducts(nextProducts);
      setProducts(nextProducts);
      setSelectedIds(new Set());
      setEditor({ open: false, product: null, type: "satuan" });
      notify(existing ? "Perubahan produk berhasil disimpan di Supabase." : `${savedProduct.name} sudah ditambah`);
    } catch (error) {
      reportAppError(error.message || "Produk belum dapat disimpan.");
      notify(`Produk belum tersimpan: ${error.message}`);
    }
  }

  async function deleteSelectedProducts() {
    if (!selectedProducts.length) return;
    const selected = new Set(selectedProducts.map((product) => String(product.id)));
    const dependentPackages = products.filter((product) => product.type === "paket" && !selected.has(String(product.id))
      && (product.composition || []).some((component) => selected.has(String(component.product_id))));
    if (dependentPackages.length) {
      notify(`Bahan masih dipakai oleh paket ${dependentPackages.map((product) => product.name).join(", ")}. Hapus atau ubah paket itu terlebih dahulu.`);
      return;
    }
    const summary = selectedProducts.length === 1 ? `produk “${selectedProducts[0].name}”` : `${selectedProducts.length} produk yang dipilih`;
    if (!window.confirm(`Hapus ${summary}? Produk ini tidak dapat dipulihkan.`)) return;
    const nextProducts = products.filter((product) => !selected.has(String(product.id)));
    try {
      await persistProducts(nextProducts);
      setProducts(nextProducts);
      setSelectedIds(new Set());
      notify(`${selectedProducts.map((product) => product.name).join(", ")} sudah dihapus`);
    } catch (error) {
      reportAppError(error.message || "Produk belum dapat dihapus.");
      notify(`Produk belum terhapus: ${error.message}`);
    }
  }

  async function toggleFrozenSelectedProducts() {
    if (!selectedProducts.length) return;
    const frozen = !allSelectedProductsFrozen;
    const selected = new Set(selectedProducts.map((product) => String(product.id)));
    const nextProducts = products.map((product) => selected.has(String(product.id)) ? { ...product, frozen, updated: productDateLabel() } : product);
    try {
      await persistProducts(nextProducts);
      setProducts(nextProducts);
      setSelectedIds(new Set());
      notify(frozen ? `${selectedProducts.length} menu dibekukan.` : `${selectedProducts.length} menu diaktifkan kembali.`);
    } catch (error) {
      reportAppError(error.message || "Status menu belum dapat diubah.");
      notify(`Status menu belum berubah: ${error.message}`);
    }
  }

  return (
    <div className="owner-products">
      <div className="product-toolbar">
        <label className="product-search"><svg className="i" viewBox="0 0 24 24" aria-hidden="true"><circle cx="11" cy="11" r="6.5" /><path d="m16 16 4.5 4.5" /></svg><input id="productSearch" data-testid="product-search-input" type="search" aria-label="Cari nama produk" placeholder="Cari nama produk..." value={search} onChange={(event) => { setSearch(event.target.value); setSelectedIds(new Set()); }} /></label>
        <div className="product-filters" id="productFilters" aria-label="Filter kategori produk"><span>Kategori:</span>{CATEGORIES.map((item) => <Button variant="neutral" type="button" key={item} data-product-filter={item} data-testid={`product-filter-${item.toLowerCase()}`} className={category === item ? "active" : ""} aria-pressed={category === item} onClick={() => { setCategory(item); setSelectedIds(new Set()); }}>{item}</Button>)}</div>
      </div>
      <section className="owner-panel product-panel">
        <header className="owner-panel-heading"><div><h2>Daftar produk</h2><p>Atur stok menu satuan dan susun menu paket dari bahan yang tersedia.</p></div><div className="product-result-count" id="productFooterCount">{visibleProducts.length} produk <AddButton onClick={() => setProductTypePickerOpen(true)}>Tambah Produk</AddButton></div></header>
        <Tabel_Produk products={visibleProducts} allProducts={products} selectedIds={selectedIds} onToggle={toggleProduct} onToggleAll={toggleAllVisible} onEdit={(product) => setEditor({ open: true, product, type: product.type || "satuan" })} />
        <footer className="product-footer"><div className="product-footer-info"><span id="productSelectionHint" aria-live="polite">{selectedIds.size} produk dipilih</span></div><div className="product-footer-actions">
          <DeleteButton id="deleteSelectedProductButton" disabled={!selectedIds.size} onClick={deleteSelectedProducts}>Hapus produk</DeleteButton>
          <Button id="freezeSelectedProductsButton" type="button" className="admin-state-btn" disabled={!selectedIds.size} onClick={toggleFrozenSelectedProducts}>{allSelectedProductsFrozen ? "Aktifkan Menu" : "Bekukan Menu"}</Button>
        </div></footer>
      </section>
      {productTypePickerOpen && <div className="owner-modal is-open" role="presentation" onMouseDown={(event) => { if (event.target === event.currentTarget) setProductTypePickerOpen(false); }}><div className="owner-modal-backdrop" onClick={() => setProductTypePickerOpen(false)} /><section className="owner-dialog product-type-picker" role="dialog" aria-modal="true" aria-labelledby="productTypePickerTitle"><header className="owner-dialog-heading"><div><h2 id="productTypePickerTitle">Tambah Produk</h2><p>Pilih jenis produk yang akan ditambahkan.</p></div><button type="button" className="owner-modal-x" aria-label="Tutup" onClick={() => setProductTypePickerOpen(false)}>×</button></header><div className="product-type-choice-grid"><button type="button" className="product-type-choice" onClick={() => chooseProductType("satuan")}><span className="product-type-choice-icon" aria-hidden="true">＋</span><span><b>Menu satuan</b><small>Menu dengan stok yang dicatat langsung.</small></span></button><button type="button" className="product-type-choice" disabled={!hasUnitProducts} onClick={() => chooseProductType("paket")}><span className="product-type-choice-icon" aria-hidden="true">▧</span><span><b>Menu paket</b><small>{hasUnitProducts ? "Susun dari menu satuan yang sudah terdaftar." : "Tambahkan menu satuan terlebih dahulu."}</small></span></button></div></section></div>}
      {editor.open && <ProductEditPopup key={editor.product?.id || `new-${editor.type}`} product={editor.product} products={products} initialType={editor.type} onClose={() => setEditor({ open: false, product: null, type: "satuan" })} onSave={saveProduct} />}
    </div>
  );
}
