// Ajustes de categorías y tallas sobre los datos de Shopify (ver CONFIG.genderFix y CONFIG.sizeOrder).
import { CONFIG } from "../config.js";

const G = CONFIG.genderFix || {};
const ACC = G.accessoryTag || "Accesorios";
const H = "Hombres", M = "Mujeres";
const keepW = new Set(G.keepWomen || []), keepM = new Set(G.keepMen || []), notAcc = new Set(G.notAccessory || []);
const fixed = new WeakSet();

// Deja las etiquetas Hombres/Mujeres/Accesorios como deben verse en la tienda. Se puede llamar varias veces.
export function fixCategories(p) {
  if (!p || fixed.has(p)) return p;
  fixed.add(p);
  const t = new Set(p.tags || []);
  if (notAcc.has(p.handle)) t.delete(ACC);
  const title = (p.title || "").trim();
  if (t.has(ACC)) {
    t.delete(H); t.delete(M);
    if (keepW.has(p.handle)) t.add(M);
    if (keepM.has(p.handle)) t.add(H);
  } else if (G.force?.[p.handle]) {
    const f = G.force[p.handle];
    t.delete(H); t.delete(M);
    if (f === "Unisex") { t.add(H); t.add(M); } else t.add(f);
  } else if (/^W\s?\d{2,5}\b/i.test(title)) { // YoungLA mujer
    t.delete(H); if (t.has("Ropa Deportiva") || t.has(M)) t.add(M);
  } else if (/^\d{3,5}\s*-/.test(title) && (t.has(M) || t.has(H) || t.has("Ropa Deportiva"))) { // YoungLA hombre
    t.delete(M); t.add(H);
  }
  p.tags = [...t];
  return p;
}

// "M / Mediana" → ["M"], "XXL / x2 Extra Grande" → ["2XL"], "S/M" → ["S","M"], "UN / Unitalla" → ["Unitalla"]
const ALIAS = { XXL: "2XL", XXXL: "3XL", XG: "XL", UN: "Unitalla", UNITALLA: "Unitalla", U: "Unitalla" };
const one = (c) => { c = c.trim().toUpperCase().replace(/\s+/g, ""); return ALIAS[c] || c; };
export function normSize(v = "") {
  const s = String(v).trim();
  const m = s.match(/^([A-Za-z0-9]+)\s*\/\s*(.+)$/);
  if (m && m[2].trim().length > 3) return [one(m[1])]; // código / descripción
  if (m) return [one(m[1]), one(m[2])];              // S/M, L/XL
  return s ? [one(s)] : [];
}

const sizeMemo = new WeakMap();
const SIZE_OPT = /^(talla|size)$/i;
export function sizesOf(p) {
  let out = sizeMemo.get(p);
  if (!out) {
    const o = (p.options || []).find((x) => SIZE_OPT.test((x.name || "").trim()));
    const vals = o ? (o.optionValues || []).map((v) => v.name) : [];
    out = new Set(vals.flatMap(normSize));
    sizeMemo.set(p, out);
  }
  return out;
}

const ORDER = (CONFIG.sizeOrder || []).map((x) => x.toUpperCase());
export function sortSizes(list) {
  const rank = (s) => { const i = ORDER.indexOf(s.toUpperCase()); return i < 0 ? 999 : i; };
  return [...list].sort((a, b) => rank(a) - rank(b) || a.localeCompare(b, "es", { numeric: true }));
}
