import { CONFIG } from "../config.js";
import { store } from "./storage.js";
import es from "./es.js";
import en from "./en.js";

const DICTS = { es, en };
const pick = (list, code, fallback) =>
  list.find((x) => x.code === code) ?? list.find((x) => x.code === fallback) ?? list[0];

// Solo valores de la lista blanca de CONFIG llegan a las consultas GraphQL.
const L = pick(CONFIG.languages, store.get("lang"), CONFIG.defaultLanguage);
const C = pick(CONFIG.countries, CONFIG.currencySelector ? store.get("country") : null, CONFIG.defaultCountry);

export const languages = CONFIG.languages;
export const countries = CONFIG.countries;
export const lang = L.code;
export const locale = L.locale;
export const apiLanguage = L.api;
export const country = C.code;
export const currency = C.currency;

// Cambiar idioma/moneda recarga la página: conserva la URL (filtros, búsqueda) y el carrito (cartId guardado).
export function setLanguage(code) {
  if (code === lang || !DICTS[code]) return;
  store.set("lang", code); location.reload();
}
export function setCountry(code) {
  if (code === country || !countries.some((c) => c.code === code)) return;
  store.set("country", code); location.reload();
}

export function t(key, vars = {}) {
  const s = DICTS[lang]?.[key] ?? DICTS.es[key];
  if (s == null) { console.warn(`[i18n] falta la clave: ${key}`); return key; }
  const all = { brand: CONFIG.brand, year: new Date().getFullYear(), ...vars };
  return s.replace(/\{(\w+)\}/g, (m, k) => (k in all ? all[k] : m));
}

// <el data-i18n="clave"> y <el data-i18n-attr="atributo:clave;otro:clave">
export function applyI18n(root = document) {
  document.documentElement.lang = lang;
  root.querySelectorAll("[data-i18n]").forEach((el) => (el.textContent = t(el.dataset.i18n)));
  root.querySelectorAll("[data-i18n-attr]").forEach((el) =>
    el.dataset.i18nAttr.split(";").forEach((pair) => {
      const [attr, key] = pair.split(":").map((s) => s.trim());
      if (attr && key) el.setAttribute(attr, t(key));
    }));
}
