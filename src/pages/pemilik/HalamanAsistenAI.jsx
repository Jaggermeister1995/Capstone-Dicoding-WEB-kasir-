import { useCallback, useEffect, useState } from "react";
import {
  askAi,
  fetchAiHistory,
  generateAiInsights,
  predictAiSales,
  reconcileAiStock,
} from "../../services/aiAssistant.js";

const PERIODS = [
  ["latest_day", "Hari terakhir"],
  ["previous_day", "Hari sebelumnya"],
  ["last_7_days", "7 hari terakhir"],
  ["all", "Semua data"],
];
const rupiah = (value) => "Rp" + Math.round(Number(value) || 0).toLocaleString("id-ID");
const localDateKey = () => {
  const date = new Date();
  return [date.getFullYear(), String(date.getMonth() + 1).padStart(2, "0"), String(date.getDate()).padStart(2, "0")].join("-");
};

function historyTitle(item) {
  const input = item.request || {};
  if (item.activity_type === "ask") return input.question || "Pertanyaan";
  if (item.activity_type === "insights") return "Ringkasan · " + (PERIODS.find(([key]) => key === input.period)?.[1] || "Periode");
  if (item.activity_type === "predict") return "Prediksi " + input.days + " hari";
  if (item.activity_type === "reconcile") return "Audit stok · " + input.date;
  return "Data penjualan";
}

function historyAnswer(item) {
  const result = item.response || {};
  if (item.activity_type === "ask") return result.answer || "";
  if (item.activity_type === "insights") return result.insight?.summary || "";
  if (item.activity_type === "predict") {
    const last = result.prediksi?.[0];
    return last ? "Perkiraan awal " + rupiah(last.prediksi_omzet) + " dan " + last.prediksi_porsi + " porsi." : "Prediksi tersimpan.";
  }
  if (item.activity_type === "reconcile") {
    const summary = result.ringkasan_ai;
    return typeof summary === "string" ? summary : summary?.teks || summary?.summary || "Hasil audit stok tersimpan.";
  }
  return "";
}

function auditSummary(result) {
  const summary = result?.ringkasan_ai;
  return typeof summary === "string" ? summary : summary?.teks || summary?.summary || "";
}

export default function HalamanAsistenAI() {
  const [history, setHistory] = useState([]);
  const [historyLoading, setHistoryLoading] = useState(true);
  const [historyError, setHistoryError] = useState("");
  const [period, setPeriod] = useState("all");
  const [question, setQuestion] = useState("");
  const [messages, setMessages] = useState([]);
  const [insight, setInsight] = useState(null);
  const [forecast, setForecast] = useState(null);
  const [reconciliation, setReconciliation] = useState(null);
  const [days, setDays] = useState("7");
  const [stockDate, setStockDate] = useState(localDateKey);
  const [stockStart, setStockStart] = useState("");
  const [stockEnd, setStockEnd] = useState("");
  const [busy, setBusy] = useState("");
  const [error, setError] = useState("");

  const reloadHistory = useCallback(async () => {
    setHistoryLoading(true);
    setHistoryError("");
    try {
      const result = await fetchAiHistory();
      setHistory(result.items || []);
    } catch (loadError) {
      setHistoryError(loadError.message || "Riwayat AI belum dapat dimuat dari Supabase.");
    } finally {
      setHistoryLoading(false);
    }
  }, []);

  useEffect(() => { void reloadHistory(); }, [reloadHistory]);

  async function runAction(key, callback) {
    setBusy(key);
    setError("");
    try {
      const result = await callback();
      await reloadHistory();
      return result;
    } catch (actionError) {
      setError(actionError.message || "Permintaan Asisten AI gagal.");
      return null;
    } finally {
      setBusy("");
    }
  }

  async function submitQuestion(event) {
    event.preventDefault();
    const cleanQuestion = question.trim();
    if (!cleanQuestion || busy) return;
    setMessages((current) => [...current, { question: cleanQuestion, answer: "", pending: true }]);
    setQuestion("");
    const result = await runAction("ask", () => askAi(cleanQuestion, period));
    if (result) {
      setMessages((current) => current.map((message, index) => index === current.length - 1
        ? { question: cleanQuestion, answer: result.answer, source: result.source, followUps: result.follow_ups || [] }
        : message));
    } else {
      setMessages((current) => current.map((message, index) => index === current.length - 1
        ? { ...message, pending: false, failed: true }
        : message));
      setQuestion(cleanQuestion);
    }
  }

  async function submitInsight(event) {
    event.preventDefault();
    const result = await runAction("insights", () => generateAiInsights(period));
    if (result) setInsight(result);
  }

  async function submitForecast(event) {
    event.preventDefault();
    const result = await runAction("predict", () => predictAiSales(Number(days)));
    if (result) setForecast(result);
  }

  async function submitReconciliation(event) {
    event.preventDefault();
    const result = await runAction("reconcile", () => reconcileAiStock({
      date: stockDate,
      stok_ayam_awal: Number(stockStart),
      stok_ayam_sisa: Number(stockEnd),
    }));
    if (result) setReconciliation(result);
  }

  return (
    <main className="dashboard-content ai-page">
      <header className="dashboard-heading ai-page-heading">
        <div>
          <h1>Asisten AI</h1>
          <p>Analisis menggunakan transaksi dan katalog yang tersimpan di Supabase.</p>
        </div>
        <label className="ai-period-field">
          Periode analisis
          <select value={period} onChange={(event) => setPeriod(event.target.value)}>
            {PERIODS.map(([value, label]) => <option key={value} value={value}>{label}</option>)}
          </select>
        </label>
      </header>

      {error && <p className="ai-error" role="alert">{error}</p>}

      <div className="ai-tools-grid">
        <section className="owner-panel ai-panel ai-insight-panel">
          <header className="owner-panel-heading">
            <div><h2>Ringkasan penjualan</h2><p>Temukan produk, kanal, dan catatan yang perlu diperiksa.</p></div>
          </header>
          <form className="ai-panel-body ai-action-row" onSubmit={submitInsight}>
            <button className="owner-primary-btn" type="submit" disabled={Boolean(busy)}>
              {busy === "insights" ? "Menyusun ringkasan…" : "Buat ringkasan"}
            </button>
            {insight && <span className="ai-save-state" role="status">
              Tersimpan di Supabase · {insight.source === "llm" ? "narasi Groq" : "ringkasan berbasis aturan"}
            </span>}
          </form>
          {insight && (
            <div className="ai-result">
              <p>{insight.insight?.summary}</p>
              {insight.data_warnings?.length > 0 && <ul>{insight.data_warnings.map((warning) => <li key={warning}>{warning}</li>)}</ul>}
              {insight.insight?.recommendations?.length > 0 && (
                <div className="ai-recommendations">
                  {insight.insight.recommendations.map((item) => <p key={item.title}><b>{item.title}</b><br />{item.detail}</p>)}
                </div>
              )}
            </div>
          )}
        </section>

        <section className="owner-panel ai-panel ai-chat-panel">
          <header className="owner-panel-heading">
            <div><h2>Tanya data usaha</h2><p>Jawaban AI menggunakan angka dari transaksi Supabase.</p></div>
          </header>
          <div className="ai-chat-log" aria-live="polite">
            {messages.length === 0 && <p className="ai-empty">Contoh: “Menu apa yang paling laku minggu ini?”</p>}
            {messages.map((message, index) => (
              <article className="ai-message" key={index}>
                <p className="ai-question"><b>Kamu</b>{message.question}</p>
                <p className="ai-answer"><b>Asisten</b>{message.pending ? "Sedang memeriksa data…" : message.failed ? "Jawaban gagal dimuat. Kirim ulang pertanyaannya." : message.answer}</p>
                {!message.pending && !message.failed && <small className="ai-save-state">{message.source === "llm" ? "Narasi Groq · tersimpan di Supabase" : "Jawaban berbasis aturan · tersimpan di Supabase"}</small>}
                {message.followUps?.length > 0 && <ul>{message.followUps.map((item) => <li key={item}>{item}</li>)}</ul>}
              </article>
            ))}
          </div>
          <form className="ai-chat-form" onSubmit={submitQuestion}>
            <label htmlFor="aiQuestion">Pertanyaan</label>
            <textarea id="aiQuestion" rows="3" maxLength="500" value={question} onChange={(event) => setQuestion(event.target.value)} placeholder="Tulis pertanyaan tentang penjualan…" required />
            <div className="ai-action-row">
              <small>{question.length}/500</small>
              <button className="owner-primary-btn" type="submit" disabled={Boolean(busy) || !question.trim()}>
                {busy === "ask" ? "Menjawab…" : "Kirim pertanyaan"}
              </button>
            </div>
          </form>
        </section>

        <section className="owner-panel ai-panel">
          <header className="owner-panel-heading">
            <div><h2>Prediksi penjualan</h2><p>Perkiraan omzet dan porsi dari pola transaksi sebelumnya.</p></div>
          </header>
          <form className="ai-panel-body ai-form-stack" onSubmit={submitForecast}>
            <label>Hari ke depan
              <select value={days} onChange={(event) => setDays(event.target.value)}>
                {[7, 14, 30].map((value) => <option key={value} value={value}>{value} hari</option>)}
              </select>
            </label>
            <button className="owner-primary-btn" type="submit" disabled={Boolean(busy)}>
              {busy === "predict" ? "Menghitung…" : "Lihat prediksi"}
            </button>
          </form>
          {forecast && <div className="ai-result"><p>{forecast.data_historis_hari} hari data historis · {forecast.metode}</p>{forecast.prediksi?.slice(0, 7).map((item) => <p className="ai-result-line" key={item.tanggal}><b>{item.tanggal}</b><span>{rupiah(item.prediksi_omzet)} · {item.prediksi_porsi} porsi</span></p>)}</div>}
        </section>

        <section className="owner-panel ai-panel">
          <header className="owner-panel-heading">
            <div><h2>Audit stok ayam</h2><p>Bandingkan stok yang terpakai dengan porsi terjual.</p></div>
          </header>
          <form className="ai-panel-body ai-form-stack" onSubmit={submitReconciliation}>
            <label>Tanggal<input type="date" value={stockDate} onChange={(event) => setStockDate(event.target.value)} required /></label>
            <div className="ai-stock-fields">
              <label>Stok awal (kg)<input type="number" min="0" step="0.01" value={stockStart} onChange={(event) => setStockStart(event.target.value)} required /></label>
              <label>Stok sisa (kg)<input type="number" min="0" step="0.01" value={stockEnd} onChange={(event) => setStockEnd(event.target.value)} required /></label>
            </div>
            <p className="ai-assumption">Takaran ayam per menu belum tersedia di katalog. Hasil pemakaian ayam masih memakai asumsi 1 kg per porsi.</p>
            <button className="owner-primary-btn" type="submit" disabled={Boolean(busy)}>
              {busy === "reconcile" ? "Memeriksa…" : "Jalankan audit"}
            </button>
          </form>
          {reconciliation && <div className="ai-result"><p>{auditSummary(reconciliation)}</p><p className="ai-result-line"><b>Selisih stok</b><span>{reconciliation.selisih_ayam} kg</span></p></div>}
        </section>
      </div>

      <section className="owner-panel ai-history-panel">
        <header className="owner-panel-heading">
          <div><h2>Riwayat Asisten AI</h2><p>Pertanyaan dan hasil analisis tersimpan di Supabase.</p></div>
          <button className="owner-outline-btn" type="button" onClick={() => void reloadHistory()} disabled={historyLoading}>
            {historyLoading ? "Memuat…" : "Muat ulang"}
          </button>
        </header>
        {historyError && <p className="ai-error" role="alert">{historyError}</p>}
        {historyLoading ? <p className="ai-history-empty" role="status">Memuat riwayat dari Supabase…</p>
          : history.length ? <ul className="ai-history-list">{history.map((item) => (
            <li key={item.id}>
              <div><b>{historyTitle(item)}</b><time dateTime={item.created_at}>{new Date(item.created_at).toLocaleString("id-ID")}</time></div>
              <p>{historyAnswer(item)}</p>
            </li>
          ))}</ul> : <p className="ai-history-empty">Belum ada pertanyaan atau analisis tersimpan.</p>}
      </section>
    </main>
  );
}
