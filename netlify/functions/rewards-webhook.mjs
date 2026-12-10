// CR Rewards: webhooks de Shopify (POST /api/rewards/webhook), firmados con el secreto de la app.
//   orders/paid      → suma 1 punto por cada $10 del total pagado
//   refunds/create   → resta los puntos de lo reembolsado
//   customers/create → bono de bienvenida
import { RULES, json, adminQuery, addPoints, pointsFor, validWebhook } from "../lib/shopify.mjs";

const gid = (type, id) => (String(id).startsWith("gid://") ? String(id) : `gid://shopify/${type}/${id}`);

export default async (req) => {
  if (req.method !== "POST") return json(405, { error: "method" });
  const raw = await req.text();
  if (!validWebhook(raw, req.headers.get("x-shopify-hmac-sha256"))) return json(401, { error: "hmac" });
  const topic = req.headers.get("x-shopify-topic");
  const p = JSON.parse(raw);

  try {
    if (topic === "orders/paid") {
      if (!p.customer?.id) return json(200, { skipped: "guest" });
      const points = pointsFor(p.current_total_price ?? p.total_price);
      if (!points) return json(200, { skipped: "zero" });
      const r = await addPoints(gid("Customer", p.customer.id),
        { type: "order", order: String(p.id), label: p.name, points },
        (h) => h.some((x) => x.type === "order" && x.order === String(p.id)));
      return json(200, r);
    }

    if (topic === "refunds/create") {
      const refunded = (p.transactions || []).filter((t) => t.kind === "refund" && t.status === "success")
        .reduce((s, t) => s + Number(t.amount || 0), 0);
      const points = pointsFor(refunded);
      if (!points) return json(200, { skipped: "zero" });
      const { order } = await adminQuery(`query O($id: ID!) { order(id: $id) { name customer { id } } }`, { id: gid("Order", p.order_id) });
      if (!order?.customer) return json(200, { skipped: "guest" });
      const r = await addPoints(order.customer.id,
        { type: "refund", refund: String(p.id), label: order.name, points: -points },
        (h) => h.some((x) => x.type === "refund" && x.refund === String(p.id)) || !h.some((x) => x.type === "order" && x.label === order.name));
      return json(200, r);
    }

    if (topic === "customers/create") {
      if (!RULES.signupBonus) return json(200, { skipped: "off" });
      const r = await addPoints(gid("Customer", p.id), { type: "signup", points: RULES.signupBonus },
        (h) => h.some((x) => x.type === "signup"));
      return json(200, r);
    }

    return json(200, { skipped: topic });
  } catch (e) {
    console.error(topic, e);
    return json(500, { error: "server" }); // Shopify reintenta
  }
};

export const config = { path: "/api/rewards/webhook" };
