const pendingScripts = new Map();

export function loadRuntimeScript(src, globalName) {
  if (globalName && window[globalName]) return Promise.resolve(window[globalName]);
  if (pendingScripts.has(src)) return pendingScripts.get(src);

  const existing = [...document.scripts].find((script) => script.dataset.runtimeSrc === src);
  if (existing?.dataset.loaded === "true") return Promise.resolve(globalName ? window[globalName] : undefined);

  const script = existing || document.createElement("script");
  const pending = new Promise((resolve, reject) => {
    script.addEventListener("load", () => {
      script.dataset.loaded = "true";
      resolve(globalName ? window[globalName] : undefined);
    }, { once: true });
    script.addEventListener("error", () => {
      pendingScripts.delete(src);
      reject(new Error(`Gagal memuat ${src}`));
    }, { once: true });
    if (!existing) {
      script.dataset.runtimeSrc = src;
      script.src = src;
      document.body.append(script);
    }
  });
  pendingScripts.set(src, pending);
  return pending;
}

export async function loadAuthRuntime() {
  await loadRuntimeScript("/auth.js", "WebKasirAuth");
  return window.WebKasirAuth;
}

export async function loadSyncRuntime() {
  await loadRuntimeScript("/data-sync.js", "WebKasirSync");
  if (window.WebKasirSync?.ready) await window.WebKasirSync.ready;
  return window.WebKasirSync;
}
