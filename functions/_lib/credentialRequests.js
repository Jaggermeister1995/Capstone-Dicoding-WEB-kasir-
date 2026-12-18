const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const PIN_PATTERN = /^\d{6}$/;
const DEFAULT_ADMIN_PIN = "123456";
const PIN_HASH_ITERATIONS = 100000;
const LEGACY_PIN_HASH_ITERATIONS = 120000;

function buildAccountLog({ field, label, oldValue = "", newValue = "", detail = "", actor = "", source = "", at }) {
  return {
    id: globalThis.crypto.randomUUID(),
    field,
    label,
    ...(oldValue ? { oldValue } : {}),
    ...(newValue ? { newValue } : {}),
    ...(detail ? { detail } : {}),
    ...(actor ? { actor } : {}),
    ...(source ? { source } : {}),
    at: at || new Date().toISOString(),
  };
}

function appendAccountLogs(existingLogs, newEntries) {
  if (!newEntries.length) return Array.isArray(existingLogs) ? existingLogs : [];
  const current = Array.isArray(existingLogs) ? existingLogs : [];
  return [...newEntries, ...current].slice(0, 50);
}

function toBase64(bytes) {
  let binary = "";
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary);
}

function fromBase64(value) {
  return Uint8Array.from(atob(value), (character) => character.charCodeAt(0));
}

async function deriveAesKey(secret, usage) {
  const hash = await globalThis.crypto.subtle.digest("SHA-256", new TextEncoder().encode(secret));
  return globalThis.crypto.subtle.importKey("raw", hash, { name: "AES-GCM" }, false, [usage]);
}

export async function encryptSecret(secret, plaintext) {
  const iv = globalThis.crypto.getRandomValues(new Uint8Array(12));
  const key = await deriveAesKey(secret, "encrypt");
  const encrypted = await globalThis.crypto.subtle.encrypt(
    { name: "AES-GCM", iv },
    key,
    new TextEncoder().encode(plaintext),
  );
  return { iv: toBase64(iv), cipher: toBase64(new Uint8Array(encrypted)) };
}

export async function decryptSecret(secret, payload) {
  if (!payload?.iv || !payload?.cipher) throw new Error("Data kata sandi permintaan tidak valid.");
  const key = await deriveAesKey(secret, "decrypt");
  const decrypted = await globalThis.crypto.subtle.decrypt(
    { name: "AES-GCM", iv: fromBase64(payload.iv) },
    key,
    fromBase64(payload.cipher),
  );
  return new TextDecoder().decode(decrypted);
}

export async function listAllAuthUsers(client) {
  const users = [];
  for (let page = 1; page <= 20; page += 1) {
    const { data, error } = await client.auth.admin.listUsers({ page, perPage: 1000 });
    if (error) throw new Error("Daftar pengguna Supabase belum dapat dimuat.");
    users.push(...data.users);
    if (data.users.length < 1000) break;
  }
  return users;
}

export async function hasActiveOwner({ client, url, secret }) {
  const query = new URLSearchParams({ select: "id", role: "eq.pemilik", approved: "eq.true", frozen: "eq.false" });
  const response = await fetch(`${url}/rest/v1/profiles?${query}`, {
    headers: { apikey: secret, Authorization: `Bearer ${secret}` },
  });
  if (!response.ok) throw new Error("Status akun Pemilik belum dapat diperiksa di Supabase.");
  const profiles = await response.json();
  if (!profiles.length) return false;
  const ownerIds = new Set(profiles.map((profile) => profile.id));
  const users = await listAllAuthUsers(client);
  return users.some((user) => ownerIds.has(user.id) && Boolean(user.email_confirmed_at || user.confirmed_at));
}

export async function verifySupabasePassword({ url, publishableKey, email, password }) {
  const response = await fetch(`${url}/auth/v1/token?grant_type=password`, {
    method: "POST",
    headers: { apikey: publishableKey, "Content-Type": "application/json" },
    body: JSON.stringify({ email, password }),
  });
  if (response.ok) return true;
  if ([400, 401].includes(response.status)) return false;
  throw new Error("Kata sandi saat ini belum dapat diverifikasi di Supabase.");
}

function sanitizeCredentialRequest(entry, user, profile) {
  return {
    id: entry.id,
    userId: user.id,
    name: profile?.name || user.user_metadata?.name || user.email?.split("@")[0] || "Akun",
    email: String(profile?.email || user.email || "").toLowerCase(),
    role: profile?.role || user.user_metadata?.requested_role || "karyawan",
    type: entry.type,
    newEmail: entry.newEmail || "",
    newName: entry.newName || "",
    status: entry.status || "pending",
    requestedAt: entry.requestedAt || "",
    reviewedAt: entry.reviewedAt || "",
    reviewedBy: entry.reviewedBy || "",
  };
}

function readUserRequestEntries(user) {
  const raw = user?.app_metadata?.credential_requests;
  if (!raw || typeof raw !== "object") return [];
  return ["email", "password", "name"]
    .map((slot) => raw[slot])
    .filter((entry) => entry && typeof entry === "object" && entry.id && entry.type);
}

export async function listCredentialChangeRequestsForActor({ client, url, secret, actorUser, actorProfile }) {
  if (["admin", "pemilik"].includes(actorProfile.role)) {
    const [users, profilesResponse] = await Promise.all([
      listAllAuthUsers(client),
      fetch(`${url}/rest/v1/profiles?select=id,email,name,role`, {
        headers: { apikey: secret, Authorization: `Bearer ${secret}` },
      }),
    ]);
    if (!profilesResponse.ok) throw new Error("Profil akun Supabase belum dapat dimuat.");
    const profiles = new Map((await profilesResponse.json()).map((profile) => [profile.id, profile]));
    return users
      .flatMap((user) => {
        const profile = profiles.get(user.id);
        const targetRole = profile?.role || user.user_metadata?.requested_role || "karyawan";
        const ownRequest = user.id === actorUser.id;
        const forOwner = actorProfile.role === "pemilik" && targetRole === "admin";
        const forAdmin = actorProfile.role === "admin" && targetRole !== "admin";
        return readUserRequestEntries(user)
          .filter((entry) => ownRequest || ((forOwner || forAdmin) && entry.status === "pending"))
          .map((entry) => sanitizeCredentialRequest(entry, user, profile));
      })
      .sort((a, b) => String(b.requestedAt || "").localeCompare(String(a.requestedAt || "")));
  }

  const { data, error } = await client.auth.admin.getUserById(actorUser.id);
  if (error || !data?.user) throw new Error("Akun pengguna tidak ditemukan di Supabase.");
  return readUserRequestEntries(data.user)
    .map((entry) => sanitizeCredentialRequest(entry, data.user, actorProfile))
    .sort((a, b) => String(b.requestedAt || "").localeCompare(String(a.requestedAt || "")));
}

export async function submitCredentialChangeRequest({ client, url, publishableKey, secret, actorUser, actorProfile, body }) {
  const type = body?.type;
  const currentPassword = String(body?.currentPassword || "");
  if (!["email", "password", "name"].includes(type)) {
    return { status: 400, payload: { error: "Jenis permintaan harus email, kata sandi, atau nama." } };
  }
  if (!currentPassword) {
    return { status: 400, payload: { error: "Kata sandi saat ini wajib diisi." } };
  }
  if (!actorUser.email) {
    return { status: 400, payload: { error: "Email akun tidak ditemukan." } };
  }

  if (actorProfile.role === "admin" && !(await hasActiveOwner({ client, url, secret }))) {
    return { status: 409, payload: { error: "Perubahan akun Admin tersedia setelah akun Pemilik aktif dibuat." } };
  }

  const passwordValid = await verifySupabasePassword({
    url,
    publishableKey,
    email: actorUser.email,
    password: currentPassword,
  });
  if (!passwordValid) {
    return { status: 400, payload: { error: "Kata sandi saat ini tidak sesuai." } };
  }

  const currentEmail = String(actorUser.email || "").trim().toLowerCase();
  const { data: userLookup, error: userLookupError } = await client.auth.admin.getUserById(actorUser.id);
  if (userLookupError || !userLookup?.user) {
    return { status: 404, payload: { error: "Akun Supabase tidak ditemukan." } };
  }
  const targetUser = userLookup.user;
  const nowIso = new Date().toISOString();
  let nextEntry;

  if (type === "email") {
    const newEmail = String(body?.newEmail || "").trim().toLowerCase();
    if (!EMAIL_PATTERN.test(newEmail) || newEmail.length > 254) {
      return { status: 400, payload: { error: "Masukkan alamat email baru yang valid." } };
    }
    if (newEmail === currentEmail) {
      return { status: 400, payload: { error: "Gunakan email yang berbeda dari email saat ini." } };
    }
    const users = await listAllAuthUsers(client);
    const conflict = users.some((user) => user.id !== actorUser.id && String(user.email || "").toLowerCase() === newEmail);
    if (conflict) {
      return { status: 409, payload: { error: "Email tersebut sudah digunakan akun lain." } };
    }
    nextEntry = {
      id: globalThis.crypto.randomUUID(),
      type: "email",
      newEmail,
      requestedAt: nowIso,
      status: "pending",
    };
  } else if (type === "password") {
    const newPassword = String(body?.newPassword || "");
    if (newPassword.length < 8 || newPassword.length > 128) {
      return { status: 400, payload: { error: "Kata sandi baru minimal 8 karakter." } };
    }
    nextEntry = {
      id: globalThis.crypto.randomUUID(),
      type: "password",
      encryptedPassword: await encryptSecret(secret, newPassword),
      requestedAt: nowIso,
      status: "pending",
    };
  } else {
    const newName = String(body?.newName || "").trim();
    if (!newName || newName.length > 80) {
      return { status: 400, payload: { error: "Nama baru wajib diisi dan maksimal 80 karakter." } };
    }
    nextEntry = {
      id: globalThis.crypto.randomUUID(),
      type: "name",
      newName,
      requestedAt: nowIso,
      status: "pending",
    };
  }

  const nextMetadata = {
    ...(targetUser.app_metadata || {}),
    credential_requests: {
      ...(targetUser.app_metadata?.credential_requests || {}),
      [type]: nextEntry,
    },
  };
  const { data: updatedData, error: updateError } = await client.auth.admin.updateUserById(actorUser.id, {
    app_metadata: nextMetadata,
  });
  if (updateError) {
    return { status: 502, payload: { error: updateError.message || "Permintaan belum dapat disimpan." } };
  }
  return {
    status: 200,
    payload: { ok: true, request: sanitizeCredentialRequest(nextEntry, updatedData?.user || targetUser, actorProfile) },
  };
}

export async function reviewCredentialChangeRequest({ client, url, secret, actorUser, actorProfile, body }) {
  if (!["admin", "pemilik"].includes(actorProfile.role)) {
    return { status: 403, payload: { error: "Hanya Admin atau Pemilik yang dapat memverifikasi permintaan perubahan akun." } };
  }
  const requestId = String(body?.requestId || "").trim();
  const decision = body?.decision;
  if (!requestId || !["approve", "reject"].includes(decision)) {
    return { status: 400, payload: { error: "Permintaan verifikasi tidak valid." } };
  }

  const [users, profilesResponse] = await Promise.all([
    listAllAuthUsers(client),
    fetch(`${url}/rest/v1/profiles?select=id,role`, {
      headers: { apikey: secret, Authorization: `Bearer ${secret}` },
    }),
  ]);
  if (!profilesResponse.ok) throw new Error("Profil akun Supabase belum dapat dimuat.");
  const profiles = new Map((await profilesResponse.json()).map((profile) => [profile.id, profile]));
  let targetUser = null;
  let targetSlot = "";
  let targetEntry = null;
  for (const user of users) {
    const requests = user.app_metadata?.credential_requests;
    if (!requests || typeof requests !== "object") continue;
    for (const slot of ["email", "password", "name"]) {
      const entry = requests[slot];
      if (entry?.id === requestId && entry?.status === "pending") {
        targetUser = user;
        targetSlot = slot;
        targetEntry = entry;
        break;
      }
    }
    if (targetEntry) break;
  }

  if (!targetUser || !targetEntry) {
    return { status: 404, payload: { error: "Permintaan yang menunggu verifikasi tidak ditemukan." } };
  }

  const targetRole = profiles.get(targetUser.id)?.role || targetUser.user_metadata?.requested_role || "karyawan";
  if (targetRole === "admin") {
    if (actorProfile.role !== "pemilik" || !(await hasActiveOwner({ client, url, secret }))) {
      return { status: 403, payload: { error: "Perubahan akun Admin harus disetujui Pemilik aktif." } };
    }
  } else if (actorProfile.role !== "admin") {
    return { status: 403, payload: { error: "Permintaan akun ini harus diverifikasi Admin." } };
  }

  const nowIso = new Date().toISOString();
  const reviewedBy = String(actorProfile.email || actorUser.email || "admin").toLowerCase();
  const reviewedEntry = {
    id: targetEntry.id,
    type: targetEntry.type,
    ...(targetEntry.newEmail ? { newEmail: targetEntry.newEmail } : {}),
    ...(targetEntry.newName ? { newName: targetEntry.newName } : {}),
    requestedAt: targetEntry.requestedAt,
    status: decision === "approve" ? "approved" : "rejected",
    reviewedAt: nowIso,
    reviewedBy,
  };
  const nextAppMetadata = {
    ...(targetUser.app_metadata || {}),
    credential_requests: {
      ...(targetUser.app_metadata?.credential_requests || {}),
      [targetSlot]: reviewedEntry,
    },
  };

  if (decision === "reject") {
    const { error } = await client.auth.admin.updateUserById(targetUser.id, { app_metadata: nextAppMetadata });
    if (error) return { status: 502, payload: { error: error.message || "Keputusan penolakan belum dapat disimpan." } };
    return { status: 200, payload: { ok: true, status: "rejected" } };
  }

  if (targetEntry.type === "name") {
    const newName = String(targetEntry.newName || "").trim();
    if (!newName || newName.length > 80) {
      return { status: 400, payload: { error: "Nama baru pada permintaan tidak valid." } };
    }
    const oldName = String(profiles.get(targetUser.id)?.name || targetUser.user_metadata?.name || "").trim();
    const source = actorProfile.role === "pemilik" ? "Verifikasi Pemilik" : "Verifikasi Admin";
    const { error: authError } = await client.auth.admin.updateUserById(targetUser.id, {
      user_metadata: { ...(targetUser.user_metadata || {}), name: newName },
      app_metadata: {
        ...nextAppMetadata,
        account_logs: appendAccountLogs(targetUser.app_metadata?.account_logs, [
          buildAccountLog({
            field: "nama",
            label: "Perubahan nama",
            oldValue: oldName || "-",
            newValue: newName,
            actor: reviewedBy,
            source,
            at: nowIso,
          }),
        ]),
      },
    });
    if (authError) return { status: 502, payload: { error: authError.message || "Nama belum dapat diperbarui." } };
    const profileResponse = await fetch(`${url}/rest/v1/profiles?id=eq.${encodeURIComponent(targetUser.id)}`, {
      method: "PATCH",
      headers: { apikey: secret, Authorization: `Bearer ${secret}`, "Content-Type": "application/json", Prefer: "return=minimal" },
      body: JSON.stringify({ name: newName, updated_at: nowIso }),
    });
    if (!profileResponse.ok) return { status: 502, payload: { error: "Nama Auth diperbarui, tetapi profil belum tersinkron." } };
    return { status: 200, payload: { ok: true, status: "approved", type: "name", newName } };
  }

  const verificationSource = actorProfile.role === "pemilik" ? "Verifikasi Pemilik" : "Verifikasi Admin";

  if (targetEntry.type === "email") {
    const newEmail = String(targetEntry.newEmail || "").trim().toLowerCase();
    if (!EMAIL_PATTERN.test(newEmail)) {
      return { status: 400, payload: { error: "Email baru pada permintaan tidak valid." } };
    }
    const conflict = users.some((user) => user.id !== targetUser.id && String(user.email || "").toLowerCase() === newEmail);
    if (conflict) {
      return { status: 409, payload: { error: "Email baru sudah digunakan akun lain." } };
    }
    const oldEmail = String(targetUser.email || "").toLowerCase();
    const { error: authError } = await client.auth.admin.updateUserById(targetUser.id, {
      email: newEmail,
      email_confirm: true,
      app_metadata: {
        ...nextAppMetadata,
        account_logs: appendAccountLogs(targetUser.app_metadata?.account_logs, [
          buildAccountLog({
            field: "email",
            label: "Perubahan email",
            oldValue: oldEmail,
            newValue: newEmail,
            actor: reviewedBy,
            source: verificationSource,
            at: nowIso,
          }),
        ]),
      },
    });
    if (authError) {
      return { status: 502, payload: { error: authError.message || "Email belum dapat diperbarui di Supabase." } };
    }
    const profileQuery = new URLSearchParams({ id: `eq.${targetUser.id}` });
    const profileResponse = await fetch(`${url}/rest/v1/profiles?${profileQuery}`, {
      method: "PATCH",
      headers: {
        apikey: secret,
        Authorization: `Bearer ${secret}`,
        "Content-Type": "application/json",
        Prefer: "return=minimal",
      },
      body: JSON.stringify({ email: newEmail, updated_at: nowIso }),
    });
    if (!profileResponse.ok) {
      return { status: 502, payload: { error: "Email Auth diperbarui, tetapi profil belum tersinkron." } };
    }
    return { status: 200, payload: { ok: true, status: "approved", type: "email", newEmail } };
  }

  const nextPassword = await decryptSecret(secret, targetEntry.encryptedPassword);
  const { error: passwordError } = await client.auth.admin.updateUserById(targetUser.id, {
    password: nextPassword,
    app_metadata: {
      ...nextAppMetadata,
      account_logs: appendAccountLogs(targetUser.app_metadata?.account_logs, [
        buildAccountLog({
          field: "password",
          label: "Perubahan kata sandi",
          detail: `Kata sandi diubah setelah ${actorProfile.role === "pemilik" ? "verifikasi Pemilik" : "verifikasi Admin"}`,
          actor: reviewedBy,
          source: verificationSource,
          at: nowIso,
        }),
      ]),
    },
  });
  if (passwordError) {
    return { status: 502, payload: { error: passwordError.message || "Kata sandi belum dapat diperbarui di Supabase." } };
  }
  return { status: 200, payload: { ok: true, status: "approved", type: "password" } };
}

export async function updateManagedAccount({ client, url, secret, actorProfile, body }) {
  if (actorProfile.role !== "admin") {
    return { status: 403, payload: { error: "Hanya Admin yang dapat mengubah data akun." } };
  }
  const userId = String(body?.userId || "").trim();
  const name = String(body?.name || "").trim();
  const nextEmail = String(body?.email || "").trim().toLowerCase();
  const nextPassword = typeof body?.password === "string" ? body.password : "";

  if (!/^[0-9a-f-]{36}$/i.test(userId) || !name || name.length > 80 || !EMAIL_PATTERN.test(nextEmail) || nextEmail.length > 254) {
    return { status: 400, payload: { error: "Isi nama dan alamat email yang valid." } };
  }
  if (nextPassword && (nextPassword.length < 8 || nextPassword.length > 128)) {
    return { status: 400, payload: { error: "Kata sandi baru minimal 8 karakter." } };
  }

  const profileQuery = new URLSearchParams({ id: `eq.${userId}`, select: "id,email,name" });
  const [{ data: userLookup, error: lookupError }, currentProfileResponse] = await Promise.all([
    client.auth.admin.getUserById(userId),
    fetch(`${url}/rest/v1/profiles?${profileQuery}`, {
      headers: { apikey: secret, Authorization: `Bearer ${secret}` },
    }),
  ]);
  if (lookupError || !userLookup?.user) {
    return { status: 404, payload: { error: "Akun Supabase tidak ditemukan." } };
  }
  const targetUser = userLookup.user;
  const currentProfile = currentProfileResponse.ok ? (await currentProfileResponse.json())[0] : null;

  if (actorProfile.role === "admin" && actorProfile.id === userId) {
    return { status: 403, payload: { error: "Perubahan akun Admin harus diajukan melalui Pengaturan Admin dan disetujui Pemilik." } };
  }

  const users = await listAllAuthUsers(client);
  const conflict = users.some((user) => user.id !== userId && String(user.email || "").toLowerCase() === nextEmail);
  if (conflict) {
    return { status: 409, payload: { error: "Email tersebut sudah digunakan akun lain." } };
  }

  const nowIso = new Date().toISOString();
  const actorEmail = String(actorProfile.email || "admin").toLowerCase();
  const oldName = String(currentProfile?.name || targetUser.user_metadata?.name || "").trim();
  const oldEmail = String(currentProfile?.email || targetUser.email || "").trim().toLowerCase();
  const newLogs = [];
  if (name !== oldName) {
    newLogs.push(buildAccountLog({
      field: "nama",
      label: "Perubahan nama",
      oldValue: oldName || "-",
      newValue: name,
      actor: actorEmail,
      source: "Edit Admin",
      at: nowIso,
    }));
  }
  if (nextEmail !== oldEmail) {
    newLogs.push(buildAccountLog({
      field: "email",
      label: "Perubahan email",
      oldValue: oldEmail,
      newValue: nextEmail,
      actor: actorEmail,
      source: "Edit Admin",
      at: nowIso,
    }));
  }
  if (nextPassword) {
    newLogs.push(buildAccountLog({
      field: "password",
      label: "Perubahan kata sandi",
      detail: "Kata sandi diubah oleh Admin",
      actor: actorEmail,
      source: "Edit Admin",
      at: nowIso,
    }));
  }

  const authAttributes = {
    user_metadata: { ...(targetUser.user_metadata || {}), name },
    ...(newLogs.length ? {
      app_metadata: {
        ...(targetUser.app_metadata || {}),
        account_logs: appendAccountLogs(targetUser.app_metadata?.account_logs, newLogs),
      },
    } : {}),
    ...(nextEmail !== String(targetUser.email || "").toLowerCase() ? { email: nextEmail, email_confirm: true } : {}),
    ...(nextPassword ? { password: nextPassword } : {}),
  };
  const { error: authError } = await client.auth.admin.updateUserById(userId, authAttributes);
  if (authError) {
    return { status: 502, payload: { error: authError.message || "Perubahan akun belum dapat disimpan di Supabase Auth." } };
  }

  const patchQuery = new URLSearchParams({ id: `eq.${userId}` });
  const profileResponse = await fetch(`${url}/rest/v1/profiles?${patchQuery}`, {
    method: "PATCH",
    headers: {
      apikey: secret,
      Authorization: `Bearer ${secret}`,
      "Content-Type": "application/json",
      Prefer: "return=minimal",
    },
    body: JSON.stringify({ name, email: nextEmail, updated_at: nowIso }),
  });
  if (!profileResponse.ok) {
    return { status: 502, payload: { error: "Akun Auth diperbarui, tetapi profil belum tersinkron." } };
  }
  return { status: 200, payload: { ok: true, name, email: nextEmail } };
}

async function derivePinHash(pin, saltBytes, iterations = PIN_HASH_ITERATIONS) {
  const key = await globalThis.crypto.subtle.importKey(
    "raw",
    new TextEncoder().encode(pin),
    "PBKDF2",
    false,
    ["deriveBits"],
  );
  const bits = await globalThis.crypto.subtle.deriveBits(
    { name: "PBKDF2", salt: saltBytes, iterations, hash: "SHA-256" },
    key,
    256,
  );
  return toBase64(new Uint8Array(bits));
}

export async function createAdminPinRecord(pin) {
  if (!PIN_PATTERN.test(String(pin || ""))) {
    throw new Error("PIN admin harus terdiri dari 6 angka.");
  }
  const salt = globalThis.crypto.getRandomValues(new Uint8Array(16));
  return {
    salt: toBase64(salt),
    hash: await derivePinHash(String(pin), salt),
    iterations: PIN_HASH_ITERATIONS,
    updatedAt: new Date().toISOString(),
  };
}

function sameText(first, second) {
  if (first.length !== second.length) return false;
  let diff = 0;
  for (let index = 0; index < first.length; index += 1) diff |= first.charCodeAt(index) ^ second.charCodeAt(index);
  return diff === 0;
}

async function checkStoredAdminPin(user, pin) {
  const record = user?.app_metadata?.admin_pin_record;
  if (record?.salt && record?.hash) {
    const iterations = Number(record.iterations) || LEGACY_PIN_HASH_ITERATIONS;
    const actualHash = await derivePinHash(pin, fromBase64(record.salt), iterations);
    return sameText(actualHash, String(record.hash));
  }
  return sameText(pin, DEFAULT_ADMIN_PIN);
}

export async function verifyAdminPin({ client, actorUser, actorProfile, body, allowLegacyIterations = true }) {
  if (actorProfile.role !== "admin") {
    return { status: 403, payload: { error: "Hanya Admin yang dapat memverifikasi PIN admin." } };
  }
  const pin = String(body?.pin || "");
  if (!PIN_PATTERN.test(pin)) {
    return { status: 400, payload: { error: "PIN admin harus terdiri dari 6 angka." } };
  }
  const { data, error } = await client.auth.admin.getUserById(actorUser.id);
  if (error || !data?.user) {
    return { status: 404, payload: { error: "Akun Admin tidak ditemukan di Supabase." } };
  }
  const pinRecord = data.user.app_metadata?.admin_pin_record;
  const storedIterations = Number(pinRecord?.iterations) || LEGACY_PIN_HASH_ITERATIONS;
  if (!allowLegacyIterations && pinRecord?.salt && pinRecord?.hash && storedIterations > PIN_HASH_ITERATIONS) {
    return {
      status: 409,
      payload: { error: "PIN Admin memakai format lama. Masuk ke dashboard Admin dari aplikasi lokal, ubah PIN di Pengaturan Admin, lalu deploy ulang." },
    };
  }
  const valid = await checkStoredAdminPin(data.user, pin);
  if (!valid) {
    return { status: 401, payload: { error: "PIN admin tidak sesuai. Coba lagi." } };
  }
  return { status: 200, payload: { ok: true } };
}

export async function updateAdminPin({ client, url, secret, actorUser, actorProfile, body }) {
  if (actorProfile.role !== "admin") {
    return { status: 403, payload: { error: "Hanya Admin yang dapat mengubah PIN admin." } };
  }
  if (!(await hasActiveOwner({ client, url, secret }))) {
    return { status: 409, payload: { error: "Pengaturan Admin tersedia setelah akun Pemilik aktif dibuat." } };
  }
  const currentPin = String(body?.currentPin || "");
  const newPin = String(body?.newPin || "");
  if (!PIN_PATTERN.test(currentPin) || !PIN_PATTERN.test(newPin)) {
    return { status: 400, payload: { error: "PIN admin harus terdiri dari 6 angka." } };
  }
  if (currentPin === newPin) {
    return { status: 400, payload: { error: "Gunakan PIN baru yang berbeda dari PIN saat ini." } };
  }
  const { data, error } = await client.auth.admin.getUserById(actorUser.id);
  if (error || !data?.user) {
    return { status: 404, payload: { error: "Akun Admin tidak ditemukan di Supabase." } };
  }
  const valid = await checkStoredAdminPin(data.user, currentPin);
  if (!valid) {
    return { status: 400, payload: { error: "PIN admin saat ini tidak sesuai." } };
  }
  const nowIso = new Date().toISOString();
  const actorEmail = String(actorProfile.email || actorUser.email || "admin").toLowerCase();
  const salt = globalThis.crypto.getRandomValues(new Uint8Array(16));
  const hash = await derivePinHash(newPin, salt);
  const nextMetadata = {
    ...(data.user.app_metadata || {}),
    admin_pin_record: { salt: toBase64(salt), hash, iterations: PIN_HASH_ITERATIONS, updatedAt: nowIso },
    account_logs: appendAccountLogs(data.user.app_metadata?.account_logs, [
      buildAccountLog({
        field: "pin",
        label: "Perubahan PIN Admin",
        detail: "PIN Admin diperbarui",
        actor: actorEmail,
        source: "Pengaturan Admin",
        at: nowIso,
      }),
    ]),
  };
  const { error: updateError } = await client.auth.admin.updateUserById(actorUser.id, {
    app_metadata: nextMetadata,
  });
  if (updateError) {
    return { status: 502, payload: { error: updateError.message || "PIN admin belum dapat disimpan." } };
  }
  return { status: 200, payload: { ok: true } };
}

export async function updateOwnProfileName({ client, url, publishableKey, secret, actorUser, actorProfile, body }) {
  if (actorProfile.role === "admin") {
    return { status: 403, payload: { error: "Ajukan perubahan nama melalui Pengaturan Admin agar disetujui Pemilik." } };
  }
  const name = String(body?.name || "").trim();
  const currentPassword = String(body?.currentPassword || "");
  if (!name || name.length > 80) {
    return { status: 400, payload: { error: "Nama maksimal 80 karakter dan wajib diisi." } };
  }
  if (!currentPassword) {
    return { status: 400, payload: { error: "Kata sandi saat ini wajib diisi." } };
  }
  if (!actorUser?.email) {
    return { status: 400, payload: { error: "Email akun tidak ditemukan." } };
  }

  const passwordValid = await verifySupabasePassword({
    url,
    publishableKey,
    email: actorUser.email,
    password: currentPassword,
  });
  if (!passwordValid) {
    return { status: 400, payload: { error: "Kata sandi saat ini tidak sesuai." } };
  }

  const { data: userLookup, error: lookupError } = await client.auth.admin.getUserById(actorUser.id);
  if (lookupError || !userLookup?.user) {
    return { status: 404, payload: { error: "Akun Supabase tidak ditemukan." } };
  }
  const targetUser = userLookup.user;
  const oldName = String(actorProfile?.name || targetUser.user_metadata?.name || "").trim();
  const nowIso = new Date().toISOString();

  const authAttributes = {
    user_metadata: { ...(targetUser.user_metadata || {}), name },
    ...(name !== oldName ? {
      app_metadata: {
        ...(targetUser.app_metadata || {}),
        account_logs: appendAccountLogs(targetUser.app_metadata?.account_logs, [
          buildAccountLog({
            field: "nama",
            label: "Perubahan nama",
            oldValue: oldName || "-",
            newValue: name,
            actor: String(actorProfile.email || actorUser.email || "").toLowerCase(),
            source: "Pengaturan akun",
            at: nowIso,
          }),
        ]),
      },
    } : {}),
  };
  const { error: authError } = await client.auth.admin.updateUserById(actorUser.id, authAttributes);
  if (authError) {
    return { status: 502, payload: { error: authError.message || "Nama belum dapat diperbarui." } };
  }

  const patchQuery = new URLSearchParams({ id: `eq.${actorUser.id}` });
  const profileResponse = await fetch(`${url}/rest/v1/profiles?${patchQuery}`, {
    method: "PATCH",
    headers: {
      apikey: secret,
      Authorization: `Bearer ${secret}`,
      "Content-Type": "application/json",
      Prefer: "return=minimal",
    },
    body: JSON.stringify({ name, updated_at: nowIso }),
  });
  if (!profileResponse.ok) {
    return { status: 502, payload: { error: "Nama belum dapat disimpan di profil." } };
  }
  return { status: 200, payload: { ok: true, name } };
}

export async function recordPasswordRecoveryLog({ client, actorUser, actorProfile }) {
  const { data: userLookup, error: lookupError } = await client.auth.admin.getUserById(actorUser.id);
  if (lookupError || !userLookup?.user) {
    return { status: 404, payload: { error: "Akun Supabase tidak ditemukan." } };
  }
  const targetUser = userLookup.user;
  const nowIso = new Date().toISOString();
  const { error } = await client.auth.admin.updateUserById(actorUser.id, {
    app_metadata: {
      ...(targetUser.app_metadata || {}),
      account_logs: appendAccountLogs(targetUser.app_metadata?.account_logs, [
        buildAccountLog({
          field: "password",
          label: "Perubahan kata sandi",
          detail: "Kata sandi diatur ulang melalui pemulihan email",
          actor: String(actorProfile?.email || actorUser.email || "").toLowerCase(),
          source: "Lupa kata sandi",
          at: nowIso,
        }),
      ]),
    },
  });
  if (error) {
    return { status: 502, payload: { error: error.message || "Log pemulihan kata sandi belum tersimpan." } };
  }
  return { status: 200, payload: { ok: true } };
}

export async function recordAccountLogin({ client, actorUser }) {
  const { data: userLookup, error: lookupError } = await client.auth.admin.getUserById(actorUser.id);
  if (lookupError || !userLookup?.user) {
    return { status: 404, payload: { error: "Akun Supabase tidak ditemukan." } };
  }
  const targetUser = userLookup.user;
  const currentLogins = Array.isArray(targetUser.app_metadata?.login_history) ? targetUser.app_metadata.login_history : [];
  const nextLogin = { id: globalThis.crypto.randomUUID(), at: new Date().toISOString() };
  const { error } = await client.auth.admin.updateUserById(actorUser.id, {
    app_metadata: {
      ...(targetUser.app_metadata || {}),
      login_history: [nextLogin, ...currentLogins].slice(0, 100),
    },
  });
  if (error) {
    return { status: 502, payload: { error: error.message || "Log login belum tersimpan." } };
  }
  return { status: 200, payload: { ok: true } };
}

function resolveAccountIdentity(user, profiles) {
  const profile = profiles.get(user.id);
  const requestedRole = profile?.requested_role || user.user_metadata?.requested_role || "karyawan";
  const fallbackRole = ["pemilik", "admin", "karyawan"].includes(requestedRole) ? requestedRole : "karyawan";
  return {
    id: user.id,
    email: String(profile?.email || user.email || "").toLowerCase(),
    name: profile?.name || user.user_metadata?.name || user.email?.split("@")[0] || "Akun",
    role: profile?.role || fallbackRole,
    approved: profile?.approved || false,
    frozen: profile?.frozen || false,
    emailConfirmed: Boolean(user.email_confirmed_at || user.confirmed_at),
    lastSignInAt: user.last_sign_in_at || "",
    createdAt: profile?.created_at || user.created_at || "",
  };
}

function getUserLoginEntries(user) {
  const recorded = (Array.isArray(user.app_metadata?.login_history) ? user.app_metadata.login_history : [])
    .filter((entry) => entry && typeof entry === "object" && entry.at)
    .map((entry) => ({ id: entry.id || `${user.id}-login-${entry.at}`, at: entry.at, source: "Login" }));
  if (user.last_sign_in_at) {
    const lastMs = Date.parse(user.last_sign_in_at);
    const hasNearby = Number.isFinite(lastMs) && recorded.some((entry) => Math.abs(Date.parse(entry.at) - lastMs) < 60000);
    if (!hasNearby) {
      recorded.push({ id: `auth-login-${user.id}-${user.last_sign_in_at}`, at: user.last_sign_in_at, source: "Login" });
    }
  }
  return recorded.sort((a, b) => String(b.at || "").localeCompare(String(a.at || "")));
}

export async function listAccountLogs({ client, url, secret, actorProfile }) {
  if (actorProfile.role !== "admin") {
    return { status: 403, payload: { error: "Hanya Admin yang dapat melihat log akun." } };
  }
  const [users, profilesResponse] = await Promise.all([
    listAllAuthUsers(client),
    fetch(`${url}/rest/v1/profiles?select=id,email,name,role,requested_role,approved,frozen,created_at`, {
      headers: { apikey: secret, Authorization: `Bearer ${secret}` },
    }),
  ]);
  if (!profilesResponse.ok) {
    throw new Error("Profil akun Supabase belum dapat dimuat.");
  }
  const profiles = new Map((await profilesResponse.json()).map((profile) => [profile.id, profile]));

  const accounts = users.map((user) => {
    const identity = resolveAccountIdentity(user, profiles);
    const loginEntries = getUserLoginEntries(user);
    return {
      ...identity,
      loginCount: loginEntries.length,
      lastSignInAt: loginEntries[0]?.at || identity.lastSignInAt,
    };
  }).sort((a, b) => {
    if (!a.lastSignInAt && !b.lastSignInAt) return a.name.localeCompare(b.name, "id");
    if (!a.lastSignInAt) return 1;
    if (!b.lastSignInAt) return -1;
    return b.lastSignInAt.localeCompare(a.lastSignInAt);
  });

  const logs = users.flatMap((user) => {
    const identity = resolveAccountIdentity(user, profiles);
    const changeEntries = (Array.isArray(user.app_metadata?.account_logs) ? user.app_metadata.account_logs : [])
      .filter((entry) => entry && typeof entry === "object" && entry.field)
      .map((entry) => ({
        id: entry.id || `${user.id}-${entry.at || ""}-${entry.field}`,
        userId: user.id,
        name: identity.name,
        email: identity.email,
        role: identity.role,
        field: entry.field,
        label: entry.label || "Perubahan akun",
        oldValue: entry.oldValue || "",
        newValue: entry.newValue || "",
        detail: entry.detail || "",
        actor: entry.actor || "",
        source: entry.source || "",
        at: entry.at || "",
      }));
    const loginEntries = getUserLoginEntries(user).map((entry) => ({
      id: entry.id,
      userId: user.id,
      name: identity.name,
      email: identity.email,
      role: identity.role,
      field: "login",
      label: "Login",
      oldValue: "",
      newValue: "",
      detail: "Berhasil masuk ke aplikasi",
      actor: identity.email,
      source: entry.source,
      at: entry.at,
    }));
    return [...changeEntries, ...loginEntries];
  }).sort((a, b) => String(b.at || "").localeCompare(String(a.at || "")));

  return { status: 200, payload: { accounts, logs } };
}
