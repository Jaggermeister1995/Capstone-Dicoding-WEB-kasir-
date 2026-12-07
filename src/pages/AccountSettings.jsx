import { useEffect, useState } from "react";
import CloseButton from "../components/shared/ButtonClose.jsx";
import SaveButton from "../components/shared/ButtonSave.jsx";
import { changeAuthenticatedEmail, changeAuthenticatedPassword, changeProfileName, getCurrentAuthProfile, verifyAuthenticatedPassword } from "../services/supabaseAuth.js";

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

export default function AccountSettings({ onToast }) {
  const [session, setSession] = useState(readSession);
  const [activeDialog, setActiveDialog] = useState("");
  const [errors, setErrors] = useState({});
  const [passwordDraft, setPasswordDraft] = useState({ current: "", next: "", confirm: "" });
  const [emailDraft, setEmailDraft] = useState({ currentPassword: "", nextEmail: "" });
  const [nameDraft, setNameDraft] = useState({ currentPassword: "", name: session.name || "" });
  const email = String(session.email || "").toLowerCase();

  useEffect(() => {
    const refresh = (event) => {
      if (!event?.key || event.key === "webkasir_session") {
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
    try {
      await changeAuthenticatedPassword(passwordDraft.current, passwordDraft.next);
      setActiveDialog("");
      if (onToast) onToast("Kata sandi berhasil diperbarui.");
      else notify("Kata sandi berhasil diperbarui.");
    } catch (error) { setErrors({ password: error.message || "Permintaan belum dapat dikirim." }); }
  }

  async function submitEmail(event) {
    event.preventDefault();
    setErrors({});
    const oldEmail = email;
    const newEmail = emailDraft.nextEmail.trim().toLowerCase();
    if (!EMAIL_PATTERN.test(newEmail)) return setErrors({ email: "Masukkan email baru yang valid." });
    if (newEmail === oldEmail) return setErrors({ email: "Gunakan email yang berbeda dari email saat ini." });
    try {
      await changeAuthenticatedEmail(emailDraft.currentPassword, newEmail);
      setActiveDialog("");
      const message = "Tautan konfirmasi email baru sudah dikirim. Perubahan aktif setelah dikonfirmasi.";
      if (onToast) onToast(message);
      else notify(message);
    } catch (error) { setErrors({ email: error.message || "Permintaan belum dapat dikirim." }); }
  }

  async function submitName(event) {
    event.preventDefault();
    setErrors({});
    const name = nameDraft.name.trim();
    if (!name) return setErrors({ name: "Nama baru wajib diisi." });
    if (name.length > 80) return setErrors({ name: "Nama maksimal 80 karakter." });
    try {
      await verifyAuthenticatedPassword(nameDraft.currentPassword);
      const auth = await getCurrentAuthProfile();
      if (!auth?.profile) throw new Error("Profil akun belum tersedia di Supabase.");
      await changeProfileName(auth.user.id, name);
      const nextSession = { ...session, name };
      localStorage.setItem("webkasir_session", JSON.stringify(nextSession));
      setSession(nextSession);
      window.dispatchEvent(new CustomEvent("accountnamechange", { detail: { name } }));
      setActiveDialog("");
      if (onToast) onToast("Nama akun berhasil diperbarui.");
      else notify("Nama akun berhasil diperbarui.");
    } catch (error) { setErrors({ name: error.message || "Nama belum dapat diperbarui." }); }
  }

  return (
    <main className="content account-settings">
      <div className="account-settings-dialog">
        <div className="owner-page-heading"><div><p>Perbarui email masuk dan kata sandi akun Anda.</p></div></div>
        <div className="account-settings-actions">
          <button type="button" className="account-settings-action" onClick={() => openDialog("password")}><span className="account-settings-action-icon" aria-hidden="true">⌑</span><span><h2>Ganti kata sandi</h2><p>Kata sandi diverifikasi dan disimpan oleh Supabase Auth.</p></span></button>
          <button type="button" className="account-settings-action" onClick={() => openDialog("email")}><span className="account-settings-action-icon" aria-hidden="true">@</span><span><h2>Ganti email</h2><p>Email baru aktif setelah tautan konfirmasi dibuka.</p></span></button>
          <button type="button" className="account-settings-action" onClick={() => openDialog("name")}><span className="account-settings-action-icon" aria-hidden="true">A</span><span><h2>Ganti nama</h2><p>Ubah nama yang ditampilkan pada akun Anda.</p></span></button>
        </div>
      </div>

      {activeDialog === "password" && <div className="account-action-modal is-open" role="presentation" onMouseDown={(event) => { if (event.target === event.currentTarget) setActiveDialog(""); }}><section className="account-action-dialog" role="dialog" aria-modal="true" aria-labelledby="changePasswordTitle"><header className="owner-dialog-heading"><div><h2 id="changePasswordTitle">Ganti kata sandi</h2><p>Masukkan kata sandi saat ini untuk memverifikasi perubahan.</p></div></header><form className="account-settings-form" onSubmit={submitPassword}><label>Kata sandi saat ini<input type="password" autoComplete="current-password" required value={passwordDraft.current} onChange={(event) => setPasswordDraft({ ...passwordDraft, current: event.target.value })} /></label><label>Kata sandi baru<input type="password" autoComplete="new-password" minLength="8" required value={passwordDraft.next} onChange={(event) => setPasswordDraft({ ...passwordDraft, next: event.target.value })} /></label><label>Ulangi kata sandi baru<input type="password" autoComplete="new-password" minLength="8" required value={passwordDraft.confirm} onChange={(event) => setPasswordDraft({ ...passwordDraft, confirm: event.target.value })} /></label><p className="account-settings-error" role="alert">{errors.password}</p><footer className="owner-dialog-actions"><CloseButton onClick={() => setActiveDialog("")}>Batal</CloseButton><SaveButton>Simpan kata sandi</SaveButton></footer></form></section></div>}

      {activeDialog === "email" && <div className="account-action-modal is-open" role="presentation" onMouseDown={(event) => { if (event.target === event.currentTarget) setActiveDialog(""); }}><section className="account-action-dialog" role="dialog" aria-modal="true" aria-labelledby="changeEmailTitle"><header className="owner-dialog-heading"><div><h2 id="changeEmailTitle">Ganti email</h2><p>Supabase akan mengirim tautan konfirmasi ke email baru.</p></div></header><form className="account-settings-form" onSubmit={submitEmail}><div className="account-current-email"><small>Email saat ini</small><b>{email || "—"}</b></div><label>Kata sandi saat ini<input type="password" autoComplete="current-password" required value={emailDraft.currentPassword} onChange={(event) => setEmailDraft({ ...emailDraft, currentPassword: event.target.value })} /></label><label>Email baru<input type="email" autoComplete="email" placeholder="contoh@email.com" required value={emailDraft.nextEmail} onChange={(event) => setEmailDraft({ ...emailDraft, nextEmail: event.target.value })} /></label><p className="account-settings-error" role="alert">{errors.email}</p><footer className="owner-dialog-actions"><CloseButton onClick={() => setActiveDialog("")}>Batal</CloseButton><SaveButton>Kirim konfirmasi</SaveButton></footer></form></section></div>}

      {activeDialog === "name" && <div className="account-action-modal is-open" role="presentation" onMouseDown={(event) => { if (event.target === event.currentTarget) setActiveDialog(""); }}><section className="account-action-dialog" role="dialog" aria-modal="true" aria-labelledby="changeNameTitle"><header className="owner-dialog-heading"><div><h2 id="changeNameTitle">Ganti nama</h2><p>Masukkan nama yang akan ditampilkan pada akun.</p></div></header><form className="account-settings-form" onSubmit={submitName}><label>Nama baru<input type="text" maxLength="80" autoComplete="name" required value={nameDraft.name} onChange={(event) => setNameDraft({ ...nameDraft, name: event.target.value })} /></label><label>Kata sandi saat ini<input type="password" autoComplete="current-password" required value={nameDraft.currentPassword} onChange={(event) => setNameDraft({ ...nameDraft, currentPassword: event.target.value })} /></label><p className="account-settings-error" role="alert">{errors.name}</p><footer className="owner-dialog-actions"><CloseButton onClick={() => setActiveDialog("")}>Batal</CloseButton><SaveButton>Simpan nama</SaveButton></footer></form></section></div>}

    </main>
  );
}
