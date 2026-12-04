import { createElement, Fragment, useEffect } from "react";

const reactNames = {
  class: "className",
  for: "htmlFor",
  tabindex: "tabIndex",
  maxlength: "maxLength",
  minlength: "minLength",
  readonly: "readOnly",
  autofocus: "autoFocus",
  autocomplete: "autoComplete",
  colspan: "colSpan",
  rowspan: "rowSpan",
  cellpadding: "cellPadding",
  cellspacing: "cellSpacing",
  stroke: "stroke",
  viewbox: "viewBox",
  preserveaspectratio: "preserveAspectRatio",
  "stroke-width": "strokeWidth",
  "stroke-linecap": "strokeLinecap",
  "stroke-linejoin": "strokeLinejoin",
  "fill-rule": "fillRule",
  "clip-rule": "clipRule",
};

const booleanAttributes = new Set([
  "autofocus", "checked", "disabled", "hidden", "multiple", "required", "selected",
]);

function styleObject(value) {
  return value.split(";").reduce((styles, declaration) => {
    const separator = declaration.indexOf(":");
    if (separator < 0) return styles;
    const property = declaration.slice(0, separator).trim().replace(/-([a-z])/g, (_, letter) => letter.toUpperCase());
    const propertyValue = declaration.slice(separator + 1).trim();
    if (property) styles[property] = propertyValue;
    return styles;
  }, {});
}

function reactAttribute(name, tag) {
  if (name === "value" && ["input", "textarea", "select"].includes(tag)) return "defaultValue";
  if (name === "checked" && tag === "input") return "defaultChecked";
  return reactNames[name] || name;
}

function toReactNode(node, path = "root") {
  if (node.nodeType === Node.TEXT_NODE) return node.textContent;
  if (node.nodeType !== Node.ELEMENT_NODE) return null;
  const tag = node.tagName.toLowerCase();
  if (tag === "script") return null;

  const props = { key: path };
  for (const attribute of node.attributes) {
    const name = attribute.name.toLowerCase();
    const reactName = reactAttribute(name, tag);
    if (name === "style") props.style = styleObject(attribute.value);
    else if (booleanAttributes.has(name)) props[reactName] = true;
    else props[reactName] = attribute.value;
  }

  const children = Array.from(node.childNodes).map((child, index) => toReactNode(child, `${path}.${index}`));
  return createElement(tag, props, ...children);
}

function loadScript(src) {
  return new Promise((resolve, reject) => {
    const script = document.createElement("script");
    script.src = `/${src}`;
    script.onload = async () => {
      if (src === "data-sync.js" && window.WebKasirSync?.ready) {
        try { await window.WebKasirSync.ready; } catch (error) { console.warn("Data bersama belum dapat dimuat:", error.message); }
      }
      resolve();
    };
    script.onerror = () => reject(new Error(`Gagal memuat ${src}`));
    document.body.append(script);
  });
}

export default function LegacyPage({ source, scripts }) {
  useEffect(() => {
    let active = true;
    (async () => {
      try {
        for (const script of scripts) await loadScript(script);
      } catch (error) {
        if (active) console.error(error);
      }
    })();
    return () => { active = false; };
  }, [scripts]);

  const page = new DOMParser().parseFromString(source, "text/html");
  // React renders the initial page; legacy scripts own content they write into it afterward.
  const nodes = Array.from(page.body.childNodes).map((node, index) => toReactNode(node, `page.${index}`));
  return createElement(Fragment, null, ...nodes);
}
