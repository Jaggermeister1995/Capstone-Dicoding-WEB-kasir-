import { useEffect, useState } from "react";
import { createPortal } from "react-dom";
import HalamanLogin from "./pages/login/HalamanLogin.jsx";
import HalamanPemilik from "./pages/pemilik/HalamanPemilik.jsx";
import HalamanKaryawan from "./pages/karyawan/HalamanKaryawan.jsx";
import HalamanManajemenAkun from "./pages/admin/HalamanManajemenAkun.jsx";
import { SERVICE_ERROR_EVENT, SESSION_LOGOUT_EVENT, reportServiceError } from "./services/serviceErrors.js";
import "../app.css";
import "./login-tailwind.css";

const pageTitles = {
  login: "Masuk | Web Kasir",
  pemilik: "Ringkasan | Web Kasir",
  karyawan: "Buat Pesanan | Web Kasir",
  admin: "Manajemen Akun | Web Kasir",
};

function readRoute() {
  const route = window.location.hash.replace(/^#\/?/, "").split("/")[0];
  return Object.hasOwn(pageTitles, route) ? route : "login";
}

export default function App() {
  const [route, setRoute] = useState(readRoute);
  const [blockingError, setBlockingError] = useState(() => [...(window.__webKasirServiceErrors?.values() || [])][0] || null);

  useEffect(() => {
    const updateRoute = () => setRoute(readRoute());
    window.addEventListener("hashchange", updateRoute);
    return () => window.removeEventListener("hashchange", updateRoute);
  }, []);

  useEffect(() => {
    document.title = pageTitles[route];
  }, [route]);

  useEffect(() => {
    const onServiceError = (event) => {
      if (window.__webKasirLoggingOut) return;
      const { message } = event.detail || {};
      if (message) setBlockingError({ message });
    };
    const onSessionLogout = () => setBlockingError(null);
    const onRuntimeError = (event) => {
      if (event.target !== window) return;
      reportServiceError("app", event.message || "Terjadi kesalahan pada aplikasi. Muat ulang untuk mencoba lagi.");
    };
    const onUnhandledRejection = (event) => {
      reportServiceError("app", event.reason?.message || "Permintaan gagal diproses. Periksa koneksi, lalu coba lagi.");
    };
    window.addEventListener(SERVICE_ERROR_EVENT, onServiceError);
    window.addEventListener(SESSION_LOGOUT_EVENT, onSessionLogout);
    window.addEventListener("error", onRuntimeError);
    window.addEventListener("unhandledrejection", onUnhandledRejection);
    return () => {
      window.removeEventListener(SERVICE_ERROR_EVENT, onServiceError);
      window.removeEventListener(SESSION_LOGOUT_EVENT, onSessionLogout);
      window.removeEventListener("error", onRuntimeError);
      window.removeEventListener("unhandledrejection", onUnhandledRejection);
    };
  }, []);

  const page = route === "pemilik" ? <HalamanPemilik />
    : route === "karyawan" ? <HalamanKaryawan />
      : route === "admin" ? <HalamanManajemenAkun />
        : <HalamanLogin />;

  return <>
    <div id="app-content" inert={blockingError ? true : undefined}>{page}</div>
    {blockingError && createPortal(
      <div className="app-error-overlay">
        <section className="app-error-dialog" role="alertdialog" aria-modal="true" aria-labelledby="appErrorTitle" aria-describedby="appErrorMessage">
          <span className="app-error-mark" aria-hidden="true">!</span>
          <h1 id="appErrorTitle">Terjadi kendala</h1>
          <p id="appErrorMessage">{blockingError.message}</p>
          <button type="button" className="owner-primary-btn" autoFocus onClick={() => window.location.reload()}>Coba lagi</button>
        </section>
      </div>,
      document.body,
    )}
  </>;
}
