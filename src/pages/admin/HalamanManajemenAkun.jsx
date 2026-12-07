import { useEffect, useMemo, useRef, useState } from "react";
import DashboardLayout from "../../layouts/DashboardLayout.jsx";
import { AdminPinGate } from "../../components/shared/WindowPopup.jsx";
import Tabel from "../../components/shared/Tabel.jsx";
import { loadAuthRuntime, loadSyncRuntime } from "../../services/runtimeScripts.js";
import { getCurrentAuthProfile, listAuthProfiles, reviewAuthAccount } from "../../services/supabaseAuth.js";

const USERS_KEY = "webkasir_users";
const PASSWORD_REQUESTS_KEY = "webkasir_password_requests";
const ACCOUNT_REQUESTS_KEY = "webkasir_account_change_requests";
const ADMIN_RECOVERY_KEY = "webkasir_admin_recovery_requests";
const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const ROLE_LABELS = { pemilik: "Pemilik", karyawan: "Karyawan", admin: "Admin" };
const ROLE_ORDER = { pemilik: 0, karyawan: 1, admin: 2 };

function readSession() {
  try { return JSON.parse(localStorage.getItem("webkasir_session") || "{}"); }
  catch { return {}; }
}

function readUsers() {
  try {
    const users = JSON.parse(localStorage.getItem(USERS_KEY) || "{}");
    return users && typeof users === "object" ? users : {};
  } catch { return {}; }
}

function readRequests(key) {
  try {
    const requests = JSON.parse(localStorage.getItem(key) || "[]");
    return Array.isArray(requests) ? requests : [];
  } catch { return []; }
}

function requestDate(value) {
  return value ? new Date(value).toLocaleString("id-ID") : "Waktu tidak tersedia";
}

function getAdminAccounts(users) {
  const accounts = { ...(window.WebKasirAuth?.demoUsers || {}), ...users };
  return Object.entries(accounts)
    .filter(([, user]) => !user.deleted)
    .map(([email, user]) => ({ ...user, email, approved: user.approved !== false }));
}

function resolveAdminAccount(email, users) {
  const normalizedEmail = String(email || "").toLowerCase();
  const exact = users[normalizedEmail];
  if (exact && !exact.deleted) return { email: normalizedEmail, user: exact };
  const historical = Object.entries(users).find(([key, user]) => !user.deleted && (
    key.toLowerCase() === normalizedEmail ||
    (Array.isArray(user.emailHistory) && user.emailHistory.some((entry) => String(entry.email || "").toLowerCase() === normalizedEmail))
  ));
  if (historical) return { email: historical[0], user: historical[1] };
  if (!exact && window.WebKasirAuth?.demoUsers?.[normalizedEmail]) return { email: normalizedEmail, user: window.WebKasirAuth.demoUsers[normalizedEmail] };
  return null;
}

function AccountHistory({ user, currentEmail }) {
  const emails = Array.isArray(user.emailHistory) && user.emailHistory.length
    ? user.emailHistory
    : [{ email: currentEmail, action: "Email saat ini", date: "" }];
  const names = Array.isArray(user.nameHistory) ? [...user.nameHistory].reverse() : [];
  const passwords = Array.isArray(user.passwordHistory) ? [...user.passwordHistory].reverse() : [];
  const pins = Array.isArray(user.adminPinHistory) ? [...user.adminPinHistory].reverse() : [];
  return (
    <div className="admin-account-history">
      <b>Email yang pernah digunakan</b>
      <ul>{emails.map((entry, index) => <li key={`${entry.email}-${entry.date || index}`}><b>{entry.email}</b><small>{entry.action || "Email"}{entry.date ? ` · ${requestDate(entry.date)}` : ""}</small></li>)}</ul>
      <details><summary>Riwayat perubahan nama</summary><div><ul>{names.length ? names.map((entry, index) => <li key={`${entry.date || index}-${entry.newName}`}><b>{entry.oldName || "—"} → {entry.newName || "—"}</b><small>{entry.action || "Nama diubah"}{entry.date ? ` · ${requestDate(entry.date)}` : ""}</small></li>) : <li><small>Belum ada riwayat perubahan nama.</small></li>}</ul></div></details>
      <details><summary>Riwayat kata sandi</summary><div><p className="admin-history-note">Kata sandi asli tidak disimpan atau ditampilkan; hanya perubahan yang dicatat.</p><ul>{passwords.length ? passwords.map((entry, index) => <li key={`${entry.date || index}-${entry.action}`}><b>{entry.action || "Perubahan kata sandi"}</b><small>{requestDate(entry.date)}</small></li>) : <li><small>Belum ada riwayat perubahan.</small></li>}</ul></div></details>
      {user.role === "admin" && <details><summary>Riwayat PIN Admin</summary><div><p className="admin-history-note">PIN tidak ditampilkan; hanya perubahan yang dicatat.</p><ul>{pins.length ? pins.map((entry, index) => <li key={`${entry.date || index}-${entry.action}`}><b>{entry.action || "Perubahan PIN Admin"}</b><small>{requestDate(entry.date)}</small></li>) : <li><small>Belum ada riwayat perubahan PIN.</small></li>}</ul></div></details>}
    </div>
  );
}

function RequestGroup({ title, description, count, children }) {
  return <section className="admin-request-group"><header className="admin-request-heading"><div><h3>{title}</h3><p>{description}</p></div><span>{count}</span></header><div className="admin-pending-list">{children}</div></section>;
}

function AdminModal({ title, description, onClose, children, initialFocus = false, className = "" }) {
  const closeRef = useRef(onClose);
  const dialogRef = useRef(null);
  closeRef.current = onClose;
  useEffect(() => {
    const handleKeyDown = (event) => {
      if (event.key === "Escape") closeRef.current();
    };
    document.body.classList.add("owner-modal-open");
    document.addEventListener("keydown", handleKeyDown);
    if (initialFocus) window.setTimeout(() => dialogRef.current?.querySelector("input, select, button")?.focus(), 0);
    return () => {
      document.body.classList.remove("owner-modal-open");
      document.removeEventListener("keydown", handleKeyDown);
    };
  }, [initialFocus]);
  return (
    <div className="owner-modal is-open" role="presentation" onMouseDown={(event) => { if (event.target === event.currentTarget) onClose(); }}>
      <div className="owner-modal-backdrop" onClick={onClose} />
      <section className={["owner-dialog", className].filter(Boolean).join(" ")} ref={dialogRef} role="dialog" aria-modal="true" aria-labelledby="adminModalTitle">
        <header className="owner-dialog-heading"><div><h2 id="adminModalTitle">{title}</h2>{description && <p>{description}</p>}</div></header>
        {children}
      </section>
    </div>
  );
}

function SummaryRows({ rows }) {
  return <div className="admin-review-summary">{rows.map(([label, value]) => <div key={label}><small>{label}</small><b>{value || "—"}</b></div>)}</div>;
}

function SupabaseAuthApprovalQueue({ onToast }) {
  const [profiles, setProfiles] = useState([]);
  const [loadError, setLoadError] = useState("");
  const [savingId, setSavingId] = useState("");

  async function refresh() {
    try {
      setProfiles(await listAuthProfiles());
      setLoadError("");
    } catch (error) {
      setLoadError(error.message || "Daftar akun Supabase belum dapat dimuat.");
    }
  }

  useEffect(() => {
    void refresh();
  }, []);

  const pending = profiles.filter((profile) =>
    profile.requested_role === "karyawan"
    && profile.approved === false
    && profile.approved_by_admin === false
  );

  async function approve(profile) {
    setSavingId(profile.id);
    try {
      await reviewAuthAccount(profile.id);
      await refresh();
      onToast(`Persetujuan Admin tersimpan untuk ${profile.name || profile.email}; akun menunggu persetujuan Pemilik.`);
    } catch (error) {
      onToast(error.message || "Persetujuan akun belum tersimpan.");
    } finally {
      setSavingId("");
    }
  }

  return <RequestGroup title="Persetujuan Supabase Auth" description="Admin memberi persetujuan untuk Karyawan. Permintaan role Pemilik ditinjau oleh Pemilik lain." count={`${pending.length.toLocaleString("id-ID")} akun`}>
    {loadError ? <p className="runtime-error" role="alert">{loadError}</p> : pending.length ? pending.map((profile) => {
      const role = profile.requested_role === "pemilik" ? "Pemilik" : "Karyawan";
      return <article className="admin-pending-card" key={profile.id}>
        <span className="employee-avatar">{String(profile.name || role).trim().slice(0, 1).toUpperCase()}</span>
        <span className="admin-pending-identity"><b>{profile.name || `${role} baru`}</b><small>{profile.email} · Minta peran {role}{role === "Karyawan" ? " · Setelah ini menunggu Pemilik" : ""}</small></span>
        <button type="button" className="owner-primary-btn" disabled={savingId === profile.id} onClick={() => approve(profile)}>{savingId === profile.id ? "Menyimpan..." : "Setujui"}</button>
      </article>;
    }) : <p className="employee-empty">Tidak ada permintaan Supabase Auth yang menunggu persetujuan Admin.</p>}
  </RequestGroup>;
}

function AccountManagement({ session, onSessionChange, onToast }) {
  const [users, setUsers] = useState(readUsers);
  const [passwordRequests, setPasswordRequests] = useState(() => readRequests(PASSWORD_REQUESTS_KEY));
  const [accountRequests, setAccountRequests] = useState(() => readRequests(ACCOUNT_REQUESTS_KEY));
  const [modal, setModal] = useState(null);
  const [editDraft, setEditDraft] = useState(null);
  const [temporaryPassword, setTemporaryPassword] = useState("");
  const [passwordConfirmation, setPasswordConfirmation] = useState("");
  const [formError, setFormError] = useState("");
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    const refresh = (event) => {
      if (event?.type === "storage" && ![USERS_KEY, PASSWORD_REQUESTS_KEY, ACCOUNT_REQUESTS_KEY].includes(event.key)) return;
      setUsers(readUsers());
      setPasswordRequests(readRequests(PASSWORD_REQUESTS_KEY));
      setAccountRequests(readRequests(ACCOUNT_REQUESTS_KEY));
    };
    window.addEventListener("storage", refresh);
    window.addEventListener("focus", refresh);
    document.addEventListener("visibilitychange", refresh);
    return () => {
      window.removeEventListener("storage", refresh);
      window.removeEventListener("focus", refresh);
      document.removeEventListener("visibilitychange", refresh);
    };
  }, []);

  const accounts = useMemo(() => getAdminAccounts(users).sort((a, b) => (ROLE_ORDER[a.role] ?? 9) - (ROLE_ORDER[b.role] ?? 9) || String(a.name || "").localeCompare(String(b.name || ""), "id")), [users]);
  const pendingAccounts = accounts.filter((user) => !user.approved && user.role !== "admin");
  const approvedAccounts = accounts.filter((user) => user.approved);
  const activeAccounts = approvedAccounts.filter((user) => user.frozen !== true);
  const pendingPasswordRequests = passwordRequests.filter((request) => request.status === "pending").sort((a, b) => (b.requestedAt || "").localeCompare(a.requestedAt || ""));
  const pendingAccountRequests = accountRequests.filter((request) => request.status === "pending").sort((a, b) => (b.requestedAt || "").localeCompare(a.requestedAt || ""));
  const pendingCredentialRequests = [
    ...pendingAccountRequests.map((request) => ({ ...request, requestSource: "account-change" })),
    ...pendingPasswordRequests.map((request) => ({ ...request, requestSource: "password-reset" })),
  ].sort((a, b) => (b.requestedAt || "").localeCompare(a.requestedAt || ""));
  const activeAdmins = activeAccounts.filter((user) => user.role === "admin");
  const pendingTarget = modal?.kind === "pending" ? users[modal.email] : null;
  const accountHistoryTarget = modal?.kind === "account-history" ? resolveAdminAccount(modal.email, users) : null;
  const accountChangeTarget = modal?.kind === "account-change" ? pendingAccountRequests.find((request) => request.id === modal.requestId) : null;
  const passwordResetTarget = modal?.kind === "password-reset" ? pendingPasswordRequests.find((request) => String(request.email).toLowerCase() === modal.email) : null;

  function closeModal(force = false) {
    if (saving && !force) return;
    setModal(null);
    setEditDraft(null);
    setTemporaryPassword("");
    setPasswordConfirmation("");
    setFormError("");
  }

  function saveUsers(nextUsers) {
    localStorage.setItem(USERS_KEY, JSON.stringify(nextUsers));
    setUsers(nextUsers);
  }

  function saveAccountRequests(next) {
    localStorage.setItem(ACCOUNT_REQUESTS_KEY, JSON.stringify(next));
    setAccountRequests(next);
  }

  function openEdit(email) {
    const account = accounts.find((item) => item.email.toLowerCase() === String(email).toLowerCase());
    if (!account) return;
    setFormError("");
    setEditDraft({ email: account.email, name: account.name || "", newEmail: account.email, role: account.role, password: "", pin: "", pinConfirmation: "" });
    setModal({ kind: "edit" });
  }

  function openReview(kind, value) {
    setFormError("");
    setModal(kind === "pending" ? { kind, email: String(value).toLowerCase() } : { kind, requestId: value });
  }

  function openAccountHistory(email) {
    setModal({ kind: "account-history", email: String(email || "").toLowerCase() });
  }

  function openPasswordReset(email) {
    const normalizedEmail = String(email || "").toLowerCase();
    setUsers(readUsers());
    setPasswordRequests(readRequests(PASSWORD_REQUESTS_KEY));
    setTemporaryPassword("");
    setPasswordConfirmation("");
    setFormError("");
    setModal({ kind: "password-reset", email: normalizedEmail });
  }

  function deleteAccount(email) {
    const normalized = String(email).toLowerCase();
    const user = users[normalized] || window.WebKasirAuth?.demoUsers?.[normalized];
    if (!user || !window.confirm(`Hapus akun ${user.name || normalized}? Akun ini tidak bisa masuk lagi.`)) return;
    const nextUsers = { ...users };
    if (window.WebKasirAuth?.demoUsers?.[normalized]) nextUsers[normalized] = { ...window.WebKasirAuth.demoUsers[normalized], deleted: true };
    else delete nextUsers[normalized];
    saveUsers(nextUsers);
    onToast(`Akun ${user.name || normalized} dihapus.`);
  }

  function approvePendingAccount(email) {
    const normalized = String(email).toLowerCase();
    const user = users[normalized];
    if (!user || user.approved !== false || !["pemilik", "karyawan"].includes(user.role)) return;
    saveUsers({ ...users, [normalized]: { ...user, approved: true } });
    closeModal();
    onToast(`Akun ${user.name || email} sudah diverifikasi.`);
  }

  async function requestAdminRecovery(type) {
    const email = String(session.email || "").toLowerCase();
    const account = resolveAdminAccount(email, users);
    if (!account || account.user.role !== "admin") return setFormError("Akun Admin tidak ditemukan.");
    const requests = readRequests(ADMIN_RECOVERY_KEY);
    if (!requests.some((item) => item.email === email && item.type === type && item.status === "pending")) {
      requests.push({ id: `ADMIN-REC-${Date.now()}`, type, email, name: account.user.name || "Admin", role: "admin", requestedAt: new Date().toISOString(), status: "pending" });
      try {
        await window.WebKasirSync.saveShared(ADMIN_RECOVERY_KEY, requests);
      } catch (error) {
        setFormError(error.message || "Permintaan belum tersimpan. Coba lagi saat server kasir terhubung.");
        return;
      }
    }
    setFormError("Permintaan lupa PIN dikirim ke Pemilik untuk verifikasi.");
  }

  async function toggleFrozen(email) {
    const normalized = String(email).toLowerCase();
    const user = users[normalized] || window.WebKasirAuth?.demoUsers?.[normalized];
    if (!user || user.deleted || normalized === String(session.email || "").toLowerCase()) return;
    if (user.role === "admin" && user.frozen !== true && activeAdmins.length <= 1) return onToast("Admin terakhir tidak bisa dibekukan atau dihapus.");
    const frozen = user.frozen !== true;
    const updated = { ...user, approved: true, frozen };
    try {
      if (!updated.passwordHash && updated.defaultPassword) {
        Object.assign(updated, await window.WebKasirAuth.createPasswordRecord(updated.defaultPassword));
        window.WebKasirAuth.addPasswordHistory(updated, "Akun demo dimigrasikan");
      }
      delete updated.defaultPassword;
      saveUsers({ ...users, [normalized]: updated });
      onToast(frozen ? `Akun ${user.name || normalized} dibekukan.` : `Akun ${user.name || normalized} diaktifkan kembali.`);
    } catch (error) { onToast(error.message || "Status akun belum dapat diperbarui."); }
  }

  async function submitEdit(event) {
    event.preventDefault();
    if (!editDraft) return;
    setFormError("");
    const email = editDraft.email.toLowerCase();
    const newEmail = editDraft.newEmail.trim().toLowerCase();
    const name = editDraft.name.trim();
    const { role, password, pin, pinConfirmation } = editDraft;
    const current = users[email] || accounts.find((account) => account.email.toLowerCase() === email);
    if (!current || !name) return setFormError("Nama wajib diisi.");
    if (!EMAIL_PATTERN.test(newEmail)) return setFormError("Masukkan email yang valid.");
    if (newEmail !== email && ((users[newEmail] && !users[newEmail].deleted) || window.WebKasirAuth?.demoUsers?.[newEmail])) return setFormError("Email tersebut sudah digunakan akun lain.");
    if (!Object.hasOwn(ROLE_LABELS, role)) return setFormError("Role tidak valid.");
    if (password && password.length < 6) return setFormError("Kata sandi minimal 6 karakter.");
    if (pin && !/^[0-9]{6}$/.test(pin)) return setFormError("PIN Admin harus terdiri dari 6 angka.");
    if (pin !== pinConfirmation) return setFormError("Konfirmasi PIN Admin tidak sama.");
    if (role === "admin" && current.role !== "admin" && !pin) return setFormError("Buat PIN 6 angka untuk akun yang akan dijadikan Admin.");
    if (current.role === "admin" && role !== "admin" && current.approved !== false && current.frozen !== true && activeAdmins.length <= 1) return setFormError("Role admin terakhir tidak dapat diubah.");

    setSaving(true);
    try {
      if (current.role === "admin" || role === "admin") {
        const requests = readRequests(ADMIN_RECOVERY_KEY);
        if (requests.some((request) => request.type === "account-change" && request.email === email && request.status === "pending")) return setFormError("Masih ada permintaan perubahan akun Admin yang menunggu persetujuan Pemilik.");
        const newPasswordRecord = password ? await window.WebKasirAuth.createPasswordRecord(password) : null;
        const newPinRecord = pin ? await window.WebKasirAuth.createPinRecord(pin) : null;
        requests.push({ id: `ADMIN-EDIT-${Date.now()}`, type: "account-change", email, oldEmail: email, newEmail, oldName: current.name || "—", newName: name, oldRole: current.role, newRole: role, name: current.name || "Admin", role: "admin", newPasswordRecord, newPinRecord, requestedAt: new Date().toISOString(), requestedBy: session.email || "admin", status: "pending" });
        await window.WebKasirSync.saveShared(ADMIN_RECOVERY_KEY, requests);
        closeModal(true);
        onToast("Perubahan akun Admin dikirim ke Pemilik untuk persetujuan.");
        return;
      }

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
      const nextUsers = { ...users };
      if (newEmail !== email) {
        nextUsers[email] = { deleted: true };
        nextUsers[newEmail] = updated;
      } else nextUsers[email] = updated;
      saveUsers(nextUsers);
      if (email === String(session.email || "").toLowerCase()) {
        const nextSession = { ...session, name, role, email: newEmail };
        localStorage.setItem("webkasir_session", JSON.stringify(nextSession));
        onSessionChange(nextSession);
        if (localStorage.getItem("webkasir_email")?.toLowerCase() === email) localStorage.setItem("webkasir_email", newEmail);
        window.dispatchEvent(new CustomEvent("accountnamechange", { detail: { name } }));
        window.dispatchEvent(new CustomEvent("accountemailchange", { detail: { email: newEmail } }));
      }
      closeModal(true);
      onToast("Nama, email, role, dan perubahan kata sandi berhasil disimpan.");
    } catch (error) {
      setFormError(error.message || "Perubahan akun gagal disimpan.");
    } finally { setSaving(false); }
  }

  async function rejectAccountChange(requestId) {
    const latestRequests = readRequests(ACCOUNT_REQUESTS_KEY);
    const request = latestRequests.find((item) => item.id === requestId && item.status === "pending");
    if (!request) return;
    const next = latestRequests.map((item) => item.id === requestId
      ? { ...item, status: "rejected", reviewedAt: new Date().toISOString(), reviewedBy: session.email || "admin", reviewedByRole: "admin", reviewNote: "Silakan hubungi Pemilik atau Admin untuk informasi lebih lanjut." }
      : item);
    localStorage.setItem(ACCOUNT_REQUESTS_KEY, JSON.stringify(next));
    setAccountRequests(next);
    try {
      await window.WebKasirSync.saveShared(ACCOUNT_REQUESTS_KEY, next);
      onToast("Permintaan perubahan akun ditolak.");
    } catch (error) {
      onToast(error.message || "Keputusan belum tersimpan. Coba lagi saat server kasir terhubung.");
    }
  }

  async function approveAccountChange(request) {
    const latestRequests = readRequests(ACCOUNT_REQUESTS_KEY);
    request = latestRequests.find((item) => item.id === request.id && item.status === "pending");
    if (!request) return onToast("Permintaan ini sudah diverifikasi atau ditutup.");
    const resolved = resolveAdminAccount(request.email, users);
    const account = resolved?.user;
    const currentEmail = resolved?.email || String(request.email || "").toLowerCase();
    if (!account || account.deleted) return setFormError("Akun pemohon tidak ditemukan di akun aktif maupun riwayat emailnya.");
    if (!["pemilik", "karyawan"].includes(account.role) || !["pemilik", "karyawan"].includes(request.role)) return setFormError("Perubahan hanya dapat disetujui untuk akun pemilik atau karyawan.");
    const nextUsers = { ...users };
    const updated = { ...account };
    if (request.type === "email") {
      const newEmail = String(request.newEmail || "").trim().toLowerCase();
      if (!EMAIL_PATTERN.test(newEmail)) return setFormError("Alamat email baru tidak valid.");
      const targetAccount = resolveAdminAccount(newEmail, users);
      if (newEmail !== currentEmail && targetAccount && targetAccount.email !== currentEmail) return setFormError("Email baru sudah digunakan akun lain.");
      if (newEmail !== currentEmail) {
        if (!Array.isArray(updated.emailHistory)) updated.emailHistory = [];
        if (!updated.emailHistory.some((entry) => entry.email === currentEmail)) window.WebKasirAuth.addEmailHistory(updated, currentEmail, "Email sebelum perubahan");
        window.WebKasirAuth.addEmailHistory(updated, newEmail, "Email disetujui Admin");
        if (request.migrationPasswordRecord && !updated.passwordHash) Object.assign(updated, request.migrationPasswordRecord);
        delete updated.defaultPassword;
        nextUsers[currentEmail] = { deleted: true };
        if (String(request.email).toLowerCase() !== currentEmail) nextUsers[String(request.email).toLowerCase()] = { deleted: true };
        nextUsers[newEmail] = updated;
      }
    } else if (request.type === "password") {
      if (!request.newPasswordRecord?.passwordHash || !request.newPasswordRecord?.passwordSalt) return setFormError("Data permintaan kata sandi tidak lengkap.");
      Object.assign(updated, request.newPasswordRecord);
      delete updated.defaultPassword;
      window.WebKasirAuth.addPasswordHistory(updated, "Perubahan kata sandi disetujui Admin");
      nextUsers[currentEmail] = updated;
    } else return;

    const nextRequests = latestRequests.map((item) => item.id === request.id
      ? { ...item, status: "approved", reviewedAt: new Date().toISOString(), reviewedBy: session.email || "admin", reviewedByRole: "admin", resolvedEmail: request.type === "email" ? request.newEmail : currentEmail }
      : item);
    saveUsers(nextUsers);
    localStorage.setItem(ACCOUNT_REQUESTS_KEY, JSON.stringify(nextRequests));
    setAccountRequests(nextRequests);
    await Promise.all([
      window.WebKasirSync.saveShared(USERS_KEY, nextUsers),
      window.WebKasirSync.saveShared(ACCOUNT_REQUESTS_KEY, nextRequests),
    ]);
    closeModal();
    onToast(request.type === "email" ? "Perubahan email terverifikasi dan diterapkan." : "Perubahan kata sandi terverifikasi dan diterapkan.");
  }

  async function submitPasswordReset(event) {
    event.preventDefault();
    if (!passwordResetTarget) return;
    setFormError("");
    const email = String(passwordResetTarget.email).toLowerCase();
    if (temporaryPassword.length < 6) return setFormError("Kata sandi sementara minimal 6 karakter.");
    if (temporaryPassword !== passwordConfirmation) return setFormError("Konfirmasi kata sandi sementara tidak sama.");
    const latestRequests = readRequests(PASSWORD_REQUESTS_KEY);
    const request = latestRequests.find((item) => String(item.email).toLowerCase() === email && item.status === "pending");
    const account = resolveAdminAccount(email, users);
    if (!request || !account) return setFormError("Permintaan atau akun tidak ditemukan.");
    setSaving(true);
    try {
      const updatedUser = { ...account.user };
      delete updatedUser.defaultPassword;
      Object.assign(updatedUser, await window.WebKasirAuth.createPasswordRecord(temporaryPassword));
      window.WebKasirAuth.addPasswordHistory(updatedUser, "Reset oleh admin setelah verifikasi");
      const nextUsers = { ...users, [account.email]: updatedUser };
      const nextRequests = latestRequests.map((item) => item.id === request.id && item.status === "pending"
        ? { ...item, status: "completed", resolvedAt: new Date().toISOString(), resolvedBy: session.email || "admin", resolvedEmail: account.email }
        : item);
      saveUsers(nextUsers);
      localStorage.setItem(PASSWORD_REQUESTS_KEY, JSON.stringify(nextRequests));
      setPasswordRequests(nextRequests);
      await Promise.all([
        window.WebKasirSync.saveShared(USERS_KEY, nextUsers),
        window.WebKasirSync.saveShared(PASSWORD_REQUESTS_KEY, nextRequests),
      ]);
      closeModal(true);
      onToast("Kata sandi direset. Berikan sandi sementara kepada pengguna secara terpisah.");
    } catch (error) { setFormError(error.message || "Kata sandi belum dapat direset."); }
    finally { setSaving(false); }
  }

  const setEditField = (key, value) => setEditDraft((current) => ({ ...current, [key]: value, ...(key === "role" && value !== "admin" ? { pin: "", pinConfirmation: "" } : {}) }));
  const roleLabel = (role) => ROLE_LABELS[role] || "—";

  return (
    <main className="content admin-page" id="akun">
      <section className="owner-panel admin-all-requests" aria-labelledby="requestsTitle">
        <header className="owner-panel-heading"><div><h2 id="requestsTitle">Permintaan akun</h2><p>Tinjau perubahan akun, pemulihan kata sandi, dan pendaftaran baru.</p></div></header>
        <SupabaseAuthApprovalQueue onToast={onToast} />
        <RequestGroup title="Permintaan akun dan sandi" description="Permintaan dari akun Karyawan dapat disetujui oleh Admin atau Pemilik; satu persetujuan langsung memverifikasi permintaan." count={`${pendingCredentialRequests.length.toLocaleString("id-ID")} permintaan`}>
          {pendingCredentialRequests.length ? pendingCredentialRequests.map((request, index) => {
            const email = String(request.email || "").toLowerCase();
            const account = resolveAdminAccount(email, users);
            const isPasswordReset = request.requestSource === "password-reset";
            const label = isPasswordReset ? "Lupa kata sandi" : request.type === "email" ? "Perubahan email" : "Perubahan kata sandi";
            return <article className="admin-pending-card admin-change-request" key={`${request.requestSource}-${request.id || `${email}-${request.requestedAt || index}`}`}><span className="employee-avatar">{isPasswordReset ? "?" : request.type === "email" ? "@" : "••"}</span><span className="admin-pending-identity"><b>{request.name || account?.user.name || email} · {label}</b><small>{email}{account && account.email !== email ? ` · akun kini ${account.email}` : ""} · {request.role || account?.user.role || ""} · {requestDate(request.requestedAt)}</small>{isPasswordReset ? <small>Verifikasi identitas sebelum reset sandi. Sandi tidak ditampilkan.</small> : request.type === "email" ? <small>Email baru: {request.newEmail}</small> : <small>Kata sandi baru menunggu verifikasi. Kata sandi tidak ditampilkan.</small>}{isPasswordReset && !account && <small className="account-settings-error">Akun belum ditemukan di daftar akun, jadi reset belum bisa diproses.</small>}</span>{isPasswordReset ? <><button type="button" className="owner-primary-btn" onClick={() => openPasswordReset(email)}>Reset</button><button type="button" className="admin-delete-btn" onClick={async () => {
              const latestRequests = readRequests(PASSWORD_REQUESTS_KEY);
              const next = latestRequests.map((item) => item.id === request.id && item.status === "pending" ? { ...item, status: "closed", resolvedAt: new Date().toISOString(), resolvedBy: session.email || "admin" } : item);
              localStorage.setItem(PASSWORD_REQUESTS_KEY, JSON.stringify(next));
              setPasswordRequests(next);
              try { await window.WebKasirSync.saveShared(PASSWORD_REQUESTS_KEY, next); }
              catch (error) { onToast(error.message || "Permintaan belum tersimpan. Coba lagi saat server kasir terhubung."); }
            }}>Tutup</button></> : <><button type="button" className="owner-primary-btn" onClick={() => openReview("account-change", request.id)}>Setujui</button><button type="button" className="admin-delete-btn" onClick={() => rejectAccountChange(request.id)}>Tolak</button></>}</article>;
          }) : <p className="employee-empty">Tidak ada permintaan akun atau sandi.</p>}
        </RequestGroup>
        <RequestGroup title="Perlu verifikasi" description="Verifikasi akun pemilik atau karyawan yang baru mendaftar." count={`${pendingAccounts.length.toLocaleString("id-ID")} akun`}>
          {pendingAccounts.length ? pendingAccounts.map((user) => {
            const initials = String(user.name || "A").trim().split(/\s+/).map((word) => word[0]).join("").slice(0, 2).toUpperCase();
            return <article className="admin-pending-card" key={user.email}><span className="employee-avatar">{initials}</span><span className="admin-pending-identity"><b>{user.name || "Akun baru"}</b><small>{user.email}</small><button type="button" className="admin-history-trigger" onClick={() => openAccountHistory(user.email)}>Lihat riwayat</button></span><span className="admin-role-tag">{roleLabel(user.role)}</span><button type="button" className="admin-state-btn" onClick={() => openEdit(user.email)}>Edit</button><button type="button" className="owner-primary-btn" onClick={() => openReview("pending", user.email)}>Verifikasi</button><button type="button" className="admin-delete-btn" onClick={() => deleteAccount(user.email)}>Hapus</button></article>;
          }) : <p className="employee-empty">Tidak ada akun baru yang menunggu verifikasi.</p>}
        </RequestGroup>
      </section>

      <section className="owner-panel admin-accounts-panel" aria-labelledby="accountsTitle">
        <header className="owner-panel-heading"><div><h2 id="accountsTitle">Daftar akun</h2><p>Akun yang disetujui, termasuk akun yang sedang dibekukan.</p></div><span>{approvedAccounts.length.toLocaleString("id-ID")} akun</span></header>
        <Tabel columns={["NAMA", "EMAIL", "PERAN", "STATUS", "AKSI"]} ariaLabel="Daftar akun">
          <tbody>{approvedAccounts.length ? approvedAccounts.map((user) => {
            const email = user.email.toLowerCase();
            const isCurrentUser = email === String(session.email || "").toLowerCase();
            const isOnlyActiveAdmin = user.role === "admin" && activeAdmins.length <= 1;
            const protectedAccount = isCurrentUser || (user.frozen !== true && isOnlyActiveAdmin);
            return <tr key={email}><td><b>{user.name || "—"}</b></td><td>{email}<br /><button type="button" className="admin-history-trigger" onClick={() => openAccountHistory(email)}>Lihat riwayat</button></td><td>{roleLabel(user.role)}</td><td>{user.frozen === true ? <span className="admin-frozen-status">Dibekukan</span> : <span className="admin-active-status">Aktif</span>}</td><td><div className="admin-account-actions"><button type="button" className="admin-state-btn" onClick={() => openEdit(email)}>Edit</button>{protectedAccount ? <span className="admin-self-note">{isCurrentUser ? "Akun Anda" : "Admin terakhir"}</span> : <><button type="button" className="admin-state-btn" onClick={() => toggleFrozen(email)}>{user.frozen === true ? "Aktifkan" : "Bekukan"}</button><button type="button" className="admin-delete-btn" onClick={() => {
              if (user.role === "admin" && user.frozen !== true && activeAdmins.length <= 1) return onToast("Admin terakhir tidak bisa dibekukan atau dihapus.");
              deleteAccount(email);
            }}>Hapus</button></>}</div></td></tr>;
          }) : <tr><td colSpan="5" className="history-empty">Belum ada akun yang disetujui.</td></tr>}</tbody>
        </Tabel>
      </section>

      {modal?.kind === "pending" && pendingTarget && <AdminModal title="Tinjau pendaftaran akun" description="Periksa identitas akun sebelum memberikan akses." onClose={closeModal}>
        <SummaryRows rows={[["Nama", pendingTarget.name], ["Email", modal.email], ["Role yang diminta", roleLabel(pendingTarget.role)], ...(pendingTarget.emailHistory?.find((entry) => entry.action === "Pendaftaran")?.date ? [["Waktu pendaftaran", requestDate(pendingTarget.emailHistory.find((entry) => entry.action === "Pendaftaran").date)]] : [])]} />
        <p className="admin-review-warning">Menyetujui pendaftaran akan mengaktifkan akun ini dan memberi akses sesuai role yang diminta.</p><footer className="owner-dialog-actions"><button type="button" className="owner-outline-btn" onClick={closeModal}>Batal</button><button type="button" className="owner-primary-btn" onClick={() => approvePendingAccount(modal.email)}>Verifikasi akun</button></footer>
      </AdminModal>}

      {modal?.kind === "account-history" && accountHistoryTarget && <AdminModal title="Riwayat akun" description={`${accountHistoryTarget.user.name || "Akun"} · ${accountHistoryTarget.email}`} onClose={closeModal} className="admin-history-modal">
        <AccountHistory user={accountHistoryTarget.user} currentEmail={accountHistoryTarget.email} />
        <footer className="owner-dialog-actions"><button type="button" className="owner-outline-btn" onClick={closeModal}>Tutup</button></footer>
      </AdminModal>}

      {modal?.kind === "account-change" && accountChangeTarget && (() => {
        const request = accountChangeTarget;
        const resolved = resolveAdminAccount(request.email, users);
        const details = request.type === "email"
          ? [["Email akun saat ini", resolved?.email || request.email], ...(resolved && resolved.email !== String(request.email).toLowerCase() ? [["Email saat permintaan", request.email]] : []), ["Email baru", request.newEmail]]
          : [["Kata sandi", "Kata sandi memenuhi kriteria"]];
        return <AdminModal title="Tinjau perubahan akun" description="Periksa detail sebelum menyetujui permintaan." onClose={closeModal}>
          <SummaryRows rows={[["Jenis permintaan", request.type === "email" ? "Perubahan email" : "Perubahan kata sandi"], ["Nama pemohon", request.name], ["Role", request.role], ...details]} />
          <p className="account-settings-error" role="alert">{formError}</p><footer className="owner-dialog-actions"><button type="button" className="owner-outline-btn" onClick={closeModal}>Batal</button><button type="button" className="owner-primary-btn" disabled={saving} onClick={() => approveAccountChange(request)}>{saving ? "Menyimpan..." : "Setujui perubahan"}</button></footer>
        </AdminModal>;
      })()}

      {modal?.kind === "password-reset" && passwordResetTarget && (() => {
        const account = resolveAdminAccount(passwordResetTarget.email, users);
        return <AdminModal title="Reset kata sandi" description="Pastikan identitas pengguna sudah diverifikasi sebelum melanjutkan." onClose={closeModal} initialFocus>
          <SummaryRows rows={[["Nama akun", account?.user.name], ["Email", account?.email]]} />
          <form className="admin-action-form" onSubmit={submitPasswordReset}>
            <label className="owner-form-field">Kata sandi sementara<input type="password" autoComplete="new-password" minLength="6" required value={temporaryPassword} onChange={(event) => setTemporaryPassword(event.target.value)} /></label>
            <label className="owner-form-field">Ulangi kata sandi sementara<input type="password" autoComplete="new-password" minLength="6" required value={passwordConfirmation} onChange={(event) => setPasswordConfirmation(event.target.value)} /></label>
            <p className="admin-edit-note">Kata sandi minimal 6 karakter. Sampaikan kata sandi sementara kepada pengguna melalui jalur terpisah.</p><p className="account-settings-error" role="alert">{account ? formError : "Akun tidak ditemukan pada daftar tersinkron. Periksa email atau data akun terlebih dahulu."}</p>
            <footer className="owner-dialog-actions"><button className="owner-outline-btn" type="button" onClick={closeModal}>Batal</button><button className="owner-primary-btn" type="submit" disabled={!account || saving}>{saving ? "Menyimpan..." : "Reset"}</button></footer>
          </form>
        </AdminModal>;
      })()}

      {modal?.kind === "edit" && editDraft && <AdminModal title="Edit akun" description={editDraft.email} onClose={closeModal} initialFocus>
        <form className="admin-action-form" onSubmit={submitEdit}>
          <label className="owner-form-field">Nama<input name="name" value={editDraft.name} maxLength="80" required onChange={(event) => setEditField("name", event.target.value)} /></label>
          <label className="owner-form-field">Email<input name="email" type="email" value={editDraft.newEmail} required onChange={(event) => setEditField("newEmail", event.target.value)} /></label>
          <label className="owner-form-field">Role<select name="role" value={editDraft.role} required onChange={(event) => setEditField("role", event.target.value)}>{Object.entries(ROLE_LABELS).map(([value, label]) => <option value={value} key={value}>{label}</option>)}</select></label>
          <label className="owner-form-field">Kata sandi baru<input name="password" type="password" autoComplete="new-password" minLength="6" placeholder="Kosongkan jika tidak ingin mengubah" value={editDraft.password} onChange={(event) => setEditField("password", event.target.value)} /></label>
          {editDraft.role === "admin" && <><label className="owner-form-field">PIN Admin baru<input name="adminPin" type="password" inputMode="numeric" pattern="[0-9]{6}" maxLength="6" autoComplete="new-password" placeholder="Kosongkan jika tidak ingin mengubah" value={editDraft.pin} onChange={(event) => setEditField("pin", event.target.value)} /></label><label className="owner-form-field">Ulangi PIN Admin baru<input name="adminPinConfirmation" type="password" inputMode="numeric" pattern="[0-9]{6}" maxLength="6" autoComplete="new-password" placeholder="Ulangi PIN baru" value={editDraft.pinConfirmation} onChange={(event) => setEditField("pinConfirmation", event.target.value)} /></label></>}
          <p className="admin-edit-note">Kata sandi minimal 6 karakter. PIN Admin harus 6 angka. Perubahan yang melibatkan akun Admin perlu persetujuan Pemilik.</p><p className="account-settings-error" role="alert">{formError}</p>
          <footer className="owner-dialog-actions"><button className="owner-outline-btn" type="button" onClick={closeModal}>Batal</button><button className="owner-primary-btn" type="submit" disabled={saving}>{saving ? "Menyimpan..." : "Simpan perubahan"}</button></footer>
        </form>
      </AdminModal>}
    </main>
  );
}

function AdminApp() {
  const [session, setSession] = useState(readSession);
  const [runtimeReady, setRuntimeReady] = useState(false);
  const [runtimeStatus, setRuntimeStatus] = useState("Menyiapkan halaman admin...");
  const [runtimeError, setRuntimeError] = useState("");
  const [pin, setPin] = useState("");
  const [pinError, setPinError] = useState("");
  const [pinRequestSent, setPinRequestSent] = useState(false);
  const [pinSubmitting, setPinSubmitting] = useState(false);
  const [unlocked, setUnlocked] = useState(false);
  const [toast, setToast] = useState("");

  useEffect(() => {
    let active = true;
    document.body.classList.add("admin-pin-locked");
    (async () => {
      try {
        await loadSyncRuntime();
        const auth = await getCurrentAuthProfile();
        const profile = auth?.profile;
        if (!profile || profile.role !== "admin" || !profile.approved || profile.frozen) {
          window.location.replace("#/login");
          return;
        }
        await loadAuthRuntime();
        const currentSession = readSession();
        const nextSession = { ...currentSession, email: profile.email, role: profile.role, name: profile.name || currentSession.name };
        localStorage.setItem("webkasir_session", JSON.stringify(nextSession));
        if (active) {
          setSession(nextSession);
          setRuntimeReady(true);
          setRuntimeStatus("Halaman siap. Masukkan PIN untuk melanjutkan.");
        }
      } catch (error) {
        if (active) {
          setRuntimeError(error.message || "Halaman admin belum dapat dimuat.");
          setRuntimeStatus(error.message || "Halaman admin belum dapat dimuat.");
        }
      }
    })();
    return () => { active = false; document.body.classList.remove("admin-pin-locked"); };
  }, []);

  useEffect(() => {
    if (!toast) return undefined;
    const timer = window.setTimeout(() => setToast(""), 2600);
    return () => window.clearTimeout(timer);
  }, [toast]);

  useEffect(() => {
    if (runtimeReady && !unlocked) document.getElementById("adminPinInput")?.focus();
  }, [runtimeReady, unlocked]);

  async function submitPin(event) {
    event.preventDefault();
    setPinError("");
    if (!runtimeReady) return setPinError(runtimeError || "Layanan akun sedang disiapkan. Coba lagi sebentar.");
    const users = readUsers();
    const account = resolveAdminAccount(session.email, users);
    const isDemo = Boolean(account && !users[account.email] && window.WebKasirAuth?.demoUsers?.[account.email]);
    if (!account || account.user.role !== "admin") return setPinError("Akun Admin tidak ditemukan.");
    setPinSubmitting(true);
    try {
      if (!await window.WebKasirAuth.verifyPin(pin, account.user, isDemo)) {
        setPinError("PIN admin tidak sesuai. Coba lagi.");
        setPin("");
        return;
      }
      document.body.classList.remove("admin-pin-locked");
      setUnlocked(true);
    } catch (error) { setPinError(error.message || "PIN admin tidak dapat diverifikasi."); }
    finally { setPinSubmitting(false); }
  }

  function requestPinRecovery() {
    const users = readUsers();
    const email = String(session.email || "").toLowerCase();
    const account = resolveAdminAccount(email, users);
    if (!account || account.user.role !== "admin") return setPinError("Akun Admin tidak ditemukan.");
    const requests = readRequests(ADMIN_RECOVERY_KEY);
    if (!requests.some((item) => item.email === email && item.type === "pin" && item.status === "pending")) {
      requests.push({ id: `ADMIN-REC-${Date.now()}`, type: "pin", email, name: account.user.name || "Admin", role: "admin", requestedAt: new Date().toISOString(), status: "pending" });
      localStorage.setItem(ADMIN_RECOVERY_KEY, JSON.stringify(requests));
    }
    setPinRequestSent(true);
    setPinError("Permintaan lupa PIN dikirim ke Pemilik untuk verifikasi.");
  }

  function showToast(message) { setToast(message); }

  return (
    <>
      <DashboardLayout role="admin" activePage="admin" onNavigate={() => {}} title="Manajemen Akun">
        <AccountManagement session={session} onSessionChange={setSession} onToast={showToast} />
      </DashboardLayout>
      {!unlocked && <AdminPinGate pin={pin} onPinChange={(value) => { setPin(value); setPinError(""); setPinRequestSent(false); }} onSubmit={submitPin} onForgot={requestPinRecovery} error={pinError} status={runtimeStatus} disabled={!runtimeReady || pinSubmitting} submitting={pinSubmitting} requestSent={pinRequestSent} />}
      <div id="toast" className={`toast${toast ? " show" : ""}`} data-testid="toast" role="status" aria-live="polite">{toast}</div>
    </>
  );
}

export default AdminApp;
