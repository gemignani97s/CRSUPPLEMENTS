// Marcas: se leen del campo "Proveedor" (vendor) de Shopify. Si un producto no lo tiene
// (dice "Mi tienda"), la marca se deduce del título con la lista CONFIG.brands.
import { shopify } from "../api/client.js";
import * as Q from "../api/queries.js";
import { CONFIG } from "../config.js";
import { lang, country } from "../utils/i18n.js";

const norm = (s = "") => s.toLowerCase().normalize("NFD").replace(/[̀-ͯ]/g, "").replace(/[^a-z0-9]+/g, "");
const escRe = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
const GENERIC = new Set((CONFIG.genericVendors || []).map(norm));

const BRANDS = (CONFIG.brands || []).map((b) => {
  const names = [b.name, ...(b.aliases || [])];
  return {
    ...b,
    keys: new Set(names.map(norm)),
    // strict: solo al inicio del título y respetando mayúsculas (RAW, NOW, GAT...). Si no, en cualquier parte.
    re: new RegExp(b.strict ? `^(${names.map(escRe).join("|")})\\b` : `(^|[^\\p{L}\\p{N}])(${names.map(escRe).join("|")})(?=$|[^\\p{L}\\p{N}])`, b.strict ? "u" : "iu"),
  };
});
const byKey = (s) => BRANDS.find((b) => b.keys.has(norm(s)));

export const brandSlug = (name) => norm(name);
export const findBrand = (slugOrName) => BRANDS.find((b) => norm(b.name) === norm(slugOrName));
export const featuredBrands = () => BRANDS.filter((b) => b.featured);
export const allConfiguredBrands = () => BRANDS;

const memo = new Map();
export function brandOf(p) {
  if (memo.has(p.id)) return memo.get(p.id);
  let out = null;
  if (p.vendor && !GENERIC.has(norm(p.vendor))) out = byKey(p.vendor)?.name ?? p.vendor.trim();
  else {
    const title = (p.title || "").trim();
    const suffix = title.match(/\s[-–]\s*([^-–]+)$/)?.[1];
    out = (suffix && byKey(suffix)?.name)
      || (CONFIG.numberedTitlesBrand && /^W?\d{2,5}(\b|-)/.test(title) && CONFIG.numberedTitlesBrand)
      || BRANDS.find((b) => b.re.test(title))?.name
      || null;
  }
  memo.set(p.id, out);
  return out;
}

// Índice de todo el catálogo (solo datos de tarjeta). Se guarda 20 min en la pestaña para no repetir.
const TTL = 20 * 60 * 1000;
const KEY = `catalogIndex:v2:${lang}:${country}`;
let indexPromise = null;
export function getCatalogIndex() {
  if (indexPromise) return indexPromise;
  try {
    const hit = JSON.parse(sessionStorage.getItem(KEY) || "null");
    if (hit && Date.now() - hit.at < TTL) return (indexPromise = Promise.resolve(hit.nodes));
  } catch { /* sin almacenamiento */ }
  indexPromise = (async () => {
    const nodes = [];
    let after = null;
    for (let i = 0; i < 20; i++) { // tope de seguridad: 5,000 productos
      const d = await shopify(Q.PRODUCTS, { first: 250, after, sortKey: "BEST_SELLING", reverse: false });
      nodes.push(...d.products.nodes);
      if (!d.products.pageInfo.hasNextPage) break;
      after = d.products.pageInfo.endCursor;
    }
    try { sessionStorage.setItem(KEY, JSON.stringify({ at: Date.now(), nodes })); } catch { /* lleno: se ignora */ }
    return nodes;
  })();
  indexPromise.catch(() => { indexPromise = null; });
  return indexPromise;
}

// [{ name, slug, count, group, image }] ordenado por nombre.
export async function getBrandList() {
  const nodes = await getCatalogIndex();
  const map = new Map();
  for (const p of nodes) {
    const name = brandOf(p);
    if (!name) continue;
    const e = map.get(name) || { name, slug: brandSlug(name), count: 0, group: findBrand(name)?.group || "other", image: null, logo: findBrand(name)?.logo || null };
    e.count++;
    if (!e.image && p.featuredImage) e.image = p.featuredImage.url;
    map.set(name, e);
  }
  return [...map.values()].sort((a, b) => a.name.localeCompare(b.name, "es", { sensitivity: "base" }));
}

export async function getBrandProducts(slug) {
  const nodes = await getCatalogIndex();
  const list = nodes.filter((p) => { const b = brandOf(p); return b && brandSlug(b) === slug; });
  const name = list[0] ? brandOf(list[0]) : (findBrand(slug)?.name ?? slug);
  return { name, nodes: list };
}
