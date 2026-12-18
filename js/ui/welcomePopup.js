// Anuncio al abrir la página: "10% de descuento en tu primera compra".
// Invitado → botones para crear cuenta / iniciar sesión (el descuento queda en su perfil).
// Con sesión → se activa su cupón y se le avisa una vez. Nunca sale a quien ya compró ni en cuenta.html.
import { CONFIG } from "../config.js";
import { esc } from "../utils/format.js";
import { t } from "../utils/i18n.js";
import { store } from "../utils/storage.js";
import { isSignedIn, signIn } from "../services/customerAuth.js";
import { welcomeOn, welcomePercent, welcomeDoneHere, cachedWelcome, claimWelcome } from "../services/welcome.js";

const SNOOZE = "crs.welcomeSnooze"; // hasta cuándo no se vuelve a mostrar a invitados
const SEEN = "crs.welcomeSeen";     // el cliente con sesión ya vio su aviso
const W = CONFIG.welcome || {};

export function initWelcomePopup() {
  if (!welcomeOn() || document.body.dataset.page === "account" || welcomeDoneHere()) return;
  const delay = W.delayMs ?? 1200;
  if (isSignedIn()) {
    const c = cachedWelcome();
    if ((c && c.status !== "ready") || store.get(SEEN)) return;
    setTimeout(async () => {
      try { const r = await claimWelcome(); if (r?.status === "ready") show(r); }
      catch (e) { console.warn("welcome:", e); }
    }, delay);
    return;
  }
  if (Date.now() < Number(store.get(SNOOZE) || 0)) return;
  setTimeout(() => show(null), delay);
}

function loadCss() {
  if (document.querySelector('link[href="/css/welcome.css"]')) return Promise.resolve();
  return new Promise((ok) => {
    const l = Object.assign(document.createElement("link"), { rel: "stylesheet", href: "/css/welcome.css" });
    l.onload = l.onerror = ok;
    document.head.append(l);
  });
}

async function show(ready) {
  if (document.querySelector("dialog[open]") || document.body.classList.contains("cart-open")) return;
  await loadCss();
  const pct = ready?.percent || welcomePercent();
  const d = document.createElement("dialog");
  d.className = "welcome";
  d.setAttribute("aria-labelledby", "welcome-h");
  d.innerHTML = `
    <div class="welcome__card">
      <button class="welcome__x" type="button" data-close aria-label="${esc(t("welcome.close"))}">
        <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" aria-hidden="true"><path d="M6 6l12 12M18 6 6 18"/></svg></button>
      ${CONFIG.logo ? `<img class="welcome__logo" src="${esc(CONFIG.logo)}" alt="${esc(CONFIG.brand)}" width="160" height="127" decoding="async">` : ""}
      <p class="welcome__eyebrow">${esc(t(ready ? "welcome.eyebrowIn" : "welcome.eyebrow", { brand: CONFIG.brand }))}</p>
      <h2 id="welcome-h" class="welcome__big"><span>${pct}%</span>${esc(t("welcome.off"))}</h2>
      <p class="welcome__sub">${esc(t("welcome.first"))}</p>
      <p class="welcome__text">${esc(t(ready ? "welcome.textIn" : "welcome.text"))}</p>
      ${ready ? `<p class="welcome__code"><code>${esc(ready.code)}</code></p>` : ""}
      <div class="welcome__btns">${ready
        ? `<a class="btn btn--primary btn--lg btn--block" href="catalogo.html">${esc(t("welcome.shop"))}</a>
           <a class="btn btn--glass btn--lg btn--block" href="cuenta.html#bienvenida">${esc(t("welcome.profile"))}</a>`
        : `<button class="btn btn--primary btn--lg btn--block" type="button" data-signin>${esc(t("welcome.create"))}</button>
           <button class="btn btn--glass btn--lg btn--block" type="button" data-signin>${esc(t("welcome.signIn"))}</button>`}</div>
      ${ready ? "" : `<button class="welcome__later" type="button" data-close>${esc(t("welcome.later"))}</button>`}
      <p class="welcome__fine">${esc(t("welcome.fine"))}</p>
    </div>`;
  document.body.append(d);

  const close = () => d.close();
  d.querySelectorAll("[data-close]").forEach((b) => b.addEventListener("click", close));
  d.addEventListener("click", (e) => { if (e.target === d) close(); }); // clic fuera de la tarjeta
  d.querySelectorAll("[data-signin]").forEach((b) => b.addEventListener("click", () => {
    try { sessionStorage.setItem("crs.welcomeFocus", "1"); } catch {}
    signIn("cuenta.html");
  }));
  d.addEventListener("close", () => d.remove());
  // Se marca como visto en cuanto aparece (no al cerrarlo): sus botones cambian de página
  // y entonces el cierre nunca ocurre, y el anuncio volvía a salir en cada página.
  if (ready) store.set(SEEN, "1");
  else store.set(SNOOZE, String(Date.now() + (W.snoozeDays ?? 3) * 864e5));
  d.showModal();
  d.querySelector(".btn")?.focus({ preventScroll: true });
}
