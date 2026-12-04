import Button from "./Button.jsx";

export default function SaveButton({ children = "Simpan", className = "", ...props }) {
  return <Button variant="primary" className={["owner-primary-btn", className].filter(Boolean).join(" ")} type="submit" {...props}>{children}</Button>;
}
