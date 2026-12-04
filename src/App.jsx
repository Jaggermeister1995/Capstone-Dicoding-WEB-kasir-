import { useEffect, useState } from "react";
import HalamanLogin from "./pages/login/HalamanLogin.jsx";
import HalamanPemilik from "./pages/pemilik/HalamanPemilik.jsx";
import HalamanKaryawan from "./pages/karyawan/HalamanKaryawan.jsx";
import HalamanManajemenAkun from "./pages/admin/HalamanManajemenAkun.jsx";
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

  useEffect(() => {
    const updateRoute = () => setRoute(readRoute());
    window.addEventListener("hashchange", updateRoute);
    return () => window.removeEventListener("hashchange", updateRoute);
  }, []);

  useEffect(() => {
    document.title = pageTitles[route];
  }, [route]);

  if (route === "pemilik") return <HalamanPemilik />;
  if (route === "karyawan") return <HalamanKaryawan />;
  if (route === "admin") return <HalamanManajemenAkun />;
  return <HalamanLogin />;
}
