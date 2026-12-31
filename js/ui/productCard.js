import { money, esc, sized } from "../utils/format.js";
import { t } from "../utils/i18n.js";
import { brandOf } from "../services/brands.js";

const PLUS = `<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" aria-hidden="true"><path d="M12 5v14M5 12h14"/></svg>`;

// Anchos disponibles para que el navegador baje solo el que necesita (las fotos llegan de 600 px).
const srcset = (url) => sized(url, 300) === url ? "" : ` srcset="${[300, 450, 600].map((w) => `${esc(sized(url, w))} ${w}w`).join(", ")}" sizes="(max-width: 699px) 60vw, 280px"`;

export function productCard(p) {
  const price = p.priceRange.minVariantPrice;
  const was = Number(p.compareAtPriceRange?.minVariantPrice?.amount || 0);
  const off = was > Number(price.amount) ? Math.round((1 - Number(price.amount) / was) * 100) : 0;
  const brand = brandOf(p);
  return `<article class="card" data-handle="${esc(p.handle)}">
    <a class="card__link" href="/producto?handle=${encodeURIComponent(p.handle)}">
      <div class="card__media">
        ${p.featuredImage ? `<img loading="lazy" decoding="async"${srcset(p.featuredImage.url)} src="${esc(p.featuredImage.url)}" alt="${esc(p.featuredImage.altText || p.title)}">` : ""}
        ${p.availableForSale ? (off >= 5 ? `<span class="tag tag--sale">−${off}%</span>` : "") : `<span class="tag">${esc(t("product.soldOut"))}</span>`}
      </div>
      ${brand ? `<p class="card__brand">${esc(brand)}</p>` : ""}
      <h3 class="card__title">${esc(p.title)}</h3>
      <p class="card__price">${money(price.amount, price.currencyCode)}
        ${off ? `<s>${money(was, price.currencyCode)}</s>` : ""}</p>
    </a>
    ${p.availableForSale ? `<div class="qa-layer">
      <button class="qa-btn" type="button" data-qa="${esc(p.handle)}" aria-label="${esc(t("qa.add", { name: p.title }))}">${PLUS}<span>${esc(t("qa.label"))}</span></button>
    </div>` : ""}
  </article>`;
}
