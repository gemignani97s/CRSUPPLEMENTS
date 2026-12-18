// Newsletter (POST /api/newsletter): suscribe un correo a la lista de marketing de Shopify.
// Usa la app "CR Rewards" (Admin API, mismo SHOPIFY_CLIENT_ID / SHOPIFY_CLIENT_SECRET).
//   - Si el correo ya es cliente: lo marca como suscrito a correos de marketing.
//   - Si no existe: crea el cliente con el consentimiento de marketing y la etiqueta "newsletter".
// Después, en Shopify > Marketing (Shopify Email) se les envían las campañas a los "suscritos".
import { json, adminQuery } from "../lib/shopify.mjs";

const EMAIL = /^[^\s@"<>]{1,64}@[^\s@"<>]{1,190}\.[a-z]{2,24}$/i;
// Correos que usan los bots de spam: dominios desechables y direcciones con el nombre de una tienda Shopify
// (p. ej. "algo+8k2p6g-v1.myshopify.com@ilovemyemail.net"). Se responde "ok" para no darles pistas.
const BAD_DOMAINS = new Set(["ilovemyemail.net", "mailinator.com", "guerrillamail.com", "sharklasers.com", "10minutemail.com",
  "tempmail.com", "temp-mail.org", "yopmail.com", "trashmail.com", "getnada.com", "dispostable.com", "maildrop.cc",
  "throwawaymail.com", "fakeinbox.com", "mailnesia.com", "mohmal.com", "emailondeck.com", "spamgourmet.com"]);
const looksFake = (email) => {
  const [user, domain] = email.split("@");
  return /myshopify|shopify\.com/.test(user) || /myshopify\.com$/.test(domain) || BAD_DOMAINS.has(domain);
};
// Un humano tarda al menos un par de segundos entre que ve el formulario y lo envía.
const MIN_MS = 2500, MAX_MS = 6 * 60 * 60 * 1000;

const CONSENT = (now) => ({ marketingState: "SUBSCRIBED", marketingOptInLevel: "SINGLE_OPT_IN", consentUpdatedAt: now });

// Límite de intentos por IP: lo aplica Netlify (config.rateLimit, abajo) y, de respaldo, esta memoria
// por instancia de la función: máximo 5 intentos por IP cada 10 minutos.
const WINDOW = 10 * 60 * 1000, MAX_TRIES = 5;
const tries = new Map();
function tooMany(ip) {
  const now = Date.now();
  if (tries.size > 5000) for (const [k, v] of tries) if (v.until < now) tries.delete(k);
  const t = tries.get(ip);
  if (!t || t.until < now) { tries.set(ip, { n: 1, until: now + WINDOW }); return false; }
  return ++t.n > MAX_TRIES;
}

const FIND = `query F($q: String!) { customers(first: 1, query: $q) { nodes { id emailMarketingConsent { marketingState } } } }`;
const UPDATE = `mutation U($input: CustomerEmailMarketingConsentUpdateInput!) {
  customerEmailMarketingConsentUpdate(input: $input) { userErrors { field message } } }`;
const TAG = `mutation T($id: ID!, $tags: [String!]!) { tagsAdd(id: $id, tags: $tags) { userErrors { message } } }`;
const CREATE = `mutation C($input: CustomerInput!) { customerCreate(input: $input) { customer { id } userErrors { field message } } }`;

export default async (req) => {
  if (req.method !== "POST") return json(405, { error: "method" });
  const origin = req.headers.get("origin");
  if (origin && origin !== new URL(req.url).origin) return json(403, { error: "origin" });

  const ip = req.headers.get("x-nf-client-connection-ip") || req.headers.get("x-forwarded-for")?.split(",")[0].trim() || "?";
  if (tooMany(ip)) return json(429, { error: "rate" });

  const body = await req.json().catch(() => ({}));
  if (body.website) return json(200, { ok: true }); // campo trampa para bots: se ignora en silencio
  // Tiempo en la página: si falta, es muy rápido o absurdo, es un bot que llama directo a la API.
  const ms = Number(body.t);
  if (!Number.isFinite(ms) || ms < MIN_MS || ms > MAX_MS) return json(200, { ok: true });
  const email = String(body.email || "").trim().toLowerCase();
  if (!EMAIL.test(email) || email.length > 254) return json(400, { error: "email" });
  if (looksFake(email)) { console.warn("newsletter: correo bloqueado", email.split("@")[1]); return json(200, { ok: true }); }
  const locale = body.lang === "en" ? "en" : "es";
  const now = new Date().toISOString();

  try {
    const { customers } = await adminQuery(FIND, { q: `email:"${email.replace(/"/g, "")}"` });
    const found = customers.nodes[0];
    if (found) {
      if (found.emailMarketingConsent?.marketingState === "SUBSCRIBED") return json(200, { ok: true, already: true });
      const r = await adminQuery(UPDATE, { input: { customerId: found.id, emailMarketingConsent: CONSENT(now) } });
      const errs = r.customerEmailMarketingConsentUpdate.userErrors;
      if (errs.length) throw new Error(JSON.stringify(errs));
      await adminQuery(TAG, { id: found.id, tags: ["newsletter"] }).catch(() => {});
      return json(200, { ok: true });
    }
    const r = await adminQuery(CREATE, { input: { email, locale, tags: ["newsletter"], emailMarketingConsent: CONSENT(now) } });
    const errs = r.customerCreate.userErrors;
    if (errs.length) {
      // Si se creó en paralelo (doble clic), se toma como suscrito.
      if (errs.some((e) => /taken|ya está|already/i.test(e.message))) return json(200, { ok: true, already: true });
      if (errs.some((e) => /email/i.test(`${e.field} ${e.message}`))) return json(400, { error: "email" });
      throw new Error(JSON.stringify(errs));
    }
    return json(200, { ok: true });
  } catch (e) {
    console.error("newsletter", e);
    return json(500, { error: "server" });
  }
};

export const config = {
  path: "/api/newsletter",
  // Límite de Netlify (por IP): 5 envíos por minuto; si se pasa, Netlify responde 429 sin ejecutar la función.
  rateLimit: { windowLimit: 5, windowSize: 60, aggregateBy: ["ip", "domain"] },
};
