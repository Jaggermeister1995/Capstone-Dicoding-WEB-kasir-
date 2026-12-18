import { useEffect, useRef, useState } from "react";
import DashboardLayout from "../../layouts/DashboardLayout.jsx";
import Button from "../../components/shared/Button.jsx";
import AccountSettings from "../AccountSettings.jsx";
import CloseButton from "../../components/shared/ButtonClose.jsx";
import DeleteButton from "../../components/shared/ButtonDelete.jsx";
import SaveButton from "../../components/shared/ButtonSave.jsx";
import { AdminPinGate } from "../../components/shared/WindowPopup.jsx";
import Tabel from "../../components/shared/Tabel.jsx";
import { loadSyncRuntime } from "../../services/runtimeScripts.js";
import { createAuthAccount, getCurrentAuthProfile, listAccountLogs, listAuthProfiles, listCredentialChangeRequests, manageAuthAccount, reviewCredentialChangeRequest, updateAdminPin, updateAuthAccount, verifyAdminPin } from "../../services/supabaseAuth.js";
import { reportAppError, reportErrorNotification } from "../../services/serviceErrors.js";

const ADMIN_RECOVERY_KEY = "webkasir_admin_recovery_requests";
const ROLE_LABELS = { pemilik: "Pemilik", karyawan: "Karyawan", admin: "Admin" };

function readSession() {
  try { return JSON.parse(localStorage.getItem("webkasir_session") || "{}"); }
  catch { return {}; }
}

function readRequests(key) {
  try {
    const requests = JSON.parse(localStorage.getItem(key) || "[]");
    return Array.isArray(requests) ? requests : [];
  } catch { return []; }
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

function requestTimeLabel(value) {
  return value ? new Date(value).toLocaleString("id-ID") : "Baru saja";
}

function SupabaseAccountManager({ currentUserId = "", onToast, onOwnerStatus }) {
  const [profiles, setProfiles] = useState([]);
  const [changeRequests, setChangeRequests] = useState([]);
  const [loadError, setLoadError] = useState("");
  const [requestLoadError, setRequestLoadError] = useState("");
  const [selectedProfile, setSelectedProfile] = useState(null);
  const [editDraft, setEditDraft] = useState({ name: "", email: "", password: "", passwordConfirmation: "" });
  const [editError, setEditError] = useState("");
  const [accountBusy, setAccountBusy] = useState(false);
  const [selectedRequest, setSelectedRequest] = useState(null);
  const [reviewError, setReviewError] = useState("");
  const [reviewing, setReviewing] = useState(false);
  const [inviteOpen, setInviteOpen] = useState(false);
  const [inviteDraft, setInviteDraft] = useState({ name: "", email: "", role: "karyawan", password: "", passwordConfirmation: "", pin: "" });
  const [inviteError, setInviteError] = useState("");
  const [inviting, setInviting] = useState(false);

  async function refreshRequests() {
    try {
      const nextRequests = await listCredentialChangeRequests();
      const list = Array.isArray(nextRequests) ? nextRequests : [];
      const reviewable = list.filter((item) => item.status === "pending"
        && !(item.role === "admin" && item.userId === currentUserId));
      setChangeRequests(reviewable);
      setRequestLoadError("");
      window.dispatchEvent(new CustomEvent("webkasir:credential-requests", { detail: { pendingCount: reviewable.length } }));
    } catch (error) {
      reportAppError(error.message || "Daftar permintaan verifikasi belum dapat dimuat.");
      setRequestLoadError(error.message || "Daftar permintaan verifikasi belum dapat dimuat.");
    }
  }

  async function refresh() {
    try {
      const [nextProfiles] = await Promise.all([listAuthProfiles(), refreshRequests()]);
      setProfiles(nextProfiles);
      const ownerExists = nextProfiles.some((profile) => profile.role === "pemilik" && profile.approved && profile.email_confirmed && !profile.frozen);
      onOwnerStatus(ownerExists ? "available" : "missing");
      setInviteDraft((current) => (!ownerExists && current.role !== "pemilik" ? { ...current, role: "pemilik" } : current));
      setLoadError("");
    } catch (error) {
      onOwnerStatus("error");
      reportAppError(error.message || "Daftar akun Supabase belum dapat dimuat.");
      setLoadError(error.message || "Daftar akun Supabase belum dapat dimuat.");
    }
  }

  const ownerExists = profiles.some((profile) => profile.role === "pemilik" && profile.approved && profile.email_confirmed && !profile.frozen);

  useEffect(() => {
    void refresh();
    const onFocus = () => { void refresh(); };
    const onVisibility = () => {
      if (document.visibilityState !== "hidden") void refreshRequests();
    };
    const timer = window.setInterval(() => {
      if (document.visibilityState !== "hidden") void refreshRequests();
    }, 5000);
    window.addEventListener("focus", onFocus);
    document.addEventListener("visibilitychange", onVisibility);
    return () => {
      window.clearInterval(timer);
      window.removeEventListener("focus", onFocus);
      document.removeEventListener("visibilitychange", onVisibility);
    };
  }, []);

  function closeReviewModal() {
    if (reviewing) return;
    setSelectedRequest(null);
    setReviewError("");
  }

  async function reviewRequest(item, decision) {
    setReviewError("");
    setReviewing(true);
    try {
      await reviewCredentialChangeRequest({ requestId: item.id, decision });
      await refresh();
      setSelectedRequest(null);
      if (decision === "approve") {
        onToast(item.type === "email"
          ? `Email ${item.name} sah diganti menjadi ${item.newEmail}.`
          : item.type === "name"
            ? `Nama ${item.name} sah diganti menjadi ${item.newName}.`
            : `Kata sandi ${item.name} sah diperbarui.`);
      } else {
        onToast(`Permintaan ganti ${item.type === "email" ? "email" : item.type === "name" ? "nama" : "kata sandi"} ${item.name} dihapus.`);
      }
    } catch (error) {
      reportAppError(error.message || "Verifikasi permintaan belum tersimpan.");
      setReviewError(error.message || "Verifikasi permintaan belum tersimpan.");
    } finally {
      setReviewing(false);
    }
  }

  async function sendInvite(event) {
    event.preventDefault();
    setInviteError("");
    if (inviteDraft.password.length < 8) return setInviteError("Sandi awal minimal 8 karakter.");
    if (inviteDraft.password !== inviteDraft.passwordConfirmation) return setInviteError("Konfirmasi sandi belum sama.");
    if (inviteDraft.role === "admin" && !/^\d{6}$/.test(inviteDraft.pin)) return setInviteError("PIN Admin harus terdiri dari 6 angka.");
    setInviting(true);
    try {
      const created = await createAuthAccount({ email: inviteDraft.email, name: inviteDraft.name, requestedRole: inviteDraft.role, password: inviteDraft.password, pin: inviteDraft.pin });
      await refresh();
      setInviteDraft({ name: "", email: "", role: "karyawan", password: "", passwordConfirmation: "", pin: "" });
      setInviteOpen(false);
      onToast(created.pendingOwnerApproval ? "Akun Admin dibuat dan menunggu persetujuan Pemilik." : "Akun telah dibuat");
    } catch (error) {
      reportAppError(error.message || "Akun belum dapat dibuat.");
      setInviteError(error.message || "Akun belum dapat dibuat.");
    } finally {
      setInviting(false);
    }
  }

  function closeInvite() {
    if (inviting) return;
    setInviteOpen(false);
    setInviteError("");
    setInviteDraft((current) => ({ ...current, password: "", passwordConfirmation: "", pin: "" }));
  }

  function openAccountModal(profile) {
    setEditError("");
    setEditDraft({
      name: profile.name || "",
      email: profile.email || "",
      password: "",
      passwordConfirmation: "",
    });
    setSelectedProfile(profile);
  }

  function closeAccountModal() {
    if (accountBusy) return;
    setSelectedProfile(null);
    setEditError("");
  }

  async function saveAccountEdit(event) {
    event.preventDefault();
    if (!selectedProfile) return;
    if (selectedProfile.id === currentUserId) {
      setEditError("Ajukan perubahan akun sendiri melalui Pengaturan Admin agar disetujui Pemilik.");
      return;
    }
    setEditError("");
    const nextName = editDraft.name.trim();
    const nextEmail = editDraft.email.trim().toLowerCase();
    if (!nextName) return setEditError("Nama lengkap wajib diisi.");
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(nextEmail)) return setEditError("Masukkan alamat email yang valid.");
    if (editDraft.password && editDraft.password.length < 8) return setEditError("Kata sandi baru minimal 8 karakter.");
    if (editDraft.password !== editDraft.passwordConfirmation) return setEditError("Konfirmasi kata sandi baru belum sama.");

    setAccountBusy(true);
    try {
      await updateAuthAccount({
        userId: selectedProfile.id,
        name: nextName,
        email: nextEmail,
        password: editDraft.password,
      });
      if (selectedProfile.id === currentUserId) {
        const nextSession = { ...readSession(), name: nextName, email: nextEmail };
        localStorage.setItem("webkasir_session", JSON.stringify(nextSession));
        window.dispatchEvent(new CustomEvent("accountnamechange", { detail: { name: nextName } }));
      }
      await refresh();
      setSelectedProfile(null);
      onToast(`Data akun ${nextName} berhasil diperbarui.`);
    } catch (error) {
      reportAppError(error.message || "Perubahan akun belum tersimpan.");
      setEditError(error.message || "Perubahan akun belum tersimpan.");
    } finally {
      setAccountBusy(false);
    }
  }

  async function updateAccount(profile, action) {
    const actionLabel = action === "delete" ? "dihapus" : action === "freeze" ? "dibekukan" : "diaktifkan kembali";
    if (action === "delete" && !window.confirm(`Hapus akun ${profile.name || profile.email}? Pengguna tidak dapat masuk lagi.`)) return;
    setEditError("");
    setAccountBusy(true);
    try {
      await manageAuthAccount({ userId: profile.id, action });
      await refresh();
      setSelectedProfile(null);
      onToast(`Akun ${profile.name || profile.email} ${actionLabel}.`);
    } catch (error) {
      reportAppError(error.message || "Perubahan akun belum tersimpan.");
      setEditError(error.message || "Perubahan akun belum tersimpan.");
    } finally {
      setAccountBusy(false);
    }
  }

  const roleFor = (profile) => ROLE_LABELS[profile.requested_role || profile.role] || "Karyawan";

  return <>
    <section className="owner-panel admin-pending-panel" aria-labelledby="credentialRequestsTitle">
      <header className="owner-panel-heading">
        <div>
          <h2 id="credentialRequestsTitle">Permintaan Verifikasi</h2>
          <p>Klik baris permintaan untuk melakukan verifikasi</p>
        </div>
        <span>{changeRequests.length} menunggu verifikasi</span>
      </header>
      {requestLoadError ? <p className="runtime-error" role="alert">{requestLoadError}</p> : <Tabel columns={["PEMOHON", "PERAN", "PERMINTAAN", "DETAIL", "WAKTU"]} ariaLabel="Permintaan Verifikasi">
        <tbody>{changeRequests.length ? changeRequests.map((item) => {
          const roleLabel = ROLE_LABELS[item.role] || "Karyawan";
          const detail = item.type === "email"
            ? `${item.email} -> ${item.newEmail}`
            : "Kata sandi baru menunggu verifikasi";
          const openDetail = () => {
            setReviewError("");
            setSelectedRequest(item);
          };
          return <tr
            key={item.id}
            className="admin-request-row"
            tabIndex={0}
            aria-label={`Lihat detail permintaan ${item.name}`}
            onClick={openDetail}
            onKeyDown={(event) => {
              if (["Enter", " "].includes(event.key)) {
                event.preventDefault();
                openDetail();
              }
            }}
          >
            <td><b>{item.name}</b><small className="employee-email">{item.email}</small></td>
            <td>{roleLabel}</td>
            <td>{item.type === "email" ? "Ganti email" : item.type === "name" ? "Ganti nama" : "Ganti kata sandi"}</td>
            <td>{item.type === "email" ? item.newEmail : item.type === "name" ? item.newName : detail}</td>
            <td>{requestTimeLabel(item.requestedAt)}</td>
          </tr>;
        }) : <tr><td colSpan="5" className="history-empty">Belum ada permintaan verifikasi.</td></tr>}</tbody>
      </Tabel>}

      {selectedRequest && <AdminModal title="Detail Permintaan Verifikasi" description="Periksa detail pengajuan sebelum memverifikasi atau menghapus permintaan." onClose={closeReviewModal}>
        <div className="admin-review-summary">
          <div><small>Pemohon</small><b>{selectedRequest.name}</b></div>
          <div><small>Peran</small><b>{ROLE_LABELS[selectedRequest.role] || "Karyawan"}</b></div>
          <div><small>Email akun</small><b>{selectedRequest.email}</b></div>
          <div><small>Permintaan</small><b>{selectedRequest.type === "email" ? "Ganti email" : selectedRequest.type === "name" ? "Ganti nama" : "Ganti kata sandi"}</b></div>
          {selectedRequest.type === "email"
            ? <div><small>Email baru</small><b>{selectedRequest.newEmail}</b></div>
            : selectedRequest.type === "name"
              ? <div><small>Nama baru</small><b>{selectedRequest.newName}</b></div>
              : <div><small>Kata sandi baru</small><b>Siap diterapkan setelah diverifikasi</b></div>}
          <div><small>Waktu pengajuan</small><b>{requestTimeLabel(selectedRequest.requestedAt)}</b></div>
        </div>
        <p className="account-settings-error" role="alert">{reviewError}</p>
        <footer className="owner-dialog-actions admin-verify-modal-actions">
          <DeleteButton type="button" disabled={reviewing} onClick={() => reviewRequest(selectedRequest, "reject")}>
            {reviewing ? "Memproses..." : "Hapus"}
          </DeleteButton>
          <CloseButton disabled={reviewing} onClick={closeReviewModal}>
            Batal
          </CloseButton>
          <Button variant="primary" type="button" className="owner-primary-btn" disabled={reviewing} onClick={() => reviewRequest(selectedRequest, "approve")}>
            {reviewing ? "Memproses..." : "Verifikasi"}
          </Button>
        </footer>
      </AdminModal>}
    </section>

    <section className="owner-panel admin-accounts-panel" aria-labelledby="supabaseAccountsTitle">
      <header className="owner-panel-heading">
        <div><h2 id="supabaseAccountsTitle">Manajemen akun</h2><p>Klik baris akun untuk mengubah akun</p></div>
        <Button variant="primary" type="button" className="owner-primary-btn" onClick={() => { setInviteError(""); setInviteOpen(true); }}>Tambah akun</Button>
      </header>
      {loadError ? <p className="runtime-error" role="alert">{loadError}</p> : <Tabel columns={["NAMA", "EMAIL", "PERAN", "STATUS"]} ariaLabel="Manajemen akun Supabase">
        <tbody>{profiles.length ? profiles.map((profile) => {
          const isCurrentUser = profile.id === currentUserId;
          return <tr
            key={profile.id}
            className="admin-request-row"
            tabIndex={0}
            aria-label={`Lihat dan edit akun ${profile.name || profile.email}`}
            onClick={() => openAccountModal(profile)}
            onKeyDown={(event) => {
              if (["Enter", " "].includes(event.key)) {
                event.preventDefault();
                openAccountModal(profile);
              }
            }}
          >
            <td><b>{profile.name || "-"}</b>{isCurrentUser && <small className="employee-email">Akun aktif saat ini</small>}</td>
            <td>{profile.email}</td>
            <td>{roleFor(profile)}</td>
            <td>{statusFor(profile)}</td>
          </tr>;
        }) : <tr><td colSpan="4" className="history-empty">Belum ada akun Supabase.</td></tr>}</tbody>
      </Tabel>}

      {selectedProfile && <AdminModal title="Edit akun" description={`${roleFor(selectedProfile)} · ${statusFor(selectedProfile)}`} onClose={closeAccountModal} initialFocus>
        <form className="admin-action-form" onSubmit={saveAccountEdit}>
          <label className="owner-form-field">Nama lengkap<input value={editDraft.name} maxLength="80" required readOnly={selectedProfile.id === currentUserId} onChange={(event) => setEditDraft((current) => ({ ...current, name: event.target.value }))} /></label>
          <label className="owner-form-field">Email<input type="email" autoComplete="email" value={editDraft.email} required readOnly={selectedProfile.id === currentUserId} onChange={(event) => setEditDraft((current) => ({ ...current, email: event.target.value }))} /></label>
          <label className="owner-form-field">Kata sandi baru<input type="password" autoComplete="new-password" minLength="8" maxLength="128" placeholder="Kosongkan jika tidak ingin mengubah" value={editDraft.password} disabled={selectedProfile.id === currentUserId} onChange={(event) => setEditDraft((current) => ({ ...current, password: event.target.value, ...(event.target.value ? {} : { passwordConfirmation: "" }) }))} /></label>
          {editDraft.password && <label className="owner-form-field">Ulangi kata sandi baru<input type="password" autoComplete="new-password" minLength="8" maxLength="128" required value={editDraft.passwordConfirmation} onChange={(event) => setEditDraft((current) => ({ ...current, passwordConfirmation: event.target.value }))} /></label>}
          {selectedProfile.id === currentUserId && <p className="admin-edit-note">Ajukan perubahan akun sendiri melalui Pengaturan Admin agar disetujui Pemilik.</p>}
          <p className="account-settings-error" role="alert">{editError}</p>
          <footer className="owner-dialog-actions admin-account-modal-actions">
            {selectedProfile.id !== currentUserId && <div className="admin-modal-danger-group">
              <DeleteButton type="button" disabled={accountBusy} onClick={() => updateAccount(selectedProfile, "delete")}>Hapus</DeleteButton>
              {selectedProfile.approved && <Button type="button" className="admin-state-btn" disabled={accountBusy} onClick={() => updateAccount(selectedProfile, selectedProfile.frozen ? "unfreeze" : "freeze")}>{selectedProfile.frozen ? "Aktifkan" : "Bekukan"}</Button>}
            </div>}
            <div className="admin-modal-primary-group">
              <CloseButton disabled={accountBusy} onClick={closeAccountModal}>Batal</CloseButton>
              {selectedProfile.id !== currentUserId && <SaveButton disabled={accountBusy}>{accountBusy ? "Menyimpan..." : "Simpan"}</SaveButton>}
            </div>
          </footer>
        </form>
      </AdminModal>}

      {inviteOpen && <AdminModal title="Buat akun baru" description={inviteDraft.role === "admin" ? "Akun Admin baru aktif setelah disetujui Pemilik." : "Akun langsung aktif tanpa verifikasi email atau persetujuan tambahan."} onClose={closeInvite} initialFocus>
        <form className="admin-action-form" onSubmit={sendInvite}>
          <label className="owner-form-field">Nama lengkap<input value={inviteDraft.name} maxLength="80" required onChange={(event) => setInviteDraft((current) => ({ ...current, name: event.target.value }))} /></label>
          <label className="owner-form-field">Email<input type="email" autoComplete="email" value={inviteDraft.email} required onChange={(event) => setInviteDraft((current) => ({ ...current, email: event.target.value }))} /></label>
          <label className="owner-form-field">Peran<select value={inviteDraft.role} onChange={(event) => setInviteDraft((current) => ({ ...current, role: event.target.value, pin: "" }))}>{!ownerExists ? <option value="pemilik">Pemilik</option> : <><option value="karyawan">Karyawan</option><option value="pemilik">Pemilik</option><option value="admin">Admin</option></>}</select></label>
          <label className="owner-form-field">Sandi awal<input type="password" autoComplete="new-password" minLength="8" maxLength="128" required value={inviteDraft.password} onChange={(event) => setInviteDraft((current) => ({ ...current, password: event.target.value }))} /></label>
          <label className="owner-form-field">Ulangi sandi awal<input type="password" autoComplete="new-password" minLength="8" maxLength="128" required value={inviteDraft.passwordConfirmation} onChange={(event) => setInviteDraft((current) => ({ ...current, passwordConfirmation: event.target.value }))} /></label>
          {inviteDraft.role === "admin" && <label className="owner-form-field">PIN Admin awal (6 angka)<input type="password" inputMode="numeric" pattern="[0-9]{6}" minLength="6" maxLength="6" autoComplete="new-password" required value={inviteDraft.pin} onChange={(event) => setInviteDraft((current) => ({ ...current, pin: event.target.value.replace(/\D/g, "").slice(0, 6) }))} /></label>}
          <p className="admin-edit-note">Email tidak dikirim. Pastikan alamatnya benar, lalu sampaikan sandi awal kepada pengguna. {!ownerExists && "Buat akun Pemilik sebelum menambahkan akun lain."}</p>
          <p className="account-settings-error" role="alert">{inviteError}</p>
          <footer className="owner-dialog-actions"><CloseButton disabled={inviting} onClick={closeInvite}>Batal</CloseButton><SaveButton disabled={inviting}>{inviting ? "Membuat akun..." : "Buat akun"}</SaveButton></footer>
        </form>
      </AdminModal>}
    </section>
  </>;
}

function statusFor(profile) {
  const emailConfirmed = profile.email_confirmed ?? profile.emailConfirmed;
  if (!emailConfirmed) return "Belum aktif";
  if (profile.frozen) return "Dibekukan";
  if (profile.role === "admin" && !profile.approved && !profile.approved_by_owner) return "Menunggu persetujuan Pemilik";
  return profile.approved ? "Aktif" : "Belum aktif";
}

function AdminAccountLogs() {
  const [logs, setLogs] = useState([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState("");
  const [fieldFilter, setFieldFilter] = useState("semua");
  const [search, setSearch] = useState("");

  async function refreshLogs() {
    try {
      const data = await listAccountLogs();
      setLogs(Array.isArray(data?.logs) ? data.logs : []);
      setLoadError("");
    } catch (error) {
      reportAppError(error.message || "Log akun belum dapat dimuat.");
      setLoadError(error.message || "Log akun belum dapat dimuat.");
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    void refreshLogs();
    const onFocus = () => { void refreshLogs(); };
    const onVisibility = () => {
      if (document.visibilityState !== "hidden") void refreshLogs();
    };
    window.addEventListener("focus", onFocus);
    document.addEventListener("visibilitychange", onVisibility);
    return () => {
      window.removeEventListener("focus", onFocus);
      document.removeEventListener("visibilitychange", onVisibility);
    };
  }, []);

  const query = search.trim().toLocaleLowerCase("id-ID");
  const filteredLogs = logs.filter((entry) => (fieldFilter === "semua" || entry.field === fieldFilter)
    && (!query
      || String(entry.name || "").toLocaleLowerCase("id-ID").includes(query)
      || String(entry.email || "").toLocaleLowerCase("id-ID").includes(query)
      || String(entry.detail || "").toLocaleLowerCase("id-ID").includes(query)
      || String(entry.oldValue || "").toLocaleLowerCase("id-ID").includes(query)
      || String(entry.newValue || "").toLocaleLowerCase("id-ID").includes(query)));

  const filters = [
    ["semua", "Semua"],
    ["login", "Login"],
    ["email", "Email"],
    ["nama", "Nama"],
    ["password", "Kata sandi"],
    ["pin", "PIN"],
  ];

  return (
    <main className="content admin-page" id="log-akun">
      <div className="product-toolbar admin-log-toolbar">
        <label className="product-search">
          <svg className="i" viewBox="0 0 24 24" aria-hidden="true"><circle cx="11" cy="11" r="6.5" /><path d="m16 16 4.5 4.5" /></svg>
          <input type="search" aria-label="Cari nama atau email" placeholder="Cari nama atau email..." value={search} onChange={(event) => setSearch(event.target.value)} />
        </label>
        <div className="product-filters" aria-label="Filter aktivitas log">
          <span>Aktivitas:</span>
          {filters.map(([key, label]) => (
            <Button
              key={key}
              variant="neutral"
              type="button"
              className={fieldFilter === key ? "active" : ""}
              aria-pressed={fieldFilter === key}
              onClick={() => setFieldFilter(key)}
            >
              {label}
            </Button>
          ))}
        </div>
      </div>

      {loadError && <p className="runtime-error" role="alert">{loadError}</p>}

      <section className="owner-panel admin-pending-panel" aria-labelledby="accountChangesLogTitle">
        <header className="owner-panel-heading">
          <div>
            <h2 id="accountChangesLogTitle">Log Aktivitas Akun</h2>
            <p>Histori login serta perubahan email, nama, kata sandi, dan PIN semua akun termasuk Admin.</p>
          </div>
          <span>{filteredLogs.length} aktivitas</span>
        </header>
        <Tabel columns={["WAKTU", "AKUN", "AKTIVITAS", "DETAIL", "SUMBER"]} ariaLabel="Log Aktivitas Akun">
          <tbody>{loading ? <tr><td colSpan="5" className="history-empty">Memuat log akun...</td></tr> : filteredLogs.length ? filteredLogs.map((entry) => {
            const changeSummary = entry.field === "login"
              ? (entry.detail || "Berhasil masuk ke aplikasi")
              : entry.field === "password" || entry.field === "pin"
                ? (entry.detail || entry.label || "Data keamanan diperbarui")
                : `${entry.oldValue || "-"} -> ${entry.newValue || "-"}`;
            return <tr key={entry.id}>
              <td>{requestTimeLabel(entry.at)}</td>
              <td><b>{entry.name}</b><small className="employee-email">{entry.email} · {ROLE_LABELS[entry.role] || "Karyawan"}</small></td>
              <td>{entry.label}</td>
              <td>{changeSummary}</td>
              <td><b>{entry.source || "Sistem"}</b>{entry.actor && <small className="employee-email">{entry.actor}</small>}</td>
            </tr>;
          }) : <tr><td colSpan="5" className="history-empty">Belum ada log aktivitas akun.</td></tr>}</tbody>
        </Tabel>
      </section>
    </main>
  );
}

function AdminPinSettings({ onToast }) {
  const [dialogOpen, setDialogOpen] = useState(false);
  const [draft, setDraft] = useState({ currentPin: "", newPin: "", confirmPin: "" });
  const [error, setError] = useState("");
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (!dialogOpen) return undefined;
    document.body.classList.add("account-action-open");
    const onEscape = (event) => {
      if (event.key === "Escape" && !saving) setDialogOpen(false);
    };
    document.addEventListener("keydown", onEscape);
    return () => {
      document.body.classList.remove("account-action-open");
      document.removeEventListener("keydown", onEscape);
    };
  }, [dialogOpen, saving]);

  function openDialog() {
    setError("");
    setDraft({ currentPin: "", newPin: "", confirmPin: "" });
    setDialogOpen(true);
  }

  function closeDialog() {
    if (saving) return;
    setDialogOpen(false);
    setError("");
  }

  const updateDigitField = (key, value) => {
    setError("");
    setDraft((current) => ({ ...current, [key]: value.replace(/\D/g, "").slice(0, 6) }));
  };

  async function submitPinUpdate(event) {
    event.preventDefault();
    setError("");
    if (!/^\d{6}$/.test(draft.currentPin)) return setError("PIN saat ini harus terdiri dari 6 angka.");
    if (!/^\d{6}$/.test(draft.newPin)) return setError("PIN baru harus terdiri dari 6 angka.");
    if (draft.newPin !== draft.confirmPin) return setError("Konfirmasi PIN baru belum sama.");
    if (draft.newPin === draft.currentPin) return setError("Gunakan PIN baru yang berbeda dari PIN saat ini.");

    setSaving(true);
    try {
      await updateAdminPin({ currentPin: draft.currentPin, newPin: draft.newPin });
      setDraft({ currentPin: "", newPin: "", confirmPin: "" });
      setDialogOpen(false);
      onToast("PIN admin berhasil diperbarui.");
    } catch (pinError) {
      reportAppError(pinError.message || "PIN admin belum dapat diperbarui.");
      setError(pinError.message || "PIN admin belum dapat diperbarui.");
    } finally {
      setSaving(false);
    }
  }

  return (
    <main className="content account-settings" id="pengaturan-admin">
      <div className="account-settings-dialog">
        <div className="account-settings-actions">
          <button type="button" className="account-settings-action" onClick={openDialog}>
            <span className="account-settings-action-icon" aria-hidden="true"><svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"><path d="M20 13c0 5-3.5 7.5-7.66 8.95a1 1 0 0 1-.67-.01C7.5 20.5 4 18 4 13V6l8-3 8 3z" /><path d="m9 12 2 2 4-4" /></svg></span>
            <span>
              <h2>Edit PIN Admin</h2>
              <p>Ubah PIN 6 angka yang digunakan untuk membuka halaman Admin.</p>
            </span>
          </button>
        </div>
      </div>

      {dialogOpen && (
        <div className="account-action-modal is-open" role="presentation" onMouseDown={(event) => { if (event.target === event.currentTarget) closeDialog(); }}>
          <div className="account-action-backdrop" onClick={closeDialog} />
          <section className="account-action-dialog" role="dialog" aria-modal="true" aria-labelledby="changeAdminPinTitle">
            <header className="owner-dialog-heading">
              <div>
                <h2 id="changeAdminPinTitle">Edit PIN Admin</h2>
                <p>Masukkan PIN saat ini untuk memperbarui PIN 6 angka Admin.</p>
              </div>
            </header>
            <form className="account-settings-form" onSubmit={submitPinUpdate}>
              <label>
                PIN saat ini
                <input
                  type="password"
                  inputMode="numeric"
                  pattern="[0-9]{6}"
                  maxLength="6"
                  autoComplete="current-password"
                  placeholder="••••••"
                  autoFocus
                  required
                  value={draft.currentPin}
                  onChange={(event) => updateDigitField("currentPin", event.target.value)}
                />
              </label>
              <label>
                PIN baru (6 angka)
                <input
                  type="password"
                  inputMode="numeric"
                  pattern="[0-9]{6}"
                  maxLength="6"
                  autoComplete="new-password"
                  placeholder="••••••"
                  required
                  value={draft.newPin}
                  onChange={(event) => updateDigitField("newPin", event.target.value)}
                />
              </label>
              <label>
                Ulangi PIN baru
                <input
                  type="password"
                  inputMode="numeric"
                  pattern="[0-9]{6}"
                  maxLength="6"
                  autoComplete="new-password"
                  placeholder="••••••"
                  required
                  value={draft.confirmPin}
                  onChange={(event) => updateDigitField("confirmPin", event.target.value)}
                />
              </label>
              <p className="account-settings-error" role="alert">{error}</p>
              <footer className="owner-dialog-actions">
                <CloseButton disabled={saving} onClick={closeDialog}>Batal</CloseButton>
                <SaveButton disabled={saving}>{saving ? "Menyimpan..." : "Simpan PIN"}</SaveButton>
              </footer>
            </form>
          </section>
        </div>
      )}
    </main>
  );
}

function AdminApp() {
  const [activePage, setActivePage] = useState("admin");
  const [session, setSession] = useState(readSession);
  const [currentUserId, setCurrentUserId] = useState("");
  const [ownerStatus, setOwnerStatus] = useState("checking");
  const [runtimeReady, setRuntimeReady] = useState(false);
  const [runtimeStatus, setRuntimeStatus] = useState("Menyiapkan halaman admin...");
  const [runtimeError, setRuntimeError] = useState("");
  const [pin, setPin] = useState("");
  const [pinError, setPinError] = useState("");
  const [pinRequestSent, setPinRequestSent] = useState(false);
  const [pinSubmitting, setPinSubmitting] = useState(false);
  const [unlocked, setUnlocked] = useState(false);
  const [toast, setToast] = useState("");

  async function refreshOwnerStatus(showLoading = false) {
    if (showLoading) setOwnerStatus("checking");
    try {
      const profiles = await listAuthProfiles();
      const exists = profiles.some((profile) => profile.role === "pemilik" && profile.approved && profile.email_confirmed && !profile.frozen);
      setOwnerStatus(exists ? "available" : "missing");
    } catch {
      setOwnerStatus("error");
    }
  }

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
        void refreshOwnerStatus();
        const currentSession = readSession();
        const nextSession = { ...currentSession, email: profile.email, role: profile.role, name: profile.name || currentSession.name };
        localStorage.setItem("webkasir_session", JSON.stringify(nextSession));
        if (active) {
          setCurrentUserId(profile.id || "");
          setSession(nextSession);
          setRuntimeReady(true);
          setRuntimeStatus("Halaman siap. Masukkan PIN untuk melanjutkan.");
        }
      } catch (error) {
        if (active) {
          reportAppError(error.message || "Halaman admin belum dapat dimuat.");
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
    if (!/^\d{6}$/.test(pin)) return setPinError("PIN admin harus terdiri dari 6 angka.");
    setPinSubmitting(true);
    try {
      await verifyAdminPin(pin);
      document.body.classList.remove("admin-pin-locked");
      setUnlocked(true);
    } catch (error) {
      reportAppError(error.message || "PIN admin tidak sesuai. Coba lagi.");
      setPinError(error.message || "PIN admin tidak sesuai. Coba lagi.");
      setPin("");
    } finally { setPinSubmitting(false); }
  }

  function requestPinRecovery() {
    const email = String(session.email || "").toLowerCase();
    if (!email || session.role !== "admin") return setPinError("Akun Admin tidak ditemukan.");
    const requests = readRequests(ADMIN_RECOVERY_KEY);
    if (!requests.some((item) => item.email === email && item.type === "pin" && item.status === "pending")) {
      requests.push({ id: `ADMIN-REC-${Date.now()}`, type: "pin", email, name: session.name || "Admin", role: "admin", requestedAt: new Date().toISOString(), status: "pending" });
      localStorage.setItem(ADMIN_RECOVERY_KEY, JSON.stringify(requests));
    }
    setPinRequestSent(true);
    setPinError("Permintaan lupa PIN dikirim ke Pemilik untuk verifikasi.");
  }

  function showToast(message) { reportErrorNotification(message); setToast(message); }

  const pageTitle = activePage === "logs" ? "Log Akun" : activePage === "settings" ? "Pengaturan Akun" : "Manajemen Akun";

  return (
    <>
      <DashboardLayout role="admin" activePage={activePage} onNavigate={setActivePage} title={pageTitle}>
        {activePage === "admin" && (
          <main className="content admin-page" id="akun">
            <SupabaseAccountManager currentUserId={currentUserId} onToast={showToast} onOwnerStatus={setOwnerStatus} />
          </main>
        )}
        {activePage === "logs" && <AdminAccountLogs />}
        {activePage === "settings" && (ownerStatus === "available"
          ? <div className="admin-settings-stack"><AccountSettings onToast={showToast} hideDescription /><AdminPinSettings onToast={showToast} /></div>
          : <section className="content admin-page"><div className="owner-panel admin-pending-panel">
            <h2>Pengaturan Admin belum tersedia</h2>
            <p>{ownerStatus === "missing"
              ? "Buat dan aktifkan akun Pemilik terlebih dahulu. Setelah itu, perubahan akun Admin dapat diajukan kepada Pemilik untuk disetujui."
              : ownerStatus === "error"
                ? "Status akun Pemilik belum dapat diperiksa. Periksa koneksi, lalu coba lagi."
                : "Memeriksa status akun Pemilik..."}</p>
            {ownerStatus === "error" && <Button type="button" variant="primary" className="owner-primary-btn" onClick={() => void refreshOwnerStatus(true)}>Coba lagi</Button>}
          </div></section>)}
      </DashboardLayout>
      {!unlocked && <AdminPinGate pin={pin} onPinChange={(value) => { setPin(value); setPinError(""); setPinRequestSent(false); }} onSubmit={submitPin} onForgot={requestPinRecovery} error={pinError} status={runtimeStatus} disabled={!runtimeReady || pinSubmitting} submitting={pinSubmitting} requestSent={pinRequestSent} />}
      <div id="toast" className={`toast${toast ? " show" : ""}`} data-testid="toast" role="status" aria-live="polite">{toast}</div>
    </>
  );
}

export default AdminApp;
