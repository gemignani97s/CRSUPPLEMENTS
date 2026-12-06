// Búsqueda predictiva: muestra resultados mientras el cliente escribe (Storefront predictiveSearch).
import { $$, esc, money } from "../utils/format.js";
import { t } from "../utils/i18n.js";
import { predictiveSearch } from "../services/products.js";
import { allConfiguredBrands, brandOf, brandSlug } from "../services/brands.js";

const MIN = 2, DELAY = 180;
let uid = 0;

const productHref = (h) => `/producto?handle=${encodeURIComponent(h)}`;
const catalogHref = (q) => `catalogo.html?q=${encodeURIComponent(q)}`;

function mark(text, q) {
  const i = text.toLowerCase().indexOf(q.toLowerCase());
  if (i < 0) return esc(text);
  return esc(text.slice(0, i)) + `<mark>${esc(text.slice(i, i + q.length))}</mark>` + esc(text.slice(i + q.length));
}

function view(q, r) {
  const brands = allConfiguredBrands().filter((b) => [b.name, ...(b.aliases || [])].some((n) => n.toLowerCase().includes(q.toLowerCase()))).slice(0, 4);
  const products = r?.products ?? [], queries = (r?.queries ?? []).slice(0, 4), cols = r?.collections ?? [];
  const sec = (key, html) => html ? `<div class="ps__sec"><p class="ps__label">${esc(t(key))}</p>${html}</div>` : "";
  const body =
    sec("search.suggestions", queries.map((s) =>
      `<a class="ps__chip" role="option" href="${catalogHref(s.text)}">${mark(s.text, q)}</a>`).join("")) +
    sec("search.brands", brands.map((b) =>
      `<a class="ps__chip" role="option" href="catalogo.html?brand=${encodeURIComponent(brandSlug(b.name))}">${mark(b.name, q)}</a>`).join("")) +
    sec("search.products", products.map((p) => {
      const price = p.priceRange.minVariantPrice, brand = brandOf(p);
      return `<a class="ps__item" role="option" href="${productHref(p.handle)}">
        <span class="ps__thumb">${p.featuredImage ? `<img src="${esc(p.featuredImage.url)}" alt="" loading="lazy">` : ""}</span>
        <span class="ps__text"><span class="ps__title">${mark(p.title, q)}</span>
          <span class="ps__meta">${brand ? esc(brand) + " · " : ""}${money(price.amount, price.currencyCode)}</span></span></a>`;
    }).join("")) +
    sec("search.collections", cols.map((c) =>
      `<a class="ps__chip" role="option" href="catalogo.html?collection=${encodeURIComponent(c.handle)}">${mark(c.title, q)}</a>`).join(""));
  return (body || `<p class="ps__empty">${esc(t("search.none", { q }))}</p>`) +
    `<a class="ps__all" role="option" href="${catalogHref(q)}">${esc(t("search.all", { q }))} →</a>`;
}

function attach(form) {
  const input = form.querySelector("input[type=search]");
  const id = `ps-${++uid}`;
  form.insertAdjacentHTML("beforeend", `<div class="ps glass" id="${id}" role="listbox" aria-label="${esc(t("search.label"))}" hidden></div>`);
  const panel = form.querySelector(".ps");
  input.setAttribute("role", "combobox");
  input.setAttribute("aria-autocomplete", "list");
  input.setAttribute("aria-controls", id);
  input.setAttribute("aria-expanded", "false");

  let timer = 0, seq = 0, active = -1;
  const items = () => $$('[role="option"]', panel);
  const open = (v) => { panel.hidden = !v; input.setAttribute("aria-expanded", String(v)); if (!v) setActive(-1); };
  function setActive(i) {
    const list = items();
    list.forEach((el, j) => { el.classList.toggle("is-active", j === i); el.id = `${id}-o${j}`; });
    active = i;
    if (i >= 0 && list[i]) { input.setAttribute("aria-activedescendant", list[i].id); list[i].scrollIntoView({ block: "nearest" }); }
    else input.removeAttribute("aria-activedescendant");
  }

  async function run() {
    const q = input.value.trim();
    if (q.length < MIN) { open(false); return; }
    const my = ++seq;
    panel.classList.add("is-loading");
    if (panel.hidden) { panel.innerHTML = `<p class="ps__empty">${esc(t("common.loading"))}</p>`; open(true); }
    try {
      const r = await predictiveSearch(q);
      if (my !== seq) return; // llegó una respuesta vieja: se ignora
      panel.innerHTML = view(q, r); setActive(-1); open(true);
    } catch (e) {
      if (my !== seq) return;
      console.error(e);
      panel.innerHTML = view(q, null); open(true);
    } finally { if (my === seq) panel.classList.remove("is-loading"); }
  }

  input.addEventListener("input", () => { clearTimeout(timer); timer = setTimeout(run, DELAY); });
  input.addEventListener("focus", () => { if (input.value.trim().length >= MIN && panel.innerHTML) open(true); });
  input.addEventListener("keydown", (e) => {
    const n = items().length;
    if (e.key === "ArrowDown" && n) { e.preventDefault(); if (panel.hidden) open(true); setActive((active + 1) % n); }
    else if (e.key === "ArrowUp" && n) { e.preventDefault(); setActive(active <= 0 ? n - 1 : active - 1); }
    else if (e.key === "Enter" && active >= 0 && !panel.hidden) { e.preventDefault(); items()[active]?.click(); }
    else if (e.key === "Escape" && !panel.hidden) { e.stopPropagation(); open(false); }
  });
  form.addEventListener("focusout", (e) => { if (!form.contains(e.relatedTarget)) open(false); });
  panel.addEventListener("mousedown", (e) => e.preventDefault()); // no perder el foco al hacer clic
  form.addEventListener("submit", (e) => { if (!input.value.trim()) e.preventDefault(); });
}

export function initSearch(root = document) {
  $$("form.search", root).forEach(attach);
}
