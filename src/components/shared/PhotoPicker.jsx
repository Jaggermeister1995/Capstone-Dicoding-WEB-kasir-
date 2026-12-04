import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import Button from "./Button.jsx";
import AddButton from "./ButtonAdd.jsx";
import CloseButton from "./ButtonClose.jsx";

export default function PhotoPicker({
  value = "",
  fileName = "",
  accept = "image/png,image/jpeg",
  maxSizeMb = 5,
  emptyTitle = "Pilih foto",
  selectLabel = "Pilih foto",
  changeLabel = "Ganti Foto",
  previewHint = "Tekan untuk pratinjau",
  helperText = "PNG atau JPG, maksimal 5 MB",
  crop = false,
  cropTitle = "Pratinjau & potong foto",
  cropDescription = "Sesuaikan bagian foto yang akan digunakan.",
  cropHint = "Area bingkai menunjukkan bagian foto yang digunakan.",
  onSelect,
  onChange,
  onCrop,
  onError,
  selectButtonClassName = "owner-outline-btn",
  changeButtonClassName = "owner-primary-btn",
}) {
  const inputRef = useRef(null);
  const stageRef = useRef(null);
  const pointerRef = useRef(null);
  const cropObjectUrlRef = useRef(null);
  const committedPreviewRef = useRef(value);
  const [error, setError] = useState("");
  const [isLoading, setIsLoading] = useState(false);
  const [previewValue, setPreviewValue] = useState(value);
  const [previewOpen, setPreviewOpen] = useState(false);
  const [currentFileName, setCurrentFileName] = useState(fileName);
  const [cropState, setCropState] = useState(null);
  const acceptedTypes = accept.split(",").map((type) => type.trim()).filter(Boolean);

  useEffect(() => {
    committedPreviewRef.current = value;
    setPreviewValue(value);
    setCurrentFileName(fileName);
  }, [value, fileName]);

  useEffect(() => () => {
    if (cropObjectUrlRef.current) URL.revokeObjectURL(cropObjectUrlRef.current);
  }, []);

  useEffect(() => {
    if (!cropState || cropState.stageWidth) return undefined;
    const frame = requestAnimationFrame(() => {
      const bounds = stageRef.current?.getBoundingClientRect();
      if (!bounds) return;
      const stageWidth = Math.max(1, Math.round(bounds.width));
      const stageHeight = Math.max(1, Math.round(bounds.height));
      const baseScale = Math.min(stageWidth / cropState.naturalWidth, stageHeight / cropState.naturalHeight);
      setCropState((current) => current ? { ...current, stageWidth, stageHeight, baseScale } : current);
    });
    return () => cancelAnimationFrame(frame);
  }, [cropState]);

  function reportError(message) {
    setIsLoading(false);
    setError(message);
    onError?.(message);
  }

  function openCrop(src, nextFileName) {
    if (!src) return;
    setIsLoading(true);
    const image = new Image();
    image.onload = () => {
      setIsLoading(false);
      setCropState({
        src,
        image,
        fileName: nextFileName || "Foto",
        naturalWidth: image.naturalWidth,
        naturalHeight: image.naturalHeight,
        stageWidth: 0,
        stageHeight: 0,
        baseScale: 0,
        zoom: 1,
        offsetX: 0,
        offsetY: 0,
      });
    };
    image.onerror = () => {
      if (cropObjectUrlRef.current === src) {
        URL.revokeObjectURL(src);
        cropObjectUrlRef.current = null;
      }
      setPreviewValue(committedPreviewRef.current);
      reportError("Foto tidak dapat dibaca. Pilih gambar lain.");
    };
    image.src = src;
  }

  function closeCrop(keepPreview = false) {
    setCropState(null);
    pointerRef.current = null;
    if (!keepPreview) setPreviewValue(committedPreviewRef.current);
    if (cropObjectUrlRef.current) {
      URL.revokeObjectURL(cropObjectUrlRef.current);
      cropObjectUrlRef.current = null;
    }
  }

  function handleFileChange(event) {
    const file = event.target.files?.[0];
    event.target.value = "";
    if (!file) return;
    if (acceptedTypes.length && !acceptedTypes.includes(file.type)) {
      reportError(`Pilih file dengan format ${acceptedTypes.map((type) => type.replace("image/", "").toUpperCase()).join(" atau ")}.`);
      return;
    }
    if (file.size > maxSizeMb * 1024 * 1024) {
      reportError(`Ukuran foto maksimal ${maxSizeMb} MB.`);
      return;
    }
    setError("");
    if (!crop) {
      onSelect?.(file);
      return;
    }
    if (cropObjectUrlRef.current) URL.revokeObjectURL(cropObjectUrlRef.current);
    const objectUrl = URL.createObjectURL(file);
    cropObjectUrlRef.current = objectUrl;
    setPreviewValue(objectUrl);
    openCrop(objectUrl, file.name);
  }

  function openCurrentCrop() {
    if (onCrop && !crop) onCrop();
    else setPreviewOpen(true);
  }

  function handlePointerDown(event) {
    const bounds = stageRef.current?.getBoundingClientRect();
    const offsetX = cropState?.offsetX ?? 0;
    const offsetY = cropState?.offsetY ?? 0;
    if (!cropState || !(cropState.stageWidth || bounds?.width)) return;
    pointerRef.current = { x: event.clientX, y: event.clientY, offsetX, offsetY };
    event.currentTarget.setPointerCapture(event.pointerId);
  }

  function handlePointerMove(event) {
    if (!pointerRef.current) return;
    const start = pointerRef.current;
    setCropState((current) => current ? {
      ...current,
      offsetX: start.offsetX + event.clientX - start.x,
      offsetY: start.offsetY + event.clientY - start.y,
    } : current);
  }

  function finishCrop() {
    if (!cropState?.image) return;
    const bounds = stageRef.current?.getBoundingClientRect();
    const width = cropState.stageWidth || Math.max(1, Math.round(bounds?.width || 0));
    const height = cropState.stageHeight || Math.max(1, Math.round(bounds?.height || 0));
    const baseScale = cropState.baseScale || Math.min(width / cropState.naturalWidth, height / cropState.naturalHeight);
    if (!width || !height || !baseScale) {
      reportError("Bingkai foto belum siap. Coba tekan Gunakan foto sekali lagi.");
      return;
    }
    const scale = baseScale * cropState.zoom;
    const renderedWidth = cropState.naturalWidth * scale;
    const renderedHeight = cropState.naturalHeight * scale;
    const offsetX = Math.min(0, Math.max(width - renderedWidth, cropState.offsetX));
    const offsetY = Math.min(0, Math.max(height - renderedHeight, cropState.offsetY));
    const left = (width - renderedWidth) / 2 + offsetX;
    const top = (height - renderedHeight) / 2 + offsetY;
    const canvas = document.createElement("canvas");
    canvas.width = 640;
    canvas.height = Math.max(1, Math.round(640 * height / width));
    const context = canvas.getContext("2d");
    if (!context) return reportError("Foto tidak dapat diproses oleh browser ini.");
    context.fillStyle = "#fffdf9";
    context.fillRect(0, 0, canvas.width, canvas.height);
    const outputScale = canvas.width / width;
    try {
      context.drawImage(cropState.image, left * outputScale, top * outputScale, renderedWidth * outputScale, renderedHeight * outputScale);
      const photo = canvas.toDataURL("image/jpeg", .86);
      setPreviewValue(photo);
      committedPreviewRef.current = photo;
      onChange?.(photo, cropState.fileName);
      setCurrentFileName(cropState.fileName);
      setError("");
      closeCrop(true);
    } catch {
      reportError("Foto tidak dapat dipotong. Pilih gambar lain lalu coba lagi.");
    }
  }

  const stageWidth = cropState?.stageWidth || 480;
  const stageHeight = cropState?.stageHeight || 310;
  const baseScale = cropState?.baseScale || Math.min(stageWidth / (cropState?.naturalWidth || 1), stageHeight / (cropState?.naturalHeight || 1));
  const scale = baseScale * (cropState?.zoom || 1);
  const renderedWidth = (cropState?.naturalWidth || 0) * scale;
  const renderedHeight = (cropState?.naturalHeight || 0) * scale;
  const offsetX = cropState ? Math.min(0, Math.max(stageWidth - renderedWidth, cropState.offsetX)) : 0;
  const offsetY = cropState ? Math.min(0, Math.max(stageHeight - renderedHeight, cropState.offsetY)) : 0;
  const imageLeft = (stageWidth - renderedWidth) / 2 + offsetX;
  const imageTop = (stageHeight - renderedHeight) / 2 + offsetY;

  return (
    <>
      <div className="photo-picker">
        {previewValue ? (
          <div className="photo-picker-preview">
            <Button variant="neutral" className="photo-picker-preview-trigger" type="button" aria-haspopup={onCrop && !crop ? undefined : "dialog"} aria-label="Buka pratinjau foto produk" onClick={(event) => { event.preventDefault(); openCurrentCrop(); }} disabled={isLoading}>
              <img src={previewValue} alt="Pratinjau foto" />
              <span><b>{currentFileName || "Foto terpilih"}</b><small>{previewHint}</small></span>
            </Button>
            <Button className={`${changeButtonClassName} photo-picker-change-btn`} type="button" disabled={isLoading} onClick={() => inputRef.current?.click()}>{isLoading ? "Memproses foto…" : changeLabel}</Button>
          </div>
        ) : (
          <div className="photo-picker-empty">
            <span className="photo-placeholder" aria-hidden="true">▧</span>
            <span><b>{emptyTitle}</b><small>{helperText}</small></span>
            <Button className={selectButtonClassName} type="button" disabled={isLoading} onClick={() => inputRef.current?.click()}>{isLoading ? "Memproses foto…" : selectLabel}</Button>
          </div>
        )}
        <input ref={inputRef} className="photo-picker-input" type="file" accept={accept} onChange={handleFileChange} tabIndex={-1} aria-label={selectLabel} />
        {isLoading && <small className="photo-picker-status" role="status">Memproses foto…</small>}
        {error && <small className="photo-picker-error" role="alert">{error}</small>}
      </div>
      {previewOpen && previewValue && createPortal(
        <div className="owner-modal is-open photo-crop-modal" role="presentation" onClick={() => setPreviewOpen(false)}>
          <div className="owner-modal-backdrop" />
          <section className="owner-dialog photo-preview-dialog" role="dialog" aria-modal="true" aria-labelledby="photoPreviewTitle" onClick={(event) => event.stopPropagation()}>
            <header className="owner-dialog-heading"><div><h2 id="photoPreviewTitle">Pratinjau foto</h2><p>{currentFileName || "Foto produk"}</p></div></header>
            <img className="photo-preview-large" src={previewValue} alt="Pratinjau foto produk ukuran besar" />
            <footer className="owner-dialog-actions"><CloseButton onClick={() => setPreviewOpen(false)}>Tutup</CloseButton></footer>
          </section>
        </div>,
        document.body,
      )}
      {cropState && createPortal(
        <div className="owner-modal is-open photo-crop-modal" role="presentation">
          <div className="owner-modal-backdrop" />
          <section className="owner-dialog crop-dialog" role="dialog" aria-modal="true" aria-labelledby="photoCropTitle">
            <header className="owner-dialog-heading"><div><h2 id="photoCropTitle">{cropTitle}</h2><p>{cropDescription}</p></div></header>
            <div
              ref={stageRef}
              className="crop-stage"
              onPointerDown={handlePointerDown}
              onPointerMove={handlePointerMove}
              onPointerUp={() => { pointerRef.current = null; }}
              onPointerCancel={() => { pointerRef.current = null; }}
            >
              <img src={cropState.src} alt="Area potong foto" draggable="false" style={{ width: renderedWidth, height: renderedHeight, left: imageLeft, top: imageTop }} />
            </div>
            <label className="crop-zoom">Perbesar foto<input type="range" min="1" max="2.5" step="0.05" value={cropState.zoom} onChange={(event) => setCropState((current) => ({ ...current, zoom: Number(event.target.value) }))} /></label>
            <p className="crop-hint">{cropHint}</p>
            <footer className="owner-dialog-actions"><CloseButton onClick={closeCrop}>Batal</CloseButton><AddButton onClick={finishCrop}>Gunakan foto</AddButton></footer>
          </section>
        </div>,
        document.body,
      )}
    </>
  );
}
