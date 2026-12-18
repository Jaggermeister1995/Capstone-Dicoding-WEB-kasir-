import { useEffect, useState } from "react";
import Button from "./shared/Button.jsx";

const menus = {
  owner: [
    ["nav-ringkasan", "Ringkasan", "chart"],
    ["nav-asisten-ai", "Asisten AI", "chat"],
    ["nav-produk", "Produk", "products"],
    ["nav-keuangan", "Riwayat Keuangan", "finance"],
    ["nav-karyawan", "Karyawan", "people"],
    ["nav-pengaturan", "Pengaturan", "settings"],
  ],
  employee: [
    ["nav-buat-pesanan", "Buat Pesanan", "order"],
    ["nav-riwayat", "Riwayat", "history"],
    ["nav-pengaturan", "Pengaturan", "settings"],
  ],
  admin: [
    ["nav-admin", "Manajemen akun", "people"],
    ["nav-log-akun", "Log akun", "history"],
    ["nav-pengaturan", "Pengaturan", "settings"],
  ],
};

const pageTitles = {
  owner: { "nav-ringkasan": "Ringkasan Penjualan", "nav-asisten-ai": "Asisten AI", "nav-produk": "Produk", "nav-keuangan": "Riwayat Keuangan", "nav-karyawan": "Karyawan", "nav-pengaturan": "Pengaturan Akun" },
  employee: { "nav-buat-pesanan": "Buat Pesanan", "nav-riwayat": "Riwayat Pesanan", "nav-pengaturan": "Pengaturan Akun" },
  admin: { "nav-admin": "Manajemen Akun", "nav-log-akun": "Log Akun", "nav-pengaturan": "Pengaturan Akun" },
};

function Icon({ name }) {
  const paths = {
    chart: <><rect x="4" y="4" width="16" height="16" rx="2.5" /><path d="M8 16v-4M12 16V9M16 16v-6" /></>,
    chat: <><path d="M5 5.5h14a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2h-8l-5 3v-3.5a2 2 0 0 1-3-1.5v-8a2 2 0 0 1 2-2Z" /><path d="M8 10h8M8 13.5h5" /></>,
    history: <><circle cx="12" cy="12" r="9" /><path d="M12 7v5l3 2" /></>,
    products: <><rect x="4" y="4" width="16" height="16" rx="2.5" /><path d="M8 10h8M8 14h8" /></>,
    finance: <><rect x="3" y="6" width="18" height="13" rx="2" /><path d="M3 10h18M7 15h4" /></>,
    people: <><circle cx="9" cy="8" r="3.5" /><path d="M2.5 20c0-3.6 2.9-6 6.5-6s6.5 2.4 6.5 6" /><circle cx="16.5" cy="9" r="3" /><path d="M17 14c2.8.3 4.8 2.5 4.8 5.5" /></>,
    settings: <><circle cx="12" cy="12" r="3" /><path d="m19.4 15 .1.1a1.7 1.7 0 1 1-2.4 2.4l-.1-.1a1.7 1.7 0 0 0-2.9 1.2v.2a1.7 1.7 0 1 1-3.4 0v-.2a1.7 1.7 0 0 0-2.9-1.2l-.1.1a1.7 1.7 0 1 1-2.4-2.4l.1-.1a1.7 1.7 0 0 0-1.2-2.9H4a1.7 1.7 0 1 1 0-3.4h.2a1.7 1.7 0 0 0 1.2-2.9l-.1-.1a1.7 1.7 0 1 1 2.4-2.4l.1.1a1.7 1.7 0 0 0 2.9-1.2V2a1.7 1.7 0 1 1 3.4 0v.2a1.7 1.7 0 0 0 2.9 1.2l.1-.1a1.7 1.7 0 1 1 2.4 2.4l-.1.1a1.7 1.7 0 0 0 1.2 2.9h.2a1.7 1.7 0 1 1 0 3.4h-.2a1.7 1.7 0 0 0-1.2 2.9z" /></>,
    order: <><rect x="4" y="4" width="16" height="16" rx="3" /><path d="M8 9.5h8M8 13h8M8 16.5h5" /></>,
  };
  return <svg className="i" viewBox="0 0 24 24" aria-hidden="true">{paths[name]}</svg>;
}

const pageKeys = {
  "nav-ringkasan": "summary",
  "nav-asisten-ai": "ai",
  "nav-produk": "products",
  "nav-keuangan": "finance",
  "nav-karyawan": "employees",
  "nav-pengaturan": "settings",
  "nav-buat-pesanan": "order",
  "nav-riwayat": "history",
  "nav-admin": "admin",
  "nav-log-akun": "logs",
};

export default function Sidebar({ role = "employee", activePage, onNavigate, onHide, onLogout, onBackdropClick }) {
  const normalizedRole = menus[role] ? role : "employee";
  const roleLabel = normalizedRole === "owner" ? "Pemilik" : normalizedRole === "admin" ? "Admin" : "Karyawan";
  const [hasAdminRecovery, setHasAdminRecovery] = useState(() => {
    try {
      const requests = JSON.parse(localStorage.getItem("webkasir_admin_recovery_requests") || "[]");
      return Array.isArray(requests) && requests.some((request) => request.status === "pending");
    } catch { return false; }
  });
  const [hasAdminSettingRequest, setHasAdminSettingRequest] = useState(false);
  const [hasNewAdminAccountRequest, setHasNewAdminAccountRequest] = useState(false);
  const [pendingCredentialCount, setPendingCredentialCount] = useState(0);
  const [displayName, setDisplayName] = useState(() => {
    try { return JSON.parse(localStorage.getItem("webkasir_session") || "{}").name || "Razan"; }
    catch { return "Razan"; }
  });

  useEffect(() => {
    const updateName = (event) => {
      if (event.type === "accountnamechange" && event.detail?.name) setDisplayName(event.detail.name);
      else {
        try { setDisplayName(JSON.parse(localStorage.getItem("webkasir_session") || "{}").name || "Razan"); }
        catch { setDisplayName("Razan"); }
      }
    };
    window.addEventListener("accountnamechange", updateName);
    window.addEventListener("storage", updateName);
    return () => {
      window.removeEventListener("accountnamechange", updateName);
      window.removeEventListener("storage", updateName);
    };
  }, []);
  useEffect(() => {
    const onAdminSettingRequests = (event) => setHasAdminSettingRequest(Number(event.detail?.pendingCount) > 0);
    window.addEventListener("webkasir:admin-setting-requests", onAdminSettingRequests);
    return () => window.removeEventListener("webkasir:admin-setting-requests", onAdminSettingRequests);
  }, []);
  useEffect(() => {
    const onNewAdminAccounts = (event) => setHasNewAdminAccountRequest(Number(event.detail?.pendingCount) > 0);
    window.addEventListener("webkasir:new-admin-accounts", onNewAdminAccounts);
    return () => window.removeEventListener("webkasir:new-admin-accounts", onNewAdminAccounts);
  }, []);
  useEffect(() => {
    const refreshRecoveryBadge = (event) => {
      if (event?.type === "storage" && event.key !== "webkasir_admin_recovery_requests") return;
      try {
        const requests = JSON.parse(localStorage.getItem("webkasir_admin_recovery_requests") || "[]");
        setHasAdminRecovery(Array.isArray(requests) && requests.some((request) => request.status === "pending"));
      } catch { setHasAdminRecovery(false); }
    };
    window.addEventListener("storage", refreshRecoveryBadge);
    window.addEventListener("focus", refreshRecoveryBadge);
    return () => {
      window.removeEventListener("storage", refreshRecoveryBadge);
      window.removeEventListener("focus", refreshRecoveryBadge);
    };
  }, []);
  useEffect(() => {
    const onCredentialRequests = (event) => {
      setPendingCredentialCount(Number(event.detail?.pendingCount) || 0);
    };
    window.addEventListener("webkasir:credential-requests", onCredentialRequests);
    return () => window.removeEventListener("webkasir:credential-requests", onCredentialRequests);
  }, []);
  const initials = displayName.trim().split(/\s+/).map((part) => part[0]).join("").slice(0, 2).toUpperCase() || "RA";

  return (
    <>
      <aside className="sidebar" data-testid="sidebar">
        <div className="logo" role="img" aria-label="Ayam Goreng Bawang Putih Bu Ningsih" />
        <div className="menu-label">{normalizedRole === "admin" ? "ADMIN" : "MENU"}</div>
        <nav className="nav" aria-label="Navigasi utama">
          {menus[normalizedRole].map(([testId, label, icon], index) => {
            const pageKey = pageKeys[testId];
            const isActive = activePage ? activePage === pageKey : index === 0;
            return (
            <a key={testId} href={normalizedRole === "admin" && testId === "nav-admin" ? "#akun" : "#"} className={isActive ? "active" : undefined} aria-current={isActive ? "page" : undefined} data-react-managed="true" data-testid={testId} data-page-title={pageTitles[normalizedRole][testId]} onClick={(event) => { event.preventDefault(); onNavigate?.(pageKey); }}>
              <Icon name={icon} />{label}
              {normalizedRole === "owner" && testId === "nav-karyawan" && <span className="nav-notification-badge" id="adminRecoveryBadge" hidden={!hasAdminRecovery && !hasAdminSettingRequest && !hasNewAdminAccountRequest} aria-label={hasAdminRecovery || hasAdminSettingRequest || hasNewAdminAccountRequest ? "Ada permintaan akun Admin" : undefined}>!</span>}
              {normalizedRole === "admin" && testId === "nav-admin" && <span className="nav-notification-badge" hidden={!pendingCredentialCount} aria-label={pendingCredentialCount ? `${pendingCredentialCount} permintaan verifikasi akun` : undefined}>{pendingCredentialCount}</span>}
            </a>
          );})}
        </nav>
        <div className="sb-bottom">
          <Button className="sb-hide" id="sbHide" type="button" onClick={onHide} data-testid="sidebar-hide-button">
            <svg className="i" viewBox="0 0 24 24" aria-hidden="true"><rect x="4" y="4" width="16" height="16" rx="2" /><path d="M9 4v16M15 9l-3 3 3 3" /></svg>
            Sembunyikan sidebar
          </Button>
          <Button className="sb-logout" id="sbLogout" type="button" onClick={onLogout} data-testid="sidebar-logout-button">
            <svg className="i" viewBox="0 0 24 24" aria-hidden="true"><path d="M10 17l5-5-5-5M15 12H3" /><path d="M12 3h6a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2h-6" /></svg>
            Keluar
          </Button>
          <div className="user-card" id="userCard" data-testid="user-card">
            <span className="avatar" id="userAvatar">{initials}</span>
            <span><b id="userName">{displayName}</b><small>{roleLabel}</small></span>
          </div>
        </div>
      </aside>
      <div className="backdrop" id="backdrop" onClick={onBackdropClick} />
    </>
  );
}
