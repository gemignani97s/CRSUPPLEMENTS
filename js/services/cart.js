import { shopify } from "../api/client.js";
import * as Q from "../api/queries.js";
import { emit } from "../utils/hooks.js";
import { store } from "../utils/storage.js";
import { country, t } from "../utils/i18n.js";
import { isSignedIn, customerQuery, session } from "./customerAuth.js";
import { welcomeOn, claimWelcome } from "./welcome.js";

const KEY = "cartId";
let cart = null;
const listeners = new Set();
const notify = () => listeners.forEach((fn) => fn(cart));

// Avisos de existencias que se muestran arriba del carrito (p. ej. "se agotó antes de que pagaras").
let notices = [];
export const getCartNotices = () => notices;
const nameOf = (m) => m.product.title + (m.title && m.title !== "Default Title" ? ` (${m.title})` : "");
const qtyOf = (variantId) => (cart?.lines.nodes || []).filter((l) => l.merchandise.id === variantId).reduce((n, l) => n + l.quantity, 0);
/** La pieza ya no se puede comprar (Shopify deja la línea en el carrito, a veces con cantidad 0). */
export const isGone = (l) => !l.merchandise.availableForSale || l.quantity < 1;
/** Piezas que quedan en la tienda; Infinity si Shopify no lleva la cuenta de ese producto. */
export const stockOf = (l) => (l.merchandise.quantityAvailable > 0 ? l.merchandise.quantityAvailable : Infinity);

export function onCartChange(fn) { listeners.add(fn); fn(cart); }
export const getCurrentCart = () => cart;

function apply(result) {
  if (result.userErrors?.length) throw new Error(result.userErrors[0].message);
  cart = result.cart;
  store.set(KEY, cart.id);
  notify();
  return cart;
}

export async function initCart() {
  const id = store.get(KEY);
  if (!id) return;
  try {
    const d = await shopify(Q.CART_GET, { id });
    if (d.cart) cart = d.cart; else { cart = null; store.del(KEY); } // expiró o ya se pagó
  } catch (e) { console.warn("No se pudo recuperar el carrito:", e); } // un fallo de red no borra el carrito
  // Si cambió el país/moneda, el carrito existente se actualiza al nuevo contexto
  if (cart && cart.buyerIdentity?.countryCode !== country) {
    try { apply((await shopify(Q.CART_BUYER, { cartId: cart.id, countryCode: country })).cartBuyerIdentityUpdate); }
    catch (e) { console.warn(e); }
  }
  notify();
}

// Shopify no marca error si no hay suficientes piezas: agrega las que puede (o ninguna) y solo lo avisa.
// Por eso se compara el carrito antes y después; si no entró ninguna pieza, se lanza un error con el motivo.
export async function addItem(variantId, quantity = 1) {
  const before = qtyOf(variantId);
  notices = [];
  const lines = [{ merchandiseId: variantId, quantity }];
  const d = cart
    ? (await shopify(Q.CART_ADD, { cartId: cart.id, lines })).cartLinesAdd
    : (await shopify(Q.CART_CREATE, { lines })).cartCreate;
  const c = apply(d);
  const added = qtyOf(variantId) - before;
  if (added < quantity) {
    const line = c.lines.nodes.find((l) => l.merchandise.id === variantId);
    if (added < 1) {
      const soldOut = !line || isGone(line);
      if (line && soldOut) await removeLine(line.id).catch(() => {});
      throw Object.assign(new Error(t(soldOut ? "cart.soldOutNow" : "cart.allInCart")), { soldOut });
    }
    notices = [t("cart.trimmed", { p: nameOf(line.merchandise), n: line.quantity })];
    notify();
  }
  emit("cart:add", { variantId, quantity: added, cart: c });
}

export async function updateLine(id, quantity) {
  if (quantity < 1) return removeLine(id);
  notices = [];
  apply((await shopify(Q.CART_UPDATE, { cartId: cart.id, lines: [{ id, quantity }] })).cartLinesUpdate);
}

export async function removeLine(id) {
  apply((await shopify(Q.CART_REMOVE, { cartId: cart.id, lineIds: [id] })).cartLinesRemove);
  emit("cart:remove", { id });
}

// Si el cliente inició sesión en "Mi cuenta", el checkout lo reconoce: llena su correo y direcciones y la compra
// queda ligada a su cuenta (así suma puntos). Si algo falla, se paga igual como invitado.
// Justo antes de pagar: pide el carrito al momento, quita lo que se agotó y ajusta cantidades.
// Regresa true si algo cambió (el cliente debe verlo antes de seguir). La última palabra la tiene Shopify al cobrar.
async function checkStock() {
  const d = await shopify(Q.CART_GET, { id: cart.id });
  if (!d.cart) { cart = null; store.del(KEY); notices = [t("cart.expired")]; notify(); return true; } // ya se pagó o venció
  cart = d.cart;
  const gone = cart.lines.nodes.filter(isGone), less = cart.lines.nodes.filter((l) => !isGone(l) && l.quantity > stockOf(l));
  if (!gone.length && !less.length) return false;
  const msgs = [...gone.map((l) => t("cart.gone", { p: nameOf(l.merchandise) })),
    ...less.map((l) => t("cart.trimmed", { p: nameOf(l.merchandise), n: stockOf(l) }))];
  if (less.length) apply((await shopify(Q.CART_UPDATE, { cartId: cart.id, lines: less.map((l) => ({ id: l.id, quantity: stockOf(l) })) })).cartLinesUpdate);
  if (gone.length) apply((await shopify(Q.CART_REMOVE, { cartId: cart.id, lineIds: gone.map((l) => l.id) })).cartLinesRemove);
  notices = msgs;
  notify();
  return true;
}

// Regresa false si no se fue a pagar porque cambiaron las existencias (quien llama abre el carrito para mostrarlo).
export async function goToCheckout() {
  if (!cart) return false;
  notices = [];
  try { if (await checkStock()) return false; }
  catch (e) { console.warn("existencias:", e); } // sin respuesta: se sigue, el checkout de Shopify vuelve a validar
  emit("checkout:start", { cart });
  try {
    if (isSignedIn()) {
      await customerQuery("{ customer { id } }"); // renueva el token si venció
      const token = session()?.access;
      if (token) apply((await shopify(Q.CART_BUYER_CUSTOMER, { cartId: cart.id, countryCode: country, token })).cartBuyerIdentityUpdate);
    }
  } catch (e) { console.warn("checkout sin sesión:", e); }
  // 10% de bienvenida: si es su primera compra, su cupón personal se agrega solo (se suma a los códigos que ya tenga).
  if (isSignedIn() && welcomeOn()) {
    try {
      const w = await claimWelcome();
      const have = (cart.discountCodes || []).map((d) => d.code);
      if (w?.status === "ready" && w.code && !have.some((c) => c.toUpperCase() === w.code.toUpperCase())) {
        apply((await shopify(Q.CART_DISCOUNTS, { cartId: cart.id, codes: [...have, w.code] })).cartDiscountCodesUpdate);
      }
    } catch (e) { console.warn("bienvenida:", e); }
  }
  location.href = cart.checkoutUrl;
  return true;
}
