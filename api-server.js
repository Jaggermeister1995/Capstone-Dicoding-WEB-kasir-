import express from "express";
import Joi from "joi";
import { createClient } from "@supabase/supabase-js";
import { createHash, timingSafeEqual } from "node:crypto";
import { readFile } from "node:fs/promises";
import { resolve } from "node:path";
import { listAccountLogs, listCredentialChangeRequestsForActor, recordAccountLogin, recordPasswordRecoveryLog, reviewCredentialChangeRequest, submitCredentialChangeRequest, updateAdminPin, updateManagedAccount, updateOwnProfileName, verifyAdminPin } from "./functions/_lib/credentialRequests.js";

async function loadLocalSupabaseConfig() {
  try {
    const envText = await readFile(resolve(".env.local"), "utf8");
    for (const line of envText.split(/\r?\n/)) {
      const match = line.match(/^\s*(VITE_SUPABASE_URL|VITE_SUPABASE_PUBLISHABLE_KEY|SUPABASE_SERVICE_ROLE_KEY|AI_SERVICE_URL|AI_SERVICE_API_KEY)\s*=\s*(.*?)\s*$/);
      if (!match || process.env[match[1]]) continue;
      process.env[match[1]] = match[2].replace(/^(['"])(.*)\1$/, "$2");
    }
  } catch {}
}

await loadLocalSupabaseConfig();
const port = Number(process.env.PORT || process.env.API_PORT || 3001);
const authCache = new Map();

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
  accountCreate: Joi.object({
    email: Joi.string().email().max(254).required(),
    name: Joi.string().trim().min(1).max(80).required(),
    requestedRole: Joi.string().valid("pemilik", "karyawan", "admin").required(),
    password: Joi.string().min(8).max(128).required(),
  }).unknown(false).messages(schemaMessages),
  accountManage: Joi.object({
    userId: Joi.string().guid({ version: ["uuidv4", "uuidv5"] }).required(),
    action: Joi.string().valid("freeze", "unfreeze", "delete").required(),
  }).unknown(false).messages(schemaMessages),
  accountUpdate: Joi.object({
    userId: Joi.string().guid({ version: ["uuidv4", "uuidv5"] }).required(),
    name: Joi.string().trim().min(1).max(80).required(),
    email: Joi.string().email().max(254).required(),
    password: Joi.string().min(8).max(128).allow("").optional(),
  }).unknown(false).messages(schemaMessages),
  adminPinVerify: Joi.object({
    pin: Joi.string().pattern(/^\d{6}$/).required(),
  }).unknown(false).messages(schemaMessages),
  adminPinUpdate: Joi.object({
    currentPin: Joi.string().pattern(/^\d{6}$/).required(),
    newPin: Joi.string().pattern(/^\d{6}$/).required(),
  }).unknown(false).messages(schemaMessages),
  profileNameUpdate: Joi.object({
    name: Joi.string().trim().min(1).max(80).required(),
    currentPassword: Joi.string().min(1).max(128).required(),
  }).unknown(false).messages(schemaMessages),
  credentialRequestCreate: Joi.object({
    type: Joi.string().valid("email", "password").required(),
    currentPassword: Joi.string().min(1).max(128).required(),
    newEmail: Joi.when("type", { is: "email", then: Joi.string().email().max(254).required(), otherwise: Joi.forbidden() }),
    newPassword: Joi.when("type", { is: "password", then: Joi.string().min(8).max(128).required(), otherwise: Joi.forbidden() }),
  }).unknown(false).messages(schemaMessages),
  credentialRequestReview: Joi.object({
    requestId: Joi.string().trim().min(1).max(128).required(),
    decision: Joi.string().valid("approve", "reject").required(),
  }).unknown(false).messages(schemaMessages),
  aiAsk: Joi.object({
    question: Joi.string().trim().min(2).max(500).required(),
    period: Joi.string().valid("latest_day", "previous_day", "last_7_days", "all").allow(null).optional(),
  }).unknown(false).messages(schemaMessages),
  aiInsights: Joi.object({
    period: Joi.string().valid("latest_day", "previous_day", "last_7_days", "all").required(),
  }).unknown(false).messages(schemaMessages),
  aiFacts: Joi.object({
    period: Joi.string().valid("latest_day", "previous_day", "last_7_days", "all").required(),
  }).unknown(false).messages(schemaMessages),
  aiPredict: Joi.object({
    days: Joi.number().integer().min(1).max(30).required(),
  }).unknown(false).messages(schemaMessages),
  aiReconcile: Joi.object({
    date: Joi.string().isoDate().required(),
    stok_ayam_awal: Joi.number().min(0).max(100000).required(),
    stok_ayam_sisa: Joi.number().min(0).max(Joi.ref("stok_ayam_awal")).required(),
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
      request.authToken = accessToken;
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
    request.authToken = accessToken;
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

function requireOwner(request, response, next) {
  if (request.authProfile?.role === "pemilik" && request.authProfile.approved && !request.authProfile.frozen) return next();
  return response.status(403).json({ error: "Fitur Asisten AI hanya tersedia untuk akun Pemilik aktif." });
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

function createAuthenticatedSupabaseClient(request) {
  const supabaseUrl = (process.env.VITE_SUPABASE_URL || process.env.SUPABASE_URL || "").replace(/\/$/, "");
  const publishableKey = process.env.VITE_SUPABASE_PUBLISHABLE_KEY || process.env.SUPABASE_PUBLISHABLE_KEY || "";
  if (!supabaseUrl || !publishableKey || !request.authToken) return null;
  return createClient(supabaseUrl, publishableKey, {
    auth: { autoRefreshToken: false, persistSession: false, detectSessionInUrl: false },
    global: { headers: { Authorization: `Bearer ${request.authToken}` } },
  });
}

function normalizeAiMenu(value) {
  return String(value || "").trim().replace(/\s+/g, " ").replace(/\s*\+\s*/g, " ");
}

async function loadAiContext(request) {
  const supabase = createAuthenticatedSupabaseClient(request);
  if (!supabase) throw new Error("Sesi Supabase belum dapat digunakan untuk membaca data AI.");

  const rows = [];
  const pageSize = 1000;
  for (let start = 0; ; start += pageSize) {
    const { data, error } = await supabase
      .from("transaksi")
      .select("id,id_transaksi,tanggal,menu,jumlah,harga_satuan,total,kanal_penjualan,metode_pembayaran")
      .order("tanggal", { ascending: true })
      .range(start, start + pageSize - 1);
    if (error) throw new Error("Riwayat transaksi Supabase belum dapat dibaca: " + error.message);
    rows.push(...(data || []));
    if (!data || data.length < pageSize) break;
    if (rows.length > 50000) throw new Error("Data transaksi melebihi batas analisis 50.000 baris.");
  }

  const { data: products, error: productError } = await supabase
    .from("katalog_produk")
    .select("nama,harga");
  if (productError) throw new Error("Katalog Supabase belum dapat dibaca: " + productError.message);

  const transactions = rows.map((row, index) => {
    const orderId = String(row.id_transaksi || row.id || "pesanan-" + (index + 1));
    const channel = String(row.kanal_penjualan || "").trim().toLowerCase();
    const payment = String(row.metode_pembayaran || "unknown").trim().toLowerCase();
    const derivedChannel = ["warung", "kios", "langsung", "reguler"].includes(channel)
      ? "kios"
      : channel || (["grab", "gofood", "grabfood", "shopeefood", "aplikasi online"].includes(payment) ? "online" : "unknown");
    const amount = Number(row.total) || 0;
    return {
      transaction_id: String(row.id || orderId + "-" + (index + 1)),
      order_id: orderId,
      date: row.tanggal || null,
      product: normalizeAiMenu(row.menu) || "Menu Tidak Tercatat",
      qty: Math.max(1, Number(row.jumlah) || 1),
      amount: amount > 0 ? amount : null,
      payment_method: payment,
      channel: derivedChannel,
    };
  });

  const menu = Object.fromEntries((products || []).map((product) => [
    normalizeAiMenu(product.nama),
    { harga_normal: Number(product.harga) || 0, takaran_ayam: 1.0 },
  ]).filter(([name]) => name));

  return { transactions, menu };
}

async function callAiService(path, body) {
  const baseUrl = (process.env.AI_SERVICE_URL || "").trim().replace(/\/+$/, "");
  const key = (process.env.AI_SERVICE_API_KEY || "").trim();
  if (!baseUrl || !key) throw new Error("Alamat dan kunci internal AI Service belum diatur di .env.local.");
  const result = await fetch(baseUrl + path, {
    method: "POST",
    headers: { "Content-Type": "application/json", "X-API-Key": key },
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(90000),
  });
  let data = {};
  try { data = await result.json(); } catch {}
  if (!result.ok) {
    const detail = typeof data.detail === "string" ? data.detail : data.error;
    const error = new Error(detail || "AI Service merespons HTTP " + result.status + ".");
    error.status = result.status === 422 ? 422 : 502;
    throw error;
  }
  return data;
}

async function runAiActivity(request, response, { path, type, input, payload }) {
  try {
    const context = await loadAiContext(request);
    const result = await callAiService(path, { ...payload, ...context });
    const supabase = createAuthenticatedSupabaseClient(request);
    const { error } = await supabase.from("ai_activity").insert({
      user_id: request.authUser.id,
      activity_type: type,
      request: input,
      response: result,
    });
    if (error) throw new Error("Jawaban AI selesai, tetapi riwayat belum tersimpan di Supabase: " + error.message);
    return response.json(result);
  } catch (error) {
    return response.status(error.status || 502).json({ error: error.message || "Permintaan Asisten AI gagal." });
  }
}

app.use("/api/v1", requireActiveAuth);

api.all(["/transactions", "/transactions/bootstrap"], (_request, response) => {
  response.status(410).json({ error: "Riwayat transaksi disimpan langsung ke Supabase." });
});

api.get("/accounts/list", async (request, response) => {
  if (!["admin", "pemilik"].includes(request.authProfile.role)) return response.status(403).json({ error: "Hanya Admin atau Pemilik yang dapat melihat daftar akun." });
  const supabaseUrl = (process.env.VITE_SUPABASE_URL || process.env.SUPABASE_URL || "").replace(/\/$/, "");
  const secret = process.env.SUPABASE_SERVICE_ROLE_KEY || "";
  if (!supabaseUrl || !secret) return response.status(503).json({ error: "Daftar akun Supabase belum dikonfigurasi di server." });
  try {
    const client = createClient(supabaseUrl, secret, { auth: { autoRefreshToken: false, persistSession: false, detectSessionInUrl: false } });
    const users = [];
    for (let page = 1; page <= 20; page += 1) {
      const { data, error } = await client.auth.admin.listUsers({ page, perPage: 1000 });
      if (error) return response.status(502).json({ error: "Daftar pengguna Supabase belum dapat dimuat." });
      users.push(...data.users);
      if (data.users.length < 1000) break;
    }
    const profilesResponse = await fetch(`${supabaseUrl}/rest/v1/profiles?select=id,email,name,role,requested_role,approved,frozen,approved_by_admin,approved_by_owner,created_at`, {
      headers: { apikey: secret, Authorization: `Bearer ${secret}` },
    });
    if (!profilesResponse.ok) return response.status(502).json({ error: "Profil akun Supabase belum dapat dimuat." });
    const profiles = new Map((await profilesResponse.json()).map((profile) => [profile.id, profile]));
    return response.json(users.map((user) => {
      const profile = profiles.get(user.id);
      const requestedRole = profile?.requested_role || user.user_metadata?.requested_role || "karyawan";
      return {
        id: user.id,
        email: user.email || "",
        name: profile?.name || user.user_metadata?.name || user.email?.split("@")[0] || "Akun",
        role: profile?.role || (requestedRole === "pemilik" ? "pemilik" : "karyawan"),
        requested_role: requestedRole,
        approved: profile?.approved || false,
        frozen: profile?.frozen || false,
        approved_by_admin: profile?.approved_by_admin || false,
        approved_by_owner: profile?.approved_by_owner || false,
        created_at: profile?.created_at || user.created_at,
        email_confirmed: Boolean(user.email_confirmed_at || user.confirmed_at),
      };
    }));
  } catch {
    return response.status(502).json({ error: "Daftar akun Supabase belum dapat dimuat." });
  }
});

api.post("/accounts/create", validateBody(bodySchemas.accountCreate), async (request, response) => {
  if (request.authProfile.role !== "admin") return response.status(403).json({ error: "Hanya Admin yang dapat membuat akun." });
  const supabaseUrl = (process.env.VITE_SUPABASE_URL || process.env.SUPABASE_URL || "").replace(/\/$/, "");
  const secret = process.env.SUPABASE_SERVICE_ROLE_KEY || "";
  if (!supabaseUrl || !secret) return response.status(503).json({ error: "Pembuatan akun belum dikonfigurasi di server." });
  const { email, name, requestedRole, password } = request.body;
  const client = createClient(supabaseUrl, secret, {
    auth: { autoRefreshToken: false, persistSession: false, detectSessionInUrl: false },
  });
  const [{ data: userPage, error: usersError }, profilesResponse] = await Promise.all([
    client.auth.admin.listUsers({ page: 1, perPage: 1000 }),
    fetch(`${supabaseUrl}/rest/v1/profiles?select=id,email,role,requested_role,approved,frozen`, {
      headers: { apikey: secret, Authorization: `Bearer ${secret}` },
    }),
  ]);
  if (usersError || !profilesResponse.ok) return response.status(502).json({ error: "Status akun belum dapat diperiksa di Supabase." });
  const profileRows = await profilesResponse.json();
  const authUsers = userPage.users || [];
  const authUsersById = new Map(authUsers.map((user) => [user.id, user]));
  const linkedProfiles = profileRows.filter((profile) => authUsersById.has(profile.id));
  const orphanEmailProfile = profileRows.find((profile) => !authUsersById.has(profile.id)
    && String(profile.email || "").toLowerCase() === email.trim().toLowerCase());
  if (orphanEmailProfile) return response.status(409).json({ error: "Email ini masih terhubung ke profil lama tanpa akun Auth. Minta pengelola project membersihkan profil lama di tabel public.profiles." });
  const dbOwnerExists = linkedProfiles.some((profile) => {
    const authUser = authUsersById.get(profile.id);
    return profile.role === "pemilik" && profile.approved && Boolean(authUser.email_confirmed_at || authUser.confirmed_at);
  });
  const activeOwner = linkedProfiles.some((profile) => {
    const authUser = authUsersById.get(profile.id);
    return profile.role === "pemilik" && profile.approved && !profile.frozen && Boolean(authUser.email_confirmed_at || authUser.confirmed_at);
  });
  if (requestedRole !== "pemilik" && !activeOwner) return response.status(409).json({ error: "Buat akun Pemilik pertama sebelum membuat akun lain." });
  // Bypass the single-owner INSERT trigger when an active Pemilik already exists, then promote via service role.
  const initialRequestedRole = requestedRole === "pemilik" && dbOwnerExists ? "karyawan" : requestedRole;
  const userMetadata = {
    name,
    requested_role: initialRequestedRole,
    bootstrap_owner: requestedRole === "pemilik" && !dbOwnerExists,
  };
  const { data, error } = await client.auth.admin.createUser({
    email: email.trim().toLowerCase(),
    password,
    email_confirm: true,
    user_metadata: userMetadata,
  });
  if (error) return response.status(502).json({ error: error.message || "Akun belum dapat dibuat." });
  let profileSaved = false;
  try {
    if (initialRequestedRole !== requestedRole) {
      await client.auth.admin.updateUserById(data.user.id, {
        user_metadata: { name, requested_role: requestedRole, bootstrap_owner: false },
      });
    }
    const profileQuery = new URLSearchParams({ id: `eq.${data.user.id}` });
    const profileResponse = await fetch(`${supabaseUrl}/rest/v1/profiles?${profileQuery}`, {
      method: "PATCH",
      headers: { apikey: secret, Authorization: `Bearer ${secret}`, "Content-Type": "application/json", Prefer: "return=representation" },
      body: JSON.stringify({ role: requestedRole, requested_role: requestedRole, approved: true, approved_by_admin: true, approved_by_owner: true, frozen: false, updated_at: new Date().toISOString() }),
    });
    const savedProfiles = profileResponse.ok ? await profileResponse.json() : [];
    profileSaved = profileResponse.ok && savedProfiles.length > 0;
  } catch {}
  if (!profileSaved) {
    try { await client.auth.admin.deleteUser(data.user.id); } catch {}
    return response.status(502).json({ error: "Profil akun belum dapat diaktifkan. Akun baru dibatalkan; coba lagi." });
  }
  return response.json({ ok: true, userId: data.user?.id });
});

api.post("/accounts/manage", validateBody(bodySchemas.accountManage), async (request, response) => {
  if (request.authProfile.role !== "admin") return response.status(403).json({ error: "Hanya Admin yang dapat mengelola akun dari dashboard ini." });
  const supabaseUrl = (process.env.VITE_SUPABASE_URL || process.env.SUPABASE_URL || "").replace(/\/$/, "");
  const secret = process.env.SUPABASE_SERVICE_ROLE_KEY || "";
  if (!supabaseUrl || !secret) return response.status(503).json({ error: "Layanan manajemen akun belum dikonfigurasi di server." });
  const { userId, action } = request.body;
  if (userId === request.authUser.id) return response.status(409).json({ error: "Akun Admin yang sedang digunakan tidak dapat diubah di sini." });
  const headers = { apikey: secret, Authorization: `Bearer ${secret}` };
  const profileQuery = new URLSearchParams({ id: `eq.${userId}`, select: "id,email,name,role,approved,frozen" });
  const profileResponse = await fetch(`${supabaseUrl}/rest/v1/profiles?${profileQuery}`, { headers });
  if (!profileResponse.ok) return response.status(502).json({ error: "Profil akun belum dapat diperiksa di Supabase." });
  const [target] = await profileResponse.json();
  const adminClient = createClient(supabaseUrl, secret, { auth: { autoRefreshToken: false, persistSession: false, detectSessionInUrl: false } });
  if (!target && action === "delete") {
    const { data, error } = await adminClient.auth.admin.getUserById(userId);
    if (error || !data.user) return response.status(404).json({ error: "Akun Supabase tidak ditemukan." });
    const { error: deleteError } = await adminClient.auth.admin.deleteUser(userId);
    if (deleteError) return response.status(502).json({ error: deleteError.message || "Undangan belum dapat dibatalkan." });
    return response.json({ ok: true });
  }
  if (!target) return response.status(404).json({ error: "Akun Supabase tidak ditemukan." });
  if (["freeze", "delete"].includes(action) && target.role === "admin" && target.approved && !target.frozen) {
    const query = new URLSearchParams({ role: "eq.admin", approved: "eq.true", frozen: "eq.false", select: "id" });
    const responseAdmins = await fetch(`${supabaseUrl}/rest/v1/profiles?${query}`, { headers });
    if (!responseAdmins.ok) return response.status(502).json({ error: "Jumlah Admin aktif belum dapat diperiksa." });
    if ((await responseAdmins.json()).length <= 1) return response.status(409).json({ error: "Admin aktif terakhir tidak dapat dibekukan atau dihapus." });
  }
  if (action === "delete") {
    const { error } = await adminClient.auth.admin.deleteUser(userId);
    if (error) return response.status(502).json({ error: error.message || "Akun belum dapat dihapus." });
    return response.json({ ok: true });
  }
  const query = new URLSearchParams({ id: `eq.${userId}` });
  const updateResponse = await fetch(`${supabaseUrl}/rest/v1/profiles?${query}`, {
    method: "PATCH",
    headers: { ...headers, "Content-Type": "application/json", Prefer: "return=minimal" },
    body: JSON.stringify({ frozen: action === "freeze", updated_at: new Date().toISOString() }),
  });
  if (!updateResponse.ok) return response.status(502).json({ error: "Status akun belum dapat diperbarui di Supabase." });
  return response.json({ ok: true, frozen: action === "freeze" });
});

api.post("/accounts/update", validateBody(bodySchemas.accountUpdate), async (request, response) => {
  const supabaseUrl = (process.env.VITE_SUPABASE_URL || process.env.SUPABASE_URL || "").replace(/\/$/, "");
  const secret = process.env.SUPABASE_SERVICE_ROLE_KEY || "";
  if (!supabaseUrl || !secret) return response.status(503).json({ error: "Layanan manajemen akun belum dikonfigurasi di server." });
  const client = createClient(supabaseUrl, secret, { auth: { autoRefreshToken: false, persistSession: false, detectSessionInUrl: false } });
  try {
    const result = await updateManagedAccount({
      client,
      url: supabaseUrl,
      secret,
      actorProfile: request.authProfile,
      body: request.body,
    });
    return response.status(result.status).json(result.payload);
  } catch (error) {
    return response.status(502).json({ error: error.message || "Perubahan akun belum dapat disimpan." });
  }
});

api.post("/accounts/pin/verify", validateBody(bodySchemas.adminPinVerify), async (request, response) => {
  const supabaseUrl = (process.env.VITE_SUPABASE_URL || process.env.SUPABASE_URL || "").replace(/\/$/, "");
  const secret = process.env.SUPABASE_SERVICE_ROLE_KEY || "";
  if (!supabaseUrl || !secret) return response.status(503).json({ error: "Layanan verifikasi PIN belum dikonfigurasi di server." });
  const client = createClient(supabaseUrl, secret, { auth: { autoRefreshToken: false, persistSession: false, detectSessionInUrl: false } });
  try {
    const result = await verifyAdminPin({
      client,
      actorUser: request.authUser,
      actorProfile: request.authProfile,
      body: request.body,
    });
    return response.status(result.status).json(result.payload);
  } catch (error) {
    return response.status(502).json({ error: error.message || "PIN admin belum dapat diverifikasi." });
  }
});

api.post("/accounts/pin/update", validateBody(bodySchemas.adminPinUpdate), async (request, response) => {
  const supabaseUrl = (process.env.VITE_SUPABASE_URL || process.env.SUPABASE_URL || "").replace(/\/$/, "");
  const secret = process.env.SUPABASE_SERVICE_ROLE_KEY || "";
  if (!supabaseUrl || !secret) return response.status(503).json({ error: "Layanan pengaturan PIN belum dikonfigurasi di server." });
  const client = createClient(supabaseUrl, secret, { auth: { autoRefreshToken: false, persistSession: false, detectSessionInUrl: false } });
  try {
    const result = await updateAdminPin({
      client,
      actorUser: request.authUser,
      actorProfile: request.authProfile,
      body: request.body,
    });
    return response.status(result.status).json(result.payload);
  } catch (error) {
    return response.status(502).json({ error: error.message || "PIN admin belum dapat diperbarui." });
  }
});

api.get("/accounts/logs", async (request, response) => {
  const supabaseUrl = (process.env.VITE_SUPABASE_URL || process.env.SUPABASE_URL || "").replace(/\/$/, "");
  const secret = process.env.SUPABASE_SERVICE_ROLE_KEY || "";
  if (!supabaseUrl || !secret) return response.status(503).json({ error: "Layanan log akun belum dikonfigurasi di server." });
  const client = createClient(supabaseUrl, secret, { auth: { autoRefreshToken: false, persistSession: false, detectSessionInUrl: false } });
  try {
    const result = await listAccountLogs({
      client,
      url: supabaseUrl,
      secret,
      actorProfile: request.authProfile,
    });
    return response.status(result.status).json(result.payload);
  } catch (error) {
    return response.status(502).json({ error: error.message || "Log akun belum dapat dimuat." });
  }
});

api.post("/accounts/profile-name", validateBody(bodySchemas.profileNameUpdate), async (request, response) => {
  const supabaseUrl = (process.env.VITE_SUPABASE_URL || process.env.SUPABASE_URL || "").replace(/\/$/, "");
  const publishableKey = process.env.VITE_SUPABASE_PUBLISHABLE_KEY || process.env.SUPABASE_PUBLISHABLE_KEY || "";
  const secret = process.env.SUPABASE_SERVICE_ROLE_KEY || "";
  if (!supabaseUrl || !publishableKey || !secret) return response.status(503).json({ error: "Layanan pembaruan nama belum dikonfigurasi di server." });
  const client = createClient(supabaseUrl, secret, { auth: { autoRefreshToken: false, persistSession: false, detectSessionInUrl: false } });
  try {
    const result = await updateOwnProfileName({
      client,
      url: supabaseUrl,
      publishableKey,
      secret,
      actorUser: request.authUser,
      actorProfile: request.authProfile,
      body: request.body,
    });
    return response.status(result.status).json(result.payload);
  } catch (error) {
    return response.status(502).json({ error: error.message || "Nama belum dapat diperbarui." });
  }
});

api.post("/accounts/logs/password-recovery", async (request, response) => {
  const supabaseUrl = (process.env.VITE_SUPABASE_URL || process.env.SUPABASE_URL || "").replace(/\/$/, "");
  const secret = process.env.SUPABASE_SERVICE_ROLE_KEY || "";
  if (!supabaseUrl || !secret) return response.status(503).json({ error: "Layanan log akun belum dikonfigurasi di server." });
  const client = createClient(supabaseUrl, secret, { auth: { autoRefreshToken: false, persistSession: false, detectSessionInUrl: false } });
  try {
    const result = await recordPasswordRecoveryLog({
      client,
      actorUser: request.authUser,
      actorProfile: request.authProfile,
    });
    return response.status(result.status).json(result.payload);
  } catch (error) {
    return response.status(502).json({ error: error.message || "Log pemulihan kata sandi belum tersimpan." });
  }
});

api.post("/accounts/logs/login", async (request, response) => {
  const supabaseUrl = (process.env.VITE_SUPABASE_URL || process.env.SUPABASE_URL || "").replace(/\/$/, "");
  const secret = process.env.SUPABASE_SERVICE_ROLE_KEY || "";
  if (!supabaseUrl || !secret) return response.status(503).json({ error: "Layanan log akun belum dikonfigurasi di server." });
  const client = createClient(supabaseUrl, secret, { auth: { autoRefreshToken: false, persistSession: false, detectSessionInUrl: false } });
  try {
    const result = await recordAccountLogin({ client, actorUser: request.authUser });
    return response.status(result.status).json(result.payload);
  } catch (error) {
    return response.status(502).json({ error: error.message || "Log login belum tersimpan." });
  }
});

api.get("/accounts/change-requests", async (request, response) => {
  const supabaseUrl = (process.env.VITE_SUPABASE_URL || process.env.SUPABASE_URL || "").replace(/\/$/, "");
  const secret = process.env.SUPABASE_SERVICE_ROLE_KEY || "";
  if (!supabaseUrl || !secret) return response.status(503).json({ error: "Layanan verifikasi akun belum dikonfigurasi di server." });
  const client = createClient(supabaseUrl, secret, { auth: { autoRefreshToken: false, persistSession: false, detectSessionInUrl: false } });
  try {
    const requests = await listCredentialChangeRequestsForActor({
      client,
      url: supabaseUrl,
      secret,
      actorUser: request.authUser,
      actorProfile: request.authProfile,
    });
    return response.json(requests);
  } catch (error) {
    return response.status(502).json({ error: error.message || "Daftar permintaan verifikasi belum dapat dimuat." });
  }
});

api.post("/accounts/change-requests", validateBody(bodySchemas.credentialRequestCreate), async (request, response) => {
  const supabaseUrl = (process.env.VITE_SUPABASE_URL || process.env.SUPABASE_URL || "").replace(/\/$/, "");
  const publishableKey = process.env.VITE_SUPABASE_PUBLISHABLE_KEY || process.env.SUPABASE_PUBLISHABLE_KEY || "";
  const secret = process.env.SUPABASE_SERVICE_ROLE_KEY || "";
  if (!supabaseUrl || !publishableKey || !secret) return response.status(503).json({ error: "Layanan verifikasi akun belum dikonfigurasi di server." });
  const client = createClient(supabaseUrl, secret, { auth: { autoRefreshToken: false, persistSession: false, detectSessionInUrl: false } });
  try {
    const result = await submitCredentialChangeRequest({
      client,
      url: supabaseUrl,
      publishableKey,
      secret,
      actorUser: request.authUser,
      actorProfile: request.authProfile,
      body: request.body,
    });
    return response.status(result.status).json(result.payload);
  } catch (error) {
    return response.status(502).json({ error: error.message || "Permintaan perubahan akun belum dapat dikirim." });
  }
});

api.post("/accounts/change-requests/review", validateBody(bodySchemas.credentialRequestReview), async (request, response) => {
  const supabaseUrl = (process.env.VITE_SUPABASE_URL || process.env.SUPABASE_URL || "").replace(/\/$/, "");
  const secret = process.env.SUPABASE_SERVICE_ROLE_KEY || "";
  if (!supabaseUrl || !secret) return response.status(503).json({ error: "Layanan verifikasi akun belum dikonfigurasi di server." });
  const client = createClient(supabaseUrl, secret, { auth: { autoRefreshToken: false, persistSession: false, detectSessionInUrl: false } });
  try {
    const result = await reviewCredentialChangeRequest({
      client,
      url: supabaseUrl,
      secret,
      actorUser: request.authUser,
      actorProfile: request.authProfile,
      body: request.body,
    });
    return response.status(result.status).json(result.payload);
  } catch (error) {
    return response.status(502).json({ error: error.message || "Verifikasi permintaan belum dapat diproses." });
  }
});

api.get("/state", async (request, response) => {
  const supabase = createAuthenticatedSupabaseClient(request);
  if (!supabase) return response.status(503).json({ error: "Supabase belum dikonfigurasi untuk data bersama." });
  const { data, error } = await supabase.rpc("app_shared_get_state");
  if (error) return response.status(502).json({ error: error.message || "Data bersama belum dapat dimuat dari Supabase." });
  response.json(data);
});

api.put("/shared/bootstrap", requireAccountManager, validateBody(bodySchemas.sharedBootstrap), async (request, response) => {
  const supabase = createAuthenticatedSupabaseClient(request);
  if (!supabase) return response.status(503).json({ error: "Supabase belum dikonfigurasi untuk inisialisasi data bersama." });
  const { data, error } = await supabase.rpc("app_shared_bootstrap", { initial_shared: request.body.shared });
  if (error) {
    const status = /sudah diinisialisasi/i.test(error.message || "") ? 409 : 502;
    return response.status(status).json({ error: error.message || "Data bersama belum dapat diinisialisasi di Supabase." });
  }
  response.json(data);
});

api.put("/shared", validateBody(bodySchemas.sharedWrite), protectSharedKey, async (request, response) => {
  const supabase = createAuthenticatedSupabaseClient(request);
  if (!supabase) return response.status(503).json({ error: "Supabase belum dikonfigurasi untuk menyimpan data bersama." });
  const { key, value } = request.body;
  const { error } = await supabase.rpc("app_shared_write", { item_key: key, item_value: value });
  if (error) return response.status(502).json({ error: error.message || "Data bersama belum dapat disimpan ke Supabase." });
  response.json({ ok: true });
});

api.delete("/shared", validateBody(bodySchemas.sharedDelete), protectSharedKey, async (request, response) => {
  const supabase = createAuthenticatedSupabaseClient(request);
  if (!supabase) return response.status(503).json({ error: "Supabase belum dikonfigurasi untuk menghapus data bersama." });
  const { error } = await supabase.rpc("app_shared_delete", { item_key: request.body.key });
  if (error) return response.status(502).json({ error: error.message || "Data bersama belum dapat dihapus dari Supabase." });
  response.json({ ok: true });
});

api.get("/ai/history", requireOwner, async (request, response) => {
  const supabase = createAuthenticatedSupabaseClient(request);
  if (!supabase) return response.status(503).json({ error: "Supabase belum dikonfigurasi untuk riwayat Asisten AI." });
  const { data, error } = await supabase
    .from("ai_activity")
    .select("id,activity_type,request,response,created_at")
    .order("created_at", { ascending: false })
    .limit(100);
  if (error) return response.status(502).json({ error: "Riwayat Asisten AI belum dapat dimuat: " + error.message });
  return response.json({ items: data || [] });
});

api.post("/ai/ask", requireOwner, validateBody(bodySchemas.aiAsk), (request, response) => {
  const input = { question: request.body.question, period: request.body.period || null };
  return runAiActivity(request, response, {
    path: "/v1/ask",
    type: "ask",
    input,
    payload: input,
  });
});

api.post("/ai/insights", requireOwner, validateBody(bodySchemas.aiInsights), (request, response) => {
  const input = { period: request.body.period };
  return runAiActivity(request, response, {
    path: "/v1/insights",
    type: "insights",
    input,
    payload: { ...input, include_facts: true },
  });
});

api.post("/ai/facts", requireOwner, validateBody(bodySchemas.aiFacts), (request, response) => {
  const input = { period: request.body.period };
  return runAiActivity(request, response, {
    path: "/v1/facts",
    type: "facts",
    input,
    payload: input,
  });
});

api.post("/ai/predict", requireOwner, validateBody(bodySchemas.aiPredict), (request, response) => {
  const input = { days: request.body.days };
  return runAiActivity(request, response, {
    path: "/v1/predict",
    type: "predict",
    input,
    payload: input,
  });
});

api.post("/ai/reconcile", requireOwner, validateBody(bodySchemas.aiReconcile), (request, response) => {
  const input = {
    date: request.body.date,
    stok_ayam_awal: request.body.stok_ayam_awal,
    stok_ayam_sisa: request.body.stok_ayam_sisa,
  };
  return runAiActivity(request, response, {
    path: "/v1/reconcile",
    type: "reconcile",
    input,
    payload: input,
  });
});

api.put("/products", (_request, response) => {
  response.status(410).json({ error: "Data produk disimpan langsung ke Supabase." });
});

api.delete("/products/legacy", requireAccountManager, async (request, response) => {
  const supabase = createAuthenticatedSupabaseClient(request);
  if (!supabase) return response.status(503).json({ error: "Supabase belum dikonfigurasi untuk pembersihan data produk lama." });
  const { error } = await supabase.rpc("app_shared_delete", { item_key: "webkasir_products" });
  if (error) return response.status(502).json({ error: error.message || "Data produk lama belum dapat dibersihkan." });
  response.json({ ok: true });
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
