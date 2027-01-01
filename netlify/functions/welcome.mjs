// Descuento de bienvenida: 10% en la PRIMERA compra de cada cliente (POST /api/welcome).
// El navegador manda el token de la sesión del cliente (Customer Account API). Aquí se verifica con Shopify y,
// si el cliente aún no tiene pedidos, la app "CR Rewards" le crea un cupón personal de un solo uso
// (solo funciona con su cuenta). El cupón queda guardado en su metacampo loyalty.welcome y se ve en cuenta.html.
// Es seguro llamarlo varias veces: si ya tiene cupón, devuelve el mismo.
// Cuando paga su primera compra, el webhook (rewards-webhook.mjs) lo marca como usado, o lo borra si no lo usó.
// Se combina con descuentos de envío y de producto (ofertas), NO con cupones de CR Rewards.
import { RULES, json, adminQuery, customerFromToken, readWelcome, writeWelcome, COUPON_COLLECTION } from "../lib/shopify.mjs";

const DISCOUNT = `mutation D($d: DiscountCodeBasicInput!) { discountCodeBasicCreate(basicCodeDiscount: $d) {
  codeDiscountNode { id } userErrors { field message } } }`;
const DEL_MF = `mutation X($m: [MetafieldIdentifierInput!]!) { metafieldsDelete(metafields: $m) { userErrors { message } } }`;
const newCode = () => "BIENVENIDA-" + Array.from(crypto.getRandomValues(new Uint8Array(5)), (b) => "ABCDEFGHJKLMNPQRSTUVWXYZ23456789"[b % 32]).join("");
const pub = (w) => ({ status: w.status, code: w.status === "ready" ? w.code : undefined, percent: w.percent || RULES.welcomePercent });

export default async (req) => {
  if (req.method !== "POST") return json(405, { error: "method" });
  const origin = req.headers.get("origin");
  if (origin && origin !== new URL(req.url).origin) return json(403, { error: "origin" });
  if (!RULES.welcomePercent) return json(200, { status: "off" });

  try {
    const id = await customerFromToken(req.headers.get("authorization"));
    if (!id) return json(401, { error: "signed-out" });

    const cur = await readWelcome(id);
    if (!cur) return json(401, { error: "signed-out" });
    const w = cur.data;

    // Ya tiene uno: se devuelve tal cual (si ya compró, el webhook lo cierra; mientras, ya no se ofrece).
    if (w?.status === "ready") return json(200, cur.orders > 0 ? { status: "used" } : pub(w));
    if (w?.status === "used" || w?.status === "expired") return json(200, { status: w.status });
    if (w?.status === "creating" && Date.now() - Date.parse(w.date) < 120000) return json(409, { error: "retry" });
    if (cur.orders > 0) return json(200, { status: "not-eligible" });

    // 1) Aparta el lugar (si ya existía, compareDigest evita crear dos cupones si llegan dos peticiones juntas).
    const date = new Date().toISOString();
    const lock = await writeWelcome(id, { status: "creating", date }, cur.exists ? cur.digest : undefined);
    if (lock.length) return json(409, { error: "retry" });

    // 2) Cupón personal: 10% a todo menos venta relámpago, un uso, solo para este cliente.
    const code = newCode(), percent = RULES.welcomePercent;
    const d = await adminQuery(DISCOUNT, { d: {
      title: `Bienvenida ${percent}% ${code}`, code, startsAt: date,
      usageLimit: 1, appliesOncePerCustomer: true,
      context: { customers: { add: [id] } },
      // Por producto, sobre todo menos venta relámpago (ahí ya va el 15%); combina con el 15% en otros productos.
      customerGets: { value: { percentage: percent / 100 }, items: { collections: { add: [COUPON_COLLECTION] } } },
      combinesWith: { shippingDiscounts: true, productDiscounts: true, orderDiscounts: false },
    } });
    const dErr = d.discountCodeBasicCreate.userErrors;
    if (dErr.length) {
      console.error("welcome discount", dErr);
      await adminQuery(DEL_MF, { m: [{ ownerId: id, namespace: "loyalty", key: "welcome" }] }).catch(console.error);
      return json(500, { error: "discount" });
    }
    const data = { status: "ready", code, discountId: d.discountCodeBasicCreate.codeDiscountNode.id, percent, date };
    const errs = await writeWelcome(id, data);
    if (errs.length) console.error("welcome metafield", errs);
    return json(200, pub(data));
  } catch (e) {
    console.error(e);
    return json(500, { error: "server" });
  }
};

export const config = { path: "/api/welcome" };
