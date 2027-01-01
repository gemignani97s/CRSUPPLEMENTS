// Elige las frases del chat. Los textos están en texts.es.js y texts.en.js.
// Cada texto puede tener varias versiones: se usan todas antes de repetir una, y se evita empezar igual que los últimos mensajes.
import { lang } from "../utils/i18n.js";
const D = (await (lang === "en" ? import("./texts.en.js") : import("./texts.es.js"))).default;

let mem = { u: {}, o: [] }; // u: versiones ya usadas por texto · o: con qué palabra empezaron los últimos mensajes
/** Guarda la memoria de frases junto con la plática, para que no se repitan al cambiar de página. */
export const remember = (S) => { mem = S.v ||= { u: {}, o: [] }; };
const first = (s) => (s.toLowerCase().match(/[\p{L}\d]+/u) || [""])[0];

function one(k) {
  const s = D[k] ?? k;
  if (!Array.isArray(s)) return s;
  let used = mem.u[k] ||= [];
  if (used.length >= s.length) used = mem.u[k] = used.slice(-1);
  const free = s.map((_, i) => i).filter((i) => !used.includes(i));
  const fresh = free.filter((i) => !mem.o.includes(first(s[i])));
  const pool = fresh.length ? fresh : free, i = pool[Math.floor(Math.random() * pool.length)];
  used.push(i);
  mem.o = [...mem.o, first(s[i])].slice(-4);
  return s[i];
}
// En español, "y Iso" → "e Iso" y "o Origin" → "u Origin"; y un nombre cortado con "…" no lleva otro punto.
const polish = (s) => (lang === "en" ? s : s.replace(/ y (\**)(?=[Ii](?![aeou]))/g, " e $1").replace(/ o (\**)(?=[Oo])/g, " u $1")).replace(/…(\**)\./g, "…$1");
export const tx = (k, v = {}) => polish(String(one(k)).replace(/\{(\w+)\}/g, (m, x) => (x in v ? v[x] : m)));
