const settingsEmailRe = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const SETTINGS_REQUEST_KEY = "webkasir_account_change_requests";

function settingsReadUsers() {
  try { return JSON.parse(localStorage.getItem("webkasir_users") || "{}"); } catch (e) { return {}; }
}

function settingsReadSession() {
  try { return JSON.parse(localStorage.getItem("webkasir_session") || "{}"); } catch (e) { return {}; }
}

function settingsReadRequests() {
  try {
    const requests = JSON.parse(localStorage.getItem(SETTINGS_REQUEST_KEY) || "[]");
    return Array.isArray(requests) ? requests : [];
  } catch (e) { return []; }
}

function settingsShowError(id, message) {
  const element = document.getElementById(id);
  if (!element) return;
  element.textContent = message;
  element.classList.toggle("show", Boolean(message));
}

function settingsCurrentAccount(users, email) {
  const normalizedEmail = String(email || "").toLowerCase();
  const isDemo = !users[normalizedEmail] && Boolean(window.WebKasirAuth.demoUsers[normalizedEmail]);
  return { user: users[normalizedEmail] || window.WebKasirAuth.demoUsers[normalizedEmail], isDemo, email: normalizedEmail };
}

function settingsRequestId() {
  return window.crypto?.randomUUID ? window.crypto.randomUUID() : `${Date.now()}-${Math.random().toString(36).slice(2)}`;
}

function settingsRequestStatus(type, email) {
  const target = document.getElementById(type === "email" ? "emailRequestStatus" : "passwordRequestStatus");
  if (!target) return;
  const request = settingsReadRequests().filter((item) => item.email === email && item.type === type).sort((a, b) => (b.requestedAt || "").localeCompare(a.requestedAt || ""))[0];
  if (!request) { target.textContent = ""; return; }
  const message = request.status === "pending"
    ? "Menunggu persetujuan Admin. Perubahan belum diterapkan."
    : request.status === "approved"
      ? type === "email" ? `Disetujui Admin. Silakan masuk lagi dengan email ${request.newEmail}.` : "Disetujui Admin. Kata sandi baru sudah aktif."
      : request.status === "rejected"
        ? `Permintaan ditolak Admin${request.reviewNote ? `: ${request.reviewNote}` : "."}`
        : "";
  target.textContent = message;
  target.classList.toggle("is-pending", request.status === "pending");
  target.classList.toggle("is-rejected", request.status === "rejected");
  target.classList.toggle("is-approved", request.status === "approved");
}

function closeAccountActionModal(modal) {
  if (!modal) return;
  modal.classList.remove("is-open");
  modal.setAttribute("aria-hidden", "true");
  document.body.classList.remove("account-action-open");
  const form = modal.querySelector("form");
  if (form) form.reset();
  modal.querySelectorAll(".account-settings-error").forEach((error) => { error.textContent = ""; error.classList.remove("show"); });
}

function showAccountNotice() {
  const modal = document.getElementById("accountNoticeModal");
  if (!modal) return;
  modal.classList.add("is-open");
  modal.setAttribute("aria-hidden", "false");
  document.body.classList.add("account-notice-open");
  document.getElementById("accountNoticeOk")?.focus();
}

function closeAccountNotice() {
  const modal = document.getElementById("accountNoticeModal");
  if (!modal) return;
  modal.classList.remove("is-open");
  modal.setAttribute("aria-hidden", "true");
  document.body.classList.remove("account-notice-open");
}

document.getElementById("accountNoticeOk")?.addEventListener("click", closeAccountNotice);

document.querySelectorAll(".account-settings").forEach((settingsView) => {
  settingsView.addEventListener("click", (event) => {
    const openButton = event.target.closest("[data-open-account-action]");
    if (openButton) {
      const modalId = { password: "changePasswordModal", email: "changeEmailModal", name: "changeNameModal" }[openButton.dataset.openAccountAction];
      const modal = document.getElementById(modalId);
      if (modalId === "changeNameModal") document.getElementById("settingsNewName").value = settingsReadSession().name || "";
      modal.classList.add("is-open");
      modal.setAttribute("aria-hidden", "false");
      document.body.classList.add("account-action-open");
      modal.querySelector("input")?.focus();
      return;
    }
    const closeButton = event.target.closest("[data-close-account-action]");
    if (closeButton) closeAccountActionModal(closeButton.closest(".account-action-modal"));
  });
});

document.addEventListener("keydown", (event) => {
  if (event.key !== "Escape") return;
  const openModal = document.querySelector(".account-action-modal.is-open");
  if (!openModal) return;
  event.preventDefault();
  event.stopImmediatePropagation();
  closeAccountActionModal(openModal);
}, true);

const settingsEmailSession = settingsReadSession();
const settingsCurrentEmail = document.getElementById("settingsCurrentEmail");
if (settingsCurrentEmail) settingsCurrentEmail.textContent = settingsEmailSession.email || "Email belum tersedia";
settingsRequestStatus("email", String(settingsEmailSession.email || "").toLowerCase());
settingsRequestStatus("password", String(settingsEmailSession.email || "").toLowerCase());

document.getElementById("changePasswordForm").addEventListener("submit", async (event) => {
  event.preventDefault();
  const errorId = "passwordSettingsError";
  const session = settingsReadSession();
  const email = String(session.email || "").toLowerCase();
  if (!["pemilik", "karyawan"].includes(session.role)) return settingsShowError(errorId, "Hanya akun pemilik atau karyawan yang dapat mengajukan perubahan.");
  const users = settingsReadUsers();
  const { user, isDemo } = settingsCurrentAccount(users, email);
  const current = document.getElementById("settingsCurrentPassword").value;
  const next = document.getElementById("settingsNewPassword").value;
  const confirmPassword = document.getElementById("settingsConfirmPassword").value;
  let matches = false;
  try { matches = Boolean(user && await window.WebKasirAuth.verifyPassword(current, user, isDemo)); }
  catch (error) { return settingsShowError(errorId, error.message || "Kata sandi tidak dapat diverifikasi."); }
  if (!matches) return settingsShowError(errorId, "Kata sandi saat ini tidak sesuai.");
  if (next.length < 6) return settingsShowError(errorId, "Kata sandi baru minimal 6 karakter.");
  if (next !== confirmPassword) return settingsShowError(errorId, "Ulangi kata sandi baru dengan benar.");

  const requests = settingsReadRequests();
  if (requests.some((request) => request.email === email && request.type === "password" && request.status === "pending")) return settingsShowError(errorId, "Permintaan perubahan kata sandi Anda masih menunggu persetujuan Admin.");
  try {
    const newPasswordRecord = await window.WebKasirAuth.createPasswordRecord(next);
    requests.push({ id: settingsRequestId(), type: "password", email, name: session.name || user.name || email, role: session.role, newPasswordRecord, requestedAt: new Date().toISOString(), status: "pending" });
    localStorage.setItem(SETTINGS_REQUEST_KEY, JSON.stringify(requests));
    event.target.reset();
    settingsShowError(errorId, "");
    closeAccountActionModal(document.getElementById("changePasswordModal"));
    settingsRequestStatus("password", email);
    showAccountNotice();
  } catch (error) {
    settingsShowError(errorId, error.message || "Permintaan belum dapat dikirim.");
  }
});

document.getElementById("changeEmailForm").addEventListener("submit", async (event) => {
  event.preventDefault();
  const errorId = "emailSettingsError";
  const session = settingsReadSession();
  const oldEmail = String(session.email || "").toLowerCase();
  if (!["pemilik", "karyawan"].includes(session.role)) return settingsShowError(errorId, "Hanya akun pemilik atau karyawan yang dapat mengajukan perubahan.");
  const users = settingsReadUsers();
  const { user, isDemo } = settingsCurrentAccount(users, oldEmail);
  const currentPassword = document.getElementById("emailCurrentPassword").value;
  const newEmail = document.getElementById("settingsNewEmail").value.trim().toLowerCase();
  let matches = false;
  try { matches = Boolean(user && await window.WebKasirAuth.verifyPassword(currentPassword, user, isDemo)); }
  catch (error) { return settingsShowError(errorId, error.message || "Kata sandi tidak dapat diverifikasi."); }
  if (!matches) return settingsShowError(errorId, "Kata sandi saat ini tidak sesuai.");
  if (!settingsEmailRe.test(newEmail)) return settingsShowError(errorId, "Masukkan email baru yang valid.");
  if (newEmail === oldEmail) return settingsShowError(errorId, "Gunakan email yang berbeda dari email saat ini.");
  if ((users[newEmail] && !users[newEmail].deleted) || window.WebKasirAuth.demoUsers[newEmail]) return settingsShowError(errorId, "Email tersebut sudah digunakan akun lain.");

  const requests = settingsReadRequests();
  if (requests.some((request) => request.email === oldEmail && request.type === "email" && request.status === "pending")) return settingsShowError(errorId, "Permintaan perubahan email Anda masih menunggu persetujuan Admin.");
  try {
    const migrationPasswordRecord = !user.passwordHash ? await window.WebKasirAuth.createPasswordRecord(currentPassword) : null;
    requests.push({ id: settingsRequestId(), type: "email", email: oldEmail, newEmail, name: session.name || user.name || oldEmail, role: session.role, migrationPasswordRecord, requestedAt: new Date().toISOString(), status: "pending" });
    localStorage.setItem(SETTINGS_REQUEST_KEY, JSON.stringify(requests));
    event.target.reset();
    settingsShowError(errorId, "");
    closeAccountActionModal(document.getElementById("changeEmailModal"));
    settingsRequestStatus("email", oldEmail);
    showAccountNotice();
  } catch (error) {
    settingsShowError(errorId, error.message || "Permintaan belum dapat dikirim.");
  }
});

document.getElementById("changeNameForm").addEventListener("submit", async (event) => {
  event.preventDefault();
  const errorId = "nameSettingsError";
  const session = settingsReadSession();
  const email = String(session.email || "").toLowerCase();
  if (!["pemilik", "karyawan"].includes(session.role)) return settingsShowError(errorId, "Hanya akun pemilik atau karyawan yang dapat mengganti nama.");
  const users = settingsReadUsers();
  const { user, isDemo } = settingsCurrentAccount(users, email);
  const name = document.getElementById("settingsNewName").value.trim();
  const currentPassword = document.getElementById("nameCurrentPassword").value;
  if (!name) return settingsShowError(errorId, "Nama baru wajib diisi.");
  if (name.length > 80) return settingsShowError(errorId, "Nama maksimal 80 karakter.");
  let matches = false;
  try { matches = Boolean(user && await window.WebKasirAuth.verifyPassword(currentPassword, user, isDemo)); }
  catch (error) { return settingsShowError(errorId, error.message || "Kata sandi tidak dapat diverifikasi."); }
  if (!matches) return settingsShowError(errorId, "Kata sandi saat ini tidak sesuai.");
  try {
    const updated = { ...user, name };
    if (name !== String(user.name || "")) window.WebKasirAuth.addNameHistory(updated, user.name || "—", name, "Nama diubah oleh pengguna");
    if (!updated.passwordHash && updated.defaultPassword) {
      Object.assign(updated, await window.WebKasirAuth.createPasswordRecord(currentPassword));
      window.WebKasirAuth.addPasswordHistory(updated, "Akun demo dimigrasikan");
      delete updated.defaultPassword;
    }
    users[email] = updated;
    localStorage.setItem("webkasir_users", JSON.stringify(users));
    const nextSession = { ...session, name };
    localStorage.setItem("webkasir_session", JSON.stringify(nextSession));
    const nameElement = document.getElementById("userName");
    const avatarElement = document.getElementById("userAvatar");
    const initials = name.trim().split(/\s+/).map((part) => part[0]).join("").slice(0, 2).toUpperCase();
    if (nameElement) nameElement.textContent = name;
    if (avatarElement) avatarElement.textContent = initials;
    event.target.reset();
    settingsShowError(errorId, "");
    closeAccountActionModal(document.getElementById("changeNameModal"));
    showToast("Nama akun berhasil diperbarui.");
  } catch (error) {
    settingsShowError(errorId, error.message || "Nama belum dapat diperbarui.");
  }
});

window.addEventListener("storage", (event) => {
  if (event.key === SETTINGS_REQUEST_KEY) {
    const email = String(settingsReadSession().email || "").toLowerCase();
    settingsRequestStatus("email", email);
    settingsRequestStatus("password", email);
  }
});
