import { shopify } from "../api/client.js";
import * as Q from "../api/queries.js";
import { CONFIG } from "../config.js";
import { getBrandProducts } from "./brands.js";
import { swr } from "../utils/swr.js";

// tags: ["Hombres","Joggers"] → tag:"Hombres" AND tag:"Joggers" (sintaxis de búsqueda de Shopify)
const tagQuery = (tags) => tags.map((t) => `tag:"${String(t).replace(/["\\]/g, "")}"`).join(" AND ");

const cache = new Map(); // evita repetir consultas en la misma sesión
function cached(key, fn) {
  if (!cache.has(key)) {
    const p = fn();
    p.catch(() => cache.delete(key)); // una consulta fallida no se queda guardada
    cache.set(key, p);
  }
  return cache.get(key);
}

export function getProducts(opts = {}) {
  const { after = null, q = "", collection = "", tags = [], brand = "", sortKey, reverse = false, cache } = opts;
  const first = CONFIG.pageSize;
  const key = JSON.stringify(opts);
  // las búsquedas escritas por el cliente no se guardan en el navegador (son muchas y únicas)
  return cached(key, () => brand ? fromBrand() : q ? fromShopify() : swr("list:" + key, fromShopify, cache));
  async function fromBrand() { // filtrado local sobre el índice del catálogo; "after" es la posición
    const r = await getBrandProducts(brand);
    const start = Number(after) || 0, end = start + first;
    return { title: r.name, nodes: r.nodes.slice(start, end),
      pageInfo: { hasNextPage: end < r.nodes.length, endCursor: String(end) } };
  }
  async function fromShopify() {
    if (tags.length) {
      const query = q ? `(${q}) AND ${tagQuery(tags)}` : tagQuery(tags);
      return (await shopify(Q.SEARCH, { q: query, first, after })).products;
    }
    if (collection) {
      const d = await shopify(Q.COLLECTION_PRODUCTS, { handle: collection, first, after, sortKey, reverse });
      if (!d.collection) return { title: "", nodes: [], pageInfo: {} };
      return { title: d.collection.title, description: d.collection.description || "", ...d.collection.products };
    }
    if (q) return (await shopify(Q.SEARCH, { q, first, after })).products;
    return (await shopify(Q.PRODUCTS, { first, after, sortKey, reverse })).products;
  }
}

export const getProduct = (handle) =>
  cached("p:" + handle, async () => (await shopify(Q.PRODUCT, { handle })).product);

export const getBestSellers = (q = "", first = 3) =>
  cached("bs:" + q + first, () => swr("bs:" + q + first, async () => (await shopify(Q.BEST_SELLERS, { q, first })).products.nodes));

// Portada del inicio (se edita desde inventario.html). Cambios visibles en ~1 minuto. Vacío = usa CONFIG.hero.
export const getHeroProducts = (handle) =>
  cached("hero:" + handle, () => swr("hero:" + handle, async () => (await shopify(Q.HERO, { handle })).collection?.products.nodes || [], { fresh: 60 * 1000 }));

export const getCollections = (first = 12) =>
  cached("c:" + first, () => swr("c:" + first, async () => (await shopify(Q.COLLECTIONS, { first })).collections.nodes));

export const predictiveSearch = (q, limit = 6) =>
  cached("ps:" + q.toLowerCase(), async () => (await shopify(Q.PREDICTIVE, { q, limit })).predictiveSearch);

// Todos los productos de una colección o búsqueda (para filtrar en el navegador). Tope: 1,000.
export function getAllProducts({ q = "", collection = "" } = {}) {
  return cached("all:" + collection + ":" + q, async () => {
    const out = [];
    let after = null, title = "";
    for (let i = 0; i < 4; i++) {
      let page;
      if (collection) {
        const d = await shopify(Q.COLLECTION_PRODUCTS, { handle: collection, first: 250, after, sortKey: "BEST_SELLING", reverse: false });
        if (!d.collection) break;
        title = d.collection.title; page = d.collection.products;
      } else page = (await shopify(Q.SEARCH, { q, first: 250, after })).products;
      out.push(...page.nodes);
      if (!page.pageInfo.hasNextPage) break;
      after = page.pageInfo.endCursor;
    }
    return { title, nodes: out };
  });
}
