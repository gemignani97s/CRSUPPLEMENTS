// Página "Sobre nosotros": textos traducibles (es/en), fotos con parallax y marcas que "rebotan" al aparecer.
import { CONFIG } from "../config.js";
import { $, $$, esc } from "../utils/format.js";
import { t, lang, locale } from "../utils/i18n.js";
import { featuredBrands, brandSlug, getBrandList } from "../services/brands.js";

const svg = (d) => `<svg width="26" height="26" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${d}</svg>`;
const ICON = {
  shield: svg(`<path d="M12 3 4 6v6c0 4.5 3.4 8.3 8 9 4.6-.7 8-4.5 8-9V6l-8-3Z"/><path d="m8.5 12 2.5 2.5 4.5-5"/>`),
  chat: svg(`<path d="M21 12a8 8 0 0 1-11.6 7.1L4 20l1-4.6A8 8 0 1 1 21 12Z"/>`),
  star: svg(`<path d="m12 3 2.7 5.6 6.1.9-4.4 4.3 1 6.1L12 17l-5.4 2.9 1-6.1-4.4-4.3 6.1-.9L12 3Z"/>`),
};
const L = (o) => o?.[lang] ?? o?.es ?? "";
const reduce = matchMedia("(prefers-reduced-motion: reduce)").matches;
const brandHref = (name) => `catalogo.html?brand=${encodeURIComponent(brandSlug(name))}`;

// Lista "A, B, C y D" según el idioma.
function joinList(items) {
  try { return new Intl.ListFormat(locale, { style: "long", type: "conjunction" }).format(items); }
  catch { return items.slice(0, -1).join(", ") + ` ${t("about.and")} ` + items.at(-1); }
}

const photo = (cls, i, par) =>
  `<figure class="ab-ph ${cls}" data-ph="${i}"${par ? ` data-par="${par}"` : ""}><span class="ab-ph__in"></span></figure>`;

export function init() {
  const box = $("#about");
  const about = CONFIG.about || {};
  const stats = about.stats || [];
  const logos = featuredBrands().filter((b) => b.logo);
  const named = (about.highlightBrands || []).map((n) => `<strong>${esc(n)}</strong>`);
  const brandsText = esc(t("about.brandsText", { list: "\u0000" })).replace("\u0000", joinList(named));

  box.innerHTML = `
    <section class="ab-hero glass">
      <div class="ab-hero__copy">
        <p class="eyebrow"><span class="dot" aria-hidden="true"></span>${esc(t("about.eyebrow"))}</p>
        <h1>${esc(t("about.title"))} <span class="grad">${esc(CONFIG.brand)}</span></h1>
        <p class="lead">${esc(t("about.lead"))}</p>
        <p class="ab-welcome">${esc(t("about.welcome"))}</p>
        <div class="hero__ctas">
          <a class="btn btn--primary btn--lg" href="catalogo.html">${esc(t("about.ctaShop"))}</a>
          <a class="btn btn--glass btn--lg" href="recompensas.html">${esc(t("about.ctaRewards"))}</a>
        </div>
        <ul class="ab-stats" aria-label="${esc(t("about.statsAria"))}">${stats.map((s) => `
          <li class="ab-stat glass"><strong data-count="${Number(s.value) || 0}" data-suffix="${esc(s.suffix || "")}">${esc(fmt(s.value) + (s.suffix || ""))}</strong>
            <span>${esc(L(s.label))}</span></li>`).join("")}</ul>
      </div>
      <div class="ab-stack" aria-hidden="true">
        <span class="ab-stack__glow"></span>
        ${photo("ab-ph--a", 0, "-0.12")}${photo("ab-ph--b", 1, "0.10")}${photo("ab-ph--c", 2, "0.22")}
      </div>
    </section>

    <section class="ab-pillars">
      ${[["shield", "original"], ["chat", "care"], ["star", "premium"]].map(([ic, k], i) => `
        <article class="ab-pillar glass bounce" data-i="${i}">${ICON[ic]}<h3>${esc(t(`about.pillars.${k}`))}</h3><p>${esc(t(`about.pillars.${k}D`))}</p></article>`).join("")}
    </section>

    <section class="ab-brands">
      <div class="ab-brands__copy">
        <p class="eyebrow eyebrow--plain">${esc(t("about.brandsEyebrow"))}</p>
        <h2>${esc(t("about.brandsTitle"))}</h2>
        <p class="lead">${brandsText}</p>
        <a class="link-arrow" href="marcas.html">${esc(t("about.brandsMore"))}</a>
      </div>
      <ul class="ab-logos">${logos.map((b, i) => `
        <li class="bounce" data-i="${i}"><a href="${brandHref(b.name)}" title="${esc(b.name)}">
          <img src="${esc(b.logo)}" alt="${esc(b.name)}" loading="lazy" decoding="async" width="160" height="160"></a></li>`).join("")}</ul>
    </section>

    <section class="ab-gallery">
      <div class="ab-gallery__head">
        <p class="eyebrow eyebrow--plain">${esc(t("about.galleryEyebrow"))}</p>
        <h2>${esc(t("about.galleryTitle"))}</h2>
        <p class="lead">${esc(t("about.galleryText"))}</p>
      </div>
      <div class="ab-band" aria-hidden="true">
        <div class="ab-band__row" data-parx="-0.18">${[3, 4, 5, 6, 7, 8, 9, 10].map((i) => photo("ab-ph--band", i)).join("")}</div>
        <div class="ab-band__row" data-parx="0.18">${[11, 12, 13, 14, 15, 16, 17, 18].map((i) => photo("ab-ph--band", i)).join("")}</div>
      </div>
      <div class="ab-grid">${[19, 20, 21, 22].map((i, k) => `<div class="bounce" data-i="${k}">${photo("ab-ph--grid", i)}</div>`).join("")}</div>
    </section>

    <section class="ab-end glass bounce">
      <h2>${esc(t("about.endTitle"))}</h2>
      <p class="lead">${esc(t("about.endText"))}</p>
      <div class="hero__ctas">
        <a class="btn btn--primary btn--lg" href="catalogo.html">${esc(t("about.ctaShop"))}</a>
        <a class="btn btn--glass btn--lg" href="marcas.html">${esc(t("about.brandsMore"))}</a>
      </div>
    </section>`;

  $$(".bounce[data-i]", box).forEach((el) => el.style.setProperty("--i", el.dataset.i));
  fillPhotos(box, about.photos || []);
  if (reduce) return;
  document.documentElement.classList.add("ab-anim");
  revealOnScroll(box);
  parallax(box);
}

function fmt(n) { return new Intl.NumberFormat(locale).format(Number(n) || 0); }

// Fotos: las propias de CONFIG.about.photos (Bel Cast, tienda...) y, si faltan, fotos de productos de las marcas.
async function fillPhotos(box, own) {
  const slots = $$("[data-ph]", box);
  let pool = own.filter(Boolean);
  if (pool.length < slots.length) {
    try {
      const list = await getBrandList();
      // Primero ropa (fotos con modelo), luego suplementos; una foto por marca.
      const order = { apparel: 0, supplements: 1 };
      const extra = list.filter((b) => b.image).sort((a, b) => (order[a.group] ?? 2) - (order[b.group] ?? 2) || b.count - a.count).map((b) => b.image);
      pool = pool.concat(extra);
    } catch (e) { console.warn(e); }
  }
  if (!pool.length) return;
  const alt = t("about.photoAlt");
  slots.forEach((s, i) => {
    const src = pool[i % pool.length];
    const img = new Image();
    img.alt = alt; img.decoding = "async"; img.loading = i < 3 ? "eager" : "lazy";
    img.addEventListener("load", () => s.classList.add("is-loaded"), { once: true });
    img.src = src.includes("cdn.shopify.com") ? src + (src.includes("?") ? "&" : "?") + "width=700" : src;
    $(".ab-ph__in", s).append(img);
  });
}

// Aparición con rebote (+ contador de cifras).
function revealOnScroll(box) {
  const io = new IntersectionObserver((entries) => entries.forEach((e) => {
    if (!e.isIntersecting) return;
    e.target.classList.add("is-in");
    io.unobserve(e.target);
  }), { rootMargin: "0px 0px -12% 0px", threshold: 0.12 });
  $$(".bounce", box).forEach((el) => io.observe(el));

  const counters = new IntersectionObserver((entries) => entries.forEach((e) => {
    if (!e.isIntersecting) return;
    counters.unobserve(e.target);
    const el = e.target, to = Number(el.dataset.count) || 0, suf = el.dataset.suffix || "";
    const t0 = performance.now(), dur = 1400;
    const step = (now) => {
      const k = Math.min(1, (now - t0) / dur), ease = 1 - Math.pow(1 - k, 3);
      el.textContent = fmt(Math.round(to * ease)) + suf;
      if (k < 1) requestAnimationFrame(step);
    };
    requestAnimationFrame(step);
  }), { threshold: 0.6 });
  $$("[data-count]", box).forEach((el) => counters.observe(el));
}

// Parallax: data-par = velocidad vertical; data-parx = desplazamiento horizontal. Solo transform (barato para el GPU).
function parallax(box) {
  const ys = $$("[data-par]", box), xs = $$("[data-parx]", box);
  let queued = false;
  const update = () => {
    queued = false;
    const vh = innerHeight;
    ys.forEach((el) => {
      const r = el.parentElement.getBoundingClientRect();
      if (r.bottom < -200 || r.top > vh + 200) return;
      const d = (r.top + r.height / 2 - vh / 2) * Number(el.dataset.par);
      el.style.setProperty("--py", `${d.toFixed(1)}px`);
    });
    xs.forEach((el) => {
      const r = el.getBoundingClientRect();
      if (r.bottom < -200 || r.top > vh + 200) return;
      const d = (r.top + r.height / 2 - vh / 2) * Number(el.dataset.parx);
      el.style.transform = `translate3d(${d.toFixed(1)}px,0,0)`;
    });
  };
  const queue = () => { if (!queued) { queued = true; requestAnimationFrame(update); } };
  addEventListener("scroll", queue, { passive: true });
  addEventListener("resize", queue);
  update();
}
