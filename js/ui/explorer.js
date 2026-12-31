// Explorador de productos: filtros laterales (precio con histograma, categoría, talla, marca, disponibilidad),
// orden y cuadrícula. Filtra en el navegador sobre el catálogo ya descargado, así cada cambio es instantáneo.
import { $, $$, esc, money } from "../utils/format.js";
import { t, lang, currency, locale } from "../utils/i18n.js";
import { CONFIG } from "../config.js";
import { getCatalogIndex, brandOf, brandSlug } from "../services/brands.js";
import { getAllProducts } from "../services/products.js";
import { productCard } from "./productCard.js";
import { fixCategories, sizesOf, sortSizes } from "../services/categories.js";
import { getFlashHandles, FLAME_SVG } from "./flashSale.js";

const BINS = 24;
const L = (o) => o?.[lang] ?? o?.es ?? "";
const key = (tags) => tags.map((x) => x.toLowerCase().normalize("NFD").replace(/[^\w]+/g, "")).join("+");
const price = (p) => Number(p.priceRange.minVariantPrice.amount);
const was = (p) => Number(p.compareAtPriceRange?.minVariantPrice?.amount || 0);
const onSale = (p) => was(p) > price(p);
let CUR = currency;
const cur = () => CUR;
// Precio sin centavos para los rangos sugeridos ($750 en vez de $750.00)
const money0 = (n) => new Intl.NumberFormat(locale, { style: "currency", currency: CUR, maximumFractionDigits: 0 }).format(n);

// Categorías a partir del menú de Productos (solo las basadas en etiquetas).
function categoryTree() {
  const tree = [];
  for (const col of CONFIG.productMenu || []) {
    const kids = col.links.filter((l) => l.tags?.length).map((l) => ({ id: key(l.tags), label: L(l), tags: l.tags }));
    if (col.all?.tags) tree.push({ id: key(col.all.tags), label: L(col.title), tags: col.all.tags, kids });
    else kids.forEach((k) => tree.push({ ...k, kids: [] }));
  }
  return tree;
}

const SORTS = ["featured", "new", "priceAsc", "priceDesc", "discount"];
const sorters = {
  featured: null,
  new: (a, b) => (b.createdAt || "").localeCompare(a.createdAt || ""),
  priceAsc: (a, b) => price(a) - price(b),
  priceDesc: (a, b) => price(b) - price(a),
  discount: (a, b) => (1 - price(b) / (was(b) || price(b))) - (1 - price(a) / (was(a) || price(a))),
};

/**
 * root: contenedor. opts: { q, collection, tags, brand, syncUrl, pageSize, onTitle, onChange }
 * onChange(cats): se llama en cada cambio con las categorías marcadas ({ id, label, tags }), p. ej. para el título.
 */
export async function mountExplorer(root, opts = {}) {
  const pageSize = opts.pageSize || CONFIG.pageSize;
  const tree = categoryTree();
  const flat = tree.flatMap((c) => [c, ...c.kids]);
  const sp = new URLSearchParams(opts.syncUrl ? location.search : "");

  // ----- Estado inicial (desde la URL o las opciones) -----
  const S = {
    cats: new Set(sp.getAll("cat")),
    brands: new Set(sp.getAll("marca")),
    sizes: new Set(sp.getAll("talla")),
    min: sp.get("min") ? Number(sp.get("min")) : null,
    max: sp.get("max") ? Number(sp.get("max")) : null,
    stock: sp.get("stock") === "1",
    sale: sp.get("sale") === "1",
    flash: sp.get("relampago") === "1",
    sort: SORTS.includes(sp.get("sort")) ? sp.get("sort") : "featured",
    shown: pageSize,
  };
  if (opts.tags?.length) {
    const id = key(opts.tags);
    if (!flat.some((c) => c.id === id)) flat.push({ id, label: opts.tags.join(" · "), tags: opts.tags, kids: [] });
    S.cats.add(id);
  }
  if (opts.brand) S.brands.add(opts.brand);

  root.classList.add("shop-loading");
  root.innerHTML = `
    <div class="shop">
      <div class="shop__scrim" data-close-filters hidden></div>
      <aside class="filters glass" id="filters" aria-label="${esc(t("filters.title"))}">
        <div class="filters__head">
          <h2>${esc(t("filters.title"))}</h2>
          <button type="button" class="link" data-clear>${esc(t("filters.clear"))}</button>
          <button type="button" class="btn btn--icon filters__close" data-close-filters aria-label="${esc(t("filters.close"))}">✕</button>
        </div>
        <div class="filters__body">
          <section class="f-sec f-flash" data-flash-sec hidden>
            <label class="switch"><input type="checkbox" data-flag="flash"><span></span><b class="f-flash__label">${FLAME_SVG("ffl")}${esc(t("filters.flash"))}</b></label>
          </section>
          <section class="f-sec">
            <h3>${esc(t("filters.price"))}</h3>
            <div class="hist" aria-hidden="true"></div>
            <div class="range">
              <input type="range" class="range__min" aria-label="${esc(t("filters.min"))}">
              <input type="range" class="range__max" aria-label="${esc(t("filters.max"))}">
            </div>
            <div class="range__vals">
              <label><span>${esc(t("filters.min"))}</span><input class="input" type="number" inputmode="numeric" data-num="min"></label>
              <span aria-hidden="true">—</span>
              <label><span>${esc(t("filters.max"))}</span><input class="input" type="number" inputmode="numeric" data-num="max"></label>
            </div>
            <div class="price-presets"></div>
          </section>
          <section class="f-sec"><h3>${esc(t("filters.category"))}</h3><div class="f-list" data-list="cats"></div></section>
          <section class="f-sec" data-size-sec hidden><h3 id="f-size-h">${esc(t("filters.size"))}</h3>
            <div class="size-grid" data-list="sizes" role="group" aria-labelledby="f-size-h"></div></section>
          <section class="f-sec"><h3>${esc(t("filters.brand"))}</h3>
            <input class="input input--sm" type="search" data-brand-find placeholder="${esc(t("brands.find"))}" aria-label="${esc(t("brands.find"))}">
            <div class="f-list f-list--scroll" data-list="brands"></div></section>
          <section class="f-sec"><h3>${esc(t("filters.availability"))}</h3>
            <label class="switch"><input type="checkbox" data-flag="stock"><span></span>${esc(t("filters.inStock"))}</label>
            <label class="switch"><input type="checkbox" data-flag="sale"><span></span>${esc(t("filters.onSale"))}</label>
          </section>
        </div>
        <div class="filters__foot"><button type="button" class="btn btn--primary btn--block" data-close-filters data-apply></button></div>
      </aside>
      <div class="shop__main">
        <div class="shop__bar">
          <button type="button" class="btn filters-toggle" data-open-filters aria-controls="filters">
            <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><path d="M4 6h16M7 12h10M10 18h4"/></svg>
            <span>${esc(t("filters.title"))}</span><span class="badge" data-active-count hidden></span></button>
          <button type="button" class="flash-quick" data-flash-quick aria-pressed="false" hidden>${FLAME_SVG("fq")}<span>${esc(t("filters.flash"))}</span><span class="flash-quick__n"></span></button>
          <p class="shop__count" aria-live="polite"></p>
          <label class="sort"><span class="sr-only">${esc(t("filters.sort"))}</span>
            <select class="input input--sm" data-sort>${SORTS.map((s) => `<option value="${s}">${esc(t("sort." + s))}</option>`).join("")}</select></label>
        </div>
        <div class="chips-active"></div>
        <div class="grid shop__skel" role="status" aria-label="${esc(t("common.loading"))}">${"<i></i>".repeat(8)}</div>
        <div class="grid shop__grid"></div>
        <div class="shop__more"><button class="btn" type="button" data-more hidden>${esc(t("catalog.loadMore"))}</button></div>
      </div>
    </div>`;

  const el = {
    hist: $(".hist", root), rmin: $(".range__min", root), rmax: $(".range__max", root),
    nmin: $('[data-num="min"]', root), nmax: $('[data-num="max"]', root), presets: $(".price-presets", root),
    cats: $('[data-list="cats"]', root), sizes: $('[data-list="sizes"]', root), sizeSec: $("[data-size-sec]", root), brands: $('[data-list="brands"]', root), bfind: $("[data-brand-find]", root),
    grid: $(".shop__grid", root), count: $(".shop__count", root), more: $("[data-more]", root),
    chips: $(".chips-active", root), sort: $("[data-sort]", root), apply: $("[data-apply]", root),
    badge: $("[data-active-count]", root), scrim: $(".shop__scrim", root), aside: $(".filters", root),
  };
  el.sort.value = S.sort;
  $('[data-flag="stock"]', root).checked = S.stock;
  $('[data-flag="sale"]', root).checked = S.sale;
  $('[data-flag="flash"]', root).checked = S.flash;
  const flashBtn = $("[data-flash-quick]", root), flashSec = $("[data-flash-sec]", root);

  // ----- Datos -----
  const loaded = () => { root.classList.remove("shop-loading"); $(".shop__skel", root)?.remove(); };
  const flashP = getFlashHandles().catch(() => new Set());
  let all;
  try {
    if (opts.collection || opts.q) {
      const r = await getAllProducts({ q: opts.q, collection: opts.collection });
      all = r.nodes; if (r.title) opts.onTitle?.(r.title);
    } else all = await getCatalogIndex();
  } catch (e) { loaded(); el.grid.innerHTML = `<p class="empty">${esc(t("error.load"))}</p>`; throw e; }
  all.forEach(fixCategories);
  // Ventas relámpago (colección manual de Shopify): el filtro solo aparece si alguno de estos productos está en ella.
  const flashSet = await flashP;
  const isFlash = (p) => flashSet.has(p.handle);
  const flashN = all.filter(isFlash).length;
  flashBtn.hidden = flashSec.hidden = !flashN;
  if (!flashN) S.flash = false;
  if (opts.brand) { const b = all.find((p) => brandSlug(brandOf(p) || "") === opts.brand); if (b) opts.onTitle?.(brandOf(b)); }

  CUR = all[0]?.priceRange.minVariantPrice.currencyCode || currency;
  const prices = all.map(price);
  const step = 10;
  const lo = prices.length ? Math.floor(Math.min(...prices) / step) * step : 0;
  const hi = Math.max(lo + step, prices.length ? Math.ceil(Math.max(...prices) / step) * step : step);
  [el.rmin, el.rmax].forEach((r) => { r.min = lo; r.max = hi; r.step = step; });
  [el.nmin, el.nmax].forEach((n) => { n.min = lo; n.max = hi; n.step = step; });
  const clampMin = () => S.min ?? lo, clampMax = () => S.max ?? hi;

  // Rangos sugeridos por cuartiles (dinero que el cliente "trae")
  const sorted = [...prices].sort((a, b) => a - b);
  const q = (f) => Math.round(sorted[Math.floor(f * (sorted.length - 1))] / 50) * 50;
  const presets = [[lo, q(.25)], [q(.25), q(.5)], [q(.5), q(.75)], [q(.75), hi]].filter(([a, b]) => b > a);
  el.presets.innerHTML = presets.map(([a, b], i) =>
    `<button type="button" class="chip chip--sm" data-preset="${a}:${b}">${i === 0 ? esc(t("filters.under", { n: money0(b) })) : i === presets.length - 1 ? esc(t("filters.over", { n: money0(a) })) : `${money0(a)} – ${money0(b)}`}</button>`).join("");

  // ----- Filtro -----
  const catOf = (id) => flat.find((c) => c.id === id);
  const tagset = new WeakMap();
  const hasTags = (p, tags) => { let s = tagset.get(p); if (!s) tagset.set(p, (s = new Set(p.tags || []))); return tags.every((x) => s.has(x)); };
  function passes(p, skip) {
    if (skip !== "cats" && S.cats.size && ![...S.cats].some((id) => { const c = catOf(id); return c && hasTags(p, c.tags); })) return false;
    if (skip !== "sizes" && S.sizes.size) { const z = sizesOf(p); if (![...S.sizes].some((x) => z.has(x))) return false; }
    if (skip !== "brands" && S.brands.size && !S.brands.has(brandSlug(brandOf(p) || "-"))) return false;
    if (skip !== "price") { const v = price(p); if (v < clampMin() || v > clampMax()) return false; }
    if (S.stock && !p.availableForSale) return false;
    if (S.sale && !onSale(p)) return false;
    if (skip !== "flash" && S.flash && !isFlash(p)) return false;
    return true;
  }

  function renderHist(list) {
    const bins = new Array(BINS).fill(0), w = (hi - lo) / BINS || 1;
    list.forEach((p) => bins[Math.min(BINS - 1, Math.floor((price(p) - lo) / w))]++);
    const top = Math.max(...bins, 1);
    if (el.hist.children.length !== BINS) el.hist.innerHTML = bins.map(() => `<span></span>`).join("");
    [...el.hist.children].forEach((b, i) => {
      b.style.height = `${Math.max(bins[i] ? 8 : 2, (bins[i] / top) * 100)}%`;
      const a = lo + i * w, z = a + w;
      b.classList.toggle("is-in", z >= clampMin() && a <= clampMax());
    });
  }
  function paintRange() {
    el.rmin.value = clampMin(); el.rmax.value = clampMax();
    if (document.activeElement !== el.nmin) el.nmin.value = clampMin();
    if (document.activeElement !== el.nmax) el.nmax.value = clampMax();
    const pct = (v) => ((v - lo) / (hi - lo || 1)).toFixed(4);
    root.querySelector(".range").style.setProperty("--a", pct(clampMin()));
    root.querySelector(".range").style.setProperty("--b", pct(clampMax()));
    $$("[data-preset]", root).forEach((b) => b.classList.toggle("is-on", b.dataset.preset === `${clampMin()}:${clampMax()}`));
  }

  function checkRow(name, id, label, n, on, sub) {
    return `<label class="check${sub ? " check--sub" : ""}${!n && !on ? " is-zero" : ""}"><input type="checkbox" data-${name}="${esc(id)}"${on ? " checked" : ""}>
      <span class="check__box" aria-hidden="true"></span><span class="check__label">${esc(label)}</span><span class="check__n">${n}</span></label>`;
  }
  // Orden fijo de marcas (por total de productos): no cambia al marcar casillas, así la lista no "salta".
  const brandTotals = new Map();
  all.forEach((p) => { const b = brandOf(p); if (b) brandTotals.set(b, (brandTotals.get(b) || 0) + 1); });
  const brandOrder = [...brandTotals.keys()].sort((a, b) => brandTotals.get(b) - brandTotals.get(a) || a.localeCompare(b));
  const body = $(".filters__body", root);
  // Tallas que existen en lo que se está viendo (orden fijo: XS, S, M, L...)
  const sizeList = sortSizes(new Set(all.flatMap((p) => [...sizesOf(p)])));
  [...S.sizes].forEach((x) => !sizeList.includes(x) && S.sizes.delete(x));
  el.sizeSec.hidden = !sizeList.length;

  function renderLists() {
    // Al reconstruir las listas se conserva el scroll del panel y de la lista de marcas (antes saltaba).
    const keep = [body.scrollTop, el.brands.scrollTop, el.cats.scrollTop];
    const ae = document.activeElement;
    const focus = ae?.closest?.(".f-list, .size-grid") ? ae.getAttribute("data-cat") ?? ae.getAttribute("data-brand") ?? ae.getAttribute("data-size") : null;
    const forCats = all.filter((p) => passes(p, "cats"));
    const n = (c) => forCats.filter((p) => hasTags(p, c.tags)).length;
    el.cats.innerHTML = tree.map((c) => checkRow("cat", c.id, c.label, n(c), S.cats.has(c.id)) +
      c.kids.map((k) => checkRow("cat", k.id, k.label, n(k), S.cats.has(k.id), true)).join("")).join("") +
      flat.filter((c) => !tree.includes(c) && !tree.some((x) => x.kids.includes(c)) && S.cats.has(c.id)).map((c) => checkRow("cat", c.id, c.label, n(c), true)).join("");

    if (sizeList.length) {
      const forSizes = all.filter((p) => passes(p, "sizes"));
      el.sizes.innerHTML = sizeList.map((z) => {
        const n = forSizes.filter((p) => sizesOf(p).has(z)).length, on = S.sizes.has(z);
        return `<button type="button" class="size-btn${on ? " is-on" : ""}" data-size="${esc(z)}" aria-pressed="${on}"${!n && !on ? " disabled" : ""} title="${esc(t("filters.sizeCount", { n }))}">${esc(z === "Unitalla" ? t("filters.oneSize") : z)}</button>`;
      }).join("");
    }

    const forBrands = all.filter((p) => passes(p, "brands"));
    const counts = new Map(brandOrder.map((b) => [b, 0]));
    forBrands.forEach((p) => { const b = brandOf(p); if (b) counts.set(b, counts.get(b) + 1); });
    const f = el.bfind.value.trim().toLowerCase();
    el.brands.innerHTML = [...counts].filter(([b]) => !f || b.toLowerCase().includes(f))
      .map(([b, c]) => checkRow("brand", brandSlug(b), b, c, S.brands.has(brandSlug(b)))).join("") || `<p class="f-empty">${esc(t("brands.empty"))}</p>`;
    if (focus) $(`[data-cat="${CSS.escape(focus)}"], [data-brand="${CSS.escape(focus)}"], [data-size="${CSS.escape(focus)}"]`, root)?.focus({ preventScroll: true });
    [body.scrollTop, el.brands.scrollTop, el.cats.scrollTop] = keep;
    renderHist(all.filter((p) => passes(p, "price")));
  }

  function renderChips() {
    const chips = [
      ...[...S.cats].map((id) => [`cat:${id}`, catOf(id)?.label || id]),
      ...sortSizes(S.sizes).map((z) => [`size:${z}`, `${t("filters.size")}: ${z === "Unitalla" ? t("filters.oneSize") : z}`]),
      ...[...S.brands].map((b) => [`brand:${b}`, brandOf(all.find((p) => brandSlug(brandOf(p) || "") === b) || {}) || b]),
      ...(S.min != null || S.max != null ? [["price", `${money(clampMin(), cur())} – ${money(clampMax(), cur())}`]] : []),
      ...(S.stock ? [["stock", t("filters.inStock")]] : []),
      ...(S.sale ? [["sale", t("filters.onSale")]] : []),
      ...(S.flash ? [["flash", `🔥 ${t("filters.flash")}`]] : []),
    ];
    el.chips.innerHTML = chips.map(([k, label]) => `<button type="button" class="chip chip--sm chip--x${k === "flash" ? " chip--flash" : ""}" data-unset="${esc(k)}">${esc(label)} <span aria-hidden="true">✕</span><span class="sr-only">${esc(t("filters.remove"))}</span></button>`).join("");
    el.badge.textContent = chips.length; el.badge.hidden = !chips.length;
  }

  let list = [];
  function apply({ resetPage = true } = {}) {
    if (resetPage) S.shown = pageSize;
    list = all.filter((p) => passes(p));
    if (sorters[S.sort]) list = [...list].sort(sorters[S.sort]);
    el.count.textContent = t("filters.count", { n: list.length });
    el.apply.textContent = t("filters.show", { n: list.length });
    el.grid.innerHTML = list.length ? list.slice(0, S.shown).map(productCard).join("") : `<p class="empty">${esc(t("filters.none"))}</p>`;
    el.more.hidden = list.length <= S.shown;
    renderLists(); renderChips(); paintRange();
    flashBtn.setAttribute("aria-pressed", String(S.flash));
    $('[data-flag="flash"]', root).checked = S.flash;
    flashBtn.querySelector(".flash-quick__n").textContent = all.filter((p) => isFlash(p) && passes(p, "flash")).length;
    if (opts.syncUrl) syncUrl();
    opts.onChange?.([...S.cats].map(catOf).filter(Boolean));
  }
  function syncUrl() {
    const u = new URL(location.href), p = u.searchParams;
    ["cat", "talla", "marca", "min", "max", "stock", "sale", "relampago", "sort"].forEach((k) => p.delete(k));
    // La categoría con la que se entró (?tag=Mujeres) se quita de la URL si el cliente la desmarca.
    const entry = opts.tags?.length ? key(opts.tags) : null;
    if (entry && !S.cats.has(entry)) p.delete("tag");
    S.cats.forEach((c) => !(entry && c === entry && p.has("tag")) && p.append("cat", c));
    sortSizes(S.sizes).forEach((z) => p.append("talla", z));
    S.brands.forEach((b) => b !== opts.brand && p.append("marca", b));
    if (S.min != null) p.set("min", S.min); if (S.max != null) p.set("max", S.max);
    if (S.stock) p.set("stock", "1"); if (S.sale) p.set("sale", "1"); if (S.flash) p.set("relampago", "1");
    if (S.sort !== "featured") p.set("sort", S.sort);
    history.replaceState(null, "", u);
  }

  // ----- Eventos -----
  let raf = 0;
  const live = () => { cancelAnimationFrame(raf); raf = requestAnimationFrame(() => apply()); };
  function setRange(a, b) {
    a = Math.max(lo, Math.min(a, hi)); b = Math.max(lo, Math.min(b, hi));
    if (a > b) [a, b] = [b, a];
    S.min = a <= lo ? null : a; S.max = b >= hi ? null : b;
  }
  el.rmin.addEventListener("input", () => { setRange(Math.min(+el.rmin.value, clampMax() - step), clampMax()); paintRange(); live(); });
  el.rmax.addEventListener("input", () => { setRange(clampMin(), Math.max(+el.rmax.value, clampMin() + step)); paintRange(); live(); });
  [el.nmin, el.nmax].forEach((n) => n.addEventListener("change", () => { setRange(+el.nmin.value || lo, +el.nmax.value || hi); apply(); }));
  el.presets.addEventListener("click", (e) => {
    const b = e.target.closest("[data-preset]"); if (!b) return;
    const [a, z] = b.dataset.preset.split(":").map(Number);
    if (b.classList.contains("is-on")) setRange(lo, hi); else setRange(a, z);
    apply();
  });
  root.addEventListener("change", (e) => {
    const c = e.target.closest("[data-cat]"), br = e.target.closest("[data-brand]"), fl = e.target.closest("[data-flag]");
    if (c) S.cats[c.checked ? "add" : "delete"](c.dataset.cat);
    else if (br) S.brands[br.checked ? "add" : "delete"](br.dataset.brand);
    else if (fl) S[fl.dataset.flag] = fl.checked;
    else if (e.target === el.sort) S.sort = el.sort.value;
    else return;
    apply();
  });
  el.sizes.addEventListener("click", (e) => {
    const b = e.target.closest("[data-size]"); if (!b || b.disabled) return;
    const z = b.dataset.size;
    S.sizes[S.sizes.has(z) ? "delete" : "add"](z);
    apply();
  });
  el.bfind.addEventListener("input", renderLists);
  flashBtn.addEventListener("click", () => { S.flash = !S.flash; apply(); });
  el.chips.addEventListener("click", (e) => {
    const k = e.target.closest("[data-unset]")?.dataset.unset; if (!k) return;
    if (k.startsWith("cat:")) S.cats.delete(k.slice(4));
    else if (k.startsWith("size:")) S.sizes.delete(k.slice(5));
    else if (k.startsWith("brand:")) S.brands.delete(k.slice(6));
    else if (k === "price") { S.min = S.max = null; }
    else { S[k] = false; $(`[data-flag="${k}"]`, root).checked = false; }
    apply();
  });
  $("[data-clear]", root).addEventListener("click", () => {
    S.cats.clear(); S.sizes.clear(); S.brands.clear(); S.min = S.max = null; S.stock = S.sale = S.flash = false;
    $$("[data-flag]", root).forEach((x) => (x.checked = false)); el.bfind.value = "";
    apply();
  });
  el.more.addEventListener("click", () => {
    const from = S.shown; S.shown += pageSize;
    el.grid.insertAdjacentHTML("beforeend", list.slice(from, S.shown).map(productCard).join(""));
    el.more.hidden = list.length <= S.shown;
  });
  // Carga automática al llegar al final
  if ("IntersectionObserver" in window && !opts.noAutoMore) {
    new IntersectionObserver((en) => en[0].isIntersecting && !el.more.hidden && el.more.click(), { rootMargin: "600px" }).observe(el.more);
  }

  // Panel de filtros como hoja deslizable en celular
  const openF = (o) => {
    root.classList.toggle("filters-open", o); el.scrim.hidden = !o;
    document.documentElement.classList.toggle("no-scroll", o);
    if (o) $(".filters__head h2", root).focus?.();
  };
  $(".filters__head h2", root).tabIndex = -1;
  $("[data-open-filters]", root).addEventListener("click", () => openF(true));
  $$("[data-close-filters]", root).forEach((b) => b.addEventListener("click", () => openF(false)));
  document.addEventListener("keydown", (e) => e.key === "Escape" && root.classList.contains("filters-open") && openF(false));

  apply();
  loaded();
  return { apply };
}
