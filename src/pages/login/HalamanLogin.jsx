import { useEffect, useRef, useState } from "react";
import { supabase, supabaseConfigured, supabaseConfigError } from "../../lib/supabaseClient.js";
import { cancelPendingSignup, getAuthSignupStatus, resendSignupOtp, routeForRole, sendPasswordReset, setRecoveredPassword, signInWithProfile, signUpWithProfile, verifySignupOtp } from "../../services/supabaseAuth.js";
import { reportAppError } from "../../services/serviceErrors.js";

const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

function readPendingOwnerSignup() {
  try {
    const value = JSON.parse(sessionStorage.getItem("webkasir_pending_owner_signup") || "null");
    if (value && typeof value === "object") return value;
    const email = sessionStorage.getItem("webkasir_pending_owner_otp") || "";
    return email ? { email, name: email.split("@")[0], role: "pemilik" } : null;
  } catch {
    return null;
  }
}

function hasPasswordRecoveryCallback() {
  return window.location.hash.includes("type=recovery") || window.location.hash.includes("type=invite")
    || ["recovery", "invite"].includes(new URLSearchParams(window.location.search).get("type"));
}

function hasInviteCallback() {
  return window.location.hash.includes("type=invite") || new URLSearchParams(window.location.search).get("type") === "invite";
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

export default function HalamanLogin() {
  const savedEmail = localStorage.getItem("webkasir_email") || "";
  const [email, setEmail] = useState(savedEmail);
  const [password, setPassword] = useState("");
  const [remember, setRemember] = useState(Boolean(savedEmail));
  const [showPassword, setShowPassword] = useState(false);
  const [loginError, setLoginError] = useState("");
  const [dialog, setDialog] = useState(() => hasPasswordRecoveryCallback()
    ? "forgot"
    : "");
  const [toast, setToast] = useState(() => {
    const message = sessionStorage.getItem("webkasir_auth_notice") || "";
    sessionStorage.removeItem("webkasir_auth_notice");
    return message;
  });
  const [registerError, setRegisterError] = useState("");
  const [ownerOtpEmail, setOwnerOtpEmail] = useState(() => sessionStorage.getItem("webkasir_pending_owner_otp") || "");
  const [ownerOtp, setOwnerOtp] = useState("");
  const [ownerOtpError, setOwnerOtpError] = useState("");
  const [ownerOtpSubmitting, setOwnerOtpSubmitting] = useState(false);
  const [ownerCancelSubmitting, setOwnerCancelSubmitting] = useState(false);
  const [pendingOwnerSignup, setPendingOwnerSignup] = useState(readPendingOwnerSignup);
  const [isBootstrapOwnerSignup, setIsBootstrapOwnerSignup] = useState(false);
  const [forgotError, setForgotError] = useState("");
  const [forgotSubmitting, setForgotSubmitting] = useState(false);
  const [recoveryMode, setRecoveryMode] = useState(hasPasswordRecoveryCallback);
  const [inviteMode] = useState(hasInviteCallback);
  const [recoveryPassword, setRecoveryPassword] = useState("");
  const [recoveryConfirmation, setRecoveryConfirmation] = useState("");
  const [registerDraft, setRegisterDraft] = useState(() => {
    const pending = readPendingOwnerSignup();
    return pending
      ? { name: pending.name || "", email: pending.email || "", role: pending.role || "pemilik", password: "" }
      : { name: "", email: "", role: "karyawan", password: "" };
  });
  const [forgotEmail, setForgotEmail] = useState(savedEmail);
  const registerNameRef = useRef(null);
  const forgotEmailRef = useRef(null);

  useEffect(() => {
    if (!supabaseConfigured) return undefined;
    const { data: { subscription } } = supabase.auth.onAuthStateChange((event) => {
      if (event === "PASSWORD_RECOVERY") {
        setRecoveryMode(true);
        setDialog("forgot");
        setForgotError("");
      }
    });
    return () => subscription.unsubscribe();
  }, []);

  useEffect(() => {
    if (!dialog) return undefined;
    const focusTimer = window.setTimeout(() => {
      const target = dialog === "register"
        ? registerNameRef.current
        : dialog === "owner-otp" ? document.getElementById("ownerSignupOtp")
        : recoveryMode ? document.getElementById("recoveryPassword") : forgotEmailRef.current;
      target?.focus();
    }, 100);
    const onEscape = (event) => {
      if (event.key !== "Escape") return;
      if (dialog === "owner-otp") returnToSignupForm();
      else if (dialog === "register") void cancelOwnerSignup();
      else setDialog("");
    };
    document.addEventListener("keydown", onEscape);
    return () => {
      window.clearTimeout(focusTimer);
      document.removeEventListener("keydown", onEscape);
    };
  }, [dialog]);

  useEffect(() => {
    if (dialog !== "owner-otp") return undefined;
    window.history.pushState({ ...(window.history.state || {}), webkasirAuthStep: "otp" }, "", window.location.href);
    const onPopState = () => returnToSignupForm();
    window.addEventListener("popstate", onPopState);
    return () => window.removeEventListener("popstate", onPopState);
  }, [dialog]);

  useEffect(() => {
    if (!toast) return undefined;
    const timer = window.setTimeout(() => setToast(""), 2600);
    return () => window.clearTimeout(timer);
  }, [toast]);

  async function openRegister(event) {
    event.preventDefault();
    setRegisterError("");
    setIsBootstrapOwnerSignup(false);
    setDialog("register");
    if (pendingOwnerSignup) {
      setIsBootstrapOwnerSignup(true);
      setRegisterDraft((current) => ({ ...current, role: "pemilik" }));
      return;
    }
    try {
      const status = await getAuthSignupStatus("pemilik");
      const isBootstrapOwner = status.bootstrap_owner === true;
      setIsBootstrapOwnerSignup(isBootstrapOwner);
      setRegisterDraft((current) => ({
        ...current,
        role: isBootstrapOwner ? "pemilik" : current.role === "pemilik" ? "karyawan" : current.role,
      }));
    } catch (error) {
      const message = error.message || "Status pendaftaran belum dapat diperiksa.";
      reportAppError(message);
      setRegisterError(message);
    }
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
    if (!supabaseConfigured) return setLoginError(supabaseConfigError);
    if (!EMAIL_PATTERN.test(email.trim())) return setLoginError("Masukkan email yang valid.");
    if (password.length < 6) return setLoginError("Kata sandi minimal 6 karakter.");
    const normalizedEmail = email.trim().toLowerCase();
    try {
      const { profile } = await signInWithProfile(normalizedEmail, password);
      if (remember) localStorage.setItem("webkasir_email", normalizedEmail);
      else localStorage.removeItem("webkasir_email");
      localStorage.setItem("webkasir_session", JSON.stringify({ name: profile.name, role: profile.role, email: profile.email }));
      setRecoveryMode(false);
      window.location.hash = `/${routeForRole(profile.role)}`;
    } catch (error) {
      const message = error.message || "Email atau kata sandi tidak sesuai.";
      if (/invalid login credentials/i.test(message)) {
        reportAppError("Email atau kata sandi tidak sesuai.");
        return setLoginError("Email atau kata sandi tidak sesuai.");
      }
      if (/email not confirmed/i.test(message)) {
        reportAppError("Konfirmasi email dari Supabase terlebih dahulu, lalu coba masuk kembali.");
        return setLoginError("Konfirmasi email dari Supabase terlebih dahulu, lalu coba masuk kembali.");
      }
      reportAppError(message);
      return setLoginError(message);
    }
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
    if (registerDraft.password.length < 8) return setRegisterError("Kata sandi minimal 8 karakter.");
    try {
      if (pendingOwnerSignup && newEmail === pendingOwnerSignup.email.toLowerCase() && role === pendingOwnerSignup.role) {
        const updatedPending = { ...pendingOwnerSignup, email: newEmail, name };
        await resendSignupOtp(newEmail);
        sessionStorage.setItem("webkasir_pending_owner_signup", JSON.stringify(updatedPending));
        setPendingOwnerSignup(updatedPending);
        setOwnerOtpEmail(newEmail);
        setOwnerOtp("");
        setOwnerOtpError("");
        setDialog("owner-otp");
        return;
      }

      if (pendingOwnerSignup) {
        await getAuthSignupStatus(role);
        if (!pendingOwnerSignup.userId || !pendingOwnerSignup.cancelToken) {
          throw new Error("Pendaftaran lama belum punya token pembatalan. Hapus akun belum terverifikasi ini dari Supabase Auth, lalu coba daftar lagi.");
        }
        await cancelPendingSignup(pendingOwnerSignup.userId, pendingOwnerSignup.cancelToken);
        sessionStorage.removeItem("webkasir_pending_owner_otp");
        sessionStorage.removeItem("webkasir_pending_owner_signup");
        setPendingOwnerSignup(null);
      }

      const result = await signUpWithProfile({ email: newEmail, password: registerDraft.password, name, requestedRole: role });
      setEmail(newEmail);
      setLoginError("");
      setPassword("");
      if (result.bootstrapOwner && result.emailConfirmationRequired) {
        setOwnerOtpEmail(newEmail);
        sessionStorage.setItem("webkasir_pending_owner_otp", newEmail);
        const pendingSignup = {
          email: newEmail,
          name,
          role,
          userId: result.user?.id,
          cancelToken: result.cancelToken,
        };
        sessionStorage.setItem("webkasir_pending_owner_signup", JSON.stringify(pendingSignup));
        setPendingOwnerSignup(pendingSignup);
        setOwnerOtp("");
        setOwnerOtpError("");
        setDialog("owner-otp");
        return;
      }
      setRegisterDraft({ name: "", email: "", role: "karyawan", password: "" });
      setDialog("");
      setToast(result.bootstrapOwner
        ? "Pemilik pertama berhasil dibuat. Silakan masuk ke akunmu."
        : result.emailConfirmationRequired
        ? role === "pemilik"
          ? "Cek email untuk konfirmasi. Setelah email terkonfirmasi, tunggu persetujuan Pemilik lain."
          : "Cek email untuk konfirmasi akun. Setelah itu, tunggu persetujuan sesuai peran sebelum masuk."
        : role === "pemilik"
          ? "Akun dibuat. Tunggu persetujuan Pemilik lain sebelum masuk."
          : "Akun dibuat. Tunggu persetujuan sesuai peran sebelum masuk.");
    } catch (error) {
      reportAppError(error.message || "Akun belum dapat dibuat.");
      return setRegisterError(/already registered|user already registered/i.test(error.message || "")
        ? "Email ini sudah terdaftar. Silakan masuk atau gunakan email lain."
        : /database error updating user/i.test(error.message || "")
          ? "Pendaftaran Pemilik belum bisa diproses. Minta pemilik project mengaktifkan Authentication → Sign In / Providers → Confirm email di Supabase, lalu coba lagi."
        : error.message || "Akun belum dapat dibuat.");
    }
  }

  async function submitOwnerOtp(event) {
    event.preventDefault();
    setOwnerOtpError("");
    if (!/^\d{6,8}$/.test(ownerOtp.trim())) return setOwnerOtpError("Masukkan kode OTP dari email (6–8 angka).");
    setOwnerOtpSubmitting(true);
    try {
      await verifySignupOtp(ownerOtpEmail, ownerOtp, {
        name: registerDraft.name,
        password: registerDraft.password,
        requestedRole: registerDraft.role,
      });
      sessionStorage.removeItem("webkasir_pending_owner_otp");
      sessionStorage.removeItem("webkasir_pending_owner_signup");
      setPendingOwnerSignup(null);
      setRegisterDraft({ name: "", email: "", role: "karyawan", password: "" });
      setOwnerOtp("");
      setDialog("");
      setToast("Email Pemilik terverifikasi. Sekarang kamu bisa masuk sebagai Pemilik pertama.");
    } catch (error) {
      reportAppError(error.message || "OTP belum dapat diverifikasi. Periksa kode dan coba lagi.");
      setOwnerOtpError(error.message || "OTP belum dapat diverifikasi. Periksa kode dan coba lagi.");
    } finally {
      setOwnerOtpSubmitting(false);
    }
  }

  function returnToSignupForm() {
    setOwnerOtp("");
    setOwnerOtpError("");
    setDialog("register");
  }

  async function cancelOwnerSignup() {
    const closingFromForm = dialog === "register";
    setOwnerOtpError("");
    setOwnerCancelSubmitting(true);
    try {
      if (pendingOwnerSignup) {
        if (!pendingOwnerSignup.userId || !pendingOwnerSignup.cancelToken) {
          // Older pending signups did not persist a cancellation capability.
          // If the Auth row has already been removed manually, clear this stale
          // browser state so the user can start over without being stuck.
          sessionStorage.removeItem("webkasir_pending_owner_otp");
          sessionStorage.removeItem("webkasir_pending_owner_signup");
          setPendingOwnerSignup(null);
          setOwnerOtpEmail("");
          setOwnerOtp("");
          setOwnerOtpError("");
          setRegisterError("");
          setRegisterDraft({ name: "", email: "", role: "karyawan", password: "" });
          setDialog("");
          setToast("Sisa data pendaftaran lama dibersihkan. Formulir sudah direset.");
          return;
        }
        await cancelPendingSignup(pendingOwnerSignup.userId, pendingOwnerSignup.cancelToken);
      }
      sessionStorage.removeItem("webkasir_pending_owner_otp");
      sessionStorage.removeItem("webkasir_pending_owner_signup");
      setPendingOwnerSignup(null);
      setOwnerOtpEmail("");
      setOwnerOtp("");
      setOwnerOtpError("");
      setRegisterError("");
      setRegisterDraft({ name: "", email: "", role: "karyawan", password: "" });
      setDialog("");
      if (!closingFromForm || pendingOwnerSignup) setToast("Pendaftaran dibatalkan dan formulir direset.");
    } catch (error) {
      const message = error.message || "Pendaftaran belum dapat dibatalkan.";
      reportAppError(message);
      if (closingFromForm) setRegisterError(message);
      else setOwnerOtpError(message);
    } finally {
      setOwnerCancelSubmitting(false);
    }
  }

  async function resendOwnerOtp() {
    setOwnerOtpError("");
    try {
      await resendSignupOtp(ownerOtpEmail);
      setOwnerOtpError("OTP baru sudah dikirim. Periksa kotak masuk dan folder spam.");
    } catch (error) {
      reportAppError(error.message || "OTP belum dapat dikirim ulang.");
      setOwnerOtpError(error.message || "OTP belum dapat dikirim ulang.");
    }
  }

  async function submitForgot(event) {
    event.preventDefault();
    setForgotError("");
    const normalizedEmail = forgotEmail.trim().toLowerCase();
    if (!recoveryMode && !EMAIL_PATTERN.test(normalizedEmail)) return setForgotError("Masukkan email yang valid.");
    setForgotSubmitting(true);
    try {
      if (recoveryMode) {
        if (recoveryPassword.length < 8) throw new Error("Kata sandi baru minimal 8 karakter.");
        if (recoveryPassword !== recoveryConfirmation) throw new Error("Konfirmasi kata sandi belum sama.");
        await setRecoveredPassword(recoveryPassword);
        setRecoveryMode(false);
        setRecoveryPassword("");
        setRecoveryConfirmation("");
        setDialog("");
        setToast("Kata sandi berhasil diperbarui. Silakan masuk kembali.");
      } else {
        await sendPasswordReset(normalizedEmail);
        setDialog("");
        setToast("Jika email terdaftar, tautan pemulihan akan dikirim. Periksa kotak masuk dan folder spam.");
      }
    } catch (error) {
      reportAppError(error.message || "Permintaan belum tersimpan. Periksa koneksi lalu coba lagi.");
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
            <p className={`${loginError ? "mb-[10px] mt-[-8px] text-xs text-[#ffe2dc]" : "hidden"}`} id="loginError" role="alert" data-testid="login-error">{loginError}</p>
            <button type="submit" className="group relative flex h-11 w-full items-center justify-center rounded-[7px] border-0 bg-[#f1ddd0] text-[13px] font-bold text-[#4a2027] transition-[background-color,transform] hover:bg-[#f6e6dc] active:scale-[0.99] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-white" data-testid="login-submit-button"><span>Masuk</span><svg className="absolute right-4 size-[17px] fill-none stroke-[#4a2027] [stroke-width:1.6] [stroke-linecap:round] [stroke-linejoin:round] transition-transform group-hover:translate-x-[3px]" viewBox="0 0 24 24" aria-hidden="true"><path d="M4 12h15M13 6l6 6-6 6" /></svg></button>
            <p className="mt-[10px] text-center text-[11px] text-[#fbeeee]">Akun dibuat melalui Dashboard Admin. Hubungi Admin untuk mendapatkan undangan.</p>
          </form>
          <div className="relative z-[1] flex justify-center max-[820px]:hidden" data-testid="login-poster"><img className="block w-full max-w-[352px] border-4 border-[#c8aeae] shadow-[0_6px_18px_rgba(40,10,15,0.25)]" src="https://customer-assets-wrfwihn1.emergentagent.net/job_40fb20d7-49a1-4163-a836-7f3032c12a2c/artifacts/5f7a1a4eb87efc96_poster-icon-login-capstone.png" alt="Web Kasir - Ayam Goreng Bawang Putih Bu Ningsih" /></div>
        </section>
      </main>

      <div className={`fixed inset-0 z-20 flex items-center justify-center overflow-y-auto bg-[rgba(70,60,60,0.42)] px-4 py-6 transition-opacity duration-200 ${dialog === "forgot" ? "visible opacity-100" : "invisible opacity-0"}`} id="forgotModal" aria-hidden={dialog !== "forgot"} onMouseDown={(event) => { if (event.target === event.currentTarget) setDialog(""); }}>
        <section className={`relative m-auto max-h-[calc(100dvh-48px)] w-full max-w-[470px] overflow-y-auto rounded-[20px] bg-white px-[35px] pb-12 pt-[26px] shadow-[0_30px_60px_rgba(0,0,0,0.18)] transition-transform duration-200 max-[420px]:px-5 max-[420px]:pb-8 max-[420px]:pt-6 ${dialog === "forgot" ? "translate-y-0 scale-100" : "translate-y-3.5 scale-[0.98]"}`} role="dialog" aria-modal="true" aria-labelledby="forgotTitle" aria-describedby="forgotModalSub" data-testid="forgot-modal">
          <h2 className="mt-1 text-xl font-bold text-[#222]" id="forgotTitle">{inviteMode ? "Atur kata sandi akun" : recoveryMode ? "Buat kata sandi baru" : "Lupa kata sandi?"}</h2>
          <p className="mb-[22px] mt-1.5 text-xs text-[#4b4547]" id="forgotModalSub">{inviteMode ? "Buat kata sandi untuk melanjutkan aktivasi akun undangan." : recoveryMode ? "Masukkan kata sandi baru untuk akunmu." : "Kami akan mengirim tautan pemulihan ke email akun."}</p>
          <form id="forgotForm" noValidate onSubmit={submitForgot}>
            {recoveryMode ? <>
              <ModalField id="recoveryPassword" label="Kata sandi baru" icon="lock"><input className="h-full min-w-0 flex-1 border-0 bg-transparent px-[10px] pr-3 text-xs text-[#2b2526] outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-[#873843]" id="recoveryPassword" type="password" minLength="8" autoComplete="new-password" value={recoveryPassword} onChange={(event) => setRecoveryPassword(event.target.value)} /></ModalField>
              <ModalField id="recoveryConfirmation" label="Ulangi kata sandi baru" icon="lock"><input className="h-full min-w-0 flex-1 border-0 bg-transparent px-[10px] pr-3 text-xs text-[#2b2526] outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-[#873843]" id="recoveryConfirmation" type="password" minLength="8" autoComplete="new-password" value={recoveryConfirmation} onChange={(event) => setRecoveryConfirmation(event.target.value)} /></ModalField>
            </> : <>
              <ModalField id="forgotEmail" label="Email akun" icon="email"><input className="h-full min-w-0 flex-1 border-0 bg-transparent px-[10px] pr-3 text-xs text-[#2b2526] outline-none placeholder:text-[#5b5456] focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-[#873843]" ref={forgotEmailRef} id="forgotEmail" type="email" placeholder="nama@email.com" autoComplete="email" value={forgotEmail} onChange={(event) => { setForgotEmail(event.target.value); setForgotError(""); }} /></ModalField>
              <p className="mb-[14px] mt-2 rounded-lg bg-[#fbf4f1] px-3 py-2.5 text-xs leading-[1.5] text-[#74645f]">Jika email terdaftar, Supabase Auth akan mengirim tautan untuk mengatur ulang kata sandi.</p>
            </>}
            <p className={`${forgotError ? "mb-3 mt-[-10px] text-xs text-[#b3261e]" : "hidden"}`} role="alert">{forgotError}</p>
            <button type="submit" disabled={forgotSubmitting} className="h-11 w-full rounded-[9px] border-0 bg-[linear-gradient(180deg,#8c3946_0%,#7d303d_100%)] text-[13px] font-bold text-white transition-[filter,transform] hover:brightness-110 active:scale-[0.99] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#873843] disabled:cursor-wait disabled:opacity-70">{forgotSubmitting ? "Memproses..." : recoveryMode ? "Simpan kata sandi baru" : "Kirim tautan pemulihan"}</button>
            <button type="button" className="mt-2 h-11 w-full rounded-[9px] border border-[#ece7e2] bg-white text-[13px] font-bold text-[#2a2224] transition-colors hover:bg-[#faf7f5] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#873843]" onClick={() => setDialog("")}>Batal</button>
          </form>
        </section>
      </div>

      <div className={`fixed inset-0 z-20 flex items-center justify-center overflow-y-auto bg-[rgba(70,60,60,0.42)] px-4 py-6 transition-opacity duration-200 ${dialog === "register" || dialog === "owner-otp" ? "visible opacity-100" : "invisible opacity-0"}`} id="registerModal" aria-hidden={dialog !== "register" && dialog !== "owner-otp"} onMouseDown={(event) => { if (event.target === event.currentTarget && dialog === "register") void cancelOwnerSignup(); }}>
        <section className={`relative m-auto max-h-[calc(100dvh-48px)] w-full max-w-[470px] overflow-y-auto rounded-[20px] bg-white px-[35px] pb-12 pt-[26px] shadow-[0_30px_60px_rgba(0,0,0,0.18)] transition-transform duration-200 max-[420px]:px-5 max-[420px]:pb-8 max-[420px]:pt-6 ${dialog === "register" || dialog === "owner-otp" ? "translate-y-0 scale-100" : "translate-y-3.5 scale-[0.98]"}`} role="dialog" aria-modal="true" aria-labelledby="registerTitle" data-testid="register-modal">
          <button type="button" aria-label="Tutup dan batalkan pendaftaran" title="Tutup" disabled={ownerCancelSubmitting || ownerOtpSubmitting} className="absolute right-3 top-3 grid size-9 place-items-center rounded-full border-0 bg-transparent text-2xl leading-none text-[#554a4c] hover:bg-[#f7f1ee] disabled:opacity-60" onClick={cancelOwnerSignup}>×</button>
          {dialog === "owner-otp" && <button type="button" className="mb-2 inline-flex min-h-10 items-center gap-1 rounded-md border-0 bg-transparent pr-3 text-sm font-bold text-[#742c3a] hover:underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#873843]" onClick={returnToSignupForm}><span aria-hidden="true">←</span> Kembali ke form daftar</button>}
          <h2 className="mt-1 text-xl font-bold text-[#222]" id="registerTitle">{dialog === "owner-otp" ? "Verifikasi email" : "Buat akun baru"}</h2>
          <p className="mb-[22px] mt-1.5 text-xs text-[#4b4547]">{dialog === "owner-otp" ? `Masukkan kode OTP yang dikirim ke ${ownerOtpEmail}.` : pendingOwnerSignup ? "Kamu bisa mengubah nama, email, role, atau kata sandi. Perubahan dipakai setelah verifikasi." : isBootstrapOwnerSignup ? "Buat akun Pemilik pertama. Verifikasi email dengan kode OTP sebelum masuk." : "Akun baru perlu konfirmasi email dan persetujuan sesuai perannya sebelum bisa masuk."}</p>
          {dialog === "owner-otp" ? <form id="ownerOtpForm" noValidate onSubmit={submitOwnerOtp}>
            <ModalField id="ownerSignupOtp" label="Kode OTP email" icon="lock"><input className="h-full min-w-0 flex-1 border-0 bg-transparent px-[10px] pr-3 text-xs tracking-[0.25em] text-[#2b2526] outline-none placeholder:text-[#8b8584] focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-[#873843]" id="ownerSignupOtp" type="text" inputMode="numeric" autoComplete="one-time-code" maxLength="8" placeholder="Masukkan kode" value={ownerOtp} onChange={(event) => setOwnerOtp(event.target.value.replace(/\D/g, ""))} data-testid="owner-signup-otp-input" /></ModalField>
            <p className={`${ownerOtpError ? "mb-3 mt-[-10px] text-xs text-[#b3261e]" : "hidden"}`} role="alert">{ownerOtpError}</p>
            <button type="submit" disabled={ownerOtpSubmitting || ownerCancelSubmitting} className="h-11 w-full rounded-[9px] border-0 bg-[linear-gradient(180deg,#8c3946_0%,#7d303d_100%)] text-[13px] font-bold text-white transition-[filter,transform] hover:brightness-110 active:scale-[0.99] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#873843] disabled:cursor-wait disabled:opacity-70">{ownerOtpSubmitting ? "Memverifikasi..." : "Verifikasi email"}</button>
            <button type="button" className="mt-2 h-11 w-full rounded-[9px] border border-[#ece7e2] bg-white text-[13px] font-bold text-[#2a2224] transition-colors hover:bg-[#faf7f5] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#873843]" onClick={resendOwnerOtp}>Kirim ulang OTP</button>
          </form> : <form id="registerForm" noValidate onSubmit={submitRegistration} data-testid="register-form">
            <ModalField id="regName" label="Nama lengkap" icon="person"><input className="h-full min-w-0 flex-1 border-0 bg-transparent px-[10px] pr-3 text-xs text-[#2b2526] outline-none placeholder:text-[#5b5456] focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-[#873843]" ref={registerNameRef} id="regName" type="text" placeholder="Nama kamu" value={registerDraft.name} onChange={(event) => setRegisterDraft({ ...registerDraft, name: event.target.value })} data-testid="register-name-input" /></ModalField>
            <ModalField id="regEmail" label="Email" icon="check"><input className="h-full min-w-0 flex-1 border-0 bg-transparent px-[10px] pr-3 text-xs text-[#2b2526] outline-none placeholder:text-[#5b5456] focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-[#873843]" id="regEmail" type="email" placeholder="nama@email.com" value={registerDraft.email} onChange={(event) => setRegisterDraft({ ...registerDraft, email: event.target.value })} data-testid="register-email-input" /></ModalField>
            <ModalField id="regRole" label="Peran yang diminta" icon="role"><select className="h-full min-w-0 flex-1 appearance-none border-0 bg-transparent px-[10px] pr-10 text-xs text-[#2b2526] outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-[#873843]" id="regRole" value={registerDraft.role} onChange={(event) => setRegisterDraft({ ...registerDraft, role: event.target.value })} data-testid="register-role-select">{isBootstrapOwnerSignup ? <option value="pemilik">Pemilik</option> : <><option value="karyawan">Karyawan</option><option value="pemilik">Pemilik</option><option value="admin">Admin</option></>}</select><svg className="pointer-events-none absolute right-[13px] size-[15px] fill-none stroke-[#4b4547] [stroke-width:1.8] [stroke-linecap:round] [stroke-linejoin:round]" viewBox="0 0 24 24" aria-hidden="true"><path d="m6 9 6 6 6-6" /></svg></ModalField>
            <ModalField id="regPassword" label="Kata sandi (minimal 8 karakter)" icon="lock"><input className="h-full min-w-0 flex-1 border-0 bg-transparent px-[10px] pr-3 text-xs text-[#2b2526] outline-none placeholder:text-[#5b5456] focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-[#873843]" id="regPassword" type="password" minLength="8" placeholder="Minimal 8 karakter" autoComplete="new-password" value={registerDraft.password} onChange={(event) => setRegisterDraft({ ...registerDraft, password: event.target.value })} data-testid="register-password-input" /></ModalField>
            <p className={`${registerError ? "mb-3 mt-[-10px] text-xs text-[#b3261e]" : "hidden"}`} role="alert" data-testid="register-error">{registerError}</p>
            {pendingOwnerSignup
              ? <button type="submit" className="h-11 w-full rounded-[9px] border-0 bg-[linear-gradient(180deg,#8c3946_0%,#7d303d_100%)] text-[13px] font-bold text-white transition-[filter,transform] hover:brightness-110 active:scale-[0.99] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#873843]">Simpan perubahan &amp; kirim OTP</button>
              : <button type="submit" className="h-11 w-full rounded-[9px] border-0 bg-[linear-gradient(180deg,#8c3946_0%,#7d303d_100%)] text-[13px] font-bold text-white transition-[filter,transform] hover:brightness-110 active:scale-[0.99] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#873843] disabled:cursor-not-allowed disabled:opacity-70" data-testid="register-submit-button">Buat Akun</button>}
            <p className="mt-6 text-center text-[11px] text-[#3b3536]">Sudah punya akun? <a className="font-bold text-[#742c3a] hover:underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#873843]" href="#login" onClick={(event) => { event.preventDefault(); void cancelOwnerSignup(); }}>Masuk</a></p>
          </form>}
        </section>
      </div>
      <div className={`toast${toast ? " show" : ""}`} role="status" aria-live="polite" data-testid="toast">{toast}</div>
    </>
  );
}
