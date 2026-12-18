// 10% de bienvenida en la primera compra (netlify/functions/welcome.mjs).
// El cupón es personal: se crea al iniciar sesión (si el cliente aún no tiene pedidos), se ve en cuenta.html
// y el carrito lo aplica solo al pagar. Este archivo guarda el último estado en el navegador para no preguntar de más.
import { CONFIG } from "../config.js";
import { store } from "../utils/storage.js";
import { isSignedIn, customerQuery, session } from "./customerAuth.js";

const W = CONFIG.welcome || {};
const KEY = "crs.welcome";       // { who, status, code, percent } de la sesión actual
const DONE = "crs.welcomeDone";  // alguien en este navegador ya hizo su primera compra: no se ofrece a invitados
export const welcomeOn = () => !!(W.enabled && W.percent);
export const welcomePercent = () => W.percent || 10;
export const welcomeDoneHere = () => !!store.get(DONE);

const who = () => (session()?.refresh || "").slice(-16);
export function cachedWelcome() {
  try { const c = JSON.parse(store.get(KEY)); return c && c.who === who() ? c : null; } catch { return null; }
}

// Pide (o recupera) el cupón del cliente con sesión. Devuelve { status: "ready" | "used" | "expired" | "not-eligible" | "off", code?, percent }.
export async function claimWelcome() {
  if (!welcomeOn() || !isSignedIn()) return null;
  const c = cachedWelcome();
  if (c && c.status !== "ready") return c;
  await customerQuery("{ customer { id } }"); // renueva el token si venció
  let res;
  for (let i = 0; i < 3; i++) {
    res = await fetch(W.url || "/api/welcome", { method: "POST", headers: { Authorization: session()?.access || "" } });
    if (res.status !== 409) break;
    await new Promise((r) => setTimeout(r, 1500)); // otra pestaña lo está creando
  }
  const j = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(j.error || `welcome ${res.status}`);
  store.set(KEY, JSON.stringify({ ...j, who: who() }));
  if (j.status && j.status !== "ready" && j.status !== "off") store.set(DONE, "1");
  return j;
}
