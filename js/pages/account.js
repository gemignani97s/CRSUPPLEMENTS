// Página "Mi cuenta": perfil, puntos, canje, historial y pedidos del cliente.
import { $, esc, money } from "../utils/format.js";
import { t, currency, locale } from "../utils/i18n.js";
import { CONFIG } from "../config.js";
import { rules, valueOf, rewardsOn } from "../services/rewards.js";
import { authEnabled, isSignedIn, handleCallback, signIn, signOut, customerQuery, rememberName } from "../services/customerAuth.js";
import { loyaltyFrom, loyaltyMetafield } from "../services/loyalty.js";

const QUERY = `query Account($n: Int!, $ns: String!, $key: String!) {
  customer {
    id firstName lastName displayName creationDate
    emailAddress { emailAddress }
    phoneNumber { phoneNumber }
    defaultAddress { formatted(withName: false) }
    points: metafield(namespace: $ns, key: $key) { value }
    orders(first: $n, sortKey: PROCESSED_AT, reverse: true) {
      nodes {
        id name processedAt financialStatus fulfillmentStatus statusPageUrl
        totalPrice { amount currencyCode }
        lineItems(first: 4) { nodes { title quantity image { url } } }
      }
    }
  }
}`;

const STAR = `<svg width="20" height="20" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="m12 2.8 2.8 5.7 6.3.9-4.6 4.4 1.1 6.2L12 17l-5.6 3 1.1-6.2L2.9 9.4l6.3-.9L12 2.8Z"/></svg>`;
const date = (d) => (d ? new Date(d).toLocaleDateString(locale, { day: "numeric", month: "short", year: "numeric" }) : "");
const m = (n, c = currency) => money(n, c);
const img = (url, w) => { try { const u = new URL(url); u.searchParams.set("width", w); return u.toString(); } catch { return ""; } };

export async function init() {
  const box = $("#account");
  let back = null;
  try { back = await handleCallback(); }
  catch (e) { console.warn(e); box.innerHTML = signedOut(t("acct.loginError")); bind(box); return; }
  if (back) { location.replace(back); return; }

  if (!authEnabled() || !isSignedIn()) { box.innerHTML = signedOut(); bind(box); return; }

  box.innerHTML = `<p class="empty" data-i18n="common.loading">${esc(t("common.loading"))}</p>`;
  try {
    const { namespace: ns, key } = loyaltyMetafield();
    const { customer } = await customerQuery(QUERY, { n: 20, ns, key });
    const name = customer.firstName || customer.displayName?.split(" ")[0] || customer.emailAddress?.emailAddress?.split("@")[0] || "";
    rememberName(name);
    box.innerHTML = signedIn(customer, name);
    bind(box);
  } catch (e) {
    console.warn(e);
    box.innerHTML = signedOut(e.message === "signed-out" ? t("acct.expired") : t("error.load"));
    bind(box);
  }
}

function bind(box) {
  box.querySelectorAll("[data-signin]").forEach((b) => b.addEventListener("click", () => signIn("cuenta.html")));
  box.querySelector("[data-signout]")?.addEventListener("click", signOut);
  box.querySelectorAll(".acct-bar").forEach((b) => b.style.setProperty("--p", b.dataset.p));
}

// ---------- Sin sesión ----------
function signedOut(notice = "") {
  const hosted = !authEnabled();
  const cta = hosted
    ? `<a class="btn btn--primary btn--lg" href="${esc(CONFIG.accountUrl)}" rel="noopener">${esc(t("acct.openShopify"))}</a>`
    : `<button class="btn btn--primary btn--lg" type="button" data-signin>${esc(t("account.signIn"))}</button>`;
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
      <p class="lead">${esc(t(hosted ? "acct.leadHosted" : "acct.leadOut"))}</p>
      <div class="hero__ctas">${cta}<a class="btn btn--glass btn--lg" href="recompensas.html">${esc(t("rewards.more"))}</a></div>
    </section>
    <ul class="acct-perks">${perks.map(([h, d]) => `<li class="glass"><strong>${esc(h)}</strong><span>${esc(d)}</span></li>`).join("")}</ul>
    ${rewardsOn() ? pendingNote() : ""}`;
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
      <div class="acct-actions">
        <a class="btn btn--glass" href="${esc(CONFIG.accountUrl)}" rel="noopener">${esc(t("acct.manage"))}</a>
        <button class="btn btn--glass" type="button" data-signout>${esc(t("acct.signOut"))}</button>
      </div>
    </section>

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

      <section class="acct-profile glass" aria-labelledby="pf-h">
        <h2 id="pf-h">${esc(t("acct.profile"))}</h2>
        <dl>
          ${row(t("acct.name"), [c.firstName, c.lastName].filter(Boolean).join(" ") || c.displayName)}
          ${row(t("acct.email"), c.emailAddress?.emailAddress)}
          ${row(t("acct.phone"), c.phoneNumber?.phoneNumber)}
          ${row(t("acct.address"), (c.defaultAddress?.formatted || []).join(", "))}
        </dl>
        <a class="acct-link" href="${esc(CONFIG.accountUrl)}" rel="noopener">${esc(t("acct.edit"))} →</a>
      </section>
    </div>

    ${rewardsOn() ? `
    <section class="acct-section" aria-labelledby="rd-h">
      <h2 id="rd-h">${esc(t("acct.redeem"))}</h2>
      <div class="rw-tiers">${tiers.map((p) => `
        <div class="rw-tier glass${loyal.live && loyal.balance >= p ? " is-ready" : ""}">
          <strong>${p.toLocaleString(locale)}</strong><span>${esc(t("rewards.pts"))}</span><em>= ${m(valueOf(p))}</em>
          <small>${esc(loyal.live ? (loyal.balance >= p ? t("acct.ready") : t("acct.missing", { n: p - loyal.balance })) : t("acct.soon"))}</small>
        </div>`).join("")}</div>
      <p class="acct-muted acct-small">${esc(t("acct.redeemHow"))}</p>
    </section>

    <section class="acct-section" aria-labelledby="hi-h">
      <h2 id="hi-h">${esc(t("acct.history"))}</h2>
      ${loyal.history.length ? `<ul class="acct-history glass">${loyal.history.map((h) => `
        <li><span>${esc(t("acct.purchase", { n: h.label }))}<small>${esc(date(h.date))}</small></span>
          <strong>+${h.points.toLocaleString(locale)}${h.estimate ? "*" : ""}</strong></li>`).join("")}</ul>
        ${loyal.history.some((h) => h.estimate) ? `<p class="acct-muted acct-small">${esc(t("acct.estimateNote"))}</p>` : ""}`
        : `<p class="acct-muted">${esc(t("acct.noHistory"))}</p>`}
    </section>` : ""}

    <section class="acct-section" aria-labelledby="or-h">
      <h2 id="or-h">${esc(t("acct.orders"))}</h2>
      ${orders.length ? `<ul class="acct-orders">${orders.map(order).join("")}</ul>`
        : `<div class="acct-empty glass"><p>${esc(t("acct.noOrders"))}</p><a class="btn btn--primary" href="catalogo.html">${esc(t("nav.ctaCatalog"))}</a></div>`}
    </section>`;
}

const row = (k, v) => (v ? `<div><dt>${esc(k)}</dt><dd>${esc(v)}</dd></div>` : "");

function order(o) {
  const items = o.lineItems?.nodes || [];
  const status = o.fulfillmentStatus === "FULFILLED" ? "sent" : /REFUNDED|VOIDED/.test(o.financialStatus) ? "refunded" : "processing";
  return `<li class="acct-order glass">
    <div class="acct-order__head">
      <strong>${esc(o.name)}</strong><span class="acct-muted">${esc(date(o.processedAt))}</span>
      <span class="acct-status acct-status--${status}">${esc(t("acct.st." + status))}</span>
      <strong class="acct-order__total">${esc(m(o.totalPrice.amount, o.totalPrice.currencyCode))}</strong>
    </div>
    <div class="acct-order__items">${items.map((i) => `<span class="acct-item">${i.image?.url
      ? `<img src="${esc(img(i.image.url, 120))}" alt="" loading="lazy" decoding="async">` : ""}<span>${esc(i.title)}${i.quantity > 1 ? ` ×${i.quantity}` : ""}</span></span>`).join("")}</div>
    ${o.statusPageUrl ? `<a class="acct-link" href="${esc(o.statusPageUrl)}" rel="noopener">${esc(t("acct.track"))} →</a>` : ""}
  </li>`;
}
