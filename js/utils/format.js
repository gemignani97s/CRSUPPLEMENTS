import { locale } from "./i18n.js";
export const $ = (sel, root = document) => root.querySelector(sel);
export const $$ = (sel, root = document) => [...root.querySelectorAll(sel)];
export const param = (k) => new URLSearchParams(location.search).get(k);
export const money = (amount, currency = "MXN") =>
  new Intl.NumberFormat(locale, { style: "currency", currency }).format(Number(amount));
// Foto de Shopify ("..._600x.png") en otro ancho: se pide solo del tamaño en que se va a ver.
export const sized = (url, w) => String(url).replace(/_\d+x(\.\w+)(\?|$)/, `_${w}x$1$2`);
export const esc = (s = "") =>
  String(s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));

// Sanea HTML que viene de la API (descripciones). Lista blanca de etiquetas, sin atributos
// salvo href seguro en enlaces. Devuelve nodos (no texto) para no volver a interpretar HTML.
const ALLOWED = new Set(["P", "BR", "STRONG", "B", "EM", "I", "U", "UL", "OL", "LI", "H2", "H3", "H4", "BLOCKQUOTE", "HR", "SPAN", "A", "SMALL", "SUB", "SUP"]);
const DROP = new Set(["SCRIPT", "STYLE", "IFRAME", "OBJECT", "EMBED", "NOSCRIPT", "TEMPLATE", "SVG", "MATH", "FORM", "TEXTAREA", "SELECT", "BUTTON", "INPUT", "LINK", "META", "IMG", "VIDEO", "AUDIO"]);
export function sanitizeToFragment(html = "") {
  const doc = new DOMParser().parseFromString(String(html), "text/html"); // documento inerte: no ejecuta nada
  const clean = (node) => {
    [...node.childNodes].forEach((ch) => {
      if (ch.nodeType === 3) return;
      if (ch.nodeType !== 1 || DROP.has(ch.tagName.toUpperCase())) { ch.remove(); return; }
      clean(ch);
      if (!ALLOWED.has(ch.tagName)) { ch.replaceWith(...ch.childNodes); return; }
      const href = ch.tagName === "A" ? (ch.getAttribute("href") || "").trim() : "";
      [...ch.attributes].forEach((a) => ch.removeAttribute(a.name));
      if (href && /^(https?:|mailto:|tel:)/i.test(href)) {
        ch.setAttribute("href", href);
        ch.setAttribute("target", "_blank");
        ch.setAttribute("rel", "noopener noreferrer nofollow");
      }
    });
  };
  clean(doc.body);
  const frag = document.createDocumentFragment();
  while (doc.body.firstChild) frag.appendChild(document.adoptNode(doc.body.firstChild));
  return frag;
}
