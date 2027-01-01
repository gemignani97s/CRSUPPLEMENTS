// Ventas relámpago: colección manual de Shopify (CONFIG.flashSale.collection) con productos elegidos a mano.
// Cada día se muestran solo 3 (CONFIG.flashSale.perDay), tomados de los más vendidos de la colección
// (los primeros CONFIG.flashSale.pool por ventas). Rotan solos a medianoche de Monterrey y son los mismos para todos.
//  - Burbuja flotante en forma de flama (todas las páginas) que lleva a la sección.
//  - Sección distintiva en el inicio (fondo de brasas, cuenta regresiva opcional).
//  - El explorador ("Compra rápida" y catálogo) usa getFlashHandles() para su filtro.
// Si la colección no existe o está vacía, no aparece nada.
import { $, esc } from "../utils/format.js";
import { t, locale } from "../utils/i18n.js";
import { CONFIG } from "../config.js";
import { getProducts } from "../services/products.js";
import { productCard } from "./productCard.js";
import { shopify } from "../api/client.js";
import { swr } from "../utils/swr.js";
import { setFlashHandles, flashOff, flashPrice } from "../services/flash.js";

export { flashOff, flashPrice }; // para el chat y otras partes: flashOff(handle) → 0.15 o 0

const FS = CONFIG.flashSale || {};

// Todos los productos de la colección (para mostrar el 15% en tarjetas, ficha y chat en toda la tienda).
// off = el 15% está apagado en Shopify (lo marca inventario.html): entonces no se anuncia nada.
const HANDLES = `query($h:String!){ collection(handle:$h){ off: metafield(namespace:"crweb", key:"flash_off"){ value } products(first:250){ nodes{ handle } } } }`;
let handlesP = null;
export function loadFlashHandles() {
  if (!FS.collection) return Promise.resolve(new Set());
  return handlesP ||= swr("flashHandles:" + FS.collection,
    async () => { const c = (await shopify(HANDLES, { h: FS.collection })).collection; return c && c.off?.value !== "true" ? c.products.nodes.map((n) => n.handle) : []; },
    { fresh: 60 * 1000, max: 0 })
    .then((list) => { const s = new Set(list); setFlashHandles(s); return s; })
    .catch(() => new Set());
}

let dataP = null;
/** { title, description, endsAt: Date|null, items: [productos disponibles con foto] } */
export function getFlashSale() {
  if (!FS.collection) return Promise.resolve({ items: [] });
  // Espera también la lista completa, así flashOff() ya responde bien después de await getFlashSale().
  return dataP ||= Promise.all([getProducts({ collection: FS.collection, sortKey: "BEST_SELLING", cache: { fresh: 60 * 1000, max: 0 } }), loadFlashHandles()])
    .then(([r, on]) => ({
      title: r.title || "",
      description: r.description || "",
      items: on.size ? todays((r.nodes || []).filter((p) => p.featuredImage && p.availableForSale && on.has(p.handle))) : [],
    }))
    .then((d) => ({ ...d, endsAt: endDate(d.description), rotates: nextMidnight() }))
    .catch(() => ({ items: [] }));
}

// ---------- Rotación diaria ----------
// Fecha y hora "de pared" en Monterrey, sin importar la zona del cliente.
function mtyParts(date = new Date()) {
  const f = new Intl.DateTimeFormat("en-CA", { timeZone: "America/Monterrey", year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", second: "2-digit", hourCycle: "h23" });
  const o = Object.fromEntries(f.formatToParts(date).map((x) => [x.type, Number(x.value)]));
  return o; // { year, month, day, hour, minute, second }
}
// Siguiente medianoche de Monterrey (cuando cambian los 3 productos).
function nextMidnight() {
  const o = mtyParts();
  const left = ((23 - o.hour) * 3600 + (59 - o.minute) * 60 + (60 - o.second)) * 1000;
  return new Date(Date.now() + left);
}
// Número pseudoaleatorio con semilla (igual para todos los clientes).
function seeded(seed) {
  return () => { seed = (seed + 0x6d2b79f5) | 0; let t = Math.imul(seed ^ (seed >>> 15), 1 | seed); t ^= t + Math.imul(t ^ (t >>> 7), 61 | t); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}
// Los más vendidos se barajan una vez al mes y cada día se toma el siguiente grupo de 3:
// así rotan todos antes de repetirse y nunca se repite el mismo trío dos días seguidos.
function todays(list) {
  const per = FS.perDay || 3;
  const pool = list.slice(0, Math.max(per, FS.pool || 12));
  if (pool.length <= per) return pool;
  const { year, month, day } = mtyParts();
  const rnd = seeded(year * 100 + month);
  for (let i = pool.length - 1; i > 0; i--) { const j = Math.floor(rnd() * (i + 1)); [pool[i], pool[j]] = [pool[j], pool[i]]; }
  const start = ((day - 1) * per) % pool.length;
  return Array.from({ length: per }, (_, k) => pool[(start + k) % pool.length]);
}

/** Set de handles en ventas relámpago (para filtrar). */
export const getFlashHandles = () => getFlashSale().then((d) => new Set(d.items.map((p) => p.handle)));

// Fecha de fin: primero CONFIG.flashSale.endsAt; si no, una fecha escrita en la descripción de la colección
// en Shopify, p. ej. "Termina: 2026-12-24 23:59". Sin fecha (o ya pasada) = "Por tiempo limitado".
function endDate(desc = "") {
  let s = FS.endsAt || "";
  if (!s) {
    const m = desc.match(/(\d{4}-\d{2}-\d{2})(?:[ T](\d{1,2}:\d{2}))?/);
    if (m) s = `${m[1]}T${(m[2] || "23:59").padStart(5, "0")}:00-06:00`; // hora de Monterrey
  }
  const d = s ? new Date(s) : null;
  return d && !isNaN(d) && d > Date.now() ? d : null;
}
// La descripción sin la línea de la fecha (se muestra como subtítulo).
const cleanDesc = (desc = "") => desc.replace(/[^\n.]*\d{4}-\d{2}-\d{2}(?:[ T]\d{1,2}:\d{2})?[^\n.]*\.?/g, "").trim();

export const FLAME_SVG = (id) => `<svg class="flame-svg" viewBox="0 0 64 80" aria-hidden="true" focusable="false">
  <defs>
    <linearGradient id="${id}-o" x1="0" y1="1" x2="0" y2="0"><stop offset="0" stop-color="#e0262b"/><stop offset=".55" stop-color="#ff6a1a"/><stop offset="1" stop-color="#ffb020"/></linearGradient>
    <linearGradient id="${id}-i" x1="0" y1="1" x2="0" y2="0"><stop offset="0" stop-color="#ffd23f"/><stop offset="1" stop-color="#fff3b0"/></linearGradient>
  </defs>
  <path class="flame-svg__outer" fill="url(#${id}-o)" d="M32 2c4 13 20 22 22 42 2 19-9 34-22 34S8 64 10 47c1-10 7-16 11-22 1 8 4 12 8 14-2-12-1-25 3-37Z"/>
  <path class="flame-svg__inner" fill="url(#${id}-i)" d="M32 34c3 7 12 12 12 24 0 9-5 15-12 15s-12-6-12-14c0-6 3-9 6-13 1 4 2 6 4 7-1-6 0-13 2-19Z"/>
  <path class="flame-svg__bolt" fill="#b3161b" d="M35 44 25 60h7l-3 12 11-17h-7l2-11Z"/>
</svg>`;

// ---------- Burbuja flotante ----------
export async function mountFlashBubble() {
  const page = document.body.dataset.page;
  if (page === "account") return;
  const d = await getFlashSale();
  if (!d.items.length) return;
  const onHome = page === "home";
  const label = t("flash.title");
  document.body.insertAdjacentHTML("beforeend", `
    <a class="flash-fab" href="${onHome ? "#ventas-relampago" : "/#ventas-relampago"}" aria-label="${esc(t("flash.fab", { n: d.items.length }))}">
      <span class="flash-fab__label">${esc(label)}</span>
      <span class="flash-fab__flame">${FLAME_SVG("ff")}<span class="flash-fab__n" aria-hidden="true">${d.items.length}</span></span>
    </a>`);
  const fab = document.body.lastElementChild;
  // Se encoge a solo la flama al bajar; se abre al subir o con el cursor (igual que el de Recompensas).
  let lastY = scrollY, q = false;
  addEventListener("scroll", () => {
    if (q) return; q = true;
    requestAnimationFrame(() => {
      q = false;
      const y = scrollY;
      if (Math.abs(y - lastY) > 8) { fab.classList.toggle("is-mini", y > 240 && y > lastY); lastY = y; }
    });
  }, { passive: true });
  // En el inicio la burbuja se oculta mientras la sección está a la vista.
  // En celular también mientras se ve la portada (si no, tapa al Best Seller).
  if (onHome && "IntersectionObserver" in window) {
    const mobile = matchMedia("(max-width: 699px)");
    const seen = new Map();
    const update = () => fab.classList.toggle("is-away", !!seen.get("sec") || (mobile.matches && !!seen.get("hero")));
    const watch = (el, k, threshold) => el && new IntersectionObserver(([e]) => { seen.set(k, e.isIntersecting); update(); }, { threshold }).observe(el);
    watch($("#ventas-relampago"), "sec", .25);
    watch($(".hero"), "hero", .05);
    mobile.addEventListener?.("change", update);
  }
}

// ---------- Sección del inicio ----------
export async function mountFlashSection(root) {
  if (!root) return;
  const d = await getFlashSale();
  if (!d.items.length) { root.remove(); return; }
  const desc = cleanDesc(d.description);
  root.hidden = false;
  root.innerHTML = `
    <div class="flash__fx" aria-hidden="true">${"<i></i>".repeat(14)}</div>
    <div class="flash__inner container">
      <header class="flash__head">
        <div class="flash__titles">
          <p class="flash__eyebrow"><span class="flash__live" aria-hidden="true"></span>${esc(t("flash.eyebrow"))}</p>
          <h2 id="flash-title" class="flash__title"><span class="flash__icon">${FLAME_SVG("fs")}</span><span>${esc(t("flash.title"))}</span></h2>
          <p class="flash__lead">${esc(desc || t("flash.lead"))}</p>
        </div>
        <div class="flash__side">
          <div class="flash__clock" role="timer" aria-live="off"></div>
        </div>
      </header>
      <div class="flash__grid">${d.items.map(productCard).join("")}</div>
    </div>`;
  // Con fecha de fin (CONFIG o descripción) cuenta hacia ella; si no, hacia el cambio de productos de medianoche.
  clock($(".flash__clock", root), d.endsAt || d.rotates, !d.endsAt);
}

function clock(el, end, daily = false) {
  if (!end) { el.innerHTML = `<span class="flash__limited">${esc(t("flash.limited"))}</span>`; return; }
  const units = ["d", "h", "m", "s"];
  el.innerHTML = `<span class="flash__ends">${esc(t(daily ? "flash.nextIn" : "flash.endsIn"))}</span><span class="flash__digits">${units.map((u) =>
    `<span class="flash__unit"><b data-u="${u}">00</b><small>${esc(t("flash.u." + u))}</small></span>`).join("")}</span>`;
  el.setAttribute("aria-label", t("flash.endsAt", { date: end.toLocaleString(locale, { dateStyle: "medium", timeStyle: "short" }) }));
  const b = Object.fromEntries(units.map((u) => [u, el.querySelector(`[data-u="${u}"]`)]));
  const tick = () => {
    let s = Math.max(0, Math.floor((end - Date.now()) / 1000));
    const v = { d: Math.floor(s / 86400), h: Math.floor(s / 3600) % 24, m: Math.floor(s / 60) % 60, s: s % 60 };
    for (const u of units) { const txt = String(v[u]).padStart(2, "0"); if (b[u].textContent !== txt) b[u].textContent = txt; }
    b.d.parentElement.hidden = !v.d;
    if (s <= 0) { clearInterval(id); el.innerHTML = `<span class="flash__limited">${esc(t(daily ? "flash.refresh" : "flash.over"))}</span>`; }
  };
  const id = setInterval(tick, 1000);
  tick();
}
