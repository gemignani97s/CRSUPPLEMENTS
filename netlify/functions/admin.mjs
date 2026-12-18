// Apartado privado de inventario (inventario.html): escáner de código de barras, stock y productos nuevos.
// Usa la app "CR Rewards" (Admin API). Además de sus permisos actuales necesita:
//   read_products, write_products, read_inventory, write_inventory, read_locations,
//   read_publications, write_publications, write_files
// Opcional: SHOPIFY_LOCATION_ID (gid://shopify/Location/...) si algún día hay más de una sucursal.
import { json, adminQuery } from "../lib/shopify.mjs";
import { validToken, sameOrigin } from "../lib/admin-auth.mjs";

const IMG = `preview { image { url(transform: { maxWidth: 240 }) } }`;
const q = (s) => String(s).replace(/["\\]/g, "").trim();
const money = (v) => { const n = Number(String(v ?? "").replace(/[$,\s]/g, "")); return Number.isFinite(n) && n >= 0 ? n.toFixed(2) : null; };
const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const toHtml = (t) => String(t || "").trim().split(/\n{2,}/).filter(Boolean)
  .map((p) => `<p>${esc(p.trim()).replace(/\n/g, "<br>")}</p>`).join("");

class Fail extends Error { constructor(status, body) { super(body.error); this.status = status; this.body = body; } }
const userErrors = (errs) => { if (errs?.length) throw new Fail(400, { error: "shopify", detail: errs.map((e) => e.message).join(" · ") }); };

// ---------- Sucursal (una sola: Av. Simón Bolívar) ----------
let loc = null;
async function location() {
  if (loc) return loc;
  if (process.env.SHOPIFY_LOCATION_ID) return (loc = { id: process.env.SHOPIFY_LOCATION_ID, name: "" });
  const { locations } = await adminQuery(`{ locations(first: 10) { nodes { id name isActive } } }`);
  const list = locations.nodes.filter((l) => l.isActive);
  loc = list.find((l) => /bol[ií]var/i.test(l.name)) || list[0];
  if (!loc) throw new Fail(500, { error: "no-location" });
  return loc;
}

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
  return productVariants.nodes.filter((v) => v.barcode === c || v.sku === c).map(shapeVariant);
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
    return { matches: products.nodes.flatMap((p) => p.variants.nodes).map(shapeVariant) };
  },

  // Suma o resta stock "disponible" en la sucursal.
  async adjust(body) {
    const delta = Math.trunc(Number(body.delta));
    const item = String(body.inventoryItemId || "");
    if (!item.startsWith("gid://shopify/InventoryItem/") || !delta || Math.abs(delta) > 9999) throw new Fail(400, { error: "input" });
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
    const r = await adminQuery(`mutation J($input: InventoryAdjustQuantitiesInput!) { inventoryAdjustQuantities(input: $input) {
        inventoryAdjustmentGroup { changes { name quantityAfterChange } } userErrors { message } } }`,
      { input: { reason: delta > 0 ? "received" : "correction", name: "available", changes: [{ delta, inventoryItemId: item, locationId: l.id }] } });
    userErrors(r.inventoryAdjustQuantities.userErrors);
    const after = r.inventoryAdjustQuantities.inventoryAdjustmentGroup?.changes?.find((c) => c.name === "available")?.quantityAfterChange;
    return { available: after ?? before + delta, before };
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
    const rows = (Array.isArray(body.variants) ? body.variants : []).slice(0, 100);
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
        inventoryItem: { tracked: true, ...(v.sku ? { sku: String(v.sku).trim().slice(0, 64) } : {}) },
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
};

const POSTS = new Set(["adjust", "barcode", "upload", "product"]);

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
    const msg = String(e.message || e);
    console.error("admin", action, msg);
    if (/access denied|ACCESS_DENIED|required access|scope/i.test(msg)) return json(403, { error: "scope", detail: msg.slice(0, 300) });
    return json(500, { error: "server", detail: msg.slice(0, 300) });
  }
};

export const config = { path: "/api/admin/:action" };
