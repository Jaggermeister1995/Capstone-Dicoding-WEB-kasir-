import { useEffect, useState } from "react";
import { createPortal } from "react-dom";
import Sidebar from "../components/Sidebar.jsx";
import Topbar from "../components/Topbar.jsx";
import { getCurrentAuthProfile, routeForRole, signOut } from "../services/supabaseAuth.js";
import { supabase } from "../lib/supabaseClient.js";
import { beginSessionLogout, reportAppError, resumeSessionErrorReporting } from "../services/serviceErrors.js";
import { clearAiHistory } from "../services/aiAssistant.js";

export default function DashboardLayout({ role, activePage, onNavigate, title, children }) {
  const [authStatus, setAuthStatus] = useState("loading");
  const [authError, setAuthError] = useState("");
  const [frozen, setFrozen] = useState(false);
  const [collapsed, setCollapsed] = useState(false);
  const [mobileOpen, setMobileOpen] = useState(false);

  useEffect(() => {
    let active = true;
    const timeoutId = window.setTimeout(() => {
      if (!active) return;
      setAuthError("Pemeriksaan sesi belum mendapat respons dari Supabase. Periksa koneksi, lalu coba lagi.");
      setAuthStatus("error");
    }, 15000);
    const validateSession = async () => {
      try {
        const auth = await getCurrentAuthProfile();
        if (!active) return;
        if (!auth?.user) {
          localStorage.removeItem("webkasir_session");
          window.location.replace("#/login");
          return;
        }
        const { profile } = auth;
        if (!profile) throw new Error("Profil akun tidak ditemukan. Pastikan migration profiles sudah dijalankan.");
        if (!profile.approved || profile.frozen) {
          const message = profile.frozen
            ? "Akun sedang dibekukan. Hubungi Pemilik atau Admin."
            : "Akun masih menunggu persetujuan Pemilik atau Admin.";
          sessionStorage.setItem("webkasir_auth_notice", message);
          await signOut();
          localStorage.removeItem("webkasir_session");
          window.location.replace("#/login");
          return;
        }
        const nextSession = { name: profile.name || profile.email, role: profile.role, email: profile.email };
        localStorage.setItem("webkasir_session", JSON.stringify(nextSession));
        window.dispatchEvent(new CustomEvent("accountnamechange", { detail: { name: nextSession.name } }));
        const expectedRole = role === "owner" ? "pemilik" : role === "employee" ? "karyawan" : role;
        if (routeForRole(profile.role) !== expectedRole) {
          window.location.replace(`#/${routeForRole(profile.role)}`);
          return;
        }
        setFrozen(profile.frozen === true);
        window.clearTimeout(timeoutId);
        setAuthStatus("ready");
      } catch (error) {
        window.clearTimeout(timeoutId);
        if (active) {
          setAuthError(error?.message || "Sesi akun belum dapat diperiksa. Periksa koneksi lalu coba lagi.");
          setAuthStatus("error");
        }
      }
    };

    void validateSession();
    const onFocus = () => { void validateSession(); };
    const { data: { subscription } } = supabase.auth.onAuthStateChange((event) => {
      if (event === "SIGNED_OUT") window.location.replace("#/login");
    });
    window.addEventListener("focus", onFocus);
    return () => {
      active = false;
      window.clearTimeout(timeoutId);
      window.removeEventListener("focus", onFocus);
      subscription?.unsubscribe();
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

  async function logout(force = false) {
    if (!force && !window.confirm("Keluar dari akun?")) return;
    beginSessionLogout();
    if (role === "owner") {
      try {
        await clearAiHistory();
      } catch (error) {
        resumeSessionErrorReporting();
        reportAppError(error.message || "Riwayat chatbot belum dapat dihapus. Periksa koneksi, lalu coba lagi.");
        return;
      }
    }
    try { await signOut(); } catch {}
    localStorage.removeItem("webkasir_session");
    window.location.hash = "/login";
  }

  if (authStatus === "loading") return <div className="dashboard-guard" role="status">Memeriksa sesi akun…</div>;
  if (authStatus === "error") return <div className="dashboard-guard" role="alert">
    <p>{authError || "Sesi akun belum dapat diperiksa. Periksa koneksi lalu coba lagi."}</p>
    <button type="button" className="owner-primary-btn" onClick={() => window.location.reload()}>Coba lagi</button>
  </div>;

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
