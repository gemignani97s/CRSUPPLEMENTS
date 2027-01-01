// inventario.html → Descuentos: ver, crear, editar, activar/desactivar y borrar descuentos de Shopify.
// Reglas de la tienda que aquí no se pueden romper (ver memoria "CR Rewards"):
//   · "Venta relámpago 15%" (automático de producto sobre la colección ventas-relampago) y el envío gratis
//     automático solo se encienden o apagan desde aquí: su porcentaje/monto está también en js/config.js.
//   · Los códigos personales (Bienvenida-XXXX y CR Rewards) se crean solos: no se listan.
//   · Los cupones nuevos, por defecto, aplican a "toda la tienda menos Ventas relámpago" (colección COUPON_COLLECTION),
//     así nunca se juntan con el 15%.
import { adminQuery, COUPON_COLLECTION } from "./shopify.mjs";
import { Fail, userErrors } from "./inventory.mjs";

const FLASH_ID = process.env.FLASH_DISCOUNT_ID || "1342537302193";
const PERSONAL = /^(Bienvenida |CR Rewards )/;
const num = (id) => String(id).split("/").pop();
const text = (v, n) => String(v ?? "").trim().slice(0, n);
const money = (v) => { const n = Number(String(v ?? "").replace(/[$,\s]/g, "")); return Number.isFinite(n) && n >= 0 ? Math.round(n * 100) / 100 : null; };

// Marca pública en la colección de Ventas relámpago: cr.flash_off = true cuando el 15% está apagado.
// La lee la página en la misma consulta que ya hace (sin peticiones extra).
const FLASH_HANDLE = "ventas-relampago";
let flashDef = false;
async function setFlashOff(off) {
  if (!flashDef) {
    const d = await adminQuery(`mutation D($d: MetafieldDefinitionInput!) { metafieldDefinitionCreate(definition: $d) { createdDefinition { id } userErrors { code message } } }`,
      { d: { name: "Venta relámpago apagada", namespace: "crweb", key: "flash_off", type: "boolean", ownerType: "COLLECTION",
        description: "true = el 15% está apagado; la página no muestra precios rebajados. Lo pone inventario.html.", access: { storefront: "PUBLIC_READ" } } });
    userErrors(d.metafieldDefinitionCreate.userErrors.filter((e) => !/TAKEN|already|existe/i.test(`${e.code} ${e.message}`)));
    flashDef = true;
  }
  const { collectionByHandle: col } = await adminQuery(`query C($h: String!) { collectionByHandle(handle: $h) { id } }`, { h: FLASH_HANDLE });
  if (!col) return;
  const r = await adminQuery(`mutation S($m: [MetafieldsSetInput!]!) { metafieldsSet(metafields: $m) { userErrors { message } } }`,
    { m: [{ ownerId: col.id, namespace: "crweb", key: "flash_off", type: "boolean", value: String(!!off) }] });
  userErrors(r.metafieldsSet.userErrors);
}

const G = `fragment G on DiscountCustomerGets { value { __typename ... on DiscountPercentage { percentage } ... on DiscountAmount { amount { amount } appliesOnEachItem } }
  items { __typename ... on AllDiscountItems { allItems } ... on DiscountCollections { collections(first: 15) { nodes { id title } } } ... on DiscountProducts { products(first: 3) { nodes { id title } } } } }`;
const M = `fragment M on DiscountMinimumRequirement { __typename ... on DiscountMinimumSubtotal { greaterThanOrEqualToSubtotal { amount } } ... on DiscountMinimumQuantity { greaterThanOrEqualToQuantity } }`;
const C = `fragment C on DiscountCombinesWith { orderDiscounts productDiscounts shippingDiscounts }`;
const DETAIL = `__typename
  ... on DiscountCodeBasic { title status startsAt endsAt usageLimit appliesOncePerCustomer asyncUsageCount codes(first: 1) { nodes { code } } customerGets { ...G } minimumRequirement { ...M } combinesWith { ...C } }
  ... on DiscountAutomaticBasic { title status startsAt endsAt asyncUsageCount customerGets { ...G } minimumRequirement { ...M } combinesWith { ...C } }
  ... on DiscountCodeFreeShipping { title status startsAt endsAt usageLimit asyncUsageCount codes(first: 1) { nodes { code } } minimumRequirement { ...M } combinesWith { ...C } }
  ... on DiscountAutomaticFreeShipping { title status startsAt endsAt asyncUsageCount minimumRequirement { ...M } combinesWith { ...C } }
  ... on DiscountCodeBxgy { title status startsAt endsAt asyncUsageCount codes(first: 1) { nodes { code } } }
  ... on DiscountAutomaticBxgy { title status startsAt endsAt asyncUsageCount }
  ... on DiscountCodeApp { title status startsAt endsAt asyncUsageCount }
  ... on DiscountAutomaticApp { title status startsAt endsAt asyncUsageCount }`;

function shape(id, d) {
  const code = d.__typename.startsWith("DiscountCode");
  const basic = /Basic$/.test(d.__typename), ship = /FreeShipping$/.test(d.__typename);
  const v = d.customerGets?.value, it = d.customerGets?.items;
  const out = {
    id: num(id), code, type: basic ? "basic" : ship ? "shipping" : "other", typename: d.__typename,
    title: d.title, status: d.status, startsAt: d.startsAt, endsAt: d.endsAt, used: d.asyncUsageCount ?? 0,
    codeText: d.codes?.nodes?.[0]?.code || "", usageLimit: d.usageLimit ?? null, oncePerCustomer: !!d.appliesOncePerCustomer,
    percent: v?.__typename === "DiscountPercentage" ? Math.round(v.percentage * 10000) / 100 : null,
    amount: v?.__typename === "DiscountAmount" ? Number(v.amount.amount) : null,
    items: !it ? null : it.__typename === "AllDiscountItems" ? "all" : it.__typename === "DiscountCollections" ? "collections" : "products",
    collections: it?.collections?.nodes || [], products: it?.products?.nodes || [],
    minSubtotal: d.minimumRequirement?.greaterThanOrEqualToSubtotal ? Number(d.minimumRequirement.greaterThanOrEqualToSubtotal.amount) : null,
    minQty: d.minimumRequirement?.greaterThanOrEqualToQuantity ? Number(d.minimumRequirement.greaterThanOrEqualToQuantity) : null,
    combinesWith: d.combinesWith || null,
  };
  out.coupons = out.items === "collections" && out.collections.some((c) => num(c.id) === num(COUPON_COLLECTION));
  // Protegidos: solo encender/apagar.
  out.locked = out.id === FLASH_ID ? "flash" : (!out.code && ship) ? "shipping" : out.type === "other" ? "other" : "";
  return out;
}

async function listAll() {
  // 1) Lista ligera (hasta 500) para saltar los códigos personales; 2) detalle solo de los que se muestran.
  const keep = []; let after = null, personal = 0;
  for (let i = 0; i < 5; i++) {
    const { discountNodes: d } = await adminQuery(`query L($a: String) { discountNodes(first: 100, after: $a, sortKey: CREATED_AT, reverse: true) {
        pageInfo { hasNextPage endCursor } nodes { id discount { __typename
          ... on DiscountCodeBasic { title } ... on DiscountAutomaticBasic { title } ... on DiscountCodeFreeShipping { title } ... on DiscountAutomaticFreeShipping { title }
          ... on DiscountCodeBxgy { title } ... on DiscountAutomaticBxgy { title } ... on DiscountCodeApp { title } ... on DiscountAutomaticApp { title } } } } }`, { a: after });
    for (const n of d.nodes) PERSONAL.test(n.discount?.title || "") ? personal++ : keep.push(n.id);
    if (!d.pageInfo.hasNextPage) break;
    after = d.pageInfo.endCursor;
  }
  const out = [];
  for (let i = 0; i < keep.length; i += 25) {
    const { nodes } = await adminQuery(`${G} ${M} ${C} query N($ids: [ID!]!) { nodes(ids: $ids) { ... on DiscountNode { id discount { ${DETAIL} } } } }`, { ids: keep.slice(i, i + 25) });
    for (const n of nodes) if (n?.discount) out.push(shape(n.id, n.discount));
  }
  return { discounts: out, personal };
}

async function getOne(id) {
  const { discountNode: n } = await adminQuery(`${G} ${M} ${C} query O($id: ID!) { discountNode(id: $id) { id discount { ${DETAIL} } } }`, { id: `gid://shopify/DiscountNode/${id}` });
  if (!n) throw new Fail(404, { error: "not-found" });
  return shape(n.id, n.discount);
}

export const discountActions = {
  async "discounts-list"() { return { ...(await listAll()), couponCollection: COUPON_COLLECTION }; },

  // Crear o editar un descuento básico (porcentaje o monto fijo), de código o automático.
  async "discount-save"(body) {
    const editing = body.id ? String(body.id).replace(/\D/g, "") : "";
    const prev = editing ? await getOne(editing) : null;
    if (prev && (prev.locked || prev.type !== "basic" || PERSONAL.test(prev.title))) throw new Fail(403, { error: "locked" });
    const code = prev ? prev.code : body.kind !== "automatic";
    const title = text(body.title, 255) || text(body.codeText, 60);
    const codeText = text(body.codeText, 60).toUpperCase().replace(/\s+/g, "");
    if (!title || (code && !/^[A-Z0-9_-]{3,60}$/.test(codeText))) throw new Fail(400, { error: code ? "code" : "title" });

    const value = body.valueType === "amount"
      ? { discountAmount: { amount: String(money(body.value) ?? 0), appliesOnEachItem: false } }
      : { percentage: Math.min(100, Math.max(0.01, Number(money(body.value) || 0))) / 100 };
    if (!(money(body.value) > 0)) throw new Fail(400, { error: "value" });

    // A qué aplica: "coupons" = toda la tienda menos Ventas relámpago (recomendado), "collections" o "all" (todo el pedido).
    let items;
    const want = body.items === "all" ? "all" : body.items === "collections" ? "collections" : "coupons";
    const newCols = want === "coupons" ? [COUPON_COLLECTION] : want === "collections" ? (body.collectionIds || []).filter((c) => /^gid:\/\/shopify\/Collection\/\d+$/.test(c)).slice(0, 50) : [];
    if (want === "collections" && !newCols.length) throw new Fail(400, { error: "collections" });
    if (want === "all") items = { all: true };
    else if (prev && prev.items === "collections") {
      const had = prev.collections.map((c) => c.id);
      items = { collections: { add: newCols.filter((c) => !had.includes(c)), remove: had.filter((c) => !newCols.includes(c)) } };
    } else items = { collections: { add: newCols } };

    const minSub = money(body.minSubtotal), minQty = Math.trunc(Number(body.minQty) || 0);
    const minimumRequirement = minSub > 0 ? { subtotal: { greaterThanOrEqualToSubtotal: String(minSub) } }
      : minQty > 0 ? { quantity: { greaterThanOrEqualToQuantity: String(minQty) } }
      : prev && (prev.minSubtotal || prev.minQty) ? { subtotal: { greaterThanOrEqualToSubtotal: null }, quantity: { greaterThanOrEqualToQuantity: null } } : undefined;

    const input = {
      title, startsAt: body.startsAt ? new Date(body.startsAt).toISOString() : (prev?.startsAt || new Date().toISOString()),
      endsAt: body.endsAt ? new Date(body.endsAt).toISOString() : null,
      customerGets: { value, items },
      // Con el envío gratis sí se combina (si se marca). Con otros cupones o con Ventas relámpago, no.
      combinesWith: { shippingDiscounts: body.withShipping !== false, productDiscounts: false, orderDiscounts: false },
      ...(minimumRequirement !== undefined ? { minimumRequirement } : {}),
    };
    if (code) {
      input.code = codeText;
      input.usageLimit = Math.trunc(Number(body.usageLimit)) > 0 ? Math.trunc(Number(body.usageLimit)) : null;
      input.appliesOncePerCustomer = !!body.oncePerCustomer;
      if (!prev) input.context = { all: "ALL" };
    }
    let r, errs, id = editing;
    if (code && prev) { r = await adminQuery(`mutation U($id: ID!, $d: DiscountCodeBasicInput!) { discountCodeBasicUpdate(id: $id, basicCodeDiscount: $d) { userErrors { field message } } }`, { id: `gid://shopify/DiscountCodeNode/${editing}`, d: input }); errs = r.discountCodeBasicUpdate.userErrors; }
    else if (code) { r = await adminQuery(`mutation C($d: DiscountCodeBasicInput!) { discountCodeBasicCreate(basicCodeDiscount: $d) { codeDiscountNode { id } userErrors { field message } } }`, { d: input }); errs = r.discountCodeBasicCreate.userErrors; id = num(r.discountCodeBasicCreate.codeDiscountNode?.id || ""); }
    else if (prev) { r = await adminQuery(`mutation U($id: ID!, $d: DiscountAutomaticBasicInput!) { discountAutomaticBasicUpdate(id: $id, automaticBasicDiscount: $d) { userErrors { field message } } }`, { id: `gid://shopify/DiscountAutomaticNode/${editing}`, d: input }); errs = r.discountAutomaticBasicUpdate.userErrors; }
    else { r = await adminQuery(`mutation C($d: DiscountAutomaticBasicInput!) { discountAutomaticBasicCreate(automaticBasicDiscount: $d) { automaticDiscountNode { id } userErrors { field message } } }`, { d: input }); errs = r.discountAutomaticBasicCreate.userErrors; id = num(r.discountAutomaticBasicCreate.automaticDiscountNode?.id || ""); }
    if (errs.some((e) => /code/i.test(`${e.field}`) && /taken|use|existe/i.test(e.message))) throw new Fail(409, { error: "code-used" });
    userErrors(errs);
    return { discount: await getOne(id) };
  },

  // Encender / apagar (también los protegidos).
  async "discount-toggle"(body) {
    const id = String(body.id || "").replace(/\D/g, "");
    const d = await getOne(id);
    if (PERSONAL.test(d.title)) throw new Fail(403, { error: "locked" });
    const on = !!body.active;
    const kind = d.code ? "Code" : "Automatic";
    const node = `gid://shopify/Discount${kind}Node/${id}`;
    const m = `discount${kind}${on ? "Activate" : "Deactivate"}`;
    const r = await adminQuery(`mutation T($id: ID!) { ${m}(id: $id) { userErrors { message } } }`, { id: node });
    userErrors(r[m].userErrors);
    const discount = await getOne(id);
    // La página lee esta marca para dejar de anunciar el 15% (y ocultar la sección) cuando está apagado.
    if (discount.locked === "flash") await setFlashOff(discount.status !== "ACTIVE");
    return { discount };
  },

  async "discount-delete"(body) {
    const id = String(body.id || "").replace(/\D/g, "");
    const d = await getOne(id);
    if (d.locked || PERSONAL.test(d.title)) throw new Fail(403, { error: "locked" });
    const kind = d.code ? "Code" : "Automatic";
    const m = `discount${kind}Delete`;
    const r = await adminQuery(`mutation X($id: ID!) { ${m}(id: $id) { userErrors { message } } }`, { id: `gid://shopify/Discount${kind}Node/${id}` });
    userErrors(r[m].userErrors);
    return { ok: true };
  },
};
