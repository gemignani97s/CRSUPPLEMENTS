// Newsletter (POST /api/newsletter): suscribe un correo a la lista de marketing de Shopify.
// Usa la app "CR Rewards" (Admin API, mismo SHOPIFY_CLIENT_ID / SHOPIFY_CLIENT_SECRET).
//   - Si el correo ya es cliente: lo marca como suscrito a correos de marketing.
//   - Si no existe: crea el cliente con el consentimiento de marketing y la etiqueta "newsletter".
// Después, en Shopify > Marketing (Shopify Email) se les envían las campañas a los "suscritos".
import { json, adminQuery } from "../lib/shopify.mjs";

const EMAIL = /^[^\s@"<>]{1,64}@[^\s@"<>]{1,190}\.[a-z]{2,24}$/i;
const CONSENT = (now) => ({ marketingState: "SUBSCRIBED", marketingOptInLevel: "SINGLE_OPT_IN", consentUpdatedAt: now });

const FIND = `query F($q: String!) { customers(first: 1, query: $q) { nodes { id emailMarketingConsent { marketingState } } } }`;
const UPDATE = `mutation U($input: CustomerEmailMarketingConsentUpdateInput!) {
  customerEmailMarketingConsentUpdate(input: $input) { userErrors { field message } } }`;
const TAG = `mutation T($id: ID!, $tags: [String!]!) { tagsAdd(id: $id, tags: $tags) { userErrors { message } } }`;
const CREATE = `mutation C($input: CustomerInput!) { customerCreate(input: $input) { customer { id } userErrors { field message } } }`;

export default async (req) => {
  if (req.method !== "POST") return json(405, { error: "method" });
  const origin = req.headers.get("origin");
  if (origin && origin !== new URL(req.url).origin) return json(403, { error: "origin" });

  const body = await req.json().catch(() => ({}));
  if (body.website) return json(200, { ok: true }); // campo trampa para bots: se ignora en silencio
  const email = String(body.email || "").trim().toLowerCase();
  if (!EMAIL.test(email) || email.length > 254) return json(400, { error: "email" });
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

export const config = { path: "/api/newsletter" };
