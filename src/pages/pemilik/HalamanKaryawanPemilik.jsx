import { useEffect, useMemo, useRef, useState } from "react";
import Tabel from "../../components/shared/Tabel.jsx";
import { readTransactions, subscribeToTransactions } from "../../services/transactionStorage.js";
import { deleteSalesTransaction } from "../../services/supabaseSales.js";
import { loadSyncRuntime } from "../../services/runtimeScripts.js";
import { listAuthProfiles, listCredentialChangeRequests, reviewCredentialChangeRequest, reviewNewAdminAccount } from "../../services/supabaseAuth.js";
import { reportAppError } from "../../services/serviceErrors.js";

const TRANSACTION_DELETE_REQUESTS_KEY = "webkasir_transaction_delete_requests";
const ADMIN_RECOVERY_REQUESTS_KEY = "webkasir_admin_recovery_requests";
const ACCOUNT_REQUESTS_KEY = "webkasir_account_change_requests";
const PASSWORD_REQUESTS_KEY = "webkasir_password_requests";
const rupiah = (amount) => `Rp${Math.round(Number(amount) || 0).toLocaleString("id-ID")}`;

function readUsers() {
  try {
    const users = JSON.parse(localStorage.getItem("webkasir_users") || "{}");
    return users && typeof users === "object" ? users : {};
  } catch { return {}; }
}

function readRequests(key) {
  try {
    const requests = JSON.parse(localStorage.getItem(key) || "[]");
    return Array.isArray(requests) ? requests : [];
  } catch { return []; }
}

function dateTime(value) {
  return value ? new Date(value).toLocaleString("id-ID") : "Waktu tidak diketahui";
}

function Modal({ title, description, onClose, children, className = "" }) {
  const closeRef = useRef(onClose);
  closeRef.current = onClose;
  useEffect(() => {
    const closeOnEscape = (event) => { if (event.key === "Escape") closeRef.current(); };
    document.addEventListener("keydown", closeOnEscape);
    document.body.classList.add("owner-modal-open");
    return () => {
      document.removeEventListener("keydown", closeOnEscape);
      document.body.classList.remove("owner-modal-open");
    };
  }, []);

  return (
    <div className="owner-modal is-open" role="presentation" onMouseDown={(event) => { if (event.target === event.currentTarget) onClose(); }}>
      <div className="owner-modal-backdrop" onClick={onClose} />
      <section className={`owner-dialog ${className}`} role="dialog" aria-modal="true" aria-labelledby="ownerReactDialogTitle">
        <header className="owner-dialog-heading"><div><h2 id="ownerReactDialogTitle">{title}</h2>{description && <p>{description}</p>}</div></header>
        {children}
      </section>
    </div>
  );
}

function SummaryRows({ rows }) {
  return <div className="admin-review-summary">{rows.map(([label, value]) => <div key={label}><small>{label}</small><b>{value || "—"}</b></div>)}</div>;
}

export default function HalamanKaryawanPemilik({ onToast }) {
  const [users, setUsers] = useState(readUsers);
  const [authProfiles, setAuthProfiles] = useState([]);
  const [profileLoadError, setProfileLoadError] = useState("");
  const [adminSettingRequests, setAdminSettingRequests] = useState([]);
  const [adminSettingRequestError, setAdminSettingRequestError] = useState("");
  const [reviewingAdminRequest, setReviewingAdminRequest] = useState("");
  const [reviewingNewAdmin, setReviewingNewAdmin] = useState("");
  const [transactions, setTransactions] = useState(readTransactions);
  const [deleteRequests, setDeleteRequests] = useState(() => readRequests(TRANSACTION_DELETE_REQUESTS_KEY));
  const [recoveryRequests, setRecoveryRequests] = useState(() => readRequests(ADMIN_RECOVERY_REQUESTS_KEY));
  const [accountRequests, setAccountRequests] = useState(() => readRequests(ACCOUNT_REQUESTS_KEY));
  const [passwordRequests, setPasswordRequests] = useState(() => readRequests(PASSWORD_REQUESTS_KEY));
  const [dialog, setDialog] = useState(null);
  const [dialogError, setDialogError] = useState("");
  const [credential, setCredential] = useState("");
  const [confirmation, setConfirmation] = useState("");
  const [submitting, setSubmitting] = useState(false);

  async function refreshAdminSettingRequests() {
    try {
      const requests = await listCredentialChangeRequests();
      const pending = (Array.isArray(requests) ? requests : [])
        .filter((request) => request.role === "admin" && request.status === "pending");
      setAdminSettingRequests(pending);
      window.dispatchEvent(new CustomEvent("webkasir:admin-setting-requests", { detail: { pendingCount: pending.length } }));
      setAdminSettingRequestError("");
    } catch (error) {
      setAdminSettingRequestError(error.message || "Permintaan perubahan akun Admin belum dapat dimuat.");
    }
  }

  async function reviewAdminSettingRequest(request, decision) {
    setReviewingAdminRequest(request.id);
    try {
      await reviewCredentialChangeRequest({ requestId: request.id, decision });
      await refreshAdminSettingRequests();
      const field = request.type === "email" ? "email" : request.type === "name" ? "nama" : "kata sandi";
      onToast(decision === "approve"
        ? `Perubahan ${field} akun Admin ${request.name} disetujui.`
        : `Permintaan perubahan ${field} akun Admin ${request.name} ditolak.`);
    } catch (error) {
      reportAppError(error.message || "Keputusan permintaan akun Admin belum tersimpan.");
      setAdminSettingRequestError(error.message || "Keputusan belum tersimpan. Coba lagi.");
    } finally { setReviewingAdminRequest(""); }
  }

  async function decideNewAdminAccount(profile, decision) {
    setReviewingNewAdmin(profile.id);
    try {
      await reviewNewAdminAccount({ userId: profile.id, decision });
      setAuthProfiles(await listAuthProfiles());
      onToast(decision === "approve"
        ? `Akun Admin ${profile.name || profile.email} disetujui dan sudah aktif.`
        : `Permintaan akun Admin ${profile.name || profile.email} ditolak dan akunnya dihapus.`);
    } catch (error) {
      reportAppError(error.message || "Persetujuan akun Admin belum tersimpan.");
      setProfileLoadError(error.message || "Persetujuan akun Admin belum tersimpan.");
    } finally { setReviewingNewAdmin(""); }
  }

  useEffect(() => {
    const refreshProfiles = async () => {
      try {
        const profiles = await listAuthProfiles();
        setAuthProfiles(profiles);
        const pendingAdmins = profiles.filter((profile) => profile.role === "admin" && !profile.approved && !profile.approved_by_owner);
        window.dispatchEvent(new CustomEvent("webkasir:new-admin-accounts", { detail: { pendingCount: pendingAdmins.length } }));
        setProfileLoadError("");
      } catch (error) {
        reportAppError(error.message || "Daftar akun Supabase belum dapat dimuat.");
        setProfileLoadError(error.message || "Daftar akun Supabase belum dapat dimuat.");
      }
    };
    void refreshProfiles();
    void refreshAdminSettingRequests();
    const refresh = (event) => {
      if (!event?.key || ["webkasir_users", "webkasir_transactions", TRANSACTION_DELETE_REQUESTS_KEY, ADMIN_RECOVERY_REQUESTS_KEY, ACCOUNT_REQUESTS_KEY, PASSWORD_REQUESTS_KEY].includes(event.key)) {
        setUsers(readUsers());
        setTransactions(readTransactions());
        setDeleteRequests(readRequests(TRANSACTION_DELETE_REQUESTS_KEY));
        setRecoveryRequests(readRequests(ADMIN_RECOVERY_REQUESTS_KEY));
        setAccountRequests(readRequests(ACCOUNT_REQUESTS_KEY));
        setPasswordRequests(readRequests(PASSWORD_REQUESTS_KEY));
      }
    };
    window.addEventListener("storage", refresh);
    window.addEventListener("focus", refresh);
    document.addEventListener("visibilitychange", refresh);
    window.addEventListener("webkasir-transactions-change", refresh);
    window.addEventListener("focus", refreshProfiles);
    const profileTimer = window.setInterval(() => {
      if (document.visibilityState !== "hidden") void refreshProfiles();
    }, 10000);
    window.addEventListener("focus", refreshAdminSettingRequests);
    const requestTimer = window.setInterval(() => {
      if (document.visibilityState !== "hidden") void refreshAdminSettingRequests();
    }, 10000);
    const unsubscribeTransactions = subscribeToTransactions(setTransactions);
    return () => {
      window.removeEventListener("storage", refresh);
      window.removeEventListener("focus", refresh);
      document.removeEventListener("visibilitychange", refresh);
      window.removeEventListener("webkasir-transactions-change", refresh);
      window.removeEventListener("focus", refreshProfiles);
      window.clearInterval(profileTimer);
      window.removeEventListener("focus", refreshAdminSettingRequests);
      window.clearInterval(requestTimer);
      unsubscribeTransactions();
    };
  }, []);

  const allAccounts = authProfiles.map((profile) => [profile.email, profile]);
  const activeEmployees = allAccounts.filter(([, user]) => user.role === "karyawan" && user.approved !== false);
  const pendingAdminAccounts = authProfiles.filter((profile) => profile.role === "admin" && !profile.approved && !profile.approved_by_owner);
  const pendingDeleteRequests = deleteRequests.filter((request) => request.status === "pending").sort((a, b) => (b.requestedAt || "").localeCompare(a.requestedAt || ""));
  const pendingRecoveryRequests = recoveryRequests.filter((request) => request.status === "pending").sort((a, b) => (b.requestedAt || "").localeCompare(a.requestedAt || ""));
  const pendingAccountRequests = accountRequests.filter((request) => request.status === "pending" && request.role === "karyawan").sort((a, b) => (b.requestedAt || "").localeCompare(a.requestedAt || ""));
  const pendingPasswordRequests = passwordRequests.filter((request) => request.status === "pending" && findRecoveryAccount(request.email)?.user.role === "karyawan").sort((a, b) => (b.requestedAt || "").localeCompare(a.requestedAt || ""));
  const pendingCredentialRequests = [
    ...pendingAccountRequests.map((request) => ({ ...request, requestSource: "account-change" })),
    ...pendingPasswordRequests.map((request) => ({ ...request, requestSource: "password-reset" })),
    ...pendingRecoveryRequests.map((request) => ({ ...request, requestSource: "admin-recovery" })),
  ].sort((a, b) => (b.requestedAt || "").localeCompare(a.requestedAt || ""));

  const leaderboard = useMemo(() => {
    const employees = new Map(activeEmployees.map(([email, user]) => [email.toLowerCase(), { email, name: user.name || email, orders: 0, sales: 0 }]));
    const byName = new Map([...employees.values()].map((employee) => [employee.name.trim().toLowerCase(), employee]));
    transactions.forEach((transaction) => {
      const email = String(transaction.employeeEmail || "").trim().toLowerCase();
      const name = String(transaction.employee || "Karyawan").trim().toLowerCase();
      const employee = (email && employees.get(email)) || (!email && byName.get(name));
      if (!employee) return;
      employee.orders += 1;
      employee.sales += Number(transaction.total) || 0;
    });
    return [...employees.values()].sort((a, b) => b.orders - a.orders || b.sales - a.sales || a.name.localeCompare(b.name, "id"));
  }, [activeEmployees, transactions]);

  const selectedDeleteRequest = dialog?.type === "transaction-delete"
    ? pendingDeleteRequests.find((request) => request.id === dialog.requestId)
    : null;
  const selectedTransaction = selectedDeleteRequest
    ? transactions.find((transaction) => transaction.id === selectedDeleteRequest.transactionId)
    : null;
  const selectedRecoveryRequest = dialog?.type === "admin-recovery"
    ? pendingRecoveryRequests.find((request) => request.id === dialog.requestId)
    : null;
  const selectedAccountRequest = dialog?.type === "shared-account-request"
    ? pendingCredentialRequests.find((request) => request.id === dialog.requestId && request.requestSource === dialog.requestSource)
    : null;

  function closeDialog() {
    if (submitting) return;
    setDialog(null);
    setDialogError("");
    setCredential("");
    setConfirmation("");
  }

  function updateUsers(next) {
    localStorage.setItem("webkasir_users", JSON.stringify(next));
    setUsers(next);
  }

  function updateRecoveryRequests(next) {
    localStorage.setItem(ADMIN_RECOVERY_REQUESTS_KEY, JSON.stringify(next));
    setRecoveryRequests(next);
  }

  function updateAccountRequests(next) {
    localStorage.setItem(ACCOUNT_REQUESTS_KEY, JSON.stringify(next));
    setAccountRequests(next);
  }

  function updatePasswordRequests(next) {
    localStorage.setItem(PASSWORD_REQUESTS_KEY, JSON.stringify(next));
    setPasswordRequests(next);
  }

  function updateDeleteRequests(next) {
    setDeleteRequests(next);
    return window.WebKasirSync.saveShared(TRANSACTION_DELETE_REQUESTS_KEY, next);
  }

  function deleteAccount(email, allowedRoles) {
    const normalizedEmail = String(email || "").toLowerCase();
    const user = users[normalizedEmail];
    if (!user || !allowedRoles.includes(user.role)) return;
    const roleLabel = user.role === "admin" ? "Admin" : "Karyawan";
    if (!window.confirm(`Hapus akun ${roleLabel} ${user.name || normalizedEmail}? Akun tidak bisa masuk lagi. Riwayat transaksi tetap tersimpan.`)) return;
    const next = { ...users };
    delete next[normalizedEmail];
    updateUsers(next);
    onToast(`Akun ${user.name || normalizedEmail} dihapus.`);
  }

  async function rejectRecoveryRequest(requestId) {
    let sync;
    try { sync = await loadSyncRuntime(); }
    catch (error) { return onToast(error.message || "Keputusan belum tersimpan. Coba lagi saat server kasir terhubung."); }
    const next = recoveryRequests.map((request) => request.id === requestId && request.status === "pending"
      ? { ...request, status: "rejected", reviewedAt: new Date().toISOString(), reviewedBy: "pemilik" }
      : request);
    updateRecoveryRequests(next);
    try {
      await sync.saveShared(ADMIN_RECOVERY_REQUESTS_KEY, next);
      onToast("Permintaan akun atau sandi ditolak.");
    } catch (error) {
      onToast(error.message || "Keputusan belum tersimpan. Coba lagi saat server kasir terhubung.");
    }
  }

  async function rejectDeleteRequest(requestId) {
    const request = deleteRequests.find((item) => item.id === requestId && item.status === "pending");
    if (!request) return;
    const next = deleteRequests.map((item) => item.id === requestId
      ? { ...item, status: "rejected", reviewedAt: new Date().toISOString(), reviewedBy: "pemilik" }
      : item);
    try {
      await updateDeleteRequests(next);
      onToast(`Permintaan hapus pesanan ${request.transactionId} ditolak.`);
    } catch (error) {
      onToast(error.message || "Keputusan belum tersinkron. Coba lagi saat server kasir terhubung.");
    }
  }

  function findRecoveryAccount(email) {
    const normalized = String(email || "").toLowerCase();
    if (users[normalized] && !users[normalized].deleted) return { email: normalized, user: users[normalized] };
    const historical = Object.entries(users).find(([currentEmail, user]) => !user.deleted && currentEmail.toLowerCase() !== normalized && Array.isArray(user.emailHistory) && user.emailHistory.some((entry) => String(entry.email || "").toLowerCase() === normalized));
    if (historical) return { email: historical[0], user: historical[1] };
    const demoUser = window.WebKasirAuth?.demoUsers?.[normalized];
    return demoUser?.role === "admin" ? { email: normalized, user: demoUser } : null;
  }

  function openSharedAccountRequest(request) {
    setDialog({ type: "shared-account-request", requestId: request.id, requestSource: request.requestSource });
    setDialogError("");
    setCredential("");
    setConfirmation("");
  }

  async function rejectSharedAccountRequest(request) {
    let sync;
    try { sync = await loadSyncRuntime(); }
    catch (error) { return onToast(error.message || "Keputusan belum tersimpan. Coba lagi saat server kasir terhubung."); }
    const reviewedAt = new Date().toISOString();
    if (request.requestSource === "account-change") {
      const latestRequests = readRequests(ACCOUNT_REQUESTS_KEY);
      if (!latestRequests.some((item) => item.id === request.id && item.status === "pending")) return onToast("Permintaan ini sudah diverifikasi atau ditutup.");
      const nextRequests = latestRequests.map((item) => item.id === request.id && item.status === "pending"
        ? { ...item, status: "rejected", reviewedAt, reviewedBy: "pemilik", reviewedByRole: "pemilik", reviewNote: "Silakan hubungi Pemilik untuk informasi lebih lanjut." }
        : item);
      updateAccountRequests(nextRequests);
      try { await sync.saveShared(ACCOUNT_REQUESTS_KEY, nextRequests); }
      catch (error) { return onToast(error.message || "Keputusan belum tersimpan. Coba lagi saat server kasir terhubung."); }
    } else {
      const latestRequests = readRequests(PASSWORD_REQUESTS_KEY);
      if (!latestRequests.some((item) => item.id === request.id && item.status === "pending")) return onToast("Permintaan ini sudah diverifikasi atau ditutup.");
      const nextRequests = latestRequests.map((item) => item.id === request.id && item.status === "pending"
        ? { ...item, status: "rejected", reviewedAt, reviewedBy: "pemilik", reviewedByRole: "pemilik" }
        : item);
      updatePasswordRequests(nextRequests);
      try { await sync.saveShared(PASSWORD_REQUESTS_KEY, nextRequests); }
      catch (error) { return onToast(error.message || "Keputusan belum tersimpan. Coba lagi saat server kasir terhubung."); }
    }
    onToast("Permintaan akun atau sandi ditolak.");
  }

  async function approveSharedAccountRequest(event) {
    event.preventDefault();
    if (!selectedAccountRequest) return;
    const requestSource = selectedAccountRequest.requestSource;
    const requestKey = requestSource === "account-change" ? ACCOUNT_REQUESTS_KEY : PASSWORD_REQUESTS_KEY;
    const latestRequests = readRequests(requestKey);
    const currentRequest = latestRequests.find((item) => item.id === selectedAccountRequest.id && item.status === "pending");
    if (!currentRequest) return setDialogError("Permintaan ini sudah diverifikasi atau ditutup.");
    const request = { ...currentRequest, requestSource };
    const isForgotPassword = request.requestSource === "password-reset";
    const account = findRecoveryAccount(request.email);
    if (!account || (!isForgotPassword && !["pemilik", "karyawan"].includes(account.user.role))) return setDialogError("Akun pemohon tidak ditemukan atau role tidak dapat diproses.");
    setSubmitting(true);
    setDialogError("");
    try {
      const sync = await loadSyncRuntime();
      const nextUsers = { ...users };
      const updated = { ...account.user };
      if (isForgotPassword) {
        if (credential.length < 6) throw new Error("Kata sandi sementara minimal 6 karakter.");
        if (credential !== confirmation) throw new Error("Konfirmasi kata sandi sementara tidak sama.");
        Object.assign(updated, await window.WebKasirAuth.createPasswordRecord(credential));
        delete updated.defaultPassword;
        window.WebKasirAuth.addPasswordHistory(updated, "Reset oleh Pemilik setelah verifikasi");
        nextUsers[account.email] = updated;
        const nextRequests = latestRequests.map((item) => item.id === request.id && item.status === "pending"
          ? { ...item, status: "completed", resolvedAt: new Date().toISOString(), resolvedBy: "pemilik", reviewedByRole: "pemilik", resolvedEmail: account.email }
          : item);
        updatePasswordRequests(nextRequests);
        await sync.saveShared(PASSWORD_REQUESTS_KEY, nextRequests);
      } else {
        const currentEmail = account.email;
        if (request.type === "email") {
          const newEmail = String(request.newEmail || "").trim().toLowerCase();
          if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(newEmail)) throw new Error("Alamat email baru tidak valid.");
          const existing = findRecoveryAccount(newEmail);
          if (newEmail !== currentEmail && existing && existing.email !== currentEmail) throw new Error("Email baru sudah digunakan akun lain.");
          if (newEmail !== currentEmail) {
            if (!Array.isArray(updated.emailHistory)) updated.emailHistory = [];
            if (!updated.emailHistory.some((entry) => String(entry.email || "").toLowerCase() === currentEmail.toLowerCase())) window.WebKasirAuth.addEmailHistory(updated, currentEmail, "Email sebelum perubahan");
            window.WebKasirAuth.addEmailHistory(updated, newEmail, "Email disetujui Pemilik");
            if (request.migrationPasswordRecord && !updated.passwordHash) Object.assign(updated, request.migrationPasswordRecord);
            delete updated.defaultPassword;
            nextUsers[currentEmail] = { deleted: true };
            nextUsers[newEmail] = updated;
          }
        } else if (request.type === "password") {
          if (!request.newPasswordRecord?.passwordHash || !request.newPasswordRecord?.passwordSalt) throw new Error("Data permintaan kata sandi tidak lengkap.");
          Object.assign(updated, request.newPasswordRecord);
          delete updated.defaultPassword;
          window.WebKasirAuth.addPasswordHistory(updated, "Perubahan kata sandi disetujui Pemilik");
          nextUsers[currentEmail] = updated;
        } else throw new Error("Jenis permintaan tidak dikenal.");
        const nextRequests = latestRequests.map((item) => item.id === request.id && item.status === "pending"
          ? { ...item, status: "approved", reviewedAt: new Date().toISOString(), reviewedBy: "pemilik", reviewedByRole: "pemilik", resolvedEmail: request.type === "email" ? request.newEmail : currentEmail }
          : item);
        updateAccountRequests(nextRequests);
        await sync.saveShared(ACCOUNT_REQUESTS_KEY, nextRequests);
      }
      updateUsers(nextUsers);
      await sync.saveShared("webkasir_users", nextUsers);
      setDialog(null);
      setCredential("");
      setConfirmation("");
      onToast(isForgotPassword ? "Kata sandi terverifikasi dan direset. Sampaikan sandi sementara secara terpisah." : request.type === "email" ? "Perubahan email terverifikasi dan diterapkan." : "Perubahan kata sandi terverifikasi dan diterapkan.");
    } catch (error) {
      reportAppError(error.message || "Permintaan belum dapat disetujui.");
      setDialogError(error.message || "Permintaan belum dapat disetujui.");
    } finally { setSubmitting(false); }
  }

  async function approveDeleteRequest() {
    if (!selectedDeleteRequest || !selectedTransaction) return setDialogError("Pesanan ini sudah tidak tersedia. Tutup dialog dan tolak permintaan untuk menutupnya.");
    setSubmitting(true);
    setDialogError("");
    try {
      await deleteSalesTransaction(selectedDeleteRequest.transactionId);
      const nextRequests = deleteRequests.map((request) => request.id === selectedDeleteRequest.id
        ? { ...request, status: "approved", reviewedAt: new Date().toISOString(), reviewedBy: "pemilik" }
        : request);
      await updateDeleteRequests(nextRequests);
      setTransactions(readTransactions());
      setDialog(null);
      onToast(`Pesanan ${selectedDeleteRequest.transactionId} dihapus setelah disetujui.`);
    } catch (error) {
      reportAppError(error.message || "Penghapusan belum tersinkron. Coba lagi saat server kasir terhubung.");
      setDialogError(error.message || "Penghapusan belum tersinkron. Coba lagi saat server kasir terhubung.");
    } finally { setSubmitting(false); }
  }

  async function approveRecoveryRequest(event) {
    event.preventDefault();
    if (!selectedRecoveryRequest) return;
    const request = selectedRecoveryRequest;
    const account = findRecoveryAccount(request.email);
    if (!account || (request.type !== "account-change" && account.user.role !== "admin")) return setDialogError("Permintaan atau akun Admin tidak ditemukan.");
    setSubmitting(true);
    setDialogError("");
    try {
      const sync = await loadSyncRuntime();
      const nextUsers = { ...users };
      const nextRequests = [...recoveryRequests];
      const storedRequest = nextRequests.find((item) => item.id === request.id && item.status === "pending");
      if (!storedRequest) throw new Error("Permintaan ini sudah ditinjau.");

      if (request.type === "account-change") {
        const newEmail = String(request.newEmail || account.email).trim().toLowerCase();
        if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(newEmail)) throw new Error("Email baru pada permintaan tidak valid.");
        if (newEmail !== account.email && ((nextUsers[newEmail] && !nextUsers[newEmail].deleted) || window.WebKasirAuth?.demoUsers?.[newEmail])) throw new Error("Email baru sudah digunakan akun lain.");
        if (!request.newName?.trim() || !["admin", "pemilik", "karyawan"].includes(request.newRole)) throw new Error("Nama atau role pada permintaan tidak valid.");
        const updated = { ...account.user, name: request.newName.trim(), role: request.newRole };
        if (updated.name !== String(account.user.name || "")) window.WebKasirAuth.addNameHistory(updated, account.user.name || "—", updated.name, "Nama diubah setelah persetujuan Pemilik");
        if (newEmail !== account.email) {
          if (!Array.isArray(updated.emailHistory)) updated.emailHistory = [];
          if (!updated.emailHistory.some((entry) => String(entry.email).toLowerCase() === account.email.toLowerCase())) window.WebKasirAuth.addEmailHistory(updated, account.email, "Email sebelum perubahan oleh Admin");
          window.WebKasirAuth.addEmailHistory(updated, newEmail, "Email diubah setelah persetujuan Pemilik");
        }
        if (request.newPasswordRecord) {
          Object.assign(updated, request.newPasswordRecord);
          delete updated.defaultPassword;
          window.WebKasirAuth.addPasswordHistory(updated, "Kata sandi diubah setelah persetujuan Pemilik");
        } else if (!updated.passwordHash && updated.defaultPassword) {
          Object.assign(updated, await window.WebKasirAuth.createPasswordRecord(updated.defaultPassword));
          delete updated.defaultPassword;
          window.WebKasirAuth.addPasswordHistory(updated, "Akun demo dimigrasikan");
        }
        if (request.newPinRecord) {
          Object.assign(updated, request.newPinRecord);
          window.WebKasirAuth.addPinHistory(updated, "PIN diubah setelah persetujuan Pemilik");
        }
        if (newEmail !== account.email) nextUsers[account.email] = { deleted: true };
        nextUsers[newEmail] = updated;
        storedRequest.resolvedEmail = newEmail;
      } else {
        const isPin = request.type === "pin";
        if (isPin ? !/^[0-9]{6}$/.test(credential) : credential.length < 6) throw new Error(isPin ? "PIN harus terdiri dari 6 angka." : "Kata sandi minimal 6 karakter.");
        if (credential !== confirmation) throw new Error("Konfirmasi tidak sama.");
        const updated = { ...account.user };
        if (isPin) {
          Object.assign(updated, await window.WebKasirAuth.createPinRecord(credential));
          window.WebKasirAuth.addPinHistory(updated, "PIN dipulihkan oleh Pemilik");
        } else {
          Object.assign(updated, await window.WebKasirAuth.createPasswordRecord(credential));
          delete updated.defaultPassword;
          window.WebKasirAuth.addPasswordHistory(updated, "Kata sandi dipulihkan oleh Pemilik");
        }
        if (!updated.passwordHash && updated.defaultPassword) {
          Object.assign(updated, await window.WebKasirAuth.createPasswordRecord(updated.defaultPassword));
          delete updated.defaultPassword;
          window.WebKasirAuth.addPasswordHistory(updated, "Akun demo dimigrasikan");
        }
        nextUsers[account.email] = updated;
        storedRequest.resolvedEmail = account.email;
      }
      storedRequest.status = "approved";
      storedRequest.reviewedAt = new Date().toISOString();
      storedRequest.reviewedBy = "pemilik";
      localStorage.setItem("webkasir_users", JSON.stringify(nextUsers));
      localStorage.setItem(ADMIN_RECOVERY_REQUESTS_KEY, JSON.stringify(nextRequests));
      setUsers(nextUsers);
      setRecoveryRequests(nextRequests);
      await Promise.all([
        sync.saveShared("webkasir_users", nextUsers),
        sync.saveShared(ADMIN_RECOVERY_REQUESTS_KEY, nextRequests),
      ]);
      setDialog(null);
      setCredential("");
      setConfirmation("");
      onToast(request.type === "account-change" ? "Perubahan akun Admin disetujui dan diterapkan." : `Pemulihan ${request.type === "pin" ? "PIN" : "kata sandi"} Admin disetujui. Sampaikan akses baru secara langsung.`);
    } catch (error) {
      reportAppError(error.message || "Permintaan belum dapat disetujui.");
      setDialogError(error.message || "Permintaan belum dapat disetujui.");
    } finally { setSubmitting(false); }
  }

  function openRecovery(requestId) {
    setDialog({ type: "admin-recovery", requestId });
    setDialogError("");
    setCredential("");
    setConfirmation("");
    const request = pendingRecoveryRequests.find((item) => item.id === requestId);
    if (request && request.type !== "account-change" && !findRecoveryAccount(request.email)) onToast("Akun pemohon tidak ditemukan di akun aktif maupun riwayat emailnya.");
  }

  return (
    <main className="content owner-employees" id="ownerEmployeesView">
      {(pendingAdminAccounts.length > 0 || pendingDeleteRequests.length > 0) && <section className="owner-panel employee-pending-panel" aria-labelledby="verificationRequestsTitle">
        <header className="owner-panel-heading"><div><h2 id="verificationRequestsTitle">Permintaan verifikasi</h2><p>Tinjau penghapusan pesanan atau persetujuan akun Admin baru.</p></div><span>{(pendingAdminAccounts.length + pendingDeleteRequests.length).toLocaleString("id-ID")} permintaan</span></header>
        <div className="employee-pending-list">
          {pendingAdminAccounts.map((profile) => {
            const isBusy = reviewingNewAdmin === profile.id;
            return <article className="employee-pending-card" key={`new-admin-${profile.id}`}>
              <span className="employee-avatar">A</span>
              <span className="employee-pending-identity"><b>Akun Admin baru · {profile.name || "Admin"}</b><small>{profile.email} · {dateTime(profile.created_at)}<br />Akun belum bisa digunakan sebelum disetujui.</small></span>
              <div className="employee-pending-actions">
                <button type="button" className="owner-primary-btn" disabled={Boolean(reviewingNewAdmin)} onClick={() => void decideNewAdminAccount(profile, "approve")}>{isBusy ? "Memproses..." : "Setujui"}</button>
                <button type="button" className="admin-delete-btn" disabled={Boolean(reviewingNewAdmin)} onClick={() => void decideNewAdminAccount(profile, "reject")}>Tolak</button>
              </div>
            </article>;
          })}
          {pendingDeleteRequests.map((request) => {
            const transaction = transactions.find((item) => item.id === request.transactionId);
            const summary = transaction ? (transaction.items || []).map((item) => `${item.name}${item.qty > 1 ? ` × ${item.qty}` : ""}`).join(", ") : "Pesanan sudah tidak ditemukan";
            return <article className="employee-pending-card" key={`delete-order-${request.id}`}>
              <span className="employee-avatar">{String(request.requesterName || "K").trim().slice(0, 1).toUpperCase()}</span>
              <span className="employee-pending-identity"><b>Hapus pesanan · {request.requesterName || "Karyawan"}</b><small>{request.requesterEmail} · {dateTime(request.requestedAt)}<br />{request.transactionId} · {summary} · {transaction ? rupiah(transaction.total) : "—"}</small></span>
              <div className="employee-pending-actions">
                <button type="button" className="owner-primary-btn" disabled={!transaction} onClick={() => { setDialog({ type: "transaction-delete", requestId: request.id }); setDialogError(""); }}>Tinjau &amp; hapus</button>
                <button type="button" className="admin-delete-btn" onClick={() => rejectDeleteRequest(request.id)}>Tolak</button>
              </div>
            </article>;
          })}
        </div>
      </section>}

      {(adminSettingRequests.length > 0 || adminSettingRequestError) && <section className="owner-panel employee-pending-panel" aria-labelledby="adminSettingsRequestsTitle">
        <header className="owner-panel-heading">
          <div><h2 id="adminSettingsRequestsTitle">Permintaan pengaturan Admin</h2><p>Perubahan nama, email, dan kata sandi Admin menunggu persetujuan Pemilik.</p></div>
          <span>{adminSettingRequests.length.toLocaleString("id-ID")} permintaan</span>
        </header>
        {adminSettingRequestError && <p className="runtime-error" role="alert">{adminSettingRequestError}</p>}
        <div className="employee-pending-list">
          {adminSettingRequests.map((request) => {
            const isBusy = reviewingAdminRequest === request.id;
            const field = request.type === "email" ? "Ganti email" : request.type === "name" ? "Ganti nama" : "Ganti kata sandi";
            const detail = request.type === "email" ? `Email baru: ${request.newEmail}`
              : request.type === "name" ? `Nama baru: ${request.newName}`
                : "Kata sandi baru akan diterapkan setelah disetujui.";
            return <article className="employee-pending-card" key={request.id}>
              <span className="employee-avatar">{String(request.name || "A").trim().slice(0, 1).toUpperCase()}</span>
              <span className="employee-pending-identity"><b>{request.name || "Admin"} · {field}</b><small>{request.email} · {dateTime(request.requestedAt)}<br />{detail}</small></span>
              <div className="employee-pending-actions">
                <button type="button" className="owner-primary-btn" disabled={Boolean(reviewingAdminRequest)} onClick={() => void reviewAdminSettingRequest(request, "approve")}>{isBusy ? "Memproses..." : "Setujui"}</button>
                <button type="button" className="admin-delete-btn" disabled={Boolean(reviewingAdminRequest)} onClick={() => void reviewAdminSettingRequest(request, "reject")}>Tolak</button>
              </div>
            </article>;
          })}
        </div>
      </section>}

      {pendingCredentialRequests.length > 0 && <section className="owner-panel employee-pending-panel" id="accountRequestsPanel">
        <header className="owner-panel-heading"><div><h2>Permintaan akun dan sandi</h2><p>Permintaan Karyawan dapat diverifikasi oleh Pemilik atau Admin; cukup satu persetujuan.</p></div><span>{pendingCredentialRequests.length.toLocaleString("id-ID")} permintaan</span></header>
        <div className="employee-pending-list">{pendingCredentialRequests.map((request, index) => {
          const isSharedRequest = request.requestSource !== "admin-recovery";
          const isPasswordReset = request.requestSource === "password-reset";
          const typeLabel = isSharedRequest
            ? isPasswordReset ? "Lupa kata sandi" : request.type === "email" ? "Perubahan email" : "Perubahan kata sandi"
            : request.type === "pin" ? "Lupa PIN Admin" : request.type === "password" ? "Lupa kata sandi Admin" : "Perubahan akun Admin";
          const displayName = request.name || request.requesterName || request.email;
          return <article className="employee-pending-card" key={`${request.requestSource}-${request.id || `${request.email}-${index}`}`}><span className="employee-avatar">{request.role === "admin" || request.requestSource === "admin-recovery" ? "A" : "K"}</span><span className="employee-pending-identity"><b>{displayName} · {typeLabel}</b><small>{request.email} · {dateTime(request.requestedAt)}{request.type === "email" ? ` · Email baru: ${request.newEmail}` : ""}</small></span>{isSharedRequest ? <><button type="button" className="owner-primary-btn" onClick={() => openSharedAccountRequest(request)}>{isPasswordReset ? "Reset" : "Verifikasi"}</button><button type="button" className="admin-delete-btn" onClick={() => rejectSharedAccountRequest(request)}>Tolak</button></> : <><button type="button" className="owner-primary-btn" onClick={() => openRecovery(request.id)}>Tinjau</button><button type="button" className="admin-delete-btn" onClick={() => rejectRecoveryRequest(request.id)}>Tolak</button></>}</article>;
        })}</div>
      </section>}

      <section className="owner-panel employee-account-panel"><header className="owner-panel-heading"><div><h2>Akun Karyawan</h2><p>Akun aktif yang dibuat Admin, dapat dihapus dari sini.</p></div></header>{profileLoadError && <p className="runtime-error" role="alert">{profileLoadError}</p>}<Tabel columns={["NAMA KARYAWAN", "EMAIL", "STATUS", "AKSI"]} ariaLabel="Akun Karyawan"><tbody>{profileLoadError ? <tr><td className="history-empty" colSpan="4">Daftar akun belum dapat dimuat.</td></tr> : activeEmployees.length ? activeEmployees.map(([email, user]) => <tr key={email}><td><b>{user.name || "Karyawan"}</b></td><td>{email}</td><td><span className="admin-active-status">Aktif</span></td><td><button type="button" className="admin-delete-btn" onClick={() => deleteAccount(email, ["karyawan"])}>Hapus akun</button></td></tr>) : <tr><td className="history-empty" colSpan="4">Belum ada akun Karyawan yang aktif.</td></tr>}</tbody></Tabel></section>

      <section className="owner-panel employee-leaderboard"><header className="owner-panel-heading"><div><h2>Leaderboard karyawan</h2><p>Urutan berdasarkan jumlah pesanan yang diselesaikan.</p></div><span>Semua riwayat transaksi</span></header><Tabel columns={["PERINGKAT", "NAMA KARYAWAN", "PESANAN DILAYANI", "TOTAL PENJUALAN"]} ariaLabel="Peringkat karyawan"><tbody>{leaderboard.length ? leaderboard.map((employee, index) => <tr key={employee.email}><td><span className={`employee-rank${index < 3 ? ` employee-rank-top employee-rank-${index + 1}` : ""}`}>{index + 1}</span></td><td><b>{employee.name}</b><small className="employee-email">{employee.email}</small></td><td><b>{employee.orders.toLocaleString("id-ID")}</b></td><td><b>{rupiah(employee.sales)}</b></td></tr>) : <tr><td className="history-empty" colSpan="4">Belum ada karyawan atau transaksi tercatat.</td></tr>}</tbody></Tabel></section>

      {dialog?.type === "transaction-delete" && selectedDeleteRequest && <Modal title="Tinjau penghapusan pesanan" description="Periksa rincian sebelum menyetujui. Penghapusan akan memperbarui riwayat dan laporan penjualan." onClose={closeDialog} className="transaction-delete-review">
        {selectedTransaction ? <>
          <div className="owner-delete-request-meta"><b>{selectedDeleteRequest.requesterName || "Karyawan"}</b><span>{selectedDeleteRequest.requesterEmail || "Email tidak tersedia"} · {dateTime(selectedDeleteRequest.requestedAt)}</span></div>
          <div className="owner-transaction-review-title"><b>{selectedTransaction.id}</b><span>{new Date(`${selectedTransaction.date}T00:00:00`).toLocaleDateString("id-ID", { day: "numeric", month: "long", year: "numeric" })} · {selectedTransaction.time}</span></div>
          <div className="owner-detail-columns"><section><h3>RINCIAN PESANAN</h3>{(selectedTransaction.items || []).map((item) => <div className="owner-detail-item" key={`${item.name}-${item.price}`}><span><b>{item.name}</b><small>{Number(item.qty) || 0} × {rupiah(item.price)}</small></span><b>{rupiah((Number(item.qty) || 0) * (Number(item.price) || 0))}</b></div>)}{!selectedTransaction.items?.length && <p>Tidak ada rincian menu.</p>}<div className="owner-detail-total"><b>Total pesanan</b><b>{rupiah(selectedTransaction.total)}</b></div></section><section><h3>PEMBAYARAN</h3><div className="owner-detail-line"><span>Tipe pembelian</span><b>{selectedTransaction.purchaseType || "Reguler"}</b></div>{selectedTransaction.purchaseType === "Online" && <div className="owner-detail-line"><span>Platform</span><b>{selectedTransaction.onlinePlatform || "Tidak tersedia"}</b></div>}<div className="owner-detail-line"><span>Metode pembayaran</span><b>{selectedTransaction.paymentMethod || "Tidak diketahui"}</b></div><div className="owner-detail-line"><span>Status pembayaran</span><b>Diterima</b></div>{selectedTransaction.paymentMethod === "Tunai" && <><div className="owner-detail-line"><span>Uang diterima</span><b>{rupiah(selectedTransaction.cashReceived)}</b></div><div className="owner-detail-line"><span>Kembalian</span><b>{rupiah(selectedTransaction.change)}</b></div></>}</section></div>
        </> : <p role="status">Pesanan sudah tidak ditemukan. Tutup dialog lalu tolak permintaan untuk menutupnya.</p>}
        <p className="owner-form-error" role="alert">{dialogError}</p><footer className="owner-dialog-actions"><button type="button" className="owner-outline-btn" onClick={closeDialog}>Kembali</button><button type="button" className="admin-delete-btn" disabled={!selectedTransaction || submitting} onClick={approveDeleteRequest}>{submitting ? "Menghapus..." : "Setujui & hapus pesanan"}</button></footer>
      </Modal>}

      {dialog?.type === "shared-account-request" && selectedAccountRequest && (() => {
        const request = selectedAccountRequest;
        const isForgotPassword = request.requestSource === "password-reset";
        const account = findRecoveryAccount(request.email);
        const rows = isForgotPassword
          ? [["Nama akun", account?.user.name || request.name], ["Email", request.email], ["Permintaan", "Reset kata sandi"]]
          : [["Nama akun", account?.user.name || request.name], ["Email saat ini", account?.email || request.email], ...(request.type === "email" ? [["Email baru", request.newEmail]] : []), ["Permintaan", request.type === "email" ? "Perubahan email" : "Perubahan kata sandi"]];
        return <Modal title={isForgotPassword ? "Verifikasi reset kata sandi" : "Verifikasi perubahan akun"} description="Permintaan Karyawan juga tersedia untuk Admin. Satu persetujuan akan langsung menerapkan perubahan." onClose={closeDialog}>
          <SummaryRows rows={rows} />
          {isForgotPassword && <><label className="owner-form-field">Kata sandi sementara<input type="password" autoComplete="new-password" minLength="6" required value={credential} onChange={(event) => setCredential(event.target.value)} /></label><label className="owner-form-field">Ulangi kata sandi sementara<input type="password" autoComplete="new-password" minLength="6" required value={confirmation} onChange={(event) => setConfirmation(event.target.value)} /></label><p className="admin-edit-note">Sampaikan kata sandi sementara secara terpisah setelah verifikasi.</p></>}
        <p className="owner-form-error" role="alert">{account ? dialogError : "Akun tidak ditemukan pada daftar tersinkron. Periksa email atau data akun terlebih dahulu."}</p><footer className="owner-dialog-actions"><button type="button" className="owner-outline-btn" onClick={closeDialog}>Batal</button><button type="button" className="owner-primary-btn" disabled={!account || submitting} onClick={approveSharedAccountRequest}>{submitting ? "Menyimpan..." : isForgotPassword ? "Reset" : "Verifikasi perubahan"}</button></footer>
        </Modal>;
      })()}

      {dialog?.type === "admin-recovery" && selectedRecoveryRequest && (() => {
        const account = findRecoveryAccount(selectedRecoveryRequest.email);
        const request = selectedRecoveryRequest;
        const accountChange = request.type === "account-change";
        const isPin = request.type === "pin";
        return <Modal title={accountChange ? "Tinjau perubahan akun Admin" : "Verifikasi pemulihan Admin"} description={accountChange ? "Periksa perubahan sebelum menyetujuinya." : "Pastikan identitas Admin sudah diverifikasi sebelum menyimpan akses baru."} onClose={closeDialog}>
          {account ? <>
            {accountChange ? <SummaryRows rows={[["Nama saat ini", account.user.name || request.oldName], ["Nama baru", request.newName], ["Email saat ini", account.email], ...(request.newEmail !== account.email ? [["Email baru", request.newEmail]] : []), ["Role saat ini", account.user.role || request.oldRole], ["Role baru", request.newRole], ["Kata sandi", request.newPasswordRecord ? "Kata sandi baru" : "Tidak ada ubahan"], ["PIN Admin", request.newPinRecord ? "PIN baru" : "Tidak ada ubahan"]]} /> : <><SummaryRows rows={[["Nama Admin", account.user.name || request.name || "Admin"], ["Email", account.email], ["Permintaan", isPin ? "Lupa PIN" : "Lupa kata sandi"]]} /><label className="owner-form-field">{isPin ? "PIN sementara" : "Kata sandi sementara"}<input type="password" autoComplete="new-password" inputMode={isPin ? "numeric" : undefined} pattern={isPin ? "[0-9]{6}" : undefined} maxLength={isPin ? 6 : undefined} minLength={isPin ? undefined : 6} required value={credential} onChange={(event) => setCredential(event.target.value)} /></label><label className="owner-form-field">Ulangi {isPin ? "PIN sementara" : "kata sandi sementara"}<input type="password" autoComplete="new-password" inputMode={isPin ? "numeric" : undefined} pattern={isPin ? "[0-9]{6}" : undefined} maxLength={isPin ? 6 : undefined} minLength={isPin ? undefined : 6} required value={confirmation} onChange={(event) => setConfirmation(event.target.value)} /></label><p className="admin-edit-note">Sampaikan {isPin ? "PIN sementara" : "kata sandi sementara"} kepada Admin secara langsung setelah verifikasi.</p></>}
            {accountChange && <p className="admin-edit-note owner-admin-change-request-meta">Permintaan dari {request.requestedBy || "Admin"} · {dateTime(request.requestedAt)}</p>}
          </> : <p role="status">Akun pemohon tidak ditemukan di akun aktif maupun riwayat emailnya.</p>}
          <p className="owner-form-error" role="alert">{dialogError}</p><footer className="owner-dialog-actions"><button type="button" className="owner-outline-btn" onClick={closeDialog}>Batal</button><button type="button" className="owner-primary-btn" disabled={!account || submitting} onClick={approveRecoveryRequest}>{submitting ? "Menyimpan..." : accountChange ? "Setujui perubahan akun" : "Setujui pemulihan"}</button></footer>
        </Modal>;
      })()}
    </main>
  );
}
