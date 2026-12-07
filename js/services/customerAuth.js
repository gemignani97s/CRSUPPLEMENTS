// Inicio de sesión del cliente con la Customer Account API de Shopify (OAuth + PKCE, cliente público).
// Todo ocurre en el navegador: Shopify muestra su pantalla (Google, Shop, código por correo) y regresa a cuenta.html.
// Requiere CONFIG.customerAccount.clientId (canal Headless > Customer Account API). Sin él, se usa la cuenta alojada de Shopify.
import { CONFIG } from "../config.js";
import { lang } from "../utils/i18n.js";

const KEY = "crs.customer";       // tokens y datos básicos (localStorage)
const PKCE = "crs.customer.pkce"; // verificador temporal (sessionStorage)
const shopUrl = `https://${CONFIG.shop}`;

export const authEnabled = () => !!CONFIG.customerAccount?.clientId;
// Debe coincidir EXACTAMENTE con la "URI de devolución de llamada" registrada en Shopify.
export const redirectUri = () => `${location.origin}/cuenta.html`;

const read = (k, store = localStorage) => { try { return JSON.parse(store.getItem(k)) || null; } catch { return null; } };
const write = (k, v, store = localStorage) => (v ? store.setItem(k, JSON.stringify(v)) : store.removeItem(k));

export const session = () => read(KEY);
export const isSignedIn = () => !!session()?.refresh;
// Nombre corto para el header (se guarda tras la primera consulta del perfil).
export const greetingName = () => session()?.name || "";
export function rememberName(name) { const s = session(); if (s) write(KEY, { ...s, name }); }

let discovery;
const discover = () => discovery ||= Promise.all([
  fetch(`${shopUrl}/.well-known/openid-configuration`).then((r) => r.json()),
  fetch(`${shopUrl}/.well-known/customer-account-api`).then((r) => r.json()),
]).then(([auth, api]) => ({ ...auth, graphql: api.graphql_api }))
  .catch((e) => { discovery = null; throw e; });

const b64url = (buf) => btoa(String.fromCharCode(...new Uint8Array(buf))).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
const random = (n = 32) => b64url(crypto.getRandomValues(new Uint8Array(n)));

// Manda al cliente a la pantalla de Shopify. "back" = a dónde volver después (misma web).
export async function signIn(back = location.pathname + location.search) {
  if (!authEnabled()) { location.href = CONFIG.accountUrl; return; }
  const cfg = await discover();
  const verifier = random(48), state = random(16), nonce = random(16);
  const challenge = b64url(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(verifier)));
  write(PKCE, { verifier, state, nonce, back }, sessionStorage);
  const url = new URL(cfg.authorization_endpoint);
  Object.entries({
    scope: "openid email customer-account-api:full", client_id: CONFIG.customerAccount.clientId,
    response_type: "code", redirect_uri: redirectUri(), state, nonce,
    code_challenge: challenge, code_challenge_method: "S256", locale: lang,
  }).forEach(([k, v]) => url.searchParams.set(k, v));
  location.href = url.toString();
}

async function tokenRequest(body) {
  const cfg = await discover();
  const res = await fetch(cfg.token_endpoint, {
    method: "POST", headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({ client_id: CONFIG.customerAccount.clientId, ...body }),
  });
  if (!res.ok) throw new Error(`token ${res.status}`);
  const j = await res.json();
  const prev = session() || {};
  const s = { ...prev, access: j.access_token, refresh: j.refresh_token || prev.refresh,
    idToken: j.id_token || prev.idToken, exp: Date.now() + (j.expires_in - 60) * 1000 };
  write(KEY, s);
  return s;
}

// En cuenta.html: si Shopify regresó con ?code=…, cambia el código por tokens. Devuelve la ruta a la que volver (o null).
export async function handleCallback() {
  const p = new URLSearchParams(location.search);
  if (!p.get("code") && !p.get("error")) return null;
  const saved = read(PKCE, sessionStorage);
  write(PKCE, null, sessionStorage);
  history.replaceState(null, "", location.pathname);
  if (p.get("error")) throw new Error(p.get("error_description") || p.get("error"));
  if (!saved || saved.state !== p.get("state")) throw new Error("state");
  await tokenRequest({ grant_type: "authorization_code", redirect_uri: redirectUri(), code: p.get("code"), code_verifier: saved.verifier });
  return saved.back && !/cuenta\.html/.test(saved.back) ? saved.back : null;
}

async function accessToken() {
  const s = session();
  if (!s?.refresh) return null;
  if (s.access && s.exp > Date.now()) return s.access;
  try { return (await tokenRequest({ grant_type: "refresh_token", refresh_token: s.refresh })).access; }
  catch (e) { write(KEY, null); throw e; }
}

// Consulta a la Customer Account API con el token del cliente.
export async function customerQuery(query, variables = {}) {
  const token = await accessToken();
  if (!token) throw new Error("signed-out");
  const cfg = await discover();
  const res = await fetch(cfg.graphql, {
    method: "POST", headers: { "Content-Type": "application/json", Authorization: token },
    body: JSON.stringify({ query, variables }),
  });
  if (res.status === 401) { write(KEY, null); throw new Error("signed-out"); }
  const j = await res.json();
  if (j.errors?.length) throw new Error(j.errors.map((e) => e.message).join("; "));
  return j.data;
}

export async function signOut() {
  const s = session();
  write(KEY, null);
  if (!authEnabled() || !s?.idToken) { location.href = "./"; return; }
  const cfg = await discover().catch(() => null);
  if (!cfg) { location.href = "./"; return; }
  const url = new URL(cfg.end_session_endpoint);
  url.searchParams.set("id_token_hint", s.idToken);
  url.searchParams.set("post_logout_redirect_uri", `${location.origin}/`);
  location.href = url.toString();
}
