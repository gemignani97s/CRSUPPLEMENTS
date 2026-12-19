// Mercado Libre: revisión automática cada 6 horas (Netlify Scheduled Function).
//  1. Procesa los pedidos de los últimos 3 días por si alguna notificación se perdió (no se cuentan dos veces).
//  2. Vuelve a vincular por SKU / código de barras y deja en Mercado Libre el stock que dice Shopify.
//  3. Revisa que el webhook de stock de Shopify siga registrado. Renovar el token aquí también evita que el permiso venza.
import { mlReady, readState, recentOrders, handleOrder, syncAll, ensureStockWebhook, addLog } from "../lib/mercadolibre.mjs";
import { location } from "../lib/inventory.mjs";

export default async () => {
  if (!mlReady()) return;
  const s = await readState();
  if (!s.auth?.refresh) return;
  try {
    if (process.env.URL) await ensureStockWebhook(process.env.URL).catch((e) => console.warn("ml webhook", e.message));
    let orders = 0;
    for (const id of await recentOrders(3)) {
      try { const r = await handleOrder(id); if (r.applied) orders++; } catch (e) { console.warn("ml order", id, e.detail || e.message); }
    }
    const r = await syncAll((await location()).id);
    console.log(`ML revisión: ${orders} pedidos aplicados · ${JSON.stringify(r)}`);
  } catch (e) {
    console.error("ml cron", e.code || "", e.detail || e.message);
    if (e.code === "ml-not-connected") await addLog({ kind: "permiso", error: e.detail || "Se perdió la conexión con Mercado Libre." });
  }
};

export const config = { schedule: "20 */6 * * *" };
