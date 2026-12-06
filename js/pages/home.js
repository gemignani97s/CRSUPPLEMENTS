import { $, esc } from "../utils/format.js";
import { getCollections, getProducts } from "../services/products.js";
import { productCard } from "../ui/productCard.js";

export async function init() {
  const [cols, prods] = await Promise.all([getCollections(6), getProducts({ sortKey: "CREATED_AT", reverse: true })]);
  $("#collections").innerHTML = cols.map((c) =>
    `<a class="tile" href="catalogo.html?collection=${esc(c.handle)}">
      ${c.image ? `<img loading="lazy" src="${esc(c.image.url)}" alt="">` : ""}<span>${esc(c.title)}</span></a>`).join("");
  $("#featured").innerHTML = prods.nodes.slice(0, 8).map(productCard).join("");
}
