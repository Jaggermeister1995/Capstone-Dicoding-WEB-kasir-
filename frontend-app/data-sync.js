(function () {
  const native = {
    getItem: Storage.prototype.getItem,
    setItem: Storage.prototype.setItem,
    removeItem: Storage.prototype.removeItem,
    clear: Storage.prototype.clear,
  };
  const pending = new Map();
  const queues = new Map();
  let applyingRemote = false;

  function canSync(key) {
    return String(key).startsWith("webkasir_") && !["webkasir_session", "webkasir_email"].includes(String(key));
  }

  async function request(path, options = {}) {
    const { timeoutMs = 12000, ...requestOptions } = options;
    const controller = new AbortController();
    const timeout = window.setTimeout(() => controller.abort(), timeoutMs);
    const response = await fetch(`/api/${path}`, {
      ...requestOptions,
      signal: controller.signal,
      headers: { "Content-Type": "application/json", ...(options.headers || {}) },
    }).catch((error) => {
      if (controller.signal.aborted) throw new Error("Server kasir tidak merespons. Periksa koneksi jaringan lalu coba lagi.");
      throw error;
    }).finally(() => window.clearTimeout(timeout));
    if (!response.ok) {
      const result = await response.json().catch(() => ({}));
      throw new Error(result.error || `Server error (${response.status})`);
    }
    return response.json();
  }

  function queueWrite(key, value, remove = false) {
    if (!canSync(key)) return Promise.resolve();
    pending.set(key, (pending.get(key) || 0) + 1);
    const previous = queues.get(key) || Promise.resolve();
    const next = previous.catch(() => {}).then(() => request("shared", {
      method: remove ? "DELETE" : "PUT",
      body: JSON.stringify(remove ? { key } : { key, value }),
    }));
    queues.set(key, next);
    next.finally(() => {
      const count = (pending.get(key) || 1) - 1;
      if (count) pending.set(key, count);
      else pending.delete(key);
      if (queues.get(key) === next) queues.delete(key);
    }).catch(() => {});
    return next;
  }

  Storage.prototype.setItem = function (key, value) {
    const oldValue = native.getItem.call(this, key);
    native.setItem.call(this, key, value);
    if (!applyingRemote && oldValue !== String(value)) queueWrite(String(key), String(value));
  };
  Storage.prototype.removeItem = function (key) {
    const oldValue = native.getItem.call(this, key);
    native.removeItem.call(this, key);
    if (!applyingRemote && oldValue !== null) queueWrite(String(key), null, true);
  };
  Storage.prototype.clear = function () {
    const keys = Array.from({ length: this.length }, (_, index) => this.key(index)).filter(canSync);
    native.clear.call(this);
    if (!applyingRemote) keys.forEach((key) => queueWrite(key, null, true));
  };

  function dispatchStorage(key, oldValue, newValue) {
    window.dispatchEvent(new StorageEvent("storage", { key, oldValue, newValue, storageArea: window.localStorage }));
  }

  function applyShared(shared = {}) {
    const existingKeys = Array.from({ length: localStorage.length }, (_, index) => localStorage.key(index)).filter(canSync);
    applyingRemote = true;
    try {
      for (const key of existingKeys) {
        if (Object.hasOwn(shared, key)) continue;
        const oldValue = native.getItem.call(localStorage, key);
        native.removeItem.call(localStorage, key);
        dispatchStorage(key, oldValue, null);
      }
      for (const [key, value] of Object.entries(shared)) {
        if (!canSync(key) || typeof value !== "string") continue;
        const oldValue = native.getItem.call(localStorage, key);
        if (oldValue === value) continue;
        native.setItem.call(localStorage, key, value);
        dispatchStorage(key, oldValue, value);
      }
    } finally {
      applyingRemote = false;
    }
  }

  async function loadState(timeoutMs = 12000) {
    return request("state", { timeoutMs });
  }

  async function initializeSharedData() {
    let state = await loadState();
    if (!state.sharedInitialized) {
      const shared = {};
      for (let index = 0; index < localStorage.length; index++) {
        const key = localStorage.key(index);
        if (!canSync(key) || key === "webkasir_transactions") continue;
        shared[key] = native.getItem.call(localStorage, key);
      }
      try {
        await request("shared/bootstrap", { method: "PUT", body: JSON.stringify({ shared }) });
      } catch (error) {
        if (!error.message.includes("sudah diinisialisasi")) throw error;
      }
      state = await loadState();
    }
    applyShared(state.shared || {});
    return state;
  }

  function poll(onState, interval = 2000) {
    let previous = "";
    let refreshing = false;
    const refresh = async () => {
      if (refreshing) return;
      refreshing = true;
      try {
        const state = await loadState();
        const snapshot = JSON.stringify({ products: state.products, transactions: state.transactions, shared: state.shared });
        if (snapshot === previous) return;
        previous = snapshot;
        const safeShared = { ...(state.shared || {}) };
        for (const key of pending.keys()) {
          const localValue = native.getItem.call(localStorage, key);
          if (localValue === null) delete safeShared[key];
          else safeShared[key] = localValue;
        }
        applyShared(safeShared);
        onState(state);
      } catch (error) {
        // Keep the local view available while the shared server reconnects.
      } finally {
        refreshing = false;
      }
    };
    refresh();
    window.setInterval(refresh, interval);
  }

  async function saveProducts(products) {
    localStorage.setItem("webkasir_products", JSON.stringify(products));
    return queues.get("webkasir_products") || Promise.resolve();
  }

  async function saveShared(key, value) {
    if (!canSync(key)) throw new Error("Data ini tidak dapat disinkronkan.");
    localStorage.setItem(key, typeof value === "string" ? value : JSON.stringify(value));
    return queues.get(key) || Promise.resolve();
  }

  async function createTransaction(transaction) {
    const controller = new AbortController();
    const timeout = window.setTimeout(() => controller.abort(), 5000);
    try {
      const response = await fetch("/api/transactions", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(transaction),
        signal: controller.signal,
      });
      if (!response.ok) {
        const result = await response.json().catch(() => ({}));
        throw new Error(result.error || `Server error (${response.status})`);
      }
      return { ok: true };
    } catch (error) {
      if (controller.signal.aborted) throw new Error("Server kasir tidak merespons. Periksa koneksi jaringan lalu coba lagi.");
      throw error;
    } finally {
      window.clearTimeout(timeout);
    }
  }

  async function waitForTransaction(clientRequestId) {
    const deadline = Date.now() + 15000;
    while (Date.now() < deadline) {
      const state = await loadState(4000);
      if ((state.transactions || []).some((item) => item.clientRequestId === clientRequestId)) return true;
      await new Promise((resolve) => window.setTimeout(resolve, 400));
    }
    throw new Error("Server belum mengonfirmasi pesanan. Muat ulang riwayat sebelum mencoba lagi.");
  }

  async function migrateTransactions(transactions) {
    return request("transactions/bootstrap", { method: "PUT", body: JSON.stringify({ transactions }) });
  }

  window.WebKasirSync = {
    ready: initializeSharedData(),
    loadState,
    saveProducts,
    saveShared,
    createTransaction,
    waitForTransaction,
    migrateTransactions,
    poll,
  };
})();
