import express from "express";
import Joi from "joi";
import { createHash, timingSafeEqual } from "node:crypto";
import { mkdir, readFile, rename, writeFile } from "node:fs/promises";
import { resolve } from "node:path";

async function loadLocalSupabaseConfig() {
  try {
    const envText = await readFile(resolve(".env.local"), "utf8");
    for (const line of envText.split(/\r?\n/)) {
      const match = line.match(/^\s*(VITE_SUPABASE_URL|VITE_SUPABASE_PUBLISHABLE_KEY|SUPABASE_SERVICE_ROLE_KEY)\s*=\s*(.*?)\s*$/);
      if (!match || process.env[match[1]]) continue;
      process.env[match[1]] = match[2].replace(/^(['"])(.*)\1$/, "$2");
    }
  } catch {}
}

await loadLocalSupabaseConfig();
const port = Number(process.env.PORT || process.env.API_PORT || 3001);
const storePath = resolve("data/shared-store.json");
const authCache = new Map();
let state = { productsInitialized: false, sharedInitialized: false, products: [], shared: {} };
let writeQueue = Promise.resolve();

try {
  state = { ...state, ...JSON.parse(await readFile(storePath, "utf8")) };
} catch (error) {
  if (error.code !== "ENOENT") throw error;
}

// Sales and product data are stored directly in Supabase.
delete state.transactions;
delete state.transactionsInitialized;
state.shared ||= {};
delete state.shared.webkasir_transactions;

function canShareKey(key) {
  return typeof key === "string" && key.startsWith("webkasir_") && ![
    "webkasir_session",
    "webkasir_email",
    "webkasir_transactions",
    "webkasir_products",
  ].includes(key);
}

const sharedKeyPattern = /^webkasir_(?!session$|email$|transactions$|products$)[a-z0-9_]+$/;
const schemaMessages = {
  "any.required": '"{{#label}}" wajib diisi.',
  "object.base": '"{{#label}}" harus berupa objek.',
  "object.unknown": '"{{#label}}" bukan field yang diizinkan.',
  "string.base": '"{{#label}}" harus berupa teks.',
  "string.pattern.base": '"{{#label}}" memakai format yang tidak diizinkan.',
};

const sharedValuesSchema = Joi.object()
  .pattern(sharedKeyPattern, Joi.string().messages(schemaMessages))
  .unknown(false)
  .messages(schemaMessages);

const bodySchemas = {
  sharedBootstrap: Joi.object({
    shared: sharedValuesSchema.required(),
  }).unknown(false).messages(schemaMessages),
  sharedWrite: Joi.object({
    key: Joi.string().pattern(sharedKeyPattern).required().messages(schemaMessages),
    value: Joi.string().required().messages(schemaMessages),
  }).unknown(false).messages(schemaMessages),
  sharedDelete: Joi.object({
    key: Joi.string().pattern(sharedKeyPattern).required().messages(schemaMessages),
  }).unknown(false).messages(schemaMessages),
  pendingSignupCancel: Joi.object({
    userId: Joi.string().guid({ version: ["uuidv4", "uuidv5"] }).required(),
    cancelToken: Joi.string().min(32).max(128).required(),
  }).unknown(false).messages(schemaMessages),
};

function validateBody(schema) {
  return (request, response, next) => {
    const { error, value } = schema.validate(request.body, {
      abortEarly: false,
      convert: false,
    });
    if (error) {
      return response.status(400).json({
        error: "Data permintaan tidak valid.",
        details: error.details.map((detail) => ({
          field: detail.path.join(".") || "body",
          message: detail.message,
        })),
      });
    }
    request.body = value;
    next();
  };
}

function updateSharedValue(key, value) {
  state.shared[key] = value;
}

function persist() {
  const nextWrite = writeQueue.catch(() => {}).then(async () => {
    const temporaryPath = `${storePath}.tmp`;
    await mkdir(resolve("data"), { recursive: true });
    await writeFile(temporaryPath, JSON.stringify(state, null, 2), "utf8");
    await rename(temporaryPath, storePath);
  });
  writeQueue = nextWrite;
  return nextWrite;
}

const app = express();
app.disable("x-powered-by");
app.use((request, response, next) => {
  response.setHeader("Access-Control-Allow-Origin", "*");
  response.setHeader("Access-Control-Allow-Methods", "GET, PUT, POST, DELETE, OPTIONS");
  response.setHeader("Access-Control-Allow-Headers", "Content-Type, Authorization");
  response.setHeader("Cache-Control", "no-store");
  if (request.method === "OPTIONS") return response.sendStatus(204);
  next();
});
app.use(express.json({ limit: "8mb" }));

app.post("/api/v1/auth/pending-signup/cancel", validateBody(bodySchemas.pendingSignupCancel), async (request, response) => {
  const supabaseUrl = (process.env.VITE_SUPABASE_URL || process.env.SUPABASE_URL || "").replace(/\/$/, "");
  const serviceRoleKey = process.env.SUPABASE_SERVICE_ROLE_KEY || "";
  if (!supabaseUrl || !serviceRoleKey) {
    return response.status(503).json({ error: "Pembatalan akun belum dikonfigurasi di server." });
  }

  const { userId, cancelToken } = request.body;
  try {
    const userResponse = await fetch(`${supabaseUrl}/auth/v1/admin/users/${encodeURIComponent(userId)}`, {
      headers: { apikey: serviceRoleKey, Authorization: `Bearer ${serviceRoleKey}` },
    });
    if (userResponse.status === 404) return response.status(404).json({ error: "Pendaftaran tertunda tidak ditemukan." });
    if (!userResponse.ok) return response.status(502).json({ error: "Status pendaftaran belum dapat diperiksa di Supabase." });

    const userPayload = await userResponse.json();
    const user = userPayload.user || userPayload;
    const savedToken = user.user_metadata?.pending_signup_cancel_token;
    const suppliedHash = createHash("sha256").update(cancelToken).digest();
    const savedHash = createHash("sha256").update(String(savedToken || "")).digest();
    if (!savedToken || !timingSafeEqual(suppliedHash, savedHash)) {
      return response.status(404).json({ error: "Pendaftaran tertunda tidak ditemukan." });
    }
    if (user.email_confirmed_at || user.confirmed_at) {
      return response.status(409).json({ error: "Email sudah terverifikasi, sehingga akun tidak bisa dibatalkan dari formulir pendaftaran." });
    }

    const deleteResponse = await fetch(`${supabaseUrl}/auth/v1/admin/users/${encodeURIComponent(userId)}`, {
      method: "DELETE",
      headers: { apikey: serviceRoleKey, Authorization: `Bearer ${serviceRoleKey}` },
    });
    if (!deleteResponse.ok) return response.status(502).json({ error: "Akun tertunda belum dapat dihapus dari Supabase." });
    return response.json({ ok: true });
  } catch {
    return response.status(502).json({ error: "Server belum dapat menghubungi Supabase untuk membatalkan pendaftaran." });
  }
});

const api = express.Router();

async function requireActiveAuth(request, response, next) {
  const supabaseUrl = (process.env.VITE_SUPABASE_URL || process.env.SUPABASE_URL || "").replace(/\/$/, "");
  const publishableKey = process.env.VITE_SUPABASE_PUBLISHABLE_KEY || process.env.SUPABASE_PUBLISHABLE_KEY || "";
  const accessToken = String(request.headers.authorization || "").replace(/^Bearer\s+/i, "");
  if (!supabaseUrl || !publishableKey) {
    return response.status(503).json({ error: "Konfigurasi Supabase Auth belum tersedia di server." });
  }
  if (!accessToken) return response.status(401).json({ error: "Sesi Supabase Auth diperlukan. Silakan masuk kembali." });

  try {
    const cacheKey = createHash("sha256").update(accessToken).digest("hex");
    const cached = authCache.get(cacheKey);
    if (cached && cached.expiresAt > Date.now()) {
      request.authProfile = cached.profile;
      request.authUser = cached.user;
      return next();
    }
    const authResponse = await fetch(`${supabaseUrl}/auth/v1/user`, {
      headers: { apikey: publishableKey, Authorization: `Bearer ${accessToken}` },
    });
    if (!authResponse.ok) return response.status(401).json({ error: "Sesi Supabase Auth tidak valid. Silakan masuk kembali." });
    const user = await authResponse.json();
    const profileResponse = await fetch(`${supabaseUrl}/rest/v1/profiles?id=eq.${encodeURIComponent(user.id)}&select=id,email,name,role,approved,frozen`, {
      headers: { apikey: publishableKey, Authorization: `Bearer ${accessToken}` },
    });
    if (!profileResponse.ok) return response.status(503).json({ error: "Profil akun Supabase belum dapat diverifikasi." });
    const [profile] = await profileResponse.json();
    if (!profile) return response.status(403).json({ error: "Profil akun tidak ditemukan. Hubungi Pemilik." });
    if (!profile.approved) return response.status(403).json({ error: "Akun belum disetujui oleh Pemilik atau Admin." });
    if (profile.frozen) return response.status(403).json({ error: "Akun sedang dibekukan oleh Pemilik atau Admin." });

    request.authUser = user;
    request.authProfile = profile;
    authCache.set(cacheKey, { user, profile, expiresAt: Date.now() + 10000 });
    if (authCache.size > 1000) {
      for (const [key, entry] of authCache) if (entry.expiresAt <= Date.now()) authCache.delete(key);
    }
    next();
  } catch {
    response.status(503).json({ error: "Server belum dapat memverifikasi sesi Supabase Auth. Periksa koneksi lalu coba lagi." });
  }
}

function requireAccountManager(request, response, next) {
  if (["pemilik", "admin"].includes(request.authProfile?.role)) return next();
  return response.status(403).json({ error: "Hanya Pemilik atau Admin yang dapat mengelola data akun." });
}

function protectSharedKey(request, response, next) {
  const key = String(request.body?.key || "");
  const managerOnly = [
    "webkasir_users",
    "webkasir_admin_recovery_requests",
    "webkasir_account_change_requests",
    "webkasir_password_requests",
  ].includes(key);
  if (managerOnly && !["pemilik", "admin"].includes(request.authProfile?.role)) {
    return response.status(403).json({ error: "Data akun hanya dapat dikelola Pemilik atau Admin." });
  }
  next();
}

app.use("/api/v1", requireActiveAuth);

api.all(["/transactions", "/transactions/bootstrap"], (_request, response) => {
  response.status(410).json({ error: "Riwayat transaksi disimpan langsung ke Supabase." });
});

api.get("/state", (request, response) => {
  if (["pemilik", "admin"].includes(request.authProfile.role)) return response.json(state);
  const shared = { ...state.shared };
  for (const key of ["webkasir_users", "webkasir_admin_recovery_requests", "webkasir_account_change_requests", "webkasir_password_requests"]) {
    delete shared[key];
  }
  response.json({ ...state, shared });
});

api.put("/shared/bootstrap", requireAccountManager, validateBody(bodySchemas.sharedBootstrap), async (request, response, next) => {
  try {
    if (state.sharedInitialized) {
      return response.status(409).json({ error: "Data bersama sudah diinisialisasi." });
    }
    const { shared } = request.body;
    for (const [key, value] of Object.entries(shared)) {
      if (canShareKey(key) && typeof value === "string") updateSharedValue(key, value);
    }
    state.sharedInitialized = true;
    await persist();
    response.json(state);
  } catch (error) {
    next(error);
  }
});

api.put("/shared", validateBody(bodySchemas.sharedWrite), protectSharedKey, async (request, response, next) => {
  try {
    const { key, value } = request.body;
    updateSharedValue(key, value);
    state.sharedInitialized = true;
    await persist();
    response.json({ ok: true });
  } catch (error) {
    next(error);
  }
});

api.delete("/shared", validateBody(bodySchemas.sharedDelete), protectSharedKey, async (request, response, next) => {
  try {
    const { key } = request.body;
    delete state.shared[key];
    state.sharedInitialized = true;
    await persist();
    response.json({ ok: true });
  } catch (error) {
    next(error);
  }
});

api.put("/products", (_request, response) => {
  response.status(410).json({ error: "Data produk disimpan langsung ke Supabase." });
});

api.delete("/products/legacy", requireAccountManager, async (_request, response, next) => {
  try {
    delete state.products;
    delete state.productsInitialized;
    delete state.shared.webkasir_products;
    await persist();
    response.json({ ok: true });
  } catch (error) {
    next(error);
  }
});

app.use("/api/v1", api);

app.use((request, response) => {
  response.status(404).json({ error: "Endpoint tidak ditemukan." });
});

app.use((error, _request, response, _next) => {
  console.error("API error:", error);
  const status = error.status === 413 ? 413 : error.status === 400 ? 400 : 500;
  const message = status === 413
    ? "Ukuran data terlalu besar."
    : status === 400
      ? "Permintaan JSON tidak valid."
      : error.message || "Terjadi kesalahan server.";
  response.status(status).json({ error: message });
});

app.listen(port, "0.0.0.0", () => {
  console.log(`API Web Kasir berjalan di http://0.0.0.0:${port}/api/v1`);
});
