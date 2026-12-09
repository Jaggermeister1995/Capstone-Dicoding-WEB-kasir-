import { supabase } from "../lib/supabaseClient.js";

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
  await supabase.auth.signOut();
}

export async function changeAuthenticatedPassword(currentPassword, nextPassword) {
  const { data: { user }, error: sessionError } = await supabase.auth.getUser();
  if (sessionError) throw new Error(sessionError.message);
  if (!user?.email) throw new Error("Sesi akun berakhir. Masuk kembali untuk mengganti kata sandi.");
  const { error: verifyError } = await supabase.auth.signInWithPassword({ email: user.email, password: currentPassword });
  if (verifyError) throw new Error("Kata sandi saat ini tidak sesuai.");
  const { error } = await supabase.auth.updateUser({ password: nextPassword });
  if (error) throw new Error(error.message);
}

export async function verifyAuthenticatedPassword(password) {
  const { data: { user }, error } = await supabase.auth.getUser();
  if (error) throw new Error(error.message);
  if (!user?.email) throw new Error("Sesi akun berakhir. Masuk kembali untuk melanjutkan.");
  const { error: verifyError } = await supabase.auth.signInWithPassword({ email: user.email, password });
  if (verifyError) throw new Error("Kata sandi saat ini tidak sesuai.");
}

export async function changeAuthenticatedEmail(currentPassword, nextEmail) {
  const { data: { user }, error: sessionError } = await supabase.auth.getUser();
  if (sessionError) throw new Error(sessionError.message);
  if (!user?.email) throw new Error("Sesi akun berakhir. Masuk kembali untuk mengganti email.");
  const { error: verifyError } = await supabase.auth.signInWithPassword({ email: user.email, password: currentPassword });
  if (verifyError) throw new Error("Kata sandi saat ini tidak sesuai.");
  const { error } = await supabase.auth.updateUser({ email: nextEmail.trim().toLowerCase() });
  if (error) throw new Error(error.message);
}

export async function changeProfileName(userId, name) {
  const { error } = await supabase.from("profiles").update({ name: name.trim() }).eq("id", userId);
  if (error) throw new Error(`Nama belum dapat diperbarui: ${error.message}`);
}

export async function reviewAuthAccount(userId) {
  const { error } = await supabase.rpc("review_auth_account", {
    target_user_id: userId,
  });
  if (error) throw new Error(error.message);
}

export async function listAuthProfiles() {
  const { data: { session }, error: sessionError } = await supabase.auth.getSession();
  if (sessionError) throw new Error(sessionError.message);
  if (!session?.access_token) throw new Error("Sesi Supabase Auth diperlukan untuk melihat akun.");
  const response = await fetch("/api/v1/accounts/list", {
    headers: { Authorization: `Bearer ${session.access_token}` },
  });
  const result = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(result.error || "Daftar akun belum dapat dimuat.");
  return result;
}

export async function createAuthAccount({ email, name, requestedRole, password }) {
  const { data: { session }, error: sessionError } = await supabase.auth.getSession();
  if (sessionError) throw new Error(sessionError.message);
  if (!session?.access_token) throw new Error("Sesi Admin berakhir. Masuk kembali untuk membuat akun.");

  const response = await fetch("/api/v1/accounts/create", {
    method: "POST",
    headers: { "Content-Type": "application/json", Authorization: `Bearer ${session.access_token}` },
    body: JSON.stringify({ email: email.trim().toLowerCase(), name: name.trim(), requestedRole, password }),
  });
  const result = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(result.error || "Akun belum dapat dibuat.");
  return result;
}

export async function manageAuthAccount({ userId, action }) {
  const { data: { session }, error: sessionError } = await supabase.auth.getSession();
  if (sessionError) throw new Error(sessionError.message);
  if (!session?.access_token) throw new Error("Sesi Admin berakhir. Masuk kembali untuk mengelola akun.");

  const response = await fetch("/api/v1/accounts/manage", {
    method: "POST",
    headers: { "Content-Type": "application/json", Authorization: `Bearer ${session.access_token}` },
    body: JSON.stringify({ userId, action }),
  });
  const result = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(result.error || "Perubahan akun belum tersimpan.");
  return result;
}

export async function signOut() {
  const { error } = await supabase.auth.signOut();
  if (error) throw new Error(error.message);
}
