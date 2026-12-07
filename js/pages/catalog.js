import { $, param } from "../utils/format.js";
import { t, lang } from "../utils/i18n.js";
import { CONFIG } from "../config.js";
import { mountExplorer } from "../ui/explorer.js";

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
  const q = (param("q") || "").slice(0, 100), collection = param("collection") || "", brand = param("brand") || "";
  const tags = sp.getAll("tag").filter(Boolean).slice(0, 4);
  const setTitle = (s) => { $("#title").textContent = s; document.title = `${s} — ${CONFIG.brand}`; };

  if (q) setTitle(t("catalog.results", { q }));
  else if (tags.length) setTitle(tagTitle(tags));

  await mountExplorer($("#shop"), {
    q, collection, tags, brand, syncUrl: true,
    onTitle: (s) => { if (!q && !tags.length) setTitle(s); },
  });
}
