// Shopify → Mercado Libre: webhook inventory_levels/update (POST /api/ml/shopify), firmado con el secreto de la app CR Rewards.
// Cualquier cambio de stock en Shopify (escáner de inventario.html, venta en la tienda web o en el POS, ajuste a mano en el admin)
// pone esa misma cantidad en las publicaciones de Mercado Libre vinculadas.
import { json, validWebhook } from "../lib/shopify.mjs";
import { pushStock, mlReady } from "../lib/mercadolibre.mjs";
import { location } from "../lib/inventory.mjs";

export default async (req) => {
  if (req.method !== "POST") return json(405, { error: "method" });
  const raw = await req.text();
  if (!validWebhook(raw, req.headers.get("x-shopify-hmac-sha256"))) return json(401, { error: "hmac" });
  if (!mlReady() || req.headers.get("x-shopify-topic") !== "inventory_levels/update") return json(200, { skipped: true });
  const p = JSON.parse(raw);
  try {
    const loc = await location();
    if (String(loc.id).split("/").pop() !== String(p.location_id)) return json(200, { skipped: "otra-sucursal" });
    const r = await pushStock(`gid://shopify/InventoryItem/${p.inventory_item_id}`, Number(p.available ?? 0));
    return json(200, r);
  } catch (e) {
    console.error("ml shopify", p.inventory_item_id, e.code || "", e.detail || e.message);
    return json(200, { error: "server" }); // la revisión cada 6 horas lo empareja; no hace falta que Shopify reintente
  }
};

export const config = { path: "/api/ml/shopify" };
