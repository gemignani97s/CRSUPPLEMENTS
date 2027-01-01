// 15% de venta relámpago en la página (el descuento real es automático en Shopify y se cobra en carrito/pago).
// Lo llena js/ui/flashSale.js con TODOS los productos de la colección (no solo los 3 del día).
// Precio en página = precio de Shopify × (1 − 15%), redondeado a centavos, igual que el carrito.
import { CONFIG } from "../config.js";

const RATE = (CONFIG.flashSale?.percent ?? 15) / 100;
let handles = null;

export function setFlashHandles(set) {
  handles = set;
  document.dispatchEvent(new CustomEvent("flash:ready"));
}
/** 0.15 si el producto recibe el 15% automático, 0 si no (o si aún no se sabe). */
export const flashOff = (handle) => (handles && handles.has(handle) ? RATE : 0);
/** Precio ya con el 15% si aplica. */
export const flashPrice = (amount, handle) => {
  const r = flashOff(handle), n = Number(amount);
  return r ? Math.round(n * (1 - r) * 100) / 100 : n;
};
