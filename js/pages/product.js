import { $, $$, param, money, esc, sanitizeToFragment } from "../utils/format.js";
import { getProduct } from "../services/products.js";
import { addItem } from "../services/cart.js";
import { openCart } from "../ui/cartDrawer.js";
import { emit } from "../utils/hooks.js";
import { CONFIG } from "../config.js";
import { t } from "../utils/i18n.js";
import { pointsFor } from "../services/rewards.js";
import { flashOff, flashPrice } from "../services/flash.js";
import { loadFlashHandles } from "../ui/flashSale.js";

// Videos que subas al producto en Shopify (archivo de video o YouTube/Vimeo) aparecen bajo la galería.
function videoBlock(p) {
  const vids = (p.media?.nodes || []).filter((m) => m.mediaContentType === "VIDEO" || m.mediaContentType === "EXTERNAL_VIDEO");
  if (!vids.length) return "";
  return `<div class="p-videos">${vids.map((m) => {
    if (m.mediaContentType === "VIDEO") {
      const src = [...(m.sources || [])].filter((x) => /mp4|webm/.test(x.mimeType)).sort((a, b) => (b.height || 0) - (a.height || 0));
      const pick = src.find((x) => (x.height || 0) <= 1080) || src[0];
      if (!pick || !/^https:\/\/cdn\.shopify\.com\//.test(pick.url)) return "";
      return `<video class="p-video" controls playsinline muted loop preload="metadata" aria-label="${esc(t("product.video"))}"
        ${m.previewImage ? `poster="${esc(m.previewImage.url)}"` : ""}><source src="${esc(pick.url)}" type="${esc(pick.mimeType)}"></video>`;
    }
    if (!/^https:\/\/(www\.youtube(-nocookie)?\.com|player\.vimeo\.com)\//.test(m.embedUrl || "")) return "";
    const url = m.embedUrl.replace("www.youtube.com", "www.youtube-nocookie.com");
    return `<div class="p-video p-video--embed"><iframe src="${esc(url)}" title="${esc(t("product.video"))}" loading="lazy"
      allow="autoplay; encrypted-media; picture-in-picture" allowfullscreen referrerpolicy="strict-origin-when-cross-origin"></iframe></div>`;
  }).join("")}</div>`;
}

// SEO: descripción, vista previa y datos de producto para Google (se leen al renderizar la página).
function seo(p) {
  const text = (sanitizeToFragment(p.descriptionHtml).textContent || "").replace(/\s+/g, " ").trim();
  const desc = (text || p.title).slice(0, 155);
  const img = p.images?.nodes?.[0]?.url || "";
  const url = `${location.origin}/producto?handle=${encodeURIComponent(p.handle || param("handle"))}`;
  const meta = (attr, key, val) => {
    let m = document.head.querySelector(`meta[${attr}="${key}"]`);
    if (!m) { m = document.createElement("meta"); m.setAttribute(attr, key); document.head.append(m); }
    m.setAttribute("content", val);
  };
  meta("name", "description", desc);
  document.head.querySelector('meta[name="description"]')?.removeAttribute("data-i18n-attr");
  meta("property", "og:title", p.title); meta("property", "og:description", desc); meta("property", "og:type", "product");
  meta("property", "og:url", url);
  if (img) { meta("property", "og:image", img); document.head.querySelectorAll('meta[property^="og:image:"]').forEach((m) => m.remove()); }
  let link = document.head.querySelector('link[rel="canonical"]');
  if (!link) { link = document.createElement("link"); link.rel = "canonical"; document.head.append(link); }
  link.href = url;
  const vs = p.variants?.nodes || [];
  const prices = vs.map((v) => Number(v.price.amount)).filter((n) => n > 0);
  const ld = {
    "@context": "https://schema.org", "@type": "Product", name: p.title, description: desc, url,
    image: (p.images?.nodes || []).slice(0, 5).map((i) => i.url),
    ...(p.vendor && !CONFIG.genericVendors?.includes(p.vendor) ? { brand: { "@type": "Brand", name: p.vendor } } : {}),
    ...(prices.length ? { offers: { "@type": "AggregateOffer", priceCurrency: vs[0].price.currencyCode,
      lowPrice: Math.min(...prices).toFixed(2), highPrice: Math.max(...prices).toFixed(2), offerCount: vs.length,
      availability: `https://schema.org/${vs.some((v) => v.availableForSale) ? "InStock" : "OutOfStock"}` } } : {}),
  };
  const tag = document.createElement("script");
  tag.type = "application/ld+json"; tag.textContent = JSON.stringify(ld).replace(/</g, "\\u003c");
  document.head.append(tag);
}

export async function init() {
  const handle = param("handle");
  const p = handle ? await getProduct(handle) : null; // sin handle no se consulta la API
  const root = $("#product");
  if (!p) { root.innerHTML = `<p class="empty">${esc(t("product.notFound"))}</p>`; return; }
  document.title = `${p.title} — ${CONFIG.brand}`;
  seo(p);
  emit("product:view", p);

  const variants = p.variants.nodes;
  const images = p.images.nodes;
  const first = variants.find((v) => v.availableForSale) || variants[0];
  const sel = Object.fromEntries(first.selectedOptions.map((s) => [s.name, s.value]));
  const current = () => variants.find((v) => v.selectedOptions.every((s) => sel[s.name] === s.value));

  root.innerHTML = `
    <div class="gallery"><img id="main-img" src="${esc(images[0]?.url ?? "")}" alt="${esc(images[0]?.altText || p.title)}">
      ${images.length > 1 ? `<div class="thumbs">${images.map((i, n) =>
        `<button type="button" class="thumb ${n === 0 ? "is-on" : ""}" data-src="${esc(i.url)}" aria-label="${esc(t("product.viewImage", { n: n + 1 }))}"><img src="${esc(i.url)}" alt=""></button>`).join("")}</div>` : ""}
      ${videoBlock(p)}</div>
    <div class="info"><h1>${esc(p.title)}</h1><p class="price" id="price"></p><p class="earn" id="earn" hidden></p>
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
    // Con el 15% de venta relámpago si el producto está en esa colección (se cobra igual en el carrito).
    const flash = flashOff(p.handle) > 0, now = flashPrice(v.price.amount, p.handle);
    const ref = Math.max(Number(v.compareAtPrice?.amount || 0), flash ? Number(v.price.amount) : 0);
    $("#price").innerHTML = money(now, v.price.currencyCode) + (ref > now ? ` <s>${money(ref, v.price.currencyCode)}</s>` : "") +
      (flash ? ` <span class="flash-badge">⚡ ${esc(t("flash.badge", { n: Math.round(flashOff(p.handle) * 100) }))}</span>` : "");
    const pts = pointsFor(now), earn = $("#earn");
    earn.hidden = !pts;
    if (pts) earn.innerHTML = `★ ${esc(t("rewards.earnLine", { n: pts }))} · <a href="recompensas.html">${esc(t("rewards.more"))}</a>`;
    if (v.image) $("#main-img").src = v.image.url;
    btn.disabled = !v.availableForSale;
    btn.textContent = v.availableForSale ? t("product.add") : t("product.soldOut");
    btn.onclick = async () => {
      btn.disabled = true;
      try { await addItem(v.id); openCart(); }
      catch (e) {
        alert(e.message || t("error.generic"));
        if (e.soldOut) { v.availableForSale = false; paint(); return; } // se agotó mientras veía la página
      }
      btn.disabled = false;
    };
  }
  paint();
  loadFlashHandles().then(() => flashOff(p.handle) && paint());
}
