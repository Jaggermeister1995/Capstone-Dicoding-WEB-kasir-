import { useEffect, useMemo, useState } from "react";
import CloseButton from "../components/shared/ButtonClose.jsx";
import SaveButton from "../components/shared/ButtonSave.jsx";
import { loadSyncRuntime } from "../services/runtimeScripts.js";

const REQUEST_KEY = "webkasir_account_change_requests";
const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

function readSession() {
  try { return JSON.parse(localStorage.getItem("webkasir_session") || "{}"); }
  catch { return {}; }
}

function readUsers() {
  try { return JSON.parse(localStorage.getItem("webkasir_users") || "{}"); }
  catch { return {}; }
}

function readRequests() {
  try {
    const value = JSON.parse(localStorage.getItem(REQUEST_KEY) || "[]");
    return Array.isArray(value) ? value : [];
  } catch { return []; }
}

function statusMessage(request, type) {
  if (!request) return "";
  const reviewer = request.reviewedByRole === "pemilik" ? "Pemilik" : "Admin";
  const approvers = request.approverRoles?.includes("pemilik") || request.role === "karyawan" ? "Pemilik atau Admin" : "Admin";
  if (request.status === "pending") return `Menunggu verifikasi ${approvers}. Perubahan belum diterapkan.`;
  if (request.status === "approved") return type === "email" ? `Terverifikasi oleh ${reviewer}. Gunakan email ${request.newEmail} saat masuk berikutnya.` : `Terverifikasi oleh ${reviewer}. Kata sandi baru sudah aktif.`;
  if (request.status === "rejected") return `Permintaan ditolak ${reviewer}${request.reviewNote ? `: ${request.reviewNote}` : "."}`;
  return "";
}

function notify(message) {
  const toast = document.getElementById("toast");
  if (!toast) return;
  toast.textContent = message;
  toast.classList.add("show");
  window.setTimeout(() => toast.classList.remove("show"), 2400);
}

export default function AccountSettings({ onToast }) {
  const [session, setSession] = useState(readSession);
  const [users, setUsers] = useState(readUsers);
  const [requests, setRequests] = useState(readRequests);
  const [activeDialog, setActiveDialog] = useState("");
  const [noticeOpen, setNoticeOpen] = useState(false);
  const [errors, setErrors] = useState({});
  const [passwordDraft, setPasswordDraft] = useState({ current: "", next: "", confirm: "" });
  const [emailDraft, setEmailDraft] = useState({ currentPassword: "", nextEmail: "" });
  const [nameDraft, setNameDraft] = useState({ currentPassword: "", name: session.name || "" });
  const [currentPassword, setCurrentPassword] = useState("");
  const email = String(session.email || "").toLowerCase();
  const isDemo = !users[email] && Boolean(window.WebKasirAuth?.demoUsers?.[email]);
  const account = users[email] || window.WebKasirAuth?.demoUsers?.[email];

  const latestRequests = useMemo(() => {
    return Object.fromEntries(["email", "password"].map((type) => [type, requests
      .filter((request) => request.email === email && request.type === type)
      .sort((a, b) => (b.requestedAt || "").localeCompare(a.requestedAt || ""))[0]]));
  }, [requests, email]);

  useEffect(() => {
    const refresh = (event) => {
      if (!event?.key || ["webkasir_users", REQUEST_KEY, "webkasir_session"].includes(event.key)) {
        setUsers(readUsers());
        setRequests(readRequests());
        setSession(readSession());
      }
    };
    window.addEventListener("storage", refresh);
    window.addEventListener("focus", refresh);
    return () => {
      window.removeEventListener("storage", refresh);
      window.removeEventListener("focus", refresh);
    };
  }, []);

  useEffect(() => {
    if (!activeDialog && !noticeOpen) return undefined;
    document.body.classList.add("account-action-open");
    const onEscape = (event) => {
      if (event.key === "Escape") {
        setActiveDialog("");
        setNoticeOpen(false);
      }
    };
    document.addEventListener("keydown", onEscape);
    return () => {
      document.body.classList.remove("account-action-open");
      document.removeEventListener("keydown", onEscape);
    };
  }, [activeDialog, noticeOpen]);

  function openDialog(type) {
    setErrors({});
    if (type === "password") setPasswordDraft({ current: "", next: "", confirm: "" });
    if (type === "email") setEmailDraft({ currentPassword: "", nextEmail: "" });
    if (type === "name") setNameDraft({ currentPassword: "", name: session.name || "" });
    setActiveDialog(type);
  }

  async function verifyCurrentPassword(value) {
    if (!account || !window.WebKasirAuth) throw new Error("Data akun belum siap. Muat ulang halaman untuk mencoba lagi.");
    return window.WebKasirAuth.verifyPassword(value, account, isDemo);
  }

  async function saveRequest(request) {
    const sync = await loadSyncRuntime();
    const stored = readRequests();
    const next = [...stored, request];
    await sync.saveShared(REQUEST_KEY, next);
    setRequests(next);
    setActiveDialog("");
    setNoticeOpen(true);
  }

  async function submitPassword(event) {
    event.preventDefault();
    setErrors({});
    if (!account || !["pemilik", "karyawan"].includes(session.role)) return setErrors({ password: "Akun ini tidak dapat mengajukan perubahan kata sandi." });
    const pending = requests.some((request) => request.email === email && request.type === "password" && request.status === "pending");
    if (pending) return setErrors({ password: "Permintaan perubahan kata sandi Anda masih menunggu persetujuan Admin." });
    if (passwordDraft.next.length < 6) return setErrors({ password: "Kata sandi baru minimal 6 karakter." });
    if (passwordDraft.next !== passwordDraft.confirm) return setErrors({ password: "Ulangi kata sandi baru dengan benar." });
    try {
      if (!await verifyCurrentPassword(passwordDraft.current)) return setErrors({ password: "Kata sandi saat ini tidak sesuai." });
      const newPasswordRecord = await window.WebKasirAuth.createPasswordRecord(passwordDraft.next);
      await saveRequest({ id: crypto.randomUUID?.() || `${Date.now()}-${Math.random().toString(36).slice(2)}`, type: "password", email, name: session.name || account.name || email, role: session.role, approverRoles: session.role === "karyawan" ? ["pemilik", "admin"] : ["admin"], newPasswordRecord, requestedAt: new Date().toISOString(), status: "pending" });
    } catch (error) { setErrors({ password: error.message || "Permintaan belum dapat dikirim." }); }
  }

  async function submitEmail(event) {
    event.preventDefault();
    setErrors({});
    if (!account || !["pemilik", "karyawan"].includes(session.role)) return setErrors({ email: "Akun ini tidak dapat mengajukan perubahan email." });
    const oldEmail = email;
    const newEmail = emailDraft.nextEmail.trim().toLowerCase();
    if (!EMAIL_PATTERN.test(newEmail)) return setErrors({ email: "Masukkan email baru yang valid." });
    if (newEmail === oldEmail) return setErrors({ email: "Gunakan email yang berbeda dari email saat ini." });
    if ((users[newEmail] && !users[newEmail].deleted) || window.WebKasirAuth?.demoUsers?.[newEmail]) return setErrors({ email: "Email tersebut sudah digunakan akun lain." });
    if (requests.some((request) => request.email === oldEmail && request.type === "email" && request.status === "pending")) return setErrors({ email: "Permintaan perubahan email Anda masih menunggu persetujuan Admin." });
    try {
      if (!await verifyCurrentPassword(emailDraft.currentPassword)) return setErrors({ email: "Kata sandi saat ini tidak sesuai." });
      const migrationPasswordRecord = !account.passwordHash ? await window.WebKasirAuth.createPasswordRecord(emailDraft.currentPassword) : null;
      await saveRequest({ id: crypto.randomUUID?.() || `${Date.now()}-${Math.random().toString(36).slice(2)}`, type: "email", email: oldEmail, newEmail, name: session.name || account.name || oldEmail, role: session.role, approverRoles: session.role === "karyawan" ? ["pemilik", "admin"] : ["admin"], migrationPasswordRecord, requestedAt: new Date().toISOString(), status: "pending" });
    } catch (error) { setErrors({ email: error.message || "Permintaan belum dapat dikirim." }); }
  }

  async function submitName(event) {
    event.preventDefault();
    setErrors({});
    const name = nameDraft.name.trim();
    if (!account || !["pemilik", "karyawan"].includes(session.role)) return setErrors({ name: "Akun ini tidak dapat mengganti nama." });
    if (!name) return setErrors({ name: "Nama baru wajib diisi." });
    if (name.length > 80) return setErrors({ name: "Nama maksimal 80 karakter." });
    try {
      if (!await verifyCurrentPassword(nameDraft.currentPassword)) return setErrors({ name: "Kata sandi saat ini tidak sesuai." });
      const updated = { ...account, name };
      if (name !== String(account.name || "")) window.WebKasirAuth.addNameHistory(updated, account.name || "—", name, "Nama diubah oleh pengguna");
      if (!updated.passwordHash && updated.defaultPassword) {
        Object.assign(updated, await window.WebKasirAuth.createPasswordRecord(nameDraft.currentPassword));
        window.WebKasirAuth.addPasswordHistory(updated, "Akun demo dimigrasikan");
        delete updated.defaultPassword;
      }
      const nextUsers = { ...users, [email]: updated };
      const nextSession = { ...session, name };
      localStorage.setItem("webkasir_users", JSON.stringify(nextUsers));
      localStorage.setItem("webkasir_session", JSON.stringify(nextSession));
      setUsers(nextUsers);
      setSession(nextSession);
      window.dispatchEvent(new CustomEvent("accountnamechange", { detail: { name } }));
      setActiveDialog("");
      if (onToast) onToast("Nama akun berhasil diperbarui.");
      else notify("Nama akun berhasil diperbarui.");
    } catch (error) { setErrors({ name: error.message || "Nama belum dapat diperbarui." }); }
  }

  const requestStatus = (type) => statusMessage(latestRequests[type], type);

  return (
    <main className="content account-settings">
      <div className="account-settings-dialog">
        <div className="owner-page-heading"><div><p>Perbarui email masuk dan kata sandi akun Anda.</p></div></div>
        <div className="account-settings-actions">
          <button type="button" className="account-settings-action" onClick={() => openDialog("password")}><span className="account-settings-action-icon" aria-hidden="true">⌑</span><span><h2>Ganti kata sandi</h2><p>Permintaan diverifikasi oleh Pemilik atau Admin.</p>{requestStatus("password") && <small className="account-settings-status">{requestStatus("password")}</small>}</span></button>
          <button type="button" className="account-settings-action" onClick={() => openDialog("email")}><span className="account-settings-action-icon" aria-hidden="true">@</span><span><h2>Ganti email</h2><p>Perubahan diverifikasi oleh Pemilik atau Admin.</p>{requestStatus("email") && <small className="account-settings-status">{requestStatus("email")}</small>}</span></button>
          <button type="button" className="account-settings-action" onClick={() => openDialog("name")}><span className="account-settings-action-icon" aria-hidden="true">A</span><span><h2>Ganti nama</h2><p>Ubah nama yang ditampilkan pada akun Anda.</p></span></button>
        </div>
      </div>

      {activeDialog === "password" && <div className="account-action-modal is-open" role="presentation" onMouseDown={(event) => { if (event.target === event.currentTarget) setActiveDialog(""); }}><section className="account-action-dialog" role="dialog" aria-modal="true" aria-labelledby="changePasswordTitle"><header className="owner-dialog-heading"><div><h2 id="changePasswordTitle">Ganti kata sandi</h2><p>Perubahan akan diterapkan setelah diverifikasi Pemilik atau Admin.</p></div></header><form className="account-settings-form" onSubmit={submitPassword}><label>Kata sandi saat ini<input type="password" autoComplete="current-password" required value={passwordDraft.current} onChange={(event) => setPasswordDraft({ ...passwordDraft, current: event.target.value })} /></label><label>Kata sandi baru<input type="password" autoComplete="new-password" minLength="6" required value={passwordDraft.next} onChange={(event) => setPasswordDraft({ ...passwordDraft, next: event.target.value })} /></label><label>Ulangi kata sandi baru<input type="password" autoComplete="new-password" minLength="6" required value={passwordDraft.confirm} onChange={(event) => setPasswordDraft({ ...passwordDraft, confirm: event.target.value })} /></label><p className="account-settings-error" role="alert">{errors.password}</p><footer className="owner-dialog-actions"><CloseButton onClick={() => setActiveDialog("")}>Batal</CloseButton><SaveButton>Ajukan perubahan</SaveButton></footer></form></section></div>}

      {activeDialog === "email" && <div className="account-action-modal is-open" role="presentation" onMouseDown={(event) => { if (event.target === event.currentTarget) setActiveDialog(""); }}><section className="account-action-dialog" role="dialog" aria-modal="true" aria-labelledby="changeEmailTitle"><header className="owner-dialog-heading"><div><h2 id="changeEmailTitle">Ganti email</h2><p>Perubahan akan diterapkan setelah diverifikasi Pemilik atau Admin.</p></div></header><form className="account-settings-form" onSubmit={submitEmail}><div className="account-current-email"><small>Email saat ini</small><b>{email || "—"}</b></div><label>Kata sandi saat ini<input type="password" autoComplete="current-password" required value={emailDraft.currentPassword} onChange={(event) => setEmailDraft({ ...emailDraft, currentPassword: event.target.value })} /></label><label>Email baru<input type="email" autoComplete="email" placeholder="contoh@email.com" required value={emailDraft.nextEmail} onChange={(event) => setEmailDraft({ ...emailDraft, nextEmail: event.target.value })} /></label><p className="account-settings-error" role="alert">{errors.email}</p><footer className="owner-dialog-actions"><CloseButton onClick={() => setActiveDialog("")}>Batal</CloseButton><SaveButton>Ajukan perubahan</SaveButton></footer></form></section></div>}

      {activeDialog === "name" && <div className="account-action-modal is-open" role="presentation" onMouseDown={(event) => { if (event.target === event.currentTarget) setActiveDialog(""); }}><section className="account-action-dialog" role="dialog" aria-modal="true" aria-labelledby="changeNameTitle"><header className="owner-dialog-heading"><div><h2 id="changeNameTitle">Ganti nama</h2><p>Masukkan nama yang akan ditampilkan pada akun.</p></div></header><form className="account-settings-form" onSubmit={submitName}><label>Nama baru<input type="text" maxLength="80" autoComplete="name" required value={nameDraft.name} onChange={(event) => setNameDraft({ ...nameDraft, name: event.target.value })} /></label><label>Kata sandi saat ini<input type="password" autoComplete="current-password" required value={nameDraft.currentPassword} onChange={(event) => setNameDraft({ ...nameDraft, currentPassword: event.target.value })} /></label><p className="account-settings-error" role="alert">{errors.name}</p><footer className="owner-dialog-actions"><CloseButton onClick={() => setActiveDialog("")}>Batal</CloseButton><SaveButton>Simpan nama</SaveButton></footer></form></section></div>}

      {noticeOpen && <div className="account-notice-modal is-open"><section className="account-notice-dialog" role="dialog" aria-modal="true" aria-labelledby="accountNoticeTitle"><span className="account-notice-check" aria-hidden="true">✓</span><h2 id="accountNoticeTitle">Permintaan terkirim</h2><p>Perubahan menunggu verifikasi Pemilik atau Admin. Salah satu persetujuan akan langsung mengaktifkan perubahan.</p><button className="owner-primary-btn" type="button" onClick={() => setNoticeOpen(false)}>OK</button></section></div>}
    </main>
  );
}
