// Página "Mi cuenta": perfil, direcciones, puntos, canje, historial y pedidos del cliente.
// Todo se ve y se edita aquí mismo (Customer Account API): ningún enlace manda a las páginas de cuenta de Shopify.
import { $, esc, money } from "../utils/format.js";
import { t, currency, locale } from "../utils/i18n.js";
import { rules, valueOf, rewardsOn } from "../services/rewards.js";
import { authEnabled, isSignedIn, handleCallback, signIn, signOut, customerQuery, rememberName } from "../services/customerAuth.js";
import { loyaltyFrom, loyaltyMetafield, redeemPoints, saveBirthday } from "../services/loyalty.js";
import { welcomeOn, welcomePercent, cachedWelcome, claimWelcome } from "../services/welcome.js";

const ADDR = `id firstName lastName company address1 address2 city zoneCode territoryCode zip phoneNumber formatted(withName: true)`;

const QUERY = `query Account($n: Int!, $ns: String!, $key: String!) {
  customer {
    id firstName lastName displayName creationDate
    emailAddress { emailAddress }
    phoneNumber { phoneNumber }
    defaultAddress { id }
    addresses(first: 20) { nodes { ${ADDR} } }
    points: metafield(namespace: $ns, key: $key) { value }
    log: metafield(namespace: $ns, key: "history") { value }
    birthday: metafield(namespace: $ns, key: "birthday") { value }
    orders(first: $n, sortKey: PROCESSED_AT, reverse: true) {
      nodes {
        id name processedAt financialStatus fulfillmentStatus cancelledAt
        totalPrice { amount currencyCode }
        transactions { kind status transactionAmount { presentmentMoney { amount currencyCode } } }
        lineItems(first: 4) { nodes { title quantity image { url } } }
      }
    }
  }
}`;

const ORDER = `query Order($id: ID!) {
  order(id: $id) {
    id name processedAt cancelledAt financialStatus fulfillmentStatus
    subtotal { amount currencyCode }
    totalShipping { amount currencyCode }
    totalTax { amount currencyCode }
    totalRefunded { amount currencyCode }
    totalPrice { amount currencyCode }
    transactions { kind status transactionAmount { presentmentMoney { amount currencyCode } } }
    shippingLine { title }
    shippingAddress { formatted(withName: true) }
    discountApplications(first: 5) { nodes { ... on DiscountCodeApplication { code } } }
    lineItems(first: 50) { nodes { title variantTitle quantity image { url } totalPrice { amount currencyCode } } }
    fulfillments(first: 10) { nodes { createdAt status latestShipmentStatus estimatedDeliveryAt trackingInformation { number url company } } }
  }
}`;

const ERR = `userErrors { field message }`;
const M_PROFILE = `mutation P($input: CustomerUpdateInput!) { customerUpdate(input: $input) { customer { firstName lastName } ${ERR} } }`;
const M_ADD = `mutation A($address: CustomerAddressInput!, $def: Boolean) { customerAddressCreate(address: $address, defaultAddress: $def) { customerAddress { id } ${ERR} } }`;
const M_EDIT = `mutation E($id: ID!, $address: CustomerAddressInput, $def: Boolean) { customerAddressUpdate(addressId: $id, address: $address, defaultAddress: $def) { customerAddress { id } ${ERR} } }`;
const M_DEL = `mutation D($id: ID!) { customerAddressDelete(addressId: $id) { deletedAddressId ${ERR} } }`;

// Estados con el código que usa Shopify (zoneCode).
const ZONES = {
  MX: [["AGS", "Aguascalientes"], ["BC", "Baja California"], ["BCS", "Baja California Sur"], ["CAMP", "Campeche"], ["CHIS", "Chiapas"], ["CHIH", "Chihuahua"], ["DF", "Ciudad de México"], ["COAH", "Coahuila"], ["COL", "Colima"], ["DGO", "Durango"], ["MEX", "Estado de México"], ["GTO", "Guanajuato"], ["GRO", "Guerrero"], ["HGO", "Hidalgo"], ["JAL", "Jalisco"], ["MICH", "Michoacán"], ["MOR", "Morelos"], ["NAY", "Nayarit"], ["NL", "Nuevo León"], ["OAX", "Oaxaca"], ["PUE", "Puebla"], ["QRO", "Querétaro"], ["Q ROO", "Quintana Roo"], ["SLP", "San Luis Potosí"], ["SIN", "Sinaloa"], ["SON", "Sonora"], ["TAB", "Tabasco"], ["TAMPS", "Tamaulipas"], ["TLAX", "Tlaxcala"], ["VER", "Veracruz"], ["YUC", "Yucatán"], ["ZAC", "Zacatecas"]],
  US: "AL Alabama|AK Alaska|AZ Arizona|AR Arkansas|CA California|CO Colorado|CT Connecticut|DE Delaware|DC District of Columbia|FL Florida|GA Georgia|HI Hawaii|ID Idaho|IL Illinois|IN Indiana|IA Iowa|KS Kansas|KY Kentucky|LA Louisiana|ME Maine|MD Maryland|MA Massachusetts|MI Michigan|MN Minnesota|MS Mississippi|MO Missouri|MT Montana|NE Nebraska|NV Nevada|NH New Hampshire|NJ New Jersey|NM New Mexico|NY New York|NC North Carolina|ND North Dakota|OH Ohio|OK Oklahoma|OR Oregon|PA Pennsylvania|PR Puerto Rico|RI Rhode Island|SC South Carolina|SD South Dakota|TN Tennessee|TX Texas|UT Utah|VT Vermont|VA Virginia|WA Washington|WV West Virginia|WI Wisconsin|WY Wyoming"
    .split("|").map((s) => [s.slice(0, 2), s.slice(3)]),
};
const COUNTRY_NAMES = { MX: { es: "México", en: "Mexico" }, US: { es: "Estados Unidos", en: "United States" } };

const STAR = `<svg width="20" height="20" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="m12 2.8 2.8 5.7 6.3.9-4.6 4.4 1.1 6.2L12 17l-5.6 3 1.1-6.2L2.9 9.4l6.3-.9L12 2.8Z"/></svg>`;
const PIN = `<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><path d="M12 21s-7-6.2-7-12a7 7 0 0 1 14 0c0 5.8-7 12-7 12Z"/><circle cx="12" cy="9" r="2.5"/></svg>`;
const date = (d) => (d ? new Date(d).toLocaleDateString(locale, { day: "numeric", month: "short", year: "numeric" }) : "");
const m = (n, c = currency) => money(n, c);
const mv = (x) => (x ? m(x.amount, x.currencyCode) : "");
const img = (url, w) => { try { const u = new URL(url); u.searchParams.set("width", w); return u.toString(); } catch { return ""; } };
const lang = document.documentElement.lang?.startsWith("en") ? "en" : "es";

let state = { customer: null, name: "" };

export async function init() {
  const box = $("#account");
  let back = null;
  try { back = await handleCallback(); }
  catch (e) { console.warn(e); box.innerHTML = signedOut(t("acct.loginError")); bind(box); return; }
  if (back) { location.replace(back); return; }

  if (!authEnabled() || !isSignedIn()) { box.innerHTML = signedOut(); bind(box); return; }

  box.innerHTML = `<p class="empty" data-i18n="common.loading">${esc(t("common.loading"))}</p>`;
  try { await load(box); }
  catch (e) {
    console.warn(e);
    box.innerHTML = signedOut(e.message === "signed-out" ? t("acct.expired") : t("error.load"));
    bind(box);
  }
}

async function load(box) {
  const { namespace: ns, key } = loyaltyMetafield();
  const { customer } = await customerQuery(QUERY, { n: 20, ns, key });
  // Sin nombre, Shopify pone el correo como displayName: se usa solo lo que va antes de la @ (si no, el saludo no cabe en el celular).
  const raw = customer.firstName || customer.displayName?.split(" ")[0] || customer.emailAddress?.emailAddress || "";
  const name = raw.split("@")[0];
  rememberName(name);
  state = { customer, name };
  render(box);
}

function render(box) {
  box.innerHTML = signedIn(state.customer, state.name);
  bind(box);
  if (location.hash) document.getElementById(location.hash.slice(1))?.scrollIntoView();
  fillWelcome(box);
}

// ---------- 10% de bienvenida (primera compra) ----------
// Si aún no tiene pedidos, se le crea (o se recupera) su cupón personal y se muestra arriba de todo.
async function fillWelcome(box) {
  const slot = $("[data-welcome-slot]", box);
  if (!slot || !welcomeOn() || (state.customer?.orders?.nodes || []).length) return;
  let w = cachedWelcome();
  if (w?.status !== "ready") {
    try { w = await claimWelcome(); } catch (e) { console.warn("bienvenida:", e); return; }
  }
  if (w?.status !== "ready" || !w.code || !slot.isConnected) return;
  const n = w.percent || welcomePercent();
  slot.innerHTML = `
    <section class="acct-welcome glass" id="bienvenida" aria-labelledby="wl-h">
      <div class="acct-welcome__pct">${n}%</div>
      <div>
        <h2 id="wl-h">${esc(t("welcome.acctTitle"))}</h2>
        <p>${esc(t("welcome.acctText", { n }))}</p>
        <code>${esc(w.code)}</code>
      </div>
      <a class="btn btn--primary" href="catalogo.html">${esc(t("welcome.shop"))}</a>
    </section>`;
  let focus = location.hash === "#bienvenida";
  try { focus ||= !!sessionStorage.getItem("crs.welcomeFocus"); sessionStorage.removeItem("crs.welcomeFocus"); } catch {}
  if (focus) slot.scrollIntoView({ block: "center" });
}

function bind(box) {
  box.querySelectorAll("[data-signin]").forEach((b) => b.addEventListener("click", () => signIn("cuenta.html")));
  box.querySelector("[data-signout]")?.addEventListener("click", signOut);
  box.querySelectorAll(".acct-bar").forEach((b) => b.style.setProperty("--p", b.dataset.p));
  if (!state.customer) return;
  bindProfile(box);
  bindAddresses(box);
  bindOrders(box);
  bindRedeem(box);
}

// ---------- Sin sesión ----------
function signedOut(notice = "") {
  const perks = [
    [t("acct.perkOrders"), t("acct.perkOrdersD")],
    [t("acct.perkPoints"), t("acct.perkPointsD", { n: rules.signupBonus || 0 })],
    [t("acct.perkFast"), t("acct.perkFastD")],
  ];
  return `
    ${notice ? `<p class="acct-notice" role="alert">${esc(notice)}</p>` : ""}
    <section class="acct-hero glass">
      <p class="eyebrow"><span class="dot" aria-hidden="true"></span>${esc(t("acct.eyebrow"))}</p>
      <h1>${esc(t("acct.titleOut"))}</h1>
      <p class="lead">${esc(t("acct.leadOut"))}</p>
      <div class="hero__ctas"><button class="btn btn--primary btn--lg" type="button" data-signin>${esc(t("account.signIn"))}</button><a class="btn btn--glass btn--lg" href="recompensas.html">${esc(t("rewards.more"))}</a></div>
    </section>
    <ul class="acct-perks">${perks.map(([h, d]) => `<li class="glass"><strong>${esc(h)}</strong><span>${esc(d)}</span></li>`).join("")}</ul>`;
}

const pendingNote = () => `<p class="acct-pending">${STAR}<span>${esc(t("acct.pending", { n: rules.signupBonus || 0 }))}</span></p>`;

// ---------- Con sesión ----------
function signedIn(c, name) {
  const loyal = loyaltyFrom(c);
  const orders = c.orders?.nodes || [];
  const next = rules.redeemPoints ? Math.ceil((loyal.balance + 1) / rules.redeemPoints) * rules.redeemPoints : 0;
  const progress = next ? Math.min(1, (loyal.balance % rules.redeemPoints) / rules.redeemPoints) : 0;
  const tiers = [1, 2, 5].map((k) => k * (rules.redeemPoints || 0));

  return `
    <section class="acct-top">
      <div class="acct-hello">
        <p class="eyebrow eyebrow--plain">${esc(t("acct.eyebrow"))}</p>
        <h1>${esc(name ? t("acct.hello", { name }) : t("acct.helloAnon"))}</h1>
        <p class="acct-muted">${esc(t("acct.since", { d: date(c.creationDate) }))}</p>
      </div>
      <nav class="acct-actions" aria-label="${esc(t("acct.eyebrow"))}">
        <a class="btn btn--glass" href="#pedidos">${esc(t("acct.orders"))}</a>
        <a class="btn btn--glass" href="#direcciones">${esc(t("acct.addresses"))}</a>
        <button class="btn btn--glass" type="button" data-signout>${esc(t("acct.signOut"))}</button>
      </nav>
    </section>

    <div data-welcome-slot></div>
    <div class="acct-grid">
      ${rewardsOn() ? `
      <section class="acct-points glass" aria-labelledby="pts-h">
        <h2 id="pts-h">${STAR}${esc(t("acct.points"))}</h2>
        <p class="acct-points__n"><strong>${loyal.balance.toLocaleString(locale)}</strong> <span>${esc(t("rewards.pts"))}</span></p>
        <p class="acct-muted">${esc(t(loyal.live ? "acct.worth" : "acct.estimate", { v: m(valueOf(loyal.balance)) }))}</p>
        ${next ? `<div class="acct-bar" role="progressbar" aria-valuemin="0" aria-valuemax="${rules.redeemPoints}" aria-valuenow="${loyal.balance % rules.redeemPoints}" data-p="${progress}"><span></span></div>
        <p class="acct-muted acct-small">${esc(t("acct.toNext", { n: next - loyal.balance, v: m(valueOf(rules.redeemPoints)) }))}</p>` : ""}
        ${loyal.live ? "" : pendingNote()}
      </section>` : ""}

      <section class="acct-profile glass" aria-labelledby="pf-h" id="datos">
        <h2 id="pf-h">${esc(t("acct.profile"))}</h2>
        <div data-view>
          <dl>
            ${row(t("acct.name"), [c.firstName, c.lastName].filter(Boolean).join(" ") || (c.displayName?.includes("@") ? "" : c.displayName))}
            ${row(t("acct.email"), c.emailAddress?.emailAddress)}
            ${row(t("acct.phone"), c.phoneNumber?.phoneNumber)}
            ${rewardsOn() ? row(t("acct.birthday"), c.birthday?.value ? bday(c.birthday.value) : t("acct.birthdayAdd", { n: rules.birthdayBonus || 0 })) : ""}
          </dl>
          <button class="acct-link" type="button" data-edit-profile>${esc(t("acct.editProfile"))} →</button>
        </div>
        <form class="acct-form" data-profile-form hidden novalidate>
          <div class="acct-form__row">
            ${field("firstName", t("acct.f.firstName"), c.firstName, { autocomplete: "given-name", required: true })}
            ${field("lastName", t("acct.f.lastName"), c.lastName, { autocomplete: "family-name" })}
          </div>
          ${rewardsOn() ? `<label class="acct-field"><span>${esc(t("acct.birthday"))}</span>
            <input class="input" type="date" name="birthday" autocomplete="bday" value="${esc(c.birthday?.value || "")}" max="${new Date().toISOString().slice(0, 10)}"${c.birthday?.value ? " disabled" : ""}></label>
            <p class="acct-muted acct-small">${esc(t(c.birthday?.value ? "acct.birthdayLocked" : "acct.birthdayNote", { n: rules.birthdayBonus || 0 }))}</p>` : ""}
          <p class="acct-muted acct-small">${esc(t("acct.emailNote"))}</p>
          <p class="acct-form__err" role="alert" hidden></p>
          <div class="acct-form__btns">
            <button class="btn btn--primary" type="submit">${esc(t("acct.save"))}</button>
            <button class="btn btn--glass" type="button" data-cancel>${esc(t("acct.cancel"))}</button>
          </div>
        </form>
      </section>
    </div>

    ${rewardsOn() ? `
    <section class="acct-section" aria-labelledby="rd-h" id="canjear">
      <h2 id="rd-h">${esc(t("acct.redeem"))}</h2>
      <div class="rw-tiers">${tiers.map((p) => {
        const ready = loyal.live && loyal.balance >= p;
        return `
        <div class="rw-tier glass${ready ? " is-ready" : ""}">
          <strong>${p.toLocaleString(locale)}</strong><span>${esc(t("rewards.pts"))}</span><em>= ${m(valueOf(p))}</em>
          ${ready && loyal.canRedeem
            ? `<button class="btn btn--primary btn--sm" type="button" data-redeem="${p}">${esc(t("acct.redeemBtn"))}</button>`
            : `<small>${esc(loyal.live ? (ready ? t("acct.ready") : t("acct.missing", { n: p - loyal.balance })) : t("acct.soon"))}</small>`}
        </div>`;
      }).join("")}</div>
      <div class="acct-coupon glass" data-coupon hidden></div>
      ${loyal.codes?.length ? `<h3 class="acct-sub">${esc(t("acct.myCoupons"))}</h3><ul class="acct-codes">${loyal.codes.map((k) => `<li class="glass"><code>${esc(k.code)}</code><span>${esc(m(k.value))}</span><small>${esc(date(k.date))}</small></li>`).join("")}</ul>` : ""}
      <p class="acct-muted acct-small">${esc(t(loyal.canRedeem ? "acct.redeemHowLive" : "acct.redeemHow"))}</p>
    </section>

    <section class="acct-section" aria-labelledby="hi-h">
      <h2 id="hi-h">${esc(t("acct.history"))}</h2>
      ${loyal.history.length ? `<ul class="acct-history glass">${loyal.history.map((h) => `
        <li><span>${esc(moveText(h))}<small>${esc(date(h.date))}</small></span>
          <strong class="${h.points < 0 ? "is-neg" : ""}">${h.points < 0 ? "−" : "+"}${Math.abs(h.points).toLocaleString(locale)}${h.estimate ? "*" : ""}</strong></li>`).join("")}</ul>
        ${loyal.history.some((h) => h.estimate) ? `<p class="acct-muted acct-small">${esc(t("acct.estimateNote"))}</p>` : ""}`
        : `<p class="acct-muted">${esc(t("acct.noHistory"))}</p>`}
    </section>` : ""}

    <section class="acct-section" aria-labelledby="or-h" id="pedidos">
      <h2 id="or-h">${esc(t("acct.orders"))}</h2>
      ${orders.length ? `<ul class="acct-orders">${orders.map(order).join("")}</ul>`
        : `<div class="acct-empty glass"><p>${esc(t("acct.noOrders"))}</p><a class="btn btn--primary" href="catalogo.html">${esc(t("nav.ctaCatalog"))}</a></div>`}
    </section>

    <section class="acct-section" aria-labelledby="ad-h" id="direcciones">
      <div class="acct-section__head">
        <h2 id="ad-h">${PIN}${esc(t("acct.addresses"))}</h2>
        <button class="btn btn--glass" type="button" data-add-address>+ ${esc(t("acct.addAddress"))}</button>
      </div>
      <div data-address-form-slot></div>
      ${addresses(c)}
    </section>`;
}

const bday = (v) => new Date(`${v}T12:00:00`).toLocaleDateString(locale, { day: "numeric", month: "long" });
function moveText(h) {
  if (h.type === "order") return t("acct.purchase", { n: h.label || "" });
  if (h.type === "refund") return t("acct.mv.refundOf", { n: h.label || "" });
  if (h.type === "redeem") return t("acct.mv.redeem", { code: h.code || "" });
  if (h.type === "refund-failed") return t("acct.mv.refundFailed", { n: h.label || "" });
  if (h.type === "signup-revoked") return t("acct.mv.signupRevoked", { n: h.label || "" });
  return t("acct.mv." + (["signup", "birthday", "expired"].includes(h.type) ? h.type : "adjust"));
}

const row = (k, v) => (v ? `<div><dt>${esc(k)}</dt><dd>${esc(v)}</dd></div>` : "");

function field(name, label, value = "", { type = "text", autocomplete = "", required = false, wide = false } = {}) {
  const id = `f-${name}-${Math.random().toString(36).slice(2, 7)}`;
  return `<label class="acct-field${wide ? " acct-field--wide" : ""}" for="${id}"><span>${esc(label)}${required ? " *" : ""}</span>
    <input class="input" id="${id}" name="${name}" type="${type}" value="${esc(value || "")}"${autocomplete ? ` autocomplete="${autocomplete}"` : ""}${required ? " required" : ""}></label>`;
}

// ---------- Perfil ----------
function bindProfile(box) {
  const sec = box.querySelector("#datos");
  if (!sec) return;
  const view = sec.querySelector("[data-view]"), form = sec.querySelector("[data-profile-form]");
  sec.querySelector("[data-edit-profile]").addEventListener("click", () => { view.hidden = true; form.hidden = false; form.elements.firstName.focus(); });
  form.querySelector("[data-cancel]").addEventListener("click", () => { form.hidden = true; view.hidden = false; });
  form.addEventListener("submit", (e) => {
    e.preventDefault();
    const input = { firstName: form.elements.firstName.value.trim(), lastName: form.elements.lastName.value.trim() };
    if (!input.firstName) return showErr(form, t("acct.required"));
    const b = form.elements.birthday;
    const extra = b && !b.disabled && b.value ? () => saveBirthday(state.customer.id, b.value) : null;
    save(form, M_PROFILE, { input }, "customerUpdate", box, "acct.savedProfile", extra);
  });
}

// ---------- Direcciones ----------
function addresses(c) {
  const list = c.addresses?.nodes || [];
  if (!list.length) return `<div class="acct-empty glass" data-no-address><p>${esc(t("acct.noAddresses"))}</p></div>`;
  const def = c.defaultAddress?.id;
  const sorted = [...list].sort((a, b) => (b.id === def) - (a.id === def));
  return `<ul class="acct-addresses">${sorted.map((a) => `
    <li class="acct-address glass" data-id="${esc(a.id)}">
      ${a.id === def ? `<span class="acct-badge">${esc(t("acct.default"))}</span>` : ""}
      <p>${(a.formatted || []).map(esc).join("<br>")}</p>
      ${a.phoneNumber ? `<p class="acct-muted acct-small">${esc(a.phoneNumber)}</p>` : ""}
      <div class="acct-address__btns">
        <button class="acct-link" type="button" data-edit-address>${esc(t("acct.edit"))}</button>
        ${a.id !== def ? `<button class="acct-link" type="button" data-default-address>${esc(t("acct.makeDefault"))}</button>` : ""}
        <button class="acct-link acct-link--danger" type="button" data-delete-address>${esc(t("acct.delete"))}</button>
      </div>
    </li>`).join("")}</ul>`;
}

function addressForm(a = null) {
  const cc = a?.territoryCode || "MX";
  const isDefault = !a || a.id === state.customer.defaultAddress?.id;
  return `<form class="acct-form acct-address-form glass" novalidate>
    <h3>${esc(t(a ? "acct.editAddress" : "acct.addAddress"))}</h3>
    <div class="acct-form__row">
      ${field("firstName", t("acct.f.firstName"), a ? a.firstName : state.customer.firstName, { autocomplete: "given-name", required: true })}
      ${field("lastName", t("acct.f.lastName"), a ? a.lastName : state.customer.lastName, { autocomplete: "family-name", required: true })}
      ${field("address1", t("acct.f.address1"), a?.address1, { autocomplete: "address-line1", required: true, wide: true })}
      ${field("address2", t("acct.f.address2"), a?.address2, { autocomplete: "address-line2", wide: true })}
      ${field("zip", t("acct.f.zip"), a?.zip, { autocomplete: "postal-code", required: true })}
      ${field("city", t("acct.f.city"), a?.city, { autocomplete: "address-level2", required: true })}
      <label class="acct-field"><span>${esc(t("acct.f.country"))} *</span>
        <select class="input" name="territoryCode" autocomplete="country">${Object.keys(ZONES).map((k) =>
          `<option value="${k}"${k === cc ? " selected" : ""}>${esc(COUNTRY_NAMES[k][lang])}</option>`).join("")}</select></label>
      <label class="acct-field"><span>${esc(t("acct.f.zone"))} *</span>
        <select class="input" name="zoneCode" autocomplete="address-level1">${zoneOptions(cc, a?.zoneCode)}</select></label>
      ${field("phoneNumber", t("acct.f.phone"), a?.phoneNumber, { type: "tel", autocomplete: "tel" })}
      ${field("company", t("acct.f.company"), a?.company, { autocomplete: "organization" })}
    </div>
    <label class="check acct-check"><input type="checkbox" name="def"${isDefault ? " checked" : ""}><span class="check__box" aria-hidden="true"></span><span>${esc(t("acct.setDefault"))}</span></label>
    <p class="acct-form__err" role="alert" hidden></p>
    <div class="acct-form__btns">
      <button class="btn btn--primary" type="submit">${esc(t("acct.save"))}</button>
      <button class="btn btn--glass" type="button" data-cancel>${esc(t("acct.cancel"))}</button>
    </div>
  </form>`;
}

function zoneOptions(cc, current = "") {
  const zones = ZONES[cc] || [];
  const extra = current && !zones.some(([k]) => k === current) ? [[current, current]] : [];
  return `<option value="">${esc(t("acct.f.choose"))}</option>` +
    [...extra, ...zones].map(([k, n]) => `<option value="${esc(k)}"${k === current ? " selected" : ""}>${esc(n)}</option>`).join("");
}

function bindAddresses(box) {
  const sec = box.querySelector("#direcciones");
  if (!sec) return;
  const slot = sec.querySelector("[data-address-form-slot]");
  const list = state.customer.addresses?.nodes || [];

  const open = (a, where) => {
    sec.querySelectorAll(".acct-address-form").forEach((f) => f.remove());
    sec.querySelectorAll(".acct-address").forEach((li) => (li.hidden = false));
    where.insertAdjacentHTML(a ? "afterend" : "afterbegin", addressForm(a));
    const form = a ? where.nextElementSibling : where.firstElementChild;
    if (a) where.hidden = true;
    form.elements.territoryCode.addEventListener("change", (e) => { form.elements.zoneCode.innerHTML = zoneOptions(e.target.value); });
    form.querySelector("[data-cancel]").addEventListener("click", () => { form.remove(); if (a) where.hidden = false; });
    form.addEventListener("submit", (e) => {
      e.preventDefault();
      const f = form.elements, v = (k) => f[k].value.trim();
      const address = { firstName: v("firstName"), lastName: v("lastName"), address1: v("address1"), address2: v("address2"),
        zip: v("zip"), city: v("city"), territoryCode: v("territoryCode"), zoneCode: v("zoneCode"), phoneNumber: v("phoneNumber"), company: v("company") };
      if (["firstName", "lastName", "address1", "zip", "city", "territoryCode", "zoneCode"].some((k) => !address[k])) return showErr(form, t("acct.required"));
      if (!address.phoneNumber) delete address.phoneNumber;
      const def = f.def.checked;
      if (a) save(form, M_EDIT, { id: a.id, address, def }, "customerAddressUpdate", box, "acct.savedAddress");
      else save(form, M_ADD, { address, def }, "customerAddressCreate", box, "acct.savedAddress");
    });
    form.elements.firstName.focus();
  };

  sec.querySelector("[data-add-address]").addEventListener("click", () => open(null, slot));
  sec.querySelectorAll(".acct-address").forEach((li) => {
    const a = list.find((x) => x.id === li.dataset.id);
    li.querySelector("[data-edit-address]").addEventListener("click", () => open(a, li));
    li.querySelector("[data-default-address]")?.addEventListener("click", (e) => {
      e.target.disabled = true;
      save(li, M_EDIT, { id: a.id, def: true }, "customerAddressUpdate", box, "acct.savedAddress");
    });
    const del = li.querySelector("[data-delete-address]");
    del.addEventListener("click", () => {
      if (!del.dataset.sure) { del.dataset.sure = "1"; del.textContent = t("acct.deleteSure"); setTimeout(() => { delete del.dataset.sure; del.textContent = t("acct.delete"); }, 4000); return; }
      del.disabled = true;
      save(li, M_DEL, { id: a.id }, "customerAddressDelete", box, "acct.deletedAddress");
    });
  });
}

// Ejecuta una mutación; si sale bien, recarga los datos y muestra un aviso breve.
async function save(el, mutation, vars, field, box, okKey, after = null) {
  const btn = el.querySelector?.("[type=submit]");
  if (btn) { btn.disabled = true; btn.dataset.label = btn.textContent; btn.textContent = t("acct.saving"); }
  try {
    const data = await customerQuery(mutation, vars);
    const errs = data?.[field]?.userErrors || [];
    if (errs.length) throw new Error(errs.map((x) => x.message).join(" · "));
    if (after) await after();
    const y = scrollY;
    await load(box);
    scrollTo(0, y);
    toast(t(okKey));
  } catch (e) {
    console.warn(e);
    if (e.message === "signed-out") { box.innerHTML = signedOut(t("acct.expired")); bind(box); return; }
    if (el.tagName === "FORM") showErr(el, e.message || t("error.load")); else toast(e.message || t("error.load"));
    if (btn) { btn.disabled = false; btn.textContent = btn.dataset.label; }
    el.querySelectorAll?.("button[disabled]").forEach((b) => (b.disabled = false));
  }
}

function showErr(form, msg) {
  const p = form.querySelector(".acct-form__err");
  p.textContent = msg; p.hidden = false;
}

function toast(msg) {
  let el = $("#acct-toast");
  if (!el) { document.body.insertAdjacentHTML("beforeend", `<div id="acct-toast" class="acct-toast glass" role="status" aria-live="polite"></div>`); el = $("#acct-toast"); }
  el.textContent = msg; el.classList.add("is-on");
  clearTimeout(el._t); el._t = setTimeout(() => el.classList.remove("is-on"), 3200);
}

// ---------- Pedidos ----------
// Reembolso de un pedido. Con tarjeta, Shopify lo deja "pendiente" hasta que el banco lo confirma y mientras tanto
// el pedido sigue como PAID, por eso se mira movimiento por movimiento. null = sin reembolso.
function refundOf(o) {
  const tx = o.transactions || [];
  const sum = (kinds, statuses) => tx.filter((x) => kinds.includes(x.kind) && statuses.includes(x.status))
    .reduce((s, x) => s + Number(x.transactionAmount?.presentmentMoney?.amount || 0), 0);
  const paid = sum(["SALE", "CAPTURE"], ["SUCCESS"]), pending = sum(["REFUND"], ["PENDING"]);
  const amount = sum(["REFUND"], ["SUCCESS"]) + pending;
  if (!amount) return o.financialStatus === "REFUNDED" ? { full: true, pending: false, paid: 0, amount: 0 } : null;
  return { paid, amount, pending: pending > 0, full: o.financialStatus === "REFUNDED" || (paid > 0 && amount >= paid - 0.005) };
}
const refundKey = (r) => (r.pending ? "refunding" : r.full ? "refunded" : "refundPart");

const statusOf = (o) => (o.cancelledAt || o.financialStatus === "VOIDED" ? "cancelled" : refundOf(o)?.full ? refundKey(refundOf(o))
  : o.fulfillmentStatus === "FULFILLED" ? "sent" : o.fulfillmentStatus === "PARTIALLY_FULFILLED" ? "partial" : "processing");

function order(o) {
  const items = o.lineItems?.nodes || [];
  const status = statusOf(o), r = refundOf(o);
  const badge = (s) => `<span class="acct-status acct-status--${s}">${esc(t("acct.st." + s))}</span>`;
  // Reembolsado completo: Shopify deja el total en $0; se muestra lo que se pagó.
  const total = r?.full && r.paid ? r.paid : o.totalPrice.amount;
  return `<li class="acct-order glass" data-order="${esc(o.id)}">
    <div class="acct-order__head">
      <strong>${esc(o.name)}</strong><span class="acct-muted">${esc(date(o.processedAt))}</span>
      ${badge(status)}${r && refundKey(r) !== status ? badge(refundKey(r)) : ""}
      <strong class="acct-order__total">${esc(m(total, o.totalPrice.currencyCode))}</strong>
    </div>
    <div class="acct-order__items">${items.map((i) => `<span class="acct-item">${i.image?.url
      ? `<img src="${esc(img(i.image.url, 120))}" alt="" loading="lazy" decoding="async">` : ""}<span>${esc(i.title)}${i.quantity > 1 ? ` ×${i.quantity}` : ""}</span></span>`).join("")}</div>
    <button class="acct-link" type="button" aria-expanded="false" data-order-toggle>${esc(t("acct.track"))} →</button>
    <div class="acct-order__detail" hidden></div>
  </li>`;
}

function bindOrders(box) {
  box.querySelectorAll("[data-order]").forEach((li) => {
    const btn = li.querySelector("[data-order-toggle]"), panel = li.querySelector(".acct-order__detail");
    btn.addEventListener("click", async () => {
      const open = btn.getAttribute("aria-expanded") === "true";
      btn.setAttribute("aria-expanded", String(!open));
      btn.textContent = `${t(open ? "acct.track" : "acct.hideDetail")} ${open ? "→" : "↑"}`;
      panel.hidden = open;
      if (open || panel.dataset.loaded) return;
      panel.innerHTML = `<p class="acct-muted">${esc(t("common.loading"))}</p>`;
      try {
        const { order: o } = await customerQuery(ORDER, { id: li.dataset.order });
        panel.innerHTML = orderDetail(o);
        panel.dataset.loaded = "1";
      } catch (e) { console.warn(e); panel.innerHTML = `<p class="acct-muted">${esc(t("error.load"))}</p>`; }
    });
  });
}

const SHIP = ["CONFIRMED", "IN_TRANSIT", "OUT_FOR_DELIVERY", "DELIVERED"];
function orderDetail(o) {
  const status = statusOf(o), r = refundOf(o), cur = o.totalPrice.currencyCode;
  const fl = (o.fulfillments?.nodes || []).filter((f) => f.status !== "CANCELLED");
  const latest = fl.map((f) => f.latestShipmentStatus).filter(Boolean);
  const reached = status === "cancelled" ? -1 : Math.max(fl.length ? 1 : 0, ...latest.map((s) => SHIP.indexOf(s) + 1).filter((n) => n > 0));
  const steps = ["ordered", "sent", "transit", "delivered"];
  const codes = (o.discountApplications?.nodes || []).map((d) => d.code).filter(Boolean);
  const tracking = fl.flatMap((f) => f.trackingInformation || []).filter((x) => x.number || x.url);
  const eta = fl.map((f) => f.estimatedDeliveryAt).filter(Boolean)[0];

  return `
    ${r ? `<p class="acct-notice">${esc(t(r.pending ? "acct.refundPending" : r.full ? "acct.refundDone" : "acct.refundPartDone", { v: m(r.amount, cur) }))}</p>` : ""}
    ${status === "cancelled" ? `<p class="acct-notice">${esc(t("acct.st.cancelled"))}</p>` : r?.full ? "" : `
    <ol class="acct-steps" aria-label="${esc(t("acct.progress"))}">${steps.map((s, i) => `<li class="${i <= reached ? "is-done" : ""}">${esc(t("acct.step." + s))}</li>`).join("")}</ol>
    ${eta ? `<p class="acct-muted acct-small">${esc(t("acct.eta", { d: date(eta) }))}</p>` : ""}`}
    ${tracking.length ? `<div class="acct-tracking">${tracking.map((x) => `<p><strong>${esc(x.company || t("acct.carrier"))}</strong> · ${esc(x.number || "")}
      ${x.url ? ` <a class="acct-link" href="${esc(x.url)}" target="_blank" rel="noopener noreferrer">${esc(t("acct.trackCarrier"))} ↗</a>` : ""}</p>`).join("")}</div>` : ""}
    <ul class="acct-lines">${(o.lineItems?.nodes || []).map((i) => `<li>
      ${i.image?.url ? `<img src="${esc(img(i.image.url, 160))}" alt="" loading="lazy" decoding="async">` : `<span class="acct-lines__ph"></span>`}
      <span><strong>${esc(i.title)}</strong>${i.variantTitle ? `<small>${esc(i.variantTitle)}</small>` : ""}<small>${esc(t("acct.qty", { n: i.quantity }))}</small></span>
      <span>${esc(mv(i.totalPrice))}</span></li>`).join("")}</ul>
    <div class="acct-order__cols">
      ${o.shippingAddress ? `<div><h3>${esc(t("acct.shipTo"))}</h3><p>${(o.shippingAddress.formatted || []).map(esc).join("<br>")}</p>
        ${o.shippingLine?.title ? `<p class="acct-muted acct-small">${esc(o.shippingLine.title)}</p>` : ""}</div>` : ""}
      <dl class="acct-totals">
        ${r?.paid ? `
        <div><dt>${esc(t("acct.paid"))}</dt><dd>${esc(m(r.paid, cur))}</dd></div>
        <div><dt>${esc(t(r.pending ? "acct.st.refunding" : "acct.refunded"))}</dt><dd>−${esc(m(r.amount, cur))}</dd></div>
        <div class="acct-totals__sum"><dt>${esc(t("acct.total"))}</dt><dd>${esc(m(Math.max(0, r.paid - r.amount), cur))}</dd></div>` : `
        ${o.subtotal ? `<div><dt>${esc(t("acct.subtotal"))}</dt><dd>${esc(mv(o.subtotal))}</dd></div>` : ""}
        ${codes.length ? `<div><dt>${esc(t("acct.discount"))}</dt><dd>${esc(codes.join(", "))}</dd></div>` : ""}
        <div><dt>${esc(t("acct.shipping"))}</dt><dd>${esc(mv(o.totalShipping))}</dd></div>
        ${o.totalTax && Number(o.totalTax.amount) ? `<div><dt>${esc(t("acct.tax"))}</dt><dd>${esc(mv(o.totalTax))}</dd></div>` : ""}
        ${Number(o.totalRefunded?.amount) ? `<div><dt>${esc(t("acct.refunded"))}</dt><dd>−${esc(mv(o.totalRefunded))}</dd></div>` : ""}
        <div class="acct-totals__sum"><dt>${esc(t("acct.total"))}</dt><dd>${esc(mv(o.totalPrice))}</dd></div>`}
      </dl>
    </div>
    <p class="acct-muted acct-small">${esc(t("acct.help"))}</p>`;
}

// ---------- Canje ----------
function bindRedeem(box) {
  const out = box.querySelector("[data-coupon]");
  box.querySelectorAll("[data-redeem]").forEach((b) => b.addEventListener("click", async () => {
    const pts = Number(b.dataset.redeem);
    box.querySelectorAll("[data-redeem]").forEach((x) => (x.disabled = true));
    b.textContent = t("acct.saving");
    try {
      const r = await redeemPoints(pts);
      out.hidden = false;
      out.innerHTML = `<p>${esc(t("acct.couponReady", { v: m(r.value) }))}</p><code>${esc(r.code)}</code>
        <p class="acct-muted acct-small">${esc(t("acct.couponHow"))}</p>`;
      const html = out.innerHTML;
      try { await load(box); } catch (e) { console.warn(e); return; }
      const o = $("[data-coupon]", box);
      if (o) { o.hidden = false; o.innerHTML = html; o.scrollIntoView?.({ block: "center" }); }
    } catch (e) {
      console.warn(e);
      toast(e.message === "not-enough" ? t("acct.notEnough") : t("acct.redeemError"));
      box.querySelectorAll("[data-redeem]").forEach((x) => (x.disabled = false));
      b.textContent = t("acct.redeemBtn");
    }
  }));
}
