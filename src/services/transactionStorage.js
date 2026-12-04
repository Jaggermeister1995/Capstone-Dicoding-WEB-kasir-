const TRANSACTION_STORAGE_KEY = "webkasir_transactions";

export function readTransactions() {
  try {
    const transactions = JSON.parse(localStorage.getItem(TRANSACTION_STORAGE_KEY) || "[]");
    return Array.isArray(transactions) ? transactions : [];
  } catch {
    return [];
  }
}

export function subscribeToTransactions(onChange) {
  const refresh = (event) => {
    if (event?.type === "storage" && event.key !== TRANSACTION_STORAGE_KEY) return;
    onChange(readTransactions());
  };

  window.addEventListener("storage", refresh);
  window.addEventListener("focus", refresh);
  document.addEventListener("visibilitychange", refresh);
  return () => {
    window.removeEventListener("storage", refresh);
    window.removeEventListener("focus", refresh);
    document.removeEventListener("visibilitychange", refresh);
  };
}
