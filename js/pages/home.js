import { $, $$, esc, money, sized as big } from "../utils/format.js";
import { t } from "../utils/i18n.js";
import { getCollections, getBestSellers, getProducts, getHeroProducts } from "../services/products.js";
import { mountStudio } from "../ui/studio.js";
import { CONFIG } from "../config.js";
import { getCatalogIndex, getBrandList, brandOf } from "../services/brands.js";
import { productCard } from "../ui/productCard.js";
import { mountExplorer } from "../ui/explorer.js";
import { mountNewsletter } from "../ui/newsletter.js";
import { mountFindUs } from "../ui/findUs.js";
import { mountReels } from "../ui/reels.js";
import { mountFlashSection } from "../ui/flashSale.js";

const reduce = matchMedia("(prefers-reduced-motion: reduce)").matches;
const fine = matchMedia("(hover: hover) and (pointer: fine)").matches;
const href = (p) => `/producto?handle=${encodeURIComponent(p.handle)}`;
const priceOf = (p) => money(p.priceRange.minVariantPrice.amount, p.priceRange.minVariantPrice.currencyCode);

export async function init() {
  // Newsletter y mapa no dependen del catálogo: se activan de inmediato.
  mountNewsletter($("#nl-form"));
  mountFindUs($("#encuentranos"));
  mountReels($("#reels"));
  mountFlashSection($("#ventas-relampago"));

  // Todo se pide a la vez (antes iba uno tras otro).
  const allP = getCatalogIndex();
  const heroP = CONFIG.heroCollection ? getHeroProducts(CONFIG.heroCollection).catch(() => []) : Promise.resolve([]);
  const pickedP = CONFIG.newArrivalsCollection
    ? getProducts({ collection: CONFIG.newArrivalsCollection }).then((r) => r.nodes || []).catch(() => [])
    : Promise.resolve([]);
  // Novedades por sexo: una colección de Shopify por pestaña (CONFIG.newArrivalsTabs).
  const tabs = (CONFIG.newArrivalsTabs || []).map((tb) => ({ ...tb,
    list: getProducts({ collection: tb.collection }).then((r) => (r.nodes || []).filter((p) => p.featuredImage && p.availableForSale)).catch(() => []) }));
  const tabsP = mountNewTabs(tabs);

  // ---------- 4 categorías globales ----------
  getCollections(4).then((cols) => {
    $("#collections").innerHTML = cols.map((c) => `
    <a class="cat" href="catalogo.html?collection=${esc(c.handle)}">
      <span class="cat__img">${c.image ? `<img src="${esc(big(c.image.url, 160))}" alt="" width="56" height="56" loading="eager" decoding="async">` : ""}</span>
      <span class="cat__name">${esc(c.title)}</span></a>`).join("");
  }).catch((e) => { console.error(e); $("#collections").hidden = true; });

  // Respaldo si las pestañas por sexo no tienen productos: colección "novedades" (CONFIG.newArrivalsCollection)
  // o, si no hay, lo más reciente.
  const fresh = (list) => list.filter((p) => p.featuredImage && p.availableForSale);
  const tabsOk = await tabsP;
  const picked = tabsOk ? [] : fresh(await pickedP);
  if (picked.length) $("#featured").innerHTML = picked.slice(0, 12).map(productCard).join("");

  const all = await allP;
  const newest = () => fresh([...all].sort((a, b) => (b.createdAt || "").localeCompare(a.createdAt || "")));
  if (!tabsOk && !picked.length) $("#featured").innerHTML = newest().slice(0, 12).map(productCard).join("");

  // ---------- Hero: colección "portada" (inventario.html) o, si está vacía, CONFIG.hero ----------
  // Foto: la sin fondo subida en el panel; si no, la sin fondo local de CONFIG.hero; si no, la foto normal del producto.
  const localCut = new Map((CONFIG.hero || []).map((h) => [h.handle, h.img]));
  let best = (await heroP).filter((p) => p.availableForSale && p.featuredImage)
    .map((p) => ({ ...p, cut: p.heroCut?.reference?.image?.url || localCut.get(p.handle) || "", best: true }));
  if (!best.length) best = (CONFIG.hero || []).map((h) => {
    const p = all.find((x) => x.handle === h.handle);
    return p && p.availableForSale ? { ...p, cut: h.img, best: true } : null;
  }).filter(Boolean);
  hero(best.length ? best : (picked.length ? picked : newest()).slice(0, 5));

  // ---------- Hero: cifras ----------
  const brands = new Set(all.map(brandOf).filter(Boolean));
  $("#hero-stats").innerHTML = [
    [`${Math.floor(all.length / 10) * 10}+`, t("home.stat.products")],
    [`${brands.size}`, t("home.stat.brands")],
    ["🔒", t("home.stat.secure")],
  ].map(([n, l]) => `<li><strong>${esc(n)}</strong><span>${esc(l)}</span></li>`).join("");

  // ---------- Estudio 3D ----------
  // Los más vendidos de Suplementos según Shopify (con modelo 3D si lo tienen).
  getBestSellers('tag:"Suplementos" AND available_for_sale:true', 6)
    .then((list) => list.filter((p) => p.featuredImage).slice(0, 3))
    .catch(() => all.filter((p) => p.availableForSale && p.featuredImage && (p.tags || []).includes("Suplementos")).slice(0, 3))
    .then((best) => {
      // los fijados en CONFIG.studio.pin van primero
      const pinned = (CONFIG.studio?.pin || []).map((h) => all.find((p) => p.handle === h)).filter((p) => p && p.featuredImage);
      const list = [...pinned, ...best.filter((p) => !pinned.some((x) => x.handle === p.handle))].slice(0, 3);
      if (list.length) mountStudio(list); else $("#studio").remove();
    });

  // ---------- Marcas ----------
  getBrandList().then((list) => {
    const top = list.filter((b) => b.image).sort((a, b) => b.count - a.count).slice(0, 18);
    const row = top.map((b) => `<a class="mq-item" href="catalogo.html?brand=${encodeURIComponent(b.slug)}">
      <span class="mq-item__img"><img src="${esc(big(b.image, 120))}" alt="" width="44" height="44" loading="lazy" decoding="async"></span><span>${esc(b.name)}</span></a>`).join("");
    $("#brand-marquee").innerHTML = `<div class="marquee__track">${row}<span class="marquee__dup" aria-hidden="true">${row}</span></div>`;
    $$(".marquee__dup a").forEach((a) => (a.tabIndex = -1));
  });

  // ---------- Compra rápida ----------
  mountExplorer($("#shop"), { pageSize: 12, noAutoMore: true });
}

// Novedades por sexo: pestañas (Mujer / Hombre) que cambian el carrusel. Devuelve true si alguna tiene productos.
async function mountNewTabs(tabs) {
  const bar = $("#new-tabs"), rail = $("#featured"), all = $("#new-all");
  if (!tabs.length || !bar) return false;
  const lists = await Promise.all(tabs.map((tb) => tb.list));
  const ok = tabs.map((tb, i) => ({ ...tb, items: lists[i] })).filter((tb) => tb.items.length);
  if (!ok.length) { bar.hidden = true; return false; }
  bar.innerHTML = ok.map((tb, i) => `<button type="button" aria-pressed="${!i}" data-k="${esc(tb.key)}">${esc(t("home.new." + tb.key))}</button>`).join("");
  const show = (i) => {
    const tb = ok[i];
    $$("button", bar).forEach((b, j) => b.setAttribute("aria-pressed", String(j === i)));
    rail.innerHTML = tb.items.slice(0, 12).map(productCard).join("");
    rail.scrollLeft = 0;
    if (all) all.href = `catalogo.html?collection=${encodeURIComponent(tb.collection)}`;
  };
  bar.addEventListener("click", (e) => { const b = e.target.closest("button"); if (b) show([...bar.children].indexOf(b)); });
  bar.hidden = ok.length < 2;
  show(0);
  return true;
}

// Hero: tarjetas de producto en abanico 3D que rotan solas y siguen el cursor.
function hero(items) {
  if (!items.length) return;
  const stage = $("#hero-stage"), cards = $("#hero-cards"), cap = $("#hero-caption"), dots = $("#hero-dots");
  cards.innerHTML = items.map((p, i) => `
    <a class="hcard${p.cut ? " hcard--cut" : ""}" href="${href(p)}" data-i="${i}" tabindex="-1" aria-hidden="true">
      <img src="${esc(p.cut || big(p.featuredImage.url, 800))}" alt="${esc(p.featuredImage.altText || p.title)}" ${i ? 'loading="lazy"' : 'fetchpriority="high"'} decoding="async">
    </a>`).join("");
  dots.innerHTML = items.map((p, i) => `<button type="button" aria-label="${esc(t("home.hero.slide", { n: i + 1, total: items.length }))}"></button>`).join("");
  let cur = 0, timer = 0;
  function show(i) {
    cur = (i + items.length) % items.length;
    $$(".hcard", cards).forEach((c, j) => {
      const d = ((j - cur + items.length) % items.length);
      const pos = d > items.length / 2 ? d - items.length : d; // -2..2
      c.dataset.pos = Math.max(-2, Math.min(2, pos));
      const on = pos === 0;
      c.tabIndex = on ? 0 : -1; c.setAttribute("aria-hidden", String(!on));
    });
    $$("button", dots).forEach((b, j) => b.setAttribute("aria-current", String(j === cur)));
    const p = items[cur], b = brandOf(p);
    cap.innerHTML = `<span class="hero__badge">${esc(t(p.cut || p.best ? "home.hero.bestTag" : "home.hero.newTag"))}</span>
      ${b ? `<span class="hero__brand">${esc(b)}</span>` : ""}
      <a class="hero__name" href="${href(p)}">${esc(p.title)}</a>
      <span class="hero__row"><strong>${priceOf(p)}</strong>
        <button class="btn btn--primary btn--sm" type="button" data-qa="${esc(p.handle)}">${esc(t("qa.label"))}</button></span>`;
  }
  const auto = () => { clearInterval(timer); if (!reduce) timer = setInterval(() => { if (!cap.classList.contains("qa-open")) show(cur + 1); }, 4500); };
  dots.addEventListener("click", (e) => { const b = e.target.closest("button"); if (b) { show([...dots.children].indexOf(b)); auto(); } });
  cards.addEventListener("click", (e) => {
    const c = e.target.closest(".hcard"); if (!c || c.dataset.pos === "0") return;
    e.preventDefault(); show(+c.dataset.i); auto();
  });
  stage.addEventListener("pointerenter", () => clearInterval(timer));
  stage.addEventListener("pointerleave", auto);
  // gesto de deslizar en celular
  let x0 = null;
  stage.addEventListener("touchstart", (e) => { x0 = e.touches[0].clientX; }, { passive: true });
  stage.addEventListener("touchend", (e) => {
    if (x0 == null) return; const dx = e.changedTouches[0].clientX - x0; x0 = null;
    if (Math.abs(dx) > 40) { show(cur + (dx < 0 ? 1 : -1)); auto(); }
  });
  // inclinación 3D con el cursor
  if (fine && !reduce) stage.addEventListener("pointermove", (e) => {
    const r = stage.getBoundingClientRect();
    stage.style.setProperty("--rx", `${((e.clientY - r.top) / r.height - .5) * -10}deg`);
    stage.style.setProperty("--ry", `${((e.clientX - r.left) / r.width - .5) * 14}deg`);
  });
  show(0); auto();
}
