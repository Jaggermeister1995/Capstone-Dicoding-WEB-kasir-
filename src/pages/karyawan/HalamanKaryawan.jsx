import { useEffect, useMemo, useRef, useState } from "react";
import DashboardLayout from "../../layouts/DashboardLayout.jsx";
import { DaftarKartuMenu } from "./components/KartuMenu.jsx";
import KotakPesanan from "./components/KotakPesanan.jsx";
import PencarianKategori from "./components/PencarianKategori.jsx";
import AccountSettings from "../AccountSettings.jsx";
import Button from "../../components/shared/Button.jsx";
import PopupPembayaran, { DetailRiwayat, DialogMintaHapus } from "../../components/shared/WindowPopup.jsx";
import { Tabel_Riwayat_karyawan } from "../../components/shared/Tabel.jsx";
import { readProducts, subscribeToProducts } from "../../services/productStorage.js";
import { fetchStorePaymentSettings } from "../../services/supabaseStoreFinance.js";
import { readTransactions, subscribeToTransactions } from "../../services/transactionStorage.js";
import { loadSyncRuntime } from "../../services/runtimeScripts.js";
import { saveSalesTransaction } from "../../services/supabaseSales.js";
import { reportAppError, reportErrorNotification, reportServiceError } from "../../services/serviceErrors.js";
import { availableProductStock } from "../../services/productInventory.js";

const TRANSACTION_DELETE_REQUESTS_KEY = "webkasir_transaction_delete_requests";
const PRICE_KEYS = { GoFood: "priceGoFood", GrabFood: "priceGrabFood", ShopeeFood: "priceShopeeFood" };
const ONLINE_PAYMENT_METHODS = { GoFood: "Rekening via GoFood Merchant", GrabFood: "Rekening via GrabFood Merchant", ShopeeFood: "Rekening via Shopee Partner" };
const PAGE_TITLES = { order: "Buat Pesanan", history: "Riwayat Pesanan", settings: "Pengaturan Akun" };
const rupiah = (amount) => `Rp${Math.round(Number(amount) || 0).toLocaleString("id-ID")}`;
const dateKey = (date = new Date()) => [date.getFullYear(), String(date.getMonth() + 1).padStart(2, "0"), String(date.getDate()).padStart(2, "0")].join("-");

function readSession() {
  try { return JSON.parse(localStorage.getItem("webkasir_session") || "{}"); }
  catch { return {}; }
}

function readDeleteRequests() {
  try {
    const requests = JSON.parse(localStorage.getItem(TRANSACTION_DELETE_REQUESTS_KEY) || "[]");
    return Array.isArray(requests) ? requests : [];
  } catch { return []; }
}

function catalogFromProducts(products) {
  return products.map((product) => ({
    id: String(product.id),
    name: product.name,
    desc: product.description || "",
    short: product.description || "",
    price: Number(product.price) || 0,
    priceGoFood: Number(product.priceGoFood) || 0,
    priceGrabFood: Number(product.priceGrabFood) || 0,
    priceShopeeFood: Number(product.priceShopeeFood) || 0,
    cat: product.type === "paket" ? "Paket" : product.category || "Makanan",
    type: product.type || "satuan",
    composition: product.composition || [],
    stock: availableProductStock(product, products),
    stockUnit: product.type === "paket" ? "paket" : product.unit || "unit",
    frozen: Boolean(product.frozen),
    photo: typeof product.photo === "string" && /^data:image\/(?:jpeg|png|webp);base64,/i.test(product.photo) ? product.photo : "",
    icon: product.icon || "🍽️",
    img: "",
  }));
}

function ownsTransaction(transaction, session) {
  if (session.role !== "karyawan") return false;
  const email = String(session.email || "").toLowerCase();
  const transactionEmail = String(transaction.employeeEmail || "").toLowerCase();
  if (transactionEmail) return transactionEmail === email;
  return String(transaction.employee || "").trim().toLowerCase() === String(session.name || "").trim().toLowerCase();
}

function notify(setToast, message) {
  reportErrorNotification(message);
  setToast(message);
}

export default function HalamanKaryawan() {
  const [activePage, setActivePage] = useState("order");
  const [products, setProducts] = useState(readProducts);
  const [transactions, setTransactions] = useState(readTransactions);
  const [deleteRequests, setDeleteRequests] = useState(readDeleteRequests);
  const [search, setSearch] = useState("");
  const [category, setCategory] = useState("Semua");
  const [cart, setCart] = useState(() => new Map());
  const [selectedHistoryIds, setSelectedHistoryIds] = useState(() => new Set());
  const [detailTransaction, setDetailTransaction] = useState(null);
  const [deleteRequestOpen, setDeleteRequestOpen] = useState(false);
  const [deleteSubmitting, setDeleteSubmitting] = useState(false);
  const [toast, setToast] = useState("");
  const [runtimeError, setRuntimeError] = useState("");
  const [payment, setPayment] = useState({ open: false, view: "payment", purchaseType: "Reguler", paymentMethod: "cash", noncashMethod: "", onlinePlatform: "", cashReceived: 0, receiptAfterPayment: true, error: "", submitting: false });
  const [qrisImage, setQrisImage] = useState(() => localStorage.getItem("webkasir_qris") || null);
  const [bankAccount, setBankAccount] = useState(() => {
    try { return JSON.parse(localStorage.getItem("webkasir_bank_account") || "null"); }
    catch { return null; }
  });
  const pendingTransactionRef = useRef(null);
  const paymentTimerRef = useRef(0);

  useEffect(() => {
    let active = true;
    (async () => {
      try {
        await loadSyncRuntime();
        if (!active) return;
        window.WebKasirSync.poll(() => {
          if (!active) return;
          setDeleteRequests(readDeleteRequests());
        });
      } catch (error) {
        const message = "Halaman belum dapat tersambung ke server kasir. Periksa koneksi, lalu coba lagi.";
        reportServiceError("sync", message, () => window.location.reload());
        if (active) setRuntimeError(message);
      }
    })();
    return () => {
      active = false;
      window.clearTimeout(paymentTimerRef.current);
    };
  }, []);

  useEffect(() => subscribeToProducts(setProducts), []);
  useEffect(() => subscribeToTransactions(setTransactions), []);

  useEffect(() => {
    let active = true;
    const refresh = () => fetchStorePaymentSettings().then(({ qrisImage: image, bankAccount: account }) => {
      if (!active) return;
      setQrisImage(image);
      setBankAccount(account);
    }).catch((error) => {
      if (active) reportServiceError("store-finance", error.message || "Pengaturan pembayaran toko belum dapat dimuat.", refresh);
    });
    refresh();
    const onPaymentSettingsChange = () => refresh();
    const onStorageChange = (event) => {
      if (!event.key || ["webkasir_qris", "webkasir_bank_account"].includes(event.key)) refresh();
    };
    window.addEventListener("webkasir:payment-settings-change", onPaymentSettingsChange);
    window.addEventListener("storage", onStorageChange);
    window.addEventListener("focus", refresh);
    return () => {
      active = false;
      window.removeEventListener("webkasir:payment-settings-change", onPaymentSettingsChange);
      window.removeEventListener("storage", onStorageChange);
      window.removeEventListener("focus", refresh);
    };
  }, []);

  useEffect(() => {
    const refreshShared = (event) => {
      if (!event?.key || event.key === TRANSACTION_DELETE_REQUESTS_KEY) {
        setDeleteRequests(readDeleteRequests());
      }
    };
    window.addEventListener("storage", refreshShared);
    return () => window.removeEventListener("storage", refreshShared);
  }, []);

  useEffect(() => {
    if (activePage === "history") {
      setTransactions(readTransactions());
      setDeleteRequests(readDeleteRequests());
    }
  }, [activePage]);

  useEffect(() => {
    const availableIds = new Set(products.filter((product) => !product.frozen).map((product) => String(product.id)));
    setCart((current) => {
      let changed = false;
      const next = new Map(current);
      next.forEach((_, id) => {
        if (!availableIds.has(String(id))) { next.delete(id); changed = true; }
      });
      return changed ? next : current;
    });
  }, [products]);

  useEffect(() => {
    if (!toast) return undefined;
    const timer = window.setTimeout(() => setToast(""), 2600);
    return () => window.clearTimeout(timer);
  }, [toast]);

  useEffect(() => {
    if (payment.open) document.body.classList.add("payment-open");
    else document.body.classList.remove("payment-open");
    return () => document.body.classList.remove("payment-open");
  }, [payment.open]);

  useEffect(() => {
    if (!payment.open && !detailTransaction && !deleteRequestOpen) return undefined;
    const onEscape = (event) => {
      if (event.key !== "Escape") return;
      if (deleteRequestOpen && !deleteSubmitting) setDeleteRequestOpen(false);
      else if (detailTransaction) setDetailTransaction(null);
      else if (payment.open) closePayment();
    };
    document.addEventListener("keydown", onEscape);
    return () => document.removeEventListener("keydown", onEscape);
  }, [payment.open, detailTransaction, deleteRequestOpen, deleteSubmitting]);

  const catalog = useMemo(() => catalogFromProducts(products), [products]);
  const visibleMenus = useMemo(() => catalog.filter((menu) => (category === "Semua" || menu.cat === category) && menu.name.toLocaleLowerCase("id-ID").includes(search.trim().toLocaleLowerCase("id-ID"))), [catalog, category, search]);
  const cartItems = useMemo(() => [...cart.entries()].map(([id, qty]) => {
    const item = catalog.find((menu) => String(menu.id) === String(id));
    return item ? { ...item, qty } : null;
  }).filter(Boolean), [cart, catalog]);
  const session = readSession();
  const today = dateKey();
  const employeeTransactions = useMemo(() => transactions.filter((transaction) => ownsTransaction(transaction, session) && transaction.date === today).sort((a, b) => `${b.date} ${b.time}`.localeCompare(`${a.date} ${a.time}`)), [transactions, today, session.email, session.name, session.role]);

  const historyRows = useMemo(() => employeeTransactions.map((transaction) => {
    const summary = (transaction.items || []).map((item) => `${item.name}${Number(item.qty) > 1 ? ` × ${item.qty}` : ""}`).join(", ");
    const previousRequest = deleteRequests.filter((request) => String(request.transactionId) === String(transaction.id) && String(request.requesterEmail || "").toLowerCase() === String(session.email || "").toLowerCase()).sort((a, b) => (b.requestedAt || "").localeCompare(a.requestedAt || ""))[0];
    const pending = previousRequest?.status === "pending";
    return { transaction, summary, typeLabel: transaction.purchaseType || "Reguler", channelLabel: transaction.purchaseType === "Online" ? transaction.onlinePlatform || "Platform tidak tersedia" : "Pembelian langsung", pending, selected: selectedHistoryIds.has(String(transaction.id)) };
  }), [employeeTransactions, deleteRequests, session.email, selectedHistoryIds]);
  const selectableCount = historyRows.filter((row) => !row.pending).length;
  const selectedCount = historyRows.filter((row) => !row.pending && selectedHistoryIds.has(String(row.transaction.id))).length;
  const todaySales = employeeTransactions.reduce((sum, transaction) => sum + Number(transaction.total || 0), 0);
  const cartTotal = cartItems.reduce((sum, item) => {
    const platformPrice = PRICE_KEYS[payment.onlinePlatform] ? Number(item[PRICE_KEYS[payment.onlinePlatform]]) : 0;
    const price = payment.purchaseType === "Online" && platformPrice > 0 ? platformPrice : Number(item.price) || 0;
    return sum + price * item.qty;
  }, 0);

  useEffect(() => {
    const visibleIds = new Set(historyRows.filter((row) => !row.pending).map((row) => String(row.transaction.id)));
    setSelectedHistoryIds((current) => {
      const next = new Set([...current].filter((id) => visibleIds.has(String(id))));
      return next.size === current.size ? current : next;
    });
  }, [historyRows]);

  function updatePayment(key, value) {
    setPayment((current) => ({ ...current, [key]: value, error: "" }));
  }

  function addMenu(id) {
    const item = catalog.find((menu) => String(menu.id) === String(id));
    if (!item || item.frozen) return notify(setToast, item?.frozen ? "Menu ini sedang dibekukan." : "Menu sudah berubah. Silakan pilih menu yang tersedia.");
    if (item.stock < 1) return notify(setToast, `Stok ${item.name} habis.`);
    if ((cart.get(String(id)) || 0) >= item.stock) return notify(setToast, `Stok ${item.name} hanya tersisa ${item.stock} ${item.stockUnit}.`);
    setCart((current) => new Map(current).set(String(id), (current.get(String(id)) || 0) + 1));
    notify(setToast, `${item.name} ditambahkan.`);
  }

  function adjustCart(id, delta) {
    const item = catalog.find((menu) => String(menu.id) === String(id));
    const currentQuantity = cart.get(String(id)) || 0;
    if (delta > 0 && item && currentQuantity >= item.stock) {
      notify(setToast, `Stok ${item.name} hanya tersisa ${item.stock} ${item.stockUnit}.`);
      return;
    }
    setCart((current) => {
      const next = new Map(current);
      const quantity = (next.get(String(id)) || 0) + delta;
      if (quantity < 1) next.delete(String(id));
      else next.set(String(id), quantity);
      return next;
    });
  }

  function openPayment() {
    if (!cartItems.length) return;
    setPayment({ open: true, view: "payment", purchaseType: "Reguler", paymentMethod: "cash", noncashMethod: "", onlinePlatform: "", cashReceived: 0, receiptAfterPayment: true, error: "", submitting: false });
  }

  function closePayment() {
    window.clearTimeout(paymentTimerRef.current);
    setPayment((current) => ({ ...current, open: false, view: "payment", submitting: false }));
  }

  function selectPurchaseType(value) {
    setPayment((current) => ({ ...current, purchaseType: value, paymentMethod: "cash", noncashMethod: "", cashReceived: 0, onlinePlatform: value === "Reguler" ? "" : current.onlinePlatform, view: "payment", error: "" }));
  }

  function createTransaction() {
    if (pendingTransactionRef.current) return pendingTransactionRef.current;
    const now = new Date();
    const currentSession = readSession();
    const items = cartItems.map((item) => {
      const platformPrice = PRICE_KEYS[payment.onlinePlatform] ? Number(item[PRICE_KEYS[payment.onlinePlatform]]) : 0;
      const price = payment.purchaseType === "Online" && platformPrice > 0 ? platformPrice : Number(item.price) || 0;
      return { productId: item.id, name: item.name, qty: item.qty, price };
    });
    const total = items.reduce((sum, item) => sum + item.qty * item.price, 0);
    const transaction = {
      date: dateKey(now),
      time: now.toLocaleTimeString("id-ID", { hour: "2-digit", minute: "2-digit", hour12: false }),
      items,
      total,
      employee: currentSession.name || "Karyawan",
      employeeEmail: currentSession.email || "",
      purchaseType: payment.purchaseType,
      onlinePlatform: payment.purchaseType === "Online" ? payment.onlinePlatform : "",
      paymentMethod: payment.purchaseType === "Online" ? ONLINE_PAYMENT_METHODS[payment.onlinePlatform] : payment.paymentMethod === "cash" ? "Tunai" : payment.noncashMethod,
      cashReceived: payment.purchaseType === "Reguler" && payment.paymentMethod === "cash" ? payment.cashReceived : 0,
      change: payment.purchaseType === "Reguler" && payment.paymentMethod === "cash" ? Math.max(0, payment.cashReceived - total) : 0,
      receipt: payment.receiptAfterPayment,
    };
    pendingTransactionRef.current = transaction;
    return transaction;
  }

  async function completePayment() {
    if (payment.purchaseType === "Online" && !payment.onlinePlatform) return updatePayment("error", "Pilih GoFood, GrabFood, atau ShopeeFood terlebih dahulu.");
    if (payment.purchaseType === "Reguler" && payment.paymentMethod === "cash" && payment.cashReceived < cartTotal) return updatePayment("error", "Nominal uang diterima belum mencukupi total pembayaran.");
    if (payment.purchaseType === "Reguler" && payment.paymentMethod === "noncash" && !payment.noncashMethod) return updatePayment("error", "Pilih QRIS atau Transfer terlebih dahulu.");
    if (payment.noncashMethod === "QRIS" && !qrisImage) return updatePayment("error", "QRIS toko belum tersedia. Pilih metode pembayaran lain.");
    if (payment.noncashMethod === "Transfer" && !bankAccount?.number) return updatePayment("error", "Rekening transfer belum tersedia. Pilih metode pembayaran lain.");
    setPayment((current) => ({ ...current, submitting: true, error: "" }));
    const transaction = createTransaction();
    try {
      try {
        await saveSalesTransaction(transaction);
      } catch (error) {
        throw new Error(`Pesanan belum tersimpan di Supabase. ${error.message}`);
      }
      pendingTransactionRef.current = null;
      setCart(new Map());
      setPayment((current) => ({ ...current, view: "success", submitting: false }));
      paymentTimerRef.current = window.setTimeout(() => {
        setPayment((current) => ({ ...current, open: false, view: "payment" }));
      }, 2800);
    } catch (error) {
      reportAppError(error.message || "Pesanan belum tersimpan. Periksa koneksi ke server kasir lalu coba lagi.");
      setPayment((current) => ({ ...current, submitting: false, error: error.message || "Pesanan belum tersimpan. Periksa koneksi ke server kasir lalu coba lagi." }));
    }
  }

  function toggleHistorySelection(id, checked) {
    setSelectedHistoryIds((current) => {
      const next = new Set(current);
      if (checked) next.add(String(id));
      else next.delete(String(id));
      return next;
    });
  }

  function toggleAllHistory(checked) {
    setSelectedHistoryIds((current) => {
      const next = new Set(current);
      historyRows.forEach((row) => {
        const id = String(row.transaction.id);
        if (row.pending) return;
        if (checked) next.add(id);
        else next.delete(id);
      });
      return next;
    });
  }

  function openDeleteRequest() {
    const selected = historyRows.filter((row) => selectedHistoryIds.has(String(row.transaction.id)) && !row.pending);
    if (selected.length) setDeleteRequestOpen(true);
  }

  async function submitDeleteRequest() {
    const selected = historyRows.filter((row) => selectedHistoryIds.has(String(row.transaction.id)) && !row.pending).map((row) => row.transaction);
    if (!selected.length) return setDeleteRequestOpen(false);
    const previous = readDeleteRequests();
    const requestable = selected.filter((transaction) => !previous.some((request) => String(request.transactionId) === String(transaction.id) && request.status === "pending"));
    if (!requestable.length) {
      setDeleteRequestOpen(false);
      return notify(setToast, "Semua pesanan yang dipilih sudah menunggu persetujuan Pemilik.");
    }
    const requestedAt = new Date().toISOString();
    const next = [...previous, ...requestable.map((transaction) => ({ id: `DEL-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`, transactionId: transaction.id, requesterEmail: String(session.email || "").toLowerCase(), requesterName: session.name || "Karyawan", requestedAt, status: "pending" }))];
    setDeleteSubmitting(true);
    try {
      await window.WebKasirSync.saveShared(TRANSACTION_DELETE_REQUESTS_KEY, next);
      setDeleteRequests(next);
      setSelectedHistoryIds(new Set());
      setDeleteRequestOpen(false);
      notify(setToast, `Permintaan hapus untuk ${requestable.length} pesanan dikirim. Tunggu persetujuan Pemilik.`);
    } catch (error) {
      reportAppError(error.message || "Permintaan belum tersimpan. Coba lagi.");
      localStorage.setItem(TRANSACTION_DELETE_REQUESTS_KEY, JSON.stringify(previous));
      setDeleteRequests(previous);
      notify(setToast, error.message || "Permintaan belum tersimpan. Coba lagi.");
    } finally { setDeleteSubmitting(false); }
  }

  return (
    <DashboardLayout role="employee" activePage={activePage} onNavigate={setActivePage} title={PAGE_TITLES[activePage]}>
      {activePage === "order" && <div className="order" id="orderView">
        <section className="order__left">
          <PencarianKategori
            search={{ id: "searchInput", value: search, onChange: (event) => setSearch(event.target.value), placeholder: "Cari nama menu...", filterId: "clearSearch", filterLabel: "Hapus pencarian", onClear: () => setSearch(""), className: "search", showFilter: true, testId: "menu-search-input" }}
            category={{ categories: ["Semua", "Makanan", "Minuman", "Tambahan", "Paket"], selected: category, onChange: setCategory, count: `${visibleMenus.length} menu tersedia`, heading: "Kategori", containerId: "chips", className: "chips" }}
          />
          <div className="grid" id="menuGrid" data-testid="menu-grid"><DaftarKartuMenu menus={visibleMenus} onAdd={addMenu} /></div>
        </section>
        <KotakPesanan items={cartItems} total={cartTotal} onPay={openPayment} onIncrease={(id) => adjustCart(id, 1)} onDecrease={(id) => adjustCart(id, -1)} />
      </div>}

      {activePage === "history" && <main className="history content" id="historyView">
        <section className="history-stats" aria-label="Ringkasan transaksi"><article className="history-stat"><div><small>TRANSAKSI HARI INI</small><b>{employeeTransactions.length} pesanan</b></div><span className="history-stat-icon">▤</span></article><article className="history-stat"><div><small>TOTAL PENJUALAN</small><b>{rupiah(todaySales)}</b></div><span className="history-stat-icon">Rp</span></article></section>
        <section className="history-panel"><Tabel_Riwayat_karyawan rows={historyRows} selectedCount={selectedCount} selectableCount={selectableCount} onToggleSelection={toggleHistorySelection} onToggleAll={toggleAllHistory} onOpenDetail={(id) => setDetailTransaction(employeeTransactions.find((transaction) => String(transaction.id) === String(id)) || null)} onRequestDelete={openDeleteRequest} /></section>
      </main>}

      {activePage === "settings" && <AccountSettings />}
      {runtimeError && <p className="runtime-error" role="status">{runtimeError}</p>}
      {payment.open && <div className="payment-modal is-open" role="presentation" aria-hidden="false" onMouseDown={(event) => { if (event.target === event.currentTarget && payment.view !== "success") closePayment(); }} data-testid="payment-modal"><PopupPembayaran view={payment.view} total={cartTotal} purchaseType={payment.purchaseType} onlinePlatform={payment.onlinePlatform} selectedOnlinePayment={ONLINE_PAYMENT_METHODS[payment.onlinePlatform] || ""} paymentMethod={payment.paymentMethod} cashReceived={payment.cashReceived} change={Math.max(0, payment.cashReceived - cartTotal)} noncashMethod={payment.noncashMethod} bankAccount={bankAccount} qrisImage={qrisImage} receiptAfterPayment={payment.receiptAfterPayment} error={payment.error} submitting={payment.submitting} onClose={closePayment} onQrisClose={() => setPayment((current) => ({ ...current, view: "payment" }))} onSubmit={completePayment} onPurchaseTypeChange={selectPurchaseType} onPlatformChange={(platform) => setPayment((current) => ({ ...current, onlinePlatform: platform, noncashMethod: "", error: "" }))} onPaymentMethodChange={(method) => setPayment((current) => ({ ...current, paymentMethod: method, noncashMethod: method === "cash" ? "" : current.noncashMethod, error: "" }))} onCashReceivedChange={(amount) => updatePayment("cashReceived", amount)} onReceiptChange={(checked) => updatePayment("receiptAfterPayment", checked)} onShowQris={() => setPayment((current) => ({ ...current, noncashMethod: "QRIS", view: "qris", error: "" }))} onSelectTransfer={() => updatePayment("noncashMethod", "Transfer")} /></div>}
      {detailTransaction && <div className="history-detail-modal is-open" role="presentation" onMouseDown={(event) => { if (event.target === event.currentTarget) setDetailTransaction(null); }}><DetailRiwayat transaction={detailTransaction} onClose={() => setDetailTransaction(null)} onPrint={() => notify(setToast, "Fitur cetak ulang struk segera hadir (demo).")} /></div>}
      {deleteRequestOpen && <div className="history-delete-request-modal is-open" role="presentation" onMouseDown={(event) => { if (event.target === event.currentTarget && !deleteSubmitting) setDeleteRequestOpen(false); }}><DialogMintaHapus transactions={historyRows.filter((row) => selectedHistoryIds.has(String(row.transaction.id)) && !row.pending).map((row) => row.transaction)} onClose={() => !deleteSubmitting && setDeleteRequestOpen(false)} onConfirm={submitDeleteRequest} submitting={deleteSubmitting} /></div>}
      <div className={`toast${toast ? " show" : ""}`} id="toast" role="status" aria-live="polite" data-testid="toast">{toast}</div>
    </DashboardLayout>
  );
}
