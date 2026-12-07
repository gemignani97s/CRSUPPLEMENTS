import { $, $$, esc, money } from "../utils/format.js";
import { t } from "../utils/i18n.js";
import { getCollections } from "../services/products.js";
import { getCatalogIndex, getBrandList, brandOf } from "../services/brands.js";
import { productCard } from "../ui/productCard.js";
import { mountExplorer } from "../ui/explorer.js";

const reduce = matchMedia("(prefers-reduced-motion: reduce)").matches;
const fine = matchMedia("(hover: hover) and (pointer: fine)").matches;
const href = (p) => `/producto?handle=${encodeURIComponent(p.handle)}`;
const priceOf = (p) => money(p.priceRange.minVariantPrice.amount, p.priceRange.minVariantPrice.currencyCode);
// Shopify entrega "..._600x.png"; se pide una versión más grande para el hero y el estudio.
const big = (url, w) => url.replace(/_\d+x(\.\w+)(\?|$)/, `_${w}x$1$2`);

export async function init() {
  const [cols, all] = await Promise.all([getCollections(4), getCatalogIndex()]);

  // ---------- 4 categorías globales ----------
  $("#collections").innerHTML = cols.map((c) => `
    <a class="cat" href="catalogo.html?collection=${esc(c.handle)}">
      <span class="cat__img">${c.image ? `<img src="${esc(c.image.url)}" alt="" loading="eager" decoding="async">` : ""}</span>
      <span class="cat__name">${esc(c.title)}</span></a>`).join("");

  const fresh = [...all].filter((p) => p.featuredImage && p.availableForSale)
    .sort((a, b) => (b.createdAt || "").localeCompare(a.createdAt || ""));

  // ---------- Hero ----------
  const brands = new Set(all.map(brandOf).filter(Boolean));
  $("#hero-stats").innerHTML = [
    [`${Math.floor(all.length / 10) * 10}+`, t("home.stat.products")],
    [`${brands.size}`, t("home.stat.brands")],
    ["🔒", t("home.stat.secure")],
  ].map(([n, l]) => `<li><strong>${esc(n)}</strong><span>${esc(l)}</span></li>`).join("");
  hero(fresh.slice(0, 5));

  // ---------- Novedades ----------
  $("#featured").innerHTML = fresh.slice(0, 12).map(productCard).join("");

  // ---------- Estudio 3D ----------
  const best = all.filter((p) => p.availableForSale && p.featuredImage && (p.tags || []).includes("Suplementos")).slice(0, 3);
  if (best.length) studio(best); else $("#studio").remove();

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

// Estudio: escenario fotográfico con luces. Al hacer scroll el producto gira, la cámara se acerca y
// cambia al siguiente producto; las luces se encienden según el avance.
function studio(items) {
  const sec = $("#studio"), spin = $("#studio-spin"), refl = $("#studio-reflection"), info = $("#studio-info"), bar = $("#studio-bar"), set = $("#studio-set");
  const img = (p, cls) => `<img class="${cls}" src="${esc(big(p.featuredImage.url, 900))}" alt="${esc(p.featuredImage.altText || p.title)}" decoding="async" loading="lazy">`;
  spin.innerHTML = items.map((p, i) => img(p, "studio__img" + (i ? "" : " is-on"))).join("");
  refl.innerHTML = items.map((p, i) => img(p, "studio__img" + (i ? "" : " is-on"))).join("");
  $$("img", refl).forEach((i) => (i.alt = ""));
  sec.style.setProperty("--n", items.length);

  let shown = -1;
  function caption(i) {
    if (i === shown) return; shown = i;
    $$(".studio__img", sec).forEach((el) => el.classList.toggle("is-on", +[...el.parentElement.children].indexOf(el) === i));
    const p = items[i], b = brandOf(p);
    info.innerHTML = `<span class="studio__step">${String(i + 1).padStart(2, "0")} / ${String(items.length).padStart(2, "0")}</span>
      ${b ? `<span class="hero__brand">${esc(b)}</span>` : ""}
      <a class="studio__name" href="${href(p)}">${esc(p.title)}</a>
      <span class="hero__row"><strong>${priceOf(p)}</strong>
        <button class="btn btn--primary btn--sm" type="button" data-qa="${esc(p.handle)}">${esc(t("qa.label"))}</button></span>`;
  }
  caption(0);
  if (reduce) { sec.classList.add("is-static"); return; }

  let ticking = false, mx = 0, my = 0;
  function frame() {
    ticking = false;
    const r = sec.getBoundingClientRect();
    const total = r.height - innerHeight;
    const prog = Math.min(1, Math.max(0, -r.top / (total || 1)));
    const seg = prog * items.length, i = Math.min(items.length - 1, Math.floor(seg)), local = seg - i;
    caption(i);
    // giro: de -28° a 28° dentro de cada producto; acercamiento de cámara y luces según avance global
    sec.style.setProperty("--spin", `${(-28 + local * 56) + mx * 10}deg`);
    sec.style.setProperty("--tilt", `${my * -6}deg`);
    sec.style.setProperty("--zoom", (0.86 + Math.sin(local * Math.PI) * 0.14).toFixed(3));
    sec.style.setProperty("--light", Math.min(1, prog * 4).toFixed(3));
    sec.style.setProperty("--sweep", `${(local * 140 - 20).toFixed(1)}%`);
    bar.style.transform = `scaleX(${prog})`;
  }
  const req = () => { if (!ticking) { ticking = true; requestAnimationFrame(frame); } };
  addEventListener("scroll", req, { passive: true });
  addEventListener("resize", req);
  if (fine) set.addEventListener("pointermove", (e) => {
    const r = set.getBoundingClientRect();
    mx = (e.clientX - r.left) / r.width - .5; my = (e.clientY - r.top) / r.height - .5; req();
  });
  frame();
}
