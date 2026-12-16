import { useCallback, useEffect, useRef, useState } from "react";
import {
  askAi,
  fetchAiHistory,
  generateAiInsights,
  predictAiSales,
  reconcileAiStock,
} from "../../services/aiAssistant.js";
import { reportAppError } from "../../services/serviceErrors.js";

const PERIODS = [
  ["latest_day", "Hari terakhir"],
  ["previous_day", "Hari sebelumnya"],
  ["last_7_days", "7 hari terakhir"],
  ["all", "Semua data"],
];
const rupiah = (value) => "Rp" + Math.round(Number(value) || 0).toLocaleString("id-ID");
const numberId = (value) => Number(value || 0).toLocaleString("id-ID", { maximumFractionDigits: 1 });
const localDateKey = () => {
  const date = new Date();
  return [date.getFullYear(), String(date.getMonth() + 1).padStart(2, "0"), String(date.getDate()).padStart(2, "0")].join("-");
};
const makeId = () => globalThis.crypto?.randomUUID?.() || `${Date.now()}-${Math.random()}`;

function forecastNarrative(result) {
  const predictions = Array.isArray(result.prediksi) ? result.prediksi : [];
  if (!predictions.length) return ["Prediksi belum tersedia karena data historis belum cukup."];

  const totalRevenue = predictions.reduce((sum, day) => sum + (Number(day.prediksi_omzet) || 0), 0);
  const totalPortions = predictions.reduce((sum, day) => sum + (Number(day.prediksi_porsi) || 0), 0);
  const historyDays = Number(result.data_historis_hari) || 0;
  const sentences = [
    `Berdasarkan ${historyDays} hari data historis, omzet selama ${predictions.length} hari ke depan diperkirakan sekitar ${rupiah(totalRevenue)} dengan total ${numberId(totalPortions)} porsi.`,
    `Rata-rata per hari diperkirakan mencapai ${rupiah(totalRevenue / predictions.length)} dan sekitar ${numberId(totalPortions / predictions.length)} porsi.`,
  ];

  if (predictions.length <= 7) {
    predictions.forEach((day) => {
      const parsedDate = new Date(`${String(day.tanggal || "").slice(0, 10)}T00:00:00`);
      const date = Number.isNaN(parsedDate.getTime())
        ? day.tanggal
        : parsedDate.toLocaleDateString("id-ID", { day: "numeric", month: "long", year: "numeric" });
      sentences.push(`Pada ${date}, omzet diperkirakan ${rupiah(day.prediksi_omzet)} dengan sekitar ${numberId(day.prediksi_porsi)} porsi.`);
    });
  } else {
    const highest = predictions.reduce((best, day) => Number(day.prediksi_omzet) > Number(best.prediksi_omzet) ? day : best);
    const lowest = predictions.reduce((best, day) => Number(day.prediksi_omzet) < Number(best.prediksi_omzet) ? day : best);
    sentences.push(`Perkiraan omzet tertinggi jatuh pada ${highest.tanggal}, sekitar ${rupiah(highest.prediksi_omzet)}.`);
    sentences.push(`Perkiraan omzet terendah jatuh pada ${lowest.tanggal}, sekitar ${rupiah(lowest.prediksi_omzet)}.`);
  }
  return sentences;
}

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
  if (message.kind === "forecast") return <div className="ai-chat-forecast">
    {forecastNarrative(result).map((sentence, index) => <p key={`${index}-${sentence}`}>{sentence}</p>)}
  </div>;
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
  const [question, setQuestion] = useState("");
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
      reportAppError(error.message || "Riwayat Asisten AI belum dapat dimuat dari Supabase.");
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
      reportAppError(error.message || "Permintaan Asisten AI gagal.");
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
    const normalized = cleanQuestion.toLocaleLowerCase("id-ID");
    const summaryIntent = /\b(ringkasan|ringkas|rangkum)\b/.test(normalized);
    const forecastIntent = /\b(prediksi|prediksikan|ramalkan|perkiraan)\b/.test(normalized);
    const stockIntent = /\b(audit|rekonsiliasi|periksa|cek)\s+(stok|persediaan)\b/.test(normalized);

    if (stockIntent) {
      startReconciliation(cleanQuestion);
      return;
    }
    if (forecastIntent) {
      const requestedDays = Math.min(30, Math.max(1, Number(normalized.match(/\b(\d{1,2})\s*hari\b/)?.[1]) || 7));
      void runConversation(cleanQuestion, () => predictAiSales(requestedDays), (result) => ({
        kind: "forecast", text: "Berikut perkiraan penjualan berdasarkan data sebelumnya.", result, saved: true,
      }));
      return;
    }

    const period = /\b(kemarin|hari sebelumnya)\b/.test(normalized) ? "previous_day"
      : /\b(hari ini|hari terakhir)\b/.test(normalized) ? "latest_day"
        : /\b(minggu ini|seminggu|7 hari terakhir)\b/.test(normalized) ? "last_7_days" : "all";
    if (summaryIntent) {
      void runConversation(cleanQuestion, () => generateAiInsights(period), (result) => ({
        kind: "insight", text: result.insight?.summary || "Ringkasan selesai dibuat.", result, source: result.source, saved: true,
      }));
      return;
    }
    void runConversation(cleanQuestion, () => askAi(cleanQuestion, period), (result) => ({
      kind: "answer", text: result.answer || "Belum ada jawaban.", source: result.source, followUps: result.follow_ups || [], saved: true,
    }));
  }

  function startReconciliation(userText = "Aku ingin mengaudit stok ayam.") {
    if (busy) return;
    setHistoryError("");
    setMessages((current) => [...current,
      { id: makeId(), role: "user", text: userText },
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
      reportAppError(error.message || "Audit stok gagal dijalankan.");
      setMessages((current) => current.map((message) => message.id === answerId
        ? { ...message, kind: "error", text: error.message || "Audit stok gagal dijalankan." }
        : message));
    } finally {
      setBusy(false);
    }
  }

  return (
    <main className="dashboard-content ai-page">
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
            <small>Coba ketik “buat ringkasan”, “prediksi 14 hari”, atau “audit stok ayam”.</small>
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

        <form className="ai-chat-composer" onSubmit={submitQuestion}>
          <label className="ai-visually-hidden" htmlFor="aiQuestion">Tulis pertanyaan tentang usaha</label>
          <textarea id="aiQuestion" rows="2" maxLength="500" value={question} onChange={(event) => setQuestion(event.target.value)} placeholder="Tanya penjualan, ketik ringkasan, prediksi, atau audit stok…" required />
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
