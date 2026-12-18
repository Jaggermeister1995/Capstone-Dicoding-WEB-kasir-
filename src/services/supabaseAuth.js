import { supabase } from "../lib/supabaseClient.js";
import { resumeSessionErrorReporting } from "./serviceErrors.js";

const PROFILE_FIELDS = "id,email,name,role,requested_role,approved,frozen,approved_by_admin,approved_by_owner,created_at";

function pendingApprovers(profile) {
  const role = profile.requested_role || "karyawan";
  if (role === "admin") return profile.approved_by_owner ? [] : ["Pemilik"];
  if (role === "pemilik") return profile.approved_by_owner ? [] : ["Pemilik lain"];
  return [!profile.approved_by_admin && "Admin", !profile.approved_by_owner && "Pemilik"].filter(Boolean);
}

export function routeForRole(role) {
  if (role === "pemilik") return "pemilik";
  if (role === "admin") return "admin";
  return "karyawan";
}

export async function getProfile(userId) {
  const { data, error } = await supabase
    .from("profiles")
    .select(PROFILE_FIELDS)
    .eq("id", userId)
    .maybeSingle();
  if (error) throw new Error(`Profil akun belum dapat dimuat: ${error.message}`);
  return data;
}

export async function getCurrentAuthProfile() {
  const { data: { session }, error } = await supabase.auth.getSession();
  if (error) throw error;
  if (!session?.user) return null;
  return { user: session.user, profile: await getProfile(session.user.id) };
}

export async function signInWithProfile(email, password) {
  resumeSessionErrorReporting();
  const { data, error } = await supabase.auth.signInWithPassword({
    email: email.trim().toLowerCase(),
    password,
  });
  if (error) throw new Error(error.message);

  try {
    const profile = await getProfile(data.user.id);
    if (!profile) throw new Error("Profil akun belum tersedia. Hubungi Pemilik untuk memeriksa konfigurasi akun.");
    if (profile.frozen) throw new Error("Akun sedang dibekukan. Hubungi Pemilik atau Admin.");
    if (!profile.approved) {
      const approvers = pendingApprovers(profile);
      throw new Error(`Akun belum disetujui${approvers.length ? ` oleh ${approvers.join(" dan ")}` : ""}.`);
    }
    if (data.session?.access_token) {
      await fetch("/api/v1/accounts/logs/login", {
        method: "POST",
        headers: { Authorization: `Bearer ${data.session.access_token}` },
      }).catch(() => {});
    }
    return { user: data.user, profile };
  } catch (profileError) {
    await supabase.auth.signOut();
    throw profileError;
  }
}

export async function getAuthSignupStatus(requestedRole) {
  const { data: statusRows, error: statusError } = await supabase.rpc("auth_signup_status", {
    requested_role: requestedRole || "karyawan",
  });
  if (statusError) throw new Error(`Status pendaftaran belum dapat diperiksa: ${statusError.message}`);
  const signupStatus = Array.isArray(statusRows) ? statusRows[0] : statusRows;
  if (!signupStatus?.allowed) {
    throw new Error(signupStatus?.message || "Pendaftaran akun belum dapat dilakukan.");
  }
  return signupStatus;
}

export async function signUpWithProfile({ email, password, name, requestedRole }) {
  const normalizedEmail = email.trim().toLowerCase();
  const signupStatus = await getAuthSignupStatus(requestedRole);

  const cancelToken = Array.from(crypto.getRandomValues(new Uint8Array(32)), (byte) => byte.toString(16).padStart(2, "0")).join("");
  const { data, error } = await supabase.auth.signUp({
    email: normalizedEmail,
    password,
    options: {
      emailRedirectTo: window.location.origin,
      data: {
        name: name.trim(),
        requested_role: requestedRole || "karyawan",
        bootstrap_owner: signupStatus.bootstrap_owner === true,
        pending_signup_cancel_token: cancelToken,
      },
    },
  });
  if (error) throw new Error(error.message);
  if (data.session) {
    await supabase.auth.updateUser({ data: { pending_signup_cancel_token: null } });
    await supabase.auth.signOut();
  }
  return {
    user: data.user,
    emailConfirmationRequired: !data.session,
    bootstrapOwner: signupStatus.bootstrap_owner === true,
    cancelToken,
  };
}

export async function cancelPendingSignup(userId, cancelToken) {
  const response = await fetch("/api/v1/auth/pending-signup/cancel", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ userId, cancelToken }),
  });
  const result = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(result.error || "Pendaftaran tertunda belum dapat dibatalkan.");
}

export async function verifySignupOtp(email, token, { name, password, requestedRole } = {}) {
  const { data, error } = await supabase.auth.verifyOtp({
    email: email.trim().toLowerCase(),
    token: token.trim(),
    type: "email",
  });
  if (error) throw new Error(error.message);

  const updates = {};
  if (name?.trim()) updates.data = {
    name: name.trim(),
    ...(requestedRole ? { requested_role: requestedRole } : {}),
    pending_signup_cancel_token: null,
  };
  if (password?.length >= 8) updates.password = password;
  if (Object.keys(updates).length) {
    const { error: updateError } = await supabase.auth.updateUser(updates);
    if (updateError) throw new Error(`Detail akun belum dapat diperbarui: ${updateError.message}`);
  }
  if (name?.trim()) {
    const { error: profileError } = await supabase.from("profiles").update({ name: name.trim() }).eq("id", data.user.id);
    if (profileError) throw new Error(`Profil akun belum dapat diperbarui: ${profileError.message}`);
  }
  await supabase.auth.signOut();
  return data.user;
}

export async function resendSignupOtp(email) {
  const { error } = await supabase.auth.resend({
    type: "signup",
    email: email.trim().toLowerCase(),
    options: { emailRedirectTo: window.location.origin },
  });
  if (error) throw new Error(error.message);
}

export async function sendPasswordReset(email) {
  const { error } = await supabase.auth.resetPasswordForEmail(email.trim().toLowerCase());
  if (error) throw new Error(error.message);
}

export async function setRecoveredPassword(password) {
  const { error } = await supabase.auth.updateUser({ password });
  if (error) throw new Error(error.message);
  await apiRequest("accounts/logs/password-recovery", { method: "POST" }).catch(() => {});
  await supabase.auth.signOut();
}

async function apiRequest(path, { method = "GET", body, fallbackError, authError } = {}) {
  const { data: { session }, error: sessionError } = await supabase.auth.getSession();
  if (sessionError) throw new Error(sessionError.message);
  if (!session?.access_token) throw new Error(authError || "Sesi Supabase Auth berakhir. Silakan masuk kembali.");

  const response = await fetch(`/api/v1/${path}`, {
    method,
    headers: {
      Authorization: `Bearer ${session.access_token}`,
      ...(body !== undefined ? { "Content-Type": "application/json" } : {}),
    },
    ...(body !== undefined ? { body: JSON.stringify(body) } : {}),
  });
  const result = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(result.error || fallbackError || "Permintaan belum dapat diproses.");
  return result;
}

export async function updateOwnProfileName({ name, currentPassword }) {
  return apiRequest("accounts/profile-name", {
    method: "POST",
    body: { name: name.trim(), currentPassword },
    authError: "Sesi akun berakhir. Masuk kembali untuk mengganti nama.",
    fallbackError: "Nama belum dapat diperbarui.",
  });
}

export async function listAuthProfiles() {
  return apiRequest("accounts/list", {
    authError: "Sesi Supabase Auth diperlukan untuk melihat akun.",
    fallbackError: "Daftar akun belum dapat dimuat.",
  });
}

export async function createAuthAccount({ email, name, requestedRole, password, pin }) {
  return apiRequest("accounts/create", {
    method: "POST",
    body: { email: email.trim().toLowerCase(), name: name.trim(), requestedRole, password, ...(requestedRole === "admin" ? { pin } : {}) },
    authError: "Sesi Admin berakhir. Masuk kembali untuk membuat akun.",
    fallbackError: "Akun belum dapat dibuat.",
  });
}

export async function reviewNewAdminAccount({ userId, decision }) {
  return apiRequest("accounts/admin-approval", {
    method: "POST",
    body: { userId, decision },
    authError: "Sesi Pemilik berakhir. Masuk kembali untuk memeriksa akun Admin.",
    fallbackError: "Persetujuan akun Admin belum dapat diproses.",
  });
}

export async function manageAuthAccount({ userId, action }) {
  return apiRequest("accounts/manage", {
    method: "POST",
    body: { userId, action },
    authError: "Sesi Admin berakhir. Masuk kembali untuk mengelola akun.",
    fallbackError: "Perubahan akun belum tersimpan.",
  });
}

export async function updateAuthAccount({ userId, name, email, password }) {
  return apiRequest("accounts/update", {
    method: "POST",
    body: {
      userId,
      name: name.trim(),
      email: email.trim().toLowerCase(),
      ...(password ? { password } : {}),
    },
    authError: "Sesi Admin berakhir. Masuk kembali untuk mengubah akun.",
    fallbackError: "Perubahan akun belum dapat disimpan.",
  });
}

export async function listCredentialChangeRequests() {
  return apiRequest("accounts/change-requests", {
    authError: "Sesi Supabase Auth diperlukan untuk memeriksa permintaan akun.",
    fallbackError: "Daftar permintaan perubahan akun belum dapat dimuat.",
  });
}

export async function submitCredentialChangeRequest({ type, currentPassword, newEmail, newPassword, newName }) {
  return apiRequest("accounts/change-requests", {
    method: "POST",
    body: type === "email"
      ? { type, currentPassword, newEmail: newEmail.trim().toLowerCase() }
      : type === "name"
        ? { type, currentPassword, newName: String(newName || "").trim() }
        : { type, currentPassword, newPassword },
    authError: "Sesi akun berakhir. Masuk kembali untuk mengirim permintaan.",
    fallbackError: "Permintaan perubahan akun belum dapat dikirim.",
  });
}

export async function reviewCredentialChangeRequest({ requestId, decision }) {
  return apiRequest("accounts/change-requests/review", {
    method: "POST",
    body: { requestId, decision },
    authError: "Sesi Admin berakhir. Masuk kembali untuk memverifikasi permintaan.",
    fallbackError: "Verifikasi permintaan belum tersimpan.",
  });
}

export async function verifyAdminPin(pin) {
  return apiRequest("accounts/pin/verify", {
    method: "POST",
    body: { pin },
    authError: "Sesi Admin berakhir. Masuk kembali untuk membuka halaman Admin.",
    fallbackError: "PIN admin belum dapat diverifikasi.",
  });
}

export async function updateAdminPin({ currentPin, newPin }) {
  return apiRequest("accounts/pin/update", {
    method: "POST",
    body: { currentPin, newPin },
    authError: "Sesi Admin berakhir. Masuk kembali untuk mengubah PIN admin.",
    fallbackError: "PIN admin belum dapat diperbarui.",
  });
}

export async function listAccountLogs() {
  return apiRequest("accounts/logs", {
    authError: "Sesi Admin berakhir. Masuk kembali untuk melihat log akun.",
    fallbackError: "Log akun belum dapat dimuat.",
  });
}

export async function signOut() {
  const { error } = await supabase.auth.signOut();
  if (error) throw new Error(error.message);
}
