import { shopify } from "../api/client.js";
import * as Q from "../api/queries.js";
import { CONFIG } from "../config.js";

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
  const { after = null, q = "", collection = "", sortKey, reverse = false } = opts;
  const first = CONFIG.pageSize;
  return cached(JSON.stringify(opts), async () => {
    if (collection) {
      const d = await shopify(Q.COLLECTION_PRODUCTS, { handle: collection, first, after, sortKey, reverse });
      if (!d.collection) return { title: "", nodes: [], pageInfo: {} };
      return { title: d.collection.title, ...d.collection.products };
    }
    if (q) return (await shopify(Q.SEARCH, { q, first, after })).products;
    return (await shopify(Q.PRODUCTS, { first, after, sortKey, reverse })).products;
  });
}

export const getProduct = (handle) =>
  cached("p:" + handle, async () => (await shopify(Q.PRODUCT, { handle })).product);

export const getCollections = (first = 12) =>
  cached("c:" + first, async () => (await shopify(Q.COLLECTIONS, { first })).collections.nodes);
