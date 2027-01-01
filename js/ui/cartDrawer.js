import { $, $$, money, esc } from "../utils/format.js";
import { t } from "../utils/i18n.js";
import { pointsFor } from "../services/rewards.js";
import { onCartChange, updateLine, removeLine, goToCheckout, initCart, getCartNotices, isGone, stockOf } from "../services/cart.js";
import { isSignedIn, signIn } from "../services/customerAuth.js";
import { welcomeOn, welcomePercent, welcomeDoneHere, cachedWelcome } from "../services/welcome.js";

// Aviso del 10% de bienvenida: invitado → "inicia sesión"; con sesión y cupón activo → "se aplica al pagar".
function welcomeLine() {
  if (!welcomeOn()) return "";
  const n = welcomePercent();
  if (isSignedIn()) return cachedWelcome()?.status === "ready" ? `<p class="welcome-cart">✓ ${esc(t("welcome.cartIn", { n }))}</p>` : "";
  if (welcomeDoneHere()) return "";
  return `<p class="welcome-cart">${esc(t("welcome.cartOut", { n }))} <button type="button" data-welcome-signin>${esc(t("welcome.cartSignIn"))}</button></p>`;
}

let lastFocus = null;
export function openCart() {
  lastFocus = document.activeElement;
  document.body.classList.add("cart-open");
  $("#close-cart")?.focus({ preventScroll: true });
}
export function closeCart() {
  if (!document.body.classList.contains("cart-open")) return;
  document.body.classList.remove("cart-open");
  lastFocus?.focus?.({ preventScroll: true });
}

function trapTab(e) {
  const f = $$("button, a[href]", $("#cart-drawer")).filter((el) => !el.disabled);
  if (!f.length) return;
  const first = f[0], last = f[f.length - 1];
  if (e.shiftKey && document.activeElement === first) { e.preventDefault(); last.focus(); }
  else if (!e.shiftKey && document.activeElement === last) { e.preventDefault(); first.focus(); }
}

export function initCartDrawer() {
  document.body.insertAdjacentHTML("beforeend", `
    <div class="overlay" id="cart-overlay"></div>
    <aside class="drawer glass" id="cart-drawer" role="dialog" aria-modal="true" aria-labelledby="cart-title">
      <header class="drawer__head"><h2 id="cart-title">${esc(t("cart.title"))}</h2>
        <button class="btn btn--icon" id="close-cart" type="button" aria-label="${esc(t("cart.close"))}">✕</button></header>
      <div class="drawer__body" id="cart-lines"></div>
      <footer class="drawer__foot" id="cart-foot"></footer>
    </aside>`);
  $("#close-cart").onclick = closeCart;
  $("#cart-overlay").onclick = closeCart;
  document.addEventListener("keydown", (e) => {
    if (e.key === "Escape") closeCart();
    if (e.key === "Tab" && document.body.classList.contains("cart-open")) trapTab(e);
  });
  onCartChange(render);
  // Si regresa del pago con "Atrás", el navegador muestra la página congelada: se vuelve a pedir el carrito.
  addEventListener("pageshow", (e) => { if (e.persisted) initCart(); });
}

async function checkout(e) {
  const btn = e.currentTarget;
  btn.disabled = true; btn.textContent = t("cart.checking");
  let gone = false;
  try { gone = await goToCheckout(); } catch (err) { console.warn(err); }
  if (gone) return; // ya va rumbo al pago
  if (btn.isConnected) { btn.disabled = false; btn.textContent = t("cart.checkout"); }
  $(".cart-notice")?.focus();
}

// Total de la línea ya con descuentos automáticos de Shopify (p. ej. 15% de venta relámpago), con el precio normal tachado.
function lineTotal(l) {
  const m = l.merchandise, full = m.price.amount * l.quantity;
  const paid = Number(l.cost?.totalAmount?.amount ?? full);
  return paid < full - 0.004
    ? `<strong class="line__price">${money(paid, m.price.currencyCode)} <s>${money(full, m.price.currencyCode)}</s></strong>`
    : `<strong>${money(full, m.price.currencyCode)}</strong>`;
}

function render(cart) {
  const lines = cart?.lines.nodes ?? [];
  const notices = getCartNotices();
  const notice = notices.length ? `<div class="cart-notice" role="alert" tabindex="-1">${notices.map((n) => `<p>${esc(n)}</p>`).join("")}</div>` : "";
  $("#cart-lines").innerHTML = notice + (lines.length ? lines.map((l) => {
    const m = l.merchandise;
    const gone = isGone(l), max = stockOf(l);
    return `<div class="line${gone ? " line--gone" : ""}" data-id="${esc(l.id)}">
      <img src="${esc(m.image?.url ?? "")}" alt="">
      <div><a href="producto.html?handle=${esc(m.product.handle)}">${esc(m.product.title)}</a>
        <small>${esc(m.title === "Default Title" ? "" : m.title)}</small>
        ${gone ? `<small class="line__stock">${esc(t("product.soldOut"))}</small>` : l.quantity >= max ? `<small class="line__stock">${esc(t(max === 1 ? "cart.lastOne" : "cart.lastN", { n: max }))}</small>` : ""}
        <div class="qty">
          <button type="button" data-act="dec" aria-label="${esc(t("cart.dec"))}">−</button><span>${l.quantity}</span><button type="button" data-act="inc" aria-label="${esc(t("cart.inc"))}"${gone || l.quantity >= max ? " disabled" : ""}>+</button>
          <button type="button" data-act="rm" class="link">${esc(t("cart.remove"))}</button>
        </div></div>
      ${lineTotal(l)}</div>`;
  }).join("") : `<p class="empty">${esc(t("cart.empty"))}</p>`);

  $("#cart-foot").innerHTML = lines.length ? `
    <div class="subtotal"><span>${esc(t("cart.subtotal"))}</span><strong>${money(cart.cost.subtotalAmount.amount, cart.cost.subtotalAmount.currencyCode)}</strong></div>
    ${pointsFor(cart.cost.subtotalAmount.amount) ? `<p class="earn earn--cart">★ ${esc(t("rewards.cartLine", { n: pointsFor(cart.cost.subtotalAmount.amount) }))} · <a href="recompensas.html">${esc(t("rewards.more"))}</a></p>` : ""}
    ${welcomeLine()}
    ${lines.some((l) => !isGone(l) && l.quantity >= stockOf(l)) ? `<p class="cart-hold">${esc(t("cart.hold"))}</p>` : ""}
    <button class="btn btn--primary btn--block" id="checkout" type="button">${esc(t("cart.checkout"))}</button>` : "";
  $("#checkout")?.addEventListener("click", checkout);
  $("[data-welcome-signin]")?.addEventListener("click", () => signIn(location.pathname + location.search));

  $$(".line").forEach((el) => el.addEventListener("click", (e) => {
    const act = e.target.dataset.act; if (!act) return;
    const line = lines.find((l) => l.id === el.dataset.id);
    if (act === "inc") updateLine(line.id, line.quantity + 1);
    if (act === "dec") updateLine(line.id, line.quantity - 1);
    if (act === "rm") removeLine(line.id);
  }));
}
