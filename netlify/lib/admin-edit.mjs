// inventario.html → editar productos, colecciones y la portada (productos junto a "CR Supplements" en el inicio).
// Se une a las acciones de netlify/functions/admin.mjs. Usa los mismos permisos de la app CR Rewards
// (write_products, write_inventory, write_publications, write_files): no necesita permisos nuevos.
import { adminQuery } from "./shopify.mjs";
import { Fail, userErrors, location } from "./inventory.mjs";

export const HERO_HANDLE = "portada";
const HERO_NS = "crweb", HERO_KEY = "hero_image";
const IMG = `preview { image { url(transform: { maxWidth: 400 }) } }`;
const gid = (type, v) => String(v || "").startsWith(`gid://shopify/${type}/`) ? String(v) : null;
const ids = (type, list) => (Array.isArray(list) ? list : []).map((v) => gid(type, v)).filter(Boolean).slice(0, 250);
const text = (v, n) => String(v ?? "").trim().slice(0, n);
const strip = (html) => String(html || "").replace(/<br\s*\/?>/gi, "\n").replace(/<\/(p|div|li|h\d)>/gi, "\n\n").replace(/<li[^>]*>/gi, "• ")
  .replace(/<[^>]+>/g, "").replace(/&nbsp;/g, " ").replace(/&amp;/g, "&").replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, '"').replace(/&#39;/g, "'")
  .replace(/\n{3,}/g, "\n\n").trim();

async function publications() {
  const { publications } = await adminQuery(`{ publications(first: 30) { nodes { id name } } }`);
  return publications.nodes;
}
async function publishTo(id, pubs) {
  if (!pubs.length) return [];
  const r = await adminQuery(`mutation Pub($id: ID!, $in: [PublicationInput!]!) { publishablePublish(id: $id, input: $in) { userErrors { message } } }`,
    { id, in: pubs.map((p) => ({ publicationId: p.id })) });
  return r.publishablePublish.userErrors.map((e) => e.message);
}

// Quita fotos de un producto. productDeleteMedia sigue en la API 2025-10; si algún día desaparece, se usa fileUpdate.
async function removeMedia(productId, mediaIds) {
  if (!mediaIds.length) return;
  try {
    const r = await adminQuery(`mutation D($p: ID!, $m: [ID!]!) { productDeleteMedia(productId: $p, mediaIds: $m) { mediaUserErrors { message } } }`, { p: productId, m: mediaIds });
    userErrors(r.productDeleteMedia.mediaUserErrors);
  } catch (e) {
    if (e instanceof Fail) throw e;
    const r = await adminQuery(`mutation F($f: [FileUpdateInput!]!) { fileUpdate(files: $f) { userErrors { message } } }`,
      { f: mediaIds.map((id) => ({ id, referencesToRemove: [productId] })) });
    userErrors(r.fileUpdate.userErrors);
  }
}

export function editActions({ findByCode, money, toHtml }) {
  const readProduct = async (id) => {
    const l = await location();
    const { product: p } = await adminQuery(`query P($id: ID!, $loc: ID!) { product(id: $id) { id title handle status vendor tags descriptionHtml totalInventory
        options { name position optionValues { name } }
        media(first: 40) { nodes { id alt mediaContentType ${IMG} } }
        collections(first: 60) { nodes { id title handle } }
        heroCut: metafield(namespace: "${HERO_NS}", key: "${HERO_KEY}") { reference { ... on MediaImage { image { url(transform: { maxWidth: 400 }) } } } }
        variants(first: 100) { nodes { id title price compareAtPrice barcode sku selectedOptions { name value }
          inventoryItem { id tracked unitCost { amount } measurement { weight { value unit } }
            inventoryLevel(locationId: $loc) { quantities(names: ["available"]) { quantity } } } } } } }`, { id, loc: l.id });
    if (!p) throw new Fail(404, { error: "not-found" });
    const kg = (w) => !w ? "" : w.unit === "GRAMS" ? w.value / 1000 : w.unit === "POUNDS" ? +(w.value * 0.4536).toFixed(3) : w.unit === "OUNCES" ? +(w.value * 0.02835).toFixed(3) : w.value;
    return {
      id: p.id, title: p.title, handle: p.handle, status: p.status, vendor: p.vendor, tags: p.tags,
      description: strip(p.descriptionHtml), descriptionHtml: p.descriptionHtml,
      options: p.options.filter((o) => !(o.name === "Title" && o.optionValues.length === 1 && o.optionValues[0].name === "Default Title")).map((o) => ({ name: o.name, values: o.optionValues.map((v) => v.name) })),
      media: p.media.nodes.filter((m) => m.mediaContentType === "IMAGE").map((m) => ({ id: m.id, url: m.preview?.image?.url || "" })),
      collections: p.collections.nodes, heroCut: p.heroCut?.reference?.image?.url || "",
      variants: p.variants.nodes.map((v) => ({
        id: v.id, title: v.title === "Default Title" ? "" : v.title, price: v.price, compareAtPrice: v.compareAtPrice || "", barcode: v.barcode || "", sku: v.sku || "",
        options: v.selectedOptions.map((o) => o.value), inventoryItemId: v.inventoryItem.id, tracked: v.inventoryItem.tracked,
        cost: v.inventoryItem.unitCost?.amount ?? "", weight: kg(v.inventoryItem.measurement?.weight),
        available: v.inventoryItem.inventoryLevel?.quantities?.[0]?.quantity ?? null,
      })),
    };
  };

  return {
    // Lista para elegir qué editar: búsqueda por nombre (o vacío = los más recientes).
    async "products-find"(_, url) {
      const t = text(url.searchParams.get("q"), 80).replace(/[*():"\\]/g, " ").trim();
      const query = t ? t.split(/\s+/).filter(Boolean).map((w) => `title:*${w}*`).join(" AND ") : "";
      const { products } = await adminQuery(`query F($q: String) { products(first: 30, query: $q, sortKey: ${t ? "RELEVANCE" : "UPDATED_AT"}, reverse: ${t ? "false" : "true"}) {
          nodes { id title handle status vendor totalInventory featuredMedia { ${IMG} } variantsCount { count } } } }`, { q: query || null });
      return { products: products.nodes.map((p) => ({ id: p.id, title: p.title, handle: p.handle, status: p.status, vendor: p.vendor,
        stock: p.totalInventory, variants: p.variantsCount?.count ?? 1, image: p.featuredMedia?.preview?.image?.url || "" })) };
    },

    async "product-get"(_, url) {
      const id = gid("Product", url.searchParams.get("id"));
      if (!id) throw new Fail(400, { error: "input" });
      return { product: await readProduct(id) };
    },

    // Guarda los cambios de un producto. Solo manda a Shopify lo que cambió.
    async "product-save"(body) {
      const id = gid("Product", body.id);
      if (!id) throw new Fail(400, { error: "input" });
      const warnings = [];
      const upd = { id };
      if (body.title !== undefined) { upd.title = text(body.title, 255); if (!upd.title) throw new Fail(400, { error: "title" }); }
      if (body.vendor !== undefined) upd.vendor = text(body.vendor, 120) || "Mi tienda";
      if (body.tags !== undefined) upd.tags = [...new Set((body.tags || []).map((t) => text(t, 255)).filter(Boolean))].slice(0, 250);
      if (body.status !== undefined) upd.status = ["ACTIVE", "DRAFT", "ARCHIVED"].includes(body.status) ? body.status : "ACTIVE";
      if (body.description !== undefined) upd.descriptionHtml = toHtml(body.description);
      const addMedia = (body.mediaAdd || []).filter((u) => /^https:\/\//.test(u)).slice(0, 20);
      if (Object.keys(upd).length > 1 || addMedia.length) {
        const r = await adminQuery(`mutation U($p: ProductUpdateInput!, $m: [CreateMediaInput!]) { productUpdate(product: $p, media: $m) { userErrors { field message } } }`,
          { p: upd, m: addMedia.length ? addMedia.map((u) => ({ originalSource: u, mediaContentType: "IMAGE", alt: upd.title || "" })) : null });
        userErrors(r.productUpdate.userErrors);
      }

      // Variantes: precio, precio antes, código, SKU, costo y peso.
      const rows = (Array.isArray(body.variants) ? body.variants : []).slice(0, 100).filter((v) => gid("ProductVariant", v.id));
      if (rows.length) {
        const codes = rows.map((v) => text(v.barcode, 64)).filter(Boolean);
        if (new Set(codes).size !== codes.length) throw new Fail(409, { error: "barcode-dup" });
        for (const v of rows) {
          const c = text(v.barcode, 64);
          if (!c || !v.barcodeChanged) continue;
          const used = (await findByCode(c)).filter((m) => m.barcode === c && m.id !== v.id);
          if (used.length) throw new Fail(409, { error: "barcode-used", detail: `${c}: ${used[0].product} ${used[0].variant}`.trim() });
        }
        const variants = rows.map((v) => {
          const out = { id: v.id };
          if (v.price !== undefined) { out.price = money(v.price); if (out.price === null) throw new Fail(400, { error: "price" }); }
          if (v.compareAtPrice !== undefined) { const c = String(v.compareAtPrice).trim() ? money(v.compareAtPrice) : null; out.compareAtPrice = c && Number(c) > Number(out.price ?? 0) ? c : null; }
          if (v.barcode !== undefined) out.barcode = text(v.barcode, 64) || null;
          const inv = {};
          if (v.sku !== undefined) inv.sku = text(v.sku, 64) || null;
          if (v.cost !== undefined && String(v.cost).trim() !== "") inv.cost = money(v.cost);
          if (v.weight !== undefined && String(v.weight).trim() !== "") inv.measurement = { weight: { value: Math.min(500, Number(money(v.weight)) || 0), unit: "KILOGRAMS" } };
          if (Object.keys(inv).length) out.inventoryItem = { ...inv, tracked: true };
          return out;
        });
        const r = await adminQuery(`mutation V($p: ID!, $v: [ProductVariantsBulkInput!]!) { productVariantsBulkUpdate(productId: $p, variants: $v) { userErrors { field message } } }`, { p: id, v: variants });
        userErrors(r.productVariantsBulkUpdate.userErrors);
      }

      // Variantes nuevas (solo si el producto ya tiene tallas/opciones) y variantes borradas.
      const add = (Array.isArray(body.variantsAdd) ? body.variantsAdd : []).slice(0, 50);
      if (add.length) {
        const l = await location();
        const optNames = (body.optionNames || []).map((n) => text(n, 40));
        const variants = add.map((v) => {
          const price = money(v.price);
          if (price === null) throw new Fail(400, { error: "price" });
          const optionValues = optNames.map((n, k) => ({ optionName: n, name: text(v.options?.[k], 60) }));
          if (!optionValues.length || optionValues.some((o) => !o.name)) throw new Fail(400, { error: "options" });
          const out = { optionValues, price, inventoryItem: { tracked: true }, inventoryQuantities: [{ locationId: l.id, availableQuantity: Math.max(0, Math.min(99999, Math.trunc(Number(v.quantity) || 0))) }] };
          if (v.barcode) out.barcode = text(v.barcode, 64);
          return out;
        });
        for (const v of variants) if (v.barcode && (await findByCode(v.barcode)).some((m) => m.barcode === v.barcode)) throw new Fail(409, { error: "barcode-used", detail: v.barcode });
        const r = await adminQuery(`mutation C($p: ID!, $v: [ProductVariantsBulkInput!]!) { productVariantsBulkCreate(productId: $p, variants: $v) { userErrors { field message } } }`, { p: id, v: variants });
        userErrors(r.productVariantsBulkCreate.userErrors);
      }
      const del = ids("ProductVariant", body.variantsDelete);
      if (del.length) {
        const r = await adminQuery(`mutation X($p: ID!, $v: [ID!]!) { productVariantsBulkDelete(productId: $p, variantsIds: $v) { userErrors { message } } }`, { p: id, v: del });
        userErrors(r.productVariantsBulkDelete.userErrors);
      }

      // Fotos: quitar y elegir la principal.
      await removeMedia(id, ids("MediaImage", body.mediaRemove));
      const first = gid("MediaImage", body.mediaFirst);
      if (first) {
        try {
          const r = await adminQuery(`mutation O($id: ID!, $m: [MoveInput!]!) { productReorderMedia(id: $id, moves: $m) { mediaUserErrors { message } } }`, { id, m: [{ id: first, newPosition: "0" }] });
          if (r.productReorderMedia.mediaUserErrors.length) warnings.push("foto principal: " + r.productReorderMedia.mediaUserErrors[0].message);
        } catch (e) { warnings.push("foto principal: " + e.message); }
      }

      // Colecciones.
      for (const c of ids("Collection", body.collectionsAdd)) {
        const r = await adminQuery(`mutation A($id: ID!, $p: [ID!]!) { collectionAddProducts(id: $id, productIds: $p) { userErrors { message } } }`, { id: c, p: [id] });
        if (r.collectionAddProducts.userErrors.length) warnings.push("colección: " + r.collectionAddProducts.userErrors[0].message);
      }
      for (const c of ids("Collection", body.collectionsRemove)) {
        const r = await adminQuery(`mutation R($id: ID!, $p: [ID!]!) { collectionRemoveProducts(id: $id, productIds: $p) { userErrors { message } } }`, { id: c, p: [id] });
        if (r.collectionRemoveProducts.userErrors.length) warnings.push("colección: " + r.collectionRemoveProducts.userErrors[0].message);
      }
      // Si se activa un producto que no estaba publicado, se publica en los canales (como al crearlo).
      if (upd.status === "ACTIVE" && body.publish) warnings.push(...(await publishTo(id, await publications())));
      return { product: await readProduct(id), warnings };
    },

    async "product-delete"(body) {
      const id = gid("Product", body.id);
      if (!id) throw new Fail(400, { error: "input" });
      const r = await adminQuery(`mutation D($id: ID!) { productDelete(input: { id: $id }) { deletedProductId userErrors { message } } }`, { id });
      userErrors(r.productDelete.userErrors);
      return { ok: true };
    },

    // ---------- Colecciones ----------
    async "collection-get"(_, url) {
      const id = gid("Collection", url.searchParams.get("id"));
      if (!id) throw new Fail(400, { error: "input" });
      const { collection: c } = await adminQuery(`query C($id: ID!) { collection(id: $id) { id title handle sortOrder ruleSet { appliedDisjunctively }
          products(first: 250, sortKey: COLLECTION_DEFAULT) { nodes { id title handle status totalInventory featuredMedia { ${IMG} }
            heroCut: metafield(namespace: "${HERO_NS}", key: "${HERO_KEY}") { reference { ... on MediaImage { image { url(transform: { maxWidth: 240 }) } } } } } } } }`, { id });
      if (!c) throw new Fail(404, { error: "not-found" });
      return { collection: { id: c.id, title: c.title, handle: c.handle, manual: !c.ruleSet, sortOrder: c.sortOrder,
        products: c.products.nodes.map((p) => ({ id: p.id, title: p.title, handle: p.handle, status: p.status, stock: p.totalInventory,
          image: p.featuredMedia?.preview?.image?.url || "", heroCut: p.heroCut?.reference?.image?.url || "" })) } };
    },

    async "collection-add"(body) {
      const id = gid("Collection", body.id), p = ids("Product", body.productIds);
      if (!id || !p.length) throw new Fail(400, { error: "input" });
      const r = await adminQuery(`mutation A($id: ID!, $p: [ID!]!) { collectionAddProducts(id: $id, productIds: $p) { userErrors { message } } }`, { id, p });
      userErrors(r.collectionAddProducts.userErrors);
      return { ok: true };
    },

    async "collection-remove"(body) {
      const id = gid("Collection", body.id), p = ids("Product", body.productIds);
      if (!id || !p.length) throw new Fail(400, { error: "input" });
      const r = await adminQuery(`mutation R($id: ID!, $p: [ID!]!) { collectionRemoveProducts(id: $id, productIds: $p) { userErrors { message } } }`, { id, p });
      userErrors(r.collectionRemoveProducts.userErrors);
      return { ok: true };
    },

    // Orden manual (se usa para la portada): productIds en el orden final.
    async "collection-order"(body) {
      const id = gid("Collection", body.id), p = ids("Product", body.productIds);
      if (!id || !p.length) throw new Fail(400, { error: "input" });
      const r = await adminQuery(`mutation O($id: ID!, $m: [MoveInput!]!) { collectionReorderProducts(id: $id, moves: $m) { userErrors { message } } }`,
        { id, m: p.map((pid, i) => ({ id: pid, newPosition: String(i) })) });
      userErrors(r.collectionReorderProducts.userErrors);
      return { ok: true };
    },

    async "collection-create"(body) {
      const title = text(body.title, 120);
      if (!title) throw new Fail(400, { error: "title" });
      const r = await adminQuery(`mutation C($i: CollectionInput!) { collectionCreate(input: $i) { collection { id title handle } userErrors { message } } }`,
        { i: { title, sortOrder: "MANUAL" } });
      userErrors(r.collectionCreate.userErrors);
      const c = r.collectionCreate.collection;
      const warnings = await publishTo(c.id, await publications()).catch((e) => [e.message]);
      return { collection: { ...c, manual: true }, warnings };
    },

    // ---------- Portada ----------
    // Colección manual "portada" (solo en el canal de la tienda web): sus productos, en su orden, salen junto a "CR Supplements".
    // La foto sin fondo de cada uno va en el metacampo cr.hero_image (visible para la tienda). Sin ella se usa la foto normal.
    async "hero-get"() {
      const { collections } = await adminQuery(`{ collections(first: 1, query: "handle:${HERO_HANDLE}") { nodes { id handle } } }`);
      const c = collections.nodes.find((x) => x.handle === HERO_HANDLE);
      return { id: c?.id || null };
    },

    async "hero-create"(body) {
      await ensureHeroDefinition();
      // Si ya existe (un intento anterior), se usa esa en vez de crear otra.
      const { collections: had } = await adminQuery(`{ collections(first: 5, query: "handle:${HERO_HANDLE}") { nodes { id handle } } }`);
      const old = had.nodes.find((x) => x.handle === HERO_HANDLE);
      if (old) return { id: old.id, warnings: [] };
      const handles = (body.handles || []).map((h) => text(h, 200)).filter(Boolean).slice(0, 10);
      let productIds = [];
      if (handles.length) {
        const { products } = await adminQuery(`query P($q: String!) { products(first: 10, query: $q) { nodes { id handle } } }`, { q: handles.map((h) => `handle:${h.replace(/[^\w-]/g, "")}`).join(" OR ") });
        productIds = handles.map((h) => products.nodes.find((p) => p.handle === h)?.id).filter(Boolean);
      }
      const r = await adminQuery(`mutation C($i: CollectionInput!) { collectionCreate(input: $i) { collection { id } userErrors { message } } }`,
        { i: { title: "Portada (inicio)", handle: HERO_HANDLE, sortOrder: "MANUAL", descriptionHtml: "<p>Productos junto a CR Supplements en el inicio. Se edita desde inventario.html.</p>", products: productIds } });
      userErrors(r.collectionCreate.userErrors);
      const id = r.collectionCreate.collection.id;
      // Solo en el canal de la tienda web (no aparece en Tienda online ni en POS).
      const pubs = await publications();
      const web = pubs.filter((p) => /headless/i.test(p.name));
      const warnings = await publishTo(id, web.length ? web : pubs).catch((e) => [e.message]);
      return { id, warnings };
    },

    // Foto sin fondo: resourceUrl (subida con "upload") o null para quitarla.
    async "hero-image"(body) {
      const productId = gid("Product", body.productId);
      if (!productId) throw new Fail(400, { error: "input" });
      await ensureHeroDefinition();
      if (!body.resourceUrl) {
        const r = await adminQuery(`mutation D($m: [MetafieldIdentifierInput!]!) { metafieldsDelete(metafields: $m) { userErrors { message } } }`,
          { m: [{ ownerId: productId, namespace: HERO_NS, key: HERO_KEY }] });
        userErrors(r.metafieldsDelete.userErrors);
        return { heroCut: "" };
      }
      if (!/^https:\/\//.test(body.resourceUrl)) throw new Fail(400, { error: "input" });
      const f = await adminQuery(`mutation F($f: [FileCreateInput!]!) { fileCreate(files: $f) { files { id } userErrors { message } } }`,
        { f: [{ originalSource: body.resourceUrl, contentType: "IMAGE", alt: "Portada" }] });
      userErrors(f.fileCreate.userErrors);
      const fileId = f.fileCreate.files[0].id;
      const m = await adminQuery(`mutation S($m: [MetafieldsSetInput!]!) { metafieldsSet(metafields: $m) { userErrors { message } } }`,
        { m: [{ ownerId: productId, namespace: HERO_NS, key: HERO_KEY, type: "file_reference", value: fileId }] });
      userErrors(m.metafieldsSet.userErrors);
      return { ok: true };
    },
  };
}

// Definición del metacampo de la foto sin fondo, con lectura para la tienda (Storefront API). Se crea una vez.
let heroDef = false;
async function ensureHeroDefinition() {
  if (heroDef) return;
  const r = await adminQuery(`mutation D($d: MetafieldDefinitionInput!) { metafieldDefinitionCreate(definition: $d) { createdDefinition { id } userErrors { code message } } }`,
    { d: { name: "Foto sin fondo (portada)", namespace: HERO_NS, key: HERO_KEY, type: "file_reference", ownerType: "PRODUCT",
      description: "PNG/WebP sin fondo para la portada del inicio", access: { storefront: "PUBLIC_READ" },
      validations: [{ name: "file_type_options", value: '["Image"]' }] } });
  const errs = r.metafieldDefinitionCreate.userErrors.filter((e) => !/TAKEN|already|existe/i.test(`${e.code} ${e.message}`));
  userErrors(errs);
  heroDef = true;
}
