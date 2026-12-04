export default function Kontainer({ as: Element = "div", className = "", children, ...props }) {
  return <Element {...props} className={["ui-container", className].filter(Boolean).join(" ")}>{children}</Element>;
}
