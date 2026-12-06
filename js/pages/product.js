import { $, $$, param, money, esc, sanitizeToFragment } from "../utils/format.js";
import { getProduct } from "../services/products.js";
import { addItem } from "../services/cart.js";
import { openCart } from "../ui/cartDrawer.js";
import { emit } from "../utils/hooks.js";
import { CONFIG } from "../config.js";
import { t } from "../utils/i18n.js";

export async function init() {
  const handle = param("handle");
  const p = handle ? await getProduct(handle) : null; // sin handle no se consulta la API
  const root = $("#product");
  if (!p) { root.innerHTML = `<p class="empty">${esc(t("product.notFound"))} aqui es el error</p>`; return; }
  document.title = `${p.title} — ${CONFIG.brand}`;
  emit("product:view", p);

  const variants = p.variants.nodes;
  const images = p.images.nodes;
  const first = variants.find((v) => v.availableForSale) || variants[0];
  const sel = Object.fromEntries(first.selectedOptions.map((s) => [s.name, s.value]));
  const current = () => variants.find((v) => v.selectedOptions.every((s) => sel[s.name] === s.value));

  root.innerHTML = `
    <div class="gallery"><img id="main-img" src="${esc(images[0]?.url ?? "")}" alt="${esc(images[0]?.altText || p.title)}">
      ${images.length > 1 ? `<div class="thumbs">${images.map((i, n) =>
        `<button type="button" class="thumb ${n === 0 ? "is-on" : ""}" data-src="${esc(i.url)}" aria-label="${esc(t("product.viewImage", { n: n + 1 }))}"><img src="${esc(i.url)}" alt=""></button>`).join("")}</div>` : ""}</div>
    <div class="info"><h1>${esc(p.title)}</h1><p class="price" id="price"></p>
      <div id="options"></div>
      <button class="btn btn--primary btn--block" id="add" type="button"></button>
      <div class="prose" id="prose"></div></div>`;
  $("#prose").replaceChildren(sanitizeToFragment(p.descriptionHtml));

  $$(".thumb", root).forEach((b) => b.addEventListener("click", () => {
    $("#main-img").src = b.dataset.src;
    $$(".thumb", root).forEach((x) => x.classList.toggle("is-on", x === b));
  }));

  function paint() {
    const v = current();
    $("#options").innerHTML = p.options.filter((o) => o.name !== "Title").map((o) => `
      <fieldset><legend>${esc(o.name)}</legend>${o.values.map((val) =>
        `<button type="button" class="chip ${sel[o.name] === val ? "is-on" : ""}" aria-pressed="${sel[o.name] === val}" data-o="${esc(o.name)}" data-v="${esc(val)}">${esc(val)}</button>`).join("")}</fieldset>`).join("");
    $$(".chip").forEach((c) => c.addEventListener("click", () => {
      const { o, v: val } = c.dataset;
      sel[o] = val; paint();
      $$(".chip").find((x) => x.dataset.o === o && x.dataset.v === val)?.focus(); // conserva el foco de teclado
    }));
    const btn = $("#add");
    if (!v) { $("#price").textContent = ""; btn.disabled = true; btn.textContent = t("product.unavailable"); return; }
    $("#price").innerHTML = money(v.price.amount, v.price.currencyCode) +
      (Number(v.compareAtPrice?.amount) > Number(v.price.amount) ? ` <s>${money(v.compareAtPrice.amount, v.price.currencyCode)}</s>` : "");
    if (v.image) $("#main-img").src = v.image.url;
    btn.disabled = !v.availableForSale;
    btn.textContent = v.availableForSale ? t("product.add") : t("product.soldOut");
    btn.onclick = async () => {
      btn.disabled = true;
      try { await addItem(v.id); openCart(); } catch (e) { alert(e.message || t("error.generic")); }
      btn.disabled = false;
    };
  }
  paint();
}
