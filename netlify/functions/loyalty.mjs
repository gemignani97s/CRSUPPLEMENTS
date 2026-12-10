// CR Rewards: canje de puntos (POST /api/rewards/redeem).
// El navegador manda el token del cliente (Customer Account API); aquí se verifica con Shopify y,
// con la app "CR Rewards" (Admin API), se descuentan los puntos y se crea un cupón de un solo uso a su nombre.
import { SHOP, RULES, json, adminQuery, readLoyalty, writeLoyalty } from "../lib/shopify.mjs";

let capiUrl;
async function customerId(token) {
  capiUrl ||= (await (await fetch(`https://${SHOP}/.well-known/customer-account-api`)).json()).graphql_api;
  const res = await fetch(capiUrl, {
    method: "POST", headers: { "Content-Type": "application/json", Authorization: token },
    body: JSON.stringify({ query: "{ customer { id } }" }),
  });
  if (!res.ok) return null;
  const j = await res.json();
  return j.data?.customer?.id || null;
}

const DISCOUNT = `mutation D($d: DiscountCodeBasicInput!) { discountCodeBasicCreate(basicCodeDiscount: $d) {
  codeDiscountNode { id } userErrors { field message } } }`;
const newCode = () => "CR-" + Array.from(crypto.getRandomValues(new Uint8Array(6)), (b) => "ABCDEFGHJKLMNPQRSTUVWXYZ23456789"[b % 32]).join("");

export default async (req) => {
  if (req.method !== "POST") return json(405, { error: "method" });
  const origin = req.headers.get("origin");
  if (origin && origin !== new URL(req.url).origin) return json(403, { error: "origin" });
  const token = req.headers.get("authorization");
  if (!token) return json(401, { error: "signed-out" });

  try {
    const id = await customerId(token);
    if (!id) return json(401, { error: "signed-out" });

    const body = await req.json().catch(() => ({}));
    const pts = Number(body.points);
    const blocks = pts / RULES.redeemPoints;
    if (!Number.isInteger(blocks) || blocks < 1 || blocks > RULES.maxRedeem) return json(400, { error: "points" });
    const value = blocks * RULES.redeemValue;

    // 1) Descuenta primero (compareDigest evita gastar dos veces el mismo saldo).
    const cur = await readLoyalty(id);
    if (!cur || cur.balance < pts) return json(409, { error: "not-enough", balance: cur?.balance ?? 0 });
    const code = newCode();
    const entry = { type: "redeem", code, points: -pts, value, date: new Date().toISOString() };
    const errs = await writeLoyalty(id, cur.balance - pts, cur.digest, [entry, ...cur.history]);
    if (errs.length) return json(409, { error: "retry" });

    // 2) Cupón de un uso, solo para este cliente, combinable con descuentos de envío.
    const d = await adminQuery(DISCOUNT, { d: {
      title: `CR Rewards ${code} (${pts} pts)`, code, startsAt: new Date().toISOString(),
      usageLimit: 1, appliesOncePerCustomer: true,
      context: { customers: { add: [id] } },
      customerGets: { value: { discountAmount: { amount: value, appliesOnEachItem: false } }, items: { all: true } },
      combinesWith: { shippingDiscounts: true, orderDiscounts: false, productDiscounts: false },
    } });
    const dErr = d.discountCodeBasicCreate.userErrors;
    if (dErr.length) {
      console.error("discount", dErr);
      const now = await readLoyalty(id); // regresa los puntos
      await writeLoyalty(id, now.balance + pts, now.digest, now.history.filter((h) => h.code !== code));
      return json(500, { error: "discount" });
    }
    return json(200, { code, value, points: pts, balance: cur.balance - pts });
  } catch (e) {
    console.error(e);
    return json(500, { error: "server" });
  }
};

export const config = { path: "/api/rewards/redeem" };
