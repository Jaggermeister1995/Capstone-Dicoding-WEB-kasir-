/* Asisten AI (Groq) — bagian dari dashboard pemilik.
 * Dibungkus IIFE agar tidak bentrok dengan variabel global di app.js / pemilik.js / settings.js.
 * Dimuat setelah pemilik.js; aktif saat tab "Asisten AI" dibuka (event "ownerviewshow" = "ai").
 */
(function () {
  "use strict";

  // Diteruskan Vite ke backend AI (lihat server.proxy di vite.config.js), jadi aman dipakai lewat HTTPS/LAN.
  const API_BASE = "/ai-api";
  const STATUS_INTERVAL_MS = 30000;

  const $ = (id) => document.getElementById(id);
  const view = $("ownerAiView");
  const modal = $("aiKeyModal");
  if (!view || !modal) return;

  const esc = (value) => String(value ?? "").replace(/[&<>"']/g, (c) => (
    { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]
  ));
  const money = (n) => "Rp" + Math.round(Number(n) || 0).toLocaleString("id-ID");
  const notify = (msg) => { if (typeof showToast === "function") showToast(msg); };

  async function api(path, options) {
    let res;
    try {
      res = await fetch(API_BASE + path, options);
    } catch (e) {
      throw new Error("Tidak dapat terhubung ke server AI. Pastikan backend AI (port 8000) sudah berjalan.");
    }
    let data = {};
    try { data = await res.json(); } catch (e) { /* respons bukan JSON */ }
    if (!res.ok) {
      const detail = data.detail;
      throw new Error(typeof detail === "string" ? detail : (detail ? JSON.stringify(detail) : "Permintaan gagal (" + res.status + ")"));
    }
    return data;
  }

  const postJson = (path, body) => api(path, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body)
  });

  /* ---------- Tab ---------- */
  function switchTab(name) {
    view.querySelectorAll(".ai-tab").forEach((t) => t.classList.toggle("active", t.dataset.aiTab === name));
    view.querySelectorAll(".ai-panel").forEach((p) => p.classList.toggle("active", p.id === "aiTab-" + name));
  }

  /* ---------- Status Groq ---------- */
  let statusTimer = null;

  async function checkGroqStatus() {
    const badge = $("aiStatusBadge");
    const text = $("aiStatusText");
    try {
      const data = await api("/v1/config/groq-status");
      const on = Boolean(data.connected);
      badge.classList.toggle("is-on", on);
      text.textContent = on ? "Groq AI Terhubung" : "Groq API Belum Terhubung";
    } catch (e) {
      badge.classList.remove("is-on");
      text.textContent = "Server AI tidak terjangkau";
    }
  }

  function startStatusPolling() {
    if (statusTimer) return;
    checkGroqStatus();
    statusTimer = setInterval(checkGroqStatus, STATUS_INTERVAL_MS);
  }

  function stopStatusPolling() {
    clearInterval(statusTimer);
    statusTimer = null;
  }

  /* ---------- Modal API key ---------- */
  function openModal() {
    modal.classList.add("is-open");
    modal.setAttribute("aria-hidden", "false");
    $("aiKeyInput").focus();
  }

  function closeModal() {
    modal.classList.remove("is-open");
    modal.setAttribute("aria-hidden", "true");
    $("aiModalAlert").innerHTML = "";
  }

  async function saveGroqKey() {
    const key = $("aiKeyInput").value.trim();
    const box = $("aiModalAlert");
    if (!key.startsWith("gsk_")) {
      box.innerHTML = '<div class="ai-alert ai-alert--err">API key harus dimulai dengan "gsk_"</div>';
      return;
    }
    try {
      const data = await postJson("/v1/config/groq-key", { api_key: key });
      box.innerHTML = '<div class="ai-alert ai-alert--ok">✓ ' + esc(data.message || "Tersimpan") + "</div>";
      $("aiKeyInput").value = "";
      setTimeout(() => { closeModal(); checkGroqStatus(); }, 1500);
    } catch (e) {
      box.innerHTML = '<div class="ai-alert ai-alert--err">✗ ' + esc(e.message) + "</div>";
    }
  }

  /* ---------- Ringkasan otomatis ---------- */
  async function generateInsights() {
    const period = $("aiInsightPeriod").value;
    const out = $("aiInsightsResult");
    out.innerHTML = "<p>Memuat...</p>";
    try {
      const { insight, facts } = await postJson("/v1/insights", { period });
      let html = `
        <div class="ai-note">
          <h3>📊 Ringkasan Utama</h3>
          <p>${esc(insight.summary)}</p>
        </div>`;

      if (facts) {
        const metrics = [
          ["Total Porsi", `${esc(facts.total_porsi)} porsi`],
          ["Jumlah Transaksi", `${esc(facts.total_transaksi)} trx`],
          ["Pendapatan Tercatat", money(facts.pendapatan_tercatat)],
          ["Estimasi Total", money(facts.estimasi_total)]
        ];
        html += '<div class="ai-metrics">' + metrics.map(([label, value]) =>
          `<div class="ai-metric"><small>${label}</small><b>${value}</b></div>`).join("") + "</div>";
      }

      if (insight.product_insight) {
        html += `<div class="ai-block"><h3>🍗 ${esc(insight.product_insight.headline)}</h3>
          <ul>${(insight.product_insight.points || []).map((p) => `<li>${esc(p)}</li>`).join("")}</ul></div>`;
      }

      if (insight.channel_analysis) {
        const pts = insight.channel_analysis.points || [];
        html += `<div class="ai-block"><h3>📱 ${esc(insight.channel_analysis.headline)}</h3>
          ${pts.length ? `<ul>${pts.map((p) => `<li>${esc(p)}</li>`).join("")}</ul>` : ""}</div>`;
      }

      if (insight.recommendations && insight.recommendations.length) {
        html += '<div class="ai-block ai-block--warn"><h3>💡 Rekomendasi &amp; Perhatian</h3>' +
          insight.recommendations.map((r) => `
            <div class="ai-rec">
              <div class="ai-rec-title">${esc(r.title)} ${r.priority === "tinggi" ? '<span class="ai-tag">TINGGI</span>' : ""}</div>
              <p>${esc(r.detail)}</p>
            </div>`).join("") + "</div>";
      }
      out.innerHTML = html;
    } catch (e) {
      out.innerHTML = '<div class="ai-alert ai-alert--err">Error: ' + esc(e.message) + "</div>";
    }
  }

  /* ---------- Tanya jawab ---------- */
  const chat = $("aiChat");
  let chatStarted = false;
  let chatBusy = false;

  function scrollChat() { chat.scrollTop = chat.scrollHeight; }

  function addUserMessage(text) {
    chat.insertAdjacentHTML("beforeend", `<div class="ai-row ai-row--user"><div class="ai-bubble ai-bubble--user">${esc(text)}</div></div>`);
  }

  function addAssistantMessage(data) {
    let html = `<div class="ai-row"><div class="ai-bubble">
      <div class="ai-who">🤖 Asisten AI</div>
      <p>${esc(data.answer)}</p>`;
    if (data.points && data.points.length) {
      html += `<ul>${data.points.map((p) => `<li>${esc(p)}</li>`).join("")}</ul>`;
    }
    if (data.facts_used && data.facts_used.length) {
      html += `<div class="ai-facts"><small>📊 Data Pendukung:</small><div>${data.facts_used.map((f) => `<span>${esc(f)}</span>`).join("")}</div></div>`;
    }
    html += "</div></div>";
    if (data.follow_ups && data.follow_ups.length) {
      html += `<div class="ai-followups"><small>💬 Lanjutkan:</small><div>${data.follow_ups.map((f) =>
        `<button type="button" class="ai-quick" data-ai-ask="${esc(f)}">${esc(f)}</button>`).join("")}</div></div>`;
    }
    chat.insertAdjacentHTML("beforeend", html);
  }

  async function askQuestion(preset) {
    const input = $("aiQuestion");
    const q = (typeof preset === "string" ? preset : input.value).trim();
    if (!q || chatBusy) return;

    if (!chatStarted) {
      chat.innerHTML = "";
      $("aiQuick").hidden = true;
      chatStarted = true;
    }
    chatBusy = true;
    input.value = "";
    addUserMessage(q);
    chat.insertAdjacentHTML("beforeend", '<div class="ai-row" id="aiLoading"><div class="ai-bubble"><div class="ai-who">🤖 Asisten AI</div><p>Mengetik...</p></div></div>');
    scrollChat();

    try {
      const data = await postJson("/v1/ask", { question: q, include_facts: true });
      $("aiLoading")?.remove();
      addAssistantMessage(data);
    } catch (e) {
      $("aiLoading")?.remove();
      chat.insertAdjacentHTML("beforeend", `<div class="ai-alert ai-alert--err">Error: ${esc(e.message)}</div>`);
    } finally {
      chatBusy = false;
      scrollChat();
    }
  }

  /* ---------- Prediksi ---------- */
  async function predictForecast() {
    const days = Math.min(30, Math.max(1, parseInt($("aiPredDays").value, 10) || 7));
    $("aiPredDays").value = days;
    const out = $("aiPredictResult");
    out.innerHTML = "<p>Memuat...</p>";
    try {
      const data = await api("/v1/predict?days=" + days);
      let html = "";

      if (data.mae_omzet !== undefined || data.mae_porsi !== undefined) {
        html += `<div class="ai-note"><h3>📈 Metrik Akurasi Model</h3><div class="ai-inline">
          ${data.mae_omzet !== undefined ? `<span>MAE Omzet: <b>${money(data.mae_omzet)}</b></span>` : ""}
          ${data.mae_porsi !== undefined ? `<span>MAE Porsi: <b>${Number(data.mae_porsi).toFixed(1)}</b></span>` : ""}
          ${data.metode ? `<span>Metode: <b>${esc(data.metode)}</b></span>` : ""}
        </div></div>`;
      }

      if (data.prediksi && data.prediksi.length) {
        const dayNames = ["Senin", "Selasa", "Rabu", "Kamis", "Jumat", "Sabtu", "Minggu"];
        const rows = data.prediksi.map((p) => {
          const tanggal = new Date(p.tanggal).toLocaleDateString("id-ID", { day: "numeric", month: "short" });
          return `<tr>
            <td>${esc(tanggal)}</td>
            <td>${esc(dayNames[p.day_of_week] || "")}</td>
            <td class="ai-num"><b>${Math.round(p.prediksi_porsi)} porsi</b></td>
            <td class="ai-num">${esc(p.prediksi_kebutuhan_ayam)} potong</td>
            <td class="ai-num ai-accent"><b>${money(p.prediksi_omzet)}</b></td>
          </tr>`;
        }).join("");
        html += `<div class="ai-block"><h3>📅 Proyeksi ${days} Hari Ke Depan</h3>
          <div class="ai-scroll"><table class="ai-table"><thead><tr>
            <th>Tanggal</th><th>Hari</th><th class="ai-num">Prediksi Porsi</th><th class="ai-num">Kebutuhan Ayam</th><th class="ai-num">Prediksi Omzet</th>
          </tr></thead><tbody>${rows}</tbody></table></div></div>`;
      }
      out.innerHTML = html || "<p>Belum ada data prediksi.</p>";
    } catch (e) {
      out.innerHTML = '<div class="ai-alert ai-alert--err">Error: ' + esc(e.message) + "</div>";
    }
  }

  /* ---------- Audit stok ---------- */
  async function auditStock() {
    const date = $("aiRecDate").value;
    const start = parseInt($("aiRecStart").value, 10);
    const end = parseInt($("aiRecEnd").value, 10);
    if (!date) { notify("Tanggal harus diisi"); return; }
    if (Number.isNaN(start) || Number.isNaN(end)) { notify("Stok awal dan sisa harus berupa angka"); return; }

    const out = $("aiReconcileResult");
    out.innerHTML = "<p>Memuat...</p>";
    try {
      const data = await postJson("/v1/reconcile", { date, stok_ayam_awal: start, stok_ayam_sisa: end });
      const diff = Number(data.selisih_ayam) || 0;
      const diffClass = diff === 0 ? "is-ok" : diff > 0 ? "is-warn" : "is-bad";
      let html = `<div class="ai-metrics">
        <div class="ai-metric"><small>Stok Awal</small><b>${esc(data.stok_ayam_awal)} potong</b></div>
        <div class="ai-metric"><small>Terpakai Aktual</small><b>${esc(data.ayam_terpakai_aktual)} potong</b></div>
        <div class="ai-metric"><small>Terjual Sistem</small><b>${esc(data.ayam_terjual_sistem)} potong</b></div>
        <div class="ai-metric ai-metric--diff ${diffClass}"><small>Selisih Ayam</small><b>${diff > 0 ? "+" : ""}${diff} potong</b></div>
      </div>`;
      if (data.ringkasan_ai) {
        html += `<div class="ai-note"><h3>🤖 Catatan Audit AI</h3><p>${esc(data.ringkasan_ai)}</p></div>`;
      }
      out.innerHTML = html;
    } catch (e) {
      out.innerHTML = '<div class="ai-alert ai-alert--err">Error: ' + esc(e.message) + "</div>";
    }
  }

  /* ---------- Event wiring (delegasi, tanpa onclick inline) ---------- */
  const actions = {
    "open-key": openModal,
    "generate-insights": generateInsights,
    "send-question": () => askQuestion(),
    "predict": predictForecast,
    "audit": auditStock
  };

  view.addEventListener("click", (e) => {
    const tab = e.target.closest(".ai-tab");
    if (tab) { switchTab(tab.dataset.aiTab); return; }
    const ask = e.target.closest("[data-ai-ask]");
    if (ask) { askQuestion(ask.dataset.aiAsk); return; }
    const btn = e.target.closest("[data-ai-action]");
    if (btn && actions[btn.dataset.aiAction]) actions[btn.dataset.aiAction]();
  });

  $("aiQuestion").addEventListener("keydown", (e) => {
    if (e.key === "Enter") { e.preventDefault(); askQuestion(); }
  });

  modal.addEventListener("click", (e) => {
    if (e.target === modal || e.target.closest("[data-ai-close]")) closeModal();
    if (e.target.closest("[data-ai-save-key]")) saveGroqKey();
  });
  document.addEventListener("keydown", (e) => {
    if (e.key === "Escape" && modal.classList.contains("is-open")) closeModal();
  });

  window.addEventListener("ownerviewshow", (e) => {
    if (e.detail === "ai") startStatusPolling();
    else stopStatusPolling();
  });

  // Tanggal default audit = hari ini (zona waktu lokal)
  const today = new Date();
  $("aiRecDate").value = [today.getFullYear(), String(today.getMonth() + 1).padStart(2, "0"), String(today.getDate()).padStart(2, "0")].join("-");

  // Jaga-jaga bila view AI sudah terlihat saat skrip ini dimuat
  if (!view.hidden) startStatusPolling();
})();
