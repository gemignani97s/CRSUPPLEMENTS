// CR Rewards: webhooks de Shopify (POST /api/rewards/webhook), firmados con el secreto de la app.
//   orders/paid      → suma 1 punto por cada $10 del total pagado y cierra el 10% de bienvenida (usado / vencido)
//   refunds/create   → resta los puntos de lo reembolsado
//   El bono de bienvenida se da con la PRIMERA compra pagada (no al crear la cuenta), para que
//   abrir cuentas con correos falsos o alias no regale cupones.
import { RULES, json, adminQuery, addPoints, pointsFor, validWebhook, readWelcome, writeWelcome } from "../lib/shopify.mjs";

const gid = (type, id) => (String(id).startsWith("gid://") ? String(id) : `gid://shopify/${type}/${id}`);

// 10% de bienvenida: es solo para la primera compra. Si la pagó con su cupón, queda "usado";
// si la pagó sin él (p. ej. como invitado con el mismo correo), el cupón se borra para que no sirva en la segunda.
async function closeWelcome(customerId, order) {
  const cur = await readWelcome(customerId);
  const w = cur?.data;
  if (!w || (w.status !== "ready" && w.status !== "creating")) return;
  const used = !!w.code && (order.discount_codes || []).some((d) => String(d.code || "").toUpperCase() === w.code.toUpperCase());
  if (!used && w.discountId) {
    await adminQuery(`mutation X($id: ID!) { discountCodeDelete(id: $id) { userErrors { message } } }`, { id: w.discountId });
  }
  await writeWelcome(customerId, { ...w, status: used ? "used" : "expired", order: order.name || String(order.id), closed: new Date().toISOString() });
}

export default async (req) => {
  if (req.method !== "POST") return json(405, { error: "method" });
  const raw = await req.text();
  if (!validWebhook(raw, req.headers.get("x-shopify-hmac-sha256"))) return json(401, { error: "hmac" });
  const topic = req.headers.get("x-shopify-topic");
  const p = JSON.parse(raw);

  try {
    if (topic === "orders/paid") {
      if (!p.customer?.id) return json(200, { skipped: "guest" });
      await closeWelcome(gid("Customer", p.customer.id), p);
      const points = pointsFor(p.current_total_price ?? p.total_price);
      if (!points) return json(200, { skipped: "zero" });
      const r = await addPoints(gid("Customer", p.customer.id),
        { type: "order", order: String(p.id), label: p.name, points },
        (h) => h.some((x) => x.type === "order" && x.order === String(p.id)));
      // Bono de bienvenida: una sola vez por cliente, con su primer pedido pagado.
      if (RULES.signupBonus) { // (también si el pedido ya estaba: así un reintento de Shopify lo completa)
        await addPoints(gid("Customer", p.customer.id), { type: "signup", order: String(p.id), points: RULES.signupBonus },
          (h) => h.some((x) => x.type === "signup"));
      }
      return json(200, r);
    }

    if (topic === "refunds/create") {
      const refunded = (p.transactions || []).filter((t) => t.kind === "refund" && t.status === "success")
        .reduce((s, t) => s + Number(t.amount || 0), 0);
      const points = pointsFor(refunded);
      const { order } = await adminQuery(`query O($id: ID!) { order(id: $id) { name displayFinancialStatus customer { id } } }`, { id: gid("Order", p.order_id) });
      if (!order?.customer) return json(200, { skipped: "guest" });
      // Si reembolsan completo el pedido que dio el bono de bienvenida, el bono se quita.
      if (RULES.signupBonus && order.displayFinancialStatus === "REFUNDED") {
        const oid = String(p.order_id);
        await addPoints(order.customer.id, { type: "signup-revoked", order: oid, label: order.name, points: -RULES.signupBonus },
          (h) => h.some((x) => x.type === "signup-revoked" && x.order === oid) || !h.some((x) => x.type === "signup" && x.order === oid));
      }
      if (!points) return json(200, { skipped: "zero" });
      const r = await addPoints(order.customer.id,
        { type: "refund", refund: String(p.id), label: order.name, points: -points },
        (h) => h.some((x) => x.type === "refund" && x.refund === String(p.id)) || !h.some((x) => x.type === "order" && x.label === order.name));
      return json(200, r);
    }

    return json(200, { skipped: topic });
  } catch (e) {
    console.error(topic, e);
    return json(500, { error: "server" }); // Shopify reintenta
  }
};

export const config = { path: "/api/rewards/webhook" };
