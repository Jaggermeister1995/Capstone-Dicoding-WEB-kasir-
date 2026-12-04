export default function DatePicker({
  id,
  name = id,
  label = "Tanggal",
  value = "",
  onChange,
  min,
  max,
  required = false,
  disabled = false,
  className = "owner-form-field",
  inputClassName,
  ...inputProps
}) {
  return (
    <label className={className}>
      {label}
      <input
        {...inputProps}
        id={id}
        name={name}
        type="date"
        value={value ?? ""}
        onChange={onChange}
        min={min}
        max={max}
        required={required}
        disabled={disabled}
        className={inputClassName}
      />
    </label>
  );
}
