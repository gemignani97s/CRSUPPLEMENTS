import { $, param } from "../utils/format.js";
import { getProducts } from "../services/products.js";
import { productCard } from "../ui/productCard.js";
import { t } from "../utils/i18n.js";

export async function init() {
  const q = param("q") || "", collection = param("collection") || "";
  let after = null;
  const grid = $("#grid"), more = $("#more");

  async function load() {
    more.disabled = true;
    try {
      const r = await getProducts({ q, collection, after });
      if (r.title) $("#title").textContent = r.title;
      grid.insertAdjacentHTML("beforeend", r.nodes.map(productCard).join(""));
      after = r.pageInfo?.endCursor;
      more.hidden = !r.pageInfo?.hasNextPage;
      if (!grid.children.length) grid.innerHTML = `<p class="empty">${t("catalog.empty")}</p>`;
    } finally { more.disabled = false; }
  }
  if (q) $("#title").textContent = t("catalog.results", { q });
  more.addEventListener("click", load);
  await load();
}
