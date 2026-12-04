import { useEffect, useRef, useState } from "react";
import DeleteButton from "./ButtonDelete.jsx";
import DatePicker from "./DatePicker.jsx";

const rupiah = (amount) => `Rp${Math.round(Number(amount) || 0).toLocaleString("id-ID")}`;
const PRODUCT_PRICE_KEYS = ["priceGoFood", "priceGrabFood", "priceShopeeFood"];

export function BarisRiwayat({ rows = [], onToggleSelection, onOpenDetail }) {
  if (!rows.length) return <tr><td className="history-empty" colSpan="6">Belum ada transaksi pada tanggal ini.</td></tr>;

  return rows.map(({ transaction, summary, typeLabel, channelLabel, pending, selected }) => (
    <tr key={transaction.id} data-testid={`history-row-${transaction.id}`} data-history-detail={transaction.id} tabIndex={0} aria-label={`Lihat detail pesanan ${transaction.id}`} onClick={() => onOpenDetail?.(transaction.id)} onKeyDown={(event) => { if (["Enter", " "].includes(event.key)) { event.preventDefault(); onOpenDetail?.(transaction.id); } }}>
      <td className="history-select-cell" onClick={(event) => event.stopPropagation()}><input type="checkbox" data-history-select={transaction.id} aria-label={pending ? `${transaction.id}, menunggu persetujuan pemilik` : `Pilih pesanan ${transaction.id}`} title={pending ? "Menunggu persetujuan pemilik" : undefined} checked={Boolean(selected)} disabled={pending} onChange={(event) => onToggleSelection?.(transaction.id, event.target.checked)} /></td>
      <td>{transaction.time}</td>
      <td><b>{transaction.id}</b><small className="history-purchase-type">{typeLabel} · {channelLabel}</small></td>
      <td>{summary}</td>
      <td><span className="history-payment">{transaction.paymentMethod}</span></td>
      <td><b>{rupiah(transaction.total)}</b></td>
    </tr>
  ));
}

export function Tabel_Riwayat_karyawan({ rows = [], selectedCount = 0, selectableCount = 0, onToggleSelection, onToggleAll, onOpenDetail, onRequestDelete }) {
  const selectAllRef = useRef(null);
  const allSelected = selectableCount > 0 && selectedCount === selectableCount;
  useEffect(() => {
    if (selectAllRef.current) selectAllRef.current.indeterminate = selectedCount > 0 && selectedCount < selectableCount;
  }, [selectedCount, selectableCount]);

  return (
    <>
      <header className="owner-panel-heading history-panel-heading">
        <div><h2>Pesanan hari ini</h2><p>Daftar ini hanya menampilkan transaksi hari ini.</p></div>
        <span>Menampilkan {rows.length} pesanan</span>
      </header>
      <Tabel
        columns={["WAKTU", "NO. PESANAN", "RINGKASAN PESANAN", "PEMBAYARAN", "TOTAL"]}
        tableClassName="owner-table history-table"
        scrollClassName="owner-table-scroll"
        scrollMode="fill"
        headerVariant="maroon"
        ariaLabel="Riwayat pesanan"
        selectAllId="selectAllHistory"
        selectAllLabel="Pilih semua pesanan"
        selectAllProps={{ ref: selectAllRef, checked: allSelected, onChange: (event) => onToggleAll?.(event.target.checked) }}
      >
        <tbody id="historyRows"><BarisRiwayat rows={rows} onToggleSelection={onToggleSelection} onOpenDetail={onOpenDetail} /></tbody>
      </Tabel>
      <footer className="product-footer history-selection-footer">
        <div className="product-footer-info"><span aria-live="polite">{selectedCount} pesanan dipilih</span></div>
        <DeleteButton id="requestDeleteSelectedHistoryButton" disabled={selectedCount === 0} onClick={onRequestDelete}>Minta persetujuan hapus</DeleteButton>
      </footer>
    </>
  );
}

export function Tabel_Riwayat_Pemilik() {
  const [selectedDate, setSelectedDate] = useState("");
  const updateDate = (event) => {
    const value = event.target.value;
    setSelectedDate(value);
    window.dispatchEvent(new CustomEvent("ownerhistorydatechange", { detail: value }));
  };

  return (
    <Tabel
      columns={["TANGGAL & WAKTU", "NO. PESANAN", "KARYAWAN", "TIPE PEMBELIAN", "PEMBAYARAN", "TOTAL"]}
      tableClassName="owner-table transaction-table"
      scrollClassName="owner-table-scroll transaction-table-scroll"
      ariaLabel="Daftar transaksi"
      bodyId="ownerHistoryRows"
      panelClassName="owner-panel transaction-table-panel"
      title="Aktivitas keuangan"
      countId="ownerTransactionCount"
      countText="0 transaksi"
      headerAction={<DatePicker id="ownerHistoryDateFilter" label="Tanggal" value={selectedDate} onChange={updateDate} className="transaction-date-filter" />}
    />
  );
}

export function BarisRiwayatPemilik({ transactions = [], onOpenDetail }) {
  if (!transactions.length) return <tr><td className="history-empty" colSpan="6">Belum ada transaksi.</td></tr>;

  return transactions.map((transaction) => {
    const date = new Date(`${transaction.date}T00:00:00`);
    const purchaseType = transaction.purchaseType || "Reguler";
    const channel = purchaseType === "Online" ? transaction.onlinePlatform || "Platform tidak tersedia" : "Langsung";
    return (
      <tr className="transaction-row" key={transaction.id} data-owner-transaction={transaction.id} tabIndex={0} aria-label={`Lihat detail pesanan ${transaction.id}`} onClick={() => onOpenDetail?.(transaction.id)} onKeyDown={(event) => { if (["Enter", " "].includes(event.key)) { event.preventDefault(); onOpenDetail?.(transaction.id); } }}>
        <td className="transaction-date"><span>{date.toLocaleDateString("id-ID", { day: "numeric", month: "short" })}</span><time>{transaction.time}</time></td>
        <td className="transaction-id"><b>{transaction.id}</b></td>
        <td className="transaction-employee">{transaction.employee || "Karyawan"}</td>
        <td className="transaction-type"><b>{purchaseType}</b><small className="owner-transaction-channel">{channel}</small></td>
        <td className="transaction-payment"><span className="history-payment">{transaction.paymentMethod}</span></td>
        <td className="transaction-total"><b>{rupiah(transaction.total)}</b></td>
      </tr>
    );
  });
}

export function Tabel_Produk({ products, selectedIds, onToggle, onToggleAll, onEdit }) {
  const selectAllRef = useRef(null);
  const selectedVisibleCount = products.filter((product) => selectedIds.has(String(product.id))).length;
  const allSelected = products.length > 0 && selectedVisibleCount === products.length;

  useEffect(() => {
    if (selectAllRef.current) selectAllRef.current.indeterminate = selectedVisibleCount > 0 && !allSelected;
  }, [allSelected, selectedVisibleCount]);

  function handleRowKeyDown(event, product) {
    if (!["Enter", " "].includes(event.key) || event.target.closest("input")) return;
    event.preventDefault();
    onEdit(product);
  }

  return (
    <Tabel
      columns={["NAMA PRODUK", "KATEGORI", "HARGA REGULER", "GOFOOD", "GRABFOOD", "SHOPEEFOOD", "TERAKHIR DIUBAH"]}
      tableClassName="owner-table product-table"
      scrollClassName="owner-table-scroll"
      scrollMode="fill"
      headerVariant="maroon"
      ariaLabel="Daftar produk"
      selectAllId="selectAllProducts"
      selectAllLabel="Pilih semua produk yang terlihat"
      selectAllProps={{ ref: selectAllRef, checked: allSelected, onChange: (event) => onToggleAll(event.target.checked) }}
    >
      <tbody id="productRows">
        {products.length ? products.map((product) => (
          <tr className="product-row" key={product.id} data-product-detail={product.id} tabIndex={0} aria-label={`Lihat dan edit ${product.name}`} onClick={() => onEdit(product)} onKeyDown={(event) => handleRowKeyDown(event, product)}>
            <td className="product-select-cell" onClick={(event) => event.stopPropagation()}>
              <input type="checkbox" data-product-select={product.id} aria-label={`Pilih ${product.name}`} checked={selectedIds.has(String(product.id))} onChange={() => onToggle(product.id)} />
            </td>
            <td>
              <div className="owner-product-name">
                <span className="owner-product-thumb">{product.photo ? <img src={product.photo} alt="" /> : product.icon || "🍽️"}</span>
                <span><b>{product.name}</b><small>{product.description || ""}</small>{product.frozen && <small className="product-frozen-note">Menu dibekukan</small>}</span>
              </div>
            </td>
            <td>{product.category || "-"}</td>
            <td><b>{rupiah(product.price)}</b></td>
            {PRODUCT_PRICE_KEYS.map((key) => <td key={key}>{Number(product[key]) > 0 ? <b>{rupiah(product[key])}</b> : <span className="product-price-unset">Belum diatur</span>}</td>)}
            <td>{product.updated || "-"}</td>
          </tr>
        )) : <tr><td className="history-empty" colSpan="8">Produk tidak ditemukan.</td></tr>}
      </tbody>
    </Tabel>
  );
}

export default function Tabel({
  columns = [],
  tableClassName = "owner-table",
  scrollClassName = "owner-table-scroll",
  scrollMode = "bounded",
  headerVariant = "maroon",
  ariaLabel,
  bodyId,
  selectAllId,
  selectAllLabel = "Pilih semua baris",
  selectAllProps = {},
  children,
  panelClassName,
  title,
  description,
  countId,
  countText,
  sortLabel,
  headerAction,
}) {
  const headerVariantClass = headerVariant === "maroon" ? "table-header--maroon" : "";
  const scrollModeClass = scrollMode === "fill" ? "table-scroll--fill" : "";
  const table = (
    <div className={[scrollClassName, scrollModeClass].filter(Boolean).join(" ")}>
      <table className={tableClassName} aria-label={ariaLabel}>
        <thead>
          <tr>
            {selectAllId && <th className={["table-selection-header", headerVariantClass].filter(Boolean).join(" ")} scope="col"><input id={selectAllId} type="checkbox" aria-label={selectAllLabel} {...selectAllProps} /></th>}
            {columns.map((column) => {
              const { key, label, ...props } = typeof column === "string"
                ? { key: column, label: column }
                : column;
              return <th key={key || label} scope="col" {...props} className={[props.className, headerVariantClass].filter(Boolean).join(" ") || undefined}>{label}</th>;
            })}
          </tr>
        </thead>
        {children || <tbody id={bodyId} />}
      </table>
    </div>
  );

  if (!panelClassName && !title) return table;
  return (
    <section className={["ui-container", panelClassName].filter(Boolean).join(" ")}>
      {(title || countText || description || sortLabel || headerAction) && (
        <header className="owner-panel-heading transaction-table-heading">
          <div>
            {title && <h2>{title}</h2>}
            {description && <p>{description}</p>}
            {countText && <p id={countId}>{countText}</p>}
          </div>
          {headerAction ? <div className="transaction-table-header-action">{headerAction}</div> : sortLabel && <span className="transaction-sort-label"><svg viewBox="0 0 16 16" aria-hidden="true"><path d="M8 3v10M4.5 9.5 8 13l3.5-3.5" /></svg>{sortLabel}</span>}
        </header>
      )}
      {table}
    </section>
  );
}

export function TabelDariTemplate({
  headers = "",
  tableclass = "owner-table",
  scrollclass = "owner-table-scroll",
  scrollmode = "bounded",
  headervariant = "maroon",
  bodyid = "",
  selectallid = "",
  selectalllabel = "Pilih semua baris",
  "aria-label": ariaLabel,
  panelclass = "",
  title = "",
  description = "",
  countid = "",
  counttext = "",
  sortlabel = "",
  children,
}) {
  const columns = headers.split("|").filter(Boolean);
  return (
    <Tabel
      columns={columns}
      tableClassName={tableclass}
      scrollClassName={scrollclass}
      scrollMode={scrollmode}
      headerVariant={headervariant}
      ariaLabel={ariaLabel}
      bodyId={bodyid}
      selectAllId={selectallid}
      selectAllLabel={selectalllabel}
      panelClassName={panelclass}
      title={title}
      description={description}
      countId={countid}
      countText={counttext}
      sortLabel={sortlabel}
    >
      {children}
    </Tabel>
  );
}
