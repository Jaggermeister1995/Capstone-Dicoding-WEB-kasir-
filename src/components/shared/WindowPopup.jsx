import Button from "./Button.jsx";

const rupiah = (amount) => `Rp${Math.round(Number(amount) || 0).toLocaleString("id-ID")}`;
const platforms = ["GoFood", "GrabFood", "ShopeeFood"];

function TotalPembayaran({ total }) {
  return <div className="payment-total"><span>Total yang harus dibayar</span><b>{rupiah(total)}</b></div>;
}

function PopupQris({ total, qrisImage, onClose }) {
  return (
    <>
      <div className="payment-backdrop" data-payment-close onClick={onClose} />
      <section className="payment-dialog qris-dialog" role="dialog" aria-modal="true" aria-labelledby="paymentTitle" data-testid="qris-modal">
        <header className="payment-heading"><div><h2 id="paymentTitle">Kode QRIS</h2><p>Pindai kode ini untuk menyelesaikan pembayaran.</p></div></header>
        <TotalPembayaran total={total} />
        <img className="qris-image" src={qrisImage} alt="Kode QRIS untuk pembayaran" />
        <Button className="payment-primary" type="button" data-payment-action="close-qris" onClick={onClose}>Tutup</Button>
      </section>
    </>
  );
}

function OpsiPembelian({ purchaseType, onChange }) {
  return (
    <div className="payment-field">
      <span className="payment-label">Tipe pembelian</span>
      <div className="method-options">
        <Button className={`method-option ${purchaseType === "Reguler" ? "selected" : ""}`} type="button" data-purchase-type="Reguler" onClick={() => onChange?.("Reguler")}><span className="radio-dot" /><span><b>Reguler</b><small>Pembelian langsung</small></span></Button>
        <Button className={`method-option ${purchaseType === "Online" ? "selected" : ""}`} type="button" data-purchase-type="Online" onClick={() => onChange?.("Online")}><span className="radio-dot" /><span><b>Online</b><small>Pesanan dari aplikasi</small></span></Button>
      </div>
    </div>
  );
}

function OpsiPlatform({ onlinePlatform, onChange }) {
  return (
    <div className="payment-field">
      <span className="payment-label">Pilih platform online</span>
      <div className="online-platform-options">
        {platforms.map((platform) => <Button key={platform} className={`method-option online-platform-option ${onlinePlatform === platform ? "selected" : ""}`} type="button" data-online-platform={platform} onClick={() => onChange?.(platform)}><span className="radio-dot" /><b>{platform}</b></Button>)}
      </div>
    </div>
  );
}

function RincianOnline({ onlinePlatform, selectedOnlinePayment }) {
  return (
    <div className="payment-field">
      <span className="payment-label">Metode pembayaran online</span>
      <div className="online-settlement-card"><span className="online-settlement-icon">↗</span><span><b>{selectedOnlinePayment || "Pilih platform online terlebih dahulu"}</b><small>{selectedOnlinePayment ? `Pesanan tercatat melalui ${onlinePlatform}. Pembayaran diselesaikan di akun merchant.` : "Metode akan terpilih otomatis setelah platform dipilih."}</small></span></div>
    </div>
  );
}

function RincianTunai({ cashReceived, change, onChange }) {
  return (
    <>
      <div className="payment-field"><label htmlFor="cashReceived">Uang diterima</label><div className="payment-input-wrap"><span>Rp</span><input id="cashReceived" type="number" min="0" step="1000" placeholder="Masukkan nominal" value={cashReceived || ""} onChange={(event) => onChange?.(Number(event.target.value) || 0)} data-testid="cash-received-input" /></div></div>
      <div className="payment-field"><span className="payment-label">Kembalian</span><div className="payment-change"><b id="cashChange">{rupiah(change)}</b><small>Terhitung otomatis</small></div></div>
    </>
  );
}

function RincianNonTunai({ bankAccount, qrisImage, noncashMethod, onShowQris, onSelectTransfer }) {
  const bank = bankAccount || {};
  return (
    <>
      <div className="payment-field"><span className="payment-label">QRIS</span>{qrisImage ? <Button className="payment-option qris-option" type="button" data-payment-action="show-qris" onClick={onShowQris}><span className="qr-icon">▦</span><span><b>Tampilkan QRIS</b><small>Buka kode QR untuk pembayaran</small></span><span className="option-arrow">›</span></Button> : <p className="payment-setting-unavailable">QRIS belum tersedia untuk pembayaran ini.</p>}</div>
      <div className="payment-field"><span className="payment-label">Nomor rekening</span>{bank.number ? <div className="bank-card"><b className="bank-badge">{bank.bank || "BANK"}</b><span><b>a.n. {bank.owner || "Pemilik"}</b><small>{bank.number}</small></span><Button className={`transfer-select ${noncashMethod === "Transfer" ? "selected" : ""}`} type="button" data-payment-action="select-transfer" onClick={onSelectTransfer}>{noncashMethod === "Transfer" ? "Dipilih" : "Pilih"}</Button></div> : <p className="payment-setting-unavailable">Rekening transfer belum tersedia.</p>}</div>
    </>
  );
}

function OpsiMetode({ paymentMethod, onChange, hasNoncashOptions }) {
  return (
    <>
      <h3 className="method-title">Metode pembayaran</h3>
      <div className="method-options">
        <Button className={`method-option ${paymentMethod === "cash" ? "selected" : ""}`} type="button" data-payment-method="cash" onClick={() => onChange?.("cash")}><span className="radio-dot" /><b>Tunai</b></Button>
        <Button className={`method-option ${paymentMethod !== "cash" ? "selected" : ""}`} type="button" data-payment-method="noncash" disabled={!hasNoncashOptions} onClick={() => onChange?.("noncash")}><span className="radio-dot" /><span><b>Non-tunai</b><small>{hasNoncashOptions ? "QRIS / Transfer Bank" : "QRIS dan rekening belum tersedia"}</small></span></Button>
      </div>
    </>
  );
}

function OpsiStruk({ receiptAfterPayment, onChange }) {
  return (
    <div className="receipt-section">
      <h3>Cetak struk</h3><p>Cetak bukti pembayaran setelah transaksi selesai.</p>
      <label className="receipt-toggle"><span className="receipt-icon">▤</span><span><b>Cetak struk setelah pembayaran</b><small>Struk akan dicetak melalui printer kasir.</small></span><input type="checkbox" id="receiptToggle" checked={receiptAfterPayment} onChange={(event) => onChange?.(event.target.checked)} /><span className="toggle-ui" /></label>
    </div>
  );
}

function PopupPembayaranUtama(props) {
  const { total, purchaseType, onlinePlatform, selectedOnlinePayment, paymentMethod, cashReceived, change, noncashMethod, bankAccount, qrisImage, receiptAfterPayment, error, submitting, onClose, onSubmit, onPurchaseTypeChange, onPlatformChange, onPaymentMethodChange, onCashReceivedChange, onReceiptChange, onShowQris, onSelectTransfer } = props;
  const online = purchaseType === "Online";
  const cash = !online && paymentMethod === "cash";
  return (
    <>
      <div className="payment-backdrop" data-payment-close onClick={onClose} />
      <section className="payment-dialog" role="dialog" aria-modal="true" aria-labelledby="paymentTitle" data-testid="payment-dialog">
        <header className="payment-heading"><div><h2 id="paymentTitle">Pembayaran</h2><p>{online ? "Metode pembayaran mengikuti platform merchant yang dipilih." : "Pilih metode pembayaran untuk menyelesaikan pesanan."}</p></div></header>
        <TotalPembayaran total={total} />
        <OpsiPembelian purchaseType={purchaseType} onChange={onPurchaseTypeChange} />
        {online && <OpsiPlatform onlinePlatform={onlinePlatform} onChange={onPlatformChange} />}
        {online ? <RincianOnline onlinePlatform={onlinePlatform} selectedOnlinePayment={selectedOnlinePayment} /> : cash ? <RincianTunai cashReceived={cashReceived} change={change} onChange={onCashReceivedChange} /> : <RincianNonTunai bankAccount={bankAccount} qrisImage={qrisImage} noncashMethod={noncashMethod} onShowQris={onShowQris} onSelectTransfer={onSelectTransfer} />}
        {!online && <OpsiMetode paymentMethod={paymentMethod} onChange={onPaymentMethodChange} hasNoncashOptions={Boolean(qrisImage || bankAccount?.number)} />}
        <OpsiStruk receiptAfterPayment={receiptAfterPayment} onChange={onReceiptChange} />
        <p className="payment-error" id="paymentError" role="alert">{error}</p>
        <footer className="payment-actions"><Button className="payment-secondary" type="button" data-payment-close onClick={onClose}>Kembali</Button><Button className="payment-primary" type="button" data-payment-action="complete" disabled={submitting} onClick={onSubmit}>{submitting ? "Menyimpan pesanan…" : "Selesaikan Pembayaran"}</Button></footer>
      </section>
    </>
  );
}

function PopupSukses() {
  return (
    <>
      <div className="payment-backdrop" aria-hidden="true" />
      <section className="saved-dialog" role="alertdialog" aria-modal="true" aria-labelledby="paymentSuccessTitle" data-testid="payment-success">
        <h2 id="paymentSuccessTitle">Pesanan Disimpan</h2>
        <div className="saved-check" aria-hidden="true"><svg viewBox="0 0 48 48"><path d="m8 25 10 10L40 12" /></svg></div>
        <p>Transaksi berhasil disimpan.</p><small>Menutup otomatis...</small>
        <div className="saved-progress"><span /></div>
      </section>
    </>
  );
}

export default function PopupPembayaran({ view = "payment", ...props }) {
  if (view === "success") return <PopupSukses />;
  if (view === "qris") return <PopupQris total={props.total} qrisImage={props.qrisImage} onClose={props.onQrisClose || props.onClose} />;
  return <PopupPembayaranUtama {...props} />;
}

export function DetailRiwayat({ transaction, onClose, onPrint }) {
  if (!transaction) return null;
  const date = new Date(`${transaction.date}T00:00:00`).toLocaleDateString("id-ID", { day: "numeric", month: "long", year: "numeric" });
  const typeLabel = transaction.purchaseType || "Reguler";

  return <>
    <div className="detail-backdrop" data-detail-close onClick={onClose} />
    <section className="history-detail-dialog" role="dialog" aria-modal="true" aria-labelledby="detailTitle" data-testid="history-detail-dialog">
      <header className="detail-heading"><div><h2 id="detailTitle">Detail Pesanan</h2><p>{transaction.id} · {date}, {transaction.time}</p></div></header>
      <h3>Ringkasan menu</h3>
      <div className="detail-items">{(transaction.items || []).map((item) => <div className="detail-item" key={item.name}><div><b>{item.name}</b><small>{item.qty} × {rupiah(item.price)}</small></div><b>{rupiah(item.qty * item.price)}</b></div>)}</div>
      <div className="detail-total"><b>Total pesanan</b><b>{rupiah(transaction.total)}</b></div>
      <h3 className="detail-method-title">Tipe pembelian</h3><div className="detail-payment-method">{typeLabel}{typeLabel === "Online" && transaction.onlinePlatform ? ` · ${transaction.onlinePlatform}` : ""}</div>
      <h3 className="detail-method-title">Metode pembayaran</h3><div className="detail-payment-method">{transaction.paymentMethod}</div>
      {transaction.paymentMethod === "Tunai" && <><div className="detail-cash"><span>Uang diterima</span><b>{rupiah(transaction.cashReceived)}</b></div><div className="detail-cash"><span>Kembalian</span><b>{rupiah(transaction.change)}</b></div></>}
      <footer className="detail-actions"><Button className="payment-secondary" type="button" data-detail-close onClick={onClose}>Tutup</Button><Button className="payment-primary" type="button" data-detail-print onClick={onPrint}>Cetak ulang struk</Button></footer>
    </section>
  </>;
}

export function DialogMintaHapus({ transactions = [], onClose, onConfirm, submitting = false }) {
  if (!transactions.length) return null;
  const total = transactions.reduce((sum, transaction) => sum + (Number(transaction.total) || 0), 0);

  return <>
    <div className="detail-backdrop" data-delete-request-close onClick={onClose} />
    <section className="history-delete-dialog" role="dialog" aria-modal="true" aria-labelledby="deleteRequestTitle">
      <header className="detail-heading"><div><h2 id="deleteRequestTitle">Minta hapus {transactions.length === 1 ? "pesanan ini" : `${transactions.length} pesanan terpilih` }?</h2><p>Periksa pesanan sebelum mengirim permintaan.</p></div></header>
      <p className="delete-request-note">Permintaan ini akan dikirim ke Pemilik. Pesanan hanya dihapus setelah disetujui.</p>
      <h3>{transactions.length === 1 ? "Rincian pesanan" : "Pesanan terpilih"}</h3>
      <div className="detail-items">{transactions.map((transaction) => {
        const date = new Date(`${transaction.date}T00:00:00`).toLocaleDateString("id-ID", { day: "numeric", month: "short", year: "numeric" });
        const summary = (transaction.items || []).map((item) => `${item.name}${item.qty > 1 ? ` × ${item.qty}` : ""}`).join(", ");
        return <div className="detail-item" key={transaction.id}><div><b>{transaction.id}</b><small>{date} · {transaction.time} · {summary}</small></div><b>{rupiah(transaction.total)}</b></div>;
      })}</div>
      <div className="detail-total"><b>Total {transactions.length === 1 ? "pesanan" : `${transactions.length} pesanan`}</b><b>{rupiah(total)}</b></div>
      <footer className="detail-actions"><Button className="payment-secondary" type="button" data-delete-request-close onClick={onClose}>Batal</Button><Button className="payment-primary" type="button" data-delete-request-confirm-selected disabled={submitting} onClick={onConfirm}>{submitting ? "Mengirim..." : "Kirim permintaan"}</Button></footer>
    </section>
  </>;
}

export function AdminPinGate({ pin = "", onPinChange, onSubmit, onForgot, error = "", status = "Menyiapkan halaman admin...", disabled = true, submitting = false, requestSent = false }) {
  return (
    <div className="admin-pin-gate" id="adminPinGate">
      <form className="admin-pin-dialog" id="adminPinForm" role="dialog" aria-modal="true" aria-labelledby="adminPinTitle" onSubmit={onSubmit}>
        <div className="admin-pin-icon" aria-hidden="true"><svg width="26" height="26" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"><path d="M12 22s8-4 8-11V5l-8-3-8 3v6c0 7 8 11 8 11Z" /><path d="m9 12 2 2 4-4" /></svg></div>
        <h1 id="adminPinTitle">Masukkan PIN admin</h1>
        <p>Masukkan PIN untuk membuka halaman admin.</p>
        {status !== "Halaman siap. Masukkan PIN untuk melanjutkan." && <p className="admin-runtime-status" id="adminRuntimeStatus" role="status" aria-live="polite">{status}</p>}
        <label className="admin-pin-label" htmlFor="adminPinInput">PIN admin</label>
        <input id="adminPinInput" name="pin" type="password" inputMode="numeric" pattern="[0-9]{6}" maxLength="6" autoComplete="one-time-code" placeholder="••••••" required autoFocus disabled={disabled} value={pin} onChange={(event) => onPinChange?.(event.target.value)} />
        <p className="admin-pin-error" id="adminPinError" role="alert">{error}</p>
        <Button className="owner-primary-btn" type="submit" disabled={disabled || submitting}>{submitting ? "Memeriksa..." : "Buka halaman admin"}</Button>
        <Button className="admin-pin-forgot" id="adminForgotPinButton" type="button" onClick={onForgot} disabled={disabled}>{requestSent ? "Permintaan terkirim" : "Lupa PIN admin?"}</Button>
      </form>
    </div>
  );
}
