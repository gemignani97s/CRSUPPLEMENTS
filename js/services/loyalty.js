// CR Rewards: saldo, historial y canje de puntos del cliente.
// El saldo REAL vive en Shopify, en metacampos del cliente (namespace "loyalty"):
//   points   (número entero)  → saldo; lo mueven las funciones de Netlify (netlify/functions) con la app "CR Rewards"
//   history  (JSON)           → movimientos: compras, reembolsos, bienvenida, cumpleaños, canjes y vencimientos
//   birthday (fecha)          → la pone el cliente en su cuenta; da puntos de cumpleaños
// Los tres deben tener activado el acceso de "Customer Account API" en Shopify (birthday: lectura y escritura).
// CONFIG.loyalty.provider: "metafield" = programa activo · "none" = solo estimados.
import { CONFIG } from "../config.js";
import { pointsFor } from "./rewards.js";
import { customerQuery, session } from "./customerAuth.js";

const L = CONFIG.loyalty || { provider: "none" };
export const loyaltyProvider = () => L.provider || "none";
export const loyaltyMetafield = () => L.metafield || { namespace: "loyalty", key: "points" };
// Ruta de la función de Netlify que canjea puntos (netlify/functions/loyalty.mjs).
const REDEEM_URL = L.redeemUrl || "/api/rewards/redeem";

const parse = (v, d) => { try { return JSON.parse(v) ?? d; } catch { return d; } };

// customer = respuesta de la consulta de cuenta (points, log, orders).
// Devuelve { live, canRedeem, balance, history: [{ type, label, code, date, points, estimate }], codes: [{ code, value, date }] }.
export function loyaltyFrom(customer) {
  const orders = customer?.orders?.nodes || [];
  const live = loyaltyProvider() === "metafield";
  const earned = orders
    .filter((o) => !o.cancelledAt && !/REFUNDED|VOIDED|PENDING|EXPIRED|AUTHORIZED|PARTIALLY_PAID/.test(o.financialStatus || ""))
    .map((o) => ({ type: "order", label: o.name, date: o.processedAt, points: pointsFor(o.totalPrice?.amount), estimate: true }))
    .filter((h) => h.points > 0);

  if (!live) return { live: false, canRedeem: false, balance: earned.reduce((s, h) => s + h.points, 0), history: earned, codes: [] };

  const log = parse(customer?.log?.value, []);
  const list = Array.isArray(log) ? log : [];
  // Movimientos reales: compras, reembolsos, bonos, canjes y vencimientos (los escriben las funciones de Netlify).
  const history = list.map((e) => ({ type: e.type, label: e.label, code: e.code, date: e.date, points: Number(e.points) || 0 }))
    .sort((a, b) => Date.parse(b.date) - Date.parse(a.date));
  const codes = list.filter((e) => e.type === "redeem" && e.code).map((e) => ({ code: e.code, value: e.value, date: e.date }));
  const balance = Math.max(0, Number(customer?.points?.value) || 0);
  return { live: true, canRedeem: true, balance, history, codes };
}

// Cambia puntos por un cupón de un solo uso. Devuelve { code, value, points, balance }.
export async function redeemPoints(points) {
  await customerQuery("{ customer { id } }"); // refresca el token si hace falta
  const res = await fetch(REDEEM_URL, {
    method: "POST",
    headers: { "Content-Type": "application/json", Authorization: session()?.access || "" },
    body: JSON.stringify({ points }),
  });
  const j = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(j.error || `redeem ${res.status}`);
  return j;
}

// Guarda la fecha de cumpleaños del cliente (AAAA-MM-DD) en su metacampo.
export async function saveBirthday(customerId, value) {
  const { namespace } = loyaltyMetafield();
  const d = await customerQuery(`mutation B($m: [MetafieldsSetInput!]!) { metafieldsSet(metafields: $m) { userErrors { field message } } }`,
    { m: [{ ownerId: customerId, namespace, key: "birthday", type: "date", value }] });
  const errs = d?.metafieldsSet?.userErrors || [];
  if (errs.length) throw new Error(errs.map((e) => e.message).join(" · "));
}
