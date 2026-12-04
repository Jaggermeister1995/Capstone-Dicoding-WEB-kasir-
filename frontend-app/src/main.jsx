import { useEffect } from "react";
import { createRoot } from "react-dom/client";
import "../app.css";

function Icon({ children, className = "i" }) {
  return <svg className={className} viewBox="0 0 24 24" aria-hidden="true">{children}</svg>;
}

function Sidebar() {
  return (
    <>
      <aside className="sidebar" data-testid="sidebar">
        <div className="logo" role="img" aria-label="Ayam Goreng Bawang Putih Bu Ningsih" />
        <div className="menu-label">ADMIN</div>
        <nav className="nav" aria-label="Navigasi utama">
          <a href="#akun" className="active" data-testid="nav-admin" aria-current="page">
            <Icon><circle cx="9" cy="8" r="3.5" /><path d="M2.5 20c0-3.6 2.9-6 6.5-6s6.5 2.4 6.5 6M17 8v6M14 11h6" /></Icon>
            Manajemen akun
          </a>
        </nav>
        <div className="sb-bottom">
          <button className="sb-hide" id="sbHide" type="button" data-testid="sidebar-hide-button">
            <Icon><rect x="4" y="4" width="16" height="16" rx="2" /><path d="M9 4v16M15 9l-3 3 3 3" /></Icon>
            Sembunyikan sidebar
          </button>
          <button className="sb-logout" id="sbLogout" type="button" data-testid="sidebar-logout-button">
            <Icon><path d="M10 17l5-5-5-5M15 12H3" /><path d="M12 3h6a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2h-6" /></Icon>
            Keluar
          </button>
          <div className="user-card" id="userCard" data-testid="user-card">
            <span className="avatar" id="userAvatar">AD</span>
            <span><b id="userName">Admin</b><small>Admin</small></span>
          </div>
        </div>
      </aside>
      <div className="backdrop" id="backdrop" />
    </>
  );
}

function RequestGroup({ title, description, countId, listId, countLabel }) {
  return (
    <section className="admin-request-group">
      <header className="admin-request-heading">
        <div><h3>{title}</h3><p>{description}</p></div>
        <span id={countId}>{countLabel}</span>
      </header>
      <div className="admin-pending-list" id={listId} />
    </section>
  );
}

function AccountManagement() {
  return (
    <main className="content admin-page" id="akun">
      <div className="owner-page-heading">
        <div><h1>Manajemen Akun</h1><p>Verifikasi akun dan kelola nama, role, serta kata sandi pengguna.</p></div>
      </div>

      <section className="owner-history-stats admin-stats" aria-label="Ringkasan akun">
        <article className="owner-summary-card"><small>Pemilik menunggu</small><strong id="adminPendingOwnerCount">0</strong><p>Perlu persetujuan admin</p></article>
        <article className="owner-summary-card"><small>Karyawan menunggu</small><strong id="adminPendingEmployeeCount">0</strong><p>Bisa diverifikasi admin atau pemilik</p></article>
        <article className="owner-summary-card"><small>Akun aktif</small><strong id="adminActiveCount">0</strong><p>Semua peran yang sudah disetujui</p></article>
      </section>

      <section className="owner-panel admin-all-requests" aria-labelledby="requestsTitle">
        <header className="owner-panel-heading"><div><h2 id="requestsTitle">Permintaan akun</h2><p>Tinjau perubahan akun, pemulihan kata sandi, dan pendaftaran baru.</p></div></header>
        <RequestGroup title="Permintaan perubahan akun" description="Persetujuan diperlukan untuk perubahan email atau kata sandi dari pemilik dan karyawan." countId="adminChangeRequestCount" listId="adminChangeRequests" countLabel="0 permintaan" />
        <RequestGroup title="Permintaan lupa kata sandi" description="Verifikasi identitas pengguna sebelum mengatur ulang sandinya." countId="adminPasswordRequestCount" listId="adminPasswordRequests" countLabel="0 permintaan" />
        <RequestGroup title="Perlu verifikasi" description="Verifikasi akun pemilik atau karyawan yang baru mendaftar." countId="adminPendingTotal" listId="adminPendingList" countLabel="0 akun" />
      </section>

      <section className="owner-panel admin-accounts-panel" aria-labelledby="accountsTitle">
        <header className="owner-panel-heading"><div><h2 id="accountsTitle">Daftar akun</h2><p>Akun yang disetujui, termasuk akun yang sedang dibekukan.</p></div><span id="adminActiveLabel">0 akun</span></header>
        <div className="owner-table-scroll">
          <table className="owner-table">
            <thead><tr><th scope="col">NAMA</th><th scope="col">EMAIL</th><th scope="col">PERAN</th><th scope="col">STATUS</th><th scope="col">AKSI</th></tr></thead>
            <tbody id="adminActiveRows" />
          </table>
        </div>
      </section>
    </main>
  );
}

function PinGate() {
  return (
    <div className="admin-pin-gate" id="adminPinGate">
      <form className="admin-pin-dialog" id="adminPinForm" role="dialog" aria-modal="true" aria-labelledby="adminPinTitle">
        <div className="admin-pin-icon" aria-hidden="true">⌑</div>
        <h1 id="adminPinTitle">Masukkan PIN admin</h1>
        <p>Masukkan PIN untuk membuka halaman admin.</p>
        <p className="admin-runtime-status" id="adminRuntimeStatus" role="status" aria-live="polite">Menyiapkan halaman admin...</p>
        <label className="admin-pin-label" htmlFor="adminPinInput">PIN admin</label>
        <input id="adminPinInput" name="pin" type="password" inputMode="numeric" pattern="[0-9]{6}" maxLength="6" autoComplete="one-time-code" placeholder="••••••" required autoFocus disabled />
        <p className="admin-pin-error" id="adminPinError" role="alert" />
        <button className="owner-primary-btn" type="submit">Buka halaman admin</button>
        <button className="admin-pin-forgot" id="adminForgotPinButton" type="button">Lupa PIN admin?</button>
      </form>
    </div>
  );
}

function loadScript(src) {
  return new Promise((resolve, reject) => {
    const script = document.createElement("script");
    script.src = src;
    script.onload = async () => {
      if (src === "/data-sync.js" && window.WebKasirSync?.ready) {
        try { await window.WebKasirSync.ready; } catch (error) { console.warn("Data bersama belum dapat dimuat:", error.message); }
      }
      resolve();
    };
    script.onerror = () => reject(new Error(`Gagal memuat ${src}`));
    document.body.append(script);
  });
}

function AdminApp() {
  useEffect(() => {
    document.body.classList.add("admin-pin-locked");
    let active = true;
    loadScript("/data-sync.js")
      .then(() => loadScript("/auth.js"))
      .then(() => loadScript("/app.js"))
      .then(() => loadScript("/admin.js"))
      .then(() => {
        if (!active) return;
        document.getElementById("adminRuntimeStatus").textContent = "Halaman siap. Masukkan PIN untuk melanjutkan.";
        const pinInput = document.getElementById("adminPinInput");
        pinInput.disabled = false;
        pinInput.focus();
      })
      .catch((error) => {
        if (!active) return;
        const message = document.getElementById("adminRuntimeStatus");
        if (message) message.textContent = error.message;
      });
    return () => { active = false; };
  }, []);

  return (
    <>
      <Sidebar />
      <div className="main">
        <header className="topbar">
          <button className="sb-open" id="sbOpen" type="button" aria-label="Tampilkan sidebar" data-testid="sidebar-open-button">
            <Icon><path d="M4 7h16M4 12h16M4 17h16" /></Icon>
          </button>
          <div className="date-pill">
            <Icon><rect x="3.5" y="5" width="17" height="15.5" rx="2.5" /><path d="M3.5 10h17M8 3v4M16 3v4" /></Icon>
            <span id="todayDate">1 Desember 2026</span>
          </div>
        </header>
        <AccountManagement />
      </div>
      <PinGate />
      <div id="adminReviewModal" className="owner-modal" aria-hidden="true" />
      <div id="adminResetModal" className="owner-modal" aria-hidden="true" />
      <div id="adminEditModal" className="owner-modal" aria-hidden="true" />
      <div id="toast" className="toast" data-testid="toast" role="status" aria-live="polite" />
    </>
  );
}

createRoot(document.getElementById("root")).render(<AdminApp />);
