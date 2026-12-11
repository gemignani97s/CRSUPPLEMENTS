// CR Rewards: registra (o corrige) los webhooks de la app apuntando a este sitio.
// La tarea diaria ya lo hace sola. Si quieres forzarlo a mano, crea en Netlify la variable
// REWARDS_SETUP_KEY (una clave larga cualquiera) y abre: https://TU-DOMINIO/api/rewards/setup?key=ESA-CLAVE
// Sin esa variable, o con otra clave, responde 404 (nadie más puede ejecutarlo).
import { timingSafeEqual } from "node:crypto";
import { json, ensureWebhooks } from "../lib/shopify.mjs";

const sameKey = (a, b) => { const x = Buffer.from(a), y = Buffer.from(b); return x.length === y.length && timingSafeEqual(x, y); };

export default async (req) => {
  const want = process.env.REWARDS_SETUP_KEY || "";
  const given = new URL(req.url).searchParams.get("key") || "";
  if (want.length < 16 || !sameKey(given, want)) return json(404, { error: "not-found" });
  try {
    const base = process.env.URL || new URL(req.url).origin;
    const r = await ensureWebhooks(base);
    return json(200, { ok: true, webhook: r.url, created: r.created.length, errors: r.created.flatMap((c) => c.errors) });
  } catch (e) {
    console.error(e);
    return json(500, { ok: false, error: "server" }); // el detalle queda en los logs de Netlify
  }
};

export const config = { path: "/api/rewards/setup" };
