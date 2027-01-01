import { money, esc, sized } from "../utils/format.js";
import { t } from "../utils/i18n.js";
import { brandOf } from "../services/brands.js";
import { flashOff, flashPrice } from "../services/flash.js";

const PLUS = `<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" aria-hidden="true"><path d="M12 5v14M5 12h14"/></svg>`;

// Anchos disponibles para que el navegador baje solo el que necesita (las fotos llegan de 600 px).
const srcset = (url) => sized(url, 300) === url ? "" : ` srcset="${[300, 450, 600].map((w) => `${esc(sized(url, w))} ${w}w`).join(", ")}" sizes="(max-width: 699px) 60vw, 280px"`;

// Precio, precio tachado y etiqueta de % (con el 15% de venta relámpago si el producto está en esa colección).
function priceParts(handle, amount, wasAmount, cur, available) {
  const base = Number(amount), was = Number(wasAmount || 0);
  const flash = flashOff(handle) > 0;
  const now = flashPrice(base, handle);
  const ref = Math.max(was, flash ? base : 0);
  const off = ref > now ? Math.round((1 - now / ref) * 100) : 0;
  return {
    price: `${money(now, cur)}${off ? ` <s>${money(ref, cur)}</s>` : ""}`,
    tag: available ? (flash ? `<span class="tag tag--sale tag--flash">⚡ −${off}%</span>` : off >= 5 ? `<span class="tag tag--sale">−${off}%</span>` : "")
      : `<span class="tag">${esc(t("product.soldOut"))}</span>`,
  };
}

// Las tarjetas que ya estaban en pantalla se actualizan cuando llega la lista de venta relámpago.
document.addEventListener("flash:ready", () => {
  document.querySelectorAll(".card[data-p]").forEach((el) => {
    if (!flashOff(el.dataset.handle) || el.dataset.flash) return;
    const x = priceParts(el.dataset.handle, el.dataset.p, el.dataset.w, el.dataset.c, el.dataset.a === "1");
    el.dataset.flash = "1";
    const pr = el.querySelector(".card__price"); if (pr) pr.innerHTML = x.price;
    const media = el.querySelector(".card__media");
    media?.querySelector(".tag")?.remove();
    media?.insertAdjacentHTML("beforeend", x.tag);
  });
});

export function productCard(p) {
  const price = p.priceRange.minVariantPrice;
  const was = Number(p.compareAtPriceRange?.minVariantPrice?.amount || 0);
  const x = priceParts(p.handle, price.amount, was, price.currencyCode, p.availableForSale);
  const brand = brandOf(p);
  return `<article class="card" data-handle="${esc(p.handle)}" data-p="${esc(price.amount)}" data-w="${was}" data-c="${esc(price.currencyCode)}" data-a="${p.availableForSale ? 1 : 0}"${flashOff(p.handle) ? ' data-flash="1"' : ""}>
    <a class="card__link" href="/producto?handle=${encodeURIComponent(p.handle)}">
      <div class="card__media">
        ${p.featuredImage ? `<img loading="lazy" decoding="async"${srcset(p.featuredImage.url)} src="${esc(p.featuredImage.url)}" alt="${esc(p.featuredImage.altText || p.title)}">` : ""}
        ${x.tag}
      </div>
      ${brand ? `<p class="card__brand">${esc(brand)}</p>` : ""}
      <h3 class="card__title">${esc(p.title)}</h3>
      <p class="card__price">${x.price}</p>
    </a>
    ${p.availableForSale ? `<div class="qa-layer">
      <button class="qa-btn" type="button" data-qa="${esc(p.handle)}" aria-label="${esc(t("qa.add", { name: p.title }))}">${PLUS}<span>${esc(t("qa.label"))}</span></button>
    </div>` : ""}
  </article>`;
}
