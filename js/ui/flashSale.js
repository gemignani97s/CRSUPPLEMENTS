// Ventas relámpago: colección manual de Shopify (CONFIG.flashSale.collection) con productos elegidos a mano.
//  - Burbuja flotante en forma de flama (todas las páginas) que lleva a la sección.
//  - Sección distintiva en el inicio (fondo de brasas, cuenta regresiva opcional).
//  - El explorador ("Compra rápida" y catálogo) usa getFlashHandles() para su filtro.
// Si la colección no existe o está vacía, no aparece nada.
import { $, esc } from "../utils/format.js";
import { t, locale } from "../utils/i18n.js";
import { CONFIG } from "../config.js";
import { getProducts } from "../services/products.js";
import { productCard } from "./productCard.js";

const FS = CONFIG.flashSale || {};

let dataP = null;
/** { title, description, endsAt: Date|null, items: [productos disponibles con foto] } */
export function getFlashSale() {
  if (!FS.collection) return Promise.resolve({ items: [] });
  return dataP ||= getProducts({ collection: FS.collection, sortKey: "MANUAL" })
    .then((r) => ({
      title: r.title || "",
      description: r.description || "",
      items: (r.nodes || []).filter((p) => p.featuredImage && p.availableForSale),
    }))
    .then((d) => ({ ...d, endsAt: endDate(d.description) }))
    .catch(() => ({ items: [] }));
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
          <a class="flash__all" href="catalogo.html?collection=${encodeURIComponent(FS.collection)}">${esc(t("flash.all", { n: d.items.length }))}</a>
        </div>
      </header>
      <div class="rail flash__rail">${d.items.slice(0, 16).map(productCard).join("")}</div>
    </div>`;
  clock($(".flash__clock", root), d.endsAt);
}

function clock(el, end) {
  if (!end) { el.innerHTML = `<span class="flash__limited">${esc(t("flash.limited"))}</span>`; return; }
  const units = ["d", "h", "m", "s"];
  el.innerHTML = `<span class="flash__ends">${esc(t("flash.endsIn"))}</span><span class="flash__digits">${units.map((u) =>
    `<span class="flash__unit"><b data-u="${u}">00</b><small>${esc(t("flash.u." + u))}</small></span>`).join("")}</span>`;
  el.setAttribute("aria-label", t("flash.endsAt", { date: end.toLocaleString(locale, { dateStyle: "medium", timeStyle: "short" }) }));
  const b = Object.fromEntries(units.map((u) => [u, el.querySelector(`[data-u="${u}"]`)]));
  const tick = () => {
    let s = Math.max(0, Math.floor((end - Date.now()) / 1000));
    const v = { d: Math.floor(s / 86400), h: Math.floor(s / 3600) % 24, m: Math.floor(s / 60) % 60, s: s % 60 };
    for (const u of units) { const txt = String(v[u]).padStart(2, "0"); if (b[u].textContent !== txt) b[u].textContent = txt; }
    b.d.parentElement.hidden = !v.d;
    if (s <= 0) { clearInterval(id); el.innerHTML = `<span class="flash__limited">${esc(t("flash.over"))}</span>`; }
  };
  const id = setInterval(tick, 1000);
  tick();
}
