import { useEffect, useRef, useState } from "react";
import { loadSyncRuntime } from "../../services/runtimeScripts.js";

const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const RECOVERY_HELP = "Kirim permintaan pemulihan. Pemilik atau Admin akan memverifikasi identitasmu sebelum mengatur ulang kata sandi.";

function readUsers() {
  try { return JSON.parse(localStorage.getItem("webkasir_users") || "{}"); }
  catch { return {}; }
}

function Icon({ name, className = "ml-[11px] h-[15px] w-[15px] shrink-0 fill-none stroke-[#6f6668] [stroke-width:1.6] [stroke-linecap:round] [stroke-linejoin:round]" }) {
  const paths = {
    check: <><circle cx="12" cy="12" r="9" /><path d="m8 12.5 2.5 2.5L16 9.5" /></>,
    lock: <><rect x="5" y="10" width="14" height="11" rx="2" /><path d="M8 10V7a4 4 0 0 1 8 0v3" /></>,
    email: <><rect x="3" y="5" width="18" height="14" rx="2" /><path d="m4 7 8 6 8-6" /></>,
    person: <><circle cx="12" cy="8" r="4" /><path d="M4 21c0-4.4 3.6-7 8-7s8 2.6 8 7" /></>,
    role: <><rect x="5" y="4" width="14" height="17" rx="1.5" /><path d="M9 4V2.8h6V4" /></>,
    pin: <><rect x="5" y="10" width="14" height="11" rx="2" /><path d="M8 10V7a4 4 0 0 1 8 0v3M9 15h.01M12 15h.01M15 15h.01" /></>,
  };
  return <svg className={className} viewBox="0 0 24 24" aria-hidden="true">{paths[name]}</svg>;
}

function PasswordField({ id, value, onChange, placeholder, testId, visible, onToggle }) {
  return (
    <div className="relative mb-[10px] flex h-11 items-center rounded-[7px] bg-[#fdf8f2] transition-shadow focus-within:shadow-[0_0_0_3px_rgba(241,221,208,0.45)]">
      <Icon name="lock" />
      <input className="h-full min-w-0 flex-1 border-0 bg-transparent px-[10px] pr-12 text-[13px] text-[#2b2223] outline-none placeholder:text-[#aaa2a0]" id={id} type={visible ? "text" : "password"} placeholder={placeholder} autoComplete="current-password" value={value} onChange={onChange} data-testid={testId} />
      <button type="button" className="absolute right-0 top-3 grid size-11 -translate-y-1/2 place-items-center rounded-md border-0 bg-transparent text-[#4b4345] focus-visible:outline-2 focus-visible:outline-offset-[-3px] focus-visible:outline-[#873843]" aria-label={visible ? "Sembunyikan kata sandi" : "Tampilkan kata sandi"} aria-pressed={visible} onClick={onToggle} data-testid="login-password-toggle">
        <svg className={`size-5 fill-none [stroke-width:1.5] ${visible ? "stroke-[#8a3a47]" : "stroke-current"}`} viewBox="0 0 24 24" aria-hidden="true"><path d="M2 12s3.5-6.5 10-6.5S22 12 22 12s-3.5 6.5-10 6.5S2 12 2 12z" /><circle cx="12" cy="12" r="3" /></svg>
      </button>
    </div>
  );
}

function ModalField({ id, label, icon, children }) {
  return <><label className="mb-1.5 block text-xs font-bold text-[#222]" htmlFor={id}>{label}</label><div className="relative mb-[14px] flex h-[38px] items-center rounded-[7px] border border-[#efebe7] bg-[#f8f5f2] transition-[border-color,box-shadow] focus-within:border-[#c9949c] focus-within:shadow-[0_0_0_3px_rgba(138,58,71,0.1)]"><Icon className="ml-[11px] size-[17px] shrink-0 fill-none stroke-[#77706f] [stroke-width:1.4] [stroke-linecap:round] [stroke-linejoin:round]" name={icon} />{children}</div></>;
}

function loadAuthRuntime() {
  if (window.WebKasirAuth) return Promise.resolve(window.WebKasirAuth);
  return new Promise((resolve, reject) => {
    const existing = document.getElementById("webkasir-auth-runtime");
    const script = existing || document.createElement("script");
    if (!existing) {
      script.id = "webkasir-auth-runtime";
      script.src = "/auth.js";
      script.async = true;
    }
    script.addEventListener("load", () => window.WebKasirAuth ? resolve(window.WebKasirAuth) : reject(new Error("Layanan akun belum siap.")), { once: true });
    script.addEventListener("error", () => reject(new Error("Layanan akun gagal dimuat. Muat ulang halaman untuk mencoba lagi.")), { once: true });
    if (!existing) document.body.append(script);
    else if (window.WebKasirAuth) resolve(window.WebKasirAuth);
  });
}

export default function HalamanLogin() {
  const savedEmail = localStorage.getItem("webkasir_email") || "";
  const [email, setEmail] = useState(savedEmail);
  const [password, setPassword] = useState("");
  const [remember, setRemember] = useState(Boolean(savedEmail));
  const [showPassword, setShowPassword] = useState(false);
  const [loginError, setLoginError] = useState("");
  const [authReady, setAuthReady] = useState(Boolean(window.WebKasirAuth));
  const [authError, setAuthError] = useState("");
  const [dialog, setDialog] = useState("");
  const [toast, setToast] = useState("");
  const [registerError, setRegisterError] = useState("");
  const [forgotError, setForgotError] = useState("");
  const [forgotSubmitting, setForgotSubmitting] = useState(false);
  const [registerDraft, setRegisterDraft] = useState({ name: "", email: "", role: "", pin: "", password: "" });
  const [forgotEmail, setForgotEmail] = useState(savedEmail);
  const registerNameRef = useRef(null);
  const forgotEmailRef = useRef(null);

  useEffect(() => {
    let active = true;
    loadAuthRuntime().then(() => { if (active) setAuthReady(true); }).catch((error) => { if (active) setAuthError(error.message); });
    return () => { active = false; };
  }, []);

  useEffect(() => {
    if (!dialog) return undefined;
    const focusTimer = window.setTimeout(() => {
      (dialog === "register" ? registerNameRef.current : forgotEmailRef.current)?.focus();
    }, 100);
    const onEscape = (event) => { if (event.key === "Escape") setDialog(""); };
    document.addEventListener("keydown", onEscape);
    return () => {
      window.clearTimeout(focusTimer);
      document.removeEventListener("keydown", onEscape);
    };
  }, [dialog]);

  useEffect(() => {
    if (!toast) return undefined;
    const timer = window.setTimeout(() => setToast(""), 2600);
    return () => window.clearTimeout(timer);
  }, [toast]);

  function findRecoveryAccount(value) {
    const normalized = String(value || "").toLowerCase();
    const users = readUsers();
    if (users[normalized] && !users[normalized].deleted) return { email: normalized, user: users[normalized] };
    const historical = Object.entries(users).find(([, user]) => !user.deleted && Array.isArray(user.emailHistory) && user.emailHistory.some((entry) => String(entry.email || "").toLowerCase() === normalized));
    if (historical) return { email: historical[0], user: historical[1] };
    const demoUser = window.WebKasirAuth?.demoUsers?.[normalized];
    return demoUser ? { email: normalized, user: demoUser } : null;
  }

  function openRegister(event) {
    event.preventDefault();
    setRegisterError("");
    setDialog("register");
  }

  function openForgot(event) {
    event.preventDefault();
    setForgotEmail(email.trim());
    setForgotError("");
    setDialog("forgot");
  }

  async function submitLogin(event) {
    event.preventDefault();
    setLoginError("");
    if (!EMAIL_PATTERN.test(email.trim())) return setLoginError("Masukkan email yang valid.");
    if (password.length < 6) return setLoginError("Kata sandi minimal 6 karakter.");
    if (!authReady) return setLoginError(authError || "Layanan akun sedang disiapkan. Coba lagi sebentar.");

    const users = readUsers();
    const normalizedEmail = email.trim().toLowerCase();
    const demoUsers = window.WebKasirAuth.demoUsers;
    const isDemo = !users[normalizedEmail] && Boolean(demoUsers[normalizedEmail]);
    const user = users[normalizedEmail] || demoUsers[normalizedEmail];
    if (user?.deleted) return setLoginError("Akun ini sudah dihapus. Hubungi admin jika perlu bantuan.");
    if (!user) return setLoginError("Akun belum terdaftar. Silakan Daftar terlebih dahulu.");
    if (user.frozen === true) return setLoginError("Akun sedang dibekukan admin. Hubungi admin untuk mengaktifkannya kembali.");
    if (user.approved === false) {
      const approver = user.role === "admin" ? "pemilik" : user.role === "karyawan" ? "pemilik atau admin" : "admin";
      return setLoginError(`Akun menunggu verifikasi ${approver}. Coba masuk kembali setelah akun disetujui.`);
    }
    try {
      const matches = await window.WebKasirAuth.verifyPassword(password, user, isDemo);
      if (!matches) return setLoginError("Kata sandi tidak sesuai.");
      if (!isDemo && !user.passwordHash) {
        Object.assign(user, await window.WebKasirAuth.createPasswordRecord(password));
        window.WebKasirAuth.addPasswordHistory(user, "Migrasi akun lama");
        users[normalizedEmail] = user;
        localStorage.setItem("webkasir_users", JSON.stringify(users));
      }
    } catch (error) {
      return setLoginError(error.message || "Kata sandi tidak dapat diverifikasi.");
    }
    if (remember) localStorage.setItem("webkasir_email", normalizedEmail);
    else localStorage.removeItem("webkasir_email");
    localStorage.setItem("webkasir_session", JSON.stringify({ name: user.name, role: user.role, email: normalizedEmail }));
    const route = user.role === "pemilik" ? "pemilik" : user.role === "admin" ? "admin" : "karyawan";
    window.location.hash = `/${route}`;
  }

  async function submitRegistration(event) {
    event.preventDefault();
    setRegisterError("");
    const name = registerDraft.name.trim();
    const newEmail = registerDraft.email.trim().toLowerCase();
    const { role } = registerDraft;
    if (!name) return setRegisterError("Nama lengkap wajib diisi.");
    if (!EMAIL_PATTERN.test(newEmail)) return setRegisterError("Masukkan email yang valid.");
    if (!role) return setRegisterError("Pilih peran terlebih dahulu.");
    if (role === "admin" && !/^[0-9]{6}$/.test(registerDraft.pin)) return setRegisterError("PIN admin harus terdiri dari 6 angka.");
    if (registerDraft.password.length < 6) return setRegisterError("Kata sandi minimal 6 karakter.");
    let sync;
    try { sync = await loadSyncRuntime(); }
    catch (error) { return setRegisterError(error.message || "Data akun belum tersinkron. Coba lagi saat server kasir terhubung."); }
    const users = readUsers();
    if ((users[newEmail] && !users[newEmail].deleted) || window.WebKasirAuth.demoUsers[newEmail]) return setRegisterError("Email ini sudah terdaftar. Silakan masuk dengan akun tersebut.");
    try {
      const user = { name, role, approved: false, emailHistory: [], passwordHistory: [] };
      Object.assign(user, await window.WebKasirAuth.createPasswordRecord(registerDraft.password));
      if (role === "admin") {
        Object.assign(user, await window.WebKasirAuth.createPinRecord(registerDraft.pin));
        window.WebKasirAuth.addPinHistory(user, "PIN Admin dibuat saat pendaftaran");
      }
      window.WebKasirAuth.addEmailHistory(user, newEmail, "Pendaftaran");
      window.WebKasirAuth.addPasswordHistory(user, "Pembuatan akun");
      users[newEmail] = user;
    } catch (error) {
      return setRegisterError(error.message || "Akun belum dapat dibuat.");
    }
    try { await sync.saveShared("webkasir_users", users); }
    catch (error) { return setRegisterError(error.message || "Akun belum tersimpan. Coba lagi saat server kasir terhubung."); }
    setEmail(newEmail);
    setLoginError("");
    setPassword("");
    setRegisterDraft({ name: "", email: "", role: "", pin: "", password: "" });
    setDialog("");
    const approver = role === "admin" ? "pemilik" : role === "karyawan" ? "pemilik atau admin" : "admin";
    setToast(`Akun dibuat. Tunggu verifikasi ${approver} sebelum masuk.`);
  }

  function recoverySubtitle(value) {
    return findRecoveryAccount(value)?.user?.role === "admin"
      ? "Permintaan lupa kata sandi Admin akan dikirim ke Pemilik untuk verifikasi."
      : RECOVERY_HELP;
  }

  async function submitForgot(event) {
    event.preventDefault();
    setForgotError("");
    const normalizedEmail = forgotEmail.trim().toLowerCase();
    if (!EMAIL_PATTERN.test(normalizedEmail)) return setForgotError("Masukkan email yang valid.");
    setForgotSubmitting(true);
    try {
      if (!window.WebKasirAuth) await loadAuthRuntime();
      const sync = await loadSyncRuntime();
      const recoveryAccount = findRecoveryAccount(normalizedEmail);
      const account = recoveryAccount?.user;
      if (!account || account.deleted) {
        setForgotError("Akun tidak ditemukan.");
        return;
      }
      if (account?.role === "admin") {
        let requests = [];
        try {
          const saved = JSON.parse(localStorage.getItem("webkasir_admin_recovery_requests") || "[]");
          requests = Array.isArray(saved) ? saved : [];
        } catch {}
        if (!requests.some((request) => request.email === recoveryAccount.email && request.type === "password" && request.status === "pending")) {
          requests.push({ id: `ADMIN-REC-${Date.now()}`, type: "password", email: recoveryAccount.email, name: account.name || "Admin", role: "admin", requestedAt: new Date().toISOString(), status: "pending" });
          await sync.saveShared("webkasir_admin_recovery_requests", requests);
        }
        setDialog("");
        setToast("Permintaan reset kata sandi dikirim ke Pemilik untuk verifikasi.");
        return;
      }
      let requests = [];
      try {
        const saved = JSON.parse(localStorage.getItem("webkasir_password_requests") || "[]");
        requests = Array.isArray(saved) ? saved : [];
      } catch {}
      if (!requests.some((request) => request.email === normalizedEmail && request.status === "pending")) {
        requests.push({ id: `PWD-${Date.now()}`, email: normalizedEmail, requestedAt: new Date().toISOString(), status: "pending" });
        await sync.saveShared("webkasir_password_requests", requests);
      }
      setDialog("");
      setToast("Permintaan tercatat. Hubungi Pemilik atau Admin untuk verifikasi identitas.");
    } catch (error) {
      setForgotError(error.message || "Permintaan belum tersimpan. Periksa koneksi lalu coba lagi.");
    } finally {
      setForgotSubmitting(false);
    }
  }

  return (
    <>
      <div aria-hidden="true" className="fixed -right-[120px] -top-[120px] z-0 size-[360px] rounded-full bg-[#ece6e0]" />
      <div aria-hidden="true" className="fixed -bottom-[220px] -left-[160px] z-0 size-[460px] rounded-full bg-[#ece6e0]" />
      <main className="relative z-[1] flex min-h-[100dvh] items-center justify-center overflow-x-hidden px-6 py-10 max-[820px]:items-start max-[420px]:px-[14px] max-[420px]:py-5">
        <section className="relative grid! min-h-[486px] w-full max-w-[862px] grid-cols-2! items-center gap-[54px]! overflow-hidden rounded-[20px]! bg-[linear-gradient(160deg,#94404d_0%,#86353f_55%,#7b2f3c_100%)]! px-[46px] pb-[60px] pt-[72px] shadow-[0_30px_60px_-20px_rgba(90,30,40,0.35)]! mt-0! max-[820px]:grid-cols-1! max-[820px]:min-h-0! max-[820px]:gap-0! max-[820px]:px-6 max-[820px]:py-8" data-testid="login-card">
          <div aria-hidden="true" className="pointer-events-none absolute -right-[30px] top-[62px] size-[380px] rounded-full bg-white/[0.07] max-[820px]:-right-[120px] max-[820px]:-top-[60px]" />
          <form className="relative z-[1] text-white" id="loginForm" noValidate onSubmit={submitLogin} data-testid="login-form">
            <h1 className="inline-block font-['Source_Serif_4',Georgia,serif] text-[27px] font-extrabold tracking-[-0.2px] max-[420px]:text-2xl">Masuk ke akun anda</h1>
            <div aria-hidden="true" className="mb-[15px] mt-1 flex w-full max-w-[284px] items-center gap-1.5"><span className="h-0.5 flex-1 rounded-full bg-white/80" /><i className="size-[7px] rotate-45 bg-[#f1d6cb]" /><span className="h-0.5 flex-1 rounded-full bg-white/80" /></div>
            <label className="mb-[10px] block text-xs font-bold" htmlFor="loginEmail">Email</label>
            <div className="relative mb-[10px] flex h-11 items-center rounded-[7px] bg-[#fdf8f2] transition-shadow focus-within:shadow-[0_0_0_3px_rgba(241,221,208,0.45)]"><Icon name="check" /><input className="h-full min-w-0 flex-1 border-0 bg-transparent px-[10px] pr-3 text-[13px] text-[#2b2223] outline-none placeholder:text-[#aaa2a0]" id="loginEmail" type="email" placeholder="Masukkan Email" autoComplete="email" value={email} onChange={(event) => { setEmail(event.target.value); setLoginError(""); }} data-testid="login-email-input" /></div>
            <label className="mb-[10px] block text-xs font-bold" htmlFor="loginPassword">Kata sandi</label>
            <PasswordField id="loginPassword" value={password} onChange={(event) => { setPassword(event.target.value); setLoginError(""); }} placeholder="Masukkan Password" testId="login-password-input" visible={showPassword} onToggle={() => setShowPassword((value) => !value)} />
            <div className="mb-[10px] mt-0 flex items-center justify-between"><label className="flex min-h-11 cursor-pointer items-center gap-[7px] text-[11px] focus-within:outline-2 focus-within:outline-offset-2 focus-within:outline-[#f1ddd0]"><input className="size-[14px] cursor-pointer accent-[#f1ddd0] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-white" id="remember" type="checkbox" checked={remember} onChange={(event) => setRemember(event.target.checked)} data-testid="login-remember-checkbox" /><span>Ingat saya</span></label><a id="forgotLink" href="#forgot" className="rounded-sm text-[11px] font-bold text-white hover:underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-white" onClick={openForgot} data-testid="login-forgot-link">Lupa kata sandi?</a></div>
            <p className={`${loginError || authError ? "mb-[10px] mt-[-8px] text-xs text-[#ffe2dc]" : "hidden"}`} id="loginError" role="alert" data-testid="login-error">{loginError || authError}</p>
            <button type="submit" className="group relative flex h-11 w-full items-center justify-center rounded-[7px] border-0 bg-[#f1ddd0] text-[13px] font-bold text-[#4a2027] transition-[background-color,transform] hover:bg-[#f6e6dc] active:scale-[0.99] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-white disabled:cursor-not-allowed disabled:opacity-70" disabled={!authReady} data-testid="login-submit-button"><span>{authReady ? "Masuk" : "Menyiapkan..."}</span><svg className="absolute right-4 size-[17px] fill-none stroke-[#4a2027] [stroke-width:1.6] [stroke-linecap:round] [stroke-linejoin:round] transition-transform group-hover:translate-x-[3px]" viewBox="0 0 24 24" aria-hidden="true"><path d="M4 12h15M13 6l6 6-6 6" /></svg></button>
            <p className="mt-[10px] text-center text-[11px] text-[#fbeeee]">Belum punya akun? <a id="openRegister" href="#register" className="rounded-sm font-bold text-white hover:underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-white" onClick={openRegister} data-testid="open-register-link">Daftar</a></p>
          </form>
          <div className="relative z-[1] flex justify-center max-[820px]:hidden" data-testid="login-poster"><img className="block w-full max-w-[352px] border-4 border-[#c8aeae] shadow-[0_6px_18px_rgba(40,10,15,0.25)]" src="https://customer-assets-wrfwihn1.emergentagent.net/job_40fb20d7-49a1-4163-a836-7f3032c12a2c/artifacts/5f7a1a4eb87efc96_poster-icon-login-capstone.png" alt="Web Kasir - Ayam Goreng Bawang Putih Bu Ningsih" /></div>
        </section>
      </main>

      <div className={`fixed inset-0 z-20 flex items-center justify-center overflow-y-auto bg-[rgba(70,60,60,0.42)] px-4 py-6 transition-opacity duration-200 ${dialog === "forgot" ? "visible opacity-100" : "invisible opacity-0"}`} id="forgotModal" aria-hidden={dialog !== "forgot"} onMouseDown={(event) => { if (event.target === event.currentTarget) setDialog(""); }}>
        <section className={`relative m-auto max-h-[calc(100dvh-48px)] w-full max-w-[470px] overflow-y-auto rounded-[20px] bg-white px-[35px] pb-12 pt-[26px] shadow-[0_30px_60px_rgba(0,0,0,0.18)] transition-transform duration-200 max-[420px]:px-5 max-[420px]:pb-8 max-[420px]:pt-6 ${dialog === "forgot" ? "translate-y-0 scale-100" : "translate-y-3.5 scale-[0.98]"}`} role="dialog" aria-modal="true" aria-labelledby="forgotTitle" aria-describedby="forgotModalSub" data-testid="forgot-modal">
          <h2 className="mt-1 text-xl font-bold text-[#222]" id="forgotTitle">Lupa kata sandi?</h2>
          <p className="mb-[22px] mt-1.5 text-xs text-[#4b4547]" id="forgotModalSub">{recoverySubtitle(forgotEmail)}</p>
          <form id="forgotForm" noValidate onSubmit={submitForgot}>
            <ModalField id="forgotEmail" label="Email akun" icon="email"><input className="h-full min-w-0 flex-1 border-0 bg-transparent px-[10px] pr-3 text-xs text-[#2b2526] outline-none placeholder:text-[#5b5456] focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-[#873843]" ref={forgotEmailRef} id="forgotEmail" type="email" placeholder="nama@email.com" autoComplete="email" value={forgotEmail} onChange={(event) => { setForgotEmail(event.target.value); setForgotError(""); }} /></ModalField>
            <p className="mb-[14px] mt-2 rounded-lg bg-[#fbf4f1] px-3 py-2.5 text-xs leading-[1.5] text-[#74645f]">Setelah mengirim permintaan, hubungi Pemilik atau Admin untuk verifikasi.</p>
            <p className={`${forgotError ? "mb-3 mt-[-10px] text-xs text-[#b3261e]" : "hidden"}`} role="alert">{forgotError}</p>
            <button type="submit" disabled={forgotSubmitting} className="h-11 w-full rounded-[9px] border-0 bg-[linear-gradient(180deg,#8c3946_0%,#7d303d_100%)] text-[13px] font-bold text-white transition-[filter,transform] hover:brightness-110 active:scale-[0.99] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#873843] disabled:cursor-wait disabled:opacity-70">{forgotSubmitting ? "Menyimpan..." : "Kirim permintaan"}</button>
            <button type="button" className="mt-2 h-11 w-full rounded-[9px] border border-[#ece7e2] bg-white text-[13px] font-bold text-[#2a2224] transition-colors hover:bg-[#faf7f5] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#873843]" onClick={() => setDialog("")}>Batal</button>
          </form>
        </section>
      </div>

      <div className={`fixed inset-0 z-20 flex items-center justify-center overflow-y-auto bg-[rgba(70,60,60,0.42)] px-4 py-6 transition-opacity duration-200 ${dialog === "register" ? "visible opacity-100" : "invisible opacity-0"}`} id="registerModal" aria-hidden={dialog !== "register"} onMouseDown={(event) => { if (event.target === event.currentTarget) setDialog(""); }}>
        <section className={`relative m-auto max-h-[calc(100dvh-48px)] w-full max-w-[470px] overflow-y-auto rounded-[20px] bg-white px-[35px] pb-12 pt-[26px] shadow-[0_30px_60px_rgba(0,0,0,0.18)] transition-transform duration-200 max-[420px]:px-5 max-[420px]:pb-8 max-[420px]:pt-6 ${dialog === "register" ? "translate-y-0 scale-100" : "translate-y-3.5 scale-[0.98]"}`} role="dialog" aria-modal="true" aria-labelledby="registerTitle" data-testid="register-modal">
          <h2 className="mt-1 text-xl font-bold text-[#222]" id="registerTitle">Buat akun baru</h2>
          <p className="mb-[22px] mt-1.5 text-xs text-[#4b4547]">Isi data berikut untuk mulai menggunakan Web Kasir.</p>
          <form id="registerForm" noValidate onSubmit={submitRegistration} data-testid="register-form">
            <ModalField id="regName" label="Nama lengkap" icon="person"><input className="h-full min-w-0 flex-1 border-0 bg-transparent px-[10px] pr-3 text-xs text-[#2b2526] outline-none placeholder:text-[#5b5456] focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-[#873843]" ref={registerNameRef} id="regName" type="text" placeholder="Nama kamu" value={registerDraft.name} onChange={(event) => setRegisterDraft({ ...registerDraft, name: event.target.value })} data-testid="register-name-input" /></ModalField>
            <ModalField id="regEmail" label="Email" icon="check"><input className="h-full min-w-0 flex-1 border-0 bg-transparent px-[10px] pr-3 text-xs text-[#2b2526] outline-none placeholder:text-[#5b5456] focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-[#873843]" id="regEmail" type="email" placeholder="nama@email.com" value={registerDraft.email} onChange={(event) => setRegisterDraft({ ...registerDraft, email: event.target.value })} data-testid="register-email-input" /></ModalField>
            <ModalField id="regRole" label="Peran" icon="role"><select className="h-full min-w-0 flex-1 appearance-none border-0 bg-transparent px-[10px] pr-10 text-xs text-[#2b2526] outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-[#873843]" id="regRole" value={registerDraft.role} onChange={(event) => setRegisterDraft({ ...registerDraft, role: event.target.value, pin: event.target.value === "admin" ? registerDraft.pin : "" })} data-testid="register-role-select"><option value="">Pilih peran</option><option value="karyawan">Karyawan</option><option value="pemilik">Pemilik</option><option value="admin">Admin</option></select><svg className="pointer-events-none absolute right-[13px] size-[15px] fill-none stroke-[#4b4547] [stroke-width:1.8] [stroke-linecap:round] [stroke-linejoin:round]" viewBox="0 0 24 24" aria-hidden="true"><path d="m6 9 6 6 6-6" /></svg></ModalField>
            <div id="adminPinGroup" hidden={registerDraft.role !== "admin"}><ModalField id="regAdminPin" label="PIN admin" icon="pin"><input className="h-full min-w-0 flex-1 border-0 bg-transparent px-[10px] pr-3 text-xs text-[#2b2526] outline-none placeholder:text-[#5b5456] focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-[#873843]" id="regAdminPin" type="password" inputMode="numeric" pattern="[0-9]{6}" maxLength="6" autoComplete="new-password" placeholder="Buat PIN 6 digit" value={registerDraft.pin} onChange={(event) => setRegisterDraft({ ...registerDraft, pin: event.target.value.replace(/\D/g, "").slice(0, 6) })} /></ModalField></div>
            <ModalField id="regPassword" label="Kata sandi" icon="lock"><input className="h-full min-w-0 flex-1 border-0 bg-transparent px-[10px] pr-3 text-xs text-[#2b2526] outline-none placeholder:text-[#5b5456] focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-[#873843]" id="regPassword" type="password" placeholder="••••••••" autoComplete="new-password" value={registerDraft.password} onChange={(event) => setRegisterDraft({ ...registerDraft, password: event.target.value })} data-testid="register-password-input" /></ModalField>
            <p className={`${registerError ? "mb-3 mt-[-10px] text-xs text-[#b3261e]" : "hidden"}`} role="alert" data-testid="register-error">{registerError}</p>
            <button type="submit" className="h-11 w-full rounded-[9px] border-0 bg-[linear-gradient(180deg,#8c3946_0%,#7d303d_100%)] text-[13px] font-bold text-white transition-[filter,transform] hover:brightness-110 active:scale-[0.99] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#873843] disabled:cursor-not-allowed disabled:opacity-70" disabled={!authReady} data-testid="register-submit-button">Buat Akun</button>
            <p className="mt-6 text-center text-[11px] text-[#3b3536]">Sudah punya akun? <a className="font-bold text-[#742c3a] hover:underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#873843]" href="#login" onClick={(event) => { event.preventDefault(); setDialog(""); }}>Masuk</a></p>
          </form>
        </section>
      </div>
      <div className={`toast${toast ? " show" : ""}`} role="status" aria-live="polite" data-testid="toast">{toast}</div>
    </>
  );
}
