const ADMIN_DEMO_USERS = window.WebKasirAuth.demoUsers;

let adminSession = {};
try { adminSession = JSON.parse(localStorage.getItem("webkasir_session") || "{}"); } catch (e) {}
const adminLoadedAccount = resolveAdminAccount(adminSession.email);
if (adminSession.role !== "admin" || !adminLoadedAccount || adminLoadedAccount.user.role !== "admin" || adminLoadedAccount.user.approved === false || adminLoadedAccount.user.frozen === true) {
  document.querySelector(".admin-page").hidden = true;
  window.location.replace("index.html");
} else if (adminSession.email !== adminLoadedAccount.email || adminSession.name !== adminLoadedAccount.user.name) {
  adminSession = { ...adminSession, email: adminLoadedAccount.email, name: adminLoadedAccount.user.name || adminSession.name };
  localStorage.setItem("webkasir_session", JSON.stringify(adminSession));
}

const adminPinForm = document.getElementById("adminPinForm");
adminPinForm.addEventListener("submit", async (event) => {
  event.preventDefault();
  const pinInput = document.getElementById("adminPinInput");
  const pinError = document.getElementById("adminPinError");
  const email = String(adminSession.email || "").toLowerCase();
  const users = readAdminUsers();
  const resolved = resolveAdminAccount(email);
  const isDemo = Boolean(resolved && !users[resolved.email] && ADMIN_DEMO_USERS[resolved.email]);
  const account = resolved?.user;
  let pinMatches = false;
  try { pinMatches = await window.WebKasirAuth.verifyPin(pinInput.value, account, isDemo); }
  catch (error) { pinError.textContent = error.message || "PIN admin tidak dapat diverifikasi."; return; }
  if (!pinMatches) {
    pinError.textContent = "PIN admin tidak sesuai. Coba lagi.";
    pinInput.value = "";
    pinInput.focus();
    return;
  }
  document.body.classList.remove("admin-pin-locked");
  document.getElementById("adminPinGate").remove();
});
document.getElementById("adminForgotPinButton").addEventListener("click", () => requestAdminRecovery("pin"));
function readAdminUsers() {
  try {
    const users = JSON.parse(localStorage.getItem("webkasir_users") || "{}");
    return users && typeof users === "object" ? users : {};
  } catch (e) { return {}; }
}

function safeAdminText(value) {
  return String(value ?? "").replace(/[&<>"']/g, (character) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[character]);
}

function adminHistoryMarkup(user, currentEmail) {
  const emailHistory = Array.isArray(user.emailHistory) ? user.emailHistory : [];
  const nameHistory = Array.isArray(user.nameHistory) ? user.nameHistory : [];
  const passwordHistory = Array.isArray(user.passwordHistory) ? user.passwordHistory : [];
  const pinHistory = Array.isArray(user.adminPinHistory) ? user.adminPinHistory : [];
  const emails = emailHistory.length ? emailHistory : [{ email: currentEmail, action: "Email saat ini", date: "" }];
  const emailItems = emails.map((entry) => `<li><b>${safeAdminText(entry.email)}</b><small>${safeAdminText(entry.action || "Email")}${entry.date ? ` · ${new Date(entry.date).toLocaleString("id-ID")}` : ""}</small></li>`).join("");
  const nameItems = nameHistory.length ? nameHistory.slice().reverse().map((entry) => `<li><b>${safeAdminText(entry.oldName || "—")} → ${safeAdminText(entry.newName || "—")}</b><small>${safeAdminText(entry.action || "Nama diubah")}${entry.date ? ` · ${new Date(entry.date).toLocaleString("id-ID")}` : ""}</small></li>`).join("") : `<li><small>Belum ada riwayat perubahan nama.</small></li>`;
  const passwordItems = passwordHistory.length ? passwordHistory.slice().reverse().map((entry) => `<li><b>${safeAdminText(entry.action || "Perubahan kata sandi")}</b><small>${entry.date ? new Date(entry.date).toLocaleString("id-ID") : "Waktu tidak tersedia"}</small></li>`).join("") : `<li><small>Belum ada riwayat perubahan.</small></li>`;
  const pinItems = pinHistory.length ? pinHistory.slice().reverse().map((entry) => `<li><b>${safeAdminText(entry.action || "Perubahan PIN Admin")}</b><small>${entry.date ? new Date(entry.date).toLocaleString("id-ID") : "Waktu tidak tersedia"}</small></li>`).join("") : `<li><small>Belum ada riwayat perubahan PIN.</small></li>`;
  const adminPinHistory = user.role === "admin" ? `<details><summary>Riwayat PIN Admin</summary><div><p class="admin-history-note">PIN tidak ditampilkan; hanya perubahan yang dicatat.</p><ul>${pinItems}</ul></div></details>` : "";
  return `<div class="admin-account-history"><b>Email yang pernah digunakan</b><ul>${emailItems}</ul><details><summary>Riwayat perubahan nama</summary><div><ul>${nameItems}</ul></div></details><details><summary>Riwayat kata sandi</summary><div><p class="admin-history-note">Kata sandi asli tidak disimpan atau ditampilkan; hanya perubahan yang dicatat.</p><ul>${passwordItems}</ul></div></details>${adminPinHistory}</div>`;
}

function openAdminEdit(email) {
  const account = getAdminAccounts().find((item) => item.email.toLowerCase() === String(email).toLowerCase());
  if (!account) return;
  const modal = document.getElementById("adminEditModal");
  const roleLabels = { pemilik: "Pemilik", karyawan: "Karyawan", admin: "Admin" };
  modal.innerHTML = `<div class="owner-modal-backdrop" data-admin-edit-close></div><section class="owner-dialog" role="dialog" aria-modal="true" aria-labelledby="adminEditTitle"><header class="owner-dialog-heading"><div><h2 id="adminEditTitle">Edit akun</h2><p>${safeAdminText(account.email)}</p></div></header><form id="adminEditForm" data-edit-email="${safeAdminText(account.email)}"><label class="owner-form-field">Nama<input name="name" value="${safeAdminText(account.name || "")}" maxlength="80" required /></label><label class="owner-form-field">Email<input name="email" type="email" value="${safeAdminText(account.email)}" required /></label><label class="owner-form-field">Role<select name="role" required>${Object.entries(roleLabels).map(([value, label]) => `<option value="${value}" ${account.role === value ? "selected" : ""}>${label}</option>`).join("")}</select></label><label class="owner-form-field">Kata sandi baru<input name="password" type="password" autocomplete="new-password" minlength="6" placeholder="Kosongkan jika tidak ingin mengubah" /></label><div id="adminEditPinFields" ${account.role === "admin" ? "" : "hidden"}><label class="owner-form-field">PIN Admin baru<input name="adminPin" type="password" inputmode="numeric" pattern="[0-9]{6}" maxlength="6" autocomplete="new-password" placeholder="Kosongkan jika tidak ingin mengubah" /></label><label class="owner-form-field">Ulangi PIN Admin baru<input name="adminPinConfirmation" type="password" inputmode="numeric" pattern="[0-9]{6}" maxlength="6" autocomplete="new-password" placeholder="Ulangi PIN baru" /></label></div><p class="admin-edit-note">Kata sandi minimal 6 karakter. PIN Admin harus 6 angka. Perubahan yang melibatkan akun Admin perlu persetujuan Pemilik.</p><p class="account-settings-error" id="adminEditError" role="alert"></p><footer class="owner-dialog-actions"><button class="owner-outline-btn" type="button" data-admin-edit-close>Batal</button><button class="owner-primary-btn" type="submit">Simpan perubahan</button></footer></form></section>`;
  modal.classList.add("is-open");
  modal.setAttribute("aria-hidden", "false");
  document.body.classList.add("owner-modal-open");
  modal.querySelector('[name="name"]').focus();
}

function closeAdminEdit() {
  const modal = document.getElementById("adminEditModal");
  modal.classList.remove("is-open");
  modal.setAttribute("aria-hidden", "true");
  modal.innerHTML = "";
  document.body.classList.remove("owner-modal-open");
}

function readPasswordRequests() {
  try {
    const requests = JSON.parse(localStorage.getItem("webkasir_password_requests") || "[]");
    return Array.isArray(requests) ? requests : [];
  } catch (e) { return []; }
}

function readAccountChangeRequests() {
  try {
    const requests = JSON.parse(localStorage.getItem("webkasir_account_change_requests") || "[]");
    return Array.isArray(requests) ? requests : [];
  } catch (e) { return []; }
}

function renderAccountChangeRequests() {
  const requests = readAccountChangeRequests().filter((request) => request.status === "pending").sort((a, b) => (b.requestedAt || "").localeCompare(a.requestedAt || ""));
  document.getElementById("adminChangeRequestCount").textContent = `${requests.length.toLocaleString("id-ID")} permintaan`;
  document.getElementById("adminChangeRequests").innerHTML = requests.length ? requests.map((request) => {
    const label = request.type === "email" ? "Perubahan email" : "Perubahan kata sandi";
    const resolved = resolveAdminAccount(request.email);
    const accountIdentity = resolved && resolved.email !== String(request.email).toLowerCase() ? `${request.email} · akun kini ${resolved.email}` : request.email;
    const details = request.type === "email" ? `<small>Email baru: ${safeAdminText(request.newEmail)}</small>` : `<small>Kata sandi baru menunggu persetujuan. Kata sandi tidak ditampilkan.</small>`;
    const time = request.requestedAt ? new Date(request.requestedAt).toLocaleString("id-ID") : "Waktu tidak diketahui";
    return `<article class="admin-pending-card admin-change-request"><span class="employee-avatar">${request.type === "email" ? "@" : "••"}</span><span class="admin-pending-identity"><b>${safeAdminText(request.name || request.email)} · ${label}</b><small>${safeAdminText(accountIdentity)} · ${safeAdminText(request.role)} · ${time}</small>${details}</span><button type="button" class="owner-primary-btn" data-account-change-approve="${safeAdminText(request.id)}">Setujui</button><button type="button" class="admin-delete-btn" data-account-change-reject="${safeAdminText(request.id)}">Tolak</button></article>`;
  }).join("") : `<p class="employee-empty">Tidak ada permintaan perubahan akun.</p>`;
}

function openAccountChangeReview(requestId) {
  const request = readAccountChangeRequests().find((item) => item.id === requestId && item.status === "pending");
  if (!request) return;
  const resolved = resolveAdminAccount(request.email);
  const label = request.type === "email" ? "Perubahan email" : "Perubahan kata sandi";
  const details = request.type === "email"
    ? `<div><small>Email akun saat ini</small><b>${safeAdminText(resolved?.email || request.email)}</b></div>${resolved && resolved.email !== String(request.email).toLowerCase() ? `<div><small>Email saat permintaan</small><b>${safeAdminText(request.email)}</b></div>` : ""}<div><small>Email baru</small><b>${safeAdminText(request.newEmail)}</b></div>`
    : `<div><small>Kata sandi</small><b>Kata sandi memenuhi kriteria</b></div>`;
  const modal = document.getElementById("adminReviewModal");
  modal.innerHTML = `<div class="owner-modal-backdrop" data-admin-review-close></div><section class="owner-dialog" role="dialog" aria-modal="true" aria-labelledby="adminReviewTitle"><header class="owner-dialog-heading"><div><h2 id="adminReviewTitle">Tinjau perubahan akun</h2><p>Periksa detail sebelum menyetujui permintaan.</p></div></header><div class="admin-review-summary"><div><small>Jenis permintaan</small><b>${label}</b></div><div><small>Nama pemohon</small><b>${safeAdminText(request.name || "—")}</b></div><div><small>Role</small><b>${safeAdminText(request.role || "—")}</b></div>${details}</div><footer class="owner-dialog-actions"><button type="button" class="owner-outline-btn" data-admin-review-close>Batal</button><button type="button" class="owner-primary-btn" data-admin-review-confirm="${safeAdminText(request.id)}">Setujui perubahan</button></footer></section>`;
  modal.classList.add("is-open");
  modal.setAttribute("aria-hidden", "false");
  document.body.classList.add("owner-modal-open");
}

function closeAccountChangeReview() {
  const modal = document.getElementById("adminReviewModal");
  modal.classList.remove("is-open");
  modal.setAttribute("aria-hidden", "true");
  modal.innerHTML = "";
  document.body.classList.remove("owner-modal-open");
}

function openPendingAccountReview(email) {
  const user = readAdminUsers()[String(email).toLowerCase()];
  if (!user || user.approved !== false || user.role === "admin") return;
  const created = Array.isArray(user.emailHistory) ? user.emailHistory.find((entry) => entry.action === "Pendaftaran")?.date : "";
  const modal = document.getElementById("adminReviewModal");
  modal.innerHTML = `<div class="owner-modal-backdrop" data-admin-review-close></div><section class="owner-dialog" role="dialog" aria-modal="true" aria-labelledby="adminReviewTitle"><header class="owner-dialog-heading"><div><h2 id="adminReviewTitle">Tinjau pendaftaran akun</h2><p>Periksa identitas akun sebelum memberikan akses.</p></div></header><div class="admin-review-summary"><div><small>Nama</small><b>${safeAdminText(user.name || "—")}</b></div><div><small>Email</small><b>${safeAdminText(email)}</b></div><div><small>Role yang diminta</small><b>${safeAdminText(user.role || "—")}</b></div>${created ? `<div><small>Waktu pendaftaran</small><b>${safeAdminText(new Date(created).toLocaleString("id-ID"))}</b></div>` : ""}</div><p class="admin-review-warning">Menyetujui pendaftaran akan mengaktifkan akun ini dan memberi akses sesuai role yang diminta.</p><footer class="owner-dialog-actions"><button type="button" class="owner-outline-btn" data-admin-review-close>Batal</button><button type="button" class="owner-primary-btn" data-admin-pending-confirm="${safeAdminText(email)}">Verifikasi akun</button></footer></section>`;
  modal.classList.add("is-open");
  modal.setAttribute("aria-hidden", "false");
  document.body.classList.add("owner-modal-open");
}

function approvePendingAccount(email) {
  const normalizedEmail = String(email).toLowerCase();
  const users = readAdminUsers();
  const user = users[normalizedEmail];
  if (!user || user.approved !== false || !["pemilik", "karyawan"].includes(user.role)) return;
  user.approved = true;
  localStorage.setItem("webkasir_users", JSON.stringify(users));
  renderAdminAccounts();
  showToast(`Akun ${user.name || email} sudah diverifikasi.`);
}

async function reviewAccountChangeRequest(requestId, approve) {
  const requests = readAccountChangeRequests();
  const request = requests.find((item) => item.id === requestId && item.status === "pending");
  if (!request) return;
  const users = readAdminUsers();
  const email = String(request.email || "").toLowerCase();
  if (!approve) {
    request.status = "rejected";
    request.reviewedAt = new Date().toISOString();
    request.reviewedBy = adminSession.email || "admin";
    request.reviewNote = "Silakan hubungi Admin untuk informasi lebih lanjut.";
    localStorage.setItem("webkasir_account_change_requests", JSON.stringify(requests));
    renderAccountChangeRequests();
    showToast("Permintaan perubahan akun ditolak.");
    return;
  }
  const resolved = resolveAdminAccount(email);
  const account = resolved?.user;
  const currentEmail = resolved?.email || email;
  if (!account || account.deleted) return showToast("Akun pemohon tidak ditemukan di akun aktif maupun riwayat emailnya.");
  if (!["pemilik", "karyawan"].includes(account.role) || !["pemilik", "karyawan"].includes(request.role)) return showToast("Perubahan hanya dapat disetujui untuk akun pemilik atau karyawan.");
  const updated = { ...account };
  if (request.type === "email") {
    const newEmail = String(request.newEmail || "").trim().toLowerCase();
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(newEmail)) return showToast("Alamat email baru tidak valid.");
    const targetAccount = resolveAdminAccount(newEmail);
    if (newEmail !== currentEmail && targetAccount && targetAccount.email !== currentEmail) return showToast("Email baru sudah digunakan akun lain.");
    if (newEmail !== currentEmail) {
      if (!Array.isArray(updated.emailHistory)) updated.emailHistory = [];
      if (!updated.emailHistory.some((entry) => entry.email === currentEmail)) window.WebKasirAuth.addEmailHistory(updated, currentEmail, "Email sebelum perubahan");
      window.WebKasirAuth.addEmailHistory(updated, newEmail, "Email disetujui Admin");
      if (request.migrationPasswordRecord && !updated.passwordHash) Object.assign(updated, request.migrationPasswordRecord);
      delete updated.defaultPassword;
      users[currentEmail] = { deleted: true };
      if (email !== currentEmail) users[email] = { deleted: true };
      users[newEmail] = updated;
      request.resolvedEmail = newEmail;
    }
  } else if (request.type === "password") {
    if (!request.newPasswordRecord?.passwordHash || !request.newPasswordRecord?.passwordSalt) return showToast("Data permintaan kata sandi tidak lengkap.");
    Object.assign(updated, request.newPasswordRecord);
    delete updated.defaultPassword;
    window.WebKasirAuth.addPasswordHistory(updated, "Perubahan kata sandi disetujui Admin");
    users[currentEmail] = updated;
    request.resolvedEmail = currentEmail;
  } else return;
  localStorage.setItem("webkasir_users", JSON.stringify(users));
  request.status = "approved";
  request.reviewedAt = new Date().toISOString();
  request.reviewedBy = adminSession.email || "admin";
  localStorage.setItem("webkasir_account_change_requests", JSON.stringify(requests));
  renderAdminAccounts();
  showToast(request.type === "email" ? "Perubahan email disetujui." : "Perubahan kata sandi disetujui.");
}

function renderPasswordRequests() {
  const requests = readPasswordRequests().filter((request) => request.status === "pending").sort((a, b) => b.requestedAt.localeCompare(a.requestedAt));
  document.getElementById("adminPasswordRequestCount").textContent = `${requests.length.toLocaleString("id-ID")} permintaan`;
  document.getElementById("adminPasswordRequests").innerHTML = requests.length ? requests.map((request) => {
    const email = safeAdminText(request.email);
    const account = resolveAdminAccount(request.email);
    const time = request.requestedAt ? new Date(request.requestedAt).toLocaleString("id-ID") : "Waktu tidak diketahui";
    return `<article class="admin-pending-card"><span class="employee-avatar">?</span><span class="admin-pending-identity"><b>${email}</b><small>Permintaan ${time}${account ? ` · ${safeAdminText(account.user.name)}${account.email !== email ? ` · akun kini ${safeAdminText(account.email)}` : ""}` : " · Email belum terdaftar"}</small></span><button type="button" class="owner-primary-btn" data-password-request-reset="${email}" ${account ? "" : "disabled"}>Reset setelah verifikasi</button><button type="button" class="admin-delete-btn" data-password-request-close="${email}">Tutup</button></article>`;
  }).join("") : `<p class="employee-empty">Tidak ada permintaan pemulihan kata sandi.</p>`;
}

function openAdminPasswordReset(email) {
  const request = readPasswordRequests().find((item) => String(item.email).toLowerCase() === String(email).toLowerCase() && item.status === "pending");
  if (!request) return;
  const account = resolveAdminAccount(request.email);
  if (!account) return showToast("Akun pemohon tidak ditemukan di akun aktif maupun riwayat emailnya.");
  const modal = document.getElementById("adminResetModal");
  modal.innerHTML = `<div class="owner-modal-backdrop" data-admin-reset-close></div><section class="owner-dialog" role="dialog" aria-modal="true" aria-labelledby="adminResetTitle"><header class="owner-dialog-heading"><div><h2 id="adminResetTitle">Reset kata sandi</h2><p>Pastikan identitas pengguna sudah diverifikasi sebelum melanjutkan.</p></div></header><div class="admin-review-summary"><div><small>Nama akun</small><b>${safeAdminText(account.user.name || "—")}</b></div><div><small>Email</small><b>${safeAdminText(account.email)}</b></div></div><form id="adminPasswordResetForm" data-request-email="${safeAdminText(request.email)}"><label class="owner-form-field">Kata sandi sementara<input name="password" type="password" autocomplete="new-password" minlength="6" required /></label><label class="owner-form-field">Ulangi kata sandi sementara<input name="confirmation" type="password" autocomplete="new-password" minlength="6" required /></label><p class="admin-edit-note">Kata sandi minimal 6 karakter. Sampaikan kata sandi sementara kepada pengguna melalui jalur terpisah.</p><p class="account-settings-error" id="adminPasswordResetError" role="alert"></p><footer class="owner-dialog-actions"><button class="owner-outline-btn" type="button" data-admin-reset-close>Batal</button><button class="owner-primary-btn" type="submit">Simpan kata sandi</button></footer></form></section>`;
  modal.classList.add("is-open");
  modal.setAttribute("aria-hidden", "false");
  document.body.classList.add("owner-modal-open");
  modal.querySelector('[name="password"]').focus();
}

function closeAdminPasswordReset() {
  const modal = document.getElementById("adminResetModal");
  modal.classList.remove("is-open");
  modal.setAttribute("aria-hidden", "true");
  modal.innerHTML = "";
  document.body.classList.remove("owner-modal-open");
}

function requestAdminRecovery(type) {
  const email = String(adminSession.email || "").toLowerCase();
  const account = resolveAdminAccount(email);
  if (!account || account.user.role !== "admin") return showToast("Akun Admin tidak ditemukan.");
  let requests = [];
  try {
    const saved = JSON.parse(localStorage.getItem("webkasir_admin_recovery_requests") || "[]");
    requests = Array.isArray(saved) ? saved : [];
  } catch (error) {}
  if (!requests.some((item) => item.email === email && item.type === type && item.status === "pending")) {
    requests.push({ id: `ADMIN-REC-${Date.now()}`, type, email, name: account.user.name || "Admin", role: "admin", requestedAt: new Date().toISOString(), status: "pending" });
    localStorage.setItem("webkasir_admin_recovery_requests", JSON.stringify(requests));
  }
  const error = document.getElementById("adminPinError");
  error.textContent = "Permintaan lupa PIN dikirim ke Pemilik untuk verifikasi.";
}


function getAdminAccounts() {
  const accounts = { ...ADMIN_DEMO_USERS, ...readAdminUsers() };
  return Object.entries(accounts).filter(([, user]) => !user.deleted).map(([email, user]) => ({ ...user, email, approved: user.approved !== false }));
}

function resolveAdminAccount(email) {
  const normalizedEmail = String(email || "").toLowerCase();
  const users = readAdminUsers();
  const exact = users[normalizedEmail];
  if (exact && !exact.deleted) return { email: normalizedEmail, user: exact };
  const historical = Object.entries(users).find(([key, user]) => !user.deleted && (key.toLowerCase() === normalizedEmail || (Array.isArray(user.emailHistory) && user.emailHistory.some((entry) => String(entry.email || "").toLowerCase() === normalizedEmail))));
  if (historical) return { email: historical[0], user: historical[1] };
  if (!exact && ADMIN_DEMO_USERS[normalizedEmail]) return { email: normalizedEmail, user: ADMIN_DEMO_USERS[normalizedEmail] };
  return null;
}

function renderAdminAccounts() {
  const accounts = getAdminAccounts();
  const pending = accounts.filter((user) => !user.approved && user.role !== "admin");
  const ownersPending = pending.filter((user) => user.role === "pemilik").length;
  const employeesPending = pending.filter((user) => user.role === "karyawan").length;
  const approved = accounts.filter((user) => user.approved);
  const active = approved.filter((user) => user.frozen !== true);
  const roleLabels = { pemilik: "Pemilik", karyawan: "Karyawan", admin: "Admin" };
  const roleOrder = { pemilik: 0, karyawan: 1, admin: 2 };

  document.getElementById("adminPendingOwnerCount").textContent = ownersPending.toLocaleString("id-ID");
  document.getElementById("adminPendingEmployeeCount").textContent = employeesPending.toLocaleString("id-ID");
  document.getElementById("adminActiveCount").textContent = active.length.toLocaleString("id-ID");
  document.getElementById("adminPendingTotal").textContent = `${pending.length.toLocaleString("id-ID")} akun`;
  document.getElementById("adminActiveLabel").textContent = `${approved.length.toLocaleString("id-ID")} akun`;

  pending.sort((a, b) => roleOrder[a.role] - roleOrder[b.role] || a.name.localeCompare(b.name, "id"));
  document.getElementById("adminPendingList").innerHTML = pending.length ? pending.map((user) => {
    const name = safeAdminText(user.name || "Akun baru");
    const email = safeAdminText(user.email);
    const initials = safeAdminText(String(user.name || "A").trim().split(/\s+/).map((word) => word[0]).join("").slice(0, 2).toUpperCase());
    return `<article class="admin-pending-card"><span class="employee-avatar">${initials}</span><span class="admin-pending-identity"><b>${name}</b><small>${email}</small>${adminHistoryMarkup(user, user.email)}</span><span class="admin-role-tag">${roleLabels[user.role] || "Akun"}</span><button type="button" class="admin-state-btn" data-admin-edit="${email}">Edit</button><button type="button" class="owner-primary-btn" data-admin-approve="${email}">Verifikasi</button><button type="button" class="admin-delete-btn" data-admin-delete="${email}">Hapus</button></article>`;
  }).join("") : `<p class="employee-empty">Tidak ada akun baru yang menunggu verifikasi.</p>`;

  document.getElementById("adminActiveRows").innerHTML = approved.length ? approved.sort((a, b) => roleOrder[a.role] - roleOrder[b.role] || a.name.localeCompare(b.name, "id")).map((user) => {
    const email = safeAdminText(user.email);
    const isCurrentUser = user.email.toLowerCase() === String(adminSession.email || "").toLowerCase();
    const isOnlyActiveAdmin = user.role === "admin" && active.filter((account) => account.role === "admin").length <= 1;
    const protectedAccount = isCurrentUser || (user.frozen !== true && isOnlyActiveAdmin);
    const status = user.frozen === true ? `<span class="admin-frozen-status">Dibekukan</span>` : `<span class="admin-active-status">Aktif</span>`;
    const action = protectedAccount ? `<span class="admin-self-note">${isCurrentUser ? "Akun Anda" : "Admin terakhir"}</span>` : `<div class="admin-account-actions"><button type="button" class="admin-state-btn" data-admin-freeze="${email}">${user.frozen === true ? "Aktifkan" : "Bekukan"}</button><button type="button" class="admin-delete-btn" data-admin-delete="${email}">Hapus</button></div>`;
    const editButton = `<button type="button" class="admin-state-btn" data-admin-edit="${email}">Edit</button>`;
    const rowActions = action.startsWith("<div") ? action.replace("<div class=\"admin-account-actions\">", `<div class="admin-account-actions">${editButton}`) : `<div class="admin-account-actions">${editButton}${action}</div>`;
    return `<tr><td><b>${safeAdminText(user.name || "—")}</b></td><td>${email}${adminHistoryMarkup(user, user.email)}</td><td>${roleLabels[user.role] || "—"}</td><td>${status}</td><td>${rowActions}</td></tr>`;
  }).join("") : `<tr><td colspan="5" class="history-empty">Belum ada akun yang disetujui.</td></tr>`;
  renderPasswordRequests();
  renderAccountChangeRequests();
}

document.getElementById("adminPendingList").addEventListener("click", (event) => {
  const editButton = event.target.closest("[data-admin-edit]");
  if (editButton) return openAdminEdit(editButton.dataset.adminEdit);
  const button = event.target.closest("[data-admin-approve], [data-admin-delete]");
  if (!button) return;
  const email = (button.dataset.adminApprove || button.dataset.adminDelete).toLowerCase();
  const users = readAdminUsers();
  const user = users[email];
  if (button.hasAttribute("data-admin-approve")) return openPendingAccountReview(email);
  if (button.hasAttribute("data-admin-delete")) {
    if (!user || !window.confirm(`Hapus akun ${user.name || email}? Akun ini tidak bisa masuk lagi.`)) return;
    if (ADMIN_DEMO_USERS[email]) users[email] = { ...ADMIN_DEMO_USERS[email], deleted: true };
    else delete users[email];
    localStorage.setItem("webkasir_users", JSON.stringify(users));
    renderAdminAccounts();
    showToast(`Akun ${user.name || email} dihapus.`);
    return;
  }
  if (!user) return;
});

document.getElementById("adminActiveRows").addEventListener("click", async (event) => {
  const editButton = event.target.closest("[data-admin-edit]");
  if (editButton) return openAdminEdit(editButton.dataset.adminEdit);
  const button = event.target.closest("[data-admin-freeze], [data-admin-delete]");
  if (!button) return;
  const email = (button.dataset.adminFreeze || button.dataset.adminDelete).toLowerCase();
  const users = readAdminUsers();
  const user = users[email] || ADMIN_DEMO_USERS[email];
  if (!user || user.deleted || email === String(adminSession.email || "").toLowerCase()) return;
  const activeAdmins = getAdminAccounts().filter((account) => account.role === "admin" && account.approved && account.frozen !== true);
  if (user.role === "admin" && user.frozen !== true && activeAdmins.length <= 1) {
    showToast("Admin terakhir tidak bisa dibekukan atau dihapus.");
    return;
  }
  if (button.hasAttribute("data-admin-delete")) {
    if (!window.confirm(`Hapus akun ${user.name || email}? Akun ini tidak bisa masuk lagi.`)) return;
    if (ADMIN_DEMO_USERS[email]) users[email] = { ...ADMIN_DEMO_USERS[email], deleted: true };
    else delete users[email];
    localStorage.setItem("webkasir_users", JSON.stringify(users));
    renderAdminAccounts();
    showToast(`Akun ${user.name || email} dihapus.`);
    return;
  }
  const frozen = user.frozen !== true;
  const updatedUser = { ...user, approved: true, frozen };
  if (!updatedUser.passwordHash && updatedUser.defaultPassword) {
    Object.assign(updatedUser, await window.WebKasirAuth.createPasswordRecord(updatedUser.defaultPassword));
    window.WebKasirAuth.addPasswordHistory(updatedUser, "Akun demo dimigrasikan");
  }
  delete updatedUser.defaultPassword;
  users[email] = updatedUser;
  localStorage.setItem("webkasir_users", JSON.stringify(users));
  renderAdminAccounts();
  showToast(frozen ? `Akun ${user.name || email} dibekukan.` : `Akun ${user.name || email} diaktifkan kembali.`);
});

document.getElementById("adminEditModal").addEventListener("click", (event) => {
  if (event.target.closest("[data-admin-edit-close]")) closeAdminEdit();
});
document.getElementById("adminEditModal").addEventListener("change", (event) => {
  if (event.target.name !== "role") return;
  const pinFields = document.getElementById("adminEditPinFields");
  const isAdmin = event.target.value === "admin";
  pinFields.hidden = !isAdmin;
  if (!isAdmin) {
    document.querySelector('#adminEditForm [name="adminPin"]').value = "";
    document.querySelector('#adminEditForm [name="adminPinConfirmation"]').value = "";
  }
});

document.getElementById("adminEditModal").addEventListener("submit", async (event) => {
  if (event.target.id !== "adminEditForm") return;
  event.preventDefault();
  const form = event.target;
  const email = form.dataset.editEmail.toLowerCase();
  const newEmail = form.elements.email.value.trim().toLowerCase();
  const name = form.elements.name.value.trim();
  const role = form.elements.role.value;
  const password = form.elements.password.value;
  const newPin = form.elements.adminPin.value;
  const pinConfirmation = form.elements.adminPinConfirmation.value;
  const error = document.getElementById("adminEditError");
  const users = readAdminUsers();
  const current = users[email] || getAdminAccounts().find((account) => account.email.toLowerCase() === email);
  if (!current || !name) { error.textContent = "Nama wajib diisi."; error.classList.add("show"); return; }
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(newEmail)) { error.textContent = "Masukkan email yang valid."; error.classList.add("show"); return; }
  if (newEmail !== email && ((users[newEmail] && !users[newEmail].deleted) || ADMIN_DEMO_USERS[newEmail])) { error.textContent = "Email tersebut sudah digunakan akun lain."; error.classList.add("show"); return; }
  if (!["pemilik", "karyawan", "admin"].includes(role)) { error.textContent = "Role tidak valid."; error.classList.add("show"); return; }
  if (password && password.length < 6) { error.textContent = "Kata sandi minimal 6 karakter."; error.classList.add("show"); return; }
  if (newPin && !/^[0-9]{6}$/.test(newPin)) { error.textContent = "PIN Admin harus terdiri dari 6 angka."; error.classList.add("show"); return; }
  if (newPin !== pinConfirmation) { error.textContent = "Konfirmasi PIN Admin tidak sama."; error.classList.add("show"); return; }
  if (role === "admin" && current.role !== "admin" && !newPin) { error.textContent = "Buat PIN 6 angka untuk akun yang akan dijadikan Admin."; error.classList.add("show"); return; }
  if (current.role === "admin" && role !== "admin") {
    const activeAdmins = getAdminAccounts().filter((account) => account.role === "admin" && account.approved && account.frozen !== true);
    if (current.approved !== false && current.frozen !== true && activeAdmins.length <= 1) { error.textContent = "Role admin terakhir tidak dapat diubah."; error.classList.add("show"); return; }
  }
  if (current.role === "admin" || role === "admin") {
    try {
      const requests = (() => { try { const value = JSON.parse(localStorage.getItem("webkasir_admin_recovery_requests") || "[]"); return Array.isArray(value) ? value : []; } catch (e) { return []; } })();
      if (requests.some((request) => request.type === "account-change" && request.email === email && request.status === "pending")) {
        error.textContent = "Masih ada permintaan perubahan akun Admin yang menunggu persetujuan Pemilik.";
        error.classList.add("show");
        return;
      }
      const newPasswordRecord = password ? await window.WebKasirAuth.createPasswordRecord(password) : null;
      const newPinRecord = newPin ? await window.WebKasirAuth.createPinRecord(newPin) : null;
      requests.push({
        id: `ADMIN-EDIT-${Date.now()}`,
        type: "account-change",
        email,
        oldEmail: email,
        newEmail,
        oldName: current.name || "—",
        newName: name,
        oldRole: current.role,
        newRole: role,
        name: current.name || "Admin",
        role: "admin",
        newPasswordRecord,
        newPinRecord,
        requestedAt: new Date().toISOString(),
        requestedBy: adminSession.email || "admin",
        status: "pending",
      });
      localStorage.setItem("webkasir_admin_recovery_requests", JSON.stringify(requests));
      closeAdminEdit();
      renderAdminAccounts();
      showToast("Perubahan akun Admin dikirim ke Pemilik untuk persetujuan.");
    } catch (saveError) {
      error.textContent = saveError.message || "Permintaan perubahan belum dapat dikirim.";
      error.classList.add("show");
    }
    return;
  }
  try {
    const updated = { ...current, name, role };
    if (name !== String(current.name || "")) window.WebKasirAuth.addNameHistory(updated, current.name || "—", name, "Nama diubah oleh Admin");
    if (newEmail !== email) {
      if (!Array.isArray(updated.emailHistory)) updated.emailHistory = [];
      if (!updated.emailHistory.some((entry) => entry.email === email)) window.WebKasirAuth.addEmailHistory(updated, email, "Email sebelum perubahan");
      window.WebKasirAuth.addEmailHistory(updated, newEmail, "Email diubah oleh Admin");
    }
    if (password) {
      delete updated.defaultPassword;
      Object.assign(updated, await window.WebKasirAuth.createPasswordRecord(password));
      window.WebKasirAuth.addPasswordHistory(updated, "Kata sandi diubah oleh admin");
    } else if (updated.defaultPassword) {
      Object.assign(updated, await window.WebKasirAuth.createPasswordRecord(updated.defaultPassword));
      window.WebKasirAuth.addPasswordHistory(updated, "Akun demo dimigrasikan");
      delete updated.defaultPassword;
    }
    if (newEmail !== email) {
      users[email] = { deleted: true };
      users[newEmail] = updated;
    } else users[email] = updated;
    localStorage.setItem("webkasir_users", JSON.stringify(users));
    if (email === String(adminSession.email || "").toLowerCase()) {
      adminSession = { ...adminSession, name, role, email: newEmail };
      localStorage.setItem("webkasir_session", JSON.stringify(adminSession));
      if (localStorage.getItem("webkasir_email")?.toLowerCase() === email) localStorage.setItem("webkasir_email", newEmail);
      const userName = document.getElementById("userName");
      const avatar = document.getElementById("userAvatar");
      if (userName) userName.textContent = name;
      if (avatar) avatar.textContent = name.trim().split(/\s+/).map((word) => word[0]).join("").slice(0, 2).toUpperCase();
    }
    closeAdminEdit();
    renderAdminAccounts();
    showToast("Nama, email, role, dan perubahan kata sandi berhasil disimpan.");
  } catch (saveError) {
    error.textContent = saveError.message || "Perubahan akun gagal disimpan.";
    error.classList.add("show");
  }
});

document.getElementById("adminPasswordRequests").addEventListener("click", (event) => {
  const resetButton = event.target.closest("[data-password-request-reset]");
  const closeButton = event.target.closest("[data-password-request-close]");
  if (!resetButton && !closeButton) return;
  const email = (resetButton?.dataset.passwordRequestReset || closeButton.dataset.passwordRequestClose).toLowerCase();
  const requests = readPasswordRequests();
  const request = requests.find((item) => item.email === email && item.status === "pending");
  if (!request) return;
  if (resetButton) return openAdminPasswordReset(email);
  request.status = "closed";
  request.resolvedAt = new Date().toISOString();
  localStorage.setItem("webkasir_password_requests", JSON.stringify(requests));
  renderPasswordRequests();
});

document.getElementById("adminResetModal").addEventListener("click", (event) => {
  if (event.target.closest("[data-admin-reset-close]")) closeAdminPasswordReset();
});

document.getElementById("adminResetModal").addEventListener("submit", async (event) => {
  if (event.target.id !== "adminPasswordResetForm") return;
  event.preventDefault();
  const form = event.target;
  const email = form.dataset.requestEmail.toLowerCase();
  const temporaryPassword = form.elements.password.value;
  const confirmation = form.elements.confirmation.value;
  const errorElement = document.getElementById("adminPasswordResetError");
  if (temporaryPassword.length < 6) { errorElement.textContent = "Kata sandi sementara minimal 6 karakter."; errorElement.classList.add("show"); return; }
  if (temporaryPassword !== confirmation) { errorElement.textContent = "Konfirmasi kata sandi sementara tidak sama."; errorElement.classList.add("show"); return; }
  const requests = readPasswordRequests();
  const request = requests.find((item) => String(item.email).toLowerCase() === email && item.status === "pending");
  const account = resolveAdminAccount(email);
  if (!request || !account) { errorElement.textContent = "Permintaan atau akun tidak ditemukan."; errorElement.classList.add("show"); return; }
  try {
    const users = readAdminUsers();
    const updatedUser = { ...account.user };
    delete updatedUser.defaultPassword;
    Object.assign(updatedUser, await window.WebKasirAuth.createPasswordRecord(temporaryPassword));
    window.WebKasirAuth.addPasswordHistory(updatedUser, "Reset oleh admin setelah verifikasi");
    users[account.email] = updatedUser;
    localStorage.setItem("webkasir_users", JSON.stringify(users));
    request.status = "completed";
    request.resolvedAt = new Date().toISOString();
    request.resolvedBy = adminSession.email || "admin";
    request.resolvedEmail = account.email;
    localStorage.setItem("webkasir_password_requests", JSON.stringify(requests));
    closeAdminPasswordReset();
    renderAdminAccounts();
    showToast("Kata sandi direset. Berikan sandi sementara kepada pengguna secara terpisah.");
  } catch (error) {
    errorElement.textContent = error.message || "Kata sandi belum dapat direset.";
    errorElement.classList.add("show");
  }
});

document.getElementById("adminChangeRequests").addEventListener("click", (event) => {
  const approveButton = event.target.closest("[data-account-change-approve]");
  const rejectButton = event.target.closest("[data-account-change-reject]");
  if (!approveButton && !rejectButton) return;
  if (approveButton) return openAccountChangeReview(approveButton.dataset.accountChangeApprove);
  reviewAccountChangeRequest(rejectButton.dataset.accountChangeReject, false);
});

document.getElementById("adminReviewModal").addEventListener("click", (event) => {
  if (event.target.closest("[data-admin-review-close]")) return closeAccountChangeReview();
  const confirmButton = event.target.closest("[data-admin-review-confirm]");
  const pendingButton = event.target.closest("[data-admin-pending-confirm]");
  if (confirmButton) reviewAccountChangeRequest(confirmButton.dataset.adminReviewConfirm, true);
  else if (pendingButton) approvePendingAccount(pendingButton.dataset.adminPendingConfirm);
  else return;
  closeAccountChangeReview();
});

window.addEventListener("storage", (event) => {
  if (["webkasir_users", "webkasir_password_requests", "webkasir_account_change_requests"].includes(event.key)) renderAdminAccounts();
});
window.addEventListener("focus", renderAdminAccounts);
document.addEventListener("visibilitychange", () => { if (!document.hidden) renderAdminAccounts(); });
renderAdminAccounts();
