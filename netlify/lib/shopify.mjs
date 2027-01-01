// Utilidades compartidas de CR Rewards para las funciones de Netlify.
// Variables de entorno (Netlify > Site configuration > Environment variables):
//   SHOPIFY_SHOP           8k2p6g-v1.myshopify.com
//   SHOPIFY_CLIENT_ID      ID de cliente de la app "CR Rewards" (dev.shopify.com)
//   SHOPIFY_CLIENT_SECRET  Secreto de esa app (NO subirlo al repositorio)
import { createHmac, timingSafeEqual } from "node:crypto";

export const SHOP = process.env.SHOPIFY_SHOP || "8k2p6g-v1.myshopify.com";
export const API = "2025-10";
export const NS = "loyalty";
// Colección automática de Shopify "Sin venta relámpago (para cupones)": todo el catálogo menos la colección
// ventas-relampago. Los cupones (bienvenida y puntos) se aplican solo a estos productos, así nunca se juntan
// con el 15% de venta relámpago, pero sí valen para el resto del carrito.
export const COUPON_COLLECTION = process.env.COUPON_COLLECTION_ID || "gid://shopify/Collection/365752549553";

// Reglas: deben coincidir con CONFIG.rewards en js/config.js.
export const RULES = {
  pointsPerUnit: Number(process.env.REWARDS_POINTS_PER_UNIT || 0.1), // 1 punto por cada $10
  redeemPoints: Number(process.env.REWARDS_REDEEM_POINTS || 100),    // cada 100 puntos…
  redeemValue: Number(process.env.REWARDS_REDEEM_VALUE || 50),       // …valen $50
  signupBonus: Number(process.env.REWARDS_SIGNUP || 100),
  birthdayBonus: Number(process.env.REWARDS_BIRTHDAY || 200),
  welcomePercent: Number(process.env.WELCOME_PERCENT || 10),        // % de descuento en la primera compra (0 = apagado)
  maxRedeem: 10,
  historyMax: 100,
};
export const pointsFor = (amount) => Math.max(0, Math.floor(Number(amount || 0) * RULES.pointsPerUnit));

export const json = (status, body) => new Response(JSON.stringify(body), {
  status, headers: { "Content-Type": "application/json", "Cache-Control": "no-store" },
});

// ---------- Admin API (client credentials; token de 24 h en caché) ----------
let admin = { token: null, exp: 0 };
async function adminToken() {
  if (admin.token && admin.exp > Date.now()) return admin.token;
  const res = await fetch(`https://${SHOP}/admin/oauth/access_token`, {
    method: "POST", headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({ grant_type: "client_credentials", client_id: process.env.SHOPIFY_CLIENT_ID, client_secret: process.env.SHOPIFY_CLIENT_SECRET }),
  });
  if (!res.ok) throw new Error(`admin token ${res.status} ${await res.text()}`);
  const j = await res.json();
  admin = { token: j.access_token, exp: Date.now() + (j.expires_in - 300) * 1000 };
  return admin.token;
}
export async function adminQuery(query, variables = {}) {
  const res = await fetch(`https://${SHOP}/admin/api/${API}/graphql.json`, {
    method: "POST", headers: { "Content-Type": "application/json", "X-Shopify-Access-Token": await adminToken() },
    body: JSON.stringify({ query, variables }),
  });
  const j = await res.json();
  if (!res.ok || j.errors) throw new Error(JSON.stringify(j.errors || res.status));
  return j.data;
}

// ---------- Cliente a partir de su token de la Customer Account API ----------
// El navegador manda el token de su sesión; Shopify confirma quién es. Devuelve el gid del cliente o null.
let capiUrl;
export async function customerFromToken(token) {
  if (!token) return null;
  capiUrl ||= (await (await fetch(`https://${SHOP}/.well-known/customer-account-api`)).json()).graphql_api;
  const res = await fetch(capiUrl, {
    method: "POST", headers: { "Content-Type": "application/json", Authorization: token },
    body: JSON.stringify({ query: "{ customer { id } }" }),
  });
  if (!res.ok) return null;
  const j = await res.json();
  return j.data?.customer?.id || null;
}

// ---------- Saldo e historial de un cliente ----------
const READ = `query R($id: ID!) { customer(id: $id) { id
  points: metafield(namespace: "${NS}", key: "points") { value compareDigest }
  log: metafield(namespace: "${NS}", key: "history") { value } } }`;
const SET = `mutation S($m: [MetafieldsSetInput!]!) { metafieldsSet(metafields: $m) { userErrors { field message code } } }`;

export async function readLoyalty(customerId) {
  const { customer } = await adminQuery(READ, { id: customerId });
  if (!customer) return null;
  let history = [];
  try { history = JSON.parse(customer.log?.value || "[]"); } catch {}
  return { id: customer.id, balance: Number(customer.points?.value || 0), digest: customer.points?.compareDigest ?? null, history: Array.isArray(history) ? history : [] };
}

export async function writeLoyalty(id, balance, digest, history, extra = []) {
  const m = [
    { ownerId: id, namespace: NS, key: "points", type: "number_integer", value: String(Math.max(0, Math.round(balance))), compareDigest: digest },
    { ownerId: id, namespace: NS, key: "history", type: "json", value: JSON.stringify(history.slice(0, RULES.historyMax)) },
    ...extra,
  ];
  const r = await adminQuery(SET, { m });
  return r.metafieldsSet.userErrors;
}

// ---------- Descuento de bienvenida (primera compra) ----------
// Metacampo del cliente loyalty.welcome (JSON): { status, code, discountId, percent, date, order }
//   status: "creating" (apartado) · "ready" (cupón activo) · "used" (lo usó) · "expired" (pagó su primera compra sin usarlo)
const W_READ = `query W($id: ID!) { customer(id: $id) { id numberOfOrders
  welcome: metafield(namespace: "${NS}", key: "welcome") { value compareDigest } } }`;
export async function readWelcome(customerId) {
  const { customer } = await adminQuery(W_READ, { id: customerId });
  if (!customer) return null;
  let data = null;
  try { data = JSON.parse(customer.welcome?.value || "null"); } catch {}
  return { id: customer.id, orders: Number(customer.numberOfOrders || 0), data, digest: customer.welcome?.compareDigest ?? null, exists: !!customer.welcome };
}
// digest: undefined = escribe siempre · texto = solo si nadie lo cambió desde que se leyó
export async function writeWelcome(customerId, data, digest) {
  const m = { ownerId: customerId, namespace: NS, key: "welcome", type: "json", value: JSON.stringify(data) };
  if (digest !== undefined) m.compareDigest = digest;
  const r = await adminQuery(SET, { m: [m] });
  return r.metafieldsSet.userErrors;
}

// Suma (o resta) puntos con un movimiento en el historial. Reintenta si otro proceso escribió al mismo tiempo.
// dedupe(history) → true si el movimiento ya existe (los webhooks pueden llegar repetidos).
export async function addPoints(customerId, entry, dedupe = () => false, extra = []) {
  for (let i = 0; i < 4; i++) {
    const cur = await readLoyalty(customerId);
    if (!cur) return { skipped: "no-customer" };
    if (dedupe(cur.history)) return { skipped: "duplicate" };
    const balance = Math.max(0, cur.balance + entry.points);
    const errs = await writeLoyalty(cur.id, balance, cur.digest, [{ ...entry, date: entry.date || new Date().toISOString() }, ...cur.history], extra);
    if (!errs.length) return { balance };
    if (!errs.some((e) => /digest|stale|compare/i.test(`${e.code} ${e.message}`))) throw new Error(JSON.stringify(errs));
  }
  throw new Error("retry-exhausted");
}

// ---------- Puntos de un pedido reembolsado ----------
// Deja los puntos del pedido como corresponde a lo que el cliente pagó de verdad (pagado − reembolsado).
// Cuenta también los reembolsos "pendientes": con tarjeta, Shopify crea el reembolso al momento pero el banco lo
// confirma días después. Si al final el reembolso falla, los puntos regresan.
// Calcula contra el historial, así que se puede llamar las veces que sea sin restar doble.
const ORDER_MONEY = `query O($id: ID!) { order(id: $id) { id name displayFinancialStatus customer { id }
  transactions(first: 100) { kind status amountSet { shopMoney { amount } } } } }`;

export function refundMoves(order, history) {
  const oid = String(order.id).split("/").pop();
  const sum = (kinds, statuses) => order.transactions.filter((x) => kinds.includes(x.kind) && statuses.includes(x.status))
    .reduce((s, x) => s + Number(x.amountSet?.shopMoney?.amount || 0), 0);
  const paid = sum(["SALE", "CAPTURE"], ["SUCCESS"]);
  const refunded = sum(["REFUND"], ["SUCCESS", "PENDING"]);
  const full = order.displayFinancialStatus === "REFUNDED" || (paid > 0 && refunded >= paid - 0.005);
  const mine = (h) => h.order === oid || (!h.order && h.type === "refund" && h.label === order.name);
  const net = (types) => history.filter((h) => types.includes(h.type) && mine(h)).reduce((s, h) => s + Number(h.points || 0), 0);
  const moves = [];

  const bought = history.find((h) => h.type === "order" && mine(h));
  if (bought) {
    const target = full ? 0 : refunded > 0 ? Math.min(bought.points, pointsFor(paid - refunded)) : bought.points;
    const delta = target - net(["order", "refund", "refund-failed"]);
    if (delta) moves.push({ type: delta < 0 ? "refund" : "refund-failed", order: oid, label: order.name, points: delta });
  }
  // Bono de bienvenida: se quita si se reembolsa completo el pedido que lo dio.
  const bonus = history.find((h) => h.type === "signup" && mine(h));
  if (bonus) {
    const delta = (full ? 0 : bonus.points) - net(["signup", "signup-revoked", "signup-restored"]);
    if (delta) moves.push({ type: delta < 0 ? "signup-revoked" : "signup-restored", order: oid, label: order.name, points: delta });
  }
  return moves;
}

export async function settleRefund(orderId) {
  const { order } = await adminQuery(ORDER_MONEY, { id: orderId });
  if (!order?.customer) return { skipped: "guest" };
  for (let i = 0; i < 4; i++) {
    const cur = await readLoyalty(order.customer.id);
    if (!cur) return { skipped: "no-customer" };
    const moves = refundMoves(order, cur.history);
    if (!moves.length) return { skipped: "up-to-date" };
    const date = new Date().toISOString();
    const balance = Math.max(0, cur.balance + moves.reduce((s, m) => s + m.points, 0));
    const errs = await writeLoyalty(cur.id, balance, cur.digest, [...moves.map((m) => ({ ...m, date })), ...cur.history]);
    if (!errs.length) return { balance, moves: moves.length };
    if (!errs.some((e) => /digest|stale|compare/i.test(`${e.code} ${e.message}`))) throw new Error(JSON.stringify(errs));
  }
  throw new Error("retry-exhausted");
}

// Repaso diario: pedidos con reembolso que cambiaron en los últimos días (por si un aviso de Shopify no llegó).
export async function settleRecentRefunds(days = 7) {
  const since = new Date(Date.now() - days * 864e5).toISOString();
  let after = null, fixed = 0;
  do {
    const { orders } = await adminQuery(`query L($q: String!, $after: String) { orders(first: 100, query: $q, after: $after) {
      pageInfo { hasNextPage endCursor } nodes { id refunds(first: 1) { id } } } }`, { q: `updated_at:>='${since}'`, after });
    for (const o of orders.nodes) if (o.refunds.length) {
      try { if ((await settleRefund(o.id)).moves) fixed++; } catch (e) { console.warn("reembolso", o.id, e); }
    }
    after = orders.pageInfo.hasNextPage ? orders.pageInfo.endCursor : null;
  } while (after);
  return fixed;
}

// ---------- Firma de webhooks ----------
export function validWebhook(raw, hmac) {
  if (!hmac || !process.env.SHOPIFY_CLIENT_SECRET) return false;
  const digest = createHmac("sha256", process.env.SHOPIFY_CLIENT_SECRET).update(raw, "utf8").digest();
  const given = Buffer.from(hmac, "base64");
  return given.length === digest.length && timingSafeEqual(given, digest);
}

// ---------- Suscripciones de webhooks de la app ----------
export const TOPICS = ["ORDERS_PAID", "REFUNDS_CREATE", "ORDER_TRANSACTIONS_CREATE"];
export async function ensureWebhooks(baseUrl) {
  const url = `${baseUrl.replace(/\/$/, "")}/api/rewards/webhook`;
  const { webhookSubscriptions } = await adminQuery(`{ webhookSubscriptions(first: 50) { nodes { id topic uri } } }`);
  const have = webhookSubscriptions.nodes;
  const done = [];
  for (const topic of TOPICS) {
    if (have.some((w) => w.topic === topic && w.uri === url)) continue;
    const r = await adminQuery(`mutation W($t: WebhookSubscriptionTopic!, $u: String!) {
      webhookSubscriptionCreate(topic: $t, webhookSubscription: { uri: $u, format: JSON }) { webhookSubscription { id } userErrors { message } } }`, { t: topic, u: url });
    done.push({ topic, errors: r.webhookSubscriptionCreate.userErrors });
  }
  // Quita suscripciones viejas: las que apuntan a otra URL (por ejemplo, si cambias de dominio)
  // y las de temas que ya no se usan (customers/create, ahora el bono llega con la primera compra).
  for (const w of have) if (/\/api\/rewards\/webhook$/.test(w.uri || "") && (!TOPICS.includes(w.topic) || w.uri !== url)) {
    await adminQuery(`mutation D($id: ID!) { webhookSubscriptionDelete(id: $id) { userErrors { message } } }`, { id: w.id });
  }
  return { url, created: done };
}
