import { shopify } from "../api/client.js";
import * as Q from "../api/queries.js";
import { emit } from "../utils/hooks.js";
import { store } from "../utils/storage.js";
import { country } from "../utils/i18n.js";

const KEY = "cartId";
let cart = null;
const listeners = new Set();
const notify = () => listeners.forEach((fn) => fn(cart));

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
    if (d.cart) cart = d.cart; else store.del(KEY); // expiró o ya se pagó
  } catch (e) { console.warn("No se pudo recuperar el carrito:", e); } // un fallo de red no borra el carrito
  // Si cambió el país/moneda, el carrito existente se actualiza al nuevo contexto
  if (cart && cart.buyerIdentity?.countryCode !== country) {
    try { apply((await shopify(Q.CART_BUYER, { cartId: cart.id, countryCode: country })).cartBuyerIdentityUpdate); }
    catch (e) { console.warn(e); }
  }
  notify();
}

export async function addItem(variantId, quantity = 1) {
  const lines = [{ merchandiseId: variantId, quantity }];
  const d = cart
    ? (await shopify(Q.CART_ADD, { cartId: cart.id, lines })).cartLinesAdd
    : (await shopify(Q.CART_CREATE, { lines })).cartCreate;
  const c = apply(d);
  emit("cart:add", { variantId, quantity, cart: c });
}

export async function updateLine(id, quantity) {
  if (quantity < 1) return removeLine(id);
  apply((await shopify(Q.CART_UPDATE, { cartId: cart.id, lines: [{ id, quantity }] })).cartLinesUpdate);
}

export async function removeLine(id) {
  apply((await shopify(Q.CART_REMOVE, { cartId: cart.id, lineIds: [id] })).cartLinesRemove);
  emit("cart:remove", { id });
}

export function goToCheckout() {
  if (!cart) return;
  emit("checkout:start", { cart });
  location.href = cart.checkoutUrl;
}
