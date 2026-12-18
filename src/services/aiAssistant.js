import { supabase } from "../lib/supabaseClient.js";

async function request(path, { method = "GET", body } = {}) {
  const { data, error: sessionError } = await supabase.auth.getSession();
  if (sessionError) throw new Error(sessionError.message);
  const token = data.session?.access_token;
  if (!token) throw new Error("Sesi Supabase berakhir. Masuk kembali untuk memakai Asisten AI.");

  const response = await fetch("/api/v1/ai/" + path, {
    method,
    headers: {
      Authorization: "Bearer " + token,
      ...(body === undefined ? {} : { "Content-Type": "application/json" }),
    },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });
  const result = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(result.error || "Permintaan Asisten AI belum dapat diproses.");
  return result;
}

export function fetchAiHistory() {
  return request("history");
}

export function clearAiHistory() {
  return request("history", { method: "DELETE" });
}

export function askAi(question, period) {
  return request("ask", { method: "POST", body: { question, period: period || null } });
}

export function generateAiInsights(period) {
  return request("insights", { method: "POST", body: { period } });
}

export function fetchAiFacts(period) {
  return request("facts", { method: "POST", body: { period } });
}

export function predictAiSales(days) {
  return request("predict", { method: "POST", body: { days } });
}

export function reconcileAiStock(payload) {
  return request("reconcile", { method: "POST", body: payload });
}
