import Button from "./Button.jsx";

export default function AddButton({ children = "Tambah", className = "", ...props }) {
  return <Button variant="primary" className={["owner-primary-btn", className].filter(Boolean).join(" ")} type="button" {...props}>{children}</Button>;
}
