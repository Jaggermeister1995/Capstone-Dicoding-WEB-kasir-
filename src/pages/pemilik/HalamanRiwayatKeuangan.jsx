import { useEffect, useMemo, useRef, useState } from "react";
import AddButton from "../../components/shared/ButtonAdd.jsx";
import Button from "../../components/shared/Button.jsx";
import CloseButton from "../../components/shared/ButtonClose.jsx";
import DatePicker from "../../components/shared/DatePicker.jsx";
import DeleteButton from "../../components/shared/ButtonDelete.jsx";
import SaveButton from "../../components/shared/ButtonSave.jsx";
import Tabel, { BarisRiwayatPemilik } from "../../components/shared/Tabel.jsx";
import { readTransactions, subscribeToTransactions } from "../../services/transactionStorage.js";
import { deleteOperatingExpenses, fetchStoreFinance, insertOperatingExpense, migrateLegacyStoreFinance, saveStorePaymentSettings } from "../../services/supabaseStoreFinance.js";
import { reportAppError, reportServiceError } from "../../services/serviceErrors.js";

const EXPENSES_KEY = "webkasir_expenses";
const QRIS_KEY = "webkasir_qris";
const BANK_KEY = "webkasir_bank_account";
const DEFAULT_QRIS = "/SVG/qris-ayam-goreng.jpeg";
const BANKS = ["BCA", "BRI", "BNI", "Mandiri", "BSI", "CIMB Niaga"];
const rupiah = (amount) => `Rp${Math.round(Number(amount) || 0).toLocaleString("id-ID")}`;
const localDateKey = (date = new Date()) => [date.getFullYear(), String(date.getMonth() + 1).padStart(2, "0"), String(date.getDate()).padStart(2, "0")].join("-");

function readExpenses() {
  try {
    const value = JSON.parse(localStorage.getItem(EXPENSES_KEY) || "[]");
    return Array.isArray(value) ? value : [];
  } catch { return []; }
}

function readEmployeeAccounts() {
  try {
    const users = JSON.parse(localStorage.getItem("webkasir_users") || "{}");
    return Object.entries(users)
      .filter(([, user]) => user && !user.deleted && user.role === "karyawan" && user.approved !== false)
      .map(([email, user]) => ({ email: email.toLowerCase(), name: user.name || email }))
      .sort((a, b) => a.name.localeCompare(b.name, "id"));
  } catch { return []; }
}

function readBankAccount() {
  try { return JSON.parse(localStorage.getItem(BANK_KEY) || "null") || null; }
  catch { return null; }
}

function formatDate(value, options = { day: "numeric", month: "short", year: "numeric" }) {
  return value ? new Date(`${value}T00:00:00`).toLocaleDateString("id-ID", options) : "—";
}

function notify(message) {
  const toast = document.getElementById("toast");
  if (!toast) return;
  toast.textContent = message;
  toast.classList.add("show");
  window.setTimeout(() => toast.classList.remove("show"), 2400);
}

function compressImage(file) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(new Error("Gambar QRIS tidak dapat dibaca."));
    reader.onload = () => {
      const image = new Image();
      image.onerror = () => reject(new Error("Gambar QRIS tidak valid."));
      image.onload = () => {
        const scale = Math.min(1, 1200 / Math.max(image.naturalWidth, image.naturalHeight));
        const canvas = document.createElement("canvas");
        canvas.width = Math.max(1, Math.round(image.naturalWidth * scale));
        canvas.height = Math.max(1, Math.round(image.naturalHeight * scale));
        const context = canvas.getContext("2d");
        if (!context) return reject(new Error("Gambar QRIS tidak dapat diproses."));
        context.drawImage(image, 0, 0, canvas.width, canvas.height);
        resolve(canvas.toDataURL("image/png"));
      };
      image.src = reader.result;
    };
    reader.readAsDataURL(file);
  });
}

function TransactionDetail({ transaction, onClose }) {
  if (!transaction) return null;
  const purchaseType = transaction.purchaseType || "Reguler";
  const channel = purchaseType === "Online" ? transaction.onlinePlatform || "Platform tidak tersedia" : "Langsung";
  return (
    <div className="owner-modal is-open" role="presentation" onMouseDown={(event) => { if (event.target === event.currentTarget) onClose(); }}>
      <section className="owner-dialog owner-transaction-dialog" role="dialog" aria-modal="true" aria-labelledby="financeDetailTitle">
        <header className="owner-dialog-heading"><div><h2 id="financeDetailTitle">Detail pesanan</h2><p>{formatDate(transaction.date, { day: "numeric", month: "long", year: "numeric" })} · {transaction.time}</p></div><b className="owner-transaction-id">{transaction.id}</b></header>
        <div className="owner-detail-columns">
          <section><h3>RINGKASAN MENU</h3>{(transaction.items || []).map((item) => <div className="owner-detail-item" key={`${item.name}-${item.price}`}><span><b>{item.name}</b><small>{item.qty} × {rupiah(item.price)}</small></span><b>{rupiah((Number(item.qty) || 0) * (Number(item.price) || 0))}</b></div>)}<div className="owner-detail-total"><b>Subtotal</b><b>{rupiah(transaction.total)}</b></div></section>
          <section><h3>RINGKASAN PEMBAYARAN</h3><div className="owner-detail-line"><span>Karyawan</span><b>{transaction.employee || "Karyawan"}</b></div><div className="owner-detail-line"><span>Tipe pembelian</span><b>{purchaseType}</b></div>{purchaseType === "Online" && <div className="owner-detail-line"><span>Platform</span><b>{channel}</b></div>}<div className="owner-detail-line"><span>Metode pembayaran</span><b>{transaction.paymentMethod || "Tidak diketahui"}</b></div><div className="owner-detail-line"><span>Total dibayar</span><b>{rupiah(transaction.total)}</b></div>{transaction.paymentMethod === "Tunai" && <><div className="owner-detail-line"><span>Uang diterima</span><b>{rupiah(transaction.cashReceived)}</b></div><div className="owner-detail-line"><span>Kembalian</span><b>{rupiah(transaction.change)}</b></div></>}</section>
        </div>
        <footer className="owner-dialog-actions"><CloseButton onClick={onClose}>Tutup</CloseButton></footer>
      </section>
    </div>
  );
}

export default function HalamanRiwayatKeuangan() {
  const [transactions, setTransactions] = useState(readTransactions);
  const [expenses, setExpenses] = useState(readExpenses);
  const [employeeAccounts, setEmployeeAccounts] = useState(readEmployeeAccounts);
  const [selectedExpenseIds, setSelectedExpenseIds] = useState(() => new Set());
  const expenseSelectAllRef = useRef(null);
  const [dateFrom, setDateFrom] = useState("");
  const [dateTo, setDateTo] = useState("");
  const [paymentFilter, setPaymentFilter] = useState("");
  const [employeeFilter, setEmployeeFilter] = useState("");
  const [qrisImage, setQrisImage] = useState(() => localStorage.getItem(QRIS_KEY) || null);
  const [bankAccount, setBankAccount] = useState(readBankAccount);
  const [dialog, setDialog] = useState(null);
  const [expenseDraft, setExpenseDraft] = useState(() => ({ date: localDateKey(), note: "", amount: "" }));
  const [accountDraft, setAccountDraft] = useState({ bank: "", number: "", owner: "" });
  const [qrisDraft, setQrisDraft] = useState("");
  const [error, setError] = useState("");

  useEffect(() => {
    const unsubscribeTransactions = subscribeToTransactions(setTransactions);
    let active = true;
    (async () => {
      try {
        await migrateLegacyStoreFinance({ expenses: readExpenses(), qrisImage: localStorage.getItem(QRIS_KEY) || DEFAULT_QRIS, bankAccount: readBankAccount() });
        const finance = await fetchStoreFinance();
        if (!active) return;
        setExpenses(finance.expenses);
        setQrisImage(finance.qrisImage);
        setBankAccount(finance.bankAccount);
      } catch (financeError) {
        if (active) reportServiceError("store-finance", financeError.message || "Data keuangan belum dapat dimuat dari Supabase.", () => window.location.reload());
      }
    })();
    const refresh = () => {
      setEmployeeAccounts(readEmployeeAccounts());
      fetchStoreFinance().then((finance) => {
        if (!active) return;
        setExpenses(finance.expenses);
        setQrisImage(finance.qrisImage);
        setBankAccount(finance.bankAccount);
      }).catch((financeError) => {
        if (active) reportServiceError("store-finance", financeError.message || "Data keuangan toko belum dapat dimuat.", refresh);
      });
    };
    const onStorage = (event) => {
      if (!event.key || ["webkasir_transactions", "webkasir_users", EXPENSES_KEY, QRIS_KEY, BANK_KEY].includes(event.key)) refresh();
    };
    const onTransactionsChange = () => setTransactions(readTransactions());
    window.addEventListener("storage", onStorage);
    window.addEventListener("webkasir-transactions-change", onTransactionsChange);
    window.addEventListener("focus", refresh);
    document.addEventListener("visibilitychange", refresh);
    return () => {
      active = false;
      window.removeEventListener("storage", onStorage);
      window.removeEventListener("webkasir-transactions-change", onTransactionsChange);
      window.removeEventListener("focus", refresh);
      document.removeEventListener("visibilitychange", refresh);
      unsubscribeTransactions();
    };
  }, []);

  useEffect(() => {
    if (!dialog) return undefined;
    document.body.classList.add("owner-modal-open");
    const onKeyDown = (event) => { if (event.key === "Escape") setDialog(null); };
    window.addEventListener("keydown", onKeyDown);
    return () => {
      document.body.classList.remove("owner-modal-open");
      window.removeEventListener("keydown", onKeyDown);
    };
  }, [dialog]);

  const periodTransactions = useMemo(() => transactions.filter((transaction) => (!dateFrom || transaction.date >= dateFrom) && (!dateTo || transaction.date <= dateTo)), [transactions, dateFrom, dateTo]);
  const periodExpenses = useMemo(() => expenses.filter((expense) => (!dateFrom || expense.date >= dateFrom) && (!dateTo || expense.date <= dateTo)), [expenses, dateFrom, dateTo]);
  const paymentMethods = useMemo(() => {
    const available = [...new Set(transactions.map((transaction) => transaction.paymentMethod || "Tidak diketahui"))];
    const preferred = ["QRIS", "Tunai", "Transfer"];
    return [...preferred.filter((method) => available.includes(method)), ...available.filter((method) => !preferred.includes(method)).sort((a, b) => a.localeCompare(b, "id"))];
  }, [transactions]);
  const selectedEmployee = employeeAccounts.find((employee) => employee.email === employeeFilter);
  const financeRows = useMemo(() => periodTransactions
    .filter((transaction) => (!paymentFilter || transaction.paymentMethod === paymentFilter)
      && (!employeeFilter || (transaction.employeeEmail
        ? transaction.employeeEmail.toLowerCase() === employeeFilter
        : transaction.employee?.trim().toLocaleLowerCase("id-ID") === selectedEmployee?.name.trim().toLocaleLowerCase("id-ID"))))
    .sort((a, b) => `${b.date} ${b.time}`.localeCompare(`${a.date} ${a.time}`)), [periodTransactions, paymentFilter, employeeFilter, selectedEmployee]);
  const ledgerEntries = useMemo(() => [
    ...periodTransactions.map((transaction) => ({
      id: `income-${transaction.id}`,
      date: transaction.date,
      time: transaction.time || "",
      timestamp: new Date(`${transaction.date}T${(transaction.time || "00:00").replace(/\./g, ":")}:00`).getTime(),
      type: "Pemasukan",
      description: `Pesanan ${transaction.id}`,
      employee: transaction.employee || "Karyawan",
      paymentMethod: transaction.paymentMethod || "Tidak diketahui",
      amount: Number(transaction.total) || 0,
    })),
    ...periodExpenses.map((expense) => ({
      id: `expense-${expense.id}`,
      date: expense.date,
      time: expense.createdAt ? new Date(expense.createdAt).toLocaleTimeString("id-ID", { hour: "2-digit", minute: "2-digit", hour12: false }) : "",
      timestamp: expense.createdAt ? new Date(expense.createdAt).getTime() : new Date(`${expense.date}T00:00:00`).getTime(),
      type: "Pengeluaran",
      description: expense.note,
      employee: "-",
      paymentMethod: "-",
      amount: -(Number(expense.amount) || 0),
    })),
  ].sort((a, b) => b.timestamp - a.timestamp), [periodTransactions, periodExpenses]);
  const periodTotal = periodTransactions.reduce((sum, transaction) => sum + Number(transaction.total || 0), 0);
  const cashTransactions = periodTransactions.filter((transaction) => transaction.paymentMethod === "Tunai");
  const noncashTransactions = periodTransactions.filter((transaction) => transaction.paymentMethod !== "Tunai");
  const cashTotal = cashTransactions.reduce((sum, transaction) => sum + Number(transaction.total || 0), 0);
  const noncashTotal = noncashTransactions.reduce((sum, transaction) => sum + Number(transaction.total || 0), 0);
  const totalIncome = periodTotal;
  const totalExpenses = periodExpenses.reduce((sum, expense) => sum + Number(expense.amount || 0), 0);
  const balance = totalIncome - totalExpenses;
  const sortedExpenses = [...periodExpenses].sort((a, b) => `${b.date} ${b.createdAt || ""}`.localeCompare(`${a.date} ${a.createdAt || ""}`));
  const selectedExpenseCount = sortedExpenses.filter((expense) => selectedExpenseIds.has(String(expense.id))).length;
  const allExpensesSelected = sortedExpenses.length > 0 && selectedExpenseCount === sortedExpenses.length;

  useEffect(() => {
    if (expenseSelectAllRef.current) expenseSelectAllRef.current.indeterminate = selectedExpenseCount > 0 && !allExpensesSelected;
  }, [selectedExpenseCount, allExpensesSelected]);

  function toggleExpenseSelection(id, checked) {
    setSelectedExpenseIds((current) => {
      const next = new Set(current);
      if (checked) next.add(String(id));
      else next.delete(String(id));
      return next;
    });
  }

  function toggleAllExpenses(checked) {
    setSelectedExpenseIds((current) => {
      const next = new Set(current);
      sortedExpenses.forEach((expense) => checked ? next.add(String(expense.id)) : next.delete(String(expense.id)));
      return next;
    });
  }

  function cyclePaymentFilter() {
    const options = [...paymentMethods, ""];
    setPaymentFilter((current) => options[(options.indexOf(current) + 1) % options.length]);
  }

  function cycleEmployeeFilter() {
    const options = [...employeeAccounts.map((employee) => employee.email), ""];
    setEmployeeFilter((current) => options[(options.indexOf(current) + 1) % options.length]);
  }

  async function deleteSelectedExpenses() {
    if (!selectedExpenseIds.size) return;
    const ids = [...selectedExpenseIds];
    try {
      await deleteOperatingExpenses(ids);
      setExpenses((current) => current.filter((expense) => !selectedExpenseIds.has(String(expense.id))));
      setSelectedExpenseIds(new Set());
      notify(`${ids.length} pengeluaran dihapus.`);
      setError("");
    } catch (financeError) { reportAppError(financeError.message || "Pengeluaran belum dapat dihapus."); setError(financeError.message || "Pengeluaran belum dapat dihapus."); }
  }

  function openExpenseDialog() {
    setExpenseDraft({ date: localDateKey(), note: "", amount: "" });
    setError("");
    setDialog("expense");
  }

  async function saveExpense(event) {
    event.preventDefault();
    const amount = Number(expenseDraft.amount);
    if (!expenseDraft.date || !expenseDraft.note.trim() || !(amount > 0)) {
      setError("Lengkapi tanggal, catatan, dan nominal pengeluaran.");
      return;
    }
    try {
      const saved = await insertOperatingExpense({ id: `EXP-${Date.now()}`, date: expenseDraft.date, note: expenseDraft.note.trim(), amount });
      setExpenses((current) => [...current, saved]);
      setSelectedExpenseIds(new Set());
      setDialog(null);
      setError("");
      notify("Pengeluaran berhasil dicatat.");
    } catch (financeError) { reportAppError(financeError.message || "Pengeluaran belum dapat disimpan."); setError(financeError.message || "Pengeluaran belum dapat disimpan."); }
  }

  function openAccountDialog() {
    setAccountDraft(bankAccount || { bank: "", number: "", owner: "" });
    setError("");
    setDialog("account");
  }

  async function saveAccount(event) {
    event.preventDefault();
    const number = accountDraft.number.trim();
    const owner = accountDraft.owner.trim();
    if (!/^\d{6,30}$/.test(number)) return setError("Masukkan nomor rekening yang valid (6–30 digit).");
    if (!owner) return setError("Nama pemilik rekening wajib diisi.");
    const next = { bank: accountDraft.bank, number, owner };
    try {
      await saveStorePaymentSettings({ qrisImage, bankAccount: next });
      setBankAccount(next);
      localStorage.removeItem(QRIS_KEY);
      localStorage.removeItem(BANK_KEY);
      window.dispatchEvent(new CustomEvent("webkasir:payment-settings-change"));
      setDialog(null);
      setError("");
      notify("Informasi rekening berhasil disimpan.");
    } catch (financeError) { reportAppError(financeError.message || "Informasi rekening belum dapat disimpan."); setError(financeError.message || "Informasi rekening belum dapat disimpan."); }
  }

  async function chooseQris(event) {
    const file = event.target.files?.[0];
    event.target.value = "";
    if (!file) return;
    if (!/^image\/(png|jpeg)$/.test(file.type) || file.size > 5 * 1024 * 1024) {
      setError("Pilih gambar PNG/JPG dengan ukuran maksimal 5 MB.");
      return;
    }
    try {
      setQrisDraft(await compressImage(file));
      setError("");
    } catch (imageError) {
      reportAppError(imageError.message || "Gambar QRIS tidak dapat diproses.");
      setError(imageError.message || "Gambar QRIS tidak dapat diproses.");
    }
  }

  async function saveQris() {
    if (!qrisDraft) return setError("Pilih gambar QRIS terlebih dahulu.");
    try {
      await saveStorePaymentSettings({ qrisImage: qrisDraft, bankAccount });
      setQrisImage(qrisDraft);
      localStorage.removeItem(QRIS_KEY);
      localStorage.removeItem(BANK_KEY);
      window.dispatchEvent(new CustomEvent("webkasir:payment-settings-change"));
      setDialog(null);
      setError("");
      notify("Gambar QRIS berhasil diperbarui.");
    } catch (financeError) { reportAppError(financeError.message || "Gambar QRIS belum dapat disimpan."); setError(financeError.message || "Gambar QRIS belum dapat disimpan."); }
  }

  async function deleteQris() {
    if (!qrisImage || !window.confirm("Hapus QRIS toko? QRIS tidak akan tersedia untuk pembayaran non-tunai.")) return;
    try {
      await saveStorePaymentSettings({ qrisImage: null, bankAccount });
      setQrisImage(null);
      setQrisDraft("");
      localStorage.removeItem(QRIS_KEY);
      localStorage.removeItem(BANK_KEY);
      window.dispatchEvent(new CustomEvent("webkasir:payment-settings-change"));
      if (dialog === "qris-preview" || dialog === "qris-edit") setDialog(null);
      setError("");
      notify("QRIS toko berhasil dihapus.");
    } catch (financeError) {
      reportAppError(financeError.message || "QRIS toko belum dapat dihapus.");
      setError(financeError.message || "QRIS toko belum dapat dihapus.");
    }
  }

  async function deleteBankAccount() {
    if (!bankAccount || !window.confirm("Hapus nomor rekening toko? Pembayaran transfer tidak akan tersedia.")) return;
    try {
      await saveStorePaymentSettings({ qrisImage, bankAccount: null });
      setBankAccount(null);
      localStorage.removeItem(QRIS_KEY);
      localStorage.removeItem(BANK_KEY);
      window.dispatchEvent(new CustomEvent("webkasir:payment-settings-change"));
      if (dialog === "account") setDialog(null);
      setError("");
      notify("Nomor rekening toko berhasil dihapus.");
    } catch (financeError) {
      reportAppError(financeError.message || "Nomor rekening belum dapat dihapus.");
      setError(financeError.message || "Nomor rekening belum dapat dihapus.");
    }
  }

  function openQrisDialog(mode) {
    setQrisDraft("");
    setError("");
    setDialog(mode);
  }

  function saveFinanceToExcel() {
    const columns = ["Jenis", "Tanggal", "Waktu", "No. pesanan", "Karyawan", "Tipe pembelian", "Platform", "Metode pembayaran", "Keterangan", "Nominal (Rp)"];
    const escapeCell = (value) => {
      if (typeof value === "number" && Number.isFinite(value)) return String(value);
      const text = String(value ?? "");
      const safeText = /^[=+@\-]/.test(text) ? `'${text}` : text;
      return `"${safeText.replaceAll('"', '""')}"`;
    };
    const rows = [
      columns,
      ...financeRows.map((transaction) => [
        "Pemasukan",
        transaction.date,
        transaction.time,
        transaction.id,
        transaction.employee || "Karyawan",
        transaction.purchaseType || "Reguler",
        transaction.purchaseType === "Online" ? transaction.onlinePlatform || "" : "",
        transaction.paymentMethod || "",
        "",
        Number(transaction.total) || 0,
      ]),
      ...sortedExpenses.map((expense) => ["Pengeluaran", expense.date, "", "", "", "", "", "", expense.note, -(Number(expense.amount) || 0)]),
    ];
    const csv = `sep=;\r\n${rows.map((row) => row.map(escapeCell).join(";")).join("\r\n")}`;
    const blob = new Blob(["\uFEFF", csv], { type: "text/csv;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = `riwayat-keuangan-${dateFrom || "semua"}-sampai-${dateTo || "semua"}.csv`;
    document.body.append(link);
    link.click();
    link.remove();
    window.setTimeout(() => URL.revokeObjectURL(url), 1000);
  }

  return (
    <main className="content owner-finance">
      <header className="finance-range-header">
        <div className="finance-range-fields">
          <DatePicker id="financeDateFrom" label="Dari" value={dateFrom} onChange={(event) => { setDateFrom(event.target.value); setSelectedExpenseIds(new Set()); }} max={dateTo || undefined} className="finance-range-field" inputClassName="finance-range-input" />
          <span aria-hidden="true">/</span>
          <DatePicker id="financeDateTo" label="Sampai" value={dateTo} onChange={(event) => { setDateTo(event.target.value); setSelectedExpenseIds(new Set()); }} min={dateFrom || undefined} className="finance-range-field" inputClassName="finance-range-input" />
          <Button type="button" className="finance-export-button" onClick={saveFinanceToExcel}>Simpan data ke Excel</Button>
        </div>
      </header>
      <section className="finance-overview" aria-label="Ringkasan pemasukan dan kas toko">
        <div className="finance-overview-top">
          <div className="finance-overview-metric"><small>Aktivitas Pemasukan</small><strong>{rupiah(periodTotal)}</strong><p>{periodTransactions.length} transaksi pada periode ini</p></div>
          <div className="finance-overview-metric"><small>Aktivitas Pengeluaran</small><strong>{rupiah(totalExpenses)}</strong><p>{periodExpenses.length} pengeluaran pada periode ini</p></div>
          <div className="finance-overview-metric"><small>Aktivitas Pembayaran Tunai</small><strong>{rupiah(cashTotal)}</strong><p>{cashTransactions.length} transaksi</p></div>
          <div className="finance-overview-metric"><small>Aktivitas Pembayaran Non Tunai</small><strong>{rupiah(noncashTotal)}</strong><p>{noncashTransactions.length} transaksi · QRIS, transfer, dan merchant online</p></div>
        </div>
        <div className="finance-overview-horizontal-divider" />
        <div className="finance-balance-summary"><small>Total omzet Anda dikurangi aktivitas pengeluaran</small><strong className={balance < 0 ? "is-negative" : undefined}>{balance < 0 ? `− ${rupiah(Math.abs(balance))}` : rupiah(balance)}</strong></div>
      </section>

      <Tabel
        columns={["TANGGAL & WAKTU", "AKTIVITAS", "KETERANGAN", "KARYAWAN", "PEMBAYARAN", "NOMINAL"]}
        tableClassName="owner-table transaction-table finance-ledger-table"
        scrollClassName="owner-table-scroll transaction-table-scroll"
        ariaLabel="Aktivitas pemasukan dan pengeluaran"
        panelClassName="owner-panel transaction-table-panel finance-ledger-panel"
        title="Aktivitas Keuangan"
        description="Pemasukan dan pengeluaran dalam urutan waktu."
        countText={`Menampilkan ${ledgerEntries.length.toLocaleString("id-ID")} aktivitas`}
      >
        <tbody>{ledgerEntries.length ? ledgerEntries.map((entry) => (
          <tr key={entry.id}>
            <td className="transaction-date"><span>{formatDate(entry.date)}</span><time>{entry.time || "-"}</time></td>
            <td><span className={entry.type === "Pemasukan" ? "ledger-income" : "ledger-expense"}>{entry.type}</span></td>
            <td>{entry.description}</td>
            <td>{entry.employee}</td>
            <td>{entry.paymentMethod}</td>
            <td className="transaction-total"><b>{entry.amount < 0 ? "− " : "+ "}{rupiah(Math.abs(entry.amount))}</b></td>
          </tr>
        )) : <tr><td className="finance-empty" colSpan="6">Belum ada aktivitas pada periode ini.</td></tr>}</tbody>
      </Tabel>

      <Tabel
        columns={["TANGGAL & WAKTU", "NO. PESANAN", {
          key: "employee",
          label: <button type="button" className="transaction-filter-button" aria-label={`Filter Karyawan: ${selectedEmployee?.name || "semua"}. Klik untuk mengganti pilihan.`} aria-pressed={Boolean(employeeFilter)} onClick={cycleEmployeeFilter}>KARYAWAN: {selectedEmployee?.name || "SEMUA"} <span aria-hidden="true">⌄</span></button>,
        }, "TIPE PEMBELIAN", {
          key: "payment-method",
          label: <button type="button" className="transaction-filter-button" aria-label={`Filter metode pembayaran: ${paymentFilter || "semua"}. Klik untuk mengganti pilihan.`} aria-pressed={Boolean(paymentFilter)} onClick={cyclePaymentFilter}>PEMBAYARAN: {paymentFilter || "SEMUA"} <span aria-hidden="true">⌄</span></button>,
        }, "TOTAL"]}
        tableClassName="owner-table transaction-table"
        scrollClassName="owner-table-scroll transaction-table-scroll"
        ariaLabel="Daftar pemasukan dan transaksi"
        panelClassName="owner-panel transaction-table-panel"
        title="Aktivitas Pemasukan"
        countId="ownerTransactionCount"
        countText={`Menampilkan ${financeRows.length.toLocaleString("id-ID")} transaksi pemasukan`}
      >
        <tbody>
          <BarisRiwayatPemilik transactions={financeRows} onOpenDetail={(id) => setDialog({ type: "detail", id })} />
        </tbody>
      </Tabel>

      <section className="owner-panel expense-activity">
        <header className="owner-panel-heading"><div><h2>Aktivitas Pengeluaran</h2><p id="ownerExpenseCount" aria-live="polite">Menampilkan {sortedExpenses.length.toLocaleString("id-ID")} transaksi pengeluaran</p></div></header>
        <Tabel columns={["TANGGAL", "CATATAN PENGELUARAN", "NOMINAL"]} tableClassName="owner-table expense-table" scrollClassName="owner-table-scroll" ariaLabel="Aktivitas pengeluaran" selectAllId="selectAllExpenses" selectAllLabel="Pilih semua pengeluaran" selectAllProps={{ ref: expenseSelectAllRef, checked: allExpensesSelected, onChange: (event) => toggleAllExpenses(event.target.checked) }}>
          <tbody>{sortedExpenses.length ? sortedExpenses.map((expense) => <tr key={expense.id}><td className="expense-select-cell"><input type="checkbox" aria-label={`Pilih pengeluaran ${expense.note}`} checked={selectedExpenseIds.has(String(expense.id))} onChange={(event) => toggleExpenseSelection(expense.id, event.target.checked)} /></td><td>{formatDate(expense.date)}</td><td>{expense.note}</td><td><b className="expense-amount">− {rupiah(expense.amount)}</b></td></tr>) : <tr><td className="finance-empty" colSpan="4">Belum ada pengeluaran yang dicatat.</td></tr>}</tbody>
        </Tabel>
        <footer className="product-footer expense-footer"><div className="product-footer-info"><span aria-live="polite">{selectedExpenseCount} pengeluaran dipilih</span></div><div className="expense-footer-actions"><DeleteButton disabled={!selectedExpenseCount} onClick={deleteSelectedExpenses}>Hapus pengeluaran</DeleteButton><AddButton onClick={openExpenseDialog}>Tambah pengeluaran</AddButton></div></footer>
      </section>

      <section className="owner-panel finance-settings">
        <header className="owner-panel-heading"><div><h2>Pengaturan pembayaran</h2><p>Metode pembayaran yang tersedia untuk pelanggan.</p></div></header>
        <div className="finance-settings-grid">
          <article className="finance-setting-card"><div className="finance-setting-heading"><div><h3>QRIS toko</h3><p>QR ini tampil pada popup pembayaran non-tunai.</p></div><span className="finance-setting-icon" aria-hidden="true">▦</span></div>{qrisImage ? <button className="finance-qris-preview" type="button" onClick={() => openQrisDialog("qris-preview")}><img src={qrisImage} alt="" /><span><b>QRIS TOKO</b><small>Ayam Goreng Bawang Putih Bu Ningsih</small></span></button> : <div className="finance-qris-preview finance-setting-empty"><span><b>QRIS belum ditambahkan</b><small>Tambahkan gambar agar pelanggan dapat membayar dengan QRIS.</small></span></div>}<footer><small>{qrisImage ? "Tekan QRIS untuk melihat gambar." : "QRIS tidak tersedia saat ini."}</small><span className="finance-setting-actions"><Button type="button" className="finance-text-btn" onClick={() => openQrisDialog("qris-edit")}>{qrisImage ? "Ganti QRIS" : "Tambah QRIS"}</Button><DeleteButton disabled={!qrisImage} onClick={deleteQris}>Hapus QRIS</DeleteButton></span></footer></article>
          <article className="finance-setting-card"><div className="finance-setting-heading"><div><h3>Rekening transfer</h3><p>Informasi rekening yang muncul di popup pembayaran.</p></div><span className="finance-setting-icon" aria-hidden="true">▤</span></div><div className={`finance-account-preview${bankAccount ? "" : " finance-setting-empty"}`}>{bankAccount ? <><span className="finance-bank-badge">{bankAccount.bank || "BANK"}</span><span className="finance-account-number"><small>NOMOR REKENING</small><b>{bankAccount.number}</b></span><b className="finance-account-owner">a.n. {bankAccount.owner || "Pemilik"}</b></> : <span><b>Rekening belum ditambahkan</b><small>Tambahkan rekening agar pelanggan dapat membayar lewat transfer.</small></span>}</div><footer><small>{bankAccount ? "Rekening transfer tersedia untuk pelanggan." : "Transfer tidak tersedia saat ini."}</small><span className="finance-setting-actions"><Button type="button" className="finance-text-btn" onClick={openAccountDialog}>{bankAccount ? "Ubah rekening" : "Tambah rekening"}</Button><DeleteButton disabled={!bankAccount} onClick={deleteBankAccount}>Hapus rekening</DeleteButton></span></footer></article>
        </div>
      </section>

      {dialog === "expense" && <div className="owner-modal is-open" role="presentation" onMouseDown={(event) => { if (event.target === event.currentTarget) setDialog(null); }}><section className="owner-dialog expense-dialog" role="dialog" aria-modal="true" aria-labelledby="expenseTitle"><header className="owner-dialog-heading"><div><h2 id="expenseTitle">Tambah Pengeluaran</h2><p>Catat pengeluaran operasional toko.</p></div></header><form onSubmit={saveExpense}><DatePicker id="expenseDate" label="Tanggal" value={expenseDraft.date} onChange={(event) => setExpenseDraft({ ...expenseDraft, date: event.target.value })} required className="owner-form-field" inputClassName="finance-form-input" /><label className="owner-form-field">Catatan pengeluaran<input className="finance-form-input" type="text" maxLength="120" required placeholder="Contoh: Beli bahan baku" value={expenseDraft.note} onChange={(event) => setExpenseDraft({ ...expenseDraft, note: event.target.value })} /></label><label className="owner-form-field">Nominal<div className="owner-price-input"><span>Rp</span><input type="number" min="1" step="1" required placeholder="0" value={expenseDraft.amount} onChange={(event) => setExpenseDraft({ ...expenseDraft, amount: event.target.value })} /></div></label><p className="owner-form-error" role="alert">{error}</p><footer className="owner-dialog-actions"><CloseButton onClick={() => setDialog(null)}>Batal</CloseButton><SaveButton>Simpan</SaveButton></footer></form></section></div>}

      {dialog === "account" && <div className="owner-modal is-open" role="presentation" onMouseDown={(event) => { if (event.target === event.currentTarget) setDialog(null); }}><section className="owner-dialog finance-account-dialog" role="dialog" aria-modal="true" aria-labelledby="accountTitle"><header className="owner-dialog-heading"><div><h2 id="accountTitle">{bankAccount ? "Ubah rekening" : "Tambah rekening"}</h2><p>Masukkan informasi rekening untuk pembayaran transfer.</p></div></header><form onSubmit={saveAccount}><label className="owner-form-field">Pilih bank<select className="finance-form-input" value={accountDraft.bank} onChange={(event) => setAccountDraft({ ...accountDraft, bank: event.target.value })} required><option value="">Pilih bank</option>{BANKS.map((bank) => <option key={bank} value={bank}>{bank}</option>)}</select></label><label className="owner-form-field">Nomor rekening<input className="finance-form-input" inputMode="numeric" maxLength="30" value={accountDraft.number} onChange={(event) => setAccountDraft({ ...accountDraft, number: event.target.value })} required placeholder="Masukkan nomor rekening" /></label><label className="owner-form-field">Atas nama rekening<input className="finance-form-input" maxLength="70" value={accountDraft.owner} onChange={(event) => setAccountDraft({ ...accountDraft, owner: event.target.value })} required placeholder="Masukkan nama pemilik rekening" /></label><p className="owner-form-error" role="alert">{error}</p><footer className="owner-dialog-actions"><CloseButton onClick={() => setDialog(null)}>Batal</CloseButton><SaveButton>Simpan</SaveButton></footer></form></section></div>}

      {dialog === "qris-preview" && qrisImage && <div className="owner-modal is-open" role="presentation" onMouseDown={(event) => { if (event.target === event.currentTarget) setDialog(null); }}><section className="owner-dialog finance-qris-dialog" role="dialog" aria-modal="true" aria-labelledby="qrisPreviewTitle"><header className="owner-dialog-heading"><div><h2 id="qrisPreviewTitle">QRIS toko</h2><p>Ayam Goreng Bawang Putih Bu Ningsih</p></div></header><img className="finance-qris-large" src={qrisImage} alt="Kode QRIS toko" /><footer className="owner-dialog-actions"><CloseButton onClick={() => setDialog(null)}>Tutup</CloseButton></footer></section></div>}

      {dialog === "qris-edit" && <div className="owner-modal is-open" role="presentation" onMouseDown={(event) => { if (event.target === event.currentTarget) setDialog(null); }}><section className="owner-dialog finance-qris-dialog" role="dialog" aria-modal="true" aria-labelledby="qrisEditTitle"><header className="owner-dialog-heading"><div><h2 id="qrisEditTitle">Ganti QRIS</h2><p>Pratinjau gambar yang akan digunakan pada pembayaran.</p></div></header><label className="finance-qris-drop"><input type="file" accept="image/png,image/jpeg" hidden onChange={chooseQris} /><img src={qrisDraft || qrisImage} alt="Pratinjau QRIS" /><span><b>Pilih gambar QRIS</b><small>Unggah gambar QRIS toko (PNG/JPG, maksimal 5 MB)</small></span></label><p className="owner-form-error" role="alert">{error}</p><footer className="owner-dialog-actions"><CloseButton onClick={() => setDialog(null)}>Batal</CloseButton><Button variant="primary" className="owner-primary-btn" type="button" onClick={saveQris}>Simpan</Button></footer></section></div>}

      {dialog?.type === "detail" && <TransactionDetail transaction={transactions.find((item) => String(item.id) === String(dialog.id))} onClose={() => setDialog(null)} />}
    </main>
  );
}
