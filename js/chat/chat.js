// Ventana del chat de ventas. Se descarga hasta que el cliente la abre (ver js/ui/chatLauncher.js).
// La plática se guarda en sessionStorage: sigue al cambiar de página o recargar, y se borra al cerrar la pestaña.
import { CONFIG } from "../config.js";
import { $, esc } from "../utils/format.js";
import { tx } from "./texts.js";
import { createBrain } from "./brain.js";
import { lang } from "../utils/i18n.js";

const KEY = `crs.chat2.${lang}`, MAX = 60;
const NAME = CONFIG.chat?.name || "CRbot";
const load = () => { try { const s = JSON.parse(sessionStorage.getItem(KEY)); return Array.isArray(s?.log) ? s : null; } catch { return null; } };
let S = load() || { log: [], x: null };
const save = () => { try { S.log = S.log.slice(-MAX); sessionStorage.setItem(KEY, JSON.stringify(S)); } catch { /* sin almacenamiento: la plática vive solo en esta página */ } };

const fmt = (s) => esc(s).replace(/\*\*(.+?)\*\*/g, "<b>$1</b>").replace(/\n/g, "<br>");
const safe = (h) => /^(https:\/\/|\/)/.test(h) ? h : "#";
const X_SVG = `<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" aria-hidden="true"><path d="M6 6l12 12M18 6 6 18"/></svg>`;

let root, log, input, brain, busy = false, opener = null;

const cardHtml = (c) => `<li class="chat-card">
  <img src="${esc(c.i)}" alt="" width="72" height="72" loading="lazy" decoding="async">
  <div class="chat-card__b"><a href="/producto?handle=${encodeURIComponent(c.h)}">${esc(c.t)}</a>
    <p><strong>${esc(c.m)}</strong>${c.w ? ` <s>${esc(c.w)}</s>` : ""}${c.n ? ` <em>${esc(c.n === 1 ? tx("last") : tx("left", { n: c.n }))}</em>` : ""}</p>
    <button type="button" class="chat-card__buy" data-a="${esc(JSON.stringify(c.a || ["pick", c.h]))}" data-l="${esc(c.t)}" aria-label="${esc(`${tx("want")}: ${c.t}`)}">${esc(tx("want"))}</button></div></li>`;
const msgHtml = (m) => `<div class="chat-m chat-m--${m.w}"><p>${fmt(m.t)}</p></div>`
  + (m.p?.length ? `<ul class="chat-cards">${m.p.map(cardHtml).join("")}</ul>` : "")
  + (m.k?.length ? `<div class="chat-links">${m.k.map((k) => `<a href="${esc(safe(k.h))}"${k.h.startsWith("http") ? ' target="_blank" rel="noopener noreferrer"' : ""}>${esc(k.l)}</a>`).join("")}</div>` : "");
const chips = (o = []) => { $(".chat-chips", root).innerHTML = o.map((y) => `<button type="button" data-a="${esc(JSON.stringify(y.a))}" data-l="${esc(y.l)}">${esc(y.l)}</button>`).join(""); };
const bottom = (el) => { // si el mensaje es más alto que la ventana, se ve desde su inicio
  log.scrollTop = el ? Math.min(log.scrollHeight, el.offsetTop - 12) : log.scrollHeight;
};

const wait = (ms) => new Promise((r) => setTimeout(r, ms));
function push(m) {
  S.log.push(m); save();
  const first = log.childElementCount;
  dots(false);
  log.insertAdjacentHTML("beforeend", msgHtml(m));
  chips(m.w === "b" ? m.o : []);
  bottom(m.w === "b" ? log.children[first] : null);
}
function dots(on) {
  $(".chat-dots", log)?.remove();
  if (on) { log.insertAdjacentHTML("beforeend", `<div class="chat-dots" aria-label="${esc(tx("typing"))}"><i></i><i></i><i></i></div>`); bottom(); }
}
async function say(m) { // una pausa según el largo del mensaje, para que se lea como plática
  const left = Math.min(1100, 400 + m.t.length * 4) - (performance.now() - (say.t || 0));
  if (left > 0) await wait(left);
  push({ w: "b", ...m });
  say.t = performance.now();
}
async function run(fn, label) {
  if (busy) return;
  busy = true; root.setAttribute("aria-busy", "true");
  if (label) push({ w: "u", t: label });
  dots(true); say.t = performance.now();
  try { if (await fn() === "cart") close(); }
  finally { busy = false; root.removeAttribute("aria-busy"); dots(false); save(); }
}

function build() {
  document.body.insertAdjacentHTML("beforeend", `
    <section class="chat" id="chat" role="dialog" aria-labelledby="chat-h" hidden>
      <header class="chat__head"><span class="chat__ava" aria-hidden="true"></span>
        <div><h2 id="chat-h">${esc(NAME)}</h2><p>${esc(tx("sub"))}</p></div>
        <button type="button" class="chat__ic" data-reset aria-label="${esc(tx("reset"))}" title="${esc(tx("reset"))}"><svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.1" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M3 12a9 9 0 1 0 3-6.7L3 8M3 3v5h5"/></svg></button>
        <button type="button" class="chat__ic" data-close aria-label="${esc(tx("closeChat"))}">${X_SVG}</button></header>
      <div class="chat__log" role="log" aria-live="polite" aria-label="${esc(tx("log"))}" tabindex="0"></div>
      <div class="chat-chips"></div>
      <form class="chat__form"><input type="text" maxlength="200" autocomplete="off" enterkeyhint="send" aria-label="${esc(tx("ph"))}" placeholder="${esc(tx("ph"))}">
        <button type="submit" aria-label="${esc(tx("send"))}"><svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 19V5M5 12l7-7 7 7"/></svg></button></form>
    </section>`);
  root = $("#chat"); log = $(".chat__log", root); input = $("input", root);
  brain = createBrain({ get S() { return S; }, say });
  root.addEventListener("click", (e) => {
    if (e.target.closest("[data-close]")) return close();
    if (e.target.closest("[data-reset]")) { if (busy) return; S.log = []; S.x = null; save(); log.innerHTML = ""; chips(); return run(() => brain.hello()); }
    const b = e.target.closest("[data-a]");
    if (b) run(() => brain.act(JSON.parse(b.dataset.a)), b.dataset.l);
  });
  $("form", root).addEventListener("submit", (e) => {
    e.preventDefault();
    const v = input.value.trim();
    if (!v || busy) return;
    input.value = "";
    run(() => brain.free(v), v);
  });
  root.addEventListener("keydown", (e) => { if (e.key === "Escape") { e.stopPropagation(); close(); } });
  // En celular la ventana se ajusta al teclado.
  const vv = window.visualViewport, mobile = matchMedia("(max-width: 699px)");
  const fit = () => {
    if (root.hidden) return;
    root.style.height = mobile.matches && vv ? `${vv.height}px` : "";
    root.style.top = mobile.matches && vv ? `${vv.offsetTop}px` : "";
  };
  vv?.addEventListener("resize", () => { fit(); bottom(); }); vv?.addEventListener("scroll", fit);
  root.fit = fit;
}

/** Abre el chat. Con pick = [acción, etiqueta] (botones del aviso flotante) arranca directo en esa opción. */
export function open(from, pick) {
  opener = from || document.activeElement;
  if (!root) {
    build();
    if (S.log.length) { log.innerHTML = S.log.map(msgHtml).join(""); const l = S.log.at(-1); chips(l.w === "b" ? l.o : []); }
  }
  root.hidden = false; root.fit();
  document.body.classList.add("chat-open");
  if (pick) { if (!S.log.length) brain.meet(); run(() => brain.act(pick[0]), pick[1]); }
  else if (!S.log.length) run(() => brain.hello()); else bottom();
  // En celular no se enfoca el campo, para que no salga el teclado de golpe.
  (matchMedia("(pointer: fine)").matches ? input : $("[data-close]", root)).focus({ preventScroll: true });
}
export function close() {
  if (!root || root.hidden) return;
  root.hidden = true;
  document.body.classList.remove("chat-open");
  if (!document.body.classList.contains("cart-open")) opener?.focus?.({ preventScroll: true });
}
export const toggle = (from) => (root && !root.hidden ? close() : open(from));
