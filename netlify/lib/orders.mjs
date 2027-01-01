// Pedidos de salida de inventario.html (registro interno, no son pedidos de Shopify).
//   kind "local": venta fuera de la página (mostrador, WhatsApp…) → resta el stock una sola vez.
//   kind "web":   comprobante de un pedido de la tienda en línea → NO toca el stock (Shopify ya lo restó).
//                 Lleva el número de pedido de Shopify solo como referencia escrita.
// Dónde se guarda: metacampos privados de la instalación de la app "CR Rewards" (namespace "pedidos"),
// un metacampo JSON por mes (m2027-01) y un contador de folios (seq). No necesita base de datos ni permisos extra.
import { adminQuery } from "./shopify.mjs";
import { Fail, userErrors, location } from "./inventory.mjs";

const NS = "pedidos";
const TZ = "America/Monterrey";
const MAX_LINES = 200;

export const monthKey = (d = new Date()) => {
  const p = Object.fromEntries(new Intl.DateTimeFormat("en-CA", { timeZone: TZ, year: "numeric", month: "2-digit" }).formatToParts(d).map((x) => [x.type, x.value]));
  return `m${p.year}-${p.month}`;
};
const validMonth = (k) => /^m\d{4}-(0[1-9]|1[0-2])$/.test(k);

let appId = null;
async function read(keys) {
  const fields = keys.map((k, i) => `f${i}: metafield(namespace: "${NS}", key: "${k}") { value compareDigest }`).join("\n");
  const { currentAppInstallation: a } = await adminQuery(`{ currentAppInstallation { id ${fields} } }`);
  appId = a.id;
  return Object.fromEntries(keys.map((k, i) => {
    let v = null;
    try { v = a[`f${i}`] ? JSON.parse(a[`f${i}`].value) : null; } catch {}
    return [k, { value: v, digest: a[`f${i}`]?.compareDigest ?? null }];
  }));
}
// Escribe con compareDigest: si otro dispositivo guardó al mismo tiempo, regresa false y se reintenta.
async function write(entries) {
  const m = entries.map(([key, value, digest]) => ({ ownerId: appId, namespace: NS, key, type: "json", value: JSON.stringify(value), compareDigest: digest }));
  const r = await adminQuery(`mutation S($m: [MetafieldsSetInput!]!) { metafieldsSet(metafields: $m) { userErrors { message code } } }`, { m });
  const errs = r.metafieldsSet.userErrors;
  if (errs.some((e) => /digest|stale|compare/i.test(`${e.code} ${e.message}`))) return false;
  if (errs.length) throw new Error(JSON.stringify(errs));
  return true;
}
// Lee un mes, aplica change(list) y guarda. change devuelve el resultado (o undefined si no hay nada que guardar).
async function update(month, change, { bumpSeq = false } = {}) {
  for (let i = 0; i < 5; i++) {
    const s = await read(bumpSeq ? [month, "seq"] : [month]);
    const list = s[month].value?.list || [];
    const seq = Number(s.seq?.value?.n || 0);
    const out = change(list, seq);
    if (out === undefined) return null;
    if (out.existing) return out.existing;
    const entries = [[month, { list }, s[month].digest]];
    if (bumpSeq) entries.push(["seq", { n: seq + 1 }, s.seq.digest]);
    if (await write(entries)) return out.order;
  }
  throw new Fail(409, { error: "busy" });
}

const money = (v) => { const n = Number(String(v ?? "").replace(/[$,\s]/g, "")); return Number.isFinite(n) && n >= 0 ? Math.round(n * 100) / 100 : null; };
const text = (v, n) => String(v ?? "").trim().slice(0, n);
const PAYMENTS = new Set(["efectivo", "tarjeta", "transferencia", "mixto", "otro", ""]);

// Crea el pedido. key = id que genera el navegador para que un doble clic no lo guarde (ni reste) dos veces.
export async function createOrder(body, { onStock } = {}) {
  const kind = body.kind === "web" ? "web" : "local";
  const key = text(body.key, 64);
  if (!/^[\w-]{8,64}$/.test(key)) throw new Fail(400, { error: "input" });
  const lines = (Array.isArray(body.lines) ? body.lines : []).slice(0, MAX_LINES).map((l) => ({
    inventoryItemId: text(l.inventoryItemId, 80), variantId: text(l.variantId, 80),
    product: text(l.product, 200), variant: text(l.variant, 120), barcode: text(l.barcode, 64),
    price: money(l.price), qty: Math.trunc(Number(l.qty)),
  }));
  if (!lines.length) throw new Fail(400, { error: "empty" });
  if (lines.some((l) => !l.inventoryItemId.startsWith("gid://shopify/InventoryItem/") || !l.product || l.price === null || !(l.qty >= 1 && l.qty <= 999)))
    throw new Fail(400, { error: "input" });
  const subtotal = Math.round(lines.reduce((s, l) => s + l.price * l.qty, 0) * 100) / 100;
  const discount = Math.min(subtotal, money(body.discount) || 0);
  const payment = PAYMENTS.has(body.payment) ? body.payment : "";
  const num = text(body.shopifyOrder, 30).replace(/^#+/, "").trim();
  const shopifyOrder = num ? `#${num}` : "";
  if (kind === "web" && !shopifyOrder) throw new Fail(400, { error: "shopify-order" });

  const month = monthKey();
  const order = await update(month, (list, seq) => {
    const dup = list.find((o) => o.key === key);
    if (dup) return { existing: dup };
    const o = {
      id: `P-${String(seq + 1).padStart(5, "0")}`, key, month, at: new Date().toISOString(), kind,
      shopifyOrder, customer: text(body.customer, 120), phone: text(body.phone, 30), payment, note: text(body.note, 500),
      lines, subtotal, discount, total: Math.round((subtotal - discount) * 100) / 100,
      stock: kind === "local" ? "pending" : "none", status: "ok", by: text(body.by, 40),
    };
    list.unshift(o);
    return { order: o };
  }, { bumpSeq: true });
  if (order.stock !== "pending") { const { key: _k, ...o } = order; return o; }
  return applyStock(order, -1, onStock);
}

// Mueve varias piezas en un solo ajuste de Shopify (rápido aunque el pedido tenga muchos renglones).
// changes: Map inventoryItemId → delta. Devuelve { after: { item: disponible }, errors: [] }.
async function adjustMany(changes, ref) {
  const l = await location();
  const ids = [...changes.keys()];
  const { nodes } = await adminQuery(`query N($ids: [ID!]!, $loc: ID!) { nodes(ids: $ids) { ... on InventoryItem { id tracked
    inventoryLevel(locationId: $loc) { quantities(names: ["available"]) { quantity } } } } }`, { ids, loc: l.id });
  const before = {};
  for (const n of nodes.filter(Boolean)) {
    if (!n.tracked) userErrors((await adminQuery(`mutation T($id: ID!) { inventoryItemUpdate(id: $id, input: { tracked: true }) { userErrors { message } } }`, { id: n.id })).inventoryItemUpdate.userErrors);
    if (!n.inventoryLevel) userErrors((await adminQuery(`mutation A($i: ID!, $l: ID!) { inventoryActivate(inventoryItemId: $i, locationId: $l) { userErrors { message } } }`, { i: n.id, l: l.id })).inventoryActivate.userErrors);
    before[n.id] = n.inventoryLevel?.quantities?.[0]?.quantity ?? 0;
  }
  const missing = ids.filter((id) => !(id in before));
  const list = ids.filter((id) => id in before).map((id) => ({ delta: changes.get(id), inventoryItemId: id, locationId: l.id }));
  const after = {};
  if (list.length) {
    const r = await adminQuery(`mutation J($input: InventoryAdjustQuantitiesInput!) { inventoryAdjustQuantities(input: $input) { userErrors { message } } }`,
      { input: { reason: "correction", name: "available", referenceDocumentUri: ref, changes: list } });
    userErrors(r.inventoryAdjustQuantities.userErrors);
    for (const c of list) after[c.inventoryItemId] = before[c.inventoryItemId] + c.delta;
  }
  return { after, missing };
}

// Resta (sign -1) o regresa (sign +1) las piezas del pedido y guarda el resultado en el registro.
// onStock(after) = avisar a Mercado Libre de las cantidades nuevas.
async function applyStock(order, sign, onStock) {
  const changes = new Map();
  for (const l of order.lines) changes.set(l.inventoryItemId, (changes.get(l.inventoryItemId) || 0) + sign * l.qty);
  let after = {}, errors = [];
  try {
    const r = await adjustMany(changes, `gid://cr-supplements/Pedido/${order.id}`);
    after = r.after;
    errors = r.missing.map((id) => `${order.lines.find((l) => l.inventoryItemId === id)?.product || id}: ya no existe en Shopify`);
    if (onStock && Object.keys(after).length) await onStock(after).catch(() => {});
  } catch (e) { errors = [e.body?.detail || e.message]; }
  const done = Object.keys(after).length;
  const stock = sign < 0 ? (errors.length ? (done ? "partial" : "failed") : "applied") : (errors.length ? "return-failed" : "returned");
  const saved = await update(order.month, (list) => {
    const o = list.find((x) => x.id === order.id);
    if (!o) return undefined;
    o.stock = stock;
    if (sign < 0) o.stockItems = Object.keys(after); // lo que sí se restó (para regresarlo si se cancela)
    if (errors.length) o.stockErrors = errors.slice(0, 20); else delete o.stockErrors;
    return { order: o };
  });
  const { key, ...out } = saved || order;
  return { ...out, after };
}

// Reintenta restar un pedido que quedó pendiente o falló (por ejemplo, si Shopify no respondió).
export async function retryStock(id, month, { onStock } = {}) {
  if (!validMonth(month)) throw new Fail(400, { error: "input" });
  const s = await read([month]);
  const o = (s[month].value?.list || []).find((x) => x.id === id);
  if (!o) throw new Fail(404, { error: "not-found" });
  if (o.kind !== "local" || o.status !== "ok" || !["pending", "failed"].includes(o.stock)) throw new Fail(409, { error: "not-pending" });
  return applyStock(o, -1, onStock);
}

// Pedidos de varios meses (from/to = "m2027-01"). Máximo 24 meses por consulta.
export async function listOrders(from, to) {
  const now = monthKey();
  to = validMonth(to) ? to : now; from = validMonth(from) ? from : to;
  if (from > to) [from, to] = [to, from];
  const keys = [];
  let [y, m] = to.slice(1).split("-").map(Number);
  while (keys.length < 24) {
    const k = `m${y}-${String(m).padStart(2, "0")}`;
    keys.push(k);
    if (k <= from) break;
    if (--m === 0) { m = 12; y--; }
  }
  const s = await read(keys);
  return { months: keys, orders: keys.flatMap((k) => (s[k].value?.list || []).map(({ key, ...o }) => o)) };
}

// Cancela: queda en el historial tachado; si era venta fuera de la página y ya había restado, regresa las piezas.
export async function cancelOrder(id, month, reason, { onStock } = {}) {
  if (!validMonth(month) || !/^P-\d+$/.test(String(id))) throw new Fail(400, { error: "input" });
  let wasApplied = false;
  const order = await update(month, (list) => {
    const o = list.find((x) => x.id === id);
    if (!o) throw new Fail(404, { error: "not-found" });
    if (o.status === "cancelled") return { existing: o };
    wasApplied = o.stock === "applied" || o.stock === "partial";
    o.status = "cancelled"; o.cancelledAt = new Date().toISOString(); o.cancelReason = text(reason, 200);
    if (wasApplied) o.stock = "returning";
    return { order: o };
  });
  if (!wasApplied) { const { key: _k, ...o } = order; return o; }
  const done = new Set(order.stockItems || order.lines.map((l) => l.inventoryItemId));
  return applyStock({ ...order, lines: order.lines.filter((l) => done.has(l.inventoryItemId)) }, +1, onStock);
}
