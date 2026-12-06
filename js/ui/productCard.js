import { money, esc } from "../utils/format.js";
import { t } from "../utils/i18n.js";

export function productCard(p) {
  const price = p.priceRange.minVariantPrice;
  const was = Number(p.compareAtPriceRange?.minVariantPrice?.amount || 0);
  return `<a class="card" href="/tienda/producto?handle=${encodeURIComponent(p.handle)}">
    <div class="card__media">
      ${p.featuredImage ? `<img loading="lazy" src="${esc(p.featuredImage.url)}" alt="${esc(p.featuredImage.altText || p.title)}">` : ""}
      ${p.availableForSale ? "" : `<span class="tag">${esc(t("product.soldOut"))}</span>`}
    </div>
    <h3 class="card__title">${esc(p.title)}</h3>
    <p class="card__price">${money(price.amount, price.currencyCode)}
      ${was > Number(price.amount) ? `<s>${money(was, price.currencyCode)}</s>` : ""}</p>
  </a>`;
}
