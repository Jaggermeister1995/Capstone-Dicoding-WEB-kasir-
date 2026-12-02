const DAYS = ["Sen", "Sel", "Rab", "Kam", "Jum", "Sab", "Min"];
const TRANSACTION_DELETE_REQUESTS_KEY = "webkasir_transaction_delete_requests";
const SUMMARY_RANGES = {
  today: { days: 1, sub: "Omzet hari ini" },
  week: { days: 7, sub: "Omzet · 7 hari terakhir" },
  month: { days: 30, sub: "Omzet · 30 hari terakhir" },
};
let selectedSummaryRange = "today";

function renderChart(el, values, opts) {
  const max = opts.max;
  const lines = opts.lines.map((v) => `<div class="gl" style="bottom:${(v / max) * 100}%"><span>${v >= 1000000 ? "1,0 jt" : v / 1000 + " rb"}</span></div>`).join("");
  const bars = values.map((v, i) => `
    <div class="bar-col">
      <span class="tip" style="bottom:${(v / max) * 100}%">${rupiah(v)}</span>
      <div class="bar ${opts.pink ? "bar--pink" : ""} ${opts.sel === i ? "bar--sel" : ""}" style="height:${(v / max) * 100}%"></div>
      <em>${opts.labels?.[i] || DAYS[i]}</em>
    </div>`).join("");
  el.innerHTML = lines + `<div class="bars">${bars}</div>`;
}

function applyRange(key) {
  selectedSummaryRange = key;
  const range = SUMMARY_RANGES[key] || SUMMARY_RANGES.today;
  const today = new Date();
  today.setHours(0, 0, 0, 0);
  const start = new Date(today);
  start.setDate(start.getDate() - range.days + 1);
  const previousStart = new Date(start);
  previousStart.setDate(previousStart.getDate() - range.days);
  const previousEnd = new Date(start);
  previousEnd.setDate(previousEnd.getDate() - 1);
  const currentRows = ownerTransactions().filter((transaction) => transaction.date >= dateInputKey(start) && transaction.date <= dateInputKey(today));
  const previousRows = ownerTransactions().filter((transaction) => transaction.date >= dateInputKey(previousStart) && transaction.date <= dateInputKey(previousEnd));
  const currentTotal = currentRows.reduce((sum, transaction) => sum + Number(transaction.total || 0), 0);
  const previousTotal = previousRows.reduce((sum, transaction) => sum + Number(transaction.total || 0), 0);
  const currentAverage = currentRows.length ? currentTotal / currentRows.length : 0;
  const previousAverage = previousRows.length ? previousTotal / previousRows.length : 0;
  const growth = (current, previous) => previous ? `${(((current - previous) / previous) * 100).toFixed(1).replace(".", ",")}%` : current ? "100,0%" : "0,0%";
  document.getElementById("rangeSub").textContent = range.sub;
  document.getElementById("statTotal").textContent = rupiah(currentTotal);
  document.getElementById("statOrders").textContent = currentRows.length;
  document.getElementById("statAvg").textContent = rupiah(currentAverage);
  document.getElementById("chgTotal").textContent = growth(currentTotal, previousTotal);
  document.getElementById("chgOrders").textContent = growth(currentRows.length, previousRows.length);
  document.getElementById("chgAvg").textContent = growth(currentAverage, previousAverage);
}

const predSelect = document.getElementById("predSelect");
for (let i = 1; i <= 30; i++) {
  const d = new Date();
  d.setDate(d.getDate() + i);
  const opt = document.createElement("option");
  opt.value = i;
  opt.dataset.dow = (d.getDay() + 6) % 7;
  opt.textContent = d.toLocaleDateString("id-ID", { day: "numeric", month: "long", year: "numeric" });
  predSelect.appendChild(opt);
}

function applyPrediction() {
  const i = Number(predSelect.value);
  const dow = Number(predSelect.selectedOptions[0].dataset.dow);
  const today = new Date();
  today.setHours(0, 0, 0, 0);
  const start = new Date(today);
  start.setDate(start.getDate() - 29);
  const rows = ownerTransactions().filter((transaction) => transaction.date >= dateInputKey(start) && transaction.date <= dateInputKey(today));
  const totalsByDate = new Map();
  rows.forEach((transaction) => totalsByDate.set(transaction.date, (totalsByDate.get(transaction.date) || 0) + Number(transaction.total || 0)));
  const weekdayTotals = Array(7).fill(0);
  const weekdayDays = Array(7).fill(0);
  for (let offset = 0; offset < 30; offset++) {
    const day = new Date(start);
    day.setDate(day.getDate() + offset);
    const weekday = (day.getDay() + 6) % 7;
    weekdayTotals[weekday] += totalsByDate.get(dateInputKey(day)) || 0;
    weekdayDays[weekday] += 1;
  }
  const prediction = weekdayTotals.map((total, index) => weekdayDays[index] ? total / weekdayDays[index] : 0);
  const est = prediction[dow] || 0;
  const max = Math.max(250000, Math.ceil(Math.max(...prediction) / 250000) * 250000);
  document.getElementById("predValue").textContent = rupiah(est);
  renderChart(document.getElementById("predChart"), prediction, { max, lines: [max / 4, max / 2, max * 3 / 4], pink: true, sel: dow });
}

function renderActualChart() {
  const today = new Date();
  today.setHours(0, 0, 0, 0);
  const days = Array.from({ length: 7 }, (_, index) => {
    const date = new Date(today);
    date.setDate(date.getDate() - 6 + index);
    return date;
  });
  const totals = new Map();
  ownerTransactions().forEach((transaction) => totals.set(transaction.date, (totals.get(transaction.date) || 0) + Number(transaction.total || 0)));
  const values = days.map((date) => totals.get(dateInputKey(date)) || 0);
  const max = Math.max(250000, Math.ceil(Math.max(...values) / 250000) * 250000);
  renderChart(document.getElementById("actualChart"), values, {
    max,
    lines: [max / 4, max / 2, max * 3 / 4],
    labels: days.map((date) => DAYS[(date.getDay() + 6) % 7]),
  });
}

function renderPaymentSummary() {
  const today = dateInputKey(new Date());
  const rows = ownerTransactions().filter((transaction) => transaction.date === today);
  const counts = { cash: 0, qris: 0, transfer: 0 };
  rows.forEach((transaction) => {
    if (transaction.paymentMethod === "Tunai") counts.cash++;
    else if (transaction.paymentMethod === "QRIS") counts.qris++;
    else counts.transfer++;
  });
  const share = (count) => rows.length ? `${Math.round(count / rows.length * 100)}%` : "0%";
  document.getElementById("donutCount").textContent = rows.length;
  document.getElementById("payTotal").textContent = rupiah(rows.reduce((sum, transaction) => sum + Number(transaction.total || 0), 0));
  document.getElementById("paymentCashShare").textContent = share(counts.cash);
  document.getElementById("paymentQrisShare").textContent = share(counts.qris);
  document.getElementById("paymentTransferShare").textContent = share(counts.transfer);
  const cashEnd = counts.cash / (rows.length || 1) * 100;
  const qrisEnd = cashEnd + counts.qris / (rows.length || 1) * 100;
  document.querySelector(".donut").style.background = rows.length
    ? `conic-gradient(var(--maroon-2) 0 ${cashEnd}%, var(--pink) ${cashEnd}% ${qrisEnd}%, #e8ddd7 ${qrisEnd}% 100%)`
    : "conic-gradient(#eee7e3 0 100%)";
}

function renderOwnerSummary() {
  applyRange(selectedSummaryRange);
  renderActualChart();
  renderPaymentSummary();
  if (predSelect.options.length) applyPrediction();
}

document.getElementById("rangeSelect").addEventListener("change", (e) => applyRange(e.target.value));
predSelect.addEventListener("change", applyPrediction);
renderOwnerSummary();

const OWNER_PRODUCTS_KEY = "webkasir_products";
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
let productFilter = "Semua";
let productDraft = {};
let cropState = null;
let qrisDraft = null;

function loadProducts() {
  try {
    const saved = JSON.parse(localStorage.getItem(OWNER_PRODUCTS_KEY) || "null");
    return Array.isArray(saved) ? saved : DEFAULT_PRODUCTS.map((product) => ({ ...product }));
  } catch (e) { return DEFAULT_PRODUCTS.map((product) => ({ ...product })); }
}

function saveProducts(products) {
  localStorage.setItem(OWNER_PRODUCTS_KEY, JSON.stringify(products));
  window.WebKasirSync.saveProducts(products).catch(() => showToast("Perubahan belum tersinkron. Pastikan server kasir berjalan."));
}

function isValidProductPhoto(photo) {
  return typeof photo === "string" && /^data:image\/(?:jpeg|png|webp);base64,/i.test(photo);
}

function localDateLabel(date = new Date()) {
  return date.toLocaleDateString("id-ID", { day: "numeric", month: "short", year: "numeric" }).replace(/\./g, "");
}

function ownerTransactions() {
  try { return JSON.parse(localStorage.getItem("webkasir_transactions") || "[]"); }
  catch (e) { return []; }
}

function ownerUsers() {
  try {
    const users = JSON.parse(localStorage.getItem("webkasir_users") || "{}");
    return users && typeof users === "object" ? users : {};
  } catch (e) { return {}; }
}

function readAdminRecoveryRequests() {
  try {
    const requests = JSON.parse(localStorage.getItem("webkasir_admin_recovery_requests") || "[]");
    return Array.isArray(requests) ? requests : [];
  } catch (e) { return []; }
}

function readTransactionDeleteRequests() {
  try {
    const requests = JSON.parse(localStorage.getItem(TRANSACTION_DELETE_REQUESTS_KEY) || "[]");
    return Array.isArray(requests) ? requests : [];
  } catch (error) { return []; }
}

function renderTransactionDeleteRequests() {
  const panel = document.getElementById("transactionDeleteRequestPanel");
  const list = document.getElementById("transactionDeleteRequestList");
  if (!panel || !list) return;
  const requests = readTransactionDeleteRequests()
    .filter((request) => request.status === "pending")
    .sort((a, b) => (b.requestedAt || "").localeCompare(a.requestedAt || ""));
  panel.hidden = requests.length === 0;
  document.getElementById("transactionDeleteRequestCount").textContent = `${requests.length.toLocaleString("id-ID")} permintaan`;
  const transactions = ownerTransactions();
  list.innerHTML = requests.map((request) => {
    const transaction = transactions.find((item) => item.id === request.transactionId);
    const time = request.requestedAt ? new Date(request.requestedAt).toLocaleString("id-ID") : "Waktu tidak diketahui";
    const summary = transaction ? (transaction.items || []).map((item) => `${item.name}${item.qty > 1 ? ` × ${item.qty}` : ""}`).join(", ") : "Pesanan sudah tidak ditemukan";
    const total = transaction ? rupiah(transaction.total) : "—";
    return `<article class="employee-pending-card"><span class="employee-avatar">${escapeEmployeeHtml(String(request.requesterName || "K").trim().slice(0, 1).toUpperCase())}</span><span class="employee-pending-identity"><b>${escapeEmployeeHtml(request.requesterName || "Karyawan")} · ${escapeEmployeeHtml(request.transactionId)}</b><small>${escapeEmployeeHtml(request.requesterEmail)} · ${time}<br>${escapeEmployeeHtml(summary)} · ${total}</small></span><button type="button" class="owner-primary-btn" data-transaction-delete-approve="${escapeEmployeeHtml(request.id)}" ${transaction ? "" : "disabled"}>Setujui &amp; hapus</button><button type="button" class="admin-delete-btn" data-transaction-delete-reject="${escapeEmployeeHtml(request.id)}">Tolak</button></article>`;
  }).join("");
}

function openTransactionDeleteReview(requestId) {
  const request = readTransactionDeleteRequests().find((item) => item.id === requestId && item.status === "pending");
  const transaction = request && ownerTransactions().find((item) => item.id === request.transactionId);
  if (!request || !transaction) return showToast("Pesanan tidak ditemukan. Tolak permintaan ini untuk menutupnya.");
  const date = new Date(`${transaction.date}T${transaction.time}:00`).toLocaleDateString("id-ID", { day: "numeric", month: "long", year: "numeric" });
  const items = (transaction.items || []).map((item) => `<div class="owner-detail-item"><span><b>${escapeEmployeeHtml(item.name)}</b><small>${Number(item.qty) || 0} × ${rupiah(item.price)}</small></span><b>${rupiah((Number(item.qty) || 0) * (Number(item.price) || 0))}</b></div>`).join("");
  const cashDetails = transaction.paymentMethod === "Tunai" ? `<div class="owner-detail-line"><span>Uang diterima</span><b>${rupiah(transaction.cashReceived)}</b></div><div class="owner-detail-line"><span>Kembalian</span><b>${rupiah(transaction.change)}</b></div>` : "";
  const requestedAt = request.requestedAt ? new Date(request.requestedAt).toLocaleString("id-ID") : "Waktu tidak diketahui";
  renderOwnerModal(`<div class="owner-modal-backdrop" data-owner-close></div><section class="owner-dialog transaction-delete-review" role="dialog" aria-modal="true" aria-labelledby="transactionDeleteReviewTitle"><header class="owner-dialog-heading"><div><h2 id="transactionDeleteReviewTitle">Tinjau penghapusan pesanan</h2><p>Periksa rincian sebelum menyetujui. Penghapusan akan memperbarui riwayat dan laporan penjualan.</p></div></header><div class="owner-delete-request-meta"><b>${escapeEmployeeHtml(request.requesterName || "Karyawan")}</b><span>${escapeEmployeeHtml(request.requesterEmail || "Email tidak tersedia")} · ${requestedAt}</span></div><div class="owner-transaction-review-title"><b>${escapeEmployeeHtml(transaction.id)}</b><span>${date} · ${escapeEmployeeHtml(transaction.time)}</span></div><div class="owner-detail-columns"><section><h3>RINCIAN PESANAN</h3>${items || "Tidak ada rincian menu."}<div class="owner-detail-total"><b>Total pesanan</b><b>${rupiah(transaction.total)}</b></div></section><section><h3>PEMBAYARAN</h3><div class="owner-detail-line"><span>Metode pembayaran</span><b>${escapeEmployeeHtml(transaction.paymentMethod)}</b></div><div class="owner-detail-line"><span>Status pembayaran</span><b>Diterima</b></div>${cashDetails}</section></div><p class="owner-form-error" id="transactionDeleteReviewError" role="alert"></p><footer class="owner-dialog-actions"><button type="button" class="owner-outline-btn" data-owner-close>Kembali</button><button type="button" class="admin-delete-btn" data-transaction-delete-confirm="${escapeEmployeeHtml(request.id)}">Setujui &amp; hapus pesanan</button></footer></section>`);
}

async function approveTransactionDeleteRequest(requestId) {
  const button = document.querySelector("[data-transaction-delete-confirm]");
  const error = document.getElementById("transactionDeleteReviewError");
  const requests = readTransactionDeleteRequests();
  const request = requests.find((item) => item.id === requestId && item.status === "pending");
  const transactions = ownerTransactions();
  const transaction = request && transactions.find((item) => item.id === request.transactionId);
  if (!request || !transaction) {
    if (error) error.textContent = "Pesanan ini sudah tidak tersedia. Tutup dialog dan tolak permintaan untuk menutupnya.";
    return;
  }
  if (button) button.disabled = true;
  try {
    await window.WebKasirSync.saveShared("webkasir_transactions", transactions.filter((item) => item.id !== request.transactionId));
    request.status = "approved";
    request.reviewedAt = new Date().toISOString();
    request.reviewedBy = "pemilik";
    await window.WebKasirSync.saveShared(TRANSACTION_DELETE_REQUESTS_KEY, requests);
    closeOwnerModal();
    renderOwnerHistory();
    renderOwnerSummary();
    renderFinance();
    renderOwnerEmployees();
    showToast(`Pesanan ${request.transactionId} dihapus setelah disetujui.`);
  } catch (saveError) {
    if (error) error.textContent = saveError.message || "Penghapusan belum tersinkron. Coba lagi saat server kasir terhubung.";
    if (button) button.disabled = false;
  }
}

function findOwnerRecoveryAccount(email) {
  const normalized = String(email || "").toLowerCase();
  const users = ownerUsers();
  if (users[normalized] && !users[normalized].deleted) return { email: normalized, user: users[normalized] };
  const historical = Object.entries(users).find(([currentEmail, user]) => !user.deleted && currentEmail.toLowerCase() !== normalized && Array.isArray(user.emailHistory) && user.emailHistory.some((entry) => String(entry.email || "").toLowerCase() === normalized));
  if (historical) return { email: historical[0], user: historical[1] };
  const demoUser = window.WebKasirAuth.demoUsers[normalized];
  return demoUser?.role === "admin" ? { email: normalized, user: demoUser } : null;
}

function renderAdminRecoveryRequests() {
  const panel = document.getElementById("adminRecoveryPanel");
  const list = document.getElementById("adminRecoveryList");
  if (!panel || !list) return;
  const requests = readAdminRecoveryRequests().filter((request) => request.status === "pending").sort((a, b) => (b.requestedAt || "").localeCompare(a.requestedAt || ""));
  panel.hidden = requests.length === 0;
  const badge = document.getElementById("adminRecoveryBadge");
  if (badge) badge.hidden = requests.length === 0;
  document.getElementById("adminRecoveryCount").textContent = `${requests.length.toLocaleString("id-ID")} permintaan`;
  list.innerHTML = requests.map((request) => {
    const typeLabel = request.type === "pin" ? "Lupa PIN Admin" : request.type === "password" ? "Lupa kata sandi Admin" : "Perubahan akun Admin";
    const time = request.requestedAt ? new Date(request.requestedAt).toLocaleString("id-ID") : "Waktu tidak diketahui";
    return `<article class="employee-pending-card"><span class="employee-avatar">A</span><span class="employee-pending-identity"><b>${escapeEmployeeHtml(request.name || "Admin")} · ${typeLabel}</b><small>${escapeEmployeeHtml(request.email)} · ${time}</small></span><button type="button" class="owner-primary-btn" data-admin-recovery-review="${escapeEmployeeHtml(request.id)}">Tinjau</button><button type="button" class="admin-delete-btn" data-admin-recovery-reject="${escapeEmployeeHtml(request.id)}">Tolak</button></article>`;
  }).join("");
}

function openOwnerRecoveryReview(requestId) {
  const request = readAdminRecoveryRequests().find((item) => item.id === requestId && item.status === "pending");
  if (!request) return;
  const account = findOwnerRecoveryAccount(request.email);
  if (!account || (request.type !== "account-change" && account.user.role !== "admin")) return showToast("Akun pemohon tidak ditemukan di akun aktif maupun riwayat emailnya.");
  if (request.type === "account-change") {
    const emailDetails = request.newEmail !== account.email ? `<div><small>Email baru</small><b>${escapeEmployeeHtml(request.newEmail)}</b></div>` : "";
    const passwordDetails = `<div><small>Kata sandi</small><b>${request.newPasswordRecord ? "Kata sandi baru" : "Tidak ada ubahan"}</b></div>`;
    const pinDetails = `<div><small>PIN Admin</small><b>${request.newPinRecord ? "PIN baru" : "Tidak ada ubahan"}</b></div>`;
    renderOwnerModal(`<div class="owner-modal-backdrop" data-owner-close></div><section class="owner-dialog" role="dialog" aria-modal="true" aria-labelledby="ownerRecoveryTitle"><header class="owner-dialog-heading"><div><h2 id="ownerRecoveryTitle">Tinjau perubahan akun Admin</h2><p>Periksa perubahan sebelum menyetujuinya.</p></div></header><div class="admin-review-summary"><div><small>Nama saat ini</small><b>${escapeEmployeeHtml(account.user.name || request.oldName || "—")}</b></div><div><small>Nama baru</small><b>${escapeEmployeeHtml(request.newName || "—")}</b></div><div><small>Email saat ini</small><b>${escapeEmployeeHtml(account.email)}</b></div>${emailDetails}<div><small>Role saat ini</small><b>${escapeEmployeeHtml(account.user.role || request.oldRole || "—")}</b></div><div><small>Role baru</small><b>${escapeEmployeeHtml(request.newRole || "—")}</b></div>${passwordDetails}${pinDetails}</div><p class="admin-edit-note owner-admin-change-request-meta">Permintaan dari ${escapeEmployeeHtml(request.requestedBy || "Admin")} · ${request.requestedAt ? new Date(request.requestedAt).toLocaleString("id-ID") : "Waktu tidak diketahui"}</p><form id="ownerAdminRecoveryForm" data-recovery-id="${escapeEmployeeHtml(request.id)}" data-recovery-email="${escapeEmployeeHtml(account.email)}" data-recovery-type="account-change"><p class="owner-form-error" id="ownerRecoveryError" role="alert"></p><footer class="owner-dialog-actions"><button type="button" class="owner-outline-btn" data-owner-close>Batal</button><button type="submit" class="owner-primary-btn">Setujui perubahan akun</button></footer></form></section>`);
    return;
  }
  const isPin = request.type === "pin";
  const credentialLabel = isPin ? "PIN sementara" : "Kata sandi sementara";
  renderOwnerModal(`<div class="owner-modal-backdrop" data-owner-close></div><section class="owner-dialog" role="dialog" aria-modal="true" aria-labelledby="ownerRecoveryTitle"><header class="owner-dialog-heading"><div><h2 id="ownerRecoveryTitle">Verifikasi pemulihan Admin</h2><p>Pastikan identitas Admin sudah diverifikasi sebelum menyimpan akses baru.</p></div></header><div class="admin-review-summary"><div><small>Nama Admin</small><b>${escapeEmployeeHtml(account.user.name || request.name || "Admin")}</b></div><div><small>Email</small><b>${escapeEmployeeHtml(account.email)}</b></div><div><small>Permintaan</small><b>${isPin ? "Lupa PIN" : "Lupa kata sandi"}</b></div></div><form id="ownerAdminRecoveryForm" data-recovery-id="${escapeEmployeeHtml(request.id)}" data-recovery-email="${escapeEmployeeHtml(account.email)}" data-recovery-type="${isPin ? "pin" : "password"}"><label class="owner-form-field">${credentialLabel}<input name="credential" type="password" ${isPin ? 'inputmode="numeric" pattern="[0-9]{6}" maxlength="6"' : 'minlength="6"'} autocomplete="new-password" required /></label><label class="owner-form-field">Ulangi ${credentialLabel.toLowerCase()}<input name="confirmation" type="password" ${isPin ? 'inputmode="numeric" pattern="[0-9]{6}" maxlength="6"' : 'minlength="6"'} autocomplete="new-password" required /></label><p class="admin-edit-note">Sampaikan ${credentialLabel.toLowerCase()} kepada Admin secara langsung setelah verifikasi.</p><p class="owner-form-error" id="ownerRecoveryError" role="alert"></p><footer class="owner-dialog-actions"><button type="button" class="owner-outline-btn" data-owner-close>Batal</button><button type="submit" class="owner-primary-btn">Setujui pemulihan</button></footer></form></section>`);
}

function escapeEmployeeHtml(value) {
  return String(value ?? "").replace(/[&<>"']/g, (character) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[character]);
}

function renderOwnerEmployees() {
  const allAccounts = Object.entries(ownerUsers()).filter(([, user]) => user && !user.deleted);
  const accounts = allAccounts.filter(([, user]) => user.role === "karyawan");
  const pending = allAccounts.filter(([, user]) => ["karyawan", "admin"].includes(user.role) && user.approved === false);
  const active = accounts.filter(([, user]) => user.approved !== false);
  const transactions = ownerTransactions();
  const employees = new Map();
  const byEmail = new Map();
  const byName = new Map();

  active.forEach(([email, user]) => {
    const employee = { email, name: user.name || email, orders: 0, sales: 0 };
    employees.set(`email:${email.toLowerCase()}`, employee);
    byEmail.set(email.toLowerCase(), employee);
    byName.set(String(user.name || "").trim().toLowerCase(), employee);
  });

  transactions.forEach((transaction) => {
    const email = String(transaction.employeeEmail || "").trim().toLowerCase();
    const name = String(transaction.employee || "Karyawan").trim();
    let employee = email ? byEmail.get(email) : null;
    if (!email) employee = byName.get(name.toLowerCase());
    if (!employee) return;
    employee.orders += 1;
    employee.sales += Number(transaction.total) || 0;
  });

  document.getElementById("employeeActiveCount").textContent = active.length.toLocaleString("id-ID");
  document.getElementById("employeePendingCount").textContent = pending.length.toLocaleString("id-ID");
  document.getElementById("employeeOrdersCount").textContent = transactions.length.toLocaleString("id-ID");
  document.getElementById("employeePendingLabel").textContent = `${pending.length.toLocaleString("id-ID")} akun`;
  document.getElementById("employeePendingList").innerHTML = pending.length ? pending.map(([email, user]) => {
    const safeEmail = escapeEmployeeHtml(email);
    const roleLabel = user.role === "admin" ? "Admin" : "Karyawan";
    const safeName = escapeEmployeeHtml(user.name || `${roleLabel} baru`);
    const initials = escapeEmployeeHtml(String(user.name || roleLabel).trim().split(/\s+/).map((word) => word[0]).join("").slice(0, 2).toUpperCase());
    return `<article class="employee-pending-card"><span class="employee-avatar">${initials}</span><span class="employee-pending-identity"><b>${safeName}</b><small>${safeEmail} · ${roleLabel}</small></span><span class="employee-pending-status">Menunggu</span><button type="button" class="owner-primary-btn" data-approve-employee="${safeEmail}">Verifikasi</button><button type="button" class="admin-delete-btn" data-delete-owner-account="${safeEmail}">Hapus</button></article>`;
  }).join("") : `<p class="employee-empty">Tidak ada akun baru yang menunggu verifikasi.</p>`;
  renderTransactionDeleteRequests();
  document.getElementById("employeeAccountRows").innerHTML = active.length ? active.map(([email, user]) => `
    <tr><td><b>${escapeEmployeeHtml(user.name || "Karyawan")}</b></td><td>${escapeEmployeeHtml(email)}</td><td><span class="admin-active-status">Terverifikasi</span></td><td><button type="button" class="admin-delete-btn" data-delete-employee-account="${escapeEmployeeHtml(email)}">Hapus akun</button></td></tr>`).join("") : `<tr><td class="history-empty" colspan="4">Belum ada akun Karyawan yang terverifikasi.</td></tr>`;
  renderAdminRecoveryRequests();

  const leaderboard = [...employees.values()].sort((a, b) => b.orders - a.orders || b.sales - a.sales || a.name.localeCompare(b.name, "id"));
  document.getElementById("employeeLeaderboardRows").innerHTML = leaderboard.length ? leaderboard.map((employee, index) => `
    <tr><td><span class="employee-rank ${index < 3 ? `employee-rank-top employee-rank-${index + 1}` : ""}">${index + 1}</span></td><td><b>${escapeEmployeeHtml(employee.name)}</b>${employee.email ? `<small class="employee-email">${escapeEmployeeHtml(employee.email)}</small>` : ""}</td><td><b>${employee.orders.toLocaleString("id-ID")}</b></td><td><b>${rupiah(employee.sales)}</b></td></tr>`).join("") : `<tr><td class="history-empty" colspan="4">Belum ada karyawan atau transaksi tercatat.</td></tr>`;
}

function deleteOwnerAccount(email, allowedRoles) {
  const normalizedEmail = String(email || "").toLowerCase();
  const users = ownerUsers();
  const user = users[normalizedEmail];
  if (!user || !allowedRoles.includes(user.role)) return;
  const roleLabel = user.role === "admin" ? "Admin" : "Karyawan";
  if (!window.confirm(`Hapus akun ${roleLabel} ${user.name || normalizedEmail}? Akun tidak bisa masuk lagi. Riwayat transaksi tetap tersimpan.`)) return;
  delete users[normalizedEmail];
  localStorage.setItem("webkasir_users", JSON.stringify(users));
  renderOwnerEmployees();
  showToast(`Akun ${user.name || normalizedEmail} dihapus.`);
}

function dateInputKey(date) {
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}-${String(date.getDate()).padStart(2, "0")}`;
}

function renderOwnerHistory() {
  const from = document.getElementById("historyFrom").value;
  const to = document.getElementById("historyTo").value;
  const transactions = ownerTransactions().filter((transaction) => transaction.date >= from && transaction.date <= to)
    .sort((a, b) => `${b.date} ${b.time}`.localeCompare(`${a.date} ${a.time}`));
  const total = transactions.reduce((sum, transaction) => sum + transaction.total, 0);
  document.getElementById("ownerSalesTotal").textContent = rupiah(total);
  document.getElementById("ownerOrderCount").textContent = transactions.length.toLocaleString("id-ID");
  document.getElementById("ownerAverageOrder").textContent = rupiah(transactions.length ? total / transactions.length : 0);
  document.getElementById("ownerSalesPeriod").textContent = `Selama ${new Date(`${from}T00:00:00`).toLocaleDateString("id-ID", { day: "numeric", month: "short" })}–${new Date(`${to}T00:00:00`).toLocaleDateString("id-ID", { day: "numeric", month: "short", year: "numeric" })}`;
  document.getElementById("ownerTransactionCount").textContent = `${transactions.length.toLocaleString("id-ID")} transaksi`;
  document.getElementById("ownerHistoryRows").innerHTML = transactions.length ? transactions.map((transaction) => {
    const d = new Date(`${transaction.date}T${transaction.time}:00`);
    return `<tr data-owner-transaction="${transaction.id}" tabindex="0"><td>${d.toLocaleDateString("id-ID", { day: "numeric", month: "short" })} · ${transaction.time}</td><td><b>${transaction.id}</b></td><td>${transaction.employee || "Karyawan"}</td><td><span class="history-payment">${transaction.paymentMethod}</span></td><td><b>${rupiah(transaction.total)}</b></td></tr>`;
  }).join("") : `<tr><td class="history-empty" colspan="5">Belum ada transaksi pada periode ini.</td></tr>`;
}

function renderOwnerProducts() {
  const q = document.getElementById("productSearch").value.trim().toLowerCase();
  const products = loadProducts().filter((product) => (productFilter === "Semua" || product.category === productFilter) && String(product.name || "").toLowerCase().includes(q));
  document.getElementById("productCount").textContent = `${products.length} produk`;
  document.getElementById("productFooterCount").textContent = `Menampilkan ${products.length} produk`;
  document.getElementById("productRows").innerHTML = products.length ? products.map((product) => `
    <tr><td><div class="owner-product-name"><span class="owner-product-thumb">${isValidProductPhoto(product.photo) ? `<img src="${product.photo}" alt="" />` : product.icon || "🍽️"}</span><span><b>${product.name}</b><small>${product.description || ""}</small></span></div></td><td>${product.category}</td><td><b>${rupiah(product.price)}</b></td><td>${product.stock ?? 0} ${product.unit || "porsi"}</td><td>${product.updated || localDateLabel()}</td><td><button class="admin-delete-btn product-delete-btn" type="button" data-product-delete="${escapeEmployeeHtml(product.id)}" aria-label="Hapus ${escapeEmployeeHtml(product.name)}">Hapus</button></td></tr>`).join("") : `<tr><td class="history-empty" colspan="6">Produk tidak ditemukan.</td></tr>`;
}

function readFinanceTransactions() {
  const today = dateInputKey(new Date());
  return ownerTransactions().filter((transaction) => transaction.date === today).sort((a, b) => b.time.localeCompare(a.time));
}

function readOwnerExpenses() {
  try {
    const expenses = JSON.parse(localStorage.getItem("webkasir_expenses") || "[]");
    return Array.isArray(expenses) ? expenses : [];
  } catch (e) { return []; }
}

function renderOwnerExpenses() {
  const expenses = readOwnerExpenses().sort((a, b) => `${b.date} ${b.createdAt || ""}`.localeCompare(`${a.date} ${a.createdAt || ""}`));
  const total = expenses.reduce((sum, expense) => sum + Number(expense.amount || 0), 0);
  document.getElementById("expenseTotal").textContent = rupiah(total);
  document.getElementById("expenseRows").innerHTML = expenses.length ? expenses.map((expense) => `
    <tr><td>${new Date(`${expense.date}T00:00:00`).toLocaleDateString("id-ID", { day: "numeric", month: "short", year: "numeric" })}</td><td>${expense.note}</td><td><b class="expense-amount">− ${rupiah(expense.amount)}</b></td></tr>`).join("") : `<tr><td class="finance-empty" colspan="3">Belum ada pengeluaran yang dicatat.</td></tr>`;
  renderStoreCash();
}

function renderStoreCash() {
  const cashIn = ownerTransactions().reduce((sum, transaction) => sum + Number(transaction.total || 0), 0);
  const cashOut = readOwnerExpenses().reduce((sum, expense) => sum + Number(expense.amount || 0), 0);
  const balance = cashIn - cashOut;
  const balanceEl = document.getElementById("storeCashBalance");
  balanceEl.textContent = balance < 0 ? `− ${rupiah(Math.abs(balance))}` : rupiah(balance);
  balanceEl.classList.toggle("is-negative", balance < 0);
  document.getElementById("storeCashIn").textContent = rupiah(cashIn);
  document.getElementById("storeCashOut").textContent = rupiah(cashOut);
}

function renderFinance() {
  const transactions = readFinanceTransactions();
  const total = transactions.reduce((sum, transaction) => sum + transaction.total, 0);
  const cash = transactions.filter((transaction) => transaction.paymentMethod === "Tunai");
  const noncash = transactions.filter((transaction) => transaction.paymentMethod !== "Tunai");
  document.getElementById("financeTotal").textContent = rupiah(total);
  document.getElementById("financeTransactionCount").textContent = `${transactions.length} transaksi tercatat`;
  document.getElementById("financeCashTotal").textContent = rupiah(cash.reduce((sum, transaction) => sum + transaction.total, 0));
  document.getElementById("financeCashCount").textContent = `${cash.length} transaksi`;
  document.getElementById("financeNoncashTotal").textContent = rupiah(noncash.reduce((sum, transaction) => sum + transaction.total, 0));
  document.getElementById("financeNoncashCount").textContent = `${noncash.length} transaksi · QRIS dan transfer bank`;
  document.getElementById("financeRows").innerHTML = transactions.length ? transactions.map((transaction) => {
    const summary = (transaction.items || []).map((item) => `${item.name}${item.qty > 1 ? ` × ${item.qty}` : ""}`).join(", ");
    return `<tr><td><b>${transaction.time} · ${transaction.id}</b><small class="finance-employee">${transaction.employee || "Karyawan"}</small></td><td>${summary || "Transaksi"}<small class="finance-method">${transaction.paymentMethod}</small></td><td><b class="finance-incoming">+ ${rupiah(transaction.total)}</b></td></tr>`;
  }).join("") : `<tr><td colspan="3" class="finance-empty">Belum ada aktivitas keuangan hari ini.</td></tr>`;
  let qris = "SVG/qris-ayam-goreng.jpeg";
  try { qris = localStorage.getItem("webkasir_qris") || qris; } catch (e) {}
  document.getElementById("financeQrisImage").src = qris;
  let account = null;
  try { account = JSON.parse(localStorage.getItem("webkasir_bank_account") || "null"); } catch (e) {}
  document.getElementById("financeBankBadge").textContent = account?.bank || "BANK";
  document.getElementById("financeAccountNumber").textContent = account?.number || "Belum ditambahkan";
  document.getElementById("financeAccountOwner").textContent = account?.owner ? `a.n. ${account.owner}` : "a.n. Pemilik";
  document.getElementById("financeAccountHint").textContent = account ? "Rekening transfer sudah tersedia untuk pelanggan." : "Rekening ini akan muncul di popup pembayaran.";
  document.getElementById("addAccount").textContent = account ? "Ubah Rekening" : "Tambah Rekening";
  renderOwnerExpenses();
}

function openExpenseForm() {
  renderOwnerModal(`<div class="owner-modal-backdrop" data-owner-close></div><section class="owner-dialog expense-dialog" role="dialog" aria-modal="true" aria-labelledby="expenseTitle"><header class="owner-dialog-heading"><div><h2 id="expenseTitle">Tambah Pengeluaran</h2><p>Catat pengeluaran operasional toko.</p></div></header><form id="expenseForm"><label class="owner-form-field">Tanggal<input type="date" id="expenseDate" required value="${dateInputKey(new Date())}" /></label><label class="owner-form-field">Catatan pengeluaran<input type="text" id="expenseNote" maxlength="120" required placeholder="Contoh: Beli bahan baku" /></label><label class="owner-form-field">Nominal<div class="owner-price-input"><span>Rp</span><input type="number" id="expenseAmount" min="1" step="1" required placeholder="0" /></div></label><p class="owner-form-error" id="expenseError" role="alert"></p><footer class="owner-dialog-actions"><button type="button" class="owner-outline-btn" data-owner-close>Batal</button><button type="submit" class="owner-primary-btn">Simpan</button></footer></form></section>`);
}

function openQrisPreview(editing = false) {
  const current = document.getElementById("financeQrisImage").src;
  if (!editing) {
    renderOwnerModal(`<div class="owner-modal-backdrop" data-owner-close></div><section class="owner-dialog finance-qris-dialog" role="dialog" aria-modal="true"><header class="owner-dialog-heading"><div><h2>QRIS toko</h2><p>Ayam Goreng Bawang Putih Bu Ningsih</p></div></header><img class="finance-qris-large" src="${current}" alt="Kode QRIS toko" /><footer class="owner-dialog-actions"><button type="button" class="owner-primary-btn" data-owner-close>Tutup</button></footer></section>`);
    return;
  }
  renderOwnerModal(`<div class="owner-modal-backdrop" data-owner-close></div><section class="owner-dialog finance-qris-dialog" role="dialog" aria-modal="true"><header class="owner-dialog-heading"><div><h2>Ganti QRIS</h2><p>Pratinjau gambar yang akan digunakan pada pembayaran.</p></div></header><button class="finance-qris-drop" type="button" data-owner-action="browse-qris"><img id="qrisDraftPreview" src="${current}" alt="Pratinjau QRIS" /><span><b>Pilih gambar QRIS</b><small>Unggah gambar QRIS toko (PNG/JPG, maksimal 5 MB)</small></span></button><input id="qrisFileInput" type="file" accept="image/png,image/jpeg" hidden /><p class="owner-form-error" id="qrisError" role="alert"></p><footer class="owner-dialog-actions"><button type="button" class="owner-outline-btn" data-owner-close>Batal</button><button type="button" class="owner-primary-btn" data-owner-action="save-qris">Simpan</button></footer></section>`);
  qrisDraft = null;
}

function openAccountForm() {
  let account = {};
  try { account = JSON.parse(localStorage.getItem("webkasir_bank_account") || "{}") || {}; } catch (e) {}
  renderOwnerModal(`<div class="owner-modal-backdrop" data-owner-close></div><section class="owner-dialog finance-account-dialog" role="dialog" aria-modal="true"><header class="owner-dialog-heading"><div><h2>${account.bank ? "Ubah rekening" : "Tambah rekening"}</h2><p>Masukkan informasi rekening untuk pembayaran transfer.</p></div></header><form id="bankAccountForm"><label class="owner-form-field">Pilih bank<select id="accountBank" required><option value="">Pilih bank</option>${["BCA", "BRI", "BNI", "Mandiri", "BSI", "CIMB Niaga"].map((bank) => `<option ${account.bank === bank ? "selected" : ""}>${bank}</option>`).join("")}</select></label><label class="owner-form-field">Nomor rekening<input id="accountNumber" inputmode="numeric" required maxlength="30" placeholder="Masukkan nomor rekening" value="${account.number || ""}" /></label><label class="owner-form-field">Atas nama rekening<input id="accountOwner" required maxlength="70" placeholder="Masukkan nama pemilik rekening" value="${account.owner || ""}" /></label><p class="owner-form-error" id="accountError" role="alert"></p><footer class="owner-dialog-actions"><button type="button" class="owner-outline-btn" data-owner-close>Batal</button><button type="submit" class="owner-primary-btn">Simpan</button></footer></form></section>`);
}

function renderOwnerModal(content) {
  const modal = document.getElementById("ownerModal");
  modal.innerHTML = content;
  modal.classList.add("is-open");
  modal.setAttribute("aria-hidden", "false");
  document.body.classList.add("owner-modal-open");
}

function closeOwnerModal() {
  const modal = document.getElementById("ownerModal");
  modal.classList.remove("is-open");
  modal.setAttribute("aria-hidden", "true");
  modal.innerHTML = "";
  document.body.classList.remove("owner-modal-open");
  cropState = null;
}

function renderProductForm() {
  const imagePanel = productDraft.photo
    ? `<button class="product-photo-preview" type="button" data-owner-action="recrop"><img src="${productDraft.photo}" alt="Pratinjau foto produk" /><span><b>${productDraft.photoName || "Foto produk"}</b><small>Tekan untuk pratinjau</small></span></button>`
    : `<div class="product-photo-empty"><span class="photo-placeholder">▧</span><span><b>Pilih foto produk</b><small>PNG atau JPG, maksimal 5 MB · Wajib diisi</small></span><button type="button" class="owner-outline-btn" data-owner-action="browse">Pilih foto</button></div>`;
  renderOwnerModal(`
    <div class="owner-modal-backdrop" data-owner-close></div>
    <section class="owner-dialog product-dialog" role="dialog" aria-modal="true" aria-labelledby="productDialogTitle">
      <header class="owner-dialog-heading"><div><h2 id="productDialogTitle">Tambah produk</h2><p>Lengkapi informasi menu yang akan dijual.</p></div></header>
      <form id="productForm" novalidate>
        <label class="owner-form-field">Nama produk<input id="draftName" required maxlength="60" placeholder="Contoh: Paket Ayam Goreng" value="${productDraft.name || ""}" /></label>
        <div class="owner-form-grid"><label class="owner-form-field">Kategori<select id="draftCategory" required><option value="">Pilih kategori</option>${["Makanan", "Minuman", "Tambahan"].map((category) => `<option ${productDraft.category === category ? "selected" : ""}>${category}</option>`).join("")}</select></label><label class="owner-form-field">Harga<div class="owner-price-input"><span>Rp</span><input id="draftPrice" type="number" min="1" required placeholder="0" value="${productDraft.price || ""}" /></div></label></div>
        <label class="owner-form-field">Deskripsi<textarea id="draftDescription" rows="3" maxlength="120" placeholder="Tulis keterangan produk...">${productDraft.description || ""}</textarea></label>
        <div class="owner-form-field">Foto produk${imagePanel}<input id="productPhotoInput" type="file" accept="image/png,image/jpeg" hidden /><p class="owner-form-error" id="productFormError" role="alert"></p></div>
        <footer class="owner-dialog-actions"><button type="button" class="owner-outline-btn" data-owner-close>Batal</button><button type="submit" class="owner-primary-btn">Simpan produk</button></footer>
      </form>
    </section>`);
}

function renderCropDialog() {
  renderOwnerModal(`
    <div class="owner-modal-backdrop"></div>
    <section class="owner-dialog crop-dialog" role="dialog" aria-modal="true" aria-labelledby="cropTitle">
      <header class="owner-dialog-heading"><div><h2 id="cropTitle">Pratinjau &amp; potong foto</h2><p>Sesuaikan bagian foto yang akan digunakan pada menu.</p></div></header>
      <div class="crop-stage" id="cropStage"><img id="cropImage" alt="Area potong foto" draggable="false" /></div>
      <label class="crop-zoom">Perbesar foto<input id="cropZoom" type="range" min="1" max="2.5" step="0.05" value="1" /></label>
      <p class="crop-hint">Area bingkai menunjukkan bagian foto yang digunakan.</p>
      <footer class="owner-dialog-actions"><button type="button" class="owner-outline-btn" data-owner-action="cancel-crop">Batal</button><button type="button" class="owner-primary-btn" data-owner-action="use-crop">Gunakan foto</button></footer>
    </section>`);
  const image = document.getElementById("cropImage");
  image.onload = initializeCrop;
  image.src = cropState.src;
}

function initializeCrop() {
  const stage = document.getElementById("cropStage");
  const bounds = stage.getBoundingClientRect();
  cropState.stageWidth = Math.round(bounds.width || stage.clientWidth || 480);
  cropState.stageHeight = Math.round(bounds.height || stage.clientHeight || 310);
  if (!cropState.naturalWidth || !cropState.naturalHeight) {
    showToast("Foto tidak dapat dibaca. Pilih gambar PNG atau JPG lain.");
    return;
  }
  cropState.baseScale = Math.min(cropState.stageWidth / cropState.naturalWidth, cropState.stageHeight / cropState.naturalHeight);
  cropState.zoom = 1;
  cropState.offsetX = 0;
  cropState.offsetY = 0;
  layoutCropImage();
}

function layoutCropImage() {
  if (!cropState || !document.getElementById("cropImage")) return;
  const img = document.getElementById("cropImage");
  const scale = cropState.baseScale * cropState.zoom;
  cropState.scale = scale;
  cropState.renderedWidth = cropState.naturalWidth * scale;
  cropState.renderedHeight = cropState.naturalHeight * scale;
  const minX = cropState.stageWidth - cropState.renderedWidth;
  const minY = cropState.stageHeight - cropState.renderedHeight;
  cropState.offsetX = Math.min(0, Math.max(minX, cropState.offsetX));
  cropState.offsetY = Math.min(0, Math.max(minY, cropState.offsetY));
  cropState.left = (cropState.stageWidth - cropState.renderedWidth) / 2 + cropState.offsetX;
  cropState.top = (cropState.stageHeight - cropState.renderedHeight) / 2 + cropState.offsetY;
  img.style.width = `${cropState.renderedWidth}px`;
  img.style.height = `${cropState.renderedHeight}px`;
  img.style.left = `${cropState.left}px`;
  img.style.top = `${cropState.top}px`;
}

function useCroppedPhoto() {
  if (!cropState?.image || !cropState.naturalWidth || !cropState.naturalHeight) {
    showToast("Foto belum selesai dimuat. Pilih atau buka ulang fotonya.");
    return;
  }
  const stage = document.getElementById("cropStage");
  const bounds = stage?.getBoundingClientRect();
  cropState.stageWidth = Math.max(1, Math.round(cropState.stageWidth || bounds?.width || 480));
  cropState.stageHeight = Math.max(1, Math.round(cropState.stageHeight || bounds?.height || 310));
  if (!Number.isFinite(cropState.scale) || cropState.scale <= 0) {
    cropState.baseScale = Math.min(cropState.stageWidth / cropState.naturalWidth, cropState.stageHeight / cropState.naturalHeight);
    cropState.zoom = Number(cropState.zoom) || 1;
    layoutCropImage();
  }
  const canvas = document.createElement("canvas");
  canvas.width = 640;
  canvas.height = Math.max(1, Math.round(640 * cropState.stageHeight / cropState.stageWidth));
  const ctx = canvas.getContext("2d");
  if (!ctx) {
    if (isValidProductPhoto(cropState.src)) {
      productDraft.photo = cropState.src;
      productDraft.photoName = cropState.fileName;
      renderProductForm();
    } else {
      showToast("Foto tidak dapat diproses oleh browser ini.");
    }
    return;
  }
  ctx.fillStyle = "#fffdf9";
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  const outputScale = canvas.width / cropState.stageWidth;
  try {
    ctx.drawImage(
      cropState.image,
      cropState.left * outputScale,
      cropState.top * outputScale,
      cropState.renderedWidth * outputScale,
      cropState.renderedHeight * outputScale,
    );
  } catch (error) {
    if (isValidProductPhoto(cropState.src)) {
      productDraft.photo = cropState.src;
      productDraft.photoName = cropState.fileName;
      renderProductForm();
    } else {
      showToast("Foto tidak dapat dipotong. Pilih gambar lain lalu coba lagi.");
    }
    return;
  }
  const photo = canvas.toDataURL("image/jpeg", .86);
  if (!isValidProductPhoto(photo)) {
    showToast("Foto gagal diproses. Pilih gambar lain lalu coba kembali.");
    return;
  }
  productDraft.photo = photo;
  productDraft.photoName = cropState.fileName;
  renderProductForm();
}

function openCrop(src, image, fileName) {
  cropState = { src, image, naturalWidth: image.naturalWidth, naturalHeight: image.naturalHeight, fileName };
  renderCropDialog();
}

function openProductForm() {
  productDraft = { name: "", category: "", price: "", description: "", photo: "", photoName: "" };
  renderProductForm();
}

function saveNewProduct() {
  const error = document.getElementById("productFormError");
  if (!productDraft.name.trim()) { error.textContent = "Nama produk wajib diisi."; return; }
  if (!productDraft.category) { error.textContent = "Pilih kategori produk."; return; }
  if (!(Number(productDraft.price) > 0)) { error.textContent = "Masukkan harga produk yang valid."; return; }
  if (!isValidProductPhoto(productDraft.photo)) { error.textContent = "Pilih foto produk dan pastikan pratinjau gambar berhasil dibuat."; return; }
  const products = loadProducts();
  products.unshift({ id: `p-${Date.now()}`, name: productDraft.name.trim(), description: productDraft.description.trim(), category: productDraft.category, price: Number(productDraft.price), stock: 0, unit: productDraft.category === "Minuman" ? "gelas" : "porsi", updated: localDateLabel(), photo: productDraft.photo });
  saveProducts(products);
  closeOwnerModal();
  renderOwnerProducts();
  showToast("Produk berhasil ditambahkan.");
}

document.getElementById("historyFrom").value = dateInputKey(new Date(Date.now() - 6 * 86400000));
document.getElementById("historyTo").value = dateInputKey(new Date());
document.getElementById("historyFrom").addEventListener("change", renderOwnerHistory);
document.getElementById("historyTo").addEventListener("change", renderOwnerHistory);
document.getElementById("downloadHistory").addEventListener("click", () => {
  const rows = ownerTransactions().filter((transaction) => transaction.date >= document.getElementById("historyFrom").value && transaction.date <= document.getElementById("historyTo").value);
  const csv = [["Tanggal", "Waktu", "No. Pesanan", "Karyawan", "Pembayaran", "Total"], ...rows.map((transaction) => [transaction.date, transaction.time, transaction.id, transaction.employee || "Karyawan", transaction.paymentMethod, transaction.total])]
    .map((row) => row.map((cell) => `"${String(cell).replace(/"/g, '""')}"`).join(",")).join("\n");
  const link = document.createElement("a");
  link.href = URL.createObjectURL(new Blob([csv], { type: "text/csv;charset=utf-8" }));
  link.download = "riwayat-penjualan.csv";
  link.click();
  URL.revokeObjectURL(link.href);
});
document.getElementById("ownerHistoryRows").addEventListener("click", (e) => {
  const row = e.target.closest("[data-owner-transaction]");
  if (row) {
    const transaction = ownerTransactions().find((item) => item.id === row.dataset.ownerTransaction);
    if (!transaction) return;
    const date = new Date(`${transaction.date}T${transaction.time}:00`).toLocaleDateString("id-ID", { day: "numeric", month: "short", year: "numeric" });
    const itemRows = (transaction.items || []).map((item) => `<div class="owner-detail-item"><span><b>${item.name}</b><small>${item.qty} × ${rupiah(item.price)}</small></span><b>${rupiah(item.qty * item.price)}</b></div>`).join("");
    renderOwnerModal(`<div class="owner-modal-backdrop" data-owner-close></div><section class="owner-dialog owner-transaction-dialog" role="dialog" aria-modal="true"><header class="owner-dialog-heading"><div><h2>Detail pesanan</h2><p>${date} · ${transaction.time}</p></div><b class="owner-transaction-id">${transaction.id}</b></header><div class="owner-detail-columns"><section><h3>RINGKASAN MENU</h3>${itemRows || "Tidak ada rincian menu."}<div class="owner-detail-total"><b>Subtotal</b><b>${rupiah(transaction.total)}</b></div></section><section><h3>RINGKASAN PEMBAYARAN</h3><div class="owner-detail-line"><span>Karyawan</span><b>${transaction.employee || "Karyawan"}</b></div><div class="owner-detail-line"><span>Metode pembayaran</span><b>${transaction.paymentMethod}</b></div><div class="owner-detail-line"><span>Total dibayar</span><b>${rupiah(transaction.total)}</b></div>${transaction.paymentMethod === "Tunai" ? `<div class="owner-detail-line"><span>Uang diterima</span><b>${rupiah(transaction.cashReceived)}</b></div><div class="owner-detail-line"><span>Kembalian</span><b>${rupiah(transaction.change)}</b></div>` : `<div class="owner-detail-line"><span>Status pembayaran</span><b>Diterima</b></div>`}</section></div><footer class="owner-dialog-actions"><button class="owner-primary-btn" data-owner-close type="button">Tutup</button></footer></section>`);
  }
});
document.getElementById("ownerHistoryRows").addEventListener("keydown", (e) => {
  if (e.key === "Enter" && e.target.matches("[data-owner-transaction]")) e.target.click();
});
document.getElementById("productSearch").addEventListener("input", renderOwnerProducts);
document.getElementById("productRows").addEventListener("click", (event) => {
  const button = event.target.closest("[data-product-delete]");
  if (!button) return;
  const productId = button.dataset.productDelete;
  const products = loadProducts();
  const product = products.find((item) => String(item.id) === productId);
  if (!product) return;
  if (!window.confirm(`Hapus produk “${product.name}”? Produk ini tidak dapat dipulihkan.`)) return;
  saveProducts(products.filter((item) => String(item.id) !== productId));
  renderOwnerProducts();
  showToast(`Produk ${product.name} dihapus.`);
});
document.getElementById("productFilters").addEventListener("click", (e) => {
  const filter = e.target.closest("[data-product-filter]");
  if (!filter) return;
  productFilter = filter.dataset.productFilter;
  document.querySelectorAll("[data-product-filter]").forEach((button) => button.classList.toggle("active", button === filter));
  renderOwnerProducts();
});
document.getElementById("addProductButton").addEventListener("click", openProductForm);
document.getElementById("ownerModal").addEventListener("click", (e) => {
  const deleteConfirm = e.target.closest("[data-transaction-delete-confirm]");
  if (deleteConfirm) {
    void approveTransactionDeleteRequest(deleteConfirm.dataset.transactionDeleteConfirm);
    return;
  }
  const action = e.target.closest("[data-owner-action]")?.dataset.ownerAction;
  if (e.target.closest("[data-owner-close]")) return closeOwnerModal();
  if (action === "browse") return document.getElementById("productPhotoInput").click();
  if (action === "recrop") {
    const image = new Image();
    image.onload = () => openCrop(productDraft.photo, image, productDraft.photoName || "Foto produk");
    image.src = productDraft.photo;
    return;
  }
  if (action === "cancel-crop") return renderProductForm();
  if (action === "use-crop") return useCroppedPhoto();
});
document.getElementById("ownerModal").addEventListener("input", (e) => {
  if (e.target.id === "draftName") productDraft.name = e.target.value;
  if (e.target.id === "draftCategory") productDraft.category = e.target.value;
  if (e.target.id === "draftPrice") productDraft.price = e.target.value;
  if (e.target.id === "draftDescription") productDraft.description = e.target.value;
  if (e.target.id === "cropZoom") { cropState.zoom = Number(e.target.value); layoutCropImage(); }
});
document.getElementById("ownerModal").addEventListener("change", (e) => {
  if (e.target.id !== "productPhotoInput") return;
  const file = e.target.files[0];
  if (!file) return;
  if (!/^image\/(png|jpeg)$/.test(file.type) || file.size > 5 * 1024 * 1024) {
    document.getElementById("productFormError").textContent = "Pilih gambar PNG/JPG dengan ukuran maksimal 5 MB.";
    return;
  }
  const reader = new FileReader();
  reader.onload = () => {
    const image = new Image();
    image.onload = () => openCrop(reader.result, image, file.name);
    image.src = reader.result;
  };
  reader.readAsDataURL(file);
});
document.getElementById("ownerModal").addEventListener("submit", (e) => {
  if (e.target.id !== "productForm") return;
  e.preventDefault();
  productDraft.name = document.getElementById("draftName").value;
  productDraft.category = document.getElementById("draftCategory").value;
  productDraft.price = document.getElementById("draftPrice").value;
  productDraft.description = document.getElementById("draftDescription").value;
  saveNewProduct();
});
document.getElementById("financeQrisPreview").addEventListener("click", () => openQrisPreview(false));
document.getElementById("changeQris").addEventListener("click", () => openQrisPreview(true));
document.getElementById("addAccount").addEventListener("click", openAccountForm);
document.getElementById("addExpenseButton").addEventListener("click", openExpenseForm);
document.getElementById("ownerModal").addEventListener("click", (e) => {
  const action = e.target.closest("[data-owner-action]")?.dataset.ownerAction;
  if (action === "browse-qris") return document.getElementById("qrisFileInput").click();
  if (action === "save-qris") {
    if (!qrisDraft) { document.getElementById("qrisError").textContent = "Pilih gambar QRIS terlebih dahulu."; return; }
    localStorage.setItem("webkasir_qris", qrisDraft);
    renderFinance();
    closeOwnerModal();
    showToast("Gambar QRIS berhasil diperbarui.");
  }
});
document.getElementById("ownerModal").addEventListener("change", (e) => {
  if (e.target.id !== "qrisFileInput") return;
  const file = e.target.files[0];
  if (!file) return;
  if (!/^image\/(png|jpeg)$/.test(file.type) || file.size > 5 * 1024 * 1024) {
    document.getElementById("qrisError").textContent = "Pilih gambar PNG/JPG dengan ukuran maksimal 5 MB.";
    return;
  }
  const reader = new FileReader();
  reader.onload = () => {
    const image = new Image();
    image.onload = () => {
      const scale = Math.min(1, 1200 / Math.max(image.naturalWidth, image.naturalHeight));
      const canvas = document.createElement("canvas");
      canvas.width = Math.round(image.naturalWidth * scale);
      canvas.height = Math.round(image.naturalHeight * scale);
      canvas.getContext("2d").drawImage(image, 0, 0, canvas.width, canvas.height);
      qrisDraft = canvas.toDataURL("image/png");
      document.getElementById("qrisDraftPreview").src = qrisDraft;
      document.getElementById("qrisError").textContent = "";
    };
    image.src = reader.result;
  };
  reader.readAsDataURL(file);
});
document.getElementById("ownerModal").addEventListener("submit", (e) => {
  if (e.target.id !== "bankAccountForm") return;
  e.preventDefault();
  const number = document.getElementById("accountNumber").value.trim();
  const owner = document.getElementById("accountOwner").value.trim();
  const bank = document.getElementById("accountBank").value;
  if (!/^\d{6,30}$/.test(number)) { document.getElementById("accountError").textContent = "Masukkan nomor rekening yang valid (6–30 digit)."; return; }
  if (!owner) { document.getElementById("accountError").textContent = "Nama pemilik rekening wajib diisi."; return; }
  localStorage.setItem("webkasir_bank_account", JSON.stringify({ bank, number, owner }));
  renderFinance();
  closeOwnerModal();
  showToast("Informasi rekening berhasil disimpan.");
});
document.getElementById("ownerModal").addEventListener("submit", (e) => {
  if (e.target.id !== "expenseForm") return;
  e.preventDefault();
  const date = document.getElementById("expenseDate").value;
  const note = document.getElementById("expenseNote").value.trim();
  const amount = Number(document.getElementById("expenseAmount").value);
  if (!date || !note || !(amount > 0)) {
    document.getElementById("expenseError").textContent = "Lengkapi tanggal, catatan, dan nominal pengeluaran.";
    return;
  }
  const expenses = readOwnerExpenses();
  expenses.push({ id: `EXP-${Date.now()}`, date, note, amount, createdAt: new Date().toISOString() });
  localStorage.setItem("webkasir_expenses", JSON.stringify(expenses));
  renderOwnerExpenses();
  closeOwnerModal();
  showToast("Pengeluaran berhasil dicatat.");
});
document.getElementById("ownerModal").addEventListener("pointerdown", (e) => {
  if (!e.target.closest("#cropImage")) return;
  cropState.dragging = true;
  cropState.startX = e.clientX;
  cropState.startY = e.clientY;
  cropState.initialX = cropState.offsetX;
  cropState.initialY = cropState.offsetY;
  e.target.setPointerCapture(e.pointerId);
});
document.getElementById("ownerModal").addEventListener("pointermove", (e) => {
  if (!cropState?.dragging) return;
  cropState.offsetX = cropState.initialX + e.clientX - cropState.startX;
  cropState.offsetY = cropState.initialY + e.clientY - cropState.startY;
  layoutCropImage();
});
document.getElementById("ownerModal").addEventListener("pointerup", () => { if (cropState) cropState.dragging = false; });
document.addEventListener("keydown", (e) => { if (e.key === "Escape" && document.getElementById("ownerModal").classList.contains("is-open")) closeOwnerModal(); });
document.getElementById("employeePendingList").addEventListener("click", (e) => {
  const deleteButton = e.target.closest("[data-delete-owner-account]");
  if (deleteButton) return deleteOwnerAccount(deleteButton.dataset.deleteOwnerAccount, ["admin", "karyawan"]);
  const button = e.target.closest("[data-approve-employee]");
  if (!button) return;
  const email = button.dataset.approveEmployee.toLowerCase();
  const users = ownerUsers();
  if (!users[email] || !["karyawan", "admin"].includes(users[email].role) || users[email].approved !== false) return;
  users[email].approved = true;
  localStorage.setItem("webkasir_users", JSON.stringify(users));
  renderOwnerEmployees();
  showToast(`Akun ${users[email].name || email} sudah diverifikasi.`);
});
document.getElementById("adminRecoveryList").addEventListener("click", (event) => {
  const reviewButton = event.target.closest("[data-admin-recovery-review]");
  const rejectButton = event.target.closest("[data-admin-recovery-reject]");
  if (!reviewButton && !rejectButton) return;
  const requestId = reviewButton?.dataset.adminRecoveryReview || rejectButton.dataset.adminRecoveryReject;
  if (reviewButton) return openOwnerRecoveryReview(requestId);
  const requests = readAdminRecoveryRequests();
  const request = requests.find((item) => item.id === requestId && item.status === "pending");
  if (!request) return;
  request.status = "rejected";
  request.reviewedAt = new Date().toISOString();
  request.reviewedBy = "pemilik";
  localStorage.setItem("webkasir_admin_recovery_requests", JSON.stringify(requests));
  renderAdminRecoveryRequests();
  showToast("Permintaan pemulihan Admin ditolak.");
});
document.getElementById("employeeAccountRows").addEventListener("click", (event) => {
  const button = event.target.closest("[data-delete-employee-account]");
  if (button) deleteOwnerAccount(button.dataset.deleteEmployeeAccount, ["karyawan"]);
});
document.getElementById("transactionDeleteRequestList").addEventListener("click", async (event) => {
  const approveButton = event.target.closest("[data-transaction-delete-approve]");
  const rejectButton = event.target.closest("[data-transaction-delete-reject]");
  if (!approveButton && !rejectButton) return;
  const requestId = approveButton?.dataset.transactionDeleteApprove || rejectButton.dataset.transactionDeleteReject;
  const requests = readTransactionDeleteRequests();
  const request = requests.find((item) => item.id === requestId && item.status === "pending");
  if (!request) return;
  if (approveButton) {
    return openTransactionDeleteReview(requestId);
  }
  request.status = "rejected";
  request.reviewedAt = new Date().toISOString();
  request.reviewedBy = "pemilik";
  try {
    await window.WebKasirSync.saveShared(TRANSACTION_DELETE_REQUESTS_KEY, requests);
    renderOwnerEmployees();
    showToast(`Permintaan hapus pesanan ${request.transactionId} ditolak.`);
  } catch (error) {
    showToast(error.message || "Keputusan belum tersinkron. Coba lagi saat server kasir terhubung.");
  }
});
document.getElementById("ownerModal").addEventListener("submit", async (event) => {
  if (event.target.id !== "ownerAdminRecoveryForm") return;
  event.preventDefault();
  const form = event.target;
  const error = document.getElementById("ownerRecoveryError");
  const type = form.dataset.recoveryType;
  if (type === "account-change") {
    const requests = readAdminRecoveryRequests();
    const request = requests.find((item) => item.id === form.dataset.recoveryId && item.status === "pending");
    const account = findOwnerRecoveryAccount(form.dataset.recoveryEmail);
    if (!request || !account) { error.textContent = "Permintaan atau akun tidak ditemukan."; return; }
    const newEmail = String(request.newEmail || account.email).trim().toLowerCase();
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(newEmail)) { error.textContent = "Email baru pada permintaan tidak valid."; return; }
    const users = ownerUsers();
    if (newEmail !== account.email && ((users[newEmail] && !users[newEmail].deleted) || window.WebKasirAuth.demoUsers[newEmail])) { error.textContent = "Email baru sudah digunakan akun lain."; return; }
    if (!request.newName?.trim() || !["admin", "pemilik", "karyawan"].includes(request.newRole)) { error.textContent = "Nama atau role pada permintaan tidak valid."; return; }
    const updated = { ...account.user, name: request.newName.trim(), role: request.newRole };
    if (updated.name !== String(account.user.name || "")) window.WebKasirAuth.addNameHistory(updated, account.user.name || "—", updated.name, "Nama diubah setelah persetujuan Pemilik");
    if (newEmail !== account.email) {
      if (!Array.isArray(updated.emailHistory)) updated.emailHistory = [];
      if (!updated.emailHistory.some((entry) => String(entry.email).toLowerCase() === account.email.toLowerCase())) window.WebKasirAuth.addEmailHistory(updated, account.email, "Email sebelum perubahan oleh Admin");
      window.WebKasirAuth.addEmailHistory(updated, newEmail, "Email diubah setelah persetujuan Pemilik");
    }
    if (request.newPasswordRecord) {
      Object.assign(updated, request.newPasswordRecord);
      delete updated.defaultPassword;
      window.WebKasirAuth.addPasswordHistory(updated, "Kata sandi diubah setelah persetujuan Pemilik");
    } else if (!updated.passwordHash && updated.defaultPassword) {
      Object.assign(updated, await window.WebKasirAuth.createPasswordRecord(updated.defaultPassword));
      delete updated.defaultPassword;
      window.WebKasirAuth.addPasswordHistory(updated, "Akun demo dimigrasikan");
    }
    if (request.newPinRecord) {
      Object.assign(updated, request.newPinRecord);
      window.WebKasirAuth.addPinHistory(updated, "PIN diubah setelah persetujuan Pemilik");
    }
    if (newEmail !== account.email) users[account.email] = { deleted: true };
    users[newEmail] = updated;
    localStorage.setItem("webkasir_users", JSON.stringify(users));
    request.status = "approved";
    request.reviewedAt = new Date().toISOString();
    request.reviewedBy = "pemilik";
    request.resolvedEmail = newEmail;
    localStorage.setItem("webkasir_admin_recovery_requests", JSON.stringify(requests));
    closeOwnerModal();
    renderAdminRecoveryRequests();
    showToast("Perubahan akun Admin disetujui dan diterapkan.");
    return;
  }
  const credential = form.elements.credential.value;
  if (type === "pin" ? !/^[0-9]{6}$/.test(credential) : credential.length < 6) {
    error.textContent = type === "pin" ? "PIN harus terdiri dari 6 angka." : "Kata sandi minimal 6 karakter.";
    return;
  }
  if (credential !== form.elements.confirmation.value) { error.textContent = "Konfirmasi tidak sama."; return; }
  const requests = readAdminRecoveryRequests();
  const request = requests.find((item) => item.id === form.dataset.recoveryId && item.status === "pending");
  const account = findOwnerRecoveryAccount(form.dataset.recoveryEmail);
  if (!request || !account || account.user.role !== "admin") { error.textContent = "Permintaan atau akun Admin tidak ditemukan."; return; }
  try {
    const users = ownerUsers();
    const updated = { ...account.user };
    if (type === "pin") {
      Object.assign(updated, await window.WebKasirAuth.createPinRecord(credential));
      window.WebKasirAuth.addPinHistory(updated, "PIN dipulihkan oleh Pemilik");
    } else {
      Object.assign(updated, await window.WebKasirAuth.createPasswordRecord(credential));
      delete updated.defaultPassword;
      window.WebKasirAuth.addPasswordHistory(updated, "Kata sandi dipulihkan oleh Pemilik");
    }
    if (!updated.passwordHash && updated.defaultPassword) {
      Object.assign(updated, await window.WebKasirAuth.createPasswordRecord(updated.defaultPassword));
      delete updated.defaultPassword;
      window.WebKasirAuth.addPasswordHistory(updated, "Akun demo dimigrasikan");
    }
    users[account.email] = updated;
    localStorage.setItem("webkasir_users", JSON.stringify(users));
    request.status = "approved";
    request.reviewedAt = new Date().toISOString();
    request.reviewedBy = "pemilik";
    request.resolvedEmail = account.email;
    localStorage.setItem("webkasir_admin_recovery_requests", JSON.stringify(requests));
    closeOwnerModal();
    renderAdminRecoveryRequests();
    showToast(`Pemulihan ${type === "pin" ? "PIN" : "kata sandi"} Admin disetujui. Sampaikan akses baru secara langsung.`);
  } catch (saveError) {
    error.textContent = saveError.message || "Pemulihan belum dapat disimpan.";
  }
});
window.addEventListener("ownerviewshow", (e) => {
  if (e.detail === "history") renderOwnerHistory();
  if (e.detail === "products") renderOwnerProducts();
  if (e.detail === "finance") renderFinance();
  if (e.detail === "employees") renderOwnerEmployees();
});
window.addEventListener("storage", (e) => {
  if (e.key === OWNER_PRODUCTS_KEY) renderOwnerProducts();
  if (["webkasir_transactions", "webkasir_expenses"].includes(e.key)) {
    renderFinance();
    renderOwnerHistory();
    if (e.key === "webkasir_transactions") renderOwnerSummary();
  }
  if (["webkasir_transactions", "webkasir_users", "webkasir_admin_recovery_requests", TRANSACTION_DELETE_REQUESTS_KEY].includes(e.key)) renderOwnerEmployees();
});
window.addEventListener("focus", () => {
  renderFinance();
  renderOwnerHistory();
  renderOwnerEmployees();
});
document.addEventListener("visibilitychange", () => {
  if (!document.hidden) {
    renderOwnerSummary();
    renderFinance();
    renderOwnerHistory();
    renderOwnerEmployees();
  }
});
window.WebKasirSync.loadState().then(async (state) => {
  if (!state.productsInitialized) {
    await window.WebKasirSync.saveProducts(loadProducts());
  } else {
    localStorage.setItem(OWNER_PRODUCTS_KEY, JSON.stringify(state.products || []));
    renderOwnerProducts();
  }
  if (!state.transactionsInitialized) {
    try {
      await window.WebKasirSync.migrateTransactions(ownerTransactions());
    } catch (error) {
      if (error.message.includes("sudah tersimpan")) {
        const latest = await window.WebKasirSync.loadState();
        localStorage.setItem("webkasir_transactions", JSON.stringify(latest.transactions || []));
      }
    }
  } else {
    localStorage.setItem("webkasir_transactions", JSON.stringify(state.transactions || []));
  }
  renderFinance();
  renderOwnerHistory();
  renderOwnerSummary();
}).catch(() => showToast("Server bersama tidak terhubung. Data ini hanya tersimpan di laptop ini."));
window.WebKasirSync.poll((state) => {
  if (state.productsInitialized) {
    localStorage.setItem(OWNER_PRODUCTS_KEY, JSON.stringify(state.products || []));
    renderOwnerProducts();
  }
  if (state.transactionsInitialized) {
    localStorage.setItem("webkasir_transactions", JSON.stringify(state.transactions || []));
    renderFinance();
    renderOwnerHistory();
    renderOwnerSummary();
  }
});
renderOwnerHistory();
renderOwnerProducts();
renderFinance();
renderOwnerEmployees();
