const $ = (id) => document.getElementById(id);
const modal = $("registerModal");
const toast = $("toast");
const emailRe = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
let toastTimer;
const DEMO_USERS = window.WebKasirAuth.demoUsers;
const forgotModal = $("forgotModal");
function getUsers() {
  try { return JSON.parse(localStorage.getItem("webkasir_users") || "{}"); } catch (e) { return {}; }
}

function findRecoveryAccount(email) {
  const normalized = String(email || "").toLowerCase();
  const users = getUsers();
  if (users[normalized] && !users[normalized].deleted) return { email: normalized, user: users[normalized] };
  const historical = Object.entries(users).find(([currentEmail, user]) => !user.deleted && Array.isArray(user.emailHistory) && user.emailHistory.some((entry) => String(entry.email || "").toLowerCase() === normalized));
  if (historical) return { email: historical[0], user: historical[1] };
  return DEMO_USERS[normalized] ? { email: normalized, user: DEMO_USERS[normalized] } : null;
}

function showToast(msg) {
  toast.textContent = msg;
  toast.classList.add("show");
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => toast.classList.remove("show"), 2600);
}

function setError(el, msg) {
  el.textContent = msg;
  el.classList.toggle("show", Boolean(msg));
}

function openModal(e) {
  if (e) e.preventDefault();
  $("adminPinGroup").hidden = $("regRole").value !== "admin";
  $("regAdminPin").required = $("regRole").value === "admin";
  modal.classList.add("open");
  modal.setAttribute("aria-hidden", "false");
  setTimeout(() => $("regName").focus(), 150);
}

function closeModal(e) {
  if (e) e.preventDefault();
  modal.classList.remove("open");
  modal.setAttribute("aria-hidden", "true");
}

function closeForgotModal(e) {
  if (e) e.preventDefault();
  forgotModal.classList.remove("open");
  forgotModal.setAttribute("aria-hidden", "true");
}

document.querySelectorAll(".eye").forEach((btn) => {
  btn.addEventListener("click", () => {
    const input = $(btn.dataset.target);
    const show = input.type === "password";
    input.type = show ? "text" : "password";
    btn.classList.toggle("is-on", show);
  });
});

$("openRegister").addEventListener("click", openModal);
$("backToLogin").addEventListener("click", closeModal);
modal.addEventListener("click", (e) => { if (e.target === modal) closeModal(); });
document.addEventListener("keydown", (e) => { if (e.key === "Escape") closeModal(); });

$("forgotLink").addEventListener("click", (e) => {
  e.preventDefault();
  forgotModal.classList.add("open");
  forgotModal.setAttribute("aria-hidden", "false");
  $("forgotEmail").value = $("loginEmail").value.trim();
  const email = $("forgotEmail").value.trim().toLowerCase();
  const account = findRecoveryAccount(email)?.user;
  $("forgotModalSub").textContent = account?.role === "admin"
    ? "Permintaan lupa kata sandi Admin akan dikirim ke Pemilik untuk verifikasi."
    : "Kirim permintaan pemulihan. Admin akan memverifikasi identitasmu sebelum membantu mengatur ulang kata sandi.";
  setTimeout(() => $("forgotEmail").focus(), 100);
});
$("closeForgot").addEventListener("click", closeForgotModal);
forgotModal.addEventListener("click", (e) => { if (e.target === forgotModal) closeForgotModal(); });
document.addEventListener("keydown", (e) => { if (e.key === "Escape") closeForgotModal(); });

$("regRole").addEventListener("change", () => {
  const isAdmin = $("regRole").value === "admin";
  $("adminPinGroup").hidden = !isAdmin;
  $("regAdminPin").required = isAdmin;
  if (!isAdmin) $("regAdminPin").value = "";
});

$("forgotEmail").addEventListener("input", () => {
  const email = $("forgotEmail").value.trim().toLowerCase();
  const account = findRecoveryAccount(email)?.user;
  $("forgotModalSub").textContent = account?.role === "admin"
    ? "Permintaan lupa kata sandi Admin akan dikirim ke Pemilik untuk verifikasi."
    : "Kirim permintaan pemulihan. Admin akan memverifikasi identitasmu sebelum membantu mengatur ulang kata sandi.";
});

$("forgotForm").addEventListener("submit", (e) => {
  e.preventDefault();
  const email = $("forgotEmail").value.trim().toLowerCase();
  if (!emailRe.test(email)) return setError($("forgotError"), "Masukkan email yang valid.");
  const recoveryAccount = findRecoveryAccount(email);
  const account = recoveryAccount?.user;
  if (account?.role === "admin") {
    const requestEmail = recoveryAccount.email;
    let recoveryRequests = [];
    try {
      const saved = JSON.parse(localStorage.getItem("webkasir_admin_recovery_requests") || "[]");
      recoveryRequests = Array.isArray(saved) ? saved : [];
    } catch (error) {}
    if (!recoveryRequests.some((request) => request.email === requestEmail && request.type === "password" && request.status === "pending")) {
      recoveryRequests.push({ id: `ADMIN-REC-${Date.now()}`, type: "password", email: requestEmail, name: account.name || "Admin", role: "admin", requestedAt: new Date().toISOString(), status: "pending" });
      localStorage.setItem("webkasir_admin_recovery_requests", JSON.stringify(recoveryRequests));
    }
    setError($("forgotError"), "");
    e.target.reset();
    closeForgotModal();
    showToast("Permintaan reset kata sandi dikirim ke Pemilik untuk verifikasi.");
    return;
  }
  let requests = [];
  try {
    const savedRequests = JSON.parse(localStorage.getItem("webkasir_password_requests") || "[]");
    requests = Array.isArray(savedRequests) ? savedRequests : [];
  } catch (error) {}
  if (!requests.some((request) => request.email === email && request.status === "pending")) {
    requests.push({ id: `PWD-${Date.now()}`, email, requestedAt: new Date().toISOString(), status: "pending" });
    localStorage.setItem("webkasir_password_requests", JSON.stringify(requests));
  }
  setError($("forgotError"), "");
  e.target.reset();
  closeForgotModal();
  showToast("Permintaan tercatat. Hubungi admin untuk verifikasi identitas.");
});

const savedEmail = localStorage.getItem("webkasir_email");
if (savedEmail) { $("loginEmail").value = savedEmail; $("remember").checked = true; }

$("loginForm").addEventListener("submit", async (e) => {
  e.preventDefault();
  const email = $("loginEmail").value.trim();
  const pass = $("loginPassword").value;
  const err = $("loginError");
  if (!emailRe.test(email)) return setError(err, "Masukkan email yang valid.");
  if (pass.length < 6) return setError(err, "Kata sandi minimal 6 karakter.");
  const users = getUsers();
  const normalizedEmail = email.toLowerCase();
  const isDemo = !users[normalizedEmail] && Boolean(DEMO_USERS[normalizedEmail]);
  const user = users[normalizedEmail] || DEMO_USERS[normalizedEmail];
  if (user?.deleted) return setError(err, "Akun ini sudah dihapus. Hubungi admin jika perlu bantuan.");
  if (!user) return setError(err, "Akun belum terdaftar. Silakan Daftar terlebih dahulu.");
  if (user.frozen === true) return setError(err, "Akun sedang dibekukan admin. Hubungi admin untuk mengaktifkannya kembali.");
  if (user.approved === false) {
    const approver = user.role === "admin" ? "pemilik" : user.role === "karyawan" ? "pemilik atau admin" : "admin";
    return setError(err, `Akun menunggu verifikasi ${approver}. Coba masuk kembali setelah akun disetujui.`);
  }
  try {
    const matches = await window.WebKasirAuth.verifyPassword(pass, user, isDemo);
    if (!matches) return setError(err, "Kata sandi tidak sesuai.");
    if (!isDemo && !user.passwordHash) {
      Object.assign(user, await window.WebKasirAuth.createPasswordRecord(pass));
      window.WebKasirAuth.addPasswordHistory(user, "Migrasi akun lama");
      users[normalizedEmail] = user;
      localStorage.setItem("webkasir_users", JSON.stringify(users));
    }
  } catch (error) {
    return setError(err, error.message || "Kata sandi tidak dapat diverifikasi.");
  }
  setError(err, "");
  if ($("remember").checked) localStorage.setItem("webkasir_email", normalizedEmail);
  else localStorage.removeItem("webkasir_email");
  localStorage.setItem("webkasir_session", JSON.stringify({ name: user.name, role: user.role, email: normalizedEmail }));
  window.location.href = user.role === "pemilik" ? "pemilik.html" : user.role === "admin" ? "admin.html" : "karyawan.html";
});

$("registerForm").addEventListener("submit", async (e) => {
  e.preventDefault();
  const err = $("registerError");
  if (!$("regName").value.trim()) return setError(err, "Nama lengkap wajib diisi.");
  if (!emailRe.test($("regEmail").value.trim())) return setError(err, "Masukkan email yang valid.");
  if (!$("regRole").value) return setError(err, "Pilih peran terlebih dahulu.");
  const role = $("regRole").value;
  if (role === "admin" && !/^[0-9]{6}$/.test($("regAdminPin").value)) return setError(err, "PIN admin harus terdiri dari 6 angka.");
  if ($("regPassword").value.length < 6) return setError(err, "Kata sandi minimal 6 karakter.");
  setError(err, "");
  const users = getUsers();
  const email = $("regEmail").value.trim().toLowerCase();
  if ((users[email] && !users[email].deleted) || DEMO_USERS[email]) return setError(err, "Email ini sudah terdaftar. Silakan masuk dengan akun tersebut.");
  try {
    const user = { name: $("regName").value.trim(), role, approved: false, emailHistory: [], passwordHistory: [] };
    Object.assign(user, await window.WebKasirAuth.createPasswordRecord($("regPassword").value));
    if (role === "admin") {
      Object.assign(user, await window.WebKasirAuth.createPinRecord($("regAdminPin").value));
      window.WebKasirAuth.addPinHistory(user, "PIN Admin dibuat saat pendaftaran");
    }
    window.WebKasirAuth.addEmailHistory(user, email, "Pendaftaran");
    window.WebKasirAuth.addPasswordHistory(user, "Pembuatan akun");
    users[email] = user;
  } catch (error) {
    return setError(err, error.message || "Akun belum dapat dibuat.");
  }
  localStorage.setItem("webkasir_users", JSON.stringify(users));
  $("loginEmail").value = email;
  setError($("loginError"), "");
  e.target.reset();
  $("adminPinGroup").hidden = true;
  $("regAdminPin").required = false;
  closeModal();
  const approver = role === "admin" ? "pemilik" : role === "karyawan" ? "pemilik atau admin" : "admin";
  showToast(`Akun dibuat. Tunggu verifikasi ${approver} sebelum masuk.`);
});
