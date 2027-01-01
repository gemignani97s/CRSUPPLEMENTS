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
  const label = t("chat.label");
  document.body.insertAdjacentHTML("beforeend", `<div class="chat-fab"><button type="button" class="chat-fab__b" aria-haspopup="dialog" aria-label="${esc(`${label} ${t("chat.open", { name: C.name })}`)}">
    <svg width="26" height="26" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M20 4H4a1.5 1.5 0 0 0-1.5 1.5v10A1.5 1.5 0 0 0 4 17h3v3.5L11.5 17H20a1.5 1.5 0 0 0 1.5-1.5v-10A1.5 1.5 0 0 0 20 4Z"/><path d="M8 10.5h.01M12 10.5h.01M16 10.5h.01" stroke-width="2.6"/></svg><span class="chat-fab__l">${esc(label)}</span></button></div>`);
  const box = document.body.lastElementChild, btn = box.firstElementChild;
  let mod = null;
  const get = () => (mod ||= import("../chat/chat.js").catch((e) => { mod = null; throw e; }));
  const open = (pick) => { hide(); sess("crs.chatTip", "off"); btn.classList.add("is-busy");
    get().then((m) => (pick ? m.open(btn, pick) : m.toggle(btn))).catch((e) => console.warn("chat:", e)).finally(() => btn.classList.remove("is-busy")); };
  const hide = () => box.querySelector(".chat-tip")?.remove();
  btn.addEventListener("click", () => open());
  box.addEventListener("pointerenter", () => get().catch(() => {}), { once: true });

  // Mensaje flotante. En computadora: ventanita con botones que se queda hasta que la cierran.
  // En celular: una línea que se quita sola. Si la cierran o abren el chat, no vuelve a salir en la visita.
  const seen = sess("crs.chatTip");
  const small = matchMedia("(max-width: 699px)").matches;
  if (seen === "off" || Number(seen) >= (small ? 2 : 4)) return;
  setTimeout(function tip() {
    if (sess("crs.chatTip") === "off") return;
    // Nunca encima del anuncio de bienvenida, del carrito o de otra ventana.
    if (document.hidden || document.querySelector("dialog[open]") || document.body.classList.contains("cart-open")) return setTimeout(tip, 1200);
    sess("crs.chatTip", String(Number(seen || 0) + 1));
    const product = document.body.dataset.page === "product";
    const picks = [["supp", ["new", { d: "supp" }]], ["wear", ["new", { d: "wear" }]], ["ask", ["faqs"]]];
    const text = product ? t("chat.tipProduct") : small ? t("chat.tipShort") : t("chat.tip", { name: C.name });
    box.insertAdjacentHTML("afterbegin", `<div class="chat-tip"><button type="button" class="chat-tip__t">${small ? "" : `<b>${esc(C.name)}</b>`}<span>${esc(text)}</span></button><button type="button" class="chat-tip__x" aria-label="${esc(t("chat.tipClose"))}">✕</button>${small || product ? "" : `<div class="chat-tip__o">${picks.map(([k], i) => `<button type="button" data-i="${i}">${esc(t(`chat.${k}`))}</button>`).join("")}</div>`}</div>`);
    const el = box.firstElementChild;
    el.addEventListener("click", (e) => {
      const b = e.target.closest("button"); if (!b) return;
      if (b.matches(".chat-tip__x")) { hide(); sess("crs.chatTip", "off"); return btn.focus({ preventScroll: true }); }
      open(b.dataset.i ? [picks[b.dataset.i][1], b.textContent] : null);
    });
    if (small) setTimeout(() => el.remove(), 8000);
  }, C.tipMs ?? 2500);
}
