import { $, $$, param, money, esc, sanitizeToFragment } from "../utils/format.js";
import { getProduct } from "../services/products.js";
import { addItem } from "../services/cart.js";
import { openCart } from "../ui/cartDrawer.js";
import { emit } from "../utils/hooks.js";
import { CONFIG } from "../config.js";
import { t } from "../utils/i18n.js";
import { pointsFor } from "../services/rewards.js";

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

export async function init() {
  const handle = param("handle");
  const p = handle ? await getProduct(handle) : null; // sin handle no se consulta la API
  const root = $("#product");
  if (!p) { root.innerHTML = `<p class="empty">${esc(t("product.notFound"))}</p>`; return; }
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
    $("#price").innerHTML = money(v.price.amount, v.price.currencyCode) +
      (Number(v.compareAtPrice?.amount) > Number(v.price.amount) ? ` <s>${money(v.compareAtPrice.amount, v.price.currencyCode)}</s>` : "");
    const pts = pointsFor(v.price.amount), earn = $("#earn");
    earn.hidden = !pts;
    if (pts) earn.innerHTML = `★ ${esc(t("rewards.earnLine", { n: pts }))} · <a href="recompensas.html">${esc(t("rewards.more"))}</a>`;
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
