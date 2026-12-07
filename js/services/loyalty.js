// Saldo de puntos del cliente. El saldo REAL lo lleva la app de lealtad que se instale en Shopify (Joy, Charm, etc.).
// Aquí solo se lee, según CONFIG.loyalty.provider:
//   "none"      → aún no hay app: la página muestra un estimado (no es saldo) y avisa que el programa está por activarse.
//   "metafield" → la app guarda el saldo en un metacampo del cliente (namespace/key en CONFIG.loyalty.metafield).
//                 En Shopify: Configuración > Datos personalizados > Clientes > ese metacampo > activar acceso de "Customer Account API".
// Para otra app con API propia, agrega aquí un caso nuevo que devuelva el mismo formato.
import { CONFIG } from "../config.js";
import { pointsFor } from "./rewards.js";

const L = CONFIG.loyalty || { provider: "none" };
export const loyaltyProvider = () => L.provider || "none";
export const loyaltyMetafield = () => L.metafield || { namespace: "loyalty", key: "points" };

// customer = respuesta de la consulta de cuenta (incluye "points" y "orders").
// Devuelve { live, balance, history: [{ label, date, points, estimate }] }.
export function loyaltyFrom(customer) {
  const orders = customer?.orders?.nodes || [];
  const history = orders
    .filter((o) => !/REFUNDED|VOIDED/.test(o.financialStatus || ""))
    .map((o) => ({ label: o.name, date: o.processedAt, points: pointsFor(o.totalPrice?.amount), estimate: true }));

  if (loyaltyProvider() === "metafield" && customer?.points?.value != null) {
    const raw = customer.points.value;
    let balance = Number(raw);
    if (Number.isNaN(balance)) { try { balance = Number(JSON.parse(raw).balance ?? JSON.parse(raw).points); } catch { balance = 0; } }
    return { live: true, balance: balance || 0, history };
  }
  return { live: false, balance: history.reduce((s, h) => s + h.points, 0), history };
}
