// POST /api/admin-login { password } → { token, exp } para el apartado de inventario.
import { json } from "../lib/shopify.mjs";
import { checkPassword, issueToken, passwordReady, sameOrigin } from "../lib/admin-auth.mjs";

// Respaldo del límite de Netlify: 8 intentos fallidos por IP cada 15 minutos.
const WINDOW = 15 * 60 * 1000, MAX_FAILS = 8;
const fails = new Map();

export default async (req) => {
  if (req.method !== "POST") return json(405, { error: "method" });
  if (!sameOrigin(req)) return json(403, { error: "origin" });
  if (!passwordReady()) return json(503, { error: "no-password" });
  const ip = req.headers.get("x-nf-client-connection-ip") || req.headers.get("x-forwarded-for")?.split(",")[0].trim() || "?";
  const now = Date.now();
  const f = fails.get(ip);
  if (f && f.until > now && f.n >= MAX_FAILS) return json(429, { error: "rate" });

  const body = await req.json().catch(() => ({}));
  if (!checkPassword(String(body.password || ""))) {
    const cur = f && f.until > now ? f : { n: 0, until: now + WINDOW };
    cur.n++; fails.set(ip, cur);
    await new Promise((r) => setTimeout(r, 600)); // frena intentos a ciegas
    return json(401, { error: "password" });
  }
  fails.delete(ip);
  return json(200, issueToken());
};

export const config = {
  path: "/api/admin-login",
  rateLimit: { windowLimit: 10, windowSize: 60, aggregateBy: ["ip", "domain"] },
};
