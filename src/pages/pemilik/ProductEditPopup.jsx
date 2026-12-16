import { useEffect, useState } from "react";
import { createPortal } from "react-dom";
import PhotoPicker from "../../components/shared/PhotoPicker.jsx";
import CloseButton from "../../components/shared/ButtonClose.jsx";
import SaveButton from "../../components/shared/ButtonSave.jsx";
import { reportAppError } from "../../services/serviceErrors.js";

const initialDraft = (product) => product ? {
  ...product,
  name: product.name || "",
  description: product.description || "",
  category: product.category || "",
  price: product.price ?? "",
  priceGoFood: product.priceGoFood ?? "",
  priceGrabFood: product.priceGrabFood ?? "",
  priceShopeeFood: product.priceShopeeFood ?? "",
  photo: product.photo || "",
} : {
  name: "",
  description: "",
  category: "",
  price: "",
  priceGoFood: "",
  priceGrabFood: "",
  priceShopeeFood: "",
  photo: "",
};

export default function ProductEditPopup({ product = null, onClose, onSave }) {
  const [draft, setDraft] = useState(() => initialDraft(product));
  const [photoFileName, setPhotoFileName] = useState(product?.photo ? "Foto produk" : "");
  const [error, setError] = useState("");
  const [saving, setSaving] = useState(false);
  const editing = Boolean(product?.id);

  useEffect(() => {
    document.body.classList.add("owner-modal-open");
    const handleKeyDown = (event) => { if (event.key === "Escape" && !saving) onClose(); };
    document.addEventListener("keydown", handleKeyDown);
    return () => {
      document.body.classList.remove("owner-modal-open");
      document.removeEventListener("keydown", handleKeyDown);
    };
  }, [onClose, saving]);

  function updateField(event) {
    const { name, value } = event.target;
    setDraft((current) => ({ ...current, [name]: value }));
    if (error) setError("");
  }

  async function handleSubmit(event) {
    event.preventDefault();
    if (!draft.name.trim()) return setError("Nama produk wajib diisi.");
    if (!draft.category) return setError("Pilih kategori produk.");
    if (!(Number(draft.price) > 0)) return setError("Masukkan harga produk yang valid.");
    const channelPrices = [draft.priceGoFood, draft.priceGrabFood, draft.priceShopeeFood];
    if (channelPrices.some((price) => price !== "" && (!Number.isFinite(Number(price)) || Number(price) <= 0))) {
      return setError("Isi harga platform dengan angka lebih dari 0 atau kosongkan kolomnya.");
    }
    if (!draft.photo && !editing) return setError("Pilih foto produk dan pastikan pratinjau gambar berhasil dibuat.");
    setSaving(true);
    try {
      await onSave({ ...draft, name: draft.name.trim(), description: draft.description.trim() });
    } catch (saveError) {
      reportAppError(saveError.message || "Produk belum dapat disimpan.");
      setError(saveError.message || "Produk belum dapat disimpan.");
      setSaving(false);
    }
  }

  const modal = (
    <div className="owner-modal is-open" role="presentation">
      <div className="owner-modal-backdrop" onClick={() => { if (!saving) onClose(); }} />
      <section className="owner-dialog product-dialog" role="dialog" aria-modal="true" aria-labelledby="productDialogTitle">
        <header className="owner-dialog-heading"><div><h2 id="productDialogTitle">{editing ? "Edit produk" : "Tambah produk"}</h2><p>{editing ? "Perbarui informasi dan harga produk." : "Lengkapi informasi menu yang akan dijual."}</p></div></header>
        <form noValidate onSubmit={handleSubmit}>
          <label className="owner-form-field">Nama produk<input name="name" required maxLength="60" placeholder="Contoh: Paket Ayam Goreng" value={draft.name} onChange={updateField} /></label>
          <div className="owner-form-grid">
            <label className="owner-form-field">Kategori<select name="category" required value={draft.category} onChange={updateField}><option value="">Pilih kategori</option>{["Makanan", "Minuman", "Tambahan"].map((category) => <option key={category} value={category}>{category}</option>)}</select></label>
            <label className="owner-form-field">Harga reguler<div className="owner-price-input"><span>Rp</span><input name="price" type="number" min="1" required placeholder="0" value={draft.price} onChange={updateField} /></div></label>
          </div>
          <fieldset className="product-channel-fields"><legend>Harga platform online</legend><div className="owner-form-grid">
            {[['GoFood', 'priceGoFood'], ['GrabFood', 'priceGrabFood'], ['ShopeeFood', 'priceShopeeFood']].map(([label, name]) => <label className="owner-form-field" key={name}>{label}<div className="owner-price-input"><span>Rp</span><input name={name} type="number" min="1" step="500" placeholder="Belum diatur" value={draft[name]} onChange={updateField} /></div></label>)}
          </div></fieldset>
          <label className="owner-form-field">Deskripsi<textarea name="description" rows="3" maxLength="120" placeholder="Tulis keterangan produk..." value={draft.description} onChange={updateField} /></label>
          <div className="owner-form-field">Foto produk<PhotoPicker crop value={draft.photo} fileName={photoFileName} emptyTitle="Pilih foto produk" selectLabel="Pilih foto" changeLabel="Ganti Foto" helperText="PNG atau JPG, maksimal 5 MB · Wajib diisi" onChange={(photo, name) => { setDraft((current) => ({ ...current, photo })); setPhotoFileName(name); setError(""); }} /><p className="owner-form-error" role="alert">{error}</p></div>
          <footer className="owner-dialog-actions"><CloseButton onClick={onClose} disabled={saving}>Batal</CloseButton><SaveButton disabled={saving}>{saving ? "Menyimpan…" : editing ? "Simpan perubahan" : "Simpan produk"}</SaveButton></footer>
        </form>
      </section>
    </div>
  );

  return createPortal(modal, document.body);
}
