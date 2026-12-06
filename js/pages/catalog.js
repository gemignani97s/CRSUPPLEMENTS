import { $, param } from "../utils/format.js";
import { getProducts } from "../services/products.js";
import { productCard } from "../ui/productCard.js";
import { t, lang } from "../utils/i18n.js";
import { CONFIG } from "../config.js";

// Busca en el menú de Productos el nombre de un filtro de etiquetas (p. ej. Hombres+Joggers → "Hombre · Joggers").
function tagTitle(tags) {
  const same = (a = []) => a.length === tags.length && a.every((x) => tags.includes(x));
  for (const col of CONFIG.productMenu || []) {
    const title = col.title?.[lang] ?? col.title?.es;
    if (same(col.all?.tags)) return title;
    const link = col.links.find((l) => same(l.tags));
    if (link) return col.all ? `${title} · ${link[lang] ?? link.es}` : (link[lang] ?? link.es);
  }
  return tags.join(" · ");
}

export async function init() {
  const sp = new URLSearchParams(location.search);
  const q = param("q") || "", collection = param("collection") || "", brand = param("brand") || "";
  const tags = sp.getAll("tag").filter(Boolean).slice(0, 4);
  let after = null;
  const grid = $("#grid"), more = $("#more");

  async function load() {
    more.disabled = true;
    try {
      const r = await getProducts({ q, collection, tags, brand, after });
      if (r.title) $("#title").textContent = r.title;
      grid.insertAdjacentHTML("beforeend", r.nodes.map(productCard).join(""));
      after = r.pageInfo?.endCursor;
      more.hidden = !r.pageInfo?.hasNextPage;
      if (!grid.children.length) grid.innerHTML = `<p class="empty">${t("catalog.empty")}</p>`;
    } finally { more.disabled = false; }
  }
  if (q) $("#title").textContent = t("catalog.results", { q });
  else if (tags.length) $("#title").textContent = tagTitle(tags);
  if (tags.length || brand || collection || q) document.title = `${$("#title").textContent} — ${CONFIG.brand}`;
  more.addEventListener("click", load);
  await load();
  if (brand || collection) document.title = `${$("#title").textContent} — ${CONFIG.brand}`;
}
