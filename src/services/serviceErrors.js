export const SERVICE_ERROR_EVENT = "webkasir:service-error";
export const SERVICE_RECOVERED_EVENT = "webkasir:service-recovered";

export function reportServiceError(source, message, retry) {
  if (typeof window === "undefined") return;
  window.__webKasirServiceErrors ||= new Map();
  const detail = { source, message, retry };
  window.__webKasirServiceErrors.set(source, detail);
  window.dispatchEvent(new CustomEvent(SERVICE_ERROR_EVENT, {
    detail,
  }));
}

export function clearServiceError(source) {
  if (typeof window === "undefined") return;
  window.__webKasirServiceErrors?.delete(source);
  window.dispatchEvent(new CustomEvent(SERVICE_RECOVERED_EVENT, { detail: { source } }));
}
