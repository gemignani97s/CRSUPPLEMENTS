// Botón flotante del chat de ventas. Es lo único que carga con la página (y cuando ya terminó de cargar):
// el chat completo (js/chat/) y su CSS se piden hasta que el cliente lo abre o acerca el cursor.
import { CONFIG } from "../config.js";
import { esc } from "../utils/format.js";
import { t } from "../utils/i18n.js";

const C = CONFIG.chat || {};
const css = () => new Promise((ok) => {
  const l = Object.assign(document.createElement("link"), { rel: "stylesheet", href: "/css/chat.css" });
  l.onload = l.onerror = ok; document.head.append(l);
});
const sess = (k, v) => { try { return v ? sessionStorage.setItem(k, v) : sessionStorage.getItem(k); } catch { return "1"; } };

export function initChat() {
  if (!C.enabled || document.body.dataset.page === "account") return;
  const start = () => ("requestIdleCallback" in window ? requestIdleCallback(mount, { timeout: 4000 }) : setTimeout(mount, 1500));
  if (document.readyState === "complete") start(); else addEventListener("load", start, { once: true });
}

async function mount() {
  await css();
  document.body.insertAdjacentHTML("beforeend", `<div class="chat-fab"><button type="button" class="chat-fab__b" aria-haspopup="dialog" aria-label="${esc(t("chat.open", { name: C.name }))}">
    <svg width="28" height="28" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M20 4H4a1.5 1.5 0 0 0-1.5 1.5v10A1.5 1.5 0 0 0 4 17h3v3.5L11.5 17H20a1.5 1.5 0 0 0 1.5-1.5v-10A1.5 1.5 0 0 0 20 4Z"/><path d="M9.5 10.5h5M8 8.200v4.600M16 8.200v4.600"/></svg></button></div>`);
  const box = document.body.lastElementChild, btn = box.firstElementChild;
  let mod = null;
  const get = () => (mod ||= import("../chat/chat.js").catch((e) => { mod = null; throw e; }));
  const open = () => { box.querySelector(".chat-tip")?.remove(); sess("crs.chatTip", "1"); btn.classList.add("is-busy");
    get().then((m) => m.toggle(btn)).catch((e) => console.warn("chat:", e)).finally(() => btn.classList.remove("is-busy")); };
  btn.addEventListener("click", open);
  btn.addEventListener("pointerenter", () => get().catch(() => {}), { once: true });
  // Invitación: una sola vez por visita y nunca encima del anuncio de bienvenida o del carrito.
  if (sess("crs.chatTip")) return;
  setTimeout(function tip() {
    if (sess("crs.chatTip")) return;
    if (document.querySelector("dialog[open]") || document.body.classList.contains("cart-open")) return setTimeout(tip, 5000);
    sess("crs.chatTip", "1");
    box.insertAdjacentHTML("afterbegin", `<div class="chat-tip"><button type="button" class="chat-tip__t">${esc(t("chat.tip"))}</button><button type="button" class="chat-tip__x" aria-label="${esc(t("chat.tipClose"))}">✕</button></div>`);
    const el = box.firstElementChild;
    el.addEventListener("click", (e) => (e.target.closest(".chat-tip__x") ? el.remove() : open()));
    setTimeout(() => el.remove(), 12000);
  }, C.tipMs ?? 9000);
}
