import Button from "./shared/Button.jsx";

const tanggalSekarang = new Date();
const tanggalHariIni = new Intl.DateTimeFormat("id-ID", {
  day: "numeric",
  month: "long",
  year: "numeric",
}).format(tanggalSekarang).replace(/\./g, "");
const tanggalIsoLokal = [
  tanggalSekarang.getFullYear(),
  String(tanggalSekarang.getMonth() + 1).padStart(2, "0"),
  String(tanggalSekarang.getDate()).padStart(2, "0"),
].join("-");

function Ikon({ children }) {
  return <svg className="i" viewBox="0 0 24 24" aria-hidden="true">{children}</svg>;
}

export default function Topbar({ title = "Web Kasir", onOpenSidebar }) {
  return (
    <header className="topbar">
      <Button className="sb-open" id="sbOpen" type="button" aria-label="Tampilkan sidebar" onClick={onOpenSidebar} data-testid="sidebar-open-button">
        <Ikon><path d="M4 7h16M4 12h16M4 17h16" /></Ikon>
      </Button>
      <h1 className="topbar-title" id="pageTitle">{title}</h1>
      <div className="date-pill" data-testid="today-date">
        <Ikon><rect x="3.5" y="5" width="17" height="15.5" rx="2.5" /><path d="M3.5 10h17M8 3v4M16 3v4" /></Ikon>
        <time dateTime={tanggalIsoLokal} id="todayDate">{tanggalHariIni}</time>
      </div>
    </header>
  );
}
