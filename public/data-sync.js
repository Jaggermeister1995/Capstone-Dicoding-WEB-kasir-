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

  function reportSyncError(error, retry, source = "sync") {
    window.__webKasirServiceErrors ||= new Map();
    const detail = {
      source,
      message: "Data bersama belum tersinkron. Periksa koneksi server kasir, lalu coba lagi.",
      retry,
    };
    window.__webKasirServiceErrors.set(detail.source, detail);
    window.dispatchEvent(new CustomEvent("webkasir:service-error", { detail }));
  }

  function clearSyncError(source = "sync") {
    window.__webKasirServiceErrors?.delete(source);
    window.dispatchEvent(new CustomEvent("webkasir:service-recovered", { detail: { source } }));
  }

  function canSync(key) {
    return String(key).startsWith("webkasir_") && !["webkasir_session", "webkasir_email", "webkasir_transactions", "webkasir_products"].includes(String(key));
  }

  async function request(path, options = {}) {
    const { timeoutMs = 12000, ...requestOptions } = options;
    if (!window.axios) throw new Error("Layanan jaringan Axios belum siap. Muat ulang halaman untuk mencoba lagi.");
    const accessToken = await window.WebKasirSessionToken?.();
    if (!accessToken) throw new Error("Sesi Supabase Auth tidak ditemukan. Silakan masuk kembali.");
    let data;
    if (requestOptions.body !== undefined) {
      try { data = JSON.parse(requestOptions.body); }
      catch { data = requestOptions.body; }
    }
    try {
      const response = await window.axios({
        url: `/api/v1/${path}`,
        method: requestOptions.method || "GET",
        data,
        timeout: timeoutMs,
        headers: { "Content-Type": "application/json", Authorization: `Bearer ${accessToken}`, ...(options.headers || {}) },
      });
      return response.data;
    } catch (error) {
      if (["ECONNABORTED", "ETIMEDOUT"].includes(error.code)) {
        throw new Error("Server kasir tidak merespons. Periksa koneksi jaringan lalu coba lagi.");
      }
      const response = error.response;
      if (response) throw new Error(response.data?.error || `Server error (${response.status})`);
      throw error;
    }
  }

  function queueWrite(key, value, remove = false) {
    if (!canSync(key)) return Promise.resolve();
    pending.set(key, (pending.get(key) || 0) + 1);
    const previous = queues.get(key) || Promise.resolve();
    const next = previous.catch(() => {}).then(() => request("shared", {
      method: remove ? "DELETE" : "PUT",
      body: JSON.stringify(remove ? { key } : { key, value }),
    })).then((result) => {
      clearSyncError("sync-write");
      return result;
    }).catch((error) => {
      reportSyncError(error, () => queueWrite(key, value, remove), "sync-write");
      throw error;
    });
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
        clearSyncError();
        const snapshot = JSON.stringify({ shared: state.shared });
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
        reportSyncError(error, refresh);
      } finally {
        refreshing = false;
      }
    };
    refresh();
    window.setInterval(refresh, interval);
  }

  async function saveShared(key, value) {
    if (key === "webkasir_transactions") throw new Error("Riwayat transaksi disimpan langsung ke Supabase.");
    if (key === "webkasir_products") throw new Error("Data produk disimpan langsung ke Supabase.");
    if (!canSync(key)) throw new Error("Data ini tidak dapat disinkronkan.");
    localStorage.setItem(key, typeof value === "string" ? value : JSON.stringify(value));
    return queues.get(key) || Promise.resolve();
  }

  async function clearLegacyProducts() {
    return request("products/legacy", { method: "DELETE" });
  }

  window.WebKasirSync = {
    ready: initializeSharedData().catch((error) => {
      reportSyncError(error, initializeSharedData);
      throw error;
    }),
    loadState,
    saveShared,
    clearLegacyProducts,
    poll,
  };
})();
