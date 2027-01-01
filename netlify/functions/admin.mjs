// Apartado privado de inventario (inventario.html): escáner de código de barras, stock y productos nuevos.
// Usa la app "CR Rewards" (Admin API). Además de sus permisos actuales necesita:
//   read_products, write_products, read_inventory, write_inventory, read_locations,
//   read_publications, write_publications, write_files
// Opcional: SHOPIFY_LOCATION_ID (gid://shopify/Location/...) si algún día hay más de una sucursal.
// Pedidos de salida (acciones orders-*): ver netlify/lib/orders.mjs.
// Editar productos, colecciones y portada (product-*, collection-*, hero-*): netlify/lib/admin-edit.mjs.
// Descuentos (discount*-*): netlify/lib/admin-discounts.mjs.
// Mercado Libre (acciones ml-*): ver netlify/lib/mercadolibre.mjs. Cada movimiento del escáner también se manda a Mercado Libre.
import { json, adminQuery } from "../lib/shopify.mjs";
import { validToken, sameOrigin } from "../lib/admin-auth.mjs";
import { Fail, userErrors, location, adjustStock } from "../lib/inventory.mjs";
import * as ML from "../lib/mercadolibre.mjs";
import * as Orders from "../lib/orders.mjs";
import { editActions } from "../lib/admin-edit.mjs";
import { discountActions } from "../lib/admin-discounts.mjs";

const IMG = `preview { image { url(transform: { maxWidth: 240 }) } }`;
const q = (s) => String(s).replace(/["\\]/g, "").trim();
const money = (v) => { const n = Number(String(v ?? "").replace(/[$,\s]/g, "")); return Number.isFinite(n) && n >= 0 ? n.toFixed(2) : null; };
const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const toHtml = (t) => String(t || "").trim().split(/\n{2,}/).filter(Boolean)
  .map((p) => `<p>${esc(p.trim()).replace(/\n/g, "<br>")}</p>`).join("");

const VARIANT = `id title barcode sku price
  selectedOptions { name value }
  media(first: 1) { nodes { ${IMG} } }
  product { id title handle status featuredMedia { ${IMG} } }
  inventoryItem { id tracked inventoryLevel(locationId: $loc) { quantities(names: ["available"]) { quantity } } }`;

const shapeVariant = (v) => ({
  id: v.id, productId: v.product.id, product: v.product.title, handle: v.product.handle, status: v.product.status,
  variant: v.title === "Default Title" ? "" : v.title, barcode: v.barcode || "", sku: v.sku || "", price: v.price,
  image: v.media?.nodes?.[0]?.preview?.image?.url || v.product.featuredMedia?.preview?.image?.url || "",
  inventoryItemId: v.inventoryItem.id, tracked: v.inventoryItem.tracked,
  available: v.inventoryItem.inventoryLevel?.quantities?.[0]?.quantity ?? null,
});

async function findByCode(code) {
  const c = q(code);
  if (!c) return [];
  const { productVariants } = await adminQuery(`query L($q: String!, $loc: ID!) { productVariants(first: 10, query: $q) { nodes { ${VARIANT} } } }`,
    { q: `barcode:"${c}" OR sku:"${c}"`, loc: (await location()).id });
  // La búsqueda de Shopify puede traer parecidos: se deja solo el código exacto.
  return withMl(productVariants.nodes.filter((v) => v.barcode === c || v.sku === c).map(shapeVariant));
}

// Agrega a cada variante sus publicaciones de Mercado Libre vinculadas (si la cuenta está conectada).
async function withMl(list) {
  if (!ML.mlReady() || !list.length) return list;
  try {
    const s = await ML.readState();
    if (!s.auth?.refresh) return list;
    return list.map((v) => ({ ...v, ml: ML.linksFor(s, v.inventoryItemId).map((l) => ({ item: l.i, variation: l.v || null })) }));
  } catch (e) { console.warn("ml links", e.message); return list; }
}

// ---------- Acciones ----------
const actions = {
  async init() {
    const l = await location();
    const { collections } = await adminQuery(`{ collections(first: 250, sortKey: TITLE) { nodes { id title handle ruleSet { appliedDisjunctively } } } }`);
    return {
      location: l.name,
      collections: collections.nodes.map((c) => ({ id: c.id, title: c.title, handle: c.handle, manual: !c.ruleSet })),
    };
  },

  async lookup(_, url) {
    return { matches: await findByCode(url.searchParams.get("code") || "") };
  },

  async search(_, url) {
    const text = q(url.searchParams.get("q") || "").slice(0, 80);
    if (text.length < 2) return { matches: [] };
    const { products } = await adminQuery(`query S($q: String!, $loc: ID!) { products(first: 8, query: $q, sortKey: RELEVANCE) {
        nodes { variants(first: 30) { nodes { ${VARIANT} } } } } }`,
      { q: text.replace(/[*():]/g, " ").split(/\s+/).filter(Boolean).map((w) => `title:*${w}*`).join(" AND "), loc: (await location()).id });
    return { matches: await withMl(products.nodes.flatMap((p) => p.variants.nodes).map(shapeVariant)) };
  },

  // Suma o resta stock "disponible" en la sucursal y pone la misma cantidad en Mercado Libre.
  async adjust(body) {
    const item = String(body.inventoryItemId || "");
    const r = await adjustStock(item, body.delta);
    // El webhook de Shopify también lo manda; aquí se hace al momento para que el escáner muestre el resultado.
    let ml = null;
    try { ml = await ML.pushStock(item, r.available); } catch (e) { ml = { errors: [e.detail || e.message] }; }
    return { ...r, ml };
  },

  // Guarda un código de barras en una variante que ya existe (los productos viejos no tienen).
  async barcode(body) {
    const code = q(body.barcode || "");
    if (!code || code.length > 64 || !String(body.variantId || "").startsWith("gid://shopify/ProductVariant/")) throw new Fail(400, { error: "input" });
    const used = (await findByCode(code)).filter((m) => m.barcode === code && m.id !== body.variantId);
    if (used.length) throw new Fail(409, { error: "barcode-used", detail: `${used[0].product} ${used[0].variant}`.trim() });
    const r = await adminQuery(`mutation B($p: ID!, $v: [ProductVariantsBulkInput!]!) { productVariantsBulkUpdate(productId: $p, variants: $v) { userErrors { message } } }`,
      { p: body.productId, v: [{ id: body.variantId, barcode: code }] });
    userErrors(r.productVariantsBulkUpdate.userErrors);
    return { matches: await findByCode(code) };
  },

  // Sube una foto (ya reducida en el navegador) al almacenamiento temporal de Shopify.
  async upload(body) {
    const type = String(body.mimeType || "");
    if (!/^image\/(jpeg|png|webp)$/.test(type)) throw new Fail(400, { error: "type" });
    const buf = Buffer.from(String(body.data || ""), "base64");
    if (!buf.length || buf.length > 4.5 * 1024 * 1024) throw new Fail(400, { error: "size" });
    const filename = (String(body.filename || "foto").replace(/[^\w.-]+/g, "-").slice(0, 60) || "foto").replace(/\.\w+$/, "") + "." + type.split("/")[1].replace("jpeg", "jpg");
    const r = await adminQuery(`mutation U($input: [StagedUploadInput!]!) { stagedUploadsCreate(input: $input) {
        stagedTargets { url resourceUrl parameters { name value } } userErrors { message } } }`,
      { input: [{ resource: "IMAGE", filename, mimeType: type, httpMethod: "POST", fileSize: String(buf.length) }] });
    userErrors(r.stagedUploadsCreate.userErrors);
    const t = r.stagedUploadsCreate.stagedTargets[0];
    const form = new FormData();
    for (const p of t.parameters) form.append(p.name, p.value);
    form.append("file", new Blob([buf], { type }), filename);
    const up = await fetch(t.url, { method: "POST", body: form });
    if (!up.ok) throw new Error(`staged upload ${up.status} ${await up.text().catch(() => "")}`);
    return { resourceUrl: t.resourceUrl };
  },

  // Crea el producto completo: opciones/tallas, variantes con precio, código y stock, fotos, colecciones y canales.
  async product(body) {
    const title = String(body.title || "").trim().slice(0, 255);
    if (!title) throw new Fail(400, { error: "title" });
    const options = (Array.isArray(body.options) ? body.options : []).slice(0, 3)
      .map((o) => ({ name: String(o.name || "").trim().slice(0, 40), values: [...new Set((o.values || []).map((v) => String(v).trim().slice(0, 60)).filter(Boolean))] }))
      .filter((o) => o.name && o.values.length);
    // Antes de crear: ¿ya hay un producto con el mismo nombre? (se puede crear igual con force).
    if (!body.force) {
      const { products } = await adminQuery(`query D($q: String!) { products(first: 5, query: $q) { nodes { id title handle } } }`, { q: `title:"${q(title)}"` });
      const same = products.nodes.find((p) => p.title.trim().toLowerCase() === title.toLowerCase());
      if (same) throw new Fail(409, { error: "title-used", detail: same.title, id: same.id });
    }
    const rows = (Array.isArray(body.variants) ? body.variants : []).slice(0, 100);
    // Peso (kg, para tarifas de envío) y costo por pieza: iguales para todas las variantes.
    const weight = Math.min(500, Number(money(body.weight)) || 0);
    const cost = body.cost !== undefined && String(body.cost).trim() !== "" ? money(body.cost) : null;
    if (!rows.length) throw new Fail(400, { error: "variants" });
    const l = await location();

    const variants = rows.map((v, i) => {
      const price = money(v.price);
      if (price === null) throw new Fail(400, { error: "price", row: i });
      const compare = v.compareAtPrice ? money(v.compareAtPrice) : null;
      const optionValues = options.length
        ? options.map((o, k) => ({ optionName: o.name, name: String(v.options?.[k] ?? "").trim() }))
        : [{ optionName: "Title", name: "Default Title" }];
      if (optionValues.some((ov) => !ov.name)) throw new Fail(400, { error: "options", row: i });
      const out = {
        optionValues, price,
        inventoryItem: { tracked: true, ...(v.sku ? { sku: String(v.sku).trim().slice(0, 64) } : {}),
          ...(weight ? { measurement: { weight: { value: weight, unit: "KILOGRAMS" } } } : {}), ...(cost !== null ? { cost } : {}) },
        inventoryQuantities: [{ locationId: l.id, name: "available", quantity: Math.max(0, Math.min(99999, Math.trunc(Number(v.quantity) || 0))) }],
      };
      if (compare && Number(compare) > Number(price)) out.compareAtPrice = compare;
      if (v.barcode) out.barcode = q(v.barcode).slice(0, 64);
      return out;
    });

    // Un código de barras no debe repetirse (si no, el escáner no sabría qué producto es).
    const codes = variants.map((v) => v.barcode).filter(Boolean);
    if (new Set(codes).size !== codes.length) throw new Fail(409, { error: "barcode-dup" });
    for (const c of codes) {
      const used = (await findByCode(c)).filter((m) => m.barcode === c);
      if (used.length) throw new Fail(409, { error: "barcode-used", detail: `${c}: ${used[0].product} ${used[0].variant}`.trim() });
    }

    const media = (Array.isArray(body.media) ? body.media : []).slice(0, 20).filter((u) => /^https:\/\//.test(u));
    const tags = [...new Set((body.tags || []).map((t) => String(t).trim()).filter(Boolean))].slice(0, 50);
    const input = {
      title,
      descriptionHtml: toHtml(body.description),
      vendor: String(body.vendor || "").trim().slice(0, 120) || "Mi tienda",
      tags,
      status: body.status === "DRAFT" ? "DRAFT" : "ACTIVE",
      productOptions: options.length
        ? options.map((o, k) => ({ name: o.name, position: k + 1, values: o.values.map((name) => ({ name })) }))
        : [{ name: "Title", position: 1, values: [{ name: "Default Title" }] }],
      variants,
      ...(media.length ? { files: media.map((u) => ({ originalSource: u, contentType: "IMAGE", alt: title })) } : {}),
    };
    const r = await adminQuery(`mutation P($input: ProductSetInput!) { productSet(synchronous: true, input: $input) {
        product { id handle title } userErrors { field message } } }`, { input });
    userErrors(r.productSet.userErrors);
    const product = r.productSet.product;
    const warnings = [];

    // Colecciones elegidas (solo manuales; las automáticas se llenan solas por sus reglas).
    for (const id of (body.collectionIds || []).slice(0, 30)) {
      if (!String(id).startsWith("gid://shopify/Collection/")) continue;
      try {
        const c = await adminQuery(`mutation C($id: ID!, $p: [ID!]!) { collectionAddProducts(id: $id, productIds: $p) { userErrors { message } } }`, { id, p: [product.id] });
        if (c.collectionAddProducts.userErrors.length) warnings.push(`colección: ${c.collectionAddProducts.userErrors[0].message}`);
      } catch (e) { warnings.push("colección: " + e.message); }
    }

    // Publicar en todos los canales (tienda web headless, Tienda online, POS…), si quedó activo.
    if (input.status === "ACTIVE") {
      try {
        const { publications } = await adminQuery(`{ publications(first: 30) { nodes { id } } }`);
        const p = await adminQuery(`mutation Pub($id: ID!, $in: [PublicationInput!]!) { publishablePublish(id: $id, input: $in) { userErrors { message } } }`,
          { id: product.id, in: publications.nodes.map((n) => ({ publicationId: n.id })) });
        if (p.publishablePublish.userErrors.length) warnings.push(`canales: ${p.publishablePublish.userErrors[0].message}`);
      } catch (e) { warnings.push("canales: " + e.message); }
    }
    return { product, warnings };
  },

  // ---------- Mercado Libre ----------
  async "ml-status"(_, url) {
    const urls = { redirectUri: ML.redirectUri(url.origin), notifications: `${(process.env.URL || url.origin).replace(/\/$/, "")}/api/ml/notifications` };
    if (!ML.mlReady()) return { ready: false, ...urls };
    const s = await ML.readState();
    const a = s.auth;
    return {
      ready: true, connected: !!a?.refresh, nick: a?.nick || "", site: a?.site || "", connectedAt: a?.connectedAt || null, ...urls,
      linked: Object.values(s.links.map).reduce((n, l) => n + l.length, 0), syncedAt: s.links.at || null,
      total: s.links.total ?? null, unmatched: s.links.unmatched || [], log: s.log.slice(0, 30),
    };
  },

  async "ml-connect"(_, url) { return { url: ML.authorizeUrl(url.origin) }; },

  async "ml-disconnect"() { await ML.disconnect(); return { ok: true }; },

  // Vincula por SKU / código de barras y empareja el stock de todas las publicaciones.
  async "ml-sync"(_, url) {
    await ML.ensureStockWebhook(process.env.URL || url.origin).catch((e) => console.warn("ml webhook", e.message));
    return await ML.syncAll((await location()).id);
  },

  // Datos de una publicación (pegando su ID o enlace), para elegir variación al vincular a mano.
  async "ml-item"(_, url) {
    const id = ML.parseItemId(url.searchParams.get("id"));
    if (!id) throw new Fail(400, { error: "ml-id" });
    return await ML.itemInfo(id);
  },

  // Vincula a mano una variante de Shopify con una publicación (o variación) de Mercado Libre y le pone el stock de Shopify.
  async "ml-link"(body) {
    const item = String(body.inventoryItemId || "");
    if (!item.startsWith("gid://shopify/InventoryItem/")) throw new Fail(400, { error: "input" });
    const id = ML.parseItemId(body.item);
    if (!id && !body.clear) throw new Fail(400, { error: "ml-id" });
    if (body.clear) return { ml: [], links: await ML.setLinks(item, []) };
    const info = await ML.itemInfo(id);
    if (info.variations.length && !info.variations.some((v) => String(v.v) === String(body.variation))) return { needVariation: true, info };
    const s = await ML.readState();
    const keep = body.add ? ML.linksFor(s, item).filter((l) => !(l.i === id)) : [];
    const links = await ML.setLinks(item, [...keep, { i: id, v: info.variations.length ? Number(body.variation) : null }]);
    const l = await location();
    const { inventoryItem } = await adminQuery(`query I($id: ID!, $loc: ID!) { inventoryItem(id: $id) { inventoryLevel(locationId: $loc) { quantities(names: ["available"]) { quantity } } } }`, { id: item, loc: l.id });
    const available = inventoryItem?.inventoryLevel?.quantities?.[0]?.quantity ?? 0;
    let push = null;
    if (!info.full) { try { push = await ML.pushStock(item, available); } catch (e) { push = { errors: [e.detail || e.message] }; } }
    return { ml: links.map((x) => ({ item: x.i, variation: x.v || null })), info, push, available };
  },
};

Object.assign(actions, editActions({ findByCode, money, toHtml }), discountActions, {
  // Marcas que ya existen en Shopify (para no crear "GYMSHARK" si ya está "Gymshark").
  async vendors() {
    try {
      const { shop } = await adminQuery(`{ shop { productVendors(first: 250) { edges { node } } } }`);
      return { vendors: shop.productVendors.edges.map((e) => e.node) };
    } catch (e) { console.warn("vendors", e.message); return { vendors: [] }; }
  },
});

// Tras restar o regresar piezas de un pedido, Mercado Libre copia las cantidades nuevas (si está conectado).
async function mlAfter(after) {
  if (!ML.mlReady()) return;
  const st = await ML.readState();
  await Promise.all(Object.entries(after).map(([item, qty]) => ML.pushStock(item, qty, st).catch(() => {})));
}
Object.assign(actions, {
  async "orders-create"(body) { return { order: await Orders.createOrder(body, { onStock: mlAfter }) }; },
  async "orders-list"(_, url) { return Orders.listOrders(url.searchParams.get("from"), url.searchParams.get("to")); },
  async "orders-cancel"(body) { return { order: await Orders.cancelOrder(String(body.id || ""), String(body.month || ""), body.reason, { onStock: mlAfter }) }; },
  async "orders-retry"(body) { return { order: await Orders.retryStock(String(body.id || ""), String(body.month || ""), { onStock: mlAfter }) }; },
});

const POSTS = new Set(["adjust", "barcode", "upload", "product", "ml-connect", "ml-disconnect", "ml-sync", "ml-link", "orders-create", "orders-cancel", "orders-retry",
  "product-save", "product-delete", "collection-add", "collection-remove", "collection-order", "collection-create", "hero-create", "hero-image",
  "discount-save", "discount-toggle", "discount-delete"]);

export default async (req, context) => {
  if (!sameOrigin(req)) return json(403, { error: "origin" });
  if (!validToken(req)) return json(401, { error: "auth" });
  const action = context.params?.action || new URL(req.url).pathname.split("/").pop();
  const fn = Object.hasOwn(actions, action) ? actions[action] : null;
  if (!fn) return json(404, { error: "not-found" });
  if (POSTS.has(action) !== (req.method === "POST")) return json(405, { error: "method" });
  try {
    const body = req.method === "POST" ? await req.json().catch(() => ({})) : null;
    return json(200, await fn(body, new URL(req.url)));
  } catch (e) {
    if (e instanceof Fail) return json(e.status, e.body);
    if (e instanceof ML.MlError) return json(e.code === "ml-api" ? 502 : 400, { error: e.code, detail: (e.code === "ml-api" || e.code === "ml-not-connected") ? e.detail : undefined });
    const msg = String(e.message || e);
    console.error("admin", action, msg);
    if (/access denied|ACCESS_DENIED|required access|scope/i.test(msg)) return json(403, { error: "scope", detail: msg.slice(0, 300) });
    return json(500, { error: "server", detail: msg.slice(0, 300) });
  }
};

export const config = { path: "/api/admin/:action" };
