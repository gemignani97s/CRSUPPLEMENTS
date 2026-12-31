// Catálogo para el chat: clasifica productos, busca y consulta existencias reales en Shopify.
import { shopify } from "../api/client.js";
import { country, apiLanguage } from "../utils/i18n.js";
import { getCatalogIndex, brandOf } from "../services/brands.js";
import { fixCategories, normSize, sizesOf } from "../services/categories.js";
import { getCurrentCart } from "../services/cart.js";

export const norm = (s = "") => String(s).toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/[^a-z0-9]+/g, " ").trim();
export const UPPER = ["tee", "comp", "tank", "hood", "top", "jersey"], LOWER = ["jog", "short", "leg"];
export const WEAR = [...UPPER, ...LOWER, "acc", "wear"];

const kinds = new WeakMap();
export function kindOf(p) {
  let k = kinds.get(p);
  if (!k) { fixCategories(p); kinds.set(p, k = classify(p)); }
  return k;
}
function classify(p) {
  const T = new Set(p.tags || []), s = norm(p.title);
  const has = (re) => re.test(s);
  if (has(/\b(shaker|water bottle|straw bottle|jug)\b/)) return "shaker";
  const supp = T.has("Suplementos") || has(/pre workout|whey|creatin/);
  if (supp) {
    if (has(/kids|children|women s 50/)) return "special"; // solo si lo piden por nombre
    if (has(/energy drink/)) return "drink";
    if (has(/barebells|\bbar\b|premier protein/)) return has(/premier/) ? "drink" : "snack";
    if (has(/carnitin|evoburn|inferno/)) return "burn";
    if (has(/rice cereal|glycoject/)) return "carb";
    if (T.has("Creatinas") || has(/creatin/)) return "creatine";
    if (T.has("Proteínas") || has(/whey/)) return "protein";
    if (T.has("Pre Entrenadores") || has(/pre workout|jack3d|mother bucker|evp|animal fury/)) return "pre";
    if (has(/bcaa|eaas|glutamin|xtend/)) return "amino";
    if (has(/omega|colageno|collagen/)) return "omega";
    if (has(/vitamin|\bd3\b|c 1000|\be 400\b|zinc|magnesio|animal pak|evogreens/)) return "vit";
    return "special";
  }
  if (T.has("Accesorios") || has(/pendant|necklace|socks|boxer|briefs/)) return "acc";
  if (T.has("Hoodie") || has(/hoodie|hoodies/)) return "hood";
  if (T.has("Compression Tees") || has(/compression (tee|zip|long)/)) return "comp";
  if (T.has("Tanks & Cut-Offs") || has(/stringer|\btank\b/)) return "tank";
  if (T.has("Tops")) return "top";
  if (T.has("Jerseys")) return "jersey";
  if (T.has("Oversized Tees") || has(/\b(tee|tees|t shirt|longsleeves?)\b/)) return "tee";
  if (has(/bodysuit|romper|all in one|dress/)) return "wear";
  if (T.has("Leggings")) return "leg";
  if (T.has("Joggers") || has(/jogger|sweats/)) return "jog";
  if (T.has("Shorts de Hombre") || T.has("Shorts de Dama")) return "short";
  return "wear";
}
export const isIso = (p) => /\biso|isolate|itholate/i.test(p.title);
export const priceOf = (p) => Number(p.priceRange.minVariantPrice.amount);
const wasOf = (p) => Number(p.compareAtPriceRange?.minVariantPrice?.amount || 0);
const onSale = (p) => wasOf(p) > priceOf(p) || (p.tags || []).includes("SALE - Venta Final");

let docs = null; // texto normalizado de cada producto para buscar
async function index() {
  const list = await getCatalogIndex();
  if (docs?.list !== list) docs = { list, by: new Map(list.map((p) => [p.handle, p])), txt: new Map() };
  return docs;
}
export const byHandle = async (h) => (await index()).by.get(h) || null;

const STOP = new Set(("de del la el los las un una unos unas y o a en con sin para por que me mi te tu se lo le al es son hay tienen tienes tiene busco buscar quiero quisiera necesito dame ver muestra muestrame ensename algo alguna alguno favor porfa hola cuanto cuesta cuestan vale precio precios costo comprar compro cual cuales esta este esto tambien mas menos "
  + "the an of for with and or is are do you have i want need looking show me some any please how much price buy hi hello pesos mxn talla size hombre mujer men women").split(" "));
const near = (a, b) => { // ¿difieren en una letra?
  if (Math.abs(a.length - b.length) > 1) return false;
  let i = 0, j = 0, d = 0;
  while (i < a.length && j < b.length) {
    if (a[i] === b[j]) { i++; j++; continue; }
    if (++d > 1) return false;
    if (a.length > b.length) i++; else if (b.length > a.length) j++; else { i++; j++; }
  }
  return d + (a.length - i) + (b.length - j) <= 1;
};
export const words = (text) => norm(text).split(" ").filter((w) => w.length > 1 && !STOP.has(w));

function score(p, ws) {
  let d = docs.txt.get(p.handle);
  if (!d) {
    const opt = (p.options || []).flatMap((o) => (o.optionValues || []).map((v) => v.name)).join(" ");
    d = { t: norm(`${p.title} ${brandOf(p) || ""}`).split(" "), x: norm(`${(p.tags || []).join(" ")} ${opt}`).split(" ") };
    docs.txt.set(p.handle, d);
  }
  let s = 0;
  for (const w of ws) {
    const w1 = w.length > 4 ? w.replace(/e?s$/, "") : w;
    if (d.t.includes(w)) s += 3;
    else if (w1.length > 2 && d.t.some((t) => t.startsWith(w1))) s += 2.5;
    else if (w.length > 4 && d.t.some((t) => t.length > 3 && near(t, w))) s += 2;
    else if (d.x.some((t) => t === w || (w1.length > 3 && t.startsWith(w1)))) s += 1;
  }
  return s;
}

/** Productos que cumplen q = { kinds, g, max, size, iso, brand, sale, only:[handles], ws } en orden de más vendidos. */
export async function find(q) {
  const { list } = await index();
  let out = list.filter((p) => {
    if (!p.availableForSale || !p.featuredImage) return false;
    const k = kindOf(p), T = p.tags || [];
    if (q.only && !q.only.includes(p.handle)) return false;
    if (q.kinds && !q.kinds.includes(k)) return false;
    if (q.d === "wear" && !WEAR.includes(k)) return false;
    if (q.d === "supp" && WEAR.includes(k)) return false;
    if (q.g && WEAR.includes(k)) {
      const other = q.g === "Mujeres" ? "Hombres" : "Mujeres";
      if (!T.includes(q.g) && (k !== "acc" || T.includes(other))) return false;
    }
    if (q.size && WEAR.includes(k) && k !== "acc") { const s = sizesOf(p); if (!s.has(q.size) && !s.has("Unitalla")) return false; }
    if (q.max && priceOf(p) > q.max) return false;
    if (q.iso != null && k === "protein" && isIso(p) !== q.iso) return false;
    if (q.brand && brandOf(p) !== q.brand) return false;
    if (q.sale && !onSale(p)) return false;
    return true;
  });
  if (q.ws?.length) {
    const sc = new Map(out.map((p) => [p, score(p, q.ws)]));
    const top = Math.max(0, ...sc.values());
    // Sin categoría, las palabras deciden qué sale; con categoría solo ordenan.
    if (!q.kinds && !q.brand && !q.only) out = top >= 2 ? out.filter((p) => sc.get(p) >= Math.max(2, top * 0.7)) : [];
    out.sort((a, b) => sc.get(b) - sc.get(a));
  }
  return out;
}

/** Tallas con producto disponible para q (orden de la tienda lo pone quien llama). */
export async function sizesFor(q) {
  const s = new Set();
  (await find({ ...q, size: null })).forEach((p) => sizesOf(p).forEach((x) => s.add(x)));
  s.delete("Unitalla");
  return s;
}

const LIVE = `query($ids:[ID!]!) @inContext(country: ${country}, language: ${apiLanguage}) { nodes(ids:$ids) { ... on Product {
  id handle title options { name values }
  variants(first:100) { nodes { id title availableForSale quantityAvailable selectedOptions { name value }
    price { amount } compareAtPrice { amount } image { url(transform:{maxWidth:300}) } } } } } }`;

/** Existencias al momento (no usa la caché): [{ p, vs:[variantes disponibles que cumplen talla y presupuesto] }] */
export async function live(list, q = {}) {
  if (!list.length) return [];
  const d = await shopify(LIVE, { ids: list.map((p) => p.id) });
  return list.map((p) => {
    const n = d.nodes.find((x) => x?.id === p.id);
    const vs = (n?.variants.nodes || []).filter((v) => v.availableForSale && left(v) > 0
      && (!q.max || Number(v.price.amount) <= q.max) && (!q.size || !WEAR.includes(kindOf(p)) || fitsSize(v, q.size)));
    return { p, options: n?.options || [], vs };
  }).filter((x) => x.vs.length);
}
export const isSizeOpt = (name) => /^(talla|size)$/i.test(name.trim());
export const fitsSize = (v, size) => {
  const o = v.selectedOptions.find((x) => isSizeOpt(x.name));
  if (!o) return true;
  const s = normSize(o.value);
  return s.includes(size) || s.includes("Unitalla");
};
/** Piezas que aún se pueden agregar de una variante (descuenta lo que ya está en el carrito). */
export function left(v) {
  if (v.quantityAvailable == null || v.quantityAvailable <= 0) return v.availableForSale ? 5 : 0; // sin seguimiento de inventario
  const mine = (getCurrentCart()?.lines.nodes || []).filter((l) => l.merchandise.id === v.id).reduce((n, l) => n + l.quantity, 0);
  return Math.max(0, v.quantityAvailable - mine);
}
