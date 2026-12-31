// Caché persistente del catálogo (localStorage), estilo "stale-while-revalidate":
//  - menos de 20 min: se usa tal cual, sin pedir nada a Shopify;
//  - menos de 24 h: se muestra al instante y se actualiza en segundo plano para la próxima vez;
//  - más viejo o sin caché: se pide a Shopify y se espera.
// Precios y existencias se vuelven a validar en el carrito y el checkout, así que nunca se cobra un dato viejo.
import { lang, country } from "./i18n.js";

const FRESH = 20 * 60 * 1000;
const MAX = 24 * 60 * 60 * 1000;
const PFX = `swr:v1:${lang}:${country}:`;

function read(k) {
  try { return JSON.parse(localStorage.getItem(PFX + k)); } catch { return null; }
}
function prune() { // borra entradas viejas (o todas las del caché si sigue lleno)
  try {
    Object.keys(localStorage).filter((k) => k.startsWith("swr:")).forEach((k) => {
      const at = JSON.parse(localStorage.getItem(k))?.at || 0;
      if (Date.now() - at > MAX || !k.startsWith(PFX)) localStorage.removeItem(k);
    });
  } catch { /* sin almacenamiento */ }
}
function write(k, data) {
  const v = JSON.stringify({ at: Date.now(), data });
  try { localStorage.setItem(PFX + k, v); } catch {
    prune();
    try { localStorage.setItem(PFX + k, v); } catch { /* lleno: se ignora */ }
  }
}

const inflight = new Map();
// opts.fresh / opts.max (ms) cambian esos tiempos para listas que deben verse al momento (p. ej. Ventas relámpago).
export function swr(key, fn, { fresh = FRESH, max = MAX } = {}) {
  const hit = read(key);
  const age = hit ? Date.now() - hit.at : Infinity;
  const refresh = () => {
    if (!inflight.has(key)) {
      const p = fn().then((d) => { write(key, d); return d; }).finally(() => inflight.delete(key));
      inflight.set(key, p);
    }
    return inflight.get(key);
  };
  if (age < fresh) return Promise.resolve(hit.data);
  if (age < max) { refresh().catch(() => {}); return Promise.resolve(hit.data); }
  return refresh();
}
