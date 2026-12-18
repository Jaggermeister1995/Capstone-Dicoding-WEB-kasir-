import { useEffect, useState } from "react";
import CloseButton from "../components/shared/ButtonClose.jsx";
import SaveButton from "../components/shared/ButtonSave.jsx";
import { getCurrentAuthProfile, listCredentialChangeRequests, submitCredentialChangeRequest, updateOwnProfileName } from "../services/supabaseAuth.js";
import { reportAppError } from "../services/serviceErrors.js";

const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

function readSession() {
  try { return JSON.parse(localStorage.getItem("webkasir_session") || "{}"); }
  catch { return {}; }
}

function notify(message) {
  const toast = document.getElementById("toast");
  if (!toast) return;
  toast.textContent = message;
  toast.classList.add("show");
  window.setTimeout(() => toast.classList.remove("show"), 2400);
}

function AccountActionIcon({ name }) {
  const paths = {
    mail: <><path d="m22 7-8.991 5.727a2 2 0 0 1-2.009 0L2 7" /><rect x="2" y="4" width="20" height="16" rx="2" /></>,
    "user-round-pen": <><path d="M2 21a8 8 0 0 1 10.821-7.487m8.557 3.113a1 1 0 0 0-3.004-3.004l-4.01 4.012a2 2 0 0 0-.506.854l-.837 2.87a.5.5 0 0 0 .62.62l2.87-.837a2 2 0 0 0 .854-.506z" /><circle cx="10" cy="8" r="5" /></>,
  };

  return <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">{paths[name]}</svg>;
}

export default function AccountSettings({ onToast, hideDescription = false }) {
  const [session, setSession] = useState(readSession);
  const [hasPendingRequest, setHasPendingRequest] = useState(false);
  const [activeDialog, setActiveDialog] = useState("");
  const [errors, setErrors] = useState({});
  const [submitting, setSubmitting] = useState(false);
  const [passwordDraft, setPasswordDraft] = useState({ current: "", next: "", confirm: "" });
  const [emailDraft, setEmailDraft] = useState({ currentPassword: "", nextEmail: "" });
  const [nameDraft, setNameDraft] = useState({ currentPassword: "", name: session.name || "" });
  const email = String(session.email || "").toLowerCase();

  async function refreshRequests() {
    try {
      const nextRequests = await listCredentialChangeRequests();
      const list = Array.isArray(nextRequests) ? nextRequests : [];
      const isAdmin = session.role === "admin";
      const ownRequests = list.filter((item) => item.role === session.role && String(item.email || "").toLowerCase() === email);
      setHasPendingRequest(ownRequests.some((item) => item.status === "pending"));
      const approvedEmail = list.find((item) => item.type === "email" && item.status === "approved");
      const approvedName = isAdmin ? ownRequests.find((item) => item.type === "name" && item.status === "approved") : null;
      const currentSession = readSession();
      if ((approvedEmail?.newEmail && approvedEmail.newEmail.toLowerCase() !== String(currentSession.email || "").toLowerCase())
        || (approvedName?.newName && approvedName.newName !== String(currentSession.name || ""))) {
        const auth = await getCurrentAuthProfile().catch(() => null);
        if (auth?.profile) {
          const nextSession = { name: auth.profile.name || auth.profile.email, role: auth.profile.role, email: auth.profile.email };
          localStorage.setItem("webkasir_session", JSON.stringify(nextSession));
          setSession(nextSession);
        }
      }
    } catch {}
  }

  useEffect(() => {
    void refreshRequests();
    const refreshSession = (event) => {
      if (!event?.key || event.key === "webkasir_session") {
        setSession(readSession());
      }
      void refreshRequests();
    };
    window.addEventListener("storage", refreshSession);
    window.addEventListener("focus", refreshSession);
    document.addEventListener("visibilitychange", refreshSession);
    return () => {
      window.removeEventListener("storage", refreshSession);
      window.removeEventListener("focus", refreshSession);
      document.removeEventListener("visibilitychange", refreshSession);
    };
  }, []);

  useEffect(() => {
    if (!hasPendingRequest) return undefined;
    const timer = window.setInterval(() => {
      if (document.visibilityState !== "hidden") void refreshRequests();
    }, 5000);
    return () => window.clearInterval(timer);
  }, [hasPendingRequest]);

  useEffect(() => {
    if (!activeDialog) return undefined;
    document.body.classList.add("account-action-open");
    const onEscape = (event) => {
      if (event.key === "Escape") {
        setActiveDialog("");
      }
    };
    document.addEventListener("keydown", onEscape);
    return () => {
      document.body.classList.remove("account-action-open");
      document.removeEventListener("keydown", onEscape);
    };
  }, [activeDialog]);

  function openDialog(type) {
    setErrors({});
    if (type === "password") setPasswordDraft({ current: "", next: "", confirm: "" });
    if (type === "email") setEmailDraft({ currentPassword: "", nextEmail: "" });
    if (type === "name") setNameDraft({ currentPassword: "", name: session.name || "" });
    setActiveDialog(type);
  }

  async function submitPassword(event) {
    event.preventDefault();
    setErrors({});
    if (passwordDraft.next.length < 8) return setErrors({ password: "Kata sandi baru minimal 8 karakter." });
    if (passwordDraft.next !== passwordDraft.confirm) return setErrors({ password: "Ulangi kata sandi baru dengan benar." });
    setSubmitting(true);
    try {
      await submitCredentialChangeRequest({
        type: "password",
        currentPassword: passwordDraft.current,
        newPassword: passwordDraft.next,
      });
      await refreshRequests();
      setActiveDialog("");
      const message = session.role === "admin"
        ? "Permintaan ganti kata sandi dikirim ke Pemilik untuk diverifikasi."
        : "Permintaan ganti kata sandi dikirim ke Admin. Kata sandi baru aktif setelah diverifikasi.";
      if (onToast) onToast(message);
      else notify(message);
    } catch (error) { reportAppError(error.message || "Permintaan belum dapat dikirim."); setErrors({ password: error.message || "Permintaan belum dapat dikirim." }); }
    finally { setSubmitting(false); }
  }

  async function submitEmail(event) {
    event.preventDefault();
    setErrors({});
    const oldEmail = email;
    const newEmail = emailDraft.nextEmail.trim().toLowerCase();
    if (!EMAIL_PATTERN.test(newEmail)) return setErrors({ email: "Masukkan email baru yang valid." });
    if (newEmail === oldEmail) return setErrors({ email: "Gunakan email yang berbeda dari email saat ini." });
    setSubmitting(true);
    try {
      await submitCredentialChangeRequest({
        type: "email",
        currentPassword: emailDraft.currentPassword,
        newEmail,
      });
      await refreshRequests();
      setActiveDialog("");
      const message = session.role === "admin"
        ? "Permintaan ganti email dikirim ke Pemilik untuk diverifikasi."
        : "Permintaan ganti email dikirim ke Admin. Email baru aktif setelah diverifikasi.";
      if (onToast) onToast(message);
      else notify(message);
    } catch (error) { reportAppError(error.message || "Permintaan belum dapat dikirim."); setErrors({ email: error.message || "Permintaan belum dapat dikirim." }); }
    finally { setSubmitting(false); }
  }

  async function submitName(event) {
    event.preventDefault();
    setErrors({});
    const name = nameDraft.name.trim();
    if (!name) return setErrors({ name: "Nama baru wajib diisi." });
    if (name.length > 80) return setErrors({ name: "Nama maksimal 80 karakter." });
    if (session.role === "admin") {
      setSubmitting(true);
      try {
        await submitCredentialChangeRequest({ type: "name", currentPassword: nameDraft.currentPassword, newName: name });
        await refreshRequests();
        setActiveDialog("");
        const message = "Permintaan ganti nama dikirim ke Pemilik untuk diverifikasi.";
        if (onToast) onToast(message);
        else notify(message);
      } catch (error) {
        reportAppError(error.message || "Permintaan belum dapat dikirim.");
        setErrors({ name: error.message || "Permintaan belum dapat dikirim." });
      } finally { setSubmitting(false); }
      return;
    }
    try {
      await updateOwnProfileName({ name, currentPassword: nameDraft.currentPassword });
      const nextSession = { ...session, name };
      localStorage.setItem("webkasir_session", JSON.stringify(nextSession));
      setSession(nextSession);
      window.dispatchEvent(new CustomEvent("accountnamechange", { detail: { name } }));
      setActiveDialog("");
      if (onToast) onToast("Nama akun berhasil diperbarui.");
      else notify("Nama akun berhasil diperbarui.");
    } catch (error) { reportAppError(error.message || "Nama belum dapat diperbarui."); setErrors({ name: error.message || "Nama belum dapat diperbarui." }); }
  }

  return (
    <main className="content account-settings">
      <div className="account-settings-dialog">
        {!hideDescription && <div className="owner-page-heading"><div><p>Perbarui email masuk dan kata sandi akun Anda.</p></div></div>}
        <div className="account-settings-actions">
          <button type="button" className="account-settings-action" onClick={() => openDialog("password")}><span className="account-settings-action-icon" aria-hidden="true"><svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"><rect x="3.5" y="10.5" width="17" height="10" rx="2.25" /><path d="M7 10.5V7a5 5 0 0 1 10 0v3.5" /><circle cx="12" cy="15" r="1.2" /><path d="M12 16.2v1.4" /></svg></span><span><h2>Ganti kata sandi</h2><p>{session.role === "admin" ? "Ajukan perubahan untuk diverifikasi Pemilik." : "Ajukan kata sandi baru untuk diverifikasi Admin."}</p></span></button>
          <button type="button" className="account-settings-action" onClick={() => openDialog("email")}><span className="account-settings-action-icon"><AccountActionIcon name="mail" /></span><span><h2>Ganti email</h2><p>{session.role === "admin" ? "Ajukan perubahan email kepada Pemilik." : "Ajukan email baru untuk diverifikasi Admin tanpa tautan email."}</p></span></button>
          <button type="button" className="account-settings-action" onClick={() => openDialog("name")}><span className="account-settings-action-icon"><AccountActionIcon name="user-round-pen" /></span><span><h2>Ganti nama</h2><p>{session.role === "admin" ? "Ajukan perubahan nama kepada Pemilik." : "Ubah nama yang ditampilkan pada akun Anda."}</p></span></button>
        </div>
      </div>

      {activeDialog === "password" && <div className="account-action-modal is-open" role="presentation" onMouseDown={(event) => { if (event.target === event.currentTarget && !submitting) setActiveDialog(""); }}><section className="account-action-dialog" role="dialog" aria-modal="true" aria-labelledby="changePasswordTitle"><header className="owner-dialog-heading"><div><h2 id="changePasswordTitle">Ganti kata sandi</h2><p>{session.role === "admin" ? "Permintaan akan dikirim ke Pemilik untuk disetujui." : "Permintaan ganti kata sandi akan dikirim ke Admin untuk verifikasi."}</p></div></header><form className="account-settings-form" onSubmit={submitPassword}><label>Kata sandi saat ini<input type="password" autoComplete="current-password" required value={passwordDraft.current} onChange={(event) => setPasswordDraft({ ...passwordDraft, current: event.target.value })} /></label><label>Kata sandi baru<input type="password" autoComplete="new-password" minLength="8" required value={passwordDraft.next} onChange={(event) => setPasswordDraft({ ...passwordDraft, next: event.target.value })} /></label><label>Ulangi kata sandi baru<input type="password" autoComplete="new-password" minLength="8" required value={passwordDraft.confirm} onChange={(event) => setPasswordDraft({ ...passwordDraft, confirm: event.target.value })} /></label><p className="account-settings-error" role="alert">{errors.password}</p><footer className="owner-dialog-actions"><CloseButton disabled={submitting} onClick={() => setActiveDialog("")}>Batal</CloseButton><SaveButton disabled={submitting}>{submitting ? "Mengirim..." : session.role === "admin" ? "Kirim ke Pemilik" : "Kirim ke Admin"}</SaveButton></footer></form></section></div>}

      {activeDialog === "email" && <div className="account-action-modal is-open" role="presentation" onMouseDown={(event) => { if (event.target === event.currentTarget && !submitting) setActiveDialog(""); }}><section className="account-action-dialog" role="dialog" aria-modal="true" aria-labelledby="changeEmailTitle"><header className="owner-dialog-heading"><div><h2 id="changeEmailTitle">Ganti email</h2><p>{session.role === "admin" ? "Pemilik akan meninjau perubahan email Anda." : "Admin akan memverifikasi perubahan email Anda secara langsung."}</p></div></header><form className="account-settings-form" onSubmit={submitEmail}><div className="account-current-email"><small>Email saat ini</small><b>{email || "-"}</b></div><label>Kata sandi saat ini<input type="password" autoComplete="current-password" required value={emailDraft.currentPassword} onChange={(event) => setEmailDraft({ ...emailDraft, currentPassword: event.target.value })} /></label><label>Email baru<input type="email" autoComplete="email" placeholder="contoh@email.com" required value={emailDraft.nextEmail} onChange={(event) => setEmailDraft({ ...emailDraft, nextEmail: event.target.value })} /></label><p className="account-settings-error" role="alert">{errors.email}</p><footer className="owner-dialog-actions"><CloseButton disabled={submitting} onClick={() => setActiveDialog("")}>Batal</CloseButton><SaveButton disabled={submitting}>{submitting ? "Mengirim..." : session.role === "admin" ? "Kirim ke Pemilik" : "Kirim ke Admin"}</SaveButton></footer></form></section></div>}

      {activeDialog === "name" && <div className="account-action-modal is-open" role="presentation" onMouseDown={(event) => { if (event.target === event.currentTarget) setActiveDialog(""); }}><section className="account-action-dialog" role="dialog" aria-modal="true" aria-labelledby="changeNameTitle"><header className="owner-dialog-heading"><div><h2 id="changeNameTitle">Ganti nama</h2><p>{session.role === "admin" ? "Pemilik akan meninjau perubahan nama Anda." : "Masukkan nama yang akan ditampilkan pada akun."}</p></div></header><form className="account-settings-form" onSubmit={submitName}><label>Nama baru<input type="text" maxLength="80" autoComplete="name" required value={nameDraft.name} onChange={(event) => setNameDraft({ ...nameDraft, name: event.target.value })} /></label><label>Kata sandi saat ini<input type="password" autoComplete="current-password" required value={nameDraft.currentPassword} onChange={(event) => setNameDraft({ ...nameDraft, currentPassword: event.target.value })} /></label><p className="account-settings-error" role="alert">{errors.name}</p><footer className="owner-dialog-actions"><CloseButton onClick={() => setActiveDialog("")}>Batal</CloseButton><SaveButton>{session.role === "admin" ? "Kirim ke Pemilik" : "Simpan nama"}</SaveButton></footer></form></section></div>}

    </main>
  );
}
