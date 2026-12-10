// CR Rewards: registra (o corrige) los webhooks de la app apuntando a este sitio.
// Ábrelo una vez después de publicar: https://TU-DOMINIO/api/rewards/setup  (es seguro repetirlo).
import { json, ensureWebhooks } from "../lib/shopify.mjs";

export default async (req) => {
  try {
    const base = process.env.URL || new URL(req.url).origin;
    const r = await ensureWebhooks(base);
    return json(200, { ok: true, webhook: r.url, created: r.created.length, errors: r.created.flatMap((c) => c.errors) });
  } catch (e) {
    console.error(e);
    return json(500, { ok: false, error: String(e.message || e).slice(0, 300) });
  }
};

export const config = { path: "/api/rewards/setup" };
