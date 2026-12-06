import { CONFIG } from "../config.js";
import { $, esc } from "../utils/format.js";
import { t, applyI18n, languages, countries, lang, country, currency, setLanguage, setCountry } from "../utils/i18n.js";
import { onCartChange } from "../services/cart.js";
import { initCartDrawer, openCart } from "./cartDrawer.js";

// Agregar una página al menú = agregar una línea aquí (y su html + js/pages/*.js).
const NAV = [
  { href: "./", key: "nav.home", pages: ["home"] },
  { href: "catalogo.html", key: "nav.catalog", pages: ["catalog", "product"] },
];

const svg = (d) => `<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${d}</svg>`;
const ICON = {
  menu: svg(`<path d="M4 7h16M4 12h16M4 17h16"/>`),
  close: svg(`<path d="M6 6l12 12M18 6L6 18"/>`),
  bag: svg(`<path d="M6 8h12l-1 12H7L6 8Z"/><path d="M9 8V7a3 3 0 0 1 6 0v1"/>`),
  globe: svg(`<circle cx="12" cy="12" r="9"/><path d="M3 12h18M12 3c2.5 2.5 3.5 5.5 3.5 9S14.500 18.500 12 21c-2.500-2.500-3.500-5.500-3.500-9S9.500 5.500 12 3Z"/>`),
};

export function renderLayout() {
  const page = document.body.dataset.page;
  const navLinks = () => NAV.map((n) =>
    `<a href="${n.href}"${n.pages.includes(page) ? ' aria-current="page"' : ""}>${esc(t(n.key))}</a>`).join("");
  const searchForm = (cls) => `
    <form class="search ${cls}" action="catalogo.html" role="search">
      <input type="search" name="q" maxlength="100" autocomplete="off"
        placeholder="${esc(t("search.placeholder"))}" aria-label="${esc(t("search.label"))}">
    </form>`;
  const seg = (labelKey, items, current, attr) => `
    <span class="field-label">${esc(t(labelKey))}</span>
    <div class="seg" role="group" aria-label="${esc(t(labelKey))}">${items.map((i) =>
      `<button type="button" ${attr}="${esc(i.code)}" aria-pressed="${i.code === current}">${esc(i.text)}</button>`).join("")}</div>`;
  const localeControls = () =>
    seg("locale.language", languages.map((l) => ({ code: l.code, text: l.label })), lang, "data-set-lang") +
    (CONFIG.currencySelector ? seg("locale.currency", countries.map((c) => ({ code: c.code, text: c.currency })), country, "data-set-country") : "");

  document.body.insertAdjacentHTML("afterbegin", `<a class="skip-link" href="#main">${esc(t("a11y.skip"))}</a>`);
  $("#site-header").innerHTML = `
    <div class="header__inner glass">
      <button class="btn btn--icon menu-toggle" id="menu-toggle" type="button" aria-expanded="false"
        aria-controls="mobile-menu" aria-label="${esc(t("nav.menu"))}">${ICON.menu}</button>
      <nav class="nav" aria-label="${esc(t("nav.aria"))}">${navLinks()}</nav>
      <a class="logo" href="./" aria-label="${esc(CONFIG.brand)}">${CONFIG.logo
        ? `<img src="${esc(CONFIG.logo)}" alt="${esc(CONFIG.brand)}" height="36" decoding="async">` : esc(CONFIG.brand)}</a>
      <div class="header__actions">
        ${searchForm("search--desktop")}
        <button class="btn btn--icon locale-btn" id="locale-btn" type="button" aria-expanded="false"
          aria-controls="locale-panel" aria-label="${esc(t("locale.label"))}">${ICON.globe}<span>${lang.toUpperCase()}${CONFIG.currencySelector ? " · " + esc(currency) : ""}</span></button>
        <button class="btn btn--icon" id="open-cart" type="button" aria-label="${esc(t("cart.open"))}">
          ${ICON.bag}<span class="btn__label">${esc(t("cart.label"))}</span><span class="badge" id="cart-count" aria-live="polite" hidden>0</span>
        </button>
      </div>
    </div>
    <div class="locale-panel glass" id="locale-panel" hidden>${localeControls()}</div>
    <div class="mobile-menu glass" id="mobile-menu" hidden>
      <nav aria-label="${esc(t("nav.aria"))}">${navLinks()}</nav>
      ${searchForm("search--mobile")}
      <div>${localeControls()}</div>
    </div>`;
  $("#site-footer").innerHTML = `<div class="container">${esc(t("footer.rights"))}</div>`;
  applyI18n();
  initCartDrawer();

  const header = $("#site-header"), menu = $("#mobile-menu"), toggle = $("#menu-toggle"), panel = $("#locale-panel"), lbtn = $("#locale-btn");
  const setMenu = (open) => { menu.hidden = !open; toggle.setAttribute("aria-expanded", String(open)); toggle.innerHTML = open ? ICON.close : ICON.menu; };
  const setPanel = (open) => { panel.hidden = !open; lbtn.setAttribute("aria-expanded", String(open)); };
  toggle.addEventListener("click", () => { setPanel(false); setMenu(menu.hidden); });
  lbtn.addEventListener("click", () => { setMenu(false); setPanel(panel.hidden); });
  menu.addEventListener("click", (e) => e.target.closest("a") && setMenu(false));
  $("#open-cart").addEventListener("click", () => { setMenu(false); setPanel(false); openCart(); });
  document.addEventListener("click", (e) => { if (!e.target.closest("#site-header")) { setMenu(false); setPanel(false); } });
  document.addEventListener("keydown", (e) => {
    if (e.key !== "Escape") return;
    if (!menu.hidden) { setMenu(false); toggle.focus(); }
    if (!panel.hidden) { setPanel(false); lbtn.focus(); }
  });
  matchMedia("(min-width: 1100px)").addEventListener("change", (m) => m.matches && setMenu(false));
  header.addEventListener("click", (e) => {
    const l = e.target.closest("[data-set-lang]"); if (l) return setLanguage(l.dataset.setLang);
    const c = e.target.closest("[data-set-country]"); if (c) setCountry(c.dataset.setCountry);
  });

  onCartChange((c) => { const n = c?.totalQuantity ?? 0; const b = $("#cart-count"); b.textContent = n; b.hidden = !n; });
}
