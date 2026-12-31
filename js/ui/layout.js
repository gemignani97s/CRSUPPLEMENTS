import { CONFIG } from "../config.js";
import { $, $$, esc } from "../utils/format.js";
import { t, applyI18n, languages, countries, lang, country, currency, setLanguage, setCountry } from "../utils/i18n.js";
import { store } from "../utils/storage.js";
import { onCartChange } from "../services/cart.js";
import { featuredBrands, brandSlug, getBrandList } from "../services/brands.js";
import { initCartDrawer, openCart } from "./cartDrawer.js";
import { initSearch } from "./search.js";
import { authEnabled, isSignedIn, greetingName, signIn, signOut } from "../services/customerAuth.js";

const svg = (d, s = 20) => `<svg width="${s}" height="${s}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${d}</svg>`;
// Logos de redes, trazo simple en el color del texto (blanco sobre el fondo negro).
const SOCIAL = {
  instagram: { label: "Instagram", svg: `<svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" aria-hidden="true"><rect x="3" y="3" width="18" height="18" rx="5"/><circle cx="12" cy="12" r="4.2"/><circle cx="17.4" cy="6.6" r=".6" fill="currentColor" stroke="none"/></svg>` },
  facebook: { label: "Facebook", svg: `<svg viewBox="0 0 24 24" width="20" height="20" fill="currentColor" aria-hidden="true"><path d="M13.5 21v-7.5h2.6l.4-3h-3V8.6c0-.9.3-1.5 1.5-1.5h1.6V4.4c-.3 0-1.2-.1-2.3-.1-2.3 0-3.8 1.4-3.8 3.9v2.3H8v3h2.5V21h3z"/></svg>` },
};
function socialLinks() {
  const list = Object.entries(CONFIG.social || {}).filter(([k, url]) => SOCIAL[k] && /^https:\/\//.test(url || ""));
  if (!list.length) return "";
  return `<div class="footer__social" aria-label="${esc(t("footer.follow"))}" role="group">${list.map(([k, url]) =>
    `<a href="${esc(url)}" target="_blank" rel="noopener noreferrer" aria-label="${esc(t("footer.followOn", { net: SOCIAL[k].label }))}">${SOCIAL[k].svg}</a>`).join("")}</div>`;
}

const ICON = {
  menu: svg(`<path d="M4 7h16M4 12h16M4 17h16"/>`),
  close: svg(`<path d="M6 6l12 12M18 6L6 18"/>`),
  bag: svg(`<path d="M6 8h12l-1 12H7L6 8Z"/><path d="M9 8V7a3 3 0 0 1 6 0v1"/>`),
  globe: svg(`<circle cx="12" cy="12" r="9"/><path d="M3 12h18M12 3c2.5 2.5 3.5 5.5 3.5 9S14.5 18.5 12 21c-2.5-2.5-3.5-5.5-3.5-9S9.5 5.5 12 3Z"/>`),
  user: svg(`<circle cx="12" cy="8" r="4"/><path d="M4 21a8 8 0 0 1 16 0"/>`),
  sun: svg(`<circle cx="12" cy="12" r="4"/><path d="M12 2v2M12 20v2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M2 12h2M20 12h2M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4"/>`),
  moon: svg(`<path d="M20 14.5A8 8 0 0 1 9.5 4a8 8 0 1 0 10.5 10.5Z"/>`),
  search: svg(`<circle cx="11" cy="11" r="7"/><path d="m20 20-3.5-3.5"/>`, 18),
  chev: svg(`<path d="m6 9 6 6 6-6"/>`, 16),
  arrow: svg(`<path d="M5 12h14M13 6l6 6-6 6"/>`, 16),
  star: svg(`<path d="m12 3 2.7 5.6 6.1.9-4.4 4.3 1 6.1L12 17l-5.4 2.9 1-6.1-4.4-4.3 6.1-.9L12 3Z"/>`, 18),
};

const L = (o) => o?.[lang] ?? o?.es ?? "";
const linkHref = (l) => {
  if (l.collection) return `catalogo.html?collection=${encodeURIComponent(l.collection)}`;
  return "catalogo.html?" + (l.tags || []).map((x) => "tag=" + encodeURIComponent(x)).join("&");
};
const brandHref = (name) => `catalogo.html?brand=${encodeURIComponent(brandSlug(name))}`;
const DEALS = { tags: ["Descuentos"] };

// ---------- Tema claro / oscuro ----------
const getTheme = () => document.documentElement.dataset.theme || CONFIG.defaultTheme || "dark";
function setTheme(th) {
  document.documentElement.dataset.theme = th;
  store.set("theme", th);
  $$("[data-theme-toggle]").forEach(paintThemeBtn);
}
function paintThemeBtn(b) {
  const dark = getTheme() === "dark";
  b.innerHTML = (dark ? ICON.sun : ICON.moon) + (b.dataset.themeToggle === "full" ? `<span>${esc(t(dark ? "theme.toLight" : "theme.toDark"))}</span>` : "");
  b.setAttribute("aria-label", t(dark ? "theme.toLight" : "theme.toDark"));
  b.title = t(dark ? "theme.toLight" : "theme.toDark");
}

export function renderLayout() {
  const page = document.body.dataset.page;
  const params = new URLSearchParams(location.search);

  const searchForm = (cls) => `
    <form class="search ${cls}" action="catalogo.html" role="search">
      ${ICON.search}
      <input type="search" name="q" maxlength="100" autocomplete="off" spellcheck="false" enterkeyhint="search"
        placeholder="${esc(t("search.placeholder"))}" aria-label="${esc(t("search.label"))}">
    </form>`;
  const seg = (labelKey, items, current, attr) => `
    <span class="field-label">${esc(t(labelKey))}</span>
    <div class="seg" role="group" aria-label="${esc(t(labelKey))}">${items.map((i) =>
      `<button type="button" ${attr}="${esc(i.code)}" aria-pressed="${i.code === current}">${esc(i.text)}</button>`).join("")}</div>`;
  const localeControls = () =>
    seg("locale.language", languages.map((l) => ({ code: l.code, text: l.label })), lang, "data-set-lang") +
    (CONFIG.currencySelector ? seg("locale.currency", countries.map((c) => ({ code: c.code, text: c.currency })), country, "data-set-country") : "");

  // ----- Contenido de los menús desplegables -----
  const productCols = (CONFIG.productMenu || []).map((col) => `
    <div class="mega__col">
      ${col.all ? `<a class="mega__title" href="${linkHref(col.all)}">${esc(L(col.title))}</a>` : `<p class="mega__title">${esc(L(col.title))}</p>`}
      <ul>${col.links.map((l) => `<li><a href="${linkHref(l)}">${esc(L(l))}</a></li>`).join("")}
        ${col.all ? `<li><a class="mega__all" href="${linkHref(col.all)}">${esc(t("nav.seeAll"))}</a></li>` : ""}</ul>
    </div>`).join("");
  // Tarjeta de marca: logo oficial si está en CONFIG.brands[].logo; si no, se rellena con la foto de su producto más vendido.
  const brandTile = (b) => `<a class="brand-tile" href="${brandHref(b.name)}" data-brand="${esc(brandSlug(b.name))}">
      <span class="brand-tile__img${b.logo ? " has-logo" : ""}">${b.logo ? `<img src="${esc(b.logo)}" alt="" loading="lazy" decoding="async" width="320" height="320">` : ""}</span>
      <span class="brand-tile__name">${esc(b.name)}</span></a>`;
  const brandGroup = (g) => featuredBrands().filter((b) => b.group === g).map(brandTile).join("");

  // Foto de las tarjetas "Ver todo el catálogo" / "Ver todas las marcas": la de CONFIG.menuImages si existe;
  // si no, un collage de productos (catálogo, se llena al abrir el menú) o de logos de marcas.
  const ctaOwn = (k) => CONFIG.menuImages?.[k] ? `<img class="mega__cta-own" src="${esc(CONFIG.menuImages[k])}" alt="" loading="lazy" decoding="async">` : "";
  const ctaLogos = featuredBrands().filter((b) => b.logo).slice(0, 9)
    .map((b) => `<img src="${esc(b.logo)}" alt="" loading="lazy" decoding="async" width="120" height="120">`).join("");

  const megaProducts = `
    <div class="mega glass" id="mega-products" hidden>
      <div class="mega__cols">${productCols}</div>
      <a class="mega__cta mega__cta--media" href="catalogo.html">
        <span class="mega__cta-media mega__cta-media--catalog" aria-hidden="true">${ctaOwn("catalog") || [0, 1, 2, 3].map(() => "<span></span>").join("")}</span>
        <span class="mega__cta-k">${esc(t("nav.catalog"))}</span>
        <strong>${esc(t("nav.ctaCatalog"))}</strong>${ICON.arrow}</a>
    </div>`;
  const megaBrands = `
    <div class="mega glass" id="mega-brands" hidden>
      <div class="mega__cols mega__cols--brands">
        <div class="mega__col"><p class="mega__title">${esc(t("brands.group.supplements"))}</p><div class="brand-tiles">${brandGroup("supplements")}</div></div>
        <div class="mega__col"><p class="mega__title">${esc(t("brands.group.apparel"))}</p><div class="brand-tiles">${brandGroup("apparel")}</div></div>
      </div>
      <a class="mega__cta mega__cta--media" href="marcas.html">
        <span class="mega__cta-media mega__cta-media--brands" aria-hidden="true">${ctaOwn("brands") || ctaLogos}</span>
        <span class="mega__cta-k">${esc(t("nav.brands"))}</span>
        <strong>${esc(t("nav.allBrands"))}</strong>${ICON.arrow}</a>
    </div>`;

  const isDeals = page === "catalog" && params.getAll("tag").join() === DEALS.tags.join();
  const cur = (on) => (on ? ' aria-current="page"' : "");
  const trigger = (id, key, on) => `<button class="nav__trigger" type="button" aria-expanded="false" aria-controls="${id}" data-mega="${id}"${on ? ' data-current="true"' : ""}>${esc(t(key))}${ICON.chev}</button>`;

  // ----- Menú móvil (acordeones nativos) -----
  const mobileProducts = (CONFIG.productMenu || []).map((col) => `
    <details class="acc acc--sub"><summary>${esc(L(col.title))}${ICON.chev}</summary>
      <div class="acc__body">${col.all ? `<a href="${linkHref(col.all)}">${esc(t("nav.seeAll"))}</a>` : ""}
        ${col.links.map((l) => `<a href="${linkHref(l)}">${esc(L(l))}</a>`).join("")}</div></details>`).join("");

  // Con la Customer Account API configurada, la sesión vive en esta web; si no, se usa la cuenta alojada de Shopify.
  const signedIn = authEnabled() && isSignedIn();
  const signInCta = `<button class="btn btn--primary btn--block" type="button" data-signin>${esc(t("account.signIn"))}</button>`;
  const accountPanel = signedIn ? `
    <div class="account-panel glass" id="account-panel" hidden>
      <p class="account-panel__title">${esc(greetingName() ? t("acct.hello", { name: greetingName() }) : t("acct.helloAnon"))}</p>
      <a class="btn btn--primary btn--block" href="cuenta.html">${esc(t("acct.mine"))}</a>
      <button class="btn btn--block" type="button" data-signout>${esc(t("acct.signOut"))}</button>
    </div>` : `
    <div class="account-panel glass" id="account-panel" hidden>
      <p class="account-panel__title">${esc(t("account.title"))}</p>
      <p class="account-panel__text">${esc(t("account.text"))}</p>
      ${signInCta}
      <p class="account-panel__hint">${esc(t("account.hint"))}</p>
      <a class="account-panel__perk" href="cuenta.html">${ICON.user}<span>${esc(t("acct.mine"))} →</span></a>
      <a class="account-panel__perk" href="recompensas.html">${ICON.star}<span>${esc(t("account.perk", { n: CONFIG.rewards?.signupBonus || 0 }))}</span></a>
    </div>`;

  document.body.insertAdjacentHTML("afterbegin", `<a class="skip-link" href="#main">${esc(t("a11y.skip"))}</a>`);
  $("#site-header").innerHTML = `
    <div class="header__inner glass">
      <button class="btn btn--icon menu-toggle" id="menu-toggle" type="button" aria-expanded="false"
        aria-controls="mobile-menu" aria-label="${esc(t("nav.menu"))}">${ICON.menu}</button>
      <nav class="nav" aria-label="${esc(t("nav.aria"))}">
        <a href="./"${cur(page === "home")}>${esc(t("nav.home"))}</a>
        <a href="nosotros.html"${cur(page === "about")}>${esc(t("nav.about"))}</a>
        ${trigger("mega-products", "nav.products", page === "catalog" && !isDeals && !params.get("brand"))}
        ${trigger("mega-brands", "nav.brands", page === "brands" || !!params.get("brand"))}
        <a href="${linkHref(DEALS)}"${cur(isDeals)}>${esc(t("nav.deals"))}</a>
      </nav>
      <a class="logo" href="./" aria-label="${esc(CONFIG.brand)}">${CONFIG.logo
        ? `<img src="${esc(CONFIG.logo)}" alt="${esc(CONFIG.brand)}" width="45" height="36" decoding="async">` : esc(CONFIG.brand)}</a>
      <div class="header__actions">
        ${searchForm("search--desktop")}
        <button class="btn btn--icon theme-btn" type="button" data-theme-toggle></button>
        <button class="btn btn--icon locale-btn" id="locale-btn" type="button" aria-expanded="false"
          aria-controls="locale-panel" aria-label="${esc(t("locale.label"))}">${ICON.globe}<span>${lang.toUpperCase()}${CONFIG.currencySelector ? " · " + esc(currency) : ""}</span></button>
        <button class="btn btn--icon account-btn" id="account-btn" type="button" aria-expanded="false"
          aria-controls="account-panel" aria-label="${esc(t("account.label"))}">${ICON.user}</button>
        <button class="btn btn--icon" id="open-cart" type="button" aria-label="${esc(t("cart.open"))}">
          ${ICON.bag}<span class="btn__label">${esc(t("cart.label"))}</span><span class="badge" id="cart-count" aria-live="polite" hidden>0</span>
        </button>
      </div>
    </div>
    ${megaProducts}${megaBrands}
    <div class="locale-panel glass" id="locale-panel" hidden>${localeControls()}</div>
    ${accountPanel}
    <div class="mobile-menu glass" id="mobile-menu" hidden>
      ${searchForm("search--mobile")}
      <nav class="mobile-nav" aria-label="${esc(t("nav.aria"))}">
        <a href="./"${cur(page === "home")}>${esc(t("nav.home"))}</a>
        <a href="nosotros.html"${cur(page === "about")}>${esc(t("nav.about"))}</a>
        <details class="acc"><summary>${esc(t("nav.products"))}${ICON.chev}</summary>
          <div class="acc__body">${mobileProducts}<a href="catalogo.html">${esc(t("nav.ctaCatalog"))}</a></div></details>
        <details class="acc"><summary>${esc(t("nav.brands"))}${ICON.chev}</summary>
          <div class="acc__body acc__body--brands"><div class="brand-tiles"><p class="acc__title">${esc(t("brands.group.supplements"))}</p>${brandGroup("supplements")}<p class="acc__title">${esc(t("brands.group.apparel"))}</p>${brandGroup("apparel")}</div>
            <a href="marcas.html">${esc(t("nav.allBrands"))} →</a></div></details>
        <a href="${linkHref(DEALS)}"${cur(isDeals)}>${esc(t("nav.deals"))}</a>
        <a href="recompensas.html"${cur(page === "rewards")}>${ICON.star}<span>${esc(t("nav.rewards"))}</span></a>
        <a href="cuenta.html"${cur(page === "account")}>${ICON.user}<span>${esc(t(signedIn ? "acct.mine" : "account.signInShort"))}</span></a>
      </nav>
      <div class="mobile-menu__foot">
        <button class="btn btn--block theme-btn--full" type="button" data-theme-toggle="full"></button>
        <div>${localeControls()}</div>
      </div>
    </div>`;
  $("#site-footer").innerHTML = `
    <div class="container footer__grid">
      <div class="footer__brand">
        <a class="logo" href="./" aria-label="${esc(CONFIG.brand)}">${CONFIG.logo ? `<img src="${esc(CONFIG.logo)}" alt="${esc(CONFIG.brand)}" width="40" height="32" loading="lazy" decoding="async">` : esc(CONFIG.brand)}</a>
        <p>${esc(t("footer.tagline"))}</p>
        ${socialLinks()}
      </div>
      <nav class="footer__col" aria-label="${esc(t("footer.shop"))}"><p class="footer__title">${esc(t("footer.shop"))}</p>
        <a href="catalogo.html">${esc(t("nav.ctaCatalog"))}</a><a href="marcas.html">${esc(t("nav.brands"))}</a><a href="${linkHref(DEALS)}">${esc(t("nav.deals"))}</a></nav>
      <nav class="footer__col" aria-label="${esc(CONFIG.brand)}"><p class="footer__title">${esc(CONFIG.brand)}</p>
        <a href="nosotros.html">${esc(t("footer.about"))}</a><a href="recompensas.html">${esc(t("nav.rewards"))}</a><a href="cuenta.html">${esc(t("acct.mine"))}</a></nav>
    </div>
    <div class="container footer__legal">${esc(t("footer.rights"))}</div>`;
  // Botón flotante de Recompensas (dorado). Se encoge a solo la estrella al bajar y se abre al subir o al pasar el cursor.
  if (page !== "rewards" && CONFIG.rewards?.enabled !== false) {
    document.body.insertAdjacentHTML("beforeend",
      `<a class="rw-fab" href="recompensas.html" aria-label="${esc(t("nav.rewards"))}">${ICON.star}<span class="rw-fab__label">${esc(t("nav.rewards"))}</span></a>`);
    const fab = document.body.lastElementChild;
    let lastY = scrollY, fabQ = false;
    addEventListener("scroll", () => {
      if (fabQ) return; fabQ = true;
      requestAnimationFrame(() => {
        fabQ = false;
        const y = scrollY;
        if (Math.abs(y - lastY) > 8) { fab.classList.toggle("is-mini", y > 240 && y > lastY); lastY = y; }
      });
    }, { passive: true });
  }
  applyI18n();
  initCartDrawer();
  initSearch($("#site-header"));

  // Fotos de marcas: se cargan la primera vez que el cliente muestra interés (hover/abrir), no en cada página.
  let brandImgs = null;
  const loadBrandImages = () => brandImgs ||= getBrandList().then((list) => {
    const img = new Map(list.map((b) => [b.slug, b.image]));
    const pics = list.filter((b) => b.image).sort((a, b) => b.count - a.count).map((b) => b.image);
    $$(".mega__cta-media--catalog > span:empty").forEach((el, i) => {
      if (pics[i]) el.innerHTML = `<img src="${esc(pics[i] + (pics[i].includes("?") ? "&" : "?") + "width=240")}" alt="" loading="lazy" decoding="async">`;
    });
    $$(".brand-tile__img:not(.has-logo)").forEach((el) => {
      const src = img.get(el.parentElement.dataset.brand);
      if (src && !el.firstChild) el.innerHTML = `<img src="${esc(src)}" alt="" loading="lazy" decoding="async">`;
    });
  }).catch((e) => { brandImgs = null; console.warn(e); });
  $$("[data-theme-toggle]").forEach(paintThemeBtn);

  const header = $("#site-header"), menu = $("#mobile-menu"), toggle = $("#menu-toggle");
  $$("#account-panel [data-signin]").forEach((b) => b.addEventListener("click", () => signIn()));
  $$("#account-panel [data-signout]").forEach((b) => b.addEventListener("click", signOut));
  const panels = { locale: [$("#locale-panel"), $("#locale-btn")], account: [$("#account-panel"), $("#account-btn")] };
  const megas = $$("[data-mega]", header);
  const brandsBtn = $('[data-mega="mega-brands"]', header);
  brandsBtn.addEventListener("pointerenter", loadBrandImages);
  $('[data-mega="mega-products"]', header).addEventListener("pointerenter", loadBrandImages);
  brandsBtn.addEventListener("focus", loadBrandImages);
  $$(".mobile-nav .acc", header).forEach((d) => d.addEventListener("toggle", () => d.open && loadBrandImages()));

  const setMenu = (open) => { menu.hidden = !open; toggle.setAttribute("aria-expanded", String(open)); toggle.innerHTML = open ? ICON.close : ICON.menu; };
  const setPanel = (name, open) => { const [p, b] = panels[name]; p.hidden = !open; b.setAttribute("aria-expanded", String(open)); };
  const setMega = (id) => (id && loadBrandImages(), megas).forEach((b) => {
    const on = b.dataset.mega === id;
    $("#" + b.dataset.mega).hidden = !on;
    b.setAttribute("aria-expanded", String(on));
  });
  const closeAll = (except) => {
    if (except !== "menu") setMenu(false);
    Object.keys(panels).forEach((k) => k !== except && setPanel(k, false));
    if (except !== "mega") setMega(null);
  };

  toggle.addEventListener("click", () => { const o = menu.hidden; closeAll("menu"); setMenu(o); });
  Object.entries(panels).forEach(([k, [p, b]]) => b.addEventListener("click", () => { const o = p.hidden; closeAll(k); setPanel(k, o); }));
  megas.forEach((b) => b.addEventListener("click", () => {
    const open = b.getAttribute("aria-expanded") !== "true";
    closeAll("mega"); setMega(open ? b.dataset.mega : null);
  }));

  // En escritorio con mouse los menús se abren al pasar el cursor (con pequeña pausa para no parpadear).
  const fine = matchMedia("(hover: hover) and (pointer: fine)");
  let hoverT = 0;
  megas.forEach((b) => {
    b.addEventListener("mouseenter", () => { if (!fine.matches) return; clearTimeout(hoverT); hoverT = setTimeout(() => { closeAll("mega"); setMega(b.dataset.mega); }, 90); });
    b.addEventListener("mouseleave", () => clearTimeout(hoverT));
  });
  $$(".mega", header).forEach((m) => m.addEventListener("mouseenter", () => clearTimeout(hoverT)));
  header.addEventListener("mouseleave", () => { if (!fine.matches) return; clearTimeout(hoverT); hoverT = setTimeout(() => setMega(null), 220); });
  header.addEventListener("mouseenter", () => { if (fine.matches && megas.some((b) => b.getAttribute("aria-expanded") === "true")) clearTimeout(hoverT); });

  menu.addEventListener("click", (e) => e.target.closest("a") && setMenu(false));
  $("#open-cart").addEventListener("click", () => { closeAll(); openCart(); });
  // Ojo: al abrir el menú se reemplaza el ícono (innerHTML), así que el elemento tocado ya no está en la página.
  // composedPath() conserva la ruta original del toque; así un toque en el ícono no se toma como "clic afuera".
  document.addEventListener("click", (e) => { if (!e.composedPath().includes(header)) closeAll(); });
  document.addEventListener("keydown", (e) => {
    if (e.key !== "Escape") return;
    const openMega = megas.find((b) => b.getAttribute("aria-expanded") === "true");
    if (openMega) { setMega(null); openMega.focus(); }
    if (!menu.hidden) { setMenu(false); toggle.focus(); }
    Object.entries(panels).forEach(([k, [p, b]]) => { if (!p.hidden) { setPanel(k, false); b.focus(); } });
  });
  // Al salir con Tab de un menú desplegable, se cierra.
  header.addEventListener("focusout", (e) => {
    const to = e.relatedTarget;
    if (!to) return; // clic en zona vacía: lo maneja el listener de document
    const openMega = megas.find((b) => b.getAttribute("aria-expanded") === "true");
    if (openMega && !$("#" + openMega.dataset.mega).contains(to) && !to.closest(".nav")) setMega(null);
  });
  // Teclado: flecha abajo en "Productos"/"Marcas" abre el menú y entra a su primer enlace.
  megas.forEach((b) => b.addEventListener("keydown", (e) => {
    if (e.key !== "ArrowDown") return;
    e.preventDefault(); closeAll("mega"); setMega(b.dataset.mega);
    $("#" + b.dataset.mega + " a")?.focus();
  }));
  matchMedia("(min-width: 1100px)").addEventListener("change", (m) => m.matches ? setMenu(false) : setMega(null));
  header.addEventListener("click", (e) => {
    const th = e.target.closest("[data-theme-toggle]"); if (th) return setTheme(getTheme() === "dark" ? "light" : "dark");
    const l = e.target.closest("[data-set-lang]"); if (l) return setLanguage(l.dataset.setLang);
    const c = e.target.closest("[data-set-country]"); if (c) setCountry(c.dataset.setCountry);
  });

  onCartChange((c) => { const n = c?.totalQuantity ?? 0; const b = $("#cart-count"); b.textContent = n; b.hidden = !n; });
}
