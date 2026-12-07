// Agregado rápido desde la tarjeta (estilo boutique): eliges talla/color/sabor ahí mismo y se agrega al carrito.
import { $$, esc } from "../utils/format.js";
import { t } from "../utils/i18n.js";
import { getProduct } from "../services/products.js";
import { addItem } from "../services/cart.js";
import { openCart } from "./cartDrawer.js";

let toastTimer = 0;
function toast(html) {
  let el = document.getElementById("toast");
  if (!el) {
    document.body.insertAdjacentHTML("beforeend", `<div class="toast glass" id="toast" role="status" aria-live="polite"></div>`);
    el = document.getElementById("toast");
    el.addEventListener("click", (e) => { if (e.target.closest("[data-open-cart]")) { el.classList.remove("is-on"); openCart(); } });
  }
  el.innerHTML = html; el.classList.add("is-on");
  clearTimeout(toastTimer); toastTimer = setTimeout(() => el.classList.remove("is-on"), 3800);
}

function closeAll(except) {
  $$(".qa-panel").forEach((p) => { if (p !== except) { p.closest(".card, [data-qa-host]")?.classList.remove("qa-open"); p.remove(); } });
}

async function add(card, v, title) {
  card.classList.add("qa-busy");
  try {
    await addItem(v.id);
    toast(`<span class="toast__ok" aria-hidden="true">✓</span><span><strong>${esc(t("qa.added"))}</strong><br>${esc(title)}${v.title !== "Default Title" ? ` · ${esc(v.title)}` : ""}</span>
      <button type="button" class="btn btn--sm" data-open-cart>${esc(t("qa.viewCart"))}</button>`);
    closeAll();
  } catch (e) { toast(esc(e.message || t("error.generic"))); }
  finally { card.classList.remove("qa-busy"); }
}

async function open(card, handle, btn) {
  closeAll();
  card.classList.add("qa-busy");
  let p;
  try { p = await getProduct(handle); } catch (e) { toast(esc(t("error.generic"))); return; }
  finally { card.classList.remove("qa-busy"); }
  if (!p) return;
  const variants = p.variants.nodes;
  if (variants.length === 1) return add(card, variants[0], p.title);

  const opts = p.options.filter((o) => o.values.length > 1);
  const sel = Object.fromEntries(p.options.filter((o) => o.values.length === 1).map((o) => [o.name, o.values[0]]));
  const fits = (v, s) => v.selectedOptions.every((o) => !(o.name in s) || s[o.name] === o.value);
  const possible = (name, val) => variants.some((v) => v.availableForSale && fits(v, { ...sel, [name]: val }));

  (card.querySelector(".qa-layer") || card).insertAdjacentHTML("beforeend", `<div class="qa-panel glass${card.matches("[data-qa-host]") ? " qa-panel--pop" : ""}" role="dialog" aria-label="${esc(t("qa.choose"))}"></div>`);
  const panel = card.querySelector(".qa-panel");
  card.classList.add("qa-open");
  function paint() {
    panel.innerHTML = `<div class="qa-panel__head"><span>${esc(t("qa.choose"))}</span>
        <button type="button" class="qa-x" data-qa-close aria-label="${esc(t("qa.close"))}">✕</button></div>` +
      opts.map((o) => `<fieldset class="qa-opt"><legend>${esc(o.name)}</legend>${o.values.map((val) => {
        const ok = possible(o.name, val);
        return `<button type="button" class="qa-chip${sel[o.name] === val ? " is-on" : ""}" data-o="${esc(o.name)}" data-v="${esc(val)}"${ok ? "" : " disabled"} aria-pressed="${sel[o.name] === val}">${esc(val)}</button>`;
      }).join("")}</fieldset>`).join("");
  }
  paint();
  panel.querySelector(".qa-chip:not(:disabled)")?.focus({ preventScroll: true });
  panel.addEventListener("click", (e) => {
    e.preventDefault();
    if (e.target.closest("[data-qa-close]")) { closeAll(); btn.focus(); return; }
    const c = e.target.closest(".qa-chip"); if (!c || c.disabled) return;
    sel[c.dataset.o] = c.dataset.v;
    // si la elección deja otra opción sin combinaciones válidas, se reinicia esa opción
    opts.forEach((o) => { if (o.name !== c.dataset.o && sel[o.name] && !possible(o.name, sel[o.name])) delete sel[o.name]; });
    const done = opts.every((o) => sel[o.name]);
    const v = done && variants.find((x) => fits(x, sel) && x.availableForSale);
    if (v) return add(card, v, p.title);
    paint();
    panel.querySelector(`.qa-chip[data-o="${CSS.escape(c.dataset.o)}"][data-v="${CSS.escape(c.dataset.v)}"]`)?.focus({ preventScroll: true });
  });
}

export function initQuickAdd() {
  document.addEventListener("click", (e) => {
    const btn = e.target.closest("[data-qa]");
    if (btn) { e.preventDefault(); open(btn.closest(".card, [data-qa-host]") || btn.parentElement, btn.dataset.qa, btn); return; }
    if (!e.target.closest(".qa-panel")) closeAll();
  });
  document.addEventListener("keydown", (e) => { if (e.key === "Escape") closeAll(); });
  // precarga el producto al pasar el mouse, para que el panel abra al instante
  document.addEventListener("pointerover", (e) => {
    const b = e.target.closest?.("[data-qa]"); if (b && !b.dataset.pre) { b.dataset.pre = "1"; getProduct(b.dataset.qa).catch(() => {}); }
  });
}
