// Utilidades compartidas de CR Rewards para las funciones de Netlify.
// Variables de entorno (Netlify > Site configuration > Environment variables):
//   SHOPIFY_SHOP           8k2p6g-v1.myshopify.com
//   SHOPIFY_CLIENT_ID      ID de cliente de la app "CR Rewards" (dev.shopify.com)
//   SHOPIFY_CLIENT_SECRET  Secreto de esa app (NO subirlo al repositorio)
import { createHmac, timingSafeEqual } from "node:crypto";

export const SHOP = process.env.SHOPIFY_SHOP || "8k2p6g-v1.myshopify.com";
export const API = "2025-10";
export const NS = "loyalty";

// Reglas: deben coincidir con CONFIG.rewards en js/config.js.
export const RULES = {
  pointsPerUnit: Number(process.env.REWARDS_POINTS_PER_UNIT || 0.1), // 1 punto por cada $10
  redeemPoints: Number(process.env.REWARDS_REDEEM_POINTS || 100),    // cada 100 puntos…
  redeemValue: Number(process.env.REWARDS_REDEEM_VALUE || 50),       // …valen $50
  signupBonus: Number(process.env.REWARDS_SIGNUP || 100),
  birthdayBonus: Number(process.env.REWARDS_BIRTHDAY || 200),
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

// ---------- Firma de webhooks ----------
export function validWebhook(raw, hmac) {
  if (!hmac || !process.env.SHOPIFY_CLIENT_SECRET) return false;
  const digest = createHmac("sha256", process.env.SHOPIFY_CLIENT_SECRET).update(raw, "utf8").digest();
  const given = Buffer.from(hmac, "base64");
  return given.length === digest.length && timingSafeEqual(given, digest);
}

// ---------- Suscripciones de webhooks de la app ----------
export const TOPICS = ["ORDERS_PAID", "REFUNDS_CREATE"];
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
