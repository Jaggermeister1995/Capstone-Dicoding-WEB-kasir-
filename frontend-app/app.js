const POSTER = "https://customer-assets-wrfwihn1.emergentagent.net/job_40fb20d7-49a1-4163-a836-7f3032c12a2c/artifacts/5f7a1a4eb87efc96_poster-icon-login-capstone.png";
const rupiah = (n) => "Rp" + Math.round(n).toLocaleString("id-ID");
let toastTimer;

function showToast(msg) {
  const t = document.getElementById("toast");
  t.textContent = msg;
  t.classList.add("show");
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => t.classList.remove("show"), 2400);
}

(function initShell() {
  document.querySelectorAll(".logo").forEach((el) => { el.style.backgroundImage = `url("${POSTER}")`; });

  let session = {};
  try { session = JSON.parse(localStorage.getItem("webkasir_session") || "{}"); } catch (e) { session = {}; }
  const getSessionAccount = () => {
    if (!session.email) return null;
    try {
      const users = JSON.parse(localStorage.getItem("webkasir_users") || "{}");
      return users[session.email.toLowerCase()] || window.WebKasirAuth?.demoUsers[session.email.toLowerCase()] || null;
    } catch (e) { return null; }
  };
  const showFrozenOverlay = () => {
    if (document.querySelector(".account-frozen-overlay")) return;
    const overlay = document.createElement("div");
    overlay.className = "account-frozen-overlay";
    overlay.innerHTML = `<section class="account-frozen-dialog" role="alertdialog" aria-modal="true" aria-labelledby="frozenTitle" aria-describedby="frozenDescription"><span class="account-frozen-icon" aria-hidden="true">!</span><h1 id="frozenTitle">Akun dibekukan</h1><p id="frozenDescription">Akses sementara dihentikan oleh admin. Hubungi admin untuk membuka kembali akun.</p><button type="button" class="owner-primary-btn" data-frozen-logout>Keluar</button></section>`;
    overlay.addEventListener("click", (event) => {
      if (!event.target.closest("[data-frozen-logout]")) return;
      localStorage.removeItem("webkasir_session");
      window.location.href = "index.html";
    });
    document.body.classList.add("account-frozen");
    document.querySelectorAll(".sidebar, .main").forEach((element) => { element.inert = true; });
    document.body.append(overlay);
    overlay.querySelector("[data-frozen-logout]").focus();
  };
  const hideFrozenOverlay = () => {
    document.querySelector(".account-frozen-overlay")?.remove();
    document.body.classList.remove("account-frozen");
    document.querySelectorAll(".sidebar, .main").forEach((element) => { element.inert = false; });
  };
  const account = getSessionAccount();
  if (!account || account.deleted || account.approved === false) {
    localStorage.removeItem("webkasir_session");
    window.location.replace("index.html");
    return;
  }
  if (account?.frozen === true) showFrozenOverlay();
  const name = session.name || "Razan";
  const initials = name.split(/\s+/).map((w) => w[0]).join("").slice(0, 2).toUpperCase();
  const nameEl = document.getElementById("userName");
  const avEl = document.getElementById("userAvatar");
  if (nameEl) nameEl.textContent = name;
  if (avEl) avEl.textContent = initials.length === 1 ? (name.slice(0, 2).toUpperCase()) : initials;

  const dateEl = document.getElementById("todayDate");
  if (dateEl) {
    const opts = dateEl.dataset.format === "short"
      ? { weekday: "long", day: "numeric", month: "short", year: "numeric" }
      : { day: "numeric", month: "long", year: "numeric" };
    dateEl.textContent = new Date().toLocaleDateString("id-ID", opts).replace(/\./g, "");
  }

  const mobile = () => window.matchMedia("(max-width: 900px)").matches;
  document.getElementById("sbHide").addEventListener("click", () => {
    if (mobile()) document.body.classList.remove("sb-mobile-open");
    else document.body.classList.add("sb-collapsed");
  });
  document.getElementById("sbOpen").addEventListener("click", () => {
    if (mobile()) document.body.classList.add("sb-mobile-open");
    else document.body.classList.remove("sb-collapsed");
  });
  document.getElementById("backdrop").addEventListener("click", () => document.body.classList.remove("sb-mobile-open"));

  document.querySelectorAll(".nav a").forEach((a) => {
    a.addEventListener("click", (e) => {
      e.preventDefault();
      const dashboardView = document.getElementById("dashboardView");
      const ownerHistoryView = document.getElementById("ownerHistoryView");
      const ownerProductsView = document.getElementById("ownerProductsView");
      const ownerFinanceView = document.getElementById("ownerFinanceView");
      const ownerEmployeesView = document.getElementById("ownerEmployeesView");
      const ownerSettingsView = document.getElementById("ownerSettingsView");
      const ownerAiView = document.getElementById("ownerAiView");
      if (dashboardView && ownerHistoryView && ownerProductsView && ownerFinanceView && ownerEmployeesView && ownerSettingsView && ownerAiView && ["nav-ringkasan", "nav-riwayat", "nav-produk", "nav-ai", "nav-keuangan", "nav-karyawan", "nav-pengaturan"].includes(a.dataset.testid)) {
        const view = a.dataset.testid === "nav-riwayat" ? "history" : a.dataset.testid === "nav-produk" ? "products" : a.dataset.testid === "nav-ai" ? "ai" : a.dataset.testid === "nav-keuangan" ? "finance" : a.dataset.testid === "nav-karyawan" ? "employees" : a.dataset.testid === "nav-pengaturan" ? "settings" : "dashboard";
        dashboardView.hidden = view !== "dashboard";
        ownerHistoryView.hidden = view !== "history";
        ownerProductsView.hidden = view !== "products";
        ownerFinanceView.hidden = view !== "finance";
        ownerEmployeesView.hidden = view !== "employees";
        ownerSettingsView.hidden = view !== "settings";
        ownerAiView.hidden = view !== "ai";
        document.querySelectorAll(".nav a").forEach((link) => link.classList.toggle("active", link === a));
        window.dispatchEvent(new CustomEvent("ownerviewshow", { detail: view }));
        return;
      }
      const historyView = document.getElementById("historyView");
      const orderView = document.getElementById("orderView");
      const settingsView = document.getElementById("settingsView");
      if (historyView && orderView && settingsView && ["nav-buat-pesanan", "nav-riwayat", "nav-pengaturan"].includes(a.dataset.testid)) {
        const showingHistory = a.dataset.testid === "nav-riwayat";
        const showingSettings = a.dataset.testid === "nav-pengaturan";
        historyView.hidden = !showingHistory;
        orderView.hidden = showingHistory || showingSettings;
        settingsView.hidden = !showingSettings;
        document.querySelectorAll(".nav a").forEach((link) => link.classList.toggle("active", link === a));
        if (showingHistory) window.dispatchEvent(new Event("historyviewshow"));
        return;
      }
      if (a.classList.contains("active")) return;
      showToast(`Halaman ${a.textContent.trim()} segera hadir (demo).`);
    });
  });

  const handleLogout = (event) => {
    event?.preventDefault();
    if (confirm("Keluar dari akun?")) {
      localStorage.removeItem("webkasir_session");
      window.location.href = "index.html";
    }
  };
  document.getElementById("sbLogout")?.addEventListener("click", handleLogout);
  window.addEventListener("storage", (e) => {
    if (e.key !== "webkasir_users") return;
    const updatedAccount = getSessionAccount();
    if (!updatedAccount || updatedAccount.deleted || updatedAccount.approved === false) {
      localStorage.removeItem("webkasir_session");
      window.location.replace("index.html");
    } else if (updatedAccount?.frozen === true) showFrozenOverlay();
    else hideFrozenOverlay();
  });
  window.addEventListener("accountemailchange", (e) => { session.email = e.detail.email; });
})();
