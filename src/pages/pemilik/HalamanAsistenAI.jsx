import { useCallback, useEffect, useRef, useState } from "react";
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
const makeId = () => globalThis.crypto?.randomUUID?.() || `${Date.now()}-${Math.random()}`;

function historyPrompt(item) {
  const request = item.request || {};
  if (item.activity_type === "ask") return request.question || "Pertanyaan tentang usaha";
  if (item.activity_type === "insights") {
    const period = PERIODS.find(([key]) => key === request.period)?.[1] || "periode pilihan";
    return `Buat ringkasan penjualan · ${period}`;
  }
  if (item.activity_type === "predict") return `Prediksi penjualan · ${request.days || 7} hari ke depan`;
  if (item.activity_type === "reconcile") return `Audit stok ayam · ${request.date || "tanggal pilihan"}`;
  return "Periksa data penjualan";
}

function historyResult(item) {
  const result = item.response || {};
  const type = item.activity_type;
  if (type === "ask") return { kind: "answer", text: result.answer || "Jawaban tersimpan.", source: result.source, followUps: result.follow_ups || [] };
  if (type === "insights") return { kind: "insight", result, text: result.insight?.summary || "Ringkasan tersimpan.", source: result.source };
  if (type === "predict") return { kind: "forecast", result, text: "Berikut perkiraan penjualan berdasarkan data sebelumnya." };
  if (type === "reconcile") {
    const summary = result.ringkasan_ai;
    const text = typeof summary === "string" ? summary : summary?.teks || summary?.summary || "Hasil audit stok tersimpan.";
    return { kind: "reconcile", result, text };
  }
  return { kind: "answer", text: "Data penjualan berhasil diperiksa." };
}

function historyToMessages(items) {
  return [...items].sort((a, b) => new Date(a.created_at) - new Date(b.created_at)).flatMap((item) => {
    const request = item.request || {};
    const userText = item.activity_type === "reconcile"
      ? `${historyPrompt(item)} · stok awal ${request.stok_ayam_awal ?? "-"} kg, sisa ${request.stok_ayam_sisa ?? "-"} kg`
      : historyPrompt(item);
    return [
      { id: `${item.id}-user`, role: "user", text: userText, createdAt: item.created_at },
      { id: `${item.id}-assistant`, role: "assistant", ...historyResult(item), createdAt: item.created_at, saved: true },
    ];
  });
}

function AssistantResult({ message }) {
  const result = message.result || {};
  if (message.kind === "insight") return (
    <>
      <p>{message.text}</p>
      {result.data_warnings?.length > 0 && <ul className="ai-chat-list">{result.data_warnings.map((warning) => <li key={warning}>{warning}</li>)}</ul>}
      {result.insight?.recommendations?.length > 0 && <div className="ai-chat-recommendations">
        {result.insight.recommendations.map((item) => <p key={item.title}><b>{item.title}</b><span>{item.detail}</span></p>)}
      </div>}
    </>
  );
  if (message.kind === "forecast") return (
    <>
      <p>{result.data_historis_hari || 0} hari data historis · {result.metode || "pola transaksi"}</p>
      <div className="ai-chat-forecast">{result.prediksi?.slice(0, 7).map((item) => <p key={item.tanggal}>
        <b>{item.tanggal}</b><span>{rupiah(item.prediksi_omzet)} · {item.prediksi_porsi} porsi</span>
      </p>)}</div>
    </>
  );
  if (message.kind === "reconcile") return (
    <>
      <p>{message.text}</p>
      {result.selisih_ayam != null && <p className="ai-chat-metric"><b>Selisih stok</b><strong>{result.selisih_ayam} kg</strong></p>}
    </>
  );
  return <>
    <p>{message.text}</p>
    {message.followUps?.length > 0 && <ul className="ai-chat-list">{message.followUps.map((item) => <li key={item}>{item}</li>)}</ul>}
  </>;
}

export default function HalamanAsistenAI() {
  const [messages, setMessages] = useState([]);
  const [historyLoading, setHistoryLoading] = useState(true);
  const [historyError, setHistoryError] = useState("");
  const [period, setPeriod] = useState("all");
  const [question, setQuestion] = useState("");
  const [days, setDays] = useState("7");
  const [busy, setBusy] = useState(false);
  const [stockDate, setStockDate] = useState(localDateKey);
  const [stockStart, setStockStart] = useState("");
  const [stockEnd, setStockEnd] = useState("");
  const logRef = useRef(null);

  const reloadHistory = useCallback(async () => {
    setHistoryLoading(true);
    setHistoryError("");
    try {
      const result = await fetchAiHistory();
      setMessages(historyToMessages(result.items || []));
    } catch (error) {
      setHistoryError(error.message || "Riwayat Asisten AI belum dapat dimuat dari Supabase.");
    } finally {
      setHistoryLoading(false);
    }
  }, []);

  useEffect(() => { void reloadHistory(); }, [reloadHistory]);
  useEffect(() => {
    const log = logRef.current;
    if (log) log.scrollTop = log.scrollHeight;
  }, [messages]);

  async function runConversation(userText, action, renderResult) {
    if (busy) return;
    setHistoryError("");
    const userId = makeId();
    const answerId = makeId();
    setMessages((current) => [...current,
      { id: userId, role: "user", text: userText },
      { id: answerId, role: "assistant", kind: "pending", text: "Sedang memeriksa data…" },
    ]);
    setBusy(true);
    try {
      const result = await action();
      setMessages((current) => current.map((message) => message.id === answerId ? { ...renderResult(result), id: answerId, role: "assistant" } : message));
    } catch (error) {
      setMessages((current) => current.map((message) => message.id === answerId
        ? { ...message, kind: "error", text: error.message || "Permintaan Asisten AI gagal." }
        : message));
    } finally {
      setBusy(false);
    }
  }

  function submitQuestion(event) {
    event.preventDefault();
    const cleanQuestion = question.trim();
    if (!cleanQuestion || busy) return;
    setQuestion("");
    void runConversation(cleanQuestion, () => askAi(cleanQuestion, period), (result) => ({
      kind: "answer", text: result.answer || "Belum ada jawaban.", source: result.source, followUps: result.follow_ups || [], saved: true,
    }));
  }

  function createSummary() {
    const periodLabel = PERIODS.find(([key]) => key === period)?.[1] || "Semua data";
    void runConversation(`Buat ringkasan penjualan · ${periodLabel}`, () => generateAiInsights(period), (result) => ({
      kind: "insight", text: result.insight?.summary || "Ringkasan selesai dibuat.", result, source: result.source, saved: true,
    }));
  }

  function createForecast() {
    void runConversation(`Prediksi penjualan · ${days} hari ke depan`, () => predictAiSales(Number(days)), (result) => ({
      kind: "forecast", text: "Berikut perkiraan penjualan berdasarkan data sebelumnya.", result, saved: true,
    }));
  }

  function startReconciliation() {
    if (busy) return;
    setHistoryError("");
    setMessages((current) => [...current,
      { id: makeId(), role: "user", text: "Aku ingin mengaudit stok ayam." },
      { id: makeId(), role: "assistant", kind: "reconcile-form", text: "Masukkan jumlah stok untuk dibandingkan dengan porsi terjual." },
    ]);
  }

  async function submitReconciliation(event) {
    event.preventDefault();
    if (busy) return;
    const formMessage = messages.findLast?.((message) => message.kind === "reconcile-form")
      || [...messages].reverse().find((message) => message.kind === "reconcile-form");
    if (!formMessage) return;
    const payload = { date: stockDate, stok_ayam_awal: Number(stockStart), stok_ayam_sisa: Number(stockEnd) };
    const userId = makeId();
    const answerId = makeId();
    setMessages((current) => [...current.filter((message) => message.id !== formMessage.id),
      { id: userId, role: "user", text: `Stok ${stockDate}: awal ${payload.stok_ayam_awal} kg, sisa ${payload.stok_ayam_sisa} kg` },
      { id: answerId, role: "assistant", kind: "pending", text: "Sedang membandingkan data…" },
    ]);
    setBusy(true);
    try {
      const result = await reconcileAiStock(payload);
      const summary = result.ringkasan_ai;
      const text = typeof summary === "string" ? summary : summary?.teks || summary?.summary || "Audit stok selesai.";
      setMessages((current) => current.map((message) => message.id === answerId
        ? { id: answerId, role: "assistant", kind: "reconcile", text, result, saved: true }
        : message));
    } catch (error) {
      setMessages((current) => current.map((message) => message.id === answerId
        ? { ...message, kind: "error", text: error.message || "Audit stok gagal dijalankan." }
        : message));
    } finally {
      setBusy(false);
    }
  }

  return (
    <main className="dashboard-content ai-page">
      <header className="dashboard-heading ai-page-heading">
        <div>
          <h1>Asisten AI</h1>
          <p>Tanya penjualan, buat ringkasan, prediksi, atau audit stok dalam satu obrolan.</p>
        </div>
      </header>

      <section className="owner-panel ai-chat-shell" aria-label="Obrolan Asisten AI">
        <header className="owner-panel-heading ai-chat-heading">
          <div><h2>Obrolan usaha</h2><p>Jawaban menggunakan data transaksi dan katalog di Supabase.</p></div>
          <button className="owner-outline-btn" type="button" onClick={() => void reloadHistory()} disabled={historyLoading || busy}>
            {historyLoading ? "Memuat…" : "Muat riwayat"}
          </button>
        </header>

        <div className="ai-chat-log" aria-live="polite" ref={logRef}>
          {historyLoading && messages.length === 0 && <p className="ai-chat-state" role="status">Memuat riwayat obrolan…</p>}
          {!historyLoading && messages.length === 0 && <article className="ai-chat-bubble ai-chat-bubble--assistant ai-chat-welcome">
            <b>Asisten</b>
            <p>Halo! Aku bisa membantu membaca penjualan, membuat ringkasan, memprediksi omzet, atau memeriksa stok ayam.</p>
            <small>Mulai dengan menulis pertanyaan atau pilih tindakan di bawah.</small>
          </article>}
          {messages.map((message) => (
            <article className={`ai-chat-bubble ai-chat-bubble--${message.role}${message.kind === "error" ? " is-error" : ""}`} key={message.id}>
              <b>{message.role === "user" ? "Kamu" : "Asisten"}</b>
              {message.kind === "reconcile-form" ? <>
                <p>{message.text}</p>
                <form className="ai-inline-form" onSubmit={submitReconciliation}>
                  <label>Tanggal<input type="date" value={stockDate} onChange={(event) => setStockDate(event.target.value)} required /></label>
                  <div className="ai-inline-fields">
                    <label>Stok awal (kg)<input type="number" min="0" step="0.01" value={stockStart} onChange={(event) => setStockStart(event.target.value)} required /></label>
                    <label>Stok sisa (kg)<input type="number" min="0" step="0.01" value={stockEnd} onChange={(event) => setStockEnd(event.target.value)} required /></label>
                  </div>
                  <small>Takaran ayam per menu belum tersedia. Perhitungan memakai asumsi 1 kg per porsi.</small>
                  <button className="owner-primary-btn" type="submit" disabled={busy}>Jalankan audit</button>
                </form>
              </> : message.kind === "pending" ? <p className="ai-pending" role="status">{message.text}</p>
                : <>
                  <AssistantResult message={message} />
                  {message.saved && <small className="ai-chat-saved">Tersimpan di Supabase{message.createdAt ? ` · ${new Date(message.createdAt).toLocaleString("id-ID")}` : ""}</small>}
                  {message.source && <small className="ai-chat-saved">{message.source === "llm" ? "Narasi AI" : "Ringkasan berbasis data"}</small>}
                </>}
            </article>
          ))}
          {historyError && <p className="ai-chat-error" role="alert">{historyError}</p>}
        </div>

        <div className="ai-chat-actions" aria-label="Tindakan Asisten AI">
          <div className="ai-chat-selects">
            <label>Periode
              <select value={period} onChange={(event) => setPeriod(event.target.value)} disabled={busy}>
                {PERIODS.map(([value, label]) => <option key={value} value={value}>{label}</option>)}
              </select>
            </label>
            <label>Prediksi
              <select value={days} onChange={(event) => setDays(event.target.value)} disabled={busy}>
                {[7, 14, 30].map((value) => <option key={value} value={value}>{value} hari</option>)}
              </select>
            </label>
          </div>
          <div className="ai-chat-quick-actions">
            <button type="button" onClick={createSummary} disabled={busy}>Ringkasan penjualan</button>
            <button type="button" onClick={createForecast} disabled={busy}>Prediksi omzet</button>
            <button type="button" onClick={startReconciliation} disabled={busy}>Audit stok ayam</button>
          </div>
        </div>

        <form className="ai-chat-composer" onSubmit={submitQuestion}>
          <label className="ai-visually-hidden" htmlFor="aiQuestion">Tulis pertanyaan tentang usaha</label>
          <textarea id="aiQuestion" rows="2" maxLength="500" value={question} onChange={(event) => setQuestion(event.target.value)} placeholder="Tulis pertanyaan tentang penjualan…" required />
          <div className="ai-composer-footer">
            <small>{question.length}/500</small>
            <button className="owner-primary-btn" type="submit" disabled={busy || !question.trim()}>
              {busy ? "Memproses…" : "Kirim"}
            </button>
          </div>
        </form>
      </section>
    </main>
  );
}
