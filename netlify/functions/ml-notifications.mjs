// Mercado Libre: notificaciones (POST /api/ml/notifications). Es la "URL de retorno de notificaciones" de la app.
// Mercado Libre exige un 200 en menos de 500 ms: se responde de inmediato y la venta se procesa después (waitUntil).
// La notificación NO trae datos confiables: solo el número de pedido. El pedido se vuelve a leer de la API con el token
// de la cuenta y se revisa que sea de ese vendedor, así que alguien que mande avisos falsos no puede mover el stock.
import { handleOrder, mlReady } from "../lib/mercadolibre.mjs";

export default async (req, context) => {
  if (req.method !== "POST") return new Response("ok");
  let n = null;
  try { n = await req.json(); } catch {}
  const id = /^\/orders\/(\d+)$/.exec(n?.resource || "")?.[1];
  if (mlReady() && id && n.topic === "orders_v2" && String(n.application_id) === String(process.env.ML_CLIENT_ID)) {
    context.waitUntil(handleOrder(id).then((r) => console.log("ml order", id, JSON.stringify(r)))
      .catch((e) => console.error("ml order", id, e.code || "", e.detail || e.message)));
  }
  return new Response("ok", { status: 200 });
};

export const config = { path: "/api/ml/notifications" };
