import { createClient } from "@supabase/supabase-js";
import { listAccountLogs, listCredentialChangeRequestsForActor, recordAccountLogin, recordPasswordRecoveryLog, reviewCredentialChangeRequest, submitCredentialChangeRequest, updateAdminPin, updateManagedAccount, updateOwnProfileName, verifyAdminPin } from "../../_lib/credentialRequests.js";

const managerOnlyKeys = new Set([
  "webkasir_users",
  "webkasir_admin_recovery_requests",
  "webkasir_account_change_requests",
  "webkasir_password_requests",
]);

function json(data, status = 200) {
  return new Response(JSON.stringify(data), {
    status,
    headers: { "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store" },
  });
}

async function readJson(request) {
  const length = Number(request.headers.get("content-length") || 0);
  if (length > 8 * 1024 * 1024) throw new Error("Ukuran data terlalu besar.");
  try { return await request.json(); }
  catch { throw new Error("Permintaan JSON tidak valid."); }
}

function getConfig(env) {
  const url = String(env.VITE_SUPABASE_URL || env.SUPABASE_URL || "").replace(/\/$/, "");
  const key = env.VITE_SUPABASE_PUBLISHABLE_KEY || env.SUPABASE_PUBLISHABLE_KEY || "";
  if (!url || !key) throw new Error("Konfigurasi Supabase belum tersedia di Cloudflare.");
  return { url, key };
}

async function supabaseFetch(url, key, token, path, body) {
  const response = await fetch(`${url}${path}`, {
    method: body === undefined ? "GET" : "POST",
    headers: {
      apikey: key,
      Authorization: `Bearer ${token}`,
      ...(body === undefined ? {} : { "Content-Type": "application/json" }),
    },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });
  const result = await response.json().catch(() => ({}));
  return { response, result };
}

async function requireActiveProfile(url, key, token) {
  if (!token) return { error: json({ error: "Sesi Supabase Auth diperlukan. Silakan masuk kembali." }, 401) };
  const { response: authResponse, result: user } = await supabaseFetch(url, key, token, "/auth/v1/user");
  if (!authResponse.ok || !user.id) return { error: json({ error: "Sesi Supabase Auth tidak valid. Silakan masuk kembali." }, 401) };
  const query = new URLSearchParams({ id: `eq.${user.id}`, select: "id,email,name,role,approved,frozen" });
  const { response: profileResponse, result: profiles } = await supabaseFetch(url, key, token, `/rest/v1/profiles?${query}`);
  if (!profileResponse.ok) return { error: json({ error: "Profil akun Supabase belum dapat diverifikasi." }, 503) };
  const profile = profiles[0];
  if (!profile) return { error: json({ error: "Profil akun tidak ditemukan. Hubungi Pemilik." }, 403) };
  if (!profile.approved) return { error: json({ error: "Akun belum disetujui oleh Pemilik atau Admin." }, 403) };
  if (profile.frozen) return { error: json({ error: "Akun sedang dibekukan oleh Pemilik atau Admin." }, 403) };
  return { profile, user };
}

async function rpc(url, key, token, name, args = {}) {
  const { response, result } = await supabaseFetch(url, key, token, `/rest/v1/rpc/${name}`, args);
  if (!response.ok) {
    return { error: json({ error: result.message || result.details || "Permintaan belum dapat diproses di Supabase." }, response.status === 401 ? 401 : response.status === 403 ? 403 : 502) };
  }
  return { data: result };
}

async function digest(value) {
  const bytes = new TextEncoder().encode(value);
  const hash = await crypto.subtle.digest("SHA-256", bytes);
  return Array.from(new Uint8Array(hash), (part) => part.toString(16).padStart(2, "0")).join("");
}

function sameHash(first, second) {
  if (first.length !== second.length) return false;
  let difference = 0;
  for (let index = 0; index < first.length; index += 1) difference |= first.charCodeAt(index) ^ second.charCodeAt(index);
  return difference === 0;
}

async function cancelPendingSignup(request, env) {
  const serviceKey = env.SUPABASE_SERVICE_ROLE_KEY;
  const { url, key } = getConfig(env);
  if (!serviceKey) return json({ error: "Pembatalan akun belum dikonfigurasi di Cloudflare." }, 503);
  const body = await readJson(request);
  if (!body || typeof body.userId !== "string" || !/^[0-9a-f-]{36}$/i.test(body.userId) || typeof body.cancelToken !== "string" || body.cancelToken.length < 32 || body.cancelToken.length > 128) {
    return json({ error: "Data pendaftaran tidak valid." }, 400);
  }
  const headers = { apikey: serviceKey, Authorization: `Bearer ${serviceKey}` };
  try {
    const endpoint = `${url}/auth/v1/admin/users/${encodeURIComponent(body.userId)}`;
    const lookup = await fetch(endpoint, { headers });
    if (lookup.status === 404) return json({ error: "Pendaftaran tertunda tidak ditemukan." }, 404);
    if (!lookup.ok) return json({ error: "Status pendaftaran belum dapat diperiksa di Supabase." }, 502);
    const payload = await lookup.json();
    const user = payload.user || payload;
    const savedToken = user.user_metadata?.pending_signup_cancel_token;
    if (!savedToken || !sameHash(await digest(body.cancelToken), await digest(String(savedToken)))) {
      return json({ error: "Pendaftaran tertunda tidak ditemukan." }, 404);
    }
    if (user.email_confirmed_at || user.confirmed_at) {
      return json({ error: "Email sudah terverifikasi, sehingga akun tidak bisa dibatalkan dari formulir pendaftaran." }, 409);
    }
    const deletion = await fetch(endpoint, { method: "DELETE", headers });
    if (!deletion.ok) return json({ error: "Akun tertunda belum dapat dihapus dari Supabase." }, 502);
    return json({ ok: true });
  } catch {
    return json({ error: "Server belum dapat menghubungi Supabase untuk membatalkan pendaftaran." }, 502);
  }
}

function adminClient(url, secret) {
  return createClient(url, secret, {
    auth: { autoRefreshToken: false, persistSession: false, detectSessionInUrl: false },
  });
}

async function findProfile(url, secret, userId) {
  const query = new URLSearchParams({ id: `eq.${userId}`, select: "id,email,name,role,approved,frozen" });
  const response = await fetch(`${url}/rest/v1/profiles?${query}`, {
    headers: { apikey: secret, Authorization: `Bearer ${secret}` },
  });
  if (!response.ok) throw new Error("Profil akun belum dapat diperiksa di Supabase.");
  return (await response.json())[0] || null;
}

async function listManagedAccounts(url, secret) {
  const client = adminClient(url, secret);
  const users = [];
  for (let page = 1; page <= 20; page += 1) {
    const { data, error } = await client.auth.admin.listUsers({ page, perPage: 1000 });
    if (error) throw new Error("Daftar pengguna Supabase belum dapat dimuat.");
    users.push(...data.users);
    if (data.users.length < 1000) break;
  }
  const profilesResponse = await fetch(`${url}/rest/v1/profiles?select=id,email,name,role,requested_role,approved,frozen,approved_by_admin,approved_by_owner,created_at`, {
    headers: { apikey: secret, Authorization: `Bearer ${secret}` },
  });
  if (!profilesResponse.ok) throw new Error("Profil akun Supabase belum dapat dimuat.");
  const profiles = new Map((await profilesResponse.json()).map((profile) => [profile.id, profile]));
  return users.map((user) => {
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
  });
}

async function manageAccount(request, env, url, actor) {
  if (actor.profile.role !== "admin") return json({ error: "Hanya Admin yang dapat mengelola akun dari dashboard ini." }, 403);
  const secret = env.SUPABASE_SERVICE_ROLE_KEY;
  if (!secret) return json({ error: "Layanan manajemen akun belum dikonfigurasi di Cloudflare." }, 503);
  const body = await readJson(request);
  if (!body || !/^[0-9a-f-]{36}$/i.test(String(body.userId || "")) || !["freeze", "unfreeze", "delete"].includes(body.action)) {
    return json({ error: "Permintaan pengelolaan akun tidak valid." }, 400);
  }
  if (body.userId === actor.user.id) return json({ error: "Akun Admin yang sedang digunakan tidak dapat diubah di sini." }, 409);

  try {
    const target = await findProfile(url, secret, body.userId);
    if (!target && body.action === "delete") {
      const { data, error } = await adminClient(url, secret).auth.admin.getUserById(body.userId);
      if (error || !data.user) return json({ error: "Akun Supabase tidak ditemukan." }, 404);
      const { error: deleteError } = await adminClient(url, secret).auth.admin.deleteUser(body.userId);
      if (deleteError) return json({ error: deleteError.message || "Undangan belum dapat dibatalkan." }, 502);
      return json({ ok: true });
    }
    if (!target) return json({ error: "Akun Supabase tidak ditemukan." }, 404);

    if (["freeze", "delete"].includes(body.action) && target.role === "admin" && target.approved && !target.frozen) {
      const query = new URLSearchParams({ role: "eq.admin", approved: "eq.true", frozen: "eq.false", select: "id" });
      const adminsResponse = await fetch(`${url}/rest/v1/profiles?${query}`, {
        headers: { apikey: secret, Authorization: `Bearer ${secret}` },
      });
      if (!adminsResponse.ok) return json({ error: "Jumlah Admin aktif belum dapat diperiksa." }, 502);
      if ((await adminsResponse.json()).length <= 1) return json({ error: "Admin aktif terakhir tidak dapat dibekukan atau dihapus." }, 409);
    }

    if (body.action === "delete") {
      const { error } = await adminClient(url, secret).auth.admin.deleteUser(body.userId);
      if (error) return json({ error: error.message || "Akun belum dapat dihapus." }, 502);
      return json({ ok: true });
    }

    const frozen = body.action === "freeze";
    const query = new URLSearchParams({ id: `eq.${body.userId}` });
    const updateResponse = await fetch(`${url}/rest/v1/profiles?${query}`, {
      method: "PATCH",
      headers: {
        apikey: secret,
        Authorization: `Bearer ${secret}`,
        "Content-Type": "application/json",
        Prefer: "return=minimal",
      },
      body: JSON.stringify({ frozen, updated_at: new Date().toISOString() }),
    });
    if (!updateResponse.ok) return json({ error: "Status akun belum dapat diperbarui di Supabase." }, 502);
    return json({ ok: true, frozen });
  } catch (error) {
    return json({ error: error.message || "Pengelolaan akun belum dapat diproses." }, 502);
  }
}

export async function onRequest(context) {
  const { request, env, params } = context;
  const path = Array.isArray(params.path) ? params.path.join("/") : String(params.path || "");
  if (path === "auth/pending-signup/cancel" && request.method === "POST") {
    try { return await cancelPendingSignup(request, env); }
    catch (error) { return json({ error: error.message || "Permintaan belum dapat diproses." }, 400); }
  }

  let config;
  try { config = getConfig(env); }
  catch (error) { return json({ error: error.message }, 503); }
  const token = String(request.headers.get("authorization") || "").replace(/^Bearer\s+/i, "");
  let auth;
  try { auth = await requireActiveProfile(config.url, config.key, token); }
  catch { return json({ error: "Server belum dapat memverifikasi sesi Supabase Auth. Periksa koneksi lalu coba lagi." }, 503); }
  if (auth.error) return auth.error;

  try {
    if (path === "accounts/list" && request.method === "GET") {
      if (!["admin", "pemilik"].includes(auth.profile.role)) return json({ error: "Hanya Admin atau Pemilik yang dapat melihat daftar akun." }, 403);
      if (!env.SUPABASE_SERVICE_ROLE_KEY) return json({ error: "Daftar akun Supabase belum dikonfigurasi di Cloudflare." }, 503);
      return json(await listManagedAccounts(config.url, env.SUPABASE_SERVICE_ROLE_KEY));
    }
    if (path === "accounts/create" && request.method === "POST") {
      if (auth.profile.role !== "admin") return json({ error: "Hanya Admin yang dapat membuat akun." }, 403);
      const secret = env.SUPABASE_SERVICE_ROLE_KEY;
      if (!secret) return json({ error: "Pembuatan akun belum dikonfigurasi di Cloudflare." }, 503);
      const body = await readJson(request);
      const email = String(body?.email || "").trim().toLowerCase();
      const name = String(body?.name || "").trim();
      const requestedRole = body?.requestedRole;
      const password = String(body?.password || "");
      if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || !name || name.length > 80 || !["pemilik", "karyawan", "admin"].includes(requestedRole) || password.length < 8 || password.length > 128) {
        return json({ error: "Isi nama, email, peran, dan sandi awal minimal 8 karakter dengan benar." }, 400);
      }
      const accounts = await listManagedAccounts(config.url, secret);
      const dbOwnerExists = accounts.some((account) => account.role === "pemilik" && account.approved && account.email_confirmed);
      const activeOwner = accounts.some((account) => account.role === "pemilik" && account.email_confirmed && account.approved && !account.frozen);
      if (requestedRole !== "pemilik" && !activeOwner) return json({ error: "Buat akun Pemilik pertama sebelum membuat akun lain." }, 409);
      const client = adminClient(config.url, secret);
      // Bypass the single-owner INSERT trigger when an active Pemilik already exists, then promote via service role.
      const initialRequestedRole = requestedRole === "pemilik" && dbOwnerExists ? "karyawan" : requestedRole;
      const { data, error } = await client.auth.admin.createUser({
        email,
        password,
        email_confirm: true,
        user_metadata: { name, requested_role: initialRequestedRole, bootstrap_owner: requestedRole === "pemilik" && !dbOwnerExists },
      });
      if (error) return json({ error: error.message || "Akun belum dapat dibuat." }, 502);
      let profileSaved = false;
      try {
        if (initialRequestedRole !== requestedRole) {
          await client.auth.admin.updateUserById(data.user.id, {
            user_metadata: { name, requested_role: requestedRole, bootstrap_owner: false },
          });
        }
        const profileQuery = new URLSearchParams({ id: `eq.${data.user.id}` });
        const profileResponse = await fetch(`${config.url}/rest/v1/profiles?${profileQuery}`, {
          method: "PATCH",
          headers: { apikey: secret, Authorization: `Bearer ${secret}`, "Content-Type": "application/json", Prefer: "return=representation" },
          body: JSON.stringify({ role: requestedRole, requested_role: requestedRole, approved: true, approved_by_admin: true, approved_by_owner: true, frozen: false, updated_at: new Date().toISOString() }),
        });
        const savedProfiles = profileResponse.ok ? await profileResponse.json() : [];
        profileSaved = profileResponse.ok && savedProfiles.length > 0;
      } catch {}
      if (!profileSaved) {
        try { await client.auth.admin.deleteUser(data.user.id); } catch {}
        return json({ error: "Profil akun belum dapat diaktifkan. Akun baru dibatalkan; coba lagi." }, 502);
      }
      return json({ ok: true, userId: data.user?.id });
    }
    if (path === "accounts/manage" && request.method === "POST") {
      return await manageAccount(request, env, config.url, { ...auth, user: auth.user });
    }
    if (path === "accounts/update" && request.method === "POST") {
      const secret = env.SUPABASE_SERVICE_ROLE_KEY;
      if (!secret) return json({ error: "Layanan manajemen akun belum dikonfigurasi di Cloudflare." }, 503);
      const body = await readJson(request);
      const result = await updateManagedAccount({
        client: adminClient(config.url, secret),
        url: config.url,
        secret,
        actorProfile: auth.profile,
        body,
      });
      return json(result.payload, result.status);
    }
    if (path === "accounts/pin/verify" && request.method === "POST") {
      const secret = env.SUPABASE_SERVICE_ROLE_KEY;
      if (!secret) return json({ error: "Layanan verifikasi PIN belum dikonfigurasi di Cloudflare." }, 503);
      const body = await readJson(request);
      const result = await verifyAdminPin({
        client: adminClient(config.url, secret),
        actorUser: auth.user,
        actorProfile: auth.profile,
        body,
      });
      return json(result.payload, result.status);
    }
    if (path === "accounts/pin/update" && request.method === "POST") {
      const secret = env.SUPABASE_SERVICE_ROLE_KEY;
      if (!secret) return json({ error: "Layanan pengaturan PIN belum dikonfigurasi di Cloudflare." }, 503);
      const body = await readJson(request);
      const result = await updateAdminPin({
        client: adminClient(config.url, secret),
        actorUser: auth.user,
        actorProfile: auth.profile,
        body,
      });
      return json(result.payload, result.status);
    }
    if (path === "accounts/logs" && request.method === "GET") {
      const secret = env.SUPABASE_SERVICE_ROLE_KEY;
      if (!secret) return json({ error: "Layanan log akun belum dikonfigurasi di Cloudflare." }, 503);
      const result = await listAccountLogs({
        client: adminClient(config.url, secret),
        url: config.url,
        secret,
        actorProfile: auth.profile,
      });
      return json(result.payload, result.status);
    }
    if (path === "accounts/profile-name" && request.method === "POST") {
      const secret = env.SUPABASE_SERVICE_ROLE_KEY;
      if (!secret) return json({ error: "Layanan pembaruan nama belum dikonfigurasi di Cloudflare." }, 503);
      const body = await readJson(request);
      const result = await updateOwnProfileName({
        client: adminClient(config.url, secret),
        url: config.url,
        publishableKey: config.key,
        secret,
        actorUser: auth.user,
        actorProfile: auth.profile,
        body,
      });
      return json(result.payload, result.status);
    }
    if (path === "accounts/logs/password-recovery" && request.method === "POST") {
      const secret = env.SUPABASE_SERVICE_ROLE_KEY;
      if (!secret) return json({ error: "Layanan log akun belum dikonfigurasi di Cloudflare." }, 503);
      const result = await recordPasswordRecoveryLog({
        client: adminClient(config.url, secret),
        actorUser: auth.user,
        actorProfile: auth.profile,
      });
      return json(result.payload, result.status);
    }
    if (path === "accounts/logs/login" && request.method === "POST") {
      const secret = env.SUPABASE_SERVICE_ROLE_KEY;
      if (!secret) return json({ error: "Layanan log akun belum dikonfigurasi di Cloudflare." }, 503);
      const result = await recordAccountLogin({
        client: adminClient(config.url, secret),
        actorUser: auth.user,
      });
      return json(result.payload, result.status);
    }
    if (path === "accounts/change-requests" && request.method === "GET") {
      const secret = env.SUPABASE_SERVICE_ROLE_KEY;
      if (!secret) return json({ error: "Layanan verifikasi akun belum dikonfigurasi di Cloudflare." }, 503);
      const result = await listCredentialChangeRequestsForActor({
        client: adminClient(config.url, secret),
        url: config.url,
        secret,
        actorUser: auth.user,
        actorProfile: auth.profile,
      });
      return json(result);
    }
    if (path === "accounts/change-requests" && request.method === "POST") {
      const secret = env.SUPABASE_SERVICE_ROLE_KEY;
      if (!secret) return json({ error: "Layanan verifikasi akun belum dikonfigurasi di Cloudflare." }, 503);
      const body = await readJson(request);
      const result = await submitCredentialChangeRequest({
        client: adminClient(config.url, secret),
        url: config.url,
        publishableKey: config.key,
        secret,
        actorUser: auth.user,
        actorProfile: auth.profile,
        body,
      });
      return json(result.payload, result.status);
    }
    if (path === "accounts/change-requests/review" && request.method === "POST") {
      const secret = env.SUPABASE_SERVICE_ROLE_KEY;
      if (!secret) return json({ error: "Layanan verifikasi akun belum dikonfigurasi di Cloudflare." }, 503);
      const body = await readJson(request);
      const result = await reviewCredentialChangeRequest({
        client: adminClient(config.url, secret),
        url: config.url,
        secret,
        actorUser: auth.user,
        actorProfile: auth.profile,
        body,
      });
      return json(result.payload, result.status);
    }
    if (path === "state" && request.method === "GET") {
      const result = await rpc(config.url, config.key, token, "app_shared_get_state");
      return result.error || json(result.data);
    }
    if (path === "shared/bootstrap" && request.method === "PUT") {
      const body = await readJson(request);
      if (!body || !body.shared || typeof body.shared !== "object" || Array.isArray(body.shared)) return json({ error: "Data bersama tidak valid." }, 400);
      if (!["pemilik", "admin"].includes(auth.profile.role)) return json({ error: "Hanya Pemilik atau Admin yang dapat menginisialisasi data bersama." }, 403);
      const result = await rpc(config.url, config.key, token, "app_shared_bootstrap", { initial_shared: body.shared });
      return result.error || json(result.data);
    }
    if (path === "shared" && request.method === "PUT") {
      const body = await readJson(request);
      if (typeof body?.key !== "string" || typeof body.value !== "string") return json({ error: "Data permintaan tidak valid." }, 400);
      if (managerOnlyKeys.has(body.key) && !["pemilik", "admin"].includes(auth.profile.role)) return json({ error: "Data akun hanya dapat dikelola Pemilik atau Admin." }, 403);
      const result = await rpc(config.url, config.key, token, "app_shared_write", { item_key: body.key, item_value: body.value });
      return result.error || json({ ok: true });
    }
    if (path === "shared" && request.method === "DELETE") {
      const body = await readJson(request);
      if (typeof body?.key !== "string") return json({ error: "Data permintaan tidak valid." }, 400);
      if (managerOnlyKeys.has(body.key) && !["pemilik", "admin"].includes(auth.profile.role)) return json({ error: "Data akun hanya dapat dikelola Pemilik atau Admin." }, 403);
      const result = await rpc(config.url, config.key, token, "app_shared_delete", { item_key: body.key });
      return result.error || json({ ok: true });
    }
    if (path === "products/legacy" && request.method === "DELETE") {
      if (!["pemilik", "admin"].includes(auth.profile.role)) return json({ error: "Hanya Pemilik atau Admin yang dapat membersihkan data produk lama." }, 403);
      const result = await rpc(config.url, config.key, token, "app_shared_delete", { item_key: "webkasir_products" });
      return result.error || json({ ok: true });
    }
    if (["transactions", "transactions/bootstrap", "products"].includes(path)) return json({ error: "Data ini disimpan langsung di Supabase." }, 410);
    return json({ error: "Endpoint tidak ditemukan." }, 404);
  } catch (error) {
    const status = /Ukuran data terlalu besar/.test(error.message) ? 413 : /JSON tidak valid|Data permintaan|Data bersama/.test(error.message) ? 400 : 500;
    return json({ error: error.message || "Terjadi kesalahan server." }, status);
  }
}
