import Button from "./Button.jsx";

export default function CloseButton({ children = "Tutup", className = "", ...props }) {
  return <Button variant="secondary" className={["owner-outline-btn", className].filter(Boolean).join(" ")} type="button" {...props}>{children}</Button>;
}
