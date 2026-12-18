export const SERVICE_ERROR_EVENT = "webkasir:service-error";
export const SERVICE_RECOVERED_EVENT = "webkasir:service-recovered";
export const SESSION_LOGOUT_EVENT = "webkasir:logout-start";

export function beginSessionLogout() {
  if (typeof window === "undefined") return;
  window.__webKasirLoggingOut = true;
  window.dispatchEvent(new CustomEvent(SESSION_LOGOUT_EVENT));
}

export function resumeSessionErrorReporting() {
  if (typeof window !== "undefined") window.__webKasirLoggingOut = false;
}

export function reportServiceError(source, message, retry) {
  if (typeof window === "undefined" || window.__webKasirLoggingOut) return;
  window.__webKasirServiceErrors ||= new Map();
  const detail = { source, message, retry };
  window.__webKasirServiceErrors.set(source, detail);
  window.dispatchEvent(new CustomEvent(SERVICE_ERROR_EVENT, {
    detail,
  }));
}

export function reportAppError(message) {
  reportServiceError("app", message || "Terjadi kesalahan. Periksa koneksi, lalu coba lagi.");
}

export function reportErrorNotification(message) {
  const text = String(message || "");
  if (/\b(gagal|error|failed|invalid|unable|denied|timeout|network|koneksi|belum|tidak dapat|tidak tersedia|tidak ditemukan|tidak sesuai)\b/i.test(text)) {
    reportAppError(text);
  }
}

export function clearServiceError(source) {
  if (typeof window === "undefined") return;
  window.__webKasirServiceErrors?.delete(source);
  window.dispatchEvent(new CustomEvent(SERVICE_RECOVERED_EVENT, { detail: { source } }));
}
