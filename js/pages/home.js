import { $, $$, esc, money } from "../utils/format.js";
import { t } from "../utils/i18n.js";
import { getCollections, getBestSellers, getProducts } from "../services/products.js";
import { mountStudio } from "../ui/studio.js";
import { CONFIG } from "../config.js";
import { getCatalogIndex, getBrandList, brandOf } from "../services/brands.js";
import { productCard } from "../ui/productCard.js";
import { mountExplorer } from "../ui/explorer.js";
import { mountNewsletter } from "../ui/newsletter.js";
import { mountFindUs } from "../ui/findUs.js";
import { mountReels } from "../ui/reels.js";

const reduce = matchMedia("(prefers-reduced-motion: reduce)").matches;
const fine = matchMedia("(hover: hover) and (pointer: fine)").matches;
const href = (p) => `/producto?handle=${encodeURIComponent(p.handle)}`;
const priceOf = (p) => money(p.priceRange.minVariantPrice.amount, p.priceRange.minVariantPrice.currencyCode);
// Shopify entrega "..._600x.png"; se pide una versión más grande para el hero y el estudio.
const big = (url, w) => url.replace(/_\d+x(\.\w+)(\?|$)/, `_${w}x$1$2`);

export async function init() {
  // Newsletter y mapa no dependen del catálogo: se activan de inmediato.
  mountNewsletter($("#nl-form"));
  mountFindUs($("#encuentranos"));
  mountReels($("#reels"));

  // Todo se pide a la vez (antes iba uno tras otro).
  const allP = getCatalogIndex();
  const pickedP = CONFIG.newArrivalsCollection
    ? getProducts({ collection: CONFIG.newArrivalsCollection }).then((r) => r.nodes || []).catch(() => [])
    : Promise.resolve([]);

  // ---------- 4 categorías globales ----------
  getCollections(4).then((cols) => {
    $("#collections").innerHTML = cols.map((c) => `
    <a class="cat" href="catalogo.html?collection=${esc(c.handle)}">
      <span class="cat__img">${c.image ? `<img src="${esc(c.image.url)}" alt="" loading="eager" decoding="async">` : ""}</span>
      <span class="cat__name">${esc(c.title)}</span></a>`).join("");
  }).catch((e) => console.error(e));

  // Novedades: colección de Shopify elegida a mano (CONFIG.newArrivalsCollection) o, si no hay, lo más reciente.
  // Si hay colección, el hero y las novedades se pintan sin esperar el índice completo del catálogo.
  const showFresh = (list) => {
    const fresh = list.filter((p) => p.featuredImage && p.availableForSale);
    hero(fresh.slice(0, 5));
    $("#featured").innerHTML = fresh.slice(0, 12).map(productCard).join("");
  };
  const picked = await pickedP;
  if (picked.length) showFresh(picked);

  const all = await allP;
  if (!picked.length) showFresh([...all].sort((a, b) => (b.createdAt || "").localeCompare(a.createdAt || "")));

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
      <span class="mq-item__img"><img src="${esc(b.image)}" alt="" loading="lazy" decoding="async"></span><span>${esc(b.name)}</span></a>`).join("");
    $("#brand-marquee").innerHTML = `<div class="marquee__track">${row}<span class="marquee__dup" aria-hidden="true">${row}</span></div>`;
    $$(".marquee__dup a").forEach((a) => (a.tabIndex = -1));
  });

  // ---------- Compra rápida ----------
  mountExplorer($("#shop"), { pageSize: 12, noAutoMore: true });
}

// Hero: tarjetas de producto en abanico 3D que rotan solas y siguen el cursor.
function hero(items) {
  if (!items.length) return;
  const stage = $("#hero-stage"), cards = $("#hero-cards"), cap = $("#hero-caption"), dots = $("#hero-dots");
  cards.innerHTML = items.map((p, i) => `
    <a class="hcard" href="${href(p)}" data-i="${i}" tabindex="-1" aria-hidden="true">
      <img src="${esc(big(p.featuredImage.url, 800))}" alt="${esc(p.featuredImage.altText || p.title)}" ${i ? 'loading="lazy"' : 'fetchpriority="high"'} decoding="async">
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
    cap.innerHTML = `<span class="hero__badge">${esc(t("home.hero.newTag"))}</span>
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
