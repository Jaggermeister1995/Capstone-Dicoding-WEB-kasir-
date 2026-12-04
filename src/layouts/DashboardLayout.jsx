import { useEffect, useState } from "react";
import { createPortal } from "react-dom";
import Sidebar from "../components/Sidebar.jsx";
import Topbar from "../components/Topbar.jsx";
import { loadAuthRuntime } from "../services/runtimeScripts.js";

function readSession() {
  try { return JSON.parse(localStorage.getItem("webkasir_session") || "{}"); }
  catch { return {}; }
}

function readAccount(session) {
  const email = String(session.email || "").toLowerCase();
  if (!email) return null;
  try {
    const users = JSON.parse(localStorage.getItem("webkasir_users") || "{}");
    return users[email] || window.WebKasirAuth?.demoUsers?.[email] || null;
  } catch { return null; }
}

export default function DashboardLayout({ role, activePage, onNavigate, title, children }) {
  const [authStatus, setAuthStatus] = useState("loading");
  const [frozen, setFrozen] = useState(false);
  const [collapsed, setCollapsed] = useState(false);
  const [mobileOpen, setMobileOpen] = useState(false);

  useEffect(() => {
    let active = true;
    const validateSession = (session = readSession()) => {
      const account = readAccount(session);
      if (!account || account.deleted || account.approved === false) {
        localStorage.removeItem("webkasir_session");
        window.location.replace("#/login");
        return;
      }
      const normalizedEmail = String(session.email || "").toLowerCase();
      const displayName = account.name || session.name;
      if (session.email !== normalizedEmail || (account.name && session.name !== account.name)) {
        const nextSession = { ...session, email: normalizedEmail, name: displayName };
        localStorage.setItem("webkasir_session", JSON.stringify(nextSession));
        window.dispatchEvent(new CustomEvent("accountnamechange", { detail: { name: nextSession.name } }));
      }
      setFrozen(account.frozen === true);
      setAuthStatus("ready");
    };

    const refreshFromStorage = (event) => {
      if (event?.type === "storage" && event.key !== "webkasir_users" && event.key !== "webkasir_session") return;
      validateSession();
    };
    const updateEmail = (event) => {
      if (!event.detail?.email) return;
      validateSession({ ...readSession(), email: event.detail.email });
    };

    loadAuthRuntime().then(() => {
      if (active) validateSession();
    }).catch(() => {
      if (active) setAuthStatus("error");
    });
    window.addEventListener("storage", refreshFromStorage);
    window.addEventListener("focus", refreshFromStorage);
    window.addEventListener("accountemailchange", updateEmail);
    return () => {
      active = false;
      window.removeEventListener("storage", refreshFromStorage);
      window.removeEventListener("focus", refreshFromStorage);
      window.removeEventListener("accountemailchange", updateEmail);
    };
  }, []);

  useEffect(() => {
    document.body.classList.toggle("sb-collapsed", collapsed);
    document.body.classList.toggle("sb-mobile-open", mobileOpen);
    document.body.classList.toggle("account-frozen", frozen);
    return () => {
      document.body.classList.remove("sb-collapsed", "sb-mobile-open", "account-frozen");
    };
  }, [collapsed, mobileOpen, frozen]);

  function openSidebar() {
    if (window.matchMedia("(max-width: 900px)").matches) setMobileOpen(true);
    else setCollapsed(false);
  }

  function hideSidebar() {
    if (window.matchMedia("(max-width: 900px)").matches) setMobileOpen(false);
    else setCollapsed(true);
  }

  function navigate(page) {
    onNavigate?.(page);
    setMobileOpen(false);
  }

  function logout(force = false) {
    if (!force && !window.confirm("Keluar dari akun?")) return;
    localStorage.removeItem("webkasir_session");
    window.location.hash = "/login";
  }

  if (authStatus === "loading") return <div className="dashboard-guard" role="status">Memeriksa sesi akun…</div>;
  if (authStatus === "error") return <div className="dashboard-guard" role="alert">Sesi akun belum dapat diperiksa. Muat ulang halaman untuk mencoba lagi.</div>;

  return (
    <>
      <div className="dashboard-shell" inert={frozen ? true : undefined}>
        <Sidebar role={role} activePage={activePage} onNavigate={navigate} collapsed={collapsed} mobileOpen={mobileOpen} onHide={hideSidebar} onLogout={() => logout()} onBackdropClick={() => setMobileOpen(false)} />
        <div className="main">
          <Topbar title={title} onOpenSidebar={openSidebar} />
          {children}
        </div>
      </div>
      {frozen && createPortal(
        <div className="account-frozen-overlay">
          <section className="account-frozen-dialog" role="alertdialog" aria-modal="true" aria-labelledby="frozenTitle" aria-describedby="frozenDescription">
            <span className="account-frozen-icon" aria-hidden="true">!</span>
            <h1 id="frozenTitle">Akun dibekukan</h1>
            <p id="frozenDescription">Akses sementara dihentikan oleh admin. Hubungi admin untuk membuka kembali akun.</p>
            <button type="button" className="owner-primary-btn" autoFocus onClick={() => logout(true)}>Keluar</button>
          </section>
        </div>,
        document.body,
      )}
    </>
  );
}
