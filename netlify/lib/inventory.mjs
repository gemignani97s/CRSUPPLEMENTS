// Stock de la sucursal en Shopify, compartido por inventario.html (admin.mjs) y la conexión con Mercado Libre.
// Opcional: SHOPIFY_LOCATION_ID (gid://shopify/Location/...) si algún día hay más de una sucursal.
import { adminQuery } from "./shopify.mjs";

export class Fail extends Error { constructor(status, body) { super(body.error); this.status = status; this.body = body; } }
export const userErrors = (errs) => { if (errs?.length) throw new Fail(400, { error: "shopify", detail: errs.map((e) => e.message).join(" · ") }); };

// ---------- Sucursal (una sola: Av. Simón Bolívar) ----------
let loc = null;
export async function location() {
  if (loc) return loc;
  if (process.env.SHOPIFY_LOCATION_ID) return (loc = { id: process.env.SHOPIFY_LOCATION_ID, name: "" });
  const { locations } = await adminQuery(`{ locations(first: 10) { nodes { id name isActive } } }`);
  const list = locations.nodes.filter((l) => l.isActive);
  loc = list.find((l) => /bol[ií]var/i.test(l.name)) || list[0];
  if (!loc) throw new Fail(500, { error: "no-location" });
  return loc;
}

// Suma o resta stock "disponible" en la sucursal. Activa el seguimiento de inventario si hacía falta.
// ref: URI del documento que lo causó (p. ej. gid://mercadolibre/Order/123), queda en el historial de Shopify.
export async function adjustStock(item, delta, { reason, ref } = {}) {
  delta = Math.trunc(Number(delta));
  if (!String(item).startsWith("gid://shopify/InventoryItem/") || !delta || Math.abs(delta) > 9999) throw new Fail(400, { error: "input" });
  const l = await location();
  const { inventoryItem } = await adminQuery(`query I($id: ID!, $loc: ID!) { inventoryItem(id: $id) { id tracked
    inventoryLevel(locationId: $loc) { quantities(names: ["available"]) { quantity } } } }`, { id: item, loc: l.id });
  if (!inventoryItem) throw new Fail(404, { error: "not-found" });
  if (!inventoryItem.tracked) {
    const r = await adminQuery(`mutation T($id: ID!) { inventoryItemUpdate(id: $id, input: { tracked: true }) { userErrors { message } } }`, { id: item });
    userErrors(r.inventoryItemUpdate.userErrors);
  }
  if (!inventoryItem.inventoryLevel) {
    const r = await adminQuery(`mutation A($i: ID!, $l: ID!) { inventoryActivate(inventoryItemId: $i, locationId: $l) { userErrors { message } } }`, { i: item, l: l.id });
    userErrors(r.inventoryActivate.userErrors);
  }
  const before = inventoryItem.inventoryLevel?.quantities?.[0]?.quantity ?? 0;
  const input = { reason: reason || (delta > 0 ? "received" : "correction"), name: "available", changes: [{ delta, inventoryItemId: item, locationId: l.id }] };
  if (ref) input.referenceDocumentUri = ref;
  const r = await adminQuery(`mutation J($input: InventoryAdjustQuantitiesInput!) { inventoryAdjustQuantities(input: $input) {
      inventoryAdjustmentGroup { changes { name quantityAfterChange } } userErrors { message } } }`, { input });
  userErrors(r.inventoryAdjustQuantities.userErrors);
  const after = r.inventoryAdjustQuantities.inventoryAdjustmentGroup?.changes?.find((c) => c.name === "available")?.quantityAfterChange;
  return { available: after ?? before + delta, before };
}
