import Button from "./Button.jsx";

export default function DeleteButton({ children = "Hapus produk", className = "", ...props }) {
  return <Button variant="danger" className={["admin-delete-btn", className].filter(Boolean).join(" ")} {...props}>{children}</Button>;
}
