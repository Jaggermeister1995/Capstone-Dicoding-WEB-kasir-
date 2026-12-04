import { Children, isValidElement } from "react";

function slugify(value) {
  const slug = String(value || "")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "_")
    .replace(/^_+|_+$/g, "");
  return `${slug || "aksi"}_button`;
}

function textContent(nodes) {
  return Children.toArray(nodes).map((child) => {
    if (typeof child === "string" || typeof child === "number") return String(child);
    return isValidElement(child) ? textContent(child.props.children) : "";
  }).join(" ").trim();
}

function variantFromClassName(className = "") {
  if (/admin-delete-btn|history-delete-request|danger/i.test(className)) return "danger";
  if (/owner-outline-btn|payment-secondary|secondary/i.test(className)) return "secondary";
  if (/owner-primary-btn|payment-primary|pay-btn|btn-login|primary/i.test(className)) return "primary";
  return "neutral";
}

function buttonNameFrom({ name, label, ariaLabel, id } = {}) {
  const value = name || ariaLabel || label || id || "aksi";
  return String(value).endsWith("_button") ? String(value) : slugify(value);
}

export default function Button({
  children,
  className = "",
  name,
  variant,
  "aria-label": ariaLabel,
  "data-button-name": dataButtonName,
  ...props
}) {
  const label = textContent(children);
  const buttonVariant = variant || variantFromClassName(className);
  return (
    <button
      {...props}
      aria-label={ariaLabel}
      className={["app-button", `app-button--${buttonVariant}`, className].filter(Boolean).join(" ")}
      data-button-name={buttonNameFrom({ name: dataButtonName || name, label, ariaLabel, id: props.id })}
      data-button-variant={buttonVariant}
      data-react-button="true"
    >
      {children}
    </button>
  );
}
