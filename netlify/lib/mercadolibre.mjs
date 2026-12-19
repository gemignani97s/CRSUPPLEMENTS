// Mercado Libre ↔ Shopify: el inventario de Shopify manda y Mercado Libre lo copia.
//   · Venta pagada en Mercado Libre  → resta las piezas en Shopify (y si se cancela, las regresa).
//   · Cambio de stock en Shopify (escáner de inventario.html, venta en la tienda, ajuste a mano)
//     → el webhook inventory_levels/update pone esa misma cantidad en la publicación de Mercado Libre.
//
// Variables de entorno en Netlify (las pone Abraham, nunca en el repositorio):
//   ML_CLIENT_ID       App ID de la app creada en developers.mercadolibre.com.mx
//   ML_CLIENT_SECRET   Secret Key de esa app
//   ML_REDIRECT_URI    (opcional) por defecto https://<sitio>/api/ml/callback; debe ser idéntica a la de la app
//
// Dónde se guarda todo: metacampos privados de la instalación de la app "CR Rewards" en Shopify
// (namespace "mercadolibre"), así no se necesita base de datos. Los tokens van cifrados con el secreto de la app de ML.
import { createHash, createHmac, createCipheriv, createDecipheriv, randomBytes, timingSafeEqual } from "node:crypto";
import { adminQuery } from "./shopify.mjs";
import { adjustStock } from "./inventory.mjs";

export const ML_API = "https://api.mercadolibre.com";
export const ML_AUTH = "https://auth.mercadolibre.com.mx/authorization"; // México (MLM)
const NS = "mercadolibre";
const MAX_ORDERS = 300, MAX_LOG = 60;

export const mlReady = () => !!(process.env.ML_CLIENT_ID && process.env.ML_CLIENT_SECRET);
export const redirectUri = (origin) =>
  process.env.ML_REDIRECT_URI || `${(process.env.URL || origin || "").replace(/\/$/, "")}/api/ml/callback`;

export class MlError extends Error { constructor(code, detail) { super(detail || code); this.code = code; this.detail = detail; } }

// ---------- Cifrado de los tokens ----------
const key = (purpose) => createHash("sha256").update(`cr-ml|${purpose}|${process.env.ML_CLIENT_SECRET || ""}`).digest();
function seal(obj) {
  const iv = randomBytes(12), c = createCipheriv("aes-256-gcm", key("tokens"), iv);
  const data = Buffer.concat([c.update(JSON.stringify(obj), "utf8"), c.final()]);
  return [iv, c.getAuthTag(), data].map((b) => b.toString("base64url")).join(".");
}
function unseal(s) {
  try {
    const [iv, tag, data] = String(s).split(".").map((p) => Buffer.from(p, "base64url"));
    const d = createDecipheriv("aes-256-gcm", key("tokens"), iv); d.setAuthTag(tag);
    return JSON.parse(Buffer.concat([d.update(data), d.final()]).toString("utf8"));
  } catch { return null; } // otro secreto (cambió la app) → hay que volver a conectar
}

// ---------- Estado en metacampos de la app ----------
let appId = null;
const FIELDS = ["auth", "links", "orders", "log"];
export async function readState() {
  const { currentAppInstallation: a } = await adminQuery(`{ currentAppInstallation { id
    ${FIELDS.map((k) => `${k}: metafield(namespace: "${NS}", key: "${k}") { value compareDigest }`).join("\n")} } }`);
  appId = a.id;
  const out = { digest: {} };
  for (const k of FIELDS) {
    out.digest[k] = a[k]?.compareDigest ?? null;
    let v = null;
    try { v = a[k] ? JSON.parse(a[k].value) : null; } catch {}
    out[k] = k === "auth" ? (v?.sealed ? unseal(v.sealed) : null) : v;
  }
  out.links ||= { map: {} }; out.links.map ||= {};
  out.orders ||= { list: [] };
  out.log ||= [];
  return out;
}

// entries: { auth?, links?, orders?, log? } · digest: { k: compareDigest } (null = solo si no existe; undefined = siempre)
export async function writeState(entries, digest = {}) {
  if (!appId) await readState();
  const m = Object.entries(entries).map(([k, v]) => {
    const value = k === "auth" ? (v ? { sealed: seal(v) } : { sealed: null }) : v;
    const out = { ownerId: appId, namespace: NS, key: k, type: "json", value: JSON.stringify(value) };
    if (digest[k] !== undefined) out.compareDigest = digest[k];
    return out;
  });
  const r = await adminQuery(`mutation S($m: [MetafieldsSetInput!]!) { metafieldsSet(metafields: $m) { userErrors { message code } } }`, { m });
  const errs = r.metafieldsSet.userErrors;
  if (errs.some((e) => /digest|stale|compare/i.test(`${e.code} ${e.message}`))) return false;
  if (errs.length) throw new Error(JSON.stringify(errs));
  return true;
}

export async function addLog(entry) {
  for (let i = 0; i < 3; i++) {
    const s = await readState();
    const log = [{ at: new Date().toISOString(), ...entry }, ...s.log].slice(0, MAX_LOG);
    if (await writeState({ log }, { log: s.digest.log })) return;
  }
}

// ---------- OAuth (con PKCE) ----------
// state = datos firmados; el code_verifier se deriva del state en el servidor y nunca sale de aquí.
const b64u = (b) => Buffer.from(b).toString("base64url");
const stateKey = () => key(`state|${process.env.ADMIN_PASSWORD || ""}`);
const verifierFor = (nonce) => b64u(createHmac("sha256", stateKey()).update(`pkce|${nonce}`).digest());

export function authorizeUrl(origin) {
  if (!mlReady()) throw new MlError("ml-env");
  const data = b64u(JSON.stringify({ n: b64u(randomBytes(16)), exp: Date.now() + 15 * 60e3 }));
  const state = `${data}.${b64u(createHmac("sha256", stateKey()).update(data).digest())}`;
  const n = JSON.parse(Buffer.from(data, "base64url")).n;
  const challenge = b64u(createHash("sha256").update(verifierFor(n)).digest());
  const p = new URLSearchParams({ response_type: "code", client_id: process.env.ML_CLIENT_ID, redirect_uri: redirectUri(origin),
    state, code_challenge: challenge, code_challenge_method: "S256" });
  return `${ML_AUTH}?${p}`;
}

function checkState(state) {
  const [data, sig] = String(state || "").split(".");
  if (!data || !sig) return null;
  const want = createHmac("sha256", stateKey()).update(data).digest();
  const got = Buffer.from(sig, "base64url");
  if (got.length !== want.length || !timingSafeEqual(got, want)) return null;
  try { const s = JSON.parse(Buffer.from(data, "base64url")); return s.exp > Date.now() ? s : null; } catch { return null; }
}

async function tokenRequest(params) {
  const res = await fetch(`${ML_API}/oauth/token`, {
    method: "POST", headers: { "Content-Type": "application/x-www-form-urlencoded", Accept: "application/json" },
    body: new URLSearchParams({ client_id: process.env.ML_CLIENT_ID, client_secret: process.env.ML_CLIENT_SECRET, ...params }),
  });
  const j = await res.json().catch(() => ({}));
  if (!res.ok) throw new MlError(j.error === "invalid_grant" ? "ml-grant" : "ml-token", `${res.status} ${j.error || ""} ${j.message || ""}`.trim());
  return j;
}
const authFrom = (j, prev = {}) => ({ ...prev, access: j.access_token, refresh: j.refresh_token || prev.refresh,
  exp: Date.now() + (Number(j.expires_in || 21600) - 300) * 1000, user: String(j.user_id ?? prev.user ?? ""), scope: j.scope || prev.scope });

// Paso final del permiso: cambia el code por tokens y guarda la cuenta conectada.
export async function finishAuth(code, state, origin) {
  const s = checkState(state);
  if (!s) throw new MlError("ml-state");
  const j = await tokenRequest({ grant_type: "authorization_code", code, redirect_uri: redirectUri(origin), code_verifier: verifierFor(s.n) });
  let auth = authFrom(j, { connectedAt: new Date().toISOString() });
  const me = await fetch(`${ML_API}/users/me`, { headers: { Authorization: `Bearer ${auth.access}` } }).then((r) => r.json()).catch(() => ({}));
  auth = { ...auth, nick: me.nickname || "", site: me.site_id || "", user: String(me.id || auth.user) };
  await readState();
  await writeState({ auth });
  memo = auth;
  return auth;
}

let memo = null; // tokens en memoria mientras la función siga "caliente"
export async function getAuth({ force = false } = {}) {
  if (!force && memo?.access && memo.exp > Date.now()) return memo;
  const s = await readState();
  if (!s.auth?.refresh) throw new MlError("ml-not-connected");
  if (!force && s.auth.exp > Date.now()) return (memo = s.auth);
  // Renovar. El refresh token sirve UNA vez: se guarda el nuevo solo si nadie lo cambió mientras tanto.
  try {
    const j = await tokenRequest({ grant_type: "refresh_token", refresh_token: s.auth.refresh });
    const auth = authFrom(j, s.auth);
    if (!(await writeState({ auth }, { auth: s.digest.auth }))) {
      const again = await readState(); // otro proceso renovó al mismo tiempo: usar lo que guardó
      if (again.auth?.access && again.auth.exp > Date.now()) return (memo = again.auth);
    }
    return (memo = auth);
  } catch (e) {
    if (e.code === "ml-grant") { // quizá otro proceso ya lo usó; si no, el permiso venció o lo quitaron
      const again = await readState();
      if (again.auth?.access && again.auth.exp > Date.now() && again.auth.refresh !== s.auth.refresh) return (memo = again.auth);
      throw new MlError("ml-not-connected", "El permiso de Mercado Libre venció o fue revocado. Vuelve a conectar la cuenta.");
    }
    throw e;
  }
}

export async function ml(path, { method = "GET", body, retry = true } = {}) {
  const auth = await getAuth();
  const res = await fetch(`${ML_API}${path}`, {
    method, headers: { Authorization: `Bearer ${auth.access}`, Accept: "application/json", ...(body ? { "Content-Type": "application/json" } : {}) },
    body: body ? JSON.stringify(body) : undefined,
  });
  if (res.status === 401 && retry) { await getAuth({ force: true }); return ml(path, { method, body, retry: false }); }
  const j = await res.json().catch(() => ({}));
  if (!res.ok) throw new MlError("ml-api", `${res.status} ${j.message || j.error || ""}`.trim() + (j.cause?.length ? ` · ${j.cause.map((c) => c.message || c.code).join(" · ")}` : ""));
  return j;
}

export async function disconnect() {
  await readState();
  await writeState({ auth: null });
  memo = null;
}

// ---------- Vínculos Shopify ↔ Mercado Libre ----------
// links.map: { "<id numérico del InventoryItem de Shopify>": [{ i: "MLM123", v: 456 (variación, opcional), m: 1 (manual) }] }
const invNum = (gid) => String(gid).split("/").pop();
export const invGid = (n) => `gid://shopify/InventoryItem/${n}`;
export const linksFor = (state, inventoryItemId) => state.links.map[invNum(inventoryItemId)] || [];
export function findLink(state, itemId, variationId) {
  for (const [inv, list] of Object.entries(state.links.map)) {
    if (list.some((l) => l.i === itemId && String(l.v ?? "") === String(variationId ?? ""))) return inv;
  }
  return null;
}

const attr = (attrs, id) => (attrs || []).filter((a) => a.id === id).map((a) => a.value_name).filter(Boolean);
const codesOf = (obj) => [...new Set([obj.seller_custom_field, ...attr(obj.attributes, "SELLER_SKU"),
  ...attr(obj.attributes, "GTIN").flatMap((g) => g.split(/[,\s]+/))].map((c) => String(c || "").trim()).filter(Boolean))];
const varLabel = (v) => (v.attribute_combinations || []).map((a) => a.value_name).filter(Boolean).join(" / ");

// Todas las publicaciones del vendedor (activas, pausadas…) con sus variaciones.
export async function sellerListings() {
  const { user } = await getAuth();
  const ids = [];
  for (let offset = 0; offset < 1000; offset += 100) {
    const r = await ml(`/users/${user}/items/search?limit=100&offset=${offset}`);
    ids.push(...(r.results || []));
    if (offset + 100 >= (r.paging?.total || 0)) break;
  }
  const items = [];
  for (let k = 0; k < ids.length; k += 20) {
    const batch = await ml(`/items?ids=${ids.slice(k, k + 20).join(",")}&include_attributes=all`);
    for (const b of batch) if (b.code === 200 && b.body && b.body.status !== "closed") items.push(b.body);
  }
  // Una fila por cosa que tiene stock propio: la publicación sola o cada variación.
  return items.flatMap((it) => {
    const full = it.shipping?.logistic_type === "fulfillment";
    const base = { i: it.id, title: it.title, status: it.status, link: it.permalink, image: it.thumbnail, full };
    if (it.variations?.length) return it.variations.map((v) => ({ ...base, v: v.id, label: varLabel(v), available: v.available_quantity, codes: codesOf(v).concat(codesOf(it)) }));
    return [{ ...base, v: null, label: "", available: it.available_quantity, codes: codesOf(it) }];
  });
}

// Variantes de Shopify con su SKU, código de barras y stock disponible en la sucursal.
export async function shopifyVariants(locationId) {
  const out = [];
  let after = null;
  do {
    const { productVariants } = await adminQuery(`query V($after: String, $loc: ID!) { productVariants(first: 250, after: $after) {
      pageInfo { hasNextPage endCursor }
      nodes { id title sku barcode product { title status }
        inventoryItem { id tracked inventoryLevel(locationId: $loc) { quantities(names: ["available"]) { quantity } } } } } }`, { after, loc: locationId });
    for (const v of productVariants.nodes) out.push({ inv: invNum(v.inventoryItem.id), sku: (v.sku || "").trim(), barcode: (v.barcode || "").trim(),
      title: v.product.title + (v.title === "Default Title" ? "" : ` · ${v.title}`), available: v.inventoryItem.inventoryLevel?.quantities?.[0]?.quantity ?? null });
    after = productVariants.pageInfo.hasNextPage ? productVariants.pageInfo.endCursor : null;
  } while (after);
  return out;
}

// Vuelve a armar los vínculos por SKU / código de barras (los manuales se respetan) y empareja el stock.
export async function syncAll(locationId, { push = true } = {}) {
  const [listings, variants] = await Promise.all([sellerListings(), shopifyVariants(locationId)]);
  const byCode = new Map();
  for (const v of variants) for (const c of [v.sku, v.barcode]) if (c) byCode.set(c, byCode.has(c) && byCode.get(c) !== v.inv ? "dup" : v.inv);

  for (let attempt = 0; attempt < 3; attempt++) {
    const s = await readState();
    const map = {};
    const linkedRows = new Set();
    for (const [inv, list] of Object.entries(s.links.map)) for (const l of list) if (l.m) { (map[inv] ||= []).push(l); linkedRows.add(`${l.i}:${l.v ?? ""}`); }
    const unmatched = [];
    for (const row of listings) {
      const id = `${row.i}:${row.v ?? ""}`;
      if (linkedRows.has(id)) continue;
      const inv = row.codes.map((c) => byCode.get(c)).find((x) => x && x !== "dup");
      if (inv) { (map[inv] ||= []).push({ i: row.i, ...(row.v ? { v: row.v } : {}) }); linkedRows.add(id); }
      else unmatched.push({ i: row.i, v: row.v, title: row.title, label: row.label, codes: row.codes, image: row.image, link: row.link, available: row.available });
    }
    const links = { map, at: new Date().toISOString(), unmatched: unmatched.slice(0, 200), total: listings.length };
    if (!(await writeState({ links }, { links: s.digest.links }))) continue;

    // Emparejar: Mercado Libre queda con lo que diga Shopify (solo donde no coincide).
    const results = { pushed: 0, same: 0, full: 0, errors: [] };
    if (push) {
      const stock = new Map(variants.map((v) => [v.inv, v.available]));
      const rows = new Map(listings.map((r) => [`${r.i}:${r.v ?? ""}`, r]));
      const jobs = [];
      for (const [inv, list] of Object.entries(map)) for (const l of list) {
        const row = rows.get(`${l.i}:${l.v ?? ""}`), want = Math.max(0, stock.get(inv) ?? 0);
        if (!row) continue;
        if (row.full) { results.full++; continue; }
        if (row.available === want) { results.same++; continue; }
        jobs.push(() => setMlStock(l, want).then(() => results.pushed++).catch((e) => results.errors.push(`${l.i}${l.v ? "/" + l.v : ""}: ${e.detail || e.message}`)));
      }
      for (let k = 0; k < jobs.length; k += 5) await Promise.all(jobs.slice(k, k + 5).map((j) => j()));
    }
    return { linked: Object.values(map).reduce((n, l) => n + l.length, 0), unmatched: unmatched.length, total: listings.length, ...results };
  }
  throw new Error("links-retry");
}

export async function setLinks(inventoryItemId, list) {
  for (let i = 0; i < 3; i++) {
    const s = await readState();
    const map = { ...s.links.map };
    // Una publicación/variación solo puede estar ligada a un producto de Shopify.
    for (const [inv, ls] of Object.entries(map)) map[inv] = ls.filter((l) => !list.some((n) => n.i === l.i && String(n.v ?? "") === String(l.v ?? "")));
    const k = invNum(inventoryItemId);
    map[k] = list.map((l) => ({ i: l.i, ...(l.v ? { v: Number(l.v) } : {}), m: 1 }));
    for (const inv of Object.keys(map)) if (!map[inv].length) delete map[inv];
    const unmatched = (s.links.unmatched || []).filter((u) => !list.some((n) => n.i === u.i && String(n.v ?? "") === String(u.v ?? "")));
    if (await writeState({ links: { ...s.links, map, unmatched } }, { links: s.digest.links })) return map[k] || [];
  }
  throw new Error("links-retry");
}

// Lee una publicación (para vincular a mano): acepta el ID (MLM123…) o el enlace completo.
export const parseItemId = (s) => { const m = String(s || "").toUpperCase().match(/MLM-?(\d+)/); return m ? `MLM${m[1]}` : null; };
export async function itemInfo(id) {
  const it = await ml(`/items/${id}?include_attributes=all`);
  const { user } = await getAuth();
  if (String(it.seller_id) !== String(user)) throw new MlError("ml-not-yours");
  return { i: it.id, title: it.title, image: it.thumbnail, link: it.permalink, status: it.status, available: it.available_quantity,
    full: it.shipping?.logistic_type === "fulfillment",
    variations: (it.variations || []).map((v) => ({ v: v.id, label: varLabel(v), available: v.available_quantity })) };
}

// ---------- Stock hacia Mercado Libre ----------
async function setMlStock(l, qty) {
  const body = { available_quantity: Math.max(0, Math.trunc(qty)) };
  // Con variación se usa su propio endpoint: un PUT /items con "variations" incompleto borraría las demás.
  return l.v ? ml(`/items/${l.i}/variations/${l.v}`, { method: "PUT", body }) : ml(`/items/${l.i}`, { method: "PUT", body });
}

// Pone en Mercado Libre la cantidad que hay en Shopify para ese InventoryItem. Devuelve el resumen.
export async function pushStock(inventoryItemId, available, state) {
  if (!mlReady()) return { skipped: "ml-env" };
  const s = state || await readState();
  if (!s.auth?.refresh) return { skipped: "ml-not-connected" };
  const list = linksFor(s, inventoryItemId);
  if (!list.length) return { skipped: "no-link" };
  const out = { ok: 0, errors: [] };
  await Promise.all(list.map((l) => setMlStock(l, available).then(() => out.ok++).catch((e) => out.errors.push(`${l.i}: ${e.detail || e.message}`))));
  if (out.errors.length) console.warn("ml push", inventoryItemId, out.errors);
  return out;
}

// ---------- Ventas de Mercado Libre → Shopify ----------
// orders.list: [{ id, s: "a" (aplicada) | "r" (regresada por cancelación) | "p" (procesando), at }]
const PAID = new Set(["paid", "partially_refunded"]);
async function markOrder(id, s, expect) {
  for (let i = 0; i < 4; i++) {
    const st = await readState();
    const cur = st.orders.list.find((o) => o.id === id)?.s || "";
    if (expect !== undefined && cur !== expect) return false; // otro proceso ya la tomó
    const list = [{ id, s, at: new Date().toISOString() }, ...st.orders.list.filter((o) => o.id !== id)].slice(0, MAX_ORDERS);
    if (await writeState({ orders: { list } }, { orders: st.digest.orders })) return true;
  }
  return false;
}

// En el historial de inventario de Shopify queda el número de pedido de Mercado Libre.
const applySale = (item, delta, orderId) => adjustStock(item, delta, { reason: "correction", ref: `gid://mercadolibre/Order/${orderId}` });

export async function handleOrder(orderId, adjust = applySale) {
  const id = String(orderId).replace(/\D/g, "");
  if (!id) return { skipped: "id" };
  const s = await readState();
  if (!s.auth?.refresh) return { skipped: "ml-not-connected" };
  const order = await ml(`/orders/${id}`);
  if (String(order.seller?.id) !== String(s.auth.user)) return { skipped: "otro-vendedor" };
  const state = s.orders.list.find((o) => o.id === id)?.s || "";
  const lines = (order.order_items || []).map((oi) => ({ i: oi.item?.id, v: oi.item?.variation_id || null, qty: Number(oi.quantity || 0),
    title: oi.item?.title || "", sku: oi.item?.seller_sku || "" }));

  let sign = 0, from, to;
  if (PAID.has(order.status) && state === "") { sign = -1; from = ""; to = "a"; }
  else if (order.status === "cancelled" && state === "a") { sign = 1; from = "a"; to = "r"; }
  else return { skipped: `estado ${order.status}/${state || "nuevo"}` };

  if (!(await markOrder(id, "p", from))) return { skipped: "en-proceso" };
  const done = [];
  try {
    for (const ln of lines) {
      const inv = findLink(s, ln.i, ln.v);
      if (!inv) { done.push({ ...ln, status: "sin-vinculo" }); continue; }
      const r = await adjust(invGid(inv), sign * ln.qty, id);
      done.push({ ...ln, status: "ok", after: r?.available });
    }
    await markOrder(id, to, "p");
  } catch (e) {
    await markOrder(id, from, "p"); // se vuelve a intentar en la revisión automática
    await addLog({ order: id, kind: sign < 0 ? "venta" : "cancelación", error: String(e.detail || e.message).slice(0, 200), lines: done });
    throw e;
  }
  await addLog({ order: id, kind: sign < 0 ? "venta" : "cancelación", lines: done.map(({ title, qty, status, after, sku }) => ({ title, qty, status, after, sku })) });
  return { order: id, applied: sign, lines: done };
}

// Pedidos de los últimos días (por si alguna notificación se perdió).
export async function recentOrders(days = 3) {
  const { user } = await getAuth();
  const from = new Date(Date.now() - days * 864e5).toISOString().replace(/\.\d+Z$/, ".000-00:00");
  const ids = [];
  for (let offset = 0; offset < 500; offset += 50) {
    const r = await ml(`/orders/search?seller=${user}&order.date_last_updated.from=${encodeURIComponent(from)}&sort=date_desc&limit=50&offset=${offset}`);
    ids.push(...(r.results || []).map((o) => String(o.id)));
    if (offset + 50 >= (r.paging?.total || 0)) break;
  }
  return ids;
}

// ---------- Webhook de Shopify para stock ----------
export const ML_SHOPIFY_PATH = "/api/ml/shopify";
export async function ensureStockWebhook(baseUrl) {
  const url = `${baseUrl.replace(/\/$/, "")}${ML_SHOPIFY_PATH}`;
  const { webhookSubscriptions } = await adminQuery(`{ webhookSubscriptions(first: 50, topics: [INVENTORY_LEVELS_UPDATE]) { nodes { id topic uri } } }`);
  const have = webhookSubscriptions.nodes;
  for (const w of have) if ((w.uri || "").endsWith(ML_SHOPIFY_PATH) && w.uri !== url) {
    await adminQuery(`mutation D($id: ID!) { webhookSubscriptionDelete(id: $id) { userErrors { message } } }`, { id: w.id });
  }
  if (have.some((w) => w.uri === url)) return { url, created: false };
  const r = await adminQuery(`mutation W($u: String!) { webhookSubscriptionCreate(topic: INVENTORY_LEVELS_UPDATE, webhookSubscription: { uri: $u, format: JSON }) {
    webhookSubscription { id } userErrors { message } } }`, { u: url });
  if (r.webhookSubscriptionCreate.userErrors.length) throw new Error(r.webhookSubscriptionCreate.userErrors[0].message);
  return { url, created: true };
}
