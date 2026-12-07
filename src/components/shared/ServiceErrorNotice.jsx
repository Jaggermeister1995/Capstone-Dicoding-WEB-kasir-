import { useEffect, useState } from "react";
import { SERVICE_ERROR_EVENT, SERVICE_RECOVERED_EVENT } from "../../services/serviceErrors.js";

const LABELS = {
  products: "Produk",
  transactions: "Penjualan dan prediksi",
  sync: "Sinkronisasi data",
  "sync-write": "Penyimpanan data bersama",
  account: "Data akun",
  "legacy-products": "Salinan produk lama",
};

export default function ServiceErrorNotice() {
  const [errors, setErrors] = useState(() => [...(window.__webKasirServiceErrors?.values() || [])]);

  useEffect(() => {
    const onError = (event) => {
      const { source, message, retry } = event.detail || {};
      if (!source || !message) return;
      setErrors((current) => [
        ...current.filter((item) => item.source !== source),
        { source, message, retry },
      ]);
    };
    const onRecovered = (event) => {
      const source = event.detail?.source;
      setErrors((current) => current.filter((item) => item.source !== source));
    };
    window.addEventListener(SERVICE_ERROR_EVENT, onError);
    window.addEventListener(SERVICE_RECOVERED_EVENT, onRecovered);
    return () => {
      window.removeEventListener(SERVICE_ERROR_EVENT, onError);
      window.removeEventListener(SERVICE_RECOVERED_EVENT, onRecovered);
    };
  }, []);

  if (!errors.length) return null;

  return (
    <section className="service-error-notice" aria-label="Gangguan layanan" aria-live="assertive">
      {errors.map(({ source, message, retry }) => (
        <div className="service-error-notice__item" role="alert" key={source}>
          <div>
            <strong>{LABELS[source] || "Layanan aplikasi"} belum tersedia</strong>
            <p>{message}</p>
          </div>
          <div className="service-error-notice__actions">
            {retry && <button type="button" onClick={() => Promise.resolve(retry()).catch(() => {})}>Coba lagi</button>}
          </div>
        </div>
      ))}
    </section>
  );
}
